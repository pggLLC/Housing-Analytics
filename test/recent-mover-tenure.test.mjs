// data/hna/recent-mover-tenure.json (scripts/hna/build_recent_mover_tenure.py): of households that moved in recently,
// the share that own, by income band, for every Colorado county. The 10-year count splits new households with it, so a
// county with no rate, a share outside 0-1, or a rate drawn from too few sample records would change a published figure.
import fs from 'node:fs';
import assert from 'node:assert/strict';

const d = JSON.parse(fs.readFileSync(new URL('../data/hna/recent-mover-tenure.json', import.meta.url)));
const BANDS = ['lte30', '31to50', '51to80', '81to100', '100plus'];
const BASES = new Set(['movers_2y', 'movers_4y', 'colorado_movers_2y']);
const MIN = 30;
let n = 0;

assert.match(d.meta.source, /2020-2024 5-year Public Use Microdata Sample/);
assert.match(d.meta.limits, /upper bound on the renter share/);
const fips = Object.keys(d.counties);
assert.equal(fips.length, 64, 'every Colorado county has rates');
for (const f of fips) {
  assert.match(f, /^08\d{3}$/);
  const c = d.counties[f];
  assert.ok(c.pumas.length >= 1, f + ' names its PUMAs');
  assert.ok(c.median_family_income_2024 > 20000, f + ' area median income');
  for (const b of BANDS) {
    const u = c.owner_share_used[b];
    assert.ok(u && BASES.has(u.basis), f + ' ' + b + ' basis');
    assert.ok(typeof u.owner_share === 'number' && u.owner_share >= 0 && u.owner_share <= 1, f + ' ' + b + ' share in 0-1');
    // The share used is the one its basis names, and that group had enough sample records.
    const grp = u.basis === 'colorado_movers_2y' ? d.colorado.groups.movers_2y[b] : c.groups[u.basis][b];
    assert.equal(u.owner_share, grp.owner_share, f + ' ' + b + ' share matches its basis');
    if (u.basis !== 'colorado_movers_2y') assert.ok(grp.records >= MIN, f + ' ' + b + ' records >= ' + MIN);
    // A two-year rate is used whenever it has enough records.
    if (c.groups.movers_2y[b].records >= MIN) assert.equal(u.basis, 'movers_2y', f + ' ' + b + ' prefers two-year movers');
    n++;
  }
}
// Recent movers own less often than all households in the lower bands statewide: the reason the file exists.
for (const b of ['lte30', '31to50', '51to80']) assert.ok(d.colorado.groups.movers_2y[b].owner_share < d.colorado.groups.all[b].owner_share, b);
console.log('recent-mover-tenure: PASS (' + n + ' county bands)');
