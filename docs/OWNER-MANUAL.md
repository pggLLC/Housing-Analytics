# Owner's manual: keeping cohoanalytics.com running

For the owner, in plain steps you can follow without Claude or any other assistant
(self-updating plan, stop 6; paul 28 Dec 2026, "do the self-updating plan with the
fixes"). The member site has its own manual in the private coho-backend repository,
`docs/OWNER-MANUAL.md`.

## Where to look first

Open the issue titled **"🩺 [site-health] Site health inbox"** on GitHub (Issues tab).
A job rewrites it every morning. It lists everything that needs a person, and only
that:

- scheduled jobs whose last run failed, was cancelled or timed out;
- open failure trackers;
- open Codex findings and funding round alerts;
- pull requests idle for more than 3 days;
- whether the live site is behind main.

Each Monday it adds a comment, which GitHub emails you. If that comment says "all
clear", there is nothing to do this week. If no Monday comment arrives, the inbox job
itself has stopped: open Actions, then "Site Health Inbox", and read the last run.

## What runs by itself

| What | How often | Where it shows |
|---|---|---|
| About 75 scheduled jobs fetch data, check links and audit pages | daily to yearly | Actions tab; failures in the health inbox |
| Data bots commit new data straight to main | when a fetch finds new data | commits by github-actions[bot] |
| The public site redeploys | on every change to main | Actions, then "Deploy to GitHub Pages"; `https://cohoanalytics.com/version.json` names the commit |
| The Pages deploy watchdog | hourly | opens an issue if the live site stops matching main |

A data job checks its own result before it commits (`scripts/audit/feed-guard.json`).
If a fetch got nothing, or lost more rows than its rule allows, the job fails and the
site keeps the last good data. A red data job never puts empty data on the site.

## Deploy

- **Normal deploy:** merge a pull request into main. The "Deploy to GitHub Pages" workflow publishes
  the site in about 5 to 15 minutes. Check `version.json` on the live site: its
  `commit` should match the top commit on main, or one just before it.
- **Undo a bad change:** open the merged pull request on GitHub and press "Revert".
  Merge the revert pull request it opens. That deploys the site as it was.
- **Deploy says "Found 0 artifact(s)":** that is GitHub's listing lag. Run "Deploy to GitHub Pages"
  once by hand (Actions, that workflow, "Run workflow" on main). Don't press "Re-run" on the
  failed run.
- **Changes to the deploy workflow itself** (`.github/workflows/deploy.yml`,
  `pages-deploy-watchdog.yml`) need your own review, every time.

## Refresh data by hand

1. Open Actions on GitHub and pick the job (the list below names the usual ones).
2. Press "Run workflow" and pick the `main` branch.
3. Wait for the green tick. A data job that finds new data commits it, and the site
   redeploys on its own.

| Data | Job | Usual schedule |
|---|---|---|
| Interest rates and economic series | Fetch FRED Data | daily |
| Housing news on the home page | Daily Housing News Update | daily |
| Census ACS, the town and county housing needs figures | Fetch Census ACS Data, then Build HNA Data Cache | Saturdays |
| Tax credit properties | Fetch CHFA LIHTC Data | Sundays |
| Building permits | Fetch Census Monthly Building Permits | 1st and 16th |
| Fair market rents and income limits | Fetch HUD FMR + Income Limits | 5th of the month |
| Market rents | Fetch CO Market Rents | 20th of the month |
| Town household counts | Fetch DOLA Town Household Population | 4th of the month |
| Everything at once | Run All Data Workflows | by hand only |

GitHub starts scheduled jobs late, often by about three hours, so a job set for 5 am
may run near 8 am. Two sources can't be fetched by a robot at all: HUD CHAS (see
`docs/runbooks/chas-manual-refresh.md`) and some state pages (colorado.gov, CHFA,
OEDIT) that show a human check. Those need a person with a browser.

## Fix a red job

1. Open the job's line in the health inbox and click "run".
2. Open the failed step and read its last 20 lines. Lines that start with `::error` say
   what went wrong.
3. Match it to one of the usual causes:

| What the error says | What it means | What to do |
|---|---|---|
| HTTP 403, 429, 503, "refused", "timed out" | The source blocked or was down | Wait a day. If it fails 3 days running, the source may block robots now: it needs a person or a code change. |
| `feed-guard:` ... "is 0" or "fell from" | The fetch got nothing or lost rows; nothing was committed | Open the source page. If the source really dropped rows, the rule in `scripts/audit/feed-guard.json` needs changing, which is a code change. Otherwise wait for the next run. |
| A schema, column or "KeyError" message | The source changed its file layout | Code change needed. |
| "rebase", "conflict", "rejected" on push | Main changed while the job ran | Run the job again by hand. |
| Grey "cancelled" after a long run | It hit its time limit | Run it again by hand. If it happens twice, the time limit or the job needs changing. |

4. After a fix, the next green run clears the line from the inbox the following morning.

## Pull requests and merges

- Nothing reaches the site except through a pull request merged into main, or a data
  bot's commit.
- Wording, layout and menu changes may merge on green checks. Anything with a figure,
  a calculator, member content or a retired method needs your own "merge".
- Before you merge, the checks list should show "CI Checks — Critical Artifacts & Pages" and "Nothing lost (redesign gate)" green on
  the latest commit. "Mergeable" alone does not mean the checks ran.
- Don't merge while "Build HNA Data Cache" is running (Saturdays): its data commit
  would conflict.

## If Claude is unavailable

Everything in "What runs by itself" keeps going. These stop:

- merging waiting pull requests (do it yourself, as above);
- the Sunday news digest and its email;
- the Monday stale-content sweep and Codex review asks;
- moving lab pages onto the site;
- the hourly member sign-ins report restart, when GitHub skips its schedule.

Each week, by hand: read the Monday health inbox comment, fix or rerun what it lists,
and merge only what you have read.
