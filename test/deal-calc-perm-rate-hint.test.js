'use strict';

// The Deal Calculator's perm-rate hint is the live FRED 10-year Treasury plus
// the spread data/policy/lihtc-assumptions.json states (2026-10). It replaced
// a typed "Freddie Mac outlook" snapshot whose figures had no citable source.
// The hint must agree with those two files, an untouched rate field starts
// at it (live-market-rates.js no longer sets a second, mortgage-based rate), and an unknown 10-year must show
// no hint at all rather than a rate built on 0.

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const root = path.join(__dirname, '..');
const read = (rel) => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
const FRED = read('data/fred-data.json');
const ASSUMPTIONS = read('data/policy/lihtc-assumptions.json');

function latestDgs10(doc) {
  const obs = doc.series.DGS10.observations || doc.series.DGS10.data;
  for (let i = obs.length - 1; i >= 0; i--) {
    const n = Number(obs[i].value);
    if (obs[i].value !== '.' && obs[i].value !== '' && Number.isFinite(n) && n > 0) return { value: n, date: obs[i].date };
  }
  return null;
}

async function render(fred, typedRate, beforeFred) {
  const dom = new JSDOM('<!DOCTYPE html><body><div id="dealCalcMount"></div></body>', { url: 'http://localhost/deal-calculator.html' });
  global.window = dom.window;
  global.document = dom.window.document;
  global.HTMLElement = dom.window.HTMLElement;
  global.Event = dom.window.Event;
  window.COHO_DEFAULTS = { creditRate9Pct: 0.09, creditRate4Pct: 0.04, equityPrice9Pct: 0.82, equityPrice4Pct: 0.83 };
  window.DealCalculatorMath = require('../js/deal-calculator-math.js');
  global.fetch = window.fetch = (url) => {
    const u = String(url);
    if (u.includes('fred-data.json') && beforeFred) beforeFred();
    // The user types a rate before the FRED file arrives.
    if (u.includes('fred-data.json') && typedRate != null) {
      const el = document.getElementById('dc-rate');
      el.value = typedRate;
      el.dispatchEvent(new window.Event('input', { bubbles: true }));
    }
    if (u.includes('fred-data.json')) return Promise.resolve({ ok: true, json: () => Promise.resolve(fred) });
    if (u.includes('lihtc-assumptions.json')) return Promise.resolve({ ok: true, json: () => Promise.resolve(ASSUMPTIONS) });
    return Promise.reject(new Error('fixture fetch disabled'));
  };
  delete require.cache[require.resolve('../js/deal-calculator.js')];
  require('../js/deal-calculator.js');
  document.dispatchEvent(new Event('DOMContentLoaded', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 450));
  return dom.window.document;
}

