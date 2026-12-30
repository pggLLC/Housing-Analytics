# Automated update pull requests

Generated updates use `scripts/push-update-pr.sh` after their existing rebuild,
validation and rebase steps. Each workflow and job has one branch,
`automation/update-<workflow file>-<job>`, and so at most one open PR. Every run
rebuilds its candidate from the current main and pushes it over the previous one
with a lease on the tip it just observed, then opens the PR or updates the open
one, and dispatches all workflows in `.github/actions/dispatch-ci-checks/dispatch.sh`
after the API reports the expected candidate SHA. No-change runs create nothing.
A moved base or failed API/check dispatch fails the job; the caller's retry, or the
next run, replaces the candidate and dispatches again. Do not hand-edit these
branches: the next run replaces them.

main's ruleset does not require branches to be up to date. So `codex-clean`
(scripts/audit/codex-clean.mjs) fails a generated update PR (opened by
`github-actions[bot]` from an `automation/` branch) while main has commits its
candidate lacks, and every push to main re-judges those PRs. A stale candidate is
rebuilt by rerunning its workflow (or waiting for its next scheduled run). This
stops a candidate built before another update, or before a generator fix, from
merging on checks it passed against an older main.

Production deploy steps skip candidates marked `AUTOMATION_UPDATE_PR`. Normal
publication follows the reviewed merge to main. Existing documentation and market
PR workflows retain their branch processes. Cleanup and the manual ruleset probe
retain their separate purposes.

Review each generated PR, check its exact candidate SHA and required checks, then
merge through the owner review process. This migration changes no repository
rulesets, environment restrictions, deploy-key secrets or bypass actors. Keep the
existing bypass until this PR has been reviewed and a real scheduled update PR
has passed its required checks and been merged by the owner.

The local regression uses a real disposable Git remote and a recording GitHub API
boundary. Run `python3 test/update-pr-publication.test.py`. It checks unchanged
inputs, candidate content, unchanged main, skip-marker removal, required-workflow
dispatch and fail-closed dispatch errors. The existing real-Git derived and
inventory retry tests remain applicable.

Ordinary candidates omit README/AGENTS inventory lines, paper outputs, Methods,
working-paper and both data manifests. CI rebuilds them while checking each PR.
After a reviewed data merge, the archive job regenerates them from main and opens
or updates the single `automation/generated-reconciliation` PR, using an explicit
lease on its observed branch tip. Owners review and merge that reconciliation PR.
Generated-only refreshes outside that job create no PR. This avoids unrelated
source updates competing over shared manifest timestamps. Reconciliation merges
still follow normal owner approval and required checks.

CI prepares the shared artifacts on every event, including scheduled and
workflow-run checks of main. Deployment uses the same preparation script before
preflight and artifact construction. This validates source data and freshly built
metadata while the repository reconciliation PR awaits review. Committed source
and scientific derived outputs keep their existing freshness checks. A failed
preparation stops validation or publication. The reconciliation PR records these
generated files in Git, and its merge is not a prerequisite for publishing correct
metadata from an already reviewed source update.
