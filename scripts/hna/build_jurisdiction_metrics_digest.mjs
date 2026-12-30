#!/usr/bin/env node
/**
 * Build per-jurisdiction metric digests for future brief generation.
 *
 * This is a non-scoring data spine: it reads the committed ranking index and
 * summaries, tags each affordable-housing-relevant metric with provenance, and
 * writes one digest per ranked geography. It must not rebuild or rewrite
 * data/hna/ranking-index.json.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const RANKING_PATH = path.join(ROOT, 'data', 'hna', 'ranking-index.json');
const SUMMARY_DIR = path.join(ROOT, 'data', 'hna', 'summary');
const LEHD_DIR = path.join(ROOT, 'data', 'hna', 'lehd');
const PLACE_CHAS_PATH = path.join(ROOT, 'data', 'hna', 'place-chas.json');
const COUNTY_CHAS_PATH = path.join(ROOT, 'data', 'hna', 'chas_affordability_gap.json');
const AMI_GAP_PLACE_PATH = path.join(ROOT, 'data', 'co_ami_gap_by_place.json');
const AMI_GAP_COUNTY_PATH = path.join(ROOT, 'data', 'co_ami_gap_by_county.json');
const WORKFORCE_NEED_PATH = path.join(ROOT, 'data', 'hna', 'workforce-need.json');
const OWNERSHIP_JS = path.join(ROOT, 'js', 'hna', 'hna-ownership-need.js');
const OWNERSHIP_OUT_PATH = path.join(ROOT, 'data', 'hna', 'ownership-need.json');
const HOME_VALUE_CASCADE_PATH = path.join(ROOT, 'data', 'hna', 'home-value-cascade.json');
const BRIEFS_DIR = path.join(ROOT, 'data', 'jurisdiction-briefs');
const COUNTY_TRENDS_PATH = path.join(ROOT, 'data', 'co-housing-costs', 'county-trends.json');
const OUT_DIR = path.join(ROOT, 'data', 'hna', 'jurisdiction-metrics-digest');
const COVERAGE_PATH = path.join(ROOT, 'docs', 'qa', 'metric-digest-coverage-2026-06-30.md');
const ECONOMIC_BRIDGE = path.join(ROOT, 'scripts', 'hna', 'economic_housing_bridge.py');

const MIN_RATE_DENOMINATOR = 50;

/*
 * Every as_of below is read from the vintage field of the file the value came
 * from, never written as a literal. A single ACS_AS_OF constant used to label
 * every metric, so the HUD CHAS 2019-2023 cost-burden figures were published as
 * "ACS 2020-2024 5-year" -- and the Recommendation repeated that vintage beside
 * the severe-burden figure. test/growth-figure-agrees.test.js holds each
 * metric's label to its source's own vintage field.
 */

/** "ACS 2020-2024 5-year" from a summary's acsProfile._acsYear/_acsSeries. */
export function acsVintageLabel(year, series = 'acs5') {
  const y = Number(year);
  if (!Number.isInteger(y) || y < 1900) return null;
  if (series === 'acs1') return `ACS ${y} 1-year`;
  return `ACS ${y - 4}-${y} 5-year`;
}

/** "HUD CHAS 2019-2023" from a CHAS file's vintage field. */
export function chasVintageLabel(vintage) {
  return vintage ? `HUD CHAS ${vintage}` : null;
}

function readVintages() {
  const read = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);
  const stateAcs = read(path.join(SUMMARY_DIR, '08.json'))?.acsProfile || {};
  const placeChas = read(PLACE_CHAS_PATH)?.meta || {};
  const countyChas = read(COUNTY_CHAS_PATH)?.meta || {};
  const amiPlace = read(AMI_GAP_PLACE_PATH)?.meta || {};
  const amiCounty = read(AMI_GAP_COUNTY_PATH)?.meta || {};
  const wfSources = read(WORKFORCE_NEED_PATH)?.meta?.sources || {};
  const lodesYear = (String(wfSources.lodes_od || '').match(/_(\d{4})\.csv/) || [])[1];
  const pumsYears = (String(wfSources.crosswalk_pums || '').match(/ACS PUMS (\d{4}-\d{4}) 5-year/) || [])[1];
  const vintages = {
    // The fallback for a summary with no stamp of its own. Most geographies
    // are 5-year; the state itself is 1-year, so its series is not the default.
    acsDefault: acsVintageLabel(stateAcs._acsYear, 'acs5'),
    chasPlace: chasVintageLabel(placeChas.vintage_chas),
    chasCounty: chasVintageLabel(countyChas.vintage),
    // co_ami_gap_by_*.json are built from ACS 5-year tables (B25118, B19001,
    // B25063); acs_year is the endpoint year of that 5-year series.
    amiGapPlace: acsVintageLabel(amiPlace.acs_year, 'acs5'),
    amiGapCounty: acsVintageLabel(amiCounty.acs_year, 'acs5'),
    // Since 29 Dec 2026 tiers 30 to 80 of a record whose demand_source is
    // chas_renter_by_hamfi are HUD CHAS on both sides
    // (scripts/hna/apply_chas_renter_demand.py); the file names the CHAS
    // vintage. A file with no CHAS records needs none.
    amiGapChasPlace: amiPlace.demand_source ? chasVintageLabel(amiPlace.chas_vintage) : 'none',
    amiGapChasCounty: amiCounty.demand_source ? chasVintageLabel(amiCounty.chas_vintage) : 'none',
    // data/hna/workforce-need.json records both of its sources' vintages.
    workforceNeed: lodesYear && pumsYears ? `LEHD LODES ${lodesYear} and ACS PUMS ${pumsYears} 5-year` : null,
  };
  for (const [k, v] of Object.entries(vintages)) {
    if (!v) throw new Error(`[metric-digest] no vintage field for ${k}; refusing to label metrics with a guessed vintage`);
  }
  return vintages;
}
const VINTAGES = readVintages();

/** The ACS vintage of the summary this jurisdiction's ACS values came from. */
function acsAsOf(summary) {
  const acs = summary?.acsProfile || {};
  return acsVintageLabel(acs._acsYear, acs._acsSeries) || VINTAGES.acsDefault;
}

/**
 * The vintage of summary fields fetched from the ACS 5-year only, whatever
 * the profile's own series: the B-series detail tables (B25003, B25075;
 * build_hna_data.py stamps their year as _acs5DetailYear) and overcrowding's
 * inputs (backfill_hna_extended_acs_cache.mjs, _acs5BackfillYear). A summary
 * written before those stamps takes the profile's year.
 */
function acs5AsOf(summary, yearKey = '_acs5DetailYear') {
  const acs = summary?.acsProfile;
  return acsVintageLabel(acs?.[yearKey] ?? acs?._acsYear, 'acs5') || VINTAGES.acsDefault;
}

function chasAsOf(chasSource) {
  return chasSource === 'place' ? VINTAGES.chasPlace : VINTAGES.chasCounty;
}

const AMI_GAP_CHAS = 'chas_renter_by_hamfi';
let AMI_GAP_FILES = null;
function amiGapFiles() {
  if (!AMI_GAP_FILES) {
    AMI_GAP_FILES = {
      place: loadOptionalJson(AMI_GAP_PLACE_PATH)?.places || {},
      county: loadOptionalJson(AMI_GAP_COUNTY_PATH) || {},
    };
  }
  return AMI_GAP_FILES;
}

/**
 * Whether the AMI gap record a jurisdiction's gap figures came from is on
 * HUD CHAS. The record's own demand_source decides, so a record the CHAS
 * step left on ACS (no CHAS row) keeps its ACS label. A place on the county
 * fallback reads its county's record.
 */
function amiGapIsChas(entry, amiGapSource) {
  const files = amiGapFiles();
  const rec = String(amiGapSource || '').startsWith('place')
    ? files.place[entry.geoid]
    : countyAmiGap(files.county, countyFipsForEntry(entry));
  return !!rec && rec.demand_source === AMI_GAP_CHAS;
}

function amiGapSourceId(entry, amiGapSource) {
  const src = String(amiGapSource || '');
  const level = src.startsWith('place') ? 'place' : src.startsWith('county') ? 'county' : null;
  if (!level) return 'ami-gap-unknown';
  return `ami-gap-${level}-${amiGapIsChas(entry, src) ? 'chas' : 'acs'}`;
}

