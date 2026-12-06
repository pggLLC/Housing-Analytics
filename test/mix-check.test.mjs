#!/usr/bin/env node
/**
 * Contract for js/mix-check.js, the need and pencil checks every "ideal deal"
 * recommendation shares.
 *   - every pencil assumption comes from an adopted, sourced CHFA rule in
 *     data/policy/lihtc-underwriting-rules.json, and the quote is the QAP's words;
 *   - the year-1 and year-15 figures follow from those rules by hand arithmetic;
 *   - an unknown input gives a reason, never a zero;
 *   - the need notes fire on burdened bands and stay quiet without them.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const M = require(join(ROOT, 'js/mix-check.js'));
const rules = JSON.parse(readFileSync(join(ROOT, 'data/policy/lihtc-underwriting-rules.json'), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };

// 1. Assumptions come from the rules file, quoted from CHFA's QAP.
const a = M.assumptions(rules);
ok(a.ok && a.vacancy === 0.07 && a.rentGrowth === 0.02 && a.expGrowth === 0.03 && a.opex === 4500 && a.reserve === 350 && a.dscr === 1.15,
  'pencil must use CHFA\'s minimum pro forma assumptions from the rules file');
const R = rules.rules;
ok(/Seven percent on all project income/.test(R.pro_forma_vacancy.quote) && /\$4,500 excluding replacement reserves/.test(R.pupa_minimum.quote) &&
  /\$350\/unit annually for family projects/.test(R.replacement_reserve_minimum.quote), 'each assumption must carry the QAP\'s words');
for (const id of ['pro_forma_vacancy', 'pro_forma_rent_growth', 'pro_forma_expense_growth', 'pupa_minimum', 'replacement_reserve_minimum']) {
  ok(R[id].status === 'adopted' && rules.sources[R[id].source], `${id} must be adopted and name a listed source`);
  const broken = clone(rules); delete broken.rules[id].source;
  ok(!M.assumptions(broken).ok, `${id} without a source must stop the pencil check`);
}

// 2. Hand arithmetic for one tier.
const p = M.pencil({ limits: { '30': 834, '60': 1669 }, units: { '30': 10, '60': 30 }, rules });
const t30 = p.tiers.find((t) => t.tier === '30');
const egi1 = 834 * 12 * 0.93, cost1 = 4850, opex = 4500, reserve = 350;
ok(Math.abs(t30.noi1 - (egi1 - cost1)) < 0.01, '30% year-1 net must be rent × 12 × (1 − vacancy) − (operating cost + reserve)');
const n15 = egi1 * 1.02 ** 14 - (opex * 1.03 ** 14 + reserve);
ok(Math.abs(t30.noi15 - n15) < 0.01, '30% year-15 net must grow rents 2% and operating costs 3% a year, with the reserve flat');
ok(Math.abs(t30.breakevenCost - (egi1 * 1.02 ** 14 - reserve) / 1.03 ** 14) < 0.01, 'operating cost a tier can bear must be set by its weakest year, before the flat reserve');
const senior = M.pencil({ limits: { '30': 834 }, rules, senior: true });
ok(senior.assumptions.reserve === 300 && Math.abs(senior.tiers[0].noi1 - (egi1 - 4800)) < 0.01, 'a senior deal must use the $300 senior reserve');
ok(/\$300 senior replacement reserve/.test(M.assumptionsLine(senior.assumptions)), 'the assumptions line must name the senior reserve');
ok(p.mix && p.mix.units === 40 && Math.abs(p.mix.noi1 - (10 * t30.noi1 + 30 * p.tiers[1].noi1)) < 0.01, 'a mix must sum its units');
ok(/must-pay debt service at 1\.15 coverage/.test(M.mixSentence(p)), 'a mix that pays its way must say how much debt it carries');

// 3. A rent too low to cover costs is called short, with the year.
const low = M.pencil({ limits: { '30': 300 }, units: { '30': 5 }, rules });
ok(low.tiers[0].firstShortYear === 1 && low.tiers[0].debtServiceCapacity === 0, 'a tier short in year 1 carries no debt');
ok(/does not cover its own operating costs even in year 1/.test(M.mixSentence(low)), 'a short mix must say so');
const mid = M.pencil({ limits: { '30': 450 }, rules });
ok(mid.tiers[0].firstShortYear > 1, 'a tier that covers costs at first must name the year it runs short');

// 3b. Homes priced by bedroom size win over two-bedroom pricing.
{
  const byBed = M.pencil({ limits: { '30': 834 }, units: { '30': 3 }, homes: [{ tier: '30', bedrooms: 'studio', rent: 650, units: 2 }, { tier: '30', bedrooms: '2BR', rent: 834, units: 1 }], rules });
  ok(byBed.mix.byBedroom && byBed.mix.units === 3 && Math.abs(byBed.mix.noi1 - (2 * (650 * 12 * 0.93 - 4850) + (834 * 12 * 0.93 - 4850))) < 0.01, 'a mix priced by bedroom must use each home\'s own rent');
  const gap = M.pencil({ limits: { '30': 834 }, homes: [{ tier: '30', bedrooms: '4BR', rent: null, units: 1 }], rules });
  ok(gap.mix && /No CHFA rent limit for 30% AMI 4BR/.test(gap.mix.reason), 'an unpriced bedroom size must be named, not priced at $0');
}

// 4. Unknowns give reasons, not zeros.
for (const [id, field] of [['pupa_minimum', 'per_unit_annual'], ['replacement_reserve_minimum', 'family_per_unit_annual'], ['min_debt_coverage', 'min_coverage'], ['pro_forma_vacancy', 'rate']]) {
  const blank = JSON.parse(JSON.stringify(rules));
  blank.rules[id][field] = null;
  const r = M.pencil({ limits: { '30': 834 }, rules: blank });
  ok(!r.ok && /no usable figure/.test(r.reason), `${id} on file without ${field} must stop the pencil, not run on zero`);
}
ok(!M.pencil({ limits: {}, rules }).ok, 'no rent limits must not pencil');
const unpriced = M.pencil({ limits: { '30': 834 }, units: { '30': 5, '70': 5 }, rules });
ok(unpriced.mix && /No CHFA rent limit for 70% AMI/.test(unpriced.mix.reason), 'a mix with an unpriced tier must say which');

// 5. Need notes.
const burden = M.burdenByBand([
  { key: '31to50', label: '31–50% AMI', households: 282, burdenedPct: 83 },
  { key: '51to80', label: '51–80% AMI', households: 268, burdenedPct: 28 },
  { key: '81to100', label: '81–100% AMI', households: 253, burdenedPct: 6 }]);
ok(burden['31to50'].burdened === 234 && burden['81to100'].burdened === 15, 'burdened households must be households × share');
const nn = M.needNotes({ burden, gap50: 22, lim70: 1947, lim80: 2226, rentRange: M.rentRange([{ rent: 1437 }, { rent: 2475 }]), ruralResort: true, mihtc: { name: 'Middle-income Housing Tax Credit' }, need20yr: 594 });
ok(nn.notes.some((n) => /31–50% AMI .* though only 22 homes/.test(n)), '0-short band with burdened renters must be called real need');
ok(nn.notes.some((n) => /inside the range of current rent measures here \(\$1,437–\$2,475\)/.test(n)), 'income averaging test must use the current-rent range');
// Straddle (v3 review F4, invented): 70% at $1,500 inside $1,200–$1,700, 80% at $1,800 above it.
const st = M.needNotes({ burden, gap50: 22, lim70: 1500, lim80: 1800, rentRange: M.rentRange([{ rent: 1200 }, { rent: 1700 }]) });
const stNote = st.notes.filter((n) => /51–80% AMI/.test(n))[0] || '';
ok(/70% limit is inside the range and the 80% limit is above every one/.test(stNote) && !/inside the range of current rent measures/.test(stNote), 'a limit above the range is never called inside it: ' + stNote);
const both = M.needNotes({ burden, gap50: 22, lim70: 1500, lim80: 1650, rentRange: M.rentRange([{ rent: 1200 }, { rent: 1700 }]) });
ok(both.notes.some((n) => /inside the range of current rent measures here \(\$1,200–\$1,700\)/.test(n)), 'both limits inside the range still read as inside');
ok(nn.workforce && nn.workforce.ruralResort && nn.notes.some((n) => /up to 140%/.test(n)), 'rural resort counties get the middle-income lane');
// The middle-income note's claim about the calculator must match what the calculator does (Codex audit W6, and its
// review of #3291): the engine sizes MIHTC as the smaller of Method One (basis) and Method Two (gap), with Method Three
// not run, and the full calculator has the section the note names.
{
  const cb = require(join(ROOT, 'js/deal-cost-basis.js'));
  const calcSrc = readFileSync(join(ROOT, 'js/deal-calculator.js'), 'utf8');
  const note = nn.notes.find((n) => /Federal tax credits stop at 80% AMI/.test(n)) || '';
  // Invented cases, one where each method is the smaller.
  const byBasis = cb.mihtcCredit({ units: 100, mihtcUnits: 60, eligibleBasis: 5e7, gap: 3e7, price: 0.8, rules });
  const byGap = cb.mihtcCredit({ units: 100, mihtcUnits: 60, eligibleBasis: 5e7, gap: 6e6, price: 0.8, rules });
  const smaller = [byBasis, byGap].every((m) => m.entered && Math.abs(m.annual - Math.min(m.methodOne, m.methodTwo)) < 0.01);
  const sizes = smaller && [byBasis, byGap].every((m) => m.equity > 0);
  const threeRun = byBasis.methodThree.run || byGap.methodThree.run;
  const section = /Middle-income credit \(MIHTC\)/.test(calcSrc);
  ok(!/does not size/.test(note), 'the middle-income note never says the calculator does not size MIHTC');
  ok(sizes === /calculator (sizes|estimates|calculates) (it|this credit|the credit|MIHTC)/.test(note), 'the note says the calculator sizes MIHTC exactly when the engine does');
  ok(!smaller || (/(smaller|lower|lesser) of/.test(note) && !/(larger|higher|greater) of/.test(note)), 'the note names the smaller of the two tests, as the engine takes');
  ok(/basis test/.test(note) && /funding gap/.test(note), 'the note names both tests the engine runs: basis (Method One) and gap (Method Two)');
  ok(threeRun || /cost-limit test not run/.test(note), 'while the engine does not run Method Three, the note says the cost-limit test is not run');
  ok(!/under “Middle-income credit \(MIHTC\)”/.test(note) || section, 'the section the note names exists in the full calculator');
}
ok(nn.notes.some((n) => /20-year need \(594 homes\) is one total/.test(n)), 'the 20-year need must be named as unsplit');
const quiet = M.needNotes({ burden: M.burdenByBand([{ key: '51to80', label: 'x', households: 50, burdenedPct: 10 }]), gap50: 0 });
ok(quiet.notes.length === 0 && quiet.workforce === null, 'no burdened band and no resort county: no notes');
ok(M.rentRange([{ rent: null }, { rent: 0 }]) === null, 'no current rents: no range');

console.log(`mix-check: ${checks} checks passed`);
