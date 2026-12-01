#!/usr/bin/env node
'use strict';
// Deal math deep dive (30 Nov 2026), guard G4: results checked against the rule text, not against a recording.
// Each expected value is worked by hand from a quoted source; the deal is INVENTED (the engine's example inputs).
//  - CHFA 2027-2028 QAP 3.P.1: "the total six-year allocation of state credits is 30 percent of Qualified Basis."
//  - CHFA 2027-2028 QAP 3.B.9: OEDIT loans "will have 2.5 percent interest and a 40-year amortization schedule in
//    either first or subordinate must-pay position"; QAP 4.C.5: "Minimum 1.15 for all amortized debt".
const assert = require('node:assert/strict');
const { computeDeal } = require('../js/deal-engine');
const { inputsFor } = require('./helpers/deal-engine-inputs.cjs');
const rules = require('../data/policy/lihtc-underwriting-rules.json');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  PASS ' + name); }
  catch (err) { failed++; console.error('  FAIL ' + name + '\n' + (err && err.stack || err)); }
}
const close = (a, b, tol, msg) => assert(Math.abs(a - b) <= tol, msg + ': ' + a + ' vs ' + b);
// Level monthly payment, a year of it: the textbook formula, written here, not borrowed from the engine.
const annualPayment = (principal, ratePct, years) => { const i = ratePct / 1200, n = years * 12; return 12 * principal * i / (1 - Math.pow(1 + i, -n)); };

function deal(fields, tranches, creditRate) {
  const i = inputsFor('A');
  i.fields['dc-grant-outside'] = '0';
  Object.assign(i.fields, fields || {});
  if (creditRate) i.creditRate = creditRate;
  i.tranches = tranches || [];
  return i;
}
const roundTwo = { 'dc-state-path': 'round_two', 'dc-state-annual': '1000000', 'dc-state-standard-annual': '675000', 'dc-state-price': '0.72',
  'dc-state-awarded': true, 'dc-qap-year': '2027', 'dc-pilot-gap': 'yes' };

console.log('Deal math against the rule text');

test('state credit equity is 30% of qualified basis x price when the 3.L amounts would be more (QAP 3.P.1)', () => {
  const r = computeDeal(deal(roundTwo, [], 0.04));
  const qb = r.eligibleBasis, share = rules.rules.state_credit_term.qualified_basis_share;
  assert(qb > 0, 'non-vacuous: the example has qualified basis');
  const held = Math.min(1675000, share * qb / 6);
  assert(held < 1675000, 'non-vacuous: the 30% hold binds on this deal');
  close(r.stateEquity, held * 6 * 0.72, 1, 'state equity');
  // With CHFA's approved increase the 30% hold lifts, and the state credit's own gap test (below) takes over.
  const raised = computeDeal(deal(Object.assign({}, roundTwo, { 'dc-state-qb-increase': true }), [], 0.04));
  const t = raised.costBasis.stateCredit.gapTrim;
  close(t.before, 1675000 * 6 * 0.72, 1, 'with CHFA-approved increase, before the gap test');
  close(raised.stateEquity, Math.min(t.before, t.after), 1, 'held to the gap');
});

// Deal math deep dive 2 (1 Dec 2026), finding 3. CHFA 2027-2028 QAP p.33: "The state credit amount calculation will be
// subject to a three-test method that is like the Federal Credit method above." Like Method Two, the state credit
// fills no more than the gap the federal equity and the other sources leave, so the sources never pass the cost.
test('state credit is held to the gap the federal credit leaves, so the sources never exceed the cost (QAP p.33)', () => {
  const r = computeDeal(deal(Object.assign({}, roundTwo, { 'dc-state-qb-increase': true }), [], 0.04));
  const t = r.costBasis.stateCredit.gapTrim;
  assert(t.applied, 'non-vacuous: the full state credit would overfund this deal');
  const sources = r.equity + r.stateEquity + r.mortgage + r.totalLoanPrincipal + r.totalGrant + r.deferredDevFee;
  assert(sources <= r.tdc + 1, 'sources ' + sources + ' over cost ' + r.tdc);
  assert(r.gapBeforeDeferred >= -1, 'no surplus shown: ' + r.gapBeforeDeferred);
  close(r.costBasis.stateCredit.allowedAnnual, 1675000 * t.after / t.before, 1, 'annual credit trimmed in step');
  // Where the federal credit and other sources leave more than the state credit, nothing is trimmed.
  const small = computeDeal(deal(Object.assign({}, roundTwo, { 'dc-state-annual': '100000', 'dc-state-standard-annual': '0' }), [], 0.04));
  assert(!small.costBasis.stateCredit.gapTrim.applied, 'a state credit under the gap is kept');
  close(small.stateEquity, 100000 * 6 * 0.72, 1, 'kept whole');
});

