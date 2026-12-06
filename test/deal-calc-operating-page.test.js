#!/usr/bin/env node
'use strict';
// DOH PR 2 on the real Deal Calculator page (jsdom, page scripts in order). The
// page's figures must agree with js/deal-operating-budget.js and the engine, not
// with numbers copied here. The prefilled budget is the module's INVENTED example.
const assert = require('node:assert/strict');
const { asQuery } = require('./helpers/share-link.cjs');
const { openPage, setField, close } = require('./helpers/deal-calculator-page.cjs');
const ob = require('../js/deal-operating-budget.js');

const money = (n) => '$' + Math.round(n).toLocaleString('en-US');
const text = (p, id) => p.d.getElementById(id).textContent.trim();
let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  PASS ' + name); }
  catch (err) { failed++; console.error('  FAIL ' + name + '\n' + (err && err.stack || err)); }
}

(async () => {
  console.log('Deal Calculator operating budget on the page (DOH PR 2)');
  await test('the default page shows the example budget by DOH group, with totals the module computes', async () => {
    const p = await openPage('');
    const s = ob.summarizeOperating(ob.exampleLines(), ob.exampleIncome());
    const units = +p.d.getElementById('dc-units').value;
    assert.equal(text(p, 'dc-op-total'), money(s.perUnitYear) + ' (' + money(s.perUnitMonth) + ' a month)');
    const pupa = ob.pupaExpenses(s, p.d.getElementById('dc-prop-tax').value, p.d.getElementById('dc-rep-reserve').value);
    assert.equal(text(p, 'dc-op-pupa'), money(pupa.value));
    assert.equal(text(p, 'dc-op-income-total'), money(0));
    const subtotals = [...p.d.querySelectorAll('[data-op-subtotal]')].map(e => e.getAttribute('data-op-subtotal'));
    assert.deepEqual(subtotals, ['administrative', 'operating', 'maintenance', 'other', 'income']);
    ob.GROUPS.filter(g => g.id !== 'other').forEach(g => assert.equal(p.d.querySelector('[data-op-subtotal="' + g.id + '"]').textContent, money(s.groups[g.id]) + ' per unit'));
    // DOH's Total Other counts real estate taxes and the replacement reserve.
    const tax = +p.d.getElementById('dc-prop-tax').value, reserve = +p.d.getElementById('dc-rep-reserve').value;
    assert.equal(p.d.querySelector('[data-op-subtotal="other"]').textContent, money(s.groups.other + tax + reserve) + ' per unit');
    const groupSum = ['administrative', 'operating', 'maintenance', 'other'].reduce((a, g) => a + +p.d.querySelector('[data-op-subtotal="' + g + '"]').textContent.replace(/[^0-9]/g, ''), 0);
    assert.equal(money(groupSum), text(p, 'dc-op-pupa'), 'the four group subtotals add to DOH per unit per year expenses');
    assert.equal(p.d.querySelector('[data-op-per="utilities"]').textContent, money(ob.EXAMPLE_BUDGET.utilities * units) + ' a year for ' + units + ' units');
    // Taxes and the reserve sit inside DOH's Other expenses group.
    const other = p.d.querySelector('[data-op-group="other"]');
    assert(other.querySelector('#dc-prop-tax') && other.querySelector('#dc-rep-reserve') && other.querySelector('#dc-tax-exempt'));
    // In DOH's row order, so a sheet can be copied line by line: taxes, insurance, reserve, other.
    const order = ['dc-prop-tax', 'dc-op-insurance', 'dc-rep-reserve', 'dc-op-other_other'];
    const inOther = [...other.querySelectorAll('input')].map(e => e.id).filter(id => order.includes(id));
    assert.deepEqual(inOther, order);
    assert.deepEqual(ob.SEPARATE_LINES.map(l => [l.input, l.before]), [['dc-prop-tax', 'insurance'], ['dc-rep-reserve', 'other_other']]);
    assert.equal(p.w.__DealCalc.getResult().annualOpex, s.perUnitYear * units, 'the engine reads the lines');
    // The note agrees with the rules file (Codex, HA #3107): the example, CHFA's floor and the dated sources.
    const rulesDoc = require('../data/policy/lihtc-underwriting-rules.json');
    const ex = rulesDoc.coho_assumptions.operating_cost_example, floor = rulesDoc.rules.pupa_minimum.per_unit_annual;
    const noteEl = p.d.getElementById('dc-op-example-note'), noteText = noteEl.textContent.replace(/\s+/g, ' ');
    assert.ok(noteText.includes(money(ex.per_unit_annual_before_tax_and_reserve) + ' per unit per year'), 'example matches the rules file');
    assert.ok(noteText.includes("CHFA's minimum of " + money(floor) + ' a unit excluding reserves'), 'floor matches rules.pupa_minimum');
    assert.deepEqual([...noteEl.querySelectorAll('a')].map((a) => a.getAttribute('href')), ex.sources.map((x) => x.url), 'links are the recorded sources');
    assert.match(ex.sources[1].label, /\$5,500/); assert.ok(noteText.includes('about $5,500 a unit'), 'the Round Two figure matches its source label');
    // The note sends the user to the market study page by that page's own name (its title).
    const study = (/<title>([^|<]+?)\s*\|/.exec(require('fs').readFileSync(require('path').join(__dirname, '..', 'market-analysis.html'), 'utf8')) || [])[1];
    assert.ok(study && text(p, 'dc-op-utilities-note').includes(study), 'the utilities note names the market study page: ' + study);
    assert.deepEqual(p.errors, []);
  });

  await test('changing a line or adding other income moves expenses and income by the amount the module reports', async () => {
    const p = await openPage('');
    const units = +p.d.getElementById('dc-units').value;
    const r0 = p.w.__DealCalc.getResult();
    setField(p, 'dc-op-insurance', String(ob.EXAMPLE_BUDGET.insurance + 100));
    const r1 = p.w.__DealCalc.getResult();
    assert.equal(r1.annualOpex - r0.annualOpex, 100 * units, 'an extra $100 per unit per year adds $100 x units of expense');
    setField(p, 'dc-op-income-laundry', '120');
    const r2 = p.w.__DealCalc.getResult();
    assert.equal(r2.annualOtherIncome, 120 * units, 'the engine reads other income');
    // The tax exemption lowers DOH's total exactly as it lowers the engine's net tax.
    setField(p, 'dc-tax-exempt', '100');
    const r3 = p.w.__DealCalc.getResult();
    assert.equal(r3.netPropTax, 0);
    assert.equal(text(p, 'dc-op-pupa'), money((r3.annualOpex + r3.annualRepReserve + r3.netPropTax) / units));
    assert.equal(text(p, 'dc-op-income-total'), money(120));
    assert.equal(p.d.querySelector('[data-op-subtotal="income"]').textContent, money(120) + ' per unit');
  });

  await test('a cleared budget is unknown with a reason, never $0 of expenses', async () => {
    const p = await openPage('');
    ob.LINE_TEMPLATE.forEach(t => { p.d.getElementById('dc-op-' + t.id).value = ''; });
    setField(p, 'dc-op-utilities', '');
    assert.match(text(p, 'dc-op-reason'), /Enter the operating budget/);
    assert.equal(text(p, 'dc-op-total'), '—');
    assert.match(text(p, 'dc-r-noi-stab'), /Enter the operating budget/);
    assert(!/\$0\b/.test(text(p, 'dc-r-noi-stab')));
  });

  await test('an old link with one monthly figure opens with the same expenses', async () => {
    const old = await openPage('?opex=500');
    const units = +old.d.getElementById('dc-units').value;
    assert.equal(old.d.getElementById('dc-op-other_other').value, '6000');
    assert.equal(old.d.getElementById('dc-op-utilities').value, '', 'the example lines the old figure never named are empty');
    assert.equal(old.w.__DealCalc.getResult().annualOpex, 500 * 12 * units);
    assert.equal(text(old, 'dc-op-total'), money(6000) + ' (' + money(500) + ' a month)');
    assert.deepEqual(old.errors, []);
  });

  await test('an old link keeps who entered its monthly figure on the lines that now hold it', async () => {
    const sender = await openPage('');
    const snap = JSON.parse(JSON.stringify(sender.w.__DealCalcShare.buildSnapshot()));
    const oldLink = (status) => {
      const url = new URL(asQuery(snap.url));
      [...url.searchParams.keys()].filter(k => /^op-/.test(k)).forEach(k => url.searchParams.delete(k));
      url.searchParams.set('opex', '500');
      const map = JSON.parse(JSON.stringify(snap.inputProvenance));
      Object.keys(map.fields).filter(id => /^dc-op-/.test(id)).forEach(id => delete map.fields[id]);
      map.fields['dc-opex'] = [status, '450', 0, null];
      url.searchParams.set('inputProvenance', JSON.stringify(map));
      return url.search;
    };
    const statusOf = (p, id) => p.w.InputProvenance.get(p.d.getElementById(id)).status;
    const entered = await openPage(oldLink('yours'));
    assert.equal(entered.d.getElementById('dc-op-other_other').value, '6000');
    assert.equal(statusOf(entered, 'dc-op-other_other'), 'yours', 'the sender\'s figure stays the sender\'s');
    assert.equal(statusOf(entered, 'dc-op-utilities'), 'yours', 'the line the sender\'s figure emptied is the sender\'s too');
    assert.equal(entered.w.__DealCalcShare.buildSnapshot().inputProvenance.fields['dc-op-other_other'][0], 'yours', 'and travels onward');
    const example = await openPage(oldLink('illustrative'));
    assert.equal(statusOf(example, 'dc-op-insurance'), 'illustrative', 'an untouched old default is not promoted to the sender\'s');
    assert.deepEqual(entered.errors, []);
  });

  close();
  console.log(passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
