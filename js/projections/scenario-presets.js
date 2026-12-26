/**
 * scenario-presets.js — the Scenario Builder's preset scenarios.
 *
 * Each preset is a percentage of the State Demography Office's (SDO) own
 * forecast for the place loaded: births, deaths and net migration. 100 on all
 * three is SDO's forecast, the one the HNA page's 20-year figure uses. Because
 * the percentages apply to each place's own forecast, a preset means the same
 * thing in a small town as in Denver.
 *
 * The low and high presets come from the record (paul 26 Dec 2026, "do the
 * plan", step 4): across 551 ten-year spans for Colorado counties of 20,000+
 * people, launched 1980-2015, net migration in the next ten years came in at
 * 0.30 to 1.42 times the ten years before in the middle half of cases, and
 * outside 0.5 to 1.5 times in 6 of 10 (SDO county components of change,
 * Vintage 2025, data/hna/source/dola_components_county.csv). The presets are
 * that middle half, rounded: 30% and 140%. test/migration-record.test.mjs
 * re-derives the figures from the file.
 *
 * The HNA page's low and high lines are not these presets: they scale the
 * projected growth by 15% either way (js/hna/hna-utils.js).
 *
 * Exposes: window.ScenarioPresets
 */
(function () {
  'use strict';

  // methods-spec:begin growth-presets
  const PRESETS = [
    {
      key: 'baseline',
      label: 'SDO forecast',
      short: 'All at 100%',
      description: 'The State Demography Office’s forecast for this place, with births, deaths and migration as SDO projects them. It gives the HNA page’s 20-year figure.',
      color: '#4a90d9',
      params: { births_pct: 100, deaths_pct: 100, migration_pct: 100 },
    },
    {
      key: 'low_growth',
      label: 'Low migration',
      short: 'Moving in at 30%',
      description: 'SDO’s forecast with 30% of its net arrivals each year. In a quarter of past decades, a county’s migration came in this low or lower against the decade before. Births and deaths follow SDO’s forecast.',
      color: '#e07b39',
      params: { births_pct: 100, deaths_pct: 100, migration_pct: 30 },
    },
    {
      key: 'high_growth',
      label: 'High migration',
      short: 'Moving in at 140%',
      description: 'SDO’s forecast with 1.4 times its net arrivals each year. In a quarter of past decades, a county’s migration came in this high or higher against the decade before. Births and deaths follow SDO’s forecast.',
      color: '#4caf50',
      params: { births_pct: 100, deaths_pct: 100, migration_pct: 140 },
    },
  ];

  function cloneParams(params) {
    return {
      births_pct: params.births_pct,
      deaths_pct: params.deaths_pct,
      migration_pct: params.migration_pct,
    };
  }

  const byKey = {};
  PRESETS.forEach(function (preset) {
    byKey[preset.key] = preset;
  });

  // The record behind the low and high presets, for the line pages show beside them.
  const RECORD = {
    line: 'In past decades, a county’s migration over ten years landed outside half to one and a half times its pace over the ten years before, 6 times in 10.',
    detail: 'Across 551 ten-year spans for Colorado counties of 20,000+ people, launched 1980 to 2015, net migration came in at 0.30 to 1.42 times the ten years before in the middle half of cases. The low and high presets are that middle half, rounded. It measures how much migration swings from one decade to the next, not how far a State Demography Office forecast missed: no record of past SDO forecasts is published.',
    source: 'Colorado State Demography Office, county components of change, Vintage 2025 (October 2026)',
    middle_half: [0.30, 1.42],
    outside_half_to_one_and_a_half: 0.60,
    spans: 551,
  };
  // methods-spec:end growth-presets

  window.ScenarioPresets = {
    record: RECORD,
    list: PRESETS,
    byKey: byKey,
    keys: PRESETS.map(function (preset) { return preset.key; }),
    paramsFor: function (key) {
      return byKey[key] ? cloneParams(byKey[key].params) : null;
    },
  };
})();
