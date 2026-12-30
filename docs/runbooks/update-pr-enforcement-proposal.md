# Proposal: make update PRs verifiable and merges atomic

Status: **proposal for paul's decision (30 Dec 2026). Nothing here is applied.**
No ruleset, required check, secret, environment or bypass actor has been changed.
The `DeployKey` bypass on the "Required checks" ruleset stays exactly as it is.

This covers the two #3566 follow-up findings that code alone cannot close:

1. **Bot update PRs cannot satisfy main's required checks today.**
2. **The stale-candidate check is asynchronous, so it is not merge-time protection.**

## What is true now (checked 30 Dec 2026)

- Repository: public, owned by an organization (`pggLLC`). Auto-merge is allowed.
- Ruleset "Required checks" (id 30794824, active, main): required contexts
  `ci-checks` (GitHub Actions app, id 15368), `nothing-lost`, `site-audit`,
  `codex-clean`. `strict_required_status_checks_policy: false`. Bypass: `DeployKey`, always.
  Rulesets "Protection" and "nothing lost" block deletion and force-push; no bypass.
- GitHub documents that checks from workflow jobs count toward a required check only when
  the run was triggered by `push`, `pull_request`, `pull_request_review`,
  `pull_request_target`, `deployment` or `deployment_status`. For `workflow_dispatch`:
  "Even if the checks pass for the head commit, they do not satisfy a required status
  check in a branch ruleset." ([Troubleshooting required status checks](https://docs.github.com/en/enterprise-cloud@latest/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks))
  So `.github/actions/dispatch-ci-checks/dispatch.sh` gives a signal, not a passing
  required check. `codex-clean` is a commit status, not a workflow-job check, and is not
  affected.
