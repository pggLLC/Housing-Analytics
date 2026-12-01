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

// Polygons whose first vertex falls in a box: a regional floor, so a lost tile shows as a near-empty region.
// Simplifying can collapse a sliver to nothing; the screen skips those, and they stay rare.
const rings = (g) => (g && g.coordinates && g.coordinates.length ? (g.type === 'Polygon' ? g.coordinates : g.coordinates[0]) : null);
const empty = doc.features.filter((f) => !rings(f.geometry)).length;
ok(empty <= doc.features.length / 1000, `${empty} polygons emptied by simplifying`);
const inBox = (b) => doc.features.filter((f) => {
  const r = rings(f.geometry);
  if (!r) return false;
  const [x, y] = r[0][0];
  return x > b[0] && x < b[2] && y > b[1] && y < b[3];
}).length;
const regions = {
  'Grand Valley (Mesa County)': [-109.06, 38.9, -108.2, 39.3],
  'Durango and Animas valley': [-108.1, 37.1, -107.7, 37.5],
  'Denver metro': [-105.2, 39.5, -104.7, 39.95],
  'Arkansas valley (Prowers)': [-102.75, 37.9, -102.04, 38.2],
};
// Floors well under today's counts (Grand Valley 300+, Durango 600+, Denver 2,000+, Prowers 90+).
const floor = { 'Grand Valley (Mesa County)': 150, 'Durango and Animas valley': 300, 'Denver metro': 1000, 'Arkansas valley (Prowers)': 40 };
for (const [name, b] of Object.entries(regions)) {
  const n = inBox(b);
  ok(n >= floor[name], `${name}: ${n} high-risk flood polygons, expected at least ${floor[name]}`);
}
console.log(`flood zones coverage: ${checks} checks passed`);