function amiGapAsOf(amiGapSource, entry) {
  const place = String(amiGapSource || '').startsWith('place');
  if (entry && amiGapIsChas(entry, amiGapSource)) return place ? VINTAGES.amiGapChasPlace : VINTAGES.amiGapChasCounty;
  return place ? VINTAGES.amiGapPlace : VINTAGES.amiGapCounty;
}
// Recency fields written by scripts/augment_ranking_index_recency.mjs whose
// names do not contain "lihtc". The R1 subset folds in 2026 Round One awards.
const LIHTC_RECENCY_METRICS = new Set([
  'latest_9pct_year', 'latest_4pct_year', 'latest_state_credit_year', 'latest_competitive_year',
  'drought_years', 'recency_basis',
  'regional_latest_9pct_year', 'regional_latest_4pct_year', 'regional_latest_state_credit_year',
  'regional_latest_competitive_year', 'regional_pma_miles',
  'regional_recency_anchor', 'regional_recency_anchor_9pct', 'regional_recency_anchor_4pct',
  'regional_recency_anchor_state_credit', 'regional_recency_anchor_competitive',
]);
const R1_FOLDED_METRICS = new Set([
  'latest_lihtc_year', 'regional_latest_lihtc_year', 'drought_years', 'recency_basis',
]);
// The one dated mortgage rate the HNA pages use (js/hna/ownership-finance.js).
const OwnershipFinance = createRequire(import.meta.url)('../../js/hna/ownership-finance.js');
const OWNERSHIP_AFFORDABILITY_ASSUMPTIONS = {
  rateAnnual: OwnershipFinance.MORTGAGE_RATE.rateAnnual,
  termYears: 30,
  downPaymentPct: 0.10,
  // Colorado's measured owner costs (data/hna/county-owner-costs.json state row); a jurisdiction gets its
  // county's own rates through ownerCostAssumptions().
  propertyTaxPctAnnual: OwnershipFinance.ownerCostsFor('08').propertyTaxRate,
  insurancePctAnnual: OwnershipFinance.ownerCostsFor('08').insuranceRate,
  pmiPctAnnual: 0.005,
  paymentToIncome: 0.30,
};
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

const INTERNAL_METRICS = new Set([
  '_ami_gap_source',
  '_chas_source',
  '_lehd_source',
  'amenity_access_context',
  'home_value_confidence',
  'missing_ami_tiers',
  'opportunity_geography_level',
  'transit_stop_basis',
]);

const RATE_DENOMINATORS = {
  housing_gap_rate_lte30: 'low_income_households_lte30',
  pct_cost_burdened: 'renter_households',
  pct_renter_severe_burdened: 'renter_households',
  pct_deep_tier_burdened: 'low_income_households_lte30',
  pct_burdened_lte30: 'low_income_households_lte30',
  pct_burdened_31to50: 'low_income_households_lte30',
  pct_burdened_51to80: 'low_income_households_lte30',
  pct_burdened_81to100: 'low_income_households_lte30',
  pct_burdened_100plus: 'low_income_households_lte30',
  pct_owner_burdened_30plus: 'owner_households',
  vacancy_rate_pct: 'housing_units',
  pct_renters: 'occupied_households',
  pct_multifamily: 'housing_units',
  pct_sf_detached: 'housing_units',
  pct_2to4_units: 'housing_units',
  overcrowding_rate_pct: 'occupied_households',
};

// Figures the bridge works out from the place's median gross rent. When the
// Census publishes no rent they are null and carry the bridge's reason.
const RENT_DEPENDENT_METRICS = new Set([
  'wage_affordability_rent_gap_dollars',
  'wage_affordability_rent_burden_pct',
]);

const ECONOMIC_METRICS = {
  workforce_housing_pressure_score: {
    source_id: 'economic-housing-bridge',
    measure_type: 'derived',
    geography_level: 'place',
  },
  workforce_housing_home_value_pressure: {
    source_id: 'economic-housing-bridge',
    measure_type: 'derived',
    geography_level: 'place',
  },
  workforce_housing_commute_pressure: {
    source_id: 'economic-housing-bridge',
    measure_type: 'derived',
    geography_level: 'place',
  },
  workforce_housing_service_sector_pressure: {
    source_id: 'economic-housing-bridge',
    measure_type: 'derived',
    geography_level: 'county_context',
  },
  workforce_housing_wage_gap_pressure: {
    source_id: 'economic-housing-bridge',
    measure_type: 'derived',
    geography_level: 'county_context',
  },
  wage_affordability_rent_gap_dollars: {
    source_id: 'economic-housing-bridge',
    measure_type: 'level',
    geography_level: 'place',
  },
  wage_affordability_ownership_gap_dollars: {
    source_id: 'economic-housing-bridge',
    measure_type: 'level',
    geography_level: 'place',
  },
  wage_affordability_rent_burden_pct: {
    source_id: 'economic-housing-bridge',
    measure_type: 'rate',
    geography_level: 'place',
  },
  county_service_sector_share_pct: {
    source_id: 'lehd-lodes-county',
    measure_type: 'level',
    geography_level: 'county_context',
  },
  county_median_annual_wage_estimate: {
    source_id: 'lehd-lodes-county-earnings-bin-estimate',
    measure_type: 'level',
    geography_level: 'county_context',
  },
  county_trend_rent_change_2009_2024_pct: {
    source_id: 'county-housing-cost-trends-acs-cohorts',
    measure_type: 'trend',
    geography_level: 'county_context',
  },
  county_trend_income_change_2009_2024_pct: {
    source_id: 'county-housing-cost-trends-acs-cohorts',
    measure_type: 'trend',
    geography_level: 'county_context',
  },
  county_trend_rent_burden_2024_pct: {
    source_id: 'county-housing-cost-trends-acs-cohorts',
    measure_type: 'level',
    geography_level: 'county_context',
  },
  county_trend_vacancy_rate_2024_pct: {
    source_id: 'county-housing-cost-trends-acs-cohorts',
    measure_type: 'level',
    geography_level: 'county_context',
  },
  county_trend_total_housing_units_2024: {
    source_id: 'county-housing-cost-trends-acs-cohorts',
    measure_type: 'level',
    geography_level: 'county_context',
  },
};

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
}

function confidenceFromMultiplier(multiplier) {
  if (typeof multiplier !== 'number') return 'medium';
  if (multiplier >= 0.97) return 'high';
  if (multiplier >= 0.90) return 'medium';
  return 'low';
}

function valueConfidence(value, fallback = 'medium') {
  if (value === null || value === undefined || Number.isNaN(value)) return 'missing';
  return fallback;
}

function loadSummary(geoid) {
  const file = path.join(SUMMARY_DIR, `${geoid}.json`);
  if (!fs.existsSync(file)) return null;
  return readJson(file);
}

function loadOptionalJson(file) {
  if (!fs.existsSync(file)) return null;
  return readJson(file);
}

function loadOwnershipEngine() {
  // The kernel reads OwnershipFinance.MORTGAGE_RATE as the browser pages do.
  const sandbox = { window: { OwnershipFinance } };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(OWNERSHIP_JS, 'utf8'), sandbox, { filename: OWNERSHIP_JS });
  return sandbox.window.HNAOwnershipNeed;
}

function countyFipsForEntry(entry) {
  if (entry.type === 'county') return entry.geoid;
  return entry.containingCounty || null;
}

function denominators(summary) {
  const acs = summary?.acsProfile || {};
  const housingUnits = numberOrNull(acs.DP04_0001E);
  const occupied = numberOrNull(acs.DP04_0002E);
  const renter = numberOrNull(acs.DP04_0047E);
  const owner = numberOrNull(acs.DP04_0046E);
  return {
    housing_units: housingUnits,
    occupied_households: occupied,
    renter_households: renter,
    owner_households: owner,
  };
}

function numberOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function roundPct(value) {
  return Number.isFinite(value) ? Math.round(value * 10) / 10 : null;
}

function localLevel(entry) {
  if (entry.type === 'county') return 'county';
  return 'place';
}

function contextLevel(entry, source) {
  if (entry.type === 'county') return 'county';
  if (source === 'county' || source === 'county_direct' || source === 'county_proportional' || source === 'county_context') {
    return 'county_context';
  }
  return 'place';
}

