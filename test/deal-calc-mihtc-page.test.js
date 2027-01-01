#!/usr/bin/env node
'use strict';
// The middle-income credit (MIHTC) on the real Deal Calculator page (jsdom, page scripts in order; rent or own, paul
// 4-6 Dec 2026): entering MIHTC homes sizes it with CHFA's 2027 plan tests, its equity is its own source line, the gap
// falls by exactly that equity, the export carries it, and a deal with no MIHTC homes is unchanged.
const assert = require('node:assert/strict');
const { openPage, setField, close } = require('./helpers/deal-calculator-page.cjs');
let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  PASS ' + name); }
  catch (err) { failed++; console.error('  FAIL ' + name + '\n' + (err && err.stack || err)); }
}
async function deal(standalone) {
  const p = await openPage('');
  setField(p, 'dc-county-select', '08001');
  await new Promise((r) => setTimeout(r, 600));
  // 100 homes, 60 federal tax credit homes, floor space at the same share; a federal request under capacity leaves a gap.
  setField(p, 'dc-units', 100); setField(p, 'dc-res-sf', 90000); setField(p, 'dc-restricted-sf', 54000);
  setField(p, 'dc-credit-requested', 300000);
  // Standalone (CHFA: MIHTC cannot be paired with federal or state housing tax credits): no federal tax credit homes,
  // all 100 at 120% of area income.
  if (standalone) {
    ['20', '30', '40', '50', '60', '70', '80', '100', '110'].forEach((t) => setField(p, 'dc-units-' + t, 0));
    setField(p, 'dc-units-120', 100); setField(p, 'dc-restricted-sf', 90000); setField(p, 'dc-credit-requested', '');
  }
  p.w.__DealCalc.recalculate();
  return p;
}
const money = (n) => '$' + Math.round(n).toLocaleString('en-US');

