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

test('Census history lines run past 2000 to the ACS point of the same measure (paul, 6 Dec 2026)', () => {
  const all = Object.fromEntries(d.chapters.flatMap((c) => c.series).map((s) => [s.id, s]));
  const acsYear = Math.max(...all.households.points.map((p) => p.year));
  for (const id of ['living_alone', 'apartments_share', 'mobile_share', 'seasonal_share', 'crowded', 'households', 'homes']) {
    const last = all[id].points.at(-1);
    assert.equal(last.year, acsYear, `${id} stops at ${last.year}`);
    assert.match(last.vintage || '', /^ACS 5-year \d{4} to \d{4}$/, `${id} ${last.year} has no ACS vintage`);
    assert.ok(last.source_url, `${id} ${last.year} has no source`);
  }
  // A line that still ends before the ACS year has a yearly line beside it that runs on.
  assert.ok(all.ownership_survey.points.at(-1).year >= acsYear && all.ownership_acs.points.at(-1).year === acsYear, 'ownership has no line past 2000');
  assert.ok(all.income_real_survey.points.at(-1).year >= acsYear, 'income has no line past 1999');
  // Where the ACS definition or universe differs (Codex on HA #3242), the ACS figure sits beside the line, never on it,
  // and says what changed, with the Census Bureau's own guidance linked.
  for (const id of ['value_real', 'rent_real', 'no_plumbing']) {
    const t = all[id].acs_today;
    assert.ok(t && t.year === acsYear, `${id} has no ACS figure beside the line`);
    assert.ok(all[id].points.every((p) => p.year <= 2000), `${id}: the ACS figure is on the Census line`);
    assert.ok(t.definition_break && /census\.gov/.test(t.break_source), `${id}: the definition break is not stated with its source`);
  }
  for (const id of ['value_real', 'rent_real']) assert.match(all[id].acs_today.calc, /CPI-U 2000 [\d.]+ \/ CPI-U \d{4} [\d.]+/, `${id} does not say how it was moved to 2000 dollars`);
});
