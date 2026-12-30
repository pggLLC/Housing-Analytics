#!/usr/bin/env node
/**
 * Ops digest: replaces GitHub's one-email-per-failed-run notices with
 *
 *   - a SUMMARY email three times a day (7:00 am, 12:30 pm, 6:00 pm Mountain),
 *     listing only failures that are still open, folded by check, with a count
 *     of the ones that fixed themselves; and
 *   - an ACTION email only when the owner has to do something (live site down,
 *     deploys stuck, a scheduled job failing twice in a row, the daily audit
 *     job failing).
 *
 * Alert state lives in GitHub issues labelled `ops-alert`, one per alert key,
 * so an alert emails once when it opens and once more never until it clears.
 * If the email itself cannot be sent, the script opens an `ops-alert` issue
 * that @mentions the owner, so GitHub's own notification still reaches them,
 * and exits 1.
 *
 * No address lives in this file: the recipient and sender come from the
 * RECIPIENT_EMAIL / EMAIL_USER / EMAIL_PASSWORD secrets the daily audit uses.
 *
 * Pure functions are exported for test/ops-digest.test.mjs; main() runs only
 * when this file is executed directly.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { classifyCancelled, OUTCOME, TIMEOUT_CEILING_RATIO } from '../monitoring/workflow-outcome-monitor.mjs';

export const TZ = 'America/Denver';
export const ALERT_LABEL = 'ops-alert';
const DEPLOY_WORKFLOW_PATHS = new Set([
  '.github/workflows/deploy.yml',
  '.github/workflows/pages-deploy-watchdog.yml',
  '.github/workflows/site-health.yml',
]);
const AUDIT_WORKFLOW_PATH = '.github/workflows/daily-audit-system.yml';
const AUDIT_JOB_NAME = 'Full Diagnostic Audit';
const STUCK_DEPLOY_MINUTES = 60;
const CARRY_DAYS = 7;
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// ── time helpers ───────────────────────────────────────────────────────────

export function mountainTime(date, { withDay = false } = {}) {
  const d = date instanceof Date ? date : new Date(date);
  const opts = { timeZone: TZ, hour: 'numeric', minute: '2-digit' };
  if (withDay) Object.assign(opts, { weekday: 'short', day: 'numeric', month: 'short' });
  return d.toLocaleString('en-US', opts).replace(' AM', ' am').replace(' PM', ' pm');
}

export function sameMountainDay(a, b) {
  const f = (d) => new Date(d).toLocaleDateString('en-US', { timeZone: TZ });
  return f(a) === f(b);
}

// Summary times, Mountain clock (hour, minute). The alert runs also send a
// summary that is due, so one lost to a dropped cron or a replaced pending run
// still goes out within half an hour.
export const SUMMARY_TIMES_MT = [[7, 0], [12, 30], [18, 0]];
const DUE_GRACE_HOURS = 3;

function mountainOffsetMinutes(date) {
  // Minutes to add to UTC to get Mountain wall time on that date (-420 or -360).
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(date).reduce((o, p) => ({ ...o, [p.type]: p.value }), {});
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return Math.round((asUtc - Math.floor(date.getTime() / 60000) * 60000) / 60000);
}

/** The latest summary time at or before now, as a Date. */
export function latestSlot(now = new Date()) {
  const off = mountainOffsetMinutes(now);
  const wall = new Date(now.getTime() + off * 60000); // Mountain wall clock in UTC fields
  const candidates = [];
  for (const dayBack of [0, 1]) {
    for (const [h, m] of SUMMARY_TIMES_MT) {
      const wallMs = Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate() - dayBack, h, m);
      candidates.push(new Date(wallMs - off * 60000));
    }
  }
  return candidates.filter((d) => d <= now).sort((a, b) => b - a)[0];
}

/** True when a summary time has passed since the last summary, within the grace window. */
export function summaryDue(lastSentAt, now = new Date()) {
  const slot = latestSlot(now);
  if (now - slot > DUE_GRACE_HOURS * 3600000) return false;
  return !lastSentAt || new Date(lastSentAt) < slot;
}

/**
 * Summary window: from the last summary that went out (kept in the state
 * issue) to now, never more than 24 hours. Returns { start, skip }: skip is
 * true when a summary went out less than MIN_GAP_HOURS ago, so a late cron
 * that fires after an on-time dispatch does not send a second copy.
 */
export const MIN_GAP_HOURS = 3;
export function summaryWindow(lastSentAt, now = new Date()) {
  const last = lastSentAt ? new Date(lastSentAt) : null;
  const dayAgo = new Date(now.getTime() - 24 * 3600000);
  if (!last || Number.isNaN(last.getTime())) return { start: new Date(now.getTime() - 12 * 3600000), skip: false };
  const skip = now.getTime() - last.getTime() < MIN_GAP_HOURS * 3600000;
  return { start: last < dayAgo ? dayAgo : last, skip };
}

// ── classification ─────────────────────────────────────────────────────────

/**
 * Group failed runs into what still needs a look.
 *
 * @param {object} p
 * @param {object[]} p.failures  failed runs created in the window
 * @param {Map<string, object[]>} p.history  key `${workflow_id}|${branch}` ->
 *        completed runs of that workflow on that branch, newest first
 * @param {object[]} p.openPulls  open PRs ({number,title,head:{ref,sha},html_url})
 * @param {string} p.defaultBranch
 * @param {Date} [p.windowStart]  failures created before it are carried in only
 *        while still open: they are never counted again as fixed or replaced.
 */
