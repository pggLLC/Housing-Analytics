'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const root = path.join(__dirname, '..');
const benchmark = require(path.join(root, 'data', 'market', 'novogradac-equity-pricing.json'));
const assumptions = require(path.join(root, 'data', 'policy', 'lihtc-assumptions.json'));
const legislation = require(path.join(root, 'data', 'policy', 'tax-credit-legislation.json'));
const Predictor = require(path.join(root, 'js', 'lihtc-deal-predictor.js'));
const dcSrc = fs.readFileSync(path.join(root, 'js', 'deal-calculator.js'), 'utf8');
const constantsSrc = fs.readFileSync(path.join(root, 'js', 'config', 'financial-constants.js'), 'utf8');

function constantValue(key) {
  const match = constantsSrc.match(new RegExp(`${key}:\\s*([0-9.]+)`));
  assert(match, `financial constant found: ${key}`);
  return Number(match[1]);
}

const constants = {
  credit_9pct: constantValue('equityPrice9Pct'),
  credit_4pct: constantValue('equityPrice4Pct')
};

console.log('\nDeal Calculator equity-pricing benchmark tests');
console.log('='.repeat(56));

// The offline fallbacks agree with the benchmark file, whatever quarter it is.
const NAT = benchmark.pricing.national_avg;
const price = (v) => v.toFixed(2);
assert(NAT.credit_9pct > 0 && NAT.credit_4pct > 0, 'benchmark prices both credit types');
assert.strictEqual(constants.credit_9pct, NAT.credit_9pct, 'financial constants 9% fallback matches the benchmark file');
// 4% starts at Novogradac's Colorado median, all credit types (paul, deal math deep dive 2), when the file publishes one.
const CO4 = benchmark.pricing.by_state && benchmark.pricing.by_state.CO && benchmark.pricing.by_state.CO.median_all_credits || NAT.credit_4pct;
assert.strictEqual(constants.credit_4pct, CO4, 'financial constants 4% fallback matches the Colorado median');
const dcFallback = dcSrc.match(/credit_9pct: _cfg\.equityPrice9Pct \|\| ([0-9.]+),\s*credit_4pct: _cfg\.equityPrice4Pct \|\| ([0-9.]+)/);
assert(dcFallback, 'calculator last-resort fallbacks found');
assert.deepStrictEqual([Number(dcFallback[1]), Number(dcFallback[2])], [NAT.credit_9pct, CO4], 'calculator last-resort fallbacks match the benchmark file');
assert.strictEqual(assumptions.equityPricing.default9Pct, constants.credit_9pct, 'assumptions 9% fallback is synced to financial constants');
assert.strictEqual(assumptions.equityPricing.default4Pct, constants.credit_4pct, 'assumptions 4% fallback is synced to financial constants');
assert(fs.readFileSync(path.join(root, 'scripts', 'audit', 'benchmark-freshness-check.mjs'), 'utf8').includes('data/policy/lihtc-assumptions.json'), 'freshness audit includes LIHTC assumptions');

const bonusDepreciationEntry = legislation.entries.find((entry) => entry.id === 'obbba-168k-permanent-bonus-depreciation');
assert(bonusDepreciationEntry, 'legislation watchlist includes the enacted Section 168(k) bonus-depreciation entry');
assert.strictEqual(bonusDepreciationEntry.status, 'enacted', 'Section 168(k) bonus-depreciation watchlist entry is enacted');
assert.match(bonusDepreciationEntry.source_note, /Public Law 119-21, section 70301/, 'Section 168(k) watchlist entry cites PL 119-21 section 70301');
const equityDriverText = JSON.stringify(benchmark.key_drivers);
assert.match(
  equityDriverText,
  /Permanent 100% bonus depreciation under Section 168\(k\)/,
  'equity-pricing drivers treat enacted Section 168(k) 100% bonus depreciation as a pricing tailwind'
);
assert(
  !/phase-down|drops by 20% per year/i.test(equityDriverText),
  'equity-pricing drivers do not contradict the enacted Section 168(k) watchlist entry with stale phase-down language'
);

const dom = new JSDOM('<!DOCTYPE html><body><div id="dealCalcMount"></div></body>', {
  url: 'http://localhost/deal-calculator.html'
});
global.document = dom.window.document;
global.window = dom.window;
global.HTMLElement = dom.window.HTMLElement;
global.Event = dom.window.Event;

window.COHO_DEFAULTS = {
  creditRate9Pct: 0.09,
  creditRate4Pct: 0.04,
  equityPrice9Pct: constants.credit_9pct,
  equityPrice4Pct: constants.credit_4pct
};
window.DealCalculatorMath = require('../js/deal-calculator-math.js');
window.fetch = () => Promise.reject(new Error('fixture fetch disabled'));

