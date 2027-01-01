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
// figures, standalone: all 60 homes carry MIHTC and none the federal credit (CHFA: MIHTC is standalone).
const { computeDeal } = require('../js/deal-engine.js');
const { inputsFor } = require('./helpers/deal-engine-inputs.cjs');
const STANDALONE = { 'dc-units-30': '0', 'dc-units-40': '0', 'dc-units-50': '0', 'dc-units-60': '0', 'dc-units-120': '60',
  'dc-mihtc-units': '60', 'dc-mihtc-price': '0.8', 'dc-res-sf': '54000', 'dc-restricted-sf': '54000' };
// The register's invented mixed case: 40 federal credit homes and 20 MIHTC homes of 60.
const MIXED = { 'dc-units-30': '10', 'dc-units-40': '10', 'dc-units-50': '10', 'dc-units-60': '10', 'dc-units-120': '20',
  'dc-mihtc-units': '20', 'dc-mihtc-price': '0.8', 'dc-res-sf': '54000', 'dc-restricted-sf': '36000' };
const deal = (...parts) => { const i = inputsFor('A'); Object.assign(i.fields, ...parts); return computeDeal(i); };

t('Method Two counts an added credit, sized after it', () => {
  const added = (annual) => ({ 'dc-add-kind': 'other', 'dc-add-annual': String(annual), 'dc-add-years': '10', 'dc-add-price': '0.85',
    'dc-add-fees': '0', 'dc-add-mode': 'supplement', 'dc-add-evidence': 'yes' });
  const base = deal(STANDALONE), some = deal(STANDALONE, added(300000)), lots = deal(STANDALONE, added(3000000));
  assert.ok(base.creditStack.mihtc > 0, 'non-vacuous: the standalone deal counts MIHTC equity');
  assert.ok(some.creditStack.counted && some.creditStack.added > 0, 'the added credit is counted');
  near(base.costBasis.mihtc.methodTwo - some.costBasis.mihtc.methodTwo, some.creditStack.added / 0.8 / 5, 'Method Two falls by the added equity');
  assert.ok(lots.creditStack.counted && lots.costBasis.mihtc.methodTwo === 0, 'an added credit that closes the gap leaves Method Two at 0');
  assert.strictEqual(lots.creditStack.mihtc, 0, 'so MIHTC adds no equity');
});

// CHFA, State Housing Tax Credit Overview, Credit Types (Oct 2026): MIHTC is a "Standalone credit, cannot be paired with
// other federal or state Housing Tax Credits". Release register, 31 Dec 2026: the gap fell by MIHTC equity with no gate.
t('the rule is in the rules file, adopted and quoted from CHFA', () => {
  const r = rules.rules.mihtc_standalone;
  assert.strictEqual(r.status, 'adopted'); assert.strictEqual(rules.sources[r.source].title, 'CHFA State Housing Tax Credit Overview: Credit Types');
  assert.strictEqual(r.quote, 'Standalone credit, cannot be paired with other federal or state Housing Tax Credits');
});

t('beside federal credit homes, MIHTC is not counted: the gap is the gap without it, and the entries are kept', () => {
  const mixed = deal(MIXED), none = deal(MIXED, { 'dc-mihtc-units': '' });
  const m = mixed.costBasis.mihtc;
  assert.ok(m.entered && m.equity > 0, 'non-vacuous: MIHTC is still sized and shown');
  assert.strictEqual(m.compatible, false);
  assert.match(m.notCountedReason, /^Not counted: MIHTC is a standalone credit/);
  assert.match(m.notCountedReason, /federal housing credit \(40 homes\)/);
  assert.ok(m.limits[0] === m.notCountedReason, 'every export view leads with why');
  assert.strictEqual(m.conditional, !!(m.belowMinimum || m.rateRaised), 'conditional stays CHFA\'s minimum or rate test, so no rate-approval line appears');
  assert.ok(!m.limits.some(function (l) { return /counts in full as a source/.test(l); }), 'no view says the excluded equity counts in full');
  assert.strictEqual(mixed.creditStack.mihtc, 0, 'no MIHTC equity in the sources');
  near(mixed.creditStack.federal, none.creditStack.federal, 'federal equity unchanged');
  near(mixed.gap, none.gap, 'the gap is the gap without MIHTC');
  near(mixed.gapBeforeDeferred, none.gapBeforeDeferred, 'before the deferred fee too');
  near(mixed.creditStack.investorFees, none.creditStack.investorFees, 'MIHTC investor fees are not taken either');
  assert.ok(mixed.gapCommitted && (mixed.gapCommitted.gap === null ? none.gapCommitted.gap === null : Math.abs(mixed.gapCommitted.gap - none.gapCommitted.gap) < 0.01),
    'the committed-only gap matches too');
  const chk = require('../js/deal-engine.js').dealChecks(mixed);
  const item = chk.items.find((x) => x.id === 'mihtc_standalone');
  assert.ok(item && item.status === 'fail' && /CHFA State Housing Tax Credit Overview/.test(item.citation || ''), 'a failing deal check names the conflict');
  assert.ok(!require('../js/deal-engine.js').dealChecks(none).items.some((x) => x.id === 'mihtc_standalone'), 'no check without MIHTC');
});

