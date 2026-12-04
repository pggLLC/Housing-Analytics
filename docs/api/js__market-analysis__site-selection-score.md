# `js/market-analysis/site-selection-score.js`

js/market-analysis/site-selection-score.js
6-component weighted scoring model for affordable housing site selection.
Exposes window.SiteSelectionScore.

Component weights (must sum to 1.0):
  demand      0.25
  subsidy     0.20
  feasibility 0.15
  access      0.15
  policy      0.15
  market      0.10

## Null-propagation contract (data-unavailable dimensions)

The three "data-driven" scorers — `scoreDemand`, `scoreAccess`,
`scoreLandSupply` — previously returned a neutral `50` when their
input was missing (no ACS aggregate, no amenity distances, etc.).
That silently injected a fabricated "moderate" signal into the
composite score, which for many real sites flipped their opportunity
band (e.g. a pure subsidy+policy site with no ACS data was ranked
identical to a genuinely moderate site). That was dishonest.

Those three scorers now return `{ score: number|null, unavailable:
boolean, reason?: string }`. When any component returns
`unavailable: true`, `computeScore` drops its contribution and
proportionally redistributes its weight across the remaining
available components — the same pattern used for rent-pressure in
`js/market-analysis.js` (see PR #693). The composite output
surfaces `dimensionsAvailable`, `dimensionsUnavailable`, and
`unavailableDimensions` so UI can show "scored on N of 6
dimensions" rather than fake 100% confidence.

The remaining three scorers (`scoreSubsidy`, `scoreFeasibility`,
`scorePolicy`, `scoreMarket`) accept primitive numeric/boolean
inputs and are treated as always-available — a missing flag is
the absence of a bonus, not the absence of measurement.

One exception: a QCT/DDA designation passed as explicit `null`
(HudEgis.checkDesignation() could not tell — layer not loaded or
globally empty) is an unknown, not a "no". Scoring it as "no" would
silently drop up to 40 subsidy points, so `computeScore` marks the
subsidy dimension unavailable, redistributes its weight like the
others, and reports why in `subsidyUnavailableReason`.

## Symbols

### `COMPONENT_WEIGHTS`

@type {object}

### `_clamp(v)`

Clamp a value to [0, 100].
@param {number} v
@returns {number}

### `_safe(v, defaultVal)`

Return `defaultVal` when `v` is null, undefined, or NaN.
@param {*} v
@param {number} defaultVal
@returns {number}

### `_band(score)`

Resolve the opportunityBand helper, preferring window.MAUtils.
@param {number} score
@returns {string}

### `scoreDemand(acs)`

Score the housing demand signal from ACS tract metrics.

The market-analysis controller aggregates an extra signal — the
**severe** cost-burden rate (renters paying ≥50 % of income on
rent). It's a strict subset of the regular cost-burden rate, but
it's a much more specific market-stress signal: severely burdened
renters are at-risk for displacement and represent the deepest
affordability gap. When that field is present in the input,
scoreDemand uses 4 sub-factors. When it's absent (older callers
or test fixtures), scoreDemand falls back to the original
3-factor weighting so historical scores don't shift.

4-factor weights (when severe_burden_rate is present):
  cost_burden_rate    (0–0.45 → 0–40 pts)
  renter_share        (0–0.60 → 0–25 pts)
  poverty_rate        (0–0.20 → 0–15 pts)
  severe_burden_rate  (0–0.25 → 0–20 pts)   NEW
  = 100 pts total

3-factor fallback (back-compat when severe_burden_rate missing):
  cost_burden_rate    (0–0.45 → 0–50 pts)
  renter_share        (0–0.60 → 0–30 pts)
  poverty_rate        (0–0.20 → 0–20 pts)
  = 100 pts total

@param {object|null} acs - Aggregated ACS object.
  Expected keys: cost_burden_rate (0–1), renter_share (0–1),
  poverty_rate (0–1). Optional: severe_burden_rate (0–1).
@returns {{ score: number|null, unavailable: boolean, reason?: string }}
  When `acs` is missing or not an object, returns
  `{ score: null, unavailable: true, reason: 'ACS aggregate unavailable' }`
  so the composite can redistribute this dimension's weight rather than
  scoring the site as "moderate" against a fabricated baseline.

