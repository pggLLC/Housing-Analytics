/**
 * js/lihtc-deal-predictor.js
 * LIHTC Deal Predictor — concept-level recommendation engine.
 *
 * Generates planning-level recommendations (4% vs 9%, concept type, unit/AMI
 * mix, indicative capital stack) based on site analysis, PMA results, housing
 * needs, and market conditions.
 *
 * Non-goals (explicitly documented):
 *   - Does NOT underwrite individual projects (no investor-level pro forma)
 *   - Does NOT predict CHFA QAP award (no competitive scoring model)
 *   - Approximates eligible basis at 85% of TDC; actual eligible basis requires full
 *     cost-certification review excluding land, permanent fees, and non-depreciable items
 *   - Does NOT model permanent debt underwriting (DSCR, LTV)
 *   - Does NOT finalize capital stack (conceptual outline only)
 *
 * Usage:
 *   var rec = LIHTCDealPredictor.predictConcept(inputs);
 *   // rec.recommendedExecution → '9%' | '4%' | 'Either'
 *   // rec.conceptType         → 'family' | 'seniors' | 'mixed-use' | 'supportive'
 *   // rec.confidence          → 'high' | 'medium' | 'low'
 *
 * Exposed as window.LIHTCDealPredictor (browser) and module.exports (Node/test).
 *
 * @typedef {Object} DealInputs
 * @property {string}   [geoid]                — 5-digit county FIPS
 * @property {number}   [pmaScore]             — PMA site score 0–100
 * @property {string}   [pmaConfidence]        — 'high'|'medium'|'low'
 * @property {number}   [proposedUnits]        — total proposed units
 * @property {number}   [ami30UnitsNeeded]     — units needed at 30% AMI (HNA gap)
 * @property {string}   [ami30Scope]           — 'area' (a county or HNA shortfall) | 'project' (the building's own 30% AMI units)
 * @property {number}   [ami50UnitsNeeded]     — units needed at 31–50% AMI (a band, not "at or below 50%")
 * @property {number}   [ami60UnitsNeeded]     — units needed at 51–60% AMI (a band; see amiShortfallFromCounty)
 * @property {Object}   [amiGapCumulative]     — { '30','50','60' } shortfall at or below each threshold, for the need notes
 * @property {number}   [need20yr]             — 20-year housing need, one unsplit total (need notes only)
 * @property {Object}   [mixContext]           — buildMixContext() result; defaults to the files this module loads
 * @property {number}   [totalUndersupply]     — total affordable unit gap
 * @property {number}   [competitiveSetSize]   — LIHTC projects within 1 mile
 * @property {boolean}  [isQct]                — Qualified Census Tract flag
 * @property {boolean}  [isDda]                — Difficult Development Area flag
 * @property {number}   [softFundingAvailable] — estimated local soft $ available
 * @property {number}   [marketVacancy]        — area rental vacancy rate (0–1)
 * @property {number}   [medianRentToIncome]   — rent-to-income ratio (0–1)
 * @property {boolean}  [seniorsDemand]        — senior housing demand signal
 * @property {boolean}  [supportiveNeed]       — supportive housing need signal
 * @property {string}   [dataVintage]          — ISO date of source data
 * @property {boolean}  [pabCapAvailable]      — PAB volume cap pre-allocated for 4% execution
 * @property {Object}   [fmrData]              — HUD FMR data { oneBedroomFMR, twoBedroomFMR, threeBedroomFMR }
 * @property {number}   [chfaHistoricalAwards] — # of prior CHFA awards in this county (last 5 yrs)
 * @property {number}   [countyAffordabilityGap] — county-level affordability gap score 0–100
 *
 * @typedef {Object} DealRecommendation
 * @property {string}   recommendedExecution   — '9%' | '4%' | 'Either'
 * @property {string}   conceptType            — 'family'|'seniors'|'mixed-use'|'supportive'
 * @property {Object}   suggestedUnitMix       — { studio, oneBR, twoBR, threeBR, fourBRPlus }
 * @property {Object}   suggestedAMIMix        — { ami30, ami40, ami50, ami60 } unit counts
 * @property {Object}   indicativeCapitalStack — equity, firstMortgage, localSoft, stateSoft, deferredFee, gap
 * @property {string[]} keyRationale           — decision factors
 * @property {string[]} keyRisks              — identified risks
 * @property {string[]} caveats               — limitations/disclaimers
 * @property {string}   confidence            — 'high' | 'medium' | 'low'
 * @property {string}   confidenceBadge       — emoji badge for UI display
 * @property {string}   alternativePath       — description of the alternate credit type path
 * @property {Object}   scenarioSensitivity   — sensitivity ranges for key risk factors
 * @property {Object}   chfaAwardContext       — CHFA historical award context for county
 */

