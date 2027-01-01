// Tests for scripts/audit/funding-watch-repeats.js: the funding watch does not report
// the same change twice while the refreshed baseline waits in an unmerged update PR.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { reportKey, keyMark, alreadyReported, REPEAT_WINDOW_DAYS } = require('../scripts/audit/funding-watch-repeats.js');

const MARKER = '<!-- funding-watch:guide:chfa-colorado-state-ahtc -->';
const REPORT = '# Funding page changed: [guide:chfa-colorado-state-ahtc](https://chfainfo.com/x)\n\nLines added:\n```\n2026 State AHTC report\n```';

// A fake of the two GitHub calls the check makes.
function fakeGithub({ closed = [], comments = {} } = {}) {
  const calls = [];
  const listForRepo = async (p) => { calls.push(['listForRepo', p]); return closed; };
  const listComments = async (p) => { calls.push(['listComments', p]); return comments[p.issue_number] || []; };
  return { calls, rest: { issues: { listForRepo, listComments } }, paginate: (fn, p) => fn(p) };
}
const args = (github, extra = {}) => ({ github, owner: 'o', repo: 'r', marker: MARKER, key: reportKey(REPORT), now: new Date('2026-12-31T12:00:00Z'), ...extra });

test('the key ignores run times and trailing spaces, and changes with any line', () => {
  const a = reportKey(`# 3 more changed funding pages (2026-12-30T05:34:00Z)\n- x  `);
  assert.equal(a, reportKey(`# 3 more changed funding pages (2026-12-31T06:37:06.123Z)\n- x`));
  assert.notEqual(reportKey(REPORT), reportKey(REPORT.replace('2026 State', '2027 State')));
  assert.match(keyMark(reportKey(REPORT)), /^<!-- funding-watch-key:[0-9a-f]{16} -->$/);
});

test('a report already closed is not opened again (#3603 then #3612)', async () => {
  const gh = fakeGithub({ closed: [{ number: 3603, body: `${MARKER}\n${keyMark(reportKey(REPORT))}\n\n${REPORT}` }] });
  assert.equal(await alreadyReported(args(gh)), true);
  const [, p] = gh.calls.find(c => c[0] === 'listForRepo');
  assert.equal(p.state, 'closed');
  assert.equal(p.since, new Date(Date.parse('2026-12-31T12:00:00Z') - REPEAT_WINDOW_DAYS * 86400000).toISOString());
});

test('the same report is not commented again on its open issue (#2789)', async () => {
  const open = { number: 2789, body: `${MARKER}\n\nolder report` };
  const gh = fakeGithub({ comments: { 2789: [{ body: `${MARKER}\n${keyMark(reportKey(REPORT))}\n\n${REPORT}` }] } });
  assert.equal(await alreadyReported(args(gh, { openIssue: open })), true);
});

test('a new change, or the same words under another page, is still reported', async () => {
  const gh = fakeGithub({
    closed: [
      { number: 1, body: `${MARKER}\n${keyMark(reportKey('an earlier, different change'))}` },
      { number: 2, body: `<!-- funding-watch:dola-prop123 -->\n${keyMark(reportKey(REPORT))}` },
      { number: 3, pull_request: {}, body: `${MARKER}\n${keyMark(reportKey(REPORT))}` },
    ],
  });
  assert.equal(await alreadyReported(args(gh)), false);
  assert.equal(await alreadyReported(args(fakeGithub())), false, 'nothing reported before');
});

test('the workflow checks before posting and stamps every part with the key', () => {
  const yml = fs.readFileSync(new URL('../.github/workflows/chfa-qap-watch.yml', import.meta.url), 'utf8');
  const post = yml.slice(yml.indexOf('async function post('), yml.indexOf('const programLines'));
  assert.ok(post.length > 100, 'post() found');
  assert.ok(post.indexOf('repeats.alreadyReported(') < post.indexOf('splitBody(body)'), 'checked before anything is posted');
  assert.match(post, /\[marker, repeats\.keyMark\(key\),/, 'each part carries the key');
  assert.match(yml, /require\(`\$\{process\.env\.GITHUB_WORKSPACE\}\/scripts\/audit\/funding-watch-repeats\.js`\)/);
});
