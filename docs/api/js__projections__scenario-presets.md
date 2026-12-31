# `js/projections/scenario-presets.js`

scenario-presets.js — the Scenario Builder's preset scenarios.

Each preset is a percentage of the State Demography Office's (SDO) own
forecast for the place loaded: births, deaths and net migration. 100 on all
three is SDO's forecast, the one the HNA page's 20-year figure uses. Because
the percentages apply to each place's own forecast, a preset means the same
thing in a small town as in Denver.

The low and high presets come from the record (paul 26 Dec 2026, "do the
plan", step 4): across 551 ten-year spans for Colorado counties of 20,000+
people, launched 1980-2015, net migration in the next ten years came in at
0.30 to 1.42 times the ten years before in the middle half of cases, and
outside 0.5 to 1.5 times in 6 of 10 (SDO county components of change,
Vintage 2025, data/hna/source/dola_components_county.csv). The presets are
that middle half, rounded: 30% and 140%. test/migration-record.test.mjs
re-derives the figures from the file.

The HNA page's low and high lines are not these presets: they scale the
projected growth by 15% either way (js/hna/hna-utils.js).

Exposes: window.ScenarioPresets

_No documented symbols — module has a file-header comment only._
