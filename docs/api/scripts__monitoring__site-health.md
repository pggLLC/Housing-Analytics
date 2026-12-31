# `scripts/monitoring/site-health.mjs`

## Symbols

### `judgeRuns(runs, now = Date.now()`

Group a workflow's recent scheduled runs (newest first) into a status line, or null if fine.

### `deployLag(compare, now = Date.now()`

How long the oldest change that should have deployed has waited, from a
GET /compare/{live}...{main} payload (commits oldest first), timed from when each
change reached main. 0 when the live
site has every deployable change. Codex (#3536): compare SHAs, and measure the
waiting change's age against now, not the gap between two commit dates.

### `exceptions(s)`

The exceptions, as plain lines a person can act on. Empty means all clear.

### `shouldComment({ mode, prev, state })`

Whether today gets a comment (which emails the assignee).

### `recentRuns({ req, repo, file, branch, now = Date.now()`

Every scheduled and manual run on the branch in the last 8 days, newest first,
paged. An hourly job makes ~170 runs a week, so one 30-run page is not a week
(Codex, #3536). When the window is empty, the latest completed run of each event.
