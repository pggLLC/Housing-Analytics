// The HUD QCT and DDA lists are kept by designation year, so a deal reads the list for its credit year
// (scripts/hud/keep-year-copies.js). Each year file holds the year its name says, the file in effect has a
// matching year copy, and the 2026 and 2027 county DDA lists are HUD's (2027: Archuleta and Chaffee in,
// San Miguel out; DDA2027NM, 91 FR 63573).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { cachedDesignationYear } = require('../scripts/hud/designation-year.js');
const { yearCopy, KINDS } = require('../scripts/hud/keep-year-copies.js');
const read = (f) => JSON.parse(readFileSync(new URL('../' + f, import.meta.url), 'utf8'));

test('each year file holds the year its name says', () => {
  const files = readdirSync(new URL('../data/', import.meta.url)).filter((f) => /^(qct|dda)-colorado-\d{4}\.json$/.test(f));
  for (const k of KINDS) for (const y of [2026, 2027]) assert.ok(files.includes(`${k}-colorado-${y}.json`), `${k} ${y} missing`);
  for (const f of files) {
    const y = Number(f.match(/(\d{4})\.json$/)[1]);
    const d = read('data/' + f);
    assert.equal(d.designationYear, y, `${f}: designationYear`);
    assert.ok(d.features.length > 0, `${f}: no features`);
  }
});

test('the list in effect has a matching year copy', () => {
  for (const k of KINDS) {
    const { year, file } = yearCopy(k);
    const main = read(`data/${k}-colorado.json`);
    assert.equal(cachedDesignationYear(main), year);
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).features, main.features, `${k}: the ${year} copy differs from the file in effect`);
  }
});

test('the county DDA lists are HUD\'s for each year', () => {
  const counties = (y) => read(`data/dda-colorado-${y}.json`).features.filter((f) => f.properties.DDA_KIND === 'county').map((f) => f.properties.GEOID).sort();
  const y26 = counties(2026), y27 = counties(2027);
  assert.ok(y26.includes('08113') && !y26.includes('08007') && !y26.includes('08015'), '2026: San Miguel in, Archuleta and Chaffee out');
  assert.ok(!y27.includes('08113') && y27.includes('08007') && y27.includes('08015'), '2027: Archuleta and Chaffee in, San Miguel out');
  assert.equal(y27.length, 11);
});
