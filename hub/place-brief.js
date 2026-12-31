// A county's housing needs summary (reorg step 2, Places pilot; paul 22 Nov 2026 "do the reorg").
// The prose page that opens a county: five findings, renters and owners side by side with a benchmark beside each
// figure, homes needed 2026 to 2036, and area median income in dollars. It is the 16 Nov format trial
// (state-hna-comparison-2026-11-15/format-trial), now the county's first tab, "Summary". The Overview and the five
// chapters are unchanged, one tab away.
// Every figure is read from the files the needs assessment already reads (the HNA digest and summary, the county
// forecast and the AMI gap file); the only arithmetic is sums, differences and rounding for prose. Each figure names
// its survey and years from the digest's own as_of. The state assessment's regional ten-year figure sits under
// "Homes needed" (paul, 29 Nov 2026, "build the state method labels", move 3 of the site scorecard): one line that says
// COHO and the state use the same forecast, names the county's region and quotes its figure from Table 12. The other
// state comparison proposals (P1 to P9) still wait on paul.
// Towns keep the Overview as their first tab: the forecast and the AMI gap file are county files.
(function (global) {
  'use strict';

  var Shell = global.LabShell;
  var esc = Shell.esc;

  var num = function (n) { return n == null || !isFinite(n) ? '—' : Math.round(n).toLocaleString('en-US'); };
  var money = function (n) { return n == null || !isFinite(n) ? '—' : '$' + Math.round(n).toLocaleString('en-US'); };
  // Prose rounding, as the state report does: nearest 10 under 1,000, nearest 100 above.
  var about = function (n) { if (n == null || !isFinite(n)) return '—'; var a = Math.abs(n), r = a >= 1000 ? 100 : 10; return num(Math.round(n / r) * r); };
  var pct = function (x, d) { return x == null || !isFinite(x) ? '—' : x.toFixed(d == null ? 1 : d) + '%'; };

  var cache = {};
  function getJson(p) { return fetch(global.LAB_VENDOR + p).then(function (r) { if (!r.ok) throw new Error(p + ' ' + r.status); return r.json(); }); }
  function load(g) {
    if (cache[g]) return cache[g];
    var c = cache[g] = { ready: false, err: null };
    var hna = global.LAB_HNA_LOAD ? global.LAB_HNA_LOAD(g)
      : Promise.all([getJson('data/hna/jurisdiction-metrics-digest/' + g + '.json'), getJson('data/hna/summary/' + g + '.json')]);
    // The 10-year count's other files (vacancy by status, CHAS tiers, the county's tax credit list) are optional: one
    // that fails leaves its part out, named as missing, and the summary still opens.
    var opt = function (f) { return getJson(f).catch(function () { return null; }); };
    Promise.all([hna, getJson('data/hna/projections/' + g + '.json'), getJson('data/co_ami_gap_by_county.json'),
      opt('data/hna/vacancy-status.json'), opt('data/hna/chas_affordability_gap.json'), opt('data/hna/lihtc/' + g + '.json'),
      opt('data/hna/workforce-need.json'), opt('data/market/co-construction-labor-cost.json'), opt('data/hna/permits.json'),
      opt('data/hna/sdo-household-check.json'), opt('data/hna/forecast-error.json'), opt('data/hna/recent-mover-tenure.json'), opt('data/hna/ownership-need.json'),
      opt('data/market/chfa_apartment_survey_co.json'), opt('data/market/zori_rents_co.json'), opt('data/hna/second-homes-str.json')]).then(function (r) {
      c.digest = r[0][0]; c.summary = r[0][1]; c.proj = r[1];
      c.vac = r[3] && r[3].geographies ? r[3].geographies[g] || null : null;
      c.chas = r[4] && r[4].counties ? r[4].counties[g] || null : null;
      c.credits = r[5] && r[5].features ? r[5].features : null;
      // Jobs beside the 10-year count (paul 15 Dec 2026): LODES jobs by worker age and BLS JOLTS's Colorado openings rate.
      c.wf = r[6] && r[6].counties ? r[6].counties[g] || null : null;
      c.labor = r[7] || null;
      // Homes permitted since the survey, to carry today's shortage to 2026 (methods doc item 1).
      c.permits = r[8] && r[8].years && r[8].counties && r[8].counties[g] ? { years: r[8].years, units: r[8].counties[g].units_total } : null;
      // SDO's own counts: where new homes went and where its forecast starts; and how far past forecasts missed (paul 18 Dec 2026).
      c.sdo = r[9] && r[9].counties ? r[9].counties[g] || null : null;
      c.fe = r[10] || null;
      // How households who moved in within two years rent or own at each income, the county’s own rates (paul 25 Dec 2026, "Do both").
      c.movers = r[11] && r[11].counties && r[11].counties[g] ? r[11].counties[g].owner_share_used : null;
      // The ownership screen's price class: "priced-out" moves owner growth at or below 80% AMI to rentals (tenYear).
      c.own = r[12] && r[12].records ? r[12].records[g] || null : null;
      // CHFA's apartment survey: the rental vacancy the carry reads (paul 30 Dec 2026, card "Build both").
      c.chfa = r[13] || null;
      // The low count checks' files (paul 30 Dec 2026, "use the low count labels"): CHFA's survey area vacancy over its
      // quarters, Zillow's county asking rents and the county's seasonal homes. Each is optional.
      var area = r[13] && r[13].areas ? r[13].areas.filter(function (x) { return (x.counties || []).indexOf(g) !== -1 && (x.vacancy_history || []).length; })[0] : null;
      var vh = area ? area.vacancy_history.filter(function (q) { return typeof q.vacancy_pct === 'number'; }) : [];
      c.lowChfa = vh.length ? { area: area.name, avg: Math.round(vh.reduce(function (t, q) { return t + q.vacancy_pct; }, 0) / vh.length * 10) / 10, from: vh[0].quarter, to: vh[vh.length - 1].quarter } : null;
      var zc = r[14] && r[14].counties ? r[14].counties[g] : null;
      c.zori = zc && typeof zc.yoy_change_pct === 'number' ? { yoy: zc.yoy_change_pct, month: String(zc.vintage_month || '').slice(0, 7) } : null;
      var sg = r[15] && r[15].geographies ? r[15].geographies[g] : null;
      c.seasonal = sg && sg.seasonal_homes ? sg.seasonal_homes.share_of_housing_units : null;
      var cs = r[2].counties; cs = Array.isArray(cs) ? cs : Object.keys(cs).map(function (k) { return cs[k]; });
      c.gap = cs.filter(function (x) { return x.fips === g; })[0] || null;
      // The record's own basis first, then the file's (an ACS fallback record inside a CHAS file is ACS; Codex on HA #3552).
      c.gapChas = c.gap && c.gap.demand_source ? c.gap.demand_source === 'chas_renter_by_hamfi' : !!(r[2] && r[2].meta && r[2].meta.demand_source === 'chas_renter_by_hamfi');
      c.ready = true; Shell.render();
    }).catch(function (e) { c.err = String(e && e.message || e); Shell.render(); });
    return c;
  }

  // Sources, named by the digest's own as_of where it has one.
  var ACS_URL = 'https://data.census.gov/table/ACSDP5Y2024.DP04';
  // SDO's county household estimates by year, up to its last estimate year (as the county page reads them).
  function sdoCounts(scr) {
    var hs = scr && scr.households; if (!hs || !hs.years) return null;
    var o = {}; hs.years.forEach(function (y, i) { if (y <= hs.last_estimate_year) o[y] = hs.values[i]; }); return o;
  }
  function src(metric, fallback, url) {
    var label = (metric && metric.as_of) || fallback;
    label = String(label).replace(/^ACS (\d{4})-(\d{4}) 5-year$/, 'Census ACS $1–$2').replace(/^HUD CHAS (\d{4})-(\d{4})$/, 'HUD CHAS $1–$2');
    return url ? '<a href="' + esc(url) + '">' + esc(label) + '</a>' : esc(label);
  }
  // Colorado Housing Needs Assessment, Statewide Analysis (DOLA, November 2026), Table 12, p. 73: "Additional Colorado
  // Housing Needs by Tenure, 2026 to 2036", Total Housing Units 25,025 / 18,825 / 264,500 / 6,000, statewide 314,350.
  // "Source: State Demography Office projections. Note: Does not include excess rental supply in Region III."
  // Region membership from the same report's regional chapters; Region IV is every county not listed here.
  var STATE_HNA_URL = 'https://cdola.colorado.gov/press-release/dola-releases-first-ever-statewide-housing-needs-assessment';
  var STATE_REGIONS = {
    I: { need: 25025, counties: ['Mesa', 'Garfield', 'Montrose', 'Delta', 'Routt', 'Moffat', 'San Miguel', 'Rio Blanco', 'Ouray'] },
    II: { need: 18825, counties: ['Eagle', 'Summit', 'Pitkin', 'Grand', 'Jackson', 'Lake', 'Park', 'Chaffee', 'Gunnison', 'Fremont', 'Custer',
      'Huerfano', 'Hinsdale', 'San Juan', 'Dolores', 'Montezuma', 'La Plata', 'Archuleta'] },
    III: { need: 264500, counties: ['Denver', 'Adams', 'Arapahoe', 'Jefferson', 'Douglas', 'Boulder', 'Broomfield', 'Larimer', 'Weld', 'El Paso',
      'Pueblo', 'Teller', 'Clear Creek', 'Gilpin'] },
    IV: { need: 6000, counties: null }
  };
  function stateRegion(county) {
    var n = String(county).replace(/ County$/, '');
    return ['I', 'II', 'III'].filter(function (r) { return STATE_REGIONS[r].counties.indexOf(n) > -1; })[0] || 'IV';
  }
  function stateLine(short, g) {
    var r = stateRegion(short);
    return '<p class="note pb-state">Same forecast as the state: this uses the State Demography Office’s 2025 forecast, as ' +
      '<a href="' + STATE_HNA_URL + '">Colorado’s statewide Housing Needs Assessment</a> (DOLA, November 2026) does. That report gives its ' +
      'need figures for four regions, not single counties. ' + esc(short) + ' is in its Region ' + r + ', which it says needs ' + num(STATE_REGIONS[r].need) +
      ' more homes from 2026 to 2036 (Table 12, p. 73' + (r === 'III' ? '; the report notes this figure does not subtract the region’s extra rental supply' : '') +
      '). A local government’s own needs assessment follows DOLA’s method: members see it worked for ' + esc(short) + ' on the ' +
      '<a href="#/place/' + esc(g) + '/dola">State check</a> tab.</p>';
  }
  var CHAS_URL = 'https://www.huduser.gov/portal/datasets/cp.html', SDO_URL = 'https://demography.dola.colorado.gov/', HUD_URL = 'https://www.huduser.gov/portal/datasets/il.html';
  var DOLA_GUIDE = 'https://drive.google.com/file/d/1Q9-tcf1Yey6GGzvbwMROtrNYLjVG9-QY/view', CHFA_URL = 'https://www.chfainfo.com/rental-housing/housing-credit';

  function html(g, entryLabel) {
    var c = load(g);
    if (c.err) return '<div class="callout" role="alert"><p>The summary’s files did not load: ' + esc(c.err) + '. The <a href="#/place/' + esc(g) + '/overview">Overview</a> has the same figures.</p></div>';
    if (!c.ready) return '<p role="status" class="note is-loading">Loading the summary…</p>';
    var M = c.digest.metrics || {}, m = {};
    Object.keys(M).forEach(function (k) { m[k] = M[k] && M[k].value; });
    var a = (c.summary && c.summary.acsProfile) || {};
    var short = String(entryLabel || g).replace(/ County$/, '') + ' County';
    var hn = c.proj.housing_need || {}, ys = c.proj.years || [];
    var at = function (xs, y) { var i = ys.indexOf(y); return i > -1 && xs ? xs[i] : null; };
    // A ten-year change only when both ends are published: a missing end is never read as zero (Codex, HA #2968).
    var fin = function (x) { return typeof x === 'number' && isFinite(x); };
    var diff = function (xs) { var a = at(xs, 2026), b = at(xs, 2036); return fin(a) && fin(b) ? b - a : null; };
    var grow10 = diff(hn.incremental_units_needed_dola);
    var lost10 = diff((hn.replacement || {}).cumulative_units);
    var need10 = grow10 == null ? null : grow10 + (lost10 > 0 ? lost10 : 0);
    var noRep = lost10 == null ? ' The replacement estimate is not published for ' + esc(short) + ', so this counts growth only.' : '';
    var ownShare = hn.tenure_split && hn.tenure_split.owner_share != null ? hn.tenure_split.owner_share : (a.DP04_0046PE != null ? a.DP04_0046PE / 100 : null);
    var hh26 = at(hn.households_dola, 2026), hh36 = at(hn.households_dola, 2036);
    var gp = c.gap || {}, le30 = (gp.households_le_ami_pct || {})['30'], homes30 = (gp.units_priced_affordable_le_ami_pct || {})['30'], rent30 = (gp.affordable_rent_monthly || {})['30'];
    // Homes short is the file's matched minimum (cheapest homes to the lowest incomes first, homes rented for no cash
    // rent counted as housing someone), not households minus cash-rent homes (Codex, HA #2968).
    var mm = (gp.min_shortfall_matched_le_ami_pct || {})['30'], short30 = fin(mm) && mm >= 0 ? mm : null;
    // On HUD CHAS the allowance is CHAS's homes not split by rent (lacking a complete kitchen or plumbing), not homes
    // rented for no cash rent (Codex on HA #3552).
    var unsplit = gp.renter_units_unsplit_chas != null;
    var noCash = unsplit ? gp.renter_units_unsplit_chas : gp.renter_units_no_cash_rent, ami = gp.ami_4person;
    var cashWords = unsplit ? 'homes lacking a complete kitchen or plumbing, which CHAS does not split by rent' : 'homes rented for no cash rent';
    var renters = a.DP04_0047E, owners = a.DP04_0046E, rentPct = a.DP04_0047PE, ownPct = a.DP04_0046PE;
    var rb = m.pct_cost_burdened, ob = m.pct_owner_burdened_30plus, inc = m.median_hh_income, val = m.median_home_value;
    var stock100 = m.pct_owner_stock_affordable_100ami, grow20 = m.future_units_needed_20yr, decline = grow10 != null && grow10 < 0;
    var S = {
      rent: src(M.pct_cost_burdened, 'Census ACS', ACS_URL), own: src(M.pct_owner_burdened_30plus, 'HUD CHAS', CHAS_URL),
      value: src(M.median_home_value, 'Census ACS', ACS_URL), stock: src(M.pct_owner_stock_affordable_100ami, 'Census ACS', ACS_URL),
      vac: src(M.raw_rental_vacancy_rate_pct, 'Census ACS', ACS_URL), acs: src(null, 'Census ACS 2020–2024', ACS_URL),
      sdo: '<a href="' + SDO_URL + '">State Demography Office forecast, 2025</a>', hud: '<a href="' + HUD_URL + '">HUD FY2026 income limits</a>'
    };
    // The 30% AMI price count's source (since 29 Dec 2026 HUD CHAS on both sides; before, ACS with the FY2026 limits).
    var gapSrc = c.gapChas ? '<a href="' + CHAS_URL + '">HUD CHAS 2019–2023</a>' : S.acs + '; ' + S.hud;

    // COHO's complete 10-year count (paul 15 Dec 2026, "fix coho"; site/hna-dola.js tenYear): growth, today's shortage,
    // homes that wear out and tax credit rentals whose rent limits may end, each with its own renter and owner split.
    // It needs the forecast's 2026 and 2036 values like the growth-only figure it replaces; without them, or without the
    // CHAS tiers keep-up splits by, the summary falls back to that figure.
    var D = global.LabHnaDola, ts = hn.tenure_split || {};
    var T = D && D.tenYear && grow10 != null ? D.tenYear({ series: ts.incremental_units_needed_tenure_adjusted, baseYear: c.proj.baseYear,
      replacement: (hn.replacement || {}).cumulative_units, ownerShare: ts.owner_share, profile: a, vac: c.vac, chas: c.chas,
      credits: c.credits ? D.rentLimitsEnding(c.credits, null, 2026, 2036) : null, permits: c.permits,
      check: c.sdo && D.carryCheck ? D.carryCheck(c.sdo, sdoCounts(c.sdo), c.chfa, g, null) : null, from: 2026, to: 2036,
      movers: c.movers, pricedOut: !!c.own && c.own.affordability_classification === 'priced-out' }) : null;
    if (T && !T.parts.growth) T = null;
    var path = T && D.forecastPath && c.sdo ? D.forecastPath(c.sdo, 2026, 2036) : null;
    var miss = T && D.forecastMiss && c.proj.population_dola ? D.forecastMiss(c.fe, c.proj.population_dola[0], 10) : null;
    var SDO_HH = '<a href="' + SDO_URL + '">State Demography Office household counts and forecast</a>';
    // Growth is a forecast, never a count; where it falls, SDO's last count, the forecast's start and its end side by side.
    var forecastLine = function () {
      var out = '';
      if (T && T.parts.growth.decline && path) out += ' The State Demography Office counted ' + num(path.counted) + ' households here in ' + path.lastEstimateYear + '; its forecast starts at ' + num(path.first) + ' in 2026 and reaches ' + num(path.end) + ' by 2036' +
        (Math.abs(path.jump) >= 25 ? ', about ' + num(Math.abs(path.fromCount)) + (path.fromCount < 0 ? ' fewer' : ' more') + ' than it counted' : '') + ' (' + SDO_HH + ').';
      // The growth range (backtest of 26 Dec 2026) says how far growth forecasts miss; this older line stays for a falling forecast.
      if (miss && (!T || T.parts.growth.decline || !T.parts.growth.range)) out += ' This is a forecast, not a count: two in three past trend forecasts for Colorado counties this size missed by up to ' + Math.round(miss.pct) + '% at ten years (<a href="' + SDO_URL + '">SDO estimates, 1970–2025</a>).';
      return out;
    };
    var incLine = function () {
      var w = wfWhere;
      if (w) {
        var sum = function (b) { return b ? ['le30', '30_50', '50_60', '60_80', '80_120'].reduce(function (a, k) { return a + (b[k] || 0); }, 0) : 0; };
        var out = sum(w.outside_county), same = sum(w.same_county);
        if (!(out > 0)) return '';
        // paul 26 Dec 2026, "do the plan", step 5: the base is 0%; a same-county move closer is a shift between towns.
        return '<p><strong>Beside this count, not in it: workers who commute in.</strong> About ' + about(out) + ' households at or below 120% AMI commute in from outside the county' +
          (same > 0 ? '; ' + about(same) + ' more live elsewhere in the county, a shift between towns if they moved, not added need' : '') + '. Homes built and held for workers could draw from them (<a href="' + LODES_URL + '">Census LEHD LODES, 2024</a>).</p>';
      }
      var st = T && T.parts.shortToday ? T.parts.shortToday.total : null;
      if (!wfInc || !(wfInc.homes > 0) || st == null || wfInc.homes <= st) return '';
      var times = st >= 1 ? wfInc.homes / st : null;
      return '<p><strong>Beside this count, not in it: workers who commute in.</strong> About ' + about(wfInc.homes) + ' homes if a quarter of in-commuter households at or below 120% AMI moved closer (' + about(wfInc.people) + ' people commute in; their jobs are counted as households)' +
        (times != null && times >= 1.5 ? ', ' + (times >= 10 ? 'more than 10' : Math.round(times)) + ' times today’s shortage' : '') + ' (<a href="' + LODES_URL + '">Census LEHD LODES, 2024</a>). They are in the 20-year figure.</p>';
    };
    // The low count check's lines (paul 30 Dec 2026, "use the low count labels"), as the place page's 10-year card shows
    // them: labels beside the count, never in it.
    var lowLine = function () {
      if (!T || !D.lowCountChecks) return '';
      var hhNow = c.sdo && c.sdo.households ? c.sdo.households.values[c.sdo.households.years.indexOf(c.sdo.households.last_estimate_year)] : null;
      var q = function (x) { var m = /^(\d{4})-Q(\d)$/.exec(x || ''); return m ? 'Q' + m[2] + ' ' + m[1] : x; };
      return D.lowCountChecks({ isCounty: true, households: hhNow, total: T.total, shortToday: T.parts.shortToday ? T.parts.shortToday.total : null,
        jobs: c.wf ? c.wf.jobs_here : null, seasonal: c.seasonal, incommuters25: wfInc ? wfInc.homes : null, chfa: c.lowChfa, zori: c.zori }).map(function (k) {
        if (k.kind === 'old') return '<p class="ten-check" data-check="old"><strong>May read low.</strong> Today’s shortage starts from DOLA’s 2024 survey and comes to ' + (k.shortToday > 0 ? 'about ' + about(k.shortToday) : 'none') + ' here, but the market has stayed tight since: ' +
          [k.chfa ? 'apartment vacancy in CHFA’s ' + esc(k.chfa.area) + (/ area$/i.test(k.chfa.area) ? '' : ' area') + ' averaged ' + k.chfa.avg.toFixed(1) + '% from ' + q(k.chfa.from) + ' to ' + q(k.chfa.to) + ' (<a href="' + CHFA_SURVEY_URL + '">CHFA apartment survey</a>)' : '',
            k.zori ? 'asking rents rose ' + k.zori.yoy.toFixed(1) + '% in the year to ' + monthName(k.zori.month) + ' (<a href="' + ZORI_URL + '">Zillow</a>)' : ''].filter(Boolean).join('; ') + '.</p>';
        if (k.kind === 'left') return '<p class="ten-check" data-check="left"><strong>' + (k.resort ? 'May read low for a resort county.' : 'Many workers commute in.') + '</strong> ' +
          [k.perHousehold != null ? 'About ' + about(k.jobs) + ' jobs are located here for ' + about(k.households) + ' households (<a href="' + LODES_URL + '">Census LODES 2024</a>)' : '', k.seasonal != null ? Math.round(k.seasonal * 100) + '% of homes are held for seasonal or occasional use (Census ACS)' : ''].filter(Boolean).join(', and ') +
          '. The count assumes today’s commuting goes on; local studies that house commuters and fill open jobs here count more.</p>';
        return '';
      }).join('');
    };
    var CHFA_SURVEY_URL = 'https://www.chfainfo.com/rental-housing/market-research', ZORI_URL = 'https://www.zillow.com/research/data/';
    var wfWhere = c.wf && c.wf.incommuter_households_by_ami && c.wf.incommuter_households_by_ami.outside_county ? c.wf.incommuter_households_by_ami : null;
    var wfInc = c.wf && c.wf.present_incommuter_need && typeof c.wf.present_incommuter_need.move_closer_25 === 'number' ? { homes: c.wf.present_incommuter_need.move_closer_25, people: c.wf.incommuters } : null;
    S.dola = '<a href="' + DOLA_GUIDE + '">DOLA Housing Needs Assessment Guide, pp. 42–46</a>';
    S.chfa = '<a href="' + CHFA_URL + '">CHFA tax credit properties</a>';
    var PART = { growth: 'growth', shortToday: 'today’s shortage', wearOut: 'homes that wear out', rentLimits: 'tax credit rent limits that may end' };
    var tenParts = function () {
      var P = T.parts, b = [];
      if (!P.growth.decline) b.push(num(P.growth.total) + ' for new households');
      if (P.shortToday) b.push(num(P.shortToday.total) + ' to ease crowding and low vacancy today');
      if (P.wearOut) b.push(num(P.wearOut.total) + ' to replace homes that wear out');
      if (P.rentLimits && P.rentLimits.total > 0) b.push(num(P.rentLimits.total) + ' tax credit rentals whose rent limits may end');
      return b.length > 1 ? b.slice(0, -1).join(', ') + ' and ' + b[b.length - 1] : b.join('');
    };
    var tenMissing = function () { return T.missing.length ? ' Not counted, because its file did not load: ' + T.missing.map(function (k) { return PART[k]; }).join(', ') + '.' : ''; };
    var tenDecline = !!(T && T.parts.growth.decline);
    // Beside the count, never in it: jobs held by workers 55 and older here, and Colorado's job openings rate applied
    // to the jobs here (JOLTS has no county figure). Each sentence is left out when its data is missing.
    var B = D && D.jobsBeside ? D.jobsBeside(c.wf, c.labor) : null;
    var MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    var monthName = function (p) { var m = /^(\d{4})-(\d{2})$/.exec(p || ''); return m ? MON[+m[2] - 1] + ' ' + m[1] : ''; };
    var LODES_URL = 'https://lehd.ces.census.gov/data/#lodes', JOLTS_URL = 'https://www.bls.gov/jlt/';
    var besideJobs = function () {
      if (!T || !B || (B.older == null && B.rate == null)) return '';
      var bits = [];
      if (B.older != null) bits.push(num(B.older) + ' of the ' + num(B.jobs) + ' jobs in ' + esc(short) + ' (' + Math.round(B.olderShare * 100) + '%) are held by workers 55 and older, who may retire by 2036 (<a href="' + LODES_URL + '">Census LEHD LODES, 2024</a>).');
      if (B.rate != null) bits.push('Colorado’s job openings averaged ' + B.rate.toFixed(1) + '% of jobs over the ' + (B.rateMonths === 12 ? '12 months' : B.rateMonths + (B.rateMonths === 1 ? ' month' : ' months')) + ' to ' + monthName(B.ratePeriod) +
        (B.openingsHere != null ? '; at that statewide rate, about ' + about(B.openingsHere) + ' jobs here are open at a time' : '') + ' (<a href="' + JOLTS_URL + '">BLS JOLTS</a>; there is no county figure).');
      return '<p><strong>Beside this count, not in it: jobs to fill.</strong> ' + bits.join(' ') + ' Many of the workers who fill these jobs already live here, so they are not added to the homes needed; those who commute in are in the 20-year figure.</p>';
    };

    // 1. Five things to know: three for renters, two for owners, each a full sentence with its years.
    var f = [];
    if (T) f.push(tenDecline
      ? '<strong>The State Demography Office’s forecast has fewer households in ' + esc(short) + ' in 2036 than today</strong>, so growth adds no homes. That is a forecast, not a count. About ' + about(T.total) + ' homes are still needed from 2026 to 2036: ' + tenParts() + '.' + tenMissing() + ' (' + S.sdo + '; ' + S.acs + '; COHO estimate.)'
      : '<strong>' + esc(short) + ' needs about ' + about(T.total) + ' more homes from 2026 to 2036</strong>: ' + tenParts() + '. About ' + about(T.renter) + ' are rentals and ' + about(T.owner) + ' owner homes.' + tenMissing() + ' (' + S.sdo + '; ' + S.acs + '; COHO estimate.)');
    else if (grow10 == null) f.push('<strong>The forecast file has no 2026 to 2036 homes-needed figure for ' + esc(short) + '</strong>, so this summary gives none. The <a href="#/place/' + esc(g) + '/future">Where it’s heading</a> chapter shows what the forecast has (' + S.sdo + ').');
    else f.push(decline
      ? '<strong>' + esc(short) + '’s forecast has fewer households in 2036 than today</strong>, so growth adds no homes.' + (lost10 != null ? ' About ' + about(lost10) + ' homes will still need replacing as they wear out' : noRep) + ' (' + S.sdo + '; COHO estimate).'
      : '<strong>' + esc(short) + ' needs about ' + about(need10) + ' more homes from 2026 to 2036</strong>: ' + num(grow10) + ' for new households' + (lost10 != null ? ' and ' + num(lost10) + ' to replace homes that wear out.' : '.' + noRep) +
        (ownShare != null ? ' If new households own and rent as today’s do, that is about ' + about(need10 * ownShare) + ' owner homes and ' + about(need10 * (1 - ownShare)) + ' rental homes.' : '') + ' (' + S.sdo + '; COHO estimate.)');
    // Figure check 21 Dec 2026, fix 3 (paul 22 Dec, "go on the figure fixes"): the county Summary showed no HUD count,
    // while the town pages lead with it (Mesa: HUD 2,800, Census 3,107). It now leads with the same two named counts the
    // place page, the free report and the market check show (LabPlaces.shortLead), and the Census detail at 30% AMI
    // follows, labelled price alone. Without a HUD record the Census finding stands as before.
    var PL = global.LabPlaces, sd = PL && PL.data ? PL.data().data : null, pf = sd && PL.placeFacts ? PL.placeFacts(g, sd) : null;
    var hudLead = pf && PL.shortLead ? PL.shortLead(pf, sd) : null;
    var hudHead = hudLead ? '<strong>' + esc(hudLead.title) + '.</strong> ' + esc(hudLead.text.slice(hudLead.title.length + 2)) + ' (<a href="' + CHAS_URL + '">HUD CHAS</a>' + (c.gapChas ? '' : '; ' + S.acs) + '.) On price alone, ' : '';
    if (short30 != null && le30 != null && homes30 != null) f.push(short30 > 0
      ? (hudHead || '<strong>The deepest shortage is for the lowest-income renters.</strong> ') + num(le30) + ' renter households earn 30% of area median income or less (about ' + money(ami * 0.3) + ' a year for a family of four). Only ' + num(homes30) + ' homes rent for what they can pay, ' + (c.gapChas ? 'about ' : '') + money(rent30) + ' a month or less' + (c.gapChas ? ' for a family of four (HUD sizes it to each home)' : '') + '. Even if all of them' + (noCash > 0 ? ', and the ' + num(noCash) + ' ' + cashWords + ',' : '') + ' went to these households, at least ' + num(short30) + ' would be short (' + gapSrc + ').'
      // A zero matched minimum is a lower bound, not proof of no need: show every part of the count (QA/QC 25 Nov
      // 2026, Hinsdale: "2 homes, 10 renter households" left out the 9 homes rented for no cash rent).
      : (hudHead ? hudHead + 'at 30% of area median income the count finds no minimum shortfall, which does not mean no need. ' : '<strong>At 30% of area median income, the count finds no minimum shortfall, which does not mean no need.</strong> ') + num(le30) + ' renter households earn 30% of area median income or less. ' + num(homes30) + ' homes rent for what they can pay, ' + money(rent30) + ' a month or less' +
        (noCash > 0 ? ', and ' + num(noCash) + ' more ' + (unsplit ? 'are ' + cashWords : 'are rented for no cash rent') + ': ' + num(homes30 + noCash) + ' homes in all' : '') +
        '. That makes the shortfall at least zero, a lower bound: those homes may be rented by higher earners or not open to these households, so it does not show that every household can get a home it can afford (' + gapSrc + ').');
    f.push('<strong>' + pct(rb) + ' of renter households pay 30% or more of income on rent and utilities.</strong> For owner households it is ' + pct(ob) + ' (renters: ' + S.rent + '; owners: ' + S.own + ').');
    if (val && inc) f.push('<strong>The typical home is worth ' + money(val) + ', ' + (val / inc).toFixed(1) + ' times the typical household’s income of ' + money(inc) + '.</strong> (' + S.value + ').');
    if (stock100 != null) f.push('<strong>' + pct(stock100, 0) + ' of owner-occupied homes are worth what a household at area median income can buy.</strong> The rest are out of reach without more income or savings (' + S.stock + '; ' + S.hud + ').');

    var out = '<section class="pb-summary" aria-labelledby="pb-h">' +
      '<p class="page-answer">Who needs housing here, what they can pay, and how many homes the next ten years take, for renters and owners.</p>' +
      '<h2 id="pb-h">Five things to know</h2><ol class="pb-findings">' + f.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ol>' +
      '<p class="pb-why"><strong>Why it matters:</strong> rents at 30% of area median income rarely get built without deep public help, such as vouchers tied to the homes on top of tax credits.</p>';

    // 2. Renters and owners side by side, each figure with its benchmark beside it.
    var tile = function (v, label, bench) { return '<div class="pb-tile"><b>' + v + '</b><span>' + esc(label) + '</span>' + (bench ? '<small>' + bench + '</small>' : '') + '</div>'; };
    out += '<h2>Renters and owners</h2><div class="pb-sides">' +
      '<div class="pb-side"><h3 class="pb-tag pb-tag-rent">Renters</h3>' +
        tile(num(renters), 'renter households (' + pct(rentPct) + ')', S.acs) +
        tile(pct(rb), 'pay 30% or more of income on rent', 'The usual line is 30%. ' + S.rent) +
        // Clarity check 25 Nov 2026: a bare 0.0% read as missing data; in small places the survey often finds no vacant rental.
        tile(pct(m.raw_rental_vacancy_rate_pct), m.raw_rental_vacancy_rate_pct === 0 ? 'of rental homes stand empty: the Census survey found none here, a rough count where few homes rent' : 'of rental homes stand empty', '5% to 7% is a balanced rental market. ' + S.vac) +
      '</div><div class="pb-side"><h3 class="pb-tag pb-tag-own">Owners</h3>' +
        tile(num(owners), 'owner households (' + pct(ownPct) + ')', S.acs) +
        tile(pct(ob), 'pay 30% or more of income on housing', 'The usual line is 30%. ' + S.own) +
        tile(stock100 != null ? pct(stock100, 0) : '—', 'of owner homes are worth what a household at area median income can buy', S.stock + '; HUD FY2026 limits') +
      '</div></div><p class="note">Renter and owner figures come from different surveys and years; each names its own.</p>';

    // 3. Homes needed: one headline, its parts, the other counts in a fold.
    var hhTxt = fin(hh26) && fin(hh36) ? num(Math.abs(hh36 - hh26)) + ' ' : '';
    var tenList = function () {
      var P = T.parts, li = [];
      if (!P.growth.decline) li.push(num(P.growth.total) + ' for ' + hhTxt + 'new households, with room for people to move: ' + num(P.growth.renter) + ' rentals and ' + num(P.growth.owner) + ' owner homes.' +
        // Codex HA #3492 (P1): name both rules that move growth from owned to rented, as the place page does.
        (P.growth.strain ? ' Growth is counted at ' + Math.round(P.growth.strain.share * 100) + '% rentals, not today\u2019s ' + Math.round((P.growth.strain.todayShare || 0) * 100) + '%, because few rentals were built here after 2010 and renters show strain (Census ACS); that moves about ' + num(Math.round(P.growth.strain.moved)) + ' homes from owned to rented.'
          : ' Split as households at each income here rent or own today (Census CHAS).') +
        (P.growth.ownerToRent >= 1 ? ' The typical home here costs more than a household at 100% AMI can buy, so about ' + num(Math.round(P.growth.ownerToRent)) + ' new households at or below 80% AMI who would otherwise be counted as owners are counted as renters (COHO ownership screen).' : '') +
        ' About ' + num(Math.round(P.growth.lowRenter)) + ' of the growth rentals are for households at or below 80% AMI.' +
        // paul 26 Dec 2026, "do the plan": the recent-mover split is the high end, never the count; growth as a range.
        (P.growth.movers && P.growth.movers.renter > P.growth.renter ? ' High end, not the count: split like households that moved in within two years (Census ACS 2020–2024 microdata), about ' + num(Math.round(P.growth.movers.renter)) + ' rentals; renters move about four times as often as owners, so movers overstate new renters.' : '') +
        (P.growth.range ? ' If growth lands as past forecasts have (two in three 10-year county forecasts came in at 0.07 to 1.38 times the forecast; <a href="' + SDO_URL + '">SDO estimates, 1970–2025</a>), growth would be about ' + num(P.growth.range.low) + ' to ' + num(P.growth.range.high) + ' homes.' : ''));
      if (P.shortToday) {
        var st = P.shortToday, cr = st.carried, vacN = st.survey.total - st.crowded;
        li.push(num(st.total) + ' to ease crowding and low vacancy today' + (cr ? ', carried to ' + cr.to : '') + ': the 2020–2024 survey finds ' + num(st.survey.total) + ', one home for every two overcrowded homes (' + num(st.crowded) + '), ' +
          // Vacancy above DOLA's 5% and 2% targets takes homes off the count: say "less 1", never "plus -1" (audit
          // batch 5, Hinsdale County).
          (vacN < 0 ? 'less ' + num(-vacN) + ' for homes vacant above the 5% for rent and 2% for sale DOLA aims for' : 'plus ' + num(vacN) + ' to bring vacancy to 5% for rent and 2% for sale') +
          ', seasonal homes left out. This is DOLA’s catch-up (' + S.dola + '), for every household, rented and owned; it is not HUD’s count of rentals short for lower-income renters in the findings above.' +
          (st.ownVacancyRange ? ' The for-sale part, ' + (Math.min(st.ownVacancy, vacN) < 0 ? 'less ' + num(-Math.min(st.ownVacancy, vacN)) : num(Math.min(st.ownVacancy, vacN))) + ', could be ' + num(st.ownVacancyRange[0]) + ' to ' + num(st.ownVacancyRange[1]) + ': the Census count of homes for sale has a wide margin (' + S.acs + ').' : '') +
          (cr ? ' Carried to ' + cr.to + ': ' + (cr.fell ? 'the forecast loses households in ' + cr.surveyYear + '–' + cr.to + ', which frees no homes for those short today' : num(cr.grew) + ' more homes the forecast needs for ' + cr.surveyYear + '–' + cr.to) + (cr.residentShare != null && cr.residentShare < 0.995
              ? ', less ' + num(cr.built) + ' of the ' + num(cr.permitted) + ' homes permitted in ' + cr.surveyYear + '–' + (cr.to - 1) + ' (<a href="https://www.census.gov/construction/bps/">Census Building Permits Survey</a>): only ' + Math.round(cr.residentShare * 100) + '% of the homes added here from 2014 to 2024 went to people who live here, and the rest became second, seasonal or other empty homes (' + SDO_HH + ')'
              : ', less ' + num(cr.permitted) + ' permitted in ' + cr.surveyYear + '–' + (cr.to - 1) + ' (<a href="https://www.census.gov/construction/bps/">Census Building Permits Survey</a>)') + (cr.lost ? ', and ' + num(cr.lost) + ' homes lost to age in those years are added back' : '') + '.' +
            (cr.seam && Math.abs(cr.seam.step - cr.seam.used) >= 5 ? ' The forecast moves ' + (cr.seam.step < 0 ? 'down ' : 'up ') + num(Math.abs(cr.seam.step)) + ' homes in ' + cr.seam.year + ', the year it takes over from SDO’s counts; that step is a join between two files, so the carry uses the forecast’s next year (' + (cr.seam.used < 0 ? 'down ' : 'up ') + num(Math.abs(cr.seam.used)) + ') instead.' : '')
            : ' It stands for the survey years: no permit count here carries it to 2026.') +
          // paul 30 Dec 2026, card "Build both": SDO's own count where it grew faster, and the renter floor while vacancy is low.
          (cr && cr.observed && cr.observed.used ? ' For ' + cr.observed.from + '–' + cr.observed.to + ' the carry uses the State Demography Office’s own count, ' + num(cr.observed.gain) + ' more households, as it is more than the forecast for those years (' + SDO_HH + ').' : '') +
          (cr && cr.floor && cr.floor.applied ? ' Rental vacancy is ' + cr.floor.pct.toFixed(1) + '%' + (cr.floor.source === 'chfa' ? ' (CHFA apartment survey, ' + esc(cr.floor.area) + (cr.floor.quarter ? ', ' + cr.floor.quarter : '') + ')' : ' (' + S.acs + ')') + ', under the 5% a healthy market needs, so the count keeps the survey’s ' + num(cr.floor.renter) + ' rentals short.' : '') +
          (cr && cr.total !== cr.forecastOnly && ((cr.observed && cr.observed.used) || (cr.floor && cr.floor.applied)) ? ' By the forecast and permits alone (the count until 30 Dec 2026) it would be ' + num(cr.forecastOnly) + '.' : ''));
      }
      if (P.wearOut) li.push(num(P.wearOut.total) + ' to replace homes that wear out or are torn down.');
      if (P.rentLimits) li.push(P.rentLimits.total > 0
        ? num(P.rentLimits.total) + ' tax credit rentals whose rent limits may end. They reach 30 years after opening (HUD’s placed-in-service year) between 2026 and 2036, the usual earliest end (15 years of compliance plus 15 of extended use). Many Colorado agreements run longer, so this is the most that could end. Keeping them affordable usually costs less than building new (' + S.chfa + ').'
        : 'No tax credit rental here reaches 30 years, the usual earliest end of its rent limits, between 2026 and 2036 (' + S.chfa + ').');
      if (P.rentLimits && P.rentLimits.undatedUnits) li.push('Not counted: ' + num(P.rentLimits.undatedUnits) + ' tax credit homes in ' + num(P.rentLimits.undated.length) + (P.rentLimits.undated.length === 1 ? ' property' : ' properties') + ' (' + P.rentLimits.undated.slice(0, 3).map(function (u) { return esc(u.name); }).join(', ') + (P.rentLimits.undated.length > 3 ? ' and others' : '') + ') have no opening year in HUD’s list, so whether their limits reach 30 years in this window is not known (' + S.chfa + ').');
      if (T.missing.length) li.push(tenMissing().trim());
      return '<ul>' + li.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul>';
    };
    out += '<h2>Homes needed, 2026 to 2036</h2>' +
      (T ? (tenDecline
        ? '<p><strong>The State Demography Office’s forecast has ' + hhTxt + 'fewer households in ' + esc(short) + ' in 2036 than at its 2026 start.</strong> Growth adds no homes, and a falling forecast does not ease today’s shortage. About ' + about(T.total) + ' homes are still needed, about ' + about(T.renter) + ' of them rentals.' + forecastLine() + '</p>'
        : '<p><strong>About ' + about(T.total) + ' more homes</strong>, about ' + about(T.renter) + ' rentals and ' + about(T.owner) + ' owner homes.' + (grow20 > 0 ? ' Over 20 years, 2024 to 2044, the figure is about ' + about(grow20) + ', counting resident growth and workers who commute in and might move closer.' : '') + forecastLine() + '</p>') + incLine() + lowLine() + tenList()
      : grow10 == null ? '<p>The forecast file has no 2026 to 2036 figure for ' + esc(short) + '.</p>'
      : decline ? '<p><strong>' + esc(short) + '’s forecast has ' + (fin(hh26) && fin(hh36) ? num(Math.abs(hh36 - hh26)) + ' ' : '') + 'fewer households in 2036 than at its 2026 start.</strong> Growth adds no homes' + (lost10 != null ? '; about ' + about(lost10) + ' still need replacing as they wear out.' : '.' + noRep) + '</p>'
        : '<p><strong>About ' + about(need10) + ' more homes</strong>' + (grow20 > 0 ? '. Over 20 years, 2024 to 2044, the figure is about ' + about(grow20) + ', counting workers who commute in and might move closer.' : '.') + '</p>' +
          '<ul><li>' + num(grow10) + ' for ' + (fin(hh26) && fin(hh36) ? num(hh36 - hh26) + ' ' : '') + 'new households, with room for people to move.</li>' +
          (lost10 != null ? '<li>' + num(lost10) + ' to replace homes that wear out or are torn down.</li>' : '<li>' + noRep.trim() + '</li>') +
          (ownShare != null ? '<li>About ' + about(need10 * ownShare) + ' owner homes and ' + about(need10 * (1 - ownShare)) + ' rental homes, if new households own and rent like today’s.</li>' : '') + '</ul>') +
      stateLine(short, g) +
      (short30 > 0 ? (T
        ? '<p><strong>Separately, the lowest-income renters:</strong> at least ' + num(short30) + ' renter households at 30% of area median income or less have no rental priced for what they can pay (renters only). It is not added above, because rent help can close part of it. It is a minimum: it assumes every home priced for them goes to them.</p>'
        : '<p><strong>On top of that, today’s shortage:</strong> at least ' + num(short30) + ' rental homes for renter households at 30% of area median income or less (renters only). It is a minimum: it assumes every home priced for them goes to them.</p>') : '') +
      besideJobs() +
      '<details class="pb-fold"><summary>How this works, and other ways to count</summary><ul>' +
        (T ? '<li>Four parts, added: the forecast’s new households with room for 5% of rentals and 2% of owner homes to stand empty; today’s shortage by DOLA’s method; homes lost to age (yearly loss rates by building age, from the Census year-built count); and tax credit rentals reaching 30 years (CHFA’s property list). Each part is split into rentals and owner homes its own way; expiring rent limits are all rentals.</li>' +
          '<li>Workers who commute in and might move closer are not in this count: they are in the 20-year figure. A worker counted here and in a neighboring county would be counted twice.</li>'
        : '<li>We take the forecast’s new households and add enough homes to leave about 5 in every 100 empty so people can move, then add homes lost to age (yearly loss rates by building age, from the Census year-built count).</li>') +
        (grow20 > 0 ? '<li>Over 20 years, 2024–2044: ' + num(grow20) + ' homes, resident growth plus workers who commute in and might move closer (the Overview’s headline).</li>' : '') +
        '<li>DOLA’s local-assessment method, 2024–2034: on the <a href="#/place/' + esc(g) + '/dola">State check</a> tab.</li>' +
        '<li>Low and high growth: the <a href="#/places/scenario?g=' + esc(g) + '">scenario builder</a>.</li>' +
      '</ul></details>';

    // 4. Area median income in dollars.
    if (ami) {
      var rows = [[30, 'Up to 30%', 'Many are older adults on fixed incomes, people with disabilities, or one full-time worker at low pay.'],
        [50, '30% to 50%', 'Often too much income for the deepest help, too little for market rents.'],
        [80, '50% to 80%', 'Many working households; the band most tax credit homes serve (up to 60%) sits here.'],
        [100, '80% to 100%', 'Often called the missing middle: too much for most programs, short of the typical home.']];
      out += '<h2>Area median income in dollars</h2><p>HUD sets area median income (AMI) for ' + esc(short) + ' at ' + money(ami) + ' for a family of four (' + S.hud + '). Each band, in dollars and rent:</p>' +
        '<div class="table-scroll"><table class="pb-table table-stack" data-nosort data-no-sort><thead><tr><th scope="col">Band</th><th scope="col" class="num">Family of four earns up to</th><th scope="col" class="num">Rent it can pay</th><th scope="col">Who is often here</th></tr></thead><tbody>' +
        rows.map(function (r) { return '<tr><th scope="row">' + r[1] + '</th><td class="num" data-label="Family of four earns up to">about ' + money(ami * r[0] / 100) + '</td><td class="num" data-label="Rent it can pay">' + money((gp.affordable_rent_monthly || {})[String(r[0])]) + ' a month</td><td data-label="Who is often here">' + esc(r[2]) + '</td></tr>'; }).join('') +
        '</tbody></table></div><p class="note">Dollar limits are the percent of the four-person median; HUD’s own limit for a band can differ slightly. Rent is 30% of that income, utilities included.</p>';
    }

    // 5. Go to the tools.
    out += '<h2>Go deeper</h2><ul class="pb-tools">' +
      [['overview', 'Overview', 'Every headline figure, with margins of error and the data-strength note'], ['people', 'Who lives here', 'Households, incomes and who commutes in'],
        ['housing', 'What housing exists', 'Homes by type, age and vacancy'], ['afford', 'What households can afford', 'The gap at each income band'],
        ['future', 'Where it’s heading', 'The forecast, year by year'], ['action', 'What to do about it', 'Homes needed and where to start']].map(function (t) {
        return '<li><a href="#/place/' + esc(g) + '/' + t[0] + '"><strong>' + esc(t[1]) + '</strong><span>' + esc(t[2]) + '</span></a></li>';
      }).join('') + '</ul></section>';
    return out;
  }

  global.LabPlaceBrief = { html: html, forCounty: function (g) { return /^08\d{3}$/.test(String(g)); } };
})(window);
