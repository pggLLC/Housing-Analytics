#!/usr/bin/env node

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const RANKING_PATH = path.join(ROOT, 'data/hna/ranking-index.json');
const DIGEST_DIR = path.join(ROOT, 'data/hna/jurisdiction-metrics-digest');
const OWNERSHIP_PATH = path.join(ROOT, 'data/hna/ownership-need.json');
const HOME_VALUE_CASCADE_PATH = path.join(ROOT, 'data/hna/home-value-cascade.json');
const COVERAGE_PATH = path.join(ROOT, 'docs/qa/metric-digest-coverage-2026-06-30.md');
const BUILDER = path.join(ROOT, 'scripts/hna/build_jurisdiction_metrics_digest.mjs');
const REGIONAL_METRICS = [
  'pct_ami_lte30',
  'pct_ami_31to50',
  'pct_ami_51to80',
  'pct_ami_gt80',
  'pct_housing_built_pre1970',
  'pct_no_hs_degree_25plus',
  'pct_single_parent_households',
  'pct_age_65_plus',
  'pct_bipoc_population',
  'pct_bipoc_households',
  'pct_owner_stock_affordable_80ami',
  'pct_owner_stock_affordable_100ami',
  'pct_owner_stock_affordable_120ami',
];

const B25075_BINS = [
  ['B25075_002E', 0, 9999],
  ['B25075_003E', 10000, 14999],
  ['B25075_004E', 15000, 19999],
  ['B25075_005E', 20000, 24999],
  ['B25075_006E', 25000, 29999],
  ['B25075_007E', 30000, 34999],
  ['B25075_008E', 35000, 39999],
  ['B25075_009E', 40000, 49999],
  ['B25075_010E', 50000, 59999],
  ['B25075_011E', 60000, 69999],
  ['B25075_012E', 70000, 79999],
  ['B25075_013E', 80000, 89999],
  ['B25075_014E', 90000, 99999],
  ['B25075_015E', 100000, 124999],
  ['B25075_016E', 125000, 149999],
  ['B25075_017E', 150000, 174999],
  ['B25075_018E', 175000, 199999],
  ['B25075_019E', 200000, 249999],
  ['B25075_020E', 250000, 299999],
  ['B25075_021E', 300000, 399999],
  ['B25075_022E', 400000, 499999],
  ['B25075_023E', 500000, 749999],
  ['B25075_024E', 750000, 999999],
  ['B25075_025E', 1000000, 1499999],
  ['B25075_026E', 1500000, 1999999],
  ['B25075_027E', 2000000, null],
];

const OWNERSHIP_AFFORD = {
  // The builder's rate is the one dated MORTGAGE_RATE; read it, don't copy it.
  rateAnnual: require('../js/hna/ownership-finance.js').MORTGAGE_RATE.rateAnnual,
  termYears: 30,
  downPaymentPct: 0.10,
  pmiPctAnnual: 0.005,
  paymentToIncome: 0.30,
};
// Property tax and insurance are the county's measured rates (data/hna/county-owner-costs.json, 29 Dec 2026).
const OWNER_COSTS = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/hna/county-owner-costs.json'), 'utf8'));

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function countyAmiGap(fips) {
  const data = readJson(path.join(ROOT, 'data/co_ami_gap_by_county.json'));
  const counties = data.counties || [];
  if (Array.isArray(counties)) return counties.find((row) => String(row.fips) === String(fips)) || null;
  return counties[String(fips)] || null;
}

function placeAmiGap(geoid) {
  return readJson(path.join(ROOT, 'data/co_ami_gap_by_place.json')).places[String(geoid)];
}

function maxAffordablePrice(ami4Person, amiPct, countyFips) {
  const costs = OWNER_COSTS.counties[countyFips] || OWNER_COSTS.state;
  const income = Number(ami4Person) * amiPct;
  const monthlyBudget = income * OWNERSHIP_AFFORD.paymentToIncome / 12;
  const r = OWNERSHIP_AFFORD.rateAnnual / 12;
  const n = OWNERSHIP_AFFORD.termYears * 12;
  const mortgageFactor = r ? r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1) : 1 / n;
  const loanShare = 1 - OWNERSHIP_AFFORD.downPaymentPct;
  const monthlyCostPerDollar = (loanShare * mortgageFactor)
    + ((costs.property_tax_rate + costs.insurance_rate) / 12)
    + (loanShare * OWNERSHIP_AFFORD.pmiPctAnnual / 12);
  return Math.round(monthlyBudget / monthlyCostPerDollar);
}

function ownerStockAffordablePct(acs, maxPrice) {
  const denom = Number(acs.B25075_001E);
  let affordable = 0;
  for (const [key, lower, upper] of B25075_BINS) {
    const count = Number(acs[key]);
    assert.ok(Number.isFinite(count), `${key} should be present`);
    if (maxPrice < lower) continue;
    if (upper == null || maxPrice >= upper) {
      affordable += count;
    } else {
      affordable += count * ((maxPrice - lower + 1) / (upper - lower + 1));
    }
  }
  return Math.round((affordable / denom * 100) * 10) / 10;
}

