#!/usr/bin/env node
'use strict';
// The Scenario Builder starts from the State Demography Office (SDO) forecast
// and must agree with the two things a reader can check it against:
//
//   1. SDO itself. With births, deaths and migration at 100%, the
//      cohort-component model (js/projections/cohort-component-model.js) run
//      on data/hna/scenario-baseline/<county>.json reproduces SDO's population
//      and households for every county and year.
//   2. The HNA page. At 100% the builder's 20-year homes figure, resident
//      growth and in-commuters, equals the ranking index's
//      future_units_growth_20yr and future_units_needed_20yr for every county,
//      town and CDP that has one. The page says "the same as the HNA page";
//      this is what makes it true.
//
// Expected values come from the data files, not from pinned numbers.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fullHere } = require('./helpers/member-code');  // member code since 8 Dec 2026: checked where it is

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const json = (rel) => JSON.parse(read(rel));

global.window = global;
global.document = { getElementById: () => null, addEventListener() {}, dispatchEvent() {}, querySelector: () => null, documentElement: {} };
global.CustomEvent = function CustomEvent() {};
require(path.join(ROOT, 'js/projections/cohort-component-model.js'));
require(path.join(ROOT, 'js/projections/scenario-presets.js'));
require(path.join(ROOT, 'js/projections/scenario-builder.js'));
const M = global.CohortComponentModel;
const SB = global.ScenarioBuilder;

const index = json('data/hna/ranking-index.json');
const rows = Array.isArray(index.rankings) ? index.rankings : Object.values(index.rankings);
const countyRows = rows.filter((r) => r.type === 'county');
const data = {
  baselines: {},
  projections: {},
  ledger: json('data/hna/projections/places.json').places,
  cross: json('data/hna/cross-county-places.json').places,
};
const baselineDir = 'data/hna/scenario-baseline';
const files = fs.readdirSync(path.join(ROOT, baselineDir)).filter((f) => /^08\d{3}\.json$/.test(f));
for (const f of files) {
  const g = f.slice(0, 5);
  data.baselines[g] = json(`${baselineDir}/${f}`);
  data.projections[g] = json(`data/hna/projections/${g}.json`);
}
assert.deepEqual(Object.keys(data.baselines).sort(), countyRows.map((r) => r.geoid).sort(),
  'one baseline file for each of the index\'s counties');

// 1. The default path is SDO's, for every county and year.
let worstPop = 0;
let worstHh = 0;
for (const [g, b] of Object.entries(data.baselines)) {
  const run = M.project(b, M.DEFAULT_PARAMS);
  assert.equal(run.length, b.sdo.years.length, `${g}: one row per SDO year`);
  run.forEach((r, i) => {
    assert.equal(r.year, b.sdo.years[i], `${g}: years line up`);
    worstPop = Math.max(worstPop, Math.abs(r.population - b.sdo.population[i]));
    worstHh = Math.max(worstHh, Math.abs(r.households - b.sdo.households[i]));
  });
  M.changeFromSdo(b, M.DEFAULT_PARAMS).forEach((c) => {
    assert.equal(c.population, 0, `${g}: no change from SDO at 100%`);
    assert.equal(c.households, 0, `${g}: no household change at 100%`);
  });
}
// Migration is stored to the hundredth of a person; rounding alone moves the
// path by a few people over 26 years (build_scenario_baseline.py checks 5).
assert(worstPop <= 5, `model at 100% drifts from SDO population by ${worstPop.toFixed(2)} people`);
assert(worstHh <= 5, `model at 100% drifts from SDO households by ${worstHh.toFixed(2)}`);

// 2. The builder's 20-year figure at 100% is the HNA page's, everywhere.
const geoFor = (r) => {
  const m = r.metrics || {};
  return {
    geoid: r.geoid, name: r.name, type: r.type, containingCounty: r.containingCounty,
    population: m.population, inCommuters: m.incommuter_need_units, inCommutersHigh: m.incommuter_need_units_high,
  };
};
let checked = 0;
const mismatched = [];
for (const r of rows) {
  const m = r.metrics || {};
  const ctx = SB.contextFor(geoFor(r), data);
  if (ctx.unavailableReason) {
    assert.equal(m.future_units_growth_20yr == null, true,
      `${r.name}: the builder shows nothing (${ctx.unavailableReason}) where the HNA page has ${m.future_units_growth_20yr}`);
    continue;
  }
  if (m.future_units_growth_20yr == null) continue;
  const fig = SB.twentyYearFigure(SB.homesSeries(ctx, M.DEFAULT_PARAMS), ctx);
  checked += 1;
  if (!fig || fig.growth !== m.future_units_growth_20yr || fig.total !== m.future_units_needed_20yr) {
    mismatched.push(`${r.name}: builder ${fig && fig.growth} + ${fig && fig.inCommuters} = ${fig && fig.total}; ` +
      `index ${m.future_units_growth_20yr} → ${m.future_units_needed_20yr}`);
  }
}
// 193 places under 250 households have no town forecast on either surface
// (the builder's unavailableReason and the index's null), so ~350 remain.
assert(checked >= 330, `checked ${checked} jurisdictions against the index (expected 546 less the places under 250 households)`);
assert.deepEqual(mismatched, [], 'builder at 100% differs from the HNA page\'s 20-year figure:\n  ' + mismatched.join('\n  '));

