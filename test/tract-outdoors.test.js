'use strict';
// Trails, public land open to the public, and parks by tract (data/market/tract_outdoors_co.json), read by the
// Market check's "What draws people here" panel. Checks the committed file, and that the builder counts trails
// only (no roads) and public land with open access only.
// Usage: node test/tract-outdoors.test.js
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const failures = [];
let passed = 0;
const check = (ok, msg) => { if (ok) passed++; else failures.push(msg); };

const doc = JSON.parse(fs.readFileSync(path.join(root, 'data/market/tract_outdoors_co.json'), 'utf8'));
const builder = fs.readFileSync(path.join(root, 'scripts/market/build_tract_outdoors_co.py'), 'utf8');
const shapes = JSON.parse(fs.readFileSync(path.join(root, 'data/market/tract_boundaries_co.geojson'), 'utf8'));
const t = doc.tracts || {};
const ids = Object.keys(t);
const geoids = new Set(shapes.features.map((f) => String(f.properties.GEOID)));

// 1. One record per tract shape, no others.
check(ids.length === geoids.size && ids.every((g) => geoids.has(g)), 'one record per tract in tract_boundaries_co.geojson (' + ids.length + ' of ' + geoids.size + ')');

// 2. Every record is whole and in bounds: no negative counts, public land never more than the tract.
const bad = ids.filter((g) => { const r = t[g];
  return !(r.trail_mi >= 0 && r.public_acres >= 0 && r.parks >= 0 && Number.isInteger(r.parks) && r.area_acres > 0 && r.public_acres <= r.area_acres * 1.01 + 1 && Array.isArray(r.top_public)); });
check(bad.length === 0, 'every tract has trail miles, public acres within its area, a park count and a list of public units (bad: ' + bad.slice(0, 5).join(', ') + ')');
// A public unit is part of the tract's public land, so it can never hold more acres than the tract total (Codex, HA #3478).
const overUnit = ids.filter((g) => (t[g].top_public || []).some((u) => u.acres > t[g].public_acres + 1));
check(overUnit.length === 0, 'no public unit holds more acres than its tract\'s public land (over: ' + overUnit.slice(0, 5).join(', ') + ')');

// 3. The tract sums add up to the statewide totals the meta gives.
const sumMi = ids.reduce((s, g) => s + t[g].trail_mi, 0), sumAc = ids.reduce((s, g) => s + t[g].public_acres, 0);
check(Math.abs(sumMi - doc.meta.state.trail_mi) <= ids.length * 0.05 + 1, 'tract trail miles add to the statewide figure (' + Math.round(sumMi) + ' vs ' + doc.meta.state.trail_mi + ')');
check(Math.abs(sumAc - doc.meta.state.public_acres) <= ids.length + 1, 'tract public acres add to the statewide figure');

// 4. Plausible statewide totals: COTREX lists about 23,000 trail miles once roads are left out, and Colorado's
// open-access public land is over 20 million acres (most of it federal). Roads counted in would roughly double miles.
check(doc.meta.state.trail_mi > 18000 && doc.meta.state.trail_mi < 28000, 'statewide trail miles near COTREX’s trail-only total, not trails plus roads (' + doc.meta.state.trail_mi + ')');
check(doc.meta.state.public_acres > 2e7 && doc.meta.state.public_acres < 3e7, 'statewide open-access public land between 20 and 30 million acres (' + doc.meta.state.public_acres + ')');

// 5. The builder counts trails only and open-access land only, and the meta says so with dates.
check(/type IN \('Trail','Interpretive Trail'\)/.test(builder) && !/'Road'\)/.test(builder), 'the builder fetches Trail and Interpretive Trail features only');
check(/Pub_Access='OA'/.test(builder), 'the builder keeps open-access public land only');
const src = doc.meta.sources || {};
check(src.trails && /^\d{4}-\d{2}-\d{2}$/.test(src.trails.latest_input_date || '') && src.public_land && /PAD-US/.test(src.public_land.citation || ''), 'the meta dates the trail layer and cites PAD-US');

// 6. A known place: the Durango-area tract west of town holds San Juan National Forest land and many trail miles.
const w = t['08067970701'];
check(w && w.trail_mi > 50 && w.top_public.some((u) => /San Juan National Forest/.test(u.name)), 'tract 08067970701 (west of Durango) holds San Juan National Forest land and over 50 trail miles');

const msg = 'tract outdoors: ' + (failures.length ? 'FAIL ' + failures.length : 'PASS ' + passed);
console.log(msg); failures.forEach((f) => console.log('  - ' + f));
process.exit(failures.length ? 1 : 0);
