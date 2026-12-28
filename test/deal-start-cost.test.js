'use strict';
// Deal calculator deep dive stage 1 (paul, 28 Dec 2026: "build stage 1"): the full calculator starts at the quick
// estimate's start cost (Methods #m-quick-cost), not at an invented $20,000,000.
// 1. js/deal-start-cost.js holds the quick estimate's rule word for word (hub/deal-quick.js), so the two cannot drift.
// 2. The page opens at that total, grown to the credit year by the price index, with the cost lines scaled to it,
//    labelled with its source; a share link's total, a typed total and the for-sale page are left alone.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openPage, setField, sleep, close } = require('./helpers/deal-calculator-page.cjs');

const root = path.resolve(__dirname, '..');
const S = require('../js/deal-start-cost.js');
const fred = JSON.parse(fs.readFileSync(path.join(root, 'data/fred-data.json'), 'utf8'));
let failed = 0;
async function test(name, fn) {
  try { await fn(); console.log('  PASS ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + ': ' + e.message); }
}
function ruleBlock(src) {
  const from = src.indexOf('  var COST_FROM'), to = src.indexOf('  function startCost(');
  assert.ok(from > 0 && to > from, 'the rule is in the file');
  const end = src.indexOf('\n  }\n', to);
  return src.slice(from, end + 4).replace(/Number\(year \|\| (START\.year|DEFAULT_YEAR)\)/, 'Number(year || Y)');
}

(async () => {
  await test('the rule, its applications and its index are the quick estimate\'s, word for word', () => {
    const quick = fs.readFileSync(path.join(root, 'hub/deal-quick.js'), 'utf8');
    const shared = fs.readFileSync(path.join(root, 'js/deal-start-cost.js'), 'utf8');
    assert.equal(ruleBlock(shared), ruleBlock(quick));
    assert.match(quick, /year: '2027'/);
    assert.equal(S.DEFAULT_YEAR, '2027', 'the same credit year as the quick estimate starts on');
  });

  const c = S.startCost(60, '2027', fred);
  await test('60 homes in 2027 start at the rule\'s total, rounded to $100,000', () => {
    assert.ok(c && c.total > 0 && c.total % 100000 === 0, JSON.stringify(c));
    assert.ok(c.perHome > c.base && c.growth && c.years === 1.5, 'grown from mid-2025 by the price index');
    const flat = S.startCost(60, '2027', null);
    assert.equal(flat.total, Math.round(60 * flat.base / 100000) * 100000, 'without the index: the 2025-26 median a home');
  });

  await test('the full calculator opens at the start cost, its lines scaled to it and its source shown', async () => {
    const page = await openPage('', null, { startTdc: null });
    await sleep(400);
    const tdc = page.d.getElementById('dc-tdc');
    assert.equal(tdc.value, String(c.total));
    const lines = Array.from(page.d.querySelectorAll('#dc-cost-lines input[id^="dc-cost-"]'))
      .filter((el) => !/-(eligible|used)$/.test(el.id)).reduce((s, el) => s + (Number(el.value) || 0), 0);
    assert.equal(lines, c.total, 'the cost lines add up to the total');
    const rec = page.w.InputProvenance.get(tdc);
    assert.equal(rec.status, 'data');
    assert.match(rec.origin.meta.source, /2025-26, grown by FRED WPUIP231120/);
    assert.equal(rec.origin.meta.sourceUrl, 'methods.html#m-quick-cost');
    assert.ok(!page.errors.length, page.errors.join(' | '));
  });

  await test('the start follows the homes and the credit year until a cost is typed', async () => {
    const page = await openPage('', null, { startTdc: null });
    await sleep(400);
    setField(page, 'dc-units', 40);
    await sleep(200);
    const tdc = page.d.getElementById('dc-tdc');
    assert.equal(tdc.value, String(S.startCost(40, '2027', fred).total), '40 homes');
    const year = page.d.getElementById('dc-qap-year');
    if (year && [...(year.options || [])].some((o) => o.value === '2028')) {
      setField(page, 'dc-qap-year', '2028');
      await sleep(200);
      assert.equal(tdc.value, String(S.startCost(40, '2028', fred).total), '2028 credit year');
    }
    const lines = Array.from(page.d.querySelectorAll('#dc-cost-lines input[id^="dc-cost-"]'))
      .filter((el) => !/-(eligible|used)$/.test(el.id)).reduce((s, el) => s + (Number(el.value) || 0), 0);
    assert.equal(lines, Number(tdc.value), 'the cost lines follow');
    setField(page, 'dc-tdc', 18000000);
    setField(page, 'dc-units', 50);
    await sleep(200);
    assert.equal(tdc.value, '18000000', 'a typed total is kept');
  });

  await test('a saved rent schedule that sets the homes also sets the start (Codex, 28 Dec)', async () => {
    const limits = require('../js/chfa-rent-limits.js');
    const chfa = require('../data/chfa-income-rent-limits-2026.json');
    const fips = '08077';
    const row = (tier, bedrooms, count) => ({ ami_tier: tier, bedrooms, count, utility_allowance: 150, fees: 10,
      proposed_gross_rent: limits.maxGrossRent(chfa, fips, tier, bedrooms).grossRent - 37 });
    const saved = { county_fips: fips, total_units: 10, vacancy_rate: 0.04,
      utility_allowance_basis: { method: 'pha', reference: 'County PHA schedule', effective_date: '2026-01-01',
        resident_paid: ['heat'], bound_county_fips: fips },
      unit_mix: [row(60, '2BR', 6), row(50, '1BR', 4)] };
    const page = await openPage('', saved, { startTdc: null });
    await sleep(400);
    const county = page.d.getElementById('dc-county-select');
    if (![...county.options].some((o) => o.value === fips)) county.add(new page.w.Option(fips, fips));
    setField(page, 'dc-county-select', fips);
    await sleep(400);
    assert.equal(page.d.getElementById('dc-units').value, '10', 'the schedule set the homes');
    assert.equal(page.d.getElementById('dc-tdc').value, String(S.startCost(10, '2027', fred).total), 'the start is for 10 homes');
    const lines = Array.from(page.d.querySelectorAll('#dc-cost-lines input[id^="dc-cost-"]'))
      .filter((el) => !/-(eligible|used)$/.test(el.id)).reduce((s, el) => s + (Number(el.value) || 0), 0);
    assert.equal(lines, Number(page.d.getElementById('dc-tdc').value), 'the cost lines follow');
    assert.ok(!page.errors.length, page.errors.join(' | '));
  });

  await test('without the price index it opens at the 2025-26 median, labelled as not grown', async () => {
    const page = await openPage('', null, { startTdc: null, missing: ['fred-data.json'] });
    const tdc = page.d.getElementById('dc-tdc');
    assert.equal(tdc.value, String(S.startCost(60, '2027', null).total));
    assert.match(page.w.InputProvenance.get(tdc).origin.meta.source, /not yet grown/);
  });

  await test('a share link\'s total stays the sender\'s', async () => {
    const page = await openPage('#v=1&tdc=20000000&units=60', null, { startTdc: null });
    assert.equal(page.d.getElementById('dc-tdc').value, '20000000');
  });

  await test('a total typed before the index loads is kept', async () => {
    const page = await openPage('', null, { startTdc: null });
    setField(page, 'dc-tdc', 25000000);
    await sleep(300);
    assert.equal(page.d.getElementById('dc-tdc').value, '25000000');
  });

  await test('the for-sale page keeps its own start (the rule is from rental tax credit applications)', () => {
    const src = fs.readFileSync(path.join(root, 'js/deal-calculator.js'), 'utf8');
    assert.match(src, /data-dc-lock'\) === 'ownership'/);
    assert.match(src, /forSalePage\(\) \|\| !startCostPristine\(\)/);
    for (const p of ['deal-calculator.html', 'for-sale-calculator.html']) {
      assert.match(fs.readFileSync(path.join(root, p), 'utf8'), /js\/deal-start-cost\.js[\s\S]*js\/deal-calculator\.js/, p);
    }
  });

  close();
  console.log(failed ? failed + ' failed' : 'all passed');
  process.exit(failed ? 1 : 0);
})();
