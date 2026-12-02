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

// data/market/displacement-baseline-tracts.json: DOLA's four baseline displacement indicators by tract, built from the
// file above with chas_tract_co.json and acs_tract_metrics_co.json (scripts/hna/build_displacement_baseline.py).
test('the baseline displacement file is built from the sources\' current vintages and adds up', () => {
  const base = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/market/displacement-baseline-tracts.json'), 'utf8'));
  const meta = f => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/market', f), 'utf8')).meta.vintage;
  assert.deepEqual(base.meta.order, ['low', 'rent', 'rburd', 'pre1970']);
  // A refresh to a new ACS or CHAS year fails here until the file is rebuilt (python3 scripts/hna/build_displacement_baseline.py);
  // within a vintage the counts don't move, and --check (npm run check:displacement-baseline) compares every one.
  assert.deepEqual(base.meta.vintages, { chas: meta('chas_tract_co.json'), acs: meta('acs_tract_metrics_co.json'), built: meta('acs_tract_year_built_co.json') },
    'a source has a new vintage: rebuild data/market/displacement-baseline-tracts.json');
  assert.ok(Object.keys(base.tracts).length >= doc.records.length);
  const sums = [[0, 0], [0, 0], [0, 0], [0, 0]];
  for (const [g, v] of Object.entries(base.tracts)) {
    assert.match(g, /^08\d{9}$/);
    v.forEach((x, i) => { if (x) { assert.ok(x[0] >= 0 && x[0] <= x[1], g + ' count outside its universe'); sums[i][0] += x[0]; sums[i][1] += x[1]; } });
  }
  ['low', 'rent', 'rburd', 'pre1970'].forEach((k, i) => assert.equal(base.state[k], Math.round(sums[i][0] / sums[i][1] * 1e4) / 1e4, k));
});
