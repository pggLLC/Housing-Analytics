/**
 * export-panel.js — COHO Analytics
 * Reusable per-stage export panel component.
 *
 * Injects a panel of export buttons appropriate for the given workflow stage
 * and wires each button to the matching export function.
 *
 * Usage:
 *   ExportPanel.render('myContainerId', 'hsa', { projectName: 'Boulder Analysis', countyName: 'Boulder' });
 *   ExportPanel.exportCsv(data, 'my-data.csv');
 *
 * Requires: workflow-state.js (optional, used by exportFull)
 */
(function (global) {
  'use strict';

  /* ── CSS injection (once) ────────────────────────────────────────────────── */

  function ensureStyles() {
    if (document.getElementById('export-panel-styles')) { return; }
    var s = document.createElement('style');
    s.id = 'export-panel-styles';
    s.textContent = [
      '.ep-panel{',
        'background:var(--card);',
        'border:1px solid var(--border);',
        'border-radius:10px;',
        'padding:20px 24px;',
      '}',
      '.ep-panel h4{',
        'margin:0 0 12px;',
        'font-size:.9rem;',
        'color:var(--muted);',
        'text-transform:uppercase;',
        'letter-spacing:.05em;',
      '}',
      '.ep-btn-group{',
        'display:flex;',
        'gap:8px;',
        'flex-wrap:wrap;',
      '}',
      '.ep-btn{',
        'padding:9px 16px;',
        'border:1px solid var(--border);',
        'border-radius:6px;',
        'background:var(--bg2);',
        'cursor:pointer;',
        'font-size:.85rem;',
        'font-weight:600;',
        'color:var(--text);',
        'display:inline-flex;',
        'align-items:center;',
        'gap:6px;',
      '}',
      '.ep-btn:hover{',
        'border-color:var(--accent);',
        'color:var(--accent);',
      '}',
      '.ep-btn--primary{',
        'background:var(--accent);',
        'color: var(--on-accent, #fff);',
        'border-color:var(--accent);',
      '}',
      '.ep-btn--primary:hover{',
        'opacity:.9;',
      '}',
      '.ep-status{',
        'font-size:.8125rem;',
        'color:var(--muted);',
        'margin-top:8px;',
      '}'
    ].join('');
    document.head.appendChild(s);
  }

  /* ── Date stamp helper ───────────────────────────────────────────────────── */

  /** Stop each Chart.js chart inside node and draw it at once (no animation frame needed). */
  function _settleCharts(node) {
    var C = global.Chart;
    if (!C || !C.instances || !node) return;
    Object.keys(C.instances).forEach(function (k) {
      var ch = C.instances[k];
      if (!ch || !ch.canvas || !node.contains(ch.canvas)) return;
      try { ch.stop(); ch.resize(); ch.update('none'); } catch (_) { /* keep exporting */ }
    });
  }

  // The COHO Analytics logo for the PDF (js/components/coho-brand.js), loaded on first use. Never waits more
  // than 4 seconds; without it the PDF is the page picture alone, as before.
  var BRAND_BASE = (function () {
    try {
      var s = global.document && global.document.currentScript;
      return s && s.src ? s.src.replace(/js\/components\/export-panel\.js.*$/, '') : '';
    } catch (e) { return ''; }
  })();
  function _brandReady() {
    if (global.CohoBrand) return global.CohoBrand.ready();
    if (!global.document || !global.document.head) return Promise.resolve();
    return new Promise(function (done) {
      var t = global.document.createElement('script');
      t.src = BRAND_BASE + 'js/components/coho-brand.js';
      t.onload = function () { if (global.CohoBrand) global.CohoBrand.ready().then(done, done); else done(); };
      t.onerror = function () { done(); };
      global.document.head.appendChild(t);
      setTimeout(done, 4000);
    });
  }

  function _dateStamp() {
    var d  = new Date();
    var mm = d.getMonth() + 1;
    var dd = d.getDate();
    return d.getFullYear() + '-' +
      (mm < 10 ? '0' + mm : String(mm)) + '-' +
      (dd < 10 ? '0' + dd : String(dd));
  }

  /* ── Slug helper for filenames ───────────────────────────────────────────── */

  function _slug(str) {
    return (str || 'unknown')
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9-]/g, '');
  }

  /* ── Trigger a file download from a Blob ─────────────────────────────────── */

  function _triggerDownload(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a   = document.createElement('a');
    a.href     = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(url);
      if (a.parentNode) { a.parentNode.removeChild(a); }
    }, 1500);
  }

  /* ── Show a brief status message inside the panel ────────────────────────── */

  function _setStatus(statusEl, msg) {
    if (!statusEl) { return; }
    statusEl.textContent = msg;
    setTimeout(function () {
      if (statusEl.textContent === msg) { statusEl.textContent = ''; }
    }, 4000);
  }

  /* ── CSV helpers ─────────────────────────────────────────────────────────── */

  function _csvField(v) {
    var s = (v === null || v === undefined) ? '' : String(v);
    return '"' + s.replace(/"/g, '""') + '"';
  }

  /**
   * Convert a plain object or array of objects to a CSV string.
   * Plain object  → two-column rows: key, value
   * Array         → header row derived from first object keys, then data rows
   *
   * @param {Object|Array} data
   * @returns {string}
   */
  function _toCsv(data) {
    var rows = [];
    var i, key, keys;

    if (Array.isArray(data)) {
      if (data.length === 0) { return ''; }
      keys = Object.keys(data[0]);
      rows.push(keys.map(_csvField).join(','));
      for (i = 0; i < data.length; i++) {
        var row = [];
        var j;
        for (j = 0; j < keys.length; j++) {
          row.push(_csvField(data[i][keys[j]]));
        }
        rows.push(row.join(','));
      }
    } else {
      rows.push([_csvField('key'), _csvField('value')].join(','));
      for (key in data) {
        if (data.hasOwnProperty(key)) {
          rows.push([_csvField(key), _csvField(data[key])].join(','));
        }
      }
    }
    return rows.join('\r\n');
  }

  /* ── Button definitions per stage ───────────────────────────────────────── */

  var STAGE_BUTTONS = {
    hsa: [
      { label: 'Download HNA Summary (PDF)', icon: '\uD83D\uDCC4', primary: true,  action: 'pdf'  },
      { label: 'Export Data (CSV)',           icon: '\uD83D\uDCCA', primary: false, action: 'csv'  },
      { label: 'Export Snapshot (JSON)',      icon: '\uD83D\uDCBE', primary: false, action: 'json' }
    ],
    market: [
      { label: 'Download PMA Report (PDF)', icon: '\uD83D\uDCC4', primary: true,  action: 'pdf' },
      { label: 'Export Score Data (CSV)',   icon: '\uD83D\uDCCA', primary: false, action: 'csv' },
      { label: 'Export Market Data (JSON)', icon: '\uD83D\uDCBE', primary: false, action: 'json' }
    ],
    scenario: [
      { label: 'Download Scenario Report (PDF)', icon: '\uD83D\uDCC4', primary: true,  action: 'pdf'  },
      { label: 'Export Scenario Data (CSV)',      icon: '\uD83D\uDCCA', primary: false, action: 'csv'  },
      { label: 'Export Scenario (JSON)',           icon: '\uD83D\uDCBE', primary: false, action: 'json' }
    ],
    deal: [
      { label: 'Download Pro Forma (PDF)',   icon: '\uD83D\uDCC4', primary: true,  action: 'pdf'  },
      { label: 'Export Capital Stack (CSV)', icon: '\uD83D\uDCCA', primary: false, action: 'csv'  },
      { label: 'Export Deal Model (JSON)',   icon: '\uD83D\uDCBE', primary: false, action: 'json' }
    ],
    full: [
      { label: 'Export Full Project (JSON)', icon: '\uD83D\uDCBE', primary: true,  action: 'full' }
    ]
  };

  /* ── Wire a button click to the appropriate export function ─────────────── */

  function _wireButton(btn, action, stage, options, statusEl) {
    btn.addEventListener('click', function () {
      try {
        switch (action) {
          case 'pdf':
            ExportPanel['export' + stage.charAt(0).toUpperCase() + stage.slice(1)](options);
            break;
          case 'csv':
            var csvData = (options && options.extraData) ? options.extraData : {};
            var countySlug = _slug(options && options.countyName);
            ExportPanel.exportCsv(csvData, 'coho-' + stage + '-' + countySlug + '-' + _dateStamp() + '.csv');
            break;
          case 'json':
            var jsonData = (options && options.extraData) ? options.extraData : {};
            ExportPanel._exportJson(jsonData, stage, options);
            break;
          case 'full':
            ExportPanel.exportFull(options);
            break;
          default:
            console.warn('[ExportPanel] Unknown action: ' + action);
            return;
        }
        _setStatus(statusEl, 'Export started \u2713');
      } catch (e) {
        console.warn('[ExportPanel] Export action "' + action + '" failed:', e);
        _setStatus(statusEl, 'Export failed — see console for details.');
      }
    });
  }

  /* ── Internal JSON export helper ─────────────────────────────────────────── */

  function _exportJson(data, stage, options) {
    var countySlug = _slug(options && options.countyName);
    var filename   = 'coho-' + stage + '-' + countySlug + '-' + _dateStamp() + '.json';
    var blob = new Blob(
      [JSON.stringify(data, null, 2)],
      { type: 'application/json' }
    );
    _triggerDownload(blob, filename);
  }

  /* ══════════════════════════════════════════════════════════════════════════
   * Public API — window.ExportPanel
   * ══════════════════════════════════════════════════════════════════════════ */

  var ExportPanel = {

    /**
     * Render the export panel into a DOM container.
     *
     * @param {string} containerId  ID of the element to inject into.
     * @param {string} stage        'hsa' | 'market' | 'scenario' | 'deal' | 'full'
     * @param {Object} [options]
     * @param {string} [options.projectName]  Used in panel heading.
     * @param {string} [options.countyName]   Used in filenames.
     * @param {*}      [options.extraData]    Data passed to CSV / JSON exports.
     */
    render: function (containerId, stage, options) {
      ensureStyles();

      var container = document.getElementById(containerId);
      if (!container) {
        console.warn('[ExportPanel] Container not found: #' + containerId);
        return;
      }

      var buttons = STAGE_BUTTONS[stage];
      if (!buttons) {
        console.warn('[ExportPanel] Unknown stage: ' + stage);
        return;
      }

      var opts = options || {};

      // Build panel HTML
      var heading   = opts.projectName ? 'Export — ' + opts.projectName : 'Export';
      var statusId  = 'ep-status-' + containerId;
      var btnGroupId = 'ep-btngroup-' + containerId;

      var btnHtml = '';
      var i;
      for (i = 0; i < buttons.length; i++) {
        var b      = buttons[i];
        var cls    = 'ep-btn' + (b.primary ? ' ep-btn--primary' : '');
        var dataAct = ' data-ep-action="' + b.action + '"';
        btnHtml += '<button type="button" class="' + cls + '"' + dataAct + '>' +
                     '<span aria-hidden="true">' + b.icon + '</span>' +
                     b.label +
                   '</button>';
      }

      container.innerHTML =
        '<div class="ep-panel">' +
          '<h4>' + heading + '</h4>' +
          '<div class="ep-btn-group" id="' + btnGroupId + '">' +
            btnHtml +
          '</div>' +
          '<div class="ep-status" id="' + statusId + '" aria-live="polite"></div>' +
        '</div>';

      // Wire buttons
      var statusEl  = document.getElementById(statusId);
      var btnGroup  = document.getElementById(btnGroupId);
      var btnEls    = btnGroup ? btnGroup.querySelectorAll('.ep-btn') : [];

      for (i = 0; i < btnEls.length; i++) {
        var action = btnEls[i].getAttribute('data-ep-action');
        _wireButton(btnEls[i], action, stage, opts, statusEl);
      }
    },

    /* ── Stage-specific PDF exports ─────────────────────────────────────── */

    /**
     * Export HNA summary as PDF (html2canvas + jsPDF, falls back to print).
     * @param {Object} [options]
     */
    exportHsa: function (options) {
      ExportPanel._exportPdf('coho-hna-summary-' + _dateStamp() + '.pdf', options);
    },

    /**
     * Export PMA/market report as PDF.
     * @param {Object} [options]
     */
    exportMarket: function (options) {
      ExportPanel._exportPdf('coho-pma-report-' + _dateStamp() + '.pdf', options);
    },

    /**
     * Export scenario report as PDF.
     * @param {Object} [options]
     */
    exportScenario: function (options) {
      ExportPanel._exportPdf('coho-scenario-report-' + _dateStamp() + '.pdf', options);
    },

    /**
     * Export deal pro forma as PDF.
     * @param {Object} [options]
     */
    exportDeal: function (options) {
      return ExportPanel._exportPdf('coho-pro-forma-' + _dateStamp() + '.pdf', options);
    },

    /**
     * Export full project JSON from WorkflowState.exportProjectJSON().
     * @param {Object} [options]
     */
    exportFull: function (options) {
      if (global.WorkflowState && typeof global.WorkflowState.exportProjectJSON === 'function') {
        global.WorkflowState.exportProjectJSON();
      } else {
        // Fallback: export whatever extraData was supplied
        var data     = (options && options.extraData) ? options.extraData : {};
        var filename = 'coho-full-project-' + _dateStamp() + '.json';
        var blob = new Blob(
          [JSON.stringify(data, null, 2)],
          { type: 'application/json' }
        );
        _triggerDownload(blob, filename);
        console.warn('[ExportPanel] WorkflowState not available; exported extraData instead.');
      }
    },

    /**
     * Export an arbitrary data object as CSV.
     *
     * @param {Object|Array} data      Data to serialize (plain object or array of objects).
     * @param {string}       filename  Output filename.
     */
    exportCsv: function (data, filename) {
      var csv  = _toCsv(data);
      var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      _triggerDownload(blob, filename || 'coho-export-' + _dateStamp() + '.csv');
    },

    /* ── Internal PDF helper (not intended for direct use) ──────────────── */

    /**
     * PDF export via html2canvas + jsPDF, with window.print() fallback.
     * @param {string} filename
     * @param {Object} [options]  Unused today; reserved for caller-supplied node.
     */
    _exportPdf: function (filename, options) {
      // Pages that load the PDF libraries on demand (js/components/lazy-libs.js) get them here first.
      if (global.CohoLazy && (!global.html2canvas || !global.jspdf) && !(options && options.__lazyTried)) {
        var again = Object.assign({}, options, { __lazyTried: true });
        return global.CohoLazy.load('pdf').then(function () { return ExportPanel._exportPdf(filename, again); },
          function () { return ExportPanel._exportPdf(filename, again); });
      }
      if (!global.html2canvas || !global.jspdf) {
        console.warn('[ExportPanel] html2canvas/jsPDF not loaded; falling back to print().');
        global.print();
        return;
      }

      var jsPDF = global.jspdf.jsPDF;
      var node  = document.querySelector('main') || document.body;
      var bg    = '';
      try {
        bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#ffffff';
      } catch (_) {
        bg = '#ffffff';
      }

      // Draw every chart now, at its current size. A browser holds back animation
      // frames in a background tab, and Chart.js puts off resize and redraw until
      // one comes, so a capture could take a blank or stale chart (as HA #3067
      // found in the summary report).
      _settleCharts(node);

      // One page-sized JPEG slice per page (as js/deal-calculator-share.js does).
      // Placing one PNG of the whole page again on every page made a
      // ~490 MB file for the Deal Calculator, or failed outright.
      // A browser canvas comes back blank past about 32,000 px a side (65,535 in
      // Chromium): a phone-width calculator is ~47,000 px tall, so the scale is
      // capped to keep the capture under 30,000 px, and on a phone or tablet
      // under 16 million pixels in all (iPhone Safari's limit).
      var tall = Math.max(1, node.scrollHeight || (node.getBoundingClientRect ? node.getBoundingClientRect().height : 0) || 1);
      return _brandReady().then(function () { return global.html2canvas(node, { scale: Math.min(2, 30000 / tall, global.innerWidth < 800 ? Math.sqrt(16000000 / (tall * Math.max(1, node.scrollWidth || 1))) : Infinity), useCORS: true, backgroundColor: bg })
        .then(function (canvas) {
          var pdf     = new jsPDF({ orientation: 'p', unit: 'pt', format: 'letter' });
          var pageW   = pdf.internal.pageSize.getWidth();
          var pageH   = pdf.internal.pageSize.getHeight();
          // With the COHO Analytics brand the picture sits inside 40 pt margins, under the cover band on page 1,
          // with the running head and footer around it (js/components/coho-brand.js). Without it, edge to edge.
          var B       = global.CohoBrand;
          var M       = B ? 40 : 0;
          var firstTop = B ? B.pdfCover(pdf, { margin: M, kind: (options && options.kind) || 'Report' }) : 0;
          var ratio   = (pageW - 2 * M) / canvas.width;
          // Page height in canvas pixels for each page's free space; slice edges are rounded from it.
          var roomPx  = function (top) { return (pageH - M - top) / ratio; };
          for (var pageNo = 0, top = 0; top < canvas.height; pageNo++) {
            var yTop = pageNo === 0 ? firstTop : M;
            var h = Math.min(Math.round(top + roomPx(yTop)), canvas.height) - top;
            var slice = document.createElement('canvas');
            slice.width = canvas.width;
            slice.height = h;
            var sctx = slice.getContext && slice.getContext('2d');
            if (pageNo > 0) pdf.addPage();
            if (!sctx) {
              // No 2D canvas (a test DOM): place the whole capture, offset per page.
              pdf.addImage(canvas.toDataURL('image/png'), 'PNG', M, yTop - top * ratio, pageW - 2 * M, canvas.height * ratio);
              top += h;
              continue;
            }
            sctx.fillStyle = bg || '#ffffff';
            sctx.fillRect(0, 0, slice.width, h);
            sctx.drawImage(canvas, 0, top, canvas.width, h, 0, 0, canvas.width, h);
            pdf.addImage(slice.toDataURL('image/jpeg', 0.85), 'JPEG', M, yTop, pageW - 2 * M, h * ratio);
            top += h;
          }
          if (B) B.pdfFinish(pdf, { margin: M, title: (options && options.title) || global.document.title || '' });
          pdf.save(filename);
        }); })
        ['catch'](function (e) {
          console.warn('[ExportPanel] PDF export failed; falling back to print()', e);
          global.print();
        });
    },

    /**
     * Internal JSON export (exposed for _wireButton; prefer exportFull for
     * whole-project exports).
     * @private
     */
    _exportJson: _exportJson
  };

  /* ── Expose globally ────────────────────────────────────────────────────── */
  global.ExportPanel = ExportPanel;

}(typeof window !== 'undefined' ? window : this));
