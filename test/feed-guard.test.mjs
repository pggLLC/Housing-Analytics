#!/usr/bin/env node
// Feed guard (scripts/audit/feed-guard.mjs): the data bots' check before they commit.
// Self-updating plan, stop 2 (paul 28 Dec 2026). Each case is run against a throwaway git
// repo so the "copy on main" comparison is real, and each case proves its mutation applied.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { run, countOf, checkFeed } from '../scripts/audit/feed-guard.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const fail = (m) => { console.error(`  ✗ ${m}`); failures += 1; };
const ok = (m) => console.log(`  ✓ ${m}`);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feed-guard-'));
const git = (...a) => execFileSync('git', a, { cwd: tmp, stdio: 'ignore' });
git('init', '-q');
git('config', 'user.email', 't@example.com');
git('config', 'user.name', 't');
const rulesFile = path.join(tmp, 'rules.json');
fs.writeFileSync(rulesFile, JSON.stringify({ rules: {
  'feed.json': { count: 'keys:series', countWhere: { field: 'status', in: ['ok'] }, min: 3, maxDrop: 0.25,
    ranges: [{ path: 'median', min: 100, max: 900 }] },
} }));
const series = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`s${i}`, { status: 'ok' }]));
const write = (doc) => fs.writeFileSync(path.join(tmp, 'feed.json'), JSON.stringify(doc));
write({ series: series(8), median: 500 });
git('add', '.');
git('commit', '-qm', 'base');

const quiet = { cwd: tmp, log: () => {}, err: () => {} };
const guard = () => run(['--rules', rulesFile, '--', 'feed.json', 'other.json'], quiet);
const read = () => JSON.parse(fs.readFileSync(path.join(tmp, 'feed.json'), 'utf8'));

// Passing cases.
write({ series: series(8), median: 520 });
if (read().median !== 520) fail('mutation did not apply (same count)');
guard() === 0 ? ok('same count, new value: passes') : fail('same count was refused');
write({ series: series(7), median: 500 });
guard() === 0 ? ok('a drop inside maxDrop (8 to 7) passes') : fail('a small drop was refused');

// Failing cases, one per rule.
const cases = [
  ['nothing fetched (0 series)', { series: {}, median: 500 }],
  ['below the minimum (2 series)', { series: series(2), median: 500 }],
  ['a drop past maxDrop (8 to 4)', { series: series(4), median: 500 }],
  ['countWhere: series present but none ok', { series: Object.fromEntries(Object.keys(series(8)).map((k) => [k, { status: 'awaiting_release' }])), median: 500 }],
  ['a range value out of bounds', { series: series(8), median: 50 }],
  ['a missing range value', { series: series(8) }],
  ['the counted key is missing', { median: 500 }],
];
for (const [name, doc] of cases) {
  write(doc);
  if (JSON.stringify(read()) !== JSON.stringify(doc)) { fail(`mutation did not apply: ${name}`); continue; }
  guard() === 1 ? ok(`fails: ${name}`) : fail(`did not fail: ${name}`);
}
fs.writeFileSync(path.join(tmp, 'feed.json'), '{not json');
guard() === 1 ? ok('fails: file is not JSON') : fail('broken JSON passed');

// A confirmed empty result passes; an unconfirmed one still fails (Codex, #3536).
fs.writeFileSync(rulesFile, JSON.stringify({ rules: { 'feed.json': { count: 'keys:events', min: 1, allowZeroWhen: 'len:dropped_settled' } } }));
write({ events: {}, dropped_settled: ['a-settled-market'] });
guard() === 0 ? ok('zero events with settled markets listed passes (all settled)') : fail('a confirmed all-settled refresh was refused');
write({ events: {}, dropped_settled: [] });
guard() === 1 ? ok('zero events with nothing settled fails') : fail('an empty unconfirmed refresh passed');
write({ events: {} });
guard() === 1 ? ok('zero events with no dropped_settled key fails') : fail('an empty refresh with no confirmation passed');