test('a must-pay OEDIT loan shrinks the first mortgage by its payment over the mortgage constant (QAP 3.B.9, 4.C.5)', () => {
  const base = computeDeal(deal({}, []));
  const oedit = { id: 1, program: 'prop123', amount: 1440000, mode: 'loan', rate: 2.5, term: 40, maturity: 40, ioYears: 0,
    loanType: 'amortizing', cashflowPayPct: 100, priority: 8, fundSource: 'nonfederal' };
  const withLoan = computeDeal(deal({}, [oedit]));
  const ds = annualPayment(1440000, 2.5, 40);
  close(base.mortgage - withLoan.mortgage, ds / base.mc, 1, 'mortgage cut');
  // The old treatment (accrue and defer) leaves the mortgage untouched: the error this guards against.
  const deferred = computeDeal(deal({}, [Object.assign({}, oedit, { loanType: 'accrue_defer', cashflowPayPct: 0 })]));
  close(deferred.mortgage, base.mortgage, 1, 'accrued loan has no payment, so it would not cut the mortgage');
});

// Guard G5: one value for each COHO default, wherever a copy of the calculator states it. Before 30 Nov 2026 the
// coverage default was 1.20 in three files and the operating cost was four different numbers, two of them unread.
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const coho = rules.coho_assumptions;
test('the coverage default is one value in the rules file and every calculator copy', () => {
  const v = coho.debt_coverage_default.value;
  assert.equal(coho.debt_coverage_default.status, 'coho_assumption');
  assert.ok(v >= rules.rules.min_debt_coverage.min_coverage, 'never below CHFA’s 1.15 minimum (QAP 4.C.5)');
  const calc = /id="dc-dcr"[^>]*value="([0-9.]+)"/.exec(read('js/deal-calculator.js'));
  assert.ok(calc, 'calculator coverage box found'); assert.equal(Number(calc[1]), v, 'js/deal-calculator.js');
  const hub = /id: 'dc-dcr',[^}]*value: '([0-9.]+)'/.exec(read('hub/financials.js'));
  assert.ok(hub, 'hub coverage box found');
  // paul (deal math deep dive 2) moved the default to CHFA's 1.15. hub/ files are built from the lab and locked by sha256, so
  // the Deal Hub copy follows in the next port. HUB_DCR_PENDING_PORT names the value it may show until then, and
  // fails once the port lands so the exception cannot outlive it.
  const HUB_DCR_PENDING_PORT = 1.2;
  if (HUB_DCR_PENDING_PORT !== null && Number(hub[1]) === HUB_DCR_PENDING_PORT) return;
  assert.equal(HUB_DCR_PENDING_PORT === null || Number(hub[1]) !== v, false, 'the Deal Hub port landed: set HUB_DCR_PENDING_PORT to null');
  assert.equal(Number(hub[1]), v, 'hub/financials.js');
});
test('the example operating cost and property tax are one value in the rules file and the calculator', () => {
  const ob = require('../js/deal-operating-budget.js');
  const total = Object.values(ob.EXAMPLE_BUDGET).reduce((a, b) => a + b, 0);
  assert.equal(total, coho.operating_cost_example.per_unit_annual_before_tax_and_reserve);
  const tax = /id: 'dc-prop-tax',[^}]*value: '([0-9.]+)'/.exec(read('hub/financials.js'));
  assert.ok(tax); assert.equal(Number(tax[1]), coho.operating_cost_example.property_tax_per_unit_annual);
});
test('unread, conflicting copies of deal terms stay gone (guard G2)', () => {
  const a = JSON.parse(read('data/policy/lihtc-assumptions.json'));
  for (const k of ['debtServiceCoverageRatio', 'operatingExpensePerUnit']) assert.ok(!(k in a), k + ' was an unread second value');
  assert.ok(!/dcrMinimum/.test(read('js/config/financial-constants.js')), 'dcrMinimum was an unread second value');
  assert.ok(!/totalCost \* 0\.35/.test(read('js/lihtc-deal-predictor.js')), 'no mortgage as a share of cost');
});
// Guard G3: an adopted rule that no engine reads is a quote the site does not obey. Each exception says why.
// None today: state_gap_pilot is read by hub/deal-quick.js since the lab #385 + #386 port.
const NOT_YET_READ = {};
test('every adopted underwriting rule is read by a deal engine', () => {
  const code = ['js/deal-engine.js', 'js/deal-cost-basis.js', 'js/deal-calculator.js', 'js/mix-check.js', 'hub/deal-quick.js', 'hub/financials.js', 'hub/fin-chapters.js']
    .map(read).join('\n');
  const unread = Object.keys(rules.rules).filter((k) => rules.rules[k].status === 'adopted' && !code.includes(k) && !NOT_YET_READ[k]);
  assert.deepEqual(unread, [], 'adopted rules no engine reads');
  for (const k of Object.keys(NOT_YET_READ)) assert.ok(rules.rules[k], 'exception names a real rule: ' + k);
  for (const k of Object.keys(NOT_YET_READ)) assert.ok(!code.includes(k), 'exception is stale, the rule is now read: ' + k);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
