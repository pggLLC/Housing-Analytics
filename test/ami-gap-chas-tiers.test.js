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
// Codex on #3552: readers of the counts say the source the file's meta names. The table's rent header and the CSV's
// rent column are rendered from the real js/co-ami-gap.js against the committed file, then against the same file with
// meta.demand_source set to ACS: the CHAS words follow the meta, not the code. (The HNA export picture and narrative
// get the same check in test/hna-export-matches-screen.test.js.)
const { JSDOM } = require('jsdom');
const disclosure = (payload, fips = '08077') => {
  const dom = new JSDOM('<table><thead><tr><th>Rent <span id="amiGapRentHeadNote"></span></th></tr></thead><tbody id="amiGapTableBody"></tbody></table>', { runScripts: 'outside-only' });
  const w = dom.window;
  let csv = null;
  w.Blob = function (parts) { csv = parts.join(''); };
  w.URL.createObjectURL = () => 'blob:x'; w.URL.revokeObjectURL = () => {};
  w.HTMLAnchorElement.prototype.click = () => {};
  w.eval(fs.readFileSync(path.join(ROOT, 'js/co-ami-gap.js'), 'utf8'));
  const item = payload.counties.find((r) => r.fips === fips);
  w.CoAmiGap._renderTable(payload, item);
  w.CoAmiGap._exportCsv(payload, item, 'County');
  return { head: w.document.getElementById('amiGapRentHeadNote').textContent, csvHead: csv.split('\r\n')[0] };
};
const onChasFile = county.meta.demand_source === 'chas_renter_by_hamfi';
ok(onChasFile, 'the committed county file says it is on CHAS (meta.demand_source)');
const asAcs = JSON.parse(JSON.stringify(county)); asAcs.meta.demand_source = 'acs_b25118_four_person_limit';
asAcs.counties.forEach((r) => { r.demand_source = 'acs_b25118_four_person_limit'; });
const dc = disclosure(county), da = disclosure(asAcs);
ok(/CHAS/.test(dc.head) && /reference/.test(dc.head), 'CHAS file: the table rent header says the rent is for reference (' + dc.head + ')');
ok(/CHAS/.test(dc.csvHead) && /Reference rent/.test(dc.csvHead), 'CHAS file: the CSV rent column says the rent is for reference');
ok(!/CHAS/.test(da.head) && !/CHAS/.test(da.csvHead), 'ACS file: neither the table nor the CSV names CHAS');

// Codex on #3552: a rerun that loses CHAS for a record it had moved puts back the ACS counts and every figure derived
// from them (gap, coverage, matched shortfall, no-cash count), the same as before the move (origin of the _acs fields).
const { execFileSync } = require('child_process');
const back = JSON.parse(execFileSync('python3', ['-c', [
  'import json,sys', "sys.path.insert(0,'scripts/hna')", 'import apply_chas_renter_demand as m',
  "d=json.load(open(m.COUNTY_FILE)); r=[c for c in d['counties'] if c['fips']=='08001'][0]",
  "m.apply(r,None,'units_minus_households',None); print(json.dumps(r))"].join('\n')], { cwd: ROOT }));
const acsGap = (k) => back.units_priced_affordable_le_ami_pct_acs[k] - back.households_le_ami_pct_acs[k];
ok(back.demand_source !== 'chas_renter_by_hamfi' && T.every((k) => back.gap_units_minus_households_le_ami_pct[k] === acsGap(k)),
  'Adams fallback: the gap is the ACS homes minus ACS households at every tier (30%: ' + back.gap_units_minus_households_le_ami_pct['30'] + ' vs ' + acsGap('30') + ')');
ok(T.every((k) => back.households_le_ami_pct[k] === back.households_le_ami_pct_acs[k]), 'Adams fallback: households are the ACS counts');
ok(!('renter_units_no_cash_rent_acs' in back), 'Adams fallback: the ACS no-cash count is put back');
ok(!('renter_units_unsplit_chas' in back), 'Adams fallback: no CHAS unsplit allowance is left beside the ACS counts');
// Codex on #3552: CHAS's homes not split by rent lack a complete kitchen or plumbing; they are not no-cash-rent homes.
{
  const adams = county.counties.find((r) => r.fips === '08001');
  ok(adams.renter_units_unsplit_chas === JSON.parse(require('fs').readFileSync(require('path').join(ROOT, 'data/hna/chas_affordable_available.json'), 'utf8')).counties['08001'].renter_homes_not_split_by_rent && adams.renter_units_no_cash_rent !== adams.renter_units_unsplit_chas && !('renter_units_no_cash_rent_acs' in adams),
    'Adams: CHAS unsplit homes kept as renter_units_unsplit_chas (' + adams.renter_units_unsplit_chas + '), no-cash-rent stays the ACS count (' + adams.renter_units_no_cash_rent + ')');
}
// Codex on #3552: a CHAS file with one record fallen back to ACS: that record's table and CSV do not name CHAS.
const mixed = JSON.parse(JSON.stringify(county)); mixed.counties = mixed.counties.map((r) => (r.fips === '08001' ? back : r));
const dm = disclosure(mixed, '08001');
ok(mixed.meta.demand_source === 'chas_renter_by_hamfi' && !/CHAS/.test(dm.head) && !/CHAS/.test(dm.csvHead), 'mixed file: the ACS record\'s table and CSV do not name CHAS (' + dm.head + ')');
ok(/CHAS/.test(disclosure(mixed, '08077').head), 'mixed file: a CHAS record in the same file still names CHAS');
// Codex on #3552: the HNA gap panel's badge, tooltip and source line follow the record too.
const panel = (payload, fips) => {
  const dom = new JSDOM('<!doctype html><body><span id="hnaGapConfidence"></span><div id="hnaGapCoveragePanel"><div id="hnaGapBurdenContext"></div></div></body>',
    { url: 'http://127.0.0.1/housing-needs-assessment.html', runScripts: 'outside-only' });
  const w = dom.window; w.APP_CONFIG = {}; w.HNAState = { state: {} };
  for (const f of ['js/utils/format-money.js', 'js/hna/hna-utils.js', 'js/hna/hna-renderers.js']) w.eval(fs.readFileSync(path.join(ROOT, f), 'utf8'));
  w.HNARenderers.renderGapCoverageStats(fips, null, payload, { type: 'county', geoid: fips }, null, null);
  const c = w.document.getElementById('hnaGapConfidence'), s = w.document.getElementById('hnaGapSource');
  return [c.textContent, c.title, s ? s.textContent : ''].join(' | ');
};
const pAcs = panel(mixed, '08001'), pChas = panel(mixed, '08077');
ok(!/CHAS/.test(pAcs) && /ACS/.test(pAcs), 'mixed file: the HNA gap panel for the ACS record names no CHAS (' + pAcs.slice(0, 120) + ')');
ok(/HUD CHAS/.test(pChas), 'mixed file: the HNA gap panel for a CHAS record still names HUD CHAS');

// Sabotage: a falling tier is caught.
const bad = JSON.parse(JSON.stringify(g)); bad.households_le_ami_pct['100'] = bad.households_le_ami_pct['80'] - 1;
ok(falls([bad]).length === 1, 'sabotage: a falling tier is caught');
console.log('  ami-gap-chas-tiers: ' + (failures ? 'FAIL (' + failures + ')' : 'PASS') + ' (' + checks + ' checks)');
if (failures) process.exit(1);
