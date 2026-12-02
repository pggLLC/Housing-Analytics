'use strict';
// Two gaps (issue #2163 item 3; paul, 30 Nov 2026): the funding gap counts every soft source entered;
// gapCommitted counts only sources marked committed. A source with no status is pending, never committed.
// Invented inputs only.
const assert = require('node:assert/strict');
const { computeDeal } = require('../js/deal-engine');
const { inputsFor } = require('./helpers/deal-engine-inputs.cjs');

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('  PASS ' + name); }
const close = (a, b, msg) => assert(Math.abs(a - b) < 0.5, msg + ': ' + a + ' vs ' + b);

function deal(tranches, fields) {
  const i = inputsFor('A');
  i.fields['dc-grant-outside'] = '0';
  Object.assign(i.fields, fields || {});
  i.tranches = tranches.map((t, n) => Object.assign({ id: n + 1, rate: 0, term: 30, maturity: 30, ioYears: 0,
    loanType: 'cash_flow', cashflowPayPct: 50, priority: 5 + n, fundSource: 'nonfederal', mode: 'loan' }, t));
  return i;
}

console.log('Two gaps: committed money only vs every source entered');

test('every source committed: one gap, nothing left out', () => {
  const r = computeDeal(deal([{ program: 'chfa_htf', amount: 800000, status: 'committed' }]));
  assert.equal(r.gapCommitted.same, true);
  assert.equal(r.gapCommitted.pending.length, 0);
  assert.equal(r.gapCommitted.gap, r.gap);
});

test('a pending cash-flow loan: the committed gap is the engine rerun without it', () => {
  const both = [{ program: 'chfa_htf', amount: 800000, status: 'committed' }, { program: 'prop123', amount: 1500000, status: 'pending' }];
  const r = computeDeal(deal(both));
  const alone = computeDeal(deal([both[0]]));
  assert.equal(r.gapCommitted.same, false);
  assert.deepEqual(r.gapCommitted.pending.map(p => [p.program, p.amount]), [['prop123', 1500000]]);
  close(r.gapCommitted.gap, alone.gap, 'committed gap equals the deal without the pending source');
  assert(r.gapCommitted.gap >= r.gap, 'leaving money out never shrinks the gap');
});

test('credit awarded and no fee deferred: a pending $1.5M cash-flow loan widens the gap by $1.5M', () => {
  // An awarded credit stops the credit being sized to the need, so the gap can show; nothing is deferred.
  const f = { 'dc-deferred-pct': '0', 'dc-credit-awarded': '1000000' };
  const r = computeDeal(deal([{ program: 'prop123', amount: 1500000, status: 'pending' }], f));
  assert.equal(r.deferredDevFee, 0, 'nothing deferred');
  assert(r.gap > 0, 'a gap shows');
  close(r.gapCommitted.gap - r.gap, 1500000, 'difference is the pending loan');
});

test('the gap holds only when something else fills the hole, and the result says what: gap change + equity rise + fee rise = pending loan', () => {
  // Credit sized to need (no award entered): leaving out a $1.5M cash-flow loan is covered by more credit equity.
  const r = computeDeal(deal([{ program: 'prop123', amount: 1500000, status: 'pending' }]));
  const g = r.gapCommitted;
  assert(Number.isFinite(g.equityRise) && Number.isFinite(g.deferredFeeRise), 'both offsets reported');
  close((g.gap - r.gap) + g.equityRise + g.deferredFeeRise, 1500000, 'sources still add up without the pending loan');
  // With the credit awarded and no fee deferred, nothing else can rise: the gap takes all of it.
  const fixed = computeDeal(deal([{ program: 'prop123', amount: 1500000, status: 'pending' }], { 'dc-deferred-pct': '0', 'dc-credit-awarded': '1000000' }));
  close(fixed.gapCommitted.equityRise, 0, 'awarded credit does not grow');
  close(fixed.gapCommitted.deferredFeeRise, 0, 'no fee deferred');
});

test('a source with no status counts as pending', () => {
  const r = computeDeal(deal([{ program: 'home', amount: 500000 }]));
  assert.equal(r.gapCommitted.same, false);
  assert.equal(r.gapCommitted.pending.length, 1);
});

test('an empty pending row leaves nothing out', () => {
  const r = computeDeal(deal([{ program: 'home', amount: 0, status: 'pending' }]));
  assert.equal(r.gapCommitted.same, true);
});

console.log('deal gap committed: PASS (' + passed + ' checks)');
