/**
 * js/components/research-journal.js
 * A dated journal for a research brief or research article (paul, 29 Nov 2026: "follow the topic,
 * understand who is involved, what new information is available ... keep a journal of the information
 * so someone can use it to justify a strategy, direction ... or determine where to find out more").
 *
 * Reads data/research-journal.json (one record per brief or page, keyed by id) and renders, inside any
 * element carrying data-journal-id:
 *   - when the topic was last checked and when it is next due (a warning once the date is near or past);
 *   - the journal: dated entries, newest first, each with what changed, the source's own words, a link
 *     and the date it was read; a recheck that found nothing new is logged too;
 *   - who is involved (organizations only: named people stay on member pages);
 *   - where to find out more and what to watch;
 *   - open questions.
 * A page with no record, or a file that fails to load, shows nothing: the journal is never invented.
 * scripts/audit/policy-review-reminders.mjs reads the same file, so a record coming due opens a recheck
 * issue; test/research-journal.test.mjs holds every record to its rules.
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ResearchJournal = api;
}(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var DATA_URL = 'data/research-journal.json';
  var DUE_SOON_DAYS = 14;
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];
  var ISO = /^\d{4}-\d{2}-\d{2}$/;
  var KINDS = {
    'new': 'New',
    change: 'Change',
    recheck: 'Recheck'
  };
  var STYLE_ID = 'research-journal-style';
  var CSS = [
    '.research-journal{margin-top:var(--sp5,2rem)}',
    '.research-journal h2{margin-bottom:.4rem}',
    '.research-journal h3{margin:var(--sp4,1.5rem) 0 .5rem;font-size:1.05rem}',
    '.rj-status{color:var(--muted,inherit);font-size:var(--small,.9rem);margin:0 0 .6rem}',
    '.rj-warn{margin:.4rem 0 .8rem;padding:.4rem .6rem;border-left:3px solid var(--warn,#b45309);font-size:var(--small,.9rem)}',
    '.rj-warn[data-state="overdue"]{border-left-color:var(--bad,#b91c1c)}',
    '.rj-list{list-style:none;margin:.4rem 0 0;padding:0 0 0 1.1rem;border-left:2px solid var(--border,#d6dde0)}',
    '.rj-entry{position:relative;padding:0 0 1rem}',
    '.rj-entry::before{content:"";position:absolute;left:calc(-1.1rem - 7px);top:.4rem;width:12px;height:12px;border-radius:50%;',
    'background:var(--bg,#fff);border:2px solid var(--accent,#0b6e74)}',
    '.rj-entry[data-kind="recheck"]::before{border-color:var(--muted,#6b7a80)}',
    '.rj-when{font-weight:600}',
    '.rj-kind{margin-left:.5rem;font-size:var(--tiny,.8rem);color:var(--muted,inherit)}',
    '.rj-entry p{margin:.2rem 0}',
    '.rj-quote{margin:.3rem 0;padding:.1rem 0 .1rem .7rem;border-left:3px solid var(--accent,#0b6e74);color:var(--muted,inherit);font-style:italic}',
    '.rj-src{font-size:var(--small,.9rem);color:var(--muted,inherit)}',
    '.rj-who{border-collapse:collapse;width:100%}',
    '.rj-who th,.rj-who td{text-align:left;vertical-align:top;padding:.4rem .5rem;border-bottom:1px solid var(--border,#d6dde0)}',
    '.rj-who th[scope="row"]{font-weight:600;width:30%}',
    '.rj-watch li,.rj-questions li{margin:.3rem 0}',
    '@media (max-width:600px){.rj-who thead{display:none}.rj-who th[scope="row"]{width:auto}.rj-who tr{display:grid}.rj-who th,.rj-who td{border:0;padding:.15rem 0}',
    '.rj-who tr{border-bottom:1px solid var(--border,#d6dde0);padding:.4rem 0}}',
    '@media print{.rj-entry::before{display:none}.rj-list{border-left:0;padding-left:0}}'
  ].join('');

  function isoDay(value) {
    var s = String(value == null ? '' : value).slice(0, 10);
    return ISO.test(s) ? s : null;
  }

  // Review dates are Colorado calendar dates.
  function todayDenver(now) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(now || new Date());
  }

  function longDate(iso) {
    var d = isoDay(iso);
    if (!d) return '';
    var p = d.split('-');
    return Number(p[2]) + ' ' + MONTHS[Number(p[1]) - 1] + ' ' + p[0];
  }

  function daysBetween(a, b) {
    return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
  }

  /** 'current' | 'due' | 'overdue' | 'unknown', from review_by against today (Denver). */
  function reviewState(record, today) {
    var reviewBy = isoDay(record && record.review_by);
    if (!reviewBy) return 'unknown';
    var days = daysBetween(isoDay(today) || todayDenver(), reviewBy);
    return days < 0 ? 'overdue' : days <= DUE_SOON_DAYS ? 'due' : 'current';
  }

  /** Entries newest first; entries without a valid date are dropped, never shown undated. */
  function sortedEntries(record) {
    var list = Array.isArray(record && record.journal) ? record.journal : [];
    return list.filter(function (e) { return e && isoDay(e.date) && e.text; })
      .slice().sort(function (a, b) { return isoDay(b.date) < isoDay(a.date) ? -1 : isoDay(b.date) > isoDay(a.date) ? 1 : 0; });
  }

  function findRecord(data, id) {
    var list = data && Array.isArray(data.entries) ? data.entries : [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    return null;
  }

  function safeUrl(value, doc) {
    try {
      var base = (doc && doc.baseURI) || 'https://cohoanalytics.com/';
      var url = new URL(String(value || ''), base);
      return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
    } catch (e) { return null; }
  }

  function el(doc, tag, text, parent, className) {
    var node = doc.createElement(tag);
    if (text != null) node.textContent = String(text);
    if (className) node.className = className;
    if (parent) parent.appendChild(node);
    return node;
  }

  function link(doc, parent, text, href) {
    var url = safeUrl(href, doc);
    if (!url) { el(doc, 'span', text, parent); return null; }
    var a = el(doc, 'a', text, parent);
    a.href = url.href;
    if (url.origin !== (doc.location && doc.location.origin)) { a.target = '_blank'; a.rel = 'noopener'; }
    return a;
  }

  function injectStyle(doc) {
    if (doc.getElementById(STYLE_ID)) return;
    var style = el(doc, 'style', CSS, doc.head || doc.documentElement);
    style.id = STYLE_ID;
  }

  /** Render one record into mount. Returns true when something was drawn. */
  function render(mount, record, options) {
    var doc = mount.ownerDocument;
    var opts = options || {};
    while (mount.firstChild) mount.removeChild(mount.firstChild);
    var entries = sortedEntries(record);
    if (!record || !entries.length) { mount.hidden = true; return false; }
    injectStyle(doc);
    mount.classList.add('research-journal');
    var level = opts.headingLevel === 3 ? 3 : 2;
    var sub = 'h' + (level + 1);
    el(doc, 'h' + level, 'Journal: what has changed, and where to look next', mount);

    var status = el(doc, 'p', null, mount, 'rj-status');
    var checked = isoDay(record.last_verified);
    var reviewBy = isoDay(record.review_by);
    status.textContent = [
      checked ? 'Last checked ' + longDate(checked) : 'No check date recorded',
      reviewBy ? 'next review by ' + longDate(reviewBy) : null,
      record.cadence ? 'rechecked ' + record.cadence : null
    ].filter(Boolean).join(' · ') + '.';
    var state = reviewState(record, opts.today);
    if (state === 'due' || state === 'overdue') {
      var warn = el(doc, 'p', null, mount, 'rj-warn');
      warn.setAttribute('role', 'note');
      warn.setAttribute('data-state', state);
      warn.textContent = state === 'overdue'
        ? 'Review overdue: this topic was due to be rechecked by ' + longDate(reviewBy) + '. Confirm with the sources before relying on it.'
        : 'Review due by ' + longDate(reviewBy) + '.';
    }

    el(doc, sub, 'Journal', mount);
    el(doc, 'p', 'Newest first. Each entry gives the date, what changed, the source’s own words and when we read it.', mount, 'rj-src');
    var list = el(doc, 'ol', null, mount, 'rj-list');
    list.setAttribute('reversed', '');
    entries.forEach(function (entry) {
      var li = el(doc, 'li', null, list, 'rj-entry');
      li.setAttribute('data-kind', KINDS[entry.kind] ? entry.kind : 'new');
      var head = el(doc, 'p', null, li);
      var time = el(doc, 'time', longDate(entry.date), head, 'rj-when');
      time.setAttribute('datetime', isoDay(entry.date));
      el(doc, 'span', KINDS[entry.kind] || 'New', head, 'rj-kind');
      el(doc, 'p', entry.text, li);
      if (entry.quote) {
        var q = el(doc, 'blockquote', null, li, 'rj-quote');
        el(doc, 'p', '“' + entry.quote + '”', q);
        if (safeUrl(entry.link, doc)) q.setAttribute('cite', safeUrl(entry.link, doc).href);
      }
      if (entry.link || entry.source || entry.read) {
        var src = el(doc, 'p', null, li, 'rj-src');
        if (entry.link) link(doc, src, entry.source || 'Source', entry.link);
        else if (entry.source) el(doc, 'span', entry.source, src);
        if (isoDay(entry.read)) src.appendChild(doc.createTextNode((entry.link || entry.source ? ', ' : '') + 'read ' + longDate(entry.read)));
      }
    });

    var players = Array.isArray(record.players) ? record.players.filter(function (p) { return p && p.name; }) : [];
    if (players.length) {
      el(doc, sub, 'Who’s involved', mount);
      var table = el(doc, 'table', null, mount, 'rj-who');
      var cap = el(doc, 'caption', 'Organizations that decide or act on this topic', table);
      cap.className = 'sr-only';
      var thead = el(doc, 'thead', null, table);
      var hr = el(doc, 'tr', null, thead);
      ['Who', 'Role'].forEach(function (t) { el(doc, 'th', t, hr).scope = 'col'; });
      var tbody = el(doc, 'tbody', null, table);
      players.forEach(function (p) {
        var tr = el(doc, 'tr', null, tbody);
        var th = el(doc, 'th', null, tr);
        th.scope = 'row';
        if (p.link) link(doc, th, p.name, p.link); else th.textContent = p.name;
        el(doc, 'td', p.role || '', tr);
      });
    }

    var watch = Array.isArray(record.watch) ? record.watch.filter(function (w) { return w && w.what; }) : [];
    if (watch.length) {
      el(doc, sub, 'Where to find out more, and what to watch', mount);
      var ul = el(doc, 'ul', null, mount, 'rj-watch');
      watch.forEach(function (w) {
        var li = el(doc, 'li', null, ul);
        el(doc, 'strong', w.what + '.', li);
        if (w.status) li.appendChild(doc.createTextNode(' ' + w.status));
        if (w.link) {
          li.appendChild(doc.createTextNode(' '));
          link(doc, li, w.link_text || 'Where it will appear', w.link);
          li.appendChild(doc.createTextNode('.'));
        }
      });
    }

    var questions = Array.isArray(record.open_questions) ? record.open_questions.filter(Boolean) : [];
    if (questions.length) {
      el(doc, sub, 'Open questions', mount);
      var qs = el(doc, 'ul', null, mount, 'rj-questions');
      questions.forEach(function (q) { el(doc, 'li', q, qs); });
    }
    mount.hidden = false;
    return true;
  }

  var cache = null;
  function load(fetchImpl) {
    var f = fetchImpl || (typeof fetch === 'function' ? fetch : null);
    if (!f) return Promise.resolve(null);
    if (!cache) {
      cache = Promise.resolve(f(DATA_URL)).then(function (res) {
        if (!res || !res.ok) throw new Error(DATA_URL + ' did not load');
        return res.json();
      }).catch(function () { cache = null; return null; });
    }
    return cache;
  }

  /** Fill one mount from the data file. Resolves to true when a journal was drawn. */
  function mount(node, options) {
    var id = node && node.getAttribute('data-journal-id');
    if (!id) return Promise.resolve(false);
    return load(options && options.fetch).then(function (data) {
      return render(node, findRecord(data, id), options);
    }).catch(function () { node.hidden = true; return false; });
  }

  function mountAll(doc) {
    var nodes = (doc || document).querySelectorAll('[data-journal-id]:not([data-journal-manual])');
    return Promise.all(Array.prototype.map.call(nodes, function (n) { return mount(n); }));
  }

  if (typeof document !== 'undefined' && document.querySelectorAll) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { mountAll(document); });
    else mountAll(document);
  }

  return {
    DATA_URL: DATA_URL,
    DUE_SOON_DAYS: DUE_SOON_DAYS,
    KINDS: KINDS,
    reviewState: reviewState,
    sortedEntries: sortedEntries,
    findRecord: findRecord,
    render: render,
    mount: mount,
    mountAll: mountAll,
    todayDenver: todayDenver
  };
}));
