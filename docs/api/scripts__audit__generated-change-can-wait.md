# `scripts/audit/generated-change-can-wait.mjs`

Can the post-merge regeneration wait for the daily run?

archive-audit-post-merge.yml regenerates the working paper, the manifests
and the generated docs after every merge to main. Most of what that changes
moves on nearly every commit, whatever the commit was: the commit count and
hash, line counts, file sizes in the generated docs, and the generated_at /
mtime stamps. Committing that after every merge made about a third of main's
history "Automated quarantine, audit, and documentation after merge", and
each of those commits dispatched one more Pages deploy.

Some of what it regenerates must land right away, because the two-hourly
ci-checks run on main verifies it as committed without regenerating it: the
README/AGENTS.md inventory line, the data manifests' entries for data files,
every gated figure in the working paper, js/data-source-inventory.js. Those
still commit after the merge, exactly as before.

This decides, for the changes staged in the index, whether ALL of them are
of the first kind. If so the push-triggered run does not commit and the
daily scheduled run carries them. Anything this file does not positively
recognise as able to wait counts as needing a commit, so the failure mode is
"commits as before".

Can wait:
  - data/paper/figures.json: the paths the generator lists in `volatile`
    (repository history, line counts, test-file count) and the commit stamps
  - data/paper/model-parameters.json: its commit stamp
  - data/audit/quarantine-candidates.json: its generated_at
  - data/_manifest.json, data/manifest.json: generated stamps, mtimes, the
    total size, and the sizes of the files this job itself generates
  - UNCHECKED_DOCS: generated for people; no test or workflow reads them
  - working-paper.html, methods.html: only if putting the committed
    figures back into the regenerated page gives the committed page exactly

  node scripts/audit/generated-change-can-wait.mjs
    exit 0  every staged change can wait (do not commit now)
    exit 1  something must land now, or nothing is staged (commit as usual)
    exit 2  could not decide (treat as must land)

## Symbols

### `SELF_GENERATED`

Files this job writes itself; their sizes in the manifests follow from their content.

### `UNCHECKED_DOCS`

Docs scripts/sync-docs.mjs writes for people to read. No test and no
workflow other than the two that regenerate them reads them, so they may
lag main by up to a day. test/generated-change-can-wait.test.mjs fails if a
check starts reading one; take it off this list then.

### `deletePath(obj, dotted)`

Delete "a.b.c" from obj, if present.

### `dropStamps(node)`

Remove the commit stamps wherever they sit.

### `reinject(stagedHtml, committedFiguresText)`

Put the committed figures back into a regenerated page, with the real injector.

### `mustLand(file, before, after, ctx = {})`

Why must the change from `before` to `after` in `file` land now?
Returns null when it can wait, or a short reason when it cannot.
`ctx.figuresBefore` is the committed data/paper/figures.json text, which the
page check needs.

### `parseNameStatus(raw)`

Parse `git diff --name-status -z` output into [{ status, file }].
