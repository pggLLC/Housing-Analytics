#!/usr/bin/env node
// Site health inbox (scripts/monitoring/site-health.mjs): self-updating plan, stops 1 and 5.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  judgeRuns, deployLagHours, exceptions, renderBody, previousState, shouldComment, renderComment,
} from '../scripts/monitoring/site-health.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const fail = (m) => { console.error(`  ✗ ${m}`); failures += 1; };
const ok = (m) => console.log(`  ✓ ${m}`);
const check = (cond, m) => (cond ? ok(m) : fail(m));

const now = Date.parse('2026-12-28T12:00:00Z');
const run = (conclusion, iso, status = 'completed') => ({ status, conclusion, created_at: iso, html_url: `https://x/${iso}` });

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

check(deployLagHours('2026-12-28T00:00:00Z', '2026-12-28T13:00:00Z') === 13, 'deploy lag in hours');
check(deployLagHours('2026-12-28T13:00:00Z', '2026-12-28T00:00:00Z') === 0, 'live ahead of main counts as 0');
check(deployLagHours('bad', '2026-12-28T00:00:00Z') === null, 'an unreadable date is null, not 0');

const base = {
  checked: 70, red: [], recovered: [], weekFailJobs: 0, trackers: [], idlePrs: [],
  backlog: { total: 10, byLabel: [{ label: 'codex-review', count: 0, oldest: null }], codexReview: 0, fundingRound: 0 },
  deploy: { live: 'aaaaaaa', main: 'bbbbbbb', builtAt: '2026-12-28T10:00:00Z', lagHours: 1, behind: false },
};
check(exceptions(base).length === 0, 'a clean state has no exceptions');
check(/All clear/.test(renderBody(base, now)), 'a clean body says all clear');
check(/all clear/.test(renderComment(base, 'weekly')), 'a clean weekly comment is one all-clear line');

const bad = { ...base,
  red: [{ id: 'fetch-market-rents', name: 'Fetch CO Market Rents', conclusion: 'cancelled', at: '2026-12-20T05:00:00Z', lastOkAt: '2026-11-20T05:00:00Z', url: 'https://x' }],
  backlog: { ...base.backlog, codexReview: 2 },
  idlePrs: [{ number: 9, title: 'T', url: 'https://p', idleDays: 5 }],
  deploy: { ...base.deploy, lagHours: 20, behind: true },
};
const ex = exceptions(bad);
check(ex.length === 4, `each problem is one exception line (got ${ex.length})`);
check(ex.some((e) => /Market Rents: last run cancelled/.test(e)), 'the cancelled job is named with its outcome');
check(ex[0].startsWith('The live site is 20 hours behind'), 'a deploy lag is listed first');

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
