// js/data-source-inventory.js
// Registry of the data sources used or explicitly tracked by Housing Analytics.
// Exposed as window.DataSourceInventory.

(function () {
  'use strict';

  // ── Status helpers ──────────────────────────────────────────────
  var MS_PER_DAY = 86400000;

  function daysSince(dateStr) {
    if (!dateStr) return null;
    var d = new Date(dateStr);
    if (isNaN(d.getTime())) return null;
    return Math.floor((Date.now() - d.getTime()) / MS_PER_DAY);
  }

  function isLiveApi(source) {
    if (!source) return false;
    // OSM Overpass, transit GTFS feeds, etc. don't have a snapshot date —
    // they're fetched on demand. Tag them as 'live' instead of 'unknown' so
    // the dashboard tells the truth: there's no missing freshness stamp,
    // the source genuinely doesn't have one.
    var freq = String(source.updateFrequency || '').toLowerCase();
    if (freq.indexOf('real-time') !== -1) return true;
    if (freq === 'live' || freq === 'on-demand' || freq.indexOf('live api') !== -1) return true;
    return false;
  }

  // A source's maintenance mode declares how — and whether — it gets
  // refreshed. Absent means 'automated': some workflow or script keeps the
  // file current, so measuring its age against a cadence is meaningful.
  // The other three modes all mean no automated cadence exists, so an age
  // percentage would be a freshness claim nobody can back.
  var MAINTENANCE_MODES = {
    automated:   'Refreshed by a workflow or script; age is measured against the declared cadence.',
    curated:     'Maintained by hand; there is no cadence to measure against.',
    unavailable: 'Cannot be refreshed; requires maintenanceNote and lastKnownGood.',
    archived:    'Intentionally frozen at a final vintage.',
    // Declared in the registry, not yet integrated: no snapshot exists, so
    // there is nothing to measure and nothing to go stale.
    //
    // These were landing in 'unknown' beside kalshi-housing and
    // regrid-parcels — two sources that DO have data and simply declare no
    // cadence. One bucket, two unrelated meanings: "we have this and don't
    // know how fresh it is" and "we don't have this". A reader counting
    // unknowns could not tell 11 absent datasets from 2 unmeasured ones.
    planned:     'Declared but not yet integrated; no snapshot exists, so there is nothing to measure.'
  };

  function maintenanceMode(source) {
    var m = source && source.maintenance;
    return (m && Object.prototype.hasOwnProperty.call(MAINTENANCE_MODES, m))
      ? m : 'automated';
  }

  function computeStatus(source) {
    // The declared mode IS the status, resolved before any date arithmetic.
    // On a hand-curated or dead source, lastUpdated records when a human
    // last touched the file, which says nothing about whether the content
    // is current — running it through the age thresholds anyway is what let
    // a 20-project NHPD stub and a hand-edited benchmark list render as
    // ordinary aging/stale rows on cadences nobody maintains.
    var mode = maintenanceMode(source);
    if (mode !== 'automated') return mode;
    if (isLiveApi(source)) return 'live';
    var days = daysSince(source.lastUpdated);
    if (days === null) return 'unknown';
    // No declared threshold means the freshness window is unmeasured, not
    // ninety days. The old `maxAgeDays || 90` invented a window for the two
    // sources that declare updateFrequency 'Unknown' with maxAgeDays null,
    // so kalshi-housing showed a green 'current' badge scored against a
    // number nobody had chosen — and the freshness monitor, which honours
    // the null, called the same sources 'unknown' on the same page.
    if (source.maxAgeDays === null || source.maxAgeDays === undefined) return 'unknown';
    var threshold = source.maxAgeDays;
    var aging = Math.floor(threshold * 0.7);
    if (days <= aging) return 'current';
    if (days <= threshold) return 'aging';
    return 'stale';
  }

  function freshnessScore(source) {
    // No cadence means no score. Deliberately null rather than 0: a 0% bar
    // reads as "measured and completely stale", which is a different (and
    // false) claim from "nothing here is on a refresh schedule".
    if (maintenanceMode(source) !== 'automated') return null;
    if (isLiveApi(source)) return 100;        // always fresh by definition
    var days = daysSince(source.lastUpdated);
    if (days === null) return null;
    var max = source.maxAgeDays;
    if (max === null || max === undefined) return null;  // unmeasured, not 0%
    return Math.max(0, Math.round(100 * (1 - days / max)));
  }

  var SOURCES = [
    // ── LIHTC / Housing ─────────────────────────────────────────
    {
      id: 'hud-lihtc-co',
      name: 'HUD LIHTC Colorado',
      category: 'LIHTC / Housing',
      format: 'GeoJSON',
      provider: 'HUD / ArcGIS',
      url: 'https://hudgis-hud.opendata.arcgis.com/',
      localFile: 'data/market/hud_lihtc_co.geojson',
      lastUpdated: '2026-12-20',
      updateFrequency: 'Weekly',
      maxAgeDays: 10,
      geoUnit: 'Project',
      coverage: 'Colorado statewide',
      features: 926,
      description: 'HUD-schema LIHTC project GeoJSON for Colorado (fallback layer). Was the primary source through April 2026; superseded by data/chfa-lihtc.json after CHFA live service migration. Still rebuilt periodically for offline / fallback use. window.HudLihtc.load() now tries chfa-lihtc.json first (Tier 1) and falls back to this file only if CHFA cache is unavailable.',
      tags: ['lihtc', 'affordable-housing', 'colorado'],
      apiEndpoint: 'https://services.arcgis.com/VTyQ9soqVukalItT/arcgis/rest/services/LIHTC/FeatureServer/0',
      alternatives: [
        { title: 'HUD LIHTC Database', description: 'Download full national LIHTC dataset from HUD', url: 'https://lihtc.huduser.gov/' },
        { title: 'HUD EGIS Open Data', description: 'HUD geospatial open data portal with LIHTC layers', url: 'https://hudgis-hud.opendata.arcgis.com/' },
        { title: 'Novogradac LIHTC Mapping Tool', description: 'Interactive LIHTC project map from Novogradac', url: 'https://www.novoco.com/resource-centers/low-income-housing-tax-credits/lihtc-mapping-tool' }
      ]
    },
    {
      id: 'hud-assisted-occupancy-co',
      name: 'HUD-assisted homes: occupancy and wait time — Colorado',
      category: 'LIHTC / Housing',
      format: 'JSON',
      provider: 'HUD / ArcGIS',
      url: 'https://www.huduser.gov/portal/datasets/assthsg.html',
      localFile: 'data/market/hud_assisted_occupancy_co.json',
      lastUpdated: '2026-12-01',
      updateFrequency: 'Annual (Picture of Subsidized Households)',
      maxAgeDays: 400,
      geoUnit: 'Project',
      coverage: 'Colorado statewide',
      features: 410,
      description: 'Occupancy, average wait and average time since move-in at HUD multifamily-assisted properties and public housing developments, from HUD’s Picture of Subsidized Households figures on its public map layers. The market area tool shows them beside CHFA’s capture rate as evidence of demand; they never change the rate. Manager contact details are not kept.',
      tags: ['hud', 'occupancy', 'waitlist', 'vacancy', 'subsidized-housing', 'colorado'],
      apiEndpoint: 'https://services.arcgis.com/VTyQ9soqVukalItT/arcgis/rest/services/Multifamily_Properties_Assisted/FeatureServer/0'
    },
    {
      id: 'acs-tract-rental-vacancy-moe-co',
      name: 'Census margins of error for tract rental vacancy — Colorado',
      category: 'Market',
      format: 'JSON',
      provider: 'U.S. Census Bureau ACS (via Census Reporter)',
      url: 'https://data.census.gov/table/ACSDT5Y2024.B25004',
      localFile: 'data/market/acs_tract_rental_vacancy_moe_co.json',
      lastUpdated: '2026-12-04',
      updateFrequency: 'Annual (with each ACS 5-year release)',
      maxAgeDays: 500,
      geoUnit: 'Census tract',
      coverage: 'Colorado statewide',
      features: 1447,
      description: 'Homes vacant and for rent (B25004) and renter-occupied homes (B25003) for every Colorado census tract, each with its 90% margin of error, so a market area’s rental vacancy can show its margin and say when the count is too small to rely on (a published 0 carries a margin of 14 to 19 homes). Built by scripts/market/fetch_tract_rental_vacancy_moe.py; must match acs_tract_metrics_co.json’s release.',
      tags: ['acs', 'vacancy', 'margin-of-error', 'tract', 'colorado'],
      apiEndpoint: 'https://api.censusreporter.org/1.0/data/show/acs2024_5yr?table_ids=B25004,B25003&geo_ids=140|04000US08'
    },
    {
      id: 'chfa-lihtc',
      name: 'CHFA LIHTC Portfolio',
      category: 'LIHTC / Housing',
      format: 'JSON',
      provider: 'CHFA ArcGIS FeatureServer (public)',
      url: 'https://www.chfainfo.com/',
      localFile: 'data/chfa-lihtc.json',
      lastUpdated: '2026-12-20',
      // fetch-chfa-lihtc.yml runs '49 5 * * 0' — weekly, not daily. A 2-day
      // limit could never be met by a Sunday cron.
      updateFrequency: 'Weekly',
      maxAgeDays: 10,
      geoUnit: 'Project',
      coverage: 'Colorado statewide',
      features: 926,
      description: 'Canonical LIHTC project cache for Colorado (926 features through 2025). Fetched daily from CHFA\'s HousingTaxCreditProperties_view FeatureServer by scripts/fetch-chfa-lihtc.js. PRIMARY source site-wide for the Opportunity Finder, Colorado Deep Dive, Historical Trends, CHFA Portfolio, landing page, and PMA market-analysis tool via window.HudLihtc.load().',
      tags: ['chfa', 'lihtc', 'colorado'],
      apiEndpoint: 'https://services3.arcgis.com/gSW3qyxbcpEXSMfe/arcgis/rest/services/HousingTaxCreditProperties_view/FeatureServer/0'
    },
    {
      id: 'lihtc-trends-county',
      name: 'LIHTC Trends by County',
      category: 'LIHTC / Housing',
      format: 'JSON',
      provider: 'HUD / Internal',
      url: null,
      localFile: 'data/lihtc-trends-by-county.json',
      lastUpdated: '2026-12-20',
      updateFrequency: 'Annual',
      maxAgeDays: 365,
      geoUnit: 'County',
      coverage: 'Colorado — 64 counties',
      features: 64,
      description: 'Annual LIHTC unit production trends aggregated by county (2010–2024).',
      tags: ['lihtc', 'county', 'trends'],
      apiEndpoint: null
    },
    {
      id: 'co-historical-allocations',
      name: 'Colorado LIHTC Historical Allocations',
      category: 'LIHTC / Housing',
      format: 'JSON',
      provider: 'HUD / IRS / CHFA / Novogradac',
      url: 'https://lihtc.huduser.gov/',
      localFile: 'data/co-historical-allocations.json',
      lastUpdated: '2026-12-20',
      updateFrequency: 'Annual',
      maxAgeDays: 365,
      geoUnit: 'State',
      coverage: 'Colorado statewide',
      features: 38,
      description: 'Colorado LIHTC allocation history 1988–2025: annual project counts, low-income units, IRS per-capita floor, and state allocation authority. See docs/LIHTC_HISTORICAL_METHODOLOGY.md.',
      tags: ['lihtc', 'historical', 'allocation', 'colorado', 'irs', 'chfa'],
      apiEndpoint: null
    },
    // ── QCT / DDA ────────────────────────────────────────────────
    {
      id: 'qct-colorado',
      name: 'Qualified Census Tracts (QCT) CO',
      category: 'QCT / DDA',
      format: 'JSON',
      provider: 'HUD ArcGIS',
      url: 'https://hudgis-hud.opendata.arcgis.com/',
      localFile: 'data/qct-colorado.json',
      lastUpdated: '2026-10-11',
      updateFrequency: 'Annual',
      maxAgeDays: 365,
      geoUnit: 'Census Tract',
      coverage: 'Colorado statewide',
      features: 224,
      description: 'HUD Qualified Census Tract designations for Colorado. Used for LIHTC boost calculations.',
      tags: ['qct', 'census-tract', 'hud'],
      apiEndpoint: 'https://services.arcgis.com/VTyQ9soqVukalItT/arcgis/rest/services/Qualified_Census_Tracts_2026/FeatureServer/0'
    },
    {
      id: 'dda-colorado',
      name: 'Difficult Development Areas (DDA) CO',
      category: 'QCT / DDA',
      format: 'JSON',
      provider: 'HUD ArcGIS',
      url: 'https://hudgis-hud.opendata.arcgis.com/',
      localFile: 'data/dda-colorado.json',
      lastUpdated: '2026-10-19',
      updateFrequency: 'Annual',
      maxAgeDays: 365,
      geoUnit: 'HUD Metro/Non-Metro',
      coverage: 'Colorado statewide',
      features: 44,
      description: 'HUD Difficult Development Area designations: 10 nonmetro counties and 31 metro Small Area ZIPs (34 ZIP rows). Enables 130% basis boost for LIHTC projects.',
      tags: ['dda', 'hud', 'basis-boost'],
      apiEndpoint: 'https://services.arcgis.com/VTyQ9soqVukalItT/arcgis/rest/services/Difficult_Development_Areas_2026/FeatureServer/0'
    },
    // ── Policy ───────────────────────────────────────────────────
    {
      id: 'prop123-jurisdictions',
      name: 'Prop 123 Jurisdictions',
      category: 'Policy',
      format: 'JSON',
      provider: 'DOLA / Internal',
      url: 'https://cdola.colorado.gov/prop123',
      localFile: 'data/policy/prop123_jurisdictions.json',
      lastUpdated: '2026-11-09',
      updateFrequency: 'As-filed',
      maxAgeDays: 180,
      geoUnit: 'Municipality / County',
      coverage: 'Colorado — committed jurisdictions',
      features: 217,
      description: 'Local government Proposition 123 affordable housing commitment filings with DOLA. 217 jurisdictions committed, projecting 22,988 new affordable units by end of 2026.',
      tags: ['prop123', 'policy', 'dola'],
      apiEndpoint: null
    },
    // ── Economic ─────────────────────────────────────────────────
    {
      id: 'fred-data',
      name: 'FRED Economic Series',
      category: 'Economic',
      format: 'JSON',
      provider: 'St. Louis Fed (FRED)',
      url: 'https://fred.stlouisfed.org/',
      localFile: 'data/fred-data.json',
      lastUpdated: '2026-12-26',
      updateFrequency: 'Daily',
      maxAgeDays: 35,
      geoUnit: 'State / National',
      coverage: 'Colorado + National',
      features: 74,
      description: '62 FRED economic series: CPI, unemployment, wage indices, housing starts, mortgage rates, and construction inputs.',
      tags: ['fred', 'economic', 'cpi', 'unemployment'],
      apiEndpoint: 'https://api.stlouisfed.org/fred/series/observations',
      alternatives: [
        { title: 'FRED Website', description: 'Browse and download any economic series from the St. Louis Fed', url: 'https://fred.stlouisfed.org/' },
        { title: 'BLS Data Tools', description: 'Bureau of Labor Statistics direct data access', url: 'https://www.bls.gov/data/' },
        { title: 'FRED API Docs', description: 'Full API documentation for custom series queries', url: 'https://fred.stlouisfed.org/docs/api/fred/' }
      ]
    },
    {
      id: 'co-construction-labor-cost',
      name: 'Colorado Construction Labor & Costs',
      category: 'Economic',
      format: 'JSON',
      provider: 'BLS (CES, LAUS, JOLTS, OEWS) + BLS PPI via FRED',
      url: 'https://www.bls.gov/sae/',
      localFile: 'data/market/co-construction-labor-cost.json',
      lastUpdated: '2026-12-24',
      updateFrequency: 'Monthly',
      maxAgeDays: 45,
      geoUnit: 'State / Metro / National',
      coverage: 'Colorado + 7 metros; national JOLTS and PPI',
      features: 8,
      description: 'Monthly Colorado construction earnings, employment and unemployment, national construction openings and hires rates, OEWS trade wages for 10 trades, and a construction input price summary from the PPI series in fred-data.json.',
      tags: ['bls', 'labor', 'construction', 'wages', 'ppi'],
      apiEndpoint: 'https://api.bls.gov/publicAPI/v2/timeseries/data/'
    },
    {
      id: 'co-developer-funding-guide',
      name: 'Colorado Developer Funding Guide',
      category: 'Policy',
      format: 'JSON',
      provider: 'CHFA, OEDIT, DOLA Division of Housing, HUD, USDA, IRS, FHLBank Topeka, city housing offices (curated)',
      url: 'https://www.chfainfo.com/rental-housing/housing-credit',
      localFile: 'data/policy/co-developer-funding-guide.json',
      lastUpdated: '2026-10-10',
      updateFrequency: 'Quarterly review',
      maxAgeDays: 120,
      geoUnit: 'State / City',
      coverage: 'Colorado statewide programs, federal programs and four city funds',
      features: 54,
      description: 'Curated guide to affordable housing developer funding in Colorado: tax credits, CHFA loans, Proposition 123 funds, Division of Housing funds, federal and agency debt, grants and rental assistance. Each term quotes its official source with the date checked; unpublished terms are null with a reason.',
      tags: ['funding', 'lihtc', 'prop123', 'chfa', 'dola', 'soft-funding']
    },
    {
      id: 'economic-indicators',
      name: 'Colorado Economic Indicators',
      category: 'Economic',
      format: 'JSON',
      provider: 'BLS / FRED / Internal',
      url: null,
      localFile: null,
      lastUpdated: null,
      maintenance: 'planned',
      updateFrequency: 'Not available',
      maxAgeDays: null,
      geoUnit: 'State / County',
      coverage: 'Unavailable — no committed local snapshot',
      features: null,
      featuresCountable: false,
      featuresUnavailableReason: 'No committed local snapshot is present, so no record count is available.',
      description: 'Planned consolidated Colorado economic indicators. No committed local snapshot is present, so this inventory entry has no record count.',
      tags: ['economic', 'employment', 'wages'],
      apiEndpoint: null
    },
    // F208 — Article pipeline outputs (county-level cost indicators +
    // ElasticNetCV driver ranking). Powers article-co-housing-costs.html
    // and (via build_article_indicator_geojson.mjs) the choropleth layers
    // on data-map-browser.html.
    {
      id: 'co-housing-costs-indicators',
      name: 'CO County Housing-Cost Indicators (article pipeline)',
      category: 'Economic',
      format: 'CSV + GeoJSON',
      provider: 'ACS / FHFA / BLS QCEW / Census BPS',
      url: null,
      localFile: 'assets/co-housing-costs/snapshots/acs_county_latest.csv',
      lastUpdated: '2026-10-31',
      updateFrequency: 'Monthly',
      maxAgeDays: 45,
      geoUnit: 'County',
      coverage: 'Colorado — 64 counties',
      features: 64,
      description: 'County-level housing cost indicators (median gross rent, vacancy rate, rent burden ≥30%, median household income) joined with TIGER boundaries for choropleth rendering. Source CSV regenerated monthly by scripts/build_co_housing_costs_insight.py; the joined GeoJSON (data/processed/co_county_housing_indicators.geojson) is regenerated by scripts/build_article_indicator_geojson.mjs and surfaces as toggleable layers on data-map-browser.html.',
      tags: ['acs', 'fhfa', 'qcew', 'permits', 'choropleth', 'article'],
      apiEndpoint: null,
      alternatives: [
        { title: 'Article page', description: 'Interactive analysis with 8 county maps + driver ranking table', url: 'article-co-housing-costs.html' },
        { title: 'Joined GeoJSON', description: 'County boundaries + indicators ready for choropleth rendering', url: 'data/processed/co_county_housing_indicators.geojson' },
        { title: 'ElasticNetCV driver ranking', description: 'Standardized coefficients ranking the strongest HPI drivers', url: 'assets/co-housing-costs/snapshots/drivers_ranking.csv' },
      ]
    },
    {
      id: 'construction-commodities',
      name: 'Construction Commodity Prices',
      category: 'Economic',
      format: 'JSON',
      provider: 'BLS PPI / FRED',
      url: 'https://www.bls.gov/ppi/',
      localFile: null,
      lastUpdated: null,
      maintenance: 'planned',
      updateFrequency: 'Not available',
      maxAgeDays: null,
      geoUnit: 'National',
      coverage: 'Unavailable — no committed local snapshot',
      features: null,
      featuresCountable: false,
      featuresUnavailableReason: 'No committed local snapshot is present, so no record count is available.',
      description: 'Planned construction-material price series. No committed local snapshot is present, so this inventory entry has no record count.',
      tags: ['ppi', 'construction', 'materials', 'bls'],
      apiEndpoint: 'https://api.bls.gov/publicAPI/v2/timeseries/data/'
    },
    // ── Demographics ─────────────────────────────────────────────
    {
      id: 'acs-state',
      name: 'ACS State Demographics',
      category: 'Demographics',
      format: 'JSON',
      provider: 'Census Bureau ACS',
      url: 'https://api.census.gov/',
      localFile: 'data/census-acs-state.json',
      lastUpdated: '2026-12-19',
      updateFrequency: 'Annual',
      maxAgeDays: 400,
      geoUnit: 'State',
      coverage: 'United States states and areas (Colorado included)',
      features: 52,
      description: 'ACS 5-year state and area records for housing units, tenure, income, and age demographics; Colorado is one of 52 records.',
      tags: ['acs', 'census', 'demographics'],
      apiEndpoint: 'https://api.census.gov/data/2024/acs/acs5',
      alternatives: [
        { title: 'Census Bureau Data Explorer', description: 'Interactive census data tables', url: 'https://data.census.gov/' },
        { title: 'IPUMS USA', description: 'Integrated Public Use Microdata Series from University of Minnesota', url: 'https://usa.ipums.org/usa/' }
      ]
    },
    {
      id: 'co-demographics',
      name: 'Colorado State Demographics',
      category: 'Demographics',
      format: 'JSON',
      provider: 'Census Bureau ACS',
      url: 'https://api.census.gov/',
      localFile: 'data/co-demographics.json',
      lastUpdated: '2026-12-16',
      updateFrequency: 'Annual',
      maxAgeDays: 400,
      geoUnit: 'State',
      coverage: 'Colorado statewide summary',
      features: 1,
      description: 'One Colorado statewide ACS 5-year demographic summary record.',
      tags: ['acs', 'county', 'demographics'],
      apiEndpoint: 'https://api.census.gov/data/2024/acs/acs5',
      alternatives: [
        { title: 'DOLA State Demography Office', description: 'Colorado-specific demographic data and projections', url: 'https://demography.dola.colorado.gov/' },
        { title: 'Census Bureau Quick Facts', description: 'Easy access to county-level census data', url: 'https://www.census.gov/quickfacts/CO' }
      ]
    },
    {
      id: 'acs-tract-metrics',
      name: 'ACS Tract-Level Metrics',
      category: 'Demographics',
      format: 'JSON',
      provider: 'Census Bureau ACS',
      url: 'https://api.census.gov/',
      localFile: 'data/market/acs_tract_metrics_co.json',
      lastUpdated: '2026-11-08',
      updateFrequency: 'Annual',
      maxAgeDays: 400,
      geoUnit: 'Census Tract',
      coverage: 'Colorado — 1,447 tracts',
      features: 1447,
      description: 'Census tract-level ACS metrics: income, rent burden, housing units, tenure for Colorado.',
      tags: ['acs', 'tract', 'income', 'rent-burden'],
      apiEndpoint: 'https://api.census.gov/data/2024/acs/acs5',
      alternatives: [
        { title: 'Census Bureau API', description: 'Direct 5-year ACS estimates via Census API', url: 'https://api.census.gov/data/2024/acs/acs5' },
        { title: 'PolicyMap', description: 'Tract-level demographic and housing data explorer', url: 'https://www.policymap.com/' },
        { title: 'NHGIS', description: 'National Historical GIS tract-level data with boundaries', url: 'https://www.nhgis.org/' }
      ]
    },
    {
      id: 'dola-sya',
      name: 'DOLA Single Year of Age Projections',
      category: 'Demographics',
      format: 'JSON',
      provider: 'DOLA',
      url: 'https://demography.dola.colorado.gov/',
      localFile: 'data/hna/dola_sya/',
      lastUpdated: '2026-12-19',
      updateFrequency: 'Biennial',
      maxAgeDays: 730,
      geoUnit: 'County',
      coverage: 'Colorado — 64 counties',
      features: 64,
      description: 'DOLA single-year-of-age population projections by county through 2050. pyramidYear=2024.',
      tags: ['dola', 'projections', 'age', 'county'],
      apiEndpoint: null
    },
    // ── Market ───────────────────────────────────────────────────
    {
      id: 'tract-centroids-co',
      name: 'Colorado Tract Centroids',
      category: 'Market / GIS',
      format: 'JSON',
      provider: 'Census TIGER / Internal',
      url: null,
      localFile: 'data/market/tract_centroids_co.json',
      lastUpdated: '2026-06-11',
      updateFrequency: 'Decennial',
      maxAgeDays: 3650,
      geoUnit: 'Census Tract',
      coverage: 'Colorado — 1,447 tracts',
      features: 1447,
      description: 'Lat/lon centroids for all Colorado census tracts. Used for map clustering and distance calculations.',
      tags: ['census', 'tract', 'centroids', 'gis'],
      apiEndpoint: null
    },
    {
      id: 'lodes-co',
      name: 'LODES Origin-Destination Data CO',
      category: 'Market / GIS',
      format: 'JSON',
      provider: 'Census LEHD',
      url: 'https://lehd.ces.census.gov/',
      localFile: 'data/market/lodes_co.json',
      lastUpdated: '2026-11-09',
      updateFrequency: 'Annual',
      maxAgeDays: 400,
      geoUnit: 'Census Tract',
      coverage: 'Colorado statewide',
      features: 1447,
      description: 'LEHD Origin-Destination Employment Statistics for Colorado. Used for commute pattern analysis and PMA employment scoring.',
      tags: ['lodes', 'commute', 'employment', 'gis'],
      apiEndpoint: 'https://lehd.ces.census.gov/data/',
      alternatives: [
        { title: 'OnTheMap Tool', description: 'Census Bureau interactive LODES visualization', url: 'https://onthemap.ces.census.gov/' }
      ]
    },
    {
      id: 'cde-schools-co',
      name: 'CDE Schools Data CO',
      category: 'Market / GIS',
      format: 'JSON',
      provider: 'Colorado Department of Education',
      url: 'https://www.cde.state.co.us/',
      localFile: null,
      lastUpdated: '2026-09-09',
      updateFrequency: 'Annual',
      maxAgeDays: 400,
      geoUnit: 'Point',
      coverage: 'Unavailable — no committed local snapshot',
      features: null,
      featuresCountable: false,
      featuresUnavailableReason: 'The synthetic fixture was deleted, so no committed snapshot and no record count are available. Real data must come from the source linked in alternatives.',
      description: 'Colorado school performance. The synthetic fixture was deleted on 2026-09-09, so there is no committed snapshot and no record count. Excluded from production PMA scoring until a real CDE source is wired in — see alternatives.',
      tags: ['cde', 'schools', 'education', 'market-analysis'],
      apiEndpoint: null,
      alternatives: [
        { title: 'CDE School Performance Frameworks', description: 'Colorado school performance data from CDE', url: 'https://ed.cde.state.co.us/accountability/performanceframeworks' }
      ]
    },
    {
      id: 'cdle-job-postings-co',
      name: 'CDLE Job Postings CO',
      category: 'Market / GIS',
      format: 'JSON',
      provider: 'Colorado Department of Labor & Employment',
      url: 'https://www.colmigateway.com/',
      localFile: null,
      lastUpdated: '2026-09-09',
      updateFrequency: 'Quarterly',
      maxAgeDays: 120,
      geoUnit: 'County / Region',
      coverage: 'Unavailable — no committed local snapshot',
      features: null,
      featuresCountable: false,
      featuresUnavailableReason: 'The synthetic fixture was deleted, so no committed snapshot and no record count are available. Real data must come from the source linked in alternatives.',
      description: 'Colorado labor-market indicators. The synthetic fixture was deleted on 2026-09-09, so there is no committed snapshot and no record count. Excluded from production PMA scoring until a real CDLE source is wired in — see alternatives.',
      tags: ['cdle', 'jobs', 'labor-market', 'employment'],
      apiEndpoint: null,
      alternatives: [
        { title: 'CDLE COLMI Gateway', description: 'Colorado Labor Market Information gateway', url: 'https://www.colmigateway.com/' },
        { title: 'BLS Occupational Outlook', description: 'National occupational employment projections', url: 'https://www.bls.gov/emp/' }
      ]
    },
    {
      id: 'cdot-traffic-co',
      name: 'CDOT Traffic Counts CO',
      category: 'Market / GIS',
      format: 'JSON',
      provider: 'Colorado Department of Transportation',
      url: 'https://www.codot.gov/',
      localFile: null,
      lastUpdated: '2026-09-09',
      updateFrequency: 'Annual',
      maxAgeDays: 400,
      geoUnit: 'Road Segment',
      coverage: 'Unavailable — no committed local snapshot',
      features: null,
      featuresCountable: false,
      featuresUnavailableReason: 'The synthetic fixture was deleted, so no committed snapshot and no record count are available. Real data must come from the source linked in alternatives.',
      description: 'Colorado traffic counts. The synthetic fixture was deleted on 2026-09-09, so there is no committed snapshot and no record count. Excluded from production PMA scoring until a real CDOT source is wired in — see alternatives.',
      tags: ['cdot', 'traffic', 'transportation', 'gis'],
      apiEndpoint: null,
      alternatives: [
        { title: 'CDOT Open Data', description: 'Colorado transportation open data', url: 'https://data-cdot.opendata.arcgis.com/' }
      ]
    },
    {
      id: 'car-market-report',
      name: 'CAR Market Report',
      category: 'Market',
      format: 'JSON',
      provider: 'Colorado Association of Realtors',
      url: 'https://www.coloradorealtors.com/',
      // Pinned to 2026-04 while eight monthly files existed, so the source
      // read as 164 days stale when current data was on disk. Points at the
      // newest report with real ShowingTime county rows — 2026-08 and -09 are
      // trend-projected placeholders and must not stand in as the published
      // series here. car-data-update.yml writes a new month on the 1st; this
      // pointer needs moving when a published report lands.
      localFile: 'data/car-market-report-2026-07.json',
      lastUpdated: '2026-09-06',
      updateFrequency: 'Monthly',
      maxAgeDays: 45,
      geoUnit: 'Metro Area / Statewide',
      coverage: 'Colorado statewide + major metros',
      features: 6,
      description: 'CAR monthly market report with six metro-area records plus a separate statewide summary: median sale price, active listings, days on market, and price/sqft.',
      tags: ['car', 'market', 'sales', 'listings'],
      apiEndpoint: null
    },
    {
      id: 'ami-gap',
      name: 'AMI Gap by County',
      category: 'Affordability',
      format: 'JSON',
      provider: 'HUD',
      url: 'https://www.huduser.gov/portal/datasets/fmr.html',
      localFile: 'data/hud-fmr-income-limits.json',
      lastUpdated: '2026-12-05',
      updateFrequency: 'Annual',
      maxAgeDays: 400,
      geoUnit: 'FMR Area / County',
      coverage: 'Colorado statewide',
      features: 64,
      description: 'HUD Fair Market Rents by bedroom size for all 64 Colorado counties (FY2027). Combined with income limits.',
      tags: ['fmr', 'hud', 'rent', 'affordability'],
      apiEndpoint: 'https://www.huduser.gov/hudapi/public/fmr',
      alternatives: [
        { title: 'HUD FMR Dataset', description: 'Annual Fair Market Rents download from HUD User', url: 'https://www.huduser.gov/portal/datasets/fmr.html' },
        { title: 'HUD Income Limits Dataset', description: 'Annual income limits by county from HUD User', url: 'https://www.huduser.gov/portal/datasets/il.html' }
      ]
    },
    {
      id: 'hud-fair-market-rents',
      name: 'HUD Fair Market Rents',
      category: 'Affordability',
      format: 'JSON',
      provider: 'HUD',
      url: 'https://www.huduser.gov/portal/datasets/il.html',
      localFile: 'data/hud-fmr-income-limits.json',
      lastUpdated: '2026-12-05',
      updateFrequency: 'Annual',
      maxAgeDays: 400,
      geoUnit: 'County',
      coverage: 'Colorado statewide',
      features: 64,
      description: 'HUD Area Median Income and income limits (30%, 50%, 80% AMI) for all 64 Colorado counties. Combined with FMR data.',
      tags: ['ami', 'income-limits', 'hud'],
      apiEndpoint: 'https://www.huduser.gov/hudapi/public/income'
    },
    // ── Zillow ──────────────────────────────────────────────────
    {
      id: 'hud-income-limits',
      name: 'HUD Income Limits',
      category: 'Affordability',
      format: 'JSON',
      provider: 'HUD',
      url: 'https://www.huduser.gov/portal/datasets/il.html',
      localFile: 'data/hud-fmr-income-limits.json',
      lastUpdated: '2026-12-05',
      updateFrequency: 'Annual',
      maxAgeDays: 400,
      geoUnit: 'County',
      coverage: 'Colorado statewide',
      features: 64,
      description: 'HUD Area Median Income and income limits (30%, 50%, 60%, 80% AMI) for Colorado counties.',
      tags: ['ami', 'income-limits', 'hud'],
      apiEndpoint: 'https://www.huduser.gov/hudapi/public/acs'
    },
    // ── Zillow ──────────────────────────────────────────────────
    {
      id: 'zillow-zhvi',
      name: 'Zillow ZHVI — Metro',
      category: 'Market',
      format: 'JSON',
      provider: 'Zillow',
      url: 'https://www.zillow.com/research/data/',
      localFile: 'data/market/zillow_co_metros.json',
      lastUpdated: '2026-12-19',
      updateFrequency: 'Monthly',
      maxAgeDays: 45,
      geoUnit: 'Metro Area',
      coverage: 'Colorado metros',
      features: 6,
      description: 'Zillow Home Value Index (ZHVI) for Colorado metro areas. Monthly series 2010–present.',
      tags: ['zillow', 'zhvi', 'home-values'],
      apiEndpoint: null
    },
    {
      id: 'zillow-zori',
      name: 'Zillow ZORI — Rent Index',
      category: 'Market',
      format: 'JSON',
      provider: 'Zillow',
      url: 'https://www.zillow.com/research/data/',
      localFile: 'data/market/zillow_co_metros.json',
      lastUpdated: '2026-12-19',
      updateFrequency: 'Monthly',
      maxAgeDays: 45,
      geoUnit: 'Metro Area',
      coverage: 'Colorado metros',
      features: 6,
      description: 'Zillow Observed Rent Index for Colorado metros. Monthly series measuring market-rate rents.',
      tags: ['zillow', 'zori', 'rent'],
      apiEndpoint: null
    },
    // ── Realtor.com ─────────────────────────────────────────────
    {
      id: 'realtor-inventory',
      name: 'Realtor.com Listings — County and ZIP',
      category: 'Market',
      format: 'JSON',
      provider: 'Realtor.com',
      url: 'https://www.realtor.com/research/data/',
      localFile: 'data/market/realtor_inventory_co.json',
      lastUpdated: '2026-11-20',
      updateFrequency: 'Monthly',
      maxAgeDays: 45,
      geoUnit: 'County, ZIP',
      coverage: 'Colorado — 64 counties, 473 ZIP codes',
      features: 535,
      description: 'Realtor.com monthly listing summary: homes for sale, new and pending listings, median list price, days on market and the share of listings with a price cut. Shown beside each county on the Market Direction tab; context only.',
      tags: ['realtor', 'listings', 'for-sale', 'days-on-market'],
      apiEndpoint: null
    },
    // ── LEHD / Employment ────────────────────────────────────────
    {
      id: 'lehd-wac',
      name: 'LEHD County Employment Cache',
      category: 'Employment',
      format: 'JSON',
      provider: 'Census LEHD',
      url: 'https://lehd.ces.census.gov/',
      localFile: 'data/hna/lehd/',
      lastUpdated: '2026-12-19',
      updateFrequency: 'Annual',
      maxAgeDays: 400,
      geoUnit: 'County',
      coverage: 'Colorado — 64 counties',
      features: 64,
      description: '64 county employment-cache records containing LEHD WAC (Workplace Area Characteristics) snapshots for 2019–2024.',
      tags: ['lehd', 'employment', 'wac', 'jobs'],
      apiEndpoint: 'https://lehd.ces.census.gov/data/'
    },
    {
      id: 'bls-laus',
      name: 'BLS LAUS County Employment',
      category: 'Employment',
      format: 'JSON',
      provider: 'Bureau of Labor Statistics',
      url: 'https://www.bls.gov/lau/',
      localFile: 'data/co-county-economic-indicators.json',
      lastUpdated: '2026-12-19',
      updateFrequency: 'Monthly',
      maxAgeDays: 60,
      geoUnit: 'County',
      coverage: 'Colorado — 64 counties',
      features: 64,
      description: 'BLS Local Area Unemployment Statistics — unemployment rate and the 5-year change in employed residents.',
      tags: ['bls', 'laus', 'employment', 'unemployment'],
      apiEndpoint: 'https://api.bls.gov/publicAPI/v2/timeseries/data/'
    },
    // ── GIS / Boundaries ─────────────────────────────────────────
    {
      id: 'tiger-counties-co',
      name: 'TIGER County Boundaries CO',
      category: 'GIS / Boundaries',
      format: 'GeoJSON',
      provider: 'Census TIGER',
      url: 'https://tigerweb.geo.census.gov/',
      localFile: 'data/boundaries/counties_co.geojson',
      lastUpdated: '2026-03-06',
      updateFrequency: 'Decennial',
      maxAgeDays: 3650,
      geoUnit: 'County',
      coverage: 'Colorado — 64 counties',
      features: 64,
      description: 'Census TIGER county boundary polygons for Colorado. EPSG:4326.',
      tags: ['tiger', 'county', 'boundaries', 'gis'],
      apiEndpoint: 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/1',
      alternatives: [
        { title: 'Colorado Geospatial Portal', description: 'County boundaries from DOLA/CO GIS', url: 'https://geodata.colorado.gov/' },
        { title: 'Census Bureau TIGER Download', description: 'Direct shapefile download from Census', url: 'https://www.census.gov/geographies/mapping-files/time-series/geo/tiger-line-file.html' }
      ]
    },
    {
      id: 'counties-co-geojson',
      name: 'Colorado County Boundaries (Local)',
      category: 'GIS / Boundaries',
      format: 'GeoJSON',
      provider: 'Census TIGER / Internal',
      url: null,
      localFile: 'data/boundaries/counties_co.geojson',
      lastUpdated: '2026-03-06',
      updateFrequency: 'Decennial',
      maxAgeDays: 3650,
      geoUnit: 'County',
      coverage: 'Colorado — 64 counties',
      features: 64,
      description: 'Local cached GeoJSON of Colorado county boundaries used for choropleth overlays.',
      tags: ['county', 'boundaries', 'gis', 'local'],
      apiEndpoint: null
    },
    {
      id: 'tiger-places-co',
      name: 'TIGER Places (Municipalities) CO',
      category: 'GIS / Boundaries',
      format: 'GeoJSON (runtime)',
      provider: 'Census TIGER',
      url: 'https://tigerweb.geo.census.gov/',
      localFile: null,
      lastUpdated: '2024-01-01',
      updateFrequency: 'Decennial',
      maxAgeDays: 3650,
      geoUnit: 'Incorporated Place',
      coverage: 'Colorado statewide (runtime query)',
      features: null,
      featuresCountable: false,
      featuresUnavailableReason: 'Fetched at runtime; no committed response is available for a stable record count.',
      description: 'Census TIGER incorporated places for Colorado, fetched at runtime for the Prop 123 overlay. No committed response is available for a stable record count.',
      tags: ['tiger', 'places', 'municipalities', 'gis'],
      apiEndpoint: 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Places_CouSub_ConCity_SubMCD/MapServer/4',
      alternatives: [
        { title: 'Colorado Municipal League', description: 'Directory of Colorado municipalities', url: 'https://www.cml.org/' }
      ]
    },
    // ── GIS / Amenities ──────────────────────────────────────────
    {
      id: 'amenities-retail-nodes',
      name: 'Retail Nodes CO',
      category: 'GIS / Amenities',
      format: 'GeoJSON',
      provider: 'Internal / OSM',
      url: null,
      localFile: 'data/amenities/retail_nodes_co.geojson',
      lastUpdated: '2026-04-07',
      updateFrequency: 'Annual',
      maxAgeDays: 400,
      geoUnit: 'Point',
      coverage: 'Colorado statewide',
      features: 10017,
      description: 'Retail node locations in Colorado for PMA amenity scoring. Derived from OpenStreetMap.',
      tags: ['amenities', 'retail', 'pma', 'gis'],
      apiEndpoint: null,
      alternatives: [
        { title: 'OpenStreetMap Overpass API', description: 'Live query retail POIs from OSM', url: 'https://overpass-turbo.eu/' }
      ]
    },
    {
      id: 'amenities-schools-co',
      name: 'Schools CO',
      category: 'GIS / Amenities',
      format: 'GeoJSON',
      provider: 'CDE / Internal',
      url: 'https://www.cde.state.co.us/',
      localFile: 'data/amenities/schools_co.geojson',
      lastUpdated: '2026-04-07',
      updateFrequency: 'Annual',
      maxAgeDays: 400,
      geoUnit: 'Point',
      coverage: 'Colorado statewide',
      features: 2943,
      description: 'Colorado public school locations from CDE for PMA amenity scoring.',
      tags: ['amenities', 'schools', 'cde', 'gis'],
      apiEndpoint: null,
      alternatives: [
        { title: 'CDE Education Directories', description: 'Colorado Department of Education school locator', url: 'https://www.cde.state.co.us/cdegen/educationdirectory' },
        { title: 'NCES School Finder', description: 'National Center for Education Statistics', url: 'https://nces.ed.gov/globallocator/' }
      ]
    },
    {
      id: 'amenities-grocery-co',
      name: 'Grocery Stores CO',
      category: 'GIS / Amenities',
      format: 'GeoJSON',
      provider: 'Internal / OSM',
      url: null,
      localFile: 'data/amenities/grocery_co.geojson',
      lastUpdated: '2026-04-07',
      updateFrequency: 'Annual',
      maxAgeDays: 400,
      geoUnit: 'Point',
      coverage: 'Colorado statewide',
      features: 2440,
      description: 'Grocery store locations in Colorado for PMA food-access scoring. Derived from OpenStreetMap.',
      tags: ['amenities', 'grocery', 'food-access', 'gis'],
      apiEndpoint: null,
      alternatives: [
        { title: 'USDA Food Access Research Atlas', description: 'USDA food desert and grocery access data', url: 'https://www.ers.usda.gov/data-products/food-access-research-atlas/' }
      ]
    },
    {
      id: 'amenities-healthcare-co',
      name: 'Healthcare Facilities CO',
      category: 'GIS / Amenities',
      format: 'GeoJSON',
      provider: 'Internal / HCAD',
      url: null,
      localFile: 'data/amenities/healthcare_co.geojson',
      lastUpdated: '2026-04-07',
      updateFrequency: 'Annual',
      maxAgeDays: 400,
      geoUnit: 'Point',
      coverage: 'Colorado statewide',
      features: 3075,
      description: 'Hospitals, clinics, and healthcare facility locations in Colorado for PMA health-access scoring.',
      tags: ['amenities', 'healthcare', 'hospitals', 'gis'],
      apiEndpoint: null,
      alternatives: [
        { title: 'HIFLD Healthcare Facilities', description: 'DHS Homeland Infrastructure Foundation-Level Data', url: 'https://hifld-geoplatform.opendata.arcgis.com/datasets/hospitals/' }
      ]
    },
    {
      id: 'hrsa-health-centers-co',
      name: 'Community Health Center Sites CO',
      category: 'GIS / Amenities',
      format: 'GeoJSON',
      provider: 'HRSA (Health Resources and Services Administration)',
      url: 'https://data.hrsa.gov/data/download',
      localFile: 'data/market/health_centers_co.geojson',
      lastUpdated: '2026-10-18',
      // Refreshed by hand: python3 scripts/market/fetch_health_centers.py
      // (no workflow runs it yet).
      maintenance: 'curated',
      maintenanceNote: 'Pulled by hand from HRSA’s Health Center Service Delivery and Look-Alike Sites file with scripts/market/fetch_health_centers.py; no scheduled job refreshes it.',
      updateFrequency: 'Curated \u2014 no automated refresh',
      geoUnit: 'Point',
      coverage: 'Colorado statewide',
      features: 181,
      description: 'Federally funded community health centers and look-alikes in Colorado (sliding-fee care that takes Medicaid and uninsured patients). Active, permanent service delivery sites only; school-based sites and mobile vans left out. Shown in Market Analysis “What’s near this site” and on the Data Map.',
      tags: ['amenities', 'healthcare', 'health-centers', 'gis'],
      apiEndpoint: 'https://data.hrsa.gov/DataDownload/DD_Files/Health_Center_Service_Delivery_and_LookAlike_Sites.csv'
    },
    {
      id: 'fdic-sod-co-branches',
      name: 'Colorado Bank Branches and CRA Size (FDIC)',
      category: 'Finance / CRA',
      format: 'JSON',
      provider: 'FDIC (Federal Deposit Insurance Corporation)',
      url: 'https://banks.data.fdic.gov/bankfind-suite/SOD',
      localFile: 'data/cra/co-bank-branches.json',
      lastUpdated: '2026-10-19',
      // Refreshed by hand: python3 scripts/cra/fetch_fdic_branches_co.py
      // (no workflow runs it yet; the FDIC publishes new branch data each fall).
      maintenance: 'curated',
      maintenanceNote: 'Pulled by hand from the FDIC BankFind API (Summary of Deposits, Institutions, Financials) with scripts/cra/fetch_fdic_branches_co.py; no scheduled job refreshes it.',
      updateFrequency: 'Curated \u2014 no automated refresh',
      geoUnit: 'County',
      coverage: 'Colorado statewide',
      features: 124,
      description: 'Every FDIC-insured bank and savings institution office in Colorado as of June 30, 2026, grouped by county, with each bank\u2019s federal examiner and its 2026 CRA size class from total assets on December 31, 2024 and 2025. Drives the bank and CRA coverage map on Who Does What in a Colorado Affordable Deal.',
      tags: ['banks', 'cra', 'finance', 'branches'],
      apiEndpoint: 'https://api.fdic.gov/banks/sod'
    },
    // ── NHPD ─────────────────────────────────────────────────────
    {
      id: 'nhpd-co',
      name: 'NHPD Preservation Tracking CO',
      category: 'LIHTC / Housing',
      format: 'GeoJSON',
      provider: 'National Housing Preservation Database',
      url: 'https://preservationdatabase.org/',
      localFile: 'data/market/nhpd_co.geojson',
      lastUpdated: '2026-03-13',
      // NHPD_API_URL (https://preservationdatabase.org/api/properties/)
      // answers HTTP 404 and bulk download is registration-gated, so
      // scripts/fetch_nhpd.py cannot complete a refresh. The declared
      // 'Semi-annual' cadence promised a refresh that has never been
      // possible; what is on disk is a 20-project stub, not Colorado's
      // federally-assisted inventory. Retired 2026-12-02 (owner decision):
      // frozen at the stub, not refreshed, not shown on any page.
      maintenance: 'unavailable',
      maintenanceNote: 'Retired on December 2, 2026. The NHPD properties API returns HTTP 404 and bulk access is registration-gated, so this file was never refreshed. The 20 projects on disk are a partial stub, not Colorado\u2019s full federally-assisted inventory, and no page shows them. Subsidized properties come from the CHFA, HUD multifamily and USDA layers; verify subsidy status directly with NHPD.',
      lastKnownGood: '2026-03-13',
      updateFrequency: 'Retired \u2014 not refreshed',
      maxAgeDays: null,
      geoUnit: 'Project',
      coverage: 'Colorado partial stub (20 records; statewide coverage unknown)',
      features: 20,
      description: 'Limited NHPD snapshot records for Colorado. Recorded subsidy dates require verification; counts do not estimate statewide preservation needs.',
      tags: ['nhpd', 'preservation', 'affordable-housing', 'gis'],
      apiEndpoint: null,
      alternatives: [
        { title: 'NHPD Public API', description: 'National Housing Preservation Database API', url: 'https://nhpd.preservationdatabase.org/' },
        { title: 'HUD Multifamily Housing', description: 'HUD Section 8 and assisted housing inventory', url: 'https://www.hud.gov/program_offices/housing/mfh/exp/mfhdiscl' }
      ]
    },
    // ── Projections ──────────────────────────────────────────────
    {
      id: 'hna-projections',
      name: 'HNA Housing Demand Projections',
      category: 'Projections',
      format: 'JSON',
      provider: 'Internal / DOLA',
      url: null,
      localFile: 'data/hna/projections/',
      lastUpdated: '2026-12-24',
      updateFrequency: 'Annual',
      maxAgeDays: 400,
      geoUnit: 'County / Municipality',
      coverage: 'Colorado statewide',
      features: 64,
      description: 'Housing demand projections by scenario (baseline/high/low growth) for Colorado counties. baseYear=2024.',
      tags: ['projections', 'demand', 'hna'],
      apiEndpoint: null
    },
    {
      id: 'projection-scenarios',
      name: 'Projection Scenarios Config',
      category: 'Projections',
      format: 'JSON',
      provider: 'Internal',
      url: null,
      localFile: 'scripts/hna/projection_scenarios.json',
      lastUpdated: '2026-03-06',
      updateFrequency: 'As-needed',
      maxAgeDays: 730,
      geoUnit: 'N/A',
      coverage: 'Colorado statewide',
      features: 3,
      description: 'Scenario definitions (baseline, high growth, low growth) for demographic projections.',
      tags: ['scenarios', 'projections'],
      apiEndpoint: null
    },
    // ── Municipal ────────────────────────────────────────────────
    {
      id: 'municipal-config',
      name: 'Municipal Analysis Config',
      category: 'Municipal',
      format: 'JSON',
      provider: 'Internal / Census',
      url: null,
      localFile: null,
      lastUpdated: null,
      maintenance: 'planned',
      updateFrequency: 'Not available',
      maxAgeDays: null,
      geoUnit: 'Municipality',
      coverage: 'Unavailable — no committed local snapshot',
      features: null,
      featuresCountable: false,
      featuresUnavailableReason: 'No committed local snapshot is present, so no record count is available.',
      description: 'Planned municipal analysis configuration. No committed local snapshot is present, so this inventory entry has no record count.',
      tags: ['municipal', 'fips', 'hna'],
      apiEndpoint: null
    },
    {
      id: 'municipal-growth-rates',
      name: 'Municipal Growth Rates',
      category: 'Municipal',
      format: 'JSON',
      provider: 'Internal / DOLA',
      url: null,
      localFile: null,
      lastUpdated: null,
      maintenance: 'planned',
      updateFrequency: 'Not available',
      maxAgeDays: null,
      geoUnit: 'Municipality',
      coverage: 'Unavailable — no committed local snapshot',
      features: null,
      featuresCountable: false,
      featuresUnavailableReason: 'No committed local snapshot is present, so no record count is available.',
      description: 'Planned municipal growth-rate data. No committed local snapshot is present, so this inventory entry has no record count.',
      tags: ['municipal', 'growth', 'projections'],
      apiEndpoint: null
    },
    // ── Market Analysis ─────────────────────────────────────────
    {
      id: 'market-reference-projects',
      name: 'Market Reference Projects',
      category: 'Rental market check',
      format: 'JSON',
      provider: 'CHFA (properties) + COHO (score today)',
      url: null,
      localFile: 'data/market/reference-projects.json',
      lastUpdated: '2026-11-04',
      // Built by scripts/market/build_reference_projects.mjs from
      // data/chfa-lihtc.json. It needs Chromium, so no workflow runs it:
      // it is rebuilt by hand when its inputs change.
      maintenance: 'curated',
      maintenanceNote: 'Real CHFA tax-credit properties awarded 2015-2025, copied from data/chfa-lihtc.json, each scored by the Market analysis page today at every buffer. Rebuilt by hand with scripts/market/build_reference_projects.mjs when the CHFA feed or the market engine changes.',
      updateFrequency: 'Curated \u2014 rebuilt by hand',
      maxAgeDays: null,
      geoUnit: 'Project',
      coverage: 'Colorado statewide',
      features: 443,
      description: '443 Colorado tax-credit properties awarded 2015-2025 (CHFA), scored by the Market analysis page today, for peer comparison.',
      tags: ['market-analysis', 'benchmarks', 'lihtc'],
      apiEndpoint: null
    },
    // ── HNA Data ─────────────────────────────────────────────────
    {
      id: 'hna-county-profiles',
      name: 'HNA County Profiles',
      category: 'HNA Data',
      format: 'JSON',
      provider: 'Census ACS / Internal',
      url: null,
      localFile: 'data/hna/summary/',
      lastUpdated: '2026-12-19',
      updateFrequency: 'Annual',
      maxAgeDays: 400,
      geoUnit: 'County',
      coverage: 'Colorado — 64 counties',
      features: 64,
      description: 'County-level Housing Needs Assessment profiles including demographic, economic, and housing metrics.',
      tags: ['hna', 'county', 'demographics'],
      apiEndpoint: null
    },
    // ── FRED Sub-series ──────────────────────────────────────────
    {
      id: 'fred-cpi',
      name: 'FRED — CPI (CPIAUCSL)',
      category: 'Economic',
      format: 'JSON (embedded)',
      provider: 'Federal Reserve',
      url: 'https://fred.stlouisfed.org/series/CPIAUCSL',
      localFile: 'data/fred-data.json',
      lastUpdated: '2026-12-26',
      updateFrequency: 'Monthly',
      maxAgeDays: 35,
      geoUnit: 'National',
      coverage: 'National',
      features: 154,
      description: 'Consumer Price Index for All Urban Consumers. Monthly series from 2014.',
      tags: ['fred', 'cpi', 'inflation'],
      apiEndpoint: 'https://api.stlouisfed.org/fred/series/observations?series_id=CPIAUCSL'
    },
    {
      id: 'fred-housing-cpi',
      name: 'FRED — Housing CPI (CUUR0000SAH1)',
      category: 'Economic',
      format: 'JSON (embedded)',
      provider: 'Federal Reserve',
      url: 'https://fred.stlouisfed.org/series/CUUR0000SAH1',
      localFile: 'data/fred-data.json',
      lastUpdated: '2026-12-26',
      updateFrequency: 'Monthly',
      maxAgeDays: 35,
      geoUnit: 'National',
      coverage: 'National',
      features: 154,
      description: 'CPI for Shelter component — tracks housing cost inflation nationally.',
      tags: ['fred', 'cpi', 'housing', 'shelter'],
      apiEndpoint: 'https://api.stlouisfed.org/fred/series/observations?series_id=CUUR0000SAH1'
    },
    {
      id: 'fred-unrate',
      name: 'FRED — Unemployment Rate (UNRATE)',
      category: 'Economic',
      format: 'JSON (embedded)',
      provider: 'Federal Reserve',
      url: 'https://fred.stlouisfed.org/series/UNRATE',
      localFile: 'data/fred-data.json',
      lastUpdated: '2026-12-26',
      updateFrequency: 'Monthly',
      maxAgeDays: 35,
      geoUnit: 'National',
      coverage: 'National',
      features: 154,
      description: 'National unemployment rate from BLS via FRED.',
      tags: ['fred', 'unemployment', 'labor'],
      apiEndpoint: 'https://api.stlouisfed.org/fred/series/observations?series_id=UNRATE'
    },
    {
      id: 'fred-mortgage30',
      name: 'FRED — 30-yr Mortgage Rate (MORTGAGE30US)',
      category: 'Economic',
      format: 'JSON (embedded)',
      provider: 'Federal Reserve / Freddie Mac',
      url: 'https://fred.stlouisfed.org/series/MORTGAGE30US',
      localFile: 'data/fred-data.json',
      lastUpdated: '2026-12-26',
      updateFrequency: 'Weekly',
      maxAgeDays: 14,
      geoUnit: 'National',
      coverage: 'National',
      features: 678,
      description: '30-year fixed mortgage rate from Freddie Mac Primary Mortgage Market Survey via FRED.',
      tags: ['fred', 'mortgage', 'interest-rate'],
      apiEndpoint: 'https://api.stlouisfed.org/fred/series/observations?series_id=MORTGAGE30US'
    },
    {
      id: 'fred-co-housing-permits',
      name: 'FRED — CO Housing Permits (COBPPRIV)',
      category: 'Economic',
      format: 'JSON (embedded)',
      provider: 'Federal Reserve / Census',
      url: 'https://fred.stlouisfed.org/series/COBPPRIV',
      localFile: 'data/fred-data.json',
      lastUpdated: '2026-12-26',
      updateFrequency: 'Monthly',
      maxAgeDays: 45,
      geoUnit: 'State',
      coverage: 'Colorado',
      features: 155,
      description: 'Colorado total private housing units authorized by building permits.',
      tags: ['fred', 'permits', 'housing-supply'],
      apiEndpoint: 'https://api.stlouisfed.org/fred/series/observations?series_id=COBPPRIV'
    },
    // ── CRA ─────────────────────────────────────────────────────
    {
      id: 'cra-expansion',
      name: 'CRA Expansion Analysis Data',
      category: 'CRA',
      format: 'JSON',
      provider: 'FFIEC / Internal',
      url: null,
      localFile: null,
      lastUpdated: null,
      maintenance: 'planned',
      updateFrequency: 'Not available',
      maxAgeDays: null,
      geoUnit: 'Census Tract',
      coverage: 'Unavailable — no committed local snapshot',
      features: null,
      featuresCountable: false,
      featuresUnavailableReason: 'No committed local snapshot is present, so no record count is available.',
      description: 'Planned CRA assessment-area analysis. No committed local snapshot is present, so this inventory entry has no record count.',
      tags: ['cra', 'lmi', 'community-development'],
      apiEndpoint: null
    },
    // ── Kalshi / Market Intelligence ────────────────────────────
    {
      id: 'kalshi-housing',
      name: 'Prediction-Market Housing Seed',
      category: 'Market Intelligence',
      format: 'JSON',
      provider: 'Kalshi',
      url: 'https://kalshi.com/',
      localFile: 'data/kalshi/prediction-market.json',
      lastUpdated: '2026-12-20',
      // Not a feed. fetch-kalshi.yml runs weekly but exits early with
      // "Kalshi credentials not configured", preserving this committed seed —
      // so it reported success while changing nothing for 183 days. Declaring
      // Daily/7d made a static illustrative file read as a live daily source.
      // 'Unknown' maps to a null window in data-freshness-monitor.js, which
      // surfaces as 'unknown' rather than a false 'current' or 'stale'.
      // Weekly, because .github/workflows/fetch-kalshi.yml runs `11 3 * * 0`.
      // This was 'Unknown' with no window, which is how a source with a live
      // refresher ended up in the same bucket as eleven datasets that do not
      // exist. The 14-day window is one missed Sunday, DERIVED from that cron
      // rather than picked — the earlier defect here was a default nobody had
      // chosen, not the act of declaring one from evidence.
      updateFrequency: 'Weekly',
      maxAgeDays: 14,
      geoUnit: 'National / Metro',
      coverage: 'National',
      features: 7,
      description: 'Four illustrative seed prediction-market items for housing indicators. This committed file is not a live Kalshi market feed.',
      tags: ['kalshi', 'prediction-markets', 'housing'],
      apiEndpoint: 'https://api.kalshi.com/trade-api/v2/markets'
    },
    // ── Compliance ──────────────────────────────────────────────
    {
      id: 'compliance-dashboard-data',
      name: 'Compliance Dashboard Metrics',
      category: 'Compliance',
      format: 'JSON',
      provider: 'CHFA / Internal',
      url: null,
      localFile: null,
      lastUpdated: null,
      maintenance: 'planned',
      updateFrequency: 'Not available',
      maxAgeDays: null,
      geoUnit: 'Project / Statewide',
      coverage: 'Unavailable — no committed local snapshot',
      features: null,
      featuresCountable: false,
      featuresUnavailableReason: 'No committed local snapshot is present, so no record count is available.',
      description: 'Planned LIHTC compliance metrics. No committed local snapshot is present, so this inventory entry has no record count.',
      tags: ['compliance', 'lihtc', 'chfa'],
      apiEndpoint: null
    },
    // ── Manifest ─────────────────────────────────────────────────
    {
      id: 'data-manifest',
      name: 'Data Manifest',
      category: 'System',
      format: 'JSON',
      provider: 'Internal (Generated)',
      url: null,
      localFile: 'data/manifest.json',
      lastUpdated: '2026-12-26',
      updateFrequency: 'On deploy',
      maxAgeDays: 30,
      geoUnit: 'N/A',
      coverage: 'All data files',
      features: 2024,
      description: 'Auto-generated manifest listing all data files with feature counts and timestamps.',
      tags: ['manifest', 'system', 'metadata'],
      apiEndpoint: null
    },
    // ── Housing Legislation ──────────────────────────────────────
    {
      id: 'housing-legislation-2026',
      name: 'Tax Credit Legislation Watchlist',
      category: 'Policy',
      format: 'JSON',
      provider: 'Colorado Legislature / Internal',
      url: 'https://leg.colorado.gov/',
      localFile: 'data/policy/tax-credit-legislation.json',
      lastUpdated: '2026-10-10',
      updateFrequency: 'Session-based',
      maxAgeDays: 180,
      geoUnit: 'Statewide',
      coverage: 'Federal and Colorado tax-credit policy watchlist',
      features: 17,
      description: '17 tax-credit legislation watchlist entries with status, source, and verification metadata.',
      tags: ['legislation', 'policy', 'colorado'],
      apiEndpoint: null
    },
    {
      id: 'policy-watch',
      name: 'Policy Watch (Housing News)',
      category: 'Policy',
      format: 'JSON',
      provider: 'CHFA / Internal curation',
      url: 'https://www.chfainfo.com/rental-housing/housing-credit/qualified-allocation-plan',
      localFile: 'data/policy/policy-watch.json',
      lastUpdated: '2026-12-02',
      updateFrequency: 'Manual, as checked',
      maxAgeDays: 90,
      geoUnit: 'Statewide',
      coverage: 'CHFA allocation-plan changes, ballot questions and housing roles; hand-curated',
      features: 22,
      description: '6 policy watch entries, each with a verification level and, for primary-checked entries, the exact source wording; topics not yet checked are listed as known gaps.',
      tags: ['policy', 'qap', 'chfa', 'colorado'],
      apiEndpoint: null
    },
    // ── Regional ────────────────────────────────────────────────
    {
      id: 'regional-overview',
      name: 'Regional Overview Data',
      category: 'Regional',
      format: 'JSON',
      provider: 'ACS / BLS / Internal',
      url: null,
      localFile: null,
      lastUpdated: null,
      maintenance: 'planned',
      updateFrequency: 'Not available',
      maxAgeDays: null,
      geoUnit: 'Region / Metro',
      coverage: 'Unavailable — no committed local snapshot',
      features: null,
      featuresCountable: false,
      featuresUnavailableReason: 'No committed local snapshot is present, so no record count is available.',
      description: 'Planned regional overview data. No committed local snapshot is present, so this inventory entry has no record count.',
      tags: ['regional', 'metro', 'overview'],
      apiEndpoint: null
    },
    // ── State Allocation ─────────────────────────────────────────
    {
      id: 'state-allocation-map',
      name: 'State LIHTC Allocation Map',
      category: 'LIHTC / Housing',
      format: 'JSON',
      provider: 'CHFA / HFA',
      url: null,
      localFile: null,
      lastUpdated: null,
      maintenance: 'planned',
      updateFrequency: 'Not available',
      maxAgeDays: null,
      geoUnit: 'Project',
      coverage: 'Unavailable — no committed local snapshot',
      features: null,
      featuresCountable: false,
      featuresUnavailableReason: 'No committed local snapshot is present, so no record count is available.',
      description: 'Planned state LIHTC allocation map. No committed local snapshot is present, so this inventory entry has no record count.',
      tags: ['chfa', 'allocation', 'lihtc'],
      apiEndpoint: null
    },
    // ── Zillow County ────────────────────────────────────────────
    {
      id: 'zillow-county-values',
      name: 'Zillow ZHVI — County Level',
      category: 'Market',
      format: 'JSON',
      provider: 'Zillow',
      url: 'https://www.zillow.com/research/data/',
      localFile: null,
      lastUpdated: null,
      maintenance: 'planned',
      updateFrequency: 'Not available',
      maxAgeDays: null,
      geoUnit: 'County',
      coverage: 'Unavailable — no committed local snapshot',
      features: null,
      featuresCountable: false,
      featuresUnavailableReason: 'No committed county-level Zillow snapshot is present, so no record count is available.',
      description: 'Planned county-level Zillow Home Value Index data. No committed county-level snapshot is present, so this inventory entry has no record count.',
      tags: ['zillow', 'zhvi', 'county', 'home-values'],
      apiEndpoint: null
    },

    // ── FEMA Flood Zones ─────────────────────────────────────────
    {
      id: 'fema-flood-co',
      name: 'FEMA National Flood Hazard Layer (NFHL) — Colorado',
      category: 'Risk / Environmental',
      format: 'GeoJSON',
      provider: 'FEMA',
      url: 'https://msc.fema.gov/portal/home',
      localFile: 'data/market/flood_zones_co.geojson',
      lastUpdated: '2026-12-01',
      updateFrequency: 'Ongoing (FIRM amendments)',
      maxAgeDays: 180,
      geoUnit: 'Parcel / Census tract',
      coverage: 'Colorado statewide',
      features: 24384,
      description: 'FEMA high-risk flood zones (the 1% annual chance floodplain: A, AE, AH, AO) from the National Flood Hazard Layer, statewide. Used for environmental constraint screening and the Data map flood layer.',
      tags: ['fema', 'flood', 'risk', 'environmental', 'gis'],
      apiEndpoint: 'https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer'
    },

    // ── EPA Cleanup / Brownfields ─────────────────────────────────
    {
      id: 'epa-cleanup-co',
      name: 'EPA Cleanup Sites — Colorado',
      category: 'Risk / Environmental',
      format: 'JSON',
      provider: 'EPA',
      url: 'https://www.epa.gov/cleanups/cleanups-my-community',
      localFile: 'data/environmental/epa-superfund-co.json',
      lastUpdated: '2026-11-28',
      updateFrequency: 'Quarterly',
      maxAgeDays: 120,
      geoUnit: 'Site',
      coverage: 'Colorado statewide',
      features: 1154,
      description: 'Statewide EPA environmental screening file containing 24 SEMS records and 1,130 ACRES brownfield records with usable coordinates.',
      tags: ['epa', 'brownfield', 'cleanup', 'superfund', 'risk', 'environmental'],
      apiEndpoint: 'https://enviro.epa.gov/enviro/ef_metadata_json.ef_get_facility_info'
    },

    // ── EPA Smart Location Database ───────────────────────────────
    {
      id: 'epa-smart-location',
      name: 'EPA Smart Location Database',
      category: 'Transportation / Access',
      format: 'GeoJSON / CSV',
      provider: 'EPA',
      url: 'https://www.epa.gov/smartgrowth/smart-location-mapping',
      localFile: null,
      lastUpdated: null,
      maintenance: 'planned',
      updateFrequency: 'Not available',
      maxAgeDays: null,
      geoUnit: 'Census block group',
      coverage: 'Unavailable — no committed local snapshot',
      features: null,
      featuresCountable: false,
      featuresUnavailableReason: 'No committed Colorado extract is present, so no record count is available.',
      description: 'Planned EPA Smart Location Database Colorado extract. No committed local snapshot is present, so this inventory entry has no record count.',
      tags: ['epa', 'smart-location', 'walkability', 'transit', 'accessibility', 'block-group'],
      apiEndpoint: null
    },

    // ── OpenStreetMap Amenities ───────────────────────────────────
    {
      id: 'osm-amenities',
      name: 'OpenStreetMap Amenities (Overpass API)',
      category: 'Market / GIS',
      format: 'GeoJSON (live query)',
      provider: 'OpenStreetMap / Overpass API',
      url: 'https://overpass-turbo.eu/',
      localFile: null,
      lastUpdated: null,
      updateFrequency: 'Real-time',
      maxAgeDays: 1,
      geoUnit: 'Point of Interest',
      coverage: 'Worldwide (queried per site)',
      features: null,
      featuresCountable: false,
      featuresUnavailableReason: 'Fetched on demand; no committed response is available for a stable record count.',
      description: 'Live Overpass API queries for nearby amenities (grocery, healthcare, transit stops, parks) within the PMA buffer. No committed response is available for a stable record count.',
      tags: ['osm', 'openstreetmap', 'amenities', 'poi', 'walkability'],
      apiEndpoint: 'https://overpass-api.de/api/interpreter'
    },

    // ── Opportunity Zones (HUD/Treasury) ─────────────────────────
    {
      id: 'hud-opportunity-zones',
      name: 'Opportunity Zones — Colorado',
      category: 'Policy / Tax Incentives',
      format: 'GeoJSON',
      provider: 'CDFI Fund / U.S. Treasury',
      url: 'https://www.cdfifund.gov/opportunity-zones',
      localFile: 'data/market/opportunity_zones_co.geojson',
      lastUpdated: '2026-07-18',
      updateFrequency: 'Static 2018 designation archive; OZ 2.0 designation rounds reviewed quarterly',
      maxAgeDays: 365,
      geoUnit: 'Census tract',
      coverage: 'Colorado — 126 designated OZ tracts',
      features: 126,
      description: 'Federally designated 2018 Opportunity Zone census tracts in Colorado. Used for tax incentive overlay in PMA scoring and site feasibility analysis; OZ 2.0 designation rounds are tracked separately as policy context.',
      tags: ['opportunity-zones', 'oz', 'tax-incentives', 'census-tract', 'hud', 'treasury'],
      apiEndpoint: null
    },
    {
      id: 'treasury-opportunity-zones-2027',
      name: 'Opportunity Zones — Colorado, 2027 round (tract list)',
      category: 'Policy / Tax Incentives',
      format: 'JSON',
      provider: 'U.S. Treasury / CDFI Fund',
      url: 'https://www.cdfifund.gov/opportunity-zones',
      localFile: 'data/market/opportunity_zones_co_2027.json',
      lastUpdated: '2026-11-10',
      updateFrequency: 'Once per decennial round (designated 2026-11-05; zones run 2027-01-01 to 2036-12-31)',
      maxAgeDays: 365,
      geoUnit: 'Census tract (number only, no boundaries)',
      coverage: 'Colorado — 91 designated tracts, 28 rural',
      features: 91,
      description: 'Treasury\'s final list of Colorado tracts for the 2027 Opportunity Zone round, with the rural flag and a county comparison with the 2018 zones. No geometry yet, so maps keep drawing the 2018 zones.',
      tags: ['opportunity-zones', 'oz', 'tax-incentives', 'census-tract', 'treasury'],
      apiEndpoint: null
    },

    // ── USGS National Hydrography Dataset ────────────────────────
    {
      id: 'usgs-nhd-co',
      name: 'USGS National Hydrography Dataset (NHD) — Colorado',
      category: 'Risk / Environmental',
      format: 'GeoJSON',
      provider: 'USGS',
      url: 'https://www.usgs.gov/national-hydrography/national-hydrography-dataset',
      localFile: null,
      lastUpdated: null,
      maintenance: 'planned',
      updateFrequency: 'Not available',
      maxAgeDays: null,
      geoUnit: 'Stream / Water body',
      coverage: 'Unavailable — no committed local snapshot',
      features: null,
      featuresCountable: false,
      featuresUnavailableReason: 'No committed USGS NHD snapshot is present, so no record count is available.',
      description: 'Planned USGS NHD Colorado extract. No committed local snapshot is present, so this inventory entry has no record count.',
      tags: ['usgs', 'nhd', 'hydrology', 'water', 'barriers', 'gis'],
      apiEndpoint: 'https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer'
    },

    // ── Transit stops (OpenStreetMap) ─────────────────────────────
    // Was labelled "NTD … FTA", but the file is an OpenStreetMap Overpass
    // extract (see its meta.source and scripts/amenities/build_osm_amenities.py).
    // It is incomplete outside the Front Range; #1937 replaces it with a
    // CDOT-first statewide file.
    {
      id: 'ntd-transit-co',
      name: 'Transit Stops — Colorado (OpenStreetMap)',
      category: 'Transportation / Access',
      format: 'GeoJSON',
      provider: 'OpenStreetMap contributors (Overpass API)',
      url: 'https://www.openstreetmap.org/',
      localFile: 'data/amenities/transit_stops_co.geojson',
      lastUpdated: '2026-04-07',
      // No workflow runs scripts/amenities/build_osm_amenities.py, so the
      // 180-day window measured a refresh nothing performs and showed this
      // input as stale. The statewide stop file built from it is weekly.
      maintenance: 'curated',
      maintenanceNote: 'Extracted by hand with scripts/amenities/build_osm_amenities.py. No workflow refreshes it, so it carries no cadence. It is one input to the weekly statewide stop file, which marks the OpenStreetMap-only stops as unconfirmed.',
      updateFrequency: 'Curated \u2014 no automated refresh',
      maxAgeDays: null,
      geoUnit: 'Stop',
      coverage: 'Colorado stops mapped in OpenStreetMap; sparse outside the Front Range',
      features: 7886,
      description: 'Transit stop points extracted from OpenStreetMap. No agency or schedule fields. An input to the statewide stop file (data/amenities/transit_stops_statewide_co.geojson), where stops CDOT and agency feeds lack are marked unconfirmed; the ½-mile TOD check and amenity access scoring read the statewide file. Transit routes come separately from agency GTFS feeds (data/market/transit_routes_co.geojson).',
      tags: ['transit', 'osm', 'bus', 'rail', 'transportation'],
      apiEndpoint: 'https://overpass-api.de/api/interpreter'
    },

    // ── Transit stops — statewide (CDOT first) ────────────────────
    {
      id: 'transit-stops-statewide-co',
      name: 'Transit Stops — Colorado Statewide (CDOT + agency feeds)',
      category: 'Transportation / Access',
      format: 'GeoJSON',
      provider: 'CDOT Statewide Transit Points; transit agency GTFS feeds; OpenStreetMap (unconfirmed)',
      url: 'https://data-cdot.opendata.arcgis.com/',
      localFile: 'data/amenities/transit_stops_statewide_co.geojson',
      lastUpdated: '2026-12-20',
      updateFrequency: 'Weekly',
      maxAgeDays: 16,
      geoUnit: 'Stop',
      coverage: 'All 64 Colorado counties; per-county counts in data/market/transit_stops_coverage_co.json',
      features: 14280,
      description: 'Every transit stop CDOT publishes, plus stops that only an agency GTFS feed publishes, plus OpenStreetMap stops neither confirms (marked unconfirmed). Each stop carries agency, source, county and a service type (fixed_route, demand_response or unknown, read from GTFS-Flex in the agency feeds). Both transit amenity scores count its confirmed public scheduled stops. Built by scripts/market/build_transit_stops_co.py (#1937).',
      tags: ['transit', 'cdot', 'gtfs', 'bus', 'rail', 'transportation'],
      apiEndpoint: 'https://services.arcgis.com/yzB9WM8W0BO3Ql7d/arcgis/rest/services/Statewide_Transit_Points/FeatureServer/0'
    },

    // ── Regrid Parcels API ────────────────────────────────────────
    {
      id: 'regrid-parcels',
      name: 'Parcel &amp; Zoning County Aggregates — Colorado (no data)',
      category: 'Market / GIS',
      format: 'JSON',
      // Built by scripts/market/fetch_parcel_data.py, which queries each
      // county assessor's own ArcGIS service. Regrid is a DIFFERENT
      // integration (REGRID_API_KEY → regrid-parcels-by-place.json) and has
      // never produced this file — its own meta says "County Assessor ArcGIS
      // FeatureServers (public)". Naming Regrid as the provider is what made
      // this look like a credential problem while triaging #1602.
      provider: 'County assessor ArcGIS services (public)',
      url: 'https://data.colorado.gov/',
      localFile: 'data/market/parcel_aggregates_co.json',
      lastUpdated: '2026-04-05',
      maintenance: 'unavailable',
      maintenanceNote: 'Regrid is a paid licensed source and access is deliberately not funded (#1612), so the parcel aggregates cannot be refreshed. The scheduled workflow skips the Regrid step and the committed cache carries availability "deferred" with null counts; no consumer renders it as current coverage. Reactivation needs REGRID_API_KEY plus the REGRID_ENABLED repository variable.',
      lastKnownGood: '2026-04-05',
      updateFrequency: 'Not available',
      maxAgeDays: null,
      geoUnit: 'County aggregate',
      coverage: 'No counties — every source endpoint currently fails',
      // Eight PLACEHOLDER records exist, every one empty: counties_successful
      // is 0 and each carries "fetch failed — check county ArcGIS endpoint".
      // Every commit in this file's history has total_parcels 0, so no parcel
      // has ever been counted here.
      //
      // `features` stays 8 because the drift gate defines it as the length of
      // the counted collection, and eight records genuinely exist — the count
      // is not the dishonest part. The name, coverage and description above
      // carry the fact that those records are empty, which is what a reader
      // on the Data Trust Center actually needs. test:parcel-source-honesty
      // keeps the two in step.
      features: 8,
      description: 'Currently carries NO parcel data. Eight county placeholder records exist, all empty: every county assessor endpoint fails, four of the original hostnames no longer resolve, and the four re-sourced in #1603 respond but reject the query because those parcel layers expose no zoning field. Tracked in #1602 — do not cite this source until coverage_pct rises above 0.',
      tags: ['regrid', 'parcels', 'zoning', 'land-use', 'gis'],
      apiEndpoint: 'https://app.regrid.com/api/v2/parcels/point'
    },
    // ── Sources behind downloadable tables ──────────────────────
    // Each of these feeds a downloadable table; the download's Sources
    // sheet reads this entry, so it is the single place a source is described.
    {
      id: 'novogradac-equity-pricing',
      name: 'Novogradac LIHTC Equity Pricing',
      category: 'LIHTC / Housing',
      format: 'JSON',
      provider: 'Novogradac & Company LLP',
      url: 'https://www.novoco.com/resource-centers/affordable-housing-tax-credits/lihtc-equity-pricing-trends',
      localFile: 'data/market/novogradac-equity-pricing.json',
      lastUpdated: '2026-06-30',
      maintenance: 'curated',
      maintenanceNote: 'Captured by hand from Novogradac’s published pricing pages, saved as PDF, because novoco.com refuses every scripted request. The equity-pricing watch workflow opens a reminder when a new quarter is due; until someone captures it, the figures stay at the last quarter recorded.',
      updateFrequency: 'Hand capture when the reminder fires',
      maxAgeDays: null,
      geoUnit: 'National / region / state',
      coverage: 'National 9% and 4% averages; medians for 6 regions and 10 states, including Colorado',
      features: 10,
      description: 'Tax-credit equity prices (cents per dollar of credit) used by Insights, the Tax Credit Equity Markets article and the Deal Calculator.',
      tags: ['lihtc', 'equity-pricing', 'novogradac', 'hand-captured'],
      apiEndpoint: null
    },
    {
      id: 'aamd-denver-vacancy',
      name: 'AAMD Metro Denver Vacancy & Rent',
      category: 'Market',
      format: 'JSON',
      provider: 'Apartment Association of Metro Denver (Apartment Insights)',
      url: 'https://www.aamdhq.org/',
      localFile: 'data/market/aamd-denver-vacancy.json',
      lastUpdated: '2026-06-30',
      maintenance: 'curated',
      maintenanceNote: 'Typed in by hand from AAMD’s quarterly executive-summary PDF; there is no dataset to fetch. The monthly market-rents workflow opens an issue when the next quarter’s PDF appears.',
      updateFrequency: 'Hand capture when a new report appears',
      maxAgeDays: null,
      geoUnit: 'Metro / County',
      coverage: 'Denver metro (Adams, Arapahoe, Boulder/Broomfield, Denver, Douglas, Jefferson)',
      features: 6,
      description: 'Stabilized apartment vacancy and average rent for metro Denver, read by Insights and the Colorado Deep Dive.',
      tags: ['vacancy', 'rents', 'aamd', 'hand-captured'],
      apiEndpoint: null
    },
    {
      id: 'chfa-apartment-survey-co',
      name: 'CHFA Colorado Statewide Apartment Survey (market-rate vacancy and rents)',
      category: 'Market',
      format: 'JSON',
      provider: 'Colorado Housing and Finance Authority / 1876 Analytics',
      url: 'https://www.chfainfo.com/rental-housing/colorado-statewide-apartment-survey',
      localFile: 'data/market/chfa_apartment_survey_co.json',
      lastUpdated: '2026-12-15',
      maintenance: 'curated',
      maintenanceNote: 'Built from CHFA’s quarterly PDF by scripts/market/build_chfa_apartment_survey.py; the PDF is fetched by hand from CHFA’s page (about 15 February, May, August and November).',
      updateFrequency: 'Hand capture when CHFA posts a new report',
      maxAgeDays: null,
      geoUnit: 'Survey market area',
      coverage: '18 Colorado market areas outside the seven-county Denver/Boulder metro',
      features: 18,
      description: 'Vacancy, average and median asking rent (before concessions; utilities not tracked) and units surveyed at stabilized market-rate apartments in each of the survey’s 18 market areas, with eight quarters of vacancy and CHFA’s count of tax credit homes in each area. Market-rate only: the survey leaves out affordable, age-restricted and employee housing. The market area tool shows it, dated, beside CHFA’s capture rate.',
      tags: ['vacancy', 'rents', 'chfa', 'market-rate', 'hand-captured'],
      apiEndpoint: null
    },
    {
      id: 'tract-outdoors-co',
      name: 'Trails, public land open to the public, and parks, by tract (COTREX, USGS PAD-US 4.1, OpenStreetMap)',
      category: 'Market',
      format: 'JSON',
      provider: 'Colorado Parks and Wildlife and partners (COTREX, state basemap service); U.S. Geological Survey (PAD-US 4.1); OpenStreetMap contributors',
      url: 'https://gis.colorado.gov/public/rest/services/OIT/Colorado_State_Basemap/MapServer/40',
      localFile: 'data/market/tract_outdoors_co.json',
      lastUpdated: '2026-12-24',
      maintenance: 'curated',
      maintenanceNote: 'Built by scripts/market/build_tract_outdoors_co.py (needs shapely and pyproj); rebuild by hand when COTREX or PAD-US publishes a new version.',
      updateFrequency: 'Rebuilt by hand when COTREX or PAD-US publishes a new version',
      maxAgeDays: null,
      geoUnit: 'Census tract',
      coverage: 'Colorado',
      features: 1447,
      description: 'Trail miles (COTREX trails only, roads left out) clipped to each tract, acres of open-access public land (PAD-US 4.1, overlaps merged), and OpenStreetMap park points. The Market check sums them over a market area as context for what draws people; never a score input.',
      tags: ['trails', 'open-space', 'parks', 'amenities', 'market-check'],
      apiEndpoint: null
    },
    {
      id: 'acs-tract-renter-income-co',
      name: 'Renter households by household income, by tract (ACS B25118)',
      category: 'Market',
      format: 'JSON',
      provider: 'U.S. Census Bureau, American Community Survey 2020–2024 5-year',
      url: 'https://www2.census.gov/programs-surveys/acs/summary_file/2024/table-based-SF/data/5YRData/acsdt5y2024-b25118.dat',
      localFile: 'data/market/acs_tract_renter_income_co.json',
      lastUpdated: '2026-12-15',
      maintenance: 'curated',
      maintenanceNote: 'Built by scripts/market/build_acs_tract_renter_income.py from the Census table-based summary file; rebuild when the next 5-year release is out.',
      updateFrequency: 'Rebuilt by hand when the Census publishes the next ACS 5-year release',
      maxAgeDays: null,
      geoUnit: 'Census tract',
      coverage: 'Colorado',
      features: 1447,
      description: 'Renter households in each Census income range (2024 dollars), with margins. The Market check sets them against CHFA’s 2026 limits for a second qualified-renter count, shown beside the count from HUD CHAS 2019–2023.',
      tags: ['acs', 'renters', 'income', 'capture-rate'],
      apiEndpoint: null
    },
    {
      id: 'chfa-planned-tax-credit-co',
      name: 'Tax credit homes awarded or in CHFA’s 4% pipeline, not yet on CHFA’s property list',
      category: 'Market',
      format: 'JSON',
      provider: 'Colorado Housing and Finance Authority (award reports, Applicant Reports, rolling federal 4% list)',
      url: 'https://www.chfainfo.com/rental-housing/housing-credit/awards',
      localFile: 'data/market/chfa_planned_tax_credit_co.json',
      lastUpdated: '2026-12-15',
      maintenance: 'curated',
      maintenanceNote: 'Built by scripts/market/build_planned_tax_credit_homes.py from data/jurisdiction-briefs/_lihtc-applications.json and CHFA’s property list; addresses placed by the U.S. Census Bureau Geocoder. Rebuild after the applications file refreshes.',
      updateFrequency: 'After each CHFA award round or rolling 4% list update',
      maxAgeDays: null,
      geoUnit: 'Property (census tract)',
      coverage: 'Colorado',
      features: 39,
      description: 'Projects CHFA has awarded 9% or 4% credits in the last three award years, or holds a 4% letter of intent or application for, that its property list does not show yet. Each says whether it is new construction, who it is for, its tract, and why it is not counted when it is not. The Market check counts the new family ones as comparable homes in CHFA’s rate.',
      tags: ['lihtc', 'chfa', 'pipeline', 'capture-rate'],
      apiEndpoint: null
    },
    {
      id: 'affordable-vacancy-reports-co',
      name: 'Tax credit and income-restricted apartment vacancy reports, Colorado',
      category: 'Market',
      format: 'JSON',
      provider: 'Apartment Insights; CoStar via The Denver Post',
      url: 'https://www.chfainfo.com/getattachment/bc21037b-cd22-41e6-814c-5b0b8222b1f5/Scott-Rathbun-Slides.pdf',
      localFile: 'data/market/affordable_vacancy_reports_co.json',
      lastUpdated: '2026-12-03',
      maintenance: 'curated',
      maintenanceNote: 'Typed in by hand from each report; each figure keeps its quarter, report date and link.',
      updateFrequency: 'Hand capture when a new report appears',
      maxAgeDays: null,
      geoUnit: 'Metro / County',
      coverage: 'Metro Denver, the City and County of Denver and Colorado Springs',
      features: 4,
      description: 'Published vacancy rates at tax credit and other income-restricted apartments, each with its quarter, report date and source. No public report gives these for every Colorado market area; the market area tool shows the ones that cover a site, beside CHFA’s capture rate.',
      tags: ['vacancy', 'lihtc', 'affordable', 'hand-captured'],
      apiEndpoint: null
    },
    {
      id: 'chfa-income-rent-limits',
      name: 'CHFA Income and Rent Limits (2026)',
      category: 'Affordability',
      format: 'JSON',
      provider: 'Colorado Housing and Finance Authority (CHFA)',
      url: 'https://www.chfainfo.com/getattachment/620a2abf-e2d3-44a6-868b-4318906acc3e/2026-Rent-and-income-limits.pdf',
      localFile: 'data/chfa-income-rent-limits-2026.json',
      lastUpdated: '2026-06-14',
      maintenance: 'curated',
      maintenanceNote: 'Transcribed from CHFA’s published rent and income limit PDF (effective 2026-05-01). CHFA publishes no dataset, so a new year’s limits are added by hand when CHFA releases them.',
      updateFrequency: 'Once per program year, by hand',
      maxAgeDays: null,
      geoUnit: 'County',
      coverage: 'All 64 Colorado counties, 20% to 160% AMI',
      features: 64,
      description: 'Maximum household income by size and maximum gross rent by bedroom count for each AMI tier, as CHFA publishes them for tax-credit properties.',
      tags: ['ami', 'income-limits', 'rent-limits', 'chfa'],
      apiEndpoint: null
    },
    {
      id: 'funding-vs-need',
      name: 'Funding vs Need (derived)',
      category: 'LIHTC / Housing',
      format: 'JSON',
      provider: 'COHO Analytics, from CHFA and DOLA Prop 123 award reports, CHFA\'s tax credit property list, and HUD CHAS need',
      url: null,
      localFile: 'data/derived/funding-vs-need.json',
      lastUpdated: '2026-12-24',
      updateFrequency: 'Weekly (award PDFs parsed weekly, then the derived chain rebuilds it)',
      maxAgeDays: 21,
      geoUnit: 'County',
      coverage: 'All 64 Colorado counties, awards 2016 to 2026',
      features: 64,
      description: 'Joins tax-credit and Prop 123 awards parsed from published award PDFs to each county’s ≤30% AMI housing gap, vacancy and permits. 4% bond deals CHFA awards outside its rounds are added from CHFA\'s tax credit property list (data/chfa-lihtc.json), matched so no deal is counted twice; the list adds recent bond deals late.',
      tags: ['lihtc', 'prop123', 'funding', 'need', 'derived'],
      apiEndpoint: null
    },
    {
      id: 'market-direction',
      name: 'Housing Market Direction (derived)',
      category: 'Rental market check',
      format: 'JSON',
      provider: 'COHO Analytics, from DOLA, Census BPS and LEHD, FHFA, Zillow, HUD and CHFA',
      url: null,
      localFile: 'data/market/market-direction.json',
      lastUpdated: '2026-12-24',
      updateFrequency: 'When any input refreshes (the derived chain rebuilds it)',
      maxAgeDays: 45,
      geoUnit: 'County and place',
      coverage: 'All 64 Colorado counties and 482 towns and CDPs',
      features: 546,
      description: 'A market call for every county and town (emerging, steady, softening, falling demand, second-home shift or not enough data) with the household population, jobs, permit, price and rent readings behind it, this year\u2019s permits to date, and the tax-credit rent edge.',
      tags: ['market', 'permits', 'prices', 'rents', 'population', 'derived'],
      apiEndpoint: null
    },
    {
      id: 'market-types',
      name: 'Market Types and Strategy Menu (derived)',
      category: 'Rental market check',
      format: 'JSON',
      provider: 'COHO Analytics, from the market direction calls, ACS seasonal homes, LEHD commuting and the cited program records',
      url: null,
      localFile: 'data/market/market-types.json',
      lastUpdated: '2026-12-24',
      updateFrequency: 'When market direction rebuilds (the derived chain rebuilds it)',
      maxAgeDays: 45,
      geoUnit: 'County and place',
      coverage: 'All 64 Colorado counties and 482 towns and CDPs',
      features: 546,
      description: 'A market type for every county and town (resort and second-home, job centre, fast-growing, softening or shrinking, steady), from written rules, with the Colorado programs and local tools that tend to fit each type, the local funds already in place, and how stable each type is to the ACS margin of error.',
      tags: ['market', 'policy', 'strategy', 'derived'],
      apiEndpoint: null
    },
    {
      id: 'development-activity',
      name: 'Affordable Development Activity Ledger (derived)',
      category: 'LIHTC / Housing',
      format: 'JSON',
      provider: 'COHO Analytics, from CHFA, OEDIT and DOLA Division of Housing records',
      url: null,
      localFile: 'data/market/development-activity.json',
      lastUpdated: '2026-12-20',
      updateFrequency: 'When an award or applicant report is parsed (the derived chain rebuilds it)',
      maxAgeDays: 45,
      geoUnit: 'Project',
      coverage: 'Affordable projects a state agency recorded from 2016 on',
      features: 801,
      description: 'One record per affordable-housing project: its furthest stage (letter of intent, applied, funded, land funded, under construction or not funded), homes, and every agency record behind it with a link to the published report. Sponsor and contact fields are not copied.',
      tags: ['lihtc', 'prop123', 'pipeline', 'development', 'derived'],
      apiEndpoint: null
    },
    {
      id: 'lihtc-state-allocations',
      name: 'LIHTC Allocations by State (2026)',
      category: 'LIHTC / Housing',
      format: 'JSON',
      provider: 'Novogradac (federal LIHTC information by state)',
      url: 'https://www.novoco.com/resource-centers/affordable-housing-tax-credits/2026-federal-lihtc-information-by-state',
      localFile: 'data/allocations.json',
      lastUpdated: '2026-10-20',
      maintenance: 'curated',
      maintenanceNote: 'Compiled by hand from Novogradac’s 2026 state-by-state LIHTC figures; no workflow refreshes it. The source notes that some states were estimated pending official confirmation. The allocations page draws the 2026 rows from js/state-allocations-2026.js, which holds the same figures as this file.',
      updateFrequency: 'Once per allocation year, by hand',
      maxAgeDays: null,
      geoUnit: 'State',
      coverage: '50 states and the District of Columbia',
      features: 51,
      description: 'Annual 9% tax-credit authority, population and per-capita allocation for each state.',
      tags: ['lihtc', 'allocations', 'national'],
      apiEndpoint: null
    },
    {
      id: 'lihtc-state-allocations-historical',
      name: 'LIHTC Allocations by State (2010–2023)',
      category: 'LIHTC / Housing',
      format: 'JavaScript',
      provider: 'HUD LIHTC Database, IRS Section 42 per-capita floor and Novogradac annual summaries',
      url: 'https://lihtc.huduser.gov/',
      localFile: null,
      lastUpdated: '2026-03-14',
      maintenance: 'curated',
      maintenanceNote: 'Compiled by hand in js/state-allocations-historical.js; no workflow refreshes it. Colorado uses confirmed CHFA/HUD figures; other states are estimated as the IRS per-capita floor times 2020 Census population.',
      updateFrequency: 'Fixed historical series, edited by hand',
      maxAgeDays: null,
      geoUnit: 'State',
      coverage: '50 states and the District of Columbia, 2010 to 2023',
      features: null,
      featuresCountable: false,
      featuresUnavailableReason: 'The series is a script, not a data file, so no record count is available.',
      description: 'Approximate 9% tax-credit allocation authority by state and year, for trend and scale. Allocation authority is not units placed in service. The series is a script, not a data file, so no record count is available.',
      tags: ['lihtc', 'allocations', 'national', 'historical'],
      apiEndpoint: null
    },
    {
      id: 'hud-chas-co',
      name: 'HUD CHAS Cost Burden by County (2019–2023)',
      category: 'HNA Data',
      format: 'JSON',
      provider: 'HUD Comprehensive Housing Affordability Strategy (CHAS)',
      url: 'https://www.huduser.gov/portal/datasets/cp.html',
      localFile: 'data/hna/chas_affordability_gap.json',
      lastUpdated: '2026-12-10',
      maintenance: 'curated',
      maintenanceNote: 'HUD answers automated downloads with an empty bot challenge, so CHAS is refreshed by hand (docs/runbooks/chas-manual-refresh.md). A weekly vintage watch opens a tracker when it cannot confirm the release is current.',
      updateFrequency: 'When HUD publishes a new CHAS release, refreshed by hand',
      maxAgeDays: null,
      geoUnit: 'County',
      coverage: 'All 64 Colorado counties; place figures are apportioned from tract CHAS into data/hna/place-chas.json',
      features: 64,
      description: 'Renter and owner households by AMI tier and the share paying 30% or more, and 50% or more, of income on housing.',
      tags: ['hna', 'chas', 'cost-burden', 'ami'],
      apiEndpoint: null
    },
    {
      id: 'hna-ranking-index',
      name: 'HNA Ranking Index (all Colorado jurisdictions)',
      category: 'HNA Data',
      format: 'JSON',
      provider: 'COHO Analytics, from ACS, DOLA, HUD CHAS, LEHD LODES and other public sources',
      url: null,
      localFile: 'data/hna/ranking-index.json',
      lastUpdated: '2026-12-24',
      updateFrequency: 'Weekly (rebuilt by the Saturday HNA data build)',
      maxAgeDays: 21,
      geoUnit: 'County / Place / CDP',
      coverage: '64 counties, 272 places and 210 census-designated places',
      features: 546,
      description: 'One record per jurisdiction with the numeric metrics the Housing Needs Assessment pages and their downloads report, and the need and opportunity scores built from them.',
      tags: ['hna', 'ranking', 'derived'],
      apiEndpoint: null
    },
    {
      id: 'affordable-housing-properties',
      name: 'Affordable Housing Properties (combined)',
      category: 'LIHTC / Housing',
      format: 'JSON',
      provider: 'COHO Analytics, from CHFA LIHTC and Preservation, HUD Multifamily Assisted, HUD Public Housing, USDA Rural Development (Sections 515 and 514) and a local PHA roster',
      url: null,
      localFile: 'data/affordable-housing/properties.json',
      lastUpdated: '2026-12-20',
      updateFrequency: 'Weekly (rebuilt by the Sunday CHFA LIHTC fetch)',
      maxAgeDays: 21,
      geoUnit: 'Point',
      coverage: 'Colorado statewide; records deduplicated across the five sources',
      features: 1896,
      description: 'Existing income-restricted and assisted rental properties, used for the PMA count of affordable supply near a site. Prop 123 awards without tax credits are not yet included.',
      tags: ['affordable-housing', 'lihtc', 'hud', 'usda', 'supply'],
      apiEndpoint: null
    },
    {
      id: 'nces-schools-co',
      name: 'School Locations CO (NCES)',
      category: 'GIS / Amenities',
      format: 'GeoJSON',
      provider: 'NCES Common Core of Data, School Locations 2021-22',
      url: 'https://nces.ed.gov/programs/edge/Geographic/SchoolLocations',
      localFile: 'data/market/schools_co.geojson',
      lastUpdated: '2026-12-20',
      updateFrequency: 'Weekly (rebuilt by the Sunday parcel and zoning fetch)',
      maxAgeDays: 21,
      geoUnit: 'Point',
      coverage: 'Colorado statewide, 1,941 schools',
      features: 1941,
      description: 'Public school locations used for the PMA nearest-school distance. The NCES vintage is 2021-22.',
      tags: ['amenities', 'schools', 'nces', 'market-analysis'],
      apiEndpoint: null
    },
    {
      id: 'amenities-parks-co',
      name: 'Parks CO',
      category: 'GIS / Amenities',
      format: 'GeoJSON',
      provider: 'Internal / OSM',
      url: null,
      localFile: 'data/amenities/parks_co.geojson',
      lastUpdated: '2026-04-07',
      updateFrequency: 'Annual',
      maxAgeDays: 400,
      geoUnit: 'Point',
      coverage: 'Colorado statewide',
      features: 3267,
      description: 'Park locations in Colorado for the PMA nearest-park distance. Derived from OpenStreetMap.',
      tags: ['amenities', 'parks', 'gis'],
      apiEndpoint: null
    },
    {
      id: 'co-ami-gap-county',
      name: 'AMI Gap by County (rental supply vs households)',
      category: 'Affordability',
      format: 'JSON',
      provider: 'COHO Analytics, from Census ACS and HUD income limits',
      url: null,
      localFile: 'data/co_ami_gap_by_county.json',
      lastUpdated: '2026-10-31',
      updateFrequency: 'Weekly (HNA data build)',
      maxAgeDays: 95,
      geoUnit: 'County',
      coverage: 'All 64 Colorado counties and statewide',
      features: 64,
      description: 'Renter households and rental homes priced affordable at each AMI band, the gap between them and the coverage ratio. ACS 2020–2024 5-year; HUD FY2026 income limits.',
      tags: ['ami', 'gap', 'acs', 'affordability'],
      apiEndpoint: null
    },
    {
      id: 'hmda-co',
      name: 'HMDA Mortgage Lending by County',
      category: 'Market',
      format: 'JSON',
      provider: 'CFPB HMDA Data Browser API',
      url: 'https://ffiec.cfpb.gov/data-browser/',
      localFile: 'data/hmda/co-county-aggregates.json',
      lastUpdated: '2026-12-05',
      updateFrequency: 'Annual (new HMDA year each spring; fetch workflow re-runs)',
      maxAgeDays: 400,
      geoUnit: 'County',
      coverage: 'All 64 Colorado counties, 2018 to 2024',
      features: 64,
      description: 'Mortgage originations, loan volume, denial rates and multifamily loans by county.',
      tags: ['hmda', 'mortgage', 'credit', 'cfpb'],
      apiEndpoint: 'https://ffiec.cfpb.gov/v2/data-browser-api/view/aggregations'
    },
    {
      id: 'home-value-cascade',
      name: 'Median Home Value Cascade',
      category: 'Market',
      format: 'JSON',
      provider: 'COHO Analytics, from Zillow ZHVI, Census ACS DP04 and FHFA county HPI',
      url: null,
      localFile: 'data/hna/home-value-cascade.json',
      lastUpdated: '2026-12-01',
      updateFrequency: 'Monthly (rebuilt with each CAR and Zillow refresh)',
      maxAgeDays: 45,
      geoUnit: 'Place / County',
      coverage: 'All 64 counties and 482 places',
      features: 546,
      description: 'One median home value per geography, taking Zillow ZHVI where it exists, then an FHFA-anchored ACS value, then raw ACS, with the source and as-of date recorded for each.',
      tags: ['home-value', 'zhvi', 'acs', 'fhfa'],
      apiEndpoint: null
    },
    {
      id: 'acs-b25119-tenure-income',
      name: 'Median Household Income by Tenure (ACS B25119)',
      category: 'Demographics',
      format: 'JSON',
      provider: 'U.S. Census Bureau, American Community Survey 5-year',
      url: 'https://data.census.gov/table/ACSDT5Y2024.B25119',
      localFile: 'data/hna/tenure-income.json',
      lastUpdated: '2026-11-17',
      updateFrequency: 'Annual (each ACS 5-year release)',
      maxAgeDays: 400,
      geoUnit: 'State / County / Place',
      coverage: 'Colorado, all 64 counties and 482 places',
      features: 547,
      description: 'Median income of owner households and of renter households, with margins of error. Used for the owner gap: the income it takes to buy the typical home against what renters and owners earn. Built by scripts/hna/fetch_tenure_income.py.',
      tags: ['income', 'tenure', 'acs', 'owners', 'renters'],
      apiEndpoint: 'https://api.census.gov/data/2024/acs/acs5'
    }
  ];

  // ── Public API ───────────────────────────────────────────────────
  window.DataSourceInventory = {

    /** All source definitions with computed status/freshness */
    getSources: function () {
      return SOURCES.map(function (s) {
        return Object.assign({}, s, {
          status: computeStatus(s),
          freshnessScore: freshnessScore(s),
          daysSinceUpdate: daysSince(s.lastUpdated)
        });
      });
    },

    /** Sources grouped by category */
    getByCategory: function () {
      var map = {};
      this.getSources().forEach(function (s) {
        if (!map[s.category]) map[s.category] = [];
        map[s.category].push(s);
      });
      return map;
    },

    /** Summary statistics */
    getStats: function () {
      var sources = this.getSources();
      var counts = { current: 0, aging: 0, stale: 0, unknown: 0 };
      sources.forEach(function (s) { counts[s.status] = (counts[s.status] || 0) + 1; });
      var withScore = sources.filter(function (s) { return s.freshnessScore !== null; });
      var avgFreshness = withScore.length
        ? Math.round(withScore.reduce(function (a, s) { return a + s.freshnessScore; }, 0) / withScore.length)
        : null;
      return {
        total: sources.length,
        counts: counts,
        avgFreshness: avgFreshness,
        categories: Object.keys(this.getByCategory()).length
      };
    },

    /** Maintenance modes, shared with js/data-freshness-monitor.js so the
        two status producers cannot drift apart on what a mode means. */
    MAINTENANCE_MODES: MAINTENANCE_MODES,

    /** Sources with API endpoints (checkable) */
    getApiSources: function () {
      return this.getSources().filter(function (s) { return !!s.apiEndpoint; });
    },

    /** Sources due for update within N days */
    getDueSoon: function (days) {
      days = days || 30;
      var now = Date.now();
      return this.getSources().filter(function (s) {
        if (!s.lastUpdated || !s.maxAgeDays) return false;
        var updated = new Date(s.lastUpdated).getTime();
        var nextDue = updated + s.maxAgeDays * MS_PER_DAY;
        return nextDue > now && nextDue <= now + days * MS_PER_DAY;
      }).sort(function (a, b) {
        return new Date(a.lastUpdated).getTime() - new Date(b.lastUpdated).getTime();
      });
    },

    /** Build CSV export string */
    toCSV: function () {
      var sources = this.getSources();
      var headers = ['id', 'name', 'category', 'format', 'provider', 'lastUpdated',
                     'updateFrequency', 'status', 'freshnessScore', 'geoUnit', 'coverage', 'features'];
      var rows = [headers.join(',')];
      sources.forEach(function (s) {
        rows.push(headers.map(function (h) {
          var v = s[h];
          if (v === null || v === undefined) return '';
          return '"' + String(v).replace(/"/g, '""') + '"';
        }).join(','));
      });
      return rows.join('\n');
    }
  };

})();