function runBuilder() {
  const result = spawnSync(process.execPath, [BUILDER], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.strictEqual(result.status, 0, result.stderr || result.stdout);
}

function test(name, fn) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

console.log('Jurisdiction metrics digest — B1 data spine');

test('builder is non-scoring and leaves ranking-index unchanged', () => {
  const before = sha256(RANKING_PATH);
  runBuilder();
  const after = sha256(RANKING_PATH);
  assert.strictEqual(after, before, 'ranking-index.json changed after digest rebuild');
});

const ranking = readJson(RANKING_PATH);
// Digests are named <geoid>.json, one per ranked geography. Match that shape
// rather than any *.json: the directory is a build output, and anything else
// sitting in it is not a digest. A local sync/backup layer restores numbered
// copies here ("08001 2.json"), which made this count 821 and then 866 against
// a committed 546 -- a local-only failure that CI, on a clean checkout, never
// saw. Counting the files this test actually means keeps the assertion exactly
// as strong (CI counts the same 546 either way) while making it unfalsifiable
// by unrelated files that happen to share the directory.
const files = fs
  .readdirSync(DIGEST_DIR)
  .filter((f) => /^\d+\.json$/.test(f));

test('one digest exists for every ranked geography', () => {
  assert.strictEqual(files.length, ranking.rankings.length);
});

test('Silt digest has required schema and tagged metrics', () => {
  const digest = readJson(path.join(DIGEST_DIR, '0870195.json'));
  assert.strictEqual(digest.schema, 'jurisdiction-metrics-digest/v1');
  assert.strictEqual(digest.geography.geoid, '0870195');
  assert.ok(digest.metric_count > 55, `unexpected metric_count ${digest.metric_count}`);
  for (const key of [
    'housing_gap_units',
    'pct_cost_burdened',
    'median_home_value',
    'in_commuters',
    'overall_need_score',
    'workforce_housing_pressure_score',
    'ownership_need_recommendation',
    'ownership_need_renter_cost_burdened',
    'ownership_need_moderate_income_renter_households',
    'rank',
  ]) {
    const metric = digest.metrics[key];
    assert.ok(metric, `missing metric ${key}`);
    for (const required of ['value', 'geography_level', 'confidence', 'source_id', 'as_of', 'measure_type']) {
      assert.ok(Object.prototype.hasOwnProperty.call(metric, required), `${key} missing ${required}`);
    }
  }
});

test('ownership need metrics match the shared ownership artifact', () => {
  const digest = readJson(path.join(DIGEST_DIR, '0870195.json'));
  const ownership = readJson(OWNERSHIP_PATH);
  assert.strictEqual(ownership.schema, 'hna-ownership-need/v1');
  const silt = ownership.records['0870195'];
  assert.ok(silt, 'missing Silt ownership record');
  assert.strictEqual(digest.metrics.ownership_need_recommendation.value, silt.recommendation);
  assert.strictEqual(digest.metrics.ownership_need_rental_pressure_tier.value, silt.rental_pressure_tier);
  assert.strictEqual(digest.metrics.ownership_need_ownership_pressure_tier.value, silt.ownership_pressure_tier);
  assert.strictEqual(digest.metrics.ownership_need_moderate_income_renter_households.value, silt.moderate_income_renter_households);
  assert.strictEqual(digest.metrics.ownership_need_recommendation.source_id, 'hna-affordable-ownership-need');
  assert.strictEqual(digest.metrics.ownership_need_recommendation.measure_type, 'derived');
});

test('county ownership metrics are labeled county-level', () => {
  const digest = readJson(path.join(DIGEST_DIR, '08013.json'));
  assert.strictEqual(digest.geography.type, 'county');
  assert.strictEqual(digest.metrics.ownership_need_recommendation.geography_level, 'county');
  assert.strictEqual(digest.metrics.ownership_need_affordability_classification.geography_level, 'county');
});

test('ownership digest builder consumes FHFA-backed county home-value cascade rows', () => {
  const builder = fs.readFileSync(BUILDER, 'utf8');
  assert.ok(builder.includes("entry.type === 'county' && homeValueCascade?.counties"), 'county cascade branch must be wired');
  const cascade = readJson(HOME_VALUE_CASCADE_PATH);
  const garfield = cascade.counties?.['08045'];
  assert.ok(garfield, 'missing Garfield County cascade row');
  assert.strictEqual(garfield.source, 'fhfa_county_hpi_anchor');
  assert.strictEqual(garfield.confidence, 'medium');
  assert.strictEqual(garfield.fhfa_hpi?.source_level, 'fhfa_county_direct');
});

test('home-value review flags suppress downstream affordability classification', () => {
  const cascade = readJson(HOME_VALUE_CASCADE_PATH);
  const ownership = readJson(OWNERSHIP_PATH);
  const flaggedGeoids = Object.values(cascade.review_flags || {})
    .flat()
    .map((row) => String(row.geoid))
    .filter(Boolean);
  assert.ok(flaggedGeoids.includes('0803620'), 'expected Aspen to remain in the review-flag set');
  for (const geoid of flaggedGeoids) {
    const rec = ownership.records[geoid];
    assert.ok(rec, `missing ownership record for flagged geoid ${geoid}`);
    assert.strictEqual(rec.affordability_classification, null, `${geoid} should not have a modeled affordability classification`);
  }
});

test('B3 workforce housing metrics are bounded and honestly labeled', () => {
  const digest = readJson(path.join(DIGEST_DIR, '0870195.json'));
  const pressure = digest.metrics.workforce_housing_pressure_score;
  assert.ok(pressure.value >= 0 && pressure.value <= 100, `pressure out of bounds: ${pressure.value}`);
  assert.strictEqual(pressure.geography_level, 'place');
  assert.strictEqual(pressure.source_id, 'economic-housing-bridge');
  assert.strictEqual(pressure.measure_type, 'derived');
  assert.ok(pressure.formula_note.includes('Not used for ranking'));

  const serviceShare = digest.metrics.county_service_sector_share_pct;
  assert.strictEqual(serviceShare.geography_level, 'county_context');
  assert.strictEqual(serviceShare.source_id, 'lehd-lodes-county');
  assert.strictEqual(serviceShare.measure_type, 'level');

  const rentTrend = digest.metrics.county_trend_rent_change_2009_2024_pct;
  assert.strictEqual(rentTrend.geography_level, 'county_context');
  assert.strictEqual(rentTrend.measure_type, 'trend');
});

test('regional comparison metrics are present, bounded, and source-tagged for counties and places', () => {
  const fixtures = [
    ['08045', 'county'],
    ['08097', 'county'],
    ['0803620', 'place'],
    ['0812045', 'place'],
  ];
  for (const [geoid, level] of fixtures) {
    const digest = readJson(path.join(DIGEST_DIR, `${geoid}.json`));
    assert.strictEqual(digest.geography.type === 'county' ? 'county' : 'place', level);
    for (const key of REGIONAL_METRICS) {
      const metric = digest.metrics[key];
      assert.ok(metric, `${geoid} missing regional metric ${key}`);
      assert.ok(Number.isFinite(metric.value), `${geoid} ${key} value should be numeric`);
      assert.ok(metric.value >= 0 && metric.value <= 100, `${geoid} ${key} out of percent bounds: ${metric.value}`);
      assert.strictEqual(metric.geography_level, level, `${geoid} ${key} geography_level`);
      assert.strictEqual(metric.measure_type, 'level', `${geoid} ${key} measure_type`);
      // Held to the source's own vintage field, not a pinned string: the
      // pct_ami_* shares are HUD CHAS, the rest are the summary's ACS series.
      let wantAsOf;
      if (String(metric.source_id).startsWith('hud-chas')) {
        wantAsOf = level === 'county'
          ? 'HUD CHAS ' + readJson(path.join(ROOT, 'data/hna/chas_affordability_gap.json')).meta.vintage
          : 'HUD CHAS ' + readJson(path.join(ROOT, 'data/hna/place-chas.json')).meta.vintage_chas;
      } else {
        const acs = readJson(path.join(ROOT, `data/hna/summary/${geoid}.json`)).acsProfile;
        wantAsOf = `ACS ${Number(acs._acsYear) - 4}-${acs._acsYear} 5-year`;
      }
      assert.strictEqual(metric.as_of, wantAsOf, `${geoid} ${key} as_of`);
    }
    // A place on HUD's own CHAS place file is sourced to it; one HUD does not publish stays apportioned.
    const placeRec = level === 'county' ? null : (readJson(path.join(ROOT, 'data/hna/place-chas.json')).places || {})[geoid];
    const sourcePrefix = level === 'county' ? 'hud-chas-county' : placeRec && placeRec.source === 'hud-place-file' ? 'hud-chas-place' : 'hud-chas-place-apportioned';
    for (const key of ['pct_ami_lte30', 'pct_ami_31to50', 'pct_ami_51to80', 'pct_ami_gt80']) {
      assert.strictEqual(digest.metrics[key].source_id, sourcePrefix, `${geoid} ${key} source`);
      assert.strictEqual(digest.metrics[key].denominator_key, 'chas_households_with_ami', `${geoid} ${key} denominator`);
    }
    assert.strictEqual(digest.metrics.pct_housing_built_pre1970.source_id, 'acs-profile-dp04');
    assert.strictEqual(digest.metrics.pct_no_hs_degree_25plus.source_id, 'acs-profile-dp02');
    assert.strictEqual(digest.metrics.pct_single_parent_households.source_id, 'acs-profile-dp02');
    assert.strictEqual(digest.metrics.pct_age_65_plus.source_id, 'acs-profile-dp05');
    assert.strictEqual(digest.metrics.pct_bipoc_population.source_id, 'acs-profile-dp05');
    assert.strictEqual(digest.metrics.pct_bipoc_households.source_id, 'acs-b25003');
    for (const key of ['pct_owner_stock_affordable_80ami', 'pct_owner_stock_affordable_100ami', 'pct_owner_stock_affordable_120ami']) {
      assert.strictEqual(digest.metrics[key].source_id, 'acs-b25075', `${geoid} ${key} source`);
      assert.strictEqual(digest.metrics[key].denominator_key, 'owner_occupied_housing_units', `${geoid} ${key} denominator`);
    }
  }
});

test('regional BIPOC population share recomputes from raw DP05 fields', () => {
  const fixtures = ['08045', '0803620'];
  for (const geoid of fixtures) {
    const digest = readJson(path.join(DIGEST_DIR, `${geoid}.json`));
    const summary = readJson(path.join(ROOT, 'data/hna/summary', `${geoid}.json`));
    const total = Number(summary.acsProfile.DP05_0033E);
    const notHispanicWhite = Number(summary.acsProfile.DP05_0096E);
    assert.ok(Number.isFinite(total) && total > 0, `${geoid} total population`);
    assert.ok(Number.isFinite(notHispanicWhite), `${geoid} non-Hispanic White alone population`);
    const expected = Math.round(((total - notHispanicWhite) / total * 100) * 10) / 10;
    assert.strictEqual(digest.metrics.pct_bipoc_population.value, expected, `${geoid} pct_bipoc_population raw DP05 recompute`);
  }
});

test('regional BIPOC households recomputes from raw B25003 fields', () => {
  const fixtures = ['08045', '0803620'];
  for (const geoid of fixtures) {
    const digest = readJson(path.join(DIGEST_DIR, `${geoid}.json`));
    const summary = readJson(path.join(ROOT, 'data/hna/summary', `${geoid}.json`));
    const total = Number(summary.acsProfile.B25003_001E);
    const notHispanicWhite = Number(summary.acsProfile.B25003H_001E);
    assert.ok(Number.isFinite(total) && total > 0, `${geoid} occupied housing units`);
    assert.ok(Number.isFinite(notHispanicWhite), `${geoid} non-Hispanic White alone householder occupied units`);
    const expected = Math.round(((total - notHispanicWhite) / total * 100) * 10) / 10;
    assert.strictEqual(digest.metrics.pct_bipoc_households.value, expected, `${geoid} pct_bipoc_households raw B25003 recompute`);
  }
});

test('regional BIPOC household source fields are cached for normal profile geographies', () => {
  const summary = readJson(path.join(ROOT, 'data/hna/summary', '08045.json'));
  const acs = summary.acsProfile || {};
  assert.ok(Number.isFinite(Number(acs.B25003_001E)), 'Garfield B25003_001E should be present in the normal summary cache');
  assert.ok(Number.isFinite(Number(acs.B25003H_001E)), 'Garfield B25003H_001E should be present in the normal summary cache');
});

test('regional owner-stock affordability recomputes from raw B25075 fields', () => {
  const fixtures = [
    ['08045', countyAmiGap('08045'), '08045'],
    ['0803620', placeAmiGap('0803620'), '08097'],
  ];
  for (const [geoid, amiGap, countyFips] of fixtures) {
    const digest = readJson(path.join(DIGEST_DIR, `${geoid}.json`));
    const summary = readJson(path.join(ROOT, 'data/hna/summary', `${geoid}.json`));
    const acs = summary.acsProfile || {};
    assert.ok(Number.isFinite(Number(acs.B25075_001E)) && Number(acs.B25075_001E) > 0, `${geoid} B25075 denominator`);
    assert.ok(Number.isFinite(Number(amiGap.ami_4person)) && Number(amiGap.ami_4person) > 0, `${geoid} AMI input`);
    for (const [amiPct, key] of [
      [0.80, 'pct_owner_stock_affordable_80ami'],
      [1.00, 'pct_owner_stock_affordable_100ami'],
      [1.20, 'pct_owner_stock_affordable_120ami'],
    ]) {
      const expected = ownerStockAffordablePct(acs, maxAffordablePrice(amiGap.ami_4person, amiPct, countyFips));
      assert.strictEqual(digest.metrics[key].value, expected, `${geoid} ${key} raw B25075 recompute`);
    }
  }
});

test('regional owner-stock affordability source fields are cached for normal profile geographies', () => {
  const summary = readJson(path.join(ROOT, 'data/hna/summary', '08045.json'));
  const acs = summary.acsProfile || {};
  assert.ok(Number.isFinite(Number(acs.B25075_001E)), 'Garfield B25075_001E should be present in the normal summary cache');
  assert.ok(Number.isFinite(Number(acs.B25075_002E)), 'Garfield B25075_002E should be present in the normal summary cache');
  assert.ok(Number.isFinite(Number(acs.B25075_027E)), 'Garfield B25075_027E should be present in the normal summary cache');

  const builder = fs.readFileSync(path.join(ROOT, 'scripts/hna/build_hna_data.py'), 'utf8');
  const detailStart = builder.indexOf('def _fetch_acs5_detail_tenure_lookup');
  const detailEnd = builder.indexOf('\n\ndef _acs5_detail_tenure_for_geo', detailStart);
  assert.ok(detailStart >= 0 && detailEnd > detailStart, 'test can isolate normal ACS5 detail supplement fetch path');
  const detailBody = builder.slice(detailStart, detailEnd);
  assert.ok(detailBody.includes("f'B25075_{i:03d}E'"), 'normal detail supplement fetches B25075 value bins');
  assert.ok(detailBody.includes('range(1, 28)'), 'normal detail supplement fetches B25075_001E through B25075_027E');
  const fallbackStart = builder.indexOf('def _fetch_acs5_b_series');
  const fallbackEnd = builder.indexOf('\n\ndef fetch_acs_profile', fallbackStart);
  assert.ok(fallbackStart >= 0 && fallbackEnd > fallbackStart, 'test can isolate fallback-only ACS5 B-series path');
  const fallbackBody = builder.slice(fallbackStart, fallbackEnd);
  assert.equal(fallbackBody.includes('B25075_'), false, 'B25075 must not be added only to fallback-only _fetch_acs5_b_series');
});

test('regional comparison fixture values stay stable for Garfield County and Roaring Fork places', () => {
  const expected = {
    '08045': {
      // HUD CHAS 2019-2023 (10 Dec 2026; 10.9 on 2018-2022).
      pct_ami_lte30: 11.3,
      pct_housing_built_pre1970: 14.1,
      pct_no_hs_degree_25plus: 10.6,
      pct_single_parent_households: 5.9,
      pct_age_65_plus: 14.8,
      // ACS 2020-2024 DP05 complement method; cross-checked against Census Reporter B03002.
      pct_bipoc_population: 38.5,
      // ACS 2020-2024 B25003/B25003H complement method; matches EPS report Table 9.
      pct_bipoc_households: 28.3,
    },
    '0803620': {
      // HUD CHAS place file 2019-2023 (10 Dec 2026; 58.2 on the 2018-2022 place file, 60.4 apportioned from tracts before 1 Dec).
      pct_ami_gt80: 54,
      pct_housing_built_pre1970: 18.2,
      pct_no_hs_degree_25plus: 1.2,
      pct_single_parent_households: 4.1,
      pct_age_65_plus: 17.4,
      // ACS 2020-2024 DP05 complement method; cross-checked against Census Reporter B03002.
      pct_bipoc_population: 21.0,
      // ACS 2020-2024 B25003/B25003H complement method; matches EPS report Table 9.
      pct_bipoc_households: 21.8,
    },
    '0812045': {
      // HUD CHAS place file 2019-2023 (10 Dec 2026; 67.4 on the 2018-2022 place file, 64.3 apportioned from tracts before).
      pct_ami_gt80: 67.9,
      pct_housing_built_pre1970: 7.9,
      pct_no_hs_degree_25plus: 12.4,
      pct_single_parent_households: 3.7,
      pct_age_65_plus: 19.9,
    },
  };
  for (const [geoid, metrics] of Object.entries(expected)) {
    const digest = readJson(path.join(DIGEST_DIR, `${geoid}.json`));
    for (const [key, value] of Object.entries(metrics)) {
      assert.strictEqual(digest.metrics[key].value, value, `${geoid} ${key}`);
    }
  }
});

test('regional BIPOC population row is labeled as population, not households', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/hna/hna-renderers.js'), 'utf8');
  assert.ok(src.includes("label: 'BIPOC population share', key: 'pct_bipoc_population'"), 'population row label is present');
  assert.ok(!src.includes("label: 'BIPOC households', key: 'pct_bipoc_population'"), 'population row is not mislabeled as households');
  assert.ok(src.includes("label: 'BIPOC households', key: 'pct_bipoc_households'"), 'household row label is present');
  assert.ok(src.indexOf("key: 'pct_bipoc_population'") < src.indexOf("key: 'pct_bipoc_households'"), 'population row should precede household row');
});

