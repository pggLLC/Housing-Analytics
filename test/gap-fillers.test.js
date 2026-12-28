#!/usr/bin/env node
/**
 * gap-fillers — js/gap-fillers.js says which usual gap sources a project qualifies for
 * (paul, 28 Dec 2026: "check project qualifications for gap funding"). Each case is held
 * to the file the rule comes from, not to copied numbers:
 *   - the AMI midpoint lines, per-home amounts and caps: data/policy/lihtc-underwriting-rules.json
 *     (state_gap_pilot, QAP 3.B.9) and the 9% state pairing (credit_cap_state_with_9pct, QAP 3.L);
 *   - Prop 123 standing: data/policy/prop123_jurisdictions.json next_cycle.filings, matched by
 *     LocalIncentivesData (the site's one name rule);
 *   - CMF and HOF: data/policy/soft-funding-status.json.
 * And the full calculator offers DOH and HOF as programs, whose references exist.
 */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const GF = require('../js/gap-fillers.js');
const L = require('../js/local-incentives-data.js');
const rules = read('data/policy/lihtc-underwriting-rules.json');
const soft = read('data/policy/soft-funding-status.json');
const p123j = read('data/policy/prop123_jurisdictions.json');
const geo = read('data/hna/geo-config.json');
const pilot = rules.rules.state_gap_pilot;

const homes = (spec) => GF.midpoint(spec);
const LOW = homes({ 30: 10, 40: 15, 50: 15, 60: 10 });   // midpoint 45
const HIGH = homes({ 50: 10, 60: 40 });                  // midpoint 58
const row = (plan, k) => plan.rows.find(r => r.k === k);
const place = (county, placeId, year) => GF.p123Place(L, p123j, geo, { county, place: placeId || '', year: year || '2027' });
const run = (over) => GF.evaluate(Object.assign({ rules, soft, year: '2027', credit: '9', units: LOW.units, midpoint: LOW.midpoint, owner: 'for_profit', entered: {} }, over));
// The first county whose unincorporated area is in each DOLA state, read from the file, so a data refresh keeps the test true.
const countyIn = (want) => (geo.counties || []).map(c => c.geoid).find(g => { const j = place(g); return j && (want === null ? j.status === null : j.status === want); });

test('the AMI midpoint is the unit-weighted average AMI (QAP 3.B.9)', () => {
  assert.strictEqual(LOW.units, 50);
  assert.strictEqual(LOW.midpoint, 45);
  assert.strictEqual(HIGH.midpoint, 58);
});

test('at or under the line: DOH fits, sized from the rules file, grant only for a nonprofit owner', () => {
  const line = pilot.doh_terms.ami_midpoint_max.round_one, t = pilot.by_year['2027'].doh.round_one;
  assert.ok(LOW.midpoint <= line);
  const plan = run({});
  const d = row(plan, 'doh');
  assert.strictEqual(d.fit, 'yes');
  assert.strictEqual(d.amt, Math.min(t.per_unit * 50, t.max));
  assert.match(d.text, /2% cash-flow loan for a for-profit owner/);
  assert.strictEqual(row(run({ owner: 'nonprofit' }), 'doh').grant, true);
  assert.strictEqual(row(plan, 'state').fit, 'yes');
  assert.strictEqual(row(plan, 'state').annual, rules.rules.credit_cap_state_with_9pct.fixed_annual);
});

test('a Supportive Housing application gets DOH above the line', () => {
  const d = row(run({ units: HIGH.units, midpoint: HIGH.midpoint, psh: true, j123: place(countyIn(null)) }), 'doh');
  assert.strictEqual(d.fit, 'yes');
  assert.match(d.text, /Supportive Housing/);
});

