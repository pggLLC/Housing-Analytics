// HUD Picture of Subsidized Households, Colorado, 2009-2025
// (data/history/hud-subsidized-co.json, scripts/history/build_hud_subsidized.py).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const d = JSON.parse(fs.readFileSync(new URL('../data/history/hud-subsidized-co.json', import.meta.url)));
const SUM = d.meta.summary_row;
const years = Object.keys(d.years);

test('carries a dated, linked HUD source and the renter label', () => {
  assert.match(d.meta.source_url, /^https:\/\/www\.huduser\.gov\//);
  assert.equal(d.meta.tenure, 'renter');
  assert.ok(d.meta.generated && d.meta.series_break);
  assert.deepEqual(years, Array.from({ length: 17 }, (_, i) => String(2009 + i)));
});

test('Colorado counties only, all 64 in every year, every county placed in a region', () => {
  for (const y of years) {
    const real = Object.keys(d.years[y].counties).filter((f) => f !== 'unknown');
    assert.equal(real.length, 64, y);
    for (const f of d.years[y].counties_not_listed) {
      assert.equal(d.years[y].counties[f].reported, false, `${y} ${f}`);
      assert.deepEqual(d.years[y].counties[f].units, {}, `${y} ${f}`);
    }
    for (const [fips, c] of Object.entries(d.years[y].counties)) {
      assert.ok(fips === 'unknown' || /^08\d{3}$/.test(fips), `${y} ${fips}`);
      assert.ok(c.region && c.region !== 'Not matched to a region', `${y} ${fips}`);
    }
  }
});

test('regions add up to the state, and the state to HUD figures checked by hand', () => {
  for (const y of years) {
    const Y = d.years[y];
    const parts = Object.values(Y.regions).map((r) => r[SUM]);
    if (parts.some((v) => v === null)) { assert.equal(Y.colorado[SUM], null); continue; }
    assert.equal(parts.reduce((a, b) => a + b, 0), Y.colorado[SUM], y);
  }
  // HUD state file psh-state-2025.xlsx prints 63,715 (rounded from its county rows).
  assert.ok(Math.abs(d.years['2025'].colorado[SUM] - 63715) <= 5);
  assert.equal(d.years['2009'].colorado[SUM], 58034);
});

test('LIHTC (not a HUD program) is left out', () => {
  for (const y of years) assert.ok(!('LIHTC' in d.years[y].colorado), y);
});