// An unguarded path passes, and a bad rules file is a usage error, not a pass.
run(['--rules', rulesFile, '--', 'other.json'], quiet) === 0 ? ok('a path with no rule passes') : fail('an unguarded path failed');
run(['--rules', path.join(tmp, 'missing.json'), '--', 'feed.json'], quiet) === 2 ? ok('a missing rules file exits 2') : fail('a missing rules file did not exit 2');

// countOf shape handling.
countOf({ a: [1, 2] }, 'len:a') === 2 ? ok('len counts an array') : fail('len count wrong');
countOf({ a: [1, 2] }, 'keys:a') === null ? ok('keys on an array is a wrong shape (null)') : fail('keys on an array should be null');

// The real rules file parses, names only files that exist, and every real file passes today.
const real = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/audit/feed-guard.json'), 'utf8')).rules;
const files = Object.keys(real);
files.length >= 8 ? ok(`real rules cover ${files.length} feeds`) : fail(`real rules cover only ${files.length} feeds`);
for (const f of files) if (!fs.existsSync(path.join(ROOT, f))) fail(`rule names a file that does not exist: ${f}`);
run(['--', ...files], { cwd: ROOT, log: () => {}, err: (m) => console.error(m) }) === 0
  ? ok('every guarded feed on this checkout passes') : fail('a guarded feed on this checkout fails its own rule');

// The shared commit scripts and the two direct committers call the guard before committing.
for (const [file, before] of [
  ['scripts/push-data-commit.sh', 'git add -- "${PATHS[@]}"'],
  ['scripts/commit-with-derived-chain.sh', 'git add -- "${INPUTS[@]}"'],
  ['.github/workflows/fetch-fred-data.yml', 'git add data/fred-data.json'],
  ['.github/workflows/fetch-census-acs.yml', 'git add data/census-acs-state.json'],
]) {
  const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const g = src.indexOf('scripts/audit/feed-guard.mjs');
  const a = src.indexOf(before);
  g !== -1 && a !== -1 && g < a ? ok(`${file} runs the guard before it commits`) : fail(`${file} does not run the guard before "${before}"`);
}

// Vintage (29 Dec 2026): a refresh that fell back to an older ACS year must not commit.
{
  const vr = { count: 'keys:counties', min: 2, maxDrop: 0, vintage: { path: 'meta.dataset', sameYear: ['counties.*.acs_year', 'statewide.acs_year'] } };
  const doc = (y, rowY, stY) => ({ meta: { dataset: `${y}/acs/acs5` }, statewide: { acs_year: stY }, counties: { A: { acs_year: rowY }, B: { acs_year: rowY } } });
  const same = checkFeed('co.json', doc(2024, 2024, 2024), doc(2024, 2024, 2024), vr);
  same.length === 0 ? ok('vintage: the same year passes') : fail(`vintage: the same year failed (${same.join('; ')})`);
  const newer = checkFeed('co.json', doc(2025, 2025, 2025), doc(2024, 2024, 2024), vr);
  newer.length === 0 ? ok('vintage: a newer year passes') : fail(`vintage: a newer year failed (${newer.join('; ')})`);
  const older = checkFeed('co.json', doc(2023, 2023, 2024), doc(2024, 2024, 2024), vr);
  older.some((p) => /went back from 2024 to 2023/.test(p)) ? ok('vintage: falling back to an older year fails') : fail('vintage: an older year passed');
  older.some((p) => /statewide\.acs_year are not 2023/.test(p)) ? ok('vintage: a statewide year that differs from the rows fails') : fail('vintage: mixed statewide year passed');
  const realRule = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/audit/feed-guard.json'), 'utf8')).rules['data/co-county-demographics.json'];
  realRule && realRule.vintage ? ok('data/co-county-demographics.json has a vintage rule') : fail('data/co-county-demographics.json has no vintage rule');
}

fs.rmSync(tmp, { recursive: true, force: true });
if (failures) { console.error(`feed-guard: ${failures} failure(s)`); process.exit(1); }
console.log('feed-guard: all checks pass');
