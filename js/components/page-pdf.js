/**
 * page-pdf.js — "Download PDF" for a reading page (research briefs, guides, papers).
 *
 * Why (paul, 4 Dec 2026: "allow each research page to have a download", "utterly ux
 * professional"): the browser's print dialog is not a download, and a picture of the
 * page is not a document. This writes a real PDF from the page's own text, the way a
 * research publisher's file reads:
 *   - page 1: the COHO Analytics cover band (js/components/coho-brand.js), then the
 *     title, the publisher and dates, and the page's text in order;
 *   - headings, paragraphs, lists and tables as text (searchable, copyable), each
 *     table with its header repeated on a new page;
 *   - figures (pictures, charts and diagrams drawn on the page) numbered, with their
 *     captions, so a figure cut out of the file still carries its source;
 *   - links in the Sources written out in full, and clickable;
 *   - a "How to cite" line at the end; the running head and a footer with the
 *     publisher, web address, download date and page of pages on every page.
 * It reads what is on the page and works out nothing. Closed folds are included:
 * the file is the whole page. Controls, menus and maps are left out (a map says
 * where to see it).
 *
 * window.CohoPagePdf.build({ root, title, kind, meta, url, cite }) -> Promise<jsPDF>
 * window.CohoPagePdf.download(opts) -> Promise (saves opts.filename or a name from the title)
 * window.CohoPagePdf.button(opts) -> an HTML string for the page's Download PDF button
 */
