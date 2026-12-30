# AGENTS.md — Housing-Analytics

Instructions for AI coding agents (OpenAI Codex, GitHub Copilot coding agent, Claude) working in this repo. Codex reads this file automatically (Copilot would too, but see the pipeline note below — it is not active here); `.github/copilot-instructions.md` (the 18 governance rules) remains authoritative and this file defers to it on data-integrity matters.

## What this repo is
A public-interest **static site** for Colorado affordable-housing data, deployed on **GitHub Pages** (custom domain `cohoanalytics.com` via CNAME). No bundler — client JS attaches to `window.*` via hand-ordered `<script>` tags. Build/fetch scripts are `.mjs` + Python; most workflows are crons that fetch data and commit it back. Exact counts live in the CI-enforced inventory line below — read them there, not from prose.

## Agent pipeline (stay in your lane)
- **Claude** — strategic planning + QA. Owns the remediation plan; reviews every agent PR against it before merge.
- **Codex** — implementation. Executes the phased remediation script; one PR per phase.
- **Codex** — also the automated review pass. `chatgpt-codex-connector[bot]` comments on PRs here; treat that as a first pass on its own work, not an independent one.
- **The owner** — the only human gate. Nothing merges without it.

**Copilot code review is NOT available in this repo.** Requesting `copilot-pull-request-reviewer` returns HTTP 422 (not a collaborator), and across the last 25 merged PRs Copilot has left **zero** reviews. It needs org-level Copilot seats; this org is on the Free plan and that is a deliberate owner decision. Do not write process steps that depend on a Copilot review happening.

**No two agents edit the same branch/files in the same window.** Implementation happens on branches, never on `main`.

## Hard constraints (do not violate)
1. **Keep the configured developer gate.** The password check in `js/developer-gate.js` is *intentional* UI gating for `/developer*` pages, held in place until Cloudflare Access replaces it — it is a deliberate owner decision, not an oversight or a leaked credential. Do **not** delete the gate or its hash, and do not "helpfully" remove it as a security finding. You may remove the *plaintext password from comments and docs* — that is the only change allowed here. (Background lives in `internal/docs/codex-audits/PASTE-INTO-CODEX.md`, which is intentionally **not** tracked in this repo; you will not find it in a clone, and you do not need it — this rule is complete on its own.)
2. **Obey `.github/copilot-instructions.md` (18 rules).** In particular: Colorado county FIPS are 5-digit strings (`"08001"`); any statewide file carries all **64** counties; required numeric fields are never silently null (fail loudly, or write `null` with a reason; never backfill `0`, see "An unmeasurable quantity is `null`, never `0`" below); `baseYear`/`pyramidYear` = `2024`.
3. **On ANY change to `data/` or the file inventory:** run `npm run audit:file-manifest`, then `python3 scripts/rebuild_manifest.py`, **and** `node scripts/validate-schemas.js` before committing (order matters — see the two-manifest trap), or CI fails. This is not optional — Sprint 3 (data architecture) touches data heavily.
4. **Branch + PR only.** Never push to `main`. Never merge your own PR. Open the PR and stop for human/Claude review.
5. **Prefer relocation over deletion.** Before moving or removing any file (esp. under `docs/` or `data/`), `grep` the repo **including `.github/workflows/`** for references — several workflows read from `docs/` (`docs-sync.yml`, the audit pipeline). Don't break a workflow.

## Commands
```bash
# local preview (static, like Pages)
npx http-server . -p 8765 --silent      # or: python3 -m http.server 8765 --bind 127.0.0.1
# tests
npm test                                 # JS suite (test/)
pytest tests/ -v                         # Python suite (`jsonschema` is required — already in the CI env)
node scripts/validate-schemas.js         # schema validation (run after any data change)
python3 scripts/rebuild_manifest.py      # regenerate data/manifest.json — see the two-manifest trap below
npm run audit:file-manifest              # regenerate data/_manifest.json — run this BEFORE the line above
node scripts/compute-inventory.mjs       # refresh the inventory lines in README.md + AGENTS.md
```

