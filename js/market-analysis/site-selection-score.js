/**
 * js/market-analysis/site-selection-score.js
 * 6-component weighted scoring model for affordable housing site selection.
 * Exposes window.SiteSelectionScore.
 *
 * Component weights (must sum to 1.0):
 *   demand      0.25
 *   subsidy     0.20
 *   feasibility 0.15
 *   access      0.15
 *   policy      0.15
 *   market      0.10
 *
 * ## Null-propagation contract (data-unavailable dimensions)
 *
 * The three "data-driven" scorers — `scoreDemand`, `scoreAccess`,
 * `scoreLandSupply` — previously returned a neutral `50` when their
 * input was missing (no ACS aggregate, no amenity distances, etc.).
 * That silently injected a fabricated "moderate" signal into the
 * composite score, which for many real sites flipped their opportunity
 * band (e.g. a pure subsidy+policy site with no ACS data was ranked
 * identical to a genuinely moderate site). That was dishonest.
 *
 * Those three scorers now return `{ score: number|null, unavailable:
 * boolean, reason?: string }`. When any component returns
 * `unavailable: true`, `computeScore` drops its contribution and
 * proportionally redistributes its weight across the remaining
 * available components — the same pattern used for rent-pressure in
 * `js/market-analysis.js` (see PR #693). The composite output
 * surfaces `dimensionsAvailable`, `dimensionsUnavailable`, and
 * `unavailableDimensions` so UI can show "scored on N of 6
 * dimensions" rather than fake 100% confidence.
 *
 * The remaining three scorers (`scoreSubsidy`, `scoreFeasibility`,
 * `scorePolicy`, `scoreMarket`) accept primitive numeric/boolean
 * inputs and are treated as always-available — a missing flag is
 * the absence of a bonus, not the absence of measurement.
 *
 * One exception: a QCT/DDA designation passed as explicit `null`
 * (HudEgis.checkDesignation() could not tell — layer not loaded or
 * globally empty) is an unknown, not a "no". Scoring it as "no" would
 * silently drop up to 40 subsidy points, so `computeScore` marks the
 * subsidy dimension unavailable, redistributes its weight like the
 * others, and reports why in `subsidyUnavailableReason`.
 */
