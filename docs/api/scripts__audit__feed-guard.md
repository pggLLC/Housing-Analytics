# `scripts/audit/feed-guard.mjs`

## Symbols

### `countOf(doc, spec, where)`

Count the items a rule's "keys:<path>" or "len:<path>" names, or null when it can't.

### `yearOf(v)`

The first four-digit year in a value ("2024/acs/acs5" -> 2024, 2024 -> 2024), or null.

### `valuesAt(doc, dotted)`

Values at a dotted path where a "*" segment stands for every key or item.

### `checkFeed(file, newDoc, oldDoc, rule)`

Every problem with one feed file, as plain sentences. Empty means it passes.
