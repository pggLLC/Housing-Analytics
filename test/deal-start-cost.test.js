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

  await test('a small project starts higher a home, a large one lower (paul, 28 Dec 2026)', async () => {
    assert.ok(S.sizeFactor(20) > 1.17 && S.sizeFactor(100) < 0.97 && S.sizeFactor(60) === 1, 'the size shape');
    const page = await openPage('', null, { startTdc: null });
    await sleep(400);
    setField(page, 'dc-units', 20);
    await sleep(200);
    const tdc = page.d.getElementById('dc-tdc');
    assert.equal(tdc.value, String(S.startCost(20, '2027', fred).total), '20 homes');
    assert.ok(Number(tdc.value) > 20 * S.startCost(60, '2027', fred).perHome, 'more a home than at 60');
    assert.match(page.w.InputProvenance.get(tdc).origin.meta.source, /raised 17\.6% for the project’s size/);
  });

  await test('a podium, garage, concrete or steel building starts 12% higher a home (paul, 28 Dec 2026)', async () => {
    assert.equal(S.startCost(60, '2027', fred, 'podium').type, 1.12);
    assert.equal(S.startCost(60, '2027', fred, 'walk_up').type, 1, 'no step for walk-ups');
    const page = await openPage('', null, { startTdc: null });
    await sleep(400);
    setField(page, 'dc-building-type', 'podium');
    await sleep(200);
    const tdc = page.d.getElementById('dc-tdc');
    assert.equal(tdc.value, String(S.startCost(60, '2027', fred, 'podium').total), '60 podium homes');
    assert.match(page.w.InputProvenance.get(tdc).origin.meta.source, /raised 12% for a podium, garage, concrete or steel building/);
    setField(page, 'dc-building-type', 'walk_up');
    await sleep(200);
    assert.equal(tdc.value, String(S.startCost(60, '2027', fred).total), 'back to the plain start');
    const CB = require(path.join(root, 'js/deal-cost-basis.js'));
    const tables = JSON.parse(fs.readFileSync(path.join(root, 'data/policy/chfa-common-app-tables.json'), 'utf8'));
    const args = kind => ({ tables, countyFips: '08077', buildingType: kind, units: 60, rows: [{ bedrooms: '2BR', units: 60 }], applicableFraction: 1, creditRate: 0.09 });
    const pod = CB.costBasisLimitCheck(args('podium')), elev = CB.costBasisLimitCheck(args('elevator'));
    assert.equal(pod.reason, elev.reason, 'CHFA reads a podium as an elevator building');
    assert.ok(pod.checked && pod.credit > 0 && pod.credit === elev.credit, 'same credit as elevator');
    assert.notEqual(elev.credit, CB.costBasisLimitCheck(args('walk_up')).credit, 'and not the walk-up limit');
    assert.ok(!page.errors.length, page.errors.join(' | '));
  });

  const working = { 'coho-lab-working': { geoid: '08077', label: 'Mesa County', at: Date.now() } };
  const scenario = mx => ({ 'coho-market-scenario-v1': Object.assign({ v: 1, g: '08077', u: 24, t: 60, at: Date.now() }, mx ? { mx } : {}) });
  await test('it opens at the homes and mix set in the Market check for the same place, and the start follows them', async () => {
    const page = await openPage('', null, { startTdc: null, storage: { local: working, session: scenario({ 30: 4, 40: 0, 50: 8, 60: 12 }) } });
    await sleep(400);
    const v = id => page.d.getElementById(id).value;
    assert.equal(v('dc-units'), '24');
    assert.deepEqual([30, 40, 50, 60].map(t => v('dc-units-' + t)), ['4', '0', '8', '12']);
    assert.equal(page.d.getElementById('dc-chk-40').checked, false);
    assert.equal(v('dc-tdc'), String(S.startCost(24, '2027', fred).total), 'the start is for 24 homes');
    const note = page.d.getElementById('dc-market-homes');
    assert.ok(note && /From your Market check: 24 homes \(4 at 30%, 8 at 50%, 12 at 60% AMI\)/.test(note.textContent), note && note.textContent);
    assert.ok(page.d.getElementById('dq-homes'), 'the quick start renders');
    assert.equal(note.previousElementSibling && note.previousElementSibling.id, 'dq-homes', 'the note sits in the quick start, under its homes line');
    note.querySelector('button').click();
    await sleep(200);
    assert.equal(v('dc-units'), '60', 'the undo puts the 60-home start back');
    assert.equal(v('dc-tdc'), String(S.startCost(60, '2027', fred).total));
    assert.equal(JSON.parse(page.w.sessionStorage.getItem('coho-market-scenario-v1')).undone, true, 'and it does not come back');
    assert.ok(!page.errors.length, page.errors.join(' | '));
  });

  await test('the Market check homes are not used for another place, a link, or on the for-sale page', async () => {
    const other = await openPage('', null, { startTdc: null, storage: { local: working, session: Object.assign(scenario(), { 'coho-market-scenario-v1': { v: 1, g: '08031', u: 24, t: 60 } }) } });
    await sleep(300);
    assert.equal(other.d.getElementById('dc-units').value, '60', 'another place');
    const link = await openPage('#v=1&units=60', null, { startTdc: null, storage: { local: working, session: scenario() } });
    await sleep(300);
    assert.equal(link.d.getElementById('dc-units').value, '60', 'a share link');
    const placed = await openPage('?geoid=08077', null, { startTdc: null, storage: { local: working, session: scenario() } });
    await sleep(300);
    assert.equal(placed.d.getElementById('dc-units').value, '24', 'a place-only address is navigation, not a share link (Codex, #3525)');
    const placedLink = await openPage('?geoid=08077&units=60', null, { startTdc: null, storage: { local: working, session: scenario() } });
    await sleep(300);
    assert.equal(placedLink.d.getElementById('dc-units').value, '60', 'a link with a deal setting beside the place keeps its homes');
    const limits = require('../js/chfa-rent-limits.js'), chfa = require('../data/chfa-income-rent-limits-2026.json');
    const row = (tier, bedrooms, count) => ({ ami_tier: tier, bedrooms, count, utility_allowance: 150, fees: 10,
      proposed_gross_rent: limits.maxGrossRent(chfa, '08077', tier, bedrooms).grossRent - 37 });
    const saved = { county_fips: '08077', total_units: 10, vacancy_rate: 0.04,
      utility_allowance_basis: { method: 'pha', reference: 'County PHA schedule', effective_date: '2026-01-01', resident_paid: ['heat'], bound_county_fips: '08077' },
      unit_mix: [row(60, '2BR', 6), row(50, '1BR', 4)] };
    const sched = await openPage('?geoid=08077', saved, { startTdc: null, storage: { local: working, session: scenario() } });
    await sleep(500);
    const sc = sched.d.getElementById('dc-county-select');
    if (![...sc.options].some((o) => o.value === '08077')) sc.add(new sched.w.Option('08077', '08077'));
    setField(sched, 'dc-county-select', '08077');
    await sleep(500);
    assert.equal(sched.d.getElementById('dc-units').value, '10', 'a saved rent schedule sets the homes');
    assert.equal(sched.d.getElementById('dc-market-homes'), null, 'and no Market check note describes other homes (Codex, #3525)');
    const one = await openPage('', null, { startTdc: null, storage: { local: working, session: scenario() } });
    await sleep(300);
    assert.equal(one.d.getElementById('dc-units').value, '24', 'one level, 24 homes at 60%');
    assert.equal(one.d.getElementById('dc-units-30').value, '0');
    const src = fs.readFileSync(path.join(root, 'js/deal-calculator.js'), 'utf8');
    assert.match(src, /if \(forSalePage\(\) \|\| deal\.toString\(\)\) return false;/, 'for-sale page and links skip it');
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
