'use strict';
// The FEMA high-risk flood file covers the whole state (2026-12-01). A fetch that lost failed tiles left Mesa
// County and the Durango area nearly empty while the file claimed coverage_pct 100; the market analysis flood
// screen then called sites in a mapped floodplain "outside the flood hazard area".
//
// scripts/market/fetch_flood_zones.py reads the state in boxes, checks FEMA's own count for each, and records
// what it read: meta.tile_counts ([w, s, e, n, count] per box), meta.tile_objectids (the FEMA OBJECTIDs each box
// returned) and meta.objectids (each feature's OBJECTID, in feature order). This test holds the file to that
// record, and to an independent floor per 1-degree cell.
//   node test/flood-zones-coverage.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const doc = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/market/flood_zones_co.geojson'), 'utf8'));
const m = doc.meta || {};
const feats = doc.features || [];
const STATE = [-109.06, 36.99, -102.04, 41.0];
const SFHA = new Set(['A', 'AE', 'AH', 'AO', 'AR', 'A99', 'V', 'VE']);
let checks = 0;
const ok = (c, msg) => { assert.ok(c, msg); checks++; };
const area = (b) => (b[2] - b[0]) * (b[3] - b[1]);
const meets = (a, b, pad = 0) => a[0] <= b[2] + pad && a[2] >= b[0] - pad && a[1] <= b[3] + pad && a[3] >= b[1] - pad;

// 1. The record says the whole state was read, and the stated totals are the file's own.
ok(m.coverage_pct === 100 && m.tiles > 0, `coverage is measured by tiles and full (${m.coverage_pct}, ${m.tiles} tiles)`);
ok(m.feature_count === feats.length && m.high_risk_features === feats.length,
  `feature_count ${m.feature_count} and high_risk_features ${m.high_risk_features} match ${feats.length} features`);
const zones = {};
feats.forEach((f) => { const z = f.properties && f.properties.FLD_ZONE; zones[z] = (zones[z] || 0) + 1; });
ok(JSON.stringify(Object.keys(zones).sort().reduce((o, k) => ({ ...o, [k]: zones[k] }), {})) === JSON.stringify(m.zones),
  `meta.zones ${JSON.stringify(m.zones)} matches the features ${JSON.stringify(zones)}`);

// 2. Every feature is a real high-risk polygon inside Colorado's frame. Simplifying must not empty any: the
// simplify step puts back the source shape of a sliver it collapses.
ok(feats.every((f) => f.properties && f.properties.sfha === true && f.properties.risk_category === 'high' && SFHA.has(f.properties.FLD_ZONE)),
  'every polygon is a high-risk (SFHA) zone, as the environmental screen reads it');
const bboxOf = (g) => {
  if (!g || !Array.isArray(g.coordinates) || !g.coordinates.length || !/Polygon$/.test(g.type)) return null;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity, pts = 0;
  for (const p of polys) {
    if (!p || !p[0] || p[0].length < 4) return null;
    for (const [x, y] of p[0]) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; pts++;
    }
  }
  return pts ? [w, s, e, n] : null;
};
const boxes = feats.map((f) => bboxOf(f.geometry));
const bad = boxes.map((b, i) => (b ? null : i)).filter((i) => i !== null);
ok(!bad.length, `${bad.length} features without a usable polygon (first at index ${bad[0]})`);
const outside = boxes.filter((b) => b && !meets(b, STATE, 0.05)).length;
ok(!outside, `${outside} polygons lie outside Colorado's frame`);

// 3. The boxes the fetch read tile the state exactly once: no overlap, no gap.
const tc = m.tile_counts || [];
ok(tc.length >= m.tiles && tc.every((b) => b.length === 5 && b[0] < b[2] && b[1] < b[3] && Number.isInteger(b[4]) && b[4] >= 0),
  `${tc.length} well-formed fetched boxes`);