(async () => {
  console.log('Deal Calculator middle-income credit (MIHTC)');
  await test('no MIHTC homes: no MIHTC line and no MIHTC equity', async () => {
    const p = await deal();
    const r = p.w.__DealCalc.getResult();
    assert.equal(r.costBasis.mihtc.entered, false);
    assert.equal(r.creditStack.mihtc, 0);
    assert.equal(p.d.getElementById('dc-su-mihtc-row').hidden, true);
    assert.deepEqual(p.errors, []);
    close(p);
  });

  await test('20 MIHTC homes in a standalone deal: sized by the smaller test, its own source, the gap falls by its equity', async () => {
    const p = await deal(true);
    const before = p.w.__DealCalc.getResult();
    assert(Number.isFinite(before.gap) && before.gap > 1e6, 'non-vacuous: a gap is left for MIHTC');
    setField(p, 'dc-mihtc-units', 20); setField(p, 'dc-mihtc-price', 0.8);
    const r = p.w.__DealCalc.getResult(), m = r.costBasis.mihtc;
    assert.equal(m.applicableFraction, 0.2, '20 of 100 homes');
    assert.equal(m.methodOne, r.costBasis.basis.afterGrant * 0.2 * 0.3 / 5, 'Method One from the eligible basis');
    assert(Math.abs(m.methodTwo - before.gap / 0.8 / 5) < 1, 'Method Two from the gap the other sources leave: ' + m.methodTwo + ' vs ' + before.gap / 0.8 / 5);
    assert.equal(m.annual, Math.min(m.methodOne, m.methodTwo));
    assert.equal(m.equity, m.annual * 5 * 0.8);
    assert.equal(r.creditStack.mihtc, m.equity);
    assert(Math.abs(r.gap - (before.gap - m.equity)) < 1, 'the gap falls by MIHTC equity');
    assert.equal(p.d.getElementById('dc-su-mihtc-row').hidden, false);
    assert.equal(p.d.getElementById('dc-su-mihtc').textContent.trim(), money(m.equity));
    const detail = p.d.getElementById('dc-cb-detail').textContent;
    ['Test 1, basis', 'Test 2, gap', 'Test 3, CHFA cost limits', 'Annual MIHTC'].forEach((t) => assert(detail.includes(t), 'shows ' + t));
    const snap = p.w.__DealCalcShare.buildSnapshot();
    assert.equal(snap.outputs.mihtcEquity.value, m.equity, 'the export carries MIHTC equity');
    assert.deepEqual(p.errors, []);
    close(p);
  });

  await test('no price: the tests show, no equity, and the gap is unknown with the reason', async () => {
    const p = await deal(true);
    setField(p, 'dc-mihtc-units', 20);
    const r = p.w.__DealCalc.getResult(), m = r.costBasis.mihtc;
    assert(m.methodOne > 0); assert.equal(m.equity, null);
    assert.match(m.reason, /No public, dated Colorado price/);
    assert.equal(r.gap, null);
    close(p);
  });

  // Release register, 31 Dec 2026: beside federal tax credit homes MIHTC was added to the sources. CHFA calls it a
  // standalone credit; the page now keeps the entries, counts no MIHTC equity, and says why on screen and in the export.
  await test('beside federal tax credit homes: MIHTC is shown, not counted, and the gap is the gap without it', async () => {
    const p = await deal();
    const before = p.w.__DealCalc.getResult();
    setField(p, 'dc-mihtc-units', 20); setField(p, 'dc-mihtc-price', 0.8);
    const r = p.w.__DealCalc.getResult(), m = r.costBasis.mihtc;
    assert(m.entered && m.equity > 0, 'non-vacuous: MIHTC is sized');
    assert.equal(m.compatible, false);
    assert.equal(r.creditStack.mihtc, 0);
    assert(Math.abs(r.gap - before.gap) < 1, 'the gap is unchanged: ' + r.gap + ' vs ' + before.gap);
    assert.equal(p.d.getElementById('dc-mihtc-units').value, '20', 'the entry is kept');
    const detail = p.d.getElementById('dc-cb-detail').textContent;
    assert(detail.includes('Counted in the sources?') && detail.includes('standalone credit'), 'the breakdown says why');
    assert(detail.includes('MIHTC equity if it stood alone (not counted)'));
    // Not being counted is not CHFA's minimum or rate test: no rate-approval line, and no pay-in line that says it counts.
    assert(!detail.includes('A rate above CHFA'), 'no rate-approval advice for a credit that cannot be paired');
    assert(!detail.includes('counts in full as a source'));
    assert.equal(m.conditional, !!(m.belowMinimum || m.rateRaised));
    const snap = p.w.__DealCalcShare.buildSnapshot();
    assert.equal(snap.outputs.mihtcEquity.value, 0, 'the export counts none');
    assert.equal(snap.reportMeta.mihtc.counted, false);
    assert.match(snap.reportMeta.mihtc.notCountedReason, /standalone credit/);
    assert.deepEqual(p.errors, []);
    close(p);
  });

  // Calculator names follow the kind of deal (paul, 28 Dec 2026, "Rename the calculators"): names and one fold only.
  // The checks compare names with each other (AGENTS.md: a copy guard asserts what the copy must agree with), and pin
  // only which kind opens the MIHTC section.
  const fs = require('fs'), path = require('path');
  const saleHtml = fs.readFileSync(path.join(__dirname, '..', 'for-sale-calculator.html'), 'utf8');
  const saleRental = (/<span data-dc-mode="rental"[^>]*>([^<]*)<\/span>/.exec(saleHtml) || [])[1];
  const named = (p) => ({ h: p.d.getElementById('dcRentalTitle').textContent.trim(), t: p.d.title.split(' | ')[0].trim() });
  let taxName = null;
  await test('names: by default the heading and title agree with the for-sale page\'s rental name, MIHTC section closed', async () => {
    const p = await openPage('');
    await new Promise((r) => setTimeout(r, 300));
    const n = named(p);
    assert.ok(n.h && n.h === n.t, 'heading ' + n.h + ' vs title ' + n.t);
    assert.equal(n.h, saleRental, 'the for-sale page names the rental page otherwise');
    taxName = n.h;
    assert.equal(p.d.getElementById('dc-mihtc-wrap').open, false);
    assert.deepEqual(p.errors, []);
    close(p);
  });
  let midName = null;
  for (const [how, search, opts] of [['?kind=mid', '?kind=mid', {}], ['the middle-income choice in this browser', '', { storage: { local: { 'coho:guided-product': 'middle-income-rental' } } }]]) {
    await test('names: ' + how + ' gives the middle-income name, in heading and title, with its MIHTC section open', async () => {
      const p = await openPage(search, null, opts);
      await new Promise((r) => setTimeout(r, 300));
      const n = named(p);
      assert.ok(n.h && n.h === n.t, 'heading ' + n.h + ' vs title ' + n.t);
      assert.notEqual(n.h, taxName, 'the middle-income page keeps the tax credit name');
      assert.match(n.h, /middle-income/i);
      if (midName) assert.equal(n.h, midName, 'the two ways in name the page differently');
      midName = n.h;
      assert.equal(p.d.getElementById('dc-mihtc-wrap').open, true);
      // paul 31 Dec 2026, "fix the middle-income wording": CHFA's 2027 overview calls MIHTC standalone; the section says so and links it.
      const wrap = p.d.getElementById('dc-mihtc-wrap');
      assert.match(wrap.textContent, /standalone credit that cannot be paired with federal or state housing tax credits/);
      assert.ok(wrap.querySelector('a[href*="StateHousingTaxCreditOverviewFlyer"]'), 'the MIHTC section does not link CHFA\'s 2027 overview');
      assert.deepEqual(p.errors, []);
      close(p);
    });
  }
  await test('names: ?kind=mid also becomes an open tax credit project\'s choice, and the bar shows Middle income', async () => {
    const p = await openPage('?kind=mid', null, { projectProduct: 'lihtc-rental' });
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(p.w.WorkflowProgress.getProduct(), 'middle-income-rental');
    assert.equal(p.w.WorkflowState.get('product'), 'middle-income-rental');
    const on = p.d.querySelector('#dcStepBar [data-sp-tenure][aria-pressed="true"]');
    assert.ok(on && on.getAttribute('data-sp-tenure') === 'mid', 'the bar shows ' + (on && on.getAttribute('data-sp-tenure')));
    assert.equal(named(p).h, midName);
    assert.deepEqual(p.errors, []);
    close(p);
  });
  await test('names: the step bar choice renames the page, and Tax credit drops ?kind=mid', async () => {
    const p = await openPage('?kind=mid');
    await new Promise((r) => setTimeout(r, 300));
    // A tap on the step bar's choice, as the page has it: hub/step-bar.js pickTenure on the bar's own control.
    const pick = p.d.querySelector('[data-sp-tenure="rent"]');
    assert.ok(pick, 'the step bar has no Tax credit choice');
    pick.click();
    await new Promise((r) => setTimeout(r, 100));
    let n = named(p);
    assert.ok(n.h === taxName && n.t === taxName, 'tax credit: ' + n.h + ' / ' + n.t);
    assert.doesNotMatch(p.w.location.search, /kind=mid/);
    // A keyboard user stays on the choice they picked once the bar has redrawn for it.
    const f = p.d.activeElement;
    assert.ok(f && f.getAttribute && f.getAttribute('data-sp-tenure') === 'rent' && p.d.getElementById('dcStepBar').contains(f),
      'focus after the redraw: ' + (f && f.tagName));
    p.w.dispatchEvent(new p.w.CustomEvent('coho:product', { detail: 'middle-income-rental' }));
    n = named(p);
    assert.ok(n.h === midName && n.t === midName, 'middle income: ' + n.h + ' / ' + n.t);
    assert.deepEqual(p.errors, []);
    close(p);
  });

  console.log(passed + ' passed, ' + failed + ' failed');
  process.exitCode = failed ? 1 : 0;
})();
