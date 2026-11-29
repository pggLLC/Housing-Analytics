/*
 * Compare income mixes (members; paul, 29 Nov 2026: "capture rates, vacancy all need to show how the deal pencils,
 * there should be a comparative pdf if all are offered"; members only, his pick the same day).
 *
 * The same deal, worked out by the calculator's own engine for three ways to set its homes at 30, 50 and 60% AMI:
 *   - Most need: in proportion to the local shortfall at each band (what "Pre-fill from local need" sets);
 *   - Balanced: deeper homes capped at a share of the deal (CAP below, shown on screen), each band kept at or under
 *     10% of the renters who qualify for it, the rest at 60%;
 *   - Workforce: every home at 60%.
 * Each band's homes are split by bedroom size in proportion to the renters in that band whom each size fits (the
 * CHFA-method count in js/components/dc-market-test.js). For each mix: capture by band and size, year-1 income, the
 * mortgage it supports, the gap, and debt coverage when vacancy rises 5 points (the engine's own stress test).
 * Nothing on the page changes until "Use this mix". "Download comparison (PDF)" writes it out
 * (js/deal-report-pdf.js buildMixComparison). Members only: js/components/dc-member-gate.js shows the card instead
 * on the public site.
 */
(function (global) {
  'use strict';
  var BANDS = [30, 50, 60];
  var SIZES = ['1br', '2br', '3br'];
  var CAP = { 30: 0.10, 50: 0.20 };   // Balanced: the most of the deal's homes at each deeper band
  var GOOD = 0.10;                     // the calculator's capture starting rule (dc-market-test.js GOOD)

  function num(v) { return typeof v === 'number' && isFinite(v); }
  function money(v) { return num(v) ? (v < 0 ? '-$' : '$') + Math.round(Math.abs(v)).toLocaleString('en-US') : 'not available'; }
  function pct(v) { return num(v) ? (Math.round(v * 1000) / 10).toFixed(1).replace(/\.0$/, '') + '%' : 'not available'; }
  function times(v) { return num(v) ? v.toFixed(2) + 'x' : 'not available'; }
  function esc(t) { return String(t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function sum(o) { return SIZES.reduce(function (t, k) { return t + (o && o[k] > 0 ? o[k] : 0); }, 0); }

  // Homes per band -> homes per band and size. counts = renters per size in each band; a band with no count keeps
  // the tier's own single size (dc-br-<band>).
  function sized(units, local, DC) {
    var mix = {};
    BANDS.forEach(function (b) {
      mix[b] = {};
      if (!(units[b] > 0)) return;
      var counts = local && local.byBand && local.byBand[b];
      var split = counts ? DC.splitByShares(units[b], counts, SIZES) : null;
      if (split) { SIZES.forEach(function (k) { mix[b][k] = split[k] || 0; }); return; }
      var sel = document.getElementById('dc-br-' + b), br = sel && sel.value ? sel.value : '2br';
      mix[b][br] = units[b];
    });
    return mix;
  }

  // Capture: homes / renters who qualify, by band (for the sizes the band's homes come in) and by size.
  function capture(mix, local) {
    var rows = [], max = null;
    BANDS.forEach(function (b) {
      var m = mix[b] || {}, homes = sum(m);
      if (!homes) return;
      var counts = local && local.byBand && local.byBand[b];
      if (!counts) { rows.push({ band: b, homes: homes, renters: null, share: null, sizes: [] }); return; }
      var offered = SIZES.filter(function (k) { return m[k] > 0; });
      var renters = offered.reduce(function (t, k) { return t + (counts[k] || 0); }, 0);
      var share = renters > 0 ? homes / renters : Infinity;
      rows.push({ band: b, homes: homes, renters: renters, share: share, sizes: offered.map(function (k) {
        return { size: k, homes: m[k], renters: counts[k] || 0, share: counts[k] > 0 ? m[k] / counts[k] : Infinity };
      }) });
      if (max == null || share > max.share) max = { band: b, share: share };
    });
    return { rows: rows, max: max };
  }

  // The three mixes, as homes per band.
  function plans(total, need, local) {
    var g = need.gaps, T = need.total;
    var n30 = Math.round(total * (g['30'] || 0) / T), n50 = Math.round(total * (g['50'] || 0) / T);
    var most = { 30: n30, 50: n50, 60: Math.max(0, total - n30 - n50) };
    // Balanced: no more deep homes than the need mix has, within the caps, and each deeper band at or under 10%
    // of the renters who qualify for it.
    var b30 = Math.min(Math.round(total * CAP[30]), most[30]);
    var b50 = Math.min(Math.round(total * CAP[50]), most[30] + most[50] - b30);
    function pool(b) { var c = local && local.byBand && local.byBand[b]; return c ? sum(c) : null; }
    var p30 = pool(30), p50 = pool(50);
    if (p30 != null) b30 = Math.min(b30, Math.floor(p30 * GOOD));
    if (p50 != null) b50 = Math.min(b50, Math.floor(p50 * GOOD));
    var balanced = { 30: b30, 50: b50, 60: Math.max(0, total - b30 - b50) };
    return [
      { key: 'need', name: 'Most need', units: most,
        rule: 'Homes in proportion to the local shortfall at each band (' + need.label + '), as "Pre-fill from local need" sets them.' },
      { key: 'balanced', name: 'Balanced', units: balanced,
        rule: 'At most ' + Math.round(CAP[30] * 100) + '% of the homes at 30% AMI and ' + Math.round(CAP[50] * 100) + '% at 50% AMI, no more than the local shortfall calls for, each band within 10% of the renters who qualify for it; the rest at 60% AMI.' },
      { key: 'workforce', name: 'Workforce', units: { 30: 0, 50: 0, 60: total }, rule: 'Every home at 60% AMI.' }
    ];
  }

  // The words for each mix: who it serves, whether it pencils, what could go wrong. Built from its own figures.
  function explain(m) {
    var total = BANDS.reduce(function (t, b) { return t + (m.units[b] || 0); }, 0);
    var deep = (m.units[30] || 0), mid = (m.units[50] || 0);
    var serves;
    if (!deep && !mid) serves = 'All ' + total + ' homes are for households earning up to 60% of area median income. No home is set aside for households below that.';
    else serves = deep + ' of the ' + total + ' homes (' + pct(deep / total) + ') are for households at or below 30% of area median income, the renters the area is shortest of' +
      (mid ? ', and ' + mid + ' are at 50% AMI' : '') + '.' + (m.units[60] ? ' ' + m.units[60] + ' are at 60% AMI.' : '');
    if (m.kept) serves += ' The other ' + m.kept + ' homes stay at the bands entered for them (outside 30 to 60% AMI).';
    var f = m.figures, pencils;
    if (!f) pencils = 'The calculator could not work this mix out: ' + (m.reason || 'a figure it needs is missing') + '.';
    else {
      pencils = num(f.noi) && num(f.mortgage) ? 'Year-1 net operating income of ' + money(f.noi) + ' supports a first mortgage of ' + money(f.mortgage) + '. '
        : 'The calculator could not work out the income or the mortgage for this mix; check the inputs it flags above. ';
      // An unknown gap is not a zero gap (AGENTS.md): say "no gap" only for a worked-out zero.
      if (!num(f.gap)) pencils += 'The funding gap could not be worked out, so whether the sources cover the cost is not known; check the inputs the calculator flags above.';
      else if (f.gap > 0.5) pencils += 'With the credit equity of ' + money(f.equity) + ', ' + money(f.gap) + ' is still to be found (' + money(f.gap / m.all) + ' a home).';
      else pencils += 'With the credit equity of ' + money(f.equity) + ', the sources cover the cost: no gap.';
    }
    var risk = [];
    if (f && num(f.vac5)) {
      risk.push('If vacancy rises 5 points, debt coverage is ' + times(f.vac5) +
        (f.vac5 >= (f.dscrTarget || 1.2) ? ', still at the ' + times(f.dscrTarget || 1.2) + ' the loan was sized to.'
          : f.vac5 >= 1 ? ': the loan is still paid, with little to spare.' : ': rent no longer covers the loan payment.'));
    }
    var mx = m.capture && m.capture.max;
    if (mx && num(mx.share) && Number.isFinite(mx.share)) {
      risk.push(mx.share <= GOOD ? 'Lease-up: the highest band needs ' + pct(mx.share) + ' of the renters who qualify for it, within the 10% starting rule.'
        : 'Lease-up: the ' + mx.band + '% band needs ' + pct(mx.share) + ' of the renters who qualify for it, over the 10% starting rule. Expect a slower lease-up and questions from CHFA\'s market analyst.');
    }
    if (deep > 0 && f && num(f.vac5) && f.vac5 < 1) risk.push('Homes at 30% AMI pay their way only with rental assistance, such as project-based vouchers, or an operating reserve. The calculator does not count assistance yet.');
    return { serves: serves, pencils: pencils, risk: risk.join(' ') };
  }

  var LIMITS = [
    'Renters are counted across the whole county unless a market area is saved for it. Inside a real market area round a site, the shares are higher.',
    'Vacancy is your input, not a forecast for the site. The 5-point stress shows how much room each mix has.',
    'Rental assistance (vouchers) is not counted, so mixes with many homes at 30% AMI look weaker than they would with it.',
    'Every other input (cost, credit price, rate, expenses) is the deal as entered above, the same for all three mixes.',
    'Bedroom sizes follow the renters who qualify in each band, so they lean to smaller homes where most qualifying renters are one- or two-person households. A family deal may want more two- and three-bedroom homes: change them after picking a mix.',
    'The 10% capture line is the calculator\'s starting rule, not a published CHFA standard.'
  ];

  // Work the three mixes out. Resolves { mixes, need, local, total } or { unavailable }.
  function compare() {
    var DC = global.__DealCalc, MT = global.DcMarketTest;
    if (!DC || !DC.localNeed || !DC.computeWithMix) return Promise.resolve({ unavailable: 'The calculator is still loading.' });
    var totalEl = document.getElementById('dc-units');
    var all = Math.max(0, parseInt(totalEl && totalEl.value, 10) || 0);
    if (!all) return Promise.resolve({ unavailable: 'Enter the number of homes first.' });
    // Homes at other bands (20%, 70%, 80% AMI) stay as entered; the mixes share out the rest.
    var kept = DC.keptHomes ? DC.keptHomes() : 0;
    var total = all - kept;
    if (total <= 0) return Promise.resolve({ unavailable: 'Every home is in a band outside 30 to 60% AMI, so there is nothing to share out.' });
    var fips = DC.countyFips && DC.countyFips();
    if (!fips) return Promise.resolve({ unavailable: 'Pick a county first.' });
    var need = DC.localNeed();
    if (!need || need.unavailable) return Promise.resolve({ unavailable: (need && need.unavailable) || 'No local need record.' });
    var getLocal = MT && typeof MT.localMix === 'function' ? MT.localMix(String(fips), BANDS) : Promise.resolve(null);
    return Promise.resolve(getLocal).then(function (local) {
      if (local && local.unavailable) local = null;
      var mixes = plans(total, need, local).map(function (p) {
        p.all = all; p.kept = kept;
        p.mix = sized(p.units, local, DC);
        p.capture = capture(p.mix, local);
        // Balanced promises each deeper band stays within 10% of the renters who qualify for the sizes it is built
        // in. Sizing can leave a size out (and its renters with it), so check again after sizing and move any excess
        // home to 60% AMI (Codex, HA #3073: one 30% home against six one-bedroom renters in a small county).
        if (p.key === 'balanced') {
          for (var guard = 0; guard < 500; guard++) {
            var over = p.capture.rows.filter(function (r) { return r.band < 60 && r.share != null && r.share > GOOD && p.units[r.band] > 0; })[0];
            if (!over) break;
            p.units[over.band] -= 1; p.units[60] += 1;
            p.mix = sized(p.units, local, DC);
            p.capture = capture(p.mix, local);
          }
        }
        var r = DC.computeWithMix(p.mix);
        if (!r) { p.reason = 'the homes come from a Market Analysis schedule, not the tiers'; p.explain = explain(p); return p; }
        var o = DC.getOutputRecords(r, 'rental');
        var v = function (k) { return o[k] && !o[k].unavailableReason ? o[k].value : null; };
        var stress = r.stress || {};
        p.rows = (r.pricedRows || []).filter(function (x) { return x && x.units > 0; }).map(function (x) {
          return { tier: x.tier, bedrooms: x.bedrooms, units: x.units, rent: num(x.contractRent) ? x.contractRent : x.rent };
        });
        p.figures = { rents: v('annualRents'), noi: v('stabilizedNoi'), mortgage: v('firstMortgage'), equity: v('creditEquity'),
          gap: v('fundingGap'), dscr: v('dscr'), breakEven: v('breakEvenOccupancy'),
          vac5: stress.vac5 && num(stress.vac5.dscr) ? stress.vac5.dscr : null,
          dscrTarget: stress.base && num(stress.base.dscr) ? stress.base.dscr : null };
        p.explain = explain(p);
        return p;
      });
      return { mixes: mixes, need: need, local: local, total: total, kept: kept, all: all,
        area: local && local.area ? local.area : null, vacancy: (document.getElementById('dc-vacancy') || {}).value || null, limits: LIMITS.slice() };
    });
  }

  // ── On the page ──────────────────────────────────────────────────────────────
  var last = null;
  // What the comparison was worked out from: every deal input except the 30-60% AMI homes the mixes set (Codex,
  // HA #3073). If any of it changes, the comparison is cleared rather than shown against a different deal.
  function signature() {
    return Array.prototype.map.call(document.querySelectorAll('input,select,textarea'), function (e) {
      if (!e.id || /^d[cq]-(units-(30|40|50|60)|split-(30|40|50|60)|chk-(30|40|50|60)|br-(30|40|50|60))\b/.test(e.id) || e.closest('#dc-mix-options')) return '';
      return e.id + '=' + (e.type === 'checkbox' || e.type === 'radio' ? e.checked : e.value);
    }).join('|');
  }
  function figureRows(c) {
    var m = c.mixes;
    function row(label, fn) { return '<tr><th scope="row">' + esc(label) + '</th>' + m.map(function (x) { return '<td>' + esc(fn(x)) + '</td>'; }).join('') + '</tr>'; }
    var f = function (x, k, fmt) { return x.figures ? fmt(x.figures[k]) : 'not available'; };
    return [
      row('Homes at 30 / 50 / 60% AMI', function (x) { return BANDS.map(function (b) { return x.units[b] || 0; }).join(' / '); }),
      row('Highest capture, by band', function (x) { var mx = x.capture.max; return mx && Number.isFinite(mx.share) ? pct(mx.share) + ' (' + mx.band + '%)' : 'not counted'; }),
      row('Year-1 net operating income', function (x) { return f(x, 'noi', money); }),
      row('Mortgage it supports', function (x) { return f(x, 'mortgage', money); }),
      row('Funding gap', function (x) { return f(x, 'gap', money); }),
      row('Debt coverage if vacancy rises 5 points', function (x) { return f(x, 'vac5', times); })
    ].join('');
  }
  function render(box, c) {
    var out = box.querySelector('[data-mix-out]');
    if (c.unavailable) { out.innerHTML = '<p role="status">' + esc(c.unavailable) + '</p>'; return; }
    var html = '<div style="overflow-x:auto;"><table data-no-sort class="dc-mix-table" aria-label="Three income mixes side by side" style="width:100%;border-collapse:collapse;font-size:.8125rem;">' +
      '<thead><tr><th scope="col"></th>' + c.mixes.map(function (x) { return '<th scope="col">' + esc(x.name) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      figureRows(c) + '<tr><th scope="row"></th>' + c.mixes.map(function (x) {
        return '<td><button type="button" data-mix-use="' + esc(x.key) + '"' + (x.figures ? '' : ' disabled') + ' class="dc-mix-btn">Use this mix</button></td>';
      }).join('') + '</tr></tbody></table></div>';
    html += c.mixes.map(function (x) {
      return '<details style="margin-top:.4rem;"><summary><span><strong>' + esc(x.name) + ':</strong> why it matters</span></summary>' +
        '<p style="margin:.3rem 0;">' + esc(x.rule) + '</p><p style="margin:.3rem 0;">' + esc(x.explain.serves) + '</p>' +
        '<p style="margin:.3rem 0;">' + esc(x.explain.pencils) + '</p>' + (x.explain.risk ? '<p style="margin:.3rem 0;">' + esc(x.explain.risk) + '</p>' : '') + '</details>';
    }).join('');
    html += '<details style="margin-top:.4rem;"><summary><span>How far to trust these numbers</span></summary><ul style="margin:.3rem 0;padding-left:1.1rem;">' +
      c.limits.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul></details>';
    html += '<p style="margin:.5rem 0 0;"><button type="button" data-mix-pdf class="dc-mix-btn">Download comparison (PDF)</button></p>';
    out.innerHTML = html;
  }
  function useMix(key) {
    var DC = global.__DealCalc, x = last && last.mixes.filter(function (m) { return m.key === key; })[0];
    if (!x || !DC || !DC.applyMix) return;
    var origin = DC.mixSource ? DC.mixSource({ source: 'COHO mix options: "' + x.name + '" (' + last.need.source + '; renters who qualify, the CHFA market-study way)',
      sourceUrl: last.need.sourceUrl, vintage: last.need.vintage, geography: last.need.label, why: x.rule }) : null;
    DC.applyMix(x.mix, origin);
    var st = document.querySelector('#dc-mix-options [data-mix-status]');
    if (st) st.textContent = '"' + x.name + '" is now the deal above. Every figure on the page uses it.';
  }
  function pdf() {
    if (!last || last.unavailable || !global.jspdf || !global.DealReportPdf || !global.DealReportPdf.buildMixComparison) return;
    // The link opens the deal as it stood when the mixes were worked out, so it reproduces every figure in the PDF.
    var doc = global.DealReportPdf.buildMixComparison(global.jspdf.jsPDF, { comparison: last, link: last.link || null, place: last.need.label });
    global.DealReportPdf.finish(doc, 'COHO Analytics income mix comparison');
    doc.save('income-mix-comparison.pdf');
  }
  function mount() {
    var anchor = document.getElementById('dc-ami-prefill-meta');
    if (!anchor || document.getElementById('dc-mix-options')) return;
    var box = document.createElement('div');
    box.id = 'dc-mix-options';
    box.style.cssText = 'margin:.4rem 0 .6rem;padding:.5rem .6rem;border:1px solid var(--border);border-radius:6px;background:var(--bg2);font-size:.8125rem;line-height:1.45;';
    box.innerHTML = '<div data-mix-body><p style="margin:0 0 .35rem;"><strong>Compare income mixes.</strong> The same deal with its homes set three ways (most need, balanced, workforce): capture, income, mortgage, gap and the vacancy stress for each. Nothing changes until you pick one.</p>' +
      '<button type="button" data-mix-run class="dc-mix-btn">Compare three mixes</button> <span data-mix-status role="status"></span><div data-mix-out></div></div>';
    anchor.parentNode.insertBefore(box, anchor.nextSibling);
    if (!document.getElementById('dc-mix-style')) {
      // The site's table and summary styles are for full-width tables and accordions; this panel is small.
      var st = document.createElement('style');
      st.id = 'dc-mix-style';
      st.textContent = '#dc-mix-options .dc-mix-btn{min-height:36px;padding:.3rem .65rem;font-size:.8125rem;font-weight:600;border:1px solid var(--accent);background:transparent;color:var(--accent);border-radius:6px;cursor:pointer;}' +
        '#dc-mix-options .dc-mix-table th,#dc-mix-options .dc-mix-table td{text-align:left;text-transform:none;letter-spacing:normal;font-size:.8125rem;font-weight:400;padding:.3rem .4rem;vertical-align:top;}' +
        '#dc-mix-options .dc-mix-table thead th,#dc-mix-options .dc-mix-table th[scope=row]{font-weight:600;}' +
        '#dc-mix-options details>summary{padding:.45rem .6rem;font-size:.8125rem;font-weight:400;}';
      document.head.appendChild(st);
    }
    box.addEventListener('click', function (e) {
      var t = e.target;
      if (t.closest('[data-mix-run]')) {
        var out = box.querySelector('[data-mix-out]');
        out.innerHTML = '<p role="status">Working out three mixes…</p>';
        var sig = signature(), link = null;
        try { link = global.__DealCalcShare && global.__DealCalcShare.buildSnapshot ? global.__DealCalcShare.buildSnapshot().url : null; } catch (_) { link = null; }
        compare().then(function (c) { c.sig = sig; c.link = link; last = c; render(box, c); }, function (err) { out.innerHTML = '<p role="status">The comparison could not be made: ' + esc(err && err.message || err) + '</p>'; });
      } else if (t.closest('[data-mix-use]')) useMix(t.closest('[data-mix-use]').getAttribute('data-mix-use'));
      else if (t.closest('[data-mix-pdf]')) pdf();
    });
    document.addEventListener('deal-calc:updated', function () {
      if (!last || last.unavailable || last.sig === signature()) return;
      last = null;
      var out = box.querySelector('[data-mix-out]'), st = box.querySelector('[data-mix-status]');
      if (st) st.textContent = '';
      if (out) out.innerHTML = '<p role="status" data-mix-stale style="margin:.4rem 0 0;">The deal changed after these mixes were worked out. Compare again to see them for the deal as it is now.</p>';
    });
  }
  function boot() {
    mount();
    if (!document.getElementById('dc-mix-options') && global.MutationObserver) {
      var mo = new MutationObserver(function () { mount(); if (document.getElementById('dc-mix-options')) mo.disconnect(); });
      mo.observe(document.documentElement, { childList: true, subtree: true });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  global.DcMixOptions = { compare: compare, plans: plans, capture: capture, explain: explain, LIMITS: LIMITS, CAP: CAP,
    last: function () { return last; } };
})(window);
