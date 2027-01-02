#!/usr/bin/env node
// codex-clean: one commit status ("codex-clean") on a PR's head, so main's ruleset
// can require Codex's review the way it requires ci-checks (self-updating plan,
// stop 3, approved by paul 29 Dec 2026: "make the checks block").
//
// Green when either
//   - the PR changes only wording, layout or docs (*.html, css/, *.md, docs/,
//     images, fonts): those merge on green CI without Codex, as the merge rules
//     already say; or
//   - Codex finished a review of the PR's current head, no review thread Codex
//     started is still unresolved, and no open codex-review issue names the PR.
// Pending while Codex has not reviewed the head (or is still running); red while
// a Codex finding is open.
//
// Also red, before anything else, while a generated update PR (a bot PR from an
// automation/ branch; docs/runbooks/automated-update-prs.md) is built on an older main
// that has since changed one of the files the update changes: merging it would
// overwrite that newer work. An update that is only behind on other files stays
// green (paul, 1 Jan 2027: "block an update only if main changed the same files"),
// because the merge queue runs every required check again on the update merged
// onto the real main before anything lands. Every push to main re-judges those PRs;
// the next run of the workflow rebuilds a blocked one.
//
// A routine update (every generated update except the news refresh and the HUD
// QCT/DDA cache, which changes figures) needs no Codex
// review: it merges once its checks pass (paul, 1 Jan 2027: "merge routine updates
// automatically once their checks pass. Keep news waiting for review."). The news
// refresh still waits for Codex, and the update publisher leaves it out of auto-merge. It reads GitHub and writes only the status: it never
// asks Codex, comments, dispatches or merges.
//
// Env: GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_EVENT_NAME, GITHUB_EVENT_PATH,
//      CODEX_PR (a PR number) or CODEX_BRANCH (a bot PR's branch) for a manual run, CODEX_DRY=1 to print only.
import fs from 'node:fs';

export const CONTEXT = 'codex-clean';
export const CODEX_LOGIN = 'chatgpt-codex-connector[bot]';
const API = 'https://api.github.com';

// Paths a wording, layout or docs PR touches. Anything else (js/, data/, scripts/,
// workflows, tests, package files) needs Codex.
const NO_CODEX = [
  /\.html$/i, /^css\//, /\.md$/i, /^docs\//, /\.(png|jpe?g|gif|svg|webp|ico|avif)$/i, /\.(woff2?|ttf|otf)$/i,
];
/** A generated update PR: opened by the Actions token or the update app, from an automation/ branch. */
export const UPDATE_LOGINS = ['github-actions[bot]', 'coho-update-bot[bot]'];
export const isBotUpdate = (pr) => Boolean(pr && pr.user && UPDATE_LOGINS.includes(pr.user.login)
  && pr.head && /^automation\/(update-|generated-reconciliation$)/.test(pr.head.ref || ''));
/** The news refresh's update branches: these wait for review and never merge by themselves. */
export const NEWS_BRANCH = /^automation\/update-(weekly_housing_brief|backfill_housing_brief)-/;
export const isNewsUpdate = (pr) => isBotUpdate(pr) && NEWS_BRANCH.test(pr.head.ref || '');
/**
 * The HUD QCT/DDA cache: a new designation year changes place figures (the ranking,
 * the finder, deal basis boosts), and figure changes need paul's approval. It waits
 * for review like the news refresh and never merges by itself.
 */
export const HUD_DESIGNATION_BRANCH = /^automation\/update-cache-hud-gis-data-/;
export const isHeldUpdate = (pr) => isNewsUpdate(pr) || (isBotUpdate(pr) && HUD_DESIGNATION_BRANCH.test(pr.head.ref || ''));
/** A routine generated update: a bot update that is not held for review (news, HUD designations). */
export const isRoutineUpdate = (pr) => isBotUpdate(pr) && !isHeldUpdate(pr);
/**
 * The compare API lists at most 300 files. A list that long may be cut short, so
 * it cannot prove main left the update's files alone (null: treat as overlapping).
 */
export const COMPARE_FILE_CAP = 300;
export function sharedFiles(updateFiles, mainFiles) {
  if (!Array.isArray(mainFiles) || mainFiles.length >= COMPARE_FILE_CAP) return null;
  const mine = new Set(updateFiles);
  return [...new Set(mainFiles.flatMap((f) => (f && f.previous_filename ? [f.filename, f.previous_filename] : [f && f.filename])))]
    .filter((f) => f && mine.has(f)).sort();
}
/**
 * Head SHAs the event itself names, by PR number, so a failed PR read can still mark
 * that head (Codex, #3580: a workflow_run can list several PRs, each with its head).
 */