export function classifyFailures({ failures, history, openPulls, defaultBranch = 'main', windowStart = null }) {
  // Same-repository PRs by branch; a fork PR is matched by its own repository too.
  const prByRef = new Map(openPulls.filter((pr) => !prFromFork(pr)).map((pr) => [pr.head.ref, pr]));
  const prFor = (run) => (runFromFork(run)
    ? openPulls.find((pr) => prFromFork(pr) && pr.head.ref === run.head_branch && pr.head.repo.full_name === run.head_repository.full_name) || null
    : prByRef.get(run.head_branch) || null);
  const groups = new Map();
  let fixed = 0;
  let replaced = 0;
  const fixedByName = new Map();

  const startMs = windowStart ? windowStart.getTime() : -Infinity;
  for (const run of failures) {
    const carried = Date.parse(run.created_at) < startMs;
    const key = run.historyKey || runKey(run);
    const runs = history.get(key) || [];
    const latest = runs[0];
    const onMain = run.head_branch === defaultBranch && !runFromFork(run);
    let pr = null;

    if (!onMain) {
      pr = prFor(run);
      if (!pr) { if (!carried) replaced += 1; continue; } // PR merged or closed, or a branch with no PR
      // Judge the PR by its current head only.
      const headRuns = runs.filter((r) => r.head_sha === pr.head.sha);
      const headLatest = headRuns[0];
      if (run.head_sha !== pr.head.sha) {
        if (!headLatest || headLatest.conclusion !== 'failure') { if (!carried) replaced += 1; continue; }
      } else if (headLatest && headLatest.conclusion === 'success') {
        if (!carried) { fixed += 1; fixedByName.set(run.name, (fixedByName.get(run.name) || 0) + 1); }
        continue;
      }
    } else if (latest && latest.conclusion === 'success' && Date.parse(latest.created_at) >= Date.parse(run.created_at)) {
      if (!carried) { fixed += 1; fixedByName.set(run.name, (fixedByName.get(run.name) || 0) + 1); }
      continue;
    }

    const section = sectionFor(run, onMain);
    // A carried failure of a push-run check on main is dropped once that
    // check has stopped running (no run in the 12 hours before the window): the next
    // push re-runs a live check, so an old red with nothing after it means
    // the workflow no longer runs that way. Scheduled and deploy jobs carry.
    if (carried && section === 'main' && (!latest || Date.parse(latest.created_at) < startMs - 12 * 3600000)) continue;
    const gkey = `${section}|${run.historyKey || runKey(run)}|${pr ? pr.number : ''}`;
    const g = groups.get(gkey) || {
      section, name: run.name, branch: run.head_branch, event: run.event,
      count: 0, first: run.created_at, last: run.created_at, url: run.html_url, pr,
    };
    g.count += 1;
    if (run.created_at < g.first) g.first = run.created_at;
    if (run.created_at >= g.last) { g.last = run.created_at; g.url = run.html_url; }
    groups.set(gkey, g);
  }

  const order = ['deploy', 'scheduled', 'main', 'pr'];
  const open = [...groups.values()].sort((a, b) => (
    order.indexOf(a.section) - order.indexOf(b.section) || (a.last < b.last ? 1 : -1)
  ));
  return { open, fixed, replaced, fixedByName };
}

export function sectionFor(run, onMain) {
  if (DEPLOY_WORKFLOW_PATHS.has(run.path)) return 'deploy';
  if (!onMain) return 'pr';
  if (run.event === 'schedule' || run.event === 'workflow_dispatch') return 'scheduled';
  return 'main';
}

// ── alert rules ────────────────────────────────────────────────────────────

/** A run (or PR) whose code comes from another repository. */
export function runFromFork(run) {
  return Boolean(run.head_repository && run.repository && run.head_repository.full_name !== run.repository.full_name);
}
function prFromFork(pr) {
  return Boolean(pr.head && pr.head.repo && pr.base && pr.base.repo && pr.head.repo.full_name !== pr.base.repo.full_name);
}
/** History key: workflow + branch, with a fork's repository kept apart. */
export function runKey(run) {
  return runFromFork(run)
    ? `${run.workflow_id}|fork:${run.head_repository.full_name}:${run.head_branch}`
    : `${run.workflow_id}|${run.head_branch}`;
}

/**
 * Job ceilings from a workflow file: timeout-minutes per job name, and the
 * largest. A job with none gets GitHub's default of 360 minutes.
 */
export const DEFAULT_CEILING_MINUTES = 360;
export function workflowCeilings(yamlText) {
  const byJob = new Map();
  const jobIds = new Set();
  let max = 0;
  let min = Infinity;
  const lines = String(yamlText || '').split('\n');
  const start = lines.findIndex((l) => /^jobs:\s*$/.test(l));
  if (start < 0) return { byJob, jobIds, max: DEFAULT_CEILING_MINUTES, min: DEFAULT_CEILING_MINUTES };
  let cur = null;
  const close = () => {
    if (!cur) return;
    const t = cur.timeout || DEFAULT_CEILING_MINUTES;
    if (cur.name) byJob.set(cur.name, t);
    byJob.set(cur.id, t);
    jobIds.add(cur.id);
    max = Math.max(max, t);
    min = Math.min(min, t);
  };
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break;
    const job = /^  ([\w-]+):\s*$/.exec(line);
    if (job) { close(); cur = { id: job[1], name: null, timeout: null }; continue; }
    if (!cur) continue;
    const name = /^    name:\s*['"]?(.+?)['"]?\s*$/.exec(line);
    if (name) cur.name = name[1];
    const t = /^    timeout-minutes:\s*(\d+)/.exec(line);
    if (t) cur.timeout = Number(t[1]);
  }
  close();
  return { byJob, jobIds, max: max || DEFAULT_CEILING_MINUTES, min: Number.isFinite(min) ? min : DEFAULT_CEILING_MINUTES };
}
const ceilingCache = new Map();
export function ceilingFor(workflowPath, jobName = null) {
  if (!ceilingCache.has(workflowPath)) {
    let text = '';
    try { text = fs.readFileSync(path.join(REPO_ROOT, workflowPath), 'utf8'); } catch { /* unknown file: default ceiling */ }
    ceilingCache.set(workflowPath, workflowCeilings(text));
  }
  const c = ceilingCache.get(workflowPath);
  return (jobName && c.byJob.get(jobName)) || c.max;
}

/** Steps a job really ran (finished and not skipped). */
export function stepsRunOf(jobs) {
  return (jobs || []).reduce((n, j) => n + (j.steps || []).filter((st) => st.conclusion && st.conclusion !== 'skipped').length, 0);
}

/**
 * 'failure' | 'success' | null (not an outcome). A cancelled run counts as a
 * failure only when the shared monitor calls it a timeout: it ran steps AND
 * reached 95% of its own timeout-minutes. A run evicted from a queue (no
 * steps) or stopped early by hand is not an outcome. A cancelled run whose
 * steps were not read (no stepsRun) is not an outcome either.
 */
export function scheduledOutcome(run) {
  if (run.conclusion === 'failure' || run.conclusion === 'timed_out') return 'failure';
  if (run.conclusion === 'success') return 'success';
  if (run.conclusion === 'cancelled') {
    if (Array.isArray(run.jobOutcomes)) return run.jobOutcomes.includes(OUTCOME.TIMED_OUT) ? 'failure' : null;
    return classifyCancelled(run, run.ceilingMinutes) === OUTCOME.TIMED_OUT ? 'failure' : null;
  }
  return null;
}

/**
 * Each cancelled job of a run judged on its own: its own steps, its own
 * start and end, and its own timeout-minutes (by job name in the workflow
 * file; the workflow's largest when the name isn't found, as for matrix jobs).
 */
