'use strict';
// paul 29 Nov: before a county is picked, the credit rows say "pick a county",
// not "the first mortgage is not available".
const assert = require('node:assert/strict');
const { computeDeal } = require('../js/deal-engine.js');
const { inputsFor } = require('./helpers/deal-engine-inputs.cjs');

const noCounty = inputsFor('A');
noCounty.countyFips = null; noCounty.amiLimitsByBr = null; noCounty.amiLimits = null;
const before = JSON.stringify(computeDeal(noCounty));
assert.match(before, /Pick a county first\. The first mortgage needs its rent limits\./, 'no county: the credit reason names the fix');
assert.doesNotMatch(before, /The first mortgage is not available, so the gap calculation cannot run\./, 'no county: the old reason is gone');

const withCounty = JSON.stringify(computeDeal(inputsFor('A')));
assert.doesNotMatch(withCounty, /Pick a county first/, 'a county is picked: no pick-a-county reason');
console.log('deal-calc-pre-county-reason: PASS');
