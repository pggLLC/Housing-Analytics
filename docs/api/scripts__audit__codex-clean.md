# `scripts/audit/codex-clean.mjs`

## Symbols

### `UPDATE_LOGINS`

A generated update PR: opened by the Actions token or the update app, from an automation/ branch.

### `knownShas(name, ev)`

Head SHAs the event itself names, by PR number, so a failed PR read can still mark
that head (Codex, #3580: a workflow_run can list several PRs, each with its head).

### `behindByOf(compared)`

The compare API's behind_by, only when it is a genuine nonnegative integer;
otherwise null, which the caller treats as "could not compare" (Codex, #3566
follow-up: a null response, or a missing, null, empty, boolean, negative or
fractional value, must never read as "fresh").

### `codexState(comments)`

The Codex review state Codex keeps in its summary comment, or null.

### `namedPrs(text, repo)`

PR numbers an issue's title or body names ("#3536" or a pulls URL).

### `judge({ files, headSha, state, openThreads, issues, behindBy = 0 })`

Decide the status from what GitHub says about one PR.
{ files, headSha, state (codexState), openThreads (unresolved Codex threads), issues (open codex-review issues naming it),
  behindBy (for a generated update PR: commits on main the candidate lacks) }

### `prsForEvent(name, ev, repo)`

Which PRs this event is about.

### `judgeOne(gh, repo, n, sweep, knownSha)`

Judges one PR and writes its status. knownSha is the head the caller already
read (the sweep's PR list, a bot branch's PR, a workflow_run's commit).
Any failure to judge writes "error" on the head when one is known, before
rethrowing, so a read that fails never leaves an earlier green status
standing (Codex, #3566 follow-up). Only a failure to read the PR itself with
no head from the caller writes nothing; the run still fails.

### `judgeAll(gh, repo, numbers, sweep = false, judge1 = judgeOne, shas = {})`

Judges each PR; one PR's error (a file or page limit) must not stop the rest (Codex, #3543).

### `queuedPr(headRef)`

The PR a merge-queue ref is for: gh-readonly-queue/<base>/pr-<N>-<sha>.

### `judgeMergeGroup(gh, repo, mg)`

Merge queue: judge the queued PR afresh (never copy its earlier status) and, for an
update PR, require it to be built on the exact commit the queue merges onto
(merge_group.base_sha). The verdict goes on the queue commit; anything but a
success, or a failed read, fails it (Codex, #3580).
