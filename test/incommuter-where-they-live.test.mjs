// Where a place's in-commuters live (paul 26 Dec 2026, "do the plan", step 5): elsewhere in the same county
// (a move closer is a shift between towns, not added county need) or outside it. Checks the split adds up,
// that the households by band follow the county crosswalk at 100%, and that nothing else in the file moved.
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => JSON.parse(fs.readFileSync(new URL('../' + p, import.meta.url)));
const d = read('data/hna/workforce-need.json');
const src = read('data/hna/source/lodes_primary_jobs.json').incommuters_by_tier;
const xw = read('data/hna/workforce-ami-crosswalk.json').counties;
const BANDS = ['le30', '30_50', '50_60', '60_80', '80_120'];
const TIERS = ['CE01', 'CE02', 'CE03'];
let checked = 0;
for (const [g, r] of Object.entries(d.places)) {
  if (r.incommuters_same_county == null) continue;
  const all = src.places[g] || [0, 0, 0], same = src.places_same_county[g] || [0, 0, 0];
  same.forEach((v, i) => assert.ok(v >= 0 && v <= all[i], g + ' same-county tier ' + i + ' within all in-commuters'));
  assert.equal(r.incommuters_same_county, same.reduce((a, b) => a + b, 0), g + ' same-county count');
  assert.equal(r.incommuters_same_county + r.incommuters_outside_county, all.reduce((a, b) => a + b, 0), g + ' same + outside = all');
  const c = xw[r.containingCounty];
  if (r.incommuter_households_by_ami && c) {
    const tiers = (c.tiers ? TIERS.map((t) => c.tiers[t]) : null);
    const outside = all.map((v, i) => v - same[i]);
    for (const [k, by] of [['same_county', same], ['outside_county', outside]]) {
      for (const b of BANDS) {
        const want = Math.round(by.reduce((a, n, i) => a + n * tiers[i][b][0], 0));
        assert.ok(Math.abs(r.incommuter_households_by_ami[k][b] - want) <= 1, g + ' ' + k + ' ' + b + ' follows the crosswalk');
      }
    }
  }
  checked++;
}
assert.ok(checked >= 400, 'non-vacuous: ' + checked + ' places');
// Fruita: most in-commuters live elsewhere in Mesa County (Census LODES 2024).
const fr = d.places['0828745'];
assert.ok(fr.incommuters_same_county > fr.incommuters_outside_county, 'Fruita in-commuters mostly from elsewhere in Mesa County');
// Aspen: most come from outside Pitkin County.
const as = d.places['0803620'];
assert.ok(as.incommuters_outside_county > as.incommuters_same_county, 'Aspen in-commuters mostly from outside Pitkin County');
assert.match(d.meta.where_they_live_note, /shift between towns/);

// Counties: every in-commuter lives outside, so the 100% households by band are four times the 25% scenario's, within rounding.
for (const [f, c] of Object.entries(d.counties)) {
  if (!c.incommuter_households_by_ami) continue;
  assert.equal(c.incommuter_households_by_ami.same_county, null, f + ' has no same-county group');
  for (const b of BANDS) assert.ok(Math.abs(c.incommuter_households_by_ami.outside_county[b] * 0.25 - c.present_incommuter_need_by_ami[b]) <= 1, f + ' ' + b + ' at 100% is four times the quarter');
}
// Counties carry the count split too: none from the same county, all primary-job in-commuters (CE01-CE03) from outside.
const auxC = JSON.parse(fs.readFileSync(new URL('../data/hna/source/lodes_primary_jobs.json', import.meta.url), 'utf8')).incommuters_by_tier;
let nc = 0;
for (const [f, c] of Object.entries(d.counties)) {
  assert.ok('incommuters_same_county' in c && c.incommuters_same_county === null, f + ' same-county count is null');
  const t = (auxC.counties || {})[f];
  if (!t) continue;
  assert.equal(c.incommuters_outside_county, t.reduce((a, b) => a + b, 0), f + ' outside-county count is the three LODES tiers');
  nc++;
}
assert.equal(nc, 64, 'all 64 counties checked');
console.log('incommuter-where-they-live: PASS (' + checked + ' places, ' + nc + ' counties)');