export function knownShas(name, ev) {
  const shas = {};
  const add = (p) => { if (p && p.number && p.head && typeof p.head.sha === 'string' && p.head.sha) shas[p.number] = p.head.sha; };
  if (!ev) return shas;
  if (name === 'workflow_run' && ev.workflow_run) {
    const list = Array.isArray(ev.workflow_run.pull_requests) ? ev.workflow_run.pull_requests : [];
    list.forEach(add);
    if (list.length === 1 && !shas[list[0].number] && list[0].number && ev.workflow_run.head_sha) shas[list[0].number] = ev.workflow_run.head_sha;
  }
  if (ev.pull_request) add(ev.pull_request);
  return shas;
}
/**
 * The compare API's behind_by, only when it is a genuine nonnegative integer;
 * otherwise null, which the caller treats as "could not compare" (Codex, #3566
 * follow-up: a null response, or a missing, null, empty, boolean, negative or
 * fractional value, must never read as "fresh").
 */
export function behindByOf(compared) {
  if (!compared || typeof compared !== 'object') return null;
  const v = compared.behind_by;
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null;
}
export const needsCodex = (files) => files.some((f) => !NO_CODEX.some((re) => re.test(f)));

/** The Codex review state Codex keeps in its summary comment, or null. */
export function codexState(comments) {
  const mine = (comments || []).filter((c) => c.user && c.user.login === CODEX_LOGIN);
  for (const c of mine.slice().reverse()) {
    const m = String(c.body || '').match(/<!--\s*codex-review-state:v1\s+([\s\S]*?)\s*-->/);
    if (!m) continue;
    const raw = m[1].replace(/&#123;/g, '{').replace(/&#125;/g, '}').replace(/&quot;/g, '"');
    try { return JSON.parse(raw); } catch { /* try an older one */ }
  }
  return null;
}

/** PR numbers an issue's title or body names ("#3536" or a pulls URL). */
export function namedPrs(text, repo) {
  const out = new Set();
  const s = String(text || '');
  for (const m of s.matchAll(/(?:^|[^\w/&])#(\d{2,6})\b/g)) out.add(Number(m[1]));
  const esc = repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const m of s.matchAll(new RegExp(`github\\.com/${esc}/pull/(\\d+)`, 'gi'))) out.add(Number(m[1]));
  return [...out];
}

/**
 * Decide the status from what GitHub says about one PR.
 * { files, headSha, state (codexState), openThreads (unresolved Codex threads), issues (open codex-review issues naming it),
 *   behindBy (for a generated update PR: commits on main the candidate lacks),
 *   shared (files main changed since the candidate's base that the update also changes;
 *     undefined or null when unknown, which counts as shared), routine (a routine generated update) }
 */
export function judge({ files, headSha, state, openThreads, issues, behindBy = 0, shared, routine = false }) {
  if (behindBy > 0 && !(Array.isArray(shared) && shared.length === 0)) {
    const which = Array.isArray(shared) && shared.length ? ` (${shared[0]}${shared.length > 1 ? ` and ${shared.length - 1} more` : ''})` : '';
    const d = `Main changed this update's files${which} since it was built, ${behindBy} commit(s) ago: rerun its workflow to rebuild it.`;
    return { state: 'failure', description: d.length <= 140 ? d : `Main changed ${shared ? shared.length : 'some of'} this update's files since it was built: rerun its workflow to rebuild it.` };
  }
  if (!needsCodex(files)) return { state: 'success', description: 'Wording, layout or docs only: Codex not required.' };
  if (issues.length) return { state: 'failure', description: `Open codex-review issue #${issues[0]} names this PR.` };
  if (openThreads > 0) return { state: 'failure', description: `${openThreads} Codex finding(s) not resolved.` };
  if (routine) return { state: 'success', description: 'Routine data update, current with main for its files: Codex not required.' };
  const cr = state && state.code_review;
  if (!cr || cr.commit_sha !== headSha) return { state: 'pending', description: 'Codex has not reviewed this head yet: comment "@codex review".' };
  if (cr.status !== 'completed') return { state: 'pending', description: 'Codex review still running.' };
  return { state: 'success', description: `Codex reviewed ${headSha.slice(0, 7)} with no open findings.` };
}

/** Which PRs this event is about. */
export function prsForEvent(name, ev, repo) {
  if (!ev) return [];
  if (name === 'workflow_run') {
    // Marked by codex-clean-trigger.yml; the PR is on the run (same-repository PRs).
    return ((ev.workflow_run && ev.workflow_run.pull_requests) || []).map((p) => p.number);
  }
  if (name === 'issue_comment') return ev.issue && ev.issue.pull_request ? [ev.issue.number] : [];
  if (name === 'issues') {
    const i = ev.issue || {};
    // An edit can drop a PR reference: rejudge the PRs the old title and body named too,
    // or the dropped PR keeps a stale red status (Codex, #3539).
    const c = ev.changes || {};
    const was = `${(c.title && c.title.from) || ''}\n${(c.body && c.body.from) || ''}`;
    return [...new Set([...namedPrs(`${i.title || ''}\n${i.body || ''}`, repo), ...namedPrs(was, repo)])];
  }
  return [];
}

function client(token, fetchImpl = globalThis.fetch) {
  const headers = { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' };
  const rest = async (p, opts = {}) => {
    const res = await fetchImpl(`${API}${p}`, { ...opts, headers: { ...headers, ...(opts.headers || {}) } });
    if (!res.ok) throw new Error(`${opts.method || 'GET'} ${p}: HTTP ${res.status}`);
    return res.status === 204 ? null : res.json();
  };
  // Every page, or an error: a partial list must never be judged (Codex, #3539).
  const all = async (p, maxPages = 30) => {
    const out = [];
    for (let page = 1; page <= maxPages; page += 1) {
      const sep = p.includes('?') ? '&' : '?';
      const batch = await rest(`${p}${sep}per_page=100&page=${page}`);
      out.push(...batch);
      if (batch.length < 100) return out;
    }
    throw new Error(`${p}: more than ${maxPages * 100} items; not judged`);
  };
  const graphql = async (query, variables) => {
    const res = await fetchImpl(`${API}/graphql`, { method: 'POST', headers, body: JSON.stringify({ query, variables }) });
    const j = await res.json();
    if (!res.ok || j.errors) throw new Error(`graphql: ${res.status} ${JSON.stringify(j.errors || '').slice(0, 200)}`);
    return j.data;
  };
  return { rest, all, graphql };
}

const THREADS = `query($owner:String!,$name:String!,$n:Int!,$after:String){repository(owner:$owner,name:$name){pullRequest(number:$n){
  reviewThreads(first:100,after:$after){pageInfo{hasNextPage endCursor} nodes{isResolved comments(first:1){nodes{author{login}}}}}}}}`;

export async function evaluate(gh, repo, number, opts = {}) {
  const [owner, name] = repo.split('/');
  const pr = await gh.rest(`/repos/${repo}/pulls/${number}`);
  if (pr.state !== 'open') return null;
  try {
    return await evaluateOpen(gh, repo, number, owner, name, pr, opts.base);
  } catch (e) {
    // judgeOne writes a non-success status on this head, so an earlier green
    // status cannot stand when this judgment could not be made.
    if (e && typeof e === 'object' && !e.sha) e.sha = pr.head && pr.head.sha;
    throw e;
  }
}

async function evaluateOpen(gh, repo, number, owner, name, pr, base) {
  // A rename counts on both sides: moving code into docs/ still needs Codex (Codex, #3539).
  const listed = await gh.all(`/repos/${repo}/pulls/${number}/files`);
  if (listed.length >= 3000) throw new Error(`#${number}: GitHub lists at most 3000 changed files; not judged`);
  const files = listed.flatMap((f) => (f.previous_filename ? [f.filename, f.previous_filename] : [f.filename]));
  const comments = await gh.all(`/repos/${repo}/issues/${number}/comments`);
  let openThreads = 0;
  let after = null;
  let complete = false;
  for (let i = 0; i < 30; i += 1) {
    const d = await gh.graphql(THREADS, { owner, name, n: number, after });
    const t = d.repository.pullRequest.reviewThreads;
    for (const node of t.nodes) {
      const who = node.comments.nodes[0] && node.comments.nodes[0].author && node.comments.nodes[0].author.login;
      if (!node.isResolved && who && who.replace(/\[bot\]$/, '') === CODEX_LOGIN.replace(/\[bot\]$/, '')) openThreads += 1;
    }
    if (!t.pageInfo.hasNextPage) { complete = true; break; }
    after = t.pageInfo.endCursor;
  }
  if (!complete) throw new Error(`#${number}: review threads not fully read; not judged`);
  const open = await gh.all(`/repos/${repo}/issues?state=open&labels=codex-review`);
  const issues = open.filter((i) => !i.pull_request && namedPrs(`${i.title}\n${i.body || ''}`, repo).includes(number)).map((i) => i.number);
  // Base, then head: behind_by counts the commits on main the candidate lacks.
  // A comparison that fails must not leave an earlier green status standing on a
  // candidate whose base may have moved (Codex, #3566): judge it red instead.
  let behindBy = 0;
  let shared = [];
  if (isBotUpdate(pr)) {
    const failed = { number, sha: pr.head.sha, state: 'failure', description: 'Could not compare this update with main; rerun codex-clean.' };
    const mainRef = base || pr.base.ref;
    let compared;
    try {
      compared = await gh.rest(`/repos/${repo}/compare/${encodeURIComponent(mainRef)}...${pr.head.sha}`);
    } catch (e) {
      return failed;
    }
    behindBy = behindByOf(compared);
    if (behindBy === null) return failed;
    if (behindBy > 0) {
      // What main changed since the candidate's base: the candidate's merge base with main, up to main.
      const from = compared.merge_base_commit && compared.merge_base_commit.sha;
      if (typeof from !== 'string' || !from) return failed;
      let moved;
      try {
        moved = await gh.rest(`/repos/${repo}/compare/${from}...${encodeURIComponent(mainRef)}`);
      } catch (e) {
        return failed;
      }
      if (!moved || !Array.isArray(moved.files)) return failed;
      shared = sharedFiles(files, moved.files);
    }
  }
  const verdict = judge({ files, headSha: pr.head.sha, state: codexState(comments), openThreads, issues, behindBy, shared, routine: isRoutineUpdate(pr) });
  return { number, sha: pr.head.sha, ...verdict };
}

function writeStatus(gh, repo, n, sha, state, description) {
  return gh.rest(`/repos/${repo}/statuses/${sha}`, {
    method: 'POST',
    body: JSON.stringify({ state, context: CONTEXT, description: description.slice(0, 140), target_url: `https://github.com/${repo}/pull/${n}` }),
  });
}

/**
 * Judges one PR and writes its status. knownSha is the head the caller already
 * read (the sweep's PR list, a bot branch's PR, a workflow_run's commit).
 * Any failure to judge writes "error" on the head when one is known, before
 * rethrowing, so a read that fails never leaves an earlier green status
 * standing (Codex, #3566 follow-up). Only a failure to read the PR itself with
 * no head from the caller writes nothing; the run still fails.
 */
export async function judgeOne(gh, repo, n, sweep, knownSha) {
  let r;
  try {
    r = await evaluate(gh, repo, n);
  } catch (e) {
    const sha = (e && e.sha) || knownSha;
    if (sha && process.env.CODEX_DRY !== '1') {
      try {
        await writeStatus(gh, repo, n, sha, 'error', 'Could not judge this head (a GitHub read failed); rerun codex-clean.');
      } catch (w) {
        e.message = `${e.message}; the error status could not be written either: ${w.message}`;
      }
    }
    throw e;
  }
  if (!r) { console.log(`#${n}: not open, skipped.`); return; }
  console.log(`#${n} ${r.sha.slice(0, 7)}: ${r.state} (${r.description})`);
  if (process.env.CODEX_DRY === '1') return;
  if (sweep) {
    // Write only a change, so the timer does not pile up identical statuses.
    // A failed read of the current status writes the verdict anyway.
    let now = null;
    try {
      now = (await gh.rest(`/repos/${repo}/commits/${r.sha}/status`)).statuses.find((st) => st.context === CONTEXT);
    } catch (e) {
      console.warn(`::warning::codex-clean #${n}: could not read the current status (${e.message}); writing the verdict.`);
    }
    if (now && now.state === r.state && now.description === r.description.slice(0, 140)) return;
  }
  await writeStatus(gh, repo, n, r.sha, r.state, r.description);
}

/** Judges each PR; one PR's error (a file or page limit) must not stop the rest (Codex, #3543). */
export async function judgeAll(gh, repo, numbers, sweep = false, judge1 = judgeOne, shas = {}) {
  const failed = [];
  for (const n of numbers) {
    try {
      await judge1(gh, repo, n, sweep, shas[n]);
    } catch (e) {
      failed.push(n);
      console.error(`::error::codex-clean #${n}: ${e.message}`);
    }
  }
  return failed;
}

/** The PR a merge-queue ref is for: gh-readonly-queue/<base>/pr-<N>-<sha>. */
export function queuedPr(headRef) {
  const m = /^(?:refs\/heads\/)?gh-readonly-queue\/.+\/pr-(\d+)-[0-9a-f]{7,40}$/.exec(headRef || '');
  return m ? Number(m[1]) : null;
}

/**
 * Merge queue: judge the queued PR afresh (never copy its earlier status) and, for an
 * update PR, require it to be built on the exact commit the queue merges onto
 * (merge_group.base_sha). The verdict goes on the queue commit; anything but a
 * success, or a failed read, fails it (Codex, #3580).
 */
export async function judgeMergeGroup(gh, repo, mg) {
  const target = mg && typeof mg.head_sha === 'string' && mg.head_sha;
  if (!target) throw new Error('merge_group event without head_sha');
  const n = queuedPr(mg.head_ref);
  const write = (state, description) => (process.env.CODEX_DRY === '1' ? null : writeStatus(gh, repo, n || 0, target, state, description));
  if (!n || typeof mg.base_sha !== 'string' || !mg.base_sha) {
    await write('failure', 'Merge queue entry not recognised; not judged.');
    return { state: 'failure' };
  }
  let r;
  try {
    r = await evaluate(gh, repo, n, { base: mg.base_sha });
  } catch (e) {
    await write('error', `Could not judge #${n} in the queue (a GitHub read failed).`);
    throw e;
  }
  const state = r && r.state === 'success' ? 'success' : 'failure';
  const description = r ? `#${n}: ${r.description}` : `#${n} is not open.`;
  console.log(`merge group ${target.slice(0, 7)} (#${n}): ${state} (${description})`);
  await write(state, description);
  return { state, description };
}

async function main() {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  if (!token || !repo) { console.error('::error::codex-clean needs GITHUB_TOKEN and GITHUB_REPOSITORY'); process.exit(1); }
  const gh = client(token);
  const name = process.env.GITHUB_EVENT_NAME || '';
  let ev = null;
  try { ev = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')); } catch { /* manual */ }
  if (name === 'merge_group') { await judgeMergeGroup(gh, repo, ev && ev.merge_group); return; }
  let numbers = prsForEvent(name, ev, repo);
  const shas = knownShas(name, ev);
  if (process.env.CODEX_PR) numbers = [Number(process.env.CODEX_PR)];
  // A bot PR's branch (.github/actions/dispatch-ci-checks dispatches this on main with
  // the branch), or a workflow_run whose PR list GitHub left empty.
  const branch = process.env.CODEX_BRANCH || (name === 'workflow_run' && ev && ev.workflow_run && ev.workflow_run.head_branch);
  if (!numbers.length && branch && branch !== 'main') {
    const [owner] = repo.split('/');
    const prs = await gh.rest(`/repos/${repo}/pulls?state=open&head=${owner}:${encodeURIComponent(branch)}`);
    numbers = prs.map((p) => p.number);
    for (const p of prs) shas[p.number] = p.head && p.head.sha;
  }
  // On the timer, every open PR: a resolved review thread starts no event.
  // After a push to main, only the generated update PRs, whose base just moved.
  const sweep = (name === 'schedule' || name === 'push') && !numbers.length;
  if (sweep) {
    const open = await gh.all(`/repos/${repo}/pulls?state=open`, 5);
    const chosen = name === 'push' ? open.filter(isBotUpdate) : open;
    numbers = chosen.map((p) => p.number);
    for (const p of chosen) shas[p.number] = p.head && p.head.sha;
  }
  if (!numbers.length) { console.log('codex-clean: no open PR for this event.'); return; }
  const failed = await judgeAll(gh, repo, numbers, sweep, judgeOne, shas);
  if (failed.length) throw new Error(`could not judge ${failed.map((n) => `#${n}`).join(', ')}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(`::error::codex-clean: ${e.message}`); process.exit(1); });
}
