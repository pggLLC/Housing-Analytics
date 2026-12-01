'use strict';
// The FEMA high-risk flood file covers the whole state (2026-12-01). A fetch that lost failed tiles left Mesa
// County and the Durango area nearly empty while the file claimed coverage_pct 100; the market analysis flood
// screen then called sites in a mapped floodplain "outside the flood hazard area".
//   node test/flood-zones-coverage.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const doc = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/market/flood_zones_co.geojson'), 'utf8'));
const m = doc.meta || {};
let checks = 0;
const ok = (c, msg) => { assert.ok(c, msg); checks++; };

ok(m.coverage_pct === 100 && m.tiles > 0, `coverage is measured by tiles and full (${m.coverage_pct}, ${m.tiles} tiles)`);
ok(m.feature_count === doc.features.length, `feature_count ${m.feature_count} matches ${doc.features.length} features`);
ok(doc.features.every((f) => f.properties && f.properties.sfha === true && f.properties.risk_category === 'high'),
  'every polygon is a high-risk (SFHA) zone, as the environmental screen reads it');

// Simplifying can collapse a sliver to nothing; the screen skips those, and they stay rare.
const rings = (g) => (g && g.coordinates && g.coordinates.length ? (g.type === 'Polygon' ? g.coordinates : g.coordinates[0]) : null);
const empty = doc.features.filter((f) => !rings(f.geometry)).length;
ok(empty <= doc.features.length / 1000, `${empty} polygons emptied by simplifying`);
// Every 1-degree cell of the state, against half the polygons it held when the file was rebuilt on 2026-12-01
// from a fetch that checked FEMA's own count for every tile. A lost tile anywhere empties part of a cell and
// fails here; FEMA map updates move counts far less than half. Keys are floor(lon),floor(lat) of each
// polygon's first vertex; the 13 cells with under 20 polygons (41 in all) are left out.
const FLOOR = {
  '-103,37': 12, '-103,38': 44, '-103,40': 40, '-104,39': 65, '-104,40': 107, '-105,37': 56, '-105,38': 1135,
  '-105,39': 2019, '-105,40': 554, '-106,38': 206, '-106,39': 2086, '-106,40': 2887, '-107,37': 62, '-107,38': 213,
  '-107,39': 736, '-107,40': 135, '-108,37': 766, '-108,38': 406, '-108,39': 277, '-108,40': 32, '-109,37': 67,
  '-109,38': 69, '-109,39': 87, '-109,40': 104,
};
const cells = {};
for (const f of doc.features) {
  const r = rings(f.geometry);
  if (!r) continue;
  const [x, y] = r[0][0];
  const k = Math.floor(x) + ',' + Math.floor(y);
  cells[k] = (cells[k] || 0) + 1;
}
const short = Object.entries(FLOOR).filter(([k, n]) => (cells[k] || 0) < n).map(([k, n]) => `${k}: ${cells[k] || 0} (floor ${n})`);
ok(!short.length, `1-degree cells below half their 2026-12-01 count: ${short.join('; ')}`);
// Every box the fetch read, against FEMA's own count for it at fetch time (meta.tile_counts, written by
// scripts/market/fetch_flood_zones.py): the file must still hold a polygon touching that box for each one FEMA
// counted. Simplifying can empty a sliver, so boxes of 20 or more may run 2% short; smaller boxes must be whole.
const tc = m.tile_counts || [];
const area = (b) => (b[2] - b[0]) * (b[3] - b[1]);
ok(tc.length >= m.tiles && Math.abs(tc.reduce((a, b) => a + area(b), 0) - area([-109.06, 36.99, -102.04, 41.0])) < 1e-6,
  `the fetched boxes cover the state once (${tc.length} boxes)`);
const boxes = doc.features.map((f) => {
  const r = rings(f.geometry);
  if (!r) return null;
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const p of polys) for (const [x, y] of p[0]) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
  return [w, s, e, n];
}).filter(Boolean);
const thin = tc.filter(([w, s, e, n, c]) => {
  if (!c) return false;
  const have = boxes.filter((b) => b[0] <= e && b[2] >= w && b[1] <= n && b[3] >= s).length;
  return have < (c >= 20 ? Math.floor(0.98 * c) : c);
}).map(([w, s, e, n, c]) => `[${w}, ${s}, ${e}, ${n}] FEMA ${c}`);
ok(!thin.length, `fetched boxes the file has lost polygons from: ${thin.join('; ')}`);
// By name, not just by count: every polygon FEMA returned for every box is in the file. meta.objectids gives
// each feature's FEMA OBJECTID in feature order, so a feature removed without its id leaves the lists out of
// step, and one removed with its id is missing from its box.
const ids = m.objectids || [];
ok(ids.length === doc.features.length, `${ids.length} OBJECTIDs for ${doc.features.length} features`);
const have = new Set(ids);
const tids = m.tile_objectids || [];
ok(tids.length === tc.length && tids.every((list, i) => list.length === tc[i][4]),
  'each box lists as many OBJECTIDs as FEMA counted for it');
const lost = tids.flat().filter((id) => !have.has(id));
ok(!lost.length, `${lost.length} polygons FEMA returned are missing from the file: ${lost.slice(0, 10).join(', ')}`);
// Named places from the 2026-12-01 failure, in plain words: Grand Junction and Fruita sit in cell -109,39 and
// Durango in -108,37 (the old file held 23 and 126 polygons there).
ok((cells['-109,39'] || 0) >= 150 && (cells['-108,37'] || 0) >= 600, `Grand Valley ${cells['-109,39']}, Durango area ${cells['-108,37']}`);
console.log(`flood zones coverage: ${checks} checks passed`);
