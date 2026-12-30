'use strict';
// Rural resort counties follow the state Division of Housing's list (C.R.S. 39-22-5402(9)(c)), CHFA's 130-160% AMI
// tiers are estimated by CHFA's own method where CHFA printed none, and a user may treat a county as rural resort as
// their own assumption (paul, 30 Dec 2026, "build the rural resort fix").
const assert = require('assert');
const path = require('path');
const { JSDOM } = require('jsdom');

const root = path.join(__dirname, '..');
const L = require('../js/chfa-rent-limits.js');
const chfa = require('../data/chfa-income-rent-limits-2026.json');
const cls = require('../data/policy/rural-resort-classification.json');

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  PASS ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + ': ' + e.message); }
}

(async () => {
  console.log('\nRural resort classification');
  const byFips = Object.fromEntries(chfa.counties.map((c) => [c.fips, c]));

  await test('the estimate reproduces every 130-160% figure CHFA printed for its rural resort counties', () => {
    let n = 0;
    chfa.counties.filter((c) => c.rural_resort_basis === 'chfa').forEach((c) => {
      L.ESTIMATED_TIERS.forEach((t) => {
        const pub = c.regular_tiers[String(t)], est = L.estimateTier(c, t);
        assert(pub && !pub.estimated, c.county_name + ' ' + t + '% is CHFA-published');
        Object.keys(pub.income_limits).forEach((k) => { assert.strictEqual(est.income_limits[k], pub.income_limits[k], c.county_name + ' ' + t + '% ' + k); n++; });
        Object.keys(pub.max_rents).forEach((b) => { assert.strictEqual(est.max_rents[b], pub.max_rents[b], c.county_name + ' ' + t + '% ' + b); n++; });
      });
    });
    assert.strictEqual(n, 624, 'checked ' + n + ' figures');
  });

  await test('the CHFA file marks exactly the state list as rural resort, with Hinsdale and Lake added on the state\'s word', () => {
    const state = new Set(cls.counties.map((c) => c.fips));
    assert.strictEqual(state.size, 14);
    chfa.counties.forEach((c) => {
      assert.strictEqual(c.rural_resort, state.has(c.fips), c.county_name + ' rural_resort');
      if (c.rural_resort) assert(['chfa', 'state'].includes(c.rural_resort_basis), c.county_name + ' basis ' + c.rural_resort_basis);
    });
    const state_only = chfa.counties.filter((c) => c.rural_resort_basis === 'state').map((c) => c.county_name);
    assert.deepStrictEqual(state_only, ['Hinsdale', 'Lake']);
    assert.deepStrictEqual(chfa.meta.rural_resort_classification.added_by_state_list, ['Hinsdale', 'Lake']);
    // A town on the state's list (Estes Park) changes no county: Larimer stays urban.
    assert.strictEqual(byFips['08069'].rural_resort, false);
    assert(cls.municipalities.some((m) => /Estes Park/.test(m.name) && m.county_fips === '08069'));
  });

  await test('Lake\'s 130-160% tiers are the estimate, marked, and the generator and the page agree', () => {
    const lake = byFips['08065'];
    L.ESTIMATED_TIERS.forEach((t) => {
      const row = lake.regular_tiers[String(t)];
      assert(row && row.estimated === true, 'Lake ' + t + '% marked estimated');
      assert.deepStrictEqual(row, L.estimateTier(lake, t), 'Lake ' + t + '%: scripts/fetch_chfa_limits.py and js/chfa-rent-limits.js agree');
    });
    const r = L.rentCeiling({ regime: 'chfa_lihtc', chfaTable: chfa, fips: '08065', tier: 140, bedrooms: '2BR' });
    assert.strictEqual(r.grossRent, lake.regular_tiers['140'].max_rents['2br']);
    assert.strictEqual(r.estimated, true);
    assert(/Estimated/.test(r.method));
    const p = L.rentCeiling({ regime: 'chfa_lihtc', chfaTable: chfa, fips: '08097', tier: 140, bedrooms: '2BR' });
    assert(!p.estimated && /published/.test(p.method), 'Pitkin 140% stays CHFA-published');
  });

  await test('the Prop 123 path marks an estimated tier as an estimate too (Codex, HA #3582)', () => {
    const rules = require('../data/policy/prop123-rental-rules.json');
    const args = (fips) => ({ regime: 'prop123', chfaTable: chfa, prop123Rules: rules, program: 'equity', fips, tier: 140, bedrooms: '2BR' });
    const lake = L.rentCeiling(args('08065'));
    assert(lake.grossRent > 0, 'Lake 140% has a ceiling');
    assert.strictEqual(lake.estimated, true, 'Lake 140% under Prop 123 is an estimate');
    assert(/estimated/.test(lake.method), lake.method);
    assert(lake.caveats.some((c) => /does not publish/.test(c)), 'caveat says CHFA does not publish it');
    const pitkin = L.rentCeiling(args('08097'));
    assert(pitkin.grossRent > 0 && !pitkin.estimated, 'Pitkin 140% is CHFA-published');
    assert(!/estimated/.test(pitkin.method), pitkin.method);
  });

  await test('assumeRuralResort copies the table and marks the county assumed; the loaded table is untouched', () => {
    const a = L.assumeRuralResort(chfa, '08077');
    assert.notStrictEqual(a, chfa);
    const mesa = a.counties.find((c) => c.fips === '08077');
    assert(mesa.rural_resort && mesa.rural_resort_basis === 'assumed' && mesa.regular_tiers['130'].estimated);
    assert.strictEqual(byFips['08077'].rural_resort, false);
    assert(!byFips['08077'].regular_tiers['130']);
    assert.strictEqual(L.assumeRuralResort(chfa, '08097'), chfa, 'a rural resort county needs no assumption');
  });

  await test('the calculator: box, rows, estimate labels, share link and download', async () => {
    const dom = new JSDOM('<!DOCTYPE html><body><main><div id="dealCalcMount"></div></main></body>', { url: 'http://127.0.0.1/deal-calculator.html' });
    global.document = dom.window.document; global.window = dom.window; global.HTMLElement = dom.window.HTMLElement;
    global.Event = dom.window.Event; global.CustomEvent = dom.window.CustomEvent;
    window.DealCalculatorMath = require('../js/deal-calculator-math.js');
    window.ChfaRentLimits = L;
    require('../js/data-connectors/hud-fmr.js');
    await window.HudFmr.load();
    delete require.cache[require.resolve('../js/deal-calculator.js')];
    require('../js/deal-calculator.js');
    document.dispatchEvent(new Event('DOMContentLoaded', { bubbles: true }));
    const dc = window.__DealCalc;
    dc.setChfaRentTable(chfa);
    const $ = (id) => document.getElementById(id);
    const shown = (pct) => $('dc-ami-row-' + pct).style.display;
    const tick = (on) => { $('dc-rural-resort-assume').checked = on; $('dc-rural-resort-assume').dispatchEvent(new Event('change', { bubbles: true })); };

    dc.updateAmiLimitsFromFmr('08077'); // Mesa: neither list
    assert.strictEqual($('dc-rr-assume-wrap').hidden, false, 'Mesa offers the box');
    assert.strictEqual(shown(130), 'none');
    assert.strictEqual(dc.getRentLimitsMetadata().ruralResort.ruralResort, false);
    tick(true);
    assert.strictEqual(shown(130), 'block', 'ticked: the 130% row opens');
    assert.strictEqual(shown(140), 'block', 'ticked: the 140% row opens');
    assert(/Your assumption/.test($('dc-rr-note').textContent) && !$('dc-rr-note').hidden);
    const meta = dc.getRentLimitsMetadata().ruralResort;
    assert.deepStrictEqual({ ...meta }, { county: '08077', ruralResort: true, basis: 'assumed', estimated: true });
    const hint = document.body.textContent;
    assert(/\(estimate\)/.test(hint), 'an estimated limit says so');
    tick(false);
    assert.strictEqual(shown(130), 'none', 'unticked: closed again');

    dc.updateAmiLimitsFromFmr('08065'); // Lake: the state's list
    assert.strictEqual($('dc-rr-assume-wrap').hidden, true, 'Lake needs no box');
    assert.strictEqual(shown(130), 'block');
    assert(/state Division of Housing/.test($('dc-rr-note').textContent) && /estimates/.test($('dc-rr-note').textContent));
    assert.strictEqual(dc.getRentLimitsMetadata().ruralResort.basis, 'state');

    dc.updateAmiLimitsFromFmr('08097'); // Pitkin: CHFA's table
    assert.strictEqual($('dc-rr-assume-wrap').hidden, true);
    assert.strictEqual($('dc-rr-note').hidden, true, 'a CHFA county needs no note');
    assert.strictEqual(dc.getRentLimitsMetadata().ruralResort.basis, 'chfa');

    dc.updateAmiLimitsFromFmr('08069'); // Larimer: Estes Park on the state's list
    assert(/Estes Park/.test($('dc-rr-note').textContent) && /CHFA/.test($('dc-rr-note').textContent));
    dom.window.close();
  });

  await test('a share link carries the box', () => {
    const shareSrc = require('fs').readFileSync(path.join(root, 'js', 'deal-calculator-share.js'), 'utf8');
    const d = new JSDOM('<!doctype html><body><main><input id="dc-rural-resort-assume" type="checkbox"></main></body>', { url: 'http://127.0.0.1/deal-calculator.html', runScripts: 'outside-only' });
    d.window.eval(shareSrc);
    assert(Array.from(d.window.__DealCalcShare.shareKeys()).includes('dc-rural-resort-assume'));
    d.window.close();
  });

  console.log('Rural resort classification: ' + passed + ' passed, ' + failed + ' failed');
  if (failed) process.exit(1);
})();
