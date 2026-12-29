#!/usr/bin/env node
// Site health inbox (self-updating plan, stops 1 and 5; paul 28 Dec 2026,
// "do the self-updating plan with the fixes").
//
// One GitHub issue lists everything that needs a person, so nobody has to read 80+
// detector issues or the Actions tab:
//   - every scheduled workflow whose latest scheduled run on main did not succeed,
//     INCLUDING cancelled and timed-out runs (the outcome monitor deliberately does
//     not alert on those, and a cancelled run is how market rents went quiet on
//     20 Dec 2026), plus how many failed at least once in the last 7 days;
//   - the open per-workflow trackers and the stale-schedule tracker;
//   - the detector backlog by label, with the oldest issue's age;
//   - whether the live site is behind main;
//   - open pull requests idle for more than 3 days.
//
// Daily: the issue body is rewritten in place (an edit sends no email). Weekly, or on
// the day the live site falls behind: one comment with the exceptions only, which
// emails the issue's assignee. "All clear" is one line.
//
// It reads and writes issues only. It never dispatches, re-runs or cancels anything.
// Any API failure exits 1, so a broken inbox is itself a red run.
//
// Env: GITHUB_TOKEN, GITHUB_REPOSITORY, HEALTH_MODE (daily|weekly; default from the
// weekday, Monday = weekly), HEALTH_MUTATE (false = print only), HEALTH_ASSIGNEE,
// HEALTH_SITE_URL (default: version.json at the root of the public site).

import fs from 'node:fs';
import { ghRequest, lastSuccessfulRun, listOpenIssues, listWorkflows, scheduledCrons } from './workflow-outcome-monitor.mjs';

export const MARKER = '[site-health]';
export const TITLE = `🩺 ${MARKER} Site health inbox`;
const STATE_RE = /<!-- site-health-state: (\{.*?\}) -->/;

export const BACKLOG_LABELS = [
  'codex-review', 'funding-watch-round', 'funding-watch', 'policy-review', 'url-health',
  'count-reality-check', 'upstream-vintage', 'equity-pricing', 'console-audit',
  'local-resources', 'local-incentives', 'outlet-review',
];
const NOT_OK = new Set(['failure', 'cancelled', 'timed_out', 'startup_failure', 'action_required']);
const DAY = 86400000;

/** Group a workflow's recent scheduled runs (newest first) into a status line, or null if fine. */
export function judgeRuns(runs, now = Date.now()) {
  const done = (runs || []).filter((r) => r && r.status === 'completed');
  if (!done.length) return null; // never ran on schedule: the stale tracker covers silence
  const latest = done[0];
  const weekFails = done.filter((r) => NOT_OK.has(r.conclusion) && now - Date.parse(r.created_at) <= 7 * DAY).length;
  const lastOk = done.find((r) => r.conclusion === 'success');
  return {
    red: NOT_OK.has(latest.conclusion),
    conclusion: latest.conclusion,
    at: latest.created_at,
    url: latest.html_url,
    weekFails,
    lastOkAt: lastOk ? lastOk.created_at : null,
  };
}

// A data bot's commit that skips CI does not start a deploy by design, so it never
// counts as "waiting to go live" on its own. Built from parts so this file does not
// itself carry the directive.
const SKIP_MARKS = [['skip', 'ci'], ['ci', 'skip'], ['no', 'ci'], ['skip', 'actions'], ['actions', 'skip']]
  .map(([a, b]) => `[${a} ${b}]`);
export const DEPLOY_GRACE_HOURS = 6;

/**
 * How long the oldest change that should have deployed has waited, from a
 * GET /compare/{live}...{main} payload (commits oldest first), timed from when each
 * change reached main. 0 when the live
 * site has every deployable change. Codex (#3536): compare SHAs, and measure the
 * waiting change's age against now, not the gap between two commit dates.
 */
