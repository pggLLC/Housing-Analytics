'use strict';
// Rent check matched by bedrooms, gross to gross (COHO methods review, item 3).
// The Census median gross rent by bedrooms (B25031) per tract, county and
// town, and the engine that sets each size against CHFA's maximum gross rent
// for the same size.
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const E = require('../js/market-analysis-scoring.js');
const data = require('../data/market/acs_rent_by_bedrooms_co.json');
const config = require('../data/hna/geo-config.json');
const limits = require('../data/chfa-income-rent-limits-2026.json');
let checks = 0;
const ok = (cond, msg) => { assert(cond, msg); checks++; };

// ---- 1. the published file ----
ok(data.meta.table === 'B25031', 'table is B25031');
ok(/^https:\/\/www2\.census\.gov\/.+acsdt5y2024-b25031\.dat$/.test(data.meta.source_url), 'official summary file');
ok(Object.keys(data.counties).length === 64, 'every county');
ok(Object.keys(data.places).length === config.places.length + config.cdps.length, 'every town and CDP');
ok(Object.keys(data.tracts).length >= 1400, 'every tract');
const KEYS = ['all', '0br', '1br', '2br', '3br', '4br', '5plus'];
let published = 0, open = 0;
for (const bucket of ['tracts', 'counties', 'places']) {
  for (const [geoid, rec] of Object.entries(data[bucket])) {
    if (bucket === 'tracts') ok(/^08\d{9}$/.test(geoid), geoid + ' is a Colorado tract');
    for (const k of KEYS) {
      const v = rec.median_gross_rent[k], m = rec.moe[k];
      ok(v === null || (Number.isInteger(v) && v > 0), geoid + ' ' + k + ' is a published median or null, never 0');
      if (v === null) ok(m === null, geoid + ' ' + k + ' has no margin without a median');
      if (v !== null) published++;
    }
    for (const [k, side] of Object.entries(rec.open_ended || {})) {
      const v = rec.median_gross_rent[k];
      ok((side === 'above' && v === 3501) || (side === 'below' && v === 99), geoid + ' ' + k + ' open edge keeps the published edge');
      ok(rec.moe[k] === null, geoid + ' ' + k + ' open edge has no margin');
      open++;
    }
  }
}
ok(published > 5000 && open > 0, 'most sizes are published and top-coded medians are marked');
// End to end on the committed file (Codex P2, HA #3398): a published 100- median keeps its flag through both helpers.
const lowTract = Object.keys(data.tracts).find((g) => Object.values(data.tracts[g].open_ended || {}).includes('below'));
if (lowTract) {
  const br = Object.keys(data.tracts[lowTract].open_ended).find((k) => data.tracts[lowTract].open_ended[k] === 'below');
  const area1 = E.areaRentsByBedroom(data.tracts, [lowTract]);
  ok(area1[br].openBelow === 1, lowTract + ' ' + br + ' 100- flag survives the area mean');
  const lim = limits.counties.find((c) => c.fips === lowTract.slice(0, 5));
  const row = E.scoreRentPressureByBedroom(area1, lim, 60).shown.find((x) => x.br === br);
  if (row) ok(row.openBelow, lowTract + ' ' + br + ' 100- flag survives the score');
}

// ---- 2. the builder reads the Census codes ----
{
  const script = `
import sys, json
sys.path.insert(0, ${JSON.stringify(path.join(__dirname, '..', 'scripts', 'market'))})
from build_acs_rent_by_bedrooms import rents
row = {'GEO_ID': 'x', 'B25031_E001': '1061', 'B25031_M001': '101', 'B25031_E002': '-666666666', 'B25031_M002': '-222222222',
       'B25031_E003': '856', 'B25031_M003': '241', 'B25031_E004': '3501', 'B25031_M004': '-333333333',
       'B25031_E005': '99', 'B25031_M005': '-333333333', 'B25031_E006': '', 'B25031_M006': '', 'B25031_E007': '1500', 'B25031_M007': '-555555555'}
print(json.dumps(rents(row)))`;
  const r = spawnSync('python3', ['-c', script], { encoding: 'utf8' });
  ok(r.status === 0, 'builder runs: ' + r.stderr);
  const [median, moe, openEnded] = JSON.parse(r.stdout);
  ok(median['0br'] === null && moe['0br'] === null, 'a median the Census did not publish is null');
  ok(median['1br'] === 856 && moe['1br'] === 241, 'a published median and margin are kept');
  ok(median['2br'] === 3501 && openEnded['2br'] === 'above' && moe['2br'] === null, '3,500+ is kept as its edge and marked');
  ok(median['3br'] === 99 && openEnded['3br'] === 'below', '100- is kept as its edge and marked');
  ok(median['4br'] === null, 'an empty cell is null');
  ok(median['5plus'] === 1500 && moe['5plus'] === null, 'a coded margin is null, not a negative number');
}

