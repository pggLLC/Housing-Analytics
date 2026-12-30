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

import { pathToFileURL } from 'node:url';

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

// ── time helpers ───────────────────────────────────────────────────────────

export function mountainTime(date, { withDay = false } = {}) {
  const d = date instanceof Date ? date : new Date(date);
  const opts = { timeZone: TZ, hour: 'numeric', minute: '2-digit' };
  if (withDay) Object.assign(opts, { weekday: 'short', day: 'numeric', month: 'short' });
  return d.toLocaleString('en-US', opts).replace(' AM', ' am').replace(' PM', ' pm');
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
 */
export function classifyFailures({ failures, history, openPulls, defaultBranch = 'main' }) {
  const prByRef = new Map(openPulls.map((pr) => [pr.head.ref, pr]));
  const groups = new Map();
  let fixed = 0;
  let replaced = 0;
  const fixedByName = new Map();

  for (const run of failures) {
    const key = `${run.workflow_id}|${run.head_branch}`;
    const runs = history.get(key) || [];
    const latest = runs[0];
    const onMain = run.head_branch === defaultBranch;
    let pr = null;

    if (!onMain) {
      pr = prByRef.get(run.head_branch) || null;
      if (!pr) { replaced += 1; continue; } // PR merged or closed, or a branch with no PR
      // Judge the PR by its current head only.
      const headRuns = runs.filter((r) => r.head_sha === pr.head.sha);
      const headLatest = headRuns[0];
      if (run.head_sha !== pr.head.sha) {
        if (!headLatest || headLatest.conclusion !== 'failure') { replaced += 1; continue; }
      } else if (headLatest && headLatest.conclusion === 'success') {
        fixed += 1; fixedByName.set(run.name, (fixedByName.get(run.name) || 0) + 1); continue;
      }
    } else if (latest && latest.conclusion === 'success' && Date.parse(latest.created_at) >= Date.parse(run.created_at)) {
      fixed += 1; fixedByName.set(run.name, (fixedByName.get(run.name) || 0) + 1); continue;
    }

    const section = sectionFor(run, onMain);
    const gkey = `${section}|${run.workflow_id}|${run.head_branch}`;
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
    if (headAge > STUCK_DEPLOY_MINUTES && deployIdle && lastDeploy && lastDeploy.conclusion !== 'success') {
      alerts.push({
        key: 'deploys-stuck',
        title: 'merged changes are not reaching the live site',
        what: `Main is at ${mainHead.sha.slice(0, 7)} (${Math.round(headAge)} minutes ago) but the live site is still ${String(live.commit).slice(0, 7)} (built ${mountainTime(live.built_at, { withDay: true })}). The last deploy ended "${lastDeploy.conclusion}".`,
        why: 'Anything merged since that build, fixes included, is not live.',
        todo: 'If a thread is already on it, nothing. Otherwise reply "fix the deploy" in the project chat. Never re-run a failed deploy: start one fresh run after the cause is fixed.',
        owner: 'Cutover thread owns deploys.',
        link: lastDeploy.html_url,
      });
    }
  }

  for (const pair of scheduledPairs || []) {
    const [a, b] = pair.runs;
    if (a && b && a.conclusion === 'failure' && b.conclusion === 'failure') {
      alerts.push({
        key: `scheduled-${slug(pair.name)}`,
        title: `"${pair.name}" failed twice in a row`,
        what: `The scheduled job "${pair.name}" failed at ${mountainTime(b.created_at, { withDay: true })} and again at ${mountainTime(a.created_at, { withDay: true })}.`,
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
        const times = g.count > 1
          ? `failed ${g.count} times since ${mountainTime(g.first)} (last ${mountainTime(g.last)})`
          : `failed at ${mountainTime(g.last)}`;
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
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const linked = esc(text).replace(/https:\/\/[^\s<]+/g, (u) => `<a href="${u}">${u}</a>`);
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
    const res = await fetch(`${siteUrl}/version.json?ts=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch { return null; }
}

async function checkSite(siteUrl, retryDelayMs) {
  async function once() {
    const out = [];
    for (const path of ['/', '/version.json']) {
      try {
        const res = await fetch(`${siteUrl}${path}?ts=${Date.now()}`, { redirect: 'follow' });
        if (!res.ok) out.push(`${path} answered ${res.status}`);
      } catch (e) { out.push(`${path} ${e.cause?.code || e.message}`); }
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

  const { runs: failures } = await gh.runs(`status=failure&${created}`);
  const { total: cancelled } = await gh.runs(`status=cancelled&${created}`, 1);
  const { total: skipped } = await gh.runs(`status=skipped&${created}`, 1);

  const history = new Map();
  for (const run of failures) {
    const key = `${run.workflow_id}|${run.head_branch}`;
    if (history.has(key)) continue;
    const r = await gh.get(`/actions/workflows/${run.workflow_id}/runs?branch=${encodeURIComponent(run.head_branch)}&status=completed&per_page=20`);
    history.set(key, (r.workflow_runs || []).filter((x) => ['success', 'failure'].includes(x.conclusion)));
  }

  const openPulls = [];
  for (let page = 1; page <= 3; page += 1) {
    const p = await gh.get(`/pulls?state=open&per_page=100&page=${page}`);
    openPulls.push(...p);
    if (p.length < 100) break;
  }

  const classified = classifyFailures({ failures, history, openPulls, defaultBranch });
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

async function gatherAlertInputs(gh, { siteUrl, defaultBranch, now, retryDelayMs }) {
  const site = await checkSite(siteUrl, retryDelayMs);
  const live = await fetchLive(siteUrl);
  const head = await gh.get(`/commits/${defaultBranch}`);
  const mainHead = { sha: head.sha, date: head.commit.committer.date };
  const deploys = await gh.get(`/actions/workflows/deploy.yml/runs?branch=${defaultBranch}&per_page=1`);
  const lastDeploy = (deploys.workflow_runs || [])[0] || null;

  // Scheduled jobs that failed in the last 3 days: check their last two scheduled runs.
  const since = new Date(now - 3 * 86400000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const { runs: failedScheduled } = await gh.runs(`status=failure&event=schedule&branch=${defaultBranch}&created=%3E%3D${since}`, 2);
  const seen = new Set();
  const scheduledPairs = [];
  for (const run of failedScheduled) {
    if (seen.has(run.workflow_id) || run.path === AUDIT_WORKFLOW_PATH) continue;
    seen.add(run.workflow_id);
    const r = await gh.get(`/actions/workflows/${run.workflow_id}/runs?event=schedule&branch=${defaultBranch}&status=completed&per_page=5`);
    const pair = (r.workflow_runs || []).filter((x) => ['success', 'failure'].includes(x.conclusion)).slice(0, 2);
    scheduledPairs.push({ name: run.name, runs: pair });
  }

  let auditRun = null;
  const audits = await gh.get(`/actions/workflows/daily-audit-system.yml/runs?event=schedule&status=completed&per_page=1`);
  const latestAudit = (audits.workflow_runs || [])[0];
  if (latestAudit && latestAudit.conclusion === 'failure') {
    const jobs = await gh.get(`/actions/runs/${latestAudit.id}/jobs`);
    const failed = (jobs.jobs || []).find((j) => j.name === AUDIT_JOB_NAME && j.conclusion === 'failure');
    if (failed) auditRun = { created_at: latestAudit.created_at, url: failed.html_url || latestAudit.html_url, failedJob: failed.name };
  }

  return { site, live, mainHead, lastDeploy, scheduledPairs, auditRun, now };
}

async function runAlerts(gh, opts) {
  const alerts = evaluateAlerts(await gatherAlertInputs(gh, opts));
  const existing = await openAlertIssues(gh);
  const activeKeys = new Set(alerts.map((a) => alertTitle(a.key)));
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

  const emails = [];
  const { toSend, existing } = await runAlerts(gh, opts);
  for (const alert of toSend) {
    await ensureLabel(gh);
    const email = buildAlertEmail(alert);
    emails.push(email);
    await gh.post('/issues', {
      title: alertTitle(alert.key),
      labels: [ALERT_LABEL],
      body: `${email.text}\n\n[Workflow run](${runUrl()})`,
    });
    console.log(`[ops-digest] opened ${alertTitle(alert.key)}`);
  }
  if (!toSend.length) console.log('[ops-digest] no new alerts');

  let stateRef = null;
  if (mode === 'summary') {
    stateRef = await readState(gh);
    const { start, skip } = summaryWindow(stateRef.state.lastSummaryAt, now);
    if (skip && env.OPS_FORCE !== '1') {
      console.log(`[ops-digest] a summary went out at ${stateRef.state.lastSummaryAt}; skipping this one`);
      stateRef = null;
    } else {
      emails.push(await runSummary(gh, { ...opts, windowStart: start }));
    }
  }

  let failed = null;
  for (const email of emails) {
    const r = await sendMail(email);
    if (!r.sent) { failed = { error: r.error, subject: email.subject }; break; }
    if (r.dryRun) stateRef = null; // a dry run must not move the window
  }
  if (failed) {
    console.log(`::error title=Ops digest email failed::${failed.error}`);
    await raiseSendFailure(gh, existing, failed.error, failed.subject);
    process.exitCode = 1;
    return;
  }
  if (emails.length && env.OPS_DIGEST_DRY_RUN !== '1') await clearSendFailure(gh, existing);
  if (stateRef) await writeState(gh, stateRef.issue, { ...stateRef.state, lastSummaryAt: now.toISOString() });
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((err) => {
    console.log(`::error title=Ops digest crashed::${err.message}`);
    console.error(err);
    process.exit(1);
  });
}
