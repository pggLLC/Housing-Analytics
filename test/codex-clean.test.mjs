#!/usr/bin/env node
// codex-clean status (scripts/audit/codex-clean.mjs): self-updating plan, stop 3.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const yaml = createRequire(import.meta.url)('js-yaml');
import {
  needsCodex, codexState, namedPrs, judge, prsForEvent, evaluate, judgeAll, judgeOne, behindByOf, isBotUpdate, isNewsUpdate, isRoutineUpdate, isHeldUpdate, sharedFiles, knownShas, queuedPr, judgeMergeGroup, CODEX_LOGIN,
} from '../scripts/audit/codex-clean.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const check = (c, m) => { if (c) console.log(`  ✓ ${m}`); else { console.error(`  ✗ ${m}`); failures += 1; } };
const SHA = 'f69df64c3b3095d4c61145fef79b56483ba0d5a5';
const stateComment = (sha, status, extra = '') => ({ user: { login: CODEX_LOGIN },
  body: `<!-- codex-pull-request-review-summary -->\n<!-- codex-review-state:v1 &#123;"code_review":&#123;"commit_sha":"${sha}","has_any_findings":false,"status":"${status}"&#125;&#125; -->${extra}` });

// Which PRs need Codex.
check(!needsCodex(['about.html', 'css/site.css', 'docs/OWNER-MANUAL.md', 'img/logo.svg']), 'wording, layout and docs only needs no Codex');
check(needsCodex(['about.html', 'js/deal-calculator-math.js']), 'a calculator change needs Codex');
check(needsCodex(['data/fred-data.json']), 'a data change needs Codex');
check(needsCodex(['.github/workflows/site-health.yml']), 'a workflow change needs Codex');

// Codex's state comment, as GitHub stores it (braces escaped).
check(codexState([stateComment(SHA, 'completed')]).code_review.commit_sha === SHA, 'reads the escaped review state');
check(codexState([{ user: { login: 'paulglasow' }, body: stateComment(SHA, 'completed').body }]) === null, 'ignores a copy posted by anyone but Codex');
check(codexState([stateComment('a'.repeat(40), 'completed'), stateComment(SHA, 'running')]).code_review.status === 'running', 'the latest state comment wins');

// The verdict.
const base = { files: ['js/x.js'], headSha: SHA, state: codexState([stateComment(SHA, 'completed')]), openThreads: 0, issues: [] };
check(judge(base).state === 'success', 'reviewed head, nothing open: green');
check(judge({ ...base, openThreads: 2 }).state === 'failure', 'an unresolved Codex thread: red');
check(judge({ ...base, issues: [3600] }).state === 'failure', 'an open codex-review issue naming the PR: red');
check(judge({ ...base, state: codexState([stateComment('b'.repeat(40), 'completed')]) }).state === 'pending', 'Codex reviewed an older head: pending');
check(judge({ ...base, state: null }).state === 'pending', 'no Codex review at all: pending');
check(judge({ ...base, state: codexState([stateComment(SHA, 'running')]) }).state === 'pending', 'review still running: pending');
check(judge({ ...base, files: ['index.html'], openThreads: 3 }).state === 'success', 'a wording-only PR is green without Codex');
check(judge(base).description.length <= 140, 'the description fits a commit status');
check(judge({ ...base, behindBy: 3 }).state === 'failure', 'a generated update built on an older main: red');
check(judge({ ...base, files: ['README.md'], behindBy: 1 }).state === 'failure', 'stale even when only docs changed');
check(judge({ ...base, behindBy: 120 }).description.length <= 140, 'the stale description fits a commit status');
check(isBotUpdate({ user: { login: 'github-actions[bot]' }, head: { ref: 'automation/update-fetch-fred-data-fetch' } }), 'a bot update PR');
check(isBotUpdate({ user: { login: 'github-actions[bot]' }, head: { ref: 'automation/generated-reconciliation' } }), 'the reconciliation PR');
check(!isBotUpdate({ user: { login: 'paulglasow' }, head: { ref: 'automation/update-local-1' } }), 'a person\'s PR from an automation/ branch is not judged on its base');
check(!isBotUpdate({ user: { login: 'github-actions[bot]' }, head: { ref: 'docs/generated-inventory' } }), 'other bot PR branches keep their own process');
check(isBotUpdate({ user: { login: 'coho-update-bot[bot]' }, head: { ref: 'automation/update-fetch-fred-data-fetch' } }), 'an update PR opened by the update app is judged on its base');
check(!isBotUpdate({ user: { login: 'coho-update-bot[bot]' }, head: { ref: 'feature/x' } }), "the update app's PR from another branch is not");
check(!isBotUpdate({ user: { login: 'dependabot[bot]' }, head: { ref: 'automation/update-x' } }), 'another bot is not an update PR');

