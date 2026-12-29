#!/usr/bin/env node
// Site health inbox (scripts/monitoring/site-health.mjs): self-updating plan, stops 1 and 5.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  judgeRuns, deployLag, recentRuns, exceptions, renderBody, previousState, shouldComment, renderComment,
} from '../scripts/monitoring/site-health.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const fail = (m) => { console.error(`  ✗ ${m}`); failures += 1; };
const ok = (m) => console.log(`  ✓ ${m}`);
const check = (cond, m) => (cond ? ok(m) : fail(m));

const now = Date.parse('2026-12-28T12:00:00Z');
const run = (conclusion, iso, status = 'completed') => ({ status, conclusion, created_at: iso, html_url: `https://example.com/run/${iso}` });

// judgeRuns: the cases the outcome monitor does not alert on are red here.
check(judgeRuns([run('cancelled', '2026-12-20T05:00:00Z'), run('success', '2026-11-20T05:00:00Z')], now).red,
  'a cancelled latest run is red (market rents, 20 Dec)');
check(judgeRuns([run('timed_out', '2026-12-27T05:00:00Z')], now).red, 'a timed-out latest run is red');
check(!judgeRuns([run('success', '2026-12-28T05:00:00Z'), run('failure', '2026-12-27T05:00:00Z')], now).red,
  'a failure followed by a success is green');
check(judgeRuns([run('success', '2026-12-28T05:00:00Z'), run('failure', '2026-12-27T05:00:00Z')], now).weekFails === 1,
  'a recovered failure is still counted for the week');
check(judgeRuns([run('failure', '2026-12-01T05:00:00Z')], now).weekFails === 0, 'a failure older than 7 days is not this week');
check(judgeRuns([run(null, '2026-12-28T05:00:00Z', 'in_progress'), run('success', '2026-12-27T05:00:00Z')], now).red === false,
  'a run still in progress is skipped, the last completed one decides');
check(judgeRuns([], now) === null, 'no runs at all is left to the stale tracker');

// The hidden state can hold back "behind" until the warning is sent (Codex, #3536).
{
  const st = { checked: 1, red: [], recovered: [], weekFailJobs: 0, trackers: [], backlog: { total: 0, byLabel: [] }, idlePrs: [], deploy: { live: 'a', main: 'b', lagHours: 9, pending: 1, behind: true } };
  check(previousState(renderBody(st, now, false)).behind === false, 'a body written before the warning does not record behind');
  check(previousState(renderBody(st, now)).behind === true, 'the final body records behind');
  const src = fs.readFileSync(path.join(ROOT, 'scripts/monitoring/site-health.mjs'), 'utf8');
  const m = src.slice(src.indexOf('async function main'));
  check(m.indexOf('/comments`') < m.lastIndexOf("method: 'PATCH'"), 'the warning comment is posted before the state is written');
}

// deployLag: compare live and main by SHA; age the oldest waiting change against now (Codex, #3536).
const SKIP = `[${'skip'} ci]`;
const SKIP2 = `[ci ${'skip'}]`;
// Commits oldest first, each the first parent of the next: main's own line.
let n = 0;
const c = (msg, iso, parents) => ({ sha: `s${++n}`, parents, commit: { message: msg, committer: { date: iso } } });
const chain = (...list) => list.map((x, i) => ({ ...x, parents: x.parents || (i ? [{ sha: list[i - 1].sha }] : [{ sha: 'live' }]) }));
check(deployLag({ ahead_by: 0, commits: [] }, now).behind === false, 'live equal to main is not behind');
const quietThenChange = { ahead_by: 1, commits: chain(c('Merge pull request #1', '2026-12-25T00:00:00Z')) };
check(deployLag(quietThenChange, now).behind === true && Math.round(deployLag(quietThenChange, now).lagHours) === 84,
  'one undeployed merge after a quiet spell is behind, aged against now (84 hours)');
check(deployLag({ ahead_by: 1, commits: chain(c('Merge pull request #2', '2026-12-28T09:00:00Z')) }, now).behind === false,
  'a change 3 hours old is inside the deploy grace period');
const botOnly = { ahead_by: 2, commits: chain(c(`chore(data): refresh ${SKIP}`, '2026-12-26T00:00:00Z'), c(`data: towns ${SKIP2}`, '2026-12-27T00:00:00Z')) };
check(deployLag(botOnly, now).behind === false && deployLag(botOnly, now).pending === 0,
  'data commits that skip CI do not count as waiting to deploy');
const mixed = { ahead_by: 2, commits: chain(c(`chore(data): x ${SKIP}`, '2026-12-20T00:00:00Z'), c('fix: y', '2026-12-27T12:00:00Z')) };
check(Math.round(deployLag(mixed, now).lagHours) === 24 && deployLag(mixed, now).pending === 1,
  'the age runs from the oldest deployable change, not an older skipped one');
{
  // A merge commit made 2 hours ago whose branch commit is 5 days old: the change
  // reached main 2 hours ago, so it is inside the grace period.
  const branchCommit = c('feat: work', '2026-12-23T12:00:00Z', [{ sha: 'live' }]);
  const merge = c('Merge pull request #3', '2026-12-28T10:00:00Z', [{ sha: 'live' }, { sha: branchCommit.sha }]);
  const lag = deployLag({ ahead_by: 2, commits: [branchCommit, merge] }, now, 6, merge.sha);
  check(lag.behind === false && Math.round(lag.lagHours) === 2 && lag.pending === 1,
    'a fresh merge of an old branch is timed from the merge, not the branch commit');
}
check(deployLag(null, now) === null, 'an unreadable compare is null, not behind');

