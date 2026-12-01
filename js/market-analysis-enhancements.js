/**
 * js/market-analysis-enhancements.js
 * Enhanced PMA capabilities: peer benchmarking, pipeline analysis, scenario modeling.
 *
 * Responsibilities:
 *  - benchmarkVsReference(score, result, referenceProjects) — percentile ranking
 *  - analyzeCompetitivePipeline(lihtcFeatures, lat, lon, miles) — pipeline analysis
 *  - generateScenarios(acs, existingUnits, scenarioList) — what-if modeling
 *  - exportWithMetadata(result, quality, scenarios) — full audit trail export
 *
 * Exposed as window.PMAEnhancements.
 * Dependencies: PMAEngine (window.PMAEngine) must be loaded first.
 */
(function () {
  'use strict';

  /* ── Pipeline thresholds ──────────────────────────────────────────── */
  var PIPELINE_STAGES = {
    prePermit:   'Pre-Permit',
    entitled:    'Entitled',
    construction: 'Under Construction',
    complete:    'Complete'
  };

  var SATURATION_THRESHOLD = 3; // competitive projects before saturation warning

  // Lease-up pace behind the absorption estimate: a flat rule of thumb of
  // 50 income-restricted units leased per month across the submarket, not
  // a lease-up rate measured for this market. The page labels it so.
  var ABSORPTION_UNITS_PER_MONTH = 50;

  // Where a project's stage came from. A CHFA status that names the phase
  // is reported; the award-year rule is a guess and is labelled as one.
  var STAGE_BASIS = {
    compliance: 'CHFA compliance status',
    awardYear:  'estimated from award year'
  };

  /**
   * Pipeline stage for one LIHTC record.
   *
   * Only two CHFA statuses name a phase: "Pre-Compliance - Construction
   * Phase" is a project being built, and an extended-use status comes after
   * the 15-year compliance period, so that property has long been open.
   * "Active Compliance" does NOT prove a property is open: in the 2026-09
   * feed 26 of the 32 2025 awards already carry it (scripts/fetch-chfa-
   * lihtc.js). Treating it as operating would drop likely-forthcoming
   * competition from the pipeline, so an Active Compliance record, like one
   * with no status, is staged from its award year and marked an estimate.
   *
   * YR_PIS is not used: in data/chfa-lihtc.json it is a copy of the award
   * year, so it cannot say whether a building is placed in service.
   *
   * @param {object} p   - feature properties
   * @param {number} now - current year
   * @returns {{ stage: string, basis: string, estimated: boolean, status: string|null }}
   */
  function classifyPipelineStage(p, now) {
    p = p || {};
    var status = String(p.ComplianceStatus || p.compliance_status || '').trim();
    if (status) {
      if (/construction/i.test(status)) {
        return { stage: PIPELINE_STAGES.construction, basis: STAGE_BASIS.compliance, estimated: false, status: status };
      }
      if (/extended use/i.test(status)) {
        return { stage: PIPELINE_STAGES.complete, basis: STAGE_BASIS.compliance, estimated: false, status: status };
      }
    }
    var yr = parseInt(p.YEAR_ALLOC || p.year_alloc || p.YR_ALLOC || p.AwardYear || 0, 10);
    var stage;
    if (!yr || yr < now - 5) {
      stage = PIPELINE_STAGES.complete;
    } else if (yr >= now - 1) {
      stage = PIPELINE_STAGES.construction;
    } else if (yr >= now - 3) {
      stage = PIPELINE_STAGES.entitled;
    } else {
      stage = PIPELINE_STAGES.prePermit;
    }
    return { stage: stage, basis: STAGE_BASIS.awardYear, estimated: true, status: status || null };
  }

  /** Display text for a classified stage: an estimate says it is one. */
  function stageLabel(c) {
    return c.estimated ? c.stage + ' (est. from award year)' : c.stage;
  }

  /* ── Peer Benchmarking ───────────────────────────────────────────── */
  /**
   * Rank the given score against a reference project set.
   * @param {number} score - overall PMA score (0–100)
   * @param {object} result - full PMA result from computePma
   * @param {Array}  referenceProjects - projects from reference-projects.json
   * @returns {object} benchmarkResult
   */
  function benchmarkVsReference(score, result, referenceProjects) {
    // A site with no score is unavailable, never "percentile 0": a measured 0
    // and a missing score must not read the same.
    if (!Number.isFinite(score)) {
      return { available: false, reason: 'This site has no market score yet, so it cannot be compared with CHFA reference properties.' };
    }
    if (!referenceProjects || !referenceProjects.length) {
      return { available: false, reason: 'No reference projects loaded.' };
    }

    // Each real property was scored at every buffer the page offers
    // (scripts/market/build_reference_projects.mjs), so a site is compared
    // only with properties scored at the same buffer.
    var buffer = result && result.bufferMiles != null ? String(result.bufferMiles) : null;
    function peerScore(p) {
      var by = p && p.pma_score_by_buffer;
      if (!by || buffer == null) return null;
      var v = by[buffer];
      return typeof v === 'number' ? v : null;
    }

    var scored = referenceProjects
      .map(function (p) { return { p: p, s: peerScore(p) }; })
      .filter(function (x) { return x.s != null; });
    var scores = scored.map(function (x) { return x.s; }).sort(function (a, b) { return a - b; });

    if (!scores.length) {
      return { available: false, reason: 'No reference property has a score at this buffer.' };
    }

    // Percentile rank: fraction of reference scores below this score
    var below = scores.filter(function (s) { return s < score; }).length;
    var percentile = Math.round((below / scores.length) * 100);

    // Closest real properties (within ±10 points), nearest score first
    var comparable = scored
      .filter(function (x) { return Math.abs(x.s - score) <= 10; })
      .sort(function (a, b) { return Math.abs(a.s - score) - Math.abs(b.s - score); })
      .slice(0, 5)
      .map(function (x) {
        var o = {};
        Object.keys(x.p).forEach(function (k) { o[k] = x.p[k]; });
        o.pma_score = x.s;
        return o;
      });

    var mean = scores.reduce(function (s, v) { return s + v; }, 0) / scores.length;
    var median = scores[Math.floor(scores.length / 2)];

    // Identify the market type distribution for context
    var marketTypeCounts = {};
    scored.forEach(function (x) {
      var mt = x.p.market_type || 'unknown';
      marketTypeCounts[mt] = (marketTypeCounts[mt] || 0) + 1;
    });

    return {
      available:      true,
      score:          score,
      percentile:     percentile,
      referenceCount: scores.length,
      mean:           Math.round(mean * 10) / 10,
      median:         median,
      min:            scores[0],
      max:            scores[scores.length - 1],
      tier:           benchmarkTier(percentile),
      comparable:     comparable,
      marketTypes:    marketTypeCounts,
      buffer:         buffer
    };
  }

  /**
   * Funded against not funded, in the same years, at the same buffer: does our score tell
   * CHFA's winners from the applications it turned down? Funded = reference properties awarded
   * in those years; not funded = mapped applications whose outcome is not_awarded
   * (data/market/unfunded-application-points.json). Returns null when either side is thin.
   * `separation` is the chance that a funded property outscores a not-funded application
   * (0.5 = no better than a coin toss; ties count half).
   */
  var CONTRAST_YEARS = [2023, 2025];
  function creditKind(s) {
    s = String(s || '');
    if (/9%/.test(s)) return '9%';
    if (/4%/.test(s)) return '4%';
    return s || null;
  }
  function fundedVsNotFunded(buffer, referenceProjects, unfundedPoints, kind) {
    var b = buffer == null ? null : String(buffer);
    if (b == null || !referenceProjects || !unfundedPoints) return null;
    function at(p) { var v = p && p.pma_score_by_buffer ? p.pma_score_by_buffer[b] : null; return typeof v === 'number' ? v : null; }
    function inYears(y) { return y >= CONTRAST_YEARS[0] && y <= CONTRAST_YEARS[1]; }
    var f = referenceProjects.filter(function (p) { return inYears(p.year_alloc) && (!kind || creditKind(p.credit) === kind); })
      .map(at).filter(function (v) { return v != null; });
    var u = unfundedPoints.filter(function (p) { return inYears(p.year) && (!kind || creditKind(p.credit_type) === kind); })
      .map(at).filter(function (v) { return v != null; });
    if (f.length < 10 || u.length < 10) return null;
    var wins = 0;
    f.forEach(function (x) { u.forEach(function (y) { wins += x > y ? 1 : (x === y ? 0.5 : 0); }); });
    function med(a) { a = a.slice().sort(function (x, y) { return x - y; }); var n = a.length; return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2; }
    var sep = Math.round((wins / (f.length * u.length)) * 100) / 100;  // the verdict reads the number shown
    return {
      years: CONTRAST_YEARS.slice(), kind: kind || null,
      funded: f.length, notFunded: u.length,
      fundedMedian: med(f), notFundedMedian: med(u),
      separation: sep,
      verdict: sep >= 0.7 ? 'tells them apart' : (sep >= 0.6 ? 'tells them apart a little' : 'does not tell them apart')
    };
  }

  function benchmarkTier(percentile) {
    if (percentile >= 75) return { label: 'Top 25%',    color: 'var(--good)' };
    if (percentile >= 50) return { label: 'Top 50%',    color: 'var(--accent)' };
    if (percentile >= 25) return { label: 'Bottom 50%', color: 'var(--warn)' };
    return                       { label: 'Bottom 25%', color: 'var(--bad)'  };
  }

  /* ── Competitive Pipeline Analysis ──────────────────────────────── */
  /**
   * Analyse LIHTC supply within buffer by year cohort to infer pipeline.
   * Uses year_alloc to classify projects into recency stages.
   * @param {Array}  lihtcFeatures - all LIHTC features
   * @param {number} lat
   * @param {number} lon
   * @param {number} miles - buffer radius
   * @returns {object} pipelineResult
   */
  function analyzeCompetitivePipeline(lihtcFeatures, lat, lon, miles) {
    if (!lihtcFeatures || !lihtcFeatures.length) {
      return { available: false, projects: [], saturation: false };
    }

    var haversine = (window.PMAEngine && window.PMAEngine.haversine) || _haversine;
    var now       = new Date().getFullYear();

    var nearby = lihtcFeatures.filter(function (f) {
      var c = f.geometry && f.geometry.coordinates;
      if (!c) return false;
      return haversine(lat, lon, c[1], c[0]) <= miles;
    });

    // Stage from CHFA's compliance status where the record has one, and
    // from the award year (labelled an estimate) where it does not — see
    // classifyPipelineStage. Field-name reality: hud_lihtc_co.geojson uses HUD-style keys
    // (PROJECT_NAME, CITY, TOTAL_UNITS, YEAR_ALLOC); chfa-lihtc.json
    // — the now-canonical CHFA live cache — uses CHFA-style keys
    // (PROJECT, PROJ_CTY, N_UNITS / LI_UNITS, YR_ALLOC). Fall back through
    // all known variants so the pipeline card populates with real values
    // regardless of which source loaded (PMA was showing "LIHTC Project"
    // placeholder names + units=0 + year=— because the CHFA feed was
    // missing the HUD-style keys).
    var classified = nearby.map(function (f) {
      var p    = f.properties || {};
      var yr   = parseInt(p.YEAR_ALLOC || p.year_alloc || p.YR_ALLOC || p.AwardYear || 0, 10);
      var dist = haversine(lat, lon,
                  (f.geometry.coordinates[1]),
                  (f.geometry.coordinates[0]));
      var c = classifyPipelineStage(p, now);
      return {
        name:  p.PROJECT_NAME || p.project_name || p.PROJECT || p.ReportedName || 'LIHTC Project',
        city:  p.CITY || p.city || p.PROJ_CTY || '',
        units: parseInt(p.TOTAL_UNITS || p.total_units || p.N_UNITS || p.LI_UNITS || 0, 10),
        year:  yr,
        stage: c.stage,
        stageLabel: stageLabel(c),
        stageBasis: c.basis,
        stageEstimated: c.estimated,
        complianceStatus: c.status,
        dist:  Math.round(dist * 10) / 10
      };
    });

    // Stage counts
    var stageCounts = {};
    Object.values(PIPELINE_STAGES).forEach(function (s) { stageCounts[s] = 0; });
    classified.forEach(function (p) { stageCounts[p.stage]++; });

    var activeCount = (stageCounts[PIPELINE_STAGES.prePermit] || 0) +
                      (stageCounts[PIPELINE_STAGES.entitled]   || 0) +
                      (stageCounts[PIPELINE_STAGES.construction] || 0);

    var activeEstimated = classified.filter(function (p) {
      return p.stageEstimated && p.stage !== PIPELINE_STAGES.complete;
    }).length;

    // Absorption timeline: a heuristic — units not yet operating divided by
    // ABSORPTION_UNITS_PER_MONTH, rounded up to whole months.
    var totalActiveUnits = classified
      .filter(function (p) { return p.stage !== PIPELINE_STAGES.complete; })
      .reduce(function (s, p) { return s + p.units; }, 0);
    var absorptionMonths = totalActiveUnits > 0 ? Math.ceil(totalActiveUnits / ABSORPTION_UNITS_PER_MONTH) : 0;

    return {
      available:       true,
      total:           nearby.length,
      active:          activeCount,
      saturation:      activeCount >= SATURATION_THRESHOLD,
      stageCounts:     stageCounts,
      totalActiveUnits: totalActiveUnits,
      estimatedAbsorptionMonths: absorptionMonths,
      absorptionUnitsPerMonth: ABSORPTION_UNITS_PER_MONTH,
      absorptionBasis: 'Heuristic: units not yet operating \u00f7 ' + ABSORPTION_UNITS_PER_MONTH +
        ' units leased per month, a rule of thumb, not a lease-up rate measured for this market',
      activeStagesEstimated: activeEstimated,
      projects:        classified.sort(function (a, b) { return a.dist - b.dist; }).slice(0, 10)
    };
  }

  /* ── Scenario Analysis ───────────────────────────────────────────── */
  /**
   * Run multiple what-if scenarios for different proposed unit counts.
   * @param {object} acs - aggregated ACS metrics
   * @param {number} existingUnits - existing LIHTC units in buffer
   * @param {Array}  scenarioList - array of {label, proposedUnits, amiMix}
   * @param {number} [denominator] - the renter-household count the page's
   *   simulator's capture rate divides by (market-analysis.js
   *   projectCaptureDenominator).
   *   Without it the table used ACS renter_hh while the headline and the
   *   simulator used CHAS LIHTC-eligible renters (audit F3).
   * @param {Function} [scorer] - units -> computePma result with the
   *   headline's inputs (market-analysis.js _scenarioScorer).
   * @param {number} [penetrationDenominator] - renters qualified for any
   *   tax-credit tier, for the 85% check (CHFA 2027-28 QAP) on existing + proposed units;
   *   the capture denominator when absent.
   * @param {number} [checkExistingUnits] - existing tax-credit units for that
   *   check (CHFA's table counts tax-credit units only); existingUnits when
   *   absent.
   * @returns {Array} scenarioResults
   */
  function generateScenarios(acs, existingUnits, scenarioList, denominator, scorer, penetrationDenominator, checkExistingUnits) {
    if (!acs || !acs.renter_hh) return [];
    var den = Number(denominator) > 0 ? Number(denominator) : acs.renter_hh;

    var computePma      = window.PMAEngine && window.PMAEngine.computePma;
    var simulateCapture = window.PMAEngine && window.PMAEngine.simulateCapture;
    if (!computePma || !simulateCapture) return [];

    return scenarioList.map(function (scenario) {
      var units   = scenario.proposedUnits || 0;
      var amiMix  = scenario.amiMix || { ami60: units };
      // scorer: computePma bound to the headline's own inputs, so the
      // no-project row equals the PMA score (audit F2).
      var pma     = typeof scorer === 'function' ? scorer(units) : computePma(acs, existingUnits, units);
      var capture = simulateCapture(den, units, amiMix, checkExistingUnits != null ? checkExistingUnits : existingUnits, penetrationDenominator);

      return {
        label:        scenario.label || (units + ' units'),
        proposedUnits: units,
        amiMix:       amiMix,
        overall:      pma.overall,
        captureRisk:  pma.dimensions.captureRisk,
        captureRate:  capture.captureRate,
        risk:         capture.risk,
        riskLabel:    capture.riskLabel,
        flags:        pma.flags
      };
    });
  }

  /* ── Default scenario set ─────────────────────────────────────────── */
  function defaultScenarios(proposedUnits) {
    var base = proposedUnits || 100;
    return [
      { label: 'Baseline (' + base + ' units)',            proposedUnits: base,            amiMix: { ami60: base } },
      { label: 'Small (+' + Math.round(base * 0.5) + ')', proposedUnits: Math.round(base * 0.5),  amiMix: { ami60: Math.round(base * 0.5) } },
      { label: 'Large (+' + Math.round(base * 2) + ')',   proposedUnits: Math.round(base * 2),    amiMix: { ami60: Math.round(base * 2) } }
    ];
  }

  /* ── Full metadata export ─────────────────────────────────────────── */
  /**
   * Build a comprehensive export object with full provenance.
   * @param {object} result   - lastResult from runAnalysis
   * @param {object} quality  - from calculateDataQuality
   * @param {Array}  scenarios - from generateScenarios
   * @param {object} benchmark - from benchmarkVsReference
   * @param {object} pipeline  - from analyzeCompetitivePipeline
   * @returns {object} exportPayload
   */
  function exportWithMetadata(result, quality, scenarios, benchmark, pipeline) {
    return {
      exportedAt:     new Date().toISOString(),
      tool:           'COHO Analytics — Primary market area (PMA) analysis',
      version:        '2.0',
      provenance: {
        acsSources:   'US Census Bureau ACS 5-Year Estimates (B01003, B25003, B25004, B25070, B25064)',
        lihtcSource:  'HUD LIHTC Database (public)',
        geographySource: 'Census TIGERweb tract centroids',
        prop123Source: 'CHFA Prop 123 jurisdictions list',
        // Read from the loaded tract metrics' meta.vintage (see
        // _acsVintageLabel in js/market-analysis.js), never hard-coded.
        acsVintage:   (result && result.acsVintageLabel) || null,
        methodology:  'docs/MARKET_ANALYSIS_METHOD.md + docs/PMA_SCORING.md'
      },
      dataQuality:    quality || {},
      site: {
        lat:         result.lat,
        lon:         result.lon,
        bufferMiles: result.bufferMiles,
        tractCount:  result.tractCount
      },
      score: {
        overall:    result.overall,
        tier:       result.tier,
        dimensions: result.dimensions,
        flags:      result.flags,
        capture:    result.capture,
        // Existing affordable units ÷ qualified renters (PMAEngine.MEASURE_NAMES).
        captureMeasure: window.PMAEngine && window.PMAEngine.MEASURE_NAMES
          ? window.PMAEngine.MEASURE_NAMES.penetration : 'Existing affordable penetration',
        rentRatio:  result.rentRatio
      },
      rentSchedule: result.rentSchedule || { unavailableReason: 'subject_project_unavailable' },
      acs: result.acs || {},
      lihtc: {
        count:       result.lihtcCount,
        units:       result.lihtcUnits,
        prop123Count: result.prop123Count
      },
      existingAffordable: {
        count:              result.affordableCount,
        units:              result.affordableUnits,
        lihtcCount:         result.lihtcCount,
        otherAssistedCount: result.otherAssistedCount,
        unitsUnknownCount:  result.affordableUnitsUnknownCount,
        unitsUnavailableReason: result.affordableUnitsUnavailableReason,
        unitsFallbackCount: result.affordableUnitsFallbackCount,
        unitsFallbackReason: result.affordableUnitsFallbackReason,
        duplicatesRemoved:  result.affordableDuplicatesRemoved,
        duplicatesReason:   result.affordableDuplicatesReason
      },
      benchmark:  benchmark  || { available: false },
      pipeline:   pipeline   || { available: false },
      scenarios:  scenarios  || [],
      calculationLog: {
        bufferTractIds: result._tractIds || [],
        fallbackUsed:   result._fallbackUsed || false,
        scoringWeights: (window.PMAEngine && window.PMAEngine.WEIGHTS) || {}
      }
    };
  }

  /* ── Haversine fallback ───────────────────────────────────────────── */
  function _haversine(lat1, lon1, lat2, lon2) {
    var R  = 3958.8;
    var dL = (lat2 - lat1) * Math.PI / 180;
    var dO = (lon2 - lon1) * Math.PI / 180;
    var a  = Math.sin(dL / 2) * Math.sin(dL / 2) +
             Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
             Math.sin(dO / 2) * Math.sin(dO / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  /* ── Public API ──────────────────────────────────────────────────── */
  window.PMAEnhancements = {
    benchmarkVsReference:       benchmarkVsReference,
    fundedVsNotFunded:          fundedVsNotFunded,
    analyzeCompetitivePipeline: analyzeCompetitivePipeline,
    generateScenarios:          generateScenarios,
    defaultScenarios:           defaultScenarios,
    exportWithMetadata:         exportWithMetadata,
    PIPELINE_STAGES:            PIPELINE_STAGES,
    STAGE_BASIS:                STAGE_BASIS,
    classifyPipelineStage:      classifyPipelineStage,
    stageLabel:                 stageLabel,
    ABSORPTION_UNITS_PER_MONTH: ABSORPTION_UNITS_PER_MONTH,
    SATURATION_THRESHOLD:       SATURATION_THRESHOLD
  };

}());