(function (global) {
  'use strict';

  var JSPDF_URL = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js';
  var BASE = (function () {
    try {
      var s = global.document && (global.document.currentScript ||
        Array.prototype.slice.call(global.document.getElementsByTagName('script')).filter(function (x) { return /page-pdf\.js/.test(x.src); })[0]);
      if (s && s.src) return s.src.replace(/js\/components\/page-pdf\.js.*$/, '');
    } catch (e) { /* fall through */ }
    return '';
  })();

  // Letter, 0.75 in margins: a reading measure of about 90 characters at 10 pt.
  var M = 54, BODY = 10, LH = 1.42;
  // Space between blocks, scaled down only when that keeps a last page from holding a line or two (see build).
  var SP = 1;
  // A last page filled less than this (of its writing height) is an orphan worth pulling back (Codex V4, 6 Dec 2026).
  var ORPHAN_FILL = 0.25;
  var FITS = [[1.42, 1], [1.36, 0.8], [1.32, 0.6]];
  // A figure is drawn at the page's full measure (612 - 2 x 54 = 504 pt = 672 CSS px), whatever the width
  // it had on screen: a phone's narrow figure is not carried into the file (Codex P2, #3203).
  var FIG_PX = (612 - 2 * M) / 0.75;
  var INK = [18, 18, 18], MUTE = [86, 97, 107], SLATE = [46, 90, 115], LINK = [31, 95, 140], RULE = [207, 217, 223], SKYFILL = [236, 245, 250];

  var loading = {};
  function loadScript(src, ready) {
    if (ready()) return Promise.resolve();
    if (loading[src]) return loading[src];
    loading[src] = new Promise(function (resolve, reject) {
      var s = global.document.createElement('script');
      s.src = src; s.async = true;
      s.onload = function () { ready() ? resolve() : reject(new Error('loaded but not ready: ' + src)); };
      s.onerror = function () { reject(new Error('could not load ' + src)); };
      global.document.head.appendChild(s);
    });
    loading[src].catch(function () { delete loading[src]; });
    return loading[src];
  }
  function ensure() {
    var pdf = loadScript(JSPDF_URL, function () { return !!(global.jspdf && global.jspdf.jsPDF); });
    // The logo never holds up the file: 4 seconds at most, then the name in words.
    var brand = Promise.race([
      loadScript(BASE + 'js/components/coho-brand.js', function () { return !!global.CohoBrand; }).then(function () { return global.CohoBrand.ready(); }),
      new Promise(function (r) { setTimeout(r, 4000); })
    ]).catch(function () {});
    return Promise.all([pdf, brand]);
  }

  // The standard PDF fonts hold Latin-1 only: swap what they lack, drop what has no swap.
  var GLYPHS = [
    [/[‐‑‒–—―−]/g, '-'], [/[‘’‛′]/g, "'"], [/[“”″]/g, '"'], [/…/g, '...'], [/[•▪●◦▸▶►]/g, '-'],
    [/≤/g, '<='], [/≥/g, '>='], [/[←]/g, '<-'], [/[→➜➡]/g, '->'], [/[↑]/g, 'up'], [/[↓]/g, 'down'], [/[≈]/g, '~'],
    [/[≠]/g, '!='], [/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' '], [/[✓✔]/g, 'Yes'], [/[✗✘]/g, 'No'], [/[⚠]️?/g, '!']
  ];
  function clean(s) {
    var t = String(s == null ? '' : s);
    GLYPHS.forEach(function (g) { t = t.replace(g[0], g[1]); });
    t = t.replace(/[\uD800-\uDFFF]/g, '').replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');
    return t.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  // A block's own text. Buttons and other left-out parts inside it are taken out first, so a control's
  // label (the date line's own Download PDF, which reads "Making the PDF..." while it works) never runs
  // into the text (Codex P1, #3203).
  function textOf(el) {
    var t;
    if (el.querySelector && el.querySelector(SKIP)) {
      var copy = el.cloneNode(true);
      Array.prototype.forEach.call(copy.querySelectorAll(SKIP), function (x) { x.remove(); });
      t = copy.textContent;
    } else {
      t = el.innerText != null && el.isConnected ? el.innerText : el.textContent;
    }
    return clean(t).replace(/\s*\n\s*/g, ' ');
  }

  /* ── The writer ───────────────────────────────────────────────────── */

  function Writer(pdf, o) {
    this.pdf = pdf; this.o = o;
    this.W = pdf.internal.pageSize.getWidth(); this.H = pdf.internal.pageSize.getHeight();
    this.width = this.W - 2 * M; this.y = M; this.bottom = this.H - M;
    this.figures = 0; this.pages = 1;
  }
  Writer.prototype.newPage = function () { this.pdf.addPage(); this.pages++; this.y = M + 6; };
  Writer.prototype.room = function (h) { if (this.y + h > this.bottom) { this.newPage(); return true; } return false; };
  Writer.prototype.font = function (size, style, color) {
    this.pdf.setFont('helvetica', style || 'normal'); this.pdf.setFontSize(size);
    var c = color || INK; this.pdf.setTextColor(c[0], c[1], c[2]);
  };
  Writer.prototype.lines = function (t, size, width) { this.pdf.setFontSize(size); return this.pdf.splitTextToSize(clean(t), width || this.width); };
  Writer.prototype.para = function (t, size, style, color, indent, after) {
    t = clean(t); if (!t) return;
    size = size || BODY; indent = indent || 0;
    this.font(size, style, color);
    var self = this, lines = this.pdf.splitTextToSize(t, this.width - indent);
    // No single line left alone at the foot of a page.
    if (lines.length > 1) this.room(size * LH * 2);
    lines.forEach(function (line) {
      self.room(size * LH);
      self.pdf.text(line, M + indent, self.y + size);
      self.y += size * LH;
    });
    this.y += (after == null ? 5 : after) * SP;
  };
  Writer.prototype.heading = function (t, level) {
    t = clean(t); if (!t) return;
    var size = { 2: 14, 3: 11.5, 4: 10.5 }[level] || 10.5;
    // A heading stays with at least three lines of what follows.
    this.room(size * LH + BODY * LH * 3 + 12);
    this.y += (level <= 2 ? 10 : 6) * SP;
    this.para(t, size, 'bold', level <= 2 ? SLATE : INK, 0, level <= 2 ? 3 : 2);
    if (level <= 2) {
      this.pdf.setDrawColor(140, 196, 224); this.pdf.setLineWidth(1.2);
      this.pdf.line(M, this.y, M + 28, this.y); this.y += 8;
    }
  };
  Writer.prototype.bullet = function (t, depth, marker) {
    t = clean(t); if (!t) return;
    var indent = (marker === '-' ? 14 : 20) + depth * 14;
    this.font(BODY, 'normal', INK);
    var lines = this.pdf.splitTextToSize(t, this.width - indent);
    this.room(BODY * LH * Math.min(2, lines.length));
    this.pdf.text(marker, M + indent - 5, this.y + BODY, { align: 'right' });
    var self = this;
    lines.forEach(function (line) { self.room(BODY * LH); self.pdf.text(line, M + indent, self.y + BODY); self.y += BODY * LH; });
    this.y += 2.5;
  };
  Writer.prototype.link = function (url, indent) {
    this.font(8, 'normal', LINK);
    var self = this, lines = this.pdf.splitTextToSize(url, this.width - (indent || 0));
    lines.forEach(function (line) {
      self.room(8 * LH);
      if (self.pdf.textWithLink) self.pdf.textWithLink(line, M + (indent || 0), self.y + 8, { url: url });
      else self.pdf.text(line, M + (indent || 0), self.y + 8);
      self.y += 8 * LH;
    });
    this.y += 2;
  };
  Writer.prototype.caption = function (t) {
    this.figures++;
    var lead = 'Figure ' + this.figures + '.';
    this.para(lead + (t ? ' ' + t : ''), 8.5, 'normal', MUTE, 0, 10);
  };
  Writer.prototype.image = function (pic) {
    var w = Math.min(this.width, pic.w * 0.75), h = w * pic.h / pic.w;
    var max = this.bottom - M - 40;
    if (h > max) { h = max; w = h * pic.w / pic.h; }
    this.room(h + 8);
    this.pdf.addImage(pic.data, pic.type || 'PNG', M, this.y, w, h, undefined, 'FAST');
    this.y += h + 6;
  };
  Writer.prototype.table = function (rows, headRows, caption) {
    if (!rows.length) return;
    var pdf = this.pdf, self = this, size = 8.5, pad = 4;
    var n = rows.reduce(function (a, r) { return Math.max(a, r.length); }, 0);
    if (!n) return;
    // Widths follow each column's longest text, within a floor and a cap, scaled to the measure.
    // No column is narrower than its longest word, so a header never breaks mid-word; a wide
    // table steps the type down (to 7 pt at the least) before it gives that up.
    var cols, want, floor;
    function measure() {
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(size);
      want = []; floor = [];
      for (var c = 0; c < n; c++) {
        var longest = 0, word = 0;
        rows.forEach(function (r) {
          var t = clean(r[c] || '');
          longest = Math.max(longest, Math.min(pdf.getTextWidth(t), 220));
          t.split(/\s+/).forEach(function (wd) { word = Math.max(word, pdf.getTextWidth(wd)); });
        });
        floor.push(word + pad * 2 + 1);
        want.push(Math.max(46, longest + pad * 2, word + pad * 2 + 1));
      }
    }
    measure();
    while (size > 7 && floor.reduce(function (a, b) { return a + b; }, 0) > this.width) { size -= 0.5; measure(); }
    var sum = want.reduce(function (a, b) { return a + b; }, 0);
    if (sum <= this.width) cols = want.map(function (x) { return x * self.width / sum; });
    else {
      // Give each column its floor, then share what is left by how much more each wants.
      var fsum = floor.reduce(function (a, b) { return a + b; }, 0), spare = Math.max(0, this.width - fsum);
      var extra = want.map(function (x, i) { return x - floor[i]; }), esum = extra.reduce(function (a, b) { return a + b; }, 0) || 1;
      cols = floor.map(function (f, i) { return fsum > self.width ? f * self.width / fsum : f + spare * extra[i] / esum; });
    }
    if (caption) { this.room(9 * LH + 40); this.y += 4; this.para(caption, 9, 'bold', INK, 0, 3); }
    function layout(r, head) {
      pdf.setFont('helvetica', head ? 'bold' : 'normal'); pdf.setFontSize(size);
      var cells = cols.map(function (cw, i) { return pdf.splitTextToSize(clean(r[i] || ''), cw - pad * 2); });
      var h = Math.max.apply(null, cells.map(function (l) { return l.length; })) * size * 1.3 + pad * 2;
      return { cells: cells, h: h, head: head };
    }
    function draw(L) {
      var x = M;
      if (L.head) { pdf.setFillColor(SKYFILL[0], SKYFILL[1], SKYFILL[2]); pdf.rect(M, self.y, self.width, L.h, 'F'); }
      self.font(size, L.head ? 'bold' : 'normal', INK);
      L.cells.forEach(function (lines, i) {
        pdf.text(lines, x + pad, self.y + pad + size, { lineHeightFactor: 1.3 });
        x += cols[i];
      });
      self.y += L.h;
      pdf.setDrawColor(RULE[0], RULE[1], RULE[2]); pdf.setLineWidth(0.5); pdf.line(M, self.y, M + self.width, self.y);
    }
    var heads = rows.slice(0, headRows).map(function (r) { return layout(r, true); });
    var headH = heads.reduce(function (a, L) { return a + L.h; }, 0);
    this.room(headH + size * 3 + pad * 2);
    heads.forEach(draw);
    rows.slice(headRows).forEach(function (r) {
      var L = layout(r, false);
      if (self.y + L.h > self.bottom) { self.newPage(); heads.forEach(draw); }
      draw(L);
    });
    this.y += 10;
  };

  /* ── Pictures from the page ───────────────────────────────────────── */

  function canvasPic(cv) {
    try {
      if (!cv.width || !cv.height) return null;
      var out = global.document.createElement('canvas');
      out.width = cv.width; out.height = cv.height;
      var c = out.getContext('2d');
      c.fillStyle = '#ffffff'; c.fillRect(0, 0, out.width, out.height);
      c.drawImage(cv, 0, 0);
      var r = cv.getBoundingClientRect();
      return { data: out.toDataURL('image/png'), w: r.width || cv.width, h: r.height || cv.height, type: 'PNG' };
    } catch (e) { return null; }
  }
  function loadImg(src) {
    return new Promise(function (resolve) {
      var im = new Image();
      im.onload = function () { resolve(im); };
      im.onerror = function () { resolve(null); };
      im.src = src;
    });
  }
  function rasterize(src, w, h) {
    return loadImg(src).then(function (im) {
      if (!im) return null;
      var scale = 2, cv = global.document.createElement('canvas');
      w = w || im.naturalWidth || im.width; h = h || im.naturalHeight || im.height;
      if (!w || !h) return null;
      cv.width = Math.round(w * scale); cv.height = Math.round(h * scale);
      var c = cv.getContext('2d');
      c.fillStyle = '#ffffff'; c.fillRect(0, 0, cv.width, cv.height);
      try { c.drawImage(im, 0, 0, cv.width, cv.height); return { data: cv.toDataURL('image/png'), w: w, h: h, type: 'PNG' }; } catch (e) { return null; }
    });
  }
  // An inline SVG drawn with the page's CSS: copy the styles it is drawn with onto a copy, then draw the copy.
  var SVG_PROPS = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-opacity', 'opacity', 'font-size', 'font-family', 'font-weight', 'text-anchor', 'dominant-baseline', 'visibility', 'display'];
  function svgPic(svg) {
    try {
      var r = svg.getBoundingClientRect();
      if (!r.width || !r.height) return Promise.resolve(null);
      var copy = svg.cloneNode(true);
      var src = [svg].concat(Array.prototype.slice.call(svg.querySelectorAll('*')));
      var dst = [copy].concat(Array.prototype.slice.call(copy.querySelectorAll('*')));
      src.forEach(function (el, i) {
        var cs = global.getComputedStyle(el), d = dst[i];
        if (!d || !d.style) return;
        SVG_PROPS.forEach(function (p) { var v = cs.getPropertyValue(p); if (v) d.style.setProperty(p, v); });
        if (el.tagName && /^(text|tspan)$/i.test(el.tagName)) d.style.setProperty('fill', cs.getPropertyValue('fill') || cs.getPropertyValue('color'));
      });
      copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      // Drawn again at the full measure: a drawing scales without blur, so it is not tied to the screen's width.
      if (!copy.getAttribute('viewBox')) copy.setAttribute('viewBox', '0 0 ' + r.width + ' ' + r.height);
      var w = FIG_PX, h = FIG_PX * r.height / r.width;
      copy.setAttribute('width', w); copy.setAttribute('height', h);
      var xml = new XMLSerializer().serializeToString(copy);
      return rasterize('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml), w, h);
    } catch (e) { return Promise.resolve(null); }
  }
  // A picture further down the page may not have loaded yet (lazy loading, or a reader who
  // presses Download straight away): load it first, then size it by its own shape.
  function imgPic(img) {
    try { if (img.loading === 'lazy') img.loading = 'eager'; } catch (e) { /* older browsers */ }
    var loaded = img.complete && img.naturalWidth ? Promise.resolve() : new Promise(function (resolve) {
      img.addEventListener('load', resolve, { once: true });
      img.addEventListener('error', resolve, { once: true });
      setTimeout(resolve, 8000);
    });
    return loaded.then(function () {
      var nw = img.naturalWidth, nh = img.naturalHeight;
      if (!nw || !nh) return null;
      return rasterize(img.currentSrc || img.src, FIG_PX, FIG_PX * nh / nw);
    });
  }

  /* ── Reading the page in order ────────────────────────────────────── */

  var SKIP = 'script, style, noscript, template, nav, button, input, select, textarea, form, label, dialog, iframe, ' +
    '[hidden], [aria-hidden="true"], .print-bar, .no-print, .sr-only, .visually-hidden, .skip-link, .brief-actions, ' +
    '[data-pdf="skip"], .page-pdf-bar, .gl-tooltip-popup, .th-tip__pop, .actions, .crumbs, .breadcrumb, .kicker, .tx-bar';
  var MAPS = '.leaflet-container, .brief-map, [data-pdf="map"]';
  var BLOCK = /^(P|H[1-6]|UL|OL|DL|TABLE|FIGURE|IMG|CANVAS|SVG|DETAILS|BLOCKQUOTE|SECTION|ARTICLE|DIV|HEADER|FOOTER|ASIDE|MAIN|PRE|HR|FIGCAPTION|LI)$/;

  function skipped(el) {
    if (el.matches && el.matches(SKIP)) return true;
    if (el.matches && el.matches(MAPS)) return false;
    try {
      var cs = global.getComputedStyle(el);
      // Closed folds hide their body by display:none; their text still belongs in the file.
      if (cs.display === 'none' && !el.closest('details:not([open])')) return true;
    } catch (e) { /* keep it */ }
    return false;
  }
  function hasBlock(el) {
    for (var c = el.firstElementChild; c; c = c.nextElementSibling) {
      if (BLOCK.test(c.tagName.toUpperCase()) && !skipped(c)) return true;
    }
    return false;
  }
  // The address a block links to, written out in full (relative links made absolute).
  function linkOf(el) {
    var a = el.tagName === 'A' ? el : el.querySelector && el.querySelector('a[href]');
    if (!a) return null;
    var href = a.href || a.getAttribute('href') || '';
    return /^https?:\/\//.test(href) ? href : null;
  }
  // The text of a block whose parts are blocks too (a source title, then its publisher and date): parts joined, not run together.
  // An element whose own text is only spaces, holding two or more elements, is a set of parts (a bold name and its
  // note, a value and its source): the parts are joined with " · " so "CHFA" and "Colorado's tax credit agency" do
  // not run together. Marks a screen reader skips (step numbers, arrows) are left out: the PDF numbers the list.
  function partsOnly(x) {
    if (x.children.length < 2) return false;
    return Array.prototype.every.call(x.childNodes, function (n) { return n.nodeType !== 3 || !/\S/.test(n.nodeValue); });
  }
  function joinedText(el) {
    var copy = el.cloneNode(true);
    Array.prototype.forEach.call(copy.querySelectorAll('ul, ol, [aria-hidden="true"], ' + SKIP), function (x) { x.remove(); });
    Array.prototype.forEach.call(copy.querySelectorAll('p, div, small, br'), function (x) {
      x.parentNode.insertBefore(global.document.createTextNode(' \u00B7 '), x);
    });
    [copy].concat(Array.prototype.slice.call(copy.querySelectorAll('*'))).filter(partsOnly).forEach(function (x) {
      Array.prototype.slice.call(x.children, 1).forEach(function (c) { x.insertBefore(global.document.createTextNode(' \u00B7 '), c); });
    });
    return clean(copy.textContent).replace(/\s*\n\s*/g, ' ').replace(/(\s*\u00B7\s*){2,}/g, ' \u00B7 ').replace(/^\s*\u00B7\s*/, '').replace(/\s*\u00B7\s*$/, '');
  }
  function tableRows(t) {
    var rows = [], headRows = 0;
    Array.prototype.forEach.call(t.rows, function (tr) {
      if (skipped(tr)) return;
      var r = Array.prototype.map.call(tr.cells, function (c) { return textOf(c); });
      if (tr.parentElement && tr.parentElement.tagName === 'THEAD') headRows++;
      rows.push(r);
    });
    if (!headRows && rows.length && t.rows[0] && Array.prototype.every.call(t.rows[0].cells, function (c) { return c.tagName === 'TH'; })) headRows = 1;
    return { rows: rows, headRows: headRows };
  }

  // Each block becomes one step; pictures are read first (they load), then the steps run in order.
  function collect(root) {
    var steps = [];
    function captionOf(fig) {
      var cap = fig.querySelector && fig.querySelector('figcaption');
      return cap ? textOf(cap) : '';
    }
    function picture(el, cap) {
      var tag = el.tagName.toUpperCase();
      var p = tag === 'CANVAS' ? Promise.resolve(canvasPic(el)) : tag === 'SVG' ? svgPic(el) : tag === 'IMG' ? imgPic(el) : Promise.resolve(null);
      steps.push({ kind: 'picture', pic: p, caption: cap || (tag === 'IMG' ? clean(el.getAttribute('alt') || '') : '') });
    }
    function walk(el, depth) {
      for (var c = el.firstElementChild; c; c = c.nextElementSibling) visit(c, depth);
    }
    // The text of `node` the file would print (by the same skip rules), leaving out `except`.
    function printedText(node, except) {
      var out = '';
      (function walkText(n) {
        for (var c = n.firstChild; c; c = c.nextSibling) {
          if (c.nodeType === 3) out += c.nodeValue;
          else if (c.nodeType === 1 && c !== except && !skipped(c)) walkText(c);
        }
      })(node);
      return clean(out);
    }
    function visit(el, depth) {
      if (skipped(el)) return;
      var tag = el.tagName.toUpperCase();
      // A picture drawn from boxes (a bar of coloured spans, role="img") cannot be drawn here. Its labels alone ("56%
      // 30%") read as stray numbers, so its spoken description stands in, unless its figure prints other text (a key,
      // a caption) that says it.
      if (el.getAttribute && el.getAttribute('role') === 'img' && !/^(SVG|IMG|CANVAS)$/.test(tag)) {
        var said = clean(el.getAttribute('aria-label') || '');
        var fig = el.closest && el.closest('figure');
        if (said && !(fig && printedText(fig, el))) steps.push({ kind: 'para', text: said });
        return;
      }
      // A live map (and its own buttons and key) does not print: the file says where to see it.
      if (el.matches && el.matches(MAPS)) {
        steps.push({ kind: 'para', text: 'Map: open this page on cohoanalytics.com to see it.', size: 9, color: MUTE });
        return;
      }
      if (tag === 'H1') return; // the title is on the cover
      if (/^H[2-6]$/.test(tag)) { steps.push({ kind: 'heading', text: textOf(el), level: Math.min(4, +tag[1]) }); return; }
      if (tag === 'P' || tag === 'PRE' || tag === 'DD' || tag === 'DT' || tag === 'BLOCKQUOTE') {
        if (hasBlock(el)) { walk(el, depth); return; }
        var t = textOf(el);
        // A line that is only a link (a download, a page to open) carries its address.
        var only = tag === 'P' && el.children.length === 1 && el.firstElementChild.tagName === 'A' && clean(el.firstElementChild.textContent) === t;
        if (only && linkOf(el)) { steps.push({ kind: 'para', text: t, after: 1 }); steps.push({ kind: 'link', url: linkOf(el) }); return; }
        if (t) steps.push({ kind: 'para', text: t, style: tag === 'DT' ? 'bold' : tag === 'BLOCKQUOTE' ? 'italic' : 'normal', indent: tag === 'BLOCKQUOTE' || tag === 'DD' ? 14 : 0 });
        return;
      }
      if (tag === 'UL' || tag === 'OL') {
        var i = 0;
        Array.prototype.forEach.call(el.children, function (li) {
          if (li.tagName !== 'LI' || skipped(li)) return;
          var nested = Array.prototype.filter.call(li.children, function (x) { return /^(UL|OL)$/.test(x.tagName); });
          var t = joinedText(li);
          // A step between two boxes of a drawn flow ("↓ awards the credits") is a note under the box above, not a
          // numbered item of its own.
          var link = li.firstElementChild && li.firstElementChild.getAttribute('aria-hidden') === 'true' && /^[\u2190-\u21FF\u27F5-\u27FF\u2794-\u27BF]$/.test(li.firstElementChild.textContent.trim());
          if (!link) i++;
          // A list that writes its own numbers ("1. Will tax-exempt bonds…") keeps one number, not two.
          if (tag === 'OL' && !link) t = t.replace(new RegExp('^' + i + '[.)]\\s+'), '');
          if (t) steps.push({ kind: 'bullet', text: t, depth: link ? depth + 1 : depth, marker: link ? '-' : tag === 'OL' ? i + '.' : '-', url: linkOf(li) });
          nested.forEach(function (n) { visit(n, depth + 1); });
        });
        return;
      }
      if (tag === 'TABLE') {
        var tr = tableRows(el);
        steps.push({ kind: 'table', rows: tr.rows, headRows: tr.headRows, caption: el.caption ? textOf(el.caption) : '' });
        return;
      }
      if (tag === 'FIGURE') {
        var media = el.querySelector('canvas, svg, img');
        if (media && !skipped(media)) { picture(media, captionOf(el)); return; }
        walk(el, depth);
        return;
      }
      if (tag === 'FIGCAPTION') { steps.push({ kind: 'para', text: textOf(el), size: 8.5, color: MUTE }); return; }
      if (tag === 'CANVAS' || tag === 'SVG' || tag === 'IMG') {
        // A chart box names its source on the box (data-source, data-vintage) or in the next small line.
        var box = el.closest && el.closest('[data-source]');
        var src = box ? [box.getAttribute('data-source'), box.getAttribute('data-vintage')].filter(Boolean).join(', ') : '';
        var lab = el.getAttribute('aria-label') || (el.tagName.toUpperCase() === 'IMG' ? el.getAttribute('alt') : '') || '';
        if (tag === 'SVG' && el.getBoundingClientRect().width < 60) return; // an icon
        picture(el, clean(lab) + (src ? ' Source: ' + src + '.' : ''));
        return;
      }
      if (tag === 'DETAILS') {
        var sum = el.querySelector(':scope > summary');
        if (sum) steps.push({ kind: 'heading', text: textOf(sum), level: 4 });
        for (var c = el.firstElementChild; c; c = c.nextElementSibling) if (c !== sum) visit(c, depth);
        return;
      }
      if (tag === 'A' && linkOf(el)) { steps.push({ kind: 'para', text: textOf(el), after: 1 }); steps.push({ kind: 'link', url: linkOf(el) }); return; }
      if (tag === 'HR') return;
      if (tag === 'SUMMARY') return;
      if (hasBlock(el)) { walk(el, depth); return; }
      var text = textOf(el);
      if (text) steps.push({ kind: 'para', text: text });
    }
    visit(root, 0);
    return steps;
  }

  /* ── The file ─────────────────────────────────────────────────────── */

  function today() { return new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }); }

  // opts = { root, title, kind, meta: [lines], url, cite }
  function build(opts) {
    opts = opts || {};
    var root = opts.root || global.document.querySelector('main');
    if (!root) return Promise.reject(new Error('Nothing on this page to save.'));
    // Open every fold while the page is read, so their text is laid out; put them back after.
    var opened = Array.prototype.filter.call(root.querySelectorAll('details:not([open])'), function (d) { d.open = true; return true; });
    var steps;
    try { steps = collect(root); } finally { opened.forEach(function (d) { d.open = false; }); }
    return ensure().then(function () {
      return Promise.all(steps.map(function (s) { return s.pic || null; })).then(function (pics) {
        var B = global.CohoBrand;
        // Write the file; if its last page would hold only a line or two (a closing note, the citation),
        // write it again with a little less space between blocks and lines so that ending stays with
        // the text before it. Nothing is dropped or reordered, and the tightest setting is still roomy.
        function write(fit) {
          LH = fit[0]; SP = fit[1];
          var pdf = new global.jspdf.jsPDF({ orientation: 'p', unit: 'pt', format: 'letter' });
          pdf.setProperties({ title: clean(opts.title || ''), author: 'COHO Analytics', creator: 'COHO Analytics (cohoanalytics.com)' });
          var w = new Writer(pdf, opts);
          w.y = B ? B.pdfCover(pdf, { margin: M, kind: opts.kind || 'Research' }) - 4 : M;
          // Title block: title, publisher and dates.
          w.para(opts.title || global.document.title, 21, 'bold', INK, 0, 6);
          (opts.meta || []).forEach(function (m) { w.para(m, 9, 'normal', MUTE, 0, 1); });
          w.y += 4;
          steps.forEach(function (s, i) {
            if (s.kind === 'heading') w.heading(s.text, s.level);
            else if (s.kind === 'link') w.link(s.url, 0);
            else if (s.kind === 'para') w.para(s.text, s.size, s.style, s.color, s.indent, s.after);
            else if (s.kind === 'bullet') {
              if (s.url) w.room(BODY * LH * 2 + 14); // a source stays with its address
              w.bullet(s.text, s.depth, s.marker);
              // A source written out in full, under its title, when the title is not the address itself.
              if (s.url && s.text.indexOf(s.url) < 0) w.link(s.url, 14 + s.depth * 14);
            } else if (s.kind === 'table') w.table(s.rows, s.headRows, s.caption);
            else if (s.kind === 'picture') {
              if (!pics[i]) return; // a picture that would not draw is left out, never a blank box
              w.image(pics[i]);
              w.caption(s.caption);
            }
          });
          // How to cite, after a rule.
          w.room(60);
          w.y += 8;
          pdf.setDrawColor(RULE[0], RULE[1], RULE[2]); pdf.setLineWidth(0.5); pdf.line(M, w.y, M + w.width, w.y); w.y += 10;
          var cite = opts.cite || ('COHO Analytics, "' + clean(opts.title || global.document.title) + '," ' + (opts.url || 'cohoanalytics.com') + ', downloaded ' + today() + '.');
          w.para('How to cite: ' + cite, 8.5, 'normal', MUTE, 0, 2);
          return { pdf: pdf, pages: w.pages, fill: (w.y - M) / (w.bottom - M) };
        }
        var out;
        try {
          for (var f = 0; f < FITS.length; f++) {
            var tryOut = write(FITS[f]);
            if (!out) out = tryOut;
            if (tryOut.pages === 1 || tryOut.fill >= ORPHAN_FILL) { out = tryOut; break; }
            // A tighter pass that saves the page wins; one that does not is not used.
            if (tryOut.pages < out.pages) { out = tryOut; break; }
          }
        } finally { LH = FITS[0][0]; SP = FITS[0][1]; }
        var pdf = out.pdf;
        if (B) B.pdfFinish(pdf, { margin: M, title: opts.title || global.document.title });
        return pdf;
      });
    });
  }

  function fileName(title) {
    return 'coho-' + (String(title || 'page').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70) || 'page') + '.pdf';
  }

  var busy = false;
  function download(opts) {
    if (busy) return Promise.resolve(null);
    busy = true;
    return build(opts).then(function (pdf) {
      pdf.save(opts.filename || fileName(opts.title));
      return pdf;
    }).finally(function () { busy = false; });
  }

  // A button wired by data-page-pdf: the page gives the root, title and kind by attribute.
  if (global.document) global.document.addEventListener('click', function (ev) {
    var b = ev.target && ev.target.closest && ev.target.closest('[data-page-pdf]');
    if (!b) return;
    ev.preventDefault();
    var root = global.document.querySelector(b.getAttribute('data-page-pdf') || 'main');
    var status = b.parentElement && b.parentElement.querySelector('.page-pdf-status');
    // With no status line beside it, the button itself says what is happening.
    var label = b.textContent;
    var say = function (t) { if (status) status.textContent = t; else b.textContent = t || label; };
    b.disabled = true; say('Making the PDF…');
    var h1 = root && root.querySelector('h1');
    download({
      root: root,
      title: b.getAttribute('data-title') || (h1 ? textOf(h1) : global.document.title),
      kind: b.getAttribute('data-kind') || 'Research',
      meta: (b.getAttribute('data-meta') || '').split('|').filter(Boolean),
      url: String(global.location.href).split('#')[0].replace(/^https?:\/\//, '') + (global.location.hash || '')
    }).then(function () { say('PDF downloaded.'); }, function (e) {
      say(status ? 'The PDF could not be made here (' + ((e && e.message) || 'error') + '). Use Print, then Save as PDF.' : 'PDF failed: use Print');
    }).finally(function () { b.disabled = false; setTimeout(function () { say(''); }, status ? 6000 : 2500); });
  });

  global.CohoPagePdf = { build: build, download: download, fileName: fileName, _collect: collect, _clean: clean };
})(typeof window !== 'undefined' ? window : globalThis);
