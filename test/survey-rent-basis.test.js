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
for (const [geoid, c] of Object.entries(util.counties).concat([['08', util.state]])) {
  if (c.unavailable_reason) { ok(c.tenant_utilities_monthly === null, geoid + ' unavailable has no figure'); continue; }
  const want = Math.round((c.aggregate_gross_rent - c.aggregate_contract_rent) / c.units_cash_rent);
  ok(c.tenant_utilities_monthly === want, geoid + ' utilities = (gross - contract) / units paying cash rent');
  ok(c.tenant_utilities_monthly > 0 && c.tenant_utilities_monthly < 1000, geoid + ' a monthly figure');
}
// Every county a survey area stands for has an estimate, so each area can be put on a gross basis.
for (const a of survey.areas) for (const f of a.counties || []) ok(util.counties[f] && util.counties[f].tenant_utilities_monthly > 0, a.name + ' county ' + f + ' has an estimate');
console.log('survey-rent-basis: ' + checks + ' checks pass');
