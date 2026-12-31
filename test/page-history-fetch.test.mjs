#!/usr/bin/env node
// Page dates in a partial clone (deploy.yml: filter: blob:none) download the old page versions
// they read in batched rounds (scripts/lib/page-history-fetch.mjs) instead of one request per
// version. This checks that batching never changes a date, that a failed batch is retried, and
// that a batch that keeps failing still stops the build.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { contentChangedDate, datePages, FIRST_ROUND_VERSIONS, parseHistory, visibleText } from '../scripts/lib/page-dates.mjs';
import { gitRunner, pageHistoryPrefetcher, RETRY_WAITS_MS, withRetries } from '../scripts/lib/page-history-fetch.mjs';

// --- datePages without git ---------------------------------------------------------------
// Page "deep" keeps the same text for 8 versions, so it needs several rounds; "quick" changes
// at once; "gone" has a version that cannot be read (unknown date, never guessed).
const texts = new Map();
const historyOf = (rel, list) => list.map(([sha, date, text]) => { texts.set(`${sha}:${rel}`, text); return { sha, date }; });
const history = new Map([
  ['deep.html', historyOf('deep.html', [
    ['d9', '2026-12-09', 'same'], ['d8', '2026-12-08', 'same'], ['d7', '2026-12-07', 'same'], ['d6', '2026-12-06', 'same'],
    ['d5', '2026-12-05', 'same'], ['d4', '2026-12-04', 'same'], ['d3', '2026-12-03', 'same'], ['d2', '2026-12-02', 'same'],
    ['d1', '2026-12-01', 'older words']])],
  ['quick.html', historyOf('quick.html', [['q2', '2026-11-02', 'new'], ['q1', '2026-11-01', 'old']])],
  ['gone.html', historyOf('gone.html', [['g2', '2026-10-02', 'kept'], ['g1', '2026-10-01', null]])],
  ['one.html', historyOf('one.html', [['o1', '2026-09-01', 'only']])]
]);
const readText = async (rel, sha) => texts.get(`${sha}:${rel}`) ?? null;

const expected = new Map();
for (const [rel, commits] of history) {
  const date = await contentChangedDate(commits, (sha) => readText(rel, sha));
  if (date) expected.set(rel, date);
}
assert.deepEqual(expected, new Map([['deep.html', '2026-12-02'], ['quick.html', '2026-11-02'], ['one.html', '2026-09-01']]));

// A full clone (no prefetch): one pass, the same dates as reading every page in turn.
assert.deepEqual(await datePages(history, readText), expected);

// A partial clone: rounds of 3, 6, 12 ... versions per undated page, and no page ever reads a
// version that a round has not fetched yet.
const fetched = new Set();
const rounds = [];
const prefetch = async (pairs) => {
  rounds.push(pairs.map(([sha, rel]) => `${rel}@${sha}`));
  for (const [sha, rel] of pairs) fetched.add(`${sha}:${rel}`);
};
const guardedRead = async (rel, sha) => {
  assert(fetched.has(`${sha}:${rel}`), `${rel} read ${sha} before any round fetched it`);
  return readText(rel, sha);
};
assert.deepEqual(await datePages(history, guardedRead, prefetch), expected, 'batched rounds must give the same dates');
assert.equal(FIRST_ROUND_VERSIONS, 3);
assert.deepEqual(rounds[0], ['deep.html@d9', 'deep.html@d8', 'deep.html@d7', 'quick.html@q2', 'quick.html@q1',
  'gone.html@g2', 'gone.html@g1', 'one.html@o1'], 'round 1: the newest 3 versions of every page');
assert.deepEqual(rounds[1], ['deep.html@d6', 'deep.html@d5', 'deep.html@d4', 'deep.html@d3', 'deep.html@d2', 'deep.html@d1'],
  'round 2: only the undated page, the next 6 versions');
assert.equal(rounds.length, 2);

// A prefetch that fails stops dating: no page is dated from part of its history.
await assert.rejects(datePages(history, guardedRead, async () => { throw new Error('network down'); }), /network down/);

// --- retries -----------------------------------------------------------------------------
assert.deepEqual(RETRY_WAITS_MS, [5000, 15000, 45000]);
{
  const waited = [];
  const logged = [];
  let tries = 0;
  const result = await withRetries(async () => { if (++tries < 3) throw new Error(`fail ${tries}`); return 'ok'; },
    { wait: async (ms) => waited.push(ms), log: (line) => logged.push(line) });
  assert.equal(result, 'ok');
  assert.equal(tries, 3);
  assert.deepEqual(waited, [5000, 15000], 'waits 5 s, then 15 s');
  assert.match(logged[0], /try 1 of 4: fail 1/);
}
{
  const waited = [];
  let tries = 0;
  await assert.rejects(
    withRetries(async () => { tries++; throw new Error('fatal: unable to access github.com'); }, { wait: async (ms) => waited.push(ms), log: () => {} }),
    /after 4 tries \(fatal: unable to access github\.com\); rerun the build/);
  assert.equal(tries, 4);
  assert.deepEqual(waited, [5000, 15000, 45000]);
}