// recentRuns: pages through the week and asks for each event (Codex, #3536).
{
  const asked = [];
  const mk = (n, day) => Array.from({ length: n }, (_, i) => ({ status: 'completed', conclusion: 'success', created_at: `2026-12-${day}T${String(i % 24).padStart(2, '0')}:00:00Z` }));
  const req = async (p) => {
    asked.push(p);
    const u = new URL(p, 'https://example.com');
    const ev = u.searchParams.get('event');
    const page = Number(u.searchParams.get('page') || 1);
    if (ev === 'schedule' && u.searchParams.get('created')) return { workflow_runs: page === 1 ? mk(100, 27) : page === 2 ? mk(70, 22) : [] };
    if (ev === 'workflow_dispatch' && u.searchParams.get('created')) return { workflow_runs: [] };
    if (ev === 'workflow_dispatch') return { workflow_runs: mk(1, 10) };
    return { workflow_runs: [] };
  };
  const got = await recentRuns({ req, repo: 'o/r', file: 'w.yml', branch: 'main', now });
  check(got.length === 171, `an hourly job's week is read across pages (got ${got.length} of 171)`);
  check(asked.some((p) => p.includes('page=2')) && asked.every((p) => !p.includes('page=3') || p.includes('event=schedule')),
    'it stops paging on a short page');
  check(asked.some((p) => p.includes('event=workflow_dispatch') && p.includes('status=completed')),
    'an empty window falls back to the latest completed run');
  check(Date.parse(got[0].created_at) >= Date.parse(got[got.length - 1].created_at), 'runs come back newest first');
}

const base = {
  checked: 70, red: [], recovered: [], weekFailJobs: 0, trackers: [], idlePrs: [],
  backlog: { total: 10, byLabel: [{ label: 'codex-review', count: 0, oldest: null }], codexReview: 0, fundingRound: 0 },
  deploy: { live: 'aaaaaaa', main: 'bbbbbbb', builtAt: '2026-12-28T10:00:00Z', lagHours: 1, pending: 1, behind: false },
};
check(exceptions(base).length === 0, 'a clean state has no exceptions');
check(/All clear/.test(renderBody(base, now)), 'a clean body says all clear');
check(/all clear/.test(renderComment(base, 'weekly')), 'a clean weekly comment is one all-clear line');

const bad = { ...base,
  red: [{ id: 'fetch-market-rents', name: 'Fetch CO Market Rents', conclusion: 'cancelled', at: '2026-12-20T05:00:00Z', lastOkAt: '2026-11-20T05:00:00Z', url: 'https://example.com/run/1' }],
  backlog: { ...base.backlog, codexReview: 2 },
  idlePrs: [{ number: 9, title: 'T', url: 'https://example.com/pr/9', idleDays: 5 }],
  deploy: { ...base.deploy, lagHours: 20, pending: 2, behind: true },
};
const ex = exceptions(bad);
check(ex.length === 4, `each problem is one exception line (got ${ex.length})`);
check(ex.some((e) => /Market Rents: last run cancelled/.test(e)), 'the cancelled job is named with its outcome');
check(ex[0].startsWith('The live site is missing 2 change(s)'), 'a deploy lag is listed first');

const body = renderBody(bad, now);
const st = previousState(body);
check(st && st.behind === true && st.red[0] === 'fetch-market-rents', 'the body carries its state for the next run');
check(previousState('no marker') === null, 'a body without state reads as null');

check(shouldComment({ mode: 'weekly', prev: null, state: base }), 'Monday always comments (all clear included)');
check(!shouldComment({ mode: 'daily', prev: null, state: base }), 'a quiet weekday does not comment');
check(shouldComment({ mode: 'daily', prev: { behind: false }, state: bad }), 'the day the site falls behind comments');
check(!shouldComment({ mode: 'daily', prev: { behind: true }, state: bad }), 'a site still behind the next day does not comment again');

// It must never act on workflows: reading and issues only.
const src = fs.readFileSync(path.join(ROOT, 'scripts/monitoring/site-health.mjs'), 'utf8');
for (const word of ['/dispatches', '/rerun', '/cancel', 'gh workflow run']) {
  check(!src.includes(word), `the script has no "${word}" call`);
}
const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/site-health.yml'), 'utf8');
check(!/actions:\s*write/.test(wf) && /issues:\s*write/.test(wf), 'the workflow can write issues but not actions');
check(/HEALTH_MUTATE: \$\{\{ github\.ref == 'refs\/heads\/main'/.test(wf), 'a branch dispatch touches no issue');

if (failures) { console.error(`site-health: ${failures} failure(s)`); process.exit(1); }
console.log('site-health: all checks pass');
