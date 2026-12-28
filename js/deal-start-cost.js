/**
 * js/deal-start-cost.js: the Deal Calculator's starting total development cost, for pages that do not load the
 * quick estimate (hub/deal-quick.js). The rule, its application list and its growth index are copied from
 * hub/deal-quick.js word for word, and test/deal-start-cost.test.js fails if the two ever differ, so the full
 * calculator and the quick estimate start from the same figure (deal calculator deep dive stage 1, paul "build
 * stage 1", 28 Dec 2026; Methods #m-quick-cost). The full calculator used to start at a flat, invented $20,000,000.
 */
(function (global) {
  'use strict';
  var DEFAULT_YEAR = '2027';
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
  // Project size (paul, 28 Dec 2026: "per home breaks down below a certain number"; picked "Both: market homes +
  // small-project cost"). A fixed part plus a part a home, fit on the 70 hand-read Colorado applications and deal files
  // of 2021-26, each as a share of its year's median: cost a home / median = 0.920 + 5.32 / homes (fixed part t 2.2).
  // Those of 30 homes or fewer ran 18% above their year (4), 31 to 45 homes 5% above (8), larger ones level.
  // Predicting each from the other 69, the shape cut the lean on deals of 40 homes or fewer from -15.6% to -9.1%, with
  // no smaller typical miss (16.5% vs 15.6%): it corrects a lean, not the scatter. Held at 15 homes, the smallest record.
  // 60 homes, the deals' middle size, is the median itself.
  var COST_SIZE = { perHome: 0.920, fixed: 5.32, ref: 60, floor: 15 };
  // Building type (paul, 28 Dec 2026, tapped "Add podium at +12%"). The 70 records hand-coded by type: podium, wrap
  // around a garage, concrete, steel or mass timber (13) ran about 12% a home above wood-frame elevator buildings of the
  // same size (bootstrap 90% range +3% to +23%; deal files +16%, narratives +13%). Predicting each year from earlier
  // years, the lean on those deals fell from -11.4% to -4.3%. Walk-ups, townhomes and renovations crossed zero and made
  // that test worse, so they have no step. HUD's 2024 unit TDC limits put elevator 7-10% over walk-up (a ratio check).
  var COST_KIND = { podium: 1.12 };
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
  // The starting cost for this many homes and this credit year. An earlier step for deals of 40 homes or fewer
  // (+17.5%) was dropped because its cutoff was found by looking, and a power curve (homes^b) did not hold out of
  // sample (Statistics 27 Dec 2026); the fixed-plus-a-home shape above has no cutoff.
  function sizeFactor(units) {
    var n = Math.max(COST_SIZE.floor, Number(units) || COST_SIZE.ref);
    return (COST_SIZE.perHome + COST_SIZE.fixed / n) / (COST_SIZE.perHome + COST_SIZE.fixed / COST_SIZE.ref);
  }
  function startCost(units, year, fred, kind) {
    var per = COST_DEALS.map(function (d) { return d[2]; }), g = costGrowth(fred);
    var yrs = Math.max(0, Number(year || DEFAULT_YEAR) - COST_FROM), size = sizeFactor(units), type = COST_KIND[kind] || 1, k = (g ? Math.pow(1 + g.rate, yrs) : 1) * size * type;
    var perHome = quantile(per, 0.5) * k, low = quantile(per, 0.25) * k, high = quantile(per, 0.75) * k;
    var tot = function (v) { return units > 0 ? Math.round(units * v / 100000) * 100000 : null; };
    return { perHome: perHome, total: tot(perHome), low: low, high: high, totalLow: tot(low), totalHigh: tot(high),
      base: quantile(per, 0.5), baseLow: quantile(per, 0.25), baseHigh: quantile(per, 0.75), n: per.length, growth: g, years: yrs, size: size, kind: COST_KIND[kind] ? kind : null, type: type };
  }

  var api = { startCost: startCost, costGrowth: costGrowth, sizeFactor: sizeFactor, COST_SIZE: COST_SIZE, COST_KIND: COST_KIND, COST_DEALS: COST_DEALS, COST_RURAL: COST_RURAL, COST_TRIBAL: COST_TRIBAL, COST_FROM: COST_FROM, COST_INDEX: COST_INDEX, DEFAULT_YEAR: DEFAULT_YEAR };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.DealStartCost = api;
})(typeof window !== 'undefined' ? window : globalThis);
