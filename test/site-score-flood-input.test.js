'use strict';

/**
 * The site score's flood input comes from the FEMA flood zones, not a constant 0.
 *
 * market-analysis-controller.js _getFloodRisk read window._mapLayers.flood. Nothing ever set it, so every site
 * scored flood risk 0 ("None") and the feasibility score never fell for a site in a flood zone. It now asks
 * EnvironmentalScreening (which holds the statewide FEMA polygons) for a point-in-polygon answer:
 * 3 = Special Flood Hazard Area, 2 = moderate, 0 = outside, null = not assessed.
 * The flood polygons below are invented squares, not FEMA data.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
let passed = 0;
function ok(cond, msg) { assert(cond, msg); passed++; console.log('  ok  ' + msg); }

function sandbox() {
  const win = { console: { log() {}, warn() {}, info() {} }, setTimeout, clearTimeout, Promise };
  win.window = win; win.self = win;
  win.document = { getElementById() { return null; }, addEventListener() {}, querySelector() { return null; }, readyState: 'complete' };
  vm.createContext(win);
  vm.runInContext(fs.readFileSync(path.join(root, 'js/environmental-screening.js'), 'utf8'), win);
  vm.runInContext(fs.readFileSync(path.join(root, 'js/market-analysis/market-analysis-controller.js'), 'utf8'), win);
  vm.runInContext(fs.readFileSync(path.join(root, 'js/market-analysis/site-selection-score.js'), 'utf8'), win);
  return win;
}
const square = (lon, lat, d, props) => ({ type: 'Feature', properties: props,
  geometry: { type: 'Polygon', coordinates: [[[lon - d, lat - d], [lon + d, lat - d], [lon + d, lat + d], [lon - d, lat + d], [lon - d, lat - d]]] } });
const invented = { type: 'FeatureCollection', features: [
  square(-105.0, 39.7, 0.01, { FLD_ZONE: 'AE', sfha: true }),
  square(-104.9, 39.7, 0.01, { FLD_ZONE: 'X500', sfha: false }),
  ...Array.from({ length: 12 }, (_, i) => square(-103 + i * 0.1, 38, 0.01, { FLD_ZONE: 'A', sfha: true }))
] };

const w = sandbox();
const C = w.MAController, E = w.EnvironmentalScreening, S = w.SiteSelectionScore;
ok(C && typeof C._getFloodRisk === 'function', 'controller exposes the flood lookup');
ok(C._getFloodRisk(39.7, -105.0) === null, 'before the flood layer loads, the site is not assessed (null), not "no risk"');

E.load(invented, null);
ok(C._getFloodRisk(39.7, -105.0) === 3, 'inside a Zone AE polygon: high (3)');
ok(C._getFloodRisk(39.7, -104.9) === 2, 'inside a Zone X500 polygon: moderate (2)');
ok(C._getFloodRisk(39.5, -105.5) === 0, 'outside every polygon: none (0)');
ok(C._getFloodRisk(39.7 + 0.009, -105.0 - 0.009) === 3, 'near the corner but inside: still high');

const high = S.scoreFeasibility(C._getFloodRisk(39.7, -105.0), 70, false);
const none = S.scoreFeasibility(C._getFloodRisk(39.5, -105.5), 70, false);
ok(high < none, 'a site in a flood zone now scores lower on feasibility (' + high + ' vs ' + none + ')');
ok(none - high === 60, 'the full flood penalty applies (60 points)');

const src = fs.readFileSync(path.join(root, 'js/market-analysis/market-analysis-controller.js'), 'utf8');
ok(!/window\._mapLayers \|\| window\._maMapLayers;\s*\n\s*if \(!mapLayers \|\| !mapLayers\.flood\)/.test(src), 'the lookup no longer depends on a map layer nothing sets');
ok(/_floodReady\(lat, lon, bufferMiles\)\]\)\.then/.test(src), 'the analysis waits for the flood layer before scoring');

const renderSrc = fs.readFileSync(path.join(root, 'js/market-analysis/market-report-renderers.js'), 'utf8');
ok(/'Not assessed'/.test(renderSrc), 'the report says "Not assessed" when flood risk is unknown');

const w2 = sandbox();
w2.EnvironmentalScreening.load({ type: 'FeatureCollection', features: [square(-105.0, 39.7, 0.01, { FLD_ZONE: 'AE', sfha: true })] }, null);
ok(w2.MAController._getFloodRisk(39.5, -105.5) === null, 'with only the few-polygon sample loaded, a miss is not assessed, not "none"');

// Codex on HA #3142: unknown flood must not score as "no risk" in the scorer either.
const unknown = S.scoreFeasibility(null, 70, false);
ok(unknown !== none, 'an unassessed site does not get the full flood points (' + unknown + ' vs ' + none + ' with no risk)');
ok(unknown === Math.round((70 / 100) * 30 * 3), 'unknown flood drops out and the environmental part is scaled to the same range (' + unknown + ')');
ok(S.scoreFeasibility(undefined, 70, false) === none, 'a caller that never passes a flood level keeps the old score');
const base = { acs: null, qctFlag: false, ddaFlag: false, soilScore: 70, cleanupFlag: false };
const rUnknown = S.computeScore(Object.assign({}, base, { floodRisk: null }));
const rNone = S.computeScore(Object.assign({}, base, { floodRisk: 0 }));
ok(rUnknown.feasibility_score === unknown && rNone.feasibility_score === none, 'the composite uses the same feasibility scores');
ok(typeof rUnknown.feasibilityFloodUnavailableReason === 'string' && rUnknown.feasibilityFloodUnavailableReason.length > 0, 'the result carries why flood is missing');
ok(rNone.feasibilityFloodUnavailableReason === null, 'no reason when flood was assessed');
ok(rUnknown.narrative.indexOf(rUnknown.feasibilityFloodUnavailableReason) !== -1, 'the narrative discloses the reason');
ok(/floodUnavailableReason: scores \? scores\.feasibilityFloodUnavailableReason/.test(src), 'the controller hands the reason to the feasibility card');

// Codex on HA #3142: a site inside a hole in a flood polygon is outside the flood zone.
const holed = { type: 'Feature', properties: { FLD_ZONE: 'AO', sfha: true }, geometry: { type: 'Polygon', coordinates: [
  square(-106, 40, 0.05).geometry.coordinates[0], square(-106, 40, 0.01).geometry.coordinates[0]] } };
const multi = { type: 'Feature', properties: { FLD_ZONE: 'AE', sfha: true }, geometry: { type: 'MultiPolygon', coordinates: [
  [square(-107, 40, 0.05).geometry.coordinates[0], square(-107, 40, 0.01).geometry.coordinates[0]]] } };
const w4 = sandbox();
w4.EnvironmentalScreening.load({ type: 'FeatureCollection', features: [holed, multi, ...invented.features] }, null);
ok(w4.MAController._getFloodRisk(40, -106) === 0, 'inside a Polygon hole: outside the flood zone (0), not high');
ok(w4.MAController._getFloodRisk(40.03, -106) === 3, 'in the Polygon ring around the hole: high (3)');
ok(w4.MAController._getFloodRisk(40, -107) === 0, 'inside a MultiPolygon hole: outside the flood zone (0)');
ok(w4.MAController._getFloodRisk(40.03, -107) === 3, 'in the MultiPolygon ring around the hole: high (3)');

let resolved = false;
const w3 = sandbox();
w3.EnvironmentalScreening.whenReady().then(() => { resolved = true; });
w3.EnvironmentalScreening.load(invented, null);
setTimeout(() => {
  ok(resolved, 'whenReady resolves once the flood layer loads');
  console.log('site-score-flood-input: ' + passed + ' passed');
}, 0);
