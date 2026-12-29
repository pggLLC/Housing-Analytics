'use strict';
// Assumptions check F57 (28 Dec 2026): when CHFA's gap calculation (Method Two, QAP 3.M.1) sets the federal
// credit, a credit price change moves the credit the deal needs, not its equity. The tornado's price bar must
// agree with the engine run at each end price, not with a fixed-credit formula. Invented test deals only.
const assert = require('assert');
const { computeDeal } = require('../js/deal-engine');
const { inputsFor } = require('./helpers/deal-engine-inputs.cjs');

function run(id, fields) {
  const i = inputsFor(id);
  i.fields['dc-grant-outside'] = '0';
  Object.assign(i.fields, fields || {});
  return computeDeal(i);
}

let checked = 0;
for (const id of ['A', 'B']) {
  const base = run(id);
  const t = base.tornado;
  assert(t, id + ': sensitivity runs');
  assert.strictEqual(base.costBasis.basis.gapMethod.binding, true, id + ': the test deal is one where the gap sets the credit');
  assert.strictEqual(t.creditByGap, true, id + ': the price bar reads the credit needed');
  // Agreement: the bar's ends equal a full engine run at each end price.
  const lo = run(id, { 'dc-equity-price': t.pLo.toFixed(2) });
  const hi = run(id, { 'dc-equity-price': t.pHi.toFixed(2) });
  assert(Math.abs(t.creditLo - lo.annualCredits) < 1, id + ': low-price credit matches the engine at $' + t.pLo.toFixed(2));
  assert(Math.abs(t.creditHi - hi.annualCredits) < 1, id + ': high-price credit matches the engine at $' + t.pHi.toFixed(2));
  assert(Math.abs(t.eqLo - lo.equity) < 1 && Math.abs(t.eqHi - hi.equity) < 1, id + ': equity at each end matches the engine');
  assert(t.creditLo > t.credit && t.creditHi < t.credit, id + ': a lower price needs more credit');
  checked++;
}

// An entered award fixes the credit, so the price moves the equity, as before.
const awarded = run('A', { 'dc-credit-awarded': '1300000' });
assert.strictEqual(awarded.tornado.creditByGap, false, 'an awarded credit keeps the equity swing');
const awLo = run('A', { 'dc-credit-awarded': '1300000', 'dc-equity-price': awarded.tornado.pLo.toFixed(2) });
assert(Math.abs(awarded.tornado.eqLo - awLo.equity) < 1, 'awarded: equity at the low price matches the engine');
checked++;

// At an end price where the credit needed reaches the other methods' limit, the engine caps the credit and the
// equity falls (Codex on #3534): the bar's end equity must still match the engine, and differ from the base.
const capped = run('A', { 'dc-rate': '9.0' });
assert.strictEqual(capped.tornado.creditByGap, true, 'capped case: the gap sets the credit');
const cLo = run('A', { 'dc-rate': '9.0', 'dc-equity-price': capped.tornado.pLo.toFixed(2) });
assert(Math.abs(capped.tornado.eqLo - cLo.equity) < 1, 'capped case: equity at the low price matches the engine');
assert(capped.equity - capped.tornado.eqLo > 1000, 'capped case: the low price loses equity (' + Math.round(capped.equity - capped.tornado.eqLo) + ')');
checked++;

assert(checked === 4, 'every case ran');
console.log('deal-tornado-gap-credit: ' + checked + ' cases pass');