(async () => {
  console.log('\nDeal Calculator perm-rate hint tests');
  console.log('='.repeat(40));
  const t10 = latestDgs10(FRED);
  const spread = ASSUMPTIONS.permRateSpreadOverTreasury.spreadPct;
  assert(t10, 'the committed FRED file has a 10-year value to check against');
  assert(spread >= 0, 'the assumptions file states a spread');

  const doc = await render(FRED);
  const hint = doc.getElementById('dc-perm-hint');
  assert(hint, 'hint renders from the data files');
  assert.strictEqual(hint.textContent, (t10.value + spread).toFixed(2) + '%', 'hint = latest FRED 10-year + stated spread');
  assert(doc.getElementById('dc-freddie-benchmark').textContent.includes(t10.date), 'hint shows the 10-year observation date');
  assert.strictEqual(doc.getElementById('dc-perm-spread').value, spread.toFixed(2), 'spread input starts at the stated spread');
  assert.strictEqual(doc.getElementById('dc-rate').value, (t10.value + spread).toFixed(2),
    'an untouched rate field starts at the hint, so the page shows one rate rule');
  assert(!doc.getElementById('dc-perm-spread').closest('label[for], label').querySelector('#dc-rate'), 'spread input is not inside the Interest Rate label');
  assert.strictEqual(doc.getElementById('dc-perm-rate-placeholder'), null, 'no placeholder note when the 10-year value loads');
  assert.strictEqual(doc.getElementById('dc-assump-rate').textContent, (t10.value + spread).toFixed(2) + '%', 'a sourced rate carries no placeholder label');

  doc.getElementById('dc-perm-spread').value = '2.00';
  doc.getElementById('dc-perm-spread').dispatchEvent(new window.Event('input'));
  assert.strictEqual(hint.textContent, (t10.value + 2).toFixed(2) + '%', 'editing the spread updates the hint');
  doc.getElementById('dc-freddie-apply').click();
  assert.strictEqual(doc.getElementById('dc-rate').value, (t10.value + 2).toFixed(2), 'apply writes the hinted rate');

  const typed = await render(FRED, '5.75');
  assert.strictEqual(typed.getElementById('dc-rate').value, '5.75', 'a rate the user typed is never overwritten');
  // Typing the placeholder value itself still counts as the user's rate.
  const typedDefault = await render(FRED, '6.5');
  assert.strictEqual(typedDefault.getElementById('dc-rate').value, '6.5', 'a typed 6.5 is kept, not mistaken for the placeholder');
  // A shared link restores its rate before FRED arrives: the restored rate stands.
  const shared = await render(FRED, null, () => {
    window.history.replaceState(null, '', '#v=1&rate=6.25');
    window.__DealCalc.beginSharedScenario();
    document.getElementById('dc-rate').value = '6.25';
  });
  assert.strictEqual(shared.getElementById('dc-rate').value, '6.25', 'a shared scenario\'s rate is not overwritten by the hint');
  // A shared link with no rate (a For-sale deal file leaves rental inputs out; release check 2 Dec 2026) takes the
  // hint, as a fresh page does, rather than keeping the field default.
  const noRate = await render(FRED, null, () => {
    window.history.replaceState(null, '', '#v=1&mode-rental=ownership&units=60');
    window.__DealCalc.beginSharedScenario();
  });
  assert.strictEqual(noRate.getElementById('dc-rate').value, (t10.value + spread).toFixed(2), 'a shared link without a rate takes today\'s hinted rate');

  // FRED's "." (no value that day) is skipped, never read as 0.
  const dotted = JSON.parse(JSON.stringify(FRED));
  const obs = dotted.series.DGS10.observations || dotted.series.DGS10.data;
  obs.push({ date: '2099-01-01', value: '.' });
  const doc2 = await render(dotted);
  assert.strictEqual(doc2.getElementById('dc-perm-hint').textContent, (t10.value + spread).toFixed(2) + '%', 'a "." observation is skipped');

  // No usable 10-year: no hint and no button, not a rate built on zero.
  const empty = JSON.parse(JSON.stringify(FRED));
  (empty.series.DGS10.observations ? empty.series.DGS10.observations : empty.series.DGS10.data).forEach((o) => { o.value = '.'; });
  const doc3 = await render(empty);
  assert.strictEqual(doc3.getElementById('dc-perm-hint'), null, 'no hint without a 10-year value');
  assert.strictEqual(doc3.getElementById('dc-freddie-apply'), null, 'no apply button without a 10-year value');
  assert.strictEqual(doc3.getElementById('dc-rate').value, doc3.getElementById('dc-rate').defaultValue, 'no 10-year value leaves the placeholder rate');
  // ...and says so, instead of staying silent (release check, 31 Dec 2026).
  const note3 = doc3.getElementById('dc-perm-rate-placeholder');
  assert(note3 && /did not load/.test(note3.textContent) && /^Placeholder rate, not sourced\./.test(note3.textContent), 'a missing 10-year value shows the placeholder note');
  assert.strictEqual(doc3.getElementById('dc-assump-rate').textContent, '6.50% (placeholder, not sourced)', 'the assumptions panel labels the placeholder');

  console.log('All Deal Calculator perm-rate hint tests passed.');
})().catch((err) => { console.error(err); process.exit(1); });