test('regional owner-stock affordability rows are labeled as ownership supply context', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/hna/hna-renderers.js'), 'utf8');
  for (const [label, key] of [
    ['Owner stock affordable at 80% AMI', 'pct_owner_stock_affordable_80ami'],
    ['Owner stock affordable at 100% AMI', 'pct_owner_stock_affordable_100ami'],
    ['Owner stock affordable at 120% AMI', 'pct_owner_stock_affordable_120ami'],
  ]) {
    assert.ok(src.includes(`label: '${label}', key: '${key}', format: 'pct'`), `missing regional row ${label}`);
  }
  assert.ok(src.indexOf("key: 'ownership_need_affordability_classification'") < src.indexOf("key: 'pct_owner_stock_affordable_80ami'"), 'supply rows should follow ownership classification');
  assert.ok(src.indexOf("key: 'pct_owner_stock_affordable_80ami'") < src.indexOf("key: 'pct_owner_stock_affordable_100ami'"), '80% AMI row should precede 100% AMI row');
  assert.ok(src.indexOf("key: 'pct_owner_stock_affordable_100ami'") < src.indexOf("key: 'pct_owner_stock_affordable_120ami'"), '100% AMI row should precede 120% AMI row');
});

test('regional comparison exposes existing ownership need digest metrics as text rows', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/hna/hna-renderers.js'), 'utf8');
  const rows = [
    "label: 'Tenure strategy recommendation', key: 'ownership_need_recommendation', format: 'text'",
    "label: 'Rental pressure tier', key: 'ownership_need_rental_pressure_tier', format: 'text'",
    "label: 'Ownership pressure tier', key: 'ownership_need_ownership_pressure_tier', format: 'text'",
    "label: 'Ownership fit tier', key: 'ownership_need_ownership_fit_tier', format: 'text'",
    "label: 'Modeled affordability classification', key: 'ownership_need_affordability_classification', format: 'text'",
  ];
  for (const needle of rows) {
    assert.ok(src.includes(needle), `regional comparison missing row: ${needle}`);
  }
  assert.ok(src.includes("section: 'Ownership Need'"), 'ownership rows should be grouped under Ownership Need');
  assert.ok(src.includes("if (format === 'text')"), 'regional formatter should handle text-valued digest rows');

  const digest = readJson(path.join(DIGEST_DIR, '08045.json'));
  for (const key of [
    'ownership_need_recommendation',
    'ownership_need_rental_pressure_tier',
    'ownership_need_ownership_pressure_tier',
    'ownership_need_ownership_fit_tier',
    'ownership_need_affordability_classification',
  ]) {
    assert.ok(digest.metrics[key], `fixture digest missing ${key}`);
    assert.strictEqual(typeof digest.metrics[key].value, 'string', `${key} should be text-valued in the digest`);
  }
});

