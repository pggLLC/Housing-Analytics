// Colorado housing by region, 1940-2020, from IPUMS NHGIS
// (data/history/nhgis-co-regions.json, scripts/history/build_nhgis_regions.py).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const d = JSON.parse(fs.readFileSync(new URL('../data/history/nhgis-co-regions.json', import.meta.url)));
const decades = JSON.parse(fs.readFileSync(new URL('../data/history/colorado-decades.json', import.meta.url)));
const S = d.series;

test('carries the NHGIS citation, terms and the run that produced it', () => {
  assert.match(d.meta.citation, /IPUMS National Historical Geographic Information System: Version 21\.0/);
  assert.match(d.meta.citation, /10\.18128\/D050\.V21\.0/);
  assert.match(d.meta.terms_url, /nhgis\.org/);
  assert.match(d.meta.workflow_run, /^https:\/\/github\.com\/pggLLC\/Housing-Analytics\/actions\/runs\/\d+$/);
});

test('regions only: no county-level figures in the file', () => {
  assert.deepEqual(d.regions.at(-1), 'Colorado');
  assert.equal(d.regions.length, 7);
  for (const s of Object.values(S)) assert.deepEqual(Object.keys(s.values).sort(), [...d.regions].sort());
});

test('every series is labelled renter, owner or all', () => {
  for (const [k, s] of Object.entries(S)) assert.ok(['renter', 'owner', 'all'].includes(s.tenure), k);
});

test('regions add up to Colorado for every count', () => {
  for (const [k, s] of Object.entries(S)) {
    if (s.unit === 'percent') continue;
    for (const y of Object.keys(s.values.Colorado)) {
      const parts = d.regions.slice(0, -1).map((r) => s.values[r][y]);
      if (s.values.Colorado[y] === null) continue;
      assert.equal(parts.reduce((a, b) => a + b, 0), s.values.Colorado[y], `${k} ${y}`);
    }
  }
});

test('Colorado totals match the Census history figures COHO already publishes', () => {
  const find = (label) => decades.chapters.flatMap((c) => c.series).find((s) => s.label === label);
  const units = Object.fromEntries(find('All homes (housing units)').points.map((p) => [String(p.year), p.value]));
  const own = Object.fromEntries(find('Households that own their home (Census)').points.map((p) => [String(p.year), p.value]));
  for (const y of ['1940', '1970', '1980', '1990', '2000']) {
    assert.equal(S.housing_units.values.Colorado[y], units[y], `units ${y}`);
    assert.equal(S.owner_share.values.Colorado[y], own[y], `owner share ${y}`);
  }
});

test('Colorado people and households agree with the history file, and differences are explained', () => {
  const find = (id) => decades.chapters.flatMap((c) => c.series).find((s) => s.id === id);
  const hh = Object.fromEntries(find('households').points.map((p) => [String(p.year), p.value]));
  const pop = Object.fromEntries(find('population').points.map((p) => [String(p.year), p.value * 1000]));
  // Occupied homes: same Census universe 1970-2000, exact match.
  for (const y of ['1970', '1980', '1990', '2000']) assert.equal(S.occupied.values.Colorado[y], hh[y], `households ${y}`);
  // 1940: the crowding table counts only homes reporting persons per room, so it is smaller.
  assert.equal(S.occupied.values.Colorado['1940'], S.owner.values.Colorado['1940'] + S.renter.values.Colorado['1940']);
  assert.ok(hh['1940'] < S.occupied.values.Colorado['1940']);
  assert.match(S.occupied.note, /311,232/);
  // People: census counts here vs FRED yearly estimates there; within 1% every decade, and the note says why.
  for (const y of Object.keys(S.population.values.Colorado)) {
    const gap = Math.abs(S.population.values.Colorado[y] - pop[y]) / pop[y];
    assert.ok(gap < 0.01, `population ${y} differs by ${(gap * 100).toFixed(2)}%`);
  }
  assert.equal(S.population.values.Colorado['2020'], 5773714);
  assert.match(S.population.note, /FRED COPOP/);
});
