#!/usr/bin/env node
'use strict';
// O1 (#2164, release register 31 Dec 2026): reserves are uses. They never appear as a source or as money that
// closes the gap. Invented deal A only. Sabotage both ways: the check flags a reserve put among the sources,
// and a reserve raised by $100,000 (with the total cost) raises the gap by exactly $100,000.
const assert = require('node:assert/strict');
const ds = require('../js/deal-doh-schedules.js');
const pf = require('../js/deal-permanent-financing.js');
const { computeDeal } = require('../js/deal-engine.js');
const { inputsFor } = require('./helpers/deal-engine-inputs.cjs');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  PASS ' + name); }
  catch (err) { failed++; console.error('  FAIL ' + name + '\n' + (err && err.stack || err)); }
}
const RESERVE = /reserve/i;
// Every source the DOH sources-and-uses lists: whole-project sources and each activity's own.
function reserveSources(su) {
  const all = [].concat(su.general ? su.general.sources : [], ...(su.rows || []).map((r) => r.sources || []));
  return all.filter((s) => RESERVE.test(String(s.id)) || RESERVE.test(String(s.name)));
}
function views(i) {
  const r = computeDeal(i);
  const s = pf.summarize({ result: r, tranches: r.tranches || [], seniorLenderType: 'C' });
  return { r, s, su: ds.sourcesByActivity({ costSummary: r.costBasis.summary, financing: s, tranches: r.tranches, labels: pf.PROGRAM_LABELS }) };
}
function withReserve(extra) {
  const i = inputsFor('A');
  // A fixed federal request, so the credit is not resized to cover the larger cost.
  i.fields['dc-credit-requested'] = '900000';
  const line = i.costLines.find((l) => l.id === 'reserves');
  line.amount += extra;
  i.fields['dc-tdc'] = String(Number(i.fields['dc-tdc']) + extra);
  return i;
}

console.log('Reserves are uses, never sources');
test('the check catches a reserve put among the sources (sabotage)', () => {
  const { su } = views(inputsFor('A'));
  const bad = JSON.parse(JSON.stringify(su));
  bad.general.sources.push({ id: 'operating_reserve', name: 'Operating reserve', amount: 500000 });
  assert.equal(reserveSources(bad).length, 1);
});
test('no reserve is listed among the sources, though the deal has a $500,000 operating reserve', () => {
  const i = inputsFor('A');
  assert(i.costLines.find((l) => l.id === 'reserves').amount > 0, 'non-vacuous: the deal itemizes a reserve');
  const { su } = views(i);
  assert(su.general.sources.length > 0, 'non-vacuous: the sources list is filled');
  assert.deepEqual(reserveSources(su), []);
  const reservesRow = su.rows.find((r) => r.id === 'reserves');
  assert(reservesRow && reservesRow.cost > 0, 'the reserve is a use, on the reserves cost row');
});
test('raising the reserve by $100,000 raises the gap by exactly $100,000 and no source', () => {
  const base = views(withReserve(0)), more = views(withReserve(100000));
  assert(Math.abs((more.r.gapBeforeDeferred - base.r.gapBeforeDeferred) - 100000) < 0.01,
    'gap moved by ' + (more.r.gapBeforeDeferred - base.r.gapBeforeDeferred));
  assert(Math.abs(more.r.creditStack.federal - base.r.creditStack.federal) < 0.01, 'non-vacuous: the credit request is fixed');
  assert(Math.abs(more.su.totals.sources - base.su.totals.sources) < 0.01, 'the sources did not grow with the reserve: '
    + base.su.totals.sources + ' vs ' + more.su.totals.sources);
  assert.deepEqual(reserveSources(more.su), []);
});

console.log((failed ? 'FAIL' : 'PASS') + ': ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
