#!/usr/bin/env node
/**
 * The recommended income mix for a tax credit project (Places > Housing need) must be one a tax credit deal could use:
 * its 30-80% AMI homes average 60% AMI or less, the income averaging limit (IRC 42(g)(1)(C)); 100% AMI homes are outside
 * the credit. The "Workforce" mix averaged 61.7% until 30 Nov 2026 (site audit). Vacancy no longer picks that mix: in
 * resort counties most vacant homes are seasonal or second homes.
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const sb = { window: {}, console, Math, Number, Object, Array, String, JSON, isFinite };
vm.createContext(sb);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js/housing-need-projector.js'), 'utf8'), sb);
const HNP = sb.window.HousingNeedProjector;
assert(HNP && typeof HNP.recommendAmiMix === 'function');

const TIERS = [30, 40, 50, 60, 70, 80];
function creditAverage(mix) {
  const homes = TIERS.reduce((s, t) => s + (mix['pct' + t] || 0), 0);
  return TIERS.reduce((s, t) => s + t * (mix['pct' + t] || 0), 0) / homes;
}

const cases = {
  deeply_affordable: { median_household_income: 45000, cost_burdened_pct: 55, vacancy_rate: 0.04 },
  mixed: { median_household_income: 75000, cost_burdened_pct: 45, vacancy_rate: 0.04 },
  workforce: { median_household_income: 110000, cost_burdened_pct: 40, vacancy_rate: 0.04 },
  default_mixed: { median_household_income: 55000, cost_burdened_pct: 40, vacancy_rate: 0.03 },
};
for (const [want, cd] of Object.entries(cases)) {
  const rec = HNP.recommendAmiMix(cd);
  assert.equal(rec.priority, want, want + ' picked');
  const total = Object.values(rec.recommended).reduce((s, v) => s + (Number(v) || 0), 0);
  assert.equal(total, 100, want + ' sums to 100');
  const avg = creditAverage(rec.recommended);
  assert(avg <= 60, want + ' tax credit homes average ' + avg.toFixed(1) + '% AMI, over 60%');
}

// A resort county with many seasonal homes but a modest income no longer reads "workforce" because of vacancy.
const resort = HNP.recommendAmiMix({ median_household_income: 58000, cost_burdened_pct: 40, vacancy_rate: 0.45 });
assert.notEqual(resort.priority, 'workforce', 'vacancy alone does not pick the workforce mix');
assert(!resort.rationale.join(' ').includes('vacancy rate'), 'rationale does not cite vacancy');

// Sabotage: the old workforce mix fails the average.
assert(creditAverage({ pct30: 5, pct40: 8, pct50: 15, pct60: 22, pct70: 22, pct80: 20, pct100: 8 }) > 60);

console.log('ami-mix-income-average: PASS');