export function jobOutcomes(workflowPath, jobs, ceilingOf = ceilingFor) {
  return (jobs || []).filter((j) => j.conclusion === 'cancelled').map((j) => classifyCancelled({
    stepsRun: stepsRunOf([j]), run_started_at: j.started_at, updated_at: j.completed_at,
  }, ceilingOf(workflowPath, j.name)));
}

/** One job's outcome: 'failure' | 'success' | null (skipped, evicted, stopped by hand). */
export function jobOutcome(workflowPath, job, ceilingOf = ceilingFor) {
  if (job.conclusion === 'failure' || job.conclusion === 'timed_out') return 'failure';
  if (job.conclusion === 'success') return 'success';
  if (job.conclusion === 'cancelled') return jobOutcomes(workflowPath, [job], ceilingOf)[0] === OUTCOME.TIMED_OUT ? 'failure' : null;
  return null;
}

/** Workflows with more than one job may run different jobs on different crons. */
export function jobCount(workflowPath) {
  ceilingFor(workflowPath);
  return Math.max(1, ceilingCache.get(workflowPath).jobIds.size);
}

/**
 * Per-job histories of a workflow's runs (newest first): job name -> list of
 * { ...run, conclusion, outcome } holding only runs where that job really ran.
 * A later success of a different job never counts as this job's recovery.
 */
export function perJobHistory(workflowPath, runsWithJobs, ceilingOf = ceilingFor) {
  const byJob = new Map();
  for (const { run, jobs } of runsWithJobs) {
    for (const job of jobs || []) {
      const outcome = jobOutcome(workflowPath, job, ceilingOf);
      if (!outcome) continue;
      if (!byJob.has(job.name)) byJob.set(job.name, []);
      byJob.get(job.name).push({ ...run, conclusion: outcome, outcome, job: job.name, html_url: job.html_url || run.html_url });
    }
  }
  return byJob;
}

const JOB_SPLIT_EVENTS = new Set(['schedule', 'workflow_dispatch']);
// Events whose cancelled runs may be timeouts (not superseded by a push).
const TIMEOUT_EVENTS = JOB_SPLIT_EVENTS;
const MAIN_TIMEOUT_EVENTS = ['push', 'workflow_run'];
// Runs on main that count toward an alert's history: scheduled, hand-started,
// and main push / workflow_run runs, so a fix that a push run proves (job by
// job for multi-job workflows) clears the alert. Fork runs never count.
const ALERT_HISTORY_EVENTS = new Set([...JOB_SPLIT_EVENTS, ...MAIN_TIMEOUT_EVENTS]);
export function alertHistoryRuns(raw) {
  return (raw || []).filter((x) => ALERT_HISTORY_EVENTS.has(x.event) && !runFromFork(x));
}

/** A run shorter than 95% of its workflow's shortest job limit can't be a timeout. */
export function longEnoughToTimeOut(run) {
  const start = Date.parse(run.run_started_at || run.created_at);
  const end = Date.parse(run.updated_at);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return true;
  ceilingFor(run.path);
  return (end - start) / 60000 >= ceilingCache.get(run.path).min * TIMEOUT_CEILING_RATIO;
}
const jobsCache = new Map();
async function runJobs(gh, runId) {
  if (!jobsCache.has(runId)) jobsCache.set(runId, ((await gh.get(`/actions/runs/${runId}/jobs?per_page=100`)).jobs) || []);
  return jobsCache.get(runId);
}

/**
 * Judge a run only by the named jobs: 'failure' if any of them failed (or
 * timed out), 'success' if they ran clean, null if none of them ran.
 */
export function outcomeForJobs(workflowPath, jobs, names, ceilingOf = ceilingFor) {
  const outs = (jobs || []).filter((j) => names.includes(j.name)).map((j) => jobOutcome(workflowPath, j, ceilingOf)).filter(Boolean);
  if (outs.includes('failure')) return 'failure';
  return outs.length ? 'success' : null;
}

/** Read steps and ceilings for the cancelled runs in a list (others unchanged). */
export async function withCancelDetail(gh, runs) {
  const out = [];
  for (const run of runs) {
    if (run.conclusion !== 'cancelled') { out.push(run); continue; }
    const jobs = { jobs: await runJobs(gh, run.id) };
    out.push({ ...run, stepsRun: stepsRunOf(jobs.jobs), jobOutcomes: jobOutcomes(run.path, jobs.jobs) });
  }
  return out;
}

/** The audit job's outcome, with a timeout counted as a failure. */
export function auditJobOutcome(job, ceilingMinutes = ceilingFor(AUDIT_WORKFLOW_PATH, AUDIT_JOB_NAME)) {
  return scheduledOutcome({
    conclusion: job.conclusion,
    run_started_at: job.started_at,
    updated_at: job.completed_at,
    stepsRun: stepsRunOf([job]),
    ceilingMinutes,
  });
}

/** Newest two real outcomes of a scheduled workflow (runs newest first). */
export function lastTwoOutcomes(runs) {
  return runs.map((r) => ({ ...r, outcome: scheduledOutcome(r) })).filter((r) => r.outcome).slice(0, 2);
}

/** Scheduled alert keys whose newest outcome is not a pass: never cleared. */
export function scheduledHoldKeys(scheduledPairs) {
  return (scheduledPairs || []).filter((p) => !p.runs[0] || p.runs[0].outcome !== 'success').map((p) => `scheduled-${slug(p.name)}`);
}

/**
 * Decide which ACTION alerts are true right now. Each alert:
 * { key, title, what, why, todo, owner, link }
 */
