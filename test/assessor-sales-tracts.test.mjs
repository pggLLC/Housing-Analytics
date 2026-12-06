#!/usr/bin/env node
/** data/hna/assessor-sales-tracts.json is data/hna/assessor-sales.json's recorded home sales counted by Census tract,
 * for the buyer market area (rent or own, paul 4 Dec 2026). It keeps the same rules: counts and medians only, a median
 * and the price steps only with enough sales. Every county's tracts add back to that county's sales, and the median and
 * steps agree with each other. scripts/hna/build_assessor_sales.py writes both files from one read. */

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sales = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/hna/assessor-sales.json'), 'utf8'));
const doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/hna/assessor-sales-tracts.json'), 'utf8'));
const tractIds = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/market/tract_boundaries_co.geojson'), 'utf8'))
  .features.map((f) => f.properties.GEOID));
const MIN = doc.meta.min_sales_for_median;
const EDGES = doc.meta.price_edges;
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };

ok(MIN === sales.meta.min_sales_for_median, 'the same sales floor as the town and county figures');
ok(/build_assessor_sales\.py$/.test(doc.meta.builder), 'meta names the builder');
ok(Array.isArray(EDGES) && EDGES.length > 10 && EDGES.every((e, i) => Number.isInteger(e) && (i === 0 || e > EDGES[i - 1])), 'price steps rise');
ok(JSON.stringify(doc.meta.not_yet) === JSON.stringify(sales.meta.not_yet), 'the same counties are not built yet, with the same reasons');

// Every built county has tract counts, and they add back to its sales.
ok(JSON.stringify(Object.keys(doc.meta.county_counts).sort()) === JSON.stringify(Object.keys(sales.counties).sort()), 'tract counts for every built county, and only those');
for (const [fips, c] of Object.entries(sales.counties)) {
  const n = doc.meta.county_counts[fips];
  const tracts = Object.entries(doc.tracts).filter(([t]) => t.startsWith(fips));
  const sum = tracts.reduce((a, [, r]) => a + r.all.n, 0);
  ok(n.sales === c.sales, `${c.name}: the county's sales (${n.sales} vs ${c.sales})`);
  ok(sum === n.in_tracts, `${c.name}: its tracts hold ${n.in_tracts} sales (${sum})`);
  ok(n.in_tracts + n.without_location + n.outside_tracts === c.sales, `${c.name}: tracts, no location and outside any tract add to ${c.sales}`);
  ok(n.without_location === c.sales_without_location, `${c.name}: the same sales without a location`);
  // A sale whose centre is in no tract is a boundary case, never a real share of the county.
  ok(n.outside_tracts <= Math.max(10, c.sales * 0.002), `${c.name}: ${n.outside_tracts} sales fall outside every tract`);
  ok(JSON.stringify(doc.meta.windows[fips]) === JSON.stringify(c.window), `${c.name}: the same window`);
}

for (const [t, r] of Object.entries(doc.tracts)) {
  ok(tractIds.has(t), `${t}: a Census tract in the boundary file`);
  ok(t.startsWith(r.county_fips) && sales.counties[r.county_fips], `${t}: in a built county`);
  ok(Object.keys(r).every((k) => ['county_fips', 'all', 'at_or_under'].includes(k)), `${t}: only counts, medians and steps`);
  ok(Object.keys(r.all).every((k) => ['n', 'median', 'p25', 'p75', 'why'].includes(k)), `${t}: only counts and medians`);
  if (r.all.n < MIN) {
    ok(r.all.median === null && r.all.why && !r.at_or_under, `${t}: under ${MIN} sales, no median and no steps`);
    continue;
  }
  const s = r.at_or_under;
  ok(Array.isArray(s) && s.length === EDGES.length + 1 && s[s.length - 1] === r.all.n, `${t}: one step per price, then all ${r.all.n} sales`);
  ok(s.every((v, i) => Number.isInteger(v) && v >= 0 && (i === 0 || v >= s[i - 1])), `${t}: steps never fall`);
  // The median agrees with the steps: under half the sales are at or under any price below it, and at least half at
  // or under any price at or above it.
  EDGES.forEach((e, i) => {
    if (e < r.all.median) ok(s[i] <= r.all.n / 2 + 0.5, `${t}: ${s[i]} of ${r.all.n} at or under $${e}, below the median $${r.all.median}`);
    if (e >= r.all.median) ok(s[i] >= r.all.n / 2 - 0.5, `${t}: ${s[i]} of ${r.all.n} at or under $${e}, at or above the median $${r.all.median}`);
  });
}
console.log(`assessor-sales-tracts: ${checks} checks passed (${Object.keys(doc.tracts).length} tracts)`);
