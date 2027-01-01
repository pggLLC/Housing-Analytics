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
`github-actions[bot]` or the update app from an `automation/` branch) while main
has changed, since the candidate was built, one of the files the candidate changes,
and every push to main re-judges those PRs. A candidate that is only behind on other
files stays green (paul, 1 Jan 2027: "block an update only if main changed the same
files"): the merge queue runs every required check again on the candidate merged
onto the real main before it lands, so an update that no longer fits still cannot
merge. A blocked candidate is rebuilt by rerunning its workflow (or waiting for its
next scheduled run). If main changed 300 files or more, GitHub's comparison may be
cut short, so the candidate counts as blocked.

Production deploy steps skip candidates marked `AUTOMATION_UPDATE_PR`. Normal
publication follows the reviewed merge to main. Existing documentation and market
PR workflows retain their branch processes. Cleanup and the manual ruleset probe
retain their separate purposes.

Routine updates (every generated update except the news refresh, the
`weekly_housing_brief` and `backfill_housing_brief` workflows, and the HUD QCT/DDA
cache, `cache-hud-gis-data`, whose new designation year changes place figures) need no Codex review:
when opened as the update app, the candidate turns on auto-merge and joins the merge
queue by itself, and it merges once every required check passes (paul, 1 Jan 2027:
"merge routine updates automatically once their checks pass. Keep news waiting for
review."). An open Codex finding or codex-review issue still blocks one. The news
refresh posts an `@codex review` comment naming what to check against which source,
is left out of auto-merge, and waits for Codex and paul's review. If an ask fails,
the job only warns, and the Daily PR check posts it instead. The HUD QCT/DDA cache
is held the same way, because figure changes need paul's approval. This migration changes no repository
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
lease on its observed branch tip. It is a routine update: it merges through the
merge queue once every required check passes.
Generated-only refreshes outside that job create no PR. This avoids unrelated
source updates competing over shared manifest timestamps. Reconciliation merges
still pass every required check, nothing-lost included.

CI prepares the shared artifacts on every event, including scheduled and
workflow-run checks of main. Deployment uses the same preparation script before
preflight and artifact construction. This validates source data and freshly built
metadata while the repository reconciliation PR awaits review. Committed source
and scientific derived outputs keep their existing freshness checks. A failed
preparation stops validation or publication. The reconciliation PR records these
generated files in Git, and its merge is not a prerequisite for publishing correct
metadata from an already reviewed source update.