### `scoreSubsidy(qctFlag, ddaFlag, fmrRatio, nearbySubsidized, basis_boost_eligible)`

Score the subsidy eligibility and market positioning.

IRC §42(d)(5)(B) allows projects in QCTs or DDAs to qualify for a basis
boost up to 130% of eligible basis, materially increasing annual credits.
When basis_boost_eligible is provided and true, a unified bonus is awarded.
Otherwise, individual qctFlag / ddaFlag are used for backward compatibility.

@param {boolean|number} qctFlag             - Site is in a QCT (1=yes).
@param {boolean|number} ddaFlag             - Site is in a DDA (1=yes).
@param {number}         fmrRatio            - Market rent ÷ FMR (Fair Market Rent).
@param {number}         nearbySubsidized    - Count of subsidised units within buffer.
@param {boolean}        basis_boost_eligible - Site qualifies for IRC §42(d)(5)(B) basis boost.
@returns {number} 0–100

### `scoreFeasibility(floodRisk, soilScore, cleanupFlag)`

Score the physical site feasibility — INDICATOR ONLY.

NOTE: "soilScore" is actually derived from CDC Environmental Justice
Index (EJI) environmental burden, NOT from geotechnical soil data.
A high EJI burden → low "soil" score. This is a proxy for
environmental risk, not foundation engineering suitability.

These scores are directional flags from public data. They do NOT
replace Phase I ESA, geotechnical survey, or FEMA LOMA determination.

@param {number|null} floodRisk - 0 (none) – 3 (high); FEMA zone indicator. null = not assessed (component excluded).
@param {number}  soilScore   - 0–100; EJI environmental burden proxy (NOT geotechnical).
@param {boolean} cleanupFlag - True when EJI burden is in high percentile.
@returns {number} 0–100

### `scoreAccess(amenities, walkabilityCtx, transitMetrics, walkabilityUnavailableReason)`

Score neighborhood amenity access, optionally blended with EPA SLD
walkability and bikeability scores.

Without walkability context: pure distance-based scoring (backward compatible).
With walkability context: 55% distance + 25% walkability + 20% bikeability.

@param {object|null} amenities - Distances in miles.
  Keys: grocery, transit, parks, healthcare, schools.
@param {object|null} [walkabilityCtx] - From EpaWalkability.getScores().
  Keys: walkScore (0-100), bikeScore (0-100). When absent, the access
  score is the distance score alone and the result carries
  walkabilitySource 'unavailable' plus walkabilityUnavailableReason.
@param {object|null} [transitMetrics] - From PMATransit.getTransitJustification().
  The stop-based PMA transit score. Keys:
    transitAccessibilityScore (0-100 | null) — from calculateTransitScore():
      confirmed transit stops by distance tier (the QAP TOD distance and
      the zone radius in data/policy/thiz-map-status.json), blended
      with the EPA SLD index where available. null when the stop file
      or the status file did not load.
    transitUnavailableReason (string|null) — why the score is null.
    nearbyStopCount (number|null) — confirmed stops within the QAP TOD distance
    hasHighFrequencyService (null) — the stop file has no frequency data
  A numeric score replaces the distance-based 25-pt transit component.
  A null score with a reason falls back to the nearest-stop distance
  when there is one, and otherwise leaves transit out of the access
  score (the other components are rescaled to 100) — never a 0.
@returns {{ score: number|null, unavailable: boolean, reason?: string }}
  When `amenities` is missing or not an object, returns
  `{ score: null, unavailable: true, reason: 'amenity distances unavailable' }`
  so the composite can redistribute this dimension's weight.

### `scorePolicy(zoningCapacity, publicOwnership, overlayCount)`

Score policy and zoning opportunity.

@param {number}  zoningCapacity  - Estimated affordable units permitted by-right.
@param {boolean} publicOwnership - True when site is publicly owned.
@param {number}  overlayCount    - Number of supportive policy overlays present.
@returns {number} 0–100

### `scoreMarket(rentTrend, jobTrend, concentration, serviceStrength)`

Score market conditions for affordable housing viability.

@param {number} rentTrend       - Annual rent change % (e.g. 0.05 = 5 %).
@param {number} jobTrend        - Annual job growth % (e.g. 0.03 = 3 %).
@param {number} concentration   - Market concentration index 0–1 (1 = monopoly).
@param {number} serviceStrength - 0–1 service-industry employment share.
@returns {number} 0–100

