'use strict';

/**
 * The site score's EJI input is the score of the census tract the site sits in (paul, 5 Dec 2026,
 * "fix the EJI site score").
 *
 * market-analysis-controller.js used to take the EJI record whose tract point was nearest the site, up to
 * 5 miles away. On the 926 CHFA tax credit sites that picked another tract's record for 438 of them.
 * The EJI file was also CDC EJI 2022, on 2010 tracts: 384 of Colorado's 1,447 2020 tracts had no record.
 * The file is now CDC EJI 2024 (2020 tracts), and the controller finds the containing tract in
 * data/market/tract_boundaries_co.geojson (canonical, not the simplified display shapes), then reads that tract's EJI record by GEOID.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
let passed = 0;
function ok(cond, msg) { assert(cond, msg); passed++; console.log('  ok  ' + msg); }
const read = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));

// 1. The file: CDC EJI 2024, one record for every 2020 tract.
const eji = read('data/market/environmental_constraints_co.geojson');
const shapes = read('data/market/tract_boundaries_co.geojson');
const tractIds = new Set(shapes.features.map(f => String(f.properties.GEOID)));
ok(/EJI\) 2024/.test(eji.meta.source), 'the EJI file is CDC EJI 2024 (' + eji.meta.source + ')');
ok(/2020/.test(eji.meta.tract_vintage || ''), 'the file says it is on 2020 tracts');
const ejiIds = eji.features.map(f => String(f.properties.geoid));
ok(ejiIds.every(g => tractIds.has(g)), 'every EJI record names a 2020 tract');
ok([...tractIds].every(g => ejiIds.includes(g)), 'every 2020 tract has an EJI record (' + tractIds.size + ')');
const cat = c => eji.features.filter(f => f.properties.risk_category === c).length;
ok(cat('high') === eji.meta.high_risk_tracts && cat('moderate') === eji.meta.moderate_risk_tracts,
  'the meta counts match the features (' + cat('high') + ' high, ' + cat('moderate') + ' moderate)');
ok(eji.features.every(f => {
  const p = f.properties, e = p.eji_percentile;
  return p.risk_category === (e == null ? 'unknown' : e >= 0.75 ? 'high' : e >= 0.5 ? 'moderate' : 'low');
}), 'risk_category is the stated cut of the overall EJI percentile');

ok(eji.features.every(f => ['air', 'toxic_sites', 'transport', 'water'].every(k => k in f.properties)),
  'every record carries the four site-relevant parts (air, toxic sites, transport, water)');

// 2. The controller: the containing tract, from the real files.
const win = { console: { log() {}, warn() {}, info() {} }, setTimeout, clearTimeout, Promise };
win.window = win; win.self = win;
win.document = { getElementById() { return null; }, addEventListener() {}, querySelector() { return null; }, readyState: 'complete' };
win.safeFetchJSON = url => Promise.resolve(read(url));
vm.createContext(win);
vm.runInContext(fs.readFileSync(path.join(root, 'js/market-analysis/market-analysis-controller.js'), 'utf8'), win);
const C = win.MAController;
ok(typeof C._getEjiMetrics === 'function' && typeof C._ejiReady === 'function', 'controller exposes the EJI lookup');

// An independent point-in-polygon over the same shapes, so the answer is checked, not echoed.
function inside(x, y, g) {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  return polys.some(poly => poly.reduce((k, ring) => {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
    return k + (c ? 1 : 0);
  }, 0) % 2 === 1);
}
function lihtc(names) {
  return read('data/chfa-lihtc.json').features.filter(f => names.includes(f.properties.PROJECT) && f.geometry)
    .map(f => [f.properties.PROJECT, f.geometry.coordinates[1], f.geometry.coordinates[0]]);
}
const own = (lat, lon) => (shapes.features.find(f => inside(lon, lat, f.geometry)) || { properties: {} }).properties.GEOID;

C._ejiReady().then(() => {
  // Three tax credit sites the old lookup gave another tract's record (CHFA file coordinates).
  const sites = [
    ['Woodlands Boulder', 40.026451, -105.260192],
    ['Otero Villas La Junta', 37.973039, -103.549099],
    ['Casa Loma, Denver', 39.769267, -105.017252],
    ...lihtc(['Kings Point', 'DHA 655 Broadway'])   // the simplified display shapes got these wrong (Codex, HA #3225)
  ];
  sites.forEach(([name, lat, lon]) => {
    const m = C._getEjiMetrics(lat, lon), g = own(lat, lon);
    const rec = eji.features.find(f => f.properties.geoid === g).properties;
    ok(m.tractGeoid === g, name + ': the site\'s own tract (' + g + ')');
    const parts = [rec.air, rec.toxic_sites, rec.transport, rec.water].filter(v => v != null);
    const mean = parts.reduce((a, b) => a + b, 0) / parts.length;
    ok(m.riskCategory === rec.risk_category && Math.abs(m.siteBurden - mean) < 1e-9,
      name + ': that tract\'s record (site burden ' + mean.toFixed(3) + ' from ' + parts.length + ' parts, ' + rec.risk_category + ')');
  });
  const out = C._getEjiMetrics(41.5, -100.0);
  ok(out.tractGeoid === '' && out.envBurden == null && /not inside a Colorado census tract/.test(out.unavailableReason),
    'a point outside Colorado gets no score, with the reason, not a neighbour\'s');

  const src = fs.readFileSync(path.join(root, 'js/market-analysis/market-analysis-controller.js'), 'utf8');
  ok(!/minDist > 5/.test(src), 'the 5-mile nearest-point lookup is gone');
  ok(/_ejiReady\(\)/.test(src.slice(src.indexOf('Promise.all([_siteTransitMetrics'))), 'the analysis waits for the EJI files before scoring');
  const r = fs.readFileSync(path.join(root, 'js/market-analysis/market-report-renderers.js'), 'utf8');
  ok(!/_metricRow\('Cleanup Concern'/.test(r) && !/_metricRow\('High EJI tract'/.test(r), 'the report has no overall-EJI penalty row');
  ok(/cleanupFlag:\s+false,/.test(src), 'a high overall EJI rank no longer takes 10 points off');
  ok(/_envBurdenToScore\(ejiMetrics\.siteBurden\)/.test(src), 'the environmental score uses the site parts, not the whole burden module');
  const meth = fs.readFileSync(path.join(root, 'methods.html'), 'utf8');
  ['m-site-feasibility', 'm-site-env', 'm-site-need'].forEach(id => {
    ok(r.includes("_methodLink('" + id + "')") && meth.includes('id="' + id + '"'),
      'the report links each section to Methods (#' + id + ') and the section exists');
  });
  console.log('eji-site-tract: ' + passed + ' passed');
}).catch(e => { console.error(e); process.exit(1); });
