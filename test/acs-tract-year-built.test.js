'use strict';
// data/market/acs_tract_year_built_co.json: homes built before 1970 by tract (ACS 2024 B25034), the fourth of
// DOLA's baseline displacement indicators (Output VI). Built by scripts/market/build_tract_year_built.py.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const doc = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/market/acs_tract_year_built_co.json'), 'utf8'));

test('every Colorado tract, with pre-1970 homes never above all homes', () => {
  assert.ok(doc.records.length >= 1400, 'tract count ' + doc.records.length);
  assert.match(doc.meta.source, /B25034/);
  assert.equal(doc.meta.vintage, '2020-2024');
  const seen = new Set();
  for (const r of doc.records) {
    assert.match(r.geoid, /^08\d{9}$/);
    assert.ok(!seen.has(r.geoid), 'duplicate ' + r.geoid);
    seen.add(r.geoid);
    if (r.pre1970 != null && r.total != null) assert.ok(r.pre1970 <= r.total, r.geoid);
  }
});

test('the same tracts as the CHAS tract file the State check reads beside it', () => {
  const chas = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/market/chas_tract_co.json'), 'utf8'));
  const a = new Set(doc.records.map(r => r.geoid));
  const missing = chas.records.map(r => r.tract_geoid).filter(g => !a.has(g));
  assert.deepEqual(missing, []);
});

// data/hna/displacement-baseline-tracts.json: DOLA's four baseline displacement indicators by tract, built from the
// file above with chas_tract_co.json and acs_tract_metrics_co.json (scripts/hna/build_displacement_baseline.py).
test('the baseline displacement file agrees with its three sources', () => {
  const base = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/hna/displacement-baseline-tracts.json'), 'utf8'));
  const chas = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/market/chas_tract_co.json'), 'utf8'));
  const acsDoc = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/market/acs_tract_metrics_co.json'), 'utf8'));
  assert.deepEqual(base.meta.order, ['low', 'rent', 'rburd', 'pre1970']);
  assert.equal(Object.keys(base.tracts).length, doc.records.length);
  const C = Object.fromEntries(chas.records.map(r => [r.tract_geoid, r]));
  const A = Object.fromEntries((acsDoc.tracts || acsDoc.records).map(r => [r.geoid, r]));
  const B = Object.fromEntries(doc.records.map(r => [r.geoid, r]));
  const sums = [[0, 0], [0, 0], [0, 0], [0, 0]];
  for (const [g, v] of Object.entries(base.tracts)) {
    const c = C[g], s = c && c.summary;
    if (v[2]) assert.deepEqual(v[2], [s.renter_cb30_count, s.total_renter_hh], g + ' rburd');
    if (v[1]) assert.deepEqual(v[1], [A[g].renter_hh, A[g].total_hh], g + ' rent');
    if (v[3]) assert.deepEqual(v[3], [B[g].pre1970, B[g].total], g + ' pre1970');
    v.forEach((x, i) => { if (x) { assert.ok(x[0] <= x[1], g + ' count above universe'); sums[i][0] += x[0]; sums[i][1] += x[1]; } });
  }
  ['low', 'rent', 'rburd', 'pre1970'].forEach((k, i) => assert.equal(base.state[k], Math.round(sums[i][0] / sums[i][1] * 1e4) / 1e4, k));
});
