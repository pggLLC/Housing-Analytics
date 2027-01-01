# `js/lihtc-deal-predictor.js`

js/lihtc-deal-predictor.js
LIHTC Deal Predictor — concept-level recommendation engine.

Generates planning-level recommendations (4% vs 9%, concept type, unit/AMI
mix, indicative capital stack) based on site analysis, PMA results, housing
needs, and market conditions.

Non-goals (explicitly documented):
  - Does NOT underwrite individual projects (no investor-level pro forma)
  - Does NOT predict CHFA QAP award (no competitive scoring model)
  - Approximates eligible basis at 85% of TDC; actual eligible basis requires full
    cost-certification review excluding land, permanent fees, and non-depreciable items
  - Does NOT model permanent debt underwriting (DSCR, LTV)
  - Does NOT finalize capital stack (conceptual outline only)

Usage:
  var rec = LIHTCDealPredictor.predictConcept(inputs);
  // rec.recommendedExecution → '9%' | '4%' | 'Either'
  // rec.conceptType         → 'family' | 'seniors' | 'mixed-use' | 'supportive'
  // rec.confidence          → 'high' | 'medium' | 'low'

Exposed as window.LIHTCDealPredictor (browser) and module.exports (Node/test).

@typedef {Object} DealInputs
@property {string}   [geoid]                — 5-digit county FIPS
@property {number}   [pmaScore]             — PMA site score 0–100
@property {string}   [pmaConfidence]        — 'high'|'medium'|'low'
@property {number}   [proposedUnits]        — total proposed units
@property {number}   [ami30UnitsNeeded]     — units needed at 30% AMI (HNA gap)
@property {string}   [ami30Scope]           — 'area' (a county or HNA shortfall) | 'project' (the building's own 30% AMI units)
@property {number}   [ami50UnitsNeeded]     — units needed at 31–50% AMI (a band, not "at or below 50%")
@property {number}   [ami60UnitsNeeded]     — units needed at 51–60% AMI (a band; see amiShortfallFromCounty)
@property {Object}   [amiGapCumulative]     — { '30','50','60' } shortfall at or below each threshold, for the need notes
@property {number}   [need20yr]             — 20-year housing need, one unsplit total (need notes only)
@property {Object}   [mixContext]           — buildMixContext() result; defaults to the files this module loads
@property {number}   [totalUndersupply]     — total affordable unit gap
@property {number}   [competitiveSetSize]   — LIHTC projects within 1 mile
@property {boolean}  [isQct]                — Qualified Census Tract flag
@property {boolean}  [isDda]                — Difficult Development Area flag
@property {number}   [softFundingAvailable] — estimated local soft $ available
@property {number}   [marketVacancy]        — area rental vacancy rate (0–1)
@property {number}   [medianRentToIncome]   — rent-to-income ratio (0–1)
@property {boolean}  [seniorsDemand]        — senior housing demand signal
@property {boolean}  [supportiveNeed]       — supportive housing need signal
@property {string}   [dataVintage]          — ISO date of source data
@property {boolean}  [pabCapAvailable]      — PAB volume cap pre-allocated for 4% execution
@property {Object}   [fmrData]              — HUD FMR data { oneBedroomFMR, twoBedroomFMR, threeBedroomFMR }
@property {number}   [chfaHistoricalAwards] — # of prior CHFA awards in this county (last 5 yrs)
@property {number}   [countyAffordabilityGap] — county-level affordability gap score 0–100

@typedef {Object} DealRecommendation
@property {string}   recommendedExecution   — '9%' | '4%' | 'Either'
@property {string}   conceptType            — 'family'|'seniors'|'mixed-use'|'supportive'
@property {Object}   suggestedUnitMix       — { studio, oneBR, twoBR, threeBR, fourBRPlus }
@property {Object}   suggestedAMIMix        — { ami30, ami40, ami50, ami60 } unit counts
@property {Object}   indicativeCapitalStack — equity, firstMortgage, localSoft, stateSoft, deferredFee, gap
@property {string[]} keyRationale           — decision factors
@property {string[]} keyRisks              — identified risks
@property {string[]} caveats               — limitations/disclaimers
@property {string}   confidence            — 'high' | 'medium' | 'low'
@property {string}   confidenceBadge       — emoji badge for UI display
@property {string}   alternativePath       — description of the alternate credit type path
@property {Object}   scenarioSensitivity   — sensitivity ranges for key risk factors
@property {Object}   chfaAwardContext       — CHFA historical award context for county

## Symbols

### `_loadAssumptions()`

Load non-pricing assumptions from data/policy/lihtc-assumptions.json and
current equity pricing from data/market/novogradac-equity-pricing.json.
The assumptions file may document synced fallback pricing, but it must not
override the centralized constants or the Novogradac benchmark.

### `whenMixDataReady()`

Resolves once the mix-check files have loaded (or failed); browser only.

### `amiShortfallFromCounty(county)`

The county AMI gap file (data/co_ami_gap_by_county.json) gives each threshold
as units minus households AT OR BELOW it, so the ≤30, ≤50 and ≤60 figures
overlap: summing them counts the ≤30% households three times. This returns
the shortfalls as they are (amiGapCumulative) and as non-overlapping bands
(ami30/50/60UnitsNeeded) whose sum is the largest of the three shortfalls.
A band whose cumulative shortfall falls (cheaper homes missing, not the
band's own) adds nothing. Unknown thresholds stay null.

### `buildMixContext(files, countyFips)`

Everything the mix check needs for one county, read from the files in
MIX_FILES (plus the underwriting rules). Pure: tests pass the files in.
A file or record that is missing leaves its part null, never 0.

### `_getHardCostPerUnit(units)`

The cost a home before the developer fee, from the Deal Calculator's starting all-in cost a home: the median of the
Colorado tax credit applications of the last two years whose cost is published, carried to the credit year by the
multifamily construction price index (js/deal-start-cost.js, Methods #m-quick-cost). The card's total cost for a
project of this size then equals the full calculator's starting cost. Until 29 Dec 2026 the card used an unsourced
$275,000 hard cost (a March 2026 screening figure, $260,000 to $310,000 by concept), plus 22% soft cost and the fee,
times an unsourced county factor (0.75 plains to 1.35 Pitkin): on the 32 applications the start rule reads it ran
about 23% low, against an 11% typical miss and no lean for the start rule left one out at a time. The start rule
has no county factor: Western Slope and rural applications ran about 6% below the statewide middle, too few to
prove a difference (js/deal-start-cost.js).

@param {number} units  homes in the project (the developer fee share depends on it)
@returns {{value:number|null, allIn:number|null, source:string, multiplier:number}}

### `_getEligibleBasisPct()`

Return eligible basis percentage, preferring COHO_DEFAULTS when available.

### `_computeAMIxUnitMatrix(amiMix, unitMix, conceptType)`

Cross-tabulate AMI tier × bedroom count.

CHFA's QAP, the carryover allocation, and the 8609 form all require
a 2D matrix of (AMI tier, bedroom count) → unit count. Per-unit rent
caps depend on BOTH axes — a 30% AMI 2-BR has a different max rent
than a 60% AMI 2-BR — so two flat distributions can't be reconciled
without joining them.

Allocation method (2026-05-25):
  1. Start from the bedroom marginal % for the concept type.
  2. CHFA preference is that DEEPER AMI tiers get LARGER bedrooms
     (3-BR families have the lowest income; studios at 60% AMI are
     typical singles). Apply a small skew that shifts the 3-BR
     share toward lower AMI and the studio share toward higher AMI.
  3. Quota-allocate each AMI tier's units across bedroom types
     using the skewed % so row sums match the AMI marginal exactly.
  4. Reconcile column sums to the bedroom marginal totals — any
     drift from skewing/rounding ends up in the largest cell.

Returns a matrix object the renderer can drop into a single table.

@param {{ami30,ami40,ami50,ami60}} amiMix  - AMI tier marginals
@param {{studio,oneBR,twoBR,threeBR,fourBRPlus}} unitMix - bedroom marginals
@param {string} conceptType                - family|seniors|mixed-use|supportive
@returns {{tiers:Array, totals:Object, methodology:string}}

### `_computeMixCheck(inputs, amiMix, conceptType, matrix)`

The need notes and the 15-year pencil test (js/mix-check.js) for the
recommended AMI mix. The typical mix itself is unchanged; this says what
the homes-short counts miss and whether the mix pays its own way.
Returns { notes, workforce, burden, pencil, sentence, tierLines,
assumptionsText, sources } or { unavailableReason, pending }.

### `predictConcept(inputs)`

Generate a concept-level LIHTC recommendation.

@param {DealInputs} inputs
@returns {DealRecommendation}

### `predict(inputs)`

Legacy predict function — returns DealScore-shaped object for
backward compatibility with any callers using the old stub interface.

@param {Object} inputs
@returns {Object}