**Running `npm run test:ci` locally? Regenerate first, exactly as `ci-checks` does.** CI rebuilds
the generated files on every PR before testing them, so a branch that adds or changes any file
fails locally on the first freshness test (`paper-figures-fresh`, then `data-source-inventory-drift`)
unless you do the same. `git add` new files first, then:
```bash
node scripts/compute-inventory.mjs --write && npm run -s paper:build && npm run -s audit:file-manifest \
  && python3 scripts/rebuild_manifest.py && node scripts/audit/refresh-inventory-mtimes.mjs
```
Afterwards put those files back (`git checkout -- AGENTS.md README.md data/_manifest.json data/manifest.json
data/paper js/data-source-inventory.js methods.html working-paper.html`); a PR never carries them. Two
more local-only failures that are not your diff: `test:bps-status-freshness` needs `pandas`
(`pip install pandas`), and `test:runtime-contrast-scanner-errors` fails if anything is already listening
on port 8765, which is the preview server above. Stop it before running the suite.

## Before starting work — check the finish line

```bash
npm run finish-line
```

`docs/FINISH-LINE.md` is what "done" means for the 90-day program, and
`scripts/audit/finish-line.mjs` measures the repo against it. Every item reads
PASS, OPEN or **UNMEASURED** — and UNMEASURED is not a soft pass, it means
nobody has checked.

If the work you are about to start does not move an OPEN item, and is not
correctness, security, accessibility, data integrity, or completion of the
guided HNA path, it is not part of closing this program — however real the
defect is. That rule exists because on 2026-09-16 a session merged eleven PRs
in a night, five of them spawned by defects found while fixing the previous
one. Every fix was real. The sequence was still divergent, because nothing in
the repo said what finished looked like.

## Methods moves with the method

A PR that changes how a figure is counted updates its Methods text in the same PR: the public `methods.html` section, and the member Methods (coho-backend `gated/methods.html`) where it specifies that code. `scripts/paper/methods-spec-sources.json` names the code each section specifies, so a change to that code fails `npm run methods:spec` until the section is re-read and recorded (`node scripts/paper/methods-spec.mjs --record <section>`, with `COHO_MEMBER_TREE` set to the member tree). (paul, 26 Dec 2026, "do the plan", step 7.)

## Rebuilding generated data — run the chain, do not reconstruct it

`npm run rebuild:derived` rebuilds everything that derives from
`data/hna/ranking-index.json`, in dependency order. Use it instead of running
generators by hand: the order is load-bearing in three places and the chain is
long enough that reconstructing it from memory reliably fails.

```bash
npm run rebuild:derived            # run it
npm run rebuild:derived -- --dry   # print the chain and the exclusions
```

It reports what changed, and separates timestamp churn from real change — a
full rebuild touches ~579 files and usually none of them differ by anything but
a generated-at stamp.

Three things the ordering protects, each learned from an incident:

