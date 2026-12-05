// Colorado then and now: statewide history in the state HNA's chapter frame.
// Every published point must be traceable to the source line stored beside it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const d = JSON.parse(readFileSync(new URL('../data/history/colorado-decades.json', import.meta.url)));
const fmt = (v) => {
  const n = Number(v);
  const out = new Set([String(n), n.toLocaleString('en-US'), n.toFixed(1)]);
  if (Number.isInteger(n)) out.add(n.toLocaleString('en-US'));
  return [...out];
};

test('every chapter shown meets the four-point rule', () => {
  assert.ok(d.chapters.length >= 9);
  for (const ch of d.chapters) {
    const years = new Set(ch.series.flatMap((s) => s.points.map((p) => p.year)));
    assert.ok(years.size >= 4, `${ch.id} has ${years.size} dated points`);
    assert.equal(ch.dated_points, years.size);
  }
});

test('every series says renter, owner or all', () => {
  for (const ch of d.chapters) for (const s of ch.series) {
    assert.ok(['renter', 'owner', 'all'].includes(s.tenure), `${s.id} tenure`);
  }
  const ids = Object.fromEntries(d.chapters.flatMap((c) => c.series).map((s) => [s.id, s.tenure]));
  assert.equal(ids.value_real, 'owner');
  assert.equal(ids.rent_real, 'renter');
});

test('each sourced point appears in its stored source line', () => {
  let checked = 0;
  for (const ch of d.chapters) for (const s of ch.series) for (const p of s.points) {
    if (p.calc) { assert.match(p.calc, /\d/); continue; }
    assert.ok(p.source_url && p.quote, `${s.id} ${p.year} needs a source and quote`);
    if (p.method === 'mean' || p.method === 'sum') continue; // FRED yearly mean/sum of the quoted months
    assert.ok(fmt(p.value).some((f) => p.quote.includes(f)), `${s.id} ${p.year}: ${p.value} not in "${p.quote.slice(0, 120)}"`);
    checked++;
  }
  assert.ok(checked > 150, `checked ${checked}`);
});

test('Census rows are Colorado rows, never national', () => {
  for (const ch of d.chapters) for (const s of ch.series) for (const p of s.points) {
    let host = '';
    try { host = new URL(p.source_url).hostname; } catch { continue; }
    if (!(host === 'census.gov' || host.endsWith('.census.gov'))) continue;
    assert.match(p.quote, /^(CO |Colorado)/, `${s.id} ${p.year}`);
    assert.doesNotMatch(p.quote, /United States|^US /);
  }
});

test('affordability ratios recompute from the Census figures', () => {
  const ch = d.chapters.find((c) => c.id === 'affordability');
  for (const p of ch.series.find((s) => s.id === 'price_to_income').points) {
    const [v, i] = p.calc.match(/[\d,]{4,}/g).map((x) => Number(x.replace(/,/g, '')));
    assert.ok(Math.abs(v / i - p.value) < 0.01, `${p.year}`);
  }
  for (const p of ch.series.find((s) => s.id === 'rent_to_income').points) {
    const [r, i] = p.calc.match(/[\d,]{3,}/g).filter((x) => x !== '12').map((x) => Number(x.replace(/,/g, '')));
    assert.ok(Math.abs(100 * 12 * r / i - p.value) < 0.1, `${p.year}`);
  }
});

test('state study figures are labelled as a different measure where they differ', () => {
  const own = d.chapters.find((c) => c.id === 'owner_market').state_study_today[0];
  assert.match(own.text, /sale price, not the Census median value/);
  const rent = d.chapters.find((c) => c.id === 'renter_market').state_study_today[0];
  assert.match(rent.text, /asking rent/);
  const permits = d.chapters.find((c) => c.id === 'stock').state_study_today[1];
  assert.match(permits.text, /single-family/);
});