ok(Math.abs(tc.reduce((a, b) => a + area(b), 0) - area(STATE)) < 1e-6 && tc.every((b) => b[0] >= STATE[0] - 1e-9 && b[2] <= STATE[2] + 1e-9 && b[1] >= STATE[1] - 1e-9 && b[3] <= STATE[3] + 1e-9),
  'the fetched boxes add up to the state');
let overlaps = 0;
for (let i = 0; i < tc.length; i++) for (let j = i + 1; j < tc.length; j++) {
  const a = tc[i], b = tc[j];
  if (Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 1e-9 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 1e-9) overlaps++;
}
ok(!overlaps, `${overlaps} pairs of fetched boxes overlap`);

// 4. By name: each feature carries one FEMA OBJECTID, every polygon any box returned is in the file, and every
// feature came from a box whose ground it touches.
const ids = m.objectids || [];
ok(ids.length === feats.length && ids.every((id, i) => Number.isInteger(id) && (i === 0 || id > ids[i - 1])),
  `${ids.length} unique OBJECTIDs, in order, for ${feats.length} features`);
const index = new Map(ids.map((id, i) => [id, i]));
const tids = m.tile_objectids || [];
ok(tids.length === tc.length && tids.every((list, i) => Array.isArray(list) && new Set(list).size === list.length && list.length === tc[i][4]),
  'each box lists as many distinct OBJECTIDs as FEMA counted for it');
const lost = tids.flat().filter((id) => !index.has(id));
ok(!lost.length, `${lost.length} polygons FEMA returned are missing from the file: ${lost.slice(0, 10).join(', ')}`);
const seen = new Set(tids.flat());
const stray = ids.filter((id) => !seen.has(id));
ok(!stray.length, `${stray.length} features no fetched box returned: ${stray.slice(0, 10).join(', ')}`);
// Simplifying moves a vertex a little, never across the state; 0.01 degrees is about a kilometre.
const misplaced = [];
tids.forEach((list, i) => list.forEach((id) => { const b = boxes[index.get(id)]; if (b && !meets(b, tc[i], 0.01)) misplaced.push(id); }));
ok(!misplaced.length, `${misplaced.length} polygons lie away from the box that returned them: ${misplaced.slice(0, 10).join(', ')}`);

// 5. Independent of the record: every 1-degree cell of the state against half the polygons it held at the
// 2026-12-01 rebuild. FEMA map updates move counts far less than half. Keys are floor(lon),floor(lat) of each
// polygon's first vertex; the 13 cells with under 20 polygons (41 in all) are left out.
const FLOOR = {
  '-103,37': 12, '-103,38': 44, '-103,40': 40, '-104,39': 65, '-104,40': 107, '-105,37': 56, '-105,38': 1135,
  '-105,39': 2019, '-105,40': 554, '-106,38': 206, '-106,39': 2086, '-106,40': 2887, '-107,37': 62, '-107,38': 213,
  '-107,39': 736, '-107,40': 135, '-108,37': 766, '-108,38': 406, '-108,39': 277, '-108,40': 32, '-109,37': 67,
  '-109,38': 69, '-109,39': 87, '-109,40': 104,
};
const cells = {};
for (const f of feats) {
  if (!bboxOf(f.geometry)) continue;
  const g = f.geometry;
  const [x, y] = (g.type === 'Polygon' ? g.coordinates : g.coordinates[0])[0][0];
  const k = Math.floor(x) + ',' + Math.floor(y);
  cells[k] = (cells[k] || 0) + 1;
}
const short = Object.entries(FLOOR).filter(([k, n]) => (cells[k] || 0) < n).map(([k, n]) => `${k}: ${cells[k] || 0} (floor ${n})`);
ok(!short.length, `1-degree cells below half their 2026-12-01 count: ${short.join('; ')}`);
// The places from the 2026-12-01 failure: Grand Junction and Fruita sit in cell -109,39 and Durango in -108,37
// (the old file held 23 and 126 polygons there).
ok((cells['-109,39'] || 0) >= 150 && (cells['-108,37'] || 0) >= 600, `Grand Valley ${cells['-109,39']}, Durango area ${cells['-108,37']}`);

console.log(`flood zones coverage: ${checks} checks passed`);
