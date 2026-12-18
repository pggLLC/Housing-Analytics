// The running list of links broken two weeks or more
// (scripts/audit/url-health-rolling.mjs, posted weekly by url-health-weekly.yml).
// It must agree with data/url-health.json: every row it lists failed 2+ sweeps
// with status broken or timeout and is still used by a file, and every such
// link is listed. Bot blocks (auth, ratelimit) never appear.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const health = JSON.parse(fs.readFileSync('data/url-health.json', 'utf8')).byUrl;
const out = JSON.parse(execFileSync('node', ['scripts/audit/url-health-rolling.mjs', '--json'], { encoding: 'utf8' }));
let pass = 0;
const ok = (name, fn) => { fn(); pass++; console.log('  ✓ ' + name); };

ok('the scan found failing links to check', () => assert.ok(out.rows.length > 0));
ok('every listed link failed two sweeps or more, broken or timeout, per url-health.json', () => {
  for (const r of out.rows) {
    const h = health[r.url];
    assert.ok(h, r.url + ' not in url-health.json');
    assert.ok(['broken', 'timeout'].includes(h.status), r.url + ' is ' + h.status);
    assert.ok(h.consecutiveFailures >= 2, r.url + ' failed only ' + h.consecutiveFailures);
    assert.equal(r.weeksFailing, h.consecutiveFailures);
    assert.ok(r.usedIn.length > 0, r.url + ' names no file');
  }
});
ok('a link listed in local-resources.json names its place key', () => {
  const lr = out.rows.flatMap((r) => r.usedIn).filter((u) => u.startsWith('data/hna/local-resources.json'));
  for (const u of lr) assert.match(u, / → (place|county|state):\d+$/, u);
});
ok('every long-failing link still used in local-resources.json is listed', () => {
  const text = fs.readFileSync('data/hna/local-resources.json', 'utf8');
  const listed = new Set(out.rows.map((r) => r.url));
  for (const [url, h] of Object.entries(health)) {
    if (!['broken', 'timeout'].includes(h.status) || h.consecutiveFailures < 2) continue;
    if (!text.includes(JSON.stringify(url))) continue;
    assert.ok(listed.has(url), url + ' is failing but not listed');
  }
});
ok('the count in the issue text matches the rows', () => {
  const md = execFileSync('node', ['scripts/audit/url-health-rolling.mjs'], { encoding: 'utf8' });
  assert.ok(md.startsWith('**' + out.rows.length + '**'), md.slice(0, 40));
});
console.log('url-health-rolling: PASS (' + pass + ' checks, ' + out.rows.length + ' links)');