(function (root, factory) {
  'use strict';
  /* istanbul ignore next */
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.LIHTCDealPredictor = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ── Constants ───────────────────────────────────────────────────── */

  var DISCLAIMER = 'Concept-level recommendation only. Requires CHFA pre-screening, ' +
    'syndicator validation, and local soft-fund confirmation. This tool does not ' +
    'constitute underwriting, legal, or investment advice. Actual LIHTC award outcomes ' +
    'depend on CHFA QAP scoring, market conditions, subsidy availability, and factors ' +
    'not modeled here. Always engage a qualified LIHTC syndicator and attorney before proceeding.';

  var _coho = (typeof window !== 'undefined' && window.COHO_DEFAULTS) || {};

  var DEFAULT_ASSUMPTIONS = {
    creditRate9Pct:           _coho.creditRate9Pct  || 0.09,
    creditRate4Pct:           _coho.creditRate4Pct  || 0.04,
    equityPrice9Pct:          _coho.equityPrice9Pct || 0.82,
    equityPrice4Pct:          _coho.equityPrice4Pct || 0.81,
    // Same figure as data/policy/lihtc-assumptions.json hardCostPerUnit.family,
    // so a failed fetch does not swing the cost 27% with nothing on screen.
    hardCostPerUnit:          275000,
    softCostPct:              0.22,
    devFeePct:                0.15,
    eligibleBasisPct:         _coho.eligibleBasisPct || 0.85,
    saturationLowThreshold:   1,
    saturationMedThreshold:   3,
    saturationHighThreshold:  5,
    pmaStrongThreshold:       70,
    pmaModerateThreshold:     50,
    // Calibrated on CHFA's own allocations, 2019-2025 (data/chfa-lihtc.json,
    // 275 deals with a 4% or 9% credit): "70+ homes -> 4%" names the credit
    // CHFA allocated for 217 of 275; the earlier 100 cut-off got 182 counting "Either" as 4%. Half of
    // Colorado's 4% deals are under 100 homes, most paired with state credit.
    // test/lihtc-deal-predictor-backtest.test.js re-runs that comparison.
    fourPctMinUnits:          70,
    // CHFA's per-project limit on annual federal 9% credit. The adopted value
    // lives in data/policy/lihtc-underwriting-rules.json (credit_cap_federal_9pct,
    // QAP Section 3.L) and replaces this one when it loads; a test pins the two
    // together.
    nineCreditAnnualCap:      1700000,
    deepAffordabilityPct:     0.25
  };

  /* ── Hard costs by concept type (loaded from lihtc-assumptions.json) ── */
  var _hardCostByConcept = null;
  var _assumptionsLoaded = false;
  var _assumptionsPromise = null;

  function _numOrNull(value) {
    var n = Number(value);
    return isFinite(n) && n > 0 ? n : null;
  }

  function _getEquityPricingDefaults() {
    return {
      credit_9pct: DEFAULT_ASSUMPTIONS.equityPrice9Pct,
      credit_4pct: DEFAULT_ASSUMPTIONS.equityPrice4Pct
    };
  }

  function _applyNovogradacPricingDefaults(doc) {
    var nat = doc && doc.pricing && doc.pricing.national_avg;
    var co = doc && doc.pricing && doc.pricing.by_state && doc.pricing.by_state.CO;
    var nine = _numOrNull(nat && nat.credit_9pct);
    // 4% starts at Novogradac's Colorado median when published, as the Deal Calculator does (paul, deal math deep dive 2).
    var four = _numOrNull(co && co.median_all_credits) || _numOrNull(nat && nat.credit_4pct);
    if (!nine || !four) return false;
    DEFAULT_ASSUMPTIONS.equityPrice9Pct = nine;
    DEFAULT_ASSUMPTIONS.equityPrice4Pct = four;
    return true;
  }

  function _applyUnderwritingRules(doc) {
    // CHFA 2027-28 QAP 3.M.3 developer fee limit by size: 12% at 51 homes or more, 15% at 50 or fewer. Before deep dive 2
    // the card used 15% at every size, about $0.6M too much on a 60-home deal (deal math deep dive 2, finding 4).
    var fee = doc && doc.rules && doc.rules.developer_fee_limit;
    DEFAULT_ASSUMPTIONS.devFeeTiers = fee && fee.status === 'adopted' && Array.isArray(fee.tiers) ? fee.tiers : null;
    var rule = doc && doc.rules && doc.rules.credit_cap_federal_9pct;
    var cap = rule && rule.status === 'adopted' ? _numOrNull(rule.annual_cap) : null;
    if (!cap) return false;
    DEFAULT_ASSUMPTIONS.nineCreditAnnualCap = cap;
    return true;
  }

  // The developer fee share for a project of this many homes: the rules file's tier when loaded, else the flat default.
  function _devFeePct(units) {
    var tiers = DEFAULT_ASSUMPTIONS.devFeeTiers, n = Number(units);
    if (tiers && Number.isFinite(n) && n > 0) {
      for (var i = 0; i < tiers.length; i++) {
        var t = tiers[i];
        if (n >= (t.min_units || 0) && (t.max_units == null || n <= t.max_units) && Number.isFinite(Number(t.pct))) return Number(t.pct);
      }
    }
    return DEFAULT_ASSUMPTIONS.devFeePct;
  }

  function _resetPricingDefaultsForTest() {
    DEFAULT_ASSUMPTIONS.equityPrice9Pct = _coho.equityPrice9Pct || 0.82;
    DEFAULT_ASSUMPTIONS.equityPrice4Pct = _coho.equityPrice4Pct || 0.81;
    return _getEquityPricingDefaults();
  }

  function _assetUrl(path) {
    return (typeof window !== 'undefined' && typeof window.resolveAssetUrl === 'function')
      ? window.resolveAssetUrl(path)
      : path;
  }

  function _fetchJson(path) {
    return fetch(_assetUrl(path)).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  /**
   * Load non-pricing assumptions from data/policy/lihtc-assumptions.json and
   * current equity pricing from data/market/novogradac-equity-pricing.json.
   * The assumptions file may document synced fallback pricing, but it must not
   * override the centralized constants or the Novogradac benchmark.
   */
  function _loadAssumptions() {
    if (_assumptionsPromise) return _assumptionsPromise;
    // Only attempt in browser context
    if (typeof fetch !== 'function') {
      _assumptionsLoaded = true;
      return (_assumptionsPromise = Promise.resolve());
    }
    _assumptionsPromise = Promise.all([
      _fetchJson('data/policy/lihtc-assumptions.json').catch(function (err) {
        console.warn('[LIHTCDealPredictor] Could not load lihtc-assumptions.json, using defaults:', err);
        return null;
      }),
      _fetchJson('data/market/novogradac-equity-pricing.json').catch(function (err) {
        console.warn('[LIHTCDealPredictor] Could not load Novogradac equity pricing benchmark, using constants:', err);
        return null;
      }),
      _fetchJson('data/policy/lihtc-underwriting-rules.json').catch(function (err) {
        console.warn('[LIHTCDealPredictor] Could not load CHFA underwriting rules, using the 9% cap constant:', err);
        return null;
      })
    ]).then(function (results) {
      var data = results[0] || {};
      var benchmark = results[1] || null;
      _applyUnderwritingRules(results[2]);
      _mixFiles.underwritingRules = results[2] || null;
      if (data.hardCostPerUnit && typeof data.hardCostPerUnit === 'object') {
        _hardCostByConcept = {
          family:      data.hardCostPerUnit.family      || DEFAULT_ASSUMPTIONS.hardCostPerUnit,
          seniors:     data.hardCostPerUnit.seniors      || DEFAULT_ASSUMPTIONS.hardCostPerUnit,
          'mixed-use': data.hardCostPerUnit.mixedUse     || DEFAULT_ASSUMPTIONS.hardCostPerUnit,
          supportive:  data.hardCostPerUnit.supportive   || DEFAULT_ASSUMPTIONS.hardCostPerUnit
        };
      }
      if (data.softCostPct)  DEFAULT_ASSUMPTIONS.softCostPct = data.softCostPct;
      if (data.devFeePct)    DEFAULT_ASSUMPTIONS.devFeePct    = data.devFeePct;
      _applyNovogradacPricingDefaults(benchmark);
      _assumptionsLoaded = true;
      console.log('[LIHTCDealPredictor] Loaded assumptions and equity pricing defaults');
    }).catch(function (err) {
      console.warn('[LIHTCDealPredictor] Could not load predictor defaults, using constants:', err);
      _assumptionsLoaded = true;
    });
    return _assumptionsPromise;
  }

  // Kick off loading immediately in browser context
  if (typeof window !== 'undefined') { _loadAssumptions(); }

  /* ── Mix check data: need beyond the homes-short counts, and the pencil ── */

  // Files the mix check reads beside the recommendation (js/mix-check.js). The
  // CHFA underwriting rules come from the load above, so they are fetched once.
  var MIX_FILES = {
    chfaLimits:   'data/chfa-income-rent-limits-2026.json',
    countyChas:   'data/market/chas_co.json',
    fundingGuide: 'data/policy/co-developer-funding-guide.json',
    zori:         'data/market/zori_rents_co.json',
    fmr:          'data/hud-fmr-income-limits.json'
  };
  var _mixFiles = {};
  var _mixPromise = null;

  function _mixCheckLib() {
    if (typeof window !== 'undefined' && window.MixCheck) return window.MixCheck;
    if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
      try { return require('./mix-check.js'); } catch (_) { return null; }
    }
    return null;
  }

  /** Resolves once the mix-check files have loaded (or failed); browser only. */
  function whenMixDataReady() {
    if (_mixPromise) return _mixPromise;
    if (typeof fetch !== 'function') return (_mixPromise = Promise.resolve(false));
    var keys = Object.keys(MIX_FILES);
    _mixPromise = Promise.all([_loadAssumptions()].concat(keys.map(function (k) {
      return _fetchJson(MIX_FILES[k]).catch(function () { return null; });
    }))).then(function (res) {
      keys.forEach(function (k, i) { _mixFiles[k] = res[i + 1]; });
      _mixFiles.loaded = true;
      return true;
    });
    return _mixPromise;
  }
  if (typeof window !== 'undefined') { whenMixDataReady(); }

  function _shortfall(v) {
    if (v === null || v === undefined || v === '') return null;
    var n = Number(v);
    return Number.isFinite(n) ? Math.max(0, -n) : null;
  }

  /**
   * The county AMI gap file (data/co_ami_gap_by_county.json) gives each threshold
   * as units minus households AT OR BELOW it, so the ≤30, ≤50 and ≤60 figures
   * overlap: summing them counts the ≤30% households three times. This returns
   * the shortfalls as they are (amiGapCumulative) and as non-overlapping bands
   * (ami30/50/60UnitsNeeded) whose sum is the largest of the three shortfalls.
   * A band whose cumulative shortfall falls (cheaper homes missing, not the
   * band's own) adds nothing. Unknown thresholds stay null.
   */
  function amiShortfallFromCounty(county) {
    var g = (county && county.gap_units_minus_households_le_ami_pct) || null;
    if (!g) return null;
    var s30 = _shortfall(g['30']), s50 = _shortfall(g['50']), s60 = _shortfall(g['60']);
    if (s30 === null && s50 === null && s60 === null) return null;
    // A band is only known when every cheaper threshold is known too.
    var top30 = s30;
    var top50 = (s30 === null || s50 === null) ? null : Math.max(s30, s50);
    return {
      ami30UnitsNeeded: s30,
      ami50UnitsNeeded: (s50 === null || top30 === null) ? null : Math.max(0, s50 - top30),
      ami60UnitsNeeded: (s60 === null || top50 === null) ? null : Math.max(0, s60 - top50),
      amiGapCumulative: { '30': s30, '50': s50, '60': s60 }
    };
  }

  // Unit-mix bedroom keys → CHFA max_rents keys.
  var BED_KEYS = { studio: '0br', oneBR: '1br', twoBR: '2br', threeBR: '3br', fourBRPlus: '4br' };
  var BED_NAMES = { studio: 'studio', oneBR: '1BR', twoBR: '2BR', threeBR: '3BR', fourBRPlus: '4BR' };

  var BAND_LABELS = { '31to50': '31–50% AMI', '51to80': '51–80% AMI', '81to100': '81–100% AMI' };

  /**
   * Everything the mix check needs for one county, read from the files in
   * MIX_FILES (plus the underwriting rules). Pure: tests pass the files in.
   * A file or record that is missing leaves its part null, never 0.
   */
  function buildMixContext(files, countyFips) {
    var M = _mixCheckLib();
    files = files || {};
    var fips = countyFips ? String(countyFips).padStart(5, '0') : null;
    if (!M || !fips || !/^08\d{3}$/.test(fips)) return null;
    var lim = ((files.chfaLimits && files.chfaLimits.counties) || []).find(function (c) { return c.fips === fips; }) || null;
    var limits = {}, limitsByBed = {};
    M.TIERS.forEach(function (t) {
      var r = lim && lim.regular_tiers && lim.regular_tiers[t];
      var v = r && r.max_rents ? _numOrNull(r.max_rents['2br']) : null;
      if (v !== null) limits[t] = v;
      if (r && r.max_rents) {
        limitsByBed[t] = {};
        Object.keys(BED_KEYS).forEach(function (b) { limitsByBed[t][b] = _numOrNull(r.max_rents[BED_KEYS[b]]); });
      }
    });
    var chas = ((files.countyChas && files.countyChas.records) || []).find(function (r) { return r.fips === fips; }) || null;
    var bands = [];
    if (chas && chas.renter_hh_by_ami) {
      Object.keys(BAND_LABELS).forEach(function (k) {
        var b = chas.renter_hh_by_ami[k];
        var share = b ? _optionalNumber(b.pct_cost_burdened_30) : null;
        if (b) bands.push({ key: k, label: BAND_LABELS[k], households: _optionalNumber(b.total), burdenedPct: share === null ? null : share * 100 });
      });
    }
    var fmr = ((files.fmr && files.fmr.counties) || []).find(function (c) { return c.fips === fips; }) || null;
    var zori = files.zori && files.zori.counties ? files.zori.counties[fips] : null;
    var rents = [];
    if (fmr && fmr.fmr) rents.push({ kind: 'fmr2br', rent: fmr.fmr.two_br });
    if (zori) rents.push({ kind: 'zori', rent: zori.rent });
    var mihtc = ((files.fundingGuide && files.fundingGuide.programs) || []).find(function (p) { return p && p.id === 'chfa-mihtc'; }) || null;
    var chasMeta = (files.countyChas && files.countyChas.meta) || {};
    var limMeta = (files.chfaLimits && files.chfaLimits.meta) || {};
    return {
      countyFips: fips,
      countyName: (lim && lim.county_name) || (chas && chas.name) || null,
      limits: limits,
      limitsByBed: limitsByBed,
      lim70: limits['70'] === undefined ? null : limits['70'],
      lim80: limits['80'] === undefined ? null : limits['80'],
      ruralResort: lim ? !!lim.rural_resort : false,
      burdenBands: bands,
      rentRange: M.rentRange(rents),
      mihtc: mihtc ? { name: mihtc.name } : null,
      rules: files.underwritingRules || null,
      sources: [
        chas ? 'HUD CHAS ' + (chasMeta.vintage || '') + ' renter cost burden by income, county' : null,
        lim ? 'CHFA ' + (limMeta.fiscal_year || '') + ' maximum rents (two-bedroom)' : null,
        rents.length ? 'current rents: ' + [fmr && fmr.fmr ? 'HUD fair market rent' : null, zori ? 'Zillow observed rent' : null].filter(Boolean).join(' and ') : null
      ].filter(Boolean).map(function (s) { return s.replace(/\s+/g, ' ').trim(); })
    };
  }

  /**
   * Geographic cost multipliers by CO county FIPS. Calibrated to bracket
   * the ~$180k (rural) to ~$450k (resort) range with a Front-Range base
   * of ~1.0. Applied on top of concept-specific base costs from
   * lihtc-assumptions.json. Counties not listed here use the base cost
   * (treated as Front-Range-ish). This is explicit so callers can audit
   * the assumption rather than inheriting a single statewide number.
   */
  var _HARD_COST_MULTIPLIERS_BY_FIPS = {
    // Mountain / resort counties (high cost: labor premium + logistics)
    '08037': 1.30,  // Eagle
    '08049': 1.25,  // Grand
    '08057': 1.25,  // Jackson
    '08065': 1.20,  // Lake
    '08067': 1.20,  // La Plata
    '08091': 1.15,  // Ouray
    '08097': 1.35,  // Pitkin (Aspen)
    '08103': 1.20,  // Rio Blanco
    '08107': 1.25,  // Routt (Steamboat)
    '08109': 1.15,  // Saguache
    '08113': 1.25,  // San Miguel (Telluride)
    '08117': 1.25,  // Summit
    // Added 2026-10-17: mountain-resort counties (the Opportunity Finder's
    // RESORT_COUNTIES list) that fell through to the Front Range 1.0. Gunnison's
    // 44-home deal model ran $520K a home; at 1.0 the predictor said $386K.
    // Screening values on the same scale as the rows above, not published factors.
    '08051': 1.25,  // Gunnison (Crested Butte)
    '08045': 1.20,  // Garfield (Glenwood Springs)
    '08015': 1.15,  // Chaffee (Salida/Buena Vista)
    '08019': 1.15,  // Clear Creek (Georgetown)
    '08007': 1.15,  // Archuleta (Pagosa Springs)
    // Front Range metro (base, multiplier ~1.0)
    '08001': 1.00, '08005': 1.00, '08013': 1.00, '08014': 1.00, '08031': 1.00,
    '08035': 1.00, '08041': 1.00, '08059': 1.00, '08069': 1.00, '08123': 1.00,
    // Rural eastern plains + southern CO (lower labor, lower land, less logistics)
    '08009': 0.80, '08011': 0.80, '08017': 0.75, '08025': 0.75, '08039': 0.85,
    '08063': 0.80, '08071': 0.80, '08073': 0.75, '08075': 0.80, '08087': 0.80,
    '08089': 0.80, '08095': 0.75, '08099': 0.80, '08115': 0.75, '08121': 0.75,
    '08125': 0.80
  };

  /**
   * Return hard cost per unit for the given concept type, optionally
   * adjusted for the project's county FIPS. When countyFips is not
   * provided (e.g. caller couldn't resolve it) returns the concept-
   * specific base cost unmodified — callers should treat that case as
   * "approximate, no geographic adjustment applied" and surface to user.
   *
   * @param {string} conceptType  'family' / 'seniors' / 'mixed-use' / 'supportive'
   * @param {string} [countyFips] 5-digit FIPS for geographic multiplier
   * @returns {{value:number, source:string, multiplier:number}}
   */
  function _getHardCostPerUnit(conceptType, countyFips) {
    var base = (_hardCostByConcept && _hardCostByConcept[conceptType])
      ? _hardCostByConcept[conceptType]
      : DEFAULT_ASSUMPTIONS.hardCostPerUnit;
    var multiplier = (countyFips && _HARD_COST_MULTIPLIERS_BY_FIPS[countyFips])
      || 1.0;
    var source = !countyFips
      ? 'base (no county resolved — geographic adjustment skipped)'
      : multiplier !== 1.0
        ? 'base × ' + multiplier + ' (' + (multiplier > 1 ? 'resort/mountain premium' : 'rural/plains discount') + ')'
        : 'base (Front-Range baseline)';
    return { value: Math.round(base * multiplier), source: source, multiplier: multiplier };
  }

  /**
   * Return eligible basis percentage, preferring COHO_DEFAULTS when available.
   */
  function _getEligibleBasisPct() {
    if (typeof window !== 'undefined' && window.COHO_DEFAULTS && window.COHO_DEFAULTS.eligibleBasisPct) {
      return window.COHO_DEFAULTS.eligibleBasisPct;
    }
    return DEFAULT_ASSUMPTIONS.eligibleBasisPct;
  }

  /* ── Helper: safe numeric access ─────────────────────────────────── */

  function _num(v, fallback) {
    var n = parseFloat(v);
    return (isFinite(n) && n !== null) ? n : (fallback || 0);
  }

  function _missing(v) {
    return (v === null || v === undefined || (typeof v === 'number' && !isFinite(v)));
  }

  // Optional observed inputs: a measured zero is valid; absence is not a baseline.
  function _optionalNumber(value) {
    if (value == null || (typeof value !== 'number' && typeof value !== 'string') ||
        String(value).trim() === '') return null;
    var n = Number(value);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  function _inputAvailability(inputs) {
    return {
      softFundingAvailable: { value: _optionalNumber(inputs.softFundingAvailable),
        unavailableReason: _optionalNumber(inputs.softFundingAvailable) === null ? 'soft_funding_missing' : null,
        label: 'Local soft-funding amount', reason: 'No local soft-funding amount was provided.' },
      pmaScore: { value: _optionalNumber(inputs.pmaScore),
        unavailableReason: _optionalNumber(inputs.pmaScore) === null ? 'pma_score_missing' : null,
        label: 'PMA score', reason: 'No PMA score was provided.' }
    };
  }

  /* ── Confidence scoring ──────────────────────────────────────────── */

  function _computeConfidence(inputs) {
    var score = 0;
    var maxScore = 6;

    if (_optionalNumber(inputs.pmaScore) !== null)             score += 1;
    if (!_missing(inputs.ami30UnitsNeeded))      score += 1;
    if (!_missing(inputs.competitiveSetSize))    score += 1;
    if (!_missing(inputs.isQct))                score += 0.5;
    if (!_missing(inputs.isDda))                score += 0.5;
    if (_optionalNumber(inputs.softFundingAvailable) !== null)  score += 1;
    if (!_missing(inputs.medianRentToIncome))    score += 1;

    var ratio = score / maxScore;
    if (ratio >= 0.75) return 'high';
    if (ratio >= 0.45) return 'medium';
    return 'low';
  }

  function _confidenceBadge(confidence) {
    if (confidence === 'high')   return '🟢';
    if (confidence === 'medium') return '🟡';
    return '🔴';
  }

  /* ── Credit type selection (4% vs 9%) ───────────────────────────── */

  function _selectExecution(inputs, rationale, risks) {
    var proposedUnits   = _num(inputs.proposedUnits, 60);
    var ami30Units      = _num(inputs.ami30UnitsNeeded, 0);
    var totalUndersupply = _num(inputs.totalUndersupply, 0);
    var competitiveSet  = _num(inputs.competitiveSetSize, 0);
    var softFunding     = _optionalNumber(inputs.softFundingAvailable);
    var pmaScore        = _optionalNumber(inputs.pmaScore);

    // ami30UnitsNeeded can be the project's own 30% AMI count or an area's
    // whole shortfall (the Deal Calculator passes the county's). An area
    // shortfall says nothing about the building's mix: dividing 1,415 La
    // Plata households by 59 homes made every project in every county "deep
    // affordability", so the 4% branch never ran. Callers that pass an area
    // figure say so with ami30Scope: 'area', because a small county's
    // shortfall (Baca: 37) can sit below a project's unit count. Without a
    // scope, a count above the unit count can only be an area figure.
    var isAreaShortfall = inputs.ami30Scope === 'area' ||
      (inputs.ami30Scope !== 'project' && proposedUnits > 0 && ami30Units > proposedUnits);
    var deepAffordabilityPct = (proposedUnits > 0 && !isAreaShortfall)
      ? (ami30Units / proposedUnits)
      : 0;
    var isDeepAffordability = deepAffordabilityPct > DEFAULT_ASSUMPTIONS.deepAffordabilityPct;
    var isLargeScale        = proposedUnits >= DEFAULT_ASSUMPTIONS.fourPctMinUnits;
    var isMarketSaturated   = competitiveSet >= DEFAULT_ASSUMPTIONS.saturationHighThreshold;
    var hasSoftFunding      = softFunding > 0;
    // Unknown is not zero: the Deal Calculator never knows a project's soft
    // funding, and requiring a positive amount made 4% unreachable there.
    var softFundingKnownZero = softFunding === 0;
    var pmaIsStrong         = pmaScore >= DEFAULT_ASSUMPTIONS.pmaStrongThreshold;

    // Flag both paths when soft funding unavailable or market oversaturated
    if (softFunding === 0 && isMarketSaturated) {
      risks.push('Soft funding unavailable and market is oversaturated — both credit paths face headwinds');
      rationale.push('Neither 4% nor 9% has clear advantage without soft funding and given saturation');
      return 'Either';
    }

    if (isMarketSaturated) {
      risks.push('Market saturation: ' + competitiveSet + ' competitive LIHTC projects within 1 mile may limit absorption');
    }

    // COHO recency screen, distinct from raw count. The three-allocation
    // threshold is a screening assumption, not a CHFA award rule.
    if (inputs.lihtcActivityLevel === 'very-active' && inputs.recentAllocations5yr >= 3) {
      risks.push('Recent supply screening flag: ' + inputs.recentAllocations5yr +
        ' LIHTC allocations in PMA in last 5 yrs — review competing supply and absorption; this is not a CHFA award limit');
    }
    if (inputs.lihtcActivityLevel === 'dormant' && inputs.mostRecentLihtcYear) {
      rationale.push('No LIHTC allocations in 10+ yrs (most recent: ' + inputs.mostRecentLihtcYear +
        ') — review unmet need alongside current supply; this is a COHO screening signal');
    }

    // Prefer 9% when deep affordability need, weak debt capacity, low saturation
    if (isDeepAffordability && !isLargeScale && competitiveSet < DEFAULT_ASSUMPTIONS.saturationMedThreshold) {
      rationale.push('Deep affordability need (>25% of units at 30% AMI) favors 9% competitive credit');
      rationale.push('Smaller project scale (<' + DEFAULT_ASSUMPTIONS.fourPctMinUnits + ' units) is well-suited for 9% competitive application');
      if (pmaIsStrong) rationale.push('Strong PMA score (' + Math.round(pmaScore) + ') supports competitive application');
      return '9%';
    }

    // Prefer 4% at scale unless soft funding is known to be absent
    if (isLargeScale && !softFundingKnownZero) {
      rationale.push('Larger scale (' + proposedUnits + ' units) can support 4% bond-financed execution; ' +
        'CHFA allocated 4% credit to most Colorado deals of ' + DEFAULT_ASSUMPTIONS.fourPctMinUnits + '+ homes in 2019-2025');
      if (hasSoftFunding) {
        rationale.push('Soft funding availability (' + _formatDollars(softFunding) + ') supports 4% capital stack');
      } else {
        risks.push('Soft funding not confirmed: Colorado 4% deals usually close their gap with state credit or local soft funds');
      }
      if (inputs.isQct || inputs.isDda) {
        rationale.push('QCT/DDA designation provides up to 30% basis boost, improving 4% execution');
      }
      if (inputs.pabCapAvailable === false) {
        risks.push('PAB cap not available — 4% execution requires bond reservation before proceeding');
        rationale.push('Despite scale, PAB volume cap is unavailable — consult CHFA for bond reservation timeline');
        return 'Either';
      }
      return '4%';
    }

    // Default: 9% for smaller projects with affordability pressure
    if (!isLargeScale) {
      rationale.push('Project scale (' + proposedUnits + ' units) is well-suited to 9% competitive application');
      if (totalUndersupply > 0) {
        rationale.push('Housing needs gap of ' + totalUndersupply + ' units supports competitive application narrative');
      }
      if (isAreaShortfall) {
        rationale.push('Area shortfall of ' + ami30Units + ' households at or below 30% AMI supports a deep-affordability narrative');
      }
      return '9%';
    }

    // Large scale without strong soft funding — flag both
    rationale.push('Large scale project without soft funding could use either 4% or 9% depending on bond cap availability');
    risks.push('4% execution requires Private Activity Bond volume cap allocation — coordinate with CHFA');
    return 'Either';
  }

  /* ── Concept type selection ──────────────────────────────────────── */

  function _selectConceptType(inputs, rationale, risks) {
    var seniorsDemand  = !!inputs.seniorsDemand;
    var supportiveNeed = !!inputs.supportiveNeed;
    var ami30Units     = _num(inputs.ami30UnitsNeeded, 0);
    var pmaScore       = _optionalNumber(inputs.pmaScore);

    if (supportiveNeed && ami30Units > 50) {
      rationale.push('High need for supportive housing at 30% AMI in this market');
      return 'supportive';
    }
    if (seniorsDemand) {
      rationale.push('Senior housing demand signal detected — seniors concept recommended');
      return 'seniors';
    }
    if (ami30Units > 100 && pmaScore >= DEFAULT_ASSUMPTIONS.pmaModerateThreshold) {
      rationale.push('High deep affordability gap and adequate PMA score support mixed-use concept');
      return 'mixed-use';
    }
    rationale.push('Family housing is the default concept type for this market profile');
    return 'family';
  }

  /* ── Unit mix calculation ────────────────────────────────────────── */

  function _computeUnitMix(conceptType, proposedUnits) {
    var n = _num(proposedUnits, 60);
    var mixes = {
      family:      { studio: 0.07, oneBR: 0.27, twoBR: 0.47, threeBR: 0.19, fourBRPlus: 0.00 },
      seniors:     { studio: 0.20, oneBR: 0.60, twoBR: 0.20, threeBR: 0.00, fourBRPlus: 0.00 },
      'mixed-use': { studio: 0.10, oneBR: 0.30, twoBR: 0.40, threeBR: 0.20, fourBRPlus: 0.00 },
      supportive:  { studio: 0.50, oneBR: 0.40, twoBR: 0.10, threeBR: 0.00, fourBRPlus: 0.00 }
    };
    var pcts = mixes[conceptType] || mixes.family;
    var mix = {};
    var keys = Object.keys(pcts);
    var assigned = 0;
    keys.forEach(function (k, i) {
      if (i < keys.length - 1) {
        mix[k] = Math.round(n * pcts[k]);
        assigned += mix[k];
      } else {
        mix[k] = Math.max(0, n - assigned);
      }
    });
    return mix;
  }

  /* ── AMI mix calculation ─────────────────────────────────────────── */

  function _computeAMIMix(conceptType, proposedUnits, inputs) {
    var n = _num(proposedUnits, 60);
    var ami30Gap = _num(inputs.ami30UnitsNeeded, 0);
    var ami50Gap = _num(inputs.ami50UnitsNeeded, 0);
    var ami60Gap = _num(inputs.ami60UnitsNeeded, 0);

    // Default splits by concept type
    var defaults = {
      family:      { ami30: 0.17, ami40: 0.08, ami50: 0.33, ami60: 0.42 },
      seniors:     { ami30: 0.20, ami40: 0.30, ami50: 0.30, ami60: 0.20 },
      'mixed-use': { ami30: 0.19, ami40: 0.06, ami50: 0.38, ami60: 0.37 },
      supportive:  { ami30: 0.50, ami40: 0.25, ami50: 0.25, ami60: 0.00 }
    };
    var pcts = defaults[conceptType] || defaults.family;

    // Adjust toward gap data if available. The three must be non-overlapping
    // bands (≤30, 31–50, 51–60) for this sum to mean anything; callers holding
    // the county file's cumulative "at or below" figures convert them with
    // amiShortfallFromCounty() first.
    var totalGap = ami30Gap + ami50Gap + ami60Gap;
    if (totalGap > 0) {
      var gapWeight = Math.min(0.5, totalGap / (n * 2));
      pcts = {
        ami30: pcts.ami30 * (1 - gapWeight) + (ami30Gap / totalGap) * gapWeight,
        ami40: pcts.ami40,
        ami50: pcts.ami50 * (1 - gapWeight) + (ami50Gap / totalGap) * gapWeight,
        ami60: pcts.ami60 * (1 - gapWeight) + (ami60Gap / totalGap) * gapWeight
      };
    }

    var mix = {};
    var keys = ['ami30', 'ami40', 'ami50', 'ami60'];
    var assigned = 0;
    keys.forEach(function (k, i) {
      if (i < keys.length - 1) {
        mix[k] = Math.round(n * pcts[k]);
        assigned += mix[k];
      } else {
        mix[k] = Math.max(0, n - assigned);
      }
    });
    return mix;
  }

  /**
   * Cross-tabulate AMI tier × bedroom count.
   *
   * CHFA's QAP, the carryover allocation, and the 8609 form all require
   * a 2D matrix of (AMI tier, bedroom count) → unit count. Per-unit rent
   * caps depend on BOTH axes — a 30% AMI 2-BR has a different max rent
   * than a 60% AMI 2-BR — so two flat distributions can't be reconciled
   * without joining them.
   *
   * Allocation method (2026-05-25):
   *   1. Start from the bedroom marginal % for the concept type.
   *   2. CHFA preference is that DEEPER AMI tiers get LARGER bedrooms
   *      (3-BR families have the lowest income; studios at 60% AMI are
   *      typical singles). Apply a small skew that shifts the 3-BR
   *      share toward lower AMI and the studio share toward higher AMI.
   *   3. Quota-allocate each AMI tier's units across bedroom types
   *      using the skewed % so row sums match the AMI marginal exactly.
   *   4. Reconcile column sums to the bedroom marginal totals — any
   *      drift from skewing/rounding ends up in the largest cell.
   *
   * Returns a matrix object the renderer can drop into a single table.
   *
   * @param {{ami30,ami40,ami50,ami60}} amiMix  - AMI tier marginals
   * @param {{studio,oneBR,twoBR,threeBR,fourBRPlus}} unitMix - bedroom marginals
   * @param {string} conceptType                - family|seniors|mixed-use|supportive
   * @returns {{tiers:Array, totals:Object, methodology:string}}
   */
  function _computeAMIxUnitMatrix(amiMix, unitMix, conceptType) {
    var amiTiers = ['ami30', 'ami40', 'ami50', 'ami60'];
    var bedTypes = ['studio', 'oneBR', 'twoBR', 'threeBR', 'fourBRPlus'];

    // CHFA preference skew — shift larger bedrooms toward lower AMI.
    // skew[bedType][amiTier] = relative weight multiplier on the joint cell.
    // 1.0 = neutral (use bedroom marginal as-is for this tier).
    // <1 = under-allocate, >1 = over-allocate.
    var SKEW = {
      family: {
        studio:    [0.50, 0.80, 1.10, 1.30],   // few studios at 30% AMI; more at 60%
        oneBR:     [0.85, 0.95, 1.05, 1.10],
        twoBR:     [1.00, 1.05, 1.00, 0.95],
        threeBR:   [1.50, 1.20, 0.85, 0.65],   // 3-BR concentrated at deepest AMI
        fourBRPlus:[1.80, 1.30, 0.80, 0.40]
      },
      seniors: {
        studio:    [1.10, 1.00, 1.00, 0.95],   // seniors evenly across AMI; minor variation
        oneBR:     [1.00, 1.00, 1.00, 1.00],
        twoBR:     [0.90, 0.95, 1.05, 1.10],
        threeBR:   [1.00, 1.00, 1.00, 1.00],
        fourBRPlus:[1.00, 1.00, 1.00, 1.00]
      },
      'mixed-use': {
        studio:    [0.70, 0.90, 1.10, 1.20],
        oneBR:     [0.90, 0.95, 1.05, 1.10],
        twoBR:     [1.05, 1.05, 1.00, 0.95],
        threeBR:   [1.35, 1.15, 0.90, 0.75],
        fourBRPlus:[1.60, 1.20, 0.85, 0.50]
      },
      supportive: {
        studio:    [1.20, 1.10, 0.95, 0.85],   // supportive deepest at 30% (mostly studios)
        oneBR:     [1.10, 1.05, 0.95, 0.90],
        twoBR:     [0.90, 1.00, 1.05, 1.05],
        threeBR:   [1.00, 1.00, 1.00, 1.00],
        fourBRPlus:[1.00, 1.00, 1.00, 1.00]
      }
    };
    var skew = SKEW[conceptType] || SKEW.family;

    // Total units (sum of AMI marginals — by construction = sum of bedroom marginals)
    var totalAmi = amiTiers.reduce(function (s, k) { return s + (amiMix[k] || 0); }, 0);
    var totalBed = bedTypes.reduce(function (s, k) { return s + (unitMix[k] || 0); }, 0);
    var total = Math.max(totalAmi, totalBed) || 1;

    // Build skewed joint distribution per AMI tier (rows). For each tier
    // we compute the SKEWED bedroom share, then renormalise so the row
    // sums exactly to the AMI marginal.
    var cells = {};   // cells[ami][bed] = unit count
    amiTiers.forEach(function (ami, ai) {
      var amiCount = amiMix[ami] || 0;
      cells[ami] = {};
      // Skewed bedroom weights for this AMI tier
      var weights = {};
      var weightSum = 0;
      bedTypes.forEach(function (bed) {
        var bedShare = total > 0 ? (unitMix[bed] || 0) / total : 0;
        var skewMult = (skew[bed] && skew[bed][ai] != null) ? skew[bed][ai] : 1.0;
        weights[bed] = bedShare * skewMult;
        weightSum += weights[bed];
      });
      // Allocate amiCount across bedrooms by skewed weight, with
      // largest-remainder rounding so the row sums to amiCount exactly.
      var raw = {};
      var floored = {};
      var remainder = {};
      var flooredTotal = 0;
      bedTypes.forEach(function (bed) {
        var share = weightSum > 0 ? weights[bed] / weightSum : 0;
        raw[bed] = amiCount * share;
        floored[bed] = Math.floor(raw[bed]);
        remainder[bed] = raw[bed] - floored[bed];
        flooredTotal += floored[bed];
        cells[ami][bed] = floored[bed];
      });
      // Distribute the leftover units to bedrooms with largest remainder
      var leftover = amiCount - flooredTotal;
      var ranking = bedTypes.slice().sort(function (a, b) {
        return remainder[b] - remainder[a];
      });
      for (var k = 0; k < leftover && k < ranking.length; k++) {
        cells[ami][ranking[k]] += 1;
      }
    });

    // Compute column totals
    var colTotals = {};
    bedTypes.forEach(function (bed) {
      colTotals[bed] = amiTiers.reduce(function (s, ami) {
        return s + (cells[ami][bed] || 0);
      }, 0);
    });

    // Build the row-shaped output the renderer expects
    var tiers = amiTiers.map(function (ami, ai) {
      return {
        ami: [30, 40, 50, 60][ai],
        studio:     cells[ami].studio,
        oneBR:      cells[ami].oneBR,
        twoBR:      cells[ami].twoBR,
        threeBR:    cells[ami].threeBR,
        fourBRPlus: cells[ami].fourBRPlus,
        total: amiMix[ami] || 0
      };
    });

    return {
      tiers: tiers,
      totals: {
        studio:     colTotals.studio,
        oneBR:      colTotals.oneBR,
        twoBR:      colTotals.twoBR,
        threeBR:    colTotals.threeBR,
        fourBRPlus: colTotals.fourBRPlus,
        all:        total
      },
      methodology:
        'Allocation: bedroom marginals × CHFA-preference skew (deeper AMI → larger units) ' +
        'renormalised per AMI row so row sums match AMI tier totals. Largest-remainder ' +
        'rounding ensures integer counts. Refine for QAP scoring categories (e.g. ' +
        'minimum unit counts at specific AMI×bedroom combinations).'
    };
  }

  /* ── Indicative capital stack ────────────────────────────────────── */

  function _computeCapitalStack(inputs, execution, unitMix, conceptType) {
    var totalUnits   = _num(inputs.proposedUnits, 60);
    var hcResult     = _getHardCostPerUnit(conceptType || 'family', inputs.countyFips || null);
    var hardCostPU   = hcResult.value;
    var hardCost     = hardCostPU * totalUnits;
    var softCost     = hardCost * DEFAULT_ASSUMPTIONS.softCostPct;
    var totalDevCost = hardCost + softCost;
    var devFeePct    = _devFeePct(totalUnits);
    var devFee       = totalDevCost * devFeePct;
    var totalCost    = totalDevCost + devFee;

    var equityPrice  = (execution === '4%')
      ? DEFAULT_ASSUMPTIONS.equityPrice4Pct
      : DEFAULT_ASSUMPTIONS.equityPrice9Pct;
    var basisBoost   = (inputs.isQct || inputs.isDda) ? 1.30 : 1.00;
    var eligibleBasis = totalDevCost * _getEligibleBasisPct();
    var annualCredit = (execution === '9%')
      ? eligibleBasis * DEFAULT_ASSUMPTIONS.creditRate9Pct * basisBoost
      : eligibleBasis * DEFAULT_ASSUMPTIONS.creditRate4Pct * basisBoost;
    // CHFA will not accept a 9% application above its per-project limit, so
    // credit the basis would support beyond it is equity that cannot exist.
    var creditCapApplied = execution === '9%' && annualCredit > DEFAULT_ASSUMPTIONS.nineCreditAnnualCap;
    if (creditCapApplied) annualCredit = DEFAULT_ASSUMPTIONS.nineCreditAnnualCap;
    var equity       = annualCredit * 10 * equityPrice;

    var localSoft    = _optionalNumber(inputs.softFundingAvailable);
    // No state gap money is assumed: it comes only with an award (CHFA 2027-28 QAP 3.B.9 pilot or a DOH/OEDIT round).
    // Until 30 Nov 2026 this card added min(10% of cost, $2M) of state money to its sources without listing it in the
    // stack it shows (Codex model audit F5). stateSoft stays in the result, at zero, for older readers.
    var stateSoft    = 0;
    // Deferred fee up to the Deal Calculator's starting cap (dc-deferred-pct, 40% of the fee).
    var deferred     = devFee * 0.40;
    var totalSources = localSoft === null ? null : equity + localSoft + deferred;
    // What is left for the first mortgage and any other source. The card has no rents or operating costs, so it
    // cannot size a mortgage: CHFA sizes must-pay debt on net operating income at 1.15 coverage or more (2027-2028
    // QAP 4.C.5). Until 30 Nov 2026 this card set the mortgage at 35% of total cost whatever the income (deal math
    // deep dive, finding 2), about twice what a typical rural deal's income carries. Now the mortgage and the gap
    // after it are unavailable here, and the Deal Calculator sizes them.
    var beforeMortgage = totalSources === null ? null : Math.max(0, totalCost - totalSources);
    var firstMortgage = null;
    var gap = null;

    return {
      totalDevelopmentCost: Math.round(totalCost),
      annualCredit:         Math.round(annualCredit),
      creditCapApplied:     creditCapApplied,
      creditCap:            execution === '9%' ? DEFAULT_ASSUMPTIONS.nineCreditAnnualCap : null,
      equity:               Math.round(equity),
      firstMortgage:        firstMortgage === null ? null : Math.round(firstMortgage),
      localSoft:            localSoft === null ? null : Math.round(localSoft),
      stateSoft:            Math.round(stateSoft),
      deferredFee:          Math.round(deferred),
      developerFeePct:      devFeePct,
      // No state credit is in this stack (it comes only with a CHFA award); the label says so.
      stateCreditIncluded:  false,
      leftForMortgage:      beforeMortgage === null ? null : Math.round(beforeMortgage),
      gap:                  gap,
      unavailableReason:    localSoft === null ? 'soft_funding_missing' : 'mortgage_needs_income',
      hardCostPerUnit:      hardCostPU,
      hardCostSource:       hcResult.source,
      hardCostMultiplier:   hcResult.multiplier
    };
  }

  /* ── Risk identification ─────────────────────────────────────────── */

  function _identifyRisks(inputs, execution, risks) {
    var competitive = _num(inputs.competitiveSetSize, 0);
    var pmaScore    = _optionalNumber(inputs.pmaScore);
    var softFunding = _optionalNumber(inputs.softFundingAvailable);

    if (competitive >= DEFAULT_ASSUMPTIONS.saturationMedThreshold) {
      risks.push('Market saturation: ' + competitive + ' competitive LIHTC projects within the market area');
    }
    if (pmaScore !== null && pmaScore < DEFAULT_ASSUMPTIONS.pmaModerateThreshold) {
      risks.push('Below-moderate PMA score (' + Math.round(pmaScore) + ') — demand signals are weak');
    }
    if (softFunding !== null && softFunding < 500000) {
      risks.push('Limited local soft funding (<$500K) — gap financing may be challenging');
    }
    if (execution === '4%') {
      if (inputs.pabCapAvailable === false) {
        risks.push('PAB volume cap not pre-allocated — 4% execution is not currently feasible');
      } else {
        risks.push('4% execution requires Private Activity Bond volume cap — limited in Colorado');
      }
    }
    if (!inputs.isQct && !inputs.isDda) {
      risks.push('No QCT/DDA designation — basis boost unavailable, reducing equity yield');
    }
    if (_missing(inputs.medianRentToIncome) || _missing(inputs.marketVacancy)) {
      risks.push('Stale or missing rent comps — income/rent ratio assumptions may not reflect current market');
    }
    return risks;
  }

  /* ── PAB cap analysis ───────────────────────────────────────────── */

  function _pabCapNote(execution, inputs, risks) {
    if (execution !== '4%') return null;
    if (inputs.pabCapAvailable === false) {
      risks.push('PAB volume cap not pre-allocated — 4% execution requires coordination with CHFA for bond reservation');
      return 'PAB volume cap has not been allocated for this project. Contact CHFA Bond Finance office to initiate reservation. Without allocation, 4% execution is not feasible.';
    }
    if (inputs.pabCapAvailable === true) {
      return 'PAB volume cap confirmed available. Coordinate bond issuance timeline with CHFA to align with credit reservation.';
    }
    return 'PAB volume cap status unknown. Verify availability with CHFA before committing to 4% execution path.';
  }

  /* ── Scenario sensitivity ────────────────────────────────────────── */

  function _computeScenarioSensitivity(inputs, execution, conceptType) {
    var pmaScore    = _optionalNumber(inputs.pmaScore);
    var competitive = _num(inputs.competitiveSetSize, 0);
    var units       = _num(inputs.proposedUnits, 60);

    // Equity price sensitivity: +/- 3 cents on equity pricing
    var basePrice   = (execution === '4%') ? DEFAULT_ASSUMPTIONS.equityPrice4Pct : DEFAULT_ASSUMPTIONS.equityPrice9Pct;
    var hardCostPU  = _getHardCostPerUnit(conceptType || 'family', inputs.countyFips || null).value;
    var hardCost    = hardCostPU * units;
    var softCost    = hardCost * DEFAULT_ASSUMPTIONS.softCostPct;
    var totalCost   = (hardCost + softCost) * (1 + _devFeePct(units));
    var basisBoost  = (inputs.isQct || inputs.isDda) ? 1.30 : 1.00;
    var creditRate  = (execution === '9%') ? DEFAULT_ASSUMPTIONS.creditRate9Pct : DEFAULT_ASSUMPTIONS.creditRate4Pct;
    // Eligible basis = hard + soft costs (excludes dev fee), consistent with _computeCapitalStack.
    var eligibleBasis = (hardCost + softCost) * _getEligibleBasisPct();
    var annualCredit = eligibleBasis * creditRate * basisBoost;

    var equityLow  = Math.round(annualCredit * 10 * (basePrice - 0.03));
    var equityHigh = Math.round(annualCredit * 10 * (basePrice + 0.03));

    // Demand sensitivity: PMA score ± 10 points
    var pmaLowSignal  = pmaScore === null ? null : (pmaScore - 10 >= DEFAULT_ASSUMPTIONS.pmaStrongThreshold) ? 'strong' :
                        (pmaScore - 10 >= DEFAULT_ASSUMPTIONS.pmaModerateThreshold) ? 'moderate' : 'weak';
    var pmaHighSignal = pmaScore === null ? null : (pmaScore + 10 >= DEFAULT_ASSUMPTIONS.pmaStrongThreshold) ? 'strong' :
                        (pmaScore + 10 >= DEFAULT_ASSUMPTIONS.pmaModerateThreshold) ? 'moderate' : 'weak';

    // Saturation sensitivity: competitive set ± 2 projects
    var satLow  = Math.max(0, competitive - 2);
    var satHigh = competitive + 2;
    var satLowLabel  = satLow  >= DEFAULT_ASSUMPTIONS.saturationHighThreshold ? 'saturated' :
                       satLow  >= DEFAULT_ASSUMPTIONS.saturationMedThreshold  ? 'moderate'  : 'low';
    var satHighLabel = satHigh >= DEFAULT_ASSUMPTIONS.saturationHighThreshold ? 'saturated' :
                       satHigh >= DEFAULT_ASSUMPTIONS.saturationMedThreshold  ? 'moderate'  : 'low';

    return {
      equityPricingRange: {
        low:  _formatDollars(equityLow),
        high: _formatDollars(equityHigh),
        note: 'Equity proceeds at ±3¢ equity price from ' + basePrice.toFixed(2)
      },
      demandSignalRange: {
        low:  pmaLowSignal,
        high: pmaHighSignal,
        unavailableReason: pmaScore === null ? 'pma_score_missing' : null,
        note: pmaScore === null ? 'PMA score unavailable; demand sensitivity cannot be calculated.'
          : 'PMA demand signal if score shifts ±10 points from ' + Math.round(pmaScore)
      },
      saturationRange: {
        low:  satLowLabel  + ' (' + satLow  + ' projects)',
        high: satHighLabel + ' (' + satHigh + ' projects)',
        note: 'Market saturation at competitive set size ±2 projects'
      }
    };
  }

  /* ── CHFA historical award context ──────────────────────────────── */

  function _computeChfaAwardContext(inputs, execution) {
    var awards   = _num(inputs.chfaHistoricalAwards, -1);
    var afGap    = _num(inputs.countyAffordabilityGap, -1);
    var geoid    = inputs.geoid || null;

    var context = {};

    if (awards >= 0) {
      context.countyAwardsLast5Years = awards;
      if (awards === 0) {
        context.countyAwardSignal = 'low';
        context.countyAwardNote   = 'No CHFA awards in this county in the last 5 years — geographic priority and need justification will be critical.';
      } else if (awards <= 2) {
        context.countyAwardSignal = 'moderate';
        context.countyAwardNote   = awards + ' award(s) in last 5 years — county has demonstrated CHFA fundability; competitive application is viable.';
      } else {
        context.countyAwardSignal = 'high';
        context.countyAwardNote   = awards + ' awards in last 5 years — strong CHFA track record in county; competition may be elevated.';
      }
    }

    if (afGap >= 0) {
      context.affordabilityGapScore = afGap;
      context.affordabilityGapTier  = afGap >= 70 ? 'critical' : afGap >= 40 ? 'significant' : 'moderate';
      context.affordabilityGapNote  = 'County affordability gap score: ' + afGap + '/100 (' + context.affordabilityGapTier + '). ' +
        (afGap >= 70 ? 'High gap strengthens QAP need narrative.' : 'Quantify need clearly in QAP narrative.');
    }

    if (execution === '9%' && Object.keys(context).length > 0) {
      context.qapCompetitivenessNote = 'For 9% competitive applications, CHFA QAP scoring rewards: deep affordability (30% AMI units), ' +
        'geographic diversity, community revitalization, and development team track record. Ensure score optimization before submission.';
    }

    if (geoid) context.geoid = geoid;

    return (Object.keys(context).length > 0) ? context : null;
  }

  /* ── Alternative path description ───────────────────────────────── */

  function _alternativePath(execution, inputs) {
    var units = _num(inputs.proposedUnits, 60);
    if (execution === '9%') {
      var targetUnits = Math.max(units, DEFAULT_ASSUMPTIONS.fourPctMinUnits);
      return 'Consider 4% bond financing if scale increases to ' + targetUnits +
        '+ units and Private Activity Bond cap is available. 4% is often faster (no QAP competition) ' +
        'but requires bond cap and stronger debt capacity.';
    }
    if (execution === '4%') {
      return 'Consider 9% competitive application if scale is reduced to under ' + DEFAULT_ASSUMPTIONS.fourPctMinUnits + ' units or if deep ' +
        'affordability (30% AMI) need is the primary driver. 9% credits are more competitive but do not ' +
        'require bond cap.';
    }
    return 'Both 4% and 9% paths require further feasibility analysis. Consult a LIHTC syndicator ' +
      'to evaluate bond cap availability, QAP competitiveness, and soft funding alignment.';
  }

  /* ── Format helpers ──────────────────────────────────────────────── */

  function _formatDollars(n) {
    if (n >= 1000000) return '$' + (n / 1000000).toFixed(1) + 'M';
    if (n >= 1000) return '$' + Math.round(n / 1000) + 'K';
    return '$' + Math.round(n);
  }

  /* ── Mix check beside the recommendation ─────────────────────────── */

  /**
   * The need notes and the 15-year pencil test (js/mix-check.js) for the
   * recommended AMI mix. The typical mix itself is unchanged; this says what
   * the homes-short counts miss and whether the mix pays its own way.
   * Returns { notes, workforce, burden, pencil, sentence, tierLines,
   * assumptionsText, sources } or { unavailableReason, pending }.
   */
  function _computeMixCheck(inputs, amiMix, conceptType, matrix) {
    var M = _mixCheckLib();
    if (!M) return { unavailableReason: 'The mix check is not loaded on this page.' };
    var fips = inputs.countyFips || inputs.geoid || null;
    var ctx = inputs.mixContext || null;
    if (!ctx) {
      if (!fips) return { unavailableReason: 'No county is selected, so local need and rent limits are not available.' };
      if (!_mixFiles.loaded) return { pending: true, unavailableReason: 'Local need and rent limit files are still loading.' };
      ctx = buildMixContext(_mixFiles, fips);
      if (!ctx) return { unavailableReason: 'No Colorado county is selected, so local need and rent limits are not available.' };
    }
    var cum = inputs.amiGapCumulative || null;
    var burden = M.burdenByBand(ctx.burdenBands);
    var nn = M.needNotes({
      burden: burden, gap50: cum ? cum['50'] : null,
      lim70: ctx.lim70, lim80: ctx.lim80, rentRange: ctx.rentRange,
      ruralResort: ctx.ruralResort, mihtc: ctx.mihtc,
      need20yr: _optionalNumber(inputs.need20yr)
    });
    var units = { '30': amiMix.ami30, '40': amiMix.ami40, '50': amiMix.ami50, '60': amiMix.ami60 };
    // Price each home at its own bedroom size's limit when the matrix and limits are on hand.
    var homes = null;
    if (matrix && matrix.tiers && ctx.limitsByBed) {
      homes = [];
      matrix.tiers.forEach(function (row) {
        var t = String(row.ami);
        Object.keys(BED_KEYS).forEach(function (b) {
          if (row[b] > 0) homes.push({ tier: t, bedrooms: BED_NAMES[b], units: row[b], rent: ctx.limitsByBed[t] ? ctx.limitsByBed[t][b] : null });
        });
      });
    }
    var p = M.pencil({ limits: ctx.limits, units: units, homes: homes, rules: ctx.rules, senior: conceptType === 'seniors' });
    return {
      notes: nn.notes,
      workforce: nn.workforce,
      burden: burden,
      pencil: p,
      sentence: M.mixSentence(p),
      mixUnits: units,
      tierLines: p.ok ? p.tiers.filter(function (t) { return units[t.tier] > 0; }).map(M.tierLine) : [],
      assumptionsText: p.ok ? M.assumptionsLine(p.assumptions, { byBedroom: !!(p.mix && p.mix.byBedroom) }) : null,
      unavailableReason: p.ok ? null : p.reason,
      countyName: ctx.countyName,
      sources: ctx.sources
    };
  }

  /* ── Main predictConcept function ────────────────────────────────── */

  /**
   * Generate a concept-level LIHTC recommendation.
   *
   * @param {DealInputs} inputs
   * @returns {DealRecommendation}
   */
  function predictConcept(inputs) {
    inputs = inputs || {};

    var rationale = [];
    var risks     = [];
    var caveats   = [
      DISCLAIMER,
      'Unit mix and AMI mix are illustrative starting points based on typical Colorado LIHTC deals.',
      'Capital stack is indicative only; actual figures depend on current equity pricing, debt terms, and local subsidy programs.',
      'Competitive set analysis is based on data available at time of run; pipeline projects may not be reflected.'
    ];

    // Data quality notes
    var inputAvailability = _inputAvailability(inputs);
    Object.keys(inputAvailability).forEach(function (key) {
      var input = inputAvailability[key];
      if (input.unavailableReason) caveats.push(input.reason + ' Findings that need it are unavailable.');
    });
    if (_missing(inputs.ami30UnitsNeeded)) {
      caveats.push('HNA affordability gap data not provided — AMI mix uses county-level defaults.');
    }
    if (_missing(inputs.pabCapAvailable) && _num(inputs.proposedUnits, 0) >= DEFAULT_ASSUMPTIONS.fourPctMinUnits) {
      caveats.push('PAB volume cap status not provided — 4% feasibility cannot be fully assessed.');
    }

    var confidence       = _computeConfidence(inputs);
    var execution        = _selectExecution(inputs, rationale, risks);
    var conceptType      = _selectConceptType(inputs, rationale, risks);
    var proposedUnits    = _num(inputs.proposedUnits, 60);
    var suggestedUnitMix = _computeUnitMix(conceptType, proposedUnits);
    var suggestedAMIMix  = _computeAMIMix(conceptType, proposedUnits, inputs);
    // Cross-tab AMI × bedroom into the matrix CHFA actually expects
    // (per-unit rent caps depend on BOTH axes). See _computeAMIxUnitMatrix.
    var suggestedMatrix  = _computeAMIxUnitMatrix(suggestedAMIMix, suggestedUnitMix, conceptType);
    var mixCheck         = _computeMixCheck(inputs, suggestedAMIMix, conceptType, suggestedMatrix);

    // Basis boost rationale
    if (inputs.isQct) rationale.push('QCT designation provides up to 30% basis boost — improves equity yield');
    if (inputs.isDda) rationale.push('DDA designation provides up to 30% basis boost — improves equity yield');

    _identifyRisks(inputs, execution, risks);

    var capitalStack         = _computeCapitalStack(inputs, execution, suggestedUnitMix, conceptType);
    var pabCapNote           = _pabCapNote(execution, inputs, risks);
    var scenarioSensitivity  = _computeScenarioSensitivity(inputs, execution, conceptType);
    var chfaAwardContext     = _computeChfaAwardContext(inputs, execution);

    return {
      recommendedExecution:   execution,
      conceptType:            conceptType,
      suggestedUnitMix:       suggestedUnitMix,
      suggestedAMIMix:        suggestedAMIMix,
      suggestedMatrix:        suggestedMatrix,
      mixCheck:               mixCheck,
      indicativeCapitalStack: capitalStack,
      inputAvailability:      inputAvailability,
      keyRationale:           rationale,
      keyRisks:               risks,
      caveats:                caveats,
      confidence:             confidence,
      confidenceBadge:        _confidenceBadge(confidence),
      alternativePath:        _alternativePath(execution, inputs),
      pabCapNote:             pabCapNote,
      scenarioSensitivity:    scenarioSensitivity,
      chfaAwardContext:       chfaAwardContext
    };
  }

  /**
   * Legacy predict function — returns DealScore-shaped object for
   * backward compatibility with any callers using the old stub interface.
   *
   * @param {Object} inputs
   * @returns {Object}
   */
  function predict(inputs) {
    var rec = predictConcept(inputs);
    return {
      feasibilityScore: rec.confidence === 'high' ? 80 : rec.confidence === 'medium' ? 55 : 30,
      recommendation:   rec.recommendedExecution,
      breakdown: {
        execution:   rec.recommendedExecution,
        conceptType: rec.conceptType,
        confidence:  rec.confidence
      },
      disclaimer: DISCLAIMER
    };
  }

  return {
    predictConcept:              predictConcept,
    predict:                     predict,
    amiShortfallFromCounty:      amiShortfallFromCounty,
    buildMixContext:             buildMixContext,
    whenMixDataReady:            whenMixDataReady,
    MIX_FILES:                   MIX_FILES,
    DISCLAIMER:                  DISCLAIMER,
    _applyNovogradacPricingDefaults: _applyNovogradacPricingDefaults,
    _getEquityPricingDefaults:   _getEquityPricingDefaults,
    _resetPricingDefaultsForTest: _resetPricingDefaultsForTest,
    _applyUnderwritingRules:     _applyUnderwritingRules,
    _assumptions:                DEFAULT_ASSUMPTIONS,
    _computeScenarioSensitivity: _computeScenarioSensitivity,
    _computeChfaAwardContext:    _computeChfaAwardContext
  };
}));
