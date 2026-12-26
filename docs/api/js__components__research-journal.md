# `js/components/research-journal.js`

js/components/research-journal.js
A dated journal for a research brief or research article (paul, 29 Nov 2026: "follow the topic,
understand who is involved, what new information is available ... keep a journal of the information
so someone can use it to justify a strategy, direction ... or determine where to find out more").

Reads data/research-journal.json (one record per brief or page, keyed by id) and renders, inside any
element carrying data-journal-id:
  - when the topic was last checked and when it is next due (a warning once the date is near or past);
  - the journal: dated entries, newest first, each with what changed, the source's own words, a link
    and the date it was read; a recheck that found nothing new is logged too;
  - who is involved (organizations only: named people stay on member pages);
  - where to find out more and what to watch;
  - open questions.
A page with no record, or a file that fails to load, shows nothing: the journal is never invented.
scripts/audit/policy-review-reminders.mjs reads the same file, so a record coming due opens a recheck
issue; test/research-journal.test.mjs holds every record to its rules.

## Symbols

### `reviewState(record, today)`

'current' | 'due' | 'overdue' | 'unknown', from review_by against today (Denver).

### `sortedEntries(record)`

Entries newest first; entries without a valid date are dropped, never shown undated.

### `render(mount, record, options)`

Render one record into mount. Returns true when something was drawn.

### `mount(node, options)`

Fill one mount from the data file. Resolves to true when a journal was drawn.