t('the state credit also blocks MIHTC', () => {
  const r = deal(STANDALONE, { 'dc-state-annual': '500000', 'dc-state-price': '0.85' });
  if (!(r.costBasis.stateCredit && r.costBasis.stateCredit.entered)) throw new Error('non-vacuous: the state credit is entered (' + JSON.stringify(r.costBasis.stateCredit && r.costBasis.stateCredit.reason) + ')');
  assert.strictEqual(r.costBasis.mihtc.compatible, false);
  assert.match(r.costBasis.mihtc.notCountedReason, /state housing credit/);
  assert.strictEqual(r.creditStack.mihtc, 0);
});

t('a state credit typed as $0 adds no credit, so standalone MIHTC still counts (Codex, #3617)', () => {
  // A 4% bond deal on the fall state credit path, the case Codex traced.
  const four = (extra) => { const i = inputsFor('A'); i.creditRate = 0.04; Object.assign(i.fields, STANDALONE, { 'dc-state-path': 'bond_fall', 'dc-state-price': '0.85' }, extra || {}); return computeDeal(i); };
  const blank = four(), zero = four({ 'dc-state-annual': '0' });
  if (!(blank.creditStack.mihtc > 0)) throw new Error('non-vacuous: MIHTC counts with the state credit blank (' + blank.creditStack.mihtc + ')');
  if (!(zero.costBasis.stateCredit && zero.costBasis.stateCredit.entered)) throw new Error('non-vacuous: the $0 state credit reads as entered');
  assert.strictEqual(zero.costBasis.mihtc.compatible, true);
  near(zero.creditStack.mihtc, blank.creditStack.mihtc, 'MIHTC equity is the same as with the state credit blank');
  near(zero.gapBeforeDeferred, blank.gapBeforeDeferred, 'and so is the gap');
});

t('standalone MIHTC still counts, and the gap falls by its equity', () => {
  const r = deal(STANDALONE), none = deal(STANDALONE, { 'dc-mihtc-units': '' });
  assert.strictEqual(r.costBasis.mihtc.compatible, true); assert.strictEqual(r.costBasis.mihtc.notCountedReason, null);
  assert.ok(r.costBasis.mihtc.limits.some(function (l) { return /counts in full as a source/.test(l); }), 'counted MIHTC keeps its pay-in caveat');
  assert.ok(r.creditStack.mihtc > 0);
  near(none.gapBeforeDeferred - r.gapBeforeDeferred, r.creditStack.mihtc, 'the gap falls by exactly MIHTC equity');
  assert.ok(!require('../js/deal-engine.js').dealChecks(r).items.some((x) => x.id === 'mihtc_standalone'));
});

t('without the standalone rule in the rules file, nothing is gated (a rule is applied only when sourced)', () => {
  const i = inputsFor('A'); Object.assign(i.fields, MIXED);
  i.costRules = JSON.parse(JSON.stringify(i.costRules)); delete i.costRules.rules.mihtc_standalone;
  const r = computeDeal(i);
  assert.strictEqual(r.costBasis.mihtc.compatible, true);
  assert.ok(r.costBasis.rules.some((x) => x.key === 'mihtc_standalone' && !x.applied), 'the rules list says it is not applied');
});

t('grants and loans are unchanged by the gate', () => {
  const a = deal(MIXED), b = deal(MIXED, { 'dc-mihtc-units': '' });
  near(a.impactGrant || 0, b.impactGrant || 0, 'grant');
  near(a.totalLoanPrincipal || 0, b.totalLoanPrincipal || 0, 'loans');
  near(a.mortgage || 0, b.mortgage || 0, 'first mortgage');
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