function sourceForMetric(metric, entry, summary) {
  const m = entry.metrics || {};
  if (metric.startsWith('ami_gap_') || metric === 'housing_gap_units' || metric === 'low_income_households_lte30' || metric === 'housing_gap_rate_lte30') {
    const src = m._ami_gap_source || 'none';
    return {
      source_id: amiGapSourceId(entry, src),
      geography_level: contextLevel(entry, src.startsWith('county') ? 'county_context' : 'place'),
      as_of: amiGapAsOf(src, entry),
    };
  }
  // pct_cost_burdened is NOT CHAS, despite sitting in the family below. The
  // builder chooses GRAPI deliberately -- build_ranking_index.py says so at
  // the assignment: CHAS aggregation filters to <=100% AMI renters, which is
  // a materially different number from "all renters" and is not what the UI
  // label claims. The digest never got the memo and tagged it
  // hud-chas-place-apportioned with an ACS as_of, so the label, the vintage
  // and the value named three different things.
  if (metric === 'pct_cost_burdened') {
    return {
      source_id: 'acs-profile-dp04-grapi',
      geography_level: localLevel(entry),
      as_of: acsAsOf(summary),
    };
  }
  // The pressure score is a blend, so neither single label is true: 40% the
  // GRAPI figure above, 30% CHAS severe, 30% CHAS deep-tier.
  if (metric === 'cost_burden_pressure_score') {
    const src = m._chas_source || 'county';
    return {
      source_id: 'acs-grapi-and-hud-chas-blend',
      geography_level: contextLevel(entry, src),
      as_of: acsAsOf(summary) + ' GRAPI with ' + chasAsOf(src),
    };
  }
  if (metric.includes('burdened')) {
    const src = m._chas_source || 'county';
    return {
      source_id: src === 'place' ? placeChasSourceId(entry) : 'hud-chas-county',
      geography_level: contextLevel(entry, src),
      as_of: chasAsOf(src),
    };
  }
  if (metric === 'in_commuters' || metric === 'commute_ratio' || metric === 'commuter_pressure_score') {
    const src = m._lehd_source || 'county';
    return {
      source_id: src === 'place' ? 'lehd-lodes-place-apportioned' : 'lehd-lodes-county',
      geography_level: contextLevel(entry, src),
      as_of: 'LEHD LODES latest committed vintage',
    };
  }
  if (metric === 'median_home_value' || metric === 'home_value_to_income') {
    const home = summary?.acsProfile?.median_home_value;
    const src = home?.source || 'acs_raw';
    return {
      source_id: src === 'zhvi' ? 'zillow-zhvi-city-index' : src === 'county_zhvi_adjusted' ? 'zillow-zhvi-county-adjusted' : 'acs-profile-dp04',
      geography_level: src === 'county_zhvi_adjusted' ? 'county_context' : localLevel(entry),
      as_of: home?.as_of || acsAsOf(summary),
      confidence: home?.confidence || m.home_value_confidence || 'medium',
      // "Unconfirmed, small town" (owner's rule, 28 Nov 2026) travels with the figure.
      ...(home?.review_flag?.note ? { note: String(home.review_flag.note) } : {}),
    };
  }
  // Today's in-commuters who would move closer: LODES in-commuters by pay
  // tier through the ACS PUMS households-per-job crosswalk
  // (data/hna/workforce-need.json). incommuter_households_lte60 is every
  // in-commuter household at or below 60% AMI, from the same file.
  if (metric === 'incommuter_need_units' || metric === 'incommuter_need_units_high'
      || metric === 'incommuter_households_lte60') {
    return {
      source_id: 'lodes-incommuters-acs-pums',
      geography_level: localLevel(entry),
      as_of: VINTAGES.workforceNeed,
    };
  }
  // The 20-year figure adds that in-commuter part to resident growth, so it
  // names both sources rather than DOLA's alone.
  if (metric === 'future_units_needed_20yr' && m.future_units_reading === 'resident_growth_plus_incommuters') {
    return {
      source_id: 'dola-projections-plus-lodes-incommuters',
      geography_level: contextLevel(entry, entry.type === 'county' ? 'county' : 'county_context'),
      as_of: 'DOLA projection cache; ' + VINTAGES.workforceNeed,
    };
  }
  // future_units_growth_20yr is the resident-growth part of
  // future_units_needed_20yr -- DOLA's incremental units (or the place ledger
  // built on it), not an ACS figure. It fell through to the acs-profile default.
  if (metric === 'population_projection_20yr' || metric === 'future_units_needed_20yr' || metric === 'future_units_growth_20yr' || metric === 'future_pressure_score' || metric === 'senior_share_growth_pp') {
    return { source_id: 'dola-demographic-projections', geography_level: contextLevel(entry, entry.type === 'county' ? 'county' : 'county_context'), as_of: 'DOLA projection cache' };
  }
  if (metric.includes('opportunity') || metric === 'walkability_score' || metric === 'amenity_access_score' || metric === 'qct_dda_score' || metric === 'qct_share_pct' || metric === 'dda_share_pct') {
    return {
      source_id: metric.includes('qct') || metric.includes('dda') ? 'hud-qct-dda' : 'opportunity-amenity-context',
      geography_level: contextLevel(entry, m.opportunity_geography_level || 'place'),
      as_of: 'latest committed opportunity context',
    };
  }
  // LIHTC counts and recency come from the CHFA tax-credit feed (via
  // augment_ranking_index_recency / augment_lihtc_by_geometry), not the ACS
  // profile the default below would claim. The fields that fold in the 2026
  // R1 and R2 bridge awards say so, because neither round is in the CHFA feed yet.
  if (metric === 'r1_2026_count') {
    return { source_id: 'chfa-2026-r1-awards', geography_level: localLevel(entry), as_of: 'CHFA 2026 Round One award announcement' };
  }
  if (metric === 'r2_2026_count') {
    return { source_id: 'chfa-2026-r2-awards', geography_level: localLevel(entry), as_of: 'CHFA 2026 Round Two award announcement' };
  }
  if (!metric.includes('score') && (metric.includes('lihtc') || LIHTC_RECENCY_METRICS.has(metric))) {
    const withR1 = R1_FOLDED_METRICS.has(metric);
    return {
      source_id: withR1 ? 'chfa-lihtc-and-2026-r1-awards' : 'chfa-lihtc-properties',
      geography_level: localLevel(entry),
      as_of: withR1 ? 'CHFA LIHTC feed, latest committed, plus 2026 Round One and Round Two awards' : 'CHFA LIHTC feed, latest committed',
    };
  }
  // Which reading produced future_units_needed_20yr, and the apportionment
  // basis: labels the ranking index assigns, not ACS measurements.
  if (metric === 'future_units_reading' || metric === 'future_units_basis') {
    return { source_id: 'hna-ranking-index-derived', geography_level: localLevel(entry), as_of: readJson(RANKING_PATH).metadata.generatedAt };
  }
  if (metric.includes('score')) {
    return { source_id: 'hna-ranking-index-derived', geography_level: localLevel(entry), as_of: readJson(RANKING_PATH).metadata.generatedAt };
  }
  // Workforce gap. Without this branch these fall through to the
  // 'acs-profile' default below and get published as ACS 5-year figures,
  // which they are not: the demand side is LODES workplace data. A metric
  // built to stop a number meaning the wrong thing must not ship under the
  // wrong source label.
  if (metric === 'local_low_wage_jobs') {
    const place = (m.workforce_gap_basis || '').startsWith('place');
    return {
      source_id: place ? 'lehd-lodes-wac-place' : 'lehd-lodes-wac-county',
      geography_level: contextLevel(entry, place ? 'place' : 'county_context'),
      as_of: 'LEHD LODES WAC latest committed vintage',
    };
  }
  if (metric === 'affordable_units_lte60' || metric === 'renter_households_lte60') {
    // Supply side: the same AMI gap file the resident gap uses (HUD CHAS
    // where the record is on CHAS, else ACS).
    const place = (m.workforce_gap_basis || '').startsWith('place');
    return {
      source_id: amiGapSourceId(entry, place ? 'place' : 'county'),
      geography_level: contextLevel(entry, place ? 'place' : 'county_context'),
      as_of: amiGapAsOf(place ? 'place' : 'county', entry),
    };
  }
  if (metric === 'workforce_gap_units' || metric === 'workforce_gap_pct' || metric === 'workforce_gap_basis'
      || metric === 'workforce_households_lte60') {
    const place = (m.workforce_gap_basis || '').startsWith('place');
    return {
      source_id: 'workforce-gap-renters-incommuters-vs-ami-gap',
      geography_level: contextLevel(entry, place ? 'place' : 'county_context'),
      as_of: amiGapAsOf(place ? 'place' : 'county', entry) + ' and ' + VINTAGES.workforceNeed,
    };
  }
  if (metric === 'overcrowding_rate_pct') {
    return { source_id: 'acs-profile', geography_level: localLevel(entry), as_of: acs5AsOf(summary, '_acs5BackfillYear') };
  }
  // Below 500 renter units the ranking index substitutes the county's
  // active-market vacancy (vacancy_adjustment_method says so). Labelling that
  // 'place' let the town-vs-county table show Rio Blanco County's 1.9% as
  // Rangely's own, against Rangely's 5.5%.
  if (metric === 'vacancy_rate_pct' && m.vacancy_adjustment_method === 'county_active_market_small_renter_base') {
    return { source_id: 'acs-profile', geography_level: contextLevel(entry, 'county_context'), as_of: acsAsOf(summary) };
  }
  return { source_id: 'acs-profile', geography_level: localLevel(entry), as_of: acsAsOf(summary) };
}

