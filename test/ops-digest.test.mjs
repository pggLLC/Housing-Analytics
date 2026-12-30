#!/usr/bin/env node
/**
 * Ops digest (scripts/ops/ops-digest.mjs, .github/workflows/ops-digest.yml).
 *
 * The digest replaces one GitHub email per failed run with a summary three
 * times a day plus an ACTION email only when the owner must act. These tests
 * pin the rules that decide what reaches the owner: what counts as fixed,
 * what counts as replaced, when an alert fires, and that no email address is
 * written into this public repo.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  summaryWindow, classifyFailures, evaluateAlerts, buildSummary, buildAlertEmail,
  textToHtml, MIN_GAP_HOURS, ALERT_LABEL, scheduledOutcome, lastTwoOutcomes, WORKFLOW_MARKER,
  latestSlot, summaryDue, auditJobOutcome, runKey, runFromFork, workflowCeilings, ceilingFor, stepsRunOf, jobOutcomes, perJobHistory, outcomeForJobs, alertHistoryRuns, evaluateAlerts as evalAlerts, SITE_PROBE_TIMEOUT_MS, scheduledHoldKeys, longEnoughToTimeOut, jobCount,
} from '../scripts/ops/ops-digest.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NOW = new Date('2026-12-30T14:05:00Z');

let nextId = 1;
function run(o) {
  return {
    id: nextId++, workflow_id: 1, name: 'CI Checks', path: '.github/workflows/ci-checks.yml',
    head_branch: 'main', head_sha: 'aaa', event: 'push', conclusion: 'failure', status: 'completed',
    created_at: '2026-12-30T10:00:00Z', html_url: 'https://example.com/actions/runs/1', ...o,
  };
}
const hist = (pairs) => new Map(pairs);

test('summary window runs from the last summary, capped at 24 hours', () => {
  assert.equal(summaryWindow(null, NOW).start.toISOString(), '2026-12-30T02:05:00.000Z');
  assert.equal(summaryWindow(null, NOW).skip, false);
  const last = '2026-12-30T01:02:00Z';
  assert.equal(summaryWindow(last, NOW).start.toISOString(), '2026-12-30T01:02:00.000Z');
  assert.equal(summaryWindow('2026-12-20T00:00:00Z', NOW).start.toISOString(), '2026-12-29T14:05:00.000Z');
});

test(`a summary sent less than ${MIN_GAP_HOURS} hours ago is not sent again`, () => {
  assert.equal(summaryWindow('2026-12-30T12:30:00Z', NOW).skip, true);
  assert.equal(summaryWindow('2026-12-30T10:30:00Z', NOW).skip, false);
});

test('a main failure whose next run passed counts as fixed, not open', () => {
  const f = run({});
  const c = classifyFailures({
    failures: [f],
    history: hist([['1|main', [run({ conclusion: 'success', created_at: '2026-12-30T11:00:00Z' }), f]]]),
    openPulls: [],
  });
  assert.equal(c.open.length, 0);
  assert.equal(c.fixed, 1);
  assert.equal(c.fixedByName.get('CI Checks'), 1);
});

test('repeated main failures fold into one open line with a count', () => {
  const a = run({ created_at: '2026-12-30T09:00:00Z' });
  const b = run({ created_at: '2026-12-30T11:00:00Z', html_url: 'https://example.com/actions/runs/2' });
  const c = classifyFailures({ failures: [a, b], history: hist([['1|main', [b, a]]]), openPulls: [] });
  assert.equal(c.open.length, 1);
  assert.equal(c.open[0].count, 2);
  assert.equal(c.open[0].section, 'main');
  assert.equal(c.open[0].url, 'https://example.com/actions/runs/2', 'links the newest failure');
});

test('scheduled and deploy failures land in their own sections', () => {
  const sched = run({ workflow_id: 2, name: 'Daily Housing News Update', event: 'schedule', path: '.github/workflows/news.yml' });
  const dep = run({ workflow_id: 3, name: 'Deploy to GitHub Pages', event: 'workflow_dispatch', path: '.github/workflows/deploy.yml' });
  const c = classifyFailures({ failures: [sched, dep], history: hist([['2|main', [sched]], ['3|main', [dep]]]), openPulls: [] });
  assert.deepEqual(c.open.map((g) => g.section), ['deploy', 'scheduled']);
});

test('PR failures: closed PR or moved-on head is replaced; failing current head stays open', () => {
  const closed = run({ head_branch: 'claude/gone', event: 'pull_request' });
  const movedOld = run({ head_branch: 'claude/moved', head_sha: 'old', event: 'pull_request' });
  const movedNewPass = run({ head_branch: 'claude/moved', head_sha: 'new', conclusion: 'success', created_at: '2026-12-30T12:00:00Z' });
  const stuck = run({ head_branch: 'claude/stuck', head_sha: 'h1', event: 'pull_request' });
  const healed = run({ head_branch: 'claude/healed', head_sha: 'h2', event: 'pull_request' });
  const healedPass = run({ head_branch: 'claude/healed', head_sha: 'h2', conclusion: 'success', created_at: '2026-12-30T12:00:00Z' });
  const openPulls = [
    { number: 11, title: 'Moved', head: { ref: 'claude/moved', sha: 'new' } },
    { number: 12, title: 'Stuck', head: { ref: 'claude/stuck', sha: 'h1' } },
    { number: 13, title: 'Healed', head: { ref: 'claude/healed', sha: 'h2' } },
  ];
  const c = classifyFailures({
    failures: [closed, movedOld, stuck, healed],
    history: hist([
      ['1|claude/moved', [movedNewPass, movedOld]],
      ['1|claude/stuck', [stuck]],
      ['1|claude/healed', [healedPass, healed]],
    ]),
    openPulls,
  });
  assert.equal(c.replaced, 2, 'closed PR + PR whose new head passed');
  assert.equal(c.fixed, 1, 'same head re-ran green');
  assert.equal(c.open.length, 1);
  assert.equal(c.open[0].section, 'pr');
  assert.equal(c.open[0].pr.number, 12);
});

test('alerts: site down, deploys stuck, scheduled twice, audit failed', () => {
  const alerts = evaluateAlerts({
    site: { ok: false, detail: '/ answered 503' },
    live: { commit: 'ab218a19', built_at: '2026-12-30T11:52:44Z' },
    mainHead: { sha: 'f37e398000', date: '2026-12-30T11:48:00Z' },
    lastDeploy: { status: 'completed', conclusion: 'failure', html_url: 'https://example.com/actions/runs/9' },
    scheduledPairs: [{ name: 'Daily Housing News Update', workflowId: 77, runs: lastTwoOutcomes([run({ event: 'schedule' }), run({ event: 'schedule', created_at: '2026-12-29T10:00:00Z' })]) }],
    auditRun: { created_at: '2026-12-29T17:10:00Z', url: 'https://example.com/actions/runs/7', failedJob: 'Full Diagnostic Audit' },
    now: NOW,
  });
  assert.deepEqual(alerts.map((a) => a.key), ['site-down', 'deploys-stuck', 'scheduled-daily-housing-news-update', 'daily-audit-failed']);
  assert.equal(alerts[2].workflowId, 77, 'a scheduled alert remembers its workflow');
  for (const a of alerts) {
    for (const k of ['title', 'what', 'why', 'todo', 'owner', 'link']) assert.ok(a[k], `${a.key} has ${k}`);
  }
});

test('alerts stay quiet for a healthy site, a deploy still running, or one failure', () => {
  const quiet = evaluateAlerts({
    site: { ok: true },
    live: { commit: 'ab218a19', built_at: '2026-12-30T11:52:44Z' },
    mainHead: { sha: 'f37e398000', date: '2026-12-30T11:48:00Z' },
    lastDeploy: { status: 'in_progress', conclusion: null },
    scheduledPairs: [{ name: 'News', runs: lastTwoOutcomes([run({}), run({ conclusion: 'success' })]) }],
    auditRun: null,
    now: NOW,
  });
  assert.deepEqual(quiet, []);
  const fresh = evaluateAlerts({
    live: { commit: 'ab218a19' }, mainHead: { sha: 'f37e398000', date: '2026-12-30T13:40:00Z' },
    lastDeploy: { status: 'completed', conclusion: 'failure' }, now: NOW,
  });
  assert.deepEqual(fresh, [], 'a merge under 60 minutes old is not stuck yet');
  const matching = evaluateAlerts({
    live: { commit: 'f37e398' }, mainHead: { sha: 'f37e398000', date: '2026-12-30T08:00:00Z' },
    lastDeploy: { status: 'completed', conclusion: 'failure' }, now: NOW,
  });
  assert.deepEqual(matching, [], 'live already shows main');
  const headOk = evaluateAlerts({
    live: { commit: 'ab218a19' }, mainHead: { sha: 'f37e398000', date: '2026-12-30T11:00:00Z' },
    lastDeploy: { status: 'completed', conclusion: 'success', head_sha: 'f37e398000' }, now: NOW,
  });
  assert.deepEqual(headOk, [], 'a successful deploy of main head is not stuck');
});

test('deploys stuck: an older success or no deploy does not cover newer commits', () => {
  const base = { live: { commit: 'ab218a19', built_at: '2026-12-30T09:00:00Z' }, mainHead: { sha: 'f37e398000', date: '2026-12-30T11:00:00Z' }, now: NOW };
  const older = evaluateAlerts({ ...base, lastDeploy: { status: 'completed', conclusion: 'success', head_sha: 'ab218a19ff', html_url: 'https://example.com/1' } });
  assert.deepEqual(older.map((a) => a.key), ['deploys-stuck']);
  assert.match(older[0].what, /No deploy has run for f37e398/);
  const none = evaluateAlerts({ ...base, lastDeploy: null });
  assert.deepEqual(none.map((a) => a.key), ['deploys-stuck']);
  assert.ok(none[0].link);
});

test('timed_out runs are read in both summary and scheduled discovery', () => {
  const src = fs.readFileSync(path.join(root, 'scripts/ops/ops-digest.mjs'), 'utf8');
  assert.match(src, /status=timed_out&created=/, 'summary reads timed_out runs');
  assert.match(src, /status=timed_out&event=schedule/, 'alerts read timed_out scheduled runs');
  assert.match(src, /\.\.\.timedOutScheduled,/);
});

test('summary: all clear says so, problems are counted, nothing is cut', () => {
  const base = {
    now: NOW, windowStart: new Date('2026-12-30T01:02:00Z'),
    live: { commit: 'ab218a19', built_at: '2026-12-30T11:52:44Z' },
    mainHead: { sha: 'ab218a19aa', date: '2026-12-30T11:47:00Z' },
    cancelled: 489, skipped: 204, codexOpen: 0, codexNew: [], openAlerts: [],
  };
  const clear = buildSummary({ ...base, classified: { open: [], fixed: 9, replaced: 3, fixedByName: new Map([['CI Checks', 6], ['Nothing lost', 3]]) } });
  assert.match(clear.subject, /all clear/);
  assert.match(clear.subject, /9 fixed themselves/);
  assert.match(clear.text, /OPEN PROBLEMS: none\./);
  assert.match(clear.text, /CI Checks x6, Nothing lost x3/);
  assert.match(clear.text, /489 cancelled/);
  assert.match(clear.text, /Matches main\./);

  const open = [{ section: 'scheduled', name: 'Daily Housing News Update', count: 1, first: '2026-12-30T10:56:00Z', last: '2026-12-30T10:56:00Z', url: 'https://example.com/actions/runs/5' }];
  const busy = buildSummary({ ...base, classified: { open, fixed: 0, replaced: 0, fixedByName: new Map() } });
  assert.match(busy.subject, /1 problem\(s\) open/);
  assert.match(busy.text, /Scheduled data jobs:/);
  assert.match(busy.text, /one more before it becomes an ACTION email/);
});

test('action email has the four parts and the link', () => {
  const e = buildAlertEmail({ key: 'k', title: 'deploys are stuck', what: 'W', why: 'Y', todo: 'T', owner: 'O', link: 'https://example.org/run' });
  assert.equal(e.subject, 'ACTION: deploys are stuck');
  for (const part of ['WHAT BROKE: W', 'WHY IT MATTERS: Y', 'WHAT TO DO: T', 'WHO IS ON IT: O', 'LINK: https://example.org/run']) {
    assert.ok(e.text.includes(part), part);
  }
  assert.match(e.html, /<a href="https:\/\/example.org\/run">/);
});

test('html body escapes run titles', () => {
  assert.ok(!textToHtml('<script>x</script>').includes('<script>'));
});

test('workflow: alert cron in the mode expressions is one of its schedules', () => {
  const wf = fs.readFileSync(path.join(root, '.github/workflows/ops-digest.yml'), 'utf8');
  const crons = [...wf.matchAll(/- cron: '([^']+)'/g)].map((m) => m[1]);
  const exprCrons = [...wf.matchAll(/github\.event\.schedule != '([^']+)'/g)].map((m) => m[1]);
  assert.ok(exprCrons.length >= 1, 'mode is decided in the step env');
  assert.match(wf, /concurrency:\n  group: ops-digest\n/, 'one concurrency group for every mode (alert state is shared)');
  for (const c of exprCrons) assert.ok(crons.includes(c), `expression cron ${c} is a real schedule`);
  assert.equal(crons.length - new Set(exprCrons).size, 3, 'three summary crons besides the alert cron');
  assert.match(wf, /workflows: \['Deploy to GitHub Pages', 'Daily Audit System'\]/);
  for (const name of ['Deploy to GitHub Pages', 'Daily Audit System']) {
    const found = fs.readdirSync(path.join(root, '.github/workflows'))
      .some((f) => new RegExp(`^name: ${name}\\s*$`, 'm').test(fs.readFileSync(path.join(root, '.github/workflows', f), 'utf8')));
    assert.ok(found, `workflow_run names a real workflow: ${name}`);
  }
});

test('no email address is written into the script or workflow (secrets only)', () => {
  for (const f of ['scripts/ops/ops-digest.mjs', '.github/workflows/ops-digest.yml']) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    assert.doesNotMatch(src, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.(com|org|net)/, `${f} names no address`);
  }
  assert.equal(ALERT_LABEL, 'ops-alert');
});

test('daily audit: a failed send is reported back, not swallowed', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const nodemailer = require('nodemailer');
  const real = nodemailer.createTransport;
  nodemailer.createTransport = () => ({ sendMail: async () => { throw new Error('Invalid login: 535-5.7.8'); } });
  try {
    const { sendEmailReport } = require('./audit-modules/report-generator.js');
    const bad = await sendEmailReport({ htmlBody: 'x', subject: 's', recipientEmail: 'r', emailUser: 'u', emailPassword: 'p' });
    assert.deepEqual(bad, { sent: false, error: 'Invalid login: 535-5.7.8' });
    nodemailer.createTransport = () => ({ sendMail: async () => ({}) });
    assert.deepEqual(await sendEmailReport({ htmlBody: 'x', subject: 's', recipientEmail: 'r', emailUser: 'u', emailPassword: 'p' }), { sent: true });
    assert.equal((await sendEmailReport({ htmlBody: 'x', subject: 's' })).skipped, true);
  } finally {
    nodemailer.createTransport = real;
  }
  const audit = fs.readFileSync(path.join(root, 'test/daily-audit-system.js'), 'utf8');
  assert.match(audit, /if \(emailFailure\) \{[\s\S]*?process\.exitCode = 1;/, 'the audit job fails when its email fails');
});

test('a failure from before the window stays listed while still failing, and is never recounted', () => {
  const windowStart = new Date('2026-12-30T08:00:00Z');
  const oldOpen = run({ workflow_id: 5, name: 'Weekly sweep', event: 'schedule', created_at: '2026-12-27T08:00:00Z' });
  const oldFixed = run({ workflow_id: 6, name: 'Other', created_at: '2026-12-28T08:00:00Z' });
  const oldFixedPass = run({ workflow_id: 6, conclusion: 'success', created_at: '2026-12-28T09:00:00Z' });
  const oldPr = run({ workflow_id: 7, head_branch: 'claude/gone', event: 'pull_request', created_at: '2026-12-28T08:00:00Z' });
  const c = classifyFailures({
    failures: [oldOpen, oldFixed, oldPr],
    history: hist([['5|main', [oldOpen]], ['6|main', [oldFixedPass, oldFixed]]]),
    openPulls: [], windowStart,
  });
  assert.equal(c.open.length, 1);
  assert.equal(c.open[0].name, 'Weekly sweep');
  assert.equal(c.fixed, 0, 'old fixed failures are not counted again');
  assert.equal(c.replaced, 0, 'old replaced failures are not counted again');
});

test('a cancelled run is a failure only at its own ceiling after running steps (shared monitor rule)', () => {
  const at = (mins, stepsRun, ceilingMinutes = 75) => ({ conclusion: 'cancelled', run_started_at: '2026-12-30T01:00:00Z',
    updated_at: new Date(Date.parse('2026-12-30T01:00:00Z') + mins * 60000).toISOString(), stepsRun, ceilingMinutes });
  // Real cases from test/fixtures/workflow-cancelled-runs.json.
  const fixture = JSON.parse(fs.readFileSync(path.join(root, 'test/fixtures/workflow-cancelled-runs.json'), 'utf8'));
  for (const r of fixture.runs) {
    const got = scheduledOutcome(at(r.durationMinutes, r.stepsRun, r.ceilingMinutes));
    assert.equal(got, r.expect === 'timed_out' ? 'failure' : null, `${r.workflow} ${r.durationMinutes}/${r.ceilingMinutes} min, ${r.stepsRun} steps`);
  }
  assert.equal(scheduledOutcome(at(31, 0)), null, 'queue eviction (data-refresh 31/75, no steps) is not a failure');
  assert.equal(scheduledOutcome(at(74, 6)), 'failure', 'ran and reached its ceiling');
  assert.equal(scheduledOutcome({ conclusion: 'cancelled', run_started_at: '2026-12-30T01:00:00Z', updated_at: '2026-12-30T03:00:00Z' }), null, 'steps not read: no outcome');
  assert.equal(scheduledOutcome({ conclusion: 'skipped' }), null);
  const two = lastTwoOutcomes([at(31, 0), at(74, 6), { conclusion: 'failure' }, { conclusion: 'success' }]);
  assert.deepEqual(two.map((r) => r.outcome), ['failure', 'failure'], 'evictions are skipped over');
});

test('ceilings come from the workflow file; steps run skip skipped steps', () => {
  const c = workflowCeilings('on: push\njobs:\n  audit:\n    name: Full Diagnostic Audit\n    timeout-minutes: 30\n    steps: []\n  other:\n    runs-on: x\n');
  assert.equal(c.byJob.get('Full Diagnostic Audit'), 30);
  assert.equal(c.byJob.get('other'), 360, 'GitHub default');
  assert.equal(c.max, 360);
  assert.equal(ceilingFor('.github/workflows/daily-audit-system.yml', 'Full Diagnostic Audit'), 30, 'reads the real audit workflow');
  assert.equal(stepsRunOf([{ steps: [{ conclusion: 'success' }, { conclusion: 'skipped' }, { conclusion: null }] }]), 1);
});

test('fork PR runs on a branch named main stay apart from real main', () => {
  const repo = { full_name: 'pggLLC/Housing-Analytics' };
  const fork = run({ head_branch: 'main', event: 'pull_request', head_sha: 'fk1', repository: repo, head_repository: { full_name: 'someone/Housing-Analytics' } });
  const mainPass = run({ conclusion: 'success', created_at: '2026-12-30T13:00:00Z', repository: repo, head_repository: repo });
  assert.equal(runFromFork(fork), true);
  assert.notEqual(runKey(fork), runKey(mainPass));
  const pr = { number: 99, title: 'Fork', head: { ref: 'main', sha: 'fk1', repo: { full_name: 'someone/Housing-Analytics' } }, base: { repo } };
  const hist = new Map([[runKey(fork), [fork]], [runKey(mainPass), [mainPass]]]);
  const c = classifyFailures({ failures: [fork], history: hist, openPulls: [pr] });
  assert.equal(c.open.length, 1);
  assert.equal(c.open[0].section, 'pr', 'not "Checks on main"');
  assert.equal(c.open[0].pr.number, 99);
  assert.equal(c.fixed, 0, 'a pass on real main does not fix the fork PR');
});

test('scheduled alert issues carry the workflow id so the alert is re-checked until a real pass', () => {
  assert.equal(WORKFLOW_MARKER.exec('text\n\n<!-- ops-alert-workflow:12345 -->')[1], '12345');
  const src = fs.readFileSync(path.join(root, 'scripts/ops/ops-digest.mjs'), 'utf8');
  assert.match(src, /ops-alert-workflow:\$\{alert\.workflowId\}/, 'the marker is written into the issue body');
});

test('an ACTION email is sent before its issue is opened, so a failed send retries next run', () => {
  const src = fs.readFileSync(path.join(root, 'scripts/ops/ops-digest.mjs'), 'utf8');
  const loop = src.slice(src.indexOf('for (const alert of toSend)'));
  const send = loop.indexOf('await sendMail(email)');
  const open = loop.indexOf("gh.post('/issues'");
  assert.ok(send > 0 && open > 0 && send < open, 'sendMail comes before the issue is opened');
  assert.match(loop.slice(send, open), /if \(!r\.sent\) \{.*break; \}/, 'a failed send stops before opening the issue');
});

test('audit alert reads the newest finished audit on main, scheduled or manual', () => {
  const src = fs.readFileSync(path.join(root, 'scripts/ops/ops-digest.mjs'), 'utf8');
  const m = /daily-audit-system\.yml\/runs\?([^`]+)`/.exec(src);
  assert.ok(m, 'audit runs query found');
  assert.doesNotMatch(m[1], /event=/, 'no event filter: manual runs count');
  assert.match(m[1], /branch=/, 'main only');
});

test('a carried push-check failure on main is dropped once the check stopped running', () => {
  const windowStart = new Date('2026-12-30T08:00:00Z');
  const stale = run({ workflow_id: 8, name: 'old trigger', event: 'push', created_at: '2026-12-29T03:00:00Z' });
  const c = classifyFailures({ failures: [stale], history: hist([['8|main', [stale]]]), openPulls: [], windowStart });
  assert.equal(c.open.length, 0);
  const recent = run({ workflow_id: 9, name: 'CI', event: 'push', created_at: '2026-12-30T07:30:00Z' });
  const c2 = classifyFailures({ failures: [recent], history: hist([['9|main', [recent]]]), openPulls: [], windowStart });
  assert.equal(c2.open.length, 1, 'a check still running and still red stays');
});

test('summary times are Mountain clock times, winter and summer', () => {
  assert.equal(latestSlot(new Date('2026-12-30T14:05:00Z')).toISOString(), '2026-12-30T14:00:00.000Z', '7:00 am MST');
  assert.equal(latestSlot(new Date('2026-12-30T19:31:00Z')).toISOString(), '2026-12-30T19:30:00.000Z', '12:30 pm MST');
  assert.equal(latestSlot(new Date('2026-12-30T05:00:00Z')).toISOString(), '2026-12-30T01:00:00.000Z', '6:00 pm MST, previous evening');
  assert.equal(latestSlot(new Date('2027-07-01T13:10:00Z')).toISOString(), '2027-07-01T13:00:00.000Z', '7:00 am MDT');
});

test('an alert run sends a summary only when one is due and none went out', () => {
  const now = new Date('2026-12-30T14:30:00Z');
  assert.equal(summaryDue('2026-12-30T01:05:00Z', now), true, 'missed 7:00 am');
  assert.equal(summaryDue('2026-12-30T14:02:00Z', now), false, '7:00 am already sent');
  assert.equal(summaryDue('2026-12-30T01:05:00Z', new Date('2026-12-30T18:30:00Z')), false, 'past the 3-hour grace');
});

test('summary counts scheduled timeouts as failures, not as harmless cancels', () => {
  const src = fs.readFileSync(path.join(root, 'scripts/ops/ops-digest.mjs'), 'utf8');
  const body = src.slice(src.indexOf('async function runSummary'));
  assert.match(body, /timeouts = cancelledScheduled\.filter\(\(r\) => scheduledOutcome\(r\) === 'failure'\)/);
  assert.match(body, /for \(const ev of TIMEOUT_EVENTS\) cancelledRaw\.push/, 'hand-started runs are checked for timeouts too');
  assert.match(src, /const TIMEOUT_EVENTS = JOB_SPLIT_EVENTS;/);
  assert.match(src, /JOB_SPLIT_EVENTS = new Set\(\['schedule', 'workflow_dispatch'\]\)/);
  assert.match(src, /version\.json\?ts=\$\{Date\.now\(\)\}`, \{ cache: 'no-store', signal: AbortSignal\.timeout/, 'live version read has a deadline');
  assert.match(body, /failures\.push\(\.\.\.timeouts/);
  assert.match(body, /cancelledAll - timeoutsInWindow/);
});

test('audit job: a timeout is a failure, an early cancel is no outcome', () => {
  assert.equal(auditJobOutcome({ conclusion: 'failure' }), 'failure');
  assert.equal(auditJobOutcome({ conclusion: 'timed_out' }), 'failure');
  const ran = [{ conclusion: 'success' }, { conclusion: 'success' }];
  assert.equal(auditJobOutcome({ conclusion: 'cancelled', started_at: '2026-12-30T01:00:00Z', completed_at: '2026-12-30T01:30:00Z', steps: ran }), 'failure', 'hit its 30-minute ceiling');
  assert.equal(auditJobOutcome({ conclusion: 'cancelled', started_at: '2026-12-30T01:00:00Z', completed_at: '2026-12-30T01:12:00Z', steps: ran }), null, 'cancelled by hand at 12 minutes');
  assert.equal(auditJobOutcome({ conclusion: 'cancelled', started_at: '2026-12-30T01:00:00Z', completed_at: '2026-12-30T01:40:00Z', steps: [] }), null, 'never ran a step');
  assert.equal(auditJobOutcome({ conclusion: 'success' }), 'success');
  const src = fs.readFileSync(path.join(root, 'scripts/ops/ops-digest.mjs'), 'utf8');
  assert.match(src, /const outcome = job \? auditJobOutcome\(job\) : null;\n\s*if \(!outcome\) continue;/, 'early cancels are skipped, not read as healthy');
});

test('each cancelled job is judged against its own ceiling', () => {
  const yaml = 'on: push\njobs:\n  watch:\n    timeout-minutes: 20\n  funding-watch:\n    timeout-minutes: 30\n';
  const ceil = (p, name) => { const c = workflowCeilings(yaml); return (name && c.byJob.get(name)) || c.max; };
  const job = (name, mins, steps = 3) => ({ name, conclusion: 'cancelled', started_at: '2026-12-30T01:00:00Z',
    completed_at: new Date(Date.parse('2026-12-30T01:00:00Z') + mins * 60000).toISOString(), steps: Array.from({ length: steps }, () => ({ conclusion: 'success' })) });
  const outs = jobOutcomes('x.yml', [job('watch', 20), { name: 'funding-watch', conclusion: 'skipped', steps: [] }], ceil);
  assert.deepEqual(outs, ['timed_out'], 'watch hit its own 20-minute limit, not the 30-minute one');
  assert.equal(scheduledOutcome({ conclusion: 'cancelled', jobOutcomes: outs }), 'failure');
  assert.equal(scheduledOutcome({ conclusion: 'cancelled', jobOutcomes: jobOutcomes('x.yml', [job('watch', 8)], ceil) }), null, 'stopped early');
  assert.equal(scheduledOutcome({ conclusion: 'cancelled', jobOutcomes: jobOutcomes('x.yml', [job('watch', 25, 0)], ceil) }), null, 'evicted, no steps');
});

test('two fork PRs on the same branch name stay two problems', () => {
  const repo = { full_name: 'pggLLC/Housing-Analytics' };
  const mk = (owner, sha) => run({ head_branch: 'main', event: 'pull_request', head_sha: sha, repository: repo, head_repository: { full_name: `${owner}/Housing-Analytics` } });
  const a = mk('alice', 'a1'); const b = mk('bob', 'b1');
  const prs = [
    { number: 1, title: 'A', head: { ref: 'main', sha: 'a1', repo: { full_name: 'alice/Housing-Analytics' } }, base: { repo } },
    { number: 2, title: 'B', head: { ref: 'main', sha: 'b1', repo: { full_name: 'bob/Housing-Analytics' } }, base: { repo } },
  ];
  const c = classifyFailures({ failures: [a, b], history: new Map([[runKey(a), [a]], [runKey(b), [b]]]), openPulls: prs });
  assert.deepEqual(c.open.map((g) => g.pr.number).sort(), [1, 2]);
});

test('jobs on separate crons keep separate records (chfa-qap-watch shape)', () => {
  const yaml = 'on: push\njobs:\n  watch:\n    timeout-minutes: 20\n  funding-watch:\n    timeout-minutes: 30\n';
  const ceil = (p, name) => { const c = workflowCeilings(yaml); return (name && c.byJob.get(name)) || c.max; };
  const j = (name, conclusion) => ({ name, conclusion, steps: [{ conclusion: 'success' }] });
  const r = (id, day) => ({ id, created_at: `2026-12-${day}T14:00:00Z`, html_url: `https://example.com/${id}` });
  // newest first: daily funding passes, weekly watch failed twice.
  const runs = [
    { run: r(5, 30), jobs: [j('watch', 'skipped'), j('funding-watch', 'success')] },
    { run: r(4, 29), jobs: [j('watch', 'skipped'), j('funding-watch', 'success')] },
    { run: r(3, 23), jobs: [j('watch', 'failure'), j('funding-watch', 'skipped')] },
    { run: r(2, 16), jobs: [j('watch', 'failure'), j('funding-watch', 'skipped')] },
  ];
  const by = perJobHistory('x.yml', runs, ceil);
  const pairs = [...by].map(([job, list]) => ({ name: `CHFA / ${job}`, workflowId: 1, runs: list.slice(0, 2) }));
  const alerts = evalAlerts({ scheduledPairs: pairs, now: NOW });
  assert.deepEqual(alerts.map((a) => a.key), ['scheduled-chfa-watch'], 'funding passes do not clear the watch failures');
  assert.equal(outcomeForJobs('x.yml', runs[0].jobs, ['watch'], ceil), null, 'a run where watch was skipped says nothing about watch');
  assert.equal(outcomeForJobs('x.yml', runs[2].jobs, ['watch'], ceil), 'failure');
});

test('a newer main push that passes the same job clears a scheduled alert', () => {
  const yaml = 'on: push\njobs:\n  lint:\n    timeout-minutes: 20\n  build:\n    timeout-minutes: 20\n';
  const ceil = (p, name) => { const c = workflowCeilings(yaml); return (name && c.byJob.get(name)) || c.max; };
  const j = (name, conclusion) => ({ name, conclusion, steps: [{ conclusion: 'success' }] });
  const repo = { full_name: 'o/r' };
  const r = (id, event, extra = {}) => ({ id, event, repository: repo, head_repository: repo, created_at: `2026-12-30T1${id}:00:00Z`, html_url: `https://example.com/${id}`, ...extra });
  // newest first: a push fixed lint; the two scheduled runs before it failed lint.
  const raw = [
    r(5, 'pull_request'),
    r(4, 'push'),
    r(3, 'workflow_run', { head_repository: { full_name: 'fork/r' } }),
    r(2, 'schedule'),
    r(1, 'schedule'),
  ];
  const kept = alertHistoryRuns(raw);
  assert.deepEqual(kept.map((x) => x.id), [4, 2, 1], 'PR and fork runs are left out; main push counts');
  const jobsFor = { 4: [j('lint', 'success'), j('build', 'success')], 2: [j('lint', 'failure'), j('build', 'success')], 1: [j('lint', 'failure'), j('build', 'success')] };
  const by = perJobHistory('x.yml', kept.map((run) => ({ run, jobs: jobsFor[run.id] })), ceil);
  const pairs = [...by].map(([job, list]) => ({ name: `CI / ${job}`, workflowId: 1, runs: list.slice(0, 2) }));
  assert.deepEqual(evalAlerts({ scheduledPairs: pairs, now: NOW }), [], 'the push recovery clears lint');
  assert.deepEqual(scheduledHoldKeys(pairs), [], 'and nothing is held open');
});

test('site probes have a deadline well inside the job limit', () => {
  assert.ok(SITE_PROBE_TIMEOUT_MS <= 30000);
  const src = fs.readFileSync(path.join(root, 'scripts/ops/ops-digest.mjs'), 'utf8');
  assert.match(src, /signal: AbortSignal\.timeout\(SITE_PROBE_TIMEOUT_MS\)/);
  const wf = fs.readFileSync(path.join(root, '.github/workflows/ops-digest.yml'), 'utf8');
  const limit = Number(/timeout-minutes:\s*(\d+)/.exec(wf)[1]);
  // 4 probes + retry wait (default 180 s) must leave several minutes.
  assert.ok((4 * SITE_PROBE_TIMEOUT_MS + 180000) / 60000 < limit - 4, `probes fit in ${limit} min with room to send`);
});

test('a scheduled alert is held open until a real pass is seen', () => {
  const pairs = [
    { name: 'CHFA / watch', runs: [{ outcome: 'failure' }] },          // only one outcome found
    { name: 'News', runs: [] },                                         // none found
    { name: 'Briefs', runs: [{ outcome: 'success' }, { outcome: 'failure' }] },
  ];
  assert.deepEqual(scheduledHoldKeys(pairs), ['scheduled-chfa-watch', 'scheduled-news']);
  const src = fs.readFileSync(path.join(root, 'scripts/ops/ops-digest.mjs'), 'utf8');
  assert.match(src, /for \(const key of scheduledHoldKeys\(inputs\.scheduledPairs\)\) activeKeys\.add/);
  assert.match(src, /counts\.every\(\(n\) => n >= 2\)/, 'pages back until each job has two outcomes');
});

test('HTML escapes quotes so a title cannot break out of a link', () => {
  const html = textToHtml('PR "x" https://example.com/a"onmouseover="alert(1) done');
  assert.doesNotMatch(html, /"onmouseover=/);
  for (const m of html.matchAll(/<a href="([^"]*)">/g)) assert.doesNotMatch(m[1], /["'<>]/, 'no raw quote inside the attribute');
  assert.equal((html.match(/<a /g) || []).length, 1);
  assert.match(html, /&quot;x&quot;/);
});

test('main push and workflow_run cancels are checked for timeouts; short ones skip the job read', () => {
  const src = fs.readFileSync(path.join(root, 'scripts/ops/ops-digest.mjs'), 'utf8');
  assert.match(src, /MAIN_TIMEOUT_EVENTS = \['push', 'workflow_run'\]/);
  assert.match(src, /for \(const ev of MAIN_TIMEOUT_EVENTS\) cancelledRaw\.push\(\.\.\.\(await gh\.runs\(`status=cancelled&event=\$\{ev\}&branch=\$\{defaultBranch\}/);
  assert.match(src, /withCancelDetail\(gh, cancelledRaw\.filter\(longEnoughToTimeOut\)\)/);
  const wf = '.github/workflows/daily-audit-system.yml'; // shortest job limit 20 min
  const r = (mins) => ({ path: wf, run_started_at: '2026-12-30T01:00:00Z', updated_at: new Date(Date.parse('2026-12-30T01:00:00Z') + mins * 60000).toISOString() });
  assert.equal(longEnoughToTimeOut(r(2)), false, 'a 2-minute cancel is a superseded run');
  assert.equal(longEnoughToTimeOut(r(25)), true);
  assert.equal(scheduledOutcome({ conclusion: 'cancelled', jobOutcomes: ['stopped'] }), null, 'cancelled early by hand stays neutral');
});

test('a successful hand-started run clears a scheduled alert', () => {
  const src = fs.readFileSync(path.join(root, 'scripts/ops/ops-digest.mjs'), 'utf8');
  const body = src.slice(src.indexOf('const scheduledPairs = [];'));
  assert.doesNotMatch(body.slice(0, 2500), /runs\?event=schedule/, 'recovery history is not limited to scheduled runs');
  assert.match(body, /runs: alertHistoryRuns\(raw\)/);
  assert.ok(alertHistoryRuns([{ event: 'workflow_dispatch' }]).length === 1);
  const pair = { name: 'Build HNA', runs: lastTwoOutcomes([{ event: 'workflow_dispatch', conclusion: 'success' }, { event: 'schedule', conclusion: 'failure' }, { event: 'schedule', conclusion: 'failure' }]) };
  assert.deepEqual(evalAlerts({ scheduledPairs: [pair], now: NOW }), []);
  assert.deepEqual(scheduledHoldKeys([pair]), []);
});

test('a push run that passes the same job fixes a scheduled per-job failure', () => {
  const src = fs.readFileSync(path.join(root, 'scripts/ops/ops-digest.mjs'), 'utf8');
  assert.match(src, /for \(const x of same\.slice\(0, 15\)\) \{\n\s*const outcome = outcomeForJobs/);
  const f = run({ event: 'schedule', head_branch: 'main', name: 'CI / test:ci', created_at: '2026-12-30T10:00:00Z' });
  f.historyKey = 'k'; f.failedJobs = ['test:ci'];
  const pass = run({ event: 'push', conclusion: 'success', created_at: '2026-12-30T11:00:00Z' });
  const c = classifyFailures({ failures: [f], history: new Map([['k', [pass, f]]]), openPulls: [] });
  assert.equal(c.open.length, 0);
  assert.equal(c.fixed, 1);
});

test('the audit workflow\'s other jobs get the twice-in-a-row alert; its main job keeps its own', () => {
  const src = fs.readFileSync(path.join(root, 'scripts/ops/ops-digest.mjs'), 'utf8');
  assert.doesNotMatch(src, /run\.path !== AUDIT_WORKFLOW_PATH/);
  assert.match(src, /if \(wfPath === AUDIT_WORKFLOW_PATH && job === AUDIT_JOB_NAME\) continue;/);
  assert.ok(jobCount('.github/workflows/daily-audit-system.yml') > 1, 'audit workflow is multi-job, so it goes the per-job path');
});
