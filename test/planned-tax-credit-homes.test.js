'use strict';
// Tax credit homes awarded or in CHFA's 4% pipeline that are not yet on CHFA's property list (COHO methods review,
// item 6). Checks the builder's rules on made-up rows, then the committed file against them.
// Usage: node test/planned-tax-credit-homes.test.js
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const failures = [];
let passed = 0;
const check = (ok, msg) => { if (ok) passed++; else failures.push(msg); };

// 1. The builder's rules, on made-up rows (not CHFA records), with no network: geocode() returns a point for a
// printed address and the tract comes from a square drawn round it.
const py = `
import json, sys
sys.path.insert(0, 'scripts/market')
import build_planned_tax_credit_homes as b
sq = {'type': 'Polygon', 'coordinates': [[[-105.1, 39.9], [-104.9, 39.9], [-104.9, 40.1], [-105.1, 40.1], [-105.1, 39.9]]]}
shapes = {'08999000100': ([-105.1, 39.9, -104.9, 40.1], sq)}
feats = [{'properties': {'PROJECT': 'Aspen Court Apartments', 'PROJ_ADD': '10 Elm Street', 'PROJ_CTY': 'Testville'}},
         {'properties': {'PROJECT': 'Pine Ridge Testville', 'PROJ_ADD': '1 Oak St', 'PROJ_CTY': 'Testville'}},
         {'properties': {'PROJECT': 'Willow Phase 1', 'PROJ_ADD': '5 Ash St', 'PROJ_CTY': 'Testville'}}]
def row(name, **k):
    r = {'name': name, 'city': 'Testville', 'year': 2026, 'credit_type': '9%', 'outcome': 'awarded', 'address': None, 'type': None}
    r.update(k); return r
apps = [
    row('New Family Place', address='20 Elm St', type='I/F, N'),
    row('New Family Place', outcome='in_review', year=2025, type='I/F, N'),
    row('Aspen Court', address='99 Other St', type='I/F, N'),
    row('Pine Ridge', type='I/F, N', address='70 Elm St'),
    row('Elm Rehab', address='10 Elm St.', type='I/F, A/R'),
    row('Willow Phase 2', address='6 Ash St', type='I/F, N'),
    row('Willow 9', address='5 Ash Street', type='I/F, N'),
    row('Senior Villas', address='30 Elm St', type='OA, N'),
    row('Old Award', year=2023, address='40 Elm St', type='I/F, N'),
    row('Middle Income', credit_type='MIHTC', address='50 Elm St', type='I/F, N'),
    row('Scattered Homes (scattered site)', address='60 Elm St', type='I/F, N'),
    row('Rolling LOI', credit_type='4%', outcome='letter_of_intent', address='80 Elm St', type='F, N'),
    row('Award No Type', address='90 Elm St'),
    row('Award No Type', outcome='in_review', year=2025, type='F, N'),
    row('Lost Address', address='1 Nowhere Rd', type='F, N'),
]
geo = lambda rec: None if 'Nowhere' in rec['address'] else ('Match', None, 40.0, -105.0)
p, left = b.build(apps, feats, shapes, geo, 2026)
print(json.dumps({'p': p, 'left': left}))
`;
let out = null;
try { out = JSON.parse(execFileSync('python3', ['-c', py], { cwd: root, encoding: 'utf8' })); } catch (e) { failures.push('the builder runs on made-up rows (' + e.message.split('\n')[0] + ')'); }
if (out) {
  const by = Object.fromEntries(out.p.map(r => [r.name, r]));
  const left = out.left.map(r => r.name);
  check(out.p.filter(r => r.name === 'New Family Place').length === 1 && by['New Family Place'].stage === 'awarded', 'one row per property, at its latest stage');
  check(by['New Family Place'] && !by['New Family Place'].not_counted && by['New Family Place'].tract_geoid === '08999000100', 'a new family project with a mapped address is counted, in its tract');
  check(left.includes('Aspen Court') && left.includes('Pine Ridge'), 'a name already on the list is left out, also when the list adds the city (' + left + ')');
  check(left.includes('Elm Rehab') && left.includes('Willow 9'), 'the same street address is left out, and the 4/9 twin tag does not make a new name');
  check(by['Willow Phase 2'] && !by['Willow Phase 2'].not_counted, 'a new phase number is a new property, not one on the list');
  check(by['Senior Villas'] && /not family/.test(by['Senior Villas'].not_counted || ''), 'older-adult projects are listed, not counted as family');
  check(!by['Old Award'] && !left.includes('Old Award'), 'awards before the last three award years are out');
  check(!by['Middle Income'], 'MIHTC is out');
  check(by['Scattered Homes (scattered site)'] && by['Scattered Homes (scattered site)'].lat === null && by['Scattered Homes (scattered site)'].not_counted, 'scattered sites get no point and are not counted');
  check(by['Rolling LOI'] && by['Rolling LOI'].stage === 'letter_of_intent' && !by['Rolling LOI'].not_counted, 'a 4% letter of intent counts');
  check(by['Award No Type'] && by['Award No Type'].type_printed === 'F, N' && by['Award No Type'].construction === 'new', 'an award with no type borrows the type its application printed');
  check(by['Lost Address'] && by['Lost Address'].lat === null && /no mapped address/.test(by['Lost Address'].not_counted || ''), 'an address the geocoder cannot match is never placed, and not counted');
}

