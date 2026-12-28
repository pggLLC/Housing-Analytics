/**
 * Step 7 — the recommendation, as data.
 *
 * Every conclusion this repo can reach is computed somewhere: the HNA's short
 * answer, the AMI-gap module, the ownership screen, the deal calculator. None
 * of them are ever assembled on one screen, so the reader finishes the workflow
 * holding six separate pages and no answer.
 *
 * This module is the assembly, and it is deliberately a DATA CONTRACT rather
 * than a harvest of the other pages' DOM. The workflow's own saved state is
 * already a DOM harvest — WorkflowState.setStep('hsa', …) stores
 * `costBurden: "49.5%"`, a formatted string scraped out of a <span> — and a
 * synthesis built on that inherits every one of its silences. A step that was
 * never opened and a step whose element was missing look identical.
 *
 * So place conclusions come from data/hna/jurisdiction-metrics-digest/<geoid>.json,
 * which carries value, confidence, source_id, as_of, geography_level and the
 * denominator for every one of its 136 metrics. Project facts come from
 * WorkflowState and are quoted back as what the reader RECORDED, never
 * re-derived.
 *
 * ── Insufficient evidence is the normal case, not the error case ──
 *
 * 220 of 546 Colorado jurisdictions carry `confidence: "low"` on the core need
 * metrics, and 199 have a cost-burden rate computed on a denominator below the
 * floor. For CDPs it is 146 of 210. A page that only worked when the data was
 * good would be wrong for most of the state, so the insufficient state is a
 * first-class verdict here with its own text, not a hole where a verdict
 * should be.
 *
 * The signal that matters most is not confidence but `geography_level`. A
 * small place's median home value often arrives as `county_context` — a real
 * number about the surrounding county, sitting in the place's record. Aetna
 * Estates (CDP) reports $52,038, which is Adams County's adjusted figure and
 * not any house in Aetna Estates. Presenting that as the place's answer is the
 * exact failure this page exists to stop, so a borrowed figure is always named
 * as borrowed.
 *
 * Pure. No DOM, no fetch, no clock: everything arrives as arguments.
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.RecommendationContract = api;
}(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var SCHEMA = 'workflow-recommendation/v1';

  /* States, worst first. A conclusion takes the worst state of the metrics
     that drive it — averaging them would let one solid number carry three
     absent ones. */
  var ESTABLISHED = 'established';
  var PROVISIONAL = 'provisional';
  var INSUFFICIENT = 'insufficient';
  var RANK = {};
  RANK[INSUFFICIENT] = 0;
  RANK[PROVISIONAL] = 1;
  RANK[ESTABLISHED] = 2;

  function worst(states) {
    return states.reduce(function (acc, state) {
      return RANK[state] < RANK[acc] ? state : acc;
    }, ESTABLISHED);
  }

  function num(value) {
    return typeof value === 'number' && isFinite(value) ? value : null;
  }

  /**
   * Read one digest metric into an evidence item, with its state and the
   * reason for that state.
   *
   * Order matters: a metric can be several kinds of unusable at once, and the
   * reader needs the one that would change what they do. "We have no figure"
   * ranks above "the figure is about the next town over", which ranks above
   * "the figure rests on 40 households".
   */
  function evidence(metrics, key, label, options) {
    options = options || {};
    var metric = metrics && metrics[key];
    var item = {
      key: key,
      label: label,
      value: null,
      unit: options.unit || null,
      source: null,
      asOf: null,
      confidence: null,
      geographyLevel: null,
      state: INSUFFICIENT,
      why: null,
      borrowedFrom: null
    };
    if (!metric) {
      item.why = 'This jurisdiction’s digest carries no ' + label.toLowerCase() + '.';
      return item;
    }
    item.value = metric.value === null || metric.value === undefined ? null : metric.value;
    item.source = metric.source_id || null;
    item.asOf = metric.as_of || null;
    item.confidence = metric.confidence || null;
    item.geographyLevel = metric.geography_level || null;

    // A level that is not the level the reader asked about is a figure about
    // somewhere else. Recorded whatever the state ends up being, because the
    // reader has to know it even when the number is otherwise usable.
    if (options.requestedLevel && item.geographyLevel
      && item.geographyLevel !== options.requestedLevel
      && !(options.requestedLevel === 'cdp' && item.geographyLevel === 'place')) {
      item.borrowedFrom = item.geographyLevel;
    }

    if (item.value === null || item.confidence === 'missing') {
      item.state = INSUFFICIENT;
      item.why = 'No figure is published for this jurisdiction.';
      return item;
    }
    if (item.confidence === 'low') {
      item.state = INSUFFICIENT;
      item.why = item.borrowedFrom
        ? 'The only figure available is ' + item.borrowedFrom.replace(/_/g, ' ') + ', not this jurisdiction.'
        : 'The underlying sample is too small for this figure to carry a decision.';
      return item;
    }
    if (metric.denominator_floor_applied === true) {
      item.state = INSUFFICIENT;
      item.why = 'The rate rests on ' + (num(metric.denominator) === null ? 'too few' : metric.denominator)
        + ' households — below the ' + (metric.min_denominator || 'minimum') + ' this repo will report a rate on.';
      return item;
    }
    if (item.borrowedFrom) {
      item.state = PROVISIONAL;
      item.why = 'This is the ' + item.borrowedFrom.replace(/_/g, ' ') + ' figure standing in for the jurisdiction.';
      return item;
    }
    if (item.confidence === 'medium' || item.confidence === 'acs_raw') {
      item.state = PROVISIONAL;
      item.why = item.confidence === 'acs_raw'
        ? 'Census self-reported value rather than a transaction-based index.'
        : 'Reported with medium confidence; treat it as a direction, not a number.';
      return item;
    }
    item.state = ESTABLISHED;
    return item;
  }

  function conclusion(id, question, items, verdictFn) {
    var computedAt = COMPUTED_AT[id] || null;
    var state = worst(items.map(function (item) { return item.state; }));
    var usable = items.filter(function (item) { return item.state !== INSUFFICIENT; });
    var verdict = state === INSUFFICIENT ? null : verdictFn(items);
    return {
      id: id,
      question: question,
      state: state,
      // Present even when the conclusion is insufficient: a reader who is told
      // the evidence is too thin most wants to go and look at it.
      computedAt: computedAt,
      verdict: verdict && verdict.verdict || null,
      plain: verdict && verdict.plain
        || 'There is not enough evidence here to answer this one.',
      // What produced the answer, as state, where a conclusion has more than
      // one possible method (production: workforce vs resident_growth).
      basis: verdict && verdict.basis || null,
      evidence: items,
      // What would have to be true to answer it. Named, so the reader knows
      // whether this is fixable by them (open the step) or not (no data
      // exists for a place this small).
      blocking: state === INSUFFICIENT
        ? items.filter(function (item) { return item.state === INSUFFICIENT; })
          .map(function (item) { return item.label + ' — ' + item.why; })
        : [],
      usableCount: usable.length,
      evidenceCount: items.length
    };
  }

  function band(value, thresholds, labels) {
    for (var i = 0; i < thresholds.length; i++) {
      if (value >= thresholds[i]) return labels[i];
    }
    return labels[labels.length - 1];
  }

  /**
   * Where each conclusion was computed.
   *
   * #1620 §6 criterion 7 asks for "one screen, conclusion first, then evidence
   * links back to steps 2-6". Before this the evidence tables named their
   * source_id and nothing more, so a reader could see that a figure came from
   * `hud-chas-place-apportioned` and still had no way to reach the page that
   * shows the working.
   *
   * Four of the six point at the same chapter. That is not laziness — "How
   * much of what, for whom, and what is already available" is the chapter that
   * carries the scorecard, the 20-year need, the ownership screen and the
   * transit zone screen, and sending the reader somewhere tidier would send
   * them somewhere the number is not.
   *
   * The anchors are guarded: test:recommendation asserts each page exists and
   * actually contains that id, so a chapter that moves a section breaks the
   * build rather than shipping a link that scrolls nowhere.
   */
  var COMPUTED_AT = {
    need: { page: 'hna-what-to-do.html', anchor: 'hnaScorecardPanel',
      label: 'the need scorecard' },
    affordability: { page: 'hna-what-households-can-afford.html', anchor: 'statRentBurden',
      label: 'what households can afford' },
    production: { page: 'hna-what-to-do.html', anchor: 'statUnitsNeed',
      label: 'how many homes are needed' },
    ownership: { page: 'hna-what-to-do.html', anchor: 'affordable-ownership-need-section',
      label: 'the ownership screen' },
    confidence: { page: 'hna-what-to-do.html', anchor: 'hnaGapCoveragePanel',
      label: 'the gap-coverage panel' },
    transit: { page: 'hna-what-to-do.html', anchor: 'hnaTransitZonePanel',
      label: 'the transit zone screen' }
  };

  /* The six questions, in the order they are shown. The first five are the
     HNA's own short answer; the sixth is its "Potential location" section. */
  var CONCLUSION_IDS = ['need', 'affordability', 'production', 'ownership', 'confidence', 'transit'];

  /* ── The five digest conclusions ────────────────────────────────────────
     Same five the HNA's own short answer uses — need, affordability,
     production, ownership, confidence — so a reader who saw them there meets
     the same vocabulary here rather than a second, differently-named summary
     of the same jurisdiction. The sixth, transit, is below. */

  function buildConclusions(metrics, level) {
    var ev = function (key, label, options) {
      return evidence(metrics, key, label, Object.assign({ requestedLevel: level }, options || {}));
    };

    // overall_need_score is the HNA priority score: 55% need, 45% opportunity, times a data-confidence
    // multiplier (scripts/hna/build_ranking_index.py). It is named as that, never as need alone, so thin data
    // or low opportunity cannot read as low need (outside messaging review, 18 Nov 2026).
    var need = conclusion('need', 'Where does it rank on need and opportunity?', [
      ev('overall_need_score', 'HNA priority score (55% need, 45% opportunity)'),
      ev('rank', 'Rank among 546 Colorado jurisdictions')
    ], function (items) {
      var score = num(items[0].value);
      var rank = num(items[1].value);
      // The tier phrase has to read as an answer on its own AND inside a
      // sentence. Gluing a noun onto it produced "Among the highest in
      // Colorado housing need", so each tier carries its own sentence.
      var TIERS = [
        { at: 70, verdict: 'Among the highest in Colorado', sentence: 'On the HNA priority score it is among the highest in the state' },
        { at: 55, verdict: 'High', sentence: 'On the HNA priority score it ranks high' },
        { at: 40, verdict: 'Moderate', sentence: 'On the HNA priority score it ranks in the middle' },
        { at: -Infinity, verdict: 'Lower', sentence: 'On the HNA priority score it ranks below most of the state' }
      ];
      var tier = TIERS.find(function (row) { return score >= row.at; });
      return {
        verdict: tier.verdict,
        plain: tier.sentence
          + (rank === null ? '' : ', ranked ' + rank + ' of 546 Colorado jurisdictions')
          + '. The score is 55% need and 45% opportunity, and thin data lowers it, so a low rank is not low need.'
      };
    });

    var affordability = conclusion('affordability', 'Who is priced out?', [
      ev('pct_cost_burdened', 'Renters paying over 30% of income'),
      ev('pct_renter_severe_burdened', 'Renters paying over 50% of income')
    ], function (items) {
      var cb30 = num(items[0].value);
      var cb50 = num(items[1].value);
      var tier = band(cb30, [50, 35, 20], ['High', 'Elevated', 'Moderate', 'Lower']);
      // The two shares can come from different surveys, years and geography
      // (ACS 5-year for over 30%, HUD CHAS built from tracts for over half).
      // When they do, each sentence carries its own period, so they do not read
      // as nested shares of one count (Codex content QA C05, 22 Nov 2026).
      var same = items[0].source === items[1].source && items[0].asOf === items[1].asOf;
      var period = function (item) {
        var t = item.asOf ? String(item.asOf) : '';
        if (/apportion/i.test(item.source || '')) t += (t ? ', ' : '') + 'estimated from census tracts';
        return t ? ' (' + t + ')' : '';
      };
      return {
        verdict: tier + ' renter cost burden',
        plain: cb50 === null
          ? cb30 + '% of renter households pay more than 30% of income on rent' + period(items[0]) + '.'
          : same
            ? cb30 + '% of renter households pay more than 30% of income on rent, and ' + cb50 + '% pay more than half' + period(items[0]) + '.'
            : cb30 + '% of renter households pay more than 30% of income on rent' + period(items[0]) + '. '
              + 'A separate count puts ' + cb50 + '% paying more than half' + period(items[1])
              + '. The two come from different surveys and years, so one is not a share of the other.'
      };
    });

    var production = conclusion('production', 'How many homes are needed?', [
      ev('future_units_needed_20yr', 'Additional homes needed over 20 years'),
      ev('housing_gap_units', 'Renters minus homes priced for them, at or below 30% AMI (price-only)')
    ], function (items) {
      var future = num(items[0].value);
      var gap = num(items[1].value);
      // What the 20-year figure counts: projected resident growth, plus homes
      // for a quarter of today's in-commuter households at or below 120% AMI where the
      // in-commuter figure exists. The sentence names both parts rather than
      // inheriting the digest's DOLA source id.
      var reading = metrics.future_units_reading ? metrics.future_units_reading.value : null;
      var growth = metrics.future_units_growth_20yr ? num(metrics.future_units_growth_20yr.value) : null;
      var incommuters = metrics.incommuter_need_units ? num(metrics.incommuter_need_units.value) : null;
      var fmt = function (v) { return Math.abs(v).toLocaleString('en-US'); };
      var withInc = reading === 'resident_growth_plus_incommuters' && growth !== null && incommuters !== null;
      var incText = fmt(incommuters || 0) + ' for a quarter of today\u2019s in-commuter households at or below 120% AMI if they moved closer';
      // Where projected households fall, growth is negative and so may be the
      // total: a total below zero is a surplus, said in words, never as
      // "-1,030 additional homes".
      var lead = '';
      if (future !== null && future < 0) {
        lead = 'The homes needed for projected households fall by about ' + fmt(growth !== null ? growth : future) + ' over 20 years'
          + (withInc ? ', more than the ' + incText : '')
          + ': roughly ' + fmt(future) + ' fewer homes needed for growth';
      } else if (future !== null) {
        var how = '';
        if (withInc && growth >= 0) {
          how = ': ' + fmt(growth) + ' for projected resident growth, plus ' + incText;
        } else if (withInc) {
          how = ': ' + incText + ', less ' + fmt(growth) + ' as projected households fall';
        } else if (reading === 'resident_growth') {
          how = ', from projected resident growth';
        }
        lead = 'Roughly ' + fmt(future) + ' additional homes over 20 years' + how;
      }
      return {
        verdict: future === null
          ? 'Gap of ' + gap.toLocaleString('en-US') + ' homes today'
          : future < 0
            ? fmt(future) + ' fewer homes needed for growth over 20 years'
            : fmt(future) + ' homes over 20 years',
        plain: lead
          + (gap === null ? '' : (future === null ? 'A price-only gap of ' : ', against a price-only gap of ')
            + gap.toLocaleString('en-US') + ' homes at or below 30% AMI today (every rental priced for that income, whoever rents it; HUD\u2019s affordable-and-available count is on the needs assessment)') + '.'
          + (future !== null && future < 0 ? ' Fewer homes needed for growth is not a count of spare homes, and it does not show that no homes need replacing, preserving or making affordable.' : ''),
        basis: reading
      };
    });

    // The ownership engine already publishes a recommendation in words. It is
    // quoted rather than re-derived — two producers of one recommendation is
    // how this repo has been bitten before, and the engine is the producer.
    var ownership = conclusion('ownership', 'Rental, ownership, or both?', [
      ev('ownership_need_recommendation', 'Tenure recommendation'),
      ev('ownership_need_data_quality', 'Ownership screen data quality'),
      ev('ownership_need_ownership_fit_tier', 'Ownership fit')
    ], function (items) {
      var rec = items[0].value;
      var fit = items[2].value;
      if (rec === 'Verify locally') {
        return {
          verdict: 'No clear signal',
          plain: 'The screen does not lean either way here — this one needs local judgement '
            + 'rather than a number.'
        };
      }
      return {
        verdict: rec,
        plain: rec + (fit ? ', with ' + String(fit).toLowerCase() + ' ownership fit' : '') + '.'
      };
    });

    var confidence = conclusion('confidence', 'How hard can you lean on this?', [
      ev('score_confidence_multiplier', 'Score confidence multiplier')
    ], function (items) {
      var mult = num(items[0].value);
      var tier = band(mult, [0.97, 0.92], ['High', 'Moderate', 'Limited']);
      return {
        // "Public-data" is load-bearing. This multiplier grades the digest's
        // evidence and nothing else; it read as confidence in the whole
        // recommendation while the reader had run no market analysis and no
        // scenarios. build() appends which project steps it does not cover.
        verdict: tier + ' public-data confidence',
        plain: tier + ' confidence in the public data behind the scores above; '
          + 'they are a screening read, not a study.'
      };
    });

    return [need, affordability, production, ownership, confidence];
  }

  /* ── The sixth conclusion: transit-zone eligibility (HB26-1065, #1937) ───
     Not a digest metric. The caller passes TransitZone.areaSummary() for this
     geography — the same summary the needs assessment's "Potential location"
     panel, the for-sale study and the HNA exports read — so the share, its
     rounding and the designation note are the ones those surfaces show.

     It is never established. An area share is the stop-based screen whether
     or not OEDIT has published its map (only a specific site can be checked
     against the map), so its best state is provisional, and the designation
     note travels with it into the page and the PDF.

     PC-2: the Transit Zone credit is a rental-housing credit. For a project
     recorded as ownership, the conclusion names it only as a reason to add a
     rental component — never as a source for the project. No amount is shown
     here: the QAP's per-project pairing depends on the deal's credit
     type, so it is stated in the deal calculator (#1973), not at area level. */
  var TRANSIT_SOURCE = 'transit-stops-statewide-co';

  function transitConclusion(tz, dealMode) {
    // Both distances come from the summary (the zone-map status file); an
    // unknown one is left out of the label, never filled in.
    var radius = tz && Number.isFinite(tz.radiusMiles) && tz.radiusMiles > 0 ? tz.radiusMiles : null;
    var hm = tz && tz.halfMile || null;
    var within = radius !== null
      ? 'Share within ' + radius + ' miles of a confirmed transit stop'
      : 'Share within the zone-screen radius of a confirmed transit stop';
    var half = hm
      ? 'Share within ' + hm.label + ' of a confirmed stop (QAP transit-oriented distance)'
      : 'Share within the QAP transit-oriented distance of a confirmed stop';
    function item(key, label, value, extra, missing) {
      var ok = !!(tz && tz.status === 'ok') && !missing;
      return {
        key: key, label: label,
        value: ok ? value : null,
        unit: null,
        source: TRANSIT_SOURCE,
        asOf: ok && tz.stopsGenerated ? String(tz.stopsGenerated).slice(0, 10) : null,
        confidence: null,
        geographyLevel: null,
        state: ok ? PROVISIONAL : INSUFFICIENT,
        why: ok ? tz.designationNote + (extra ? ' ' + extra : '')
          : missing || (tz && tz.unavailableReason) || 'The transit zone figures were not loaded for this page.',
        borrowedFrom: null
      };
    }
    // The half-mile share always carries the shared straight-line / walking
    // disclosure (TransitZone.qapTodDistance, #1961).
    var halfMissing = tz && tz.status === 'ok' && !hm
      ? (tz.halfMileUnavailableReason || 'The transit-oriented distance could not be read.') : null;
    var radiusItem = item('transit_share_within_radius_confirmed', within, tz && tz.shareLabel);
    var halfItem = item('transit_share_within_half_mile_confirmed', half, tz && tz.halfMileLabel,
      tz && tz.halfMileDisclosure, halfMissing);
    // The verdict rests on the radius share alone. A half-mile share that
    // cannot be shown is listed as insufficient evidence, but does not
    // withdraw the zone screen's answer.
    var items = halfMissing ? [radiusItem] : [radiusItem, halfItem];
    var result = conclusion('transit', 'Could a site here be in a Transit Zone?', items, function () {
      var name = tz.name || 'this jurisdiction';
      var credit = dealMode === 'ownership'
        ? ' The Transit Zone credit is for rental housing, so for this for-sale project it matters only if a rental component is added.'
        : ' A rental project on a site inside an OEDIT-designated zone may be eligible for the Transit Zone state credit (HB26-1065); CHFA\u2019s adopted 2027\u201328 QAP sets the per-project amount by credit type (see the deal calculator).';
      var verdict;
      var plain;
      if (tz.noneWithinRadius) {
        verdict = 'No site passes the ' + tz.radiusMiles + '-mile screen';
        plain = 'No part of ' + name + ' is within ' + tz.radiusMiles + ' miles of a transit stop that CDOT or a transit agency publishes.';
        credit = '';
      } else if (tz.edgeOnly) {
        verdict = 'Only an edge strip passes the ' + tz.radiusMiles + '-mile screen';
        plain = 'Less than 1% of ' + name + ', a strip along its edge, is within ' + tz.radiusMiles
          + ' miles of a confirmed transit stop.';
      } else {
        verdict = tz.shareLabel + ' of the area passes the ' + tz.radiusMiles + '-mile screen';
        plain = tz.shareLabel + ' of ' + name + ' is within ' + tz.radiusMiles
          + ' miles of a confirmed transit stop, so sites there could be in a Transit and Housing Investment Zone.';
      }
      return { verdict: verdict, plain: plain + credit + ' ' + tz.designationNote, basis: tz.designation };
    });
    if (halfMissing) {
      result.evidence = [radiusItem, halfItem];
      result.evidenceCount = result.evidence.length;
    }
    return result;
  }

  /**
   * The headline.
   *
   * It names a tenure strategy only when the ownership conclusion actually
   * reached one. Otherwise it says there is no recommendation and why, rather
   * than softening an absence into a hedge that reads like advice.
   */
  function headline(conclusions, geographyName) {
    var byId = {};
    conclusions.forEach(function (item) { byId[item.id] = item; });
    var ownership = byId.ownership;
    var need = byId.need;
    var blocked = conclusions.filter(function (item) { return item.state === INSUFFICIENT; });

    if (!ownership || ownership.state === INSUFFICIENT || ownership.verdict === 'No clear signal') {
      return {
        state: INSUFFICIENT,
        verdict: 'No recommendation for ' + geographyName,
        plain: ownership && ownership.verdict === 'No clear signal'
          ? 'The ownership screen does not lean either way for ' + geographyName
            + '. That is a finding, not a gap: a strategy here has to come from local knowledge '
            + 'the public data does not carry.'
          : 'There is not enough public evidence to recommend a housing strategy for '
            + geographyName + '. What is missing is listed under each question below.',
        blockedCount: blocked.length
      };
    }
    var confident = ownership.state === ESTABLISHED && need && need.state !== INSUFFICIENT;
    return {
      state: ownership.state,
      verdict: ownership.verdict,
      plain: (confident
        ? 'The public evidence for ' + geographyName + ' points to '
        : 'On the evidence available for ' + geographyName + ', the direction is ')
        + String(ownership.verdict).toLowerCase() + '. '
        + (blocked.length
          ? blocked.length + ' of the ' + conclusions.length + ' questions below could not be answered from public data.'
          : 'All ' + conclusions.length + ' questions below are answered from public data.'),
      blockedCount: blocked.length
    };
  }

  /* ── What the reader actually did ────────────────────────────────────────
     Quoted, never recomputed. These arrive from WorkflowState as formatted
     strings harvested from each page's DOM, so the honest thing is to present
     them as a record of a step, stamped with when it was taken — not to treat
     them as inputs to a calculation. */

  var STEPS = [
    { key: 'jurisdiction', label: 'Jurisdiction', href: 'select-jurisdiction.html',
      fields: [['name', 'Jurisdiction'], ['geoType', 'Level']] },
    { key: 'hsa', label: 'Housing needs assessment', href: 'hna-what-housing-exists.html',
      fields: [['population', 'Population'], ['medianRent', 'Median rent'], ['costBurden', 'Cost burden']] },
    { key: 'market', label: 'Rental market check', href: 'deal-market-analysis.html',
      // Market Analysis saves the PMA score as pmaScore and its tier word as
      // pmaTier. This step once read score/label, which no page writes, so a
      // run analysis was quoted with no figures.
      // The redesigned Market check saves its capture rates as shown (paul, 27 Dec 2026, "build the handoff fixes"):
      // captureRate, chfaRate, tightest, area, counts, all as the page wrote them. Old saves still quote pmaScore/pmaTier.
      fields: [['captureRate', 'Capture rate'], ['chfaRate', 'CHFA rate, comparable homes counted'], ['tightest', 'Tightest level'],
        ['area', 'Market area'], ['counts', 'Renters counted on'], ['pmaScore', 'PMA score'], ['pmaTier', 'Tier']] },
    { key: 'scenario', label: 'Scenarios', href: 'hna-scenario-builder.html',
      fields: [['county', 'County']] },
    // Rental and ownership saves carry different fields, and each is quoted
    // only under its own mode (PC-2). An ownership project quoting "Annual
    // credits" and "First mortgage" is the defect this split exists to stop:
    // the rental panel is computed even in ownership mode, and the old save
    // read it regardless.
    { key: 'deal', label: 'Deal test', href: 'deal-calculator.html',
      fieldsByMode: {
        rental: [['outputs.gap', 'Funding gap'], ['outputs.annualCredits', 'Annual credits'],
          ['outputs.firstMortgage', 'First mortgage']],
        ownership: [['outputs.maxAffordablePrice', 'Max affordable sale price'],
          ['outputs.subsidyGapPerUnit', 'Subsidy gap per unit'],
          ['outputs.totalOwnershipGap', 'Total ownership gap']]
      } }
  ];

  var MODE_LABEL = { rental: 'rental (LIHTC)', ownership: 'for-sale ownership' };

  /* The analysis steps a recommendation about a PROJECT depends on. The
     jurisdiction and HNA steps describe the place, which the digest already
     covers; these three describe the project, which it cannot. */
  var PROJECT_STEPS = ['market', 'scenario', 'deal'];

  function dig(source, path) {
    return path.split('.').reduce(function (acc, part) {
      return acc && typeof acc === 'object' ? acc[part] : undefined;
    }, source);
  }

  // A project step saved under another jurisdiction describes that place, not
  // this one. Steps saved before the stamp existed carry no savedForGeoid and
  // are read as before, since nothing says where they were saved.
  function savedElsewhere(project, step, data) {
    if (step.key === 'hsa') return hnaSavedElsewhere(project, data);
    if (PROJECT_STEPS.indexOf(step.key) === -1 || !data.savedForGeoid) return false;
    var current = project && project.jurisdiction && project.jurisdiction.geoid;
    return !!current && String(current) !== String(data.savedForGeoid);
  }

  // The needs assessment step is the old HNA pages' snapshot (population, median
  // rent, cost burden as shown). Those pages never stamped a place on it, so a
  // place changed afterwards left the old place's figures quoted under the new
  // one (Codex review, 2 Dec 2026: a Mesa County Recommendation quoted Fruita's
  // population, rent and burden from a record saved before the change). The
  // snapshot does carry the page's place label (geography: the HNA place pill,
  // the same option text the page saved as the jurisdiction's name), so the two
  // are compared. A snapshot without that label is read as saved elsewhere when
  // the place was recorded after it. In doubt the figures are not quoted: the
  // step still shows as recorded, with a note to reopen it.
  function placeKey(x) {
    // "Fruita (city)", "Fruita city" and "Fruita" are one place; "Mesa County" stays a county.
    return String(x || '').toLowerCase().split(/\s[\u00b7|,]\s/)[0].replace(/\([^)]*\)/g, ' ')
      .replace(/\s+(city|town|cdp)\s*$/, '').replace(/\s+/g, ' ').trim();
  }
  function hnaSavedElsewhere(project, data) {
    var j = project && project.jurisdiction;
    if (!j || !j.geoid) return false;
    if (data.savedForGeoid) return String(j.geoid) !== String(data.savedForGeoid);
    var names = [j.name, j.displayName].map(placeKey).filter(Boolean);
    var label = placeKey(data.geography);
    if (label && names.length) return names.indexOf(label) === -1;
    var at = Date.parse(j.completedAt || ''), saved = Date.parse(data.completedAt || '');
    return isFinite(at) && isFinite(saved) && at > saved;
  }

  function projectRecord(project) {
    return STEPS.map(function (step) {
      var data = project && (project[step.key] || (project.steps && project.steps[step.key]));
      if (!data || !data.completedAt) {
        return {
          key: step.key, label: step.label, href: step.href,
          status: 'not_run', recordedAt: null, fields: []
        };
      }
      var mode = null;
      var note = null;
      var pairs = step.fields || [];
      var stale = savedElsewhere(project, step, data);
      if (step.fieldsByMode) {
        mode = data.dealMode === 'ownership' || data.dealMode === 'rental' ? data.dealMode : null;
        if (mode) {
          pairs = step.fieldsByMode[mode];
        } else {
          // Saved before the calculator recorded its mode. The values could
          // be either path's, and quoting LIHTC figures for what may have
          // been an ownership project is the defect, so none are quoted.
          pairs = [];
          note = 'Saved before the calculator recorded whether this was a rental or an '
            + 'ownership deal, so its figures are not quoted. Reopen the step and save again.';
        }
      }
      if (stale) {
        pairs = [];
        note = 'Saved for ' + (data.savedForName || (step.key === 'hsa' && data.geography) || 'another jurisdiction')
          + ', before the jurisdiction changed, so its figures are not quoted here. '
          + 'Reopen the step and save it for this place.';
      }
      var fields = pairs.map(function (pair) {
        var value = dig(data, pair[0]);
        return {
          label: pair[1],
          value: (value === null || value === undefined || value === '') ? null : String(value)
        };
      }).filter(function (field) { return field.value !== null; });
      var record = {
        key: step.key, label: step.label, href: step.href,
        status: 'recorded', recordedAt: data.completedAt, fields: fields
      };
      if (step.fieldsByMode) {
        record.mode = mode;
        if (mode) record.label = step.label + ' \u2014 ' + MODE_LABEL[mode];
        // A quick estimate saved from the Deal calculator is quoted as one, never as a full pro forma.
        if (mode && data.quick === true) {
          record.label += ', quick estimate';
          record.quick = true;
          if (!note) note = 'A quick estimate from the Deal calculator, not a full pro forma. Open the full Deal Calculator for every line.';
        }
      }
      if (note) record.note = note;
      if (stale) record.savedElsewhere = true;
      return record;
    });
  }

  function sourcesOf(conclusions) {
    var seen = {};
    var out = [];
    conclusions.forEach(function (item) {
      item.evidence.forEach(function (field) {
        if (!field.source || seen[field.source]) return;
        seen[field.source] = true;
        out.push({ source: field.source, asOf: field.asOf });
      });
    });
    return out;
  }

  /**
   * @param {Object} input.digest    parsed jurisdiction-metrics-digest/<geoid>.json
   * @param {Object} input.project   WorkflowState active project, or null
   * @param {Object} input.transitZone  TransitZone.areaSummary() for this
   *                                   geography, or null when it did not load
   * @param {string} input.generatedAt  ISO stamp supplied by the caller
   */
  function build(input) {
    input = input || {};
    var digest = input.digest;
    if (!digest || !digest.geography || !digest.metrics) {
      return {
        schema: SCHEMA,
        geography: null,
        generatedAt: input.generatedAt || null,
        headline: {
          state: INSUFFICIENT,
          verdict: 'No jurisdiction selected',
          plain: 'Choose a jurisdiction and this page will assemble what the public '
            + 'data says about it, alongside whatever you have recorded in the workflow.',
          blockedCount: 0
        },
        conclusions: [],
        project: projectRecord(input.project),
        sources: []
      };
    }
    var level = digest.geography.type === 'county' ? 'county' : 'place';
    var project = projectRecord(input.project);
    var deal = project.filter(function (step) { return step.key === 'deal'; })[0];
    var tz = input.transitZone && input.transitZone.geoid === digest.geography.geoid ? input.transitZone : null;
    if (input.transitZone && !tz) {
      // A summary for another geography is worse than none: it would print
      // that place's share under this place's name.
      tz = { status: 'unavailable', unavailableReason: 'The transit zone figures loaded were for a different jurisdiction.' };
    }
    var conclusions = buildConclusions(digest.metrics, level)
      .concat([transitConclusion(tz, deal && deal.mode)]);
    var head = headline(conclusions, digest.geography.name);
    var notRun = project.filter(function (step) {
      // A step saved for another place does not cover this project either.
      return PROJECT_STEPS.indexOf(step.key) !== -1 && (step.status === 'not_run' || step.savedElsewhere);
    }).map(function (step) { return step.label; });
    if (notRun.length) {
      var list = notRun.join(', ');
      var gapLine = ' Not yet run for this project: ' + list + '.';
      conclusions.forEach(function (item) {
        if (item.id === 'confidence' && item.verdict) {
          item.plain += ' It does not cover your project: ' + list
            + (notRun.length === 1 ? ' has' : ' have') + ' not been run.';
        }
      });
      if (head.state !== INSUFFICIENT) head.plain += gapLine;
    }
    return {
      schema: SCHEMA,
      geography: {
        geoid: digest.geography.geoid,
        name: digest.geography.name,
        type: digest.geography.type,
        containingCounty: digest.geography.containingCounty || null
      },
      generatedAt: input.generatedAt || null,
      digestGeneratedAt: (digest.generated_from || {}).ranking_index_generated_at || null,
      headline: head,
      conclusions: conclusions,
      project: project,
      projectStepsNotRun: notRun,
      sources: sourcesOf(conclusions)
    };
  }

  return {
    SCHEMA: SCHEMA,
    COMPUTED_AT: COMPUTED_AT,
    CONCLUSION_IDS: CONCLUSION_IDS.slice(),
    ESTABLISHED: ESTABLISHED,
    PROVISIONAL: PROVISIONAL,
    INSUFFICIENT: INSUFFICIENT,
    STEPS: STEPS.map(function (s) { return { key: s.key, label: s.label, href: s.href }; }),
    PROJECT_STEPS: PROJECT_STEPS.slice(),
    evidence: evidence,
    worst: worst,
    buildConclusions: buildConclusions,
    transitConclusion: transitConclusion,
    headline: headline,
    projectRecord: projectRecord,
    build: build
  };
}));
