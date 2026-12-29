'use strict';
// AMI gap files on HUD CHAS (scripts/hna/apply_chas_renter_demand.py, HA #3552). Codex on #3552:
// (1) renderers difference adjacent tiers, so cumulative households and homes must never fall from one
// tier to the next (CHAS 80 above ACS 100 made a negative 81-100 band in Gilpin); (2) the statewide
// record must be the sum of the 64 county records at every tier, the split ones included.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const T = ['30', '40', '50', '60', '70', '80', '100'];
let checks = 0, failures = 0;
const ok = (c, m) => { checks++; if (!c) { failures++; console.log('  ✗ ' + m); } };

const county = read('data/co_ami_gap_by_county.json');
const place = read('data/co_ami_gap_by_place.json');
const places = Array.isArray(place.places) ? place.places : Object.values(place.places);
const F = ['households_le_ami_pct', 'units_priced_affordable_le_ami_pct'];
const falls = (recs) => recs.filter((r) => F.some((f) => T.slice(1).some((k, i) => r[f][k] < r[f][T[i]])));
ok(falls(county.counties).length === 0, 'no county count falls from one tier to the next (' + falls(county.counties).map((r) => r.fips).slice(0, 5) + ')');
ok(falls(places).length === 0, 'no place count falls from one tier to the next (' + falls(places).length + ')');
const g = county.counties.find((r) => r.fips === '08047');
ok(g.households_le_ami_pct['100'] >= g.households_le_ami_pct['80'] && g.units_priced_affordable_le_ami_pct['100'] >= g.units_priced_affordable_le_ami_pct['80'], 'Gilpin 81-100 band is not negative');
ok(county.counties.every((r) => r.demand_source !== 'chas_renter_by_hamfi' || r.tier_source['100'] === 'chas_80_plus_acs_80_to_100'), 'tier 100 says it is CHAS 80 plus the ACS step');
const st = county.statewide;
F.forEach((f) => T.forEach((k) => {
  const sum = county.counties.reduce((a, r) => a + r[f][k], 0);
  ok(sum === st[f][k], 'statewide ' + f + ' ' + k + ' = sum of counties (' + st[f][k] + ' vs ' + sum + ')');
}));
// Sabotage: a falling tier is caught.
const bad = JSON.parse(JSON.stringify(g)); bad.households_le_ami_pct['100'] = bad.households_le_ami_pct['80'] - 1;
ok(falls([bad]).length === 1, 'sabotage: a falling tier is caught');
console.log('  ami-gap-chas-tiers: ' + (failures ? 'FAIL (' + failures + ')' : 'PASS') + ' (' + checks + ' checks)');
if (failures) process.exit(1);
