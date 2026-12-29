/**
 * hna-utils.js
 * Responsibility: Pure helpers, constants, formatting, and calculation utilities.
 * Dependencies: window.__HNA_GEO_CONFIG, window.APP_CONFIG
 * Exposes: window.HNAUtils
 */
(function () {
  'use strict';

  const STATE_FIPS_CO = '08';

  // fetchWithTimeout is provided globally by js/fetch-helper.js (window.fetchWithTimeout).
  // Alias it locally so in-file calls work without modification.

  // ACS 5-year release cadence: vintage Y is released ~December of year Y+1.
  // As of 2026-04 Census has published through 2024; 2025 (covering 2021-2025)
  // typically ships in Dec 2026. Probing 2025 first generates a 404 on every
  // page load that's visible in Chrome's network panel even when downstream
  // fallback succeeds — kept 2024 as primary and slowly accept 2025 back
  // in once Census publishes it.
  const ACS_VINTAGES = [2024, 2023, 2022, 2021];
  // Keep named constants so existing checks and references still work.
  const ACS_YEAR_PRIMARY  = ACS_VINTAGES[0];
  const ACS_YEAR_FALLBACK = ACS_VINTAGES[1];
  const DEBUG_HNA = new URLSearchParams(location.search).has('debug');


  function redactKey(url){
    return url.replace(/([?&]key=)[^&]*/g, '$1REDACTED');
  }


  const DEFAULTS = {
    geoType: 'state',
    // State of Colorado
    geoId: '08',
  };

  // The mortgage rate is not set here. It is the one dated Freddie Mac PMMS
  // weekly rate in js/hna/ownership-finance.js (MORTGAGE_RATE), which the HNA
  // pages load before this file, so the headline card, the narrative and the
  // ownership-need screen all quote the same rate and week. Without the
  // engine the rate is null and income-needed figures are withheld, never
  // computed at a guessed rate.
  const MORTGAGE_RATE = (typeof window !== 'undefined' && window.OwnershipFinance && window.OwnershipFinance.MORTGAGE_RATE) || null;
  const AFFORD = {
    // Mortgage assumptions (transparent, not "the truth")
    rateAnnual: MORTGAGE_RATE ? MORTGAGE_RATE.rateAnnual : null,
    rateWeek: MORTGAGE_RATE ? MORTGAGE_RATE.week : null,
    rateSource: MORTGAGE_RATE ? MORTGAGE_RATE.source : null,
    termYears: 30,
    downPaymentPct: 0.10,
    // Colorado's measured owner costs (data/hna/county-owner-costs.json state row), the same as
    // OwnershipFinance's defaults; opts.countyFips in computeIncomeNeeded uses the county's own.
    propertyTaxPctAnnual: 0.00482,
    insurancePctAnnual: 0.00683,
    pmiPctAnnual: 0.005,
    // underwriting rule-of-thumb
    paymentToIncome: 0.30,
  };

  const FEATURED = [
    // Counties
    { type: 'county', geoid: '08031', label: 'Denver County' },
    { type: 'county', geoid: '08041', label: 'El Paso County' },
    { type: 'county', geoid: '08069', label: 'Larimer County' },
    { type: 'county', geoid: '08013', label: 'Boulder County' },
    { type: 'county', geoid: '08077', label: 'Mesa County' },
    { type: 'county', geoid: '08101', label: 'Pueblo County' },
    { type: 'county', geoid: '08097', label: 'Pitkin County' },
    { type: 'county', geoid: '08117', label: 'Summit County' },
    // Municipalities
    { type: 'place', geoid: '0820000', label: 'Denver (city)',           containingCounty: '08031' },
    { type: 'place', geoid: '0816000', label: 'Colorado Springs (city)', containingCounty: '08041' },
    { type: 'place', geoid: '0827425', label: 'Fort Collins (city)',     containingCounty: '08069' },
    { type: 'place', geoid: '0807850', label: 'Boulder (city)',          containingCounty: '08013' },
    { type: 'place', geoid: '0831660', label: 'Grand Junction (city)',   containingCounty: '08077' },
    { type: 'place', geoid: '0862000', label: 'Pueblo (city)',           containingCounty: '08101' },
    { type: 'place', geoid: '0830780', label: 'Glenwood Springs (city)', containingCounty: '08045' },
    { type: 'place', geoid: '0873825', label: 'Steamboat Springs (city)', containingCounty: '08107' },
    { type: 'place', geoid: '0822035', label: 'Durango (city)',          containingCounty: '08067' },
    // CDPs
    { type: 'cdp',   geoid: '0836410', label: 'Highlands Ranch (CDP)',  containingCounty: '08035' },
    { type: 'cdp',   geoid: '0815165', label: 'Clifton (CDP)',          containingCounty: '08077' },
  ];

  // Cached resource files (curated for featured geos; can be expanded by ETL)

  // F171 — DATA_VERSION cache-buster: appended to data URLs so a fresh
  // deploy (deploy.yml regenerates js/config.js with today's UTC date)
  // forces a new fetch even if the browser cached yesterday's JSON. Falls
  // back to no suffix if APP_CONFIG isn't loaded yet (early boot).
  const _dataVer = () => {
    try {
      const v = (window.APP_CONFIG && window.APP_CONFIG.DATA_VERSION) || '';
      return v ? ('?v=' + encodeURIComponent(v)) : '';
    } catch (_) { return ''; }
  };

  const PATHS = {
    geoConfig: 'data/hna/geo-config.json',
    localResources: 'data/hna/local-resources.json',
    summary: (geoid) => `data/hna/summary/${geoid}.json` + _dataVer(),
    lehd: (geoid) => `data/hna/lehd/${geoid}.json` + _dataVer(),
    dolaSya: (countyFips5) => `data/hna/dola_sya/${countyFips5}.json`,
    projections: (countyFips5) => `data/hna/projections/${countyFips5}.json`,
    scenarioBaseline: (countyFips5) => `data/hna/scenario-baseline/${countyFips5}.json`,
    placeProjections: 'data/hna/projections/places.json',
    derived: 'data/hna/derived/geo-derived.json',
    acsDebugLog: 'data/hna/acs_debug_log.txt',
    lihtc: (countyFips5) => `data/hna/lihtc/${countyFips5}.json`,
    chasCostBurden: 'data/hna/chas_affordability_gap.json',
    permits: 'data/hna/permits.json',
    blsEconIndicators: 'data/co-county-economic-indicators.json',
    acsAmiGap: 'data/co_ami_gap_by_county.json',
  };

  const SOURCES = {
    tigerweb: 'https://www.census.gov/data/developers/data-sets/TIGERweb-map-service.html',
    acsProfile: 'https://api.census.gov/data/2023/acs/acs1/profile/groups.html',
    acsS0801: 'https://api.census.gov/data/2023/acs/acs1/subject/groups/S0801.html',
    lodesRoot: 'https://lehd.ces.census.gov/data/lodes/LODES8/',
    lodesTech: 'https://lehd.ces.census.gov/doc/help/onthemap/LODESTechDoc.pdf',
    sdoDownloads: 'https://demography.dola.colorado.gov/assets/html/sdodata.html',
    sdoPopulation: 'https://demography.dola.colorado.gov/assets/html/population.html',
    prop123Commitments: 'https://cdola.colorado.gov/commitment-filings',
    lihtcDb: 'https://lihtc.huduser.gov/',
    hudQct: 'https://www.huduser.gov/portal/datasets/qct.html',
    hudDda: 'https://www.huduser.gov/portal/datasets/qct.html',
    chfaLihtcQuery: 'https://services.arcgis.com/VTyQ9soqVukalItT/arcgis/rest/services/LIHTC/FeatureServer/0',
    hudLihtcQuery: 'https://services.arcgis.com/VTyQ9soqVukalItT/arcgis/rest/services/LIHTC_Properties/FeatureServer/0',
    hudQctQuery: 'https://services.arcgis.com/VTyQ9soqVukalItT/arcgis/rest/services/Qualified_Census_Tracts_2026/FeatureServer/0', // year kept equal to data/qct-colorado.json by scripts/sync-hud-vintage-labels.mjs
    hudDdaQuery: 'https://services.arcgis.com/VTyQ9soqVukalItT/arcgis/rest/services/Difficult_Development_Areas_2026/FeatureServer/0', // year kept equal to data/dda-colorado.json by scripts/sync-hud-vintage-labels.mjs
  };

  // GitHub Pages backup base URL — used as a third-tier fallback when both live APIs and
  // local /data/ files are unavailable. Files are updated by the CI workflow on each
  // successful run of scripts/fetch-chfa-lihtc.js (and equivalent scripts).
  const GITHUB_PAGES_BASE = 'https://pggllc.github.io/Housing-Analytics';

  // No embedded LIHTC fallback. LIHTC_FALLBACK_CO used to hold 73
  // "representative projects; source: HUD LIHTC database" — none of them
  // matches a CHFA project by name, the unit counts are round, and it was
  // labelled "HUD LIHTC Database (embedded)" when shown. fetchLihtcProjects
  // now reports the data as unavailable instead.

  // ── No embedded QCT or DDA boundaries ────────────────────────────────────────
  // This file used to carry QCT_FALLBACK_CO (27 "tracts") and DDA_FALLBACK_CO
  // (12 "areas") as axis-aligned rectangles, returned by hna-controller.js
  // whenever data/qct-colorado.json, data/dda-colorado.json and the HUD ArcGIS
  // services all failed. Checked against HUD's 2026 list: none of the 27 GEOIDs
  // is a 2026 QCT, and the DDAs were whole metro FMR areas drawn as boxes.
  // QCT and DDA decide the 30% basis boost, so a made-up boundary is worse than
  // none: on failure the fetch now returns an unavailableReason and the page
  // says the status is unknown. test/qct-dda-embedded-agreement.test.js fails
  // if an embedded QCT or DDA feature reappears that is not HUD's own record.

  // Colorado DDA (Difficult Development Area) designation lookup
  // Based on HUD 2025 DDA list; covers counties within HUD Metro FMR Areas that qualify.
  // Source: https://www.huduser.gov/portal/datasets/qct.html
  const CO_DDA = {
    '08001': { status: true,  area: 'Denver-Aurora-Lakewood HUD Metro FMR Area' },   // Adams
    '08005': { status: true,  area: 'Denver-Aurora-Lakewood HUD Metro FMR Area' },   // Arapahoe
    '08013': { status: true,  area: 'Boulder HUD Metro FMR Area' },                  // Boulder
    '08014': { status: true,  area: 'Denver-Aurora-Lakewood HUD Metro FMR Area' },   // Broomfield
    '08019': { status: true,  area: 'Denver-Aurora-Lakewood HUD Metro FMR Area' },   // Clear Creek
    '08031': { status: true,  area: 'Denver-Aurora-Lakewood HUD Metro FMR Area' },   // Denver
    '08035': { status: true,  area: 'Denver-Aurora-Lakewood HUD Metro FMR Area' },   // Douglas
    '08037': { status: true,  area: 'Edwards HUD Metro FMR Area (Eagle County)' },   // Eagle
    '08039': { status: true,  area: 'Denver-Aurora-Lakewood HUD Metro FMR Area' },   // Elbert
    '08041': { status: true,  area: 'Colorado Springs HUD Metro FMR Area' },          // El Paso
    '08047': { status: true,  area: 'Denver-Aurora-Lakewood HUD Metro FMR Area' },   // Gilpin
    '08059': { status: true,  area: 'Denver-Aurora-Lakewood HUD Metro FMR Area' },   // Jefferson
    '08069': { status: true,  area: 'Fort Collins HUD Metro FMR Area' },             // Larimer
    '08093': { status: true,  area: 'Denver-Aurora-Lakewood HUD Metro FMR Area' },   // Park
    '08097': { status: true,  area: 'Aspen HUD Metro FMR Area (Pitkin County)' },    // Pitkin
    '08117': { status: true,  area: 'Summit County HUD Metro FMR Area' },            // Summit
    '08119': { status: true,  area: 'Colorado Springs HUD Metro FMR Area' },          // Teller
    '08123': { status: true,  area: 'Greeley HUD Metro FMR Area' },                  // Weld
  };

  // DOM

  function fmtNum(n){
    if (n === null || n === undefined || n === '' || Number.isNaN(Number(n))) return '—';
    const v = Number(n);
    if (v === -666666666) return '—';
    return v.toLocaleString(undefined,{maximumFractionDigits:0});
  }
  const moneyFormatter = window.MoneyFormatter || (typeof require === 'function' ? require('../utils/format-money.js') : null);
  // M17 — ACS publishes top-coded medians as one dollar over the cap
  // (income 250,001; home value 2,000,001; gross rent 3,501). Show the cap.
  const ACS_TOP_CODES = { 250001: '$250,000 or more', 2000001: '$2,000,000 or more', 3501: '$3,500 or more' };
  function fmtMoney(n){
    if (n != null && n !== '' && Object.prototype.hasOwnProperty.call(ACS_TOP_CODES, Number(n))) return ACS_TOP_CODES[Number(n)];
    return moneyFormatter.formatMoney(n);
  }
  function fmtPct(n){
    if (n === null || n === undefined || n === '' || Number.isNaN(Number(n))) return '—';
    const v = Number(n);
    if (v === -666666666) return '—';
    return `${v.toFixed(1)}%`;
  }

  /**
   * Build a data.census.gov table URL with the correct geography filter
   * so users can explore the underlying data.
   * @param {number|null} year  - ACS vintage year (e.g. 2024)
   * @param {string} series    - 'acs1' or 'acs5'
   * @param {string} table     - table code, e.g. 'DP04', 'DP05', 'S0801'
   * @param {string|null} geoType - 'county', 'place', 'cdp', or null (national)
   * @param {string|null} geoid   - FIPS geoid (5-digit county or 7-digit place)
   * @returns {string|null}
   */
  function censusSourceUrl(year, series, table, geoType, geoid){
    if (!year || !table) return null;
    const seriesCode = (series === 'acs1') ? '1Y' : '5Y';
    // data.census.gov table ID prefix by table type:
    //   S-prefix (Subject)  → ACSST{seriesCode}
    //   B-prefix (Detailed) → ACSDT{seriesCode}
    //   DP-prefix (Profile) → ACSDP{seriesCode}
    const prefix = table.startsWith('S') ? `ACSST${seriesCode}`
                 : table.startsWith('B') ? `ACSDT${seriesCode}`
                 : `ACSDP${seriesCode}`;
    const tableId = `${prefix}${year}.${table}`;
    let geoCode = '0100000US'; // default: national
    if (geoType === 'county' && geoid) {
      geoCode = `0500000US${geoid}`;
    } else if ((geoType === 'place' || geoType === 'cdp') && geoid) {
      geoCode = `1600000US${geoid}`;
    } else if (geoType === 'state' && geoid) {
      // Colorado's own table, not the nation's.
      geoCode = `0400000US${geoid}`;
    }
    return `https://data.census.gov/table/${tableId}?g=${geoCode}`;
  }

  /**
   * Render a source badge string (safe HTML) showing the ACS year, table label,
   * and a clickable [Source] link to data.census.gov.
   */
  function srcLink(tableLabel, year, series, table, geoType, geoid){
    const yearStr = year ? ` ${year}` : '';
    const url = censusSourceUrl(year, series, table, geoType, geoid);
    const link = url
      ? ` · <a href="${url}" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline" title="View source table on data.census.gov">[Source]</a>`
      : '';
    return `ACS${yearStr} ${tableLabel}${link}`;
  }


  // An unmeasurable quantity is null, never 0 — see AGENTS.md.
  //
  // `Number(null) === 0` and 0 is finite, so without the explicit absence guard
  // a null from a data file became a real quantity that passed every downstream
  // isFinite() check and reached the user as "$0". That is how 53 of 482 places
  // with `"value": null, "confidence": "missing"` in home-value-cascade.json
  // rendered "Median home value $0" in the Executive Snapshot.
  //
  // Note `undefined` already returned null here; only null and '' did not. A
  // genuine zero ("0" or 0) is still a value and is preserved.
  function safeNum(v){
    if (v === null || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) && n !== moneyFormatter.ACS_NOT_AVAILABLE ? n : null;
  }


  /**
   * The published-margins entry (data/hna/acs-reliability.json, via
   * window.ACSReliability) whose estimate is this figure, or null when the
   * file is not loaded, the geography is unknown, or the number differs.
   */
  function acsEntryFor(profile, field, value) {
    const R = typeof window !== 'undefined' ? window.ACSReliability : null;
    const geoid = profile && profile._geoid;
    if (!R || typeof R.forValue !== 'function' || !geoid || value == null) return null;
    try { return R.forValue(geoid, field, value) || null; } catch (_) { return null; }
  }

  /** "2024 1-year" or "2020-2024 5-year" for an ACS series code and end year. */
  function acsSeriesText(series, year) {
    const y = Number(year);
    if (series === 'acs1') return (Number.isFinite(y) ? y + ' ' : '') + '1-year';
    return (Number.isFinite(y) ? (y - 4) + '-' + y + ' ' : '') + '5-year';
  }

  function homeValueInfo(profile) {
    const display = profile && profile.median_home_value && typeof profile.median_home_value === 'object'
      ? profile.median_home_value
      : null;
    const value = display ? safeNum(display.value) : safeNum(profile && profile.DP04_0089E);
    let sourceLabel = 'ACS DP04_0089E';
    if (display) {
      if (display.source === 'zhvi') sourceLabel = 'Zillow ZHVI city index';
      else if (display.source === 'county_zhvi_adjusted') sourceLabel = 'County-adjusted Zillow/ACS estimate';
      else if (display.source === 'fhfa_county_hpi_anchor') sourceLabel = 'ACS DP04_0089E + FHFA county HPI anchor';
      else if (display.source === 'acs_raw') sourceLabel = 'ACS DP04_0089E raw floor';
      else sourceLabel = display.source || sourceLabel;
    }
    // D2 — The stored summaries mark every profile as 5-year, but large
    // geographies carry the 1-year estimate (Mesa DP04_0089E $410,200 is
    // 1-year; its 5-year is $378,600). The series comes from the published
    // margins file when it has an entry for this exact figure; otherwise the
    // label names the year only rather than guess a series.
    const acsMatch = acsEntryFor(profile, 'DP04_0089E', value) ||
      (display ? acsEntryFor(profile, 'median_home_value', value) : null);
    const year = acsMatch && acsMatch.y ? acsMatch.y
      : (profile && profile._acsYear ? profile._acsYear : ACS_YEAR_PRIMARY);
    // Without the margins file, a geography under 65,000 people can only
    // have a 5-year estimate (the 1-year survey is not published for it).
    const popN = profile ? safeNum(profile.DP05_0001E) : null;
    const series = acsMatch && acsMatch.s ? acsMatch.s : (popN != null && popN < 65000 ? 'acs5' : null);
    const rawAsOf = series ? 'ACS ' + acsSeriesText(series, year) : 'ACS ' + year;
    const lowConfidence = !!(display && (display.confidence === 'low' || display.source === 'acs_raw' || display.source === 'county_zhvi_adjusted'));
    const info = {
      display,
      value,
      source: display && display.source ? display.source : 'DP04_0089E',
      sourceLabel,
      // A raw-ACS cascade value keeps the vintage the margins file found for
      // it; the cascade's own as_of says 5-year even for 1-year figures.
      asOf: display && display.as_of && !(display.source === 'acs_raw' && acsMatch) ? display.as_of : rawAsOf,
      confidence: display && display.confidence ? display.confidence : null,
      lowConfidence,
      suppressIncomeToOwn: !!(display && display.suppress_income_to_own),
      suppressReason: display && display.suppress_reason ? display.suppress_reason : '',
    };
    info.sourceText = homeValueSourceText(info);
    return info;
  }

  /**
   * The name of the home value reading the page shows, from the same source
   * field as homeValueSourceText. A Zillow index is a typical value, not a
   * median, so only the Census figure is called a median. The page card and
   * the downloads both use this, so the file says what the screen says.
   */
  function homeValueLabel(info) {
    const src = info && info.display ? info.display.source : null;
    if (src === 'zhvi') return 'Typical home value (Zillow)';
    if (src === 'county_zhvi_adjusted') return 'Typical home value (estimate from county Zillow and Census)';
    if (src === 'fhfa_county_hpi_anchor') return 'Home value (Census, carried forward with FHFA)';
    return 'Median home value (Census)';
  }

  function homeValueSourceText(info) {
    if (!info) return '';
    const asOf = info.asOf || 'unknown vintage';
    if (info.display) {
      const confidence = info.confidence || 'unknown';
      // An unconfirmed small-town Zillow value is a city index, so its own note
      // says why it is low confidence instead of "no current city index".
      const caveat = info.lowConfidence && info.source !== 'zhvi' ? ' · low confidence: no current city index' : '';
      return info.sourceLabel + ' · ' + asOf + ' · ' + confidence + caveat + (info.display.review_flag ? ' · ' + info.display.review_flag.note : '');
    }
    return info.sourceLabel + ' · ' + asOf;
  }


  /**
   * Map a Colorado geography (place / CDP / county / state) to its
   * containing 5-digit county FIPS.
   *
   * Lookup order:
   *   1. county type → return the geoid itself
   *   2. state type  → return null (no single containing county)
   *   3. window.__HNA_GEO_CONFIG (fast in-memory path for featured geos)
   *   4. window.__HNA_GEOGRAPHY_REGISTRY (full 513-entry place/CDP map,
   *      loaded once from data/hna/geography-registry.json on first use)
   *   5. Otherwise return null — never fabricate a containing county.
   *
   * Previously, this function defaulted to '08077' (Mesa County) for any
   * place/CDP not present in the small `__HNA_GEO_CONFIG` lists. That
   * was the source of the "Fruita/Boulder anomaly" — Boulder city
   * (0807850) wasn't in the config, so the comparison panel would silently
   * pull MESA County data and label it as Boulder. Now: missing entries
   * return null, callers fall back to state-level data or show a
   * "county unknown" message.
   */
  function countyFromGeoid(geoType, geoid){
    if (geoType === 'county') return geoid;
    if (geoType === 'state')  return null;

    // Fast path: HNA_GEO_CONFIG (featured/places/cdps in-memory)
    const conf = window.__HNA_GEO_CONFIG;
    if (conf) {
      const allEntries = [
        ...(conf.featured || []),
        ...(conf.places   || []),
        ...(conf.cdps     || []),
      ];
      const match = allEntries.find(x => x.geoid === geoid);
      if (match?.containingCounty) return match.containingCounty;
    }

    // Canonical path: full geography registry (covers all 513 CO places/CDPs)
    const registry = window.__HNA_GEOGRAPHY_REGISTRY;
    if (registry && Array.isArray(registry.geographies)) {
      const reg = registry.geographies.find(g => g.geoid === geoid);
      if (reg?.containingCounty) return reg.containingCounty;
    }

    // Genuinely unknown — return null rather than fabricating Mesa County.
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('[HNAUtils] countyFromGeoid: no containing county for geoid', geoid,
        '(type=' + geoType + '). Comparison panels will fall back to state-level data.');
    }
    return null;
  }

  /**
   * Lazily load `data/hna/geography-registry.json` and cache it on
   * `window.__HNA_GEOGRAPHY_REGISTRY`. Idempotent. Returns the registry
   * object on success, or null if loading failed (e.g. file missing).
   *
   * Callers should `await ensureGeographyRegistry()` before relying on
   * `countyFromGeoid` for non-featured places.
   */
  let _registryLoadPromise = null;
  function ensureGeographyRegistry(){
    if (window.__HNA_GEOGRAPHY_REGISTRY) {
      return Promise.resolve(window.__HNA_GEOGRAPHY_REGISTRY);
    }
    if (_registryLoadPromise) return _registryLoadPromise;
    const path = (typeof window.resolveAssetUrl === 'function')
      ? window.resolveAssetUrl('data/hna/geography-registry.json')
      : 'data/hna/geography-registry.json';
    _registryLoadPromise = fetch(path)
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (data && Array.isArray(data.geographies)) {
          window.__HNA_GEOGRAPHY_REGISTRY = data;
          return data;
        }
        return null;
      })
      .catch(err => {
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('[HNAUtils] geography-registry.json load failed:', err && err.message);
        }
        return null;
      });
    return _registryLoadPromise;
  }


  const BOUNDARY_STYLES = {
    county: { weight: 2,   color: '#2b6cb0', fillOpacity: 0.06 },
    place:  { weight: 3,   color: '#096e65', fillOpacity: 0.10 },
    cdp:    { weight: 3,   color: '#7c3d00', fillOpacity: 0.10 },
    state:  { weight: 1.5, color: '#2b6cb0', fillOpacity: 0.04 },
  };


  // Fetch LIHTC projects for a county or for the whole state.
  // Pass a 5-digit county FIPS (e.g. '08077') for county-level results, or the
  // 2-digit Colorado state FIPS ('08') to get all statewide LIHTC projects.
  // For Colorado, data/chfa-lihtc.json (the canonical local file, kept current by CI)
  // is always tried first. Remote ArcGIS APIs (CHFA, then HUD) are only attempted when the
  // local file is absent (HTTP 404). For all other states, HUD ArcGIS is the live source.
  // The returned GeoJSON includes a _source field ('local' | 'local-county' | 'CHFA' | 'HUD').
  // When no source answers, fetchLihtcProjects throws (err.lihtcUnavailable).

  function lihtcSourceInfo(source) {
    if (source === 'CHFA')  return { label: 'CHFA (Colorado Housing and Finance Authority)', color: '#0ea5e9' };
    if (source === 'local') return { label: 'CHFA tax-credit properties (statewide file)', color: '#16a34a' };
    if (source === 'HUD')   return { label: 'HUD LIHTC Database', color: '#6366f1' };
    if (source === 'local-county') return { label: 'CHFA tax-credit properties (county file)', color: '#16a34a' };
    return                         { label: 'Unknown source', color: '#6366f1' };
  }

  // Helper: build rich LIHTC popup HTML (mirrors colorado-deep-dive popup style)
  // source: 'local' | 'local-county' | 'CHFA' | 'HUD' — which data source provided this record
  function lihtcPopupHtml(p, source) {
    const safe = v => (v == null || v === '') ? '—' : String(v);
    // Three states, not two. This popup is fed by BOTH the CHFA feed and HUD
    // LIHTCPUB: HUD publishes QCT/DDA, CHFA carries the columns and populates
    // neither, so a CHFA record reaching the old two-state helper rendered a
    // flat "No" for every property. QCT/DDA decide 30% basis boost eligibility,
    // so asserting "No" from an absent value is a claim the source never made.
    // The unknown state is deliberately NOT styled like the negative — it is
    // muted and italic so it cannot be skimmed as a measured answer.
    const yn   = v => {
      if (v === 1 || v === '1' || v === 'Y' || v === true) {
        return '<span style="color:#34d399">Yes</span>';
      }
      if (v === null || v === undefined || v === '') {
        return '<span style="color:#94a3b8;font-style:italic" ' +
               'title="This source does not publish the field">Not published</span>';
      }
      return '<span style="color:#94a3b8">No</span>';
    };
    const addr = [p.STD_ADDR || p.PROJ_ADD, p.STD_CITY || p.PROJ_CTY, p.STD_ST || p.PROJ_ST, p.STD_ZIP5]
      .filter(Boolean).join(', ');
    const { label: srcLabel } = lihtcSourceInfo(source);
    // F124 — wrap "Credit type" value with hover tooltip explaining what
    // 9% / 4% / State paired / MIHTC actually mean, and append a
    // "Look up:" link bar (Google Maps, news, CHFA portfolio, NHPD) so
    // the user can verify and dig deeper without leaving the workflow.
    const creditRaw  = p.CREDIT || p.TypeOfCredits || p.type_of_credits || '';
    const creditCell = (window.PropertyLookup && creditRaw)
      ? window.PropertyLookup.creditTypeTagHtml(creditRaw)
      : (creditRaw ? safe(creditRaw) : '—');
    const lookupBar = window.PropertyLookup
      ? window.PropertyLookup.htmlFor(p, { compact: true })
      : '';
    /* F166 — Sponsor / developer row. Only the 2026 R1 bridge file carries
       this field today (the live CHFA HousingTaxCreditProperties_view feed
       doesn't surface ProjectSponsor in the cached snapshot). Show the
       sponsor when present, mark older records "Not recorded" so users
       understand absence ≠ "no sponsor" — it's a data-coverage gap. The
       footnote below the table links the gap to its cause so we don't
       silently mislead. */
    const sponsorRaw = p.sponsor || p.Sponsor || p.ProjectSponsor || p.SponsorName
                       || p.owner || p.Owner || p.OwnerName || null;
    const sponsorRow = sponsorRaw
      ? `<tr><td style="padding:2px 0;opacity:.7">Sponsor / built by</td><td style="text-align:right;font-weight:600">${safe(sponsorRaw)}</td></tr>`
      : `<tr><td style="padding:2px 0;opacity:.7">Sponsor / built by</td><td style="text-align:right;color:var(--muted);font-style:italic">Not recorded</td></tr>`;
    const sponsorFootnote = sponsorRaw
      ? ''
      : `<div style="margin-top:4px;font-size:10.5px;line-height:1.4;color:var(--muted);font-style:italic">Sponsor / developer data isn't in the live CHFA feed for projects older than the 2026 R1 round. Look up via the links above for the official record.</div>`;

    /* F174 — Preservation candidacy. CHFA tracks LIHTC properties whose
       30-year compliance period is approaching (or already in their 15-
       year resyndication window). If this LIHTC project also appears in
       the preservation candidates dataset, surface that status directly
       in the tooltip so users don't have to toggle a second layer to
       see if a deal is preservation-eligible.

       The preservation list is populated from properties.json which
       normalizes fields to camelCase (`name`, `lat`, `lng`, `address`)
       NOT the CHFA `PROJECT` / `PROJ_ADD` shape. Match strategy:
         1. Same coordinates within ~80m (most reliable for LIHTC props
            that geocode to a single building footprint).
         2. Looser project-name match (normalize spaces/punctuation/
            "Apartments" suffix) as a fallback for records that
            geocoded slightly differently. */
    let preservationRow = '';
    try {
      const allPres = (typeof window !== 'undefined' && window.HNAState
        && window.HNAState._preservationFeats) || [];
      const projRaw = String(p.PROJECT || p.PROJ_NM || '').toLowerCase().trim();
      const projKey = projRaw.replace(/\b(the|apts?|apartments?|residences?|homes?|llc|lp|inc)\b/g, '').replace(/[^a-z0-9]+/g, '');
      // CHFA LIHTC records come from the GeoJSON feed; lat/lng live on
      // `geometry.coordinates`. The single popup also receives the
      // bare `properties` slice — pull coords from either path.
      const myLat = (p.geometry && p.geometry.coordinates && p.geometry.coordinates[1])
                   || p.lat || null;
      const myLng = (p.geometry && p.geometry.coordinates && p.geometry.coordinates[0])
                   || p.lng || null;
      const COORD_TOL = 0.0008;  // ~80m at CO latitudes
      let match = null;
      for (const fp of allPres) {
        if (Number.isFinite(myLat) && Number.isFinite(myLng) &&
            Number.isFinite(fp.lat) && Number.isFinite(fp.lng) &&
            Math.abs(fp.lat - myLat) < COORD_TOL &&
            Math.abs(fp.lng - myLng) < COORD_TOL) { match = fp; break; }
        const fpName = String(fp.name || fp.project || fp.Project || '').toLowerCase().trim();
        const fpKey  = fpName.replace(/\b(the|apts?|apartments?|residences?|homes?|llc|lp|inc)\b/g, '').replace(/[^a-z0-9]+/g, '');
        if (projKey && fpKey && projKey === fpKey) { match = fp; break; }
      }
      if (match) {
        // Only a published placed-in-service year dates the compliance
        // period. CHFA's YR_PIS is AwardYear under another name, so from an
        // award year the honest statement is a lower bound: the period
        // cannot start before the award.
        const yrIn = match.year_placed_in_service;
        const yrAward = p.AwardYear || p.YR_ALLOC;
        let status = '';
        if (yrIn) {
          status = `(30-yr compliance ends ${+yrIn + 30})`;
        } else if (yrAward) {
          status = `(awarded ${yrAward}; 30-yr compliance ends no earlier than ${+yrAward + 30})`;
        }
        preservationRow =
          `<tr><td style="padding:2px 0;opacity:.7">Preservation status</td>` +
          `<td style="text-align:right;font-weight:600;color:var(--accent)">Candidate ${status}</td></tr>`;
      }
    } catch (_) {}
    return `<div style="min-width:220px;max-width:320px;font-size:13px">
      <div style="font-weight:800;font-size:14px;margin-bottom:4px;line-height:1.3">${safe(p.PROJECT || p.PROJ_NM) || 'LIHTC Project'}</div>
      ${addr ? `<div style="margin-bottom:6px;opacity:.8">${addr}</div>` : ''}
      <table style="width:100%;border-collapse:collapse">
        <tr><td style="padding:2px 0;opacity:.7">Total units</td><td style="text-align:right;font-weight:700">${safe(p.N_UNITS)}</td></tr>
        <tr><td style="padding:2px 0;opacity:.7">Low-income units</td><td style="text-align:right;font-weight:700">${safe(p.LI_UNITS)}</td></tr>
        ${(p.AwardYear || p.YR_ALLOC) ? `<tr><td style="padding:2px 0;opacity:.7">Award year</td><td style="text-align:right;font-weight:600">${safe(p.AwardYear || p.YR_ALLOC)}</td></tr>` : ''}
        <tr><td style="padding:2px 0;opacity:.7">Credit type</td><td style="text-align:right">${creditCell}</td></tr>
        ${sponsorRow}
        ${preservationRow}
        <tr><td style="padding:2px 0;opacity:.7">QCT</td><td style="text-align:right">${yn(p.QCT)}</td></tr>
        <tr><td style="padding:2px 0;opacity:.7">DDA</td><td style="text-align:right">${yn(p.DDA)}</td></tr>
        <tr><td style="padding:2px 0;opacity:.7">County</td><td style="text-align:right">${safe(p.CNTY_NAME || p.PROJ_CTY)}</td></tr>
        ${p.HUD_ID ? `<tr><td style="padding:2px 0;opacity:.7">HUD ID</td><td style="text-align:right;font-size:11px">${safe(p.HUD_ID)}</td></tr>` : ''}
      </table>
      ${lookupBar}
      ${sponsorFootnote}
      <div style="margin-top:6px;font-size:11px;opacity:.55">Source: ${srcLabel}</div>
    </div>`;
  }

  // Build (or rebuild) the "LIHTC projects in area (top 10 by units)" info panel
  // using features that fall within the current map viewport bounds.

  function censusKey(){
    return (window.APP_CONFIG && window.APP_CONFIG.CENSUS_API_KEY) ? window.APP_CONFIG.CENSUS_API_KEY : '';
  }

  // Warn once per page load when CENSUS_API_KEY is absent so developers can
  // diagnose 400/403 failures without digging through network traffic.

  const NAICS_LABELS = {
    CNS01: 'Agriculture & Forestry',
    CNS02: 'Mining & Oil/Gas',
    CNS03: 'Utilities',
    CNS04: 'Construction',
    CNS05: 'Manufacturing',
    CNS06: 'Wholesale Trade',
    CNS07: 'Retail Trade',
    CNS08: 'Transportation & Warehousing',
    CNS09: 'Information',
    CNS10: 'Finance & Insurance',
    CNS11: 'Real Estate',
    CNS12: 'Professional & Technical Services',
    CNS13: 'Management',
    CNS14: 'Administrative & Support',
    CNS15: 'Educational Services',
    CNS16: 'Health Care & Social Assistance',
    CNS17: 'Arts & Entertainment',
    CNS18: 'Accommodation & Food Services',
    CNS19: 'Other Services',
    CNS20: 'Public Administration',
  };

  // Approximate annual wage midpoints for LEHD WAC wage bands (CE01–CE03).
  // CE01: ≤ $1,250/month → ≤ $15,000/year
  // CE02: $1,251–$3,333/month → midpoint ≈ $27,500/year
  // CE03: > $3,333/month → representative midpoint ≈ $55,000/year
  const WAGE_BAND_ANNUAL = { low: 15000, medium: 27500, high: 55000 };

  /**
   * Calculate high-level job metrics from LEHD data.
   * Supports both WAC (full) and OD-only (inflow/outflow/within) data shapes.
   * @param {object} lehd - LEHD JSON object
   * @param {object|null} profile - ACS profile for population (J:W ratio denominator)
   * @returns {object} metrics object
   */
  function calculateJobMetrics(lehd, profile) {
    if (!lehd) return null;
    const totalJobs = Number(lehd.C000) || null;  // WAC total jobs field
    const within    = Number(lehd.within)  || 0;
    const inflow    = Number(lehd.inflow)  || 0;
    const outflow   = Number(lehd.outflow) || 0;

    // If WAC C000 present use it; otherwise fall back to within+inflow (OD-based)
    const jobs = Number.isFinite(totalJobs) && totalJobs > 0
      ? totalJobs
      : (within + inflow > 0 ? within + inflow : null);

    const pop = Number(profile?.DP05_0001E) || null;
    // Workers ≈ labour-force participants; ~47% is a conservative approximation of the
    // civilian employment-population ratio (BLS FRED series EMRATIO hovers ~59–61% for all
    // ages, but including non-working-age population gives roughly 46–48% for total pop).
    // This is used only as a J:W ratio denominator when no local labour-force count is cached.
    const workers = pop ? Math.round(pop * 0.47) : null;
    const jwRatio = (jobs && workers && workers > 0) ? (jobs / workers) : null;

    return { jobs, within, inflow, outflow, jwRatio };
  }

  /**
   * Parse top-N industries from LEHD WAC CNS fields.
   * Returns [] if no WAC data available.
   * @param {object} lehd
   * @param {number} topN
   * @returns {Array<{label, count}>}
   */
  function parseIndustries(lehd, topN) {
    topN = topN || 5;
    if (!lehd) return [];
    const entries = [];
    Object.keys(NAICS_LABELS).forEach(function(key) {
      const count = Number(lehd[key]);
      if (Number.isFinite(count) && count > 0) {
        entries.push({ label: NAICS_LABELS[key], count: count });
      }
    });
    // Fallback: state-aggregate and pipeline-generated files may store industries as a
    // pre-sorted array instead of flat CNS root fields (e.g. data/hna/lehd/08.json).
    if (!entries.length && Array.isArray(lehd.industries)) {
      return lehd.industries
        .filter(function(d) { return d && Number.isFinite(Number(d.count)) && Number(d.count) > 0; })
        .slice(0, topN)
        .map(function(d) { return { label: d.label || d.naics, count: Number(d.count) }; });
    }
    if (!entries.length) return [];
    entries.sort(function(a, b) { return b.count - a.count; });
    return entries.slice(0, topN);
  }

  /**
   * Calculate wage distribution from LEHD WAC CE01/CE02/CE03 fields,
   * preferring annualWages[latest year] when available because it is
   * the more reliable source.
   *
   * History note (2026-06-01): The static CE01/CE02/CE03 fields on
   * place blobs are broken — every place record has CE03 = 0 because
   * the tract-level LODES file at data/market/lodes_co.json had
   * high_wage = 0 for all 1,447 CO tracts (fetch_lodes.py read the WAC
   * sex columns CS01/CS02 as wage tiers; fixed 2026-10-18 to read the
   * CE01-CE03 earnings tiers). The annualWages object is built from a
   * different pipeline (county-apportioned) and is still preferred.
   *
   * @param {object} lehd
   * @returns {{low, medium, high, total}|null}
   */
  function calculateWageDistribution(lehd) {
    if (!lehd) return null;

    // ── Primary source: annualWages[latest year] when populated.
    var aw = lehd.annualWages;
    if (aw && typeof aw === 'object') {
      var years = Object.keys(aw).sort();
      var latest = years.length ? aw[years[years.length - 1]] : null;
      if (latest) {
        var awLow  = Number(latest.low);
        var awMid  = Number(latest.medium);
        var awHigh = Number(latest.high);
        var awTotal =
          (Number.isFinite(awLow) ? awLow : 0) +
          (Number.isFinite(awMid) ? awMid : 0) +
          (Number.isFinite(awHigh) ? awHigh : 0);
        // Require the high tier to be > 0 OR for low+mid to be 0 too —
        // otherwise we treat annualWages as also incomplete and fall back
        // to CE01/CE02/CE03 below.
        if (awTotal > 0 && (awHigh > 0 || (awLow === 0 && awMid === 0))) {
          return {
            low:    Number.isFinite(awLow)  ? awLow  : 0,
            medium: Number.isFinite(awMid)  ? awMid  : 0,
            high:   Number.isFinite(awHigh) ? awHigh : 0,
            total:  awTotal,
          };
        }
      }
    }

    // ── Secondary source: CE01/CE02/CE03 (county data is reliable here;
    //    place data has CE03 = 0 — see history note above).
    var low    = Number(lehd.CE01);  // ≤ $1,250/month
    var medium = Number(lehd.CE02);  // $1,251–$3,333/month
    var high   = Number(lehd.CE03);  // > $3,333/month

    if (!Number.isFinite(low) && !Number.isFinite(medium) && !Number.isFinite(high)) return null;
    const l = Number.isFinite(low)    ? low    : 0;
    const m = Number.isFinite(medium) ? medium : 0;
    const h = Number.isFinite(high)   ? high   : 0;
    const total = l + m + h;
    if (total === 0) return null;
    return { low: l, medium: m, high: h, total };
  }

  // ---------------------------------------------------------------
  // Prop 123 helpers (C.R.S. §§ 29-32-101 to -106)
  // ---------------------------------------------------------------
  //
  // The law sets no population threshold: any city, town or county may
  // file, and a county's commitment covers its unincorporated areas,
  // census-designated places included (C.R.S. § 29-32-105(1)(b)).

  // 2024–2026 cycle: 3% of the baseline per year, counted as new or newly
  // affordable homes — 9% over three years, not compound growth
  // (C.R.S. § 29-32-105(1)(a)).
  const PROP123_GROWTH_RATE = 0.03;
  const PROP123_FIRST_CYCLE_START = 2024;
  const PROP123_FIRST_CYCLE_END   = 2026;
  // From 2027, HB26-1313 sets the goal from recent building permits
  // (§ 29-32-105(1)(d)), so the baseline no longer sets it and nothing
  // here projects it past 2026.

  // Fast-track review: a final decision within 90 calendar days of a
  // complete application, for projects where at least half the homes are
  // affordable (C.R.S. § 29-32-105(2)(a)); required from 2027 (§ (3)(a)).
  const PROP123_FAST_TRACK_DAYS           = 90;
  const PROP123_FAST_TRACK_AFFORDABLE_MIN = 0.5;
  const PROP123_FAST_TRACK_REQUIRED_FROM  = 2027;

  // Commitments are due November 1 before the cycle they cover
  // (C.R.S. § 29-32-105(1)(d)). Month is 0-indexed.
  const PROP123_COMMITMENT_DEADLINE_MONTH = 10;
  const PROP123_COMMITMENT_DEADLINE_DAY   = 1;

  /**
   * Years of the 2024–2026 cycle that have passed by the end of `year`:
   * 0 in 2023, 1 in 2024, … capped at 3 from 2026 on.
   */
  function prop123CycleYears(year) {
    const y = Number(year);
    if (!Number.isFinite(y)) return 0;
    return Math.max(0, Math.min(y, PROP123_FIRST_CYCLE_END) - (PROP123_FIRST_CYCLE_START - 1));
  }

  /**
   * Regional AMI factors for Prop 123 baseline estimation.
   * Replaces the uniform 0.70 national approximation with county-specific
   * factors based on HUD CHAS income-rent relationship analysis.
   *
   * High-cost markets: fewer not-burdened renters are actually at ≤60% AMI
   * because local incomes are higher (many "not-burdened" households earn >60% AMI).
   * Low-cost markets: more not-burdened renters are at ≤60% AMI.
   *
   * Methodology: derived from 2017-2021 CHAS B25106 cross-tabulations comparing
   * not-burdened renter share to actual ≤60% AMI renter share by county group.
   */
  const REGIONAL_AMI_FACTORS = {
    // High-cost resort/mountain (AMI >$100K) — factor 0.45-0.55
    '08097': 0.50, // Pitkin (Aspen)
    '08117': 0.50, // Summit (Breckenridge)
    '08113': 0.50, // San Miguel (Telluride)
    '08037': 0.55, // Eagle (Vail)
    '08107': 0.55, // Routt (Steamboat)
    '08019': 0.55, // Clear Creek
    '08093': 0.55, // Park

    // Metro/urban (AMI $75K-$100K) — factor 0.60-0.65
    '08031': 0.63, // Denver
    '08001': 0.63, // Adams
    '08005': 0.63, // Arapahoe
    '08059': 0.63, // Jefferson
    '08035': 0.60, // Douglas (higher incomes)
    '08014': 0.63, // Broomfield
    '08013': 0.60, // Boulder
    '08069': 0.65, // Larimer (Fort Collins)
    '08123': 0.65, // Weld (Greeley)
    '08041': 0.67, // El Paso (Colorado Springs)

    // Mid-range metro/suburban (AMI $65K-$75K) — factor 0.68-0.72
    '08077': 0.70, // Mesa (Grand Junction)
    '08067': 0.70, // La Plata (Durango)
    '08045': 0.68, // Garfield (Glenwood Springs)
    '08043': 0.70, // Fremont
    '08029': 0.70, // Delta

    // Rural/low-cost (AMI <$65K) — factor 0.75-0.85
    '08101': 0.75, // Pueblo
    '08099': 0.78, // Prowers
    '08089': 0.78, // Otero
    '08025': 0.80, // Crowley
    '08011': 0.80, // Bent
    '08021': 0.80, // Conejos
    '08023': 0.80, // Costilla
    '08079': 0.82, // Mineral
    '08083': 0.78, // Montezuma
    '08003': 0.78, // Alamosa
    '08105': 0.78, // Rio Grande
    '08109': 0.78, // Saguache
  };
  const DEFAULT_AMI_FACTOR = 0.70;

  /**
   * Estimate count of 60% AMI rental units from ACS profile data.
   * Uses ACS DP04 GRAPI bins as a proxy:
   *   - Total renter-occupied units (DP04_0047E count, or derived from tenure pct)
   *   - Affordability proxy: units paying < 30% income (not rent-burdened) as a proxy for
   *     units affordable at ≤60% AMI.  This is an approximation — true 60% AMI counts
   *     require ACS B25106 cross-tabulations not in the DP04 profile.
   *
   * ACS DP04 fields used (canonical 2023 codes):
   *   DP04_0001E  - Total housing units
   *   DP04_0002E  - Occupied housing units (NOT 0003E — that's vacant)
   *   DP04_0047E  - Renter-occupied (count, preferred)
   *   DP04_0047PE - Renter-occupied (%)
   *   DP04_0137PE - GRAPI <15%
   *   DP04_0138PE - GRAPI 15-19.9%
   *   DP04_0139PE - GRAPI 20-24.9%  (not burdened)
   *
   * Legacy pre-2020 DP04 profiles used DP04_0144PE/0145PE/0146PE for
   * those same not-burdened bins. Current ACS profiles use those slots for
   * different GRAPI bins or do not expose them, so the legacy keys are only
   * consulted when the current 0137-0139 keys are entirely absent.
   *
   * @param {object} profile - ACS profile (DP04 fields)
   * @returns {{baseline60Ami, totalRentals, pctOfStock, method}|null}
   */

  /**
   * @param {object} profile - ACS profile (DP04 fields)
   * @param {string} [countyFips] - 5-digit county FIPS for regional AMI factor lookup
   */
  function calculateBaseline(profile, countyFips) {
    if (!profile) return null;

    const totalUnits  = Number(profile.DP04_0001E);
    const renterPct   = Number(profile.DP04_0047PE);  // e.g. 27.5
    // Pre-fix used DP04_0003E here, which is "Vacant" in canonical
    // ACS 2023 — not "Occupied". DP04_0002E is the correct "Occupied"
    // code. Kept as a fallback chain so we degrade gracefully.
    const occupiedUnits = Number(profile.DP04_0002E)
      || Number(profile.DP04_0001E)
      || 0;
    // Renter count: prefer the canonical count code; fall back to
    // total × renter%. Kept for downstream callers; calculateBaseline
    // itself uses totalUnits × renterPct/100 below for stability.
    const renterCount = Number(profile.DP04_0047E)
      || (occupiedUnits && Number.isFinite(renterPct)
          ? Math.round(occupiedUnits * renterPct / 100)
          : 0);
    void renterCount; // exposed via profile fields; not used here directly

    if (!Number.isFinite(totalUnits) || totalUnits <= 0) return null;
    if (!Number.isFinite(renterPct)  || renterPct  <= 0) return null;

    // Estimate total renter-occupied units
    const totalRentals = Math.round(totalUnits * (renterPct / 100));
    if (totalRentals <= 0) return null;

    // Current ACS 2023+ GRAPI bins: <15%, 15-19.9%, 20-24.9% are
    // not-burdened (paying <25% of income). Use these as a proxy for
    // affordability at ≤60% AMI (conservative estimate).
    let grapi_lt15   = Number(profile.DP04_0137PE);
    let grapi_15_20  = Number(profile.DP04_0138PE);
    let grapi_20_25  = Number(profile.DP04_0139PE);
    let grapiMethod = 'acs-grapi-proxy';

    if (!Number.isFinite(grapi_lt15) && !Number.isFinite(grapi_15_20) && !Number.isFinite(grapi_20_25)) {
      // Legacy pre-2020 ACS DP04 numbering only: these keys meant
      // <15%, 15-19.9%, and 20-24.9%. Do not mix this branch with current
      // profiles, where 0144-0146 have different semantics.
      grapi_lt15   = Number(profile.DP04_0144PE);
      grapi_15_20  = Number(profile.DP04_0145PE);
      grapi_20_25  = Number(profile.DP04_0146PE);
      grapiMethod = 'acs-grapi-proxy-legacy';
    }

    let baseline60Ami = null;
    let method = 'estimate';

    if (Number.isFinite(grapi_lt15) || Number.isFinite(grapi_15_20) || Number.isFinite(grapi_20_25)) {
      // Sum of not-burdened GRAPI bins as fraction of rentals
      const notBurdenedPct = (Number.isFinite(grapi_lt15) ? grapi_lt15 : 0) +
                             (Number.isFinite(grapi_15_20) ? grapi_15_20 : 0) +
                             (Number.isFinite(grapi_20_25) ? grapi_20_25 : 0);
      // 60% AMI affordability threshold proxy: among not-burdened renters (paying <25% of income),
      // approximately 65–70% are estimated to be at or below 60% AMI.  This is consistent with
      // HUD income/rent relationship analysis for moderate-income renter households nationally.
      // NOTE: This is a rough proxy only.  For a certified Prop 123 baseline, jurisdictions must
      // conduct a formal housing needs assessment using ACS B25106 cross-tabulations or local data.
      var amiFactor = (countyFips && REGIONAL_AMI_FACTORS[String(countyFips).padStart(5, '0')]) || DEFAULT_AMI_FACTOR;
      baseline60Ami = Math.round(totalRentals * (notBurdenedPct / 100) * amiFactor);
      method = grapiMethod;
    } else {
      // Fallback national average: roughly 40% of renter-occupied units are estimated to be
      // affordable at ≤60% AMI based on national ACS income/rent cross-tabulations (HUD
      // Worst Case Housing Needs reports consistently find ~38–42% of rentals affordable at
      // this level nationally). This fallback is used only when GRAPI data is unavailable.
      baseline60Ami = Math.round(totalRentals * 0.40);
      method = 'national-avg-proxy';
    }

    var usedFactor = (typeof amiFactor !== 'undefined') ? amiFactor : DEFAULT_AMI_FACTOR;
    var factorSource = (countyFips && REGIONAL_AMI_FACTORS[String(countyFips).padStart(5, '0')]) ? 'regional' : 'statewide-default';
    const pctOfStock = totalRentals > 0 ? (baseline60Ami / totalRentals) * 100 : 0;
    return { baseline60Ami, totalRentals, pctOfStock, method, amiFactor: usedFactor, factorSource };
  }

  /**
   * The 2024–2026 cycle's target stock: the baseline plus 3% of the
   * baseline for each cycle year (simple, not compound). Capped at three
   * years, because later cycles use HB26-1313's permit formula.
   * @param {number} baseline - Baseline affordable-home count
   * @param {number} yearsAhead - Cycle years elapsed (0 = baseline year)
   * @returns {number|null} null when there is no baseline
   */
  function calculateGrowthTarget(baseline, yearsAhead) {
    if (!Number.isFinite(baseline) || baseline <= 0) return null;
    const years = Math.max(0, Math.min(Number.isFinite(yearsAhead) ? yearsAhead : 0, 3));
    return Math.round(baseline * (1 + PROP123_GROWTH_RATE * years));
  }

  /**
   * Who runs fast-track review for a geography. The law sets no
   * population threshold; a city, town or county adopts the process, and
   * a census-designated place is covered by its county's process for
   * unincorporated areas (C.R.S. § 29-32-105(1)(b), (2)).
   * @param {number} [population] - unused; kept for older callers
   * @param {string} geoType - 'county' | 'place' | 'cdp'
   * @returns {{eligible, threshold, reason}} threshold is always null
   */
  function checkFastTrackEligibility(population, geoType) {
    void population;
    const known = geoType === 'county' || geoType === 'place' || geoType === 'cdp';
    if (!known) {
      return { eligible: null, threshold: null, reason: 'Jurisdiction type unavailable' };
    }
    return {
      eligible:  true,
      threshold: null,
      reason: geoType === 'cdp'
        ? 'Unincorporated area: the county adopts and runs fast-track review here'
        : (geoType === 'county' ? 'The county' : 'The city or town')
          + ' must have fast-track review in place by January 1, ' + PROP123_FAST_TRACK_REQUIRED_FROM
          + ' to stay eligible for Prop 123 funding; there is no population threshold',
    };
  }

  // ---------------------------------------------------------------
  // Labor Market renderers
  // ---------------------------------------------------------------


  /**
   * Does a project qualify for Prop 123 fast-track review?
   * At least half its homes must be affordable — rentals at or below 60%
   * AMI, for-sale at or below 100% AMI — and the local government must
   * then reach a final decision within 90 calendar days of a complete
   * application (C.R.S. § 29-32-101(2), § 29-32-105(2)(a)).
   *
   * The law sets no standard review time, so there is no time-savings
   * figure: standardDays and timelineSavings are null, never an estimate.
   *
   * @param {number} projectUnits    - total homes in the project
   * @param {number} affordableUnits - homes that are affordable as above
   * @param {string} jurisdiction_type - 'county' | 'place' | 'cdp'
   */
  function calculateFastTrackTimeline(projectUnits, affordableUnits, jurisdiction_type) {
    // null or a blank field is missing, not 0 (Number(null) and Number('') are 0).
    const count = (v) => v === null || v === undefined || String(v).trim() === '' ? NaN : Number(v);
    const units      = count(projectUnits);
    const affordable = count(affordableUnits);
    const fastTrackDays = PROP123_FAST_TRACK_DAYS;

    const conditions = [];
    let eligible = true;

    if (!Number.isFinite(units) || units < 1) {
      eligible = null;
      conditions.push('Enter the number of homes in the project');
    } else if (!Number.isFinite(affordable) || affordable < 0 || affordable > units) {
      eligible = null;
      conditions.push('Enter how many of the ' + units + ' homes are affordable');
    } else if (affordable / units >= PROP123_FAST_TRACK_AFFORDABLE_MIN) {
      conditions.push('✅ ' + affordable + ' of ' + units + ' homes affordable — at least half, as § 29-32-105(2)(a) requires');
    } else {
      eligible = false;
      conditions.push('Only ' + affordable + ' of ' + units + ' homes affordable — at least half must be (rentals at or below 60% AMI, for-sale at or below 100% AMI), § 29-32-105(2)(a)');
    }

    if (jurisdiction_type === 'cdp') {
      conditions.push('Unincorporated area: the county reviews the application');
    } else if (jurisdiction_type === 'county' || jurisdiction_type === 'place') {
      conditions.push('The ' + (jurisdiction_type === 'county' ? 'county' : 'city or town') + ' reviews the application');
    }

    conditions.push('Applies to development permits, not subdivisions or rezonings');
    conditions.push('Required from ' + PROP123_FAST_TRACK_REQUIRED_FROM + ' where the local government seeks Prop 123 funding; the developer may ask for a 90-day extension or opt out, § 29-32-105(2)(b), (d)');

    return { standardDays: null, fastTrackDays, timelineSavings: null, eligible, conditions };
  }

  /**
   * Get jurisdiction-level compliance status (single geography).
   * Delegates to Prop123Tracker if loaded, otherwise computes inline.
   *
   * @param {string} geoid
   * @param {string} geoType
   * @param {object|null} profile - ACS profile
   * @returns {{
   *   baseline: number|null,
   *   current: number|null,
   *   target: number|null,
   *   pctComplete: number|null,
   *   status: string,
   *   lastFiled: string|null
   * }}
   */

  function getJurisdictionComplianceStatus(geoid, geoType, profile, countyFips) {
    const baselineData = calculateBaseline(profile, countyFips);
    if (!baselineData) {
      return { baseline: null, current: null, target: null, pctComplete: null, status: 'no-data', lastFiled: null };
    }

    const baseline    = baselineData.baseline60Ami;
    const currentYear = new Date().getFullYear();
    const target      = calculateGrowthTarget(baseline, prop123CycleYears(currentYear));

    // Check for user-supplied actuals in sessionStorage
    const storedKey = 'prop123_actual_' + geoid + '_' + currentYear;
    const stored    = (typeof sessionStorage !== 'undefined')
      ? sessionStorage.getItem(storedKey)
      : null;
    const current   = stored !== null ? Number(stored) : baseline; // fallback: assume at baseline
    const pct       = target > 0 ? Math.round((current / target) * 100) : null;

    let status;
    if (pct === null) {
      status = 'no-data';
    } else if (current >= target) {
      status = 'on-track';
    } else if (current >= target * 0.90) {
      status = 'at-risk';
    } else {
      status = 'off-track';
    }

    return { baseline, current, target, pctComplete: pct, status, lastFiled: null };
  }

  /**
   * Generate a CSV string for compliance report across a list of jurisdiction objects.
   * Each item: { geoid, name, population, baseline, current, target, status, lastFiled }
   *
   * @param {object[]} rows
   * @returns {string} CSV content
   */

  function generateComplianceReport(rows) {
    if (!Array.isArray(rows) || rows.length === 0) return '';

    const headers = ['geoid', 'name', 'population', 'baseline', 'current', 'target', 'pct_complete', 'status', 'last_filed'];
    const escape  = (v) => {
      const s = String(v == null ? '' : v);
      return s.includes(',') || s.includes('"') || s.includes('\n')
        ? '"' + s.replace(/"/g, '""') + '"'
        : s;
    };

    const lines = [headers.join(',')];
    rows.forEach((r) => {
      lines.push([
        r.geoid, r.name, r.population,
        r.baseline, r.current, r.target,
        r.pctComplete, r.status, r.lastFiled,
      ].map(escape).join(','));
    });
    return lines.join('\n');
  }

  /**
   * Render the fast-track timeline calculator card.
   * Wires up form controls inside the #fastTrackCalculator container.
   */

  // opts.rateAnnual prices the same home at another rate (the sensitivity line);
  // every other assumption stays AFFORD's.
  function computeIncomeNeeded(homeValue, opts){
    const V = Number(homeValue);
    if (!Number.isFinite(V) || V <= 0) return null;
    const rateAnnual = opts && opts.rateAnnual != null ? Number(opts.rateAnnual) : AFFORD.rateAnnual;
    if (!Number.isFinite(rateAnnual) || rateAnnual <= 0) return null;

    // Shared-engine delegation (PR #1388): OwnershipFinance's closed-form
    // incomeRequiredForPrice is the exact algebraic counterpart of this
    // computation. The rate comes from the engine too, so an engine-less page
    // stops at the null-rate check above; the legacy math below only runs for
    // an engine without incomeRequiredForPrice.
    const engine = typeof window !== 'undefined' && window.OwnershipFinance;
    if (engine && typeof engine.incomeRequiredForPrice === 'function') {
      const county = opts && opts.countyFips != null ? opts.countyFips : null;
      const r = engine.incomeRequiredForPrice(V, {
        rateAnnual: rateAnnual,
        termYears: AFFORD.termYears,
        downPaymentRate: AFFORD.downPaymentPct,
        countyFips: county,
        propertyTaxRate: county != null ? null : AFFORD.propertyTaxPctAnnual,
        insuranceRate: county != null ? null : AFFORD.insurancePctAnnual,
        pmiRate: AFFORD.pmiPctAnnual,
        frontEndRatio: AFFORD.paymentToIncome,
        pmiLtvGate: true,
      });
      if (r) {
        return {
          homeValue: r.homeValue,
          down: r.down,
          loan: r.loan,
          payment: r.payment,
          annualIncome: r.annualIncome,
          components: { pAndI: r.components.pAndI, tax: r.components.tax, ins: r.components.ins, pmi: r.components.pmi }
        };
      }
    }

    const down = V * AFFORD.downPaymentPct;
    const loan = V - down;

    const r = rateAnnual / 12;
    const n = AFFORD.termYears * 12;
    const pAndI = loan * (r * Math.pow(1+r,n)) / (Math.pow(1+r,n)-1);

    const tax = (V * AFFORD.propertyTaxPctAnnual) / 12;
    const ins = (V * AFFORD.insurancePctAnnual) / 12;
    const pmi = (AFFORD.downPaymentPct < 0.20) ? (loan * AFFORD.pmiPctAnnual) / 12 : 0;

    const payment = pAndI + tax + ins + pmi;
    const annualIncome = (payment / AFFORD.paymentToIncome) * 12;

    return {
      homeValue: V,
      down,
      loan,
      payment,
      annualIncome,
      components: { pAndI, tax, ins, pmi }
    };
  }

  // The same county growth split three ways (decision 5): the stored share the
  // headline uses (half household share, half 2010-2024 growth share since 28 Dec 2026), and what household share alone or permit share alone would
  // give. Growth scales linearly with the share, so county growth is the place
  // result divided by its blended share. Missing inputs give null, never 0.
  function placeShareRange(growthUnits, shares){
    const g = Number(growthUnits);
    const blended = shares ? Number(shares.blended) : NaN;
    if (growthUnits == null || !Number.isFinite(g) || !Number.isFinite(blended) || blended <= 0) return null;
    const county = g / blended;
    const at = (share) => (share == null || !Number.isFinite(Number(share)) ? null : county * Number(share));
    return { blended: g, householdOnly: at(shares.household), permitOnly: at(shares.permit) };
  }

  // Renter cost burden from Census table B25070 counts, in the profile's own
  // period. The DP04 profile only carries percentages, and its 35%+ bin is not
  // HUD's severe line (50%+, B25070_010E). The denominator is renters with a
  // computed ratio (B25070_001E minus B25070_011E), the one Census uses for
  // DP04_0141PE/0142PE, so the counts and shares agree with the profile.
  // Returns null when the counts are missing, suppressed, from a different
  // ACS release than the profile, or disagree with the profile's 35%+ share.
  // A measured zero stays zero.
  function rentBurdenCounts(profile){
    if (!profile) return null;
    const count = (k) => {
      const v = profile[k];
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? n : null;
    };
    const all = count('B25070_001E');
    const b30 = count('B25070_007E');
    const b35 = count('B25070_008E');
    const b40 = count('B25070_009E');
    const b50 = count('B25070_010E');
    const notComputed = count('B25070_011E');
    if ([all, b30, b35, b40, b50, notComputed].some((n) => n === null)) return null;
    const year = profile._b25070Year != null ? String(profile._b25070Year) : null;
    const series = profile._b25070Series || null;
    if (!year || !series) return null;
    if (profile._acsYear != null && String(profile._acsYear) !== year) return null;
    if (profile._acsSeries && profile._acsSeries !== series) return null;
    const computed = all - notComputed;
    if (!(computed > 0)) return null;
    const pct = (n) => Math.round(n / computed * 1000) / 10;
    const out = {
      computedHouseholds: computed,
      atLeast30Households: b30 + b35 + b40 + b50,
      atLeast50Households: b50,
      atLeast30Pct: pct(b30 + b35 + b40 + b50),
      atLeast35Pct: pct(b35 + b40 + b50),
      atLeast50Pct: pct(b50),
      year: year,
      series: series,
    };
    // The profile's own 35%+ share is the cross-check that both describe the
    // same households. Rounding allows a tenth of a point.
    const dp35 = profile.DP04_0142PE;
    if (dp35 !== null && dp35 !== undefined && dp35 !== '' && Number.isFinite(Number(dp35))
        && Math.abs(Number(dp35) - out.atLeast35Pct) > 0.15) return null;
    return out;
  }

  function rentBurden30Plus(pcts){
    // Current ACS 2023+ codes: DP04_0141PE = 30-34.9%, DP04_0142PE = 35%+.
    // These are what scripts/hna/build_hna_data.py writes into the cached
    // summary files and what fetchAcs5Extended fetches live from Census.
    const cur30 = Number(pcts.DP04_0141PE);
    const cur35 = Number(pcts.DP04_0142PE);
    if (Number.isFinite(cur30) && Number.isFinite(cur35)) return cur30 + cur35;

    // Backward-compat: pre-2021 ACS DP04 used DP04_0145PE + DP04_0146PE.
    // Old data sources / legacy callers may still hand us percentages
    // under those keys.
    const old30 = Number(pcts.DP04_0145PE);
    const old35 = Number(pcts.DP04_0146PE);
    if (Number.isFinite(old30) && Number.isFinite(old35)) return old30 + old35;

    // Last fallback: pre-computed composite ≥30% rate (DP04_0136PE,
    // written by build_hna_data.py for some summary files).
    const composite = Number(pcts.DP04_0136PE);
    if (Number.isFinite(composite)) return composite;

    return null;
  }

  // The ranking index drops an ACS renter-burden share that the CHAS severe
  // share contradicts (Rangely: 21.1% burdened, 30.3% severely, a subset
  // larger than its whole), and the narrative then uses CHAS. Every place that
  // shows the ACS share asks this first. Returns a promise of true when the
  // share for `geoid` was rejected; false when it stands or the index is
  // unavailable.
  function acsBurdenRejected(geoid){
    const n = (typeof window !== 'undefined') && window.HNANarratives && window.HNANarratives._internals;
    if (!geoid || !n || typeof n.loadRanking !== 'function' || typeof n.rankingEntryFor !== 'function') {
      return Promise.resolve(false);
    }
    return Promise.resolve(n.loadRanking()).then(function () {
      const e = n.rankingEntryFor(geoid);
      return !!(e && e.metrics && e.metrics.pct_cost_burdened === null);
    }, function () { return false; });
  }

  /**
   * Compute the planning target vacancy for a county from ACS DP04
   * active-market vacancy rates (DP04_0004E homeowner + DP04_0005E rental),
   * weighted by tenure share. Floor at HUD's 5% healthy-market benchmark,
   * cap at 7% for genuinely distressed markets.
   *
   * Returns an object: { target, observedActive, source } where
   *   target          = the planning value to use (decimal, 0.05 floor)
   *   observedActive  = the raw active-market vacancy (no floor/cap)
   *   source          = 'acs-tenure-weighted' | 'acs-rental-only' | 'fallback-hud-5pct'
   *
   * @param {object|null} profile - ACS profile object (cached or live)
   * @returns {{target:number, observedActive:?number, source:string}}
   */
  function computeActiveMarketTargetVacancy(profile) {
    const HUD_HEALTHY = 0.05;
    const CAP = 0.07;
    if (!profile) return { target: HUD_HEALTHY, observedActive: null, source: 'fallback-hud-5pct' };
    // DP04_0004E/0005E must be RATES (percent). Some aggregate caches (e.g.
    // the statewide summary) hold unit COUNTS under the same keys, which
    // would render as absurd percentages. Reject anything outside a
    // plausible 0-30% vacancy band rather than trusting the key name.
    const dec = (v, maxPct) => {
      const n = parseFloat(v);
      if (!Number.isFinite(n) || n < 0 || n > maxPct) return null;
      return n / 100;
    };
    const owner_vac  = dec(profile.DP04_0004E, 30);
    const renter_vac = dec(profile.DP04_0005E, 30);
    const owner_sh   = dec(profile.DP04_0046PE, 100);
    const renter_sh  = dec(profile.DP04_0047PE, 100);

    let observed = null;
    let source = 'fallback-hud-5pct';
    if (owner_vac != null && renter_vac != null && owner_sh != null && renter_sh != null) {
      observed = owner_vac * owner_sh + renter_vac * renter_sh;
      source = 'acs-tenure-weighted';
    } else if (renter_vac != null) {
      // Caches commonly have rental vacancy but not homeowner. Use rental
      // as the proxy (slight overstatement since owner vacancy is typically
      // lower) so we still surface something better than the HUD default.
      observed = renter_vac;
      source = 'acs-rental-only';
    }

    const target = observed != null
      ? Math.max(HUD_HEALTHY, Math.min(CAP, observed))
      : HUD_HEALTHY;
    return { target, observedActive: observed, source };
  }

  // --- Renderers ---

  // The page's three projection lines. Baseline is the State Demography
  // Office's forecast; low and high scale the projected growth from the base
  // year by 15% either way (hna-renderers _scenarioGrowthSensitivitySeries).
  // They are a sensitivity check, not the Scenario Builder's presets, which
  // change births, deaths or migration (js/projections/scenario-presets.js).
  const PROJECTION_SCENARIOS = {
    baseline: {
      label: 'SDO forecast',
      description: 'The State Demography Office’s forecast for this place, the one the 20-year figure uses.',
      color: '#4a90d9',
    },
    low_growth: {
      label: 'Growth −15%',
      description: 'SDO’s forecast with 15% less growth from the base year. A sensitivity check, not a separate forecast; to change births, deaths or migration, use the Scenario Builder.',
      color: '#e07b39',
    },
    high_growth: {
      label: 'Growth +15%',
      description: 'SDO’s forecast with 15% more growth from the base year. A sensitivity check, not a separate forecast; to change births, deaths or migration, use the Scenario Builder.',
      color: '#4caf50',
    },
  };

  // AMI tier labels for housing demand charts
  const AMI_TIER_LABELS = {
    '30_ami':       '30% AMI or less',
    '50_ami':       '31–50% AMI',
    '80_ami':       '51–80% AMI',
    '100_ami':      '81–100% AMI',
    '120_ami':      '101–120% AMI',
    'above_120_ami':'Above 120% AMI',
  };

  const AMI_TIER_COLORS = {
    '30_ami':       '#d32f2f',
    '50_ami':       '#f57c00',
    '80_ami':       '#fbc02d',
    '100_ami':      '#388e3c',
    '120_ami':      '#1976d2',
    'above_120_ami':'#7b1fa2',
  };

  /**
   * renderProjectionChart — draw a line chart of projected population for one
   * scenario over a custom year range.
   *
   * @param {string}   geoid    - 5-digit county FIPS (or place FIPS)
   * @param {string}   scenario - 'baseline' | 'low_growth' | 'high_growth'
   * @param {number}   years    - projection horizon (e.g. 10)
   * @param {Object}   opts
   * @param {Element}  opts.canvas  - <canvas> element to draw on
   * @param {Array}    opts.basePopSeries  - [{year, population}, ...] from loaded projections
   */


  window.HNAUtils = {
    // constants
    STATE_FIPS_CO,
    ACS_VINTAGES,
    ACS_YEAR_PRIMARY,
    ACS_YEAR_FALLBACK,
    DEBUG_HNA,
    DEFAULTS,
    AFFORD,
    FEATURED,
    PATHS,
    SOURCES,
    GITHUB_PAGES_BASE,
    NAICS_LABELS,
    WAGE_BAND_ANNUAL,
    PROP123_GROWTH_RATE,
    PROP123_FIRST_CYCLE_START,
    PROP123_FIRST_CYCLE_END,
    PROP123_FAST_TRACK_DAYS,
    PROP123_FAST_TRACK_AFFORDABLE_MIN,
    PROP123_FAST_TRACK_REQUIRED_FROM,
    PROP123_COMMITMENT_DEADLINE_MONTH,
    PROP123_COMMITMENT_DEADLINE_DAY,
    prop123CycleYears,
    CO_DDA,
    BOUNDARY_STYLES,
    PROJECTION_SCENARIOS,
    AMI_TIER_LABELS,
    AMI_TIER_COLORS,
    // functions
    redactKey,
    fmtNum,
    fmtMoney,
    fmtPct,
    censusSourceUrl,
    srcLink,
    safeNum,
    homeValueInfo,
    homeValueLabel,
    homeValueSourceText,
    acsEntryFor,
    acsSeriesText,
    computeIncomeNeeded,
    placeShareRange,
    computeActiveMarketTargetVacancy,
    rentBurden30Plus,
    rentBurdenCounts,
    acsBurdenRejected,
    calculateJobMetrics,
    parseIndustries,
    calculateWageDistribution,
    calculateBaseline,
    calculateGrowthTarget,
    checkFastTrackEligibility,
    calculateFastTrackTimeline,
    getJurisdictionComplianceStatus,
    generateComplianceReport,
    lihtcSourceInfo,
    lihtcPopupHtml,
    countyFromGeoid,
    ensureGeographyRegistry,
    censusKey,
    isSmallGeography,
    getSmallGeoWarning,
  };

  /**
   * Check if a geography has small population where ACS estimates
   * may have high margins of error (30-50% for geographies <5,000).
   * @param {object} profile - ACS profile data
   * @returns {boolean}
   */
  function isSmallGeography(profile) {
    if (!profile) return false;
    var pop = Number(profile.DP05_0001E);
    return Number.isFinite(pop) && pop > 0 && pop < 5000;
  }

  /**
   * Get a user-facing warning message for small geographies.
   * @param {object} profile - ACS profile data
   * @returns {string|null} Warning message or null if not small
   */
  function getSmallGeoWarning(profile) {
    if (!isSmallGeography(profile)) return null;
    var pop = Number(profile.DP05_0001E);
    return 'This geography has ' + fmtNum(pop) + ' residents. ACS 5-year estimates for populations under 5,000 ' +
      'may have margins of error of 30\u201350%. Percentages and counts shown here should be treated as ' +
      'approximate, not precise. For planning purposes, consider county-level data alongside place-level estimates.';
  }

})();
