'use strict';
// Where a tract's homes are, not just its land (1 Dec 2026). A big rural tract's people mostly live in its
// town, so the Market analysis engine counts each town's homes in a tract in full when the town lies wholly
// inside the circle, not at all when wholly outside, and by land share when the circle cuts it; homes outside
// any town count by land share. The error-rate check found the land-only share ruled out Meeker.
//   node test/pma-homes-aware-share.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const J = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
global.window = { PMAMarketScoring: require('../js/market-analysis-scoring.js') };
global.document = { addEventListener() {}, getElementById() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; } };
require('../js/market-analysis.js');
const E = global.window.PMAEngine;
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };

// 1. A synthetic tract: 4 miles square round the site, a 1-mile circle; no geometry, so the land share is the bbox one.
const lat = 39, lon = -105, miles = 1;
const dLon = (m) => m / (69 * Math.cos(lat * Math.PI / 180)), dLat = (m) => m / 69;
const tract = { geoid: 'T1', lat, lon, bbox: [lon - dLon(2), lat - dLat(2), lon + dLon(2), lat + dLat(2)] };
E._setTractGeometryIndexForTest(null);
E._setPlaceHomesForTest(null, null);
const land = E.tractBufferShare(tract, lat, lon, miles);
ok(land > 0.1 && land < 0.3, `land share of the synthetic tract (${land})`);
const homes = (inTown) => ({ tract_housing_units: { T1: 1000 }, places: { P1: { name: 'Town', tracts: [{ tract_geoid: 'T1', housing_units: inTown, tract_housing_units: 1000 }] } } });
const box = (cLon, cLat, r) => ({ P1: [cLon - dLon(r), cLat - dLat(r), cLon + dLon(r), cLat + dLat(r)] });
// A town wholly inside the circle with 600 of the 1,000 homes: 600 + 400 x land.
E._setPlaceHomesForTest(homes(600), box(lon, lat, 0.3));
const inside = E.tractBufferShare(tract, lat, lon, miles);
ok(Math.abs(inside - (600 + 400 * land) / 1000) < 1e-9, `town inside counts in full (${inside})`);
// The same town wholly outside the circle (in the tract's corner): only the rest, by land.
E._setPlaceHomesForTest(homes(600), box(lon + dLon(1.7), lat + dLat(1.7), 0.2));
const outside = E.tractBufferShare(tract, lat, lon, miles);
ok(Math.abs(outside - 400 * land / 1000) < 1e-9, `town outside counts none (${outside})`);
// A town the circle cuts: by land, the same as before.
E._setPlaceHomesForTest(homes(600), box(lon + dLon(1), lat, 0.5));
ok(Math.abs(E.tractBufferShare(tract, lat, lon, miles) - land) < 1e-9, 'a cut town counts by land share');
// No town homes in the tract, or no files: the land share, as before.
E._setPlaceHomesForTest(homes(0), box(lon, lat, 0.3));
ok(Math.abs(E.tractBufferShare(tract, lat, lon, miles) - land) < 1e-9, 'no town homes: land share');
E._setPlaceHomesForTest(homes(600), null);
ok(Math.abs(E.tractBufferShare(tract, lat, lon, miles) - land) < 1e-9, 'no town boxes: land share');

// 2. Meeker on the real files: its tract is 1,984 square miles and a third of it lies inside 15 miles of Meeker,
// but Meeker holds most of the tract's homes and sits wholly inside the circle.
const geo = J('data/market/pma_tract_display_geometry.geojson');
const index = {};
geo.features.forEach((f) => { index[f.properties.GEOID || f.properties.geoid] = f.geometry; });
E._setTractGeometryIndexForTest(index);
const t = J('data/market/tract_centroids_co.json').tracts.find((x) => x.geoid === '08103951100');
const meeker = J('data/co-place-centroids.json').byGeoid['0849875'];
const placeHomes = J('data/market/census2020-place-tract-housing-co.json');
const extents = J('data/market/place_extents_co.json').places;
E._setPlaceHomesForTest(null, null);
const before = E.tractBufferShare(t, meeker.lat, meeker.lng, 15);
E._setPlaceHomesForTest(placeHomes, extents);
const after = E.tractBufferShare(t, meeker.lat, meeker.lng, 15);
const row = placeHomes.places['0849875'].tracts.find((r) => r.tract_geoid === '08103951100');
ok(before < 0.5, `land share alone keeps under half of Meeker's tract (${before.toFixed(3)})`);
ok(after >= row.housing_units / row.tract_housing_units, `Meeker's own homes all count (${after.toFixed(3)})`);

// 3. Town boxes are well formed, and nearly every town with homes has one; a town without a box counts by land share.
for (const g of Object.keys(extents)) ok(extents[g][0] < extents[g][2] && extents[g][1] < extents[g][3], `${g}: a real box`);
const noBox = Object.keys(placeHomes.places).filter((g) => !extents[g]);
ok(noBox.length <= 3, `towns with homes but no box: ${noBox.join(', ')}`);
E._setTractGeometryIndexForTest(null);
E._setPlaceHomesForTest(homes(600), {});
ok(Math.abs(E.tractBufferShare(tract, lat, lon, miles) - land) < 1e-9, 'a town without a box counts by land share');

// 4. The page loads both files, and without them the share is the land share (soft load).
const src = fs.readFileSync(path.join(ROOT, 'js/market-analysis.js'), 'utf8');
ok(src.includes("fetchFile('market/census2020-place-tract-housing-co.json')") && src.includes("fetchFile('market/place_extents_co.json')"), 'loadData fetches the town homes and boxes');
// The 15-mile file the deal tools read carries both pools.
const demand = J('data/market/finder-place-demand.json');
ok(demand.meta.fields && demand.meta.fields.qualified_any_tier, 'finder demand names the penetration pool');
ok(Object.values(demand.places).every((r) => r.qualified == null || (Number.isFinite(r.qualified_any_tier) && r.qualified_any_tier >= r.qualified)), 'every row has a penetration pool at least the capture pool');
ok(demand.meta.sources.includes('data/market/place_extents_co.json'), 'finder demand lists the town boxes as a source');

console.log(`pma homes-aware share: ${checks} checks passed`);
