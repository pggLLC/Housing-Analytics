#!/usr/bin/env node
// Codex review (paul, 3 Dec 2026), item 1: a rent below HUD's Fair Market Rent was called "likely achievable" and
// "clears market". FMR is a county-wide benchmark, so it cannot show what a project can charge or how rents grow.
// These checks keep the words in agreement with what is actually compared, not frozen to one phrasing:
//  - each status label in the calculator's rent check names the same benchmark its table column names (HUD FMR),
//    and none claims a market result;
//  - wherever the calculator intro or the Market Analysis rent card uses FMR as the yardstick, the same text says
//    FMR is not a market study, and nothing calls a below-FMR rent achievable.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
// The market page's rent card is member code since 8 Dec 2026; its check runs in the member build.
const here = (f) => fs.existsSync(path.join(ROOT, f));
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const strip = (s) => s.replace(/<[^>]+>/g, ' ').replace(/'\s*\+\s*'/g, '').replace(/\\'/g, "'").replace(/\s+/g, ' ');
const isFmr = (s) => /\bFMR\b|Fair Market Rent/i.test(s);
const caveated = (s) => /not (a|proof)[^.]*market study|market study[^.]*confirm|confirm[^.]*market study/i.test(s);
const claimsAchievable = (s) => /likely achievable|market-achievable|clears? (the )?market/i.test(s);

const dc = read('js/deal-calculator.js');

// The rent check's own table: the benchmark its column header names.
const table = dc.match(/<table id="dc-rent-ach-table"[\s\S]*?<\/thead>/);
ok(table, 'rent check table found');
const headers = [...table[0].matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map((m) => m[1]);
const benchCol = headers.find(isFmr);
ok(benchCol, 'the rent check table names HUD FMR in a column: ' + headers.join(' | '));

// Status labels shown in that table.
const labelsSrc = dc.match(/var statusLabel = \{([\s\S]*?)\};/);
ok(labelsSrc, 'status labels found');
const labels = [...labelsSrc[1].matchAll(/(\w+):\s*'([^']*)'/g)];
ok(labels.map((m) => m[1]).sort().join() === 'clear,concerning,misaligned,tight', 'one label per engine status');
for (const [, key, text] of labels) {
  ok(isFmr(text), `status "${key}" names the benchmark the table compares against (${benchCol}): "${text}"`);
  ok(!/\bmarket\b/i.test(text) && !claimsAchievable(text), `status "${key}" claims no market result: "${text}"`);
}

// Intro above the table, and the legend.
const fieldset = dc.match(/<!-- Rent Achievability Check -->[\s\S]*?<\/p>/);
ok(fieldset, 'rent check fieldset found');
const intro = strip(fieldset[0]);
ok(isFmr(intro) && caveated(intro), 'the rent check intro names FMR and says a market study confirms achievable rent: ' + intro.slice(0, 200));
ok(!claimsAchievable(intro), 'the rent check intro does not call a below-FMR rent achievable');
const legend = (fieldset[0].match(/<legend[^>]*>([^<]*)</) || [])[1] || '';
ok(isFmr(legend) && !/achievab/i.test(legend), 'the legend names FMR and does not promise achievability: ' + legend);

// Market Analysis rent card note.
if (here('js/components/subject-rent-comparison.js')) {
  const src = read('js/components/subject-rent-comparison.js');
  const note = strip((src.match(/'LIHTC max gross rent[\s\S]*?\$h\('strong'/) || [''])[0]);
  ok(isFmr(note), 'rent card note found and names FMR');
  ok(caveated(note), 'the rent card note says FMR is not a market study: ' + note.slice(0, 260));
  ok(!claimsAchievable(note) && !claimsAchievable(src), 'the rent card never calls a below-FMR rent achievable');
}

console.log(`fmr-benchmark-wording: ${checks} checks passed`);
