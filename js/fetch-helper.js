/**
 * js/fetch-helper.js
 * Provides resolveAssetUrl() and safeFetchJSON() for portable, hardened asset loading.
 *
 * resolveAssetUrl(relativePath) — prepend APP_BASE_PATH so paths work regardless of
 *   GitHub Pages repo sub-path or custom domain.
 *
 * safeFetchJSON(relativePath, options) — fetch with:
 *   - Stable cache-busting query param (?v=<DATA_VERSION|timestamp>)
 *   - Optional localStorage caching (24-hour TTL, stale-while-revalidate)
 *   - Retry logic (up to 3 attempts with exponential backoff)
 *   - Timeout (10 s per attempt)
 *   - Console error on failure
 *   - Visible red error banner inserted into the page on failure
 *   - Error message also written into #statusPanel if present
 *   - All failures appended to window.dataFetchErrors for monitoring
 */
(function () {
  'use strict';

  var BASE = (typeof window.APP_BASE_PATH === 'string') ? window.APP_BASE_PATH : '/';

  // Centralised error log — populated by every failed fetch so dashboards and
  // support tooling can inspect `window.dataFetchErrors` without reading the console.
  window.dataFetchErrors = window.dataFetchErrors || [];
  var CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
  // Browser storage holds about 5 MB per site, and the map layers alone are
  // larger than that. Caching them filled storage, so a user's own saved work
  // (the last market-area run) was silently refused. Only files small enough
  // to leave room are cached; a larger one is simply fetched again.
  var CACHE_MAX_CHARS = 256 * 1024;

  // In-flight request de-duplication, keyed by resolved URL. Several
  // independent modules can each kick off their own fetch for the same
  // JSON asset around page-init time (e.g. data/hna/ranking-index.json is
  // fetched separately by hna-export.js, hna-narratives.js and
  // hna-renderers.js) — without this, near-simultaneous duplicate requests
  // to the same URL can have one aborted by the browser (net::ERR_ABORTED),
  // leaving that caller's promise to hang. Only genuinely concurrent calls
  // share a promise; it is removed as soon as the request settles, so a
  // later, non-overlapping call still gets a fresh fetch.
  var _inflightRequests = Object.create(null);

  /**
   * Resolve a relative asset path against the detected base path.
   * - Absolute URLs (http/https/data) are returned unchanged.
   * - Root-relative paths (starting with "/") are returned unchanged.
   * - Relative paths (optionally prefixed with "./") have BASE prepended.
   */
  function resolveAssetUrl(relativePath) {
    // Absolute URLs (http/https/data) are returned unchanged.
    if (/^https?:\/\//i.test(relativePath) || /^data:/i.test(relativePath)) {
      return relativePath;
    }
    // Root-relative paths are already absolute — return as-is to prevent
    // double-prefix (e.g. /Housing-Analytics/ + Housing-Analytics/data/...).
    if (relativePath && relativePath.charAt(0) === '/') {
      return relativePath;
    }
    var clean = (relativePath || '').replace(/^\.\//, '');
    return BASE + clean;
  }

  /**
   * Show a persistent red error banner at the top of the page.
   * Safe to call multiple times — only one banner is created.
   */
  function showErrorBanner(message, advice) {
    if (document.getElementById('_fetch-error-banner')) return;
    function attach() {
      var div = document.createElement('div');
      div.id = '_fetch-error-banner';
      div.setAttribute('role', 'alert');
      div.style.cssText = [
        'position:fixed', 'top:0', 'left:0', 'right:0', 'z-index:99999',
        'background:#a93226', 'color:#fff', 'padding:10px 16px',
        'font:bold 14px/1.4 sans-serif', 'text-align:center'
      ].join(';');
      div.textContent = '⚠ Data load error: ' + message + ' — ' +
        (advice || 'Some content may be unavailable. Check the console for details.');
      document.body.insertBefore(div, document.body.firstChild);
    }
    if (document.body) {
      attach();
    } else {
      document.addEventListener('DOMContentLoaded', attach);
    }
  }

  /**
   * Write a short error note into #statusPanel if it exists on the page.
   */
  function updateStatusPanel(message) {
    var panel = document.getElementById('statusPanel');
    if (!panel) return;
    function write() {
      panel.textContent = '⚠ ' + message;
    }
    if (document.body) {
      write();
    } else {
      document.addEventListener('DOMContentLoaded', write);
    }
  }

  /**
   * Attempt to read a cached entry from localStorage.
   * Returns { stale, value } if found, or null if absent.
   */
  function readCache(cacheKey) {
    try {
      var raw = localStorage.getItem(cacheKey);
      if (!raw) return null;
      var entry = JSON.parse(raw);
      if (!entry || !entry.ts || !('data' in entry)) return null;
      var age = Date.now() - entry.ts;
      return { stale: age > CACHE_TTL_MS, value: entry.data };
    } catch (e) {
      return null;
    }
  }

  /**
   * Write a value into localStorage under the given cache key.
   */
  function writeCache(cacheKey, data) {
    try {
      var raw = JSON.stringify({ ts: Date.now(), data: data });
      if (raw.length > CACHE_MAX_CHARS) {
        localStorage.removeItem(cacheKey);
        return;
      }
      localStorage.setItem(cacheKey, raw);
    } catch (e) {
      // Ignore storage errors (private mode, quota exceeded, etc.)
    }
  }

  /**
   * Fetch a URL with an AbortController timeout and exponential backoff retry.
   * Unlike safeFetchJSON, this returns the raw Response (not parsed JSON) and
   * works for any URL (not just local assets).
   *
   * @param {string} url       - URL to fetch.
   * @param {object} [options] - Fetch options (method, headers, cache, etc.).
   * @param {number} [timeoutMs=15000] - Per-attempt timeout in milliseconds.
   * @param {number} [maxRetries=2]    - Number of retry attempts after first failure.
   * @returns {Promise<Response>}      - Resolves with the fetch Response on success.
   */
  function fetchWithTimeout(url, options, timeoutMs, maxRetries) {
    timeoutMs  = (typeof timeoutMs  === 'number') ? timeoutMs  : 15000;
    maxRetries = (typeof maxRetries === 'number') ? maxRetries : 2;

    function attempt(n) {
      return new Promise(function (resolve, reject) {
        var controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
        var timer = controller
          ? setTimeout(function () { controller.abort(); }, timeoutMs)
          : null;

        var fetchOptions = Object.assign({}, options || {});
        if (controller) fetchOptions.signal = controller.signal;

        fetch(url, fetchOptions)
          .then(function (res) {
            if (timer) clearTimeout(timer);
            resolve(res);
          })
          .catch(function (err) {
            if (timer) clearTimeout(timer);
            if (n <= maxRetries) {
              // Exponential backoff: attempt 1→2 waits 1s, attempt 2→3 waits 2s.
              // Formula: 1000 * 2^(n-1) ms.  With maxRetries=2: delays are 1s, 2s.
              setTimeout(function () {
                attempt(n + 1).then(resolve).catch(reject);
              }, 1000 * Math.pow(2, n - 1));
            } else {
              reject(err);
            }
          });
      });
    }

    return attempt(1);
  }

  /**
   * Fetch JSON from a local asset path with cache-busting, timeout, and retry.
   *
   * @param {string} relativePath - Relative (or absolute) path to the JSON asset.
   * @param {object} [options]    - Optional fetch options (method, headers, etc.).
   * @returns {Promise<any>}      - Resolves with parsed JSON.
   */
  function safeFetchJSON(relativePath, options) {
    var maxRetries = 3;
    var timeoutMs  = 10000;
    var isLocal = !/^https?:\/\//i.test(relativePath);

    var url = resolveAssetUrl(relativePath);
    // Only add cache-busting for local (same-origin) assets; skip if v= already present
    if (isLocal && url.indexOf('v=') === -1) {
      var version = (window.APP_CONFIG && window.APP_CONFIG.DATA_VERSION) || Date.now();
      url += (url.indexOf('?') === -1 ? '?' : '&') + 'v=' + version;
    }

    // When the caller passes cache:'no-store', honor it — skip the
    // stale-while-revalidate layer entirely so a freshly-built data file is
    // picked up on the same page session (otherwise the cached stale value is
    // returned immediately and the new fetch only revalidates in the background,
    // which never updates already-rendered UI).
    var bypassCache = !!(options && options.cache === 'no-store');
    var cacheKey = (isLocal && !bypassCache) ? '_fh_' + relativePath : null;

    if (!bypassCache) {
      // Stale-while-revalidate: serve stale cache immediately, revalidate in background.
      var cached = cacheKey ? readCache(cacheKey) : null;
      if (cached && cached.stale) {
        fetchAndCache(cacheKey, url, maxRetries, timeoutMs, options, relativePath, true);
        return Promise.resolve(cached.value);
      }
      if (cached && !cached.stale) {
        return Promise.resolve(cached.value);
      }
    }

    return fetchAndCache(cacheKey, url, maxRetries, timeoutMs, options, relativePath, false);
  }

  function fetchAndCache(cacheKey, url, maxRetries, timeoutMs, options, relativePath, background) {
    if (_inflightRequests[url]) return _inflightRequests[url];

    function attempt(n) {
      return new Promise(function (resolve, reject) {
        var controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
        var timer = controller
          ? setTimeout(function () { controller.abort(); }, timeoutMs)
          : null;

        var fetchOptions = Object.assign({}, options || {});
        if (controller) fetchOptions.signal = controller.signal;

        fetch(url, fetchOptions)
          .then(function (res) {
            if (timer) clearTimeout(timer);
            if (!res.ok) {
              var httpErr = new Error('HTTP ' + res.status + ' for ' + url);
              // The member site answers a sign-in that ran out with 401 or 403.
              if (res.status === 401 || res.status === 403) httpErr.signin = true;
              throw httpErr;
            }
            return res.json();
          })
          .then(function (data) {
            if (cacheKey) writeCache(cacheKey, data);
            resolve(data);
          })
          .catch(function (err) {
            if (timer) clearTimeout(timer);
            if (n < maxRetries) {
              // Exponential backoff: 500ms, 1000ms, 2000ms
              setTimeout(function () {
                attempt(n + 1).then(resolve).catch(reject);
              }, 500 * Math.pow(2, n - 1));
            } else {
              var pathLabel = (function () {
                try { return new URL(url).pathname; } catch (e) { return relativePath; }
              }());
              console.error('[fetch-helper] Failed to load "' + relativePath + '" after ' + maxRetries + ' attempts:', err);
              // Record to window.dataFetchErrors for monitoring
              window.dataFetchErrors.push({
                path: relativePath,
                url: url,
                error: err ? (err.message || String(err)) : 'unknown',
                timestamp: new Date().toISOString()
              });
              if (!background) {
                if (err && err.signin) {
                  showErrorBanner(pathLabel, 'Your sign-in may have run out while this page was open. Reload the page to sign in again.');
                } else {
                  showErrorBanner(pathLabel);
                }
                updateStatusPanel('Failed to load ' + pathLabel);
              }
              reject(err);
            }
          });
      });
    }

    var promise = attempt(1).then(function (data) {
      delete _inflightRequests[url];
      return data;
    }, function (err) {
      delete _inflightRequests[url];
      throw err;
    });
    _inflightRequests[url] = promise;
    return promise;
  }

  /**
   * Drop cache entries larger than CACHE_MAX_CHARS, including those written
   * before the limit existed, so the space returns to the user's saved work.
   */
  function pruneOversizeCache() {
    try {
      for (var i = localStorage.length - 1; i >= 0; i--) {
        var key = localStorage.key(i);
        if (key && key.indexOf('_fh_') === 0) {
          var raw = localStorage.getItem(key);
          if (raw && raw.length > CACHE_MAX_CHARS) localStorage.removeItem(key);
        }
      }
    } catch (e) {
      // Storage unavailable: nothing to prune.
    }
  }
  pruneOversizeCache();

  // Expose on window
  window.resolveAssetUrl = resolveAssetUrl;
  window.safeFetchJSON   = safeFetchJSON;
  window.fetchWithTimeout = fetchWithTimeout;
})();
