// test/pma-mihtc-qualified-renters.test.js
//
// Renters who could rent a middle-income credit (MIHTC) home, counted with
// chfaQualifiedRenters(..., { program: 'mihtc' }). The law reserves MIHTC
// homes at AMI levels from 80% to 120%, 140% in rural resort
// counties (HB24-1316, C.R.S. 39-22-5402(9)); its rent cap is 30% of the
// income limit at 1.5 people a bedroom (39-22-5402(14)), which is CHFA's
// tier rent. CHFA's 2027 MIHTC Market Study Guide counts demand at 40% of
// income for the maximum rent (Appendix A, p. 52) and sets no student rule.
//
// Usage: node test/pma-mihtc-qualified-renters.test.js

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const S = require('../js/market-analysis-scoring.js');

const root = path.join(__dirname, '..');
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
let failures = 0;
function test(name, fn) {
  try { fn(); console.log('  ✓ ' + name); } catch (e) { failures++; console.log('  ✗ ' + name + ' — ' + e.message); }
}

// One tract, one PUMA. 3-person 50% limit 60,000, so 100% = 120,000 and
// 120% = 144,000. 2BR rents at 30% of the 3-person limit (1.5 a bedroom):
// 100% = 3,000 and 120% = 3,600. 40%-of-income floors: 3,000*12/0.4 = 90,000
// = 75% AMI; 3,600*12/0.4 = 108,000 = 90% AMI.
const lim50 = { '1p': 50000, '2p': 55000, '3p': 60000, '4p': 65000, '5p': 70000, '6p': 75000, '7p': 80000, '8p': 85000 };
const limits = { '08001': { regular_tiers: {
  '50': { income_limits: lim50, max_rents: { '1br': 1300, '2br': 1500, '3br': 1700 } },
  '80': { income_limits: {}, max_rents: { '1br': 2080, '2br': 2400, '3br': 2720 } },
  '100': { income_limits: {}, max_rents: { '1br': 2600, '2br': 3000, '3br': 3400 } },
  '120': { income_limits: {}, max_rents: { '1br': 3120, '2br': 3600, '3br': 4080 } }
} } };
const bins = () => new Array(122).fill(0);
const mix = [bins(), bins(), bins(), bins(), bins(), bins()];
mix[2][77] = 100;   // 3p at 77.5%: over the 75% rent floor of a 100% home, and an 80% home's own band
mix[2][90] = 100;   // 3p at 90.5%: a 100% home and a 120% home
mix[2][110] = 100;  // 3p at 110.5%: a 120% home only
mix[2][121] = 100;  // 3p above 120%: neither
// CHAS tiers: lte30, 31to50, 51to80, 81to100, 100plus
const demand = { pumas: { P1: mix }, tracts: { '08001000100': ['P1', 0, 0, 100, 100, 200] } };
const tracts = [{ geoid: '08001000100', _bufferShare: 1 }];
const br = ['2br'];

test('the 80% to 120% range limits the home, not the household (paul, 29 Dec 2026)', () => {
  const tax = S.chfaQualifiedRenters(demand, limits, tracts, [100], br);
  const mi = S.chfaQualifiedRenters(demand, limits, tracts, [100], br, { program: 'mihtc' });
  // The 77.5% household is over a 100% home's 75% rent floor, so it counts for both.
  assert.strictEqual(Math.round(tax.value), 200);
  assert.strictEqual(Math.round(mi.value), 200);
  assert.strictEqual(mi.assumptions.program, 'mihtc');
  assert.strictEqual(mi.assumptions.levelMinPct, 80);
  assert.strictEqual(tax.assumptions.program, 'lihtc');
  assert.strictEqual(tax.assumptions.levelMinPct, null);
});

test('an 80% home finds renters: from its 60% rent floor up to 80% of AMI', () => {
  // 2BR 80% rent 2,400: 2,400*12/0.4 = 72,000 = 60% AMI. Only the 77.5% household fits.
  const r = S.chfaQualifiedRenters(demand, limits, tracts, [80], br, { program: 'mihtc' });
  assert.strictEqual(Math.round(r.value), 100);
});

test('100% and 120% homes: each tier its own band, a household in both counted once', () => {
  const r = S.chfaQualifiedRenters(demand, limits, tracts, [100, 120], br, { program: 'mihtc' });
  // 100% home: the 77.5% and 90.5% households (200). 120% home (90% rent floor): 90.5% and 110.5% (200).
  // Either: 77.5%, 90.5% once, 110.5% = 300; the >120% household fits neither.
  assert.strictEqual(Math.round(r.byTier[100]), 200);
  assert.strictEqual(Math.round(r.byTier[120]), 200);
  assert.strictEqual(Math.round(r.value), 300);
});

