/*
  hna-export.js — Export utilities for Housing Needs Assessment reports.

  Provides three export modes:
    * PDF  — multi-page screenshot via html2canvas + jsPDF (with print() fallback)
    * CSV  — key housing metrics for the current geography as a comma-separated file
    * JSON — structured report snapshot for archiving or downstream processing

  All public entry points are exposed on the window object so they can be
  called from housing-needs-assessment.js and tested in Node.js static checks:

    window.__HNA_exportPdf(filename?)
    window.__HNA_exportCsv(reportData, filename?)
    window.__HNA_exportJson(reportData, filename?)
    window.__HNA_buildReportData()    <- reads rendered DOM values

  A convenience facade is also available as window.HNAExport.
*/

(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Internal helpers
  // ---------------------------------------------------------------------------

  // The COHO Analytics logo on the PDF and workbook (js/components/coho-brand.js), loaded on first use.
  // Never waits more than 4 seconds; without it the file names COHO Analytics in words.
  var _BRAND_BASE = (function () {
    var s = document.currentScript;
    return s && s.src ? s.src.replace(/js\/hna\/hna-export\.js.*$/, '') : '';
  })();
  function _brandReady() {
    if (window.CohoBrand) return window.CohoBrand.ready();
    return new Promise(function (done) {
      var s = document.createElement('script');
      s.src = _BRAND_BASE + 'js/components/coho-brand.js';
      s.onload = function () { if (window.CohoBrand) window.CohoBrand.ready().then(done, done); else done(); };
      s.onerror = function () { done(); };
      document.head.appendChild(s);
      setTimeout(done, 4000);
    });
  }
  // Read the logo once the page has settled, so the CSV (written at once, without waiting) has it by the first click.
  if (document.readyState === 'complete') setTimeout(_brandReady, 1500);
  else window.addEventListener('load', function () { setTimeout(_brandReady, 1500); });

  /** Trigger a file download for a Blob in browsers that support it. */
  function _triggerDownload(blob, filename) {
    if (!_exportStillCurrent()) return;
    var url = URL.createObjectURL(blob);
    var a   = document.createElement('a');
    a.href     = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
  }

  // ---------------------------------------------------------------------------
  // Bind each download to one finished page load.
  //
  // Changing the place starts an asynchronous load. A download started while
  // that load runs (or a slow PDF or workbook that is still being built when
  // the place changes) used to mix the two places: one county's name and
  // narrative with the other's GEOID and figures. Each download now waits for
  // the load to finish, records which load it read, and is dropped and rebuilt
  // if the page changed before the file was saved.
  // ---------------------------------------------------------------------------
  var _exportCtx = null;

  function _controller() {
    var c = window.HNAController;
    return (c && typeof c.whenSettled === 'function' && typeof c.updateSeq === 'function') ? c : null;
  }

  /** True when the page shows one finished load for the selected place. */
  function _pageMatchesSelection() {
    var c = _controller();
    if (c && c.isUpdating && c.isUpdating()) return false;
    var cur = window.HNAState && window.HNAState.state && window.HNAState.state.current;
    // Combined areas and side-by-side comparisons carry a synthetic GEOID
    // ('region:…', 'regional-comparison'), never the selector's value.
    if (!cur || cur.geoType === 'combined' || cur.geoType === 'regional-comparison') return true;
    var sel = document.getElementById('geoSelect');
    if (!sel || !sel.value) return true;
    return String(cur.geoid) === String(sel.value);
  }

  /** Called at every file sink: false means the page moved on, so do not save. */
  function _exportStillCurrent() {
    if (!_exportCtx) return true;
    var c = _controller();
    if (_exportCtx.unchecked) return true;
    if (_exportCtx.stale) return false;
    if ((c && c.updateSeq() !== _exportCtx.seq) || !_pageMatchesSelection()) {
      _exportCtx.stale = true;
      return false;
    }
    return true;
  }

  // Downloads run one at a time, so each has its own context: a PDF started
  // while a workbook is still being built cannot take over the workbook's
  // context (Codex review, #2663).
  var _exportChain = Promise.resolve();
  function _enqueue(task) {
    var run = _exportChain.then(task);
    _exportChain = run.catch(function () {});
    return run;
  }

  function _guardExport(fn, label) {
    return function guardedExport() {
      var args = arguments;
      var self = this;
      var c = _controller();
      // Without the page's controller (a bare test harness) the call stays
      // synchronous, as before; the page's own buttons go through guardedRun,
      // which waits for the ranking and gap files (Codex P2 on #3026).
      if (!c) return fn.apply(self, args);
      // A caller that hands in its own report data owns that data: no
      // page check. CSV and JSON stay synchronous for such callers.
      if (args[0] && typeof args[0] === 'object' && fn !== exportStructuredPdf && fn !== exportPdf) {
        if (fn === exportCsv || fn === exportJson) {
          var saved = _exportCtx;
          _exportCtx = null;
          try { return fn.apply(self, args); } finally { _exportCtx = saved; }
        }
        return _enqueue(async function () {
          var own = { unchecked: true };
          _exportCtx = own;
          try { return await fn.apply(self, args); } finally { if (_exportCtx === own) _exportCtx = null; }
        });
      }
      return _enqueue(function () { return guardedRun(self, args); });
    };
    async function guardedRun(self, args) {
      var c = _controller();
      for (var attempt = 0; attempt < 3; attempt++) {
        if (!_pageMatchesSelection()) {
          _showExportToast('Loading the selected place. The ' + label + ' starts when it is ready.', 'info');
        }
        var seq = await c.whenSettled();
        if (!_pageMatchesSelection()) {
          // The load finished but the page does not show the selected place
          // (the load failed or was cut short). Do not write a mixed file.
          _showExportToast('This place has not finished loading, so the ' + label + ' was not made. Try again in a moment.', 'warn');
          return;
        }
        await _exportDataReady();
        var ctx = { seq: seq, stale: false };
        _exportCtx = ctx;
        try {
          await fn.apply(self, args);
        } finally {
          if (_exportCtx === ctx) _exportCtx = null;
        }
        if (!ctx.stale) return;
        _showExportToast('The place changed while the ' + label + ' was being made. Making it again for the place now shown.', 'info');
      }
      _showExportToast('The place kept changing, so the ' + label + ' was not made. Try again.', 'warn');
    }
  }

  /**
   * Show a brief toast and announce to the #hnaLiveRegion (Recommendation 5.1).
   * Auto-dismisses after 4 seconds.
   *
   * @param {string} message - Human-readable confirmation, e.g. "PDF downloaded ✓"
   * @param {'success'|'info'|'warn'} [type='success'] - Toast colour variant
   */
  function _showExportToast(message, type) {
    if (_exportCtx && _exportCtx.stale) return;
    var bgMap = {
      success: 'var(--good,#047857)',
      info:    'var(--accent,#2563eb)',
      warn:    'var(--warning,#d97706)'
    };
    var bg = bgMap[type] || bgMap.success;

    // Announce to screen readers via aria-live region
    var liveRegion = document.getElementById('hnaLiveRegion');
    if (liveRegion) {
      liveRegion.textContent = '';
      requestAnimationFrame(function () { liveRegion.textContent = message; });
    }

    // Visual toast for sighted users
    var existing = document.getElementById('hna-export-toast');
    if (existing) { existing.remove(); }

    var toast = document.createElement('div');
    toast.id = 'hna-export-toast';
    toast.setAttribute('role', 'status');
    toast.style.cssText = [
      'position:fixed', 'bottom:1.25rem', 'left:50%', 'transform:translateX(-50%)',
      'background:' + bg, 'color:#fff',
      'padding:.55rem 1.25rem', 'border-radius:8px', 'font-size:.875rem',
      'box-shadow:0 4px 18px rgba(0,0,0,.22)', 'z-index:9500',
      'max-width:90vw', 'text-align:center', 'pointer-events:none',
      'transition:opacity .3s'
    ].join(';');
    toast.textContent = message;
    document.body.appendChild(toast);

    // Auto-dismiss after 4 seconds
    setTimeout(function () {
      toast.style.opacity = '0';
      setTimeout(function () { if (toast.parentNode) { toast.remove(); } }, 350);
    }, 4000);
  }

  /* The need reconciliation the page painted (hna-controller.js
     buildNeedReconciliation, audit F4). The PDF and the workbook quote the
     page's own object, so an export cannot disagree with the screen. */
  function _needReconciliation() {
    var st = window.HNAState && window.HNAState.state;
    return (st && st.needReconciliation) || null;
  }

  /* jsPDF's built-in Helvetica has no glyph for these; they print as
     garbage. Plain equivalents for the reconciliation section. */
  function _pdfPlain(text) {
    return String(text == null ? '' : text)
      .replace(/\u2264/g, '<=').replace(/\u2265/g, '>=').replace(/\u00d7/g, 'x')
      .replace(/[\u2018\u2019]/g, "'").replace(/[\u2014\u2013]/g, '-').replace(/\u2212/g, '-');
  }

  /* The narrower fix applied to every string the structured PDF draws:
     only the characters outside the font's character set. Dashes and
     curly quotes are in it and stay as they are. */
  function _pdfGlyphs(text) {
    return String(text).replace(/\u2264/g, '<=').replace(/\u2265/g, '>=')
      .replace(/\u00d7/g, 'x').replace(/\u2212/g, '-');
  }

  function _reconHomes(units) {
    if (units == null || !Number.isFinite(Number(units))) return 'Not available';
    var n = Math.round(Number(units));
    var f = Math.abs(n).toLocaleString('en-US');
    return n < 0 ? f + ' fewer homes needed (not spare homes)' : f + ' homes';
  }

  /** Safely read visible text from a DOM element, returning '' on miss. */
  function _elText(id) {
    var el = document.getElementById(id);
    if (!el) return '';
    // Glossary terms carry their definition in a hidden pop-up inside the
    // element (js/glossary.js). textContent would paste it into the sentence.
    return _textNoPopups(el);
  }

  // An element's text without the glossary pop-ups inside it. Card labels, sub-notes and source lines carry them
  // too: the PDF's home value card read "Zillow ZHVIZillow Home Value IndexZillow's estimate of ..." (29 Nov).
  function _textNoPopups(el) {
    if (!el) return '';
    var clone = el.cloneNode(true);
    Array.prototype.forEach.call(clone.querySelectorAll('.gl-tooltip-popup'), function (n) { n.remove(); });
    // A card's margin and its 5-year twin are lines of their own on the page (display:block), so textContent ran them
    // into the source: "(Census range $54,415 to $212,185)ACS 2024 5-year DP04" (Haswell's free summary, 8 Dec 2026).
    Array.prototype.forEach.call(clone.querySelectorAll('.acs-moe, .acs-five'), function (n) {
      var doc = n.ownerDocument;
      if (n.nextSibling) n.parentNode.insertBefore(doc.createTextNode(' \u00b7 '), n.nextSibling);
      if (n.previousSibling) n.parentNode.insertBefore(doc.createTextNode(' \u00b7 '), n);
    });
    return String(clone.textContent || '').replace(/\s+/g, ' ').trim();
  }

  // The summary narrative as paragraphs, each with its bold lead sentence
  // split out, so the PDF keeps the page's paragraph breaks. Joining the
  // element's textContent ran paragraphs together ("understate.Overall",
  // paul, 29 Nov 2026).
  function _elParagraphs(id) {
    var el = document.getElementById(id);
    if (!el) return [];
    var clone = el.cloneNode(true);
    Array.prototype.forEach.call(clone.querySelectorAll('.gl-tooltip-popup'), function (n) { n.remove(); });
    var clean = function (t) { return String(t || '').replace(/\s+/g, ' ').trim(); };
    var ps = clone.querySelectorAll('p');
    if (!ps.length) { var whole = clean(clone.textContent); return whole ? [{ kind: '', head: '', body: whole }] : []; }
    var out = [];
    Array.prototype.forEach.call(ps, function (p) {
      var head = '';
      var first = p.firstElementChild;
      if (first && first.tagName === 'STRONG' && p.classList.contains('hna-finding') && !clean(p.textContent.slice(0, p.textContent.indexOf(first.textContent)))) {
        head = clean(first.textContent);
        first.remove();
      }
      var body = clean(p.textContent);
      if (head || body) out.push({ kind: p.className || '', head: head, body: body });
    });
    return out;
  }

  function _slugifyFilenamePart(value) {
    return String(value || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  /**
   * The generated assessment views each hold a slice of the report and publish
   * window.HNA_VIEW (scripts/hna/build_hna_views.py). Without this every one of
   * them exported `housing-needs-assessment.pdf` with a cover reading
   * "Housing Needs Assessment" — five downloads with the same name, and
   * nothing inside to say which fifth of the report you were holding. The
   * canonical page publishes no view and keeps the original names verbatim.
   */
  function _viewInfo() {
    var v = window.HNA_VIEW;
    return (v && v.nav) ? v : null;
  }

  /** 'Housing Needs Assessment' -> 'Housing Needs Assessment — Who lives here' */
  function _viewTitle(base) {
    var v = _viewInfo();
    return v ? base + ' — ' + v.nav : base;
  }

  /** Why a page figure is blank in a download (evening practitioner QA,
   *  3 Nov 2026: the CSV left baseline units and target vacancy empty on
   *  views that do not carry the projection chapter). */
  function _pageFieldReason(id) {
    var v = _viewInfo();
    if (!document.getElementById(id)) {
      return v ? 'Not part of the \u201c' + v.nav + '\u201d view. The full Housing Needs Assessment page shows it.'
               : 'Not on this page.';
    }
    return 'Not shown on the page for this place when the file was made.';
  }

  /** housing-needs-assessment[-view]-<place>-<geoid>.<ext>: every download
   *  names the place it is for (evening practitioner QA, 3 Nov 2026). */
  function _placeFilename(reportData, ext) {
    var geography = reportData && reportData.geography || {};
    var label = _slugifyFilenamePart(geography.label) || 'jurisdiction';
    var geoid = _slugifyFilenamePart(geography.geoid);
    var v = _viewInfo();
    var view = v ? _slugifyFilenamePart(v.id || v.nav) : '';
    return ['housing-needs-assessment', view, label, geoid].filter(Boolean).join('-') + '.' + ext;
  }
  function _defaultStructuredPdfFilename(reportData) {
    return _placeFilename(reportData, 'pdf');
  }

  /** Escape a CSV field: wrap in quotes and double any internal quotes. */
  function _csvField(v) {
    var s = (v === null || v === undefined) ? '' : String(v);
    return '"' + s.replace(/"/g, '""') + '"';
  }

  /** Convert an array-of-arrays to a CSV string. */
  function _toCsv(rows) {
    return rows.map(function (r) {
      return r.map(_csvField).join(',');
    }).join('\r\n');
  }

  // ---------------------------------------------------------------------------
  // Shared row models — one definition per figure, read by the PDF, the CSV
  // and the Excel workbook, so the three downloads cannot label or format the
  // same number differently (finish line PC-1). An absent value stays null
  // and carries its reason; it is never written as 0 or left blank (PC-3).
  // ---------------------------------------------------------------------------

  /** A number, or null when the value is absent. A real 0 stays 0. */
  function _numOrNull(v) {
    if (v === null || v === undefined || v === '') return null;
    var n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  /** Page text that means "nothing shown" rather than a value. */
  function _isBlankText(v) {
    if (v === null || v === undefined) return true;
    var s = String(v).trim();
    return s === '' || s === '—' || s === '-';
  }

  var UNAVAILABLE = 'Unavailable';

  /* housing_gap_units is the rental gap at <=30% AMI
     (scripts/hna/build_ranking_index.py), and the page shows it as the
     "Existing rental shortfall, today" row of the need reconciliation
     (hna-controller.js buildNeedReconciliation): renter households at <=30%
     AMI without a home they can afford. It is not a total housing gap. */
  var HOUSING_GAP_LABEL = 'Existing rental shortfall, today (≤30% AMI renters, units)';

  function _stripInfoGlyphs(text) {
    return String(text == null ? '' : text)
      .replace(/[ℹⓘ️]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /** Strip methodology popovers, tooltips and info glyphs from a heading, as
   *  the section rail does (js/hna/section-rail.js cleanLabel). */
  function _cleanHeadingText(el) {
    if (!el) return '';
    var clone = el.cloneNode(true);
    var noise = clone.querySelectorAll ? clone.querySelectorAll(
      'details, summary, button, .hna-cat-tt, .data-approx-hint, .geo-chip, ' +
      '[class*="tooltip"], [class*="method"], [class*="-tt"], [hidden], [aria-hidden="true"]'
    ) : [];
    Array.prototype.forEach.call(noise, function (n) { n.remove(); });
    return _stripInfoGlyphs(clone.textContent || '');
  }

  /** The label on the page's own stat card, so an export row is named what
   *  the reader saw. Falls back to the card label in housing-needs-assessment.html. */
  function _cardLabel(id, fallback) {
    var el = document.getElementById(id);
    var card = el && el.closest ? el.closest('.stat') : null;
    var k = card ? card.querySelector('.k') : null;
    var text = k ? _stripInfoGlyphs(_textNoPopups(k)) : '';
    return text || fallback;
  }

  /** The sub-note under a stat card (e.g. "in Fruita · 7 in Mesa County"). */
  function _cardSub(id) {
    var el = document.getElementById(id);
    var card = el && el.closest ? el.closest('.stat') : null;
    var s = card ? card.querySelector('.s') : null;
    return _textNoPopups(s);
  }

  /* What the downloads do not carry. The page has about 60 sections; the
   * files carry the summary figures above. Saying so lets a reader of the file
   * alone know where to look, rather than assume an absent section is empty.
   * A fuller export is a separate decision. */
  // Sections no download carries: tables and text with no exporter.
  var NOT_IN_ANY = 'the interactive maps, HUD and CHFA rent and income limit tables, rent triangulation, '
    + 'second homes and short-term rentals, special needs housing, Proposition 123 compliance, '
    + 'PMA delineation, renter need by bedroom count, affordable ownership need, housing type feasibility, '
    + 'Colorado market conditions and the housing action plan checklist';
  // What each format leaves out, from what its exporter actually writes:
  // CSV and JSON carry figures and no charts; the PDF draws a locator map, the
  // income band gap chart and the summary charts (paul, 2 Dec 2026: "no chart
  // maps"); Excel gives every chart on the page a sheet with its picture.
  var NOT_IN_FILE = {
    csv: 'This file carries the summary figures only, and no charts. Not in this file: '
      + 'the page\u2019s charts (home values, income distribution, permits, age of stock, bedroom mix, '
      + 'demographic and population projections, labor market and wages), ' + NOT_IN_ANY + '. Open the page for those.',
    pdf: 'This PDF carries the summary figures, a map of where the place is and the charts it shows. Not in this PDF: '
      + 'the age pyramid, senior growth, scenario, job trend and Proposition 123 charts, '
      + NOT_IN_ANY + '. Open the page for those.',
    // A chart inside one of the NOT_IN_ANY sections (Prop 123, housing type, renter need by bedroom) still gets
    // its sheet; the section's tables and text do not (release check, 2 Dec 2026).
    xlsx: 'This workbook carries the summary figures and a sheet for each chart that had loaded on the page, with a picture of the chart, '
      + 'including the charts in the sections below. Not in this workbook: the tables and text of '
      + NOT_IN_ANY + '. Open the page for those.'
  };

  /* The free summary (paul, 2 Dec 2026, "Trim the free files"). On the public
   * site the place page's chapters are for members, so the PDF and workbook
   * the place page builds for a visitor carry only what its free Overview
   * shows: the snapshot figures and homes short by income, with their
   * sources. The place page (hub/hna.js) sets window.__HNA_summaryEdition on
   * this page, in its hidden frame, before it asks for a file. The member
   * site and this page's own buttons leave it unset and get the whole file.
   * The summary never falls back to the screenshot PDF or the CSV, which
   * would carry the chapters. */
  function _summaryEdition() { return window.__HNA_summaryEdition === true; }
  var SUMMARY_SNAPSHOT_SKIP = { baselineUnits: true };  // housing stock: the What housing exists chapter
  var SUMMARY_NOT_IN = 'This is the free summary of the assessment: the basics SB24-174 asks for, as figures and tables, with a map of where the place is and the Overview\u2019s income band chart '
    + '(households, the existing stock, need by income, DOLA\u2019s Tables 1 to 4, jobs by pay, commuting and the law\u2019s check). '
    + 'The chapters\u2019 detail, their charts, the 20-year projections and scenarios, need by bedroom and building type, '
    + 'tax credit and transit screens, the action plan and the full workbook are for members.';

  /* Where a figure was measured, in words a reader can act on. The raw codes
   * ('county_proportional', 'county_value_used_directly') stay in the JSON
   * for anyone scripting against it; the CSV and PDF print these. */
  var CHAS_SOURCE_WORDS = {
    'hud-place-file': 'Measured for this place: HUD CHAS place file',
    place_method_unverified: 'Place-level CHAS figure; direct-place versus tract-allocation method not verified',
    place: 'Estimated for this place: HUD CHAS tract figures shared out to the place boundary',
    county: 'County rates used: CHAS is not published for this place, so the containing county\u2019s rates stand in',
    combined: 'Combined from the selected places',
    none: 'Not available for this geography',
    unavailable: 'Not available for this geography'
  };
  var LEHD_SOURCE_WORDS = {
    place: 'Measured for this place',
    county_direct: 'County figure: this geography is a county',
    county_proportional: 'Apportioned: the county figure scaled by this place\u2019s share of county population',
    none: 'Not available for this geography',
    unavailable: 'Not available for this geography'
  };
  /* The AMI gap's basis code, in words. The code itself (place_acs_direct and
   * so on) stays in the JSON export and in the data files; a reader of the PDF
   * or workbook gets the sentence. Both name the same method. */
  var AMI_GAP_SOURCE_WORDS = {
    place_acs_direct: 'Calculated for this place from Census ACS household incomes and rents, against HUD income limits',
    county_direct: 'County figure: this geography is a county',
    county_proportional: 'Apportioned: the county gap scaled by this place\u2019s share of county population',
    combined: 'Combined from the selected places',
    none: 'Not available for this geography',
    unavailable: 'Not available for this geography'
  };
  /* The AMI gap section's source line: the Census rows' source, and HUD CHAS for HUD's rows when the section has them. */
  function _amiGapSourceLine(g) {
    g = g || {};
    var census = (g.priceOnly && g.priceOnly.description) || g.sourceLabel || _sourceWords(AMI_GAP_SOURCE_WORDS, g.source) || AMI_GAP_SOURCE_WORDS.unavailable;
    var hasHud = ['30', '50', '80'].some(function (t) { return _numOrNull((g.hudShort || {})[t]) !== null; });
    return hasHud ? 'Affordable-and-available rows: HUD CHAS' + (g.hudVintage ? ' ' + g.hudVintage : '') + '. Price-only rows: ' + census : census;
  }
  /* The transit zone screen's status code (js/transit-zone.js), in words. */
  var TZ_DESIGNATION_WORDS = {
    provisional: 'Provisional screen: the state has not published its zone map',
    official_in: 'Inside a zone on the state\u2019s published map',
    official_out: 'Outside the zones on the state\u2019s published map',
    official_map_available: 'The state has published its zone map; check it for this site'
  };
  /* What a DDA status means for the basis boost. The old note printed
   * "130% basis boost" under every status, including Non-DDA. The boost is a
   * 130% eligible-basis factor for a project on a designated site; it is a
   * site test, so a designated county or ZIP still needs the project's own
   * location confirmed, and a place outside a DDA gets no boost from this rule. */
  function _ddaSub(text) {
    var s = String(text == null ? '' : text).trim();
    if (/^dda$/i.test(s)) return 'Designated: a project on a designated site can count 130% of eligible basis. Confirm the site on HUD\u2019s DDA map';
    if (/^non-?dda$/i.test(s)) return 'Not designated: no DDA basis boost here. A site in a Qualified Census Tract can still qualify for the same boost';
    return 'Status unknown: check HUD\u2019s DDA map before assuming a basis boost either way';
  }
  function _sourceWords(table, code) {
    if (code == null || code === '') return '';
    return table[code] || String(code);
  }
  // 'county' is also the code on a county's own CHAS record, which is
  // measured, not a stand-in: the fallback wording is only for a place.
  function _chasSourceWords(code, geoType) {
    if (code === 'county' && geoType === 'county') return 'Measured for this county';
    return _sourceWords(CHAS_SOURCE_WORDS, code);
  }
  /* The ranking index flags fields it estimated from the county. Each group
   * is estimated its own way (scripts/hna/build_ranking_index.py), so the
   * note names the method per group; the raw basis code
   * ('county_value_used_directly') misdescribed the projection. */
  var APPROX_METHODS = [
    { test: /^(ami_gap_|missing_ami_tiers$)/, words: 'AMI gap: the county gap scaled by this place\u2019s share of county population' },
    { test: /^pct_(owner_)?burdened_/, words: 'Cost burden (CHAS): the county\u2019s rates used as they are' },
    { test: /^in_commuters$/, words: 'In-commuters (LEHD): the county inflow scaled by this place\u2019s share of county population' },
    { test: /^vacancy_rate_pct$/, words: 'Rental vacancy: the county\u2019s active-market rate, because the place\u2019s renter base is small' },
    { test: /^population_projection_20yr$/, words: '20-year population: the county DOLA growth allocated to this place by its share of county households and recent permits (its population share where that is not available)' }
  ];
  function _approximationWords(dq) {
    var fields = (dq && dq.approximatedFields) || [];
    var out = [];
    APPROX_METHODS.forEach(function (m) {
      if (fields.some(function (f) { return m.test.test(f); })) out.push(m.words);
    });
    fields.forEach(function (f) {
      if (!APPROX_METHODS.some(function (m) { return m.test.test(f); })) out.push(f + ': estimated from the containing county');
    });
    return out.join('; ');
  }

  /** The reason a map overlay did not load, as the page states it on the
   *  overlay toggle (hna-renderers.js _markOverlayToggle). */
  function _overlayReason(toggleId) {
    var t = document.getElementById(toggleId);
    var host = t && t.closest ? t.closest('label') : null;
    return (host && host.title) ? host.title : '';
  }

  /**
   * The LEHD LODES workplace-area (WAC) year of the data the page loaded.
   * County files carry `wacYear`; place blobs (data/hna/place-lehd.json) carry
   * `year`, as hub/hna.js reads them. The latest annualEmployment year is the
   * last resort: a town with no jobs located in it has none (Haswell, whose
   * free summary said "year unavailable: no LEHD data loaded" beside its 2024
   * job counts, 8 Dec 2026).
   * Read from the data, never a literal: the literal said 2021 while the data
   * and the page said 2023.
   */
  function _lehdWacYear(geoid, containingCounty) {
    var cache = window.__HNA_LEHD_CACHE || {};
    var st = (window.HNAState && window.HNAState.state) || {};
    var keys = [geoid, st.contextCounty, containingCounty, '08'].filter(Boolean);
    var i, blob;
    for (i = 0; i < keys.length; i++) {
      blob = cache[keys[i]];
      var wy = blob ? _numOrNull(blob.wacYear != null ? blob.wacYear : blob.year) : null;
      if (wy !== null) return wy;
    }
    for (i = 0; i < keys.length; i++) {
      blob = cache[keys[i]];
      var years = (blob && blob.annualEmployment) ? Object.keys(blob.annualEmployment)
        .map(function (y) { return _numOrNull(y); })
        .filter(function (y) { return y !== null; }) : [];
      if (years.length) return Math.max.apply(null, years);
    }
    return null;
  }

  function _unitsDisplay(n) {
    return n === null ? UNAVAILABLE : Math.round(n).toLocaleString('en-US');
  }

  /* The source line the page prints under a card, so a file carries the source of
   * the value it actually holds. The home value is a Zillow index for most towns
   * and ACS DP04 for others; a fixed "DP04" note mislabelled the Zillow ones
   * (round-three review, 2026-11-10). */
  function _srcOf(id, fallback) {
    var el = document.getElementById(id);
    var t = _textNoPopups(el);
    return t && t !== '\u2014' ? t : fallback;
  }

  /* The headline home value is Zillow's typical value for most towns and the
   * Census median for others (js/hna/hna-utils.js homeValueInfo). Its label
   * says which, as the place page's card does ("Typical home value"), so a
   * Zillow index is never called the median: Aspen's report read "Median home
   * value $3,512,121" where the page's Census median is $819,900 (paul, 2 Dec
   * 2026: "didn't the median home value in aspen go up?"). */
  function _homeValueKind() {
    var src = _srcOf('statHomeValueSrc', '');
    var kind;
    if (/^Zillow/i.test(src)) kind = { label: 'Typical home value (Zillow)', census: false };
    else if (/^County-adjusted Zillow/i.test(src)) kind = { label: 'Typical home value (estimate from county Zillow and Census)', census: false };
    else if (/FHFA/.test(src)) kind = { label: 'Home value (Census, carried forward with FHFA)', census: false };
    else kind = { label: 'Median home value (Census)', census: true };
    // The page card names the same reading (HNAUtils.homeValueLabel), so the
    // files use the card's own words where the page has rendered them.
    var v = document.getElementById('statHomeValue');
    var card = v && v.closest ? v.closest('.stat') : null;
    var k = card && card.querySelector('.k');
    var pageLabel = k ? String(k.textContent || '').trim() : '';
    if (pageLabel) kind.label = pageLabel;
    return kind;
  }
  function _money(n) { return '$' + Math.round(Number(n)).toLocaleString('en-US'); }
  function _monShort(iso) {
    var t = Date.parse(iso);
    return isNaN(t) ? String(iso || '') : new Date(t).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
  /** The other home value readings the place page sets beside the headline
   *  (hub/hna.js homeValueNote): the Census median with its 90% margin when
   *  the headline is not it, and the county Assessor's recorded sales where
   *  data/hna/assessor-sales.json has them. Rows: { label, display, sub }. */
  function _homeValueReadings(d) {
    var out = [];
    var geo = (d && d.geography) || {};
    var geoid = String(geo.geoid || '');
    if (!geoid || geo.combinedScreeningArea || !/^08\d{3}(\d{2})?$/.test(geoid)) return out;
    var st = window.HNAState && window.HNAState.state;
    var prof = (st && st.current && st.current.profile) || (st && st.lastProfile) || null;
    if (prof && prof._geoid && String(prof._geoid) !== geoid) prof = null;
    // Owners in the Census's top value bracket ("$2,000,000 or more"), when the profile carries it.
    var top = prof ? _numOrNull(prof.B25075_027E) : null, owners = prof ? _numOrNull(prof.B25075_001E) : null;
    out.topShare = top != null && owners ? top / owners : null;
    if (!_homeValueKind().census) {
      var med = prof ? _numOrNull(prof.DP04_0089E) : null;
      if (med != null && med > 0) {
        var R = window.ACSReliability;
        var e = R && typeof R.forValue === 'function' ? R.forValue(geoid, 'DP04_0089E', med) : null;
        out.push({ key: 'homeValueCensus', label: 'Median home value (Census)',
          display: _money(med) + (e && e.m != null ? ' (\u00b1' + _money(e.m) + ')' : ''),
          sub: ((d.vintages && d.vintages.acs) || 'ACS') + ', DP04_0089E: what owners said their homes were worth, deed-restricted homes included' +
            (e && e.t === 'use_with_caution' ? '; a wide margin, so read it as a rough figure' : '') });
      }
    }
    var f = _salesCache;
    var isCounty = geoid.length === 5;
    var rec = f ? (isCounty ? (f.counties || {})[geoid] : (f.places || {})[geoid]) : null;
    var sm = rec && rec.summary;
    if (sm) {
      var cty = isCounty ? rec : (f.counties || {})[rec.county_fips] || {};
      // Where a county's records miss most condo units, the headline is single-family homes (as on the page).
      var sfOnly = !!cty.condos_undercounted;
      var mk = sfOnly ? sm.single_family : sm.market || sm.all;
      var w = rec.window || cty.window || {};
      var when = w.start && w.end ? _monShort(w.start) + ' to ' + _monShort(w.end) : '';
      var cp = !isCounty && rec.county_part;
      var cpName = cp && (f.counties || {})[cp.fips] ? f.counties[cp.fips].name : null;
      var where = (cty.source || 'County assessor records') + (when ? ', ' + when : '') +
        (cp && cpName ? '. Sales in the ' + cpName + ' part, home to ' + Math.round(cp.share_of_people * 100) + '% of its people' : '');
      if (mk && mk.median != null) {
        out.push({ key: 'homeValueSales', label: sfOnly ? 'Recorded sales, single-family homes (median)' : sm.market ? 'Recorded sales, market homes (median)' : 'Recorded home sales (median)',
          display: _money(mk.median) + ' (' + Number(mk.n).toLocaleString('en-US') + ' sales)', sub: where });
      }
      var dr = sm.deed_restricted;
      if (dr && dr.median != null) {
        out.push({ key: 'homeValueSalesDeed', label: 'Recorded sales, deed-restricted homes (median)',
          display: _money(dr.median) + ' (' + Number(dr.n).toLocaleString('en-US') + ' sales)', sub: 'homes the Assessor marks as deed-restricted, same records and months' });
      }
    }
    return out;
  }
  /** Why the readings differ, saying only what the file shows. */
  function _homeValueReadingsNote(rows) {
    if (!rows || !rows.length) return '';
    var kind = _homeValueKind();
    var census = kind.census || rows.some(function (r) { return r.key === 'homeValueCensus'; });
    var sales = rows.some(function (r) { return r.key === 'homeValueSales'; });
    var n = 1 + (kind.census ? 0 : census ? 1 : 0) + (sales ? 1 : 0);
    var out = [(n === 3 ? 'Three' : 'Two') + ' readings of home value.'];
    if (/Zillow\)$/.test(kind.label)) out.push('Zillow\u2019s typical value is a model of market homes today.');
    if (census) out.push('The Census median is what owners said their homes were worth in the survey years, deed-restricted homes included' +
      (rows.topShare >= 0.05 ? '; its top bracket is "$2,000,000 or more", which holds ' + Math.round(rows.topShare * 100) + '% of owners here, so it cannot show how far above $2 million those homes go' : '') + '.');
    if (sales) out.push('Recorded sales are what homes actually sold for, from the county Assessor; each home counts its last sale.');
    return out.join(' ');
  }

  // Renter households whose rent share Census can work out, all renter households, and those not computed
  // (B25070_001E less B25070_011E), from the profile the page loaded; null when the counts do not match it.
  function _rentBurdenBase() {
    try {
      var st = window.HNAState && window.HNAState.state, prof = st && st.lastProfile;
      // Only the geography being exported: a combined area, or a stale profile from an earlier pick, has no base here (Codex #3411).
      var cur = st && st.current;
      if (!cur || cur.geoType === 'combined' || st.lastProfileGeoid == null || String(st.lastProfileGeoid) !== String(cur.geoid)) return null;
      var bc = prof && window.HNAUtils && window.HNAUtils.rentBurdenCounts ? window.HNAUtils.rentBurdenCounts(prof) : null;
      var all = prof ? Number(prof.B25070_001E) : NaN;
      if (!bc || !Number.isFinite(all)) return null;
      return { computed: bc.computedHouseholds, all: all, notComputed: all - bc.computedHouseholds };
    } catch (_) { return null; }
  }
  function _rentBurdenBaseNote(s) {
    var b = s && s.rentBurdenBase;
    var f = function (n) { return Math.round(n).toLocaleString('en-US'); };
    return b ? 'ACS DP04 GRAPI: share of the ' + f(b.computed) + ' renter households with a computable rent share (of ' + f(b.all) + '; ' + f(b.notComputed) + ' not computed: no income or no cash rent)'
      : 'ACS DP04 GRAPI: share of renter households with a computable rent share (Census leaves out renters with no income or no cash rent)';
  }

  /** Executive-snapshot rows, labelled as the page's stat cards are. */
  /* COHO's 10-year count as the place page's card shows it (hub/hna.js tenYearCard sets window.LabHnaTen[geoid]):
     the downloads print the page's own figures rather than build the count again, so a PDF, workbook or CSV can never
     differ from the card (export check of 31 Dec 2026, paul "build the export fixes"). Null when the card has not been
     drawn on this page; the rows then say so rather than show a different figure. */
  var TEN_PART_LABELS = [['growth', 'For growth'], ['shortToday', 'To ease crowding and low vacancy today (DOLA\u2019s method)'],
    ['wearOut', 'To replace homes that wear out'], ['rentLimits', 'Tax credit rentals whose rent limits may end']];
  function _tenShown(geoid) {
    // The place page builds its downloads in a hidden same-site frame, so the card's count sits on the parent page.
    var pick = function (w) { try { var a = w && w.LabHnaTen, x = a && geoid ? a[String(geoid)] : null; return x && typeof x.total === 'number' ? x : null; } catch (e) { return null; } };
    if (typeof window === 'undefined') return null;
    return pick(window) || (window.parent && window.parent !== window ? pick(window.parent) : null);
  }
  function _tenRounding(x) {
    return x.rounded ? 'Rounded as on the page, to ' + (x.rounded === 5 ? 'fives (a town under 200 homes)' : 'tens') + ', with the parts adding to the total.' : 'As on the page.';
  }
  function _tenRows(geoid) {
    var x = _tenShown(geoid), from = x ? x.from : 2026, to = x ? x.to : 2036, head = 'Homes needed, ' + from + ' to ' + to + ' (COHO\u2019s 10-year count)';
    if (!x) return { head: head, rows: [{ label: 'Total, ' + from + ' to ' + to, value: null, note: 'Not in this file: the place page had not drawn its 10-year count when the file was made. Open the place page\u2019s Overview and download again.' }] };
    var rows = [{ label: 'Total, ' + from + ' to ' + to, value: x.total, note: 'Growth, today\u2019s shortage, homes that wear out and tax credit rent limits that may end (State Demography Office forecast, 2025; Census ACS 2020\u20132024; COHO estimate). ' + _tenRounding(x) }];
    TEN_PART_LABELS.forEach(function (p) {
      if (x.parts[p[0]] == null) return;
      rows.push({ label: p[1], value: x.parts[p[0]], note: p[0] === 'growth' && x.decline ? 'None: the forecast has fewer households in ' + to + ' than today.' : '' });
    });
    rows.push({ label: 'Of the total: rentals', value: x.renter, note: '' });
    rows.push({ label: 'Of the total: owner homes', value: x.owner, note: '' });
    if (x.missing && x.missing.length) rows.push({ label: 'Not counted', value: null, note: 'Its file did not load on the page: ' + x.missing.join(', ') + '.' });
    return { head: head, rows: rows };
  }

  function _snapshotRows(d) {
    var s = (d && d.snapshot) || {};
    var hs = (d && d.housingStock) || {};
    return [
      { key: 'population',            label: _cardLabel('statPop', 'Population'),                         value: s.population,            sub: 'ACS DP05 total' },
      { key: 'medianHouseholdIncome', label: _cardLabel('statMhi', 'Median household income'),            value: s.medianHouseholdIncome, sub: 'ACS DP03' },
      { key: 'medianHomeValue',       label: _homeValueKind().label,                                      value: s.medianHomeValue,       sub: _srcOf('statHomeValueSrc', 'Source not shown on the page when exported') },
      { key: 'medianGrossRent',       label: _cardLabel('statRent', 'Median gross rent'),                 value: s.medianGrossRent,       sub: 'Renter-occupied DP04' },
      { key: 'ownerRenterTenure',     label: _cardLabel('statTenure', 'Renter-occupied (tenure)'),        value: s.ownerRenterTenure,     sub: 'DP04 tenure' },
      { key: 'rentBurden30Plus',      label: _cardLabel('statRentBurden', 'Rent burdened (30% or more)'),   value: s.rentBurden30Plus,      sub: _rentBurdenBaseNote(s) },
      { key: 'incomeNeededToBuy',     label: _cardLabel('statIncomeNeed', 'Income needed to buy (est.)'), value: s.incomeNeededToBuy,     sub: 'Implied 30% PITI' },
      { key: 'meanCommute',           label: _cardLabel('statCommute', 'Mean commute time'),              value: s.meanCommute,           sub: 'ACS S0801' },
      { key: 'baselineUnits',         label: _cardLabel('statBaseUnits', 'Current housing units'),        value: hs.baselineUnits,        sub: 'DP04 total' },
    ].map(function (r) {
      var blank = _isBlankText(r.value);
      r.display = blank ? UNAVAILABLE : String(r.value).trim();
      // A blank Census figure says why in the page's words (hub/hna.js whyMissing): the Census publishes none here.
      var census = /^(ACS|DP0|Renter-occupied DP04)/.test(r.sub || '');
      r.reason = blank ? ((r.key === 'baselineUnits' && hs.unavailableReasons && hs.unavailableReasons.baselineUnits)
        || (census ? 'The Census publishes no figure for this place in this survey.' : 'Not shown on the page for this geography when exported.')) : null;
      return r;
    });
  }

  /** AMI-gap rows: numbers kept as numbers, a real 0 kept as 0.
   *
   *  HUD's count comes first: homes short for renters, from CHAS "affordable
   *  and available", quoted from the page's own cards. It is the figure the
   *  HNA tells a reader to cite. The Census rows follow, labelled for what
   *  they are: renter households minus rentals priced for them, which counts
   *  every cheap rental as available. A bare "80% AMI gap: 37" would be read
   *  as 37 homes short. */
  var CENSUS_GAP_NOTE = 'renter households minus rentals priced for them (Census; counts every cheap rental as available; 0 = none short)';
  /* The shown Census rows follow the page's never-falls rule, and say so; the
     file's own value at each band follows as a raw row in the workbook and CSV. */
  var CENSUS_SHORT_NOTE = 'renter households minus rentals priced for them, never lower than the count at a lower income, because homes priced higher cost too much for poorer renters (Census; counts every cheap rental as available; 0 = none short)';
  var CENSUS_RAW_NOTE = 'raw Census difference at this band alone, before the never-falls rule; it can fall as income rises, so it is not the homes-short count';
  var HUD_RAW_NOTE = 'raw HUD count at this band alone, before the never-falls rule; it can fall as income rises, so it is not the homes-short count';
  var HUD_SHORT_NOTE = 'HUD CHAS: renter households at or below this income minus homes affordable and available to them (vacant, or rented by a household at or below it). Not the same count as the rows of homes priced for renters.';
  function _amiGapRows(d, opts) {
    var g = (d && d.amiGap) || {};
    var priceName = g.priceOnly ? g.priceOnly.label : 'Census';
    var priceShortNote = CENSUS_SHORT_NOTE.replace('Census;', priceName + ';');
    var priceRawNote = CENSUS_RAW_NOTE.replace('raw Census difference', 'raw ' + priceName + ' nonnegative shortfall');
    var src = g.source || 'unavailable';
    var reason = src === 'unavailable'
      ? 'No AMI-gap estimate for this geography.'
      : 'Not published by the AMI-gap source (' + src + ') for this geography.';
    var hud = g.hudShort || {};
    var hudVintage = g.hudVintage ? ' ' + g.hudVintage : '';
    var hudReason = src === 'combined'
      ? 'HUD publishes this count per place or county, not for a combined area.'
      : 'HUD CHAS has no affordable-and-available count for this geography.';
    var hudMoe = g.hudShortMoe || {};
    var hudSmall = g.hudShortSmall || {};
    var SMALL_REASON = 'HUD\u2019s sample is too small to give a number: fewer than 50 renter households at this level (HUD CHAS' + hudVintage + ').';
    var whyNot = function (t) { return hudSmall[t] ? SMALL_REASON : hudReason; };
    var hudRows = ['30', '50', '80'].map(function (t) {
      var v = _numOrNull(hud[t]), range = _hudLikelyRange(v, _numOrNull(hudMoe[t]));
      var likely = _hudLikelyText(range);
      return { key: 'hudShort' + t, label: 'Homes short, ≤' + t + '% AMI (HUD CHAS' + hudVintage + ', affordable and available; never lower than the count at a lower income)',
        value: v, display: _unitsDisplay(v), range: range, likely: likely, reason: v === null ? whyNot(t) : null };
    });
    // HUD's own count at each band, before the never-falls rule: workbook and CSV only.
    var hudRaw = g.hudShortRaw || {};
    var hudRawRows = (opts && opts.noRaw) || !['30', '50', '80'].some(function (t) { return _numOrNull(hudRaw[t]) !== null; }) ? [] : ['30', '50', '80'].map(function (t) {
      var v = _numOrNull(hudRaw[t]);
      return { key: 'hudShortRaw' + t, raw: true, label: 'HUD households minus affordable and available homes, ≤' + t + '% AMI (HUD CHAS' + hudVintage + '): ' + HUD_RAW_NOTE,
        value: v, display: _unitsDisplay(v), reason: v === null ? whyNot(t) : null };
    });
    var censusRows = [
      { key: 'housingGapUnits', label: HOUSING_GAP_LABEL, value: _numOrNull(g.housingGapUnits) },
      { key: 'gap30pctUnits',   label: '30% AMI gap',     value: _numOrNull(g.gap30pctUnits) },
      { key: 'gap50pctUnits',   label: '50% AMI gap',     value: _numOrNull(g.gap50pctUnits) },
      { key: 'gap60pctUnits',   label: '60% AMI gap',     value: _numOrNull(g.gap60pctUnits) },
      { key: 'gap80pctUnits',   label: '80% AMI gap',     value: _numOrNull(g.gap80pctUnits) },
    ].map(function (r) {
      if (src === 'combined') {
        var threshold = r.key === 'housingGapUnits' ? '100' : r.key.match(/\d+/)[0];
        r.label = 'Cumulative shortfall through ≤' + threshold + '% AMI (positive band households − units)';
      } else if (r.key !== 'housingGapUnits') {
        r.label = g.neverFalls
          ? 'Homes short, ≤' + r.key.match(/\d+/)[0] + '% AMI (' + priceName + ', price only): ' + priceShortNote
          : r.label + ': ' + CENSUS_GAP_NOTE.replace('Census;', priceName + ';');
      }
      r.display = _unitsDisplay(r.value);
      r.reason = r.value === null ? reason : null;
      return r;
    });
    // The file's own value at each band, labelled as raw; the PDF leaves these
    // out (opts.noRaw) and says where they are.
    var rawRows = (g.raw && !(opts && opts.noRaw)) ? ['30', '50', '60', '80'].map(function (t) {
      var v = _numOrNull(g.raw[t]);
      return { key: 'rawGap' + t + 'pctUnits', raw: true, label: priceName + ' shortfall at this band alone, ≤' + t + '% AMI: ' + priceRawNote,
        value: v, display: _unitsDisplay(v), reason: v === null ? reason : null };
    }) : [];
    return hudRows.concat(hudRawRows, censusRows, rawRows);
  }

  /** HUD's count as the page's cards show it (renderChasAvailableShortfall);
   *  a hidden card or a dash is null, never 0. */
  function _hudShortFromPage() {
    var box = document.getElementById('hnaChasShortfall');
    var out = { '30': null, '50': null, '80': null };
    if (!box || box.hidden) return out;
    Object.keys(out).forEach(function (t) {
      // The cell's data-value, not its text: the text is grouped for the
      // reader's locale and "119.735" would not parse back to the count.
      var el = document.getElementById('statChasShort' + t);
      var raw = el && el.getAttribute ? el.getAttribute('data-value') : null;
      out[t] = raw != null && /^\d+$/.test(raw) ? Number(raw) : null;
    });
    return out;
  }
  /** The 90% margin COHO works out for each band's shown count from HUD's CHAS cell margins (the card's data-moe); null where the card has none. HUD publishes no margin for the shortfall itself. */
  function _hudShortMoeFromPage() {
    var box = document.getElementById('hnaChasShortfall');
    var out = { '30': null, '50': null, '80': null };
    if (!box || box.hidden) return out;
    Object.keys(out).forEach(function (t) {
      var el = document.getElementById('statChasShort' + t);
      var raw = el && el.getAttribute ? el.getAttribute('data-moe') : null;
      out[t] = raw != null && /^\d+$/.test(raw) ? Number(raw) : null;
    });
    return out;
  }
  /** The likely range the place page shows beside HUD's count: the count plus or minus COHO's margin from HUD's CHAS cell margins, each end
   *  rounded to the nearest 10, the low end never below 0. Null without a margin or a shortfall. */
  function _hudLikelyRange(v, moe) {
    if (v === null || moe === null || !(v > 0)) return null;
    var r10 = function (x) { return Math.round(x / 10) * 10; };
    return { lo: Math.max(0, r10(v - moe)), hi: r10(v + moe), moe: Math.max(10, r10(moe)), wide: moe >= v };
  }
  /** paul 30 Dec 2026 (card, "Margin line where range hits 0"): a low end of 0 comes from cutting the margin at zero, not from
   *  evidence, so where the range reaches 0 the download gives the margin, as the place page does. */
  function _hudLikelyText(range) {
    if (!range) return null;
    if (range.lo === 0 && !range.wide) return 'likely under 10\u2013' + _unitsDisplay(range.hi) + ' (COHO estimate from HUD CHAS data, approximate 90% range)';
    return range.lo === 0
      ? 'HUD\u2019s sample here is small: margin about \u00b1' + _unitsDisplay(range.moe) + ' (COHO estimate from HUD CHAS data, approximate 90%), wider than the count'
      : 'likely ' + _unitsDisplay(range.lo) + '\u2013' + _unitsDisplay(range.hi) + ' (COHO estimate from HUD CHAS data, approximate 90% range)';
  }
  /** Bands the card leaves blank because HUD's sample has fewer than 50 renter households (the card's data-small). */
  function _hudShortSmallFromPage() {
    var box = document.getElementById('hnaChasShortfall');
    var out = { '30': false, '50': false, '80': false };
    if (!box || box.hidden) return out;
    Object.keys(out).forEach(function (t) {
      var el = document.getElementById('statChasShort' + t);
      out[t] = !!(el && el.getAttribute && el.getAttribute('data-small') === '1');
    });
    return out;
  }
  /** HUD's own homes_short at each band, before the never-falls rule (the
   *  card's data-raw); null where the card shows none. */
  function _hudShortRawFromPage() {
    var box = document.getElementById('hnaChasShortfall');
    var out = { '30': null, '50': null, '80': null };
    if (!box || box.hidden) return out;
    Object.keys(out).forEach(function (t) {
      var el = document.getElementById('statChasShort' + t);
      var raw = el && el.getAttribute ? el.getAttribute('data-raw') : null;
      out[t] = raw != null && /^\d+$/.test(raw) ? Number(raw) : null;
    });
    return out;
  }

  /** LIHTC / QCT / DDA rows, as the page's cards show them, with the reason
   *  the page gives when one is unavailable. */
  function _lihtcRows(d) {
    var l = (d && d.lihtc) || {};
    return [
      { key: 'projectCount', label: 'LIHTC projects', value: l.projectCount, sub: l.projectCountScope || 'Active compliance', reason: l.lihtcUnavailableReason },
      { key: 'totalUnits',   label: 'LIHTC units',    value: l.totalUnits,   sub: l.totalUnitsScope || 'Affordable',          reason: l.lihtcUnavailableReason },
      { key: 'qctTracts',    label: 'QCT tracts',     value: l.qctTracts,    sub: l.qctScope || 'IRC §42(d)(5)(B)',     reason: l.qctUnavailableReason },
      { key: 'ddaStatus',    label: 'DDA status',     value: l.ddaStatus,    sub: _ddaSub(l.ddaStatus),                      reason: l.ddaUnavailableReason },
    ].map(function (r) {
      var text = _isBlankText(r.value) ? '' : String(r.value).trim();
      var unavailable = text === '' || /^(unavailable|not available)$/i.test(text);
      r.display = unavailable ? UNAVAILABLE : text;
      r.reason = unavailable ? (r.reason || 'Not loaded on the page when exported.') : null;
      return r;
    });
  }

  // Potential location: transit zone (HB26-1065, #1937). Read from the panel
  // as rendered — renderTransitZonePanel draws it from
  // TransitZone.areaSummary, the same summary the recommendation uses — so
  // the export shows the page's figures, rounding and designation note, and
  // an unrendered or unavailable panel exports its reason, never a 0%.
  function _transitZoneFromPanel(geoid) {
    var mount = document.getElementById('hnaTransitZoneContent');
    var state = mount ? mount.getAttribute('data-tz-state') : null;
    // A panel still showing (or loading) another geography is not this
    // report's: its figures would print under this place's name.
    if (mount && state && String(mount.getAttribute('data-tz-geoid') || '') !== String(geoid || '')) {
      return { state: 'other_geography', radiusMiles: null,
        unavailableReason: 'The transit zone panel had not loaded for this geography when exported.' };
    }
    if (state === 'loading') {
      return { state: 'loading', radiusMiles: null,
        unavailableReason: 'The transit zone panel was still loading when exported.' };
    }
    if (state !== 'ok') {
      var shown = mount && state === 'unavailable'
        ? String(mount.textContent || '').replace(/^\s*Unavailable\.\s*/, '').trim() : '';
      return { state: state || 'not_rendered', radiusMiles: null,
        unavailableReason: shown || 'Not loaded on the page when exported.' };
    }
    function tile(key, i) {
      var el = mount.querySelector('[data-tz="' + key + '"]');
      var part = el && el.children[i];
      return part ? String(part.textContent || '').trim() : '';
    }
    var des = mount.querySelector('[data-tz-designation]');
    // The half-mile tile carries its own distance label and the shared
    // straight-line/walking disclosure (TransitZone.qapTodDistance). Every
    // writer below prints that disclosure beside the figure (#1961).
    var halfEl = mount.querySelector('[data-tz="half"]');
    var halfOk = !!(halfEl && halfEl.getAttribute('data-tz-half-state') === 'ok');
    var disc = halfOk ? halfEl.querySelector('[data-tz-disclosure]') : null;
    return {
      state: 'ok',
      radiusMiles: _numOrNull(mount.getAttribute('data-tz-radius')),
      stopsGenerated: mount.getAttribute('data-tz-stops-generated') || null,
      share: tile('share', 0),
      halfMile: halfOk ? tile('half', 0) : '',
      halfMilePlainLabel: halfOk ? (halfEl.getAttribute('data-tz-half-label') || null) : null,
      halfMileDisclosure: disc ? String(disc.textContent || '').trim() : null,
      halfMileReason: halfEl && !halfOk ? tile('half', 1) || null : null,
      nearest: tile('nearest', 0),
      nearestWhat: tile('nearest', 1),
      designation: des ? des.getAttribute('data-tz-designation') : null,
      designationNote: des ? String(des.textContent || '').trim() : '',
      unavailableReason: null
    };
  }

  function _transitZoneRows(d) {
    var t = (d && d.transitZone) || { state: 'not_rendered', unavailableReason: 'Not loaded on the page when exported.' };
    // Distances come from the rendered panel; when it did not render, the
    // label names the measure without a number rather than assuming one.
    var radius = Number.isFinite(t.radiusMiles) && t.radiusMiles > 0 ? t.radiusMiles : null;
    var halfLabel = t.halfMilePlainLabel || null;
    var rows = [
      { key: 'share', label: radius !== null ? 'Share within ' + radius + ' miles of a confirmed transit stop'
          : 'Share within the zone-screen radius of a confirmed transit stop',
        value: t.share, sub: radius !== null ? 'HB26-1065 ' + radius + '-mile screen' : 'HB26-1065 zone screen' },
      { key: 'halfMile', label: halfLabel ? 'Share within ' + halfLabel + ' of a confirmed stop'
          : 'Share within the CHFA QAP transit-oriented distance of a confirmed stop',
        value: t.halfMile, sub: 'CHFA QAP transit-oriented distance',
        disclosure: t.halfMileDisclosure || null, unavailableReason: t.halfMileReason || null },
      { key: 'nearest', label: 'Nearest confirmed stop from the centre', value: t.nearest, sub: t.nearestWhat || '' },
      { key: 'designation', label: 'Zone designation', value: t.designationNote, sub: _sourceWords(TZ_DESIGNATION_WORDS, t.designation), code: t.designation || null },
    ];
    return rows.map(function (r) {
      var text = t.state === 'ok' && !_isBlankText(r.value) ? String(r.value).trim() : '';
      r.display = text === '' ? UNAVAILABLE : text;
      // A blank tile on a rendered panel carries the page's own explanation
      // beside it (e.g. "no confirmed stop found in Colorado data").
      r.reason = text === '' ? ((t.state === 'ok' && (r.unavailableReason || r.sub)) || t.unavailableReason || 'Not shown on the page.') : null;
      // A disclosure travels only with a figure; an unavailable row has none.
      r.disclosure = r.reason ? null : (r.disclosure || null);
      return r;
    });
  }

  // ---------------------------------------------------------------------------
  // buildReportData — collect rendered values from the live DOM
  // ---------------------------------------------------------------------------

  /**
   * Pull a ranking-index entry for the currently-selected geography by
   * matching geoid against window.HNARanking._get().allEntries. Returns
   * null if the ranking module isn't loaded yet — HNA single-jurisdiction
   * page doesn't load it; Compare does.
   */
  function _rankingEntry(geoid) {
    try {
      var st = window.HNARanking && window.HNARanking._get
             ? window.HNARanking._get() : null;
      if (st && st.allEntries) {
        for (var i = 0; i < st.allEntries.length; i++) {
          if (st.allEntries[i].geoid === geoid) return st.allEntries[i];
        }
      }
      /* F210 — direct ranking-index cache fallback. The HNA single-
         jurisdiction page doesn't load the hna-ranking-index module
         (Compare does), so the original code dropped to a CHAS-only
         synthesis (_metricsFromHnaState) that lacks AMI-gap + LEHD
         fields. We pre-fetch ranking-index.json at module init and
         consult it here, so the PDF's AMI gap & employment sections
         populate even on the HNA page. */
      if (_rankingIndexCache) {
        return _rankingIndexCache[geoid] || null;
      }
    } catch (_) {}
    return null;
  }

  /* F210 — Ranking-index cache (HNA page fallback for AMI gap + LEHD).
     Kicked off at module init; resolves to a geoid→entry map. The
     pre-load happens once; subsequent calls reuse the cached map. */
  var _rankingIndexCache = null;
  var _rankingIndexPromise = null;
  function _loadRankingIndex() {
    if (_rankingIndexCache) return Promise.resolve(_rankingIndexCache);
    if (_rankingIndexPromise) return _rankingIndexPromise;
    var _fetcher = (typeof window.safeFetchJSON === 'function')
      ? window.safeFetchJSON
      : function (u) { return fetch(u, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }); };
    _rankingIndexPromise = _fetcher('data/hna/ranking-index.json', { cache: 'no-store' })
      .then(function (j) {
        if (!j) { _rankingIndexCache = null; return null; }
        // Build a geoid-indexed map for O(1) lookup. The source JSON
        // exposes either rankings[] (array of entries) or a flat
        // map keyed by geoid; handle both shapes.
        var rows = Array.isArray(j.rankings) ? j.rankings
                  : (j.rankings && typeof j.rankings === 'object' ? Object.values(j.rankings) : []);
        var map = Object.create(null);
        for (var i = 0; i < rows.length; i++) {
          var r = rows[i];
          if (r && r.geoid) map[r.geoid] = r;
        }
        _rankingIndexCache = map;
        return map;
      })
      .catch(function () { _rankingIndexCache = null; return null; });
    return _rankingIndexPromise;
  }
  // Start the fetch eagerly so it's likely cached by the time the
  // user clicks Export. exportStructuredPdf() also awaits it for
  // safety.
  try { _loadRankingIndex(); } catch (_) { /* non-fatal */ }

  /* Homes short never fall as the income band widens (paul, 25 Nov 2026: one
     rule on every page, as the place pages, ranking and Deal Calculator show
     it). The Census files count everyone at or below each band, and a band
     with more homes than renters lowers the next count, but those homes cost
     too much for the poorer renters below, so their shortfall still stands.
     The shown count at a band is the largest max(0, households - homes) at or
     below it, the 40% and 70% bands of the place or county gap file included
     (the page's Pl.shortNested / Pl.gapMetric). A band whose own count is
     missing stays missing, never 0. The file's own value stays in the export
     as a separate, labelled raw row (CSV downloads keep raw). */
  var _gapFilesCache = null;
  var _gapFilesPromise = null;
  function _loadGapFiles() {
    if (_gapFilesCache) return Promise.resolve(_gapFilesCache);
    if (_gapFilesPromise) return _gapFilesPromise;
    var _fetcher = (typeof window.safeFetchJSON === 'function')
      ? window.safeFetchJSON
      : function (u) { return fetch(u, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }); };
    _gapFilesPromise = Promise.all([
      Promise.resolve(_fetcher('data/co_ami_gap_by_place.json', { cache: 'no-store' })).catch(function () { return null; }),
      Promise.resolve(_fetcher('data/co_ami_gap_by_county.json', { cache: 'no-store' })).catch(function () { return null; }),
      Promise.resolve(_fetcher('data/hna/place-chas.json', { cache: 'no-store' })).catch(function () { return null; })
    ]).then(function (both) {
      _gapFilesCache = { place: both[0] || null, county: both[1] || null, placeChas: both[2] || null };
      return _gapFilesCache;
    }).catch(function () { _gapFilesPromise = null; return null; });
    return _gapFilesPromise;
  }
  try { _loadGapFiles(); } catch (_) { /* non-fatal */ }
  /* Recorded home sales by town and county (data/hna/assessor-sales.json,
     scripts/hna/build_assessor_sales.py): the third home value reading the
     place page shows beside Zillow and the Census median. */
  var _salesCache = null;
  var _salesPromise = null;
  function _loadAssessorSales() {
    if (_salesCache) return Promise.resolve(_salesCache);
    if (_salesPromise) return _salesPromise;
    var _fetcher = (typeof window.safeFetchJSON === 'function')
      ? window.safeFetchJSON
      : function (u) { return fetch(u, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }); };
    _salesPromise = Promise.resolve(_fetcher('data/hna/assessor-sales.json', { cache: 'no-store' }))
      .then(function (j) { _salesCache = j && j.counties ? j : null; return _salesCache; })
      .catch(function () { _salesPromise = null; return null; });
    return _salesPromise;
  }
  /** Resolves once the ranking index, both gap files and the sales file have loaded or failed. */
  function _exportDataReady() {
    return Promise.all([
      Promise.resolve().then(_loadRankingIndex).catch(function () { return null; }),
      Promise.resolve().then(_loadGapFiles).catch(function () { return null; }),
      Promise.resolve().then(_loadAssessorSales).catch(function () { return null; })
    ]);
  }
  /** The gap record and its sign for a 7-digit place or 5-digit county, or null. */
  function _gapRecordFor(geoid, files) {
    var g = String(geoid || '');
    files = files || _gapFilesCache || {};
    var pf = files.place, cf = files.county;
    if (g.length === 7 && pf && pf.places && pf.places[g]) return { rec: pf.places[g], sign: (pf.meta || {}).gap_sign, meta: pf.meta || {} };
    if (g.length === 5 && cf && Array.isArray(cf.counties)) {
      for (var i = 0; i < cf.counties.length; i++) if (cf.counties[i] && cf.counties[i].fips === g) return { rec: cf.counties[i], sign: (cf.meta || {}).gap_sign, meta: cf.meta || {} };
    }
    return null;
  }
  // The legacy record's source code describes its geography, not the dataset now in its tiers.
  // Since December 29 the default 30-80% series is CHAS; the retained _acs series is a separate count.
  function _priceOnlyBasis(gr, source) {
    var rec = gr && gr.rec, meta = (gr && gr.meta) || {};
    if (rec && rec.demand_source === 'chas_renter_by_hamfi') {
      return { id: 'hud-chas-price-only', label: 'HUD CHAS', vintage: meta.chas_vintage || null,
        description: 'HUD CHAS' + (meta.chas_vintage ? ' ' + meta.chas_vintage : '') + ', price only at 30-80% AMI: every rental priced for these households counts, whoever rents it. The 40%, 60% and 70% bands interpolate CHAS groups using the same geography\u2019s ACS shape. The 100% tier adds the Census ACS 80-to-100% step to CHAS at 80%. This is not the affordable-and-available count.' };
    }
    if (rec && (/^acs/.test(rec.demand_source || '') || (!rec.demand_source && (!rec.tier_source || Object.keys(rec.tier_source).length === 0)))) {
      return { id: 'census-acs-price-only', label: 'Census ACS', vintage: meta.acs_year || null,
        description: _sourceWords(AMI_GAP_SOURCE_WORDS, source) + '. Price only: every rental priced for these households counts, whoever rents it.' };
    }
    return { id: 'unverified-price-only', label: 'Source not verified', vintage: null,
      description: 'The price-only source record was unavailable or did not identify its dataset. These counts are not certified as Census ACS or HUD CHAS.' };
  }
  function _chasRecordSource(geoid, fallback) {
    var state = window.HNAState && window.HNAState.state;
    var file = (state && state.placeChas) || (_gapFilesCache && _gapFilesCache.placeChas);
    var rec = file && file.places && file.places[String(geoid)];
    // A generic place bucket cannot establish a tract-allocation method.
    return rec && rec.source ? rec.source : fallback === 'place' ? 'place_method_unverified' : fallback;
  }
  var GAP_REC_BANDS = ['30', '40', '50', '60', '70', '80', '100'];
  var GAP_METRIC_BANDS = [['30', 'ami_gap_30pct'], ['50', 'ami_gap_50pct'], ['60', 'ami_gap_60pct'], ['80', 'ami_gap_80pct']];
  function _recShort(rec, band, sign) {
    var v = _numOrNull(((rec && rec.gap_units_minus_households_le_ami_pct) || {})[band]);
    if (v === null) return null;
    if (sign === 'households_minus_units') return Math.max(0, v);
    if (sign === 'units_minus_households') return Math.max(0, -v);
    return null; // an unknown sign is not guessed
  }
  function _recNested(rec, band, sign) {
    var own = _recShort(rec, band, sign);
    if (own === null) return null;
    GAP_REC_BANDS.forEach(function (b) {
      if (+b < +band) { var s = _recShort(rec, b, sign); if (s !== null && s > own) own = s; }
    });
    return own;
  }
  /** Pure. The shown (never-falls) Census shortfall at 30/50/60/80% AMI from
   *  the metrics record, with the gap file's record when it has one. */
  function _neverFallsCensusShort(metrics, gr) {
    var m = metrics || {}, out = {}, most = null;
    GAP_METRIC_BANDS.forEach(function (p) {
      var own = _numOrNull(m[p[1]]);
      if (own !== null) most = most === null ? own : Math.max(most, own);
      if (own === null) { out[p[0]] = null; return; }
      var v = most;
      if (gr && gr.rec) { var n = _recNested(gr.rec, p[0], gr.sign); if (n !== null && n > v) v = n; }
      out[p[0]] = v;
    });
    return out;
  }

  /**
   * Fallback metrics builder for the HNA single-jurisdiction page where
   * HNARanking isn't loaded. Reads from window.HNAState (the loaded
   * profile + chasData) and computes the same analytics-grade fields
   * the ranking-index would expose.
   */
  /**
   * The ACS period of the profile on the page for `geoid`, read from the
   * profile itself (_acsSeries / _acsYear, set by the controller from the
   * summary file). A combined area says its members' periods.
   */
  function _acsPeriodLabel(series, year) {
    var y = Number(year);
    if (!series || !Number.isFinite(y)) return null;
    return series === 'acs1' ? 'ACS 1-Year ' + y : 'ACS 5-Year ' + (y - 4) + '-' + y;
  }
  function _acsPeriodOf(current, geoid) {
    var none = { label: 'ACS (survey period not recorded for this place)', series: null, year: null };
    if (current && current.geoType === 'regional-comparison') {
      return { label: 'ACS, each member at its own survey period (1-year 2025 or 5-year 2020-2024)', series: 'mixed', year: null };
    }
    if (current && current.geoType === 'combined') {
      var res = current.combinedResult || {};
      var seen = {};
      (res.members || res.memberRows || []).forEach(function (m) {
        var prof = m && (m.profile || m.acsProfile);
        var l = prof && _acsPeriodLabel(prof._acsSeries, prof._acsYear);
        if (l) seen[l] = true;
      });
      var labels = Object.keys(seen);
      if (labels.length === 1) return { label: labels[0], series: null, year: null };
      if (labels.length > 1) return { label: 'ACS, mixed periods across members: ' + labels.join(' and '), series: 'mixed', year: null };
      return { label: 'ACS, each member at its own survey period (1-year 2025 or 5-year 2020-2024)', series: 'mixed', year: null };
    }
    var st = window.HNAState && window.HNAState.state;
    var prof = (current && current.profile) || (st && st.lastProfile) || null;
    if (!prof || (prof._geoid && geoid && String(prof._geoid) !== String(geoid))) return none;
    var label = _acsPeriodLabel(prof._acsSeries, prof._acsYear);
    return label ? { label: label, series: prof._acsSeries, year: Number(prof._acsYear) } : none;
  }

  function _metricsFromHnaState(geoid) {
    try {
      var st = window.HNAState && window.HNAState.state;
      if (!st) return null;
      var prof = st.lastProfile || {};
      var chas = st.chasData || {};
      var contextCounty = st.contextCounty || (geoid && geoid.length === 5 ? geoid : null);
      var county = (chas.counties || chas)[contextCounty] || null;
      var rba = (county && county.renter_hh_by_ami) || null;
      var ownerSum = (county && county.summary) || {};

      // Helper: tier % from CHAS — use canonical cost_burdened_30pct
      function tierPct(td) {
        if (!td) return null;
        var total = +td.total, burdened = +(td.cost_burdened_30pct != null ? td.cost_burdened_30pct : td.cost_burdened);
        if (!total || !Number.isFinite(total) || total <= 0) return null;
        return +((burdened / total) * 100).toFixed(1);
      }

      // Vacancy from DP04_0005E (the actual percentage per ACS spec — fix landed in #857)
      var vacancyRate = null;
      var vacRaw = prof.DP04_0005E;
      var pctRenter = +prof.DP04_0047PE || 0;
      var totalUnits = +prof.DP04_0001E || 0;
      var rentalUnits = (totalUnits && pctRenter) ? Math.round(totalUnits * pctRenter / 100) : 0;
      if (vacRaw != null && rentalUnits >= 50) vacancyRate = Math.min(50, Math.max(0, +vacRaw));

      // Structure composition (5+ MF, 1-unit detached, 2-4 small MF)
      var sfDet = +prof.DP04_0007E || 0;
      var sfAtt = +prof.DP04_0008E || 0;
      var u2 = +prof.DP04_0009E || 0, u3to4 = +prof.DP04_0010E || 0;
      var u5to9 = +prof.DP04_0011E || 0, u10to19 = +prof.DP04_0012E || 0, u20plus = +prof.DP04_0013E || 0;
      var mobile = +prof.DP04_0014E || 0;
      var structTotal = sfDet + sfAtt + u2 + u3to4 + u5to9 + u10to19 + u20plus + mobile;
      var pctMf = structTotal > 0 ? +((u5to9 + u10to19 + u20plus) / structTotal * 100).toFixed(1) : null;
      var pctSf = structTotal > 0 ? +(sfDet / structTotal * 100).toFixed(1) : null;
      var pct24 = structTotal > 0 ? +((u2 + u3to4) / structTotal * 100).toFixed(1) : null;

      // Owner sum from CHAS summary. County CHAS uses `pct_owner_cb30`
      // (decimal); place CHAS uses `owner_cb30_share`. Check both.
      var ownerRaw = ownerSum.pct_owner_cb30 != null
        ? ownerSum.pct_owner_cb30
        : ownerSum.owner_cb30_share;
      var ownerBurden = (ownerRaw != null && Number.isFinite(+ownerRaw))
        ? +((+ownerRaw) * 100).toFixed(1)
        : null;

      return {
        population:           +prof.DP05_0001E || null,
        median_hh_income:     +prof.DP03_0062E || null,
        gross_rent_median:    +prof.DP04_0134E || null,
        pct_renters:          pctRenter || null,
        vacancy_rate:         vacancyRate,
        pct_multifamily:      pctMf,
        pct_sf_detached:      pctSf,
        pct_2to4_units:       pct24,
        pct_burdened_lte30:   rba ? tierPct(rba.lte30) : null,
        pct_burdened_31to50:  rba ? tierPct(rba['31to50']) : null,
        pct_burdened_51to80:  rba ? tierPct(rba['51to80']) : null,
        pct_burdened_81to100: rba ? tierPct(rba['81to100']) : null,
        pct_burdened_100plus: rba ? tierPct(rba['100plus']) : null,
        pct_owner_burdened_30plus: ownerBurden,
        _chas_source: county ? 'county' : 'none',
      };
    } catch (_) { return null; }
  }



  function _metricsFromCombinedResult(result) {
    if (!result || !result.valid) return null;
    var rec = result.pseudoChasRecord || {};
    var summary = rec.summary || {};
    var renter = Number(summary.total_renter_hh || 0);
    var owner = Number(summary.total_owner_hh || 0);
    var total = renter + owner;
    var gap = result.amiGapEntry || {};
    var cumulative = gap.shortfall_households_minus_units_le_ami_pct || {};
    var households = gap.households_le_ami_pct || {};
    function pct(n, d) { return d ? +((Number(n || 0) / d) * 100).toFixed(1) : null; }
    function num(v) { return _numOrNull(v); }
    return {
      population: null,
      median_hh_income: null,
      gross_rent_median: null,
      pct_renters: pct(renter, total),
      pct_cost_burdened: pct(summary.renter_cb30_count, renter),
      pct_burdened_lte30: rec.renter_hh_by_ami && rec.renter_hh_by_ami.lte30 ? pct(rec.renter_hh_by_ami.lte30.cost_burdened_30pct, rec.renter_hh_by_ami.lte30.total) : null,
      pct_burdened_31to50: rec.renter_hh_by_ami && rec.renter_hh_by_ami['31to50'] ? pct(rec.renter_hh_by_ami['31to50'].cost_burdened_30pct, rec.renter_hh_by_ami['31to50'].total) : null,
      pct_burdened_51to80: rec.renter_hh_by_ami && rec.renter_hh_by_ami['51to80'] ? pct(rec.renter_hh_by_ami['51to80'].cost_burdened_30pct, rec.renter_hh_by_ami['51to80'].total) : null,
      pct_burdened_81to100: rec.renter_hh_by_ami && rec.renter_hh_by_ami['81to100'] ? pct(rec.renter_hh_by_ami['81to100'].cost_burdened_30pct, rec.renter_hh_by_ami['81to100'].total) : null,
      pct_burdened_100plus: rec.renter_hh_by_ami && rec.renter_hh_by_ami['100plus'] ? pct(rec.renter_hh_by_ami['100plus'].cost_burdened_30pct, rec.renter_hh_by_ami['100plus'].total) : null,
      pct_owner_burdened_30plus: pct(summary.owner_cb30_count, owner),
      housing_gap_units: result.availability && result.availability.amiGap && result.availability.amiGap.available ? num(cumulative['100']) : null,
      ami_gap_30pct: result.availability && result.availability.amiGap && result.availability.amiGap.available ? num(cumulative['30']) : null,
      ami_gap_50pct: result.availability && result.availability.amiGap && result.availability.amiGap.available ? num(cumulative['50']) : null,
      ami_gap_60pct: result.availability && result.availability.amiGap && result.availability.amiGap.available ? num(cumulative['60']) : null,
      ami_gap_80pct: result.availability && result.availability.amiGap && result.availability.amiGap.available ? num(cumulative['80']) : null,
      missing_ami_tiers: result.availability && result.availability.amiGap && result.availability.amiGap.available ? [] : ['combined-member-missing-ami-gap'],
      _ami_gap_sign: gap.gap_sign,
      _ami_gap_note: 'Combined cumulative shortfall = sum of max(0, band households minus band priced-affordable units) through each AMI threshold. Band counts are differences between adjacent cumulative counts, starting from zero. The housingGapUnits field uses the 100% threshold. These are positive shortfalls, not ranking-index ami_gap values.',
      _chas_source: 'combined',
      _ami_gap_source: result.availability && result.availability.amiGap && result.availability.amiGap.available ? 'combined' : 'unavailable',
      combined_members: result.members || [],
      combined_note: 'Combined screening area metrics are derived from the current combined result object, not ranking-index or stale single-geography state.',
    };
  }

  /**
   * Collects the currently rendered housing-needs assessment values from
   * the DOM AND from the loaded ranking-index entry for the selected
   * geography. The DOM values give exact visual fidelity (formatted
   * strings); the ranking-index values give analytics-grade numerics
   * with explicit data-provenance flags.
   *
   * @returns {object} reportData
   */
  function buildReportData() {
    var geoLabel   = _elText('geoContextPill');
    var geoTypeEl  = document.getElementById('geoType');
    var geoType    = geoTypeEl ? geoTypeEl.value : '';
    var geoSelectEl = document.getElementById('geoSelect');
    var geoid      = geoSelectEl ? geoSelectEl.value : '';
    var current    = window.HNAState && window.HNAState.state && window.HNAState.state.current || null;
    if (current && current.geoType === 'combined') {
      geoType = 'combined';
      geoid = current.geoid || 'combined';
      geoLabel = current.label || geoLabel;
    }

    // Pull the analytics-grade numeric record. Compare page provides
    // HNARanking — use its ranking-index entry. HNA single-jurisdiction
    // page doesn't load that module — fall back to a synthesis from
    // HNAState (the loaded ACS profile + CHAS county aggregate). Both
    // paths produce the same metrics shape so the export rows below
    // work uniformly.
    var combinedResult = current && current.geoType === 'combined' ? current.combinedResult : null;
    var idxRec = combinedResult ? null : _rankingEntry(geoid);
    var m = combinedResult ? (_metricsFromCombinedResult(combinedResult) || {}) : ((idxRec && idxRec.metrics) || _metricsFromHnaState(geoid) || {});
    // The shown Census shortfall follows the page's never-falls rule; the file's own values stay as raw rows.
    var gapRecord = combinedResult ? null : _gapRecordFor(geoid);
    var gapShown = combinedResult ? null : _neverFallsCensusShort(m, gapRecord);
    var chasSource = _chasRecordSource(geoid, m._chas_source || 'unavailable');

    var acsPeriod = _acsPeriodOf(current, geoid);
    var lehdYear = _lehdWacYear(geoid, idxRec ? idxRec.containingCounty : null);
    var lihtcCountText = _elText('statLihtcCount');
    var qctText = _elText('statQctCount');
    var ddaText = _elText('statDdaStatus');
    var lihtcStatus = _elText('lihtcMapStatus');

    return {
      exportedAt:    new Date().toISOString(),
      generatedBy:   'COHO Analytics HNA Export',
      notInThisFile: NOT_IN_FILE.csv,
      disclaimer:    'Screening tool only. Public-data screening output, not a substitute for a CHFA-required market study, professional underwriting, or independent investor analysis. Known limitations are listed on the Methods page (cohoanalytics.com/methods.html).',
      vintages: {
        // The ACS period of the profile the page loaded for this place: 33
        // geographies carry the 2025 1-year, the rest the 2020-2024 5-year.
        // Until 3 Nov 2026 every file said "5-Year 2020-2024", so Mesa's
        // 2025 1-year population (162,845) was labelled as the 5-year
        // (158,601).
        acs:          acsPeriod.label,
        acsSeries:    acsPeriod.series,
        acsYear:      acsPeriod.year,
        chas:         'HUD CHAS 2019-2023',
        lehd:         lehdYear !== null ? 'LEHD LODES WAC ' + lehdYear : 'LEHD LODES WAC (year unavailable: no LEHD data loaded for this geography)',
        lehdYear:     lehdYear,
        dola:         'DOLA SYA 2024',
        fmr:          'HUD FMR FY2027',
        incomeLimits: 'HUD MTSP FY2026 county Income Limits',
        rankingIndex: idxRec && idxRec._metadata && idxRec._metadata.builtAt || null,
        combined: combinedResult ? 'current combined result' : null,
      },
      geography: {
        label:   geoLabel,
        type:    geoType,
        geoid:   geoid,
        members: current && current.geoType === 'combined' ? current.members || [] : [],
        combinedScreeningArea: !!(current && current.geoType === 'combined'),
        containingCounty: idxRec ? idxRec.containingCounty : null,
        region:           idxRec ? idxRec.region : null,
      },
      snapshot: {
        population:            _elText('statPop'),
        medianHouseholdIncome: _elText('statMhi'),
        medianHomeValue:       _elText('statHomeValue'),
        medianGrossRent:       _elText('statRent'),
        ownerRenterTenure:     _elText('statTenure'),
        rentBurden30Plus:      _elText('statRentBurden'),
        incomeNeededToBuy:     _elText('statIncomeNeed'),
        meanCommute:           _elText('statCommute'),
        // Analytics-grade numerics from ranking-index
        populationNumeric:        _numOrNull(m.population),
        medianHhIncomeNumeric:    _numOrNull(m.median_hh_income),
        grossRentMedianNumeric:   _numOrNull(m.gross_rent_median),
        pctRenters:               _numOrNull(m.pct_renters),
        pctCostBurdenedRenters:   _numOrNull(m.pct_cost_burdened),
        // The base of that share (Codex CX-55): renters whose rent share Census can work out, of all renters.
        rentBurdenBase:           _rentBurdenBase(),
      },
      housingStock: {
        baselineUnits:       _elText('statBaseUnits'),
        targetVacancyRate:   _elText('statTargetVac'),
        // Field -> reason, for each projection figure the page left blank.
        unavailableReasons:  (function () {
          var out = {};
          [['baselineUnits', 'statBaseUnits'], ['targetVacancyRate', 'statTargetVac'],
           ['unitsNeeded', 'statUnitsNeed'], ['netMigration', 'statNetMig']].forEach(function (f) {
            if (_isBlankText(_elText(f[1]))) out[f[0]] = _pageFieldReason(f[1]);
          });
          return out;
        })(),
        unitsNeededLabel:    'Net new units needed (negative = fewer than today)',
        unitsNeeded:         _elText('statUnitsNeed'),
        netMigration:        _elText('statNetMig'),
        // Structure-type composition (% of structures) + vacancy
        rentalVacancyRate:   _numOrNull(m.vacancy_rate_pct),
        pctMultifamily:      _numOrNull(m.pct_multifamily),
        pctSfDetached:       _numOrNull(m.pct_sf_detached),
        pct2to4Units:        _numOrNull(m.pct_2to4_units),
        population20yr:      _numOrNull(m.population_projection_20yr),
      },
      chasCostBurden: {
        source:         chasSource,
        sourceLabel:    _chasSourceWords(chasSource, geoType),
        renterPctBurdened: {
          lte30:    _numOrNull(m.pct_burdened_lte30),
          tier31to50: _numOrNull(m.pct_burdened_31to50),
          tier51to80: _numOrNull(m.pct_burdened_51to80),
          tier81to100: _numOrNull(m.pct_burdened_81to100),
          tier100plus: _numOrNull(m.pct_burdened_100plus),
        },
        ownerPctBurdened30Plus: _numOrNull(m.pct_owner_burdened_30plus),
        note: 'CHAS publishes HUD-defined cost-burden rates (≥30% of income on housing) by AMI tier. The source label identifies the selected record\u2019s direct-place, tract-allocation or county method when verified.',
      },
      amiGap: {
        priceOnly:          combinedResult ? null : _priceOnlyBasis(gapRecord, m._ami_gap_source),
        housingGapUnits:    _numOrNull(m.housing_gap_units),
        gap30pctUnits:      gapShown ? gapShown['30'] : _numOrNull(m.ami_gap_30pct),
        gap50pctUnits:      gapShown ? gapShown['50'] : _numOrNull(m.ami_gap_50pct),
        gap60pctUnits:      gapShown ? gapShown['60'] : _numOrNull(m.ami_gap_60pct),
        gap80pctUnits:      gapShown ? gapShown['80'] : _numOrNull(m.ami_gap_80pct),
        // The file's own value at each band, before the never-falls rule (null for a combined area).
        raw: gapShown ? {
          '30': _numOrNull(m.ami_gap_30pct), '50': _numOrNull(m.ami_gap_50pct),
          '60': _numOrNull(m.ami_gap_60pct), '80': _numOrNull(m.ami_gap_80pct)
        } : null,
        neverFalls:         !!gapShown,
        hudShort:           _hudShortFromPage(),
        hudShortRaw:        _hudShortRawFromPage(),
        hudShortMoe:        _hudShortMoeFromPage(),
        hudShortSmall:      _hudShortSmallFromPage(),
        hudVintage:         ((_elText('statChasShort30Src') || '').match(/\d{4}[–-]\d{4}/) || [null])[0],
        missingAmiTiers:    m.missing_ami_tiers || [],
        source:             m._ami_gap_source || 'unavailable',
        sourceLabel:        combinedResult ? _sourceWords(AMI_GAP_SOURCE_WORDS, 'combined') : _priceOnlyBasis(gapRecord, m._ami_gap_source).description,
        gapSign:            m._ami_gap_sign || null,
        note:               m._ami_gap_note || null,
      },
      employment: {
        inCommuters:        _numOrNull(m.in_commuters),
        commuteRatioPct:    _numOrNull(m.commute_ratio),
        source:             m._lehd_source || 'unavailable',  // 'place' | 'county_direct' | 'county_proportional' | 'none'
        sourceLabel:        _sourceWords(LEHD_SOURCE_WORDS, m._lehd_source || 'unavailable'),
      },
      lihtc: {
        projectCount: lihtcCountText,
        totalUnits:   _elText('statLihtcUnits'),
        projectCountScope: _cardSub('statLihtcCount'),
        totalUnitsScope:   _cardSub('statLihtcUnits'),
        qctTracts:    qctText,
        // "in Fruita · 5 in Mesa County" or "county-wide count": the card's
        // own scope note, so a fallback county count is never read as the town's.
        qctScope:     _cardSub('statQctCount'),
        ddaStatus:    ddaText,
        // Why a card reads Unavailable, in the page's own words.
        lihtcUnavailableReason: /unavailable/i.test(lihtcStatus) ? lihtcStatus : null,
        qctUnavailableReason: /^unavailable$/i.test(qctText)
          ? (_overlayReason('layerQct') || 'HUD QCT data did not load, so QCT membership is unknown here.') : null,
        ddaUnavailableReason: /^(unavailable|not available)$/i.test(ddaText)
          ? (_elText('statDdaNote') || _overlayReason('layerDda') || 'HUD DDA data did not load, so DDA status is unknown here.') : null,
      },
      transitZone: _transitZoneFromPanel(geoid),
      dataQuality: idxRec ? {
        approximatedFields:  (idxRec.dataQuality && idxRec.dataQuality.approximated_fields) || [],
        approximationBasis:  (idxRec.dataQuality && idxRec.dataQuality.approximation_basis) || null,
        approximationNote:   _approximationWords({ approximatedFields: (idxRec.dataQuality && idxRec.dataQuality.approximated_fields) || [] }),
        hasIncompleteData:   idxRec.hasIncompleteData || false,
        nullCriticalMetrics: idxRec.nullCriticalMetrics || 0,
      } : null,
      narrative: _elParagraphs('execNarrative').map(function (q) { return (q.head ? q.head + ' ' : '') + q.body; }).join('\n\n'),
      narrativeParts: _elParagraphs('execNarrative'),
    };
  }

  // ---------------------------------------------------------------------------
  // exportPdf — screenshot-based PDF via html2canvas + jsPDF
  // ---------------------------------------------------------------------------

  /**
   * Exports the current HNA report view as a multi-page PDF.
   * Falls back to window.print() if the required libraries are unavailable.
   *
   * @param {string} [filename] - Output filename (default: housing-needs-assessment.pdf)
   * @returns {Promise<void>}
   */
  async function exportPdf(filename) {
    var outFile = filename || _placeFilename(buildReportData(), 'pdf');
    var pdfBtn  = document.getElementById('btnPdf');
    try {
      if (pdfBtn) { pdfBtn.disabled = true; }
      if (!window.html2canvas || !window.jspdf) {
        window.print();
        return;
      }

      _showExportToast('Generating PDF\u2026', 'info');

      var jsPDF = window.jspdf.jsPDF;
      var node  = document.querySelector('main');
      var bg    = getComputedStyle(document.documentElement)
                    .getPropertyValue('--bg').trim() || '#ffffff';

      /* F167 \u2014 PDF distortion fix. Three changes that together stop the
         charts-look-blurry-or-smeared symptom that users have flagged:

         (1) Bump html2canvas scale from 2 \u2192 3. The previous scale=2 was
             halving Chart.js's already-rendered canvas resolution when
             projected onto the letter page, which is why bars and axis
             labels came out fuzzy / jagged.

         (2) Force every Chart.js instance to re-render at the html2canvas
             pixel ratio BEFORE capture. Chart.js draws at the device pixel
             ratio at construction time; if the screen's devicePixelRatio
             was 1 (most external monitors), the charts were captured at 1\u00d7
             and then up-sampled by html2canvas \u2014 that's the actual source
             of the smear. We bump devicePixelRatio inside each chart's
             options + call .resize() so they redraw at 3\u00d7 before the
             screenshot fires.

         (3) Freeze animations during capture (animation:false) so charts
             aren't mid-tween when html2canvas reads pixels. */
      var charts = (window.Chart && Chart.instances)
        ? Object.values(Chart.instances).filter(Boolean) : [];
      var TARGET_DPR = 3;
      var savedAnim = [];
      charts.forEach(function (c) {
        try {
          savedAnim.push({
            chart: c,
            anim: c.options.animation,
            dpr:  c.options.devicePixelRatio,
          });
          // Same as drawChart below: a pending animation would put off the resize and redraw.
          if (typeof c.stop === 'function') c.stop();
          c.options.animation = false;
          c.options.devicePixelRatio = TARGET_DPR;
          c.resize();
          c.update('none');
        } catch (_) {}
      });
      // Give the browser one paint cycle to commit the re-render before
      // html2canvas reads the canvases.
      // A held-back animation frame must not stall the download, so a timer stands in after 500 ms.
      await new Promise(function (r) { requestAnimationFrame(function () { setTimeout(r, 50); }); setTimeout(r, 500); });

      var canvas;
      try {
        canvas = await window.html2canvas(node, {
          scale: TARGET_DPR,
          useCORS: true,
          backgroundColor: bg,
          /* logging: false silences the noisy "Failed to load resource"
             warnings html2canvas emits on every cross-origin tile request
             from the Leaflet basemap; the basemap is correctly
             foreground-blanked by the {backgroundColor: bg} setting so
             those warnings are cosmetic. */
          logging: false,
        });
      } finally {
        // Restore previous animation + dpr so the on-screen charts don't
        // permanently lock at 3\u00d7 DPR (would burn battery on mobile).
        savedAnim.forEach(function (s) {
          try {
            s.chart.options.animation = s.anim;
            s.chart.options.devicePixelRatio = s.dpr;
            s.chart.resize();
          } catch (_) {}
        });
      }

      var imgData = canvas.toDataURL('image/png');
      var pdf     = new jsPDF({ orientation: 'p', unit: 'pt', format: 'letter' });

      var pageW = pdf.internal.pageSize.getWidth();
      var pageH = pdf.internal.pageSize.getHeight();
      var imgW  = pageW;
      var imgH  = canvas.height * (pageW / canvas.width);

      // First page
      pdf.addImage(imgData, 'PNG', 0, 0, imgW, imgH);

      // Additional pages for tall content
      var remaining = imgH - pageH;
      var offset    = 0;
      while (remaining > 0) {
        pdf.addPage();
        offset    += pageH;
        pdf.addImage(imgData, 'PNG', 0, -offset, imgW, imgH);
        remaining -= pageH;
      }

      if (_exportStillCurrent()) pdf.save(outFile);
      _showExportToast('PDF downloaded \u2713');
    } catch (e) {
      console.warn('[HNA] PDF export failed; falling back to print()', e);
      _showExportToast('PDF generation failed \u2014 using print fallback', 'warn');
      window.print();
    } finally {
      if (pdfBtn) { pdfBtn.disabled = false; }
    }
  }

  // ---------------------------------------------------------------------------
  // exportCsv — flat CSV of headline housing metrics
  // ---------------------------------------------------------------------------

  /**
   * Exports key housing metrics for the current geography as a CSV file.
   *
   * @param {object} [reportData] - Pre-built report object (from buildReportData).
   *   If omitted the function calls buildReportData() automatically.
   * @param {string} [filename]   - Output filename (default: housing-needs-assessment.csv)
   */
  // The Sources and About metadata every table download on the site carries
  // (js/components/table-export.js), read from the source inventory. Null
  // when the page has not loaded that component.
  // The sources behind the summary's own figures (the snapshot cards and the AMI gap); the rest belong to the chapters.
  var SUMMARY_SOURCES = { 'hna-county-profiles': true, 'hna-ranking-index': true, 'hud-chas-co': true, 'co-ami-gap-county': true,
    'hud-income-limits': true, 'home-value-cascade': true, 'lehd-wac': true, 'dola-sya': true, 'hna-projections': true };
  function _describeReport(d, free) {
    var TX = window.TableExport;
    var reports = window.TableExportRegistry && window.TableExportRegistry.reports;
    var entry = reports && reports['hna-report'];
    if (!TX || typeof TX.describe !== 'function' || !entry) return null;
    var geo = d.geography || {};
    return TX.describe({
      title: _viewTitle(free ? entry.title + ': summary' : entry.title),
      description: free ? 'The free summary for the selected geography: the basics SB24-174 asks for, as figures and tables.' : entry.description,
      sources: free ? entry.sources.filter(function (id) { return SUMMARY_SOURCES[id]; }) : entry.sources,
      notes: entry.notes,
      selection: [
        ['Geography', typeof geo === 'string' ? geo : geo.label],
        ['Geography type', geo.type],
        ['GEOID', geo.geoid],
        ['Containing county', geo.containingCounty]
      ]
    }).catch(function () { return null; });
  }

  function exportCsv(reportData, filename) {
    var d       = reportData || buildReportData();
    var outFile = filename   || _placeFilename(d, 'csv');

    var chas = d.chasCostBurden || {};
    var burden = chas.renterPctBurdened || {};
    var stockReasons = (d.housingStock && d.housingStock.unavailableReasons) || {};
    function stockText(key) {
      var v = d.housingStock && d.housingStock[key];
      if (!_isBlankText(v)) return v;
      return UNAVAILABLE + ': ' + (stockReasons[key] || 'not shown on the page when the file was made.');
    }
    var gap = d.amiGap || {};
    var emp = d.employment || {};
    var dq = d.dataQuality || {};
    var v = d.vintages || {};
    var fmtPct = function (n) { return (n == null) ? '' : (+n).toFixed(1) + '%'; };
    var fmtNum = function (n) { return (n == null) ? '' : (+n).toLocaleString('en-US'); };

    var rows = [
      // \u2500\u2500 Header & meta \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
      ['Field', 'Value'],
      ['Report Type',                   _viewTitle('Housing Needs Assessment')],
      ['Generated By',                  d.generatedBy || ''],
      ['Exported At',                   d.exportedAt || ''],
      ['Disclaimer',                    d.disclaimer || ''],
      ['Not in this file',              d.notInThisFile || ''],
      ['', ''],

      // \u2500\u2500 Geography \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
      ['SECTION', 'Geography'],
      ['Geography Name',                d.geography.label],
      ['Geography Type',                d.geography.type],
      ['GEOID',                         d.geography.geoid],
      ['Containing County',             d.geography.containingCounty || ''],
      ['Region',                        d.geography.region || ''],
      ['', ''],


      // \u2500\u2500 Data vintages \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
      ['SECTION', 'Data Vintages'],
      ['ACS',                           v.acs || ''],
      ['HUD CHAS',                      v.chas || ''],
      ['LEHD WAC',                      v.lehd || ''],
      ['DOLA Population/Households',    v.dola || ''],
      ['HUD FMR',                       v.fmr || ''],
      ['HUD Income Limits',             v.incomeLimits || ''],
      ['', ''],

      // \u2500\u2500 Executive Snapshot (visible page values) \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
      ['SECTION', 'Executive Snapshot'],
      ['Population (displayed)',                 d.snapshot.population],
      ['Median Household Income (displayed)',    d.snapshot.medianHouseholdIncome],
      ['Median Home Value (displayed)',          d.snapshot.medianHomeValue],
      // The home value is a Zillow index for most towns and ACS DP04 for others: the file says which.
      ['Median Home Value source',               _srcOf('statHomeValueSrc', 'Source not shown on the page when exported')],
      ['Median Home Value is',                   _homeValueKind().label],
      ['Median Gross Rent (displayed)',          d.snapshot.medianGrossRent],
      ['Owner / Renter Tenure',                  d.snapshot.ownerRenterTenure],
      ['Rent Burden \u226530% of income',             d.snapshot.rentBurden30Plus],
      ['Income Needed to Buy Median Home',       d.snapshot.incomeNeededToBuy],
      ['Mean Commute Time',                      d.snapshot.meanCommute],
      ['', ''],

      // \u2500\u2500 Analytics-grade numerics from ranking-index \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
      ['SECTION', 'Numeric Metrics (ranking-index)'],
      ['Population',                             fmtNum(d.snapshot.populationNumeric)],
      ['Median HH Income ($)',                   fmtNum(d.snapshot.medianHhIncomeNumeric)],
      ['Median Gross Rent ($)',                  fmtNum(d.snapshot.grossRentMedianNumeric)],
      ['% Renter-Occupied',                      fmtPct(d.snapshot.pctRenters)],
      ['% Renters Cost-Burdened (ACS GRAPI \u226530%), of renters with a computable rent share', fmtPct(d.snapshot.pctCostBurdenedRenters)],
      ['Renter households with a computable rent share (of all renter households)', d.snapshot.rentBurdenBase ? fmtNum(d.snapshot.rentBurdenBase.computed) + ' of ' + fmtNum(d.snapshot.rentBurdenBase.all) + '; ' + fmtNum(d.snapshot.rentBurdenBase.notComputed) + ' not computed' : ''],
      ['', ''],

      // \u2500\u2500 Housing stock composition \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
      ['SECTION', 'Housing Stock'],
      ['Baseline Housing Units',                 stockText('baselineUnits')],
      ['Target Vacancy Rate',                    stockText('targetVacancyRate')],
      ['Rental Vacancy Rate (ACS DP04_0005E)',
        (d.housingStock.rentalVacancyRate == null ? '\u2014 (small-N suppressed)' : fmtPct(d.housingStock.rentalVacancyRate))],
      ['% Multifamily (5+ unit structures)',     fmtPct(d.housingStock.pctMultifamily)],
      ['% Single-Family Detached',               fmtPct(d.housingStock.pctSfDetached)],
      ['% 2-4 Unit Structures',                  fmtPct(d.housingStock.pct2to4Units)],
      ['Net new units needed (negative = fewer than today)', stockText('unitsNeeded')],
      ['Net Migration (20-year)',                stockText('netMigration')],
      ['Projected Population (20-year)',         fmtNum(d.housingStock.population20yr)],
      ['', ''],

      // \u2500\u2500 HUD CHAS Cost Burden (all 5 AMI tiers) \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
      ['SECTION', 'HUD CHAS Cost Burden'],
      ['CHAS Data Source',                       chas.sourceLabel || chas.source || ''],
      ['Renter Cost-Burdened: \u226430% AMI',         fmtPct(burden.lte30)],
      ['Renter Cost-Burdened: 31-50% AMI',       fmtPct(burden.tier31to50)],
      ['Renter Cost-Burdened: 51-80% AMI',       fmtPct(burden.tier51to80)],
      ['Renter Cost-Burdened: 81-100% AMI',      fmtPct(burden.tier81to100)],
      ['Renter Cost-Burdened: >100% AMI',        fmtPct(burden.tier100plus)],
      ['Owner Cost-Burdened (\u226530% of income)',   fmtPct(chas.ownerPctBurdened30Plus)],
      ['CHAS Note',                              chas.note || ''],
      ['', ''],

      // \u2500\u2500 AMI Gap Analysis \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
      ['SECTION', 'AMI Gap Analysis'],
    ].concat(_amiGapRows(d).reduce(function (out, r) {
      out.push([r.label, r.reason ? r.display + ' \u2014 ' + r.reason : r.display]);
      // COHO's likely range or, where it reaches 0, the margin line (paul 30 Dec 2026), on its own row so the value stays a number.
      if (r.likely) out.push(['  How sure (' + r.label.replace(/ \(.*$/, '') + ')', r.likely.charAt(0).toUpperCase() + r.likely.slice(1)]);
      return out;
    }, [])).concat([
      ['Missing AMI Tiers',                      (gap.missingAmiTiers || []).join(', ')],
      ['AMI Gap Source',                         _amiGapSourceLine(gap)],
      ['AMI Gap Source (code)',                  gap.source || ''],
      ['AMI Gap Field Note',                     gap.note || ''],
      ['', ''],

      // \u2500\u2500 LEHD Employment + Commuting \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
      ['SECTION', 'LEHD Employment'],
      ['In-Commuters',                           fmtNum(emp.inCommuters)],
      ['Commute Ratio (inflow / total)',         fmtPct(emp.commuteRatioPct)],
      ['LEHD Source',                            emp.sourceLabel || emp.source || ''],
      ['', ''],

      // \u2500\u2500 LIHTC \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
      ['SECTION', 'LIHTC'],
    ]).concat(_lihtcRows(d).map(function (r) {
      return [r.label, r.reason ? r.display + ' \u2014 ' + r.reason : r.display + (r.sub ? ' (' + r.sub + ')' : '')];
    })).concat([
      ['', ''],
      ['SECTION', 'Potential location: transit zone (HB26-1065)'],
    ]).concat(_transitZoneRows(d).map(function (r) {
      return [r.label, r.reason ? r.display + ' \u2014 ' + r.reason : r.display + (r.disclosure ? ' (' + r.disclosure + ')' : '')];
    })).concat([
      ['', ''],

      // \u2500\u2500 Data Quality flags \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
      ['SECTION', 'Data Quality (ranking index)'],
      ['Ranking index: fields estimated from the county', (dq.approximatedFields || []).join(', ')],
      ['Ranking index: how they were estimated', dq.approximationNote || ''],
      ['Has Incomplete Data',                    String(dq.hasIncompleteData)],
      ['Null Critical Metrics (count)',          String(dq.nullCriticalMetrics)],
    ]);
    // COHO's 10-year count as the page's card shows it, after the geography (paul 31 Dec 2026, "build the export fixes").
    (function () {
      var ten = _tenRows(d.geography && d.geography.geoid), at = 0;
      rows.forEach(function (r, i) { if (!at && r[0] === 'Region') at = i + 2; });
      if (!at) at = rows.length;
      var add = [['SECTION', ten.head]].concat(ten.rows.map(function (r) {
        return [r.label, r.value == null ? UNAVAILABLE + (r.note ? ': ' + r.note : '') : fmtNum(r.value)];
      }), [['', '']]);
      Array.prototype.splice.apply(rows, [at, 0].concat(add));
    })();

    function finish(meta) {
      var all = meta ? rows.concat([['', '']], meta.fieldRows) : rows;
      var text = _toCsv(all);
      // The COHO Analytics brand lines close the file (js/components/coho-brand.js), when it has loaded.
      if (window.CohoBrand) text = window.CohoBrand.csvAppend(text, { title: _viewTitle('Housing Needs Assessment') + (d.geography && d.geography.label ? ': ' + d.geography.label : '') });
      var blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
      _triggerDownload(blob, outFile);
      _showExportToast('CSV downloaded \u2713');
    }
    var pending = _describeReport(d);
    if (pending) return pending.then(finish);
    finish(null);
  }

  // ---------------------------------------------------------------------------
  // exportJson — structured JSON snapshot
  // ---------------------------------------------------------------------------

  /**
   * Exports the full structured report snapshot as a JSON file.
   *
   * @param {object} [reportData] - Pre-built report object (from buildReportData).
   *   If omitted the function calls buildReportData() automatically.
   * @param {string} [filename]   - Output filename (default: housing-needs-assessment.json)
   */
  function exportJson(reportData, filename) {
    var d       = reportData || buildReportData();
    var outFile = filename   || _placeFilename(d, 'json');

    var blob = new Blob(
      [JSON.stringify(d, null, 2)],
      { type: 'application/json' }
    );
    _triggerDownload(blob, outFile);
    _showExportToast('JSON downloaded \u2713');
  }

  /* ─────────────────────────────────────────────────────────────────
     Pictures for the PDF and the workbook (paul, 2 Dec 2026: "no chart
     maps" in the download). Three kinds, each returned as a PNG data URL
     with its size, or null when it cannot be drawn (never a blank box):
       _chartPicture   a Chart.js chart on the page, redrawn at a fixed
                       size so it keeps its shape on the page and its
                       labels are not cut off
       _locatorPicture where the place is: Colorado's counties, its county
                       filled, a town marked at its Census centroid; the
                       same map the place page draws (hub/hna.js locator)
       _gapPicture     renter households and the homes priced for them, by
                       income band, from the Census gap file; the same
                       chart the place page's Overview draws (Pl.gapChart)
     All drawn from this site's own files, so no canvas is tainted.
     ───────────────────────────────────────────────────────────────── */
  var PIC_SCALE = 3;
  var PIC_FONT = 'Helvetica, Arial, sans-serif';
  var PIC_INK = '#1E293B', PIC_MUTED = '#64748B', PIC_LINE = '#CBD5E1';
  var PIC_HOUSEHOLDS = '#C2410C', PIC_HOMES = '#1A8A63';
  var PIC_HOME_FILL = '#4FA597', PIC_HOME_EDGE = '#0B5A50';

  /** True when a canvas has at least one painted (non-transparent) pixel. */
  function _picPainted(canvas) {
    try {
      var w = canvas.width, h = canvas.height;
      if (!w || !h) return false;
      var px = canvas.getContext('2d').getImageData(0, 0, w, h).data;
      for (var i = 3; i < px.length; i += 4 * 7) if (px[i] > 0) return true;
    } catch (_) { return true; } // unreadable: let the caller try
    return false;
  }

  /** A chart on the page, drawn again at cssW x cssH (CSS pixels) at 3x on a canvas of its own, from the
   *  chart's own data and options. The page's chart is not touched: resizing it in place is capped at its
   *  box's width, so a narrow chart came out stretched with its labels cut off. */
  function _chartPicture(canvasId, cssW, cssH) {
    var src = document.getElementById(canvasId);
    var chart = src && window.Chart && Chart.getChart ? Chart.getChart(src) : null;
    if (!chart || !chart.config) return null;
    var holder = document.createElement('div');
    holder.style.cssText = 'position:fixed;left:-20000px;top:0;width:' + cssW + 'px;height:' + cssH + 'px';
    var c = document.createElement('canvas');
    c.width = cssW; c.height = cssH;
    c.style.width = cssW + 'px'; c.style.height = cssH + 'px';
    holder.appendChild(c);
    document.body.appendChild(holder);
    var copy = null, out = null;
    try {
      var data = chart.config.data || {};
      copy = new Chart(c.getContext('2d'), {
        type: chart.config.type,
        data: {
          labels: (data.labels || []).slice(),
          datasets: (data.datasets || []).map(function (ds) {
            var d = Object.assign({}, ds);
            if (Array.isArray(ds.data)) d.data = ds.data.slice();
            return d;
          })
        },
        options: Object.assign({}, chart.config.options, {
          responsive: false, maintainAspectRatio: false, animation: false, devicePixelRatio: PIC_SCALE
        }),
        plugins: (chart.config.plugins || []).slice()
      });
      // Series and slices hidden from the legend live in the chart's runtime state, not its config: carry them
      // over so the picture shows what the page shows (Codex on #3146).
      (copy.data.datasets || []).forEach(function (ds, i) {
        if (typeof chart.isDatasetVisible === 'function' && !chart.isDatasetVisible(i)) copy.setDatasetVisibility(i, false);
      });
      if (typeof chart.getDataVisibility === 'function') {
        (copy.data.labels || []).forEach(function (l, j) {
          if (!chart.getDataVisibility(j) && copy.getDataVisibility(j)) copy.toggleDataVisibility(j);
        });
      }
      copy.update('none');
      if (c.width && c.height && _picPainted(c)) out = { dataUrl: c.toDataURL('image/png'), w: cssW, h: cssH };
    } catch (e) {
      console.warn('[HNA export] chart picture failed for', canvasId, e);
    } finally {
      try { if (copy) copy.destroy(); } catch (_) { /* gone with the holder */ }
      holder.remove();
    }
    return out;
  }

  function _picCanvas(cssW, cssH) {
    var c = document.createElement('canvas');
    c.width = Math.round(cssW * PIC_SCALE);
    c.height = Math.round(cssH * PIC_SCALE);
    var ctx = c.getContext ? c.getContext('2d') : null;
    // No 2D drawing here (a test page without canvas support): no picture, and the file is made without it.
    if (!ctx || typeof ctx.scale !== 'function' || typeof c.toDataURL !== 'function') throw new Error('no 2D canvas');
    ctx.scale(PIC_SCALE, PIC_SCALE);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, cssW, cssH);
    return { canvas: c, ctx: ctx };
  }

  var _picFiles = {};
  function _picJson(url) {
    if (!_picFiles[url]) {
      var f = (typeof window.safeFetchJSON === 'function')
        ? window.safeFetchJSON
        : function (u) { return fetch(u).then(function (r) { return r.ok ? r.json() : null; }); };
      _picFiles[url] = Promise.resolve().then(function () { return f(url); }).catch(function () { _picFiles[url] = null; return null; });
    }
    return _picFiles[url];
  }

  // Colorado's frame, as hub/map-kit.js draws it: plain equirectangular at 39° N.
  var CO_BOX = { w: -109.06, e: -102.04, s: 36.99, n: 41.01 };
  var CO_ASPECT = (CO_BOX.n - CO_BOX.s) / ((CO_BOX.e - CO_BOX.w) * Math.cos(39 * Math.PI / 180));

  /** Where the place is. geo: { geoid, type, containingCounty }. Null when it cannot be drawn. */
  async function _locatorPicture(geo) {
    try { return await _locatorPictureDraw(geo); } catch (e) { console.warn('[HNA export] locator map left out:', e && e.message); return null; }
  }
  async function _locatorPictureDraw(geo) {
    var geoid = String((geo && geo.geoid) || '');
    var isCounty = geoid.length === 5;
    var cfips = isCounty ? geoid : String((geo && geo.containingCounty) || '');
    if (!/^08\d{3}$/.test(cfips)) return null;
    var both = await Promise.all([_picJson('data/boundaries/counties_co.geojson'), isCounty ? null : _picJson('data/co-place-centroids.json')]);
    var feats = both[0] && both[0].features;
    if (!feats || !feats.length) return null;
    var PAD = 6, MW = 360, MH = Math.round(MW * CO_ASPECT);
    var W = MW + 2 * PAD, H = MH + 2 * PAD;
    var px = function (lon) { return PAD + (lon - CO_BOX.w) / (CO_BOX.e - CO_BOX.w) * MW; };
    var py = function (lat) { return PAD + (CO_BOX.n - lat) / (CO_BOX.n - CO_BOX.s) * MH; };
    var pic = _picCanvas(W, H), ctx = pic.ctx;
    var polys = function (g) { return !g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []; };
    var countyName = null;
    var draw = function (f, home) {
      ctx.beginPath();
      polys(f.geometry).forEach(function (p) {
        p.forEach(function (ring) {
          ring.forEach(function (c, i) { if (i) ctx.lineTo(px(c[0]), py(c[1])); else ctx.moveTo(px(c[0]), py(c[1])); });
          ctx.closePath();
        });
      });
      ctx.fillStyle = home ? PIC_HOME_FILL : '#F1F5F9';
      ctx.fill('evenodd');
      ctx.lineJoin = 'round';
      ctx.lineWidth = home ? 1.6 : 0.8;
      ctx.strokeStyle = home ? PIC_HOME_EDGE : '#94A3B8';
      ctx.stroke();
    };
    feats.forEach(function (f) { if (f.properties.GEOID !== cfips) draw(f, false); });
    feats.forEach(function (f) { if (f.properties.GEOID === cfips) { draw(f, true); countyName = f.properties.NAMELSAD || f.properties.NAME; } });
    if (!countyName) return null;
    if (!isCounty) {
      var cen = both[1] && both[1].byGeoid && both[1].byGeoid[geoid];
      if (cen && Number.isFinite(cen.lng) && Number.isFinite(cen.lat)) {
        var x = px(cen.lng), y = py(cen.lat);
        ctx.beginPath(); ctx.arc(x, y, 11, 0, 2 * Math.PI);
        ctx.strokeStyle = 'rgba(194,65,12,0.45)'; ctx.lineWidth = 3.5; ctx.stroke();
        ctx.beginPath(); ctx.arc(x, y, 6, 0, 2 * Math.PI);
        ctx.fillStyle = PIC_HOUSEHOLDS; ctx.fill();
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2; ctx.stroke();
      }
    }
    return { dataUrl: pic.canvas.toDataURL('image/png'), w: W, h: H, county: countyName };
  }

  function _picNum(v) { return v == null ? '—' : Math.round(v).toLocaleString('en-US'); }
  function _picMoney(v) { return '$' + Math.round(v).toLocaleString('en-US'); }

  /** Renter households and the homes priced for them, by income band, with the finding as its title. */
  function _gapPicture(geoid) {
    try { return _gapPictureDraw(geoid); } catch (e) { console.warn('[HNA export] income band chart left out:', e && e.message); return null; }
  }
  function _gapPictureDraw(geoid) {
    var gr = _gapRecordFor(geoid);
    var rec = gr && gr.rec;
    if (!rec || !rec.households_le_ami_pct || !rec.units_priced_affordable_le_ami_pct) return null;
    var BANDS = GAP_REC_BANDS;
    var num = function (v) { return typeof v === 'number' && isFinite(v) ? v : null; };
    var rows = BANDS.map(function (b, i) {
      var p = BANDS[i - 1];
      var own = function (k) {
        var cur = num(rec[k][b]), prev = p ? num(rec[k][p]) : 0;
        return cur === null || prev === null ? null : cur - prev;
      };
      var rent = rec.affordable_rent_monthly || {};
      return {
        band: b, from: p || null, households: own('households_le_ami_pct'), homes: own('units_priced_affordable_le_ami_pct'),
        rent: num(rent[b]), fromRent: p ? num(rent[p]) : null,
        cumHouseholds: num(rec.households_le_ami_pct[b]), cumHomes: num(rec.units_priced_affordable_le_ami_pct[b])
      };
    });
    if (!rows.some(function (r) { return r.households !== null || r.homes !== null; })) return null;
    var max = Math.max.apply(null, rows.map(function (r) { return Math.max(r.households || 0, r.homes || 0); })) || 1;
    var W = 760, TOP = 34, ROW = 44, LABEL_W = 210, VALUE_W = 64;
    var H = TOP + rows.length * ROW + 6;
    var pic = _picCanvas(W, H), ctx = pic.ctx;
    ctx.textBaseline = 'middle';
    // Legend
    ctx.font = '13px ' + PIC_FONT;
    ctx.fillStyle = PIC_HOUSEHOLDS; ctx.fillRect(0, 9, 14, 14);
    ctx.fillStyle = PIC_INK; ctx.fillText('Renter households in the band', 20, 16);
    var lx = 20 + ctx.measureText('Renter households in the band').width + 24;
    ctx.fillStyle = PIC_HOMES; ctx.fillRect(lx, 9, 14, 14);
    ctx.fillStyle = PIC_INK; ctx.fillText('Homes priced for the band', lx + 20, 16);
    var barMax = W - LABEL_W - VALUE_W;
    rows.forEach(function (r, i) {
      var y = TOP + i * ROW;
      ctx.strokeStyle = PIC_LINE; ctx.lineWidth = 0.6;
      ctx.beginPath(); ctx.moveTo(0, y - 1); ctx.lineTo(W, y - 1); ctx.stroke();
      ctx.fillStyle = PIC_INK; ctx.font = 'bold 13px ' + PIC_FONT;
      ctx.fillText(r.from == null ? 'Up to ' + r.band + '% AMI' : r.from + '–' + r.band + '% AMI', 0, y + 11);
      ctx.fillStyle = PIC_MUTED; ctx.font = '11px ' + PIC_FONT;
      if (r.rent !== null) ctx.fillText('Rent ' + (r.fromRent === null ? 'up to ' + _picMoney(r.rent) : _picMoney(r.fromRent + 1) + '–' + _picMoney(r.rent)), 0, y + 25);
      if (r.cumHouseholds !== null && r.cumHomes !== null) ctx.fillText('At or below: ' + _picNum(r.cumHouseholds) + ' renters, ' + _picNum(r.cumHomes) + ' homes', 0, y + 38);
      [[r.households, PIC_HOUSEHOLDS, 6], [r.homes, PIC_HOMES, 24]].forEach(function (b) {
        var v = b[0], w = v === null ? 0 : Math.max(Math.max(v, 0) / max * barMax, v > 0 ? 2 : 0);
        ctx.fillStyle = b[1]; ctx.fillRect(LABEL_W, y + b[2], w, 14);
        ctx.fillStyle = PIC_INK; ctx.font = '12px ' + PIC_FONT;
        ctx.fillText(v === null ? 'not published' : _picNum(v), LABEL_W + w + 6, y + b[2] + 7);
      });
    });
    // The finding, in the page's own words (hub/places.js gapChart).
    var first = rows[0], lead = null;
    var name = String(rec.place_name || rec.county_name || 'This place').replace(/ (town|city|CDP)$/, '');
    if (first && first.households > 0 && first.homes !== null) {
      var short = first.households - first.homes, ratio = first.homes / first.households * 10;
      var cRec = null;
      if (String(geoid).length === 7 && rec.containing_county_fips) {
        var cg = _gapRecordFor(rec.containing_county_fips);
        cRec = cg && cg.rec;
      }
      var cH = cRec && cRec.households_le_ami_pct ? num(cRec.households_le_ami_pct['30']) : null;
      var cU = cRec && cRec.units_priced_affordable_le_ami_pct ? num(cRec.units_priced_affordable_le_ami_pct['30']) : null;
      var cr = cH > 0 && cU !== null ? (cU / cH * 10).toFixed(1) : null;
      lead = 'On price alone (Census), ' + name + (short > 0
        ? ' has ' + _picNum(short) + ' more renter household' + (short === 1 ? '' : 's') + ' at or below 30% AMI than homes priced for them'
        : ' has as many homes priced for renters at or below 30% AMI as such renters')
        + ': ' + ratio.toFixed(1) + ' homes for every 10' + (cr !== null ? ' (' + (cRec.county_name || 'county') + ': ' + cr + ')' : '') + '.';
    }
    var f = _gapFilesCache && (String(geoid).length === 5 ? _gapFilesCache.county : _gapFilesCache.place);
    var m = (f && f.meta) || {};
    var acs = m.acs_year ? 'Census ACS ' + (Number(m.acs_year) - 4) + '–' + m.acs_year : 'Census ACS 5-year';
    var hud = m.hud_income_limits_year ? 'HUD FY' + m.hud_income_limits_year + ' income limits' : 'HUD income limits';
    // On HUD CHAS (since 29 Dec 2026, HA #3552): 30-80% are CHAS counts of renters and of homes rented or vacant
    // for rent, each household held to its own size's limit; 100% adds the Census step from 80%. The rents shown
    // stay the FY four-person figures, for reference only (Codex on #3552).
    // The record's own source first: one record can fall back to ACS in a CHAS file (Codex on #3552).
    var onChas = (rec.demand_source || m.demand_source) === 'chas_renter_by_hamfi';
    if (lead && onChas) lead = lead.replace('On price alone (Census), ', 'On price alone (HUD CHAS), ');
    return {
      dataUrl: pic.canvas.toDataURL('image/png'), w: W, h: H, lead: lead,
      title: 'Renter households and the homes priced for them, by income' + (name ? ', ' + name : ''),
      note: onChas
        ? 'Each row is one income band. From 30% to 80%, HUD CHAS counts renters at or below each income limit for their own household size, and homes rented or vacant for rent whose rent fits that limit; 81% to 100% is the Census count’s own step. Renters with higher incomes can also rent these homes, so more homes than renters in a band does not mean spare homes. The rents shown are the ' + (m.hud_income_limits_year ? 'FY' + m.hud_income_limits_year + ' ' : '') + 'four-person figures, for reference; CHAS did not count homes against them.'
        : 'Each row is one income band. A home is priced for a band when its gross rent is no more than 30% of the band’s income limit; renters with higher incomes can also rent it. Every home counted here is already rented, so more homes than renters in a band does not mean spare homes.',
      source: onChas
        ? 'HUD CHAS ' + (m.chas_vintage || '2019–2023').replace('-', '–') + ' (30–80% AMI) · ' + acs + ' (B25118, B25063) step from 80% to 100% · ' + hud
        : acs + ' (B25118) · ' + hud
    };
  }

  /* ─────────────────────────────────────────────────────────────────
     F173 — exportStructuredPdf — narrative-style PDF builder.

     Replaces the html2canvas full-page screenshot approach with a
     structured jsPDF document modeled on the New Castle deliverable
     (8 sections, headline stat cards, embedded chart images, narrative
     paragraphs, methodology footer). Works for any selected geography
     by pulling values from buildReportData() + the live Chart.js
     canvases. The old screenshot-based exportPdf remains as an
     emergency fallback when jsPDF isn't available.

     Layout strategy:
       - US Letter portrait, 0.6" margins
       - Section header (12pt bold accent) + subhead/narrative (10pt)
       - Stat grid: 3 columns × N rows of label+value cards
       - Chart image: live Chart.js canvas at 3× DPR, scaled to content width
       - Methodology table at the end with vintage + source
     ───────────────────────────────────────────────────────────────── */
  /* County PDFs lead with the screen's ten-year headline (release check, 2 Dec 2026, finding 3). The county
     place page opens "Five things to know" with two sentences (lab site/place-brief.js): the homes needed from
     2026 to 2036 and the matched minimum short at 30% AMI. The PDF opened with the 20-year figure and the Census
     and HUD counts instead, so the two led with different numbers. These are the same two sentences, built the
     same way from the same files. No figure is new: the 20-year figure and both counts stay in their sections. */
  // The town's lead sentence, from the figures its card shows (window.LabHnaTen); null when the card is not drawn.
  function _placeTenLead(geoid, label) {
    var x = /^\d{7}$/.test(String(geoid || '')) ? _tenShown(geoid) : null;
    if (!x) return null;
    var num = function (n) { return Math.round(n).toLocaleString('en-US'); }, short = String(label || geoid), bits = [];
    if (!x.decline && x.parts.growth != null) bits.push(num(x.parts.growth) + ' for new households');
    if (x.parts.shortToday != null) bits.push(num(x.parts.shortToday) + ' to ease crowding and low vacancy today');
    if (x.parts.wearOut != null) bits.push(num(x.parts.wearOut) + ' to replace homes that wear out');
    if (x.parts.rentLimits) bits.push(num(x.parts.rentLimits) + ' tax credit rentals whose rent limits may end');
    var parts = bits.length > 1 ? bits.slice(0, -1).join(', ') + ' and ' + bits[bits.length - 1] : bits.join('');
    var src = ' (State Demography Office forecast, 2025; Census ACS 2020\u20132024; COHO estimate; ' + _tenRounding(x).replace(/\.$/, '').replace(/^R/, 'r') + '.)';
    return x.decline
      ? { kind: '', head: short + '\u2019s forecast has fewer households in ' + x.to + ' than today, so growth adds no homes.', body: 'About ' + num(x.total) + ' are still needed from ' + x.from + ' to ' + x.to + ': ' + parts + '.' + src }
      : { kind: '', head: short + ' needs about ' + num(x.total) + ' more homes from ' + x.from + ' to ' + x.to + '.', body: parts + '. About ' + num(x.renter) + ' are rentals and ' + num(x.owner) + ' owner homes.' + src };
  }
  async function _countyLead(geoid, label) {
    var g = String(geoid || '');
    if (!/^\d{5}$/.test(g)) return [];
    var get = function (u) {
      return fetch(u, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    };
    // The complete 10-year count (Codex P1, HA #3391) needs the shared engine hub/hna-dola.js, which the place page
    // loads; a page without it loads it here, so the PDF and the page count the same way.
    var dola = function () {
      if (typeof window === 'undefined') return Promise.resolve(null);
      if (window.LabHnaDola && window.LabHnaDola.tenYear) return Promise.resolve(window.LabHnaDola);
      return new Promise(function (res) {
        var s = document.createElement('script'); s.src = 'hub/hna-dola.js';
        s.onload = function () { res(window.LabHnaDola && window.LabHnaDola.tenYear ? window.LabHnaDola : null); };
        s.onerror = function () { res(null); }; document.head.appendChild(s);
        setTimeout(function () { res(window.LabHnaDola && window.LabHnaDola.tenYear ? window.LabHnaDola : null); }, 8000);
      });
    };
    var got = await Promise.all([get('data/hna/projections/' + g + '.json'), get('data/hna/summary/' + g + '.json'), _loadGapFiles(),
      get('data/hna/vacancy-status.json'), get('data/hna/chas_affordability_gap.json'), get('data/hna/lihtc/' + g + '.json'), dola(), get('data/hna/permits.json'), get('data/hna/sdo-household-check.json'),
      get('data/market/chfa_apartment_survey_co.json'), get('data/hna/recent-mover-tenure.json'), get('data/hna/ownership-need.json')]);
    var proj = got[0], summ = got[1], gr = _gapRecordFor(g, got[2] || undefined);
    var fin = function (x) { return typeof x === 'number' && isFinite(x); };
    var num = function (n) { return fin(n) ? Math.round(n).toLocaleString('en-US') : '—'; };
    var money = function (n) { return fin(n) ? '$' + Math.round(n).toLocaleString('en-US') : '—'; };
    var about = function (n) { if (!fin(n)) return '—'; var r = Math.abs(n) >= 1000 ? 100 : 10; return num(Math.round(n / r) * r); };
    var short = String(label || g);
    var out = [];
    var hn = (proj && proj.housing_need) || {}, ys = (proj && proj.years) || [];
    var at = function (xs, y) { var i = ys.indexOf(y); return i > -1 && xs ? xs[i] : null; };
    var diff = function (xs) { var a = at(xs, 2026), b = at(xs, 2036); return fin(a) && fin(b) ? b - a : null; };
    var grow10 = diff(hn.incremental_units_needed_dola), lost10 = diff((hn.replacement || {}).cumulative_units);
    var need10 = grow10 == null ? null : grow10 + (lost10 > 0 ? lost10 : 0);
    var acs = (summ && summ.acsProfile) || {};
    var ownShare = hn.tenure_split && fin(hn.tenure_split.owner_share) ? hn.tenure_split.owner_share : (acs.DP04_0046PE != null && fin(Number(acs.DP04_0046PE)) ? Number(acs.DP04_0046PE) / 100 : null);
    var noRep = lost10 == null ? ' The replacement estimate is not published for ' + short + ', so this counts growth only.' : '';
    // The same four-part count as the place page's summary (hub/place-brief.js): growth, today's shortage, homes that
    // wear out and tax credit rent limits that may end, each split into rentals and owner homes its own way.
    var D = got[6], ts = hn.tenure_split || {}, T = null;
    if (D && grow10 != null) {
      var vacF = got[3], chasF = got[4], lih = got[5];
      // Today's shortage is carried to 2026 with the county's 2024–2025 permits, as on the page (hub/place-brief.js).
      var pf = got[7], permits = pf && pf.years && pf.counties && pf.counties[g] ? { years: pf.years, units: pf.counties[g].units_total } : null;
      // Permits count at the resident share of new homes, and the 2025→2026 seam step is skipped, as on the page.
      var sc = got[8] && got[8].counties ? got[8].counties[g] || null : null;
      // The carry's check, movers' rates and price class come from the same files and functions as the page
      // (hub/place-brief.js: D.carryCheck, recent-mover-tenure.json, ownership-need.json), so the PDF and the
      // summary give one count (Codex, HA #3582).
      var hs = sc && sc.households, hh = null;
      if (hs && hs.years) { hh = {}; hs.years.forEach(function (y, i) { if (y <= hs.last_estimate_year) hh[y] = hs.values[i]; }); }
      var check = sc ? (D.carryCheck ? D.carryCheck(sc, hh, got[9] || null, g, null)
        : { residentShare: sc.new_homes ? sc.new_homes.resident_share : null, lastEstimate: sc.households ? sc.households.last_estimate_year : null }) : null;
      var mv = got[10] && got[10].counties && got[10].counties[g] ? got[10].counties[g].owner_share_used : null;
      var own = got[11] && got[11].records ? got[11].records[g] || null : null;
      T = D.tenYear({ series: ts.incremental_units_needed_tenure_adjusted, baseYear: proj && proj.baseYear, replacement: (hn.replacement || {}).cumulative_units,
        ownerShare: ts.owner_share, profile: acs, vac: vacF && vacF.geographies ? vacF.geographies[g] || null : null,
        chas: chasF && chasF.counties ? chasF.counties[g] || null : null,
        credits: lih && lih.features ? D.rentLimitsEnding(lih.features, null, 2026, 2036) : null, permits: permits, check: check, from: 2026, to: 2036,
        movers: mv, pricedOut: !!own && own.affordability_classification === 'priced-out' });
      if (T && !T.parts.growth) T = null;
    }
    if (T) {
      var P = T.parts, bits = [];
      if (!P.growth.decline) bits.push(num(P.growth.total) + ' for new households');
      // Same words as the county Summary (lab #621, figure check fix 2): DOLA's crowding and vacancy count is not HUD's shortfall.
      if (P.shortToday) bits.push(num(P.shortToday.total) + ' to ease crowding and low vacancy today');
      if (P.wearOut) bits.push(num(P.wearOut.total) + ' to replace homes that wear out');
      if (P.rentLimits && P.rentLimits.total > 0) bits.push(num(P.rentLimits.total) + ' tax credit rentals whose rent limits may end');
      var parts = bits.length > 1 ? bits.slice(0, -1).join(', ') + ' and ' + bits[bits.length - 1] : bits.join('');
      var miss = { growth: 'growth', shortToday: 'today’s shortage', wearOut: 'homes that wear out', rentLimits: 'tax credit rent limits that may end' };
      var missTxt = T.missing.length ? ' Not counted, because its file did not load: ' + T.missing.map(function (k) { return miss[k]; }).join(', ') + '.' : '';
      out.push(P.growth.decline
        ? { kind: '', head: short + '’s forecast has fewer households in 2036 than today, so growth adds no homes.',
            body: 'About ' + about(T.total) + ' are still needed from 2026 to 2036: ' + parts + '.' + missTxt + ' (State Demography Office forecast, 2025; Census ACS 2020–2024; COHO estimate.)' }
        : { kind: '', head: short + ' needs about ' + about(T.total) + ' more homes from 2026 to 2036.',
            body: parts + '. About ' + about(T.renter) + ' are rentals and ' + about(T.owner) + ' owner homes.' + missTxt + ' (State Demography Office forecast, 2025; Census ACS 2020–2024; COHO estimate.)' });
    } else if (grow10 != null) {
      out.push(grow10 < 0
        ? { kind: '', head: short + '’s forecast has fewer households in 2036 than today, so growth adds no homes.',
            body: (lost10 != null ? 'About ' + about(lost10) + ' homes will still need replacing as they wear out' : noRep.trim()) + ' (State Demography Office forecast, 2025; COHO estimate).' }
        : { kind: '', head: short + ' needs about ' + about(need10) + ' more homes from 2026 to 2036 for growth and homes that wear out.',
            body: 'Today’s shortage and tax credit rent limits that may end are not in this figure, because the counting file did not load; the place page adds them. ' + num(grow10) + ' for new households' + (lost10 != null ? ' and ' + num(lost10) + ' to replace homes that wear out.' : '.' + noRep) +
              (ownShare != null ? ' If new households own and rent as today’s do, that is about ' + about(need10 * ownShare) + ' owner homes and ' + about(need10 * (1 - ownShare)) + ' rental homes.' : '') +
              ' (State Demography Office forecast, 2025; COHO estimate.)' });
    }
    var gp = (gr && gr.rec) || {};
    var le30 = (gp.households_le_ami_pct || {})['30'], homes30 = (gp.units_priced_affordable_le_ami_pct || {})['30'], rent30 = (gp.affordable_rent_monthly || {})['30'];
    var mm = (gp.min_shortfall_matched_le_ami_pct || {})['30'], short30 = fin(mm) && mm >= 0 ? mm : null;
    var ami = gp.ami_4person;
    // On HUD CHAS (HA #3552): the counts are CHAS 2019-2023, homes include vacant for rent, the dollar figure is the
    // FY four-person rent for reference, and the allowance is CHAS's homes not split by rent: homes lacking a complete
    // kitchen or plumbing, kept as renter_units_unsplit_chas, not no-cash-rent homes (Codex on #3552).
    var gfs = got[2] || _gapFilesCache || {};
    var gm = ((String(g).length === 5 ? gfs.county : gfs.place) || {}).meta || {};
    var gChas = (gp.demand_source || gm.demand_source) === 'chas_renter_by_hamfi';
    var noCash = gChas && gp.renter_units_unsplit_chas != null ? gp.renter_units_unsplit_chas : gp.renter_units_no_cash_rent;
    var gSrc = gChas ? '(HUD CHAS ' + String(gm.chas_vintage || '2019–2023').replace('-', '–') + ', each household at its own size’s limit)'
      : '(Census ACS 2020–2024; HUD FY2026 income limits)';
    var rentWords = gChas ? ', about ' + money(rent30) + ' a month or less at the four-person limit' : ', ' + money(rent30) + ' a month or less';
    var homeWords = gChas ? ' homes, rented or vacant for rent,' : ' homes';
    var cashWords = gChas ? ' homes lacking a complete kitchen or plumbing, which CHAS does not split by rent' : ' homes rented for no cash rent';
    if (short30 != null && le30 != null && homes30 != null) {
      out.push(short30 > 0
        ? { kind: '', head: 'The deepest shortage is for the lowest-income renters.',
            body: num(le30) + ' renter households earn 30% of area median income or less (about ' + money(ami * 0.3) + ' a year for a family of four). Only ' + num(homes30) + homeWords + ' rent for what they can pay' + rentWords + '. Even if all of them' +
              (noCash > 0 ? ', and the ' + num(noCash) + cashWords + ',' : '') + ' went to these households, at least ' + num(short30) + ' would be short ' + gSrc + '.' }
        : { kind: '', head: 'At 30% of area median income, the count finds no minimum shortfall, which does not mean no need.',
            body: num(le30) + ' renter households earn 30% of area median income or less. ' + num(homes30) + homeWords + ' rent for what they can pay' + rentWords +
              (noCash > 0 ? ', and ' + num(noCash) + ' more are' + (gChas ? ' homes lacking a complete kitchen or plumbing, which CHAS does not split by rent' : ' rented for no cash rent') + ': ' + num(homes30 + noCash) + ' homes in all' : '') +
              '. That makes the shortfall at least zero, a lower bound: those homes may be rented by higher earners or not open to these households, so it does not show that every household can get a home it can afford ' + gSrc + '.' });
    }
    return out;
  }
  /* The free summary's SB24-174 basics: rows, from the place page's payload
   * (hub/hna.js BASICS: DOLA's Tables 1 to 4, jobs by pay, the law's check and
   * Prop 123 status) and this page's commuting figures. One list feeds the PDF
   * and the workbook, so the two files say the same thing. */
  function _fmtN(x) { return x == null || !Number.isFinite(Number(x)) ? UNAVAILABLE : Math.round(Number(x)).toLocaleString('en-US'); }
  function _summaryBasicsSections(b, d) {
    var out = [];
    var emp = (d && d.employment) || {};
    if (!b) {
      out.push({ title: 'SB24-174 basics', note: 'The SB24-174 tables did not load on the place page, so they are not in this file. They are on the place page under State check.', rows: [] });
      return out;
    }
    var both = function (t) { return t ? t.rows.map(function (r) { return { label: r.label, value: 'Owner ' + _fmtN(r.owner) + ' · Renter ' + _fmtN(r.renter) + ' · Total ' + _fmtN(r.total) }; })
      .concat([{ label: 'All incomes', value: 'Owner ' + _fmtN(t.owner) + ' · Renter ' + _fmtN(t.renter) + ' · Total ' + _fmtN(t.total) }]) : []; };
    var cu = b.catchUp, ku = b.keepUp, ac = b.accessible;
    var thin = b.tooSmall ? 'Fewer than 250 households: DOLA\u2019s tables are built for the county.' : 'The files for this place are too thin to build this table.';
    out.push({ title: 'Homes needed, DOLA\u2019s way (Tables 1 to 4)', note: (cu && ku ? 'About ' + _fmtN(cu.total + ku.total) + ' homes by the end of ' + String(b.years).slice(-4) + ': ' + _fmtN(cu.total) + ' to ease today\u2019s shortage and ' + _fmtN(ku.total) + ' to keep up with growth.' : thin) + (b.status ? ' ' + b.status : ''), rows: [] });
    // The measured vacancy rates beside the 5% and 2% targets (Codex P2 on #3144): the stock section points here.
    var pct = function (x) { return x == null || !Number.isFinite(Number(x)) ? UNAVAILABLE + ': not published for this place' : (Number(x) * 100).toFixed(1) + '%'; };
    var vac = cu && cu.parts ? [
      { label: 'Rental vacancy now, without seasonal homes (target 5%)', value: pct(cu.parts.rentVacNow) },
      { label: 'Owner vacancy now, without seasonal homes (target 2%)', value: pct(cu.parts.ownVacNow) },
      { label: 'Homes for rent, vacant', value: _fmtN(cu.parts.forRent) },
      { label: 'Homes for sale only, vacant', value: _fmtN(cu.parts.forSale) }] : [];
    out.push({ title: 'Table 1 · Existing shortage (catch-up)', note: cu ? 'One home per two crowded homes, plus homes to bring rental vacancy to 5% and owner vacancy to 2% (ACS DP04, B25004).' : thin, rows: both(cu).concat(vac) });
    out.push({ title: 'Table 2 · Next 10 years, ' + b.years + ' (keep-up)', note: ku ? (ku.parts && ku.parts.decline ? 'The forecast falls by about ' + _fmtN(ku.parts.decline) + ' homes, so no homes are counted for growth.' : 'State Demography Office household forecast with a 5% rental and 2% owner vacancy allowance.') : thin, rows: both(ku) });
    out.push({ title: 'Table 3 · Total, existing plus next 10 years', note: cu && ku ? 'A local assessment shows its own study area (DOLA guide p. 49).' : thin,
      rows: cu && ku ? cu.rows.map(function (r, i) { return { label: r.label, value: _fmtN(r.total + ku.rows[i].total) }; }).concat([{ label: 'All homes', value: _fmtN(cu.total + ku.total) }]) : [] });
    out.push({ title: 'Table 4 · Supportive, accessible and visitable homes', note: 'Supportive homes need the government\u2019s own count (HUD\u2019s Point-in-Time count is by Continuum of Care); DOLA counts them on top of Table 3.',
      // The base is Table 2's growth (DOLA's way, b.years), named as the page names it, not COHO's 2026-2036 count
      // (export check of 31 Dec 2026, paul "build the export fixes").
      rows: [{ label: 'Accessible and visitable (share of Table 2\u2019s growth, ' + b.years + ')', value: ac ? (ku && ku.parts && ku.parts.decline ? 'None needed for growth' : 'About ' + _fmtN(ac.units) + ' of the ' + _fmtN(ku.total) + ' new homes (' + (ac.share * 100).toFixed(1) + '% of ' + ac.base + ' have a disability)') : UNAVAILABLE },
        { label: 'Supportive', value: 'Government input needed' }] });
    var pay = b.pay;
    // A town where LEHD counts no jobs has no share of local jobs to give: 0 of 0 is not 0% (Haswell, 8 Dec 2026).
    var noJobs = !!(pay && pay.rows.length && pay.rows.every(function (r) { return r.jobs != null && Number(r.jobs) === 0; }));
    out.push({ title: 'Jobs and commuting', note: 'SB24-174 items: jobs by annual pay, and a share of regional need from jobs. ' + (pay ? 'LEHD LODES8 workplace jobs, ' + pay.year + (pay.town ? '; the town\u2019s pay mix comes from its census tracts.' : '.') : 'Jobs by pay did not load.') + ' LEHD source for commuting: ' + (emp.sourceLabel || emp.source || UNAVAILABLE) + '.',
      rows: (pay ? pay.rows.map(function (r) { return { label: 'Jobs paying ' + r.label, value: _fmtN(r.jobs) }; }) : []).concat([
        { label: 'Workers commuting in', value: _fmtN(emp.inCommuters) },
        { label: 'Local jobs held by in-commuters', value: noJobs ? 'No share: LEHD counts no jobs here' : emp.commuteRatioPct != null ? emp.commuteRatioPct + '%' : UNAVAILABLE }]) });
    out.push({ title: 'SB24-174 check', note: 'What the law and DOLA\u2019s guide ask an assessment to cover, and what this assessment has. Not a DOLA-approved assessment.' + (b.prop123 ? ' Prop 123: ' + b.prop123 : ''),
      rows: (b.checklist || []).map(function (r) { return { label: r.ref + ' ' + r.item, value: r.state }; }) });
    out.push({ title: 'Sources for these tables', note: b.sources, rows: [] });
    return out;
  }
  function _drawSummaryBasics(b, d, draw) {
    var n = 5;
    _summaryBasicsSections(b, d).forEach(function (sec, i) {
      var numbered = /^Homes needed|^Jobs and|^SB24-174 check/.test(sec.title);
      draw.header(_pdfPlain((numbered ? (n++) + '. ' : '') + sec.title), '');
      if (sec.note) draw.text(_pdfPlain(sec.note));
      if (sec.rows.length) draw.table(sec.rows.map(function (r) { return { label: _pdfPlain(r.label), value: _pdfPlain(r.value) }; }));
    });
  }

  async function exportStructuredPdf(filename) {
    const pdfBtn  = document.getElementById('btnPdf');
    var free = _summaryEdition();
    if (!window.jspdf) {
      // No jsPDF available — fall back to screenshot path (never for the summary: the screenshot is the whole page)
      if (free) { _showExportToast('The PDF builder did not load, so the summary was not made. Try again.', 'warn'); return; }
      return exportPdf(filename);
    }
    try {
      if (pdfBtn) pdfBtn.disabled = true;
      _showExportToast('Generating PDF…', 'info');

      // F210 — ensure the ranking-index cache is warm before buildReportData
      // pulls from it. Without this, the HNA single-jurisdiction page
      // falls through to _metricsFromHnaState which omits AMI-gap and
      // LEHD fields, so sections 6 + 7 of the PDF render as
      // "source unavailable" even though the data exists in
      // data/hna/ranking-index.json.
      try { await _loadRankingIndex(); } catch (_) { /* non-fatal — proceed with whatever we have */ }
      try { await _loadGapFiles(); } catch (_) { /* non-fatal: without the gap file the 40% and 70% bands are not counted */ }
      await _brandReady();

      const jsPDF = window.jspdf.jsPDF;
      const data  = buildReportData();
      const outFile = filename || _defaultStructuredPdfFilename(data);
      const pdf   = new jsPDF({ orientation: 'p', unit: 'pt', format: 'letter' });
      // Every string passes through _pdfGlyphs on its way onto the page:
      // the built-in font has no glyph for ≤ or ≥ and printed them as "d"
      // and "e" wherever a section forgot to convert them.
      const _rawText = pdf.text.bind(pdf);
      const _rawSplit = pdf.splitTextToSize.bind(pdf);
      pdf.text = function (txt) {
        const args = Array.prototype.slice.call(arguments);
        args[0] = Array.isArray(txt) ? txt.map(_pdfGlyphs) : (typeof txt === 'string' ? _pdfGlyphs(txt) : txt);
        return _rawText.apply(null, args);
      };
      pdf.splitTextToSize = function (txt) {
        const args = Array.prototype.slice.call(arguments);
        if (typeof txt === 'string') args[0] = _pdfGlyphs(txt);
        return _rawSplit.apply(null, args);
      };

      // Page geometry in points (1in = 72pt). 0.6" margins → 532pt content width.
      const PAGE_W  = pdf.internal.pageSize.getWidth();   // 612
      const PAGE_H  = pdf.internal.pageSize.getHeight();  // 792
      const MARGIN  = 43;
      const CONTENT_W = PAGE_W - (2 * MARGIN);
      // Theme palette (mirrors site's --accent + supporting tones).
      const COLOR_ACCENT = [3, 102, 214];
      const COLOR_INK    = [40, 40, 40];
      const COLOR_MUTED  = [110, 110, 110];
      const COLOR_RULE   = [200, 200, 220];
      const COLOR_CARD   = [244, 247, 251];

      // Cursor state. After every section we advance `y`; addPage when needed.
      let y = MARGIN;

      function newPageIfNeeded(spaceNeeded) {
        if (y + spaceNeeded > PAGE_H - MARGIN) {
          pdf.addPage();
          y = MARGIN;
          return true;
        }
        return false;
      }

      function drawSectionHeader(title, subtitle) {
        newPageIfNeeded(56);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(14);
        pdf.setTextColor.apply(pdf, COLOR_ACCENT);
        pdf.text(title, MARGIN, y);
        y += 8;
        // Thin accent rule under header
        pdf.setDrawColor.apply(pdf, COLOR_ACCENT);
        pdf.setLineWidth(1.5);
        pdf.line(MARGIN, y, MARGIN + 36, y);
        y += 14;
        if (subtitle) {
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(9.5);
          pdf.setTextColor.apply(pdf, COLOR_MUTED);
          const wrapped = pdf.splitTextToSize(subtitle, CONTENT_W);
          pdf.text(wrapped, MARGIN, y);
          y += (wrapped.length * 12) + 6;
        }
      }

      function drawNarrative(text) {
        if (!text) return;
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(10);
        pdf.setTextColor.apply(pdf, COLOR_INK);
        const wrapped = pdf.splitTextToSize(text, CONTENT_W);
        newPageIfNeeded((wrapped.length * 12) + 6);
        pdf.text(wrapped, MARGIN, y);
        y += (wrapped.length * 12) + 8;
      }

      // The summary narrative, one paragraph at a time: each finding's lead
      // sentence in bold on its own line, then its figures; the notes small
      // and muted, as on the page.
      function drawSummaryParagraphs(parts) {
        for (const q of parts) {
          const isNote = /hna-narrative-note|hna-narrative-disclosure/.test(q.kind);
          const size = isNote ? 9 : 10;
          const lh = isNote ? 11 : 12;
          pdf.setFontSize(size);
          const headLines = q.head ? (pdf.setFont('helvetica', 'bold'), pdf.splitTextToSize(q.head, CONTENT_W)) : [];
          pdf.setFont('helvetica', 'normal');
          const bodyLines = q.body ? pdf.splitTextToSize(q.body, CONTENT_W) : [];
          newPageIfNeeded((headLines.length + bodyLines.length) * lh + 6);
          pdf.setTextColor.apply(pdf, isNote ? COLOR_MUTED : COLOR_INK);
          if (headLines.length) {
            pdf.setFont('helvetica', 'bold');
            pdf.text(headLines, MARGIN, y);
            y += headLines.length * lh;
            pdf.setFont('helvetica', 'normal');
          }
          if (bodyLines.length) {
            pdf.text(bodyLines, MARGIN, y);
            y += bodyLines.length * lh;
          }
          y += isNote ? 3 : 7;
        }
        pdf.setTextColor.apply(pdf, COLOR_INK);
        y += 4;
      }

      function drawStatGrid(stats) {
        // 3-column grid. Each cell: label (small caps, muted) + value (bold).
        const cells = stats.filter(s => s && s.value != null && s.value !== '' && s.value !== '—');
        if (!cells.length) {
          drawNarrative('(Data not available for this geography.)');
          return;
        }
        // Four cards to a row when every label still fits on one line at that width,
        // so a page holds more figures; three to a row otherwise (blank space pass, 24 Nov).
        const GAP_X = 10;
        const GAP_Y = 8;
        const labelFits = (cols) => {
          const w = (CONTENT_W - (cols - 1) * GAP_X) / cols - 14;
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(8);
          return cells.every(c => pdf.splitTextToSize(String(c.label), w).length === 1);
        };
        const COLS = labelFits(4) ? 4 : 3;
        const CELL_W = (CONTENT_W - (COLS - 1) * GAP_X) / COLS;
        // A card grows with its text: a long source line (a county-adjusted
        // Zillow value, say) wraps to three lines or more, and at a fixed
        // 50 pt the next row of cards was drawn over it. Each row of cards
        // takes the height of its tallest card.
        const SUB_LINE_H = 9;
        const subLinesOf = (cell) => {
          if (!cell.sub) return [];
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(7.5);
          return pdf.splitTextToSize(String(cell.sub), CELL_W - 14);
        };
        // A long label or value wraps too (Hinsdale's "Estimated surplus" value ran into its note, Codex delta
        // check F4, 26 Nov 2026), so the value and note move down by the extra lines above them.
        const LABEL_LINE_H = 10;
        const VALUE_LINE_H = 15;
        const layoutOf = (cell) => {
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(8);
          const labelLines = pdf.splitTextToSize(String(cell.label), CELL_W - 14);
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(13);
          const valLines = pdf.splitTextToSize(String(cell.value), CELL_W - 14);
          const subLines = subLinesOf(cell);
          const valY = 33 + Math.max(0, labelLines.length - 1) * LABEL_LINE_H;
          const subY = valY + 12 + Math.max(0, valLines.length - 1) * VALUE_LINE_H;
          const h = Math.max(50, subLines.length
            ? subY + Math.max(0, subLines.length - 1) * SUB_LINE_H + 5
            : valY + Math.max(0, valLines.length - 1) * VALUE_LINE_H + 12);
          return { labelLines, valLines, subLines, valY, subY, h };
        };
        const heightOf = (cell) => layoutOf(cell).h;
        let CELL_H = 50;
        for (let i = 0; i < cells.length; i++) {
          const col = i % COLS;
          if (col === 0) {
            CELL_H = Math.max.apply(null, cells.slice(i, i + COLS).map(heightOf));
            newPageIfNeeded(CELL_H + GAP_Y);
          }
          const x = MARGIN + col * (CELL_W + GAP_X);
          // Card background
          pdf.setFillColor.apply(pdf, COLOR_CARD);
          pdf.roundedRect(x, y, CELL_W, CELL_H, 4, 4, 'F');
          // Label
          const lay = layoutOf(cells[i]);
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(8);
          pdf.setTextColor.apply(pdf, COLOR_MUTED);
          pdf.text(lay.labelLines, x + 7, y + 13, { lineHeightFactor: LABEL_LINE_H / 8 });
          // Value
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(13);
          pdf.setTextColor.apply(pdf, COLOR_INK);
          pdf.text(lay.valLines, x + 7, y + lay.valY, { lineHeightFactor: VALUE_LINE_H / 13 });
          // Sub-note
          if (cells[i].sub) {
            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(7.5);
            pdf.setTextColor.apply(pdf, COLOR_MUTED);
            pdf.text(lay.subLines, x + 7, y + lay.subY, { lineHeightFactor: SUB_LINE_H / 7.5 });
          }
          // Advance row after the last column or last cell
          if (col === COLS - 1 || i === cells.length - 1) {
            y += CELL_H + GAP_Y;
          }
        }
        // Room below the last row of cards: the next heading overlapped it.
        y += 10;
      }

      // A picture ({ dataUrl, w, h } from _chartPicture, _locatorPicture or _gapPicture) at widthPt across,
      // keeping its shape. One that nearly fits the rest of the page is drawn a little smaller there instead
      // of leaving the space blank and starting a new page.
      function drawPicture(pic, caption, widthPt) {
        if (!pic || !pic.dataUrl) return false;
        let drawW = Math.min(widthPt || CONTENT_W, CONTENT_W);
        let imgH = drawW * pic.h / pic.w;
        const room = (PAGE_H - MARGIN) - y - 24;
        if (imgH > room && room >= Math.max(120, imgH * 0.7)) {
          drawW = drawW * (room / imgH);
          imgH = room;
        }
        newPageIfNeeded(imgH + 24);
        pdf.addImage(pic.dataUrl, 'PNG', MARGIN, y, drawW, imgH, undefined, 'FAST');
        y += imgH + 4;
        if (caption) {
          pdf.setFont('helvetica', 'italic');
          pdf.setFontSize(8);
          pdf.setTextColor.apply(pdf, COLOR_MUTED);
          const wrapped = pdf.splitTextToSize(_pdfPlain(caption), CONTENT_W);
          newPageIfNeeded(wrapped.length * 10);
          pdf.text(wrapped, MARGIN, y + 6);
          y += (wrapped.length * 10) + 10;
        }
        return true;
      }

      // A chart on the page, redrawn at the size it is printed (heightPt tall, widthPt across, full width by
      // default), so it keeps its shape and its axis labels fit (paul, 2 Dec 2026: labels were cut off when a
      // narrow chart was stretched across the page). A chart that has not drawn is left out, never a blank box.
      const PT_TO_CSS = 1.45;
      function drawChart(canvasId, caption, heightPt, widthPt) {
        const w = Math.min(widthPt || CONTENT_W, CONTENT_W), h = heightPt || 200;
        const pic = _chartPicture(canvasId, Math.round(w * PT_TO_CSS), Math.round(h * PT_TO_CSS));
        // Each chart names its source and vintage, read from the page's own chart box.
        const canvas = document.getElementById(canvasId);
        const box = canvas && canvas.closest ? canvas.closest('[data-source]') : null;
        const src = box ? [box.getAttribute('data-source'), box.getAttribute('data-vintage')].filter(Boolean).join(', ') : '';
        return drawPicture(pic, (caption || '') + (src ? ' Source: ' + src + '.' : ''), w);
      }

      // Renter households and the homes priced for them, by income band: the chart the place page's
      // Overview draws, with its finding as the title.
      function drawGapPicture() {
        const gp = _gapPicture(data.geography && data.geography.geoid);
        if (!gp) return false;
        if (gp.lead) {
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(10);
          pdf.setTextColor.apply(pdf, COLOR_INK);
          const lead = pdf.splitTextToSize(_pdfPlain(gp.lead), CONTENT_W);
          newPageIfNeeded(lead.length * 12 + 160);
          pdf.text(lead, MARGIN, y);
          y += lead.length * 12 + 2;
        }
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(9);
        pdf.setTextColor.apply(pdf, COLOR_MUTED);
        const title = pdf.splitTextToSize(_pdfPlain(gp.title), CONTENT_W);
        pdf.text(title, MARGIN, y + 2);
        y += title.length * 11 + 6;
        return drawPicture(gp, gp.note + ' Source: ' + gp.source + '.', CONTENT_W * 0.92);
      }

      function drawTableSimple(rows) {
        // Simple 2-col table: label | value
        // A long label wraps inside its own column and the row grows with it;
        // drawn on one fixed line it ran over the value (round-three review,
        // 2026-11-10: the 80% AMI row and the transit rows).
        const LINE_H = 11;
        const COL1_W = CONTENT_W * 0.55;
        const COL2_W = CONTENT_W - COL1_W;
        for (const row of rows) {
          if (!row || row.value == null || row.value === '—') continue;
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(9.5);
          const labelLines = pdf.splitTextToSize(String(row.label), COL1_W - 10);
          pdf.setFont('helvetica', 'bold');
          const valueLines = pdf.splitTextToSize(String(row.value), COL2_W - 2);
          const ROW_H = 7 + LINE_H * Math.max(labelLines.length, valueLines.length);
          newPageIfNeeded(ROW_H);
          // Row rule
          pdf.setDrawColor.apply(pdf, COLOR_RULE);
          pdf.setLineWidth(0.4);
          pdf.line(MARGIN, y + ROW_H, MARGIN + CONTENT_W, y + ROW_H);
          // Label
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(9.5);
          pdf.setTextColor.apply(pdf, COLOR_INK);
          pdf.text(labelLines, MARGIN, y + 12, { lineHeightFactor: LINE_H / 9.5 });
          // Value
          pdf.setFont('helvetica', 'bold');
          pdf.text(valueLines, MARGIN + COL1_W, y + 12, { lineHeightFactor: LINE_H / 9.5 });
          y += ROW_H;
        }
        // Room below the last rule: a note or heading drawn next sat on it.
        y += 14;
      }

      function drawPageFooter() {
        // The COHO Analytics running head and footer (publisher, web address, download date, page of pages).
        if (window.CohoBrand) {
          window.CohoBrand.pdfFinish(pdf, { margin: MARGIN,
            title: _viewTitle(free ? 'Housing Needs Assessment: summary' : 'Housing Needs Assessment') + ' \u00B7 ' + (data.geography.label || '') });
          return;
        }
        const pageCount = pdf.internal.getNumberOfPages();
        for (let i = 1; i <= pageCount; i++) {
          pdf.setPage(i);
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(8);
          pdf.setTextColor.apply(pdf, COLOR_MUTED);
          pdf.text(
            _viewTitle('Housing Needs Assessment') + ' · ' + (data.geography.label || '—') +
            ' · Generated ' + new Date().toLocaleDateString('en-US', {year: 'numeric', month: 'long', day: 'numeric'}),
            MARGIN, PAGE_H - 24
          );
          pdf.text('Page ' + i + ' of ' + pageCount, PAGE_W - MARGIN, PAGE_H - 24, {align: 'right'});
        }
      }

      // ── Cover ──
      let coverTop = MARGIN;
      // The COHO Analytics cover band: the logo top left with its clear space, the kind of document at right.
      if (window.CohoBrand) {
        y = window.CohoBrand.pdfCover(pdf, { margin: MARGIN, kind: free ? 'Housing needs assessment: summary' : 'Housing needs assessment' }) + 6;
        coverTop = y - 16;
      } else {
        pdf.setFillColor.apply(pdf, COLOR_ACCENT);
        pdf.rect(0, 0, PAGE_W, 6, 'F');
        y = MARGIN + 16;
      }
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(22);
      pdf.setTextColor.apply(pdf, COLOR_INK);
      pdf.text(_viewTitle(free ? 'Housing Needs Assessment: summary' : 'Housing Needs Assessment'), MARGIN, y);
      y += 30;
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(15);
      pdf.setTextColor.apply(pdf, COLOR_ACCENT);
      pdf.text(data.geography.label || '(geography)', MARGIN, y);
      y += 22;
      pdf.setFontSize(10);
      pdf.setTextColor.apply(pdf, COLOR_MUTED);
      const meta = [
        'Geography type: ' + (data.geography.type || '—'),
        'GEOID: ' + (data.geography.geoid || '—') + (data.geography.containingCounty ? ' · Containing county: ' + data.geography.containingCounty : ''),
        'Generated: ' + new Date().toLocaleDateString('en-US', {year: 'numeric', month: 'long', day: 'numeric'}),
        'Vintage: ' + (data.vintages.acs || '—'),
      ];
      for (const m of meta) { pdf.text(m, MARGIN, y); y += 13; }
      // Where the place is, to the right of the title block (paul, 2 Dec 2026: "no chart maps").
      const geoForMap = data.geography || {};
      if (!geoForMap.combinedScreeningArea) {
        const gr = _gapRecordFor(geoForMap.geoid);
        const loc = await _locatorPicture({
          geoid: geoForMap.geoid,
          containingCounty: geoForMap.containingCounty || (gr && gr.rec && gr.rec.containing_county_fips) || null
        });
        if (loc) {
          const MAP_W = 190, mapH = MAP_W * loc.h / loc.w, mapX = PAGE_W - MARGIN - MAP_W, mapY = coverTop + 28;
          pdf.addImage(loc.dataUrl, 'PNG', mapX, mapY, MAP_W, mapH, undefined, 'FAST');
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(8);
          pdf.setTextColor.apply(pdf, COLOR_MUTED);
          pdf.text(_pdfPlain(loc.county + (geoForMap.geoid && String(geoForMap.geoid).length === 7 ? ', with ' + (data.geography.label || 'the place') + ' marked' : '')), mapX + MAP_W / 2, mapY + mapH + 10, { align: 'center', maxWidth: MAP_W });
          y = Math.max(y, mapY + mapH + 22);
        }
      }
      y += 14;
      let lead = [];
      try { lead = await _countyLead(data.geography.geoid, data.geography.label); } catch (_) { lead = []; }
      // A town's PDF leads with the count its page's card shows, as a county's does (paul 31 Dec 2026, "build the export fixes").
      if (!lead.length) { var tl = _placeTenLead(data.geography.geoid, data.geography.label); if (tl) lead = [tl]; }
      if (lead.length) drawSummaryParagraphs(lead);
      if (data.amiGap && ['30', '50', '80'].some(function (t) { return (data.amiGap.hudShortSmall || {})[t]; })) {
        drawSummaryParagraphs([{ head: 'Thin HUD sample: use these figures with caution.', body: 'HUD has fewer than 50 renter households in at least one income band here. The affordable-and-available shortfall is unavailable for those bands. Price-only point estimates and burden percentages do not establish that there is no housing need; check the wider county evidence.' }]);
      }
      if (data.narrativeParts && data.narrativeParts.length) {
        // The page's note points to the homes-needed estimate "elsewhere in this report"; the summary does not carry it.
        drawSummaryParagraphs(free ? data.narrativeParts.map(function (q) {
          return Object.assign({}, q, { body: String(q.body || '').replace('elsewhere in this report', 'in the full assessment, for members,') });
        }) : data.narrativeParts);
      } else if (data.narrative) {
        drawNarrative(data.narrative);
      }

      // ── 1. Demographic snapshot ──
      drawSectionHeader('1. Demographic snapshot', 'Population, household size, and average earner profile drawn from the ' + (data.vintages.acs || 'ACS') + ' profile.');
      // Same rows, labels and values as the workbook's Summary sheet.
      drawStatGrid(_snapshotRows(data).filter(function (r) {
        // Section 5 shows these two; the summary has no section 5, so it keeps rent burden (its Overview shows it).
        return free ? !SUMMARY_SNAPSHOT_SKIP[r.key] : r.key !== 'rentBurden30Plus' && r.key !== 'baselineUnits';
      }).map(function (r) {
        return { label: _pdfPlain(r.label), value: _pdfPlain(r.display), sub: r.reason ? _pdfPlain(r.reason) : r.sub };
      }));
      // The other home value readings, as the place page sets them beside the headline.
      var hvRows = _homeValueReadings(data);
      if (hvRows.length) {
        drawTableSimple(hvRows.map(function (r) { return { label: _pdfPlain(r.label + ': ' + r.sub), value: _pdfPlain(r.display) }; }));
        drawNarrative(_pdfPlain(_homeValueReadingsNote(hvRows)));
      }
      if (!free) drawChart('chartIncomeDistribution', 'Households by income.', 190);

      // The free summary carries SB24-174's basics as figures, without the chapters' charts (paul, 2 Dec 2026): households,
      // the existing stock, need by income, DOLA's Tables 1 to 4, jobs by pay and the law's check. Members get the rest.
      if (free) {
        drawSectionHeader('2. Households', 'How many households live here and their size (SB24-174 item: number of households).');
        drawStatGrid([
          { label: 'Total households',         value: _elText('statTotalHh'),       sub: 'DP02_0001E' },
          { label: 'Family households',        value: _elText('statFamilyHh'),      sub: 'married + related non-spouse' },
          { label: 'Average household size',   value: _elText('statAvgHhSize'),     sub: 'DP02_0016E' },
          { label: 'Households with kids',     value: _elText('statHhWithKids'),    sub: 'DP02_0014E' },
          { label: 'Households with seniors',  value: _elText('statHhWithSeniors'), sub: 'DP02_0015E' },
          { label: 'Residents with disability', value: _elText('statDisability'),   sub: 'DP02_0072E' },
        ]);
        drawSectionHeader('3. Existing housing stock', 'Homes, their type and how many sit empty (SB24-174 item: existing housing stock).');
        drawStatGrid([
          { label: 'Current housing units', value: _isBlankText(data.housingStock.baselineUnits) ? UNAVAILABLE : data.housingStock.baselineUnits, sub: 'DP04 total' },
          { label: '% multifamily',           value: data.housingStock.pctMultifamily != null ? data.housingStock.pctMultifamily + '%' : null, sub: 'DP04 structure' },
          { label: '% single-family detached', value: data.housingStock.pctSfDetached != null ? data.housingStock.pctSfDetached + '%' : null, sub: 'DP04 structure' },
        ]);
        drawNarrative(_pdfPlain('Rental and owner vacancy, without seasonal homes, are in Table 1 of section 5.'));
      }
      // The chapters' sections (2 to 5, the need reconciliation, 7 to 9) are for members.
      if (!free) {
      // ── 2. Household composition + occupation ──
      drawSectionHeader('2. Household composition, occupation & labor force', 'Breakdown of household types, top-line occupation mix, and the retiree-vs-working-age share of residents not in the labor force.');
      drawStatGrid([
        { label: 'Total households',         value: _elText('statTotalHh'),       sub: 'DP02_0001E' },
        { label: 'Family households',        value: _elText('statFamilyHh'),      sub: 'married + related non-spouse' },
        { label: 'Average household size',   value: _elText('statAvgHhSize'),     sub: 'DP02_0016E' },
        { label: 'Average family size',      value: _elText('statAvgFamSize'),    sub: 'DP02_0017E' },
        { label: 'Households with kids',     value: _elText('statHhWithKids'),    sub: 'DP02_0014E' },
        { label: 'Households with seniors',  value: _elText('statHhWithSeniors'), sub: 'DP02_0015E' },
        { label: 'Residents with disability', value: _elText('statDisability'),    sub: 'DP02_0072E' },
      ]);
      drawChart('chartHouseholdSize',  'Household type mix (count of households by structure).', 200);
      drawChart('chartOccupationMix',  'Occupation mix — top-line OCC categories for civilian employed residents 16+.', 200);

      // ── 3. Race / ethnicity ──
      drawSectionHeader('3. Race & ethnicity', 'Population share by single-race "alone" categories and Hispanic/Latino ethnicity (which cross-cuts race in the Census schema).');
      drawStatGrid([
        { label: 'Total population',         value: _elText('statRacePopTotal'),  sub: 'DP05_0033E' },
        { label: 'Hispanic / Latino',        value: _elText('statRaceHispanic'),  sub: 'DP05_0090E' },
        { label: 'Not Hispanic, White alone', value: _elText('statRaceNHWhite'),   sub: 'DP05_0096E' },
        { label: 'Black alone',              value: _elText('statRaceBlack'),     sub: 'DP05_0045E' },
        { label: 'Asian alone',              value: _elText('statRaceAsian'),     sub: 'DP05_0061E' },
        { label: 'American Indian / AN',     value: _elText('statRaceAIAN'),      sub: 'DP05_0053E' },
        { label: 'Two or more races',        value: _elText('statRaceTwoOrMore'), sub: 'DP05_0035E' },
      ]);
      drawChart('chartRaceEthnicity', 'Race and ethnicity distribution (people, with cross-cut footnote — see site).', 260);

      // ── 4. Educational attainment ──
      drawSectionHeader('4. Educational attainment', 'Schooling completed for residents 25 and over.');
      drawStatGrid([
        { label: 'Population 25+',           value: _elText('statEduPop25Plus'),     sub: 'DP02_0059E' },
        { label: 'HS graduate or higher',    value: _elText('statEduHsOrHigher'),    sub: 'DP02_0067E' },
        { label: "Bachelor's or higher",     value: _elText('statEduBachOrHigher'),  sub: 'DP02_0068E' },
        { label: 'Graduate / professional',  value: _elText('statEduGradProf'),      sub: 'DP02_0066E' },
      ]);
      drawChart('chartEducation', '7-bucket distribution of highest schooling completed.', 220);

      // ── 5. Housing market + cost burden ──
      // A blank projection figure prints Unavailable with its reason.
      function pdfStock(label, key, sub) {
        var v = data.housingStock[key];
        if (!_isBlankText(v)) return { label: label, value: v, sub: sub };
        var why = (data.housingStock.unavailableReasons || {})[key] || 'Not shown on the page when the file was made.';
        return { label: label, value: UNAVAILABLE, sub: why };
      }
      drawSectionHeader('5. Housing market & cost burden', 'Stock, vacancy, and the share of renters and owners spending more than 30% of income on housing.');
      drawStatGrid([
        pdfStock('Baseline housing units', 'baselineUnits', 'DP04 total'),
        pdfStock('Target vacancy rate', 'targetVacancyRate', 'Policy target'),
        pdfStock('Net new units needed', 'unitsNeeded', _elText('statUnitsNeedBasis') || 'Negative = fewer homes than today'),
        { label: '% multifamily',           value: data.housingStock.pctMultifamily != null ? data.housingStock.pctMultifamily + '%' : null, sub: 'DP04 structure' },
        { label: '% single-family detached', value: data.housingStock.pctSfDetached != null ? data.housingStock.pctSfDetached + '%' : null, sub: 'DP04 structure' },
        { label: 'Renters cost-burdened ≥30%', value: data.snapshot.rentBurden30Plus, sub: 'CHAS or DP04' },
      ]);
      drawChart('chartRentBurdenBins',     'Renters by share of income spent on rent.', 200);
      drawChart('chartOwnerCostBurden',    'Owners by share of income spent on housing.', 200);
      drawChart('chartHomeValue',          'Home value distribution (owner-occupied).', 200);
      drawChart('chartHousingAge',         'Age of housing stock: homes by the decade they were built.', 190);
      drawChart('chartBedroomMix',         'Bedroom mix: homes by number of bedrooms.', 180);

      // ── How the need figures fit together (audit F4) ──
      const recon = _needReconciliation();
      if (recon) {
        drawSectionHeader('How the need figures fit together', _pdfPlain(
          'Figure used' + (recon.endYear ? ' for ' + recon.endYear : '') + ': ' + _reconHomes(recon.used.units) + '. ' + recon.used.why));
        drawTableSimple(recon.rows.map(function (r) {
          return { label: _pdfPlain(r.label + (r.inFigure ? ' (figure used)' : '')), value: _reconHomes(r.units) };
        }));
        recon.rows.forEach(function (r) {
          drawNarrative(_pdfPlain(r.label + ': ' + (r.unavailable || r.counts)));
        });
        if (recon.withReplacement) drawNarrative(_pdfPlain(recon.withReplacement.text));
        drawNarrative(_pdfPlain(recon.permits.text));
        if (recon.households) drawNarrative(_pdfPlain(recon.households.text));
      }
      // The 20-year outlook the need figures rest on (county context: DOLA forecasts counties).
      drawChart('chartPopProj', 'Population over 20 years: the State Demography Office forecast beside the historic-trend sensitivity (county context).', 210);
      drawChart('chartProjectedHH', 'Projected households over time, from the population forecast and headship rates.', 190);

      }

      // ── 6. Affordability + AMI gap ──
      drawSectionHeader((free ? '4' : '6') + '. AMI gap & affordability', 'Estimated supply gap by AMI tier — the canonical entry point for sizing affordable-housing demand.');
      // A real 0 prints as 0; an absent gap prints Unavailable, never blank.
      const gapRows = _amiGapRows(data, { noRaw: true });
      drawTableSimple(gapRows.map(function (r) {
        return { label: _pdfPlain(r.label), value: _pdfPlain(r.display + (r.range ? (r.range.lo === 0 && !r.range.wide ? ' (likely under 10\u2013' + _unitsDisplay(r.range.hi) + ', COHO estimate, approx. 90% range)' : r.range.lo === 0 ? ' (small sample: margin about \u00b1' + _unitsDisplay(r.range.moe) + ', wider than the count; COHO estimate, approx. 90%)' : ' (likely ' + _unitsDisplay(r.range.lo) + '\u2013' + _unitsDisplay(r.range.hi) + ', COHO estimate, approx. 90% range)') : '')) };
      }).concat([
      ]));
      // A sentence, not a table cell: with HUD's rows it names both sources, too long for the value column.
      drawNarrative(_pdfPlain('AMI gap source: ' + _amiGapSourceLine(data.amiGap)));
      // A sentence, not a table cell: the value column is too narrow for it.
      drawNarrative(_pdfPlain('CHAS data source: ' + (data.chasCostBurden.sourceLabel || data.chasCostBurden.source)));
      gapRows.forEach(function (r) { if (r.reason) drawNarrative(_pdfPlain(r.label + ': ' + r.reason)); });
      if (data.amiGap.note) drawNarrative(_pdfPlain(data.amiGap.note));
      // The income band chart is the Overview's, so the free summary carries it too; HUD's burden chart is a chapter's.
      drawGapPicture();
      if (!free) {
        // The county record gives shares, a place's or combined area's record gives counts (js/hna/hna-renderers.js _renderTiers).
        const chasPct = (document.getElementById('chartChasGap') || { getAttribute: function () { return null; } }).getAttribute('data-units') === 'pct';
        drawChart('chartChasGap', chasPct
          ? 'Housing cost burden by income tier: the percent of renter households in each tier paying 30\u201350% and 50% or more of income on housing.'
          : 'Housing cost burden by income tier: the number of renter households in each tier paying 30\u201350% and 50% or more of income on housing.', 200);
      }
      if (data.amiGap.raw || (data.amiGap.hudShortRaw && ['30', '50', '80'].some(function (t) { return _numOrNull(data.amiGap.hudShortRaw[t]) !== null; }))) drawNarrative(_pdfPlain('Price-only homes short never read lower than the count at a lower income, as on the page. The affordable-and-available count follows the same rule. The workbook and CSV also list each band\u2019s nonnegative shortfall before that rule.'));

      if (free) _drawSummaryBasics(window.__HNA_summaryBasics, data, { header: drawSectionHeader, table: drawTableSimple, text: drawNarrative });
      if (!free) {
      // ── 7. Employment + commute ──
      drawSectionHeader('7. Employment & commute pattern', 'Inbound commuters (LEHD) and the local-jobs-to-resident-workers ratio.');
      drawTableSimple([
        { label: 'Inbound commuters', value: data.employment.inCommuters },
        { label: 'Commute ratio',     value: data.employment.commuteRatioPct != null ? data.employment.commuteRatioPct + '%' : null },
      ]);
      drawNarrative(_pdfPlain('LEHD source: ' + (data.employment.sourceLabel || data.employment.source)));
      drawChart('chartLehd', 'Commuting: workers coming in, residents going out, and residents who work here.', 180);
      drawChart('chartWage', 'Jobs located here by annual pay band.', 170);
      drawChart('chartIndustry', 'Top industries by jobs located here.', 190);

      // ── 8. LIHTC + opportunity factors ──
      drawSectionHeader('8. LIHTC properties & opportunity factors', 'Existing LIHTC supply and HUD basis-boost designations (QCT / DDA). A project on a designated site can count 130% of its eligible basis, which raises the credits it can earn. The designation does not change the price an investor pays per credit.');
      const lihtcRows = _lihtcRows(data);
      drawStatGrid(lihtcRows.map(function (r) {
        return { label: r.label, value: r.display, sub: _pdfPlain(r.sub) };
      }));
      lihtcRows.forEach(function (r) { if (r.reason) drawNarrative(_pdfPlain(r.label + ': ' + r.reason)); });

      // ── 9. Potential location: transit zone ──
      const tzRadius = data.transitZone && Number.isFinite(data.transitZone.radiusMiles) && data.transitZone.radiusMiles > 0
        ? data.transitZone.radiusMiles : null;
      drawSectionHeader('9. Potential location: transit zone (HB26-1065)', 'How much of this area is within the ' +
        (tzRadius !== null ? tzRadius + '-mile' : 'zone') + ' screen of a confirmed transit stop. A screen, not an eligibility finding.');
      const tzRows = _transitZoneRows(data);
      drawTableSimple(tzRows.filter(function (r) { return r.key !== 'designation'; }).map(function (r) {
        return { label: _pdfPlain(r.label), value: _pdfPlain(r.display) };
      }));
      tzRows.forEach(function (r) {
        if (r.reason) drawNarrative(_pdfPlain(r.label + ': ' + r.reason));
        else if (r.key === 'designation') drawNarrative(_pdfPlain(r.display));
        else if (r.disclosure) drawNarrative(_pdfPlain(r.label + ': ' + r.disclosure));
      });
      }

      // ── Methodology + sources ──
      // The summary lists the sources of its own figures: FMR and the ranking belong to the chapters.
      drawSectionHeader('Methodology & sources', '');
      drawTableSimple([
        { label: 'ACS profile',     value: data.vintages.acs },
        { label: 'HUD CHAS',        value: data.vintages.chas },
        { label: 'LEHD workplace',  value: data.vintages.lehd },
        { label: 'DOLA SYA',        value: data.vintages.dola },
        { label: 'HUD FMR',         value: data.vintages.fmr, chapter: true },
        { label: 'Ranking index built', value: data.vintages.rankingIndex, chapter: true },
        { label: 'Exported at',     value: data.exportedAt },
        { label: 'Generated by',    value: data.generatedBy },
      ].filter(function (r) { return !(free && r.chapter); }));
      pdf.setFont('helvetica', 'italic');
      pdf.setFontSize(8);
      pdf.setTextColor.apply(pdf, COLOR_MUTED);
      if (data.notInThisFile) {
        const notIn = pdf.splitTextToSize(_pdfPlain(free ? SUMMARY_NOT_IN : NOT_IN_FILE.pdf), CONTENT_W);
        newPageIfNeeded((notIn.length * 10) + 6);
        pdf.text(notIn, MARGIN, y);
        y += (notIn.length * 10) + 6;
      }
      const disclaimer = pdf.splitTextToSize(data.disclaimer, CONTENT_W);
      newPageIfNeeded((disclaimer.length * 10) + 6);
      pdf.text(disclaimer, MARGIN, y);
      y += (disclaimer.length * 10) + 6;

      drawPageFooter();
      if (_exportStillCurrent()) pdf.save(outFile);
      _showExportToast('PDF downloaded ✓');
    } catch (e) {
      console.warn('[HNA] Structured PDF export failed; falling back to screenshot path', e);
      if (free) { _showExportToast('The summary PDF could not be made. Try again.', 'warn'); return; }
      _showExportToast('Falling back to screenshot PDF…', 'warn');
      return exportPdf(filename);
    } finally {
      if (pdfBtn) pdfBtn.disabled = false;
    }
  }

  // ---------------------------------------------------------------------------
  // Expose on window for housing-needs-assessment.js and for testability
  // ---------------------------------------------------------------------------

  window.__HNA_buildReportData = buildReportData;
  // Tests read the AMI gap picture's lead, note and source against the gap file's meta (Codex on #3552).
  window.__HNA_gapPicture = _gapPicture;
  window.__HNA_neverFallsCensusShort = _neverFallsCensusShort; // pure, for the agreement test
  window.__HNA_amiGapRows = _amiGapRows;
  window.__HNA_priceOnlyBasis = _priceOnlyBasis;
  window.__HNA_readableSheet = _readableSheet; // for the workbook layout test
  // The code-to-words tables, so a test can check every format against the one definition.
  window.__HNA_exportWords = { amiGapSource: AMI_GAP_SOURCE_WORDS, transitDesignation: TZ_DESIGNATION_WORDS, ddaNote: _ddaSub };
  // F173 — primary PDF entry point routes through the structured builder.
  // The old screenshot exportPdf is kept reachable for fallback (and on
  // explicit consumer call via window.__HNA_exportPdfScreenshot).
  window.__HNA_exportPdf            = _guardExport(exportStructuredPdf, 'PDF');
  window.__HNA_exportPdfScreenshot  = _guardExport(exportPdf, 'PDF');
  window.__HNA_exportCsv       = _guardExport(exportCsv, 'CSV');
  window.__HNA_exportJson      = _guardExport(exportJson, 'JSON file');
  // The transit-zone rows every export writes, for the panel as it stands
  // for `geoid` (test/transit-zone-absence.test.mjs).
  window.__HNA_transitZoneRows = function (geoid) {
    return _transitZoneRows({ transitZone: _transitZoneFromPanel(geoid) });
  };

  // ---------------------------------------------------------------------------
  // HNAExport facade — convenience wrapper used by UI event handlers
  // ---------------------------------------------------------------------------

  window.HNAExport = {
    exportPdf: function (filename) {
      // F173 — route through the structured narrative builder by default.
      return exportStructuredPdf(filename);
    },
    exportPdfScreenshot: function (filename) {
      // Emergency fallback: full-page html2canvas screenshot. Kept for
      // consumers that explicitly need the screenshot mode.
      return exportPdf(filename);
    },
    exportCsv: function (reportData, filename) {
      return exportCsv(reportData, filename);
    },
    exportJson: function (reportData, filename) {
      return exportJson(reportData, filename);
    },
    exportExcel: function (reportData, filename) {
      return exportExcel(reportData, filename);
    },
    buildReportData: function () {
      return buildReportData();
    },
    _internals: { rentBurdenBase: _rentBurdenBase },
  };

  /* ─────────────────────────────────────────────────────────────────
     F168 — exportExcel — Excel workbook with the headline tables. Each
     Chart.js instance on the page gets its own worksheet holding the
     chart's labels and series values as a table. The workbook has no
     drawn charts: ExcelJS 4.4 cannot write chart objects. Falls back to
     CSV when ExcelJS isn't loaded.
     ───────────────────────────────────────────────────────────────── */

  function _harvestChartsForExcel() {
    if (!window.Chart || !window.Chart.instances) return [];
    return Object.values(window.Chart.instances)
      .filter(Boolean)
      .map(function (c) {
        var canvas = c.canvas;
        if (!canvas || !canvas.id) return null;
        var labels = (c.data && c.data.labels) || [];
        var datasets = (c.data && c.data.datasets) || [];
        if (!labels.length || !datasets.length) return null;
        var series = datasets.map(function (ds, i) {
          var values = (ds.data || []).map(function (v) {
            if (v && typeof v === 'object' && 'y' in v) return +v.y;
            return Number.isFinite(+v) ? +v : null;
          });
          return { name: ds.label || ('Series ' + (i + 1)), values: values };
        }).filter(function (s) {
          return s.values.some(function (v) { return Number.isFinite(v) && v !== 0; });
        });
        if (!series.length) return null;
        var card = canvas.closest('.chart-card');
        // The heading carries a methodology popover and an info glyph;
        // strip them or the sheet is named "Owner renter sharesℹ️ Methodolo".
        // Charts outside a .chart-card fall back to the canvas's own
        // aria-label ("Household projection chart" → "Household projection"),
        // never the internal id, which named sheets "chartProjectedHH".
        var aria = String(canvas.getAttribute('aria-label') || '')
          .replace(/\s+chart\b.*$/i, '').replace(/^Radar chart:\s*/i, '').trim();
        var title = (card && card.querySelector('h2') && _cleanHeadingText(card.querySelector('h2')))
          || aria || canvas.id;
        return {
          id: canvas.id, title: title,
          // What the label column holds, when the chart says (data-xlsx-category); "Category" otherwise.
          category: canvas.getAttribute('data-xlsx-category') || 'Category',
          labels: labels.map(function (l) { return String(l); }),
          series: series,
          type: c.config && c.config.type === 'line' ? 'line' : 'bar',
        };
      })
      .filter(Boolean);
  }

  // Readable layout for a workbook sheet (closeout ledger P08). Changes how a
  // sheet reads and prints, never a value: text wraps inside its column, rows
  // grow to fit, the header row stays in view while scrolling and repeats on
  // every printed page, and wide sheets print one page across. o.headerRow is
  // the header's row number (1 unless given); rows above it, such as a chart
  // sheet's title, are left as they are. o.filter adds a filter on the header.
  function _readableSheet(ws, o) {
    if (!ws) return;
    o = o || {};
    var head = o.headerRow || 1;
    ws.views = [{ state: 'frozen', xSplit: o.freezeCols || 0, ySplit: head }];
    var setup = { orientation: o.landscape ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: head + ':' + head };
    if (ws.pageSetup && typeof ws.pageSetup === 'object') Object.keys(setup).forEach(function (k) { ws.pageSetup[k] = setup[k]; });
    else ws.pageSetup = setup;
    if (typeof ws.eachRow !== 'function') return;
    var cols = 0;
    ws.eachRow({ includeEmpty: false }, function (row, n) {
      if (n < head) return;
      var lines = 1;
      row.eachCell({ includeEmpty: false }, function (cell, c) {
        cols = Math.max(cols, c);
        var v = cell.value;
        if (v == null || v === '') return;
        var text = typeof v === 'string';
        cell.alignment = Object.assign({}, cell.alignment || {}, { vertical: 'top', wrapText: text || n === head });
        if (!text) return;
        var width = Math.max(4, (ws.getColumn(c).width || 10) * 1.1 - 1);
        var need = String(v).split('\n').reduce(function (a, part) { return a + Math.max(1, Math.ceil(part.length / width)); }, 0);
        lines = Math.max(lines, need);
      });
      if (lines > 1) row.height = Math.min(409, 15 * lines);
    });
    if (o.filter && cols && ws.rowCount > head) ws.autoFilter = { from: { row: head, column: 1 }, to: { row: head, column: cols } };
  }

  // A section heading inside a sheet, in bold.
  function _sectionRow(row) {
    if (row) row.font = Object.assign({}, row.font || {}, { bold: true });
    return row;
  }

  function _safeSheetName(s) {
    var name = _stripInfoGlyphs(String(s || 'Sheet').replace(/[\/\\?*\[\]:]/g, ' '));
    // Excel allows 31 characters. Cut at a word, not mid-word
    // ("Pace & Scale of New Housing Per").
    if (name.length > 31) {
      var cut = name.slice(0, 31);
      var sp = cut.lastIndexOf(' ');
      name = sp > 12 ? cut.slice(0, sp) : cut;
    }
    // A cut that leaves "(" open drops the bracketed part: "Cost burden by
    // AMI tier (HUD" becomes "Cost burden by AMI tier".
    if (name.lastIndexOf('(') > name.lastIndexOf(')')) name = name.slice(0, name.lastIndexOf('('));
    name = name.replace(/[\s&,(\-–]+$/, '').trim();
    return name.charAt(0).toUpperCase() + name.slice(1) || 'Sheet';
  }

  async function exportExcel(reportData, filename) {
    if (!reportData) {
      try { await _loadRankingIndex(); } catch (_) { /* non-fatal */ }
      try { await _loadGapFiles(); } catch (_) { /* non-fatal */ }
    }
    var d       = reportData || buildReportData();
    var outFile = filename   || _placeFilename(d, 'xlsx');
    var btn     = document.getElementById('btnExcel');
    var free    = _summaryEdition();
    try {
      if (btn) btn.disabled = true;
      // Never the CSV for the summary: the CSV carries the chapters' figures.
      if (!window.ExcelJS && free) { _showExportToast('The workbook builder did not load, so the summary was not made. Try again.', 'warn'); return; }
      if (!window.ExcelJS) {
        _showExportToast('ExcelJS not loaded — falling back to CSV', 'warn');
        exportCsv(d, outFile.replace(/\.xlsx$/, '.csv'));
        return;
      }
      _showExportToast('Generating Excel workbook…', 'info');

      // The COHO Analytics cover sheet (js/components/coho-brand.js) opens the workbook.
      await _brandReady();
      var wbTitle = _viewTitle(free ? 'Housing Needs Assessment: summary' : 'Housing Needs Assessment') + (d.geography && d.geography.label ? ': ' + d.geography.label : '');
      var wb = new ExcelJS.Workbook();
      wb.creator = 'COHO Analytics — ' + _viewTitle(free ? 'Housing Needs Assessment: summary' : 'Housing Needs Assessment');
      wb.created = new Date();

      // ── Summary sheet ──
      var summary = wb.addWorksheet('Summary');
      summary.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      summary.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF096E65' } };
      summary.columns = [
        { header: 'Metric', key: 'k', width: 44 },
        { header: 'Value',  key: 'v', width: 28 },
        { header: 'Note',   key: 'n', width: 80 },
      ];
      [
        ['Geography',                d.geography && d.geography.label || d.geography || ''],
        ['Combined members',         d.geography && d.geography.combinedScreeningArea ? (d.geography.members || []).map(function (m) { return (m.geoType || 'geo') + ':' + m.geoid; }).join(', ') : ''],
        ['Generated',                d.generated || new Date().toISOString().slice(0, 10)],
      ].filter(function (r) { return r[1] != null && r[1] !== ''; })
       .forEach(function (r) { summary.addRow({ k: r[0], v: r[1] }); });
      // Every row the page's stat cards show, under the card's own label.
      // A row the page left blank reads Unavailable with the reason; it is
      // never dropped, so a missing field cannot vanish unnoticed.
      _snapshotRows(d).forEach(function (r) {
        if (free && SUMMARY_SNAPSHOT_SKIP[r.key]) return;
        summary.addRow({ k: r.label, v: r.display, n: r.reason || r.sub });
      });
      // The other home value readings, with what each one measures.
      var hvRowsX = _homeValueReadings(d);
      hvRowsX.forEach(function (r) { summary.addRow({ k: r.label, v: r.display, n: r.sub }); });
      if (hvRowsX.length) summary.addRow({ k: 'Home value: why the readings differ', n: _homeValueReadingsNote(hvRowsX) });

      // COHO's 10-year count, as the page's card shows it (paul 31 Dec 2026, "build the export fixes").
      var tenX = _tenRows(d.geography && d.geography.geoid);
      summary.addRow({});
      _sectionRow(summary.addRow({ k: tenX.head }));
      tenX.rows.forEach(function (r) { summary.addRow({ k: r.label, v: r.value == null ? UNAVAILABLE : r.value, n: r.note }); });

      // AMI gap: numbers as numbers (a real 0 stays 0), same labels as the PDF.
      summary.addRow({});
      _sectionRow(summary.addRow({ k: 'AMI gap & affordability', n: 'Source: ' + _amiGapSourceLine(d.amiGap) }));
      _amiGapRows(d).forEach(function (r) {
        // HUD's rows carry HUD's definition, never the Census method note, and the likely range the page shows.
        var note = /^hudShort/.test(r.key) ? (r.likely ? r.likely.charAt(0).toUpperCase() + r.likely.slice(1) + '. ' : '') + HUD_SHORT_NOTE : ((d.amiGap && d.amiGap.note) || '');
        summary.addRow({ k: r.label, v: r.value === null ? UNAVAILABLE : r.value, n: r.reason || note });
      });

      // The summary stops here: tax credit properties, the transit screen and the chapters' sources are for members.
      if (!free) {
      // LIHTC properties, QCT and DDA, as the page's cards show them.
      summary.addRow({});
      _sectionRow(summary.addRow({ k: 'LIHTC properties & opportunity factors' }));
      _lihtcRows(d).forEach(function (r) {
        var n = _numOrNull(String(r.display).replace(/,/g, ''));
        summary.addRow({ k: r.label, v: r.reason ? UNAVAILABLE : (n !== null && /^[\d,]+$/.test(r.display) ? n : r.display), n: r.reason || r.sub });
      });

      // Potential location: transit zone, as the page's panel shows it.
      summary.addRow({});
      _sectionRow(summary.addRow({ k: 'Potential location: transit zone (HB26-1065)', n: 'Screen only; see the designation row.' }));
      _transitZoneRows(d).forEach(function (r) {
        summary.addRow({ k: r.label, v: r.display, n: r.reason || (r.disclosure ? r.sub + '. ' + r.disclosure : r.sub) });
      });

      // Sources, with the vintages the PDF prints.
      var vint = d.vintages || {};
      summary.addRow({});
      _sectionRow(summary.addRow({ k: 'Methodology & sources' }));
      [
        ['ACS profile',    vint.acs],
        ['HUD CHAS',       vint.chas],
        ['LEHD workplace', vint.lehd],
        ['DOLA SYA',       vint.dola],
        ['HUD FMR',        vint.fmr],
        ['HUD Income Limits', vint.incomeLimits],
      ].forEach(function (r) { if (r[1]) summary.addRow({ k: r[0], v: r[1] }); });
      } else {
        summary.addRow({});
        _sectionRow(summary.addRow({ k: 'Methodology & sources' }));
        var fv = d.vintages || {};
        [['ACS profile', fv.acs], ['HUD CHAS', fv.chas]].forEach(function (r) { if (r[1]) summary.addRow({ k: r[0], v: r[1] }); });
      }

      _readableSheet(summary, { landscape: true });

      // Where the place is, and renter households beside the homes priced for them by income band: the two
      // pictures the place page's Overview draws, to the right of the figures.
      try {
        var sGeo = d.geography || {};
        var sGr = _gapRecordFor(sGeo.geoid);
        var sLoc = sGeo.combinedScreeningArea ? null : await _locatorPicture({
          geoid: sGeo.geoid,
          containingCounty: sGeo.containingCounty || (sGr && sGr.rec && sGr.rec.containing_county_fips) || null
        });
        var sGap = _gapPicture(sGeo.geoid);
        var picRow = 1;
        var putPic = function (pic, title, note, width) {
          summary.getCell(picRow, 5).value = title;
          summary.getCell(picRow, 5).font = { bold: true, color: { argb: 'FF096E65' } };
          var id = wb.addImage({ base64: pic.dataUrl, extension: 'png' });
          var h = Math.round(width * pic.h / pic.w);
          summary.addImage(id, { tl: { col: 4, row: picRow }, ext: { width: width, height: h } });
          var rowsTall = Math.ceil(h / 20) + 1;
          if (note) {
            summary.getCell(picRow + rowsTall + 1, 5).value = note;
            summary.getCell(picRow + rowsTall + 1, 5).font = { italic: true, size: 9, color: { argb: 'FF5A6A7C' } };
          }
          picRow += rowsTall + 3;
        };
        if (sLoc) putPic(sLoc, 'Where ' + (sGeo.label || 'the place') + ' is: ' + sLoc.county, '', 300);
        if (sGap) putPic(sGap, sGap.lead || sGap.title, sGap.note + ' Source: ' + sGap.source + '.', 620);
        if (sLoc || sGap) summary.getColumn(5).width = 14;
      } catch (e) { console.warn('[HNA] Summary pictures failed:', e); }

      // ── How the need figures fit together (audit F4) ──
      // Figures as numbers, not text, so they can be summed or charted. Projections: for members.
      var recon = free ? null : _needReconciliation();
      var used = { Summary: true };
      if (recon) {
        var rs = wb.addWorksheet('Need reconciliation');
        used['Need reconciliation'] = true;
        rs.columns = [
          { header: 'Measure',        key: 'm', width: 40 },
          { header: 'Homes',          key: 'h', width: 14 },
          { header: 'In figure used', key: 'u', width: 14 },
          { header: 'What it counts', key: 'c', width: 100 },
        ];
        rs.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
        rs.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF096E65' } };
        var numOrNull = function (v) { return (v == null || !Number.isFinite(Number(v))) ? null : Math.round(Number(v)); };
        recon.rows.forEach(function (r) {
          rs.addRow({ m: r.label, h: numOrNull(r.units), u: r.inFigure ? 'Yes' : 'No', c: r.unavailable || r.counts });
        });
        rs.addRow({});
        rs.addRow({ m: 'Figure used' + (recon.endYear ? ' (' + recon.endYear + ')' : ''), h: numOrNull(recon.used.units), c: recon.used.why });
        if (recon.withReplacement) {
          rs.addRow({ m: 'Figure used plus homes lost to age' + (recon.endYear ? ' (' + recon.endYear + ')' : ''), h: numOrNull(recon.withReplacement.units), c: recon.withReplacement.text });
        }
        rs.addRow({ m: 'Permit pace, homes per year', h: recon.permits.perYear == null ? null : Math.round(recon.permits.perYear * 10) / 10, c: recon.permits.text });
        rs.addRow({ m: 'Homes per year to reach figure used', h: recon.permits.neededPerYear == null ? null : Math.round(recon.permits.neededPerYear * 10) / 10 });
        rs.addRow({ m: 'Permit pace / needed per year', h: recon.permits.ratio == null ? null : Math.round(recon.permits.ratio * 100) / 100 });
        if (recon.households) rs.addRow({ m: 'Households chart change', h: numOrNull(recon.households.delta), c: recon.households.text });
        _readableSheet(rs, { landscape: true });
      }

      // ── One sheet per chart ──
      if (free) {
        // The SB24-174 basics, one sheet, the same rows as the PDF.
        var bs = wb.addWorksheet('SB24-174 basics');
        bs.columns = [{ header: 'Item', key: 'k', width: 56 }, { header: 'Value', key: 'v', width: 46 }];
        bs.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
        bs.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF096E65' } };
        var hh = [['Total households', _elText('statTotalHh')], ['Family households', _elText('statFamilyHh')], ['Average household size', _elText('statAvgHhSize')],
          ['Households with kids', _elText('statHhWithKids')], ['Households with seniors', _elText('statHhWithSeniors')], ['Residents with disability', _elText('statDisability')]];
        _sectionRow(bs.addRow({ k: 'Households (ACS DP02)' }));
        hh.forEach(function (r) { bs.addRow({ k: r[0], v: _isBlankText(r[1]) ? UNAVAILABLE : r[1] }); });
        bs.addRow({});
        _sectionRow(bs.addRow({ k: 'Existing housing stock (ACS DP04)' }));
        bs.addRow({ k: 'Current housing units', v: _isBlankText(d.housingStock && d.housingStock.baselineUnits) ? UNAVAILABLE : d.housingStock.baselineUnits });
        bs.addRow({ k: '% multifamily', v: d.housingStock && d.housingStock.pctMultifamily != null ? d.housingStock.pctMultifamily + '%' : UNAVAILABLE });
        bs.addRow({ k: '% single-family detached', v: d.housingStock && d.housingStock.pctSfDetached != null ? d.housingStock.pctSfDetached + '%' : UNAVAILABLE });
        _summaryBasicsSections(window.__HNA_summaryBasics, d).forEach(function (sec) {
          bs.addRow({});
          _sectionRow(bs.addRow({ k: sec.title, v: sec.note }));
          sec.rows.forEach(function (r) { bs.addRow({ k: r.label, v: r.value }); });
        });
        _readableSheet(bs, { landscape: true });
      }
      var harvested = free ? [] : _harvestChartsForExcel();
      harvested.forEach(function (chart) {
        var base = _safeSheetName(chart.title || chart.id);
        var name = base, n = 2;
        while (used[name]) name = _safeSheetName(base.slice(0, 28) + ' ' + (n++));
        used[name] = true;

        var sh = wb.addWorksheet(name);
        sh.getCell('A1').value = chart.title;
        sh.getCell('A1').font  = { bold: true, size: 14, color: { argb: 'FF096E65' } };
        sh.getCell('A2').value = 'Chart ID: #' + chart.id;
        sh.getCell('A2').font  = { italic: true, color: { argb: 'FF5A6A7C' }, size: 10 };

        var headerRow = [chart.category || 'Category'].concat(chart.series.map(function (sr) { return sr.name; }));
        sh.getRow(4).values = headerRow;
        sh.getRow(4).font = { bold: true, color: { argb: 'FFFFFFFF' } };
        sh.getRow(4).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF096E65' } };
        sh.getColumn(1).width = 22;
        for (var i = 0; i < chart.series.length; i++) sh.getColumn(i + 2).width = 16;

        chart.labels.forEach(function (label, rowIdx) {
          var row = [label].concat(chart.series.map(function (sr) {
            var v = sr.values[rowIdx];
            return Number.isFinite(v) ? v : null;
          }));
          sh.getRow(5 + rowIdx).values = row;
        });

        _readableSheet(sh, { headerRow: 4, freezeCols: 1, landscape: chart.series.length > 4 });

        // ExcelJS 4.4 cannot write chart objects (it has no addChart), so the
        // sheet carries a picture of the page's chart beside its data (paul,
        // 2 Dec 2026: the workbook had no charts). A chart that has not drawn
        // gets no picture, never a blank one.
        var shot = _chartPicture(chart.id, 760, 360);
        if (shot) {
          var imgId = wb.addImage({ base64: shot.dataUrl, extension: 'png' });
          sh.addImage(imgId, { tl: { col: chart.series.length + 2, row: 3 }, ext: { width: 640, height: Math.round(640 * shot.h / shot.w) } });
        }
      });

      // ── Sources and About ──
      // The same two sheets every table download on the site carries, read
      // from the source inventory, so maintenance mode and last change are
      // the inventory's, not a sentence typed here.
      var chartNote = 'Each chart sheet holds the data behind one of the page\u2019s charts, as a table, with a picture of the chart beside it. The picture is not a live Excel chart: select a table and use Insert > Chart in Excel to draw one you can edit. The Summary sheet also has a map of where the place is and the income band chart.';
      var meta = await _describeReport(d, free);
      if (meta && free) {
        // The summary: its own sources only, and what it is.
        var addSmall = function (name, rows, widths) {
          var sh = wb.addWorksheet(name);
          rows.forEach(function (r) { sh.addRow(r); });
          sh.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
          sh.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF096E65' } };
          widths.forEach(function (w, i) { sh.getColumn(i + 1).width = w; });
          _readableSheet(sh, { filter: name === 'Sources', landscape: widths.length > 2 });
        };
        addSmall('Sources', meta.sources, [34, 30, 40, 40, 60, 24, 16, 14, 60]);
        if (window.CohoBrand) window.CohoBrand.xlsxCover(wb, { title: wbTitle, rows: meta.about.slice(1).concat([['Not in this file', SUMMARY_NOT_IN]]) });
        else addSmall('About', meta.about.concat([['Not in this file', SUMMARY_NOT_IN]]), [26, 110]);
      } else if (meta) {
        var addTable = function (name, rows, widths) {
          var sh = wb.addWorksheet(name);
          rows.forEach(function (r) { sh.addRow(r); });
          sh.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
          sh.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF096E65' } };
          widths.forEach(function (w, i) { sh.getColumn(i + 1).width = w; });
          _readableSheet(sh, { filter: name === 'Sources', landscape: widths.length > 2 });
          return sh;
        };
        addTable('Sources', meta.sources, [34, 30, 40, 40, 60, 24, 16, 14, 60]);
        if (window.CohoBrand) window.CohoBrand.xlsxCover(wb, { title: wbTitle, rows: meta.about.slice(1).concat([['Chart sheets', chartNote], ['Not in this file', NOT_IN_FILE.xlsx]]) });
        else addTable('About', meta.about.concat([['Chart sheets', chartNote], ['Not in this file', NOT_IN_FILE.xlsx]]), [26, 110]);
      } else {
        var notes = wb.addWorksheet('Notes & sources');
        notes.columns = [{ header: 'Notes', key: 'n', width: 110 }];
        notes.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
        notes.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF096E65' } };
        var vl = d.vintages || {};
        [
          'Generated by COHO Analytics — Housing Needs Assessment.',
          'Data vintages: ' + [vl.acs, vl.chas, vl.lehd, vl.dola, vl.fmr, vl.incomeLimits].filter(Boolean).join('; ') + '.',
          free ? SUMMARY_NOT_IN : chartNote,
          'Source details, with how each is maintained, are on the site’s data sources page (dashboard-data-sources-ui.html).',
        ].forEach(function (line) { notes.addRow({ n: line }); });
        _readableSheet(notes);
        if (window.CohoBrand) window.CohoBrand.xlsxCover(wb, { title: wbTitle, rows: [['Place', (d.geography && d.geography.label) || ''], ['Downloaded', new Date().toISOString()], ['Notes', 'On the Notes & sources sheet.']] });
      }

      var buf  = await wb.xlsx.writeBuffer();
      var blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      _triggerDownload(blob, outFile);
      _showExportToast('Excel workbook downloaded ✓');
    } catch (e) {
      console.warn('[HNA] Excel export failed:', e);
      _showExportToast('Excel export failed — see console', 'warn');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  window.__HNA_exportExcel = _guardExport(exportExcel, 'workbook');

})();
