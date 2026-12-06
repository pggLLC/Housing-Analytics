// Colorado middle-income credit (MIHTC) sizing, worked by hand from CHFA's adopted 2027 MIHTC Allocation Plan
// (rent or own, paul 4-6 Dec 2026): 4.C Method One (eligible basis x applicable fraction x rate / 5) and Method Two
// (gap / price / 5), the smaller wins; 4.A $1,000,000 floor (flag) and $5,000,000 cap; 4.E.4 30% rate, up to 40%.
// Invented figures only. Usage: node test/deal-mihtc.test.js
'use strict';
const assert = require('assert');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const cb = require(path.join(ROOT, 'js', 'deal-cost-basis.js'));
const rules = require(path.join(ROOT, 'data', 'policy', 'lihtc-underwriting-rules.json'));
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  PASS ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n    ' + e.message); } }
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.01, msg + ': ' + a + ' vs ' + b);

t('the plan is in the rules file, adopted and quoted', () => {
  assert.strictEqual(rules.sources.S6.title, 'CHFA 2027 Middle Income Housing Tax Credit Allocation Plan');
  ['mihtc_applicable_fraction', 'mihtc_income_range', 'mihtc_credit_rate', 'mihtc_three_methods', 'mihtc_request_limits'].forEach(k => {
    assert.strictEqual(rules.rules[k].status, 'adopted', k); assert.ok(rules.rules[k].quote.length > 40, k + ' quote');
  });
  assert.strictEqual(rules.rules.mihtc_credit_rate.rate, 0.3); assert.strictEqual(rules.rules.mihtc_credit_rate.max_rate, 0.4);
  assert.strictEqual(rules.rules.mihtc_credit_rate.years, 5);
  assert.strictEqual(rules.rules.mihtc_request_limits.min_annual, 1000000); assert.strictEqual(rules.rules.mihtc_request_limits.max_annual, 5000000);
});

t('no MIHTC units: nothing entered, no equity', () => {
  const m = cb.mihtcCredit({ units: 100, mihtcUnits: '', eligibleBasis: 3e7, gap: 1e7, price: 0.8, rules });
  assert.strictEqual(m.entered, false); assert.strictEqual(m.equity, null);
});

t('Method One sets it when the gap is large: $50M x 60/100 x 30% / 5 = $1,800,000', () => {
  const m = cb.mihtcCredit({ units: 100, mihtcUnits: 60, eligibleBasis: 5e7, gap: 3e7, price: 0.8, rules });
  near(m.applicableFraction, 0.6, 'fraction'); near(m.methodOne, 1800000, 'method one');
  near(m.methodTwo, 3e7 / 0.8 / 5, 'method two'); assert.strictEqual(m.setBy, 'basis'); near(m.annual, 1800000, 'annual');
  near(m.equity, 1800000 * 5 * 0.8, 'equity'); assert.strictEqual(m.belowMinimum, false);
});

t('Method Two sets it when the gap is small: $6M gap / 0.8 / 5 = $1,500,000', () => {
  const m = cb.mihtcCredit({ units: 100, mihtcUnits: 60, eligibleBasis: 5e7, gap: 6e6, price: 0.8, rules });
  assert.strictEqual(m.setBy, 'gap'); near(m.annual, 1500000, 'annual'); near(m.equity, 6e6, 'equity closes the gap exactly');
});

t('no gap: no MIHTC', () => {
  const m = cb.mihtcCredit({ units: 100, mihtcUnits: 60, eligibleBasis: 5e7, gap: -2e6, price: 0.8, rules });
  near(m.annual, 0, 'annual'); near(m.equity, 0, 'equity');
});

t('$5,000,000 a year cap', () => {
  const m = cb.mihtcCredit({ units: 200, mihtcUnits: 200, eligibleBasis: 1e8, gap: 5e7, price: 0.8, rules });
  near(m.methodOne, 6e6, 'method one'); near(m.annual, 5e6, 'capped'); assert.ok(m.cappedAnnual); assert.strictEqual(m.setBy, 'cap');
});

t('under $1,000,000 is flagged, not hidden', () => {
  const m = cb.mihtcCredit({ units: 100, mihtcUnits: 40, eligibleBasis: 3e7, gap: 2e7, price: 0.8, rules });
  near(m.annual, 720000, 'annual'); assert.ok(m.belowMinimum); assert.ok(/minimum annual request/.test(m.notes.join(' ')));
});

t('a 40% rate is allowed with the justification note; 41% is refused', () => {
  const m = cb.mihtcCredit({ units: 100, mihtcUnits: 40, eligibleBasis: 3e7, gap: 2e7, price: 0.8, rate: 0.4, rules });
  near(m.methodOne, 960000, 'method one at 40%'); assert.ok(m.rateRaised); assert.ok(/CHFA/.test(m.notes[0]));
  const bad = cb.mihtcCredit({ units: 100, mihtcUnits: 40, eligibleBasis: 3e7, gap: 2e7, price: 0.8, rate: 0.41, rules });
  assert.strictEqual(bad.annual, null); assert.ok(/40%/.test(bad.reason));
});

t('no price: no default, a reason instead', () => {
  const m = cb.mihtcCredit({ units: 100, mihtcUnits: 40, eligibleBasis: 3e7, gap: 2e7, price: '', rules });
  assert.strictEqual(m.equity, null); assert.ok(/No public, dated Colorado price/.test(m.reason));
  near(m.methodOne, 720000, 'Method One still shown');
});