// PRs an issue names.
check(JSON.stringify(namedPrs('Codex: #3536 rounds a figure; see https://github.com/pggLLC/Housing-Analytics/pull/3530', 'pggLLC/Housing-Analytics').sort()) === '[3530,3536]',
  'an issue names PRs by number and by link');
check(namedPrs('rgb(#123abc) and color #fff', 'o/r').length === 0, 'colour codes are not PR numbers');

// Which PRs an event is about.
check(prsForEvent('issue_comment', { issue: { number: 7, pull_request: {} } }, 'o/r')[0] === 7, 'a PR comment');
check(prsForEvent('issue_comment', { issue: { number: 7 } }, 'o/r').length === 0, 'an issue comment is not about a PR');
check(prsForEvent('workflow_run', { workflow_run: { pull_requests: [{ number: 9 }] } }, 'o/r')[0] === 9, 'a PR or review change, through workflow_run');
{
  const ed = prsForEvent('issues', { issue: { title: 'Codex finding on #3531', body: '' }, changes: { title: { from: 'Codex finding on #3530' } } }, 'o/r');
  check(ed.includes(3531) && ed.includes(3530), 'an edited issue rejudges the PR it used to name');
}

// One PR's error does not stop the others (Codex, #3543).
{
  const seen = [];
  const failed = await judgeAll(null, 'o/r', [1, 2, 3], true, async (_gh, _r, n) => { seen.push(n); if (n === 1) throw new Error('3000-file cap'); });
  check(seen.join() === '1,2,3' && failed.join() === '1', 'a PR that cannot be judged is reported, and the sweep goes on to the rest');
}