function measureType(metric) {
  if (metric === 'population_projection_20yr' || metric === 'future_units_needed_20yr' || metric === 'future_units_growth_20yr') return 'projection';
  if (metric.includes('score') || metric === 'rank') return 'derived';
  return 'level';
}

function pctFromCounts(numerator, denominator) {
  const num = numberOrNull(numerator);
  const den = numberOrNull(denominator);
  if (num == null || den == null || den <= 0) return null;
  return roundPct(num / den * 100);
}

function sumNumbers(values) {
  let total = 0;
  let seen = false;
  for (const value of values) {
    const n = numberOrNull(value);
    if (n == null) continue;
    total += n;
    seen = true;
  }
  return seen ? total : null;
}

// HUD's own place file (summary level 160) where HUD publishes the place; tract apportionment only where it
// does not (scripts/hna/build_place_chas.py, source "hud-place-file"; 1 Dec 2026 error-rate sample).
let PLACE_CHAS_SOURCES = null;
function placeChasSourceId(entry) {
  if (!PLACE_CHAS_SOURCES) {
    try { PLACE_CHAS_SOURCES = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/hna/place-chas.json'), 'utf8')).places || {}; }
    catch { PLACE_CHAS_SOURCES = {}; }
  }
  const rec = PLACE_CHAS_SOURCES[String(entry && entry.geoid)];
  return rec && rec.source === 'hud-place-file' ? 'hud-chas-place' : 'hud-chas-place-apportioned';
}

function chasForEntry(entry, chasSources) {
  if (entry.type === 'county') {
    return {
      entry: chasSources.countyChas[String(entry.geoid)] || null,
      source_id: 'hud-chas-county',
      geography_level: 'county',
      as_of: VINTAGES.chasCounty,
    };
  }
  return {
    entry: chasSources.placeChas[String(entry.geoid)] || null,
    source_id: placeChasSourceId(entry),
    geography_level: 'place',
    as_of: VINTAGES.chasPlace,
  };
}

function amiTierTotal(chas, tier) {
  return sumNumbers([
    chas?.owner_hh_by_ami?.[tier]?.total,
    chas?.renter_hh_by_ami?.[tier]?.total,
  ]);
}

function amiShareMetrics(entry, chasSources) {
  const chasInfo = chasForEntry(entry, chasSources);
  const chas = chasInfo.entry;
  const tierTotals = {
    lte30: amiTierTotal(chas, 'lte30'),
    '31to50': amiTierTotal(chas, '31to50'),
    '51to80': amiTierTotal(chas, '51to80'),
    '81to100': amiTierTotal(chas, '81to100'),
    '100plus': amiTierTotal(chas, '100plus'),
  };
  const total = sumNumbers(Object.values(tierTotals));
  const metric = (numerator) => ({
    value: pctFromCounts(numerator, total),
    geography_level: chasInfo.geography_level,
    confidence: total && total < MIN_RATE_DENOMINATOR ? 'low' : valueConfidence(pctFromCounts(numerator, total), 'medium'),
    source_id: chasInfo.source_id,
    as_of: chasInfo.as_of,
    measure_type: 'level',
    denominator_key: 'chas_households_with_ami',
    denominator: total,
    min_denominator: MIN_RATE_DENOMINATOR,
    denominator_floor_applied: Boolean(total) && total < MIN_RATE_DENOMINATOR, // 0 households: no share ("missing"), so no small-count floor either
  });
  return {
    pct_ami_lte30: metric(tierTotals.lte30),
    pct_ami_31to50: metric(tierTotals['31to50']),
    pct_ami_51to80: metric(tierTotals['51to80']),
    pct_ami_gt80: metric(sumNumbers([tierTotals['81to100'], tierTotals['100plus']])),
  };
}

function acsRegionalMetric(value, entry, sourceId, denominatorKey, denominator, asOf, confidence = 'high') {
  const denom = numberOrNull(denominator);
  // No share over 0 households (value null) is "missing", not a small-count "low". A value from another source keeps the floor.
  const noShare = denom === 0 && (value === null || value === undefined);
  const floorApplies = denom !== null && !noShare && denom < MIN_RATE_DENOMINATOR;
  return {
    value,
    geography_level: localLevel(entry),
    confidence: floorApplies ? 'low' : valueConfidence(value, confidence),
    source_id: sourceId,
    as_of: asOf,
    measure_type: 'level',
    denominator_key: denominatorKey,
    denominator: denom,
    min_denominator: MIN_RATE_DENOMINATOR,
    denominator_floor_applied: floorApplies,
  };
}

function housingBuiltPre1970Pct(acs) {
  const pe = sumNumbers(['DP04_0023PE', 'DP04_0024PE', 'DP04_0025PE', 'DP04_0026PE'].map((key) => acs[key]));
  if (pe != null) return roundPct(pe);
  return pctFromCounts(
    sumNumbers(['DP04_0023E', 'DP04_0024E', 'DP04_0025E', 'DP04_0026E'].map((key) => acs[key])),
    acs.DP04_0001E,
  );
}

export function bipocPopulationPct(acs) {
  const total = numberOrNull(acs?.DP05_0033E);
  const notHispanicWhite = numberOrNull(acs?.DP05_0096E);
  if (total == null || notHispanicWhite == null) return null;
  return pctFromCounts(total - notHispanicWhite, total);
}

export function bipocHouseholdsPct(acs) {
  const total = numberOrNull(acs?.B25003_001E);
  const notHispanicWhite = numberOrNull(acs?.B25003H_001E);
  if (total == null || notHispanicWhite == null) return null;
  return pctFromCounts(total - notHispanicWhite, total);
}

function monthlyMortgageFactor(annualRate, termYears) {
  const r = annualRate / 12;
  const n = termYears * 12;
  if (!r) return 1 / n;
  return r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1);
}

export function maxAffordableOwnershipPrice(ami4Person, amiPct, assumptions = OWNERSHIP_AFFORDABILITY_ASSUMPTIONS) {
  const ami = numberOrNull(ami4Person);
  if (ami == null || ami <= 0) return null;
  const income = ami * amiPct;
  const monthlyBudget = income * assumptions.paymentToIncome / 12;
  const loanShare = 1 - assumptions.downPaymentPct;
  const monthlyCostPerDollar = (loanShare * monthlyMortgageFactor(assumptions.rateAnnual, assumptions.termYears))
    + ((assumptions.propertyTaxPctAnnual + assumptions.insurancePctAnnual) / 12)
    + (loanShare * assumptions.pmiPctAnnual / 12);
  if (!Number.isFinite(monthlyCostPerDollar) || monthlyCostPerDollar <= 0) return null;
  return Math.round(monthlyBudget / monthlyCostPerDollar);
}

export function ownershipStockAffordablePct(acs, maxPrice) {
  const denominator = numberOrNull(acs?.B25075_001E);
  const threshold = numberOrNull(maxPrice);
  if (denominator == null || denominator <= 0 || threshold == null || threshold < 0) return null;
  let affordable = 0;
  for (const [key, lower, upper] of B25075_BINS) {
    const count = numberOrNull(acs?.[key]);
    if (count == null) return null;
    if (threshold < lower) continue;
    if (upper == null || threshold >= upper) {
      affordable += count;
    } else {
      affordable += count * ((threshold - lower + 1) / (upper - lower + 1));
    }
  }
  return pctFromCounts(affordable, denominator);
}

function amiGapForEntry(entry, amiGapSources) {
  if (entry.type === 'county') {
    return countyAmiGap(amiGapSources.county, entry.geoid);
  }
  return amiGapSources.place[String(entry.geoid)] || null;
}

function ownerCostAssumptions(entry) {
  const fips = entry.type === 'county' ? entry.geoid : countyFipsForEntry(entry);
  const c = fips ? OwnershipFinance.ownerCostsFor(fips) : null;
  return c ? { ...OWNERSHIP_AFFORDABILITY_ASSUMPTIONS, propertyTaxPctAnnual: c.propertyTaxRate, insurancePctAnnual: c.insuranceRate }
    : OWNERSHIP_AFFORDABILITY_ASSUMPTIONS;
}