// 3. The two migration presets fall on either side of SDO's forecast. Which
//    side is not fixed: where the people SDO has moving in form fewer
//    households than those moving out (a college town's arriving students and
//    departing graduates), less migration means more homes, and the page says
//    so (scenario-builder.js _updateKeyNumbers).
const presets = global.ScenarioPresets.byKey;
let ordered = 0;
let reversed = 0;
for (const r of countyRows) {
  const ctx = SB.contextFor(geoFor(r), data);
  const at = (key) => SB.homesSeries(ctx, presets[key].params)[20].homesNeeded;
  const [lo, sdo, hi] = ['low_growth', 'baseline', 'high_growth'].map(at);
  // Under 5 homes apart the presets are noise: Hinsdale County (about 400 households) lands at -67.4,
  // -64.5 and -65.8 homes with the 30% and 140% presets (26 Dec 2026).
  if (Math.abs(hi - lo) < 5) continue;
  assert((lo - sdo) * (hi - sdo) < 0, `${r.name}: the low and high migration presets both land on one side of SDO: ${lo}, ${sdo}, ${hi}`);
  const mig = M.averageAnnualMigration(data.baselines[r.geoid], 20);
  if ((hi - lo) * mig < 0) reversed += 1;
  ordered += 1;
}
assert(ordered >= 60, `checked the migration presets for ${ordered} counties`);

// 4. The vacancy the status line names is the county's target vacancy, the
//    one the HNA page divides by.
for (const r of countyRows) {
  const ctx = SB.contextFor(geoFor(r), data);
  const v = data.projections[r.geoid].housing_need.target_vacancy;
  const p = Math.round(v * 1000) / 10;
  const text = (p % 1 === 0 ? p.toFixed(0) : p.toFixed(1)) + '%';
  assert(SB.describeContext(ctx).includes(text), `${r.name}: status names the county's target vacancy, ${text}`);
}

// 5. The page's preset buttons and sliders agree with the presets the model
//    runs: same labels, and every preset value is a value its slider can show.
// hna-scenario-builder.html is a member page since 8 Dec 2026; its buttons are checked in the member build.
const html = fullHere('hna-scenario-builder.html');
for (const preset of html ? global.ScenarioPresets.list : []) {
  const btn = html.match(new RegExp(`data-scenario="${preset.key}"[^>]*>\\s*<span>([^<]+)</span>\\s*<small>([^<]+)</small>`));
  assert(btn, `the page has a ${preset.key} button`);
  assert.equal(btn[1].trim(), preset.label, `${preset.key} button label matches the preset`);
  assert.equal(btn[2].trim(), preset.short, `${preset.key} button detail matches the preset`);
  for (const [key, id] of [['births_pct', 'sbBirthsPct'], ['deaths_pct', 'sbDeathsPct'], ['migration_pct', 'sbMigrationPct']]) {
    const input = html.match(new RegExp(`id="${id}"[^>]*min="(\\d+)" max="(\\d+)" step="(\\d+)" value="(\\d+)"`));
    assert(input, `the page has the ${id} slider`);
    const [min, max, step, value] = input.slice(1).map(Number);
    assert.equal(value, 100, `${id} starts at SDO's forecast`);
    assert.deepEqual([min, max], M.RANGES[key], `${id} covers the range the model reads saved scenarios within`);
    const v = preset.params[key];
    assert(v >= min && v <= max && (v - min) % step === 0, `${preset.key} sets ${key} to ${v}, which ${id} (${min}-${max} by ${step}) cannot show`);
  }
}