require('../js/deal-calculator.js');
document.dispatchEvent(new Event('DOMContentLoaded', { bubbles: true }));

const dc = window.__DealCalc;
assert(dc && typeof dc.applyNovogradacPricingDefaults === 'function', 'benchmark application helper exported');
assert(dc && typeof dc.getEquityPricingDefaults === 'function', 'deal calculator pricing default getter exported');
assert(Predictor && typeof Predictor._applyNovogradacPricingDefaults === 'function', 'predictor benchmark application helper exported');
assert(Predictor && typeof Predictor._getEquityPricingDefaults === 'function', 'predictor pricing default getter exported');

const input = document.getElementById('dc-equity-price');
const rate9 = document.getElementById('dc-rate-9');
const rate4 = document.getElementById('dc-rate-4');
assert(input && rate9 && rate4, 'pricing input and rate toggles render');
assert.strictEqual(input.value, price(NAT.credit_9pct), 'markup starts from current benchmark value before benchmark helper');

Predictor._resetPricingDefaultsForTest();
assert.deepStrictEqual(dc.getEquityPricingDefaults(), constants, 'calculator fallback defaults match financial constants without benchmark');
assert.deepStrictEqual(Predictor._getEquityPricingDefaults(), constants, 'predictor fallback defaults match calculator constants without benchmark');

const applied = dc.applyNovogradacPricingDefaults(benchmark, { force: true, dispatch: false });
assert.strictEqual(applied, true, 'valid benchmark data applies');
assert.strictEqual(input.value, price(NAT.credit_9pct), '9% input prefers benchmark over fallback constant');
assert.strictEqual(Predictor._applyNovogradacPricingDefaults(benchmark), true, 'predictor accepts valid Novogradac benchmark');
assert.deepStrictEqual(Predictor._getEquityPricingDefaults(), dc.getEquityPricingDefaults(), 'calculator and predictor benchmark defaults match');

rate4.checked = true;
rate4.dispatchEvent(new Event('change', { bubbles: true }));
assert.strictEqual(input.value, price(CO4), '4% toggle uses the Colorado median');

const before = input.value;
const missing = dc.applyNovogradacPricingDefaults({ pricing: { national_avg: { credit_9pct: null } } }, { force: true, dispatch: false });
assert.strictEqual(missing, false, 'incomplete benchmark data is rejected');
assert.strictEqual(input.value, before, 'rejected benchmark leaves current value untouched');
const predictorBefore = Predictor._getEquityPricingDefaults();
assert.strictEqual(Predictor._applyNovogradacPricingDefaults({ pricing: { national_avg: { credit_9pct: null } } }), false, 'predictor rejects incomplete benchmark data');
assert.deepStrictEqual(Predictor._getEquityPricingDefaults(), predictorBefore, 'predictor rejected benchmark leaves current defaults untouched');

// Parity must hold for benchmark values that DIFFER from the constants —
// otherwise a module that silently ignores the benchmark passes because the
// current benchmark happens to equal the fallback constants (QA #1226 gap).
const synthetic = { pricing: { national_avg: { credit_9pct: 0.91, credit_4pct: 0.89 } } };
assert.strictEqual(dc.applyNovogradacPricingDefaults(synthetic, { force: true, dispatch: false }), true, 'calculator accepts synthetic benchmark');
assert.strictEqual(Predictor._applyNovogradacPricingDefaults(synthetic), true, 'predictor accepts synthetic benchmark');
assert.deepStrictEqual(dc.getEquityPricingDefaults(), { credit_9pct: 0.91, credit_4pct: 0.89 }, 'calculator adopts divergent benchmark values');
assert.deepStrictEqual(Predictor._getEquityPricingDefaults(), { credit_9pct: 0.91, credit_4pct: 0.89 }, 'predictor adopts divergent benchmark values');
assert.deepStrictEqual(Predictor._getEquityPricingDefaults(), dc.getEquityPricingDefaults(), 'calculator and predictor stay in parity on divergent benchmark');

// Reset both back to the real benchmark/constants so later assertions or
// suites see production values.
Predictor._resetPricingDefaultsForTest();
dc.applyNovogradacPricingDefaults(benchmark, { force: true, dispatch: false });
assert.deepStrictEqual(Predictor._getEquityPricingDefaults(), { credit_9pct: constants.credit_9pct, credit_4pct: constants.credit_4pct }, 'predictor reset restores constants fallback');

console.log('All Deal Calculator equity-pricing benchmark tests passed.');