function ownershipStockAffordabilityMetrics(entry, acs, amiGap) {
  const ami4Person = numberOrNull(amiGap?.ami_4person);
  const denominator = numberOrNull(acs?.B25075_001E);
  const metric = (amiPct) => acsRegionalMetric(
    ownershipStockAffordablePct(acs, maxAffordableOwnershipPrice(ami4Person, amiPct, ownerCostAssumptions(entry))),
    entry,
    'acs-b25075',
    'owner_occupied_housing_units',
    denominator,
    acs5AsOf({ acsProfile: acs }),
  );
  return {
    pct_owner_stock_affordable_80ami: metric(0.80),
    pct_owner_stock_affordable_100ami: metric(1.00),
    pct_owner_stock_affordable_120ami: metric(1.20),
  };
}

function regionalComparisonMetrics(entry, summary, chasSources, amiGapSources) {
  const acs = summary?.acsProfile || {};
  const builtPre1970 = housingBuiltPre1970Pct(acs);
  const amiGap = amiGapForEntry(entry, amiGapSources);
  return {
    ...amiShareMetrics(entry, chasSources),
    ...ownershipStockAffordabilityMetrics(entry, acs, amiGap),
    pct_housing_built_pre1970: acsRegionalMetric(
      builtPre1970,
      entry,
      'acs-profile-dp04',
      'housing_units',
      acs.DP04_0001E,
      acsAsOf(summary),
    ),
    pct_no_hs_degree_25plus: acsRegionalMetric(
      pctFromCounts(sumNumbers([acs.DP02_0060E, acs.DP02_0061E]), acs.DP02_0059E),
      entry,
      'acs-profile-dp02',
      'population_25plus',
      acs.DP02_0059E,
      acsAsOf(summary),
    ),
    pct_single_parent_households: acsRegionalMetric(
      pctFromCounts(sumNumbers([acs.DP02_0007E, acs.DP02_0011E]), acs.DP02_0001E),
      entry,
      'acs-profile-dp02',
      'households',
      acs.DP02_0001E,
      acsAsOf(summary),
    ),
    pct_age_65_plus: acsRegionalMetric(
      pctFromCounts(acs.DP05_0024E, acs.DP05_0033E),
      entry,
      'acs-profile-dp05',
      'total_population',
      acs.DP05_0033E,
      acsAsOf(summary),
    ),
    pct_bipoc_population: acsRegionalMetric(
      bipocPopulationPct(acs),
      entry,
      'acs-profile-dp05',
      'total_population',
      acs.DP05_0033E,
      acsAsOf(summary),
    ),
    pct_bipoc_households: acsRegionalMetric(
      bipocHouseholdsPct(acs),
      entry,
      'acs-b25003',
      'occupied_housing_units',
      acs.B25003_001E,
      acs5AsOf(summary),
    ),
  };
}

function economicGeographyLevel(entry, config) {
  if (entry.type === 'county' && config.geography_level === 'county_context') return 'county';
  return config.geography_level;
}

function economicDigestMetric(metric, value, entry, rankingMeta) {
  const config = ECONOMIC_METRICS[metric];
  return {
    value: value === undefined ? null : value,
    geography_level: economicGeographyLevel(entry, config),
    confidence: valueConfidence(value, metric.includes('estimate') ? 'medium' : 'high'),
    source_id: config.source_id,
    as_of: metric.startsWith('county_trend_')
      ? 'County housing-cost ACS cohorts 2009/2014/2024'
      : metric.startsWith('county_') || metric.includes('service_sector') || metric.includes('wage_gap')
        ? 'LEHD LODES latest committed vintage'
        : rankingMeta.generatedAt,
    measure_type: config.measure_type,
    ...(metric === 'workforce_housing_pressure_score' ? {
      formula_note: 'Bounded 0-100 descriptive blend: place home-value pressure (30%), county service-sector share pressure (25%), place commute-ratio pressure (25%), county wage-gap pressure (20%). Not used for ranking.',
    } : {}),
  };
}

function homeValueFromSummary(summary) {
  const home = summary?.acsProfile?.median_home_value;
  if (home && typeof home === 'object') return numberOrNull(home.value);
  return numberOrNull(home);
}

function reviewFlagSet(reviewFlags) {
  const flagged = new Set();
  for (const arr of Object.values(reviewFlags || {})) {
    if (!Array.isArray(arr)) continue;
    for (const row of arr) {
      if (row?.geoid) flagged.add(String(row.geoid));
    }
  }
  return flagged;
}

function homeValueEntry(entry, summary, homeValueCascade, flaggedHomeValues) {
  if (entry.type === 'county' && homeValueCascade?.counties) {
    const rec = homeValueCascade.counties[String(entry.geoid)];
    if (rec) return { geography_level: 'county', ...rec };
  }
  if (entry.type !== 'county' && homeValueCascade?.places) {
    if (flaggedHomeValues.has(String(entry.geoid))) return null;
    const rec = homeValueCascade.places[String(entry.geoid)];
    if (rec) return { geography_level: 'place', ...rec };
  }
  const home = summary?.acsProfile?.median_home_value;
  if (home && typeof home === 'object') return home;
  const value = numberOrNull(home) ?? numberOrNull(entry.metrics?.median_home_value);
  return value == null ? null : { value, source: 'summary-or-ranking-index' };
}

function countyAmiGap(amiGapCounty, fips) {
  const counties = amiGapCounty?.counties || [];
  if (Array.isArray(counties)) return counties.find((row) => String(row.fips) === String(fips)) || null;
  return counties[String(fips)] || null;
}

function buildOwnershipRecords(ranking) {
  const Ownership = loadOwnershipEngine();
  const placeChas = loadOptionalJson(PLACE_CHAS_PATH)?.places || {};
  const countyChas = loadOptionalJson(COUNTY_CHAS_PATH)?.counties || {};
  const amiGapPlace = loadOptionalJson(AMI_GAP_PLACE_PATH)?.places || {};
  const amiGapCounty = loadOptionalJson(AMI_GAP_COUNTY_PATH) || {};
  const homeValueCascade = loadOptionalJson(HOME_VALUE_CASCADE_PATH) || {};
  const flaggedHomeValues = reviewFlagSet(homeValueCascade.review_flags);
  const records = {};
  for (const entry of ranking.rankings || []) {
    const summary = loadSummary(entry.geoid);
    const isCounty = entry.type === 'county';
    const chasEntry = isCounty ? countyChas[entry.geoid] : placeChas[entry.geoid];
    const amiGapEntry = isCounty
      ? Object.assign({ gapSource: 'county' }, countyAmiGap(amiGapCounty, entry.geoid) || {})
      : Object.assign({ gapSource: 'place' }, amiGapPlace[entry.geoid] || {});
    const result = Ownership.computeOwnershipNeed({
      placeChasEntry: isCounty ? null : chasEntry,
      countyChasEntry: isCounty ? chasEntry : null,
      geographyId: entry.geoid,
      geographyName: entry.name,
      geoLevel: isCounty ? 'county' : 'place',
      amiGapEntry,
      homeValueEntry: homeValueEntry(entry, summary, homeValueCascade, flaggedHomeValues),
      // The rental pressure tier reads overcrowding from the ACS profile (3 Dec 2026).
      overcrowdingProfile: summary?.acsProfile || null,
    });
    records[entry.geoid] = {
      geoid: entry.geoid,
      name: entry.name,
      type: entry.type,
      recommendation: result.tenureMixRecommendation,
      recommendation_detail: result.recommendationDetail,
      data_quality: result.dataQuality,
      renter_cost_burdened: result.renterCostBurdened,
      owner_cost_burdened: result.ownerCostBurdened,
      severe_renter_cost_burdened: result.severeRenterCostBurdened,
      moderate_income_renter_households: result.moderateIncomeRenterHouseholds,
      moderate_income_owner_cost_burdened: result.moderateIncomeOwnerCostBurdened,
      existing_rental_gap_lte80: result.existingRentalGap,
      rental_pressure_tier: result.rentalPressure?.tier || null,
      // True where overcrowding lifted the tier above its renter-share reading (3 Dec 2026, "crowding only raises").
      rental_pressure_raised_by_crowding: !!result.rentalPressure?.inputs?.raisedByCrowding,
      overcrowding_rate: result.rentalPressure?.inputs?.overcrowdingRate ?? null,
      ownership_pressure_tier: result.ownershipPressure?.tier || null,
      ownership_fit_tier: result.ownershipFit?.tier || null,
      affordability_classification: result.affordabilityTest?.classification || null,
      affordability_near_line: result.affordabilityTest?.nearLine || null,
      caveats: result.caveats || [],
    };
  }
  return records;
}

