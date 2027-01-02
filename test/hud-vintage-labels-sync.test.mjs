// Every hard-coded HUD vintage label agrees with the data it describes, and
// a new vintage in the data rewrites all of them (scripts/sync-hud-vintage-labels.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RULES, EXPIRING_NOTES, plan, readVintages, memberCodeElsewhere, filesToStage } from '../scripts/sync-hud-vintage-labels.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Member-only files moved to coho-backend (8 Dec 2026): a rule or case on files not here runs in the member build.
const here = (rel) => { const p = path.join(ROOT, rel); return !memberCodeElsewhere(fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null); };
const rulesHere = RULES.map((r, i) => [r, i]).filter(([r]) => r.files.some(here));

test('every label names the vintage of the data it describes', () => {
  const vintages = readVintages();
  for (const [k, v] of Object.entries(vintages)) assert.ok(Number.isInteger(v), `${k} vintage readable from data`);
  const { matches, mismatches } = plan(vintages);
  // Non-vacuous: plan() throws if any rule matches nothing in any of its files.
  assert.ok(matches >= rulesHere.reduce((n, [r]) => n + r.files.filter(here).length, 0), `${matches} labels scanned`);
  assert.deepEqual(mismatches, [], 'run node scripts/sync-hud-vintage-labels.mjs');
});

test('a new vintage rewrites every rule, and the result then agrees', () => {
  const current = readVintages();
  const next = Object.fromEntries(Object.entries(current).map(([k, v]) => [k, v + 1]));
  const { mismatches, rewrites } = plan(next);
  const rulesHit = new Set(mismatches.map((m) => m.rule));
  assert.ok(rulesHere.length > 0);
  rulesHere.forEach(([rule, i]) => assert.ok(rulesHit.has(i), `rule ${i} ${rule.pattern} rewritten`));
  const reread = (rel) => rewrites.get(rel) ?? (fs.existsSync(path.join(ROOT, rel)) ? fs.readFileSync(path.join(ROOT, rel), 'utf8') : null);
  assert.deepEqual(plan(next, reread).mismatches, [], 'rewritten text agrees with the new vintage');
});

test('a missing vintage refuses rather than guessing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hud-vintage-'));
  fs.mkdirSync(path.join(dir, 'data'));
  fs.writeFileSync(path.join(dir, 'data/hud-fmr-income-limits.json'), JSON.stringify({ meta: { income_limits_fiscal_year: 2026 } }));
  fs.writeFileSync(path.join(dir, 'data/qct-colorado.json'), JSON.stringify({ source: 'HUD ArcGIS Qualified_Census_Tracts_2026 FeatureServer' }));
  fs.writeFileSync(path.join(dir, 'data/dda-colorado.json'), JSON.stringify({ designationYear: 2026 }));
  const v = readVintages(dir);
  assert.equal(v.fmr, null);
  assert.equal(v.qct, 2026, 'falls back to the layer year in source');
  assert.throws(() => plan(v), /no fmr vintage/);
});

test('a rewrite changes only the captured year, not equal digits beside it', { skip: !here('market-analysis.html') && 'market-analysis.html is a member page now; runs in the member build' }, () => {
  const current = readVintages();
  const v = { ...current, fmr: current.fmr + 1, acs5: current.acs5 + 1 };
  // The CHFA year equals the FMR year in the label as read, so a rewrite that
  // searched the match for the year's digits would hit CHFA first.
  const rel = 'market-analysis.html';
  const label = /data-vintage="CHFA \d{4} · HUD FMR FY\d{4}"/;
  const same = `data-vintage="CHFA ${current.fmr} · HUD FMR FY${current.fmr}"`;
  const read = (f) => {
    const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
    if (f !== rel) return text;
    assert.match(text, label, 'the CHFA + FMR label exists');
    const out = text.replace(label, same);
    assert.ok(out.includes(same), 'the fixture label is in the text plan() reads');
    return out;
  };
  const { rewrites } = plan(v, read);
  assert.ok(rewrites.get(rel).includes(`data-vintage="CHFA ${current.fmr} · HUD FMR FY${v.fmr}"`), 'CHFA year kept, FMR year moved');
});