export function deployLag(compare, now = Date.now(), graceHours = DEPLOY_GRACE_HOURS, headSha) {
  if (!compare || typeof compare.ahead_by !== 'number') return null;
  if (compare.ahead_by === 0) return { lagHours: 0, pending: 0, behind: false };
  const commits = Array.isArray(compare.commits) ? compare.commits : [];
  // Only main's own line (first parents back from its head) says when a change
  // reached main: a merged branch's commits can be days older than the merge
  // (Codex, #3536). Squash merges are already on that line.
  const bySha = new Map(commits.map((c) => [c.sha, c]));
  const line = [];
  let at = bySha.get(headSha || (commits[commits.length - 1] || {}).sha);
  while (at && !line.includes(at)) {
    line.push(at);
    at = bySha.get(((at.parents || [])[0] || {}).sha);
  }
  // The compare lists at most 250 commits; if main's head is not among them the
  // site is far behind, so say so rather than read it as all clear.
  if (!line.length && commits.length) {
    const t0 = Date.parse(commits[0].commit.committer.date);
    return { lagHours: Number.isFinite(t0) ? Math.max(0, (now - t0) / 3600000) : 0, pending: compare.ahead_by, behind: true };
  }
  const deployable = line.filter((c) => {
    const msg = String((c.commit && c.commit.message) || '').toLowerCase();
    return !SKIP_MARKS.some((m) => msg.includes(m));
  });
  if (!deployable.length) return { lagHours: 0, pending: 0, behind: false };
  const oldest = deployable[deployable.length - 1];
  const t = Date.parse(oldest.commit.committer.date);
  if (!Number.isFinite(t)) return null;
  const lagHours = Math.max(0, (now - t) / 3600000);
  return { lagHours, pending: deployable.length, behind: lagHours > graceHours };
}

const day = (iso) => (iso ? iso.slice(0, 10) : 'never');
const ago = (iso, now) => (iso ? `${Math.round((now - Date.parse(iso)) / DAY)} days` : 'never');

/** The exceptions, as plain lines a person can act on. Empty means all clear. */
export function exceptions(s) {
  const out = [];
  if (s.deploy && s.deploy.behind) {
    out.push(`The live site is missing ${s.deploy.pending} change(s) from main; the oldest has waited ${Math.round(s.deploy.lagHours)} hours (live ${s.deploy.live}, main ${s.deploy.main}). Check the latest Deploy run.`);
  }
  if (s.deploy && s.deploy.error) out.push(`The live site's version.json could not be read: ${s.deploy.error}.`);
  for (const j of s.red) {
    out.push(`${j.name}: last run ${j.conclusion} on ${day(j.at)}; last success ${day(j.lastOkAt)}. [run](${j.url})`);
  }
  for (const t of s.trackers) out.push(`Open tracker: [#${t.number}](${t.url}) ${t.title}`);
  if (s.backlog.codexReview) out.push(`${s.backlog.codexReview} open Codex finding(s) (label codex-review).`);
  if (s.backlog.fundingRound) out.push(`${s.backlog.fundingRound} funding round alert(s) open (label funding-watch-round).`);
  for (const p of s.idlePrs) out.push(`PR [#${p.number}](${p.url}) idle ${p.idleDays} days: ${p.title}`);
  return out;
}

export function renderBody(s, now = Date.now(), recordBehind = Boolean(s.deploy && s.deploy.behind)) {
  const ex = exceptions(s);
  const lines = [];
  lines.push(`Updated ${new Date(now).toISOString().slice(0, 16).replace('T', ' ')} UTC. This issue is rewritten every day; a comment is added each Monday, and on the day the live site falls behind. It reads GitHub only: Claude scheduled tasks and the member site are reported by the Monday Claude summary.`);
  lines.push('');
  lines.push(ex.length ? `## Needs a person (${ex.length})` : '## All clear');
  lines.push(...(ex.length ? ex.map((e) => `- ${e}`) : ['Nothing needs a person today.']));
  lines.push('');
  lines.push('## Scheduled jobs');
  lines.push(`${s.checked} scheduled workflows checked; ${s.red.length} red now; ${s.weekFailJobs} failed or were cancelled at least once in the last 7 days.`);
  if (s.recovered.length) {
    lines.push('');
    lines.push('Failed in the last 7 days but green now:');
    for (const j of s.recovered) lines.push(`- ${j.name} (${j.weekFails} failed run(s))`);
  }
  lines.push('');
  lines.push('## Detector backlog');
  lines.push(`${s.backlog.total} open issues in all. Oldest open issue per label:`);
  lines.push('');
  lines.push('| Label | Open | Oldest |');
  lines.push('|---|---:|---|');
  for (const b of s.backlog.byLabel) lines.push(`| ${b.label} | ${b.count} | ${b.count ? ago(b.oldest, now) : ''} |`);
  lines.push('');
  if (s.deploy && !s.deploy.error) lines.push(`Live site: ${s.deploy.live} built ${day(s.deploy.builtAt)}; main head ${s.deploy.main}.`);
  lines.push('');
  lines.push('How to fix each kind of item: docs/OWNER-MANUAL.md.');
  lines.push(`<!-- site-health-state: ${JSON.stringify({ behind: Boolean(recordBehind), red: s.red.map((j) => j.id).sort() })} -->`);
  return lines.join('\n');
}

