/**
 * hna-narratives.js
 * Responsibility: Narrative text builders and copy generation.
 * Dependencies: window.HNAUtils, window.HNAState, window.PlaceChas (optional)
 * Exposes: window.HNANarratives
 *
 * F215 — Executive-summary narrative built from values already in the
 * loaded profile, CHAS, and ranking-index. Template-driven, not
 * free-form: variables flow from data, and the phrasing is a small
 * library of sentence pieces so every jurisdiction reads consistently
 * and stays data-correct on the next CHAS/ACS refresh.
 *
 * Style (29 Nov 2026): plain findings in the manner of the Colorado
 * Housing Needs Assessment (DOLA, Nov 2026). See "Writing style" below.
 */
(function () {
  'use strict';

  // ── Comparator constants ─────────────────────────────────────────
  // Colorado renter burden, one anchor per source AND per ACS period, so a
  // local figure is only ever compared with a state figure built the same
  // way (DP04_0141PE + DP04_0142PE: renters paying 30% or more of income,
  // the basis the score card and ranking index use).
  //   ACS 5-year 2020-2024: B25070 rows 007-010 over renter households with
  //     a computed ratio. Census Reporter acs2024_5yr, checked 2026-10-20:
  //     404,262 / 764,414 = 52.89%.
  //   ACS 1-year 2025: DP04_0141PE 9.8 + DP04_0142PE 41.9 = 51.7%
  //     (data/hna/summary/08.json, Census API acs/acs1/profile 2025).
  //   CHAS: HUD CHAS 2019-2023 state row
  //     (data/hna/chas_affordability_gap.json.state.summary).
  // Mesa County's figure is the 2025 1-year (56.7%). Against the 2020-2024
  // state figure it read "in line"; against the 2025 1-year state figure it
  // is 5.0 points higher (evening practitioner QA, 3 Nov 2026).
  var CO_RENTER_CB30_ACS_BY_PERIOD = {
    'acs5:2024': { co: 52.9, label: 'ACS 5-year 2020\u20132024' },
    'acs1:2025': { co: 51.7, label: 'ACS 1-year 2025' },
  };
  // Both CHAS anchors are the state summary in chas_affordability_gap.json
  // (pct_renter_cb30 0.4753, pct_renter_cb50 0.2356), rounded; pinned by
  // test/hna-like-for-like-comparisons.test.js so a refresh cannot leave them behind.
  var CO_RENTER_CB30_CHAS = 47.5;  // %
  var CO_RENTER_CB50      = 23.6;  // % (CHAS; the severe share is CHAS only)
  var CHAS_LABEL = 'HUD CHAS 2019\u20132023';

  // The state anchor and source label for whichever source supplied
  // ctx.renterCb30. An ACS figure from a period with no matching state
  // anchor gets no comparison (co: null) rather than one across periods.
  function _cb30Basis(ctx) {
    if (!ctx.renterCb30FromRanking) return { co: CO_RENTER_CB30_CHAS, label: CHAS_LABEL };
    var hit = CO_RENTER_CB30_ACS_BY_PERIOD[ctx.acsPeriod];
    return hit ? { co: hit.co, label: hit.label } : { co: null, label: _acsPeriodLabel(ctx.acsSeries, ctx.acsYear) };
  }
  function _acsPeriodLabel(series, year) {
    var y = Number(year);
    if (!Number.isFinite(y)) return 'ACS (period not recorded)';
    return series === 'acs1' ? 'ACS 1-year ' + y : 'ACS 5-year ' + (y - 4) + '\u2013' + y;
  }

  // ── Light HTML escape ─────────────────────────────────────────────
  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function _fmtMoney(n) {
    if (n == null || !isFinite(n)) return null;
    return '$' + Math.round(n).toLocaleString('en-US');
  }
  function _fmtInt(n) {
    if (n == null || !isFinite(n)) return null;
    return Math.round(n).toLocaleString('en-US');
  }
  function _fmtPct(n, digits) {
    if (n == null || !isFinite(n)) return null;
    return n.toFixed(digits != null ? digits : 1) + '%';
  }
  function _incomeNeededForHomeValue(value) {
    if (window.HNAOwnershipNeed && typeof window.HNAOwnershipNeed.incomeNeededForHomeValue === 'function') {
      return window.HNAOwnershipNeed.incomeNeededForHomeValue(value);
    }
    return null;
  }

  // ── Data assembly ─────────────────────────────────────────────────
  // Pulls every field the four paragraphs need from the already-loaded
  // profile + CHAS + (optional) ranking-index. Returns null when there's
  // not enough data to build anything useful.
  function _gatherContext(profile, label) {
    if (!profile) return null;
    var safeNum = window.HNAUtils && window.HNAUtils.safeNum
      ? window.HNAUtils.safeNum
      : function (v) { var n = Number(v); return Number.isFinite(n) ? n : null; };

    var homeInfo = window.HNAUtils && window.HNAUtils.homeValueInfo
      ? window.HNAUtils.homeValueInfo(profile)
      : { value: null, sourceText: 'home-value cascade unavailable', suppressIncomeToOwn: false };

    var ctx = {
      label: label || profile.NAME || 'this jurisdiction',
      geoType: profile._geoType || null,
      geoid: profile._geoid || null,
      // Which ACS period the profile holds: 33 geographies carry the 2025
      // 1-year, the rest the 2020-2024 5-year (build_hna_data.py).
      acsSeries: profile._acsSeries || null,
      acsYear: profile._acsYear != null ? profile._acsYear : null,
      acsPeriod: (profile._acsSeries && profile._acsYear != null) ? profile._acsSeries + ':' + profile._acsYear : null,
      // ACS core
      pop: safeNum(profile.DP05_0001E),
      medianRent: safeNum(profile.DP04_0134E),
      medianHomeVal: homeInfo.value,
      medianHomeValueInfo: homeInfo,
      medianIncome: safeNum(profile.DP03_0062E),
      avgHhSize: safeNum(profile.DP02_0016E),
      pctRenter: safeNum(profile.DP04_0047PE),
      pctSfDetached: null,
      pctMultifamily: null,
    };

    // Structure-type share — DP04_0007E (SF det) / sum of structure units
    var sfDet = safeNum(profile.DP04_0007E) || 0;
    var sfAtt = safeNum(profile.DP04_0008E) || 0;
    var u5to9 = safeNum(profile.DP04_0011E) || 0;
    var u10to19 = safeNum(profile.DP04_0012E) || 0;
    var u20plus = safeNum(profile.DP04_0013E) || 0;
    var structTotal = sfDet + sfAtt + (safeNum(profile.DP04_0009E) || 0)
                    + (safeNum(profile.DP04_0010E) || 0)
                    + u5to9 + u10to19 + u20plus
                    + (safeNum(profile.DP04_0014E) || 0);
    if (structTotal > 0) {
      ctx.pctSfDetached = +((sfDet / structTotal) * 100).toFixed(1);
      ctx.pctMultifamily = +(((u5to9 + u10to19 + u20plus) / structTotal) * 100).toFixed(1);
    }

    // CHAS — pull renter cb30 + cb50 from place-CHAS (preferred for
    // place/cdp) or county-CHAS fallback. Same priority chain the
    // burden charts use.
    var renterCb30 = null, renterCb50 = null, ownerCb30 = null;
    var ami30Total = null, ami30Burdened = null;  // for "deep-need" framing
    var ami30Share = null; // the file's own share, as the page shows it
    var isPlace = ctx.geoType === 'place' || ctx.geoType === 'cdp';
    var contextCounty = null;
    // F222 — track whether burden figures came from place-CHAS (true) or
    // were silently sourced from the parent county (false). null for
    // counties (the selected geog IS the county; not a fallback). Drives
    // the disclosure note in _renderDisclosure() below.
    var chasSourceIsPlace = null;
    var chasFallbackCountyName = null;

    try {
      var state = window.HNAState && window.HNAState.state;
      contextCounty = (state && state.contextCounty) || null;

      if (isPlace && window.PlaceChas && typeof window.PlaceChas.lookup === 'function') {
        var place = window.PlaceChas.lookup(ctx.geoid);
        if (place && place.summary) {
          if (place.summary.renter_cb30_share != null) renterCb30 = +place.summary.renter_cb30_share * 100;
          if (place.summary.renter_cb50_share != null) renterCb50 = +place.summary.renter_cb50_share * 100;
          if (place.summary.owner_cb30_share  != null) ownerCb30  = +place.summary.owner_cb30_share  * 100;
          if (renterCb30 != null) chasSourceIsPlace = true; // F222
        }
        // Deep-need: <=30% AMI tier burden share
        var rba = place && place.renter_hh_by_ami;
        if (rba && rba.lte30) {
          ami30Total = +rba.lte30.total || null;
          var cb30Field = rba.lte30.cost_burdened_30pct != null
            ? rba.lte30.cost_burdened_30pct
            : rba.lte30.cost_burdened;
          ami30Burdened = +cb30Field || null;
          ami30Share = rba.lte30.pct_cost_burdened_30;
        }
      }

      // County fallback
      if (renterCb30 == null) {
        var chas = state && state.chasData;
        var fips = (ctx.geoid && ctx.geoid.length === 5)
          ? ctx.geoid
          : contextCounty;
        var countyRec = chas && fips ? (chas.counties || {})[fips] : null;
        if (countyRec && countyRec.summary) {
          if (countyRec.summary.pct_renter_cb30 != null) renterCb30 = +countyRec.summary.pct_renter_cb30 * 100;
          if (countyRec.summary.pct_renter_cb50 != null) renterCb50 = +countyRec.summary.pct_renter_cb50 * 100;
          if (countyRec.summary.pct_owner_cb30  != null) ownerCb30  = +countyRec.summary.pct_owner_cb30  * 100;
          // F222 — record the fallback. Only flag for a real fallback
          // (place was the selected geog, county data filled the gap);
          // for a county-selected geog, chasSourceIsPlace stays null.
          if (renterCb30 != null && isPlace) {
            chasSourceIsPlace = false;
            try {
              var countyEntry = _rankingEntryFor(fips);
              if (countyEntry && countyEntry.name) chasFallbackCountyName = countyEntry.name;
            } catch (_) { /* best-effort */ }
          }
        }
        var crba = countyRec && countyRec.renter_hh_by_ami;
        if (crba && crba.lte30 && ami30Total == null) {
          ami30Total = +crba.lte30.total || null;
          var cb30FieldC = crba.lte30.cost_burdened_30pct != null
            ? crba.lte30.cost_burdened_30pct
            : crba.lte30.cost_burdened;
          ami30Burdened = +cb30FieldC || null;
        }
      }
    } catch (_) { /* CHAS optional */ }

    ctx.renterCb30 = renterCb30;
    ctx.renterCb50 = renterCb50;
    // The page's own severe-burden card is Census B25070 (newer, a different
    // survey); the narrative's CHAS share is quoted next to it so a reader who
    // sees both numbers knows why they differ.
    try {
      var bcSevere = window.HNAUtils && window.HNAUtils.rentBurdenCounts ? window.HNAUtils.rentBurdenCounts(profile) : null;
      ctx.acsSeverePct = bcSevere && bcSevere.atLeast50Pct != null && Number.isFinite(+bcSevere.atLeast50Pct) ? +bcSevere.atLeast50Pct : null;
      ctx.acsSevereHouseholds = bcSevere && bcSevere.atLeast50Households != null ? bcSevere.atLeast50Households : null;
      ctx.acsSevereLabel = bcSevere && window.HNAUtils.acsSeriesText ? 'ACS ' + window.HNAUtils.acsSeriesText(bcSevere.series, bcSevere.year) : null;
    } catch (_) { ctx.acsSeverePct = null; }
    ctx.ownerCb30  = ownerCb30;
    // The file's own share first, as the page's burden panel shows it: recomputing from rounded apportioned counts
    // can differ for a small town (Haswell: 1.2 of 1.9 households reads 63%; the file and the page say 60%).
    ctx.ami30BurdenPct = (ami30Share != null && Number.isFinite(+ami30Share) && ami30Burdened)
      ? +((+ami30Share) * 100).toFixed(1)
      : (ami30Total && ami30Burdened && ami30Total > 0)
        ? +((ami30Burdened / ami30Total) * 100).toFixed(1)
        : null;
    ctx.chasSourceIsPlace = chasSourceIsPlace;        // F222
    ctx.chasFallbackCountyName = chasFallbackCountyName; // F222
    // Renter burden counts (B25070) for naming the base of the ACS renter share (Codex CX-55).
    ctx.burdenComputed = bcSevere && bcSevere.computedHouseholds != null ? bcSevere.computedHouseholds : null;
    ctx.burdenAtLeast30Pct = bcSevere && bcSevere.atLeast30Pct != null ? +bcSevere.atLeast30Pct : null;
    ctx.burdenAll = bcSevere ? safeNum(profile.B25070_001E) : null;
    // Median renter household income and its 90% margin (B25119), when the file has loaded.
    ctx.tenureLoaded = !!_tenureCache;
    var ten = _tenureCache && _tenureCache.geos && ctx.geoid ? _tenureCache.geos[ctx.geoid] : null;
    ctx.renterIncome = ten && ten.renter > 0 ? +ten.renter : null;
    ctx.renterIncomeMoe = ten && ten.renter_moe > 0 ? +ten.renter_moe : 0;
    ctx.tenureVintage = _tenureCache && _tenureCache.meta && _tenureCache.meta.vintage ? String(_tenureCache.meta.vintage) : '2020-2024';

    // FHFA HPI 10-yr change + 20-yr projection from the ranking-index cache
    ctx.hpiChange10y = null;
    ctx.pop20yr = null;
    ctx.containingCountyName = null;
    try {
      var entry = _rankingEntryFor(ctx.geoid);
      if (entry && entry.metrics) {
        if (entry.metrics.population_projection_20yr != null) ctx.pop20yr = +entry.metrics.population_projection_20yr;
        if (entry.metrics.fhfa_hpi_change_10y != null)        ctx.hpiChange10y = +entry.metrics.fhfa_hpi_change_10y;
        if (entry.containingCounty)                            ctx.containingCountyFips = entry.containingCounty;
        // The overall renter burden is the figure the page's score cards and
        // county table show (ranking index: ACS gross rent as a share of
        // income, the same source and vintage as the Colorado and U.S.
        // comparators). Place CHAS is apportioned from 2019-2023 tracts and
        // gave Glenwood Springs 42.1% here against 47.6% on the same page.
        // CHAS still supplies severe burden and the income tiers.
        var pcb = entry.metrics.pct_cost_burdened;
        if (typeof pcb === 'number' && Number.isFinite(pcb) && pcb >= 0 && pcb <= 100) {
          ctx.renterCb30 = pcb;
          ctx.renterCb30FromRanking = true;
        }
      }
      if (ctx.containingCountyFips) {
        var countyEntry = _rankingEntryFor(ctx.containingCountyFips);
        if (countyEntry && countyEntry.name) ctx.containingCountyName = countyEntry.name;
        if (countyEntry && countyEntry.metrics && ctx.hpiChange10y == null
            && countyEntry.metrics.fhfa_hpi_change_10y != null) {
          ctx.hpiChange10y = +countyEntry.metrics.fhfa_hpi_change_10y;
        }
      }
    } catch (_) { /* ranking-index optional */ }

    return ctx;
  }

  // ── Ranking-index cache ──────────────────────────────────────────
  // Same pattern as F210 (hna-export.js): eagerly fetch ranking-index
  // at module init, cache as geoid→entry. Two-second window is plenty
  // since users have to pick a jurisdiction before the narrative runs.
  var _rankingCache = null;
  var _rankingPromise = null;
  function _loadRanking() {
    if (_rankingCache || _rankingPromise) return _rankingPromise;
    var _fetcher = (typeof window.safeFetchJSON === 'function')
      ? window.safeFetchJSON
      : function (u) { return fetch(u, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }); };
    _rankingPromise = _fetcher('data/hna/ranking-index.json', { cache: 'no-store' })
      .then(function (j) {
        if (!j) return null;
        var rows = Array.isArray(j.rankings) ? j.rankings
                  : (j.rankings && typeof j.rankings === 'object' ? Object.values(j.rankings) : []);
        var map = Object.create(null);
        for (var i = 0; i < rows.length; i++) {
          var r = rows[i]; if (r && r.geoid) map[r.geoid] = r;
        }
        _rankingCache = map;
        return map;
      })
      .catch(function () { return null; });
    return _rankingPromise;
  }
  function _rankingEntryFor(geoid) {
    if (!geoid) return null;
    if (window.HNARanking && window.HNARanking._get) {
      var st = window.HNARanking._get();
      if (st && st.allEntries) {
        for (var i = 0; i < st.allEntries.length; i++) {
          if (st.allEntries[i].geoid === geoid) return st.allEntries[i];
        }
      }
    }
    return _rankingCache ? _rankingCache[geoid] : null;
  }
  try { _loadRanking(); } catch (_) { /* non-fatal */ }

  // ── Median income by tenure (Census B25119, data/hna/tenure-income.json) ──
  // Rent is set against what renters earn, never the all-household median,
  // which counts owners (audit CP-J02, paul 17 Dec 2026, decision 3).
  var _tenureCache = null;
  var _tenurePromise = null;
  function _loadTenure() {
    if (_tenureCache || _tenurePromise) return _tenurePromise;
    var _fetcher = (typeof window.safeFetchJSON === 'function')
      ? window.safeFetchJSON
      : function (u) { return fetch(u, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }); };
    _tenurePromise = _fetcher('data/hna/tenure-income.json', { cache: 'no-store' })
      .then(function (j) {
        _tenureCache = j && j.geos && typeof j.geos === 'object' ? j : { geos: {}, meta: {} };
        return _tenureCache;
      })
      .catch(function () { _tenureCache = { geos: {}, meta: {} }; return _tenureCache; });
    return _tenurePromise;
  }
  try { _loadTenure(); } catch (_) { /* non-fatal */ }

  // ── Phrasing helpers ─────────────────────────────────────────────
  function _sizeBand(pop) {
    if (pop == null) return null;
    if (pop <  1500)  return 'small';
    if (pop <  5000)  return 'small-to-mid-sized';
    if (pop < 25000)  return 'mid-sized';
    if (pop < 75000)  return 'mid-to-large';
    return 'large';
  }
  // Strip the parenthetical suffix the geo-config labels carry
  // ("Fruita (city)" → "Fruita"). Keeps the narrative voice clean.
  function _stripSuffix(label) {
    return String(label || '').replace(/\s*\([^)]*\)\s*$/, '').trim() || label || '';
  }
  // 'a / an' agreement for the percentage growth phrase. Reads the
  // leading digit of the displayed string (not the rounded value) so
  // "8.9%" picks up vowel-sound "an" instead of being rounded to "9"
  // and falling back to "a". 8, 11, 18, 80–89 + 11xx are vowel-sound.
  function _aOrAn(numStr) {
    if (numStr == null) return 'a';
    var s = String(numStr).replace(/^[\s$+-]*/, '');  // strip leading whitespace / signs
    return /^(8|11|18)/.test(s) ? 'an' : 'a';
  }
  function _juris(geoType, label) {
    if (geoType === 'county') return 'county';
    if (geoType === 'cdp')    return 'CDP (unincorporated community)';
    if (geoType === 'place') {
      var l = (label || '').toLowerCase();
      if (l.indexOf('town') !== -1) return 'town';
      if (l.indexOf('city') !== -1) return 'city';
      return 'place';
    }
    return 'jurisdiction';
  }
  function _compareBurden(local, anchor) {
    if (local == null || anchor == null) return { word: 'comparable to', delta: 0 };
    var d = local - anchor;
    if (d <= -10)  return { word: 'well below',  delta: d };
    if (d <= -4)   return { word: 'below',       delta: d };
    if (d <  4)    return { word: 'close to',    delta: d };
    if (d <  10)   return { word: 'above',       delta: d };
    return            { word: 'well above',  delta: d };
  }

  // ── Writing style ───────────────────────────────────────────────
  //
  // Plain report prose, modelled on the Colorado Housing Needs Assessment
  // (DOLA, November 2026): each finding opens with one short bold
  // sentence that states it, then gives the figures in plain sentences,
  // each followed by its source in parentheses. Renter and owner figures
  // are labelled as such. Caveats (why two surveys differ, what a forecast
  // covers, a stale vintage) go to the Notes at the end, not inside a
  // finding. No dashes as punctuation, no symbols in place of words
  // ("30% or more", not "≥30%"), and no source codes or confidence tags
  // in the prose (paul, 29 Nov 2026: the summary "sounds AI, not like the
  // state HNA prose").
  //
  // Order (F215b, lead with the acute finding):
  //   intro: where the place is and how many people live there
  //   1. lowest-income renters, when 60% or more of them are cost burdened
  //   2. renters overall, against the state, plus severe burden
  //   3. homeowners
  //   4. rent and home price against the local median income
  //   5. 20-year household growth
  //   6. housing stock
  //   Notes

  function _cite(label) { return label ? ' (' + label + ')' : ''; }
  function _p(cls, html) { return '<p' + (cls ? ' class="' + cls + '"' : '') + '>' + html + '</p>'; }
  function _finding(headline, body) {
    return _p('hna-finding', (headline ? '<strong>' + headline + '</strong> ' : '') + body);
  }
  // ACS label for figures read straight off the profile (population,
  // rent, income, structure type).
  function _profileAcsLabel(ctx) {
    return (ctx.acsSeries && ctx.acsYear != null) ? _acsPeriodLabel(ctx.acsSeries, ctx.acsYear) : 'ACS';
  }
  // "ACS 2020-2024 5-year" (the shared home-value label) reads as
  // "ACS 5-year 2020–2024", the form every other citation here uses.
  function _cleanAcs(s) {
    return String(s || '').replace(/ACS (\d{4})-(\d{4}) 5-year/, 'ACS 5-year $1–$2')
      .replace(/ACS (\d{4}) 1-year/, 'ACS 1-year $1');
  }
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];
  function _monthYear(iso) {
    var m = /^(\d{4})-(\d{2})/.exec(String(iso || ''));
    if (!m) return _cleanAcs(iso);
    var mi = Number(m[2]) - 1;
    return (MONTHS[mi] || '') + ' ' + m[1];
  }
  // The home value's source as a citation: who, what and when. The shared
  // sourceText ("Zillow ZHVI city index · 2026-10-31 · high") stays on the
  // page's value card; here the confidence grade and any review flag move
  // to the Notes.
  function _homeValueCitation(info) {
    if (!info) return '';
    var src = info.source;
    var when = info.display ? _monthYear(info.asOf) : _cleanAcs(info.asOf);
    if (src === 'zhvi') return 'Zillow Home Value Index for the city, ' + when;
    if (src === 'county_zhvi_adjusted') return 'county Zillow Home Value Index adjusted with ACS, ' + when;
    if (src === 'fhfa_county_hpi_anchor') return 'ACS value carried forward with the FHFA county house price index, ' + when;
    if (src === 'acs_raw') return _cleanAcs(info.asOf).indexOf('ACS') === 0 ? _cleanAcs(info.asOf) : 'ACS, ' + when;
    if (src === 'DP04_0089E') return _cleanAcs(info.asOf);
    return (info.sourceLabel || 'source not recorded') + ', ' + when;
  }
  function _homeValueNote(info) {
    if (!info || !info.display) return null;
    var parts = [];
    if (info.lowConfidence) {
      parts.push('The ' + (info.source === 'zhvi' || info.source === 'county_zhvi_adjusted' ? 'typical' : 'median') + ' home value is a low-confidence estimate' +
        (info.source !== 'zhvi' ? ': no current Zillow index is published for this place.' : '.'));
    }
    if (info.display.review_flag && info.display.review_flag.note) parts.push(_esc(info.display.review_flag.note));
    return parts.length ? parts.join(' ') : null;
  }
  function _article(word) { return /^[aeiou]/i.test(String(word || '')) ? 'an' : 'a'; }
  function _possessive(name) { return /s$/i.test(name) ? name + '’' : name + '’s'; }

  function _intro(ctx) {
    var name = _esc(_stripSuffix(ctx.label));
    // A place of a few dozen people can come out of the Census survey with
    // no residents sampled (Wolcott, Carbonate and eight others in 2020-2024).
    // Say that in words, not "a small ... with 0 residents".
    var noneSampled = ctx.pop === 0;
    var size = noneSampled ? null : _sizeBand(ctx.pop);
    var juris = ctx.geoType === 'cdp'
      ? 'unincorporated community (census-designated place)'
      : _juris(ctx.geoType, ctx.label);
    var noun = (size ? size + ' ' : '') + juris;
    var county = (ctx.containingCountyName && ctx.geoType !== 'county') ? ' in ' + _esc(ctx.containingCountyName) : '';
    var pop = noneSampled
      ? ', where the Census survey sampled no residents' + _cite(_profileAcsLabel(ctx))
      : ctx.pop != null
      ? ' with ' + _fmtInt(ctx.pop) + ' residents' + _cite(_profileAcsLabel(ctx))
      : '';
    return _p('hna-narrative-intro', name + ' is ' + _article(noun) + ' ' + noun + county + pop + '.');
  }

  // 1. Lowest-income renters (CHAS income tier).
  function _findingDeepNeed(ctx) {
    if (ctx.ami30BurdenPct == null || ctx.ami30BurdenPct < 60) return null;
    var headline = ctx.ami30BurdenPct >= 85
      ? 'Nearly all of the lowest-income renters are cost burdened.'
      : ctx.ami30BurdenPct >= 70
        ? 'The lowest-income renters carry the heaviest cost burden.'
        : 'Cost burden is concentrated among the lowest-income renters.';
    return _finding(headline,
      'Among renter households earning 30% or less of the area median income (AMI), ' +
      _fmtPct(ctx.ami30BurdenPct, 0) + ' spend 30% or more of their income on housing' + _cite(CHAS_LABEL) + '. ' +
      'Community-wide averages can hide this.');
  }

  // 2. Renters overall, with severe burden.
  function _findingRenters(ctx, notes, ledWithDeepNeed) {
    if (ctx.renterCb30 == null && ctx.renterCb50 == null) return null;
    var sentences = [];
    var headline = null;
    if (ctx.renterCb30 != null) {
      var basis = _cb30Basis(ctx);
      if (basis.co == null) {
        sentences.push('Of all renter households, ' + _fmtPct(ctx.renterCb30) +
          ' spend 30% or more of their income on housing' + _cite(basis.label) + '.');
        notes.push('No Colorado renter figure for ' + basis.label + ' is on file, so the renter share is not compared with the state.');
      } else {
        var d = _compareBurden(ctx.renterCb30, basis.co).delta;
        var word = d < -4 ? 'lower than' : d > 4 ? 'higher than' : 'in line with';
        headline = d < -4
          ? 'Fewer renters are cost burdened here than statewide.'
          : d > 4
            ? 'More renters are cost burdened here than statewide.'
            : 'Renter cost burden is in line with the state.';
        if (ctx.renterCb30FromRanking) {
          // The ACS share leaves out renters whose rent share Census cannot work out (no income, or no cash rent),
          // and the Colorado figure does too, so the comparison stands; the words name that base (Codex CX-55).
          var counted = ctx.burdenComputed != null && ctx.burdenAll != null && ctx.burdenAtLeast30Pct != null &&
            Math.abs(ctx.burdenAtLeast30Pct - ctx.renterCb30) <= 0.15;
          sentences.push('Of ' + (counted ? 'the ' + _fmtInt(ctx.burdenComputed) + ' ' : '') + 'renter households whose rent share can be worked out' +
            (counted ? ' (out of ' + _fmtInt(ctx.burdenAll) + ')' : '') + ', ' + _fmtPct(ctx.renterCb30) +
            ' spend 30% or more of their income on rent, ' + word + ' the Colorado average of ' +
            _fmtPct(basis.co) + ' on the same basis (both ' + basis.label + ').');
        } else {
          sentences.push('Of all renter households, ' + _fmtPct(ctx.renterCb30) +
            ' spend 30% or more of their income on housing, ' + word + ' the Colorado average of ' +
            _fmtPct(basis.co) + ' (both ' + basis.label + ').');
        }
      }
    }
    // The old lead said the lower income tiers carry more of the burden; say
    // it with the tier's own figure when the deep-need finding did not.
    if (!ledWithDeepNeed && ctx.ami30BurdenPct != null) {
      sentences.push('Among renter households earning 30% or less of the area median income (AMI), ' +
        _fmtPct(ctx.ami30BurdenPct, 0) + ' spend 30% or more of their income on housing' + _cite(CHAS_LABEL) + '.');
    }
    if (ctx.renterCb50 != null) {
      if (!ledWithDeepNeed && ctx.renterCb50 >= 25) headline = 'Severe renter cost burden is widespread.';
      sentences.push('Severe burden, spending 50% or more of income on housing, affects ' +
        _fmtPct(ctx.renterCb50) + ' of renter households, against ' + _fmtPct(CO_RENTER_CB50) +
        ' statewide (both ' + CHAS_LABEL + ').');
      if (ctx.acsSeverePct != null) {
        notes.push('The Census count of renters spending 50% or more of income on rent is ' +
          _fmtPct(ctx.acsSeverePct) +
          (ctx.acsSevereHouseholds != null || ctx.acsSevereLabel
            ? ' (' + [ctx.acsSevereHouseholds != null ? Number(ctx.acsSevereHouseholds).toLocaleString('en-US') + ' households' : null,
                      ctx.acsSevereLabel ? _cleanAcs(ctx.acsSevereLabel) : null].filter(Boolean).join(', ') + ')'
            : '') +
          '. It differs from the HUD figure because the two come from different surveys and years.');
      }
    }
    return _finding(headline, sentences.join(' '));
  }

  // 3. Homeowners (CHAS).
  function _findingOwners(ctx) {
    if (ctx.ownerCb30 == null) return null;
    return _finding('Homeowners face cost burden too.',
      'Of homeowner households, ' + _fmtPct(ctx.ownerCb30) +
      ' spend 30% or more of their income on housing costs, including mortgage, property tax, insurance and utilities' +
      _cite(CHAS_LABEL) + '.');
  }

  // 4. Rent and home price against the median household income.
  function _findingAffordability(ctx, notes) {
    var acs = _profileAcsLabel(ctx);
    var sentences = [];
    var rentOk = null, buyOk = null;
    if (ctx.medianRent != null) {
      var incomeNeededRent = Math.round(ctx.medianRent * 12 / 0.30);
      sentences.push('Median gross rent is ' + _fmtMoney(ctx.medianRent) + ' a month' + _cite(acs) + '.');
      var rentLine = 'To keep that rent under 30% of income, a renter household needs ' + _fmtMoney(incomeNeededRent) + ' a year.';
      // Rent against the median renter household's income (B25119), not the all-household median, which counts
      // owners. Inside the published margin the two are about level (audit CP-J02, paul 17 Dec 2026, decision 3).
      var b25119 = 'ACS 5-year ' + _esc(String(ctx.tenureVintage).replace('-', '\u2013')) + ', B25119';
      if (ctx.renterIncome != null) {
        var diff = ctx.renterIncome - incomeNeededRent, moe = ctx.renterIncomeMoe || 0;
        rentOk = Math.abs(diff) <= moe ? 'level' : diff > 0;
        rentLine += ' The median renter household earns ' + _fmtMoney(ctx.renterIncome) + (moe ? ', give or take ' + _fmtMoney(moe) : '') + _cite(b25119) +
          (rentOk === 'level' ? ', so renters are about level with the median rent.'
            : rentOk ? ', more than that.' : ', ' + _fmtMoney(Math.abs(diff)) + ' less.');
      } else if (ctx.tenureLoaded) {
        rentLine += ' Census does not publish a median renter household income here, so the rent is not set against an income.';
      }
      sentences.push(rentLine);
    }
    var info = ctx.medianHomeValueInfo;
    if (ctx.medianHomeVal != null && !(info && info.suppressIncomeToOwn)) {
      // Zillow's index is a typical value, not a median (paul, 2 Dec 2026: Aspen's report called $3,512,121 the median).
      var hvWord = info && (info.source === 'zhvi' || info.source === 'county_zhvi_adjusted') ? 'typical' : 'median';
      sentences.push('The ' + hvWord + ' home value is ' + _fmtMoney(ctx.medianHomeVal) + _cite(_esc(_homeValueCitation(info))) + '.');
      var incomeNeededHome = _incomeNeededForHomeValue(ctx.medianHomeVal);
      if (incomeNeededHome != null) {
        var buyLine = 'Buying a home at that price takes a household income of about ' + _fmtMoney(incomeNeededHome) +
          ' at current mortgage rates';
        if (ctx.medianIncome != null) {
          var diff2 = incomeNeededHome - ctx.medianIncome;
          buyOk = diff2 <= 0;
          // With no rent sentence, the median income has not been stated yet.
          // The rent line no longer states the all-household median, so this line names it and whose it is.
          var medianWords = 'the ' + _fmtMoney(ctx.medianIncome) + ' median income of all households here, owners included' + _cite(acs);
          buyLine += buyOk ? ', within reach of ' + medianWords + '.' : ', ' + _fmtMoney(diff2) + ' more than ' + medianWords + '.';
        } else {
          buyLine += '.';
        }
        sentences.push(buyLine);
      }
      var hvNote = _homeValueNote(info);
      if (hvNote) notes.push(hvNote);
    }
    // FHFA caveat: the ACS 2020-2024 home value lags the live market.
    if (ctx.hpiChange10y != null && ctx.hpiChange10y > 0.5 && ctx.medianHomeVal != null) {
      notes.push('FHFA reports county-level home prices rose ' + (ctx.hpiChange10y * 100).toFixed(0) +
        '% over the past decade; the ACS home-value distribution shown below reflects 2020–2024 and sits below this current-market figure.');
    }
    if (!sentences.length) return null;
    var headline = null;
    // Two groups, two sentences: renters against the rent, all households against the home.
    var rentHead = rentOk == null ? null
      : rentOk === 'level' ? 'The median renter household is about level with the median rent.'
      : rentOk ? 'The median renter household can afford the median rent.'
      : 'The median rent is out of reach of the median renter household.';
    var buyHead = buyOk == null ? null
      : buyOk ? 'A median-income household can afford the median home.' : 'The median home is out of reach of a median-income household.';
    headline = [rentHead, buyHead].filter(Boolean).join(' ') || null;
    return _finding(headline, sentences.join(' '));
  }

  // The State Demography Office forecasts counties only. A town's figure is
  // its share of the county's forecast growth, and saying "the county
  // forecast" next to the town's name read as the county's own number.
  function _forecastSource(ctx) {
    var isPlace = ctx.geoType === 'place' || ctx.geoType === 'cdp';
    if (!isPlace) return 'State Demography Office county forecast';
    return 'State Demography Office, share of ' + _esc(ctx.containingCountyName || 'county') + ' forecast';
  }

  // 5. 20-year growth.
  function _findingGrowth(ctx, notes) {
    if (ctx.pop == null || ctx.pop20yr == null || !ctx.avgHhSize) return null;
    var name = _esc(_stripSuffix(ctx.label));
    var deltaPop = ctx.pop20yr - ctx.pop;
    var deltaHh = Math.round(deltaPop / ctx.avgHhSize);
    var pctGrowth = ((deltaPop / ctx.pop) * 100).toFixed(1);
    var grow = deltaPop > 0;
    var hh = _fmtInt(Math.abs(deltaHh));
    var headline = name + ' is projected to ' + (grow ? 'add' : 'lose') + ' about ' + hh + ' households over 20 years.';
    var body = 'The population is projected to ' + (grow ? 'reach ' : 'fall to ') + _fmtInt(ctx.pop20yr) + ', ' +
      (grow ? 'up ' : 'down ') + String(Math.abs(Number(pctGrowth)).toFixed(1)) + '% from today' + _cite(_forecastSource(ctx)) + '. ' +
      'At today’s household size of ' + ctx.avgHhSize.toFixed(2) + ' people, that is about ' + hh + ' ' +
      (grow ? 'more' : 'fewer') + ' households.';
    var isPlace = ctx.geoType === 'place' || ctx.geoType === 'cdp';
    if (isPlace) {
      notes.push('The State Demography Office forecasts counties only. ' + _possessive(name) + ' projection is its share of ' +
        _esc(ctx.containingCountyName || 'its county') + '’s forecast growth.');
    }
    // The homes-needed figure on the same page is a different count (it
    // comes from projected households at a target vacancy), and the two
    // read as a contradiction when neither says so (trust sweep, 2026-10-18).
    notes.push('The household count holds household size at today’s level. The homes-needed estimate elsewhere in this report uses its own household and vacancy assumptions, so the two differ.');
    return _finding(headline, body);
  }

  // 6. Housing stock.
  function _findingStock(ctx) {
    if (ctx.pctSfDetached == null || ctx.pctMultifamily == null) return null;
    var headline = ctx.pctSfDetached >= 70
      ? 'Most homes are single-family houses.'
      : ctx.pctSfDetached >= 50
        ? 'Homes lean toward single-family houses.'
        : 'The housing stock is mixed.';
    var body = 'Single-family detached homes make up ' + _fmtPct(ctx.pctSfDetached) +
      ' of housing units, and buildings with five or more units make up ' + _fmtPct(ctx.pctMultifamily) +
      _cite(_profileAcsLabel(ctx)) + '.';
    var growing = ctx.pop != null && ctx.pop20yr != null && ctx.pop20yr > ctx.pop;
    if (ctx.pctSfDetached >= 70 && growing) {
      body += ' Housing the projected growth will depend on infill and more apartment and townhome construction.';
    }
    return _finding(headline, body);
  }

  // F222 — Disclose when CHAS burden figures came from a county
  // fallback rather than the selected place, at the top so the reader
  // doesn't read place-level commentary off county-level figures.
  function _renderDisclosure(ctx) {
    if (ctx.chasSourceIsPlace !== false) return null; // null OR true → no note
    var county;
    if (ctx.chasFallbackCountyName) {
      // Ranking-index names already include "County" (e.g., "Garfield County"),
      // so don't double-append. Other shapes like "Garfield" need the suffix.
      var raw = ctx.chasFallbackCountyName;
      county = /county\s*$/i.test(raw) ? _esc(raw) : _esc(raw) + ' County';
    } else {
      county = 'the parent county';
    }
    return '<p class="hna-narrative-disclosure" style="font-size:1em;color:var(--muted);font-style:italic;margin:.25rem 0 .75rem">' +
      '<strong>Note:</strong> HUD CHAS does not publish reliable cost-burden data for ' +
      _esc(_stripSuffix(ctx.label)) + ', so the ' +
      (ctx.renterCb30FromRanking ? 'severe-burden, homeowner and income-tier figures' : 'cost-burden figures') +
      ' below are for ' + county + '.' +
      '</p>';
  }

  function _renderNotes(notes) {
    if (!notes.length) return null;
    return '<div class="hna-narrative-notes" style="font-size:.92em;color:var(--muted)">' +
      _p('hna-narrative-notes-head', '<strong>Notes</strong>') +
      notes.map(function (n, i) { return _p('hna-narrative-note', (i + 1) + '. ' + n); }).join('') +
      '</div>';
  }

  // ── Public ───────────────────────────────────────────────────────
  function buildExecutiveSummary(profile, label) {
    var ctx = _gatherContext(profile, label);
    if (!ctx) return null;
    var notes = [];
    var deep = _findingDeepNeed(ctx);
    var findings = [
      deep,
      _findingRenters(ctx, notes, !!deep),
      _findingOwners(ctx),
      _findingAffordability(ctx, notes),
      _findingGrowth(ctx, notes),
      _findingStock(ctx),
    ].filter(Boolean);
    if (!findings.length) return null;
    var paras = [_renderDisclosure(ctx), _intro(ctx)].concat(findings, [_renderNotes(notes)]).filter(Boolean);
    // Wrap so callers can innerHTML directly. Marker class lets CSS
    // style the templated narrative distinctly from the generic
    // placeholder text it replaces.
    return '<div class="hna-narrative-html">' + paras.join('') + '</div>';
  }


  window.HNANarratives = {
    buildExecutiveSummary: buildExecutiveSummary,
    // F215 — also expose context + ranking cache for debug/testing.
    _internals: { gatherContext: _gatherContext, loadRanking: _loadRanking, loadTenure: _loadTenure, rankingEntryFor: _rankingEntryFor, homeValueCitation: _homeValueCitation },
    // Legacy passthroughs (preserved from earlier stub) — keep so any
    // code that imported window.HNANarratives.* didn't break.
    lihtcSourceInfo: function(source) { return window.HNAUtils && window.HNAUtils.lihtcSourceInfo ? window.HNAUtils.lihtcSourceInfo(source) : null; },
    lihtcPopupHtml: function(p, source) { return window.HNAUtils && window.HNAUtils.lihtcPopupHtml ? window.HNAUtils.lihtcPopupHtml(p, source) : null; },
    generateComplianceReport: function(rows) { return window.HNAUtils && window.HNAUtils.generateComplianceReport ? window.HNAUtils.generateComplianceReport(rows) : null; },
  };
})();
