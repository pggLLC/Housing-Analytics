// Colorado before 1940: every timeline line and tribal figure is sourced,
// and every figure named in a line appears in that line's own quote.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const d = JSON.parse(readFileSync(new URL('../data/history/colorado-before-1940.json', import.meta.url)));
const money = (n) => '$' + Number(n).toLocaleString('en-US');

test('timeline is ordered and every line has a dated, linked, quoted source', () => {
  assert.ok(d.timeline.length >= 10);
  let last = -Infinity;
  for (const e of d.timeline) {
    assert.ok(e.sort_year >= last, `${e.id} out of order`);
    last = e.sort_year;
    assert.ok(e.text && e.year && e.where, `${e.id} needs text, year and where`);
    assert.ok(e.sources.length >= 1, `${e.id} has no source`);
    for (const s of e.sources) {
      assert.match(s.url, /^https:\/\//, `${e.id} source url`);
      assert.ok(s.name && s.quote && s.quote.length > 20, `${e.id} source needs a name and quote`);
      assert.match(s.opened, /^\d{4}-\d{2}-\d{2}$/);
    }
  }
});

test('each figure in a line is in the line and in one of its quotes', () => {
  let n = 0;
  for (const e of d.timeline) for (const f of e.figures) {
    assert.ok(e.text.includes(f), `${e.id}: "${f}" not in text`);
    assert.ok(e.sources.some((s) => s.quote.includes(f)), `${e.id}: "${f}" not in any quote`);
    n++;
  }
  assert.ok(n >= 15);
});

test('every number in a line is in its quotes (or spelled out there, as old treaty texts write dates)', () => {
  for (const e of d.timeline) {
    const q = e.sources.map((s) => s.quote).join(' ');
    for (const raw of e.text.match(/\d[\d,]*/g) || []) {
      const n = raw.replace(/,$/, '');
      const ok = q.includes(n) || (e.spelled && e.spelled[n] && q.includes(e.spelled[n]));
      assert.ok(ok, `${e.id}: ${n} is not in its quotes`);
    }
  }
});

test('covers Native nations, Hispano settlers and working people', () => {
  const all = d.timeline.map((e) => e.text).join(' ');
  for (const w of ['Ute', 'Cheyenne', 'Arapaho', 'Ancestral Pueblo', 'Hispano', 'company hous', 'Japanese Americans']) {
    assert.ok(all.includes(w), `timeline should mention ${w}`);
  }
  const outside = d.timeline.filter((e) => !/Denver|Front Range/.test(e.where)).length;
  assert.ok(outside >= d.timeline.length - 1, 'history outside the Front Range is not overshadowed');
});

test('tribal housing grants match the HUD quotes; homes are labelled renter', () => {
  const g = d.tribal_today.grants;
  const [q26, q25] = g.sources.map((s) => s.quote);
  for (const r of g.rows) {
    assert.ok(q26.includes(r.tribe) && q26.includes(money(r.fy2026)), `${r.tribe} FY2026`);
    assert.ok(q25.includes(r.tribe) && q25.includes(money(r.fy2025)), `${r.tribe} FY2025`);
  }
  for (const h of d.tribal_today.homes) {
    assert.equal(h.tenure, 'renter');
    const deal = JSON.parse(readFileSync(new URL(`../data/deals/${h.deal}.json`, import.meta.url)));
    assert.ok(h.text.includes(String(deal.units)), `${h.deal} unit count matches the deal file`);
  }
});

test('reservation Census figures are explained, not charted', () => {
  const c = d.tribal_today.census_not_shown;
  assert.match(c.text, /not shown/);
  assert.equal(c.sources.length, 2);
  for (const s of c.sources) assert.match(s.url, /^https:\/\/censusreporter\.org\/profiles\/25000US/);
});
