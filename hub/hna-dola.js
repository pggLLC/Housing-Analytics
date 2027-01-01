// SB24-174 view of the Housing Needs Assessment: DOLA's required tables, worked from the HNA's own files.
//
// What the law asks (C.R.S. 24-32-3702(1)(d), 24-32-3703; SB24-174 signed act) and how DOLA asks for it
// (Housing Needs Assessment Guide for Colorado Communities, December 2024, pp. 5-7 and 42-52):
//   Output 1  existing shortage ("catch-up"): one home per two overcrowded homes, plus rentals to bring
//             long-term rental vacancy to 5% and homes for sale to bring owner vacancy to 2%, seasonal homes left out.
//   Output 2  ten-year need ("keep-up"): State Demography Office household growth plus a 5% rental and 2% owner
//             vacancy allowance. This is the Housing-Analytics series housing_need.tenure_split
//             .incremental_units_needed_tenure_adjusted (county) and places.json incremental_tenure_adjusted
//             (town), read here, not recomputed.
//   Output 3  the local study area's total (a local HNA shows its own area; a regional HNA allocates by jobs).
//   Output 4  supportive homes (separate from the total) and accessible or visitable homes (a share of Output 2).
// Income tiers are HUD CHAS 2019-2023's. CHAS stops at "over 100% AMI", so DOLA's 81-120% and 120%+ rows are
// shown as 81-100% and over 100%; the split needs ACS income against HUD limits, which the HNA does not hold yet.
//
// Assumptions, each shown on the page beside the table it changes:
//   - Overcrowding is split between owners and renters by their share of households (ACS B25014's tenure split
//     is not in the HNA's files).
//   - Overcrowding is spread over income tiers as households are today; the vacancy adjustments only over the
//     tiers at or below 80% AMI (DOLA's example: "below-market AMI categories only", guide p. 44).
//   - Keep-up is spread over income tiers as each tenure's households are today (DOLA's example, p. 46).
//   - Accessible and visitable homes = residents with a disability (ACS DP02_0072E) / people in households
//     (DP02_0001E x DP02_0016E; total population would count prisons and nursing homes)
//     x the ten-year need (DOLA's example, p. 52). A person share, not a household share.
//
// Built for porting to Housing-Analytics as js/hna/hna-dola.js: pure functions plus one HTML builder, no DOM,
// no fetch. The regional table below belongs in data/policy/state-housing-laws.json when it ports.
(function (global) {
  'use strict';

  var AS_OF = '2026-11-06';
  var DEADLINE = '31 December 2026';
  var TIERS = [
    ['lte30', '≤30% AMI', 'Extremely low income'],
    ['31to50', '31–50% AMI', 'Very low income'],
    ['51to80', '51–80% AMI', 'Low income'],
    ['81to100', '81–100% AMI', 'Moderate income (lower part)'],
    ['100plus', 'Over 100% AMI', 'Moderate (upper part), middle and upper income']
  ];
  var BELOW_MARKET = ['lte30', '31to50', '51to80'];
  var RENT_VAC = 0.05, OWN_VAC = 0.02, YEARS = 10;
  // Income tiers at or below 80% AMI (TIERS keys).
  var LOW_TIERS = ['lte30', '31to50', '51to80'];

  var SRC = {
    act: 'https://leg.colorado.gov/sites/default/files/2024a_174_signed.pdf',
    guide: 'https://drive.google.com/file/d/1Q9-tcf1Yey6GGzvbwMROtrNYLjVG9-QY/view',
    displacement: 'https://drive.google.com/file/d/11fCO-hFcqlt2mDBCbKpO7D00l1sud5SE/view',
    plans: 'https://dlg.colorado.gov/housing-plans',
    approved: 'https://docs.google.com/spreadsheets/d/1ea3SU0IQSw6CYARg-YblGj9Iy2y8LUefT-NCCoWtzR4',
    multilaw: 'https://docs.google.com/spreadsheets/d/1dGcQTZ9X_3CUipeQ1q15xZLFMtGvzFgwfWrGDSkYo04/edit',
    selfCheck: 'https://docs.google.com/document/d/1wAU8R2iKS_jWgZCs54n6tmyR-qGf3C5V3mtagngf5ZU/edit',
    chas: 'https://www.huduser.gov/portal/datasets/cp.html',
    sdo: 'https://demography.dola.colorado.gov/',
    b25004: 'https://data.census.gov/table/ACSDT5Y2024.B25004'
  };
  var MEMBER = 'https://members.cohoanalytics.com/';

  // Approved regional HNAs on DOLA's list (read 2026-11-06) and who they can cover. A government inside one is
  // exempt from its own HNA only if it took part: its governing body reviewed the regional HNA at a public meeting
  // and sent comments (C.R.S. 24-32-3703(4)(a), 24-32-3704(2)). "partner" = the regional HNA names it as a partner;
  // "check" = it is in the region, but whether it took part has to be confirmed.
  var DRCOG_MEMBERS = ['Arvada', 'Aurora', 'Bennett', 'Black Hawk', 'Boulder', 'Bow Mar', 'Brighton', 'Castle Pines', 'Castle Rock',
    'Centennial', 'Central City', 'Cherry Hills Village', 'Columbine Valley', 'Commerce City', 'Dacono', 'Deer Trail', 'Edgewater', 'Empire',
    'Englewood', 'Erie', 'Federal Heights', 'Firestone', 'Foxfield', 'Frederick', 'Georgetown', 'Glendale', 'Golden', 'Greenwood Village',
    'Idaho Springs', 'Lafayette', 'Lakewood', 'Larkspur', 'Littleton', 'Lochbuie', 'Lone Tree', 'Longmont', 'Louisville', 'Lyons', 'Mead',
    'Morrison', 'Nederland', 'Northglenn', 'Parker', 'Sheridan', 'Silver Plume', 'Superior', 'Thornton', 'Westminster', 'Wheat Ridge',
    'Denver', 'Broomfield'];
  var REGIONAL = [
    { id: 'drcog', title: 'DRCOG Regional Housing Needs Assessment', approved: '2025-05-21', url: 'https://drcog.org/growth-development/regional-housing-needs-assessment',
      names: DRCOG_MEMBERS, basis: 'check', who: 'DRCOG member governments (board roster, 2 July 2024)', rosterUrl: 'https://drcog.org/sites/default/files/acc/Board_Roster_as-of-24-07-02.pdf' },
    { id: 'larimer', title: 'Larimer County Regional Housing Needs Assessment', approved: '2026-06-08', url: 'https://www.larimer.gov/housing/partners/housing-assessment',
      names: ['Fort Collins', 'Loveland'], basis: 'partner', who: 'Larimer County, Fort Collins and Loveland' },
    { id: 'eagle', title: 'Eagle County Regional Housing Needs Analysis', approved: '2026-01-14', url: 'https://www.avon.org/2382/Housing',
      counties: ['08037'], basis: 'check', who: 'Eagle County and its towns' },
    { id: 'gunnison', title: 'Gunnison Valley Housing Needs Assessment', approved: '2026-05-05', url: 'https://townofcrestedbutte.colorado.gov/sites/g/files/lrnvjt3261/files/documents/Gunnison%20Valley%20Housing%20Needs%20Assessment%202024_0.pdf',
      counties: ['08051'], basis: 'check', who: 'Gunnison County and its towns' },
    { id: 'sanmiguel', title: 'San Miguel County Housing Needs Analysis', approved: '2026-05-07', url: 'https://smrha.org/needs-assessment/',
      counties: ['08113'], basis: 'check', who: 'San Miguel County and its towns' },
    { id: 'eccog', title: 'East Central Council of Local Governments Regional Housing Needs Assessment', approved: '2025-12-23', url: 'https://www.eccog.com/',
      counties: ['08017', '08039', '08063', '08073'], basis: 'check', who: 'Cheyenne, Elbert, Kit Carson and Lincoln counties and their towns' },
    { id: 'archuleta', title: 'Archuleta County Regional Housing Needs Assessment', approved: '2025-05-07', url: 'https://www.archuletacounty.org/886/Archuleta-County-Housing-Needs-Assessmen',
      names: ['Pagosa Springs'], basis: 'partner', who: 'Archuleta County and Pagosa Springs' }
  ];

  function n(x) { return x == null || x === '' || !isFinite(Number(x)) ? null : Number(x); }
  function sum(a) { return a.reduce(function (t, x) { return t + (x || 0); }, 0); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function fmt(x) { return x == null ? '—' : Math.round(x).toLocaleString('en-US'); }
  function longDate(iso) {
    var M = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    var p = String(iso || '').split('-');
    return p.length === 3 ? Number(p[2]) + ' ' + M[Number(p[1]) - 1] + ' ' + p[0] : String(iso || '');
  }

  // Whole numbers that add up to the rounded total (largest remainder), so a table's rows sum to its total line.
  function roundTo(values) {
    var total = Math.round(sum(values));
    var floors = values.map(function (v) { return Math.floor(v || 0); });
    var left = total - sum(floors);
    values.map(function (v, i) { return [(v || 0) - floors[i], i]; }).sort(function (a, b) { return b[0] - a[0]; })
      .slice(0, Math.max(0, left)).forEach(function (r) { floors[r[1]]++; });
    return floors;
  }

  // Spread a number over tiers in proportion to weights; all-zero weights give nulls (nothing to spread by).
  function spread(amount, weights) {
    var w = sum(weights);
    return weights.map(function (x) { return w > 0 ? amount * (x || 0) / w : null; });
  }

  function tierCounts(chas, tenure) {
    var t = chas && chas[tenure + '_hh_by_ami'];
    if (!t) return null;
    var out = TIERS.map(function (r) { return t[r[0]] ? n(t[r[0]].total) : null; });
    return out.some(function (x) { return x == null; }) ? null : out;
  }

  // Where this government stands under SB24-174, from DOLA's Multilaw sheet and approved list as Housing-Analytics
  // copies them (data/policy/state-housing-laws.json), plus the regional table above.
  function status(geoid, laws, countyFips) {
    if (!laws || !laws.jurisdictions) return { kind: 'loading' };
    var J = laws.jurisdictions, row = J[geoid];
    var isCounty = String(geoid).length === 5;
    if (!row) return { kind: 'not-government', countyRow: countyFips ? J[countyFips] : null };
    var hna = (row.laws || {})['sb24-174-hna'] || '', hap = (row.laws || {})['sb24-174-hap'] || '';
    var required = /^required/i.test(hna);
    var approved = row.hna_approved || [];
    var regional = isCounty ? null : REGIONAL.filter(function (r) {
      return (r.names && r.names.indexOf(row.name) !== -1) || (!r.names && r.counties && r.counties.indexOf(countyFips) !== -1);
    })[0] || null;
    var group = !required ? 'exempt' : approved.length ? 'approved' : regional ? (regional.basis === 'partner' ? 'regional-partner' : 'regional-check') : 'none';
    return { kind: 'government', name: row.name, required: required, hnaRule: hna, hapRule: hap, hapRequired: /^required/i.test(hap),
      approved: approved, regional: regional, group: group, isCounty: isCounty, asOf: (laws.meta || {}).hna_approved_source ? laws.meta.hna_approved_source.as_of : null };
  }

  // DOLA Output 1: today's shortage, by tenure and income tier.
  function catchUp(profile, vac, chas) {
    var p = profile || {}, V = (vac && vac.values) || vac || {};
    var owners = n(p.DP04_0046E), renters = n(p.DP04_0047E);
    var c1 = n(p.DP04_0078E), c2 = n(p.DP04_0079E);
    var forRent = n(V.for_rent), rno = n(V.rented_not_occupied), forSale = n(V.for_sale_only), sno = n(V.sold_not_occupied);
    if (owners == null || renters == null || forRent == null || forSale == null) return null;
    var renterBase = renters + (rno || 0), ownerBase = owners + (sno || 0);
    var rentVacNow = renterBase + forRent > 0 ? forRent / (renterBase + forRent) : null;
    var ownVacNow = ownerBase + forSale > 0 ? forSale / (ownerBase + forSale) : null;
    var addRent = Math.max(0, RENT_VAC * renterBase / (1 - RENT_VAC) - forRent);
    var addOwn = Math.max(0, OWN_VAC * ownerBase / (1 - OWN_VAC) - forSale);
    var crowded = c1 == null || c2 == null ? null : c1 + c2;
    var crowdUnits = crowded == null ? 0 : crowded / 2;
    var hh = owners + renters;
    var crowdOwn = hh > 0 ? crowdUnits * owners / hh : 0, crowdRent = crowdUnits - crowdOwn;
    var oT = tierCounts(chas, 'owner'), rT = tierCounts(chas, 'renter');
    if (!oT || !rT) return null;
    var below = function (arr) { return arr.map(function (x, i) { return BELOW_MARKET.indexOf(TIERS[i][0]) !== -1 ? x : 0; }); };
    var own = spread(crowdOwn, oT).map(function (x, i) { return (x || 0) + (spread(addOwn, below(oT))[i] || 0); });
    var rent = spread(crowdRent, rT).map(function (x, i) { return (x || 0) + (spread(addRent, below(rT))[i] || 0); });
    return table(own, rent, {
      crowded: crowded, crowdUnits: crowdUnits, addRent: addRent, addOwn: addOwn,
      rentVacNow: rentVacNow, ownVacNow: ownVacNow, forRent: forRent, forSale: forSale,
      moe: vac && vac.moe ? { for_rent: n(vac.moe.for_rent), for_sale_only: n(vac.moe.for_sale_only) } : null,
      // The Census count of homes for sale is small and its margin wide (La Plata 144 +/- 128), so the homes that would
      // lift owner vacancy to 2% are also given at both ends of that margin (90% confidence). The point figure is used.
      addOwnRange: vac && vac.moe && n(vac.moe.for_sale_only) != null ? [
        Math.max(0, OWN_VAC * ownerBase / (1 - OWN_VAC) - (forSale + n(vac.moe.for_sale_only))),
        Math.max(0, OWN_VAC * ownerBase / (1 - OWN_VAC) - Math.max(0, forSale - n(vac.moe.for_sale_only)))] : null
    });
  }

  // DOLA Output 2: the next ten years, by tenure and income tier.
  // series = cumulative units needed with the 5%/2% allowance, index 0 = base year.
  function keepUp(series, ownerShare, chas) {
    var total = series && series.length > YEARS ? n(series[YEARS]) : null;
    var os = n(ownerShare);
    if (total == null || os == null) return null;
    var o = os / (1 - OWN_VAC), r = (1 - os) / (1 - RENT_VAC);
    var ownTotal = total * o / (o + r), rentTotal = total - ownTotal;
    var oT = tierCounts(chas, 'owner'), rT = tierCounts(chas, 'renter');
    if (!oT || !rT) return null;
    // A forecast decline is not a negative number of homes to build, and it does not cancel today's shortage:
    // keep-up is zero and the decline is reported on its own.
    if (total < 0) {
      var zero = TIERS.map(function () { return 0; });
      return table(zero, zero, { total: 0, decline: Math.round(-total) });
    }
    return table(spread(ownTotal, oT), spread(rentTotal, rT), { total: total });
  }

  // Tax credit rentals whose rent limits may end in a window (COHO's 10-year count, paul 15 Dec 2026 "fix coho").
  // A tax credit rental keeps its limits for a 15-year compliance period and at least 15 more years of extended use
  // (26 U.S.C. 42(h)(6)), so the earliest end is 30 years after it opened: HUD's placed-in-service year. CHFA's YR_PIS
  // is its award year, a proxy that comes 2-3 years before opening (scripts/fetch-chfa-lihtc.js; Codex, HA #3391), so it
  // never dates the end. A property with no HUD year is left out when its award year puts year 30 after the window (it
  // opened no earlier than its award) or more than 5 years before it (most open within two years of the award, 26
  // U.S.C. 42(h)(1)(E); five allows for bond deals); otherwise it is undated and named apart, not counted.
  // Many Colorado agreements run longer, so this is the most that could end, not a forecast. Properties not yet in
  // compliance are left out. features = CHFA's tax credit list for the county; town = the town's name, matched to the
  // property's city as the Housing chapter matches it.
  var LIMIT_YEARS = 30;
  function rentLimitsEnding(features, town, from, to) {
    if (!features) return null;
    var nm = town ? String(town).toLowerCase() : null, units = 0, list = [], undated = [], undatedUnits = 0, dated = 0;
    features.forEach(function (f) {
      var x = f && f.properties ? f.properties : f || {};
      if (nm && String(x.PROJ_CTY || '').trim().toLowerCase() !== nm) return;
      if (/^pre-compliance/i.test(String(x.ComplianceStatus || ''))) return;
      var opened = n(x.HUD && x.HUD.year_placed_in_service), li = n(x.LI_UNITS), name = String(x.PROJECT || '').trim();
      if (li == null) return;
      if (opened == null) {
        var award = n(x.AwardYear) || n(x.YR_PIS);
        if (award != null && (award + LIMIT_YEARS > to || award + LIMIT_YEARS + 5 < from)) return;
        undatedUnits += li; undated.push({ name: name, units: li, award: award });
        return;
      }
      dated++;
      var end = opened + LIMIT_YEARS;
      if (end < from || end > to) return;
      units += li; list.push({ name: name, units: li, opened: opened, end: end });
    });
    list.sort(function (a, b) { return a.end - b.end || b.units - a.units; });
    // dated: properties here with an opening year, in or out of the window. None with one while some lack it means the
    // part is not known, not that no limits end (Codex release register, 31 Dec 2026).
    return { units: units, list: list, undated: undated, undatedUnits: undatedUnits, dated: dated };
  }

  // COHO's complete 10-year count (paul 15 Dec 2026, "fix coho"; proposal of the same day): growth over the window
  // (DOLA keep-up), today's shortage (DOLA catch-up), homes that wear out over the window and tax credit rentals whose
  // limits may end in it. Each part keeps its own renter and owner split: keep-up and catch-up from their tables,
  // homes that wear out by the owner share, and every expiring limit as a rental. o = { series (cumulative homes
  // needed with the 5%/2% allowance, index 0 = baseYear), baseYear, replacement (cumulative, same years), ownerShare,
  // profile, vac, chas, credits (rentLimitsEnding's answer), permits, check ({ residentShare, lastEstimate }: carryShort), from, to }. A part whose file is missing is null and
  // left out of the total, which names it as missing; it never reads as zero.
  // Jobs beside the 10-year count, never in it (paul 15 Dec 2026: unfilled jobs and retiring workers go beside the
  // total). rec is a county or place record of data/hna/workforce-need.json: jobs located here and those held by
  // workers 55 and older (LODES WAC JT00 C000 and CA03). labor is data/market/co-construction-labor-cost.json, whose
  // JTS000000080000000JOR is BLS JOLTS's Colorado job openings rate, all industries: JOLTS has no county or town
  // figure, so a local count of openings is the statewide rate applied to the jobs here, and says so. Each part is
  // null when its file or field is missing, never zero.
  var JOLTS_CO = 'JTS000000080000000JOR';
  function jobsBeside(rec, labor) {
    var out = { jobs: null, older: null, olderShare: null, rate: null, ratePeriod: null, rateMonths: 0, openingsHere: null };
    if (rec && typeof rec.jobs_here === 'number' && rec.jobs_here > 0 && typeof rec.jobs_here_age55plus === 'number') {
      out.jobs = rec.jobs_here;
      out.older = rec.jobs_here_age55plus;
      out.olderShare = rec.jobs_here_age55plus / rec.jobs_here;
    }
    var obs = (((labor || {}).monthly || {})[JOLTS_CO] || {}).observations || [];
    obs = obs.filter(function (o) { return o && typeof o.value === 'number' && o.value > 0; });
    if (obs.length) {
      // The last 12 months averaged, so one month's swing does not set the line; fewer months are averaged and counted.
      var last = obs.slice(-12);
      out.rate = last.reduce(function (a, o) { return a + o.value; }, 0) / last.length;
      out.ratePeriod = last[last.length - 1].period;
      out.rateMonths = last.length;
      // JOLTS's rate is openings / (employment + openings), so openings = jobs x rate / (1 - rate).
      if (out.jobs != null) out.openingsHere = out.jobs * (out.rate / 100) / (1 - out.rate / 100);
    }
    return out;
  }

  // Today's shortage stands for the survey (ACS 2020-2024, ending surveyYear), while growth is counted from the start of
  // the window, so the years between fall in neither part (methods doc item 1, paul 16 Dec 2026). Carry it forward:
  // add the forecast's homes needed from the survey year to the window (its cumulative series, index 0 = baseYear,
  // with room for 5% of rentals and 2% of owner homes to stand empty) and subtract the homes permitted in those years
  // (Census Building Permits Survey). A forecast fall frees nothing. A net gain is split like growth; a net fall shrinks both tenures alike. Never
  // below zero. permits: { years: [...], units: [...] }. Null (shortage left at the survey) when a year is missing.
  //
  // Two more corrections (QA of Pitkin and the falling forecasts, paul 18 Dec 2026, "Build all five"):
  // - check.residentShare: the share of homes added over SDO's last ten profile years that went to resident households
  //   (data/hna/sdo-household-check.json new_homes.resident_share; Pitkin 69 of 897, 8%). The rest became vacant homes,
  //   most of them second and seasonal homes, which house no one short today, so each permit counts at this share.
  //   Null or missing: permits count in full, as before.
  // - check.lastEstimate: SDO's last estimate year (2025). In some counties the first forecast year jumps away from it
  //   (Las Animas +271 households in one year, then falling). The step across that seam is a splice between two files,
  //   not growth, so the carry takes the forecast's next step in its place.
  //
  // Two more (low-count check, paul 30 Dec 2026, card "Build both"):
  // - check.observed: SDO's own household count for this place in the estimate years ({ from: survey year, to: last
  //   estimate year, gain }). Where it shows more growth than the forecast for those years, the carry uses it: the
  //   forecast's growth is the larger of the two, so a town growing faster than its forecast is not carried to zero
  //   (Fruita 2024-2025: 95 households counted). The forecast's step after the last estimate is kept.
  // - check.rentVacancy: rental vacancy now, in percent, with its source (CHFA's statewide apartment survey for the
  //   county's area, else the Census survey's own rate, cu.parts.rentVacNow). While it is under the 5% target, permits
  //   have not yet eased the rental part, so the carry never falls below the survey's renter shortage.
  function carryShort(cu, ku, series, base, from, surveyYear, permits, replacement, check) {
    var sy = n(surveyYear) != null ? surveyYear : 2024;
    if (!cu || !ku || !series || base == null || !permits || !permits.years || !permits.units || sy >= from || sy < base) return null;
    var a = n(series[sy - base]), b = n(series[from - base]);
    if (a == null || b == null) return null;
    check = check || {};
    var le = n(check.lastEstimate), seam = null;
    if (le != null && le >= sy && le < from) {
      var s0 = n(series[le - base]), s1 = n(series[le + 1 - base]), s2 = n(series[le + 2 - base]);
      if (s0 != null && s1 != null && s2 != null) { seam = { year: le + 1, step: Math.round(s1 - s0), used: Math.round(s2 - s1) }; b = b - (s1 - s0) + (s2 - s1); }
    }
    var share = n(check.residentShare);
    if (share != null) share = Math.max(0, Math.min(1, share));
    var gross = 0;
    for (var y = sy; y < from; y++) {
      var i = permits.years.indexOf(y), u = i === -1 ? null : n(permits.units[i]);
      if (u == null) return null;
      gross += u;
    }
    var built = share == null ? gross : gross * share;
    // Permits are gross: some replace homes that wore out or came down in the same years. Only the net gain eases
    // today's shortage, so the homes lost to age (the wear-out series, cumulative from baseYear) come off the permits
    // first (methods check, paul 18 Dec 2026 "Fix it, then merge"). No loss series here: none taken off, and lost is null.
    var ra = replacement ? n(replacement[sy - base]) : null, rb = replacement ? n(replacement[from - base]) : null;
    var lost = ra != null && rb != null ? Math.max(0, rb - ra) : null, added = built - (lost || 0);
    // A falling forecast frees no homes for today's shortage (the same rule as keep-up), so a fall counts as zero.
    var fell = b - a < 0 ? Math.round(a - b) : 0, grew = Math.max(0, b - a), forecastGrew = grew, observed = null;
    var ob = check.observed;
    if (ob && n(ob.gain) != null && ob.from === sy && n(ob.to) != null && ob.to >= sy && ob.to < from) {
      var sl = n(series[ob.to - base]);
      if (sl != null) {
        var withObs = ob.gain + (b - sl);
        observed = { from: ob.from, to: ob.to, gain: Math.round(ob.gain), grew: Math.round(withObs), used: withObs > grew };
        if (withObs > grew) grew = withObs;
      }
    }
    var net = grew - added, total = Math.max(0, Math.round(cu.total + net)), owner, renter;
    // The count until 30 Dec 2026 (the forecast's growth and permits alone, no floor), kept beside it: nothing lost.
    var forecastOnly = Math.max(0, Math.round(cu.total + forecastGrew - added));
    if (net >= 0) {
      var os = ku.total > 0 ? ku.owner / ku.total : (cu.total > 0 ? cu.owner / cu.total : 0);
      owner = Math.round(cu.owner + net * os);
    } else owner = cu.total > 0 ? Math.round(total * cu.owner / cu.total) : 0;
    owner = Math.min(total, Math.max(0, owner)); renter = total - owner;
    var rv = check.rentVacancy && n(check.rentVacancy.pct) != null ? { pct: check.rentVacancy.pct, source: check.rentVacancy.source || null, area: check.rentVacancy.area || null, quarter: check.rentVacancy.quarter || null }
      : (cu.parts && n(cu.parts.rentVacNow) != null ? { pct: cu.parts.rentVacNow * 100, source: 'acs' } : null);
    var floor = null;
    if (rv && rv.pct < RENT_VAC * 100) {
      // The renter part itself is floored, and the owner part is left as carried (Codex on HA #3582: flooring the total
      // let the rental part fall below the survey's while owner homes filled the total, Mesa 411 rentals against 485).
      floor = { pct: rv.pct, source: rv.source, area: rv.area || null, quarter: rv.quarter || null, renter: Math.round(cu.renter), applied: renter < Math.round(cu.renter) };
      if (floor.applied) { renter = Math.round(cu.renter); total = owner + renter; }
    }
    return { total: total, owner: owner, renter: renter, surveyYear: sy, to: from, grew: Math.round(grew), forecastGrew: Math.round(forecastGrew), fell: fell, built: Math.round(built), permitted: gross,
      residentShare: share, seam: seam, lost: lost == null ? null : Math.round(lost), net: Math.round(net), observed: observed, floor: floor, forecastOnly: forecastOnly };
  }

  // The carry's check for a place, shared by the place page and the county summary so the two never differ.
  // scr = the county's record in data/hna/sdo-household-check.json; hh = SDO's households here by year ({ 'YYYY': n }:
  // the county's estimates, or a town's own from data/hna/sdo-muni-households.json); chfa = CHFA's statewide apartment
  // survey (data/market/chfa_apartment_survey_co.json); countyFips names the area; surveyYear defaults to 2024.
  function carryCheck(scr, hh, chfa, countyFips, surveyYear) {
    if (!scr) return null;
    var c = { residentShare: scr.new_homes ? scr.new_homes.resident_share : null, lastEstimate: scr.households ? scr.households.last_estimate_year : null };
    var sy = n(surveyYear) != null ? surveyYear : 2024, le = n(c.lastEstimate) != null ? c.lastEstimate : 2025;
    var a = hh ? n(hh[sy]) : null, b = hh ? n(hh[le]) : null;
    if (a != null && b != null && le > sy) c.observed = { from: sy, to: le, gain: b - a };
    var area = chfa && chfa.areas ? chfa.areas.filter(function (x) { return (x.counties || []).indexOf(countyFips) !== -1 && n(x.vacancy_pct) != null; })[0] : null;
    if (area) c.rentVacancy = { pct: area.vacancy_pct, source: 'chfa', area: area.name, quarter: (chfa.meta || {}).quarter || null };
    return c;
  }

  // DOLA asks that a study's own forecast be set beside the State Demography Office's, and any gap explained ("comparisons
  // to SDO projections should be shown and deviations should be documented", guide p. 45; paul 25 Dec 2026, "Do both").
  // This is the plainest comparison: the place's own household gain over SDO's estimate years, at the same pace for ten
  // years, with the same 5% rental and 2% owner room the forecast series carries. rec = { 'YYYY': households, ... }
  // (SDO occupied housing units, July 1); from, to = the estimate years to measure. Null when either year is missing or
  // the span is under three years.
  function paceCheck(rec, from, to, ownerShare) {
    var a = rec ? n(rec[String(from)]) : null, b = rec ? n(rec[String(to)]) : null, os = n(ownerShare);
    if (a == null || b == null || os == null || to - from < 3) return null;
    var perYear = (b - a) / (to - from), room = os / (1 - OWN_VAC) + (1 - os) / (1 - RENT_VAC);
    return { from: from, to: to, start: a, end: b, perYear: perYear, tenYear: Math.max(0, perYear * YEARS * room) };
  }

  // Growth split by income tier and tenure from recent movers. total = the window's homes (with the 5%/2% allowance);
  // chas = the place's CHAS households by tier and tenure (renters and owners together give its income mix); movers =
  // owner_share_used of the county in data/hna/recent-mover-tenure.json ({ lte30: { owner_share, basis }, ... }). Each
  // tier's households take the movers' owner share, and each tenure its own vacancy room, as keepUp does. Null when a
  // tier's count or rate is missing: then the caller keeps today's split, never a guessed one.
  function moverSplit(total, chas, movers) {
    var oT = tierCounts(chas, 'owner'), rT = tierCounts(chas, 'renter');
    if (n(total) == null || !oT || !rT || !movers) return null;
    var s = TIERS.map(function (r) { var m = movers[r[0]]; return m ? n(m.owner_share) : null; });
    if (s.some(function (x) { return x == null || x < 0 || x > 1; })) return null;
    var hh = oT.map(function (x, i) { return x + rT[i]; });
    var a = hh.map(function (h, i) { return h * s[i] / (1 - OWN_VAC); }), b = hh.map(function (h, i) { return h * (1 - s[i]) / (1 - RENT_VAC); });
    var W = sum(a) + sum(b);
    if (!(W > 0)) return null;
    return table(a.map(function (x) { return total * x / W; }), b.map(function (x) { return total * x / W; }),
      { total: total, shares: s, bases: TIERS.map(function (r) { return movers[r[0]].basis || null; }) });
  }

  // Lift growth's renter share to the strain rule's reference share (see tenYear). ku = keepUp's table; strain = a
  // town's strain record in data/hna/rental-strain.json. Null when the town is not flagged, the share is missing, or
  // today's split already reaches it.
  var GROWTH_RANGE = [0.07, 1.38];
  function strainLift(ku, strain) {
    var ref = strain && strain.flagged ? n(strain.reference_share) : null;
    if (ref == null || ref <= 0 || ref > 1 || !(ku.total > 0)) return null;
    var want = Math.round(ref * ku.total), moved = Math.min(ku.owner, want - ku.renter);
    if (!(moved > 0)) return null;
    var own = ku.rows.map(function (r) { return r.owner; }), ownAll = sum(own);
    if (!(ownAll > 0)) return null;
    var take = roundTo(own.map(function (x) { return moved * x / ownAll; }));
    var split = table(own.map(function (x, i) { return x - take[i]; }), ku.rows.map(function (r, i) { return r.renter + take[i]; }), ku.parts);
    return { split: split, moved: moved, share: ref, basis: strain.reference_basis || null, signs: strain.signs || [] };
  }

  function tenYear(o) {
    o = o || {};
    var from = o.from || 2026, to = o.to || from + YEARS, base = n(o.baseYear), s = o.series;
    if (base == null || !s) return null;
    var k = from - base, os = n(o.ownerShare);
    if (k < 0 || s.length <= k + YEARS || n(s[k]) == null || n(s[k + YEARS]) == null) return null;
    var win = [0];
    for (var i = 1; i <= YEARS; i++) win.push(n(s[k + i]) == null ? null : s[k + i] - s[k]);
    var ku = keepUp(win, os, o.chas);
    // Growth's renters and owners (paul 26 Dec 2026, "do the plan", step 2; backtest of 26 Dec, sections 1 and 9):
    // - The count keeps today's split by income tier (keepUp, DOLA's example). The backtest found it the closest of the
    //   splits it could test; the recent-mover split overstated renters in every window (statewide 63% against 43%
    //   in 2010-2020), because renters move about four times as often as owners.
    // - Strain rule: where a town built few rentals and renters show strain (o.strain, data/hna/rental-strain.json),
    //   today's split is a floor, so growth's renter share is lifted to the reference share (the county's renter share
    //   of homes built since 2010, or rural Colorado's). Owners move to rentals in proportion to each tier's owners;
    //   the total is unchanged. It never lowers rentals.
    // - The recent-mover split (o.movers, data/hna/recent-mover-tenure.json) is kept beside the count as its high end,
    //   never as the count. A falling forecast: no lift and no high end.
    var grow = ku && !(ku.parts && ku.parts.decline);
    var lift = grow ? strainLift(ku, o.strain) : null;
    var ms = grow && o.movers ? moverSplit(ku.total, o.chas, o.movers) : null;
    // - Priced out (paul 24 Dec 2026, Fruita; kept beside the strain rule, paul 26 Dec 2026, "keep the priced-out rule"):
    //   where the typical home costs more than a household at 100% AMI can buy (o.pricedOut: the ownership screen's
    //   "priced-out" class, data/hna/ownership-need.json), new owner households at or below 80% AMI cannot buy, so the
    //   owners left in those tiers after the strain rule are counted as rentals. The high end gets the same move.
    //   Only growth moves; the total is unchanged.
    var priced = function (t) {
      if (!t || !o.pricedOut) return { t: t, moved: 0 };
      var m = 0, own = t.rows.map(function (r) { if (LOW_TIERS.indexOf(r.tier) !== -1) { m += r.owner; return 0; } return r.owner; });
      if (!(m > 0)) return { t: t, moved: 0 };
      var nt = table(own, t.rows.map(function (r) { return LOW_TIERS.indexOf(r.tier) !== -1 ? r.renter + r.owner : r.renter; }), t.parts);
      return { t: nt, moved: m };
    };
    var po = grow ? priced(lift ? lift.split : ku) : { t: ku, moved: 0 };
    if (ms && grow && o.pricedOut) { var pm = priced(ms); ms = { renter: pm.t.renter, owner: pm.t.owner, rows: pm.t.rows, parts: ms.parts }; }
    var gs = po.t;
    var low = function (t) { return t.rows.filter(function (r) { return LOW_TIERS.indexOf(r.tier) !== -1; }).reduce(function (a, r) { return a + r.renter; }, 0); };
    var cu = catchUp(o.profile, o.vac, o.chas);
    var carry = carryShort(cu, ku, s, base, from, o.surveyYear, o.permits, o.replacement, o.check);
    var rp = o.replacement, lost = rp && n(rp[k]) != null && n(rp[k + YEARS]) != null ? Math.round(rp[k + YEARS] - rp[k]) : null;
    if (lost != null && lost < 0) lost = 0;
    var lostOwn = lost != null && os != null ? Math.round(lost * os) : null;
    var ex = o.credits ? o.credits.units : null;
    var parts = {
      growth: ku ? { total: ku.total, owner: gs.owner, renter: gs.renter, decline: ku.parts.decline || 0, rows: gs.rows,
        lowRenter: low(gs), todayRenter: ku.renter, todayLowRenter: low(ku), ownerToRent: po.moved,
        strain: lift ? { moved: lift.moved, share: lift.share, basis: lift.basis, signs: lift.signs, todayShare: ku.total > 0 ? ku.renter / ku.total : null } : null,
        movers: ms ? { renter: ms.renter, owner: ms.owner, rows: ms.rows, lowRenter: low(ms), bases: ms.parts.bases } : null,
        // Growth's range from the record (backtest section 3): across 1,177 county trend forecasts launched 1980-2015,
        // actual 10-year growth came in at 0.07 to 1.38 times the forecast in two of three cases.
        range: ku.total > 0 ? { low: Math.round(ku.total * GROWTH_RANGE[0]), high: Math.round(ku.total * GROWTH_RANGE[1]) } : null } : null,
      shortToday: cu ? { total: carry ? carry.total : cu.total, owner: carry ? carry.owner : cu.owner, renter: carry ? carry.renter : cu.renter,
        crowded: Math.round(cu.parts.crowdUnits), rentVacancy: Math.round(cu.parts.addRent), ownVacancy: Math.round(cu.parts.addOwn),
        ownVacancyRange: cu.parts.addOwnRange ? cu.parts.addOwnRange.map(Math.round) : null,
        survey: { total: cu.total, owner: cu.owner, renter: cu.renter, year: carry ? carry.surveyYear : null },
        carried: carry } : null,
      wearOut: lost != null && lostOwn != null ? { total: lost, owner: lostOwn, renter: lost - lostOwn } : null,
      rentLimits: ex != null ? { total: ex, owner: 0, renter: ex, list: o.credits.list, undated: o.credits.undated || [], undatedUnits: o.credits.undatedUnits || 0,
        unknown: !o.credits.dated && (o.credits.undatedUnits || 0) > 0 } : null
    };
    var have = Object.keys(parts).filter(function (p) { return parts[p]; });
    var add = function (f) { return have.reduce(function (t, p) { return t + parts[p][f]; }, 0); };
    return { from: from, to: to, parts: parts, total: add('total'), renter: add('renter'), owner: add('owner'),
      missing: Object.keys(parts).filter(function (p) { return !parts[p]; }) };
  }

  function table(own, rent, parts) {
    var o = roundTo(own), r = roundTo(rent);
    var rows = TIERS.map(function (t, i) { return { tier: t[0], label: t[1], dola: t[2], owner: o[i], renter: r[i], total: o[i] + r[i] }; });
    return { rows: rows, owner: sum(o), renter: sum(r), total: sum(o) + sum(r), parts: parts };
  }

  // ACS counts disability for the civilian population outside institutions (DP02_0071E). Where that base is not
  // stored, people in households (households x average size, DP02_0001E x DP02_0016E) is the closer base: total
  // population would count prisons and nursing homes, whose residents are not in the disability count.
  function accessible(profile, keep) {
    var p = profile || {}, dis = n(p.DP02_0072E), base = n(p.DP02_0071E), label = 'civilian residents outside institutions';
    if (base == null && n(p.DP02_0001E) != null && n(p.DP02_0016E) != null) { base = n(p.DP02_0001E) * n(p.DP02_0016E); label = 'people in households'; }
    if (base == null) { base = n(p.DP05_0001E); label = 'residents'; }
    if (dis == null || !base || !keep) return null;
    var share = Math.min(1, dis / base);
    return { share: share, units: Math.round(share * keep.total), disabled: dis, population: base, base: label };
  }

  // DOLA's six required outputs, the recommendation duty, the two recommended outputs and the ten baseline
  // components, each with what the HNA's files can show. state: met | town | missing.
  function checklist(o) {
    var need = o.catchUp && o.keepUp;
    return [
      ['I', 'Existing housing stock', 'met', 'Homes by type, age, size and tenure (ACS).', 'housing'],
      ['II', 'Need by income level and type: for-sale and rental', need ? 'met' : 'missing', need ? 'Tables 1 and 2 below, by tenure and income tier.' : 'The files for this place are too thin to build the tables; see the county.', 'dola'],
      ['II', 'Need: accessible and visitable homes', o.accessible ? 'met' : 'missing', o.accessible ? 'Table 4 below, from the share of residents with a disability.' : 'No disability count in the ACS profile here.', 'dola'],
      ['II', 'Need: supportive homes', 'town', 'No public count of homelessness exists below the Continuum of Care. The town supplies its Point-in-Time share, beds and waitlists.', null],
      ['III', 'Number of households', 'met', 'Households by size, type, income and tenure (ACS).', 'people'],
      ['IV', 'Jobs by annual wage', 'met', 'Jobs in three pay bands and by industry (LEHD LODES).', 'future'],
      ['V', 'Share of state and regional need, from jobs', o.status && o.status.regional ? 'town' : 'met',
        o.status && o.status.regional ? 'This government is inside the ' + o.status.regional.title + '; its allocation comes from that study.' : 'Table 3 shows the local study area. In-commuters are counted in the 20-year figure. The state’s own assessment (DOLA, released 9 November 2026) reports four regions, not single counties or towns.', 'future'],
      ['VI', 'Areas at elevated risk of displacement', o.displacement ? 'met' : 'missing', o.displacement ? 'Output VI below: DOLA’s four baseline indicators by tract and a starting category. The town adds local signs of pressure.' : 'The tract files for this place did not load.', o.displacement ? 'dola' : null],
      ['Rec.', 'Recommended policy and program responses', 'met', 'What to do about it: an action plan checklist, Prop 123 status and local support.', 'action'],
      ['VII', 'Water supply needs (recommended)', 'town', 'Needs the utility’s gallons per person per day.', null],
      ['VIII', 'Market limits on building (recommended)', 'met', 'Income needed to buy or rent the typical home, building-type fit and costs.', 'afford'],
      ['(g)', 'Local resources for affordable housing', 'town', 'Local funds, fee relief and land on file; the town confirms them.', 'action'],
      ['(h)', 'Vacancy rates', 'met', 'Rental and owner vacancy without seasonal homes (ACS B25004), in Table 1.', 'dola'],
      ['(i)', 'Homelessness and housing instability', 'town', 'Same as supportive homes.', null]
    ];
  }

  // The chapter. o: { geoid, name, isCounty, countyFips, countyName, profile, vac, chas, series, ownerShare,
  //   tooSmall, laws, baseYear, acsLabel, population }
  function chapter(o) {
    var st = status(o.geoid, o.laws, o.countyFips);
    var cu = o.tooSmall ? null : catchUp(o.profile, o.vac, o.chas);
    var ku = o.tooSmall ? null : keepUp(o.series, o.ownerShare, o.chas);
    var ac = accessible(o.profile, ku);
    var base = n(o.baseYear) || 2024, end = base + YEARS;
    var short = String(o.name || '').replace(/ \((city|town|CDP|city and county)\)$/i, '');
    var h = '';

    // 1. Where this government stands.
    h += '<section class="dola-status" aria-labelledby="dola-st-h"><h2 id="dola-st-h">Where ' + esc(short) + ' stands</h2>' + statusHtml(st, short, o) + '</section>';
    h += studiesHtml(o.studies, short, o);

    if (o.loading) {
      return h + '<p class="note">Reading the HNA\u2019s forecast, CHAS and vacancy files\u2026</p><p class="metric-source">Sources: <a href="' + SRC.act + '" rel="noopener">SB24-174, signed act</a>; <a href="' + SRC.guide + '" rel="noopener">DOLA, Housing Needs Assessment Guide for Colorado Communities</a>, December 2024.</p>';
    }
    // 2. The need, as one finding and one picture.
    if (cu && ku) {
      var tot = cu.total + ku.total;
      h += '<section class="dola-need" aria-labelledby="dola-need-h"><h2 id="dola-need-h">Homes needed, DOLA’s way</h2>' +
        '<p class="chapter-finding" data-role="dola-finding">' + esc(short) + ' needs about ' + fmt(tot) + ' homes by ' + end + ': ' + fmt(cu.total) +
        (ku.parts.decline ? ' to ease today’s shortage and none to keep up with growth. The State Demography Office forecast, with DOLA’s vacancy allowance, falls by about ' + fmt(ku.parts.decline) + ' homes by ' + end + ', and a falling forecast does not ease today’s shortage.</p>'
          : ' to ease today’s shortage and ' + fmt(ku.total) + ' to keep up with growth.</p>') + bars(cu, ku) +
        '<p class="note">' + esc(belowLine(cu, ku)) + '</p></section>';
      h += '<div class="dola-tables">' + dolaTable('Table 1 · Existing shortage (catch-up)', cu, 'Catch-up') +
        dolaTable('Table 2 · Next ' + YEARS + ' years, ' + base + '–' + end + ' (keep-up)', ku, 'Keep-up') + '</div>';
      h += '<p class="metric-source">Table 1: one home per two homes with more than one person per room (ACS DP04), ' +
        'plus rentals to bring vacancy to 5% (now ' + pctTxt(cu.parts.rentVacNow) + ', ' + fmt(cu.parts.forRent) + ' for rent' + moeTxt(cu.parts.moe && cu.parts.moe.for_rent) + ') and homes to bring owner vacancy to 2% (now ' + pctTxt(cu.parts.ownVacNow) + ', ' + fmt(cu.parts.forSale) + ' for sale' + moeTxt(cu.parts.moe && cu.parts.moe.for_sale_only) + '), seasonal homes left out ' +
        '(<a href="' + SRC.b25004 + '" rel="noopener">ACS B25004</a>; DOLA guide pp. 43–44). Crowding is split by tenure share of households, an assumption. ' +
        'Table 2: <a href="' + SRC.sdo + '" rel="noopener">State Demography Office</a> household forecast with a 5% rental and 2% owner allowance (guide p. 45)' +
        (o.isCounty ? '' : ', ' + esc(short) + '’s share as the HNA sets it (its share of county households), split into renters and owners as ' + esc(short) + '’s own households are') + '. Income tiers: <a href="' + SRC.chas + '" rel="noopener">HUD CHAS 2019–2023</a>; CHAS stops at “over 100% AMI”, so DOLA’s 81–120% and 120%+ rows are shown as 81–100% and over 100%.</p>';
      h += allocationTable(cu, ku, short, st);
      h += '<section class="dola-t4" aria-labelledby="dola-t4-h"><h2 id="dola-t4-h">Table 4 · Supportive, accessible and visitable homes</h2><div class="dola-two">' +
        '<div class="dola-card"><h3>Accessible and visitable</h3>' + (ac && ku.parts.decline ? '<p class="dola-big">None needed for growth</p><p>The forecast shows no growth here, so no new homes are counted. ' + (ac.share * 100).toFixed(1) + '% of ' + ac.base + ' have a disability (' + esc(o.acsLabel || 'ACS') + ', DP02); DOLA’s guide applies that share to new homes (p. 52).</p>'
          : ac ? '<p class="dola-big">About ' + fmt(ac.units) + ' of the ' + fmt(ku.total) + ' new homes</p><p>' +
          (ac.share * 100).toFixed(1) + '% of ' + ac.base + ' have a disability (' + esc(o.acsLabel || 'ACS') + ', DP02), applied to the ' + YEARS + '-year need, as DOLA’s guide suggests (p. 52). A share of the ' + fmt(ku.total) + ', not added to it.</p>'
          : '<p>No disability count in the ACS profile here.</p>') + '</div>' +
        '<div class="dola-card dola-input"><h3>Supportive</h3><p><strong>Town input needed.</strong> No public count of homelessness exists for a single town or county; HUD’s Point-in-Time count is by Continuum of Care. DOLA counts supportive homes on top of Table 3, not inside it.</p>' +
        '<a class="button-link" href="' + MEMBER + 'developer-hna-input.html?geoid=' + esc(o.geoid) + '">Add town input (members)</a></div></div></section>';
    } else {
      h += '<section class="dola-need"><h2>Homes needed, DOLA’s way</h2><p class="callout">' + (o.tooSmall
        ? esc(short) + ' has fewer than 250 households in the Census survey, too few for a town forecast. DOLA’s tables are on <a href="#/place/' + esc(o.countyFips) + '/dola">' + esc(o.countyName || 'the county') + '’s page</a>; the town’s own HNA would need local counts.'
        : 'The HNA’s files for this place do not hold every count the tables need (tenure, vacancy by status, or income tiers), so they are not drawn. Nothing is filled in by guess.') + '</p></section>';
    }

    // 2b. Output VI, displacement risk by tract.
    var dp = displacement(o, o.dispBase, o.xwalk);
    h += displacementHtml(dp, short, o, o.tractGeom);

    // 3. DOLA's checklist, with what is met by data and what waits on the town.
    var rows = checklist({ catchUp: cu, keepUp: ku, accessible: ac, status: st, displacement: dp });
    var WORD = { met: 'Met by data', town: 'Town input needed', missing: 'Not built yet' };
    var count = { met: 0, town: 0, missing: 0 };
    rows.forEach(function (r) { count[r[2]]++; });
    h += '<section class="dola-check" aria-labelledby="dola-ck-h"><h2 id="dola-ck-h">DOLA checklist</h2>' +
      '<p>' + count.met + (count.met === 1 ? ' item is' : ' items are') + ' met by the HNA’s data, ' + count.town + (count.town === 1 ? ' needs' : ' need') + ' the town’s own figures and ' + count.missing + (count.missing === 1 ? ' is' : ' are') + ' not built yet. This is a data start for an SB24-174 assessment, not a DOLA-approved one: only DOLA accepts an assessment.</p>' +
      '<div class="table-scroll" role="region" aria-label="DOLA checklist" tabindex="0"><table class="sb174-table"><thead><tr><th scope="col">Item</th><th scope="col">What the law or guide asks</th><th scope="col">Status</th><th scope="col">Where</th></tr></thead><tbody>' +
      rows.map(function (r) {
        var cls = r[2] === 'met' ? 'sb174-yes' : r[2] === 'town' ? 'sb174-part' : 'sb174-no';
        var where = r[4] && r[4] !== 'dola' ? ' <a href="#/place/' + esc(o.geoid) + (r[4] === 'overview' ? '' : '/' + r[4]) + '">Open</a>' : r[4] === 'dola' ? ' Above' : '';
        return '<tr><td>' + esc(r[0]) + '</td><th scope="row">' + esc(r[1]) + '</th><td><span class="' + cls + '">' + WORD[r[2]] + '</span></td><td>' + esc(r[3]) + where + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<p class="note">Items I to VI and the recommendations are what DOLA checks before it accepts an assessment (C.R.S. 24-32-3703(3)); VII and VIII are recommended (guide p. 7); (g), (h) and (i) are three of the ten baseline components it must show it considered (24-32-3702(2)). The rest of the ten are met across the chapters. Order follows DOLA’s <a href="' + SRC.selfCheck + '" rel="noopener">self-assessment checklist</a>.</p>' +
      '<div class="actions"><a class="button-link" href="' + MEMBER + 'developer-hna-input.html?geoid=' + esc(o.geoid) + '">Add town input (members)</a> ' +
      '<a class="button-link" href="' + MEMBER + 'developer-hap-survey.html?geoid=' + esc(o.geoid) + '">Choose action plan strategies (members)</a></div></section>';

    h += kitHtml(o, short);

    h += '<p class="metric-source">Sources: <a href="' + SRC.act + '" rel="noopener">SB24-174, signed act</a> (C.R.S. 24-32-3702 to 3705); <a href="' + SRC.guide + '" rel="noopener">DOLA, Housing Needs Assessment Guide for Colorado Communities</a>, December 2024; ' +
      '<a href="' + SRC.plans + '" rel="noopener">DOLA, Housing Plans</a>; <a href="' + SRC.approved + '" rel="noopener">DOLA approved HNA list</a> and <a href="' + SRC.multilaw + '" rel="noopener">Multilaw applicability sheet</a>' + (st.asOf ? ' (copied ' + esc(longDate(st.asOf)) + ')' : '') + '. Regional coverage read ' + longDate(AS_OF) + '.</p>';
    return h;
  }

  function lawLine(isCounty, hap) {
    return '<p>The law: each county and town of 1,000 or more residents must “conduct and publish” an assessment by ' + DEADLINE + ' (C.R.S. 24-32-3703(1)(a)), consider it at a public meeting, and send it to DOLA with the governing body’s comments within 60 days (24-32-3703(3)). DOLA’s page asks for it to be submitted by the same date. ' +
      (isCounty ? 'A county’s assessment covers its unincorporated area (24-32-3703(5)(b)); the tables below are the whole county. ' : '') + 'Updates are due at least every six years.' + (hap || '') + '</p>';

  }

  function pctTxt(x) { return x == null ? 'not published' : (x * 100).toFixed(1).replace(/\.0$/, '') + '%'; }
  function moeTxt(m) { return m == null ? '' : ' ±' + fmt(m); }

  function belowLine(cu, ku) {
    var b = function (t) { return sum(t.rows.filter(function (r) { return BELOW_MARKET.indexOf(r.tier) !== -1; }).map(function (r) { return r.total; })); };
    var cb = b(cu), kb = b(ku);
    return (cu.total ? Math.round(cb / cu.total * 100) + '% of today’s shortage' : 'None of today’s shortage') + ' and ' +
      (ku.total ? Math.round(kb / ku.total * 100) + '% of the next ' + YEARS + ' years’ need' : 'none of the growth need') + ' is at or below 80% of area income.';
  }

  function bars(cu, ku) {
    var max = Math.max.apply(null, TIERS.map(function (t, i) { return cu.rows[i].total + ku.rows[i].total; })) || 1;
    return '<figure class="dola-bars" aria-label="Homes needed by income tier: today’s shortage and the next ' + YEARS + ' years">' +
      '<ul class="dola-key" aria-hidden="true"><li><i class="dola-cu"></i>Today’s shortage</li><li><i class="dola-ku"></i>Next ' + YEARS + ' years</li></ul>' +
      TIERS.map(function (t, i) {
        var a = cu.rows[i].total, b = ku.rows[i].total;
        return '<div class="dola-row"><span class="dola-lab">' + esc(t[1]) + '</span><span class="dola-track"><span class="dola-cu" style="width:' + (a / max * 100).toFixed(1) + '%"></span><span class="dola-ku" style="width:' + (b / max * 100).toFixed(1) + '%"></span></span><b>' + fmt(a + b) + '</b></div>';
      }).join('') + '</figure>';
  }

  function dolaTable(title, t, totalWord) {
    return '<section class="dola-table"><h3>' + esc(title) + '</h3><div class="table-scroll" role="region" aria-label="' + esc(title) + '" tabindex="0"><table class="dola-num">' +
      '<thead><tr><th scope="col">Income</th><th scope="col">Owner</th><th scope="col">Renter</th><th scope="col">Total</th></tr></thead><tbody>' +
      t.rows.map(function (r) { return '<tr><th scope="row">' + esc(r.label) + '<br><span class="note">' + esc(r.dola) + '</span></th><td class="n">' + fmt(r.owner) + '</td><td class="n">' + fmt(r.renter) + '</td><td class="n">' + fmt(r.total) + '</td></tr>'; }).join('') +
      '</tbody><tfoot><tr><th scope="row">' + esc(totalWord) + '</th><td class="n">' + fmt(t.owner) + '</td><td class="n">' + fmt(t.renter) + '</td><td class="n">' + fmt(t.total) + '</td></tr></tfoot></table></div></section>';
  }

  // DOLA Output 3 for a local HNA: the local study area's existing plus projected need, rentals then ownership.
  function allocationTable(cu, ku, short, st) {
    var line = function (label, a, b) { return '<tr><th scope="row">' + esc(label) + '</th><td class="n">' + fmt(a) + '</td><td class="n">' + fmt(b) + '</td><td class="n">' + fmt(a + b) + '</td></tr>'; };
    var block = function (word, key) {
      return '<tr class="dola-sub"><th scope="rowgroup" colspan="4">' + word + '</th></tr>' + TIERS.map(function (t, i) { return line(t[1], cu.rows[i][key], ku.rows[i][key]); }).join('');
    };
    return '<section class="dola-table" aria-labelledby="dola-t3-h"><h2 id="dola-t3-h">Table 3 · ' + esc(short) + '’s total, existing plus next ' + YEARS + ' years</h2>' +
      '<div class="table-scroll" role="region" aria-label="Table 3" tabindex="0"><table class="dola-num"><thead><tr><th scope="col">Income</th><th scope="col">Existing</th><th scope="col">Projected</th><th scope="col">Total</th></tr></thead><tbody>' +
      block('Rentals', 'renter') + block('Ownership', 'owner') + '</tbody><tfoot>' + line('All homes', cu.total, ku.total) + '</tfoot></table></div>' +
      '<p class="note">A local HNA shows its own study area here (DOLA guide p. 49).' + (st && st.regional ? ' ' + esc(short) + ' is inside the ' + esc(st.regional.title) + ', which allocates regional need by jobs; that allocation, not this table, is the one DOLA reads for a member that took part.' : '') + '</p></section>';
  }

  function statusHtml(st, short, o) {
    var hapLine = function () {
      return st.hapRequired ? ' A housing action plan follows by <strong>1 January 2028</strong> (C.R.S. 24-32-3705).' : st.hapRule ? ' DOLA lists the housing action plan as “' + esc(st.hapRule) + '”.' : '';
    };
    if (st.kind === 'loading') return '<p class="note">Reading DOLA\u2019s lists\u2026</p>' + lawLine(false);
    if (st.kind === 'not-government') {
      return '<p>' + esc(short) + ' is not a town government, so SB24-174’s assessment is ' + esc(o.countyName || 'the county') + '’s to do (a county’s covers its unincorporated area, C.R.S. 24-32-3703(5)(b)). <a href="#/place/' + esc(o.countyFips) + '/dola">The county’s SB24-174 view</a>.</p>';
    }
    var lead;
    if (!st.required) lead = '<p class="dola-flag dola-ok">DOLA lists ' + esc(st.name) + ' as <strong>' + esc(st.hnaRule) + '</strong> for SB24-174’s housing needs assessment, so it does not have to publish one by ' + DEADLINE + '.</p>';
    else if (st.group === 'approved') lead = '<p class="dola-flag dola-ok">Done for this cycle. DOLA approved ' + st.approved.map(function (a) { return '<a href="' + esc(a.url) + '" rel="noopener">' + esc(a.title) + '</a> on ' + esc(longDate(a.date)); }).join('; ') + '.</p>';
    else if (st.group === 'regional-partner') lead = '<p class="dola-flag dola-ok">Covered by the <a href="' + esc(st.regional.url) + '" rel="noopener">' + esc(st.regional.title) + '</a>, approved by DOLA on ' + esc(longDate(st.regional.approved)) + ', which names ' + esc(st.name) + ' as a partner.</p>';
    else if (st.group === 'regional-check') lead = '<p class="dola-flag dola-maybe">Likely covered, but check. ' + esc(st.name) + ' is in the area of the <a href="' + esc(st.regional.url) + '" rel="noopener">' + esc(st.regional.title) + '</a> (approved by DOLA ' + esc(longDate(st.regional.approved)) + '; ' + esc(st.regional.who) + '). It is exempt from its own assessment only if its governing body reviewed the regional one at a public meeting and sent comments (C.R.S. 24-32-3703(4)(a), 24-32-3704(2)).</p>';
    else lead = '<p class="dola-flag dola-due"><strong>Needs an assessment by ' + DEADLINE + '.</strong> DOLA lists ' + esc(st.name) + ' as “' + esc(st.hnaRule) + '” and its approved list has no assessment for it' + (st.asOf ? ' (copied ' + esc(longDate(st.asOf)) + ')' : '') + '. A study under DOLA review would not show here yet.</p>';
    return lead + underWay(o && o.studies, st) + lawLine(st.isCounty, hapLine());
  }

  // Where DOLA's approved list has nothing yet but the studies file holds a draft or a study under way for this
  // place (its own, not the county's), say so beside the deadline: DOLA's list shows only approved assessments.
  function underWay(sr, st) {
    if (!sr || !sr.docs || !st || st.group === 'approved' || st.group === 'regional-partner' || !st.required) return '';
    // A town's own draft, or a regional draft for its county (Mesa County's regional HNA covers Grand Junction).
    var w = sr.docs.filter(function (x) {
      return (x.d.status === 'draft' || x.d.status === 'in_progress') && (x.where === 'own' ? /hna$/.test(x.d.kind) : x.d.kind === 'regional_hna');
    });
    if (!w.length) return '';
    return '<p class="dola-flag dola-maybe">' + (w[0].d.status === 'draft' ? (w[0].where === 'own' ? 'A draft is under way: ' : 'A regional draft that covers it is under way: ') : 'An assessment is under way: ') +
      w.map(function (x) { return '<a href="' + esc(x.d.url) + '" rel="noopener">' + esc(x.d.title) + '</a>' + (x.d.checked ? ' (link checked ' + esc(longDate(x.d.checked)) + ')' : ''); }).join('; ') +
      '. It counts once DOLA approves it.</p>';
  }

  // This place's rows of the studies file (Housing-Analytics data/hna/local-studies.json): its own, tagged 'own', and
  // its county's, tagged 'county'. Statewide rows (covers '08', the QAP) are left out.
  function studiesFor(f, geoid, countyFips, src) {
    var tag = function (covers) { return covers.indexOf(geoid) > -1 ? 'own' : countyFips && covers.indexOf(countyFips) > -1 ? 'county' : null; };
    var pick = function (rows, key) { return (rows || []).map(function (d) { return { d: d, where: tag(d[key] || []) }; }).filter(function (x) { return x.where; }); };
    var m = f.meta || {};
    return { docs: pick(f.documents, 'covers'), groups: pick(f.organizations, 'serves'), asOf: m.as_of, dolaAsOf: m.sources && m.sources.dola && m.sources.dola.as_of, src: src };
  }

  var STUDY_KIND = { hna: 'Housing needs assessment', regional_hna: 'Regional housing needs assessment', housing_action_plan: 'Housing action plan',
    housing_plan: 'Housing plan', comprehensive_plan: 'Master plan', economic_study: 'Economic study' };
  var STUDY_STATUS = { final: 'Final', draft: 'Draft', in_progress: 'Under way', older: 'More than 5 years old' };
  var GROUP_ROLE = { housing_authority: 'Housing authority', nonprofit_developer: 'Nonprofit builder', builder: 'Builder', advocacy: 'Advocacy',
    services: 'Services', health_services: 'Health services', funder: 'Funder', coordination: 'Coordination', workforce: 'Workforce', unlabelled: 'Other' };
  function yearOf(d) { var y = /^(\d{4})/.exec(String(d || '')); return y ? y[1] : null; }

  // Studies, plans and housing groups on file (data/hna/local-studies.json), one fold under Where it stands. Each
  // line says what it is, whose it is, its status and year, and when its link was last opened; nothing is guessed,
  // and a place with none on file says so.
  function studiesHtml(sr, short, o) {
    if (!sr || sr.loading) return '<p class="note">Reading the studies and plans on file\u2026</p>';
    if (sr.failed) return '<p class="note">The studies and plans file did not load.</p>';
    var cn = esc(o.countyName || 'the county');
    // DOLA's housing-plans landing page stands in for a study where the file has no direct link; where the same
    // place's study is also listed with its own link (Eagle County), the landing-page line is the same study twice.
    var LANDING = /^https:\/\/(dlg|cdola)\.colorado\.gov\/housing-plans\/?$/;
    // The place part of a title, without a leading year or "City/Town of": "2025 Commerce City Housing Needs
    // Assessment" and DOLA's "Commerce City HNA, DOLA-approved 2026-02-04" are one study.
    var stem = function (t) {
      return String(t || '').split(/\s+(?:Regional|Housing|HNA)\b/)[0].trim().toLowerCase()
        .replace(/^(?:\d{4}\s+)+/, '').replace(/^(?:the\s+)?(?:city|town|county)\s+of\s+/, '').trim();
    };
    var direct = sr.docs.filter(function (x) { return !LANDING.test(x.d.url); }).map(function (x) { return stem(x.d.title); });
    var docs = sr.docs.filter(function (x) { return STUDY_KIND[x.d.kind] && !(LANDING.test(x.d.url) && direct.indexOf(stem(x.d.title)) > -1); }).sort(function (a, b) {
      return (a.where === 'own' ? 0 : 1) - (b.where === 'own' ? 0 : 1) || String(b.d.date || '').localeCompare(String(a.d.date || ''));
    });
    var whose = function (x) { return x.where === 'county' ? ' · listed for ' + cn : ''; };
    var checked = function (d) { return d.checked ? 'link checked ' + esc(longDate(d.checked)) : 'link not re-checked yet'; };
    var docLi = docs.map(function (x) {
      var d = x.d, y = yearOf(d.date);
      return '<li><a href="' + esc(d.url) + '" rel="noopener">' + esc(d.title) + '</a><span class="pl-def">' + esc(STUDY_KIND[d.kind]) + whose(x) + ' · ' +
        esc(STUDY_STATUS[d.status] || d.status) + (y ? ', ' + y : '') + (d.dola_approved ? ' · DOLA approved ' + esc(longDate(d.dola_approved)) : '') + ' · ' + checked(d) + '</span></li>';
    }).join('');
    var groups = sr.groups.slice().sort(function (a, b) {
      return (a.d.kind === 'housing_authority' ? 0 : 1) - (b.d.kind === 'housing_authority' ? 0 : 1) || (a.where === 'own' ? 0 : 1) - (b.where === 'own' ? 0 : 1) || a.d.name.localeCompare(b.d.name);
    });
    var grpLi = groups.map(function (x) {
      var g = x.d, role = g.kind === 'housing_authority' ? 'Housing authority' : GROUP_ROLE[g.role] || 'Other';
      return '<li>' + (g.url ? '<a href="' + esc(g.url) + '" rel="noopener">' + esc(g.name) + '</a>' : esc(g.name)) + '<span class="pl-def">' + esc(role) + whose(x) + '</span></li>';
    }).join('');
    var nDocs = docs.length, nGrp = groups.length;
    var take = (nDocs ? nDocs + (nDocs === 1 ? ' study or plan' : ' studies and plans') : 'No study or plan') + ' and ' + (nGrp ? nGrp + (nGrp === 1 ? ' housing group' : ' housing groups') : 'no housing group') + ' on file.';
    var body = '<div class="chart-pair"><div><h3>Studies and plans</h3>' + (docLi ? '<ul class="lp-inst">' + docLi + '</ul>' : '<p class="note">None on file for ' + esc(short) + '.</p>') + '</div>' +
      '<div><h3>Housing authorities and groups</h3>' + (grpLi ? '<ul class="lp-inst">' + grpLi + '</ul>' : '<p class="note">None on file for ' + esc(short) + '.</p>') + '</div></div>' +
      '<p class="metric-source">Source: <a href="' + esc(sr.src) + '" rel="noopener">COHO studies and groups file</a>, built ' + esc(longDate(sr.asOf)) +
      ' from DOLA’s approved list (copied ' + esc(longDate(sr.dolaAsOf)) + '), town and county pages, and the HUD and State Auditor housing authority lists. ' +
      'A study missing here may still exist; DOLA’s list shows only approved assessments.</p>';
    var Tf = global.LabTpl;
    return Tf && Tf.fold ? Tf.fold('Studies, plans and housing groups for ' + esc(short), esc(take), body, { id: 'dola-studies' })
      : '<section class="dola-studies"><h2>Studies, plans and housing groups for ' + esc(short) + '</h2><p class="note">' + esc(take) + '</p>' + body + '</section>';
  }

  // DOLA Output VI, areas at elevated risk of displacement (paul, 2 Dec 2026: "build free displacement risk").
  // DOLA, Displacement Risk Assessment Guidance v2 (31 July 2025), Table 1: four baseline indicators by census tract,
  // each set against the Colorado rate, read from data/market/displacement-baseline-tracts.json (Housing-Analytics
  // scripts/hna/build_displacement_baseline.py). Tracts are as published; a town's own line shows only figures the
  // Census publishes for the town (renters and homes built before 1970, ACS DP04), never a tract split. The member
  // site's displacement page (developer-sb174-pack) reads the same four the same way and adds the eight deeper-dive
  // indicators, mobile home parks and a draft chapter.
  // Starting category (DOLA's Table 7), from vulnerability only: DOLA's categories also turn on pressure (need against
  // supply, and signs that displacement is happening), which only the town can supply.
  var DISP = [
    ['low', 'Low-income households (80% AMI or less)', 'Low income'],
    ['rent', 'Renter households', 'Renters'],
    ['rburd', 'Renters paying 30%+ of income', 'Rent burden'],
    ['pre1970', 'Homes built before 1970', 'Pre-1970']
  ];
  var DISP_ALIAS = { '0812900': '0812910' }; // Central City: the 2020 Census tract file uses the newer place code

  function dispTracts(geoid, xwalk) {
    if (!xwalk) return [];
    if (String(geoid).length === 5) {
      return Object.keys(xwalk.tract_housing_units || {}).filter(function (t) { return t.slice(0, 5) === geoid; }).sort()
        .map(function (t) { return { tract: t, ofPlace: null, homes: xwalk.tract_housing_units[t] }; });
    }
    var p = (xwalk.places || {})[geoid] || (xwalk.places || {})[DISP_ALIAS[geoid]];
    if (!p) return [];
    var all = xwalk.tract_housing_units || {};
    return p.tracts.map(function (r) { return { tract: r.tract_geoid, ofPlace: p.housing_units ? r.housing_units / p.housing_units : 0, inTract: all[r.tract_geoid] ? r.housing_units / all[r.tract_geoid] : null, homes: r.housing_units }; })
      .sort(function (a, b) { return b.ofPlace - a.ofPlace || (a.tract < b.tract ? -1 : 1); });
  }

  function dispRate(v) { return v && v[1] ? v[0] / v[1] : null; }

  // The four for the place itself, only where the Census publishes them for it (a county also from its whole tracts).
  function dispPlace(key, profile, isCounty, rows) {
    var a = profile || {};
    if (key === 'rent' && n(a.DP04_0046E) != null && n(a.DP04_0047E) != null && a.DP04_0046E + a.DP04_0047E > 0) return n(a.DP04_0047E) / (n(a.DP04_0046E) + n(a.DP04_0047E));
    if (key === 'pre1970' && ['DP04_0023E', 'DP04_0024E', 'DP04_0025E', 'DP04_0026E', 'DP04_0001E'].every(function (k) { return n(a[k]) != null; }) && a.DP04_0001E > 0)
      return (n(a.DP04_0023E) + n(a.DP04_0024E) + n(a.DP04_0025E) + n(a.DP04_0026E)) / n(a.DP04_0001E);
    if (!isCounty) return null;
    var c = 0, u = 0;
    rows.forEach(function (r) { var v = r.v[key]; if (v && v[1]) { c += v[0]; u += v[1]; } });
    return u ? c / u : null;
  }

  function displacementCategory(hot, wide, counted) {
    var t = function (k) { return k === 1 ? '1 tract' : k + ' tracts'; };
    if (!counted) return null;
    if (hot > 0 && hot < counted) return { name: 'Concentrated', why: hot + ' of ' + t(counted) + ' sit above the Colorado rate on three or more of DOLA’s four baseline indicators while the rest do not.' };
    if (wide === counted) return { name: 'Non-concentrated', why: (counted === 1 ? 'The one tract sits' : 'All ' + t(counted) + ' sit') + ' above the Colorado rate on two or more of DOLA’s four baseline indicators' + (hot ? ' (' + hot + ' on three or more)' : '') + ', so vulnerability is spread across the place.' };
    return { name: 'Potential', why: 'Vulnerable households are present, but ' + (wide ? 'only ' + wide + ' of ' + t(counted) + ' sit' : 'no tract sits') + ' above the Colorado rate on two or more baseline indicators' + (hot ? '' : ' and none on three or more') + '.' };
  }

  // o: { geoid, profile, isCounty }, base: displacement-baseline-tracts.json, xwalk: census2020-place-tract-housing-co.json
  function displacement(o, base, xwalk) {
    if (!base || !base.tracts || !base.state || !xwalk) return null;
    var isCounty = String(o.geoid).length === 5, order = (base.meta && base.meta.order) || DISP.map(function (d) { return d[0]; });
    var list = dispTracts(o.geoid, xwalk);
    if (!list.length) return null;
    var rows = list.map(function (r) {
      var raw = base.tracts[r.tract] || [], v = {}, above = 0, known = 0;
      DISP.forEach(function (d) {
        var x = raw[order.indexOf(d[0])] || null, p = dispRate(x);
        v[d[0]] = x;
        if (p != null) { known++; if (base.state[d[0]] != null && p > base.state[d[0]]) above++; }
      });
      // An edge tract: mostly outside the town (under half its homes inside) and under 2% of the town's homes.
      var edge = !isCounty && r.ofPlace < 0.02 && !(r.inTract >= 0.5);
      return { tract: r.tract, ofPlace: r.ofPlace, homes: r.homes, v: v, above: above, known: known, edge: edge };
    });
    // Edge tracts (above) are listed but not counted toward the category. A missing
    // indicator is not a below-state one: a tract counts only when its missing values could not change whether it sits
    // above Colorado on two or more, or three or more (all four known, or already decided either way).
    rows.forEach(function (r) {
      var miss = DISP.length - r.known;
      r.decided = r.known > 0 && (r.above >= 3 || r.above + miss < 3) && (r.above >= 2 || r.above + miss < 2);
    });
    var eligible = rows.filter(function (r) { return !r.edge; });
    var counted = eligible.filter(function (r) { return r.decided; });
    var unmeasured = eligible.length - counted.length;
    var hot = counted.filter(function (r) { return r.above >= 3; }).length, wide = counted.filter(function (r) { return r.above >= 2; }).length;
    var place = {};
    DISP.forEach(function (d) { place[d[0]] = dispPlace(d[0], o.profile, isCounty, rows); });
    return { rows: rows, counted: counted.length, unmeasured: unmeasured, hot: hot, wide: wide, state: base.state, place: place, category: displacementCategory(hot, wide, counted.length) };
  }

  // A small map of the tracts, shaded by how many of the four sit above Colorado. geom: pma_tract_display_geometry.
  function dispMap(d, geom, short) {
    var want = {}, feats = [];
    d.rows.forEach(function (r) { want[r.tract] = r; });
    (geom && geom.features || []).forEach(function (f) { if (want[f.properties.GEOID]) feats.push(f); });
    if (!feats.length) return '';
    var w = 180, e = -180, s = 90, no = -90;
    var each = function (g, fn) { (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []).forEach(function (p) { p.forEach(function (ring) { ring.forEach(fn); }); }); };
    feats.forEach(function (f) { each(f.geometry, function (c) { w = Math.min(w, c[0]); e = Math.max(e, c[0]); s = Math.min(s, c[1]); no = Math.max(no, c[1]); }); });
    var k = Math.cos((s + no) / 2 * Math.PI / 180), W = 600, sc = Math.min(W / ((e - w) * k || 1), 420 / ((no - s) || 1)), H = Math.max(120, Math.round((no - s) * sc));
    var X = function (lon) { return ((lon - w) * k * sc).toFixed(1); }, Y = function (lat) { return ((no - lat) * sc).toFixed(1); };
    var path = function (g) { var out = ''; (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []).forEach(function (p) { p.forEach(function (ring) { out += 'M' + ring.map(function (c) { return X(c[0]) + ' ' + Y(c[1]); }).join('L') + 'Z'; }); }); return out; };
    var FILL = ['var(--map-0)', 'var(--map-1)', 'var(--map-2)', 'var(--map-4)', 'var(--map-5)'];
    var shapes = feats.map(function (f) {
      var r = want[f.properties.GEOID], few = r.edge;
      var lab = 'Tract ' + r.tract.slice(5) + ': ' + (r.known ? 'above Colorado on ' + r.above + ' of 4' + (r.known < 4 ? ' (' + r.known + ' published)' : '') : 'no published indicators') + (few ? ' (mostly outside ' + short + ')' : '');
      return '<path d="' + path(f.geometry) + '" fill="' + (r.known ? FILL[r.above] : 'var(--map-empty)') + '" stroke="var(--ink)" stroke-width="' + (few ? '0.6' : '1.4') + '"' + (few ? ' stroke-dasharray="3 3" fill-opacity="0.45"' : '') + '><title>' + esc(lab) + '</title></path>';
    }).join('');
    var key = '<ul class="dola-key" aria-hidden="true">' + [0, 1, 2, 3, 4].map(function (i) { return '<li><i style="background:' + FILL[i] + ';border:1px solid var(--line-strong)"></i>' + i + ' of 4</li>'; }).join('') + '</ul>';
    return '<figure class="dola-disp-map">' + key + '<svg viewBox="0 0 ' + Math.round((e - w) * k * sc) + ' ' + H + '" role="img" aria-label="Census tracts of ' + esc(short) + ', shaded by how many of DOLA’s four baseline indicators sit above the Colorado rate">' + shapes + '</svg>' +
      '<figcaption class="note">Census tracts (2020), shaded by how many of the four sit above the Colorado rate. A dashed tract lies mostly outside ' + esc(short) + ' and holds under 2% of its homes.</figcaption></figure>';
  }

  function displacementHtml(d, short, o, geom) {
    var pctTxt1 = function (x) { return x == null ? '—' : (x * 100).toFixed(1) + '%'; };
    var head = '<section class="dola-disp" aria-labelledby="dola-disp-h"><h2 id="dola-disp-h">Output VI · Areas at elevated risk of displacement</h2>';
    if (!d) return head + '<p class="note">' + (o.dispLoading ? 'Reading the tract files…' : 'No census tracts on file for ' + esc(short) + ', so the tract check is not drawn.') + '</p></section>';
    var cat = d.category;
    var placeRows = DISP.map(function (x) {
      var v = d.place[x[0]], st = d.state[x[0]];
      return '<tr><th scope="row">' + x[1] + '</th><td class="n">' + (v == null ? '<span class="note">tracts only</span>' : (v > st ? '<strong>' + pctTxt1(v) + '</strong>' : pctTxt1(v))) + '</td><td class="n">' + pctTxt1(st) + '</td></tr>';
    }).join('');
    var tractRows = d.rows.map(function (r) {
      var few = r.edge;
      return '<tr' + (few ? ' class="dola-few"' : '') + '><th scope="row">' + r.tract.slice(5) + '</th>' + DISP.map(function (x) {
        var p = dispRate(r.v[x[0]]), up = p != null && p > d.state[x[0]];
        return '<td class="n' + (up ? ' dola-up' : '') + '">' + pctTxt1(p) + (up ? '<span class="visually-hidden"> (above Colorado)</span>' : '') + '</td>';
      }).join('') + '<td class="n">' + (r.known === 0 ? '<span class="note">No data</span>' : r.above + ' of 4' + (r.known < 4 ? ' <span class="note">(' + r.known + ' published)</span>' : '')) + '</td><td class="n">' + (r.ofPlace == null ? fmt(r.homes) : Math.round(r.ofPlace * 100) + '%') + '</td></tr>';
    }).join('');
    return head +
      '<p class="chapter-finding" data-role="dola-disp-finding">' + (cat ? esc(short) + ': <strong>' + cat.name + '</strong>, as a starting point. ' + esc(cat.why) : d.unmeasured ? 'The Census and HUD publish too few of the four indicators for ' + esc(short) + '’s tracts to set a starting category.' : 'No tract here holds enough of ' + esc(short) + '’s homes to count.') + '</p>' +
      '<p>DOLA asks each assessment to find the neighbourhoods where residents are most exposed to being pushed out. Its guide starts with four indicators for each census tract, set against Colorado. DOLA’s categories also depend on pressure: rents and prices rising faster than incomes, sales and evictions. Only the town can supply that, so this is where its assessment starts, not where it ends.</p>' +
      '<div class="dola-two"><div><h3>' + esc(short) + ' against Colorado</h3><table class="dola-num"><thead><tr><th scope="col">Indicator</th><th scope="col">' + esc(short) + '</th><th scope="col">Colorado</th></tr></thead><tbody>' + placeRows + '</tbody></table>' +
      (o.isCounty ? '' : '<p class="note">A town line shows only figures the Census publishes for the town itself. HUD publishes no town table for the two CHAS rows, so those are read by tract.</p>') + '</div>' +
      '<div>' + dispMap(d, geom, short) + '</div></div>' +
      '<h3>Each tract</h3><div class="table-scroll" role="region" aria-label="Displacement indicators by tract" tabindex="0"><table class="dola-num"><thead><tr><th scope="col">Tract</th>' +
      DISP.map(function (x) { return '<th scope="col">' + x[2] + '</th>'; }).join('') + '<th scope="col">Above Colorado</th><th scope="col">' + (o.isCounty ? 'Homes' : 'Share of homes') + '</th></tr></thead><tbody>' + tractRows + '</tbody></table></div>' +
      '<p class="note">Shaded, bold figures sit above the Colorado rate. ' + (o.isCounty ? '' : 'Tracts lying mostly outside ' + esc(short) + ' and holding under 2% of its homes are listed but not counted. ') + (d.unmeasured ? (d.unmeasured === 1 ? 'One tract has' : d.unmeasured + ' tracts have') + ' too few published indicators to place and ' + (d.unmeasured === 1 ? 'is' : 'are') + ' listed but not counted; a missing figure is not read as below Colorado. ' : '') + 'Starting category, from DOLA’s Table 7: Concentrated when some tracts sit above Colorado on three or more of the four and others do not; Non-concentrated when every tract sits above on two or more; Potential otherwise.</p>' +
      '<p class="metric-source">Method: <a href="' + SRC.displacement + '" rel="noopener">DOLA, Displacement Risk Assessment Guidance v2</a>, 31 July 2025, Tables 1 and 7. Low income and renters paying 30%+: <a href="' + SRC.chas + '" rel="noopener">HUD CHAS 2019–2023</a> by tract. Renters: ACS 2020–2024 B25003. Homes built before 1970: <a href="https://data.census.gov/table/ACSDT5Y2024.B25034" rel="noopener">ACS 2020–2024 B25034</a>. Tract homes: 2020 Census. Members also see the eight deeper-dive indicators, mobile home parks by tract and a draft chapter.</p></section>';
  }

  // The filing kit (paul, 2 Dec 2026: "build the filing kit"; the forms are free "but require the user to request
  // them"). The State check covers the counting; the rest of a filing comes as a kit a town asks for. The form posts to
  // the member site's one open address (coho-backend src/kit-request.mjs), which keeps the request for the team and puts
  // it in paul's daily email. If it can't (the address not opened yet, offline), the visitor gets an email to
  // the site's info@ mailbox with the request written out instead. The draft lives here, not in the page, so a redraw
  // while files load keeps what was typed.
  var KIT_TO = ['info', 'cohoanalytics.com'].join('@'); // assembled here so address-harvesting bots don't find it
  var KIT_PARTS = [
    ['displacement', 'Displacement risk detail', 'eight more indicators, mobile home parks and a draft Output VI chapter'],
    ['resources', 'Water and local resource forms', 'the questions for Outputs VII and VIII and local funds, for staff to fill in'],
    ['community', 'Community input kit', 'a short resident survey, an employer survey and a meeting outline'],
    ['pipeline', 'Planned homes list', 'a fill-in list of homes approved, under review or being built'],
    ['tables', 'DOLA-layout tables', 'Tables 1 to 4 above, in DOLA’s order, ready to paste'],
    ['resolution', 'Sample resolution', 'the governing body’s acceptance, a draft for the town attorney']
  ];
  var KIT_ROLES = ['Town staff', 'Elected official', 'Consultant', 'Housing authority', 'Other'];
  var kit = {};
  function kitState(geoid, short) {
    if (!kit[geoid]) kit[geoid] = { name: '', town: short, role: 'Town staff', email: '', note: '', parts: KIT_PARTS.map(function (k) { return k[0]; }), opened: Date.now(), sent: null, msg: '', busy: false };
    return kit[geoid];
  }
  function kitBody(k, geoid) {
    return 'Filing kit request\n\nName: ' + k.name + '\nTown or county: ' + k.town + (geoid ? ' (' + geoid + ')' : '') + '\nRole: ' + k.role + '\nEmail: ' + k.email +
      '\nParts: ' + KIT_PARTS.filter(function (p) { return k.parts.indexOf(p[0]) !== -1; }).map(function (p) { return p[1]; }).join(', ') + (k.note ? '\nNote: ' + k.note : '') + '\n';
  }
  function kitMailto(k, geoid) {
    return 'mailto:' + KIT_TO + '?subject=' + encodeURIComponent('Filing kit request: ' + k.town) + '&body=' + encodeURIComponent(kitBody(k, geoid));
  }
  function kitHtml(o, short) {
    var g = o.geoid, k = kitState(g, short), id = function (f) { return 'kit-' + f + '-' + g; };
    var head = '<section class="dola-kit" aria-labelledby="dola-kit-h"><h2 id="dola-kit-h">Request the filing kit</h2>';
    if (k.sent) return head + '<p class="dola-flag dola-ok" role="status"><strong>Request received' + (k.sent.ref ? ' (ref ' + esc(k.sent.ref) + ')' : '') + '.</strong> We will email ' + esc(k.email) + ' to set up a short call, then send the kit.</p></section>';
    return head +
      '<p>This chapter does the counting DOLA asks for. The rest of a filing comes as a free kit: we send it by email after a short call. ' + esc(short) + '’s council or board still accepts the assessment and sends it to DOLA; the kit includes a sample resolution for that.</p>' +
      '<form class="dola-kit-form" data-action="dola-kit" data-geoid="' + esc(g) + '" novalidate>' +
      '<div class="dola-kit-grid">' +
      '<label for="' + id('name') + '">Your name<input id="' + id('name') + '" name="name" autocomplete="name" required value="' + esc(k.name) + '"></label>' +
      '<label for="' + id('town') + '">Town or county<input id="' + id('town') + '" name="town" required value="' + esc(k.town) + '"></label>' +
      '<label for="' + id('role') + '">Your role<select id="' + id('role') + '" name="role">' + KIT_ROLES.map(function (r) { return '<option' + (r === k.role ? ' selected' : '') + '>' + r + '</option>'; }).join('') + '</select></label>' +
      '<label for="' + id('email') + '">Work email<input id="' + id('email') + '" name="email" type="email" autocomplete="email" required value="' + esc(k.email) + '"></label>' +
      '</div><fieldset><legend>Which parts?</legend><ul class="dola-kit-parts">' + KIT_PARTS.map(function (p) {
        return '<li><label><input type="checkbox" name="parts" value="' + p[0] + '"' + (k.parts.indexOf(p[0]) !== -1 ? ' checked' : '') + '> <span><strong>' + p[1] + '</strong>: ' + p[2] + '</span></label></li>';
      }).join('') + '</ul></fieldset>' +
      '<label for="' + id('note') + '">Anything we should know (optional)<textarea id="' + id('note') + '" name="note" rows="2" maxlength="500">' + esc(k.note) + '</textarea></label>' +
      '<div class="dola-kit-hp" aria-hidden="true"><label>Leave this empty<input name="website" tabindex="-1" autocomplete="off"></label></div>' +
      '<div class="actions"><button type="submit"' + (k.busy ? ' disabled' : '') + '>' + (k.busy ? 'Sending…' : 'Request the kit') + '</button></div>' +
      '<p class="dola-kit-msg" role="status" aria-live="polite">' + k.msg + '</p>' +
      '<p class="note">We use your email only to send the kit and follow up. It is not shared or published.</p></form></section>';
  }
  function kitProblem(k) {
    if (!k.name.trim()) return 'Please add your name.';
    if (!k.town.trim()) return 'Please add the town or county.';
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(k.email.trim())) return 'Please add a work email we can reply to.';
    if (!k.parts.length) return 'Please tick at least one part of the kit.';
    return '';
  }
  function kitRedraw() { if (global.LabShell && global.LabShell.render) global.LabShell.render(); }
  if (global.document && global.document.addEventListener) {
    var kitRead = function (form) {
      var g = form.getAttribute('data-geoid'), k = kit[g];
      if (!k) return null;
      ['name', 'town', 'role', 'email', 'note'].forEach(function (f) { var el = form.elements[f]; if (el) k[f] = String(el.value || ''); });
      k.parts = Array.prototype.filter.call(form.querySelectorAll('input[name="parts"]'), function (c) { return c.checked; }).map(function (c) { return c.value; });
      return { g: g, k: k };
    };
    global.document.addEventListener('input', function (ev) { var f = ev.target.closest && ev.target.closest('form[data-action="dola-kit"]'); if (f) kitRead(f); });
    global.document.addEventListener('change', function (ev) { var f = ev.target.closest && ev.target.closest('form[data-action="dola-kit"]'); if (f) kitRead(f); });
    global.document.addEventListener('submit', function (ev) {
      var form = ev.target.closest && ev.target.closest('form[data-action="dola-kit"]');
      if (!form) return;
      ev.preventDefault();
      var r = kitRead(form);
      if (!r || r.k.busy) return;
      var k = r.k, bad = kitProblem(k), hp = form.elements.website ? form.elements.website.value : '';
      if (bad) { k.msg = esc(bad); kitRedraw(); return; }
      k.busy = true; k.msg = ''; kitRedraw();
      var fail = function (why) {
        k.busy = false;
        k.msg = esc(why || 'The request could not be sent from here.') + ' <a href="' + esc(kitMailto(k, r.g)) + '">Email it to ' + KIT_TO + '</a> instead (the message is written for you).';
        kitRedraw();
      };
      if (typeof global.fetch !== 'function') return fail();
      global.fetch(MEMBER + 'api/kit-request', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, credentials: 'omit',
        body: JSON.stringify({ name: k.name, town: k.town, geoid: r.g, role: k.role, email: k.email, parts: k.parts, note: k.note, website: hp, opened: k.opened }) })
        .then(function (res) { return res.json().catch(function () { return {}; }).then(function (j) { return { ok: res.ok, j: j }; }); })
        .then(function (x) { if (x.ok && x.j && x.j.ok) { k.busy = false; k.sent = { ref: x.j.ref || '' }; kitRedraw(); } else fail(x.j && x.j.error); })
        .catch(function () { fail(); });
    });
  }

  // The status lead as plain text, for the free summary's files (jsPDF text and workbook cells, never HTML). One pass
  // drops every character from a '<' to its '>', so no '<' can survive (CodeQL on HA #3144 flagged a regex strip).
  function statusText(st, short, o) {
    var h = statusHtml(st, short, o), out = '', inTag = false;
    for (var i = 0; i < h.length; i++) {
      var ch = h.charAt(i);
      if (ch === '<') { inTag = true; out += ' '; } else if (ch === '>' && inTag) inTag = false; else if (!inTag) out += ch;
    }
    return out.split('&amp;').join('&').replace(/\s+/g, ' ').replace(/ ([.,;:])/g, '$1').trim();
  }

  // SDO's forecast path for a county, from data/hna/sdo-household-check.json: its last count, the first forecast year
  // and the end year, so a page shows a falling forecast as one path with its seam, never as a measurement (paul
  // 18 Dec 2026: "I don't like the drop prediction as factual"). Null when the county or a year is missing.
  function forecastPath(rec, from, to) {
    var h = rec && rec.households;
    if (!h || !h.years || !h.values || n(h.last_estimate_year) == null) return null;
    var at = function (y) { var i = h.years.indexOf(y); return i === -1 ? null : n(h.values[i]); };
    var le = h.last_estimate_year, counted = at(le), first = at(from), end = at(to);
    if (counted == null || first == null || end == null) return null;
    return { lastEstimateYear: le, counted: counted, from: from, first: first, to: to, end: end, change: end - first, fromCount: end - counted, jump: first - counted };
  }
  // How far two in three past trend forecasts for Colorado counties this size missed, years out
  // (data/hna/forecast-error.json, SDO estimates 1970-2025). Null when the file or the size class is missing.
  function forecastMiss(fe, population, yearsOut) {
    if (!fe || !fe.errorPct || !fe.sizeClasses || n(population) == null || !(yearsOut >= 1)) return null;
    var k = fe.sizeClasses.map(function (sc) { return population >= sc.min && (sc.max == null || population < sc.max); }).indexOf(true);
    var row = k === -1 ? null : fe.errorPct[k], e = row ? n(row[Math.min(row.length, yearsOut) - 1]) : null;
    return e == null ? null : { pct: e, yearsOut: yearsOut, share: fe.percentile != null ? fe.percentile : 2 / 3 };
  }

  // Low count checks (paul 30 Dec 2026, "use the low count labels"; COHO low count check, 30 Dec 2026): lines beside the
  // 10-year count where it may read rough or low. They never change the count. o: { isCounty, households (ACS
  // 2020-2024), total, shortToday, jobs (LODES jobs located here), seasonal (share of homes held for seasonal use, ACS
  // B25004), incommuters25 (workforce-need move_closer_25), chfa { area, avg, from, to } (CHFA survey vacancy, average of
  // its quarters), zori { yoy, month } }. Rules, tested on all 279 places with a count:
  // - small: a town under 1,000 households (the 26 Dec backtest found small towns' counts rough).
  // - old: today's shortage at or below 2% of households while CHFA's area vacancy averaged under 4%, or asking rents
  //   rose 4% or more in a year: the shortage starts from DOLA's 2024 survey and may not show the market since.
  // - left: at least 2 jobs per household (about the 90th percentile of towns) with 30% or more seasonal homes or
  //   in-commuter homes (quarter what-if) above the count; or both of those two. Resort when the seasonal share is met.
  var LOW = { smallHouseholds: 1000, oldShare: 0.02, oldVacancy: 4, oldRent: 4, jobsPerHousehold: 2, minJobs: 500, seasonal: 0.3 };
  function lowCountChecks(o) {
    var out = [];
    if (!o || n(o.total) == null) return out;
    var hh = n(o.households), st = n(o.shortToday), total = n(o.total);
    if (!o.isCounty && hh > 0 && hh < LOW.smallHouseholds) out.push({ kind: 'small', households: hh });
    var vac = o.chfa && n(o.chfa.avg) != null && o.chfa.avg < LOW.oldVacancy ? o.chfa : null;
    var rent = o.zori && n(o.zori.yoy) != null && o.zori.yoy >= LOW.oldRent ? o.zori : null;
    if (st != null && hh > 0 && st <= LOW.oldShare * hh && (vac || rent)) out.push({ kind: 'old', shortToday: st, share: st / hh, chfa: vac, zori: rent });
    var jobs = n(o.jobs), jph = jobs > 0 && hh > 0 ? jobs / hh : null;
    var seas = n(o.seasonal) != null && o.seasonal >= LOW.seasonal, inc = n(o.incommuters25) != null && o.incommuters25 >= total;
    if ((jph != null && jph >= LOW.jobsPerHousehold && jobs >= LOW.minJobs && (seas || inc)) || (seas && inc))
      out.push({ kind: 'left', resort: seas, jobs: jobs, households: hh, perHousehold: jph, seasonal: seas ? o.seasonal : null, incommuters25: inc ? o.incommuters25 : null });
    return out;
  }

  var api = { lowCountChecks: lowCountChecks, LOW: LOW, forecastPath: forecastPath, forecastMiss: forecastMiss, studiesFor: studiesFor, studiesHtml: studiesHtml, underWay: underWay, AS_OF: AS_OF, statusText: statusText, TIERS: TIERS, REGIONAL: REGIONAL, status: status, catchUp: catchUp, keepUp: keepUp, tenYear: tenYear, strainLift: strainLift, GROWTH_RANGE: GROWTH_RANGE, moverSplit: moverSplit, paceCheck: paceCheck, carryShort: carryShort, carryCheck: carryCheck, jobsBeside: jobsBeside, JOLTS_CO: JOLTS_CO, rentLimitsEnding: rentLimitsEnding, accessible: accessible, checklist: checklist, chapter: chapter, roundTo: roundTo, DISP: DISP, displacement: displacement, displacementCategory: displacementCategory, KIT_PARTS: KIT_PARTS, kitBody: kitBody, kitProblem: kitProblem };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.LabHnaDola = api;
})(typeof window !== 'undefined' ? window : this);