// 2. The committed file follows the same rules.
const f = JSON.parse(fs.readFileSync(path.join(root, 'data/market/chfa_planned_tax_credit_co.json'), 'utf8'));
const counted = f.projects.filter(p => !p.not_counted);
check(f.meta && f.meta.project_count === f.projects.length && f.meta.counted_count === counted.length, 'meta counts match the rows');
check(f.meta.counted_homes === counted.reduce((s, p) => s + (+p.restricted_units || +p.total_units || 0), 0), 'meta counted_homes is the counted rows’ homes (' + f.meta.counted_homes + ')');
check(counted.length > 0 && counted.every(p => /^08\d{9}$/.test(p.tract_geoid || '') && p.lat > 36.9 && p.lat < 41.1 && p.lon > -109.1 && p.lon < -102 && p.construction !== 'rehab' && p.population === 'family'), 'every counted project is new or unprinted family housing, placed in a Colorado tract');
check(f.projects.every(p => ['9%', '4%'].includes(p.credit_type) && f.meta.stages[p.stage]), 'only 9% and 4% credits, at a named stage');
check(f.projects.every(p => p.not_counted === null || (typeof p.not_counted === 'string' && p.not_counted.length > 0)), 'every project not counted says why');
check(f.projects.every(p => p.lat === null || p.match), 'a point always comes with the geocoder’s match');
const names = new Set(f.projects.map(p => p.name + '|' + p.city));
check(f.already_on_list.every(r => !names.has(r.name + '|' + r.city) && /^on CHFA/.test(r.why)), 'a property left out as already on the list is not also kept');
const list = JSON.parse(fs.readFileSync(path.join(root, 'data/market/hud_lihtc_co.geojson'), 'utf8')).features;
const listAddr = new Set(list.map(x => String(x.properties.PROJ_ADD || '').toUpperCase().replace(/[^A-Z0-9]/g, '') + '|' + String(x.properties.PROJ_CTY || '').toUpperCase()));
check(f.projects.every(p => !p.address || !listAddr.has(String(p.address).toUpperCase().replace(/[^A-Z0-9]/g, '') + '|' + String(p.city || '').toUpperCase())), 'no kept project has the street address of a property on CHFA’s list');

if (failures.length) { console.log('planned tax credit homes: FAIL\n  ' + failures.join('\n  ')); process.exit(1); }
console.log('planned tax credit homes: ' + passed + ' checks passed');