// evaluate() against a fake GitHub.
{
  const fake = {
    rest: async (p) => (p.endsWith('/pulls/12') ? { state: 'open', head: { sha: SHA } } : []),
    all: async (p) => {
      if (p.includes('/files')) return [{ filename: 'scripts/x.mjs' }];
      if (p.includes('/issues/12/comments')) return [stateComment(SHA, 'completed')];
      if (p.includes('labels=codex-review')) return [{ number: 50, title: 'Codex finding on #12', body: '' }, { number: 51, title: 'other #99', body: '' }];
      return [];
    },
    graphql: async () => ({ repository: { pullRequest: { reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [
      { isResolved: true, comments: { nodes: [{ author: { login: 'chatgpt-codex-connector' } }] } },
      { isResolved: false, comments: { nodes: [{ author: { login: 'paulglasow' } }] } },
    ] } } } }),
  };
  const r = await evaluate(fake, 'o/r', 12);
  check(r.state === 'failure' && /#50/.test(r.description), 'a codex-review issue naming the PR turns it red (fake GitHub)');
  const noIssue = { ...fake, all: async (p) => (p.includes('labels=codex-review') ? [] : fake.all(p)) };
  check((await evaluate(noIssue, 'o/r', 12)).state === 'success', 'resolved Codex threads and a human thread leave it green');
  // A rename counts on both sides (Codex, #3539).
  const renamed = { ...noIssue, all: async (p) => (p.includes('/files') ? [{ filename: 'docs/old-calc.md', previous_filename: 'js/deal-calculator-math.js' }]
    : p.includes('/comments') ? [] : noIssue.all(p)) };
  check((await evaluate(renamed, 'o/r', 12)).state === 'pending', 'moving code into docs/ still needs Codex');
  // An incomplete scan is never judged clean (Codex, #3539).
  const endless = { ...noIssue, graphql: async () => ({ repository: { pullRequest: { reviewThreads: { pageInfo: { hasNextPage: true, endCursor: 'x' }, nodes: [] } } } }) };
  let threw = false;
  try { await evaluate(endless, 'o/r', 12); } catch { threw = true; }
  check(threw, 'review threads that never finish paging are an error, not clean');
  const huge = { ...noIssue, all: async (p) => (p.includes('/files') ? Array.from({ length: 3000 }, (_, i) => ({ filename: `docs/${i}.md` })) : noIssue.all(p)) };
  threw = false;
  try { await evaluate(huge, 'o/r', 12); } catch { threw = true; }
  check(threw, 'a file list at GitHub\'s 3000 cap is an error, not wording-only');
  // A generated update PR is judged on its base first (docs/runbooks/automated-update-prs.md).
  const botPr = { state: 'open', head: { sha: SHA, ref: 'automation/update-fetch-fred-data-fetch' }, base: { ref: 'main' }, user: { login: 'github-actions[bot]' } };
  const compared = [];
  const MB = 'd'.repeat(40);
  // mainFiles: what main changed since the candidate's merge base (the second comparison).
  const bot = (behind, mainFiles = [{ filename: 'scripts/x.mjs' }], pr = botPr) => ({ ...noIssue, rest: async (q) => {
    if (q.endsWith('/pulls/12')) return pr;
    if (q.includes(`/compare/${MB}...`)) { compared.push(q); return { files: mainFiles }; }
    if (q.includes('/compare/')) { compared.push(q); return { behind_by: behind, merge_base_commit: { sha: MB } }; }
    return [];
  } });
  const stale = await evaluate(bot(2), 'o/r', 12);
  check(stale.state === 'failure' && /Main changed this update's files \(scripts\/x\.mjs\)/.test(stale.description), 'a generated update behind main on its own files is red (fake GitHub)');
  check(compared[0] === `/repos/o/r/compare/main...${SHA}`, 'it compares main to the candidate commit');
  check(compared[1] === `/repos/o/r/compare/${MB}...main`, "then lists what main changed since the candidate's merge base");
  // paul, 1 Jan 2027: "block an update only if main changed the same files".
  const elsewhere = await evaluate(bot(4, [{ filename: 'js/other.js' }, { filename: 'data/other.json' }]), 'o/r', 12);
  check(elsewhere.state === 'success', 'an update behind main only on other files is not blocked');
  const movedName = await evaluate(bot(1, [{ filename: 'scripts/y.mjs', previous_filename: 'scripts/x.mjs' }]), 'o/r', 12);
  check(movedName.state === 'failure', 'main renaming one of the update\'s files counts as the same file');
  const capped = await evaluate(bot(9, Array.from({ length: 300 }, (_, i) => ({ filename: `data/f${i}.json` }))), 'o/r', 12);
  check(capped.state === 'failure', 'a main change list at the compare cap (300) cannot prove the files differ: red');
  const noBase = { ...noIssue, rest: async (q) => (q.endsWith('/pulls/12') ? botPr : q.includes('/compare/') ? { behind_by: 2 } : []) };
  check((await evaluate(noBase, 'o/r', 12)).state === 'failure', 'a comparison with no merge base is red');
  // Routine updates merge on their checks alone; the news refresh still waits for Codex.
  const unreviewed = { ...noIssue, all: async (q) => (q.includes('/comments') ? [] : noIssue.all(q)) };
  const bare = (pr) => ({ ...unreviewed, rest: bot(0, [], pr).rest });
  check((await evaluate(bare(botPr), 'o/r', 12)).state === 'success', 'a routine update needs no Codex review');
  const newsPr = { ...botPr, head: { sha: SHA, ref: 'automation/update-weekly_housing_brief-refresh-policy-briefs' } };
  check((await evaluate(bare(newsPr), 'o/r', 12)).state === 'pending', 'the news refresh still waits for Codex');
  check((await evaluate(bot(0, [], newsPr), 'o/r', 12)).state === 'success', 'the news refresh is green once Codex reviewed its head');
  check(isNewsUpdate(newsPr) && !isRoutineUpdate(newsPr) && isRoutineUpdate(botPr) && !isNewsUpdate(botPr), 'news and routine updates are told apart');
  // The HUD QCT/DDA cache changes figures, so it waits for Codex and paul like the news.
  const hudPr = { ...botPr, head: { sha: SHA, ref: 'automation/update-cache-hud-gis-data-cache-hud-gis' } };
  check(isHeldUpdate(hudPr) && !isRoutineUpdate(hudPr) && !isNewsUpdate(hudPr), 'the HUD designation cache is held, not routine');
  check((await evaluate(bare(hudPr), 'o/r', 12)).state === 'pending', 'the HUD designation cache waits for Codex');
  check(!isHeldUpdate(botPr), 'an ordinary data update is not held');
  check(!isRoutineUpdate({ ...botPr, user: { login: 'paulglasow' } }), "a person's PR is never a routine update");
  const flagged = { ...bare(botPr), graphql: async () => ({ repository: { pullRequest: { reviewThreads: { pageInfo: { hasNextPage: false },
    nodes: [{ isResolved: false, comments: { nodes: [{ author: { login: 'chatgpt-codex-connector' } }] } }] } } } }) };
  check((await evaluate(flagged, 'o/r', 12)).state === 'failure', 'an open Codex finding still blocks a routine update');
  check(sharedFiles(['a', 'b'], [{ filename: 'b' }, { filename: 'c' }]).join() === 'b' && sharedFiles(['a'], null) === null, 'sharedFiles lists the overlap, null when unknown');
  check((await evaluate(bot(0), 'o/r', 12)).state === 'success', 'a generated update on the current main is judged as before');
  const broken = { ...noIssue, rest: async (q) => {
    if (q.endsWith('/pulls/12')) return botPr;
    if (q.includes('/compare/')) throw new Error('GET compare: HTTP 500');
    return [];
  } };
  const unknown = await evaluate(broken, 'o/r', 12);
  check(unknown.state === 'failure' && unknown.sha === SHA, 'a failed comparison writes red on the candidate, not nothing');
  check((await evaluate(bot(undefined), 'o/r', 12)).state === 'failure', 'a comparison without behind_by is red');
  compared.length = 0;
  await evaluate(noIssue, 'o/r', 12);
  check(compared.length === 0, 'a person\'s PR is not compared with main');
}

// Failures never leave an earlier green status standing (Codex, #3566 follow-up).
{
  const botPr = { state: 'open', head: { sha: SHA, ref: 'automation/update-fetch-fred-data-fetch' }, base: { ref: 'main' }, user: { login: 'github-actions[bot]' } };
  // A fake GitHub whose head already carries a green codex-clean status; `fail`
  // names the one read that errors, `compare` is the compare API's answer.
  const world = ({ fail = null, compare = { behind_by: 0 }, pr = botPr } = {}) => {
    const writes = [];
    const boom = (what) => { throw new Error(`GET ${what}: HTTP 502`); };
    const gh = {
      rest: async (q, opts = {}) => {
        if (opts.method === 'POST' && q.includes('/statuses/')) { writes.push({ sha: q.split('/statuses/')[1], ...JSON.parse(opts.body) }); return {}; }
        if (q.endsWith('/pulls/12')) return fail === 'pr' ? boom('pull') : pr;
        if (q.includes('/compare/dddd')) return { files: [{ filename: 'data/fred-data.json' }] };
        if (q.includes('/compare/')) return fail === 'compare' ? boom('compare') : (compare && typeof compare === 'object' ? { merge_base_commit: { sha: 'd'.repeat(40) }, ...compare } : compare);
        if (q.includes('/commits/') && q.endsWith('/status')) {
          return fail === 'status' ? boom('status') : { statuses: [{ context: 'codex-clean', state: 'success', description: 'Routine data update, current with main for its files: Codex not required.' }] };
        }
        return [];
      },
      all: async (q) => {
        if (q.includes('/files')) return fail === 'files' ? boom('files') : [{ filename: 'data/fred-data.json' }];
        if (q.includes('/issues/12/comments')) return fail === 'comments' ? boom('comments') : [stateComment(SHA, 'completed')];
        if (q.includes('labels=codex-review')) return fail === 'issues' ? boom('issues') : [];
        return [];
      },
      graphql: async () => {
        if (fail === 'threads') throw new Error('graphql: 502');
        return { repository: { pullRequest: { reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [] } } } };
      },
    };
    return { gh, writes };
  };
  const run = async (opts, sweep = true, knownSha = SHA) => {
    const w = world(opts);
    let threw = false;
    try { await judgeOne(w.gh, 'o/r', 12, sweep, knownSha); } catch { threw = true; }
    return { threw, writes: w.writes };
  };
  // Merge queue (Codex, #3580): judged afresh on the queue commit, against the queue's base.
  {
    const Q = 'a'.repeat(40);
    const BASE = 'b'.repeat(40);
    const mg = { head_sha: Q, base_sha: BASE, head_ref: `refs/heads/gh-readonly-queue/main/pr-12-${SHA}` };
    check(queuedPr(mg.head_ref) === 12 && queuedPr('gh-readonly-queue/main/pr-7-abcdef1') === 7, 'the queued PR is read from the queue ref');
    check(queuedPr('automation/update-x') === null && queuedPr('') === null && queuedPr(undefined) === null, 'other refs name no queued PR');
    const mgRun = async (opts, event = mg) => {
      const w = world(opts);
      const seen = [];
      const rest = w.gh.rest;
      w.gh.rest = async (q, o) => { seen.push(q); return rest(q, o); };
      let threw = false;
      try { await judgeMergeGroup(w.gh, 'o/r', event); } catch { threw = true; }
      return { threw, writes: w.writes, seen };
    };
    const fresh = await mgRun({ compare: { behind_by: 0 } });
    check(!fresh.threw && fresh.writes.length === 1 && fresh.writes[0].sha === Q && fresh.writes[0].state === 'success',
      'a fresh, Codex-clean update writes success on the queue commit');
    check(fresh.seen.some((q) => q === `/repos/o/r/compare/${BASE}...${SHA}`), "it compares against the queue's base, not the branch name");
    check(!fresh.seen.some((q) => q.includes('/commits/') && q.endsWith('/status')), "it never reads (or copies) the PR head's earlier status");
    const behind = await mgRun({ compare: { behind_by: 1 } });
    check(behind.writes.length === 1 && behind.writes[0].sha === Q && behind.writes[0].state === 'failure' && /Main changed this update's files/.test(behind.writes[0].description),
      "an update behind the queue's base fails the queue commit, though its own head is green");
    const bad = await mgRun({ compare: { behind_by: -1 } });
    check(bad.writes[0].state === 'failure', 'a malformed comparison fails the queue commit');
    const readFail = await mgRun({ fail: 'files' });
    check(readFail.threw && readFail.writes.length === 1 && readFail.writes[0].sha === Q && readFail.writes[0].state === 'error',
      'a failed read writes error on the queue commit and fails the run');
    const pend = await mgRun({ pr: { ...botPr, user: { login: 'paulglasow' }, head: { ...botPr.head, sha: 'c'.repeat(40) } } });
    check(pend.writes[0].state === 'failure', 'anything short of success (here: Codex has not reviewed this head) fails the queue commit');
    const unknownRef = await mgRun({}, { head_sha: Q, base_sha: BASE, head_ref: 'refs/heads/main' });
    check(unknownRef.writes.length === 1 && unknownRef.writes[0].state === 'failure', 'an unrecognised queue ref fails, never passes');
    const noBase = await mgRun({}, { head_sha: Q, head_ref: mg.head_ref });
    check(noBase.writes[0].state === 'failure', 'a queue event without base_sha fails');
  }
  for (const fail of ['files', 'comments', 'threads', 'issues']) {
    const r = await run({ fail });
    check(r.threw && r.writes.length === 1 && r.writes[0].state === 'error' && r.writes[0].sha === SHA,
      `a failed ${fail} read over a green status writes error on the head and fails the run`);
  }
  const prFail = await run({ fail: 'pr' });
  check(prFail.threw && prFail.writes.length === 1 && prFail.writes[0].state === 'error', 'a failed PR read writes error on the head the sweep already knows');
  const prFailUnknown = await run({ fail: 'pr' }, false, null);
  check(prFailUnknown.threw && prFailUnknown.writes.length === 0, 'with no known head, a failed PR read writes nothing and fails the run');
  const staleThenStatus = await run({ fail: 'status', compare: { behind_by: 2 } });
  check(!staleThenStatus.threw && staleThenStatus.writes.length === 1 && staleThenStatus.writes[0].state === 'failure'
    && /Main changed this update's files/.test(staleThenStatus.writes[0].description), 'a stale comparison followed by a failed status read still writes red');
  const compareFail = await run({ fail: 'compare' });
  check(compareFail.writes.length === 1 && compareFail.writes[0].state === 'failure', 'a failed comparison writes red over green');
  const fresh = await run({});
  check(fresh.writes.length === 0, 'an unchanged green verdict is not rewritten by the sweep');

  // Only a genuine nonnegative integer behind_by counts (Codex, #3566 follow-up).
  check(behindByOf({ behind_by: 0 }) === 0 && behindByOf({ behind_by: 7 }) === 7, 'zero and positive integers are read');
  const bad = [null, undefined, 'x', [], {}, { behind_by: null }, { behind_by: '' }, { behind_by: '3' }, { behind_by: true },
    { behind_by: false }, { behind_by: -1 }, { behind_by: 1.5 }, { behind_by: NaN }, { behind_by: Infinity }];
  check(bad.every((c) => behindByOf(c) === null), 'null, missing, empty, string, boolean, negative, fractional and non-finite behind_by are rejected');
  for (const compare of [null, {}, { behind_by: null }, { behind_by: '' }, { behind_by: true }, { behind_by: -1 }]) {
    const r = await run({ compare });
    check(r.writes.length === 1 && r.writes[0].state === 'failure', `a malformed comparison (${JSON.stringify(compare)}) is red, not fresh`);
  }
}

// The workflow: least privilege, default-branch script, and a bot branch can run it.
const wf = yaml.load(fs.readFileSync(path.join(ROOT, '.github/workflows/codex-clean.yml'), 'utf8'));
const perms = wf.permissions || {};
check(Object.entries(perms).every(([k, v]) => v === 'read' || k === 'statuses'), 'it can write statuses and nothing else');
const on = wf.on || wf[true];
check(on && 'workflow_dispatch' in on && 'workflow_run' in on && 'issue_comment' in on, 'it re-judges on dispatch, PR and review changes, and Codex comments');
check(!Object.keys(on).some((k) => k.startsWith('pull_request')), 'no trigger runs a PR\'s own copy of the status writer (Codex, #3539)');
check(on.workflow_run.workflows.includes('Codex clean trigger'), 'PR and review changes arrive through the trigger workflow');
check(/refs\/heads\/main/.test(String(wf.jobs['codex-clean'].if)), 'a manual run judges only from main');
const trig = yaml.load(fs.readFileSync(path.join(ROOT, '.github/workflows/codex-clean-trigger.yml'), 'utf8'));
check(trig.name === 'Codex clean trigger' && JSON.stringify(trig.permissions) === '{}', 'the trigger workflow has no permissions');
const ton = trig.on || trig[true];
check(['pull_request', 'pull_request_review'].every((k) => k in ton), 'the trigger fires on PR and review changes');
// Only events GitHub Actions accepts: one webhook-only event (pull_request_review_thread)
// made GitHub reject the whole file, a red run on every push (29 Dec 2026).
const ACTIONS_EVENTS = new Set(['branch_protection_rule', 'check_run', 'check_suite', 'create', 'delete', 'deployment', 'deployment_status', 'discussion', 'discussion_comment', 'fork', 'gollum', 'image_version', 'issue_comment', 'issues', 'label', 'merge_group', 'milestone', 'page_build', 'public', 'pull_request', 'pull_request_review', 'pull_request_review_comment', 'pull_request_target', 'push', 'registry_package', 'release', 'repository_dispatch', 'schedule', 'status', 'watch', 'workflow_call', 'workflow_dispatch', 'workflow_run']);
for (const [file, keys] of [['codex-clean.yml', Object.keys(on)], ['codex-clean-trigger.yml', Object.keys(ton)]]) {
  check(keys.every((k) => ACTIONS_EVENTS.has(k)), `${file} names only events GitHub Actions runs (${keys.join(', ')})`);
}
check(on.schedule && /\*/.test(on.schedule[0].cron) && /schedule/.test(String(wf.jobs['codex-clean'].if)), 'it re-judges open PRs on a timer, since a resolved thread starts no event');
check(/name === 'schedule'/.test(fs.readFileSync(path.join(ROOT, 'scripts/audit/codex-clean.mjs'), 'utf8')), 'the timer run sweeps every open PR and writes only changes');
const steps = wf.jobs['codex-clean'].steps;
check(steps.some((s) => s.uses && s.uses.startsWith('actions/checkout') && /default_branch/.test(String(s.with && s.with.ref))), 'it runs main\'s copy of the script, never the PR\'s');
{
  console.log('known head SHAs from the event');
  const two = knownShas('workflow_run', { workflow_run: { head_sha: 'aaa', pull_requests: [
    { number: 11, head: { sha: 'sha11' } }, { number: 12, head: { sha: 'sha12' } }] } });
  check(two[11] === 'sha11' && two[12] === 'sha12', 'a workflow_run with two PRs keeps both heads');
  const one = knownShas('workflow_run', { workflow_run: { head_sha: 'run1', pull_requests: [{ number: 5 }] } });
  check(one[5] === 'run1', "one PR without a head falls back to the run's head_sha");
  const pr = knownShas('pull_request', { pull_request: { number: 9, head: { sha: 'sha9' } } });
  check(pr[9] === 'sha9', 'a pull_request event names its head');
  check(Object.keys(knownShas('issue_comment', { issue: { number: 3 } })).length === 0 && Object.keys(knownShas('push', null)).length === 0,
    'events without a head name none');
  // End to end: two PRs from one workflow_run, both PR reads fail, both heads get error.
  const posts = [];
  const shas = knownShas('workflow_run', { workflow_run: { pull_requests: [
    { number: 11, head: { sha: 'sha11' } }, { number: 12, head: { sha: 'sha12' } }] } });
  const ghFail = { rest: async (url, opts) => {
    if (opts && opts.method === 'POST') { posts.push(url); return {}; }
    throw new Error('HTTP 502');
  }, all: async () => { throw new Error('HTTP 502'); } };
  const failed = await judgeAll(ghFail, 'o/r', [11, 12], false, judgeOne, shas);
  check(failed.length === 2 && posts.some((u) => u.endsWith('/statuses/sha11')) && posts.some((u) => u.endsWith('/statuses/sha12')),
    'failed PR reads for both PRs of one workflow_run mark both heads');
}

// Every required check also runs in the merge queue, or a queue rule would wait forever
// (docs/runbooks/update-pr-enforcement-proposal.md).
for (const wf of ['ci-checks', 'nothing-lost', 'site-audit', 'codex-clean']) {
  const text = fs.readFileSync(path.join(ROOT, `.github/workflows/${wf}.yml`), 'utf8');
  const on = text.split(/\n(?=\S)/).find((part) => /^on:/.test(part)) || '';
  check(/^\s{2}merge_group:/m.test(on), `${wf}.yml runs on merge_group`);
}
check(/github\.event_name == 'merge_group'/.test(fs.readFileSync(path.join(ROOT, '.github/workflows/codex-clean.yml'), 'utf8')),
  "codex-clean's job runs on merge_group");

const src = fs.readFileSync(path.join(ROOT, 'scripts/audit/codex-clean.mjs'), 'utf8');
for (const bad of ['/merge', '/dispatches', '/comments`, {', "method: 'PATCH'"]) check(!src.includes(bad), `the script makes no "${bad}" call`);

if (failures) { console.error(`codex-clean: ${failures} failure(s)`); process.exit(1); }
console.log('codex-clean: all checks pass');
