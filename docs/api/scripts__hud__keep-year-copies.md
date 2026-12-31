# `scripts/hud/keep-year-copies.js`

## Symbols

### `fs`

Keeps a copy of each HUD designation file named for the year it holds:
data/qct-colorado-<year>.json and data/dda-colorado-<year>.json.

data/qct-colorado.json and data/dda-colorado.json hold the designations in
effect now; the January run of cache-hud-gis-data.yml replaces them with the
new year's. A deal's credit year can differ from the calendar year (a 2027
credit year is chosen in December 2026; a 2026 allocation is still worked on
in 2027), so the quick estimate reads the file for its credit year. HUD's
coming-year lists apply only after December 31 (91 FR 63573, section VII.A).

Run after the overlays are fetched and normalized. It writes a year file only
when its content differs, and never removes one: an earlier year stays for the
deals that use it.

  node scripts/hud/keep-year-copies.js          write
  node scripts/hud/keep-year-copies.js --check  fail if a copy is missing or differs
