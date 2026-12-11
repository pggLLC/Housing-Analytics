#!/usr/bin/env node
// test/chas-affordable-available.test.js
//
// data/hna/chas_affordable_available.json is HUD CHAS Tables 15C and 14B
// reduced to renter homes that are affordable AND available to each income
// group (scripts/hna/build_chas_affordable_available.py). This recomputes
// every record from the committed Colorado extracts, independently of the
// builder, with each shortfall's approximate margin from HUD's cell margins,
// and checks the file covers the site's geographies.

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'hna', 'chas_affordable_available.json'), 'utf8'));
const vintageDir = data.meta.source_extracts;
assert(/^data\/hna\/source\/chas\/\d{4}thru\d{4}\/$/.test(vintageDir), 'meta.source_extracts names the extract folder');
const [from, to] = /(\d{4})thru(\d{4})/.exec(vintageDir).slice(1);
assert.equal(data.meta.vintage, `${from}-${to}`, 'meta.vintage matches the extract folder');

function readCsv(file, prefix) {
  const lines = fs.readFileSync(path.join(ROOT, vintageDir, file), 'utf8').trim().split('\n');
  const split = (line) => line.match(/("[^"]*"|[^,]*)(,|$)/g).map((c) => c.replace(/,$/, '').replace(/^"|"$/g, ''));
  const header = split(lines[0]);
  const out = new Map();
  for (const line of lines.slice(1)) {
    const cells = split(line);
    const row = Object.fromEntries(header.map((h, i) => [h, cells[i]]));
    assert.equal(row.source, `${from}thru${to}`, `${file}: every row is the folder's vintage`);
    assert.equal(row.st, '08', `${file}: Colorado rows only`);
    const est = {}, moe = {};
    for (const h of header) if (h.startsWith(`${prefix}_est`)) est[Number(h.slice(prefix.length + 4))] = Number(row[h]);
    for (const h of header) if (h.startsWith(`${prefix}_moe`)) moe[Number(h.slice(prefix.length + 4))] = Number(row[h]);
    est.moe = moe;
    out.set(row.geoid.split('US')[1], est);
  }
  return out;
}

// Layout (see the builder's docstring): rent blocks × income subtotals.
const RENT_BLOCKS = [4, 25, 46, 67];
const INCOME = [1, 5, 9, 13, 17];
const VACANT = [4, 8, 12, 16];
const TIERS = { 30: 1, 50: 2, 80: 3 };

// Renter households by income come from Table 7 (every renter household,
// including those in homes Table 15C does not split by rent).
const T7_RENTER_INCOME = [109, 130, 151, 172, 193];

function expected(t15, t14, t7) {
  const occ = RENT_BLOCKS.map((b) => INCOME.map((o) => t15[b + o]));
  const vac = VACANT.map((b) => t14[b]);
  const households = T7_RENTER_INCOME.map((c) => t7[c]);
  const out = {};
  let worst = 0, worstMoe = null;
  for (const [tier, k] of Object.entries(TIERS)) {
    let hh = 0; let rented = 0; let v = 0;
    for (let i = 0; i < k; i++) hh += households[i];
    for (let r = 0; r < k; r++) for (let i = 0; i < k; i++) rented += occ[r][i];
    for (let r = 0; r < k; r++) v += vac[r];
    // The approximate 90% margin of households minus homes: the group's renters in homes priced above the tier,
    // every home not split by rent, and the vacant homes at the tier, combined as the square root of the sum of
    // squared margins.
    const parts = [t15.moe[2]];
    for (let r = k; r < RENT_BLOCKS.length; r++) for (let i = 0; i < k; i++) parts.push(t15.moe[RENT_BLOCKS[r] + INCOME[i]]);
    for (let r = 0; r < k; r++) parts.push(t14.moe[VACANT[r]]);
    const moe = Math.round(Math.sqrt(parts.reduce((s, m) => s + m * m, 0)));
    // A wider tier never shows fewer homes short than a tier inside it; its margin is the tier that sets it.
    if (hh - rented - v > worst) { worst = hh - rented - v; worstMoe = moe; }
    out[tier] = { renter_households: hh, occupied_by_group: rented, vacant_for_rent: v,
      affordable_available_homes: rented + v, households_minus_available: hh - rented - v,
      homes_short: Math.max(0, hh - rented - v), homes_short_nested: worst,
      homes_short_moe_90: moe, homes_short_nested_moe_90: worstMoe == null ? moe : worstMoe };
  }
  return out;
}

const aliases = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'hna', 'place-phantom-aliases.json'), 'utf8')).aliases;
let checked = 0;
for (const [level, sum, records] of [['county', '050', data.counties], ['place', '160', data.places]]) {
  const t15 = readCsv(`${level}-${sum}-Table15C.csv`, 'T15C');
  const t14 = readCsv(`${level}-${sum}-Table14B.csv`, 'T14B');
  const t7 = readCsv(`${level}-${sum}-Table7.csv`, 'T7');
  // A record filed under the site's GEOID names the CHAS GEOID it came from.
  const chasId = (geoid, rec) => rec.chas_geoid || geoid;
  assert.deepEqual(Object.entries(records).map(([g, r]) => chasId(g, r)).sort(), [...t15.keys()].sort(), `${level}: one record per extract row`);
  for (const [geoid, rec] of Object.entries(records)) {
    if (rec.chas_geoid) assert.equal(aliases[rec.chas_geoid], geoid, `${level} ${geoid}: refiled only through place-phantom-aliases.json`);
    const id = chasId(geoid, rec);
    // Table 7's renter total is Table 15C's renter-home total (one household per occupied home).
    assert(Math.abs(t7.get(id)[108] - t15.get(id)[1]) <= 25, `${level} ${geoid}: Table 7 renters match Table 15C renter homes`);
    const want = expected(t15.get(id), t14.get(id), t7.get(id));
    for (const tier of Object.keys(TIERS)) {
      const got = rec.tiers[tier];
      for (const k of Object.keys(want[tier])) assert.equal(got[k], want[tier][k], `${level} ${geoid} ≤${tier}% ${k}`);
      if (got.renter_households > 0) {
        // Rounded to one decimal (Python rounds halves to even, so allow the half).
        const per100 = 100 * got.affordable_available_homes / got.renter_households;
        assert(Math.abs(got.homes_per_100_households - per100) <= 0.0500001, `${level} ${geoid} ≤${tier}% per 100`);
      } else {
        assert.equal(got.homes_per_100_households, null, `${level} ${geoid} ≤${tier}% per 100 is null, never 0, with no households`);
      }
    }
    // Who rents each rent tier (the band chart's "who rents" line): each cell
    // is Table 15C's or 14B's own, and the nested cells add up to the tiers.
    const RENT = ['le30', '30to50', '50to80', 'over80'], INC = ['le30', '30to50', '50to80', '80to100', 'over100'];
    const t15r = t15.get(id), t14r = t14.get(id);
    RENT.forEach((rk, r) => {
      const cell = rec.homes_by_rent && rec.homes_by_rent[rk];
      assert(cell, `${level} ${geoid}: homes_by_rent ${rk}`);
      INC.forEach((ik, i) => assert.equal(cell.rented_by[ik], t15r[[4, 25, 46, 67][r] + [1, 5, 9, 13, 17][i]], `${level} ${geoid} rent ${rk} rented by ${ik}`));
      assert.equal(cell.vacant_for_rent, t14r[[4, 8, 12, 16][r]], `${level} ${geoid} rent ${rk} vacant`);
    });
    for (const [tier, k] of Object.entries(TIERS)) {
      let occ = 0, vac = 0;
      for (let r = 0; r < k; r++) { vac += rec.homes_by_rent[RENT[r]].vacant_for_rent; for (let i = 0; i < k; i++) occ += rec.homes_by_rent[RENT[r]].rented_by[INC[i]]; }
      assert.equal(occ, rec.tiers[tier].occupied_by_group, `${level} ${geoid} ≤${tier}%: homes_by_rent adds up to occupied_by_group`);
      assert.equal(vac, rec.tiers[tier].vacant_for_rent, `${level} ${geoid} ≤${tier}%: homes_by_rent adds up to vacant_for_rent`);
    }
    checked++;
  }
}

