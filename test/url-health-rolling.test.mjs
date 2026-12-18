// The running list of links broken two weeks or more
// (scripts/audit/url-health-rolling.mjs, posted weekly by url-health-weekly.yml).
// It must agree with the health cache: every row it lists failed 2+ sweeps
// with status broken or timeout and is still used by a file, and every such
// link is listed. Bot blocks (auth, ratelimit) never appear.
//
// Non-vacuity is on the scan (health records and file urls inspected), never on
// broken links existing: an empty list is the goal. Failing-link behaviour is
// tested on a fixture cache built from urls the repo really uses.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const run = (...args) => execFileSync('node', ['scripts/audit/url-health-rolling.mjs', ...args], { encoding: 'utf8' });
let pass = 0;
const ok = (name, fn) => { fn(); pass++; console.log('  ✓ ' + name); };

// Live cache: agreement with data/url-health.json.
const health = JSON.parse(fs.readFileSync('data/url-health.json', 'utf8')).byUrl;
const live = JSON.parse(run('--json'));
ok('the scan inspected health records and file urls', () => {
  assert.equal(live.inspected, Object.keys(health).length);
  assert.ok(live.inspected > 100, 'only ' + live.inspected + ' health records');
  assert.ok(live.urlsInFiles > 100, 'only ' + live.urlsInFiles + ' urls found in files');
});
ok('every listed link failed two sweeps or more, broken or timeout, per url-health.json', () => {
  for (const r of live.rows) {
    const h = health[r.url];
    assert.ok(h && ['broken', 'timeout'].includes(h.status) && h.consecutiveFailures >= 2, r.url);
    assert.equal(r.weeksFailing, h.consecutiveFailures);
    assert.ok(r.usedIn.length > 0, r.url + ' names no file');
  }
});

// Fixture cache: one url from each scanned scope, in every state.
const lr = fs.readFileSync('data/hna/local-resources.json', 'utf8');
const lrUrl = JSON.parse(lr)['place:0873825'].housingLead.url;
const docsMd = fs.readFileSync('docs/DATA-SOURCES.md', 'utf8');
const docUrl = (docsMd.match(/https:\/\/[^\s)\]>"']+/) || [])[0];
// A url written in backticks in docs/ (Codex P2 on #3417): the sweep stores it
// sanitized, so the usage map must use the same key.
const tickMd = fs.readFileSync('docs/MARKET-RENT-AND-KALSHI.md', 'utf8');
const tickUrl = ((tickMd.match(/`(https:\/\/drive\.google\.com\/[^`]+)`/) || [])[1]);
assert.ok(lrUrl && docUrl && tickUrl, 'fixture urls not found');
const fixture = {
  lastSweepAt: '2026-12-18T00:00:00Z',
  byUrl: {
    [lrUrl]: { status: 'broken', httpStatus: 404, consecutiveFailures: 3, lastOkAt: null },
    [docUrl]: { status: 'timeout', httpStatus: null, consecutiveFailures: 2, lastOkAt: '2026-11-01T00:00:00Z' },
    [tickUrl]: { status: 'broken', httpStatus: 404, consecutiveFailures: 4, lastOkAt: null },
    'https://example.invalid/not-used-anywhere': { status: 'broken', httpStatus: 404, consecutiveFailures: 9 },
    'https://example.invalid/one-week': { status: 'broken', httpStatus: 404, consecutiveFailures: 1 },
    'https://www.ibm.com/': { status: 'auth', httpStatus: 403, consecutiveFailures: 9 },
  },
};
const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'uhr-')), 'health.json');
fs.writeFileSync(tmp, JSON.stringify(fixture));
const fx = JSON.parse(run('--json', '--health', tmp));
ok('a long-failing link in local-resources.json is listed with its place key', () => {
  const r = fx.rows.find((x) => x.url === lrUrl);
  assert.ok(r, lrUrl + ' not listed');
  assert.ok(r.usedIn.includes('data/hna/local-resources.json → place:0873825'), r.usedIn.join(', '));
  assert.equal(r.lastOkAt, 'never');
});
ok('a long-failing link in docs/ is listed', () => {
  const r = fx.rows.find((x) => x.url === docUrl);
  assert.ok(r, docUrl + ' not listed');
  assert.ok(r.usedIn.some((u) => u.startsWith('docs/')), r.usedIn.join(', '));
});
ok('a long-failing link written in backticks in docs/ is listed', () => {
  assert.ok(fx.rows.some((x) => x.url === tickUrl), tickUrl + ' not listed');
});
ok('unused, one-week and bot-blocked links are left out', () => {
  assert.deepEqual(fx.rows.map((r) => r.url).sort(), [lrUrl, docUrl, tickUrl].sort());
});
ok('the count in the issue text matches the rows', () => {
  const md = run('--health', tmp);
  assert.ok(md.startsWith('**3** link(s)'), md.slice(0, 40));
  assert.ok(md.includes('2 of them have never opened'), md.slice(0, 200));
});
console.log('url-health-rolling: PASS (' + pass + ' checks; live list ' + live.rows.length + ' links)');
