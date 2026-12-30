/**
 * hna-renderers.js
 * Responsibility: DOM render functions for Housing Needs Assessment.
 * Dependencies: window.HNAState, window.HNAUtils
 * Exposes: window.HNARenderers
 */
(function () {
  'use strict';

  // Shorthand accessors
  function S() { return window.HNAState; }
  function U() { return window.HNAUtils; }

  function homeValueInfo(profile) {
    return U().homeValueInfo ? U().homeValueInfo(profile) : { value: null, display: null, sourceLabel: 'ACS DP04_0089E', asOf: null };
  }

  /** Set the home value card's heading (the .k beside #statHomeValue). */
  function _setHomeValueCardLabel(text) {
    const v = document.getElementById('statHomeValue');
    const card = v && v.closest ? v.closest('.stat') : null;
    const k = card && card.querySelector('.k');
    if (k && text) k.textContent = text;
  }

  function dataScopeBadge(scope, options) {
    if (window.DataScope && typeof window.DataScope.scopeBadge === 'function') {
      return window.DataScope.scopeBadge(scope, options || {});
    }
    return '';
  }

  function chasTierSourceLabel(source) {
    if (source === 'place-chas') return 'TIGER place-CHAS';
    if (source === 'county-chas') return 'County CHAS Table 7';
    if (source === 'statewide-chas') return 'Colorado CHAS, all counties';
    return 'CO statewide baseline — low confidence';
  }

  function placeChasDisclosure(geoid) {
    if (!window.PlaceChas || typeof window.PlaceChas.disclosure !== 'function') return null;
    return window.PlaceChas.disclosure(geoid);
  }

  function placeChasDisclosureHtml(geoid) {
    const disclosure = placeChasDisclosure(geoid);
    if (!disclosure) return '';
    const color = disclosure.fallback || disclosure.lowCoverage
      ? 'var(--warn,#d97706)'
      : 'var(--muted)';
    return '<span class="place-chas-disclosure" style="color:' + color + '">' +
      escHtml(disclosure.text) + '</span>';
  }

  /**
   * escHtml — escape a string for safe insertion into innerHTML.
   * @param {*} v - value to escape
   * @returns {string}
   */
  function escHtml(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * safeUrl — returns the URL if it uses an http(s) scheme; otherwise returns '#'.
   * Prevents javascript: and data: URL injection in href attributes.
   * @param {string} url
   * @returns {string}
   */
  function safeUrl(url) {
    if (!url) return '#';
    return /^https?:\/\//i.test(url) ? url : '#';
  }

  const DECISION_STRIP_DEFAULTS = {
    // `absent` means: the section that computes this tile is not on this page
    // at all, so no value is ever coming. Set by the owning renderer, not
    // guessed here — see renderHnaScorecardPanel / renderAffordableOwnershipNeed.
    need: { value: '—', read: 'Loading', href: '#hnaScorecardPanel', tone: '' },
    affordability: { value: '—', read: 'Loading', href: '#statRentBurden', tone: '' },
    production: { value: '—', read: 'Loading', href: '#statUnitsNeed', tone: '' },
    ownership: { value: '—', read: 'Loading', href: '#affordable-ownership-need-section', tone: '' },
    confidence: { value: '—', read: 'Loading', href: '#hnaGapCoveragePanel', tone: '' },
  };

  function _decisionTone(read) {
    const t = String(read || '').toLowerCase();
    if (/unavailable|not available|\bna\b|n\/a/.test(t)) return 'unavailable';
    if (/high data|ready|available|lower|low/.test(t)) return 'ready';
    if (/highest|high|acute|limited/.test(t)) return 'high';
    if (/elevated|moderate|verify|medium|gap remains/.test(t)) return 'moderate';
    return '';
  }

  function _decisionReadFromPct(pct) {
    if (pct == null || !Number.isFinite(Number(pct))) return 'Unavailable';
    const v = Number(pct);
    if (v >= 50) return 'High';
    if (v >= 35) return 'Elevated';
    if (v >= 20) return 'Moderate';
    return 'Lower';
  }

  function _decisionState() {
    const state = S() && S().state;
    if (!state) return null;
    state.decisionStrip = state.decisionStrip || {};
    Object.keys(DECISION_STRIP_DEFAULTS).forEach(function (key) {
      state.decisionStrip[key] = state.decisionStrip[key] || Object.assign({}, DECISION_STRIP_DEFAULTS[key]);
    });
    return state.decisionStrip;
  }

  /**
   * Same-page anchor -> the page that actually defines it.
   *
   * The generated assessment views (scripts/hna/build_hna_views.py) each carry
   * a subset of the sections, and these hrefs come from JS constants, not from
   * the markup — so a tile pointing at a section that view dropped is a dead
   * click that editing the HTML cannot fix. Each view publishes
   * window.HNA_VIEW_ANCHORS; the canonical page publishes none and is
   * unaffected.
   */
  function _resolveAnchor(href) {
    if (typeof href !== 'string' || href.charAt(0) !== '#') return href;
    const id = href.slice(1);
    if (!id || document.getElementById(id)) return href;
    const where = (window.HNA_VIEW_ANCHORS || {})[id];
    return where && where.page ? where.page + href : href;
  }

  // While a place is loading, the strip holds its place on the page: every
  // tile no renderer has reported on yet shows a quiet placeholder instead of
  // being left out. Tiles used to appear one at a time above the hero, each
  // pushing the page down (on a phone, most of the layout shift Codex measured
  // in the 31 Oct 2026 audit, F9). Armed by the controller when a load
  // starts, settled when it ends; a tile still unreported then is dropped,
  // as before.
  let _stripArmed = false;
  const _stripReported = Object.create(null);

  function armDecisionStrip() {
    _stripArmed = true;
    Object.keys(_stripReported).forEach(function (k) { delete _stripReported[k]; });
    _paintDecisionStrip();
  }

  function settleDecisionStrip() {
    _stripArmed = false;
    _settleJurisdictionBanner();
    _paintDecisionStrip();
  }

  // The page pre-arms the "Analyzing <place>" banner for a linked place (F9).
  // If the load ends (or never starts: unknown place) and nothing filled it,
  // give the space back. Not called from clearDecisionStrip(): that runs at
  // the start of every load, before the banner can fill.
  function _settleJurisdictionBanner() {
    const banner = document.getElementById('hnaJurisdictionBanner');
    if (!banner || !banner.hasAttribute('data-pending')) return;
    banner.removeAttribute('data-pending');
    banner.hidden = true;
  }

  function _paintDecisionStrip() {
    const strip = document.getElementById('hnaDecisionStrip');
    if (!strip) return;
    const state = _decisionState();
    if (!state) return;
    let hasValue = false;
    let hasPending = false;
    Object.keys(DECISION_STRIP_DEFAULTS).forEach(function (key) {
      const tile = strip.querySelector('[data-decision-key="' + key + '"]');
      const data = Object.assign({}, DECISION_STRIP_DEFAULTS[key], state[key] || {});
      if (!tile) return;
      const valueEl = document.getElementById('decision' + key.charAt(0).toUpperCase() + key.slice(1) + 'Value');
      const readEl = document.getElementById('decision' + key.charAt(0).toUpperCase() + key.slice(1) + 'Read');
      if (valueEl) valueEl.textContent = data.value || '—';
      if (readEl) readEl.textContent = data.read || 'Loading';
      const rawHref = data.href || DECISION_STRIP_DEFAULTS[key].href;
      const href = _resolveAnchor(rawHref);
      tile.setAttribute('href', href);

      // A tile is fed by the renderer that owns its section. On a view without
      // that section the renderer returns early (see renderHnaScorecardPanel),
      // so the tile keeps its placeholder for good — an em dash sitting in a
      // row of real numbers, which reads as a broken metric rather than an
      // absent one. Drop it. Tiles whose value is computed from data rather
      // than from the section (production: 20-yr need) still populate and are
      // kept, cross-linked to the view that shows the workings.
      // Hide a tile only when its own renderer has said the section is missing
      // AND nothing has since supplied a value. Inferring this from the href
      // instead would have hidden 'production', which is computed from data
      // rather than from the section and populates on every view.
      const empty = !data.value || data.value === '—' || data.value === 'Loading';
      // A tile with nothing in it is never shown, whether or not its renderer
      // has reached the point of declaring the section absent. The strip
      // unhides as soon as ANY tile has a value (see `hasValue` below), so
      // gating only on `absent` put every not-yet-reported tile on screen
      // reading "— Loading" — a card that looks broken rather than pending,
      // and one that may sit there for as long as its renderer takes.
      // Measured on production 2026-09-19: the strip appeared at 738ms and
      // 'production' read "— Loading" until 17.6s.
      // Since 2026-10-31 (F9) the one exception is a load in progress: a tile
      // no renderer has reported on yet shows as a placeholder bar
      // (data-pending; its text is not drawn), so the strip keeps its size
      // instead of pushing the page down tile by tile. When the load settles,
      // the rule above applies again.
      const pending = empty && _stripArmed && !_stripReported[key];
      tile.hidden = empty && !pending;
      if (pending) { tile.setAttribute('data-pending', ''); hasPending = true; }
      else tile.removeAttribute('data-pending');
      if (href !== rawHref && !empty && readEl) {
        const where = (window.HNA_VIEW_ANCHORS || {})[rawHref.slice(1)];
        if (where && where.label) readEl.title = 'Shown in full on ' + where.label;
      }
      const tone = data.tone || _decisionTone(data.read);
      if (tone) tile.setAttribute('data-tone', tone);
      else tile.removeAttribute('data-tone');
      if (data.value && data.value !== '—' && data.value !== 'Loading') hasValue = true;
    });
    strip.hidden = !hasValue && !hasPending;
    if (hasPending) strip.setAttribute('aria-busy', 'true');
    else strip.removeAttribute('aria-busy');
  }

  function updateDecisionStrip(patch) {
    const state = _decisionState();
    if (!state || !patch) return;
    Object.keys(patch).forEach(function (key) {
      if (!DECISION_STRIP_DEFAULTS[key]) return;
      state[key] = Object.assign({}, state[key] || DECISION_STRIP_DEFAULTS[key], patch[key] || {});
      _stripReported[key] = true;
    });
    _paintDecisionStrip();
  }

  function clearDecisionStrip() {
    const state = S() && S().state;
    if (state) state.decisionStrip = null;
    _stripArmed = false;
    Object.keys(_stripReported).forEach(function (k) { delete _stripReported[k]; });
    _paintDecisionStrip();
  }

  // ---------------------------------------------------------------------------
  // Chart theme / core utilities
  // ---------------------------------------------------------------------------

  /**
   * Returns a color palette object keyed to CSS custom properties.
   * Used by all Chart.js instances for consistent theming.
   */
  function chartTheme() {
    const style = getComputedStyle(document.documentElement);
    const get = (v, fb) => style.getPropertyValue(v).trim() || fb;
    return {
      text:   get('--text',   '#1a1a2e'),
      muted:  get('--muted',  '#5a6a7a'),
      border: get('--border', '#d0d7de'),
      accent: get('--accent', '#096e65'),
      c1:     get('--chart-1','#096e65'),
      c2:     get('--chart-2','#2563eb'),
      c3:     get('--chart-3','#d97706'),
      c4:     get('--chart-4','#7c3aed'),
      c5:     get('--chart-5','#dc2626'),
      c6:     get('--chart-6','#059669'),
      c7:     get('--chart-7','#0891b2'),
    };
  }

  /**
   * makeChart — create or recreate a Chart.js chart on a canvas context.
   * Destroys any existing chart registered under the same canvas id so that
   * repeated calls do not leak Chart instances.
   *
   * @param {CanvasRenderingContext2D} ctx - 2D context from canvas.getContext('2d')
   * @param {object} config - Chart.js configuration object
   * @returns {Chart} The new Chart instance
   */
  function makeChart(ctx, config) {
    const id = ctx.canvas.id;
    const charts = S().charts;
    if (charts[id]) charts[id].destroy();
    charts[id] = new Chart(ctx, config);
    return charts[id];
  }

  function setChartScopeNote(canvasId, message) {
    const canvas = document.getElementById(canvasId);
    const box = canvas && canvas.closest ? canvas.closest('.chart-box, .timeline-chart') : null;
    const parent = box && box.parentElement;
    if (!parent) return;
    let note = parent.querySelector('[data-hna-chart-scope-note="' + canvasId + '"]');
    if (!message) {
      if (note) note.remove();
      return;
    }
    if (!note) {
      note = document.createElement('p');
      note.setAttribute('data-hna-chart-scope-note', canvasId);
      note.style.cssText = 'font-size:1rem;color:var(--muted);margin:6px 0 0;font-style:italic;';
      box.insertAdjacentElement('afterend', note);
    }
    note.textContent = message;
  }

  /* ──────────────────────────────────────────────────────────────
     F216 — Axis-label helpers + pie-slice % overlay plugin.

     Pre-F216, most HNA charts shipped tick labels but no axis title,
     so a casual reader saw bars + numbers and had to read the chart
     caption to figure out what the bars represented. Adding inline
     axis titles (the small label below the x-axis or rotated next
     to the y-axis) is the universally-expected affordance.

     The pie-percent plugin draws the share each slice represents
     directly on the slice arc, so a 2-swatch tenure doughnut reads
     "Owner 80% / Renter 20%" without users hovering for the tooltip.
     Registered globally (once) so every doughnut + pie picks it up.
     ────────────────────────────────────────────────────────────── */
  function axisOpts(labelText, opts) {
    var t = chartTheme();
    opts = opts || {};
    var base = {
      ticks: { color: t.muted },
      grid:  { color: t.border },
      title: {
        display: !!labelText,
        text: labelText || '',
        color: t.muted,
        font: { size: 11, weight: '600' },
        padding: { top: 4, bottom: 2 },
      },
    };
    // Pass through optional ticks callback (e.g. '$' or '%' formatting).
    if (opts.tickCallback) base.ticks.callback = opts.tickCallback;
    if (opts.beginAtZero != null) base.beginAtZero = opts.beginAtZero;
    if (opts.max != null) base.max = opts.max;
    if (opts.position) base.position = opts.position;
    if (opts.gridOff) base.grid = { drawOnChartArea: false, color: t.border };
    return base;
  }

  // Shorthand axis presets used across the renderers.
  function pctAxis(labelText) {
    return axisOpts(labelText, { tickCallback: function (v) { return v + '%'; }, beginAtZero: true });
  }
  function dollarAxis(labelText) {
    return axisOpts(labelText, {
      tickCallback: function (v) {
        if (v >= 1000) return '$' + (v / 1000).toFixed(v >= 10000 ? 0 : 1) + 'k';
        return '$' + v;
      },
      beginAtZero: true,
    });
  }
  function countAxis(labelText) {
    return axisOpts(labelText, {
      tickCallback: function (v) { return Number(v).toLocaleString('en-US'); },
      beginAtZero: true,
    });
  }
  function categoryAxis(labelText) {
    return axisOpts(labelText);
  }

  // Expose for any external module that wants to align with the same style.
  // Renderers below reference these via closure.
  var _axisHelpers = { axisOpts: axisOpts, pctAxis: pctAxis, dollarAxis: dollarAxis, countAxis: countAxis, categoryAxis: categoryAxis };

  /* Pie-percent plugin — registered once, ON BY DEFAULT for every
     doughnut + pie. Reads dataset values, computes percentages, draws
     them centered on each slice arc. Skips slices below 4% (too small
     to read), and honors the existing chart palette. */
  (function _registerPiePercentPlugin() {
    if (typeof Chart === 'undefined' || !Chart.register || Chart.__hnaPiePctRegistered) return;
    Chart.register({
      id: 'hnaPiePercent',
      afterDatasetsDraw: function (chart) {
        var type = chart && chart.config && chart.config.type;
        if (type !== 'pie' && type !== 'doughnut') return;
        // Skip when the chart explicitly opted out.
        if (chart.options && chart.options.plugins && chart.options.plugins.hnaPiePercent === false) return;
        var ctx = chart.ctx;
        var dataset = chart.data && chart.data.datasets && chart.data.datasets[0];
        if (!dataset || !Array.isArray(dataset.data)) return;
        var total = dataset.data.reduce(function (a, b) { return a + (Number(b) || 0); }, 0);
        if (!total) return;
        var meta = chart.getDatasetMeta(0);
        if (!meta || !meta.data) return;
        ctx.save();
        ctx.font = '600 11px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        meta.data.forEach(function (arc, i) {
          var val = Number(dataset.data[i]) || 0;
          var pct = (val / total) * 100;
          if (pct < 4) return; // too thin to render readably
          var pos = arc.tooltipPosition ? arc.tooltipPosition() : { x: arc.x, y: arc.y };
          // Pick legible ink: dark text on light fills, white on dark.
          var fill = (Array.isArray(dataset.backgroundColor) ? dataset.backgroundColor[i] : dataset.backgroundColor) || '#444';
          ctx.fillStyle = _textColorOn(fill);
          ctx.fillText(pct.toFixed(0) + '%', pos.x, pos.y);
        });
        ctx.restore();
      },
    });
    Chart.__hnaPiePctRegistered = true;
  })();

  // Pick a foreground that contrasts with a hex fill — tiny luminance check.
  function _textColorOn(hex) {
    var h = String(hex || '').replace('#', '');
    if (h.length === 3) h = h[0]+h[0]+h[1]+h[1]+h[2]+h[2];
    if (h.length !== 6) return '#ffffff';
    var r = parseInt(h.substr(0,2), 16);
    var g = parseInt(h.substr(2,2), 16);
    var b = parseInt(h.substr(4,2), 16);
    // Relative luminance per W3C (approximate, fast).
    var L = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    return L > 0.55 ? '#1a1a2e' : '#ffffff';
  }

  /**
   * showChartLoading — show a loading overlay inside .chart-box for the given canvas ID.
   * @param {string} canvasId
   */
  function showChartLoading(canvasId) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const box = canvas.closest('.chart-box') || canvas.parentElement;
    if (!box) return;
    let overlay = box.querySelector('.chart-loading-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.className = 'chart-loading-overlay';
      overlay.setAttribute('aria-hidden', 'true');
      overlay.style.cssText =
        'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;' +
        'background:rgba(var(--bg-rgb,255,255,255),0.92);z-index:2;font-size:1rem;color:var(--text-strong);font-weight:600;';
      overlay.textContent = 'Loading…';
      box.style.position = 'relative';
      box.appendChild(overlay);
    }
    overlay.style.display = 'flex';
  }

  /**
   * hideChartLoading — hide the loading overlay for the given canvas ID, or all overlays if omitted.
   * @param {string} [canvasId]
   */
  function hideChartLoading(canvasId) {
    if (canvasId) {
      const canvas = document.getElementById(canvasId);
      if (!canvas) return;
      const box = canvas.closest('.chart-box') || canvas.parentElement;
      if (!box) return;
      const overlay = box.querySelector('.chart-loading-overlay');
      if (overlay) overlay.style.display = 'none';
    } else {
      document.querySelectorAll('.chart-loading-overlay').forEach(el => {
        el.style.display = 'none';
      });
    }
  }

  /**
   * showAllChartsLoading — show loading overlays on all chart canvases in the DOM.
   */
  function showAllChartsLoading() {
    _ensureBedroomNeedCanvas();
    document.querySelectorAll('canvas[id^="chart"]').forEach(canvas => {
      showChartLoading(canvas.id);
    });
  }

  // ---------------------------------------------------------------------------
  // Banner / stat card utilities
  // ---------------------------------------------------------------------------

  /**
   * setBanner — display (or clear) the top-of-page status banner.
   * @param {string} message - Text to display; pass '' to hide the banner.
   * @param {'info'|'warn'|'error'} [level='info']
   */
  function setBanner(message, level) {
    const banner = S().els && S().els.banner;
    if (!banner) return;
    banner.className = 'banner';
    if (message) {
      banner.textContent = message;
      banner.classList.add('show', level || 'info');
    }
  }

  /**
   * clearStats — reset all stat card text to '—' so stale data is not shown
   * while a new geography loads.
   */
  function clearStats() {
    _snapshotToken += 1;
    const els = S().els;
    if (!els) return;
    const fields = [
      'statPop','statMhi','statHomeValue','statRent','statTenure',
      'statRentBurden','statIncomeNeed','statCommute',
      'statBaseUnits','statTargetVac','statUnitsNeed','statUnitsNeedBasis','statNetMig',
      'statLihtcCount','statLihtcUnits','statQctCount','statDdaStatus','statDdaNote',
    ];
    fields.forEach(id => {
      if (els[id]) els[id].textContent = '—';
    });
    // HUD's count belongs to the geography it was drawn for.
    renderChasAvailableShortfall(null, null);
    // A margin belongs to the figure it was shown with; it goes with it.
    document.querySelectorAll('[data-acs-tier]').forEach((el) => {
      el.textContent = '—';
      delete el.dataset.acsTier;
    });
    if (els.statUnitsNeedBasis) els.statUnitsNeedBasis.dataset.basis = 'unavailable';
    clearNeedReconciliation();
    clearDecisionStrip();
  }

  /** The need reconciliation (hna-controller.js renderNeedReconciliation)
   *  explains the figures the resets blank; it goes with them, or it would
   *  explain the previous geography's figures under the new one's name. */
  function clearNeedReconciliation() {
    const recon = document.getElementById('hnaNeedReconciliation');
    if (recon) { recon.textContent = ''; recon.hidden = true; }
    if (S() && S().state) S().state.needReconciliation = null;
  }

  // ---------------------------------------------------------------------------
  // Map / boundary rendering
  // ---------------------------------------------------------------------------

  /**
   * renderBoundary — draw or replace the GeoJSON boundary layer on the HNA map.
   * @param {GeoJSON.FeatureCollection} gj
   * @param {string} geoType - 'county'|'place'|'cdp'|'state'
   */
  function renderBoundary(gj, geoType) {
    if (!window.L || !S().map) return;
    if (S().boundaryLayer) {
      S().boundaryLayer.remove();
      S().boundaryLayer = null;
    }
    if (!gj || !gj.features || gj.features.length === 0) return;
    const styles = U().BOUNDARY_STYLES || {};
    const style = styles[geoType] || { color: '#096e65', weight: 2, fillOpacity: 0.04 };
    S().boundaryLayer = L.geoJSON(gj, { style }).addTo(S().map);
    try {
      const bounds = S().boundaryLayer.getBounds();
      if (bounds.isValid()) {
        S().map.fitBounds(bounds, { padding: [20, 20] });
      }
    } catch (_) { /* ignore invalid bounds */ }
  }

  // ---------------------------------------------------------------------------
  // Executive snapshot rendering
  // ---------------------------------------------------------------------------

  // Bumped by every snapshot render and every reset, so a margins file that
  // arrives late never writes onto a newer geography's cards.
  let _snapshotToken = 0;

  /**
   * applySnapshotReliability — put the Census margin of error and reliability
   * in each snapshot card's source line, with the year and series the figure
   * actually came from (data/hna/acs-reliability.json). A card is left as it
   * is when its number is not the estimate the file describes.
   * @param {Array<{id:string, field:string, value:?number, unit:string, table:string, caveat?:string}>} cards
   * @returns {Promise<number>} how many cards were annotated
   */
  async function applySnapshotReliability(geoid, geoType, cards, token) {
    const R = window.ACSReliability;
    if (!R || !geoid) return 0;
    const file = await R.load();
    if (!file || token !== _snapshotToken) return 0;
    let n = 0;
    cards.forEach((c) => {
      const el = document.getElementById(c.id);
      // The first field whose estimate is the number shown. An entry with no
      // year matched no published estimate, so it has no source to name.
      const e = (c.fields || [c.field]).map((f) => R.forValue(geoid, f, c.value)).find(Boolean);
      if (!el || !e || !e.y || !e.s) return;
      const margin = R.describe(e, c.unit);
      // The label is the link, from the figure's own year and series. It may
      // break after the year on a narrow card, but never inside "5-year DP04".
      // Links here are inline-flex 44px tap targets (css/responsive.css),
      // which drop the space between the two parts, so the gap and the wrap
      // are set on the link itself. A caveat (the raw ACS home value floor)
      // follows the label. A 1-year figure ends with its 5-year twin.
      const url = U().censusSourceUrl(e.y, e.s, c.table, geoType, geoid);
      const nowrap = (t) => `<span style="white-space:nowrap">${escHtml(t)}</span>`;
      const label = `${nowrap(`ACS ${e.y}`)} ${nowrap(`${R.seriesLabel(e)} ${c.table}`)}`;
      const source = (url
        ? `<a href="${url}" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline;flex-wrap:wrap;column-gap:.3em" title="View the source table on data.census.gov">${label}</a>`
        : label) + (c.caveat ? ' · ' + escHtml(c.caveat) : '');
      const five = R.fiveYear(e, c.unit);
      el.innerHTML = (margin ? `<span class="acs-moe" style="display:block">${escHtml(margin)}</span>` : '') + source
        + (five ? `<span class="acs-five" style="display:block">${escHtml(five)}</span>` : '');
      el.dataset.acsTier = e.t || (e.m == null ? 'no_margin' : '');
      n += 1;
    });
    return n;
  }

  /**
   * renderSnapshot — populate the executive summary stat cards.
   * @param {object} profile  - ACS DP-series profile object
   * @param {object|null} s0801 - ACS S0801 commute table (or null)
   * @param {string} label    - Human-readable geography label
   * @param {object|null} prevProfile - Prior period profile for YoY deltas
   */
  function renderSnapshot(profile, s0801, label, prevProfile) {
    const token = ++_snapshotToken;
    const els = S().els;
    if (!els || !profile) return Promise.resolve(0);

    const fmtNum   = U().fmtNum;
    const fmtMoney = U().fmtMoney;
    const fmtPct   = U().fmtPct;
    const safeNum  = U().safeNum;

    const yr = profile._acsYear   || null;
    const sr = profile._acsSeries || null;
    const geoType = profile._geoType || null;
    const geoid   = profile._geoid   || null;

    // Geography context pill
    if (els.geoContextPill) {
      els.geoContextPill.textContent = label || '';
    }

    // Population (DP05_0001E)
    const pop = safeNum(profile.DP05_0001E);
    if (els.statPop) els.statPop.textContent = pop !== null ? fmtNum(pop) : '—';
    if (els.statPopSrc) els.statPopSrc.innerHTML = U().srcLink('DP05', yr, sr, 'DP05', geoType, geoid);

    // Static stat notes that name an ACS profile table get the same dated
    // link, from the profile actually loaded (year and series vary by place).
    document.querySelectorAll('[data-acs-src]').forEach(function (el) {
      if (el.dataset.acsLabel == null) el.dataset.acsLabel = el.textContent.replace(/^ACS\s+/, '');
      var table = el.getAttribute('data-acs-src');
      el.innerHTML = (el.dataset.acsLabel ? escHtml(el.dataset.acsLabel) + ' · ' : 'Source: ') + U().srcLink(table, yr, sr, table, geoType, geoid);
    });

    // Median Household Income (DP03_0062E)
    const mhi = safeNum(profile.DP03_0062E);
    if (els.statMhi) els.statMhi.textContent = mhi !== null ? fmtMoney(mhi) : '—';
    if (els.statMhiSrc) els.statMhiSrc.innerHTML = U().srcLink('DP03', yr, sr, 'DP03', geoType, geoid);

    // Median Home Value. Prefer the display cascade (ZHVI current-market,
    // county-adjusted estimate, otherwise raw ACS floor); keep DP04_0089E
    // as the raw ACS field.
    const homeInfo = homeValueInfo(profile);
    const homeVal = homeInfo.value;
    if (els.statHomeValue) els.statHomeValue.textContent = homeVal !== null ? fmtMoney(homeVal) : '—';
    // The card names the reading it shows: a Zillow index is a typical value,
    // and only the Census figure is a median.
    _setHomeValueCardLabel(U().homeValueLabel ? U().homeValueLabel(homeInfo) : 'Median home value');
    if (els.statHomeValueSrc) {
      if (homeInfo.display) {
        els.statHomeValueSrc.textContent = U().homeValueSourceText ? U().homeValueSourceText(homeInfo) : homeInfo.sourceText;
      } else {
        const sourceLink = U().srcLink('DP04', yr, sr, 'DP04', geoType, geoid).replace(/^ACS(?:\s+\d{4})?\s+DP04/, '');
        els.statHomeValueSrc.innerHTML = escHtml(homeInfo.sourceText || U().homeValueSourceText(homeInfo)) + sourceLink;
      }
    }

    // Median Gross Rent (DP04_0134E)
    const rent = safeNum(profile.DP04_0134E);
    if (els.statRent) els.statRent.textContent = rent !== null ? fmtMoney(rent) : '—';
    if (els.statRentSrc) els.statRentSrc.innerHTML = U().srcLink('DP04', yr, sr, 'DP04', geoType, geoid);

    // Tenure: % renter-occupied (DP04_0047PE)
    const renterPct = safeNum(profile.DP04_0047PE);
    if (els.statTenure) els.statTenure.textContent = renterPct !== null ? fmtPct(renterPct) : '—';
    if (els.statTenureSrc) els.statTenureSrc.innerHTML = U().srcLink('DP04', yr, sr, 'DP04', geoType, geoid);

    // Rent burden: % paying 30%+ of income on rent (DP04_0141PE + DP04_0142PE)
    const rb30 = U().rentBurden30Plus ? U().rentBurden30Plus(profile) : null;
    if (els.statRentBurden) {
      els.statRentBurden.textContent = rb30 !== null ? fmtPct(rb30) : '—';
      els.statRentBurden.removeAttribute('title');
    }
    if (els.statRentBurdenSrc) els.statRentBurdenSrc.innerHTML = U().srcLink('DP04', yr, sr, 'DP04', geoType, geoid);
    updateDecisionStrip({
      affordability: {
        value: rb30 !== null ? fmtPct(rb30) : '—',
        read: _decisionReadFromPct(rb30),
        href: '#statRentBurden',
      },
    });
    // A share the ranking index rejected is not shown (U().acsBurdenRejected).
    if (rb30 !== null && U().acsBurdenRejected) {
      U().acsBurdenRejected(geoid).then(function (rejected) {
        if (!rejected || token !== _snapshotToken) return;
        if (els.statRentBurden) {
          els.statRentBurden.textContent = '—';
          els.statRentBurden.title = 'The ACS share for this place contradicts its HUD CHAS severe-burden share, so it is not shown.';
        }
        updateDecisionStrip({ affordability: { value: '—', read: _decisionReadFromPct(null), href: '#statRentBurden' } });
      });
    }

    // Income needed to buy the median home at the 30%-rule front-end
    // ratio. computeIncomeNeeded takes a scalar home value and returns
    // an object { annualIncome, ... } — earlier we were passing the
    // whole profile and then formatting the object, which rendered as
    // "—" (the function returned null on NaN input).
    const incRes = U().computeIncomeNeeded && !homeInfo.suppressIncomeToOwn
      ? U().computeIncomeNeeded(homeVal)
      : null;
    const incNeeded = incRes && Number.isFinite(incRes.annualIncome)
      ? incRes.annualIncome
      : null;
    if (els.statIncomeNeed) {
      els.statIncomeNeed.textContent = incNeeded !== null ? fmtMoney(incNeeded) : '—';
    }
    if (els.statIncomeNeedNote) {
      if (homeInfo.suppressIncomeToOwn) {
        els.statIncomeNeedNote.textContent = 'Income-to-own suppressed: local owner-value data is too low-confidence.';
      } else if (mhi !== null && incNeeded !== null) {
        const gap = incNeeded - mhi;
        els.statIncomeNeedNote.textContent =
          gap > 0
            ? `Median HH income is $${fmtNum(Math.round(gap))} below what's needed.`
            : 'Median income meets or exceeds the income needed.';
      }
    }
    const incomeNeedSrc = document.getElementById('statIncomeNeedSrc');
    if (incomeNeedSrc) {
      const sourceText = U().homeValueSourceText ? U().homeValueSourceText(homeInfo) : homeInfo.sourceText;
      const rateA = U().AFFORD || {};
      // Sensitivity: the same home one point lower, so a reader sees how much
      // the dated rate moves the answer without a second rate in the headline.
      const lowerRate = Number.isFinite(rateA.rateAnnual) ? rateA.rateAnnual - 0.01 : null;
      const lowerRes = incNeeded !== null && lowerRate > 0 ? U().computeIncomeNeeded(homeVal, { rateAnnual: lowerRate }) : null;
      const lowerText = lowerRes && Number.isFinite(lowerRes.annualIncome)
        ? ' · at ' + (lowerRate * 100).toFixed(2) + '% it would be ' + fmtMoney(lowerRes.annualIncome)
        : '';
      incomeNeedSrc.textContent = (sourceText || 'Home-value source unavailable') + ' · ' +
        (Number.isFinite(rateA.rateAnnual)
          ? (rateA.rateAnnual * 100).toFixed(2) + '% mortgage rate, ' + rateA.rateSource + lowerText
          : 'mortgage rate unavailable, so income needed is not shown');
    }

    // Commute (S0801 mean travel time C01_046E)
    let commute = null;
    if (s0801) {
      commute = safeNum(s0801.S0801_C01_046E || s0801.S0801_C01_046);
      if (els.statCommute) els.statCommute.textContent = commute !== null ? `${Math.round(commute)} min` : '—';
      if (els.statCommuteSrc) {
        const sYear = s0801._acsYear || yr;
        const sSeries = s0801._acsSeries || 'acs5';
        els.statCommuteSrc.innerHTML =
          U().srcLink('S0801 mean travel time (min)', sYear, sSeries, 'S0801', geoType, geoid);
      }
    }

    // Narrative
    if (els.execNarrative) {
      try {
        const narrative = window.HNANarratives && window.HNANarratives.buildExecutiveSummary
          ? window.HNANarratives.buildExecutiveSummary(profile, label)
          : null;
        if (narrative) {
          // F215 — buildExecutiveSummary returns multi-paragraph HTML
          // (4 templated paragraphs derived from data). Detect the
          // wrapper class so legacy plain-text returns still render
          // safely via textContent.
          if (/^\s*<(div|p)\b/i.test(narrative) && narrative.indexOf('hna-narrative-html') !== -1) {
            els.execNarrative.innerHTML = narrative;
            // The wrapper is itself a <div>; if the placeholder was a
            // <p>, swap the role so semantics + spacing line up.
            els.execNarrative.classList.add('hna-narrative-mount');
          } else {
            els.execNarrative.textContent = narrative;
          }
        }
      } catch (_) { /* narrative is optional */ }
    }

    // Margins of error. Home value has one only when the card shows the raw
    // ACS figure; a Zillow-based or county-adjusted value is not that estimate.
    // The cascade's own "as of" is not used for the label: it says 2020-2024
    // 5-year for figures that are 2019-2023 or 1-year. Its raw figure is a copy
    // of DP04_0089E from when the cascade was built, so the file carries an
    // entry for the figure shown (median_home_value) as well as for the stored
    // DP04_0089E, and either is used only when its estimate is that figure.
    const homeIsAcs = !homeInfo.display || homeInfo.display.source === 'acs_raw';
    const homeCaveat = homeInfo.display
      ? ['raw floor', homeInfo.confidence ? `${homeInfo.confidence} confidence` : null,
        homeInfo.lowConfidence ? 'no current city index' : null,
        homeInfo.display.review_flag ? homeInfo.display.review_flag.note : null].filter(Boolean).join(' · ')
      : null;
    const cards = [
      { id: 'statPopSrc', field: 'DP05_0001E', value: pop, unit: 'count', table: 'DP05' },
      { id: 'statMhiSrc', field: 'DP03_0062E', value: mhi, unit: 'money', table: 'DP03' },
      { id: 'statRentSrc', field: 'DP04_0134E', value: rent, unit: 'money', table: 'DP04' },
      { id: 'statTenureSrc', field: 'DP04_0047PE', value: renterPct, unit: 'pct', table: 'DP04' },
      { id: 'statRentBurdenSrc', field: 'rent_burden_30plus', value: rb30, unit: 'pct', table: 'DP04',
        inputs: ['DP04_0141PE', 'DP04_0142PE'] },
      { id: 'statCommuteSrc', field: 'S0801_C01_046E', value: commute, unit: 'min', table: 'S0801', block: s0801 },
    ];
    if (homeIsAcs) {
      cards.push({
        id: 'statHomeValueSrc', fields: homeInfo.display ? ['median_home_value', 'DP04_0089E'] : ['DP04_0089E'],
        value: homeVal, unit: 'money', table: 'DP04', caveat: homeCaveat,
      });
    }
    // A figure fetched live from the Census API (no cached summary, or the
    // extended fetch replacing a stored field) is not the stored estimate an
    // entry describes, even when the numbers agree, so it gets no margin.
    const isLive = (c) => {
      const block = 'block' in c ? c.block : profile;
      if (!block) return false;
      if (block._live === true) return true;
      const live = Array.isArray(block._liveFields) ? block._liveFields : [];
      return (c.inputs || c.fields || [c.field]).some((f) => live.includes(f));
    };
    return applySnapshotReliability(geoid, geoType, cards.filter((c) => !isLive(c)), token).catch(() => 0);
  }

  // ---------------------------------------------------------------------------
  // Housing stock / tenure charts
  // ---------------------------------------------------------------------------

  /**
   * renderHousingCharts — render housing stock composition (chartStock) and
   * tenure mix (chartTenure) bar charts.
   * @param {object} profile - ACS DP04/DP05 profile
   */
  function renderHousingCharts(profile) {
    if (!profile) return;
    const t = chartTheme();
    const safeNum = U().safeNum;
    const fmtNum  = U().fmtNum;

    // chartStock — Housing stock by STRUCTURE TYPE (HTML chart title is
    // "Housing stock by structure type", not "occupied vs vacant").
    //
    // ACS 2023 5-year DP04 codes (verified against the Census variables.json):
    //   DP04_0007E = 1-unit detached
    //   DP04_0008E = 1-unit attached
    //   DP04_0009E = 2 units
    //   DP04_0010E = 3 or 4 units
    //   DP04_0011E = 5 to 9 units
    //   DP04_0012E = 10 to 19 units
    //   DP04_0013E = 20 or more units
    //   DP04_0014E = Mobile home
    //
    // Pre-2026-05-10 build had a long-standing drift: the controller
    // mislabeled DP04_0003E-0010E as structure types (they aren't —
    // 0003E is "Vacant", 0007E is "1-unit detached"), and the renderer
    // showed occupied-vs-vacant under a "structure type" title. Both
    // halves are now aligned to canonical ACS codes.
    const stockCtx = (document.getElementById('chartStock') || {}).getContext;
    if (stockCtx) {
      const ctx = document.getElementById('chartStock').getContext('2d');
      const bins = [
        { label: '1-unit detached', key: 'DP04_0007E' },
        { label: '1-unit attached', key: 'DP04_0008E' },
        { label: '2 units',         key: 'DP04_0009E' },
        { label: '3-4 units',       key: 'DP04_0010E' },
        { label: '5-9 units',       key: 'DP04_0011E' },
        { label: '10-19 units',     key: 'DP04_0012E' },
        { label: '20+ units',       key: 'DP04_0013E' },
        { label: 'Mobile home',     key: 'DP04_0014E' },
      ];
      const values = bins.map(b => safeNum(profile[b.key]) || 0);
      const totalForChart = values.reduce((a, b) => a + b, 0);
      makeChart(ctx, {
        type: 'bar',
        data: {
          labels: bins.map(b => b.label),
          datasets: [{ data: values, backgroundColor: t.c1 }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: function (ctx) {
                  const v = ctx.parsed.y;
                  const pct = totalForChart > 0 ? (v / totalForChart * 100).toFixed(1) : '0';
                  return fmtNum(v) + ' units (' + pct + '%)';
                },
              },
            },
          },
          scales: {
            x: { ticks: { color: t.muted, maxRotation: 45, minRotation: 30 }, grid: { display: false } },
            y: { ticks: { color: t.muted, callback: v => fmtNum(v) }, grid: { color: t.border } },
          },
        },
      });
    }

    // F160 — chartHomeValue: owner-occupied home value distribution.
    // ACS DP04_0081E - DP04_0088E. Renders an 8-bin bar chart so the
    // skew that the median DP04_0089E hides (very common in CO resort
    // and exurban markets) is legible at a glance.
    const valueCtx = (document.getElementById('chartHomeValue') || {}).getContext;
    if (valueCtx) {
      const ctx = document.getElementById('chartHomeValue').getContext('2d');
      const bins = [
        { label: '< $50K',     key: 'DP04_0081E' },
        { label: '$50-100K',   key: 'DP04_0082E' },
        { label: '$100-150K',  key: 'DP04_0083E' },
        { label: '$150-200K',  key: 'DP04_0084E' },
        { label: '$200-300K',  key: 'DP04_0085E' },
        { label: '$300-500K',  key: 'DP04_0086E' },
        { label: '$500K-1M',   key: 'DP04_0087E' },
        { label: '$1M+',       key: 'DP04_0088E' }
      ];
      const values = bins.map(b => safeNum(profile[b.key]) || 0);
      const totalForChart = values.reduce((a, b) => a + b, 0);
      // If brackets aren't populated yet (cached summary served before the
      // supplemental fetch resolved), surface an honest empty state rather
      // than a deceptive all-zero bar chart. The supplement re-renders.
      const card = document.getElementById('chartHomeValue').closest('.chart-card');
      if (totalForChart === 0 && card) {
        const existing = card.querySelector('.chart-empty-note');
        if (!existing) {
          const note = document.createElement('p');
          note.className = 'chart-empty-note';
          note.style.cssText = 'font-size:1rem;color:var(--muted);font-style:italic;margin:.4rem 0 0';
          note.textContent = 'Home-value bracket data is still loading — chart will populate once the ACS supplement returns. ' +
            'Tiny CDPs with no owner-occupied units may render empty by design.';
          card.appendChild(note);
        }
      } else if (card) {
        const existing = card.querySelector('.chart-empty-note');
        if (existing) existing.remove();
      }
      // F254 — Small-town home-value disclaimer. The ACS 5-year sample
      // averages 5 years of responses. For towns under ~500 owner-occupied
      // units (covers Paonia, Crested Butte, Telluride, Aspen, ~200 small CO
      // places), a handful of high-value homes can fall entirely outside the
      // sample, showing $1M+ as zero or under-counting $500K-1M. The chart
      // is correct for its data source but misses recent boom dynamics in
      // amenity-rich small towns (North Fork Valley orchards/wine, ski-town
      // gentrification). The note here tells the user what to cross-check.
      if (totalForChart > 0 && totalForChart < 500 && card) {
        const smallTownNote = card.querySelector('.chart-small-town-note');
        if (!smallTownNote) {
          const note = document.createElement('p');
          note.className = 'chart-small-town-note';
          note.style.cssText = 'font-size:1rem;color:var(--warn);background:var(--warn-dim);' +
            'padding:.4rem .55rem;border-radius:5px;margin:.4rem 0 0;line-height:1.4;';
          note.innerHTML = '<strong>Small-sample caveat:</strong> Census ACS 2020-2024 averages five years of survey responses. ' +
            'For places under 500 owner-occupied units, a handful of high-value homes can fall outside the sample — the $1M+ ' +
            'and $500K-1M brackets in particular may be under-counted in amenity-rich small towns where home values rose ' +
            'sharply 2022-2024 (Paonia, Crested Butte, Telluride, Aspen, etc.). For current ranges, cross-check Zillow listings ' +
            'or the nearest metro Zillow Home Value Index.';
          card.appendChild(note);
        }
      } else if (card) {
        const stale = card.querySelector('.chart-small-town-note');
        if (stale) stale.remove();
      }
      makeChart(ctx, {
        type: 'bar',
        data: {
          labels: bins.map(b => b.label),
          datasets: [{ data: values, backgroundColor: t.c1 }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: function (ctx) {
                  const v = ctx.parsed.y;
                  const pct = totalForChart > 0 ? (v / totalForChart * 100).toFixed(1) : '0';
                  return fmtNum(v) + ' units (' + pct + '%)';
                }
              }
            }
          },
          scales: {
            x: Object.assign(categoryAxis('Home value bracket'), { ticks: Object.assign({}, categoryAxis('Home value bracket').ticks, { maxRotation: 45, minRotation: 30 }), grid: { display: false } }),
            y: countAxis('Owner-occupied housing units'),
          }
        }
      });
    }

    // chartTenure — Owner vs Renter doughnut.
    //
    // ACS 2023 codes:
    //   DP04_0046E  = Owner-occupied (count, prefer)
    //   DP04_0047E  = Renter-occupied (count, prefer)
    //   DP04_0046PE = Owner-occupied (%) — fallback
    //   DP04_0047PE = Renter-occupied (%) — fallback
    //
    // Pre-fix: renderer read only the count fields, but the B-series
    // fallback path produced only the percent fields, so place/CDP
    // selections that hit the fallback rendered an empty doughnut.
    // Now we try counts first, then derive from percents × occupied.
    const tenureCtx = (document.getElementById('chartTenure') || {}).getContext;
    if (tenureCtx) {
      const ctx = document.getElementById('chartTenure').getContext('2d');
      let owner  = safeNum(profile.DP04_0046E);
      let renter = safeNum(profile.DP04_0047E);
      // Fallback: derive counts from percentages if counts are missing.
      // Total occupied housing units = DP04_0002E (correct in ACS 2023).
      if ((!owner || !renter) && (profile.DP04_0046PE || profile.DP04_0047PE)) {
        const occupied = safeNum(profile.DP04_0002E) || safeNum(profile.DP04_0001E) || 0;
        const ownerPct  = safeNum(profile.DP04_0046PE) || 0;
        const renterPct = safeNum(profile.DP04_0047PE) || 0;
        if (occupied > 0) {
          owner  = owner  || Math.round(occupied * ownerPct  / 100);
          renter = renter || Math.round(occupied * renterPct / 100);
        }
      }
      owner  = owner  || 0;
      renter = renter || 0;
      makeChart(ctx, {
        type: 'doughnut',
        data: {
          labels: ['Owner-occupied', 'Renter-occupied'],
          // Use theme palette tokens (c1 + c4). c1 is navy/sky-blue
          // and c4 is brown/amber in both light + dark CSS — high
          // contrast against each other and consistent with every
          // other chart's color story on the page.
          datasets: [{
            data: [owner, renter],
            backgroundColor: [t.c1, t.c4],
            borderColor: [t.c1, t.c4],
            borderWidth: 1,
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { labels: { color: t.text } },
            tooltip: {
              callbacks: {
                label: function (ctx) {
                  const v = ctx.parsed;
                  const total = owner + renter;
                  const pct = total > 0 ? (v / total * 100).toFixed(1) : '0';
                  return ctx.label + ': ' + fmtNum(v) + ' (' + pct + '%)';
                },
              },
            },
          },
        },
      });
    }
  }

  /**
   * renderAffordChart — render the homeownership affordability chart
   * (chartAfford). Bar 1 = median household income for the selected
   * geography; Bar 2 = annual income required to afford the typical
   * owner-occupied home under a 30-yr fixed PITI mortgage at AFFORD.*
   * assumptions, computed by U().computeIncomeNeeded(homeValue).
   *
   * Previously this computed rent-based affordability ((rent*12)/0.30)
   * while the surrounding HTML claimed "mortgage model" — fixed.
   *
   * @param {object} profile
   */
  // D2 — The card's static note says the headline home value is Zillow
  // ZHVI. For a geography whose headline is the ACS figure (Mesa County),
  // that is wrong, so the note and the affordability badge follow the value
  // actually shown, on every render.
  function affordSourceUrl(homeInfo, fallback) {
    const src = homeInfo && homeInfo.display ? homeInfo.display.source : 'acs_raw';
    if (src === 'zhvi' || src === 'county_zhvi_adjusted') return fallback || 'https://www.zillow.com/research/data/';
    const oneYear = /1-year/.test(homeInfo && homeInfo.asOf || '');
    const m = /(20\d\d)(?!.*20\d\d)/.exec(homeInfo && homeInfo.asOf || '');
    const y = m ? m[1] : '2024';
    return 'https://data.census.gov/table/ACS' + (oneYear ? 'DP1Y' : 'DP5Y') + y + '.DP04';
  }

  function applyAffordProvenance(canvas, profile, homeInfo) {
    try {
      const hvCanvas = document.getElementById('chartHomeValue');
      const box = hvCanvas && hvCanvas.closest ? hvCanvas.closest('.chart-box') : null;
      let note = box ? box.previousElementSibling : null;
      while (note && note.tagName !== 'P') note = note.previousElementSibling;
      if (note && (/Zillow ZHVI/.test(note.textContent) || note.hasAttribute('data-home-value-note'))) {
        note.setAttribute('data-home-value-note', '');
        const isZhvi = homeInfo.display && homeInfo.display.source === 'zhvi';
        note.textContent = isZhvi
          ? 'The headline median home value is Zillow ZHVI (current typical value, all homes); the distribution below is the ACS owner-reported value, a different measure and vintage, so the bars center below the headline.'
          : 'The headline median home value is ' + (homeInfo.display && homeInfo.display.source !== 'acs_raw'
              ? homeInfo.sourceLabel + ' (' + homeInfo.asOf + ')'
              : 'the Census ACS median value of owner-occupied homes (' + homeInfo.asOf + ', table DP04)') +
            '. The distribution below is the ACS 2020-2024 5-year owner-reported value, which can differ from the headline when the headline uses another source or survey period.';
      }
      const affordBox = canvas.closest ? canvas.closest('.chart-box') : null;
      if (!affordBox) return;
      // Remember the page's own Zillow link the first time, then rebuild
      // the badge from the current geography every time.
      if (!affordBox.hasAttribute('data-afford-managed')) {
        affordBox.setAttribute('data-afford-managed', '');
        affordBox.setAttribute('data-zillow-url', affordBox.getAttribute('data-source-url') || '');
      }
      const isZhviHead = homeInfo.display && homeInfo.display.source === 'zhvi';
      const newSrc = (isZhviHead ? 'Home value: Zillow ZHVI' : 'Home value: ' + (homeInfo.sourceText || 'Census ACS DP04')) +
        ' + income: ACS DP03 + mortgage assumptions below';
      const newUrl = affordSourceUrl(homeInfo, affordBox.getAttribute('data-zillow-url'));
      affordBox.setAttribute('data-source', newSrc);
      affordBox.setAttribute('data-source-url', newUrl);
      if (homeInfo.asOf) affordBox.setAttribute('data-vintage', homeInfo.asOf);
      const affordCard = affordBox.closest('.chart-card');
      const staleBadge = affordCard && affordCard.querySelector(':scope > .chart-source');
      if (window.SourceBadge && typeof window.SourceBadge.attach === 'function') {
        if (staleBadge) staleBadge.remove();
        window.SourceBadge.attach(affordBox, {
          source: newSrc,
          url: newUrl,
          vintage: homeInfo.asOf || affordBox.getAttribute('data-vintage') || null,
          sourceType: affordBox.getAttribute('data-source-type') || null
        });
      }
    } catch (_) { /* note is optional */ }
  }

  function renderAffordChart(profile) {
    const canvas = document.getElementById('chartAfford');
    if (!canvas || !profile) return;
    const t        = chartTheme();
    const safeNum  = U().safeNum;
    const fmtMoney = U().fmtMoney;
    const mhi       = safeNum(profile.DP03_0062E) || 0;
    const homeInfo  = homeValueInfo(profile);
    const homeValue = homeInfo.value || 0;
    const calc      = (typeof U().computeIncomeNeeded === 'function' && !homeInfo.suppressIncomeToOwn)
      ? U().computeIncomeNeeded(homeValue)
      : null;
    const needed    = calc && Number.isFinite(calc.annualIncome) ? calc.annualIncome : 0;
    applyAffordProvenance(canvas, profile, homeInfo);
    // The ACS series (1-year or 5-year) comes from the published margins
    // file. When it is not loaded yet, label again once it arrives, unless
    // another geography has been rendered in the meantime.
    canvas._affordProfile = profile;
    const R = window.ACSReliability;
    if (R && typeof R.load === 'function') {
      Promise.resolve(R.load()).then(() => {
        if (canvas._affordProfile !== profile) return;
        applyAffordProvenance(canvas, profile, homeValueInfo(profile));
      }).catch(() => {});
    }
    makeChart(canvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: ['Median HH Income', 'Income Needed to Buy (est.)'],
        datasets: [{
          data: [mhi, needed],
          backgroundColor: [needed > mhi ? t.c3 : t.c1, t.c5],
        }],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: ctx => fmtMoney(ctx.parsed.x) } },
        },
        scales: {
          x: { ticks: { color: t.muted, callback: v => fmtMoney(v) }, grid: { color: t.border } },
          y: { ticks: { color: t.muted }, grid: { color: t.border } },
        },
      },
    });

    // "Show your work" disclosure — print the inputs, the PITI breakdown,
    // and the income math so the chart bar is fully traceable.
    if (S().els && S().els.affordAssumptions) {
      const A = U().AFFORD;
      const fmtM = (n) => fmtMoney ? fmtMoney(Math.round(n)) : '$' + Math.round(n).toLocaleString();
      const sourceMeta = homeInfo.display
        ? ' (' + escHtml(homeInfo.sourceLabel) + (homeInfo.asOf ? ', ' + escHtml(homeInfo.asOf) : '') + ')'
        : ' (ACS DP04_0089E)';
      const inputsHtml = homeInfo.suppressIncomeToOwn
        ? '<p style="margin:0 0 6px;color:var(--warn)"><strong>Income-to-own suppressed:</strong> local owner-value data is too low-confidence for this geography. ' + escHtml(homeInfo.suppressReason || '') + '</p>'
        : Number.isFinite(homeValue) && homeValue > 0
          ? '<p style="margin:0 0 6px"><strong>Inputs for this geography:</strong> median owner-occupied home value' + sourceMeta + ' = <strong>' + fmtM(homeValue) + '</strong>.</p>'
        : '<p style="margin:0 0 6px;color:var(--warn)">Median home value not available for this geography — income figure not computed.</p>';
      let breakdownHtml = '';
      if (calc && calc.components) {
        const c = calc.components;
        breakdownHtml =
          '<p style="margin:8px 0 4px"><strong>Monthly PITI breakdown:</strong></p>' +
          '<ul style="margin:0 0 8px;padding-left:20px">' +
            '<li>Principal &amp; interest: <strong>' + fmtM(c.pAndI) + '</strong> (loan of ' + fmtM(calc.loan) + ' at ' + (A.rateAnnual*100).toFixed(2) + '% over ' + A.termYears + ' yr)</li>' +
            '<li>Property tax: <strong>' + fmtM(c.tax) + '</strong> · home insurance: <strong>' + fmtM(c.ins) + '</strong>' + (c.pmi > 0 ? ' · PMI: <strong>' + fmtM(c.pmi) + '</strong>' : '') + '</li>' +
            '<li>Total monthly housing payment: <strong>' + fmtM(calc.payment) + '</strong></li>' +
            '<li>÷ ' + Math.round(A.paymentToIncome*100) + '% (max share of gross income on housing) × 12 = <strong>' + fmtM(calc.annualIncome) + '</strong> annual income needed</li>' +
          '</ul>';
      }
      S().els.affordAssumptions.innerHTML =
        inputsHtml +
        breakdownHtml +
        '<p style="margin:8px 0 4px"><strong>Mortgage assumptions:</strong></p>' +
        '<ul style="margin:0;padding-left:20px">' +
          (Number.isFinite(A.rateAnnual)
            ? '<li>Interest rate: <strong>' + (A.rateAnnual*100).toFixed(2) + '%</strong> (30-year fixed; ' + escHtml(A.rateSource) + ') · term: <strong>' + A.termYears + ' years</strong></li>'
            : '<li>Interest rate: unavailable (the rate file did not load), so no income figure is computed · term: <strong>' + A.termYears + ' years</strong></li>') +
          '<li>Down payment: <strong>' + Math.round(A.downPaymentPct*100) + '%</strong> · PMI: <strong>' + (A.pmiPctAnnual*100).toFixed(2) + '%</strong> of loan/yr when down &lt; 20%</li>' +
          '<li>Property tax: <strong>' + (A.propertyTaxPctAnnual*100).toFixed(2) + '%</strong> of home value/yr · insurance: <strong>' + (A.insurancePctAnnual*100).toFixed(2) + '%</strong> of home value/yr</li>' +
          '<li>Underwriting rule: monthly payment (principal, interest, taxes and insurance) of no more than <strong>' + Math.round(A.paymentToIncome*100) + '%</strong> of gross household income (lenders often use 28%; this uses the more generous 30% rule of thumb)</li>' +
        '</ul>' +
        '<p style="margin:8px 0 0;font-size:1rem">Reality-check: actual underwriting also looks at total debt-to-income, credit score, reserves, and DSCR. This card is a screening estimate, not a pre-qualification.</p>';
    }
  }

  /**
   * renderRentBurdenBins — render cost-burden distribution by percent-of-income
   * bands for renters (chartRentBurdenBins).
   * @param {object} profile
   */
  /* F169 — Render the Household-composition / occupation / labor-force
     section: hydrate the six headline stat cards, draw the household-type
     mix chart (chartHouseholdSize — kept as the canvas id for backwards
     compatibility), draw the occupation-mix chart (chartOccupationMix),
     and compute the retiree-vs-working-age not-in-labor-force breakdown
     that goes in the bottom callout.

     NOTE on the chart shape: the 2023 ACS DP02 profile does NOT publish
     1- through 7+-person household-size bins (older guides mislabel
     DP02_0034-0040E — those slots are marital/fertility in the current
     vintage). True household-size distribution lives in detail table
     B11016, which is on a different endpoint. So this panel shows
     household *type* (married couple / cohabiting / single parent /
     living alone / other) instead — that's also a more useful lens for
     housing-need framing (single-parent and living-alone households are
     the canonical 1- and 2-BR demand drivers). */
  function renderHouseholdCompositionPanel(profile) {
    if (!profile) return;
    const t       = chartTheme();
    const safeNum = U().safeNum;
    const fmtNum  = U().fmtNum;


    /* ── Headline stats ── F171: use raw safeNum (which returns null
       when the var is genuinely missing, NOT 0) so 0-valued counts in
       very small places display as "0" instead of falling through to
       "—". The old `if (truthy)` pattern hid real zeros and made small
       places look broken. */
    const rawNum = (k) => safeNum(profile[k]);  // null on missing
    const totalHh    = rawNum('DP02_0001E');
    const hhWithKids = rawNum('DP02_0014E');
    const hhWithSr   = rawNum('DP02_0015E');
    const disability = rawNum('DP02_0072E');
    const avgHhSize  = rawNum('DP02_0016E');
    const avgFamSize = rawNum('DP02_0017E');

    /* "Family households" — Census defines a family household as one
       where the householder lives with one or more people related by
       birth, marriage, or adoption. In the DP02 profile there is no
       direct "family households" total, so we compute it from the
       non-overlapping pieces:
         married_couple (always a family)
         + male HH no spouse, NOT living alone (the ones with relatives)
         + female HH no spouse, NOT living alone (same)
       Cohabiting-couple households (DP02_0004E) are NOT families in the
       Census definition (no relation by birth/marriage/adoption between
       the partners — they're counted as nonfamily).
       Returns null if the underlying married/male/female counts are all
       missing (treat as "no data" rather than computed 0).
       (Locals prefixed `fh` to avoid collision with the chart-block
       `married`/`cohabiting` consts further down.) */
    const fhMarried  = rawNum('DP02_0002E');
    const fhMaleNoSp = rawNum('DP02_0006E');
    const fhMaleAlone = rawNum('DP02_0008E');
    const fhFemNoSp  = rawNum('DP02_0010E');
    const fhFemAlone = rawNum('DP02_0012E');
    const familyHh = (fhMarried == null && fhMaleNoSp == null && fhFemNoSp == null)
      ? null
      : (fhMarried || 0) + Math.max(0, (fhMaleNoSp || 0) - (fhMaleAlone || 0))
                         + Math.max(0, (fhFemNoSp  || 0) - (fhFemAlone  || 0));

    const setText = (id, text) => {
      const el = document.getElementById(id);
      if (el && text != null) el.textContent = text;
    };
    if (totalHh    != null) setText('statTotalHh',       fmtNum(totalHh));
    if (familyHh   != null) setText('statFamilyHh',      fmtNum(familyHh));
    if (avgHhSize  != null) setText('statAvgHhSize',     avgHhSize.toFixed(2));
    if (avgFamSize != null) setText('statAvgFamSize',    avgFamSize.toFixed(2));
    if (hhWithKids != null) setText('statHhWithKids',    fmtNum(hhWithKids));
    if (hhWithSr   != null) setText('statHhWithSeniors', fmtNum(hhWithSr));
    if (disability != null) setText('statDisability',    fmtNum(disability));

    /* ── chartHouseholdSize (re-purposed as household *type*): 5
         non-overlapping categories that cover all HHs. The math:
           Married           = DP02_0002E
           Cohabiting        = DP02_0004E
           Single parent     = DP02_0007E + DP02_0011E
                               (male/female HH with kids under 18 — these
                                are SUBSETS of 0006E/0010E so we don't
                                double-count by also charting 0006/0010)
           Living alone      = DP02_0008E + DP02_0012E
                               (also subsets of 0006E/0010E)
           Other             = Total − the four above. Picks up "Male HH
                               no spouse, no kids, not living alone" and
                               the female mirror — roommates, adult
                               children with parents, unrelated adults
                               sharing a unit. ── */
    /* A component the Census table does not publish stays missing: it is
       not drawn as 0, and "Other" (the remainder) is left out, since the
       unknown households would otherwise land in it. A published 0 is
       kept as a real count. */
    const sumKnown = (keys) => keys.reduce((acc, k) => {
      const v = rawNum(k);
      return (acc == null || v == null) ? null : acc + v;
    }, 0);
    const typeParts = [
      { label: 'Married couple',    value: sumKnown(['DP02_0002E']),               name: 'married couples' },
      { label: 'Cohabiting couple', value: sumKnown(['DP02_0004E']),               name: 'cohabiting couples' },
      { label: 'Single parent',     value: sumKnown(['DP02_0007E', 'DP02_0011E']), name: 'single parents' },
      { label: 'Living alone',      value: sumKnown(['DP02_0008E', 'DP02_0012E']), name: 'people living alone' },
    ];
    const typeMissing = typeParts.filter(b => b.value == null).map(b => b.name);
    const typeComplete = totalHh != null && typeMissing.length === 0;
    const typeBins = typeParts.filter(b => b.value != null).map(b => ({ label: b.label, value: b.value }));
    if (typeComplete) {
      const known = typeBins.reduce((a, b) => a + b.value, 0);
      typeBins.push({ label: 'Other (shared, etc.)', value: Math.max(0, totalHh - known) });
    }
    // Shares are of all households when the total is published.
    const typeTotal = totalHh != null ? totalHh : typeBins.reduce((a, b) => a + b.value, 0);
    setChartScopeNote('chartHouseholdSize', typeMissing.length
      ? 'No published count for ' + typeMissing.join(', ') + ', so that group and "Other (shared, etc.)" are left out of this chart.'
      : (totalHh == null ? 'No published household total, so "Other (shared, etc.)" is left out of this chart.' : null));
    const sizeCanvas = document.getElementById('chartHouseholdSize');
    if (sizeCanvas && typeTotal > 0) {
      makeChart(sizeCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: typeBins.map(b => b.label),
          datasets: [{ data: typeBins.map(b => b.value), backgroundColor: t.c1 }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: function (ctx) {
                  const v = ctx.parsed.y;
                  const pct = typeTotal > 0 ? (v / typeTotal * 100).toFixed(1) : '0';
                  return fmtNum(v) + ' households (' + pct + '%)';
                },
              },
            },
          },
          scales: {
            x: { ticks: { color: t.muted, font: { size: 10 } }, grid: { display: false } },
            y: { ticks: { color: t.muted, callback: v => fmtNum(v) },
                 grid: { color: t.border } },
          },
        },
      });
    }

    /* ── chartOccupationMix: 5 top-level OCC categories ── */
    const occBins = [
      { label: 'Management / business / science / arts',     key: 'DP03_0027E' },
      { label: 'Service',                                    key: 'DP03_0028E' },
      { label: 'Sales / office',                             key: 'DP03_0029E' },
      { label: 'Natural resources / construction / maintenance', key: 'DP03_0030E' },
      { label: 'Production / transportation / material moving',  key: 'DP03_0031E' },
    ];
    /* A count the Census table does not publish stays missing: it is not
       drawn as 0, the other groups' shares are not worked out without it
       (they would grow to fill the gap), and the chart note names it. A
       published 0 is a real count and is kept. */
    const occAll    = occBins.map(b => rawNum(b.key));
    const occMissing = occBins.filter((b, i) => occAll[i] == null).map(b => b.label.toLowerCase());
    const occShown  = occBins.filter((b, i) => occAll[i] != null);
    const occValues = occAll.filter(v => v != null);
    const occTotal  = occMissing.length ? 0 : occValues.reduce((a, b) => a + b, 0);
    const occCanvas = document.getElementById('chartOccupationMix');
    setChartScopeNote('chartOccupationMix', !occMissing.length ? '' :
      occValues.length
        ? 'No published count for ' + occMissing.join(', ') + '. Counts only: shares are left out because they would leave those groups out.'
        : 'The Census table has no published occupation counts for this geography.');
    if (occCanvas && occValues.length && occValues.some(v => v > 0)) {
      // 5-color palette so each occupation is visually distinct in the
      // doughnut/bar — matches the theme accent + complementary fills.
      const palette = [t.c1, t.c2, t.c3, t.c4, t.c5];
      makeChart(occCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: occShown.map(b => b.label),
          datasets: [{ data: occValues, backgroundColor: occBins.map((b, i) => palette[i]).filter((c, i) => occAll[i] != null) }],
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: function (ctx) {
                  const v = ctx.parsed.x;
                  if (!(occTotal > 0)) return fmtNum(v) + ' workers';
                  const pct = (v / occTotal * 100).toFixed(1);
                  return fmtNum(v) + ' workers (' + pct + '%)';
                },
              },
            },
          },
          scales: {
            x: { ticks: { color: t.muted, callback: v => fmtNum(v) },
                 grid: { color: t.border } },
            y: { ticks: { color: t.muted, font: { size: 10 } },
                 grid: { display: false } },
          },
        },
      });
    }

    /* ── Labor force status + retiree-vs-working-age breakdown ──
       The retiree-proxy calculation needs the 65+ population (DP05_0024E
       with DP05_0029E fallback) and an assumption about what share of
       them are out of the labor force. ACS doesn't publish that share at
       the place level as a single variable, so we use the conservative
       estimate that 85% of 65+ residents are not in the labor force —
       roughly aligns with the national Bureau of Labor Statistics
       65+ labor-force participation rate (~19%) → 81% not-in-LF, with a
       small upward adjustment for rural Colorado where 65+ tend to be
       even more retired. If the place-level 65+ count is missing, we
       leave the stat blank rather than show a fabricated number. */
    /* An unpublished count stays missing (null), and so does every figure
       worked out from it: a missing unemployment count is not 0 and does
       not make "employed" the whole labor force. A published 0 is kept. */
    const inLf      = rawNum('DP03_0002E');
    const unemployed = rawNum('DP03_0005E');
    const notInLf   = rawNum('DP03_0007E');
    const employed  = (inLf != null && unemployed != null) ? inLf - unemployed : null;
    const pop65Plus = rawNum('DP05_0024E') != null ? rawNum('DP05_0024E') : rawNum('DP05_0029E');
    const retireeProxy = (pop65Plus != null && notInLf != null)
      ? Math.min(notInLf, Math.round(pop65Plus * 0.85))
      : null;
    const notInLfUnder65 = (retireeProxy != null)
      ? Math.max(0, notInLf - retireeProxy)
      : null;

    // A missing figure shows "—", also replacing the previous geography's value.
    const statOrDash = (v) => (v != null ? fmtNum(v) : '—');
    setText('statLfEmployed',     statOrDash(employed));
    // A published unemployment count is a direct count: it shows whatever else is missing.
    setText('statLfUnemployed',   statOrDash(unemployed));
    setText('statRetireeProxy',   statOrDash(retireeProxy));
    setText('statNotInLfUnder65', statOrDash(notInLfUnder65));

    const noteEl = document.getElementById('laborForceRetireeNote');
    if (noteEl) {
      if (retireeProxy != null && notInLfUnder65 != null && notInLf > 0) {
        const retShare = ((retireeProxy / notInLf) * 100).toFixed(0);
        const workAgeShare = ((notInLfUnder65 / notInLf) * 100).toFixed(0);
        noteEl.innerHTML =
          '<strong>Reading the not-in-labor-force count.</strong> Of the ' +
          fmtNum(notInLf) + ' residents who aren’t in the labor force, ' +
          'roughly ' + fmtNum(retireeProxy) + ' (' + retShare + '%) are 65+ ' +
          '— most likely retirees — and ' + fmtNum(notInLfUnder65) + ' (' +
          workAgeShare + '%) are working-age (16–64), a planning category ' +
          'that includes students, primary caregivers, residents with a ' +
          'disability, and people who’ve stopped looking for work. ' +
          'Retiree share assumes ~85% of 65+ are not in the workforce ' +
          '(BLS national 65+ labor-force participation ≈ 19%).';
      } else {
        noteEl.textContent = 'Labor force breakout not available for this geography.';
      }
    }
  }

  /* F170 — Race / ethnicity panel. Renders a horizontal bar chart of the
     six "alone" race categories + Two-or-more-races from ACS DP05 RACE,
     plus a separate Hispanic-or-Latino-of-any-race share callout
     (because Hispanic/Latino is an ethnicity that cross-cuts race in
     the Census schema — counting it inside the race bars would
     double-count). All values are population counts, not households. */
  function renderRaceEthnicityPanel(profile) {
    if (!profile) return;
    const t       = chartTheme();
    const safeNum = U().safeNum;
    const fmtNum  = U().fmtNum;
    // F174 — `rawNum` returns null when the var is genuinely missing
    // (so the renderer can distinguish "0" from "missing" and still
    // populate as much as possible). Earlier `if (!totalPop) return;`
    // bailed out the WHOLE panel when DP05_0033E was missing — even
    // though absolute race counts were present in the profile.
    const rawNum = (k) => safeNum(profile[k]);
    const totalPop = rawNum('DP05_0033E');

    const setText = (id, text) => {
      const el = document.getElementById(id);
      if (el && text != null) el.textContent = text;
    };

    const bins = [
      { label: 'White alone',                          key: 'DP05_0037E' },
      { label: 'Black or African American alone',      key: 'DP05_0045E' },
      { label: 'Asian alone',                          key: 'DP05_0061E' },
      { label: 'Two or more races',                    key: 'DP05_0035E' },
      { label: 'American Indian / Alaska Native alone', key: 'DP05_0053E' },
      { label: 'Some Other Race alone',                key: 'DP05_0074E' },
      { label: 'Native Hawaiian / Pacific Islander alone', key: 'DP05_0069E' },
    ];
    const values = bins.map(b => rawNum(b.key) || 0);  // chart still tolerates 0

    // Headline cards — when totalPop is known we render as percentages,
    // otherwise we fall back to absolute counts so the user still sees
    // useful data even on small places with suppressed totals.
    const hispanicAny    = rawNum('DP05_0090E');
    const notHispWhite   = rawNum('DP05_0096E');
    const blackAlone     = rawNum('DP05_0045E');
    const asianAlone     = rawNum('DP05_0061E');
    const aianAlone      = rawNum('DP05_0053E');
    const twoOrMore      = rawNum('DP05_0035E');
    // Renders a percentage when totalPop is present, raw count when it
    // isn't. Both cases also return null → "—" only when truly missing.
    const display = (v) => {
      if (v == null) return null;
      if (totalPop && totalPop > 0) return (v / totalPop * 100).toFixed(1) + '%';
      return fmtNum(v);
    };

    if (totalPop != null) setText('statRacePopTotal', fmtNum(totalPop));
    if (hispanicAny  != null) setText('statRaceHispanic',  display(hispanicAny));
    if (notHispWhite != null) setText('statRaceNHWhite',   display(notHispWhite));
    if (blackAlone   != null) setText('statRaceBlack',     display(blackAlone));
    if (asianAlone   != null) setText('statRaceAsian',     display(asianAlone));
    if (aianAlone    != null) setText('statRaceAIAN',      display(aianAlone));
    if (twoOrMore    != null) setText('statRaceTwoOrMore', display(twoOrMore));

    const canvas = document.getElementById('chartRaceEthnicity');
    if (canvas && values.some(v => v > 0)) {
      const palette = [t.c1, t.c2, t.c3, t.c4, t.c5, t.c6 || t.c1, t.c2, t.c3];
      makeChart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: bins.map(b => b.label),
          datasets: [{ data: values, backgroundColor: palette }],
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: function (ctx) {
                  const v = ctx.parsed.x;
                  const p = totalPop > 0 ? (v / totalPop * 100).toFixed(1) : '0';
                  return fmtNum(v) + ' people (' + p + '% of total population)';
                },
              },
            },
          },
          scales: {
            x: { ticks: { color: t.muted, callback: v => fmtNum(v) },
                 grid: { color: t.border } },
            y: { ticks: { color: t.muted, font: { size: 10 } },
                 grid: { display: false } },
          },
        },
      });
    }

    // Footnote callout — Hispanic/Latino is an ethnicity that cross-cuts
    // race; surfacing the math keeps readers from double-counting.
    const noteEl = document.getElementById('raceEthnicityNote');
    if (noteEl && totalPop && totalPop > 0 && hispanicAny != null && notHispWhite != null) {
      const hispPct = (hispanicAny / totalPop * 100).toFixed(1);
      const nhWhitePct = (notHispWhite / totalPop * 100).toFixed(1);
      noteEl.innerHTML =
        '<strong>How Census counts race vs ethnicity.</strong> ' +
        'Hispanic or Latino is an ethnicity (' + hispPct + '% here) that ' +
        'cross-cuts the race categories — a person can be both Hispanic ' +
        'and any race. The "Not Hispanic, White alone" share (' + nhWhitePct + '%) ' +
        'is the slice most often used as a non-Hispanic-white benchmark in ' +
        'fair-housing and AFFH analysis.';
    } else if (noteEl) {
      noteEl.innerHTML =
        '<strong>How Census counts race vs ethnicity.</strong> ' +
        'Hispanic or Latino is an ethnicity that cross-cuts the race ' +
        'categories — a person can be both Hispanic and any race. ' +
        'Total-population percentages aren’t available for this ' +
        'geography (Census suppressed), so the cards show absolute counts.';
    }
  }

  /* F170 — Educational attainment panel. Renders a bar chart of the 7
     attainment buckets from ACS DP02 EDUCATIONAL ATTAINMENT (population
     25+), plus headline cards for HS+ and Bachelor's+ rates. The Pop25+
     denominator (DP02_0059E) is what the percentages are anchored to. */
  function renderEducationPanel(profile) {
    if (!profile) return;
    const t       = chartTheme();
    const safeNum = U().safeNum;
    const fmtNum  = U().fmtNum;
    const safe = (k) => safeNum(profile[k]) || 0;

    const pop25Plus = safe('DP02_0059E');
    if (!pop25Plus) return;

    const setText = (id, text) => {
      const el = document.getElementById(id);
      if (el && text != null) el.textContent = text;
    };

    const bins = [
      { label: '< 9th grade',          key: 'DP02_0060E' },
      { label: '9th-12th, no diploma', key: 'DP02_0061E' },
      { label: 'HS graduate',          key: 'DP02_0062E' },
      { label: 'Some college, no deg.', key: 'DP02_0063E' },
      { label: "Associate's degree",   key: 'DP02_0064E' },
      { label: "Bachelor's degree",    key: 'DP02_0065E' },
      { label: 'Graduate / prof.',     key: 'DP02_0066E' },
    ];
    const values = bins.map(b => safe(b.key));

    const hsOrHigher   = safe('DP02_0067E');
    const bachOrHigher = safe('DP02_0068E');
    const pct = (v) => pop25Plus > 0 ? (v / pop25Plus * 100).toFixed(1) + '%' : '—';

    setText('statEduPop25Plus', fmtNum(pop25Plus));
    setText('statEduHsOrHigher', pct(hsOrHigher));
    setText('statEduBachOrHigher', pct(bachOrHigher));
    setText('statEduGradProf', pct(safe('DP02_0066E')));

    const canvas = document.getElementById('chartEducation');
    if (canvas && values.some(v => v > 0)) {
      const palette = [t.c1, t.c2, t.c3, t.c4, t.c5, t.c1, t.c2];
      makeChart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: bins.map(b => b.label),
          datasets: [{ data: values, backgroundColor: palette }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: function (ctx) {
                  const v = ctx.parsed.y;
                  const p = pop25Plus > 0 ? (v / pop25Plus * 100).toFixed(1) : '0';
                  return fmtNum(v) + ' people (' + p + '% of pop 25+)';
                },
              },
            },
          },
          scales: {
            x: { ticks: { color: t.muted, font: { size: 10 } },
                 grid: { display: false } },
            y: { ticks: { color: t.muted, callback: v => fmtNum(v) },
                 grid: { color: t.border } },
          },
        },
      });
    }
  }

  function renderRentBurdenBins(profile) {
    const canvas = document.getElementById('chartRentBurdenBins');
    if (!canvas || !profile) return;
    const t       = chartTheme();
    const safeNum = U().safeNum;
    // DP04 gross-rent-as-pct-of-income bins (ACS 2023). The cached
    // summary files and fetchAcsExtended both populate the *PE
    // (percent-of-renters) fields, not the *E (count) fields.
    const bins = [
      { label: '<15%',    key: 'DP04_0137PE' },
      { label: '15–20%',  key: 'DP04_0138PE' },
      { label: '20–25%',  key: 'DP04_0139PE' },
      { label: '25–30%',  key: 'DP04_0140PE' },
      { label: '30–35%',  key: 'DP04_0141PE' },
      { label: '35%+',    key: 'DP04_0142PE' },
    ];
    const values = bins.map(b => safeNum(profile[b.key]) || 0);
    if (values.every(v => v === 0)) return;
    /* F209 — Semantic cost-burden palette. The site CSS overrides
       --chart-1 to blue (#1e5799) and --chart-5 to dark green (#166534);
       using those for "cost-burdened" bins makes green = burdened, which
       inverts the universal mental model (green = safe, red = problem).
       Hardcode the semantic colors here so the bicolor split reads
       correctly at a glance: teal-green for "not burdened," red for
       "cost-burdened." Matches the renter chart for parity. */
    var SAFE_COLOR = '#0f766e';   // teal-700 — "not cost-burdened"
    var BURDEN_COLOR = '#dc2626'; // red-600 — "cost-burdened"
    const colors = bins.map((_b, i) => i < 4 ? SAFE_COLOR : BURDEN_COLOR);
    /* F164 — Bicolor bars (first four bins not cost-burdened, last two
       cost-burdened) used to render without a legend, so readers had no
       way to know what the two colors meant. Inject a 2-swatch legend
       via labels.generateLabels — keeps the data structure unchanged
       while making the threshold legible at a glance. */
    makeChart(canvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: bins.map(b => b.label),
        // The label names the workbook column (it read "Series 1" with bare percents, Codex delta check F7,
        // 26 Nov 2026); the legend below draws its own two swatches.
        datasets: [{ label: 'Renter households (% of all renters)', data: values, backgroundColor: colors }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            display: true,
            position: 'top',
            labels: {
              color: t.text,
              boxWidth: 14,
              boxHeight: 14,
              generateLabels: function () {
                return [
                  { text: 'Not cost-burdened (<30% of income)',
                    fillStyle: SAFE_COLOR, strokeStyle: SAFE_COLOR, lineWidth: 0,
                    hidden: false },
                  { text: 'Cost-burdened (30% or more of income)',
                    fillStyle: BURDEN_COLOR, strokeStyle: BURDEN_COLOR, lineWidth: 0,
                    hidden: false },
                ];
              },
            },
          },
        },
        scales: {
          x: categoryAxis('Share of income spent on rent'),
          y: pctAxis('% of renter households'),
        },
      },
    });
  }

  /**
   * renderModeShare — render commute mode share chart (chartMode).
   * Prefers the B08301 worker counts (every mode, as shares of all workers);
   * falls back to the S0801 shares. A mode the source does not carry is left
   * off the chart, never drawn as 0%.
   * @param {object|null} s0801  - ACS S0801 commute table
   * @param {object|null} counts - ACS B08301 counts {total, drive, carpool, transit, walk, bike, other, work_from_home}
   */
  function renderModeShare(s0801, counts) {
    const canvas = document.getElementById('chartMode');
    if (!canvas) return;
    const t = chartTheme();
    const safeNum = U().safeNum;
    const modeYear = s0801 && s0801._acsYear ? s0801._acsYear : '';
    const seriesLabel = s0801 && s0801._acsSeries === 'acs1' ? 'ACS 1-year' : 'ACS 5-year';
    const total = counts ? safeNum(counts.total) : null;
    let modes, subtitle;
    if (total && total > 0) {
      const share = (k) => { const n = safeNum(counts[k]); return n === null ? null : Math.round(n / total * 1000) / 10; };
      // Summaries built before taxi and motorcycle were added to 'other' leave
      // them out of every mode; the workers no mode counts are those, so Other
      // is the remainder of the total when that is larger.
      const named = ['drive', 'carpool', 'transit', 'walk', 'bike', 'work_from_home'].map(k => safeNum(counts[k]));
      const rest = named.every(n => n !== null) ? total - named.reduce((a, n) => a + n, 0) : null;
      const otherCount = safeNum(counts.other);
      const otherShare = rest !== null && (otherCount === null || rest > otherCount)
        ? Math.round(rest / total * 1000) / 10 : share('other');
      modes = [
        { label: 'Drive alone', v: share('drive') },
        { label: 'Carpool',     v: share('carpool') },
        { label: 'Transit',     v: share('transit') },
        { label: 'Walk',        v: share('walk') },
        { label: 'Bicycle',     v: share('bike') },
        { label: 'WFH',         v: share('work_from_home') },
        { label: 'Other',       v: otherShare },
      ];
      subtitle = `ACS B08301: ${Math.round(total).toLocaleString('en-US')} workers 16+ (% of workers)`;
    } else {
      const pct = (k) => safeNum(s0801 && s0801[k]);
      modes = [
        { label: 'Drive alone', v: pct('S0801_C01_003E') },
        { label: 'Carpool',     v: pct('S0801_C01_004E') },
        { label: 'Transit',     v: pct('S0801_C01_009E') },
        { label: 'Walk',        v: pct('S0801_C01_010E') },
        { label: 'Bicycle',     v: pct('S0801_C01_011E') },
        { label: 'WFH',         v: pct('S0801_C01_013E') },
        { label: 'Other',       v: pct('S0801_C01_012E') },
      ];
      subtitle = `${seriesLabel}${modeYear ? ' ' + modeYear : ''} mode shares (% of workers 16+)`;
    }
    const missing = modes.filter(m => m.v === null).map(m => m.label);
    modes = modes.filter(m => m.v !== null);
    if (missing.length) subtitle += ` · not in the data: ${missing.join(', ')}`;
    makeChart(canvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: modes.map(m => m.label),
        datasets: [{ data: modes.map(m => m.v), backgroundColor: t.c1 }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          subtitle: {
            display: true,
            text: subtitle,
            color: t.muted,
          },
        },
        scales: {
          x: categoryAxis('Commute mode'),
          y: pctAxis('Mode Share (% of workers)'),
        },
      },
    });
  }

  /**
   * renderLehd — render LEHD employment flow chart (chartLehd).
   * @param {object|null} lehd    - LEHD JSON data
   * @param {string}      geoType
   * @param {string}      geoid
   */
  function renderLehd(lehd, geoType, geoid) {
    const canvas = document.getElementById('chartLehd');
    const noteEl = S().els && S().els.lehdNote;
    if (!canvas) return;
    if (!lehd) {
      if (noteEl) noteEl.textContent = 'LEHD flow cache not yet available for this geography.';
      return;
    }
    const t = chartTheme();
    const safeNum = U().safeNum;
    const fmtNum  = U().fmtNum;
    // The cache files publish scalar `within`, `inflow`, `outflow` —
    // not a yearly `flows[]` array. Render the current snapshot as
    // three grouped bars so the commuter-flow story is readable at a
    // glance. (A future enhancement could plot history if the cache
    // ever starts shipping flows[].)
    // A missing flow stays null (no bar, named in the note); a published 0 stays 0.
    const within  = safeNum(lehd.within);
    const inflow  = safeNum(lehd.inflow);
    const outflow = safeNum(lehd.outflow);
    const flowNames = ['live and work here', 'commute in', 'commute out'];
    const missingFlows = [within, inflow, outflow]
      .map(function (v, i) { return v == null ? flowNames[i] : null; })
      .filter(Boolean);
    if (missingFlows.length === 3 || (within === 0 && inflow === 0 && outflow === 0)) {
      _placeholderInBox(canvas, 'LEHD flow data not available for this geography.');
      if (noteEl) noteEl.textContent = '';
      return;
    }
    const missingNote = missingFlows.length
      ? 'Not available in the LEHD file for this geography: ' + missingFlows.join(', ') + '. No bar is drawn for it.'
      : '';
    makeChart(canvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: ['Live & work in area', 'Inflow (commute in)', 'Outflow (commute out)'],
        datasets: [{
          data: [within, inflow, outflow],
          backgroundColor: [t.c3, t.c1, t.c5],
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: function (c) { return fmtNum(c.parsed.y) + ' workers'; } } },
        },
        scales: {
          x: { ticks: { color: t.muted }, grid: { color: t.border } },
          y: { ticks: { color: t.muted, callback: function (v) { return fmtNum(v); } }, grid: { color: t.border } },
        },
      },
    });
    if (noteEl) {
      var isPlace = geoType === 'place' || geoType === 'cdp';
      var srcNote = '';
      if (isPlace && lehd.flows_source === 'block-od') {
        srcNote = 'Place-level flows from BLOCK-classified LEHD LODES OD — every (home block → work block) pair classified against the place boundary; no intra-place double-counting.';
      } else if (isPlace && lehd.flows_source === 'tract-lodes') {
        srcNote = 'Place-level flows aggregated from tract-level LEHD LODES, weighted by the place’s population share of each tract — directional where a tract extends past the municipal boundary.';
      }
      noteEl.textContent = [srcNote, missingNote].filter(Boolean).join(' ');
    }
  }

  /**
   * renderDolaPyramid — render age pyramid (chartPyramid) and senior
   * housing need chart (chartSenior) from DOLA SYA + ACS B01001 data.
   *
   * F185 — Accepts EITHER county DOLA data, EITHER place ACS cohorts, or
   * BOTH. When both are present (place geography selected), each chart
   * renders two side-by-side bar groups: the place from ACS B01001
   * 5-year estimates + the containing county from DOLA SYA projections.
   *
   * @param {object|null} dola      - DOLA SYA JSON (county/state) — null on place-only
   * @param {object|null} placeCoh  - ACS B01001 cohort response — null on county/state
   * @param {object|null} ctx       - F186: explicit { geoType, geoid, geoLabel, contextCounty }
   *                                  passed by the controller BEFORE state.current is updated.
   *                                  Without it, labels lagged one selection behind (e.g. user
   *                                  switched Acres Green → Fruita, chart still said Acres Green).
   *                                  Falls back to S().state.current for back-compat.
   */
  function renderDolaPyramid(dola, placeCoh, ctx) {
    const pyramidCanvas = document.getElementById('chartPyramid');
    const seniorCanvas  = document.getElementById('chartSenior');
    const noteEl = S().els && S().els.seniorNote;

    if (!dola && !placeCoh) {
      if (noteEl) noteEl.textContent = 'DOLA/SDO age data not yet available for this geography.';
      return;
    }
    const t = chartTheme();
    const fmtNum = U().fmtNum;

    // DOLA SYA cache files store age data as three parallel arrays:
    //   ages   = [0, 1, 2, …, 100]   (single year of age)
    //   male   = [count_age_0, count_age_1, …]
    //   female = [count_age_0, count_age_1, …]
    // Earlier code assumed a `cohorts[]` shape that this file format
    // doesn't have — so both charts rendered empty. Bin into standard
    // 5-year cohorts here.
    const COHORTS = [
      { label: '0–4',   from: 0,  to: 4  },
      { label: '5–9',   from: 5,  to: 9  },
      { label: '10–14', from: 10, to: 14 },
      { label: '15–19', from: 15, to: 19 },
      { label: '20–24', from: 20, to: 24 },
      { label: '25–29', from: 25, to: 29 },
      { label: '30–34', from: 30, to: 34 },
      { label: '35–39', from: 35, to: 39 },
      { label: '40–44', from: 40, to: 44 },
      { label: '45–49', from: 45, to: 49 },
      { label: '50–54', from: 50, to: 54 },
      { label: '55–59', from: 55, to: 59 },
      { label: '60–64', from: 60, to: 64 },
      { label: '65–69', from: 65, to: 69 },
      { label: '70–74', from: 70, to: 74 },
      { label: '75–79', from: 75, to: 79 },
      { label: '80–84', from: 80, to: 84 },
      { label: '85+',   from: 85, to: 200 },
    ];

    const maleArr   = (dola && Array.isArray(dola.male))   ? dola.male   : [];
    const femaleArr = (dola && Array.isArray(dola.female)) ? dola.female : [];
    const sumRange = (arr, from, to) => {
      let s = 0;
      for (let age = from; age <= to && age < arr.length; age++) s += Number(arr[age]) || 0;
      return s;
    };

    const labels = COHORTS.map(c => c.label);
    const countyMalePos   = COHORTS.map(c => sumRange(maleArr,   c.from, c.to));
    const countyFemalePos = COHORTS.map(c => sumRange(femaleArr, c.from, c.to));
    // Pyramid convention: male bars to the left (negative), female to right.
    const countyMaleData   = countyMalePos.map(v => -v);
    const countyFemaleData = countyFemalePos;

    // F185 — place series from ACS B01001 cohorts (already binned to 5-year)
    // Aligned to the same COHORTS labels so they slot side-by-side cleanly.
    const placeMalePos   = placeCoh && Array.isArray(placeCoh.cohorts)
      ? COHORTS.map(c => {
          const bin = placeCoh.cohorts.find(b => b.label.replace('–','-') === c.label.replace('–','-'));
          return bin ? (Number(bin.male)   || 0) : 0;
        })
      : null;
    const placeFemalePos = placeCoh && Array.isArray(placeCoh.cohorts)
      ? COHORTS.map(c => {
          const bin = placeCoh.cohorts.find(b => b.label.replace('–','-') === c.label.replace('–','-'));
          return bin ? (Number(bin.female) || 0) : 0;
        })
      : null;
    const placeMaleData   = placeMalePos   ? placeMalePos.map(v => -v) : null;
    const placeFemaleData = placeFemalePos ? placeFemalePos.slice()    : null;

    // F186 — Prefer the explicit ctx the controller passes (always reflects the
    // jurisdiction currently being rendered). Fall back to S().state.current if
    // an older caller invokes without ctx — that's stale by one cycle but still
    // mostly works.
    const cur = ctx || ((S().state && S().state.current) || {});
    const _rawPlaceLabel = String(cur.geoLabel || cur.label || cur.name || '').replace(/\s*\((?:town|city|CDP)\)\s*$/i, '').trim();
    const _placeLabel = _rawPlaceLabel || 'place';
    // F135 — `cur.contextCounty` is a 5-digit FIPS code (e.g. "08001"), not a
    // label. The previous code treated it as text and the senior-growth
    // legend rendered "08069" instead of "Larimer County". Resolve FIPS →
    // county name via the geo-config the controller loads, with a hard-coded
    // CO_COUNTY_NAMES fallback so the lookup works even if the registry is
    // mid-load. If both fail we fall back to "Containing county" rather
    // than expose the raw FIPS.
    const _CO_COUNTY_NAMES = {
      '08001':'Adams','08003':'Alamosa','08005':'Arapahoe','08007':'Archuleta','08009':'Baca',
      '08011':'Bent','08013':'Boulder','08014':'Broomfield','08015':'Chaffee','08017':'Cheyenne',
      '08019':'Clear Creek','08021':'Conejos','08023':'Costilla','08025':'Crowley','08027':'Custer',
      '08029':'Delta','08031':'Denver','08033':'Dolores','08035':'Douglas','08037':'Eagle',
      '08039':'Elbert','08041':'El Paso','08043':'Fremont','08045':'Garfield','08047':'Gilpin',
      '08049':'Grand','08051':'Gunnison','08053':'Hinsdale','08055':'Huerfano','08057':'Jackson',
      '08059':'Jefferson','08061':'Kiowa','08063':'Kit Carson','08065':'Lake','08067':'La Plata',
      '08069':'Larimer','08071':'Las Animas','08073':'Lincoln','08075':'Logan','08077':'Mesa',
      '08079':'Mineral','08081':'Moffat','08083':'Montezuma','08085':'Montrose','08087':'Morgan',
      '08089':'Otero','08091':'Ouray','08093':'Park','08095':'Phillips','08097':'Pitkin',
      '08099':'Prowers','08101':'Pueblo','08103':'Rio Blanco','08105':'Rio Grande','08107':'Routt',
      '08109':'Saguache','08111':'San Juan','08113':'San Miguel','08115':'Sedgwick','08117':'Summit',
      '08119':'Teller','08121':'Washington','08123':'Weld','08125':'Yuma',
    };
    function _resolveCountyLabel(raw) {
      var s = String(raw || '').trim();
      if (!s) return '';
      // If it's a 5-digit FIPS, look up the name.
      if (/^\d{5}$/.test(s)) {
        if (_CO_COUNTY_NAMES[s]) return _CO_COUNTY_NAMES[s] + ' County';
        var conf = window.__HNA_GEO_CONFIG;
        if (conf && Array.isArray(conf.counties)) {
          var entry = conf.counties.find(function (c) { return c.geoid === s; });
          if (entry && entry.label) {
            return /county$/i.test(entry.label) ? entry.label : entry.label + ' County';
          }
        }
        return ''; // unresolved
      }
      // Already a label
      return s.replace(/county$/i, 'County');
    }
    const _countyLabel = _resolveCountyLabel(cur.containingCounty || cur.contextCounty) || 'Containing county';

    if (pyramidCanvas) {
      const countyHasData = countyMalePos.some(v => v !== 0) || countyFemaleData.some(v => v !== 0);
      const placeHasData  = placeMalePos && (placeMalePos.some(v => v !== 0) || placeFemalePos.some(v => v !== 0));
      if (!countyHasData && !placeHasData) {
        _placeholderInBox(pyramidCanvas, 'Age data not available for this geography.');
      } else {
        const datasets = [];
        if (placeHasData) {
          datasets.push({ label: _placeLabel + ' · Male',   data: placeMaleData,   backgroundColor: t.c1, borderWidth: 0, stack: 'place' });
          datasets.push({ label: _placeLabel + ' · Female', data: placeFemaleData, backgroundColor: t.c3, borderWidth: 0, stack: 'place' });
        }
        if (countyHasData) {
          datasets.push({ label: _countyLabel + ' · Male',   data: countyMaleData,   backgroundColor: t.c2, borderWidth: 0, stack: 'county' });
          datasets.push({ label: _countyLabel + ' · Female', data: countyFemaleData, backgroundColor: t.c4, borderWidth: 0, stack: 'county' });
        }
        makeChart(pyramidCanvas.getContext('2d'), {
          type: 'bar',
          data: { labels, datasets },
          options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { labels: { color: t.text } },
              tooltip: { callbacks: { label: function (c) {
                return c.dataset.label + ': ' + fmtNum(Math.abs(c.parsed.x));
              } } },
            },
            scales: {
              x: { stacked: false, ticks: { color: t.muted, callback: v => fmtNum(Math.abs(v)) }, grid: { color: t.border } },
              y: { ticks: { color: t.muted }, grid: { color: t.border } },
            },
          },
        });
      }
    }

    if (seniorCanvas) {
      // Senior cohorts are the last entries (65–69, 70–74, 75–79, 80–84, 85+).
      const seniorIdxStart = COHORTS.findIndex(c => c.from === 65);
      const seniorCohorts = seniorIdxStart >= 0 ? COHORTS.slice(seniorIdxStart) : [];
      const seniorLabels = seniorCohorts.map(c => c.label);
      const countySeniors = seniorCohorts.map(c =>
        sumRange(maleArr, c.from, c.to) + sumRange(femaleArr, c.from, c.to)
      );
      const placeSeniors = placeMalePos
        ? seniorCohorts.map(c => {
            const i = COHORTS.findIndex(cc => cc.label === c.label);
            return i >= 0 ? (placeMalePos[i] + placeFemalePos[i]) : 0;
          })
        : null;
      const countyHasData = countySeniors.some(v => v > 0);
      const placeHasData  = placeSeniors && placeSeniors.some(v => v > 0);
      if (!countyHasData && !placeHasData) {
        _placeholderInBox(seniorCanvas, 'Senior age data not available for this geography.');
      } else {
        const datasets = [];
        if (placeHasData) {
          datasets.push({ label: _placeLabel, data: placeSeniors, backgroundColor: t.c1 });
        }
        if (countyHasData) {
          datasets.push({ label: _countyLabel, data: countySeniors, backgroundColor: t.c4 });
        }
        makeChart(seniorCanvas.getContext('2d'), {
          type: 'bar',
          data: { labels: seniorLabels, datasets },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { display: datasets.length > 1, labels: { color: t.text } },
              tooltip: { callbacks: { label: function (c) { return c.dataset.label + ': ' + fmtNum(c.parsed.y) + ' people'; } } },
            },
            scales: {
              x: { ticks: { color: t.muted }, grid: { color: t.border } },
              y: { ticks: { color: t.muted, callback: function (v) { return fmtNum(v); } }, grid: { color: t.border } },
            },
          },
        });
      }
    }

    const isPlace = cur.geoType === 'place' || cur.geoType === 'cdp';
    const placeDolaScopeNote = isPlace
      ? 'County data shown for this place: DOLA single-year-of-age projections are county-level; place ACS bars are shown where available.'
      : '';
    setChartScopeNote('chartPyramid', placeDolaScopeNote);
    setChartScopeNote('chartSenior', placeDolaScopeNote);

    // F185 — Disclosure: surface what each series came from.
    if (noteEl) {
      if (isPlace && placeCoh && _rawPlaceLabel) {
        const yr = placeCoh.year || 'ACS 5-year';
        noteEl.innerHTML =
          '<strong>' + escHtml(_placeLabel) + '</strong> bars: ACS 5-year B01001 ' + escHtml(String(yr)) +
          ' (live Census API). <strong>' + escHtml(_countyLabel) +
          '</strong> bars: DOLA SDO single-year-of-age projection. Two sources, two vintages — directional comparison only.';
        noteEl.style.fontSize = '.78rem';
        noteEl.style.color = 'var(--muted)';
        noteEl.style.marginTop = '4px';
        noteEl.style.fontStyle = 'italic';
      } else if (isPlace && _rawPlaceLabel) {
        // No place age table, so the county stands in (F183). The note names
        // whose ages these are, whose figures, and why, in plain words. The
        // published site carries no Census key, so there the place table is
        // never requested; "fetch failed" told every visitor a call had
        // broken when none was made (trust sweep, 2026-10-18).
        const dolaYear = dola && Number.isFinite(Number(dola.pyramidYear)) ? ' for ' + Number(dola.pyramidYear) : '';
        const why = ctx && ctx.placeAgeReason === 'census_failed'
          ? 'The Census Bureau’s age table for ' + escHtml(_placeLabel) + ' did not load, so the county stands in.'
          : 'This page does not load the Census Bureau’s age table for ' + escHtml(_placeLabel) + ', so the county stands in.';
        noteEl.innerHTML =
          '<strong>Ages shown are for ' + escHtml(_countyLabel) + '</strong>, from the State Demography Office’s county figures' +
          dolaYear + '. ' + why;
        noteEl.style.fontSize = '.78rem';
        noteEl.style.color = 'var(--muted)';
        noteEl.style.marginTop = '4px';
        noteEl.style.fontStyle = 'italic';
      } else {
        noteEl.textContent = '';
        noteEl.style.cssText = '';
      }
    }
  }

  // ---------------------------------------------------------------------------
  // LIHTC / QCT / DDA map overlays
  // ---------------------------------------------------------------------------

  /**
  /* F179 — LIHTC recency badge. Reads ranking-index.json (augmented
     with latest_lihtc_year / drought_years / recency_score / recency_
     basis by scripts/augment_ranking_index_recency.mjs) and renders a
     compact badge above the stat cards in the LIHTC panel. Cached so
     repeated render passes share one fetch. Safe to call before the
     ranking-index is loaded — the renderer just clears the slot until
     data arrives. */
  let _rankRecencyCache = null;
  function _loadRankRecency() {
    if (_rankRecencyCache) return _rankRecencyCache;
    const _fetcher = (typeof window.safeFetchJSON === 'function')
      ? window.safeFetchJSON
      : (u) => fetch(u, { cache: 'no-store' }).then(r => r.ok ? r.json() : null);
    _rankRecencyCache = _fetcher('data/hna/ranking-index.json', { cache: 'no-store' })
      .then(j => {
        const out = {};
        const rows = (j && Array.isArray(j.rankings)) ? j.rankings : [];
        for (const r of rows) {
          if (!r || !r.geoid) continue;
          const m = r.metrics || {};
          out[r.geoid] = {
            latest_lihtc_year: m.latest_lihtc_year,
            drought_years:     m.drought_years,
            lihtc_project_count: m.lihtc_project_count,
            r1_2026_count:     m.r1_2026_count,
            r2_2026_count:     m.r2_2026_count,
            recency_score:     m.recency_score,
            recency_basis:     m.recency_basis,
            // F191 point-in-polygon count. The name match that produces
            // recency_basis misses LIHTC inside CDPs, so a 'never_funded'
            // basis alongside a non-zero boundary count is a known
            // disagreement, not a contradiction to hide.
            lihtc_in_boundary: m.lihtc_in_boundary,
          };
        }
        return out;
      })
      .catch(() => ({}));
    return _rankRecencyCache;
  }
  function _renderLihtcRecencyBadge(geoid, observedFeatureCount) {
    const host = document.getElementById('lihtcRecencyBadge');
    if (!host) return;
    _loadRankRecency().then(map => {
      if (!host.isConnected) return;
      const rec = map[geoid];

      // Three states, and they are NOT the same thing. Collapsing them is how
      // this badge spent three months telling every jurisdiction in Colorado
      // "No CHFA LIHTC awards on record · maximum opportunity score":
      //
      //   measured, funded      → recency_basis names where the year came from
      //   measured, never funded→ recency_basis === 'never_funded'. A finding.
      //   NOT MEASURED          → no record at all. Not a finding, and it must
      //                           not be rendered as one.
      //
      // The June 2026 rebuild ran build_ranking_index.py without the two
      // augmenters that write these fields, so every entry landed in the third
      // state — and the code read that as the second one. See #1698.
      const measured        = !!(rec && rec.recency_basis);
      const neverFunded     = measured && rec.recency_basis === 'never_funded';
      const boundaryCount   = (rec && typeof rec.lihtc_in_boundary === 'number') ? rec.lihtc_in_boundary : 0;
      const observed        = (typeof observedFeatureCount === 'number') ? observedFeatureCount : 0;
      const projectsVisible = Math.max(boundaryCount, observed);

      if (!measured) {
        // No recency record was produced for this geography. Say that, and
        // claim nothing about CHFA's award history.
        host.innerHTML =
          '<div style="font-size:1rem;padding:.5rem .65rem;border:1px dashed var(--border);border-radius:6px;color:var(--muted);background:var(--bg2)">' +
            '<strong style="color:var(--text)">LIHTC award history not available</strong> for this jurisdiction · ' +
            'the recency index carries no record for this geography, so no drought signal is shown' +
            (projectsVisible > 0
              ? ' · ' + projectsVisible + ' LIHTC project' + (projectsVisible === 1 ? '' : 's') + ' mapped below'
              : '') +
            ' · for award timing consult <a href="https://www.chfainfo.com/" target="_blank" rel="noopener">CHFA</a> directly.' +
          '</div>';
        return;
      }

      if (neverFunded) {
        if (projectsVisible > 0) {
          // CHFA name-matching found nothing, but projects sit inside the
          // boundary. That is the known limitation of matching by city name
          // (F191 exists because of it) — surface the disagreement rather than
          // asserting "no awards" over the top of visible projects.
          host.innerHTML =
            '<div style="font-size:1rem;padding:.5rem .65rem;border:1px dashed var(--border);border-radius:6px;color:var(--muted);background:var(--bg2)">' +
              '<strong style="color:var(--text)">No CHFA award matched to this jurisdiction by name</strong> · ' +
              'but ' + projectsVisible + ' LIHTC project' + (projectsVisible === 1 ? '' : 's') +
              ' fall' + (projectsVisible === 1 ? 's' : '') + ' inside its boundary. ' +
              'Name matching misses awards recorded under a neighbouring city or an unincorporated address, ' +
              'so treat the drought signal as unknown here and check <a href="https://www.chfainfo.com/" target="_blank" rel="noopener">CHFA</a> directly.' +
            '</div>';
          return;
        }
        host.innerHTML =
          '<div style="font-size:1rem;padding:.5rem .65rem;border:1px dashed var(--border);border-radius:6px;color:var(--muted);background:var(--bg2)">' +
            '<strong style="color:var(--text)">No CHFA LIHTC awards on record</strong> for this jurisdiction · maximum opportunity score, but verify against historical CHFA reports if surprising' +
          '</div>';
        return;
      }

      if (rec.latest_lihtc_year == null) {
        // Measured, not never-funded, and yet no year. Should not happen; say
        // so rather than falling through into a badge built from nulls.
        host.innerHTML =
          '<div style="font-size:1rem;padding:.5rem .65rem;border:1px dashed var(--border);border-radius:6px;color:var(--muted);background:var(--bg2)">' +
            '<strong style="color:var(--text)">LIHTC award year unavailable</strong> · ' +
            'the recency record for this jurisdiction has a basis of "' + rec.recency_basis + '" but no year attached' +
          '</div>';
        return;
      }
      const yr = rec.latest_lihtc_year;
      const drought = rec.drought_years;
      const basis = rec.recency_basis;
      const n = rec.lihtc_project_count;
      const r1 = rec.r1_2026_count || 0;
      const r2 = rec.r2_2026_count || 0;
      // Color the badge by drought urgency. ≥8yr drought is a "strong
      // candidate" signal in the OF; 4-7yr is moderate; <4yr is a busy
      // jurisdiction (saturation risk).
      const isFresh = drought < 4;
      const isWarm  = drought < 8;
      const accent = isFresh ? '#16a34a' : (isWarm ? '#f59e0b' : '#dc2626');
      const droughtLabel = isFresh ? 'fresh award' : (isWarm ? 'moderate drought' : 'strong drought signal');
      // Basis tag explains where the latest_year came from.
      const basisTag = ({
        award_year: 'CHFA AwardYear',
        pis_year:   'feed year only (AwardYear missing)',
        r1_bridge:  '2026 R1 bridge',
        r2_bridge:  '2026 R2 bridge',
        never_funded: 'no records',
      })[basis] || basis;
      host.innerHTML =
        '<div style="font-size:1rem;padding:.55rem .7rem;border:1px solid ' + accent + ';border-left-width:4px;border-radius:6px;background:' + accent + '12">' +
          '<div style="display:flex;align-items:baseline;justify-content:space-between;gap:.5rem;flex-wrap:wrap">' +
            '<strong>Last LIHTC: ' + yr + ' · ' + drought + '-year' + (drought === 1 ? '' : 's') + ' since</strong>' +
            '<span style="font-size:1rem;font-weight:700;color:' + accent + ';text-transform:uppercase;letter-spacing:.04em">' + droughtLabel + '</span>' +
          '</div>' +
          '<div style="margin-top:2px;font-size:1rem;color:var(--muted)">' +
            n + ' project' + (n === 1 ? '' : 's') + ' on record' +
            (r1 > 0 ? ' · <strong style="color:var(--accent)">' + r1 + ' 2026 R1 award' + (r1 === 1 ? '' : 's') + '</strong>' : '') +
            (r2 > 0 ? ' · <strong style="color:var(--accent)">' + r2 + ' 2026 R2 award' + (r2 === 1 ? '' : 's') + '</strong>' : '') +
            ' · basis: ' + basisTag +
          '</div>' +
        '</div>';
    });
  }

  /**
   * renderLihtcLayer — render LIHTC project markers on the HNA map.
   * Creates a Leaflet layer with divIcon markers and popup detail panels.
   * Also registers all features in HNAState.allLihtcFeatures for viewport filtering.
   *
   * @param {GeoJSON.FeatureCollection|null} data - LIHTC project feature collection
   */
  function renderLihtcLayer(data, placeCtx) {
    if (!window.L || !S().map) return;

    // Clear existing layer
    if (S().lihtcLayer) { S().lihtcLayer.remove(); S().lihtcLayer = null; }
    S().allLihtcFeatures = [];

    const features = (data && Array.isArray(data.features)) ? data.features : [];
    S().allLihtcFeatures = features;

    // Update project + unit stats. When a place/CDP is selected, break out the
    // jurisdiction's OWN projects (matched by project city) from the containing
    // county total — a bare county count shown for a small town overstates the
    // local pipeline (e.g. New Castle has 1 LIHTC project, Garfield County 7).
    const countEl = S().els && S().els.statLihtcCount;
    const unitsEl = S().els && S().els.statLihtcUnits;
    const projCity = (p) => String(p.PROJ_CTY || p.proj_cty || p.PROJ_CITY || p.CITY || '').trim().toUpperCase();
    const liUnits  = (p) => parseInt(p.LI_UNITS || p.li_units || 0, 10) || 0;
    const totalUnits = features.reduce((sum, f) => sum + liUnits(f.properties || {}), 0);
    const subOf = (el, txt) => { if (el && el.parentElement) { const s = el.parentElement.querySelector('.s'); if (s) s.textContent = txt; } };

    const isPlace = placeCtx && (placeCtx.type === 'place' || placeCtx.type === 'cdp') && placeCtx.name;
    if (isPlace) {
      const placeLabel = String(placeCtx.name).replace(/\s*\((?:town|city|CDP)\)\s*$/i, '').trim();
      const target = placeLabel.toUpperCase();
      const inPlace = features.filter(f => projCity(f.properties || {}) === target);
      const placeUnits = inPlace.reduce((sum, f) => sum + liUnits(f.properties || {}), 0);
      const cn = (features.find(f => (f.properties || {}).CNTY_NAME) || {}).properties;
      let countyLabel = (cn && cn.CNTY_NAME) ? cn.CNTY_NAME : 'county';
      if (!/county$/i.test(countyLabel)) countyLabel += ' County';
      if (countEl) countEl.textContent = inPlace.length;
      subOf(countEl, 'in ' + placeLabel + ' · ' + features.length + ' in ' + countyLabel);
      if (unitsEl) unitsEl.textContent = U().fmtNum(placeUnits);
      subOf(unitsEl, 'in ' + placeLabel + ' · ' + U().fmtNum(totalUnits) + ' county-wide');
    } else {
      // The source the controller resolved, not a fixed "HUD database".
      const sourceLabel = (data && data._sourceLabel) || 'Source not recorded';
      if (countEl) countEl.textContent = features.length;
      subOf(countEl, sourceLabel);
      if (unitsEl) unitsEl.textContent = U().fmtNum(totalUnits);
      subOf(unitsEl, sourceLabel);
    }

    // F179 — Recency badge. Reads ranking-index.json (augmented with
    // recency fields by scripts/augment_ranking_index_recency.mjs) so
    // the user sees "Last LIHTC: 2020 · 6yr drought" inline without
    // having to scan the project list.
    const curGeoid = (S().state && S().state.current && S().state.current.geoid) || null;
    // Pass the actual project count we just rendered so the badge can avoid
    // saying "max opportunity score" for jurisdictions that visibly have
    // projects listed below (ranking-index coverage gap, not a real "no
    // awards" signal — this was the Pagosa Springs / Archuleta County bug).
    if (curGeoid) _renderLihtcRecencyBadge(curGeoid, features.length);

    // Source badge for info panel: the source this collection came from, not a default.
    const lihtcDataSource = (data && data._source) || S().lihtcDataSource || 'HUD';
    const sourceBadge = lihtcDataSource !== 'HUD'
      ? '<span class="source-badge source-badge--chfa">CHFA</span>'
      : '<span class="source-badge source-badge--hud">HUD</span>';

    // Build Leaflet layer with divIcon markers and popups
    S().lihtcLayer = L.geoJSON({ type: 'FeatureCollection', features }, {
      pointToLayer(feature, latlng) {
        const icon = L.divIcon({
          className: 'lihtc-marker',
          html: '<span class="lihtc-dot" aria-hidden="true"></span>',
          iconSize: [12, 12],
          iconAnchor: [6, 6],
        });
        // Leaflet makes every marker a focusable role="button"; without a
        // title it has no accessible name, so screen readers announce
        // hundreds of unnamed buttons (axe aria-command-name).
        const props = feature.properties || {};
        const name = props.PROJECT || props.project || props.PROJ_NM || 'Tax credit property';
        return L.marker(latlng, { icon, title: String(name) + ' (tax credit property)' });
      },
      onEachFeature(feature, layer) {
        const p = feature.properties || {};
        const popupHtml = U().lihtcPopupHtml
          ? U().lihtcPopupHtml(p, lihtcDataSource)
          : `<strong>${escHtml(p.PROJECT || p.project || 'LIHTC Project')}</strong>`;
        layer.bindPopup(popupHtml, { maxWidth: 320 });
      },
    });

    if (S().els && S().els.layerLihtc && S().els.layerLihtc.checked) {
      S().lihtcLayer.addTo(S().map);
    }

    // Show source label in status bar
    const statusEl = S().els && S().els.lihtcMapStatus;
    if (statusEl) {
      statusEl.innerHTML = `Source: ${escHtml((data && data._sourceLabel) || 'Source not recorded')} ${sourceBadge}`;
    }

    // Update info panel to reflect current viewport
    updateLihtcInfoPanel();
  }

  // F126 — kick the affordable-housing properties.json fetch on first
  // load and cache the resolved array for synchronous use inside
  // updateLihtcInfoPanel. Returns immediately (panel re-renders when
  // ready). Shared with the map layer — no double fetch.
  let _affordablePropsSync = null;
  if (typeof window !== 'undefined' && window.AffordableHousingLayer && window.AffordableHousingLayer.loadProperties) {
    window.AffordableHousingLayer.loadProperties().then(props => {
      _affordablePropsSync = Array.isArray(props) ? props : [];
      // F174 — surface the preservation-candidate subset on HNAState so
      // lihtcPopupHtml can annotate LIHTC tooltips with preservation
      // status without needing its own fetch. Match by program_type.
      try {
        const pres = _affordablePropsSync.filter(p =>
          Array.isArray(p.program_type) &&
          p.program_type.indexOf('preservation-candidate') !== -1);
        if (window.HNAState) window.HNAState._preservationFeats = pres;
      } catch (_) {}
      // Force a panel refresh now that data is here
      try { updateLihtcInfoPanel(); } catch (_) {}
    }).catch(() => { _affordablePropsSync = []; });
  }

  // Best-effort: turn a CHFA credit-type string into a program_type[]
  // array so we can reuse AffordableHousingLayer.categorize() for badge
  // color matching. Mirrors derivePrograms() in scripts/build-affordable-
  // housing-properties.js but client-side.
  function deriveProgramsFromCredit(credit) {
    const t = (credit || '').toUpperCase();
    const out = [];
    if (t.includes('MIHTC') && !t.includes('%'))        out.push('lihtc-mihtc');
    if (t.includes('9%') || t.includes('9 %'))          out.push('lihtc-9pct');
    if (t.includes('4%') || t.includes('4 %'))          out.push('lihtc-4pct');
    if (t.includes('TAX EXEMPT'))                       out.push('lihtc-4pct');
    if (t.includes('STATE'))                            out.push('lihtc-state-paired');
    if (t.includes('TOC'))                              out.push('lihtc-toc-paired');
    if (!out.length) out.push('lihtc-unknown');
    return Array.from(new Set(out));
  }

  /**
   * updateLihtcInfoPanel — refresh the affordable-housing info panel.
   *
   * F126 — lists EVERY affordable property in the current map viewport,
   * not just the CHFA LIHTC records. Pulls from properties.json (shared
   * cache via AffordableHousingLayer) so HUD MF, USDA RD, PBV-local
   * (e.g. Silt Senior Housing), and CHFA preservation records all
   * appear in the same list with color-coded category badges + per-
   * category hover tooltips explaining what each program is.
   *
   * Registered as a 'moveend' listener on the Leaflet map.
   */
  function updateLihtcInfoPanel() {
    const panelEl = S().els && S().els.lihtcInfoPanel;
    if (!panelEl || !S().map) return;

    const bounds = S().map.getBounds();
    const PL  = window.PropertyLookup;
    const AHL = window.AffordableHousingLayer;

    // Current geography context — used for headline jurisdiction name +
    // per-row in/near distance chip (place/cdp only).
    const _cur = (S().state && S().state.current) || {};
    const _curGeoType = _cur.geoType || null;
    const _rawJuris   = _cur.geoLabel || _cur.label || _cur.name || 'this jurisdiction';
    const jurisName   = String(_rawJuris).replace(/\s*\((?:town|city|CDP)\)\s*$/i, '').trim() || 'this jurisdiction';
    // Active centroid is cached on HNAState by renderLihtcMarketArea
    // (HNA controller) after it loads co-place-centroids.json.
    const _activeC = (window.HNAState && window.HNAState._lihtcActiveCentroid) || null;
    const _centroidOk = _activeC && _activeC.geoid === _cur.geoid && Number.isFinite(_activeC.lat) && Number.isFinite(_activeC.lng);
    const _showRowChip = (_curGeoType === 'place' || _curGeoType === 'cdp') && _centroidOk;
    function _milesBetween(lat1, lon1, lat2, lon2) {
      const R = 3958.8;
      const dLat = (lat2 - lat1) * Math.PI / 180;
      const dLon = (lon2 - lon1) * Math.PI / 180;
      const a = Math.sin(dLat / 2) ** 2
        + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
      return 2 * R * Math.asin(Math.sqrt(a));
    }
    // Per-row "in <Juris>" / "near X.Y mi" chip. Inside ~1 mi reads as
    // "in <Juris>" (var(--good)); 1–30 mi reads as "near X.Y mi"
    // (var(--muted)). Beyond 30 mi (only happens for cross-county
    // matches), or county-level geo: no chip. F174 — bumped from 15 mi
    // to 30 mi so the rural-Colorado pattern of "nearest LIHTC cluster
    // is 23 mi away" (Hayden → Steamboat) actually gets labeled.
    function _proximityChip(lat, lng) {
      if (!_showRowChip || !Number.isFinite(lat) || !Number.isFinite(lng)) return '';
      const d = _milesBetween(_activeC.lat, _activeC.lng, lat, lng);
      if (!Number.isFinite(d) || d > 30) return '';
      const baseStyle = 'display:inline-block;padding:1px 6px;border-radius:9999px;font-size:1rem;font-weight:600;margin-left:4px;';
      if (d < 1) {
        return '<span style="' + baseStyle + 'background:var(--good,#107c3f)20;color:var(--good,#107c3f);border:1px solid var(--good,#107c3f)40">in ' + escHtml(jurisName) + '</span>';
      }
      return '<span style="' + baseStyle + 'background:transparent;color:var(--muted)">near ' + d.toFixed(1) + ' mi</span>';
    }

    /* F174 — Scope policy: "in and around X" means the containing
       county + a 30-mi ring around the place centroid, NOT the current
       map viewport. The old `bounds.contains([lat, lng])` filter
       silently dropped properties whenever the user zoomed in close to
       the selected place — Hayden zoomed to z14 showed only Vista
       Verde II (in town), hiding the 4 Steamboat LIHTC properties
       23 mi away. For counties we keep using bounds (the county fills
       the map at default zoom anyway). */
    function _inScopeForPanel(lat, lng) {
      if (_curGeoType === 'place' || _curGeoType === 'cdp') {
        if (_centroidOk && Number.isFinite(lat) && Number.isFinite(lng)) {
          const d = _milesBetween(_activeC.lat, _activeC.lng, lat, lng);
          if (Number.isFinite(d) && d <= 30) return true;
        }
        // Bounds fallback if centroid hasn't loaded yet
        return bounds.contains([lat, lng]);
      }
      return bounds.contains([lat, lng]);
    }

    // ── CHFA LIHTC records (from CHFA ArcGIS, already loaded by HNA) ──
    // F174 — `allLihtcFeatures` for places/CDPs is the entire
    // CONTAINING COUNTY's LIHTC set (fetched via fetchLihtcProjects
    // (countyFips5) in the controller), so the county-resident
    // properties always pass. The 30-mi ring also lets us catch
    // adjacent-county LIHTC the user would naturally think of as
    // "around X" (Hayden → Steamboat, ~23 mi).
    const allLihtcFeatures = S().allLihtcFeatures || [];
    const chfaInView = allLihtcFeatures.filter(f => {
      const coords = f.geometry && f.geometry.coordinates;
      if (!coords) return false;
      const [lng, lat] = coords;
      return _inScopeForPanel(lat, lng);
    });

    // ── Non-LIHTC records from properties.json (HUD MF / USDA RD /
    //    PBV-local / CHFA preservation). F174 — previously this filter
    //    DROPPED every record with `program_type: ['lihtc-*']` on the
    //    assumption they'd appear via the CHFA ArcGIS list. That was
    //    silently hiding LIHTC properties that exist ONLY in
    //    properties.json (e.g., HUD-only records the CHFA feed lost).
    //    New behavior: keep lihtc-* records, but de-dupe against the
    //    CHFA list by project-name + city + within-200m of the same
    //    coordinates. Records that match are dropped; records that
    //    don't are surfaced as a complement.
    const otherProps = Array.isArray(_affordablePropsSync) ? _affordablePropsSync : [];
    function _looseProjectKey(name) {
      return String(name || '').toLowerCase()
        .replace(/\b(the|apts?|apartments?|residences?|homes?|housing|llc|lp|inc)\b/g, '')
        .replace(/[^a-z0-9]+/g, '')
        .trim();
    }
    const chfaSig = new Set();
    for (const f of chfaInView) {
      const p = f.properties || f;
      const key = _looseProjectKey(p.PROJECT || p.PROJ_NM);
      if (key) chfaSig.add(key);
    }
    function _coordMatchesChfa(lat, lng) {
      const TOL_M = 0.002;  // ~200m at CO latitudes
      for (const f of chfaInView) {
        const c = f.geometry && f.geometry.coordinates;
        if (!c) continue;
        if (Math.abs(c[1] - lat) < TOL_M && Math.abs(c[0] - lng) < TOL_M) return true;
      }
      return false;
    }
    const otherInView = otherProps.filter(p => {
      if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return false;
      if (!_inScopeForPanel(p.lat, p.lng)) return false;
      const isLihtcRecord = (p.program_type || []).some(t => typeof t === 'string' && t.startsWith('lihtc-'));
      if (!isLihtcRecord) return true;
      // For LIHTC records: drop only if they look like a duplicate of a
      // CHFA-list record (same project name OR same coordinates within
      // ~200m). Records the CHFA list doesn't have stay surfaced.
      // F174 — fixed field-name lookup. properties.json uses
      // `property_name`, the 2026 R1 bridge uses both `property_name`
      // AND `name`. Read both so neither gets silently double-counted.
      const key = _looseProjectKey(p.property_name || p.name || p.project || p.Project);
      const dupByName  = key && chfaSig.has(key);
      const dupByCoord = _coordMatchesChfa(p.lat, p.lng);
      return !(dupByName || dupByCoord);
    });

    if (chfaInView.length === 0 && otherInView.length === 0) {
      panelEl.innerHTML = '<p class="lihtc-empty">No affordable properties visible in current map area.</p>';
      return;
    }

    /* F174 — Build a preservation-candidate lookup keyed by normalized
       project name + coords so we can annotate CHFA rows that are ALSO
       preservation candidates. The CHFA ArcGIS feed doesn't carry the
       preservation flag (it lives only in CHFA's separate Preservation
       database, which lands in properties.json). For each CHFA row we
       check this map and append a small "Preservation" tag AFTER the
       primary LIHTC badge so users see "9% LIHTC + Preservation" as
       one row rather than missing the preservation status entirely. */
    const _presNameSet = new Set();
    const _presCoords = [];
    const _otherProps = Array.isArray(_affordablePropsSync) ? _affordablePropsSync : [];
    for (const op of _otherProps) {
      if (!(op.program_type || []).includes('preservation-candidate')) continue;
      const k = _looseProjectKey(op.property_name || op.name);
      if (k) _presNameSet.add(k);
      if (Number.isFinite(op.lat) && Number.isFinite(op.lng)) {
        _presCoords.push([op.lat, op.lng]);
      }
    }
    function _isPreservation(name, lat, lng) {
      const k = _looseProjectKey(name);
      if (k && _presNameSet.has(k)) return true;
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        const TOL = 0.0008;  // ~80m
        for (const [plat, plng] of _presCoords) {
          if (Math.abs(plat - lat) < TOL && Math.abs(plng - lng) < TOL) return true;
        }
      }
      return false;
    }
    /* F190 — Data-quality provenance badge. Reads _lihtc_source
       stamped by scripts/stamp_lihtc_provenance.mjs (F189) and renders
       a tiny inline tag so users see where the LIHTC classification
       came from. Same visual treatment as preservationTag but with
       distinct copy + tooltip. */
    function provenanceTag(src) {
      if (!src) return '';
      const labels = {
        'chfa-live':                  { l: 'CHFA live',     t: 'Confirmed in CHFA HousingTaxCreditProperties_view (live ArcGIS feed). Strong evidence.' },
        'hud-validated':              { l: 'HUD validated', t: 'Confirmed in HUD\'s federal LIHTC registry. F185 cross-validation.' },
        'chfa-preservation-plus-hud': { l: 'CHFA + HUD',    t: 'In both CHFA preservation tracking AND HUD LIHTC registry. Highest confidence.' },
        'r1-bridge':                  { l: '2026 R1 bridge', t: 'CHFA 2026 Round One announced 2026-05-21 — bridge file (manual PDF parse); not yet in the live CHFA ArcGIS feed.' },
        'manual-confirmed':           { l: 'Manual',         t: 'Added with explicit user / sponsor confirmation. Year + credit details pending CHFA published record.' },
      };
      const meta = labels[src] || { l: src, t: '' };
      const tipAttr = String(meta.t || '').replace(/"/g, '&quot;');
      return '<span title="' + tipAttr + '"' +
             ' aria-label="LIHTC provenance: ' + meta.l + '"' +
             ' style="display:inline-flex;align-items:center;gap:3px;' +
             'font-size:9px;padding:0 5px;border-radius:9px;cursor:help;' +
             'background:#10b98118;color:var(--text-strong);' +
             'border:1px solid #10b98140;font-weight:600;white-space:nowrap;letter-spacing:.01em;text-transform:uppercase">' +
               '<span style="width:4px;height:4px;border-radius:50%;background:#10b981" aria-hidden="true"></span>' +
               'via ' + meta.l +
             '</span>';
    }

    function preservationTag() {
      // Subtle slate-toned tag — small, secondary to the primary LIHTC badge.
      return '<span title="Also flagged as preservation candidate — LIHTC compliance period approaching or expiring."' +
             ' aria-label="Also preservation candidate"' +
             ' style="display:inline-flex;align-items:center;gap:3px;' +
             'font-size:9.5px;padding:0 6px;border-radius:9px;cursor:help;' +
             'background:#64748b18;color:var(--text-strong);' +
             'border:1px solid #64748b40;font-weight:500;white-space:nowrap;letter-spacing:.02em">' +
               '<span style="width:5px;height:5px;border-radius:50%;background:#64748b" aria-hidden="true"></span>' +
               'preservation' +
             '</span>';
    }

    // Build a color-coded category badge with a hover tooltip that
    // explains the program (reuses the legend descriptions). The native
    // title= + aria-label keep it accessible to screen readers and
    // assistive tech.
    function categoryBadge(cat) {
      if (!cat) return '';
      const desc  = escHtml(cat.desc || '');
      const descAttr = (cat.desc || '').replace(/"/g, '&quot;');
      const label = escHtml(cat.label);
      // Keep `title=` as the accessibility + no-JS fallback. The custom
      // .hna-cat-tt child renders the rich wrapped tooltip via the shared
      // floating-tooltip CSS+JS in property-lookup-links.js so it escapes
      // the overflow:auto info panel and wraps text properly.
      // F131 — was `color: cat.color` which painted the badge text with the
      // light-mode category hex (#64748b, #dc2626, etc.). On dark navy bg
      // those score ~3:1 contrast — runtime scanner found 622 instances of
      // this single pattern across the HNA dashboard. Now the badge uses
      // `var(--text-strong)` for the text (theme-aware, high contrast in
      // both modes) and reserves `cat.color` for the colored dot swatch +
      // the tinted background — both of which remain visually category-coded.
      return '<span class="hna-cat-badge" tabindex="0" title="' + descAttr + '"' +
             ' aria-label="' + label + ': ' + descAttr + '"' +
             ' style="position:relative;display:inline-flex;align-items:center;gap:4px;' +
             'font-size:10.5px;padding:1px 7px;border-radius:10px;cursor:help;' +
             'background:' + cat.color + '20;color:var(--text-strong);' +
             'border:1px solid ' + cat.color + '60;font-weight:600;white-space:nowrap">' +
               '<span style="width:6px;height:6px;border-radius:50%;background:' + cat.color + '" aria-hidden="true"></span>' +
               label +
               '<span class="hna-cat-tt" role="tooltip">' +
                 '<strong style="display:block;margin-bottom:.2rem">' + label + '</strong>' + desc +
               '</span>' +
             '</span>';
    }

    // ── CHFA LIHTC rows (from ArcGIS feature.properties) ──
    // Per-row sort metadata: in-jurisdiction status + year. Used after
    // both row sets are built to sort by (in-juris first, then newest).
    function _rowMeta(lat, lng, yr) {
      const yrNum = parseInt(yr, 10);
      const year  = Number.isFinite(yrNum) ? yrNum : 0;
      let inJuris = false;
      if (_showRowChip && Number.isFinite(lat) && Number.isFinite(lng)) {
        const d = _milesBetween(_activeC.lat, _activeC.lng, lat, lng);
        inJuris = Number.isFinite(d) && d < 1;
      }
      return { inJuris: inJuris, year: year };
    }
    const chfaRows = chfaInView.map(f => {
      const p = f.properties || {};
      const name  = escHtml(p.PROJECT || p.project || 'Unnamed Project');
      const units = escHtml(p.LI_UNITS || p.li_units || p.LOW_INCOME_UNITS || '—');
      // CHFA award year. The feed's YR_PIS is this same value under another
      // name — CHFA publishes no year the property opened.
      const yrRaw = p.AwardYear || p.YR_ALLOC || null;
      const yr    = yrRaw ? 'awarded ' + escHtml(yrRaw) : 'award year —';
      const credit = p.CREDIT || p.TypeOfCredits || p.type_of_credits || '';
      const creditHtml = (PL && credit)
        ? '<span style="opacity:.7;font-size:1rem;margin-left:.4rem">· ' + PL.creditTypeTagHtml(credit) + '</span>'
        : '';
      const cat = AHL && AHL.categorize
        ? AHL.categorize({ program_type: deriveProgramsFromCredit(credit) })
        : null;
      const badge = categoryBadge(cat);
      const lookupBar = PL ? PL.htmlFor(p, { compact: true, hideLabel: true }) : '';
      // CHFA features carry [lng, lat] in geometry.coordinates
      const coords = f.geometry && f.geometry.coordinates;
      const chip = (coords && coords.length >= 2) ? _proximityChip(coords[1], coords[0]) : '';
      // F174 — Look up this CHFA project in the preservation-candidates
      // dataset (properties.json subset). If matched, append a secondary
      // "preservation" tag AFTER the primary LIHTC badge so the user
      // sees both classifications without having to toggle a second
      // layer. LIHTC stays the headline; preservation reads as context.
      const preserveTag = (coords && coords.length >= 2)
        ? (_isPreservation(p.PROJECT || p.PROJ_NM, coords[1], coords[0]) ? preservationTag() : '')
        : (_isPreservation(p.PROJECT || p.PROJ_NM) ? preservationTag() : '');
      // F190 — provenance tag. For CHFA-list rows we infer from _source
      // (live feed = chfa-live; chfa-2026-r1-bridge = r1-bridge;
      // manual_addition = manual-confirmed). Otherwise the record is
      // from the canonical CHFA feed → 'chfa-live'.
      let provSrc = 'chfa-live';
      if (p._source === 'chfa-2026-r1-bridge') provSrc = 'r1-bridge';
      else if (/manual/i.test(p._source || '')) provSrc = 'manual-confirmed';
      const provTag = provenanceTag(provSrc);
      /* F166 — Sponsor / developer line. Same rule as the marker popup:
         show when present (2026 R1 bridge), mark "not recorded" with a
         neutral tone for older records so absence is visible as a data-
         coverage gap, not a silent omission. */
      const sponsorRaw = p.sponsor || p.Sponsor || p.ProjectSponsor || p.SponsorName
                         || p.owner || p.Owner || p.OwnerName || null;
      const sponsorLine = sponsorRaw
        ? '<div style="font-size:11px;margin-top:1px"><span style="opacity:.65">Built by</span> <strong style="opacity:.85">' + escHtml(sponsorRaw) + '</strong></div>'
        : '<div style="font-size:11px;margin-top:1px;opacity:.55;font-style:italic">Sponsor not recorded</div>';
      const _html = '<li class="lihtc-item" style="margin-bottom:.55rem">' +
               '<div style="display:flex;flex-wrap:wrap;align-items:baseline;gap:6px">' +
                 badge +
                 preserveTag +
                 provTag +
                 '<strong>' + name + '</strong>' +
                 chip +
                 '<span style="opacity:.75">· ' + units + ' LI units · ' + yr + '</span>' +
                 creditHtml +
               '</div>' +
               sponsorLine +
               lookupBar +
             '</li>';
      const _coords2 = f.geometry && f.geometry.coordinates;
      const _meta = (_coords2 && _coords2.length >= 2)
        ? _rowMeta(_coords2[1], _coords2[0], yrRaw)
        : { inJuris: false, year: parseInt(yrRaw, 10) || 0 };
      return { html: _html, meta: _meta };
    });

    // ── Non-LIHTC rows (HUD MF / USDA RD / PBV-local / Preservation) ──
    const otherRows = otherInView.map(p => {
      const cat = AHL && AHL.categorize ? AHL.categorize(p) : null;
      const name = escHtml(p.property_name || 'Unnamed property');
      const units = p.total_units || p.assisted_units || 0;
      // Per-program key fact: PBV sunset, USDA expiration urgency,
      // HUD subsidy type, city fallback.
      let factParts = [];
      if (units) factParts.push(units + ' units');
      // F192 — year of record so users see when the property entered
      // service / received its allocation. Prefer award_year (newer
      // signal) over latest_year over year_placed_in_service.
      const yrOnRecord = p.award_year || p.latest_year || p.year_placed_in_service;
      if (yrOnRecord) factParts.push('yr ' + yrOnRecord);
      if (p.pbv_contract_sunset) {
        factParts.push('PBV sunsets ' + escHtml(p.pbv_contract_sunset));
      } else if (Number.isFinite(p.years_to_expiration)) {
        factParts.push(p.years_to_expiration < 0
          ? '⚠ restriction expired ' + (-p.years_to_expiration) + 'y ago'
          : (p.years_to_expiration <= 5
            ? '⚠ expires in ' + p.years_to_expiration + 'y'
            : p.years_to_expiration + 'y to expiration'));
      } else if (p.subsidy_type && p.subsidy_type !== 'unknown') {
        factParts.push(escHtml(p.subsidy_type));
      } else if (p.city) {
        factParts.push(escHtml(p.city));
      }
      const fact = factParts.join(' · ');
      const badge = categoryBadge(cat);
      const lookupBar = PL ? PL.htmlFor(p, { compact: true, hideLabel: true }) : '';
      // Non-LIHTC rows carry lat/lng directly on the property record.
      const chip = _proximityChip(p.lat, p.lng);
      // F174 — When a property is BOTH a LIHTC category and a
      // preservation candidate, categorize() returns the LIHTC entry
      // (LIHTC categories sit above preservation in CATEGORIES order),
      // hiding the preservation status. Re-surface it as a secondary
      // "preservation" tag after the primary badge — but ONLY for
      // LIHTC-primary rows (preservation-primary rows already carry the
      // grey preservation badge as their main category).
      const pt = p.program_type || [];
      const isLihtcPrimary = cat && cat.key && cat.key !== 'preservation' &&
        pt.some(t => typeof t === 'string' && t.startsWith('lihtc-'));
      const showPresTag = isLihtcPrimary && pt.includes('preservation-candidate');
      // F190 — show provenance tag for LIHTC-primary rows (record carries
      // _lihtc_source from scripts/stamp_lihtc_provenance.mjs).
      const otherProvTag = (isLihtcPrimary && p._lihtc_source) ? provenanceTag(p._lihtc_source) : '';
      const _html = '<li class="lihtc-item" style="margin-bottom:.55rem">' +
               '<div style="display:flex;flex-wrap:wrap;align-items:baseline;gap:6px">' +
                 badge +
                 (showPresTag ? preservationTag() : '') +
                 otherProvTag +
                 '<strong>' + name + '</strong>' +
                 chip +
                 (fact ? '<span style="opacity:.75">· ' + fact + '</span>' : '') +
               '</div>' +
               (p.pha_administered_by
                 ? '<div style="font-size:11px;opacity:.7;margin-top:1px">Administered by ' + escHtml(p.pha_administered_by) + '</div>'
                 : '') +
               lookupBar +
             '</li>';
      const _meta = _rowMeta(p.lat, p.lng, yrOnRecord);
      return { html: _html, meta: _meta };
    });

    // Merge + sort: rows IN the jurisdiction (within 1 mi of place centroid)
    // come first; within each group, newest year first. This makes the
    // "in <jurisdiction>" properties scan-readable at the top of the list,
    // followed by the "near X.Y mi" regional context in recency order.
    const _allRows = chfaRows.concat(otherRows);
    _allRows.sort(function (a, b) {
      const am = a.meta || { inJuris: false, year: 0 };
      const bm = b.meta || { inJuris: false, year: 0 };
      if (am.inJuris !== bm.inJuris) return am.inJuris ? -1 : 1;
      return (bm.year || 0) - (am.year || 0);
    });
    // With no place chosen the scope is the whole state, so every one of
    // ~926 properties became a row: about 44,000 DOM nodes, which froze a
    // phone for ~18 s on load and again on every map move. Draw the first
    // rows and let the reader ask for the rest.
    const LIHTC_PANEL_FIRST_ROWS = 25;
    const _sortedHtml = _allRows.slice(0, LIHTC_PANEL_FIRST_ROWS).map(function (r) { return r.html; }).join('');
    const _restRows = _allRows.slice(LIHTC_PANEL_FIRST_ROWS);
    const totalInView = chfaRows.length + otherRows.length;
    // F134 — methodology footer: explicit source provenance + confidence
    // so an underwriter doesn't have to dig through docs to verify
    // where the property list came from.
    const mfHtml = (window.MethodFooter ? window.MethodFooter.html({
      sources: [
        { label: 'CHFA HousingTaxCreditProperties (live ArcGIS)', url: 'https://co.chfainfo.com/find-a-tax-credit-property' },
        { label: 'CHFA Preservation (live ArcGIS)',               url: 'https://co.chfainfo.com/' },
        { label: 'HUD MULTIFAMILY_PROPERTIES_ASSISTED',           url: 'https://hudgis-hud.opendata.arcgis.com/datasets/HUD::multifamily-properties-assisted/' },
        { label: 'USDA Rural Housing Assets',                     url: 'https://www.rd.usda.gov/programs-services/multifamily-housing-programs/' },
        { label: 'Local PHA roster (curated)',                    url: 'data/affordable-housing/local-pha-roster/README.md' }
      ],
      vintage:    'live CHFA + HUD; curated local-PHA roster vintage 2026-06',
      method:     'Union of 5 feeds, deduped by name + coordinates. Records grouped by color-coded program category. Scope: 30 mi of place/CDP centroid, or current map view for counties. LIHTC + preservation combo rows show "9% LIHTC + preservation" with the LIHTC badge primary.',
      confidence: 'high'
    }) : '');
    // Two-line headline scoped to the planning/stewardship use case.
    // Bold scope statement + subline counts the visible properties and
    // names the union of programs. Tooltip on the headline distinguishes
    // this panel from the LIHTC-only comparables strip below.
    // F174 — Honest scope copy: for place/CDP, "30 mi of <jurisdiction>".
    // For counties, "in the map view" (which is the county at default
    // zoom). Old copy said "visible on the map" for both, which was
    // technically true but understated the actual scope after the F174
    // centroid-radius fix.
    const _scopeLabel = (_curGeoType === 'place' || _curGeoType === 'cdp')
      ? 'within 30 mi of ' + escHtml(jurisName)
      : 'in the map view';
    const _infoTooltip = 'For planning and stewardship. Includes every affordable property within 30 mi of the jurisdiction centroid (place/CDP) or the map view (county), across LIHTC, HUD MF, USDA RD, preservation candidates, and local PHA programs.';
    const _tooltipAttr = _infoTooltip.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const headline =
      `<p class="lihtc-source" style="margin:0 0 .35rem 0">` +
        `<strong title="${_tooltipAttr}" style="cursor:help">Affordable housing in and around ${escHtml(jurisName)}</strong>` +
        `<span style="display:block;font-size:1rem;color:var(--muted);font-weight:400;margin-top:1px">` +
          `${totalInView} propert${totalInView === 1 ? 'y' : 'ies'} ${_scopeLabel}, all subsidy programs, hover badge for definition` +
        `</span>` +
      `</p>`;
    // More rows arrive a page at a time, and the total is capped: a single
    // "show all" put every row back at once (~51,000 DOM nodes statewide),
    // and 50 at a time would rebuild the same list after enough presses. Past
    // the cap the reader narrows the map instead.
    const LIHTC_PANEL_MORE_ROWS = 50;
    const LIHTC_PANEL_MAX_ROWS = 200;
    const _moreRows = _restRows.slice(0, Math.max(0, LIHTC_PANEL_MAX_ROWS - LIHTC_PANEL_FIRST_ROWS));
    const _capNoteHtml = _allRows.length > LIHTC_PANEL_MAX_ROWS
      ? `<p class="lihtc-cap-note" role="status" tabindex="-1" style="margin:.25rem 0 .75rem;color:var(--muted)">` +
          `The list stops at ${LIHTC_PANEL_MAX_ROWS} of ${totalInView}. Zoom the map in or choose a place to see the others.</p>`
      : '';
    const _moreLabel = function (shownNow) {
      const next = Math.min(LIHTC_PANEL_MORE_ROWS, _moreRows.length - (shownNow - LIHTC_PANEL_FIRST_ROWS));
      return `Show ${next} more (${shownNow} of ${totalInView} shown)`;
    };
    const _firstShown = Math.min(LIHTC_PANEL_FIRST_ROWS, _allRows.length);
    const _showMoreHtml = _moreRows.length
      ? `<p style="margin:.25rem 0 .75rem"><button type="button" class="btn lihtc-show-more">` +
          `${_moreLabel(_firstShown)}</button></p>`
      : _capNoteHtml;
    panelEl.innerHTML =
      headline +
      `<ul class="lihtc-list" style="list-style:none;padding-left:0">${_sortedHtml}</ul>` +
      _showMoreHtml +
      mfHtml;
    const showMoreBtn = panelEl.querySelector('.lihtc-show-more');
    if (showMoreBtn) {
      let added = 0;
      showMoreBtn.addEventListener('click', function () {
        const list = panelEl.querySelector('.lihtc-list');
        const batch = _moreRows.slice(added, added + LIHTC_PANEL_MORE_ROWS);
        if (list) list.insertAdjacentHTML('beforeend', batch.map(function (r) { return r.html; }).join(''));
        added += batch.length;
        if (added < _moreRows.length) {
          showMoreBtn.textContent = _moreLabel(_firstShown + added);
        } else {
          // The pressed button goes away, so focus moves to the note that
          // replaces it; otherwise a keyboard or screen-reader user is left
          // nowhere and never hears that the list stopped.
          const holder = showMoreBtn.parentNode;
          if (holder) {
            holder.outerHTML = _capNoteHtml ||
              `<p class="lihtc-cap-note" role="status" tabindex="-1" style="margin:.25rem 0 .75rem;color:var(--muted)">` +
              `All ${totalInView} shown.</p>`;
            const note = panelEl.querySelector('.lihtc-cap-note');
            if (note) note.focus();
          }
        }
      });
    }
  }

  /**
   * _markOverlayToggle — say next to a layer toggle that its overlay did not
   * load, or clear that note once it has. Mirrors markOverlayUnavailable in
   * js/co-lihtc-map.js: an empty layer with no explanation reads as "no QCTs
   * here", when the truth is that nobody knows.
   * @param {HTMLInputElement|null} toggle
   * @param {string}                label   - e.g. 'QCT boundaries'
   * @param {string|null}           reason  - null clears the note
   */
  function _markOverlayToggle(toggle, label, reason) {
    const host = toggle && toggle.closest ? toggle.closest('label') : null;
    if (!host) return;
    let note = host.querySelector('.overlay-unavailable');
    if (!reason) {
      if (note) note.remove();
      host.removeAttribute('title');
      return;
    }
    if (!note) {
      note = document.createElement('span');
      note.className = 'overlay-unavailable';
      note.setAttribute('role', 'status');
      note.style.cssText = 'margin-left:.35rem;font-size:.8125rem;font-weight:600;';
      host.appendChild(note);
    }
    note.textContent = '(unavailable \u2014 not drawn)';
    host.title = label + ' failed to load (' + reason + '). Nothing is drawn rather than ' +
      'approximate shapes; absence on the map does not mean a site is outside.';
  }

  /**
   * renderQctLayer — render Qualified Census Tract polygons as a GeoJSON layer.
   * @param {GeoJSON.FeatureCollection} data - with `unavailableReason` set (or
   *   null) when the tracts could not be loaded; membership is then unknown.
   */
  function renderQctLayer(data, placeCtx) {
    if (S().qctLayer) { S().qctLayer.remove(); S().qctLayer = null; }

    const unavailableReason = !data ? 'no QCT data returned' : (data.unavailableReason || null);
    const features = (!unavailableReason && Array.isArray(data.features)) ? data.features : [];
    const countEl  = S().els && S().els.statQctCount;
    // Unknown is not zero: a count of 0 would tell a developer the county has
    // no basis-boost tracts.
    const subEl = countEl && countEl.parentElement && countEl.parentElement.querySelector('.s');
    const isPlace = placeCtx && (placeCtx.type === 'place' || placeCtx.type === 'cdp');
    if (countEl && unavailableReason) {
      countEl.textContent = 'Unavailable';
      if (subEl) subEl.textContent = 'HUD annual list';
    } else if (countEl && isPlace && placeCtx.tracts) {
      // A town's count is the QCTs among its own tracts; the county total
      // goes in the note so the two are never confused.
      const own = (placeCtx.allFeatures || features).filter(f => placeCtx.tracts.has(String((f.properties || {}).GEOID || ''))).length;
      const placeLabel = String(placeCtx.name || 'this place').replace(/\s*\((?:town|city|CDP)\)\s*$/i, '').trim();
      countEl.textContent = own;
      if (subEl) subEl.textContent = 'in ' + placeLabel + ' · ' + features.length + ' county-wide';
    } else if (countEl) {
      countEl.textContent = features.length;
      if (subEl) subEl.textContent = isPlace ? 'county-wide (tract match unavailable)' : 'HUD annual list';
    }
    _markOverlayToggle(S().els && S().els.layerQct, 'QCT boundaries', unavailableReason);
    if (unavailableReason) {
      console.warn('[HNA] QCT boundaries unavailable:', unavailableReason);
      return;
    }
    if (!window.L || !S().map) return;

    S().qctLayer = L.geoJSON({ type: 'FeatureCollection', features }, {
      style: { color: '#2563eb', weight: 1.5, fillOpacity: 0.12, fillColor: '#2563eb' },
    });

    if (S().els && S().els.layerQct && S().els.layerQct.checked) {
      S().qctLayer.addTo(S().map);
    }
  }

  /**
   * renderDdaLayer — render Difficult Development Area indicator for the county.
   * @param {string}      countyFips5 - 5-digit FIPS
   * @param {object|null} data        - DDA features for the county (empty =
   *   not a DDA county). Null, or `unavailableReason` set, means the DDA data
   *   did not load: status is unknown and is never reported as "Non-DDA".
   */
  function renderDdaLayer(countyFips5, data, placeCtx) {
    if (S().ddaLayer) { S().ddaLayer.remove(); S().ddaLayer = null; }

    const statusEl = S().els && S().els.statDdaStatus;
    const noteEl   = S().els && S().els.statDdaNote;

    const unavailableReason = !data ? 'no DDA data returned' : (data.unavailableReason || null);
    _markOverlayToggle(S().els && S().els.layerDda, 'DDA boundaries', unavailableReason);
    if (unavailableReason) {
      console.warn('[HNA] DDA boundaries unavailable:', unavailableReason);
      if (statusEl) statusEl.textContent = 'Unavailable';
      if (noteEl) {
        noteEl.textContent = 'HUD DDA data did not load, so DDA status is unknown here \u2014 '
          + 'not a finding that it is outside a DDA. Check HUD\u2019s DDA map for the 30% basis boost.';
      }
      return;
    }
    if (!window.L || !S().map) return;

    const isDda = data && Array.isArray(data.features) && data.features.length > 0;
    const props = isDda ? (data.features[0].properties || {}) : {};
    // HUD designates DDAs two ways: NON-METRO (whole county) and METRO Small
    // Area DDAs (by ZIP/ZCTA). A non-metro county DDA covers every place in
    // the county; a metro SDDA is ZIP-specific. Word the note accordingly so a
    // place isn't told "this county qualifies" without explaining why it applies.
    const typeRaw  = String(props.DDA_TYPE || props.DDATYPE || props.DDA_CODE || '').toUpperCase();
    const nonMetro = /\bNM\b|NON.?METRO|NCNTY/.test(typeRaw);
    let countyLabel = props.NAME || props.DDA_NAME || '';
    if (countyLabel && !/county$/i.test(countyLabel)) countyLabel += ' County';
    if (!countyLabel) countyLabel = 'This county';
    const isPlace    = placeCtx && (placeCtx.type === 'place' || placeCtx.type === 'cdp') && placeCtx.name;
    const placeLabel = isPlace ? String(placeCtx.name).replace(/\s*\((?:town|city|CDP)\)\s*$/i, '').trim() : null;

    if (statusEl) statusEl.textContent = isDda ? 'DDA' : 'Non-DDA';
    if (noteEl) {
      if (isDda && nonMetro) {
        noteEl.textContent = countyLabel + ' is a HUD Non-Metropolitan DDA — designated county-wide, so '
          + (placeLabel || 'every community in it') + ' qualifies for the 30% basis boost.';
      } else if (isDda) {
        noteEl.textContent = (placeLabel ? placeLabel + ' is in ' : 'Part of ' + countyLabel + ' is in ')
          + 'a HUD Small Area DDA (designated by ZIP code) — confirm the project ZIP on HUD’s DDA map; eligible ZIPs get the 30% basis boost.';
      } else {
        noteEl.textContent = (placeLabel || countyLabel) + ' is not in a HUD Difficult Development Area.';
      }
    }

    if (isDda) {
      S().ddaLayer = L.geoJSON(data, {
        style: { color: '#d97706', weight: 1.5, fillOpacity: 0.10, fillColor: '#d97706' },
      });
      if (S().els && S().els.layerDda && S().els.layerDda.checked) {
        S().ddaLayer.addTo(S().map);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Methodology section
  // ---------------------------------------------------------------------------

  /**
   * renderMethodology — populate the methodology accordion/section with
   * data-source citations, cache status, and overlay definitions.
   *
   * @param {object} opts
   * @param {string} opts.geoType
   * @param {string} opts.geoid
   * @param {string} opts.geoLabel
   * @param {string} opts.usedCountyForContext
   * @param {object} opts.cacheFlags        - { summary, lehd, dola, projections, derived }
   * @param {object|null} opts.derivedEntry
   * @param {string[]|null} opts.derivedYears
   */
  function renderMethodology(opts) {
    const els = S().els;
    if (!els || !els.methodology) return;

    const { geoType, geoid, geoLabel, usedCountyForContext, cacheFlags, derivedEntry, derivedYears } = opts || {};

    // M13 — the list of cached modules is internal detail, not shown to readers.
    void cacheFlags;

    const U = window.HNAUtils;

    // Source URL helpers (validate scheme before embedding in href)
    const lihtcDbUrl  = escHtml(safeUrl(U.SOURCES.lihtcDb));
    const hudQctUrl   = escHtml(safeUrl(U.SOURCES.hudQct));
    const hudDdaUrl   = escHtml(safeUrl(U.SOURCES.hudDda));

    els.methodology.innerHTML = `
      <section class="method-section">
        <h4>Data Sources &amp; Methodology</h4>
      </section>

      <section class="method-section">
        <h4>Core Data Sources</h4>
        <ul class="method-list">
          <li><strong>ACS</strong> — American Community Survey (U.S. Census Bureau): demographic, income, and housing profile tables (DP03, DP04, DP05).</li>
          <li><strong>TIGERweb</strong> — Census TIGER/Line geography boundaries via REST API.</li>
          <li><strong>LEHD</strong> — Longitudinal Employer-Household Dynamics (LODES) commute flow data.</li>
          <li><strong>DOLA/SDO</strong> — Colorado Department of Local Affairs / State Demography Office age-sex pyramids and population projections.</li>
        </ul>
      </section>

      <section class="method-section">
        <h4>Overlay Data Sources</h4>
        <ul class="method-list">
          <li>
            <strong>Low-Income Housing Tax Credit (LIHTC)</strong> —
            Primary: CHFA ArcGIS FeatureServer (Colorado-specific);
            fallback: HUD LIHTC database at
            <a href="${lihtcDbUrl}" target="_blank" rel="noopener noreferrer">HUD LIHTC Database</a>.
          </li>
          <li>
            <strong>Qualified Census Tracts (QCT)</strong> —
            HUD Qualified Census Tracts designation.
            <a href="${hudQctUrl}" target="_blank" rel="noopener noreferrer">HUD Qualified Census Tracts</a>.
          </li>
          <li>
            <strong>Difficult Development Areas (DDA)</strong> —
            HUD Difficult Development Areas designation for basis boost eligibility.
            <a href="${hudDdaUrl}" target="_blank" rel="noopener noreferrer">HUD Difficult Development Areas</a>.
          </li>
        </ul>
      </section>

      <section class="method-section">
        <h4>Projection Methodology</h4>
        <p>
          County-level projections use DOLA/SDO cohort-component model outputs.
          Covered place and CDP projections are scaled from county outputs by
          ACS household share (Census BPS permit share is shown, not used); uncovered
          places fall back to containing-county scaling.
          Headship rates are sourced from ACS PUMS microdata.
          Vacancy targets reflect planning-standard minimums for healthy market function.
        </p>
        ${derivedEntry ? `<p>Derived data vintage: ${escHtml(Array.isArray(derivedYears) ? derivedYears.join(', ') : 'see data files')}.</p>` : ''}
      </section>

      <section class="method-section">
        <h4>Geography Notes</h4>
        <p>
          Selected geography: <strong>${escHtml(geoLabel || geoid || '—')}</strong> (${escHtml(geoType || '—')}).
          ${usedCountyForContext ? `County context: ${escHtml(usedCountyForContext)}.` : ''}
        </p>
      </section>
    `;
  }

  // ---------------------------------------------------------------------------
  // Local resources
  // ---------------------------------------------------------------------------

  /**
   * renderLocalResources — render housing plans and key contacts panel
   * for the selected geography.
   * @param {string} geoType - 'county'|'place'|'cdp'|'state'
   * @param {string} geoid
   */
  function renderLocalResources(geoType, geoid) {
    const container = S().els && S().els.localResources;
    if (!container) return;

    // Load from pre-fetched cache stored in HNAState, or bail gracefully
    const lrData = S().state && S().state.localResources;
    if (!lrData) {
      // Try to fetch and render asynchronously
      const lrPath = (window.HNAUtils && window.HNAUtils.PATHS && window.HNAUtils.PATHS.localResources)
        ? window.HNAUtils.PATHS.localResources
        : 'data/hna/local-resources.json';
      fetch(lrPath)
        .then(res => res.ok ? res.json() : null)
        .then(data => {
          if (data) {
            if (S().state) S().state.localResources = data;
            _renderLocalResourcesData(container, geoType, geoid, data);
          }
        })
        .catch(() => { /* local resources are optional */ });
      return;
    }
    _renderLocalResourcesData(container, geoType, geoid, lrData);
  }

  function _renderLocalResourcesData(container, geoType, geoid, lrData) {
    const key = `${geoType}:${geoid}`;
    let r = lrData[key] || lrData[geoid] || null;

    // Places/CDPs without their own entry fall back to the containing county's
    // resources (mirrors the Opportunity Finder) rather than showing "none".
    let fromCounty = false;
    const county = (geoType === 'place' || geoType === 'cdp')
      ? (() => {
          const cc = S().state && S().state.current && S().state.current.contextCounty;
          return cc ? (lrData['county:' + cc] || lrData[cc] || null) : null;
        })()
      : null;

    if (!r && county) { r = county; fromCounty = true; }

    // A partial entry used to suppress the county entirely, so a place could show
    // LESS than if it had no entry at all. Clifton (cdp:0815165) carries a real
    // CDP-specific Prop 123 disclosure ("Mesa County context") but no housing
    // contact, and so hid Mesa County's housing lead and the Grand Junction and
    // Fruita Housing Authorities.
    //
    // Inherit only the fields the entry does not have. Place-specific values
    // always win, so a jurisdiction-level Prop 123 status is never overwritten by
    // its county's. This is not a union: an entry that has its own
    // housingAuthority keeps exactly that list. See issue #1540.
    const inheritedFields = [];
    if (r && county && r !== county) {
      const has = (o, f) => {
        const v = o && o[f];
        return Array.isArray(v) ? v.length > 0 : (v !== undefined && v !== null);
      };

      // `housingLead` and `housingAuthority` together answer "who do I contact
      // about housing here". Inherit them only when the entry answers neither —
      // a county's lead is often one member city's program page (Mesa County's
      // is Grand Junction's), so attaching it to a different municipality that
      // already names its own authority would mislabel rather than help.
      const answersContact = has(r, 'housingLead') || has(r, 'housingAuthority');
      const INHERITABLE = answersContact
        ? ['contacts', 'housingPlans', 'advocacy']
        : ['housingLead', 'housingAuthority', 'contacts', 'housingPlans', 'advocacy'];

      const merged = Object.assign({}, r);
      INHERITABLE.forEach((f) => {
        if (!has(merged, f) && has(county, f)) { merged[f] = county[f]; inheritedFields.push(f); }
      });
      if (inheritedFields.length) r = merged;
    }

    if (!r) {
      container.innerHTML = '<p class="lr-empty">No local resources on file for this geography.</p>';
      return;
    }

    let html = '';
    if (fromCounty) {
      html += '<p class="lr-fallback" style="margin:0 0 8px;padding:.5rem .7rem;border:1px solid var(--border);border-radius:6px;background:var(--bg2);font-size:1rem;color:var(--muted)">Showing <strong>county-level</strong> resources — no entry specific to this municipality yet.</p>';
    } else if (inheritedFields.length) {
      html += '<p class="lr-fallback" style="margin:0 0 8px;padding:.5rem .7rem;border:1px solid var(--border);border-radius:6px;background:var(--bg2);font-size:1rem;color:var(--muted)">Some items below are <strong>county-level</strong> — this jurisdiction has no entry of its own for: ' + escHtml(inheritedFields.join(', ')) + '.</p>';
    }

    // Curated jurisdictional housing-history briefs live on the internal
    // internal review page. They are
    // NOT surfaced on the public HNA Local Resources panel.

    // Housing lead (the department/authority that owns housing for this geography)
    if (r.housingLead && r.housingLead.name) {
      const lu = r.housingLead.url && safeUrl(r.housingLead.url) !== '#' ? r.housingLead.url : null;
      const nm = lu ? `<a href="${escHtml(lu)}" target="_blank" rel="noopener noreferrer">${escHtml(r.housingLead.name)}</a>` : escHtml(r.housingLead.name);
      html += `<section class="lr-section"><h4>Housing lead</h4><p class="lr-item">${nm}</p></section>`;
    }

    // Housing plans section (assessments, needs assessments, comprehensive plans)
    if (r.housingPlans && Array.isArray(r.housingPlans) && r.housingPlans.length > 0) {
      html += '<section class="lr-section"><h4>Housing plans &amp; assessments</h4><ul class="lr-list">';
      for (const plan of r.housingPlans) {
        const validUrl = plan.url && safeUrl(plan.url) !== '#' ? plan.url : null;
        const href = validUrl ? ` href="${escHtml(validUrl)}" target="_blank" rel="noopener noreferrer"` : '';
        const tag  = validUrl ? 'a' : 'span';
        html += `<li class="lr-item">
          <${tag}${href} class="lr-plan-name">${escHtml(plan.name)}</${tag}>
          ${plan.type ? `<span class="lr-plan-type">${escHtml(plan.type)}</span>` : ''}
          ${plan.year ? `<span class="lr-plan-year">(${escHtml(plan.year)})</span>` : ''}
        </li>`;
      }
      html += '</ul></section>';
    }

    // Advocacy / nonprofits section
    if (r.advocacy && Array.isArray(r.advocacy) && r.advocacy.length > 0) {
      html += '<section class="lr-section"><h4>Advocacy &amp; nonprofits</h4><ul class="lr-list">';
      for (const a of r.advocacy) {
        const validUrl = a.url && safeUrl(a.url) !== '#' ? a.url : null;
        const href = validUrl ? ` href="${escHtml(validUrl)}" target="_blank" rel="noopener noreferrer"` : '';
        const tag  = validUrl ? 'a' : 'span';
        html += `<li class="lr-item"><${tag}${href} class="lr-advocacy-name">${escHtml(a.name)}</${tag}></li>`;
      }
      html += '</ul></section>';
    }

    // Key contacts section
    if (r.contacts && Array.isArray(r.contacts) && r.contacts.length > 0) {
      html += '<section class="lr-section"><h4>Key contacts</h4><ul class="lr-list">';
      for (const x of r.contacts) {
        const validUrl = x.url && safeUrl(x.url) !== '#' ? x.url : null;
        const href = validUrl ? ` href="${escHtml(validUrl)}" target="_blank" rel="noopener noreferrer"` : '';
        const tag  = validUrl ? 'a' : 'span';
        html += `<li class="lr-item">
          <${tag}${href} class="lr-contact-name">${escHtml(x.name)}</${tag}>
          ${x.title       ? `<span class="lr-contact-title">${escHtml(x.title)}</span>` : ''}
          ${x.jurisdiction ? `<span class="lr-contact-jurisdiction">${escHtml(x.jurisdiction)}</span>` : ''}
        </li>`;
      }
      html += '</ul></section>';
    }

    // F95 — Housing on the agenda + local boards & advocates.
    //
    // These two sections appear for EVERY jurisdiction (curated or not),
    // because they're built from durable site-scoped Google searches +
    // any direct URLs the curated record has. Matches the F35 pattern:
    // search > deep link, because deep-linked agenda PDFs rot fast.
    //
    // The jurisdiction display name is the label the HNA controller records
    // on selection (S().state.lastGeoLabel, e.g. "Fruita (city)"). The old
    // code read S().state.current.geoLabel, which is never assigned
    // (state.current is the ACS profile), so jurisName was always null for
    // any jurisdiction without a curated housingLead — collapsing the board
    // search links to a bare https://www.google.com/ and dropping the
    // advocate/faith search links entirely. Strip the (city)/(town)/(CDP)
    // parenthetical so the search query is the clean jurisdiction name.
    const _rawGeoLabel = (S().state && S().state.lastGeoLabel) || null;
    const jurisName = (_rawGeoLabel
        ? _rawGeoLabel.replace(/\s*\((?:city|town|CDP)\)\s*$/i, '').trim()
        : null)
      || (r.housingLead && r.housingLead.name && r.housingLead.name.replace(/\b(Housing|Authority|Division|Department|City of|Town of|County)\b/g, '').trim())
      || null;
    const govDomain = _deriveGovDomain(r);
    html += _renderAgendaSearchSection(jurisName, govDomain, r);
    // F162 — Targeted Google searches for actual agenda PDFs + minutes.
    // Built via window.AgendaSearchLinks (js/components/agenda-search-links.js).
    // Distinct from the existing generic-Google section above: this one is
    // tightly quoted, OR-grouped, time-bounded, and filetype-filtered, so
    // results land on actual planning/council records, not random press.
    html += _renderTargetedAgendaSearchSection(jurisName, geoType);
    html += _renderBoardsAndAdvocatesSection(jurisName, govDomain, r);
    // F131 — churches, school district, library, rec centers — all local
    // institutions that often own developable land + serve as convening
    // venues for housing conversations.
    html += _renderCommunityInstitutionsSection(jurisName, r);
    // F133 — Major employers + their workforce-housing programs. Its
    // own section because (a) places can have 5+ headline employers
    // and a single search link doesn't convey that, and (b) the
    // workforce-housing angle is the most actionable signal for a
    // developer scoping an AMI mix.
    html += _renderMajorEmployersSection(jurisName, r);

    // F183 — Three reference panels (Capital partners, CHFA QAP cycle,
    // CHFA award history) wrapped in <details> so they default-collapsed.
    // Users scrolling for jurisdiction-specific signals don't want a 200-row
    // capital-partners list expanded by default; opening on click is enough.

    // F138 — Capital partners (lenders, equity syndicators, soft debt).
    // Renders a stub container; CapitalPartners.attach hydrates it
    // async after the HTML lands in the DOM. We don't filter by deal
    // type here — HNA users are scoping ALL options, not one type.
    html += '<details class="lr-section lr-section--collapsible">' +
              '<summary class="lr-section__summary"><h4>Capital partners &amp; lenders</h4>' +
                '<span class="lr-section__hint">Click to expand · statewide directory</span>' +
              '</summary>' +
              '<div id="lr-capital-partners-mount"></div>' +
            '</details>';

    // Verified fee waivers/reductions and land-use incentives that lower
    // the cost of affordable housing here (data/policy/fee-reductions.json).
    // Hydrated by TaxAbatement.attachCostReductions below; "none verified
    // yet" is said as such, never as "none".
    html += '<section class="lr-section" id="lr-cost-reductions-section"><h4>What this jurisdiction does to lower affordable-housing cost</h4>' +
            '<div id="lr-cost-reductions-mount"></div></section>';

    // F141 — Tax abatement / PILOT / fee-waiver inventory
    html += '<section class="lr-section"><h4>Tax abatement, PILOT &amp; fee programs</h4>' +
            '<div id="lr-tax-abatement-mount"></div></section>';

    // F143 — CHFA QAP cycle calendar + upcoming deadlines (collapsible)
    html += '<details class="lr-section lr-section--collapsible">' +
              '<summary class="lr-section__summary"><h4>CHFA QAP cycle &amp; upcoming deadlines</h4>' +
                '<span class="lr-section__hint">Click to expand · 2026 R1/R2 + 2027 R1</span>' +
              '</summary>' +
              '<div id="lr-qap-calendar-mount"></div>' +
            '</details>';

    // F145 — Resort workforce-housing programs (APCHA, Vail InDEED,
    // SCHA, YVHA, etc.). Section stays hidden for non-resort
    // jurisdictions — renderer reveals it when there's a match.
    html += '<section class="lr-section" id="lr-resort-wfh-section" hidden><h4>Resort housing authority &amp; workforce-housing programs</h4>' +
            '<div id="lr-resort-wfh-mount"></div></section>';

    // F151 — CHFA LIHTC award history (per-jurisdiction timeline).
    // Default open: this is one of the most-asked questions about a
    // jurisdiction and burying it inside a collapsed <details> caused
    // users to miss it entirely.
    html += '<section class="lr-section">' +
              '<h4>CHFA LIHTC award history</h4>' +
              '<p class="lr-section__hint" style="margin:.15rem 0 .35rem;font-size:1rem;color:var(--muted)">Year-by-year award timeline · each property links to a chfainfo.com lookup.</p>' +
              '<div id="lr-chfa-award-history-mount"></div>' +
            '</section>';

    // F134 — methodology footer covering the entire local-resources panel
    if (window.MethodFooter) {
      html += window.MethodFooter.html({
        sources: [
          { label: 'data/hna/local-resources.json (curated)', url: 'data/hna/local-resources.json' },
          { label: 'CHFA + DOLA Prop 123 status',             url: 'https://cdola.colorado.gov/prop123' },
          { label: 'Per-jurisdiction durable Google searches', url: '#' }
        ],
        vintage:    'curated entries verified Feb-Jun 2026; search blocks live',
        method:     'Curated housing leads, plans, advocacy, school district, hospital, employers cross-referenced to publicly-stated service areas. Validated by scripts/validate-advocacy-roster.js. Search fallbacks scoped to "[jurisdiction] Colorado" to disambiguate same-named places in other states.',
        confidence: 'med'
      });
    }

    container.innerHTML = html || '<p class="lr-empty">No housing plans or contacts on file.</p>';

    // (Jurisdictional housing-history brief lives in internal review tools
    // behind the Developer Tools password gate — not surfaced here.)

    // F138 — hydrate the Capital partners mount async after HTML lands.
    // Passing placeName + countyName lets the component filter out hyper-
    // local funds (e.g. Boulder County Worthy Cause Fund, Denver
    // Affordable Housing Loan Fund) that previously appeared on every
    // jurisdiction's roster despite being scoped to their own city/county.
    if (window.CapitalPartners) {
      const mount = document.getElementById('lr-capital-partners-mount');
      if (mount) {
        let cpCountyName = null;
        try {
          const cur = S().state && S().state.current;
          const ccFips = (cur && cur.contextCounty) || (cur && cur.geoType === 'county' ? cur.geoid : null);
          const reg = window.__HNA_GEOGRAPHY_REGISTRY;
          if (ccFips && reg && Array.isArray(reg.geographies)) {
            const m = reg.geographies.find(g => g.geoid === ccFips);
            if (m) cpCountyName = m.name || m.label || null;
          }
        } catch (_) {}
        window.CapitalPartners.attach(mount, {
          jurisName:  jurisName || undefined,
          placeName:  jurisName || null,
          countyName: cpCountyName
        });
      }
    }

    // Hydrate the verified cost-reduction mount (fees + land use).
    if (window.TaxAbatement && window.TaxAbatement.attachCostReductions) {
      const crMount = document.getElementById('lr-cost-reductions-mount');
      let crGeoid = null, crCounty = null;
      try {
        const cur = S().state && S().state.current;
        if (cur && cur.geoid) {
          crGeoid = cur.geoid;
          crCounty = cur.geoType === 'county' ? cur.geoid : (cur.contextCounty || null);
        }
      } catch (_) {}
      if (crMount) {
        window.TaxAbatement.attachCostReductions(crMount, {
          geoid:      crGeoid,
          countyFips: crCounty,
          jurisName:  jurisName || undefined
        });
      }
    }

    // F141 — hydrate Tax abatement / PILOT / fee mount.
    if (window.TaxAbatement) {
      const taMount = document.getElementById('lr-tax-abatement-mount');
      // Resolve current geoKey from HNA state (S().current carries the
      // selected geography). Use the most specific key available.
      let geoKey = null;
      try {
        const cur = S().state && S().state.current;
        if (cur && cur.geoid) {
          geoKey = (cur.geoType === 'county' ? 'county:' : 'place:') + cur.geoid;
        }
      } catch (_) {}
      if (taMount) {
        window.TaxAbatement.attach(taMount, {
          geoKey:    geoKey,
          jurisName: jurisName || undefined
        });
      }
    }

    // F143 — hydrate the QAP calendar mount async.
    if (window.QapCalendar) {
      const qcMount = document.getElementById('lr-qap-calendar-mount');
      if (qcMount) window.QapCalendar.attach(qcMount, { compact: false, showRolling: true });
    }

    // F145 — Resort housing authority. Resolve placeGeoid + countyFips
    // from current selection; ResortWfh renders nothing (and we keep
    // the section hidden) if no authority covers this jurisdiction.
    if (window.ResortWfh) {
      const rwSection = document.getElementById('lr-resort-wfh-section');
      const rwMount   = document.getElementById('lr-resort-wfh-mount');
      let placeGeoid = null, countyFips = null;
      try {
        const cur = S().state && S().state.current;
        if (cur && cur.geoid) {
          if (cur.geoType === 'county') {
            countyFips = String(cur.geoid).slice(-3);
          } else {
            placeGeoid = cur.geoid;
            // Derive county FIPS from place's containing county. HNAState
            // populates this as `contextCounty`; older code paths used
            // `containingCounty`. Accept either to avoid silent "no data"
            // states for places (recurring place-vs-county masking bug).
            const cc = cur.contextCounty || cur.containingCounty;
            if (cc) countyFips = String(cc).slice(-3);
          }
        }
      } catch (_) {}
      if (rwMount) {
        // Hydrate, then reveal section IF the renderer actually produced HTML
        // Reveal once the renderer has injected content (attach resolves
        // after the fetch; a fixed timeout raced it on a slow network).
        Promise.resolve(window.ResortWfh.attach(rwMount, {
          placeGeoid: placeGeoid,
          countyFips: countyFips,
          jurisName:  jurisName
        })).then(function () {
          if (rwSection) rwSection.hidden = rwMount.innerHTML.trim().length === 0;
        });
      }
    }

    // F159 — hydrate the MHI vs HUD AMI clarifier. Two distinct income
    // concepts; surfacing both side-by-side prevents the most common
    // housing-data confusion (using HUD AMI when local MHI is wanted
    // or vice versa).
    if (window.MhiAmiClarifier) {
      const maaMount = document.getElementById('hnaMhiAmiMount');
      if (maaMount) {
        const cur = (S().state && S().state.current) || {};
        const isPlace = cur.geoType === 'place';
        let maaPlaceGeoid = null, maaCountyFips = null, maaPlaceName = null, maaCountyName = null;
        let maaMhi = null, maaMhiVintage = '';
        if (isPlace) {
          maaPlaceGeoid = cur.geoid;
          maaPlaceName  = jurisName;
          const cc = cur.contextCounty || cur.containingCounty;
          if (cc) maaCountyFips = String(cc).slice(-3);
        } else if (cur.geoType === 'county') {
          maaCountyFips = String(cur.geoid).slice(-3);
          maaCountyName = jurisName;
        }
        try {
          const p = cur.profile || {};
          if (p.DP03_0062E) {
            maaMhi = p.DP03_0062E;
            // Label the series actually loaded (1-yr vs 5-yr) and its geography.
            const yr = p._acsYear || '';
            const series = p._acsSeries === 'acs1' ? 'ACS 1-yr' : (p._acsSeries === 'acs5' ? 'ACS 5-yr' : 'ACS');
            maaMhiVintage = (series + ' ' + yr).trim() + (isPlace ? ' · place' : (cur.geoType === 'county' ? ' · county' : ''));
          }
        } catch (_) {}
        window.MhiAmiClarifier.attach(maaMount, {
          placeGeoid: maaPlaceGeoid,
          placeName:  maaPlaceName,
          countyFips: maaCountyFips,
          countyName: maaCountyName,
          placeMhi:   maaMhi,
          mhiVintage: maaMhiVintage
        });
      }
    }

    // F158 — hydrate the rent triangulation mount (HUD FMR vs ACS median
    // vs Zillow ZORI). One concise three-row card so the gap between
    // existing-tenant rent and new-lease asking rent is legible at a
    // glance.
    if (window.RentTriangulation) {
      const rtMount = document.getElementById('rentTriangulationMount');
      if (rtMount) {
        const cur = (S().state && S().state.current) || {};
        const isPlace = cur.geoType === 'place';
        let rtPlaceGeoid = null, rtCountyFips = null, rtPlaceName = null, rtCountyName = null;
        if (isPlace) {
          rtPlaceGeoid = cur.geoid;
          rtPlaceName  = jurisName;
          const cc = cur.contextCounty || cur.containingCounty;
          if (cc) rtCountyFips = String(cc).slice(-3);
        } else if (cur.geoType === 'county') {
          rtCountyFips = String(cur.geoid).slice(-3);
          rtCountyName = jurisName;
        }
        window.RentTriangulation.attach(rtMount, {
          placeGeoid: rtPlaceGeoid,
          placeName:  rtPlaceName,
          countyFips: rtCountyFips,
          countyName: rtCountyName
        });
      }
    }

    // F151 — hydrate the CHFA award history mount
    if (window.ChfaAwardHistory) {
      const cahMount = document.getElementById('lr-chfa-award-history-mount');
      let placeGeoid2 = null, countyFips2 = null, cityName2 = null;
      try {
        const cur = S().state && S().state.current;
        if (cur && cur.geoid) {
          if (cur.geoType === 'county') {
            countyFips2 = String(cur.geoid).slice(-3);
          } else {
            placeGeoid2 = cur.geoid;
            // State field is `contextCounty` (HNAState), historically also
            // `containingCounty` — accept either so we don't silently fall
            // back to "no awards" when only one is populated.
            const cc = cur.contextCounty || cur.containingCounty;
            if (cc) countyFips2 = String(cc).slice(-3);
          }
        }
        cityName2 = jurisName;
      } catch (_) {}
      if (cahMount) {
        window.ChfaAwardHistory.attach(cahMount, {
          placeGeoid: placeGeoid2,
          countyFips: countyFips2,
          cityName:   cityName2
        });
      }
    }
  }

  /**
   * F133 — "Major employers & workforce-housing partners" section.
   *
   * For each curated place we keep an array of headline employers
   * (5-8 typical), each with optional notes about their workforce-
   * housing program if they run one (Vail Resorts dorms, Aspen
   * Skiing Co housing, Aspen Valley Hospital staff units, etc.).
   * Each entry links directly to the employer's careers / housing
   * page; an "All top employers" search link is always appended.
   *
   * For uncurated places, falls back to a single Google search
   * "largest employers in [jurisdiction], Colorado" — same durable-
   * search pattern used everywhere else in this panel.
   *
   * Why this section exists separately from Community Institutions:
   *   1. Top employers determine the AMI mix you should be designing
   *      for (resort towns concentrate around 60-100% AMI service
   *      jobs; tech corridors stretch to 120%+).
   *   2. Many large employers have published workforce-housing
   *      programs that a developer can plug into — sometimes via
   *      master-lease, sometimes via direct-build partnership.
   *   3. Several major Colorado employers own surplus / developable
   *      land near their facilities.
   */
  function _renderMajorEmployersSection(jurisName, r) {
    if (!jurisName) return '';
    // F165: route every generic Google call through SearchLinks for
    // housing-targeted queries. Per-employer name searches still use
    // a quoted-phrase Google query (no housing context — employer
    // name is the discriminator).
    const SL = (typeof window !== 'undefined' && window.SearchLinks) ? window.SearchLinks : null;
    const G = 'https://www.google.com/search?q=';
    const enc = encodeURIComponent;
    const employers = Array.isArray(r && r.majorEmployers) ? r.majorEmployers : [];
    const largestUrl = SL
      ? SL.build({ jurisdictionName: jurisName, context: 'largest-employers' }).url
      : (G + enc('"largest employers" "' + jurisName + '" Colorado'));
    const workforceUrl = SL
      ? SL.build({ jurisdictionName: jurisName, context: 'workforce-employers' }).url
      : (G + enc('"' + jurisName + '" Colorado workforce housing employer'));

    let out = '<section class="lr-section"><h4>Major employers &amp; workforce-housing partners</h4>' +
      '<p style="font-size:1.133rem;color:var(--muted);margin:.25rem 0 .6rem">' +
      'Headline employers shape the AMI mix you should design for, and several run workforce-housing programs ' +
      'a developer can plug into (master-lease, direct-build partnership, surplus land contributions). ' +
      'Resort employers in particular — Vail Resorts, Aspen Skiing Co, hospital systems — have published housing programs.</p>';

    if (employers.length) {
      out += '<ul class="lr-list">';
      employers.forEach(e => {
        // Per-employer fallback is still a name-quoted Google query —
        // employer name is the discriminator, not housing context.
        const href = e.url ? escHtml(e.url) : (G + enc('"' + e.name + '" Colorado'));
        out += '<li class="lr-item" style="margin-bottom:.4rem">' +
                 '<a href="' + href + '" target="_blank" rel="noopener noreferrer" class="lr-advocacy-name">' +
                   '<span aria-hidden="true" style="margin-right:.35rem">🏢</span>' +
                   escHtml(e.name) +
                 '</a>' +
                 (e.note ? '<div style="font-size:1rem;color:var(--muted);margin-top:.1rem;padding-left:1.4rem">' +
                            escHtml(e.note) +
                           '</div>' : '') +
                 (e.workforce_housing_url ? '<div style="font-size:1rem;margin-top:.1rem;padding-left:1.4rem">' +
                            '<a href="' + escHtml(e.workforce_housing_url) + '" target="_blank" rel="noopener noreferrer" ' +
                            'style="font-weight:600">↳ Workforce-housing program</a></div>' : '') +
                 '</li>';
      });
      out += '</ul>';
      // Always append a search link so a developer can dig past the
      // curated headline list.
      out += '<p style="font-size:1.133rem;margin:.5rem 0 0">' +
             '<a href="' + escHtml(largestUrl) +
             '" target="_blank" rel="noopener noreferrer">' +
             '🔎 Search: "largest employers in ' + escHtml(jurisName) + ', Colorado"</a></p>';
    } else {
      // No curated data — single durable search.
      out += '<ul class="lr-list">' +
             '<li class="lr-item" style="margin-bottom:.4rem">' +
               '<a href="' + escHtml(largestUrl) +
               '" target="_blank" rel="noopener noreferrer" class="lr-advocacy-name">' +
                 '<span aria-hidden="true" style="margin-right:.35rem">🏢</span>' +
                 'Top employers in ' + escHtml(jurisName) +
               '</a>' +
               '<div style="font-size:1rem;color:var(--muted);margin-top:.1rem;padding-left:1.4rem">' +
                 'Web search — top employers shape AMI mix + may run workforce-housing programs' +
               '</div>' +
             '</li>' +
             '<li class="lr-item" style="margin-bottom:.4rem">' +
               '<a href="' + escHtml(workforceUrl) +
               '" target="_blank" rel="noopener noreferrer" class="lr-advocacy-name">' +
                 '<span aria-hidden="true" style="margin-right:.35rem">🏠</span>' +
                 'Workforce-housing employer partnerships near ' + escHtml(jurisName) +
               '</a>' +
               '<div style="font-size:1rem;color:var(--muted);margin-top:.1rem;padding-left:1.4rem">' +
                 'Surfaces published programs (master-lease, direct-build, surplus land partnerships)' +
               '</div>' +
             '</li>' +
             '</ul>';
    }
    out += '</section>';
    return out;
  }

  /**
   * F131 — "Community institutions & faith-based partners" section.
   * Renders durable Google Maps + Google searches for the four most
   * frequently-useful local institutions in any Colorado town:
   *
   *   - Churches in town. Faith-based partners often own developable
   *     parcels (parking lots, surplus lots, old rectories) and are
   *     active in housing ministries. Google Maps "Churches near X"
   *     is the most reliable way to surface them — denominations are
   *     so varied that no curated list scales.
   *
   *   - School district serving the town. Districts increasingly run
   *     workforce-housing programs for teachers (Eagle County, Aspen,
   *     Summit, Telluride have famous ones); also a major employer
   *     informing AMI mix decisions.
   *
   *   - Public library + community / rec centers. The buildings
   *     themselves are where housing town-halls happen and where
   *     organizers post flyers; the institutions sometimes co-fund
   *     affordable-housing programs.
   *
   * Curated school-district data for known places (Roaring Fork + a
   * few others) renders as a direct link; everywhere else falls back
   * to a "find your district" search. All other links are searches —
   * curated content here would rot fast.
   */
  function _renderCommunityInstitutionsSection(jurisName, r) {
    if (!jurisName) return '';
    // F165: route generic Google calls through SearchLinks for
    // targeted phrasing. Maps "near X" searches stay as Maps URLs.
    const SL = (typeof window !== 'undefined' && window.SearchLinks) ? window.SearchLinks : null;
    const G = 'https://www.google.com/search?q=';
    const M = 'https://www.google.com/maps/search/?api=1&query=';
    const enc = encodeURIComponent;
    const items = [];

    // ── School district ──
    if (r && r.schoolDistrict && r.schoolDistrict.name) {
      const sd = r.schoolDistrict;
      // Named entity (the district itself) — keep quoted-name search.
      items.push({
        icon:  '🎓',
        label: 'School district',
        sub:   sd.name,
        href:  sd.url || (G + enc('"' + sd.name + '" Colorado'))
      });
    } else {
      const sdUrl = SL ? SL.build({ jurisdictionName: jurisName, context: 'school-district' }).url
                       : (G + enc('"' + jurisName + '" Colorado school district'));
      items.push({
        icon:  '🎓',
        label: 'Find the school district serving ' + jurisName,
        sub:   'Districts increasingly run workforce-housing programs for teachers',
        href:  sdUrl
      });
    }

    // ── Churches in town ── (Google Maps "near" search is the most
    // reliable; trying to enumerate denominations would rot fast)
    items.push({
      icon:  '⛪',
      label: 'Churches in ' + jurisName,
      sub:   'Faith-based partners often own developable land + run housing ministries',
      href:  M + enc('churches near ' + jurisName + ', Colorado')
    });

    // ── Hospitals + health systems ── (often the largest local employer;
    // many run workforce-housing programs — Vail Health, Aspen Valley
    // Hospital, Valley View, St. Anthony Summit are all known examples)
    if (r && r.hospital && r.hospital.name) {
      const h = r.hospital;
      items.push({
        icon:  '🏥',
        label: 'Hospital: ' + h.name,
        sub:   'Often the largest local employer; many run workforce-housing programs',
        href:  h.url || (G + enc('"' + h.name + '" Colorado'))
      });
    } else {
      items.push({
        icon:  '🏥',
        label: 'Hospitals near ' + jurisName,
        sub:   'Often the largest local employer; many run workforce-housing programs (Vail Health, Aspen Valley, Valley View, St. Anthony Summit)',
        href:  M + enc('hospitals near ' + jurisName + ', Colorado')
      });
    }

    // ── Public library ── (convening venue + housing-info posting)
    const libUrl = SL ? SL.build({ jurisdictionName: jurisName, context: 'public-library' }).url
                      : (G + enc('"' + jurisName + '" Colorado public library'));
    items.push({
      icon:  '📚',
      label: jurisName + ' public library',
      sub:   'Where town-halls happen + housing flyers get posted',
      href:  libUrl
    });

    // ── Community / rec center ──
    const ccUrl = SL ? SL.build({ jurisdictionName: jurisName, context: 'community-center' }).url
                     : (G + enc('"' + jurisName + '" Colorado community center OR rec center'));
    items.push({
      icon:  '🏛️',
      label: 'Community / rec center',
      sub:   'Convening venue for housing conversations',
      href:  ccUrl
    });

    let out = '<section class="lr-section"><h4>Community institutions &amp; faith-based partners</h4>' +
      '<p style="font-size:1.133rem;color:var(--muted);margin:.25rem 0 .6rem">' +
      'Local schools, hospitals, churches, libraries, and rec centers often own developable land, serve as convening venues, or run workforce-housing programs. ' +
      'Searches scoped to ' + escHtml(jurisName) + ', Colorado.</p>' +
      '<ul class="lr-list">';
    items.forEach(it => {
      out += '<li class="lr-item" style="margin-bottom:.4rem">' +
             '<a href="' + escHtml(it.href) + '" target="_blank" rel="noopener noreferrer" class="lr-advocacy-name">' +
               '<span aria-hidden="true" style="margin-right:.35rem">' + it.icon + '</span>' +
               escHtml(it.label) +
             '</a>' +
             (it.sub ? '<div style="font-size:1rem;color:var(--muted);margin-top:.1rem;padding-left:1.4rem">' +
                        escHtml(it.sub) +
                       '</div>' : '') +
             '</li>';
    });
    out += '</ul></section>';
    return out;
  }

  /**
   * F95 — Derive the jurisdiction's official .gov domain from any URL
   * present in the local-resources record. Used to build site-scoped
   * agenda searches. Returns null when no usable URL is found.
   *
   * Returns hostname like "denvergov.org" or "www.bouldercolorado.gov".
   */
  function _deriveGovDomain(r) {
    if (!r) return null;
    const candidates = [];
    if (r.housingLead && r.housingLead.url) candidates.push(r.housingLead.url);
    if (Array.isArray(r.housingPlans)) {
      for (const p of r.housingPlans) {
        if (p && p.url && !/google\.com|huduser\.gov|chfainfo\.com|colorado\.gov|cdola/.test(p.url)) {
          candidates.push(p.url);
        }
      }
    }
    if (Array.isArray(r.housingAuthority)) {
      for (const ha of r.housingAuthority) {
        if (ha && ha.url) candidates.push(ha.url);
      }
    }
    for (const u of candidates) {
      try {
        const host = new URL(u).hostname;
        // Prefer .gov / .co.us / .us city domains over .org authorities
        if (/\.(gov|co\.us|us)(:|$|\/)/.test(host) || /gov\./.test(host)) {
          return host;
        }
      } catch (_) { /* invalid URL — skip */ }
    }
    // Last resort: return the first hostname we found at all
    for (const u of candidates) {
      try { return new URL(u).hostname; } catch (_) { /* skip */ }
    }
    return null;
  }

  /**
   * F95 — "Housing on the agenda" section. Renders durable searches
   * across the jurisdiction's own website (for council/planning-commission
   * agendas + minutes) and across CO housing news (Coloradan, Colorado Sun,
   * Westword) for related coverage. The searches are scoped to the last
   * year by default so users see CURRENT items, not legacy filings.
   *
   * Always rendered, even for jurisdictions without curated entries.
   */
  function _renderAgendaSearchSection(jurisName, govDomain, r) {
    // F165: keep the govDomain-scoped agenda/staff-report queries
    // (they're already site-filtered + time-bound). Route the two
    // jurisdiction-only press queries through SearchLinks so the user
    // gets a multi-press OR-filter with after:YYYY-MM-DD bound rather
    // than just "housing 2026".
    //
    // F167: if the local-resources record has a curated
    // `council_agenda_url` and/or `planning_commission_url`, surface
    // those as the FIRST card(s) — direct links beat Google guessing
    // every time.
    const SL = (typeof window !== 'undefined' && window.SearchLinks) ? window.SearchLinks : null;
    const G = 'https://www.google.com/search?q=';
    const enc = encodeURIComponent;
    const items = [];

    if (govDomain) {
      items.push({
        label: 'Council & planning-commission agendas mentioning housing',
        href: G + enc(`site:${govDomain} (agenda OR "agenda packet" OR minutes) ("affordable housing" OR "workforce housing" OR housing) after:2025`)
      });
      items.push({
        label: 'Housing-specific staff reports & memos',
        href: G + enc(`site:${govDomain} ("staff report" OR "memorandum" OR "memo") housing after:2025`)
      });
    }
    if (jurisName) {
      const newsLink = SL
        ? SL.build({ jurisdictionName: jurisName, context: 'news' })
        : { url: G + enc(`"${jurisName}" Colorado housing 2026`) + '&tbm=nws',
            label: `Recent housing news for "${jurisName}"` };
      items.push({
        label: `Recent housing news for "${jurisName}"`,
        href: newsLink.url
      });
      const pressLink = SL
        ? SL.build({ jurisdictionName: jurisName, context: 'co-press' })
        : { url: G + enc(`"${jurisName}" (site:coloradosun.com OR site:denverite.com OR site:coloradoan.com OR site:westword.com) housing`) };
      items.push({
        label: `"${jurisName}" + Coloradoan / Colorado Sun / Denverite coverage`,
        href: pressLink.url
      });
    }

    // F167: pull curated direct-link URLs from the record. Validate via
    // safeUrl so a bad entry can't escape escaping.
    const directLinks = [];
    if (r && typeof r === 'object') {
      const councilUrl = r.council_agenda_url && safeUrl(r.council_agenda_url) !== '#'
        ? r.council_agenda_url : null;
      const planningUrl = r.planning_commission_url && safeUrl(r.planning_commission_url) !== '#'
        ? r.planning_commission_url : null;
      const labelJuris = jurisName || 'this jurisdiction';
      if (councilUrl) {
        directLinks.push({
          icon:  '\u{1F4CB}', // clipboard
          label: `Open ${labelJuris}'s official council agenda page`,
          href:  councilUrl
        });
      }
      if (planningUrl) {
        directLinks.push({
          icon:  '\u{1F3DB}️', // classical building
          label: `Open ${labelJuris}'s Planning Commission agenda page`,
          href:  planningUrl
        });
      }
    }

    if (items.length === 0 && directLinks.length === 0) {
      return '<section class="lr-section"><h4>Housing on the agenda</h4>' +
        '<p class="lr-item" style="color:var(--muted);font-size:1.133rem;">' +
        'No jurisdiction website on file yet — add a Housing Lead URL to populate agenda searches.' +
        '</p></section>';
    }

    // Inline styling so this renders without depending on a CSS update.
    // Green accent + "Direct" badge sets the card visually apart from the
    // bullet-style Google search items below.
    const directCardStyle =
      'display:flex;flex-direction:column;gap:.2rem;padding:.65rem .8rem;' +
      'background:rgba(34,197,94,.08);border:1px solid rgba(34,197,94,.45);' +
      'border-left:3px solid #16a34a;border-radius:8px;text-decoration:none;' +
      'color:var(--text);transition:background .15s;';
    const badgeStyle =
      'display:inline-block;padding:.05rem .4rem;background:#16a34a;color:#fff;' +
      'border-radius:4px;font-size:1rem;font-weight:700;letter-spacing:.04em;' +
      'text-transform:uppercase;margin-right:.4rem;vertical-align:middle;';
    const directLabelStyle = 'font-weight:600;font-size:1rem;line-height:1.3;';
    const directSubStyle   = 'font-size:1rem;color:var(--muted);font-weight:400;';

    const directHtml = directLinks.length === 0 ? '' :
      '<div style="display:flex;flex-direction:column;gap:.45rem;margin-bottom:.6rem;">' +
      directLinks.map(d =>
        '<a href="' + escHtml(d.href) + '" target="_blank" rel="noopener noreferrer" style="' + directCardStyle + '">' +
          '<span style="' + directLabelStyle + '">' +
            '<span style="' + badgeStyle + '">' + escHtml(d.icon) + ' Direct</span>' +
            escHtml(d.label) + ' &rarr;' +
          '</span>' +
          '<span style="' + directSubStyle + '">Direct link to the town\'s published agenda packet — no Google guessing.</span>' +
        '</a>'
      ).join('') +
      '</div>';

    // Search-list intro adjusts based on whether we already showed a
    // direct link: if we did, frame the searches as supplementary; if
    // not, keep the original "find what's being debated NOW" framing.
    const searchIntro = directLinks.length > 0
      ? `Or search across ${jurisName ? '"' + escHtml(jurisName) + '"' : 'the jurisdiction'}\'s site + Colorado press for housing items.`
      : 'These open Google searches scoped to the jurisdiction\'s own website + Colorado housing press. Use them to find what\'s being debated NOW (zoning amendments, IZ updates, HNA adoption, budget items).';

    const searchHtml = items.length === 0 ? '' :
      '<p class="lr-item" style="color:var(--muted);font-size:1rem;margin-bottom:.4rem;">' +
      searchIntro + '</p>' +
      '<ul class="lr-list">' +
      items.map(it => '<li class="lr-item">' +
        '<a href="' + escHtml(it.href) + '" target="_blank" rel="noopener noreferrer" class="lr-plan-name" style="font-size:1rem;">' +
        escHtml(it.label) + ' &rarr;</a></li>').join('') +
      '</ul>';

    return '<section class="lr-section"><h4>Housing on the agenda &mdash; current &amp; past items</h4>' +
      directHtml + searchHtml + '</section>';
  }

  /**
   * F162 — "Search city or county agendas for housing topics" section.
   *
   * Distinct from _renderAgendaSearchSection above (which is the F95
   * generic-Google panel): this calls window.AgendaSearchLinks.build
   * for laser-targeted queries with quoted phrases, OR groups,
   * after:YYYY-MM-DD time bounds, tbs=qdr:m12 / m6 recency filters,
   * filetype:pdf for actual agenda PDFs, and BoCC / County Planning
   * Commission language for county geographies.
   *
   * Rendered as a 2-column grid of pill-style buttons (visually
   * distinct from the bullet-list pattern used by the other sections)
   * so users can spot it as a separate, actionable tool.
   */
  function _renderTargetedAgendaSearchSection(jurisName, geoType) {
    if (!jurisName) return '';
    if (!window.AgendaSearchLinks || typeof window.AgendaSearchLinks.build !== 'function') return '';

    const isCounty = geoType === 'county';
    const links = window.AgendaSearchLinks.build({
      jurisdictionName: jurisName,
      isCounty:         isCounty
    });
    if (!Array.isArray(links) || links.length === 0) return '';

    // Pill grid styled inline so it renders without a CSS dependency.
    // 2 columns on desktop; collapses to 1 on narrow screens via
    // CSS grid auto-fit + minmax.
    const pillStyle =
      'display:flex;flex-direction:column;gap:.15rem;padding:.55rem .8rem;' +
      'background:var(--bg2);border:1px solid var(--border);border-radius:8px;' +
      'text-decoration:none;color:var(--text);font-size:.83rem;line-height:1.3;' +
      'transition:background .15s,border-color .15s;';
    const labelStyle = 'font-weight:600;color:var(--text)';
    const sumStyle   = 'font-size:1rem;color:var(--muted);font-weight:400';

    let out =
      '<section class="lr-section"><h4>Search city or county agendas for housing topics</h4>' +
      '<p style="font-size:1.133rem;color:var(--muted);margin:.25rem 0 .7rem">' +
      'Time-bound Google searches into the actual planning and council records for this jurisdiction. ' +
      'Each pill is a tightly-scoped query (quoted phrases, OR groups, filetype:pdf, last-12-month recency) ' +
      'that lands on real agendas, minutes, and staff reports — not generic press.' +
      '</p>' +
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px, 100%),1fr));gap:.5rem">';

    links.forEach(function (lk) {
      out +=
        '<a href="' + escHtml(lk.url) + '" target="_blank" rel="noopener" ' +
          'style="' + pillStyle + '" class="lr-agenda-pill">' +
          '<span style="' + labelStyle + '">' + escHtml(lk.label) + ' &rarr;</span>' +
          (lk.summary ? '<span style="' + sumStyle + '">' + escHtml(lk.summary) + '</span>' : '') +
        '</a>';
    });

    out += '</div></section>';
    return out;
  }

  /**
   * F95 — "Boards & advocates" section. The curated `r.advocacy` list
   * already covers known orgs; this section adds search fallbacks for
   * jurisdiction-specific boards (Housing Advisory, Housing Authority
   * board) + local advocate orgs that aren't on file yet.
   */
  function _renderBoardsAndAdvocatesSection(jurisName, govDomain, r) {
    // F165: all four queries go through SearchLinks. Boards / housing-
    // authority queries pass govDomain when known so we still get the
    // site-scoped behavior; jurisdiction-only queries use OR-grouped
    // housing vocabulary with quoted-name + no-LinkedIn filtering.
    const SL = (typeof window !== 'undefined' && window.SearchLinks) ? window.SearchLinks : null;
    const G = 'https://www.google.com/search?q=';
    const enc = encodeURIComponent;
    const items = [];

    if (govDomain) {
      const boardsLink = SL
        ? SL.build({ jurisdictionName: jurisName, govDomain: govDomain, context: 'boards' })
        : { url: G + enc(`site:${govDomain} ("housing advisory" OR "housing commission" OR "housing board" OR "housing task force")`) };
      items.push({
        label: 'Housing Advisory Board / Commission (if any)',
        href: boardsLink.url
      });
      const haLink = SL
        ? SL.build({ jurisdictionName: jurisName, govDomain: govDomain, context: 'housing-authority-board' })
        : { url: G + enc(`site:${govDomain} ("housing authority" board OR commissioners)`) };
      items.push({
        label: 'Housing Authority board agendas',
        href: haLink.url
      });
    }
    if (jurisName) {
      const advLink = SL
        ? SL.build({ jurisdictionName: jurisName, context: 'local-advocates' })
        : { url: G + enc(`"${jurisName}" Colorado ("affordable housing" OR "housing equity") (coalition OR alliance OR advocate OR nonprofit) -site:linkedin.com`) };
      items.push({
        label: `Local affordable-housing advocates near "${jurisName}"`,
        href: advLink.url
      });
      const faithLink = SL
        ? SL.build({ jurisdictionName: jurisName, context: 'faith-housing' })
        : { url: G + enc(`"${jurisName}" Colorado housing (Habitat OR "Catholic Charities" OR "Volunteers of America" OR "Mercy Housing" OR YIMBY)`) };
      items.push({
        label: `Faith-based or community housing partners`,
        href: faithLink.url
      });
    }

    // Note: list any existing advocacy entries we already showed above,
    // for context that these searches are supplemental.
    const haveCurated = Array.isArray(r.advocacy) && r.advocacy.length > 0;
    if (items.length === 0 && !haveCurated) {
      return '';
    }

    let out = '<section class="lr-section"><h4>Local boards &amp; advocates — search</h4>' +
      '<p class="lr-item" style="color:var(--muted);font-size:1rem;margin-bottom:.4rem;">' +
      (haveCurated
        ? 'Use these searches to find boards / advocates not yet on file above:'
        : 'No curated advocates on file yet for this jurisdiction. Use these searches to find local boards and advocates:') +
      '</p>';
    if (items.length > 0) {
      out += '<ul class="lr-list">' +
        items.map(it => '<li class="lr-item">' +
          '<a href="' + escHtml(it.href) + '" target="_blank" rel="noopener noreferrer" class="lr-advocacy-name">' +
          escHtml(it.label) + ' &rarr;</a></li>').join('') +
        '</ul>';
    }
    out += '</section>';
    return out;
  }

  // ---------------------------------------------------------------------------
  // Projection assumptions controls
  // ---------------------------------------------------------------------------

  // The page's defaults, in one place. housing-needs-assessment.html and
  // hna-what-to-do.html ship the assumptions panel with these values checked;
  // the other four chapter pages ship no panel at all and read these instead.
  // Until 2026-10-26 the no-panel fallback was the held headship rate while
  // the panel's default was Forecast, so the same county showed two different
  // 20-yr production needs on different chapters (Colorado 615,026 vs 444,604;
  // Mesa County 25,951 vs 13,953). test/hna-assumption-defaults.test.js holds
  // the panel's checked values to this object and every chapter to one figure.
  const ASSUMPTION_DEFAULTS = Object.freeze({ horizon: 20, vacancyPct: 5, headshipMode: 'forecast' });

  /**
   * getAssumptions — read the current values of the projection assumption controls.
   * Where a control is absent, the value is ASSUMPTION_DEFAULTS, the same value
   * the panel ships checked.
   * @returns {{ horizon: number, targetVac: number, headshipMode: 'forecast'|'current'|'trend' }}
   */
  function getAssumptions() {
    const els = S().els;
    const D = ASSUMPTION_DEFAULTS;
    const horizon  = els && els.assumpHorizon  ? parseInt(els.assumpHorizon.value, 10) || D.horizon : D.horizon;
    const vacRaw   = els && els.assumpVacancy  ? parseFloat(els.assumpVacancy.value)        : NaN;
    const targetVac = Number.isFinite(vacRaw) ? vacRaw / 100 : D.vacancyPct / 100;
    const headshipMode = (() => {
      // The shipped HNA pages name the group assumpHeadship (values forecast |
      // hold | trend); the fixtures in older tests use the earlier name
      // headship (current | trend). Read whichever radio is checked.
      const checked = document.querySelector('input[name="assumpHeadship"]:checked, input[name="headship"]:checked');
      const v = checked ? String(checked.value) : '';
      // forecast: the stored county household series (SDO household forecast
      // where published); current (the page's "Hold"): the base-year rate
      // held; trend: the base-year rate moved by the ACS trend. No choice on
      // the page (no panel, or nothing checked) is the panel's default.
      if (v === 'trend') return 'trend';
      if (v === 'hold' || v === 'current') return 'current';
      return D.headshipMode;
    })();
    return { horizon, targetVac, headshipMode };
  }

  /**
   * renderProjectionCalculationTrace — display the exact inputs already used
   * by the projection result. Formatting only; no projection math lives here.
   */
  function renderProjectionCalculationTrace(trace) {
    const el = document.getElementById('projectionCalculationTraceBody');
    if (!el) return;
    if (!trace || trace.available === false) {
      el.textContent = trace && trace.message ? trace.message : 'Calculation trace is not available.';
      return;
    }
    const num = function (v, digits) {
      if (v == null || !Number.isFinite(Number(v))) return 'not available';
      return Number(v).toLocaleString(undefined, {
        minimumFractionDigits: digits || 0,
        maximumFractionDigits: digits || 0,
      });
    };
    const pct = function (v, digits) {
      if (v == null || !Number.isFinite(Number(v))) return 'not available';
      return num(Number(v) * 100, digits == null ? 1 : digits) + '%';
    };
    const row = function (label, value, note) {
      return '<li><strong>' + escHtml(label) + ':</strong> ' + escHtml(value) +
        (note ? '<br><span>' + escHtml(note) + '</span>' : '') + '</li>';
    };
    let rows = '';
    if (trace.mode === 'place') {
      const incP = trace.incommuterUnits;
      const hasIncP = incP !== null && incP !== undefined && Number.isFinite(Number(incP));
      rows += row('Resident growth', num(trace.growthUnits != null ? trace.growthUnits : trace.incrementalUnits),
        'Read directly from data/hna/projections/places.json for ' + trace.endYear + '.');
      if (hasIncP) {
        rows += row('In-commuters moving closer', num(incP),
          'A quarter of today\u2019s in-commuter households at or below 120% AMI (data/hna/workforce-need.json).');
      }
      rows += row('Result used by the headline', num(trace.incrementalUnits),
        hasIncP ? 'Resident growth + in-commuters moving closer.' : 'Resident growth; no in-commuter figure for this geography.');
      if (trace.incrementalUnits != null && Number.isFinite(Number(trace.incrementalUnits))) {
        rows += row('Shown on the headline', num(Math.round(Number(trace.incrementalUnits) / 10) * 10),
          'Rounded to the nearest ten: a town estimate is not precise to the single home.');
      }
      rows += row('ACS household share', pct(trace.householdShare, 3), 'ACS DP02 household counts.');
      // paul 28 Dec 2026: half household share, half the town's 2010-2024 share of county household growth.
      // Read the split from the record's basis, not by matching the stored number: a county scale-down changes it
      // (Codex on HA #3517, Eagle County towns).
      const growthBlend = trace.shareBasis === 'household_growth_blend' && trace.growthShare != null && trace.householdShare != null;
      // paul 29 Dec 2026 (card "Both fixes"): four fifths that split plus one fifth the middle recent share, or for a
      // built-out town the 2010-2024 growth share alone.
      const recentBlend = trace.shareBasis === 'household_growth_recent' && trace.growthShare != null && trace.householdShare != null && trace.recentShare != null;
      const builtOut = trace.shareBasis === 'growth_built_out' && trace.growthShare != null;
      const allocLabel = recentBlend ? '4/5 (half ACS household share + half 2010\u20132024 growth share) + 1/5 middle recent share'
        : builtOut ? '2010\u20132024 growth share alone (built-out town)' : null;
      const scaleNote = trace.shareScale != null && trace.shareScale < 0.99995
        ? ' Scaled by ' + trace.shareScale.toFixed(4) + ' so the county\u2019s towns together do not pass 100% of county growth.' : '';
      if (trace.growthShare != null) rows += row('Share of county household growth, 2010\u20132024', pct(trace.growthShare, 3), 'Census 2010 and State Demography Office July 2024 households.');
      if (recentBlend) rows += row('Middle recent share of county change', pct(trace.recentShare, 3), 'Middle of the town\u2019s shares of county households added 2020\u20132025 (State Demography Office), permits in full-report years (Census BPS) and workers living there (Census LODES).');
      if (allocLabel) {
        if (trace.permitShare != null) rows += row('Census BPS permit share', pct(trace.permitShare, 3), trace.permitWindow + ' permit series.');
        rows += row('Allocation', allocLabel, 'Stored share used: ' + pct(trace.blendedShare, 3) + '.' + scaleNote);
        // The comparison rows stay with the new bases (Codex on HA #3560, "nothing is lost"), plus the half-and-half
        // split the count used until 29 Dec 2026.
        const range = U().placeShareRange ? U().placeShareRange(trace.growthUnits != null ? trace.growthUnits : trace.incrementalUnits,
          { household: trace.householdShare, permit: trace.permitShare, blended: trace.blendedShare }) : null;
        if (range) {
          rows += row('Resident growth on household share alone', num(range.householdOnly), 'Same county growth × ACS household share.');
          if (range.permitOnly != null) rows += row('Resident growth on permit share alone', num(range.permitOnly), 'Same county growth × BPS permit share.');
          const halfShare = (0.5 * trace.householdShare + 0.5 * trace.growthShare) * (trace.shareScale != null ? trace.shareScale : 1);
          rows += row('Resident growth on half household share + half growth share', num(range.blended / trace.blendedShare * halfShare), 'The split the count used until 29 Dec 2026.');
        }
      } else if (trace.permitShare == null) {
        rows += row('Census BPS permit share', 'not available',
          growthBlend ? 'The place result uses half household share and half growth share.' : 'The place result uses household share.');
        if (growthBlend) rows += row('Allocation', 'Half ACS household share + half 2010\u20132024 growth share', 'Stored share used: ' + pct(trace.blendedShare, 3) + '.' + scaleNote);
      } else if (growthBlend) {
        rows += row('Census BPS permit share', pct(trace.permitShare, 3), trace.permitWindow + ' permit series.');
        rows += row('Allocation', 'Half ACS household share + half 2010\u20132024 growth share (permit share shown, not used)',
          'Stored share used: ' + pct(trace.blendedShare, 3) + '.' + scaleNote);
        const range = U().placeShareRange ? U().placeShareRange(trace.growthUnits != null ? trace.growthUnits : trace.incrementalUnits,
          { household: trace.householdShare, permit: trace.permitShare, blended: trace.blendedShare }) : null;
        if (range) {
          rows += row('Resident growth on household share alone', num(range.householdOnly), 'Same county growth × ACS household share.');
          rows += row('Resident growth on permit share alone', num(range.permitOnly), 'Same county growth × BPS permit share.');
        }
      } else {
        rows += row('Census BPS permit share', pct(trace.permitShare, 3), trace.permitWindow + ' permit series.');
        // The label follows the stored shares: household share alone since 24 Dec 2026 (PERMIT_WEIGHT 0), the old
        // 50/50 blend only where a stored record still carries it, so the trace says what produced the figure.
        const hhOnly = trace.shareBasis ? trace.shareBasis === 'household'
          : (trace.blendedShare != null && trace.householdShare != null && Math.abs(trace.blendedShare - trace.householdShare) < 1e-6);
        rows += hhOnly
          ? row('Allocation', 'ACS household share only (permit share shown, not used)',
            'Stored share used: ' + pct(trace.blendedShare, 3) + '.' + scaleNote)
          : row('Allocation blend', '50% ACS household share + 50% BPS permit share',
            'Stored blended share used: ' + pct(trace.blendedShare, 3) + '.');
        const range = U().placeShareRange ? U().placeShareRange(trace.growthUnits != null ? trace.growthUnits : trace.incrementalUnits,
          { household: trace.householdShare, permit: trace.permitShare, blended: trace.blendedShare }) : null;
        if (range) {
          rows += row('Resident growth on household share alone', num(range.householdOnly), 'Same county growth × ACS household share.');
          rows += row('Resident growth on permit share alone', num(range.permitOnly), 'Same county growth × BPS permit share.');
        }
      }
      rows += row('County projection provenance', trace.crossCounty
        ? 'Combined-county denominators before the place share was applied'
        : 'Containing-county DOLA/SDO projection before the place share was applied',
        'Source result and shares are read from the same place-projection record used by the headline.');
    } else {
      rows += row('Projection provenance', trace.provenance, trace.provenanceNote);
      rows += row('Projected population', num(trace.projectedPopulation),
        'DOLA/SDO components-of-change forecast for ' + trace.endYear + '.');
      rows += row('Headship rate', pct(trace.headshipRate, 3), trace.headshipModeLabel);
      rows += row('Projected households', num(trace.projectedHouseholds, 1),
        trace.householdsNote || 'Projected population × headship rate.');
      rows += row('Target vacancy', pct(trace.targetVacancy, 3), 'Screening assumption selected above.');
      const incD = trace.incommuterUnits;
      const hasIncD = incD !== null && incD !== undefined && Number.isFinite(Number(incD));
      rows += row('Total housing units required', num(trace.totalUnitsRequired, 1),
        'Projected households ÷ (1 − target vacancy).');
      rows += row('Homes required in the base year', num(trace.baseUnitsRequired, 1),
        'Base-year households (' + num(trace.baseHouseholds) + ') ÷ (1 − target vacancy), read the same way.');
      rows += row('Resident growth', num(trace.growthUnits),
        'Total housing units required − homes required in the base year.');
      if (hasIncD) {
        rows += row('In-commuters moving closer', num(incD),
          'A quarter of today\u2019s in-commuter households at or below 120% AMI (data/hna/workforce-need.json).');
      }
      rows += row('Incremental units used by the headline', num(trace.incrementalUnits),
        hasIncD ? 'Resident growth + in-commuters moving closer.' : 'Resident growth; no in-commuter figure for this geography.');
    }
    el.innerHTML = '<p style="margin:0 0 8px"><strong>Screening-grade estimate.</strong> ' +
      'This trace documents the current public-data calculation; it is not a commissioned market study.</p>' +
      '<ol style="margin:0;padding-left:22px">' + rows + '</ol>';
  }

  // ---------------------------------------------------------------------------
  // Projections: data-quality indicator
  // ---------------------------------------------------------------------------

  /**
   * renderScenarioDataQuality — update the scenarioDataQuality element to
   * indicate whether projection data is a direct county source or synthetic
   * (scaled from county to represent a place or CDP).
   *
   * @param {string} geoType - 'county'|'place'|'cdp'|'state'
   * @param {string} geoid
   */
  function renderScenarioDataQuality(geoType, geoid) {
    const el = document.getElementById('scenarioDataQuality');
    if (!el) return;
    const isSynthetic = geoType === 'place' || geoType === 'cdp';
    if (isSynthetic) {
      el.className = 'dq-warn';
      const placeName = (window.HNAState && window.HNAState.state && window.HNAState.state.current && window.HNAState.state.current.label) || null;
      el.textContent = 'Note: These projections' + (placeName ? ' for ' + placeName : '')
        + ' are scaled from county data. Place-level estimates carry higher uncertainty.';
    } else {
      el.className = 'dq-ok';
      el.textContent = geoType === 'state' ? 'Statewide DOLA projections.' : 'Direct county projections.';
    }
  }

  // ---------------------------------------------------------------------------
  // Projections: clearProjectionsForStateLevel
  // ---------------------------------------------------------------------------

  /**
   * clearProjectionsForStateLevel — reset projection stat cards for geographies
   * where county-level projection data is not applicable (e.g. full state view).
   * @returns {{ ok: boolean }}
   */
  function clearProjectionsForStateLevel() {
    const els = S().els;
    if (!els) return { ok: false };
    ['statBaseUnits','statTargetVac','statUnitsNeed','statUnitsNeedBasis','statNetMig'].forEach(id => {
      if (els[id]) els[id].textContent = '—';
    });
    if (els.statUnitsNeedBasis) els.statUnitsNeedBasis.dataset.basis = 'unavailable';
    // Production-vs-need cells are not in S().els (they are controller-owned);
    // clear them directly so stale county figures don't linger on state view.
    ['statPermitsAvg','statProdNeedRatio'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.textContent = '—';
    });
    const permitsNote = document.getElementById('permitsVsNeedNote');
    if (permitsNote) permitsNote.textContent = '—';
    clearNeedReconciliation();
    if (els.needNote) {
      els.needNote.textContent = 'County-level projections are not shown for state-level view. Select a county, place, or CDP.';
    }
    updateDecisionStrip({
      production: { value: 'Not available', read: 'Select local geography', href: '#statUnitsNeed', tone: 'unavailable' },
    });
    return { ok: true };
  }

  // ---------------------------------------------------------------------------
  // Projection chart rendering
  // ---------------------------------------------------------------------------

  /**
   * renderProjectionChart — draw a population projection line chart.
   * Called by external modules via window.__HNA_renderProjectionChart.
   */
  function renderProjectionChart(canvas, labels, datasets, opts) {
    if (!canvas) return;
    const t = chartTheme();
    return makeChart(canvas.getContext('2d'), {
      type: 'line',
      data: { labels, datasets },
      options: Object.assign({
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: t.text } } },
        scales: {
          x: { ticks: { color: t.muted }, grid: { color: t.border } },
          y: { ticks: { color: t.muted }, grid: { color: t.border } },
        },
      }, opts || {}),
    });
  }

  function _scenarioGrowthSensitivitySeries(baseline, growthFactor) {
    const series = Array.isArray(baseline) ? baseline : [];
    const p0 = series.find(v => v != null && Number.isFinite(Number(v)));
    if (p0 == null || !Number.isFinite(Number(growthFactor))) return series.map(() => null);
    const base = Number(p0);
    return series.map((p) => {
      const value = Number(p);
      return Number.isFinite(value) ? base + (growthFactor * (value - base)) : null;
    });
  }

  /**
   * DOLA household projections are county-level. For a place or CDP they are
   * scaled, year by year, by the place's share of county population — the
   * same share that produced the place population series.
   *
   * One function, because two charts need it. The household-formation chart
   * scaled and the AMI-tier demand chart did not, so for Fruita (~5.8k
   * households) the demand chart — and the Excel sheet built from it — showed
   * Mesa County's ~67k households under a "Fruita (city)" heading.
   *
   * @param {number[]} households  county DOLA household series
   * @param {number[]} popSel      selected geography's population series
   * @param {number[]} popCounty   county DOLA population series
   * @returns {{series:number[], scaled:boolean}} scaled=false means the series
   *   is still county-level and must be labelled as such.
   */
  function _placeScaledHouseholds(households, popSel, popCounty) {
    const hh = Array.isArray(households) ? households : [];
    if (!Array.isArray(popSel) || popSel.length !== hh.length || !Array.isArray(popCounty)) {
      return { series: hh, scaled: false };
    }
    const baseScale = popSel[0] && popCounty[0] ? popSel[0] / popCounty[0] : 1;
    if (!(baseScale > 0 && baseScale < 1.0)) return { series: hh, scaled: false };
    return {
      series: hh.map((h, i) => {
        const popScale = popSel[i] && popCounty[i] ? popSel[i] / popCounty[i] : baseScale;
        return h * popScale;
      }),
      scaled: true
    };
  }

  /**
   * _renderScenarioSection — render scenario comparison charts.
   * @param {object} proj        - Projection data object
   * @param {number[]} popSel    - Selected geography population series
   * @param {string[]} years     - Year labels
   * @param {number}  baseYear   - Base year
   * @param {string}  countyFips5
   * @param {object}  t          - Chart theme
   */
  function _renderScenarioSection(proj, popSel, years, baseYear, countyFips5, t, opts) {
    const fmtNum = window.HNAUtils.fmtNum;
    const customScenario = opts && opts.customScenario && opts.customScenario.active ? opts.customScenario : null;
    const customScenarioLabel = 'Custom (Scenario Builder) · 20-yr cohort model';
    const selectedGeoType = S().els && S().els.geoType ? S().els.geoType.value : 'county';
    const isSubCountySelection = selectedGeoType === 'place' || selectedGeoType === 'cdp';
    // The controller hands over the household series the calculator reads when
    // the headship option is not the stored forecast ({series, label, note});
    // both household charts then draw that series, so the option moves the
    // charts with the figure instead of leaving them on the stored series.
    const hhOverride = opts && opts.households && Array.isArray(opts.households.series) ? opts.households : null;

    // ── Chart 1: chartScenarioComparison — multi-scenario population trends ──
    // ID drift fix: HTML canvas is "chartScenarioComparison"; this code
    // previously looked for the truncated "chartScenarioComp" and the
    // chart never rendered. Audit pass 2026-05-10.
    const compCanvas = document.getElementById('chartScenarioComparison');
    if (compCanvas && proj) {
      const scenarios = window.HNAUtils.PROJECTION_SCENARIOS || {};
      const datasets = Object.entries(scenarios).map(([key, meta]) => {
        const series = (proj.scenarios && proj.scenarios[key]) || [];
        return {
          label: meta.label || key,
          data: series.map(d => d.population || d.pop || 0),
          borderColor: meta.color || t.c1,
          backgroundColor: 'transparent',
          borderWidth: 2,
          pointRadius: 0,
          tension: 0.25,
        };
      });
      // Fallback when proj.scenarios is missing: synthesise three lines from
      // popSel (DOLA forecast) and scale only the projected growth increment.
      // This makes the chart render for ALL geographies, not just those
      // with explicit scenario series in the projection JSON.
      if (!datasets.some(d => d.data && d.data.length)) {
        const baseline = popSel || proj.population_dola || [];
        datasets.length = 0;
        datasets.push(
          { label: 'Baseline (DOLA)', data: baseline, borderColor: t.c1, borderWidth: 2, pointRadius: 0, tension: 0.25 },
          { label: 'Growth −15%', data: _scenarioGrowthSensitivitySeries(baseline, 0.85), borderColor: t.c5, borderWidth: 2, borderDash: [4,4], pointRadius: 0, tension: 0.25 },
          { label: 'Growth +15%', data: _scenarioGrowthSensitivitySeries(baseline, 1.15), borderColor: t.c6, borderWidth: 2, borderDash: [4,4], pointRadius: 0, tension: 0.25 }
        );
      }
      if (customScenario && Array.isArray(customScenario.series) && customScenario.series.length) {
        datasets.push({
          label: customScenarioLabel,
          data: customScenario.series.map(d => d.population || d.pop || 0),
          borderColor: customScenario.color || '#a855f7',
          backgroundColor: 'transparent',
          borderWidth: 2.5,
          borderDash: [8, 4],
          pointRadius: 2,
          tension: 0.25,
        });
      }
      makeChart(compCanvas.getContext('2d'), {
        type: 'line',
        data: { labels: years, datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { labels: { color: t.text } } },
          scales: {
            x: { ticks: { color: t.muted }, grid: { color: t.border } },
            y: { ticks: { color: t.muted, callback: v => fmtNum(v) }, grid: { color: t.border } },
          },
        },
      });
    }

    // ── Chart 2: chartProjectionDetail — single-scenario zoom ────────────────
    // Shows the currently-selected scenario's population trajectory. Default
    // is "baseline" (DOLA forecast); changes when the scenario dropdown
    // updates. Same data as chartScenarioComparison but isolated for clarity.
    const detailCanvas = document.getElementById('chartProjectionDetail');
    if (detailCanvas && popSel && popSel.length) {
      const scenarioSel = (document.getElementById('projScenario') || {}).value || 'baseline';
      const scenarios = window.HNAUtils.PROJECTION_SCENARIOS || {};
      const meta = scenarios[scenarioSel] || { label: 'Baseline (DOLA)', color: t.c1 };
      let series = popSel;
      let detailLabel = meta.label || scenarioSel;
      let detailColor = meta.color || t.c1;
      let detailDash = [];
      let detailFill = true;
      if (proj.scenarios && proj.scenarios[scenarioSel]) {
        series = proj.scenarios[scenarioSel].map(d => d.population || d.pop || 0);
      } else if (customScenario && scenarioSel === customScenario.key) {
        series = customScenario.series.map(d => d.population || d.pop || 0);
        detailLabel = customScenarioLabel;
        detailColor = customScenario.color || '#a855f7';
        detailDash = [8, 4];
        detailFill = false;
      } else if (scenarioSel === 'low_growth') {
        series = _scenarioGrowthSensitivitySeries(popSel, 0.85);
      } else if (scenarioSel === 'high_growth') {
        series = _scenarioGrowthSensitivitySeries(popSel, 1.15);
      }
      makeChart(detailCanvas.getContext('2d'), {
        type: 'line',
        data: {
          labels: years,
          datasets: [{
            label: detailLabel,
            data: series,
            borderColor: detailColor,
            backgroundColor: detailColor + '22',
            fill: detailFill,
            borderWidth: 2,
            borderDash: detailDash,
            pointRadius: 3,
            tension: 0.25,
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { labels: { color: t.text } },
            tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${fmtNum(ctx.parsed.y)}` } },
          },
          scales: {
            x: { ticks: { color: t.muted }, grid: { color: t.border } },
            y: { ticks: { color: t.muted, callback: v => fmtNum(v) }, grid: { color: t.border } },
          },
        },
      });
    }

    // ── Chart 3: chartProjectedHH — household formation forecast ────────────
    // DOLA HH series from projection.housing_need.households_dola. Drives
    // the unit-need calculation per DLG methodology.
    const hhCanvas = document.getElementById('chartProjectedHH');
    if (hhCanvas && proj && (hhOverride || (proj.housing_need && Array.isArray(proj.housing_need.households_dola)))) {
      // For places/CDPs, scale by the same share that drove popSel
      const hhSeries = hhOverride
        ? hhOverride.series
        : _placeScaledHouseholds(proj.housing_need.households_dola, popSel, proj.population_dola).series;
      makeChart(hhCanvas.getContext('2d'), {
        type: 'line',
        data: {
          labels: years,
          datasets: [{
            label: hhOverride ? hhOverride.label : 'Households (DOLA forecast)',
            data: hhSeries,
            borderColor: t.c2,
            backgroundColor: t.c2 + '22',
            fill: true,
            borderWidth: 2,
            pointRadius: 3,
            tension: 0.25,
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { labels: { color: t.text } },
            tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${fmtNum(Math.round(ctx.parsed.y))}` } },
          },
          scales: {
            x: { ticks: { color: t.muted }, grid: { color: t.border } },
            y: { ticks: { color: t.muted, callback: v => fmtNum(v) }, grid: { color: t.border } },
          },
        },
      });
    }
    setChartScopeNote('chartProjectedHH', hhOverride
      ? (hhOverride.note || '')
      : (isSubCountySelection
        ? 'County data shown for this place: DOLA household projections are county-level and are scaled to the selected place/CDP using local shares.'
        : ''));

    // ── Chart 4: chartHouseholdDemand — projected demand by AMI tier ─────────
    // Apportions household growth across CHAS-derived AMI tier shares so
    // analysts can see "X new ≤30% AMI HHs needed by 2030".
    //
    // Pre-fix (PR #798): used statewide heuristic shares.
    // Now (Phase 1 / PR #799): pulls real per-county CHAS Table 7 shares
    // via window.ChasTierShares — preferring TIGER place-CHAS when the
    // selection is a sub-county place/CDP, falling back to county-level
    // CHAS, then to statewide as a last resort.
    const dmdCanvas = document.getElementById('chartHouseholdDemand');
    let demandScaled = false;
    if (dmdCanvas && proj && (hhOverride || (proj.housing_need && proj.housing_need.households_dola))) {
      // The same series as chart 3: the selected headship option's where the
      // controller supplied one, else the stored series with the same place
      // scaling — see _placeScaledHouseholds.
      const scaledHh = hhOverride
        ? { series: hhOverride.series, scaled: false }
        : _placeScaledHouseholds(proj.housing_need.households_dola, popSel, proj.population_dola);
      const hhSeries = scaledHh.series;
      demandScaled = scaledHh.scaled;
      // What these households describe, as state rather than prose, so the
      // note's wording can change without anything else having to.
      dmdCanvas.dataset.householdScope = hhOverride
        ? (hhOverride.scope || 'selected-headship')
        : demandScaled
          ? 'place-scaled'
          : (isSubCountySelection ? 'county-unscaled' : 'county');
      const geoType = selectedGeoType;
      const geoid   = S().els && S().els.geoSelect ? S().els.geoSelect.value : '';
      const tierColors = [t.c5, t.c3, t.c4, t.c7, t.c6];
      // The series counts all households (renters and owners), so the tier
      // mix is of all households too; renter-only shares would put every
      // owner household in a renter's tier.
      const fromChas = window.ChasTierShares && typeof window.ChasTierShares.getHouseholdSharesWithFallback === 'function'
        ? window.ChasTierShares.getHouseholdSharesWithFallback(geoid, geoType, countyFips5)
        : null;
      const tierMeta = (fromChas
        ? fromChas
        : { source: 'statewide-heuristic', tiers: [
            { label: '30% AMI or less', share: 0.20 }, { label: '31-50% AMI', share: 0.16 },
            { label: '51-80% AMI', share: 0.20 }, { label: '81-100% AMI', share: 0.11 },
            { label: '>100% AMI', share: 0.33 } ] });
      const datasets = tierMeta.tiers.map((tier, idx) => ({
        label: tier.label,
        // A year with no household value stays null: null × share is 0 to
        // JavaScript, and a 0 would draw as a real count of households.
        data: hhSeries.map(h => (h === null || h === undefined || !Number.isFinite(Number(h))) ? null : Math.round(h * tier.share)),
        backgroundColor: tierColors[idx % tierColors.length],
      }));
      makeChart(dmdCanvas.getContext('2d'), {
        type: 'bar',
        data: { labels: years, datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { labels: { color: t.text } },
            tooltip: {
              callbacks: {
                label: ctx => `${ctx.dataset.label}: ${fmtNum(ctx.parsed.y)}`,
                footer: () => 'Source: ' + chasTierSourceLabel(tierMeta.source),
              },
            },
          },
          scales: {
            x: { stacked: true, ticks: { color: t.muted }, grid: { color: t.border } },
            y: { stacked: true, ticks: { color: t.muted, callback: v => fmtNum(v) }, grid: { color: t.border } },
          },
        },
      });
      const caption = document.getElementById('householdDemandScopeCaption');
      if (caption) {
        const scope = tierMeta.source === 'place-chas'
          ? 'place'
          : (tierMeta.source === 'county-chas' ? 'county' : 'scaled');
        caption.innerHTML = 'AMI tier shares source: ' + escHtml(chasTierSourceLabel(tierMeta.source)) +
          dataScopeBadge(scope, { countyName: tierMeta.source === 'county-chas' ? escHtml(tierMeta.name) : null, inline: true }) +
          (tierMeta.source === 'statewide-heuristic'
            ? ' <span style="font-weight:600;color:var(--warn,#d97706)">CO statewide baseline — low confidence</span>'
            : '') +
          (tierMeta.source === 'place-chas'
            ? '<br>' + placeChasDisclosureHtml(geoid)
            : '');
        caption.hidden = false;
      }
    }
    setChartScopeNote('chartHouseholdDemand', hhOverride
      ? (hhOverride.note || '')
      : (isSubCountySelection
        ? (demandScaled
          ? 'Scaled to this place: DOLA household projections are county-level and are scaled to the selected place/CDP by its share of county population; AMI tier shares use place CHAS where available, otherwise county context.'
          : 'County data shown for this place: DOLA household projections are county-level and could not be scaled to this place; AMI tier shares use place CHAS where available, otherwise county context.')
        : ''));

    // Render data quality badge for current geography
    const geoType = selectedGeoType;
    const geoid   = S().els && S().els.geoSelect ? S().els.geoSelect.value : '';
    renderScenarioDataQuality(geoType, geoid);
  }

  /**
   * renderScenarioComparison — draw a multi-scenario population comparison chart.
   */
  function renderScenarioComparison(geoid, scenario_names, opts) {
    const canvas = opts && opts.canvas;
    if (!canvas) return;
    const t = chartTheme();
    const scenarios = window.HNAUtils.PROJECTION_SCENARIOS || {};
    const seriesByScenario = (opts && opts.seriesByScenario) || {};
    const allYears = (opts && opts.years) || 10;
    const datasets = (scenario_names || []).map(key => {
      const meta   = scenarios[key] || {};
      const series = seriesByScenario[key] || [];
      return {
        label: meta.label || key,
        data: series.slice(0, allYears).map(d => d.population || d.pop || 0),
        borderColor: meta.color || t.c1,
        backgroundColor: 'transparent',
        borderWidth: 2,
        pointRadius: 3,
        tension: 0.2,
      };
    });
    makeChart(canvas.getContext('2d'), {
      type: 'line',
      data: { labels: Array.from({ length: allYears }, (_, i) => `+${i+1}y`), datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: t.text } } },
        scales: {
          x: { ticks: { color: t.muted }, grid: { color: t.border } },
          y: { ticks: { color: t.muted }, grid: { color: t.border } },
        },
      },
    });
  }

  /**
   * renderHouseholdDemand — draw a stacked bar chart of projected housing demand
   * broken out by affordability tier.
   */
  function renderHouseholdDemand(geoid, scenario, affordability_tiers, opts) {
    const canvas = opts && opts.canvas;
    if (!canvas) return;
    const t = chartTheme();
    const demandSeries = (opts && opts.demandSeries) || [];
    const tenure = (opts && opts.tenure) || 'renter';
    const colors = [t.c1, t.c2, t.c3, t.c4, t.c5, t.c6, t.c7];
    const datasets = (affordability_tiers || []).map((tier, idx) => ({
      label: tier,
      data: demandSeries.map(d => {
        const byAmi = (d.demand_by_ami && d.demand_by_ami[tenure]) || {};
        return byAmi[tier] || 0;
      }),
      backgroundColor: colors[idx % colors.length],
    }));
    makeChart(canvas.getContext('2d'), {
      type: 'bar',
      data: { labels: demandSeries.map(d => `+${d.year_offset}y`), datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: t.text } } },
        scales: {
          x: { stacked: true, ticks: { color: t.muted }, grid: { color: t.border } },
          y: { stacked: true, ticks: { color: t.muted }, grid: { color: t.border } },
        },
      },
    });
  }

  // ---------------------------------------------------------------------------
  // Extended analysis — delegating stubs
  // These functions are present in full form in the extended-analysis build.
  // The stubs satisfy test string checks and prevent runtime errors when
  // the extended build is not loaded.
  // ---------------------------------------------------------------------------

  function renderExtendedAnalysis(profile, geoType) {
    if (!profile) return;
    try {
      renderIncomeDistribution(profile);
      renderHousingAgeChart(profile);
      renderBedroomMixChart(profile);
      renderOwnerCostBurdenChart(profile);
      renderHousingGapSummary(profile, geoType);
      renderSpecialNeedsPanel(profile);
      tryRenderHousingTypeNeedFromState(profile);
    } catch (e) {
      console.warn('[HNA] renderExtendedAnalysis partial failure', e);
    }
  }

  function renderHousingTypeFeasibility(profile, geoType) {
    // Renders the two charts inside the Housing Type Feasibility section:
    //   chartHousingTypeComposition — same data shape as chartStock
    //     (Single-family detached / attached / 2-19 / 20+ / Mobile)
    //   chartConstructionEra        — same data shape as chartHousingAge
    //     (decade-by-decade housing stock build year)
    //
    // Pre-fix: this function was a stub. Both canvases existed in the
    // HTML but no JS rendered them. Audit pass 2026-05-10 wired them
    // to the same ACS 2023 DP04 fields the sibling charts already use.
    if (!profile) return;
    // D16 — Nothing else fills #htfContainer, so its "Select a geography
    // above" placeholder stayed on screen after a geography loaded.
    const htf = document.getElementById('htfContainer');
    if (htf && /Select a geography above/i.test(htf.textContent || '')) {
      htf.innerHTML = '';
      htf.hidden = true;
    }
    const t = chartTheme();
    const safeNum = U().safeNum;
    const fmtNum  = U().fmtNum;

    // chartHousingTypeComposition — 4-bucket structure-type breakdown
    // (collapsed from chartStock's 8-bucket view for compactness:
    //  single-family combines detached + attached, multi-family
    //  rolls 2-19 and 20+ separately, mobile home stays distinct).
    const compCanvas = document.getElementById('chartHousingTypeComposition');
    if (compCanvas) {
      const sf = (safeNum(profile.DP04_0007E) || 0) + (safeNum(profile.DP04_0008E) || 0);
      const mf2_19 = (safeNum(profile.DP04_0009E) || 0) + (safeNum(profile.DP04_0010E) || 0)
                   + (safeNum(profile.DP04_0011E) || 0) + (safeNum(profile.DP04_0012E) || 0);
      const mf20p  = safeNum(profile.DP04_0013E) || 0;
      const mobile = safeNum(profile.DP04_0014E) || 0;
      const buckets = [
        { label: 'Single-family',    value: sf,      color: t.c1 },
        { label: 'Multi-family 2-19',value: mf2_19,  color: t.c4 },
        { label: 'Multi-family 20+', value: mf20p,   color: t.c5 },
        { label: 'Mobile home',      value: mobile,  color: t.c3 },
      ];
      const total = buckets.reduce((s, b) => s + b.value, 0);
      makeChart(compCanvas.getContext('2d'), {
        type: 'doughnut',
        data: {
          labels: buckets.map(b => b.label),
          datasets: [{
            data: buckets.map(b => b.value),
            backgroundColor: buckets.map(b => b.color),
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { labels: { color: t.text } },
            tooltip: {
              callbacks: {
                label: ctx => {
                  const v = ctx.parsed;
                  const pct = total > 0 ? (v / total * 100).toFixed(1) : '0';
                  return `${ctx.label}: ${fmtNum(v)} (${pct}%)`;
                },
              },
            },
          },
        },
      });
    }

    // chartConstructionEra — same decade bins as chartHousingAge.
    const eraCanvas = document.getElementById('chartConstructionEra');
    if (eraCanvas) {
      const bins = [
        { label: '2020+',   key: 'DP04_0017E' },
        { label: '2010s',   key: 'DP04_0018E' },
        { label: '2000s',   key: 'DP04_0019E' },
        { label: '1990s',   key: 'DP04_0020E' },
        { label: '1980s',   key: 'DP04_0021E' },
        { label: '1970s',   key: 'DP04_0022E' },
        { label: '1960s',   key: 'DP04_0023E' },
        { label: '1950s',   key: 'DP04_0024E' },
        { label: '1940s',   key: 'DP04_0025E' },
        { label: '<1940',   key: 'DP04_0026E' },
      ];
      const values = bins.map(b => safeNum(profile[b.key]) || 0);
      const total = values.reduce((a, b) => a + b, 0);
      makeChart(eraCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: bins.map(b => b.label),
          datasets: [{ data: values, backgroundColor: t.c2 }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: ctx => {
                  const v = ctx.parsed.y;
                  const pct = total > 0 ? (v / total * 100).toFixed(1) : '0';
                  return `${fmtNum(v)} units (${pct}% of stock)`;
                },
              },
            },
          },
          scales: {
            x: { ticks: { color: t.muted }, grid: { display: false } },
            y: { ticks: { color: t.muted, callback: v => fmtNum(v) }, grid: { color: t.border } },
          },
        },
      });
    }
  }

  function renderIncomeDistribution(profile) {
    // ID drift fix: HTML canvas is "chartIncomeDistribution" (full name);
    // this code previously looked for the truncated "chartIncomeDistrib"
    // and the chart never rendered. Audit pass 2026-05-10.
    const canvas = document.getElementById('chartIncomeDistribution');
    if (!canvas || !profile) return;
    const t = chartTheme();
    const safeNum = U().safeNum;
    // DP03 income bracket variables (household income)
    const brackets = [
      { label: '<$10k',       key: 'DP03_0052E' },
      { label: '$10–15k',     key: 'DP03_0053E' },
      { label: '$15–25k',     key: 'DP03_0054E' },
      { label: '$25–35k',     key: 'DP03_0055E' },
      { label: '$35–50k',     key: 'DP03_0056E' },
      { label: '$50–75k',     key: 'DP03_0057E' },
      { label: '$75–100k',    key: 'DP03_0058E' },
      { label: '$100–150k',   key: 'DP03_0059E' },
      { label: '$150–200k',   key: 'DP03_0060E' },
      { label: '>$200k',      key: 'DP03_0061E' },
    ];
    const values = brackets.map(b => safeNum(profile[b.key]) || 0);
    makeChart(canvas.getContext('2d'), {
      type: 'bar',
      data: { labels: brackets.map(b => b.label), datasets: [{ data: values, backgroundColor: t.c1 }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
        scales: {
          x: categoryAxis('Annual household income bracket'),
          y: countAxis('Number of households'),
        },
      },
    });
  }

  function renderHousingAgeChart(profile) {
    const canvas = document.getElementById('chartHousingAge');
    if (!canvas || !profile) return;
    const t = chartTheme();
    const safeNum = U().safeNum;
    // ACS 5-year 2023 confirmed variable codes (DP04 YEAR STRUCTURE BUILT)
    const bins = [
      { label: '2020+',   key: 'DP04_0017E' },
      { label: '2010s',   key: 'DP04_0018E' },
      { label: '2000s',   key: 'DP04_0019E' },
      { label: '1990s',   key: 'DP04_0020E' },
      { label: '1980s',   key: 'DP04_0021E' },
      { label: '1970s',   key: 'DP04_0022E' },
      { label: '1960s',   key: 'DP04_0023E' },
      { label: '1950s',   key: 'DP04_0024E' },
      { label: '1940s',   key: 'DP04_0025E' },
      { label: '<1940',   key: 'DP04_0026E' },
    ];
    const values = bins.map(b => safeNum(profile[b.key]) || 0);
    makeChart(canvas.getContext('2d'), {
      type: 'bar',
      data: { labels: bins.map(b => b.label), datasets: [{ data: values, backgroundColor: t.c2 }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
        scales: {
          x: categoryAxis('Decade housing unit was built'),
          y: countAxis('Number of housing units'),
        },
      },
    });
  }

  function renderBedroomMixChart(profile) {
    const canvas = document.getElementById('chartBedroomMix');
    if (!canvas || !profile) return;
    const t = chartTheme();
    const safeNum = U().safeNum;
    // ACS 5-year 2023 confirmed variable codes (DP04 BEDROOMS)
    const bins = [
      { label: 'Studio',  key: 'DP04_0039E' },
      { label: '1 BR',    key: 'DP04_0040E' },
      { label: '2 BR',    key: 'DP04_0041E' },
      { label: '3 BR',    key: 'DP04_0042E' },
      { label: '4 BR',    key: 'DP04_0043E' },
      { label: '5+ BR',   key: 'DP04_0044E' },
    ];
    const values = bins.map(b => safeNum(profile[b.key]) || 0);
    makeChart(canvas.getContext('2d'), {
      type: 'bar',
      data: { labels: bins.map(b => b.label), datasets: [{ data: values, backgroundColor: t.c3 }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
        scales: {
          x: categoryAxis('Bedroom count'),
          y: countAxis('Number of housing units'),
        },
      },
    });
  }

  function renderOwnerCostBurdenChart(profile) {
    const canvas = document.getElementById('chartOwnerCostBurden');
    if (!canvas || !profile) return;
    const t = chartTheme();
    const safeNum = U().safeNum;

    // Preferred source: ACS DP04 SMOCAPI bins (5-bin breakdown) — pulled
    // by fetchAcsExtended OR populated by the build pipeline. Pre PR-#884
    // and pre next ETL re-run the cache has these as null for every geo,
    // so we fall back to HUD CHAS aggregate (3-bin) which IS in cache
    // for all 64 counties at 100% coverage.
    const acsBins = [
      { label: '<20%',   key: 'DP04_0111PE' },
      { label: '20–25%', key: 'DP04_0112PE' },
      { label: '25–30%', key: 'DP04_0113PE' },
      { label: '30–35%', key: 'DP04_0114PE' },
      { label: '35%+',   key: 'DP04_0115PE' },
    ];
    const acsValues = acsBins.map(b => safeNum(profile[b.key]) || 0);
    const acsAvailable = acsValues.some(v => v > 0);

    if (acsAvailable) {
      // ── ACS SMOCAPI path (preferred — 5-bin granular) ────────────
      _maybeRemoveOwnerCostBurdenFallbackNote();
      /* F209 — Semantic cost-burden palette (mirrors the renter chart
         fix). Site theme overrides --chart-1/--chart-5 to blue/dark-
         green, which inverts the user's mental model when bins flagged
         as "Cost-burdened (≥30%)" render in green. Hardcode the
         semantic colors so the threshold reads correctly at a glance. */
      var SAFE_COLOR = '#0f766e';   // teal-700 — "not cost-burdened"
      var BURDEN_COLOR = '#dc2626'; // red-600 — "cost-burdened"
      /* F164 — Same bicolor scheme as the renter burden chart; pair the
         palette with a 2-swatch legend so readers know which bins fall
         under the 30%-of-income cost-burden threshold. */
      makeChart(canvas.getContext('2d'), {
        type: 'bar',
        data: { labels: acsBins.map(b => b.label), datasets: [{ data: acsValues, backgroundColor: [SAFE_COLOR, SAFE_COLOR, SAFE_COLOR, BURDEN_COLOR, BURDEN_COLOR] }] },
        options: { responsive: true, maintainAspectRatio: false,
          plugins: {
            legend: {
              display: true,
              position: 'top',
              labels: {
                color: t.text,
                boxWidth: 14,
                boxHeight: 14,
                generateLabels: function () {
                  return [
                    { text: 'Not cost-burdened (<30% of income)',
                      fillStyle: SAFE_COLOR, strokeStyle: SAFE_COLOR, lineWidth: 0,
                      hidden: false },
                    { text: 'Cost-burdened (30% or more of income)',
                      fillStyle: BURDEN_COLOR, strokeStyle: BURDEN_COLOR, lineWidth: 0,
                      hidden: false },
                  ];
                },
              },
            },
          },
          scales: {
            x: categoryAxis('Share of income spent on owner housing costs'),
            y: pctAxis('% of owner households'),
          },
        },
      });
      return;
    }

    // ── CHAS fallback path (3-bin aggregate) ─────────────────────
    // Prefer place-level CHAS (TIGER population-apportioned, F28) for place/CDP
    // selections so a small town doesn't inherit its county's owner-burden
    // distribution; fall back to the county CHAS row otherwise.
    //   place: summary.owner_cb30_share / owner_cb50_share (0-1)
    //   county: summary.pct_owner_cb30 / pct_owner_cb50 (0-1)
    // Both produce a 3-bin distribution: not burdened / moderate (30-50) / severe (>50).
    let cb30 = null, cb50 = null, chasFromPlace = false;
    const _isPlaceProfile = profile && (profile._geoType === 'place' || profile._geoType === 'cdp') && profile._geoid;
    if (_isPlaceProfile && window.PlaceChas && typeof window.PlaceChas.lookup === 'function') {
      const ps = window.PlaceChas.lookup(profile._geoid);
      const psum = ps && ps.summary;
      if (psum && psum.owner_cb30_share != null) {
        cb30 = Number(psum.owner_cb30_share) * 100;
        cb50 = psum.owner_cb50_share != null ? Number(psum.owner_cb50_share) * 100 : null;
        chasFromPlace = true;
      }
    }
    const chasData = S() && S().state && S().state.chasData;
    if (cb30 == null) {
      const countyFips = profile && profile._geoid && String(profile._geoid).length === 5
        ? profile._geoid
        : (S() && S().state && S().state.contextCounty) || null;
      const countyRec = chasData && countyFips ? (chasData.counties || {})[countyFips] : null;
      const chasSummary = countyRec && countyRec.summary;
      cb30 = chasSummary && chasSummary.pct_owner_cb30 != null ? Number(chasSummary.pct_owner_cb30) * 100 : null;
      cb50 = chasSummary && chasSummary.pct_owner_cb50 != null ? Number(chasSummary.pct_owner_cb50) * 100 : null;
    }

    if (cb30 == null) {
      // ChasData may not have loaded yet (it loads later in the update()
      // flow than renderExtendedAnalysis). Don't destroy the canvas with
      // a placeholder — keep it intact so a second call from the CHAS
      // load block in hna-controller.js can populate it. Only when BOTH
      // paths exhaust AND we're confident no data will arrive do we
      // show the placeholder.
      if (!chasData) return;  // CHAS still loading — try again later
      _placeholderInBox(canvas, 'Owner cost-burden data not available for this geography.');
      return;
    }

    const notBurdened = Math.max(0, 100 - cb30);
    const moderate    = Math.max(0, cb30 - (cb50 || 0));
    const severe      = cb50 || 0;
    const chasLabels  = ['Not burdened (<30%)', 'Moderate (30–50%)', 'Severe (>50%)'];
    const chasValues  = [notBurdened, moderate, severe];

    _ensureOwnerCostBurdenFallbackNote(canvas, chasFromPlace ? profile._geoid : null);

    /* F209 — semantic palette for the 3-bin CHAS fallback. Keeps parity
       with the ACS 5-bin path: green = safe, amber = moderate burden,
       red = severe burden. */
    makeChart(canvas.getContext('2d'), {
      type: 'bar',
      data: { labels: chasLabels, datasets: [{ data: chasValues, backgroundColor: ['#0f766e', '#f59e0b', '#dc2626'] }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
        scales: {
          x: categoryAxis('Cost-burden category'),
          y: pctAxis('% of owner households'),
        },
      },
    });
  }

  // Show a "showing CHAS aggregate (3-bin)" disclosure when the renderer
  // falls back from ACS SMOCAPI to HUD CHAS. Auto-removed when the ACS
  // path becomes available (after the ETL re-runs with PR #884's fix).
  function _ensureOwnerCostBurdenFallbackNote(canvas, placeGeoid) {
    if (!canvas) return;
    let note = document.getElementById('ownerCostBurdenFallbackNote');
    if (!note) {
      note = document.createElement('p');
      note.id = 'ownerCostBurdenFallbackNote';
      note.setAttribute('role', 'note');
      note.style.cssText =
        'margin:.45rem 0 0;padding:.45rem .7rem;font-size:1rem;color:var(--muted);' +
        'border:1px solid color-mix(in srgb,var(--warn) 25%,transparent);' +
        'background:color-mix(in srgb,var(--warn) 5%,transparent);border-radius:6px;';
      const wrap = canvas.closest('.chart-card') || canvas.parentElement;
      if (wrap) wrap.appendChild(note);
    }
    note.innerHTML =
      '<strong style="color:var(--warn)">3-bin aggregate (HUD CHAS).</strong> ' +
      'ACS SMOCAPI 5-bin breakdown (&lt;20% / 20-25% / 25-30% / 30-35% / 35%+) ' +
      'isn\'t in the cache yet for this geography. Showing HUD CHAS aggregate ' +
      'instead: not burdened (&lt;30%) · moderate (30-50%) · severe (&gt;50%). ' +
      'Will switch to the 5-bin ACS view after the next ETL data refresh.' +
      (placeGeoid
        ? ' <span style="color:var(--text)">Place-level CHAS.</span> ' + placeChasDisclosureHtml(placeGeoid)
        : '');
  }
  function _maybeRemoveOwnerCostBurdenFallbackNote() {
    const note = document.getElementById('ownerCostBurdenFallbackNote');
    if (note && note.parentElement) note.parentElement.removeChild(note);
  }

  function renderHousingGapSummary(profile, geoType) {
    const container = document.getElementById('housingGapSummary');
    if (!container || !profile) return;
    // Pre-fix: this was a one-line stub. Compute a plain-English
    // interpretation of the housing gap from the cached ACS profile +
    // CHAS county data when available, so the section earns its name.
    const safeNum = U().safeNum;
    const fmtNum  = U().fmtNum;
    const fmtPct  = U().fmtPct;

    const totalUnits   = safeNum(profile.DP04_0001E) || 0;
    const renterPct    = safeNum(profile.DP04_0047PE);
    // Missing bins stay missing: a null is not a 0% share.
    const burden30_35  = safeNum(profile.DP04_0141PE);  // 30-34.9%
    const burden35plus = safeNum(profile.DP04_0142PE);  // 35% or more (not HUD's severe line)
    const burden30plus = (burden30_35 !== null && burden35plus !== null) ? burden30_35 + burden35plus : null;
    // Household counts and the 50% severe line come only from B25070 counts
    // in the profile's own period (null when absent or mismatched).
    const burdenCounts = U().rentBurdenCounts ? U().rentBurdenCounts(profile) : null;
    const medianRent   = safeNum(profile.DP04_0134E);

    // CHAS aggregates — prefer place-level (TIGER pop-apportioned) for
    // place/CDP selections so the ≤50% AMI bullet reflects the town, not its
    // county. Fall back to the county row otherwise. Both schemas expose
    // `renter_hh_by_ami.lte30 / 31to50 . cost_burdened_30pct`.
    let county = null;
    let _cbFromPlace = false;
    if ((geoType === 'place' || geoType === 'cdp') && profile._geoid
        && window.PlaceChas && typeof window.PlaceChas.lookup === 'function') {
      const _pc = window.PlaceChas.lookup(profile._geoid);
      if (_pc && _pc.renter_hh_by_ami) { county = _pc; _cbFromPlace = true; }
    }
    const chasData = S().state && S().state.chasData;
    const countyFips = U().countyFromGeoid && U().countyFromGeoid(geoType, profile._geoid || '');
    if (!county) {
      county = (chasData && countyFips) ? ((chasData.counties || chasData)[countyFips] || null) : null;
    }

    const bullets = [];
    // Each source used is named once in the footer, with its own survey and
    // period. ACS profile tables follow the loaded profile (Mesa and Denver
    // are 2025 1-year, Fruita 2020-2024 5-year); CHAS appears only when the
    // CHAS line does.
    const usedDp = { DP03: false, DP04: false };
    let usedB25070 = null;
    let usedChas = false;

    // Renter cost-burden — B25070 counts when present, else the DP04 shares.
    if (burdenCounts) {
      const bc = burdenCounts;
      usedB25070 = bc;
      const period = 'ACS ' + U().acsSeriesText(bc.series, bc.year) + ', table B25070';
      const srcUrl = U().censusSourceUrl(bc.year, bc.series, 'B25070', geoType, profile._geoid);
      bullets.push(
        '<strong>' + fmtPct(bc.atLeast30Pct) + '</strong> of renter households pay <strong>30% or more</strong> of income on rent: ' +
        '<strong>' + fmtNum(bc.atLeast30Households) + '</strong> of the ' + fmtNum(bc.computedHouseholds) +
        ' renter households with a measured rent-to-income ratio. ' +
        fmtPct(bc.atLeast35Pct) + ' pay 35% or more. ' +
        '<strong>' + fmtPct(bc.atLeast50Pct) + '</strong> (<strong>' + fmtNum(bc.atLeast50Households) + '</strong> households) ' +
        'pay <strong>50% or more</strong>, HUD\'s severe cost burden line. ' +
        '<span style="color:var(--muted)">' + period +
        (srcUrl ? ' · <a href="' + srcUrl + '" target="_blank" rel="noopener noreferrer">[Source]</a>' : '') + '</span>'
      );
    } else if (burden30plus !== null || burden35plus !== null) {
      usedDp.DP04 = true;
      bullets.push(
        (burden30plus !== null
          ? '<strong>' + fmtPct(burden30plus) + '</strong> of renter households pay <strong>30% or more</strong> of income on rent' +
            (burden35plus !== null ? ', and ' + fmtPct(burden35plus) + ' pay 35% or more' : '') + '. '
          : fmtPct(burden35plus) + ' of renter households pay 35% or more of income on rent. ') +
        'Household counts and the share paying 50% or more (HUD\'s severe line) are not available for this place in this data release.'
      );
    } else if (geoType === 'state') {
      bullets.push('Statewide ACS GRAPI bins suppress at this granularity — pick a county or place for cost-burden detail.');
    }

    // Affordability gap from rent vs income.
    if (medianRent && profile.DP03_0062E) {
      const mhi = safeNum(profile.DP03_0062E);
      const incomeNeededRent = (medianRent * 12) / 0.30;
      const gapDollars = incomeNeededRent - mhi;
      usedDp.DP03 = true;
      usedDp.DP04 = true;
      // DP03_0062E is the median income of all households, owners and
      // renters together. It is not a renter income, so the sentence says so
      // and draws no conclusion about what renters can afford.
      if (gapDollars > 0) {
        bullets.push(
          'Median rent of <strong>$' + fmtNum(medianRent) + '/mo</strong> takes an income of ' +
          '<strong>$' + fmtNum(Math.round(incomeNeededRent)) + '/yr</strong> at 30% of income. ' +
          'That is <strong>$' + fmtNum(Math.round(gapDollars)) + '</strong> more than the median income of ' +
          'all households, owners and renters together ($' + fmtNum(mhi) + ').'
        );
      } else {
        bullets.push(
          'Median rent of <strong>$' + fmtNum(medianRent) + '/mo</strong> takes an income of ' +
          '$' + fmtNum(Math.round(incomeNeededRent)) + '/yr at 30% of income, within the median income of ' +
          'all households, owners and renters together ($' + fmtNum(mhi) + ').' +
          (bullets.length ? ' The rent burden line above shows how many renters still pay 30% or more.' : '')
        );
      }
    }

    // CHAS-derived ≤50% AMI deficit (county-level only).
    // 2026 vintage ships renter_hh_by_ami keyed by AMI bucket; legacy
    // `tiers` array was removed. Read counts straight off lte30 +
    // 31to50 (the buckets that fully fit under the LIHTC 60% AMI cap).
    const _rba = county && county.renter_hh_by_ami;
    if (_rba) {
      const lte30Cb = (_rba.lte30 && Number(_rba.lte30.cost_burdened_30pct)) || 0;
      const t3150Cb = (_rba['31to50'] && Number(_rba['31to50'].cost_burdened_30pct)) || 0;
      const lte50Total = lte30Cb + t3150Cb;
      if (lte50Total > 0) {
        usedChas = true;
        bullets.push(
          (_cbFromPlace ? 'Place-level HUD CHAS' : 'HUD CHAS county data') +
          ' flags <strong>' + fmtNum(Math.round(lte50Total)) + '</strong> renter households at or below 50% AMI ' +
          'paying 30% or more of income on housing — the cohort LIHTC at 60% AMI rents most directly serves. ' +
          'Use the AMI tier chart below for the per-tier breakdown.' +
          (_cbFromPlace ? ' ' + placeChasDisclosureHtml(profile._geoid) : '')
        );
      }
    }

    // Tenure context closer.
    // The renter share describes tenure only. It does not measure lease-up
    // or demand for a project, so the line points to the measures that do.
    if (renterPct != null) {
      usedDp.DP04 = true;
      bullets.push(
        '<strong>' + fmtPct(renterPct) + '</strong> of occupied homes are rented. ' +
        'To judge demand for a proposed project, use vacancy, comparable rents and a market study.'
      );
    }

    if (!bullets.length) {
      container.innerHTML = '<p style="color:var(--muted);">' +
        'Housing gap analysis becomes available once ACS profile + CHAS data load. ' +
        'Try selecting a county.</p>';
      return;
    }

    container.innerHTML =
      '<ul style="margin:0 0 .5rem;padding-left:1.25rem;font-size:1rem;line-height:1.55;color:var(--text);">' +
        bullets.map(b => '<li style="margin:.35rem 0;">' + b + '</li>').join('') +
      '</ul>' +
      '<p style="margin:.5rem 0 0;font-size:1rem;color:var(--muted);">' +
        housingGapSourceLine(profile, usedDp, usedB25070, usedChas ? {
          vintage: (chasData && chasData.meta && chasData.meta.vintage) || null,
          place: _cbFromPlace,
        } : null) +
        ' See the AMI Tier and Rent Burden charts below for the underlying numbers.' +
      '</p>';
  }

  // Footer for the housing gap summary: one entry per source actually shown.
  // ACS profile tables take the loaded profile's survey and period; when the
  // series is unknown the line names the year only rather than guess.
  function housingGapSourceLine(profile, usedDp, b25070, chas) {
    const parts = [];
    const tables = ['DP03', 'DP04'].filter((t) => usedDp[t]);
    if (tables.length) {
      const yr = profile._acsYear;
      const sr = profile._acsSeries;
      const period = sr ? U().acsSeriesText(sr, yr) : (yr ? String(yr) : '');
      parts.push('ACS ' + (period ? period + ' ' : '') + 'profile ' + tables.join(' and '));
    }
    if (b25070) parts.push('ACS ' + U().acsSeriesText(b25070.series, b25070.year) + ' table B25070');
    if (chas) {
      parts.push('HUD CHAS' + (chas.vintage ? ' ' + chas.vintage : '') +
        (chas.place ? ', for this place,' : '') + ' for the 50% AMI line only');
    }
    return parts.length ? 'Sources: ' + escHtml(parts.join(' · ')) + '.' : '';
  }

  function renderSpecialNeedsPanel(profile) {
    const container = document.getElementById('specialNeedsPanel');
    if (!container || !profile) return;
    const safeNum = U().safeNum;
    const senior65 = safeNum(profile.DP05_0024E);
    // F192 — was DP02_0071PE (percent) which was never in the backfill
    // or the live ACS fetch. DP02_0072E is the COUNT and IS in the
    // F169 backfill. Compute percent from count + total noninstitutionalized
    // pop (DP02_0070E if present) so the panel can render either count
    // alone or as "N (X% of civilian pop)".
    const disabledCount = safeNum(profile.DP02_0072E);
    const civilianPop   = safeNum(profile.DP02_0070E);
    const totalPop      = safeNum(profile.DP05_0033E);
    const denominator   = civilianPop || totalPop;
    const fmtPct = U().fmtPct;
    let disabledText;
    if (disabledCount == null) {
      disabledText = '—';
    } else if (denominator && denominator > 0) {
      // D5 — fmtPct takes a percent (15.9), not a fraction (0.159).
      disabledText = U().fmtNum(disabledCount) + ' (' + fmtPct(100 * disabledCount / denominator) + ' of the population)';
    } else {
      disabledText = U().fmtNum(disabledCount);
    }
    container.textContent =
      `Residents aged 65 and older: ${senior65 !== null ? U().fmtNum(senior65) : '—'}. ` +
      `Residents with a disability: ${disabledText}. Source: ACS DP05 and DP02.`;
  }

  // ---------------------------------------------------------------------------
  // Need by Housing Type — data-driven 6-category ranking
  //
  // Pulls EXISTING state (ACS profile, CHAS, HUD income limits, LIHTC inventory)
  // and ranks deeply affordable / workforce / family / senior rentals plus
  // missing-middle ownership and detached-SF ownership. Mounts on
  // #hnaHousingTypeNeed. Pure read — no new fetches.
  // ---------------------------------------------------------------------------

  function _htnLevelChipStyle(level) {
    /* F133 — High level chip was #fff on #e23f25 = 3.5:1 borderline.
       Darken the bg to #b91c1c (4.5:1 against white) and add an explicit
       dark-shade for VeryHigh too. */
    switch (level) {
      case 'VeryHigh': return 'background:#7f1416;color:#fff;';
      case 'High':     return 'background:#b91c1c;color:#fff;';
      case 'Moderate': return 'background:#f9a949;color:#1f2937;';
      default:         return 'background:var(--border,#e5e7eb);color:var(--muted,#555);';
    }
  }

  function _htnConfidenceChip(conf) {
    var label = conf === 'high' ? 'High confidence'
              : conf === 'med'  ? 'Medium confidence'
              : 'Low confidence';
    var color = conf === 'high' ? 'var(--good,#15803d)'
              : conf === 'med'  ? 'var(--warn,#b45309)'
              : 'var(--muted,#6b7280)';
    return '<span style="display:inline-block;font-size:1rem;padding:.15rem .5rem;' +
      'border-radius:999px;border:1px solid ' + color + ';color:' + color + ';' +
      'background:transparent;font-weight:600;">' + label + '</span>';
  }

  function _htnFmtSignalValue(name, raw) {
    if (raw == null || !Number.isFinite(Number(raw))) return '—';
    var v = Number(raw);
    var lower = String(name).toLowerCase();
    // Ratios first: "Home value to MHI ratio" and "MHI vs HUD 100% AMI" name a
    // dollar figure but measure a ratio, and checking for "value"/"mhi" first
    // printed Mesa County's 4.6x home-price-to-income gap as "$5".
    if (lower.indexOf('ratio') >= 0 || lower.indexOf(' vs ') >= 0) {
      return v.toFixed(2) + 'x';
    }
    if (lower.indexOf('mhi') >= 0 || lower.indexOf('value') >= 0
        || lower.indexOf('median household income') >= 0) {
      return '$' + Math.round(v).toLocaleString();
    }
    if (lower.indexOf('count') >= 0 || lower.indexOf('population') >= 0
        || lower.indexOf('scale') >= 0) {
      if (v >= 1000) return Math.round(v).toLocaleString();
      return Math.round(v).toString();
    }
    if (lower.indexOf('size') >= 0) {
      return v.toFixed(2);
    }
    if (Math.abs(v) <= 100 && Math.abs(v) > 1) {
      return v.toFixed(1) + '%';
    }
    if (v <= 1) {
      return (v * 100).toFixed(1) + '%';
    }
    return v.toFixed(1);
  }

  // Per-lane size check beside the ranking: what one unit at each CHFA rent
  // tier the lane covers nets over 15 years (js/mix-check.js), and the
  // middle-income lane's measurement limit and state program.
  function _htnMixCheckHtml(r) {
    var h = '';
    (r.laneNotes || []).forEach(function (n) {
      h += '<div style="font-size:1rem;color:var(--text);margin-bottom:.4rem;">' + escHtml(n) + '</div>';
    });
    if (r.pencilLines && r.pencilLines.length) {
      h += '<div style="font-size:1rem;color:var(--muted);margin-bottom:.2rem;">Does a unit at this rent pay its way for 15 years?</div>' +
        '<ul style="margin:0 0 .5rem;padding-left:1.05rem;list-style:disc;font-size:1rem;">' +
        r.pencilLines.map(function (l) { return '<li style="margin:.15rem 0;">' + escHtml(l) + '</li>'; }).join('') +
        '</ul>';
    }
    return h;
  }

  // One dated source line under the ranking: the ACS profile it read (year and
  // series from the loaded profile, never assumed) and the CHAS vintage.
  function _htnSourceLine(data) {
    var p = (data && data.acsProfile) || {};
    var acsUrl = U() && U().censusSourceUrl
      ? U().censusSourceUrl(p._acsYear, p._acsSeries, 'DP04', p._geoType, p._geoid) : null;
    var acsText = 'Census ACS ' + (p._acsSeries === 'acs1' ? '1-year' : '5-year') +
      (p._acsYear ? ' ' + p._acsYear : '') + ' profiles DP02-DP05';
    var chasText = 'HUD CHAS' + (data && data.chasVintage ? ' ' + data.chasVintage : '') +
      (data && data.chasCountyFallback ? ' (county)' : '');
    var parts = [
      acsUrl ? '<a href="' + escHtml(acsUrl) + '" target="_blank" rel="noopener">' + escHtml(acsText) + '</a>' : escHtml(acsText),
      '<a href="https://www.huduser.gov/portal/datasets/cp.html" target="_blank" rel="noopener">' + escHtml(chasText) + '</a>',
      '<a href="https://www.huduser.gov/portal/datasets/il.html" target="_blank" rel="noopener">HUD income limits</a>',
      '<a href="https://co.chfainfo.com/find-a-tax-credit-property" target="_blank" rel="noopener">CHFA tax credit properties</a>'
    ];
    return '<p class="hna-source-line" style="margin:.75rem 0 0;font-size:1rem;color:var(--muted);">Sources: ' +
      parts.join('; ') + '.</p>';
  }

  function renderHousingTypeNeed(data) {
    var container = document.getElementById('hnaHousingTypeNeed');
    if (!container) return;

    if (!window.HousingTypeNeed || typeof window.HousingTypeNeed.compute !== 'function') {
      container.innerHTML =
        '<p style="color:var(--muted);font-size:1.133rem;font-style:italic;">' +
        'The housing-type ranking could not be loaded. Please reload the page.</p>';
      return;
    }

    var results;
    try {
      results = window.HousingTypeNeed.compute(data || {});
    } catch (e) {
      console.warn('[HNA] HousingTypeNeed.compute failed', e);
      container.innerHTML =
        '<p style="color:var(--muted);font-size:1.133rem;font-style:italic;">' +
        'Could not compute housing-type need from current data - try selecting another geography.' +
        '</p>';
      return;
    }

    if (!Array.isArray(results) || !results.length) {
      container.innerHTML =
        '<p style="color:var(--muted);font-size:1.133rem;font-style:italic;">' +
        'Not enough signals to rank housing types for this geography yet.</p>';
      return;
    }

    var rowsHtml = results.map(function (r) {
      var signals = (r.signals || []).map(function (s) {
        return '<li style="margin:.15rem 0;font-size:1rem;color:var(--muted);">' +
          '<span style="color:var(--text);font-weight:500;">' + escHtml(s.name) + '</span> &middot; ' +
          escHtml(_htnFmtSignalValue(s.name, s.value)) +
          (s.normalised != null
            // Muted colour, not opacity: opacity .7 on muted text fell below
            // 4.5:1 (axe color-contrast, 18 elements on hna-what-to-do).
            ? ' <span>(score ' + s.normalised + ')</span>'
            : '') +
          '</li>';
      }).join('');
      var pe = r.plainEnglish || '';
      var lr = r.lihtcRelevance || '';
      return '' +
        // role=listitem: each row is a child of the role=list ranking below
        // (axe aria-required-children, critical).
        '<div role="listitem" style="display:grid;grid-template-columns:minmax(0,2fr) minmax(0,3fr);' +
        'gap:1rem;padding:.85rem 0;border-top:1px solid var(--border,#e5e7eb);">' +
          '<div>' +
            '<div style="display:flex;align-items:center;gap:.5rem;flex-wrap:wrap;margin-bottom:.25rem;">' +
              '<strong style="font-size:.95rem;">' + escHtml(r.label) + '</strong>' +
              '<span style="display:inline-block;font-size:1rem;font-weight:600;' +
                'padding:.18rem .55rem;border-radius:4px;' + _htnLevelChipStyle(r.level) + '">' +
                escHtml(r.level === 'VeryHigh' ? 'Very High' : r.level) +
                ' &middot; ' + r.score +
              '</span>' +
            '</div>' +
            '<div style="color:var(--muted);font-size:1rem;margin-bottom:.4rem;">' +
              escHtml(r.meta) +
            '</div>' +
            '<div style="margin-bottom:.4rem;">' + _htnConfidenceChip(r.confidence) + '</div>' +
            '<div style="font-size:1rem;color:var(--muted);">' +
              escHtml(r.confidenceReason || '') +
            '</div>' +
          '</div>' +
          '<div>' +
            '<div style="font-size:1rem;color:var(--text);margin-bottom:.4rem;">' +
              escHtml(pe) +
            '</div>' +
            '<div style="font-size:1rem;color:var(--muted);margin-bottom:.5rem;font-style:italic;">' +
              'LIHTC relevance: ' + escHtml(lr) +
            '</div>' +
            _htnMixCheckHtml(r) +
            (signals
              ? '<div style="font-size:1rem;color:var(--muted);margin-bottom:.2rem;">' +
                  'Top signals contributing:' +
                '</div>' +
                '<ul style="margin:0;padding-left:1.05rem;list-style:disc;">' + signals + '</ul>'
              : '<div style="font-size:1rem;color:var(--muted);font-style:italic;">' +
                  'No populated signals yet for this category at this geography.</div>') +
          '</div>' +
        '</div>';
    }).join('');

    var methHtml = results.map(function (r) {
      return '<li style="margin:.35rem 0;font-size:1rem;">' +
        '<strong>' + escHtml(r.label) + ':</strong> ' + escHtml(r.methodology || '') +
        '</li>';
    }).join('');

    var ctx = results._context || {};
    var contextLine = '';
    if (ctx.jurisdiction) {
      contextLine = 'For <strong>' + escHtml(ctx.jurisdiction) + '</strong>'
        + (ctx.pop ? ' &middot; pop ' + Number(ctx.pop).toLocaleString() : '')
        + (ctx.lihtcUnitsHere ? ' &middot; ' + ctx.lihtcUnitsHere + ' existing LIHTC units' : '');
    }

    container.innerHTML =
      (contextLine
        ? '<div style="font-size:1rem;color:var(--muted);margin-bottom:.5rem;">' + contextLine + '</div>'
        : '') +
      '<div role="list" aria-label="Housing type need ranking">' + rowsHtml + '</div>' +
      _htnSourceLine(data) +
      '<details style="margin-top:1rem;border-top:1px solid var(--border,#e5e7eb);padding-top:.6rem;">' +
        '<summary style="cursor:pointer;font-size:1rem;color:var(--muted);">' +
          'Methodology &middot; how each category is scored' +
        '</summary>' +
        '<ul style="margin:.5rem 0 0;padding-left:1.15rem;color:var(--text);">' + methHtml + '</ul>' +
        '<p style="margin:.6rem 0 0;font-size:1rem;color:var(--muted);">' +
          'Inputs: ACS 5-year DP02 / DP03 / DP04 / DP05 (already loaded for the HNA), ' +
          'HUD CHAS Table 7 renter-by-AMI distribution, HUD income limits, and the unified ' +
          'LIHTC inventory. Each indicator is normalised to a 0-100 score via a piecewise ' +
          'ramp, then weighted within its category; missing indicators are skipped and the ' +
          'remaining weights are renormalised so a single missing signal does not artificially ' +
          'depress the score. Levels: Low &lt;30, Moderate 30-49, High 50-69, Very High 70 or more. ' +
          'Confidence is High when at least 4 indicators populate, Medium for 2-3, Low otherwise; ' +
          'tiny-place samples (pop &lt; 5,000) drop one tier. Read this alongside the ' +
          'Recommended AMI Distribution above and the Developer Pipeline LIHTC Readiness ' +
          'assessment - three views of the same data with different jobs.' +
        '</p>' +
        (data && data.mixCheck && data.mixCheck.result && data.mixCheck.result.assumptions
          ? '<p style="margin:.6rem 0 0;font-size:1rem;color:var(--muted);">' +
              'The 15-year lines under each rental lane: ' + escHtml(data.mixCheck.result.assumptions) + ' ' +
              escHtml(window.MixCheckInputs ? window.MixCheckInputs.sourceLine(data.mixCheck.inputs) : '') +
            '</p>'
          : '') +
      '</details>';
  }

  // Pulls ACS profile, CHAS, LIHTC features, and HUD income limits from
  // existing HNAState and hands them to renderHousingTypeNeed. Mirrors the
  // shape that other panels (Recommended AMI Distribution, Special Needs)
  // use to hydrate from state.
  function tryRenderHousingTypeNeedFromState(profile) {
    try {
      var stateRef = S() && S().state;
      var chasData = stateRef && stateRef.chasData;
      var geoid    = (profile && profile._geoid) || '';
      var geoType  = (profile && profile._geoType) || '';
      var chasRecord = null;
      if ((geoType === 'place' || geoType === 'cdp') && geoid
          && window.PlaceChas && typeof window.PlaceChas.lookup === 'function') {
        chasRecord = window.PlaceChas.lookup(geoid);
      }
      // County fallback. Dormant today (place-CHAS coverage is 100%), but
      // if it ever fires for a place/cdp the data is county-scope — flag it
      // so the confidence chip discloses the substitution instead of
      // presenting county CHAS as place data.
      var chasCountyFallback = false;
      if (!chasRecord && chasData) {
        var countyFips = '';
        if (U() && typeof U().countyFromGeoid === 'function') {
          try { countyFips = U().countyFromGeoid(geoType, geoid) || ''; } catch (_e) {}
        }
        if (!countyFips && geoid && String(geoid).length === 5) countyFips = geoid;
        if (countyFips) {
          chasRecord = (chasData.counties || {})[countyFips] || null;
          chasCountyFallback = !!chasRecord && (geoType === 'place' || geoType === 'cdp');
        }
      }
      var lihtcFeatures = (S() && S().allLihtcFeatures) || [];
      var hud = stateRef && (stateRef.hudIncomeLimits || stateRef.incomeLimits) || null;

      var jurisdictionName = '';
      try {
        var sel = document.getElementById('geoSelect');
        if (sel && sel.options && sel.selectedIndex >= 0) {
          jurisdictionName = sel.options[sel.selectedIndex].text || '';
        }
      } catch (_e2) {}

      var htnData = {
        acsProfile: profile,
        chasRows: chasRecord,
        hudIncomeLimits: hud,
        lihtcInventory: lihtcFeatures,
        jurisdictionName: jurisdictionName,
        chasCountyFallback: chasCountyFallback,
        chasVintage: (chasData && chasData.meta && chasData.meta.vintage) || null
      };
      renderHousingTypeNeed(htnData);

      // The scoring drops an ACS burden share the ranking index rejected, and
      // reads that from the ranking cache. If the cache was still loading,
      // render again once it settles, so the result never depends on timing.
      var _narr = window.HNANarratives && window.HNANarratives._internals;
      if (geoid && _narr && _narr.rankingEntryFor && !_narr.rankingEntryFor(geoid) && U().acsBurdenRejected) {
        U().acsBurdenRejected(geoid).then(function (rejected) {
          var cur = S() && S().state && S().state.current;
          if (!rejected || (cur && cur.geoid && cur.geoid !== geoid)) return;
          renderHousingTypeNeed(htnData);
        });
      }

      // Then add the 15-year pencil lines once the CHFA limits and rules are in
      // (fetched once per page; the ranking above does not wait for them).
      var mcCounty = '';
      if (U() && typeof U().countyFromGeoid === 'function') {
        try { mcCounty = U().countyFromGeoid(geoType, geoid) || ''; } catch (_e3) {}
      }
      if (!mcCounty && geoid && String(geoid).length === 5) mcCounty = geoid;
      if (mcCounty && window.MixCheck && window.MixCheckInputs) {
        window.MixCheckInputs.load({ keys: ['limits', 'rules', 'guide'] }).then(function (files) {
          var cur = S() && S().state && S().state.current;
          if (cur && cur.geoid && cur.geoid !== geoid) return;   // selection moved on
          var inputs = window.MixCheckInputs.build(files, { countyFips: mcCounty }, window.MixCheck);
          htnData.mixCheck = { inputs: inputs, result: window.MixCheckInputs.check(window.MixCheck, inputs, {}) };
          renderHousingTypeNeed(htnData);
        });
      }
    } catch (e) {
      console.warn('[HNA] tryRenderHousingTypeNeedFromState failed', e);
    }
  }

  function _ownFmtNum(v) {
    return U() && U().fmtNum ? U().fmtNum(v) : '—';
  }

  function _ownFmtPct(v) {
    // Missing is not zero: Number(null) is 0, so test for null first.
    if (v === null || v === undefined || v === '') return '—';
    var n = Number(v);
    if (!Number.isFinite(n)) return '—';
    return U() && U().fmtPct ? U().fmtPct(n * 100) : (n * 100).toFixed(1) + '%';
  }

  function _ownFmtMoney(v) {
    return U() && U().fmtMoney ? U().fmtMoney(v) : '—';
  }

  function _ownFmtPermitAvg(v) {
    var n = Number(v);
    if (!Number.isFinite(n)) return '—';
    // M6 — a small town averaging 0.2 permits a year is not "0".
    if (n > 0 && n < 10) return (Math.round(n * 10) / 10).toLocaleString('en-US');
    return _ownFmtNum(Math.round(n));
  }

  function _ownPill(text, method) {
    var source = _ownSourceWithVintage(text);
    var isCountyFallback = /county-CHAS(?: 2018[–-]2022)? fallback/i.test(source);
    var bg = isCountyFallback ? 'rgba(217,119,6,.12)' : 'rgba(4,120,87,.12)';
    var border = isCountyFallback ? 'rgba(217,119,6,.45)' : 'rgba(4,120,87,.45)';
    var color = isCountyFallback ? 'var(--warn,#d97706)' : 'var(--good,#047857)';
    var title = isCountyFallback
      ? 'Containing-county CHAS used as fallback; verify local place-level context.'
      : 'Direct geography-level source used for this indicator.';
    var evidence = window.ProvenanceLabel ? window.ProvenanceLabel.html({
      classification: method === 'RAW' ? 'observed' : method === 'VERIFY' ? 'not_available' : 'modeled',
      source_note: title
    }, { compact: true }) : '';
    return '<span class="hca-cp-source-pill" title="' + escHtml(title) + '" ' +
      'style="display:inline-block;padding:1px 8px;border-radius:999px;font-size:1rem;font-weight:700;' +
      'background:' + bg + ';border:1px solid ' + border + ';color:' + color + ';">' +
      escHtml(source) + (method === 'CONTEXT' ? ' · CONTEXT' : '') + '</span> ' + evidence;
  }

  function _ownSourceWithVintage(text) {
    var source = String(text || 'source');
    if (/CHAS/i.test(source) && !/2019[–-]2023/.test(source)) {
      if (/^CHAS$/i.test(source)) return 'HUD CHAS 2019–2023';
      source = source.replace(/HUD CHAS/i, 'HUD CHAS 2019–2023');
      if (!/HUD CHAS 2019[–-]2023/i.test(source)) {
        source = source.replace(/CHAS/i, 'CHAS 2019–2023');
      }
    }
    if (/Census BPS/i.test(source) && !/2020[–-]2024/.test(source)) {
      if (/^Census BPS$/i.test(source)) return 'Census BPS 2020–2024';
      source += ' 2020–2024';
    }
    return source;
  }

  function _ownMetricRow(label, value, source, method, interpretation) {
    return '<tr>' +
      '<th scope="row" style="text-align:left;padding:.45rem .5rem;border-top:1px solid var(--border);font-weight:700;">' + escHtml(label) + '</th>' +
      '<td style="padding:.45rem .5rem;border-top:1px solid var(--border);">' + escHtml(value) + '</td>' +
      '<td style="padding:.45rem .5rem;border-top:1px solid var(--border);">' + _ownPill(source, method) + '</td>' +
      '<td style="padding:.45rem .5rem;border-top:1px solid var(--border);color:var(--muted);">' + escHtml(interpretation || '') + '</td>' +
    '</tr>';
  }

  function _ownFindCountyAmiGap(data, fips) {
    if (!data || !fips) return null;
    var counties = data.counties || data;
    var rec = null;
    if (Array.isArray(counties)) {
      rec = counties.find(function (r) { return String(r.fips) === String(fips); }) || null;
    } else {
      rec = counties[fips] || null;
    }
    return rec ? Object.assign({ gapSource: 'county' }, rec) : null;
  }

  function _ownCanonicalGeoid(geoid) {
    if (window.PlaceChas && typeof window.PlaceChas.resolveAlias === 'function') {
      try { return window.PlaceChas.resolveAlias(geoid); } catch (_e) {}
    }
    return geoid == null ? geoid : String(geoid);
  }

  function _ownFindPlaceAmiGap(data, geoid) {
    var places = data && data.places;
    if (!places || !geoid) return null;
    var canonical = _ownCanonicalGeoid(geoid);
    var rec = places[canonical] || places[geoid] || null;
    return rec ? Object.assign({ gapSource: 'place' }, rec) : null;
  }

  function _ownPermitContextForSelection(geoType, geoid, permitsDoc) {
    if (!permitsDoc || !geoid || geoType === 'state') return null;
    var rec = null;
    var level = null;
    if (geoType === 'county') {
      rec = (permitsDoc.counties || {})[String(geoid)] || null;
      level = 'county';
    } else if (geoType === 'place' || geoType === 'cdp') {
      var canonical = _ownCanonicalGeoid(geoid);
      rec = (permitsDoc.places || {})[canonical] || (permitsDoc.places || {})[String(geoid)] || null;
      level = 'place';
    }
    if (!rec) return null;
    var sf = rec.avg_annual_sf_5yr || {};
    var mf = rec.avg_annual_mf_5yr || {};
    var total = rec.avg_annual_total_5yr || {};
    if (sf.value == null && total.value == null) return null;
    return {
      level: level,
      window: sf.window || total.window || '',
      sfAnnual: sf.value,
      mfAnnual: mf.value,
      totalAnnual: total.value,
    };
  }

  function _ownReviewFlagSet(reviewFlags) {
    var set = {};
    Object.keys(reviewFlags || {}).forEach(function (key) {
      var arr = reviewFlags[key];
      if (Array.isArray(arr)) {
        arr.forEach(function (r) {
          if (r && r.geoid) set[String(r.geoid)] = true;
        });
      }
    });
    return set;
  }

  function _ownHomeValueForSelection(profile, geoType, geoid, homeValueData) {
    if (geoType === 'county' && homeValueData && homeValueData.counties) {
      var countyRec = homeValueData.counties[String(geoid)];
      if (countyRec) return Object.assign({ geography_level: 'county' }, countyRec);
    }
    if ((geoType === 'place' || geoType === 'cdp') && homeValueData && homeValueData.places) {
      var flagged = _ownReviewFlagSet(homeValueData.review_flags);
      var canonical = _ownCanonicalGeoid(geoid);
      if (flagged[String(canonical)] || flagged[String(geoid)]) return null;
      var rec = homeValueData.places[canonical] || homeValueData.places[geoid];
      if (rec) return Object.assign({ geography_level: 'place' }, rec);
    }
    var info = homeValueInfo(profile || {});
    return info && info.value ? {
      value: info.value,
      source: info.sourceLabel,
      as_of: info.asOf,
      confidence: info.confidence || 'profile',
    } : null;
  }

  function renderAffordableOwnershipNeed(result, context) {
    // container is the detailed panel this view may or may not carry (the
    // split views only include a subset of the canonical page's sections).
    // Its absence used to short-circuit the whole function before the
    // ownership/confidence decision-strip tiles got a real value, so they
    // sat on their "Loading" placeholder on any view without this section.
    // The result is computed by the caller from state that has nothing to
    // do with this DOM node; only the detailed HTML at the end of this
    // function actually needs it.
    var container = document.getElementById('hnaAffordableOwnershipNeed');
    if (!window.HNAOwnershipNeed || typeof window.HNAOwnershipNeed.computeOwnershipNeed !== 'function') {
      if (container) container.innerHTML = '<p style="color:var(--muted);font-size:1.133rem;font-style:italic">Ownership data unavailable for this geography.</p>';
      _combinedSetText('statOwnGap', 'Unavailable');
      _combinedSetText('statOwnGapModerateRenters', 'Unavailable');
      _combinedSetText('statOwnGapOwnerBurden', 'Unavailable');
      updateDecisionStrip({
        ownership: { value: 'Unavailable', read: 'Verify locally', href: '#affordable-ownership-need-section', tone: 'unavailable' },
        confidence: { value: 'Unavailable', read: 'Ownership data missing', href: '#affordable-ownership-need-section', tone: 'unavailable' },
      });
      return;
    }
    if (!result || result.dataQuality === 'Unavailable') {
      if (container) container.innerHTML = '<p style="color:var(--muted);font-size:1.133rem;font-style:italic">Ownership data unavailable for this geography.</p>';
      _combinedSetText('statOwnGap', 'Unavailable');
      _combinedSetText('statOwnGapModerateRenters', 'Unavailable');
      _combinedSetText('statOwnGapOwnerBurden', 'Unavailable');
      updateDecisionStrip({
        ownership: { value: 'Unavailable', read: 'Verify locally', href: '#affordable-ownership-need-section', tone: 'unavailable' },
        confidence: { value: 'Unavailable', read: 'Ownership data missing', href: '#affordable-ownership-need-section', tone: 'unavailable' },
      });
      return;
    }

    var rental = result.rentalPressure || { inputs: {} };
    var owner = result.ownershipPressure || { inputs: {} };
    var fit = result.ownershipFit || { inputs: {} };
    var source = (rental.inputs && rental.inputs.source) || 'CHAS';
    _combinedSetText('statOwnGap', result.tenureMixRecommendation || 'Verify locally');
    _combinedSetText('statOwnGapModerateRenters', _ownFmtNum(result.moderateIncomeRenterHouseholds));
    _combinedSetText('statOwnGapOwnerBurden', _ownFmtNum(result.ownerCostBurdened));
    var cards = [
      {
        title: 'Rental Pressure',
        count: _ownFmtNum(result.renterCostBurdened) + ' renter households cost-burdened',
        tier: rental.tier || 'Verify locally',
        body: 'Screens how much of the need remains rental-oriented by combining renter cost burden, severe burden, and renter share.',
        source: source,
        method: 'RAW',
      },
      {
        title: 'Ownership Pressure',
        count: _ownFmtNum(result.ownerCostBurdened) + ' owner households cost-burdened',
        tier: owner.tier || 'Verify locally',
        body: 'Shows existing owner cost burden, including severe burden and moderate-income owner burden.',
        source: source,
        method: 'RAW',
      },
      {
        title: 'Potential Shared-Equity Fit',
        count: _ownFmtNum(result.moderateIncomeRenterHouseholds) + ' renter households at 51-100% HAMFI',
        tier: fit.tier || 'Verify locally',
        body: 'This does not screen households for purchase readiness; it screens whether an ownership-oriented base may exist.',
        source: source,
        method: result.affordabilityTest ? 'MODELED' : 'DERIVED',
      },
      {
        title: 'Suggested Tenure Strategy',
        count: result.tenureMixRecommendation || 'Verify locally',
        tier: result.dataQuality + ' data quality',
        body: result.recommendationDetail || 'Use local verification before making a project decision.',
        source: source,
        method: 'VERIFY',
      },
    ];

    /* ── The answer, first ────────────────────────────────────────────────
     *
     * This panel computed its conclusion — tenureMixRecommendation — and then
     * showed it as the FOURTH of four cards, above a 2,038-word, 22-heading
     * run of detail. A planner asking "are ownership tools worth considering
     * in my town" had to read a consultant's report to find the sentence that
     * answers it.
     *
     * Nothing here is newly computed or re-derived. The verdict, the reason
     * and the numbers below are the same values the cards and the table show;
     * this block puts the conclusion where the question is asked and lets the
     * evidence stay one click away.
     *
     * The plain-English headline is a restatement of the recommendation, not a
     * second opinion: each phrase maps 1:1 from the recommendation string, and
     * the original term is shown beside it so the two can never drift apart in
     * the reader's head.
     */
    var PLAIN = {
      'Rental + ownership mix': 'Both rental and ownership tools look worth screening here.',
      'Rental priority': 'Rental is where the need concentrates here.',
      'Ownership-supportive strategy': 'Ownership tools look worth screening here.',
      'Subsidized ownership strategy': 'Ownership needs subsidy here: the typical home costs more than a household at area median income can buy.',
      'Deep affordability priority': 'The need here concentrates at the deepest income levels.',
      // NOT the same as having no data, and saying so would be its own
      // misstatement. Castle Rock reaches this with High data quality and all
      // three driver counts populated — the thresholds simply did not fire in
      // any one direction. "No clear signal" is the finding; "not enough data"
      // would be false.
      'Verify locally': 'No clear signal either way — this one needs local judgement.',
      'Insufficient data - verify locally': 'Not enough local data to answer this yet.'
    };
    var recValue = result.tenureMixRecommendation || 'Verify locally';
    // An unmapped value is a recommendation nobody has written plain English
    // for. Read it as an absence rather than inventing a reading of it.
    var plainAnswer = PLAIN[recValue] || 'Not enough local data to answer this yet.';
    var answered = Object.prototype.hasOwnProperty.call(PLAIN, recValue);

    // The two or three figures that actually drove it, named in words a
    // reader can check against their own knowledge of the place.
    var drivers = [
      { label: 'Renter households paying more than 30% of income on housing',
        value: _ownFmtNum(result.renterCostBurdened) },
      { label: 'Owner households paying more than 30%',
        value: _ownFmtNum(result.ownerCostBurdened) },
      { label: 'Renter households earning 51-100% of area median income',
        value: _ownFmtNum(result.moderateIncomeRenterHouseholds) }
    ].filter(function (d) { return d.value && d.value !== 'Unavailable'; });

    var driverHtml = drivers.map(function (d) {
      return '<li style="margin:.3rem 0;line-height:1.5;">' +
        '<strong style="color:var(--text);font-variant-numeric:tabular-nums;">' + escHtml(d.value) + '</strong> ' +
        '<span style="color:var(--muted);">' + escHtml(d.label) + '</span></li>';
    }).join('');

    var caveatCount = (result.caveats || []).length;
    var verdictHtml =
      '<div style="border:1px solid var(--border);border-left:4px solid var(--accent);border-radius:8px;padding:1rem 1.1rem;background:var(--card);margin:.25rem 0 1rem;">' +
        '<p style="margin:0 0 .5rem;font-size:1.15rem;font-weight:800;color:var(--text);line-height:1.35;text-wrap:balance;">' +
          escHtml(plainAnswer) + '</p>' +
        (answered
          ? '<p style="margin:0 0 .6rem;color:var(--muted);font-size:1rem;line-height:1.5;">' +
              escHtml(result.recommendationDetail || '') + '</p>'
          : '<p style="margin:0 0 .6rem;color:var(--muted);font-size:1rem;line-height:1.5;">' +
              escHtml(result.recommendationDetail || 'Ownership screening needs local data that is not published for this geography.') + '</p>') +
        (driverHtml
          ? '<p style="margin:.2rem 0 .1rem;font-size:.95rem;font-weight:700;color:var(--text);">What this is based on</p>' +
            '<ul style="margin:0 0 .6rem;padding-left:1.1rem;font-size:1rem;">' + driverHtml + '</ul>'
          : '') +
        '<p style="margin:0;font-size:.95rem;color:var(--muted);line-height:1.5;">' +
          'Screening estimate &middot; classified <strong style="color:var(--text);">' + escHtml(recValue) + '</strong>' +
          (result.dataQuality ? ' &middot; ' + escHtml(result.dataQuality) + ' data quality' : '') +
          (caveatCount ? ' &middot; ' + caveatCount + ' caveat' + (caveatCount === 1 ? '' : 's') + ' below' : '') +
        '</p>' +
      '</div>';

    var cardHtml = cards.map(function (card) {
      return '<div style="border:1px solid var(--border);border-radius:6px;padding:.85rem;background:var(--card);min-width:0;">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:.5rem;flex-wrap:wrap;margin-bottom:.35rem;">' +
          '<h3 style="font-size:.95rem;margin:0;">' + escHtml(card.title) + '</h3>' +
          _ownPill(card.source, card.method) +
        '</div>' +
        '<div style="font-size:1.05rem;font-weight:800;color:var(--text);line-height:1.25;">' + escHtml(card.count) + '</div>' +
        '<div style="font-size:1rem;font-weight:700;color:var(--accent);margin:.25rem 0 .35rem;">Tier: ' + escHtml(card.tier) + '</div>' +
        '<p style="margin:0;color:var(--muted);font-size:1rem;line-height:1.45;">' + escHtml(card.body) + '</p>' +
      '</div>';
    }).join('');

    var home = result.affordabilityTest;
    var permitContext = context && context.permitContext;
    var tableRows = [
      _ownMetricRow('Renter cost-burdened households', _ownFmtNum(result.renterCostBurdened) + ' (' + _ownFmtPct(rental.inputs.renterCostBurdenedShare) + ')', source, 'RAW', 'Rental-oriented pressure signal.'),
      _ownMetricRow('Severely burdened renter households', _ownFmtNum(result.severeRenterCostBurdened) + ' (' + _ownFmtPct(rental.inputs.severeRenterCostBurdenedShare) + ')', source, 'RAW', 'Deep affordability pressure.'),
      _ownMetricRow('Owner cost-burdened households', _ownFmtNum(result.ownerCostBurdened) + ' (' + _ownFmtPct(owner.inputs.ownerCostBurdenedShare) + ')', source, 'RAW', 'Ownership stress among current owners.'),
      _ownMetricRow('Severely burdened owner households', _ownFmtNum(result.severeOwnerCostBurdened) + ' (' + _ownFmtPct(owner.inputs.severeOwnerCostBurdenedShare) + ')', source, 'RAW', 'Severe ownership cost pressure.'),
      _ownMetricRow('Moderate-income renter households', _ownFmtNum(result.moderateIncomeRenterHouseholds) + ' (' + _ownFmtPct(fit.inputs.moderateIncomeRenterShare) + ' of renters)', source, 'DERIVED', '51-100% HAMFI renter base.'),
      permitContext ? _ownMetricRow(
        'Single-family permit pace',
        _ownFmtPermitAvg(permitContext.sfAnnual) + ' a year' + (permitContext.window ? ' (' + permitContext.window + ' average)' : ''),
        'Census BPS',
        'CONTEXT',
        'Recent market single-family production context only; not an affordable ownership count or purchase-readiness signal. Total recent permits: ' + _ownFmtPermitAvg(permitContext.totalAnnual) + ' a year' + (permitContext.mfAnnual != null ? '; multifamily: ' + _ownFmtPermitAvg(permitContext.mfAnnual) + ' a year.' : '.')
      ) : '',
      _ownMetricRow('Moderate-income owner cost-burdened households', _ownFmtNum(result.moderateIncomeOwnerCostBurdened) + ' (' + _ownFmtPct(owner.inputs.moderateIncomeOwnerCostBurdenedShare) + ')', source, 'DERIVED', 'Owner pressure in the 51-100% HAMFI bands.'),
      _ownMetricRow('Median home value', home ? _ownFmtMoney(home.medianHomeValue) : 'Unavailable', home ? (home.source || 'home-value input') : 'home-value input', home ? 'Calculated estimate' : 'Not yet verified', home ? ('Calculated at 80-100% AMI purchase thresholds.') : 'Usable home-value input unavailable or flagged.'),
      _ownMetricRow('Rental supply context (not an ownership metric)', result.existingRentalGap == null ? 'Unavailable' : _ownFmtNum(result.existingRentalGap) + ' units at or below 80% AMI', 'AMI gap data', result.existingRentalGap == null ? 'VERIFY' : 'DERIVED', 'Rental supply context; not an ownership count.'),
    ].join('');

    var caveats = (result.caveats || []).map(function (c) {
      return '<li style="margin:.2rem 0;">' + escHtml(c) + '</li>';
    }).join('');

    updateDecisionStrip({
      ownership: {
        value: result.tenureMixRecommendation || 'Verify locally',
        read: result.dataQuality ? result.dataQuality + ' data' : 'Verify locally',
        href: '#affordable-ownership-need-section',
      },
      confidence: {
        value: result.dataQuality || 'Verify',
        read: (result.caveats && result.caveats.length) ? 'Review caveats' : 'Ready to screen',
        href: '#affordable-ownership-need-section',
      },
    });

    // The answer goes ABOVE the section's static framing when the page gives it
    // a mount; otherwise it stays at the top of this container, so the panel
    // still leads with the conclusion on any page that has not added one.
    var answerMount = document.getElementById('hnaOwnershipAnswer');
    if (answerMount) answerMount.innerHTML = verdictHtml;

    // Everything below writes the detailed panel. On a view that doesn't
    // carry #hnaAffordableOwnershipNeed there is nowhere to write it — the
    // decision strip already has its real value from the updateDecisionStrip()
    // call above, cross-linked to whichever view does carry the full section.
    if (!container) return;

    var DETAIL_SUMMARY = 'font-size:1rem;font-weight:700;color:var(--accent);cursor:pointer;padding:.5rem 0;';
    var DETAIL_BOX = 'margin:.6rem 0;border:1px solid var(--border);border-radius:8px;padding:0 .9rem;background:var(--bg2);';

    container.innerHTML =
      (answerMount ? '' : verdictHtml) +
      (context && context.homeValueReview
        ? '<p data-home-value-review="' + escHtml(context.homeValueReview.reason) + '">' + escHtml(context.homeValueReview.note) + '</p>' : '') +
      // The evidence, one click away rather than two thousand words deep.
      // Open by default would put the reader back where they started.
      '<details style="' + DETAIL_BOX + '">' +
        '<summary style="' + DETAIL_SUMMARY + '">How that was screened &mdash; four pressure measures</summary>' +
        '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(210px, 100%),1fr));gap:.8rem;margin:.25rem 0 1rem;">' + cardHtml + '</div>' +
      '</details>' +
      '<details style="' + DETAIL_BOX + '">' +
        '<summary style="' + DETAIL_SUMMARY + '">If you are taking this further &mdash; the developer decision chain</summary>' +
        '<div id="hnaOwnershipDecisionChain" style="margin:.5rem 0 1rem;"></div>' +
      '</details>' +
      '<details style="' + DETAIL_BOX + '">' +
        '<summary style="' + DETAIL_SUMMARY + '">Every indicator, with its source</summary>' +
      '<div style="overflow-x:auto;margin:.5rem 0 1rem;">' +
        '<table style="width:100%;border-collapse:collapse;font-size:1rem;" aria-label="Tenure strategy indicators">' +
          '<thead><tr>' +
            '<th scope="col" style="text-align:left;padding:.45rem .5rem;">Indicator</th>' +
            '<th scope="col" style="text-align:left;padding:.45rem .5rem;">Value</th>' +
            '<th scope="col" style="text-align:left;padding:.45rem .5rem;">Source</th>' +
            '<th scope="col" style="text-align:left;padding:.45rem .5rem;">Interpretation</th>' +
          '</tr></thead><tbody>' + tableRows + '</tbody>' +
        '</table>' +
      '</div>' +
      '</details>' +
      // County and place cost burden both come from the CHAS 2019–2023 release
      // (place figures apportioned from tracts; see data/hna/place-chas.json).
      '<p class="chart-source">Source: <a href="https://www.huduser.gov/portal/datasets/cp.html" target="_blank" rel="noopener">HUD CHAS 2019–2023</a> (' + escHtml(source) + ')' +
        (home && home.source ? ' · home values: ' + escHtml(home.source) : '') +
        ' · <a href="docs/methodology/AFFORDABLE-OWNERSHIP-METHODOLOGY.md">method</a></p>' +
      '<details style="margin-top:1rem;border-top:1px solid var(--border);padding-top:.7rem;">' +
        '<summary style="cursor:pointer;font-size:1rem;color:var(--muted);font-weight:700;">What to verify next</summary>' +
        '<p style="font-size:1rem;color:var(--muted);line-height:1.5;margin:.55rem 0;">Before using this for a project decision, verify local sales prices, HOA costs, mortgage assumptions, down-payment assistance, household size, employer demand, household readiness, and local deed-restriction policy. <a href="docs/methodology/AFFORDABLE-OWNERSHIP-METHODOLOGY.md" style="color:var(--accent);">Read the methodology</a>.</p>' +
        (caveats ? '<ul style="margin:.4rem 0 0;padding-left:1.1rem;color:var(--muted);font-size:1rem;line-height:1.45;">' + caveats + '</ul>' : '') +
      '</details>';
    if (window.OwnershipDecisionChain && typeof window.OwnershipDecisionChain.render === 'function') {
      window.OwnershipDecisionChain.render(document.getElementById('hnaOwnershipDecisionChain'), result, {
        dealCalculator: window.__DealCalc,
        // County-limited funding programs count only in their own counties (developer-ownership-funding.json).
        countyFips: context && context.countyFips,
      });
    }
  }

  var _ownershipStrategyDocsPromise = null;
  function _ownershipStrategyDocs() {
    if (_ownershipStrategyDocsPromise) return _ownershipStrategyDocsPromise;
    var paths = [
      'data/policy/developer-ownership-funding.json',
      'data/policy/buyer-assistance-programs.json',
      'data/policy/stewardship-providers.json',
      'data/policy/county-ownership.json',
      'data/policy/jurisdiction-housing-progress.json',
      'data/hna/local-resources.json',
      'data/policy/resale-conventions.json',
    ];
    _ownershipStrategyDocsPromise = Promise.all(paths.map(function (path) {
      return fetch(path).then(function (response) {
        if (!response.ok) throw new Error(path + ' returned ' + response.status);
        return response.json();
      });
    })).then(function (docs) {
      return { developerFunding: docs[0], buyerAssistance: docs[1], stewardshipProviders: docs[2], countyOwnership: docs[3], progress: docs[4], localResources: docs[5], resaleConventions: docs[6] };
    });
    return _ownershipStrategyDocsPromise;
  }

  function _renderOwnershipStrategyFromState(result, geoType, geoid, label, contextCounty) {
    var mount = document.getElementById('hnaOwnershipStrategy');
    if (!mount || !window.HNAOwnershipStrategy || !window.OwnershipFinance) return;
    // The AMI comes from the HUD limits file; asked before it loads, it is
    // missing, and Number(null) used to turn that into a $0 income ladder.
    var limitsReady = window.HudFmr && typeof window.HudFmr.load === 'function'
      ? Promise.resolve(window.HudFmr.load()).catch(function () { return null; }) : Promise.resolve();
    Promise.all([_ownershipStrategyDocs(), limitsReady]).then(function (loaded) {
      var datasets = loaded[0];
      var incomeLimits = window.HudFmr && typeof window.HudFmr.getIncomeLimitsByFips === 'function'
        ? window.HudFmr.getIncomeLimitsByFips(contextCounty || geoid) : null;
      var ami4Person = Number(incomeLimits && (incomeLimits.ami_4person || incomeLimits.ami_4 || incomeLimits.ami));
      window.HNAOwnershipStrategy.render(mount, {
        geo: { type: geoType === 'county' ? 'county' : geoType === 'cdp' ? 'cdp' : 'place', geoid: String(geoid), countyGeoid: String(contextCounty || geoid), name: label },
        ami4Person: ami4Person > 0 ? ami4Person : null,
        amiYear: (window.HudFmr && typeof window.HudFmr.getMeta === 'function' && (window.HudFmr.getMeta() || {}).income_limits_fiscal_year) || null,
        ownershipNeedResult: result,
        engine: window.OwnershipFinance,
        resaleEngine: window.OwnershipResale,
        homeValueCascade: S() && S().state && S().state.homeValueCascade,
        datasets: datasets,
      });
    }).catch(function (error) {
      console.warn('[HNA] ownership strategy data unavailable', error);
      mount.innerHTML = '<p style="color:var(--muted);font-size:1.133rem;font-style:italic">Ownership strategy data not available for this jurisdiction.</p>';
    });
  }

  function tryRenderAffordableOwnershipNeedFromState(profile, geoType, geoid, label, contextCounty) {
    try {
      // This container is the detailed panel this view may or may not carry
      // (the split views only include a subset of the canonical page's
      // sections). It used to be the OUTERMOST guard, returning before the
      // ownership result was ever computed — so a view without the section
      // never got a real value for the ownership/confidence decision-strip
      // tiles either, the same class of bug #1643 fixed for the em-dash
      // case. The score is computed from state that has nothing to do with
      // this DOM node; renderAffordableOwnershipNeed() itself now only
      // skips writing the panel when container is null, so the computation
      // below no longer needs to stop here.
      var container = document.getElementById('hnaAffordableOwnershipNeed');
      if (!window.HNAOwnershipNeed || typeof window.HNAOwnershipNeed.computeOwnershipNeed !== 'function') {
        renderAffordableOwnershipNeed(null);
        return;
      }
      if (!geoType || !geoid) {
        if (container) container.innerHTML = '<p style="color:var(--muted);font-size:1.133rem;font-style:italic">Select a jurisdiction to load ownership indicators.</p>';
        updateDecisionStrip({
          ownership: { value: 'Unavailable', read: 'Select a jurisdiction', href: '#affordable-ownership-need-section', tone: 'unavailable' },
          confidence: { value: 'Unavailable', read: 'Select a jurisdiction', href: '#affordable-ownership-need-section', tone: 'unavailable' },
        });
        return;
      }
      var stateRef = S() && S().state || {};
      var chasData = stateRef.chasData;
      var chasRecord = null;
      var countyFallback = false;
      var geoLevel = geoType === 'county' ? 'county' : geoType === 'state' ? 'state' : 'place';
      var canonicalGeoid = _ownCanonicalGeoid(geoid);
      if ((geoType === 'place' || geoType === 'cdp') && window.PlaceChas && typeof window.PlaceChas.lookup === 'function') {
        chasRecord = window.PlaceChas.lookup(geoid);
      } else if (geoType === 'state' && chasData) {
        chasRecord = chasData.state || null;
      }
      if (!chasRecord && chasData && contextCounty) {
        chasRecord = (chasData.counties || {})[geoType === 'county' ? geoid : contextCounty] || null;
        countyFallback = !!chasRecord && (geoType === 'place' || geoType === 'cdp');
      }
      var amiGapEntry = (geoType === 'place' || geoType === 'cdp')
        ? _ownFindPlaceAmiGap(stateRef.acsAmiGapPlaceData, canonicalGeoid)
        : _ownFindCountyAmiGap(stateRef.acsAmiGapData, geoid);
      if (!amiGapEntry && contextCounty) amiGapEntry = _ownFindCountyAmiGap(stateRef.acsAmiGapData, contextCounty);
      var homeValueEntry = _ownHomeValueForSelection(profile, geoType, geoid, stateRef.homeValueCascade);
      var permitContext = _ownPermitContextForSelection(geoType, geoid, stateRef.permitsDoc);
      var afford = U() && U().AFFORD;
      var result = window.HNAOwnershipNeed.computeOwnershipNeed({
        placeChasEntry: geoLevel === 'place' ? chasRecord : null,
        countyChasEntry: geoLevel === 'county' ? chasRecord : null,
        chasEntry: geoLevel === 'state' ? chasRecord : null,
        geographyId: geoid,
        geographyName: label,
        geoLevel: geoLevel,
        countyFallback: countyFallback,
        amiGapEntry: amiGapEntry,
        homeValueEntry: homeValueEntry,
        ownerValueSupplyProfile: profile,
        assumptions: afford ? {
          termYears: afford.termYears,
          downPaymentRate: afford.downPaymentPct,
          propertyTaxRate: afford.propertyTaxPctAnnual,
          insuranceRate: afford.insurancePctAnnual,
          pmiRate: afford.pmiPctAnnual,
          frontEndRatio: afford.paymentToIncome,
          source: 'HNAUtils.AFFORD',
        } : null,
      });
      renderAffordableOwnershipNeed(result, { permitContext: permitContext, homeValueReview: homeValueEntry && homeValueEntry.review_flag,
        countyFips: geoType === 'county' ? String(geoid) : (contextCounty ? String(contextCounty) : null) });
      _renderOwnershipStrategyFromState(result, geoType, geoid, label, contextCounty);
    } catch (e) {
      console.warn('[HNA] tryRenderAffordableOwnershipNeedFromState failed', e);
      var container = document.getElementById('hnaAffordableOwnershipNeed');
      if (container) container.innerHTML = '<p style="color:var(--muted);font-size:1.133rem;font-style:italic">Screening unavailable — verify locally.</p>';
    }
  }

  // ---------------------------------------------------------------------------
  // Labor market / economic sections (stubs — delegate to loaded modules)
  // ---------------------------------------------------------------------------

  // ─────────────────────────────────────────────────────────────────────
  // Labor Market + Economic Indicators
  // ─────────────────────────────────────────────────────────────────────
  //
  // These renderers consume the LEHD cache loaded by the controller into
  // `window.__HNA_LEHD_CACHE[geoid]`. They were stubs until 2026-05-16
  // (the Labor Market section had no implementation, and the Economic
  // Indicators trend charts read from a `state.lehdData` slot that was
  // never populated). The data is rich — annualEmployment, annualWages,
  // industries[], CNS01..CNS20, CE01–CE03, yoyGrowth — so the renderers
  // are straightforward Chart.js wrappers over the existing utility
  // helpers (calculateWageDistribution / parseIndustries).

  /**
   * Get the LEHD blob for a given geoid out of the controller's cache.
   * Returns null if the cache hasn't been populated yet (e.g. state-level
   * selection that didn't fetch a county file).
   */
  function _lehdFor(geoid) {
    var cache = (typeof window !== 'undefined') && window.__HNA_LEHD_CACHE;
    if (!cache) return null;
    return cache[geoid] || cache['08'] || null;
  }

  /**
   * Render an inline "no data" placeholder inside a chart container so
   * an empty canvas doesn't pretend to be a working chart. Used by the
   * stubs-now-implemented Labor Market + Economic Indicators panels.
   */
  function _placeholderInBox(canvas, message) {
    if (!canvas) return;
    var box = canvas.parentElement;
    if (!box) return;
    box.innerHTML = '<p style="margin:0;padding:1rem;color:var(--muted);font-size:1.133rem;text-align:center">'
      + escHtml(message) + '</p>';
  }

  /**
   * Look up a Colorado county's display label from a 5-digit FIPS,
   * consulting the in-memory geography config first then the canonical
   * registry. Returns the geoid if neither config has a hit so callers
   * never paste raw FIPS into user-facing copy.
   */
  function _countyLabel(fips) {
    if (!fips) return '';
    var conf = window.__HNA_GEO_CONFIG;
    if (conf && Array.isArray(conf.counties)) {
      var hit = conf.counties.find(function (c) { return c.geoid === fips; });
      if (hit && hit.label) return hit.label;
    }
    var reg = window.__HNA_GEOGRAPHY_REGISTRY;
    if (reg && Array.isArray(reg.geographies)) {
      var match = reg.geographies.find(function (g) { return g.geoid === fips; });
      if (match && match.label) return match.label;
    }
    return fips;
  }

  /**
   * Inject (or update) a "county-scope" disclosure note inside a section
   * when the user has picked a place/cdp but the section's data only
   * exists at county granularity (LEHD, DOLA SYA, BLS QCEW). Hides
   * itself for county / state selections.
   *
   * Two modes:
   *   - 'county' (default) — amber "County-level data" warning. Shown
   *     when the renderer is consuming the raw county blob.
   *   - 'place-apportioned' — green confirmation. Shown when a TIGER
   *     spatial-join place blob (e.g. place-LEHD from
   *     scripts/hna/build_place_lehd.py) replaced the county data.
   *     Optional `confidence` field surfaces the coverage_share
   *     bucket so the user can spot low-confidence apportionments.
   *
   * Matches the visual pattern of chartChasGap's proxy note: colored
   * left-border, muted background, role="note" for screen-reader
   * announcement.
   *
   * @param {string} sectionId  ID of the parent <section>.
   * @param {string} geoType    'state' | 'county' | 'place' | 'cdp'.
   * @param {string} countyFips Containing-county 5-digit FIPS.
   * @param {string} dataKind   Short label for the data source, e.g.
   *                            "LEHD employment data", "DOLA age pyramid".
   * @param {object} [opts]
   * @param {string} [opts.mode]       'county' | 'place-apportioned'
   * @param {string} [opts.confidence] 'high' | 'medium' | 'low'
   */
  function _renderCountyScopeNote(sectionId, geoType, countyFips, dataKind, opts) {
    var section = document.getElementById(sectionId);
    if (!section) return;
    var noteId = sectionId + '__countyScopeNote';
    var existing = document.getElementById(noteId);

    // Hide / remove for non-place selections.
    if (geoType !== 'place' && geoType !== 'cdp') {
      if (existing) existing.remove();
      return;
    }

    var mode = (opts && opts.mode) || 'county';
    var countyLabel = _countyLabel(countyFips);
    var html;
    var noteClass;

    if (mode === 'place-apportioned') {
      var conf = (opts && opts.confidence) || 'high';
      var confLabel = conf === 'high' ? '' :
        (' Coverage confidence: <strong>' + escHtml(conf) + '</strong>.');
      html =
        '<strong>✓ Place-apportioned.</strong> ' +
        escHtml(dataKind) +
        ' is published only at county granularity. Numbers below were ' +
        'apportioned from <strong>' + escHtml(countyLabel) +
        '</strong> using the TIGER 2024 place→tract spatial join and ' +
        'population-weighted shares.' + confLabel;
      noteClass = 'hna-county-scope-note hna-county-scope-note--place';
    } else {
      html =
        '<strong>County-level data.</strong> ' +
        escHtml(dataKind) +
        ' is published only at county granularity. The chart' +
        ' below shows <strong>' + escHtml(countyLabel) +
        '</strong>; your selected place may differ.';
      noteClass = 'hna-county-scope-note';
    }

    if (existing) {
      existing.className = noteClass;
      existing.innerHTML = html;
      return;
    }
    var note = document.createElement('div');
    note.id = noteId;
    note.className = noteClass;
    note.setAttribute('role', 'note');
    note.innerHTML = html;
    // Insert after the first h2 so it sits between the section title
    // and the chart grid below.
    var anchor = section.querySelector('h2') || section.firstElementChild;
    if (anchor && anchor.parentNode) {
      anchor.parentNode.insertBefore(note, anchor.nextSibling);
    } else {
      section.insertBefore(note, section.firstChild);
    }
  }

  function renderLaborMarketSection(lehd, profile, geoType) {
    var t       = chartTheme();
    var fmtNum  = U().fmtNum;
    var fmtMoney = U().fmtMoney;

    // Disclose place-level provenance: flows + job/wage totals are tract-derived,
    // industry mix is the county's sector shares scaled to the place job total.
    var scopeNoteEl = document.getElementById('laborScopeNote');
    if (scopeNoteEl) {
      scopeNoteEl.textContent = (lehd && (geoType === 'place' || geoType === 'cdp') && lehd.wac_source === 'tract-scaled')
        ? 'Place-level: job totals, wage split, and commute flows are aggregated from tract-level LEHD LODES; the industry mix uses the county’s sector shares scaled to the place’s job total.'
        : '';
    }

    // ── jobMetrics cards ────────────────────────────────────────────
    // Standardised on the same .metric-card structure + hyperlinked
    // source labels as the Economic Indicators row below. Source URLs
    // point at the canonical LEHD LODES8 docs / Census ACS so readers
    // can verify the underlying series.
    var metricsEl = document.getElementById('jobMetrics');
    if (metricsEl) {
      if (lehd) {
        var metrics = U().calculateJobMetrics
          ? U().calculateJobMetrics(lehd, profile)
          : null;
        if (metrics) {
          var SRC_LODES = 'https://lehd.ces.census.gov/data/lodes/LODES8/';
          var SRC_LODES_TECH = 'https://lehd.ces.census.gov/doc/help/onthemap/LODESTechDoc.pdf';
          var SRC_ACS_DP05 = 'https://data.census.gov/table/ACSDP5Y2024.DP05';
          var srcLink = function (url, text) {
            return '<a href="' + url + '" target="_blank" rel="noopener" class="hna-source-link">' + escHtml(text) + '</a>';
          };
          // The vintage goes on the label so a figure quoted elsewhere (the chapter
          // summary copies these source lines) still says which year it is.
          // Place blobs carry no year; their job trend is rescaled so its latest
          // year equals the job count (data/hna/place-lehd.json meta.method).
          var empYears = Object.keys(lehd.annualEmployment || {}).filter(function (y) { return /^\d{4}$/.test(y); }).sort();
          var wacYr = lehd.wacYear || empYears[empYears.length - 1] || lehd.year;
          var WAC_SRC = srcLink(SRC_LODES, 'LEHD LODES8 WAC' + (wacYr ? ', ' + wacYr : ''));
          var OD_SRC  = srcLink(SRC_LODES_TECH, 'LEHD LODES8 OD' + (lehd.year ? ', ' + lehd.year : ''));
          var JW_SRC  = srcLink(SRC_LODES, 'LEHD') + ' + ' + srcLink(SRC_ACS_DP05, 'ACS DP05') + ' (derived)';
          var cards = [];
          if (metrics.jobs)    cards.push({ id: 'statJobsTotal', label: 'Total Jobs', value: fmtNum(metrics.jobs), src: WAC_SRC });
          if (metrics.within)  cards.push({ label: 'Live & Work Here', value: fmtNum(metrics.within),  src: OD_SRC });
          if (metrics.inflow)  cards.push({ label: 'Inflow Workers',   value: fmtNum(metrics.inflow),  src: OD_SRC });
          if (metrics.outflow) cards.push({ id: 'statJobsOutflow', label: 'Outflow Workers', value: fmtNum(metrics.outflow), src: OD_SRC });
          if (metrics.jwRatio) cards.push({
            label: 'Jobs : Workers',
            value: (Math.round(metrics.jwRatio * 100) / 100).toFixed(2),
            src:   JW_SRC,
          });
          // The value ids feed the chapter's "What you have now" summary
          // (data/hna/hna-views.json, outlook handoff).
          metricsEl.innerHTML = cards.map(function (c) {
            return '<div class="metric-card">' +
              '<div class="mc-label">' + escHtml(c.label) + '</div>' +
              '<div class="mc-value"' + (c.id ? ' id="' + c.id + '"' : '') + '>' + escHtml(c.value) + '</div>' +
              '<div class="mc-sub">'   + c.src              + '</div>' +
            '</div>';
          }).join('');
        } else {
          metricsEl.innerHTML = '';
        }
      } else {
        metricsEl.innerHTML = '<p style="margin:0;padding:.5rem;color:var(--muted);font-size:1.133rem">'
          + 'LEHD cache not yet available for this geography.</p>';
      }
    }

    // ── chartWage — wage distribution snapshot ─────────────────────
    var wageCanvas = document.getElementById('chartWage');
    if (wageCanvas) {
      var dist = lehd && U().calculateWageDistribution
        ? U().calculateWageDistribution(lehd)
        : null;
      if (dist) {
        makeChart(wageCanvas.getContext('2d'), {
          type: 'bar',
          data: {
            labels: ['Low ($15,000 a year or less)', 'Medium ($15,000 to $40,000)', 'High (over $40,000)'],
            datasets: [{
              data: [dist.low, dist.medium, dist.high],
              backgroundColor: [t.c5, t.c3, t.c1],
            }],
          },
          options: {
            responsive: true, maintainAspectRatio: false,
            plugins: {
              legend: { display: false },
              tooltip: { callbacks: { label: function (c) { return fmtNum(c.parsed.y) + ' jobs'; } } },
            },
            scales: {
              x: { ticks: { color: t.muted }, grid: { color: t.border } },
              y: { ticks: { color: t.muted, callback: function (v) { return fmtNum(v); } }, grid: { color: t.border } },
            },
          },
        });
      } else {
        _placeholderInBox(wageCanvas, 'LEHD wage data not available for this geography.');
      }
    }

    // ── chartIndustry — top industries by employment ───────────────
    var indCanvas = document.getElementById('chartIndustry');
    if (indCanvas) {
      var industries = lehd && U().parseIndustries
        ? U().parseIndustries(lehd, 6)
        : [];
      if (industries.length) {
        makeChart(indCanvas.getContext('2d'), {
          type: 'bar',
          data: {
            labels: industries.map(function (i) { return i.label; }),
            datasets: [{ data: industries.map(function (i) { return i.count; }), backgroundColor: t.c1 }],
          },
          options: {
            indexAxis: 'y',
            responsive: true, maintainAspectRatio: false,
            plugins: {
              legend: { display: false },
              tooltip: { callbacks: { label: function (c) { return fmtNum(c.parsed.x) + ' jobs'; } } },
            },
            scales: {
              x: { ticks: { color: t.muted, callback: function (v) { return fmtNum(v); } }, grid: { color: t.border } },
              y: { ticks: { color: t.muted }, grid: { color: t.border } },
            },
          },
        });
      } else {
        _placeholderInBox(indCanvas, 'LEHD industry data not available for this geography.');
      }
    }
  }

  function renderEmploymentTrend(geoid) {
    var canvas = document.getElementById('chartEmploymentTrend');
    if (!canvas) return;
    var lehd = _lehdFor(geoid);
    var ae = lehd && lehd.annualEmployment;
    // annualEmployment is a dict { year → totalJobs } in cache files.
    var years = ae && typeof ae === 'object'
      ? Object.keys(ae).sort()
      : [];
    if (!years.length) {
      _placeholderInBox(canvas, 'Employment trend data not yet cached for this geography.');
      return;
    }
    var t = chartTheme();
    var fmtNum = U().fmtNum;
    makeChart(canvas.getContext('2d'), {
      type: 'line',
      data: {
        labels: years,
        datasets: [{
          label: 'Total Jobs',
          data: years.map(function (y) { return Number(ae[y]) || 0; }),
          borderColor: t.c1, backgroundColor: 'rgba(9,110,101,.12)',
          borderWidth: 2, pointRadius: 3, tension: 0.2, fill: true,
        }],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: t.text } },
          tooltip: { callbacks: { label: function (c) { return fmtNum(c.parsed.y) + ' jobs'; } } },
        },
        scales: {
          x: { ticks: { color: t.muted }, grid: { color: t.border } },
          y: { ticks: { color: t.muted, callback: function (v) { return fmtNum(v); } }, grid: { color: t.border } },
        },
      },
    });
  }

  /**
   * F198 — Wages vs Housing Affordability panel.
   *
   * Closes the loop between "what do workers earn here?" (LEHD wage tiers)
   * and "what does housing cost here?" (ACS median rent + median home value).
   * Renders:
   *   1. Three required-income rows: rent median, buy median, AMI-60% LIHTC
   *      Each shows: required annual, required hourly (FT 2080hr), what % of
   *      median household income that represents, and the share of workers
   *      earning enough (from LEHD wage tier distribution).
   *   2. Industry table: top 6 NAICS sectors × estimated mean wage from LEHD
   *      wage tier distribution within that sector (LEHD doesn't publish
   *      sector × tier directly at jurisdiction level — we use the same
   *      $7.5K / $27.5K / $60K midpoints as Wage Distribution and weight
   *      by the per-sector share of total jobs).
   *
   * Methodology notes shown inline:
   *   • Rent affordability uses the 30% rule: required annual = monthly × 12 / 0.30.
   *   • Buy affordability reuses U().computeIncomeNeeded() which is already
   *     wired to the same constants the Income-to-Buy stat tile uses
   *     (AFFORD.downPaymentPct down, 30y mortgage at AFFORD.rateAnnual, prop tax + insurance).
   *   • AMI-60% income limit comes from HUD income-limits cache for the
   *     containing county (4-person, the LIHTC reference unit size).
   *
   * Data sources read:
   *   • profile.median_home_value cascade, falling back to profile.DP04_0089E
   *   • profile.DP04_0134E (median gross rent)
   *   • profile.DP03_0062E (median household income, for context)
   *   • lehd.annualWages[year].{low, medium, high} via calculateWageDistribution
   *   • parseIndustries(lehd, 6) for top sectors
   *   • HUD income limits via _hudFmrFor(countyFips) if available
   */
  // F243 — Downtown redevelopment panel for HNA pages. Mirrors OF detail
  // panel F236 but tuned for HNA's "is there a path to actually build
  // here?" framing. Surfaces URA presence (TIF + land write-down), OZ
  // overlap (capital-gains deferral), adaptive-reuse pattern menu (hotel-
  // to-housing, office-to-residential, parking-lot infill, underutilized
  // commercial), and acquisition + environmental cleanup tools.
  //
  // Lazy-fetches three reference files. Hides the panel on data failure.
  function _renderHnaRedevPanel(profile, countyFips5) {
    var panel = document.getElementById('hnaRedevPanel');
    if (!panel) return;
    // Normalize county FIPS to 5-digit
    var c5 = countyFips5 || '';
    if (c5 && c5.length === 3) c5 = '08' + c5;

    var jurisName = (profile && (profile.NAME || profile.name || profile.geoName)) || 'this jurisdiction';
    // F244 audit fix — county name was always falling back to "this county"
    // because profile doesn't carry countyName/_countyName. Resolve from
    // an inlined CO county FIPS map (64 entries, ~2KB) so we don't have
    // to fetch chas_affordability_gap.json just for one name lookup.
    var CO_COUNTY_NAMES = {
      '08001':'Adams','08003':'Alamosa','08005':'Arapahoe','08007':'Archuleta','08009':'Baca',
      '08011':'Bent','08013':'Boulder','08014':'Broomfield','08015':'Chaffee','08017':'Cheyenne',
      '08019':'Clear Creek','08021':'Conejos','08023':'Costilla','08025':'Crowley','08027':'Custer',
      '08029':'Delta','08031':'Denver','08033':'Dolores','08035':'Douglas','08037':'Eagle',
      '08039':'Elbert','08041':'El Paso','08043':'Fremont','08045':'Garfield','08047':'Gilpin',
      '08049':'Grand','08051':'Gunnison','08053':'Hinsdale','08055':'Huerfano','08057':'Jackson',
      '08059':'Jefferson','08061':'Kiowa','08063':'Kit Carson','08065':'Lake','08067':'La Plata',
      '08069':'Larimer','08071':'Las Animas','08073':'Lincoln','08075':'Logan','08077':'Mesa',
      '08079':'Mineral','08081':'Moffat','08083':'Montezuma','08085':'Montrose','08087':'Morgan',
      '08089':'Otero','08091':'Ouray','08093':'Park','08095':'Phillips','08097':'Pitkin',
      '08099':'Prowers','08101':'Pueblo','08103':'Rio Blanco','08105':'Rio Grande','08107':'Routt',
      '08109':'Saguache','08111':'San Juan','08113':'San Miguel','08115':'Sedgwick','08117':'Summit',
      '08119':'Teller','08121':'Washington','08123':'Weld','08125':'Yuma'
    };
    var countyName = (profile && (profile.countyName || profile._countyName)) ||
      (c5 && CO_COUNTY_NAMES[c5] ? CO_COUNTY_NAMES[c5] + ' County' : 'this county');

    // Normalize jurisdiction name for URA matching
    function normalizeJurisdName(s) {
      if (!s) return '';
      return String(s).toLowerCase()
        .replace(/^(city|town|city and county) of /, '')
        .replace(/,?\s+(co|colorado).*$/, '')
        .replace(/\s+(city|town|cdp)$/, '')
        .replace(/\s+/g, ' ').trim();
    }
    var target = normalizeJurisdName(jurisName);

    Promise.all([
      fetch('data/market/co-urban-renewal-authorities.json').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
      fetch('data/market/co-adaptive-reuse-references.json').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
      fetch('data/market/opportunity_zones_co.geojson').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
    ]).then(function (parts) {
      var uraData = parts[0], reuseData = parts[1], ozData = parts[2];
      if (!uraData && !reuseData && !ozData) {
        panel.hidden = true;
        return;
      }
      // Find URA match by jurisdiction name
      var ura = null;
      if (uraData && uraData.uras) {
        for (var i = 0; i < uraData.uras.length; i++) {
          var u = uraData.uras[i];
          if (normalizeJurisdName(u.jurisdiction) === target) { ura = u; break; }
        }
      }
      // Count OZ tracts in county
      var ozCount = 0;
      if (ozData && ozData.features && c5) {
        ozData.features.forEach(function (f) {
          var p = f && f.properties;
          if (p && p.county_fips === c5 && p.designated !== false) ozCount++;
        });
      }
      var patterns = (reuseData && reuseData.patterns) || {};
      var PATTERN_LABELS = {
        hotel_motel_to_residential: { icon: '🏨', label: 'Hotel / motel → residential' },
        office_to_residential:      { icon: '🏢', label: 'Office → residential' },
        surface_parking_infill:     { icon: '🅿️', label: 'Surface parking infill' },
        underutilized_commercial_parcel: { icon: '🏚️', label: 'Underutilized commercial parcel' }
      };

      var html = '<h2 style="font-size:1rem;">🏗️ Downtown redevelopment opportunities</h2>' +
        '<p style="color:var(--muted);font-size:1.133rem;line-height:1.5;margin-bottom:14px;">' +
          'How could affordable housing get built here? Downtown infill — old hotels, vacant offices, ' +
          'surface parking lots, underutilized commercial — stacks 4-5 LIHTC cap-stack tools ' +
          '(basis boost · URA TIF · OZ deferral · Historic Tax Credit · brownfield grants) ' +
          'that greenfield sites can\'t access.' +
        '</p>';

      // 1. URA presence
      html += '<div style="margin:10px 0;padding:10px 12px;border-radius:6px;background:var(--bg2);">' +
        '<div style="font-weight:700;font-size:.95rem;margin-bottom:6px;">Urban Renewal Authority (URA)</div>';
      if (ura) {
        var tifText = ura.annual_tif_revenue_estimate_M
          ? '~$' + ura.annual_tif_revenue_estimate_M + 'M/yr TIF capacity'
          : 'TIF capacity not published';
        var plans = (ura.active_plans && ura.active_plans.length)
          ? ura.active_plans.slice(0, 4).join(' · ')
          : 'plan areas not published';
        html += '<div style="font-size:1rem;line-height:1.55;">' +
          '<strong><a href="' + ura.url + '" target="_blank" rel="noopener" style="color:var(--accent);">' +
            ura.name + '</a></strong> — ' + tifText + '.<br>' +
          '<span style="color:var(--muted);"><strong>Active plan areas:</strong> ' + plans + '</span>';
        if (ura.lihtc_track_record) {
          html += '<div style="margin-top:6px;font-size:1rem;color:var(--muted);font-style:italic;">' +
            '<strong style="font-style:normal;color:var(--text);">LIHTC track record:</strong> ' + ura.lihtc_track_record +
          '</div>';
        }
        html += '</div>';
      } else {
        html += '<div style="font-size:1rem;color:var(--muted);line-height:1.55;">' +
          'No active URA on file for ' + jurisName + '. Smaller cities sometimes operate via a Downtown Development Authority (DDA) or county economic-development arm — worth confirming with the municipality directly.' +
        '</div>';
      }
      html += '</div>';

      // 2. Opportunity Zone overlap
      html += '<div style="margin:10px 0;padding:10px 12px;border-radius:6px;background:var(--bg2);">' +
        '<div style="font-weight:700;font-size:.95rem;margin-bottom:6px;">Opportunity Zone overlap</div>';
      if (ozCount > 0) {
        html += '<div style="font-size:1rem;line-height:1.55;">' +
          '<strong>' + ozCount + ' designated OZ tract' + (ozCount === 1 ? '' : 's') + '</strong> in ' +
          countyName + '. Property within these tracts qualifies for federal capital-gains deferral via Qualified Opportunity Fund equity — stacks with LIHTC + state credit.<br>' +
          '<a href="https://www.cdfifund.gov/opportunity-zones" target="_blank" rel="noopener" style="color:var(--accent);">HUD CDFI OZ map ↗</a>' +
        '</div>';
      } else {
        html += '<div style="font-size:1rem;color:var(--muted);">' +
          'No Opportunity Zones designated in ' + countyName + '. OZ designations are permanent (2018 selections) — no path to add new ones.' +
        '</div>';
      }
      html += '</div>';

      // 3. Adaptive-reuse pattern menu (collapsed by default)
      html += '<details style="margin:10px 0;padding:10px 12px;border-radius:6px;background:var(--bg2);">' +
        '<summary style="cursor:pointer;font-weight:700;font-size:.95rem;">' +
          'Adaptive-reuse patterns to evaluate ' +
          '<span style="color:var(--muted);font-weight:400;font-size:1rem;">(' +
            Object.keys(patterns).length + ' patterns · cost · timeline · CO examples)</span>' +
        '</summary>' +
        '<div style="margin-top:10px;display:grid;grid-template-columns:repeat(auto-fit, minmax(min(280px, 100%), 1fr));gap:10px;">';
      Object.keys(patterns).forEach(function (key) {
        var p = patterns[key];
        var pmeta = PATTERN_LABELS[key] || { icon: '🏗️', label: key.replace(/_/g, ' ') };
        html += '<div style="padding:10px 12px;border:1px solid var(--border);border-radius:5px;font-size:1rem;line-height:1.55;">' +
          '<div style="font-weight:700;margin-bottom:4px;">' + pmeta.icon + ' ' + pmeta.label + '</div>' +
          '<div style="color:var(--muted);">' +
            '<strong style="color:var(--text);">Cost:</strong> $' + (p.typical_cost_per_unit_K || '—') + 'K/unit · ' +
            '<strong style="color:var(--text);">Timeline:</strong> ' + (p.typical_timeline_months || '—') + ' months' +
          '</div>' +
          '<div style="margin-top:4px;color:var(--muted);">' + (p.what_it_is || '') + '</div>';
        if (p.colorado_examples && p.colorado_examples.length) {
          html += '<div style="margin-top:4px;color:var(--muted);font-size:1rem;">' +
            '<strong style="color:var(--text);">CO examples:</strong> ' + p.colorado_examples.slice(0, 2).join(' · ') +
          '</div>';
        }
        html += '</div>';
      });
      html += '</div></details>';

      // 4. Tools
      html += '<div style="margin:10px 0;font-size:1rem;color:var(--muted);">' +
        '<strong>Environmental + acquisition tools:</strong> ' +
        '<a href="https://www.epa.gov/brownfields" target="_blank" rel="noopener" style="color:var(--accent);">EPA Brownfields ↗</a> · ' +
        '<a href="https://cdphe.colorado.gov/hm/voluntary-cleanup" target="_blank" rel="noopener" style="color:var(--accent);">CO Voluntary Cleanup ↗</a> · ' +
        '<a href="https://cdphe.colorado.gov/hm/brownfields" target="_blank" rel="noopener" style="color:var(--accent);">CO Brownfields RLF ↗</a> · ' +
        '<a href="https://www.nps.gov/subjects/taxincentives/index.htm" target="_blank" rel="noopener" style="color:var(--accent);">Federal Historic Tax Credit ↗</a>' +
      '</div>';
      html += '<p style="font-size:1rem;color:var(--muted);font-style:italic;margin:6px 0 0;">' +
        'Source: DOLA URA registry; HUD CDFI Opportunity Zones (2018 designations); COHO adaptive-reuse reference (CHFA + Novogradac case studies). ' +
        'URA active plans + TIF capacity change frequently — confirm with the URA executive director before pitching.' +
      '</p>';

      panel.innerHTML = html;
      panel.hidden = false;
    }).catch(function () { panel.hidden = true; });
  }

  function renderWageAffordability(profile, lehd, countyFips5) {
    var panel = document.getElementById('wagesVsAffordPanel');
    if (!panel) return;
    var u = U();
    var fmtMoney = u.fmtMoney;
    var fmtNum = u.fmtNum;

    var homeInfo = homeValueInfo(profile);
    var medHomeVal = Number(homeInfo.value);
    var medRent    = Number(profile && profile.DP04_0134E);
    var medHHI     = Number(profile && profile.DP03_0062E);

    // ── Required incomes ──────────────────────────────────────────────
    // Rent: 30%-of-gross convention. Required annual = monthly × 40.
    var rentReqAnnual = Number.isFinite(medRent) && medRent > 0
      ? medRent * 12 / 0.30 : null;
    var rentReqHourly = rentReqAnnual ? rentReqAnnual / 2080 : null;

    // Buy: reuse the same computeIncomeNeeded the Income-to-Buy stat tile
    // uses so the numbers are consistent across the page.
    var buyRes = (typeof u.computeIncomeNeeded === 'function' && !homeInfo.suppressIncomeToOwn)
      ? u.computeIncomeNeeded(medHomeVal) : null;
    var buyReqAnnual = buyRes && Number.isFinite(buyRes.annualIncome)
      ? buyRes.annualIncome : null;
    var buyReqHourly = buyReqAnnual ? buyReqAnnual / 2080 : null;

    // AMI-60% LIHTC unit: required income to afford = 60% × HUD 4-person AMI
    // for the containing county. The CHFA §42 rent ceiling = 30% × that.
    // If HUD cache hasn't loaded for this geography, fall back to 60% of
    // median HHI as a conservative proxy with a "(approximated)" tag.
    var ami60Annual = null;
    var ami60IsApprox = false;
    try {
      // HudFmr is loaded by data-connectors/hud-fmr.js and exposed globally.
      // getIncomeLimitsByFips returns the per-county record with the AMI
      // 4-person value HUD publishes annually for the LIHTC reference unit.
      var il = (window.HudFmr && typeof window.HudFmr.getIncomeLimitsByFips === 'function')
        ? window.HudFmr.getIncomeLimitsByFips(countyFips5) : null;
      var ami4p = il && (il.ami_4person || il.ami_4 || il.ami || null);
      if (Number.isFinite(Number(ami4p)) && Number(ami4p) > 0) {
        ami60Annual = Number(ami4p) * 0.60;
      }
    } catch (_) { /* no-op */ }
    // F224 — Subscribe to HudFmr:loaded so we re-render when the data finally
    // arrives. Without this, a cold-load that hit the renderer before HudFmr
    // resolved would PERMANENTLY show the `medHHI × 0.60` approximation —
    // never recovering even after the real number was available 50ms later.
    if (!ami60Annual && window.HudFmr && typeof window.HudFmr.load === 'function') {
      // Trigger load (idempotent) + listen once for the resolve event.
      try { window.HudFmr.load(); } catch (_) {}
      var _reRender = function () {
        document.removeEventListener('HudFmr:loaded', _reRender);
        renderWageAffordability(profile, lehd, countyFips5);
      };
      document.addEventListener('HudFmr:loaded', _reRender, { once: true });
    }
    if (!ami60Annual && Number.isFinite(medHHI) && medHHI > 0) {
      ami60Annual = medHHI * 0.60;
      ami60IsApprox = true;
    }
    var ami60Hourly = ami60Annual ? ami60Annual / 2080 : null;

    // ── LEHD wage tier shares for "% workers earning enough" ──────────
    // LEHD WAC wage bins: CE01 ≤ $1,250/mo (~$15K/yr), CE02 $1,251-$3,333/mo
    // (~$15K-$40K/yr), CE03 > $3,333/mo (~$40K+). We approximate the share
    // of workers earning ≥ a target by checking which tier the target falls
    // into + adding the higher tiers in full.
    var dist = lehd && u.calculateWageDistribution
      ? u.calculateWageDistribution(lehd) : null;
    var totalJobs = dist ? (dist.low + dist.medium + dist.high) : 0;
    function _shareEarningAtLeast(annualTarget) {
      if (!dist || !totalJobs) return null;
      // < $15K → all three tiers cover the requirement
      if (annualTarget <= 15000) return 1.0;
      // $15K-$40K → medium + high cover it (rough — we don't know the
      // distribution within medium, so we assume midpoint $27.5K as the
      // medium tier's center; if target > $27.5K, only high covers).
      if (annualTarget < 27500) {
        return (dist.medium + dist.high) / totalJobs;
      }
      if (annualTarget < 40000) {
        // Partial credit within medium: linear from 100% of medium at
        // $15K target → 0% of medium at $40K target. Approximate as 1 -
        // ((target - 15K) / 25K).
        var partial = 1 - ((annualTarget - 15000) / 25000);
        return ((dist.medium * Math.max(0, partial)) + dist.high) / totalJobs;
      }
      // > $40K → only high tier earns enough. Above some reasonable
      // ceiling ($120K) we extrapolate that even high-tier shrinks; for
      // simplicity we treat anything above the threshold as "high" then
      // apply a linear haircut from $40K (100% of high) to $150K (10% of
      // high) since we have no data on the high-tier distribution.
      if (annualTarget < 150000) {
        var highPartial = 1 - ((annualTarget - 40000) / 110000) * 0.9;
        return (dist.high * Math.max(0.1, highPartial)) / totalJobs;
      }
      return (dist.high * 0.1) / totalJobs;
    }

    var rentShare = _shareEarningAtLeast(rentReqAnnual);
    var buyShare = _shareEarningAtLeast(buyReqAnnual);
    var amiShare = _shareEarningAtLeast(ami60Annual);

    // ── Render ────────────────────────────────────────────────────────
    function _row(label, baseAmt, reqAnnual, reqHourly, share, isApprox) {
      var reqAnnStr = reqAnnual ? fmtMoney(reqAnnual) : '—';
      var reqHrStr = reqHourly ? '$' + reqHourly.toFixed(2) + '/hr' : '—';
      var baseStr = baseAmt ? fmtMoney(baseAmt) : '—';
      var shareStr = (share != null) ? (share * 100).toFixed(0) + '%' : '—';
      var shareColor = (share == null) ? 'var(--muted)' :
        share >= 0.60 ? 'var(--good)' :
        share >= 0.30 ? 'var(--warn)' : 'var(--bad)';
      var hhiCmp = (Number.isFinite(medHHI) && medHHI > 0 && reqAnnual)
        ? (reqAnnual / medHHI * 100).toFixed(0) + '% of median HH income'
        : '';
      return '<tr>' +
        '<td style="padding:6px 8px;border-bottom:1px solid var(--border);font-weight:600;">' + label + (isApprox ? ' <span style="font-size:1rem;color:var(--muted);font-weight:400;">(approximated)</span>' : '') + '</td>' +
        '<td style="padding:6px 8px;border-bottom:1px solid var(--border);text-align:right;">' + baseStr + '</td>' +
        '<td style="padding:6px 8px;border-bottom:1px solid var(--border);text-align:right;font-weight:700;color:var(--text-strong);">' + reqAnnStr + '</td>' +
        '<td style="padding:6px 8px;border-bottom:1px solid var(--border);text-align:right;color:var(--accent);font-weight:600;">' + reqHrStr + '</td>' +
        '<td style="padding:6px 8px;border-bottom:1px solid var(--border);text-align:right;color:var(--muted);font-size:1rem;">' + hhiCmp + '</td>' +
        '<td style="padding:6px 8px;border-bottom:1px solid var(--border);text-align:right;color:' + shareColor + ';font-weight:700;">' + shareStr + '</td>' +
      '</tr>';
    }

    var rowsHtml = '';
    rowsHtml += _row('Rent the median apartment',  medRent,    rentReqAnnual, rentReqHourly, rentShare, false);
    var buyLabel = 'Buy the median home';
    if (homeInfo.display) {
      buyLabel += ' <span style="font-size:1rem;color:var(--muted);font-weight:400;">(' + escHtml(homeInfo.sourceLabel) + ')</span>';
    }
    if (homeInfo.suppressIncomeToOwn) {
      buyLabel += ' <span style="font-size:1rem;color:var(--warn);font-weight:400;">(suppressed)</span>';
    }
    rowsHtml += _row(buyLabel, medHomeVal, buyReqAnnual,  buyReqHourly,  buyShare,  false);
    rowsHtml += _row('Afford an AMI-60% LIHTC unit', null,     ami60Annual,   ami60Hourly,   amiShare,  ami60IsApprox);

    // F231 — NLIHC Out of Reach county-level "housing wage" benchmark.
    // Loaded async; appended to the panel as a new section below the
    // main table when the fetch resolves. The "housing wage" is the
    // hourly wage a full-time renter needs to afford the HUD 2-BR FMR
    // without spending more than 30% of income on housing.
    var panel = document.getElementById('wagesVsAffordPanel');
    if (panel && countyFips5) {
      fetch('data/affordable-housing/nlihc-out-of-reach-co.json').then(function (r) {
        return r.ok ? r.json() : null;
      }).then(function (j) {
        if (!j || !j.by_county) return;
        var rec = j.by_county[countyFips5];
        var state = j.state_summary || {};
        if (!rec) {
          // Fall back to state aggregate
          rec = {
            county_name: 'Colorado (state aggregate)',
            two_br_housing_wage: state.two_br_housing_wage,
            one_br_housing_wage: state.one_br_housing_wage,
            renter_mean_wage: state.renter_mean_hourly_wage,
            gap_2br: state.affordability_gap_per_hour,
            notes: 'No county row in the file, so the state figures are shown.'
          };
        }
        // Absent is not zero: a missing NLIHC value prints as unavailable.
        function wage(v) {
          return (typeof v === 'number' && Number.isFinite(v) && v > 0) ? '$' + v.toFixed(2) + '/hr' : 'Not published';
        }
        var gapKnown = typeof rec.gap_2br === 'number' && Number.isFinite(rec.gap_2br);
        var gapText = gapKnown
          ? (rec.gap_2br > 0 ? '$' + rec.gap_2br.toFixed(2) + '/hr short' : '$' + Math.abs(rec.gap_2br).toFixed(2) + '/hr above')
          : 'Not available';
        var areaNote = rec.nlihc_area && rec.nlihc_area !== rec.county_name + ' County'
          ? 'Rent and housing wage are for HUD\'s ' + rec.nlihc_area + ' rent area; the renter wage is this county\'s own. '
          : '';
        var addendum = document.createElement('div');
        addendum.style.cssText = 'margin-top:14px;padding:.6rem .8rem;background:var(--accent-dim);border-left:3px solid var(--accent);border-radius:0 4px 4px 0;font-size:1rem;line-height:1.5;';
        addendum.innerHTML =
          '<div style="font-weight:700;color:var(--accent);margin-bottom:.3rem;">🏠 NLIHC Out of Reach — ' + rec.county_name + ' housing wage</div>' +
          '<div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(min(140px, 100%), 1fr));gap:.4rem .8rem;margin-bottom:.4rem;">' +
            '<div><span style="color:var(--muted);font-size:1rem;">2-BR housing wage:</span><br><strong>' + wage(rec.two_br_housing_wage) + '</strong></div>' +
            '<div><span style="color:var(--muted);font-size:1rem;">1-BR housing wage:</span><br><strong>' + wage(rec.one_br_housing_wage) + '</strong></div>' +
            '<div><span style="color:var(--muted);font-size:1rem;">Average renter wage:</span><br><strong>' + wage(rec.renter_mean_wage) + '</strong></div>' +
            '<div><span style="color:var(--muted);font-size:1rem;">Renter wage vs 2-BR housing wage:</span><br><strong style="color:' + (!gapKnown ? 'var(--muted)' : rec.gap_2br > 12 ? 'var(--bad)' : rec.gap_2br > 0 ? 'var(--warn)' : 'var(--good)') + ';">' + gapText + '</strong></div>' +
          '</div>' +
          '<p style="margin:.2rem 0 .3rem;color:var(--text);">' + areaNote + (rec.renter_wage_unavailable_reason || rec.notes || '') + '</p>' +
          '<p style="margin:.2rem 0 0;font-size:1rem;color:var(--muted);">' +
            'Source: <a href="' + ((j.meta && j.meta.source_url) || 'https://nlihc.org/oor') + '" target="_blank" rel="noopener" style="color:var(--accent);">NLIHC ' + ((j.meta && j.meta.report_name) || 'Out of Reach') + '</a>' +
            (j.meta && j.meta.released ? ', released ' + j.meta.released : '') + ' · ' +
            'The housing wage is what a full-time worker needs per hour to pay HUD\'s 2-BR Fair Market Rent at 30% of income. The renter wage is NLIHC\'s estimated average for renters in the county.' +
          '</p>';
        panel.appendChild(addendum);
      }).catch(function () { /* silent */ });
    }

    // F243 — Render the downtown-redevelopment panel for this HNA jurisdiction.
    // Same data set as the OF detail panel (F236): URA presence, OZ overlap,
    // adaptive-reuse pattern menu. Lazy-fetches all three files in parallel
    // then renders. Non-blocking; hides on failure.
    _renderHnaRedevPanel(profile, countyFips5);

    var tableHtml = '<div style="overflow-x:auto;">' +
      '<table style="width:100%;border-collapse:collapse;font-size:1rem;margin-top:8px;">' +
      '<thead><tr style="background:var(--bg2);">' +
        '<th data-tip="The home being afforded: renting at the local median, buying at the median value, or a tax-credit unit at 60% of area median income." style="padding:8px;text-align:left;font-weight:700;border-bottom:2px solid var(--border);">Housing target</th>' +
        '<th data-tip="Monthly housing cost: median gross rent (ACS) or the monthly mortgage payment, taxes and insurance." style="padding:8px;text-align:right;font-weight:700;border-bottom:2px solid var(--border);">Cost</th>' +
        '<th data-tip="Yearly household income needed so the cost is no more than 30% of gross income." style="padding:8px;text-align:right;font-weight:700;border-bottom:2px solid var(--border);">Income needed</th>' +
        '<th data-tip="The income needed divided by 2,080 hours (40 hours a week, 52 weeks)." style="padding:8px;text-align:right;font-weight:700;border-bottom:2px solid var(--border);">Hourly wage</th>' +
        '<th data-tip="The income needed as a share of the local median household income (ACS DP03)." style="padding:8px;text-align:right;font-weight:700;border-bottom:2px solid var(--border);">vs. median HHI</th>' +
        '<th data-tip="Share of jobs located here that pay at least the income needed (LEHD LODES earnings tiers)." style="padding:8px;text-align:right;font-weight:700;border-bottom:2px solid var(--border);">Workers who qualify</th>' +
      '</tr></thead><tbody>' + rowsHtml + '</tbody></table></div>';

    // ── Methodology footer ────────────────────────────────────────────
    var notesHtml = '<details style="margin-top:12px;">' +
      '<summary style="cursor:pointer;font-size:1rem;color:var(--muted);font-weight:600;">Methodology &amp; sources</summary>' +
      '<ul style="margin:8px 0 0;padding-left:20px;font-size:1rem;color:var(--muted);line-height:1.55;">' +
        '<li><strong>30% rule:</strong> standard housing affordability convention — gross income × 30% = max housing payment. Required annual = monthly cost × 12 ÷ 0.30; hourly = annual ÷ 2,080 (40hr × 52wk).</li>' +
        '<li><strong>Buy assumptions:</strong> ' + Math.round(((u.AFFORD && u.AFFORD.downPaymentPct) || 0.10) * 100) + '% down, 30-year mortgage at ' +
          (u.AFFORD && Number.isFinite(u.AFFORD.rateAnnual)
            ? (u.AFFORD.rateAnnual * 100).toFixed(2) + '% (' + escHtml(u.AFFORD.rateSource) + ')'
            : 'a rate that did not load') + ', property tax, insurance and mortgage insurance when the down payment is under 20%. The same assumptions as the Income Needed to Buy figure above.</li>' +
        '<li><strong>AMI-60% LIHTC:</strong> 60% × HUD 4-person Area Median Income for the containing county. Tax-credit units are restricted to tenants at or below 60% AMI — this is the income they need.</li>' +
        '<li><strong>"Workers who qualify":</strong> share of local LEHD WAC jobs earning at least the required income. Computed from the three LEHD earnings tiers (about $15,000 a year or less, $15,000 to $40,000, and over $40,000), with linear interpolation within each tier.</li>' +
        '<li><strong>Sources:</strong> ' +
          '<a href="https://data.census.gov/table/ACSDP5Y2024.DP04" target="_blank" rel="noopener" class="hna-source-link">ACS DP04</a> (rent + home value), ' +
          '<a href="https://data.census.gov/table/ACSDP5Y2024.DP03" target="_blank" rel="noopener" class="hna-source-link">ACS DP03</a> (median HHI), ' +
          '<a href="https://www.huduser.gov/portal/datasets/il.html" target="_blank" rel="noopener" class="hna-source-link">HUD Income Limits</a> (4-person AMI), ' +
          '<a href="https://lehd.ces.census.gov/data/lodes/LODES8/" target="_blank" rel="noopener" class="hna-source-link">LEHD LODES8 WAC</a> (wage tiers).</li>' +
      '</ul></details>';

    panel.innerHTML = tableHtml + notesHtml;
  }

  // ──────────────────────────────────────────────────────────────────
  // F199 + F200 — County-level historical trends (affordability + permits)
  // ──────────────────────────────────────────────────────────────────
  //
  // F199 (decade trend) reads only data/hna/place-decade-trends.json; the
  // county series in data/co-housing-costs/county-trends.json does not match
  // the published ACS county estimates, so it is no longer shown (D1).
  // F200 (permits) reads data/hna/permits.json, built from the Census BPS
  // annual county and place files.
  var _permitsBpsCache = null;
  function _loadPermitsBps() {
    if (_permitsBpsCache !== null) return Promise.resolve(_permitsBpsCache);
    return fetch('data/hna/permits.json')
      .then(function (r) { return r.ok ? r.json() : { counties: {}, places: {} }; })
      .then(function (j) { _permitsBpsCache = j; return j; })
      .catch(function (e) {
        console.warn('[HNA] permits.json load failed', e);
        _permitsBpsCache = { counties: {}, places: {} };
        return _permitsBpsCache;
      });
  }

  // F226 — Place-level companion to county-trends.json, built by
  // scripts/hna/build_place_decade_trends.py from real place-geography ACS
  // 2009/2014/2024 vintages (not scaled from the county). Only covers
  // places with a full 2009→2024 history — see that script's own docstring
  // for why a partial history is omitted rather than shown incomplete.
  // Same tolerate-misses pattern as _loadPermitsBps.
  var _placeTrendsCache = null;
  function _loadPlaceTrends() {
    if (_placeTrendsCache !== null) return Promise.resolve(_placeTrendsCache);
    return fetch('data/hna/place-decade-trends.json')
      .then(function (r) { return r.ok ? r.json() : { places: {} }; })
      .then(function (j) { _placeTrendsCache = j; return j; })
      .catch(function (e) {
        console.warn('[HNA] place-decade-trends.json load failed', e);
        _placeTrendsCache = { places: {} };
        return _placeTrendsCache;
      });
  }

  // F226b — The panel's intro paragraph (#decadeAffordTrendIntro) and its
  // source badge (data-source on the enclosing .chart-card) are authored in
  // housing-needs-assessment.html with the COUNTY wording: county-trends.json
  // is built from the ACS detail tables B25064 / B19013 / B25070 and every
  // selection inherited it when the panel shipped. A place served from
  // place-decade-trends.json shows that place's own ACS cohorts, built from
  // the DP03 / DP04 profile tables (the per-vintage variable IDs are recorded
  // in that file's meta.vintage_variables), so both strings must follow
  // whichever file served the cohorts. The county wording is repeated here
  // verbatim so a county selection after a place selection restores it.
  var DECADE_TREND_COPY = {
    county: {
      intro: 'Rent, home prices, and income compared to 2009 — does housing pace incomes, or outpace them? ' +
        'Combines three publicly-available series at the county level. Sources: Census ACS 5-yr (2009, 2014, 2024); ' +
        'FHFA House Price Index (annual, <a href="https://www.fhfa.gov/data/hpi" target="_blank" rel="noopener">FHFA HPI</a>); ' +
        'DOLA State Demography Office 2024 mid-projection for population context.',
      source: 'ACS 5-yr cohorts (B25064 median gross rent, B19013 median HH income, B25070 rent burden) + FHFA House Price Index',
      vintage: 'ACS 2009/2014/2024 cohorts · FHFA HPI annual'
    },
    // Place cohorts come from the DP03/DP04 profile tables at place geography.
    // The FHFA index is only claimed when the record actually carries one:
    // today every covered place has hpi null (the tract HPI file has no
    // change_15y for them), the home-price card shows "—", and the provenance
    // line already omits its FHFA sentence — the intro and badge must too.
    place: {
      intro: 'Rent, home prices, and income compared to 2009 — does housing pace incomes, or outpace them? ' +
        'Combines publicly-available series for this place\'s own geography, not the county\'s. ' +
        'Sources: Census ACS 5-yr profile tables DP03 (median household income) and DP04 (median gross rent, rent burden) ' +
        'at place geography (2009, 2014, 2024); FHFA House Price Index (annual, ' +
        '<a href="https://www.fhfa.gov/data/hpi" target="_blank" rel="noopener">FHFA HPI</a>, tract index aggregated to the place).',
      // Static fallback when the place file carries no meta.vintage_variables;
      // _placeDecadeSourceLine() prefers the IDs the file itself declares.
      source: 'ACS 5-yr place-geography cohorts (DP03 median HH income, DP04 median gross rent and GRAPI rent-burden bins) + FHFA House Price Index',
      vintage: 'ACS 2009/2014/2024 cohorts · FHFA HPI annual'
    },
    'place-no-hpi': {
      intro: 'Rent and income compared to 2009 — does housing pace incomes, or outpace them? ' +
        'Uses publicly-available series for this place\'s own geography, not the county\'s. ' +
        'Sources: Census ACS 5-yr profile tables DP03 (median household income) and DP04 (median gross rent, rent burden) ' +
        'at place geography (2009, 2014, 2024). No FHFA house-price index is published for this place, ' +
        'so the home-price card shows no value.',
      source: 'ACS 5-yr place-geography cohorts (DP03 median HH income, DP04 median gross rent and GRAPI rent-burden bins)',
      // The badge's vintage chip is authored as "… · FHFA HPI annual"; without
      // an HPI that chip would claim the index too.
      vintage: 'ACS 2009/2014/2024 cohorts'
    }
  };

  /**
   * Source-badge text for the place path, built from the variable IDs the
   * place file says it fetched per vintage (they differ across vintages —
   * see build_place_decade_trends.py's VINTAGE_VARIABLES) so the citation
   * can't drift from the builder. Falls back to the static place wording.
   */
  function _placeDecadeSourceLine(meta, hasHpi) {
    var fallback = DECADE_TREND_COPY[hasHpi ? 'place' : 'place-no-hpi'].source;
    var vv = meta && meta.vintage_variables;
    if (!vv || typeof vv !== 'object') return fallback;
    function ids(fields) {
      var out = [];
      Object.keys(vv).sort().forEach(function (year) {
        fields.forEach(function (f) {
          var id = vv[year] && vv[year][f];
          if (id && out.indexOf(id) < 0) out.push(id);
        });
      });
      return out.join('/');
    }
    var income = ids(['income']);
    var rent = ids(['rent']);
    var grapi = ids(['grapi_30_34', 'grapi_35_plus']);
    if (!income || !rent) return fallback;
    return 'ACS 5-yr place-geography cohorts (' + income + ' median HH income, ' + rent + ' median gross rent' +
      (grapi ? ', ' + grapi + ' GRAPI rent-burden bins' : '') + ')' +
      (hasHpi ? ' + FHFA House Price Index' : '');
  }

  /**
   * Point the panel's intro copy and source badge at whichever file served
   * the cohorts. `mode` is 'county', 'place' or 'place-no-hpi'; `sourceText` overrides the
   * mode's default badge text (the place path passes the file-derived line).
   */
  function _applyDecadeTrendCopy(panel, mode, sourceText) {
    var copy = DECADE_TREND_COPY[mode] || DECADE_TREND_COPY.county;
    var card = panel && panel.closest ? panel.closest('.chart-card') : null;
    var intro = document.getElementById('decadeAffordTrendIntro');
    // The authored paragraph is the county wording; only rewrite it when the
    // path actually changes, so a county re-render leaves the glossary's
    // inline tooltips on the original text alone.
    var current = intro ? (intro.getAttribute('data-decade-copy') || 'county') : mode;
    if (intro && current !== mode) {
      intro.innerHTML = copy.intro;
      intro.setAttribute('data-decade-copy', mode);
      // glossary.js remembers "already wrapped" per section, so the replaced
      // prose would otherwise never get its ACS / DOLA tooltips back.
      if (window.CohoGlossary && typeof window.CohoGlossary.forget === 'function') {
        window.CohoGlossary.forget(card || intro);
      }
    }
    if (!card) return;
    var source = sourceText || copy.source;
    card.setAttribute('data-source', source);
    if (copy.vintage) card.setAttribute('data-vintage', copy.vintage);
    // source-badge.js renders the badge once from data-source at page load
    // and its attach() is a no-op on a card that already carries one, so an
    // attribute change alone would leave the stale citation on screen. Drop
    // the badge and rebuild it from the updated attributes.
    var stale = card.querySelector(':scope > .chart-source');
    if (stale) stale.remove();
    if (window.SourceBadge && typeof window.SourceBadge.attach === 'function') {
      window.SourceBadge.attach(card, {
        source:     source,
        url:        card.getAttribute('data-source-url')  || null,
        vintage:    card.getAttribute('data-vintage')     || null,
        sourceType: card.getAttribute('data-source-type') || null
      });
    }
  }

  /**
   * F199 — Decade affordability trend. Three ACS cohorts (2009 / 2014 / 2024)
   * × {median rent, median HHI, rent burden 30+} plus FHFA HPI relative to
   * the 15-year baseline (= 2009). Renders:
   *   1. Summary cards: rent change, income change, HPI change, burden change
   *   2. Side-by-side bar chart (2009 vs 2014 vs 2024) for rent + income
   *   3. Affordability ratio table: annual rent / annual income at each cohort
   *      → tells you whether housing got more or less affordable.
   *
   * F226 — For a place selection, tries data/hna/place-decade-trends.json
   * FIRST (real place-geography ACS cohorts, built by
   * scripts/hna/build_place_decade_trends.py) and only falls back to the
   * county-inherits behavior below when that place isn't covered there
   * (not every place has a reliable 2009 ACS 5-yr estimate — see that
   * script's docstring). A county selection always uses the county file.
   */
  function _paintDecadeTrend(panel, u, fmtMoney, cohorts, hpi, scopeBanner) {
      var first = cohorts[0];
      var last  = cohorts[cohorts.length - 1];
      hpi = hpi || {};

      function _pctChange(a, b) {
        if (!a || !b || a <= 0) return null;
        return (b - a) / a;
      }
      function _fmtPctChange(p) {
        if (p == null) return '—';
        var s = (p * 100).toFixed(0);
        return (p >= 0 ? '+' : '') + s + '%';
      }
      function _fmtSpread(p, isGood) {
        // isGood = positive change is favorable (e.g. income growth).
        // For rent + HPI + burden, positive change is unfavorable.
        if (p == null) return 'var(--muted)';
        if (isGood) return p >= 0 ? 'var(--good)' : 'var(--bad)';
        return p <= 0 ? 'var(--good)' : (p < 0.3 ? 'var(--warn)' : 'var(--bad)');
      }

      var rentChange = _pctChange(first.median_gross_rent, last.median_gross_rent);
      var incomeChange = _pctChange(first.median_hh_income, last.median_hh_income);
      var hpiChange = hpi.change_15y_pct != null ? hpi.change_15y_pct : null;
      var burdenChange = _pctChange(first.rent_burden_30_plus, last.rent_burden_30_plus);

      // Affordability ratio: annual rent / annual income (lower = more affordable).
      function _affordRatio(c) {
        if (!c.median_gross_rent || !c.median_hh_income) return null;
        return (c.median_gross_rent * 12) / c.median_hh_income;
      }

      // ── Summary cards ──────────────────────────────────────────────
      var cardsHtml = '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(180px, 100%),1fr));gap:10px;margin-bottom:14px;">' +
        '<div style="padding:10px;border:1px solid var(--border);border-radius:var(--radius);background:var(--card);">' +
          '<div style="font-size:1rem;color:var(--muted);">Median rent change</div>' +
          '<div style="font-size:1.4rem;font-weight:800;color:' + _fmtSpread(rentChange, false) + ';">' + _fmtPctChange(rentChange) + '</div>' +
          '<div style="font-size:1rem;color:var(--muted);">' + fmtMoney(first.median_gross_rent) + ' → ' + fmtMoney(last.median_gross_rent) + ' (' + first.year + '→' + last.year + ')</div>' +
        '</div>' +
        '<div style="padding:10px;border:1px solid var(--border);border-radius:var(--radius);background:var(--card);">' +
          '<div style="font-size:1rem;color:var(--muted);">Median income change</div>' +
          '<div style="font-size:1.4rem;font-weight:800;color:' + _fmtSpread(incomeChange, true) + ';">' + _fmtPctChange(incomeChange) + '</div>' +
          '<div style="font-size:1rem;color:var(--muted);">' + fmtMoney(first.median_hh_income) + ' → ' + fmtMoney(last.median_hh_income) + '</div>' +
        '</div>' +
        '<div style="padding:10px;border:1px solid var(--border);border-radius:var(--radius);background:var(--card);">' +
          '<div style="font-size:1rem;color:var(--muted);">FHFA home price index (15y)</div>' +
          '<div style="font-size:1.4rem;font-weight:800;color:' + _fmtSpread(hpiChange, false) + ';">' + _fmtPctChange(hpiChange) + '</div>' +
          '<div style="font-size:1rem;color:var(--muted);">' + (hpi.base_15y != null ? hpi.base_15y.toFixed(0) : '—') + ' → ' + (hpi.latest != null ? hpi.latest.toFixed(0) : '—') + ' (FHFA index)</div>' +
        '</div>' +
        '<div style="padding:10px;border:1px solid var(--border);border-radius:var(--radius);background:var(--card);">' +
          '<div style="font-size:1rem;color:var(--muted);">Rent burden 30%+ change</div>' +
          '<div style="font-size:1.4rem;font-weight:800;color:' + _fmtSpread(burdenChange, false) + ';">' + _fmtPctChange(burdenChange) + '</div>' +
          '<div style="font-size:1rem;color:var(--muted);">' + (first.rent_burden_30_plus != null ? (first.rent_burden_30_plus * 100).toFixed(0) + '%' : '—') + ' → ' + (last.rent_burden_30_plus != null ? (last.rent_burden_30_plus * 100).toFixed(0) + '%' : '—') + ' of renters</div>' +
        '</div>' +
      '</div>';

      // ── Comparison chart canvas + affordability ratio table ────────
      var canvasId = 'chartDecadeAffordTrend';
      var tableId = 'decadeAffordRatioTable';
      var chartHtml = '<div class="chart-box" style="position:relative;height:280px;"><canvas id="' + canvasId + '" role="img" aria-label="Rent and income trend over time"></canvas></div>';

      var ratioRows = cohorts.map(function (c) {
        var r = _affordRatio(c);
        var rStr = r != null ? (r * 100).toFixed(1) + '%' : '—';
        var rColor = r == null ? 'var(--muted)' : (r < 0.20 ? 'var(--good)' : r < 0.30 ? 'var(--warn)' : 'var(--bad)');
        return '<tr>' +
          '<td style="padding:5px 8px;border-bottom:1px solid var(--border);font-weight:600;">' + c.year + '</td>' +
          '<td style="padding:5px 8px;border-bottom:1px solid var(--border);text-align:right;">' + (c.median_gross_rent ? fmtMoney(c.median_gross_rent) + '/mo' : '—') + '</td>' +
          '<td style="padding:5px 8px;border-bottom:1px solid var(--border);text-align:right;">' + (c.median_hh_income ? fmtMoney(c.median_hh_income) : '—') + '</td>' +
          '<td style="padding:5px 8px;border-bottom:1px solid var(--border);text-align:right;color:' + rColor + ';font-weight:700;">' + rStr + '</td>' +
          '<td style="padding:5px 8px;border-bottom:1px solid var(--border);text-align:right;">' + (c.rent_burden_30_plus != null ? (c.rent_burden_30_plus * 100).toFixed(1) + '%' : '—') + '</td>' +
        '</tr>';
      }).join('');
      var tableHtml = '<div style="overflow-x:auto;margin-top:14px;"><table id="' + tableId + '" style="width:100%;border-collapse:collapse;font-size:1rem;">' +
        '<thead><tr style="background:var(--bg2);">' +
          '<th data-tip="The 5-year American Community Survey period each row comes from, named by its last year." style="padding:8px;text-align:left;border-bottom:2px solid var(--border);">ACS vintage</th>' +
          '<th data-tip="Median gross rent, including utilities (ACS DP04)." style="padding:8px;text-align:right;border-bottom:2px solid var(--border);">Median rent</th>' +
          '<th data-tip="Median household income (ACS DP03)." style="padding:8px;text-align:right;border-bottom:2px solid var(--border);">Median HH income</th>' +
          '<th data-tip="A year of median rent divided by median household income." style="padding:8px;text-align:right;border-bottom:2px solid var(--border);">Rent ÷ income</th>' +
          '<th data-tip="Share of renter households paying 30% or more of income on rent (ACS DP04)." style="padding:8px;text-align:right;border-bottom:2px solid var(--border);">Renters burdened (30% or more)</th>' +
        '</tr></thead><tbody>' + ratioRows + '</tbody></table></div>' +
        '<p style="margin:8px 0 0;font-size:1rem;color:var(--muted);line-height:1.5;">' +
          '<strong>Reading this:</strong> "Rent ÷ income" is the share of pretax median income spent on the median rent. ' +
          'The 30% rule says housing should stay below 30%. Above 30% = the median renter is cost-burdened on the median apartment. ' +
          '<a href="https://data.census.gov/table/ACSDP5Y2024.DP04" target="_blank" rel="noopener" class="hna-source-link">ACS DP04</a>, ' +
          '<a href="https://www.fhfa.gov/data/hpi" target="_blank" rel="noopener" class="hna-source-link">FHFA HPI</a>.' +
        '</p>';

      panel.innerHTML = scopeBanner + cardsHtml + chartHtml + tableHtml;

      // Draw the chart (Chart.js is already loaded for the page)
      var canvas = document.getElementById(canvasId);
      if (!canvas) return;
      var t = chartTheme();
      var fmtNum = u.fmtNum;
      makeChart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: cohorts.map(function (c) { return String(c.year); }),
          datasets: [
            { label: 'Median rent ($/mo)',     data: cohorts.map(function (c) { return c.median_gross_rent; }), backgroundColor: t.c1, yAxisID: 'yRent' },
            { label: 'Median HH income ($/yr)', data: cohorts.map(function (c) { return c.median_hh_income; }),  backgroundColor: t.c3, yAxisID: 'yIncome' }
          ]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: {
            legend: { labels: { color: t.text } },
            tooltip: { callbacks: { label: function (c) { return c.dataset.label + ': ' + fmtMoney(c.parsed.y); } } }
          },
          scales: {
            x:        { ticks: { color: t.muted }, grid: { color: t.border } },
            yRent:    { position: 'left',  title: { display: true, text: 'Rent ($/mo)', color: t.muted }, ticks: { color: t.muted, callback: function (v) { return '$' + fmtNum(v); } }, grid: { color: t.border } },
            yIncome:  { position: 'right', title: { display: true, text: 'Income ($/yr)', color: t.muted }, ticks: { color: t.muted, callback: function (v) { return '$' + fmtNum(v); } }, grid: { drawOnChartArea: false } }
          }
        }
      });
  }

  function renderDecadeAffordTrend(geoType, geoid, contextCounty) {
    var panel = document.getElementById('decadeAffordTrendPanel');
    if (!panel) return;
    var countyFips = (geoType === 'county') ? geoid : contextCounty;
    var u = U();
    var fmtMoney = u.fmtMoney;

    // D1 — The county cohorts in data/co-housing-costs/county-trends.json
    // do not match the published ACS county estimates (Mesa 2024 income
    // $52,000 vs ACS $73,658), and no other county 2009/2014/2024 ACS series
    // exists in the repo. Rather than show wrong history, the whole card is
    // hidden unless this place has its own verified ACS cohorts.
    var card = panel.closest ? panel.closest('.chart-card') : null;
    function _hideCard() {
      _applyDecadeTrendCopy(panel, 'county');
      panel.innerHTML = '';
      if (card) card.style.display = 'none';
    }
    function _showCard() {
      if (card) card.style.display = '';
    }

    if (!countyFips || geoType !== 'place') {
      _hideCard();
      return;
    }

    // A cohort is only usable if it carries a plausible rent AND income. The
    // first live run of build_place_decade_trends.py published 2009/2014
    // cohorts with null rent and "incomes" of 0–11: the ACS profile variable
    // IDs it fetched (DP03_0062E, DP04_0134E, the GRAPI bins) are not stable
    // across vintages, so the historical vintages returned different fields.
    // The builder now requests each vintage's own IDs (VINTAGE_VARIABLES in
    // scripts/hna/build_place_decade_trends.py) and applies the same gate
    // before writing; this client-side check stays as the backstop so a
    // record with any implausible cohort hides the card — never rendered as
    // if it were this place's history.
    function _plausibleCohort(c) {
      return c && Number(c.median_gross_rent) >= 200 && Number(c.median_hh_income) >= 5000;
    }
    _loadPlaceTrends().then(function (data) {
      var rec = data.places && data.places[geoid];
      if (!rec || !rec.acs_cohorts || rec.acs_cohorts.length < 2 || !rec.acs_cohorts.every(_plausibleCohort)) {
        _hideCard();
        return;
      }
      _showCard();
      var cohorts = rec.acs_cohorts.slice().sort(function (a, b) { return a.year - b.year; });
      // No warning banner here — this genuinely IS this place's own data,
      // not the county's. A small provenance line (not styled as a warning)
      // instead, matching how the rest of the page cites place-level ACS.
      var provenanceBanner = '<p style="margin:0 0 .6rem;font-size:.9rem;color:var(--muted);">' +
        'Place-level ACS 5-yr cohorts (' + cohorts[0].year + '–' + cohorts[cohorts.length - 1].year + ') for ' +
        (rec.place_name || 'this place') + (rec.hpi ? '; FHFA home-price index aggregated from Census-tract data.' : '.') +
        '</p>';
      var hasHpi = !!rec.hpi;
      _applyDecadeTrendCopy(panel, hasHpi ? 'place' : 'place-no-hpi', _placeDecadeSourceLine(data.meta, hasHpi));
      _paintDecadeTrend(panel, u, fmtMoney, cohorts, rec.hpi, provenanceBanner);
    });
  }

  /**
   * F200 — Housing type pace (Census BPS annual permits).
   *
   * Bar chart of annual permitted units for the active county over the
   * Census Building Permits Survey vintage range (2020-2024 in the current
   * parquet). Surfaces the relationship between permitting pace and the
   * jurisdiction's housing-gap need.
   *
   * Caveat shown inline: this panel uses the county-by-year trend slice.
   * Census BPS also publishes place records for reporting jurisdictions;
   * unincorporated areas and CDPs are county-permitted and legitimately have
   * no place record.
   */
  function renderHousingTypePace(geoType, geoid, contextCounty) {
    var panel = document.getElementById('housingTypePacePanel');
    if (!panel) return;
    var countyFips = (geoType === 'county') ? geoid : contextCounty;
    var u = U();
    var fmtNum = u.fmtNum;

    if (!countyFips) {
      panel.innerHTML = '<p style="color:var(--muted);font-size:1.133rem;">' +
        'Census BPS publishes place-level permits for reporting jurisdictions; ' +
        'unincorporated areas and CDPs are county-permitted. Pick a county or ' +
        'place inside a county to see permitting pace.</p>';
      return;
    }

    // D1 — Read the Census BPS annual files (data/hna/permits.json). The
    // older county-trends.json permit series did not match BPS (Mesa
    // 2020-2024: 2,188 there vs 5,464 in BPS). A municipality with its own
    // BPS place record shows its own permits; CDPs and unincorporated areas
    // are permitted by the county, so they show the county with a label.
    _loadPermitsBps().then(function (data) {
      var years0 = (data && data.years) || [];
      var placeRec = (geoType === 'place' && data.places) ? data.places[geoid] : null;
      var countyRec = data.counties ? data.counties[countyFips] : null;
      var rec = placeRec || countyRec;
      var usingCounty = !placeRec;
      var permits = [];
      if (rec && Array.isArray(rec.units_total)) {
        for (var pi = 0; pi < years0.length; pi++) {
          var v = rec.units_total[pi];
          if (v != null) permits.push({ year: years0[pi], total_units: Number(v) });
        }
        permits = permits.slice(-5);
      }
      var countyName = countyRec && countyRec.name ? countyRec.name : 'County';
      var scopeBanner = (geoType === 'place' && usingCounty && countyRec)
        ? '<div style="margin:0 0 .75rem;padding:.5rem .75rem;border-left:3px solid var(--warn);background:var(--warn-dim);border-radius:0 4px 4px 0;font-size:1rem;line-height:1.4;color:var(--text);">' +
            '<strong style="color:var(--warn);">' + countyName + ' figures.</strong> ' +
            'This community has no permit record of its own in the Census Building Permits Survey, because its permits are issued by the county. The figures below are for the whole county.' +
          '</div>'
        : '';
      if (!permits.length) {
        panel.innerHTML = '<p style="color:var(--muted);font-size:1.133rem;">' +
          'Census Building Permits Survey figures are not available for this area.</p>';
        return;
      }
      var years = permits.map(function (p) { return p.year; });
      var units = permits.map(function (p) { return p.total_units; });
      var total = units.reduce(function (s, n) { return s + n; }, 0);
      var avgPerYear = total / units.length;
      var lastYr = years[years.length - 1];
      var firstYr = years[0];
      var card = panel.closest ? panel.closest('.chart-card') : null;
      if (card) {
        var vintage = 'BPS ' + firstYr + '-' + lastYr;
        card.setAttribute('data-vintage', vintage);
        // The badge renders once at load; rebuild it with the years shown.
        var staleBpsBadge = card.querySelector(':scope > .chart-source');
        if (window.SourceBadge && typeof window.SourceBadge.attach === 'function') {
          if (staleBpsBadge) staleBpsBadge.remove();
          window.SourceBadge.attach(card, {
            source: card.getAttribute('data-source') || 'Census Building Permits Survey (BPS)',
            url: card.getAttribute('data-source-url') || null,
            vintage: vintage,
            sourceType: card.getAttribute('data-source-type') || null
          });
        }
        var introP = card.querySelector('p');
        if (introP && /Building Permits Survey/.test(introP.innerHTML)) {
          introP.innerHTML = introP.innerHTML.replace(/Census Building Permits Survey<\/a> \d{4}-\d{4}/, 'Census Building Permits Survey</a> ' + firstYr + '-' + lastYr);
          // A town with its own permit record is the one issuing them.
          var issuer = usingCounty ? 'the county'
            : String(placeRec.name || 'this town').replace(/\s+(city and county|city|town|village)$/i, '');
          introP.innerHTML = introP.innerHTML.replace(/How many new housing units has [^?<]+ permitted each year\?/, 'How many new housing units has ' + issuer + ' permitted each year?');
        }
      }
      var fmtAvg = function (n) { return n < 10 ? (Math.round(n * 10) / 10).toLocaleString('en-US') : fmtNum(Math.round(n)); };

      // ── Headline cards ────────────────────────────────────────────
      var cardsHtml = '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(180px, 100%),1fr));gap:10px;margin-bottom:14px;">' +
        '<div style="padding:10px;border:1px solid var(--border);border-radius:var(--radius);background:var(--card);">' +
          '<div style="font-size:1rem;color:var(--muted);">Total permits ' + firstYr + '–' + lastYr + '</div>' +
          '<div style="font-size:1.4rem;font-weight:800;color:var(--accent);">' + fmtNum(total) + '</div>' +
          '<div style="font-size:1rem;color:var(--muted);">units across ' + years.length + ' years</div>' +
        '</div>' +
        '<div style="padding:10px;border:1px solid var(--border);border-radius:var(--radius);background:var(--card);">' +
          '<div style="font-size:1rem;color:var(--muted);">Average pace</div>' +
          '<div style="font-size:1.4rem;font-weight:800;">' + fmtAvg(avgPerYear) + '</div>' +
          '<div style="font-size:1rem;color:var(--muted);">units/year average</div>' +
        '</div>' +
        '<div style="padding:10px;border:1px solid var(--border);border-radius:var(--radius);background:var(--card);">' +
          '<div style="font-size:1rem;color:var(--muted);">Most recent year (' + lastYr + ')</div>' +
          '<div style="font-size:1.4rem;font-weight:800;">' + fmtNum(units[units.length - 1]) + '</div>' +
          '<div style="font-size:1rem;color:var(--muted);">vs. ' + fmtNum(units[0]) + ' in ' + firstYr + '</div>' +
        '</div>' +
      '</div>';

      var canvasId = 'chartHousingTypePace';
      var chartHtml = '<div class="chart-box" style="position:relative;height:240px;"><canvas id="' + canvasId + '" role="img" aria-label="Annual housing unit permits over time"></canvas></div>';

      var noteHtml = '<details style="margin-top:14px;">' +
        '<summary style="cursor:pointer;font-size:1rem;color:var(--muted);font-weight:600;">Methodology &amp; gap analysis</summary>' +
        '<div style="margin-top:8px;font-size:1rem;color:var(--muted);line-height:1.55;">' +
          '<p style="margin:0 0 .5rem;"><strong>Source:</strong> ' +
            '<a href="https://www.census.gov/construction/bps/" target="_blank" rel="noopener" class="hna-source-link">Census Building Permits Survey (BPS)</a>. ' +
            'Total housing units permitted each year, ' + firstYr + ' to ' + lastYr + ', from the annual county and place files (reported plus imputed units). ' +
            (usingCounty ? 'Figures are for the whole county.' : 'Figures are for this municipality\'s own permit record.') + '</p>' +
          '<p style="margin:0;"><strong>Compare to need:</strong> if a place has a 1,000-unit rental gap (see the Current rental gap and affordability panel below) ' +
            'and permits 200 units a year, it would take about 5 years just to catch up, even if every new unit were affordable. ' +
            'For affordable tax-credit housing specifically, see the Prop 123 compliance section.</p>' +
        '</div></details>';

      panel.innerHTML = scopeBanner + cardsHtml + chartHtml + noteHtml;

      var canvas = document.getElementById(canvasId);
      if (!canvas) return;
      var t = chartTheme();
      makeChart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: years.map(String),
          datasets: [{
            label: 'Permits (all unit types)',
            data: units,
            backgroundColor: t.c1
          }]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: { callbacks: { label: function (c) { return fmtNum(c.parsed.y) + ' units permitted'; } } }
          },
          scales: {
            x: { ticks: { color: t.muted }, grid: { color: t.border } },
            y: { ticks: { color: t.muted, callback: function (v) { return fmtNum(v); } }, grid: { color: t.border }, title: { display: true, text: 'Units permitted', color: t.muted } }
          }
        }
      });
    });
  }

  function renderWageTrend(geoid) {
    var canvas = document.getElementById('chartWageTrend');
    if (!canvas) return;
    var lehd = _lehdFor(geoid);
    var aw = lehd && lehd.annualWages;
    var years = aw && typeof aw === 'object'
      ? Object.keys(aw).sort()
      : [];
    if (!years.length) {
      _placeholderInBox(canvas, 'Wage trend data not yet cached for this geography.');
      return;
    }
    var t = chartTheme();
    var fmtNum = U().fmtNum;
    // Each year's wage record has {low, medium, high} job counts at the
    // three LEHD WAC wage bands. Render three lines so the band-by-band
    // year-over-year shift is glance-able.
    var lowVals    = years.map(function (y) { return Number(aw[y] && aw[y].low)    || 0; });
    var mediumVals = years.map(function (y) { return Number(aw[y] && aw[y].medium) || 0; });
    var highVals   = years.map(function (y) { return Number(aw[y] && aw[y].high)   || 0; });
    makeChart(canvas.getContext('2d'), {
      type: 'line',
      data: {
        labels: years,
        datasets: [
          { label: 'Low ($15,000 a year or less)',    data: lowVals,    borderColor: t.c5, backgroundColor: t.c5, borderWidth: 2, pointRadius: 3, tension: 0.2 },
          { label: 'Medium ($15–40k)', data: mediumVals, borderColor: t.c3, backgroundColor: t.c3, borderWidth: 2, pointRadius: 3, tension: 0.2 },
          { label: 'High ($40k+)',   data: highVals,   borderColor: t.c1, backgroundColor: t.c1, borderWidth: 2, pointRadius: 3, tension: 0.2 },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: t.text } },
          tooltip: { callbacks: { label: function (c) { return c.dataset.label + ': ' + fmtNum(c.parsed.y) + ' jobs'; } } },
        },
        scales: {
          x: { ticks: { color: t.muted }, grid: { color: t.border } },
          y: { ticks: { color: t.muted, callback: function (v) { return fmtNum(v); } }, grid: { color: t.border } },
        },
      },
    });
  }

  function renderEconomicIndicators(geoid) {
    // Cards container — the HTML has #econIndicatorCards (lower section)
    // and the legacy #economicIndicatorsCards is unused. Prefer the
    // current one; fall back so the old ID keeps working if anything
    // out-of-tree references it.
    var container = document.getElementById('econIndicatorCards') ||
      document.getElementById('economicIndicatorsCards');
    if (!container) return;
    var lehd = _lehdFor(geoid);
    if (!lehd) {
      container.innerHTML = '<p style="margin:0;padding:.5rem;color:var(--muted);font-size:1.133rem">'
        + 'Economic indicators not yet cached for this geography.</p>';
      return;
    }
    var fmtNum = U().fmtNum;
    var ae    = lehd.annualEmployment || {};
    var yoy   = lehd.yoyGrowth || {};
    var years = Object.keys(ae).sort();
    var latestYear  = years[years.length - 1];
    var prevYear    = years[years.length - 2];
    var latestJobs  = latestYear ? Number(ae[latestYear]) : null;
    var prevJobs    = prevYear   ? Number(ae[prevYear])   : null;
    var latestYoy   = yoy[latestYear];
    var cumulative  = (latestJobs && prevJobs && years.length >= 5)
      ? (((latestJobs - Number(ae[years[0]])) / Number(ae[years[0]])) * 100)
      : null;

    // Source attribution: every card here is derived from LEHD WAC
    // (annualEmployment / industries[]). YoY + cumulative are derived
    // from the annualEmployment dict via simple arithmetic. Source
    // labels are rendered as hyperlinks to the canonical public source
    // so readers can verify the underlying series.
    var SRC_LODES = 'https://lehd.ces.census.gov/data/lodes/LODES8/';
    var SRC_WAC   = 'https://lehd.ces.census.gov/data/lodes/LODES8/co/wac/';
    function srcLink(url, label) {
      return '<a href="' + url + '" target="_blank" rel="noopener" class="hna-source-link">' + escHtml(label) + '</a>';
    }
    var WAC_SRC     = srcLink(SRC_LODES, 'LEHD LODES8 WAC');
    var DERIVED_SRC = srcLink(SRC_WAC,   'LEHD WAC (derived)');
    var CNS_SRC     = srcLink(SRC_WAC,   'LEHD WAC CNS sectors');
    var cards = [];
    if (latestJobs) {
      cards.push({
        label: 'Total Jobs (' + (latestYear || '') + ')',
        value: fmtNum(latestJobs),
        src:   WAC_SRC,
      });
    }
    if (typeof latestYoy === 'number') {
      cards.push({
        label: 'YoY Change',
        value: (latestYoy > 0 ? '+' : '') + latestYoy.toFixed(2) + '%',
        src:   DERIVED_SRC,
      });
    }
    if (cumulative !== null) {
      cards.push({
        id:    'statJobsGrowth',
        label: years[0] + '–' + latestYear + ' Cumulative',
        value: (cumulative > 0 ? '+' : '') + cumulative.toFixed(1) + '%',
        src:   srcLink(SRC_WAC, 'LEHD WAC (derived), ' + years[0] + '–' + latestYear),
      });
    }
    if (lehd.industries && lehd.industries.length) {
      var topInd = lehd.industries[0];
      var topCount = (topInd.count != null)
        ? Number(topInd.count).toLocaleString('en-US')
        : null;
      var topPct = (topInd.pct != null) ? (+topInd.pct).toFixed(1) + '%' : null;
      var topStats = [topCount && (topCount + ' jobs'), topPct].filter(Boolean).join(' · ');
      cards.push({
        label: 'Top Industry',
        value: topInd.label + (topStats ? ' (' + topStats + ')' : ''),
        src:   CNS_SRC,
      });
    }
    container.innerHTML = cards.map(function (c) {
      return '<div class="metric-card">' +
        '<div class="mc-label">' + escHtml(c.label) + '</div>' +
        '<div class="mc-value"' + (c.id ? ' id="' + c.id + '"' : '') + '>' + escHtml(c.value) + '</div>' +
        '<div class="mc-sub">'   + c.src              + '</div>' +
      '</div>';
    }).join('');
  }

  // ---------------------------------------------------------------------------
  // Prop 123 / compliance (stubs)
  // ---------------------------------------------------------------------------

  // The goal from one DOLA record: its verified requirement, else the homes its filing projects.
  function prop123GoalOf(r, safeNum) {
    var v = r && r.compliance_verified;
    if (v && v.required_units_met != null) return safeNum(v.required_units_met);
    return r && r.proposed_units != null ? safeNum(r.proposed_units) : null;
  }

  // What the goal cards may say when this place has no filing of its own:
  // 'unavailable' (DOLA's list did not load), 'county' (one county's filing
  // covers this CDP: its goals are county-wide, not the CDP's), 'counties'
  // (a CDP across county lines), or null. Codex on #3550 (Clifton, Durango).
  function prop123NoOwnFiling(record, ctx) {
    if (record) return null;
    if (ctx && ctx.sourceLoaded === false) return 'unavailable';
    if (ctx && ctx.coveredCounty) return 'county';
    if (ctx && ctx.countyCount > 1) return 'counties';
    return null;
  }

  function prop123CountyLine(placeLabel, ctx, nextCycle, safeNum, fmtNum, esc) {
    esc = esc || escHtml;
    var county = ctx.coveredCounty;
    var first = prop123GoalOf(ctx.coveredBy, safeNum);
    var next = nextCycle && nextCycle.filing && nextCycle.filing.unit_goal != null ? safeNum(nextCycle.filing.unit_goal) : null;
    var parts = [];
    if (first != null) parts.push('its 2024–2026 goal is ' + fmtNum(first) + ' homes');
    if (next != null) parts.push('its 2027–2029 goal is ' + fmtNum(next) + ' homes');
    return esc(placeLabel || 'This place') + ' is unincorporated, so ' + esc(county) + '’s filing covers it. '
      + (parts.length ? 'The goals are county-wide, not split by place: ' + parts.join(', and ') + '.'
        : 'DOLA lists no goal for that filing.');
  }

  // Why no Prop 123 goal is charted where none of the specific cases (no list, a county's filing, a later filing) apply.
  function prop123NoGoalLine(geoType) {
    return geoType === 'state'
      ? 'DOLA sets Prop 123 goals for each town and county that files. Pick a place with a filing to see its goal.'
      : 'No Prop 123 filing for this place on DOLA’s list, so there is no goal to chart.';
  }

  function renderProp123Section(profile, geoType, countyFips, record, nextCycle, ctx) {
    // Renders the two Prop 123 charts from DOLA's own figure for the
    // jurisdiction: its verified requirement where DOLA has one, else the
    // homes its filing projects (data/policy/prop123_jurisdictions.json).
    //   chartProp123Growth      — the 2024–2026 goal added a third a year
    //   chartProp123Historical  — the same goal, with an "Actual" series
    //                              left empty until DOLA publishes counts
    // No COHO estimate of the baseline (drift review 27 Dec 2026; paul
    // 29 Dec, "Do the six waiting items"): the old 6%-of-all-homes proxy
    // ran low against every DOLA filing tested (Durango 52 vs DOLA's 184).
    // For 2024–2026 the goal is 3% of the baseline a year, 9% over the
    // cycle, simple (C.R.S. § 29-32-105(1)(a)); from 2027 HB26-1313 sets it
    // from building permits, so the charts stop at 2026.
    if (!profile) return;
    const t = chartTheme();
    const safeNum = U().safeNum;
    const fmtNum  = U().fmtNum;
    const verified = record && record.compliance_verified;
    const required = verified && verified.required_units_met != null ? safeNum(verified.required_units_met) : null;
    const proposed = record && record.proposed_units != null ? safeNum(record.proposed_units) : null;
    const goal = required != null ? required : proposed;
    const goalWhat = required != null ? 'DOLA’s verified requirement' : 'the homes the DOLA filing projects';
    const years = ['2023', '2024', '2025', '2026'];
    const added = goal == null ? null : years.map((y, k) => Math.round(goal * k / 3));

    // No goal (no DOLA filing): clear both charts, so the last place's goal
    // does not stay on screen beside "no filing" (Codex on #3550).
    if (!added) {
      const charts = S().charts;
      ['chartProp123Growth', 'chartProp123Historical'].forEach(function (id) {
        if (charts[id]) { charts[id].destroy(); delete charts[id]; }
      });
    }
    // A place with only a 2027–2029 filing: the 2024–2026 charts stay empty, and
    // say where its goal is (Codex on #3550: Alamosa County, Northglenn).
    const noOwn = prop123NoOwnFiling(record, ctx);
    const laterGoal = !added && !noOwn && nextCycle && nextCycle.filing && nextCycle.filing.unit_goal != null
      ? safeNum(nextCycle.filing.unit_goal) : null;
    const placeName = ctx && ctx.geoLabel ? ctx.geoLabel : 'This place';
    setChartScopeNote('chartProp123Growth', noOwn === 'unavailable'
      ? 'DOLA’s filing list did not load, so the goal cannot be shown. Try again later.'
      : noOwn === 'county'
      ? 'No filing of its own to chart. ' + prop123CountyLine(placeName, ctx, nextCycle, safeNum, fmtNum, function (v) { return String(v); })
      : noOwn === 'counties'
      ? 'No filing of its own to chart. It spans more than one county; each county’s filing covers its part (see the filing card).'
      : laterGoal != null
      ? 'No 2024–2026 filing on DOLA’s list, so no 2024–2026 goal to chart. The 2027–2029 filing’s goal is '
        + fmtNum(laterGoal) + ' homes.'
      : !added
      ? prop123NoGoalLine(geoType)
      : null);
    // With no goal the two chart boxes are hidden, so a visitor never sees an empty frame with only a source
    // line (daily audit, 30 Dec 2026: statewide What to do drew 3 of 5 charts after #3550, by design).
    ['chartProp123Growth', 'chartProp123Historical'].forEach(function (id) {
      const c = document.getElementById(id);
      const box = c && c.closest ? c.closest('.timeline-chart') : null;
      if (box) box.style.display = added ? '' : 'none';
    });
    // The historical card's own status line already says why there is no goal, so it gets no second note.
    const growthCanvas = document.getElementById('chartProp123Growth');
    if (growthCanvas && added) {
      makeChart(growthCanvas.getContext('2d'), {
        type: 'line',
        data: {
          labels: years,
          datasets: [{
            label: 'Homes added toward the 2024–2026 goal (' + goalWhat + ')',
            data: added,
            borderColor: t.c1,
            backgroundColor: 'transparent',
            borderWidth: 2,
            pointRadius: 3,
            tension: 0,
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { labels: { color: t.text } } },
          scales: {
            x: { ticks: { color: t.muted }, grid: { display: false } },
            y: { ticks: { color: t.muted, callback: v => fmtNum(v) }, grid: { color: t.border } },
          },
        },
      });
    }

    const histCanvas = document.getElementById('chartProp123Historical');
    if (histCanvas && added) {
      makeChart(histCanvas.getContext('2d'), {
        type: 'line',
        data: {
          labels: years,
          datasets: [{
            label: 'Goal (' + goalWhat + ', a third a year)',
            data: added,
            borderColor: t.c1,
            backgroundColor: 'transparent',
            borderWidth: 2,
            pointRadius: 3,
            tension: 0,
          }, {
            label: 'Actual (DOLA publishes no yearly count)',
            data: years.map(() => null),
            borderColor: t.c5,
            borderWidth: 2,
            pointRadius: 0,
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { labels: { color: t.text } },
            tooltip: {
              callbacks: {
                label: ctx => ctx.parsed.y == null ? `${ctx.dataset.label}: pending` : `${ctx.dataset.label}: ${fmtNum(ctx.parsed.y)}`,
              },
            },
          },
          scales: {
            x: { ticks: { color: t.muted }, grid: { display: false } },
            y: { ticks: { color: t.muted, callback: v => fmtNum(v) }, grid: { color: t.border } },
          },
        },
      });
    }

    const statusEl = document.getElementById('prop123HistoricalStatus');
    if (statusEl) {
      const next = record && record.next_cycle && record.next_cycle.unit_goal != null ? safeNum(record.next_cycle.unit_goal) : null;
      statusEl.textContent = goal == null && noOwn === 'unavailable'
        ? 'DOLA’s filing list did not load, so there is no goal to show. Try again later.'
        : goal == null && noOwn === 'county'
        ? prop123CountyLine(placeName, ctx, nextCycle, safeNum, fmtNum, function (v) { return String(v); }) + ' From 2027 the goal is set from building permits (HB26-1313).'
        : goal == null && noOwn === 'counties'
        ? 'No filing of its own. It spans more than one county; each county’s filing covers its part. From 2027 the goal is set from building permits (HB26-1313).'
        : goal == null
        ? 'No commitment filing on DOLA’s list, so there is no goal to show. From 2027 the goal is set from building permits (HB26-1313).'
        : `The 2024–2026 goal: ${fmtNum(goal)} homes (${goalWhat}). ` +
          (next != null ? `For 2027–2029 the filing’s goal is ${fmtNum(next)} homes. ` : '') +
          'From 2027 the goal is set from building permits (HB26-1313). DOLA publishes no yearly count of homes added, so "Actual" stays empty.';
    }
  }

  /**
   * Populate the Prop 123 baseline / fast-track cards on HNA. The HTML
   * ships these with "Select a geography…" placeholders that never
   * cleared because no renderer touched them. The goal card shows DOLA's
   * own figure for the jurisdiction (its verified requirement, else the
   * homes its filing projects, plus the 2027–2029 goal), never a COHO
   * estimate; the fast-track card says who runs fast-track review here
   * (the law sets no population threshold; a CDP is covered by its county).
   */
  // CDPs are selected as geoType 'place' and marked by their label; a CDP
  // that has since incorporated files and reviews on its own.
  function prop123Unincorporated(geoType, geoLabel) {
    var P = window.Prop123Jurisdictions;
    return P && P.isUnincorporated
      ? P.isUnincorporated(geoType, geoLabel)
      : (geoType === 'cdp' || /\(cdp\)/i.test(geoLabel || ''));
  }

  // record: this jurisdiction's own DOLA commitment filing, if it has one.
  function renderProp123BaselineAndFastTrack(profile, geoType, geoLabel, record, nextCycle, ctx) {
    var safeNum = U().safeNum;
    var fmtNum  = U().fmtNum;

    // ── Baseline: 60% AMI rentals (directional) ─────────────────────
    var baselineEl = document.getElementById('prop123BaselineContent');
    if (baselineEl) {
      // DOLA's own figures only (drift review 27 Dec 2026; paul 29 Dec, "Do the six waiting items"). The old
      // 6%-of-all-homes baseline ran low against every DOLA filing tested (Durango: 52 homes vs DOLA's 184).
      var verified = record && record.compliance_verified;
      var dolaRequired = verified && verified.required_units_met != null ? safeNum(verified.required_units_met) : null;
      var dolaProposed = record && record.proposed_units != null ? safeNum(record.proposed_units) : null;
      var nextGoal = record && record.next_cycle && record.next_cycle.unit_goal != null ? safeNum(record.next_cycle.unit_goal)
        : (nextCycle && nextCycle.filing && nextCycle.filing.unit_goal != null ? safeNum(nextCycle.filing.unit_goal) : null);
      var nextLine = nextGoal != null ? ' For 2027–2029 the filing’s goal is ' + fmtNum(nextGoal) + ' homes.' : '';
      var head, lead;
      var noOwn = prop123NoOwnFiling(record, ctx);
      if (noOwn === 'unavailable') {
        head = 'Source unavailable';
        lead = 'DOLA’s filing list did not load, so the goal cannot be shown. Try again later.';
      } else if (noOwn === 'county') {
        head = 'Covered by ' + escHtml(ctx.coveredCounty);
        lead = prop123CountyLine(geoLabel, ctx, nextCycle, safeNum, fmtNum);
      } else if (noOwn === 'counties') {
        head = 'Covered by its counties';
        lead = escHtml(geoLabel || 'This place') + ' is unincorporated and spans more than one county; each county’s filing covers its part. The filing card lists them.';
      } else if (dolaRequired != null) {
        head = fmtNum(dolaRequired) + ' homes required (DOLA)';
        lead = 'DOLA counts ' + fmtNum(dolaRequired) + ' homes as '
          + escHtml(geoLabel || 'this jurisdiction') + '’s required 2024–2026 commitment, verified '
          + escHtml(verified.unit_commitment || '') + '.'
          + (dolaProposed != null ? ' The filing projected ' + fmtNum(dolaProposed) + ' homes.' : '') + nextLine;
      } else if (dolaProposed != null) {
        head = fmtNum(dolaProposed) + ' homes in the filing (DOLA)';
        lead = escHtml(geoLabel || 'This jurisdiction') + '’s DOLA commitment filing projects '
          + fmtNum(dolaProposed) + ' homes for 2024–2026'
          + (record.filing_date ? ' (filed ' + escHtml(record.filing_date) + ')' : '')
          + '. DOLA has not yet published a verified count.' + nextLine;
      } else if (nextGoal != null) {
        // Only a 2027–2029 filing (Codex on #3550: Alamosa County and five others).
        head = 'No 2024–2026 filing';
        lead = escHtml(geoLabel || 'This jurisdiction') + ' has no 2024–2026 commitment filing on DOLA’s list. '
          + 'Its 2027–2029 filing’s goal is ' + fmtNum(nextGoal) + ' homes.';
      } else {
        head = 'No DOLA filing';
        lead = escHtml(geoLabel || 'This jurisdiction') + ' has no commitment filing on DOLA’s list, so there is no goal to show. '
          + 'The baseline is a count only the filer can give.';
      }
      baselineEl.innerHTML =
        '<div style="font-size:1.5rem;font-weight:800;color:var(--text);margin:0 0 .25rem">'
          + head + '</div>'
        + '<p style="margin:0;color:var(--muted);font-size:1.133rem;line-height:1.45">'
          + lead + '<br>'
          + 'From DOLA’s Prop 123 commitment filings '
          + '(<a href="https://cdola.colorado.gov/commitment-filings" target="_blank" rel="noopener">cdola.colorado.gov</a>). '
          + 'From 2027 the goal is set from building permits instead (HB26-1313).</p>';
    }

    // ── Fast-track review (C.R.S. § 29-32-105(2)) ───────────────────
    var fastTrackEl = document.getElementById('prop123FastTrackContent');
    if (fastTrackEl) {
      var check = U().checkFastTrackEligibility
        ? U().checkFastTrackEligibility(null, prop123Unincorporated(geoType, geoLabel) ? 'cdp' : (geoType === 'cdp' ? 'place' : geoType))
        : null;
      if (check && check.eligible !== null) {
        // A statutory requirement, not this jurisdiction's designation:
        // the filing card shows whether it has adopted fast-track review.
        fastTrackEl.innerHTML =
          '<div style="font-size:1.5rem;font-weight:800;color:var(--text);margin:0 0 .25rem">'
            + 'Required from ' + U().PROP123_FAST_TRACK_REQUIRED_FROM + '</div>'
          + '<p style="margin:0;color:var(--muted);font-size:1.133rem;line-height:1.45">'
            + escHtml(check.reason)
            + '. It applies to projects where at least half the homes are '
            + 'affordable, which must get a final decision within '
            + fmtNum(U().PROP123_FAST_TRACK_DAYS) + ' calendar days of a '
            + 'complete application (C.R.S. § 29-32-105(2)(a), (3)(a)). '
            + 'The filing card shows whether this jurisdiction has adopted it.</p>';
      } else {
        fastTrackEl.innerHTML =
          '<p style="margin:0;color:var(--muted);font-size:1.133rem">'
          + 'Jurisdiction type not available for this geography.</p>';
      }
    }
  }

  function renderProp123Relationship(relationship, geoLabel, sourceLoaded) {
    var el = document.getElementById('prop123Relationship');
    if (!el) return;
    // DOLA lists some filings (a pending one, a tribe's) without a date:
    // say so instead of printing "null".
    function filedOn(filing, word) {
      return filing.submitted ? word + ' ' + filing.submitted : word + ', date not listed by DOLA';
    }

    var status = sourceLoaded === false
      ? 'Source unavailable'
      : relationship.status;
    var fastTrack = sourceLoaded === false
      ? 'Source unavailable'
      : relationship.fastTrack;
    var record = relationship && relationship.record;
    var rejectedSameNameRecord = relationship && relationship.rejectedSameNameRecord;
    var coveredBy = relationship && relationship.coveredBy;
    var countyRecords = (relationship && relationship.countyRecords) || [];
    var nextCycle = relationship && relationship.nextCycle;
    var nextValue = sourceLoaded === false || !nextCycle
      ? null
      : (nextCycle.across === 'all' ? 'Filed by each county'
        : (nextCycle.across === 'mixed' ? 'Depends on county'
          : (nextCycle.filing ? filedOn(nextCycle.filing, 'Filed') : 'No filing yet')));
    var nextNote = nextValue && !nextCycle.filing && nextCycle.across !== 'all' && nextCycle.across !== 'mixed' && nextCycle.deadline
      ? 'Due ' + new Date(nextCycle.deadline + 'T00:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
      : (nextCycle && nextCycle.filing
        // DOLA's status: Approved, Contingent Approval (approved once the
        // jurisdiction is fully compliant) or Pending.
        ? [nextCycle.filing.unit_goal != null ? 'Goal: ' + Number(nextCycle.filing.unit_goal).toLocaleString('en-US') + ' homes' : '',
           nextCycle.filing.status ? 'DOLA: ' + nextCycle.filing.status.toLowerCase() : ''].filter(Boolean).join('; ')
        : '');
    var source = countyRecords.length && sourceLoaded !== false
      ? 'An unincorporated area does not file its own commitment; the county it sits in covers it ' +
        '(C.R.S. &sect; 29-32-105(1)(b)). This area spans a county line, so it depends on which side a project is on: ' +
        countyRecords.map(function (c, i) {
          var next = nextCycle && nextCycle.perCounty && nextCycle.perCounty[i];
          return escHtml(c.county) + ' ' + (c.record
            ? escHtml(c.record.status) + ', fast-track ' + (c.record.fast_track === true ? 'Yes' : 'No')
            : 'Not committed') +
            (next ? ', 2027–2029 ' + (next.filing ? escHtml(filedOn(next.filing, 'filed')) : 'not yet filed') : '');
        }).join('; ') + '.'
      : record && record.source_url
      ? '<a href="' + escHtml(record.source_url) + '" target="_blank" rel="noopener">DOLA filing source</a>'
      : (coveredBy && sourceLoaded !== false
        ? 'An unincorporated area does not file its own commitment; it is covered by ' +
          escHtml(coveredBy.name) + '&rsquo;s commitment (C.R.S. &sect; 29-32-105(1)(b)).' +
          (coveredBy.source_url
            ? ' <a href="' + escHtml(coveredBy.source_url) + '" target="_blank" rel="noopener">DOLA filing source</a>'
            : '')
      : (rejectedSameNameRecord
        ? 'Not committed — DOLA lists a filing under &ldquo;' + escHtml(rejectedSameNameRecord.name) +
          '&rdquo;; this geography is an unincorporated CDP, which cannot file.'
      : (sourceLoaded === false
        ? 'The DOLA jurisdiction list could not be loaded.'
        : 'No 2024–2026 commitment filing appears in the DOLA jurisdiction list.')));

    el.innerHTML =
      '<h3>Jurisdiction relationship to Prop 123</h3>' +
      '<p style="margin:0 0 10px;color:var(--muted);font-size:1.133rem">' +
        escHtml(geoLabel || 'Selected jurisdiction') +
        ' — factual filing relationship only; this is not a ranking or recommendation.</p>' +
      '<div class="metric-cards metric-cards-' + (nextValue ? '3' : '2') + '">' +
        '<div class="metric-card"><div class="metric-label">Commitment status, 2024–2026</div>' +
          '<div class="metric-value">' + escHtml(status) + '</div></div>' +
        '<div class="metric-card"><div class="metric-label">Fast-track designation</div>' +
          '<div class="metric-value">' + escHtml(fastTrack) + '</div></div>' +
        (nextValue
          ? '<div class="metric-card"><div class="metric-label">' + escHtml(String(nextCycle.cycle || '2027-2029').replace('-', '–')) + ' commitment</div>' +
              '<div class="metric-value">' + escHtml(nextValue) + '</div>' +
              (nextNote ? '<div class="metric-label">' + escHtml(nextNote) + '</div>' : '') + '</div>'
          : '') +
      '</div>' +
      '<p style="margin:10px 0 0;color:var(--muted);font-size:1.133rem">' + source + '</p>';
  }

  function renderFastTrackCalculatorSection() {
    // Renders the Prop 123 fast-track check into #ftResult: does the
    // project qualify (at least half its homes affordable), and the
    // 90-calendar-day decision deadline it then gets where the local
    // government has filed a commitment (C.R.S. § 29-32-105(2)(a)). The
    // calculator is not tied to the selected geography, so it states the
    // project test only, not whether this jurisdiction has filed. The law
    // sets no standard review time, so this shows no time-savings estimate.
    const resultEl = document.getElementById('ftResult');
    if (!resultEl) return;
    const unitsEl      = document.getElementById('ftUnits');
    const affordableEl = document.getElementById('ftAffordable');
    const typeEl       = document.getElementById('ftGeoType');
    // A cleared field is missing, not zero: Number('') is 0, which would
    // report "Does not qualify" for a project nobody has entered.
    const entered    = (el) => el && String(el.value).trim() !== '' ? Number(el.value) : NaN;
    const units      = entered(unitsEl);
    const affordable = entered(affordableEl);
    const geoType    = typeEl ? typeEl.value : 'place';
    const r = U().calculateFastTrackTimeline(units, affordable, geoType);
    resultEl.textContent = '';
    const panel = document.createElement('div');
    panel.style.cssText = 'margin-top:10px;padding:10px;background:var(--bg2);border-left:3px solid var(--accent);border-radius:4px;font-size:1rem;';
    const title = document.createElement('strong');
    title.textContent = r.eligible === true
      ? 'Meets the fast-track project test. If the local government has filed a Prop 123 commitment, it must decide within ' + r.fastTrackDays + ' calendar days of a complete application'
      : (r.eligible === false
        ? 'Does not meet the fast-track project test'
        : 'Enter the project to check');
    panel.appendChild(title);
    const list = document.createElement('ul');
    list.style.cssText = 'margin:6px 0 0;padding-left:1.1rem;color:var(--muted);font-size:1rem;';
    r.conditions.forEach(function (c) {
      const li = document.createElement('li');
      li.textContent = c;
      list.appendChild(li);
    });
    panel.appendChild(list);
    resultEl.appendChild(panel);
  }

  function renderHistoricalSection(baselineData, geoType, geoid) {
    // Delegates to window.Prop123Tracker (loaded from
    // js/prop123-historical-tracker.js) which already provides the
    // historical-compliance chart renderer and DOLA filing-status
    // builder. Pre-fix: stub. Phase 2 wires the delegation.
    if (!window.Prop123Tracker) return;
    // The Prop 123 historical chart lives at #chartProp123Historical
    // and is rendered by renderProp123Section (PR #798). This function
    // additionally populates the historical-content table beneath the
    // chart with a year-by-year breakdown.
    const contentEl = document.getElementById('prop123HistoricalContent');
    if (!contentEl) return;
    // baselineData may be null when no commitment filing exists; in
    // that case we show explanatory copy + the DOLA filing schedule.
    const baseline = (baselineData && baselineData.baseline) || null;
    if (!baseline) {
      contentEl.innerHTML =
        '<p style="color:var(--muted);font-size:1.133rem;">' +
        'No Prop 123 commitment filing on record for this geography yet. ' +
        'Once DOLA\'s end-of-cycle filings are aggregated, the historical-compliance ' +
        'table will populate with year-by-year delta data.</p>';
      return;
    }
    const traj = window.Prop123Tracker.calculateComplianceTrajectory(
      baseline, baselineData.actuals || [], new Date().getFullYear()
    );
    if (!traj) return;
    let html = '<table style="width:100%;border-collapse:collapse;font-size:1rem;">' +
      '<thead><tr>' +
        '<th style="text-align:left;padding:4px 8px;border-bottom:1px solid var(--border);">Year</th>' +
        '<th style="text-align:right;padding:4px 8px;border-bottom:1px solid var(--border);">Required</th>' +
        '<th style="text-align:right;padding:4px 8px;border-bottom:1px solid var(--border);">Actual</th>' +
        '<th style="text-align:right;padding:4px 8px;border-bottom:1px solid var(--border);">Δ</th>' +
      '</tr></thead><tbody>';
    (traj.rows || []).forEach(r => {
      const delta = r.actual != null ? (r.actual - r.required) : null;
      const deltaColor = delta == null ? 'var(--muted)' : (delta >= 0 ? 'var(--good,#16a34a)' : 'var(--bad,#dc2626)');
      html += '<tr>' +
        '<td style="padding:4px 8px;">' + r.year + '</td>' +
        '<td style="text-align:right;padding:4px 8px;font-variant-numeric:tabular-nums;">' + (r.required || '—') + '</td>' +
        '<td style="text-align:right;padding:4px 8px;font-variant-numeric:tabular-nums;">' + (r.actual != null ? r.actual : 'pending') + '</td>' +
        '<td style="text-align:right;padding:4px 8px;color:' + deltaColor + ';">' + (delta != null ? (delta >= 0 ? '+' : '') + delta : '—') + '</td>' +
      '</tr>';
    });
    html += '</tbody></table>';
    contentEl.innerHTML = html;
  }

  function renderComplianceTable(histData, traj, baseline, container) {
    // Used by renderHistoricalSection. With the new inline rendering
    // there, this helper is no longer required, but the export stays
    // for backwards compat with any external callers.
    if (!container) return;
    if (!traj || !traj.rows) {
      container.innerHTML = '<p style="color:var(--muted);">No compliance data yet.</p>';
      return;
    }
    let html = '<table style="width:100%;border-collapse:collapse;font-size:1rem;">' +
      '<thead><tr><th>Year</th><th>Required</th><th>Actual</th></tr></thead><tbody>';
    traj.rows.forEach(r => {
      html += '<tr><td>' + r.year + '</td><td>' + (r.required || '—') + '</td><td>' + (r.actual != null ? r.actual : 'pending') + '</td></tr>';
    });
    html += '</tbody></table>';
    container.innerHTML = html;
  }

  // ---------------------------------------------------------------------------
  // BLS / CHAS / FMR / Scorecard (stubs)
  // ---------------------------------------------------------------------------

  function renderBlsLabourMarket(countyFips5, geoType, econData) {
    // Renders 4 KPI cards (unemployment, job growth, population growth,
    // affordability index) for the chosen county into #blsLabourMarketCards.
    // Data source: data/co-county-economic-indicators.json (keyed by
    // county NAME — resolved from FIPS via window.__HNA_GEO_CONFIG).
    const container = document.getElementById('blsLabourMarketCards');
    if (!container) return;
    if (!econData || !econData.counties) {
      container.innerHTML = '<p style="color:var(--muted);font-size:1.133rem;">Labor-market data unavailable.</p>';
      return;
    }

    // Resolve FIPS → county name from the geo-config (loaded by the
    // controller into window.__HNA_GEO_CONFIG). The previous lookup
    // (U().CO_COUNTY_NAMES) referenced a constant that doesn't exist on
    // this codebase, so the panel always fell back to statewide median.
    let countyName = null;
    if (countyFips5 && countyFips5 !== '08') {
      const geoConf = window.__HNA_GEO_CONFIG;
      const entry = geoConf && Array.isArray(geoConf.counties)
        ? geoConf.counties.find(c => c.geoid === String(countyFips5).padStart(5, '0'))
        : null;
      if (entry && entry.label) {
        // Labels are like "Adams County" — strip " County" suffix for the data lookup
        countyName = entry.label.replace(/\s+County$/i, '').trim();
      }
    }

    if (!countyName) {
      // State or unknown — show CO statewide aggregate (median across counties)
      const allMetrics = Object.values(econData.counties);
      const median = arr => {
        const sorted = arr.filter(v => Number.isFinite(v)).sort((a, b) => a - b);
        return sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
      };
      const rec = {
        unemployment_rate: median(allMetrics.map(m => m.unemployment_rate)),
        job_growth_5yr_pct: median(allMetrics.map(m => m.job_growth_5yr_pct)),
        population_growth_5yr_pct: median(allMetrics.map(m => m.population_growth_5yr_pct)),
        affordability_index: median(allMetrics.map(m => m.affordability_index)),
      };
      container.innerHTML = _renderBlsCards(rec, 'Colorado (statewide median)');
      return;
    }
    const rec = econData.counties[countyName] || econData.counties[countyName + ' County'];
    if (!rec) {
      container.innerHTML = '<p style="color:var(--muted);font-size:1.133rem;">No labor-market data for ' + escHtml(countyName) + '.</p>';
      return;
    }
    container.innerHTML = _renderBlsCards(rec, countyName + ' County');
  }

  function _renderBlsCards(rec, label) {
    const fmt = (v, suffix) => v == null || !Number.isFinite(v) ? '—' : v.toFixed(1) + (suffix || '');
    // Source URLs for inline attribution links. BLS migrated this dashboard
    // off the deprecated QCEW endpoint to LAUS in PR #621 / commit 2c0b06fa
    // (job_growth_5yr_pct is now a 5-yr LAUS residential-employment delta).
    const SRC_LAUS = 'https://www.bls.gov/lau/';
    const SRC_ACS  = 'https://www.census.gov/programs-surveys/acs';
    const srcLink = (url, text) =>
      '<a href="' + url + '" target="_blank" rel="noopener" class="hna-source-link">' + escHtml(text) + '</a>';
    const cards = [
      { title: 'Unemployment',       value: fmt(rec.unemployment_rate, '%'),         note: srcLink(SRC_LAUS, 'BLS LAUS (current)') },
      { title: 'Employed residents (5y)',    value: fmt(rec.job_growth_5yr_pct, '%'),        note: srcLink(SRC_LAUS, 'BLS LAUS (residential)') },
      { title: 'Pop growth (5y)',    value: fmt(rec.population_growth_5yr_pct, '%'), note: srcLink(SRC_ACS,  'ACS 5-year') },
      { title: 'Affordability idx',  value: fmt(rec.affordability_index, ''),        note: 'home price ÷ HHI · ' + srcLink(SRC_ACS, 'ACS 5-year') },
    ];
    // Render cards directly as children of the outer .metric-cards-4 grid
    // (no nested wrapper grid) so the box geometry matches the Economic
    // Indicators row directly above. Geography label spans the full row
    // via grid-column:1/-1.
    let html = '<div style="grid-column:1/-1;font-size:1rem;color:var(--muted);margin-bottom:2px;">' + escHtml(label) + '</div>';
    cards.forEach(c => {
      html += '<div class="metric-card">' +
        '<div class="mc-label">' + escHtml(c.title) + '</div>' +
        '<div class="mc-value">' + escHtml(c.value) + '</div>' +
        '<div class="mc-sub">'   + c.note               + '</div>' +
      '</div>';
    });
    return html;
  }

  /**
   * renderGapCoverageStats — populate the "Affordability Gap by AMI Tier"
   * stat cards in the Executive Snapshot (#hnaGapCoveragePanel). Primary
   * source is HUD CHAS cost-burdened renter HHs at each AMI tier; falls
   * back to ACS-derived gap (households at AMI band minus units priced
   * affordable at that band) when CHAS data looks corrupted for the
   * selected county. The CHAS Table 9 ETL is known to misread the
   * income-vs-burden axis on ~25 rural CO counties, producing implausibly
   * small "≤30% AMI total" rows or 0 cost-burden where burden should be
   * near-universal — the ACS fallback catches those cases.
   *
   * @param {string} countyFips5 - 5-digit county FIPS or null for statewide
   * @param {object|null} chasData - pre-loaded chas_affordability_gap.json
   * @param {object|null} acsAmiData - pre-loaded co_ami_gap_by_county.json
   */
  /**
   * renderGapCoverageStats — populate the "Affordability Gap by AMI Tier"
   * panel with 7 cumulative AMI bands (30/40/50/60/70/80/100). Primary
   * source is the ACS-derived gap file (co_ami_gap_by_county.json), which
   * is the only feed with 7-band granularity. Falls back to a 4-band HUD
   * CHAS estimate when ACS is unavailable for a geography.
   *
   * "Gap" semantics: the shortfall is computed PER BAND — within each AMI
   * band, households minus affordable units, clamped at zero (surplus supply
   * in one band can't backfill another). The cumulative row is the running
   * sum of those per-band shortfalls, so it is monotonic and the ≤100% AMI
   * figure is the total cumulative gap (not a sum across bands).
   *
   * @param {string} countyFips5 - 5-digit county FIPS or null for statewide
   * @param {object|null} chasData - parsed chas_affordability_gap.json
   * @param {object|null} acsAmiData - parsed co_ami_gap_by_county.json
   */
  /**
   * renderChasAvailableShortfall — HUD's own count of homes short, from CHAS
   * "affordable and available" (data/hna/chas_affordable_available.json,
   * built by scripts/hna/build_chas_affordable_available.py).
   *
   * A home counts only if its rent is affordable at the tier AND it is vacant
   * or rented by a household at or below the tier, so cheap homes held by
   * higher-income renters are not supply. That is the difference from the
   * ACS rows below it, which count every cheap rental, and it is why this is
   * the figure the chapter summary quotes. The card shows homes_short_nested
   * where the file has it: homes short never fall as the income band widens
   * (paul, 25 Nov 2026: one rule on every page, as the place pages show it).
   * HUD's own floored homes_short stays on the cell as data-raw, so the
   * exports can list it as a labelled raw row.
   *
   * Missing stays missing: a geography without a record hides the card, and a
   * tier without a number reads "—", never 0.
   *
   * @param {object|null} data - parsed chas_affordable_available.json
   * @param {{type:string, geoid:string}} selectedGeo
   */
  function renderChasAvailableShortfall(data, selectedGeo) {
    const box = document.getElementById('hnaChasShortfall');
    if (!box) return;
    const geo = selectedGeo || {};
    const type = geo.type;
    let record = null;
    if (data) {
      if (type === 'place' || type === 'cdp') record = (data.places || {})[geo.geoid] || null;
      else if (type === 'county') record = (data.counties || {})[geo.geoid] || null;
      else if (type === 'state') record = data.statewide || null;
    }
    const tiers = record && record.tiers;
    const vintage = (data && data.meta && data.meta.vintage) || null;
    const fmt = (U() && U().fmtNum) || ((n) => n.toLocaleString());
    const ok = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
    let shown = 0;
    ['30', '50', '80'].forEach((tier) => {
      const t = tiers && tiers[tier];
      const vEl = document.getElementById('statChasShort' + tier);
      const nEl = document.getElementById('statChasShort' + tier + 'Note');
      const sEl = document.getElementById('statChasShort' + tier + 'Src');
      const own = t && t.homes_short;
      // A band's own count missing stays missing, even where a nested value exists.
      const short = !ok(own) ? null : (ok(t.homes_short_nested) ? Math.max(own, t.homes_short_nested) : own);
      const lifted = ok(short) && short > own;
      // Low count check (paul 30 Dec 2026, "use the low count labels"; the digests' min_renters rule, HA #3574): under 50
      // renter households in the band, HUD's sample gives no number worth reading, so none is shown.
      const tiny = !!(t && ok(t.renter_households) && t.renter_households < 50);
      if (vEl) {
        vEl.textContent = ok(short) && !tiny ? fmt(short) : '—';
        // The exports read this, not the text: the text is grouped for the
        // reader's locale ("119.735", "119 735") and does not parse back.
        if (ok(short) && !tiny) vEl.setAttribute('data-value', String(short));
        else vEl.removeAttribute('data-value');
        if (ok(own) && !tiny) vEl.setAttribute('data-raw', String(own));
        else vEl.removeAttribute('data-raw');
        // COHO's 90% margin on the shown count (combined from HUD's CHAS cell margins; HUD publishes none for the shortfall), for the downloads' likely range (the place page's range reads the same field).
        if (ok(short) && !tiny && t && ok(t.homes_short_nested_moe_90)) vEl.setAttribute('data-moe', String(t.homes_short_nested_moe_90));
        else vEl.removeAttribute('data-moe');
        // The downloads give this band's reason (too few renters), not "HUD has no count" (Codex P2, #3588).
        if (tiny) vEl.setAttribute('data-small', '1');
        else vEl.removeAttribute('data-small');
      }
      if (nEl) {
        nEl.textContent = tiny
          ? 'HUD\u2019s sample is too small to give a number: fewer than 50 renter households at this level'
          : lifted
          ? 'homes short · the count at a lower income: homes priced for this band cost too much for poorer renters, so it never falls as income rises'
          : (t && ok(t.renter_households) && ok(t.affordable_available_homes))
            ? 'homes short · ' + fmt(t.affordable_available_homes) + ' homes for ' + fmt(t.renter_households) + ' households'
            : 'homes short';
      }
      if (sEl) {
        sEl.innerHTML = vintage
          // The year sits in the link text: the chapter summary quotes this
          // link, and a quoted source without its year is an undated one.
          ? '<a href="https://www.huduser.gov/portal/datasets/cp.html" target="_blank" rel="noopener">HUD CHAS ' + escHtml(vintage) + '</a>'
          : '';
      }
      if (ok(short)) shown++;
    });
    // The 10-year count's place page, beside HUD's price gap (low count check, 30 Dec 2026).
    const ten = document.getElementById('hnaChasShortfallTen');
    // Codex on HA #3588: any other geography (statewide, combined) resets the link, so it never keeps an earlier place's.
    if (ten) ten.setAttribute('href', (type === 'place' || type === 'cdp' || type === 'county') && geo.geoid
      ? 'places-hub.html#/place/' + encodeURIComponent(geo.geoid) + (type === 'county' ? '/overview' : '') : 'places-hub.html');
    box.hidden = shown === 0;
  }

  // Hand off renderer values and source objects; explanation arithmetic stays
  // in the methodology registry and never feeds a displayed calculation.
  function explainGapFigure(figure, key, context) {
    if (!figure) return;
    figure.setAttribute('data-methodology-key', key);
    figure.setAttribute('data-methodology-placement', 'after');
    figure.methodologyContext = context;
  }

  function renderGapCoverageStats(countyFips5, chasData, acsAmiData, selectedGeo, placeAmiData, profile) {
    const panel  = document.getElementById('hnaGapCoveragePanel');
    const confEl = document.getElementById('hnaGapConfidence');
    const barEl  = document.getElementById('hnaGapCoverageBar');
    if (!panel) return;
    if (!chasData && !acsAmiData && !placeAmiData) {
      panel.querySelectorAll('[data-methodology-key]').forEach(figure => {
        figure.methodologyContext = { displayedValue: null, unavailableReason: null };
      });
    }
    if (!chasData && !acsAmiData && !placeAmiData) { panel.hidden = true; return; }

    // The 7 ACS-derived bands match both card rows in the HTML.
    // - cumulativeCardEls: shows ≤band totals (each tier includes the lower ones)
    // - tierCardEls: shows non-overlapping per-tier cohorts (sum to total)
    const BANDS = [30, 40, 50, 60, 70, 80, 100];
    const cumulativeCardEls = BANDS.reduce((acc, b) => {
      acc[b] = document.getElementById('statGap' + b);
      return acc;
    }, {});
    const tierCardEls = BANDS.reduce((acc, b) => {
      acc[b] = document.getElementById('statTierGap' + b);
      return acc;
    }, {});

    // ── Source 1: ACS-derived (7 bands) ────────────────────────────
    // F30: prefer PLACE-level data when a place/CDP is selected — otherwise
    // a place (e.g. New Castle, ~1,800 HH) showed its COUNTY's gap (Garfield,
    // 7,831 — more "households" than the town has people). The place file
    // (co_ami_gap_by_place.json) has the same schema keyed by GEOID.
    let acsRecord = null;
    let acsIsPlace = false;
    const wantPlace = selectedGeo && (selectedGeo.type === 'place' || selectedGeo.type === 'cdp') && selectedGeo.geoid;
    if (wantPlace && placeAmiData && placeAmiData.places) {
      acsRecord = placeAmiData.places[selectedGeo.geoid] || null;
      if (acsRecord) acsIsPlace = true;
    }
    if (!acsRecord && acsAmiData && Array.isArray(acsAmiData.counties) && countyFips5) {
      const fipsTarget = String(countyFips5).padStart(5, '0');
      for (let i = 0; i < acsAmiData.counties.length; i++) {
        if (acsAmiData.counties[i].fips === fipsTarget) {
          acsRecord = acsAmiData.counties[i];
          break;
        }
      }
    }
    // Read cumulative households-at-or-below and units-affordable-at-or-below
    // straight from the file (both county and place files carry these two
    // fields — using them avoids the files' opposite sign conventions on the
    // precomputed `gap_*` field: county stores units−households, place stores
    // households−units). We then derive the per-band gap by DIFFERENCING these
    // in the computation loop rather than netting the cumulative totals
    // directly: netting cumulative supply against cumulative demand wrongly
    // assumes a unit affordable at a higher AMI can absorb a lower-AMI
    // household, which produced a non-monotonic "cumulative shortfall" (New
    // Castle ≤30% = 190 but ≤40% = 111). Per-band matching + clamping ≥0 keeps
    // it monotonic.
    const acsHhAt = (band) => {
      if (!acsRecord) return null;
      const hh = acsRecord.households_le_ami_pct;
      if (!hh || hh[String(band)] == null) return null;
      const v = Number(hh[String(band)]);
      return Number.isFinite(v) ? v : null;
    };
    const acsUnitsAt = (band) => {
      if (!acsRecord) return 0;
      const un = acsRecord.units_priced_affordable_le_ami_pct;
      if (!un || un[String(band)] == null) return 0;
      const v = Number(un[String(band)]);
      return Number.isFinite(v) ? v : 0;
    };

    // ── Source 2: CHAS fallback (4 tiers, mapped to 4 of 7 bands) ──
    let chasRecord = null;
    if (chasData && countyFips5 && chasData.counties) {
      const fips5 = String(countyFips5).padStart(5, '0');
      chasRecord = chasData.counties[fips5] || null;
    }
    if (!chasRecord && chasData && chasData.state) chasRecord = chasData.state;
    const chasByAmi = (chasRecord && chasRecord.renter_hh_by_ami) || {};
    const isStub = !!(chasData && chasData.meta && chasData.meta.note && chasData.meta.note.includes('Stub'));
    // CHAS only has 4 bands; we expose them at 30/50/80/100 and leave
    // 40/60/70 blank in the CHAS path. The chasLooksSuspect heuristic is
    // identical to the one introduced in PR #881.
    const chasGap = {
      30:  (chasByAmi.lte30    && chasByAmi.lte30.cost_burdened)     || null,
      50:  (chasByAmi['31to50'] && chasByAmi['31to50'].cost_burdened) || null,
      80:  (chasByAmi['51to80'] && chasByAmi['51to80'].cost_burdened) || null,
      100: (chasByAmi['81to100'] && chasByAmi['81to100'].cost_burdened) || null,
    };
    const lte30Total = (chasByAmi.lte30 && Number(chasByAmi.lte30.total)) || 0;
    // Defense-in-depth against ETL drift; the real gate is the statewide
    // assertion at the bottom of scripts/fetch_chas.py. Two adjustments
    // from the original heuristic so genuine tiny rural counties (e.g.
    // Jackson 08057, ~1,400 pop) stop tripping false positives:
    //   - cond #2: lte30Total > 25 (was > 0). Census privacy-suppresses
    //     cost-burden sub-cells when the lte30 cohort is in the single
    //     digits, so cb30 = 0 there is a real artifact, not an ETL bug.
    //   - cond #3: add `> 100` absolute floor on the mid-AMI burden sum.
    //     Without it, lte30Total = 4 makes the * 5 threshold = 20 and
    //     trivially fires on real Census data. The original Table 9
    //     misread produced thousands-scale mid-AMI counts that easily
    //     clear a 100 floor.
    const midAmiBurdenSum = (chasGap[50] || 0) + (chasGap[80] || 0);
    const chasLooksSuspect = (
      !chasRecord ||
      (lte30Total > 25 && chasGap[30] === 0) ||
      (lte30Total > 0 && lte30Total < 100 && midAmiBurdenSum > 100 && midAmiBurdenSum > lte30Total * 5)
    );

    // ── Source pick ───────────────────────────────────────────────
    // ACS is preferred when populated (7-band granularity); CHAS fills
    // in only when ACS is unavailable AND CHAS doesn't trip the sanity
    // check.
    const acsAvailable = acsRecord && BANDS.some(b => acsHhAt(b) != null);
    const usingAcs = acsAvailable;
    const usingChasFallback = !acsAvailable && chasRecord && !chasLooksSuspect;

    const fmt = (U().fmtNum) || ((n) => n.toLocaleString());

    // Compute TWO complementary measures per band ("show both"):
    //   DEMAND  — households needing affordable units at each tier. The
    //     headline rows. Always monotonic, never zero where households exist,
    //     and doesn't depend on the (rougher) supply estimate.
    //       demandCum[band]  = households earning ≤band% AMI (cumulative)
    //       demandTier[band] = households within that single band (cohort)
    //   NET GAP — demand minus the units already priced affordable to it,
    //     matched PER BAND and clamped ≥0 (a surplus of higher-rent units
    //     can't house a lower-income family), then cumulated → monotonic.
    //     Shown as a secondary line, and mirrored to downstream consumers as
    //     "units needed" (what actually has to be built).
    const demandCum = {}, demandTier = {}, gapCum = {}, gapTier = {};
    const gapExplanationRows = {};
    const explanationSource = { kind: usingAcs ? 'acs' : 'chas',
      meta: usingAcs ? ((acsIsPlace ? placeAmiData : acsAmiData) || {}).meta : (chasData || {}).meta,
      record: usingAcs ? acsRecord : chasRecord, selectedGeo: selectedGeo,
      isPlace: acsIsPlace, countyFips: countyFips5,
      isState: !usingAcs && chasRecord === (chasData && chasData.state) };
    let previousExplanationBand = null;
    let prevDemand = 0, prevGapCum = 0, prevHh = 0, prevUn = 0;
    BANDS.forEach((band) => {
      // ── DEMAND (headline) ──
      let dCum = null, dTier = null;
      const priorDemandForExplanation = prevDemand;
      if (usingAcs) {
        const hh = acsHhAt(band);
        if (hh != null) { dCum = hh; dTier = Math.max(0, hh - prevDemand); prevDemand = hh; }
      } else if (usingChasFallback) {
        // CHAS cohorts are cost-burdened households — a demand measure.
        const cohort = chasGap[band];
        if (cohort != null) { dTier = Math.max(0, cohort); prevDemand += dTier; dCum = prevDemand; }
        else if (prevDemand > 0) { dCum = prevDemand; }  // 40/60/70 carry the running total
      }
      demandCum[band]  = (dCum  != null && Number.isFinite(dCum))  ? dCum  : null;
      demandTier[band] = (dTier != null && Number.isFinite(dTier)) ? dTier : null;

      // ── NET GAP (secondary / downstream) ──
      let gTier = null;
      if (usingAcs) {
        const hh = acsHhAt(band);
        if (hh != null) {
          const un = acsUnitsAt(band);
          gapExplanationRows[band] = { band: band, previousBand: previousExplanationBand,
            households: hh, previousHouseholds: prevHh, units: un, previousUnits: prevUn };
          previousExplanationBand = band;
          gTier = Math.max(0, (hh - prevHh) - (un - prevUn));
          prevHh = hh; prevUn = un;
        }
      } else if (usingChasFallback) {
        // No supply data at CHAS granularity → gap equals the demand cohort.
        gTier = chasGap[band] != null ? Math.max(0, chasGap[band]) : null;
      }
      gapTier[band] = (gTier != null && Number.isFinite(gTier)) ? gTier : null;
      let gCum = null;
      if (gapTier[band] != null) { prevGapCum += gapTier[band]; gCum = prevGapCum; }
      else if (usingChasFallback && prevGapCum > 0) { gCum = prevGapCum; }
      gapCum[band] = gCum;

      // Populate the two HEADLINE rows with DEMAND.
      const cumEl = cumulativeCardEls[band];
      if (cumEl) cumEl.textContent = (demandCum[band] != null) ? fmt(demandCum[band]) : '—';
      const tierEl = tierCardEls[band];
      if (tierEl) tierEl.textContent = (demandTier[band] != null) ? fmt(demandTier[band]) : '—';
      explainGapFigure(cumEl, 'renter-demand-cumulative', { displayedValue: demandCum[band],
        households: demandCum[band], sourceContext: explanationSource });
      explainGapFigure(tierEl, 'renter-demand-tier', { displayedValue: demandTier[band],
        households: demandTier[band] == null ? null : demandCum[band],
        previousHouseholds: priorDemandForExplanation, sourceContext: explanationSource });
    });

    const lastNonNull = (obj) => { const vals = BANDS.map(b => obj[b]).filter(v => v != null); return vals.length ? vals[vals.length - 1] : null; };

    // Secondary "net of existing affordable supply" line.
    const netLineEl = document.getElementById('hnaGapNetLine');
    if (netLineEl) {
      const totalGap    = gapCum[100]    != null ? gapCum[100]    : lastNonNull(gapCum);
      const totalDemand = demandCum[100] != null ? demandCum[100] : lastNonNull(demandCum);
      if (usingAcs && totalGap != null && totalDemand != null) {
        // On a HUD CHAS record the counts at 30% to 80% are CHAS; only the 80% to 100% step is ACS (Codex on #3552).
        const netMeta = ((acsIsPlace ? placeAmiData : acsAmiData) || {}).meta || {};
        const netOnChas = ((acsRecord && acsRecord.demand_source) || netMeta.demand_source) === 'chas_renter_by_hamfi';
        const parts = BANDS.filter(b => gapTier[b] != null && gapTier[b] > 0)
          .map(b => 'up to ' + b + '% AMI +' + fmt(gapTier[b]));
        netLineEl.innerHTML =
          '<strong>Band-by-band ' + (netOnChas ? 'HUD CHAS estimate' : 'Census estimate') + ':</strong> ~' + fmt(totalGap) +
          ' of these ' + fmt(totalDemand) + ' renter households at up to 100% AMI are in bands with fewer rentals priced for them than households' +
          (parts.length ? ' <span style="color:var(--muted)">(' + parts.join(', ') + ')</span>' : '') +
          '. <span style="color:var(--muted)">It adds only the bands that are short, and counts every rental at a band&rsquo;s rent as available, so it does not match HUD&rsquo;s count above. Quote HUD&rsquo;s count; use this to see which bands are tightest. ' + (netOnChas ? 'Households and supply from HUD CHAS ' + escHtml(String(netMeta.chas_vintage || '2019-2023').replace('-', '\u2013')) + ' rent groups at 30% to 80% AMI; the 80% to 100% step from ACS B25118 and B25063' : 'Supply from ACS B25063 gross rent') + '; treat as directional.</span>';
        explainGapFigure(netLineEl, 'rental-shortfall-summary', { displayedValue: totalGap,
          rows: gapExplanationRows, sourceContext: explanationSource });
      } else if (usingChasFallback) {
        netLineEl.innerHTML =
          '<span style="color:var(--muted)">Existing-supply data isn’t published at CHAS granularity, so the figures above are cost-burdened households (demand). A net-of-supply gap needs ACS place/county data.</span>';
        explainGapFigure(netLineEl, 'rental-shortfall-summary', { displayedValue: null,
          unavailableReason: netLineEl.textContent, sourceContext: explanationSource });
      } else {
        netLineEl.innerHTML = '';
        explainGapFigure(netLineEl, 'rental-shortfall-summary', { displayedValue: null,
          unavailableReason: null, sourceContext: explanationSource });
      }
    }

    const projectedEl = document.getElementById('hnaProjectedDeficit');
    if (projectedEl) {
      const state = (window.HNAState && window.HNAState.state) || {};
      const proj = state.lastProj || null;
      const hhSeries = proj && proj.housing_need && Array.isArray(proj.housing_need.households_dola)
        ? proj.housing_need.households_dola
        : null;
      const years = Array.isArray(proj && proj.years) ? proj.years : [];
      const baseHh = hhSeries && Number.isFinite(Number(hhSeries[0])) && Number(hhSeries[0]) > 0 ? Number(hhSeries[0]) : null;
      const idxFor = (horizon) => {
        if (!hhSeries || !years.length) return -1;
        const baseYear = Number(proj.baseYear || years[0]);
        const byYear = years.findIndex(y => Number(y) === baseYear + horizon);
        return byYear >= 0 ? byYear : (horizon < hhSeries.length ? horizon : -1);
      };
      const totalToday = gapCum[100] != null ? gapCum[100] : lastNonNull(gapCum);
      if (usingAcs && baseHh != null && totalToday != null) {
        const horizons = [
          { label: 'Today', idx: 0, growth: 1 },
          { label: '+10yr', idx: idxFor(10), growth: null },
          { label: '+20yr', idx: idxFor(20), growth: null },
        ].map(h => {
          const hh = h.idx >= 0 && hhSeries[h.idx] != null ? Number(hhSeries[h.idx]) : null;
          return Object.assign({}, h, { growth: h.growth || (hh && baseHh ? hh / baseHh : null) });
        });
        const projectedByBand = BANDS.map(band => {
          const today = gapTier[band] != null ? gapTier[band] : 0;
          return {
            band,
            today,
            h10: horizons[1].growth != null ? today * horizons[1].growth : null,
            h20: horizons[2].growth != null ? today * horizons[2].growth : null,
          };
        }).filter(row => row.today > 0 || row.h10 > 0 || row.h20 > 0);
        const totalAt = (key) => projectedByBand.reduce((sum, row) => sum + (row[key] || 0), 0);
        const total10 = horizons[1].growth != null ? totalAt('h10') : null;
        const total20 = horizons[2].growth != null ? totalAt('h20') : null;
        const more20 = total20 != null ? Math.max(0, total20 - totalToday) : null;
        const rows = projectedByBand.map(row =>
          '<tr>' +
            '<td style="padding:4px 6px;border-bottom:1px solid var(--border);">Up to ' + row.band + '% AMI</td>' +
            '<td style="padding:4px 6px;border-bottom:1px solid var(--border);text-align:right;">' + fmt(row.today) + '</td>' +
            '<td style="padding:4px 6px;border-bottom:1px solid var(--border);text-align:right;">' + (row.h10 != null ? fmt(Math.round(row.h10)) : '—') + '</td>' +
            '<td style="padding:4px 6px;border-bottom:1px solid var(--border);text-align:right;">' + (row.h20 != null ? fmt(Math.round(row.h20)) : '—') + '</td>' +
          '</tr>'
        ).join('');
        projectedEl.innerHTML =
          '<strong>Band-by-band rental deficit (Census), today and projected:</strong> about ' + fmt(Math.round(totalToday)) + ' households short today, adding the bands that are short' +
          (total10 != null ? '; about ' + fmt(Math.round(total10)) + ' in 10 years' : '') +
          (total20 != null ? '; about ' + fmt(Math.round(total20)) + ' in 20 years' : '') +
          (more20 != null ? ', or about ' + fmt(Math.round(more20)) + ' more from growth.' : '.') +
          '<div style="overflow-x:auto;margin-top:.45rem;"><table style="width:100%;border-collapse:collapse;font-size:1rem;">' +
            '<thead><tr><th data-tip="Household income as a share of area median income (AMI), HUD income limits." style="padding:4px 6px;text-align:left;border-bottom:1px solid var(--border);">AMI band</th><th data-tip="Renter households in this band without an affordable home today (ACS)." style="padding:4px 6px;text-align:right;border-bottom:1px solid var(--border);">Today</th><th data-tip="Today\'s shortfall scaled by DOLA household growth over 10 years." style="padding:4px 6px;text-align:right;border-bottom:1px solid var(--border);">In 10 years</th><th data-tip="Today\'s shortfall scaled by DOLA household growth over 20 years. This is the affordable rental deficit, a different measure from total homes needed." style="padding:4px 6px;text-align:right;border-bottom:1px solid var(--border);">In 20 years</th></tr></thead>' +
            '<tbody>' + rows + '</tbody>' +
          '</table></div>' +
          '<span style="color:var(--muted)">Projection scales today\'s per-band demand by the DOLA household-growth factor and keeps existing affordable-priced supply constant. This is the income-targeted affordable rental deficit, not the vacancy-based total-units method.</span>';
        const renderedRows = projectedEl.querySelectorAll('tbody tr');
        projectedByBand.forEach((row, index) => {
          const figure = renderedRows[index] && renderedRows[index].cells[1];
          if (figure) figure.id = 'hnaGapToday' + row.band;
          explainGapFigure(figure, 'rental-shortfall-band', { displayedValue: row.today,
            rows: [gapExplanationRows[row.band]], sourceContext: explanationSource });
        });
      } else if (usingChasFallback) {
        projectedEl.innerHTML =
          '<span style="color:var(--muted)">Projected affordable deficit needs ACS place/county supply data; CHAS fallback only provides demand cohorts.</span>';
      } else {
        projectedEl.innerHTML = '';
      }
    }

    // Cost-burdened renter COUNT — a complementary "current pressure" measure
    // alongside the income-based demand. The cards above size who NEEDS
    // affordable units by income tier; this line sizes who is currently HURT
    // by cost (renters paying >30% of income on rent), so the two counts can
    // be read together as demand-side vs cost-side.
    const burdenEl = document.getElementById('hnaGapBurdenContext');
    if (burdenEl) {
      // Profile is passed in from the controller (the call site has it loaded);
      // fall back to state.current.profile for callers that don't pass it.
      const prof = profile || (window.HNAState && window.HNAState.state && window.HNAState.state.current && window.HNAState.state.current.profile) || null;
      // The count and its denominator come from the same table (B25070: renters whose
      // burden is computed), as on the rent-burden panel. Multiplying ALL renter
      // households (DP04_0047E) by that table's rate overstated the count, because
      // the rate's universe leaves out renters with no income or no cash rent.
      const counts = (prof && U().rentBurdenCounts) ? U().rentBurdenCounts(prof) : null;
      // The share-only fallback needs both published percentages and at least one renter household:
      // rentBurden30Plus turns a missing (null) percentage into 0, so check absence before it runs.
      const has = (k) => prof && prof[k] !== null && prof[k] !== undefined && prof[k] !== '' && Number.isFinite(Number(prof[k]));
      const pctMeasured = (has('DP04_0141PE') && has('DP04_0142PE')) || (has('DP04_0145PE') && has('DP04_0146PE'));
      const rentersMeasured = has('DP04_0047E') && Number(prof.DP04_0047E) > 0;
      const burdenPct = (pctMeasured && rentersMeasured && U().rentBurden30Plus) ? U().rentBurden30Plus(prof) : null;
      const tail = ' <span style="color:var(--muted)">Cost-side complement to the income-side demand above — different lens on the same housing-need story.</span>';
      if (counts) {
        burdenEl.innerHTML =
          '<strong>Current cost pressure:</strong> ' + fmt(counts.atLeast30Households) + ' of ' + fmt(counts.computedHouseholds) +
          ' renter households whose rent burden is measured (' + counts.atLeast30Pct.toFixed(1) + '%) pay 30% or more of income on rent' +
          ' (ACS ' + (counts.series === 'acs5' && /^\d{4}$/.test(counts.year) ? (Number(counts.year) - 4) + '–' + counts.year + ' 5-year' : counts.year) + ', table B25070).' + tail;
      } else if (burdenPct != null && Number.isFinite(burdenPct)) {
        burdenEl.innerHTML =
          '<strong>Current cost pressure:</strong> ' + burdenPct.toFixed(1) + '% of renter households pay 30% or more of income on rent. ' +
          'The household count behind this share is not on file for this place, so no count is shown.' + tail;
      }
      if (counts || (burdenPct != null && Number.isFinite(burdenPct))) {
        // Same rule as the score card: a share the ranking index rejected is
        // not shown. The guard keeps a later geography's line in place.
        const shown = burdenEl.innerHTML;
        if (U().acsBurdenRejected) {
          U().acsBurdenRejected(prof._geoid).then(function (rejected) {
            if (rejected && burdenEl.innerHTML === shown) burdenEl.innerHTML = '';
          });
        }
      } else {
        burdenEl.innerHTML = '';
      }
    }

    // Heatmap bar segments use the per-tier DEMAND cohorts (the second card
    // row) so widths sum to 100% and every populated band shows.
    const cardValues = demandTier;

    // Confidence badge
    if (confEl) {
      if (usingAcs) {
        // F30: flag place-level vs county-fallback so a place that lacks
        // place-level data (and thus shows its county's gap) is honest.
        const placeFellBackToCounty = wantPlace && !acsIsPlace;
        // The income-limit year comes from the file the figures came from; a
        // typed year said "HUD 2025" for months over 2026 limits (#2008).
        const ilMeta = ((acsIsPlace ? placeAmiData : acsAmiData) || {}).meta || {};
        const ilLabel = ilMeta.hud_income_limits_year
          ? 'HUD ' + ilMeta.hud_income_limits_year + ' income limits'
          : 'HUD income limits (year unavailable)';
        // Since 29 Dec 2026 tiers 30-80 come from HUD CHAS on both sides
        // (scripts/hna/apply_chas_renter_demand.py); 100 adds the ACS step from 80.
        // The record's own source first: one record can fall back to ACS in a CHAS file (Codex on #3552).
        const gapIsChas = ((acsRecord && acsRecord.demand_source) || ilMeta.demand_source) === 'chas_renter_by_hamfi';
        confEl.textContent = acsIsPlace ? (gapIsChas ? 'HUD CHAS (place)' : 'ACS-derived (place)')
                            : placeFellBackToCounty ? 'County (no place data)'
                            : (gapIsChas ? 'HUD CHAS' : 'ACS-derived');
        confEl.className   = 'data-reliability-badge ' + (placeFellBackToCounty ? 'drb--warn' : 'drb--ok');
        confEl.title       = (gapIsChas
            ? (placeFellBackToCounty ? 'No place-level AMI-gap data for this jurisdiction — showing its CONTAINING COUNTY’s shortfall as a fallback. Place totals will be smaller. ' : '') +
              'Renter households and rental homes by income from HUD CHAS ' + (ilMeta.chas_vintage || '2019–2023') + ', each household matched to the limit for its own size. 40, 60 and 70% split CHAS groups by the ACS shape; 100% uses Census ACS against ' + ilLabel + '. '
            : acsIsPlace
            ? 'Place-level rental shortfall for the selected jurisdiction (Census ACS B25118 renter households + B25063 gross rent at place geography vs ' + ilLabel + '). '
            : placeFellBackToCounty
            ? 'No place-level AMI-gap data for this jurisdiction — showing its CONTAINING COUNTY’s shortfall as a fallback. Place totals will be smaller. '
            : 'Cumulative rental shortfall computed from ACS B25118 renter households by income + B25063 gross rent against ' + ilLabel + '. ')
          + '7-band granularity (30/40/50/60/70/80/100% AMI).';
      } else if (usingChasFallback) {
        confEl.textContent = 'HUD CHAS';
        confEl.className   = 'data-reliability-badge drb--ok';
        confEl.title       = 'HUD CHAS ' + ((chasData && chasData.meta && chasData.meta.vintage) || '') + '. CHAS bands are coarser than ACS: 30% or less, 31-50, 51-80, 81-100 — intermediate bands (40, 60, 70%) shown as "—".';
      } else if (chasLooksSuspect) {
        confEl.textContent = 'Review CHAS';
        confEl.className   = 'data-reliability-badge drb--warn';
        confEl.title       = 'The HUD CHAS figure for households at or below 30% AMI failed a consistency check, and no ACS-based figure is available for this geography.';
      } else if (isStub) {
        confEl.textContent = 'Estimated';
        confEl.className   = 'data-reliability-badge drb--warn';
        confEl.title       = 'Gap derived from ACS cost-burden rates (stub). Actual CHAS data loads via workflow.';
      } else {
        confEl.textContent = '—';
        confEl.className   = 'data-reliability-badge drb--warn';
      }
    }

    // ── Severity bar (heatmap legend across the 7 bands) ───────────
    // Single horizontal gradient with the 7 cumulative shortfall bands
    // shown as a high-contrast heatmap (deep red at ≤30% — most severe —
    // to muted blue at ≤100% — least severe / total cumulative). Previous
    // 3-color bar used --bad / --warn / --accent2 which rendered too
    // close in saturation; replaced with explicit hex codes from a
    // sequential heatmap palette (ColorBrewer YlOrRd / OrRd).
    const HEATMAP = {
      30:  '#7f1416',   // crimson — extremely low
      40:  '#b32024',   // deep red — deeply affordable
      50:  '#e23f25',   // red-orange — very low
      60:  '#f57a30',   // orange — low (LIHTC threshold)
      70:  '#f9a949',   // amber — moderate
      80:  '#fad96a',   // yellow — workforce
      100: '#4a90d9',   // muted blue — total cumulative (visually distinct from the gradient)
    };
    if (barEl) {
      // Build segments using the SAME incremental cohort values shown in
      // the cards. Bar widths are proportional to each tier's share of
      // the total cumulative gap (sum of cohorts = total), so the stacked
      // bar sums to 100% by construction.
      const segments = BANDS.map(band => {
        const val = cardValues[band];
        return { band, val, color: HEATMAP[band], hasData: val != null && Number.isFinite(val) && val > 0 };
      });
      const total = segments.reduce((s, seg) => s + (seg.hasData ? seg.val : 0), 0);
      if (total > 0) {
        const blocks = segments.map(s => {
          if (!s.hasData) return '';
          const widthPct = Math.max(1, Math.round((s.val / total) * 100));
          return '<div style="flex:0 0 ' + widthPct + '%;background:' + s.color + ';min-width:1px;" ' +
            'title="' + s.band + '% AMI band: ' + fmt(s.val) + ' renter households need units at this tier"></div>';
        }).join('');
        const labels = segments.map(s =>
          '<span style="display:inline-flex;align-items:center;gap:4px;">' +
            '<span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:' + s.color + ';"></span>' +
            s.band + '% (' + (s.hasData ? fmt(s.val) : '—') + ')' +
          '</span>'
        ).join('');
        // M3 — the income-limit year comes from the file the figures came from.
        const ilMetaNote = ((acsIsPlace ? placeAmiData : acsAmiData) || {}).meta || {};
        const ilYearNote = ilMetaNote.hud_income_limits_year ? 'HUD FY' + ilMetaNote.hud_income_limits_year + ' income limits' : 'HUD income limits';
        const sourceNote = usingAcs && ((acsRecord && acsRecord.demand_source) || ilMetaNote.demand_source) === 'chas_renter_by_hamfi'
          ? 'HUD CHAS ' + (ilMetaNote.chas_vintage || '2019–2023') + ' renter households and rental homes by income (100% AMI from ACS, ' + ilYearNote + ') · per-tier cohorts'
          : usingAcs
          ? 'ACS-derived (B25118 renter households by income and B25063 gross rent, compared with ' + ilYearNote + ') · per-tier cohorts'
          : usingChasFallback
            ? 'HUD CHAS · only 30/50/80/100% tiers have data (40/60/70 blank)'
            : '';
        barEl.innerHTML =
          '<div style="display:flex;height:10px;border-radius:4px;overflow:hidden;background:var(--bg2);border:1px solid var(--border);" ' +
            'role="img" aria-label="AMI gap heatmap — per-tier cohorts across 7 income bands">' + blocks + '</div>' +
          '<div style="display:flex;flex-wrap:wrap;gap:6px 14px;font-size:1rem;color:var(--muted);margin-top:6px;">' +
            labels +
          '</div>' +
          '<div style="font-size:1rem;color:var(--text);margin-top:8px;padding-top:6px;border-top:1px solid var(--border);">' +
            '<strong>Total renter households needing affordable units at or below 100% AMI:</strong> ' + fmt(total) +
          '</div>' +
          (sourceNote
            ? '<div style="font-size:1rem;color:var(--muted);margin-top:2px;font-style:italic;">' + sourceNote + '</div>'
            : '');
      } else if (chasLooksSuspect) {
        barEl.innerHTML =
          '<p style="margin:.5rem 0 0;padding:.55rem .7rem;border:1px solid color-mix(in srgb,var(--warn) 30%,transparent);' +
          'background:color-mix(in srgb,var(--warn) 6%,transparent);border-radius:6px;font-size:1rem;color:var(--muted)">' +
          '<strong style="color:var(--warn)">⚠ Data quality note:</strong> ' +
          'no ACS-derived gap available for this geography, and the cached HUD CHAS row for this county did not pass a consistency check for households at or below 30% AMI ' +
          '(known fetch_chas.py ETL bug — being repaired). Cross-check with the ' +
          '<a href="https://www.huduser.gov/portal/datasets/cp.html" target="_blank" rel="noopener" style="color:var(--accent)">HUD CHAS Query Tool</a>.' +
          '</p>';
      } else {
        barEl.innerHTML = '';
      }
    }

    // Mirror values onto HNAState for downstream consumers.
    //
    // Backward-compatibility contract — lihtc-deal-predictor.js,
    // pma-ui-controller.js, and hna-market-bridge.js treat
    // ami{30,50,60}UnitsNeeded as the NON-OVERLAPPING cohorts ≤30 / 31-50
    // / 51-60 (the original CHAS Table 9 buckets) and sum them. ACS data
    // is cumulative (≤band includes lower bands), so we derive the
    // cohorts by differencing to keep that contract intact. New bands
    // (40/70/80/100) are exposed only as Cumulative — no UnitsNeeded
    // alias — to avoid ambiguity with the original 30/50/60 contract.
    //
    //   ami30UnitsNeeded   = HHs in 0-30% AMI cohort                  (= cum(30))
    //   ami50UnitsNeeded   = HHs in 31-50% cohort                     (= cum(50) - cum(30))
    //   ami60UnitsNeeded   = HHs in 51-60% cohort                     (= cum(60) - cum(50))
    //   ami{N}Cumulative   = raw cumulative ≤N% AMI gap (all 7 bands)
    //   totalUndersupply   = ami100Cumulative
    if (window.HNAState) {
      const mirror = { sourceKind: usingAcs ? 'acs-derived' : (usingChasFallback ? 'chas' : 'unavailable') };
      // Downstream "units needed" = the NET GAP (what must be built), i.e. the
      // monotonic per-band-matched cumulative — not raw demand.
      const cum = (band) => (gapCum[band] != null && Number.isFinite(gapCum[band])) ? gapCum[band] : 0;
      BANDS.forEach(band => { mirror['ami' + band + 'Cumulative'] = cum(band); });
      // Backward-compat 30/50/60 cohorts (non-overlapping) for existing consumers
      mirror.ami30UnitsNeeded = cum(30);
      mirror.ami50UnitsNeeded = Math.max(0, cum(50) - cum(30));
      mirror.ami60UnitsNeeded = Math.max(0, cum(60) - cum(50));
      // Total = cumulative gap at the highest band (≤100% AMI)
      mirror.totalUndersupply = cum(100);
      window.HNAState.state.affordabilityGap = mirror;
    }

    // Dated source line for whichever source filled the cards.
    let srcEl = document.getElementById('hnaGapSource');
    if (!srcEl) {
      srcEl = document.createElement('p');
      srcEl.id = 'hnaGapSource';
      srcEl.className = 'chart-source';
      panel.appendChild(srcEl);
    }
    const link = (href, text) => '<a href="' + href + '" target="_blank" rel="noopener">' + text + '</a>';
    if (usingAcs) {
      const meta = ((acsIsPlace ? placeAmiData : acsAmiData) || {}).meta || {};
      const acsYear = meta.acs_year ? Number(meta.acs_year) : null;
      const file = acsIsPlace ? 'data/co_ami_gap_by_place.json' : 'data/co_ami_gap_by_county.json';
      srcEl.innerHTML = 'Source: ' +
        (((acsRecord && acsRecord.demand_source) || meta.demand_source) === 'chas_renter_by_hamfi'
          ? link('https://www.huduser.gov/portal/datasets/cp.html', 'HUD CHAS ' + (meta.chas_vintage || '2019–2023')) + ' at 30–80% AMI; 100% from ' : '') +
        link('https://data.census.gov/table/ACSDT5Y' + (acsYear || '') + '.B25118', 'Census ACS ' + (acsYear ? (acsYear - 4) + '–' + acsYear + ' ' : '') + '5-year (B25118, B25063)') +
        ' scored against ' + link('https://www.huduser.gov/portal/datasets/il.html', 'HUD FY' + (meta.hud_income_limits_year || '') + ' income limits') +
        ' · ' + link(file, 'site file') + (meta.generated_at ? ', built ' + String(meta.generated_at).slice(0, 10) : ', date unconfirmed');
    } else if (usingChasFallback) {
      const meta = (chasData && chasData.meta) || {};
      srcEl.innerHTML = 'Source: ' + link(meta.url || 'https://www.huduser.gov/portal/datasets/cp.html', 'HUD CHAS ' + (meta.vintage || '(vintage unconfirmed)')) +
        ' · ' + link('data/hna/chas_affordability_gap.json', 'site file') + (meta.generated ? ', built ' + String(meta.generated).slice(0, 10) : '');
    } else {
      srcEl.textContent = '';
    }

    panel.hidden = false;
  }

  function renderFmrPanel(countyFips5) {
    // Renders the HUD Fair Market Rents + Income Limits tables (years from the data file) for
    // the chosen county. Pre-fix: this function was an empty stub and
    // targeted the wrong container id ('fmrPanel'). The actual HTML has
    // three containers:
    //   #hudFmrAreaName        — area name label
    //   #hudFmrTable           — FMR by bedroom size table
    //   #hudIncomeLimitsTable  — Income Limits by HH size table
    //
    // Real rendering work is done by window.HudFmr (data-connectors/
    // hud-fmr.js) which already builds the HTML tables. We just have
    // to wait for HudFmr to load and mount the output.
    if (!countyFips5) return;
    const areaEl    = document.getElementById('hudFmrAreaName');
    const fmrEl     = document.getElementById('hudFmrTable');
    const incomeEl  = document.getElementById('hudIncomeLimitsTable');
    if (!fmrEl && !incomeEl) return;

    function _doRender() {
      if (!window.HudFmr || !window.HudFmr.isLoaded()) return false;
      const summary = window.HudFmr.getSummaryByFips(countyFips5);
      if (areaEl && summary) {
        areaEl.textContent = (summary.fmr_area_name || summary.county_name || 'Unknown area') +
          (summary.ami_4person ? ' · 4-person AMI: $' + Number(summary.ami_4person).toLocaleString() : '');
      }
      // Header definitions for the two HUD tables (shown by table-header-tips.js).
      const tipHeaders = (el, tipFor) => {
        if (!el) return;
        el.querySelectorAll('th').forEach((th) => {
          if (th.getAttribute('data-tip')) return;
          const tip = tipFor(String(th.textContent || '').trim());
          if (tip) th.setAttribute('data-tip', tip);
        });
      };
      if (fmrEl) {
        const html = window.HudFmr.renderFmrTable(countyFips5);
        fmrEl.innerHTML = html || '<span style="color:var(--muted)">FMR data unavailable.</span>';
        tipHeaders(fmrEl, (t) => /bedroom/i.test(t)
          ? 'Number of bedrooms in the unit.'
          : /FMR/i.test(t) ? 'HUD Fair Market Rent: the monthly gross rent, including utilities, HUD uses to set voucher payment standards for this area.' : null);
      }
      if (incomeEl) {
        const html = window.HudFmr.renderIncomeLimitsTable(countyFips5);
        incomeEl.innerHTML = html || '<span style="color:var(--muted)">Income limits data unavailable.</span>';
        tipHeaders(incomeEl, (t) => /AMI/i.test(t)
          ? 'Income limit as a share of HUD area median income (AMI).'
          : /person/i.test(t) ? 'Yearly income limit for a household of this size (HUD income limits).' : null);
      }
      return true;
    }

    if (_doRender()) return;
    // HudFmr not loaded yet — wait for the loaded event then re-render.
    if (window.HudFmr && typeof window.HudFmr.load === 'function') {
      window.HudFmr.load().then(_doRender).catch(function () {
        if (fmrEl) fmrEl.innerHTML = '<span style="color:var(--muted)">FMR data failed to load.</span>';
      });
    } else {
      // Fall back to polling once for the connector script to land.
      document.addEventListener('HudFmr:loaded', _doRender, { once: true });
    }
  }

  // Housing Needs Scorecard: the computation (components, peer pools, the
  // scoring policy and percentiles) is js/hna/need-scorecard.js, one module the
  // HNA pages and the place hub share (closeout ledger P04). This file draws it.
  function _needScorecard() {
    if (typeof window !== 'undefined' && window.HNANeedScorecard) return window.HNANeedScorecard;
    if (typeof module === 'object' && typeof require === 'function') {
      try { return require('./need-scorecard.js'); } catch (e) { /* not available */ }
    }
    return null;
  }

  function _scorecardCard(label, rawValueText, percentile, peerLabel, helperText) {
    // Banded on the component's own percentile, using the SAME thresholds as
    // the composite below. It used to band on a 0-25 "points" contribution,
    // which stopped being meaningful when the composite became the mean of
    // the present components rather than a sum of four fixed 25-point slots:
    // with three components present each contributes up to 33, with four up
    // to 25, so a fixed /25 label would have read differently for two
    // geographies whose components were equally severe.
    const p100 = percentile != null ? percentile * 100 : null;
    let sev = 'var(--good,#16a34a)';
    if (p100 != null) {
      if (p100 >= 70) sev = 'var(--bad,#dc2626)';
      else if (p100 >= 50) sev = 'var(--warn,#d97706)';
      else if (p100 >= 30) sev = 'var(--accent,#1d4ed8)';
    } else {
      sev = 'var(--muted)';
    }

    const pctText = p100 != null
      ? 'p' + Math.round(p100) + ' vs ' + peerLabel
      : 'No peer data';

    return '<div style="padding:.65rem;border:1px solid var(--border);border-radius:8px;background:var(--bg2);">' +
      '<div style="font-size:1rem;color:var(--muted);font-weight:600">' + escHtml(label) + '</div>' +
      '<div style="font-size:1.3rem;font-weight:800;color:' + sev + ';font-variant-numeric:tabular-nums;line-height:1.1;margin-top:2px">' + escHtml(rawValueText) + '</div>' +
      '<div style="font-size:1rem;color:var(--muted);margin-top:3px">' + escHtml(pctText) + '</div>' +
      (helperText ? '<div style="font-size:1rem;color:var(--muted);margin-top:4px;line-height:1.35;font-style:italic">' + escHtml(helperText) + '</div>' : '') +
    '</div>';
  }

  /**
   * The scorecard has several legitimate reasons to render nothing — most
   * commonly the statewide default view, where geoid is '08', there is no
   * contextCounty, and the peer-normalised composite has no meaning because
   * Colorado has no peer to rank against.
   *
   * Every one of those paths used to hide the panel and return without
   * touching the decision strip, so the 'need' tile kept its initial
   * placeholder and read "— Loading" forever. On the statewide view — the one
   * every first-time visitor lands on — that permanent "Loading" was the very
   * first data on the page, and it says "this site is broken" rather than
   * "this measure does not apply here".
   *
   * Absence is a real answer; render it as one, and say what to do next.
   */
  function _scorecardUnavailable(container, value, read) {
    if (container) container.style.display = 'none';
    updateDecisionStrip({
      need: { value: value, read: read, href: '#hnaScorecardPanel', tone: 'unavailable' },
    });
  }

  /**
   * Potential location: transit zone (#1937 Phase 3).
   * How much of this geography passes the HB26-1065 2-mile screen, from
   * data/hna/transit-zone-by-geography.json (built weekly from the CDOT-first
   * statewide stop file). Every figure carries the provisional note from
   * TransitZone.designation(), so it never reads as an eligibility finding.
   * Missing, stale or unmatched data renders "Unavailable" with the reason.
   */
  var _transitZoneRenderSeq = 0;
  function renderTransitZonePanel(geoid, now) {
    var mount = document.getElementById('hnaTransitZoneContent');
    if (!mount) return Promise.resolve(null);
    now = (now && typeof now.getTime === 'function') ? now : new Date();
    // The panel says which geography it is showing (data-tz-geoid) and is
    // cleared the moment another is asked for, so an export taken mid-load
    // cannot pass off the previous place's figures as this one's. Only the
    // latest request may write: a slow earlier fetch never overwrites it.
    var seq = ++_transitZoneRenderSeq;
    mount.innerHTML = '<p class="hna-tz__loading">Loading transit zone figures\u2026</p>';
    mount.setAttribute('data-tz-state', 'loading');
    mount.setAttribute('data-tz-geoid', String(geoid == null ? '' : geoid));
    mount.removeAttribute('data-tz-radius');
    mount.removeAttribute('data-tz-stops-generated');
    function unavailable(reason) {
      if (seq !== _transitZoneRenderSeq) return null;
      mount.innerHTML = '<p class="hna-tz__unavailable"><strong>Unavailable.</strong> ' + escHtml(reason) + '</p>';
      mount.setAttribute('data-tz-state', 'unavailable');
      return null;
    }
    var TZ = window.TransitZone;
    if (!TZ || typeof TZ.areaSummary !== 'function') {
      return Promise.resolve(unavailable('The transit zone screen did not load.'));
    }
    return Promise.all([
      fetch('data/hna/transit-zone-by-geography.json').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
      fetch('data/policy/thiz-map-status.json').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
    ]).then(function (parts) {
      // Every figure, label and reason comes from TransitZone.areaSummary —
      // the same summary the recommendation, the for-sale study and the
      // exports read — so this panel cannot disagree with them.
      if (seq !== _transitZoneRenderSeq) return null;   // superseded
      var tz = TZ.areaSummary(parts[0], geoid, parts[1], now);
      if (tz.status !== 'ok') {
        return unavailable(tz.unavailableCode === 'not_covered' || tz.unavailableCode === 'no_geography'
          ? 'Transit zone figures cover Colorado counties, towns and CDPs; pick one to see them.'
          : tz.unavailableReason);
      }
      var rec = parts[0].geographies[geoid];
      var radius = escHtml(String(tz.radiusMiles));
      var name = escHtml(tz.name || 'this area');
      var near = tz.nearestConfirmedStop;
      var html = '';
      html += '<div class="hna-tz__tiles" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:.6rem;margin:.4rem 0 .8rem;">' +
        '<div class="hna-tz__tile" data-tz="share"><div style="font-size:1.6rem;font-weight:700;">' + escHtml(tz.shareLabel) + '</div>' +
          '<div style="color:var(--muted);">of ' + name + ' is within ' + radius + ' miles of a confirmed transit stop</div></div>' +
        // The half-mile tile: its distance, label and disclosure all come
        // from TransitZone.qapTodDistance (thiz-map-status.json), so the
        // figure never appears without "measured straight-line; CHFA scores
        // walking distance" (#1961). The exports read these attributes.
        (tz.halfMile
          ? '<div class="hna-tz__tile" data-tz="half" data-tz-half-state="ok" data-tz-half-label="' + escHtml(tz.halfMile.plainLabel) + '">' +
              '<div style="font-size:1.6rem;font-weight:700;">' + escHtml(tz.halfMileLabel) + '</div>' +
              '<div style="color:var(--muted);">is within ' + escHtml(tz.halfMile.label) + ' of a confirmed stop (CHFA QAP transit-oriented distance)</div>' +
              '<div class="hna-tz__disclosure" data-tz-disclosure style="color:var(--muted);font-size:.85rem;">' + escHtml(tz.halfMileDisclosure) + '</div></div>'
          : '<div class="hna-tz__tile" data-tz="half" data-tz-half-state="unavailable">' +
              '<div style="font-size:1.6rem;font-weight:700;">Unavailable</div>' +
              '<div style="color:var(--muted);">' + escHtml(tz.halfMileUnavailableReason) + '</div></div>') +
        '<div class="hna-tz__tile" data-tz="nearest"><div style="font-size:1.6rem;font-weight:700;">' +
          (near ? escHtml(String(near.distance_miles)) + ' mi' : '—') + '</div>' +
          '<div style="color:var(--muted);">' + (near
            ? 'from the centre to the nearest confirmed stop: ' + escHtml(near.name || 'unnamed stop') + ' (' + escHtml(near.agency || 'agency not listed') + ')'
            : 'no confirmed stop found in Colorado data') + '</div></div>' +
        '</div>';
      // The map: stops and the merged screening radius (js/transit-zone-map.js).
      html += '<div class="hna-tz__map" data-tz-map></div>';
      if (tz.edgeOnly) {
        html += '<p>Less than 1% of ' + name + ' — a strip along its edge — is within ' + radius + ' miles of a confirmed stop; ' +
          'the nearest is ' + escHtml(String(tz.nearestToBoundaryMiles)) + ' miles from the boundary. Only sites on that edge could pass the screen.</p>';
      } else if (tz.noneWithinRadius) {
        html += '<p>No part of ' + name + ' is within ' + radius + ' miles of a fixed-route stop that CDOT or a transit agency publishes. ' +
          'Demand-response (dial-a-ride) service and private shuttle pickups have no public stops, so they do not count toward this screen.</p>';
      }
      if (tz.shareAny !== null && tz.shareAny > tz.share) {
        html += '<p style="color:var(--muted);">Counting OpenStreetMap stops that neither CDOT nor an agency confirms, the share rises to ' + escHtml(tz.shareAnyLabel) +
          '. Those stops are unconfirmed, so they are left out of the figures above. Private airport and hotel shuttle pickups are left out of every figure: they are not public transit.</p>';
      }
      html += '<p><strong>Transit Zone credit.</strong> Only housing inside an OEDIT-designated Transit and Housing Investment Zone can receive the HB26-1065 credit. ' +
        (tz.share > 0 ? 'Sites in the ' + escHtml(tz.shareLabel) + ' above pass the ' + radius + '-mile screen and are worth checking; sites elsewhere in ' + name + ' do not.'
         : tz.edgeOnly ? 'Only a site on that edge strip could pass the ' + radius + '-mile screen.'
         : 'No site here passes the ' + radius + '-mile screen.') + '</p>';
      html += '<p class="hna-tz__designation" data-tz-designation="' + escHtml(tz.designation) + '" style="padding:.5rem .7rem;border-left:3px solid var(--warn);background:var(--warn-dim);">' +
        escHtml(tz.designationNote) + '</p>';
      html += '<p style="color:var(--muted);font-size:.95rem;">Source: CDOT Statewide Transit Points, transit agency schedule feeds and OpenStreetMap, merged weekly; ' +
        'about ' + escHtml(String(rec.samples)) + ' sample points inside this boundary. Distances are straight-line.</p>';
      mount.innerHTML = html;
      mount.setAttribute('data-tz-state', 'ok');
      mount.setAttribute('data-tz-radius', String(tz.radiusMiles));
      mount.setAttribute('data-tz-stops-generated', String(tz.stopsGenerated));
      var mapMount = mount.querySelector('[data-tz-map]');
      if (window.TransitZoneMap && mapMount) {
        window.TransitZoneMap.render(mapMount, { geoid: geoid, name: tz.name, mapStatus: parts[1] });
      } else if (mapMount) {
        mapMount.innerHTML = '<p style="color:var(--muted);"><strong>Map unavailable.</strong> The map script did not load.</p>';
      }
      return rec;
    });
  }

  function renderHnaScorecardPanel(geoid) {
    // container is the detailed panel this view may or may not carry (the
    // split views only include a subset of the canonical page's sections).
    // Its absence used to short-circuit the whole function, so the decision-
    // strip "Need" tile never got a real value on those views and sat on its
    // "Loading" placeholder forever (visible once #1780 stopped it from
    // hiding under a stuck spinner). The score is computed from state that
    // has nothing to do with this DOM node; only the detailed HTML below
    // actually needs it, so container==null no longer skips the scoring —
    // it only skips writing the panel nobody asked this view to show.
    const container = document.getElementById('hnaScorecardPanel');
    if (!geoid) { _scorecardUnavailable(container, 'Not scored', 'Select a jurisdiction'); return; }

    const state = S() && S().state;
    const chasData = state && state.chasData;
    const econData = state && state.blsEconData;
    const profile  = state && state.lastProfile;
    if (!chasData) { _scorecardUnavailable(container, 'Not scored', 'Need data unavailable'); return; }

    // County FIPS resolution — for state-level the statewide row applies;
    // for places/CDPs the containing county is used per existing behaviour.
    const countyFips = String(geoid).length === 5 ? geoid : (state.contextCounty || null);
    if (!countyFips) {
      // Statewide (geoid '08') lands here: no contextCounty, and the composite
      // is peer-normalised against other Colorado jurisdictions, so there is
      // nothing to rank the state itself against.
      const isStatewide = String(geoid) === '08' || (state && state.current && state.current.geoType === 'state');
      _scorecardUnavailable(container, 'Not scored',
        isStatewide ? 'Choose a county or place' : 'No containing county');
      return;
    }
    const countyRec = (chasData.counties || {})[countyFips];
    if (!countyRec || !countyRec.summary) {
      _scorecardUnavailable(container, 'Not scored', 'No CHAS data for this county');
      return;
    }
    // F254 (Codex Finding 14) — when a place/CDP is selected, the
    // scorecard transparently uses the containing county's CHAS +
    // economic indicators. Mirror this in state and surface it as a
    // visible "County proxy" provenance note further below.
    const isPlaceProxy = String(geoid).length !== 5;
    if (state) state._scorecard_source = isPlaceProxy ? 'county' : 'county_direct';

    // One source for both the subject and the peer pool. Resolving them
    // separately is how the first pass at this fix left the pool empty: the
    // subject read state.placeChas while the pool still read combinedDatasets,
    // so every percentile came back null and the panel said "Not scored".
    const placeChas = (state && state.placeChas)
      || (state && state.combinedDatasets && state.combinedDatasets.placeChas)
      || null;
    const NS = _needScorecard();
    if (!NS) {
      _scorecardUnavailable(container, 'Not scored', 'The scorecard module (js/hna/need-scorecard.js) did not load');
      return;
    }
    const dist = NS.distributions(chasData, econData, placeChas);
    const countyName = countyRec.name || '';
    // ── Subject resolution: the place itself, not its county ─────────
    //
    // This used to read every component off countyRec, so a place's "Need
    // severity" WAS its county's, in full. Fruita showed Mesa County's 54 /
    // "Elevated" -- Mesa ranks 32nd of 64 counties, the exact middle -- while
    // Fruita itself ranks 73 of 546 statewide with 84% of its low-wage jobs
    // unhoused. Every place in Mesa County showed the same 54, because the
    // panel was not looking at them.
    const placeKey = isPlaceProxy ? String(geoid).padStart(7, '0') : null;
    const placeRec = (placeChas && placeChas.places && placeKey)
      ? placeChas.places[placeKey] : null;
    const econRec = (econData && econData.counties)
      ? (econData.counties[countyName]
         || econData.counties[countyName.replace(/\s+County$/i, '')]
         || econData.counties[countyName + ' County'])
      : null;

    // One call. Which geography the score describes, which pool it is ranked
    // in, and how the components combine all live in HNANeedScorecard.score() (js/hna/need-scorecard.js), so a
    // guard can exercise the same decisions this renderer makes instead of
    // reimplementing them.
    const scored = NS.score(placeRec, countyRec, econRec, dist, isPlaceProxy);
    const { usePlace, parts, placeParts, affordPressure, pctA, pctB, pctC, pctD, nMissing } = scored;

    const blendedBurden = parts ? parts.blendedBurden : null;
    const deepNeed      = parts ? parts.deepNeed      : null;
    const worstCase     = parts ? parts.worstCase     : null;
    const scoreLevel    = usePlace ? 'place' : 'county';
    if (state) state._scorecard_source = usePlace ? 'place' : (isPlaceProxy ? 'county' : 'county_direct');

    // Named, not implied. The panel used to claim "vs. all 64 CO counties"
    // for every subject, which was true of the pool and wrong about what was
    // being ranked in it.
    const peerLabel = usePlace
      ? (dist.place.blendedBurden.length + ' CO places')
      : (dist.county.blendedBurden.length + ' CO counties');
    const countyPeerLabel = dist.county.affordPressure.length + ' CO counties';
    const present = { length: scored.present };

    // Below three components the mean is too thin to band. Say so instead of
    // publishing a number backed by one or two inputs.
    if (scored.composite == null) {
      _scorecardUnavailable(container, 'Not scored',
        `only ${scored.present} of 4 need components available`);
      return;
    }
    const composite = scored.composite;

    // Composite severity bands (peer-normalised, percentile-style)
    let compSev, compLabel;
    if (composite >= 70)      { compSev = 'var(--bad,#dc2626)';  compLabel = 'Highest need'; }
    else if (composite >= 50) { compSev = 'var(--warn,#d97706)'; compLabel = 'Elevated';     }
    else if (composite >= 30) { compSev = 'var(--accent,#1d4ed8)'; compLabel = 'Moderate';   }
    else                       { compSev = 'var(--good,#16a34a)'; compLabel = 'Lower';       }
    updateDecisionStrip({
      need: {
        value: composite + '/100',
        read: compLabel,
        href: '#hnaScorecardPanel',
        tone: _decisionTone(compLabel),
      },
    });

    // Everything below writes the detailed panel. On a view that doesn't
    // carry #hnaScorecardPanel there is nowhere to write it — the decision
    // strip already has its real value from the updateDecisionStrip() call
    // above, cross-linked to whichever view does carry the full section.
    if (!container) return;

    // Format helpers
    const pctStr = (v, digits) => v != null && Number.isFinite(v) ? (v * 100).toFixed(digits != null ? digits : 1) + '%' : '—';
    const numStr = (v, digits) => v != null && Number.isFinite(v) ? Number(v).toFixed(digits != null ? digits : 1) : '—';

    container.style.display = 'block';
    // F254 (Codex Finding 14) — county-proxy provenance badge. Visible
    // whenever a place/CDP is selected since the scorecard pulls CHAS
    // and economic indicators at the county level for that geography.
    // Says which geography the numbers describe. It used to announce a
    // county proxy for every place, which was accurate then and would be a
    // falsehood now that components A, B and D are the place's own.
    const proxyBadgeHtml = (() => {
      const note = (html) => '<div role="note" style="margin:0 0 .55rem;padding:.45rem .6rem;border:1px solid var(--border);border-radius:6px;background:var(--bg2);font-size:1rem;line-height:1.5;color:var(--text)">' + html + '</div>';
      if (usePlace) {
        return note('<strong>Place-level:</strong> cost burden, deep-need share and severe rent burden are ' +
          escHtml(countyRec && placeRec && placeRec.name ? placeRec.name : 'this place') +
          '\u2019s own CHAS. Affordability pressure is ' + escHtml(countyName || 'the containing county') +
          ' county-level \u2014 that indicator is not published at place geography.');
      }
      if (isPlaceProxy) {
        const why = placeParts
          ? 'it has fewer than ' + NS.MIN_RENTER_HH + ' renter households, too few for its own shares to be stable'
          : (placeChas
              ? 'place-level CHAS does not cover it'
              : 'place-level CHAS has not loaded yet');
        return note('<strong>County proxy:</strong> this scorecard uses ' + escHtml(countyName || 'the containing county') +
          ' county-level CHAS and economic indicators because ' + why + '.');
      }
      return '';
    })();
    container.innerHTML =
      '<h2 style="font-size:1.05rem;margin:0 0 .35rem">Housing Needs Scorecard <span style="font-weight:400;color:var(--muted);font-size:1rem">— v2 methodology</span></h2>' +
      proxyBadgeHtml +
      '<p style="font-size:1rem;color:var(--muted);margin:0 0 .75rem">' +
        'Each county is scored against the rest of Colorado on four signals. Composite is 0–100 = ' +
        '<strong>where this county sits in CO\'s distribution</strong> (100 = top of every measure). ' +
        'Includes both renter and owner cost burden, and surfaces resort-area pressure honestly via percentile rank.' +
      '</p>' +

      // Composite headline
      '<div style="display:flex;align-items:center;gap:14px;padding:10px 14px;margin-bottom:10px;border:1px solid var(--border);border-radius:10px;background:color-mix(in oklab,var(--card) 92%,var(--bg2) 8%);">' +
        '<div style="flex:0 0 auto"><div style="font-size:1rem;color:var(--muted);font-weight:600">Overall need</div>' +
          '<div style="font-size:1.9rem;font-weight:900;color:' + compSev + ';font-variant-numeric:tabular-nums;line-height:1">' + composite + '<span style="font-size:1rem;font-weight:700;color:var(--muted)">/100</span></div></div>' +
        '<div style="flex:1 1 auto"><div style="font-size:1rem;font-weight:700;color:' + compSev + '">' + compLabel + '</div>' +
          '<div style="font-size:1rem;color:var(--muted);margin-top:2px">' +
            'Mean percentile across ' + present.length + ' of 4 components, vs ' + peerLabel +
            (nMissing > 0 ? ' · ' + nMissing + ' of 4 components unavailable for this geography' : '') +
          '</div></div>' +
      '</div>' +

      // 4 component cards
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(180px, 100%),1fr));gap:.6rem;">' +
        _scorecardCard(
          'A · Cost burden (blended)',
          pctStr(blendedBurden),
          pctA, peerLabel,
          (parts && parts.cb30Renter != null ? 'Renter ' + pctStr(parts.cb30Renter) : '—') +
          ' · ' +
          (parts && parts.cb30Owner != null ? 'Owner ' + pctStr(parts.cb30Owner) : '—') +
          ' (weighted by HH counts)'
        ) +
        _scorecardCard(
          'B · Deep-need share',
          pctStr(deepNeed),
          pctB, peerLabel,
          'Renters at or below 30% AMI as a share of all renters at or below 100% AMI'
        ) +
        _scorecardCard(
          'C · Affordability pressure',
          numStr(affordPressure) + 'x',
          pctC, countyPeerLabel,
          'Median home price ÷ median household income · resort-aware'
        ) +
        _scorecardCard(
          'D · Severely rent-burdened',
          pctStr(worstCase),
          pctD, peerLabel,
          'Renters paying more than half their income for housing — one part of HUD\'s worst-case needs, which also count income, assistance and housing condition'
        ) +
      '</div>' +

      // F207c — CHAS reliability strip. Async-populated by the
      // RentBurdenReliability module: shows a confidence badge plus the
      // primary divergence vs same-vintage ACS 5-yr (definitional) and
      // newer ACS 1-yr (freshness). Stays hidden until the lookup
      // resolves so we don't flash an unhelpful "insufficient" badge.
      '<div data-hna-reliability-strip="' + escHtml(geoid || countyFips) +
      '" style="display:none;margin-top:.55rem;padding:.5rem .75rem;border:1px solid var(--border);border-radius:8px;background:var(--bg2);font-size:1rem;line-height:1.45"></div>' +

      // F184 — Methodology disclosure default-collapsed per site-wide policy.
      '<details style="margin-top:12px;border:1px solid var(--border);border-radius:8px;padding:0">' +
        '<summary style="cursor:pointer;font-weight:700;padding:.55rem .75rem;font-size:1rem">How is this calculated?</summary>' +
        '<div style="padding:.5rem .85rem .75rem;font-size:1rem;line-height:1.55;color:var(--text)">' +
          '<p style="margin:.25rem 0"><strong>Four components, each scored 0–25 by percentile rank within Colorado.</strong> Higher percentile = closer to CO\'s most-need-acute counties. Composite = sum of the four scores (0–100).</p>' +
          '<ul style="margin:.4rem 0 .5rem;padding-left:18px">' +
            '<li><strong>A · Cost burden (blended).</strong> <code>(renter_cb30 × renter_HH + owner_cb30 × owner_HH) ÷ total_HH</code>. Single % reflecting ALL households\' cost burden, weighted by tenure mix. <em>Why blend?</em> Pure renter burden misses owner-heavy markets; this version doesn\'t. Source: <a href="https://www.huduser.gov/portal/datasets/cp.html" target="_blank" rel="noopener" class="hna-source-link">HUD CHAS 2019-2023</a> Table 7.</li>' +
            '<li><strong>B · Deep-need share.</strong> renters at or below 30% AMI ÷ renters at or below 100% AMI. Drops the 100+ tier (high-income cohort) from the denominator so the signal isn\'t diluted by wealthy renters. Source: <a href="https://www.huduser.gov/portal/datasets/cp.html" target="_blank" rel="noopener" class="hna-source-link">HUD CHAS</a> Table 9.</li>' +
            '<li><strong>C · Affordability pressure.</strong> <code>median_home_price ÷ median_household_income</code>. Resort and high-cost markets (Pitkin 11.1x, Summit 8.6x) score high — appropriately — because they ARE expensive relative to local incomes. This is the lever percentile-normalisation pulls so resort distress surfaces without dwarfing urban distress. Source: <a href="https://data.census.gov/" target="_blank" rel="noopener" class="hna-source-link">ACS B19013 + B25077</a>.</li>' +
            '<li><strong>D · Severely rent-burdened.</strong> Share of renters paying &gt;50% of income on housing. This is one part of <a href="https://www.huduser.gov/portal/publications/Worst-Case-Housing-Needs-2025-Report-to-Congress.html" target="_blank" rel="noopener" class="hna-source-link">HUD\'s Worst Case Housing Needs</a>, which also limits the count to very low-income renters without assistance and counts severely inadequate housing; this score uses the burden part only. Source: HUD CHAS Table 7 (renter_cb50 share).</li>' +
          '</ul>' +
          '<p style="margin:.4rem 0 .25rem"><strong>Severity bands:</strong> Highest need 70 or more · Elevated 50 to 69 · Moderate 30 to 49 · Lower under 30. Each card is banded on the same scale, using its own percentile.</p>' +
          '<p style="margin:.25rem 0;color:var(--muted);font-size:1rem"><strong>What this is NOT:</strong> a state-of-the-art econometric model. It\'s a transparent screening composite designed for early-stage LIHTC/HNA work. The four components are documented above; cross-check with primary HUD CHAS and Census ACS data before citing in formal needs assessments.</p>' +
        '</div>' +
      '</details>';

    // F207c — populate the CHAS reliability strip asynchronously. Honours
    // the spec QA-FIX rules: definitional vs freshness are reported as
    // separate signals; ACS 5-year is never labeled "newer than CHAS".
    // The strip stays hidden when the lookup returns 'chas_only' so we
    // don't flash an unhelpful slate badge before the precompute pipeline
    // (F207b) has shipped data.
    _populateHnaReliability(geoid || countyFips, container);
  }

  function _populateHnaReliability(geoid, container) {
    if (!window.RentBurdenReliability || !geoid || !container) return;
    var strip = container.querySelector('[data-hna-reliability-strip="' + geoid + '"]');
    if (!strip) return;
    var geoType = String(geoid).length === 5 ? 'county' : 'place';
    window.RentBurdenReliability.computeReliability({
      geoid: geoid,
      geoType: geoType,
      metric: 'renter_cb30',
    }).then(function (rel) {
      if (!rel || !strip.isConnected) return;
      // Hide the strip when we have nothing useful to say — i.e. the
      // crosscheck data file hasn't shipped yet (F207b precompute pending).
      // This avoids flashing "CHAS baseline only" badges before they
      // become informative.
      if (rel.data_source === 'chas_only') {
        strip.style.display = 'none';
        return;
      }
      var badge = window.RentBurdenReliability.confidenceBadge(rel, { compact: false });
      var notes = (rel.notes || []).slice(0, 2).join(' ');
      strip.style.display = 'flex';
      strip.style.alignItems = 'flex-start';
      strip.style.gap = '.6rem';
      strip.style.flexWrap = 'wrap';
      strip.innerHTML =
        '<div style="flex:0 0 auto">' + badge + '</div>' +
        '<div style="flex:1 1 240px;color:var(--text)">' +
          '<strong style="font-size:1rem">CHAS reliability check:</strong> ' +
          escHtml(notes || 'CHAS 2019–2023 baseline, cross-checked against ACS B25070.') +
        '</div>';
    }).catch(function () {
      strip.style.display = 'none';
    });
  }

  // ---------------------------------------------------------------------------
  // renderChasAffordabilityGap — retained from prior implementation
  // Renders a stacked bar chart of renter cost burden by AMI tier
  // from HUD CHAS data for the selected county.
  //
  // HUD CHAS is published at county granularity. When the user selected a
  // place or CDP, this chart shows their CONTAINING county's CHAS data —
  // not place-level. The optional `selectedGeo` argument lets callers
  // pass the user's actual selection so the renderer can surface a
  // prominent "scaled from county" disclosure inline above the chart.
  // Without this disclosure, a place/CDP user sees county data labeled
  // with the county name and may not realize the proxy is happening.
  //
  // @param {string} countyFips5 - 5-digit county FIPS to look up
  // @param {object|null} chasData - pre-loaded chas_affordability_gap.json
  // @param {{type:string, geoid:string, name:string}} [selectedGeo] -
  //   User's selected geography. If type is 'place' or 'cdp' and the
  //   geoid differs from countyFips5, an inline proxy disclosure renders.
  // ---------------------------------------------------------------------------

  // F28-2: lazily-loaded context for the income-band "resort distortion" note.
  //   _amiCtx.place[geoid]  → { ami_4person, place_name }  (county AMI applied)
  //   _amiCtx.median[geoid] → place median household income
  // Both files are small + cached after first load; the note enriches
  // asynchronously and is a no-op if either fetch fails.
  let _amiCtxCache = null;
  function _loadAmiCtx() {
    if (_amiCtxCache) return _amiCtxCache;
    const _fetcher = (typeof window.safeFetchJSON === 'function')
      ? window.safeFetchJSON
      : (u) => fetch(u).then((r) => (r.ok ? r.json() : null));
    _amiCtxCache = Promise.all([
      _fetcher('data/co_ami_gap_by_place.json').catch(() => null),
      _fetcher('data/hna/ranking-index.json').catch(() => null),
    ]).then(([gap, rank]) => {
      const place = (gap && gap.places) || {};
      const median = {};
      if (rank) {
        const rows = Array.isArray(rank.rankings) ? rank.rankings : Object.values(rank.rankings || {});
        rows.forEach((r) => {
          const m = r && r.metrics && r.metrics.median_hh_income;
          if (r && r.geoid && m) median[r.geoid] = m;
        });
      }
      return { place, median };
    });
    return _amiCtxCache;
  }

  function _appendAmiContextNote(noteEl, geoid, placeLabel) {
    _loadAmiCtx().then((ctx) => {
      if (!ctx || !noteEl || !noteEl.isConnected) return;
      const rec = ctx.place[geoid];
      const ami = rec && rec.ami_4person;
      const median = ctx.median[geoid];
      if (!ami) return;
      // Guard against duplicate appends: renderChasAffordabilityGap can fire
      // twice (extended-analysis pre-pass + CHAS-loaded pass), and both kick
      // off this async enrichment. Remove any prior instance first.
      const prior = noteEl.querySelector('.f28-ami-ctx');
      if (prior) prior.remove();
      const line = document.createElement('div');
      line.className = 'f28-ami-ctx';
      line.style.cssText = 'margin-top:.35rem;font-size:1rem;color:var(--muted);';
      let txt = 'Income-band gaps are measured against the county’s HUD 4-person AMI of $' +
        Math.round(ami).toLocaleString() + ' (HUD publishes AMI only at county level). ';
      // Resort-distortion flag: when local median is well below the county AMI
      // ceiling, the band counts overstate local-wage need even though they're
      // LIHTC-correct (a deal here uses the county AMI).
      if (median) {
        txt += placeLabel + '’s median household income is $' + Math.round(median).toLocaleString() + '. ';
        if (median < 0.9 * ami) {
          txt += 'Because local median sits well below the county AMI (typical in resort-adjacent ' +
                 'counties), the gap reflects the regional AMI ceiling and reads needier than local ' +
                 'wages alone would imply — correct for LIHTC eligibility, but worth this context.';
        }
      }
      line.textContent = txt;
      noteEl.appendChild(line);
    }).catch(() => { /* non-fatal */ });
  }

  function renderChasAffordabilityGap(countyFips5, chasData, selectedGeo) {
    const canvas = document.getElementById('chartChasGap');
    const statusEl = document.getElementById('chasGapStatus');
    if (!canvas) return;

    // ── TIGER place-level CHAS path (PR-C3) ────────────────────────────
    // When the user selected a place/cdp AND the TIGER spatial-join data
    // is loaded for that geoid, prefer the place-level CHAS over the
    // county fallback. The TIGER computation aggregates underlying tracts
    // weighted by area, so cross-county jurisdictions (Aurora, Erie,
    // Longmont) get accurate place-level rates instead of inheriting
    // their primary county's average.
    const _tigerPlaceTiers = () => {
      if (!selectedGeo || (selectedGeo.type !== 'place' && selectedGeo.type !== 'cdp')) return null;
      if (!window.PlaceChas || typeof window.PlaceChas.lookup !== 'function') return null;
      const place = window.PlaceChas.lookup(selectedGeo.geoid);
      if (!place || !place.renter_hh_by_ami) return null;
      const tierOrder = ['lte30', '31to50', '51to80', '81to100', '100plus'];
      const tierLabels = {
        lte30:    '30% AMI or less',
        '31to50': '31–50% AMI',
        '51to80': '51–80% AMI',
        '81to100':'81–100% AMI',
        '100plus':'>100% AMI',
      };
      return tierOrder.map((key) => {
        const td = place.renter_hh_by_ami[key] || {};
        // burden_30_50 = moderate cost burden (cb30 - cb50)
        // burden_50plus = severe cost burden (cb50)
        const cb30 = td.cost_burdened_30pct || 0;
        const cb50 = td.cost_burdened_50pct || 0;
        return {
          ami_tier: tierLabels[key],
          tier: key,
          burden_30_50: Math.max(0, cb30 - cb50),
          burden_50plus: cb50,
        };
      });
    };

    // Render or clear the proxy-disclosure note above the chart.
    // PR-C3: when the chart is being driven by TIGER place-CHAS, render
    // a green "TIGER 2024 place-level" attribution instead of the
    // amber "scaled from county" warning.
    const _renderProxyNote = (countyName, isTigerPlace) => {
      let noteEl = document.getElementById('chartChasGapProxyNote');
      if (isTigerPlace) {
        if (!noteEl) {
          noteEl = document.createElement('div');
          noteEl.id = 'chartChasGapProxyNote';
          noteEl.setAttribute('role', 'note');
          const wrap = canvas.closest('.chart-card') || canvas.parentElement;
          if (wrap) wrap.insertBefore(noteEl, wrap.firstChild.nextSibling);
        }
        noteEl.style.cssText =
          'margin:0 0 .5rem;padding:.5rem .75rem;border-left:3px solid var(--good,#16a34a);' +
          'border-radius:0 4px 4px 0;background:rgba(34,197,94,.08);font-size:1rem;' +
          'line-height:1.45;color:var(--text);';
        const placeLabel = (selectedGeo && selectedGeo.name) || 'this place';
        noteEl.textContent = '';
        const intro = document.createElement('strong');
        intro.style.color = 'var(--good,#16a34a)';
        intro.textContent = '✓ Place-level CHAS (TIGER 2024).';
        noteEl.appendChild(intro);
        const disclosure = placeChasDisclosure(selectedGeo.geoid);
        noteEl.appendChild(document.createTextNode(' ' + (disclosure
          ? disclosure.text
          : 'Place-level CHAS methodology or vintage is not available.')));
        // F28-3: small-sample (wide ACS margin-of-error) flag for tiny places.
        try {
          const _pc = (window.PlaceChas && window.PlaceChas.lookup) ? window.PlaceChas.lookup(selectedGeo.geoid) : null;
          const _hh = _pc && _pc.summary ? (_pc.summary.total_renter_hh + _pc.summary.total_owner_hh) : null;
          if (_hh != null && _hh < 1000) {
            const moe = document.createElement('div');
            moe.style.cssText = 'margin-top:.35rem;font-size:1rem;color:var(--muted);';
            moe.textContent = '⚠ Small sample (~' + Math.round(_hh).toLocaleString() +
              ' households): 5-year ACS estimates for places this size carry wide margins of error — read tiers as directional, not precise.';
            noteEl.appendChild(moe);
          }
        } catch (_) { /* non-fatal */ }
        // F28-2: place-median-vs-county-AMI context (resort-distortion flag).
        try { _appendAmiContextNote(noteEl, selectedGeo.geoid, placeLabel); } catch (_) { /* non-fatal */ }
        return;
      }
      const isProxy = selectedGeo &&
        (selectedGeo.type === 'place' || selectedGeo.type === 'cdp') &&
        selectedGeo.geoid && selectedGeo.geoid !== countyFips5 &&
        countyFips5;
      if (!isProxy) {
        if (noteEl) noteEl.remove();
        return;
      }
      if (!noteEl) {
        noteEl = document.createElement('div');
        noteEl.id = 'chartChasGapProxyNote';
        noteEl.setAttribute('role', 'note');
        noteEl.style.cssText =
          'margin:0 0 .5rem;padding:.5rem .75rem;border-left:3px solid var(--warn,#d97706);' +
          'border-radius:0 4px 4px 0;background:var(--warn-dim,#fef3c7);font-size:1rem;' +
          'line-height:1.45;color:var(--text);';
        const wrap = canvas.closest('.chart-card') || canvas.parentElement;
        if (wrap) wrap.insertBefore(noteEl, wrap.firstChild.nextSibling);
      }
      const placeLabel = selectedGeo.name || 'this place';
      const intro = document.createElement('strong');
      intro.style.color = 'var(--warn,#d97706)';
      intro.textContent = '\u26a0 Scaled from county data.';
      const body = document.createTextNode(
        'HUD CHAS publishes cost-burden tables at county granularity only. You selected '
      );
      const placeStrong = document.createElement('strong');
      placeStrong.textContent = placeLabel;
      const middleText = document.createTextNode('; the chart below shows ');
      const countyStrong = document.createElement('strong');
      countyStrong.textContent = countyName;
      const endText = document.createTextNode(
        '\u2019s tier breakdown \u2014 your selected place\u2019s actual mix may differ. ' +
        'Use this for directional context, not as a place-level estimate.'
      );
      noteEl.textContent = '';
      noteEl.appendChild(intro);
      noteEl.appendChild(document.createTextNode(' '));
      noteEl.appendChild(body);
      noteEl.appendChild(placeStrong);
      noteEl.appendChild(middleText);
      noteEl.appendChild(countyStrong);
      noteEl.appendChild(endText);
    };

    // PR-C3: try TIGER place-level CHAS first
    const tigerTiers = _tigerPlaceTiers();
    if (tigerTiers && tigerTiers.length) {
      _renderProxyNote(null, /* isTigerPlace */ true);
      // tract_count is the real confidence signal for an apportioned place —
      // 270 of 482 Colorado places resolve to a single tract. The sibling
      // low_confidence / coverage_share fields are constant across the whole
      // committed dataset, so they cannot distinguish anything.
      const _tigerRec = window.PlaceChas && typeof window.PlaceChas.lookup === 'function'
        ? window.PlaceChas.lookup(selectedGeo.geoid) : null;
      _setProvenanceBadge('tiger', {
        tractCount: _tigerRec && (_tigerRec.tract_count != null ? _tigerRec.tract_count : _tigerRec.tractCount),
      });
      _renderTiers(tigerTiers, /* sourceLabel */ (selectedGeo && selectedGeo.name) || 'place', /* tigerSource */ true);
      return;
    }

    if (!chasData) {
      if (statusEl) statusEl.textContent = 'CHAS affordability data not available.';
      _renderProxyNote('');
      _setProvenanceBadge('none');
      return;
    }

    const _chasIndex = (chasData && chasData.counties) || chasData;
    const county = _chasIndex[countyFips5] || _chasIndex['statewide'] || null;
    if (!county) {
      if (statusEl) statusEl.textContent = `No CHAS data for FIPS ${countyFips5}.`;
      _setProvenanceBadge('none');
      return;
    }

    _renderProxyNote(county.name || countyFips5);
    // Distinguish "user picked a county directly" (clean) from "user picked
    // a place/cdp but TIGER didn't have it, so we're showing county fallback"
    // (less clean — flag with amber badge).
    const isPlaceProxy = selectedGeo &&
      (selectedGeo.type === 'place' || selectedGeo.type === 'cdp') &&
      selectedGeo.geoid && selectedGeo.geoid !== countyFips5 && countyFips5;
    _setProvenanceBadge(isPlaceProxy ? 'county-approx' : 'county', { countyName: county.name || countyFips5 });
    // Adapter: 2026 CHAS data ships renter_hh_by_ami keyed by AMI bucket;
    // legacy `tiers` array is no longer emitted. Derive it on the fly so
    // the existing chart code keeps working.
    let tiers = county.tiers;
    if ((!tiers || !tiers.length) && county.renter_hh_by_ami) {
      const TIER_ORDER = ['lte30','31to50','51to80','81to100','100plus'];
      const TIER_LABEL = {
        lte30:    '30% AMI or less',
        '31to50': '31–50% AMI',
        '51to80': '51–80% AMI',
        '81to100':'81–100% AMI',
        '100plus':'>100% AMI',
      };
      tiers = TIER_ORDER
        .map(k => {
          const row = county.renter_hh_by_ami[k];
          if (!row) return null;
          const p30 = (row.pct_cost_burdened_30 || 0) * 100;
          const p50 = (row.pct_cost_burdened_50 || 0) * 100;
          return {
            ami_tier:     TIER_LABEL[k] || k,
            burden_30_50: Math.max(0, p30 - p50),
            burden_50plus: p50,
          };
        })
        .filter(Boolean);
    }
    _renderTiers(tiers || [], county.name || countyFips5, /* tigerSource */ false, 'pct');
  }

  /**
   * Set the geography-provenance chip next to the CHAS chart title.
   *
   * Delegates to GeographyProvenance so the wording, the tooltip and the
   * single-tract caveat stay identical everywhere a chip appears, and so the
   * colours come from the theme's semantic tokens. The previous version wrote
   * literal hex (#2563eb / #d97706 / #16a34a) into inline styles; measured
   * against the card those scored as low as 2.86:1, well under the 4.5:1 that
   * contrast-audit enforces. They passed CI only because the badge is hidden
   * in the states the scanner visits.
   *
   * Legacy state names are kept so existing call sites read unchanged:
   *   'tiger'         → apportioned (place CHAS built from N tracts)
   *   'county'        → county (the user selected that county)
   *   'county-approx' → county-proxy (place selected, county figure shown)
   *   'none'          → hidden
   *
   * @param {string} state
   * @param {{tractCount?:number, countyName?:string}} [opts]
   */
  function _setProvenanceBadge(state, opts) {
    const badge = document.getElementById('chasProvenanceBadge');
    if (!badge) return;
    if (state === 'none' || !state) {
      badge.hidden = true;
      badge.textContent = '';
      return;
    }
    const GP = window.GeographyProvenance;
    const LEVELS = { 'tiger': 'apportioned', 'county': 'county', 'county-approx': 'county-proxy' };
    const level = LEVELS[state];
    if (!level || !GP) { badge.hidden = true; return; }

    opts = opts || {};
    const d = GP.describe({
      level: level,
      tractCount: opts.tractCount,
      countyName: opts.countyName,
      metric: 'Cost burden by AMI tier (HUD CHAS)',
    });

    // Clear the inline styling the previous implementation set, so the
    // stylesheet's tokenised rules actually apply on a re-render.
    badge.removeAttribute('style');
    badge.className = 'geo-chip';
    badge.setAttribute('data-geo-level', d.level);
    badge.setAttribute('data-tone', d.tone);
    badge.textContent = d.label;
    badge.title = d.title;
    badge.hidden = false;
  }

  // Shared chart-rendering helper used by both the TIGER place-CHAS path
  // (PR-C3) and the legacy county fallback. Pulled out of the original
  // function so the TIGER path can call it without duplicating the chart
  // setup. `sourceLabel` is shown in the status footer.
  // units: 'households' (place and combined records, counts) or 'pct' (the county record, the share of renters in
  // each income tier). Kept on the canvas so the downloads can say which (Codex on HA #3146).
  function _renderTiers(tiers, sourceLabel, tigerSource, units) {
    const canvas = document.getElementById('chartChasGap');
    const statusEl = document.getElementById('chasGapStatus');
    if (!canvas) return;
    canvas.setAttribute('data-units', units === 'pct' ? 'pct' : 'households');
    if (!tiers || !tiers.length) {
      if (statusEl) statusEl.textContent = 'CHAS tier data unavailable.';
      return;
    }
    const t = chartTheme();
    const safeNum = U().safeNum;
    const labels  = tiers.map(r => r.ami_tier || r.tier || r.label || '');
    const burden30_50   = tiers.map(r => safeNum(r.burden_30_50)  || 0);
    const burden_50plus = tiers.map(r => safeNum(r.burden_50plus) || 0);
    makeChart(canvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels,
        datasets: [
          { label: 'Cost-burdened 30–50%', data: burden30_50,    backgroundColor: t.c3, stack: 'burden' },
          { label: 'Severely burdened 50%+', data: burden_50plus, backgroundColor: t.c5, stack: 'burden' },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: t.text } } },
        scales: {
          x: { stacked: true, ticks: { color: t.muted }, grid: { color: t.border } },
          y: { stacked: true, ticks: { color: t.muted }, grid: { color: t.border } },
        },
      },
    });
    if (statusEl) {
      statusEl.textContent = tigerSource
        ? `Source: HUD CHAS 2019-2023 + TIGER 2024 spatial join — ${sourceLabel} (place-level).`
        : `Source: HUD CHAS 2019–2023 — ${sourceLabel}.`;
    }
  }

  // ---------------------------------------------------------------------------
  // Export
  // ---------------------------------------------------------------------------

  /**
   * F188 — Renter need by bedroom count.
   *
   * Reads ACS B25009 renter HH counts by household size, translates each
   * size class to a needed bedroom count using the HUD "max 2 people per
   * bedroom" standard, and renders a horizontal bar chart of
   * needed-bedroom-count → renter HH count.
   *
   * Translation rule (HUD min-bedroom guidance, max 2 ppl/BR):
   *   1-person HH → 50% studio, 50% 1BR  (singles split between the two)
   *   2-person HH → 1BR
   *   3-person HH → 2BR
   *   4-person HH → 2BR
   *   5-person HH → 3BR
   *   6-person HH → 3BR
   *   7+-person HH → 4BR+
   *
   * Also writes the resulting shares to S().state.bedroomNeed so the
   * Market Analysis concept recommender can blend them with its
   * concept-type defaults instead of using the defaults alone (F188-b).
   *
   * @param {object|null} b25009 - { renterTotal, renterBySize: {1..7+} } or null
   */
  // _placeholderInBox replaces the canvas for a geography with no data; put it
  // back so the next geography's loading state and chart have somewhere to go.
  function _ensureBedroomNeedCanvas() {
    const existing = document.getElementById('chartBedroomNeed');
    if (existing) return existing;
    const box = document.querySelector('#bedroom-need-section .chart-box');
    if (!box) return null;
    box.innerHTML = '<canvas id="chartBedroomNeed" role="img" aria-label="Renter households by needed bedroom count"></canvas>';
    return document.getElementById('chartBedroomNeed');
  }

  function renderBedroomNeed(b25009) {
    const canvas = _ensureBedroomNeedCanvas();
    const noteEl = document.getElementById('bedroomNeedNote');
    if (!canvas) return;
    if (!b25009 || !b25009.renterBySize) {
      const reason = b25009 && b25009.unavailableReason;
      _placeholderInBox(canvas, reason === 'no_renter_households_reported'
        ? 'The ACS 2020–2024 estimate reports no renter households for this geography.'
        : 'Renter household-size figures are not available for this geography.');
      if (noteEl) noteEl.textContent = '';
      return;
    }
    const t = chartTheme();
    const fmtNum = U().fmtNum;
    const s = b25009.renterBySize;
    // Translate HH-size buckets → bedroom-need buckets.
    const bins = {
      // floor/remainder so the bins add back to the published renter total
      studio:  Math.floor((s[1] || 0) / 2),
      '1BR':   (s[1] || 0) - Math.floor((s[1] || 0) / 2) + (s[2] || 0),
      '2BR':   (s[3] || 0) + (s[4] || 0),
      '3BR':   (s[5] || 0) + (s[6] || 0),
      '4BR+':  (s['7+'] || 0)
    };
    const total = Object.values(bins).reduce((a, b) => a + b, 0);
    const shares = total > 0
      ? Object.fromEntries(Object.entries(bins).map(([k, v]) => [k, v / total]))
      : null;
    // Persist shares for cross-page consumers (F188-b reads from here)
    try {
      const st = (window.HNAState && window.HNAState.state) || null;
      if (st) st.bedroomNeed = { bins, shares, source: 'ACS B25009 5-year', updated: new Date().toISOString() };
    } catch (_) {}
    const labels = ['Studio', '1BR', '2BR', '3BR', '4BR+'];
    const values = ['studio', '1BR', '2BR', '3BR', '4BR+'].map(k => bins[k]);
    if (values.every(v => v === 0)) {
      _placeholderInBox(canvas, 'No renter households reported for this geography.');
      if (noteEl) noteEl.textContent = '';
      return;
    }
    makeChart(canvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels,
        datasets: [{
          label: 'Renter households',
          data: values,
          backgroundColor: t.c1,
          borderWidth: 0
        }]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: function (c) {
                const pct = total > 0 ? (c.parsed.x / total * 100).toFixed(1) : '0';
                return fmtNum(c.parsed.x) + ' HH (' + pct + '%)';
              }
            }
          }
        },
        scales: {
          x: { ticks: { color: t.muted, callback: v => fmtNum(v) }, grid: { color: t.border } },
          y: { ticks: { color: t.muted }, grid: { color: t.border } }
        }
      }
    });
    if (noteEl) {
      const shareStr = shares
        ? Object.entries(shares).map(([k, v]) => k + ' ' + Math.round(v * 100) + '%').join(' · ')
        : '';
      noteEl.textContent =
        'Total renter households: ' + fmtNum(total) + '. ' +
        'Distribution: ' + shareStr + '. ' +
        'Bedroom need derived using HUD\'s "max 2 people per bedroom" occupancy standard.';
    }
  }

  function _combinedSetText(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = value == null || value === '' ? '—' : String(value);
  }

  function _combinedSetTextMap(values) {
    Object.keys(values || {}).forEach(function (id) {
      _combinedSetText(id, values[id]);
    });
  }

  function _combinedUnavailable(id, message) {
    var el = document.getElementById(id);
    if (el) el.textContent = message || 'Not available for combined areas — view members individually.';
  }

  function _combinedUnavailableHtml(id, message) {
    var el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = '<p style="margin:0;color:var(--muted);font-size:1.133rem;font-style:italic;">' +
      escHtml(message || 'Not available for combined areas — view members individually.') +
      '</p>';
  }

  function _combinedMarkChartUnavailable(canvasId, message) {
    var canvas = document.getElementById(canvasId);
    if (!canvas) return;
    var chart = S().charts && S().charts[canvasId];
    if (chart && typeof chart.destroy === 'function') {
      chart.destroy();
      delete S().charts[canvasId];
    }
    canvas.style.display = 'none';
    var box = canvas.closest('.chart-box') || canvas.parentElement;
    if (!box) return;
    var note = box.querySelector('[data-combined-unavailable]');
    if (!note) {
      note = document.createElement('p');
      note.setAttribute('data-combined-unavailable', 'true');
      note.style.cssText = 'margin:0;padding:1rem;color:var(--muted);font-size:1rem;text-align:center;';
      box.appendChild(note);
    }
    note.textContent = message || 'Not available for combined areas. View members individually.';
  }

  var COMBINED_UNAVAILABLE_CHART_IDS = [
    'chartStock',
    'chartHomeValue',
    'chartTenure',
    'chartAfford',
    'chartRentBurdenBins',
    'chartMode',
    'chartLehd',
    'chartHouseholdSize',
    'chartOccupationMix',
    'chartRaceEthnicity',
    'chartEducation',
    'chartPyramid',
    'chartSenior',
    'chartPopProj',
    'chartIncomeDistribution',
    'chartHousingAge',
    'chartBedroomMix',
    'chartOwnerCostBurden',
    'chartScenarioComparison',
    'chartProjectionDetail',
    'chartProjectedHH',
    'chartHouseholdDemand',
    'chartWage',
    'chartIndustry',
    'chartEmploymentTrend',
    'chartWageTrend',
    'chartProp123Growth',
    'chartProp123Historical',
    'chartBedroomNeed',
    'chartHousingTypeComposition',
    'chartConstructionEra',
  ];

  function _renderCombinedChasGapChart(rec) {
    var canvas = document.getElementById('chartChasGap');
    var statusEl = document.getElementById('chasGapStatus');
    if (!canvas) return;
    var noteEl = document.getElementById('chartChasGapProxyNote');
    if (noteEl) noteEl.remove();
    canvas.style.display = '';
    var tierData = rec && rec.renter_hh_by_ami;
    if (!tierData) {
      _combinedMarkChartUnavailable('chartChasGap', 'Combined CHAS tier data unavailable.');
      return;
    }
    var tierOrder = ['lte30', '31to50', '51to80', '81to100', '100plus'];
    var tierLabels = {
      lte30: '30% AMI or less',
      '31to50': '31–50% AMI',
      '51to80': '51–80% AMI',
      '81to100': '81–100% AMI',
      '100plus': '>100% AMI',
    };
    var tiers = tierOrder.map(function (key) {
      var row = tierData[key] || {};
      var cb30 = Number(row.cost_burdened_30pct || 0);
      var cb50 = Number(row.cost_burdened_50pct || 0);
      return {
        ami_tier: tierLabels[key],
        tier: key,
        burden_30_50: Math.max(0, cb30 - cb50),
        burden_50plus: cb50,
      };
    });
    _setProvenanceBadge('none');
    _renderTiers(tiers, 'combined CHAS', false);
    if (statusEl) statusEl.textContent = 'Source: combined HUD CHAS 2019-2023 member records · DERIVED.';
  }

  function clearCombinedUnavailable() {
    document.querySelectorAll('[data-combined-unavailable]').forEach(function (el) { el.remove(); });
    document.querySelectorAll('canvas[id^="chart"]').forEach(function (canvas) {
      if (canvas.style.display === 'none') canvas.style.display = '';
    });
  }

  function _combinedClearNonCanvasPanels(unavailable, result) {
    _combinedSetText('hudFmrAreaName', 'HUD FMR and income limits are county-level. Multi-county combined areas list member counties separately in methodology; view members individually for tables.');
    _combinedUnavailable('hudFmrTable', unavailable);
    _combinedUnavailable('hudIncomeLimitsTable', unavailable);
    _combinedUnavailable('hnaGapBurdenContext', 'Combined current cost pressure uses CHAS cards above; ACS profile burden context is not available for combined areas.');
    _combinedUnavailable('hnaProjectedDeficit', unavailable);
    _combinedUnavailable('chasGapStatus', 'Combined CHAS totals are derived from summed member records.');
    _combinedUnavailableHtml('housingGapSummary', unavailable);
    _combinedUnavailableHtml('specialNeedsPanel', unavailable);
    var bar = document.getElementById('hnaGapCoverageBar');
    if (bar) bar.innerHTML = '';
    // HUD's count is per place or county; a summed combined area has none.
    // Rendering with no data resets the cells to a dash as well as hiding the
    // card: the chapter summary quotes the cells by text, so a hidden card
    // with the last place's figures would be quoted as the combined area's.
    renderChasAvailableShortfall(null, null);
    var netLine = document.getElementById('hnaGapNetLine');
    if (netLine) {
      var gap = result && result.amiGapEntry || {};
      var net = gap.shortfall_households_minus_units_le_ami_pct || {};
      var value = net['100'];
      var totalNet = value == null || String(value).trim() === '' ? null : Number(value);
      netLine.innerHTML = Number.isFinite(totalNet)
        ? '<strong>Cumulative rental shortfall:</strong> ~' + escHtml(_ownFmtNum(totalNet)) +
          ' renter households, summing positive band shortfalls up to 100% AMI. ' +
          '<span style="color:var(--muted)">Combined from summed member ACS AMI-gap inputs; treat as directional.</span>'
        : '<span style="color:var(--muted)">' + escHtml(unavailable) + '</span>';
      explainGapFigure(netLine, 'rental-shortfall-summary', { displayedValue: Number.isFinite(totalNet) ? totalNet : null,
        bandShortfalls: gap.per_band_gap, unavailableReason: Number.isFinite(totalNet) ? null : unavailable,
        sourceContext: { kind: 'combined', result: result } });
    }
  }

  function renderCombinedAssessment(result) {
    if (!result || !result.valid) {
      setBanner(result && result.errors ? result.errors.join(' ') : 'Combined area unavailable — verify locally.', 'warn');
      return;
    }
    var rec = result.pseudoChasRecord || {};
    var summary = rec.summary || {};
    var members = result.memberLabels || (result.members || []).map(function (m) { return m.geoid; });
    var label = result.label || 'Combined screening area';
    _combinedSetText('geoContextPill', 'Combined screening area: ' + members.join(' + '));
    _combinedSetText('execNarrative', label + ' combines ' + members.length + ' jurisdictions. Aggregated values are screening estimates from summed CHAS and AMI-gap inputs; panels that cannot be safely aggregated are marked unavailable.');
    var exec = document.getElementById('execNarrative');
    if (exec) exec.classList.add('hna-narrative-mount');

    var renter = Number(summary.total_renter_hh || 0);
    var owner = Number(summary.total_owner_hh || 0);
    var total = renter + owner;
    var renterShare = total ? renter / total : 0;
    var renterCbShare = renter ? Number(summary.renter_cb30_count || 0) / renter : 0;
    var unavailable = 'Not available for combined areas — view members individually.';
    _combinedSetTextMap({
      statPop: 'Not available',
      statPopSrc: 'Combined areas do not have a direct ACS population profile in v1.',
      statMhi: 'Not available',
      statMhiSrc: unavailable,
      statRent: 'Not available',
      statRentSrc: unavailable,
      statIncomeNeed: 'Not available',
      statIncomeNeedNote: 'AMI limits are county-level; multi-county combos list counties separately.',
      statCommute: 'Not available',
      statCommuteSrc: unavailable,
      statBaseUnits: 'Not available',
      statBaseUnitsSrc: unavailable,
      statUnitsNeed: 'Not available',
      statNetMig: 'Not available',
    });
    var homeValueMetric = result.medianMetrics && result.medianMetrics.homeValue;
    _setHomeValueCardLabel('Median home value');
    if (homeValueMetric && homeValueMetric.available) {
      var homeRange = homeValueMetric.min && homeValueMetric.max
        ? _ownFmtMoney(homeValueMetric.min.value) + ' - ' + _ownFmtMoney(homeValueMetric.max.value)
        : 'Not available';
      var homeAvg = homeValueMetric.weightedAverage != null ? _ownFmtMoney(homeValueMetric.weightedAverage) : 'Not available';
      _combinedSetText('statHomeValue', homeRange + ' · avg ' + homeAvg);
      _combinedSetText('statHomeValueSrc', homeValueMetric.caveat || 'Combined areas do not have a true median; show member range and household-weighted average only.');
    } else {
      _combinedSetText('statHomeValue', 'Not available');
      _combinedSetText('statHomeValueSrc', 'Not available — no member home-value inputs available.');
    }
    _combinedSetText('statTenure', _ownFmtPct(renterShare) + ' renters / ' + _ownFmtPct(1 - renterShare) + ' owners');
    _combinedSetText('statTenureSrc', 'Combined CHAS households · DERIVED');
    _combinedSetText('statRentBurden', _ownFmtPct(renterCbShare));
    _combinedSetText('statRentBurdenSrc', 'Combined CHAS renter cost burden · DERIVED');
    updateDecisionStrip({
      need: {
        value: 'Combined',
        read: 'Member-level scorecards',
        href: '#hnaScorecardPanel',
        tone: 'unavailable',
      },
      affordability: {
        value: _ownFmtPct(renterCbShare),
        read: _decisionReadFromPct(renterCbShare * 100),
        href: '#statRentBurden',
      },
      production: {
        value: 'Not available',
        read: 'View members',
        href: '#statUnitsNeed',
        tone: 'unavailable',
      },
    });

    var amiGapAvailable = !!(result.availability && result.availability.amiGap && result.availability.amiGap.available);
    var amiGapMessage = 'Not available — ' + ((result.availability && result.availability.amiGap && result.availability.amiGap.reason)
      ? String(result.availability.amiGap.reason).replace(/^AMI gap unavailable:\s*/, '')
      : 'one or more members missing AMI-gap data');
    if (amiGapAvailable) {
      var amiGap = result.amiGapEntry || {};
      var households = amiGap.households_le_ami_pct || {};
      var prevHouseholds = 0;
      ['30', '40', '50', '60', '70', '80', '100'].forEach(function (band) {
        var demand = Number(households[band]);
        var tierDemand = Number.isFinite(demand) ? Math.max(0, demand - prevHouseholds) : null;
        _combinedSetText('statGap' + band, Number.isFinite(demand) ? _ownFmtNum(demand) : '—');
        _combinedSetText('statTierGap' + band, tierDemand != null ? _ownFmtNum(tierDemand) : '—');
        explainGapFigure(document.getElementById('statGap' + band), 'renter-demand-cumulative', {
          displayedValue: Number.isFinite(demand) ? demand : null, households: Number.isFinite(demand) ? demand : null,
          sourceContext: { kind: 'combined', result: result } });
        explainGapFigure(document.getElementById('statTierGap' + band), 'renter-demand-tier', {
          displayedValue: tierDemand, households: tierDemand == null ? null : demand, previousHouseholds: prevHouseholds,
          sourceContext: { kind: 'combined', result: result } });
        if (Number.isFinite(demand)) prevHouseholds = demand;
      });
      _combinedSetText('hnaGapConfidence', 'Combined · DERIVED');
    } else {
      ['30', '40', '50', '60', '70', '80', '100'].forEach(function (band) {
        _combinedSetText('statGap' + band, 'Not available');
        _combinedSetText('statTierGap' + band, 'Not available');
        explainGapFigure(document.getElementById('statGap' + band), 'renter-demand-cumulative', {
          displayedValue: null, households: null, unavailableReason: amiGapMessage,
          sourceContext: { kind: 'combined', result: result } });
        explainGapFigure(document.getElementById('statTierGap' + band), 'renter-demand-tier', {
          displayedValue: null, households: null, unavailableReason: amiGapMessage,
          sourceContext: { kind: 'combined', result: result } });
      });
      _combinedSetText('hnaGapConfidence', amiGapMessage);
    }

    _combinedClearNonCanvasPanels(unavailable, result);
    _combinedUnavailable('lehdNote', unavailable);
    _combinedUnavailable('seniorNote', unavailable);
    _combinedUnavailable('scenarioNeedSummary', unavailable);
    _combinedUnavailable('localResources', 'Local resources are listed by individual jurisdiction; view members individually.');
    _combinedUnavailable('lihtcMapStatus', 'LIHTC map remains county/statewide scoped for combined areas.');
    _renderCombinedChasGapChart(rec);
    COMBINED_UNAVAILABLE_CHART_IDS.forEach(function (id) {
      _combinedMarkChartUnavailable(id, unavailable);
    });

    if (window.HNAOwnershipNeed && typeof window.HNAOwnershipNeed.computeOwnershipNeed === 'function') {
      var ownership = window.HNAOwnershipNeed.computeOwnershipNeed({
        chasEntry: rec,
        geographyName: label,
        geoLevel: 'combined',
        amiGapEntry: Object.assign({ ami_4person: null }, result.amiGapEntry || {}),
        homeValueEntry: null,
      });
      if (result.caveats && result.caveats.length) {
        ownership.caveats = (ownership.caveats || []).concat(result.caveats.map(function (c) {
          return 'Combined-area data quality: ' + c;
        }));
        if (result.dataQuality && result.dataQuality !== 'High') ownership.dataQuality = result.dataQuality;
      }
      renderAffordableOwnershipNeed(ownership);
    }

    setBanner('Combined screening area loaded. Panels that cannot be safely aggregated are marked unavailable.', 'info');
  }

  var REGIONAL_COMPARISON_ROWS = [
    { section: 'Affordability', label: 'Cost burdened households', key: 'pct_cost_burdened', format: 'pct' },
    { section: 'Affordability', label: 'Households at 30% AMI or less', key: 'pct_ami_lte30', format: 'pct' },
    { section: 'Affordability', label: '31–50% AMI households', key: 'pct_ami_31to50', format: 'pct' },
    { section: 'Affordability', label: '51–80% AMI households', key: 'pct_ami_51to80', format: 'pct' },
    { section: 'Affordability', label: '>80% AMI households', key: 'pct_ami_gt80', format: 'pct' },
    { section: 'Ownership Need', label: 'Tenure strategy recommendation', key: 'ownership_need_recommendation', format: 'text' },
    { section: 'Ownership Need', label: 'Rental pressure tier', key: 'ownership_need_rental_pressure_tier', format: 'text' },
    { section: 'Ownership Need', label: 'Ownership pressure tier', key: 'ownership_need_ownership_pressure_tier', format: 'text' },
    { section: 'Ownership Need', label: 'Ownership fit tier', key: 'ownership_need_ownership_fit_tier', format: 'text' },
    { section: 'Ownership Need', label: 'Modeled affordability classification', key: 'ownership_need_affordability_classification', format: 'text' },
    { section: 'Ownership Need', label: 'Owner stock affordable at 80% AMI', key: 'pct_owner_stock_affordable_80ami', format: 'pct' },
    { section: 'Ownership Need', label: 'Owner stock affordable at 100% AMI', key: 'pct_owner_stock_affordable_100ami', format: 'pct' },
    { section: 'Ownership Need', label: 'Owner stock affordable at 120% AMI', key: 'pct_owner_stock_affordable_120ami', format: 'pct' },
    { section: 'Housing Stock', label: 'Renter share', key: 'pct_renters', format: 'pct' },
    { section: 'Housing Stock', label: 'Overcrowding', key: 'overcrowding_rate_pct', format: 'pct' },
    { section: 'Housing Stock', label: 'Housing built before 1970', key: 'pct_housing_built_pre1970', format: 'pct' },
    { section: 'Housing Stock', label: 'Median home value', key: 'median_home_value', format: 'money' },
    { section: 'Demographics', label: 'No high school degree, age 25+', key: 'pct_no_hs_degree_25plus', format: 'pct' },
    { section: 'Demographics', label: 'Single-parent households', key: 'pct_single_parent_households', format: 'pct' },
    { section: 'Demographics', label: 'Age 65+', key: 'pct_age_65_plus', format: 'pct' },
    { section: 'Demographics', label: 'BIPOC population share', key: 'pct_bipoc_population', format: 'pct' },
    { section: 'Demographics', label: 'BIPOC households', key: 'pct_bipoc_households', format: 'pct' },
  ];

  function _regionalFmt(value, format) {
    if (format === 'text') return value == null || value === '' ? '—' : String(value);
    var n = Number(value);
    if (!Number.isFinite(n)) return '—';
    if (format === 'money') return _ownFmtMoney(n);
    if (format === 'int') return _ownFmtNum(n);
    return _ownFmtPct(n / 100);
  }

  function renderRegionalComparison(result) {
    var members = result && result.members || [];
    if (!members.length) {
      setBanner('Regional comparison unavailable — no member digests loaded.', 'warn');
      return;
    }
    var label = result.label || 'Regional comparison';
    _combinedSetText('geoContextPill', 'Regional comparison: ' + members.map(function (m) { return m.label || (m.member && m.member.geoid); }).join(' + '));
    var caption = label + ' compares ' + members.length + ' jurisdictions side by side. Values are read from each jurisdiction metric digest; no households, rates, or medians are blended.';
    var grouped = {};
    REGIONAL_COMPARISON_ROWS.forEach(function (row) {
      if (!grouped[row.section]) grouped[row.section] = [];
      grouped[row.section].push(row);
    });
    var html = '<div class="regional-comparison-table-wrap" style="overflow-x:auto;margin-top:.65rem;">' +
      '<table class="regional-comparison-table table" style="min-width:680px;width:100%;border-collapse:collapse;font-size:1rem;">' +
      '<caption style="text-align:left;color:var(--muted);font-size:1rem;margin-bottom:.4rem;">Side-by-side view only; not an aggregate.</caption>' +
      '<thead><tr><th scope="col" style="text-align:left;">Metric</th>' +
      members.map(function (m) { return '<th scope="col" style="text-align:right;">' + escHtml(m.label || (m.member && m.member.geoid) || 'Jurisdiction') + '</th>'; }).join('') +
      '</tr></thead><tbody>';
    Object.keys(grouped).forEach(function (section) {
      html += '<tr><th scope="rowgroup" colspan="' + (members.length + 1) + '" style="text-align:left;color:var(--text);background:var(--bg2);">' + escHtml(section) + '</th></tr>';
      grouped[section].forEach(function (row) {
        html += '<tr><th scope="row" style="text-align:left;font-weight:700;">' + escHtml(row.label) + '</th>' +
          members.map(function (m) {
            var metric = m.digest && m.digest.metrics && m.digest.metrics[row.key];
            return '<td style="text-align:right;">' + escHtml(_regionalFmt(metric && metric.value, row.format)) + '</td>';
          }).join('') + '</tr>';
      });
    });
    html += '</tbody></table></div>' +
      '<p style="margin:.55rem 0 0;color:var(--muted);font-size:1.133rem;">Shared picker cap remains 6 members for now; the product question is whether regional comparison should later allow more columns.</p>';
    var exec = document.getElementById('execNarrative');
    if (exec) {
      exec.classList.add('hna-narrative-mount');
      exec.innerHTML = '<p style="margin:0;">' + escHtml(caption) + '</p>' + html;
    }
    _setHomeValueCardLabel('Median home value');
    _combinedSetTextMap({
      statPop: 'Side-by-side',
      statPopSrc: 'Regional comparison uses each member digest, not a blended ACS profile.',
      statMhi: 'See table',
      statMhiSrc: 'Digest-backed member metrics.',
      statHomeValue: 'See table',
      statHomeValueSrc: 'Member median home values are not averaged.',
      statRent: 'See table',
      statRentSrc: 'Member digest values only.',
      statTenure: 'See table',
      statTenureSrc: 'Member renter-share digest values.',
      statRentBurden: 'See table',
      statRentBurdenSrc: 'Member cost-burden digest values.',
      statIncomeNeed: 'See table',
      statIncomeNeedNote: 'AMI-tier shares come from member CHAS/digest records.',
      statCommute: 'Not available',
      statCommuteSrc: 'Regional side-by-side mode does not aggregate commute flows.',
      statBaseUnits: 'Not available',
      statBaseUnitsSrc: 'Regional side-by-side mode does not project blended units.',
      statUnitsNeed: 'Not available',
      statNetMig: 'Not available',
    });
    updateDecisionStrip({
      need: { value: 'Compare', read: 'Digest rows', href: '#execNarrative' },
      affordability: { value: 'Side-by-side', read: 'No blending', href: '#execNarrative' },
      production: { value: 'Not available', read: 'View members', href: '#statUnitsNeed', tone: 'unavailable' },
    });
    _combinedClearNonCanvasPanels('Not available for regional side-by-side comparison — view members individually.', null);
    _combinedUnavailable('lehdNote', 'Regional side-by-side mode does not aggregate commute or LEHD flows.');
    _combinedUnavailable('seniorNote', 'Age 65+ is shown in the comparison table.');
    _combinedUnavailable('scenarioNeedSummary', 'Scenario projections are not blended in regional side-by-side mode.');
    _combinedUnavailable('localResources', 'Local resources are listed by individual jurisdiction; view members individually.');
    _combinedUnavailable('lihtcMapStatus', 'LIHTC map remains county/statewide scoped for regional comparisons.');
    COMBINED_UNAVAILABLE_CHART_IDS.concat(['chartChasGap']).forEach(function (id) {
      _combinedMarkChartUnavailable(id, 'Regional side-by-side mode uses the comparison table above; view members individually for charts.');
    });
    setBanner('Regional comparison loaded. Values are side-by-side member digest metrics; no aggregation is applied.', 'info');
  }

  window.HNARenderers = {
    // Chart / UI utilities
    chartTheme,
    makeChart,
    showChartLoading,
    hideChartLoading,
    showAllChartsLoading,
    setBanner,
    clearStats,
    updateDecisionStrip,
    clearDecisionStrip,
    settleJurisdictionBanner: _settleJurisdictionBanner,
    armDecisionStrip,
    settleDecisionStrip,
    // Map
    renderBoundary,
    // Snapshot
    renderSnapshot,
    // Housing charts
    renderHousingCharts,
    renderAffordChart,
    renderRentBurdenBins,
    // F169 — Household composition + occupation + labor-force panel
    renderHouseholdCompositionPanel,
    // F170 — Race / ethnicity + educational attainment panels
    renderRaceEthnicityPanel,
    renderEducationPanel,
    renderModeShare,
    renderLehd,
    renderDolaPyramid,
    renderBedroomNeed,
    // Overlays
    renderLihtcLayer,
    updateLihtcInfoPanel,
    renderQctLayer,
    renderDdaLayer,
    // Methodology & resources
    renderMethodology,
    renderLocalResources,
    // Assumptions
    getAssumptions,
    ASSUMPTION_DEFAULTS,
    // Projections
    renderProjectionCalculationTrace,
    renderScenarioDataQuality,
    clearProjectionsForStateLevel,
    renderProjectionChart,
    _renderScenarioSection,
    _placeScaledHouseholds,
    renderScenarioComparison,
    renderHouseholdDemand,
    // Extended analysis
    renderExtendedAnalysis,
    renderHousingTypeFeasibility,
    renderIncomeDistribution,
    renderHousingAgeChart,
    renderBedroomMixChart,
    renderOwnerCostBurdenChart,
    renderHousingGapSummary,
    renderSpecialNeedsPanel,
    renderHousingTypeNeed,
    tryRenderHousingTypeNeedFromState,
    renderAffordableOwnershipNeed,
    tryRenderAffordableOwnershipNeedFromState,
    renderCombinedAssessment,
    renderRegionalComparison,
    clearCombinedUnavailable,
    // Labor market
    renderLaborMarketSection,
    renderEmploymentTrend,
    renderWageTrend,
    renderEconomicIndicators,
    renderWageAffordability,  // F198 — income needed to afford rent + buy + LIHTC, vs LEHD wage tiers
    // F199 + F200 — Decade trends (county-level)
    renderDecadeAffordTrend,
    /** Internal — exposed for tests (test/hna-decade-trend-source-copy.test.js). */
    _decadeTrendCopy: DECADE_TREND_COPY,
    _placeDecadeSourceLine,
    renderHousingTypePace,
    // County-scope disclosure (place/cdp selections)
    renderCountyScopeNote: _renderCountyScopeNote,
    // Prop 123
    renderProp123Section,
    renderProp123Relationship,
    renderProp123BaselineAndFastTrack,
    renderFastTrackCalculatorSection,
    renderHistoricalSection,
    renderComplianceTable,
    _scenarioGrowthSensitivitySeries,
    // BLS / CHAS / FMR
    renderBlsLabourMarket,
    renderGapCoverageStats,
    renderChasAvailableShortfall,
    renderChasAffordabilityGap,
    renderFmrPanel,
    renderHnaScorecardPanel,
    renderTransitZonePanel,
  };

})();
