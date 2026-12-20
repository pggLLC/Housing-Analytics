'use strict';
// Audit CX-53: a town's CHFA award history must list only that town's own
// records. Salida's investor summary used to add every Chaffee County award
// (Buena Vista, Poncha Springs) and call it "this jurisdiction".
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const src = fs.readFileSync('js/components/chfa-award-history.js', 'utf8');
const props = [
  { city: 'Salida', county_fips: '08015', program_type: ['lihtc-9pct'], total_units: 48, award_year: 2020, property_name: 'A' },
  { city: 'Salida', county_fips: '08015', program_type: ['lihtc-4pct'], total_units: 30, award_year: 1997, property_name: 'B' },
  { city: 'Buena Vista', county_fips: '08015', program_type: ['lihtc-9pct'], total_units: 48, award_year: 2016, property_name: 'C' },
  { city: 'Poncha Springs', county_fips: '08015', program_type: ['lihtc-9pct'], total_units: 36, award_year: 2018, property_name: 'D' },
  { city: 'Leadville', county_fips: '08065', program_type: ['lihtc-9pct'], total_units: 20, award_year: 2019, property_name: 'E' },
];

async function render(opts) {
  const dom = new JSDOM('<div id="m"></div>');
  const w = dom.window;
  w.AffordableHousingLayer = { loadProperties: () => Promise.resolve(props) };
  vm.runInNewContext(src, w);
  const m = w.document.getElementById('m');
  w.ChfaAwardHistory.attach(m, opts);
  await new Promise(r => setTimeout(r, 0));
  return m;
}

(async () => {
  // Town: own records only, county total on its own labelled line.
  let m = await render({ placeGeoid: '0867280', countyFips: '015', cityName: 'Salida' });
  const items = [...m.querySelectorAll('.cah-item__juris')].map(e => e.textContent);
  assert.deepEqual(items, ['Salida', 'Salida'], 'town lists only its own awards');
  assert.match(m.textContent, /2 awards · 78 homes/);
  assert.match(m.textContent, /County as a whole, for context: 4 awards · 162 homes/);

  // Town with no award of its own: says so, and still gives the county line.
  m = await render({ placeGeoid: '0812345', countyFips: '015', cityName: 'Nathrop CDP' });
  assert.equal(m.querySelectorAll('.cah-item').length, 0);
  assert.match(m.textContent, /No CHFA LIHTC awards on file in this town/);
  assert.match(m.textContent, /County as a whole, for context: 4 awards/);

  // County: every award in the county, no separate county line.
  m = await render({ placeGeoid: null, countyFips: '015', cityName: 'Chaffee County' });
  assert.equal(m.querySelectorAll('.cah-item').length, 4);
  assert.match(m.textContent, /4 awards · 162 homes/);
  assert.doesNotMatch(m.textContent, /County as a whole/);
  console.log('chfa-award-history-scope: ok');
})().catch(e => { console.error(e); process.exit(1); });
