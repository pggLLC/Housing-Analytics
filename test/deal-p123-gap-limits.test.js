'use strict';
// Assumptions check F49 (28 Dec 2026): the Prop 123 LIHTC gap loan is sized to the least of 1.05 coverage on all
// must-pay debt, 10% of total project cost and $6,000,000 (Concessionary Debt LIHTC Gap Finance Guidelines,
// 18 Oct 2026). The checks must agree with the engine's own all-must-pay coverage and cost. They are the open
// round's limits: a QAP 3.B.9 pilot award (a fixed amount a home) is not held to them (Codex on #3534).
// Invented deals only.
const assert = require('assert');
const { computeDeal, dealChecks } = require('../js/deal-engine');
const { inputsFor } = require('./helpers/deal-engine-inputs.cjs');

function run(amount, fields, pathway) {
  const i = inputsFor('A');
  i.fields['dc-grant-outside'] = '0';
  Object.assign(i.fields, fields || {});
  i.tranches = [{ id: 1, program: 'prop123', pathway: pathway === undefined ? 'open_round' : pathway, amount: amount, mode: 'loan', rate: 2.5, term: 30, loanType: 'amortizing', priority: 2 }];
  const r = computeDeal(i);
  const c = dealChecks(r).items;
  return { r, cov: c.find(x => x.id === 'p123_coverage'), size: c.find(x => x.id === 'p123_size') };
}

// A sized first mortgage and a modest loan: coverage agrees with the engine's figure.
const ok = run(500000);
assert(ok.cov && ok.size, 'both Prop 123 checks appear when the loan is in the deal');
assert(Number.isFinite(ok.r.allMustPayDSCR), 'the engine has all-must-pay coverage');
assert.strictEqual(ok.cov.status, ok.r.allMustPayDSCR >= 1.05 ? 'pass' : 'fail', 'coverage status follows the engine figure');
assert(ok.cov.detail.includes(ok.r.allMustPayDSCR.toFixed(2)), 'the detail shows the engine coverage');
assert.strictEqual(ok.size.status, 'pass', '$500,000 is inside 10% of cost and $6,000,000');

// A typed first mortgage large enough to push all must-pay coverage under 1.05: flagged.
const big = run(500000, { 'dc-senior-mode': 'entered', 'dc-senior-amount': String(Math.round(ok.r.mortgage * 1.3)) });
assert(big.r.allMustPayDSCR < 1.05, 'the typed mortgage takes coverage under 1.05 (' + big.r.allMustPayDSCR.toFixed(3) + ')');
assert.strictEqual(big.cov.status, 'fail', 'coverage under 1.05 fails');
assert(/typed/.test(big.cov.detail), 'the detail says the mortgage is typed');

// Above 10% of cost: the size check fails, against the engine's own cost.
const over = run(Math.round(ok.r.tdc * 0.11));
assert.strictEqual(over.size.status, 'fail', 'a loan above 10% of cost fails');
assert(over.size.detail.includes(Math.round(Math.min(0.1 * ok.r.tdc, 6e6)).toLocaleString('en-US')), 'the limit shown is 10% of the engine cost');

// No Prop 123 loan: no checks.
const none = inputsFor('B'); none.fields['dc-grant-outside'] = '0';
assert(!dealChecks(computeDeal(none)).items.some(x => /^p123_/.test(x.id)), 'no Prop 123 checks without the loan');
// A pilot award (QAP 3.B.9: $40,000 a home up to $2,250,000 in 2027 Round One): no open-round limits, even
// above 10% of cost; a row with no route is read as the pilot, the row's default.
const pilot = run(2250000, {}, 'pilot');
assert(!pilot.cov && !pilot.size, 'a pilot award is not held to the open-round limits');
const unset = run(2250000, {}, null);
assert(!unset.cov && !unset.size, 'a row with no route is the pilot award');
assert.strictEqual(run(2250000).size.status, 'fail', 'the same amount on the open round fails 10% of cost');
console.log('deal-p123-gap-limits: 5 cases pass');
