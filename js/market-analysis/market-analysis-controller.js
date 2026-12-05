/**
 * js/market-analysis/market-analysis-controller.js
 * Orchestration layer for the market analysis report page.
 * Exposes window.MAController.
 *
 * Dependencies (all resolved lazily at call-time; absent deps degrade gracefully):
 *   window.MAState          — global state manager
 *   window.MAUtils          — shared utility functions
 *   window.SiteSelectionScore — scoring model
 *   window.MARenderers      — section renderers
 *   window.PMAEngine        — underlying PMA engine / state
 *   window.DataService      — JSON data loader
 */
(function () {
  'use strict';

  /* ── Internal helpers ───────────────────────────────────────────── */

  /** @returns {object|null} */
  function _state()   { return window.MAState || null; }
  /** @returns {object|null} */
  function _utils()   { return window.MAUtils || null; }
  /** @returns {object|null} */
  function _scorer()  { return window.SiteSelectionScore || null; }
  /** @returns {object|null} */
  function _rend()    { return window.MARenderers || null; }
  /** @returns {object|null} */
  function _pma()     { return window.PMAEngine || null; }
  /** @returns {object|null} */
  function _ds()      { return window.DataService || null; }

  /**
   * Log a warning without throwing.
   * @param {string} msg
   */
  function _warn(msg) {
    if (typeof console !== 'undefined') {
      console.warn('[MAController] ' + msg);
    }
  }

  /**
   * Log an informational message.
   * @param {string} msg
   */
  function _log(msg) {
    if (typeof console !== 'undefined') {
      console.log('[MAController] ' + msg);
    }
  }

  /**
   * Log an error without throwing.
   * @param {string} msg
   * @param {*}      [err]
   */
  function _err(msg, err) {
    if (typeof console !== 'undefined') {
      console.error('[MAController] ' + msg, err || '');
    }
  }

  /**
   * Wrap a function call in a try-catch; return defaultVal on failure.
   * @param {function} fn
   * @param {*} defaultVal
   * @returns {*}
   */
  function _safe(fn, defaultVal) {
    try { return fn(); } catch (e) { _err('safe call failed', e); return defaultVal; }
  }

  /* ── Section id map ─────────────────────────────────────────────── */
  // These IDs target the inner content <div> elements, not the <section>
  // wrappers, so that loading/error states replace only the content area
  // and leave the <h2> section headings intact.
  var SECTION_IDS = [
    'maExecSummaryContent',
    'maMarketDemandContent',
    'maAffordableSupplyContent',
    'maSubsidyOppContent',
    'maSiteFeasibilityContent',
    'maNeighborhoodAccessContent',
    'maPolicyOverlaysContent',
    'maOpportunitiesContent'
  ];

  /* ── Data retrieval helpers ─────────────────────────────────────── */

  /**
   * Pull ACS aggregated metrics from PMAEngine's internal state, or from
   * DataService as a fallback.  Returns null if unavailable.
   * @returns {object|null}
   */
  function _getAcs() {
    // Prefer the live PMAEngine state (already aggregated for the buffer).
    var pma = _pma();
    if (pma && pma._state) {
      var q = _safe(function () { return pma._state.getLastQuality && pma._state.getLastQuality(); }, null);
      if (q && q.acs) return q.acs;
    }

    // Secondary: read from MAState if a prior run populated it.
    var st = _state();
    if (st) {
      var s = _safe(function () { return st.getState(); }, null);
      if (s && s.acs) return s.acs;
    }

    // Tertiary: read from PMADataCache (populated by market-analysis.js loadData)
    if (window.PMADataCache && window.PMADataCache.acs) {
      _log('_getAcs(): using PMADataCache fallback');
      return window.PMADataCache.acs;
    }

    // Quaternary: aggregate nearest tracts from cached ACS metrics
    // Apply barrier exclusion if PMABarriers has identified excluded tracts
    if (_acsMetricsCache && _acsMetricsCache.length > 0 && _currentSite) {
      var excludedByBarriers = _barrierExcludedGeoids || [];
      return _aggregateNearestAcs(_currentSite.lat, _currentSite.lon, _currentSite.bufferMiles || 5, excludedByBarriers);
    }

    return null;
  }

  /** @type {Array|null} Cached ACS tract metrics for direct aggregation */
  var _acsMetricsCache = null;
  /** @type {{lat:number,lon:number,bufferMiles:number}|null} Current site for ACS lookup */
  var _currentSite = null;
  /** @type {Array} Tract GEOIDs excluded by barrier analysis (populated by runAnalysis) */
  var _barrierExcludedGeoids = [];

  /**
   * Aggregate ACS metrics for tracts within buffer distance of a site.
   * Used as last-resort fallback when PMAEngine hasn't run.
   */
  /**
   * @param {number} lat
   * @param {number} lon
   * @param {number} bufferMiles
   * @param {Array}  [excludedGeoids] - GEOIDs excluded by barrier analysis
   */
  function _aggregateNearestAcs(lat, lon, bufferMiles, excludedGeoids) {
    if (!_acsMetricsCache || !_tractCentroidCache) return null;

    // Build exclusion lookup for O(1) checks
    var _excluded = {};
    if (excludedGeoids && excludedGeoids.length) {
      excludedGeoids.forEach(function (g) { _excluded[g] = true; });
    }

    // Find tracts within buffer (excluding barrier-blocked tracts)
    var tractGeoids = {};
    for (var i = 0; i < _tractCentroidCache.length; i++) {
      var tc = _tractCentroidCache[i];
      if (_excluded[tc.geoid]) continue; // barrier exclusion
      if (_haversine(lat, lon, tc.lat, tc.lon) <= bufferMiles) {
        tractGeoids[tc.geoid] = true;
      }
    }

    // Aggregate matching ACS tracts
    var pop = 0, renterHh = 0, ownerHh = 0, totalHh = 0, vacant = 0;
    var rentSum = 0, rentN = 0, incSum = 0, incN = 0;
    // Weighted burden: sum(cost_burden_rate * renter_hh) / sum(renter_hh)
    var burdenWeightedSum = 0, burdenWeightN = 0;
    // Severe burden: sum(severe_cost_burden_rate * renter_hh) / sum(renter_hh)
    var severeWeightedSum = 0, severeWeightN = 0;
    // Population-weighted poverty & unemployment
    var povWeightedSum = 0, povWeightN = 0;
    var unempWeightedSum = 0, unempWeightN = 0;
    var tractCount = 0;

    for (var j = 0; j < _acsMetricsCache.length; j++) {
      var t = _acsMetricsCache[j];
      if (!tractGeoids[t.geoid]) continue;
      tractCount++;
      pop      += t.pop || 0;
      renterHh += t.renter_hh || 0;
      totalHh  += t.total_hh || 0;
      vacant   += t.vacant || 0;
      if (t.median_gross_rent > 0) { rentSum += t.median_gross_rent; rentN++; }
      if (t.median_hh_income > 0)  { incSum  += t.median_hh_income;  incN++;  }
      // Weighted cost-burden aggregation
      // Weight by the renters Census scores for burden; renter_hh is the
      // fallback for tract files built before cost_burden_universe existed.
      var tRenterHh = (t.cost_burden_universe != null ? t.cost_burden_universe : t.renter_hh) || 0;
      var tBurdenRate = t.cost_burden_rate;
      if (tBurdenRate > 0 && tRenterHh > 0) {
        burdenWeightedSum += tBurdenRate * tRenterHh;
        burdenWeightN += tRenterHh;
      }
      // Weighted severe cost-burden
      var tSevereRate = t.severe_cost_burden_rate;
      if (tSevereRate > 0 && tRenterHh > 0) {
        severeWeightedSum += tSevereRate * tRenterHh;
        severeWeightN += tRenterHh;
      }
      // Population-weighted poverty rate
      var tPop = t.pop || 0;
      if (t.poverty_rate > 0 && tPop > 0) {
        povWeightedSum += t.poverty_rate * tPop;
        povWeightN += tPop;
      }
      // Labor-force-weighted unemployment rate (use pop as proxy weight)
      if (t.unemployment_rate > 0 && tPop > 0) {
        unempWeightedSum += t.unemployment_rate * tPop;
        unempWeightN += tPop;
      }
    }

    if (tractCount === 0) return null;

    ownerHh = Math.max(0, totalHh - renterHh);
    var costBurdenRate = burdenWeightN > 0 ? burdenWeightedSum / burdenWeightN : null;

    return {
      pop:              pop,
      renter_hh:        renterHh,
      owner_hh:         ownerHh,
      total_hh:         totalHh,
      vacant:           vacant,
      med_gross_rent:   rentN > 0 ? Math.round(rentSum / rentN) : null,
      median_gross_rent: rentN > 0 ? Math.round(rentSum / rentN) : null,
      med_hh_income:    incN > 0 ? Math.round(incSum / incN) : null,
      median_hh_income: incN > 0 ? Math.round(incSum / incN) : null,
      cost_burden_rate: costBurdenRate,
      renter_share:     totalHh > 0 ? renterHh / totalHh : null,
      vacancy_rate:     (totalHh + vacant) > 0 ? vacant / (totalHh + vacant) : null,
      tract_count:      tractCount,
      severe_burden_rate: severeWeightN > 0 ? severeWeightedSum / severeWeightN : null,
      poverty_rate:     povWeightN > 0 ? povWeightedSum / povWeightN : null,
      unemployment_rate: unempWeightN > 0 ? unempWeightedSum / unempWeightN : null
    };
  }

  /**
   * Pull LIHTC features from PMAEngine's internal state, or from
   * DataService as a fallback.  Returns [] if unavailable.
   * @returns {Array}
   */
  function _getLihtc() {
    var st = _state();
    if (st) {
      var s = _safe(function () { return st.getState(); }, null);
      if (s && Array.isArray(s.lihtc) && s.lihtc.length) return s.lihtc;
    }
    return [];
  }

  /**
   * F217 — Get non-LIHTC affordable properties (HUD MF, USDA RD, PBV-local,
   * preservation-candidate, etc.) inside the PMA buffer. The lihtc-only
   * "Existing Affordable Supply" count was missing properties like Silt
   * Senior Housing (program_type: pbv-local + preservation-candidate).
   *
   * Filter rules:
   *   1. Skip properties tagged with any `lihtc-*` program_type (avoid
   *      double-counting against the lihtc array)
   *   2. Geographic filter via haversine: only within bufferMiles of the
   *      analysis site
   *   3. Property must have a lat/lng (no centroid → no buffer test possible)
   *
   * Returns a Promise that resolves to an array of property records.
   */
  function _getNonLihtcAffordable(lat, lon, bufferMiles) {
    if (!window.AffordableHousingLayer || typeof window.AffordableHousingLayer.loadProperties !== 'function') {
      return Promise.resolve([]);
    }
    var radius = +bufferMiles || 5;
    return window.AffordableHousingLayer.loadProperties().then(function (props) {
      if (!Array.isArray(props)) return [];
      return props.filter(function (p) {
        // Skip LIHTC-tagged (those come through state.lihtc)
        var pt = p && p.program_type;
        if (Array.isArray(pt) && pt.some(function (t) { return /^lihtc/i.test(t); })) return false;
        // Need lat/lng for buffer test
        if (!p || p.lat == null || p.lng == null) return false;
        return _haversine(lat, lon, +p.lat, +p.lng) <= radius;
      });
    }).catch(function () { return []; });
  }

  /**
   * Pull QCT / DDA designation flags from local overlay data using HudEgis.
   * Checks whether the given lat/lon falls within a QCT or DDA polygon using
   * a ray-casting point-in-polygon algorithm (see hud-egis.js for details).
   *
   * QCT = Qualified Census Tract (high poverty / low-income area; IRC §42(d)(5)(B)(ii))
   * DDA = Difficult Development Area (high construction costs; IRC §42(d)(5)(B)(iii))
   * Either designation qualifies the project for up to 130% eligible basis boost.
   *
   * A flag is null (unknown, with `designationUnavailableReason`) when
   * HudEgis is unavailable or a layer has not loaded / loaded empty. Unknown
   * is never reported as false: false would untick the deal calculator's
   * basis-boost box and drop the site's subsidy points.
   *
   * A jurisdiction centroid (siteSource 'jurisdiction_centroid', the ?auto=1
   * deep-link run) is not a site: a centroid inside or outside a QCT says
   * nothing about a parcel, so every flag is null with a reason.
   *
   * `designationEvidence` is HudEgis's evidence object (matched tract GEOID,
   * DDA name/code, HUD year/source from the data files), or null.
   *
   * @param {number} lat
   * @param {number} lon
   * @param {string} [siteSource]
   * @returns {{ qctFlag: boolean|null, ddaFlag: boolean|null,
   *             basisBoostEligible: boolean|null, designationUnavailableReason: string|null,
   *             designationEvidence: Object|null }}
   */
  function _getDesignationFlags(lat, lon, siteSource) {
    if (siteSource === 'jurisdiction_centroid') {
      return {
        qctFlag: null, ddaFlag: null, basisBoostEligible: null,
        designationUnavailableReason: 'No site selected — the point analyzed is the jurisdiction centroid; ' +
          'place a site on the map to check QCT/DDA designation',
        designationEvidence: null
      };
    }
    var hudEgis = window.HudEgis;
    if (hudEgis && typeof hudEgis.checkDesignation === 'function') {
      try {
        var result = hudEgis.checkDesignation(lat, lon);
        _log('_getDesignationFlags(): QCT=' + result.in_qct + ', DDA=' + result.in_dda +
          ', basisBoostEligible=' + result.basis_boost_eligible);
        return {
          qctFlag:          typeof result.in_qct === 'boolean' ? result.in_qct : null,
          ddaFlag:          typeof result.in_dda === 'boolean' ? result.in_dda : null,
          basisBoostEligible: result.basis_boost_eligible,
          designationUnavailableReason: result.unavailableReason || null,
          designationEvidence: result.evidence || null
        };
      } catch (e) {
        _err('_getDesignationFlags() — HudEgis.checkDesignation() failed', e);
      }
    }
    // Fallback: HudEgis not available or checkDesignation() not found.
    // Designation is unknown — not "not in a QCT/DDA".
    _log('_getDesignationFlags(): HudEgis unavailable — QCT/DDA designation unknown');
    return {
      qctFlag: null, ddaFlag: null, basisBoostEligible: null,
      designationUnavailableReason: 'HUD QCT/DDA designation lookup (HudEgis) unavailable',
      designationEvidence: null
    };
  }

  /**
   * Compute the Market Rent / FMR ratio using HudFmr when available.
   *
   * Derives the primary county FIPS from PMAEngine's buffered tract geoids
   * (the first 5 digits of a GEOID are the state+county FIPS).  Falls back
   * gracefully when HudFmr or the PMAEngine state is not loaded.
   *
   * @param {number}      lat  Site latitude.
   * @param {number}      lon  Site longitude.
   * @param {Object|null} acs  Aggregated ACS metrics for the buffer.
   * @returns {number|null}    Market gross rent ÷ 2BR FMR, or null.
   */
  function _computeFmrRatio(lat, lon, acs) {
    var hudFmr = window.HudFmr;
    if (!hudFmr || !hudFmr.isLoaded()) return null;

    var marketRent = acs && acs.median_gross_rent ? acs.median_gross_rent : null;
    if (!marketRent) return null;

    // Derive primary county FIPS from PMAEngine buffered tract geoids
    var countyFips = null;
    try {
      var pma = _pma();
      if (pma && typeof pma.tractsInBuffer === 'function') {
        var bufTracts = pma.tractsInBuffer(lat, lon, 5);
        if (bufTracts && bufTracts.length) {
          var fipsCount = {};
          for (var i = 0; i < bufTracts.length; i++) {
            var geoid = String(bufTracts[i].geoid || '');
            if (geoid.length >= 5) {
              var f = geoid.slice(0, 5);
              fipsCount[f] = (fipsCount[f] || 0) + 1;
            }
          }
          var maxCount = 0;
          Object.keys(fipsCount).forEach(function (f) {
            if (fipsCount[f] > maxCount) { maxCount = fipsCount[f]; countyFips = f; }
          });
        }
      }
    } catch (e) {
      // Fallback: no county FIPS derived — will return null below
    }

    if (!countyFips) return null;
    return hudFmr.computeFmrRatio(countyFips, marketRent);
  }

  /* ── Loading / error state helpers ─────────────────────────────── */

  /**
   * Show a spinner in every report section.
   */
  function _showAllLoading() {
    var r = _rend();
    if (!r) return;
    SECTION_IDS.forEach(function (id) {
      _safe(function () { r.showSectionLoading(id); });
    });
  }

  /**
   * Show an error message in every report section.
   * @param {string} msg
   */
  function _showAllError(msg) {
    var r = _rend();
    if (!r) return;
    SECTION_IDS.forEach(function (id) {
      _safe(function () { r.showSectionError(id, msg); });
    });
  }

  /* ── Environmental / flood / policy enrichment helpers ────────────── */

  var EARTH_R_MI = 3958.8;
  function _toRad(d) { return d * Math.PI / 180; }
  function _haversine(lat1, lon1, lat2, lon2) {
    var dLat = _toRad(lat2 - lat1);
    var dLon = _toRad(lon2 - lon1);
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(_toRad(lat1)) * Math.cos(_toRad(lat2)) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return EARTH_R_MI * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // CDC EJI scores, by tract GEOID, and the 2020 tract shapes used to find the tract a site sits in.
  // The site's own tract is used, not the nearest tract's point (paul, 5 Dec 2026, "fix the EJI site
  // score"): the old nearest-point lookup gave 438 of 926 tax credit sites another tract's score.
  // The shapes are tract_boundaries_co.geojson, the site's canonical 2020 tract boundaries. The simplified
  // pma_tract_display_geometry.geojson is for drawing only: it put 11 of the 926 sites in another tract or
  // in none (Codex, HA #3225).
  var _ejiByGeoid = null;
  var _ejiShapes = null;
  var _ejiLoad = null;

  function _inRings(x, y, rings) {
    var inside = false;
    for (var r = 0; r < rings.length; r++) {
      var ring = rings[r];
      for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
      }
    }
    return inside;
  }

  /** GEOID of the 2020 tract that contains the point, or '' when none does or the shapes are not loaded. */
  function _tractAt(lat, lon) {
    var feats = (_ejiShapes && _ejiShapes.features) || [];
    for (var i = 0; i < feats.length; i++) {
      var g = feats[i].geometry;
      if (!g || !g.coordinates) continue;
      var hit = g.type === 'Polygon' ? _inRings(lon, lat, g.coordinates)
        : g.type === 'MultiPolygon' ? g.coordinates.some(function (poly) { return _inRings(lon, lat, poly); })
        : false;
      if (hit) return String((feats[i].properties || {}).GEOID || '');
    }
    return '';
  }

  /**
   * CDC EJI 2024 percentiles for the census tract the site sits in.
   * @param {number} lat
   * @param {number} lon
   * @returns {{ envBurden: number|null, socialVuln: number|null, healthVuln: number|null,
   *             ejiPercentile: number|null, riskCategory: string, tractGeoid: string,
   *             unavailableReason: string|null }}
   */
  function _num(v) { return typeof v === 'number' && isFinite(v) && v >= 0 ? v : null; }

  function _getEjiMetrics(lat, lon) {
    var out = { envBurden: null, socialVuln: null, healthVuln: null,
                ejiPercentile: null, riskCategory: 'unknown', tractGeoid: '', unavailableReason: null,
                parts: null, siteBurden: null };
    if (!_ejiByGeoid || !_ejiShapes) {
      out.unavailableReason = 'the EJI file or the tract shapes did not load';
      return out;
    }
    var geoid = _tractAt(lat, lon);
    out.tractGeoid = geoid;
    if (!geoid) { out.unavailableReason = 'the site is not inside a Colorado census tract'; return out; }
    var p = _ejiByGeoid[geoid];
    if (!p) { out.unavailableReason = 'CDC has no EJI record for tract ' + geoid; return out; }
    out.envBurden = p.env_burden != null ? p.env_burden : null;
    out.socialVuln = p.social_vuln != null ? p.social_vuln : null;
    out.healthVuln = p.health_vuln != null ? p.health_vuln : null;
    out.ejiPercentile = p.eji_percentile != null ? p.eji_percentile : null;
    out.riskCategory = p.risk_category || 'unknown';
    // The site score uses only the site-relevant parts of CDC's environmental burden module (paul, 5 Dec 2026,
    // "site-relevant parts, ratings first"): air pollution, hazardous and toxic sites, highways/rail/airports,
    // and water. Social and health vulnerability measure need, which the demand score already rewards, and the
    // built-environment part (parks, walkability, older homes) is counted by the access score.
    out.parts = { air: _num(p.air), toxicSites: _num(p.toxic_sites), transport: _num(p.transport), water: _num(p.water) };
    var have = [out.parts.air, out.parts.toxicSites, out.parts.transport, out.parts.water].filter(function (v) { return v != null; });
    out.siteBurden = have.length ? have.reduce(function (a, b) { return a + b; }, 0) / have.length : null;
    if (out.siteBurden == null) out.unavailableReason = 'CDC publishes no environmental ranks for tract ' + geoid;
    return out;
  }

  /** Resolves once both EJI files are in (or failed), waiting at most FLOOD_WAIT_MS like the flood layer. */
  function _ejiReady() {
    if (_ejiByGeoid && _ejiShapes) return Promise.resolve();
    var load = _ejiLoad || _loadEji();
    if (!load) return Promise.resolve();
    return Promise.race([load, new Promise(function (resolve) { setTimeout(resolve, FLOOD_WAIT_MS); })])
      .then(null, function () {});
  }

  /**
   * Convert the site's environmental burden (the average of CDC EJI 2024's air, hazardous and toxic sites,
   * transportation and water ranks, 0-1) to the environmental score (0-100) for the feasibility assessment.
   * Higher burden = LOWER site suitability score.
   * @param {number|null} envBurden - average of the four site-relevant EJI ranks (0-1)
   * @returns {number} Score 0-100 (100 = cleanest/best, 0 = worst burden)
   */
  function _envBurdenToScore(envBurden) {
    if (envBurden == null || envBurden < 0) return 50;  // neutral default
    return Math.round((1 - envBurden) * 100);
  }

  /**
   * Flood risk (0-3) for the site from the FEMA flood zones EnvironmentalScreening holds
   * (market-analysis.js loads data/market/flood_zones_co.geojson into it): a point-in-polygon test, not a
   * bounding box. 3 = Special Flood Hazard Area (A, AE, AO, AH, V, VE...), 2 = moderate (shaded X / X500),
   * 0 = outside the mapped hazard areas (Zone X). null = not assessed (the layer is still loading, failed,
   * or is only the few-county sample), which the report shows as "Not assessed" rather than "None".
   * This used to read window._mapLayers.flood, which nothing sets, so every site scored flood risk 0.
   * @param {number} lat
   * @param {number} lon
   * @returns {number|null}
   */
  function _getFloodRisk(lat, lon) {
    var env = typeof window !== 'undefined' ? window.EnvironmentalScreening : null;
    if (!env || typeof env.assess !== 'function') return null;
    var fz = env.assess(lat, lon).floodZone || {};
    if (fz.riskLevel === 'high') return 3;
    if (fz.riskLevel === 'moderate') return 2;
    if (fz.riskLevel === 'low' && fz.zone && fz.zone !== 'Unknown') return 0;
    return null;
  }

  // Wait (up to FLOOD_WAIT_MS) for the flood layer, so the first analysis does not score a site as "not
  // assessed" just because the 18 MB file is still downloading. If it arrives later, re-run for the same site.
  var FLOOD_WAIT_MS = 20000;
  function _floodReady(lat, lon, bufferMiles, site, opts) {
    var env = typeof window !== 'undefined' ? window.EnvironmentalScreening : null;
    if (!env || typeof env.whenReady !== 'function') return Promise.resolve();
    if (typeof env.isLoaded === 'function' && env.isLoaded()) return Promise.resolve();
    var ready = false;
    var whenReady = env.whenReady().then(function () { ready = true; });
    var timedOut = new Promise(function (resolve) {
      setTimeout(function () {
        if (!ready) {
          whenReady.then(function () {
            // Only the run that waited may re-run, with its own options (siteSource): a centroid run
            // must stay a centroid run, and a newer site or run owns the page.
            if (_currentSite === site) {
              _log('Flood zones arrived after the wait; re-running the analysis for this site');
              runAnalysis(lat, lon, bufferMiles, opts);
            }
          });
        }
        resolve();
      }, FLOOD_WAIT_MS);
    });
    return Promise.race([whenReady, timedOut]).then(null, function () {});
  }

  /** @type {Array|null} Cached tract centroids for county FIPS derivation */
  var _tractCentroidCache = null;

  /** @type {object|null} Cached scorecard data */
  var _scorecardCache = null;
  var _scorecardLoading = false;

  /**
   * Get housing policy scorecard data for the jurisdiction containing the site.
   * Matches by county FIPS (5-digit) from the PMA buffer tracts.
   * @param {number} lat
   * @param {number} lon
   * @returns {{ overlayCount: number, overlays: Array.<string>, zoningCapacity: number,
   *             publicOwnership: boolean, totalScore: number, jurisdictionName: string }}
   */
  function _getScorecardMetrics(lat, lon) {
    var defaults = { overlayCount: 0, overlays: [], zoningCapacity: 0,
                     publicOwnership: false, totalScore: 0, jurisdictionName: '' };

    if (!_scorecardCache) return defaults;

    // Derive county FIPS from PMA buffer
    var countyFips = null;
    try {
      var pma = _pma();
      if (pma && typeof pma.tractsInBuffer === 'function') {
        var bufTracts = pma.tractsInBuffer(lat, lon, 5);
        if (bufTracts && bufTracts.length) {
          var fipsCount = {};
          for (var i = 0; i < bufTracts.length; i++) {
            var geoid = String(bufTracts[i].geoid || '');
            if (geoid.length >= 5) {
              var f = geoid.slice(0, 5);
              fipsCount[f] = (fipsCount[f] || 0) + 1;
            }
          }
          var maxCount = 0;
          Object.keys(fipsCount).forEach(function (f) {
            if (fipsCount[f] > maxCount) { maxCount = fipsCount[f]; countyFips = f; }
          });
        }
      }
    } catch (e) { /* ignore */ }

    // Fallback: derive county FIPS from 5 nearest tract centroids (majority vote)
    if (!countyFips && _tractCentroidCache && _tractCentroidCache.length > 0) {
      var nearTracts = [];
      for (var j = 0; j < _tractCentroidCache.length; j++) {
        var tc = _tractCentroidCache[j];
        var dist = _haversine(lat, lon, tc.lat, tc.lon);
        if (nearTracts.length < 5 || dist < nearTracts[nearTracts.length - 1].dist) {
          nearTracts.push({ geoid: tc.geoid, dist: dist });
          nearTracts.sort(function (a, b) { return a.dist - b.dist; });
          if (nearTracts.length > 5) nearTracts.pop();
        }
      }
      if (nearTracts.length > 0) {
        var fVotes = {};
        for (var k = 0; k < nearTracts.length; k++) {
          var cf = String(nearTracts[k].geoid).slice(0, 5);
          fVotes[cf] = (fVotes[cf] || 0) + 1;
        }
        var bestCount = 0;
        Object.keys(fVotes).forEach(function (cf) {
          if (fVotes[cf] > bestCount) { bestCount = fVotes[cf]; countyFips = cf; }
        });
      }
    }

    if (!countyFips) return defaults;

    var scores = _scorecardCache.scores || {};
    var entry = scores[countyFips];
    if (!entry) return defaults;

    var dims = entry.dimensions || {};
    var overlays = [];
    if (dims.has_hna) overlays.push('Housing Needs Assessment');
    if (dims.prop123_committed) overlays.push('Proposition 123 Committed');
    if (dims.has_housing_authority) overlays.push('Housing Authority');
    if (dims.has_housing_nonprofits) overlays.push('Housing Nonprofits');
    if (dims.has_comp_plan) overlays.push('Housing in Comprehensive Plan');
    if (dims.has_iz_ordinance) overlays.push('Inclusionary Zoning Ordinance');
    if (dims.has_local_funding) overlays.push('Local Housing Funding');

    return {
      overlayCount:     overlays.length,
      overlays:         overlays,
      zoningCapacity:   dims.has_iz_ordinance ? 1 : 0,
      publicOwnership:  dims.has_housing_authority || false,
      totalScore:       entry.totalScore || 0,
      jurisdictionName: entry.name || ''
    };
  }

  /**
   * Attempt to load scorecard data asynchronously at init time.
   */
  function _loadScorecard() {
    if (_scorecardCache || _scorecardLoading) return;
    _scorecardLoading = true;
    var fetch = (typeof window.safeFetchJSON === 'function') ? window.safeFetchJSON : null;
    if (!fetch) {
      _scorecardLoading = false;
      return;
    }
    fetch('data/policy/housing-policy-scorecard.json')
      .then(function (data) {
        if (data && data.scores) {
          _scorecardCache = data;
          _log('Scorecard loaded: ' + Object.keys(data.scores).length + ' jurisdictions');
        }
      })
      .catch(function (e) {
        _warn('Scorecard load failed: ' + (e && e.message));
      })
      .finally(function () { _scorecardLoading = false; });
  }

  /**
   * Attempt to load and cache EJI features asynchronously at init time.
   */
  function _fetchQuiet(url, fallback) {
    var fetcher = window.fetchWithBase || (typeof window.fetch === 'function' ? window.fetch.bind(window) : null);
    if (!fetcher) return fallback(url);
    return fetcher(url).then(function (r) {
      if (!r || !r.ok) throw new Error('HTTP ' + (r ? r.status : '?'));
      return r.json();
    });
  }

  function _loadEji() {
    var fetch = (typeof window.safeFetchJSON === 'function') ? window.safeFetchJSON : null;
    if (!fetch) return null;
    _ejiLoad = Promise.all([
      fetch('data/market/environmental_constraints_co.geojson').then(function (data) {
        if (!data || !data.features) return;
        var by = {};
        for (var i = 0; i < data.features.length; i++) {
          var props = data.features[i].properties || {};
          if (props.geoid) by[String(props.geoid)] = props;
        }
        _ejiByGeoid = by;
        _log('EJI data loaded: ' + Object.keys(by).length + ' tracts');
      }),
      // The PMA tract picker reads the same file and says when it cannot; read it the same quiet way, so a
      // bad copy is a stated "not assessed" here, not a second console error (fetch-helper logs one).
      _fetchQuiet('data/market/tract_boundaries_co.geojson', fetch).then(function (data) {
        if (data && data.features) _ejiShapes = data;
      }, function (e) {
        _warn('Tract shapes for the EJI lookup did not load: ' + (e && e.message));
      })
    ]).catch(function (e) {
      _warn('EJI data load failed: ' + (e && e.message));
    });
    return _ejiLoad;
  }

  // The map gate writes into the existing site state before analysis starts.
  // This also invalidates an in-flight run as soon as the point moves.
  function setSiteTransitEvidence(lat, lon, siteSource, evidence) {
    var same = _currentSite && _currentSite.lat === lat && _currentSite.lon === lon &&
      _currentSite.siteSource === siteSource;
    if (!same) _currentSite = { lat: lat, lon: lon, siteSource: siteSource,
      qctFlag: null, ddaFlag: null, qctDdaEvidence: null, transitMetrics: null };
    var p = evidence && evidence.program;
    _currentSite.transitEvidence = p && p.siteLat === lat && p.siteLon === lon &&
      p.siteSource === siteSource ? evidence : null;
    _safe(function () {
      var wf = window.WorkflowState;
      if (!wf || !wf.getActiveProject()) return;
      var saved = wf.getStep('market');
      var savedSame = saved.siteLat === lat && saved.siteLon === lon && saved.siteSource === siteSource;
      // Exploring another point or provenance must leave the saved site intact.
      // Only a lookup for that saved site can update its pending evidence.
      if (!savedSame) return;
      // Clear first: WorkflowState deep-merges objects, which otherwise keeps
      // an old facility's fields when a later result is incomplete.
      wf.setStep('market', { transitEvidence: null });
      wf.setStep('market', { transitEvidence: _currentSite.transitEvidence });
    });
  }

  /* ── Core analysis pipeline ─────────────────────────────────────── */

  /**
   * Orchestrate a full site analysis:
   *  1. Set loading state.
   *  2. Pull ACS + LIHTC data.
   *  3. Compute scores.
   *  4. Update MAState.
   *  5. Invoke all section renderers.
   *  6. Clear loading state.
   *
   * @param {number} lat         - Site latitude.
   * @param {number} lon         - Site longitude.
   * @param {number} bufferMiles - Analysis buffer radius in miles.
   * @param {Object} [opts]
   * @param {string} [opts.siteSource] - 'jurisdiction_centroid' when the point
   *   is a place/county centroid rather than a chosen site (QCT/DDA then
   *   stays unknown). Defaults to 'site'.
   */
  function runAnalysis(lat, lon, bufferMiles, opts) {
    var st  = _state();
    var scr = _scorer();
    var ren = _rend();

    // Each run owns its evidence; a delayed previous run cannot repopulate it.
    var site = { lat: lat, lon: lon, bufferMiles: bufferMiles || 5,
      siteSource: (opts && opts.siteSource) || 'site',
      qctFlag: null, ddaFlag: null, qctDdaEvidence: null, transitMetrics: null, transitEvidence: null };
    if (_currentSite && _currentSite.lat === lat && _currentSite.lon === lon &&
        _currentSite.siteSource === site.siteSource) site.transitEvidence = _currentSite.transitEvidence;
    _currentSite = site;
    _safe(function () {
      if (window.__DealCalc && typeof window.__DealCalc.setTransitZoneContext === 'function') {
        window.__DealCalc.setTransitZoneContext(site.transitEvidence);
      }
    });

    // The project's saved market step is left alone: it still pairs the saved
    // site's coordinates with that site's evidence. Only savePmaToProject()
    // replaces it, and getCurrentSite() never offers this site stale evidence.

    _log('runAnalysis(): lat=' + lat + ', lon=' + lon + ', buffer=' + bufferMiles + 'mi' +
      ' — MAState=' + (st ? 'ok' : 'missing') +
      ', SiteSelectionScore=' + (scr ? 'ok' : 'missing') +
      ', MARenderers=' + (ren ? 'ok' : 'missing'));

    // ── 1. Set loading state ────────────────────────────────────────
    if (st) {
      _safe(function () {
        var previous = st.getState();
        if (previous.scores) st.setState({ scores: null });
        st.setState({
          loading:   true,
          error:     null,
          dataReady: false,
          sections:  {},
          site:      { lat: lat, lon: lon, bufferMiles: bufferMiles || 5 }
        });
      });
    }

    _showAllLoading();

    // Defer the synchronous scoring work by one tick so that the loading
    // spinners painted above have time to reach the screen before the
    // main thread is occupied.  requestAnimationFrame is not available in
    // all environments targeted by this ES5 module, so setTimeout(fn, 0)
    // is used as the equivalent portable deferral mechanism.
    // The site-selection score waits for this site's stop-based transit
    // score (PMATransit.scoreSite; the stop and status files are cached per
    // page). Reading it synchronously raced the PMA runner, which usually
    // had not finished, and the circular-buffer flow never runs the runner
    // at all, so the score silently fell back to the distance proxy (Codex
    // review of #1996). Sections keep their loading state meanwhile, so no
    // proxy score is shown as final. A site moved in the meantime is not
    // rendered: the newer run owns the page. The EPA walkability files are
    // waited for the same way, for the same reason.
    setTimeout(function () {
      Promise.all([_siteTransitMetrics(lat, lon, bufferMiles), _walkabilityReady(lat, lon, bufferMiles, site, opts), _ejiReady(), _floodReady(lat, lon, bufferMiles, site, opts)]).then(function (waited) {
      var siteTransitMetrics = waited[0];
      if (_currentSite !== site) return;
      try {
        // ── 1b. Barrier-based tract exclusion ────────────────────────
        // Identify tracts behind major barriers BEFORE ACS aggregation
        // so they don't contribute to demand/vacancy calculations.
        _barrierExcludedGeoids = [];
        var pmaBarriers = window.PMABarriers;
        if (pmaBarriers && typeof pmaBarriers.identifyExcludedTracts === 'function' && _tractCentroidCache) {
          _safe(function () {
            // Use cached barrier features from map layers if available
            var barrierLayer = window._mapLayers && window._mapLayers.barriers;
            var barrierFeatures = [];
            if (barrierLayer && typeof barrierLayer.toGeoJSON === 'function') {
              var gj = barrierLayer.toGeoJSON();
              barrierFeatures = gj.features || [];
            }
            if (barrierFeatures.length) {
              _barrierExcludedGeoids = pmaBarriers.identifyExcludedTracts(lat, lon, _tractCentroidCache, barrierFeatures);
              if (_barrierExcludedGeoids.length) {
                _log('Barrier exclusion: ' + _barrierExcludedGeoids.length + ' tracts excluded');
              }
            }
          });
        }

        // ── 2. Gather data ───────────────────────────────────────────
        var acs   = _getAcs();
        var lihtc = _getLihtc();
        var flags = _getDesignationFlags(lat, lon, site.siteSource);
        site.qctFlag = flags.qctFlag;
        site.ddaFlag = flags.ddaFlag;
        // The evidence behind the flags (matched tract GEOID, DDA name/code,
        // HUD year/source), saved with the site so a later step can show
        // what the yes/no was checked against.
        site.qctDdaEvidence = {
          qctFlag: flags.qctFlag, ddaFlag: flags.ddaFlag,
          unavailableReason: flags.designationUnavailableReason || null,
          evidence: flags.designationEvidence || null
        };
        site.transitMetrics = siteTransitMetrics;

        // A save made while this lookup was pending recorded the designation
        // as unknown. Publish the resolved flags to that same saved site.
        _safe(function () {
          var wf = window.WorkflowState;
          if (!wf || !wf.getActiveProject()) return;
          var saved = wf.getStep('market');
          if (saved.completedAt && saved.siteLat === lat && saved.siteLon === lon &&
              saved.bufferMiles === site.bufferMiles) {
            wf.setStep('market', { qctFlag: site.qctFlag, ddaFlag: site.ddaFlag,
              qctDdaEvidence: site.qctDdaEvidence });
          }
        });

        // Notify the deal calculator of the designation result so the UI can
        // pre-check the QCT/DDA checkbox when the site qualifies for a basis boost.
        // setDesignationContext is a no-op when the deal calculator is not mounted.
        // An unknown designation (null) leaves the checkbox exactly as the user
        // set it — unknown must not untick a basis boost the site may qualify for.
        _safe(function () {
          if (typeof flags.basisBoostEligible === 'boolean' &&
              window.__DealCalc && typeof window.__DealCalc.setDesignationContext === 'function') {
            window.__DealCalc.setDesignationContext(flags.basisBoostEligible);
          }
        });

        _log('runAnalysis(): acs=' + (acs ? 'ok (tract_count=' + (acs.tract_count || '?') + ')' : 'null') +
          ', lihtc=' + lihtc.length + ' features');

        // Enrich amenity distances using OsmAmenities when loaded.
        var amenityInputs = null;
        var osmA = window.OsmAmenities;
        if (osmA && osmA.isLoaded()) {
          var accessResult = _safe(function () { return osmA.getAccessScore(lat, lon); }, null);
          if (accessResult) {
            // scoreAccess() and renderNeighborhoodAccess() both expect plain
            // distance-in-miles numbers, not the {name, distanceMiles, score}
            // objects returned by getAccessScore().
            amenityInputs = {
              grocery:      accessResult.grocery      != null ? accessResult.grocery.distanceMiles      : null,
              transit:      accessResult.transit       != null ? accessResult.transit.distanceMiles      : null,
              transit_rail: accessResult.transit_rail  != null ? accessResult.transit_rail.distanceMiles : null,
              transit_bus:  accessResult.transit_bus   != null ? accessResult.transit_bus.distanceMiles  : null,
              parks:        accessResult.parks         != null ? accessResult.parks.distanceMiles        : null,
              healthcare:   accessResult.healthcare    != null ? accessResult.healthcare.distanceMiles   : null,
              schools:      accessResult.schools       != null ? accessResult.schools.distanceMiles      : null,
              hospitals:    accessResult.hospitals     != null ? accessResult.hospitals.distanceMiles    : null,
              childcare:    accessResult.childcare     != null ? accessResult.childcare.distanceMiles    : null,
              // Shown only; scoreAccess() reads neither.
              convenience:  accessResult.convenience   != null ? accessResult.convenience.distanceMiles  : null,
              pharmacy:     accessResult.pharmacy      != null ? accessResult.pharmacy.distanceMiles     : null
            };
          }
        }

        // Enrich with EPA walkability / bikeability for the site's own block
        // group. When it cannot be located, carry the reason to the renderer
        // rather than dropping the section silently.
        var walkabilityCtx = null;
        var walkabilityUnavailableReason = null;
        var epaWalk = window.EpaWalkability;
        if (epaWalk && typeof epaWalk.getScores === 'function') {
          walkabilityCtx = _safe(function () { return epaWalk.getScores(lat, lon); }, null);
          if (walkabilityCtx) {
            _log('walkability: walk=' + walkabilityCtx.walkScore +
              ' (' + walkabilityCtx.walkLabel + '), bike=' + walkabilityCtx.bikeScore +
              ' (' + walkabilityCtx.bikeLabel + ')');
          } else {
            walkabilityUnavailableReason = _safe(function () { return epaWalk.getUnavailableReason(lat, lon); }, null) ||
              'EPA walkability could not be computed for this site';
          }
        } else {
          walkabilityUnavailableReason = 'EPA walkability connector is not loaded on this page';
        }

        // ── Enrich with EJI environmental data ──────────────────────
        var ejiMetrics = _safe(function () { return _getEjiMetrics(lat, lon); },
          { envBurden: null, socialVuln: null, healthVuln: null,
            ejiPercentile: null, riskCategory: 'unknown', tractGeoid: '' });

        if (ejiMetrics.envBurden != null) {
          _log('EJI: envBurden=' + ejiMetrics.envBurden.toFixed(3) +
            ' risk=' + ejiMetrics.riskCategory +
            ' tract=' + ejiMetrics.tractGeoid);
        }

        // ── Enrich with flood zone proximity ──────────────────────────
        var floodRisk = _safe(function () { return _getFloodRisk(lat, lon); }, null);
        if (floodRisk > 0) {
          _log('Flood risk: level=' + floodRisk);
        }

        // ── Enrich with housing policy scorecard ──────────────────────
        var policyMetrics = _safe(function () { return _getScorecardMetrics(lat, lon); },
          { overlayCount: 0, overlays: [], zoningCapacity: 0,
            publicOwnership: false, totalScore: 0, jurisdictionName: '' });

        if (policyMetrics.overlayCount > 0) {
          _log('Policy: ' + policyMetrics.jurisdictionName +
            ' — ' + policyMetrics.overlayCount + ' supportive overlays, score=' + policyMetrics.totalScore);
        }

        // ── PMA transit metrics: the stop-based transit score for THIS
        // site (PMATransit.scoreSite, awaited before this block runs; see
        // _siteTransitMetrics). null only when PMATransit is not on the
        // page, and then scoreAccess uses the nearest-stop distance proxy.
        // A score that could not be measured arrives as null with its
        // reason, so scoreAccess discloses it (and leaves transit out if it
        // has no distance either) instead of scoring a 0.
        var transitMetrics = siteTransitMetrics;

        // Build scoring inputs from available data.
        var inputs = {
          acs:              acs,
          qctFlag:          flags.qctFlag,
          ddaFlag:          flags.ddaFlag,
          fmrRatio:         _computeFmrRatio(lat, lon, acs),
          nearbySubsidized: lihtc ? lihtc.length : 0,
          floodRisk:        floodRisk,
          soilScore:        _envBurdenToScore(ejiMetrics.siteBurden),
          // No penalty for a high overall EJI rank any more: half of that index is social and health
          // vulnerability, so it mostly marked down Qualified Census Tracts (103 of the 158 high tracts).
          cleanupFlag:      false,
          amenities:        amenityInputs,
          walkabilityCtx:   walkabilityCtx,
          walkabilityUnavailableReason: walkabilityUnavailableReason,
          transitMetrics:   transitMetrics,
          ejiMetrics:       ejiMetrics,
          zoningCapacity:   policyMetrics.zoningCapacity,
          publicOwnership:  policyMetrics.publicOwnership,
          overlayCount:     policyMetrics.overlayCount,
          overlays:         policyMetrics.overlays,
          policyJurisdiction: policyMetrics.jurisdictionName,
          policyTotalScore: policyMetrics.totalScore,
          rentTrend:        0,
          jobTrend:         0,
          concentration:    0.5,
          serviceStrength:  0.25,
          basisBoostEligible: flags.basisBoostEligible,
          designationUnavailableReason: flags.designationUnavailableReason
        };

        // ── 3. Compute scores ────────────────────────────────────────
        var scores = null;
        if (scr && typeof scr.computeScore === 'function') {
          scores = _safe(function () { return scr.computeScore(inputs); }, null);
        } else {
          _warn('SiteSelectionScore not loaded; scores will be null.');
        }

        // ── 4. Update state ──────────────────────────────────────────
        if (st) {
          _safe(function () {
            st.setState({
              acs:       acs,
              lihtc:     lihtc,
              scores:    scores,
              loading:   false,
              dataReady: true,
              sections: {
                demand:        acs,
                supply:        { lihtcFeatures: lihtc },
                subsidy: {
                  qctFlag:            flags.qctFlag,
                  ddaFlag:            flags.ddaFlag,
                  basisBoostEligible: flags.basisBoostEligible,
                  designationUnavailableReason: flags.designationUnavailableReason,
                  designationEvidence: flags.designationEvidence,
                  fmrRatio:           inputs.fmrRatio,
                  nearbySubsidized:   inputs.nearbySubsidized,
                  subsidy_score:      scores ? scores.subsidy_score : null
                },
                feasibility: {
                  floodRisk:         inputs.floodRisk,
                  soilScore:         inputs.soilScore,
                  cleanupFlag:       inputs.cleanupFlag,
                  ejiMetrics:        inputs.ejiMetrics,
                  feasibility_score: scores ? scores.feasibility_score : null,
                  floodUnavailableReason: scores ? scores.feasibilityFloodUnavailableReason : null
                },
                access: {
                  amenities:      inputs.amenities,
                  walkability:    walkabilityCtx,
                  transitMetrics: transitMetrics,
                  access_score:   scores ? scores.access_score : null
                },
                policy: {
                  zoningCapacity:    inputs.zoningCapacity,
                  publicOwnership:   inputs.publicOwnership,
                  overlayCount:      inputs.overlayCount,
                  overlays:          inputs.overlays,
                  jurisdictionName:  inputs.policyJurisdiction,
                  policyTotalScore:  inputs.policyTotalScore,
                  policy_score:      scores ? scores.policy_score : null
                },
                opportunities: _buildOpportunities(scores)
              }
            });
          });
        }

        // ── 5. Render sections ───────────────────────────────────────
        if (ren) {
          _log('runAnalysis(): rendering 8 report sections');
          _safe(function () {
            _log('rendering maExecSummary');
            ren.renderExecutiveSummary(scores, acs);
          });
          _safe(function () {
            _log('rendering maMarketDemand');
            ren.renderMarketDemand(acs);
          });
          _safe(function () {
            _log('rendering maAffordableSupply');
            // F217 — include non-LIHTC affordable inventory (HUD MF, USDA RD,
            // PBV-local, preservation candidates). Was: LIHTC-only count
            // silently excluded e.g. Silt Senior Housing (PBV-local).
            var bufferMiles = (_currentSite && _currentSite.bufferMiles) || 5;
            _getNonLihtcAffordable(lat, lon, bufferMiles).then(function (otherProps) {
              ren.renderAffordableSupply(lihtc, otherProps);
            });
          });
          _safe(function () {
            _log('rendering maSubsidyOpp');
            ren.renderSubsidyOpportunities({
              qctFlag:            flags.qctFlag,
              ddaFlag:            flags.ddaFlag,
              basisBoostEligible: flags.basisBoostEligible,
              designationUnavailableReason: flags.designationUnavailableReason,
              designationEvidence: flags.designationEvidence,
              fmrRatio:           inputs.fmrRatio,
              nearbySubsidized:   inputs.nearbySubsidized,
              subsidy_score:      scores ? scores.subsidy_score : null
            });
          });
          _safe(function () {
            _log('rendering maSiteFeasibility');
            ren.renderSiteFeasibility({
              floodRisk:         inputs.floodRisk,
              soilScore:         inputs.soilScore,
              cleanupFlag:       inputs.cleanupFlag,
              ejiMetrics:        inputs.ejiMetrics,
              feasibility_score: scores ? scores.feasibility_score : null,
              floodUnavailableReason: scores ? scores.feasibilityFloodUnavailableReason : null
            });
          });
          _safe(function () {
            _log('rendering maNeighborhoodAccess');
            ren.renderNeighborhoodAccess({
              amenities:    inputs.amenities,
              walkability:  walkabilityCtx,
              walkabilityUnavailableReason: walkabilityUnavailableReason,
              access_score: scores ? scores.access_score : null
            });
            if (window.WhatsNear) {
              window.WhatsNear.render('maWhatsNear', { lat: lat, lon: lon, tractGeoid: ejiMetrics.tractGeoid || '' });
            }
          });
          _safe(function () {
            _log('rendering maPolicyOverlays');
            ren.renderPolicyOverlays({
              zoningCapacity:    inputs.zoningCapacity,
              publicOwnership:   inputs.publicOwnership,
              overlayCount:      inputs.overlayCount,
              overlays:          inputs.overlays,
              jurisdictionName:  inputs.policyJurisdiction,
              policyTotalScore:  inputs.policyTotalScore,
              policy_score:      scores ? scores.policy_score : null
            });
          });
          _safe(function () {
            _log('rendering maOpportunities');
            ren.renderOpportunities(_buildOpportunities(scores));
          });
          // Infrastructure feasibility (supplementary — climate, flood, utility, food access)
          _safe(function () {
            var pmaInfra = window.PMAInfrastructure;
            if (pmaInfra && typeof pmaInfra.getInfrastructureScore === 'function' && ren.renderInfrastructure) {
              _log('rendering maInfrastructure (supplementary)');
              ren.renderInfrastructure({
                score: pmaInfra.getInfrastructureScore(),
                justification: pmaInfra.getInfrastructureJustification()
              });
            }
          });
          _log('runAnalysis(): all sections rendered (final_score=' + (scores ? scores.final_score : 'n/a') + ')');

          // Notify map layers of site selection (for dynamic filtering)
          document.dispatchEvent(new CustomEvent('pma-site-selected', {
            detail: { lat: lat, lon: lon, bufferMiles: bufferMiles || 5 }
          }));

          // Fetch live Regrid parcels for parcelZoning overlay when API key available
          if (window.RegridParcels && window.RegridParcels.isAvailable()) {
            _log('Fetching live Regrid parcels…');
            window.RegridParcels.fetchParcelsNearPoint(lat, lon, bufferMiles || 5)
              .then(function (parcels) {
                if (parcels && parcels.length > 0) {
                  _log('Regrid: ' + parcels.length + ' parcels returned');
                  // Classify each parcel for MF suitability
                  parcels.forEach(function (f) {
                    var cls = window.RegridParcels.classifyParcel(f);
                    f.properties = f.properties || {};
                    f.properties.mf_suitability = cls.score * 33; // 0-99 scale
                    f.properties.zone_proxy = cls.mfCompatible ? 'multifamily_residential'
                      : cls.vacantOrUnderutilized ? 'vacant_developable'
                      : 'commercial';
                    f.properties.data_source = 'regrid';
                  });
                  // Emit event for map layer to pick up
                  var evt = new CustomEvent('regrid-parcels-loaded', {
                    detail: { type: 'FeatureCollection', features: parcels }
                  });
                  document.dispatchEvent(evt);
                }
              })
              .catch(function (e) { _warn('Regrid fetch failed: ' + (e && e.message)); });
          }
        } else {
          _warn('MARenderers not loaded; skipping section rendering.');
        }

        // Only the run that still owns the page may announce completion.
        if (_currentSite !== site) return;
        document.dispatchEvent(new CustomEvent('ma:analysis-complete'));

      } catch (e) {
        _err('runAnalysis failed', e);
        var errMsg = (e && e.message) ? e.message : 'An unexpected error occurred.';
        if (st) {
          _safe(function () { st.setState({ loading: false, error: errMsg }); });
        }
        _showAllError(errMsg);
      }
      });
    }, 0);
  }

  var WALKABILITY_WAIT_MS = 20000;

  /**
   * Resolves once EpaWalkability has loaded (or failed to load) both of its
   * files, so walkability is scored from the site's block group rather than
   * reported unavailable because the 2.5 MB boundary file was still in
   * flight. Bounded like the transit wait; never rejects. If the wait times
   * out and the files load afterwards, the site is analysed again once, so a
   * slow connection ends with the site's walkability rather than without it.
   */
  function _walkabilityReady(lat, lon, bufferMiles, site, opts) {
    var ew = typeof window !== 'undefined' ? window.EpaWalkability : null;
    if (!ew || typeof ew.whenReady !== 'function') return Promise.resolve();
    var ready = false;
    var whenReady = ew.whenReady().then(function () { ready = true; });
    var timedOut = new Promise(function (resolve) {
      setTimeout(function () {
        if (!ready) {
          whenReady.then(function () {
            if (_currentSite === site && typeof ew.isLoaded === 'function' && ew.isLoaded()) {
              _log('EPA walkability arrived after the wait; re-running the analysis for this site');
              runAnalysis(lat, lon, bufferMiles, opts);
            }
          });
        }
        resolve();
      }, WALKABILITY_WAIT_MS);
    });
    return Promise.race([whenReady, timedOut]).then(null, function () {});
  }

  /**
   * This site's stop-based transit metrics for scoreAccess, or null when
   * PMATransit is not on the page. Never rejects.
   */
  var TRANSIT_WAIT_MS = 20000;
  function _siteTransitMetrics(lat, lon, bufferMiles) {
    var pt = typeof window !== 'undefined' ? window.PMATransit : null;
    if (!pt || typeof pt.scoreSite !== 'function') return Promise.resolve(null);
    var runner = window.PMAAnalysisRunner;
    var bbox = runner && typeof runner.bboxFor === 'function'
      ? runner.bboxFor(lat, lon, { method: 'buffer', bufferMiles: bufferMiles }) : null;
    // A fetch that never settles must not hold the whole report on its
    // loading state: after TRANSIT_WAIT_MS transit is scored as unavailable.
    var timedOut = new Promise(function (resolve) {
      setTimeout(function () { resolve({ transitAccessibilityScore: null,
        transitUnavailableReason: 'The transit stop data took too long to load, so transit access was not scored.' }); }, TRANSIT_WAIT_MS);
    });
    return Promise.race([pt.scoreSite(lat, lon, { bbox: bbox }), timedOut]).then(function (tj) {
      if (!tj) return null;
      var score = Number.isFinite(tj.transitAccessibilityScore) ? tj.transitAccessibilityScore : null;
      return {
        transitAccessibilityScore: score,
        transitUnavailableReason:  score === null
          ? (tj.transitUnavailableReason || 'The transit score could not be computed for this site.') : null,
        nearbyStopCount:           tj.nearbyStopCount,
        noConfirmedStopWithinZoneRadius: tj.noConfirmedStopWithinZoneRadius,
        hasHighFrequencyService:   tj.hasHighFrequencyService,
        highFrequencyUnavailableReason: tj.highFrequencyUnavailableReason || null
      };
    }, function () {
      return { transitAccessibilityScore: null,
               transitUnavailableReason: 'The transit score could not be computed for this site.' };
    });
  }

  /* ── Opportunities builder ──────────────────────────────────────── */

  /**
   * Derive a list of strategic opportunity items from a score result.
   * @param {object|null} scores
   * @returns {{ items: Array }}
   */
  function _buildOpportunities(scores) {
    if (!scores) return { items: [] };

    var items = [];

    if (scores.demand_score >= 70) {
      items.push({
        title:       'Strong Renter Demand',
        description: 'High cost-burden and renter concentration signal unmet demand for affordable units.',
        priority:    'High'
      });
    }

    if (scores.subsidy_score >= 70) {
      items.push({
        title:       'Subsidy Eligibility Advantage',
        description: 'QCT or DDA designation may support a basis-boost application, reducing equity gap.',
        priority:    'High'
      });
    }

    if (scores.feasibility_score >= 70) {
      items.push({
        title:       'Favorable Site Conditions',
        description: 'Low flood risk and strong soil scores reduce pre-development risk and cost.',
        priority:    'Moderate'
      });
    }

    if (scores.access_score >= 70) {
      items.push({
        title:       'Strong Amenity Access',
        description: 'Proximity to transit, groceries, and healthcare supports resident quality of life.',
        priority:    'Moderate'
      });
    }

    if (scores.policy_score >= 70) {
      items.push({
        title:       'Supportive Policy Environment',
        description: 'By-right zoning capacity and public ownership reduce entitlement risk.',
        priority:    'High'
      });
    }

    if (scores.market_score >= 70) {
      items.push({
        title:       'Positive Market Fundamentals',
        description: 'Rising rents and job growth support long-term viability of affordable development.',
        priority:    'Moderate'
      });
    }

    // If no component scored well, add a generic note.
    if (items.length === 0) {
      items.push({
        title:       'Targeted Intervention Required',
        description: 'No single component scores as a clear strength; a comprehensive needs assessment is recommended.',
        priority:    'Lower'
      });
    }

    return { items: items };
  }

  /* ── Reset ──────────────────────────────────────────────────────── */

  /**
   * Reset application state and clear all rendered sections.
   */
  function resetAll() {
    var st  = _state();
    var ren = _rend();
    _currentSite = null;

    if (st) {
      _safe(function () { st.reset(); });
    }

    if (ren) {
      SECTION_IDS.forEach(function (id) {
        var el = document.getElementById(id);
        if (el) { el.innerHTML = ''; }
      });
    }
  }

  /* ── Initialisation ─────────────────────────────────────────────── */

  /**
   * Set up event listeners and perform startup configuration.
   * Must be called once on DOMContentLoaded.
   */
  function init() {
    // Guard against double-initialisation.
    if (window.__MAControllerInit) {
      _warn('init() called more than once; ignoring.');
      return;
    }
    window.__MAControllerInit = true;

    // Validate required modules.
    if (!_state())  _warn('MAState not found — state management disabled.');
    if (!_scorer()) _warn('SiteSelectionScore not found — scoring disabled.');
    if (!_rend())   _warn('MARenderers not found — rendering disabled.');

    // Bind the "Run Analysis" button if present.
    var runBtn = document.getElementById('maRunAnalysisBtn');
    if (runBtn) {
      runBtn.addEventListener('click', function () {
        var latInput = document.getElementById('maSiteLat');
        var lonInput = document.getElementById('maSiteLon');
        var bufInput = document.getElementById('maBufferMiles');

        var lat = latInput  ? parseFloat(latInput.value)  : NaN;
        var lon = lonInput  ? parseFloat(lonInput.value)  : NaN;
        var buf = bufInput  ? parseFloat(bufInput.value)  : 5;

        if (isNaN(lat) || isNaN(lon)) {
          _warn('Invalid lat/lon values in input fields.');
          return;
        }

        runAnalysis(lat, lon, buf);
      });
    }

    // Bind the "Reset" button if present.
    var resetBtn = document.getElementById('maResetBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        resetAll();
      });
    }

    // Bind the "Print report" button (formerly "Export Report") if present.
    var exportBtn = document.getElementById('pmaExportBtn');
    if (exportBtn) {
      exportBtn.addEventListener('click', function () {
        var ren = _rend();
        if (ren && typeof ren.exportReport === 'function') {
          ren.exportReport();
        } else {
          _warn('MARenderers.exportReport not available.');
        }
      });
    }

    // If PMAEngine has already run and stored site coordinates, kick off
    // an analysis automatically.
    var pma = _pma();
    if (pma && pma._state) {
      var q = _safe(function () { return pma._state.getLastQuality && pma._state.getLastQuality(); }, null);
      if (q && q.site && typeof q.site.lat === 'number') {
        runAnalysis(q.site.lat, q.site.lon, q.site.bufferMiles || 5);
      }
    }
  }

  /**
   * Load tract centroids for county FIPS derivation fallback.
   */
  function _loadTractCentroids() {
    var fetch = (typeof window.safeFetchJSON === 'function') ? window.safeFetchJSON : null;
    if (!fetch) return;
    fetch('data/market/tract_centroids_co.json')
      .then(function (data) {
        if (data && data.tracts) {
          _tractCentroidCache = data.tracts;
          _log('Tract centroids loaded: ' + _tractCentroidCache.length + ' tracts');
        }
      })
      .catch(function (e) {
        _warn('Tract centroids load failed: ' + (e && e.message));
      });
  }

  /**
   * Load ACS tract metrics for direct aggregation fallback.
   */
  function _loadAcsMetrics() {
    var fetch = (typeof window.safeFetchJSON === 'function') ? window.safeFetchJSON : null;
    if (!fetch) return;
    fetch('data/market/acs_tract_metrics_co.json')
      .then(function (data) {
        if (data && data.tracts && data.tracts.length) {
          _acsMetricsCache = data.tracts;
          _log('ACS metrics loaded: ' + _acsMetricsCache.length + ' tracts');
        }
      })
      .catch(function (e) {
        _warn('ACS metrics load failed: ' + (e && e.message));
      });
  }

  /* ── Pre-load enrichment data ──────────────────────────────────── */
  _loadScorecard();
  _loadEji();
  _loadTractCentroids();
  _loadAcsMetrics();

  /* ── DOMContentLoaded hook ───────────────────────────────────────── */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    // Document is already interactive or complete.
    init();
  }

  /* ── Expose ─────────────────────────────────────────────────────── */
  window.MAController = {
    init:        init,
    runAnalysis: runAnalysis,
    setSiteTransitEvidence: setSiteTransitEvidence,
    getCurrentSite: function () {
      if (!_currentSite) return null;
      var site = Object.assign({}, _currentSite);
      // The primary PMA score is distinct from the site-selection index.
      // Never save a DOM score or engine result left over from another point.
      var pma = _pma();
      var result = pma && pma._state && pma._state.getLastResult
        ? pma._state.getLastResult() : null;
      site.pmaScore = result && result.lat === site.lat && result.lon === site.lon &&
        result.bufferMiles === site.bufferMiles && Number.isFinite(result.overall)
        ? result.overall : null;
      return site;
    },
    resetAll:    resetAll,
    _siteTransitMetrics: _siteTransitMetrics,
    _getFloodRisk: _getFloodRisk,
    _getEjiMetrics: _getEjiMetrics,
    _ejiReady: _ejiReady
  };

}());
