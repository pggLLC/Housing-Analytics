// Quick estimate on the Deal calculator's front page: county, total development cost, the credit rate and homes
// by income limit, with no project to set up. It answers the live page's "could this deal pencil?" panel with the
// public site's own Deal Engine at the pin, fed the way deal-calculator.html feeds it before anyone itemizes:
// its example cost budget scaled to the total (each line keeps its share), its example operating budget, its
// rate rule (10-year Treasury plus the stated spread) and its defaults. This file adds no deal arithmetic.
// qa/deal-quick.test.js runs the live page and this panel on the same inputs and checks the figures agree.
(function (global) {
  'use strict';

  var Shell = global.LabShell;
  var esc = Shell.esc;
  var VENDOR = global.LAB_VENDOR;
  var LIVE_TOOL = 'https://cohoanalytics.com/deal-calculator.html';

  var TIERS = [20, 30, 40, 50, 60, 70, 80];
  // The live panel's starting point: 60 homes, 15 each at 30, 40, 50 and 60% of area median income.
  // No one publishes a Colorado state credit price; this starting point is COHO's own estimate from Colorado tax credit
  // applications (the model sits behind the member gate). The reader replaces it with a syndicator's quote.
  var STATE_PRICE = 0.72;
  // Boost, state credit and soft funding start off, as on the live page; 'auto' turns the boost on for a county HUD lists as a DDA.
  // year is CHFA's credit year, sent to the engine as the live page's dc-qap-year. It starts at the live page's own
  // default, 2027, and is always passed: the engine's blank-year fallback differs by rule (2026 for the fall bond window).
  var YEARS = [['2027', '2027 (2027-2028 plan)'], ['2028', '2028 (2027-2028 plan)'], ['2026', '2026 (2025-2026 plan)']];
  var START = { county: '', place: '', tdc: 20000000, credit: '9', year: '2027', tiers: { 20: 0, 30: 15, 40: 15, 50: 15, 60: 15, 70: 0, 80: 0 },
    boost: 'auto', zip: '', chfaPct: 30, fedPrice: null, state: { on: false, path: 'round_two', annual: 0, price: STATE_PRICE }, soft: {},
    // Prop 123 gap loan (paul 30 Nov 2026): 'pilot' = CHFA's 2027-28 pilot with a credit award (QAP 3.B.9), the default;
    // 'open' = OEDIT's open-round LIHTC Gap Finance, repaid 'amortizing' or 'interest_only' as CHFA underwriting sets.
    p123: { mode: 'pilot', pay: 'amortizing' },
    // The basic pro forma's inputs (paul 11-05). mix 'market' sizes the homes to the county's qualified renters; land and
    // opexMonth null keep the example budget's figures; util 'owner' means no utility allowance; terms are the lender and
    // investor fold, each blank until typed, so the live page's defaults stand.
    mix: 'market', land: null, opexMonth: null, util: 'owner', ua: {}, terms: {} };
  // The starting total cost follows the homes and the credit year (paul, 27 Dec 2026: "more accurate ... almost bullet
  // proof"), in place of a flat $20,000,000 whatever the size. It is the median all-in cost a home of the Colorado tax
  // credit applications of the last two years whose cost is published, carried from the middle of those years to the
  // credit year at the pace of multifamily construction input prices (BLS PPI WPUIP231120 in data/fred-data.json: the
  // last 12 months against the same 12 months three years before). Sources, each record read by hand: the deal
  // summaries (data/deals/<slug>.json key numbers) and CHFA's published application narratives
  // (chfainfo.com Application Narratives Archive), where the narrative states an all-in total or per-unit cost;
  // hard-cost-only, partial and middle-income credit figures are left out, and a project that applied twice keeps its
  // latest. Tested on 52 applications from 2023 to 2026, each predicted from earlier years only (Statistics 27 Dec
  // 2026): a typical miss of 14% with a 3% lean low, best of ten rules in all seven subsets tried; the flat figure
  // missed by 30%, 27% too low. Add each year's records when published and drop the oldest year.
  var COST_FROM = 2025.5; // the middle of the two years below
  var COST_DEALS = [
    // [deal summary slug or CHFA narrative name, year, cost a home, source]
    ['4965-washington-street-denver', 2025, 776470, 'deal'], ['arapahoe-psh-aurora', 2025, 516667, 'deal'], ['atwood-commons-longmont', 2025, 442027, 'deal'],
    ['barth-hotel-denver', 2026, 440000, 'deal'], ['blossom-commons-westminster', 2025, 520000, 'deal'], ['commons-at-mosaic-denver', 2026, 775862, 'deal'],
    ['crawford-commons-clifton', 2026, 408739, 'deal'], ['dawson-square-denver', 2025, 628571, 'deal'], ['eagle-villas-eagle', 2025, 575000, 'deal'],
    ['kite-route-crossing-superior', 2025, 527000, 'deal'], ['marq-trinidad', 2025, 462724, 'deal'], ['rita-bass-apartments-denver', 2025, 456477, 'deal'],
    ['silver-key-apartments-colorado-springs', 2026, 445052, 'deal'], ['squire-village-northglenn', 2025, 458000, 'deal'], ['tapestry-denver', 2025, 523227, 'deal'],
    ['university-building-lofts-denver', 2025, 608503, 'deal'], ['ute-mountain-homes-i-towaoc', 2026, 695110, 'deal'], ['village-on-eastbrook-fort-collins', 2025, 478500, 'deal'],
    ['willoughby-corner-phase-2-lafayette', 2026, 654458, 'deal'], ['windtrail-park-fort-collins', 2025, 371475, 'deal'],
    ['Federal Apartments', 2025, 501759, '2025 R1'], ['A Line Flats', 2025, 488267, '2025 R2'], ['Miner Street Apartments', 2025, 394790, '2025 R2'],
    ['Evans Terrace', 2026, 509417, '2026 R1'], ['1218-1268 Dallas', 2026, 350000, '2026 R2'], ['Bristlecone Apartments', 2026, 479225, '2026 R2'],
    ['Canopē', 2026, 488000, '2026 R2'], ['Apartments at Salt Flats', 2026, 492732, '2026 R2'], ['Park Village on 7th', 2026, 404707, '2026 R2'],
    ['The Reserves at Green Valley Ranch Phase II', 2026, 420833, '2026 R2'], ['Vantage Pointe Residences', 2026, 298855, '2026 R2'], ['The Welby', 2026, 558120, '2026 R2']];
  // Western Slope and rural applications in the list, shown beside the statewide figure (paul, 27 Dec 2026, "30.9 million
  // seems rather high"). Over 2021-26 such places ran about 6% below the same year's statewide middle (13 applications,
  // a 90% range of 8% lower to 3% higher), too few to prove a difference, so the starting value is not adjusted.
  var COST_RURAL = [['Park Village on 7th', 'Cortez'], ['crawford-commons-clifton', 'Clifton'], ['Apartments at Salt Flats', 'Grand Junction']];
  var COST_TRIBAL = ['ute-mountain-homes-i-towaoc', 'Towaoc'];
  var COST_INDEX = 'WPUIP231120';
  function quantile(a, p) {
    var v = a.slice().sort(function (x, y) { return x - y; }), i = (v.length - 1) * p, lo = Math.floor(i);
    return v[lo] + (v[Math.min(lo + 1, v.length - 1)] - v[lo]) * (i - lo);
  }
  // Multifamily construction input prices: growth a year, the latest 12 months against the 12 months three years
  // before, or null without 48 months of the series.
  function costGrowth(fred) {
    var s = fred && fred.series && fred.series[COST_INDEX];
    var o = ((s && s.observations) || []).filter(function (x) { return x && x.value !== '.' && x.value !== '' && Number(x.value) > 0; });
    if (o.length < 48) return null;
    var avg = function (a) { return a.reduce(function (t, x) { return t + Number(x.value); }, 0) / a.length; };
    var now = o.slice(-12), then = o.slice(-48, -36);
    return { rate: Math.pow(avg(now) / avg(then), 1 / 3) - 1, from: String(then[0].date).slice(0, 7), to: String(now[11].date).slice(0, 7) };
  }
  // The starting cost for this many homes and this credit year.
  // Small deals: on the 70 applications of 2021-26, those of 40 homes or fewer ran 17.5% above the others of the same
  // year, but that cutoff was found by looking. A smooth size curve chosen beforehand (cost a home ~ homes^b, b fit on
  // earlier years only) did not hold: b -0.08 (t -1.75), and out of sample it missed more (15.3% vs 14.4%) and helped
  // deals under 50 homes by 0.2 points (Statistics 27 Dec 2026). So the starting value has no size step;
  // the fold names size as a reason a deal lands higher.
  function startCost(units, year, fred) {
    var per = COST_DEALS.map(function (d) { return d[2]; }), g = costGrowth(fred);
    var yrs = Math.max(0, Number(year || START.year) - COST_FROM), k = g ? Math.pow(1 + g.rate, yrs) : 1;
    var perHome = quantile(per, 0.5) * k, low = quantile(per, 0.25) * k, high = quantile(per, 0.75) * k;
    var tot = function (v) { return units > 0 ? Math.round(units * v / 100000) * 100000 : null; };
    return { perHome: perHome, total: tot(perHome), low: low, high: high, totalLow: tot(low), totalHigh: tot(high),
      base: quantile(per, 0.5), baseLow: quantile(per, 0.25), baseHigh: quantile(per, 0.75), n: per.length, growth: g, years: yrs };
  }
  // While the reader has not typed a cost, the box follows the homes and the year.
  function syncCost(units) {
    if (q.tdcAuto && units > 0 && data) q.tdc = startCost(units, q.year, data.fred).total;
  }
  var SIZES = ['1br', '2br', '3br'];
  var SIZE_LABEL = { '1br': '1-bedroom', '2br': '2-bedroom', '3br': '3-bedroom' };

  // Gap sources a Colorado tax credit deal draws on, with each program's published limit from soft-funding-status.json.
  // Prop 123 (OEDIT) money is must-pay debt at 2.5% over 40 years (CHFA 2027-28 QAP 3.B.9; the program page's own 2.5%),
  // so it lowers the first mortgage the deal can carry. The others follow their program record (see tranches()).
  var SOFT = [
    { k: 'p123', id: 'PROP123-LIHTC-GAP', program: 'prop123', label: 'Prop 123 LIHTC Gap Finance (OEDIT)' },
    { k: 'doh', id: 'DOH-HDG', program: 'other', label: 'DOH Housing Development Grant' },
    { k: 'cmf', id: 'CHFA-CMF', program: 'chfa_cmf', label: 'CHFA Capital Magnet Fund' },
    { k: 'hof', id: 'CHFA-HOF', program: 'other', label: 'CHFA Housing Opportunity Fund' },
    { k: 'local', id: null, program: 'local_pha', label: 'City, county or housing authority' }
  ];
  // CHFA's pilot gap award (QAP 3.B.9) for the credit year and round: a fixed amount a home up to a per-application maximum.
  // Round One is the 9% round, Round Two 4% with state credit. null outside the pilot years or for other programs.
  var PILOT_AGENCY = { p123: 'oedit' };
  function pilotCap(def, ctx) {
    var r = ctx && ctx.rules && ctx.rules.rules && ctx.rules.rules.state_gap_pilot, agency = PILOT_AGENCY[def.k];
    // Round One is the 9% round; Round Two is 4% WITH state credit (state_gap_pilot.treated_as). A 4% deal without the
    // Round Two state credit has no pilot round (Codex on HA #3102), so ctx.round is null and the open round applies.
    var y = r && agency && r.by_year && r.by_year[String(ctx.year)], round = ctx && ctx.round;
    if (!round) return null;
    var t = y && y[agency] && y[agency][round];
    if (!t || !(ctx.units > 0)) return null;
    return { max: Math.min(t.per_unit * ctx.units, t.max), perUnit: t.per_unit, appMax: t.max, year: String(ctx.year),
      round: round === 'round_one' ? 'Round One' : 'Round Two', terms: r.oedit_terms };
  }
  // Open-round LIHTC Gap Finance (AHFF guidelines, 18 Oct 2026): 2.5% fixed, up to 30 years, amortizing or interest-only
  // with the balance due at refinance, sale or maturity; least of 1.05 combined coverage, 10% of cost or $6M; $400K minimum.
  var OPEN_ROUND = { rate: 2.5, years: 30, url: 'https://coloradoaffordablehousingfinancingfund.com/concessionary-debt/lihtc-gap-finance/' };
  // CHFA's pilot gives one state gap award (2027-28 QAP 3.B.9): DOH when the AMI midpoint is at or under 48% (Round One)
  // or 52% (Round Two), otherwise OEDIT's Prop 123 loan, which is "eligible for applications that do not meet DOH gap
  // funding eligibility". Null outside the pilot (no year or round on file). DOH's side holds whichever Prop 123 round
  // is picked; OEDIT's open round is its own program, so it is never hidden here.
  function pilotAward(ctx) {
    var r = ctx && ctx.rules && ctx.rules.rules && ctx.rules.rules.state_gap_pilot;
    if (!r || !ctx.round || !(ctx.units > 0) || ctx.midpoint == null) return null;
    var y = r.by_year && r.by_year[String(ctx.year)], line = r.doh_terms && r.doh_terms.ami_midpoint_max && r.doh_terms.ami_midpoint_max[ctx.round];
    if (!y || !y.doh || !y.doh[ctx.round] || !(line > 0)) return null;
    var mid = Math.round(ctx.midpoint * 10) / 10, j = ctx.j123 || null;
    // QAP 3.B.9: DOH's money goes to a deal at or under the AMI midpoint line "or that [is] a Supportive Housing application".
    // OEDIT's loan goes to the rest "in a Proposition 123 eligible jurisdiction"; outside one, "DOH will provide a loan with
    // 2.5 percent interest and a 40-year amortization schedule in either first or subordinate must-pay position".
    var agency = ctx.midpoint <= line || ctx.psh ? 'doh' : j && j.fit === 'no' ? 'doh_loan' : 'oedit';
    return { agency: agency, line: line, midpoint: mid, psh: !!ctx.psh && ctx.midpoint > line, doh: y.doh[ctx.round], terms: r.doh_terms, j123: j,
      year: String(ctx.year), round: ctx.round === 'round_one' ? 'Round One' : 'Round Two' };
  }
  // Is the project's town or county a Prop 123 eligible jurisdiction for the credit year? From DOLA's 2027-2029 commitment
  // status sheet as data/policy/prop123_jurisdictions.json keeps it (next_cycle.filings). The town when one is picked,
  // otherwise the county's unincorporated area. fit 'yes' (DOLA approved), 'check' (contingent or pending, or a 2028 credit
  // with no filing yet: a place can file by 1 November 2027), 'no' (no 2027-2029 filing, for a 2027 credit). null without data.
  var P123_STATUS = {
    'Approved': 'DOLA approved its 2027-2029 commitment',
    'Contingent Approval': 'DOLA approves its 2027-2029 commitment only once it is fully compliant with 2024-2026, and missing that goal loses Prop 123 eligibility for 2027',
    'Pending': 'DOLA is still reviewing its 2027-2029 commitment'
  };
  var p123Idx = null;
  function p123Place(q, src) {
    var L = global.LocalIncentivesData, d = src && src.p123j, nc = d && d.next_cycle;
    if (!L || !d || !nc || !src.geo || !q.county) return null;
    if (!p123Idx || p123Idx.d !== d) {
      var geo = L.geographies(src.geo), by = {};
      (nc.filings || []).forEach(function (f) { var id = L.resolveFilingName(f.name, geo); if (id) by[L.canonicalGeoid(id)] = f; });
      p123Idx = { d: d, geo: geo, by: by };
    }
    var g = p123Idx.geo.get(q.place), town = !!(g && g.kind === 'place'), id = town ? q.place : q.county, at = p123Idx.geo.get(id);
    var name = at ? String(at.name).replace(/ \((city|town|CDP)\)$/i, '') : (town ? 'this town' : 'this county');
    if (!town) name = 'unincorporated ' + name;
    var f = p123Idx.by[L.canonicalGeoid(id)] || null, yr = Number(q.year || START.year);
    var fit = f ? (f.status === 'Approved' ? 'yes' : 'check') : yr >= 2028 ? 'check' : 'no';
    var why = f ? name + ': ' + (P123_STATUS[f.status] || 'DOLA status ' + f.status) + ' (filed ' + f.submitted + ')'
      : name + ' is not on DOLA’s 2027-2029 commitment sheet' + (yr >= 2028 ? '; it can still file by 1 November 2027 for 2028' : ', so it is not a Prop 123 eligible jurisdiction in 2027');
    return { fit: fit, town: town, name: name, status: f ? f.status : null, why: why, county: !town,
      asOf: d.updated || null, url: (d.sources && d.sources.cycle1_filings && d.sources.cycle1_filings.page) || d.source_url || null };
  }
  function softCap(def, softDoc, tdc, ctx) {
    var pa = pilotAward(ctx);
    if (pa && def.k === 'doh' && pa.agency === 'doh_loan') return { max: null, min: null, rate: 2.5, url: 'https://www.chfainfo.com/rental-housing/housing-credit',
      rule: 'CHFA’s ' + pa.year + ' ' + pa.round + ' pilot (QAP 3.B.9): the AMI midpoint is ' + pa.midpoint + '%, above DOH’s ' + pa.line + '% line, and ' + pa.j123.why + '. So OEDIT’s Prop 123 loan is not available, and DOH provides a loan instead: 2.5%, 40-year amortizing, must-pay. The QAP does not set its amount, so enter the award.',
      amountCap: null, costPct: null, byCost: false, pilot: true, mustPay: true, years: 40, backfill: true };
    if (pa && def.k === 'doh') {
      if (pa.agency !== 'doh') return { max: 0, ineligible: true, min: null, rate: null, url: 'https://www.chfainfo.com/rental-housing/housing-credit',
        rule: 'Not in CHFA’s pilot for this deal: its AMI midpoint is ' + pa.midpoint + '%, above DOH’s ' + pa.line + '% line for ' + pa.round + ', so the pilot money is OEDIT’s Prop 123 loan (QAP 3.B.9). A Supportive Housing application also qualifies; otherwise move homes to lower limits to qualify.' };
      return { max: Math.min(pa.doh.per_unit * ctx.units, pa.doh.max), min: null, rate: pa.terms.rate_pct_for_profit, url: 'https://www.chfainfo.com/rental-housing/housing-credit',
        rule: 'CHFA’s ' + pa.year + ' ' + pa.round + ' pilot (QAP 3.B.9): ' + money(pa.doh.per_unit) + ' a home, up to ' + money(pa.doh.max) + ', offered with a credit award, because the AMI midpoint is ' + pa.midpoint + '%' + (pa.psh ? ', above DOH’s ' + pa.line + '% line, but a Supportive Housing application qualifies' : ', at or under DOH’s ' + pa.line + '% line') + '. A ' + pa.terms.rate_pct_for_profit + '% cash-flow loan for a for-profit owner, over the senior loan’s term plus six months; a grant for a nonprofit or housing authority.',
        amountCap: pa.doh.max, costPct: null, byCost: false, pilot: true, cashFlow: true };
    }
    if (pa && def.k === 'p123' && pa.agency === 'doh_loan' && ctx.p123 !== 'open') return { max: 0, ineligible: true, min: null, rate: null, url: pa.j123.url || 'https://www.chfainfo.com/rental-housing/housing-credit',
      rule: 'Not in CHFA’s pilot for this deal: OEDIT’s loan goes only to a Prop 123 eligible jurisdiction (QAP 3.B.9), and ' + pa.j123.why + '. DOH provides a 2.5%, 40-year must-pay loan instead (enter it under DOH).' };
    if (pa && def.k === 'p123' && pa.agency === 'doh' && ctx.p123 !== 'open') return { max: 0, ineligible: true, min: null, rate: null, url: 'https://www.chfainfo.com/rental-housing/housing-credit',
      rule: 'Not in CHFA’s pilot for this deal: its AMI midpoint is ' + pa.midpoint + '%, at or under DOH’s ' + pa.line + '% line for ' + pa.round + ', so the pilot money is DOH’s, and OEDIT’s Prop 123 loan goes only to deals DOH does not cover (QAP 3.B.9). Pick OEDIT’s open round to enter Prop 123 money from it instead.' };
    var pc = ctx && ctx.p123 === 'open' ? null : pilotCap(def, ctx);
    if (pc) return { max: pc.max, min: null, rate: pc.terms.rate_pct, url: 'https://www.chfainfo.com/rental-housing/housing-credit',
      rule: 'CHFA’s ' + pc.year + ' ' + pc.round + ' pilot (QAP 3.B.9): ' + money(pc.perUnit) + ' a home, up to ' + money(pc.appMax) + ', offered with a credit award. Must-pay at ' + pc.terms.rate_pct + '% over ' + pc.terms.amortization_years + ' years.',
      amountCap: pc.appMax, costPct: null, byCost: false, pilot: true, years: pc.terms.amortization_years };
    // No pilot for this credit year and round (QAP 3.B.9 sets 2027 and 2028 only): Prop 123 money then comes from the
    // open round, on its terms, never the pilot's 40 years (Codex on HA #3102).
    if (def.k === 'p123' && ctx) {
      var o = softCapProgram(def, softDoc, tdc);
      o.rate = OPEN_ROUND.rate; o.url = OPEN_ROUND.url; o.open = true; o.years = OPEN_ROUND.years;
      o.rule = (ctx.p123 === 'open' ? '' : ctx.credit === '4' && !ctx.round ? 'CHFA’s pilot covers a 4% deal only in Round Two with state credit, so this uses the open round. ' :
        'CHFA’s pilot does not cover a ' + ctx.year + ' credit, so this uses the open round. ') +
        'OEDIT open round (guidelines 18 Oct 2026): 2.5% fixed, up to 30 years, amortizing or interest-only as CHFA underwriting sets, balance due at refinance, sale or maturity; least of 1.05 coverage with the senior loan, 10% of cost or $6,000,000; $400,000 minimum.';
      return o;
    }
    return softCapProgram(def, softDoc, tdc);
  }
  function softCapProgram(def, softDoc, tdc) {
    var p = def.id && softDoc && softDoc.programs && softDoc.programs[def.id], r = p && p.max_rule || {};
    var caps = [r.max_amount || p && p.maxPerProject, r.max_project_cost_pct ? tdc * r.max_project_cost_pct / 100 : null].filter(function (v) { return v > 0; });
    return { max: caps.length ? Math.floor(Math.min.apply(null, caps)) : null, min: r.min_amount || null, rate: p && p.rate_pct != null ? p.rate_pct : null,
      rule: r.text || null, url: p && p.source_url || null,
      // Which cap sets the maximum (Codex content QA C04): the program's dollar cap, or its share of this project's cost.
      amountCap: r.max_amount || p && p.maxPerProject || null, costPct: r.max_project_cost_pct || null,
      byCost: !!(r.max_project_cost_pct && caps.length > 1 && tdc * r.max_project_cost_pct / 100 < (r.max_amount || p && p.maxPerProject)) };
  }
  // The county's place on HUD's lists for the credit year: a nonmetro county DDA, its Small Area DDA ZIP codes (metro),
  // and its QCT count. HUD's lists for a year apply to credit allocated in that year (91 FR 63573, section VII.A), so the
  // estimate reads the list for its credit year: data/dda-colorado-<year>.json and data/qct-colorado-<year>.json, kept by
  // the public site's HUD cache (scripts/hud/keep-year-copies.js). A credit year with no list of its own (later than
  // HUD has published) reads the latest list and says to confirm the site on HUD's list for that year. When the list
  // it reads predates 2027 (no year files, or only the 2026 copy loaded), a 2027 or later credit year takes the 2027
  // county DDAs from CHFA's 2027 Common Application (Archuleta and Chaffee in, San Miguel out), as before.
  function yearList(src, kind, cy) {
    var years = Object.keys(src).map(function (k) { var m = new RegExp('^' + kind + '(\\d{4})$').exec(k); return m && src[k] ? Number(m[1]) : null; })
      .filter(function (y) { return y; }).sort(function (a, b) { return a - b; });
    if (!years.length) return null;
    // No copy for this year or earlier (say the 2026 copy failed and only 2027 loaded): read none, so the file in
    // effect is used rather than a later year's list (Codex on HA #3549).
    var pick = years.filter(function (y) { return !cy || y <= cy; }).pop();
    return pick ? src[kind + pick] : null;
  }
  function designations(src, fips, creditYear) {
    var cy = Number(creditYear) || 0;
    var dda = yearList(src, 'dda', cy), qct = yearList(src, 'qct', cy);
    dda = dda || src.dda; qct = qct || src.qct;
    var feats = (dda && dda.features || []).map(function (f) { return f.properties || {}; });
    var listYear = dda && dda.designationYear || null;
    var county = feats.filter(function (p) { return p.DDA_KIND === 'county' && p.GEOID === fips; })[0] || null;
    var zips = feats.filter(function (p) { return p.DDA_KIND === 'zip' && p.ZCTA5; }).map(function (p) { return String(p.ZCTA5); });
    var qcts = (qct && qct.features || []).filter(function (f) { return f.properties && fips && ('08' + f.properties.COUNTY) === fips; }).length;
    var qctYear = qct && qct.designationYear || listYear;
    var app = src.apptables && src.apptables.counties, zipYear = listYear, fromApp = false;
    // Whenever the list read predates 2027 (no year files, or the 2027 copy failed to load and 2026 did), a 2027 or
    // later credit year takes the county DDAs from CHFA's 2027 table (Codex on HA #3549).
    if (cy >= 2027 && app && (!listYear || listYear < 2027)) {
      var c = app[fips];
      county = c && c.chfa_dda ? { NAME: c.name + ' County', GEOID: fips } : null;
      listYear = 2027; fromApp = true;
    }
    return { year: listYear, zipYear: zipYear, qctYear: qctYear, zipStale: !!(cy && zipYear && cy > zipYear), qctStale: !!(cy && qctYear && cy > qctYear),
      county: county, zips: zips, qcts: qcts,
      countySource: fromApp ? 'CHFA 2027 Common Application county table' : 'HUD ' + (listYear || '') + ' DDA file' };
  }
  // The designation and evidence sent to the engine, or none with the reason.
  function boostFor(q, src) {
    var d = designations(src, q.county, q.year || START.year), year = d.year || '';
    var pick = q.boost === 'auto' ? (d.county ? 'dda' : 'none') : q.boost;
    if (pick === 'dda') return d.county ? { designation: 'dda', evidence: 'HUD ' + year + ' DDA list: ' + d.county.NAME + ' (nonmetro county; ' + d.countySource + ')' }
      : { designation: 'none', note: 'This county is not on HUD’s ' + year + ' DDA list.' };
    if (pick === 'sadda') {
      var z = String(q.zip || '').trim();
      var zy = d.zipYear || year;
      return d.zips.indexOf(z) !== -1 ? { designation: 'sadda', evidence: 'HUD ' + zy + ' Small Area DDA list: ZIP ' + z + (d.zipStale ? '; confirm on HUD’s ' + (q.year || START.year) + ' list' : '') }
        : { designation: 'none', note: z ? 'ZIP ' + z + ' is not on HUD’s ' + zy + ' Small Area DDA list' + (d.zipStale ? '; check HUD’s ' + (q.year || START.year) + ' list.' : '.') : 'Enter the site’s ZIP code.' };
    }
    if (pick === 'qct') return { designation: 'qct', evidence: 'Site in a HUD ' + (d.qctStale ? (q.year || START.year) : d.qctYear || year) + ' Qualified Census Tract (checked on HUD’s map)' };
    if (pick === 'chfa') return { designation: 'chfa', evidence: 'CHFA basis boost letter (assumed for screening)', pct: q.chfaPct };
    return { designation: 'none' };
  }
  // A CHFA limit for one credit year, read the way the engine reads it (deal-cost-basis.js capStatus): a rule with
  // by_year has that year's amounts or none; a rule without by_year applies in every year. null means no limit that year.
  function yearRule(rules, key, year) {
    var r = rules && rules.rules && rules.rules[key];
    if (!r) return null;
    if (!r.by_year) return r;
    var e = Object.prototype.hasOwnProperty.call(r.by_year, String(year)) ? r.by_year[String(year)] : null;
    return e ? Object.assign({}, r, e) : null;
  }
  var STATE_KEY = { with_9pct: 'credit_cap_state_with_9pct', round_two: 'credit_cap_state_round_two_accelerated', bond_fall: 'credit_cap_state_with_4pct' };
  function statePath(q) { return q.credit === '9' ? 'with_9pct' : q.state.path; }
  // CHFA's annual state credit limit for the path in the chosen credit year, from the underwriting rules (QAP 3.L).
  function stateCap(q, rules, units) {
    var c = yearRule(rules, STATE_KEY[statePath(q)], q.year || START.year);
    if (!c) return null;
    if (q.credit === '9') return c.fixed_annual || null;
    return c.annual_cap_per_unit ? Math.min(c.annual_cap, c.annual_cap_per_unit * units) : c.annual_cap;
  }
  // The paired standard credit's Round Two limit for the chosen CHFA year (QAP 3.L), or null.
  function standardCap(rules, year) {
    var c = yearRule(rules, 'credit_cap_state_round_two_standard', year || START.year);
    return c && c.annual_cap ? c.annual_cap : null;
  }
  // Why a path has no limit in the chosen year (the rule's own ends_reason), or null when it has one.
  function stateGone(q, rules) {
    var key = STATE_KEY[statePath(q)], r = rules && rules.rules && rules.rules[key];
    if (!r || yearRule(rules, key, q.year || START.year)) return null;
    return 'CHFA has no limit for this application in ' + (q.year || START.year) + '.' + (r.ends_reason ? ' ' + r.ends_reason : '');
  }
  // The Round Two accelerated limit for the chosen CHFA year, for the option label.
  function roundTwoCap(rules, year) {
    var c = yearRule(rules, 'credit_cap_state_round_two_accelerated', year || START.year);
    return c ? c.annual_cap : null;
  }
  var OUTPUTS = [['annualCredits', 'Annual federal credit'], ['equity', 'Credit equity'], ['mortgage', 'First mortgage'], ['gap', 'Funding gap']];

  var FILES = { chfa: 'data/chfa-income-rent-limits-2026.json', hud: 'data/hud-fmr-income-limits.json', equity: 'data/market/novogradac-equity-pricing.json',
    rules: 'data/policy/lihtc-underwriting-rules.json', fred: 'data/fred-data.json', assumptions: 'data/policy/lihtc-assumptions.json',
    dda: 'data/dda-colorado.json', qct: 'data/qct-colorado.json',
    // HUD's lists by designation year (scripts/hud/keep-year-copies.js), read for the credit year. Optional: a pin
    // without them reads the file in effect.
    dda2026: 'data/dda-colorado-2026.json', dda2027: 'data/dda-colorado-2027.json', qct2026: 'data/qct-colorado-2026.json', qct2027: 'data/qct-colorado-2027.json',
    apptables: 'data/policy/chfa-common-app-tables.json', soft: 'data/policy/soft-funding-status.json',
    demand: 'data/market/chfa_renter_demand_co.json',
    // Whether the town or county is a Prop 123 eligible jurisdiction (QAP 3.B.9 pilot): DOLA's commitment lists as the live
    // site keeps them, matched to a place by the site's own name rule (LocalIncentivesData.resolveFilingName).
    p123j: 'data/policy/prop123_jurisdictions.json', geo: 'data/hna/geo-config.json',
    // As the live Market Analysis passes them to the capture engine (QA 11-09): ACS renter counts per tract, B25009 sizes.
    acs: 'data/market/acs_tract_metrics_co.json', sizes: 'data/market/acs_tract_renter_household_size_co.json',
    // Renter homes by bedrooms (ACS B25042), shown beside the suggested mix as a check, never used to set it. Optional.
    beds: 'data/market/acs_renter_bedrooms_co.json' };
  var engineOpts = null;
  function liveOpts(src) {
    if (engineOpts && engineOpts.from === src) return engineOpts.o;
    var idx = {}; ((src.acs && src.acs.tracts) || []).forEach(function (m) { idx[m.geoid] = m; });
    engineOpts = { from: src, o: { acsIdx: Object.keys(idx).length ? idx : null, sizeIdx: src.sizes && src.sizes.tracts ? src.sizes.tracts : null } };
    return engineOpts.o;
  }
  var data = null, failed = null, asked = false;
  function load() {
    if (asked) return;
    asked = true;
    var keys = Object.keys(FILES);
    var OPTIONAL = /^((dda|qct)\d{4}|beds)$/;
    Promise.all(keys.map(function (k) { return fetch(VENDOR + FILES[k]).then(function (r) { if (!r.ok) { if (OPTIONAL.test(k)) return null; throw new Error(FILES[k] + ' ' + r.status); } return r.json(); }); }))
      .then(function (r) { data = {}; keys.forEach(function (k, i) { data[k] = r[i]; }); Shell.render(); })
      .catch(function (e) { failed = e.message; Shell.render(); });
  }

  // The live page's permanent rate before anyone types one: the latest 10-year Treasury plus the spread in
  // lihtc-assumptions.json, to two decimals. Null when either is missing, and the lab's 6.5% default stands.
  function permRate(fred, assumptions) {
    var s = fred && fred.series && fred.series.DGS10, obs = s && (s.observations || s.data), t10 = null;
    for (var i = Array.isArray(obs) ? obs.length - 1 : -1; i >= 0; i--) {
      var raw = obs[i] && obs[i].value;
      if (raw == null || raw === '' || raw === '.') continue;
      var n = Number(raw);
      if (isFinite(n) && n > 0) { t10 = { value: n, date: obs[i].date || null }; break; }
    }
    var a = assumptions && assumptions.permRateSpreadOverTreasury, spread = a && isFinite(a.spreadPct) && a.spreadPct >= 0 ? a.spreadPct : null;
    return t10 && spread != null ? { rate: (t10.value + spread).toFixed(2), t10: t10, spread: spread } : null;
  }

  // Why the land cost entered cannot be used, or null. Blank uses the example budget's land share; 0 (donated land) and
  // any amount below the total are used as entered. Land equal to or above the total leaves nothing for the building,
  // which is all that earns credit (26 U.S.C. 42(d)(1)), so it is refused with this reason and no figures are shown,
  // never swapped for the example's land (functionality audit F2, 19 Nov 2026: it used to be, silently).
  function landProblem(land, total) {
    if (land == null) return null;
    if (!isFinite(land)) return 'Enter the land cost as a number of dollars, or leave it blank to use the example budget’s 5%.';
    if (land < 0) return 'The land cost cannot be below $0. Enter 0 if the land is donated.';
    if (!(land < total)) return 'The land cost (' + money(land) + ') must be less than the total development cost (' + money(total) + '). The rest of the budget pays for the building, which is what earns tax credits.';
    return null;
  }

  // The example budget's lines with every amount, basis part and use scaled to `total`, rounded, and the
  // rounding left over put on the largest line, as the live panel's scaleCosts does.
  // A land cost given (0 or more, below the total) replaces the example's land line, and the other lines share the rest.
  // A land cost that cannot be used throws with landProblem's reason: it is never replaced by the example's land.
  function scaledLines(B, total, land) {
    var lines = B.exampleLines().map(function (l) { return Object.assign({}, l); });
    var amt = function (l) { return l.amount == null ? 0 : Number(l.amount); };
    var bad = landProblem(land, total);
    if (bad) throw new Error(bad);
    var setLand = land != null;
    var rest = lines.filter(function (l) { return !(setLand && l.id === 'land'); });
    var from = rest.reduce(function (s, l) { return s + (amt(l) > 0 ? amt(l) : 0); }, 0);
    var to = setLand ? total - Math.round(land) : total;
    var k = from > 0 && to > 0 ? to / from : 1;
    rest.forEach(function (l) {
      ['amount', 'eligibleAmount', 'used'].forEach(function (f) { if (l[f] != null) l[f] = Math.round(Number(l[f]) * k); });
    });
    if (setLand) lines.forEach(function (l) { if (l.id === 'land') l.amount = Math.round(land); });
    var left = Math.round(total) - lines.reduce(function (s, l) { return s + (amt(l) > 0 ? amt(l) : 0); }, 0);
    var big = rest.filter(function (l) { return l.amount != null; }).reduce(function (a, b) { return amt(b) > amt(a) ? b : a; });
    if (left && big) big.amount += left;
    // Sent as the live page reads them off its fields: text, and null for a blank.
    return lines.map(function (l) {
      var o = { id: l.id, label: l.label, group: l.group, basis: l.basis, amount: l.amount == null ? null : String(l.amount) };
      if (l.basis === 'partial') o.eligibleAmount = l.eligibleAmount == null ? null : String(l.eligibleAmount);
      if (B.CONTINGENCY_KINDS[l.id]) o.used = l.used == null ? null : String(l.used);
      return o;
    });
  }

  // The example operating budget with every line scaled to `perYear` a home, rounded, the rounding put on the largest
  // line, as a reader would retype the live page's lines to a new total. Null keeps the example as it is.
  function scaledOpex(OB, perYear) {
    var ex = OB.EXAMPLE_BUDGET, ids = OB.LINE_TEMPLATE.map(function (t) { return t.id; });
    var from = ids.reduce(function (s, id) { return s + (ex[id] > 0 ? ex[id] : 0); }, 0);
    var out = {};
    if (perYear == null || !(from > 0)) { ids.forEach(function (id) { out[id] = ex[id]; }); return out; }
    var k = perYear / from;
    ids.forEach(function (id) { out[id] = ex[id] == null ? null : Math.round(ex[id] * k); });
    var left = Math.round(perYear) - ids.reduce(function (s, id) { return s + (out[id] > 0 ? out[id] : 0); }, 0);
    var big = ids.reduce(function (a, b) { return (ex[b] || 0) > (ex[a] || 0) ? b : a; });
    out[big] += left;
    return out;
  }

  // Homes split over sizes by weight, largest remainder first, so the counts add up to n.
  function splitHomes(n, w) {
    var tot = SIZES.reduce(function (s, b) { return s + (w[b] > 0 ? w[b] : 0); }, 0), out = {};
    if (!(n > 0) || !(tot > 0)) return null;
    var rem = SIZES.map(function (b) { var x = n * (w[b] > 0 ? w[b] : 0) / tot; out[b] = Math.floor(x); return [b, x - out[b]]; });
    var left = n - SIZES.reduce(function (s, b) { return s + out[b]; }, 0);
    rem.sort(function (a, b) { return b[1] - a[1] || SIZES.indexOf(a[0]) - SIZES.indexOf(b[0]); });
    for (var i = 0; i < left; i++) out[rem[i][0]]++;
    return out;
  }
  // The bedroom mix the county's market supports at each income limit: renter households who qualify for a tax credit
  // home at that limit, counted the CHFA market-study way by the public site's own engine
  // (PMAMarketScoring.chfaQualifiedRenters, js/market-analysis-scoring.js; whole county, 1 to 3 bedrooms, the guide's
  // default sizes), run once for each size on its own, as a market study counts demand by unit type: each size is
  // weighted by the renters who fit it, qualify at the limit and can pay its rent. A household that fits two sizes counts
  // for both. Only the resulting home counts are shown; the counts behind them belong to the members’ full market study.
  var mixCache = {}, lastWts = null;
  function marketMix(q, src, E) {
    var tiers = TIERS.filter(function (t) { return q.tiers[t] > 0; });
    // A town whose renter figures hold (deal-town.js) counts its own tracts, each by its share inside the town.
    var T = global.LabDealTown, townTracts = T && q.place ? T.mixTracts(q.place, q.county) : null;
    var key = q.county + '|' + (townTracts ? q.place : '') + '|' + tiers.join(',');
    // Only the renter weights are kept (the slow part); the homes are split again on every call, so a change in how many
    // homes sit at a limit always reaches the split. Before deep dive 2 the split itself was kept, keyed only on which
    // limits had homes, so a second edit priced rents on the first split (deal math deep dive 2, finding 2).
    var wts = mixCache[key];
    if (wts === undefined) {
      if (!E || !E.chfaQualifiedRenters || !src.demand || !q.county || !tiers.length) return null;
      var limits = {}; (src.chfa.counties || []).forEach(function (c) { limits[c.fips] = c; });
      var tracts = townTracts || Object.keys(src.demand.tracts || {}).filter(function (g) { return g.slice(0, 5) === q.county; }).map(function (g) { return { geoid: g }; });
      // Each qualifying renter household counted once (paul, 1 Jan 2027): one run per income level with every size offered,
      // so the engine puts a household at the smallest home it fits and splits two-person households between 1- and
      // 2-bedroom homes as local two-person renters live, as the Market check counts them. Until Jan 2027 the page ran
      // the engine once per size, so a household counted toward every size it fit (a median 1.37 times the households).
      // Backtest against HUD's built family tax credit homes (89 places, placed in service through 2020): 2.7 points
      // less error overall, 4.7 on the Front Range, no measurable change elsewhere (deal sizing doc, 1 Jan 2027).
      var runs = tiers.map(function (t) { return E.chfaQualifiedRenters(src.demand, limits, tracts, [t], SIZES, liveOpts(src)); });
      if (runs.some(function (r) { return r.value == null || !r.byBedroom; })) wts = null;
      else {
        var byTier = {}, all = { '1br': 0, '2br': 0, '3br': 0 };
        tiers.forEach(function (t, i) {
          var w = {};
          SIZES.forEach(function (b) { var v = runs[i].byBedroom[b]; w[b] = v > 0 ? v : 0; all[b] += w[b]; });
          byTier[t] = w;
        });
        wts = { byTier: byTier, all: all };
      }
      mixCache[key] = wts;
    }
    lastWts = wts;
    if (!wts) return null;
    // One bedroom split for every income level (CHFA 2027-28 QAP 3.O, "distributed proportionately ... throughout the
    // bedroom/bath mix"): the deal's homes are split by all the levels' renters together, then each size is shared out
    // across the levels in proportion to their homes, so rows and columns both add up.
    return evenGrid(tiers.map(function (t) { return [t, Math.round(q.tiers[t])]; }), wts.all);
  }
  // Whole homes for an income level x size grid whose rows (levels) and columns (sizes) both add up, each cell as
  // close as whole homes allow to level homes x size share. It rounds running totals: down the levels, each size's
  // running total is rounded so the running totals across sizes add up to the levels' running homes (largest
  // remainder), and a cell is the step between one level's rounded total and the next.
  function evenGrid(rows, w) {
    var n = rows.reduce(function (s, r) { return s + (r[1] > 0 ? r[1] : 0); }, 0);
    var col = splitHomes(n, w);
    if (!col || !(n > 0)) return null;
    var out = {}, prev = { '1br': 0, '2br': 0, '3br': 0 }, runHomes = 0;
    rows.forEach(function (r) {
      var t = r[0], h = r[1] > 0 ? r[1] : 0; runHomes += h;
      var exact = {}, cur = {}, left = runHomes;
      // A running total never falls below the level before's, so no cell is negative.
      SIZES.forEach(function (b) { exact[b] = runHomes * col[b] / n; cur[b] = Math.max(prev[b], Math.floor(exact[b] + 1e-9)); left -= cur[b]; });
      var order = SIZES.slice().sort(function (a, c) { return (exact[c] - cur[c]) - (exact[a] - cur[a]) || SIZES.indexOf(a) - SIZES.indexOf(c); });
      order.forEach(function (b) { if (left > 0) { cur[b]++; left--; } });
      order.slice().reverse().forEach(function (b) { if (left < 0 && cur[b] > prev[b]) { cur[b]--; left++; } });
      out[t] = {};
      SIZES.forEach(function (b) { out[t][b] = cur[b] - prev[b]; });
      prev = cur;
    });
    // Then swap homes in pairs (one level gives a size to another and takes another size back), which keeps every row
    // and column total, while that brings the cells closer to their exact shares.
    var gap = function (t, h, b, v) { var x = v - h * col[b] / n; return x * x; };
    for (var guard = 0, moved = true; moved && guard < 200; guard++) {
      moved = false;
      rows.forEach(function (r1) { rows.forEach(function (r2) { if (r1 === r2) return;
        SIZES.forEach(function (b1) { SIZES.forEach(function (b2) { if (b1 === b2) return;
          var A = out[r1[0]], B = out[r2[0]];
          if (!(A[b2] > 0 && B[b1] > 0)) return;
          var before = gap(0, r1[1], b1, A[b1]) + gap(0, r1[1], b2, A[b2]) + gap(0, r2[1], b1, B[b1]) + gap(0, r2[1], b2, B[b2]);
          var after = gap(0, r1[1], b1, A[b1] + 1) + gap(0, r1[1], b2, A[b2] - 1) + gap(0, r2[1], b1, B[b1] - 1) + gap(0, r2[1], b2, B[b2] + 1);
          if (after < before - 1e-9) { A[b1]++; A[b2]--; B[b1]--; B[b2]++; moved = true; }
        }); });
      }); });
    }
    return out;
  }
  // The renter homes in the same area by bedrooms (studios with 1-bedroom, 4+ with 3-bedroom), as shares, or null.
  function rentedNow(q, useTown) {
    var B = data && data.beds, rec = B && (useTown ? B.places && B.places[q.place] : B.counties && B.counties[q.county]);
    var b = rec && rec.bedrooms;
    if (!b) return null;
    var w = { '1br': (b.studio || 0) + (b['1br'] || 0), '2br': b['2br'] || 0, '3br': (b['3br'] || 0) + (b['4br'] || 0) + (b['5plus'] || 0) };
    var tot = w['1br'] + w['2br'] + w['3br'];
    return tot > 0 ? { share: { '1br': w['1br'] / tot, '2br': w['2br'] / tot, '3br': w['3br'] / tot }, name: rec.name || '', homes: tot } : null;
  }
  // Homes of each size across the deal, for the note under the picker.
  function sizeTotals(q, mix) {
    var tot = { '1br': 0, '2br': 0, '3br': 0 };
    TIERS.forEach(function (t) {
      var n = q.tiers[t] > 0 ? Math.round(q.tiers[t]) : 0;
      if (!n) return;
      if (mix && mix[t]) SIZES.forEach(function (b) { tot[b] += mix[t][b]; });
      else tot[SIZES.indexOf(q.mix) > -1 ? q.mix : '2br'] += n;
    });
    return tot;
  }
  // The utility allowance sent to the engine: only when renters pay and an allowance is typed for every size in the deal.
  function allowanceFor(q, sizes) {
    if (q.util !== 'renter') return { applied: false, reason: 'allowance_reference_missing' };
    var used = SIZES.filter(function (b) { return sizes[b] > 0; });
    if (used.some(function (b) { return !(q.ua[b] >= 0 && q.ua[b] !== '' && q.ua[b] != null); })) return { applied: false, reason: 'allowance_entered_incomplete' };
    var per = { efficiency: null, '1BR': null, '2BR': null, '3BR': null, '4BR': null }, fees = { efficiency: 0, '1BR': 0, '2BR': 0, '3BR': 0, '4BR': 0 };
    used.forEach(function (b) { per[{ '1br': '1BR', '2br': '2BR', '3br': '3BR' }[b]] = Number(q.ua[b]); });
    return { applied: true, reason: null, source: 'shared', countyFips: q.county, perBedroom: per, feesPerBedroom: fees,
      basis: { method: 'entered', reference: 'Typed on the quick estimate from the local housing authority schedule', effectiveDate: null } };
  }

  // What deal-calculator.html's readDealInputs() hands DealEngine.computeDeal for a rental deal priced from its
  // own unit grid (no rent schedule, no utility allowance on file), with the quick estimate's five answers.
  function build(q, src, mods) {
    var F = mods.LabFinancials, C = mods.ChfaRentLimits, B = mods.DealCostBasis, OB = mods.DealOperatingBudget;
    q = Object.assign({ mix: '2br', land: null, opexMonth: null, util: 'owner', ua: {}, terms: {} }, q);
    var mix = q.mix === 'market' ? marketMix(q, src, mods.PMAMarketScoring) : null;
    var fips = q.county, credit = q.credit === '4' ? '4' : '9';
    var units = TIERS.reduce(function (s, t) { return s + (q.tiers[t] > 0 ? Math.round(q.tiers[t]) : 0); }, 0);
    var fields = {};
    F.INPUTS.forEach(function (i) { fields[i.id] = i.value; });
    var rate = permRate(src.fred, src.assumptions);
    if (rate) fields['dc-rate'] = rate.rate;
    fields['dc-tdc'] = String(Math.round(q.tdc));
    fields['dc-credit'] = credit;
    // The credit year, always sent, so the engine never falls back to a rule's own default year.
    fields['dc-qap-year'] = YEARS.some(function (y) { return y[0] === String(q.year); }) ? String(q.year) : START.year;
    fields['dc-mode-rental'] = true; fields['dc-mode-ownership'] = false;
    fields['dc-rate-9'] = credit === '9'; fields['dc-rate-4'] = credit === '4';
    fields['dc-units'] = String(units);
    fields['dc-vacancy'] = '7';
    fields['dc-county-select'] = fips;
    fields['dc-rent-limit-regime'] = 'chfa_lihtc';
    fields['dc-minimum-set-aside'] = '40-60';
    fields['dc-unit-mix-source'] = 'auto';
    fields['dc-unrepresented-schedule-rows'] = '[]';
    fields['dc-auto-noi'] = true; fields['dc-noi'] = '0';
    fields['dc-deferred-auto-balance'] = true;
    fields['dc-deferred-repay-cap'] = true;
    fields['dc-achievable-cap'] = false; fields['dc-qct-dda'] = false;
    fields['dc-gross-sf'] = ''; fields['dc-gsf-standard'] = ''; fields['dc-gsf-efficiency'] = '0.8';
    fields['dc-market-rent-mode'] = 'zori'; fields['dc-market-bedroom'] = '2br'; fields['dc-market-rent-source'] = '';
    [20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140].forEach(function (t) {
      var n = TIERS.indexOf(t) !== -1 && q.tiers[t] > 0 ? Math.round(q.tiers[t]) : 0;
      // The live grid starts with 20 to 60% ticked; a tier given homes here is ticked too.
      fields['dc-chk-' + t] = (t >= 20 && t <= 60) || n > 0;
      // One size for every home, or the market mix as a split of each tier's homes by size.
      fields['dc-units-' + t] = String(n); fields['dc-br-' + t] = SIZES.indexOf(q.mix) > -1 ? q.mix : '2br';
      ['studio', '1br', '2br', '3br', '4br'].forEach(function (br) { fields['dc-units-' + t + '-' + br] = String(n && mix && mix[t] && mix[t][br] || 0); });
    });
    [['dc-const-rent-burden', 30], ['dc-const-rent-stress', 10], ['dc-const-vac-stress', 5], ['dc-const-opex-stress', 10],
      ['dc-const-comb-rent', 5], ['dc-const-comb-vac', 3], ['dc-const-comb-opex', 5]].forEach(function (c) { fields[c[0]] = String(c[1]); });
    // The lender and investor terms, each only when typed; otherwise the live page's own default stays.
    var T = q.terms || {};
    [['rate', 'dc-rate'], ['dcr', 'dc-dcr'], ['term', 'dc-term'], ['vacancy', 'dc-vacancy'], ['taxExempt', 'dc-tax-exempt'], ['reserve', 'dc-rep-reserve'], ['propTax', 'dc-prop-tax']]
      .forEach(function (m) { if (T[m[0]] != null && T[m[0]] !== '' && isFinite(Number(T[m[0]]))) fields[m[1]] = String(T[m[0]]); });
    var eq = F.equityDefault(credit, src.equity);
    fields['dc-equity-price'] = String(q.fedPrice > 0 ? q.fedPrice : eq);
    var b = boostFor(q, src);
    fields['dc-boost-designation'] = b.designation; fields['dc-boost-evidence'] = b.evidence || ''; fields['dc-boost-pct'] = b.pct != null ? String(b.pct) : '';
    // A state credit counts only once CHFA awards it, so the quick estimate sends it as awarded: an "if awarded" reading.
    if (q.state && q.state.on && q.state.price !== '' && q.state.price != null) {
      var cap = stateCap(Object.assign({}, q, { credit: credit }), src.rules, units);
      fields['dc-state-path'] = credit === '9' ? 'with_9pct' : q.state.path;
      // With no CHFA limit that year the amount goes as entered, and the engine says why it is unavailable.
      fields['dc-state-annual'] = String(cap == null ? (credit === '9' ? 0 : q.state.annual || 0) : credit === '9' ? cap : Math.min(q.state.annual || 0, cap));
      // No published price for the Colorado credit, so none is assumed: a blank price leaves state equity unknown.
      fields['dc-state-price'] = q.state.price !== '' && q.state.price != null ? String(q.state.price) : '';
      fields['dc-state-awarded'] = true;
      // Round Two pairs a standard state credit with the accelerated one (QAP 3.L: "will pair up to $675,000 in 2027");
      // only typed amounts go, each within its own limit. The engine then holds the total to 30% of qualified basis
      // over six years unless CHFA approves more (QAP 3.P.1).
      var stdCap = credit === '4' && q.state.path === 'round_two' ? standardCap(src.rules, q.year) : null;
      if (stdCap != null && q.state.standard > 0) fields['dc-state-standard-annual'] = String(Math.min(q.state.standard, stdCap));
    }

    var byBr = {}, limits = {};
    [20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140].forEach(function (t) {
      byBr[t] = {};
      [['studio', 'efficiency'], ['1br', '1BR'], ['2br', '2BR'], ['3br', '3BR'], ['4br', '4BR']].forEach(function (b) {
        byBr[t][b[0]] = C.rentCeiling({ regime: 'chfa_lihtc', chfaTable: src.chfa, fips: fips, tier: t, bedrooms: b[1], rentBurden: 0.30, useHera: false }).grossRent;
      });
      limits[t] = byBr[t]['2br'];
    });
    var county = (src.hud && src.hud.counties || []).filter(function (c) { return c.fips === fips; })[0];
    var blank = function (v) { return v == null || v === '' ? null : String(v); };
    return {
      fields: fields,
      resolvedDealMix: { available: false, reason: 'schedule_unavailable:unit_count_invalid', notStarted: true },
      amiLimits: fips ? limits : null, amiLimitsByBr: fips ? byBr : null, countyFips: fips || null, creditRate: F.CREDIT_RATES[credit],
      constants: F.CONSTANTS,
      utilityAllowance: allowanceFor(q, sizeTotals(q, mix)),
      equityPriceDefault: eq, minimumSetAsideElection: '40-60', regime: 'chfa_lihtc',
      // Every home here sits at an income limit, so no market-rate rent is priced.
      perBrMarket: null, manualMarket: { mode: 'zori', note: '', rents: {}, zori: null, source: {} }, hasUnitMixWarning: false,
      tranches: tranches(q, src, fields['dc-term']),
      costLines: scaledLines(B, q.tdc, q.land), costRules: src.rules,
      operatingLines: (function (ob) { return OB.LINE_TEMPLATE.map(function (t) { return { id: t.id, label: t.label, group: t.group, amount: blank(ob[t.id]) }; }); })(scaledOpex(OB, q.opexMonth > 0 ? q.opexMonth * 12 : null)),
      otherIncomeLines: OB.INCOME_TEMPLATE.map(function (t) { return { id: t.id, label: t.label, amount: blank(OB.EXAMPLE_INCOME[t.id]) }; }),
      fmrData: county ? county.fmr : null
    };
  }

  function softCtx(q, src) {
    var round = q.credit === '9' ? 'round_one' : q.credit === '4' && q.state && q.state.on && q.state.path === 'round_two' ? 'round_two' : null;
    var units = TIERS.reduce(function (s, t) { return s + (q.tiers[t] > 0 ? Math.round(q.tiers[t]) : 0); }, 0);
    // QAP 3.B.9: "The AMI midpoint is the sum of the project's units multiplied by the AMI for each unit divided by the total units."
    var midpoint = units > 0 ? TIERS.reduce(function (s, t) { return s + (q.tiers[t] > 0 ? Math.round(q.tiers[t]) * Number(t) : 0); }, 0) / units : null;
    return { rules: src && src.rules, year: q.year || START.year, credit: q.credit, round: round, p123: q.p123 && q.p123.mode === 'open' ? 'open' : 'pilot',
      units: units, midpoint: midpoint, psh: !!q.psh, j123: p123Place(q, src) };
  }
  function tranches(q, src, seniorTerm) {
    var list = SOFT.filter(function (d) { return (q.soft || {})[d.k] > 0; }).map(function (d, i) {
      var c = softCap(d, src.soft, q.tdc, softCtx(q, src)), amt = Math.round(q.soft[d.k]);
      if (c.ineligible) return null;
      if (c.max != null) amt = Math.min(amt, c.max);
      // OEDIT's Prop 123 loan must be repaid from operations (QAP 3.B.9: "must-pay position"), never deferred.
      // Either way it is must-pay: its payments come out of operations and count in the coverage the senior loan is sized to.
      if (d.k === 'p123') {
        // Pilot terms only when a pilot rule was found for the year and round; otherwise the open round's (c.years).
        var open = !c.pilot, io = open && q.p123 && q.p123.pay === 'interest_only', yrs = c.years;
        return { id: i + 1, program: d.program, amount: amt, mode: 'loan', rate: c.rate != null ? c.rate : OPEN_ROUND.rate, term: yrs, maturity: yrs, ioYears: 0,
          loanType: io ? 'interest_only' : 'amortizing', cashflowPayPct: 100, priority: 6 + i };
      }
      // The others take their repayment from the program record (deal math deep dive, 30 Nov 2026, finding 5): a
      // must-pay loan (CHFA Capital Magnet and Housing Opportunity, soft-funding-status.json) amortizes over its
      // published term and its payment counts in coverage, so it lowers the first mortgage. The rest are entered as
      // loans repaid from sale or refinance. A rate typed here wins; otherwise the published one; with neither the
      // rate is unknown, never 0% (finding 10), and the engine says to enter it.
      var rec = d.id && src.soft && src.soft.programs && src.soft.programs[d.id] || null;
      var typed = (q.softRate || {})[d.k], rate = typed != null && typed !== '' && isFinite(Number(typed)) ? Number(typed) : c.rate != null ? c.rate : d.k === 'doh' ? dohRate(src) : '';
      // DOH's pilot loan (QAP 3.B.9): "2 percent interest and a term commensurate with senior debt in the application plus
      // six months and will be a cash flow loan". Half of the cash left each year, as the member pencil models it.
      if (d.k === 'doh' && c.backfill) return { id: i + 1, program: d.program, amount: amt, mode: 'loan', rate: c.rate, term: c.years, maturity: c.years, ioYears: 0,
        loanType: 'amortizing', cashflowPayPct: 100, priority: 6 + i };
      // "DOH will provide grant funds to nonprofit or public housing authority applicants" (QAP 3.B.9). Counted as state
      // money (no federal funds, so the grant does not reduce eligible basis), as the pilot is the state's gap award.
      if (d.k === 'doh' && c.cashFlow && q.owner === 'nonprofit') return { id: i + 1, program: d.program, amount: amt, mode: 'grant', rate: 0, term: 0, maturity: 0, ioYears: 0,
        loanType: 'grant', cashflowPayPct: 0, priority: 6 + i, fundSource: 'nonfederal' };
      if (d.k === 'doh' && c.cashFlow) {
        // The engine takes whole years (loanTerms), so the six months round up to the next whole year (Codex, HA #3117),
        // and at most 50, the longest loan it models: a 50-year senior loan leaves the DOH loan at 50, not 51.
        var st = Number(seniorTerm) > 0 ? Number(seniorTerm) : termDefault(), yrs3 = Math.min(50, Math.ceil(st + 0.5));
        return { id: i + 1, program: d.program, amount: amt, mode: 'loan', rate: rate, term: yrs3, maturity: yrs3, ioYears: 0,
          loanType: 'cash_flow', cashflowPayPct: 50, priority: 6 + i };
      }
      if (rec && rec.repayment === 'must_pay') {
        var yrs2 = rec.term_years > 0 ? rec.term_years : 30;
        return { id: i + 1, program: d.program, amount: amt, mode: 'loan', rate: rate, term: yrs2, maturity: yrs2, ioYears: 0,
          loanType: 'amortizing', cashflowPayPct: 100, priority: 6 + i };
      }
      return { id: i + 1, program: d.program, amount: amt, mode: 'loan', rate: rate, term: 30, maturity: 30, ioYears: 0,
        loanType: 'accrue_defer', cashflowPayPct: 0, priority: 6 + i };
    }).filter(function (t) { return t && t.amount > 0; }).map(function (t, i) { t.id = i + 1; return t; });
    return list.length ? list : [{ id: 1, program: 'other', amount: 0, mode: 'loan', rate: 3, term: 30, maturity: 30, ioYears: 2, loanType: 'amortizing', cashflowPayPct: 100, priority: 5 }];
  }

  // DOH's gap loan rate for a for-profit applicant, from CHFA's pilot rule (2027-28 QAP 3.B.9: "DOH loans for for-profit
  // applicants will have 2 percent interest"). Null when the rule is not on file, so the rate stays unknown.
  function dohRate(src) {
    var r = src && src.rules && src.rules.rules && src.rules.rules.state_gap_pilot;
    return r && r.doh_terms && r.doh_terms.rate_pct_for_profit != null ? r.doh_terms.rate_pct_for_profit : '';
  }
  // The live calculator's own amortization default, for a loan whose term follows the senior loan's.
  function termDefault() {
    var F = global.LabFinancials, f = F && Array.isArray(F.FIELDS) && F.FIELDS.filter(function (x) { return x && x.id === 'dc-term'; })[0];
    return f && Number(f.value) > 0 ? Number(f.value) : 35;
  }
  // Which gap sources ask for a rate: a must-pay loan with no published rate, and the local source.
  function needsRate(d, src) {
    if (d.k === 'p123' || d.k === 'doh') return false;
    var rec = d.id && src.soft && src.soft.programs && src.soft.programs[d.id];
    return !rec || rec.rate_pct == null;
  }

  function mods() {
    return { LabFinancials: global.LabFinancials, ChfaRentLimits: global.ChfaRentLimits, DealCostBasis: global.DealCostBasis, DealOperatingBudget: global.DealOperatingBudget,
      PMAMarketScoring: global.PMAMarketScoring };
  }

  var q = Object.assign(JSON.parse(JSON.stringify(START)), { tdcAuto: true });
  var kind = 'rental';

  // One place for the whole page (paul, 13 Nov: the "Working on" line, the county in this estimate and the link to
  // the full calculator each named a different place). The page is on the place in its address, else on the
  // working place. The county and town boxes follow that place, and a county or town picked here becomes it, so
  // the line, the step links and every link to the full calculator name the same place. Nothing else typed into
  // the estimate changes when the place does.
  var GEO = /^08\d{3}(\d{2})?$/;
  function pagePlace() {
    var h = typeof location !== 'undefined' && location ? String(location.hash || '') : '';
    var g = new URLSearchParams(h.split('?')[1] || '').get('g') || '';
    if (GEO.test(g)) return g;
    var w = global.LabHna && global.LabHna.working ? global.LabHna.working() : null;
    return w && GEO.test(String(w.geoid || '')) ? String(w.geoid) : '';
  }
  // The full deal calculator opens on the estimate typed here, not on its own example (functionality audit F1, 19 Nov
  // 2026: "Next" opened a $20M rental deal whatever was entered, and a for-sale estimate as a 9% rental). The scenario
  // goes in the full calculator's own share-link format, read by its own hydrate (js/deal-calculator-share.js): the
  // fragment "#v=1&...", each box by its id less "dc-", a ticked box as 1 or 0, a radio group under its first member's
  // id (mode-rental, rate-9), soft funding in tr, a utility allowance as JSON. Nothing is recalculated here: the full
  // calculator runs the same engine on the same boxes. qa/deal-quick-handoff.js opens the link on the full calculator
  // and checks its figures match the estimate's.
  var CARRY = ['dc-county-select', 'dc-tdc', 'dc-units', 'dc-qap-year', 'dc-equity-price', 'dc-boost-designation', 'dc-boost-evidence', 'dc-boost-pct',
    'dc-state-path', 'dc-state-annual', 'dc-state-standard-annual', 'dc-state-price', 'dc-state-awarded', 'dc-rate', 'dc-dcr', 'dc-term', 'dc-vacancy', 'dc-tax-exempt', 'dc-rep-reserve', 'dc-prop-tax'];
  function boxValue(v) { return v === true ? '1' : v === false ? '0' : v == null ? '' : String(v); }
  // The rental estimate's boxes as link parameters. inputs is build()'s result for the estimate.
  function rentalParams(inputs, s) {
    var f = inputs.fields, ps = new URLSearchParams();
    ps.set('mode-rental', 'rental');
    ps.set('rate-9', f['dc-rate-4'] ? '0.04' : '0.09');
    CARRY.forEach(function (id) { if (id in f) ps.set(id.slice(3), boxValue(f[id])); });
    Object.keys(f).filter(function (id) { return /^dc-(chk-\d+|units-\d+(-(studio|[1-4]br))?|br-\d+)$/.test(id); }).forEach(function (id) { ps.set(id.slice(3), boxValue(f[id])); });
    (inputs.costLines || []).forEach(function (l) {
      ps.set('cost-' + l.id, boxValue(l.amount));
      if ('eligibleAmount' in l) ps.set('cost-' + l.id + '-eligible', boxValue(l.eligibleAmount));
      if ('used' in l) ps.set('cost-' + l.id + '-used', boxValue(l.used));
    });
    (inputs.operatingLines || []).forEach(function (l) { ps.set('op-' + l.id, boxValue(l.amount)); });
    // Soft funding, only when some was entered: program:amount:mode:rate:term:cash flow %:accrue:priority:type:maturity:IO.
    var tr = (s.soft && SOFT.some(function (d) { return s.soft[d.k] > 0; })) ? inputs.tranches.filter(function (t) { return t.amount > 0; }).map(function (t) {
      return [t.program, t.amount, t.mode, t.rate, t.term, t.cashflowPayPct, t.loanType === 'accrue_defer' ? 'accrued' : 'current', t.priority, t.loanType, t.maturity, t.ioYears].join(':');
    }).join(';') : '';
    if (tr) ps.set('tr', tr);
    var ua = inputs.utilityAllowance;
    if (ua && ua.applied) ps.set('utilityAllowance', JSON.stringify({ applied: true, reason: null, countyFips: ua.countyFips, method: ua.basis.method, reference: ua.basis.reference,
      effectiveDate: ua.basis.effectiveDate, perBedroom: ua.perBedroom, feesPerBedroom: ua.feesPerBedroom }));
    // Not applied is said out loud too, so the full calculator keeps the owner-paid rents instead of using an
    // allowance saved earlier in that browser. The reason is one the full calculator has words for (its
    // ChfaRentLimits.unavailableMessage): owner-paid means no allowance method was chosen, and a renter-paid estimate
    // missing a size's amount is a missing bedroom amount. An unknown code would read "Rent unavailable" there.
    // The reason never changes a figure: the engine reads it only when an allowance is applied.
    // "Owner pays all" goes over as the full calculator's own owner-pays-all method, a $0 allowance for every size
    // (js/chfa-rent-limits.js), so it reads "Utilities in rent" as set, not "not set" (audit CP-J07, 17 Dec 2026).
    // Rents are the same either way: the limit less nothing.
    else if (ua && ua.reason === 'allowance_reference_missing' && f['dc-county-select']) ps.set('utilityAllowance', JSON.stringify({ applied: true, reason: null,
      countyFips: String(f['dc-county-select']), method: 'owner_pays_all', reference: 'Owner pays all utilities (from the quick estimate)', effectiveDate: null,
      perBedroom: { efficiency: 0, '1BR': 0, '2BR': 0, '3BR': 0, '4BR': 0 }, feesPerBedroom: { efficiency: 0, '1BR': 0, '2BR': 0, '3BR': 0, '4BR': 0 } }));
    else if (ua) ps.set('utilityAllowance', JSON.stringify({ applied: false,
      reason: ua.reason === 'allowance_entered_incomplete' ? 'allowance_bedroom_missing' : 'allowance_method_missing' }));
    return ps;
  }
  // The for-sale estimate's boxes: always the for-sale mode, so an ownership estimate never opens as a rental deal.
  // A cost or homes entry that is blank or invalid is left out, and the full calculator keeps its own.
  function saleParams(st) {
    var ps = new URLSearchParams();
    ps.set('mode-rental', 'ownership');
    if (st.county) ps.set('county-select', st.county);
    if (isFinite(st.tdc) && st.tdc > 0) ps.set('tdc', String(Math.round(st.tdc)));
    if (isFinite(st.units) && st.units >= 1 && Math.round(st.units) === st.units) ps.set('units', String(st.units));
    if (st.target) ps.set('sale-target-ami', String(st.target));
    return ps;
  }
  // What the link to the full calculator carries: { hash, kind, blocked }. hash is '' when there is nothing to carry yet
  // (no county, no homes, data still loading); blocked is the reason the rental estimate cannot go on as entered.
  function handoff() {
    var p = pagePlace(), S = global.LabDealQuickSale;
    // from=quick says the link holds only the boxes the estimate sets, so the hub's open-calc fills the rest with
    // Financials' starting values instead of reading them as left blank. The full calculator page ignores it.
    var withPlace = function (ps) { if (p) ps.set('geoid', p); ps.set('from', 'quick'); return 'v=1&' + ps.toString(); };
    if (kind === 'sale' && S && S.state) return { kind: 'sale', hash: withPlace(saleParams(S.state())), blocked: null };
    var units = TIERS.reduce(function (n, t) { return n + (q.tiers[t] > 0 ? Math.round(q.tiers[t]) : 0); }, 0);
    syncCost(units);
    var bad = landProblem(q.land, q.tdc);
    if (bad) return { kind: 'rental', hash: '', blocked: bad };
    if (!data || !q.county || !(units > 0) || !global.LabFinancials) return { kind: 'rental', hash: '', blocked: null };
    var inputs;
    try { inputs = build(q, data, mods()); } catch (e) { return { kind: 'rental', hash: '', blocked: e.message }; }
    return { kind: 'rental', hash: withPlace(rentalParams(inputs, q)), blocked: null };
  }
  // The full calculator, on this page's place and carrying the estimate. base defaults to the live page.
  // The full pro forma, on this site's own calculator (deal-tool.js uses the same address for its Next button).
  function nextLink(cls, words) {
    return handoff().blocked ? '' : '<a class="' + cls + '" href="' + esc(fullTool((global.LAB_LIVE != null ? global.LAB_LIVE : 'https://cohoanalytics.com/') + 'deal-calculator.html')) + '">' + esc(words) + '</a>';
  }
  function fullTool(base) {
    var p = pagePlace(), h = handoff();
    return (base || LIVE_TOOL) + (p ? '?geoid=' + p : '') + (h.hash ? '#' + h.hash : '');
  }
  function setCounty(fips) {
    if (q.county === fips) { q.place = ''; return; }
    q.county = fips; q.place = '';
    if (q.boost !== 'auto' && q.boost !== 'qct' && q.boost !== 'sadda') q.boost = 'auto';
  }
  var followed = null; // the place the boxes were last set from; null until the first look
  // Back from the full calculator brings the estimate back (stakeholder review, 19 Nov 2026: Next then Back reset
  // everything typed to the $20M example). It is kept in this browser tab only (sessionStorage: gone when the tab
  // closes, never in the address, so never in a copied, shared or translated link) and comes back only for the same
  // place. A record that does not read is ignored.
  var KEEP = 'coho-quick-estimate-v1', kept = false;
  function keep() {
    try {
      // Saved under the place the boxes were last set from, not the page's current place: after the reader moves to
      // another place's page (which does not redraw the estimate), the boxes still hold the old place (Codex, #2949).
      if (followed === null) return; // the boxes were never set from a place: nothing to bring back
      var S = global.LabDealQuickSale;
      global.sessionStorage.setItem(KEEP, JSON.stringify({ v: 1, place: followed || '', kind: kind, q: q, sale: S && S.state ? S.state() : null, at: keptAt }));
    } catch (e) { /* storage off or full: Back shows the example, as before */ }
  }
  function unkeep() {
    if (kept) return;
    kept = true;
    try {
      var o = JSON.parse(global.sessionStorage.getItem(KEEP) || 'null'), S = global.LabDealQuickSale;
      if (!o || o.v !== 1 || !o.q || typeof o.q !== 'object' || o.place !== (pagePlace() || '')) return;
      q = Object.assign(JSON.parse(JSON.stringify(START)), o.q);
      if (typeof o.q.tdcAuto !== 'boolean') q.tdcAuto = Number(o.q.tdc) === START.tdc;
      if (q.land === null && o.q.land !== null) q.land = null;
      kind = o.kind === 'sale' ? 'sale' : 'rental';
      if (o.sale && S && S.state) Object.assign(S.state(), o.sale);
      followed = pagePlace(); // the boxes already hold this place: do not reset them to it
      keptAt = Number(o.at) || 0;
    } catch (e) { /* unreadable: start from the example */ }
  }
  // The market check's project comes with the place (audit CP-J05, paul's pick 17 Dec 2026: "carry homes and income
  // level across, with a visible 'from your market check' line and an undo"). site/market.js keeps the homes and the
  // income level the reader set under Capture rate, for that place, in this tab only (sessionStorage, never in the
  // address). It replaces only the starting mix: a mix the reader typed, or an estimate brought back from the full
  // calculator after the market check was run, is never overwritten. Use the starting mix puts the example back and
  // marks that market check as set aside, so it does not come back on the next visit.
  // keptAt is when the reader last changed the estimate (a box, or the undo), not when the page saved it: the save on
  // pagehide also runs while the reader is on the market check, and an untouched estimate must not outdate a market
  // check run after it (Codex, HA #3433).
  var MARKET_KEY = 'coho-market-scenario-v1', keptAt = 0, fromMk = null;
  function marketScenario(g) {
    try {
      var o = JSON.parse(global.sessionStorage.getItem(MARKET_KEY) || 'null');
      if (!o || o.v !== 1 || o.g !== g || o.undone) return null;
      var u = Math.round(+o.u), t = +o.t, mx = null;
      // A mix from the market check (homes at each of 30-60% AMI); a mix that is not whole numbers there is not used.
      if (o.mx && typeof o.mx === 'object') {
        mx = {}; var n = 0, top = 0;
        [30, 40, 50, 60].forEach(function (k) { var x = Math.round(+o.mx[k]) || 0; if (x < 0) x = 0; mx[k] = x; n += x; if (x > 0) top = k; });
        if (n < 1 || n > 1000) return null;
        u = n; t = top;
      }
      return u >= 1 && u <= 1000 && TIERS.indexOf(t) > -1 ? { g: o.g, u: u, t: t, mx: mx, at: Number(o.at) || 0 } : null;
    } catch (e) { return null; }
  }
  function mixOf(m) { var o = {}; TIERS.forEach(function (t) { o[t] = m.mx ? (m.mx[t] || 0) : t === m.t ? m.u : 0; }); return o; }
  function marketWords(m) {
    if (!m.mx) return String(m.u) + ' homes at ' + m.t + '% AMI';
    var on = [30, 40, 50, 60].filter(function (t) { return m.mx[t] > 0; });
    return on.length === 1 ? String(m.u) + ' homes at ' + on[0] + '% AMI' : on.map(function (t) { return m.mx[t] + ' at ' + t + '%'; }).join(', ') + ' AMI (' + m.u + ' homes)';
  }
  function sameMix(a) { return TIERS.every(function (t) { return (q.tiers[t] || 0) === (a[t] || 0); }); }
  function fromMarket() {
    var g = pagePlace();
    var m = g ? marketScenario(g) : null;
    // After a reload the estimate brought back still holds the market check's mix: keep its line and undo.
    if (m && !fromMk && !sameMix(START.tiers) && sameMix(mixOf(m))) fromMk = m;
    else if (m && m.at > keptAt && (!fromMk || m.at > fromMk.at) && (sameMix(START.tiers) || (fromMk && sameMix(mixOf(fromMk))))) {
      q.tiers = mixOf(m); fromMk = m;
    }
    // The line shows while the mix is still the market check's, on its place.
    return fromMk && fromMk.g === g && sameMix(mixOf(fromMk)) ? fromMk : null;
  }
  function undoMarket() {
    try {
      var o = JSON.parse(global.sessionStorage.getItem(MARKET_KEY) || 'null');
      if (o && fromMk && o.g === fromMk.g) { o.undone = true; global.sessionStorage.setItem(MARKET_KEY, JSON.stringify(o)); }
    } catch (e) { /* storage off: the starting mix still comes back for this visit */ }
    q.tiers = JSON.parse(JSON.stringify(START.tiers)); fromMk = null; keptAt = Date.now();
  }
  if (typeof global.addEventListener === 'function') global.addEventListener('pagehide', function () { if (kept) keep(); });
  function follow() {
    var p = pagePlace();
    if (p === followed || !data) return;
    var sale = global.LabDealQuickSale && global.LabDealQuickSale.state ? global.LabDealQuickSale.state() : null;
    var known = function (fips) { return (data.hud.counties || []).some(function (c) { return c.fips === fips; }); };
    if (!p) {
      // The place was cleared: the boxes go back to "Pick a county".
      if (followed) { setCounty(''); if (sale) sale.county = ''; }
    } else if (p.length === 5) {
      if (known(p)) { setCounty(p); if (sale) sale.county = p; }
    } else if (q.place === p && q.county) {
      // A town picked here: the county stays the one it was picked under (a town can span two).
      if (sale) sale.county = q.county;
    } else {
      var t = global.LabDealTown && global.LabDealTown.lookup ? global.LabDealTown.lookup(p, function () { Shell.render(); }) : { county: '' };
      if (t === null) return; // the town lists are still loading; the next draw sets the boxes
      if (t.county && known(t.county)) { setCounty(t.county); q.place = p; if (sale) sale.county = t.county; }
    }
    followed = p;
  }
  // A county or town picked in an estimate becomes the working place and goes in the address.
  function adopt(geoid, label) {
    var H = global.LabHna;
    if (GEO.test(String(geoid || ''))) { if (H && H.setWorking) H.setWorking(geoid, label || undefined); }
    else { geoid = ''; if (H && H.clearWorking) H.clearWorking(); }
    if (typeof location === 'undefined' || typeof history === 'undefined' || !history.replaceState) return;
    var h = String(location.hash || ''), at = h.indexOf('?'), ps = new URLSearchParams(at < 0 ? '' : h.slice(at + 1));
    if (geoid) ps.set('g', geoid); else ps.delete('g');
    var qs = ps.toString();
    history.replaceState(null, '', (at < 0 ? h : h.slice(0, at)) + (qs ? '?' + qs : ''));
  }
  function placeLabel() {
    if (!q.place) return countyName(q.county);
    var t = global.LabDealTown && global.LabDealTown.lookup ? global.LabDealTown.lookup(q.place) : null;
    return t && t.name || '';
  }
  // The slider helper (slider.js); without it the sliders still work, with no scale.
  function SL() { return global.LabSlider || { attrs: function () { return ''; }, scale: function () { return ''; }, key: function () { return ''; } }; }
  function money(n) { return (n < 0 ? '-$' : '$') + Math.round(Math.abs(n)).toLocaleString('en-US'); }

  var tdcNow = NaN; // the run's total development cost, for the gap card's tone
  // A dl group holds only dt and dd, so the badge and the explanation sit inside the dd (axe, Codex delta check F5).
  function card(key, label, v, why, extra) {
    var ok = v != null && isFinite(v);
    var shown = ok ? (key === 'gap' && v <= 0 ? '$0' : money(v)) : 'Unavailable';
    var tone = key === 'gap' && ok ? global.LabTpl.gapTone(v, tdcNow) : '';
    return '<div data-out="' + key + '"' + (tone ? ' class="tone-' + tone + '"' : '') + (ok ? ' data-value="' + Math.round(v) + '"' : '') + '><dt>' + esc(label) + '</dt><dd' + (ok ? '' : ' class="unavail"') + '><span class="quick-v">' + esc(shown) + '</span>' + (tone ? global.LabTpl.toneBadge(tone) : '') +
      (!ok ? '<p class="why">' + esc(why || 'Not available for these inputs.') + '</p>' : extra ? '<p class="why">' + extra + '</p>' : '') + '</dd></div>';
  }
  // Two gaps (paul, 30 Nov 2026; HA #3103): the gap counting only committed money. Every gap source entered in the
  // quick estimate is an assumption, not yet awarded, so this is the gap without them, from the engine's own rerun
  // (result.gapCommitted). It names what fills the hole when they are left out, never guesses it.
  function committedGapCard(r, soft) {
    var gc = r && r.gapCommitted;
    if (!(soft > 0) || !gc || gc.same) return '';
    var v = gc.gap, ok = v != null && isFinite(v);
    var fills = [];
    if (gc.equityRise != null && isFinite(gc.equityRise) && gc.equityRise >= 1) fills.push('credit equity rises ' + money(gc.equityRise));
    if (gc.deferredFeeRise != null && isFinite(gc.deferredFeeRise) && gc.deferredFeeRise >= 1) fills.push('the deferred fee rises ' + money(gc.deferredFeeRise));
    var extra = 'Without the ' + money(soft) + ' of gap funding entered here, which no program has awarded yet.' +
      (fills.length ? ' Left out, ' + fills.join(' and ') + '.' : '');
    return card('gapCommitted', 'Funding gap, committed money only', ok ? Math.max(v, 0) : null, 'Not available for these inputs.', esc(extra));
  }
  // Gap if these come through (paul, 28 Dec 2026, "add the if-awarded line"): beside the funding gap, the gap with the
  // gap fillers that read Fits added, from the box's own engine rerun (fillPlan). Shown, never counted: the funding gap
  // above stays the real one, since none of them is awarded until the program says so.
  function ifAwardedCard(f) {
    if (!f || !f.added || f.gap == null || !isFinite(f.gap)) return '';
    var names = f.rows.filter(function (x) { return x.fit === 'yes'; }).map(function (x) { return x.label; });
    var g = Math.abs(f.gap) < 1000 ? 0 : f.gap;
    var extra = 'If ' + names.join(' and ') + (names.length > 1 ? ' are' : ' is') + ' awarded' + (g < 0 ? ', with ' + money(-g) + ' to spare' : '') + '. Not counted in the gap above.';
    return card('gapIfAwarded', 'Gap if these come through', Math.max(g, 0), '', esc(extra));
  }
  function boostLine(r) {
    var b = r.costBasis && r.costBasis.basis && r.costBasis.basis.boost;
    if (!b) return '';
    if (b.applied) return esc(boostFor(q, data).designation === 'chfa' ? 'Assumes CHFA\u2019s discretionary basis boost, ' : 'Assumes a HUD ' + ({ qct: 'QCT', dda: 'DDA', sadda: 'Small Area DDA' }[boostFor(q, data).designation] || '') + ' basis boost, ') + Math.round((b.multiplier - 1) * 100) + '%.';
    return boostFor(q, data).designation !== 'none' && b.reason ? 'No boost: ' + esc(b.reason) : 'No basis boost assumed.';
  }
  // paul 11-05: the easy version says plainly what it is.
  var DISCLAIMER = '<div class="callout quick-disclaimer" role="note"><p><strong>A first look, not underwriting.</strong> These figures use example costs and typical terms, not your lender’s, investor’s or CHFA’s. ' +
    'Rents, costs, loan terms and credit prices differ by site and change over time. Get a lender and syndicator quote, and check CHFA’s current Qualified Allocation Plan, before relying on any number here. ' +
    'This is not financial, legal or tax advice.</p></div>';

  // An adopted rule from lihtc-underwriting-rules.json as a linked citation with its quote: the same file the live engine applies.
  function rule(key) {
    var R = data && data.rules, r = R && R.rules && R.rules[key], S = r && R.sources && R.sources[r.source];
    if (!r || r.status !== 'adopted' || !S) return null;
    return { r: r, html: '<a href="' + esc(S.url) + '">' + esc(S.title) + '</a>, ' + esc(r.location) + ': “' + esc(r.quote) + '”' };
  }
  var IRC = 'https://www.law.cornell.edu/uscode/text/26/42';
  // A closed "What goes here?" fold under an input: what to enter in plain words, then the rule or source behind it.
  function help(id, body, source) {
    return '<details class="quick-help" data-quick-fold="' + id + '"' + (folds[id] ? ' open' : '') + '><summary>What goes here?</summary><p>' + body + '</p>' +
      (source ? '<p class="quick-help-src">Source: ' + source + '</p>' : '') + '</details>';
  }
  var folds = {};
  // Layout A (paul 22 Nov 2026, Codex C09): the optional groups start closed, each with a one-line summary of what it
  // holds now, so the first inputs and the result sit closer. Opened groups stay open across redraws (folds).
  function fold(id, title, now, fieldset) {
    return '<details class="quick-fold" data-quick-fold="' + id + '"' + (folds[id] ? ' open' : '') + '><summary><span class="quick-fold-t">' + esc(title) + '</span>' +
      (now ? ' <span class="quick-fold-v">' + esc(now) + '</span>' : '') + '</summary>' + fieldset + '</details>';
  }

  // One year once the building is full, read line by line off the engine's result: rents, vacancy, running costs, tax,
  // reserve, what is left, the loan payment it carries and the coverage. No arithmetic beyond the engine's own figures
  // except per-home division and the cash left after the loan payment.
  function proForma(r, units) {
    var known = function (v) { return v != null && isFinite(v); };
    if (!known(r.noi) || !known(r.annualRents)) return '';
    var gross = r.annualRents + (r.annualOtherIncome || 0), vac = known(r.effectiveGrossIncome) ? gross - r.effectiveGrossIncome : null;
    var row = function (label, v, cls) {
      return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><th scope="row">' + esc(label) + '</th><td class="num">' + (known(v) ? esc(money(v)) : '—') + '</td><td class="num">' + (known(v) ? esc(money(v / units / 12)) : '—') + '</td></tr>';
    };
    var less = function (v) { return known(v) ? -v : v; };
    var cash = known(r.annualDebtService) ? r.noi - r.annualDebtService : null;
    var cov = rule('min_debt_coverage'), vacR = rule('pro_forma_vacancy');
    return '<details class="quick-pf" data-quick-fold="pf"' + (folds.pf ? ' open' : '') + '><summary>One-year pro forma: how the rent pays the loan</summary>' +
      '<div class="table-scroll"><table><caption>The first full year, in 2026 dollars</caption><thead><tr><th scope="col">Line</th><th scope="col" class="num">A year</th><th scope="col" class="num">A home a month</th></tr></thead><tbody>' +
      row('Rent from all homes', r.annualRents) + (r.annualOtherIncome > 0 ? row('Other income', r.annualOtherIncome) : '') +
      row('Less empty homes (' + Math.round((r.vacancyRate || 0) * 1000) / 10 + '%)', less(vac)) +
      row('Rent collected', r.effectiveGrossIncome, 'sub') +
      row('Less running costs', less(r.annualOpex)) + row('Less property tax', less(r.netPropTax)) + row('Less savings for repairs', less(r.annualRepReserve)) +
      row('Money left each year (NOI)', r.noi, 'sub') + row('Less the yearly loan payment', less(r.annualDebtService)) +
      row('Cash left after the loan', cash, 'sub') + '</tbody></table></div>' +
      (known(r.baseDSCR) ? '<p>The loan is sized so the building earns <strong>$' + r.baseDSCR.toFixed(2) + ' for each $1 of loan payment</strong>' + (cov ? '; CHFA’s floor is $' + cov.r.min_coverage.toFixed(2) + '.' : '.') + '</p>' : '') +
      '<p class="note">Rents are the most CHFA allows' + (r.allowanceRevenueReason ? '' : ', less any utility allowance entered') + '. A bigger loan needs more money left each year. ' +
      'Later years, reserves for lease-up and the 15-year cash flow are in the <a href="' + esc(fullTool()) + '">full calculator ↗</a>.</p>' +
      '<p class="metric-source">Sources: ' + (vacR ? vacR.html + '; ' : '') + (cov ? cov.html : '') + '</p></details>';
  }

  // Where the money comes from and where it goes. Uses are the engine's own cost groups (DealCostBasis.GROUPS labels).
  function sourcesUses(r, soft) {
    var known = function (v) { return v != null && isFinite(v); };
    var g = r.costBasis && r.costBasis.summary && r.costBasis.summary.groups, B = global.DealCostBasis;
    if (!g || !known(r.gap) || !B) return '';
    var src = [['Federal credit equity', r.equity], ['State credit equity', r.stateEquity], ['First mortgage', r.mortgage], ['Gap funding', soft],
      ['Deferred developer fee', r.deferredDevFee], ['Still to find', r.gap > 0 ? r.gap : 0]].filter(function (x) { return known(x[1]) && x[1] > 0; });
    var uses = B.GROUPS.map(function (x) { return [x.label, g[x.id]]; }).filter(function (x) { return x[1] > 0; });
    var tab = function (cap, rows) {
      var tot = rows.reduce(function (t, x) { return t + x[1]; }, 0);
      return '<div class="table-scroll"><table><caption>' + esc(cap) + '</caption><tbody>' + rows.map(function (x) {
        return '<tr><th scope="row">' + esc(x[0]) + '</th><td class="num">' + esc(money(x[1])) + '</td></tr>'; }).join('') +
        '<tr class="sub"><th scope="row">Total</th><td class="num">' + esc(money(tot)) + '</td></tr></tbody></table></div>';
    };
    return '<details class="quick-pf" data-quick-fold="su"' + (folds.su ? ' open' : '') + '><summary>Sources and uses</summary><div class="su-pair">' +
      tab('Where the money comes from', src) + tab('Where it goes', uses) + '</div>' +
      '<p class="note">Costs are the full calculator’s example budget, each line keeping its share of your total' + (q.land != null ? ', with your land cost' : '') + '. Itemize them in the full calculator.</p>' +
      suSources() + '</details>';
  }
  // The dated sources behind the two tables (format review, paul 11-12: every figure carries one): the credit price
  // and the loan rate, unless the visitor set them; the rest is the visitor's own entries and the example budget.
  function suSources() {
    var eqMeta = data.equity && data.equity.meta || {}, rate = permRate(data.fred, data.assumptions), T = q.terms || {};
    var cites = ['your entries and the full calculator’s example budget'];
    if (!(q.fedPrice > 0) && eqMeta.vintage) cites.push('federal credit price, the <a href="' + esc(eqMeta.source_url || '') + '">Novogradac</a> national average, ' + esc(eqMeta.vintage));
    if (!T.rate && rate && rate.t10) cites.push('loan rate, the 10-year Treasury on ' + esc(rate.t10.date || '') + ' (<a href="https://fred.stlouisfed.org/series/DGS10">FRED</a>) plus a COHO spread');
    return '<p class="metric-source">Sources: ' + cites.join('; ') + '.</p>';
  }

  // Every assumption the estimate used, one line each with its source, so nothing is silent.
  function assumptionsList(r, units) {
    var known = function (v) { return v != null && isFinite(v); };
    var rate = permRate(data.fred, data.assumptions), T = q.terms || {}, mins = r.costBasis && r.costBasis.chfaMinimums && r.costBasis.chfaMinimums.items || [];
    var minLine = function (key) { var m = mins.filter(function (x) { return x.key === key; })[0]; return m && m.passes === false ? ' <strong>Below CHFA’s minimum.</strong>' : m && m.passes ? ' Meets CHFA’s minimum.' : ''; };
    var sizes = sizeTotals(q, q.mix === 'market' ? marketMix(q, data, global.PMAMarketScoring) : null);
    var chfaMeta = data.chfa && data.chfa.meta || {}, eqMeta = data.equity && data.equity.meta || {};
    var items = [
      'Rents: <a href="' + esc(chfaMeta.source_url || '') + '">CHFA’s 2026 limits</a> for this county, effective ' + esc(chfaMeta.effective_date || '') + ', ' +
        SIZES.filter(function (b) { return sizes[b] > 0; }).map(function (b) { return sizes[b] + ' ' + SIZE_LABEL[b]; }).join(', ') + ' homes.',
      q.util === 'renter' && !r.allowanceRevenueReason && allowanceFor(q, sizes).applied ? 'Utilities: renters pay their own; the allowance you entered comes off each rent.' : 'Utilities: the owner pays them all, so rents are not reduced by an allowance.',
      'Empty homes: ' + Math.round((r.vacancyRate || 0) * 1000) / 10 + '% of income.' + minLine('pro_forma_vacancy'),
      'Running costs: ' + money(r.annualOpex / units / 12) + ' a home a month' + (q.opexMonth > 0 ? ', as you entered.' : ', the full calculator’s example, not a benchmark.') + minLine('pupa_minimum'),
      'Property tax: ' + money(r.annualPropTax / units) + ' a home a year' + (r.taxExemptPct > 0 ? ', ' + Math.round(r.taxExemptPct * 100) + '% exempt.' : ', no exemption.') + ' A COHO default; ask the county assessor.',
      'Repair savings: ' + money(r.repReservePerUnit) + ' a home a year.' + (rule('replacement_reserve_minimum') ? ' CHFA’s minimum for family homes is ' + money(rule('replacement_reserve_minimum').r.family_per_unit_annual) + '.' : ''),
      'Loan: ' + (known(r.interestRate) ? r.interestRate.toFixed(2) + '%' : '—') + (T.rate ? ', as you entered' : rate ? ' (10-year Treasury ' + rate.t10.value.toFixed(2) + '% on ' + esc(rate.t10.date || '') + ', <a href="https://fred.stlouisfed.org/series/DGS10">FRED</a>, plus a ' + rate.spread.toFixed(2) + '-point spread that is a COHO assumption)' : '') +
        ', ' + r.term + ' years, sized at $' + Number(r.dcr).toFixed(2) + ' of income for each $1 of payment.',
      'CHFA credit year: ' + esc(String(q.year)) + ', which sets the per-project credit limits (QAP 3.L).',
      'Federal credit price: $' + Number(r.equityPrice).toFixed(2) + (q.fedPrice > 0 ? ', as you set it.' : ', the <a href="' + esc(eqMeta.source_url || '') + '">Novogradac</a> national average, ' + esc(eqMeta.vintage || '') + '.'),
      q.state.on ? 'State credit price: $' + Number(q.state.price).toFixed(2) + (Number(q.state.price) === STATE_PRICE ? ', a COHO starting assumption from Colorado tax credit applications; no public source prices it.' : ', as you set it.') : null,
      'Developer fee: ' + money(r.devFeeTotal) + ' in the example budget; ' + money(r.deferredDevFee) + ' of it deferred, up to 40%, to close the gap.',
      'Land: ' + money(r.costBasis && r.costBasis.summary && r.costBasis.summary.byId ? r.costBasis.summary.byId.land || 0 : 0) + (q.land != null ? ', as you entered.' : ', the example budget’s share.') + ' Land never earns credit.'
    ];
    return '<details class="quick-pf" data-quick-fold="as"' + (folds.as ? ' open' : '') + '><summary>Assumptions used</summary><ul class="quick-assume">' +
      items.filter(Boolean).map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul></details>';
  }

  var live = '';
  // The last estimate's answer, for the page top (redesign, 22 Dec 2026): set each time the result is worked out.
  var lastLead = null, lastRun = null, saved = null, NEXT_SLOT = '<!--quick-next-->';
  // Save to a project (paul, 27 Dec 2026, "build the handoff fixes"): the estimate as shown goes to a project for this
  // place, so the Recommendation can quote it as a quick estimate. A full Financials run, when a project has one, wins.
  function saveBlock() {
    var P = global.LabProjects, g = pagePlace();
    if (!P || !g || !lastRun || kind === 'sale') return '';
    // "Saved" only while the estimate on screen is the one stored: any change (a box, the undo, a price reset) shows the form again.
    if (saved && saved.g === g && saved.sig === JSON.stringify(lastRun)) return '<div class="callout quick-saved" role="status"><p>' + (P.isTemporary && P.isTemporary(saved.pid)
      // The store keeps it in memory when this browser stores nothing (Codex on HA #3510): say so, as the project page does.
      ? '<strong>Kept in ' + esc(saved.name) + ' for this visit only</strong>, because this browser is not storing data. Download the deal file from the project to keep it.'
      : '<strong>Saved to ' + esc(saved.name) + '.</strong>') + ' The Recommendation quotes it as a quick estimate.</p>' +
      '<p><a href="#/project/' + esc(saved.pid) + '">Open the project</a> · <a href="#/recommendation?g=' + esc(g) + '&p=' + esc(saved.pid) + '&s=' + esc(saved.sid) + '">Recommendation</a></p></div>';
    var mine = P.list().filter(function (x) { return x.jurisdiction && String(x.jurisdiction.geoid) === g; });
    var Pl = global.LabPlaces, here = Pl && Pl.entryFor && Pl.entryFor(g) ? Pl.entryFor(g).label : g;
    return '<form class="stack quick-save" data-quick-save="' + esc(g) + '"><fieldset><legend>Save this estimate to a project</legend>' +
      mine.map(function (x, i) { return '<label><input type="radio" name="qs-target" value="' + esc(x.projectId) + '"' + (i === 0 ? ' checked' : '') + '> ' + esc(x.name) + '</label>'; }).join('') +
      '<label><input type="radio" name="qs-target" value="new"' + (mine.length ? '' : ' checked') + '> A new project for ' + esc(here) + '</label>' +
      '<label class="field">Name of a new project <input type="text" name="qs-name" maxlength="80" value="' + esc(here + ' estimate') + '"></label></fieldset>' +
      '<p class="note">What is stored: the homes at each income limit, the county, the credit and its year, and the funding gap, credits and first mortgage as shown here.</p>' +
      '<button type="submit">Save to a project</button></form>';
  }
  function saveRun(form) {
    var P = global.LabProjects, g = form.getAttribute('data-quick-save'), fd = new FormData(form), t = String(fd.get('qs-target') || ''), r = lastRun;
    if (!P || !r || !g) return;
    var Pl = global.LabPlaces, here = Pl && Pl.entryFor && Pl.entryFor(g) ? Pl.entryFor(g).label : g, p;
    if (t === 'new') p = P.create({ name: String(fd.get('qs-name') || '').trim() || here + ' estimate', kind: 'development', jurisdiction: { geoid: g, name: here } });
    else p = P.get(t);
    if (!p || !p.scenarios || !p.scenarios.length) return;
    var sid = p.scenarios[0].scenarioId;
    P.attach(p.projectId, sid, { kind: 'quick-estimate', label: 'Quick estimate: gap ' + money(r.gap) + ', ' + r.units + ' homes',
      snapshot: { outputs: { gap: r.gap, annualCredits: r.annualCredits, firstMortgage: r.mortgage, equity: r.equity, tdc: r.tdc }, homes: r.units, tiers: r.tiers,
        county: r.county, countyName: r.countyName, credit: r.credit, year: r.year, savedForGeoid: g, savedForName: here, fullCalculator: r.full,
        engine: 'DealEngine.computeDeal, as the quick estimate runs it (site/deal-quick.js)' },
      origin: { route: '#/deal-calculator?g=' + g } });
    saved = { g: g, pid: p.projectId, sid: sid, name: p.name, sig: JSON.stringify(r) };
  }
  // What usually fills a gap like this (paul, 28 Dec 2026, "Suggest, one tap to add", then "check project qualifications
  // for gap funding"): each usual Colorado gap source with whether this project qualifies and why, from the source's own rule.
  // CHFA's state credit (QAP 3.L, 3.M.1) and the state's pilot gap award (QAP 3.B.9: DOH at or under the AMI midpoint line
  // or for Supportive Housing, otherwise OEDIT's Prop 123 loan in a Prop 123 eligible jurisdiction, otherwise DOH's
  // must-pay loan) are sized by the same rules as their folds; CHFA's Capital Magnet and Housing Opportunity loans and
  // local money are named with their conditions but not sized, because their rate or amount is not published. Only a
  // sized source the project qualifies for is added, and only when the reader taps; nothing is counted before, because
  // every one is awarded in competition. A source already entered is shown as entered. null when there is no gap.
  var lastFill = null;
  function fillPlan(r) {
    if (!(r && r.gap > 0) || !global.DealEngine) return null;
    var q2 = JSON.parse(JSON.stringify(q)), rows = [], soft0 = q.soft || {}, added = 0, recs = (data.soft && data.soft.programs) || {};
    // State credit. The 9% round pairs a fixed amount with the application (QAP 3.L); a 4% deal applies in Round Two for
    // 3.L's fixed accelerated amount plus paired standard credit, which the reader turns on in the state credit fold. A 4%
    // deal with the switch off is never switched on here, even with an amount kept in the fold (Codex on HA #3511).
    if (q.state.on) rows.push({ k: 'state', fit: 'have', label: 'CHFA’s state credit', text: 'already in the estimate.' });
    else if (q.credit === '9') { q2.state.on = true; added++; rows.push({ k: 'state', fit: 'yes', label: 'CHFA’s state credit', sized: true }); }
    else {
      // 3.L's Round Two amounts for the credit year, from the same rules the state credit fold uses (Codex on HA #3514).
      var yr = String(q.year || START.year), ra = yearRule(data.rules, 'credit_cap_state_round_two_accelerated', yr), rs = yearRule(data.rules, 'credit_cap_state_round_two_standard', yr);
      rows.push({ k: 'state', fit: 'check', label: 'CHFA’s state credit', text: ra && rs && ra.annual_cap != null && rs.annual_cap != null
        ? 'a 4% deal can apply for it in Round Two: a fixed ' + esc(money(ra.annual_cap)) + ' a year of accelerated state credit, paired with up to ' + esc(money(rs.annual_cap)) + ' of standard state credit (QAP 3.L, ' + esc(yr) + '). Turn on Colorado state credit and enter them to count it; that also opens CHFA’s Round Two pilot award.'
        : 'a 4% deal can apply for it in Round Two, at the amounts QAP 3.L sets for ' + esc(yr) + '. Turn on Colorado state credit and enter them to count it.' });
    }
    // The state's pilot gap award: one per application, for the agency the project qualifies for.
    var ctx = softCtx(q2, data), pa = pilotAward(ctx), pr = { k: 'pilot', label: 'State pilot gap award' };
    if (soft0.doh > 0 || soft0.p123 > 0) { pr.fit = 'have'; pr.text = 'already in the estimate.'; }
    else if (!pa) {
      pr.fit = 'no';
      pr.text = !ctx.round ? 'CHFA’s pilot covers a 4% deal only in Round Two with state credit (QAP 3.B.9).'
        : 'CHFA’s pilot covers 2027 and 2028 credits only (QAP 3.B.9), not ' + esc(String(ctx.year)) + '.';
    } else if (pa.agency === 'doh') {
      var cd = softCap(SOFT[1], data.soft, q2.tdc, ctx);
      pr.fit = 'yes'; pr.k = 'doh'; pr.label = SOFT[1].label; pr.amt = cd.max; q2.soft = q2.soft || {}; q2.soft.doh = cd.max; added++;
      pr.text = esc(money(cd.max)) + ' (' + esc(money(pa.doh.per_unit)) + ' a home, up to ' + esc(money(pa.doh.max)) + '). It qualifies because ' +
        (pa.psh ? 'it is a Supportive Housing application' : 'its AMI midpoint is ' + pa.midpoint + '%, at or under DOH’s ' + pa.line + '% line for ' + pa.round) +
        '. ' + (q.owner === 'nonprofit' ? 'A grant, for a nonprofit or housing authority owner. The estimate assumes it is state money, which the QAP does not say; a grant with federal money would reduce eligible basis.' : 'A 2% cash-flow loan for a for-profit owner; a grant for a nonprofit or housing authority.') + ' (QAP 3.B.9)';
    } else if (pa.agency === 'oedit' && ctx.p123 === 'open') {
      // The fold is set to OEDIT's open round, a different program on its own terms: the pilot award is described and
      // sized as the pilot (QAP 3.B.9), and not added, so the open round's terms are never given the pilot's numbers.
      var pc0 = pilotCap(SOFT[0], Object.assign({}, ctx, { p123: 'pilot' }));
      pr.k = 'p123'; pr.label = SOFT[0].label; pr.fit = 'check'; pr.amt = pc0 ? pc0.max : null;
      pr.text = (pc0 ? esc(money(pc0.max)) + ' (' + esc(money(pc0.perUnit)) + ' a home, up to ' + esc(money(pc0.appMax)) + ')' : 'The pilot amount') + ', the pilot’s 2.5%, 40-year must-pay loan, offered with a CHFA credit award to deals above DOH’s ' + pa.line + '% line in a Prop 123 eligible jurisdiction (QAP 3.B.9)' +
        (pa.j123 ? ': ' + esc(pa.j123.why) + '.' : '.') + ' The Prop 123 loan under Gap funding is set to OEDIT’s open round, a separate program, so this is not added: set it to “With a CHFA credit award” to use the pilot.';
    } else if (pa.agency === 'oedit') {
      var co = softCap(SOFT[0], data.soft, q2.tdc, ctx), jj = pa.j123;
      pr.k = 'p123'; pr.label = SOFT[0].label; pr.amt = co.max;
      pr.fit = jj ? jj.fit : 'check';
      if (pr.fit === 'yes') { q2.soft = q2.soft || {}; q2.soft.p123 = co.max; added++; }
      pr.text = esc(money(co.max)) + ', a 2.5%, 40-year must-pay loan that lowers the first mortgage. It goes to deals above DOH’s ' + pa.line + '% line in a Prop 123 eligible jurisdiction (QAP 3.B.9): ' +
        (jj ? esc(jj.why) + '.' + (jj.county ? ' If the site is inside a town, that town’s filing decides.' : '') : 'pick the town to check its Prop 123 commitment.') +
        (pr.fit === 'check' ? ' Not added until that is settled; enter it under Gap funding once it is.' : '');
    } else {
      pr.fit = 'check'; pr.k = 'doh'; pr.label = 'DOH must-pay loan';
      pr.text = 'OEDIT’s loan needs a Prop 123 eligible jurisdiction, and ' + esc(pa.j123.why) + '. DOH provides a 2.5%, 40-year must-pay loan instead (QAP 3.B.9), at an amount the QAP does not set: enter the award under Gap funding.' + (pa.j123.county ? ' If the site is inside a town, that town’s filing decides.' : '');
    }
    rows.push(pr);
    // CHFA's two gap loans: must-pay, their rate from CHFA's term sheet, so not sized here.
    [['cmf', 'CHFA-CMF', 'it does not need CHFA as the senior lender'], ['hof', 'CHFA-HOF', 'CHFA must be the senior lender']].forEach(function (x) {
      var d = SOFT.filter(function (s) { return s.k === x[0]; })[0], rec = recs[x[1]] || {}, ok = (rec.eligibleExecution || []).indexOf(q.credit + '%') > -1;
      if (soft0[x[0]] > 0) return rows.push({ k: x[0], fit: 'have', label: d.label, text: 'already in the estimate.' });
      rows.push({ k: x[0], fit: !ok ? 'no' : rec.status === 'active' ? 'check' : 'no', label: d.label,
        text: !ok ? 'not offered for a ' + q.credit + '% deal.' : rec.status !== 'active' ? 'not taking applications (status: ' + esc(String(rec.status || 'unknown')) + ').' :
          'may fit: ' + esc((rec.max_rule && rec.max_rule.text) || 'see the program') + ' Must-pay over ' + (rec.term_years || 30) + ' years, so it lowers the first mortgage; ' + x[2] + '. The rate comes from CHFA’s term sheet, so enter the amount and rate under Gap funding to count it.' +
          (rec.source_url ? ' <a href="' + esc(rec.source_url) + '">CHFA ↗</a>' : '') });
    });
    rows.push({ k: 'local', fit: soft0.local > 0 ? 'have' : 'check', label: 'City, county or housing authority',
      text: soft0.local > 0 ? 'already in the estimate.' : 'fee waivers, land, a local trust fund or a housing authority loan differ by place, so none is sized. Ask the town, the county and the housing authority.' });
    var gap = null;
    if (added) {
      var r2;
      try { r2 = global.DealEngine.computeDeal(build(q2, data, mods())); } catch (e) { r2 = null; }
      // A state credit the other sources leave no need for (CHFA sizes it to the gap, QAP 3.M.1) is not offered or counted.
      if (r2 && r2.gap != null && isFinite(r2.gap) && !q.state.on && q2.state.on && !(Math.abs(r2.stateEquity || 0) >= 1000)) {
        q2.state.on = false; added--;
        rows.forEach(function (x) { if (x.k === 'state' && x.sized) { x.fit = 'skip'; x.sized = false; x.text = 'with the pilot award, the deal leaves nothing for CHFA to size it to (QAP 3.M.1), so it is not added.'; } });
        r2 = null;
        if (added) { try { r2 = global.DealEngine.computeDeal(build(q2, data, mods())); } catch (e) { r2 = null; } }
        else gap = null;
      }
      if (added && r2 && r2.gap != null && isFinite(r2.gap)) { gap = r2.gap; rows.forEach(function (x) { if (x.k === 'state' && x.sized) x.text = 'about ' + esc(money(Math.round(r2.stateEquity / 1000) * 1000)) + ' of equity at $' + Number(q2.state.price).toFixed(2) +
        ', from the fixed amount CHFA pairs with a 9% application (QAP 3.L), sized to what the deal needs, as CHFA sizes the state credit (QAP 3.M.1, last paragraph).'; }); }
      else if (added) { added = 0; rows.forEach(function (x) { if (x.fit === 'yes') x.text = (x.text || '') + ' (The estimate could not be run with it.)'; }); }
    }
    rows.forEach(function (x) { if (x.k === 'state' && x.sized && !x.text) x.text = 'from the fixed amount CHFA pairs with a 9% application (QAP 3.L).'; });
    var adds = { state: added > 0 && !q.state.on && q2.state.on, soft: {} };
    ['doh', 'p123'].forEach(function (k) { if (q2.soft && q2.soft[k] > 0 && !(soft0[k] > 0)) adds.soft[k] = q2.soft[k]; });
    return { rows: rows, gap: gap, added: added, q2: q2, adds: adds, units: softCtx(q, data).units, j: ctx.j123 };
  }
  var FIT = { yes: 'Fits', check: 'Check', no: 'Doesn’t fit', have: 'Entered', skip: 'Not needed' };
  function fillBox(f) {
    if (!f) return '';
    var items = f.rows.map(function (x) {
      return '<li class="quick-fit quick-fit-' + x.fit + '"><span class="quick-fit-pill">' + FIT[x.fit] + '</span> <b>' + esc(x.label) + ':</b> ' + x.text + '</li>';
    });
    var after = f.gap == null ? '' : Math.abs(f.gap) < 1000 ? 'sources would cover the cost' : f.gap > 0 ? 'the gap would be ' + money(f.gap) + ' (' + money(f.gap / Math.max(1, f.units)) + ' a home)' : 'sources would run ' + money(-f.gap) + ' above the cost';
    var owner = '<div class="field-grid"><label class="field">Owner<select name="quick:owner"><option value="for_profit"' + (q.owner !== 'nonprofit' ? ' selected' : '') + '>For-profit</option><option value="nonprofit"' + (q.owner === 'nonprofit' ? ' selected' : '') + '>Nonprofit or housing authority</option></select></label>' +
      '<label class="checkbox"><input type="checkbox" name="quick:psh"' + (q.psh ? ' checked' : '') + '> Supportive Housing application</label></div>';
    return '<div class="callout quick-fill" data-quick-fill-box="1"><p><b>What usually fills a gap like this.</b> Colorado tax credit deals most often close it with state money. Whether this project qualifies for each:</p><ul class="quick-fits">' + items.join('') + '</ul>' + owner +
      (f.added && after ? '<p>With the ' + (f.added > 1 ? f.added + ' that fit' : 'one that fits') + ', ' + esc(after) + '. Nothing is counted until you add it: each is awarded in competition, so a real application has to win it.</p>' +
        '<p><button type="button" class="button-link" data-quick-fill="1">Add ' + (f.added > 1 ? 'the ' + f.added + ' that fit' : 'the one that fits') + ' to the estimate</button></p>'
        : '<p>None of the sources that can be sized here fits this project as entered. Nothing is counted until you enter it.</p>') +
      (f.j && f.j.asOf ? '<p class="metric-source">Prop 123 commitments: <a href="' + esc(f.j.url || 'https://cdola.colorado.gov/commitment-filings') + '">DOLA commitment status sheet</a>, as of ' + esc(f.j.asOf) + '. Pilot rules: CHFA 2027-2028 QAP, section 3.B.9.</p>' : '') + '</div>';
  }
  function results(units) {
    lastLead = null; lastRun = null; // an estimate that stops (no county, no homes, a land cost it cannot use) offers nothing to save
    // Where the estimate will be, a card that says what it waits for and goes to the county box (paul, 26 Nov 2026).
    if (!q.county) return '<div class="quick-prompt sp-empty"><p class="sp-empty-t">Pick a county to see the estimate</p><p>The county sets the rent and income limits, so the tax credits, loan and gap wait for it. Your other entries are kept.</p><button type="button" class="button-link" data-to-picker="1">Pick a county \u2191</button></div>';
    if (!(units > 0)) return '<p class="note quick-prompt">Add homes at one or more income limits.</p>';
    // A land cost that cannot be used stops the estimate with its reason (audit F2); every other entry is kept as typed.
    var landBad = landProblem(q.land, q.tdc);
    if (landBad) return '<p class="callout quick-prompt" role="alert" data-quick-problem="land">' + esc(landBad) + ' Fix the land cost to see the estimate.</p>';
    var r;
    try { r = global.DealEngine.computeDeal(build(q, data, mods())); } catch (e) { return '<p class="note" role="status">The engine could not run these inputs (' + esc(e.message) + ').</p>'; }
    var why = function (k) { return (r.unavailable && r.unavailable[k]) || r.noiUnknownReason || r.rentsUnknownReason; };
    var known = function (v) { return v != null && isFinite(v); };
    var soft = (r.totalLoanPrincipal || 0) + (r.totalGrant || 0);
    tdcNow = r.tdc;
    if (known(r.gap) && units > 0) lastLead = { gap: r.gap, perHome: r.gap / units, units: units, county: countyName(q.county), credit: q.credit };
    // What "Save to a project" keeps: the engine's own figures as shown, never worked out again.
    lastRun = known(r.gap) && units > 0 ? { gap: r.gap, annualCredits: r.annualCredits, mortgage: r.mortgage, equity: r.equity, tdc: r.tdc, units: units,
      tiers: JSON.parse(JSON.stringify(q.tiers)), county: q.county, countyName: countyName(q.county), credit: q.credit, year: q.year, full: fullTool((global.LAB_LIVE != null ? global.LAB_LIVE : 'https://cohoanalytics.com/') + 'deal-calculator.html') } : null;
    var gapExtra = known(r.gap) ? (r.gap > 0 ? esc(money(r.gap / units)) + ' a home, ' + Math.round(r.gap / r.tdc * 100) + '% of the cost.' : r.gap < 0 ? 'Sources run ' + esc(money(-r.gap)) + ' above the cost.' : 'Sources cover the cost.') : '';
    lastFill = known(r.gap) && r.gap > 0 ? fillPlan(r) : null;
    var cards = card('annualCredits', 'Annual federal credit', r.annualCredits, why('annualCredits'), boostLine(r)) +
      card('equity', 'Federal credit equity', r.equity, why('equity'), 'At $' + Number(r.equityPrice).toFixed(2) + ' a credit dollar.') +
      (q.state.on ? card('stateEquity', 'State credit equity', r.stateEquity, why('stateEquity'), 'If CHFA awards it, in credit year ' + esc(String(q.year)) + ', at $' + Number(q.state.price).toFixed(2) + (Number(q.state.price) === STATE_PRICE ? ' (COHO starting assumption)' : '') + '.') : '') +
      card('mortgage', 'First mortgage', r.mortgage, why('mortgage')) +
      (soft > 0 ? card('soft', 'Gap funding', soft) : '') +
      card('deferredDevFee', 'Deferred developer fee', r.deferredDevFee, why('deferredDevFee'), 'Up to 40% of the fee, as the full deal calculator defers.') +
      card('gap', 'Funding gap', r.gap, why('gap'), gapExtra) +
      committedGapCard(r, soft) + ifAwardedCard(lastFill);
    // What pays for the project, as shares of the cost.
    var parts = [['Federal credit equity', r.equity, 'equity'], ['State credit equity', r.stateEquity, 'equity state'], ['First mortgage', r.mortgage, 'mortgage'],
      ['Gap funding', soft, 'soft'], ['Deferred fee', r.deferredDevFee, 'fee'], ['Still to find', r.gap > 0 ? r.gap : 0, 'gap']].filter(function (x) { return known(x[1]) && x[1] > 0; });
    var whole = parts.reduce(function (t, x) { return t + x[1]; }, 0);
    var bar = parts.length && known(r.gap) && whole > 0 ? '<div class="stack-bar" role="img" aria-label="' + esc(parts.map(function (x) { return x[0] + ' ' + Math.round(x[1] / whole * 100) + '%'; }).join(', ')) + '">' +
      parts.map(function (x) { return '<span class="seg seg-' + x[2].split(' ')[0] + (x[2].indexOf('state') > -1 ? ' seg-state' : '') + '" style="width:' + (x[1] / whole * 100).toFixed(2) + '%" title="' + esc(x[0] + ': ' + money(x[1])) + '"></span>'; }).join('') + '</div>' +
      '<ul class="stack-key">' + parts.map(function (x) { return '<li><span class="key seg-' + x[2].split(' ')[0] + (x[2].indexOf('state') > -1 ? ' seg-state' : '') + '" aria-hidden="true"></span>' + esc(x[0]) + ' ' + Math.round(x[1] / whole * 100) + '%</li>'; }).join('') + '</ul>' : '';
    var missing = ['annualCredits', 'equity', 'mortgage', 'gap'].some(function (k) { return !known(r[k]); });
    // The same engine figures as the cards below, nothing recomputed.
    live = '<p class="quick-live"><span class="quick-live-k">Result so far</span>' +
      [['Funding gap', r.gap], ['Federal credit equity', r.equity], ['First mortgage', r.mortgage]].map(function (x) {
        return '<span><b>' + x[0] + '</b> ' + (known(x[1]) ? esc(money(x[1])) : 'not available') + '</span>';
      }).join('') +
      // How the cost is paid, small, so a phone sees the result's picture while it edits (review of #628); the labelled
      // bar and its key are in the result card.
      (bar ? '<span class="stack-bar quick-live-bar" aria-hidden="true">' + parts.map(function (x) { return '<span class="seg seg-' + x[2].split(' ')[0] + (x[2].indexOf('state') > -1 ? ' seg-state' : '') + '" style="width:' + (x[1] / whole * 100).toFixed(2) + '%"></span>'; }).join('') + '</span>' : '') +
      '<button type="button" class="linklike" data-quick-jump="result">Full result ↓</button>' +
      // The way on stays in view while the reader edits (audit CP-J03: the full pro forma's Next sat 2,000 to 4,400px
      // down the page). The same link as the Next button under the result; none while the estimate cannot go on.
      nextLink('quick-live-next', 'Full pro forma →') + '</p>';
    // The result card reads answer first (redesign, 22 Dec 2026): the figures and how the cost is paid, the way on, then
    // what the estimate is and is not.
    return '<dl class="quick-out" id="quick-result" tabindex="-1" aria-live="polite">' + cards + '</dl>' + fillBox(lastFill) + bar + NEXT_SLOT + DISCLAIMER +
      '<p class="quick-back"><button type="button" class="linklike" data-quick-jump="inputs">↑ Back to the inputs</button></p>' + proForma(r, units) + sourcesUses(r, soft) + assumptionsList(r, units) +
      (missing ? '<p class="note">An answer the quick estimate does not ask for, such as floor space when some homes are above the credit limits, goes in the <a href="' + esc(fullTool()) + '">full deal calculator ↗</a>.</p>' : '');
  }

  function basicFields(units) {
    var mix = q.mix === 'market' ? marketMix(q, data, global.PMAMarketScoring) : null, sizes = sizeTotals(q, mix);
    var opt = function (v, l, cur) { return '<option value="' + v + '"' + (cur === v ? ' selected' : '') + '>' + esc(l) + '</option>'; };
    var sizeNote = units > 0 ? SIZES.filter(function (b) { return sizes[b] > 0; }).map(function (b) { return sizes[b] + ' ' + SIZE_LABEL[b]; }).join(', ') + '.' : '';
    var town = global.LabDealTown && q.place ? global.LabDealTown.status(q.place, q.county) : null;
    if (mix && q.place && town) sizeNote += town.useTown ? ' Sized to renters in the town you picked.' : ' Sized to renters in the whole county; the town’s own figures are too uncertain.';
    var used = SIZES.filter(function (b) { return sizes[b] > 0; });
    var opex = q.opexMonth > 0 ? q.opexMonth : 450;
    var pupa = rule('pupa_minimum');
    // Under Land cost, the land a home: what was typed divided by the homes (Codex CX-59, 13 Dec 2026: this hint printed
    // the total development cost a home, $300,000, under a $3,000,000 land cost for 60 homes). The total a home is
    // under Total development cost.
    var landPer = units > 0 && q.land != null && isFinite(q.land) ? '<span class="hint">That is ' + esc(money(q.land / units)) + ' of land a home.</span>' : '';
    return '<fieldset class="quick-extra quick-basic"><legend>The building</legend><div class="field-grid">' +
      '<div class="field-wrap"><label class="field">Home sizes<select name="quick:mix">' + opt('market', 'Suggested for this market', q.mix) + opt('1br', 'All 1-bedroom', q.mix) + opt('2br', 'All 2-bedroom', q.mix) + opt('3br', 'All 3-bedroom', q.mix) + '</select>' +
        '<span class="hint">' + esc(sizeNote) + (q.mix === 'market' && !mix && units > 0 ? ' The market mix is not available here, so every home is priced as a 2-bedroom.' : '') + '</span></label>' +
        help('mix', 'How many bedrooms the homes have. Rent limits rise with bedrooms, so this moves the rent more than anything else here. ' +
          '“Suggested for this market” sizes the homes to the renters in this county, or in the town you picked when its figures are reliable enough, who qualify at your income limits and can pay each size’s rent, the way CHFA’s market study rules count them. Each household is counted once, at the smallest home its size fits, and every income level gets the same bedroom split. Change it if a market study for the site says otherwise.',
          'Census ACS 2020-2024 and HUD CHAS 2019-2023 renter households; <a href="' + esc(data.rules && data.rules.sources && data.rules.sources.S5 ? data.rules.sources.S5.url : '') + '">CHFA 2027-2028 Qualified Allocation Plan</a>, Appendix A, Market Study Guide; rents assume 1.5 people a bedroom, <a href="' + IRC + '">26 U.S.C. 42(g)(2)(C)</a>. The full market study is a member tool.') + '</div>' + (q.mix === 'market' && mix ? mixGrid(q, mix, lastWts) : '') +
      '<div class="field-wrap"><label class="field">Land cost ($)<input name="quick:land" type="number" data-money min="0" step="50000" inputmode="numeric" placeholder="example: 5% of cost" value="' + (q.land != null && isFinite(q.land) ? esc(String(q.land)) : '') + '"' + (landProblem(q.land, q.tdc) ? ' aria-invalid="true" aria-describedby="quick-land-why"' : '') + '>' +
        (landProblem(q.land, q.tdc) ? '<span class="hint warn" id="quick-land-why">' + esc(landProblem(q.land, q.tdc)) + '</span>' : landPer) + '</label>' +
        help('land', 'What the land costs, inside the total development cost. Enter 0 if it is donated. Land never earns tax credits, so the more of the cost that is land, the smaller the credit. Leave it blank to use the example budget’s 5%.',
          '<a href="' + IRC + '">26 U.S.C. 42(d)(1)</a>: eligible basis is the building’s adjusted basis, not the land.') + '</div>' +
      '<div class="field-wrap"><label class="field">Running costs, $ a home a month<input name="quick:opex" type="number" data-money min="0" step="10" inputmode="numeric" value="' + esc(String(opex)) + '">' +
        '<span class="hint">' + (q.opexMonth > 0 ? 'Your figure.' : 'An example, not a benchmark. Change it.') + '</span></label>' +
        help('opex', 'Management, staff, utilities the owner pays, upkeep and insurance, for each home each month. Property tax and repair savings are counted separately (under Lender and investor terms).' +
          (pupa ? ' CHFA underwrites at least ' + esc(money(pupa.r.per_unit_annual)) + ' a home a year, including tax but not repair savings.' : ''), pupa ? pupa.html : '') + '</div>' +
      '<fieldset class="field field-wrap"><legend>Utilities</legend>' +
        '<label class="radio"><input type="radio" name="quick:util" value="owner"' + (q.util !== 'renter' ? ' checked' : '') + '> Owner pays all</label>' +
        '<label class="radio"><input type="radio" name="quick:util" value="renter"' + (q.util === 'renter' ? ' checked' : '') + '> Renters pay their own</label>' +
        (q.util === 'renter' ? '<div class="ua-grid">' + used.map(function (b) {
          return '<label class="field">' + esc(SIZE_LABEL[b]) + ' allowance, $ a month<input name="quick:ua:' + b + '" type="number" data-money min="0" step="1" inputmode="numeric" value="' + (q.ua[b] != null ? esc(String(q.ua[b])) : '') + '"></label>';
        }).join('') + '</div>' + (allowanceFor(q, sizes).applied ? '' : '<p class="hint warn">Enter an allowance for each size. Until then rents assume the owner pays.</p>') : '') +
        help('util', 'If renters pay their own heat or electric, CHFA’s rent limit has to cover those bills too, so the rent the owner collects is the limit less a utility allowance. Get the allowance for each size from the local housing authority’s schedule. If renters pay, lower the running costs by what the owner no longer pays.',
          '<a href="' + IRC + '">26 U.S.C. 42(g)(2)(B)(ii)</a>: gross rent includes the utility allowance; <a href="https://www.law.cornell.edu/cfr/text/26/1.42-10">26 CFR 1.42-10</a> sets how allowances are figured.') +
      '</fieldset></div></fieldset>' + waitFields();
  }

  // The homes by income level and size, in CHFA's own layout (AMI columns, bedroom rows), under the suggested mix
  // (paul, 29 Dec 2026: "the current page says 33 1-bedroom, 10 2-bedroom, 17 3-bedroom but doesn't suggest amis";
  // plan https://claude.ai/artifact/SbrQ6XUd3EEGsWCUWZdD9S, built on "Do the six waiting items"). It shows the split
  // the estimate already prices; nothing here changes a figure. Two flags, each from the engine's own weights:
  // - uneven: the bedroom split differs from one income level to the next. CHFA's 2027-2028 QAP, 3.O, asks for
  //   levels spread proportionately over the bedroom mix and more information when they are not.
  // - thin: a size at a level rests on fewer than THIN qualifying renter households, too few to rely on. The counts
  //   themselves stay in the members' full market study, as the split's own comment above says.
  var THIN = 10;
  function mixShape(q, mix, wts) {
    var tiers = TIERS.filter(function (t) { return q.tiers[t] > 0 && mix && mix[t]; });
    if (!tiers.length) return null;
    var tot = { '1br': 0, '2br': 0, '3br': 0 }, n = 0;
    tiers.forEach(function (t) { SIZES.forEach(function (b) { tot[b] += mix[t][b]; }); n += Math.round(q.tiers[t]); });
    // Uneven when a level's split is not what the deal's own split gives that level's homes, or when the levels'
    // shares differ by more than one home's rounding.
    var uneven = tiers.length > 1 && tiers.some(function (t) {
      var nt = Math.round(q.tiers[t]);
      return SIZES.some(function (b) { return Math.abs(mix[t][b] - nt * tot[b] / n) >= 1; });
    });
    var thin = {};
    if (wts && wts.byTier) tiers.forEach(function (t) { SIZES.forEach(function (b) { if (mix[t][b] > 0 && !(wts.byTier[t] && wts.byTier[t][b] >= THIN)) thin[t + '-' + b] = true; }); });
    return { tiers: tiers, tot: tot, n: n, uneven: uneven, thin: thin, anyThin: Object.keys(thin).length > 0 };
  }
  // Beside the suggested mix, the homes renters in the same area rent now: a check on the suggestion, not a target. It
  // differs most on 1-bedrooms, because many small households rent larger homes today (deal sizing doc, 1 Jan 2027).
  function rentedLine(q, sh) {
    var T = global.LabDealTown, useTown = !!(T && q.place && T.mixTracts(q.place, q.county)), r = rentedNow(q, useTown);
    if (!r || !(sh.n > 0)) return '';
    var pct = function (x) { return Math.round(x * 100) + '%'; };
    var mine = SIZES.map(function (b) { return pct(sh.tot[b] / sh.n); }).join(' / '), now = SIZES.map(function (b) { return pct(r.share[b]); }).join(' / ');
    return '<p class="hint quick-mix-rented" data-quick-mix-rented="1">Renter homes in ' + esc(r.name || (useTown ? 'this town' : 'this county')) + ' today, 1 / 2 / 3+ bedrooms: <b>' + now + '</b>. This mix: ' + mine +
      '. The mix counts households by the size of home they fit, the way CHFA’s market study rules do; many small households rent larger homes today. A market study can justify moving toward what renters rent now.</p>';
  }
  function mixGrid(q, mix, wts) {
    var sh = mixShape(q, mix, wts);
    if (!sh) return '';
    var qap = data.rules && data.rules.sources && data.rules.sources.S5;
    var qapLink = qap ? '<a href="' + esc(qap.url) + '">' + esc(qap.title) + '</a>' : 'CHFA’s 2027-2028 Qualified Allocation Plan';
    var cell = function (t, b) { var v = mix[t][b], th = sh.thin[t + '-' + b]; return '<td class="num' + (th ? ' quick-mix-thin' : '') + '">' + esc(String(v)) + (th ? '<span aria-hidden="true">*</span><span class="visually-hidden"> (few renters)</span>' : '') + '</td>'; };
    return '<div class="quick-mix-grid" data-quick-mix-grid="1"' + (sh.uneven ? ' data-uneven="1"' : '') + (sh.anyThin ? ' data-thin="1"' : '') + '>' +
      '<div class="table-scroll"><table><caption>Homes by income level and size, as priced</caption><thead><tr><th scope="col">Beds</th>' +
      sh.tiers.map(function (t) { return '<th scope="col" class="num">' + t + '%<span class="visually-hidden"> AMI</span></th>'; }).join('') + '<th scope="col" class="num">All</th></tr></thead><tbody>' +
      SIZES.map(function (b) {
        return '<tr><th scope="row">' + esc(b.charAt(0)) + '</th>' + sh.tiers.map(function (t) { return cell(t, b); }).join('') + '<td class="num">' + esc(String(sh.tot[b])) + '</td></tr>';
      }).join('') +
      '<tr><th scope="row">All</th>' + sh.tiers.map(function (t) { return '<td class="num">' + esc(String(Math.round(q.tiers[t]))) + '</td>'; }).join('') + '<td class="num">' + esc(String(sh.n)) + '</td></tr>' +
      '</tbody></table></div><p class="hint">Columns are income levels as a share of area median income (AMI); rows are bedrooms.</p>' + rentedLine(q, sh) +
      (sh.uneven ? '<p class="hint warn quick-mix-uneven">The bedroom split changes from one income level to the next. CHFA asks for income levels spread “proportionately ... throughout the bedroom/bath mix”, and “Projects with disproportionate targeting levels based on bedroom size must provide additional information” (' + qapLink + ', 3.O). A market study for the site would need to explain this split.</p>' : '') +
      (sh.anyThin ? '<p class="hint quick-mix-thin-note">* Rests on fewer than ' + THIN + ' qualifying renter households in this area, too few to rely on. Check these sizes against a market study for the site.</p>' : '') +
      '<p class="source-line"><span>Source</span> Census ACS 2020-2024 and HUD CHAS 2019-2023 renter households, each counted once the CHFA way (under the income limit, rent at most 40% of income, at the smallest home its size fits); renter homes by bedrooms, Census ACS 2020-2024 (B25042); CHFA 2026 income and rent limits; quotes from the <a href="' + esc(data && data.rules && data.rules.sources && data.rules.sources.S5 ? data.rules.sources.S5.url : '') + '">CHFA 2027-2028 Qualified Allocation Plan</a>, 3.O.</p>' +
      '</div>';
  }

  // Waiting lists (same plan): dated evidence of pent-up demand, typed by the reader, beside the estimate. CHFA's
  // Market Study Guide asks for each comparable's "# on wait list" and "evidence of pent-up demand"; nothing here
  // changes the homes, the rents or any capture rate. Counts only: a list of applicants never goes in here (the
  // members' tool reads a property's own list). Kept in this tab with the rest of the estimate, never in a link.
  var WAIT_MAX = 6;
  function monthsOld(ym) {
    var m = /^(\d{4})-(\d{2})$/.exec(String(ym || ''));
    if (!m) return null;
    var now = new Date();
    return (now.getFullYear() - Number(m[1])) * 12 + (now.getMonth() + 1 - Number(m[2]));
  }
  function given(v) { return typeof v === 'number' && isFinite(v) && v >= 0; }
  function waitSummary(w) {
    var comps = (w && w.comps || []).filter(function (c) { return c && (c.name || c.homes > 0 || c.waiting > 0); });
    // A blank count is unknown, not zero: each measure is summed only over the properties that gave it (Codex on HA #3662).
    var homes = 0, vacant = 0, waiting = 0, withHomes = 0, vacHomes = 0, vacN = 0, waitHomes = 0, waitN = 0;
    comps.forEach(function (c) { if (c.homes > 0) { homes += c.homes; withHomes++;
      if (given(c.vacant)) { vacant += Math.min(c.vacant, c.homes); vacHomes += c.homes; vacN++; }
      if (given(c.waiting)) { waiting += c.waiting; waitHomes += c.homes; waitN++; } } });
    return { comps: comps, homes: homes, vacant: vacant, waiting: waiting, withHomes: withHomes, vacHomes: vacHomes, vacN: vacN, waitHomes: waitHomes, waitN: waitN };
  }
  function waitFields() {
    var w = q.wait || {}, comps = (w.comps || []).slice(0, WAIT_MAX), sm = waitSummary(w), ha = w.ha || {};
    var rows = comps.concat(comps.length < WAIT_MAX ? [{}] : []);
    var num = function (name, v, label) { return '<label class="field">' + esc(label) + '<input name="' + name + '" type="number" min="0" step="1" inputmode="numeric" value="' + (given(v) ? esc(String(v)) : '') + '"></label>'; };
    var txt = function (name, v, label, type) { return '<label class="field">' + esc(label) + '<input name="' + name + '" type="' + (type || 'text') + '" maxlength="80" value="' + esc(String(v || '')) + '"></label>'; };
    var flag = function (c) {
      var out = [], age = monthsOld(c.date);
      if (!c.date) out.push('no date');
      else if (age != null && age > 12) out.push('older than a year');
      if (!c.source) out.push('no source');
      if (c.homes > 0 && c.vacant > c.homes) out.push('more vacant than homes');
      return out;
    };
    var row = function (c, i) {
      var p = 'quick:wait:c' + i + ':', fl = c.name || c.homes > 0 || c.waiting > 0 ? flag(c) : [];
      var line = c.homes > 0 ? (given(c.vacant) ? Math.round(1000 * Math.min(c.vacant, c.homes) / c.homes) / 10 + '% vacant' : 'vacancy not given') + (given(c.waiting) ? ', ' + (Math.round(10 * c.waiting / c.homes) / 10) + ' households waiting a home' : ', waiting list not given') : '';
      return '<fieldset class="quick-wait-row"><legend>' + (c.name ? esc(c.name) : 'Nearby tax credit property ' + (i + 1)) + '</legend><div class="field-grid">' +
        txt(p + 'name', c.name, 'Property name') + num(p + 'homes', c.homes, 'Homes') + num(p + 'vacant', c.vacant, 'Vacant now') + num(p + 'waiting', c.waiting, 'Households on its waiting list') +
        txt(p + 'date', c.date, 'As of (month)', 'month') + txt(p + 'source', c.source, 'Who said so (manager, report)') + '</div>' +
        (line ? '<p class="hint">' + esc(line) + '.</p>' : '') + (fl.length ? '<p class="hint warn">Mark: ' + esc(fl.join(', ')) + '.</p>' : '') + '</fieldset>';
    };
    var haAge = monthsOld(ha.date);
    var part = function (n, h, said, none) { return n ? said + (n < sm.withHomes ? ' (' + n + ' of ' + sm.withHomes + ' properties, ' + h + ' homes)' : '') : none; };
    var overall = sm.withHomes ? '<p class="note quick-wait-sum" data-quick-wait-sum="1">' + esc(String(sm.withHomes)) + (sm.withHomes === 1 ? ' property' : ' properties') + ', ' + esc(String(sm.homes)) + ' homes: ' +
      esc(part(sm.vacN, sm.vacHomes, sm.vacHomes ? Math.round(1000 * sm.vacant / sm.vacHomes) / 10 + '% vacant' : '', 'vacancy not given')) + ', ' +
      esc(part(sm.waitN, sm.waitHomes, sm.waitHomes ? sm.waiting + ' households waiting (' + Math.round(10 * sm.waiting / sm.waitHomes) / 10 + ' a home)' : '', 'waiting lists not given')) + '.</p>' : '';
    var haLine = ha.waiting > 0 ? '<p class="hint">' + esc(String(ha.waiting)) + ' households on the housing authority’s list' + (ha.area ? ', ' + esc(ha.area) : '') + (ha.date ? ', as of ' + esc(ha.date) : '') + '.' +
      (!ha.date ? ' Mark: no date.' : haAge != null && haAge > 12 ? ' Mark: older than a year.' : '') + (!ha.source ? ' Mark: no source.' : '') + '</p>' : '';
    var qap = data.rules && data.rules.sources && data.rules.sources.S5;
    var qapLink = qap ? '<a href="' + esc(qap.url) + '">' + esc(qap.title) + '</a>' : 'CHFA’s 2027-2028 Qualified Allocation Plan';
    var fs = '<fieldset class="quick-extra quick-wait"><legend>Waiting lists</legend>' +
      '<p class="hint">Evidence of demand beside the estimate. Type counts only, never names. Nothing here changes the homes, the rents or the result.</p>' +
      rows.map(row).join('') + overall +
      '<fieldset class="quick-wait-row"><legend>Housing authority waiting list</legend><div class="field-grid">' +
        num('quick:wait:ha:waiting', ha.waiting, 'Households waiting (vouchers or public housing)') + txt('quick:wait:ha:area', ha.area, 'Area it covers (town, county)') +
        txt('quick:wait:ha:date', ha.date, 'As of (month)', 'month') + txt('quick:wait:ha:source', ha.source, 'Who said so') + '</div>' + haLine + '</fieldset>' +
      '<p class="note quick-wait-point">Scoring: CHFA gives one point to an applicant who commits to “collecting information on their rental application about whether a resident applicant is on a housing authority waitlist” (' + qapLink + ', Section 5, Housing Authority Waitlist).</p>' +
      help('wait', 'For each tax credit property near the site, ask its manager how many homes it has, how many are empty and how many households are waiting, and the month they told you. CHFA’s market study table lists the same for each comparable. A long list beside low vacancy is evidence of demand the census counts may miss. It does not lower the capture rate: CHFA counts demand from outside the market area only “where warranted and documented.”',
        qapLink + ', Appendix A, Market Study Guide: “Vacancies and Wait Lists”, “# on wait list” and “evidence of pent-up demand”.') + '</fieldset>';
    var now = sm.withHomes ? sm.waiting + ' waiting at ' + sm.withHomes + (sm.withHomes === 1 ? ' property' : ' properties') : ha.waiting > 0 ? ha.waiting + ' on the housing authority list' : 'none entered';
    return fold('wait', 'Waiting lists', now, fs);
  }

  // The lender and investor terms: closed by default; each field starts at the live page's default and says where it comes from.
  function termsField() {
    var T = q.terms || {}, rate = permRate(data.fred, data.assumptions);
    // Each box's range is the one the calculator accepts (deal-engine.js); coverage starts at CHFA's 1.15 (paul, deal
    // math deep dive 2). A typed value outside it still reaches the engine, which says why the loan is unavailable.
    var LIM = { rate: [3, 12], dcr: [1.15, 2], term: [1, 50], vacancy: [0, 100], reserve: [0, 5000], propTax: [0, 20000] };
    var f = function (key, label, val, step, src) {
      var lim = LIM[key] || [0, ''];
      return '<div class="field-wrap"><label class="field">' + esc(label) + '<input name="quick:term:' + key + '" type="number"' + (key === 'reserve' || key === 'propTax' ? ' data-money' : '') + ' min="' + lim[0] + '"' + (lim[1] !== '' ? ' max="' + lim[1] + '"' : '') + ' step="' + step + '" inputmode="decimal" value="' + esc(String(T[key] != null && T[key] !== '' ? T[key] : val)) + '"></label>' +
        '<p class="quick-help-src">' + src + '</p></div>';
    };
    var vac = rule('pro_forma_vacancy'), cov = rule('min_debt_coverage'), hi = rule('high_coverage_credit_reduction'), res = rule('replacement_reserve_minimum');
    var ex = T.taxExempt != null ? String(T.taxExempt) : '0';
    var opt = function (v, l) { return '<option value="' + v + '"' + (ex === v ? ' selected' : '') + '>' + esc(l) + '</option>'; };
    return '<details class="quick-extra quick-terms" data-quick-fold="terms"' + (folds.terms ? ' open' : '') + '><summary>Lender and investor terms</summary>' +
      '<p class="note">For people who have a lender’s or investor’s numbers. Each starts at the full calculator’s default.</p><div class="field-grid">' +
      f('rate', 'Loan rate (%)', rate ? rate.rate : '6.5', '0.05', rate ? '10-year Treasury ' + esc(rate.t10.value.toFixed(2)) + '% on ' + esc(rate.t10.date || '') + ' (<a href="https://fred.stlouisfed.org/series/DGS10">FRED DGS10</a>) plus ' + esc(rate.spread.toFixed(2)) + ' points, a COHO assumption with no published source. Use your lender’s quote.' : 'A COHO default. Use your lender’s quote.') +
      f('dcr', 'Income for each $1 of loan payment', '1.15', '0.01', 'CHFA’s minimum, used as the default in every COHO tool.' + (cov ? ' CHFA minimum: ' + cov.html : '') + (hi ? ' Above 1.30: ' + hi.html : '')) +
      f('term', 'Loan length (years)', '35', '1', 'A COHO default. Your lender sets it.') +
      f('vacancy', 'Empty homes (% of income)', '7', '0.5', vac ? vac.html : 'A COHO default.') +
      f('reserve', 'Repair savings, $ a home a year', '350', '5', res ? res.html : 'A COHO default.') +
      f('propTax', 'Property tax, $ a home a year', '900', '10', 'A COHO default. Ask the county assessor.') +
      '<div class="field-wrap"><label class="field">Property tax exemption<select name="quick:term:taxExempt">' + opt('0', 'None') + opt('50', 'Partial (50%), nonprofit partner') + opt('100', 'Full, housing authority owner') + '</select></label>' +
        '<p class="quick-help-src">Colorado exempts some property owned by a housing authority (C.R.S. 29-4-227) or a qualifying nonprofit (C.R.S. 39-3-112). Confirm with the county assessor.</p></div>' +
      '</div></details>';
  }

  function boostField() {
    var d = designations(data, q.county, q.year || START.year), b = boostFor(q, data), year = d.year || '';
    var pick = q.boost === 'auto' ? (d.county ? 'dda' : 'none') : q.boost;
    var opt = function (v, l) { return '<option value="' + v + '"' + (pick === v ? ' selected' : '') + '>' + esc(l) + '</option>'; };
    var status = !q.county ? '' : d.county ? esc(d.county.NAME) + ' is on HUD’s ' + year + ' list of Difficult Development Areas, so the whole county gets the 30% boost.'
      : 'Not a county-wide DDA. A site can still qualify by ZIP code (Small Area DDA, metro areas) or census tract (' + d.qcts + ' QCT' + (d.qcts === 1 ? '' : 's') + ' in this county; check the address on <a href="https://www.huduser.gov/portal/sadda/sadda_qct.html">HUD’s map ↗</a>).';
    return '<fieldset class="quick-extra"><legend>30% basis boost</legend><div class="field-grid">' +
      '<label class="field">Where the boost comes from<select name="quick:boost">' + opt('none', 'No boost') + opt('dda', 'County is a DDA') + opt('sadda', 'Site ZIP is a Small Area DDA') +
      opt('qct', 'Site is in a Qualified Census Tract') + (q.credit === '9' ? opt('chfa', 'CHFA basis boost (9% only)') : '') + '</select></label>' +
      (pick === 'sadda' ? '<label class="field">Site ZIP code<input name="quick:zip" inputmode="numeric" maxlength="5" value="' + esc(q.zip) + '"></label>' : '') +
      (pick === 'chfa' ? '<label class="field">CHFA’s boost (%)<input name="quick:chfaPct" type="number" min="1" max="30" step="1" value="' + esc(String(q.chfaPct)) + '"></label>' : '') +
      '</div>' + (status ? '<p class="note">' + status + '</p>' : '') + (b.note ? '<p class="note">' + esc(b.note) + '</p>' : '') + '</fieldset>';
  }

  // Each slider is named by its own label text (Codex on live 07c1541: six sliders had no accessible name). The label
  // wraps the value's <output> before the slider, and an <output> is labelable, so the label named the output and
  // left the slider unnamed. Now the label points at the slider (for=) and the slider names itself from the label's
  // words (aria-labelledby), so a screen reader hears "Federal 4% credit, slider, 0.85" and not the hint text too.
  // The slider's id is its name, which slider.js already uses to find its "Now outside it" line.
  function named(name) { return ' id="' + esc(name) + '" aria-labelledby="' + esc(name) + '-l"'; }
  // The label's words and colon stay one line of the .field grid, as before; only the words name the slider.
  function sliderName(name, html) { return '<span><span id="' + esc(name) + '-l">' + html + '</span>: </span>'; }

  function stateField(units) {
    var cap = stateCap(q, data.rules, units), gone = stateGone(q, data.rules), r2 = roundTwoCap(data.rules, q.year);
    var yearNote = '<p class="note quick-state-year" data-credit-year="' + esc(String(q.year)) + '">Credit year ' + esc(String(q.year)) + '. ' +
      (gone ? '<strong>No state credit this year.</strong> ' + esc(gone) + ' Pick 2026 under Credit' + (q.credit === '4' ? ', or Round Two' : '') + '.' : 'Limits are CHFA’s for that year.') + '</p>';
    var body = !q.state.on ? '' : q.credit === '9'
      ? (cap ? '<p class="note">CHFA pairs a fixed ' + esc(money(cap)) + ' a year of state credit with a 9% application in ' + esc(String(q.year)) + ', over six years.</p>' : '') + yearNote
      : '<div class="field-grid"><label class="field">CHFA application<select name="quick:statePath"><option value="bond_fall"' + (q.state.path === 'bond_fall' ? ' selected' : '') + '>With bonds, fall 2026: $10,000 a home, up to $700,000</option>' +
        '<option value="round_two"' + (q.state.path === 'round_two' ? ' selected' : '') + '>Round Two: ' + (r2 ? 'up to ' + esc(money(r2)) + ' accelerated' : 'no limit this year') + '</option></select></label>' +
        (cap ? (function (v) {
          return '<label class="field" for="quick:stateAnnual">' + sliderName('quick:stateAnnual', 'Annual state credit') + '<output id="quick-stateAnnual-v">' + esc(money(v)) + '</output>' +
            '<input name="quick:stateAnnual"' + named('quick:stateAnnual') + ' type="range" min="0" max="' + cap + '" step="10000" value="' + v + '"' + SL().attrs('money', 'quick-stateAnnual-v') + ' aria-describedby="quick:stateAnnual-target">' +
            SL().scale({ id: 'quick:stateAnnual', min: 0, max: cap, value: v, mark: cap, markText: 'The most CHFA allows for this application: ' + esc(money(cap)) + ' a year, at the right end.' }) + '</label>';
        })(Math.min(q.state.annual || 0, cap)) : '') +
        (q.state.path === 'round_two' && standardCap(data.rules, q.year) ? (function (sc, v) {
          return '<label class="field" for="quick:stateStandard">' + sliderName('quick:stateStandard', 'Paired standard credit, annual') + '<output id="quick-stateStandard-v">' + esc(money(v)) + '</output>' +
            '<input name="quick:stateStandard"' + named('quick:stateStandard') + ' type="range" min="0" max="' + sc + '" step="10000" value="' + v + '"' + SL().attrs('money', 'quick-stateStandard-v') + '>' +
            SL().scale({ id: 'quick:stateStandard', min: 0, max: sc, value: v, mark: sc, markText: 'CHFA pairs up to ' + esc(money(sc)) + ' a year of standard credit in Round Two.' }) + '</label>';
        })(standardCap(data.rules, q.year), Math.min(q.state.standard || 0, standardCap(data.rules, q.year))) : '') + '</div>' + yearNote +
        '<p class="note">CHFA holds the total state credit over six years to 30% of qualified basis unless it approves more with justification (QAP 3.P.1); the estimate applies that hold.</p>';
    return '<fieldset class="quick-extra"><legend>Colorado state credit</legend>' +
      '<label class="check"><input type="checkbox" name="quick:stateOn"' + (q.state.on ? ' checked' : '') + '> Add CHFA’s state credit, if awarded</label>' + body +
      (q.state.on ? '<p class="note">CHFA sizes the final award with its own test (QAP 3.M.1). Set the state credit’s price under Credit prices.</p>' : '') +
      '</fieldset>';
  }

  // Both credit prices as sliders, each starting at the current estimate for this round: Novogradac's national average
  // for the federal credit (9% or 4%), and COHO's estimate for the Colorado credit.
  function priceField() {
    var eq = global.LabFinancials.equityDefault(q.credit, data.equity), meta = data.equity && data.equity.meta || {};
    var fed = q.fedPrice > 0 ? q.fedPrice : eq, st = q.state.price !== '' && q.state.price != null ? Number(q.state.price) : STATE_PRICE;
    var slider = function (name, v, min, max, start) {
      var id = name.replace(':', '-') + '-v';
      return '<input name="' + name + '"' + named(name) + ' type="range" min="' + min + '" max="' + max + '" step="0.01" value="' + v.toFixed(2) + '"' + SL().attrs('price', id) + '>' +
        SL().scale({ id: name, min: min, max: max, value: v, mark: start });
    };
    return '<fieldset class="quick-extra"><legend>Credit prices (equity per dollar of credit)</legend><div class="field-grid">' +
      '<label class="field" for="quick:fedPrice">' + sliderName('quick:fedPrice', 'Federal ' + q.credit + '% credit') + '<output id="quick-fedPrice-v">$' + fed.toFixed(2) + '</output>' + slider('quick:fedPrice', fed, 0.60, 1.05, eq) +
        '<span class="hint">' + SL().key('mark') + 'Starts at $' + eq.toFixed(2) + ', the <a href="' + esc(meta.source_url || '') + '">Novogradac</a> national average for ' + q.credit + '% credits, ' + esc(meta.vintage || '') + '.' +
        (q.fedPrice > 0 && q.fedPrice !== eq ? ' <button type="button" class="linklike" data-quick-reset="fed">Back to $' + eq.toFixed(2) + '</button>' : '') + '</span></label>' +
      (q.state.on ? '<label class="field" for="quick:statePrice">' + sliderName('quick:statePrice', 'Colorado state credit') + '<output id="quick-statePrice-v">$' + st.toFixed(2) + '</output>' + slider('quick:statePrice', st, 0.50, 1.00, STATE_PRICE) +
        '<span class="hint">' + SL().key('mark') + 'Starts at $' + STATE_PRICE.toFixed(2) + ', a COHO starting assumption you can change: our estimate from Colorado tax credit applications. No public source prices the state credit.' +
        (st !== STATE_PRICE ? ' <button type="button" class="linklike" data-quick-reset="state">Back to $' + STATE_PRICE.toFixed(2) + '</button>' : '') + '</span></label>' : '') +
      '</div><p class="note">Replace either with your syndicator’s quote.</p></fieldset>';
  }

  function p123Field() {
    var m = q.p123 || START.p123, opt = function (n, v, cur, l) { return '<option value="' + v + '"' + (cur === v ? ' selected' : '') + '>' + esc(l) + '</option>'; };
    return '<div class="field-grid"><label class="field">Prop 123 loan<select name="quick:p123mode">' +
      opt('m', 'pilot', m.mode, 'With a CHFA credit award (2027-28 pilot): 2.5%, 40-year amortizing') +
      opt('m', 'open', m.mode, 'OEDIT open round: 2.5%, up to 30 years') + '</select></label>' +
      (m.mode === 'open' ? '<label class="field">Repayment (CHFA underwriting decides)<select name="quick:p123pay">' +
        opt('p', 'amortizing', m.pay, 'Amortizing') + opt('p', 'interest_only', m.pay, 'Interest-only, balance due at refinance, sale or maturity') + '</select></label>' : '') + '</div>';
  }
  function softField() {
    return '<fieldset class="quick-extra"><legend>Gap funding</legend><div class="soft-grid">' + SOFT.map(function (d) {
      var c = softCap(d, data.soft, q.tdc, softCtx(q, data)), v = (q.soft || {})[d.k] || 0, max = c.max || Math.max(5000000, Math.round(q.tdc * 0.25 / 50000) * 50000);
      if (c.ineligible) return '<div class="field"><span class="field-name">' + esc(d.label) + ': not counted</span><span class="hint">' + esc(c.rule) +
        (v > 0 ? ' The ' + esc(money(v)) + ' entered is kept but not counted.' : '') + (c.url ? ' <a href="' + esc(c.url) + '">CHFA ↗</a>' : '') + '</span></div>' + (d.k === 'p123' ? p123Field() : '');
      v = Math.min(v, max);
      var band = c.max ? [c.min || 0, c.max] : null, name = 'quick:soft:' + d.k, out = 'quick-soft-' + d.k + '-v';
      return '<label class="field" for="' + name + '">' + sliderName(name, esc(d.label)) + '<output id="' + out + '">' + esc(money(v)) + '</output><input name="' + name + '"' + named(name) + ' type="range" min="0" max="' + max + '" step="25000" value="' + v + '"' + SL().attrs('money', out, band, true) + '>' +
        SL().scale({ id: name, min: 0, max: max, value: v, band: band, zeroOk: true }) +
        '<span class="hint">' + (band ? SL().key('band') + (c.byCost
          ? 'For this project: ' + (band[0] > 0 ? esc(money(band[0])) + ' to ' : 'up to ') + esc(money(band[1])) + ', which is ' + esc(String(c.costPct)) + '% of its ' + esc(money(q.tdc)) + ' cost. The program’s own cap is ' + esc(money(c.amountCap)) + '. The award itself is the program’s decision. '
          : (band[0] > 0 ? 'The program’s range: ' + esc(money(band[0])) + ' to ' + esc(money(band[1])) + '. ' : 'Up to ' + esc(money(band[1])) + '. ')) : '') +
        (c.rule ? esc(c.rule) : c.max ? '' : 'No published limit; enter the award.') +
        (c.min && v > 0 && v < c.min ? ' Below the ' + esc(money(c.min)) + ' minimum.' : '') + (c.url ? ' <a href="' + esc(c.url) + '">Program ↗</a>' : '') + '</span></label>' +
        (d.k === 'p123' ? p123Field() : '') +
        (needsRate(d, data) && v > 0 ? '<label class="field">' + esc(d.label) + ': interest rate (%)<input name="quick:softRate:' + d.k + '" type="number" min="0" max="20" step="0.05" value="' +
          esc(String((q.softRate || {})[d.k] != null ? q.softRate[d.k] : '')) + '" placeholder="from the term sheet"><span class="hint">No published rate. Enter the term sheet’s rate; until then the estimate says the rate is missing rather than assume 0%.</span></label>' : '');
    }).join('') + '</div><p class="note">Prop 123 (OEDIT) money is must-pay debt at 2.5%: with a CHFA award it amortizes over 40 years; in OEDIT\u2019s open round it runs up to 30 years, amortizing or interest-only. Either way its payments lower the first mortgage the deal can carry.' +
      ' CHFA’s Capital Magnet and Housing Opportunity loans are must-pay too: each amortizes over its published term at the rate you enter, so it also lowers the first mortgage. With a CHFA award in 2027 or 2028 the state’s pilot money is one award: DOH’s when the AMI midpoint is at or under 48% (Round One) or 52% (Round Two), as a 2% cash-flow loan for a for-profit owner, otherwise OEDIT’s Prop 123 loan (QAP 3.B.9). Local money, and DOH outside the pilot, are entered as loans repaid from sale or refinance.</p></fieldset>';
  }

  function foldedExtras(units) {
    var boostNow = { none: 'No boost', dda: 'County DDA', sadda: 'Small Area DDA ZIP', qct: 'Qualified Census Tract', chfa: 'CHFA boost' }[q.boost] || (q.boost === 'auto' ? 'Set from the county' : '');
    var eq = global.LabFinancials && global.LabFinancials.equityDefault ? global.LabFinancials.equityDefault(q.credit, data.equity) : null;
    var fed = q.fedPrice > 0 ? q.fedPrice : eq, st = q.state.price != null && q.state.price !== '' ? Number(q.state.price) : STATE_PRICE;
    var softSum = SOFT.reduce(function (t, d) { return t + (softCap(d, data.soft, q.tdc, softCtx(q, data)).ineligible ? 0 : (q.soft || {})[d.k] || 0); }, 0);
    return fold('boost', '30% basis boost', boostNow, boostField()) +
      fold('state', 'Colorado state credit', q.state.on ? 'On' : 'Off', stateField(units)) +
      fold('price', 'Credit prices', (fed ? 'Federal $' + fed.toFixed(2) : '') + (q.state.on ? ', state $' + st.toFixed(2) : ''), priceField()) +
      fold('soft', 'Gap funding', softSum > 0 ? money(softSum) + ' entered' : 'None entered', softField());
  }

  function countyName(fips) {
    var c = data && (data.hud.counties || []).filter(function (x) { return x.fips === fips; })[0];
    return c ? String(c.county_name || c.name) : '';
  }

  // Numbered groups of inputs, so a long form reads as four steps (redesign, 22 Dec 2026). The number is drawn by CSS.
  function grp(label, cls) { return '<h3 class="quick-grp' + (cls ? ' ' + cls : '') + '">' + esc(label) + '</h3>'; }
  function view() {
    load();
    unkeep();
    follow();
    var mk = fromMarket();
    var sale = kind === 'sale' && global.LabDealQuickSale;
    var tabs = global.LabDealQuickSale ? global.LabTpl.seg('Kind of deal', [['rental', 'Rental tax credit'], ['sale', 'Homes for sale']].map(function (k) {
      return { label: k[1], attrs: ' data-quick-kind="' + k[0] + '"', current: (sale ? 'sale' : 'rental') === k[0] };
    }), '', 'quick-kind') : '';
    if (sale) return '<section class="tool-section quick" aria-labelledby="quick-title"><h2 id="quick-title">Five answers: homes for sale</h2>' + tabs +
      '<p>Can buyers afford what the homes cost to build? Pick a county, a cost, the homes and the buyers’ income. No project needed.</p>' + global.LabDealQuickSale.view() + '</section>';
    var head = '<section class="tool-section quick" aria-labelledby="quick-title"><h2 id="quick-title">Five answers: rental tax credit deal</h2>' + tabs +
      '<p>Could a rental tax credit deal pencil? Pick a county, a cost and the homes, then add the boost, state credit and gap funding a deal would use. No project needed.</p>';
    if (failed) return head + '<p class="note" role="status">The data did not load (' + esc(failed) + ').</p></section>';
    if (!data) return head + '<p class="note" role="status">Loading the rent limits and pricing…</p></section>';
    var counties = (data.hud.counties || []).slice().sort(function (a, b) { return String(a.county_name || a.name).localeCompare(String(b.county_name || b.name)); });
    var rate = permRate(data.fred, data.assumptions);
    var units = TIERS.reduce(function (s, t) { return s + (q.tiers[t] || 0); }, 0);
    syncCost(units);
    var sc = startCost(units, q.year, data.fred);
    // The result is worked out first so the form can carry it: on a wide screen the cards sit
    // far below the first inputs, and a change should not mean scrolling to see what it did.
    live = '';
    var out = results(units);
    return head + '<div class="quick-cols"><form class="homes" data-action="quick" novalidate>' + live + grp('Where and how much') + '<div class="field-grid">' +
      '<div class="field-wrap"><label class="field">County<select name="quick:county" data-place-picker="Pick a county"><option value="">Pick a county</option>' + counties.map(function (c) {
        return '<option value="' + esc(c.fips) + '"' + (c.fips === q.county ? ' selected' : '') + '>' + esc(c.county_name || c.name) + '</option>';
      }).join('') + '</select></label>' +
      help('county', 'Where the homes will be. The county sets the income limits and the highest rent each home can charge.',
        '<a href="' + esc(data.chfa.meta && data.chfa.meta.source_url || '') + '">' + esc(data.chfa.meta && data.chfa.meta.source || 'CHFA 2026 limits') + '</a>, effective ' + esc(data.chfa.meta && data.chfa.meta.effective_date || '') + '.') + '</div>' +
      (global.LabDealTown ? global.LabDealTown.field({ esc: esc, county: q.county, countyName: countyName(q.county), place: q.place, help: help, render: function () { Shell.render(); } }) : '') +
      '<div class="field-wrap"><label class="field">Total development cost ($)<input name="quick:tdc" type="number" data-money min="0" step="100000" inputmode="numeric" value="' + esc(String(q.tdc)) + '"' + (q.tdcAuto || units > 0 ? ' aria-describedby="quick-tdc-hint"' : '') + '></label>' +
        // A starting value says it is one, with its reason (tool page pattern rule 4, Release 3, 6 Dec 2026).
        (q.tdcAuto ? '<span class="hint" id="quick-tdc-hint">Starting value, not yours: ' + esc(String(Math.round(units))) + ' homes at ' + esc(money(Math.round(sc.perHome / 1000) * 1000)) + ', a typical Colorado tax credit deal’s cost for a ' + esc(String(q.year)) + ' credit year. Half of recent deals, scaled to this size, would cost ' + esc(money(sc.totalLow)) + ' to ' + esc(money(sc.totalHigh)) + '. It follows the homes and the year until you type your budget.</span>'
          : units > 0 ? '<span class="hint" id="quick-tdc-hint">That is ' + esc(money(q.tdc / units)) + ' a home, all costs.</span>' : '') +
        (q.tdcAuto ? '<details class="quick-help" data-quick-fold="tdc-why"' + (folds['tdc-why'] ? ' open' : '') + '><summary>Where does ' + esc(money(Math.round(sc.perHome / 1000) * 1000)) + ' a home come from?</summary>' +
          '<p>It is the middle all-in cost of ' + sc.n + ' Colorado tax credit applications from 2025 and 2026 whose cost is published: ' + esc(money(Math.round(sc.base / 1000) * 1000)) + ' a home. Half of them cost between ' + esc(money(Math.round(sc.baseLow / 1000) * 1000)) + ' and ' + esc(money(Math.round(sc.baseHigh / 1000) * 1000)) + '.' +
          (sc.growth ? ' It is carried to ' + esc(String(q.year)) + ' at the pace of multifamily building material prices, ' + (Math.round(sc.growth.rate * 1000) / 10) + '% a year over the three years to ' + esc(['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][Number(sc.growth.to.slice(5, 7)) - 1] + ' ' + sc.growth.to.slice(0, 4)) + ', so for ' + esc(String(q.year)) + ' half of them would fall between ' + esc(money(Math.round(sc.low / 1000) * 1000)) + ' and ' + esc(money(Math.round(sc.high / 1000) * 1000)) + ' a home.' : '') + '</p>' +
          (function () {
            var per = function (id) { return COST_DEALS.filter(function (d) { return d[0] === id; })[0][2]; };
            var r = COST_RURAL.map(function (c) { return per(c[0]); }), lo = Math.min.apply(null, r), hi = Math.max.apply(null, r);
            return '<p>Western Slope and rural applications in 2026 cost ' + esc(money(Math.round(lo / 1000) * 1000)) + ' to ' + esc(money(Math.round(hi / 1000) * 1000)) + ' a home (' +
              COST_RURAL.map(function (c) { return esc(c[1]); }).join(', ') + '), and a 15-home tribal project at ' + esc(COST_TRIBAL[1]) + ' ' + esc(money(Math.round(per(COST_TRIBAL[0]) / 1000) * 1000)) +
              '. Since 2021 such places have run about 6% below the statewide middle, too few deals to prove a difference, so the starting value is not lowered for them.</p>' +
              // Bedrooms do not move the cost: 40 hand-checked Colorado deal files 2022-26 (HA data/deals bedroom_mix), median a home by
              // average bedrooms; predicting each year 2023-26 from earlier years, per home missed 19%, per bedroom 38%, per room 29%
              // (bedroom_test.py, paul 27 Dec 2026). So the start stays per home whatever the sizes.
              '<p>Smaller homes cost about the same: deals of mostly studios and 1-bedrooms ran $476,000 a home, those of mostly 2-bedrooms or more $463,000. Kitchens, baths, site work and fees cost about the same per home.</p>';
          })() +
          '<p>Why a real deal lands higher or lower:</p><ul>' +
          '<li>Land: bought, donated or leased.</li><li>Size: very small deals have often cost more a home, though the data cannot yet prove by how much.</li><li>Bedrooms: in Colorado deals so far, more bedrooms have not cost clearly more a home (above).</li>' +
          '<li>Building type: townhomes, walk-ups and elevator buildings differ.</li><li>Wages: some public money requires prevailing wages.</li>' +
          '<li>Site work: soils, slopes, water and sewer taps.</li><li>Financing and reserves: loan interest, fees and reserves the lenders require.</li></ul>' +
          '<p>Checked on 52 applications from 2023 to 2026, each predicted only from the years before it: this rule missed a typical deal by about 14%, a little low. The old flat $20,000,000 missed by 30%, almost always too low. 9% or 4%, rehab or new, and place made no clear difference. A real budget beats any estimate; compare with a similar project in Deal summaries.</p>' +
          '<p class="quick-help-src">Sources: COHO deal summaries; <a href="https://www.chfainfo.com/rental-housing/housing-credit/application-narratives-archive">CHFA application narratives</a>, 2025 and 2026; <a href="https://fred.stlouisfed.org/series/WPUIP231120">BLS producer prices, inputs to multifamily construction (WPUIP231120)</a>.</p></details>' : '') +
        help('tdc', 'Everything it takes to build the homes and open the doors: land, construction, design and permits, financing, the developer fee and reserves. Compare with a similar project in Deal summaries. CHFA caps the developer fee inside this total; the cap is quoted below.',
          (rule('developer_fee_limit') ? rule('developer_fee_limit').html : '')) + '</div>' +
      '<fieldset class="field quick-credit"><legend>Credit</legend><label class="radio"><input type="radio" name="quick:credit" value="9"' + (q.credit === '9' ? ' checked' : '') + '> 9% competitive</label>' +
      '<label class="radio"><input type="radio" name="quick:credit" value="4"' + (q.credit === '4' ? ' checked' : '') + '> 4% with bonds</label><p class="hint">' + (q.credit === '4' ? '4% needs tax-exempt bonds. CHFA takes these any time of year; the limit is bond cap.' : '9% is scored against other deals in CHFA application rounds.') + '</p>' +
        '<label class="field">CHFA credit year<select name="quick:year">' + YEARS.map(function (y) { return '<option value="' + y[0] + '"' + (String(q.year) === y[0] ? ' selected' : '') + '>' + esc(y[1]) + '</option>'; }).join('') + '</select>' +
        '<span class="hint">Sets CHFA’s federal and state credit limits per project (QAP 3.L). Starts at 2027, as the full calculator does.</span></label>' +
        help('credit', 'The 9% credit is larger and competitive: CHFA scores applications twice a year and caps each project. The 4% credit is smaller and comes with tax-exempt bonds, which must pay for at least a quarter of the building and land.',
          [rule('credit_cap_federal_9pct'), rule('bond_aggregate_basis_test')].filter(Boolean).map(function (x) { return x.html; }).join('; ')) + '</fieldset></div>' +
      grp('Homes by income') + '<fieldset class="quick-tiers"><legend>Homes by income limit (% of area median income)</legend><div class="tier-grid">' + TIERS.map(function (t) {
        return '<label class="field">' + t + '%<input name="quick:tier:' + t + '" type="number" min="0" step="1" inputmode="numeric" value="' + esc(String(q.tiers[t] || 0)) + '"></label>';
      }).join('') + '</div><p class="note">' + units + ' homes in all.' + (TIERS.every(function (t) { return (q.tiers[t] || 0) === START.tiers[t]; }) ? ' Starting mix, not yours: 15 homes at each of 30, 40, 50 and 60%.' : '') + '</p>' +
      (mk ? '<p class="callout quick-from-market" data-from-market="' + esc(mk.g) + '"><strong>From your market check:</strong> ' + esc(marketWords(mk)) + ', as you set them under Capture rate. <button type="button" class="linklike" data-quick-undo-market="1">Use the starting mix instead</button></p>' : '') +
      (TIERS.every(function (t) { return (q.tiers[t] || 0) === START.tiers[t]; }) ? '<details class="quick-help" data-quick-fold="tiers-why"' + (folds['tiers-why'] ? ' open' : '') + '><summary>Why this mix?</summary><p>An even example that meets the federal test every tax credit rental must pass: here every home is at 60% of area median income or less, more than the 40% the usual election requires. The 60 homes match the full deal calculator’s starting count. Replace the mix with your plan.</p><p class="quick-help-src">Source: <a href="' + IRC + '">26 U.S.C. 42(g)(1)</a>.</p></details>' : '') +
      help('tiers', 'How many homes rent at each income limit, as a percent of the area’s median income. A home at 60% can only go to a household earning 60% or less, and its rent, with utilities, is capped at 30% of that income. Under the usual election at least 40% of the homes must be at 60% or less.',
        '<a href="' + IRC + '">26 U.S.C. 42(g)(1) and 42(g)(2)(A)</a>.') + '</fieldset>' +
      (q.county ? grp('Size, rents and running costs') + basicFields(units) + grp('Fine-tune (optional)', 'quick-grp-opt') + foldedExtras(units) + termsField() : '') + '</form>' +
      '<div class="quick-res"><p class="quick-res-head">Your result</p>' + (function () {
        var nx = nextLink('button-link', 'Next: full pro forma, every line →') ? '<p class="quick-res-next">' + nextLink('button-link', 'Next: full pro forma, every line →') + '</p>' : '';
        nx += saveBlock();
        return out.indexOf(NEXT_SLOT) > -1 ? out.replace(NEXT_SLOT, nx) : nx + out;
      })() + '</div></div>' +
      '<p class="note">Every assumption is listed under Assumptions used. Boost designations are HUD’s ' + esc(String(designations(data, q.county, q.year || START.year).year || '')) + ' lists.</p></section>';
  }

  document.addEventListener('submit', function (ev) {
    var f = ev.target && ev.target.closest && ev.target.closest('[data-quick-save]');
    if (!f) return;
    ev.preventDefault(); saveRun(f); Shell.render();
  });
  document.addEventListener('change', function (ev) {
    var t = ev.target, n = t && t.name;
    if (n && n.indexOf('quick:') === 0) saved = null; // a changed estimate is not the one saved
    if (!n || n.indexOf('quick:') !== 0) return;
    keptAt = Date.now(); // the reader changed the estimate (see MARKET_KEY)
    if (n === 'quick:county') { setCounty(t.value); adopt(q.county, placeLabel()); }
    else if (n === 'quick:place') { q.place = /^08\d{5}$/.test(t.value) ? t.value : ''; adopt(q.place || q.county, placeLabel()); }
    else if (n === 'quick:tdc') { var v = Number(t.value); if (v > 0) { q.tdc = Math.round(v); q.tdcAuto = false; } }
    else if (n === 'quick:year') q.year = YEARS.some(function (y) { return y[0] === t.value; }) ? t.value : START.year;
    else if (n === 'quick:credit') { q.credit = t.value === '4' ? '4' : '9'; q.fedPrice = null; if (q.credit === '4' && q.boost === 'chfa') q.boost = 'auto'; }
    else if (n.indexOf('quick:tier:') === 0) { var k = Number(t.value); if (k >= 0 && isFinite(k)) q.tiers[n.slice(11)] = Math.round(k); }
    else if (n === 'quick:boost') q.boost = t.value;
    else if (n === 'quick:zip') q.zip = String(t.value).replace(/\D/g, '').slice(0, 5);
    else if (n === 'quick:chfaPct') { var c = Number(t.value); if (c > 0 && c <= 30) q.chfaPct = c; }
    else if (n === 'quick:stateOn') q.state.on = !!t.checked;
    else if (n === 'quick:owner') q.owner = t.value === 'nonprofit' ? 'nonprofit' : 'for_profit';
    else if (n === 'quick:psh') q.psh = !!t.checked;
    else if (n === 'quick:statePath') q.state.path = t.value === 'round_two' ? 'round_two' : 'bond_fall';
    else if (n === 'quick:stateStandard') q.state.standard = Math.max(0, Number(t.value) || 0);
    else if (n === 'quick:stateAnnual') q.state.annual = Math.max(0, Number(t.value) || 0);
    else if (n === 'quick:statePrice') { var pr = Number(t.value); q.state.price = pr > 0 ? pr : STATE_PRICE; }
    else if (n === 'quick:fedPrice') { var fp = Number(t.value); q.fedPrice = fp > 0 ? fp : null; }
    else if (n === 'quick:p123mode') q.p123 = { mode: t.value === 'open' ? 'open' : 'pilot', pay: (q.p123 && q.p123.pay) || 'amortizing' };
    else if (n === 'quick:p123pay') q.p123 = { mode: (q.p123 && q.p123.mode) || 'pilot', pay: t.value === 'interest_only' ? 'interest_only' : 'amortizing' };
    else if (n.indexOf('quick:softRate:') === 0) { q.softRate = q.softRate || {}; q.softRate[n.slice(15)] = t.value === '' ? '' : Math.max(0, Number(t.value) || 0); }
    else if (n.indexOf('quick:soft:') === 0) { q.soft = q.soft || {}; q.soft[n.slice(11)] = Math.max(0, Number(t.value) || 0); }
    else if (n.indexOf('quick:wait:') === 0) {
      var wp = n.slice(11).split(':'), wv = String(t.value).trim(), isNum = /^(homes|vacant|waiting)$/.test(wp[1]);
      var val = isNum ? (wv === '' || !(Number(wv) >= 0) ? null : Math.round(Number(wv))) : wv.slice(0, 80);
      q.wait = q.wait || {}; q.wait.comps = q.wait.comps || [];
      if (wp[0] === 'ha') { q.wait.ha = q.wait.ha || {}; q.wait.ha[wp[1]] = val; }
      else { var wi = Number(wp[0].slice(1)); if (wi >= 0 && wi < WAIT_MAX && /^(name|homes|vacant|waiting|date|source)$/.test(wp[1])) { while (q.wait.comps.length <= wi) q.wait.comps.push({}); q.wait.comps[wi][wp[1]] = val; } }
    }
    else if (n === 'quick:mix') q.mix = ['market', '1br', '2br', '3br'].indexOf(t.value) > -1 ? t.value : 'market';
    // A land cost stays as typed, even one that cannot be used: landProblem says why and the estimate waits (audit F2).
    else if (n === 'quick:land') { var ld = String(t.value).trim(); q.land = ld === '' ? null : isFinite(Number(ld)) ? Math.round(Number(ld)) : NaN; }
    else if (n === 'quick:opex') { var ox = Number(t.value); q.opexMonth = ox > 0 && ox !== 450 ? ox : null; }
    else if (n === 'quick:util') q.util = t.value === 'renter' ? 'renter' : 'owner';
    else if (n.indexOf('quick:ua:') === 0) { var ua = String(t.value).trim(); q.ua = q.ua || {}; q.ua[n.slice(9)] = ua === '' || !(Number(ua) >= 0) ? null : Number(ua); }
    else if (n.indexOf('quick:term:') === 0) { var tv = String(t.value).trim(); q.terms = q.terms || {}; q.terms[n.slice(11)] = tv === '' || !(Number(tv) >= 0) ? null : Number(tv); }
    // Redrawn once the click or Tab that left the field has finished, with focus where the reader moved (redraw.js).
    if (global.LabRedraw) global.LabRedraw.after(Shell.render); else Shell.render();
  });

  // Folds stay as the reader left them when the panel re-renders.
  document.addEventListener('toggle', function (ev) {
    var d = ev.target;
    if (d && d.getAttribute && d.getAttribute('data-quick-fold')) folds[d.getAttribute('data-quick-fold')] = d.open;
  }, true);

  document.addEventListener('click', function (ev) {
    var kb = ev.target && ev.target.closest && ev.target.closest('[data-quick-kind]');
    if (kb) { kind = kb.getAttribute('data-quick-kind') === 'sale' ? 'sale' : 'rental'; Shell.render(); return; }
    var j = ev.target && ev.target.closest && ev.target.closest('[data-quick-jump]');
    if (j) {
      var to = j.getAttribute('data-quick-jump') === 'result' ? document.getElementById('quick-result') : document.querySelector('select[name="quick:county"]');
      if (to) { to.scrollIntoView({ block: 'center' }); to.focus({ preventScroll: true }); }
      return;
    }
    if (ev.target && ev.target.closest && ev.target.closest('[data-quick-undo-market]')) { undoMarket(); Shell.render(); return; }
    if (ev.target && ev.target.closest && ev.target.closest('[data-quick-fill]') && lastFill) {
      // Adds exactly what the box named: the state credit switched on and the pilot amount in its gap funding line.
      // Only the sources the box marked Fits, onto whatever is in the folds now: an amount typed since the box was drawn stays.
      if (lastFill.added) {
        if (lastFill.adds.state) q.state.on = true;
        q.soft = q.soft || {};
        Object.keys(lastFill.adds.soft).forEach(function (k) { if (!(q.soft[k] > 0)) q.soft[k] = lastFill.adds.soft[k]; });
      }
      lastFill = null; Shell.render(); return;
    }
    var b = ev.target && ev.target.closest && ev.target.closest('[data-quick-reset]');
    if (!b) return;
    if (b.getAttribute('data-quick-reset') === 'fed') q.fedPrice = null; else q.state.price = STATE_PRICE;
    Shell.render();
  });

  global.LabDealQuick = { view: view, kind: function () { return kind; }, lead: function () { return kind === 'sale' ? null : lastLead; }, build: build, pilotCap: pilotCap, pilotAward: pilotAward, softCtx: softCtx, tranches: tranches, scaledLines: scaledLines, scaledOpex: scaledOpex, splitHomes: splitHomes, marketMix: marketMix, evenGrid: evenGrid, mixShape: mixShape, waitSummary: waitSummary, THIN: THIN, allowanceFor: allowanceFor, sizeTotals: sizeTotals, permRate: permRate, boostFor: boostFor, designations: designations, stateCap: stateCap, stateGone: stateGone, YEARS: YEARS, softCap: softCap, SOFT: SOFT, TIERS: TIERS, START: START,
    place: pagePlace, fullTool: fullTool, handoff: handoff, rentalParams: rentalParams, saleParams: saleParams, landProblem: landProblem, adopt: adopt,
    committedGapCard: committedGapCard,
    _inputs: function () { return data && q.county ? build(q, data, mods()) : null; },
    _state: function () { return q; }, _basicFields: function (units) { return basicFields(units); }, _follow: follow, _data: function (d) { data = d; asked = true; },
    startCost: startCost, costGrowth: costGrowth, COST_DEALS: COST_DEALS, COST_RURAL: COST_RURAL, COST_TRIBAL: COST_TRIBAL,
    _set: function (o) { q = Object.assign(JSON.parse(JSON.stringify(START)), { tdcAuto: false }, o); } };
})(window);