- **The index has THREE producers.** `build_ranking_index.py` writes it, then
  `augment_ranking_index_recency.mjs` and `augment_lihtc_by_geometry.mjs` add
  fields and write it back. Running only the builder deletes 32 metrics from
  all 546 jurisdictions — that happened in June 2026 and stood for three
  months (#1698).
- **`ranking-scenarios` pins the index's `generatedAt`.** Built before the
  index is final, they pin a timestamp it no longer has and ci-checks fails.
- **`rebuild_manifest.py` records byte counts, so it runs last.** Anything that
  writes a data file after it leaves the manifest stale.

Then **commit, and only then run the freshness checkers** — they restore their
targets with `git checkout --`, so running one on an uncommitted rebuild throws
it away. They now refuse instead (`scripts/lib/freshness_guard.py`), but the
order is still yours to keep.

One wrinkle the chain cannot fix for you: `compute-inventory.mjs` counts **tracked**
files, so `git add` a newly created script or test before running the chain, or the
inventory line is written one short and ci-checks fails on it.

Adding a generator that reads the ranking index? Add it to `CHAIN` in
`scripts/rebuild-derived.mjs`, or to `NOT_DERIVED` with the reason it does not
belong. `test:derived-chain` fails on anything that is in neither.

**A workflow that commits a chain input must run the chain before it commits.**
Data commits skip CI, so a workflow that commits `data/hna/summary/*.json` (or any
other file the index or digest builders read) and nothing derived from it leaves
main stale with no failing run; the next unrelated PR is the first to notice. That
happened on 2026-10-01 (#2063). The commit step that prevents it does, in order:
`rebuild:derived`, `validate-schemas`, one commit of the inputs plus every derived
path (anything else the chain writes fails the job), the freshness checkers after
the commit, and a rebase that fails rather than being swallowed with `|| true`.
`scripts/commit-with-derived-chain.sh "<subject>" -- <input paths>` is that script
for any workflow; the ACS backfills, the QCT/DDA cache and the CHAS fetch all use it,
and `market_data_build.yml` runs the chain before committing to its own PR (#2092).
`test:workflows-rebuild-derived` reads the inputs from the builders themselves and
fails any workflow that commits one without running `npm run rebuild:derived`, or
every `CHAIN` step in order, first. Its `KNOWN_GAPS` list is empty and must stay
exact. A workflow that commits with a bare `git add data/` names no path, so the
guard cannot see it; name the paths you commit.

## Inventory baseline (do not hand-edit — this line is CI-enforced)
The line below is generated by `scripts/compute-inventory.mjs` and asserted by `.github/workflows/ci-checks.yml`. If it drifts, CI fails. Regenerate it; never patch the numbers by hand, and never re-derive counts from prose elsewhere in the repo.

Inventory (derived — run `node scripts/compute-inventory.mjs`): **85** top-level / **580** total HTML · **94** workflows · **290** client JS (**284** excl. `vendor/`) · **460** build/fetch scripts · **510** `docs/` markdown · **2103** data files · **546** geo-config rows / **546** unique geographies (**64** counties / **272** places / **210** CDPs) · **926** CHFA LIHTC features.

Notes on numbers that look like contradictions but aren't:
- **geo-config rows vs unique geographies.** These are now the same number, and must stay that way — a divergence means a duplicate GEOID has been reintroduced. (`0812900` was listed twice until #1420; `test/geo-config-county-consistency.test.js` and `tests/test_hna_geography_coverage.py` now fail on any repeat.)
- **CHANGELOG's CHFA "716"** is stale; **926** is correct and matches `data/chfa-lihtc.json`.
- Working tree ~353 MB; true `.git` history ~132 MB (a shallow clone misreports ~46 MB — do not size the repo from a shallow clone).

## Current state — read before starting anything
`npm run finish-line` is the current state; this section only points at it. As of
2026-10-07 it reads 13 PASS, 0 OPEN and 1 UNMEASURED: the G3 walkthrough, which needs
a real unfamiliar person and a record in `docs/walkthroughs/`. Open issues say what
remains; do not keep a parallel list here, because the last one went stale for seven
weeks.

Work that is **DONE — do not redo**: `place-chas.json` schema validation (an older
claim of "482 errors" is stale), remediation Batches 1A, 1B and 2, the security-headers
runbook (#1421), the credibility closeout (#1427–#1432), the ownership / for-sale build
(#1388–#1408), the inventory line and its CI drift check, the market price corrections
(M1 #2085, M2 #2089), the CHAS vintage watch (#2091) and the data-cron derived rebuild
(#2093), and the three workflows that skipped the chain (#2092).

Work that is **DEFERRED — do not start without owner sign-off**:
Batch 3 (R2 migration + git history purge — still gated on converting the data-committing workflows first), Batch 4 (esbuild, ESLint/Prettier, workflow consolidation), land-search automation, news/legislative ingestion, HNA-RFP production workflow, statewide generalization of the Fruita for-sale screen.

## Before you change anything: `docs/CHANGE-IMPACT.md`

A lookup table of "you touched X, so also update Y, and this gate proves it".
Generated artifacts and their freshness gates, the two-manifest trap, the
CI-enforced inventory line, the deploy-only assertions on `sitemap.xml` /
`robots.txt` / `CNAME`, and which `test:*` scripts are not actually reachable
from CI. Every command in it is runnable; regenerate the lists rather than
trusting them.

## Traps that will hand you a red CI
- **Do not commit the generated files in a PR.** The inventory line in README.md/AGENTS.md, `data/paper/*`, `methods.html`, `working-paper.html`, `data/manifest.json` and `data/_manifest.json` are regenerated by ci-checks on every event before anything checks them. Deployment prepares and validates the same shared artifacts from its checkout. After a merge, `archive-audit-post-merge.yml` records them in the dedicated `automation/generated-reconciliation` PR; that reconciliation PR is the exception to this rule. A PR that commits them conflicts with every other open PR after each merge, and a conflicting PR runs no CI at all. If a merge from main conflicts on them, take main's copy. The regeneration commands elsewhere in this file are still how you check a change locally; they are no longer something a PR has to carry.
- **Place pages do not auto-regenerate.** Edit the template in `scripts/hna/build_place_pages.py` and rerun it — never hand-edit `places/*.html`, or `test:place-pages-fresh` fails.
- **`ranking-index` and `ranking-scenarios` are coupled.** Regenerating the index without rebuilding scenarios fails `ci-checks` on the pinned `generatedAt`.
- **Brief ownership sections are auto-generated mid-suite.** A brief failure that appears only under full `test:ci` (and passes in isolation) is real, not a flake.
- **A PR failing on files it never touched** usually means `main` broke after you branched. Rebase before debugging your own diff.
- **The source-URL sweep blocks on the URLs your PR adds, and only those.** Two invocations run on a PR, both in `ci-checks.yml`: the changed-files one (`--diff-added --base-ref origin/$base_ref`) is blocking, because a URL you introduce is yours to get right; the full-repository one later in the same job is `continue-on-error: true`, because rot in a citation you never touched is not your PR's problem. A third invocation — the standalone `sweep` workflow — used to run on `pull_request` with paths `js/**/*.js` and `**/*.html`, which hard-blocked nearly every PR on all ~180 external citations; it now runs weekly and on dispatch only (#1545). Existing rot surfaces on the Monday cron, which opens a tracking issue.
- **The sweep retries a 5XX or a network failure once before reporting it** (#1545), so a momentary outage no longer fails a PR. A persistent failure is reported with `(confirmed on retry)`. 404 and 403 are not retried. Do not "fix" a flapping host by adding it to `ALLOW_LIST` — it works most of the time, so suppressing it hides the day it breaks for real.
- **`CLEAN` / `MERGEABLE` does not mean CI passed.** Draft PRs never run `ci-checks`, and any commit carrying the CI-skip directive (every data cron does) skips it too. Read the individual check list and confirm `ci-checks` actually appears — not `mergeStateStatus`. Two PRs merged on 2026-08-16 broke `main` exactly this way, and a third on 2026-08-19 showed `CLEAN` with **zero** workflow runs.
- **A run can be waiting for a human to approve it, and that looks like no run at all.** `gh pr view` shows the PR with only its CodeQL checks and no `ci-checks`, indistinguishable from a skip. The tell is only visible per-run: `gh run list --branch <branch>` reports the conclusion as `action_required`. #1548 sat that way from 2026-09-06 to 2026-09-09 — its runs from five days earlier had succeeded, so nothing looked broken. Approve with `gh api -X POST repos/pggLLC/Housing-Analytics/actions/runs/<id>/approve`, having first checked what the branch would execute. This is the fourth way CI silently does not run, alongside draft PRs, the skip directive, and conflicting PRs.
- **Writing the CI-skip directive in a commit message triggers it — even in prose.** On 2026-08-19 a commit whose body *explained* that data crons use `[skip` `ci]` had every workflow suppressed on that branch: `CLEAN`, no checks, nothing pending. GitHub matches the literal string anywhere in the message, including inside an explanation of it. Describe the directive, never quote it.
- **`npm test` rewrites tracked files while it runs.** It deletes and regenerates all ~480 files under `data/hna/jurisdiction-metrics-digest/` and rewrites several `data/jurisdiction-briefs/*.json` in place. Mid-run `git status` looks like catastrophic data loss. It self-restores — do not "recover" those files and do not commit them. After the run: `git checkout -- data/`.
- **`npm run test:briefs` is only the Python validator.** It does not cover `test/jurisdiction-brief-metric-digest-sections.test.mjs`. If you change brief wording, run the full `npm test` — the targeted script passing is not evidence. This gap shipped a broken `main`.
- **Rebuild `data/manifest.json` only on a clean tree — and delete the iCloud duplicates immediately first.** `scripts/rebuild_manifest.py` walks the **filesystem**, not git. This repo lives under an iCloud-synced directory that accumulates duplicates (`08001 2.json`, `08001 3.json`, …); rebuilding with those present inflated the manifest from 1,607 to 3,573 entries and fails CI on a fresh clone. A clean `git status` does **not** rule this out — the duplicates are *gitignored* (`.gitignore:60-62`), so git never shows them however you ask. **They come back.** On 2026-09-05 the same worktree accumulated 81, then 684, then 54 within a few hours; a rebuild between the second and third inflated the manifest to 2,195 entries, and one of them also broke `test:ci` with a `582 !== 546` digest count. Cleaning once is not enough — run this *immediately* before every rebuild, not at the start of the task. Note the second pattern: iCloud also makes **extensionless** duplicates of directories (`dist/docs 2`, `dist/css 3`), which the original `* [0-9].*` form missed — one of them, `dist.lock/owner 2`, is not even gitignored and turned up staged for commit (#1563):
  ```bash
  find . \( -path ./node_modules -o -path ./.git \) -prune -o \( -name "* [0-9].*" -o -name "* [0-9]" \) -prune -print -exec rm -rf {} +
  ```
  Do not "simplify" it back to `-delete`, which broke it twice over: `-delete` turns on depth-first traversal, which silently disables every `-prune` (so it walked into `node_modules` and `.git`), and it cannot remove a non-empty directory, so the directory duplicates it claimed to handle (`dist/css 3`) survived. The second `-prune` stops `find` descending into a duplicate it is about to remove.
  Then verify the result rather than trusting it: the entry count must match `main` (`node -e 'console.log(Object.keys(require("./data/manifest.json").files).length)'`). A number larger than main's is the tell.
- **There are two manifests, and the order you rebuild them in matters.** `data/_manifest.json` (built by `npm run audit:file-manifest`) must be regenerated **first**, then `data/manifest.json` (`python3 scripts/rebuild_manifest.py`) — because the second records the byte count of the first. Do it the other way round and `test:file-manifest` fails with `data/manifest.json byte counts are stale — run python scripts/rebuild_manifest.py`, which is the command you just ran. The message names the wrong file and sends you in a loop. Any change to a file under `data/` needs both, in that order (#1563). Note also that `python` is not on PATH in this environment — `python3 scripts/rebuild_manifest.py` silently does nothing as `python`, and the entry count is unchanged, which looks like a successful no-op rebuild.
- **Never `git stash pop` here.** Dozens of worktrees share one stash stack, and a failed `git stash push <path>` still lets a chained `pop` apply another session's stash into `data/`. Copy the file to `/tmp` instead.
- **Do not merge to `main` while a long data build is running.** `build-hna-data.yml` runs ~36 minutes and rebases its data commit at the end; a merge touching `data/manifest.json` inside that window kills the whole run with a rebase conflict. Check for in-flight runs before merging.
- **A cron time is not an arrival time — add about three hours.** Measured across 49 scheduled workflows and ~8 recent runs each (#1555): GitHub starts every one of them late, **median ~180 minutes**, and never near zero. `fetch-fred-data` at `0 6 * * *` has not once started less than 265 minutes late. Day-of-week, by contrast, is honoured exactly (18 of 18 sampled Monday crons started on a Monday). So schedule by day and by a rough window, never by a clock time, and set the cron ~3h before you want the result to land. The schedule is tuned so every committing workflow lands 00:00–05:00 Mountain, in the trough of the owner's own commit activity — if you move one, keep it there. Two contributing causes are inside this repo's control and are already fixed: 38 of 55 crons fired at minute `:00`, and several fired in the same minute as each other. Keep new crons off `:00` and off a minute another workflow already uses.
- **`data/hna/place-chas.json` is rebuilt by `build-hna-data.yml` Phase 6.4, and the
  order is load-bearing.** `build_place_chas.py` anchors place household counts to
  ACS occupied units by reading `data/hna/summary/`, so it must run *after* the ACS
  phases and Phase 2.5, and *before* Phase 7 (the ranking index reads it). Nothing
  rebuilt this file at all before 2026-09-10 — it was last built by hand on
  2026-07-14 and drifted from the summaries on every ACS refresh, surfacing as an
  unrelated PR failing CI on files it never touched. `test:place-chas-fresh` now
  fails on drift.

- **Two lists are data, so never hard-code their members.** `data/polymarket-curated.json` is the only list of prediction markets: the fetch workflow and `economic-dashboard.html` both read it, and a settled market drops off the page by itself (#2063). `data/car-market-reports.json` lists the CAR reports that exist; pages read it instead of guessing this month's filename, which 404'd on the 1st of every month until the CAR cron landed (#2053). `test:polymarket-resolved` and `test:car-report-index` fail on a slug in the page or on a loader that requests a file not on disk.
- **HUD blocks automated downloads.** huduser.gov answers every non-browser request with HTTP 202 and an empty body, for real and nonexistent URLs alike. CHAS is refreshed by hand (`docs/runbooks/chas-manual-refresh.md`), and the vintage watch reports `unverifiable` while blocked. `unverifiable` is not a pass and not "no new release"; it opens a tracker for a manual check (#2091).
- **`cancelled` on a data workflow usually means it hit `timeout-minutes`.** It renders grey, not red, so nothing alerts and a scan for failures misses it entirely. `build-hna-data` went 15 days with no completed scheduled run this way ([#1556](https://github.com/pggLLC/Housing-Analytics/issues/1556)) while every check stayed green. Compare a run's duration against the timeout before reading `cancelled` as "someone stopped it".

## Green is not the same as verified
A passing check list answers "did the jobs report success", not "did the work happen". These four questions are not answered by reading a diff, and a code review will not surface them. Check them yourself before treating a PR as verified.

- **Did the check actually run?** A workflow that never triggered is not a pass. Path filters are the usual cause: a change to `.github/workflows/**` runs only the workflows whose own `paths:` include that prefix. On 2026-08-19 a PR touching five audit workflows triggered three of them — `contrast-audit`'s filters are `css/**`, `**/*.html`, `js/**`, and `console-error-audit` has no `pull_request` trigger at all. Both have `workflow_dispatch`; dispatch them on the branch rather than assuming.
- **Did the passing test assert anything?** A workflow that skips its work also reports green. Read the run log for evidence of real output — `chart-audit` prints per-page chart counts (`… 11/11 OK`), and an audit that rendered nothing still exits 0.
- **`cancelled` is a failure mode, not a neutral outcome.** A hung step is killed by the job timeout and recorded as `cancelled`, which renders grey rather than as a red X. Scanning for red misses it. Worse, the timeout is not reliable: on 2026-08-19 a job with `timeout-minutes: 30` was still `in_progress` at 232 minutes.
- **Is `main` itself green right now?** Data crons suppress CI on their own commits, so `main` can be broken for hours with no failing run to show for it. A PR failing on files it never touched is the usual first symptom — check `main` before debugging your own diff.

## Nothing is lost (owner rule, 2026-12-21)
A redesign, restyle or cleanup keeps every item a live page has, at 390 and 1280 and in every state the gate opens: every link (same destination), download (same file), button, field and choice, heading, fold, table (all rows), chart and map (its marks), message and empty state.
- An item may move, be restyled or go behind a fold. It may not be dropped, turned into plain text, hidden with CSS, or repointed.
- **Retiring needs a superior method (owner rule, 2026-12-27).** Nothing lost does not freeze the methods. The only reason anything is retired is a better method, proven by an analysis (a backtest or statistical test against what happened, like the 26 Dec renter/owner split backtest), that replaces it in the same PR, with old and new figures side by side. Outdated, duplicate, ended-program, broken-source or hard-to-fit items are not retired: they stay, labelled if outdated, or move with a link. Each retirement adds a row to Methods section 16 "Retired and replaced" (id `m-retired-...`) and an entry to `scripts/audit/nothing-lost/retired-methods.json`; the owner approves the change **and the exact words of the Methods row** on a card before any of it merges. Retired methods are rechecked on each new data release (12 months at most); one comes back only if it wins clearly, and only on the owner's approval.
- Anything else that looks like it should go is **listed for the owner** in the PR body, with where it is and what repeats it. Sort each item `losses.md` flags into `moved` (same function, new place or name), `form` (same words, new form) or `retired`, and add the approved line to `scripts/audit/nothing-lost/allow.tsv` in the same PR, with its code, where it went (or its Methods row) and the PR number. Never add an allow line on your own judgment. A fold whose words stay on the page and a link that only gains a short tag pass by themselves.
- Mockups follow the same rule: a mockup of a page type places every live item of that page, not only its first screen.
- The `nothing-lost` check (`.github/workflows/nothing-lost.yml`, `scripts/audit/nothing-lost/README.md`) runs on every PR and fails on any loss. A red `nothing-lost` is never re-run away: read `losses.md` in its artifact.

## Human-experience check on every page change

Data checks say whether a page is right; nothing else says whether a first-time
visitor can use it. So every PR that changes what a visitor sees gets this check
before it is marked ready (2026-10-14, after a persona walk found newcomers
landing on 100-screen reports and four different step counts). The persona is a
housing practitioner new to COHO: someone who works in housing finance,
planning, development or local government and knows the field, but has never
used this site (owner decision, 2026-10-15; the site's audience is practitioners,
not every resident):

1. Open each changed page at phone width (390px) and at desktop width (1280px), and attach both
   screenshots to the PR (or, where your tools cannot upload images, to the conversation that hands
   the PR over). The same two widths go with every live check. A phone shot alone does not count
   (owner decision, 2026-12-06).
2. In the PR body, answer in one line each: what a housing practitioner new to COHO
   understands in ten seconds, and what they would tap next.
3. If the change adds anything above a page's first useful answer, or puts an
   unexplained acronym on a first screen, say why.

Accuracy fixes come first; this check never blocks one. Real people still decide
"would act": that is the G3 walkthrough, not this check.

## Skeptic read on every page change
Checks compare each figure with its source; nothing checks whether a claim says how we know it, whether two figures for the same thing agree, or whether a label means what the industry means by it. The owner kept catching those by hand, so every PR that changes what a visitor sees also gets a skeptic read (owner decision, 2026-12-01, "adopt the skeptic read", after a read of every template found 38 such findings). Read each new or changed claim as a CHFA analyst or a rival consultant would, and answer three questions in the PR body:

1. **How do we know?** The source and method sit next to the claim, in one line, not only in a Source fold below it.
2. **How many, out of what?** A count with its denominator, in whole units, with the income band or year named.
3. **Compared to what?** If the site shows another figure for the same thing (another source, another band, another page), the two are reconciled in one line, or one is removed.

Plus three checks on the changed text: no term a newcomer won't know on a first screen without a plain gloss, and industry terms used the industry's way (PMA is primary market area; AMI; QAP); no raw field names, `null`, or "$N million" above a thousand; no repeated or run-together words. The Codex review ask names it: "check each changed claim for how we know, how many, compared to what." It never blocks an accuracy fix, and it is not a CI step while the CI freeze holds.

## Guards: pin the agreement, not the copy
A pinned string (`src.includes('some prose')`) is the right tool when the string is **a claim that must be true** — `HUD CHAS 2018-2022` in a vintage disclosure, `null` in an absence rule. It is the wrong tool for **copy whose wording is a choice**: pinning it freezes the choice and says nothing about whether it still agrees with anything else. That is how `Start a Housing Market Study` survived on the homepage one click away from a page calling the same thing a Housing Needs Assessment, both files green (#1742), and how three copy edits requested on 2026-09-22 were each held by a guard asserting the previous sentence (#1746).

**Rule for every new or touched guard that pins user-facing copy: it must also name what that copy has to agree with**, and assert that instead — the data file the number is rendered from, the other card that must not contradict it, the page a link opens, the count the rest of the site advertises. Reference implementations: `test/homepage-job-routing.test.js` (the hero CTA's noun phrase must be used by `select-jurisdiction.html`), `test/public-facing-numbers.test.js` (every geography count on the site must equal `ranking-index.json`'s row count), and the AMI-card block of `test/homepage-claims.test.js` (the AMI figure shown must equal `data/co_ami_gap_by_county.json`'s `statewide.ami_4person`; the ≤60% card must say it contains the ≤30% group because the data's tiers are cumulative). Reword both sides together — green. Reword one — that one fails.

Two habits that go with it. **Non-vacuity goes on the scan, not the defect**: assert that the scan found something to check, never that a particular defect-shaped fixture is present. **Sabotage-test both ways and prove the mutation applied**: a rewording must stay green and a broken claim must fail, and each mutation must be shown to have changed the file — a mutation that silently never applied is indistinguishable from a guard that missed. There is no sweep of the ~590 existing pinned strings (most are correct claims); apply this to guards you write or touch.

## An unmeasurable quantity is `null`, never `0`

A zero and an unknown are indistinguishable once rendered, so nothing downstream
can catch the difference. This has now produced five defects in this repo
([#1480](https://github.com/pggLLC/Housing-Analytics/issues/1480)): a `0`-household
AMI band, `$0` / `-$320,000` equity, an absent Prop 123 commitment, a flat chart
line for a dead FRED series, and — most recently — `$0` resale price and owner
equity on the HNA ownership panel for **53 of 482 Colorado places** (#1531).

**`Number(null) === 0`, and `0` is finite.** That is the whole bug. A
language-level coercion turns "no data" into a real quantity that then passes
every `Number.isFinite()` check downstream and lands in front of a user as a
number they will act on.

- Do **not** apply `Number()` / `parseFloat()` / `num()` to a possibly-null value
  that then feeds arithmetic or a renderer. Guard the absence first and return
  `null`.
- Guard `<= 0`, not `< 0`, wherever zero is not a meaningful value. A purchase
  price, home value, or rent of exactly `0` means unknown, not free.
- Carry the *reason* with the data, not a label duplicated per renderer. The house
  pattern already exists — `priceUnavailableReason`, `climateUnavailableReason`,
  `demandUnavailableReason`, `hazmatUnavailableReason`, `unavailableReason`,
  `rejectedSameNameRecord`. Follow it.
- Fixing the renderer is not enough. #1478 correctly made `fmtMoney()` return
  `Value unavailable` for `null`, and the bug still shipped, because the coercion
  happened two layers upstream and the renderer never saw a `null`. Fix it where
  the value is *resolved*, and check every layer between there and the screen —
  #1531 needed three.
- A neutral default is the same defect wearing a different number. `scoreMap[x] || 50`
  scores an unrecognised category as average; `|| 60` scores an unknown hazard
  level as better than moderate. Prefer excluding the component and disclosing why.
- `npm run test:absence-static-guard` enforces the mechanically decidable forms; every safe match needs an exact allowlist entry with a durable reason.

**The broader class is not fully caught by tests, linters, or CodeQL.** The static
guard above covers three narrow forms; other instances still require a pinned
absent-case test. Prefer a repro you can run in one command over an assertion you
can only read.

## Who does what
`Claude` plans and verifies, `Codex` implements and self-comments, the owner decides. Three clarifications, 2026-08-19 and 2026-08-20:

- **Copilot has authored merged implementation PRs** (#1366, #1373, #1374, #1376–#1379, #1411). Those were drift, not a change of lane. Implementation still goes to Codex unless the owner says otherwise.
- **Copilot has never reviewed anything here.** The earlier "Copilot reviews Codex PRs" line described an arrangement that was not occurring — checked against the last 25 merged PRs, where the only reviewing bot is `chatgpt-codex-connector[bot]`. A documented process nobody performs is worse than no process: it invites the assumption that a PR was independently checked when it was not.
- **When Codex is unavailable, the owner may hand implementation to Claude** (first done 2026-10-06, while Codex was out of credit: #2093, #2102). That is an exception the owner grants per package, not a new lane. A PR Claude both wrote and checked must say **self-reviewed** in its description, and must carry the same proofs asked of Codex: sabotage both ways, the full `test:ci`, and real-browser checks for any page change. `chatgpt-codex-connector[bot]` posting that it is out of usage means no automated review happened.
- **Review and verification are different jobs.** Reviewing a diff catches code defects. It does not catch a check that never ran, a green test that asserts nothing, or a broken `main` — those need someone running things and reading CI output. Do not treat an approving review as evidence the change was verified.
