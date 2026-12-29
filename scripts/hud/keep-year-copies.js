'use strict';
/**
 * Keeps a copy of each HUD designation file named for the year it holds:
 * data/qct-colorado-<year>.json and data/dda-colorado-<year>.json.
 *
 * data/qct-colorado.json and data/dda-colorado.json hold the designations in
 * effect now; the January run of cache-hud-gis-data.yml replaces them with the
 * new year's. A deal's credit year can differ from the calendar year (a 2027
 * credit year is chosen in December 2026; a 2026 allocation is still worked on
 * in 2027), so the quick estimate reads the file for its credit year. HUD's
 * coming-year lists apply only after December 31 (91 FR 63573, section VII.A).
 *
 * Run after the overlays are fetched and normalized. It writes a year file only
 * when its content differs, and never removes one: an earlier year stays for the
 * deals that use it.
 *
 *   node scripts/hud/keep-year-copies.js          write
 *   node scripts/hud/keep-year-copies.js --check  fail if a copy is missing or differs
 */
const fs = require('fs');
const path = require('path');
const { cachedDesignationYear } = require('./designation-year.js');

const ROOT = path.resolve(__dirname, '..', '..');
const KINDS = ['qct', 'dda'];

function yearCopy(kind, root = ROOT) {
  const main = path.join(root, 'data', `${kind}-colorado.json`);
  const doc = JSON.parse(fs.readFileSync(main, 'utf8'));
  const year = cachedDesignationYear(doc);
  if (!Number.isInteger(year)) throw new Error(`${main}: no designation year`);
  const body = JSON.stringify({ ...doc, designationYear: year });
  return { year, file: path.join(root, 'data', `${kind}-colorado-${year}.json`), body };
}

if (require.main === module) {
  const check = process.argv.includes('--check');
  let bad = 0;
  for (const kind of KINDS) {
    const { year, file, body } = yearCopy(kind);
    const now = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    const same = now !== null && JSON.stringify(JSON.parse(now).features) === JSON.stringify(JSON.parse(body).features);
    if (same) { console.log(`${path.relative(ROOT, file)}: up to date (${year})`); continue; }
    if (check) { console.error(`${path.relative(ROOT, file)} is missing or differs from data/${kind}-colorado.json`); bad++; continue; }
    fs.writeFileSync(file, body);
    console.log(`wrote ${path.relative(ROOT, file)} (${year} designations)`);
  }
  if (bad) process.exit(1);
}

module.exports = { yearCopy, KINDS };
