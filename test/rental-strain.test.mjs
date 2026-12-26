// data/hna/rental-strain.json (scripts/hna/build_rental_strain.py): where few rentals were built and renters show strain,
// the 10-year count lifts growth's renter share to a reference share; the town split shows a blend beside the count.
// Each flag is re-derived here from the stored measures, so a flag the rule does not support, or a missed one, fails.
import fs from 'node:fs';
import assert from 'node:assert/strict';

const d = JSON.parse(fs.readFileSync(new URL('../data/hna/rental-strain.json', import.meta.url)));
const METRO = new Set(['08001', '08005', '08013', '08014', '08031', '08035', '08041', '08059', '08069', '08123']);
const share = (v) => v == null || (typeof v === 'number' && v >= 0 && v <= 1);
assert.equal(Object.keys(d.counties).length, 64, 'every Colorado county');
for (const [f, c] of Object.entries(d.counties)) {
  assert.match(f, /^08\d{3}$/);
  assert.ok(share(c.new_rental_share) && share(c.rental_vacancy_2024) && share(c.crowding_2024), f + ' shares in 0-1');
}
// The rural reference share is the pooled share of the non-metro counties' new homes.
let r = 0, o = 0;
for (const [f, c] of Object.entries(d.counties)) if (!METRO.has(f)) { r += c.renter_homes_built_2010_on; o += c.owner_homes_built_2010_on; }
assert.equal(d.meta.colorado_outside_metro_new_rental_share, Math.round(r / (r + o) * 1e4) / 1e4, 'rural reference share');

// No Census sentinel survives as a figure (Codex P1 on #3491): rents, incomes, counts and ratios here are never negative,
// except the rent-versus-income gap, which is a difference of two ratios and stays within a plausible band.
const walk = (o, path) => { for (const [k, v] of Object.entries(o || {})) {
  if (typeof v === 'number') assert.ok(k === 'rent_vs_income_2014_2024' ? Math.abs(v) < 5 : v >= 0, path + '.' + k + ' is a sentinel or out of range: ' + v);
  else if (v && typeof v === 'object') walk(v, path + '.' + k); } };
walk(d.counties, 'counties'); walk(d.places, 'places');
// Roxborough Park's rent gap was a sentinel (11211): withheld now, with a reason, and no longer flagged.
assert.equal(d.places['0866197'].rent_vs_income_2014_2024, null);
assert.match(d.places['0866197'].unavailable.rent_vs_income_2014_2024, /withheld/);
assert.ok(!d.meta.flagged.includes('0866197'), 'Roxborough Park is not flagged on a withheld figure');
// Towns in more than one county get no town split (Codex P2 on #3491).
const cross = JSON.parse(fs.readFileSync(new URL('../data/hna/cross-county-places.json', import.meta.url))).places;
let crossSeen = 0;
for (const g of Object.keys(cross)) { const t = d.places[g] && d.places[g].town_split; if (!t) continue; crossSeen++;
  assert.ok(t.household_share_2020 === null && t.blend === null && /more than one county/.test(t.unavailable), g + ' spans counties: town split withheld'); }
assert.ok(crossSeen >= 10, 'non-vacuous: ' + crossSeen + ' cross-county towns checked');

// Coterminous city-counties take all of their county's growth (Codex P2 on #3491: matching SDO vintages).
for (const g of ['0820000', '0809280']) assert.deepEqual([d.places[g].town_split.household_share_2020, d.places[g].town_split.growth_share_2010_2024], [1, 1], g + ' is its county');
// Renamed places join their 2010 code (Codex P2 on #3491): Castle Pines city was Castle Pines North city in 2010.
assert.ok(d.places['0812387'].households_2010 >= 2000 && d.places['0812387'].strain, 'Castle Pines city joins its 2010 code and is in the universe');
// ACS 2010-2014 already uses the new codes (changed November 2010), so its 2014 figures join directly.
assert.ok(d.places['0812387'].crowding_2014 != null && d.places['0812387'].rent_vs_income_2014_2024 != null, 'Castle Pines city keeps its own 2010-2014 figures');
// A withheld cell never becomes a zero: year-built and crowding sums are whole or null, with a reason.
for (const [g, p] of Object.entries(d.places)) {
  if (p.renter_homes_built_2010_on == null || p.owner_homes_built_2010_on == null) assert.ok(p.new_rental_share == null && /withheld/.test((p.unavailable || {}).homes_built_2010_on || ''), g + ' withheld year built');
}

let tested = 0, flagged = [];
for (const [g, p] of Object.entries(d.places)) {
  assert.match(g, /^08\d{5}$/);
  if (p.town_split) {
    const t = p.town_split;
    assert.ok(share(t.household_share_2020), g + ' household share');
    if (t.growth_share_2010_2024 != null) {
      assert.ok(t.growth_share_2010_2024 >= 0, g + ' growth share never negative');
      assert.ok(Math.abs(t.blend - (t.household_share_2020 + t.growth_share_2010_2024) / 2) < 2e-4, g + ' blend is the mean');
    } else assert.equal(t.blend, null, g + ' no blend without a growth share');
  }
  if (p.households_2010 < 2000) { assert.equal(p.strain, undefined, g + ' small towns are left out'); continue; }
  const c = d.counties[p.county];
  if (!p.strain) continue;
  tested++;
  const signs = [];
  if (p.rent_vs_income_2014_2024 != null && p.rent_vs_income_2014_2024 >= 0.10) signs.push('rents_outran_incomes');
  if (p.rental_vacancy_2024 != null && p.rental_vacancy_2024 < 0.03) signs.push('low_rental_vacancy');
  const up = p.crowding_2014 == null || p.crowding_2024 == null ? null : p.crowding_2024 - p.crowding_2014;
  if (up != null && up >= 0.01 - 1e-9) signs.push('more_crowding');
  assert.deepEqual(p.strain.signs, signs, g + ' signs');
  const low = p.rental_building != null && c && c.rental_building != null && p.rental_building <= 0.5 * c.rental_building;
  const want = Boolean(low && (signs.length >= 2 || (up != null && up >= 0.02 - 1e-9)));
  assert.equal(p.strain.flagged, want, g + ' flag follows the rule');
  if (want) {
    flagged.push(g);
    const ref = c.new_rental_share != null && c.new_rental_share >= 0.15 ? [c.new_rental_share, 'county'] : [d.meta.colorado_outside_metro_new_rental_share, 'colorado_outside_metro'];
    assert.deepEqual([p.strain.reference_share, p.strain.reference_basis], ref, g + ' reference share');
  } else assert.equal(p.strain.reference_share, null, g + ' no reference unless flagged');
}
assert.deepEqual(flagged.sort(), d.meta.flagged, 'meta lists the flagged towns');
// The towns the backtest named: Fruita (supply-starved), Estes Park (crowding alone), Fort Morgan (rural reference share).
for (const g of ['0828745', '0825115', '0827810']) assert.ok(d.meta.flagged.includes(g), g + ' is flagged');
assert.equal(d.places['0827810'].strain.reference_basis, 'colorado_outside_metro');
assert.ok(!d.meta.flagged.includes('0831660') && !d.meta.flagged.includes('0822035'), 'Grand Junction and Durango built rentals: not flagged');
assert.ok(tested >= 90, 'non-vacuous: ' + tested + ' towns tested');
console.log('rental-strain: PASS (' + tested + ' towns, ' + flagged.length + ' flagged)');