export function evaluateAlerts({
  site,            // { ok, detail }
  live,            // { commit, built_at } | null
  mainHead,        // { sha, date }
  lastDeploy,      // newest deploy.yml run on main (any status) | null
  scheduledPairs,  // [{ name, url, runs: [newest, second] }]
  auditRun,        // { conclusion, url, failedJob } | null  (latest scheduled run)
  now = new Date(),
}) {
  const alerts = [];

  if (site && !site.ok) {
    alerts.push({
      key: 'site-down',
      title: 'the live site is not answering',
      what: `cohoanalytics.com failed two checks a few minutes apart (${site.detail}).`,
      why: 'Visitors see an error page or nothing at all.',
      todo: 'Open https://cohoanalytics.com/ yourself. If it is down for you too, tell the project chat "the site is down" and Claude will check the deploy and GitHub status. Do not touch DNS.',
      owner: 'Nobody yet.',
      link: 'https://www.githubstatus.com/',
    });
  }

  if (live && mainHead && live.commit && !mainHead.sha.startsWith(live.commit.slice(0, 7))) {
    const headAge = (now - new Date(mainHead.date)) / 60000;
    const deployIdle = !lastDeploy || lastDeploy.status === 'completed';
    // Stuck unless a deploy of the current main head succeeded (then the
    // live check will catch up). An older success does not cover newer
    // commits, and no deploy at all is stuck too.
    const headDeployed = lastDeploy && lastDeploy.conclusion === 'success' && lastDeploy.head_sha === mainHead.sha;
    if (headAge > STUCK_DEPLOY_MINUTES && deployIdle && !headDeployed) {
      alerts.push({
        key: 'deploys-stuck',
        title: 'merged changes are not reaching the live site',
        what: `Main is at ${mainHead.sha.slice(0, 7)} (${Math.round(headAge)} minutes ago) but the live site is still ${String(live.commit).slice(0, 7)} (built ${mountainTime(live.built_at, { withDay: true })}). ${!lastDeploy ? 'No deploy has run on main.' : lastDeploy.head_sha === mainHead.sha ? `The deploy of main ended "${lastDeploy.conclusion}".` : `No deploy has run for ${mainHead.sha.slice(0, 7)}; the last one was for ${String(lastDeploy.head_sha).slice(0, 7)} and ended "${lastDeploy.conclusion}".`}`,
        why: 'Anything merged since that build, fixes included, is not live.',
        todo: 'If a thread is already on it, nothing. Otherwise reply "fix the deploy" in the project chat. Never re-run a failed deploy: start one fresh run after the cause is fixed.',
        owner: 'Cutover thread owns deploys.',
        link: lastDeploy ? lastDeploy.html_url : 'https://github.com/pggLLC/Housing-Analytics/actions/workflows/deploy.yml',
      });
    }
  }

  for (const pair of scheduledPairs || []) {
    const [a, b] = pair.runs;
    if (a && b && a.outcome === 'failure' && b.outcome === 'failure') {
      alerts.push({
        key: `scheduled-${slug(pair.name)}`,
        workflowId: pair.workflowId,
        title: `"${pair.name}" failed twice in a row`,
        what: `The scheduled job "${pair.name}" failed (or ran out of time) at ${mountainTime(b.created_at, { withDay: true })} and again at ${mountainTime(a.created_at, { withDay: true })}.`,
        why: 'The data or check it keeps up to date is going stale until it runs clean.',
        todo: `Reply "fix ${pair.name}" in the project chat, or ignore if a thread already named it.`,
        owner: 'Nobody yet.',
        link: a.html_url,
      });
    }
  }

  if (auditRun && auditRun.failedJob) {
    alerts.push({
      key: 'daily-audit-failed',
      title: 'the daily audit did not finish or could not email',
      what: `The ${mountainTime(auditRun.created_at, { withDay: true })} Daily Audit run failed in "${auditRun.failedJob}". When its email cannot send (for example Google rejecting the app password), this is how you hear about it.`,
      why: 'The audit is the check that says "deploy blocked" or "critical". Without it you get no audit report.',
      todo: 'Open the run and read the last red line. If it says "Invalid login" or "Username and Password not accepted": make a new Gmail app password and update the EMAIL_USER and EMAIL_PASSWORD secrets (Housing-Analytics > Settings > Secrets and variables > Actions). Otherwise reply "fix the daily audit" in the project chat.',
      owner: 'You, for passwords. Claude threads, for code.',
      link: auditRun.url,
    });
  }

  return alerts;
}

export function slug(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}

// ── email bodies ───────────────────────────────────────────────────────────

const SECTION_TITLES = {
  deploy: 'Live site and deploys',
  scheduled: 'Scheduled data jobs',
  main: 'Checks on main',
  pr: 'Open PRs (threads are on these)',
};