test('an ACS range label moves both ends', () => {
  const current = readVintages();
  const v = { ...current, fmr: current.fmr + 1, acs5: current.acs5 + 1 };
  const hna = plan(v).rewrites.get('housing-needs-assessment.html');
  assert.ok(hna.includes(`data-vintage="ACS ${v.acs5 - 4}–${v.acs5}"`), 'an ACS range moves both ends');
  assert.ok(!hna.includes(`data-vintage="ACS ${current.acs5 - 4}–${current.acs5}"`), 'no old ACS range left behind');
});

test('ACS and LODES vintages are read from the data files the pages show', () => {
  const v = readVintages();
  const dir = path.join(ROOT, 'data/hna/summary');
  const fiveYear = fs.readdirSync(dir).filter((f) => /^\d+\.json$/.test(f))
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).acsProfile)
    .filter((p) => p && p._acsSeries !== 'acs1')
    .map((p) => Number(p._acsYear));
  assert.equal(v.acs5, Math.max(...fiveYear), 'the 5-year label follows the 5-year summaries');
  const tract = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/market/acs_tract_metrics_co.json'), 'utf8'));
  assert.equal(v.acsTract, Number(tract.meta.vintage));
  const county = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/hna/lehd/08001.json'), 'utf8'));
  assert.equal(v.lodes, county.year);
});

test('county LODES files that disagree on a year name no vintage', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lodes-vintage-'));
  fs.mkdirSync(path.join(dir, 'data/hna/lehd'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'data/hud-fmr-income-limits.json'), JSON.stringify({ meta: {} }));
  fs.writeFileSync(path.join(dir, 'data/qct-colorado.json'), '{}');
  fs.writeFileSync(path.join(dir, 'data/dda-colorado.json'), '{}');
  fs.writeFileSync(path.join(dir, 'data/hna/lehd/08001.json'), JSON.stringify({ year: 2023 }));
  fs.writeFileSync(path.join(dir, 'data/hna/lehd/08003.json'), JSON.stringify({ year: 2022 }));
  assert.equal(readVintages(dir).lodes, null);
  fs.writeFileSync(path.join(dir, 'data/hna/lehd/08003.json'), JSON.stringify({ year: 2023 }));
  assert.equal(readVintages(dir).lodes, 2023);
  assert.equal(readVintages(dir).acs5, null, 'a missing summary is no vintage, not a guess');
});

test('a 1-year state summary does not move the 5-year labels', () => {
  // The ACS 1-year ending a year is released before the 5-year ending it, so
  // the state summary can sit a year ahead of the 5-year the pages name.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acs5-vintage-'));
  fs.mkdirSync(path.join(dir, 'data/hna/summary'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'data/hud-fmr-income-limits.json'), JSON.stringify({ meta: {} }));
  fs.writeFileSync(path.join(dir, 'data/qct-colorado.json'), '{}');
  fs.writeFileSync(path.join(dir, 'data/dda-colorado.json'), '{}');
  const write = (gid, y, s) => fs.writeFileSync(path.join(dir, `data/hna/summary/${gid}.json`),
    JSON.stringify({ acsProfile: { _acsYear: y, _acsSeries: s } }));
  write('08', 2025, 'acs1');
  write('08001', 2025, 'acs1');
  write('08003', 2024, 'acs5');
  assert.equal(readVintages(dir).acs5, 2024);
  write('08003', 2025, 'acs5');
  assert.equal(readVintages(dir).acs5, 2025);
});

