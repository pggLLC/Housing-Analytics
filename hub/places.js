// Places and need: the hub as questions with figures, and a lab page for each Colorado place.
// Every figure is read from the pinned public data files as published; the only arithmetic here is
// turning the gap file's sign convention into "households minus homes" and summing CHFA's property list.
(function (global) {
  'use strict';

  var Shell = global.LabShell;
  var esc = Shell.esc;
  var VENDOR = global.LAB_VENDOR;
  // A port into the public site sets LAB_LIVE to its own root, so these links stay on that site.
  var LIVE = global.LAB_LIVE != null ? global.LAB_LIVE : 'https://cohoanalytics.com/';

  var FILES = {
    gapPlace: 'data/co_ami_gap_by_place.json',
    gapCounty: 'data/co_ami_gap_by_county.json',
    rent: 'data/market/acs_median_rent_co.json',
    hud: 'data/hud-fmr-income-limits.json',
    chfa: 'data/chfa-income-rent-limits-2026.json',
    lihtc: 'data/chfa-lihtc.json',
    chas: 'data/market/chas_co.json',
    aa: 'data/hna/chas_affordable_available.json',
    // The owner figure on the Colorado card (paul, 16 Nov: renters and owners side by side): the typical home's value
    // (ACS B25077); renter households' income (ACS B25119) loads on its own, below.
    acsState: 'data/census-acs-state.json',
    counties: 'data/boundaries/counties_co.geojson',
    // Retired place IDs and the place each now is, as the public site's assessment reads them
    // (js/hna/hna-controller.js _resolveIncomingGeoid).
    aliases: 'data/hna/place-phantom-aliases.json'
  };

  // What geography a figure is, and how it was derived. The wording, levels and single-tract caveat are the
  // public site's own (js/hna/geography-provenance.js). Three levels are the lab's, for readings the HNA digest
  // marks but that module does not name yet: 'estimate' (a town figure modeled from wider data, such as the
  // county forecast applied to the town), 'index' (a score or tier the HNA builds from several measures) and
  // 'area' (a count over a radius around the place).
  var LAB_LEVELS = {
    estimate: function (o) {
      return { level: 'estimate', label: 'Estimate', tone: 'derived',
        title: (o.metric || 'This figure') + ' is estimated for ' + (o.where || 'this place') + ' from ' + (o.from || 'wider data') + '. It is not measured here.' };
    },
    index: function (o) {
      return { level: 'index', label: 'HNA reading', tone: 'neutral',
        title: (o.metric || 'This figure') + ' is a reading the HNA builds from several measures. It is not a count or a measurement.' };
    },
    // Round-three review, 11-10: a figure COHO works out from published inputs is not "measured directly",
    // and is not a place's or county's "own published figure". The badge names the method, not only the geography.
    calculated: function (o) {
      return { level: 'calculated', label: 'Calculated', tone: 'derived',
        title: (o.metric || 'This figure') + ' is calculated by COHO from published figures for ' + (o.where || 'this place') + (o.from ? ' (' + o.from + ')' : '') + '. The agencies publish the inputs, not this result.' };
    },
    area: function (o) {
      return { level: 'area', label: 'Nearby area', tone: 'neutral',
        title: (o.metric || 'This figure') + ' covers ' + (o.area || 'the area around the place') + ', not only the place itself.' };
    }
  };
  function scope(o) {
    if (!o) return '';
    var GP = global.GeographyProvenance;
    var d = LAB_LEVELS[o.level] ? LAB_LEVELS[o.level](o) : GP ? GP.describe(o) : null;
    if (!d) return '';
    if (o.title) d.title = o.title;
    return '<span class="geo-chip" data-geo-level="' + esc(d.level) + '" data-tone="' + esc(d.tone) + '" title="' + esc(d.title) + '">' + esc(d.label) + '</span>' +
      '<span class="visually-hidden">. ' + esc(d.title) + '</span>';
  }
  // Common scopes on these pages.
  var AT = {
    place: { level: 'place' },
    countyLimit: function (county) { return { level: 'county', title: 'HUD and CHFA set this limit for all of ' + (county || 'the county') + '. It applies to the place as published.' }; },
    countyProxy: function (county) { return { level: 'county-proxy', countyName: county }; },
    county: { level: 'county' },
    state: { level: 'state' },
    gap: function (isCounty) { return { level: 'calculated', where: isCounty ? 'this county' : 'this place', from: GAPSRC ? 'HUD CHAS renter households and rents against HUD income limits' : 'Census household incomes and rents against HUD income limits' }; }
  };

  // Tools for any place, grouped by the question a visitor brings. Anything in the hub that is not
  // named here still appears under "More tools", so no page drops out of the lab.
  var QUESTIONS = [
    { title: 'How much housing does this place need?', paths: ['hna-scenario-builder.html'], folded: { label: 'The Housing Needs Assessment chapters, each on its own page', note: 'Every place page carries these chapters as tabs.', paths: ['housing-needs-assessment.html', 'hna-who-lives-here.html', 'hna-what-housing-exists.html', 'hna-what-households-can-afford.html', 'hna-where-its-heading.html', 'hna-what-to-do.html'] } },
    { title: 'How does it compare with other places?', paths: ['compare.html', 'hna-comparative-analysis.html', 'colorado-deep-dive.html', 'article-co-housing-costs.html', 'census-dashboard.html'] },
    { title: 'What shapes costs and local policy?', paths: ['local-incentives.html', 'economic-dashboard.html', 'construction-commodities.html'] },
    { title: 'Find a place another way', paths: ['select-jurisdiction.html', 'places/index.html'] }
  ];
  var BANDS = ['30', '40', '50', '60', '70', '80', '100'];

  var data = null, loading = false, error = null;
  var GAPSRC = null;
  // true once the gap file's 30-80% tiers are HUD CHAS (29 Dec 2026): the price-only count then shares HUD's
  // households, limits and years, and differs from HUD's count only by who rents the home.
  // A record's own demand_source wins: in a CHAS file one record can fall back to ACS (Codex on HA #3552). With
  // no record (a list across places), the file's basis.
  function gapChas(r) { return r && r.demand_source ? r.demand_source === 'chas_renter_by_hamfi' : GAPSRC !== null; }
  function gapSrcs(r) {
    return gapChas(r) ? (GAPSRC || [['HUD CHAS 2019\u20132023', SRC.chas], ['100% AMI adds the Census ACS 2020\u20132024 step from 80% to 100%', SRC.acsGap]])
      : [['Census ACS 2020\u20132024', SRC.acsGap], ['HUD FY2026 income limits', SRC.hudIl]];
  }
  function load() {
    if (data || loading || error) return;
    loading = true;
    var keys = Object.keys(FILES);
    Promise.all(keys.map(function (k) {
      return fetch(VENDOR + FILES[k]).then(function (r) { if (!r.ok) throw new Error(FILES[k] + ' ' + r.status); return r.json(); });
    })).then(function (all) {
      data = {};
      keys.forEach(function (k, i) { data[k] = all[i]; });
      var gm = data.gapPlace && data.gapPlace.meta;
      // Since 29 Dec 2026 the AMI gap's 30-80% tiers are HUD CHAS on both sides (HA apply_chas_renter_demand.py).
      if (gm && gm.demand_source === 'chas_renter_by_hamfi') GAPSRC = [['HUD CHAS ' + String(gm.chas_vintage || '2019-2023').replace('-', '\u2013'), SRC.chas], ['100% AMI adds the Census ACS 2020\u20132024 step from 80% to 100%', SRC.acsGap]];
      Shell.render();
    }).catch(function (e) {
      error = 'The data did not load (' + e.message + '). Reload the page to try again.';
      Shell.render();
    });
  }

  var num = function (n) { return n == null ? null : Math.round(n).toLocaleString('en-US'); };
  var money = function (n) { return n == null ? null : '$' + Math.round(n).toLocaleString('en-US'); };

  // The place file counts households minus homes; the county file counts homes minus households.
  // Both say so in meta.gap_sign. netGap returns the signed difference, households minus homes, which is
  // negative where homes outnumber renters. shortfall is never below zero: the renters left over, or 0.
  // Stored values are read as they are; only the labels tell the two apart.
  function netGap(rec, band, gapSign) {
    var g = rec && rec.gap_units_minus_households_le_ami_pct && rec.gap_units_minus_households_le_ami_pct[band];
    if (g == null) return null;
    if (gapSign === 'households_minus_units') return g;
    if (gapSign === 'units_minus_households') return -g;
    throw new Error('Unknown gap sign ' + gapSign);
  }
  function shortfall(rec, band, gapSign) {
    var n = netGap(rec, band, gapSign);
    return n == null ? null : Math.max(0, n);
  }
  // Homes short at or below a band never fall as the band widens (paul, 25 Nov 2026: one rule on every page). The
  // files count everyone at or below each band, and a band with more homes than renters lowers the next count, but
  // those homes cost too much for the poorer renters below, so their shortfall still stands. The shown count is the
  // largest at or below the band: the fewest homes short once each home goes to a renter who can pay for it.
  // null when the band's own count is missing.
  function shortNested(rec, band, gapSign) {
    var own = shortfall(rec, band, gapSign);
    if (own == null) return null;
    var most = own;
    BANDS.forEach(function (b) { if (+b < +band) { var s = shortfall(rec, b, gapSign); if (s != null && s > most) most = s; } });
    return most;
  }
  // The same rule for the ranking file's three counts (ami_gap_30pct, _50pct, _60pct), as stored in metrics: the
  // value at a band is the largest of that band's count and the ones below it; null when its own count is missing.
  // The ranking has no 40% count, so when the place or county gap record is at hand (opts.rec with opts.sign) its
  // bands at or below the band count too, and the figure matches the place card (Codex on HA #3010).
  var GAP_KEYS = ['ami_gap_30pct', 'ami_gap_50pct', 'ami_gap_60pct'];
  function gapMetric(metrics, key, opts) {
    opts = opts || {};
    var read = opts.read || function (k) { var x = metrics && metrics[k]; return x == null || x === '' || !isFinite(Number(x)) ? null : Number(x); };
    var i = GAP_KEYS.indexOf(key), own = read(key);
    if (i < 1 || own == null) return own;
    for (var j = 0; j < i; j++) { var y = read(GAP_KEYS[j]); if (y != null && y > own) own = y; }
    if (opts.rec && opts.sign) {
      var band = key.replace(/^ami_gap_|pct$/g, '');
      var n = shortNested(opts.rec, band, opts.sign);
      if (n != null && n > own) own = n;
    }
    return own;
  }
  // The gap record and its sign for a 7-digit place or 5-digit county GEOID, from the two gap files; null if absent.
  function gapRecordFor(geoid, gapPlace, gapCounty) {
    geoid = String(geoid || '');
    if (geoid.length === 7 && gapPlace && gapPlace.places && gapPlace.places[geoid]) return { rec: gapPlace.places[geoid], sign: gapPlace.meta.gap_sign };
    if (geoid.length === 5 && gapCounty && gapCounty.counties) {
      var c = gapCounty.counties.filter(function (x) { return x.fips === geoid; })[0];
      if (c) return { rec: c, sign: gapCounty.meta.gap_sign };
    }
    return null;
  }

  function countyFacts(fips, d) {
    var county = d.gapCounty.counties.filter(function (c) { return c.fips === fips; })[0] || null;
    var hud = d.hud.counties.filter(function (c) { return c.fips === fips; })[0] || null;
    var chas = d.chas.records.filter(function (c) { return c.fips === fips; })[0] || null;
    var props = d.lihtc.features.filter(function (f) { return f.properties.CNTY_FIPS === fips && f.properties.ComplianceStatus === 'Active Compliance'; });
    var chfaRent = global.ChfaRentLimits ? global.ChfaRentLimits.maxGrossRent(d.chfa, fips, 60, '2BR', {}) : null;
    return {
      county: county, hud: hud, chas: chas,
      properties: props.length,
      lowIncomeHomes: props.reduce(function (t, f) { return t + (f.properties.LI_UNITS || 0); }, 0),
      chfa60two: chfaRent && chfaRent.grossRent != null ? chfaRent.grossRent : null
    };
  }

  // A county reads the county gap file, whose sign is the opposite of the place file's (see shortfall).
  function placeFacts(geoid, d) {
    var isCounty = String(geoid).length === 5;
    var rec = isCounty ? d.gapCounty.counties.filter(function (c) { return c.fips === geoid; })[0] : d.gapPlace.places[geoid];
    if (!rec) return null;
    if (isCounty) rec = Object.assign({ place_name: rec.county_name, containing_county_fips: rec.fips }, rec);
    var rent = (isCounty ? d.rent.counties : d.rent.places)[geoid] || null;
    var sign = isCounty ? d.gapCounty.meta.gap_sign : d.gapPlace.meta.gap_sign;
    return {
      geoid: geoid, rec: rec, rent: rent, sign: sign, at: AT.gap(isCounty),
      bands: BANDS.map(function (b) {
        return { band: b, at: AT.gap(isCounty), rec: rec, households: rec.households_le_ami_pct[b], homes: rec.units_priced_affordable_le_ami_pct[b], net: netGap(rec, b, sign), shortfall: shortNested(rec, b, sign), ownShortfall: shortfall(rec, b, sign), rent: rec.affordable_rent_monthly[b], matched: matched(rec, b) };
      }),
      // On HUD CHAS the allowance is CHAS's homes not split by rent (lacking a complete kitchen or plumbing), kept apart
      // from the ACS no-cash-rent count from HA #3552 (Codex); an older pin stores it under the no-cash name.
      noCash: rec.renter_units_unsplit_chas != null ? rec.renter_units_unsplit_chas : rec.renter_units_no_cash_rent,
      noCashWords: rec.renter_units_unsplit_chas != null ? 'homes lacking a complete kitchen or plumbing, which CHAS does not split by rent' : 'homes rented for no cash rent',
      county: countyFacts(rec.containing_county_fips, d)
    };
  }

  // The file's matched minimum: each home counts only for households who can afford it, cheapest homes to the
  // lowest incomes first, and homes rented for no cash rent count too. It is what the live homepage headlines.
  function matched(rec, b) {
    var m = rec.min_shortfall_matched_le_ami_pct;
    var v = m ? m[b] : null;
    return typeof v === 'number' && isFinite(v) && v >= 0 ? v : null;
  }

  // Public source pages for the figures on these pages. Each data file's own URL is used where it has one.
  var SRC = {
    acsGap: 'https://data.census.gov/table/ACSDT5Y2024.B25118',
    acsRent: 'https://data.census.gov/table/ACSDT5Y2024.B25064',
    hudIl: 'https://www.huduser.gov/portal/datasets/il.html',
    chas: 'https://www.huduser.gov/portal/datasets/cp.html'
  };

  // A source line: text and link, or a list of [text, url] pairs joined with a dot.
  function srcLine(source, url) {
    var parts = Array.isArray(source) ? source : [[source, url]];
    return parts.map(function (x) {
      return x[1] ? '<a href="' + esc(x[1]) + '" rel="noopener">' + esc(x[0]) + '</a>' : esc(x[0]);
    }).join(' · ');
  }

  function card(title, value, detail, source, url, at) {
    return '<div class="metric"><p class="metric-label">' + esc(title) + '</p>' + (at && value != null ? '<p class="metric-scope">' + scope(at) + '</p>' : '') +
      (value == null ? '<p class="metric-value unavailable">Not published</p>' : '<p class="metric-value">' + esc(value) + '</p>') +
      (detail ? '<p class="metric-detail">' + esc(detail) + '</p>' : '') +
      '<p class="metric-source">' + srcLine(source, url) + '</p></div>';
  }

  // The net count (households minus homes priced for them) is signed and is not a count of households without a
  // home: some of those homes are rented by higher-income households. The card shows the signed difference, names
  // the shortfall (never below zero) beside it, and gives the matched minimum.
  function gapCard(b, at) {
    at = at || b.at || AT.gap(false);
    var src = gapSrcs(b.rec);
    var title = 'Renter households minus homes priced for them, at or below ' + b.band + '% AMI';
    if (b.net == null) return card(title, null, null, src, null, at);
    var signed = (b.net > 0 ? '+' : b.net < 0 ? '\u2212' : '') + num(Math.abs(b.net));
    var short = !b.shortfall ? 'Shortfall: 0, since homes outnumber renters here.'
      : b.ownShortfall != null && b.shortfall > b.ownShortfall ? 'Shortfall: ' + num(b.shortfall) + ' renter households, the count at a lower income: the extra homes at this level cost too much for the poorer renters, so it never falls as income rises.'
      : 'Shortfall: ' + num(b.shortfall) + ' renter households.';
    var min = b.matched == null ? '' : ' Matching each home to the households who can afford it, at least ' + num(b.matched) + ' homes are short.';
    return card(title, signed,
      'Signed difference. ' + short + ' ' + num(b.households) + ' renter households, ' + num(b.homes) + ' homes priced for them. Some of those homes are rented by higher-income households.' + min,
      src, null, at);
  }

  // Two series per income band: renter households (demand) and homes priced within their reach (supply).
  // Bands are cumulative, "at or below", as the source file publishes them.
  // Each band on its own (paul 10-26: "should also show the number in that category, not just cumulative"):
  // the published files count everyone at or below each band, so a band's own count is the difference from
  // the band below. Running totals stay beside each row.
  function bandsOwn(bands) {
    return bands.map(function (b, i) {
      var p = bands[i - 1];
      var own = function (k) { return b[k] == null || (p && p[k] == null) ? null : b[k] - (p ? p[k] : 0); };
      return { band: b.band, from: p ? p.band : null, rent: b.rent, fromRent: p ? p.rent : null, households: own('households'), homes: own('homes'), cumHouseholds: b.households, cumHomes: b.homes };
    });
  }
  // Who rents the homes priced for 50-80% AMI, and how many rentals stand vacant, from HUD's own count
  // (CHAS Tables 15C and 14B, data/hna/chas_affordable_available.json homes_by_rent). The bars above count every
  // occupied rental at a band's rent as supply, so a band can show more homes than renters while every one of
  // those homes is rented, often by lower-income renters paying too much (paul 11-15, Fruita check). This line
  // says who is in them. Missing stays missing: no record, no line.
  // HUD's affordable-and-available record for a place in the shape the ladder reads (hna.js hudRecord, without the
  // burden line, which needs the place's CHAS file), for pages that have the shared data but not the HNA's own loader.
  function hudFor(f, d) {
    var r = aaRec(f, d);
    return r && r.tiers ? { tiers: r.tiers, byRent: r.homes_by_rent || null, vintage: (d.aa.meta && d.aa.meta.vintage) || '', burden: null } : null;
  }
  function aaRec(f, d) {
    var aa = d && d.aa, fips = f.rec && f.rec.fips ? String(f.rec.fips) : null;
    return aa && fips ? (fips.length === 5 ? (aa.counties || {})[fips] : (aa.places || {})[fips]) : null;
  }
  // paul, 1 Dec ("still seem to show more homes than renters ... doesn't say how this is known or how many"): a row
  // with more homes than renters says, on the row, who HUD counts in homes at that rent. HUD groups rents as up to
  // 30%, 30-50%, 50-80% and over 80% AMI, so each chart band reads the HUD group it sits in; the first row in a group
  // carries the count and later rows in the same group point to it. A band that straddles HUD's groups, or a place
  // with no complete HUD record, keeps the plain note. Missing stays missing.
  var HUD_RENT = [
    { key: 'le30', lo: 0, hi: 30, label: 'up to 30% AMI', inLabel: 'at or below 30% AMI', below: [], above: ['30to50', '50to80', '80to100', 'over100'], aboveLabel: 'above 30% AMI' },
    { key: '30to50', lo: 30, hi: 50, label: '30\u201350% AMI', inLabel: 'at 30\u201350% AMI', below: ['le30'], above: ['50to80', '80to100', 'over100'], belowLabel: 'at or below 30% AMI', aboveLabel: 'above 50% AMI' },
    { key: '50to80', lo: 50, hi: 80, label: '50\u201380% AMI', inLabel: 'at 50\u201380% AMI', below: ['le30', '30to50'], above: ['80to100', 'over100'], belowLabel: 'at or below 50% AMI', aboveLabel: 'above 80% AMI' },
    { key: 'over80', lo: 80, hi: Infinity, label: 'over 80% AMI', inLabel: 'above 80% AMI', below: ['le30', '30to50', '50to80'], above: [], belowLabel: 'at or below 80% AMI' }
  ];
  function hudRentGroup(rec, from, band) {
    var lo = from == null ? 0 : Number(from), hi = Number(band);
    var g = HUD_RENT.filter(function (x) { return lo >= x.lo && hi <= x.hi; })[0];
    var t = g && rec && rec.homes_by_rent && rec.homes_by_rent[g.key], by = t && t.rented_by;
    var ok = function (v) { return typeof v === 'number' && isFinite(v) && v >= 0; };
    if (!by || !['le30', '30to50', '50to80', '80to100', 'over100'].every(function (k) { return ok(by[k]); }) || !ok(t.vacant_for_rent)) return null;
    var sum = function (ks) { return ks.reduce(function (s, k) { return s + by[k]; }, 0); };
    var all = sum(['le30', '30to50', '50to80', '80to100', 'over100']) + t.vacant_for_rent;
    return { g: g, total: all, below: sum(g.below), above: sum(g.above), vacant: t.vacant_for_rent };
  }
  function surplusNote(h, pointTo, name) {
    if (!h) return 'Homes at this price, not spare homes: renters at other incomes rent them';
    // HUD's count finds no rentals at this rent (small places, rounded counts): say so instead of inventing who rents.
    if (!h.total) return 'Not spare homes. HUD counts no rentals priced for ' + h.g.label + ' in ' + (name || 'this place') + '. The two counts cover different years and HUD rounds small counts, so they can differ.';
    if (pointTo) return 'Not spare homes: HUD\u2019s count for rents priced for ' + h.g.label + ' is in the ' + pointTo + ' note above';
    var who = [], mid = h.total - h.above - h.below - h.vacant;
    if (h.above) who.push(num(h.above) + ' rented by households ' + h.g.aboveLabel);
    if (h.below) who.push(num(h.below) + ' by households ' + h.g.belowLabel + ', who likely pay more than 30% of income');
    if (mid) who.push(num(mid) + ' by households ' + h.g.inLabel);
    return 'Not spare homes. HUD counts ' + num(h.total) + ' rentals priced for ' + h.g.label + ' in ' + (name || 'this place') +
      (who.length ? ': ' + who.join('; ') : '') + (h.vacant ? '; ' + num(h.vacant) + ' vacant for rent' : '; none vacant for rent') + '.';
  }
  function whoRents(f, d, name, o) {
    var aa = d && d.aa, rec = aaRec(f, d);
    var byRent = rec && rec.homes_by_rent, t = byRent && byRent['50to80'];
    if (!t || !t.rented_by) return '';
    var by = t.rented_by, ok = function (v) { return typeof v === 'number' && isFinite(v) && v >= 0; };
    var parts = ['le30', '30to50', '50to80', '80to100', 'over100'];
    if (!parts.every(function (k) { return ok(by[k]); }) || !ok(t.vacant_for_rent)) return '';
    var below = by.le30 + by['30to50'], mid = by['50to80'], above = by['80to100'] + by.over100;
    var total = below + mid + above + t.vacant_for_rent;
    if (!total) return '';
    // Every vacant-for-rent home counts, including those HUD does not split by rent (no complete kitchen or
    // plumbing, Table 14B est2): leaving them out would say "none vacant" where HUD reports some (Codex, HA #2881).
    var vacAll = Object.keys(byRent).reduce(function (s, k) { return s == null || !ok(byRent[k].vacant_for_rent) ? null : s + byRent[k].vacant_for_rent; }, 0);
    vacAll = vacAll == null || !ok(rec.vacant_for_rent_not_split_by_rent) ? null : vacAll + rec.vacant_for_rent_not_split_by_rent;
    var vintage = aa.meta && aa.meta.vintage ? ' ' + String(aa.meta.vintage).replace('-', '\u2013') : '';
    return '<p class="gap-who"><strong>Who rents the homes priced for 50\u201380% AMI?</strong> HUD counts ' + esc(num(total)) + ' rentals at that price in ' + esc(name || 'this place') + ': ' +
      esc(num(below)) + ' rented by households at or below 50% AMI, who likely pay more than 30% of income; ' + esc(num(mid)) + ' by households at 50\u201380%; ' + esc(num(above)) + ' by households above 80%' +
      (t.vacant_for_rent ? '; ' + esc(num(t.vacant_for_rent)) + ' vacant for rent' : '') + '. ' +
      (vacAll == null ? '' : vacAll === 0 ? 'No rental stood vacant for rent at any price. ' : esc(num(vacAll)) + ' rentals stood vacant for rent across all prices. ') +
      // paul 27 Dec 2026 (plan step 2, QA fix): only where buying is out of reach, and only as a likely reason.
      (o && o.pricedOut && above > 0 ? 'Buying is out of reach here, so some of the ' + esc(num(above)) + ' households above 80% AMI in these rentals might otherwise own; COHO can’t tell who. ' : '') +
      '<span class="note">HUD sizes each income limit to the household, so its groups differ from the bars above. ' + srcLine([['HUD CHAS' + vintage + ', Tables 15C and 14B', SRC.chas]]) + '</span></p>';
  }

  // o.pricedOut: the page knows buying is out of reach here at 100% AMI (the Housing needs page reads the ownership
  // screen's class), so the HUD line below can say what that may mean for the higher earners in these rentals.
  function gapChart(f, at, d, o) {
    d = d || data;
    var cRec = f.rec && d && d.gapCounty && d.gapCounty.counties.filter(function (c) { return c.fips === f.rec.containing_county_fips; })[0];
    var county = cRec && cRec.fips !== f.rec.fips ? { name: cRec.county_name, households: cRec.households_le_ami_pct['30'], homes: cRec.units_priced_affordable_le_ami_pct['30'] } : null;
    var rows = bandsOwn(f.bands);
    var aRec = aaRec(f, d), seen = {}, hudSrc = d && d.aa ? srcLine([['HUD CHAS' + (d.aa.meta && d.aa.meta.vintage ? ' ' + String(d.aa.meta.vintage).replace('-', '\u2013') : '') + ', Table 15C', SRC.chas]]) : '';
    var max = Math.max.apply(null, rows.map(function (b) { return Math.max(b.households || 0, b.homes || 0); })) || 1;
    var name = f.rec && f.rec.place_name ? f.rec.place_name.replace(/ (town|city|CDP)$/, '') : null;
    var label = function (b) { return b.from == null ? 'Up to ' + b.band + '% AMI' : b.from + '\u2013' + b.band + '% AMI'; };
    var bar = function (cls, v, what, b) {
      var w = v == null ? 0 : Math.max(Math.max(v, 0) / max * 100, v > 0 ? 0.5 : 0);
      return '<div class="bar-row"><span class="bar ' + cls + '" style="width:calc((100% - 7rem) * ' + (w / 100).toFixed(4) + ')" title="' + esc(what + ', ' + label(b) + ': ' + num(v)) + '"></span>' +
        '<span class="bar-value">' + esc(num(v)) + '</span></div>';
    };
    var first = rows[0], lead = '', notes = [];
    if (first && first.households > 0 && first.homes != null) {
      var short = first.households - first.homes, r = first.homes / first.households * 10;
      var cr = county && county.households > 0 && county.homes != null ? county.homes / county.households * 10 : null;
      // "build both" (paul, 1 Dec): this chart is the Census count; its title says so beside HUD's on the same page.
      lead = 'On price alone (' + (gapChas(f.rec) ? 'HUD CHAS' : 'Census') + '), ' + (name || 'this place') + (short > 0 ? ' has ' + num(short) + ' more renter household' + (short === 1 ? '' : 's') + ' at or below 30% AMI than homes priced for them' : ' has as many homes priced for renters at or below 30% AMI as such renters') +
        ': ' + r.toFixed(1) + ' homes for every 10' + (cr != null ? ' (' + county.name + ': ' + cr.toFixed(1) + ')' : '') + '.';
    }
    // Gemini round 16, picks 1 and 2 (paul 11-05): the finding is the title, and the figure's label is the
    // finding plus its source, so a reader who sees only the graphic gets both.
    var what = 'Renter households and the homes priced for them, by income' + (name ? ', ' + name : '');
    return '<figure class="gap-chart"' + (lead ? ' aria-label="' + esc((global.LabTpl && global.LabTpl.alt || function (f, s) { return f + '. Source: ' + s + '.'; })(lead, gapChas(f.rec) ? 'HUD CHAS' : 'Census ACS, HUD')) + '"' : ' aria-labelledby="gap-chart-title"') + '>' +
      '<figcaption id="gap-chart-title"><strong>' + esc(lead || what) + '</strong>' + (lead ? '<span class="gap-what">' + esc(what) + '</span>' : '') + scope(at || f.at || AT.gap(false)) +
      '<span class="note">Each row is one income band. A home is priced for a band when its gross rent is no more than 30% of the band\u2019s income limit; renters with higher incomes can also rent it. Every home counted here is already rented, so more homes than renters in a band does not mean spare homes; who rents those homes is in the fold under the bars. Running totals, at or below each band, are under each label.</span></figcaption>' +
      '<ul class="legend"><li><span class="key households"></span>Renter households in the band</li><li><span class="key homes"></span>Homes priced for the band</li></ul>' +
      '<div class="gap-rows">' + rows.map(function (b) {
        // A row with more homes than renters gets a note on who rents those homes. The notes sit in one fold under
        // the chart, each led by its band, so the bars read as one short list on a phone (paul 5 Dec, "go text a+b").
        if (b.households != null && b.homes != null && b.homes > b.households) {
          var h = hudRentGroup(aRec, b.from, b.band), first = h ? seen[h.g.key] : null;
          if (h && !first) seen[h.g.key] = label(b);
          notes.push('<li class="gap-surplus"><b class="gap-band">' + esc(label(b)) + '</b> ' + esc(surplusNote(h, first, name)) + (h && !first ? ' ' + hudSrc : '') + '</li>');
        }
        return '<div class="gap-row"><p class="gap-band">' + esc(label(b)) + '<span class="note">' + (gapChas(f.rec) ? 'Reference rent ' : 'Rent ') + esc(b.fromRent == null ? 'up to ' + money(b.rent) : money(b.fromRent + 1) + '\u2013' + money(b.rent)) + '</span>' +
          '<span class="note gap-cum">At or below: ' + esc(num(b.cumHouseholds)) + (b.cumHouseholds === 1 ? ' renter, ' : ' renters, ') + esc(num(b.cumHomes)) + (b.cumHomes === 1 ? ' home' : ' homes') + '</span></p>' +
          '<div class="gap-bars">' + bar('households', b.households, 'Renter households', b) + bar('homes', b.homes, 'Homes priced for the band', b) + '</div></div>';
      }).join('') + '</div>' +
      (notes.length ? '<details class="gap-notes"><summary>Bands with more homes than renters: who rents them (' + notes.length + ')</summary><ul>' + notes.join('') + '</ul></details>' : '') +
      '<p class="metric-source">' + srcLine(gapSrcs(f.rec)) + '</p>' + whoRents(f, d, name, o) + '</figure>';
  }

  // Gemini round 10, pick B (paul 11-05): the affordability ladder, a strip under 200 px for the first phone
  // screen. Homes priced for renters per 100 renter households, at or below 30%, 50%, 80% and 100% AMI, read from
  // the same cumulative bands as the chart below it, with each value written on its bar (round 10, pick A).
  // paul, 25 Nov ("Add HUD bar + plain headline", after reading Bayfield's 167 per 100 at 50% AMI as enough homes):
  // the Census bars count every rental priced for the band, whoever rents it. hud, when given, is the place's HUD
  // CHAS affordable-and-available record (data/hna/chas_affordable_available.json, read by site/hna.js hudRecord):
  // a second bar at 30, 50 and 80% AMI counts only homes these renters can get, and leads the headline. Its
  // shortfall is homes_short_nested, which never falls as the band widens (Codex on HA #2997). A price bar at or
  // over 100 is not drawn green: priced is not available.
  // want 'story': return the HUD story band the headline tells (ladderWho's st), or null when the page has no HUD
  // story, so the place page can drop the Census shortfall it would otherwise repeat.
  // The price-only count leaves out homes rented for no cash rent; the matched minimum counts them, as the HNA summary
  // does (audit CX-58: Hinsdale County read "8 short" here and "no minimum shortfall" on its Housing needs page, with
  // the 9 no-cash-rent homes named only there). Said beside the price-only count when the two differ.
  function matchedNote(f, first, short) {
    var m = first && first.matched, nc = f && f.noCash;
    if (!(short > 0) || m == null || !(m < short) || !(nc > 0)) return '';
    return '. Counting the ' + num(nc) + ' ' + (f.noCashWords || 'homes rented for no cash rent') + ', ' + (m === 0 ? 'the count finds no minimum shortfall, which does not mean no need' : 'at least ' + num(m) + ' short');
  }
  // HUD's smallest sample worth a number: data/hna/jurisdiction-metrics-digest meta min_renters (HA #3574).
  var MIN_RENTERS = 50;
  function ladder(f, hud, want) {
    var steps = (f.bands || []).filter(function (b) { return ['30', '50', '80', '100'].indexOf(String(b.band)) > -1 && b.households > 0 && b.homes != null; });
    if (steps.length < 2) return '';
    var name = f.rec && f.rec.place_name ? f.rec.place_name.replace(/ (town|city|CDP)$/, '') : 'This place';
    var per = function (b) { return Math.round(b.homes / b.households * 100); };
    var ok = function (x) { return typeof x === 'number' && isFinite(x) && x >= 0; };
    var H = function (band) {
      var x = hud && hud.tiers && hud.tiers[String(band)];
      return x && ok(x.renter_households) && x.renter_households > 0 && ok(x.affordable_available_homes) ? x : null;
    };
    var hShort = function (x) { return ok(x.homes_short_nested) ? x.homes_short_nested : ok(x.homes_short) ? x.homes_short : null; };
    var hudRows = ['30', '50', '80'].map(function (k) { var x = H(k); return x && hShort(x) != null ? { band: k, x: x, short: hShort(x) } : null; }).filter(Boolean);
    var worst = hudRows.reduce(function (a, r) { return r.short > 0 && (!a || r.short >= a.short) ? r : a; }, null);
    var first = steps[0], short = first.households - first.homes;
    var priced = per(first) + ' homes for every 100 renter households at or below 30% AMI' + (short > 0 ? ', ' + num(short) + ' short' : '');
    var finding = worst && worst.x.renter_households < MIN_RENTERS ? name + ': HUD\u2019s sample here is too small to give a number for renters up to ' + worst.band + '% AMI. On price alone, ' + priced + '.'
      : worst ? name + ': about ' + num(worst.short) + ' rental homes short for renters up to ' + worst.band + '% AMI, counting only homes these renters can get (HUD). On price alone, ' + priced + '.'
      : hudRows.length ? name + ': ' + priced + ' on price; HUD finds no shortfall of homes these renters can get, up to ' + hudRows[hudRows.length - 1].band + '% AMI.'
      : name + ': ' + priced + (short > 0 ? ' on price alone' : '') + matchedNote(f, first, short);
    var hv = hud && hud.vintage ? hud.vintage : '';
    var srcs = gapSrcs(f.rec).concat(hudRows.length ? [['HUD CHAS ' + hv, SRC.chas]] : []);
    var who = hudRows.length ? ladderWho(steps, hud, hudRows, ok, per, name, f.bands) : null;
    if (want === 'story') return who ? who.st : null;
    // want 'head': the place page's own headline line and its HUD vintage, for the Home town card (new-visitor test,
    // 6 Dec 2026: the card showed rent and income but not how many homes the place is short).
    if (want === 'head') return who ? { text: who.head, st: who.st, vintage: hv } : null;
    // want 'pair': the two named counts' one-line title (HUD and Census for the story band), for pages that lead with
    // the shortfall in words (free report, Rental market check, county Summary), so every page leads the same way
    // (figure check 21 Dec 2026, fix 1; paul 22 Dec "go on the figure fixes").
    if (want === 'pair') return who && who.pair ? { title: who.pair.title, st: who.st, vintage: hv } : null;
    // want 'bands' (Recommendation, paul 21 Dec 2026 option B): keep the per-band strip (every band, the Census bar and,
    // at 30, 50 and 80% AMI, HUD's thin bar), led by the two named counts for the story band and the range between them.
    var pairFirst = want === 'bands' && who && who.pair ? who.pair : null;
    if (pairFirst) finding = pairFirst.title + '.';
    if (who && !pairFirst) return '<figure class="ladder has-hud ladder-who" aria-label="' + esc((global.LabTpl && global.LabTpl.alt || function (f, s) { return f + '. Source: ' + s + '.'; })(who.head + ' ' + who.story, gapChas(f.rec) ? 'HUD CHAS' : 'HUD CHAS, Census ACS')) + '">' +
      // Plain words on first use (audit CP-11, 17 Dec 2026): the headline is the first thing a phone shows, so the
      // acronyms in it are spelled out under it, by the shared list every page head uses.
      '<figcaption><strong>' + esc(who.head) + '</strong>' + (global.LabTpl && global.LabTpl.firstTerms ? global.LabTpl.firstTerms(who.head) : '') + '</figcaption>' + who.body + '<p class="metric-source">HUD CHAS counts of renter households, of rentals by rent and who rents them, and of homes vacant for rent. ' +
      'Each band includes every lower income, and its shortfall never falls as the band widens. The price-only column is ' + (gapChas(f.rec) ? 'HUD CHAS' : 'Census ACS') + '. Small places carry wide margins. ' +
      srcLine(srcs) + '</p></figure>';
    // Homes short never falls as the band widens (paul, 25 Nov 2026: one rule on every page; Codex whole-site review W1,
    // 6 Dec 2026): each row shows the band's nested shortfall (placeFacts' shortNested, the HNA's own figure), not the
    // band's raw count, so this strip on Recommendation and the county overview agrees with the HNA. The per-100 ratio stays raw.
    var w = function (v) { return Math.min(100, v / 1.5).toFixed(1); };
    return '<figure class="ladder' + (hudRows.length ? ' has-hud' : '') + '" aria-label="' + esc((global.LabTpl && global.LabTpl.alt || function (f, s) { return f + '. Source: ' + s + '.'; })(finding, gapChas(f.rec) ? 'HUD CHAS' : hudRows.length ? 'Census ACS, HUD CHAS' : 'Census ACS, HUD')) + '">' +
      '<figcaption><strong>' + esc(finding) + '</strong></figcaption>' + (pairFirst ? pairFirst.html : '') +
      // "Homes short" as dots (Gemini round 5, question 19; big visual pass 11-06): 100 renter households at or below
      // 30% AMI, filled where a home is priced for them. Desktop only; the bars carry the same figure on a phone.
      '<div class="ladder-dots" aria-hidden="true"><span class="ld-grid">' + (function () { var k = Math.min(100, per(first)), o = ''; for (var i = 0; i < 100; i++) o += '<i' + (i < k ? ' class="on"' : '') + '></i>'; return o; })() + '</span>' +
      '<span class="ld-key"><span><i class="on"></i>a home priced for them</span><span><i></i>no home priced for them</span><span>per 100 renter households, ≤30% AMI</span></span></div>' +
      '<ul class="ladder-rows" aria-hidden="true">' + steps.map(function (b) {
        var v = per(b), own = b.ownShortfall, gap = b.shortfall != null ? b.shortfall : Math.max(0, b.households - b.homes), x = H(b.band), hs = x ? hShort(x) : null;
        var hp = x ? Math.round(x.affordable_available_homes / x.renter_households * 100) : null;
        return '<li><span class="ladder-l">≤' + esc(String(b.band)) + '% AMI</span><span class="ladder-t"><span class="ladder-b' + (v < 100 ? ' is-short' : ' is-priced') + '" style="width:' + w(v) + '%"></span><span class="ladder-100" title="100 homes per 100 renters"></span></span>' +
          '<span class="ladder-v"><b>' + v + '</b> per 100 priced' + (gap > 0 ? ' · ' + esc(num(gap)) + ' short' + (own != null && gap > own ? ', counting the gap at lower incomes' : '') : '') + '</span>' +
          (x ? '<span class="ladder-t ladder-t-hud"><span class="ladder-b ladder-b-hud' + (hp < 100 ? ' is-short' : '') + '" style="width:' + w(hp) + '%"></span><span class="ladder-100"></span></span>' +
            '<span class="ladder-v ladder-v-hud"><b>' + hp + '</b> per 100 they can get' + (hs > 0 ? ' · ' + esc(num(hs)) + ' short' + (ok(x.homes_short) && hs > x.homes_short ? ', counting the gap at lower incomes' : '') : '') + ' (HUD)</span>' : '') + '</li>';
      }).join('') + '</ul>' + (hudRows.length ? '<p class="note ladder-note">Over 100 on price means homes at that price exist, not that these renters can get them: higher-income households rent many. The thinner bar counts only homes vacant or rented by renters at that income.</p>' : '') + '<p class="metric-source">' + (hudRows.length
        ? 'Thick bar: homes priced for renters per 100 renter households at or below each income, whoever rents them (' + (gapChas(f.rec) ? 'HUD CHAS, price alone' : 'Census') + '). Thin bar: homes affordable and available to those renters, vacant or rented by them (HUD CHAS, at 30, 50 and 80% AMI; both shortfalls never fall as the income band widens). Small places carry wide margins. The black tick is 100. '
        : 'Homes priced for renters per 100 renter households, at or below each income, whoever rents them; over 100 means homes at that price exist, not that these renters can get them. Homes short never falls as the income band widens. The black tick is 100. HUD’s count of homes affordable and available to these renters is under What households can afford. ') +
      srcLine(srcs) + '</p></figure>';
  }

  // paul, 26 Nov ("this chart is hard to read ... hard to tell that there are houses that are filled by others, the
  // total number seems unknown") and 27 Nov walkthrough ("It is even confusing to me ... those with more income are
  // living in less expensive housing"): where HUD's record carries who rents each home (homes_by_rent), the ladder tells
  // one story. The headline is HUD's shortfall at the lowest band that reaches it; one plain sentence says how many
  // rentals are priced for those renters and how many higher earners rent; one pair of bars draws that band; a table
  // gives every band; the Census price-only count folds away. Display only: priced is the sum of HUD's rent tiers at or
  // below the band, "rented by higher earners" is priced minus affordable_available_homes, and the short column is the
  // never-falls homes_short_nested. Returns null when any count is missing or does not add up, and the ladder falls
  // back to its per-100 bars.
  // The Census price-only shortfall at a band, never falling as the band widens (the same rule as shortNested): the
  // largest of renter households minus homes priced for them at or below the band. null when the band is missing.
  function censusShort(bands, band) {
    var own = (bands || []).filter(function (b) { return String(b.band) === String(band); })[0];
    if (!own || own.households == null || own.homes == null) return null;
    return (bands || []).reduce(function (m, b) {
      return +b.band <= +band && b.households != null && b.homes != null ? Math.max(m, b.households - b.homes) : m;
    }, 0);
  }
  function ladderWho(steps, hud, hudRows, ok, per, name, bands) {
    var wr = bands && bands[0] && bands[0].rec; // this place's gap record, for its own source
    var byRent = hud && hud.byRent, tiers = { '30': ['le30'], '50': ['le30', '30to50'], '80': ['le30', '30to50', '50to80'] };
    if (!byRent) return null;
    var rows = [], bad = false;
    hudRows.forEach(function (r) {
      var x = r.x, priced = 0;
      tiers[r.band].forEach(function (t) {
        var y = byRent[t], by = y && y.rented_by;
        if (!by || !ok(y.vacant_for_rent)) { bad = true; return; }
        ['le30', '30to50', '50to80', '80to100', 'over100'].forEach(function (g) { if (!ok(by[g])) bad = true; else priced += by[g]; });
        priced += y.vacant_for_rent;
      });
      if (priced < x.affordable_available_homes) bad = true;
      // Renters in the band living in homes priced above it (Table 15C): where those without a home they can get live.
      var above = 0;
      ['le30', '30to50', '50to80', 'over80'].slice(tiers[r.band].length).forEach(function (t) {
        var by = byRent[t] && byRent[t].rented_by;
        ['le30', '30to50', '50to80'].slice(0, tiers[r.band].length).forEach(function (g) { if (by && ok(by[g])) above += by[g]; });
      });
      rows.push({ band: r.band, hh: x.renter_households, get: x.affordable_available_homes, priced: priced, others: priced - x.affordable_available_homes, short: r.short, own: ok(x.homes_short) ? x.homes_short : null, census: censusShort(bands, r.band),
        above: above, moe: ok(x.homes_short_nested_moe_90) ? x.homes_short_nested_moe_90 : null });
    });
    if (bad || !rows.length) return null;
    var n = function (v) { return esc(num(v)); }, at = function (band) { return 'at or below ' + band + '% AMI'; };
    var top = Math.max.apply(null, rows.map(function (r) { return r.short; }));
    // The story band: the lowest band whose shortfall is the largest, where the band's own count is that shortfall, so
    // renters = homes left for them + short holds on its face. With no shortfall anywhere, the widest band, the one the
    // headline names, so the headline, the bars and the story all describe the same renters (audit CP-04, 17 Dec 2026:
    // Lake City's headline named the 80% band while its counts were the 30% band's).
    var st = top <= 0 ? rows[rows.length - 1] : rows.filter(function (r) { return r.short === top && r.own === r.short; })[0] || rows[0];
    // paul, 3 Dec 2026 (decision card, "Build B as mocked"): the fairer line. The headline is HUD's count of homes
    // short in plain words; it no longer says "enough low-rent homes on paper" (in 102 of the 106 towns that read it,
    // homes and households were closer than HUD's margin), "low-rent" (80% of a resort county's median is not low)
    // or "can't get" (most of these renters rent pricier homes). The story gives the counts, the burden line and a
    // likely range COHO works out from HUD's CHAS margins; where the range reaches 0 the headline says the sample is small.
    var upto = function (band) { return 'earning up to ' + (band === '50' ? 'half' : band + '%') + ' of the area\u2019s median income'; };
    // Figure check 21 Dec 2026 (paul "go on the figure fixes", fix 4): the headline names its income band. "Lowest-income"
    // meant 30%, 50% or 80% AMI by place, and Home's statewide card uses it for 30% only.
    var who = 'renters ' + upto(st.band);
    var r10 = function (v) { return Math.round(v / 10) * 10; };
    var lo = st.moe != null ? Math.max(0, r10(st.short - st.moe)) : null, hi = st.moe != null ? r10(st.short + st.moe) : null;
    var small = st.short > 0 && lo === 0;
    // Low count check (paul 30 Dec 2026, "use the low count labels"; HA #3574's digest rule): under 50 renter households
    // in the band, HUD's sample gives no number worth reading, so none is shown, only what the sample is.
    var tiny = st.hh < MIN_RENTERS;
    var homes = num(st.short) + ' rental home' + (st.short === 1 ? '' : 's');
    var head = tiny ? name + ': HUD\u2019s sample here is too small to give a number for renters ' + upto(st.band) + ' (fewer than ' + MIN_RENTERS + ' renter households).'
      : st.short <= 0 ? name + ': HUD counts no shortfall of rental homes its renters ' + upto(st.band) + ' (AMI) can afford and get.'
      : small ? name + ' may be short about ' + homes + ' its ' + who + ' can afford and get, but HUD\u2019s sample here is small.'
      : name + ' is short about ' + homes + ' its ' + who + ' can afford and get.';
    // HUD's own cost burden for the same renters (Table 7, the place file the Afford tab's burden chart reads), only
    // where its households are the shortfall's households.
    var bt = { '30': ['lte30'], '50': ['lte30', '31to50'], '80': ['lte30', '31to50', '51to80'] }[st.band], bu = hud.burden;
    var bsum = function (k) { return bu ? bt.reduce(function (a, t) { return a + (bu[t] && ok(bu[t][k]) ? bu[t][k] : NaN); }, 0) : NaN; };
    var bTot = bsum('total'), b30 = bsum('cost_burdened_30pct'), b50 = bsum('cost_burdened_50pct');
    var burden = isFinite(bTot) && isFinite(b30) && isFinite(b50) && Math.round(bTot) === st.hh && st.hh > 0
      ? ' ' + num(Math.round(b30)) + ' of the ' + num(st.hh) + ' pay more than 30% of income for housing; ' + num(Math.round(b50)) + ' pay more than half.' : '';
    var story = tiny ? 'With so few renters in HUD\u2019s sample, its counts here move by more than any shortfall. The 10-year count of homes needed, above, does not rest on this sample.' : num(st.priced) + ' rental' + (st.priced === 1 ? ' is' : 's are') + ' priced for its ' + num(st.hh) + ' renter households ' + upto(st.band) + '.' +
      (st.others > 0 ? ' Higher earners rent ' + num(st.others) + ' of them, leaving ' + num(st.get) + '.' : ' Higher earners rent none of them.') +
      (st.short > 0 ? (st.above >= st.short / 2 ? ' Renters without one still live here, mostly in homes priced above what they can afford.'
        : ' Renters without one still live here, in homes priced above what they can afford or in homes HUD does not price (no full kitchen or plumbing).') : '') +
      burden;
    // COHO works the range out; HUD publishes no margin for the shortfall (QA 6 Dec 2026, F3), so it is labelled COHO's.
    // paul 30 Dec 2026 (card, "Margin line where range hits 0"): a low end of 0 came from cutting the margin at zero,
    // not from evidence, so where the range reaches 0 the line gives the margin instead of a range.
    // Where the low end rounds to 0 but the margin is narrower than the count, the range is kept, its low end "under 10".
    var wide = small && st.moe >= st.short;
    var range = !tiny && st.short > 0 && st.moe != null ? '<p class="lw-moe">' + esc(small && !wide
      ? 'COHO estimate from HUD CHAS data: likely under 10 to ' + num(hi) + ' homes short (approximate 90% range).'
      : wide
      ? 'HUD\u2019s sample here is small: COHO\u2019s margin on this count, about \u00b1' + num(Math.max(10, r10(st.moe))) + ' homes (approximate 90%, from HUD CHAS margins), is wider than the count, so the true number could be well above or below it.'
      : 'COHO estimate from HUD CHAS data: likely ' + num(lo) + ' to ' + num(hi) + ' homes short (approximate 90% range).') + '</p>' : '';
    // paul, 4 Dec 2026 ("show it, don't write it"; visual redesign, Home and place page first): the two bars share one
    // scale and both start with the homes left for this band, so the green parts line up and the rest of the renter bar
    // is what is left over: the shortfall where the story band's count holds on its face (renters = left + short).
    var max = Math.max(st.hh, st.priced) || 1, pct = function (v) { return (Math.max(v, 0) / max * 100).toFixed(1) + '%'; };
    var met = Math.min(st.get, st.hh), without = Math.max(st.hh - met, 0), isShort = without > 0 && without === st.short;
    var bars = '<div class="lw-bars" aria-hidden="true">' +
      '<div class="lw-row"><span class="lw-rl">Homes priced for them</span><span class="lw-track"><i class="lw-get" style="width:' + pct(st.get) + '"></i><i class="lw-oth" style="width:' + pct(st.others) + '"></i></span><b class="lw-n">' + n(st.priced) + '</b></div>' +
      '<div class="lw-row"><span class="lw-rl">Renter households</span><span class="lw-track"><i class="lw-get" style="width:' + pct(met) + '"></i><i class="lw-hh" style="width:' + pct(without) + '">' + (without / max >= 0.2 ? '<em>' + (isShort ? n(without) + ' short' : n(without)) + '</em>' : '') + '</i></span><b class="lw-n">' + n(st.hh) + '</b></div>' +
      '<ul class="lw-key"><li><i class="lw-get"></i>Left for them: ' + n(st.get) + '</li><li><i class="lw-oth"></i>Rented by higher earners: ' + n(st.others) + '</li>' + (without > 0 ? '<li><i class="lw-hh"></i>' + (isShort ? 'Short' : 'Without one') + ': ' + n(without) + '</li>' : '') + '</ul></div>';
    var lifted = rows.filter(function (r) { return r.own != null && r.short > r.own; });
    var hasCensus = rows.some(function (r) { return r.census != null; });
    var table = '<table class="lw-table" data-nosort><caption>Every income band</caption><thead><tr><th scope="col">Renters</th><th scope="col">Households</th><th scope="col">Homes priced for them</th><th scope="col">Higher earners rent</th><th scope="col">Left for them</th><th scope="col">Short (HUD)</th>' + (hasCensus ? '<th scope="col">Short on price alone' + (gapChas(wr) ? '' : ' (Census)') + '</th>' : '') + '</tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr' + (r === st ? ' class="is-story"' : '') + '><th scope="row">≤' + r.band + '% AMI</th><td data-l="Households">' + n(r.hh) + '</td><td data-l="Homes priced for them">' + n(r.priced) + '</td><td data-l="Higher earners rent">' + n(r.others) + '</td><td data-l="Left for them">' + n(r.get) + '</td><td class="lw-s" data-l="Short (HUD)">' + (r.short > 0 ? n(r.short) + (r.own != null && r.short > r.own ? '*' : '') : '0') + '</td>' +
          (hasCensus ? '<td class="lw-c" data-l="Short on price alone' + (gapChas(wr) ? '' : ' (Census)') + '">' + (r.census == null ? '\u2014' : n(r.census)) + '</td>' : '') + '</tr>';
      }).join('') + '</tbody></table>' +
      (lifted.length ? '<p class="note lw-why">* Short never falls as income rises: homes priced for higher incomes cost too much for poorer renters, so ' + lifted.map(function (r) {
        var src = rows.filter(function (q) { return rows.indexOf(q) < rows.indexOf(r) && q.own === r.short; })[0];
        return src ? 'the gap ' + at(src.band) + ' carries up to \u2264' + r.band + '%' : 'a gap at a lower income carries up to \u2264' + r.band + '%';
      }).join('; ') + '.</p>' : '');
    // paul, 28 Nov ("how do we know this? please make it clear"): where every number comes from, in one line.
    var how = '<details class="lw-howf"><summary>How we know</summary><p class="lw-how"><strong>How we know:</strong> HUD\u2019s CHAS counts for ' + esc(String(hud.vintage || '2019-2023').replace('-', '\u2013')) + ', built from the Census Bureau\u2019s American Community Survey. ' +
      'They count renter households by income, rentals by rent, and the income of the household living in each rental. A home is priced for a band when its rent is no more than 30% of the band\u2019s income limit. ' +
      'HUD rounds most counts to the nearest 5, and small towns carry wide margins.' + (range ? ' The likely range is COHO\u2019s estimate, not HUD\u2019s: HUD publishes no margin for the shortfall itself. COHO combines HUD\u2019s margin for each CHAS count the shortfall rests on by the Census Bureau\u2019s rule for sums (the square root of the sum of the squared margins). Homes HUD does not split by rent are counted in full, so the range errs wide.' : '') + '</p></details>';
    // paul, 1 Dec ("WHY NOT BOTH AND WHY THEY DIFFER?", then "build both"): the two counts sit side by side in the
    // table above, and this says why they differ. It replaces the Census shortfall that the Overview finding, the two
    // "Homes short" glance cards and the share card each repeated lower on the page.
    var cName = gapChas(wr) ? 'The price-only count' : 'The Census count';
    var census = hasCensus ? '<div class="lw-two"><p><strong>Two counts, and why they differ.</strong> Both count renters by income as a share of area median income (AMI), which HUD sets for the county. HUD\u2019s count is the one to quote: it asks whether these renters can get a home. ' +
      cName + ' asks only whether homes at that price exist.</p><ul>' +
      '<li><strong>Who rents the home.</strong> HUD counts a home only if it is vacant or rented by a household in the band. ' + cName + ' takes every home priced for the band, whoever rents it.</li>' +
      (gapChas(wr) ? '<li><strong>Same households, limits and years.</strong> Since 29 December 2026 both counts come from HUD\u2019s CHAS tables for ' + esc(String(hud.vintage || '2019-2023').replace('-', '\u2013')) + ', with income limits sized to each household, so who rents the home is the only difference.</li>' :
      '<li><strong>Household size.</strong> HUD sets each household\u2019s income limit by its size. The Census count uses the four-person limit for every renter, so it puts more one- and two-person households in the lowest bands.</li>' +
      '<li><strong>Years.</strong> HUD\u2019s counts cover ' + esc(String(hud.vintage || '2019-2023').replace('-', '\u2013')) + '; the Census count covers 2020\u20132024.</li>') +
      '</ul><p class="note">' + (gapChas(wr) ? 'Price-only shortfall' : 'Census price-only shortfall') + ': renter households minus homes priced for them, at or below each band, never falling as the band widens. Each band\u2019s detail is under Show the numbers.</p></div>' : '';
    // One answer, one next step (paul 2 Dec 2026, "build 1 to 3"): the story band, its bars and how we know stay open;
    // every band and the Census count beside HUD's fold under one summary, so the first screen holds one answer.
    var more = '<details class="lw-bands"><summary>Every income band' + (hasCensus ? ', with the ' + (gapChas(wr) ? 'price-only' : 'Census') + ' count beside HUD\u2019s' : '') + '</summary>' + table + census + '</details>';
    // Need-vs-market audit F1 (paul card 20 Dec 2026, "Fixes now, new parts in redesign"): three different "short"
    // counts sit on a place's pages (this HUD price gap, the 10-year count's DOLA crowding-and-vacancy test, the market
    // check's Census price-only gap). Say once, beside this one, that it is a price gap today, not homes to build.
    // paul 24 Dec 2026 (Fruita, "Build all three"): say what the leak to higher earners means for what closes the gap,
    // and that the 10-year count does not include these renters, so the two are read apart, never added.
    var leak = st.others > 0 && st.priced > 0 ? Math.round(st.others / st.priced * 10) : 0;
    var notCount = st.short > 0 ? '<p class="note lw-not">This is a gap in price today, for renters already here. It is not the number of homes to build: the 10-year count of homes needed answers that, and it does not include these renters, so the two are read apart, not added.' +
      (leak >= 1 ? ' Higher earners rent about ' + leak + ' in 10 of the homes priced for them, so new homes at these rents without income limits reach fewer of these renters than are built; homes with rents and incomes held to their level close the gap one for one.' : '') + '</p>' : '';
    // paul 21 Dec 2026 (option B, "b"): both counts side by side, each named, with one line on why they differ, for
    // the story band, open on the page; the per-band table and the long explanation stay in the fold under it. The
    // Census line is the same price-only count the Recommendation strip draws, so the two pages now agree on their face.
    var cb = (bands || []).filter(function (b) { return String(b.band) === String(st.band); })[0];
    var pair = null;
    if (!tiny && cb && cb.households > 0 && cb.homes != null && st.census != null) {
      var hp = Math.round(st.get / st.hh * 100), cp = Math.round(cb.homes / cb.households * 100);
      var lo2 = Math.min(st.short, st.census), hi2 = Math.max(st.short, st.census);
      var vint = String(hud.vintage || '2019-2023').replace('-', '\u2013');
      var pw = function (v) { return Math.min(100, v / 1.5).toFixed(1); };
      var line = function (cls, label, src, v, sh, extra) {
        return '<li class="lw-p lw-p-' + cls + '"><span class="lw-pl"><strong>' + esc(label) + '</strong><span class="note">' + esc(src) + '</span></span>' +
          '<span class="lw-pt" aria-hidden="true"><i style="width:' + pw(v) + '%"></i><span class="ladder-100"></span></span>' +
          '<span class="lw-pv"><b>' + v + '</b> per 100 \u00b7 ' + (sh > 0 ? n(sh) + ' short' : 'none short') + esc(extra) + '</span></li>';
      };
      var why = 'Why they differ: ' + (st.others > 0 ? 'HUD finds higher earners rent ' + num(st.others) + ' of the ' + num(st.priced) + ' homes priced for these renters; ' : 'HUD counts only homes vacant or rented by these renters; ') +
        (gapChas(wr) ? 'the price-only count takes every home at that price, from the same HUD tables.'
          : 'the Census count takes every home at that price, and counts ' + num(cb.households) + ' renter households in this band to HUD\u2019s ' + num(st.hh) + ', because it applies one four-person income limit to every household.');
      var title = hi2 === lo2 ? name + ': ' + (lo2 > 0 ? 'about ' + num(lo2) + ' homes short' : 'no shortfall') + ' for renters up to ' + st.band + '% AMI, by both counts'
        : name + ': ' + num(lo2) + ' to ' + num(hi2) + ' homes short for renters up to ' + st.band + '% AMI, depending on how they are counted';
      pair = { title: title, html: '<div class="lw-pair"><p class="lw-pair-h"><strong>Two counts for renters up to ' + esc(st.band) + '% AMI</strong></p><ul class="lw-pairs">' +
        line('hud', 'Homes these renters can get', 'HUD CHAS ' + vint + ', income limit sized to the household', hp, st.short, st.short > 0 && lo != null ? (small && !wide ? ' (under 10 to ' + num(hi) + ')' : small ? ' (margin \u00b1' + num(Math.max(10, r10(st.moe))) + ')' : ' (' + num(lo) + ' to ' + num(hi) + ')') : '') +
        line('cen', 'Homes priced for them, whoever rents', gapChas(wr) ? 'HUD CHAS ' + vint + ', price alone' : 'Census ACS 2020\u20132024, one four-person income limit', cp, st.census, (st.census > 0 && st.census > cb.households - cb.homes ? ', counting the gap at lower incomes' : '') + (st.census > 0 ? ' (no margin published)' : '')) +
        '</ul><p class="note lw-pair-why">' + esc(why) + '</p></div>' };
    }
    return { st: st, tiny: tiny, head: head, story: story, pair: pair, body: (tiny ? '' : bars) + '<p class="lw-story">' + esc(story) + '</p>' + (tiny ? '' : notCount) + range + (pair ? pair.html : '') + how + more }; // picture first, then the words (4 Dec 2026)
  }

  // The one shortfall lead every page uses (figure check 21 Dec 2026, fix 1): HUD's count and the Census price-only
  // count for the same renters, each named, as the place page's pair shows them. null where the place has no complete
  // HUD record or Census band, and the page keeps its own Census line, labelled price alone.
  function shortLead(f, d) {
    var hud = f && hudFor(f, d), p = hud ? ladder(f, hud, 'pair') : null;
    if (!p) return null;
    var v = String(p.vintage || '2019-2023').replace('-', '\u2013');
    // Codex on HA #3459 (P1): the title's range is sorted low to high, so each count is named with its own number here
    // (Mesa reads HUD first, Denver Census first).
    var sh = function (x) { return x > 0 ? num(x) + ' short' : 'none short'; };
    return { text: p.title + '. HUD (CHAS ' + v + '): ' + sh(p.st.short) + ', counting only homes these renters can get, with income limits sized to each household. ' + (gapChas(f && f.rec) ? 'Price alone (same HUD tables): ' + sh(p.st.census) + ', counting every home priced for them.' : 'Census (ACS 2020\u20132024): ' + sh(p.st.census) + ', counting every home priced for them, with one four-person limit.'),
      st: p.st, title: p.title };
  }

  function useHref(entry) {
    return '#/use?' + String(new URLSearchParams({ kind: 'place-reference', geoid: entry.geoid, label: entry.label, href: entry.href, from: location.hash || '#/' }));
  }

  // A place row: links to the lab place page; the figure underneath is the 30% AMI shortfall when published.
  function placeRow(entry, d) {
    var rec = d && d.gapPlace.places[entry.geoid];
    var s = rec ? shortfall(rec, '30', d.gapPlace.meta.gap_sign) : null;
    // HUD's own small-sample rule, as the place card reads it (MIN_RENTERS renter households at the band): below it
    // the search gives no count, never "no shortfall" (Codex QA F05, 31 Dec 2026; Haswell read "no shortfall" on 13).
    var hx = rec ? hudFor({ rec: rec }, d) : null, h30 = hx && hx.tiers && hx.tiers['30'];
    var thin = h30 && typeof h30.renter_households === 'number' && h30.renter_households < MIN_RENTERS;
    var line = rec ? num(rec.renter_households_total) + ' renter households' + (thin ? ' · too few for HUD to count a shortfall at or below 30% AMI'
      : s != null ? (s > 0 ? ' · ' + num(s) + ' short at or below 30% AMI' : ' · as many homes priced for renters at or below 30% AMI as such renters') + ' (' + (gapChas(rec) ? 'HUD CHAS' : 'Census') + ', price alone)' : '') : null;
    return '<li><a href="#/place/' + esc(entry.geoid) + '" data-route-path="' + esc(entry.path) + '">' + esc(entry.label) + '</a>' +
      (line ? '<p class="note">' + esc(line) + '</p>' : '') +
      '<a class="use-link" href="' + esc(useHref(entry)) + '">Save to a project</a></li>';
  }

  // County map: homes priced for renters at or below 30% AMI, for every 10 such renter households.
  // A ratio of two published counts; darker means fewer homes. The lab's one map ramp (graphics checklist C3),
  // light to dark; the lightest bin is as many homes as renters or more.
  var MAP_BINS = [
    { min: 10, label: '10 or more (as many homes as renters)', fill: 'var(--map-1)' },
    { min: 7, label: '7 to 9.9', fill: 'var(--map-2)' },
    { min: 5, label: '5 to 6.9', fill: 'var(--map-3)' },
    { min: 3, label: '3 to 4.9', fill: 'var(--map-4)' },
    { min: -Infinity, label: 'Under 3', fill: 'var(--map-5)' }
  ];
  // Statewide frame and projection from site/map-kit.js.
  var K = global.LabMap, MAP_W = K.W, MAP_H = K.H;
  function xy(c) { return K.x(c[0]).toFixed(1) + ' ' + K.y(c[1]).toFixed(1); }
  function per10(c) {
    var h = c.households_le_ami_pct && c.households_le_ami_pct['30'], u = c.units_priced_affordable_le_ami_pct && c.units_priced_affordable_le_ami_pct['30'];
    return h > 0 && u != null ? u / h * 10 : null;
  }
  function needMap(d) {
    var byFips = {};
    d.gapCounty.counties.forEach(function (c) { byFips[c.fips] = c; });
    var paths = d.counties.features.map(function (f) {
      var c = byFips[f.properties.GEOID], v = c ? per10(c) : null;
      var bin = v == null ? null : MAP_BINS.filter(function (b) { return v >= b.min; })[0];
      var rings = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      var tip = f.properties.NAMELSAD + ': ' + (v == null ? 'not published' : v.toFixed(1) + ' homes for every 10 renter households at or below 30% AMI (' + num(c.units_priced_affordable_le_ami_pct['30']) + ' homes, ' + num(c.households_le_ami_pct['30']) + ' households)');
      return '<a href="#/place/' + esc(f.properties.GEOID) + '"><path d="' + rings.map(function (poly) { return poly.map(function (ring) { return 'M' + ring.map(xy).join('L') + 'Z'; }).join(''); }).join('') + '" fill="' + (bin ? bin.fill : 'var(--paper)') + '"><title>' + esc(tip) + '</title></path></a>';
    }).join('');
    return '<figure class="need-map"><figcaption><strong>Homes priced for the lowest-income renters, by county</strong>' +
      '<span class="note">Homes renting for what households at or below 30% AMI can pay, for every 10 such renter households. Darker means fewer homes. Tap or point to a county for its figures; select it to open its needs assessment.</span></figcaption>' +
      '<div class="pm-frame"><svg viewBox="0 0 ' + MAP_W + ' ' + MAP_H + '" role="group" aria-label="Colorado counties shaded by homes priced for renters at or below 30% AMI, per 10 such households">' + paths + K.cities() + '</svg></div>' +
      '<ul class="need-key">' + MAP_BINS.map(function (b) { return '<li><span class="need-swatch" style="background:' + b.fill + '" aria-hidden="true"></span>' + esc(b.label) + '</li>'; }).join('') + '</ul>' +
      '<p class="note">Census ACS 2020\u20132024 and HUD FY2026 income limits, from the site\u2019s county gap file. Small counties have few such households and wide survey margins, so read their shades with care. County outlines: US Census TIGER.</p>' +
      (global.LabVizData ? global.LabVizData.block('Homes priced for the lowest-income renters, by county', ['County', 'Homes per 10 renter households at or below 30% AMI', 'Homes priced for them', 'Renter households at or below 30% AMI'],
        d.counties.features.map(function (f) {
          var c = byFips[f.properties.GEOID], v = c ? per10(c) : null;
          return [f.properties.NAMELSAD, v == null ? null : Math.round(v * 10) / 10, c ? c.units_priced_affordable_le_ami_pct['30'] : null, c ? c.households_le_ami_pct['30'] : null];
        }).sort(function (a, b) { return a[0] < b[0] ? -1 : 1; })) : '') + '</figure>';
  }

  // Catalog entry for a place, or one built for a county: the live site has no per-county page in the
  // catalog, only its HNA by GEOID.
  function countyEntries() {
    return data ? data.gapCounty.counties.map(function (c) {
      return { geoid: c.fips, label: c.county_name, role: 'county', hub: 'places', path: 'housing-needs-assessment.html?geoid=' + c.fips, href: LIVE + 'housing-needs-assessment.html?geoid=' + c.fips, status: 'current' };
    }) : [];
  }
  // The place a retired ID now is (Cañon City's old 0810270 is 0811810), or null: an old needs assessment address
  // with a retired ID opened the current place, and the place page does the same (Codex P2 on HA #2877).
  function retiredTo(geoid) {
    var a = data && data.aliases && data.aliases.aliases, to = a && /^\d{7}$/.test(String(geoid)) && Object.prototype.hasOwnProperty.call(a, geoid) ? a[geoid] : null;
    return to && Shell.catalog().entries.some(function (x) { return x.geoid === to; }) ? to : null;
  }
  // True while a county ID cannot be looked up yet because the county list is still loading, so a page
  // shows a loading line then, not "no Colorado place has the ID" (Codex rehearsal note, 4 Dec 2026).
  function entryPending(geoid) {
    return String(geoid).length === 5 && !data && !error;
  }
  function entryFor(geoid) {
    var e = Shell.catalog().entries.filter(function (x) { return x.geoid === geoid; })[0];
    if (e || String(geoid).length !== 5) return e || null;
    load();
    return countyEntries().filter(function (x) { return x.geoid === geoid; })[0] || null;
  }

  // The four abbreviations a first-time visitor meets on the Places pages, defined once where they first appear.
  var TERMS = '<span class="terms"><b>Terms:</b> <abbr title="census-designated place">CDP</abbr>, a community the Census counts that has no town government. ' +
    '<abbr title="American Community Survey">ACS</abbr>, the Census Bureau\u2019s yearly household survey. ' +
    '<abbr title="U.S. Department of Housing and Urban Development">HUD</abbr>, the federal housing department, which sets income limits. ' +
    '<abbr title="area median income">AMI</abbr>, the median family income for the area, set by HUD; 30% AMI is 30% of it.</span>';
  // For a visitor who has no place in mind yet: the live picker's three ways in, pointing at their lab pages.
  function notSure() {
    return '<h2>Don\u2019t know your jurisdiction yet?</h2>' +
      '<p class="note">Start from the statewide picture, find the places with the widest gaps, then come back here to open one.</p>' +
      '<ul class="route-list">' +
      '<li><a href="#/places/ranking">Compare all jurisdictions \u2192</a> <span class="access-tag">Members</span><p class="note">Every county, town and CDP ranked on need and opportunity (55% need, 45% opportunity).</p></li>' +
      '<li><a href="#/places/deep-dive">Colorado market overview \u2192</a><p class="note">Regional housing conditions, construction costs and how fast markets move.</p></li>' +
      '<li><a href="#/guide/lihtc-basics">What is a housing tax credit? \u2192</a><p class="note">A plain guide to the Low-Income Housing Tax Credit.</p></li>' +
      '</ul>';
  }
  // The three projects saved most recently in this browser, as the live picker shows them. Nothing leaves the browser.
  function recentProjects() {
    var P = global.LabProjects, list = [];
    try { list = P ? P.list() : []; } catch (e) { list = []; }
    var recent = list.slice().sort(function (a, b) { return String(b.savedAt || '').localeCompare(String(a.savedAt || '')); }).slice(0, 3);
    return { has: recent.length > 0, html: '<h2>Recent projects</h2>' + (recent.length ?
      '<ul class="route-list">' + recent.map(function (p) {
        return '<li><a href="#/project/' + esc(p.projectId) + '">' + esc(p.name) + ' \u2192</a><p class="note">' +
          esc((p.jurisdiction ? p.jurisdiction.name : 'No place picked yet') + (p.savedAt ? ' \u00b7 saved ' + String(p.savedAt).slice(0, 10) : ' \u00b7 not saved yet')) + '</p></li>';
      }).join('') + '</ul>' :
      '<p class="note">No projects in this browser yet. Projects you start from a place page are kept here, in this browser only, so you can pick up where you left off.</p>') };
  }

  function placesView(params) {
    var catalog = Shell.catalog();
    load();
    var q = params.get('q') || '';
    var all = catalog.entries.filter(function (e) { return e.hub === 'places'; });
    var profiles = countyEntries().concat(all.filter(function (e) { return e.role === 'generated-place'; }));
    var tools = all.filter(function (e) { return e.role !== 'generated-place'; });
    // Pages the lab has rebuilt open in the lab, not on the live site.
    var IN_LAB = { 'compare.html': '#/places/compare', 'hna-comparative-analysis.html': '#/places/ranking', 'local-incentives.html': '#/places/incentives', 'construction-commodities.html': '#/places/costs' };
    // Plain one-line notes in place of the live site's catalog blurbs (paul 11-06: say what each page answers).
    var NOTES = {
      'compare.html': 'Two to six places side by side on the needs assessment figures.',
      'hna-comparative-analysis.html': 'Every county, town and CDP ranked on housing need and access to services.',
      'colorado-deep-dive.html': 'Statewide: where tax credit homes went against need, and how rent has outrun income.',
      'article-co-housing-costs.html': 'Rents, prices, wages and permits for all 64 counties, mapped.',
      'census-dashboard.html': 'Apartments: how many, who rents them, and what renters pay.',
      'local-incentives.html': 'Which housing tools each county and town has on record.',
      'economic-dashboard.html': 'Rates, costs, permits and jobs that move a deal this year.',
      'construction-commodities.html': 'What apartment materials cost now against 2020.'
    };
    var byPath = {}; tools.forEach(function (e) {
      var n = NOTES[e.path] ? { note: NOTES[e.path] } : {};
      byPath[e.path] = IN_LAB[e.path] ? Object.assign({}, e, { href: IN_LAB[e.path], status: 'lab', note: e.note }, n) : Object.assign({}, e, n);
    });
    var named = {};
    var T = global.LabTpl;
    // The one headline for homes short at 30% AMI is HUD CHAS affordable-and-available, as on the lab's Home.
    var aa30 = data && data.aa && data.aa.statewide && data.aa.statewide.tiers ? data.aa.statewide.tiers['30'] : null;
    var aaYears = data && data.aa && data.aa.meta ? data.aa.meta.vintage : null;
    var coAcs = data && data.acsState && (data.acsState.data || []).filter(function (r) { return r.state_fips === '08'; })[0];
    var tl = global.LabUI.load({ tenure: 'data/hna/tenure-income.json' }), tf = tl.data && tl.data.tenure;
    var coTen = tf && tf.geos && tf.geos['08'];
    var coBuy = coAcs ? T.ownerGap(coAcs.median_home_value).buy : null;
    var buyShort = coBuy && coTen ? T.short(coBuy, coTen.renter) || null : null;
    var working = global.LabHna && global.LabHna.working ? global.LabHna.working() : null;
    // Clear sits with the picker, not on the step bar (one page top, 6 Dec 2026: the bar's Working-on line is the same
    // on every step page). It forgets the place this browser is working on.
    var pickClear = working ? '<p class="note pick-clear">Picked: ' + esc(working.label) + '. <button type="button" class="link-button" data-sp-clear="1">Clear it</button></p>' : '';
    var head = T.head({
      kind: 'hub', crumbs: [{ label: 'Home', href: '#/' }, { label: 'Town or county' }], title: 'Town or county',
      // Step 1's picker (UX re-test, 6 Dec 2026): the first line says what to do here.
      answer: 'Pick your town or county to start: type its name in the search box, or pick a county on the map. Each of the ' + num(profiles.length) + ' Colorado places shows its renters, homes and housing need.',
      meta: '<span class="scope-tag">Scope: Colorado, by county and place</span> Census ACS 2020\u20132024 with HUD FY2026 income limits.',
      step: { at: '#/places' },
      // The search opens the page, in the page top (redesign, 22 Dec 2026: a narrow card under the top left blank space).
      // The place picked sits with the search, as its state; Terms used on this page follow the county map, so the map
      // reaches a phone's first screen (whole-site review 23 Dec 2026).
      panel: Shell.searchBox('place-q', 'Find a town or county', q, 'For example Fruita or 0828745', 'Pick your town or county').replace('</form>', pickClear + '</form>')
    });
    var means = T.means([
      { text: 'Each place has its own count of renters and the homes priced for them, so the need you see is that town\u2019s or county\u2019s, not the state\u2019s.' }
    ]);

    var results = '';
    if (q) {
      var hits = profiles.filter(Shell.matches(q));
      results = '<p class="count" role="status">' + (hits.length === 0 ? 'No matches.' : hits.length > 25 ? 'Showing 25 of ' + hits.length + '. Type more to narrow the list.' : hits.length + (hits.length === 1 ? ' match.' : ' matches.')) + '</p>' +
        '<ul class="route-list">' + hits.slice(0, 25).map(function (e) { return placeRow(e, data); }).join('') + '</ul>';
    }

    var recent = !q ? recentProjects() : null;
    var side = !q ? (recent.has ? recent.html : notSure()) : '';
    var glance = '';
    if (!q && data) {
      var sign = data.gapCounty.meta.gap_sign;
      // By region, not one statewide list (paul, 26 Nov 2026: one list by count was all Front Range cities, COHO's deals
      // are mostly rural, and a top five of rural towns never reached the San Luis Valley). Six regions, each county in
      // one; the top three places in each, by count, each region's bars scaled to its own first place. Same figures.
      var REGIONS = global.LabUI.REGIONS;
      var regionOf = {};
      REGIONS.forEach(function (r, i) { r[1].split(' ').forEach(function (c) { regionOf['08' + c] = i; }); });
      var ranked = profiles.map(function (e) {
        var rec = data.gapPlace.places[e.geoid];
        return { e: e, s: rec ? shortfall(rec, '30', data.gapPlace.meta.gap_sign) : null, r: rec ? regionOf[rec.containing_county_fips] : null };
      }).filter(function (x) { return x.s != null && x.s > 0; }).sort(function (a, b) { return b.s - a.s; });
      var rankOl = function (list) {
        var max = list.length ? list[0].s : 1;
        return '<ol class="rank">' + list.map(function (x) {
          return '<li><a href="#/place/' + esc(x.e.geoid) + '" data-route-path="' + esc(x.e.path) + '">' + esc(x.e.label) + '</a>' +
            '<span class="rank-bar"><span class="bar households" style="width:' + (x.s / max * 100).toFixed(2) + '%" title="' + esc(x.e.label + ': ' + num(x.s) + ' more renters than homes') + '"></span></span>' +
            '<span class="bar-value">' + esc(num(x.s)) + '</span></li>';
        }).join('') + '</ol>';
      };
      glance = '<h2>Housing need by county: renters and owners</h2>' + (global.LabCountyNeed ? global.LabCountyNeed.figure(data, params) : needMap(data)) + T.terms(TERMS) +
        (side ? '<div class="start-side">' + side + '</div>' : '') + means +
        // Colorado as a whole lives on the Deep dive's Funding vs need tab (paul, 16 Nov 2026: statewide figures are not
        // much help on the page where a reader picks a place). One card links there; every figure and the "How this is
        // counted" note are in that section.
        (aa30 ? T.summary({ from: 'Colorado deep dive: renters, owners and homes, statewide', href: '#/places/deep-dive?tab=need&at=dd-fvn-ami',
          figures: [{ value: num(aa30.homes_short), label: 'Homes short for renters at or below 30% AMI, Colorado', tenure: 'Renters' },
            buyShort ? { value: '$' + num(buyShort), label: 'More a year than a typical renter household earns, to buy Colorado’s typical home', tenure: 'Buying a home' } : null],
          source: 'HUD CHAS ' + (aaYears || '') + (buyShort ? '; ACS ' + ((tf.meta && tf.meta.vintage) || '') + ' B25119 and B25077' : ''), sourceHref: 'https://www.huduser.gov/portal/datasets/cp.html',
          more: 'The statewide counts for renters and owners, both ways of counting renters, and why there is no “homes short” figure for buyers.' }) : '') +
        '<h2>Where renters at or below 30% AMI most outnumber the homes priced for them</h2>' +
        '<p class="note">Shortfall: renter households minus homes priced for them. The top three places in each region, by count, so larger places lead; the bars compare the places within a region.</p>' +
        '<div class="rank-pair">' + REGIONS.map(function (r, i) {
          var list = ranked.filter(function (x) { return x.r === i; }).slice(0, 3);
          return list.length ? '<div class="rank-region"><h3>' + esc(r[0]) + '</h3>' + rankOl(list) + '</div>' : '';
        }).join('') + '</div>' +
        '<p class="metric-source">Source: ' + srcLine(gapSrcs()) + '</p>' +
        '<details class="counted"><summary>Which counties are in each region</summary><ul>' + REGIONS.map(function (r) {
          return '<li><strong>' + esc(r[0]) + ':</strong> ' + esc(r[2]) + '</li>';
        }).join('') + '</ul></details>';
    } else if (!q && error) {
      glance = '<p class="callout">' + esc(error) + '</p>' + T.terms(TERMS) + (side ? '<div class="start-side">' + side + '</div>' : '');
    } else if (!q) {
      glance = '<p role="status" class="note">Loading Colorado figures…</p>' + T.terms(TERMS) + (side ? '<div class="start-side">' + side + '</div>' : '');
    }
    // With a search typed there is no map; Terms used on this page follow the results instead.
    if (q) glance = T.terms(TERMS);

    var groups = QUESTIONS.map(function (g) {
      var rows = g.paths.map(function (p) { named[p] = true; return byPath[p]; }).filter(Boolean);
      var fold = g.folded ? g.folded.paths.map(function (p) { named[p] = true; return byPath[p]; }).filter(Boolean) : [];
      return rows.length || fold.length ? '<h2>' + esc(g.title) + '</h2>' + (rows.length ? Shell.list(rows) : '') +
        (fold.length ? '<details class="counted"><summary>' + esc(g.folded.label) + '</summary><p class="note">' + esc(g.folded.note) + '</p>' + Shell.list(fold) + '</details>' : '') : '';
    }).join('');
    var rest = tools.filter(function (e) { return !named[e.path]; });

    // Saved projects sit under the first answer; with none yet, the short note goes to the foot of the page.
    // On a wide screen the search and its neighbour share one row (paul, 26 Nov 2026: a narrow search card beside an
    // empty half of the screen). The neighbour is the saved projects, or with none yet the three ways in for a visitor
    // with no place in mind; the other of the two keeps its place lower down. Each stacks under the search on a phone.
    // The search is in the page top; the three ways in for a visitor with no place in mind follow the county map.
    var start = '';
    // Deadlines for towns and counties, moved here from Home's old "Due next" (paul, 5 Dec 2026; site/home.js dueSection).
    var due = !q && global.LabDue ? global.LabDue.section('towns') : '';
    return head + start + results + glance + groups + (rest.length ? '<h2>More tools</h2>' + Shell.list(rest) : '') + due +
      (!q && recent.has ? notSure() : '') + (recent && !recent.has ? recent.html : '') +
      (!q ? '<p class="count">' + profiles.length + ' place profiles. Type a name above to find one.</p>' : '') +
      // The first link opens the place being worked on (member rehearsal, 13 Nov 2026: it read Fruita whatever
      // place was picked); with none picked it keeps the Fruita example.
      T.next('What to do next', [working ? { href: '#/place/' + encodeURIComponent(working.geoid), label: 'Open a needs assessment: ' + working.label + ' \u2192' } : null, { href: '#/places/ranking', label: 'See every place ranked', secondary: true }, { href: '#/market', label: 'Check a rental market', secondary: true }]);
  }

  function placeView(params, parts) {
    var catalog = Shell.catalog();
    var geoid = parts[1];
    var entry = catalog.entries.filter(function (e) { return e.geoid === geoid; })[0];
    var back = '<a class="back-link" href="#/places">← Town or county</a>';
    if (!entry) return back + '<h1>Place not found</h1><p class="lede">No Colorado place profile has the ID ' + esc(geoid) + '.</p>';
    load();
    if (error) return back + '<h1>' + esc(entry.label) + '</h1><p class="callout">' + esc(error) + '</p>';
    if (!data) return back + '<h1>' + esc(entry.label) + '</h1><p role="status" class="note">Loading figures…</p>';
    var f = placeFacts(geoid, data);
    var actions = '<div class="actions"><a class="button-link" href="' + esc(entry.href) + '">Open the full profile</a>' +
      '<a class="button-link secondary" href="' + esc(useHref(entry)) + '">Save to a project</a></div>';
    if (!f) return back + '<h1>' + esc(entry.label) + '</h1><p class="lede">This place has no row in the income and rent gap data.</p>' + actions;
    var c = f.county, countyName = c.county ? c.county.county_name : f.rec.containing_county_fips;
    var b30 = f.bands[0], b60 = f.bands[3];
    var rentVal = f.rent && f.rent.median_gross_rent != null ? money(f.rent.median_gross_rent) : null;
    var lte30 = c.chas && c.chas.renter_hh_by_ami.lte30;
    return back + '<h1>' + esc(entry.label) + '</h1>' +
      '<p class="lede">Renter housing need in ' + esc(entry.label) + ', in ' + esc(countyName) + '. Each figure names its source and year.</p>' + actions +
      '<h2>Who rents here, and what they can pay</h2><div class="metrics">' +
      card('Renter households (Census)', num(f.rec.renter_households_total), null, 'Census ACS 2020–2024', SRC.acsGap, AT.place) +
      card('Median gross rent', rentVal, rentVal ? null : 'The Census Bureau does not publish a median for this place.', 'Census ACS 2020–2024, B25064', SRC.acsRent, AT.place) +
      card('Area median income, family of four', money(f.rec.ami_4person), countyName + ' limit', 'HUD FY2026', SRC.hudIl, AT.countyLimit(countyName)) +
      card('Rent affordable at 60% AMI', money(b60.rent), '30% of the income limit, per month', 'HUD FY2026', SRC.hudIl, AT.countyLimit(countyName)) +
      '</div>' +
      '<h2>Renters and the homes priced for them</h2><div class="metrics">' +
      gapCard(b30) + gapCard(b60) +
      '</div>' + gapChart(f) +
      '<h2>Rents and existing affordable housing in ' + esc(countyName) + '</h2><div class="metrics">' +
      card('CHFA maximum rent, 2 bedrooms at 60% AMI', money(c.chfa60two), 'Gross rent, before the utility allowance', 'CHFA 2026, effective ' + data.chfa.meta.effective_date, data.chfa.meta.source_url, AT.countyLimit(countyName)) +
      card('HUD Fair Market Rent, 2 bedrooms', money(c.hud && c.hud.fmr.two_br), c.hud ? c.hud.fmr_area_name : null, 'HUD FY' + data.hud.meta.fiscal_year, data.hud.meta.url_fmr, AT.countyLimit(countyName)) +
      card('Tax credit properties in compliance, ' + countyName, num(c.properties), num(c.lowIncomeHomes) + ' low-income homes across the county', 'CHFA property list, ' + data.lihtc.fetchedAt.slice(0, 10), data.lihtc.source, AT.countyProxy(countyName)) +
      card('Renters at or below 30% AMI paying over 30% of income, ' + countyName, lte30 ? Math.round(lte30.pct_cost_burdened_30 * 100) + '%' : null, lte30 ? num(lte30.cost_burdened_30pct) + ' of ' + num(lte30.total) + ' households in the county' : null, 'HUD CHAS ' + data.chas.meta.vintage, data.chas.meta.url, AT.countyProxy(countyName)) +
      '</div>' +
      '<p class="note">Census figures are survey estimates with margins of error, which are wide for small places. ' +
      'Sources: <a href="https://data.census.gov/table/ACSDT5Y2024.B25118">Census ACS B25118</a>, ' +
      '<a href="https://www.huduser.gov/portal/datasets/il.html">HUD income limits</a>, ' +
      '<a href="' + esc(data.chfa.meta.source_url) + '">CHFA rent and income limits</a>, ' +
      '<a href="' + esc(data.hud.meta.url_fmr) + '">HUD Fair Market Rents</a>, ' +
      '<a href="' + esc(data.chas.meta.url) + '">HUD CHAS</a>.</p>';
  }

  Shell.views.places = placesView;
  Shell.views.place = placeView;
  global.LabPlaces = { entryFor: entryFor, entryPending: entryPending, retiredTo: retiredTo, countyEntries: countyEntries, TERMS: TERMS, bandsOwn: bandsOwn, needMap: needMap, per10: per10, MAP_BINS: MAP_BINS,
    shortfall: shortfall, shortNested: shortNested, gapMetric: gapMetric, gapRecordFor: gapRecordFor, GAP_KEYS: GAP_KEYS, netGap: netGap, placeFacts: placeFacts, hudFor: hudFor, shortLead: shortLead, countyFacts: countyFacts, QUESTIONS: QUESTIONS, FILES: FILES, LIVE: LIVE,
    // Shared with hna.js, which builds the place page's chapters.
    data: function () { load(); return { data: data, error: error }; }, card: card, scope: scope, AT: AT, srcLine: srcLine, SRC: SRC, gapSrcs: gapSrcs, gapCard: gapCard, gapChart: gapChart, ladder: ladder, useHref: useHref, num: num, money: money
  };
})(window);
