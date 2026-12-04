/**
 * coho-brand.js — the COHO Analytics logo on every file the site makes.
 *
 * Why (paul, 4 Dec 2026): "all downloads should have a cohoanalytics logo", to a
 * research publisher's standard. One helper so every PDF, Excel workbook, CSV and
 * chart picture carries the same mark in the same place:
 *   - PDF: a white cover band on page 1 (full logo top left, clear space at least
 *     half the mark's height on every side, the kind of document at right), a
 *     running head with the short title and the small mark on every later page,
 *     and a footer on every page: "COHO Analytics · cohoanalytics.com" and
 *     "page of pages".
 *   - Excel: an "About" cover sheet first, with the logo picture at the top.
 *   - CSV: the table keeps its header on line 1; two brand lines go after one
 *     blank line under the data, so data tools still read it cleanly.
 *   - Chart and map pictures: a white strip under the picture with the source at
 *     left and the logo at right, never over the data.
 *
 * The logo files are assets/brand/: coho-logo-white.jpg and coho-mark-white.jpg
 * (on white, for PDFs, workbooks and pictures: small and opaque), coho-logo.png
 * and coho-mark.png (see-through, for the web pages and print).
 *
 * If the logo files cannot be read (offline, blocked), every function still
 * works and writes the name "COHO Analytics" in words instead of the picture:
 * a download never fails because of the brand.
 *
 * window.CohoBrand = { ready, pdfCover, pdfFinish, csvTail, csvAppend,
 *                      xlsxCover, canvasStrip, NAME, URL, TAGLINE, FILES }
 */