test('all-student households are kept for MIHTC, dropped for tax credit homes', () => {
  const student = { pumas: { P1: [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 1, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0]] } };
  const d = Object.assign({}, demand, { student_share: student });
  assert.strictEqual(Math.round(S.chfaQualifiedRenters(d, limits, tracts, [100], br).value), 100, 'tax credit: the 81to100 student cell drops, the 77.5% household stays');
  const mi = S.chfaQualifiedRenters(d, limits, tracts, [100], br, { program: 'mihtc' });
  assert.strictEqual(Math.round(mi.value), 200, 'MIHTC: the student cell stays, with the 77.5% household');
  assert.strictEqual(mi.assumptions.studentsRemoved, null);
});

test('tiers outside 80% to 140% are refused for MIHTC, not counted', () => {
  for (const t of [60, 150]) {
    const r = S.chfaQualifiedRenters(demand, limits, tracts, [t], br, { program: 'mihtc' });
    assert.strictEqual(r.value, null);
    assert.strictEqual(r.source, 'unavailable');
    assert.ok(/80% to 120%/.test(r.reason));
  }
});

test('a tier above 120% is flagged: the file counts only to 120%', () => {
  const lim = JSON.parse(JSON.stringify(limits));
  lim['08001'].regular_tiers['140'] = { income_limits: {}, max_rents: { '2br': 4200 } };
  lim['08001'].rural_resort = true;
  const r = S.chfaQualifiedRenters(demand, lim, tracts, [140], br, { program: 'mihtc' });
  assert.deepStrictEqual(r.assumptions.tiersCappedAt120, [140]);
  assert.deepStrictEqual(S.chfaQualifiedRenters(demand, limits, tracts, [120], br, { program: 'mihtc' }).assumptions.tiersCappedAt120, []);
});

test('a tier above 120% is refused outside rural resort counties', () => {
  const lim = JSON.parse(JSON.stringify(limits));
  lim['08001'].regular_tiers['140'] = { income_limits: {}, max_rents: { '2br': 4200 } };
  const r = S.chfaQualifiedRenters(demand, lim, tracts, [140], br, { program: 'mihtc' });
  assert.strictEqual(r.value, null);
  assert.ok(/only in rural resort counties/.test(r.reason));
  const real = {}; read('data/chfa-income-rent-limits-2026.json').counties.forEach((c) => { real[c.fips] = c; });
  const d = read('data/market/chfa_renter_demand_co.json');
  const county = (f) => Object.keys(d.tracts).filter((g) => g.startsWith(f)).map((g) => ({ geoid: g, _bufferShare: 1 }));
  assert.strictEqual(S.chfaQualifiedRenters(d, real, county('08001'), [140], null, { program: 'mihtc' }).source, 'unavailable', 'Adams is not rural resort');
  assert.notStrictEqual(S.chfaQualifiedRenters(d, real, county('08097'), [140], null, { program: 'mihtc' }).reason, 'middle-income credit homes above 120% of AMI are allowed only in rural resort counties', 'Pitkin is rural resort');
});

test('a 140% tier in a rural resort county still stops at 120% of the county AMI', () => {
  const real = {}; read('data/chfa-income-rent-limits-2026.json').counties.forEach((c) => { real[c.fips] = c; });
  const d = read('data/market/chfa_renter_demand_co.json');
  const grand = Object.keys(d.tracts).filter((g) => g.startsWith('08049')).map((g) => ({ geoid: g, _bufferShare: 1 }));
  const v = (t) => S.chfaQualifiedRenters(d, real, grand, t, null, { program: 'mihtc' }).value;
  // Same 120% ceiling, a higher rent floor: never more than the 120% count (Codex #3546: was 125 vs 174).
  assert.ok(v([140]) > 0 && v([140]) <= v([120]), 'Grand 140% ' + v([140]) + ' vs 120% ' + v([120]));
});

test('real data, Mesa County: middle-income renters for 100% and 120% homes are counted and bounded', () => {
  const d = read('data/market/chfa_renter_demand_co.json');
  const lim = {}; read('data/chfa-income-rent-limits-2026.json').counties.forEach((c) => { lim[c.fips] = c; });
  const tr = Object.keys(d.tracts).filter((g) => g.startsWith('08077')).map((g) => ({ geoid: g, _bufferShare: 1 }));
  const at = (t) => S.chfaQualifiedRenters(d, lim, tr, t, null, { program: 'mihtc' });
  const a = at([100]), b = at([120]), both = at([100, 120]);
  assert.ok(a.value > 0 && b.value > 0, 'both tiers have renters');
  assert.ok(both.value >= Math.max(a.value, b.value) && both.value <= a.value + b.value, 'either-tier count lies between the larger tier and the sum');
  // A home's rent floor is over 50% of AMI at every level from 80% up, so renters 51% and up in CHAS bound the count.
  const chas51up = tr.reduce((s, t) => s + d.tracts[t.geoid][3] + d.tracts[t.geoid][4] + d.tracts[t.geoid][5], 0);
  assert.ok(both.value <= chas51up, 'no more than the CHAS renters over 50% AMI');
  assert.ok(at([80]).value > 0, 'an 80% home has renters in Mesa County');
});

if (failures) { console.log('\n' + failures + ' failure(s)'); process.exit(1); }
console.log('\nAll checks passed ✅');