t('a unit carries one program', () => {
  const m = cb.mihtcCredit({ units: 100, mihtcUnits: 40, lihtcUnits: 70, eligibleBasis: 3e7, gap: 2e7, price: 0.8, rules });
  assert.strictEqual(m.equity, null); assert.ok(/one program/.test(m.reason));
});

t('fees come out of equity', () => {
  const m = cb.mihtcCredit({ units: 100, mihtcUnits: 60, eligibleBasis: 5e7, gap: 3e7, price: 0.8, fees: 100000, rules });
  near(m.equity, 1800000 * 5 * 0.8 - 100000, 'net equity');
});

t('Method Three is reported as not run, with the plan citation', () => {
  const m = cb.mihtcCredit({ units: 100, mihtcUnits: 60, eligibleBasis: 5e7, gap: 3e7, price: 0.8, rules });
  assert.strictEqual(m.methodThree.run, false); assert.ok(/4\.C/.test(m.methodThree.reason));
});

t('without the rules file nothing is applied', () => {
  const m = cb.mihtcCredit({ units: 100, mihtcUnits: 60, eligibleBasis: 5e7, gap: 3e7, price: 0.8, rules: null });
  assert.strictEqual(m.equity, null); assert.ok(/rule/.test(m.reason));
});

// Codex P2 on #3237: MIHTC is sized after any added credit, so Method Two counts that credit's equity (and anything it
// replaces) at its final amount, and MIHTC never fills a gap the added credit already closed. Invented scenario A
// figures: 40 federal credit homes and 20 MIHTC homes of 60.
t('Method Two counts an added credit, sized after it', () => {
  const { computeDeal } = require('../js/deal-engine.js');
  const { inputsFor } = require('./helpers/deal-engine-inputs.cjs');
  const run = (extra) => {
    const i = inputsFor('A');
    Object.assign(i.fields, { 'dc-units-30': '10', 'dc-units-40': '10', 'dc-units-50': '10', 'dc-units-60': '10', 'dc-units-120': '20',
      'dc-mihtc-units': '20', 'dc-mihtc-price': '0.8', 'dc-res-sf': '54000', 'dc-restricted-sf': '36000' }, extra || {});
    return computeDeal(i);
  };
  const added = (annual) => ({ 'dc-add-kind': 'other', 'dc-add-annual': String(annual), 'dc-add-years': '10', 'dc-add-price': '0.85',
    'dc-add-fees': '0', 'dc-add-mode': 'supplement', 'dc-add-evidence': 'yes' });
  const base = run(), some = run(added(300000)), lots = run(added(2000000));
  assert.ok(some.creditStack.counted && some.creditStack.added > 0, 'the added credit is counted');
  near(base.costBasis.mihtc.methodTwo - some.costBasis.mihtc.methodTwo, some.creditStack.added / 0.8 / 5, 'Method Two falls by the added equity');
  assert.ok(lots.creditStack.counted && lots.costBasis.mihtc.methodTwo === 0, 'an added credit that closes the gap leaves Method Two at 0');
  assert.strictEqual(lots.creditStack.mihtc, 0, 'so MIHTC adds no equity');
});

t('every view carries the limits: below the $1M minimum, the amount is conditional (#3273)', () => {
  const m = cb.mihtcCredit({ units: 100, mihtcUnits: 40, eligibleBasis: 3e7, gap: 2e7, price: 0.8, rules });
  assert.strictEqual(m.belowMinimum, true); assert.strictEqual(m.conditional, true);
  assert.ok(m.limits.some(l => /third test, its cost limits, is not run/.test(l)), 'Test 3 not run: ' + m.limits.join(' | '));
  assert.ok(m.limits.some(l => /minimum annual request/.test(l)), 'minimum warning');
  assert.ok(m.limits.some(l => /paid in is not modeled/.test(l)), 'pay-in timing');
});

t('in the request range the amount is not conditional but keeps Test 3 and pay-in limits (#3273)', () => {
  const m = cb.mihtcCredit({ units: 100, mihtcUnits: 60, eligibleBasis: 5e7, gap: 3e7, price: 0.8, rules });
  assert.strictEqual(m.belowMinimum, false); assert.strictEqual(m.conditional, false);
  assert.ok(!m.limits.some(l => /minimum annual request/.test(l)), 'no minimum line');
  assert.ok(m.limits.some(l => /not run/.test(l)) && m.limits.some(l => /paid in is not modeled/.test(l)));
});

t('no MIHTC homes: no limits listed', () => {
  assert.deepStrictEqual(cb.mihtcCredit({ units: 100, mihtcUnits: '', eligibleBasis: 3e7, gap: 1e7, price: 0.8, rules }).limits, []);
});

t('the report meta line names the limits (#3273)', () => {
  const win = {}; new Function('window', require('fs').readFileSync(path.join(ROOT, 'js', 'deal-calculator-report-meta.js'), 'utf8'))(win);
  const meta = win.DealCalculatorReportMeta;
  const m = cb.mihtcCredit({ units: 100, mihtcUnits: 40, eligibleBasis: 3e7, gap: 2e7, price: 0.8, rules });
  const line = meta.mihtcLine(m);
  assert.ok(/conditional/i.test(line) && /not run/.test(line) && /not modeled/.test(line), line);
  assert.strictEqual(meta.mihtcLine(cb.mihtcCredit({ units: 100, mihtcUnits: '', rules })), '');
});

console.log(pass + ' passed, ' + fail + ' failed');
process.exitCode = fail ? 1 : 0;