### `computeScore(inputs)`

Compute the composite site selection score.

When the data-driven scorers (`scoreDemand`, `scoreAccess`) return
`unavailable: true`, their weights are redistributed proportionally
across the remaining available components — no fabricated neutral
50 injected into the composite.

@param {object} inputs
@param {object}  inputs.acs               - ACS aggregate (see scoreDemand).
@param {boolean} inputs.qctFlag            - QCT designation.
@param {boolean} inputs.ddaFlag            - DDA designation.
@param {number}  inputs.fmrRatio           - Market rent / FMR.
@param {number}  inputs.nearbySubsidized   - Subsidised units in buffer.
@param {number|null} inputs.floodRisk      - 0–3 flood risk level; null = not assessed.
@param {number}  inputs.soilScore          - 0–100 soil bearing score.
@param {boolean} inputs.cleanupFlag        - Brownfield cleanup required.
@param {object}  inputs.amenities          - Distance-to-amenities map (miles).
@param {number}  inputs.zoningCapacity     - By-right affordable units.
@param {boolean} inputs.publicOwnership    - Site publicly owned.
@param {number}  inputs.overlayCount       - Supportive overlays present.
@param {number}  inputs.rentTrend          - Annual rent growth rate.
@param {number}  inputs.jobTrend           - Annual job growth rate.
@param {number}  inputs.concentration      - Market concentration 0–1.
@param {number}  inputs.serviceStrength    - Service employment share 0–1.
@returns {{
  demand_score: number|null,
  subsidy_score: number|null,
  feasibility_score: number,
  access_score: number|null,
  policy_score: number,
  market_score: number,
  final_score: number,
  opportunity_band: string,
  component_weights: object,
  dimensionsAvailable: number,
  dimensionsUnavailable: number,
  unavailableDimensions: string[],
  subsidyUnavailableReason: string|null,
  narrative: string
}}

### `_designationUnknownReason(i)`

Why the QCT/DDA designation is unknown, or null when it is known.
Only an explicit null counts as unknown; an absent (undefined) flag keeps
its historical meaning of "no bonus" for callers that never pass one.
A known `true` on either layer is enough — the basis boost is one election.
@private

### `_buildNarrative(final, band, demand, subsidy, feasibility, access, policy, market, unavailableDimensions)`

Build a plain-English narrative summarizing the scoring result.

When some dimensions are unavailable (null scores), the narrative
disclaims this explicitly instead of treating nulls as zeros — a
zero would mislead the "top driver" / "risk" ranking.

@private

### `scoreLandSupply(acs)`

Market tightness score derived from ACS vacancy rate.
NOTE: Despite the legacy function name, this measures how fully
occupied the existing housing stock is — NOT land availability
for new construction. Low vacancy = tight market = demand signal.
Function name retained for backward compatibility.

@param {object|null} acs - ACS aggregate. Expected key: vacancy_rate (0–1 decimal).
@returns {{ score: number|null, unavailable: boolean, reason?: string }}
  When `acs` is missing, returns `{ score: null, unavailable: true }`
  so the composite can redistribute this dimension's weight.

### `scoreLandSupplyWithBridge(acs, bridgeContext)`

Enhanced land-supply score that incorporates Bridge assessed land value data.
When Bridge data is unavailable, falls back to pure ACS vacancy-based scoring.
When ACS is also unavailable, propagates the unavailable flag.

@param {object} acs - ACS data (vacancy_rate etc.)
@param {object|null} bridgeContext - from BridgeMarketSummary.getLandCostContext()
  { tier: 'low'|'moderate'|'high'|'unknown', medianLandValue: number|null, isRural: boolean }
@returns {{ score: number|null, unavailable: boolean, reason?: string }}

### `scoreMarketWithBridge(rentTrend, jobTrend, concentration, serviceStrength, bridgeContext)`

Enhanced market score blending existing inputs with Bridge transaction velocity.
@param bridgeContext - from BridgeMarketSummary.getMarketVelocity()
  { transactionCount: number, priceTrendPct: number|null, label: 'active'|'moderate'|'quiet' }