test('bipocPopulationPct returns null when required DP05 fields are missing', () => {
  const probe = [
    `import { bipocPopulationPct } from ${JSON.stringify(`file://${BUILDER}`)};`,
    `const value = bipocPopulationPct({ DP05_0033E: 1000 });`,
    `if (value !== null) throw new Error('expected null, got ' + value);`,
  ].join('\n');
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', probe], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.strictEqual(result.status, 0, result.stderr || result.stdout);
});

test('bipocHouseholdsPct returns null when required B25003 fields are missing', () => {
  const probe = [
    `import { bipocHouseholdsPct } from ${JSON.stringify(`file://${BUILDER}`)};`,
    `const value = bipocHouseholdsPct({ B25003_001E: 1000 });`,
    `if (value !== null) throw new Error('expected null, got ' + value);`,
  ].join('\n');
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', probe], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.strictEqual(result.status, 0, result.stderr || result.stdout);
});

test('ownershipStockAffordablePct returns null when required B25075 bins are missing', () => {
  const probe = [
    `import { ownershipStockAffordablePct, maxAffordableOwnershipPrice } from ${JSON.stringify(`file://${BUILDER}`)};`,
    `const value = ownershipStockAffordablePct({ B25075_001E: 1000, B25075_002E: 25 }, maxAffordableOwnershipPrice(120000, 1.0));`,
    `if (value !== null) throw new Error('expected null, got ' + value);`,
  ].join('\n');
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', probe], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.strictEqual(result.status, 0, result.stderr || result.stdout);
});