// ---- 3. the area's rent for each size ----
const idx = {
  a: { median_gross_rent: { '1br': 1000, '2br': 1400 }, moe: { '1br': 100, '2br': 300 } },
  b: { median_gross_rent: { '1br': 1200, '2br': null }, moe: { '1br': 100, '2br': null } },
  c: { median_gross_rent: { '1br': 3501 }, moe: { '1br': null }, open_ended: { '1br': 'above' } }
};
{
  const r = E.areaRentsByBedroom(idx, ['a', { geoid: 'b' }]);
  ok(r['1br'].value === 1100 && r['1br'].tracts === 2, 'mean of the published tract medians');
  ok(r['1br'].moe === Math.round(Math.sqrt(100 * 100 + 100 * 100) / 2), 'margin of the mean');
  ok(r['2br'].value === 1400 && r['2br'].tracts === 1 && r['2br'].missing === 1, 'a tract with no median for a size is left out and counted');
  ok(r['0br'].value === null && r['0br'].tracts === 0, 'a size no tract publishes has no rent');
  const top = E.areaRentsByBedroom(idx, ['a', 'c']);
  ok(top['1br'].openAbove === 1 && top['1br'].moe === null, 'a top-coded tract is counted and the margin is unknown');
  const low = E.areaRentsByBedroom({ d: { median_gross_rent: { '2br': 99 }, moe: { '2br': null }, open_ended: { '2br': 'below' } } }, ['d']);
  ok(low['2br'].openBelow === 1 && low['2br'].openAbove === 0, 'a bottom-coded tract is counted as below, not above');
}

// ---- 4. the check: each size against CHFA's limit for the same size ----
const rec = { regular_tiers: {
  60: { max_rents: { '0br': 1000, '1br': 1100, '2br': 1300, '3br': 1500, '4br': 1700 } },
  50: { max_rents: { '0br': 800, '1br': 900, '2br': 1100, '3br': 1250, '4br': 1400 } } } };
const area = { '0br': { value: 2000, moe: 50 }, '1br': { value: 1100, moe: 100 }, '2br': { value: 1950, moe: 100 },
  '3br': { value: 1500, moe: 100 }, '4br': { value: 900, moe: 100 } };
{
  const s = E.scoreRentPressureByBedroom(area, rec, 60);
  ok(!s.unavailable && s.basis === 'bedroom_matched_gross', 'available, bedroom matched');
  const two = s.sizes.find((x) => x.br === '2br');
  ok(two.chfaMax === 1300 && Math.abs(two.ratio - 1.5) < 1e-9, 'two bedrooms set against the two-bedroom limit');
  ok(s.sizes.map((x) => x.br).join() === E.RENT_MATCH_BEDROOMS.join(), 'the scored sizes are the matched sizes');
  ok(Math.abs(s.ratio - (1 + 1.5 + 1) / 3) < 1e-9, 'the ratio is the mean of the scored sizes');
  ok(s.score === Math.round(((1 + 1.5 + 1) / 3 - 0.70) / 0.80 * 100), 'the score keeps the 0.70 to 1.50 scale');
  ok(s.shown.length === 5 && s.shown.filter((x) => !x.scored).map((x) => x.br).join() === '0br,4br', 'studios and four bedrooms are shown, not scored');
  ok(!s.wideMargin, 'narrow margins are not flagged');
  const lower = E.scoreRentPressureByBedroom(area, rec, 50);
  ok(lower.sizes.find((x) => x.br === '2br').chfaMax === 1100 && lower.ratio > s.ratio, 'the tier picks its own limits');
  const wide = E.scoreRentPressureByBedroom(Object.assign({}, area, { '2br': { value: 1950, moe: 900 } }), rec, 60);
  ok(wide.wideMargin && wide.sizes.find((x) => x.br === '2br').wide, 'a margin over ' + E.RENT_WIDE_MARGIN * 100 + '% of the median is flagged');
  const topCoded = E.scoreRentPressureByBedroom(Object.assign({}, area, { '2br': { value: 1950, moe: null, openAbove: 2 } }), rec, 60);
  ok(!topCoded.wideMargin && topCoded.sizes.find((x) => x.br === '2br').openAbove, 'a margin unknown only from a 3,500+ tract is flagged as top-coded, not wide');
  const bottom = E.scoreRentPressureByBedroom(Object.assign({}, area, { '2br': { value: 99, moe: null, openBelow: 1 } }), rec, 60);
  ok(!bottom.wideMargin && bottom.sizes.find((x) => x.br === '2br').openBelow && !bottom.sizes.find((x) => x.br === '2br').openAbove, 'a margin unknown only from a 100- tract is flagged as bottom-coded, not wide');
  const unknown = E.scoreRentPressureByBedroom(Object.assign({}, area, { '2br': { value: 1950, moe: null, openAbove: 0 } }), rec, 60);
  ok(unknown.wideMargin, 'an otherwise unknown margin is wide');
  const some = E.scoreRentPressureByBedroom({ '2br': { value: 1300, moe: 100 } }, rec, 60);
  ok(some.sizes.length === 1 && Math.abs(some.ratio - 1) < 1e-9, 'a size with no rent drops out of the mean, not counted as 0');
  const none = E.scoreRentPressureByBedroom({ '0br': { value: 1500, moe: 10 } }, rec, 60);
  ok(none.unavailable && none.score === null && none.reason === 'no_bedroom_rents', 'no matched size: not available, no score');
  const noLimits = E.scoreRentPressureByBedroom(area, null, 60);
  ok(noLimits.unavailable && noLimits.reason === 'no_chfa_limits', 'no CHFA limits: not available');
}

// ---- 5. against the real files: gross rent to CHFA gross rent ----
{
  const county = limits.counties.find((c) => c.fips === '08031');
  const tracts = Object.keys(data.tracts).filter((g) => g.startsWith('08031'));
  const s = E.scoreRentPressureByBedroom(E.areaRentsByBedroom(data.tracts, tracts), county, 60);
  ok(!s.unavailable && s.sizes.length === 3, 'Denver tracts give all three matched sizes');
  s.sizes.forEach((x) => ok(x.chfaMax === county.regular_tiers['60'].max_rents[x.br], x.br + ' uses CHFA 60% for ' + x.br));
}

console.log('acs-rent-by-bedrooms: ' + checks + ' checks pass');
