'use strict';
// The data refresh never replaces the committed county file with an older ACS vintage
// (29 Dec 2026: an HTTP 524 on ACS 2024 fell back to 2023 and broke county-demographics-contract).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { committedAcsYear } = require('../scripts/refresh-data-pipeline.js');
const src = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'refresh-data-pipeline.js'), 'utf8');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acs-'));
const f = path.join(dir, 'co.json');
fs.writeFileSync(f, JSON.stringify({ meta: { dataset: '2024/acs/acs5' } }));
assert.strictEqual(committedAcsYear(f), 2024, 'reads the year from meta.dataset');
fs.writeFileSync(f, '{not json');
assert.strictEqual(committedAcsYear(f), null, 'a broken file gives null');
assert.strictEqual(committedAcsYear(path.join(dir, 'missing.json')), null, 'a missing file gives null');
assert.ok(/year < committedYear\)[\s\S]{0,200}continue;/.test(src), 'the fetch loop skips years older than the committed file');

const committed = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'co-county-demographics.json'), 'utf8'));
const y = committedAcsYear(path.join(__dirname, '..', 'data', 'co-county-demographics.json'));
const rows = Object.values(committed.counties || {});
assert.ok(rows.length === 64 && rows.every((r) => r.acs_year === y), 'every committed county row is the file\u2019s ACS ' + y);
console.log('county-demographics-no-downgrade: PASS');