export function buildSummary({ now, windowStart, live, mainHead, classified, cancelled, skipped, codexOpen, codexNew, openAlerts }) {
  const { open, fixed, replaced, fixedByName } = classified;
  const nonPr = open.filter((g) => g.section !== 'pr');
  const prs = open.filter((g) => g.section === 'pr');
  const prCount = new Set(prs.map((g) => g.pr && g.pr.number)).size;
  const when = mountainTime(now, { withDay: true });
  const subject = nonPr.length === 0 && openAlerts.length === 0
    ? `COHO summary, ${when}: all clear${prCount ? `, ${prCount} PR(s) with failing checks` : ''}${fixed ? `, ${fixed} fixed themselves` : ''}`
    : `COHO summary, ${when}: ${nonPr.length} problem(s) open, ${fixed} fixed themselves`;

  const lines = [];
  lines.push(`Covers ${mountainTime(windowStart, { withDay: true })} to ${mountainTime(now)} (Mountain time).`);
  lines.push('');
  if (live) {
    const behind = mainHead && live.commit && !mainHead.sha.startsWith(String(live.commit).slice(0, 7));
    lines.push(`LIVE SITE: up, build ${String(live.commit).slice(0, 7)} (built ${mountainTime(live.built_at, { withDay: true })}).${behind ? ` Main is at ${mainHead.sha.slice(0, 7)}, not live yet.` : ' Matches main.'}`);
  } else {
    lines.push('LIVE SITE: could not read version.json. See ACTION email if it stays down.');
  }
  lines.push('');

  if (openAlerts.length) {
    lines.push(`ACTION ALERTS STILL OPEN (${openAlerts.length}):`);
    for (const a of openAlerts) lines.push(`- ${a.title.replace(/^\[ops-alert\]\s*/, '')}  ${a.html_url}`);
    lines.push('');
  }

  if (nonPr.length === 0) {
    lines.push('OPEN PROBLEMS: none.');
  } else {
    lines.push(`OPEN PROBLEMS (${nonPr.length}):`);
    for (const section of ['deploy', 'scheduled', 'main']) {
      const gs = nonPr.filter((g) => g.section === section);
      if (!gs.length) continue;
      lines.push(`  ${SECTION_TITLES[section]}:`);
      for (const g of gs) {
        const t = (d) => mountainTime(d, { withDay: sameMountainDay(d, now) ? false : true });
        const times = g.count > 1
          ? `failed ${g.count} times since ${t(g.first)} (last ${t(g.last)})`
          : `failed at ${t(g.last)}`;
        const hint = section === 'scheduled' && g.count === 1
          ? ' First failure: one more before it becomes an ACTION email.'
          : '';
        lines.push(`  - ${g.name} ${times}.${hint} ${g.url}`);
      }
    }
  }
  lines.push('');

  if (prs.length) {
    lines.push(`${SECTION_TITLES.pr}: ${prCount} PR(s) whose newest commit has a failing check. No step for you.`);
    const byPr = new Map();
    for (const g of prs) {
      const k = g.pr.number;
      const e = byPr.get(k) || { pr: g.pr, names: [] };
      e.names.push(g.name);
      byPr.set(k, e);
    }
    for (const { pr, names } of byPr.values()) {
      lines.push(`  - #${pr.number} ${truncate(pr.title, 70)}: ${[...new Set(names)].join(', ')}`);
    }
    lines.push('');
  }

  if (fixed) {
    const parts = [...fixedByName.entries()].sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n} x${c}`);
    lines.push(`FIXED THEMSELVES (${fixed}): passed on the next run. ${parts.join(', ')}.`);
  } else {
    lines.push('FIXED THEMSELVES: none.');
  }
  lines.push(`NOT COUNTED: ${cancelled} cancelled (replaced by newer pushes), ${skipped} skipped, ${replaced} failure(s) on PRs that have since closed or moved on.`);
  lines.push('');
  lines.push(`CODEX FINDINGS: ${codexOpen} open codex-review issue(s)${codexNew.length ? `, ${codexNew.length} new: ${codexNew.map((i) => `#${i.number}`).join(', ')}` : ', none new'}.`);
  lines.push('');
  lines.push('Next summary at the next of 7:00 am, 12:30 pm or 6:00 pm Mountain. A summary is sent even when all is clear, so a missing one means something is wrong.');

  const text = lines.join('\n');
  return { subject, text, html: textToHtml(text) };
}

export function buildAlertEmail(alert) {
  const subject = `ACTION: ${alert.title}`;
  const text = [
    `WHAT BROKE: ${alert.what}`,
    '',
    `WHY IT MATTERS: ${alert.why}`,
    '',
    `WHAT TO DO: ${alert.todo}`,
    '',
    `WHO IS ON IT: ${alert.owner}`,
    '',
    `LINK: ${alert.link}`,
    '',
    'You get this once. The summary keeps listing it until it clears, and a "cleared" note is added to its GitHub issue.',
  ].join('\n');
  return { subject, text, html: textToHtml(text) };
}

function truncate(s, n) { s = String(s || ''); return s.length > n ? `${s.slice(0, n - 1)}…` : s; }

export function textToHtml(text) {
  // Quotes are escaped too: PR titles and run names are other people's text,
  // and a link's address goes inside an attribute.
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const linked = esc(text).replace(/https:\/\/[^\s<>"']+/g, (u) => `<a href="${u}">${u}</a>`);
  return `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:15px;line-height:1.45;white-space:pre-wrap">${linked}</div>`;
}

// ── GitHub + network I/O (not unit-tested) ─────────────────────────────────

function makeGh(token, repo, { readOnly = false } = {}) {
  const base = `https://api.github.com/repos/${repo}`;
  async function call(method, path, body) {
    if (readOnly && method !== 'GET') {
      console.log(`[ops-digest] DRY RUN, not written: ${method} ${path} ${body && body.title ? body.title : ''}`);
      return null;
    }
    if (process.env.OPS_USE_GH_CLI === '1') {
      // Local dry runs only: route through the gh CLI's own auth.
      const { execFileSync } = await import('node:child_process');
      const rel = path.startsWith('http') ? path.replace('https://api.github.com/', '') : `repos/${repo}${path}`;
      return JSON.parse(execFileSync('gh', ['api', '-X', method, rel], { maxBuffer: 64 * 1024 * 1024 }).toString() || 'null');
    }
    const res = await fetch(path.startsWith('http') ? path : `${base}${path}`, {
      method,
      signal: AbortSignal.timeout(30000),
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok && res.status !== 422) {
      throw new Error(`GitHub ${method} ${path} -> ${res.status} ${await res.text()}`);
    }
    return res.status === 204 ? null : res.json();
  }
  return {
    get: (p) => call('GET', p),
    post: (p, b) => call('POST', p, b),
    patch: (p, b) => call('PATCH', p, b),
    async runs(query, maxPages = 10) {
      const out = [];
      let total = 0;
      for (let page = 1; page <= maxPages; page += 1) {
        const r = await call('GET', `/actions/runs?${query}&per_page=100&page=${page}`);
        total = r.total_count;
        out.push(...r.workflow_runs);
        if (r.workflow_runs.length < 100) break;
      }
      return { runs: out, total };
    },
  };
}

async function fetchLive(siteUrl) {
  try {
    // The deadline covers the body read too.
    const res = await fetch(`${siteUrl}/version.json?ts=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(SITE_PROBE_TIMEOUT_MS) });
    if (!res.ok) return null;
    return await res.json();
  } catch { return null; }
}

// Each probe gets 20 seconds: four probes plus the retry wait stay well
// inside the job's 15-minute limit, leaving time to send the alert.
export const SITE_PROBE_TIMEOUT_MS = 20000;
async function checkSite(siteUrl, retryDelayMs) {
  async function once() {
    const out = [];
    for (const path of ['/', '/version.json']) {
      try {
        const res = await fetch(`${siteUrl}${path}?ts=${Date.now()}`, { redirect: 'follow', signal: AbortSignal.timeout(SITE_PROBE_TIMEOUT_MS) });
        if (!res.ok) out.push(`${path} answered ${res.status}`);
        else await res.arrayBuffer();
      } catch (e) {
        out.push(e.name === 'TimeoutError' ? `${path} gave no answer in ${SITE_PROBE_TIMEOUT_MS / 1000} seconds` : `${path} ${e.cause?.code || e.message}`);
      }
    }
    return out;
  }
  const first = await once();
  if (!first.length) return { ok: true };
  await new Promise((r) => setTimeout(r, retryDelayMs));
  const second = await once();
  return second.length ? { ok: false, detail: second.join('; ') } : { ok: true };
}

async function sendMail({ subject, text, html }) {
  const { RECIPIENT_EMAIL, EMAIL_USER, EMAIL_PASSWORD, OPS_DIGEST_DRY_RUN } = process.env;
  if (OPS_DIGEST_DRY_RUN === '1') {
    console.log(`[ops-digest] DRY RUN, not sent.\nSubject: ${subject}\n\n${text}\n`);
    return { sent: true, dryRun: true };
  }
  if (!RECIPIENT_EMAIL || !EMAIL_USER || !EMAIL_PASSWORD) {
    return { sent: false, error: 'RECIPIENT_EMAIL, EMAIL_USER or EMAIL_PASSWORD secret is not set' };
  }
  const { default: nodemailer } = await import('nodemailer');
  const transporter = nodemailer.createTransport({ service: 'gmail', auth: { user: EMAIL_USER, pass: EMAIL_PASSWORD } });
  try {
    await transporter.sendMail({ from: `COHO ops <${EMAIL_USER}>`, to: RECIPIENT_EMAIL, subject, text, html });
    console.log(`[ops-digest] sent: ${subject}`);
    return { sent: true };
  } catch (err) {
    return { sent: false, error: err.message };
  }
}

async function openAlertIssues(gh) {
  const issues = await gh.get(`/issues?state=open&labels=${ALERT_LABEL}&per_page=100`);
  return (issues || []).filter((i) => !i.pull_request);
}

const alertTitle = (key) => `[${ALERT_LABEL}] ${key}`;

async function ensureLabel(gh) {
  await gh.post('/labels', { name: ALERT_LABEL, color: 'b60205', description: 'Opened and closed by the ops digest workflow' });
}

async function raiseSendFailure(gh, existing, error, subject) {
  const key = 'digest-email-failed';
  if (existing.some((i) => i.title === alertTitle(key))) return;
  const mention = process.env.OPS_MENTION ? `@${process.env.OPS_MENTION} ` : '';
  await ensureLabel(gh);
  await gh.post('/issues', {
    title: alertTitle(key),
    labels: [ALERT_LABEL],
    body: `${mention}The ops digest could not send its email.\n\n**Error:** \`${String(error).slice(0, 300)}\`\n\n**Email it tried to send:** ${subject}\n\n**What to do:** if the error says "Invalid login" or "Username and Password not accepted", make a new Gmail app password and update the \`EMAIL_USER\` and \`EMAIL_PASSWORD\` secrets (Settings > Secrets and variables > Actions). The daily audit uses the same two secrets.\n\nThis issue closes itself after the next email goes out.\n\n[Workflow run](${runUrl()})`,
  });
}

async function clearSendFailure(gh, existing) {
  const issue = existing.find((i) => i.title === alertTitle('digest-email-failed'));
  if (!issue) return;
  await gh.post(`/issues/${issue.number}/comments`, { body: `Cleared: email sent again at ${mountainTime(new Date(), { withDay: true })} MT. [Run](${runUrl()})` });
  await gh.patch(`/issues/${issue.number}`, { state: 'closed', state_reason: 'completed' });
}

function runUrl() {
  const { GITHUB_SERVER_URL = 'https://github.com', GITHUB_REPOSITORY, GITHUB_RUN_ID } = process.env;
  return GITHUB_RUN_ID ? `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}` : '(local run)';
}

const STATE_TITLE = '[ops-digest] state';

/** The state issue (closed, never notifies after creation) holds the last summary time. */
async function readState(gh) {
  const found = await gh.get(`/issues?state=all&labels=${ALERT_LABEL}-state&per_page=10`);
  const issue = (found || []).find((i) => i.title === STATE_TITLE && !i.pull_request) || null;
  let state = {};
  if (issue) {
    const m = /```json\n([\s\S]*?)\n```/.exec(issue.body || '');
    if (m) { try { state = JSON.parse(m[1]); } catch { state = {}; } }
  }
  return { issue, state };
}

async function writeState(gh, issue, state) {
  const body = `Kept by .github/workflows/ops-digest.yml. Do not edit.\n\n\`\`\`json\n${JSON.stringify(state)}\n\`\`\``;
  if (issue) { await gh.patch(`/issues/${issue.number}`, { body }); return; }
  await gh.post('/labels', { name: `${ALERT_LABEL}-state`, color: 'ededed', description: 'State for the ops digest workflow' });
  const created = await gh.post('/issues', { title: STATE_TITLE, labels: [`${ALERT_LABEL}-state`], body });
  if (created && created.number) await gh.patch(`/issues/${created.number}`, { state: 'closed', state_reason: 'completed' });
}

async function runSummary(gh, { siteUrl, defaultBranch, now, windowStart }) {
  const since = windowStart.toISOString().replace(/\.\d{3}Z$/, 'Z');
  const created = `created=%3E%3D${since}`;
  // Failures are read back CARRY_DAYS, not just the window, so one that is
  // still failing stays in every summary until a run passes; only failures in
  // the window count toward "fixed themselves" and "replaced".
  const carrySince = new Date(Math.min(windowStart.getTime(), now.getTime() - CARRY_DAYS * 86400000))
    .toISOString().replace(/\.\d{3}Z$/, 'Z');
  const { runs: failures } = await gh.runs(`status=failure&created=%3E%3D${carrySince}`);
  // A run GitHub marks "timed_out" is a failure too.
  const { runs: timedOut } = await gh.runs(`status=timed_out&created=%3E%3D${carrySince}`, 2);
  failures.push(...timedOut.map((r) => ({ ...r, conclusion: 'failure', timedOut: true })));
  // A scheduled or hand-started run that ran out of time ends "cancelled":
  // count it as a failure here too, and not among the harmless cancelled runs.
  // (PR and push runs are cancelled by newer pushes, which is harmless.)
  // Main's push and workflow_run checks are never cancelled by newer pushes
  // either, so a long cancel there is checked too. Only runs long enough to
  // reach their workflow's shortest job limit are read job by job.
  const cancelledRaw = [];
  for (const ev of TIMEOUT_EVENTS) cancelledRaw.push(...(await gh.runs(`status=cancelled&event=${ev}&created=%3E%3D${carrySince}`, 3)).runs);
  for (const ev of MAIN_TIMEOUT_EVENTS) cancelledRaw.push(...(await gh.runs(`status=cancelled&event=${ev}&branch=${defaultBranch}&created=%3E%3D${carrySince}`, 10)).runs);
  const cancelledScheduled = await withCancelDetail(gh, cancelledRaw.filter(longEnoughToTimeOut));
  const timeouts = cancelledScheduled.filter((r) => scheduledOutcome(r) === 'failure');
  failures.push(...timeouts.map((r) => ({ ...r, conclusion: 'failure', timedOut: true })));
  const timeoutsInWindow = timeouts.filter((r) => Date.parse(r.created_at) >= windowStart.getTime()).length;
  const { total: cancelledAll } = await gh.runs(`status=cancelled&${created}`, 1);
  const cancelled = Math.max(0, cancelledAll - timeoutsInWindow);
  const { total: skipped } = await gh.runs(`status=skipped&${created}`, 1);

  // A workflow with several jobs may run them on different crons, so each
  // failure there is tracked by the jobs that failed: only a later clean run
  // of those same jobs counts as fixed.
  // (Scheduled and hand-started runs only: PR and push checks run all their jobs every time.)
  // Each failed job becomes its own entry, so it groups with the same job's
  // other failures and is fixed only by that job's next clean run.
  const expanded = [];
  for (const run of failures) {
    if (!JOB_SPLIT_EVENTS.has(run.event) || jobCount(run.path) < 2) { expanded.push(run); continue; }
    const failed = (await runJobs(gh, run.id)).filter((j) => jobOutcome(run.path, j) === 'failure');
    if (!failed.length) { expanded.push(run); continue; }
    for (const j of failed) {
      expanded.push({ ...run, name: `${run.name} / ${j.name}`, html_url: j.html_url || run.html_url,
        failedJobs: [j.name], historyKey: `${runKey(run)}|job:${j.name}` });
    }
  }
  failures.splice(0, failures.length, ...expanded);
  const history = new Map();
  for (const run of failures) {
    const key = run.historyKey || runKey(run);
    if (history.has(key)) continue;
    const r = await gh.get(`/actions/workflows/${run.workflow_id}/runs?branch=${encodeURIComponent(run.head_branch)}&status=completed&per_page=20`);
    const same = (r.workflow_runs || []).filter((x) => runKey(x) === runKey(run));
    if (run.failedJobs) {
      const judged = [];
      // Any later run on the same branch that ran this job counts (a push
      // run of ci-checks can fix a scheduled one); runs where the job was
      // skipped or stopped early say nothing.
      for (const x of same.slice(0, 15)) {
        const outcome = outcomeForJobs(run.path, await runJobs(gh, x.id), run.failedJobs);
        if (outcome) judged.push({ ...x, conclusion: outcome });
      }
      history.set(key, judged);
      continue;
    }
    history.set(key, (await withCancelDetail(gh, same.filter((x) => TIMEOUT_EVENTS.has(x.event) || x.conclusion !== 'cancelled')))
      .map((x) => ({ ...x, conclusion: TIMEOUT_EVENTS.has(x.event) ? scheduledOutcome(x) : x.conclusion }))
      .filter((x) => ['success', 'failure'].includes(x.conclusion)));
  }

  const openPulls = [];
  for (let page = 1; page <= 3; page += 1) {
    const p = await gh.get(`/pulls?state=open&per_page=100&page=${page}`);
    openPulls.push(...p);
    if (p.length < 100) break;
  }

  const classified = classifyFailures({ failures, history, openPulls, defaultBranch, windowStart });
  const live = await fetchLive(siteUrl);
  const head = await gh.get(`/commits/${defaultBranch}`);
  const mainHead = { sha: head.sha, date: head.commit.committer.date };

  const codex = await gh.get('/issues?state=open&labels=codex-review&per_page=100');
  const codexIssues = (codex || []).filter((i) => !i.pull_request);
  const codexNew = codexIssues.filter((i) => Date.parse(i.created_at) >= windowStart.getTime());
  const openAlerts = (await openAlertIssues(gh));

  return buildSummary({
    now, windowStart, live, mainHead, classified, cancelled, skipped,
    codexOpen: codexIssues.length, codexNew, openAlerts,
  });
}

export const WORKFLOW_MARKER = /<!-- ops-alert-workflow:(\d+) -->/;

async function gatherAlertInputs(gh, { siteUrl, defaultBranch, now, retryDelayMs }, existing = []) {
  const site = await checkSite(siteUrl, retryDelayMs);
  const live = await fetchLive(siteUrl);
  const head = await gh.get(`/commits/${defaultBranch}`);
  const mainHead = { sha: head.sha, date: head.commit.committer.date };
  const deploys = await gh.get(`/actions/workflows/deploy.yml/runs?branch=${defaultBranch}&per_page=1`);
  const lastDeploy = (deploys.workflow_runs || [])[0] || null;

  // Scheduled jobs that failed in the last 3 days: check their last two scheduled runs.
  const since = new Date(now - 3 * 86400000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  // Timed-out runs end "cancelled", so those are read too. Workflows with an
  // alert already open are always re-checked, however old their failures, so
  // a weekly job's alert clears only on a real passing run.
  const { runs: failedScheduled } = await gh.runs(`status=failure&event=schedule&branch=${defaultBranch}&created=%3E%3D${since}`, 2);
  const cancelledScheduled = await withCancelDetail(gh, (await gh.runs(`status=cancelled&event=schedule&branch=${defaultBranch}&created=%3E%3D${since}`, 2)).runs);
  const { runs: timedOutScheduled } = await gh.runs(`status=timed_out&event=schedule&branch=${defaultBranch}&created=%3E%3D${since}`, 2);
  const candidates = new Map();
  for (const run of [...failedScheduled, ...timedOutScheduled, ...cancelledScheduled.filter((r) => scheduledOutcome(r) === 'failure')]) {
    if (!candidates.has(run.workflow_id)) candidates.set(run.workflow_id, run.name);
  }
  for (const issue of existing) {
    const m = WORKFLOW_MARKER.exec(issue.body || '');
    if (m && !candidates.has(Number(m[1]))) candidates.set(Number(m[1]), null);
  }
  const scheduledPairs = [];
  // Scheduled, hand-started and main push / workflow_run runs all count: a
  // later passing run of the same job clears the alert (judged on the same
  // job for multi-job workflows); PR and fork runs are left out.
  const pageOf = async (workflowId, page) => {
    const raw = (await gh.get(`/actions/workflows/${workflowId}/runs?branch=${defaultBranch}&status=completed&per_page=30&page=${page}`)).workflow_runs || [];
    return { raw, runs: alertHistoryRuns(raw) };
  };
  for (const [workflowId, knownName] of candidates) {
    const first = await pageOf(workflowId, 1);
    const runs = first.runs.slice(0, 10);
    const name = knownName || (first.raw[0] && first.raw[0].name) || `workflow ${workflowId}`;
    const wfPath = first.raw[0] && first.raw[0].path;
    if (wfPath && jobCount(wfPath) > 1) {
      // Several jobs, possibly on different crons: each job keeps its own
      // record, so one job's success never clears another job's failures.
      // Page back (up to 10 pages) until every job that ran has two outcomes:
      // a daily job's runs must not push a weekly job's history off the page.
      const withJobs = [];
      let page = 1;
      let cur = first;
      for (;;) {
        for (const run of cur.runs) withJobs.push({ run, jobs: await runJobs(gh, run.id) });
        const counts = [...perJobHistory(wfPath, withJobs).values()].map((l) => l.length);
        if (counts.length && counts.every((n) => n >= 2)) break;
        if (cur.raw.length < 30 || page >= 10) break;
        page += 1;
        cur = await pageOf(workflowId, page);
      }
      for (const [job, list] of perJobHistory(wfPath, withJobs)) {
        // The audit's main job has its own alert (daily-audit-failed); its
        // other jobs, such as Chart Axes, are judged here like any job.
        if (wfPath === AUDIT_WORKFLOW_PATH && job === AUDIT_JOB_NAME) continue;
        scheduledPairs.push({ name: `${name} / ${job}`, workflowId, runs: list.slice(0, 2) });
      }
      continue;
    }
    scheduledPairs.push({ name, workflowId, runs: lastTwoOutcomes(await withCancelDetail(gh, runs)) });
  }

  // The newest finished audit on main, scheduled or started by hand, judged
  // by its Full Diagnostic Audit job. A job that ran out of time counts as a
  // failure; one cancelled early (by hand) is skipped, so it neither raises
  // nor clears the alert.
  let auditRun = null;
  const audits = await gh.get(`/actions/workflows/daily-audit-system.yml/runs?branch=${defaultBranch}&status=completed&per_page=5`);
  for (const audit of audits.workflow_runs || []) {
    const jobs = await gh.get(`/actions/runs/${audit.id}/jobs`);
    const job = (jobs.jobs || []).find((j) => j.name === AUDIT_JOB_NAME);
    const outcome = job ? auditJobOutcome(job) : null;
    if (!outcome) continue;
    if (outcome === 'failure') auditRun = { created_at: audit.created_at, url: job.html_url || audit.html_url, failedJob: job.name };
    break;
  }

  return { site, live, mainHead, lastDeploy, scheduledPairs, auditRun, now };
}

async function runAlerts(gh, opts) {
  const existing = await openAlertIssues(gh);
  const inputs = await gatherAlertInputs(gh, opts, existing);
  const alerts = evaluateAlerts(inputs);
  const activeKeys = new Set(alerts.map((a) => alertTitle(a.key)));
  // A scheduled alert clears only on a real pass; with too little history
  // to show one, it stays open.
  for (const key of scheduledHoldKeys(inputs.scheduledPairs)) activeKeys.add(alertTitle(key));
  const toSend = [];

  for (const alert of alerts) {
    if (existing.some((i) => i.title === alertTitle(alert.key))) continue;
    toSend.push(alert);
  }

  // Close alerts that cleared (never the send-failure one: it clears on a send).
  for (const issue of existing) {
    if (issue.title === alertTitle('digest-email-failed')) continue;
    if (activeKeys.has(issue.title)) continue;
    await gh.post(`/issues/${issue.number}/comments`, { body: `Cleared at ${mountainTime(opts.now, { withDay: true })} MT. [Run](${runUrl()})` });
    await gh.patch(`/issues/${issue.number}`, { state: 'closed', state_reason: 'completed' });
    console.log(`[ops-digest] cleared ${issue.title}`);
  }

  return { toSend, existing };
}

export async function main(env = process.env) {
  const token = env.GITHUB_TOKEN;
  const repo = env.GITHUB_REPOSITORY;
  if (!token || !repo) throw new Error('GITHUB_TOKEN and GITHUB_REPOSITORY are required');
  const gh = makeGh(token, repo, { readOnly: env.OPS_DIGEST_DRY_RUN === '1' });
  const now = env.OPS_NOW ? new Date(env.OPS_NOW) : new Date();
  const opts = {
    siteUrl: (env.SITE_URL || 'https://cohoanalytics.com').replace(/\/$/, ''),
    defaultBranch: env.DEFAULT_BRANCH || 'main',
    now,
    retryDelayMs: Number(env.SITE_RETRY_MS || 180000),
  };
  // summary = alerts + the summary email; alerts = alerts only.
  const mode = env.OPS_MODE === 'summary' ? 'summary' : 'alerts';
  console.log(`[ops-digest] mode=${mode} now=${now.toISOString()}`);

  const { toSend, existing } = await runAlerts(gh, opts);
  let failed = null;
  let sentAny = false;
  // Each ACTION email is sent first and its issue opened only after it went
  // out: an alert whose email failed has no issue, so the next run retries it.
  for (const alert of toSend) {
    const email = buildAlertEmail(alert);
    const r = await sendMail(email);
    if (!r.sent) { failed = { error: r.error, subject: email.subject }; break; }
    sentAny = true;
    await ensureLabel(gh);
    const marker = alert.workflowId ? `\n\n<!-- ops-alert-workflow:${alert.workflowId} -->` : '';
    await gh.post('/issues', {
      title: alertTitle(alert.key),
      labels: [ALERT_LABEL],
      body: `${email.text}\n\n[Workflow run](${runUrl()})${marker}`,
    });
    console.log(`[ops-digest] opened ${alertTitle(alert.key)}`);
  }
  if (!toSend.length) console.log('[ops-digest] no new alerts');

  let stateRef = null;
  let wantSummary = mode === 'summary';
  if (!wantSummary && !failed) {
    const peek = await readState(gh);
    if (summaryDue(peek.state.lastSummaryAt, now)) {
      console.log('[ops-digest] a summary is due and none went out yet: sending it from this alerts run');
      wantSummary = true;
    }
  }
  if (wantSummary && !failed) {
    stateRef = await readState(gh);
    const { start, skip } = summaryWindow(stateRef.state.lastSummaryAt, now);
    if (skip && env.OPS_FORCE !== '1') {
      console.log(`[ops-digest] a summary went out at ${stateRef.state.lastSummaryAt}; skipping this one`);
      stateRef = null;
    } else {
      const email = await runSummary(gh, { ...opts, windowStart: start });
      const r = await sendMail(email);
      if (!r.sent) { failed = { error: r.error, subject: email.subject }; stateRef = null; }
      else { sentAny = true; if (r.dryRun) stateRef = null; } // a dry run must not move the window
    }
  }

  if (failed) {
    console.log(`::error title=Ops digest email failed::${failed.error}`);
    await raiseSendFailure(gh, existing, failed.error, failed.subject);
    process.exitCode = 1;
    return;
  }
  if (sentAny && env.OPS_DIGEST_DRY_RUN !== '1') await clearSendFailure(gh, existing);
  if (stateRef) await writeState(gh, stateRef.issue, { ...stateRef.state, lastSummaryAt: now.toISOString() });
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((err) => {
    console.log(`::error title=Ops digest crashed::${err.message}`);
    console.error(err);
    process.exit(1);
  });
}