test('above the line: OEDIT only in a Prop 123 eligible jurisdiction, else DOH\'s must-pay loan', () => {
  const approved = countyIn('Approved'), unfiled = countyIn(null);
  assert.ok(approved && unfiled, 'the file has an approved and an unfiled county to test with');
  const a = row(run({ units: HIGH.units, midpoint: HIGH.midpoint, j123: place(approved) }), 'p123');
  const t = pilot.by_year['2027'].oedit.round_one;
  assert.strictEqual(a.fit, 'yes');
  assert.strictEqual(a.amt, Math.min(t.per_unit * 50, t.max));
  const u = run({ units: HIGH.units, midpoint: HIGH.midpoint, j123: place(unfiled) });
  assert.strictEqual(row(u, 'doh_loan').fit, 'check');
  assert.ok(!row(u, 'p123'), 'no OEDIT row outside an eligible jurisdiction');
  const contingent = countyIn('Contingent Approval');
  if (contingent) assert.strictEqual(row(run({ units: HIGH.units, midpoint: HIGH.midpoint, j123: place(contingent) }), 'p123').fit, 'check');
  // 2028: a place can still file by 1 November 2027, so no filing reads Check, not Doesn't fit.
  assert.strictEqual(place(unfiled, '', '2028').fit, 'check');
});

test('every DOLA 2027-2029 filing resolves to a place or county (non-vacuity of the match)', () => {
  const g = L.geographies(geo);
  const names = p123j.next_cycle.filings.map(f => f.name);
  const hit = names.filter(n => L.resolveFilingName(n, g));
  assert.ok(names.length > 100, 'the file lists the 2027-2029 filings');
  assert.ok(hit.length >= names.length - 3, hit.length + ' of ' + names.length + ' resolved');
});

test('outside the pilot nothing is offered as a pilot award', () => {
  assert.strictEqual(row(run({ credit: '4' }), 'pilot').fit, 'no');
  assert.strictEqual(row(run({ credit: '4' }), 'state').fit, 'check');
  assert.strictEqual(row(run({ year: '2026' }), 'pilot').fit, 'no');
  assert.strictEqual(row(run({ pilotOff: true }), 'pilot').fit, 'no');
});

test('CMF and HOF follow their program record and are never sized', () => {
  const plan = run({});
  ['cmf', 'hof'].forEach(k => { const r = row(plan, k); assert.ok(r.fit === 'check' || r.fit === 'no'); assert.strictEqual(r.amt, undefined); });
  assert.match(row(plan, 'hof').text, /senior lender/);
  assert.strictEqual(soft.programs['CHFA-HOF'].restrictions[0], 'CHFA must be senior lender.');
});

test('an entered source reads Entered and is not offered again', () => {
  const plan = run({ entered: { state: true, doh: true, cmf: true } });
  assert.strictEqual(row(plan, 'state').fit, 'have');
  assert.strictEqual(row(plan, 'pilot').fit, 'have');
  assert.strictEqual(row(plan, 'cmf').fit, 'have');
});

test('the full calculator offers DOH and HOF as programs, each with its program record', () => {
  const src = fs.readFileSync(path.join(root, 'js/deal-calculator.js'), 'utf8');
  assert.match(src, /v: 'doh_hdg'/);
  assert.match(src, /v: 'chfa_hof'/);
  assert.match(src, /k: 'doh_hdg', id: 'DOH-HDG'/);
  assert.match(src, /k: 'chfa_hof', id: 'CHFA-HOF'/);
  assert.ok(soft.programs['DOH-HDG'] && soft.programs['CHFA-HOF']);
  assert.match(src, /renderGapFillers\(_lastResult, inputs\)/);
  const html = fs.readFileSync(path.join(root, 'deal-calculator.html'), 'utf8');
  assert.ok(html.indexOf('js/gap-fillers.js') > -1 && html.indexOf('js/gap-fillers.js') < html.indexOf('js/deal-calculator.js'));
});

