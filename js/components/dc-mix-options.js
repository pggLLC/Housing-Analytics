/*
 * Compare income mixes (members; paul, 29 Nov 2026: "capture rates, vacancy all need to show how the deal pencils,
 * there should be a comparative pdf if all are offered"; members only, his pick the same day).
 *
 * The same deal, worked out by the calculator's own engine for three ways to set its homes at 30, 50 and 60% AMI
 * (paul, 29 Nov 2026: "three scenarios, one pro forma, one the need and one making the deal pencil while meeting the need"):
 *   - Most need: in proportion to the local shortfall at each band (what "Pre-fill from local need" sets);
 *   - Need that pencils: the most homes at 30% and 50% AMI, in the same proportions, for which rent still covers the
 *     loan payment if vacancy rises 5 points, each deeper band within 10% of the renters who qualify (sweetSpot below);
 *   - Best pro forma: every home at 60%.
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
  var GOOD = 0.10;                     // the calculator's capture starting rule (dc-market-test.js GOOD)

  function num(v) { return typeof v === 'number' && isFinite(v); }
  function money(v) { return num(v) ? (v < 0 ? '-$' : '$') + Math.round(Math.abs(v)).toLocaleString('en-US') : 'not available'; }
  function pct(v) { return num(v) ? (Math.round(v * 1000) / 10).toFixed(1).replace(/\.0$/, '') + '%' : 'not available'; }
  function times(v) { return num(v) ? v.toFixed(2) + 'x' : 'not available'; }
  function esc(t) { return String(t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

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
      // Every size the band's homes come in, including a studio or 4BR fallback (Codex, HA #3073).
      var m = mix[b] || {}, all = Object.keys(m).filter(function (k) { return m[k] > 0; });
      var homes = all.reduce(function (t, k) { return t + m[k]; }, 0);
      if (!homes) return;
      var counts = local && local.byBand && local.byBand[b];
      // Renters are counted for 1 to 3 bedrooms only, so a band with other sizes has no capture we can certify.
      var uncounted = all.some(function (k) { return SIZES.indexOf(k) < 0; });
      if (!counts || uncounted) { rows.push({ band: b, homes: homes, renters: null, share: null, sizes: [] }); return; }
      var offered = SIZES.filter(function (k) { return m[k] > 0; });
      // The band's renters for the sizes its homes come in, counted by the engine for just those sizes; the
      // three-size split is only a fallback.
      var renters = typeof local.poolFor === 'function' ? local.poolFor(b, offered)
        : offered.reduce(function (t, k) { return t + (counts[k] || 0); }, 0);
      if (renters == null) { rows.push({ band: b, homes: homes, renters: null, share: null, sizes: [] }); return; }
      var share = renters > 0 ? homes / renters : Infinity;
      // By size, from the same engine count for the sizes offered, so the size rows agree with the band row.
      var bySize = typeof local.bySizeFor === 'function' ? local.bySizeFor(b, offered) : null;
      var per = bySize || counts;
      rows.push({ band: b, homes: homes, renters: renters, share: share, sizes: offered.map(function (k) {
        var n = per[k] == null ? null : Math.max(0, per[k]);
        return { size: k, homes: m[k], renters: n, share: n == null ? null : n > 0 ? m[k] / n : Infinity };
      }) });
      if (max == null || share > max.share) max = { band: b, share: share };
    });
    return { rows: rows, max: max };
  }

  // Most need and best pro forma, as homes per band (the need that pencils is found by sweetSpot).
  function plans(total, need) {
    var g = need.gaps, T = need.total;
    // Largest remainder, so the rounded bands always add up to the homes in the deal (Codex, HA #3073).
    var w30 = (g['30'] || 0) / T, w50 = (g['50'] || 0) / T;
    var raw = { 30: total * w30, 50: total * w50, 60: Math.max(0, total * (1 - w30 - w50)) };
    var most = { 30: Math.floor(raw[30]), 50: Math.floor(raw[50]), 60: Math.floor(raw[60]) };
    var left = total - most[30] - most[50] - most[60];
    BANDS.slice().sort(function (a, b) { return (raw[b] - most[b]) - (raw[a] - most[a]) || a - b; })
      .forEach(function (b) { if (left > 0) { most[b]++; left--; } });
    return [
      { key: 'need', name: 'Most need', units: most,
        rule: 'Homes in proportion to the local shortfall at each band (' + need.label + '), as "Pre-fill from local need" sets them.' },
      { key: 'workforce', name: 'Best pro forma', units: { 30: 0, 50: 0, 60: total }, rule: 'Every home at 60% AMI: the most rent and the largest mortgage the deal can carry.' }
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
      risk.push('If vacancy rises ' + PP + ' points, debt coverage is ' + times(f.vac5) +
        (f.vac5 >= (f.dscrTarget || 1.2) ? ', still at the ' + times(f.dscrTarget || 1.2) + ' the loan was sized to.'
          : f.vac5 >= 1 ? ': the loan is still paid, with little to spare.' : ': rent no longer covers the loan payment.'));
    }
    var mx = m.capture && m.capture.max;
    // No renters who qualify is a measured lack of demand, not a missing count (Codex, HA #3073).
    if (mx && mx.share === Infinity) {
      risk.push('Lease-up: no renters in the area qualify for the ' + mx.band + '% AMI homes in the sizes offered, so the count gives no support for filling them.');
    } else if (mx && num(mx.share) && Number.isFinite(mx.share)) {
      risk.push(mx.share <= GOOD ? 'Lease-up: the highest band needs ' + pct(mx.share) + ' of the renters who qualify for it, within the 10% starting rule.'
        : 'Lease-up: the ' + mx.band + '% band needs ' + pct(mx.share) + ' of the renters who qualify for it, over the 10% starting rule. Expect a slower lease-up and questions from CHFA\'s market analyst.');
    }
    if (deep > 0 && f && num(f.vac5) && f.vac5 < 1) risk.push('Homes at 30% AMI pay their way only with rental assistance, such as project-based vouchers, or an operating reserve. The calculator does not count assistance yet.');
    return { serves: serves, pencils: pencils, risk: risk.join(' ') };
  }

  function limits() { return [
    'Renters are counted across the whole county unless a market area is saved for it. Inside a real market area round a site, the shares are higher.',
    'Vacancy is your input, not a forecast for the site. The ' + PP + '-point stress shows how much room each mix has.',
    'Rental assistance (vouchers) is not counted, so mixes with many homes at 30% AMI look weaker than they would with it.',
    'Every other input (cost, credit price, rate, expenses) is the deal as entered above, the same for every mix.',
    'Bedroom sizes follow the renters who qualify in each band, so they lean to smaller homes where most qualifying renters are one- or two-person households. A family deal may want more two- and three-bedroom homes: change them after picking a mix.',
    'The 10% capture line is the calculator\'s starting rule, not a published CHFA standard.'
  ]; }

  // The sweet spot (paul, 29 Nov 2026: "if you serve the need what's the sweet spot for operational projections"):
  // the most homes at 30% and 50% AMI, in the local shortfall's proportions, for which rent still covers the loan
  // payment if vacancy rises 5 points, with each deeper band within 10% of the renters who qualify. Worked down from
  // the most-need mix one home at a time with the calculator's own engine.
  var STRESS_FLOOR = 1;
  // The vacancy stress, in points, as set under the calculator's constants (dc-const-vac-stress; the engine's
  // stress.vac5 uses it). Read when the mixes are worked out, so every sentence names the stress actually used.
  var PP = 5;
  function readPp() {
    var e = document.getElementById('dc-const-vac-stress'), v = e && e.value !== '' ? Number(e.value) : 5;
    return num(v) ? v : null;
  }
  // The gap a deal can expect one state gap award to fill (paul, 29 Nov 2026, "do it all" on a gap limit for
  // "pencils"). Default: the DOH conditional gap award in the 2027 Round One pilot of CHFA's adopted 2027-28 QAP,
  // per home and per application (data/policy/co-developer-funding-guide.json, coordinated-gap-pilot). Editable.
  var GAP_AWARD = { perHome: 45000, perApplication: 2500000,
    source: 'DOH conditional gap award, 2027 Round One pilot in CHFA\'s adopted 2027-28 QAP',
    url: 'https://www.chfainfo.com/getContentAsset/fc0028b4-7a54-457d-9a68-050da03ffb89/141d77fc-2e06-49eb-b14c-2ff58f5ce730/2027-2028-QAP.pdf?language=en-US' };
  function gapLimitFor(all) {
    var e = document.getElementById('dc-mix-gap-per-home');
    var per = e && e.value !== '' ? Number(e.value) : GAP_AWARD.perHome;
    if (!num(per) || per < 0) return null;
    var edited = per !== GAP_AWARD.perHome;
    return { perHome: per, total: edited ? per * all : Math.min(per * all, GAP_AWARD.perApplication), edited: edited };
  }
  // Returns the mix with limit 'capture' or 'coverage' (what stops one more deep home), null if no mix keeps
  // coverage, or { unknown: 'capture' | 'coverage' } when a test could not be worked out (AGENTS.md: unknown is not
  // a pass or a fail).
  function sweetSpot(total, most, local, DC, gapLimit) {
    var deepMax = (most[30] || 0) + (most[50] || 0), r30 = deepMax ? (most[30] || 0) / deepMax : 1, known = false, limit = null;
    if (deepMax > 0 && !(local && local.byBand)) return { unknown: 'capture' };
    for (var k = deepMax; k >= 0; k--) {
      var units = { 30: Math.round(k * r30) };
      units[50] = k - units[30]; units[60] = total - k;
      var deepRows = capture(sized(units, local, DC), local).rows.filter(function (r) { return r.band < 60; });
      if (deepRows.some(function (r) { return r.share == null; })) return { unknown: 'capture' };
      if (deepRows.some(function (r) { return r.share > GOOD; })) { limit = 'capture'; continue; }
      var r = DC.computeWithMix(sized(units, local, DC));
      if (!r) return null;
      var v = r.stress && r.stress.vac5 && r.stress.vac5.dscr;
      if (!num(v)) { limit = limit || 'unknown'; continue; }
      known = true;
      if (v < STRESS_FLOOR) { limit = 'coverage'; continue; }
      if (gapLimit && DC.getOutputRecords) {
        var g = DC.getOutputRecords(r, 'rental').fundingGap;
        var gv = g && !g.unavailableReason ? g.value : null;
        if (!num(gv)) { limit = 'unknown'; continue; }
        if (gv > gapLimit.total) { limit = 'gap'; continue; }
      }
      return { key: 'sweet', name: 'Need that pencils', units: units, deepMax: deepMax, limit: k === deepMax ? null : limit,
          rule: 'The most homes at 30% and 50% AMI (in the local shortfall\'s proportions) for which rent still covers the loan payment if vacancy rises ' + PP + ' points, each deeper band stays within 10% of the renters who qualify' +
            (gapLimit ? ', and the funding gap is no more than ' + money(gapLimit.total) + ' (' + money(gapLimit.perHome) + ' a home' + (gapLimit.edited ? '' : ', up to ' + money(GAP_AWARD.perApplication) + ' per application: the ' + GAP_AWARD.source) + ')' : '') + '; the rest at 60% AMI.',
          gapLimit: gapLimit };
    }
    return known ? { none: limit, gapLimit: gapLimit } : { unknown: 'coverage' };
  }
  // The tradeoff between serving the need and operating income, in plain words, from the mixes' own figures.
  function tradeoff(mixes, found, unknown, none) {
    var need = mixes[0], wf = mixes[mixes.length - 1], spot = found ? mixes[1] : null;
    var deep = (need.units[30] || 0) + (need.units[50] || 0);
    var out = 'Serving the need and earning operating income pull against each other.';
    if (deep > 0 && need.figures && wf.figures && num(need.figures.rents) && num(wf.figures.rents)) {
      out += ' Each home moved from 60% AMI down to 30% or 50% serves a household the area is shortest of, but brings in about ' +
        money((wf.figures.rents - need.figures.rents) / deep) + ' less rent a year';
      out += num(need.figures.mortgage) && num(wf.figures.mortgage) ? ', supports about ' + money((wf.figures.mortgage - need.figures.mortgage) / deep) + ' less mortgage' : '';
      out += num(need.figures.gap) && num(wf.figures.gap) ? ' and adds about ' + money((need.figures.gap - wf.figures.gap) / deep) + ' to the funding gap.' : '.';
    }
    if (spot) {
      var sd = (spot.units[30] || 0) + (spot.units[50] || 0);
      out += sd >= deep ? ' Here even the most-need mix keeps rent covering the loan if vacancy rises ' + PP + ' points, so the need that pencils is the most-need mix itself.'
        : ' The need that pencils here is ' + sd + ' homes at 30% or 50% AMI (' + (spot.units[30] || 0) + ' and ' + (spot.units[50] || 0) + '): the most for which rent still covers the loan payment if vacancy rises ' + PP + ' points, each deeper band stays within 10% of the renters who qualify' + (spot.gapLimit ? ' and the gap stays within ' + money(spot.gapLimit.total) : '') + '. ' +
          (spot.limit === 'capture' ? 'What stops it going deeper here is the market, not the money: one more deep home would need more than 10% of the renters who qualify for it.'
            : spot.limit === 'coverage' ? 'Deeper than that, rent no longer covers the loan if vacancy rises ' + PP + ' points, so the deal leans on rental assistance or an operating reserve.'
            : spot.limit === 'gap' ? 'Deeper than that, the funding gap passes ' + money(spot.gapLimit.total) + ', what ' + (spot.gapLimit.edited ? 'you set as the gap money available' : 'one state gap award covers (' + GAP_AWARD.source + ')') + ', so the deal needs more soft money than that.'
              : 'Deeper than that, the calculator could not work out debt coverage, so whether more deep homes pay their way is not known.');
    } else if (unknown === 'capture') out += ' Where the need stops paying its way is not shown: the renters who qualify could not be counted, so the 10% capture test cannot be checked.';
    else if (unknown) out += ' Where the need stops paying its way could not be worked out: the calculator could not work out debt coverage for these mixes; check the inputs it flags above.';
    else if (none && none.none === 'unknown') out += ' Where the need stops paying its way could not be worked out: the calculator could not work out the funding gap or debt coverage for the deeper mixes; check the inputs it flags above.';
    else if (none && none.none === 'gap') out += ' No mix keeps the funding gap within ' + money(none.gapLimit.total) + ' while rent still covers the loan if vacancy rises ' + PP + ' points; the deal needs more gap money, or lower cost, before any mix pencils.';
    else out += ' No mix keeps rent covering the loan payment if vacancy rises ' + PP + ' points; the cost, rate or expenses need to change before any mix pays its way.';
    out += ' The calculator uses the same vacancy for every mix; in practice homes at 30% AMI often fill fastest and stay full, which it does not credit.';
    return out;
  }

  // Work the mixes out. Resolves { mixes, need, local, total } or { unavailable }.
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
    var gl = gapLimitFor(all);
    if (!gl) return Promise.resolve({ unavailable: 'The gap money per home must be a number, 0 or more. Fix it, then compare again.' });
    PP = readPp();
    if (!num(PP) || PP <= 0) return Promise.resolve({ unavailable: 'The vacancy stress under the calculator\'s constants is ' + (num(PP) ? 'set to 0' : 'blank') + ', so whether a mix holds up if vacancy rises cannot be tested. Set it above 0 first.' });
    var need = DC.localNeed();
    if (!need || need.unavailable) return Promise.resolve({ unavailable: (need && need.unavailable) || 'No local need record.' });
    var getLocal = MT && typeof MT.localMix === 'function' ? MT.localMix(String(fips), BANDS) : Promise.resolve(null);
    return Promise.resolve(getLocal).then(function (local) {
      if (local && local.unavailable) local = null;
      function work(p) {
        p.all = all; p.kept = kept;
        p.mix = sized(p.units, local, DC);
        p.capture = capture(p.mix, local);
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
      }
      var mixes = plans(total, need).map(work);
      var spot = sweetSpot(total, mixes[0].units, local, DC, gl);
      var unknown = spot && spot.unknown ? spot.unknown : null, none = spot && spot.none !== undefined ? spot : null;
      var found = !!(spot && !unknown && !none);
      if (found) mixes.splice(1, 0, work(spot));
      return { mixes: mixes, need: need, local: local, total: total, kept: kept, all: all, tradeoff: tradeoff(mixes, found, unknown, none),
        area: local && local.area ? local.area : null, vacancy: (document.getElementById('dc-vacancy') || {}).value || null, limits: limits(), stressPp: PP };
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
      row('Highest capture, by band', function (x) { var mx = x.capture.max; return mx && mx.share === Infinity ? 'No renters qualify (' + mx.band + '%)' : mx && Number.isFinite(mx.share) ? pct(mx.share) + ' (' + mx.band + '%)' : 'not counted'; }),
      row('Year-1 net operating income', function (x) { return f(x, 'noi', money); }),
      row('Mortgage it supports', function (x) { return f(x, 'mortgage', money); }),
      row('Funding gap', function (x) { return f(x, 'gap', money); }),
      row('Debt coverage if vacancy rises ' + PP + ' points', function (x) { return f(x, 'vac5', times); })
    ].join('');
  }
  function render(box, c) {
    var out = box.querySelector('[data-mix-out]');
    if (c.unavailable) { out.innerHTML = '<p role="status">' + esc(c.unavailable) + '</p>'; return; }
    var html = (c.tradeoff ? '<p data-mix-tradeoff style="margin:.5rem 0 .4rem;">' + esc(c.tradeoff) + '</p>' : '') + '<div style="overflow-x:auto;"><table data-no-sort class="dc-mix-table" aria-label="Income mixes side by side" style="width:100%;border-collapse:collapse;font-size:.8125rem;">' +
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
    // jsPDF loads on the first PDF press (js/components/lazy-libs.js).
    // It needs jsPDF only, so a page-picture library that fails to load does not stop it (Codex P2, #3219).
    if (global.CohoLazy && !global.jspdf) {
      var after = function () {
        if (global.jspdf) return pdf();
        var st = document.querySelector('#dc-mix-options [data-mix-status]');
        if (st) st.textContent = 'The PDF could not be made: its library did not load. Check your connection and try again.';
      };
      global.CohoLazy.load('pdf').then(after, after);
      return;
    }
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
    box.innerHTML = '<div data-mix-body><p style="margin:0 0 .35rem;"><strong>Compare income mixes.</strong> The same deal with its homes set three ways (most need, the most need that still pencils, and the best pro forma): capture, income, mortgage, gap and the vacancy stress for each, and where serving the need stops paying its way. Nothing changes until you pick one.</p>' +
      '<p style="margin:0 0 .4rem;"><label for="dc-mix-gap-per-home">Gap money you can expect, per home</label> <input id="dc-mix-gap-per-home" type="number" data-money min="0" step="1000" value="' + GAP_AWARD.perHome + '" style="width:8rem;"> ' +
      '<small style="display:block;color:var(--muted);">Used to test "pencils". Default: the <a href="' + GAP_AWARD.url + '" target="_blank" rel="noopener">' + esc(GAP_AWARD.source) + '</a>, ' + money(GAP_AWARD.perHome) + ' a home up to ' + money(GAP_AWARD.perApplication) + ' per application. Change it to the gap money you expect.</small></p>' +
      '<button type="button" data-mix-run class="dc-mix-btn">Compare mixes</button> <span data-mix-status role="status"></span><div data-mix-out></div></div>';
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
        out.innerHTML = '<p role="status">Working out the mixes…</p>';
        var sig = signature(), link = null;
        try { link = global.__DealCalcShare && global.__DealCalcShare.buildSnapshot ? global.__DealCalcShare.buildSnapshot().url : null; } catch (_) { link = null; }
        compare().then(function (c) { c.sig = sig; c.link = link; last = c; render(box, c); }, function (err) { out.innerHTML = '<p role="status">The comparison could not be made: ' + esc(err && err.message || err) + '</p>'; });
      } else if (t.closest('[data-mix-use]')) useMix(t.closest('[data-mix-use]').getAttribute('data-mix-use'));
      else if (t.closest('[data-mix-pdf]')) pdf();
    });
    box.addEventListener('change', function (e) {
      if (!e.target || e.target.id !== 'dc-mix-gap-per-home' || !last) return;
      last = null;
      var out = box.querySelector('[data-mix-out]');
      if (out) out.innerHTML = '<p role="status" data-mix-stale style="margin:.4rem 0 0;">The gap money changed. Compare again to see the mixes with it.</p>';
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

  global.DcMixOptions = { compare: compare, plans: plans, sized: sized, sweetSpot: sweetSpot, tradeoff: tradeoff, capture: capture, explain: explain, limits: limits, STRESS_FLOOR: STRESS_FLOOR, GAP_AWARD: GAP_AWARD,
    last: function () { return last; } };
})(window);
