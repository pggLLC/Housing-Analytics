#!/usr/bin/env node
// data/hna/sdo-household-check.json carries SDO's own county household counts (with the year its forecast
// starts) and the share of homes added over ten profile years that went to resident households (paul
// 18 Dec 2026, "Build all five"). This test re-derives both from the cached SDO files and checks that the
// household series agrees with the one the 10-year count reads (data/hna/projections/<county>.json).
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const check = JSON.parse(read('data/hna/sdo-household-check.json'));
const counties = JSON.parse(read('data/hna/geo-config.json')).counties;

function csvRows(p) {
  const lines = read(p).split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith('id,'));
  const head = lines[start].split(',');
  return lines.slice(start + 1).filter(Boolean).map((l) => {
    const c = l.split(','); const o = {}; head.forEach((h, i) => { o[h] = c[i]; }); return o;
  });
}

// Every county, once.
assert.equal(Object.keys(check.counties).length, 64, 'all 64 counties');
for (const c of counties) assert(check.counties[c.geoid], `${c.geoid} ${c.name} is in the file`);

// Households: SDO's household file, all households and all ages, with Estimate/Projection kept.
const hh = {};
let lastEstimate = 0;
for (const r of csvRows('data/hna/source/dola_household_county.csv')) {
  if (+r.household_type_id !== 0 || +r.age_group_id !== 0 || +r.area_code <= 0) continue;
  const g = '08' + String(+r.area_code).padStart(3, '0');
  (hh[g] = hh[g] || {})[+r.year] = +r.total_households;
  if (String(r.datatype).toLowerCase() === 'estimate') lastEstimate = Math.max(lastEstimate, +r.year);
}
let compared = 0;
for (const [g, rec] of Object.entries(check.counties)) {
  const s = rec.households;
  assert(s && s.years.length === s.values.length, `${g}: one value per year`);
  assert.equal(s.last_estimate_year, lastEstimate, `${g}: forecast starts after SDO's last estimate year`);
  s.years.forEach((y, i) => assert.equal(s.values[i], Math.round(hh[g][y]), `${g} ${y}: matches SDO's file`));
  // The 10-year count reads the same series: the projections file is SDO's own count for every year it has.
  const pj = JSON.parse(read(`data/hna/projections/${g}.json`));
  pj.years.forEach((y, i) => {
    const j = s.years.indexOf(y);
    if (j === -1 || pj.housing_need.household_method[i] !== 'sdo_household_forecast') return;
    assert(Math.abs(pj.housing_need.households_dola[i] - s.values[j]) < 1, `${g} ${y}: projections and SDO's file agree`);
    compared++;
  });
}
assert(compared >= 64 * 20, `only ${compared} county-years compared`);

// New homes: one profile vintage, households added / units added, held in 0..1, null with none added.
const prof = {};
for (const r of csvRows('data/hna/source/dola_profiles_county.csv')) {
  if (+r.countyfips <= 0) continue;
  (prof['08' + String(+r.countyfips).padStart(3, '0')] = prof['08' + String(+r.countyfips).padStart(3, '0')] || {})[+r.year] = r;
}
let shares = 0;
for (const [g, rec] of Object.entries(check.counties)) {
  const n = rec.new_homes;
  assert(n, `${g}: new_homes present`);
  assert.equal(n.to - n.from, 10, `${g}: ten profile years`);
  const a = prof[g][n.from], b = prof[g][n.to];
  const du = b.totalhousingunits - a.totalhousingunits, dh = b.households - a.households;
  assert.equal(n.units_added, Math.round(du), `${g}: units added`);
  assert.equal(n.households_added, Math.round(dh), `${g}: households added`);
  if (du <= 0) { assert.equal(n.resident_share, null, `${g}: no homes added is null, never 0`); continue; }
  assert(Math.abs(n.resident_share - Math.max(0, Math.min(1, dh / du))) < 1e-4, `${g}: share re-derives`);
  shares++;
}
assert(shares >= 60, `only ${shares} shares checked`);

// The measured case: Pitkin added 897 homes and 69 resident households from 2014 to 2024 (8%).
const pit = check.counties['08097'].new_homes;
assert.deepEqual([pit.units_added, pit.households_added], [897, 69], 'Pitkin 2014-2024');
assert(pit.resident_share > 0.07 && pit.resident_share < 0.08, 'Pitkin resident share about 8%');

console.log(`sdo-household-check: 64 counties, ${compared} county-years agree with projections, ${shares} shares re-derived`);
