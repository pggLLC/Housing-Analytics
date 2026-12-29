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
// a Codex finding is open. It reads GitHub and writes only the status: it never
// asks Codex, comments, dispatches or merges.
//
// Env: GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_EVENT_NAME, GITHUB_EVENT_PATH,
//      GITHUB_REF_NAME, CODEX_PR (a PR number, for a manual run), CODEX_DRY=1 to print only.
import fs from 'node:fs';

export const CONTEXT = 'codex-clean';
export const CODEX_LOGIN = 'chatgpt-codex-connector[bot]';
const API = 'https://api.github.com';

// Paths a wording, layout or docs PR touches. Anything else (js/, data/, scripts/,
// workflows, tests, package files) needs Codex.
const NO_CODEX = [
  /\.html$/i, /^css\//, /\.md$/i, /^docs\//, /\.(png|jpe?g|gif|svg|webp|ico|avif)$/i, /\.(woff2?|ttf|otf)$/i,
];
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
 * { files, headSha, state (codexState), openThreads (unresolved Codex threads), issues (open codex-review issues naming it) }
 */
export function judge({ files, headSha, state, openThreads, issues }) {
  if (!needsCodex(files)) return { state: 'success', description: 'Wording, layout or docs only: Codex not required.' };
  if (issues.length) return { state: 'failure', description: `Open codex-review issue #${issues[0]} names this PR.` };
  if (openThreads > 0) return { state: 'failure', description: `${openThreads} Codex finding(s) not resolved.` };
  const cr = state && state.code_review;
  if (!cr || cr.commit_sha !== headSha) return { state: 'pending', description: 'Codex has not reviewed this head yet: comment "@codex review".' };
  if (cr.status !== 'completed') return { state: 'pending', description: 'Codex review still running.' };
  return { state: 'success', description: `Codex reviewed ${headSha.slice(0, 7)} with no open findings.` };
}

/** Which PRs this event is about. */
export function prsForEvent(name, ev, repo) {
  if (!ev) return [];
  if (name === 'pull_request' || name === 'pull_request_review' || name === 'pull_request_review_thread') {
    return ev.pull_request ? [ev.pull_request.number] : [];
  }
  if (name === 'issue_comment') return ev.issue && ev.issue.pull_request ? [ev.issue.number] : [];
  if (name === 'issues') {
    const i = ev.issue || {};
    return namedPrs(`${i.title || ''}\n${i.body || ''}`, repo);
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
  const all = async (p) => {
    const out = [];
    for (let page = 1; page <= 10; page += 1) {
      const sep = p.includes('?') ? '&' : '?';
      const batch = await rest(`${p}${sep}per_page=100&page=${page}`);
      out.push(...batch);
      if (batch.length < 100) break;
    }
    return out;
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

export async function evaluate(gh, repo, number) {
  const [owner, name] = repo.split('/');
  const pr = await gh.rest(`/repos/${repo}/pulls/${number}`);
  if (pr.state !== 'open') return null;
  const files = (await gh.all(`/repos/${repo}/pulls/${number}/files`)).map((f) => f.filename);
  const comments = await gh.all(`/repos/${repo}/issues/${number}/comments`);
  let openThreads = 0;
  let after = null;
  for (let i = 0; i < 10; i += 1) {
    const d = await gh.graphql(THREADS, { owner, name, n: number, after });
    const t = d.repository.pullRequest.reviewThreads;
    for (const node of t.nodes) {
      const who = node.comments.nodes[0] && node.comments.nodes[0].author && node.comments.nodes[0].author.login;
      if (!node.isResolved && who && who.replace(/\[bot\]$/, '') === CODEX_LOGIN.replace(/\[bot\]$/, '')) openThreads += 1;
    }
    if (!t.pageInfo.hasNextPage) break;
    after = t.pageInfo.endCursor;
  }
  const open = await gh.all(`/repos/${repo}/issues?state=open&labels=codex-review`);
  const issues = open.filter((i) => !i.pull_request && namedPrs(`${i.title}\n${i.body || ''}`, repo).includes(number)).map((i) => i.number);
  const verdict = judge({ files, headSha: pr.head.sha, state: codexState(comments), openThreads, issues });
  return { number, sha: pr.head.sha, ...verdict };
}

async function main() {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  if (!token || !repo) { console.error('::error::codex-clean needs GITHUB_TOKEN and GITHUB_REPOSITORY'); process.exit(1); }
  const gh = client(token);
  const name = process.env.GITHUB_EVENT_NAME || '';
  let ev = null;
  try { ev = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')); } catch { /* manual */ }
  let numbers = prsForEvent(name, ev, repo);
  if (process.env.CODEX_PR) numbers = [Number(process.env.CODEX_PR)];
  if (!numbers.length && name === 'workflow_dispatch' && process.env.GITHUB_REF_NAME && process.env.GITHUB_REF_NAME !== 'main') {
    // A bot PR's branch, dispatched by .github/actions/dispatch-ci-checks.
    const [owner] = repo.split('/');
    const prs = await gh.rest(`/repos/${repo}/pulls?state=open&head=${owner}:${encodeURIComponent(process.env.GITHUB_REF_NAME)}`);
    numbers = prs.map((p) => p.number);
  }
  if (!numbers.length) { console.log('codex-clean: no open PR for this event.'); return; }
  for (const n of numbers) {
    const r = await evaluate(gh, repo, n);
    if (!r) { console.log(`#${n}: not open, skipped.`); continue; }
    console.log(`#${n} ${r.sha.slice(0, 7)}: ${r.state} (${r.description})`);
    if (process.env.CODEX_DRY === '1') continue;
    await gh.rest(`/repos/${repo}/statuses/${r.sha}`, {
      method: 'POST',
      body: JSON.stringify({ state: r.state, context: CONTEXT, description: r.description.slice(0, 140), target_url: `https://github.com/${repo}/pull/${n}` }),
    });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(`::error::codex-clean: ${e.message}`); process.exit(1); });
}
