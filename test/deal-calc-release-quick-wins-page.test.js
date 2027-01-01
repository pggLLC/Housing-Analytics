#!/usr/bin/env node
'use strict';
// Release register quick wins (31 Dec 2026) on the real Deal Calculator page (jsdom, invented Adams County deal):
// W1 (#2165) the deferred-fee note never says "balanced" when cash flow leaves the fee unpaid after CHFA's 15-year
// review, and still does when it is repaid; X1 (#2169) coverage shows three decimals from the unrounded value.
const assert = require('node:assert/strict');
const { openPage, setField, close } = require('./helpers/deal-calculator-page.cjs');
let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  PASS ' + name); }
  catch (err) { failed++; console.error('  FAIL ' + name + '\n' + (err && err.stack || err)); }
}
async function deal() {
  const p = await openPage('');
  setField(p, 'dc-county-select', '08001');
  await new Promise((r) => setTimeout(r, 600));
  p.w.__DealCalc.recalculate();
  return p;
}
const note = (p) => { const n = p.d.getElementById('dc-deferred-auto-note'); return n.hidden ? '' : n.textContent.replace(/\s+/g, ' ').trim(); };

(async () => {
  console.log('Deal Calculator release quick wins');
  await test('W1: a fee cash flow repays reads balanced (sabotage the other way)', async () => {
    const p = await deal();
    const dfr = p.w.__DealCalc.getResult().costBasis.deferredFee;
    assert(p.w.__DealCalc.getResult().autoBalance && dfr.fee > 0 && dfr.passes === true, 'non-vacuous: an auto-balanced fee that is repaid');
    assert.match(note(p), /Auto-balanced/);
    close(p);
  });
  await test('W1: a deferred fee not repaid within 15 years never reads "balanced", and says what is still owed', async () => {
    const p = await deal();
    // Defer up to the whole fee with the 15-year limit off, and weaker cash flow (20% vacancy).
    setField(p, 'dc-deferred-repay-cap', false); setField(p, 'dc-deferred-pct', 100); setField(p, 'dc-vacancy', 20);
    p.w.__DealCalc.recalculate();
    const dfr = p.w.__DealCalc.getResult().costBasis.deferredFee;
    assert(dfr.passes === false && dfr.owed > 0, 'non-vacuous: cash flow leaves part of the fee unpaid');
    const text = note(p);
    assert(text.length > 0, 'the note shows');
    assert(!/balanced/i.test(text), 'the note says balanced: ' + text);
    assert(text.includes('unpaid after year ' + dfr.years), text);
    assert(text.includes('$' + Math.round(dfr.owed).toLocaleString('en-US')), 'names the amount still owed: ' + text);
    // Heavier still, the cap binds: the hit-cap note carries the same warning.
    setField(p, 'dc-vacancy', 25); p.w.__DealCalc.recalculate();
    assert(/Hit cap/.test(note(p)) && /unpaid after year/.test(note(p)) && !/balanced/i.test(note(p)), note(p));
    close(p);
  });
  await test('X1: coverage shows three decimals, from the unrounded value', async () => {
    const p = await deal();
    // Weaker rents, so coverage under stress is not a round target figure.
    setField(p, 'dc-vacancy', 12); p.w.__DealCalc.recalculate();
    const r = p.w.__DealCalc.getResult();
    const ids = ['dc-r-dscr-base', 'dc-all-must-pay-dscr', 'dc-r-stress-vac5-dscr'];
    const shown = ids.map((id) => [id, (p.d.getElementById(id) || {}).textContent]).filter(([, t]) => t && t !== '—');
    assert(shown.length >= 2, 'non-vacuous: coverage figures shown: ' + JSON.stringify(shown));
    shown.forEach(([id, t]) => assert.match(t, /^\d+\.\d{3}x$/, id + ' reads ' + t));
    const stressed = r.stress && r.stress.vac5 && r.stress.vac5.dscr;
    assert(Number.isFinite(stressed) && Math.round(stressed * 100) !== stressed * 100, 'non-vacuous: an unrounded stressed coverage');
    assert.equal(p.d.getElementById('dc-r-stress-vac5-dscr').textContent, stressed.toFixed(3) + 'x', 'shown from the unrounded value');
    const csv = p.w.__DealCalcShare.buildCsv(p.w.__DealCalcShare.buildSnapshot());
    const covRows = csv.split('\n').filter((l) => /^"(dscr|allMustPayDscr|stress[A-Za-z0-9]*Dscr)"/.test(l));
    assert(covRows.length > 0, 'non-vacuous: the CSV has coverage rows');
    covRows.forEach((l) => assert(!/\b\d+\.\d\dx\b/.test(l), 'a CSV coverage row has two decimals: ' + l));
    close(p);
  });
  console.log((failed ? 'FAIL' : 'PASS') + ': ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