test('the workflows stage only files in this repo, and every rule file that is here', () => {
  // cache-hud-gis-data passed every rule file to git add; four moved to coho-backend with the member tools, and
  // git stopped with "pathspec 'js/market-analysis.js' did not match any files" (1 Jan 2027, alert #3633).
  const staged = filesToStage();
  for (const f of staged) assert.ok(fs.existsSync(path.join(ROOT, f)), f + ' is staged but not in this repo');
  const named = [...new Set([...RULES.flatMap((r) => r.files), ...EXPIRING_NOTES.map((n) => n.file)])];
  for (const f of named) if (fs.existsSync(path.join(ROOT, f))) assert.ok(staged.includes(f), f + ' is here but not staged');
  for (const w of ['.github/workflows/cache-hud-gis-data.yml', '.github/workflows/fetch-fmr-data.yml']) {
    const y = fs.readFileSync(path.join(ROOT, w), 'utf8');
    assert.match(y, /LABEL_FILES=\$\(node scripts\/sync-hud-vintage-labels\.mjs --files\)/, w + ' stages filesToStage()');
    assert.doesNotMatch(y, /m\.RULES\.flatMap/, w + ' no longer stages every rule file');
  }
});

test('the lasting "which year\'s lists apply" rule stays when the 2027 note expires', () => {
  // Nothing lost (2 Jan 2027): dc-dda-2027 leaves once the site carries the 2027 lists, but the bond-deal and
  // 730-day rules it carried still apply (HUD notice, Federal Register 2026-20390), so dc-hud-list-year keeps them.
  const v = { ...readVintages(), qct: 2027, dda: 2027 };
  // Once the repository carries 2027 (note already gone), plan() leaves the file alone: read it as it stands.
  const calc = plan(v).rewrites.get('js/deal-calculator.js') ?? fs.readFileSync(path.join(ROOT, 'js/deal-calculator.js'), 'utf8');
  assert.doesNotMatch(calc, /id="dc-dda-2027"/, 'the 2027 note expires');
  assert.match(calc, /id="dc-hud-list-year"/, 'the lasting rule stays');
  assert.match(calc, /bonds are issued and its buildings placed in service/);
  assert.match(calc, /730 days/);
});

test('2027 lists read from the layers named 2026 keep the 2026 service names', () => {
  // 2 Jan 2027: HUD loaded its 2027 lists into Qualified_Census_Tracts_2026 and Difficult_Development_Areas_2026;
  // the _2027 layers answer HTTP 400 "Invalid URL". Labels name the list year, service URLs the layer actually read.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hud-vintage-'));
  fs.mkdirSync(path.join(dir, 'data'));
  fs.writeFileSync(path.join(dir, 'data/hud-fmr-income-limits.json'), JSON.stringify({ meta: { fiscal_year: 2027, income_limits_fiscal_year: 2026 } }));
  fs.writeFileSync(path.join(dir, 'data/qct-colorado.json'), JSON.stringify({ designationYear: 2027, source: 'HUD ArcGIS Qualified_Census_Tracts_2026 FeatureServer — services.arcgis.com' }));
  fs.writeFileSync(path.join(dir, 'data/dda-colorado.json'), JSON.stringify({ designationYear: 2027, source: 'HUD ArcGIS Difficult_Development_Areas_2026 FeatureServer — services.arcgis.com' }));
  const v = readVintages(dir);
  assert.equal(v.qct, 2027); assert.equal(v.dda, 2027);
  assert.equal(v.qctService, 2026); assert.equal(v.ddaService, 2026);
  const { rewrites } = plan({ ...readVintages(), qct: 2027, dda: 2027, qctService: 2026, ddaService: 2026 });
  const utils = rewrites.get('js/hna/hna-utils.js') ?? fs.readFileSync(path.join(ROOT, 'js/hna/hna-utils.js'), 'utf8');
  assert.match(utils, /Qualified_Census_Tracts_2026\/FeatureServer/, 'QCT service URL stays on the layer that exists');
  assert.match(utils, /Difficult_Development_Areas_2026\/FeatureServer/, 'DDA service URL stays on the layer that exists');
  assert.doesNotMatch(utils, /_2027\/FeatureServer/);
  // Once the repository already carries 2027 labels, plan() leaves the page alone: read it as it stands.
  const deep = rewrites.get('colorado-deep-dive.html') ?? fs.readFileSync(path.join(ROOT, 'colorado-deep-dive.html'), 'utf8');
  assert.ok(deep.includes(' QCT 2027</label>') && deep.includes(' DDA 2027</label>'), 'map labels name the 2027 lists');
});