test('county-derived metrics are explicitly labeled county_context for places/CDPs', () => {
  let countyContextCount = 0;
  for (const file of files) {
    const digest = readJson(path.join(DIGEST_DIR, file));
    if (digest.geography.type === 'county') continue;
    for (const metric of Object.values(digest.metrics)) {
      if (metric.geography_level === 'county_context') countyContextCount += 1;
      assert.notStrictEqual(metric.geography_level, 'county', `${file} uses county instead of county_context`);
    }
  }
  assert.ok(countyContextCount > 0, 'expected at least one county_context metric on place/CDP digests');
});

test('rate metrics carry denominator floor metadata', () => {
  const digest = readJson(path.join(DIGEST_DIR, '0870195.json'));
  // vacancy_rate_pct since #1657 — the HNA family is percent-scaled and the
  // demographics family publishes a 0-1 fraction under the unsuffixed name.
  for (const key of ['housing_gap_rate_lte30', 'pct_cost_burdened', 'vacancy_rate_pct']) {
    const metric = digest.metrics[key];
    assert.ok(metric.denominator_key, `${key} missing denominator_key`);
    assert.strictEqual(metric.min_denominator, 50, `${key} min denominator changed`);
    assert.ok(Object.prototype.hasOwnProperty.call(metric, 'denominator_floor_applied'), `${key} missing floor flag`);
  }
});

test('single-vintage source metrics are levels, not trends', () => {
  const digest = readJson(path.join(DIGEST_DIR, '0870195.json'));
  assert.strictEqual(digest.metrics.population.measure_type, 'level');
  assert.strictEqual(digest.metrics.median_hh_income.measure_type, 'level');
  assert.strictEqual(digest.metrics.gross_rent_median.measure_type, 'level');
  assert.strictEqual(digest.metrics.future_units_needed_20yr.measure_type, 'projection');
});

test('coverage report exists and summarizes county-context tags', () => {
  const text = fs.readFileSync(COVERAGE_PATH, 'utf8');
  assert.ok(text.includes('Jurisdiction Metrics Digest Coverage'));
  assert.ok(text.includes('county_context'));
  assert.ok(text.includes('Min denominator floor: 50'));
});

/* ── #1717: the workforce layer crosses as files, and destruction comes last ── */

const BRIDGE = path.join(ROOT, 'scripts/hna/economic_housing_bridge.py');

