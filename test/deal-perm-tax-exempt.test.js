'use strict';
// Tax-exempt permanent loan (paul, 30 Nov 2026, "ok, include it"): a 4% deal may keep part of its
// tax-exempt bonds as the permanent loan. Picked, the first mortgage is sized at the tax-exempt rate
// entered; there is no default rate, and a 9% deal stays at the taxable rate. Invented inputs only.
const assert = require('node:assert/strict');
const { computeDeal } = require('../js/deal-engine');
const { inputsFor } = require('./helpers/deal-engine-inputs.cjs');

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('  PASS ' + name); }

function deal(fields, rate) {
  const i = inputsFor('A');
  Object.assign(i.fields, fields || {});
  i.creditRate = rate || 0.04;
  return i;
}

console.log('Tax-exempt permanent loan');

test('taxable by default: nothing changes', () => {
  const a = computeDeal(deal({})), b = computeDeal(deal({ 'dc-perm-kind': 'taxable', 'dc-te-rate': '5' }));
  assert.equal(a.permLoan.kind, 'taxable');
  assert.equal(a.mortgage, b.mortgage);
  assert.equal(b.permLoan.applied, false);
});

test('4% deal, tax-exempt at 5.25%: sized as if the senior rate were 5.25%', () => {
  const te = computeDeal(deal({ 'dc-perm-kind': 'tax_exempt', 'dc-te-rate': '5.25' }));
  const same = computeDeal(deal({ 'dc-rate': '5.25' }));
  const taxable = computeDeal(deal({}));
  assert.equal(te.permLoan.applied, true);
  assert.equal(te.permLoan.rate, 5.25);
  assert.equal(te.permLoan.taxableRate, 6.5);
  assert(Math.abs(te.mortgage - same.mortgage) < 0.01, te.mortgage + ' vs ' + same.mortgage);
  assert(te.mortgage > taxable.mortgage, 'a lower rate carries a larger loan');
});

test('4% deal, tax-exempt with no rate: the loan is unavailable with a reason, never a default', () => {
  const r = computeDeal(deal({ 'dc-perm-kind': 'tax_exempt', 'dc-te-rate': '' }));
  assert.equal(r.permLoan.applied, false);
  assert(/Enter the tax-exempt permanent rate/.test(r.permLoan.reason));
  assert(r.mortgage === null || r.mortgage === undefined || !Number.isFinite(r.mortgage), 'mortgage ' + r.mortgage);
  assert(/Enter the tax-exempt permanent rate/.test(r.unavailable.mortgage || ''), 'reason ' + r.unavailable.mortgage);
});

test('9% deal: tax-exempt is not applied and says why', () => {
  const r = computeDeal(deal({ 'dc-perm-kind': 'tax_exempt', 'dc-te-rate': '5.25' }, 0.09));
  const base = computeDeal(deal({}, 0.09));
  assert.equal(r.permLoan.applied, false);
  assert(/go with 4% deals/.test(r.permLoan.reason));
  assert.equal(r.mortgage, base.mortgage);
});

console.log('deal perm tax-exempt: PASS (' + passed + ' checks)');
