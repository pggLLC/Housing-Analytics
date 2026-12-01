'use strict';
// Housing authority partner question (paul, 30 Nov 2026: "every deal should have that as a question
// that needs to be answered"). Not answered by default; the answer changes no figure, and the deal
// checks flag a property tax or DOH grant mismatch. Invented inputs only.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { computeDeal, dealChecks } = require('../js/deal-engine');
const { inputsFor } = require('./helpers/deal-engine-inputs.cjs');

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('  PASS ' + name); }

const DOH_GRANT = { id: 7, program: 'other', amount: 1000000, mode: 'grant', stateRequest: true };
function deal(fields, tranches) {
  const i = inputsFor('A');
  Object.assign(i.fields, fields || {});
  if (tranches) i.tranches = tranches;
  return i;
}
function check(r, id) { return dealChecks(r).items.find((x) => x.id === id); }

console.log('Housing authority partner');

test('not answered by default: the checks ask the question and no figure moves', () => {
  const blank = computeDeal(deal({}));
  const answered = computeDeal(deal({ 'dc-ha-partner': 'slp' }));
  assert.equal(blank.haPartner.answer, null);
  assert.equal(check(blank, 'ha_partner').status, 'look');
  assert.ok(check(blank, 'ha_partner').detail, 'says why');
  assert.equal(check(answered, 'ha_partner').status, 'pass');
  for (const k of ['gap', 'noi', 'mortgage', 'equity', 'netPropTax']) assert.equal(answered[k], blank[k], k + ' unchanged');
});

test('an unknown value counts as not answered', () => {
  assert.equal(computeDeal(deal({ 'dc-ha-partner': 'maybe' })).haPartner.answer, null);
});

test('property tax: full exemption with no housing authority is flagged', () => {
  const r = computeDeal(deal({ 'dc-ha-partner': 'no', 'dc-tax-exempt': '100' }));
  assert.equal(check(r, 'ha_tax').status, 'look');
  assert.equal(check(computeDeal(deal({ 'dc-ha-partner': 'no', 'dc-tax-exempt': '0' })), 'ha_tax').status, 'pass');
  assert.equal(check(computeDeal(deal({ 'dc-ha-partner': 'nonprofit', 'dc-tax-exempt': '100' })), 'ha_tax').status, 'look', 'a nonprofit is not a housing authority interest');
});

test('property tax: an ownership interest with no exemption is flagged, even as an SLP', () => {
  for (const a of ['slp', 'slp_nonprofit', 'gp', 'sponsor']) {
    assert.equal(check(computeDeal(deal({ 'dc-ha-partner': a, 'dc-tax-exempt': '0' })), 'ha_tax').status, 'look', a);
    assert.equal(check(computeDeal(deal({ 'dc-ha-partner': a, 'dc-tax-exempt': '100' })), 'ha_tax').status, 'pass', a);
  }
});

test('property tax check is skipped when NOI is entered by hand', () => {
  const r = computeDeal(deal({ 'dc-auto-noi': false, 'dc-noi': '500000', 'dc-ha-partner': 'slp', 'dc-tax-exempt': '0' }));
  assert.equal(check(r, 'ha_tax'), undefined);
});

test('DOH grant: only a controlling housing authority passes; an SLP or no partner is flagged', () => {
  assert.equal(check(computeDeal(deal({})), 'ha_doh_grant'), undefined, 'no state grant, no check');
  for (const [a, want] of [['', 'look'], ['no', 'look'], ['slp', 'look'], ['gp', 'pass'], ['sponsor', 'pass'], ['nonprofit', 'pass'], ['slp_nonprofit', 'pass']]) {
    const c = check(computeDeal(deal({ 'dc-ha-partner': a }, [DOH_GRANT])), 'ha_doh_grant');
    assert.equal(c.status, want, a || 'blank');
    assert.equal(c.citation, 'QAP 3.B.9');
  }
  // A shared general partner passes but needs confirming with DOH, and says so; a sponsor does not.
  const gp = computeDeal(deal({ 'dc-ha-partner': 'gp' }, [DOH_GRANT]));
  assert.equal(gp.haPartner.grantNeedsConfirm, true);
  assert.ok(check(gp, 'ha_doh_grant').detail, 'the shared-GP caveat is shown');
  assert.equal(computeDeal(deal({ 'dc-ha-partner': 'sponsor' }, [DOH_GRANT])).haPartner.grantNeedsConfirm, false);
});

test('DOH grant check ignores loans, Prop 123 grants and non-state grants', () => {
  for (const t of [Object.assign({}, DOH_GRANT, { mode: 'loan', rate: 2, term: 30 }),
    Object.assign({}, DOH_GRANT, { program: 'prop123' }), Object.assign({}, DOH_GRANT, { stateRequest: false })]) {
    assert.equal(check(computeDeal(deal({ 'dc-ha-partner': 'slp' }, [t])), 'ha_doh_grant'), undefined, JSON.stringify(t));
  }
  // The retired DOLA HTF label is a state request by default.
  const htf = Object.assign({}, DOH_GRANT, { program: 'dola_htf' }); delete htf.stateRequest;
  assert.equal(check(computeDeal(deal({ 'dc-ha-partner': 'slp' }, [htf])), 'ha_doh_grant').status, 'look');
});

test('the page asks the question, not answered by default, and recalculates on change', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'deal-calculator.js'), 'utf8');
  const sel = src.match(/<select id="dc-ha-partner"[\s\S]*?<\/select>/);
  assert.ok(sel, 'select present');
  // The first option is the unanswered state, and the engine reads its value as not answered.
  const first = sel[0].match(/<option value="([^"]*)"/);
  assert.equal(first[1], '', 'first option has an empty value');
  assert.equal(computeDeal(deal({ 'dc-ha-partner': first[1] })).haPartner.answer, null, 'engine reads it as not answered');
  assert.ok(!/selected/.test(sel[0]), 'no option preselected');
  // Answerable in either NOI mode: not inside the auto-NOI inputs, which hide when NOI is entered by hand.
  const autoWrapAt = src.indexOf('<div id="dc-noi-auto-wrap">');
  assert.ok(autoWrapAt > 0 && src.indexOf('<select id="dc-ha-partner"') < autoWrapAt, 'question sits before the auto-NOI wrapper');
  for (const v of ['no', 'nonprofit', 'slp', 'slp_nonprofit', 'gp', 'sponsor']) assert.ok(sel[0].includes('value="' + v + '"'), v);
  assert.match(src, /'dc-prop-tax', 'dc-ha-partner', 'dc-tax-exempt'/, 'in the listener list');
  const reg = fs.readFileSync(path.join(__dirname, '..', 'js', 'deal-calculator-input-registry.js'), 'utf8');
  assert.ok(reg.includes("'dc-ha-partner'"), 'registered');
});

console.log(passed + ' passed');