(function () {
  'use strict';

  /* ── Component weights ──────────────────────────────────────────── */
  /** @type {object} */
  var COMPONENT_WEIGHTS = {
    demand:      0.25,
    subsidy:     0.20,
    feasibility: 0.15,
    access:      0.15,
    policy:      0.15,
    market:      0.10
  };

  /* ── Internal helpers ───────────────────────────────────────────── */

  /**
   * Clamp a value to [0, 100].
   * @param {number} v
   * @returns {number}
   */
  function _clamp(v) {
    return Math.min(100, Math.max(0, isNaN(v) ? 0 : v));
  }

  /**
   * Return `defaultVal` when `v` is null, undefined, or NaN.
   * @param {*} v
   * @param {number} defaultVal
   * @returns {number}
   */
  function _safe(v, defaultVal) {
    return (v === null || v === undefined || isNaN(v)) ? defaultVal : Number(v);
  }

  /**
   * Resolve the opportunityBand helper, preferring window.MAUtils.
   * @param {number} score
   * @returns {string}
   */
  function _band(score) {
    var utils = window.MAUtils;
    if (utils && typeof utils.opportunityBand === 'function') {
      return utils.opportunityBand(score);
    }
    if (typeof score !== 'number' || isNaN(score)) return null;
    if (score >= 70) return 'High';
    if (score >= 45) return 'Moderate';
    return 'Lower';
  }

  /* ── Component scorers ──────────────────────────────────────────── */

  /**
   * Score the housing demand signal from ACS tract metrics.
   *
   * The market-analysis controller aggregates an extra signal — the
   * **severe** cost-burden rate (renters paying ≥50 % of income on
   * rent). It's a strict subset of the regular cost-burden rate, but
   * it's a much more specific market-stress signal: severely burdened
   * renters are at-risk for displacement and represent the deepest
   * affordability gap. When that field is present in the input,
   * scoreDemand uses 4 sub-factors. When it's absent (older callers
   * or test fixtures), scoreDemand falls back to the original
   * 3-factor weighting so historical scores don't shift.
   *
   * 4-factor weights (when severe_burden_rate is present):
   *   cost_burden_rate    (0–0.45 → 0–40 pts)
   *   renter_share        (0–0.60 → 0–25 pts)
   *   poverty_rate        (0–0.20 → 0–15 pts)
   *   severe_burden_rate  (0–0.25 → 0–20 pts)   NEW
   *   = 100 pts total
   *
   * 3-factor fallback (back-compat when severe_burden_rate missing):
   *   cost_burden_rate    (0–0.45 → 0–50 pts)
   *   renter_share        (0–0.60 → 0–30 pts)
   *   poverty_rate        (0–0.20 → 0–20 pts)
   *   = 100 pts total
   *
   * @param {object|null} acs - Aggregated ACS object.
   *   Expected keys: cost_burden_rate (0–1), renter_share (0–1),
   *   poverty_rate (0–1). Optional: severe_burden_rate (0–1).
   * @returns {{ score: number|null, unavailable: boolean, reason?: string }}
   *   When `acs` is missing or not an object, returns
   *   `{ score: null, unavailable: true, reason: 'ACS aggregate unavailable' }`
   *   so the composite can redistribute this dimension's weight rather than
   *   scoring the site as "moderate" against a fabricated baseline.
   */
  function scoreDemand(acs) {
    if (!acs || typeof acs !== 'object') {
      return {
        score: null,
        unavailable: true,
        reason: 'ACS aggregate unavailable'
      };
    }

    var cb  = _safe(acs.cost_burden_rate, 0.30);
    var rs  = _safe(acs.renter_share,     0.35);
    var pov = _safe(acs.poverty_rate,     0.12);

    // Use severe_burden_rate as a 4th factor only when it's actually
    // present and finite. null/undefined/NaN → fall back to the
    // 3-factor weighting so historical scores are preserved.
    var severeRaw = acs.severe_burden_rate;
    var severeAvailable = severeRaw !== null && severeRaw !== undefined &&
                          isFinite(+severeRaw);

    if (severeAvailable) {
      // 4-factor scoring — uses the available severe-burden signal.
      var cbPts4  = _clamp((cb  / 0.45) * 40);
      var rsPts4  = _clamp((rs  / 0.60) * 25);
      var povPts4 = _clamp((pov / 0.20) * 15);
      var sev     = _safe(+severeRaw, 0);
      var sevPts  = _clamp((sev / 0.25) * 20);
      return {
        score: _clamp(cbPts4 + rsPts4 + povPts4 + sevPts),
        unavailable: false
      };
    }

    // 3-factor back-compat — preserves historical scoring when severe
    // burden isn't supplied (older callers, test fixtures, or older
    // controller code paths that haven't been updated).
    var cbPts  = _clamp((cb  / 0.45) * 50);
    var rsPts  = _clamp((rs  / 0.60) * 30);
    var povPts = _clamp((pov / 0.20) * 20);
    return {
      score: _clamp(cbPts + rsPts + povPts),
      unavailable: false
    };
  }

  /**
   * Score the subsidy eligibility and market positioning.
   *
   * IRC §42(d)(5)(B) allows projects in QCTs or DDAs to qualify for a basis
   * boost up to 130% of eligible basis, materially increasing annual credits.
   * When basis_boost_eligible is provided and true, a unified bonus is awarded.
   * Otherwise, individual qctFlag / ddaFlag are used for backward compatibility.
   *
   * @param {boolean|number} qctFlag             - Site is in a QCT (1=yes).
   * @param {boolean|number} ddaFlag             - Site is in a DDA (1=yes).
   * @param {number}         fmrRatio            - Market rent ÷ FMR (Fair Market Rent).
   * @param {number}         nearbySubsidized    - Count of subsidised units within buffer.
   * @param {boolean}        basis_boost_eligible - Site qualifies for IRC §42(d)(5)(B) basis boost.
   * @returns {number} 0–100
   */
  function scoreSubsidy(qctFlag, ddaFlag, fmrRatio, nearbySubsidized, basis_boost_eligible) {
    var score = 0;

    // IRC §42(d)(5)(B) basis boost: sites in QCTs or DDAs may reach 130% eligible basis.
    // When basis_boost_eligible is provided and true, award a unified bonus (QCT + DDA
    // combined). Fall back to individual flags when the parameter is absent so that
    // callers that do not yet pass basis_boost_eligible continue to work correctly.
    //
    // NOTE: The unified bonus is intentionally 40 pts rather than 50 (the arithmetic
    // sum of 30+20). The IRC §42(d)(5)(B) basis boost is a single election — you
    // qualify or you don't — regardless of whether the site is in a QCT, a DDA, or
    // both. A site in both still gets only one basis boost. The 40-pt score reflects
    // that unified eligibility; individual flags are checked in the fallback branch only
    // to support callers that lack the combined flag.
    if (typeof basis_boost_eligible !== 'undefined' && basis_boost_eligible) {
      score += 40; // Unified QCT/DDA basis boost bonus (single IRC §42(d)(5)(B) election)
    } else {
      // QCT designation adds 30 pts (basis-boost eligibility).
      if (qctFlag) score += 30;

      // DDA designation adds 20 pts (additional basis boost).
      if (ddaFlag) score += 20;
    }

    // FMR ratio: a ratio ≥ 1.10 (market rents above FMR) signals subsidy gap.
    // Scale from 0 at 0.80 to 30 pts at 1.20+.
    var fmr    = _safe(fmrRatio, 1.0);
    var fmrPts = _clamp(((fmr - 0.80) / 0.40) * 30);
    score += fmrPts;

    // Nearby subsidized units: gap measured against 200-unit saturation ceiling.
    // Fewer units → more need → higher score (up to 20 pts).
    var ns     = _safe(nearbySubsidized, 0);
    var nsPts  = _clamp(((200 - Math.min(ns, 200)) / 200) * 20);
    score += nsPts;

    return _clamp(score);
  }

  /**
   * Score the physical site feasibility — INDICATOR ONLY.
   *
   * NOTE: "soilScore" is actually derived from CDC Environmental Justice
   * Index (EJI) 2024 site-relevant environmental ranks (air, hazardous and
   * toxic sites, highways/rail/airports, water), NOT from geotechnical soil
   * data. A high burden → low "soil" score. This is a proxy for
   * environmental risk, not foundation engineering suitability.
   *
   * These scores are directional flags from public data. They do NOT
   * replace Phase I ESA, geotechnical survey, or FEMA LOMA determination.
   *
   * @param {number|null} floodRisk - 0 (none) – 3 (high); FEMA zone indicator. null = not assessed (component excluded).
   * @param {number}  soilScore   - 0–100; EJI environmental burden proxy (NOT geotechnical).
   * @param {boolean} cleanupFlag - A known cleanup concern. The market analysis passes false since
   *                               5 Dec 2026: the overall EJI rank it used is not a cleanup finding.
   * @returns {number} 0–100
   */
  function scoreFeasibility(floodRisk, soilScore, cleanupFlag) {
    // Environmental burden proxy (from EJI, not soil geotechnics)
    var soil    = _safe(soilScore, 50);
    var soilPts = _clamp((soil / 100) * 30);

    // Cleanup/brownfield deducts 10 pts.
    var cleanupPenalty = cleanupFlag ? 10 : 0;

    // An explicit null flood level means the FEMA layer gave no answer for
    // this site (not loaded, timed out, or no polygon covers it). Unknown is
    // not "minimal": the 60 flood points drop out and the 30-point
    // environmental part is scaled to the same 90-point range, the way the
    // composite redistributes the weight of an unavailable component.
    // An absent (undefined) level keeps its historical meaning for callers
    // that never pass one.
    if (floodRisk === null) {
      return _clamp((soilPts - cleanupPenalty) * 3);
    }

    // Flood risk penalty: each level removes 20 pts from a 60-pt base.
    // NOTE: Flood levels are a platform construct (0-3), not FEMA categories
    var flood    = _safe(floodRisk, 0);
    var floodPts = _clamp(60 - (flood * 20));

    return _clamp(floodPts + soilPts - cleanupPenalty);
  }

  /**
   * Score neighborhood amenity access, optionally blended with EPA SLD
   * walkability and bikeability scores.
   *
   * Without walkability context: pure distance-based scoring (backward compatible).
   * With walkability context: 55% distance + 25% walkability + 20% bikeability.
   *
   * @param {object|null} amenities - Distances in miles.
   *   Keys: grocery, transit, parks, healthcare, schools.
   * @param {object|null} [walkabilityCtx] - From EpaWalkability.getScores().
   *   Keys: walkScore (0-100), bikeScore (0-100). When absent, the access
   *   score is the distance score alone and the result carries
   *   walkabilitySource 'unavailable' plus walkabilityUnavailableReason.
   * @param {object|null} [transitMetrics] - From PMATransit.getTransitJustification().
   *   The stop-based PMA transit score. Keys:
   *     transitAccessibilityScore (0-100 | null) — from calculateTransitScore():
   *       confirmed transit stops by distance tier (the QAP TOD distance and
   *       the zone radius in data/policy/thiz-map-status.json), blended
   *       with the EPA SLD index where available. null when the stop file
   *       or the status file did not load.
   *     transitUnavailableReason (string|null) — why the score is null.
   *     nearbyStopCount (number|null) — confirmed stops within the QAP TOD distance
   *     hasHighFrequencyService (null) — the stop file has no frequency data
   *   A numeric score replaces the distance-based 25-pt transit component.
   *   A null score with a reason falls back to the nearest-stop distance
   *   when there is one, and otherwise leaves transit out of the access
   *   score (the other components are rescaled to 100) — never a 0.
   * @returns {{ score: number|null, unavailable: boolean, reason?: string }}
   *   When `amenities` is missing or not an object, returns
   *   `{ score: null, unavailable: true, reason: 'amenity distances unavailable' }`
   *   so the composite can redistribute this dimension's weight.
   */
  function scoreAccess(amenities, walkabilityCtx, transitMetrics, walkabilityUnavailableReason) {
    if (!amenities || typeof amenities !== 'object') {
      return {
        score: null,
        unavailable: true,
        reason: 'amenity distances unavailable'
      };
    }

    /**
     * Convert a distance to a 0–maxPts score.
     * Distance at or below `near` earns full points; at or above `far` earns 0.
     */
    function _distPts(dist, near, far, maxPts) {
      var d = _safe(dist, far);
      if (d <= near) return maxPts;
      if (d >= far)  return 0;
      return _clamp(((far - d) / (far - near)) * maxPts);
    }

    var grocery    = _distPts(_safe(amenities.grocery,    2), 0.5, 2.0, 25);
    var parks      = _distPts(_safe(amenities.parks,      1), 0.25, 1.0, 15);
    var healthcare = _distPts(_safe(amenities.healthcare, 3), 1.0,  3.0, 20);
    var schools    = _distPts(_safe(amenities.schools,    1), 0.5,  2.0, 15);

    // Transit scoring: prefer the stop-based PMA transit score when it was
    // measured for this site. Otherwise use the nearest-stop distance proxy
    // when a transit distance was measured. With neither, transit is not
    // scored at all (transitSource 'unavailable'): it drops out of the sum
    // and the rest is rescaled, because a missing measurement is not a 0.
    var transitPts;
    var transitSource;
    var hasRealTransitScore = transitMetrics && typeof transitMetrics === 'object' &&
      typeof transitMetrics.transitAccessibilityScore === 'number' &&
      isFinite(transitMetrics.transitAccessibilityScore);
    var pmaTransitReason = (transitMetrics && typeof transitMetrics === 'object' &&
      !hasRealTransitScore && transitMetrics.transitUnavailableReason) || null;
    var hasTransitDistance = [amenities.transit, amenities.transit_rail, amenities.transit_bus]
      .some(function (d) { return typeof d === 'number' && isFinite(d); });

    if (hasRealTransitScore) {
      // PMA transit composite is on a 0–100 scale; rescale to the 25-pt
      // budget allocated to transit within scoreAccess.
      var pmaTransit = _clamp(+transitMetrics.transitAccessibilityScore);
      transitPts = _clamp((pmaTransit / 100) * 25);
      transitSource = 'pma';
    } else if (pmaTransitReason && !hasTransitDistance) {
      transitPts = null;
      transitSource = 'unavailable';
    } else {
      // Distance-based fallback: differentiate fixed rail/tram from bus stops.
      transitSource = 'distance';
      transitPts = 0;
      var railDist  = _safe(amenities.transit_rail, 99);
      var busDist   = _safe(amenities.transit_bus, 99);
      var anyDist   = _safe(amenities.transit, 1);

      if (railDist < 99) {
        transitPts = Math.max(transitPts, _distPts(railDist, 0.5, 1.5, 25));
      }
      if (busDist < 99) {
        transitPts = Math.max(transitPts, _distPts(busDist, 0.25, 1.0, 20));
      }
      if (transitPts === 0) {
        transitPts = _distPts(anyDist, 0.25, 1.0, 25);
      }
    }

    var distanceScore = transitPts === null
      ? _clamp((grocery + parks + healthcare + schools) * 100 / 75)
      : _clamp(grocery + transitPts + parks + healthcare + schools);
    var finalScore = distanceScore;

    // If walkability context is available, blend it into the access score.
    // This captures whether the measured distances are actually traversable
    // on foot or bike (street network connectivity, intersection density,
    // car-orientation of the built environment).
    // Without it the distance score stands alone: walkability is dropped
    // and the rest rescaled, as for transit, because a missing measurement
    // is not a 0. That can score higher than a measured, poorly walkable
    // site, so the result says so rather than passing it off as blended.
    var hasWalkability = !!(walkabilityCtx && typeof walkabilityCtx.walkScore === 'number');
    if (hasWalkability) {
      var walkPts = _clamp(walkabilityCtx.walkScore);
      var bikePts = _clamp(_safe(walkabilityCtx.bikeScore, walkPts));
      finalScore = _clamp(Math.round(
        distanceScore * 0.55 +
        walkPts       * 0.25 +
        bikePts       * 0.20
      ));
    }

    return {
      score: finalScore,
      unavailable: false,
      transitSource: transitSource,
      // The transit component on its 25-point budget; null when not scored.
      transitPoints: transitPts === null ? null : Math.round(transitPts * 10) / 10,
      // Why the stop-based score was not used (the stop file did not load).
      transitUnavailableReason: pmaTransitReason,
      walkabilitySource: hasWalkability ? 'epa' : 'unavailable',
      walkabilityUnavailableReason: hasWalkability ? null
        : (walkabilityUnavailableReason || 'EPA walkability was not available for this site')
    };
  }

  /**
   * Score policy and zoning opportunity.
   *
   * @param {number}  zoningCapacity  - Estimated affordable units permitted by-right.
   * @param {boolean} publicOwnership - True when site is publicly owned.
   * @param {number}  overlayCount    - Number of supportive policy overlays present.
   * @returns {number} 0–100
   */
  function scorePolicy(zoningCapacity, publicOwnership, overlayCount) {
    // Zoning capacity: up to 200 units maps to 50 pts.
    var zc    = _safe(zoningCapacity, 0);
    var zcPts = _clamp((Math.min(zc, 200) / 200) * 50);

    // Public ownership adds 30 pts (land-cost reduction).
    var pubPts = publicOwnership ? 30 : 0;

    // Overlays: each overlay adds 5 pts up to 20 pts maximum.
    var oc      = _safe(overlayCount, 0);
    var ocPts   = _clamp(Math.min(oc, 4) * 5);

    return _clamp(zcPts + pubPts + ocPts);
  }

  /**
   * Score market conditions for affordable housing viability.
   *
   * @param {number} rentTrend       - Annual rent change % (e.g. 0.05 = 5 %).
   * @param {number} jobTrend        - Annual job growth % (e.g. 0.03 = 3 %).
   * @param {number} concentration   - Market concentration index 0–1 (1 = monopoly).
   * @param {number} serviceStrength - 0–1 service-industry employment share.
   * @returns {number} 0–100
   */
  function scoreMarket(rentTrend, jobTrend, concentration, serviceStrength) {
    // Rent growth: 5 %+ annual growth maps to full 30 pts.
    var rt    = _safe(rentTrend, 0);
    var rtPts = _clamp((Math.min(Math.max(rt, 0), 0.05) / 0.05) * 30);

    // Job growth: 3 %+ annual growth maps to full 25 pts.
    var jt    = _safe(jobTrend, 0);
    var jtPts = _clamp((Math.min(Math.max(jt, 0), 0.03) / 0.03) * 25);

    // Low concentration (competitive market) is favorable; penalize monopoly.
    var conc     = _safe(concentration, 0.5);
    var concPts  = _clamp((1 - conc) * 25);

    // Service-industry strength: 30 %+ share → 20 pts (workforce demand signal).
    var ss    = _safe(serviceStrength, 0.20);
    var ssPts = _clamp((Math.min(ss, 0.30) / 0.30) * 20);

    return _clamp(rtPts + jtPts + concPts + ssPts);
  }

  /* ── Main scoring entry point ───────────────────────────────────── */

  /**
   * Compute the composite site selection score.
   *
   * When the data-driven scorers (`scoreDemand`, `scoreAccess`) return
   * `unavailable: true`, their weights are redistributed proportionally
   * across the remaining available components — no fabricated neutral
   * 50 injected into the composite.
   *
   * @param {object} inputs
   * @param {object}  inputs.acs               - ACS aggregate (see scoreDemand).
   * @param {boolean} inputs.qctFlag            - QCT designation.
   * @param {boolean} inputs.ddaFlag            - DDA designation.
   * @param {number}  inputs.fmrRatio           - Market rent / FMR.
   * @param {number}  inputs.nearbySubsidized   - Subsidised units in buffer.
   * @param {number|null} inputs.floodRisk      - 0–3 flood risk level; null = not assessed.
   * @param {number}  inputs.soilScore          - 0–100 soil bearing score.
   * @param {boolean} inputs.cleanupFlag        - Brownfield cleanup required.
   * @param {object}  inputs.amenities          - Distance-to-amenities map (miles).
   * @param {number}  inputs.zoningCapacity     - By-right affordable units.
   * @param {boolean} inputs.publicOwnership    - Site publicly owned.
   * @param {number}  inputs.overlayCount       - Supportive overlays present.
   * @param {number}  inputs.rentTrend          - Annual rent growth rate.
   * @param {number}  inputs.jobTrend           - Annual job growth rate.
   * @param {number}  inputs.concentration      - Market concentration 0–1.
   * @param {number}  inputs.serviceStrength    - Service employment share 0–1.
   * @returns {{
   *   demand_score: number|null,
   *   subsidy_score: number|null,
   *   feasibility_score: number,
   *   access_score: number|null,
   *   policy_score: number,
   *   market_score: number,
   *   final_score: number,
   *   opportunity_band: string,
   *   component_weights: object,
   *   dimensionsAvailable: number,
   *   dimensionsUnavailable: number,
   *   unavailableDimensions: string[],
   *   subsidyUnavailableReason: string|null,
   *   narrative: string
   * }}
   */
  function computeScore(inputs) {
    var i = inputs || {};
    var W = COMPONENT_WEIGHTS;

    var demandResult  = scoreDemand(i.acs);
    var accessResult  = scoreAccess(i.amenities, i.walkabilityCtx, i.transitMetrics, i.walkabilityUnavailableReason);

    // Subsidy, feasibility, policy, market take primitive inputs — a missing
    // flag is the absence of a bonus, not the absence of measurement, so
    // they are always treated as available.
    //
    // Exception: an explicit null designation is unknown, not "not in a
    // QCT/DDA" — see the null-propagation contract at the top of the file.
    var subsidyUnavailableReason = _designationUnknownReason(i);
    var feasibilityFloodUnavailableReason = i.floodRisk === null
      ? (i.floodUnavailableReason || 'FEMA flood zone not assessed for this site (flood layer not loaded or no zone covers it)')
      : null;
    var subsidy_score     = subsidyUnavailableReason
      ? null
      : Math.round(scoreSubsidy(i.qctFlag, i.ddaFlag, i.fmrRatio, i.nearbySubsidized, i.basisBoostEligible));
    var feasibility_score = Math.round(scoreFeasibility(i.floodRisk, i.soilScore, i.cleanupFlag));
    var policy_score      = Math.round(scorePolicy(i.zoningCapacity, i.publicOwnership, i.overlayCount));
    var market_score      = Math.round(scoreMarket(i.rentTrend, i.jobTrend, i.concentration, i.serviceStrength));

    var demand_score = demandResult.unavailable ? null : Math.round(demandResult.score);
    var access_score = accessResult.unavailable ? null : Math.round(accessResult.score);

    // Build the list of contributing components. Unavailable components
    // drop out — their weight is redistributed proportionally across
    // the remaining contributors (same pattern used for rent-pressure
    // in js/market-analysis.js).
    var contributors = [];
    if (!demandResult.unavailable) contributors.push({ key: 'demand',      weight: W.demand,      score: demand_score });
    if (!subsidyUnavailableReason) contributors.push({ key: 'subsidy',     weight: W.subsidy,     score: subsidy_score });
    contributors.push({ key: 'feasibility', weight: W.feasibility, score: feasibility_score });
    if (!accessResult.unavailable) contributors.push({ key: 'access',      weight: W.access,      score: access_score });
    contributors.push({ key: 'policy',      weight: W.policy,      score: policy_score });
    contributors.push({ key: 'market',      weight: W.market,      score: market_score });

    var unavailableDimensions = [];
    if (demandResult.unavailable) unavailableDimensions.push('demand');
    if (subsidyUnavailableReason) unavailableDimensions.push('subsidy');
    if (accessResult.unavailable) unavailableDimensions.push('access');

    var effectiveWeightSum = contributors.reduce(function (s, c) { return s + c.weight; }, 0);
    var weighted = contributors.reduce(function (s, c) { return s + c.score * c.weight; }, 0);
    var final_score = effectiveWeightSum > 0
      ? _clamp(Math.round(weighted / effectiveWeightSum))
      : 0;

    var opportunity_band = _band(final_score);

    var narrative = _buildNarrative(
      final_score, opportunity_band,
      demand_score, subsidy_score, feasibility_score,
      access_score, policy_score, market_score,
      unavailableDimensions
    );
    // Say when access was scored without the stop-based transit score.
    if (!accessResult.unavailable && accessResult.transitUnavailableReason) {
      narrative += ' ' + (accessResult.transitSource === 'unavailable'
        ? 'Neighborhood access is scored without transit: '
        : 'Neighborhood access uses nearest-stop distance for transit: ') +
        accessResult.transitUnavailableReason;
    }
    // Say when feasibility was scored without flood risk.
    if (feasibilityFloodUnavailableReason) {
      narrative += ' Site feasibility is scored without flood risk: ' + feasibilityFloodUnavailableReason + '.';
    }
    // And when it was scored on amenity distances alone, without walkability.
    if (!accessResult.unavailable && accessResult.walkabilityUnavailableReason) {
      narrative += ' Neighborhood access is scored on amenity distances alone, without walkability: ' +
        accessResult.walkabilityUnavailableReason + '.';
    }

    return {
      demand_score:          demand_score,
      subsidy_score:         subsidy_score,
      feasibility_score:     feasibility_score,
      access_score:          access_score,
      policy_score:          policy_score,
      market_score:          market_score,
      final_score:           final_score,
      opportunity_band:      opportunity_band,
      component_weights:     COMPONENT_WEIGHTS,
      dimensionsAvailable:   contributors.length,
      dimensionsUnavailable: unavailableDimensions.length,
      unavailableDimensions: unavailableDimensions,
      subsidyUnavailableReason: subsidyUnavailableReason,
      feasibilityFloodUnavailableReason: feasibilityFloodUnavailableReason,
      accessTransitSource:   accessResult.unavailable ? null : accessResult.transitSource,
      accessTransitUnavailableReason: accessResult.unavailable ? null : (accessResult.transitUnavailableReason || null),
      accessWalkabilitySource: accessResult.unavailable ? null : accessResult.walkabilitySource,
      accessWalkabilityUnavailableReason: accessResult.unavailable ? null : accessResult.walkabilityUnavailableReason,
      narrative:             narrative
    };
  }

  /**
   * Why the QCT/DDA designation is unknown, or null when it is known.
   * Only an explicit null counts as unknown; an absent (undefined) flag keeps
   * its historical meaning of "no bonus" for callers that never pass one.
   * A known `true` on either layer is enough — the basis boost is one election.
   * @private
   */
  function _designationUnknownReason(i) {
    var reason = i.designationUnavailableReason ||
      'QCT/DDA designation unknown (HUD overlay data not loaded)';
    if (i.basisBoostEligible === true || i.qctFlag === true || i.ddaFlag === true) return null;
    if (i.basisBoostEligible === null) return reason;
    if (i.basisBoostEligible === undefined && (i.qctFlag === null || i.ddaFlag === null)) return reason;
    return null;
  }

  /* ── Narrative builder ──────────────────────────────────────────── */

  /**
   * Build a plain-English narrative summarizing the scoring result.
   *
   * When some dimensions are unavailable (null scores), the narrative
   * disclaims this explicitly instead of treating nulls as zeros — a
   * zero would mislead the "top driver" / "risk" ranking.
   *
   * @private
   */
  function _buildNarrative(final, band, demand, subsidy, feasibility, access, policy, market, unavailableDimensions) {
    var parts = [];
    unavailableDimensions = unavailableDimensions || [];

    var availableNote = unavailableDimensions.length > 0
      ? ' (scored on ' + (6 - unavailableDimensions.length) + ' of 6 dimensions — '
          + unavailableDimensions.join(', ') + ' data unavailable)'
      : '';

    parts.push(
      'This site received an overall score of ' + final + '/100' + availableNote + ', ' +
      'placing it in the \u201c' + band + '\u201d opportunity band.'
    );

    // Identify the top driver (highest scoring component). Unavailable
    // components drop out of the ranking rather than being treated as 0.
    var comps = [
      { label: 'housing demand',       score: demand },
      { label: 'subsidy eligibility',  score: subsidy },
      { label: 'physical feasibility', score: feasibility },
      { label: 'neighborhood access',  score: access },
      { label: 'policy environment',   score: policy },
      { label: 'market conditions',    score: market }
    ].filter(function (c) { return c.score != null; })
      .slice().sort(function (a, b) { return b.score - a.score; });

    if (comps.length >= 2) {
      parts.push(
        'The strongest driver is ' + comps[0].label +
        ' (' + comps[0].score + '), followed by ' +
        comps[1].label + ' (' + comps[1].score + ').'
      );
    } else if (comps.length === 1) {
      parts.push('The only available driver is ' + comps[0].label + ' (' + comps[0].score + ').');
    }

    // Flag any component below 40 as a risk.
    var risks = comps.filter(function (c) { return c.score < 40; });
    if (risks.length > 0) {
      var riskLabels = risks.map(function (c) { return c.label; }).join(', ');
      parts.push(
        'Areas requiring attention: ' + riskLabels + '.'
      );
    } else if (comps.length > 0) {
      parts.push('No available components scored below the moderate threshold.');
    }

    return parts.join(' ');
  }

  /**
   * Market tightness score derived from ACS vacancy rate.
   * NOTE: Despite the legacy function name, this measures how fully
   * occupied the existing housing stock is — NOT land availability
   * for new construction. Low vacancy = tight market = demand signal.
   * Function name retained for backward compatibility.
   *
   * @param {object|null} acs - ACS aggregate. Expected key: vacancy_rate (0–1 decimal).
   * @returns {{ score: number|null, unavailable: boolean, reason?: string }}
   *   When `acs` is missing, returns `{ score: null, unavailable: true }`
   *   so the composite can redistribute this dimension's weight.
   */
  function scoreLandSupply(acs) {
    if (!acs || typeof acs !== 'object') {
      return {
        score: null,
        unavailable: true,
        reason: 'ACS vacancy data unavailable'
      };
    }
    // #1163/#1171 — prefer the STR-adjusted rental vacancy proxy when present,
    // then raw RENTAL vacancy (Census HVS convention), then legacy total
    // vacancy. Same 0.10 ceiling as PMAMarketScoring.RENTAL_VACANCY_CEILING:
    // 10%+ vacancy is where lease-up risk and absorption pace begin to
    // materially threaten LIHTC underwriting.
    var adjusted = Number(acs.str_adjusted_rental_vacancy_rate);
    if (acs.str_adjusted_rental_vacancy_rate != null && isFinite(adjusted)) {
      return {
        score: _clamp(Math.round((1 - adjusted / 0.10) * 100)),
        unavailable: false,
        basis: 'rental_vacancy_str_adjusted'
      };
    }
    var rental = Number(acs.rental_vacancy_rate);
    if (acs.rental_vacancy_rate != null && isFinite(rental)) {
      return {
        score: _clamp(Math.round((1 - rental / 0.10) * 100)),
        unavailable: false,
        basis: 'rental_vacancy'
      };
    }
    // Legacy fallback (tract data predating the rental-vacancy fields).
    // ACS small-N suppression now emits null for vacancy_rate. Treat
    // null as unavailable rather than silently defaulting to 5% — the
    // composite redistributes the weight via `unavailable: true`.
    if (acs.vacancy_rate == null) {
      return {
        score: null,
        unavailable: true,
        reason: 'ACS vacancy_rate small-N suppressed'
      };
    }
    var vac = _safe(acs.vacancy_rate, 0.05);
    return {
      score: _clamp(Math.round((1 - vac / 0.10) * 100)),
      unavailable: false,
      basis: 'legacy_total_vacancy'
    };
  }

  /**
   * Enhanced land-supply score that incorporates Bridge assessed land value data.
   * When Bridge data is unavailable, falls back to pure ACS vacancy-based scoring.
   * When ACS is also unavailable, propagates the unavailable flag.
   *
   * @param {object} acs - ACS data (vacancy_rate etc.)
   * @param {object|null} bridgeContext - from BridgeMarketSummary.getLandCostContext()
   *   { tier: 'low'|'moderate'|'high'|'unknown', medianLandValue: number|null, isRural: boolean }
   * @returns {{ score: number|null, unavailable: boolean, reason?: string }}
   */
  function scoreLandSupplyWithBridge(acs, bridgeContext) {
    var baseResult = scoreLandSupply(acs);   // ACS vacancy-rate base score
    if (baseResult.unavailable) return baseResult;

    var base = baseResult.score;
    if (!bridgeContext || bridgeContext.tier === 'unknown') return baseResult;

    // Blend: 60% ACS vacancy signal, 40% Bridge land cost signal
    var landCostScore;
    if (bridgeContext.tier === 'low')      landCostScore = 80;
    else if (bridgeContext.tier === 'moderate') landCostScore = 55;
    else                                       landCostScore = 30;  // 'high'

    // Rural bonus: rural markets have structurally more developable land
    if (bridgeContext.isRural) landCostScore = Math.min(100, landCostScore + 10);

    return {
      score: _clamp(Math.round(base * 0.60 + landCostScore * 0.40)),
      unavailable: false
    };
  }

  /**
   * Enhanced market score blending existing inputs with Bridge transaction velocity.
   * @param bridgeContext - from BridgeMarketSummary.getMarketVelocity()
   *   { transactionCount: number, priceTrendPct: number|null, label: 'active'|'moderate'|'quiet' }
   */
  function scoreMarketWithBridge(rentTrend, jobTrend, concentration, serviceStrength, bridgeContext) {
    var base = scoreMarket(rentTrend, jobTrend, concentration, serviceStrength);
    if (!bridgeContext || !bridgeContext.label || bridgeContext.label === 'unknown') return base;

    // Market velocity bonus/penalty (±10 pts max)
    var velocityAdj = bridgeContext.label === 'active'   ?  8 :
                      bridgeContext.label === 'moderate'  ?  0 :
                     /* quiet */                           -8;

    // Price trend boost (Bridge transaction data, 0-5% trend range)
    var trendAdj = 0;
    if (bridgeContext.priceTrendPct != null) {
      trendAdj = _clamp(Math.round((Math.min(bridgeContext.priceTrendPct / 5, 1)) * 7));
    }

    return _clamp(base + velocityAdj + trendAdj);
  }

  /* ── Expose ─────────────────────────────────────────────────────── */
  window.SiteSelectionScore = {
    COMPONENT_WEIGHTS:         COMPONENT_WEIGHTS,
    scoreDemand:               scoreDemand,
    scoreSubsidy:              scoreSubsidy,
    scoreFeasibility:          scoreFeasibility,
    scoreAccess:               scoreAccess,
    scorePolicy:               scorePolicy,
    scoreMarket:               scoreMarket,
    scoreLandSupply:           scoreLandSupply,
    scoreLandSupplyWithBridge: scoreLandSupplyWithBridge,
    scoreMarketWithBridge:     scoreMarketWithBridge,
    computeScore:              computeScore
  };

}());
