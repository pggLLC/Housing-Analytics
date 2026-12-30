// Home and Housing help, rebuilt (gaps doc, paul 30 Oct "build home and help").
//   #/            Home: find a place, member access (paul 5 Nov: sell it, no free-tools list), the five steps from a town to a deal, and where
//                 else to start. Statewide figures are the AMI gap file's own totals.
//   #/assistance  Housing help: renting, buying and keeping a home. Buyer programs and homebuyer classes come
//                 from the public site's watchlist (data/policy/homeownership-programs.json). The renter
//                 contacts are the "Start here" cards of the live renter page (housing-help.html, checked
//                 29 Oct 2026); the page links there for the full list in English and Spanish.
// The original link-list views in shell.js stay as the fallback if this file does not load.
(function (global) {
  'use strict';

  var Shell = global.LabShell, T = global.LabTpl, UI = global.LabUI, Pl = global.LabPlaces;
  var esc = Shell.esc, num = Pl.num;
  var LIVE = Pl.LIVE;
  var PROGRAMS = { watch: 'data/policy/homeownership-programs.json' };

  // ---- Home --------------------------------------------------------------------------------------
  var TOOLS = [
    ['1', 'Housing needs assessment', 'Who lives here, what they earn, what homes exist and how many more are needed.', '#/places', '#/place/0828745'],
    ['2', 'Rental market check', 'Renters, rents against the tax credit limit, supply and a capture rate.', '#/market', '#/market?g=0828745'],
    ['3', 'Buyer market check', 'What each income can pay for a home, and how resale formulas work.', '#/for-sale', '#/for-sale?g=0828745'],
    ['4', 'Free report', 'A printable needs and market summary for any place.', '#/report', '#/report?g=0828745']
  ];

  // The live homepage's own figures (js/index.js), read from the same files. A figure a file cannot support
  // is left as a dash, never a 0.
  var HOME_FILES = {
    snap: 'data/home-snapshot.json', aa: 'data/hna/chas_affordable_available.json', gap: 'data/co_ami_gap_by_county.json',
    proj: 'data/hna/projections/08.json', burden: 'data/hna/chas_affordability_gap.json',
    // How far past statewide 10-year growth landed from a trend forecast (statewideGrowth10): the coverage card's range.
    fe: 'data/hna/forecast-error.json'
  };
  // The statewide ACS profile (data/hna/summary/08.json). The hosted preview packs the per-place summary files
  // into bundles (LAB_HNA_LOAD), so it is read on its own, the way places-state.js reads one; until it arrives
  // the households figure shows a dash.
  var stateSum = null;
  function stateSummary() {
    if (stateSum) return stateSum;
    stateSum = { data: null };
    var VENDOR = global.LAB_VENDOR;
    (global.LAB_HNA_LOAD ? global.LAB_HNA_LOAD('08').then(function (r) { return r[1]; })
      : fetch(VENDOR + 'data/hna/summary/08.json').then(function (r) { if (!r.ok) throw new Error('summary ' + r.status); return r.json(); }))
      .then(function (sum) { stateSum.data = sum; Shell.render(); }).catch(function () { stateSum.data = false; });
    return stateSum;
  }
  var HSRC = {
    dp04: 'https://data.census.gov/table/ACSDP5Y2024.DP04', dp03: 'https://data.census.gov/table/ACSDP5Y2024.DP03',
    b25070: 'https://data.census.gov/table/ACSDT5Y2024.B25070', b25119: 'https://data.census.gov/table/ACSDT5Y2024.B25119', b25118: 'https://data.census.gov/table/ACSDT5Y2024.B25118',
    chas: 'https://www.huduser.gov/portal/datasets/cp.html', dola: 'https://demography.dola.colorado.gov/', stateHna: 'https://cdola.colorado.gov/press-release/dola-releases-first-ever-statewide-housing-needs-assessment',
    chfa: 'https://www.chfainfo.com/rental-housing/housing-credit'
  };
  // The state's own 2026 count (paul, 17 Nov "fix the home burden line"): Colorado Housing Needs Assessment, Statewide
  // Analysis, State Demography Office and Division of Housing, Nov 2026, p.10 ("Nearly 34% ... renters (49%) ... owners
  // (25%) ... 843,100 households"). The report, not the press release (842,900 / 26%), is the source of record.
  var STATE_HNA = {
    households: 843100, allPct: 34, renterPct: 49, ownerPct: 25, year: 2026,
    cite: '<a href="https://drive.google.com/uc?export=download&id=1T9pIRab6usCUyPfg7C3n-D9YSDTD3IS4">Colorado Housing Needs Assessment, DOLA, Nov 2026, p.10</a>'
  };
  function fin(v) { return typeof v === 'number' && isFinite(v); }
  function cnt(v) { return fin(v) && v >= 0 ? num(v) : '—'; }

  // Statewide figures. Every one is the file's own value, or a sum the live page's text already states.
  function homeFigures(d) {
    var f = {};
    var v = (d.snap && d.snap.values) || {};
    var measured = function (x) { return x == null || x === '' ? NaN : Number(x); };
    f.burden = measured(v.renter_cost_burden_pct);
    var t = d.aa && d.aa.statewide && d.aa.statewide.tiers;
    f.t30 = t && t['30']; f.t50 = t && t['50']; f.chasVintage = (d.aa && d.aa.meta && d.aa.meta.vintage) || '—';
    f.renters = d.gap && d.gap.statewide && d.gap.statewide.renter_households_total;
    f.households = d.sum && d.sum.acsProfile ? Number(d.sum.acsProfile.DP02_0001E) : NaN;
    // Owners beside renters (paul, 15 Nov): the typical home's value against the typical household's income, both
    // from the same statewide ACS 5-year profile (DP04_0089E median value of owner-occupied homes, DP03_0062E median
    // household income).
    f.value = d.sum && d.sum.acsProfile ? Number(d.sum.acsProfile.DP04_0089E) : NaN;
    f.income = d.sum && d.sum.acsProfile ? Number(d.sum.acsProfile.DP03_0062E) : NaN;
    var need = d.proj && d.proj.housing_need && d.proj.housing_need.incremental_units_needed_dola;
    var raw = Array.isArray(need) && need.length ? need[need.length - 1] : null;
    f.need = raw == null || raw === '' ? NaN : Math.round(Number(raw));
    f.sdoVintage = d.proj && d.proj.source && d.proj.source.households_vintage ? String(d.proj.source.households_vintage) : '';
    f.needYear = d.snap && d.snap.deficit_growth_basis && d.snap.deficit_growth_basis.projection_years ? d.snap.deficit_growth_basis.projection_years[1] : 2044;
    f.lihtcCount = Number(v.lihtc_property_count); f.lihtcPerYr = Number(v.average_lihtc_units_per_year);
    f.newPerYr = Number(v.average_lihtc_new_construction_units_per_year); f.presPerYr = measured(v.average_lihtc_preservation_units_per_year);
    var gb = d.snap && d.snap.deficit_growth_basis;
    // Since 29 Dec 2026 the ≤60% renter share is HUD CHAS (home-snapshot basis.le60_source); older snapshots carry none.
    f.le60Chas = !!(gb && /^HUD CHAS/.test(String(gb.le60_source || ''))); f.le60Years = f.le60Chas ? String(gb.le60_source).replace(/^HUD CHAS /, '').replace('-', '\u2013') : '';
    f.renterGrowth = Number(v.annual_le60_renter_household_growth); f.coverage = Number(v.lihtc_new_construction_coverage_of_le60_renter_growth);
    // The share at the forecast pace, then as it would be had growth missed as two in three past statewide trend
    // forecasts did (drift review 27 Dec 2026: the card gave one figure with no range). More growth than forecast
    // lowers the share, less raises it.
    var g = d.fe && d.fe.statewideGrowth10;
    f.covLow = g && g.high > 0 && fin(f.coverage) ? f.coverage / g.high : NaN; f.covHigh = g && g.low > 0 && fin(f.coverage) ? f.coverage / g.low : NaN;
    f.growthLow = g ? g.low : NaN; f.growthHigh = g ? g.high : NaN; f.growthN = g && g.launches ? g.launches.length : 0;
    f.growthFirst = g && g.launches && g.launches.length ? g.launches[0].launch : null; f.growthLast = g && g.launches && g.launches.length ? g.launches[g.launches.length - 1].launch : null;
    // Owners and renters together who pay 30% or more (HUD CHAS), summed over the 64 counties: the live page's
    // "nearly 1 in 3 Colorado households, about 720,000" (CHAS 2019-2023).
    // Split by tenure (paul, 16 Nov: renters and owners side by side wherever the data allows).
    var burdened = 0, all = 0, by = { renter_hh_by_ami: [0, 0], owner_hh_by_ami: [0, 0] };
    var cs = d.burden && d.burden.counties; cs = cs ? (Array.isArray(cs) ? cs : Object.keys(cs).map(function (k) { return cs[k]; })) : [];
    cs.forEach(function (c) { Object.keys(by).forEach(function (k) { var x = c[k] || {}; Object.keys(x).forEach(function (b) { by[k][0] += x[b].cost_burdened_30pct || 0; by[k][1] += x[b].total || 0; burdened += x[b].cost_burdened_30pct || 0; all += x[b].total || 0; }); }); });
    f.allBurdened = burdened > 0 ? burdened : NaN; f.allBurdenedShare = all > 0 ? burdened / all : NaN;
    f.rentBurdened = by.renter_hh_by_ami[0] > 0 ? by.renter_hh_by_ami[0] : NaN; f.rentBurdenedShare = by.renter_hh_by_ami[1] > 0 ? by.renter_hh_by_ami[0] / by.renter_hh_by_ami[1] : NaN;
    f.ownBurdened = by.owner_hh_by_ami[0] > 0 ? by.owner_hh_by_ami[0] : NaN; f.ownBurdenedShare = by.owner_hh_by_ami[1] > 0 ? by.owner_hh_by_ami[0] / by.owner_hh_by_ami[1] : NaN;
    // The owner gap: what it takes to buy the typical home, against what owners and renters earn (ACS B25119).
    var ti = d.tenure && d.tenure.geos && d.tenure.geos['08'];
    f.incOwner = ti && ti.owner > 0 ? ti.owner : NaN; f.incRenter = ti && ti.renter > 0 ? ti.renter : NaN;
    // The owner's home value over the owner household's income, one group on both sides (audit CP-03, paul 17 Dec
    // 2026, decision 2: 4.6, $539,400 / $117,732 B25119). Over all households, renters included, it read 5.6.
    f.priceRatio = f.value > 0 && f.incOwner > 0 ? f.value / f.incOwner : NaN;
    f.tenureYears = d.tenure && d.tenure.meta ? d.tenure.meta.vintage : '';
    f.rentMed = d.sum && d.sum.acsProfile ? Number(d.sum.acsProfile.DP04_0134E) : NaN;
    f.og = global.LabTpl.ownerGap(f.value, f.rentMed);
    // Renters alone in the same HUD count, so the page can say why it sits below the Census survey's share (paul, 17 Nov).
    f.renterBurdenChas = fin(f.rentBurdenedShare) ? f.rentBurdenedShare * 100 : NaN;
    return f;
  }

  // A bar of 100 households: how many have a home they can afford and get into.
  function per100Bar(per100, label) {
    if (!fin(per100)) return '';
    var w = Math.max(0, Math.min(100, per100));
    return '<div class="hg-bar" role="img" aria-label="' + esc(label) + '"><span class="hg-fill" style="width:' + w.toFixed(1) + '%"></span></div>' +
      '<p class="hg-bar-key"><span><b>' + Math.round(per100) + '</b> homes</span><span>per <b>100</b> households</span></p>';
  }

  function glanceCard(o) {
    return '<article class="hg-card"><h3>' + esc(o.title) + '</h3><p class="hg-value">' + esc(o.value) + '</p>' +
      '<p class="hg-plain">' + esc(o.plain) + '</p>' + (o.graphic || '') +
      '<details class="hg-how"><summary>How this is counted</summary><p>' + o.how + '</p></details>' +
      '<p class="metric-source">' + o.src + '</p></article>';
  }

  function glance(f) {
    var cov = fin(f.coverage) && f.coverage > 0 && fin(f.newPerYr) && f.newPerYr > 0 && fin(f.renterGrowth) && f.renterGrowth > 0;
    var t30 = f.t30 || {};
    var cards = [
      glanceCard({ title: 'Renters paying 30% or more of income', value: fin(f.burden) && f.burden > 0 ? f.burden.toFixed(1) + '%' : '—',
        plain: 'The usual line for cost burden: rent and utilities take 30% or more of the household’s income.',
        graphic: fin(f.burden) ? per100Bar(f.burden, Math.round(f.burden) + ' of every 100 renter households').replace('homes</span><span>per <b>100</b> households', 'renters</span><span>of every <b>100</b>') : '',
        how: 'Share of Colorado renter households whose gross rent (rent plus utilities) is 30% or more of household income. The Census leaves out renters whose share can’t be computed, such as those with no income or no cash rent, so this runs a little above HUD’s count' +
          (fin(f.renterBurdenChas) ? ' of ' + f.renterBurdenChas.toFixed(1) + '% (CHAS ' + esc(f.chasVintage) + ')' : '') + ' and close to the state’s 49% for 2026 (' + STATE_HNA.cite + ').',
        src: '<a href="' + HSRC.b25070 + '">ACS 2020–2024, table B25070</a>' }),
      glanceCard({ title: 'Owners paying 30% or more of income', value: fin(f.ownBurdenedShare) ? (f.ownBurdenedShare * 100).toFixed(1) + '%' : '—',
        plain: 'The same line for owners: the mortgage, taxes, insurance and utilities take 30% or more of the household’s income.',
        graphic: fin(f.ownBurdenedShare) ? per100Bar(f.ownBurdenedShare * 100, Math.round(f.ownBurdenedShare * 100) + ' of every 100 owner households').replace('homes</span><span>per <b>100</b> households', 'owners</span><span>of every <b>100</b>') : '',
        how: 'Share of Colorado owner households whose housing costs are 30% or more of household income: ' + cnt(f.ownBurdened) + ' owner households. HUD’s CHAS count; for renters it gives ' + (fin(f.rentBurdenedShare) ? (f.rentBurdenedShare * 100).toFixed(1) + '%' : '—') + ', lower than the ACS figure beside it because the years and the way income is counted differ.',
        src: '<a href="' + HSRC.chas + '">HUD CHAS ' + esc(f.chasVintage) + '</a>' }),
      glanceCard({ title: 'Homes short for renters ≤30% AMI', value: cnt(t30.homes_short),
        plain: 'Homes Colorado lacks for renters earning 30% or less of area median income (AMI), counting only homes they can afford that higher earners don’t already rent.',
        graphic: per100Bar(t30.homes_per_100_households, Math.round(t30.homes_per_100_households) + ' affordable, available homes for every 100 renter households at or below 30% of area median income'),
        how: 'A count of homes, not people. ' + cnt(t30.renter_households) + ' renter households earn up to 30% of area median income, and only ' + cnt(t30.affordable_available_homes) +
          ' homes they can afford are vacant or rented by someone in that group: ' + (fin(t30.homes_per_100_households) ? Math.round(t30.homes_per_100_households) : '—') +
          ' for every 100 households. Cheap homes rented by higher-income households don’t count, because no one in the group can move in. The newer Census count of homes priced for these renters, and why it is larger, is on <a href="#/places/deep-dive">the Colorado deep dive</a>.',
        src: '<a href="' + HSRC.chas + '">HUD CHAS ' + esc(f.chasVintage) + '</a>' }),
      glanceCard({ title: 'Homes Colorado needs by ' + f.needYear, value: cnt(f.need),
        plain: 'New homes needed for 20 years of household growth, at all incomes. This is growth only, separate from today’s shortfall.',
        how: 'Additional homes Colorado needs by ' + f.needYear + ' to house projected household growth at a healthy vacancy rate, all incomes. Counts growth only: not today’s shortfall, and not reduced by existing affordable or naturally affordable homes. Base year 2024.',
        src: 'COHO estimate from the <a href="' + HSRC.dola + '">State Demography Office household forecast' + (f.sdoVintage ? ', Vintage ' + esc(f.sdoVintage) : '') + '</a>' }),
      glanceCard({ title: 'New tax-credit homes against new low-income renters', value: cov ? Math.round(f.coverage * 100) + '% covered' : '—',
        plain: 'How much of each year’s growth in renters at or below 60% AMI new tax-credit construction keeps up with, at the forecast pace.' +
          (fin(f.covLow) && fin(f.covHigh) ? ' If growth misses the forecast as past ones did, about ' + Math.round(f.covLow * 100) + '% to ' + Math.round(f.covHigh * 100) + '%.' : ''),
        graphic: cov ? per100Bar(f.coverage * 100, Math.round(f.coverage * 100) + '% of new low-income renter households covered by new tax-credit homes').replace('homes</span><span>per <b>100</b> households', 'covered</span><span>of each year’s <b>100</b> new renters') : '',
        how: 'New LIHTC construction (' + (cov ? num(f.newPerYr) : '—') + ' homes a year, 10-year average) covers this share of projected new ≤60% AMI renter households (' + (cov ? num(f.renterGrowth) : '—') +
          ' a year: DOLA household growth × the share of all households that are renters at ≤60% AMI, ' + (f.le60Chas ? 'from HUD CHAS ' + f.le60Years + ', each household at the limit for its size' : 'from ACS 2020–2024') + '), before any losses from the existing affordable stock, which no source here measures.' +
          (fin(f.covLow) && fin(f.covHigh) ? ' The range: in two of three of ' + f.growthN + ' ten-year spans launched ' + f.growthFirst + ' to ' + f.growthLast + ', Colorado grew ' + f.growthLow.toFixed(2) + ' to ' + f.growthHigh.toFixed(2) +
            ' times what a trend forecast gave (State Demography Office estimates); faster growth than forecast gives the low end. It tests trend forecasts, not the State’s own, for which no track record is published.' : '') + ' Acquisition and rehab (' + (fin(f.presPerYr) ? num(f.presPerYr) : '—') + ' a year) preserves homes; it does not add to them.',
        src: (f.le60Chas ? '<a href="https://www.huduser.gov/portal/datasets/cp.html">HUD CHAS ' + f.le60Years + '</a>' : '<a href="' + HSRC.b25118 + '">ACS 2020–2024 (B25118)</a>') + ' · <a href="' + HSRC.dola + '">State Demography Office household forecast' + (f.sdoVintage ? ', Vintage ' + esc(f.sdoVintage) : '') + ', from 2024</a> · <a href="' + HSRC.chfa + '">CHFA tax credit properties</a>' })
    ];
    return '<section class="home-glance" aria-labelledby="h-glance"><h2 id="h-glance">A closer look at Colorado’s numbers</h2><p class="hg-lede">Three of these are the figures at the top, with how each is counted and where it comes from. Two are new: owners who pay too much, and how far new tax-credit homes keep up with new low-income renters.</p><div class="hg-grid">' + cards.join('') + '</div>' +
      '<div class="hg-read"><p><strong>Why this matters.</strong> The shortfall is deepest for the lowest-income renters. At the forecast pace, new tax-credit homes cover only part of each year’s growth in low-income renters' +
        (fin(f.covLow) && fin(f.covHigh) ? ' (about ' + Math.round(f.covLow * 100) + '% to ' + Math.round(f.covHigh * 100) + '% if growth misses the forecast as past ones did)' : '') + ', and none of the existing shortfall.</p>' +
      '<p><strong>What to decide.</strong> Which income band a project should serve, and whether to add new homes or keep existing affordable ones. Statewide figures hide wide local differences, so check your town’s numbers before you decide.</p></div>' +
      '<p class="hg-burden">Across Colorado, roughly half of <strong>renters</strong> pay 30% or more of their income for housing (' + (fin(f.burden) ? f.burden.toFixed(1) + '% in ' : '') + '<a href="' + HSRC.b25070 + '">ACS 2020–2024</a>' +
        (fin(f.renterBurdenChas) ? '; ' + f.renterBurdenChas.toFixed(1) + '% in HUD CHAS ' + esc(f.chasVintage) : '') + '). Counting <strong>homeowners</strong> too, the state’s housing needs assessment counts <strong>' + num(STATE_HNA.households) + '</strong> cost-burdened households in ' + STATE_HNA.year +
        ', about ' + STATE_HNA.allPct + '%: ' + STATE_HNA.renterPct + '% of renters and ' + STATE_HNA.ownerPct + '% of owners (' + STATE_HNA.cite + '). HUD’s count from earlier years puts it at ' +
        (fin(f.allBurdenedShare) && f.allBurdenedShare > 0.28 && f.allBurdenedShare < 0.34 ? 'nearly 1 in 3' : (fin(f.allBurdenedShare) ? Math.round(f.allBurdenedShare * 100) + '% of' : 'many')) +
        ' households, about <strong>' + (fin(f.allBurdened) ? num(Math.round(f.allBurdened / 1000) * 1000) : '—') + '</strong>' +
        (fin(f.rentBurdened) && fin(f.ownBurdened) ? ': <strong>' + num(f.rentBurdened) + ' renter households</strong> (' + Math.round(f.rentBurdenedShare * 100) + '% of renters) and <strong>' + num(f.ownBurdened) + ' owner households</strong> (' + Math.round(f.ownBurdenedShare * 100) + '% of owners)' : '') +
        ' (<a href="' + HSRC.chas + '">HUD CHAS ' + esc(f.chasVintage) + '</a>). The state’s count applies Census survey data from 2022 to 2024 to 2026 households, so it is a newer count, not a correction of HUD’s.</p>' +
      '<p class="note">Educational; not a substitute for lender underwriting or legal advice.</p></section>';
  }

  // Counties plus the towns and CDPs the site has a page for: the count the ranking covers. Counted, never typed,
  // so it cannot go stale (the old home page's count once did).
  function placeCount() {
    var towns = Shell.inHub('places', function (e) { return e.role === 'generated-place'; }).length, counties = Pl.countyEntries().length;
    return towns && counties ? towns + counties : 0;
  }
  function allPlaces() { return placeCount() ? 'all ' + num(placeCount()) + ' places' : 'every town and county'; }

  // "What brings you here?": the live homepage's six doors (js/home-jurisdiction-search.js DOORS), each with
  // the lab pages its next steps point to.
  var DOORS = [
    ['council', 'I work for a town or county', [['Pick your town: full needs assessment', '#/places'], ['Compare with other Colorado places', '#/places/ranking'], ['What other Colorado towns offer builders', '#/places/incentives'], ['How to get affordable homes built here', '#/places/attract-housing']]],
    ['build', 'I develop housing', [['Where tax credit housing fits: Opportunity finder', '#/finder'], ['Test a project: Quick tax credit estimate', '#/deal-calculator'], ['Funding programs that fit', '#/places/deep-dive?tab=funding'], ['Pick your town: full needs assessment', '#/places']]],
    ['operate', 'I run a housing authority or nonprofit', [['What a housing authority can do', '#/guide/housing-authority'], ['Homes at risk of losing affordability', '#/opportunity/preservation'], ['Resident services', '#/guide/resident-services'], ['Pick your town: full needs assessment', '#/places']]],
    ['fund', 'I fund, lend or invest', [['Where housing money goes', '#/money'], ['Colorado tax credit awards by year', '#/tax-credit-history'], ['Funded deals, one page each', '#/deals'], ['Pick your town: full needs assessment', '#/places']]],
    ['analyze', 'I research or report on housing', [['Pick your town: full needs assessment', '#/places'], ['Compare with other Colorado places', '#/places/ranking'], ['Sources and how we check them', '#/data/trust'], ['Every data source', '#/data/sources']]],
    ['rent', 'I need a place to live', [['Rent help, eviction help and vouchers (English y español)', '#/assistance'], ['Free housing help line: Colorado Housing Connects, 1-844-926-6632', 'https://coloradohousingconnects.org/'], ['Search income-restricted rentals: ColoradoHousingSearch.com', 'https://www.coloradohousingsearch.com/'], ['Thinking about buying? Help for homebuyers', LIVE + 'help-for-homebuyers.html']]]
  ];
  // Home's own address with one setting changed: the role picked (door), the town picked (town) or the search (q).
  function homeHref(params, set) {
    // Everything else Home keeps in its address (the map's measure and county, the table's region) stays as it is.
    var q = new URLSearchParams(params.toString());
    ['door', 'town', 'q'].forEach(function (k) { var v = set && k in set ? set[k] : params.get(k); if (v) q.set(k, v); else q.delete(k); });
    var t = q.toString();
    return '#/' + (t ? '?' + t : '');
  }
  function validPlace(g) { return /^08\d{3}(\d{2})?$/.test(String(g || '')); }
  // A door's link, opened on the town picked on Home when the page takes one.
  function onPlace(href, g) {
    if (!validPlace(g) || /^https/.test(href)) return href;
    if (href === '#/places') return '#/place/' + g;
    if (['#/finder', '#/deal-calculator', '#/market', '#/for-sale', '#/recommendation'].indexOf(href) > -1) return href + '?g=' + g;
    return href;
  }
  function doorLinks(d, g) {
    return '<ul>' + d[2].map(function (l) { return '<li><a href="' + esc(onPlace(l[1], g)) + '">' + esc(l[0]) + (/^https/.test(l[1]) && l[1].indexOf(LIVE) !== 0 ? ' ↗' : '') + '</a></li>'; }).join('') + '</ul>';
  }
  // The links show as soon as a role is picked: no town is needed (on the old home page they waited for one).
  // "Who it's for" (paul 3 Dec 2026, "build the Home purpose line"; a first visitor had asked "what's this for?"): a
  // stacked list under the search, each row naming who and what they get, so no role sits cut off past the screen edge
  // as the chips did. A row opens the same next steps the chip did; Looking for a home goes straight to Housing help;
  // funders and researchers are one tap away under More roles. All six roles and their links are kept, and an old
  // ?door=rent address still shows that role's next steps.
  var WHO = { council: ['Town and county staff, councils', 'Your town or county’s need, ready for a housing plan'],
    build: ['Developers and lenders', 'Test a project, find where it fits'],
    operate: ['Housing authorities and nonprofits', 'Homes at risk, and what you can do'],
    fund: ['Funders and investors', 'Where housing money goes, and funded deals'],
    analyze: ['Researchers and reporters', 'Compare places, and every source'] };
  function doors(params) {
    var picked = params.get('door'), g = params.get('town');
    var d = DOORS.filter(function (x) { return x[0] === picked; })[0];
    var row = function (id) {
      var w = WHO[id];
      return '<li><a class="hw-row" href="' + esc(homeHref(params, { door: id === picked ? '' : id, q: '' })) + '"' + (id === picked ? ' aria-current="true"' : '') + '>' +
        '<span><b>' + esc(w[0]) + '</b><span class="hw-what">' + esc(w[1]) + '</span></span><span class="hw-go" aria-hidden="true">→</span></a></li>';
    };
    var more = picked === 'fund' || picked === 'analyze';
    return '<div class="home-doors home-who"><p class="hd-ask" id="hd-ask">Start from your role</p><ul class="hw-list" aria-labelledby="hd-ask">' +
      // Looking for a home leads the list (audit CP-J06: as the fourth row it sat below the first screen on a phone and
      // on a 1280x900 desktop). The order on screen is the order in the page, so keyboard and screen reader agree.
      '<li class="hh-help"><a href="#/assistance" class="hw-row"' + (picked === 'rent' ? ' aria-current="true"' : '') + '><span><b>Looking for a home?</b><span class="hw-what">Rent help, homebuying help, vouchers · English y español</span></span><span class="hw-go" aria-hidden="true">→</span></a></li>' +
      ['council', 'build', 'operate'].map(row).join('') + '</ul>' +
      '<details class="hw-more"' + (more ? ' open' : '') + '><summary>More roles: funders and investors, researchers and reporters</summary><ul class="hw-list">' + ['fund', 'analyze'].map(row).join('') + '</ul></details>' +
      (d ? '<div class="hd-next"><p class="hd-title">Next steps for you</p>' + doorLinks(d, g) + '</div>' : '') + '</div>';
  }

  // Typing a town: matches under the box, on Home. Picking one shows its answer card, also on Home.
  function found(params) {
    var q = params.get('q');
    if (!q) return '';
    var all = Pl.countyEntries().concat(Shell.inHub('places', function (e) { return e.role === 'generated-place'; }));
    var hits = all.filter(Shell.matches(q));
    return '<div class="hh-found"><p class="count" role="status">' + (hits.length === 0 ? 'No Colorado town or county matches. Check the spelling.' : hits.length > 6 ? 'Showing 6 of ' + hits.length + '. Type more to narrow the list.' : hits.length + (hits.length === 1 ? ' match.' : ' matches.')) + '</p>' +
      '<ul>' + hits.slice(0, 6).map(function (e) { return '<li><a href="' + esc(homeHref(params, { town: e.geoid, q: '' })) + '">' + esc(e.label) + '</a></li>'; }).join('') + '</ul></div>' +
      // The preview sits after the list, not in it, so the list stays only the places to pick.
      (q.trim().length >= 2 && hits.length ? preview(params, hits[0]) : '');
  }

  // Dates read as words on Home ("October 21, 2026"), not ISO (QA pass 3 Dec 2026, paul "Send all fixes"). A value that
  // is not a plain YYYY-MM-DD day is shown as it is.
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function longDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    return m ? MONTHS[Number(m[2]) - 1] + ' ' + Number(m[3]) + ', ' + m[1] : String(iso || '');
  }

  // The renter square already shows the share paying 30% or more, with its source, so the list leaves that fact out.
  function afterSquare(facts, square) {
    return square ? facts.filter(function (f) { return f.key !== 'pct_cost_burdened'; }) : facts;
  }

  // The answer is the picture (paul, 2 Dec 2026 "build these five ideas", idea 1): while a visitor types, the top match's own
  // figures show under the list before they tap, from the same digest and engine as the answer card. Two figures and the
  // town's renter square; the full card is one tap away.
  function preview(params, e) {
    var c = digestFor(e.geoid), HJS = global.HomeJurisdictionSearch;
    var facts = c.data && HJS ? HJS.answerFacts(c.data) : [], sq = placeSquare(facts);
    var body = c.error ? '' : !c.data ? '<p class="note">Loading ' + esc(e.label) + '’s figures…</p>'
      : !facts.length ? '<p class="note">The Census sample here is too small for a headline figure.</p>'
      : sq + '<dl class="hp-facts">' + afterSquare(facts, sq).slice(0, sq ? 1 : 2).map(function (f) {
          return '<div><dt>' + esc(f.label) + '</dt><dd><b>' + esc(f.value) + '</b> <span class="metric-source">' + esc(f.source) + '</span></dd></div>';
        }).join('') + '</dl>';
    return '<div class="hh-preview" aria-live="polite"><p class="hp-name">' + esc(e.label) + '</p>' + body +
      '<a class="hp-open" href="' + esc(homeHref(params, { town: e.geoid, q: '' })) + '">See ' + esc(e.label) + '’s figures →</a></div>';
  }

  // Each place's own picture (idea 2): its renters as 100 squares, the share paying 30% or more filled. Drawn from the
  // place's own "Renters stretched by rent" figure, never a stock image; no figure is added. Nothing is drawn when the
  // figure is missing.
  // The trailing "(…)" the engine adds to a fact's note when the figure needs a caveat (js/home-jurisdiction-search.js caveat()).
  function caveatOf(note) {
    var m = / \(([^()]*)\)$/.exec(String(note || ''));
    return m ? ' (' + m[1] + ')' : '';
  }
  function placeSquare(facts) {
    var f = (facts || []).filter(function (x) { return x.key === 'pct_cost_burdened'; })[0];
    var v = f ? parseFloat(String(f.value).replace(/[^\d.]/g, '')) : NaN;
    if (!fin(v) || v < 0 || v > 100) return '';
    var on = Math.round(v), cells = '';
    for (var i = 0; i < 100; i++) cells += '<rect x="' + (i % 10) * 7 + '" y="' + Math.floor(i / 10) * 7 + '" width="6" height="6" rx="1"' + (i < on ? ' class="on"' : '') + '/>';
    return '<figure class="place-square"><svg viewBox="0 0 69 69" width="69" height="69" role="img" aria-label="' + esc(on + ' of every 100 renter households pay 30% or more of income') + '">' + cells + '</svg>' +
      // The engine's caveat ("county figure", "small sample, treat as rough") rides along: the list no longer shows
      // this fact, so the square is the only place a rough estimate can say so (Codex on HA #3176).
      '<figcaption><span class="ps-k">' + esc(f.label || 'Renters stretched by rent') + '</span> <b>' + on + ' of every 100</b> renter households pay 30% or more of their income on rent and utilities' +
      esc(caveatOf(f.note)) + (f.source ? ' <span class="metric-source">' + esc(f.source) + '</span>' : '') + '</figcaption></figure>';
  }

  // "Continue where you left off" (the old home page's resume strip): the place this browser last worked on,
  // with the three steps people come back to. It names no step number: visiting a page does not mark it done.
  // A place saved by the public site's older workflow (js/workflow-state-core.js: the active project's id under
  // coho_wf_active, the project under coho_wf_project_<id>, its place under .jurisdiction). Read only, so a
  // visitor who picked a place before Home was rebuilt still gets the resume line. Never written here.
  function workflowPlace() {
    try {
      var id = JSON.parse(global.localStorage.getItem('coho_wf_active') || 'null');
      if (!id) return null;
      var j = (JSON.parse(global.localStorage.getItem('coho_wf_project_' + id) || 'null') || {}).jurisdiction;
      return j && validPlace(j.geoid) && j.name ? { geoid: String(j.geoid), label: String(j.name), key: id + '|' + j.geoid } : null;
    } catch (e) { return null; }
  }
  // Clear on Home sets that older place aside under a key of this page's own (RESUME_OFF), since the workflow's
  // storage is never written here. It shows again once the workflow holds a different project or place.
  var RESUME_OFF = 'coho-lab-resume-off';
  function savedWorkflowPlace() {
    var w = workflowPlace();
    if (!w) return null;
    try { if (global.localStorage.getItem(RESUME_OFF) === w.key) return null; } catch (e) { /* storage off: show it */ }
    return { geoid: w.geoid, label: w.label };
  }
  // Clear (feature check, 13 Nov 2026: every other hub page could clear the working place from its "Working on"
  // line; Home could only swap it). One button on the resume line and one on a picked place's card.
  function clearButton(params, label) {
    return '<button type="button" class="hh-clear" data-home-clear="1" data-to="' + esc(homeHref(params, { town: '', q: '' })) + '" aria-label="Clear ' + esc(label) + ' as the place you are working on">Clear</button>';
  }
  var cleared = false;
  if (global.document && global.addEventListener) {
    global.addEventListener('hashchange', function () { cleared = false; });
    global.document.addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-home-clear]');
      if (!b) return;
      if (global.LabHna && global.LabHna.clearWorking) global.LabHna.clearWorking();
      var w = workflowPlace();
      try { if (w) global.localStorage.setItem(RESUME_OFF, w.key); } catch (e) { /* storage off: nothing was kept */ }
      cleared = true;
      // A picked place's card is in the address (?town=); leaving it there would pick the place again.
      var to = b.getAttribute('data-to') || '#/';
      if (location.hash !== to && (location.hash || '#/') !== to) history.pushState(null, '', to);
      Shell.render();
      var said = document.getElementById('hh-cleared');
      if (said) said.focus({ preventScroll: true });
    });
  }
  function resume(params) {
    var w = (global.LabHna && global.LabHna.working ? global.LabHna.working() : null) || savedWorkflowPlace();
    if (validPlace(params.get('town')) || params.get('q')) return '';
    if (!w) return cleared ? '<p class="hh-resume" id="hh-cleared" tabindex="-1">Place cleared. Pick a town or county to start again.</p>' : '';
    var g = w.geoid;
    return '<p class="hh-resume"><span>Continue where you left off:</span> <a href="#/place/' + esc(g) + '"><strong>' + esc(w.label) + '</strong>’s needs assessment</a> · ' +
      '<a href="' + esc(onPlace('#/market', g)) + '">Rental market check</a> · <a href="' + esc(onPlace('#/deal-calculator', g)) + '">Quick tax credit estimate</a> · ' +
      '<a href="' + esc(homeHref(params, { town: g })) + '">Its headline figures</a> · ' + clearButton(params, w.label) + '</p>';
  }
  function firstMatch(q) {
    if (!q) return null;
    return Pl.countyEntries().concat(Shell.inHub('places', function (e) { return e.role === 'generated-place'; })).filter(Shell.matches(q))[0] || null;
  }
  // One place's own figures, on Home (the live homepage's answer card). The figures and their wording are the
  // public site's: js/home-jurisdiction-search.js answerFacts, read from the place's metrics digest.
  var digests = {};
  function digestFor(g) {
    var c = digests[g];
    if (c) return c;
    c = digests[g] = { data: null, error: false };
    var VENDOR = global.LAB_VENDOR;
    (global.LAB_HNA_LOAD ? global.LAB_HNA_LOAD(g).then(function (r) { return r[0]; })
      : fetch(VENDOR + 'data/hna/jurisdiction-metrics-digest/' + g + '.json').then(function (r) { if (!r.ok) throw new Error('digest ' + r.status); return r.json(); }))
      .then(function (d) { c.data = d; Shell.render(); }).catch(function () { c.error = true; Shell.render(); });
    return c;
  }
  // The typical home value on a picked place's card (paul, 3 Dec 2026: "if the assessors sales median is more accurate
  // show it and the deviation from Zillow"). Where county assessor records give the place 20 or more recorded sales
  // (data/hna/assessor-sales.json, the same file and median the For-sale page reads, site/market.js salesOf), the card
  // shows that median, and says how far the digest's own figure (Zillow, or the Census where Zillow has none) sits from
  // it. Elsewhere the fact stays as the public site's engine writes it: Zillow, then the Census.
  var SALES = { sales: 'data/hna/assessor-sales.json' };
  var HOME_TOP = 2000001; // the Census writes "$2,000,000 or more" as this (js/home-jurisdiction-search.js ACS_TOP_CODES)
  function otherValue(m) {
    var v = m && Number(m.value);
    if (!(v > 0)) return null;
    var id = String(m.source_id || ''), acs = !/zillow|zhvi/i.test(id);
    if (acs && v === HOME_TOP) return { v: v, label: 'the Census median ($2,000,000 or more)', top: true };
    return { v: v, label: id === 'zillow-zhvi-county-adjusted' ? 'the county-adjusted Zillow estimate' : acs ? 'the Census median' : 'Zillow’s typical value' };
  }
  function withSales(facts, g, digest) {
    var x = UI.load(SALES), M = global.LabMarket;
    if (!x.data || !M || !M.salesOf) return facts;
    var isCounty = String(g).length === 5;
    var sold = M.salesOf({ x: { sales: x.data.sales }, entry: { geoid: g }, isCounty: isCounty, fips: isCounty ? g : null });
    if (!sold) return facts;
    var o = otherValue(digest && digest.metrics && digest.metrics.median_home_value), gap = '';
    if (o && o.top) gap = '; ' + o.label;
    else if (o) {
      var d = Math.round((o.v - sold.median) / sold.median * 100);
      gap = '; ' + o.label + ' is $' + num(Math.round(o.v)) + ', ' + (d === 0 ? 'about the same' : Math.abs(d) + '% ' + (d > 0 ? 'higher' : 'lower'));
    }
    var fact = { key: 'median_home_value', label: 'Typical home value', value: '$' + num(Math.round(sold.median)),
      note: 'median of ' + num(sold.n) + ' recorded ' + sold.what + ' sales, ' + sold.window + (sold.part ? ' (' + sold.part + ')' : '') + gap,
      source: sold.source + (sold.window ? ', ' + sold.window : '') };
    var out = facts.filter(function (f) { return f.key !== 'median_home_value'; });
    out.push(fact);
    return out;
  }
  // The one number a resident or planner came for (new-visitor test, 6 Dec 2026): the place page's own headline, "X is
  // short about N rental homes its lowest-income renters can afford and get", with the same HUD CHAS source. Towns
  // only, as on the place page; a county card, or a town HUD does not count, shows none.
  function shortLine(g) {
    if (!Pl || !Pl.data || !Pl.placeFacts || !Pl.ladder || String(g).length === 5) return '';
    var d = Pl.data().data, aa = d && d.aa, rec = aa && aa.places && aa.places[g];
    if (!d || !rec || !rec.tiers) return '';
    var f = Pl.placeFacts(g, d), vintage = (aa.meta && aa.meta.vintage) || '';
    var h = f ? Pl.ladder(f, { tiers: rec.tiers, byRent: rec.homes_by_rent || null, vintage: vintage, burden: null }, 'head') : null;
    if (!h || !h.text) return '';
    return '<p class="ha-short"><strong>' + esc(h.text) + '</strong> <span class="metric-source"><a href="' + esc(Pl.SRC && Pl.SRC.chas || 'https://www.huduser.gov/portal/datasets/cp.html') + '">HUD CHAS ' + esc(vintage) + '</a></span></p>';
  }
  function answer(params) {
    var g = params.get('town');
    if (!validPlace(g)) return '';
    var e = Pl.entryFor(g), label = e ? e.label : g;
    if (global.LabHna && global.LabHna.setWorking) global.LabHna.setWorking(g, label);
    var c = digestFor(g), HJS = global.HomeJurisdictionSearch;
    var facts = c.data && HJS ? withSales(HJS.answerFacts(c.data), g, c.data) : [], sq = placeSquare(facts);
    var d = DOORS.filter(function (x) { return x[0] === params.get('door'); })[0];
    var body = c.error ? '<p class="note">This place’s figures did not load. This is a loading problem, not missing data. Its full page is still open below.</p>'
      : !c.data ? '<p role="status" class="note">Loading ' + esc(label) + '’s figures…</p>'
      : !facts.length ? '<p class="note">The Census sample here is too small for a headline figure. The full page shows what is known.</p>'
      : sq + '<dl class="ha-facts">' + afterSquare(facts, sq).map(function (f) {
          return '<div><dt>' + esc(f.label) + '</dt><dd><b>' + esc(f.value) + '</b> ' + esc(f.note) + ' <span class="metric-source">' + esc(f.source) + '</span></dd></div>';
        }).join('') + '</dl>';
    // The way on comes before the figures (audit CP-J04: after a long summary it sat 800 to 980px down a phone screen).
    return '<section class="home-answer" aria-labelledby="ha-h"><h2 id="ha-h">' + esc(label) + '</h2>' +
      '<p class="actions"><a class="button-link" href="#/place/' + esc(g) + '">Open ' + esc(label) + '’s full needs assessment →</a></p>' + shortLine(g) + body + duesFor(e, label) +
      (d ? '<p class="hd-title">Next steps for you</p>' + doorLinks(d, g) : '') +
      // The old home page's own two extras for a picked place: its short profile page and its data file.
      '<p class="ha-more">' + (e && /^places\//.test(e.path || '') ? '<a href="' + esc(LIVE + e.path) + '">' + esc(label) + '’s short profile page</a> · ' : '') +
      '<a href="' + esc(LIVE + 'data/hna/jurisdiction-metrics-digest/' + g + '.json') + '">The data file behind these figures</a></p>' +
      '<p class="ha-clear"><a href="' + esc(homeHref(params, { town: '' })) + '">Pick another town or county</a> · ' + clearButton(params, label) + '</p></section>';
  }

  // What is due next (idea 4, paul 2 Dec 2026): the next dates a town, county or builder has to meet, from the calendar's
  // own files (site/calendar.js entries: CHFA's QAP calendar, DOLA's Prop 123 dates, law dates) and the two dates SB24-174
  // sets in its own words. Read 2 Dec 2026 from the enrolled act: "NO LATER THAN DECEMBER 31, 2026, EACH LOCAL GOVERNMENT
  // SHALL CONDUCT AND PUBLISH A LOCAL HOUSING NEEDS ASSESSMENT" (C.R.S. 24-32-3703(1)(a)); "BY JANUARY 1, 2028 ... A LOCAL
  // GOVERNMENT SHALL MAKE A HOUSING ACTION PLAN" (24-32-3705(1)(a)). Past dates drop off; nothing is shown before the files load.
  var SB174 = 'https://leg.colorado.gov/bills/sb24-174';
  var LAW_DUE = [
    { date: '2026-12-31', title: 'Local housing needs assessments due', who: 'Towns and counties (SB24-174)', aud: 'towns', url: SB174, src: 'C.R.S. 24-32-3703(1)(a)' },
    { date: '2028-01-01', title: 'Housing action plans due', who: 'Towns and counties (SB24-174)', aud: 'towns', url: SB174, src: 'C.R.S. 24-32-3705(1)(a)' }
  ];
  // Deal deadlines by what is being built (paul, 8 Dec 2026: "when selecting a different type, the deadlines stay focused on
  // LIHTC"). CHFA's tax credit rounds come from its QAP calendar file and serve tax credit rentals; these come from each
  // program's own dated page, read 8 Dec 2026, quoted in each row's note. types: the "What are you building?" choices
  // (site/shell.js RENT_OWN) a row is for. A row whose page does not say which homes it funds is marked unconfirmed.
  var MIHTC27 = 'https://www.chfainfo.com/getContentAsset/c6cee66f-3aee-4757-9da2-be778f946f76/141d77fc-2e06-49eb-b14c-2ff58f5ce730/2027-MIHTC-AllocationPlan.pdf?language=en-US';
  var DEAL_DUE = [
    // "The round will close on Wednesday, December 16th, at 5:00pm MT" (Strategic Investment Round; "This equity cannot be
    // paired with federal or state Housing Tax Credit equity"). Middle-income multifamily rental is eligible.
    { date: '2026-12-16', title: 'Prop 123 Equity: Strategic Investment Round closes, 5pm MT', who: 'Middle-income rentals, without tax credits', types: ['middle-income-rental', 'mixed'],
      url: 'https://coloradoaffordablehousingfinancingfund.com/equity/', src: 'Prop 123 Equity page, updated 24 Nov 2026' },
    // Prop 123 Land Banking's rural round is left out: CHFA closed it early on 30 Nov 2026 ("Due to demand and funding
    // availability"), and the all-projects round has no dated opening yet (paul, 8 Dec 2026).
    // "Letters of Intent for the January 2027 funding round are due on December 1, 2026 ... applications are due January
    // 15, 2027". The bulletin does not say which kinds of homes the round funds.
    { date: '2027-01-15', title: 'Division of Housing January 2027 round: applications due', who: 'Unconfirmed for homes for sale: the notice does not say which homes the round funds', types: ['for-sale', 'mixed'],
      url: 'https://content.govdelivery.com/bulletins/gd/CODOLA-431839f?wgt_ref=CODOLA_WIDGET_2', src: 'Division of Housing update, 3 Nov 2026' },
    // "Letter of Intent Deadline March 15, 2027, by 5:00pm MT"; "Application Deadline May 17, 2027, by 5:00pm MT".
    { date: '2027-03-15', title: 'Middle-income credit (MIHTC): letters of intent due, 5pm MT', who: 'Middle-income rentals, 80% to 120% AMI', types: ['middle-income-rental', 'mixed'], url: MIHTC27, src: 'CHFA 2027 MIHTC Allocation Plan, adopted 19 Nov 2026' },
    { date: '2027-05-17', title: 'Middle-income credit (MIHTC): applications due, 5pm MT', who: 'Middle-income rentals, 80% to 120% AMI', types: ['middle-income-rental', 'mixed'], url: MIHTC27, src: 'CHFA 2027 MIHTC Allocation Plan, adopted 19 Nov 2026' }
  ];
  // What each choice is called in the heading, and what is known not to be on record.
  var TYPE_NAME = { 'lihtc-rental': 'tax credit rentals', 'middle-income-rental': 'middle-income rentals', 'for-sale': 'homes for sale', mixed: 'rentals and homes for sale' };
  var TYPE_GAP = { 'for-sale': 'No dated 2027 round was found for the Prop 123 Affordable Homeownership Program, land trust grants or down payment help. <a href="https://cdola.colorado.gov/prop123-funding-opportunities">DOLA’s Prop 123 funding page</a> lists the programs.' };
  var CAL_FILES = { qap: 'data/chfa-qap-calendar.json', events: 'data/policy/housing-events.json', law: 'data/policy/tax-credit-legislation.json', watch: 'data/policy/policy-watch.json' };
  function isoDay(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function daysTo(day, today) { return Math.round((Date.parse(day + 'T12:00:00') - Date.parse(today + 'T12:00:00')) / 86400000); }
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // deal: also the program rows Build a deal sorts by type (DEAL_DUE); Home's Coming up keeps to the calendar files.
  function dueAll(cal, today, deal) {
    var picked = (global.LabCalendar ? global.LabCalendar.entries(cal) : []).filter(function (x) {
      if (!x.date || x.date < today || !x.url) return false;
      if (x.agency === 'CHFA') return x.kind === 'round' && /Letter of Intent due|application deadline/i.test(x.title);
      return /Proposition 123/.test(x.agency) && x.kind === 'deadline';
    }).map(function (x) {
      var dev = x.agency === 'CHFA', mi = dev && /MIHTC/.test(x.title);
      return { date: x.date, title: plainDue(x), who: dev ? (mi ? 'Middle-income rentals, 80% to 120% AMI' : 'Tax credit developers') : 'Towns and counties with a Prop 123 commitment', aud: dev ? 'developers' : 'towns',
        types: dev ? (mi ? ['middle-income-rental', 'mixed'] : ['lihtc-rental', 'mixed']) : null, url: x.url, src: dev ? 'CHFA 2027–28 QAP calendar' : 'DOLA Proposition 123' };
    });
    deal = (deal ? DEAL_DUE : []).filter(function (x) { return x.date >= today; }).map(function (x) { return Object.assign({ aud: 'developers' }, x); });
    var all = LAW_DUE.filter(function (x) { return x.date >= today; }).concat(picked, deal).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    var seen = {};
    return all.filter(function (x) { var k = x.date + x.title; if (seen[k]) return false; seen[k] = 1; return true; });
  }
  // The nearest four, as Home showed them before "Coming up" (kept for the checks that read it).
  function dueList(cal, today) { return dueAll(cal, today).slice(0, 4); }
  // CHFA's own titles ("2027 R1 9% LIHTC + State Credit — application deadline") in plain words, with nothing added.
  function plainDue(x) {
    var t = x.title, m = /^(\d{4}) R([12])\b/.exec(t);
    if (x.agency === 'CHFA' && m) {
      var what = /Letter of Intent/i.test(t) ? 'letters of intent due' : 'applications due';
      return 'Tax credit ' + what + ': CHFA ' + m[1] + ' Round ' + (m[2] === '1' ? 'One (9%)' : 'Two (4%)');
    }
    if (/Proposition 123 Compliance/i.test(t)) return 'Prop 123 compliance reports due';
    return t;
  }
  // Coming up (paul, 5 Dec 2026, card): Home keeps only the two nearest dates, rows that share a date merged into one,
  // each with who it is for and how many days are left, and one link to every deadline by who it is for. The full rows,
  // with their sources, sit where their people work: towns and counties (SB24-174 and Prop 123) on the Town or county
  // page, CHFA's on Build a deal (dueSection below). Same files, same rows: nothing is dropped, only placed.
  var AUD = { towns: 'For towns and counties', developers: 'For developers' };
  var AUD_PAGE = { towns: { href: '#/places?at=deadlines', label: 'Town or county' }, developers: { href: '#/projects?at=deadlines', label: 'Build a deal' } };
  function dayCount(n) { return n === 0 ? 'Today' : n === 1 ? '1 day' : num(n) + ' days'; }
  function shortDay(day) { var p = day.split('-'); return Number(p[2]) + ' ' + MON[Number(p[1]) - 1]; }
  // One line for the rows of one date: "A due" and "B due" read "A and B due"; anything else is joined with a semicolon.
  function mergeTitles(rows) {
    var t = rows.map(function (x) { return x.title.replace(/\s+—\s+/, ': '); });
    if (t.length === 1) return t[0];
    return t.every(function (x) { return / due$/.test(x); }) ? t.map(function (x) { return x.replace(/ due$/, ''); }).join(' and ') + ' due' : t.join('; ');
  }
  function comingList(cal, today) {
    var byDay = [], at = {};
    dueAll(cal, today).forEach(function (x) { if (!at[x.date]) { at[x.date] = { date: x.date, rows: [] }; byDay.push(at[x.date]); } at[x.date].rows.push(x); });
    return byDay.slice(0, 2).map(function (d) {
      var auds = d.rows.map(function (x) { return x.aud; }).filter(function (a, i, all) { return all.indexOf(a) === i; });
      return { date: d.date, title: mergeTitles(d.rows), aud: auds, days: daysTo(d.date, today) };
    });
  }
  function comingUp() {
    var c = UI.load(CAL_FILES);
    if (!c.data) return '';
    var today = isoDay(new Date()), list = comingList(c.data, today);
    if (!list.length) return '';
    return '<section class="home-due" aria-labelledby="h-due" data-no-source="catalog: dates and days left, each with its statute or agency source on the full deadline list it links to"><h2 id="h-due">Coming up</h2><ul class="hd-list">' + list.map(function (x) {
      return '<li><span class="hd-what"><b>' + esc(shortDay(x.date)) + '</b> · ' + esc(x.title) + '</span>' +
        '<span class="hd-who">' + esc(x.aud.map(function (a) { return AUD[a]; }).join(' · ')) + ' · ' + esc(dayCount(x.days)) + '</span></li>';
    }).join('') + '</ul><p class="hd-all"><a href="#/places?at=deadlines">All deadlines, by who they are for →</a></p></section>';
  }
  // Every coming deadline for one group (aud: towns or developers), each with its date, days left and source, and a line
  // to the other group's deadlines. id="deadlines", so "?at=deadlines" opens on it.
  // type: Build a deal's "What are you building?" choice. With one, only its deadlines show; with none, every row shows.
  function dueSection(aud, type) {
    var c = UI.load(CAL_FILES);
    if (!c.data || !AUD[aud]) return '';
    if (!TYPE_NAME[type] || aud !== 'developers') type = null;
    var today = isoDay(new Date()), list = dueAll(c.data, today, true).filter(function (x) { return x.aud === aud && (!type || (x.types || []).indexOf(type) > -1); });
    var other = AUD_PAGE[aud === 'towns' ? 'developers' : 'towns'];
    return '<section class="due-rows" id="deadlines" aria-labelledby="h-deadlines"' + (type ? ' data-due-type="' + esc(type) + '"' : '') + '><h2 id="h-deadlines">Deadlines ' + esc(type ? 'for ' + TYPE_NAME[type] : AUD[aud].toLowerCase()) + '</h2>' +
      (aud === 'developers' ? '<p class="note">' + (type ? 'For what you picked above. Pick another type to see its deadlines.' : 'Pick what you are building above to see only its deadlines.') + '</p>' : '') +
      (list.length ? '<ol>' + list.map(function (x) {
        var n = daysTo(x.date, today), p = x.date.split('-');
        return '<li><span class="hd-date"><b>' + Number(p[2]) + ' ' + MON[Number(p[1]) - 1] + '</b> ' + p[0] + '</span>' +
          '<span class="hd-what">' + esc(x.title.replace(/\s+—\s+/, ': ')) + '<span class="hd-who">' + esc(x.who) + '</span></span>' +
          '<span class="hd-left">' + dayCount(n) + '</span>' +
          '<a class="hd-src" href="' + esc(x.url) + '">' + esc(x.src) + '</a></li>';
      }).join('') + '</ol>' : '<p class="note">No dates on record ahead of today.</p>') +
      (type && TYPE_GAP[type] ? '<p class="note">' + TYPE_GAP[type] + '</p>' : '') +
      '<p class="hd-all"><a href="' + esc(other.href) + '">Deadlines ' + esc(AUD[aud === 'towns' ? 'developers' : 'towns'].toLowerCase()) + ' are on ' + esc(other.label) + ' →</a> · <a href="#/calendar">Every date on the calendar →</a></p></section>';
  }
  // On a picked town's card: where it stands on Prop 123, from DOLA's own lists (data/policy/prop123_jurisdictions.json,
  // matched by name as the place page's Prop 123 fold matches it, site/hna.js). A census-designated place has no town
  // government, so its county files; the card says so rather than guess the county.
  var P123 = { prop123: 'data/policy/prop123_jurisdictions.json' };
  function p123Name(x) { return String(x || '').toLowerCase().replace(/^(city and county of|city of|town of|county of)\s+/, '').replace(/ (county|city|town|cdp)$/, '').replace(/\s*\((city|town|cdp)\)$/, '').trim(); }
  function duesFor(e, label) {
    if (!e) return '';
    var isCounty = String(e.geoid).length === 5, cdp = !isCounty && /\bCDP\b/i.test(label);
    if (cdp) return '<p class="ha-due">Prop 123: ' + esc(label) + ' has no town government, so its county files the commitment. <a href="https://cdola.colorado.gov/commitment-filings">DOLA commitment filings</a></p>';
    var x = UI.load(P123);
    if (!x.data || !x.data.prop123) return '';
    x = { data: x.data.prop123 };
    var kind = isCounty ? 'county' : 'municipality', me = p123Name(label);
    var j = (x.data.jurisdictions || []).filter(function (r) { return r.kind === kind && p123Name(r.name) === me; })[0];
    var src = '<a href="https://cdola.colorado.gov/commitment-filings">DOLA commitment filings</a>, read ' + esc(longDate(x.data.updated));
    var nx = j && j.next_cycle;
    var who = esc(label);
    var line = !j ? who + ' has no 2024–2026 commitment on DOLA’s list'
      : nx ? who + ' filed its 2027–2029 commitment on ' + esc(longDate(nx.submitted)) + (nx.status ? ' (' + esc(nx.status) + ')' : '') + (nx.unit_goal != null ? ', a goal of ' + num(nx.unit_goal) + ' homes' : '')
      : who + ' is committed for 2024–2026 (' + esc(j.status) + '), with no 2027–2029 filing on DOLA’s list';
    return '<p class="ha-due"><strong>Prop 123:</strong> ' + line + '. ' + src + '.</p>';
  }

  // The tools the old home page listed as quick links, each at its rebuilt page.
  var QUICK = [['Needs assessment', '#/places'], ['Compare', '#/places/ranking'], ['Opportunity finder', '#/finder'], ['Preservation', '#/opportunity/preservation'],
    ['Ownership need', '#/for-sale'], ['Buyer market check', '#/for-sale'], ['Rental market check', '#/market'], ['Quick tax credit estimate', '#/deal-calculator'],
    ['Scenario builder', '#/places/scenario'], ['Recommendation', '#/recommendation'], ['Land value', '#/opportunity/land-value'], ['Data map', '#/data/map'], ['Data trust center', '#/data/trust']];
  function quick(g) {
    var seen = {};
    return '<nav class="home-quick" aria-label="Jump to a tool"><p class="hd-ask">Jump to a tool</p><ul class="home-chips">' + QUICK.filter(function (x) { if (x[0] === 'Ownership need') return false; if (seen[x[1]]) return false; seen[x[1]] = 1; return true; }).map(function (x) {
      return '<li><a href="' + esc(onPlace(x[1], g)) + '">' + esc(x[0]) + '</a></li>';
    }).join('') + '</ul></nav>';
  }

  // The five steps from a town to a deal (paul picked "5 steps", nav review 4 Dec 2026), each with what it does and the
  // lab page that does it. The Opportunity finder chooses a place and the scenario builder refines the need, so each
  // is a second link on its step's card ([label, route] at s[5]).
  var STEPS = [
    ['Pick a place', 'Set the place for the analysis. It decides the income limits, HUD Fair Market Rents, QCT and DDA areas, Census figures and CHFA history used everywhere else. No place in mind yet? The Opportunity finder compares Colorado places on need, recent CHFA investment, basis boost, size and local capacity, for a 4% bond or a 9% competitive deal.', '#/places', 'Pick a place', null, ['Find one with the opportunity finder', '#/finder']],
    ['Housing needs', 'Who needs housing: incomes, cost burden, renters and owners, the gap between what exists and what is needed, 10-year demand, and a recommended income mix. Growth scenarios compare 20-year forecasts under baseline, low and high growth; in Colorado, tax credit homes stay affordable for at least 30 years, 40 for 9% deals, so lenders and CHFA look for demand that lasts.', '#/place/0828745', 'Open Fruita’s assessment', ['CHFA 2027–28 QAP', 'https://www.chfainfo.com/getContentAsset/fc0028b4-7a54-457d-9a68-050da03ffb89/141d77fc-2e06-49eb-b14c-2ff58f5ce730/2027-2028-QAP.pdf?language=en-US'], ['Change the forecast', '#/places/scenario']],
    ['Rental market check', 'Renters and the homes priced for them, rents against the tax credit limit, tax credit supply and a capture rate, with a market area you can draw. CHFA requires a market study with every application. The full market study, which scores a site, is a member tool.', '#/market', 'Run a market check'],
    // Step 4 under the step bar's name (paul, 28 Dec 2026, "Rename the calculators"): the card opens the full page it is
    // named for, and offers the quick estimate second.
    ['Tax credit deal calculator', 'Size the capital stack: credit equity, the permanent loan from net operating income, and the gap soft funding must fill. Compare 9% and 4% side by side, or size an ownership subsidy.', LIVE + 'deal-calculator.html', 'Open the Tax credit deal calculator', null, ['Or start with the Quick tax credit estimate', '#/deal-calculator']],
    ['Recommendation', 'The earlier steps on one page: what the public data says the place needs, what you recorded, and what the data cannot answer. Prints for a council or a board.', '#/recommendation', 'See the recommendation']
  ];
  // A dated public source after a card's figures: [link text with its date, url].
  function srcLink(src) { return src ? ' (<a href="' + esc(src[1]) + '" rel="noopener">' + esc(src[0]) + '</a>)' : ''; }
  function workingPlace() { var S = global.LabStep; return S && S.working ? S.working() : null; }
  function steps() {
    return '<section class="home-steps" aria-labelledby="h-steps"><h2 id="h-steps">From public data to a housing decision</h2>' +
      '<p>Tax credit rental, deed-restricted or shared-equity ownership, or keeping homes that are already affordable: the questions come in the same order. Where, who needs what, does the market support it, does the deal pencil, and what do you recommend. Pick a place once and the tools open on it. Visiting a step does not mark it done.</p>' +
      '<ol class="hs-list">' + STEPS.map(function (s, i) {
        // Housing needs opens the working place, or the picker when none is set: a new visitor never lands on a
        // sample town (walkthrough, 6 Dec 2026).
        if (/^#\/place\/\d/.test(s[2])) { var w = workingPlace(); s = s.slice(); s[2] = w ? '#/place/' + encodeURIComponent(w.geoid) : '#/places'; s[3] = w ? 'Open ' + w.label + '’s assessment' : 'Pick a place first'; }
        return '<li><span class="hs-n" aria-hidden="true">' + String(i + 1).padStart(2, '0') + '</span><div><h3>' + esc(s[0]) + '</h3><p>' + esc(s[1]) + '</p><p class="hs-go"><a href="' + esc(s[2]) + '">' + esc(s[3]) + ' →</a>' + (s[5] ? ' · <a class="hs-also" href="' + esc(s[5][1]) + '">' + esc(s[5][0]) + '</a>' : '') + '</p>' +
          // The source goes after the step's own link, which stays the card's first link (the step it opens).
          (s[4] ? '<p class="hs-src"><small>Source: <a href="' + esc(s[4][1]) + '" rel="noopener">' + esc(s[4][0]) + '</a></small></p>' : '') + '</div></li>';
      }).join('') + '</ol></section>';
  }

  var PATHS = [
    ['Tax credit rental (LIHTC)', 'The largest federal source for affordable rentals. Investors buy dollar-for-dollar federal credits, and the homes stay restricted to households at 30–80% of area median income. CHFA awards credits competitively under its Qualified Allocation Plan: in 2026 it funded 14 of 32 applications for 9% credits. Site to move-in often takes 3–7 years, a rule of thumb, not a published figure.', 'Know: the QAP scorecard, a 15-year federal compliance period, with affordability that runs 30 to 40 years in Colorado, and equity pricing that moves with the market.',
      ['CHFA applicant and award reports, 2026', 'https://www.chfainfo.com/rental-housing/housing-credit/awards'], ['CHFA 2027–28 QAP', 'https://www.chfainfo.com/getContentAsset/fc0028b4-7a54-457d-9a68-050da03ffb89/141d77fc-2e06-49eb-b14c-2ff58f5ce730/2027-2028-QAP.pdf?language=en-US']],
    ['Affordable ownership', 'Deed-restricted for-sale homes, community land trusts and shared equity keep a home affordable at resale rather than at rent.', 'Capital: down payment help, soft second mortgages, land held by a trust. Risks: the resale formula, stewarding the restriction for decades, and whether buyers can get a loan.'],
    ['Preservation', 'Buying and repairing homes that are already affordable, such as tax credit properties near the end of their compliance period or older buildings affordable by default. Often faster and cheaper than building.', 'Risks: acquisition timing, rehab scope, and keeping rents affordable through the change.'],
    ['Public and partnership routes', 'Housing authorities, employers and Colorado’s Prop 123 land banking can put in land or capital with no tax credit at all.', 'Same questions; what changes is the capital stack.']
  ];
  function paths() {
    return '<section class="home-paths" aria-labelledby="h-paths"><h2 id="h-paths">Paths to affordable housing, and how they differ</h2>' +
      '<p>Tax credit rental, affordable ownership, preservation and public routes ask the same questions. What changes is the capital, the timeline and the obligations after closing.</p>' +
      '<div class="hp-grid">' + PATHS.map(function (p) { return '<article class="hp-card"><h3>' + esc(p[0]) + '</h3><p>' + esc(p[1]) + srcLink(p[3]) + '</p><p class="hp-know">' + esc(p[2]) + srcLink(p[4]) + '</p></article>'; }).join('') + '</div>' +
      '<p class="hp-links"><a href="#/pipeline">How these paths fit together: the affordable housing pipeline →</a> <a href="#/guide/lihtc-basics">The LIHTC guide for Colorado →</a> <a href="#/for-sale">For-sale and ownership →</a></p></section>';
  }

  var AUDIENCES = [
    ['Newly elected officials', 'Your community has been asked to support affordable housing, perhaps under Proposition 123, a regional housing plan or residents’ requests. See how many households are cost-burdened, which incomes need the most help, what a realistic project looks like near you, and your role in making it happen.'],
    ['First-time developers', 'Affordable development, rental or restricted ownership, is a multi-year, multi-party process with set requirements at each stage. Follow the public workflow from documenting need and defining a market area to how CHFA’s QAP scores an application and how ownership programs set resale terms.'],
    ['Lenders and investors', 'The deal mechanics, unvarnished: eligible basis, QCT and DDA boost, permanent loan sizing from net operating income, credit equity pricing and gap analysis, all from HUD, CHFA and Census data, with 9% and 4% side by side and a CRA lender finder.']
  ];
  function audiences() {
    return '<section class="home-people" aria-labelledby="h-people"><h2 id="h-people">Built for the people doing the work</h2>' +
      '<p>COHO is built for people who develop, plan, finance and govern housing, working from the same public sources (Census, HUD CHAS, CHFA and DOLA) so everyone sees the same picture. If you are learning the field, you are welcome too: each step explains its terms.</p>' +
      '<div class="hp-grid">' + AUDIENCES.map(function (a) { return '<article class="hp-card"><h3>' + esc(a[0]) + '</h3><p>' + esc(a[1]) + '</p></article>'; }).join('') + '</div>' +
      '<aside class="callout home-why"><h3>Affordable housing is not just a real estate transaction</h3>' +
      '<p>It is a matter of health and stability: a home a family can afford lets children stay in one school and adults keep the same job and doctor.</p>' +
      '<p>It is also about community: the working family putting nearly half of every paycheck toward rent, the senior on a fixed income, the neighbor finding a way out of homelessness. They need homes that fit their communities, architecturally, socially and financially.</p>' +
      '<p>COHO makes the data plainer for everyone with a hand in building those homes, so a developer sees the same picture a planner does, and a financier and a resident can read the same sources and reach the same conclusions.</p></aside></section>';
  }

  function moreNumbers(f) {
    var t50 = f.t50 || {};
    var rows = [
      [fin(f.households) ? num(f.households) : '—', 'Colorado households', '<a href="https://data.census.gov/table/ACSDP5Y2024.DP02">ACS 2020–2024, DP02</a>, statewide summary'],
      [cnt(f.renters), 'Renter households', '<a href="' + HSRC.b25118 + '">ACS 2020–2024, B25118</a>'],
      // HUD's count only (paul, 1 Dec: "home shows HUD only"). The Census price-only count, and how it becomes the
      // no-cash-rent minimum, is on the deep dive, so Home never shows two numbers for one gap.
      [cnt(t50.homes_short), 'Homes short for renters ≤50% AMI (includes ≤30%)', '<a href="' + HSRC.chas + '">HUD CHAS ' + esc(f.chasVintage) + '</a>: ' + cnt(t50.renter_households) + ' households, ' + cnt(t50.affordable_available_homes) + ' homes they can afford that are vacant or rented within the group, ' + (fin(t50.homes_per_100_households) ? Math.round(t50.homes_per_100_households) : '—') + ' per 100 (HUD has no 60% tier).'],
      [fin(f.lihtcCount) && f.lihtcCount > 0 ? num(f.lihtcCount) : '—', 'CHFA tax credit properties', '<a href="' + HSRC.chfa + '">CHFA tax credit properties</a>, all listed through 2025'],
      [fin(f.lihtcPerYr) && f.lihtcPerYr > 0 ? num(f.lihtcPerYr) : '—', 'Tax credit homes a year, new and rehab (10-year average)', '<a href="' + HSRC.chfa + '">CHFA tax credit properties</a>, by award year']
    ];
    return '<section class="home-more" aria-labelledby="h-more"><h2 id="h-more">More Colorado numbers</h2>' +
      '<ul class="fact-strip home-facts">' + rows.map(function (r) { return '<li><span class="fact-value">' + r[0] + '</span><span class="fact-label">' + r[1] + '</span><span class="fact-source">' + r[2] + '</span></li>'; }).join('') + '</ul>' +
      '<p class="metric-source">Data vintage: shortfall from HUD CHAS ' + esc(f.chasVintage) + '. Freshness, coverage and limits of each file are on <a href="#/data/trust">the data trust page</a>.</p></section>';
  }

  var RESEARCH = [
    ['Novogradac & Co.', 'LIHTC equity pricing', 'https://www.novoco.com/'], ['NLIHC', 'Out of Reach housing wage', 'https://nlihc.org/oor'],
    ['Harvard JCHS', 'State of the Nation’s Housing', 'https://www.jchs.harvard.edu/'], ['Yardi Matrix', 'Multifamily rent and occupancy', 'https://www.yardimatrix.com/publications/'],
    ['Freddie Mac', 'Multifamily debt and cap rates', 'https://mf.freddiemac.com/'], ['Brookings', 'Schuetz and Cortright land-use research', 'https://www.brookings.edu/programs/brookings-metro/'],
    ['UCLA Lewis Center', 'Housing Voice podcast', 'https://lewis.ucla.edu/'], ['Common Sense Institute Colorado', 'Colorado-specific research', 'https://commonsenseinstituteus.org/colorado'],
    ['Up For Growth', 'Underproduction method', 'https://upforgrowth.org/'], ['Urban Institute HFPC', 'Mortgage market data', 'https://www.urban.org/expertise/housing-finance'],
    ['DOLA State Demography Office', 'Colorado projections', 'https://demography.dola.colorado.gov/'], ['HUD CHAS', 'Cost burden by income', 'https://www.huduser.gov/portal/datasets/cp.html']
  ];
  function research() {
    return '<section class="home-research" aria-labelledby="h-research"><h2 id="h-research">Research sources cited on this site</h2>' +
      '<p>Federal data (Census ACS and CHAS, HUD Fair Market Rents and income limits, BLS LODES) plus research commonly cited in affordable housing planning and finance. Each links to its own site.</p>' +
      '<ul class="home-sources">' + RESEARCH.map(function (r) { return '<li><a href="' + esc(r[2]) + '">' + esc(r[0]) + ' ↗</a><span>' + esc(r[1]) + '</span></li>'; }).join('') + '</ul></section>';
  }

  // Each way in shows a real result, not a description (idea 5, paul 2 Dec 2026): a place's own figure (the place this
  // browser works on, else Pueblo as the marked sample), the last CHFA round's funded projects as CHFA announced them, and
  // the number of places the Opportunities lists cover. Each is text inside its card, with its source named; none is a new figure.
  // Keys match the other pages' own single-file loads (UI.load caches by file path, so a set loaded under another name
  // would reach them without the key they read).
  var ROUND = { round: 'data/affordable-housing/chfa-awards/2026-round-two.json' };
  function pathResults() {
    var out = {}, w = global.LabHna && global.LabHna.working ? global.LabHna.working() : null;
    var g = w && validPlace(w.geoid) ? w.geoid : '0862000', name = w && validPlace(w.geoid) ? w.label : 'Pueblo';
    var c = digestFor(g), HJS = global.HomeJurisdictionSearch;
    var f = c.data && HJS ? HJS.answerFacts(c.data).filter(function (x) { return x.key === 'pct_cost_burdened'; })[0] : null;
    if (f) out.need = '<span class="hh-path-live">' + '<b>' + esc(name) + ': ' + esc(f.value) + '</b> of renters pay 30% or more <span class="hl-s">' + esc(f.source) + '</span></span>';
    var r = UI.load(ROUND), m = r.data && r.data.round && r.data.round.metadata;
    if (m && m.press_release_total_developments > 0 && m.press_release_total_units > 0) out.deal = '<span class="hh-path-live"><b>' + esc(m.round) + ': ' + num(m.press_release_total_developments) + ' projects, ' + num(m.press_release_total_units) + ' homes</b> funded <span class="hl-s">CHFA, ' + esc(longDate(m.announcement_date)) + '</span></span>';
    var towns = Shell.inHub('places', function (e) { return e.role === 'generated-place'; }).length;
    // A count of what the site covers, not a housing figure.
    if (towns) out.site = '<span class="hh-path-live" data-no-source="definition"><b>' + num(towns) + ' towns and communities</b> side by side, sorted your way <span class="hl-s">Census, HUD, CHFA</span></span>';
    // The cards are links, so their sources sit in one line under them (a link cannot hold a link).
    var src = [];
    if (out.need) src.push('<a href="' + HSRC.b25070 + '">Census ACS 2020–2024, B25070</a> (renters paying 30% or more)');
    if (out.deal && m.press_release_url) src.push('<a href="' + esc(m.press_release_url) + '">CHFA ' + esc(m.round) + ' awards, ' + esc(longDate(m.announcement_date)) + '</a>');
    // Behind one "Source" toggle, as before the cards moved below the hero: at full width the line fits on one row, and
    // the shared fold leaves a one-row source open (nothing-lost on HA #3473).
    out.src = src.length ? '<details class="fold-src source-fold fold-src-1"><summary>Source</summary><p class="metric-source hh-paths-src">Sources: ' + src.join(' · ') + '</p></details>' : '';
    return out;
  }

  // Three ways in, each one page from an answer.
  function startPaths() {
    var P = [
      ['need', 'See a place’s needs', 'Who lives there, what they earn, and how many homes are missing at each income.', '#/places', 'Start here: pick a town or county'],
      ['deal', 'Test whether a project works', 'Rents, costs, tax credits and debt for an affordable housing project, and whether there is a gap.', '#/projects', 'Open Build a deal'],
      ['site', 'Find where to build', 'Every town and community, including census-designated places (CDPs: communities with no town government), on the facts that matter for a tax credit project, sorted your way with no score, and homes that could be kept affordable.', '#/opportunities', 'Open Opportunities']
    ];
    var ICON = { need: 'need', deal: 'credit', site: 'place' }, live = pathResults();
    return '<section class="hh-paths" aria-label="Where to start"><ul>' + P.map(function (p) {
      return '<li><a href="' + p[3] + '"><span class="hh-icon">' + global.LabIcon.svg(ICON[p[0]]) + '</span>' +
        '<span class="hh-path-t">' + esc(p[1]) + '</span><span class="hh-path-d">' + esc(p[2]) + '</span>' + (live[p[0]] || '') + '<span class="hh-path-go">' + esc(p[4]) + ' →</span></a></li>';
    }).join('') + '</ul>' + (live.src || '') + '</section>';
  }

  // Five things to know about Colorado (reorg step 2b, paul 23 Nov 2026 "build Home and the menu"): the hero's figures
  // as sentences, the way a county's Summary reads, each tagged Renters, Owners or All homes, each with why it matters
  // (paul, 15 Nov) and its dated source. The same figures as before: the four-number strip and the owner card's buying gap.
  // A picture in the renters tile (redesign, 22 Dec 2026: Home had no picture on its first screen, and this tile left
  // blank space beside the first): its own figure as 100 squares, n of them filled. For the eye; the sentence carries it.
  function waffle(pct) {
    var n = Math.round(pct), sq = '';
    for (var i = 0; i < 100; i++) sq += '<i' + (i < n ? ' class="on"' : '') + '></i>';
    return '<span class="hh-waffle" aria-hidden="true">' + sq + '</span><span class="hw-key" aria-hidden="true">' + n + ' of every 100 renter households</span>';
  }
  // Small charts for the five things (paul, 23 Dec 2026: "missing the graphic improvements"). Each draws its own
  // tile's figures and nothing else; the sentence carries them for screen readers.
  function miniBars(rows, label) {
    var max = Math.max.apply(null, rows.map(function (r) { return r[1]; }));
    if (!(max > 0)) return '';
    return '<figure class="hh-mini" role="img" aria-label="' + esc(label) + '">' + rows.map(function (r) {
      return '<span class="hm-row' + (r[3] ? ' ' + r[3] : '') + '"><span class="hm-l">' + esc(r[0]) + '</span><span class="hm-t"><i style="width:' + (r[1] / max * 100).toFixed(1) + '%"></i></span><b>' + esc(r[2]) + '</b></span>';
    }).join('') + '</figure>';
  }
  function yearsBar(years) {
    if (!fin(years)) return '';
    var n = Math.ceil(years), cells = '';
    for (var i = 0; i < n; i++) cells += '<i style="--f:' + Math.min(1, years - i).toFixed(2) + '"></i>';
    return '<figure class="hh-mini hh-years" role="img" aria-label="' + esc(years.toFixed(1) + ' years of the typical owner household’s income') + '"><span class="hy-cells">' + cells + '</span><span class="hm-l">Each block is one year of income</span></figure>';
  }
  // The hero's picture: Colorado's 64 counties, each shaded by the share of its renter households paying 30% or more
  // of income for housing (HUD CHAS), in four equal-count groups, so a rural county reads as plainly as a Front Range one.
  var CO_GEO = 'data/boundaries/counties_co.geojson';
  // The map's context layers (paul, 23 Dec 2026: "simple cartography, not high quality cartography"): the state's outer
  // edge and the three interstates (Census TIGER/Line 2024 Primary Roads), so a visitor can place themself without
  // knowing the county shapes.
  var CO_CTX = 'data/boundaries/co_map_context.json';
  var CO_RELIEF = 'data/boundaries/co_hillshade_3dep.webp';
  function heroMap(burden, geo, params, ctx) {
    var M = global.LabMap, cs = burden && burden.counties;
    if (!M || !cs || !geo || !geo.features) return '';
    var rate = {};
    Object.keys(cs).forEach(function (k) {
      var x = cs[k].renter_hh_by_ami || {}, b = 0, t = 0;
      Object.keys(x).forEach(function (band) { b += x[band].cost_burdened_30pct || 0; t += x[band].total || 0; });
      if (t > 0) rate[k] = b / t;
    });
    var vals = Object.keys(rate).map(function (k) { return rate[k]; }).sort(function (a, b) { return a - b; });
    if (vals.length < 8) return '';
    var cut = [1, 2, 3].map(function (q) { return vals[Math.floor(vals.length * q / 4)]; });
    var grp = function (v) { return v < cut[0] ? 0 : v < cut[1] ? 1 : v < cut[2] ? 2 : 3; };
    var pct = function (v) { return Math.round(v * 100) + '%'; };
    var line = function (pts) { return 'M' + pts.map(function (c) { return M.x(c[0]).toFixed(1) + ' ' + M.y(c[1]).toFixed(1); }).join('L'); };
    // Colorado's borders are straight lines of latitude and longitude: a county point within 0.03 degrees of the frame
    // sits on it, so the simplified county edges meet one true straight state edge (review of HA #3473).
    var B = M.BOX, snap = function (c) { var lon = c[0], lat = c[1];
      if (Math.abs(lon - B.w) < .03) lon = B.w; else if (Math.abs(lon - B.e) < .03) lon = B.e;
      if (Math.abs(lat - B.s) < .03) lat = B.s; else if (Math.abs(lat - B.n) < .03) lat = B.n;
      return [lon, lat]; };
    var cpath = function (g) {
      var polys = !g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      return polys.map(function (p) { return p.map(function (r) { return line(r.map(snap)) + 'Z'; }).join(''); }).join('');
    };
    var shapes = geo.features.map(function (ft) {
      var id = ft.properties.GEOID, v = rate[id];
      var nm = esc(ft.properties.NAMELSAD || ft.properties.NAME), tip = nm + ': ' + (v == null ? 'no figure' : pct(v));
      // Each county opens its own figures here, as the start map does (review of PR 639).
      return '<a href="' + esc(homeHref(params, { town: id, q: '' })) + '" aria-label="' + tip + '" data-hm-name="' + nm + '" data-hm-v="' + (v == null ? '' : pct(v)) + '"><path class="hm-c' + (v == null ? ' hm-none' : ' hm-g' + grp(v)) + '" d="' + cpath(ft.geometry) + '"><title>' + tip + '</title></path></a>';
    }).join('');
    // Context, drawn over the counties and never tappable: interstates as a dark casing under a light line, each with a
    // shield where it crosses open ground; the state's edge as one firm line.
    var roads = '', outline = '';
    if (ctx && ctx.interstates) {
      var all = [];
      Object.keys(ctx.interstates).forEach(function (k) { ctx.interstates[k].forEach(function (seg) { all.push(line(seg)); }); });
      var d = all.join('');
      var SHIELD = { 'I-25': [-104.83, 38.55], 'I-70': [-103.05, 39.27], 'I-76': [-102.75, 40.72] };
      var clip = ' clip-path="url(#hm-clip)"';
      roads = '<g class="hm-roads" aria-hidden="true" pointer-events="none"><g' + clip + '><path class="hm-road-case" d="' + d + '"></path><path class="hm-road" d="' + d + '"></path></g>' +
        Object.keys(SHIELD).filter(function (k) { return ctx.interstates[k]; }).map(function (k) {
          return '<g transform="translate(' + M.x(SHIELD[k][0]).toFixed(1) + ' ' + M.y(SHIELD[k][1]).toFixed(1) + ')"><g class="mk-city hm-shield"><path d="M-9 -8h18v9c0 5-5 8-9 9c-4-1-9-4-9-9z"></path><text y="3">' + k.slice(2) + '</text></g></g>';
        }).join('') + '</g>';
    }
    if (ctx) {
      var edge = 'M0 0H' + M.W + 'V' + M.H + 'H0Z';
      outline = '<defs><clipPath id="hm-clip"><path d="' + edge + '"></path></clipPath></defs><path class="hm-edge" aria-hidden="true" pointer-events="none" d="' + edge + '"></path>';
    }
    var meta = burden.meta || {}, ends = [vals[0], cut[0], cut[1], cut[2], vals[vals.length - 1]];
    // The title, how to read it and the key come first, as every benchmark chart does (review of HA #3473). The key is
    // one graduated bar with the class breaks at its ticks, read left (lower share) to right (higher share).
    return '<figure class="hh-map"><figcaption><span class="hm-title">Renters paying 30% or more of income for housing, by county</span>' +
      '<span class="hm-read">Each shape is one of Colorado’s 64 counties. The darker it is, the more renters there pay too much for housing. Tap a county to see its figures.</span>' +
      '<span class="hm-key" aria-label="Key: four groups of 16 counties, from ' + pct(ends[0]) + ' to ' + pct(ends[4]) + '"><span class="hm-bar">' + [0, 1, 2, 3].map(function (i) { return '<i class="hm-g' + i + '"></i>'; }).join('') + '</span>' +
      '<span class="hm-ticks">' + ends.map(function (v) { return '<span>' + pct(v) + '</span>'; }).join('') + '</span>' +
      '<span class="hm-ends"><span>Lower share</span><span>Higher share</span></span></span>' +
      '<a class="hh-s" href="' + esc(meta.url || 'https://www.huduser.gov/portal/datasets/cp.html') + '">HUD CHAS ' + esc(meta.vintage || '') + ', all renter households by county</a>' +
      (ctx && ctx.interstates ? '<span class="hm-roads-src">Interstates: <a class="hh-s" href="https://www.census.gov/geographies/mapping-files/time-series/geo/tiger-line-file.html">Census TIGER/Line 2024</a> · Relief: <a class="hh-s" href="https://www.usgs.gov/3d-elevation-program">USGS 3DEP</a></span>' : '') + '</figcaption>' +
      '<div class="hm-stage"><svg viewBox="0 0 ' + M.W + ' ' + M.H + '" role="group" aria-label="Map of Colorado’s 64 counties by the share of renter households paying 30% or more of income for housing, from ' + pct(vals[0]) + ' to ' + pct(vals[vals.length - 1]) + '">' +
      '<g class="hm-counties">' + shapes + '</g>' +
      // Shaded relief (USGS 3DEP, the same frame as the map), blended into the colours so the mountains and plains read.
      (ctx ? '<image class="hm-relief" href="' + esc((global.LAB_VENDOR) + CO_RELIEF) + '" x="0" y="0" width="' + M.W + '" height="' + M.H + '" preserveAspectRatio="none" aria-hidden="true" pointer-events="none"' + ' clip-path="url(#hm-clip)"' + '></image>' : '') +
      outline + roads + (M.cities ? M.cities() : '') + '</svg>' +
      '<p class="hm-readout" aria-hidden="true"></p></div></figure>';
  }
  // The readout names the county under the pointer or focus, so a visitor need not know the shapes.
  if (global.document && !global.__hmReadout) {
    global.__hmReadout = true;
    var show = function (ev) {
      var a = ev.target && ev.target.closest && ev.target.closest('.hh-map a[data-hm-name]');
      if (!a) return;
      var out = a.closest('.hh-map').querySelector('.hm-readout');
      if (!out) return;
      // Built from text nodes, never as HTML (CodeQL on HA #3473).
      var b = global.document.createElement('b');
      b.textContent = a.getAttribute('data-hm-name');
      out.textContent = '';
      out.appendChild(b);
      out.appendChild(global.document.createTextNode(' ' + (a.getAttribute('data-hm-v') ? a.getAttribute('data-hm-v') + ' of renters' : 'no figure')));
    };
    global.document.addEventListener('mouseover', show);
    global.document.addEventListener('focusin', show);
  }

  function heroStrip(pct) {
    var n = Math.round(pct), sq = '';
    for (var i = 0; i < 100; i++) sq += '<i' + (i < n ? ' class="on"' : '') + '></i>';
    return '<figure class="hh-strip"><span class="hh-strip-sq" aria-hidden="true">' + sq + '</span>' +
      '<figcaption><strong>' + n + ' of every 100</strong> Colorado renter households pay 30% or more of their income for rent and utilities. ' +
      '<a class="hh-s" href="' + esc(HSRC.b25070) + '">ACS 2020–2024, B25070</a></figcaption></figure>';
  }
  function roundTo(v, step) { return Math.round(v / step) * step; }
  function fiveThings(f) {
    if (!f) return '<section class="hh-facts hh-five" role="region" aria-labelledby="h-five"><h2 id="h-five">Five things to know about Colorado</h2><p role="status" class="note">Loading Colorado’s figures…</p></section>';
    var t30 = f.t30 || {}, g = f.og || {};
    // tag, the sentence (figure in bold), why it matters, source, link
    var items = [
      // Need-vs-market audit F5 (paul card 20 Dec 2026): the 10-year figure first, in the same years as a place's
      // 10-year count and the state's own study (Colorado Housing Needs Assessment, DOLA, November 2026, Table 12,
      // p. 73, statewide 314,350 for 2026 to 2036, the figure site/place-brief.js cites); COHO's 20-year growth figure after it.
      fin(f.need) ? ['All homes', 'Colorado needs about <strong class="hh-n">314,350</strong> more homes from 2026 to 2036, by the state\u2019s own housing needs assessment, and about ' + num(roundTo(f.need, 1000)) + ' by ' + esc(f.needYear) + ' as households grow, at every income.',
        'If building falls short of this, the shortage grows and prices climb for everyone.', 'Colorado Housing Needs Assessment (DOLA, November 2026), Table 12, p. 73; 20-year figure: COHO estimate from the State Demography Office forecast' + (f.sdoVintage ? ', Vintage ' + f.sdoVintage : ''), HSRC.stateHna,
        miniBars([['2026 to 2036', 314350, '314,350'], ['By ' + f.needYear, roundTo(f.need, 1000), num(roundTo(f.need, 1000)), 'hm-later']], 'More homes Colorado needs: 314,350 from 2026 to 2036, about ' + num(roundTo(f.need, 1000)) + ' by ' + f.needYear)] : null,
      fin(f.burden) ? ['Renters', '<strong class="hh-n">' + Math.round(f.burden) + '%</strong> of Colorado renters pay 30% or more of their income for rent and utilities.',
        'That leaves little for food, child care or savings, and one rent increase can force a move.', 'ACS 2020–2024, B25070', HSRC.b25070, waffle(f.burden)] : null,
      fin(t30.homes_short) ? ['Renters', 'The lowest-income renters, who earn 30% of area median income or less, are about <strong class="hh-n">' + num(roundTo(t30.homes_short, 100)) + '</strong> homes short.',
        'These households are the likeliest to fall behind or lose their home, and rents this low rarely get built without public money.', 'HUD CHAS ' + f.chasVintage, HSRC.chas,
        per100Bar(t30.homes_per_100_households, Math.round(t30.homes_per_100_households) + ' affordable, available homes for every 100 renter households at or below 30% of area median income')] : null,
      // Each number says what it is (paul, 25 Nov: "$539,400 against $95,470 a year" was unclear). DP04_0089 is the
      // median value of owner-occupied homes; DP03_0062 is the median income of all households.
      fin(f.priceRatio) ? ['Owners', 'A typical home costs <strong class="hh-n">' + f.priceRatio.toFixed(1) + ' years</strong> of a typical owner household’s income: the typical owner’s home is valued at $' + num(f.value) + ', and the typical owner household earns $' + num(f.incOwner) + ' a year.',
        'First-time buyers need a far bigger income or down payment, so more households keep renting.', 'ACS ' + (f.tenureYears || '2020–2024') + ', DP04 and B25119', HSRC.b25119, yearsBar(f.priceRatio)] : null,
      g.buy && fin(f.incRenter) ? ['Owners', 'Buying the typical home takes about <strong class="hh-n">$' + num(g.buy) + '</strong> a year in income. Renter households, the would-be first-time buyers, earn <strong>$' + num(f.incRenter) + '</strong>.',
        'At 30% of income, ' + Math.round((g.down || 0.1) * 100) + '% down and ' + (g.rate ? (g.rate * 100).toFixed(2) + '%' : 'today’s rate') + ' for 30 years, with taxes and insurance.', 'ACS ' + (f.tenureYears || '2020–2024') + ', B25119; Freddie Mac' + (g.week ? ', week of ' + g.week : ''), HSRC.b25119,
        miniBars([['Income to buy', g.buy, '$' + num(g.buy)], ['Renters earn', f.incRenter, '$' + num(f.incRenter), 'hm-rent']], 'Income needed to buy the typical home, $' + num(g.buy) + ' a year, against renter household income, $' + num(f.incRenter))] : null
    ].filter(Boolean);
    // .hh-facts li .hh-n stays the page's ready marker (Housing-Analytics scripts/audit/ux-budget.json), and the
    // explicit region role is how Housing-Analytics' accessibility gate finds Home's figure strip (tests/test_stage3_accessibility.py).
    return '<section class="hh-facts hh-five" role="region" aria-labelledby="h-five"><h2 id="h-five">Five things to know about Colorado</h2><ol aria-label="Five things to know about Colorado">' + items.map(function (x) {
      // Each thing is a tile led by its figure, large (paul, 23 Nov: the sentence list read "a little more clunky").
      // The large figure is for the eye; the sentence carries it for screen readers.
      var big = (/<strong class="hh-n">([^<]+)<\/strong>/.exec(x[1]) || [])[1] || '';
      return '<li><span class="hh-tag hh-tag-' + x[0].replace(/\W+/g, '').toLowerCase() + '">' + esc(x[0]) + '</span>' +
        (big ? '<span class="hh-fig" aria-hidden="true">' + big + '</span>' : ' ') + x[1] + (x[5] || '') +
        // Why it matters folds under its figure (paul, 4 Dec 2026, visual redesign: fold, not delete).
        ' <details class="hf-whyd"><summary>Why it matters</summary><span class="hf-why">' + esc(x[2]) + '</span></details> <a class="hh-s" href="' + esc(x[4]) + '">' + esc(x[3]) + '</a></li>';
    }).join('') + '</ol></section>';
  }

  // Why affordable housing matters, in plain words (paul, 15 Nov: the site's message on Home).
  function why() {
    var W = [
      ['A home is where the rest starts', 'Kids stay in one school. People keep their jobs and see the same doctor. There is something left at the end of the month to save.'],
      ['Towns need the people who keep them running', 'When rent and prices run ahead of pay, teachers, nurses, cooks and retirees move away or drive in from far off. Businesses can’t hire, and people who grew up there can’t afford to stay.'],
      // The third card says why homes matter; "many hands" moved to lead into the roles (paul, 27 Nov).
      ['Homes keep a town’s future in town', 'Young families starting out, workers taking a new job and older residents who want to stay all need a home they can afford. When there isn’t one, they leave, and so do the schools, shops and volunteers they kept going.']
    ];
    return '<section class="home-why" aria-labelledby="h-why"><h2 id="h-why">Why affordable housing matters</h2><ul class="hw-list" aria-label="Why affordable housing matters">' + W.map(function (w) {
      return '<li><strong>' + esc(w[0]) + '</strong> ' + esc(w[1]) + '</li>';
    }).join('') + '</ul></section>';
  }

  // What COHO works toward, in the open (paul, 24 Dec 2026: "Where did the aspirational ideas go, collaboration,
  // housing with dignity, comfort, sense of community/belonging"; card "Add the band as written").
  function values() {
    var V = [
      ['Homes with dignity.', 'Safe, comfortable and within reach.'],
      ['Belonging.', 'People can stay in the town they call home.'],
      ['Working together.', 'Towns, builders, lenders and neighbors start from the same facts.']
    ];
    return '<section class="home-values" aria-labelledby="h-values"><h2 id="h-values">What we’re working toward</h2><ul class="hv-list">' + V.map(function (v) {
      return '<li><strong>' + esc(v[0]) + '</strong> ' + esc(v[1]) + '</li>';
    }).join('') + '</ul></section>';
  }

  // Owners beside renters (paul, 15 Nov). Colorado only, like the rent card above it. The bar box that repeated the
  // card's own value and income came out (paul, 29 Nov: a repeat stays only if it adds detail); its Census note moved
  // into the card's sentence and its sources stay in the footer.
  function ownCard(f) {
    if (!f || !fin(f.priceRatio)) return '';
    var r = f.priceRatio, gap = ownGap(f);
    return '<section class="ri-card hw-own" aria-label="Home prices against income in Colorado"><div class="ri-text"><p class="ri-kick">Colorado · Owners</p>' +
      '<h3 class="ri-h">A typical home costs ' + r.toFixed(1) + ' years of a typical owner household’s income</h3>' +
      '<p>The typical owner’s home in Colorado is valued at <strong>$' + num(f.value) + '</strong>. The typical owner household earns <strong>$' + num(f.incOwner) + '</strong> a year. Home values are what owners told the Census Bureau their home is worth, not a sale price.</p>' +
      '<div class="ri-take"><p class="ri-big">' + r.toFixed(1) + '×</p><p>income, for the typical home. Buyers also need a down payment, and the monthly cost moves with mortgage rates.</p></div>' +
      gap + '</div>' +
      // One source line per card: with the income gap shown, its source names DP03 too.
      '<div class="ri-foot">' + (gap ? '' : '<p class="metric-source">Source: <a href="' + HSRC.dp04 + '">ACS 2020–2024 5-year, DP04</a> (median value, owner-occupied homes) and <a href="' + HSRC.b25119 + '">B25119</a> (median income of owner households), Colorado.</p>') +
      '<p class="ri-more-link"><a href="#/for-sale">What each income can pay for a home, town by town →</a></p></div></section>';
  }

  // The owner gap beside the rent gap: the income the typical home and the typical rent take, against what owner
  // and renter households earn (ACS B25119). Colorado only, like the card it sits in.
  function ownGap(f) {
    var g = f.og || {};
    if (!g.buy || !fin(f.incRenter) || !fin(f.incOwner)) return '';
    return '<div class="ri-owngap"><p class="ri-vt">Income it takes, against what households earn</p><ul class="ri-owngap-list">' +
      '<li><span class="hh-tag hh-tag-owners">Buying</span> The typical home takes about <strong>$' + num(g.buy) + '</strong> a year. Renter households, the would-be first-time buyers, earn <strong>$' + num(f.incRenter) + '</strong>: <strong>$' + num(global.LabTpl.short(g.buy, f.incRenter)) + '</strong> short. Owner households earn $' + num(f.incOwner) + '.</li>' +
      (g.rent ? '<li><span class="hh-tag hh-tag-renters">Renting</span> The typical rent ($' + num(f.rentMed) + ' a month) takes about <strong>$' + num(g.rent) + '</strong> a year. Renter households earn $' + num(f.incRenter) + (global.LabTpl.short(g.rent, f.incRenter) ? ': <strong>$' + num(global.LabTpl.short(g.rent, f.incRenter)) + '</strong> short.' : ', enough.') + '</li>' : '') + '</ul>' +
      '<p class="ri-lnote">Buying at ' + (g.rate ? (g.rate * 100).toFixed(2) + '%' : 'today’s rate') + ' for 30 years (Freddie Mac, week of ' + esc(g.week || '') + '), ' + Math.round((g.down || 0.1) * 100) + '% down, with taxes, insurance and mortgage insurance, at 30% of income. Renting at 30% of income. Typical means the median. These are two prices against two incomes, not a count of homes.</p>' +
      '<p class="metric-source">Source: <a href="' + HSRC.b25119 + '">ACS ' + esc(f.tenureYears || '2020–2024') + ' 5-year, B25119</a> (median income of renter and owner households), <a href="' + HSRC.dp04 + '">DP04</a> (median value and rent), <a href="https://www.freddiemac.com/pmms">Freddie Mac PMMS</a>, week of ' + esc(g.week || '') + '.</p></div>';
  }

  // Every hub and tool, read from the menus so it never drifts from them (paul, 15 Nov: an inventory on Home).
  // The four areas, and the parts of each as the menus group them, explained (paul, 23 Nov 2026: "swap the page
  // list for the four areas ... the four areas and the two sub areas in them"). It replaced a list of every page,
  // which repeated the menus. Each part names its most-used pages; the menus and each area's own page list the rest.
  var AREAS = {
    help: 'For anyone looking for a home: help to rent, buy or keep one, and where to search.',
    places: 'For towns, counties and housing authorities: how many homes a place needs, for whom, and what it can do.',
    deal: 'For developers, lenders and investors: five steps from a town to a tested deal, rent or own, and who got funded.',
    policy: 'Housing news, deadlines and laws as they change, dated research, and where every figure comes from.'
  };
  // The parts of each area as the menu groups them (one menu, 4 Dec 2026), each with its most-used pages.
  var PARTS = {
    'Housing help': ['Rent help, eviction help and vouchers, help for first-time buyers, a free help line, and a search for income-restricted rentals.',
      ['#/assistance', '#/guide/homebuyer-help', 'https://coloradohousingconnects.org/', 'https://www.coloradohousingsearch.com/']],
    'Your place': ['Any town, county or community: its housing need at each income level, its Prop 123 plan, what it can do, and homes at risk.',
      ['#/place/0828745', '#/places/plan', '#/places/attract-housing', '#/opportunity/preservation']],
    'Across Colorado': ['How places compare, county markets and history, the economy, and what building costs.',
      ['#/places/ranking', '#/places/deep-dive', '#/places/economy']],
    'Rentals': ['Check a rental market for any place, run the full study for a site, and test whether the deal pencils.',
      ['#/market', 'deal-market-analysis.html', '#/deal-calculator']],
    'Homes for sale': ['Who can buy in a place, and what a for-sale project needs to close its gap.',
      ['#/for-sale', '#/sale-deal']],
    'Find a site': ['Places that fit 4% or 9% deals, what land is worth, and where workers commute.',
      ['lihtc-opportunity-finder.html', '#/opportunity/land-value', '#/opportunity/commuting']],
    'Results and how-to': ['What the data says a place needs, who got funded, what credits sell for, and how deals work.',
      ['#/recommendation', '#/deals', '#/equity-pricing', '#/guide/lihtc-basics']],
    'News and law': ['Colorado housing news, deadlines and events, the laws COHO tracks, and elections.',
      ['#/news', '#/calendar', '#/legislation', '#/elections']],
    'Research and data': ['Every paper and brief, each dated, how each figure is worked out, how fresh each source is, and the data files.',
      ['#/research', '#/guide/methods', '#/data/trust', '#/data/explorer', '#/data/map']]
  };
  function areas() {
    var N = global.LabNav;
    if (!N || !N.MENUS) return '';
    // The county list the ranking's place count is counted from loads with Places' data.
    if (Pl.data) Pl.data();
    return '<section class="home-all" aria-labelledby="h-all"><h2 id="h-all">The four areas of the site</h2>' +
      '<p class="ha-lede">Each area answers one question. Here is what is in each part, and where to start.</p><div class="hall-grid hall-areas">' +
      N.MENUS.map(function (m) {
        var count = m.groups.reduce(function (t, g) { return t + g.items.length; }, 0);
        return '<article class="hall-card"><h3><a href="' + esc(m.hub) + '">' + esc(m.title) + '</a></h3><p class="hall-q">' + esc(m.question) + '</p>' +
          (AREAS[m.id] ? '<p class="hall-what">' + esc(AREAS[m.id]) + '</p>' : '') +
          m.groups.map(function (g) {
            var part = PARTS[g.title] || ['', []];
            // A lab route stays a route here, like every other link on Home, so the port points it at its hub page.
            // The ranking says how many places it covers, counted (the public site's count check reads it).
            var parts = []; g.items.forEach(function (it) { parts.push(it); (it.also || []).forEach(function (x) { parts.push(x); }); });
            var links = part[1].map(function (h) { return parts.filter(function (it) { return (it.lab || it.path || it.out) === h; })[0]; }).filter(Boolean).map(function (it) {
              var text = it.lab === '#/places/ranking' && placeCount() ? 'Rank ' + allPlaces() : it.label;
              var to = it.placePage ? (workingPlace() ? '#/place/' + encodeURIComponent(workingPlace().geoid) : '#/places') : it.lab || N.href(it);
              return '<a href="' + esc(to) + '" title="' + esc(it.desc || '') + '">' + esc(text) + (it.members ? ' <span class="access-tag">Members</span>' : '') + '</a>';
            });
            // The parts describe what is on each page ("4% or 9% deals" names a kind of deal, not a figure to source).
            return '<div class="hall-part"><h4>' + esc(g.title) + '</h4>' + (part[0] ? '<p data-no-source="definition">' + esc(part[0]) + '</p>' : '') +
              (links.length ? '<p class="hall-links">' + links.join(' · ') + '</p>' : '') + '</div>';
          }).join('') +
          '<p class="hall-all"><a href="' + esc(m.hub) + '">All ' + count + ' in ' + esc(m.title) + ' →</a></p></article>';
      }).join('') + '</div></section>';
  }

  function home(params) {
    params = params || new URLSearchParams();
    var r = Shell.recent ? Shell.recent() : [];
    var x = UI.load(HOME_FILES), sum = stateSummary().data;
    // Incomes by tenure load on their own, so Home draws without them (the owner lines wait for them).
    var ten = UI.load({ tenure: 'data/hna/tenure-income.json' });
    // The county outlines for the hero's map load on their own too; Home draws without them.
    var coGeo = UI.load({ geo: CO_GEO }), coCtx = UI.load({ ctx: CO_CTX });
    // The context layers load on their own, so the map still draws if they don't arrive.
    coGeo = { data: coGeo.data && coGeo.data.geo, ctx: coCtx.data && coCtx.data.ctx };
    var f = x.data ? homeFigures(Object.assign({ sum: sum || null, tenure: ten.data && ten.data.tenure }, x.data)) : null;
    var figures = x.error ? '<p class="callout">' + esc(x.error) + '</p>' : !f ? '<p role="status" class="note">Loading Colorado’s figures…</p>' : '';
    var g = params.get('town');
    return '<section class="home-hero hh-warm" aria-labelledby="home-h1"><div class="hh-copy"><p class="hh-kicker">COHO Analytics · Colorado housing</p>' +
      '<h1 id="home-h1">Colorado needs more homes that people can afford.</h1>' +
      // What the site does, in two steps under paul's headline (paul 3 Dec 2026, "build the Home purpose line").
      '<ol class="hh-steps"><li><b>Where things stand</b> What each town and county is short, for renters and buyers, now and over the next 10 and 20 years.</li>' +
      '<li><b>What it will take</b> Strategies, funding sources and local data to build, preserve and finance what’s needed.</li></ol>' +
      '<p class="lede">So every community can plan for housing with dignity for all.</p>' +
      '<p class="hh-free">Every figure sourced and dated. Much of it is free; members get deeper tools.</p></div>' +
      // The search comes before the county figure, so it is on the first phone screen; a picked town answers here.
      '<div class="hh-find">' + Shell.searchBox('home-place', 'Find your town or county', params.get('q') || '', 'For example Fruita or Mesa County') +
      found(params) + answer(params) + resume(params) +
      // Try and Who/How follow the search on phone too (review of PR 639: they sat about 1,000px below it).
      (g || params.get('q') ? '' : '<p class="hh-try">Try <a href="' + esc(homeHref(params, { town: '0828745' })) + '">Fruita</a> · <a href="' + esc(homeHref(params, { town: '08077' })) + '">Mesa County</a> · <a href="' + esc(homeHref(params, { town: '0862000' })) + '">Pueblo</a></p>') +
      // Who it's for, as on every page top (redesign, 22 Dec 2026; the shared line from site/templates.js). After the
      // search, so only the headline and a short opening come before the search (HA test/home-answer-card).
      T.whoFor({ who: { who: 'Anyone in Colorado: residents, town staff, builders, lenders and nonprofits', how: 'Pick your town to see what it needs, then follow the five steps or jump to a tool.' } }) +
      // A picture on the first screen at both widths (review of PR 639: the hero was text and links only). The renters
      // tile's own figure, as a strip of 100 squares; the tile below keeps its own copy, sentence and source.
      (g || params.get('q') || !f || !fin(f.burden) ? '' : heroStrip(f.burden)) +
      // Each kind of visitor is one tap from their path, right under the search (idea 3, paul 2 Dec 2026). The examples
      // follow the rows, so Looking for a home is on the first phone screen (audit CP-J06, 20 Dec 2026); the search box
      // names the same examples.
      doors(params) + (g || params.get('q') ? '' : heroMap(x.data && x.data.burden, coGeo.data, params, coGeo.ctx)) + '</div>' +
      // The three ways in sit in the hero, under the search, where the five things leave room (paul, 24 Nov 2026:
      // "blank spaces that result in more scrolling"); after the five things in reading order, as before.
      // Home look (redesign, 23 Dec 2026, paul: "still looks like an old 1980s message board"): the hero holds only the
      // promise and the search; the five things and the three ways in follow it on the page, in the same order.
      '</section><div class="home-key">' + fiveThings(f) + startPaths() + '</div>' +
      (f && global.LabTpl.newest(x.data) ? '<p class="page-meta home-stamp">' + global.LabTpl.stamp('Figures updated', global.LabTpl.newest(x.data)) + '</p>' : '') +
      // Search, five things and the three ways in (the one "Start here" entry the public site's tests hold), then one
      // row of goals; the rest in folds (reorg step 2b).
      (g ? quick(g) : '') +
      '<p class="hd-hands"><strong>It takes many hands, working from the same facts.</strong> Town staff, builders, lenders, nonprofits and neighbors each have a part. Plans move faster when everyone starts from the same numbers, and every number here links to where it came from.</p>' + why() + values() +
      // Colorado only: one picker on Home (the search above); counties and towns are on their own pages.
      // The chart shows open again (paul, 23 Nov: "the graphic nature and ux are important too").
      '<section class="home-rent" aria-labelledby="h-rent"><h2 id="h-rent">Rent and home prices against income</h2>' +
      '<p class="ha-lede">Statewide, for renters and for owners. For your own town, use the search at the top.</p>' +
      '<div class="hr-row" aria-label="Renters and owners">' + (global.LabRentIncome ? global.LabRentIncome.card('08') : '') + ownCard(f) + '</div></section>' +
      '<details class="home-about home-all-fold" data-fold="all"><summary>The four areas of the site, and what is in each</summary><div class="hf-body">' + areas() + '</div></details>' +
      comingUp() +
      '<p class="callout home-member"><strong>For developers and housing teams.</strong> The rental market check and the buyer market check are free here. Members get the full versions, site dossiers and deal workbooks. <a href="#/members">Member tools</a></p>' +
      figures + (f ? '<details class="home-about home-counted"><summary>How the Colorado numbers are counted, and more of them</summary>' + glance(f) + moreNumbers(f) + '</details>' : '') +
      '<details class="home-about" id="home-about"><summary>How COHO works, who it is for, and the research behind it</summary>' + steps() + paths() + audiences() + research() + '</details>' +
      '<p><a href="' + esc(LIVE + 'places/index.html') + '">Local housing profiles</a>: a short page for every Colorado town and county.</p>' +
      (r.length ? '<h2>Recent in this browser</h2><ul class="route-list">' + r.map(function (x) { return '<li><a href="' + esc(x.href) + '">' + esc(x.label) + '</a></li>'; }).join('') + '</ul>' : '') +
      '<p><a href="#/sitemap">Site map</a> · <a href="#/search">Search the site</a>' +
      // The every-page index is a lab page; on the public site the site map is that list.
      (global.LAB_PORT ? '' : ' · <a href="#/tools">See all ' + Shell.catalog().total + ' pages</a>') + ' · <a href="#/privacy">Privacy</a></p>';
  }

  // ---- Housing help ------------------------------------------------------------------------------
  var RENT = [
    { title: 'Help right now: shelter, food, rent', phone: 'Call 2-1-1 or (866) 760-6489', text: 'Or text your ZIP code to 898-211. 2-1-1 Colorado connects you with emergency shelter, food and rent help. Free, confidential and multilingual.', link: ['211colorado.org', 'https://www.211colorado.org/'] },
    { title: 'Problems with a landlord or an eviction', phone: '1-844-926-6632', text: 'Colorado Housing Connects helps renters and mobile home owners with evictions and lease questions.', link: ['coloradohousingconnects.org', 'https://coloradohousingconnects.org/'] },
    { title: 'Behind on rent', phone: 'CARE Center (303) 838-1200', text: 'The state’s Emergency Rental Assistance is for Coloradans behind on rent who meet income limits. Call with an eviction notice or court summons, weekdays 8:30 to 5:30. The state picks applicants at random, so not everyone who applies gets help.', link: ['Emergency Rental Assistance', 'https://doh.colorado.gov/emergency-rental-assistance'] },
    { title: 'Find an income-restricted rental', phone: null, text: 'Search ColoradoHousingSearch.com, CHFA’s free listing site. For a Housing Choice Voucher, apply at your local housing authority.', link: ['ColoradoHousingSearch.com', 'https://www.coloradohousingsearch.com/'] }
  ];
  var REGIONS = [['', 'All of Colorado'], ['front-range', 'Front Range'], ['western', 'Western Slope'], ['mountains', 'Mountains'], ['southwest', 'Southwest'], ['south', 'South'], ['statewide', 'Statewide or online']];
  var LEVELS = [['federal', 'Federal'], ['colorado', 'Colorado'], ['metro', 'Metro']];
  var OWNER_KINDS = ['property-tax-relief'];
  var OWNER_IDS = ['colorado-wap-weatherization'];

  // Help right now: the first number to call, drawn as one bar at the top of Renting (visual redesign, 4 Dec 2026).
  function callBar(c) {
    var I = global.LabIcon;
    return '<aside class="help-call" aria-label="' + esc(c.title) + '">' + (I ? I.svg('phone', 'help-call-ic') : '') + '<div><p class="help-call-t">' + esc(c.title) + '</p>' +
      '<p class="help-call-n">' + T.tel(esc(c.phone)) + '</p><p>' + esc(c.text) + ' <a href="' + esc(c.link[1]) + '">' + esc(c.link[0]) + ' ↗</a></p></div></aside>';
  }
  function helpCard(c) {
    return '<article class="help-card"><h3>' + esc(c.title) + '</h3>' + (c.phone ? '<p class="help-phone">' + T.tel(esc(c.phone)) + '</p>' : '') +
      '<p>' + esc(c.text) + '</p><p><a href="' + esc(c.link[1]) + '">' + esc(c.link[0]) + ' ↗</a></p></article>';
  }
  function worth(p) { return /^VERIFY/.test(p.what_its_worth || '') ? 'Amount: see the program page.' : p.what_its_worth; }
  // h is the card's heading level: one below the group heading when the programs are grouped.
  function programCard(p, h) {
    h = typeof h === 'string' ? h : 'h3';
    return '<article class="help-card program-card"><' + h + '>' + esc(p.name) + '</' + h + '>' +
      '<p class="help-worth">' + esc(worth(p)) + '</p>' +
      // The program's own plain summary, as the live Help for Homebuyers card shows it (QA 11-09).
      (p.plain_summary ? '<p>' + esc(p.plain_summary) + '</p>' : '') +
      // Who it is for and how to start fold under the card's summary (word plan, 4 Dec 2026); the words are unchanged.
      '<details class="kit-fold help-more"><summary>Who it’s for and how to start</summary>' +
      '<p><span class="rc-k">Who it’s for</span> ' + esc(p.who_its_for) + '</p>' +
      '<p><span class="rc-k">How to start</span> ' + esc(p.how_to_start) + '</p></details>' +
      '<p class="note"><a href="' + esc(p.source_url) + '">Program page ↗</a> · checked ' + esc(p.last_verified) + '</p></article>';
  }

  // Homebuyer classes by region. The list arrived in the watchlist after the pinned copy (HA 26 Oct), so a copy
  // without it says so and links CHFA's own list.
  function classesPart(w, region, rlabel, classes) {
    if (!w.local_help) return '<h3>Homebuyer classes and local help</h3><p>CHFA lists approved homebuyer class providers across Colorado on its <a href="https://www.chfainfo.com/homeownership/homebuyer-education">homebuyer education page ↗</a>.</p>';
    return '<h3>Homebuyer classes and local help</h3><p class="note">' + esc(w.local_help_meta.note) + '</p>' +
      '<nav class="region-nav" aria-label="Region">' + REGIONS.map(function (r) {
        return '<a href="#/assistance' + (r[0] ? '?r=' + r[0] : '') + '"' + (r[0] === region ? ' aria-current="true"' : '') + '>' + esc(r[1]) + '</a>';
      }).join('') + '</nav>' +
      '<p class="count" role="status">' + classes.length + (classes.length === 1 ? ' provider' : ' providers') + ', ' + esc(rlabel) + '.</p>' +
      // The table folds under its count until a region is picked (word plan, 4 Dec 2026); every row is still on the page.
      '<details class="kit-fold"' + (region ? ' open' : '') + '><summary>Show the list</summary>' +
      '<div class="table-scroll"><table><thead><tr><th scope="col">Provider</th><th scope="col">Area</th><th scope="col">What they offer</th><th scope="col">Phone</th></tr></thead><tbody>' +
      classes.map(function (h) {
        // Where a listing comes from a page other than the provider's own (a city or county list), that page is linked too, as on the old page.
        return '<tr><th scope="row"><a href="' + esc(h.url) + '">' + esc(h.name) + '</a></th><td>' + esc(h.area || '') + '</td><td>' + esc(h.offers || '') + (h.source_url && h.source_url !== h.url ? ' <a class="help-src" href="' + esc(h.source_url) + '">Source</a>' : '') + '</td><td>' + T.tel(esc(h.phone || '')) + '</td></tr>';
      }).join('') + '</tbody></table></div></details>' +
      '<p class="metric-source"><a href="' + esc(w.local_help_meta.source_url) + '">CHFA homebuyer education provider list</a> · COHO program watchlist, checked ' + esc(w.meta.last_verified) + '</p>';
  }

  function assistance(params) {
    var head = T.head({
      kind: 'hub', crumbs: [{ label: 'Home', href: '#/' }, { label: 'Housing help' }], title: 'Housing help',
      answer: 'For people looking for a home to rent or buy, or trying to keep one. COHO is a data site and can’t take a single case; the groups below can. Every link goes to the official program.'
    });
    // Three big choices with drawn icons (visual redesign, paul 4 Dec 2026), the same three jumps as before.
    var paths = T.choices([
      { icon: 'renter', title: 'I need a place to rent', text: 'Shelter, rent help, evictions, affordable rentals', href: '#/assistance', jump: 'help-rent' },
      { icon: 'owner', title: 'I want to buy a home', text: 'Down payment help and homebuyer classes', href: '#/assistance', jump: 'help-buy' },
      { icon: 'keep', title: 'I own and need help', text: 'Property tax relief, repairs, foreclosure help', href: '#/assistance', jump: 'help-own' }
    ], 'What do you need?') + callBar(RENT[0]);
    var rent = '<h2 id="help-rent" tabindex="-1">Renting</h2><div class="help-cards">' + RENT.slice(1).map(helpCard).join('') + '</div>' +
      '<p>Your rights as a renter, legal help, vouchers and homeless services are in the <a href="#/guide/renter-help">full renter guide, in English and Spanish</a> (<a href="#/guide/renter-help?at=g-si-necesita-vivienda-ahora" lang="es">en español</a>).</p>' +
      '<p class="metric-source">As listed on the renter help page, each program read on 29 October 2026.</p>';

    var x = UI.load(PROGRAMS);
    if (x.error) return head + paths + rent + '<p class="callout">' + esc(x.error) + '</p>';
    if (!x.data) return head + paths + rent + '<p role="status" class="note">Loading the homebuyer programs…</p>';
    var w = x.data.watch, active = w.programs.filter(function (p) { return p.status === 'active'; });
    var buyer = active.filter(function (p) { return OWNER_KINDS.indexOf(p.kind) < 0 && OWNER_IDS.indexOf(p.id) < 0; });
    var owner = active.filter(function (p) { return OWNER_KINDS.indexOf(p.kind) > -1 || OWNER_IDS.indexOf(p.id) > -1; });
    var notNow = w.programs.filter(function (p) { return p.status !== 'active'; });
    var region = params.get('r') || '', rlabel = (REGIONS.filter(function (r) { return r[0] === region; })[0] || REGIONS[0])[1];
    var classes = (w.local_help || []).filter(function (h) { return !region || h.region === region; });

    // The live page groups its programs by who runs them: federal, statewide, then Denver metro.
    var levels = LEVELS.map(function (l) { return [l[1], buyer.filter(function (p) { return p.level === l[0]; })]; })
      .concat([['Other', buyer.filter(function (p) { return !LEVELS.some(function (l) { return l[0] === p.level; }); })]])
      .filter(function (l) { return l[1].length; });
    var buy = '<h2 id="help-buy" tabindex="-1">Buying a home</h2>' +
      '<p>First, see <a href="#/for-sale">what a household at each income can pay</a> against what homes cost in your town. Then the programs below can close the gap.</p>' +
      '<aside class="callout"><h3>Start here</h3><p>These cards explain programs in plain terms. They are not a substitute for a lender, tax professional, program administrator or HUD-approved housing counselor. Terms change, funding can pause, and eligibility depends on your household, lender, property and timing.</p>' +
      '<details class="kit-fold"><summary>Quick terms and the usual next step</summary>' +
      '<p>Quick terms: <strong>DPA</strong> means down-payment assistance. <strong>AMI</strong> means area median income. A <strong>tax credit</strong> reduces tax owed dollar for dollar; a deduction reduces taxable income.</p>' +
      '<p>For CHFA programs the next step is usually a participating lender and <a href="https://www.chfainfo.com/homeownership/homebuyer-education">CHFA-approved homebuyer education ↗</a>. For tax credits, talk with a tax professional before counting a benefit in your budget.</p></details></aside>' +
      levels.map(function (l) { return (levels.length > 1 ? '<h3>' + esc(l[0]) + '</h3>' : '') + '<div class="help-cards">' + l[1].map(function (p) { return programCard(p, levels.length > 1 ? 'h4' : 'h3'); }).join('') + '</div>'; }).join('') +
      '<p>Every program COHO tracks, with its status, who runs it and its official source, including ones that have ended or are only proposed, is on the <a href="#/guide/homebuyer-help">full Help for Homebuyers page</a>.</p>' +
      '<details class="review-rules"><summary>Data sources and review rules</summary><ul>' +
      '<li>Each card is from COHO’s homeownership program watchlist and links the program’s official page.</li>' +
      '<li>Dollar amounts are shown only when the official page stated them clearly.</li>' +
      '<li>Where the official page gives no single amount, or the amount depends on the borrower, the card says to see the program page.</li>' +
      '<li>Informational only. Confirm current terms with the program administrator, a participating lender, a HUD-approved housing counselor or a qualified tax professional.</li></ul></details>' +
      classesPart(w, region, rlabel, classes);

    var own = '<h2 id="help-own" tabindex="-1">Keeping your home</h2><div class="help-cards">' + owner.map(programCard).join('') +
      helpCard({ title: 'Behind on the mortgage', phone: null, text: 'The Division of Housing lists free foreclosure counseling and legal help.', link: ['Foreclosures, evictions and legal help', 'https://doh.colorado.gov/foreclosures-evictions-and-legal-help'] }) + '</div>' +
      // Each links its official source, as the old Help for Homebuyers page did (content check gap 11).
      (notNow.length ? '<p class="note">Not available now: ' + notNow.map(function (p) { return (p.source_url ? '<a href="' + esc(p.source_url) + '">' + esc(p.name) + '</a>' : esc(p.name)) + ' (' + esc(p.status === 'VERIFY' ? 'being checked' : p.status) + ')'; }).join('; ') + '.</p>' : '');

    return head + paths + rent + buy + own +
      '<h2>More help pages</h2>' + Shell.list(Shell.inHub('assistance')) +
      // On the public site the list above already names both pages (their own addresses open the guides).
      (global.LAB_PORT ? '' : '<ul class="route-list"><li><a href="#/guide/renter-help">If You Need Housing Now (renters, English and Spanish)</a></li>' +
      '<li><a href="#/guide/homebuyer-help">Help for Homebuyers (every program, with sources)</a></li></ul>');
  }

  // ---- Shell pages: not found, privacy, search, site map, share card --------------------------------------
  function utilHead(title, answer) {
    return T.head({ kind: 'hub', crumbs: [{ label: 'Home', href: '#/' }, { label: title }], title: title, answer: answer });
  }

  // Any address with no lab page (shell.js hands unknown routes here). The live 404.html's links, as lab pages.
  function notFound() {
    return utilHead('That page is not here', 'There is no page at this address. Pages move when the site changes; the places below are always current.') +
      '<ul class="choices">' +
      Shell.choice('#/places', 'Pick a Colorado place', 'Start a housing needs assessment for a county, city, town or CDP.') +
      Shell.choice('#/places/ranking', 'Compare ' + allPlaces(), 'Ranked on need and opportunity.') +
      Shell.choice('#/places', 'Browse place profiles', 'Every city, town and CDP.') +
      Shell.choice('#/search', 'Search the site', 'Pages, data sources and place profiles.') +
      Shell.choice('#/sitemap', 'Site map', 'Every page, listed.') +
      '</ul><p>Think this link should work? It may be a data file that moved in a refresh. <a href="#/data/explorer">The data explorer</a> lists every current file.</p>' +
      '<p><a class="button-link" href="#/">Go to Home</a></p>';
  }

  // privacy-policy.html, section by section (read 1 Nov 2026).
  var FORM = 'https://docs.google.com/forms/d/e/1FAIpQLSfC1m7Y1_b3VL_U9rOg8f0nIE14RVg8qm4gvhQaG2Qw8vVOdw/viewform';
  var ADDR = ['info', 'cohoanalytics.com'].join('@'); // assembled here so address-harvesting bots don't find it
  var MAIL = '<a href="mailto:' + ADDR + '">' + ADDR + '</a>';
  var PRIVACY = [
    ['data', 'Data collection', 'The site does not sell personal information and needs no account. It asks for information in two places only. The optional <a href="' + FORM + '">questions or feedback form</a> (a Google Form) records what you type, the page you sent it from, the role you pick, and an email address only if you give one. Responses sit in a private spreadsheet read by the site’s maintainers and are not published or shared; <a href="https://policies.google.com/privacy">Google’s privacy policy</a> applies to the form. Email to ' + MAIL + ' is passed by an email-forwarding service to the maintainers’ private mailbox, where your address and message are kept. Emails are not published or shared.'],
    ['analytics', 'Analytics and tracking', 'Visits are counted with Cloudflare Web Analytics. It sets no cookies, does not fingerprint your browser and does not track you across sites; it records only anonymous page views, the referring site, and coarse browser, device and country. Developer pages are not measured. No advertising trackers are used. See the <a href="https://www.cloudflare.com/privacypolicy/">Cloudflare privacy policy</a>.'],
    ['cookies', 'Cookies', 'Only functional cookies, for features such as remembering dark mode. No advertising or cross-site tracking cookies. Clearing cookies in your browser does not affect access to anything on the site.'],
    ['third', 'Third-party services', 'Figures come from public services run by others, including the Federal Reserve Bank of St. Louis (FRED), the U.S. Census Bureau, the Bureau of Labor Statistics, HUD, CHFA via ArcGIS, and Esri/ArcGIS maps. When your browser fetches data from them directly, their own privacy policies apply. The site does not control their data practices.'],
    ['tiles', 'Map tiles', 'Maps are drawn with Leaflet on base tiles that may come from OpenStreetMap contributors or other tile providers, whose servers may log your IP address. See the <a href="https://wiki.osmfoundation.org/wiki/Privacy_Policy">OpenStreetMap Foundation privacy policy</a>.'],
    ['links', 'External links', 'The site links to government and industry resources. It is not responsible for their content or privacy practices, and a link is not an endorsement.'],
    ['retention', 'Data retention', 'Apart from messages you send through the form or by email, the site keeps no user data. Form responses and emails are kept while they are useful for answering you or fixing the site, and deleted on request. Cached public datasets (for example data/fred-data.json) hold only aggregated economic series, with no personal information.'],
    ['rights', 'Your rights', 'To have a feedback message or email you sent corrected or deleted, ask through the same form or at ' + MAIL + ', and include the email address you used. If you believe anything on the site violates your rights or is inaccurate about you, please get in touch.'],
    ['contact', 'Contact', 'Send privacy questions through the <a href="' + FORM + '?usp=pp_url&amp;entry.440415848=%2Fprivacy-policy.html">questions or feedback form</a> or by email to ' + MAIL + '.'],
    ['updates', 'Policy updates', 'This policy may change as the site changes. The current version is always on this page.']
  ];
  function privacy() {
    return utilHead('Privacy policy', 'How the site handles data, cookies and third-party services. In short: no accounts, no selling data, no advertising trackers, and no cookies beyond what features need.') +
      '<ul class="priv-sum">' + [['No account', 'Nothing to sign up for on the free site'], ['No ad trackers', 'Visits are counted without cookies'], ['Two ways to reach us', 'A feedback form and email, kept private']].map(function (x) {
        return '<li><strong>' + esc(x[0]) + '</strong><span>' + esc(x[1]) + '</span></li>';
      }).join('') + '</ul>' +
      PRIVACY.map(function (x) { return '<section class="priv-sec"><h2 id="priv-' + x[0] + '">' + esc(x[1]) + '</h2><p>' + x[2] + '</p></section>'; }).join('');
  }

  // search.html: what readers look for, opened in the lab. One record per menu page (its label and its one
  // line from the menus), the housing help page, every place profile and county needs assessment, and the
  // data sources. Maintainer screens and the live site's old addresses are left out, as on the live
  // search (Housing-Analytics scripts/lib/search-index.mjs SEARCH_HIDDEN).
  var SEARCH_HIDDEN = ['#/data/quality', '#/data/status'];
  // Plain words readers type for a page whose own text says it another way.
  var SEARCH_WORDS = {
    '#/assistance': 'help paying rent rental assistance rent help eviction help emergency housing homeless shelter find affordable housing apply voucher section 8 first-time homebuyer down payment help buy a home',
    '#/guide/methods': 'how numbers are calculated methodology',
    // Homes at risk is the preservation inventory's menu name (one menu, 4 Dec 2026); a search for its old name finds it.
    '#/opportunity/preservation': 'preservation preservation inventory expiring affordability',
    '#/data/trust': 'where the data comes from how current data freshness',
    '#/guide/lihtc-basics': 'what is lihtc tax credit basics how tax credits work',
    '#/guide/housing-authority': 'start create a housing authority',
    // The quick estimate's old name (paul, 28 Dec 2026, "Rename the calculators"): a search for it still finds it first.
    '#/deal-calculator': 'deal calculator rental deal calculator lihtc calculator'
  };
  // Colorado's 64 counties in FIPS order: odd codes from 001 (Adams) to 125 (Yuma), with Broomfield (014)
  // added in 2001. The order is the Census's own, so Lake (065) comes before La Plata (067).
  var COUNTY_FIPS = ('Adams Alamosa Arapahoe Archuleta Baca Bent Boulder Chaffee Cheyenne Clear_Creek Conejos Costilla Crowley Custer Delta Denver ' +
    'Dolores Douglas Eagle Elbert El_Paso Fremont Garfield Gilpin Grand Gunnison Hinsdale Huerfano Jackson Jefferson Kiowa Kit_Carson Lake La_Plata ' +
    'Larimer Las_Animas Lincoln Logan Mesa Mineral Moffat Montezuma Montrose Morgan Otero Ouray Park Phillips Pitkin Prowers Pueblo Rio_Blanco ' +
    'Rio_Grande Routt Saguache San_Juan San_Miguel Sedgwick Summit Teller Washington Weld Yuma').split(' ').map(function (n, i) {
    return [n.replace(/_/g, ' '), '08' + ('00' + (2 * i + 1)).slice(-3)];
  }).concat([['Broomfield', '08014']]);
  function countyRecords() {
    return COUNTY_FIPS.map(function (c) {
      return { t: c[0] + ' County', u: '#/place/' + c[1], d: 'Housing needs assessment for ' + c[0] + ' County.', kind: 'County' };
    });
  }
  function searchRecords() {
    var out = [], seen = {};
    // Keyed by link and kind: the menu's Housing Needs Assessment opens Fruita as its sample, and Fruita's
    // own place record must still be found by its name.
    function add(r) { var key = r.u + ' ' + (r.kind || ''); if (!r.u || seen[key] || SEARCH_HIDDEN.indexOf(r.u) > -1) return; seen[key] = true; r.a = SEARCH_WORDS[r.u] || ''; out.push(r); }
    // The quick estimate sits under step 4 on the path strip, not in a menu column (one home per link).
    add({ t: 'Quick tax credit estimate', u: '#/deal-calculator', d: 'A first look at a rental tax credit deal\u2019s funding gap from five answers.' });
    add({ t: 'Housing help', u: '#/assistance', d: 'Help to rent, buy or keep a home in Colorado: rent help, eviction and legal help, vouchers and homebuyer programs.' });
    // Every menu entry and every page it folds in, so a page that left the menu is still found by its name.
    var N = global.LabNav, titles = {};
    ((N && N.MENUS) || []).forEach(function (m) { titles[m.id] = m.title; });
    ((N && N.pages && N.pages()) || []).forEach(function (p) { var it = p.item; if (it.lab) add({ t: it.label, u: it.placePage ? '#/places' : it.lab, d: it.desc || '', k: titles[p.menu] + ' ' + p.group }); });
    countyRecords().forEach(add);
    Shell.catalog().entries.filter(function (e) { return e.role === 'generated-place' && e.geoid; }).forEach(function (e) {
      add({ t: e.label, u: '#/place/' + e.geoid, d: '', kind: 'Place profile' });
    });
    addSiteIndex(out);
    return out;
  }

  // The rest of what the site's own search finds (Housing-Analytics search-index.json, built by
  // scripts/build-public-site.mjs from scripts/lib/search-index.mjs): the glossary's terms, the deep dive's funding
  // programs, the research briefs and the method notes, and the headings and words of every page. Each opens its new
  // view where there is one. A page already listed above keeps one entry and gains that page's words, so a search
  // for a heading on it still finds it. Without the file (the bare lab) the list above is the whole search.
  var SITE_INDEX = { data: null, asked: false };
  function siteIndex() {
    if (!SITE_INDEX.asked) {
      SITE_INDEX.asked = true;
      fetch((global.LAB_VENDOR || '') + 'search-index.json').then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
        .then(function (j) { SITE_INDEX.data = Array.isArray(j) ? j : []; if (/^#\/search/.test(location.hash)) Shell.render(); }, function () { SITE_INDEX.data = []; });
    }
    return SITE_INDEX.data || [];
  }
  // A page of the old site whose lab route is drawn by a hub page (the port's FORWARD map read backwards), so a
  // result opens the new view, not the page it replaced.
  function rebuiltRoute(file) {
    var port = global.LAB_PORT;
    if (!port || !port.FORWARD) return null;
    var hit = null;
    Object.keys(port.FORWARD).forEach(function (route) {
      if (!hit && port.FORWARD[route] === file && (port.carries(route) || port.hubFor(route))) hit = route;
    });
    return hit;
  }
  function siteIndexHref(u) {
    u = String(u || '');
    if (/^https?:/.test(u)) return u;
    var m = /^places\/(\d{5}|\d{7})\.html$/.exec(u);
    if (m) return '#/place/' + m[1];
    if (u === 'places/index.html') return '#/places';
    m = /^research-brief\.html\?id=([A-Za-z0-9_-]{1,120})$/.exec(u);
    if (m) return '#/research/brief/' + m[1];
    // A glossary term opens the glossary on that term; a funding program opens the deep dive's funding tab on it.
    m = /^index\.html#glossary(?:=(.*))?$/.exec(u);
    if (m) { var term = ''; try { term = decodeURIComponent(m[1] || ''); } catch (e) { term = ''; } return '#/data/glossary' + (term ? '?term=' + encodeURIComponent(term) : ''); }
    m = /^colorado-deep-dive\.html\?program=([a-z0-9-]{1,80})(?:#tab-funding)?$/.exec(u);
    if (m) return '#/places/deep-dive?tab=funding&program=' + m[1];
    var moved = global.LabNav && global.LabNav.movedHref(u);
    if (moved) return moved;
    var file = /^([a-z0-9-]+\.html)$/i.exec(u);
    var route = file && rebuiltRoute(file[1].toLowerCase());
    if (route) return route;
    return ((global.LabNav && global.LabNav.LIVE) || '') + u;
  }
  function siteIndexTag(u) {
    if (/^index\.html#glossary=/.test(u)) return 'Glossary';
    if (/[?&]program=/.test(u)) return 'Funding program';
    if (/^research-brief\.html/.test(u)) return 'Research brief';
    if (/^docs\//.test(u)) return 'Method note';
    return '';
  }
  function addSiteIndex(out) {
    var byHref = {}, seen = {};
    out.forEach(function (r) { if (!byHref[r.u]) byHref[r.u] = r; seen[r.u + ' ' + fold(r.t)] = true; });
    siteIndex().forEach(function (x) {
      if (!x || !x.u || /^search\.html/.test(x.u)) return;
      var u = siteIndexHref(x.u), tag = siteIndexTag(x.u), words = [x.k, x.b].filter(Boolean).join(' ');
      var title = String(x.t || '').replace(/\s*\|\s*COHO[^|]*$/, '');
      if (SEARCH_HIDDEN.indexOf(u) > -1) return;
      // A page the list already has: one entry, with this page's headings and words added.
      if (!tag && byHref[u]) { byHref[u].b = [byHref[u].b, words].filter(Boolean).join(' '); return; }
      var key = u + ' ' + fold(title);
      if (seen[key]) return;
      seen[key] = true;
      var r = { t: title, u: u, d: x.d || '', k: '', a: x.a || '', b: words, tag: tag };
      if (!tag) byHref[u] = r;
      out.push(r);
    });
  }
  function fold(text) { return String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
  // Every word must appear (AND). A title hit at the start of a word scores most, then the reader words,
  // then the menu group, then the one-line description, then the page's own headings and words (from the site's
  // search index). Places and counties match on their name only.
  function scoreRecord(r, words) {
    var t = fold(r.t), a = fold(r.a), k = fold(r.k), d = fold(r.d), b = fold(r.b), s = 0;
    for (var i = 0; i < words.length; i++) {
      var w = words[i], start = new RegExp('(^|[^a-z0-9])' + w);
      var inT = start.test(t), inA = start.test(a), inK = start.test(k), inD = start.test(d), inB = !!b && start.test(b);
      if (r.kind && !inT) return 0;
      if (!inT && !inA && !inK && !inD && !inB) return 0;
      s += (t.indexOf(w) === 0 ? 14 : inT ? 9 : 0) + (inA ? 6 : 0) + (inK ? 3 : 0) + (inD ? 2 : 0) + (inB ? 1 : 0);
    }
    return r.kind === 'Place profile' ? s * 0.9 : s;
  }
  function rankSearch(records, q) {
    var words = fold(q).replace(/[^a-z0-9\s]+/g, ' ').split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return records.map(function (r) { return { r: r, s: scoreRecord(r, words) }; }).filter(function (x) { return x.s > 0; })
      .sort(function (a, b) { return b.s - a.s || a.r.t.length - b.r.t.length; }).map(function (x) { return x.r; });
  }
  function search(params) {
    var q = (params && params.get('q')) || '';
    var records = searchRecords();
    var inv = global.DataSourceInventory, srcs = inv && typeof inv.getSources === 'function' ? inv.getSources() : [];
    var hits = q ? rankSearch(records, q) : [];
    var words = fold(q).split(/\s+/).filter(Boolean);
    var srcHits = q ? srcs.filter(function (s) { var hay = fold((s.name || '') + ' ' + (s.provider || '') + ' ' + (s.category || '') + ' ' + (s.id || '')); return words.every(function (w) { return hay.indexOf(w) > -1; }); }) : [];
    var places = records.filter(function (r) { return r.kind; }).length, terms = records.filter(function (r) { return r.tag; }).length;
    var body = !q ? '<p class="count">Type a place (for example Silt), a topic (LIHTC, AMI, rent burden) or a page name. ' + (records.length - places - terms) + ' pages, ' +
        (terms ? terms + ' terms, funding programs, research briefs and method notes, ' : '') + places + ' places and counties' + (srcs.length ? ', and ' + srcs.length + ' data sources' : '') + '.</p>' +
        '<p class="note">Try: <a href="#/search?q=Silt">Silt</a> · <a href="#/search?q=LIHTC">LIHTC</a> · <a href="#/search?q=AMI">AMI</a> · <a href="#/search?q=preservation">preservation</a></p>'
      : '<p class="count" role="status">' + (hits.length + srcHits.length === 0 ? 'No matches. Try fewer words.' : (hits.length ? hits.length + (hits.length === 1 ? ' result' : ' results') : '') + (hits.length && srcHits.length ? ' and ' : '') + (srcHits.length ? srcHits.length + (srcHits.length === 1 ? ' data source' : ' data sources') : '') + '.') + '</p>' +
        (hits.length ? '<h2>Pages, places and terms</h2><ul class="route-list">' + hits.slice(0, 50).map(function (r) {
          return '<li><a href="' + esc(r.u) + '">' + esc(r.t) + '</a>' + (r.kind || r.tag ? '<span class="status">' + esc(r.kind || r.tag) + '</span>' : '') + (r.d ? '<p class="note">' + esc(r.d) + '</p>' : '') + '</li>';
        }).join('') + '</ul>' + (hits.length > 50 ? '<p class="note">Showing 50 of ' + hits.length + '. Type more to narrow the list.</p>' : '') : '') +
        (srcHits.length ? '<h2>Data sources</h2><ul class="route-list">' + srcHits.slice(0, 20).map(function (s) { return '<li><a href="#/data/sources?source=' + esc(encodeURIComponent(s.id)) + '">' + esc(s.name || s.id) + '</a><p class="note">' + esc([s.provider, s.category].filter(Boolean).join(' · ')) + '</p></li>'; }).join('') + '</ul>' : '');
    return utilHead('Search the site', 'Find any Colorado place, county, tool, guide or data source. Type a place, a topic or a page name.') +
      Shell.searchBox('search-q', 'Search', q, 'Place, topic or page') + body;
  }

  // sitemap.html's four groups and their pages, each opened in the lab where the lab has it.
  var SITEMAP = [
    ['Analysis tools', [['Housing needs assessment', 'County and town needs assessment', '#/places'], ['Select a jurisdiction', 'Choose a county, town or CDP', '#/places'], ['Place profiles', 'One page for every Colorado city, town and CDP', '#/places'],
      ['Opportunity finder', 'Rank places for tax credit opportunity (free version; full Finder for members)', '#/finder'], ['Compare places', 'Side-by-side comparison', '#/places/compare'], ['Rental market check', 'Market area and feasibility, free (the full market study is for members)', '#/market'],
      ['Scenario builder', '20-year population and housing forecasts', '#/places/scenario'], ['Quick tax credit estimate', 'Tax credit pro forma and capital stack', '#/deal-calculator'], ['Land value and negotiation', 'Market comps and residual land bid', '#/opportunity/land-value'],
      ['Colorado deep dive', 'Market signals, construction labor and costs, tax credit history, counties', '#/places/deep-dive']]],
    ['Dashboards', [['Economic dashboard', 'FRED economic indicators', '#/places/economy'], ['CHFA portfolio', 'CHFA tax credit projects', '#/opportunity/portfolio'], ['Where Colorado’s housing money goes', 'State housing awards by place and developer', '#/money'],
      ['Prop 123 land banking awards', 'Where Prop 123 has paid for land', '#/opportunity/land-banking'], ['Commuting and jobs', 'Who drives in to work, and the largest employers', '#/opportunity/commuting'], ['Preservation tracking', 'Federal subsidy contracts ending', '#/opportunity/preservation']]],
    ['Insights', [['Research and analysis', 'Dated analysis and research briefs', '#/research'], ['LIHTC guide', 'Tax credit basics for stakeholders', '#/guide/lihtc-basics'], ['Who does what in a Colorado affordable deal', 'Bankers, syndicators, lawyers, community work and CRA', '#/guide/deal-team'],
      ['Green building in a Colorado deal', 'CHFA rules, utility allowances, programs', '#/guide/green-building'], ['Affordable Housing Credit Improvement Act', 'Enacted provisions and pending bills', '#/guide/ahcia'], ['Policy and legislation', 'Laws, rules and CHFA plan changes we track', '#/legislation'],
      ['If you need housing now', 'Rent help, eviction help and vouchers, in English and Spanish', '#/guide/renter-help'], ['Help for homebuyers', 'Credits, grants and down payment help', '#/assistance'], ['Starting a housing authority', 'Colorado steps, the board, and tax exemptions', '#/guide/housing-authority'],
      ['Housing news', 'Headlines, newest first, with a policy watch', '#/news'], ['Colorado elections', '2026 ballot, candidates, housing officials', '#/elections'], ['White paper for planners', 'A finding in plain language', '#/guide/white-paper'],
      ['Working paper', 'Why the system works the way it does', '#/guide/working-paper'], ['Methods', 'Every formula, to check a number', '#/guide/methods'], ['Tax credit equity markets', 'Equity pricing history and benchmarks', '#/equity-pricing'],
      ['CRA expansion and tax credit pricing', 'Hypothetical CRA pricing scenarios', '#/guide/cra-pricing'], ['Need and opportunity ranking', 'Statewide ranking: 55% need, 45% opportunity', '#/places/ranking']]],
    ['About', [['Home', 'Platform overview', '#/'], ['About COHO Analytics', 'Platform and method', '#/guide/about'], ['Data health', 'Pipeline status and data freshness', '#/data/trust?at=trust-today'], ['Data trust center', 'Sources, freshness and checks', '#/data/trust'],
      ['File browser', 'Browse datasets with previews', '#/data/explorer'], ['Data map', 'Datasets on a map', '#/data/map'], ['Affordable housing pipeline', 'From need to homes, step by step', '#/pipeline'], ['Privacy policy', 'Data and privacy', '#/privacy']]]
  ];
  function sitemap() {
    return utilHead('Site map', 'Every page and tool on COHO Analytics, in four groups. Member tools are listed on <a href="#/members">Member tools</a>.') +
      '<nav class="otp-inline on-this-page" aria-label="Groups"><ol>' + SITEMAP.map(function (g, i) { return '<li><a href="#/sitemap" data-jump="sm-' + i + '">' + esc(g[0]) + '</a></li>'; }).join('') + '</ol></nav>' +
      SITEMAP.map(function (g, i) {
        return '<section class="sm-group"><h2 id="sm-' + i + '" tabindex="-1">' + esc(g[0]) + '</h2><ul class="sm-grid">' + g[1].map(function (x) {
          var ext = /^https/.test(x[2]);
          return '<li><a href="' + esc(x[2]) + '"><strong>' + esc(x[0]) + (ext ? ' <span class="live-tag">live site ↗</span>' : '') + '</strong><span>' + esc(x[1]) + '</span></a></li>';
        }).join('') + '</ul></section>';
      }).join('');
  }

  // og-card.html: the picture social sites show beside a shared cohoanalytics.com link, drawn at its 1200 × 630 shape.
  function shareCard() {
    return utilHead('Share card', 'When someone shares a cohoanalytics.com link, social sites and chat apps show this card beside it. It is a picture, not a page people read.') +
      '<figure class="og-frame" data-no-source="catalog: a picture of the share card, with no figures"><div class="og-card" role="img" aria-label="Share card: Colorado needs more homes that people can afford. COHO Analytics, free, every number sourced."><p class="og-brand">COHO Analytics · Colorado housing</p>' +
      '<h2 class="og-title">Colorado needs more homes that people can afford.</h2><p class="og-tag">The need in every town and county, where to build, and whether a project works.</p>' +
      '<p class="og-foot">cohoanalytics.com<span class="og-free">Free · every number sourced</span></p></div>' +
      '<figcaption class="note">Shown at 1200 × 630, the shape link previews use.</figcaption></figure>';
  }

  Shell.views['not-found'] = notFound;
  Shell.views.privacy = privacy;
  Shell.views.search = search;
  Shell.views.sitemap = sitemap;
  Shell.views['share-card'] = shareCard;
  Shell.views.home = home;
  Shell.views.assistance = assistance;
  global.LabDue = { section: dueSection, FILES: CAL_FILES };
  global.LabHome = { placeSquare: placeSquare, longDate: longDate, afterSquare: afterSquare, dueList: dueList, dueAll: dueAll, DEAL_DUE: DEAL_DUE, comingList: comingList, mergeTitles: mergeTitles, plainDue: plainDue, duesFor: duesFor, LAW_DUE: LAW_DUE, home: home, firstMatch: firstMatch, homeHref: homeHref, QUICK: QUICK, DOORS: DOORS, assistance: assistance, notFound: notFound, privacy: privacy, search: search, searchRecords: searchRecords, rankSearch: rankSearch, COUNTY_FIPS: COUNTY_FIPS, sitemap: sitemap, shareCard: shareCard, TOOLS: TOOLS, RENT: RENT, STEPS: STEPS, SITEMAP: SITEMAP, homeFigures: homeFigures, HOME_FILES: HOME_FILES, stateSummary: stateSummary };
})(window);