export function previousState(body) {
  const m = STATE_RE.exec(body || '');
  try { return m ? JSON.parse(m[1]) : null; } catch { return null; }
}

/** Whether today gets a comment (which emails the assignee). */
export function shouldComment({ mode, prev, state }) {
  if (mode === 'weekly') return true;
  return Boolean(state.deploy && state.deploy.behind && !(prev && prev.behind));
}

export function renderComment(s, mode) {
  const ex = exceptions(s);
  const head = mode === 'weekly' ? 'Weekly exceptions summary' : 'The live site has fallen behind main';
  if (!ex.length) return `**${head}: all clear.** ${s.checked} scheduled jobs green; live site current.`;
  return [`**${head}: ${ex.length} item(s) need a person.**`, '', ...ex.map((e) => `- ${e}`)].join('\n');
}

/**
 * Every scheduled and manual run on the branch in the last 8 days, newest first,
 * paged. An hourly job makes ~170 runs a week, so one 30-run page is not a week
 * (Codex, #3536). When the window is empty, the latest completed run of each event.
 */
export async function recentRuns({ req, repo, file, branch, now = Date.now(), days = 8, maxPages = 5 }) {
  const since = new Date(now - days * DAY).toISOString().slice(0, 10);
  const base = `/repos/${repo}/actions/workflows/${encodeURIComponent(file)}/runs`;
  const all = [];
  for (const event of ['schedule', 'workflow_dispatch']) {
    let got = [];
    for (let page = 1; page <= maxPages; page += 1) {
      const q = new URLSearchParams({ branch, event, created: `>=${since}`, per_page: '100', page: String(page) });
      const p = await req(`${base}?${q}`);
      const batch = (p && p.workflow_runs) || [];
      got = got.concat(batch);
      if (batch.length < 100) break;
    }
    if (!got.length) {
      const q = new URLSearchParams({ branch, event, status: 'completed', per_page: '1' });
      const p = await req(`${base}?${q}`);
      got = (p && p.workflow_runs) || [];
    }
    all.push(...got);
  }
  return all.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

async function collect({ repo, token, branch, now, fetchImpl, siteUrl }) {
  const req = (p) => ghRequest(p, { token, fetchImpl });
  const workflows = (await listWorkflows(repo, { token, fetchImpl })).filter((w) => w.state === 'active' && /^\.github\/workflows\//.test(w.path));
  const red = [];
  const recovered = [];
  let checked = 0;
  let weekFailJobs = 0;
  for (const w of workflows) {
    const file = w.path.split('/').pop();
    // Only workflows that still declare a schedule. One that moved to manual-only
    // (fetch-chas-data) would otherwise stay red for ever on its last scheduled run.
    let yaml = '';
    try { yaml = fs.readFileSync(w.path, 'utf8'); } catch { continue; }
    if (!scheduledCrons(yaml).length) continue;
    // Scheduled and manual runs on main both count: a manual rerun that succeeds
    // has fixed what the failed schedule left, as the outcome monitor also judges.
    const runs = await recentRuns({ req, repo, file, branch, now });
    if (!runs.length) continue;
    checked += 1;
    const j = judgeRuns(runs, now);
    if (!j) continue;
    if (!j.lastOkAt) {
      // No success inside the window: say when it last worked, however long ago.
      const ok = await lastSuccessfulRun(repo, file, branch, { token, fetchImpl }).catch(() => null);
      if (ok) j.lastOkAt = ok.created_at;
    }
    const entry = { id: file.replace(/\.ya?ml$/, ''), name: w.name, ...j };
    if (j.weekFails) weekFailJobs += 1;
    if (j.red) red.push(entry);
    else if (j.weekFails) recovered.push(entry);
  }
  const issues = (await listOpenIssues(repo, { token, fetchImpl })).filter((i) => !i.pull_request);
  const trackers = issues
    .filter((i) => i.user && i.user.login === 'github-actions[bot]' && /\[workflow-(fail:[^\]]+|stale)\]/.test(i.title || ''))
    .map((i) => ({ number: i.number, title: i.title, url: i.html_url }));
  const byLabel = BACKLOG_LABELS.map((label) => {
    const hit = issues.filter((i) => (i.labels || []).some((l) => (l.name || l) === label));
    const oldest = hit.map((i) => i.created_at).sort()[0] || null;
    return { label, count: hit.length, oldest };
  });
  const count = (l) => (byLabel.find((b) => b.label === l) || {}).count || 0;
  const backlog = { total: issues.length, byLabel, codexReview: count('codex-review'), fundingRound: count('funding-watch-round') };

  const prs = await req(`/repos/${repo}/pulls?state=open&per_page=100`);
  const idlePrs = (prs || [])
    .filter((p) => !p.draft && now - Date.parse(p.updated_at) > 3 * DAY)
    .map((p) => ({ number: p.number, title: p.title, url: p.html_url, idleDays: Math.floor((now - Date.parse(p.updated_at)) / DAY) }));

  let deploy;
  try {
    const res = await (fetchImpl || fetch)(siteUrl, { headers: { 'cache-control': 'no-cache' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const v = await res.json();
    const head = await req(`/repos/${repo}/commits/${branch}`);
    const cmp = await req(`/repos/${repo}/compare/${encodeURIComponent(v.commit)}...${encodeURIComponent(head.sha)}`);
    const lag = deployLag(cmp, now, DEPLOY_GRACE_HOURS, head.sha);
    if (!lag) throw new Error('the compare of live and main could not be read');
    deploy = { live: String(v.commit).slice(0, 7), main: String(head.sha).slice(0, 7), builtAt: v.built_at, ...lag };
  } catch (e) {
    deploy = { error: e.message };
  }
  return { checked, red, recovered, weekFailJobs, trackers, backlog, idlePrs, deploy };
}

async function main() {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  if (!token || !repo) { console.error('::error::site-health needs GITHUB_TOKEN and GITHUB_REPOSITORY'); process.exit(1); }
  const now = Date.now();
  const mode = process.env.HEALTH_MODE || (new Date(now).getUTCDay() === 1 ? 'weekly' : 'daily');
  const mutate = process.env.HEALTH_MUTATE !== 'false';
  const branch = process.env.HEALTH_BRANCH || 'main';
  const SITE_HOST = 'cohoanalytics.com';
  const siteUrl = process.env.HEALTH_SITE_URL || `https://${SITE_HOST}/version.json`; // built at deploy, so not a repo file
  const state = await collect({ repo, token, branch, now, siteUrl });
  const body = renderBody(state, now);
  console.log(body);
  if (!mutate) { console.log('\n(HEALTH_MUTATE=false: no issue touched)'); return; }

  const issues = await listOpenIssues(repo, { token });
  const mine = issues.find((i) => !i.pull_request && i.user && i.user.login === 'github-actions[bot]' && (i.title || '').includes(MARKER));
  const prev = mine ? previousState(mine.body) : null;
  const notify = shouldComment({ mode, prev, state });
  // Record "behind" only once the warning is out: if the comment fails, the next
  // run must still see the change and warn (Codex, #3536). So a new issue opens
  // without it, the comment goes next, and the full state is written last.
  const pendingBody = renderBody(state, now, Boolean(prev && prev.behind));
  let number;
  if (mine) {
    number = mine.number;
  } else {
    const created = await ghRequest(`/repos/${repo}/issues`, { token, method: 'POST', body: {
      title: TITLE, body: pendingBody, labels: ['maintenance'],
      ...(process.env.HEALTH_ASSIGNEE ? { assignees: [process.env.HEALTH_ASSIGNEE] } : {}),
    } });
    number = created.number;
  }
  if (notify) {
    await ghRequest(`/repos/${repo}/issues/${number}/comments`, { token, method: 'POST', body: { body: renderComment(state, mode) } });
    console.log(`Commented on #${number} (${mode}).`);
  }
  await ghRequest(`/repos/${repo}/issues/${number}`, { token, method: 'PATCH', body: { body } });
  console.log(`Site health inbox: #${number}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(`::error::site-health: ${e.message}`); process.exit(1); });
}
