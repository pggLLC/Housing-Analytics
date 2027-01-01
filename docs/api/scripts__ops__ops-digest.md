# `scripts/ops/ops-digest.mjs`

Ops digest: replaces GitHub's one-email-per-failed-run notices with

  - a SUMMARY email three times a day (7:00 am, 12:30 pm, 6:00 pm Mountain),
    listing only failures that are still open, folded by check, with a count
    of the ones that fixed themselves; and
  - an ACTION email only when the owner has to do something (live site down,
    deploys stuck, a scheduled job failing twice in a row, the daily audit
    job failing).

Alert state lives in GitHub issues labelled `ops-alert`, one per alert key,
so an alert emails once when it opens and once more never until it clears.
If the email itself cannot be sent, the script opens an `ops-alert` issue
that @mentions the owner, so GitHub's own notification still reaches them,
and exits 1.

No address lives in this file: the recipient and sender come from the
RECIPIENT_EMAIL / EMAIL_USER / EMAIL_PASSWORD secrets the daily audit uses.

Pure functions are exported for test/ops-digest.test.mjs; main() runs only
when this file is executed directly.

## Symbols

### `latestSlot(now = new Date()`

The latest summary time at or before now, as a Date.

### `summaryDue(lastSentAt, now = new Date()`

True when a summary time has passed since the last summary, within the grace window.

### `MIN_GAP_HOURS`

Summary window: from the last summary that went out (kept in the state
issue) to now, never more than 24 hours. Returns { start, skip }: skip is
true when a summary went out less than MIN_GAP_HOURS ago, so a late cron
that fires after an on-time dispatch does not send a second copy.

### `classifyFailures({ failures, history, openPulls, defaultBranch = 'main', windowStart = null })`

Group failed runs into what still needs a look.

@param {object} p
@param {object[]} p.failures  failed runs created in the window
@param {Map<string, object[]>} p.history  key `${workflow_id}|${branch}` ->
       completed runs of that workflow on that branch, newest first
@param {object[]} p.openPulls  open PRs ({number,title,head:{ref,sha},html_url})
@param {string} p.defaultBranch
@param {Date} [p.windowStart]  failures created before it are carried in only
       while still open: they are never counted again as fixed or replaced.

### `runFromFork(run)`

A run (or PR) whose code comes from another repository.

### `runKey(run)`

History key: workflow + branch, with a fork's repository kept apart.

### `DEFAULT_CEILING_MINUTES`

Job ceilings from a workflow file: timeout-minutes per job name, and the
largest. A job with none gets GitHub's default of 360 minutes.

### `stepsRunOf(jobs)`

Steps a job really ran (finished and not skipped).

### `scheduledOutcome(run)`

'failure' | 'success' | null (not an outcome). A cancelled run counts as a
failure only when the shared monitor calls it a timeout: it ran steps AND
reached 95% of its own timeout-minutes. A run evicted from a queue (no
steps) or stopped early by hand is not an outcome. A cancelled run whose
steps were not read (no stepsRun) is not an outcome either.

### `jobOutcomes(workflowPath, jobs, ceilingOf = ceilingFor)`

Each cancelled job of a run judged on its own: its own steps, its own
start and end, and its own timeout-minutes (by job name in the workflow
file; the workflow's largest when the name isn't found, as for matrix jobs).

### `jobOutcome(workflowPath, job, ceilingOf = ceilingFor)`

One job's outcome: 'failure' | 'success' | null (skipped, evicted, stopped by hand).

### `jobCount(workflowPath)`

Workflows with more than one job may run different jobs on different crons.

### `perJobHistory(workflowPath, runsWithJobs, ceilingOf = ceilingFor)`

Per-job histories of a workflow's runs (newest first): job name -> list of
{ ...run, conclusion, outcome } holding only runs where that job really ran.
A later success of a different job never counts as this job's recovery.

### `longEnoughToTimeOut(run)`

A run shorter than 95% of its workflow's shortest job limit can't be a timeout.

### `outcomeForJobs(workflowPath, jobs, names, ceilingOf = ceilingFor)`

Judge a run only by the named jobs: 'failure' if any of them failed (or
timed out), 'success' if they ran clean, null if none of them ran.

### `withCancelDetail(gh, runs)`

Read steps and ceilings for the cancelled runs in a list (others unchanged).

### `auditJobOutcome(job, ceilingMinutes = ceilingFor(AUDIT_WORKFLOW_PATH, AUDIT_JOB_NAME)`

The audit job's outcome, with a timeout counted as a failure.

### `lastTwoOutcomes(runs)`

Newest two real outcomes of a scheduled workflow (runs newest first).

### `scheduledHoldKeys(scheduledPairs)`

Scheduled alert keys whose newest outcome is not a pass: never cleared.

### `evaluateAlerts({ site, // { ok, detail } live, // { commit, built_at } | null mainHead, // { sha, date } lastDeploy, // newest deploy.yml run on main (any status)`

Decide which ACTION alerts are true right now. Each alert:
{ key, title, what, why, todo, owner, link }

### `readState(gh)`

The state issue (closed, never notifies after creation) holds the last summary time.
