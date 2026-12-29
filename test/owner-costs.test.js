'use strict';
// County property tax and insurance rates (data/hna/county-owner-costs.json, scripts/hna/build_owner_costs.py).
// Drift review 27 Dec 2026, built on paul's "Do the six waiting items" (29 Dec 2026): the flat 0.65% tax was above
// every county's measured rate and the flat 0.35% insurance about half of what Colorado owners paid.
//
// Pins the agreement, not the copy: every kernel's default equals the file's state row, the file's rates equal
// its own source counts, and countyFips swaps in the county's row.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const doc = JSON.parse(read('data/hna/county-owner-costs.json'));
const OF = require('../js/hna/ownership-finance.js');

let failures = 0, checks = 0;
const ok = (cond, msg) => { checks += 1; if (cond) console.log('  ✓ ' + msg); else { failures += 1; console.log('  ✗ ' + msg); } };

console.log('owner-costs');

const fips = Object.keys(doc.counties);
ok(fips.length === 64 && fips.every((f) => /^08\d{3}$/.test(f)), 'the file carries all 64 counties by 5-digit FIPS');
ok(fips.every((f) => doc.counties[f].property_tax_rate > 0 && doc.counties[f].property_tax_rate < 0.02
  && doc.counties[f].insurance_rate > 0 && doc.counties[f].insurance_rate < 0.03), 'every county rate is a decimal share of value, above 0');

// The rates are the source counts divided, not typed numbers.
const acs = read('data/hna/source/owner-costs/acs_b25103_b25077_county.csv').trim().split('\n').slice(1)
  .map((l) => { const m = l.match(/^(\d+),(?:"[^"]*"|[^,]*),(\d+),(\d+)$/); return m && { fips: m[1], tax: +m[2], value: +m[3] }; }).filter(Boolean);
ok(acs.length === 65, 'the ACS source has 64 counties and the state');
ok(acs.every((r) => {
  const row = r.fips === '08' ? doc.state : doc.counties[r.fips];
  return row && Math.abs(row.property_tax_rate - r.tax / r.value) < 5e-6;
}), 'each property tax rate = ACS median taxes paid / median value');
ok(fips.every((f) => { const c = doc.counties[f]; return c.insurance_source !== 'fio_county'
  || Math.abs(c.insurance_rate - c.insurance_premium_now / c.median_value_acs) < 2e-5; }), 'each county insurance rate = its premium / its median value');
ok(Math.abs(doc.state.insurance_premium_now - doc.state.insurance_premium_2022 * doc.meta.ppi_factor) < 1, 'the premium is carried forward by the price-index factor');

// One set of defaults, the state row.
const st = doc.state;
const base = { rateAnnual: 0.07, termYears: 30, downPaymentRate: 0.10, pmiRate: 0.005, frontEndRatio: 0.30 };
const r0 = OF.incomeRequiredForPrice(500000, base);
ok(Math.abs(r0.components.tax * 12 - 500000 * st.property_tax_rate) < 0.01 && Math.abs(r0.components.ins * 12 - 500000 * st.insurance_rate) < 0.01,
  'OwnershipFinance defaults are the state row');
const need = { window: {} };
vm.runInNewContext(read('js/hna/hna-ownership-need.js'), need);
const src = read('js/hna/hna-ownership-need.js');
ok(src.includes('propertyTaxRate: ' + st.property_tax_rate + ',') && src.includes('insuranceRate: ' + st.insurance_rate + ','),
  'hna-ownership-need defaults are the state row');
const utils = read('js/hna/hna-utils.js');
ok(utils.includes('propertyTaxPctAnnual: ' + st.property_tax_rate + ',') && utils.includes('insurancePctAnnual: ' + st.insurance_rate + ','),
  'hna-utils AFFORD defaults are the state row');
const reg = JSON.parse(read('data/policy/affordability-models.json'));
ok(reg.models.filter((m) => m.id !== 'custom').every((m) => m.params.propertyTaxRate === st.property_tax_rate && m.params.insuranceRate === st.insurance_rate),
  'every registry model but custom (the user types its own) uses the state row');

// countyFips swaps in the county, an explicit rate still wins, an unknown county gets the state row.
const lp = doc.counties['08067'];
const r1 = OF.incomeRequiredForPrice(500000, Object.assign({ countyFips: '08067' }, base));
ok(Math.abs(r1.components.tax * 12 - 500000 * lp.property_tax_rate) < 0.01 && Math.abs(r1.components.ins * 12 - 500000 * lp.insurance_rate) < 0.01,
  'countyFips 08067 uses La Plata County\u2019s rates');
const r2 = OF.incomeRequiredForPrice(500000, Object.assign({ countyFips: '08067', propertyTaxRate: 0.01 }, base));
ok(Math.abs(r2.components.tax * 12 - 5000) < 0.01 && Math.abs(r2.components.ins * 12 - 500000 * lp.insurance_rate) < 0.01,
  'a rate the caller sets wins over the county\u2019s');
const r3 = OF.incomeRequiredForPrice(500000, Object.assign({ countyFips: '08999' }, base));
ok(Math.abs(r3.components.tax - r0.components.tax) < 1e-9, 'an unknown county gets the state row');
ok(OF.computeBuyerCapacity(100000, 0.8, { modelId: 'conservative_screening', countyFips: '08097' }).assumptions.insuranceRate === doc.counties['08097'].insurance_rate,
  'a model id with countyFips uses the county\u2019s rates');

// compareModels with a county in its overrides agrees with the direct calculation (Codex on #3551:
// the model's own state rates used to block the county swap).
const direct = OF.computeBuyerCapacity(100000, 0.8, { modelId: 'conservative_screening', countyFips: '08067' });
const cmp = OF.compareModels(100000, 0.8, ['conservative_screening'], { overrides: { countyFips: '08067' } })[0];
ok(cmp.maxPrice === direct.maxPrice && direct.maxPrice !== OF.computeBuyerCapacity(100000, 0.8, 'conservative_screening').maxPrice,
  'compareModels with countyFips matches computeBuyerCapacity (' + cmp.maxPrice + ')');
const cmpTax = OF.compareModels(100000, 0.8, ['conservative_screening'], { overrides: { countyFips: '08067', propertyTaxRate: 0.01 } })[0];
const directTax = OF.computeBuyerCapacity(100000, 0.8, { modelId: 'conservative_screening', countyFips: '08067', propertyTaxRate: 0.01 });
ok(cmpTax.maxPrice === directTax.maxPrice, 'compareModels keeps a caller\u2019s own tax rate over the county\u2019s');

// Sabotage: a typed default that drifts from the file fails the kernel check above.
const broken = src.replace('propertyTaxRate: ' + st.property_tax_rate + ',', 'propertyTaxRate: 0.0065,');
ok(broken !== src && !broken.includes('propertyTaxRate: ' + st.property_tax_rate + ','), 'sabotage: a drifted default is caught');

console.log(`  owner-costs: ${failures ? 'FAIL (' + failures + ')' : 'PASS'} (${checks} checks)`);
if (failures) process.exit(1);
