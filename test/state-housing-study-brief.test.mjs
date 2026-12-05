/**
 * "What Colorado's first statewide housing study found" is pinned to its sources, not to its wording:
 * every dollar, percent or count in its prose and tables sits in a recorded quote from the state report
 * (Colorado Housing Needs Assessment: Statewide Analysis, Nov 2026), except the one HUD CHAS figure,
 * which must equal COHO's own statewide file. It stays Colorado-only (no national comparisons) and
 * has a research journal record so the weekly sweep re-checks it.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const json = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const FEED = json('data/policy_briefs_curated.json');
const CHAS = json('data/hna/chas_affordable_available.json');
const JOURNAL = json('data/research-journal.json');
const ID = 'co-state-housing-study-2026';
const HNA = 'https://drive.google.com/uc?export=download&id=1T9pIRab6usCUyPfg7C3n-D9YSDTD3IS4';
const brief = FEED.briefs.find((b) => b.id === ID);
const squash = (t) => String(t).replace(/\s+/g, ' ').trim();
const fmt = (n) => Number(n).toLocaleString('en-US');

test('the brief is curated, source-reviewed and cites the state report', () => {
  assert.ok(brief, `curated feed has no ${ID}`);
  assert.equal(brief.is_curated, true);
  assert.equal(brief.source_reviewed, true);
  assert.equal(FEED.meta.brief_count, FEED.briefs.length);
  assert.ok(fs.existsSync(path.join(ROOT, brief.related_data)), 'related data file must exist');
  assert.ok(brief.articles.some((a) => a.link === HNA), 'the state report must be a cited source');
  const cited = new Set(brief.articles.map((a) => a.link));
  for (const q of brief.source_quotes) assert.ok(cited.has(q.link), `quote from an uncited source: ${q.link}`);
});

const CHAS_SHORT = CHAS.statewide.tiers['30'].homes_short;

function parts() {
  const out = [brief.title, brief.takeaway, brief.summary, brief.implications];
  for (const s of brief.sections) {
    out.push(s.heading, ...(s.paragraphs || []), ...(s.items || []));
    if (s.table) {
      const page = s.table.columns.indexOf('Report page');
      out.push(s.table.caption, ...s.table.columns);
      for (const row of s.table.rows) out.push(...row.filter((_, i) => i !== page));
    }
  }
  return squash(out.join(' '));
}
const FIGURE = /\$\d[\d,]*|\d+(?:\.\d+)?%|\b\d{1,3}(?:,\d{3})+\b|\b(?!(?:19|20)\d{2}\b)[1-9]\d+\b/g;

test('every figure sits in a recorded quote from the state report (the CHAS count excepted, pinned below)', () => {
  const quoted = squash(brief.source_quotes.map((q) => q.quote).join(' '));
  const text = parts().replace(/\bSB\d{2}-\d+\b/g, '').split(fmt(CHAS_SHORT)).join(' ');
  const figures = text.match(FIGURE) || [];
  assert.ok(figures.length >= 30, `the scan found only ${figures.length} figures`);
  for (const f of figures) assert.ok(quoted.includes(f), `${f} is in the brief but in no source quote`);
});

test('the HUD CHAS shortfall is COHO\'s statewide file value', () => {
  const item = brief.sections.find((s) => s.id === 'what-coho-adds').items.join(' ');
  assert.ok(item.includes(fmt(CHAS_SHORT)), `brief must state ${fmt(CHAS_SHORT)} from chas_affordable_available.json`);
  assert.match(item, new RegExp(`HUD CHAS ${CHAS.meta.vintage.replace('-', ' to ')}`));
});

test('renters and owners are side by side, and the 30,600 headline carries its footnote', () => {
  const t = brief.sections.find((s) => s.id === 'renters-owners').table;
  assert.deepEqual(t.columns.slice(1, 3), ['Renters', 'Owners']);
  const many = brief.sections.find((s) => s.id === 'how-many').paragraphs.join(' ');
  assert.match(many, /30,600[^.]*\.[^.]*17,600/);
  assert.match(many, /106,000/);
  // Codex P1 on #3209: the headline reconciles from the stated parts (Table 12 + Table 11 - the Region III surplus).
  const n = (s) => Number(s.replace(/,/g, ''));
  assert.match(many, /9,245/);
  assert.ok(Math.abs((n('314,350') + n('9,245') - n('17,600')) / 10 - n('30,600')) < 50, 'the stated parts must add up to 30,600 a year');
});

test('Colorado only: no national comparisons', () => {
  assert.doesNotMatch(parts(), /national|nationwide|U\.S\. average|other states/i);
});

test('the research journal tracks the brief', () => {
  const rec = JOURNAL.entries.find((r) => r.id === ID);
  assert.ok(rec, 'no research journal record');
  assert.equal(rec.type, 'brief');
  assert.equal(rec.page, `research-brief.html?id=${ID}`);
});
