// test/place-chas-coverage-panel.test.js
//
// Tests for js/place-chas-coverage-panel.js + the dashboard wiring.
// Verifies:
//   - Module exposes expected API
//   - Path convention (relative-to-data/, regression-guarding the PR #791 bug)
//   - Dashboard HTML mounts the panel
//
// Run: node test/place-chas-coverage-panel.test.js

'use strict';

const fs   = require('fs');
const path = require('path');

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log('  ✅ PASS: ' + message);
    passed++;
  } else {
    console.error('  ❌ FAIL: ' + message);
    failed++;
  }
}

function readRel(rel) {
  return fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
}

console.log('\n[test] place-chas-coverage-panel.js structure');
const panelSrc = readRel('js/place-chas-coverage-panel.js');
assert(/window\.PlaceChasCoveragePanel\s*=\s*\{/.test(panelSrc),
  'attaches PlaceChasCoveragePanel to window');
assert(/function\s+init\s*\(/.test(panelSrc),
  'defines init()');
assert(/function\s+render\s*\(/.test(panelSrc),
  'defines render()');

console.log('\n[test] No double-data/ prefix bug (PR #791 regression guard)');
assert(!/baseData\s*\(\s*['"]data\//.test(panelSrc),
  'no path passed to baseData() starts with "data/"');
assert(/STATS_PATH\s*=\s*['"]hna\//.test(panelSrc),
  'STATS_PATH starts with hna/ (relative to data/)');

console.log('\n[test] Dashboard HTML wires the panel');
const html = readRel('dashboard-data-quality.html');
assert(/place-chas-coverage-panel\.js/.test(html),
  'dashboard-data-quality.html includes place-chas-coverage-panel.js');
assert(/id="placeChasCoverage"/.test(html),
  'dashboard has #placeChasCoverage container');
assert(/Place-Level Data Coverage/.test(html),
  'dashboard has "Place-Level Data Coverage" heading');

console.log('\n[test] Coverage data file structure');
const stats = JSON.parse(readRel('data/hna/place-chas-coverage-stats.json'));
assert(stats.totals && typeof stats.totals.coverage_pct === 'number',
  'stats.totals.coverage_pct is numeric');
assert(stats.totals.coverage_pct >= 85,
  'coverage_pct ≥ 85% floor');
assert(Array.isArray(stats.uncovered_places),
  'uncovered_places is an array');
assert(typeof stats.by_county === 'object',
  'by_county is an object');
// PR #791 guard: a registry duplicate (phantom GEOID) must never fall back to county data. The registry has since
// dropped all 31 phantom GEOIDs, so the guard checks that none is uncovered, instead of counting alias hits.
const phantom = Object.keys(JSON.parse(readRel('data/hna/place-phantom-aliases.json')).aliases || {});
assert(phantom.length >= 25, 'phantom alias list still loaded (' + phantom.length + ')');
assert(!stats.uncovered_places.some((p) => phantom.includes(p.geoid)),
  'no phantom GEOID falls back to county data (regression guard for PR #791)');

console.log('\n[test] HUD place file vs tract split');
assert(Number.isFinite(stats.totals.hud_place_file) && Number.isFinite(stats.totals.tract_split),
  'stats count places from HUD\'s own place file and places split from tracts');
assert(stats.totals.hud_place_file + stats.totals.tract_split === stats.totals.covered_direct,
  'HUD place file + tract split = places with their own CHAS record');
const pcSrc = JSON.parse(readRel('data/hna/place-chas.json')).places;
const hudCount = Object.values(pcSrc).filter((p) => p.source === 'hud-place-file' && (p.summary.total_renter_hh + p.summary.total_owner_hh) > 0).length;
assert(stats.totals.hud_place_file === hudCount, 'hud_place_file (' + stats.totals.hud_place_file + ') matches place-chas.json (' + hudCount + ')');
// Render the panel and tie each card's count to the data, not to its wording.
const vm = require('vm');
const ctx = { document: { readyState: 'complete', getElementById: () => null, addEventListener() {} }, console };
ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(panelSrc, ctx);
const mount = { innerHTML: '' };
ctx.PlaceChasCoveragePanel.render(mount, stats);
const card = (b) => { const m = mount.innerHTML.match(new RegExp('data-bucket="' + b + '" data-count="(\\d+)"')); return m ? +m[1] : null; };
assert(card('hud-place-file') === hudCount, 'the HUD place-file card shows ' + card('hud-place-file') + ', place-chas.json has ' + hudCount);
const splitCount = Object.values(pcSrc).filter((p) => p.source !== 'hud-place-file' && (p.summary.total_renter_hh + p.summary.total_owner_hh) > 0).length;
assert(card('tract-split') === splitCount, 'the tract-split card shows ' + card('tract-split') + ', place-chas.json has ' + splitCount);
assert(card('place-direct') === null, 'with both counts present the panel does not show the single place-level card');
const shown = ['hud-place-file', 'tract-split', 'alias', 'zero', 'county-fallback'].reduce((a, b) => a + card(b), 0);
assert(shown === stats.totals.registry_places, 'the cards add up to every registry place (' + shown + ' of ' + stats.totals.registry_places + ')');

console.log('\n[test] Per-county arithmetic reconciles');
const sumOfBuckets = (
  stats.totals.covered_direct +
  stats.totals.covered_via_alias +
  stats.totals.covered_with_zero_apportion +
  stats.totals.uncovered_county_fallback
);
assert(sumOfBuckets === stats.totals.registry_places,
  `buckets sum (${sumOfBuckets}) === registry_places (${stats.totals.registry_places})`);

console.log('\n=========================================');
console.log('Results: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);