function buildEconomicRecords(ranking) {
  const countyTrends = loadOptionalJson(COUNTY_TRENDS_PATH)?.counties || {};
  return ranking.rankings.map((entry) => {
    const summary = loadSummary(entry.geoid);
    const countyFips = countyFipsForEntry(entry);
    const lehd = countyFips ? loadOptionalJson(path.join(LEHD_DIR, `${countyFips}.json`)) : null;
    return {
      geoid: entry.geoid,
      type: entry.type,
      county_fips: countyFips,
      median_home_value: homeValueFromSummary(summary) ?? numberOrNull(entry.metrics?.median_home_value),
      gross_rent_median: numberOrNull(entry.metrics?.gross_rent_median ?? summary?.acsProfile?.DP04_0134E),
      in_commuters: numberOrNull(entry.metrics?.in_commuters),
      commute_ratio: numberOrNull(entry.metrics?.commute_ratio),
      population: numberOrNull(entry.metrics?.population ?? summary?.acsProfile?.DP05_0001E),
      county_lehd: lehd || {},
      county_trends: countyFips ? (countyTrends[countyFips] || {}) : {},
    };
  });
}

// Long enough that a slow machine finishes, short enough that a wedged pipe is
// a failure someone reads rather than a run that never ends. Observed on
// 2026-09-16: this call deadlocked with both processes idle at 0% CPU, and it
// sat there for 38 minutes until it was killed by hand (#1717).
const ECONOMIC_BRIDGE_TIMEOUT_MS = 5 * 60 * 1000;

