/**
 * The research journal (data/research-journal.json, js/components/research-journal.js).
 * Every record is held to the journal's rules: dated entries, newest check = last_verified, a new or changed
 * fact carries the source's own words, a link and the date read; no date in the future; players are
 * organizations; each record belongs to a real brief or research article. The renderer is checked in a DOM.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const json = (file) => JSON.parse(read(file));
const require = createRequire(import.meta.url);
const Journal = require('../js/components/research-journal.js');

const DATA = json('data/research-journal.json');
const BRIEFS = json('data/policy_briefs_curated.json').briefs;
const CATALOG = json('data/insights/catalog.json').entries;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const today = Journal.todayDenver();

test('the file has its schema and a record list', () => {
  assert.equal(DATA.schema, 'research-journal/1');
  assert.ok(Array.isArray(DATA.entries) && DATA.entries.length > 0);
  const ids = DATA.entries.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length, 'one record per id');
});

for (const record of DATA.entries) {
  test(`${record.id}: belongs to a real brief or research article, with its page`, () => {
    if (record.type === 'brief') {
      const brief = BRIEFS.find((b) => b.id === record.id);
      assert.ok(brief, 'no curated brief with this id');
      assert.equal(record.page, `research-brief.html?id=${record.id}`);
    } else {
      assert.equal(record.type, 'article');
      const entry = CATALOG.find((e) => e.id === record.id);
      assert.ok(entry, 'no Research & Analysis catalog entry with this id');
      // Research articles open in the policy hub's guide view (hub/guide.js), which draws the journal there.
      assert.equal(record.page, entry.url);
    }
    assert.ok(record.title);
  });

  test(`${record.id}: dates, cadence and review date`, () => {
    assert.match(record.last_verified, ISO);
    assert.match(record.review_by, ISO);
    assert.ok(record.review_by > record.last_verified, 'review_by must follow last_verified');
    assert.ok(record.last_verified <= today, 'last_verified is in the future');
    assert.ok(Object.keys(DATA.meta.cadence).includes(record.cadence), `unknown cadence ${record.cadence}`);
    const days = { 'every 2 weeks': 14, monthly: 31, quarterly: 92 }[record.cadence];
    const gap = (Date.parse(record.review_by) - Date.parse(record.last_verified)) / 86400000;
    assert.ok(gap <= days, `review_by is ${gap} days after the check; ${record.cadence} allows ${days}`);
  });

  test(`${record.id}: every entry is dated, sourced and in order`, () => {
    assert.ok(Array.isArray(record.journal) && record.journal.length > 0);
    const dates = record.journal.map((e) => e.date);
    assert.deepEqual(dates, [...dates].sort().reverse(), 'entries must be stored newest first');
    for (const e of record.journal) {
      const where = `${record.id} ${e.date}`;
      assert.match(e.date, ISO, where);
      assert.ok(e.date <= today, `${where}: dated in the future`);
      assert.ok(Object.keys(Journal.KINDS).includes(e.kind), `${where}: unknown kind ${e.kind}`);
      assert.ok(e.text && e.text.length > 20, `${where}: says nothing`);
      assert.match(String(e.link || ''), /^https:\/\//, `${where}: needs an https source link`);
      assert.ok(e.source, `${where}: needs a source name`);
      assert.match(String(e.read || ''), ISO, `${where}: needs the date it was read`);
      assert.ok(e.read <= today, `${where}: read in the future`);
      if (e.kind !== 'recheck') {
        assert.ok(e.quote && e.quote.length > 15, `${where}: a new or changed fact needs the source's own words`);
        assert.ok(e.read >= e.date, `${where}: read before it happened`);
      }
    }
    const newestCheck = record.journal.filter((e) => e.kind === 'recheck').map((e) => e.date).sort().pop();
    assert.equal(newestCheck, record.last_verified, 'last_verified must be the newest recheck in the journal');
  });

  test(`${record.id}: players are organizations, links are https`, () => {
    for (const p of record.players || []) {
      assert.ok(p.name && p.role, 'each player needs a name and a role');
      assert.doesNotMatch(p.name, /\b(Mr|Mrs|Ms|Dr)\.?\s/, 'named people stay on member pages');
      if (p.link) assert.match(p.link, /^https:\/\//);
    }
    for (const w of record.watch || []) {
      assert.ok(w.what && w.status);
      if (w.link) assert.match(w.link, /^https:\/\//);
    }
    assert.ok((record.open_questions || []).every((q) => typeof q === 'string' && q.endsWith('.')));
  });
}

test('the reminder script reads the journal, so a record coming due opens a recheck issue', async () => {
  const { FILES } = await import('../scripts/audit/policy-review-reminders.mjs');
  assert.ok(FILES.some((f) => f.file === 'data/research-journal.json' && f.key === 'entries'));
});

test('the HB26-1065 brief agrees with its journal: CHFA adopted the Transit Zone plan on 19 November 2026', () => {
  const brief = BRIEFS.find((b) => b.id === 'hb26-1065-thiz-qap-2026');
  const record = DATA.entries.find((r) => r.id === brief.id);
  assert.ok(record.journal.some((e) => e.date === '2026-11-19' && /adopted/.test(e.quote)));
  assert.match(brief.summary, /adopted the separate 2027 TZ Credit Allocation Plan on November 19, 2026/);
  assert.doesNotMatch(brief.summary + brief.implications, /not final until adopted|until .*CHFA adopts its TZ/i);
});

function dom() {
  const window = new JSDOM('<!doctype html><html><head></head><body><section id="m" data-journal-id="x" data-journal-manual hidden></section></body></html>',
    { url: 'https://cohoanalytics.com/research-brief.html?id=x' }).window;
  return { window, mount: window.document.getElementById('m') };
}

const SAMPLE = {
  id: 'x', last_verified: '2026-11-29', review_by: '2026-12-13', cadence: 'every 2 weeks',
  journal: [
    { date: '2026-10-01', kind: 'new', text: 'An older fact that a source published.', quote: 'Old words.', source: 'Agency', link: 'https://example.gov/a', read: '2026-10-02' },
    { date: '2026-11-29', kind: 'recheck', text: 'Nothing new found on the agency page.', source: 'Agency', link: 'https://example.gov/', read: '2026-11-29' },
    { date: 'not a date', kind: 'new', text: 'An undated entry is never shown.' },
    { date: '2026-11-19', kind: 'change', text: 'The rule changed <b>today</b>.', quote: 'New words.', source: 'Agency', link: 'javascript:alert(1)', read: '2026-11-20' },
  ],
  players: [{ name: 'Agency', role: 'Writes the rule.', link: 'https://example.gov/' }],
  watch: [{ what: 'A final rule', status: 'Not yet.', link: 'https://example.gov/w', link_text: 'Agency page' }],
  open_questions: ['When the rule is final.'],
};

test('the renderer draws newest first, drops undated entries and never builds unsafe links or HTML', () => {
  const { window, mount } = dom();
  assert.equal(Journal.render(mount, SAMPLE, { today: '2026-11-29' }), true);
  assert.equal(mount.hidden, false);
  const times = [...mount.querySelectorAll('.rj-entry time')].map((t) => t.getAttribute('datetime'));
  assert.deepEqual(times, ['2026-11-29', '2026-11-19', '2026-10-01']);
  assert.equal(mount.querySelector('.rj-entry b'), null, 'entry text is text, not HTML');
  assert.ok([...mount.querySelectorAll('a')].every((a) => /^https:/.test(a.href)), 'no javascript: links');
  assert.match(mount.querySelector('.rj-status').textContent, /Last checked 29 November 2026 · next review by 13 December 2026/);
  assert.equal(mount.querySelector('.rj-warn').getAttribute('data-state'), 'due');
  assert.ok(mount.querySelector('table.rj-who th[scope="row"] a'));
  assert.match(mount.textContent, /Where to find out more/);
  assert.match(mount.textContent, /When the rule is final\./);
  assert.equal(window.document.querySelectorAll('#research-journal-style').length, 1);
});

test('review states: current, due, overdue, unknown', () => {
  assert.equal(Journal.reviewState({ review_by: '2027-01-30' }, '2026-11-29'), 'current');
  assert.equal(Journal.reviewState({ review_by: '2026-12-13' }, '2026-11-29'), 'due');
  assert.equal(Journal.reviewState({ review_by: '2026-11-28' }, '2026-11-29'), 'overdue');
  assert.equal(Journal.reviewState({}, '2026-11-29'), 'unknown');
});

test('no record, an empty journal or a failed file shows nothing', async () => {
  const { mount } = dom();
  assert.equal(Journal.render(mount, null), false);
  assert.equal(mount.hidden, true);
  assert.equal(Journal.render(mount, { id: 'x', journal: [] }), false);
  const shown = await Journal.mount(mount, { fetch: async () => ({ ok: false, status: 404 }) });
  assert.equal(shown, false);
  assert.equal(mount.hidden, true);
});

test('mount reads the data file and draws the matching record', async () => {
  const { mount } = dom();
  mount.setAttribute('data-journal-id', 'fair-housing-rollback');
  const shown = await Journal.mount(mount, { fetch: async () => ({ ok: true, json: async () => structuredClone(DATA) }) });
  assert.equal(shown, true);
  assert.match(mount.textContent, /Federal Register/);
});

test('the brief reader mounts the journal for the brief it shows', () => {
  const html = read('research-brief.html');
  assert.match(html, /function journal\(brief\)/);
  assert.match(html, /setAttribute\('data-journal-id', brief\.id\)/);
  assert.match(html, /loadAsset\('js\/components\/research-journal\.js'\)/);
  assert.ok(html.indexOf('journal(brief);') < html.indexOf("section('brief-sources', 'Sources')"), 'journal before sources');
});
