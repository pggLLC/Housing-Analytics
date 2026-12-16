'use strict';
// CHFA's apartment survey quotes asking rents before concessions and does not
// track utilities; CHFA's limits and the Census's gross rent include them.
// The survey file says which basis it is on, and the tenant-paid utilities
// estimate that brings a survey rent to a gross basis reconciles with its
// Census aggregates (COHO methods review, item 4).
const assert = require('node:assert/strict');
const survey = require('../data/market/chfa_apartment_survey_co.json');
const util = require('../data/market/acs_tenant_utilities_co.json');
let checks = 0;
const ok = (c, m) => { assert(c, m); checks++; };

ok(survey.meta.rent_basis === 'asking_before_concessions_utilities_not_tracked', 'the survey file names its rent basis');
ok(!/^Gross rents/.test(survey.meta.rents), 'the survey rents are not labelled as gross rents on the CHFA basis');

ok(Object.keys(util.counties).length === 64 && util.state, 'every county and the state');
const isCount = (v) => Number.isInteger(v) && v >= 0;
for (const [geoid, c] of Object.entries(util.counties).concat([['08', util.state]])) {
  const inputs = [c.aggregate_gross_rent, c.aggregate_contract_rent, c.units_cash_rent];
  if (c.unavailable_reason) { ok(c.tenant_utilities_monthly === null, geoid + ' unavailable has no figure'); continue; }
  ok(inputs.every(isCount) && c.units_cash_rent > 0, geoid + ' has a figure only when all three Census inputs are published');
  const want = Math.round((c.aggregate_gross_rent - c.aggregate_contract_rent) / c.units_cash_rent);
  ok(c.tenant_utilities_monthly === want, geoid + ' utilities = (gross - contract) / units paying cash rent');
  ok(c.tenant_utilities_monthly > 0 && c.tenant_utilities_monthly < 1000, geoid + ' a monthly figure');
}
// Every county a survey area stands for has an estimate, so each area can be put on a gross basis.
for (const a of survey.areas) for (const f of a.counties || []) ok(util.counties[f] && util.counties[f].tenant_utilities_monthly > 0, a.name + ' county ' + f + ' has an estimate');

// The builder on made-up rows (not Census records): a county whose aggregate the Census did not publish gets no figure
// and a reason, never one made from a zero.
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const built = JSON.parse(execFileSync('python3', ['-c', `
import io, json, sys
sys.path.insert(0, 'scripts/market')
import build_acs_tenant_utilities as b
fips = ['%03d' % (2 * i + 1) for i in range(64)]
config = {'counties': [{'geoid': '08' + f, 'label': 'County ' + f} for f in fips]}
def table(col, vals):
    rows = ['GEO_ID|' + col, '0400000US08|' + vals.get('08', '9000')]
    rows += ['0500000US08%s|%s' % (f, vals.get(f, '9000')) for f in fips]
    return io.StringIO('\\n'.join(rows))
streams = {
    'b25065': table('B25065_E001', {'08': '150000', '001': '150000', '003': '150000', '005': '150000'}),
    'b25060': table('B25060_E001', {'08': '100000', '001': '-666666666', '003': '100000', '005': '', '007': '9000'}),
    'b25063': table('B25063_E002', {'08': '100', '001': '100', '003': '-666666666', '005': '100'}),
}
print(json.dumps(b.build(streams, config)))
`], { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' }));
ok(built.state.tenant_utilities_monthly === 500, 'builder: (gross - contract) / units on published inputs');
for (const g of ['08001', '08003', '08005']) {
  const c = built.counties[g];
  ok(c.tenant_utilities_monthly === null && c.unavailable_reason === 'tenant_utilities_unavailable', 'builder: ' + g + ' with an unpublished input has no figure and a reason');
}
ok(built.counties['08007'].tenant_utilities_monthly === 0 && built.counties['08007'].unavailable_reason === null, 'builder: gross equal to contract is a published zero, not missing');
console.log('survey-rent-basis: ' + checks + ' checks pass');