function buildEconomicLayer(ranking) {
  // Hand the payload across as files, not through pipes.
  //
  // This call used to write 1.8 MB to the child's stdin and read 420 KB back
  // from its stdout, through buffers that are 8 KB each on macOS. On
  // 2026-09-16 it deadlocked: parent and child both alive, both at 0% CPU,
  // both waiting for the other to drain, for 38 minutes (#1717). Files remove
  // the condition rather than surviving it — neither process ever blocks on
  // the other's buffer.
  //
  // The timeout stays as a backstop. It is no longer the mechanism that ends
  // a hang; it is what turns any FUTURE hang into a named failure instead of
  // an indefinite wait.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coho-econ-'));
  const inPath = path.join(dir, 'records.json');
  const outPath = path.join(dir, 'layer.json');
  try {
    fs.writeFileSync(inPath, JSON.stringify(buildEconomicRecords(ranking)));
    const result = spawnSync('python3', [
      ECONOMIC_BRIDGE, '--compute-workforce-layer', '--records', inPath, '--out', outPath,
    ], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: ECONOMIC_BRIDGE_TIMEOUT_MS,
      killSignal: 'SIGKILL',
    });
    if (result.error && result.error.code === 'ETIMEDOUT') {
      throw new Error(
        `economic_housing_bridge.py did not finish within ${ECONOMIC_BRIDGE_TIMEOUT_MS / 1000}s `
        + 'and was killed. The pipe deadlock it used to hit is gone (#1717), so this is '
        + 'something new — check the process tree before assuming it is the old fault.',
      );
    }
    if (result.error) throw result.error;
    if (result.status !== 0) {
      throw new Error(result.stderr || result.stdout || 'economic_housing_bridge.py failed');
    }
    if (!fs.existsSync(outPath)) {
      throw new Error('economic_housing_bridge.py exited 0 but wrote no output file');
    }
    return JSON.parse(fs.readFileSync(outPath, 'utf8') || '{}');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function digestMetric(metric, value, entry, summary, denom) {
  const source = sourceForMetric(metric, entry, summary);
  const denominatorKey = RATE_DENOMINATORS[metric] || null;
  const denominator = denominatorKey === 'low_income_households_lte30'
    ? numberOrNull(entry.metrics.low_income_households_lte30)
    : denominatorKey
      ? denom[denominatorKey]
      : null;
  const noShare = denominator === 0 && (value === null || value === undefined);
  const floorApplies = denominatorKey ? denominator !== null && !noShare && denominator < MIN_RATE_DENOMINATOR : false;
  const sourceConfidence = source.confidence || confidenceFromMultiplier(entry.metrics.score_confidence_multiplier);
  return {
    value: value === undefined ? null : value,
    geography_level: source.geography_level,
    confidence: floorApplies ? 'low' : valueConfidence(value, sourceConfidence),
    source_id: source.source_id,
    as_of: source.as_of,
    measure_type: measureType(metric),
    ...(source.note ? { note: source.note } : {}),
    ...(denominatorKey ? {
      denominator_key: denominatorKey,
      denominator,
      min_denominator: MIN_RATE_DENOMINATOR,
      denominator_floor_applied: floorApplies,
    } : {}),
  };
}

function ownershipDigestMetric(metric, value, entry, rankingMeta) {
  return {
    value: value === undefined ? null : value,
    geography_level: entry.type === 'county' ? 'county' : 'place',
    confidence: valueConfidence(value, 'medium'),
    source_id: 'hna-affordable-ownership-need',
    as_of: rankingMeta.generatedAt,
    measure_type: metric.includes('recommendation') || metric.includes('tier') ? 'derived' : 'level',
  };
}

// The "2026 estimate" layer (data/hna/estimate-2026.json, built by
// scripts/hna/build_estimate_2026.py): renter households and renters paying
// over 30% of income, carried forward to 2026 from SDO households and HUD
// CHAS 2019-2023 rates. Its own fields, beside and never instead of the HUD
// CHAS and ACS metrics. Values of 100 or more are rounded to the nearest 10 so a small
// rebuild does not move a figure a brief quotes. Feeds no model here.
let ESTIMATE_2026 = null;
const ESTIMATE_2026_AS_OF = '2026 estimate: SDO Vintage 2025 households, HUD CHAS 2019-2023 rates';
function estimate2026Record(entry) {
  if (!ESTIMATE_2026) {
    try {
      const doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/hna/estimate-2026.json'), 'utf8'));
      ESTIMATE_2026 = { places: doc.places || {}, counties: doc.counties || {} };
    } catch { ESTIMATE_2026 = { places: {}, counties: {} }; }
  }
  const geoid = String(entry && entry.geoid);
  return entry.type === 'county' ? ESTIMATE_2026.counties[geoid] : ESTIMATE_2026.places[geoid];
}
function round10(v) {
  const n = numberOrNull(v);
  if (n == null) return null;
  // Under 100, rounding to 10 would turn 4 renter households into 0.
  return Math.abs(n) < 100 ? Math.round(n) : Math.round(n / 10) * 10;
}
function estimate2026Metrics(entry) {
  const rec = estimate2026Record(entry);
  const out = {};
  const renter = rec && rec.renter;
  const flags = (rec && rec.flags) || [];
  const wide = Array.isArray(flags) && (flags.includes('renter_wide_range') || flags.includes('surveys_disagree_on_tenure'));
  const series = {
    estimate_2026_renter_households: renter && renter.households,
    estimate_2026_renter_cost_burdened: renter && renter.cost_burdened_30pct,
  };
  for (const [base, triple] of Object.entries(series)) {
    for (const [suffix, key] of [['', 'est'], ['_low', 'low'], ['_high', 'high']]) {
      const value = triple ? round10(triple[key]) : null;
      out[base + suffix] = {
        value,
        geography_level: entry.type === 'county' ? 'county' : 'place',
        confidence: value == null ? 'missing' : (wide ? 'low' : 'medium'),
        source_id: 'coho-estimate-2026',
        as_of: ESTIMATE_2026_AS_OF,
        measure_type: 'estimate',
        label: '2026 estimate',
        range: suffix ? '90% range' : null,
        rounding: 'nearest 10 (whole number under 100)',
        households_basis: rec ? rec.households_source || null : null,
      };
    }
  }
  return out;
}

// HUD's own shortfall at or below 30% AMI (CHAS 2019-2023 affordable and available: renter households in the band
// minus homes priced for them that are vacant or rented by them), with the likely range COHO works out from HUD's
// margins. The member briefs quote it in place of the price-only gap (paul, 30 Dec 2026, "fix the brief gaps"): on
// price alone Buena Vista and Carbondale read 0 short, while HUD counts 40 (±69) and 10 (±40), because higher earners
// rent many of the cheap homes. The range is rounded to 10, as on the public place pages (lab site/places.js).
// Beside the gap fields, never instead of them: the need score and rank still read housing_gap_units.
let HUD_SHORT = null;
const HUD_SHORT_PATH = path.join(ROOT, 'data', 'hna', 'chas_affordable_available.json');
export const HUD_SHORT_MIN_RENTERS = 50;
export function hudShortRecord(entry, doc) {
  if (!doc) {
    if (!HUD_SHORT) HUD_SHORT = fs.existsSync(HUD_SHORT_PATH) ? readJson(HUD_SHORT_PATH) : {};
    doc = HUD_SHORT;
  }
  const set = entry.type === 'county' ? doc.counties : doc.places;
  const rec = set && set[String(entry.geoid)];
  return { tier: rec && rec.tiers && rec.tiers['30'], vintage: (doc.meta && doc.meta.vintage) || null };
}
export function hudShortMetrics(entry, doc) {
  const { tier, vintage } = hudShortRecord(entry, doc);
  const short = numberOrNull(tier && tier.homes_short);
  const moe = numberOrNull(tier && tier.homes_short_moe_90);
  const renters = numberOrNull(tier && tier.renter_households);
  const r10 = (v) => Math.round(v / 10) * 10;
  const values = {
    hud_homes_short_lte30: short,
    hud_homes_short_lte30_low: short != null && moe != null ? Math.max(0, r10(short - moe)) : null,
    hud_homes_short_lte30_high: short != null && moe != null ? r10(short + moe) : null,
    hud_renter_households_lte30: renters,
  };
  const thin = renters != null && renters < HUD_SHORT_MIN_RENTERS;
  const out = {};
  for (const [metric, value] of Object.entries(values)) {
    out[metric] = {
      value,
      geography_level: entry.type === 'county' ? 'county' : 'place',
      confidence: value == null ? 'missing' : (thin ? 'low' : 'medium'),
      source_id: 'hud-chas-affordable-available',
      as_of: vintage ? `HUD CHAS ${vintage}` : 'HUD CHAS',
      measure_type: metric === 'hud_renter_households_lte30' || metric === 'hud_homes_short_lte30' ? 'level' : 'estimate',
      range: /_(low|high)$/.test(metric) ? 'approximate 90% range (COHO, from HUD margins; rounded to 10)' : null,
      min_renters: HUD_SHORT_MIN_RENTERS,
    };
  }
  return out;
}

// Homes vacant and for rent or sale (ACS B25004 for rent + for sale only) are small counts with wide margins in a
// town: 238 of 546 places publish 0, which ACS gives as "0 ± 19" (Salida), so a 0% here means the survey counted
// none, not that there are none (QA, paul's "send all fixes", 3 Dec 2026). Where the margin is as wide as the count,
// the figure is low confidence, and the note says what was counted and gives the county's rate beside it. The rate
// itself and the need scores are unchanged. The two counts' margins are combined the Census way (root of the sum of
// squares, ACS Accuracy of the Data).
const VACANCY_STATUS_PATH = path.join(ROOT, 'data', 'hna', 'vacancy-status.json');
let vacancyStatusCache = null;
function vacancyStatus() {
  if (!vacancyStatusCache) vacancyStatusCache = fs.existsSync(VACANCY_STATUS_PATH) ? (readJson(VACANCY_STATUS_PATH).geographies || {}) : {};
  return vacancyStatusCache;
}
let countyVacancyCache = null;
function countyVacancy(geoid) {
  if (!countyVacancyCache) {
    countyVacancyCache = {};
    for (const e of readJson(RANKING_PATH).rankings || []) {
      if (e.type === 'county') countyVacancyCache[e.geoid] = { name: e.name, rate: numberOrNull(e.metrics?.active_market_vacancy_rate_pct) };
    }
  }
  return countyVacancyCache[geoid] || null;
}
export function activeVacancyEvidence(entry, status = vacancyStatus(), county = countyVacancy) {
  const rec = status[entry.geoid];
  const rate = numberOrNull(entry.metrics?.active_market_vacancy_rate_pct);
  if (!rec || rate === null) return null;
  const est = numberOrNull(rec.active_market_vacant);
  const moeRent = numberOrNull(rec.moe?.for_rent), moeSale = numberOrNull(rec.moe?.for_sale_only);
  if (est === null || moeRent === null || moeSale === null) return null;
  const moe = Math.round(Math.sqrt(moeRent * moeRent + moeSale * moeSale));
  const out = { count: est, count_moe: moe };
  if (moe < est || moe === 0) return out;
  const c = entry.type !== 'county' && entry.containingCounty ? county(entry.containingCounty) : null;
  const countyLine = c && c.rate !== null ? ` ${String(c.name || 'County').replace(/, CO$/, '')}: ${c.rate.toFixed(1)}%.` : '';
  const counted = est === 0
    ? `Census counted none (±${moe.toLocaleString('en-US')} homes).`
    : `Census counted about ${est.toLocaleString('en-US')} (±${moe.toLocaleString('en-US')} homes).`;
  return { ...out, confidence: 'low', note: counted + countyLine };
}

function buildDigest(entry, rankingMeta, economicLayer, ownershipRecords, chasSources, amiGapSources) {
  const summary = loadSummary(entry.geoid);
  const denom = denominators(summary);
  const metrics = {};
  for (const [metric, value] of Object.entries(entry.metrics || {})) {
    if (INTERNAL_METRICS.has(metric)) continue;
    metrics[metric] = digestMetric(metric, value, entry, summary, denom);
  }
  // A substituted county vacancy carries the county's housing units as its
  // denominator, not the town's: the rate was computed over the county.
  if (entry.type !== 'county' && entry.containingCounty
      && entry.metrics?.vacancy_adjustment_method === 'county_active_market_small_renter_base'
      && metrics.vacancy_rate_pct) {
    const countyDenom = denominators(loadSummary(entry.containingCounty));
    metrics.vacancy_rate_pct = digestMetric('vacancy_rate_pct', entry.metrics.vacancy_rate_pct, entry, summary, countyDenom);
  }
  if (metrics.active_market_vacancy_rate_pct) {
    const ev = activeVacancyEvidence(entry);
    if (ev) Object.assign(metrics.active_market_vacancy_rate_pct, ev);
  }
  Object.assign(metrics, regionalComparisonMetrics(entry, summary, chasSources, amiGapSources));
  const economic = economicLayer[entry.geoid] || {};
  for (const [metric, config] of Object.entries(ECONOMIC_METRICS)) {
    const sourceField = metric === 'county_service_sector_share_pct' ? 'service_sector_share_pct' : metric;
    if (Object.prototype.hasOwnProperty.call(economic, sourceField)) {
      metrics[metric] = economicDigestMetric(metric, economic[sourceField], entry, rankingMeta);
    } else {
      metrics[metric] = economicDigestMetric(metric, null, entry, rankingMeta);
    }
    // A rent-dependent figure with no value says why. Without the reason a
    // missing rent reads as "no data" at best; before 2026-11-12 it read as a
    // $0 rent, which made 170 places look affordable to rent in.
    if (RENT_DEPENDENT_METRICS.has(metric) && metrics[metric].value === null
        && economic.wage_affordability_rent_unavailable_reason) {
      metrics[metric].unavailable_reason_code = economic.wage_affordability_rent_unavailable_reason;
      metrics[metric].unavailable_reason = economic.wage_affordability_rent_unavailable_reason_text;
    }
  }
  const own = ownershipRecords[entry.geoid] || {};
  for (const metric of [
    'recommendation',
    'data_quality',
    'renter_cost_burdened',
    'owner_cost_burdened',
    'severe_renter_cost_burdened',
    'moderate_income_renter_households',
    'moderate_income_owner_cost_burdened',
    'existing_rental_gap_lte80',
    'rental_pressure_tier',
    'ownership_pressure_tier',
    'ownership_fit_tier',
    'affordability_classification',
  ]) {
    metrics['ownership_need_' + metric] = ownershipDigestMetric(metric, own[metric], entry, rankingMeta);
  }
  metrics.rank = {
    value: entry.rank,
    geography_level: localLevel(entry),
    confidence: 'high',
    source_id: 'hna-ranking-index-derived',
    as_of: rankingMeta.generatedAt,
    measure_type: 'derived',
  };
  Object.assign(metrics, estimate2026Metrics(entry));
  Object.assign(metrics, hudShortMetrics(entry));
  return {
    schema: 'jurisdiction-metrics-digest/v1',
    generated_from: {
      ranking_index_generated_at: rankingMeta.generatedAt,
      ranking_index_version: rankingMeta.version || 'unknown',
      builder: 'scripts/hna/build_jurisdiction_metrics_digest.mjs',
      economic_bridge: 'scripts/hna/economic_housing_bridge.py',
    },
    geography: {
      geoid: entry.geoid,
      name: entry.name,
      type: entry.type,
      region: entry.region,
      containingCounty: entry.containingCounty || null,
    },
    metric_count: Object.keys(metrics).length,
    min_rate_denominator: MIN_RATE_DENOMINATOR,
    metrics,
  };
}

function fmtNum(value) {
  const n = numberOrNull(value);
  if (n == null) return '0';
  return Math.round(n).toLocaleString('en-US');
}

function ensureBriefSource(sources, geoid, id, label, field) {
  const existing = sources.find((source) => source.id === id);
  const source = {
    id,
    label,
    url: `data/hna/jurisdiction-metrics-digest/${geoid}.json`,
    kind: 'data',
    dataset: 'jurisdiction-metrics-digest',
    field,
    accessed: '2026-07-07',
  };
  if (existing) Object.assign(existing, source);
  else sources.push(source);
}

function refreshBriefTenureStrategy(ownershipRecords) {
  if (!fs.existsSync(BRIEFS_DIR)) return;
  for (const file of fs.readdirSync(BRIEFS_DIR).filter((name) => /^\d+\.json$/.test(name))) {
    const full = path.join(BRIEFS_DIR, file);
    const brief = readJson(full);
    const own = ownershipRecords[brief.geoid];
    if (!own) continue;
    const sources = Array.isArray(brief.sources) ? brief.sources : [];
    brief.sources = sources;
    ensureBriefSource(sources, brief.geoid, 'own1', 'Affordable Ownership Need recommendation', 'ownership_need_recommendation');
    ensureBriefSource(sources, brief.geoid, 'own2', 'Affordable Ownership Need rental pressure tier', 'ownership_need_rental_pressure_tier');
    ensureBriefSource(sources, brief.geoid, 'own3', 'Affordable Ownership Need ownership pressure tier', 'ownership_need_ownership_pressure_tier');
    ensureBriefSource(sources, brief.geoid, 'own4', 'Affordable Ownership Need moderate-income renter households', 'ownership_need_moderate_income_renter_households');
    ensureBriefSource(sources, brief.geoid, 'own5', 'Affordable Ownership Need renter cost burdened households', 'ownership_need_renter_cost_burdened');
    ensureBriefSource(sources, brief.geoid, 'own6', 'Affordable Ownership Need owner cost burdened households', 'ownership_need_owner_cost_burdened');
    const section = {
      id: 'tenure-strategy-screening',
      heading: 'Tenure strategy screening',
      paragraphs: [
        {
          text: `The Affordable Ownership Need screening module recommends ${own.recommendation} for ${brief.jurisdiction}. It classifies rental pressure as ${own.rental_pressure_tier}, ownership pressure as ${own.ownership_pressure_tier}, and counts ${fmtNum(own.moderate_income_renter_households)} renter households earning 51–100% of area median income: the income range ownership programs usually serve, not a count of ready buyers.`,
          cites: ['own1', 'own2', 'own3', 'own4'],
        },
        {
          text: `The same screening run counts ${fmtNum(own.renter_cost_burdened)} renter households and ${fmtNum(own.owner_cost_burdened)} owner households as cost-burdened. This is a screening estimate only; verify local prices, financing assumptions, assistance programs, household size, and local deed-restriction policy before using it for a project decision.`,
          cites: ['own5', 'own6'],
        },
      ],
    };
    const sections = Array.isArray(brief.sections) ? brief.sections : [];
    const idx = sections.findIndex((s) => s.id === section.id);
    if (idx >= 0) sections[idx] = section;
    else sections.push(section);
    brief.sections = sections;
    writeJson(full, brief);
  }
}

function buildCoverage(digests) {
  const byLevel = {};
  const bySource = {};
  let totalMetrics = 0;
  let countyContextMetrics = 0;
  let denominatorTagged = 0;
  for (const digest of digests) {
    for (const metric of Object.values(digest.metrics)) {
      totalMetrics += 1;
      byLevel[metric.geography_level] = (byLevel[metric.geography_level] || 0) + 1;
      bySource[metric.source_id] = (bySource[metric.source_id] || 0) + 1;
      if (metric.geography_level === 'county_context') countyContextMetrics += 1;
      if (metric.denominator_key) denominatorTagged += 1;
    }
  }
  return { byLevel, bySource, totalMetrics, countyContextMetrics, denominatorTagged };
}

function coverageMarkdown(digests, coverage) {
  const lines = [];
  lines.push('# Jurisdiction Metrics Digest Coverage');
  lines.push('');
  lines.push('Date: 2026-06-30');
  lines.push('');
  lines.push('B1 metric-digest data spine generated from the committed HNA ranking index and per-geography summaries. This is non-scoring and does not rewrite `data/hna/ranking-index.json`.');
  lines.push('');
  lines.push(`- Digest files: ${digests.length}`);
  lines.push(`- Total tagged metrics: ${coverage.totalMetrics}`);
  lines.push(`- County-context metric tags: ${coverage.countyContextMetrics}`);
  lines.push(`- Rate metrics with denominator metadata: ${coverage.denominatorTagged}`);
  lines.push(`- Min denominator floor: ${MIN_RATE_DENOMINATOR}`);
  lines.push('');
  lines.push('## Geography-Level Tags');
  lines.push('');
  lines.push('| geography_level | metric tags |');
  lines.push('|---|---:|');
  for (const [level, count] of Object.entries(coverage.byLevel).sort()) lines.push(`| ${level} | ${count} |`);
  lines.push('');
  lines.push('## Source Tags');
  lines.push('');
  lines.push('| source_id | metric tags |');
  lines.push('|---|---:|');
  for (const [source, count] of Object.entries(coverage.bySource).sort()) lines.push(`| ${source} | ${count} |`);
  lines.push('');
  lines.push('## Notes');
  lines.push('');
  lines.push('- `county_context` means the selected jurisdiction is a place/CDP but the metric is inherited from a county-level or county-apportioned source.');
  lines.push('- Single-vintage ACS and source-cache values are tagged as `measure_type: level`, not trend.');
  lines.push('- Future household/unit fields are tagged as `projection`; composite ranking fields are tagged as `derived`.');
  lines.push('- B3 workforce-housing metrics are descriptive context only and do not change `data/hna/ranking-index.json`.');
  return lines.join('\n') + '\n';
}

function main() {
  /* ── Compute. Nothing in this half touches the working tree. ──────────────
   *
   * The destructive rmSync used to sit at the TOP of this function, ten lines
   * above buildEconomicLayer(). So every one of the 546 tracked digests was
   * deleted before the step that can hang, and any failure in between — a
   * deadlock, a crash, an interrupt — left the repository with 546 files gone
   * and nothing rebuilt. That is not a hypothetical: on 2026-09-16 the spawn
   * deadlocked and the tree sat empty for 38 minutes (#1717).
   *
   * Ordering is the whole fix. Everything that can fail now happens before
   * anything is removed, so a failure costs a rerun and not a recovery.
   */
  const ranking = readJson(RANKING_PATH);
  const chasSources = {
    placeChas: loadOptionalJson(PLACE_CHAS_PATH)?.places || {},
    countyChas: loadOptionalJson(COUNTY_CHAS_PATH)?.counties || {},
  };
  const amiGapSources = {
    place: loadOptionalJson(AMI_GAP_PLACE_PATH)?.places || {},
    county: loadOptionalJson(AMI_GAP_COUNTY_PATH) || {},
  };
  const economicLayer = buildEconomicLayer(ranking);
  const ownershipRecords = buildOwnershipRecords(ranking);
  const digests = ranking.rankings.map((entry) => buildDigest(entry, ranking.metadata || {}, economicLayer, ownershipRecords, chasSources, amiGapSources));
  const coverageText = coverageMarkdown(digests, buildCoverage(digests));

  /* ── Write. From here down, failures are disk failures. ───────────────── */
  writeJson(OWNERSHIP_OUT_PATH, {
    schema: 'hna-ownership-need/v1',
    generated_from: {
      ranking_index_generated_at: ranking.metadata?.generatedAt || null,
      engine: 'js/hna/hna-ownership-need.js',
      builder: 'scripts/hna/build_jurisdiction_metrics_digest.mjs',
    },
    records: ownershipRecords,
  });
  refreshBriefTenureStrategy(ownershipRecords);
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const digest of digests) {
    writeJson(path.join(OUT_DIR, `${digest.geography.geoid}.json`), digest);
  }
  fs.writeFileSync(COVERAGE_PATH, coverageText);
  console.log(`[metric-digest] wrote ${path.relative(ROOT, OWNERSHIP_OUT_PATH)}`);
  console.log(`[metric-digest] wrote ${digests.length} files to ${path.relative(ROOT, OUT_DIR)}`);
  console.log(`[metric-digest] wrote ${path.relative(ROOT, COVERAGE_PATH)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