// --- a real partial clone ----------------------------------------------------------------
const work = mkdtempSync(path.join(tmpdir(), 'page-history-fetch-'));
const git = (cwd, args, env = {}) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
try {
  const src = path.join(work, 'src');
  mkdirSync(path.join(src, 'places'), { recursive: true });
  git(src, ['init', '-q', '-b', 'main']);
  git(src, ['config', 'user.name', 'Test']);
  git(src, ['config', 'user.email', 'test@example.org']);
  git(src, ['config', 'uploadpack.allowFilter', 'true']);
  git(src, ['config', 'uploadpack.allowAnySHA1InWant', 'true']);
  const commit = (date, files) => {
    for (const [rel, body] of Object.entries(files)) {
      if (body === null) rmSync(path.join(src, rel));
      else writeFileSync(path.join(src, rel), body);
    }
    git(src, ['add', '-A']);
    git(src, ['commit', '-q', '-m', date], { GIT_AUTHOR_DATE: `${date}T12:00:00Z`, GIT_COMMITTER_DATE: `${date}T12:00:00Z` });
  };
  commit('2026-01-05', { 'a.html': '<main><p>First words.</p></main>', 'places/x.html': '<main><p>Place v1</p></main>', 'old.html': '<p>Old</p>' });
  commit('2026-02-05', { 'a.html': '<main><p>Second words.</p></main>', 'two words.html': '<main><p>Spaces</p></main>' });
  for (let day = 10; day < 20; day++) commit(`2026-03-${day}`, { 'a.html': `<main class="v${day}"><p>Second words.</p></main>` });
  commit('2026-04-01', { 'places/x.html': '<main><p>Place v2</p></main>', 'old.html': null });
  commit('2026-05-01', { 'places/x.html': '<main class="wide"><p>Place v2</p></main>' });

  const full = path.join(work, 'full');
  const partial = path.join(work, 'partial');
  git(work, ['clone', '-q', `file://${src}`, full]);
  git(work, ['clone', '-q', '--filter=blob:none', `file://${src}`, partial]);

  const log = ['log', '--format=@%H %cs', '--name-only', '--', '*.html'];
  const read = (cwd, env) => async (rel, sha) => {
    try {
      return visibleText(git(cwd, ['cat-file', 'blob', `${sha}:${rel}`], env));
    } catch (error) {
      const said = String(error.stderr || '');
      // A deleted path has no blob: unknown, as in the build. Anything else (a version that was
      // never downloaded, with downloads switched off below) is a failure of the prefetch.
      if (/does not exist in|Not a valid object name|invalid object name/i.test(said)) return null;
      throw new Error(`reading ${sha}:${rel} failed: ${said.trim()}`);
    }
  };

  assert.equal(await pageHistoryPrefetcher(full), null, 'a full clone has nothing to download');
  const fullDates = await datePages(parseHistory(git(full, log)), read(full, {}));
  assert.deepEqual(Object.fromEntries(fullDates), {
    'a.html': '2026-02-05', // ten layout-only commits after the text change keep its date
    'places/x.html': '2026-04-01',
    'two words.html': '2026-02-05'
  });

  const pf = await pageHistoryPrefetcher(partial, { log: () => {} });
  assert(pf, 'a blob:none clone gets a prefetch');
  // GIT_NO_LAZY_FETCH: every read must find its version already downloaded by a round.
  const partialDates = await datePages(parseHistory(git(partial, log)), read(partial, { GIT_NO_LAZY_FETCH: '1' }), pf);
  assert.deepEqual(partialDates, fullDates, 'the partial clone must give exactly the full clone\'s dates');
  assert(pf.stats.requests >= 1 && pf.stats.requests <= pf.stats.rounds,
    `one request per round at most (rounds ${pf.stats.rounds}, requests ${pf.stats.requests})`);
  assert(pf.stats.blobs > 0, 'old versions were downloaded');

  // A source that cannot be reached: every try fails and the build stops with git's own words.
  const broken = path.join(work, 'broken');
  git(work, ['clone', '-q', '--filter=blob:none', `file://${src}`, broken]);
  const brokenHistory = parseHistory(git(broken, log));
  git(broken, ['remote', 'set-url', 'origin', `file://${path.join(work, 'nowhere')}`]);
  const tries = [];
  const failing = await pageHistoryPrefetcher(broken, { waits: [0, 0, 0], wait: async () => {}, log: (line) => tries.push(line) });
  await assert.rejects(
    datePages(brokenHistory, read(broken, { GIT_NO_LAZY_FETCH: '1' }), failing),
    /Could not download old page versions for page dates after 4 tries \(exit code \d+: .+\); rerun the build/);
  assert.equal(tries.length, 3, 'three retries before giving up');

  // gitRunner passes git's error text through.
  await assert.rejects(gitRunner(full)(['cat-file', 'blob', 'HEAD:no-such-file.html']), /exit code 128: fatal: .*no-such-file\.html/);
} finally {
  rmSync(work, { recursive: true, force: true });
}

console.log('Page history fetch: PASS (batched rounds give the same dates; failed batches retry, then stop the build)');