test('the quick estimate states the same Prop 123 standing sentences', () => {
  const quick = fs.readFileSync(path.join(root, 'hub/deal-quick.js'), 'utf8');
  Object.keys(GF.P123_STATUS).forEach(k => assert.ok(quick.indexOf(GF.P123_STATUS[k].replace(/\u2019/g, '’')) > -1, k));
});

test('a 4% deal is given 3.L Round Two amounts by year and never set to fit', () => {
  const r27 = row(run({ credit: '4', year: '2027' }), 'state'), r28 = row(run({ credit: '4', year: '2028' }), 'state');
  assert.strictEqual(r27.fit, 'check'); assert.strictEqual(r28.fit, 'check');
  assert.match(r27.text, /\$1,000,000[^]*\$675,000/); assert.match(r28.text, /\$1,200,000[^]*\$600,000/);
  assert.doesNotMatch(r27.text, /amount CHFA sets/);
});

test('state credit sizing is cited as QAP 3.M.1, never 3.M.2 (the basis boost)', () => {
  assert.match(row(run({}), 'state').text, /3\.M\.1/);
  ['js/gap-fillers.js', 'js/deal-calculator.js', 'hub/deal-quick.js'].forEach(f => assert.doesNotMatch(fs.readFileSync(path.join(root, f), 'utf8'), /3\.M\.2\b[^.]*state credit|state credit[^.]*3\.M\.2/, f));
});

test('the nonprofit grant says its state-money treatment is an assumption', () => {
  const r = row(run({ owner: 'nonprofit' }), 'doh');
  assert.ok(r.grant); assert.match(r.text, /assumption/);
});

test('the full calculator counts a kept state amount as entered only when ticked awarded, and the tap ticks it', () => {
  const src = fs.readFileSync(path.join(root, 'js/deal-calculator.js'), 'utf8');
  assert.match(src, /state: !!fields\['dc-state-awarded'\] && Number\(fields\['dc-state-annual'\]\) > 0/);
  assert.match(src, /getElementById\('dc-state-awarded'\); if \(aw\) aw\.checked = true/);
  assert.match(src, /skip: 'Not needed'/);
});

test('with the pilot marked unavailable, the 9% state credit is 3.L\'s no-pilot amount', () => {
  const by = rules.rules.credit_cap_state_with_9pct.by_year;
  ['2027', '2028'].forEach(y => {
    const r = row(run({ year: y, pilotOff: true }), 'state');
    assert.strictEqual(r.annual, by[y].without_pilot.fixed_annual, y);
  });
  assert.strictEqual(row(run({ year: '2027' }), 'state').annual, by['2027'].fixed_annual);
});

test('the midpoint counts every income band, as QAP 3.B.9 defines it', () => {
  assert.strictEqual(GF.midpoint({ 30: 30, 100: 30 }).midpoint, 65);
  const src = fs.readFileSync(path.join(root, 'js/deal-calculator.js'), 'utf8');
  assert.doesNotMatch(src, /pct > 80 \|\| !fields\['dc-chk-'/);
  assert.match(src, /'dc-plan-cost-limit', 'dc-fill-psh'\]/);
  assert.match(src, /Gap funding already has 5 rows/);
});

test('Round Two amounts follow the rules file by year and without the pilot', () => {
  assert.deepStrictEqual(GF.roundTwoAmounts(rules, '2027', false), { accelerated: 1000000, standard: 675000 });
  assert.deepStrictEqual(GF.roundTwoAmounts(rules, '2027', true), { accelerated: 1100000, standard: 800000 });
  assert.deepStrictEqual(GF.roundTwoAmounts(rules, '2026', false), { accelerated: 1300000, standard: 600000 });
  assert.match(row(run({ credit: '4', year: '2027', pilotOff: true }), 'state').text, /\$1,100,000[^]*\$800,000/);
  const src = fs.readFileSync(path.join(root, 'js/deal-calculator.js'), 'utf8');
  assert.match(src, /rdm && rdm\.available && Array\.isArray\(rdm\.restrictedRows\)/);
});