- PRs opened by `github-actions[bot]` can run `pull_request` workflows once a user with
  write access approves them ([changelog, 21 May 2026](https://github.blog/changelog/2026-05-21-bot-created-pull-requests-can-run-workflows-if-approved)).
  Those runs are `pull_request` events, so their checks are eligible.
- Cost of one full set of required checks on a PR (recent successful runs): `ci-checks`
  about 70 job-minutes (22 min wall), `nothing-lost` about 155 job-minutes (41 min wall;
  0 routes and under a minute for a data-only change), `site-audit` about 11
  job-minutes (14 min wall). 29 PRs merged on 29 Dec. The queue jammed at 172 runs that day.

Verified on a real bot PR (30 Dec 2026, probe run 52748118526). A disposable workflow on
`probe/required-checks-1` opened PR #3581 as `github-actions[bot]` against `ruleset-probe`,
which has the same "Required checks" ruleset as main, so it could never reach main or deploy.
It closed the PR and deleted its branch when done:

| Step | What the head commit had | `mergeable_state` |
|---|---|---|
| S0 | nothing | blocked |
| S2 | dispatched `site-audit` check run: success (GitHub Actions app, 15368), plus `GITHUB_TOKEN` commit statuses `ci-checks`, `nothing-lost`, `codex-clean`: success | **blocked** |
| S3 | S2 plus a `GITHUB_TOKEN` commit status `site-audit`: success | unstable (required checks met) |

So:
- A dispatched check run does **not** satisfy a required check, even when it passes on the
  PR's head. Finding 1 holds on a real bot PR, and today's update PRs can't merge on their
  own checks.
- The bot PR's own `pull_request` runs (ci-checks, codex-clean trigger, redeploy-zip)
  were created but waited for approval with no jobs. Closing the PR turned them into
  "No jobs were run" failures, which is the email trap from 26 Dec. That confirms path A below.
- A commit status written with `GITHUB_TOKEN` does satisfy a required context, including
  `ci-checks`. That makes it possible to mirror results by status, but it also means **any
  workflow that has `statuses: write` and runs on main can mark a required check green**.
  The paths below don't rely on that. Keeping `statuses: write` to the few workflows that
  need it (codex-clean, and the dispatch helper today) is worth a later audit.

## Finding 1: an eligible path for bot PRs (pick one)

### A. Approve each update PR's runs (no new secret, available now)

Each update PR shows "Approve workflows to run". paul clicks it as part of reviewing the
PR. The `pull_request` runs that follow give eligible checks. Each later push to the same
PR (the next run of that job) needs approving again.

- Gain: nothing to set up; it fits "the owner reviews each update".
- Cost: one click per candidate. Until clicked, the PR can't merge (it fails closed). The
  dispatched runs then duplicate the approved ones, so dispatch of `ci-checks`,
  `nothing-lost` and `site-audit` should be dropped in the PR that adopts this path.
  Closing a PR with unapproved runs emails once per run (the 26 Dec email-flood trap).

### B. A GitHub App opens update PRs (recommended)

PRs and pushes made with a GitHub App installation token start `pull_request` runs
normally, with no approval click and no dispatch.

paul's steps (Organization settings > Developer settings > GitHub Apps > New GitHub App):

1. Name it exactly `coho-update-bot` (codex-clean recognises `coho-update-bot[bot]`), homepage
   `https://cohoanalytics.com`, webhook off.
2. Repository permissions: Contents read and write, Pull requests read and write. Nothing else
   (Metadata read is automatic).
3. "Only on this account". Create it, note the App ID, then generate a private key.
4. Install it on **Housing-Analytics only**.
5. In Housing-Analytics > Settings > Environments > `data-bots` (only main can use it), add
   variable `UPDATE_APP_ID` (the App ID) and secret `UPDATE_APP_KEY` (the private key file's
   contents, pasted in GitHub only). Then delete the downloaded key file.
6. Do **not** add the App to any ruleset's bypass list. Its PRs must pass the required
   checks like anyone else's.

Adopted in the PR after #3580: every `bot-push-key` step passes `vars.UPDATE_APP_ID` and
`secrets.UPDATE_APP_KEY`; the action writes the key to a private file in the runner's temp
folder. `scripts/push-update-pr.sh` mints a short-lived token with
`scripts/lib/update-app-token.sh` just before it pushes (so a long build never outlives the
token's hour), pushes the candidate and opens or edits the PR with it, and dispatches only
`codex-clean`, with the workflow token. If the mint fails it says so and falls back to
today's path. `isBotUpdate` accepts `coho-update-bot[bot]` as well as `github-actions[bot]`,
still only on `automation/` branches.

- Gain: no clicks, no duplicate runs. Checks are eligible by construction.
- Cost: a new secret paul holds and rotates, and about 15 minutes of setup by paul.

## Finding 3: merge-time freshness (pick one)

The `codex-clean` stale check runs after each push to main and every 30 minutes. In that
window a stale candidate can still show green, so it is an early warning, not protection.

### C. Merge queue (recommended)

The merge queue builds each PR on top of the latest main plus the PRs ahead of it, runs
the required checks on that merge commit, and merges only if they pass. That is atomic
protection. It also catches a stale derived chain, because `test:ranking-fresh` and the
other freshness gates run on the merged result. It is available because the repository
is public and owned by an organization ([Managing a merge queue](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue)).

Code first, in this PR (#3580), inert until the setting: `merge_group:` is added to `ci-checks.yml`,
`nothing-lost.yml`, `site-audit.yml` and `codex-clean.yml`, each diffing against
`merge_group.base_sha`, and nothing-lost reads the queued PR's number from the queue ref so
its own allow lines count. For `codex-clean` on
`merge_group`, the job reads the PR number from `merge_group.head_ref`
(`gh-readonly-queue/main/pr-<N>-<sha>`) and judges that PR afresh; it never copies the PR
head's earlier status. It writes `codex-clean` on `merge_group.head_sha`: success only when
the fresh judgement passes (Codex clean on the PR's current head) and, for an update PR,
`compare/<merge_group.base_sha>...<PR head>` returns a whole-number `behind_by` of 0, so the
candidate was built on the exact main the queue is merging onto. Anything else, including a
failed read, writes failure. A group that holds an update PR behind an earlier PR in the same
group therefore fails, and the update reruns on the new main.
Without these triggers the queue waits for checks that never come.

paul's steps, after this PR merges (Housing-Analytics > Settings > Rules > Rulesets >
"Required checks" > Edit):

1. Add rule "Require merge queue". Merge method: squash. Build concurrency: 2. Group size:
   minimum 1, maximum 3. Wait time to meet minimum group size: 5 minutes. Status check
   timeout: 90 minutes. "Only merge non-failing pull requests": on.
2. Keep the required status checks as they are. Keep `strict_required_status_checks_policy`
   off (the queue makes it unnecessary).
3. Leave "Bypass list" exactly as it is (`DeployKey`, always). Save.

Effect on how merges happen: a merge becomes "add to queue". The Daily PR check, and
Claude threads on paul's "merge N", then enable auto-merge
(`PUT /repos/{owner}/{repo}/pulls/{n}/ccr/auto_merge`) instead of calling the merge API.
Direct deploy-key pushes are unchanged.

Runner cost: one extra full set of required checks per queue group, so about 236
job-minutes per group at most. At 29 merges a day in groups of up to 3, that's about 10
groups, or about 2,400 job-minutes a day at the very most. Data-only groups cost far less,
because `nothing-lost` plans 0 routes. Build concurrency 2 caps how much of the runner
pool the queue can hold.

### D. Strict up-to-date (not recommended)

Ticking "Require branches to be up to date before merging" makes every PR merge main and
rerun all four checks after each merge to main. With about 20 open PRs and 29 merges a day,
each merge forces every open PR that wants to land next to rerun about 236 job-minutes.
Every human PR needs "Update branch" before it can land, and nothing serializes the
updates, so the PRs race each other. That is the 29 Dec queue jam made permanent. The
merge queue gives the same guarantee with one run per group.

## What paul is asked to decide

1. Finding 1: **B** (App, recommended) or **A** (approve each update PR).
2. Finding 3: **C** (merge queue, recommended) or **D** (strict).

Until both are decided and in place, finding 3 is not resolved. Update PRs fail closed:
they can't merge on dispatched checks, so a stale or unverified candidate can't merge
except through an approval click (A) or an admin action.
