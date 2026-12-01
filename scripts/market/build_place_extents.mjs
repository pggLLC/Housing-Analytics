#!/usr/bin/env node
// Each Colorado town's and CDP's bounding box, for the Market analysis engine's tract share
// (js/market-analysis.js tractBufferShare): a town whose whole extent sits inside the market
// circle counts all of its homes in a tract, even when most of the tract's land lies outside.
//
//   node scripts/market/build_place_extents.mjs
//
// Reads data/co-place-boundaries.geojson (Census TIGERweb places and CDPs) and writes
// data/market/place_extents_co.json: { meta, places: { geoid: [west, south, east, north] } }.
// Rerun when the place boundaries change.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const SRC = 'data/co-place-boundaries.geojson';
const OUT = 'data/market/place_extents_co.json';
const r4 = (v) => Math.round(v * 1e4) / 1e4;

export function extents(geojson) {
  const out = {};
  for (const f of geojson.features) {
    const geoid = f.properties && (f.properties.geoid || f.properties.GEOID);
    if (!geoid || !f.geometry) continue;
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (const poly of polys) for (const [x, y] of poly[0]) {
      if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y;
    }
    // Rounded outward, so the box always holds the whole town.
    out[geoid] = [Math.floor(w * 1e4) / 1e4, Math.floor(s * 1e4) / 1e4, Math.ceil(e * 1e4) / 1e4, Math.ceil(n * 1e4) / 1e4].map(r4);
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const src = JSON.parse(fs.readFileSync(path.join(ROOT, SRC), 'utf8'));
  const places = extents(src);
  const meta = {
    title: 'Bounding box of each Colorado town and CDP',
    source: `${SRC} (${(src.metadata && src.metadata.source) || 'Census TIGERweb places and CDPs'})`,
    generated_by: 'scripts/market/build_place_extents.mjs',
    as_of: (src.metadata && String(src.metadata.generated_at_utc || '').slice(0, 10)) || null,
    units: '[west, south, east, north] in degrees, rounded outward to 0.0001',
    used_by: 'js/market-analysis.js tractBufferShare: homes in a town wholly inside the market circle count in full',
    places: Object.keys(places).length,
  };
  fs.writeFileSync(path.join(ROOT, OUT), JSON.stringify({ meta, places }) + '\n');
  console.log(`place extents: ${meta.places} places -> ${OUT}`);
}
