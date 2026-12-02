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