(function (global) {
  'use strict';

  var NAME = 'COHO Analytics';
  var URL_TEXT = 'cohoanalytics.com';
  var TAGLINE = 'Data | Insight | Growth';
  var LOGO_RATIO = 720 / 225; // width / height of coho-logo-white.jpg
  // Slate ink and sky rule of the site palette (no gold).
  var INK = [18, 18, 18], MUTE = [86, 97, 107], SLATE = [46, 90, 115], SKY = [140, 196, 224], RULE = [207, 217, 223];

  // Where this script was served from, so the logo is found from any page depth (hub pages, member pages).
  var BASE = (function () {
    try {
      var s = global.document && (global.document.currentScript ||
        Array.prototype.slice.call(global.document.getElementsByTagName('script')).filter(function (x) { return /coho-brand\.js/.test(x.src); })[0]);
      if (s && s.src) return s.src.replace(/js\/components\/coho-brand\.js.*$/, '');
    } catch (e) { /* fall through */ }
    return '';
  })();
  var FILES = {
    logoJpg: 'assets/brand/coho-logo-white.jpg',
    markJpg: 'assets/brand/coho-mark-white.jpg',
    logoPng: 'assets/brand/coho-logo.png',
    markPng: 'assets/brand/coho-mark.png'
  };

  var cache = {};
  function readAsDataUrl(path) {
    if (cache[path]) return cache[path];
    cache[path] = (typeof fetch === 'function' ? fetch(BASE + path) : Promise.reject(new Error('no fetch')))
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.blob(); })
      .then(function (b) {
        return new Promise(function (resolve, reject) {
          var fr = new FileReader();
          fr.onload = function () { resolve(String(fr.result)); };
          fr.onerror = function () { reject(fr.error); };
          fr.readAsDataURL(b);
        });
      })
      .catch(function () { return null; });
    return cache[path];
  }
  function loadImage(src) {
    return new Promise(function (resolve) {
      if (!src || typeof Image === 'undefined') { resolve(null); return; }
      var im = new Image();
      im.onload = function () { resolve(im); };
      im.onerror = function () { resolve(null); };
      im.src = src;
    });
  }

  var images = { logo: null, mark: null };
  var readyPromise = null;
  // How long a download waits for the logo before it goes ahead with the name in words.
  var WAIT_MS = 4000;
  // Resolves when the logo pictures are read, known to be missing, or after WAIT_MS, whichever is first:
  // a stalled logo request never holds up a file (Codex P2, #3202). Never rejects. A logo that arrives
  // after the wait is still kept, so the next download carries it.
  function ready() {
    if (!readyPromise) {
      var read = Promise.all([readAsDataUrl(FILES.logoJpg), readAsDataUrl(FILES.markJpg)]).then(function (r) {
        images.logo = r[0]; images.mark = r[1];
        return images;
      });
      readyPromise = Promise.race([read, new Promise(function (resolve) { setTimeout(function () { resolve(images); }, WAIT_MS); })]);
    }
    return readyPromise;
  }
  // Start reading as soon as the script loads, so a synchronous writer usually finds them ready.
  if (global.document) ready();

  function today() {
    var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function longDate(d) {
    return (d || new Date()).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  }
  // The standard PDF fonts hold Latin-1 only.
  function latin(s) {
    return String(s == null ? '' : s).replace(/[‐-―−]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
      .replace(/…/g, '...').replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');
  }

  /* ── PDF (jsPDF, points) ─────────────────────────────────────────── */

  var BAND = 78;       // cover band height on page 1
  var LOGO_W = 118;    // 1.64 in: never smaller than 1.25 in (90 pt)
  // Page 1 cover band. Draws on the current page; returns the y where the writer should start.
  //   o = { kind: 'Research brief', margin: 40 }
  function pdfCover(pdf, o) {
    o = o || {};
    var W = pdf.internal.pageSize.getWidth(), m = o.margin == null ? 40 : o.margin;
    var h = LOGO_W / LOGO_RATIO; // ~37 pt
    var top = (BAND - h) / 2;    // ~20 pt: more than half the mark's height (h / 2)
    pdf.setFillColor(255, 255, 255); pdf.rect(0, 0, W, BAND, 'F');
    if (images.logo) {
      try { pdf.addImage(images.logo, 'JPEG', m, top, LOGO_W, h, 'coho-logo', 'FAST'); } catch (e) { images.logo = null; }
    }
    if (!images.logo) {
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(16); pdf.setTextColor(SLATE[0], SLATE[1], SLATE[2]);
      pdf.text(NAME, m, BAND / 2 + 5);
    }
    if (o.kind) {
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(9); pdf.setTextColor(SLATE[0], SLATE[1], SLATE[2]);
      pdf.text(latin(o.kind), W - m, BAND / 2 + 3, { align: 'right' });
    }
    pdf.setDrawColor(SKY[0], SKY[1], SKY[2]); pdf.setLineWidth(2); pdf.line(0, BAND, W, BAND);
    pdf.setLineWidth(0.5);
    pdf.setTextColor(INK[0], INK[1], INK[2]);
    return BAND + 22;
  }

  // Running head on pages 2+ and a footer on every page. Call once, after the last page is written.
  // Writers keep at least 36 pt free at the top and bottom of each page (all of COHO's keep 40).
  //   o = { title: 'Short title', margin: 40, skipHeadOnFirst: true }
  function pdfFinish(pdf, o) {
    o = o || {};
    var n = pdf.internal.getNumberOfPages();
    var W = pdf.internal.pageSize.getWidth(), H = pdf.internal.pageSize.getHeight(), m = o.margin == null ? 40 : o.margin;
    var title = latin(o.title || NAME);
    if (title.length > 90) title = title.slice(0, 87) + '...';
    for (var i = 1; i <= n; i++) {
      pdf.setPage(i);
      if (i > 1) {
        pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7.5); pdf.setTextColor(MUTE[0], MUTE[1], MUTE[2]);
        pdf.text(title, m, 20);
        if (images.mark) {
          try { pdf.addImage(images.mark, 'JPEG', W - m - 13, 9, 13, 13, 'coho-mark', 'FAST'); } catch (e) { images.mark = null; }
        }
        if (!images.mark) { pdf.setFont('helvetica', 'bold'); pdf.text(NAME, W - m, 20, { align: 'right' }); }
        pdf.setDrawColor(RULE[0], RULE[1], RULE[2]); pdf.setLineWidth(0.5); pdf.line(m, 27, W - m, 27);
      }
      pdf.setDrawColor(RULE[0], RULE[1], RULE[2]); pdf.setLineWidth(0.5); pdf.line(m, H - 31, W - m, H - 31);
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7.5); pdf.setTextColor(MUTE[0], MUTE[1], MUTE[2]);
      pdf.text(NAME + '  \u00B7  ' + URL_TEXT + '  \u00B7  Downloaded ' + longDate(), m, H - 20);
      pdf.text(i + ' of ' + n, W - m, H - 20, { align: 'right' });
    }
    pdf.setTextColor(INK[0], INK[1], INK[2]);
    return pdf;
  }

  /* ── CSV ──────────────────────────────────────────────────────────── */

  // The two brand lines that close a CSV, as rows of one cell each (a blank row first).
  //   o = { title, original: 'Census ACS 5-year; HUD CHAS', date: 'YYYY-MM-DD' }
  function csvTail(o) {
    o = o || {};
    var first = 'Source: ' + NAME + ' (' + URL_TEXT + ')' + (o.title ? ', \u201C' + String(o.title) + '\u201D' : '');
    var second = 'Downloaded ' + (o.date || today()) + '.' + (o.original ? ' Original data: ' + o.original + '.' : '');
    return [[], [first], [second]];
  }
  function csvField(v) {
    if (v === null || v === undefined) return '';
    var s = String(v);
    return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  // Add the brand lines to finished CSV text, keeping its line ending.
  function csvAppend(text, o) {
    var t = String(text || '');
    var eol = /\r\n/.test(t) ? '\r\n' : '\n';
    if (t && !/\n$/.test(t)) t += eol;
    return t + csvTail(o).map(function (r) { return r.map(csvField).join(','); }).join(eol) + eol;
  }

  /* ── Excel (ExcelJS) ──────────────────────────────────────────────── */

  // A cover sheet named "About", first in the workbook, with the logo at the top and two columns of facts below.
  //   rows = [[label, value], ...]. If the workbook already has an "About" sheet, the rows go on the new cover
  //   and the old sheet is renamed "About (details)" so nothing it held is lost.
  function xlsxCover(wb, o) {
    o = o || {};
    var old = wb.getWorksheet && wb.getWorksheet('About');
    if (old) old.name = 'About (details)';
    var ws = wb.addWorksheet('About', { views: [{ showGridLines: false }], properties: { tabColor: { argb: 'FF2E5A73' } },
      // Prints on one page width, so the logo and the facts stay together.
      pageSetup: { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.6, right: 0.6, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 } } });
    var n = 0;
    function row(values, style) {
      var r = ws.addRow(values); n++;
      // ExcelJS hands back the row it wrote; use it rather than counting rows.
      if (!r || typeof r.getCell !== 'function') r = ws.getRow ? ws.getRow(n) : null;
      if (r && style) Object.keys(style).forEach(function (k) { r[k] = style[k]; });
      return r;
    }
    if (ws.getColumn) {
      var c1 = ws.getColumn(1), c2 = ws.getColumn(2);
      c1.width = 22; c2.width = 90;
      c1.alignment = { wrapText: true, vertical: 'top' };
      c2.alignment = { wrapText: true, vertical: 'top' };
    }
    var pictured = false;
    if (images.logo && typeof wb.addImage === 'function' && typeof ws.addImage === 'function') {
      try {
        var id = wb.addImage({ base64: images.logo, extension: 'jpeg' });
        // 240 x 75 px over rows 1-5, with clear space around it.
        ws.addImage(id, { tl: { col: 0.15, row: 0.4 }, ext: { width: 240, height: 75 } });
        pictured = true;
      } catch (e) { pictured = false; }
    }
    if (pictured) { for (var i = 0; i < 6; i++) row([], { height: 17 }); }
    else {
      row([NAME], { font: { bold: true, size: 16, color: { argb: 'FF2E5A73' } } });
      row([TAGLINE], { font: { color: { argb: 'FF56616B' } } });
      row([]);
    }
    var LABEL = { bold: true, color: { argb: 'FF2E5A73' } };
    function fact(label, value) {
      var r = row([String(label), value == null ? '' : value]);
      if (r && r.getCell) {
        r.getCell(1).font = LABEL;
        r.getCell(1).alignment = { wrapText: true, vertical: 'top' };
        r.getCell(2).alignment = { wrapText: true, vertical: 'top' };
      }
    }
    if (o.title) {
      var t = row([String(o.title)]);
      if (t && t.getCell) t.getCell(1).font = { bold: true, size: 14 };
      if (t && t.number && typeof ws.mergeCells === 'function') { try { ws.mergeCells(t.number, 1, t.number, 2); } catch (e) { /* one cell is fine */ } }
      row([]);
    }
    (o.rows || []).forEach(function (p) { if (p) fact(p[0], p[1]); });
    row([]);
    fact('Made by', NAME + ' (' + URL_TEXT + ')');
    // First tab, and the one that opens: ExcelJS writes sheets in orderNo order.
    (wb.worksheets || []).forEach(function (s) { if (s !== ws) s.orderNo = (s.orderNo || 0) + 1; });
    ws.orderNo = 0;
    wb.views = [{ x: 0, y: 0, width: 10000, height: 20000, firstSheet: 0, activeTab: 0, visibility: 'visible' }];
    return ws;
  }

  /* ── Chart and map pictures ───────────────────────────────────────── */

  // A new canvas: the picture, then a white strip with the source at left and the logo at right.
  // Synchronous; uses the logo only if it has been read (ready() resolved), else the name in words.
  //   o = { source: 'Census ACS 5-year, 2019-23' }
  var logoImg = null;
  function canvasStrip(canvas, o) {
    o = o || {};
    if (!canvas || !global.document) return canvas;
    var w = canvas.width, scale = Math.max(1, w / 900), strip = Math.round(44 * scale);
    var out = global.document.createElement('canvas');
    out.width = w; out.height = canvas.height + strip;
    var c = out.getContext && out.getContext('2d');
    if (!c) return canvas;
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, out.width, out.height);
    c.drawImage(canvas, 0, 0);
    c.fillStyle = 'rgb(207,217,223)'; c.fillRect(0, canvas.height, w, Math.max(1, Math.round(scale)));
    var pad = Math.round(12 * scale), mid = canvas.height + strip / 2;
    c.fillStyle = 'rgb(86,97,107)';
    c.font = Math.round(12 * scale) + 'px system-ui, -apple-system, "Segoe UI", sans-serif';
    c.textBaseline = 'middle';
    var lh = Math.round(26 * scale), lw = Math.round(lh * LOGO_RATIO);
    var maxText = w - pad * 3 - lw;
    var src = String(o.source || '');
    while (src && c.measureText(src).width > maxText) src = src.slice(0, -2);
    if (src && src !== String(o.source || '')) src = src.slice(0, -1) + '…';
    if (src) c.fillText(src, pad, mid);
    if (logoImg) c.drawImage(logoImg, w - pad - lw, mid - lh / 2, lw, lh);
    else {
      c.fillStyle = 'rgb(46,90,115)'; c.font = 'bold ' + Math.round(13 * scale) + 'px system-ui, sans-serif';
      c.textAlign = 'right'; c.fillText(NAME, w - pad, mid);
    }
    return out;
  }
  ready().then(function (im) { return loadImage(im.logo); }).then(function (img) { logoImg = img; });

  global.CohoBrand = {
    ready: ready,
    pdfCover: pdfCover,
    pdfFinish: pdfFinish,
    csvTail: csvTail,
    csvAppend: csvAppend,
    xlsxCover: xlsxCover,
    canvasStrip: canvasStrip,
    longDate: longDate,
    NAME: NAME,
    URL: URL_TEXT,
    TAGLINE: TAGLINE,
    FILES: FILES,
    COVER_HEIGHT: BAND + 22
  };
})(typeof window !== 'undefined' ? window : globalThis);