test('the workforce payload does not cross a pipe', () => {
  // The builder sends one record per ranked geography — 1.8 MB for 546 places —
  // and reads ~420 KB back. macOS gives a unix pipe an 8 KB buffer in each
  // direction. On 2026-09-16 that deadlocked: parent and child both alive,
  // both at 0% CPU, both waiting for the other to drain, for 38 minutes.
  //
  // Files remove the condition rather than surviving it, and cost nothing —
  // measured 96.18s against main's 96.75s on the same machine in the same
  // minute.
  const src = fs.readFileSync(BUILDER, 'utf8');
  assert.ok(/'--records', inPath/.test(src) && /'--out', outPath/.test(src),
    'the builder no longer hands the bridge file paths');
  assert.ok(!/\binput:\s*(input|JSON\.stringify)/.test(src),
    'the builder is writing the payload to the child\'s stdin again, which is the '
    + 'deadlock (#1717)');
  assert.ok(/mkdtempSync/.test(src) && /rmSync\(dir/.test(src),
    'the temp directory is not created and removed around the call');
});

test('the bridge accepts file paths, and still accepts stdin', () => {
  const src = fs.readFileSync(BRIDGE, 'utf8');
  assert.ok(/--records/.test(src) && /--out/.test(src),
    'economic_housing_bridge.py no longer takes --records/--out');

  // The stdin fallback is checked by RUNNING it, not by grepping for it.
  //
  // The first version of this assertion scanned the source for
  // json.load(sys.stdin) — and passed after that line was deleted, because the
  // docstring a few lines above happens to name the same call while explaining
  // the deadlock. A guard written to catch mention-versus-usage, failing on
  // mention versus usage.
  const r = spawnSync('python3', [BRIDGE, '--compute-workforce-layer'], {
    cwd: ROOT, encoding: 'utf8', timeout: 30000,
    input: JSON.stringify([{ geoid: '0800000', median_hh_income: 60000,
      median_home_value: 400000, gross_rent_median: 1500, in_commuters: 10,
      commute_ratio: 20, population: 1000, county_lehd: {}, county_trends: {} }]),
  });
  assert.strictEqual(r.status, 0,
    `the documented \`< records.json\` invocation is broken: ${r.stderr || r.error}`);
  assert.ok(Object.keys(JSON.parse(r.stdout || '{}')).includes('0800000'),
    'the stdin path ran but produced nothing for the record it was given');
});

test('a large payload actually round-trips through the files', () => {
  // Behavioural, not just a source scan: 600 records is larger than the 8 KB
  // pipe buffer by two orders of magnitude, so this would hang on the old path.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coho-1717-'));
  try {
    const inPath = path.join(dir, 'in.json');
    const outPath = path.join(dir, 'out.json');
    const records = Array.from({ length: 600 }, (_, i) => ({
      geoid: String(80000 + i).padStart(7, '0'),
      median_hh_income: 60000, median_home_value: 400000, gross_rent_median: 1500,
      in_commuters: 100, commute_ratio: 40, population: 5000,
      county_lehd: {}, county_trends: {},
    }));
    fs.writeFileSync(inPath, JSON.stringify(records));
    assert.ok(fs.statSync(inPath).size > 8192 * 4, 'the fixture is too small to prove anything');
    const r = spawnSync('python3', [BRIDGE, '--compute-workforce-layer', '--records', inPath, '--out', outPath],
      { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
    assert.strictEqual(r.status, 0, `bridge failed: ${r.stderr || r.error}`);
    assert.ok(fs.existsSync(outPath), 'the bridge exited 0 but wrote no output file');
    assert.strictEqual(Object.keys(JSON.parse(fs.readFileSync(outPath, 'utf8'))).length, 600);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('nothing is destroyed before the step that can fail', () => {
  // The other half of #1717, and the one that made a hang expensive rather
  // than merely slow. rmSync used to sit ten lines ABOVE buildEconomicLayer,
  // so 546 tracked digests were deleted before anything that could throw.
  const src = fs.readFileSync(BUILDER, 'utf8');
  const main = src.slice(src.indexOf('function main()'));
  const compute = main.indexOf('buildEconomicLayer(ranking)');
  const destroy = main.indexOf('rmSync(OUT_DIR');
  assert.ok(compute > 0 && destroy > 0, 'main() no longer has both steps to order');
  assert.ok(destroy > compute,
    'the digest directory is deleted before the workforce layer is computed. Any '
    + 'failure in that window leaves 546 tracked files gone and nothing rebuilt (#1717)');
  const digestBuild = main.indexOf('ranking.rankings.map((entry) => buildDigest');
  assert.ok(digestBuild > 0 && destroy > digestBuild,
    'the digests are built after the directory is emptied, so a throw mid-build '
    + 'still leaves it empty');
});

/* ── P01 (closeout ledger, 2026-11-11): a missing rent stays missing ── */

const RENT_METRICS = ['wage_affordability_rent_gap_dollars', 'wage_affordability_rent_burden_pct'];

function runBridge(records) {
  const r = spawnSync('python3', [BRIDGE, '--compute-workforce-layer'], {
    cwd: ROOT, encoding: 'utf8', timeout: 30000, input: JSON.stringify(records),
  });
  assert.strictEqual(r.status, 0, `the bridge failed: ${r.stderr || r.error}`);
  return JSON.parse(r.stdout);
}

test('an invented place with no rent gets no rent gap, and says why', () => {
  // Before this, the bridge read a missing median rent as $0. "Income needed
  // to rent" came out $0, the rent gap came out as minus the whole county wage
  // (a large surplus), and rent burden came out 0%: a favourable result for a
  // place the Census publishes no rent for. 170 of 546 records were affected.
  // The LEHD earnings bins below are invented; they only give the county a wage.
  const lehd = { metrics: { CE01: 100, CE02: 300, CE03: 600 }, CE01: 100, CE02: 300, CE03: 600 };
  const base = { median_home_value: 400000, in_commuters: 10, commute_ratio: 20,
    population: 300, county_lehd: lehd, county_trends: {} };
  const out = runBridge([
    Object.assign({ geoid: '0899901', gross_rent_median: null }, base),
    Object.assign({ geoid: '0899902' }, base),                       // key absent
    Object.assign({ geoid: '0899903', gross_rent_median: 0 }, base), // empty cell
    Object.assign({ geoid: '0899904', gross_rent_median: -666666666 }, base), // ACS sentinel
    Object.assign({ geoid: '0899905', gross_rent_median: 1500 }, base),
  ]);
  const known = out['0899905'];
  assert.ok(typeof known.county_median_annual_wage_estimate === 'number',
    'the invented county has no wage estimate, so this test proves nothing about rent');
  for (const id of ['0899901', '0899902', '0899903', '0899904']) {
    const row = out[id];
    assert.strictEqual(row.wage_affordability_rent_gap_dollars, null,
      `${id}: a rent gap was worked out with no rent (the $0 fallback is back)`);
    assert.strictEqual(row.wage_affordability_rent_burden_pct, null,
      `${id}: a rent burden was worked out with no rent (the $0 fallback is back)`);
    assert.strictEqual(row.wage_affordability_rent_unavailable_reason, 'median_gross_rent_not_published');
    assert.ok(/no median gross rent/.test(row.wage_affordability_rent_unavailable_reason_text || ''),
      `${id}: the missing rent gap carries no plain reason`);
    // Wage and home value are known, so the ownership side is still worked out
    // and is the same figure the known-rent place gets.
    assert.strictEqual(row.wage_affordability_ownership_gap_dollars, known.wage_affordability_ownership_gap_dollars,
      `${id}: the ownership gap changed with the rent, which it does not depend on`);
    assert.strictEqual(row.workforce_housing_pressure_score, known.workforce_housing_pressure_score,
      `${id}: the pressure score moved with the rent, which it does not use`);
  }
  // The known-rent control: $1,500 a month needs $60,000 a year at 30%.
  assert.strictEqual(known.wage_affordability_rent_gap_dollars,
    60000 - known.county_median_annual_wage_estimate);
  assert.ok(known.wage_affordability_rent_burden_pct > 0);
  assert.strictEqual(known.wage_affordability_rent_unavailable_reason, null);
});

test('no committed digest reports a rent gap for a place with no rent', () => {
  const ranking = JSON.parse(fs.readFileSync(RANKING_PATH, 'utf8'));
  let missing = 0;
  let withRent = 0;
  for (const entry of ranking.rankings) {
    const digest = JSON.parse(fs.readFileSync(path.join(DIGEST_DIR, `${entry.geoid}.json`), 'utf8'));
    const rent = entry.metrics ? entry.metrics.gross_rent_median : null;
    const hasRent = typeof rent === 'number' && rent > 0;
    for (const name of RENT_METRICS) {
      const m = digest.metrics[name];
      if (hasRent) {
        // A place with a rent and a county wage still gets its figure.
        if (digest.metrics.wage_affordability_ownership_gap_dollars.value !== null) {
          assert.ok(typeof m.value === 'number', `${entry.geoid} ${name}: has a rent but lost its figure`);
        }
        assert.ok(!('unavailable_reason' in m) || m.value === null,
          `${entry.geoid} ${name}: carries a reason beside a value`);
      } else {
        assert.strictEqual(m.value, null,
          `${entry.geoid} (${entry.name}) ${name} = ${m.value} with no published rent`);
        assert.strictEqual(m.confidence, 'missing');
        assert.ok(m.unavailable_reason_code && m.unavailable_reason && m.unavailable_reason.length > 20,
          `${entry.geoid} ${name}: missing with no reason`);
      }
    }
    if (hasRent) withRent += 1; else missing += 1;
  }
  assert.ok(missing > 0 && withRent > 0, 'the scan needs both kinds of place to mean anything');
  console.log(`  (${missing} places with no published rent, ${withRent} with one)`);
});

test('Collbran has no rent gap; Fruita keeps its own', () => {
  const collbran = JSON.parse(fs.readFileSync(path.join(DIGEST_DIR, '0815605.json'), 'utf8')).metrics;
  assert.strictEqual(collbran.wage_affordability_rent_gap_dollars.value, null);
  assert.strictEqual(collbran.wage_affordability_rent_burden_pct.value, null);
  assert.ok(typeof collbran.wage_affordability_ownership_gap_dollars.value === 'number',
    'Collbran has a home value and a county wage, so its ownership gap stands');
  const fruita = JSON.parse(fs.readFileSync(path.join(DIGEST_DIR, '0828745.json'), 'utf8')).metrics;
  assert.ok(typeof fruita.wage_affordability_rent_gap_dollars.value === 'number');
  assert.ok(fruita.wage_affordability_rent_burden_pct.value > 0);
});

// The 2026 estimate rides as its own fields, read straight from
// data/hna/estimate-2026.json, 100 or more rounded to the nearest 10. It never
// replaces the HUD CHAS fields beside it.
test('2026 estimate fields match estimate-2026.json and leave HUD fields alone', () => {
  const est = readJson(path.join(ROOT, 'data/hna/estimate-2026.json'));
  const r10 = (v) => (Math.abs(v) < 100 ? Math.round(v) : Math.round(v / 10) * 10);
  let checked = 0;
  for (const f of files) {
    const geoid = f.replace('.json', '');
    const digest = readJson(path.join(DIGEST_DIR, f));
    const rec = digest.geography.type === 'county' ? est.counties[geoid] : est.places[geoid];
    const m = digest.metrics;
    for (const base of ['estimate_2026_renter_households', 'estimate_2026_renter_cost_burdened']) {
      for (const suffix of ['', '_low', '_high']) {
        const metric = m[base + suffix];
        assert.ok(metric, `${geoid} missing ${base + suffix}`);
        assert.strictEqual(metric.source_id, 'coho-estimate-2026');
        assert.strictEqual(metric.measure_type, 'estimate');
        assert.strictEqual(metric.label, '2026 estimate');
        if (!rec) assert.strictEqual(metric.value, null, `${geoid} ${base + suffix} has no estimate record`);
      }
    }
    if (!rec) continue;
    const pairs = [
      ['estimate_2026_renter_households', rec.renter.households],
      ['estimate_2026_renter_cost_burdened', rec.renter.cost_burdened_30pct],
    ];
    for (const [base, triple] of pairs) {
      if (!triple) {
        for (const suffix of ['', '_low', '_high']) assert.strictEqual(m[base + suffix].value, null, `${geoid} ${base + suffix}`);
        continue;
      }
      assert.strictEqual(m[base].value, r10(triple.est), `${geoid} ${base}`);
      assert.strictEqual(m[base + '_low'].value, r10(triple.low), `${geoid} ${base}_low`);
      assert.strictEqual(m[base + '_high'].value, r10(triple.high), `${geoid} ${base}_high`);
      assert.ok(m[base + '_low'].value <= m[base].value && m[base].value <= m[base + '_high'].value, `${geoid} ${base} range order`);
    }
    if (m.pct_cost_burdened) assert.notStrictEqual(m.pct_cost_burdened.source_id, 'coho-estimate-2026');
    checked += 1;
  }
  assert.ok(checked > 500, `only ${checked} digests carry a 2026 estimate`);
});

// Homes vacant and for rent or sale (ACS B25004): a town's count is small and its margin wide, and 238 places publish
// 0, which ACS gives as "0 ± 19" (QA, 3 Dec 2026). Where the combined margin is as wide as the count the figure is low
// confidence, and its note gives the margin and, for a town, the county's rate; the rate itself is left as published.
test('active-market vacancy: a count no wider than its margin is low confidence, with the margin and county beside it', () => {
  const status = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/hna/vacancy-status.json'), 'utf8')).geographies;
  const ranking = JSON.parse(fs.readFileSync(RANKING_PATH, 'utf8')).rankings;
  const countyRate = Object.fromEntries(ranking.filter((e) => e.type === 'county').map((e) => [e.geoid, e.metrics.active_market_vacancy_rate_pct]));
  let scanned = 0;
  for (const entry of ranking) {
    const metric = JSON.parse(fs.readFileSync(path.join(DIGEST_DIR, `${entry.geoid}.json`), 'utf8')).metrics.active_market_vacancy_rate_pct;
    const rec = status[entry.geoid];
    if (!metric || metric.value === null || !rec) continue;
    scanned += 1;
    assert.strictEqual(metric.value, entry.metrics.active_market_vacancy_rate_pct, `${entry.geoid}: the rate is published as the ranking index has it`);
    const moe = Math.round(Math.hypot(rec.moe.for_rent, rec.moe.for_sale_only));
    assert.strictEqual(metric.count, rec.active_market_vacant, `${entry.geoid}: count`);
    assert.strictEqual(metric.count_moe, moe, `${entry.geoid}: combined margin`);
    if (moe >= rec.active_market_vacant && moe > 0) {
      assert.strictEqual(metric.confidence, 'low', `${entry.geoid}: ${rec.active_market_vacant} ± ${moe} is not high confidence`);
      assert.ok(metric.note && metric.note.includes('±' + moe.toLocaleString('en-US')), `${entry.geoid}: the note gives the margin: ${metric.note}`);
      const c = entry.type !== 'county' ? countyRate[entry.containingCounty] : null;
      if (c != null) assert.ok(metric.note.includes(c.toFixed(1) + '%'), `${entry.geoid}: the note gives the county's ${c.toFixed(1)}%: ${metric.note}`);
      if (entry.type === 'county') assert.ok(!/%/.test(metric.note), `${entry.geoid}: a county's note names no other county rate`);
    } else {
      assert.ok(!metric.note, `${entry.geoid}: a count wider than its margin needs no note`);
    }
  }
  assert.ok(scanned > 500, `only ${scanned} digests carry an active-market vacancy rate to check`);
});

// The rule itself, on fixtures: a zero, a weak nonzero count, a firm count, a county, and a record with no margin.
test('activeVacancyEvidence: zero and weak counts are low confidence with margin and county; firm counts are not', () => {
  const probe = [
    `import { activeVacancyEvidence } from ${JSON.stringify(`file://${BUILDER}`)};`,
    `const status = {`,
    `  z: { active_market_vacant: 0, moe: { for_rent: 19, for_sale_only: 19 } },`,
    `  w: { active_market_vacant: 12, moe: { for_rent: 20, for_sale_only: 22 } },`,
    `  f: { active_market_vacant: 300, moe: { for_rent: 40, for_sale_only: 30 } },`,
    `  c: { active_market_vacant: 5, moe: { for_rent: 9, for_sale_only: 9 } },`,
    `  n: { active_market_vacant: 5, moe: { for_rent: null, for_sale_only: 9 } },`,
    `};`,
    `const county = (g) => (g === '08999' ? { name: 'Test County, CO', rate: 1.2 } : null);`,
    `const ev = (geoid, type) => activeVacancyEvidence({ geoid, type, containingCounty: '08999', metrics: { active_market_vacancy_rate_pct: 0 } }, status, county);`,
    `const out = { z: ev('z', 'place'), w: ev('w', 'place'), f: ev('f', 'place'), c: ev('c', 'county'), n: ev('n', 'place') };`,
    `console.log(JSON.stringify(out));`,
  ].join('\n');
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', probe], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(result.status, 0, result.stderr || result.stdout);
  const o = JSON.parse(result.stdout.trim().split('\n').pop());
  assert.strictEqual(o.z.count_moe, Math.round(Math.hypot(19, 19)), 'zero: combined margin');
  assert.strictEqual(o.z.confidence, 'low', 'zero: low confidence');
  assert.ok(o.z.note.includes('±27') && o.z.note.includes('1.2%'), `zero: margin and county rate in the note: ${o.z.note}`);
  assert.strictEqual(o.w.confidence, 'low', 'weak nonzero: low confidence');
  assert.ok(o.w.note.includes('12') && o.w.note.includes('±30'), `weak: count and margin in the note: ${o.w.note}`);
  assert.strictEqual(o.f.confidence, undefined, 'firm: confidence left as published');
  assert.strictEqual(o.f.note, undefined, 'firm: no note');
  assert.deepStrictEqual([o.f.count, o.f.count_moe], [300, 50], 'firm: count and margin still carried');
  assert.strictEqual(o.c.confidence, 'low', 'county: low confidence');
  assert.ok(!/%/.test(o.c.note), `county: names no county rate: ${o.c.note}`);
  assert.strictEqual(o.n, null, 'a record with no margin gives no evidence');
});

// HUD's shortfall at or below 30% AMI (paul, 30 Dec 2026, "fix the brief gaps"): every digest carries HUD CHAS
// affordable-and-available homes short, its renter count and COHO's rounded range, read from the CHAS file itself.
// The agreement is with data/hna/chas_affordable_available.json, not a copied number.
test('digest HUD homes short at 30% AMI equals the CHAS affordable-and-available file', () => {
  const chas = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/hna/chas_affordable_available.json'), 'utf8'));
  const r10 = (v) => Math.round(v / 10) * 10;
  let checked = 0;
  for (const file of fs.readdirSync(DIGEST_DIR).filter((n) => n.endsWith('.json'))) {
    const d = JSON.parse(fs.readFileSync(path.join(DIGEST_DIR, file), 'utf8'));
    const set = d.geography.type === 'county' ? chas.counties : chas.places;
    const t = set[d.geography.geoid] && set[d.geography.geoid].tiers && set[d.geography.geoid].tiers['30'];
    const m = d.metrics;
    for (const k of ['hud_homes_short_lte30', 'hud_homes_short_lte30_low', 'hud_homes_short_lte30_high', 'hud_renter_households_lte30']) {
      assert.ok(m[k], `${file}: no ${k}`);
    }
    if (!t) {
      assert.strictEqual(m.hud_homes_short_lte30.value, null, `${file}: no CHAS record, so no HUD count (null, never 0)`);
      continue;
    }
    assert.strictEqual(m.hud_homes_short_lte30.value, t.homes_short, `${file}: HUD homes short`);
    assert.strictEqual(m.hud_renter_households_lte30.value, t.renter_households, `${file}: HUD renter households`);
    assert.strictEqual(m.hud_homes_short_lte30_low.value, Math.max(0, r10(t.homes_short - t.homes_short_moe_90)), `${file}: low end`);
    assert.strictEqual(m.hud_homes_short_lte30_high.value, r10(t.homes_short + t.homes_short_moe_90), `${file}: high end`);
    assert.strictEqual(m.hud_homes_short_lte30.confidence, t.renter_households < 50 ? 'low' : 'medium', `${file}: under 50 renters is low confidence`);
    checked++;
  }
  assert.ok(checked >= 540, `only ${checked} digests matched a CHAS record`);
});

console.log('Done.');
