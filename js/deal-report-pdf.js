/**
 * Deal Calculator report PDF: the calculator as a document, not a picture.
 *
 * Why (QA/QC, 29 Nov 2026): both calculator PDFs were screenshots of the
 * page cut into letter-size strips. Wide tables were cut off at the right
 * edge, lines were split across pages, the text could not be searched or
 * copied, and the file ran to 7-11 MB (486 MB before HA #3068).
 *
 * What this does: it reads what the page shows, in page order, and writes
 * it to the PDF as text:
 *   - headings, paragraphs and list items as wrapped text;
 *   - every visible table as a real table that wraps its cells, fits the page
 *     width, and repeats its header row on each new page;
 *   - each input as "label: value", grouped into two-column lists;
 *   - closed sections as their one-line summary (as on screen);
 *   - charts as images, drawn first so none can come out blank.
 *
 * It computes nothing. Every figure is the text the calculator put on the
 * page, so the report cannot disagree with the screen. Anything hidden on
 * screen is left out, as the screenshot left it out.
 *
 * window.DealReportPdf.build(jsPDF, { root, title, subtitle, link }) -> Promise<{ pdf }>
 * The caller adds any closing pages and saves the file.
 */
(function (global) {
  'use strict';

  var PAGE_MARGIN = 40;
  var FOOTER = 24;
  var BODY_PT = 9;
  var LINE = 1.32;

  // Standard PDF fonts (WinAnsi) do not carry these characters.
  var GLYPHS = [
    [/[‐-―−]/g, '-'], [/[‘’‛′]/g, "'"], [/[“”″]/g, '"'],
    [/…/g, '...'], [/[•▪●◦]/g, '-'], [/≤/g, '<='], [/≥/g, '>='],
    [/[←]/g, '<-'], [/[→➜➡]/g, '->'], [/[↑]/g, 'up'], [/[↓]/g, 'down'],
    [/[≈]/g, '~'], [/[≠]/g, '!='], [/ | | | /g, ' '],
    [/[✓✔✅]/g, 'OK'], [/[✗✘❌]/g, 'x'], [/[⚠]️?/g, '!'],
    [/[▸▶▼▾▴▲ℹ]️?/g, ''], [/[↕⇅⇵]/g, '']
  ];
  function clean(s) {
    var t = String(s == null ? '' : s);
    GLYPHS.forEach(function (g) { t = t.replace(g[0], g[1]); });
    // Emoji and anything else outside Latin-1 has no glyph in the standard fonts.
    t = t.replace(/[\uD800-\uDFFF]/g, '').replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');
    return t.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  function oneLine(s) { return clean(s).replace(/\s*\n\s*/g, ' ').trim(); }
  // A table cell keeps its own line breaks (a figure under its label).
  function cellLines(s) { return clean(s).split(/\n+/).map(function (l) { return l.replace(/\s+/g, ' ').trim(); }).filter(Boolean).join('\n'); }
  // Read text as written: a style that shows it in capitals is undone first,
  // so a long note in a heading cell does not print in shouting capitals.
  function caseText(el) {
    if (global.getComputedStyle(el).textTransform === 'none') return el.innerText;
    var prev = el.style.getPropertyValue('text-transform'), prio = el.style.getPropertyPriority('text-transform');
    el.style.setProperty('text-transform', 'none', 'important');
    try { return el.innerText; } finally { el.style.setProperty('text-transform', prev, prio); if (!prev) el.style.removeProperty('text-transform'); }
  }

  // ── Reading the page ─────────────────────────────────────────────────
  function shown(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
    var cs = global.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return false;
    if (cs.position === 'absolute' || cs.position === 'fixed') {
      // Visually hidden helper text (sr-only) and pop-ups.
      var r = el.getBoundingClientRect();
      if (r.width <= 2 || r.height <= 2) return false;
      if (/tooltip|popup|popover/i.test(el.className && el.className.baseVal == null ? el.className : '')) return false;
    }
    var rect = el.getBoundingClientRect();
    return rect.width > 0 || rect.height > 0 || el.tagName === 'DETAILS';
  }
  var SKIP = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|BUTTON|NAV|DIALOG|IFRAME|OBJECT|EMBED|VIDEO|AUDIO|LINK|META)$/;
  var CONTROL = /^(INPUT|SELECT|TEXTAREA)$/;
  var HEADING = /^H[1-6]$/;
  var BLOCKISH = /^(DIV|SECTION|ARTICLE|ASIDE|HEADER|FOOTER|MAIN|P|UL|OL|LI|DL|DT|DD|FORM|FIELDSET|LEGEND|FIGURE|FIGCAPTION|BLOCKQUOTE|PRE|H[1-6]|TABLE|DETAILS|SUMMARY|LABEL|HR|CANVAS|SVG)$/;

  function controlValue(el) {
    var tag = el.tagName;
    var type = (el.getAttribute('type') || '').toLowerCase();
    if (tag === 'INPUT' && /^(hidden|button|submit|reset|file|image|range|search)$/.test(type)) return null;
    if (tag === 'SELECT') {
      var o = el.options[el.selectedIndex];
      return o ? oneLine(o.text) : '';
    }
    if (type === 'checkbox' || type === 'radio') return el.checked ? 'Yes' : 'No';
    var v = el.value != null && el.value !== '' ? el.value : (el.getAttribute('placeholder') ? '(blank: ' + el.getAttribute('placeholder') + ')' : '(blank)');
    // Group the digits of a large plain number, as the results show them ("20,000,000").
    if (type === 'number' && /^-?\d{5,}(\.\d+)?$/.test(String(v)) && !/zip|fips|year|geoid/i.test(el.id + ' ' + (el.name || ''))) {
      var parts = String(v).split('.');
      v = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (parts[1] ? '.' + parts[1] : '');
    }
    return oneLine(v);
  }
  // Visible words inside a label, without its controls, buttons or pop-ups.
  function ownText(node) {
    var out = '';
    Array.prototype.forEach.call(node.childNodes, function (n) {
      if (n.nodeType === 3) { out += n.nodeValue; return; }
      if (n.nodeType !== 1 || SKIP.test(n.tagName) || CONTROL.test(n.tagName)) return;
      if (!shown(n) || /gl-tooltip-popup|sr-only|visually-hidden/.test(String(n.className))) return;
      out += ' ' + ownText(n) + ' ';
    });
    return out;
  }
  function controlLabel(el) {
    var lab = null;
    if (el.labels && el.labels.length) lab = el.labels[0];
    if (!lab) lab = el.closest('label');
    var text = lab ? oneLine(ownText(lab)) : '';
    // The control's own name is often the fuller one ("1br units at 20% AMI" beside "1br units").
    var aria = oneLine(el.getAttribute('aria-label') || '');
    if (aria && (!text || (aria.length > text.length && aria.toLowerCase().indexOf(text.toLowerCase()) !== -1))) text = aria;
    if (!text) text = oneLine(el.getAttribute('title') || '');
    if (!text) {
      var lb = el.getAttribute('aria-labelledby');
      if (lb) text = oneLine(lb.split(/\s+/).map(function (i) { var n = el.ownerDocument.getElementById(i); return n ? n.textContent : ''; }).join(' '));
    }
    return text.replace(/[:\s]+$/, '');
  }
  // Where the value came from, as the badge beside the control says ("Worked example", "CHFA LIHTC").
  function provenanceNote(el) {
    var b = el.id ? el.ownerDocument.getElementById(el.id + '-prov') : null;
    if (!b || !shown(b)) return '';
    return oneLine(b.innerText);
  }

  // Whether the element holds something the walk must handle on its own.
  function holdsStructure(el) {
    return !!el.querySelector('h1,h2,h3,h4,h5,h6,table,canvas,svg,input,select,textarea,details,ul,ol,p,section,article,hr,dl,figure,blockquote,pre,div');
  }
  function tableRows(table) {
    var rows = [];
    var headRows = 0;
    Array.prototype.forEach.call(table.rows, function (tr) {
      if (!shown(tr)) return;
      var cells = [];
      var header = tr.parentNode && tr.parentNode.tagName === 'THEAD';
      Array.prototype.forEach.call(tr.cells, function (td) {
        if (!shown(td) && td.getBoundingClientRect().width === 0) return;
        var own = header ? td.innerText : caseText(td);
        var txt = td.querySelector('input,select,textarea')
          ? oneLine(Array.prototype.map.call(td.querySelectorAll('input,select,textarea'), controlValue).filter(function (v) { return v != null; }).join(' ') + ' ' + own)
          : cellLines(own);
        var span = Math.max(1, td.colSpan || 1);
        // A row label is bold; a long note in that place reads as plain text.
        var bold = td.tagName === 'TH' && (header || txt.length <= 80);
        cells.push({ text: txt, span: span, head: bold, lead: !bold && td.tagName === 'TH' ? txt.split('\n')[0] : null });
      });
      if (!cells.length) return;
      if (header && rows.length === headRows) headRows++;
      rows.push(cells);
    });
    if (!headRows && rows.length > 1 && rows[0].every(function (c) { return c.head; })) headRows = 1;
    return { rows: rows, headRows: headRows };
  }

  function read(root, svgImages) {
    var blocks = [];
    var pairs = null;
    function flushPairs() { if (pairs && pairs.length) blocks.push({ t: 'kv', pairs: pairs }); pairs = null; }
    function text(t, opts) {
      var s = clean(t);
      if (!s) return;
      flushPairs();
      var last = blocks[blocks.length - 1];
      // Labels that sit beside a control already printed as "label: value".
      if (last && last.t === 'p' && last.text === s) return;
      blocks.push(Object.assign({ t: 'p', text: s }, opts || {}));
    }
    function visit(el) {
      if (el.nodeType === 3) { text(el.nodeValue); return; }
      if (el.nodeType !== 1 || SKIP.test(el.tagName)) return;
      if (el.tagName === 'svg' || el.tagName === 'SVG') {
        // A chart drawn in SVG goes in as a picture; icons are left out.
        var png = svgImages && svgImages.get(el);
        if (png) { flushPairs(); blocks.push({ t: 'img', data: png.data, w: png.w, h: png.h, label: el.getAttribute('aria-label') || '' }); }
        return;
      }
      if (!shown(el)) return;
      if (el.classList && (el.classList.contains('gl-tooltip-popup') || el.classList.contains('sr-only') || el.classList.contains('visually-hidden'))) return;
      var tag = el.tagName.toUpperCase();
      if (HEADING.test(tag)) {
        flushPairs();
        var h = oneLine(el.innerText);
        if (h) blocks.push({ t: 'h', level: Math.min(4, +tag.charAt(1)), text: h });
        return;
      }
      if (tag === 'TABLE') {
        flushPairs();
        var cap = el.caption ? oneLine(el.caption.innerText) : '';
        if (cap) blocks.push({ t: 'p', text: cap, bold: true });
        var tr = tableRows(el);
        if (tr.rows.length) blocks.push({ t: 'table', rows: tr.rows, headRows: tr.headRows });
        return;
      }
      if (tag === 'CANVAS') {
        flushPairs();
        var r = el.getBoundingClientRect();
        try {
          if (el.width > 0 && el.height > 0) blocks.push({ t: 'img', data: el.toDataURL('image/png'), w: r.width, h: r.height, label: el.getAttribute('aria-label') || '' });
        } catch (_) { /* a tainted canvas is left out */ }
        return;
      }
      if (CONTROL.test(tag)) {
        if (tag === 'INPUT' && (el.getAttribute('type') || '').toLowerCase() === 'range') {
          // A slider: its label shows the setting as the page formats it
          // ("LIHTC equity price stress: $0.82/credit"); print that line.
          var rl = (el.labels && el.labels[0]) || el.closest('label');
          var rt = rl ? oneLine(ownText(rl)).replace(/\s+([/%])/g, '$1') : '';
          if (rt && /\d/.test(rt)) { flushPairs(); text(rt); }
          else { if (!pairs) pairs = []; pairs.push([rt || controlLabel(el) || 'Setting', oneLine(String(el.value))]); }
          return;
        }
        var v = controlValue(el);
        if (v == null) return;
        var l = controlLabel(el);
        var note = provenanceNote(el);
        if (!pairs) pairs = [];
        pairs.push([l || 'Value', note ? v + ' (' + note.toLowerCase() + ')' : v]);
        return;
      }
      if (tag === 'LABEL') {
        // A label is printed with its control. Its other text, if any, follows.
        Array.prototype.forEach.call(el.childNodes, function (n) {
          if (n.nodeType === 1 && (CONTROL.test(n.tagName) || n.querySelector && n.querySelector('input,select,textarea'))) visit(n);
        });
        if (!el.querySelector('input,select,textarea') && !el.htmlFor) text(el.innerText);
        return;
      }
      if (tag === 'DETAILS') {
        var sum = el.querySelector(':scope > summary');
        if (sum) { flushPairs(); var st = oneLine(sum.innerText); if (st) blocks.push({ t: 'p', text: st, bold: true, summary: !el.open }); }
        if (!el.open) return;
        Array.prototype.forEach.call(el.childNodes, function (n) { if (n !== sum) visit(n); });
        return;
      }
      if (tag === 'HR') { flushPairs(); blocks.push({ t: 'rule' }); return; }
      if (tag === 'LI') {
        if (!holdsStructure(el)) { text(el.innerText, { bullet: true }); return; }
      }
      if (!holdsStructure(el) && !el.querySelector('label')) {
        // A leaf block: its text as the page lays it out.
        var block = BLOCKISH.test(tag) || global.getComputedStyle(el).display !== 'inline';
        if (block) { text(el.innerText, tag === 'SMALL' || /muted|note|caption|hint/i.test(String(el.className)) ? { small: true } : null); return; }
      }
      // Mixed content: inline runs of text between child blocks are paragraphs.
      var run = '';
      function flushRun() { if (oneLine(run)) text(run); run = ''; }
      Array.prototype.forEach.call(el.childNodes, function (n) {
        if (n.nodeType === 3) { run += n.nodeValue; return; }
        if (n.nodeType !== 1 || SKIP.test(n.tagName)) return;
        var nt = n.tagName.toUpperCase();
        var inline = !BLOCKISH.test(nt) && !CONTROL.test(nt) && nt !== 'CANVAS' && typeof n.innerText === 'string'
          && shown(n) && global.getComputedStyle(n).display.indexOf('inline') === 0 && !holdsStructure(n);
        if (inline) { run += n.innerText; return; }
        flushRun();
        visit(n);
      });
      flushRun();
    }
    visit(root);
    flushPairs();
    return blocks;
  }

  // ── Writing the PDF ──────────────────────────────────────────────────
  function Writer(pdf) {
    this.pdf = pdf;
    this.W = pdf.internal.pageSize.getWidth();
    this.H = pdf.internal.pageSize.getHeight();
    this.x = PAGE_MARGIN;
    this.width = this.W - PAGE_MARGIN * 2;
    this.y = PAGE_MARGIN;
    this.bottom = this.H - PAGE_MARGIN - FOOTER;
  }
  Writer.prototype.newPage = function () { this.pdf.addPage(); this.y = PAGE_MARGIN; };
  Writer.prototype.room = function (h) { if (this.y + h > this.bottom) { this.newPage(); return true; } return false; };
  Writer.prototype.font = function (size, style, color) {
    this.pdf.setFont('helvetica', style || 'normal');
    this.pdf.setFontSize(size);
    var c = color || [20, 20, 20];
    this.pdf.setTextColor(c[0], c[1], c[2]);
  };
  Writer.prototype.para = function (t, size, style, color, indent, gap) {
    size = size || BODY_PT; indent = indent || 0;
    this.font(size, style, color);
    var self = this;
    var lines = this.pdf.splitTextToSize(t, this.width - indent);
    lines.forEach(function (line) {
      self.room(size * LINE);
      self.pdf.text(line, self.x + indent, self.y + size);
      self.y += size * LINE;
    });
    this.y += gap == null ? 3 : gap;
  };
  Writer.prototype.heading = function (t, level) {
    var size = { 1: 16, 2: 13, 3: 11.5, 4: 10 }[level] || 10;
    // Keep a heading with at least three lines of what follows.
    this.room(size * LINE + BODY_PT * LINE * 3 + 6);
    this.y += level <= 2 ? 8 : 4;
    this.para(t, size, 'bold', level <= 2 ? [12, 60, 45] : [20, 20, 20], 0, 2);
    if (level <= 2) {
      this.pdf.setDrawColor(180, 200, 190); this.pdf.setLineWidth(0.6);
      this.pdf.line(this.x, this.y, this.x + this.width, this.y);
      this.y += 5;
    }
  };
  Writer.prototype.rule = function () {
    this.room(8);
    this.pdf.setDrawColor(210, 210, 210); this.pdf.setLineWidth(0.4);
    this.pdf.line(this.x, this.y + 3, this.x + this.width, this.y + 3);
    this.y += 8;
  };
  Writer.prototype.kv = function (pairs) {
    // Two columns of "label: value".
    var colGap = 16, colW = (this.width - colGap) / 2, size = 8.5, self = this;
    this.font(size);
    var cells = pairs.map(function (p) {
      var lab = self.pdf.splitTextToSize(p[0] + ':', colW * 0.58);
      self.font(size, 'bold');
      var val = self.pdf.splitTextToSize(p[1], colW * 0.4);
      self.font(size);
      return { lab: lab, val: val, h: Math.max(lab.length, val.length) * size * LINE + 2 };
    });
    for (var i = 0; i < cells.length; i += 2) {
      var a = cells[i], b = cells[i + 1], h = Math.max(a.h, b ? b.h : 0);
      this.room(h);
      [a, b].forEach(function (c, k) {
        if (!c) return;
        var x = self.x + k * (colW + colGap);
        self.font(size, 'normal', [70, 70, 70]);
        c.lab.forEach(function (ln, j) { self.pdf.text(ln, x, self.y + size + j * size * LINE); });
        self.font(size, 'bold');
        c.val.forEach(function (ln, j) { self.pdf.text(ln, x + colW, self.y + size + j * size * LINE, { align: 'right' }); });
      });
      this.y += h;
    }
    this.y += 4;
  };
  Writer.prototype.table = function (tb) {
    var pdf = this.pdf, self = this;
    var ncol = 0;
    tb.rows.forEach(function (r) { var n = 0; r.forEach(function (c) { n += c.span; }); ncol = Math.max(ncol, n); });
    if (!ncol) return;
    var size = ncol >= 12 ? 6 : ncol >= 8 ? 6.8 : ncol >= 5 ? 7.6 : 8.2;
    var pad = 2.5;
    // Column widths from each column's natural width, fitted to the page.
    function natural(sz) {
      self.font(sz);
      var want = new Array(ncol).fill(0), floor = new Array(ncol).fill(0);
      tb.rows.forEach(function (r) {
        var col = 0;
        r.forEach(function (c) {
          if (c.span === 1) {
            var words = c.text.split(/\s+/);
            var longest = words.reduce(function (m, w) { return Math.max(m, pdf.getTextWidth(w)); }, 0);
            want[col] = Math.max(want[col], Math.min(c.text.split('\n').reduce(function (m, l) { return Math.max(m, pdf.getTextWidth(l)); }, 0), 160) + pad * 2);
            floor[col] = Math.max(floor[col], Math.min(longest, 70) + pad * 2);
          }
          col += c.span;
        });
      });
      return { want: want, floor: floor };
    }
    var nat = natural(size);
    var sumFloor = nat.floor.reduce(function (a, b) { return a + b; }, 0);
    while (sumFloor > this.width && size > 5) { size -= 0.4; nat = natural(size); sumFloor = nat.floor.reduce(function (a, b) { return a + b; }, 0); }
    var sumWant = nat.want.reduce(function (a, b) { return a + b; }, 0) || 1;
    var widths;
    if (sumWant <= this.width) {
      widths = nat.want.map(function (w) { return w * self.width / sumWant; });
    } else {
      // Give each column its floor, then share what is left by how much more it wants.
      var spare = Math.max(0, this.width - sumFloor), extra = nat.want.map(function (w, i) { return Math.max(0, w - nat.floor[i]); });
      var sumExtra = extra.reduce(function (a, b) { return a + b; }, 0) || 1;
      widths = nat.floor.map(function (f, i) { return f + spare * extra[i] / sumExtra; });
      var tot = widths.reduce(function (a, b) { return a + b; }, 0);
      if (tot > this.width) widths = widths.map(function (w) { return w * self.width / tot; });
    }
    function layout(r, bold) {
      self.font(size, bold ? 'bold' : 'normal');
      var col = 0, lines = [], h = 0;
      r.forEach(function (c) {
        var w = 0; for (var k = 0; k < c.span; k++) w += widths[col + k] || 0;
        var ls = pdf.splitTextToSize(c.text || '', Math.max(4, w - pad * 2));
        var leadN = 0;
        if (c.lead && !bold) {
          // The row's name in bold, measured in bold; the note under it plain.
          self.font(size, 'bold');
          var lead = pdf.splitTextToSize(c.lead, Math.max(4, w - pad * 2));
          self.font(size, 'normal');
          var rest = c.text.split('\n').slice(1).join('\n');
          ls = lead.concat(rest ? pdf.splitTextToSize(rest, Math.max(4, w - pad * 2)) : []);
          leadN = lead.length;
        }
        lines.push({ x: col, w: w, ls: ls, head: c.head || bold, leadN: leadN });
        h = Math.max(h, ls.length);
        col += c.span;
      });
      return { cells: lines, h: h * size * LINE + pad * 2 };
    }
    function drawRow(L, shade) {
      var x = self.x;
      if (shade) { pdf.setFillColor(236, 242, 239); pdf.rect(self.x, self.y, self.width, L.h, 'F'); }
      var cx = self.x;
      L.cells.forEach(function (c) {
        self.font(size, c.head ? 'bold' : 'normal');
        var numeric = /^[-+($]*[\d.,]+[%x)]?(\/\w+)?$|^\$[\d.,]+[KMB]?$/.test((c.ls[0] || '').trim());
        c.ls.forEach(function (ln, j) {
          if (c.leadN) self.font(size, j < c.leadN ? 'bold' : 'normal');
          var ty = self.y + pad + size + j * size * LINE - 1.5;
          if (numeric && !c.head) pdf.text(ln, cx + c.w - pad, ty, { align: 'right' });
          else pdf.text(ln, cx + pad, ty);
        });
        cx += c.w;
      });
      pdf.setDrawColor(215, 215, 215); pdf.setLineWidth(0.3);
      pdf.line(x, self.y + L.h, x + self.width, self.y + L.h);
      self.y += L.h;
    }
    var heads = tb.rows.slice(0, tb.headRows).map(function (r) { return layout(r, true); });
    var headH = heads.reduce(function (a, L) { return a + L.h; }, 0);
    this.room(headH + size * LINE * 2 + pad * 2);
    heads.forEach(function (L) { drawRow(L, true); });
    tb.rows.slice(tb.headRows).forEach(function (r) {
      var L = layout(r, false);
      if (self.y + L.h > self.bottom) {
        self.newPage();
        heads.forEach(function (H) { drawRow(H, true); });
      }
      drawRow(L, false);
    });
    this.y += 8;
  };
  Writer.prototype.image = function (b) {
    var w = Math.min(this.width, b.w * 0.75), h = w * (b.h / b.w);
    if (h > this.bottom - PAGE_MARGIN) { h = this.bottom - PAGE_MARGIN; w = h * (b.w / b.h); }
    this.room(h + 6);
    this.pdf.addImage(b.data, 'PNG', this.x, this.y, w, h);
    this.y += h + 8;
  };

  function footer(pdf, title) {
    var n = pdf.internal.getNumberOfPages();
    var W = pdf.internal.pageSize.getWidth(), H = pdf.internal.pageSize.getHeight();
    for (var i = 1; i <= n; i++) {
      pdf.setPage(i);
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7.5); pdf.setTextColor(110, 110, 110);
      pdf.text(clean(title), PAGE_MARGIN, H - PAGE_MARGIN - 8);
      pdf.text('Page ' + i + ' of ' + n, W - PAGE_MARGIN, H - PAGE_MARGIN - 8, { align: 'right' });
    }
  }

  // Draw every Chart.js chart in root now, at its current size: a browser
  // holds back the animation frame Chart.js waits for in a background tab.
  function settleCharts(root) {
    var C = global.Chart;
    if (!C || !C.instances) return;
    Object.keys(C.instances).forEach(function (k) {
      var ch = C.instances[k];
      if (!ch || !ch.canvas || !root.contains(ch.canvas)) return;
      try { ch.stop(); ch.resize(); ch.update('none'); } catch (_) { /* keep going */ }
    });
  }

  // SVG charts as PNG. The page styles SVG through CSS variables, which a
  // standalone SVG image cannot see, so each part carries its computed style.
  var SVG_STYLE = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-opacity', 'opacity',
    'font-size', 'font-family', 'font-weight', 'text-anchor', 'dominant-baseline', 'visibility', 'display'];
  function svgToPng(svg) {
    var r = svg.getBoundingClientRect();
    var clone = svg.cloneNode(true);
    var src = [svg].concat(Array.prototype.slice.call(svg.querySelectorAll('*')));
    var dst = [clone].concat(Array.prototype.slice.call(clone.querySelectorAll('*')));
    src.forEach(function (n, i) {
      var cs = global.getComputedStyle(n), d = dst[i];
      if (!d || !d.setAttribute) return;
      var style = SVG_STYLE.map(function (k) { var v = cs.getPropertyValue(k); return v ? k + ':' + v : ''; }).filter(Boolean).join(';');
      d.setAttribute('style', style);
    });
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', r.width);
    clone.setAttribute('height', r.height);
    var xml = new XMLSerializer().serializeToString(clone);
    var url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
    return new Promise(function (resolve) {
      var img = new Image();
      var done = false;
      var timer = setTimeout(function () { if (!done) { done = true; resolve(null); } }, 3000);
      img.onload = function () {
        if (done) return; done = true; clearTimeout(timer);
        try {
          var c = document.createElement('canvas'), k = 2;
          c.width = Math.round(r.width * k); c.height = Math.round(r.height * k);
          var x = c.getContext('2d');
          x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, c.height);
          x.drawImage(img, 0, 0, c.width, c.height);
          resolve({ data: c.toDataURL('image/png'), w: r.width, h: r.height });
        } catch (_) { resolve(null); }
      };
      img.onerror = function () { if (!done) { done = true; clearTimeout(timer); resolve(null); } };
      img.src = url;
    });
  }
  function chartSvgs(root) {
    return Array.prototype.filter.call(root.querySelectorAll('svg'), function (svg) {
      var r = svg.getBoundingClientRect();
      if (r.width < 120 || r.height < 60) return false;
      for (var n = svg; n && n !== root; n = n.parentElement) { if (!shown(n)) return false; }
      return true;
    });
  }

  // Label lines followed by their figure ("Funding gap" then "$2,551,754")
  // become "label: value" pairs, as the result cards show them side by side.
  var FIGURE = /^(?:[-+]?\(?\$?-?[\d,]+(?:\.\d+)?\)?\s*(?:%|x|[KMB]|per unit|\/mo|\/yr|years?)?|Year \d+|Not entered|Yes|No)$/i;
  function labelLike(t) { return t.length <= 70 && !/[.:!?]$/.test(t) && !FIGURE.test(t); }
  function pairFigures(blocks) {
    var out = [];
    function addPairs(pairs) {
      var last = out[out.length - 1];
      if (last && last.t === 'kv') last.pairs = last.pairs.concat(pairs);
      else out.push({ t: 'kv', pairs: pairs });
    }
    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i], nx = blocks[i + 1];
      // One block of alternating label and figure lines (a result card).
      if (b.t === 'p' && !b.bullet && !b.bold && b.text.indexOf('\n') !== -1) {
        var lines = b.text.split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
        var ok = lines.length >= 2 && lines.length % 2 === 0 && lines.every(function (ln, k) { return k % 2 ? FIGURE.test(ln) : labelLike(ln); });
        if (ok) {
          var pr = [];
          for (var k = 0; k < lines.length; k += 2) pr.push([lines[k], lines[k + 1]]);
          addPairs(pr);
          continue;
        }
      }
      var isLabel = b.t === 'p' && !b.bullet && !b.bold && b.text.length <= 70 && !/[.:!?]$/.test(b.text) && !FIGURE.test(b.text);
      if (isLabel && nx && nx.t === 'p' && FIGURE.test(nx.text)) {
        addPairs([[b.text, nx.text]]);
        i++;
        continue;
      }
      out.push(b);
    }
    return out;
  }

  async function build(JsPDF, opts) {
    opts = opts || {};
    var root = opts.root || document.querySelector('main') || document.body;
    settleCharts(root);
    var svgImages = new Map();
    var svgs = chartSvgs(root);
    for (var si = 0; si < svgs.length; si++) {
      var png = await svgToPng(svgs[si]);
      if (png) svgImages.set(svgs[si], png);
    }
    var blocks = pairFigures(read(root, svgImages));
    var pdf = new JsPDF({ orientation: 'p', unit: 'pt', format: 'letter', compress: true });
    var w = new Writer(pdf);
    // Cover lines.
    w.para(clean(opts.title || 'Deal Calculator report'), 18, 'bold', [12, 60, 45], 0, 2);
    if (opts.subtitle) w.para(clean(opts.subtitle), 9.5, 'normal', [70, 70, 70], 0, 2);
    if (opts.link) {
      w.font(8.5, 'normal', [20, 80, 160]);
      pdf.textWithLink('Open this deal in the Deal Calculator', w.x, w.y + 8.5, { url: opts.link });
      w.y += 14;
    }
    w.para('Screening estimate from public data and the inputs below. Not a substitute for underwriting or a market study.', 8, 'italic', [90, 90, 90], 0, 6);
    w.rule();
    var count = { h: 0, p: 0, table: 0, kv: 0, img: 0, rule: 0 };
    blocks.forEach(function (b) {
      count[b.t] = (count[b.t] || 0) + 1;
      if (b.t === 'h') w.heading(b.text, b.level);
      else if (b.t === 'p') {
        if (b.bullet) w.para('- ' + b.text, BODY_PT, 'normal', null, 8);
        else if (b.bold) w.para(b.text, BODY_PT, 'bold', b.summary ? [60, 60, 60] : null);
        else if (b.small) w.para(b.text, 7.8, 'normal', [80, 80, 80]);
        else w.para(b.text);
      }
      else if (b.t === 'kv') w.kv(b.pairs);
      else if (b.t === 'table') w.table(b);
      else if (b.t === 'img') w.image(b);
      else if (b.t === 'rule') w.rule();
    });
    pdf.__dealReport = { blocks: count, writer: w };
    // Wrapped: a promise that resolves with the jsPDF object itself would ask it for .then.
    return { pdf: pdf };
  }
  function finish(pdf, title) { footer(pdf, title || 'COHO Analytics Deal Calculator'); }

  // FOOTER_SPACE: what other writers keep free at the foot of a page so finish()'s footer has room.
  global.DealReportPdf = { build: build, finish: finish, read: read, clean: clean, FOOTER_SPACE: FOOTER };
})(typeof window !== 'undefined' ? window : globalThis);