// Statewide counts are the sum of the 64 counties; its shortfalls follow
// from those totals (checked in test/homepage-claims.test.js).
assert.equal(Object.keys(data.counties).length, 64, 'all 64 counties');
for (const tier of Object.keys(TIERS)) {
  for (const k of ['renter_households', 'affordable_available_homes']) {
    const total = Object.values(data.counties).reduce((s, r) => s + r.tiers[tier][k], 0);
    assert.equal(data.statewide.tiers[tier][k], total, `statewide ≤${tier}% ${k} is the county sum`);
  }
}

// Statewide margins combine the counties' margins the same way.
for (const tier of Object.keys(TIERS)) {
  const want = Math.round(Math.sqrt(Object.values(data.counties).reduce((s, r) => s + r.tiers[tier].homes_short_moe_90 ** 2, 0)));
  assert.equal(data.statewide.tiers[tier].homes_short_moe_90, want, `statewide ≤${tier}% margin combines the counties'`);
}
// One worked case a reviewer can follow by hand (lab place page, paul 3 Dec 2026): Aspen at or below 80% is 380
// homes short, with an approximate margin of 234 (HUD CHAS 2019-2023; was 305 and 224 on 2018-2022).
assert.equal(data.places['0803620'].tiers['80'].homes_short_nested, 380, 'Aspen ≤80% homes short');
assert.equal(data.places['0803620'].tiers['80'].homes_short_moe_90, 234, 'Aspen ≤80% margin');
assert(/approximate 90% margin/.test(data.meta.margins || ''), 'meta.margins says the margin is approximate');

// Every county, place and CDP the site offers has a record.
const geo = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'hna', 'geo-config.json'), 'utf8'));
for (const c of geo.counties) assert(data.counties[c.geoid], `county ${c.geoid} has a record`);
for (const p of [...geo.places, ...geo.cdps]) assert(data.places[p.geoid], `place ${p.geoid} (${p.label || p.name}) has a record`);

assert(checked >= 546, `scan checked every record (${checked})`);
console.log(`chas-affordable-available: PASS (${checked} records)`);
