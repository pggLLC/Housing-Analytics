/**
 * js/hna/hna-ownership-need.js
 * Affordable Ownership Need screening calculations.
 *
 * Pure functions only: no DOM reads, no fetches. Callers pass parsed CHAS,
 * AMI-gap, and home-value records.
 */
(function () {
  'use strict';

  var MORTGAGE_RATE = (typeof window !== 'undefined' && window.OwnershipFinance && window.OwnershipFinance.MORTGAGE_RATE) || null;
  var BANDS = ['lte30', '31to50', '51to80', '81to100', '100plus'];
  var MODERATE_BANDS = ['51to80', '81to100'];
  var PRICE_BAND_SCREEN_LABEL = 'potential buyer pool (moderate-income renter households) - not committed demand';
  var CHAS_TOP_BAND_LIMIT = 'Not derivable from CHAS — the top band (100plus) is unbounded above 100% AMI.';
  var OWNER_VALUE_BINS = [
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

  var CONSTANTS = {
    rentalPressure: {
      renterCb30Share: [0.35, 0.42, 0.47],
      renterCb50Share: [0.15, 0.21, 0.24],
      renterShare: [0.24, 0.28, 0.32],
      // Overcrowded homes (more than one person per room, ACS DP04_0078E + DP04_0079E over DP04_0076E), the
      // ranking index's own formula. Cuts at 1x, 1.5x and 2x Colorado's rate: 56,787 of 2,374,218 occupied homes,
      // 2.4% (ACS 2020-2024 5-year, data/hna/summary/08.json). Added 3 Dec 2026 (paul, from the suppressed-demand
      // audit; "crowding only raises"): a town short of rentals can show low burden because households double up
      // instead of paying more, and crowding is where that shows. Crowding stands in for the renter share in a
      // second reading, and the tier takes the higher of the two, so it can raise a tier and never lower one.
      overcrowdingRate: [0.024, 0.036, 0.048],
    },
    ownershipPressure: {
      ownerCb30Share: [0.19, 0.21, 0.25],
      ownerCb50Share: [0.08, 0.09, 0.10],
      moderateOwnerCbShare: [0.18, 0.29, 0.36],
    },
    ownershipFit: {
      moderateRenterHouseholds: [200, 500, 1400],
      moderateRenterShare: [0.30, 0.33, 0.36],
    },
    // Fewest households in a tenure for a pressure tier: the floor under which the place profiles and the HNA
    // scorecard print no rate ("Too few households for a rate", MIN_HH_FOR_RATE in scripts/hna/build_place_pages.py,
    // SCORECARD_MIN_RENTER_HH in need-scorecard.js). paul, 17 Dec 2026 (audit CP-01/CP-02): one rule for rate and label,
    // so a town with no renters, or 8, no longer reads "Low" or "Very High" rental pressure.
    minTenureHouseholds: 50,
    deepAffordability: {
      lte30RenterCb50ShareHigh: 0.57,
      lte30RenterCb50CountMin: 150,
      lte30RenterCb50TotalHouseholdShareMin: 0.03,
    },
    affordabilityAssumptions: {
      // The one dated PMMS rate, read from OwnershipFinance.MORTGAGE_RATE,
      // which every page loads before this file. The literal is only for
      // engine-less vm contexts; test/mortgage-rate-one-source.test.js pins it
      // to MORTGAGE_RATE so the two cannot drift.
      pmms30YearRate: MORTGAGE_RATE ? MORTGAGE_RATE.rateAnnual : 0.0721,
      pmmsDate: MORTGAGE_RATE ? MORTGAGE_RATE.week : '2026-12-24',
      pmmsSource: MORTGAGE_RATE ? MORTGAGE_RATE.source : 'Freddie Mac PMMS 30-year fixed average, week of December 24, 2026',
      termYears: 30,
      frontEndRatio: 0.30,
      downPaymentRate: 0.10,
      propertyTaxRate: 0.00482,
      insuranceRate: 0.00683,
      pmiRate: 0.0050,
      // PMI stops at 20% down. This kernel had no gate at all, so it was the
      // odd one of three: HNAUtils.computeIncomeNeeded passes pmiLtvGate:true
      // at every call site, and the model registry now sets it on both
      // conventional-PMI models. All three agreed anyway, because all three
      // put 10% down — a rule can be missing for a long time when the only
      // input it reacts to never changes.
      pmiLtvGate: true,
    },
  };

  var SCREENING_CAVEAT = 'Screening estimate only; verify local prices, financing assumptions, assistance programs, household size, and local deed-restriction policy before using this for a project decision.';

  // Missing is never zero (Codex model audit F3): Number(null), Number('') and Number(false) are 0, so a renter count or
  // burden share the source left blank would read as "no renters" and flip the advice. Only real numbers pass.
  function num(value) {
    if (value == null || value === '' || typeof value === 'boolean') return null;
    var n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function cleanNumber(value) {
    var n = num(value);
    return n == null ? 0 : n;
  }

  function safeDiv(n, d) {
    n = num(n);
    d = num(d);
    if (n == null || d == null || d === 0) return 0;
    return n / d;
  }

  function round(value, digits) {
    var n = num(value);
    if (n == null) return null;
    var m = Math.pow(10, digits == null ? 1 : digits);
    return Math.round(n * m) / m;
  }

  function sumBands(map, bands, field) {
    map = map || {};
    return (bands || BANDS).reduce(function (sum, band) {
      return sum + cleanNumber(map[band] && map[band][field]);
    }, 0);
  }

  // Like sumBands, but null unless every band carries the field: a source with no band detail has no total, not zero,
  // and a total of only the bands that are present would undercount and read as complete (Codex soft-launch check).
  // bandsPartial() says when some bands carry it and others do not, so the gap is named, not hidden.
  function sumBandsOrNull(map, bands, field) {
    map = map || {};
    var vals = (bands || BANDS).map(function (band) { return num(map[band] && map[band][field]); });
    if (vals.some(function (v) { return v == null; })) return null;
    return vals.reduce(function (sum, v) { return sum + v; }, 0);
  }
  function bandsPartial(map, bands, field) {
    map = map || {};
    var have = (bands || BANDS).filter(function (band) { return num(map[band] && map[band][field]) != null; }).length;
    return have > 0 && have < (bands || BANDS).length;
  }

  function hasAllBands(map) {
    return !!map && BANDS.every(function (band) {
      return map[band] && num(map[band].total) != null;
    });
  }

  function componentLevel(value, cuts) {
    value = num(value);
    if (value == null) return 0;
    if (value >= cuts[2]) return 3;
    if (value >= cuts[1]) return 2;
    if (value >= cuts[0]) return 1;
    return 0;
  }

  // Share of occupied homes with more than one person per room, from an ACS profile; null when not measured or
  // the base is under 50 homes (the ranking index's _MIN_RATE_DENOMINATOR).
  function overcrowdingRate(profile) {
    if (!profile) return null;
    var occ = num(profile.DP04_0076E), a = num(profile.DP04_0078E), b = num(profile.DP04_0079E);
    if (occ == null || a == null || b == null || occ < 50) return null;
    return (a + b) / occ;
  }

  function tierFromScore(score) {
    score = num(score);
    if (score == null) return null;
    if (score >= 2.5) return 'Very High';
    if (score >= 1.75) return 'High';
    if (score >= 0.75) return 'Moderate';
    return 'Low';
  }

  var NOT_MEASURED = 'Not measured';

  function tierRank(tier) {
    return { Low: 0, Moderate: 1, High: 2, 'Very High': 3 }[tier] == null
      ? -1
      : { Low: 0, Moderate: 1, High: 2, 'Very High': 3 }[tier];
  }

  function capTier(tier, maxTier) {
    return tierRank(tier) > tierRank(maxTier) ? maxTier : tier;
  }

  function sourceLabel(geoLevel, countyFallback) {
    if (countyFallback) return 'county-CHAS fallback';
    if (geoLevel === 'state') return 'state-CHAS';
    if (geoLevel === 'combined') return 'combined-CHAS';
    return geoLevel === 'county' ? 'county-CHAS' : 'place-CHAS';
  }

  function ownerValueBandLabel(lower, upper) {
    function fmt(v) {
      if (v >= 1000000) return '$' + (v / 1000000) + 'M';
      return '$' + Math.round(v / 1000) + 'k';
    }
    return upper == null ? fmt(lower) + '+' : fmt(lower) + '-' + fmt(upper);
  }

  function ownerValueSupplySeries(profile, options) {
    profile = profile && profile.acsProfile ? profile.acsProfile : (profile || {});
    options = options || {};
    var total = num(profile.B25075_001E);
    var bands = [];
    var finiteBins = 0;
    var sum = 0;
    OWNER_VALUE_BINS.forEach(function (bin) {
      var value = num(profile[bin[0]]);
      if (value != null) {
        finiteBins += 1;
        sum += value;
      }
      bands.push({
        code: bin[0],
        lower: bin[1],
        upper: bin[2],
        label: ownerValueBandLabel(bin[1], bin[2]),
        ownerOccupiedUnits: value,
      });
    });
    if ((total == null || total <= 0) && sum > 0) total = sum;
    if (!total || !finiteBins || sum <= 0) return null;
    var dataQuality = finiteBins === OWNER_VALUE_BINS.length ? 'High' : 'Medium';
    if (Math.abs(sum - total) > Math.max(25, total * 0.05)) dataQuality = 'Medium';
    return {
      source: 'ACS B25075',
      sourceLabel: 'ACS B25075 owner-occupied units by value',
      // B25075 is a 5-year detail table even where the profile is the 1-year.
      asOf: options.asOf || (function () {
        var y = Number(profile._acs5DetailYear || (profile._acsSeries !== 'acs1' && profile._acsYear));
        return Number.isFinite(y) && y > 0 ? 'ACS ' + (y - 4) + '-' + y + ' 5-year' : 'ACS 5-year (year not recorded)';
      })(),
      dataQuality: dataQuality,
      totalOwnerOccupiedUnits: round(total, 1),
      summedBandUnits: round(sum, 1),
      bands: bands,
    };
  }

  function normalizeChas(input) {
    input = input || {};
    var entry = input.placeChasEntry || input.countyChasEntry || input.chasEntry || null;
    var geoLevel = input.geoLevel || (input.placeChasEntry ? 'place' : input.countyChasEntry ? 'county' : null);
    if (!entry) return null;
    var summary = entry.summary || {};
    var renterBands = entry.renter_hh_by_ami || {};
    var ownerBands = entry.owner_hh_by_ami || {};
    var renterHouseholds = num(summary.total_renter_hh);
    var ownerHouseholds = num(summary.total_owner_hh);
    if (renterHouseholds == null) renterHouseholds = num(entry.total_renter_hh);
    if (ownerHouseholds == null) ownerHouseholds = num(entry.total_owner_hh);
    if (renterHouseholds == null) renterHouseholds = sumBandsOrNull(renterBands, BANDS, 'total');
    if (ownerHouseholds == null) ownerHouseholds = sumBandsOrNull(ownerBands, BANDS, 'total');

    var renterCostBurdened = num(summary.renter_cb30_count);
    var ownerCostBurdened = num(summary.owner_cb30_count);
    var severeRenterCostBurdened = num(summary.renter_cb50_count);
    var severeOwnerCostBurdened = num(summary.owner_cb50_count);
    if (renterCostBurdened == null) renterCostBurdened = num(entry.renter_cb30_count);
    if (ownerCostBurdened == null) ownerCostBurdened = num(entry.owner_cb30_count);
    if (severeRenterCostBurdened == null) severeRenterCostBurdened = num(entry.renter_cb50_count);
    if (severeOwnerCostBurdened == null) severeOwnerCostBurdened = num(entry.owner_cb50_count);
    if (renterCostBurdened == null) renterCostBurdened = sumBandsOrNull(renterBands, BANDS, 'cost_burdened_30pct');
    if (ownerCostBurdened == null) ownerCostBurdened = sumBandsOrNull(ownerBands, BANDS, 'cost_burdened_30pct');
    if (severeRenterCostBurdened == null) severeRenterCostBurdened = sumBandsOrNull(renterBands, BANDS, 'cost_burdened_50pct');
    if (severeOwnerCostBurdened == null) severeOwnerCostBurdened = sumBandsOrNull(ownerBands, BANDS, 'cost_burdened_50pct');

    // What the source left out, by name. A missing count stays null and is never read as zero (Codex model audit F3).
    // A count that could only come from income bands, with some bands missing, is named as incomplete.
    var partialNote = function (bandsMap, fields) {
      return fields.some(function (f) { return bandsPartial(bandsMap, BANDS, f); }) ? ' (income bands incomplete)' : '';
    };
    var missing = [];
    if (renterHouseholds == null) missing.push('renter household count' + partialNote(renterBands, ['total']));
    if (ownerHouseholds == null) missing.push('owner household count' + partialNote(ownerBands, ['total']));
    if (renterCostBurdened == null || severeRenterCostBurdened == null) missing.push('renter cost burden' + partialNote(renterBands, ['cost_burdened_30pct', 'cost_burdened_50pct']));
    if (ownerCostBurdened == null || severeOwnerCostBurdened == null) missing.push('owner cost burden' + partialNote(ownerBands, ['cost_burdened_30pct', 'cost_burdened_50pct']));

    return {
      entry: entry,
      geographyId: input.geographyId || entry.geoid || entry.fips || entry.place_geoid || null,
      geographyName: input.geographyName || entry.name || entry.place_name || entry.county_name || '',
      geoLevel: geoLevel || 'place',
      countyFallback: !!input.countyFallback,
      source: sourceLabel(geoLevel || 'place', !!input.countyFallback),
      renterBands: renterBands,
      ownerBands: ownerBands,
      renterHouseholds: renterHouseholds,
      ownerHouseholds: ownerHouseholds,
      renterCostBurdened: renterCostBurdened,
      ownerCostBurdened: ownerCostBurdened,
      severeRenterCostBurdened: severeRenterCostBurdened,
      severeOwnerCostBurdened: severeOwnerCostBurdened,
      missing: missing,
    };
  }

  function dataQuality(chas, caveats) {
    if (!chas) return 'Unavailable';
    var hasSummary = !!(chas.entry.summary || chas.entry.total_owner_hh != null || chas.entry.total_renter_hh != null);
    var hasRenterBands = hasAllBands(chas.renterBands);
    var hasOwnerBands = hasAllBands(chas.ownerBands);
    var quality = hasSummary && hasRenterBands && hasOwnerBands ? 'High'
      : hasSummary ? 'Medium'
      : 'Low';
    var acsAnchorApplied = chas.entry.acs_anchor === true ||
      !!(chas.entry.acs_anchor && chas.entry.acs_anchor.applied === true);
    if (chas.entry.low_confidence || acsAnchorApplied) quality = quality === 'High' ? 'Medium' : quality;
    if (chas.countyFallback) quality = 'Low';
    if (chas.entry.low_confidence) caveats.push('Place-CHAS coverage is marked low confidence; treat this as a screening estimate.');
    if (acsAnchorApplied) caveats.push('Place household counts were capped to ACS occupied units to avoid apportionment overcount.');
    if (!hasOwnerBands || !hasRenterBands) caveats.push('AMI band detail is partial; ownership-fit indicators are less complete.');
    return quality;
  }

  function monthlyMortgageFactor(annualRate, years) {
    var r = annualRate / 12;
    var n = years * 12;
    if (!r) return 1 / n;
    return r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1);
  }

  function maxAffordablePrice(ami4Person, amiPct, assumptions) {
    // Phase 1 delegation: prefer the shared OwnershipFinance engine when it
    // is loaded (browser pages load it first); the internal math below is an
    // identical fallback so vm-loaded tests and engine-less contexts are
    // byte-for-byte unchanged. Parity is asserted by test/ownership-finance.test.js.
    var engine = typeof window !== 'undefined' && window.OwnershipFinance;
    if (engine && typeof engine.maxAffordablePrice === 'function') {
      return engine.maxAffordablePrice(ami4Person, amiPct,
        Object.assign({}, CONSTANTS.affordabilityAssumptions, assumptions || {}));
    }
    assumptions = Object.assign({}, CONSTANTS.affordabilityAssumptions, assumptions || {});
    var income = cleanNumber(ami4Person) * amiPct;
    if (!income) return null;
    var annualRate = assumptions.pmms30YearRate != null ? assumptions.pmms30YearRate : assumptions.rateAnnual;
    var frontEndRatio = assumptions.frontEndRatio != null ? assumptions.frontEndRatio : assumptions.paymentToIncome;
    var downPaymentRate = assumptions.downPaymentRate != null ? assumptions.downPaymentRate : assumptions.downPaymentPct;
    var propertyTaxRate = assumptions.propertyTaxRate != null ? assumptions.propertyTaxRate : assumptions.propertyTaxPctAnnual;
    var insuranceRate = assumptions.insuranceRate != null ? assumptions.insuranceRate : assumptions.insurancePctAnnual;
    var pmiRate = assumptions.pmiRate != null ? assumptions.pmiRate : assumptions.pmiPctAnnual;
    // The Node path. It is not a dead branch: build_jurisdiction_metrics_digest.mjs
    // runs this engine without a window, so this arithmetic is what produces
    // data/hna/ownership-need.json for all 546 geographies.
    if (assumptions.pmiLtvGate && downPaymentRate >= 0.20) pmiRate = 0;
    var monthlyBudget = income * frontEndRatio / 12;
    var loanShare = 1 - downPaymentRate;
    var mortgageFactor = monthlyMortgageFactor(annualRate, assumptions.termYears);
    var monthlyCostPerDollar = (loanShare * mortgageFactor) +
      ((propertyTaxRate + insuranceRate) / 12) +
      (loanShare * pmiRate / 12);
    return round(monthlyBudget / monthlyCostPerDollar, 0);
  }

  function isFlaggedHomeValue(homeValueEntry) {
    if (!homeValueEntry) return false;
    if (homeValueEntry.suppress_income_to_own) return true;
    if (Array.isArray(homeValueEntry.review_flags) && homeValueEntry.review_flags.length) return true;
    if (homeValueEntry.review_flags && typeof homeValueEntry.review_flags === 'object' && Object.keys(homeValueEntry.review_flags).length) return true;
    return false;
  }

  // "Near the line" (paul, 24 Nov 2026, "approve near-the-line labels"): the typical home value within
  // NEAR_LINE_PCT of the 80% or 100% AMI purchase price, so a small move in prices or the weekly mortgage
  // rate would change the band. It changes no band; it only says how close the band is to tipping.
  var NEAR_LINE_PCT = 3;
  function nearLine(price, max80, max100) {
    var best = null;
    [[max80, '80', 'market-attainable', 'stretch'], [max100, '100', 'stretch', 'priced-out']].forEach(function (l) {
      if (!l[0]) return;
      var pct = (price - l[0]) / l[0] * 100;
      if (Math.abs(pct) > NEAR_LINE_PCT || (best && Math.abs(best.pct) <= Math.abs(pct))) return;
      best = { amiPct: Number(l[1]), linePrice: l[0], pct: round(pct, 1), becomes: price <= l[0] ? l[3] : l[2] };
    });
    return best;
  }

  function affordabilityTest(amiGapEntry, homeValueEntry, assumptions) {
    var ami = num(amiGapEntry && amiGapEntry.ami_4person);
    var price = num(homeValueEntry && (homeValueEntry.value != null ? homeValueEntry.value : homeValueEntry.median_home_value));
    if (!ami || !price || isFlaggedHomeValue(homeValueEntry)) return null;
    var max80 = maxAffordablePrice(ami, 0.80, assumptions);
    var max100 = maxAffordablePrice(ami, 1.00, assumptions);
    var classification = price <= max80 ? 'market-attainable'
      : price <= max100 ? 'stretch'
      : 'priced-out';
    return {
      classification: classification,
      nearLine: nearLine(price, max80, max100),
      medianHomeValue: price,
      maxPriceAt80Ami: max80,
      maxPriceAt100Ami: max100,
      ami4Person: ami,
      assumptions: Object.assign({}, CONSTANTS.affordabilityAssumptions, assumptions || {}),
      source: homeValueEntry.source || homeValueEntry.sourceLabel || 'home-value input',
      method: 'MODELED',
    };
  }

  function incomeNeededForHomeValue(homeValue, assumptions) {
    var target = num(homeValue);
    if (!target || target <= 0) return null;
    var lo = 1;
    var hi = 250000;
    while (maxAffordablePrice(hi, 1.00, assumptions) < target && hi < 5000000) {
      hi *= 2;
    }
    if (hi >= 5000000 && maxAffordablePrice(hi, 1.00, assumptions) < target) return null;
    for (var i = 0; i < 32; i++) {
      var mid = (lo + hi) / 2;
      if (maxAffordablePrice(mid, 1.00, assumptions) >= target) hi = mid;
      else lo = mid;
    }
    return round(hi, 0);
  }

  function supplyUnitsInPriceRange(ownerValueSupply, lowerExclusive, upperInclusive) {
    if (!ownerValueSupply || !Array.isArray(ownerValueSupply.bands)) return null;
    var total = 0;
    var found = false;
    ownerValueSupply.bands.forEach(function (band) {
      var units = num(band.ownerOccupiedUnits);
      if (units == null) return;
      var lower = num(band.lower);
      var upper = num(band.upper);
      var overlapsLower = upper == null || upper > lowerExclusive;
      var overlapsUpper = upperInclusive == null || lower == null || lower <= upperInclusive;
      if (overlapsLower && overlapsUpper) {
        total += units;
        found = true;
      }
    });
    return found ? round(total, 1) : null;
  }

  function priceBandDemandScreen(amiGapEntry, ownerValueSupply, chas, assumptions) {
    var ami = num(amiGapEntry && amiGapEntry.ami_4person);
    if (!ami) return null;
    var max80 = maxAffordablePrice(ami, 0.80, assumptions);
    var max100 = maxAffordablePrice(ami, 1.00, assumptions);
    var max120 = maxAffordablePrice(ami, 1.20, assumptions);
    if (!max80 || !max100 || !max120) return null;
    chas = chas || {};
    var renterBands = chas.renterBands || {};
    function renterDemand(bands) {
      return round(sumBands(renterBands, bands, 'total'), 1);
    }
    var rows = [
      {
        key: 'lte80',
        label: 'Up to 80% AMI affordable price',
        amiCeiling: 80,
        lowerPriceExclusive: 0,
        upperPrice: max80,
        demandBands: ['51to80'],
      },
      {
        key: '81to100',
        label: '81-100% AMI affordable price',
        amiCeiling: 100,
        lowerPriceExclusive: max80,
        upperPrice: max100,
        demandBands: ['81to100'],
      },
      {
        key: '101to120',
        label: '101-120% AMI middle-income price',
        amiCeiling: 120,
        lowerPriceExclusive: max100,
        upperPrice: max120,
        demandBands: [],
      },
    ].map(function (row) {
      var hasDemandBands = row.demandBands.length > 0;
      var potentialBuyerPoolHouseholds = hasDemandBands ? renterDemand(row.demandBands) : null;
      var ownerValueSupplyUnits = supplyUnitsInPriceRange(ownerValueSupply, row.lowerPriceExclusive, row.upperPrice);
      return Object.assign({}, row, {
        priceRange: {
          lowerExclusive: row.lowerPriceExclusive,
          upperInclusive: row.upperPrice,
        },
        maxAffordablePrice: row.upperPrice,
        potentialBuyerPoolHouseholds: potentialBuyerPoolHouseholds,
        ownerValueSupplyUnits: ownerValueSupplyUnits,
        currentGapHouseholds: !hasDemandBands || potentialBuyerPoolHouseholds == null || ownerValueSupplyUnits == null ? null : Math.max(0, round(potentialBuyerPoolHouseholds - ownerValueSupplyUnits, 1)),
        demandUnavailableReason: hasDemandBands ? null : CHAS_TOP_BAND_LIMIT,
        demandSourceBands: row.demandBands.slice(),
      });
    });
    return {
      label: PRICE_BAND_SCREEN_LABEL,
      method: 'CURRENT_SCREEN',
      screeningOnly: true,
      noConversionMultiplierApplied: true,
      totalPotentialBuyerPoolHouseholds: round(sumBands(renterBands, MODERATE_BANDS, 'total'), 1),
      sourceLabel: chas.source || 'CHAS',
      dataQuality: ownerValueSupply ? ownerValueSupply.dataQuality : 'Unavailable',
      caveat: 'Screening estimate only; 101-120% AMI is shown as a middle-income price/supply band, while the CHAS ownership-fit count isolates 51-100% HAMFI renters.',
      rows: rows,
    };
  }

  // Renter households at or below 80% AMI minus the rental units priced for
  // them, floored at 0. The stored gap field has a different sign in each
  // file (#2013): data/co_ami_gap_by_county.json stores units − households,
  // data/co_ami_gap_by_place.json stores households − units.
  // Callers tag the record with gapSource; an untagged record is recomputed
  // from its household and unit counts, which mean the same thing in both
  // files, rather than guessing a sign — and is null when those are absent.
  function rentalGap(amiGapEntry) {
    if (!amiGapEntry) return null;
    // num() alone would turn a stored null into 0 (Number(null) === 0), so an
    // absent band is checked before conversion.
    var pick = function (series) {
      if (!series) return null;
      var v = series['80'] != null ? series['80'] : series[80];
      return v == null || v === '' ? null : num(v);
    };
    var source = amiGapEntry.gapSource || amiGapEntry._gapSource || null;
    // Combined areas use the cumulative sum of positive band shortfalls, as in HNA exports.
    if (source === 'combined') return pick(amiGapEntry.shortfall_households_minus_units_le_ami_pct);
    var gaps = amiGapEntry.gap_units_minus_households_le_ami_pct;
    var raw = pick(gaps);
    if (raw != null && source === 'county') return Math.max(0, -raw);
    if (raw != null && source === 'place') return Math.max(0, raw);
    var hh = pick(amiGapEntry.households_le_ami_pct);
    var units = pick(amiGapEntry.units_priced_affordable_le_ami_pct);
    if (hh == null || units == null) return null;
    return Math.max(0, hh - units);
  }

  function unavailable(input) {
    var name = input && (input.geographyName || (input.placeChasEntry && input.placeChasEntry.name) || (input.countyChasEntry && input.countyChasEntry.name)) || '';
    return {
      geographyId: input && input.geographyId || null,
      geographyName: name,
      geoLevel: input && input.geoLevel || null,
      renterHouseholds: 0,
      ownerHouseholds: 0,
      renterCostBurdened: 0,
      ownerCostBurdened: 0,
      severeRenterCostBurdened: 0,
      severeOwnerCostBurdened: 0,
      moderateIncomeRenterHouseholds: 0,
      moderateIncomeOwnerCostBurdened: 0,
      rentalPressure: { tier: null, inputs: {} },
      ownershipPressure: { tier: null, inputs: {} },
      ownershipFit: { tier: null, inputs: {} },
      affordabilityTest: null,
      tenureMixRecommendation: 'Insufficient data - verify locally',
      recommendationDetail: 'Ownership data unavailable for this geography.',
      existingRentalGap: null,
      dataQuality: 'Unavailable',
      caveats: [SCREENING_CAVEAT, 'Ownership data unavailable for this geography.'],
    };
  }

  function fewText(count, tenure) {
    var n = Math.round(count);
    return (n === 0 ? 'no ' : n.toLocaleString('en-US') + ' ') + tenure + ' household' + (n === 1 ? '' : 's');
  }

  function computeOwnershipNeed(input) {
    input = input || {};
    var caveats = [SCREENING_CAVEAT];
    var chas = normalizeChas(input);
    // Totals left null by incomplete income bands are a partial record, not an absent one: keep
    // the measured counts and the disclosure instead of the zero-filled fallback (Codex #3113).
    var bandsIncomplete = !!chas && (chas.missing || []).some(function (m) { return m.indexOf('(income bands incomplete)') !== -1; });
    if (!chas || (!chas.renterHouseholds && !chas.ownerHouseholds && !bandsIncomplete)) return unavailable(input);

    var missing = chas.missing || [];
    var renterMissing = chas.renterHouseholds == null || missing.some(function (m) { return m.indexOf('renter cost burden') === 0; });
    var ownerMissing = chas.ownerHouseholds == null || missing.some(function (m) { return m.indexOf('owner cost burden') === 0; });
    // Measured, but under the floor for a rate (0 included): the tier is "Not measured" and the count stays.
    var renterTooFew = !renterMissing && chas.renterHouseholds < CONSTANTS.minTenureHouseholds;
    var ownerTooFew = !ownerMissing && chas.ownerHouseholds < CONSTANTS.minTenureHouseholds;
    var renterShare = chas.renterHouseholds == null || chas.ownerHouseholds == null ? null
      : safeDiv(chas.renterHouseholds, chas.renterHouseholds + chas.ownerHouseholds);
    var crowd = overcrowdingRate(input.overcrowdingProfile || input.ownerValueSupplyProfile);
    var renterCb30Share = safeDiv(chas.renterCostBurdened, chas.renterHouseholds);
    var renterCb50Share = safeDiv(chas.severeRenterCostBurdened, chas.renterHouseholds);
    var ownerCb30Share = safeDiv(chas.ownerCostBurdened, chas.ownerHouseholds);
    var ownerCb50Share = safeDiv(chas.severeOwnerCostBurdened, chas.ownerHouseholds);
    var moderateIncomeRenterHouseholds = sumBands(chas.renterBands, MODERATE_BANDS, 'total');
    var moderateIncomeOwnerCostBurdened = sumBands(chas.ownerBands, MODERATE_BANDS, 'cost_burdened_30pct');
    var moderateOwnerTotal = sumBands(chas.ownerBands, MODERATE_BANDS, 'total');
    var moderateOwnerCbShare = safeDiv(moderateIncomeOwnerCostBurdened, moderateOwnerTotal);
    var moderateRenterShare = safeDiv(moderateIncomeRenterHouseholds, chas.renterHouseholds);
    var lte30 = chas.renterBands.lte30 || {};
    var totalHouseholds = cleanNumber(chas.renterHouseholds) + cleanNumber(chas.ownerHouseholds);
    var lte30SevereCount = cleanNumber(lte30.cost_burdened_50pct);
    var deepRenterSevereShare = num(lte30.pct_cost_burdened_50);
    if (deepRenterSevereShare == null) deepRenterSevereShare = safeDiv(lte30.cost_burdened_50pct, lte30.total);

    // Renter cost burden and severe renter cost burden, with the renter share, or with overcrowding where that is
    // measured: the higher of the two readings (crowding only raises). No ACS profile, or a combined area: the
    // first reading alone, as before.
    var b30 = componentLevel(renterCb30Share, CONSTANTS.rentalPressure.renterCb30Share);
    var b50 = componentLevel(renterCb50Share, CONSTANTS.rentalPressure.renterCb50Share);
    var withRenterShare = (b30 + b50 + componentLevel(renterShare, CONSTANTS.rentalPressure.renterShare)) / 3;
    var withCrowding = crowd == null ? null : (b30 + b50 + componentLevel(crowd, CONSTANTS.rentalPressure.overcrowdingRate)) / 3;
    var rentalScore = withCrowding == null ? withRenterShare : Math.max(withRenterShare, withCrowding);
    var raisedByCrowding = withCrowding != null && tierFromScore(withCrowding) !== tierFromScore(withRenterShare) && withCrowding > withRenterShare;
    var rentalInputs = {
      renterCostBurdenedShare: round(renterCb30Share, 4),
      severeRenterCostBurdenedShare: round(renterCb50Share, 4),
      renterShareOfHouseholds: round(renterShare, 4),
      overcrowdingRate: round(crowd, 4),
      raisedByCrowding: raisedByCrowding,
      renterCostBurdenedCount: round(chas.renterCostBurdened, 1),
      severeRenterCostBurdenedCount: round(chas.severeRenterCostBurdened, 1),
      source: chas.source,
    };

    var ownershipInputs = {
      ownerCostBurdenedShare: round(ownerCb30Share, 4),
      severeOwnerCostBurdenedShare: round(ownerCb50Share, 4),
      moderateIncomeOwnerCostBurdenedShare: round(moderateOwnerCbShare, 4),
      ownerCostBurdenedCount: round(chas.ownerCostBurdened, 1),
      severeOwnerCostBurdenedCount: round(chas.severeOwnerCostBurdened, 1),
      moderateIncomeOwnerCostBurdened: round(moderateIncomeOwnerCostBurdened, 1),
      source: chas.source,
    };
    var ownershipScore = (
      componentLevel(ownerCb30Share, CONSTANTS.ownershipPressure.ownerCb30Share) +
      componentLevel(ownerCb50Share, CONSTANTS.ownershipPressure.ownerCb50Share) +
      componentLevel(moderateOwnerCbShare, CONSTANTS.ownershipPressure.moderateOwnerCbShare)
    ) / 3;

    var fitScore = (
      componentLevel(moderateIncomeRenterHouseholds, CONSTANTS.ownershipFit.moderateRenterHouseholds) +
      componentLevel(moderateRenterShare, CONSTANTS.ownershipFit.moderateRenterShare)
    ) / 2;
    var fitTier = tierFromScore(fitScore);
    var homeTest = affordabilityTest(input.amiGapEntry, input.homeValueEntry, input.assumptions);
    var ownerValueSupply = input.ownerValueSupply || ownerValueSupplySeries(input.ownerValueSupplyProfile || input.acsProfile || input.profile, {
      asOf: input.ownerValueSupplyAsOf,
    });
    var priceBandScreen = priceBandDemandScreen(input.amiGapEntry, ownerValueSupply, chas, input.assumptions);
    if (homeTest && homeTest.classification === 'market-attainable') {
      fitTier = capTier(fitTier, 'Moderate');
      caveats.push('Market home values screen near modeled attainability; emphasize down-payment assistance and owner stabilization before below-market construction assumptions.');
    } else if (homeTest && homeTest.classification === 'priced-out') {
      // No lift to the fit tier here (paul 24 Dec 2026, Fruita, "Build all three"): until then a priced-out town got
      // +0.75, so the further homes sat beyond reach the stronger the ownership call read. Renters who cannot afford
      // the typical home are not a stronger base for buying it; the caveat says what ownership would take.
      caveats.push('Modeled prices are above the 100% AMI purchase threshold; any ownership strategy would likely need deed restrictions, subsidy, or shared-equity design.');
    } else if (homeTest && homeTest.classification === 'stretch') {
      caveats.push('Modeled home value falls between the 80% and 100% AMI purchase thresholds; verify current listings and carrying costs locally.');
    } else {
      caveats.push('Usable home-value input was unavailable or flagged for review; affordability classification omitted.');
    }
    caveats.push('Moderate-income renter households are not evidence of purchase readiness; they only screen for whether an ownership-oriented base may exist.');

    // A side whose inputs are missing has no tier: "Not measured", never a low reading built from zeros.
    var rentalTier = renterMissing || renterTooFew ? NOT_MEASURED : tierFromScore(rentalScore);
    var ownershipTier = ownerMissing || ownerTooFew ? NOT_MEASURED : tierFromScore(ownershipScore);
    // A withheld rental tier carries no crowding uplift either (Codex #3411).
    if (rentalTier === NOT_MEASURED) rentalInputs.raisedByCrowding = false;
    // Each share is null only when its own count or base is missing; a measured share stays (Codex #3100).
    if (chas.renterHouseholds == null || chas.renterCostBurdened == null) rentalInputs.renterCostBurdenedShare = null;
    if (chas.renterHouseholds == null || chas.severeRenterCostBurdened == null) rentalInputs.severeRenterCostBurdenedShare = null;
    if (chas.ownerHouseholds == null || chas.ownerCostBurdened == null) ownershipInputs.ownerCostBurdenedShare = null;
    if (chas.ownerHouseholds == null || chas.severeOwnerCostBurdened == null) ownershipInputs.severeOwnerCostBurdenedShare = null;
    var rentalHigh = tierRank(rentalTier) >= tierRank('High');
    var ownershipHigh = tierRank(ownershipTier) >= tierRank('High');
    var fitLow = tierRank(fitTier) <= tierRank('Low');
    var fitModerateOrUp = tierRank(fitTier) >= tierRank('Moderate');
    var deepAffordabilityHigh =
      deepRenterSevereShare >= CONSTANTS.deepAffordability.lte30RenterCb50ShareHigh &&
      lte30SevereCount >= CONSTANTS.deepAffordability.lte30RenterCb50CountMin &&
      safeDiv(lte30SevereCount, totalHouseholds) >= CONSTANTS.deepAffordability.lte30RenterCb50TotalHouseholdShareMin;

    // Deep affordability is checked before the ownership reading. Until
    // 18 Nov 2026 it came last, so a town whose lowest-income renters were
    // severely burdened (Fruita: 89% of renters at 30% AMI or less paying over
    // half their income, 196 households) still read "Ownership-supportive"
    // whenever owner burden was high. Ownership tools stay in the detail text.
    var recommendation = 'Verify locally';
    if (rentalHigh && ownershipHigh) recommendation = 'Rental + ownership mix';
    else if (rentalHigh && fitLow) recommendation = 'Rental priority';
    else if (deepAffordabilityHigh) recommendation = 'Deep affordability priority';
    else if (ownershipHigh && fitModerateOrUp) recommendation = 'Ownership-supportive strategy';
    // Priced out (paul 24 Dec 2026, Fruita, "Add it to #3481"): where the typical home costs more than a household at
    // 100% AMI can buy, owner burden and a moderate-income renter base do not show that the market supports buying.
    // The line is the screen's own priced-out test (affordabilityTest), so no new threshold.
    var pricedOutOwnership = recommendation === 'Ownership-supportive strategy' && !!homeTest && homeTest.classification === 'priced-out';
    if (pricedOutOwnership) recommendation = 'Subsidized ownership strategy';

    // With either side unmeasured the comparison could flip once the missing figures arrive, so no tenure conclusion is drawn.
    if (renterMissing || ownerMissing || renterTooFew || ownerTooFew) recommendation = 'Insufficient data - verify locally';

    var detail = 'Use this as a screening estimate and verify local sales prices, HOA costs, assistance programs, and deed-restriction policy.';
    if (recommendation === 'Rental + ownership mix') {
      detail = 'This may support a mixed strategy: LIHTC rental for lower-income and rent-burdened households, paired with deed-restricted or shared-equity homes for moderate-income households that cannot access market ownership.';
    } else if (recommendation === 'Rental priority') {
      detail = 'Rental pressure is the clearest signal; ownership-oriented strategies should be secondary unless local verification shows a specific moderate-income path.';
    } else if (recommendation === 'Ownership-supportive strategy') {
      detail = 'Owner cost burden and a moderate-income renter base suggest ownership tools may complement rental strategies after local price and assistance checks.';
    } else if (recommendation === 'Subsidized ownership strategy') {
      var priceTimes = homeTest.maxPriceAt100Ami ? Math.round(homeTest.medianHomeValue / homeTest.maxPriceAt100Ami * 100) / 100 : null;
      detail = 'Owners here are cost-burdened and many renters earn 51–100% AMI, but the typical home costs ' +
        (priceTimes != null ? priceTimes.toFixed(2) + ' times' : 'more than') + ' what a 100% AMI household can buy. ' +
        'Ownership works only with deed restriction, shared equity or buyer subsidy. Rentals with income limits reach these renters with no price gap.';
    } else if (recommendation === 'Deep affordability priority') {
      detail = 'Severe burden among the lowest-income renter households points first to deep rental affordability and supportive subsidy tools.' +
        (ownershipHigh && fitModerateOrUp ? ' Owner cost burden is also high, so ownership tools may complement rental after local price and assistance checks.' : '');
    }

    // Deep need everywhere (paul, 20 Dec 2026): the reading names only its first match, so a place that also passes the
    // deep test (Mesa: 61.5% of renters at 30% AMI or less paying over half their income, 2,338 households) said so
    // nowhere. Any reading but the deep one, or no reading, now carries the deep finding in its detail.
    if (deepAffordabilityHigh && recommendation !== 'Deep affordability priority' && recommendation !== 'Insufficient data - verify locally') {
      detail += ' Deep need too: ' + Math.round(deepRenterSevereShare * 1000) / 10 + '% of renter households at or below 30% AMI (' +
        Math.round(lte30SevereCount).toLocaleString('en-US') + ' households) pay more than half their income on housing, so deep rental subsidy belongs in the mix.';
    }

    if (recommendation === 'Insufficient data - verify locally' && (renterMissing || ownerMissing)) {
      detail = 'The source does not report ' + missing.join(' or ') + ' here, so rental and ownership need cannot be compared. Missing figures are shown as not measured, not as zero.';
      caveats.push('Missing from the CHAS record: ' + missing.join(', ') + '. No tenure conclusion is drawn until those are measured.');
    } else if (recommendation === 'Insufficient data - verify locally') {
      var few = [];
      if (renterTooFew) few.push(fewText(chas.renterHouseholds, 'renter'));
      if (ownerTooFew) few.push(fewText(chas.ownerHouseholds, 'owner'));
      detail = 'This place has ' + few.join(' and ') + ', too few for a stable rate, so that pressure is not measured and rental and ownership need are not compared. The counts are shown as reported.';
      caveats.push('Under ' + CONSTANTS.minTenureHouseholds + ' households in a tenure no pressure tier is given (the same floor as the rates).');
    }

    var quality = dataQuality(chas, caveats);
    if (renterMissing || ownerMissing || renterTooFew || ownerTooFew) quality = 'Low';
    if (!homeTest && quality === 'High') quality = 'Medium';

    return {
      geographyId: chas.geographyId,
      geographyName: chas.geographyName,
      geoLevel: chas.geoLevel,
      renterHouseholds: round(chas.renterHouseholds, 1),
      ownerHouseholds: round(chas.ownerHouseholds, 1),
      renterCostBurdened: round(chas.renterCostBurdened, 1),
      ownerCostBurdened: round(chas.ownerCostBurdened, 1),
      severeRenterCostBurdened: round(chas.severeRenterCostBurdened, 1),
      severeOwnerCostBurdened: round(chas.severeOwnerCostBurdened, 1),
      moderateIncomeRenterHouseholds: round(moderateIncomeRenterHouseholds, 1),
      moderateIncomeOwnerCostBurdened: round(moderateIncomeOwnerCostBurdened, 1),
      rentalPressure: { tier: rentalTier, inputs: rentalInputs },
      ownershipPressure: { tier: ownershipTier, inputs: ownershipInputs },
      ownershipFit: {
        tier: fitTier,
        inputs: {
          moderateIncomeRenterHouseholds: round(moderateIncomeRenterHouseholds, 1),
          moderateIncomeRenterShare: round(moderateRenterShare, 4),
          affordabilityClassification: homeTest ? homeTest.classification : null,
          source: chas.source,
        },
      },
      affordabilityTest: homeTest,
      ownerValueSupply: ownerValueSupply,
      priceBandScreen: priceBandScreen,
      tenureMixRecommendation: recommendation,
      deepAffordability: { high: !!deepAffordabilityHigh, lte30SevereShare: deepRenterSevereShare == null ? null : round(deepRenterSevereShare, 4), lte30SevereCount: lte30SevereCount == null ? null : round(lte30SevereCount, 1) },
      recommendationDetail: detail,
      existingRentalGap: rentalGap(input.amiGapEntry),
      dataQuality: quality,
      caveats: caveats,
    };
  }

  window.HNAOwnershipNeed = {
    computeOwnershipNeed: computeOwnershipNeed,
    maxAffordablePrice: maxAffordablePrice,
    incomeNeededForHomeValue: incomeNeededForHomeValue,
    monthlyMortgageFactor: monthlyMortgageFactor,
    ownerValueSupplySeries: ownerValueSupplySeries,
    priceBandDemandScreen: priceBandDemandScreen,
    rentalGap: rentalGap,
    PRICE_BAND_SCREEN_LABEL: PRICE_BAND_SCREEN_LABEL,
    CHAS_TOP_BAND_LIMIT: CHAS_TOP_BAND_LIMIT,
    OWNER_VALUE_BINS: OWNER_VALUE_BINS,
    CONSTANTS: CONSTANTS,
    affordabilityTest: affordabilityTest,
    NEAR_LINE_PCT: NEAR_LINE_PCT,
  };
}());
