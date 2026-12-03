#!/usr/bin/env node
/** data/hna/assessor-sales.json keeps its own rules: counts and medians only (no parcel, address,
 * owner or buyer), a median only with enough sales, every county sourced and dated, and every
 * town tied to a county that was built. scripts/hna/build_assessor_sales.py writes it. */

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/hna/assessor-sales.json'), 'utf8'));
const MIN = doc.meta.min_sales_for_median;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const STAT_KEYS = new Set(['n', 'median', 'p25', 'p75', 'why']);
const GROUPS = new Set(['all', 'single_family', 'condo_townhome', 'other', 'market', 'deed_restricted']);

assert.ok(Number.isInteger(MIN) && MIN >= 20, 'a median needs at least 20 sales');
assert.ok(/build_assessor_sales\.py$/.test(doc.meta.builder), 'meta names the builder');

function checkSummary(where, s) {
  for (const [group, st] of Object.entries(s)) {
    assert.ok(GROUPS.has(group), `${where}: unknown group ${group}`);
    for (const k of Object.keys(st)) assert.ok(STAT_KEYS.has(k), `${where} ${group}: only counts and medians are kept, found ${k}`);
    assert.ok(Number.isInteger(st.n) && st.n >= 0, `${where} ${group}: count`);
    if (st.n < MIN) assert.ok(st.median == null && st.why, `${where} ${group}: ${st.n} sales must withhold the median with a reason`);
    else {
      assert.ok(st.median > 0 && st.p25 <= st.median && st.median <= st.p75, `${where} ${group}: quartiles bracket the median`);
      assert.ok(st.p25 >= 25000, `${where} ${group}: sales under $25,000 are left out`);
    }
  }
  assert.ok(s.all, `${where}: has an all-homes summary`);
  if (s.market || s.deed_restricted) assert.strictEqual(s.market.n + s.deed_restricted.n, s.all.n, `${where}: market and deed-restricted add up to all`);
}

const counties = Object.entries(doc.counties);
assert.ok(counties.length > 0, 'at least one county is built');
for (const [fips, c] of counties) {
  assert.match(fips, /^08\d{3}$/, 'county keys are Colorado county FIPS');
  assert.ok(c.source && /^https:\/\//.test(c.source_url), `${c.name}: source and link`);
  assert.ok(ISO.test(c.window.start) && ISO.test(c.window.end) && c.window.start < c.window.end, `${c.name}: dated window`);
  assert.ok(c.window.end <= new Date().toISOString().slice(0, 10), `${c.name}: no sale after today`);
  // Each year of the window holds a like number of sales, or the county's records are not complete for it.
  assert.ok(Array.isArray(c.sales_each_year) && c.sales_each_year.length === 2, `${c.name}: sales in each year of the window`);
  assert.ok(Math.min(...c.sales_each_year) >= 0.5 * Math.max(...c.sales_each_year), `${c.name}: one year holds under half the other's sales`);
  checkSummary(c.name, c.summary);
  if (c.unincorporated) checkSummary(c.name + ' unincorporated', c.unincorporated);
}

for (const [geoid, p] of Object.entries(doc.places)) {
  assert.match(geoid, /^08\d{5}$/, 'place keys are Colorado place GEOIDs');
  assert.ok(doc.counties[p.county_fips], `${p.name}: its county ${p.county_fips} is built`);
  assert.deepStrictEqual(p.window, doc.counties[p.county_fips].window, `${p.name}: same window as its county`);
  checkSummary(p.name, p.summary);
  if (p.county_part) assert.ok(p.county_part.fips === p.county_fips && p.county_part.share_of_people > 0 && p.county_part.share_of_people <= 1, `${p.name}: the county part it covers`);
}

// Every sale is in one town, the unincorporated group, a town whose main county is another (counted, not shown),
// or without a location: never two, never none. A town in more than one county says which part its figure covers.
for (const [fips, c] of counties) {
  const inTowns = Object.values(doc.places).filter(p => p.county_fips === fips).reduce((a, p) => a + p.summary.all.n, 0);
  assert.strictEqual(inTowns + (c.unincorporated ? c.unincorporated.all.n : 0) + c.sales_in_other_county_towns + c.sales_without_location, c.sales,
    `${c.name}: towns, unincorporated, other counties' towns and unlocated add up to all sales`);
}

// Nothing that names a home or a person.
const text = JSON.stringify(doc);
for (const bad of ['owner', 'grantee', 'grantor', 'situs', 'parcel_id', 'address']) {
  assert.ok(!new RegExp('"' + bad, 'i').test(text), `no ${bad} field is written`);
}

// Aspen, the case that asked for this (paul, 2 Dec 2026): the Assessor marks deed-restricted homes,
// and they sell far below market homes.
const aspen = doc.places['0803620'];
if (aspen) {
  assert.ok(aspen.summary.deed_restricted && aspen.summary.market, 'Aspen splits deed-restricted from market sales');
  if (aspen.summary.deed_restricted.median != null) assert.ok(aspen.summary.deed_restricted.median < aspen.summary.market.median / 4, 'Aspen deed-restricted sales sit far below market sales');
}

console.log(`assessor-sales: PASS (${counties.length} counties, ${Object.keys(doc.places).length} places)`);