// 6. A scenario saved by the earlier model (multipliers and people a year)
//    reads as percentages of the loaded place's own SDO migration.
const mesaMig = M.averageAnnualMigration(data.baselines['08077'], 20);
const legacy = M.paramsFromSaved({ fertility_multiplier: 1.1, mortality_multiplier: 0.9, net_migration_annual: mesaMig / 2 }, mesaMig);
assert.deepEqual([legacy.births_pct, legacy.deaths_pct, legacy.migration_pct], [110, 90, 50], 'legacy multipliers and migrants convert');
// Where SDO expects net departures, the conversion is signed: a saved 0 is
// 0%, SDO's own departures are 100%, and arrivals load at 0% with a note.
const leaving = countyRows.map((r) => [r.geoid, M.averageAnnualMigration(data.baselines[r.geoid], 20)]).filter(([, m]) => m < 0);
assert(leaving.length >= 1, 'at least one county where SDO expects more people to leave than arrive');
for (const [geoid, mig] of leaving) {
  assert.equal(M.paramsFromSaved({ net_migration_annual: 0 }, mig).migration_pct, 0, `${geoid}: a saved 0 is 0%`);
  assert.equal(M.paramsFromSaved({ net_migration_annual: mig }, mig).migration_pct, 100, `${geoid}: SDO's departures are 100%`);
  const arrivals = M.paramsFromSaved({ net_migration_annual: 500 }, mig);
  assert.equal(arrivals.migration_pct, 0, `${geoid}: arrivals load at the nearest setting`);
  assert(arrivals.migrationNote, `${geoid}: and the reader is told why`);
}

// 7. No setting the sliders allow makes anyone a negative person: above 100%,
//    SDO's departures at an age can outnumber the people of that age.
{
  const src = read('js/projections/cohort-component-model.js');
  const probe = src.replace('pm = s.sm;', 'pm = s.sm; global.__lowest = Math.min(global.__lowest, ...s.sm, ...s.sf);');
  assert.notEqual(probe, src, 'probe applied to the model');
  const saved = global.CohortComponentModel;
  new Function('window', 'global', probe)(global, global);
  const P = global.CohortComponentModel;
  global.CohortComponentModel = saved;
  let scanned = 0;
  for (const [geoid, b] of Object.entries(data.baselines)) {
    global.__lowest = 0;
    P.project(b, { migration_pct: M.RANGES.migration_pct[1] });
    assert(global.__lowest >= 0, `${geoid}: a cohort falls below zero at ${M.RANGES.migration_pct[1]}% migration (${global.__lowest})`);
    scanned++;
  }
  assert.equal(scanned, 64, 'checked every county at the highest migration setting');
}

// 8. A saved scenario's change is worked out on the baseline and added to the
//    HNA projection file's line, so the two must be the same SDO forecast:
//    an older baseline beside a newer projection file moves every setting but
//    100% by an older forecast's change. The baseline sums SDO's file by age
//    and the projection file comes from SDO's components file, so the two
//    differ by SDO's own rounding, a few people (worst 15 in the 2024
//    vintage); a new forecast moves most counties by far more. The weekly
//    data build rebuilds both and must not commit one without the other.
{
  const TOLERANCE = 50;
  let compared = 0;
  const apart = [];
  for (const [g, b] of Object.entries(data.baselines)) {
    const p = data.projections[g];
    const byYear = new Map(p.years.map((y, i) => [y, p.population_dola[i]]));
    b.sdo.years.forEach((y, i) => {
      if (!byYear.has(y) || byYear.get(y) == null) return;
      compared++;
      const d = Math.abs(byYear.get(y) - b.sdo.population[i]);
      if (d > TOLERANCE) apart.push(`${g} ${y}: baseline ${b.sdo.population[i]}, projection file ${byYear.get(y)}`);
    });
  }
  assert(compared >= 64 * 20, `compared ${compared} county-years of the baselines with the projection files`);
  assert.deepEqual(apart, [], 'the Scenario Builder baselines and the HNA projection files are different SDO forecasts; ' +
    'rerun python3 scripts/hna/build_scenario_baseline.py:\n  ' + apart.slice(0, 5).join('\n  '));

  const wf = read('.github/workflows/build-hna-data.yml');
  const line = wf.split('\n').find((l) => /^\s*python3 scripts\/hna\/build_scenario_baseline\.py/.test(l));
  assert(line, 'the weekly HNA data build rebuilds the Scenario Builder baselines');
  assert(!/\|\||;\s*true|continue-on-error/.test(line), `the baseline rebuild must stop the data build when it fails, not let it commit the new projection files beside the old baselines: ${line.trim()}`);
  const step = wf.slice(wf.lastIndexOf('- name:', wf.indexOf(line)), wf.indexOf(line));
  assert(!/continue-on-error:\s*true/.test(step), 'the baseline rebuild step does not continue on error');
}

console.log(`scenario-baseline-reproduces-sdo: PASS (${files.length} counties within ${worstPop.toFixed(2)} people / ${worstHh.toFixed(2)} households of SDO; ` +
  `${checked} jurisdictions equal the HNA page's 20-year figure; presets bracket SDO in ${ordered} counties, ${reversed} where less migration means more homes)`);
