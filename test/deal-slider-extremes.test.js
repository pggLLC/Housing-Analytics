#!/usr/bin/env node
'use strict';
// Slider check (deal math deep dive 2, paul: "each one slider, checked against every other, and the regs").
// Pushes every Deal Calculator input to both ends of the page's own range, alone and in every pair, plus random
// mixes, on a 9% and a 4% deal. Whenever a CHFA rule breaks, the result must say so: in the engine's own check
// or in the deal checks list. Check only: it changes no input and no figure. Every deal figure here is INVENTED
// (test/helpers/deal-engine-inputs.cjs).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { computeDeal, dealChecks } = require('../js/deal-engine.js');
const { inputsFor } = require('./helpers/deal-engine-inputs.cjs');

// [field, low, high]: the page's min and max; where the page has no max, a high value a user can still type.
const RANGES = [
  ['dc-tdc', 1000000, 100000000], ['dc-units', 1, 300], ['dc-vacancy', 0, 50], ['dc-opex', 100, 2000],
  ['dc-prop-tax', 0, 5000], ['dc-rep-reserve', 0, 1500], ['dc-deferred-pct', 0, 100], ['dc-dcr', 1.15, 2.0],
  ['dc-rate', 3, 12], ['dc-term', 1, 50], ['dc-equity-price', 0.5, 1.2], ['dc-tax-exempt', 0, 100],
  ['dc-credit-awarded', 0, 5000000], ['dc-state-annual', 0, 5000000], ['dc-state-price', 0, 1.5],
  ['dc-exit-cap', 3, 12], ['dc-gsf-efficiency', 0.5, 1],
];

function run(over, base) {
  const i = inputsFor('A');
  if (base === '4') { Object.assign(i.fields, { 'dc-rate-9': false, 'dc-rate-4': true, 'dc-bond-amount': '11000000' }); i.creditRate = 0.04; }
  for (const [k, v] of Object.entries(over)) i.fields[k] = String(v);
  if (over['dc-equity-price'] != null) i.equityPriceDefault = Number(over['dc-equity-price']);
  return computeDeal(i);
}
const fin = (x) => typeof x === 'number' && Number.isFinite(x);

// Each rule: [name, broken(r) -> bool, said(r, checks) -> bool]. "said" is where the page tells the reader.
const RULES = [
  ['coverage at least 1.15 (QAP 4.C.5)', (r) => fin(r.costBasis.underwriting.minimum.lowest) && r.costBasis.underwriting.minimum.lowest < 1.15 - 1e-9,
    (r, c) => r.costBasis.underwriting.minimum.passes === false && c.min_dcr && c.min_dcr.status === 'fail'],
  ['vacancy at least 7% (QAP 4.C)', (r) => miss(r, 'pro_forma_vacancy'), (r, c) => c.pro_forma_vacancy && c.pro_forma_vacancy.status === 'fail'],
  ['operating cost at least $4,500 (QAP 4.C.4)', (r) => miss(r, 'pupa_minimum'), (r, c) => c.pupa_minimum && c.pupa_minimum.status === 'fail'],
  ['replacement reserve at least $350 (QAP 4.B)', (r) => miss(r, 'replacement_reserve_minimum'), (r, c) => c.replacement_reserve_minimum && c.replacement_reserve_minimum.status === 'fail'],
  ['sources no more than the cost (QAP 3.M.1)', (r) => fin(r.gapBeforeDeferred) && r.gapBeforeDeferred < -0.5,
    (r, c) => (c.sources_over_cost && c.sources_over_cost.status === 'look') || (c.surplus && c.surplus.status === 'look')],
  ['9% award within the per-project limit (QAP 3.L)', (r) => { const b = r.costBasis.basis; return r.creditType !== '4' && b.cap.applied && b.creditForEquityBasis === 'awarded' && b.creditForEquity > b.cap.amount + 0.5; },
    (r, c) => c.federal_cap && c.federal_cap.status === 'fail'],
  ['mortgage smaller than the cost', (r) => fin(r.mortgage) && fin(r.tdc) && r.mortgage > r.tdc + 0.5, (r, c) => c.mortgage_over_cost && c.mortgage_over_cost.status === 'look'],
  ['deferred fee repaid in 15 years (QAP 2.B)', (r) => r.costBasis.deferredFee && r.costBasis.deferredFee.passes === false, (r, c) => c.deferred_fee && c.deferred_fee.status === 'fail'],
  ['no unexplained NaN', (r) => ['mortgage', 'equity', 'gap', 'noi'].some((k) => Number.isNaN(r[k]) && !(r.unavailable && Object.keys(r.unavailable).some((u) => u.indexOf(k) === 0))), () => false],
];
function miss(r, key) { const it = (r.costBasis.chfaMinimums.items || []).find((x) => x.key === key); return !!(it && it.passes === false); }

function cases() {
  const out = [];
  for (const base of ['9', '4']) {
    out.push([{}, base]);
    for (const [k, lo, hi] of RANGES) for (const v of [lo, hi]) out.push([{ [k]: v }, base]);
    for (let a = 0; a < RANGES.length; a++) for (let b = a + 1; b < RANGES.length; b++)
      for (const va of [RANGES[a][1], RANGES[a][2]]) for (const vb of [RANGES[b][1], RANGES[b][2]]) out.push([{ [RANGES[a][0]]: va, [RANGES[b][0]]: vb }, base]);
    let seed = base === '9' ? 7 : 11; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let n = 0; n < 500; n++) { const o = {}; for (const [k, lo, hi] of RANGES) if (rnd() < 0.6) o[k] = +(lo + (hi - lo) * rnd()).toFixed(2); out.push([o, base]); }
  }
  return out;
}

test('every slider at its ends, alone, in pairs and in random mixes: no CHFA rule breaks unsaid', () => {
  const silent = [];
  let runs = 0;
  for (const [over, base] of cases()) {
    const r = run(over, base); runs++;
    const c = {}; for (const x of dealChecks(r).items) c[x.id] = x;
    for (const [name, broken, said] of RULES) if (broken(r) && !said(r, c) && silent.length < 10) silent.push(base + '% ' + JSON.stringify(over) + ': ' + name);
  }
  assert.ok(runs > 2000, 'ran ' + runs);
  assert.deepEqual(silent, [], 'rule broken with nothing said');
});

test('an awarded 9% credit above CHFA\'s limit fails the check', () => {
  const r = run({ 'dc-credit-awarded': 2500000 }, '9');
  const x = dealChecks(r).items.find((i) => i.id === 'federal_cap');
  assert.equal(x && x.status, 'fail');
  assert.match(x.detail, /\$2,500,000 a year/);
  assert.ok(!dealChecks(run({}, '9')).items.some((i) => i.id === 'federal_cap'), 'no flag at the default');
});

test('sources above the cost and a mortgage above the cost are flagged, with figures unchanged', () => {
  const over = { 'dc-tdc': 1000000, 'dc-credit-awarded': 0 };
  const r = run(over, '9');
  const ids = dealChecks(r).items.map((i) => i.id);
  assert.ok(r.mortgage > r.tdc && ids.includes('mortgage_over_cost'));
  assert.ok(r.gapBeforeDeferred < 0 && ids.includes('sources_over_cost'));
  assert.equal(run(over, '9').mortgage, r.mortgage, 'the check changes no figure');
});
