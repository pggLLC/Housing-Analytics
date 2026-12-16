'use strict';
// Renter households by income, by tract, from ACS B25118 (COHO methods review, item 11): the builder's reading of the
// Census codes on made-up rows, then the committed file.
// Usage: node test/acs-tract-renter-income.test.js
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const failures = [];
let passed = 0;
const check = (ok, msg) => { if (ok) passed++; else failures.push(msg); };

// 1. The builder on made-up rows (not Census records): a code is null, never 0; ranges must add to the total.
// Every source column carries its own value (owner cells too, margins too), so a column read out of order shows.
const EDGES = [0, 5000, 10000, 15000, 20000, 25000, 35000, 50000, 75000, 100000, 150000, null];
const head = ['GEO_ID'].concat(...Array.from({ length: 25 }, (_, i) => ['B25118_E' + String(i + 1).padStart(3, '0'), 'B25118_M' + String(i + 1).padStart(3, '0')])).join('|');
const good = [66, 7, 2, 9, 4, 11, 1, 8, 3, 10, 5, 6];
const marginOf = (n) => 500 + n;
const row = (gid, renters) => [gid].concat(...Array.from({ length: 25 }, (_, i) => { const n = i + 1; const e = n === 14 ? renters[0] : n >= 15 ? renters[n - 14] : 1000 + n; return [String(e), String(marginOf(n))]; })).join('|');
const wantMoe = [14].concat(Array.from({ length: 11 }, (_, i) => 15 + i)).map(marginOf);
const coded = good.slice(); coded[3] = -666666666;
const py = (lines) => execFileSync('python3', ['-c', `
import io, json, sys
sys.path.insert(0, 'scripts/market')
import build_acs_tract_renter_income as b
try:
    print(json.dumps(b.build(io.StringIO(sys.stdin.read()))))
except ValueError as e:
    print(json.dumps({'error': str(e)}))
`], { cwd: root, input: lines.join('\n'), encoding: 'utf8' });
const many = (r) => [head].concat(Array.from({ length: 1400 }, (_, i) => row('1400000US08999' + String(i).padStart(6, '0'), r)), row('0500000US08001', good));
const built = JSON.parse(py(many(good)));
const ok = built.tracts || {};
check(ok['08999000000'] && JSON.stringify(ok['08999000000'].hh) === JSON.stringify(good), 'a tract row is [renter households, eleven ranges] in the published column order');
check(ok['08999000000'] && JSON.stringify(ok['08999000000'].moe) === JSON.stringify(wantMoe), 'margins are read from their own columns, in the same order');
check(JSON.stringify(built.meta && built.meta.edges) === JSON.stringify(EDGES), 'the builder labels the eleven ranges with the Census dollar edges, the last open');
check(!ok['08001'], 'only tracts are kept');
const withCode = JSON.parse(py(many(coded))).tracts || {};
check(withCode['08999000000'] && withCode['08999000000'].hh[3] === null, 'a Census code is null, never 0');
const bad = good.slice(); bad[1] = 50;
check(/do not add/.test((JSON.parse(py(many(bad))).error) || ''), 'ranges that do not add to the total stop the build');
check(/Missing Colorado tracts/.test((JSON.parse(py([head, row('1400000US08999000001', good)])).error) || ''), 'a short source stops the build');

// 2. The committed file.
const f = JSON.parse(fs.readFileSync(path.join(root, 'data/market/acs_tract_renter_income_co.json'), 'utf8'));
const tracts = Object.entries(f.tracts);
check(f.meta.table === 'B25118' && f.meta.fields.length === 12 && JSON.stringify(f.meta.edges) === JSON.stringify(EDGES) && f.meta.tract_count === tracts.length && tracts.length >= 1400, 'meta names the table, its twelve fields and edges, and the tract count');
check(tracts.every(([g, r]) => /^08\d{9}$/.test(g) && r.hh.length === 12 && r.moe.length === 12), 'every row is a Colorado tract with twelve counts and margins');
check(tracts.every(([, r]) => r.hh[0] == null || r.hh.slice(1).some((v) => v == null) || r.hh.slice(1).reduce((a, b) => a + b, 0) === r.hh[0]), 'published ranges add to the renter households');
const acs = JSON.parse(fs.readFileSync(path.join(root, 'data/market/acs_tract_metrics_co.json'), 'utf8'));
const rh = {}; (acs.tracts || []).forEach((t) => { rh[t.geoid] = t.renter_hh; });
const same = tracts.filter(([g, r]) => rh[g] != null && r.hh[0] === rh[g]).length;
check(same / tracts.length > 0.95, 'renter households match the ACS tract file (' + same + ' of ' + tracts.length + ')');

if (failures.length) { console.log('acs tract renter income: FAIL\n  ' + failures.join('\n  ')); process.exit(1); }
console.log('acs tract renter income: ' + passed + ' checks passed');
