/**
 * Deal Calculator report PDF: a short written report of the deal, not a
 * printout of the page.
 *
 * Why (29 Nov 2026): the calculator PDFs were screenshots cut into page strips
 * (blank on phones, 7-11 MB). A first text version printed every label and
 * help line on the page, which read as machine output (paul, 29 Nov). This
 * writes what a reader needs, in this order:
 *   - the deal at a glance: one plain paragraph and the key figures;
 *   - rental: homes and rents by income limit and size, sources and uses, the
 *     year-1 operating budget, the cash flow and the main assumptions;
 *   - for-sale: what a buyer can pay, the cost, how the gap might be paid and
 *     the resale rules compared;
 *   - an appendix with every input and its source, word for word from the
 *     deal file's report record.
 * Blank and zero lines are left out. It computes nothing new: figures are the
 * calculator's own results, and the page's own display text where it has one.
 *
 * window.DealReportPdf.build(jsPDF, { title, subtitle, link, place, snapshot, sections }) -> Promise<{ pdf }>
 */
(function (global) {
  'use strict';

  var PAGE_MARGIN = 40;
  var FOOTER = 24;
  var BODY_PT = 9;
  var LINE = 1.32;
  // Space between blocks, scaled down only when that keeps the last page from holding a line or two (see build).
  var SP = 1;
  // A last page filled less than this (of its writing height) is an orphan worth pulling back (Codex V4, 6 Dec 2026).
  var ORPHAN_FILL = 0.25;
  // Line height and block spacing to try, in order; the first is the normal look.
  var FITS = [[1.32, 1], [1.27, 0.8], [1.23, 0.6]];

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
  function Writer(pdf) {
    this.pdf = pdf;
    this.W = pdf.internal.pageSize.getWidth();
    this.H = pdf.internal.pageSize.getHeight();
    this.x = PAGE_MARGIN;
    this.width = this.W - PAGE_MARGIN * 2;
    this.y = PAGE_MARGIN;
    this.bottom = this.H - PAGE_MARGIN - FOOTER;
    this.pages = 1;
  }
  Writer.prototype.newPage = function () { this.pdf.addPage(); this.pages++; this.y = PAGE_MARGIN; };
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
    this.y += (gap == null ? 3 : gap) * SP;
  };
  Writer.prototype.heading = function (t, level) {
    var size = { 1: 16, 2: 13, 3: 11.5, 4: 10 }[level] || 10;
    // Keep a heading with at least three lines of what follows.
    this.room(size * LINE + BODY_PT * LINE * 3 + 6);
    this.y += (level <= 2 ? 8 : 4) * SP;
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
        lines.push({ x: col, w: w, ls: ls, head: c.head || bold, strong: c.strong, leadN: leadN });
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
        self.font(size, c.head || c.strong ? 'bold' : 'normal');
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

  // ── Formatting ───────────────────────────────────────────────────────
  function num(v) { return typeof v === 'number' && isFinite(v); }
  function money(v) {
    if (!num(v)) return 'not available';
    var r = Math.round(v);
    return (r < 0 ? '-$' : '$') + Math.abs(r).toLocaleString('en-US');
  }
  function count(v) { return num(v) ? Math.round(v).toLocaleString('en-US') : 'not available'; }
  function pct(v, d) { return num(v) ? (v * 100).toFixed(d == null ? 1 : d).replace(/\.0+$/, '') + '%' : 'not available'; }
  // X1 (#2169): measured coverage to three decimals; a required coverage typed by the user keeps its own two.
  function times(v) { return num(v) ? v.toFixed(3) + 'x' : 'not available'; }
  function times2(v) { return num(v) ? v.toFixed(2) + 'x' : 'not available'; }
  // The text the page shows for an output (its own rounding), else "not available" with the page's reason.
  function shown(outputs, key) {
    var o = outputs && outputs[key];
    if (!o) return 'not available';
    if (o.unavailableReason) return 'not available';
    if (o.display != null && o.display !== '') return clean(o.display);
    return 'not available';
  }
  // Stress tests, returns and the lender schedules' headline figures (export reconciliation, 3 Dec 2026): the page
  // shows them, so the report does too. Each figure is the output record the deal file and CSV carry; the lender
  // schedules are a member tool, so a report made on the public site says where to see them instead.
  function stressAndLender(w, s) {
    var o = s.outputs || {}, snap = s.snapshot || {};
    // Named from the assumptions the result used, as the page names them (Codex P2 on #3167).
    var calc = global.__DealCalc, lab = calc && calc.getStressLabels ? calc.getStressLabels() : null;
    var cases = lab ? [[lab.rent10, 'Rent10'], [lab.vac5, 'Vac5'], [lab.opex10, 'Opex10'], ['Combined: ' + lab.combined, 'Combined']] : [];
    var stressKnown = o.stressRent10Dscr && !o.stressRent10Dscr.unavailableReason;
    w.heading('Stress tests, year 1', 2);
    if (stressKnown && cases.length) {
      w.table(T(['Case', 'Net operating income', 'Debt coverage', 'Against the required coverage'], cases.map(function (c) {
        return [c[0], shown(o, 'stress' + c[1] + 'Noi'), shown(o, 'stress' + c[1] + 'Dscr'), shown(o, 'stress' + c[1] + 'Margin')];
      })));
    } else {
      w.para(clean('Not available: ' + ((o.stressRent10Dscr && o.stressRent10Dscr.unavailableReason) || 'the stress tests could not be computed.')), 9);
    }
    var fee = o.developerFeeAtClosing, yr = o.deferredFeeRepaidYear;
    var lines = [];
    if (fee && !fee.unavailableReason) lines.push('Developer fee paid at closing: ' + shown(o, 'developerFeeAtClosing') + '.');
    if (yr) lines.push(yr.unavailableReason ? clean(yr.unavailableReason) : 'The deferred fee is repaid in ' + clean(yr.display).toLowerCase() + '.');
    if (o.sponsorReturn && !o.sponsorReturn.unavailableReason) lines.push('Sponsor return on the deferred fee: ' + shown(o, 'sponsorReturn') + ' (' + shown(o, 'sponsorCashOverHold') + ' paid to the sponsor over the hold).');
    if (o.returnOnDeferredFee && !o.returnOnDeferredFee.unavailableReason) lines.push('Return counting all cash and sale proceeds on the fee: ' + shown(o, 'returnOnDeferredFee') + '. It overstates what the sponsor keeps.');
    if (lines.length) w.para(clean(lines.join(' ')), 9, 'normal', null, 0, 4);
    var ls = snap.lenderSchedules;
    if (!ls) return;
    w.heading('Lender schedules', 2);
    if (!ls.schedules) { w.para(clean(ls.unavailableReason || 'The lender schedules are unavailable.'), 9); return; }
    var sc = ls.schedules, d = sc.draw || {}, cv = sc.conversion || {}, b = sc.budget || {}, st = sc.stress || {}, rp = (sc.reserves || {}).replacement || {}, ex = sc.exit || {};
    var kv = [];
    if (d.reason) kv.push(['Construction draws', clean(d.reason)]);
    else {
      kv.push(['Peak construction loan', money(d.peakBalance) + (num(d.peakMonth) ? ' in month ' + d.peakMonth : '')]);
      kv.push(['Construction interest', money(d.totalInterest) + (num(d.interestVsBudget) ? ' (' + (d.interestVsBudget < 0 ? money(-d.interestVsBudget) + ' over' : money(d.interestVsBudget) + ' under') + ' the budget line)' : '')]);
    }
    if (b.reason || b.coverageReason) kv.push(['Lowest coverage, 15 years', clean(b.reason || b.coverageReason)]);
    else kv.push(['Lowest coverage, 15 years', times(b.lowestDscr) + (num(b.lowestYear) ? ' in year ' + b.lowestYear : '')]);
    if (!rp.reason && rp.rows) kv.push(['Replacement reserve', num(rp.firstShort) ? 'runs short in year ' + rp.firstShort : 'never runs short']);
    var mp = ex.minimumPrice || {}, rf = ex.refinance || {};
    if (!ex.reason && !mp.reason && num(mp.price)) kv.push(['Minimum sale price (debt plus exit taxes)', money(mp.price)]);
    if (!ex.reason && !rf.reason && num(rf.cashOut)) kv.push(['Refinance cash out', money(rf.cashOut)]);
    w.kv(kv.map(function (p) { return [clean(p[0]), clean(p[1])]; }));
    if (!cv.reason && cv.cases && cv.cases.length) {
      w.table(T(['Conversion case', 'Permanent loan', 'Short at conversion'], cv.cases.map(function (c) {
        // Unknown is not zero (AGENTS.md): a case the engine could not resize shows its reason, never "none".
        if (c.reason || !num(c.permanent) || !num(c.netShort)) return [c.label, 'not available', clean(c.reason || 'Not computed for this case.')];
        return [c.label, money(c.permanent), c.netShort > 0 ? money(c.netShort) : 'none'];
      })));
    }
    if (!st.reason && st.cases && st.cases.length) {
      w.table(T(['15-year stress case', 'Lowest coverage', 'Year'], st.cases.map(function (c) {
        return [c.label, c.reason ? 'not available' : times(c.lowestDscr), num(c.lowestYear) ? String(c.lowestYear) : ''];
      })));
    }
    if (!ex.reason && !ex.valueReason && ex.capRange && ex.capRange.length) {
      w.table(T(['Exit cap rate', 'Value', 'After paying all debt'], ex.capRange.map(function (c) {
        return [pct(c.cap, 2), money(c.value), money(c.afterDebt)];
      })));
    }
    w.para('Every month and year of these schedules is in the deal file (lenderSchedules).', 8, 'italic', [90, 90, 90], 0, 4);
  }
  function T(head, rows, opts) {
    var out = { headRows: head ? 1 : 0, rows: [] };
    if (head) out.rows.push(head.map(function (h) { return { text: clean(h), span: 1, head: true }; }));
    rows.forEach(function (r) {
      out.rows.push(r.map(function (c, i) {
        return { text: clean(c), span: 1, head: !!(opts && opts.boldRows && opts.boldRows.indexOf(r) !== -1) || (opts && opts.firstBold && i === 0 && false) };
      }));
    });
    return out;
  }
  function plural(n, one, many) { return n === 1 ? one : many; }
  function bedroomWord(b) {
    var m = /^(\d)BR$/i.exec(b || '');
    if (m) return m[1] + '-bedroom';
    return /studio|0br/i.test(b || '') ? 'studio' : String(b || '');
  }
  function tierWord(t) { return t === 'market' ? 'Market rate' : t + '% AMI'; }

  // ── Rental (LIHTC) report ────────────────────────────────────────────
  function rentalBody(w, s) {
    var r = s.result, o = s.outputs, pf = s.snapshot.permanentFinancing || null;
    var units = r.units, tdc = r.tdc;
    // Market-rate, HOME and other non-LIHTC rent regimes carry no federal credits (Codex P2, #3072).
    var lihtc = r.chfaRegime !== false;
    var credit = !lihtc ? 'no tax credits (the rents chosen are not LIHTC rents)'
      : r.creditType == 4 ? '4% credits with tax-exempt bonds' : '9% competitive credits';

    w.heading('The deal at a glance', 2);
    var lead = count(units) + ' rental ' + plural(units, 'home', 'homes') + ' in ' + s.place + ', financed with ' + credit + '. ';
    if (num(r.fundingGap) && r.fundingGap > 0.5) {
      var covered = pf && pf.totals ? money(pf.totals.totalSources) : null;
      lead += (covered ? (lihtc ? 'Credit equity, the first mortgage and the other sources' : 'The mortgage and the other sources') + ' cover ' + covered + ' of the ' + shown(o, 'totalDevelopmentCost') + ' cost, leaving a funding gap of ' :
        'After every source there is a funding gap of ') + shown(o, 'fundingGap') +
        (num(r.gapPct) ? ' (' + pct(r.gapPct) + ' of cost).' : '.');
    } else if (num(r.fundingGap)) {
      lead += 'The sources cover the full ' + shown(o, 'totalDevelopmentCost') + ' cost, with no funding gap.';
    } else {
      lead += 'The funding gap is not available: ' + shown(o, 'fundingGap') + '.';
    }
    w.para(clean(lead), 10, 'normal', null, 0, 6);
    // The gap-filler box's suggestions are named here and listed in the appendix, and are never counted above.
    var ss = s.snapshot.suggestedSources, fits = ss && ss.rows ? ss.rows.filter(function (x) { return x.fit === 'yes'; }) : [];
    // What "Gap if these come through" counts, as the page names it: the sources that fit and a state credit entered
    // but not yet awarded (paul's card, 31 Dec 2026). Older deal files carry no list: the sources that fit, as before.
    var ifNames = ss && Array.isArray(ss.ifAwardedNames) ? ss.ifAwardedNames : fits.map(function (x) { return x.source; });
    if (ifNames.length) w.para(clean((fits.length ? 'Usual gap fillers that fit this deal, not counted in these figures: ' : 'Not counted in these figures until awarded: ') + ifNames.join('; ') +
      '. Each is awarded in competition; "Gap if these come through" below shows the gap if they are, and the appendix lists them with the rule each one meets.'), 9, 'italic', [70, 70, 70], 0, 6);
    w.kv([
      ['Total development cost', shown(o, 'totalDevelopmentCost')],
      ['Homes', count(units)],
      ['Cost per home', num(tdc) && units > 0 ? money(tdc / units) : 'not available'],
      ['Credit type', !lihtc ? 'none (not LIHTC rents)' : r.creditType == 4 ? '4% with bonds' : '9% competitive'],
      ['Annual federal credit', shown(o, 'annualCredits')],
      ['Credit equity', shown(o, 'creditEquity')],
      ['First mortgage', shown(o, 'firstMortgage')],
      ['Deferred developer fee', shown(o, 'deferredDeveloperFee')],
      ['Funding gap', shown(o, 'fundingGap')]
    ].concat(o.fundingGapCommittedOnly ? [['Funding gap, committed money only', o.fundingGapCommittedOnly.display]] : [])
      // The gap if the suggested sources that fit come through: beside the funding gap, never in it (paul 28 Dec 2026).
      .concat(ss && num(ss.gapWithFits) && ifNames.length ? [['Gap if these come through (not counted)', Math.abs(ss.gapWithFits) < 1000 ? '$0' : ss.gapWithFits < 0 ? '$0 (' + money(-ss.gapWithFits) + ' to spare)' : money(ss.gapWithFits)]] : []).concat([
      ['Debt coverage, year 1', shown(o, 'dscr')],
      ['Break-even occupancy', shown(o, 'breakEvenOccupancy')],
      ['Net proceeds at sale, year ' + ((r.exit && r.exit.holdYears) || 15), shown(o, 'netExitProceeds')]
    ]).map(function (p) { return [clean(p[0]), clean(p[1])]; }));

    // Homes and rents.
    w.heading('Homes and rents', 2);
    var rows = (r.pricedRows || []).filter(function (x) { return x && x.units > 0; });
    if (rows.length) {
      var totalHomes = 0, totalRent = 0;
      var body = rows.map(function (x) {
        // Market-rate rows carry their rent in `rent`; restricted rows in `contractRent`.
        var mo = num(x.contractRent) ? x.contractRent : (num(x.rent) ? x.rent : null);
        var yr = mo != null ? mo * 12 * x.units : null;
        totalHomes += x.units; if (yr != null) totalRent += yr;
        return [tierWord(x.tier), bedroomWord(x.bedrooms), count(x.units), money(mo), money(yr)];
      });
      var totalRow = ['Total', '', count(totalHomes), '', shown(o, 'annualRents')];
      var tb = T(['Income limit', 'Size', 'Homes', 'Rent a month', 'Rent a year'], body.concat([totalRow]));
      tb.rows[tb.rows.length - 1].forEach(function (c) { c.strong = true; });
      w.table(tb);
      var sizes = {}; rows.forEach(function (x) { sizes[x.bedrooms] = true; });
      var sizeList = Object.keys(sizes);
      var prov = (s.snapshot.inputProvenance && s.snapshot.inputProvenance.fields) || {};
      var defaultSize = rows.every(function (x) {
        if (x.tier === 'market') return true;
        var f = prov['dc-br-' + x.tier];
        return !f || f[0] === 'assumption';
      });
      var gridUsed = r.gridBedrooms && Object.keys(r.gridBedrooms).some(function (k) { return r.gridBedrooms[k] > 0; }) &&
        rows.some(function (x) { var f = prov['dc-units-' + x.tier + '-' + String(x.bedrooms).toLowerCase()]; return f && f[0] !== 'assumption' && f[0] !== 'illustrative'; });
      if (sizeList.length === 1 && defaultSize && !gridUsed) {
        w.para(clean('Every home is a ' + bedroomWord(sizeList[0]) + '. That is the calculator\'s starting setting, not a mix drawn from local need. ' +
          'Set the sizes under AMI Mix & Units per Tier, then make this report again.'), 9, 'bold', [150, 60, 20], 0, 4);
      }
      var rl = s.snapshot.rentLimits || {}, ua = s.snapshot.utilityAllowance || {};
      w.para(clean('Rent a month is what the tenant pays' + (rl.source ? ', from ' + rl.source + (rl.tableYear ? ' (' + rl.tableYear + ')' : '') : '') +
        (ua.applied ? ', less the utility allowance.' : '. No utility allowance is deducted.') +
        ' Rent a year assumes every home is let all year; vacancy is taken off in the operating budget.'), 8, 'normal', [80, 80, 80], 0, 4);
    } else {
      w.para('No homes are entered at any income limit, so there are no rents to show.', 9);
    }

    // Sources and uses.
    w.heading('Sources and uses', 2);
    var groups = (r.budget && r.budget.groups) || {};
    var labels = (global.DealCostBasis && global.DealCostBasis.GROUPS) || Object.keys(groups).map(function (k) { return { id: k, label: k }; });
    var uses = labels.filter(function (g) { return num(groups[g.id]) && groups[g.id] > 0; }).map(function (g) {
      return [g.label, money(groups[g.id]), num(tdc) && tdc > 0 ? pct(groups[g.id] / tdc) : ''];
    });
    if (r.budget && num(r.budget.notItemized) && r.budget.notItemized > 0) uses.push(['Not yet itemized', money(r.budget.notItemized), pct(r.budget.notItemized / tdc)]);
    uses.push(['Total development cost', shown(o, 'totalDevelopmentCost'), '100%']);
    var ut = T(['Uses', 'Amount', 'Share'], uses);
    ut.rows[ut.rows.length - 1].forEach(function (c) { c.strong = true; });
    w.table(ut);
    var src = [], srcSum = 0;
    function add(label, v) { if (num(v) && Math.abs(v) >= 0.5) srcSum += v; if (num(v) && Math.abs(v) >= 0.5) src.push([label, money(v), num(tdc) && tdc > 0 ? (v / tdc < 0.0005 ? 'under 0.1%' : pct(v / tdc)) : '']); }
    if (pf) {
      var tc = pf.taxCredit || {};
      add('Federal credit equity, 9%', tc.nine); add('Federal credit equity, 4%', tc.four);
      add('State credit equity', tc.state); add('Middle-income credit (MIHTC) equity', tc.mihtc); add(tc.addedLabel || 'Other credit equity', tc.added); add('Historic credit equity', tc.historic);
      (pf.hardMortgages || []).forEach(function (m) { add(m.label || 'Mortgage', m.principal); });
      // Historic credit sources are already in taxCredit.historic above (Codex P2, #3072).
      ['government', 'other', 'owner', 'unclassified'].forEach(function (k) {
        (pf[k] || []).forEach(function (m) { add(m.label || m.program || m.name || 'Other source', num(m.principal) ? m.principal : m.amount); });
      });
      add('Deferred developer fee', pf.deferredDevFee);
      if (num(pf.totals && pf.totals.gap) && pf.totals.gap > 0.5) add('Funding gap (not yet sourced)', pf.totals.gap);
    } else {
      add('Credit equity', r.equity); add('First mortgage', r.mortgage); add('Deferred developer fee', r.deferredDevFee);
      if (num(r.fundingGap) && r.fundingGap > 0.5) add('Funding gap (not yet sourced)', r.fundingGap);
    }
    // The total is the sum of the rows above, so the table always adds up; any difference from cost is said in words (Codex P2, #3072).
    var srcOff = num(tdc) && tdc > 0 ? srcSum - tdc : 0;
    if (Math.abs(srcOff) < 1) src.push(['Total', shown(o, 'totalDevelopmentCost'), '100%']);
    else src.push(['Total', money(srcSum), num(tdc) && tdc > 0 ? pct(srcSum / tdc) : '']);
    var st = T(['Sources', 'Amount', 'Share'], src);
    st.rows[st.rows.length - 1].forEach(function (c) { c.strong = true; });
    w.table(st);
    // MIHTC equity is printed with its limits, as on the screen (Codex audit #3273): a conditional or under-minimum
    // amount must not read as usable funding on its own.
    var miRec = r.costBasis && r.costBasis.mihtc;
    if (miRec && miRec.entered && miRec.equity !== null && miRec.limits && miRec.limits.length) {
      w.para(clean('Middle-income credit (MIHTC) equity of ' + money(miRec.equity) + (miRec.compatible === false ? ' is not counted in the sources above. ' : miRec.conditional ? ' is a conditional estimate: this deal could not request it as it stands. ' : ' is a screening estimate. ') +
        miRec.limits.join(' ')), 9, miRec.conditional || miRec.compatible === false ? 'bold' : 'normal', miRec.conditional || miRec.compatible === false ? [150, 60, 20] : [70, 70, 70], 0, 4);
    }
    if (Math.abs(srcOff) >= 1) {
      w.para(clean(srcOff > 0
        ? 'The sources entered come to ' + money(srcSum) + ', ' + money(srcOff) + ' more than the development cost of ' + money(tdc) + '. A lender or investor will expect the sources to be cut back to the cost.'
        : 'The sources listed come to ' + money(srcSum) + ', ' + money(-srcOff) + ' less than the development cost of ' + money(tdc) + '.' +
          (o.fundingGap && o.fundingGap.unavailableReason ? ' The funding gap is not counted because it could not be worked out: ' + oneLine(o.fundingGap.unavailableReason) : '')), 9, 'bold', [150, 60, 20], 0, 4);
    }

    // Operating budget and cash flow.
    var proj = r.projection && r.projection.rows;
    // The model runs past the hold period for the loan schedule; the report shows the hold period.
    if (proj && num(r.projection.years)) proj = proj.slice(0, r.projection.years);
    if (proj && proj.length) {
      var y1 = proj[0];
      w.heading('Operating budget, year 1', 2);
      var op = [['Rent from all homes', money(y1.grossRents)]];
      if (num(y1.otherIncome) && y1.otherIncome) op.push(['Other income', money(y1.otherIncome)]);
      op.push(['Less vacancy' + (num(r.vacancyRate) ? ' (' + pct(r.vacancyRate) + ')' : ''), money(-y1.vacancyLoss)]);
      op.push(['Effective income', money(y1.egi)]);
      op.push(['Operating expenses' + (r.operatingSummary && num(r.operatingSummary.perUnitMonth) ? ' (' + money(r.operatingSummary.perUnitMonth) + ' a home a month)' : ''), money(-y1.opex)]);
      op.push(['Replacement reserves', money(-y1.repReserve)]);
      op.push(['Property tax', money(-y1.propTax)]);
      op.push(['Net operating income', shown(o, 'stabilizedNoi')]);
      op.push(['First mortgage payments', money(-y1.seniorDebtService)]);
      if (num(y1.debtService) && num(y1.seniorDebtService) && Math.abs(y1.debtService - y1.seniorDebtService) >= 0.5) op.push(['Other must-pay loan payments', money(-(y1.debtService - y1.seniorDebtService))]);
      // Everything else the engine takes out before cash flow, so the budget adds up (Codex P2, #3072).
      [['bridgeDebtService', 'Bridge loan payments'], ['assetMgmtFee', 'Asset management fee'], ['contingentPaid', 'Cash-flow loan payments']].forEach(function (d) {
        if (num(y1[d[0]]) && Math.abs(y1[d[0]]) >= 0.5) op.push([d[1], money(-y1[d[0]])]);
      });
      op.push(['Cash flow after debt', money(y1.cashFlow)]);
      var ot = T(null, op);
      ot.rows.forEach(function (row) { if (/^(Effective income|Net operating income|Cash flow after debt)$/.test(row[0].text)) row.forEach(function (c) { c.strong = true; }); });
      w.table(ot);

      w.heading(proj.length + '-year cash flow', 2);
      w.table(T(['Year', 'Effective income', 'Expenses', 'Net operating income', 'Loan payments and fees', 'Cash flow', 'Debt coverage'],
        proj.map(function (y) {
          if (y.unavailableReason) return [String(y.year), 'not available', '', '', '', '', ''];
          var paid = y.debtService + (y.bridgeDebtService || 0) + (y.assetMgmtFee || 0) + (y.contingentPaid || 0);
          return [String(y.year), money(y.egi), money(y.opex + y.repReserve + y.propTax), money(y.noi), money(paid), money(y.cashFlow), times(y.dscr)];
        })));
      var ex = r.exit || {};
      if (num(ex.resale)) {
        w.para(clean('At a sale in year ' + ex.holdYears + ', at a ' + pct(ex.exitCap) + ' cap rate, the property is worth about ' + shown(o, 'resaleValue') +
          '; after paying off ' + shown(o, 'firstMortgageAtExit') + ' of first mortgage' + (num(ex.softBal) && ex.softBal > 0 ? ' and ' + shown(o, 'softDebtAtExit') + ' of soft loans' : '') +
          ', ' + shown(o, 'netExitProceeds') + ' is left.'), 9, 'normal', null, 0, 4);
      }
    }
    stressAndLender(w, s);

    w.heading('Main assumptions', 2);
    w.kv([
      ['Credit pricing', num(r.equityPrice) ? '$' + r.equityPrice.toFixed(2) + ' per credit' : 'not available'],
      ['Mortgage rate', num(r.interestRate) ? r.interestRate.toFixed(2) + '%' +
        (s.snapshot.permRate && s.snapshot.permRate.placeholder && !(r.permLoan && r.permLoan.applied) ? ' (placeholder, not sourced' + (s.snapshot.permRate.treasuryLoaded === false ? ': the 10-year Treasury rate did not load; enter your lender\'s rate)' : ')') : '') : 'not available'],
      ['Mortgage term', num(r.term) ? r.term + ' years' : 'not available'],
      ['Debt coverage the lender requires', num(r.dcr) ? times2(r.dcr) : 'not available'],
      ['Developer fee', num(r.devfeePct) ? pct(r.devfeePct) + ' of cost (' + shown(o, 'developerFee') + ')' : shown(o, 'developerFee')],
      ['Vacancy', pct(r.vacancyRate)],
      ['Rent growth a year', r.exit ? pct(r.exit.rentGrowth) : 'not available'],
      ['Expense growth a year', r.exit ? pct(r.exit.expGrowth) : 'not available'],
      ['Set-aside election', r.minimumSetAsideElection || 'not available'],
      ['Share of homes that earn credits', pct(r.applicableFraction)]
    ].map(function (p) { return [clean(p[0]), clean(p[1])]; }));
    w.para('Every input, and where each one came from, is listed at the end of this report.', 8, 'italic', [90, 90, 90], 0, 4);
  }

  // ── For-sale ownership report ────────────────────────────────────────
  function ownershipBody(w, s) {
    var r = s.result, o = s.outputs, f = r.forSale || {};
    var units = r.units;
    w.heading('The deal at a glance', 2);
    var lead = count(units) + ' for-sale ' + plural(units, 'home', 'homes') + ' in ' + s.place + ', priced for buyers at ' + pct(f.targetAmiPct, 0) + ' of area median income. ';
    if (num(f.subsidyGapPerUnit) && f.subsidyGapPerUnit > 0.5) {
      lead += 'Each home costs ' + shown(o, 'costPerUnit') + ' to build; that buyer can pay ' + shown(o, 'maxAffordablePrice') +
        ', so each home needs ' + shown(o, 'subsidyGapPerUnit') + ' of subsidy, ' + shown(o, 'totalOwnershipGap') + ' in all.';
    } else if (num(f.subsidyGapPerUnit)) {
      lead += 'Each home costs ' + shown(o, 'costPerUnit') + ' to build and that buyer can pay ' + shown(o, 'maxAffordablePrice') + ', so no subsidy is needed.';
    } else {
      lead += 'The subsidy per home is not available: ' + shown(o, 'subsidyGapPerUnit') + '.';
    }
    w.para(clean(lead), 10, 'normal', null, 0, 6);
    w.kv([
      ['Total development cost', money(r.tdc)],
      ['Homes', count(units)],
      ['Cost per home', shown(o, 'costPerUnit')],
      ['Cost per square foot', shown(o, 'costPerGrossSf')],
      ['Buyer income target', pct(f.targetAmiPct, 0) + ' AMI' + (num(f.ami4Person) ? ' (100% AMI, family of four: ' + money(f.ami4Person) + ')' : '')],
      ['Buyer income used', num(f.buyerIncome4Person) ? money(f.buyerIncome4Person) + ' a year, family of four (' +
        (f.buyerIncomeSource === 'chfa-published-limit' ? 'CHFA published limit' : 'HUD median times the target') + ')' : '—'],
      ['Price that buyer can pay', shown(o, 'maxAffordablePrice')],
      ['Subsidy needed per home', shown(o, 'subsidyGapPerUnit')],
      ['Subsidy needed, all homes', shown(o, 'totalOwnershipGap')]
    ].map(function (p) { return [clean(p[0]), clean(p[1])]; }));

    var sizes = Array.prototype.map.call(document.querySelectorAll('#dc-size-results .dc-size-out'), function (p) { return oneLine(p.innerText || p.textContent); }).filter(Boolean);
    if (sizes.length) {
      w.heading('What a buyer can pay, by home size', 2);
      sizes.forEach(function (t) { w.para(clean(t), 9, 'normal', null, 8, 2); });
      var note = document.getElementById('dc-size-cost-ref');
      if (note && oneLine(note.textContent)) w.para(clean(oneLine(note.textContent)), 8, 'normal', [80, 80, 80], 0, 4);
    }

    // How the price is figured, from the report record (audit CX-49), so the price can be checked by hand.
    var op = s.snapshot && s.snapshot.reportMeta && s.snapshot.reportMeta.ownershipPrice;
    var opLines = op && global.DealCalculatorReportMeta && global.DealCalculatorReportMeta.ownershipPriceLines ? global.DealCalculatorReportMeta.ownershipPriceLines(op) : [];
    if (opLines.length) {
      w.heading('How the buyer’s price is figured', 2);
      w.table(T(['Term', 'Used'], opLines.map(function (l) { var i = l.indexOf(': '); return i > 0 ? [clean(l.slice(0, i)), clean(l.slice(i + 2))] : [clean(l), '']; })));
    }

    var groups = (r.budget && r.budget.groups) || {};
    var labels = (global.DealCostBasis && global.DealCostBasis.GROUPS) || [];
    if (r.budget && r.budget.reason) {
      w.heading('Development cost', 2);
      w.para(clean('Every result uses the total development cost, ' + money(r.tdc) + '. ' + r.budget.reason + ' The itemized lines in the appendix are not used.'), 9, 'normal', null, 0, 4);
    }
    var uses = labels.filter(function (g) { return num(groups[g.id]) && groups[g.id] > 0; }).map(function (g) { return [g.label, money(groups[g.id])]; });
    if (uses.length) {
      w.heading('Development cost', 2);
      // Cost above the itemized budget is shown, so the rows add up to the total (Codex P2, #3072).
      if (r.budget && num(r.budget.notItemized) && r.budget.notItemized > 0) uses.push(['Not yet itemized', money(r.budget.notItemized)]);
      uses.push(['Total development cost', money(r.tdc)]);
      var ut = T(['Use', 'Amount'], uses);
      ut.rows[ut.rows.length - 1].forEach(function (c) { c.strong = true; });
      w.table(ut);
    }

    var fs = f.developerFundingStack;
    if (fs) {
      w.heading('Paying for the gap', 2);
      if (fs.appliedSources && fs.appliedSources.length) {
        w.table(T(['Source counted', 'Per home', 'All homes'], fs.appliedSources.map(function (a) {
          return [a.name || a.id, money(a.appliedAmountPerUnit), num(a.appliedAmountPerUnit) && num(r.units) ? money(a.appliedAmountPerUnit * r.units) : 'not available'];
        })));
      } else {
        w.para('No funding source is counted against the gap yet.', 9);
      }
      w.para(clean('Gap left after counted sources: ' + money(fs.residualGapPerUnit) + ' per home, ' + money(fs.residualTotalGap) + ' in all.'), 9, 'bold');
    }

    var rs = f.ownershipResale;
    if (rs && rs.rows && rs.rows.length) {
      w.heading('Resale limits compared', 2);
      w.table(T(['Resale rule', 'Program', 'Buy price', 'Highest resale price', 'Stays affordable?'], rs.rows.map(function (x) {
        // A price with a qualification (e.g. selling costs left out) carries a mark and its note below (Codex P2, #3072).
        var price = x.unavailableReason ? 'not available' : money(x.maxResalePrice) + (x.priceNote ? ' *' : '');
        return [x.label, x.sourceProgram || '', money(x.purchasePrice), price, x.unavailableReason ? clean(x.unavailableReason) : (x.preservationLabel || '')];
      })));
      var notes = [];
      rs.rows.forEach(function (x) { if (!x.unavailableReason && x.priceNote && notes.indexOf(x.priceNote) < 0) notes.push(x.priceNote); });
      notes.forEach(function (n) { w.para(clean('* ' + n), 8, 'bold', [150, 60, 20], 0, 4); });
      var yrs = rs.rows[0] && rs.rows[0].holdingPeriodYears;
      if (yrs) w.para(clean('Resale prices are after ' + yrs + ' years of ownership. The rules are compared, not ranked.'), 8, 'normal', [80, 80, 80], 0, 4);
    }
    w.para('Every input, and where each one came from, is listed at the end of this report.', 8, 'italic', [90, 90, 90], 0, 4);
  }

  // ── Appendix: every input and its source (the deal file's report record) ──
  // Written exactly as the record has it (only characters the PDF fonts lack
  // are swapped), so the report and the deal file always agree.
  function lite(t) { return String(t == null ? '' : t).replace(/[‐‑‒–—−]/g, '-').replace(/≤/g, '<=').replace(/≥/g, '>='); }
  // "20000000 [illustrative]" -> "20,000,000 [illustrative]": the record's value, grouped for reading.
  function figure(t) { return String(t).replace(/(^|[^\d.])([1-9]\d{4,})(?![\d.])/g, function (m, pre, d) { return pre + Number(d).toLocaleString('en-US'); }); }
  function appendix(w, sections, report) {
    if (!sections || !sections.length) return;
    w.newPage();
    w.heading('Appendix: sources, inputs and methods', 2);
    w.para('The record behind every figure above, as saved in the deal file.', 8.5, 'italic', [90, 90, 90], 0, 4);
    sections.forEach(function (sec) {
      w.heading(lite(sec.heading), 3);
      var has = sec.entries && sec.entries.length;
      if (sec.key === 'sources' && has && report && report.sources) {
        report.sources.forEach(function (src) {
          w.para(lite(src.source), 8.5, 'bold', null, 0, 1);
          w.para(lite('Date: ' + (src.vintage == null ? 'not given' : src.vintage) + (src.effectiveDate ? ', effective ' + src.effectiveDate : '') +
            '  |  Area: ' + (src.geography == null ? 'not given' : src.geography)), 8, 'normal', [70, 70, 70], 8, 1);
          if (src.sourceUrl) w.para(lite(src.sourceUrl), 7.5, 'normal', [20, 80, 160], 8, 1);
          var seen = {};
          (src.fields || []).forEach(function (f) {
            if (seen[f.definition]) return; seen[f.definition] = true;
            w.para(lite('- ' + f.definition), 7.5, 'normal', [60, 60, 60], 8, 0);
          });
          w.y += 5;
        });
        return;
      }
      if (sec.key === 'assumptions' && has) {
        // Budget lines go in one table; inputs left at zero or blank are listed
        // together. Each definition is still written once, word for word.
        var names = {}, opNames = {}, incNames = {};
        ((global.DealCostBasis && global.DealCostBasis.LINE_TEMPLATE) || []).forEach(function (l) { names[l.id] = l.label; });
        var ob = global.DealOperatingBudget || {};
        (ob.LINE_TEMPLATE || []).forEach(function (l) { opNames[l.id] = l.label; });
        (ob.INCOME_TEMPLATE || []).forEach(function (l) { incNames[l.id] = l.label; });
        var rows = [], idle = {}, lines = {}, order = [], defs = {}, ops = [], opDef = {};
        sec.entries.forEach(function (e) {
          var t = lite(e.text), m = /^([\s\S]*): ([^:]*\[\w+\])$/.exec(t);
          var id = (e.fieldIds && e.fieldIds[0]) || '';
          var cm = /^dc-cost-([a-z0-9_]+?)(-basis|-eligible|-used)?$/.exec(id);
          if (m && cm && names[cm[1]]) {
            var key = cm[2] ? cm[2].slice(1) : 'amount';
            if (!lines[cm[1]]) { lines[cm[1]] = {}; order.push(cm[1]); }
            lines[cm[1]][key] = m[2];
            defs[key] = m[1];
            return;
          }
          var om = /^dc-op-(income-)?([a-z0-9_]+)$/.exec(id);
          var oname = om && (om[1] ? incNames[om[2]] : opNames[om[2]]);
          if (m && oname) { ops.push([om[1] ? 'Income: ' + oname : oname, figure(m[2])]); opDef[m[1]] = true; return; }
          var v = m && /^(0|\(blank\)|) \[(\w+)\]$/.exec(m[2]);
          if (v) { idle[m[2]] = idle[m[2]] || []; if (idle[m[2]].indexOf(m[1]) === -1) idle[m[2]].push(m[1]); return; }
          rows.push(m ? [{ text: m[1], span: 1 }, { text: figure(m[2]), span: 1 }] : [{ text: t, span: 2 }]);
        });
        if (rows.length) w.table({ headRows: 1, rows: [[{ text: 'Input', span: 1, head: true }, { text: 'Value and basis', span: 1, head: true }]].concat(rows) });
        Object.keys(idle).forEach(function (k) {
          w.para(lite('Set to ' + k + ': ' + idle[k].join(' ')), 7.5, 'normal', [70, 70, 70], 0, 4);
        });
        if (order.length) {
          w.heading('Development budget lines', 4);
          var legend = { amount: 'Amount', basis: 'In eligible basis', eligible: 'Part in basis', used: 'Contingency used' };
          // Only the columns the record holds: a for-sale deal's record has no basis columns (Codex audit #3275).
          var cols = ['amount', 'basis', 'eligible', 'used'].filter(function (k) { return k === 'amount' || defs[k]; });
          w.table({ headRows: 1, rows: [['Budget line'].concat(cols.map(function (k) { return legend[k]; })).map(function (h) { return { text: h, span: 1, head: true }; })].concat(order.map(function (id) {
            var l = lines[id];
            return [names[id]].concat(cols.map(function (k) { return k === 'basis' ? (l.basis || '-') : figure(l[k] || '-'); })).map(function (c) { return { text: c, span: 1 }; });
          })) });
          w.para(lite(Object.keys(legend).filter(function (k) { return defs[k]; }).map(function (k) { return legend[k] + ': ' + defs[k]; }).join(' ')), 7.5, 'normal', [70, 70, 70], 0, 4);
        }
        if (ops.length) {
          w.heading('Operating budget lines', 4);
          w.table({ headRows: 1, rows: [[{ text: 'Line', span: 1, head: true }, { text: 'Per home a year, and basis', span: 1, head: true }]].concat(ops.map(function (r) { return [{ text: r[0], span: 1 }, { text: r[1], span: 1 }]; })) });
          w.para(lite(Object.keys(opDef).join(' ')), 7.5, 'normal', [70, 70, 70], 0, 4);
        }
        return;
      }
      (has ? sec.entries : [{ text: sec.empty }]).forEach(function (e) {
        String(lite(e.text)).split('\n').forEach(function (line, i) { w.para(line, 8, i === 0 && sec.key === 'methodology' ? 'bold' : 'normal', null, i ? 8 : 0, i ? 1 : 2); });
        w.y += 3;
      });
    });
  }

  async function build(JsPDF, opts) {
    opts = opts || {};
    var calc = global.__DealCalc;
    var result = opts.result || (calc && calc.getResult ? calc.getResult() : null);
    if (!result) throw new Error('No calculator result to report.');
    var snapshot = opts.snapshot || {};
    var mode = snapshot.dealMode || 'rental';
    var outputs = snapshot.outputs || (calc && calc.getOutputRecords ? calc.getOutputRecords(result, mode) : {});
    var s = { result: result, outputs: outputs, snapshot: snapshot, place: clean(opts.place || 'the selected county') };
    // Write the report; if its last page would hold only a line or two (the closing limitation, say), write it
    // again with a little less space between lines and blocks so that ending stays with the page before it
    // (Codex whole-site review V4, 6 Dec 2026). Nothing is dropped or reordered, and the same figures are written.
    function write(fit) {
      LINE = fit[0]; SP = fit[1];
      var pdf = new JsPDF({ orientation: 'p', unit: 'pt', format: 'letter', compress: true });
      var w = new Writer(pdf);
      w.para(clean(opts.title || 'Deal Calculator report'), 18, 'bold', [12, 60, 45], 0, 2);
      if (opts.subtitle) w.para(clean(opts.subtitle), 9.5, 'normal', [70, 70, 70], 0, 2);
      if (opts.link) {
        w.font(8.5, 'normal', [20, 80, 160]);
        pdf.textWithLink('Open this deal in the Deal Calculator', w.x, w.y + 8.5, { url: opts.link });
        w.y += 14;
      }
      w.para('A screening estimate from public data and the inputs listed at the end. It is not underwriting, an appraisal or a market study.', 8, 'italic', [90, 90, 90], 0, 6);
      w.rule();
      if (mode === 'ownership') ownershipBody(w, s); else rentalBody(w, s);
      appendix(w, opts.sections, snapshot.reportMeta);
      return { pdf: pdf, w: w, pages: w.pages, fill: (w.y - PAGE_MARGIN) / (w.bottom - PAGE_MARGIN) };
    }
    var out = null;
    try {
      for (var f = 0; f < FITS.length; f++) {
        var tryOut = write(FITS[f]);
        if (!out) { out = tryOut; if (out.pages === 1 || out.fill >= ORPHAN_FILL) break; continue; }
        // A tighter pass that saves the page wins; one that does not is not used, and the next is tried.
        if (tryOut.pages < out.pages) { out = tryOut; break; }
      }
    } finally { LINE = FITS[0][0]; SP = FITS[0][1]; }
    var pdf = out.pdf, w = out.w;
    pdf.__dealReport = { mode: mode, writer: w };
    // Wrapped: a promise that resolves with the jsPDF object itself would ask it for .then.
    return { pdf: pdf };
  }
  // ── Income mix comparison (members; js/components/dc-mix-options.js) ──────────
  // One page sets out the tradeoff and compares the three mixes (most need, the need that pencils, best pro forma); then a page each on why the mix matters, its homes and capture; then how far
  // to trust the numbers. Every figure is the calculator's own result for that mix.
  function buildMixComparison(JsPDF, opts) {
    var c = opts.comparison, mixes = c.mixes;
    var pdf = new JsPDF({ orientation: 'p', unit: 'pt', format: 'letter', compress: true });
    var w = new Writer(pdf);
    var f = function (x, k, fmt) { return x.figures ? fmt(x.figures[k]) : 'not available'; };
    var cap = function (x) { var m = x.capture && x.capture.max; return m && m.share === Infinity ? 'No renters qualify (' + m.band + '% AMI)' : m && num(m.share) && Number.isFinite(m.share) ? pct(m.share) + ' (' + m.band + '% AMI)' : 'not counted'; };
    w.para('Income mix comparison', 18, 'bold', [12, 60, 45], 0, 2);
    w.para(clean((c.all || c.total) + ' rental homes in ' + (opts.place || 'the selected county') + ', ' + (c.kept ? c.total + ' of them ' : '') + 'set three ways at 30, 50 and 60% of area median income' + (c.kept ? ' (the other ' + c.kept + ' stay as entered)' : '') + '. Made ' +
      new Date().toLocaleString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) + '.'), 9.5, 'normal', [70, 70, 70], 0, 2);
    if (opts.link) {
      w.font(8.5, 'normal', [20, 80, 160]);
      pdf.textWithLink('Open this deal in the Deal Calculator', w.x, w.y + 8.5, { url: opts.link });
      w.y += 14;
    }
    w.para('Everything else (cost, credit price, rate, expenses, vacancy of ' + clean(c.vacancy || '?') + '%) is the deal as entered, the same for all three. A screening estimate, not underwriting or a market study.', 8, 'italic', [90, 90, 90], 0, 6);
    w.rule();
    if (c.tradeoff) { w.heading('Serving the need against the pro forma', 2); w.para(clean(c.tradeoff), 9.5, 'normal', null, 0, 6); }
    w.heading('The three mixes side by side', 2);
    var head = [''].concat(mixes.map(function (x) { return x.name; }));
    var rows = [
      ['Homes at 30 / 50 / 60% AMI'].concat(mixes.map(function (x) { return [30, 50, 60].map(function (b) { return x.units[b] || 0; }).join(' / '); })),
      ['Highest capture, by band'].concat(mixes.map(cap)),
      ['Rent a year, all homes'].concat(mixes.map(function (x) { return f(x, 'rents', money); })),
      ['Year-1 net operating income'].concat(mixes.map(function (x) { return f(x, 'noi', money); })),
      ['Mortgage it supports'].concat(mixes.map(function (x) { return f(x, 'mortgage', money); })),
      ['Credit equity'].concat(mixes.map(function (x) { return f(x, 'equity', money); })),
      ['Funding gap'].concat(mixes.map(function (x) { return f(x, 'gap', money); })),
      ['Break-even occupancy'].concat(mixes.map(function (x) { return f(x, 'breakEven', function (v) { return pct(v); }); })),
      ['Debt coverage if vacancy rises ' + (c.stressPp || 5) + ' points'].concat(mixes.map(function (x) { return f(x, 'vac5', times); }))
    ];
    w.table(T(head, rows));
    w.heading('In one line each', 3);
    mixes.forEach(function (x) { w.para(clean(x.name + ': ' + x.explain.pencils), 9, 'normal', null, 0, 3); });

    mixes.forEach(function (x) {
      w.newPage();
      w.heading(clean(x.name + ': why this mix matters'), 1);
      w.para(clean(x.rule), 9, 'italic', [80, 80, 80], 0, 6);
      w.heading('Who it serves', 3); w.para(clean(x.explain.serves), 9.5, 'normal', null, 0, 4);
      w.heading('Does it pencil?', 3); w.para(clean(x.explain.pencils), 9.5, 'normal', null, 0, 4);
      if (x.explain.risk) { w.heading('What could go wrong', 3); w.para(clean(x.explain.risk), 9.5, 'normal', null, 0, 4); }
      if (x.rows && x.rows.length) {
        w.heading('Homes and rents', 3);
        w.table(T(['Income limit', 'Size', 'Homes', 'Rent a month'], x.rows.map(function (r) { return [tierWord(r.tier), bedroomWord(r.bedrooms), count(r.units), money(r.rent)]; })));
      }
      var capRows = [];
      (x.capture.rows || []).forEach(function (r) {
        if (r.renters == null) { capRows.push([r.band + '% AMI', 'all', count(r.homes), 'not counted', '']); return; }
        capRows.push([r.band + '% AMI', 'all sizes', count(r.homes), count(r.renters), Number.isFinite(r.share) ? pct(r.share) : 'no renters']);
        r.sizes.forEach(function (z) { capRows.push(['', bedroomWord(z.size.toUpperCase()), count(z.homes), z.renters == null ? 'not counted' : count(z.renters), z.renters == null ? '' : Number.isFinite(z.share) ? pct(z.share) : 'no renters']); });
      });
      if (capRows.length) {
        w.heading('Can the market fill it?', 3);
        var ct = T(['Band', 'Size', 'Homes', 'Renters who qualify', 'Share'], capRows);
        w.table(ct);
        w.para(clean('Renters counted in ' + (c.area || 'the whole county') + ', the CHFA market-study way (HUD CHAS 2019-2023 scaled to Census ACS 2020-2024 renters; CHFA 2026 income limits; 1BR 1-2 people, 2BR 2-3, 3BR 3-5).'), 7.5, 'normal', [80, 80, 80], 0, 4);
      }
      if (x.figures) w.room(60);
      if (x.figures) w.kv([
        ['Year-1 net operating income', money(x.figures.noi)], ['Mortgage it supports', money(x.figures.mortgage)],
        ['Funding gap', money(x.figures.gap)], ['Debt coverage, year 1', times(x.figures.dscr)],
        ['Debt coverage if vacancy rises ' + (c.stressPp || 5) + ' points', times(x.figures.vac5)], ['Break-even occupancy', pct(x.figures.breakEven)]
      ].map(function (p) { return [clean(p[0]), clean(p[1])]; }));
    });

    w.newPage();
    w.heading('How far to trust these numbers', 1);
    (c.limits || []).forEach(function (l) { w.para(clean('- ' + l), 9.5, 'normal', null, 0, 4); });
    w.heading('Sources', 3);
    w.para(clean('Local shortfall: ' + c.need.source + ' (' + c.need.vintage + '), ' + c.need.label + ', ' + c.need.sourceUrl + '.'), 8.5, 'normal', null, 0, 3);
    w.para('Renters who qualify: COHO count the CHFA market-study way, data/market/chfa_renter_demand_co.json.', 8.5, 'normal', null, 0, 3);
    w.para('Rents, income, mortgage, gap and stress: the COHO Deal Calculator engine (js/deal-engine.js) with the deal as entered.', 8.5, 'normal', null, 0, 3);
    return pdf;
  }

  function finish(pdf, title) { footer(pdf, title || 'COHO Analytics Deal Calculator'); }

  // FOOTER_SPACE: what other writers keep free at the foot of a page so finish()'s footer has room.
  global.DealReportPdf = { build: build, buildMixComparison: buildMixComparison, finish: finish, clean: clean, FOOTER_SPACE: FOOTER };
})(typeof window !== 'undefined' ? window : globalThis);
