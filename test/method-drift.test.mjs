/**
 * Methods drift check (scripts/audit/method-drift/check.mjs, rules.json). Research pages, papers and briefs must not
 * describe a method COHO has retired or name an older data release than the site uses, and a journal record that
 * relies on a Methods section falls due when that section changes. Each rule is proved to fire on planted text.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadRules, textOf, findIn, scan, dueRecords, sectionChanges, surfaceFiles, GRACE_DAYS } from '../scripts/audit/method-drift/check.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RULES = loadRules();
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver' }).format(new Date());

test('no research page, paper or brief describes a retired method or an old data year, and no record is due', () => {
  const found = scan(ROOT, { today });
  assert.deepEqual(found.map((f) => `${f.kind} [${f.rule}] ${f.file}: ${f.snippet}`), []);
});

test('the scan reads the pages that carry research text', () => {
  const files = surfaceFiles(ROOT, RULES);
  for (const f of ['methods.html', 'working-paper.html', 'apa-white-paper.html', 'data/policy_briefs_curated.json']) {
    assert.ok(files.includes(f), `${f} is not scanned`);
  }
});

test('every rule is well formed', () => {
  for (const r of RULES.retired_phrases) {
    assert.match(r.id, /^[a-z0-9-]+$/);
    assert.match(r.retired, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(r.now && r.now.length > 20, `${r.id}: say what replaced it`);
    assert.ok(r.patterns.length > 0);
    for (const p of r.patterns) new RegExp(p, 'i');
  }
  for (const a of RULES.allow || []) {
    assert.ok(a.why && a.why.length > 10, `${a.file}: an allowed hit needs its reason`);
    assert.ok(fs.existsSync(path.join(ROOT, a.file)), `${a.file}: allowed file is gone`);
  }
});

test('each retired phrase fires on planted text', () => {
  const planted = {
    'town-split-household-share': 'for example by each town’s share of jobs where COHO splits by households.',
    'town-split-half-household-half-growth': 'where COHO splits half by its share of households and half by its share of household growth since 2010.',
    'renter-split-recent-movers': 'The renter share of growth comes from recent movers in the county.',
    'growth-migration-presets': 'The scenario presets are scenarios, not forecasts.',
    'flat-start-cost': 'The quick estimate starts at $20,000,000 for any deal.',
  };
  for (const r of RULES.retired_phrases) {
    assert.ok(planted[r.id], `add planted text for ${r.id}`);
    const hits = findIn('x.html', planted[r.id], RULES);
    assert.ok(hits.some((h) => h.rule === r.id), `${r.id} did not fire`);
  }
});

test('an older CHAS release fires; the current one, a dated note and an allowed line do not', () => {
  const current = { 'hud-chas': [2019, 2023] };
  assert.equal(findIn('x.html', 'HUD CHAS 2018–2022 counts renters by income.', RULES, current).length, 1);
  assert.equal(findIn('x.html', 'HUD CHAS 2019–2023 counts renters by income.', RULES, current).length, 0);
  for (const t of ['HUD CHAS 2018 TO 2022 counts renters.', 'HUD Chas 2018-22 counts renters.', 'hud chas 2018 to 2022.']) {
    assert.equal(findIn('x.html', t, RULES, current).length, 1, `missed: ${t}`);
  }
  for (const d of RULES.dated_notes || []) {
    assert.equal(findIn(d.file, 'HUD CHAS 2018–2022; scenario presets', RULES, current).length, 0);
  }
});

test('the current blended town split, worded several ways, is not retired wording', () => {
  for (const t of ['COHO splits by households and household growth since 2010, half each.',
    'COHO splits by households, half by share and half by growth.', 'COHO splits by households plus household growth.']) {
    assert.equal(findIn('x.html', t, RULES).length, 0, `false hit: ${t}`);
  }
  assert.equal(findIn('x.html', 'by each town’s share of jobs where COHO splits by households.', RULES).length, 1);
});

test('a retirement moves section 16 and the sections it names; one that names none is a finding', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drift-ret-'));
  fs.mkdirSync(path.join(dir, 'scripts/paper'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'scripts/audit/nothing-lost'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'data'));
  fs.writeFileSync(path.join(dir, 'scripts/paper/methods-spec-sources.json'), JSON.stringify({ sections: [
    { section: 'm-quick-cost', reviewed: '2026-12-28' }, { section: 'm-retired', reviewed: '2026-12-27' }] }));
  fs.writeFileSync(path.join(dir, 'scripts/audit/nothing-lost/retired-methods.json'), JSON.stringify({ methods: [
    { id: 'flat-start', retired: '2027-01-01' }, { id: 'orphan', retired: '2027-01-02' }] }));
  fs.writeFileSync(path.join(dir, 'data/research-journal.json'), JSON.stringify({ entries: [
    { id: 'calc', last_verified: '2026-12-28', depends_on_methods: ['m-quick-cost'] }] }));
  const rules = { ...RULES, retired_sections: { 'flat-start': ['m-quick-cost'] } };
  const ch = sectionChanges(dir, rules);
  assert.equal(ch['m-quick-cost'], '2027-01-01');
  assert.equal(ch['m-retired'], '2027-01-02');
  const found = dueRecords(dir, '2027-02-01', 'data/research-journal.json', rules);
  assert.deepEqual(found.map((f) => f.rule).sort(), ['m-quick-cost', 'unmapped-retirement']);
});

test('Methods section 16 may name retired methods; the rest of the page may not', () => {
  const html = '<p>Our method.</p><section aria-labelledby="m-retired"><h2 id="m-retired">Retired</h2><p>The scenario presets were retired.</p></section>';
  assert.equal(findIn('methods.html', textOf('methods.html', html), RULES).length, 0);
  assert.equal(findIn('methods.html', textOf('methods.html', html + '<p>See the scenario presets.</p>'), RULES).length, 1);
});

test('a record falls due when a Methods section it relies on changes after its last check', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drift-'));
  for (const f of ['scripts/paper/methods-spec-sources.json', 'scripts/audit/nothing-lost/retired-methods.json']) {
    fs.mkdirSync(path.join(dir, path.dirname(f)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, f), path.join(dir, f));
  }
  const changed = sectionChanges(ROOT)['m-need-demand'];
  assert.ok(changed, 'm-need-demand has a reviewed date');
  const journal = { entries: [
    { id: 'old', last_verified: '2020-01-01', depends_on_methods: ['m-need-demand'] },
    { id: 'fresh', last_verified: changed, depends_on_methods: ['m-need-demand'] },
    { id: 'typo', last_verified: changed, depends_on_methods: ['m-nope'] },
  ] };
  fs.mkdirSync(path.join(dir, 'data'));
  fs.writeFileSync(path.join(dir, 'data/research-journal.json'), JSON.stringify(journal));
  const later = new Date(`${changed}T12:00:00Z`); later.setUTCDate(later.getUTCDate() + GRACE_DAYS + 1);
  const ids = dueRecords(dir, later.toISOString().slice(0, 10)).map((f) => f.snippet.split(/[ :]/)[0]);
  assert.deepEqual(ids.sort(), ['old', 'typo']);
  assert.deepEqual(dueRecords(dir, changed).map((f) => f.rule), ['unknown-section'], 'inside the grace days only the typo shows');
});

test('the records that rely on Methods name real sections', () => {
  const journal = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/research-journal.json'), 'utf8'));
  const changes = sectionChanges(ROOT);
  const deps = journal.entries.filter((e) => e.depends_on_methods);
  assert.ok(deps.length >= 4);
  for (const e of deps) for (const s of e.depends_on_methods) assert.ok(changes[s], `${e.id}: no Methods section ${s}`);
});
