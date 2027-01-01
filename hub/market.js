// Two free pages for any Colorado place, built only from files the public site already publishes:
//   #/market?g=<geoid>     Market check: renters and the homes priced for them, rents against the tax credit
//                          rent, and tax credit supply in the county. The full site-level Market Analysis stays
//                          a member tool (paul, 26 Oct); this page links to it and copies none of it.
//   #/for-sale?g=<geoid>   For-sale and ownership: what each income band can pay against the typical home value,
//                          (the full For-Sale Market Study becomes a member tool too, paul 30 Oct)
//                          and how the shared-equity resale formulas play out. Prices come from the public site's
//                          own engines (js/hna/ownership-finance.js, js/hna/ownership-resale.js); the lab adds
//                          no arithmetic of its own beyond sums and shares of published counts.
(function (global) {
  'use strict';

  var Shell = global.LabShell, T = global.LabTpl, UI = global.LabUI, Pl = global.LabPlaces;
  var esc = Shell.esc, num = Pl.num, money = Pl.money;
  var LIVE = Pl.LIVE;
  var EXTRA = {
    zori: 'data/market/zori_rents_co.json',
    roundOne: 'data/affordable-housing/chfa-awards/2026-round-one.json',
    roundTwo: 'data/affordable-housing/chfa-awards/2026-round-two.json',
    resale: 'data/policy/resale-conventions.json',
    demand: 'data/market/chfa_renter_demand_co.json',
    // The live Market Analysis passes these to the capture engine too (js/market-analysis.js _chfaQualifiedRenters):
    // the ACS renter count each tract is scaled to, and B25009 renter households by size (QA 11-09).
    acs: 'data/market/acs_tract_metrics_co.json', sizes: 'data/market/acs_tract_renter_household_size_co.json',
    // The public site's homebuyer program watchlist, for the first-time buyer help beside the buyer count (paul, 3 Dec 2026).
    help: 'data/policy/homeownership-programs.json',
    // Recorded home sales from county assessor records (paul, 3 Dec 2026: "what about the mesa county assessors sales
    // data?"), the same file and rules as the needs assessment's home value readings (hna.js homeValueNote).
    sales: 'data/hna/assessor-sales.json',
    // Tenant vouchers beside homes with rental help (paul, 30 Dec 2026, "build the rental help plan"): HUD's count of
    // vouchers in use by county, and HUD's Fair Market Rents, which payment standards are set from.
    vouchers: 'data/history/hud-subsidized-co.json', fmr: 'data/hud-fmr-income-limits.json'
  };
  // The engine options the live page uses, built once per load.
  var engineOpts = null;
  function liveOpts(x) {
    if (engineOpts && engineOpts.from === x) return engineOpts.o;
    var idx = {}; ((x.acs && x.acs.tracts) || []).forEach(function (m) { idx[m.geoid] = m; });
    engineOpts = { from: x, o: { acsIdx: Object.keys(idx).length ? idx : null, sizeIdx: x.sizes && x.sizes.tracts ? x.sizes.tracts : null } };
    return engineOpts.o;
  }
  var LINKS = {
    zillow: 'https://www.zillow.com/research/data/',
    fmr: 'https://www.huduser.gov/portal/datasets/fmr.html',
    chfa: 'https://www.chfainfo.com/rental-housing/housing-credit/income-and-rent-limits',
    acsRent: 'https://data.census.gov/table/ACSDP5Y2024.DP04',
    acsValue: 'https://data.census.gov/table/ACSDT5Y2024.B25075',
    il: 'https://www.huduser.gov/portal/datasets/il.html'
  };

  function shortName(label) { return String(label || '').replace(/ (town|city|CDP)$/, ''); }
  function metric(c, k) { var m = c && c.digest && c.digest.metrics ? c.digest.metrics[k] : null; return m && m.value != null ? m : null; }
  function val(c, k) { var m = metric(c, k); return m ? m.value : null; }
  function pct(v) { return v == null ? null : (Math.round(v * 10) / 10) + '%'; }
  // A place's recorded sales median, as the needs assessment reads it: market homes where the Assessor marks deed-
  // restricted ones, single-family where a county's records miss most condos, else all homes; a median needs 20 sales.
  function salesOf(s) {
    var sf = s.x && s.x.sales;
    if (!sf || !s.entry) return null;
    var g = s.entry.geoid, rec = s.isCounty ? (sf.counties || {})[g] : (sf.places || {})[g];
    var cty = (sf.counties || {})[(rec && rec.county_fips) || s.fips];
    var sm = rec && rec.summary;
    // A town in more than one county has sales from its main county only; say which part, as the needs assessment does
    // (Codex P1, HA #3168).
    var cp = !s.isCounty && rec && rec.county_part, cpName = cp && (sf.counties || {})[cp.fips] ? sf.counties[cp.fips].name : null;
    if (!sm) return null;
    var sfOnly = !!(cty && cty.condos_undercounted), mk = sfOnly ? sm.single_family : sm.market || sm.all;
    if (!mk || mk.median == null) return null;
    var mon = function (x) { var t = Date.parse(x); return isNaN(t) ? x : new Date(t).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }); };
    return { median: mk.median, n: mk.n, what: sfOnly ? 'single-family home' : sm.market ? 'market home' : 'home',
      window: rec.window ? mon(rec.window.start) + ' to ' + mon(rec.window.end) : '', source: (cty && cty.source) || 'County assessor records', url: cty && cty.source_url,
      part: cpName ? 'the ' + cpName + ' part only, home to ' + Math.round((cp.share_of_people || 0) * 100) + '% of its people' : '' };
  }

  // The place picker both pages open on: no figures until a place is chosen (as the HNA starts, paul 26 Oct).
  // before: a block above the place search (the Market check's site box); the search then reads as the other way in.
  // bar: drawn under the title and above everything else (the step bar on a step page opened with no place).
  // Towns and counties that match a typed name, counties first (the picker's label says "town, city or county"; the
  // catalog lists towns only, so "Hinsdale County" found nothing on the Free report, Recommendation and Buyer market
  // check: tool check with real inputs, 8 Dec 2026). The county list loads with the places data; the page redraws then.
  function placeHits(q) {
    var P = global.LabPlaces, counties = P ? (P.data(), P.countyEntries()) : [];
    return counties.concat(Shell.catalog().entries.filter(function (e) { return e.geoid; })).filter(Shell.matches(q)).slice(0, 12);
  }
  // What a search that found nothing says: why, and what to try next.
  function noPlace(q) {
    return '<p class="note" role="status">No Colorado town or county matches \u201c' + esc(q) + '\u201d. Check the spelling, or type the county ' +
      '(for example Hinsdale County). Every town, city, CDP and county in Colorado is listed.</p>';
  }
  function picker(route, title, answer, q, menu, before, step) {
    var hits = q ? placeHits(q) : [];
    // The place this browser is already working on (paul, 26 Nov 2026: the step bar said "Working on: Salida" above an
    // empty picker). One tap opens it; it never opens on its own, so the examples and another place stay one tap away.
    var S = global.LabStep, w = S && S.working ? S.working() : null;
    var mine = w ? '<div class="sp-mine"><p>You are working on <strong>' + esc(w.label) + '</strong>.</p>' +
      '<a class="button-link" href="#/' + route + '?g=' + encodeURIComponent(w.geoid) + '">' + esc(title) + ' for ' + esc(w.label) + ' \u2192</a></div>' : '';
    return T.head({ kind: 'tool', crumbs: T.trail(menu || 'deal', title), title: title, answer: answer, step: step }) + (before || '') + mine +
      '<form class="search" role="search" data-pick="' + route + '"><label for="' + route + '-q">' + (before ? 'Or a whole jurisdiction: town, city or county' : w ? 'Or pick another jurisdiction' : 'Pick a jurisdiction: town, city or county') + '</label>' +
      '<input id="' + route + '-q" name="q" type="search" autocomplete="off" data-place-picker="Pick a place" value="' + esc(q || '') + '" placeholder="For example Fruita or Mesa County"></form>' +
      (q ? (hits.length ? '<ul class="route-list">' + hits.map(function (e) { return '<li><a href="#/' + route + '?g=' + esc(e.geoid) + '">' + esc(e.label) + '</a></li>'; }).join('') + '</ul>'
        : noPlace(q))
        : '<p class="note">Or start with an example: <a href="#/' + route + '?g=0828745">Fruita</a>, <a href="#/' + route + '?g=08077">Mesa County</a>, <a href="#/' + route + '?g=0812045">Carbondale</a>.</p>');
  }
  document.addEventListener('input', function (ev) {
    var form = ev.target.form;
    if (!form || !form.dataset || !form.dataset.pick) return;
    history.replaceState(null, '', '#/' + form.dataset.pick + (ev.target.value ? '?q=' + encodeURIComponent(ev.target.value) : ''));
    Shell.render();
    var box = document.getElementById(form.dataset.pick + '-q');
    if (box) { box.focus(); box.setSelectionRange(box.value.length, box.value.length); }
  });

  // Everything a page needs for one place, or a loading or error line.
  // Figure check 21 Dec 2026, fix 1: the same two named counts the place page and the free report lead with, above
  // the Census chart, so the market check never leads with a different shortfall. Nothing where HUD has no record.
  function shortLeadP(s) {
    var l = s.place && Pl.shortLead ? Pl.shortLead(s.place, s.d) : null;
    return l ? '<p class="chapter-finding mk-short-lead">' + esc(l.text) + '</p>' : '';
  }
  function gather(geoid, title, menu) {
    var entry = Pl.entryFor(geoid);
    var head = function (body) { return T.head({ kind: 'tool', crumbs: T.trail(menu || 'deal', title), title: title }) + body; };
    if (!entry && Pl.entryPending && Pl.entryPending(geoid)) return { html: head('<p role="status" class="note">Loading the public data…</p>') };
    if (!entry) return { html: head('<p class="callout">No Colorado place has the ID ' + esc(geoid) + '.</p>') };
    var shared = Pl.data(), c = global.LabHna.loadPlace(geoid), extra = UI.load(EXTRA);
    var err = shared.error || c.error || extra.error;
    if (err) return { html: head('<p class="callout">' + esc(err) + '</p>') };
    if (!shared.data || !c.digest || !extra.data) return { html: head('<p role="status" class="note">Loading the public data for ' + esc(entry.label) + '…</p>') };
    var place = Pl.placeFacts(geoid, shared.data);
    var isCounty = String(geoid).length === 5;
    var fips = isCounty ? geoid : place && place.rec.containing_county_fips;
    var county = Pl.countyFacts(fips, shared.data);
    var countyName = county.county ? county.county.county_name : 'the county';
    return { entry: entry, d: shared.data, c: c, x: extra.data, place: place, isCounty: isCounty, fips: fips, county: county, countyName: countyName, name: shortName(entry.label) };
  }

  // ---- Market check ---------------------------------------------------------------------------
  // Rents: what a 60% AMI tax credit home may charge against what renters pay and what listings ask.
  function rentPart(s) {
    var V = global.LabViz;
    var z = s.x.zori, zr = null, zwhere = '';
    if (z && z.cities && !s.isCounty && z.cities[s.name.toLowerCase()]) { zr = z.cities[s.name.toLowerCase()].rent; zwhere = s.name; }
    else if (z && z.counties && z.counties[s.fips]) { zr = z.counties[s.fips].rent; zwhere = s.countyName; }
    var fmr = s.county.hud && s.county.hud.fmr ? s.county.hud.fmr.two_br : null;
    var tc = s.county.chfa60two, paid = val(s.c, 'gross_rent_median');
    var rents = [['Tax credit rent limit, 60% AMI, 2-bedroom', tc, V.COLORS.households], ['HUD Fair Market Rent, 2-bedroom', fmr, V.COLORS.ink],
      ['Median rent paid, all sizes', paid, V.COLORS.muted], ['Typical asking rent' + (zwhere ? ', ' + zwhere : ''), zr, V.COLORS.homes]];
    var edge = zr != null && tc != null ? zr - tc : null;
    var fig = V.rentScale({
      title: 'Rents against the tax credit rent limit', scope: '',
      rents: rents, gap: edge != null ? [0, 3, '$' + num(Math.abs(edge)) + (edge > 0 ? ' below asking rent' : ' above asking rent')] : null,
      answer: edge == null ? null : edge > 0 ? 'The 60% AMI tax credit limit for a 2-bedroom, $' + num(tc) + ', is $' + num(edge) + ' below the typical asking rent for homes of all sizes. The two are not the same kind of rent, so this is not a saving any tenant is sure to see; the market study compares like homes.'
        : 'The 60% AMI tax credit rent limit is $' + num(-edge) + ' above the typical asking rent, so a tax credit home would have to rent below its limit to compete.',
      note: 'The tax credit limit is CHFA’s gross rent, before the utility allowance. The Fair Market Rent and the limit are for a 2-bedroom home; the median and asking rents cover all sizes.',
      source: Pl.srcLine([['CHFA 2026 rent limits', LINKS.chfa], ['HUD ' + (s.d.hud && s.d.hud.meta && s.d.hud.meta.fiscal_year ? 'FY' + s.d.hud.meta.fiscal_year + ' ' : '') + 'Fair Market Rents', LINKS.fmr], ['Census ACS 2020–2024', LINKS.acsRent], ['Zillow Observed Rent Index' + (z && z.meta ? ', ' + String(z.meta.vintage_month).slice(0, 7) : ''), LINKS.zillow]])
    });
    return { fig: fig, edge: edge, tc: tc, zr: zr, fmr: fmr };
  }

  // Supply: tax credit properties in the county, and this year's awards there.
  function supplyPart(s) {
    // A county's own figures are not a proxy for it (audit CP-07: Hinsdale County was called a proxy for itself).
    var proxy = s.isCounty ? { level: 'county' } : { level: 'county-proxy', countyName: s.countyName };
    // Both 2026 rounds: the CHFA list carries neither yet (paul, 18 Nov 2026: add Round Two "where it should be")
    var rounds = [s.x.roundOne, s.x.roundTwo].filter(function (b) { return b && b.awards; });
    var r1 = [].concat.apply([], rounds.map(function (b) { return b.awards.filter(function (a) { return a.county_fips === s.fips; }).map(function (a) { return Object.assign({ round: b.metadata.round }, a); }); }));
    var lihtc = s.d.lihtc.features.map(function (f) { return f.properties; }).filter(function (p) { return p.CNTY_FIPS === s.fips && p.ComplianceStatus === 'Active Compliance'; });
    var recent = lihtc.filter(function (p) { return +p.AwardYear >= new Date().getFullYear() - 5; }).sort(function (a, b) { return (+b.AwardYear || 0) - (+a.AwardYear || 0); });
    var supplyRows = recent.slice(0, 8).map(function (p) { return '<tr><th scope="row">' + esc(p.PROJECT) + '</th><td>' + esc(p.PROJ_CTY || '') + '</td><td class="num">' + esc(num(p.LI_UNITS)) + '</td><td class="num">' + esc(String(p.AwardYear || '')) + '</td></tr>'; }).join('');
    var r1Rows = r1.slice().reverse().map(function (a) { return '<tr><th scope="row">' + esc(a.name) + '</th><td>' + esc(a.city || '') + '</td><td class="num">' + esc(num(a.total_units)) + '</td><td class="num">' + esc(a.round) + '</td></tr>'; }).join('');
    var html = '<p>' + esc(s.countyName) + ' has ' + num(lihtc.length) + ' tax credit properties in compliance with ' + num(s.county.lowIncomeHomes) + ' low-income homes' +
      (r1.length ? '. CHFA’s 2026 rounds added ' + r1.length + (r1.length === 1 ? ' award' : ' awards') + ' here, ' + num(r1.reduce(function (t, a) { return t + (a.total_units || 0); }, 0)) + ' homes.' : '. CHFA’s 2026 Round One and Round Two made no award here.') + ' ' + Pl.scope(proxy) + '</p>' +
      (supplyRows || r1Rows ? '<div class="table-scroll"><table><caption>Awarded in the last five years, and CHFA’s 2026 rounds</caption><thead><tr><th scope="col">Property</th><th scope="col">City</th><th scope="col" class="num">Homes</th><th scope="col" class="num">Awarded</th></tr></thead><tbody>' + r1Rows + supplyRows + '</tbody></table></div>' : '') +
      '<p class="metric-source">' + Pl.srcLine([['CHFA Housing Tax Credit property list, ' + String(s.d.lihtc.fetchedAt).slice(0, 10), s.d.lihtc.source]].concat(rounds.map(function (b) { return ['CHFA ' + b.metadata.round + ' awards', b.metadata.source_url]; }))) + '</p>';
    return { html: html, lihtc: lihtc, r1: r1 };
  }

  // Capture: the share of income-qualified renters a project would need, counted the CHFA market-study way by
  // the public site's own engine (PMAMarketScoring.chfaQualifiedRenters, js/market-analysis-scoring.js). The
  // whole county stands in for the market area. Tiers follow the live Market Analysis (js/market-analysis.js):
  // capture divides by renters who qualify for the project's tier; penetration divides existing plus proposed
  // tax credit homes by renters who qualify for any tier up to 80% AMI. 85% is the line in CHFA's 2027-28
  // QAP; the 2025-26 QAP sets none (PMAMarketScoring.CHFA_CAPTURE_LIMIT).
  // Member CHFA-format market study draft (coho-backend gated/developer-chfa-market-study.html). Linked, never copied.
  var CHFA_DRAFT = 'https://members.cohoanalytics.com/developer-chfa-market-study.html';
  var PEN_TIERS = [20, 30, 40, 45, 50, 55, 60, 70, 80], CAP_TIERS = [30, 40, 50, 60, 70, 80];
  // The project's mix (paul, 27 Dec 2026: "how does the capture rate compare for a mixed income project, these are
  // different and so the simple capture rate stat is misleading"). The homes are spread over 30 to 60% AMI by default:
  // mx=a.b.c.d is the homes at 30, 40, 50 and 60%; without it, the Deal calculator's starting spread (an even split,
  // any rest at 60%). sp=one keeps every home at one level (t=), as the page did before; a link that names a level and
  // no mix keeps its one level. In a mix the one-level scenario is every home at the mix's top level.
  var MIX_TIERS = [30, 40, 50, 60];
  function spreadOf(params) {
    var sp = params.get('sp');
    if (sp === 'one' || sp === 'mix') return sp;
    return params.get('mx') ? 'mix' : params.get('t') ? 'one' : 'mix';
  }
  function projectOf(params) {
    var units = Math.max(1, Math.min(1000, Math.round(+params.get('u')) || 60)), tier = CAP_TIERS.indexOf(+params.get('t')) > -1 ? +params.get('t') : 60;
    if (spreadOf(params) !== 'mix' || params.get('pop') === 'older') return { units: units, tier: tier, mix: null };
    var raw = String(params.get('mx') || '').split('.').map(function (n) { return Math.max(0, Math.min(1000, Math.round(+n) || 0)); }), mix = {}, n = 0, start = false;
    // Capped at 1,000 homes in all, level by level from 30% AMI, so the mix and the one-level scenario count the same
    // homes (Codex on HA #3504: 400.400.400.400 kept 1,600 in the mix beside 1,000 in the scenario).
    if (raw.length === 4 && raw.some(function (x) { return x > 0; })) MIX_TIERS.forEach(function (t, i) { mix[t] = Math.min(raw[i], 1000 - n); n += mix[t]; });
    else { var each = Math.floor(units / 4); MIX_TIERS.forEach(function (t) { mix[t] = each; }); mix[60] += units - each * 4; n = units; start = true; }
    var top = 30; MIX_TIERS.forEach(function (t) { if (mix[t] > 0) top = t; });
    return { units: Math.max(1, n), tier: top, mix: mix, start: start, help: helpOf(params, mix) };
  }
  // Homes with rental help (paul, 30 Dec 2026, "build the rental help plan"): rh=a.b.c.d is how many of the homes at
  // 30, 40, 50 and 60% AMI carry rental help tied to the home (project-based vouchers or a rent contract), each at most
  // the homes at that level. Those homes count renters down to $0 income (no 40% rent rule); the rate without help
  // stays first. Default none, so no figure moves unless a reader sets it. null without any.
  function helpOf(params, mix) {
    var raw = String(params.get('rh') || '').split('.').map(function (n) { return Math.max(0, Math.round(+n) || 0); }), h = {}, any = false;
    if (raw.length !== 4 || !mix) return null;
    MIX_TIERS.forEach(function (t, i) { h[t] = Math.min(raw[i], mix[t] || 0); if (h[t] > 0) any = true; });
    return any ? h : null;
  }
  function mixLevels(mix) { return MIX_TIERS.filter(function (t) { return mix[t] > 0; }); }
  function mixSpreadWords(mix) { var l = mixLevels(mix); return l.length > 1 ? l[0] + '–' + l[l.length - 1] + '% AMI' : l[0] + '% AMI'; }
  // Tenant vouchers, a context line only, never in a count: how many households in the county hold a Housing Choice
  // Voucher (HUD Picture of Subsidized Households, 2025), and whether the 60% AMI two-bedroom tax credit rent is within
  // HUD's Fair Market Rent, which housing authorities set their payment standards from (24 CFR 982.503: usually 90% to
  // 110% of it). How many voucher holders move each year is left out until a dated HUD figure is found.
  function voucherLine(s) {
    var v = s.x && s.x.vouchers && s.x.vouchers.years, yrs = v ? Object.keys(v).sort() : [], y = yrs[yrs.length - 1];
    var c = y && v[y].counties && v[y].counties[s.fips], n = c && c.units && c.units['Housing Choice Vouchers'];
    if (!(n > 0)) return '';
    var f = ((s.x.fmr && s.x.fmr.counties) || []).filter(function (r) { return r.fips === s.fips; })[0], fy = s.x.fmr && s.x.fmr.meta && s.x.fmr.meta.fiscal_year;
    var fmr2 = f && f.fmr && f.fmr.two_br, rec = (s.d.chfa.counties || []).filter(function (r) { return r.fips === s.fips; })[0];
    var rent = rec && rec.regular_tiers && rec.regular_tiers['60'] && rec.regular_tiers['60'].max_rents && rec.regular_tiers['60'].max_rents['2br'];
    var cmp = fmr2 > 0 && rent > 0 ? ' A voucher pays up to the housing authority’s payment standard, usually 90% to 110% of HUD’s Fair Market Rent (<a href="https://www.law.cornell.edu/cfr/text/24/982.503" rel="noopener">24 CFR 982.503</a>): ' + money(fmr2) + ' a month for a two-bedroom here (<a href="https://www.huduser.gov/portal/datasets/fmr.html" rel="noopener">HUD Fair Market Rents, FY' + esc(fy || '') + '</a>). The 60% AMI tax credit rent for a two-bedroom is ' + money(rent) + ' (CHFA 2026, with utilities), ' +
      (rent <= fmr2 ? 'within it, so a voucher holder could rent one.' : 'above it, so a voucher holder may pay more or not be able to use the voucher there.') : '';
    return '<p class="note mk-vouchers"><strong>Tenant vouchers, not counted above.</strong> About ' + num(n) + ' households in ' + esc(s.countyName) + ' use a Housing Choice Voucher (<a href="https://www.huduser.gov/portal/datasets/assthsg.html" rel="noopener">HUD Picture of Subsidized Households, ' + esc(y) + '</a>).' + cmp +
      ' They are already counted as renters at their income, so this is not extra demand. How many move each year is not shown until we have a dated HUD figure.</p>';
  }
  function mixForm(mix, start, help, vouch) {
    return MIX_TIERS.map(function (t) { return '<label>Homes at ' + t + '% AMI <input name="m' + t + '" type="number" min="0" max="1000" step="1" value="' + (mix[t] || 0) + '"></label>'; }).join('') +
      '<p class="note mk-mix-note">' + num(MIX_TIERS.reduce(function (n, t) { return n + (mix[t] || 0); }, 0)) + ' homes in all.' + (start ? ' Starting spread, not yours: an even split over 30, 40, 50 and 60% AMI, as the deal calculator starts.' : '') + '</p>' +
      '<details class="mk-help"' + (help ? ' open' : '') + '><summary>Homes with rental help (optional)</summary>' +
      '<p class="note">If some homes will carry project-based vouchers or another rent contract, enter how many at each level. Tenants in those homes pay about 30% of their income and the help pays the rest, so renters with very low or no income can live there. Those homes count every renter under the income limit; the rest count only renters who can pay the rent with 40% of their income, CHFA’s rule. Both capture rates are shown, the one without help first.</p>' +
      '<div class="mk-help-row">' + MIX_TIERS.map(function (t) { return '<label>With help at ' + t + '% AMI <input name="h' + t + '" type="number" min="0" max="' + (mix[t] || 0) + '" step="1" value="' + ((help && help[t]) || 0) + '"></label>'; }).join('') + '</div>' +
      '<p class="note">Counting renters down to $0 for the assisted homes of a partly assisted project is COHO’s assumption, not a CHFA rule, until CHFA’s staff appraiser confirms it. CHFA asks for that count only for fully subsidized projects (2027–28 QAP, Appendix A, 7. Demand Analysis). A tenant voucher a household already holds does not change the count: those households are counted as renters at their income.</p>' + (vouch || '') + '</details>';
  }
  function capturePart(s, units, tier, noForm, mix, start, help) {
    var E = global.PMAMarketScoring, V = global.LabViz;
    if (!E || !E.chfaQualifiedRenters) return { html: '<p class="note">The site\u2019s capture engine did not load.</p>' };
    var limits = {}; (s.d.chfa.counties || []).forEach(function (c) { limits[c.fips] = c; });
    var tracts = Object.keys(s.x.demand.tracts || {}).filter(function (g) { return g.slice(0, 5) === s.fips; }).map(function (g) { return { geoid: g }; });
    var q = E.chfaQualifiedRenters(s.x.demand, limits, tracts, [tier], undefined, liveOpts(s.x));
    var pool = E.chfaQualifiedRenters(s.x.demand, limits, tracts, PEN_TIERS, undefined, liveOpts(s.x));
    var line = E.CHFA_CAPTURE_LIMIT || 0.85;
    var existing = s.county.lowIncomeHomes || 0;
    var capture = q.value > 0 ? units / q.value : null, thin = thinQ(q.value), over = overQ(capture, q.value);
    var pen = pool.value > 0 ? (existing + units) / pool.value : null;
    var p1 = function (x) { return (Math.round(x * 1000) / 10).toFixed(1).replace(/\.0$/, '') + '%'; };
    var form = noForm ? '' : '<form class="capture-form" data-capture="' + esc(s.entry.geoid) + '">' +
      '<label>How the homes are spread <select name="sp"><option value="mix"' + (mix ? ' selected' : '') + '>Across AMI levels (a mix)</option><option value="one"' + (mix ? '' : ' selected') + '>All at one level</option></select></label>' +
      (mix ? mixForm(mix, start, help, voucherLine(s)) : '<label>Homes in the project <input name="u" type="number" min="1" max="1000" step="1" value="' + units + '"></label>' +
      '<label>Rent and income level <select name="t">' + CAP_TIERS.map(function (t) { return '<option value="' + t + '"' + (t === tier ? ' selected' : '') + '>' + t + '% AMI</option>'; }).join('') + '</select></label>') + '</form>' +
      (mix ? '<p class="note">The county-wide rate below puts all ' + num(units) + ' homes at ' + tier + '% AMI, the mix’s top level. The market area at the top reads the mix level by level.</p>' : '');
    if (capture == null) return { html: form + '<p class="callout">No capture rate: ' + esc(q.reason || 'no renter household in ' + s.countyName + ' qualifies for a ' + tier + '% AMI home under CHFA\u2019s rules') + '.</p>', capture: null, reason: q.reason || null };
    var meter = function (label, v, note, shown) {
      var w = Math.min(v / 1.2, 1) * 100, lw = line / 1.2 * 100, vt = shown || p1(v);
      return '<div class="cap-row"><p class="cap-label">' + esc(label) + ' <strong>' + esc(vt) + '</strong></p>' +
        '<div class="cap-track" role="img" aria-label="' + esc(label + ' ' + vt + ', against the 85% line') + '"><span class="cap-fill' + (v > line ? ' cap-over' : '') + '" style="width:' + w.toFixed(1) + '%"></span><span class="cap-line" style="left:' + lw.toFixed(1) + '%"></span></div>' +
        '<p class="note">' + esc(note) + '</p></div>';
    };
    var answer = (over ? global.LabTpl.aAn(units) + ' ' + num(units) + '-home project at ' + tier + '% AMI has more homes than the ' + num(q.value) + ' renter households in ' + s.countyName + ' who qualify for it.'
      : global.LabTpl.aAn(units) + ' ' + num(units) + '-home project at ' + tier + '% AMI would need ' + p1(capture) + ' of the ' + num(q.value) + ' renter households in ' + s.countyName + ' who qualify for it.') +
      (pen != null ? ' With the county\u2019s ' + num(existing) + ' tax credit homes, ' + p1(pen) + ' of renters who qualify at any tax credit level would be in one' + (pen > line ? ', over the 85% line in CHFA\u2019s rules.' : ', under the 85% line in CHFA\u2019s rules.') : '');
    var src = s.x.demand.meta && s.x.demand.meta.sources || {};
    // A town that holds a small slice of the county's low-income renters still gets the whole county's pool here
    // (Ramah: 0.6% capture on 9,884 renters). Under 5% of the county's renters at or under 80% AMI, lead with the
    // town's own count. 5% is our judgement of where the county pool stops describing the town, not a CHFA rule.
    var smallNote = '';
    if (!s.isCounty && s.place && s.county.county) {
      var own = s.place.rec.households_le_ami_pct && s.place.rec.households_le_ami_pct['80'];
      var all = s.county.county.households_le_ami_pct && s.county.county.households_le_ami_pct['80'];
      if (own != null && all > 0 && own / all < 0.05) {
        smallNote = '<p class="callout"><strong>' + esc(s.name) + ' holds ' + (own / all < 0.001 ? 'under 0.1%' : p1(own / all)) + ' of ' + esc(s.countyName) + '’s low-income renters.</strong> ' +
          esc(s.name) + ' has about ' + num(own) + ' renter households at or under 80% AMI' + (own > 0 ? '; a ' + num(units) + '-home project is ' + (units / own >= 10 ? num(Math.round(units / own)) : (Math.round(units / own * 10) / 10)) + ' times that' : '') + '. ' +
          'The rate below counts every qualified renter in the county, so it only holds if the project draws from across ' + esc(s.countyName) + '. A market study would draw a smaller market area. We flag places under 5% of the county’s renters; that cut-off is our judgement, not a CHFA rule.</p>';
      }
    }
    var html = form + smallNote + '<figure class="viz cap-figure"><figcaption><strong>Capture rate</strong>' + Pl.scope(s.isCounty ? { level: 'county' } : { level: 'county-proxy', countyName: s.countyName }) + '</figcaption>' +
      '<p class="viz-answer">' + esc(answer) + '</p>' +
      (thin ? '<p class="callout mk-thin">' + esc(thinWords(q.value)) + ' <a href="#/place/' + esc(s.entry.geoid) + '">The 10-year count of homes needed</a> does not rest on this sample.</p>' : '') +
      meter('Capture rate, this project', capture, num(units) + ' homes \u00f7 ' + num(q.value) + ' renter households who qualify for a ' + tier + '% AMI home, counted on Census ACS 2020\u20132024 renters as published.', over ? 'over 100%' : null) +
      (pen != null ? meter('Penetration, all tax credit homes', pen, '(' + num(existing) + ' existing + ' + num(units) + ' proposed) \u00f7 ' + num(pool.value) + ' renter households who qualify at 20 to 80% AMI.') : '') +
      '<p class="note">Which renters: this county-wide rate counts renter households as the Census published them (ACS 2020\u20132024).' + (global.LabTractCapture ? ' The market area figures above, and the whole-county view under Who could rent here, count renters as of 2026 (the 2026 estimate), so their rates differ a little from this one.' : '') + '</p>' +
      '<p class="note">The marked line is 85%: CHFA\u2019s 2027\u201328 QAP (adopted October 2026) will not accept a rate above it without more demand data. The 2025\u201326 QAP sets no number. Qualified renters follow CHFA\u2019s Market Study Guide: income at or under the limit, rent no more than 40% of income, 1 to 3 bedroom household sizes.</p>' +
      '<p class="metric-source">' + Pl.srcLine([[(src.chas ? src.chas.name : 'HUD CHAS 2019\u20132023'), src.chas && src.chas.url], [(src.pums ? src.pums.name : 'Census ACS PUMS'), src.pums && src.pums.url], ['CHFA 2026 rent limits', LINKS.chfa], ['CHFA Housing Tax Credit property list', s.d.lihtc.source]]) + '</p></figure>';
    return { html: html, capture: capture, penetration: pen, qualified: q.value, pool: pool.value, small: !!smallNote, thin: thin };
  }
  document.addEventListener('change', function (ev) {
    var form = ev.target.form;
    if (!form || !form.dataset || !form.dataset.capture) return;
    // The site, market area and project picked below stay in the address.
    var keep = new URLSearchParams((location.hash.split('?')[1]) || ''), sp = form.sp ? form.sp.value : 'one';
    keep.set('g', form.dataset.capture); keep.set('sp', sp);
    if (sp === 'mix' && form.m30) {
      // A mix as typed; the homes in all follow it, and the one-level scenario sits at its top level.
      var left = 1000, mx = MIX_TIERS.map(function (t) { var n = Math.min(left, Math.max(0, Math.round(+form['m' + t].value) || 0)); left -= n; return n; });
      if (mx.some(function (x) { return x > 0; })) { keep.set('mx', mx.join('.')); keep.set('u', Math.max(1, Math.min(1000, mx.reduce(function (a, x) { return a + x; }, 0)))); }
      else keep.delete('mx');
      var rh = form.h30 ? MIX_TIERS.map(function (t, i) { return Math.min(mx[i], Math.max(0, Math.round(+form['h' + t].value) || 0)); }) : [];
      if (rh.some(function (x) { return x > 0; })) keep.set('rh', rh.join('.')); else keep.delete('rh');
    } else if (sp === 'mix') {
      keep.delete('mx'); keep.delete('rh'); // from one level to a mix: the starting spread of the same homes
    } else {
      keep.delete('mx'); keep.delete('rh');
      if (form.u) keep.set('u', Math.max(1, Math.min(1000, Math.round(+form.u.value) || 60)));
      keep.set('t', form.t ? form.t.value : (keep.get('t') || 60));
    }
    history.replaceState(null, '', '#/market?' + keep.toString());
    Shell.render();
  });

  // The project set under Capture rate goes on to the Deal calculator with the place (audit CP-J05, paul's pick
  // 17 Dec 2026). Kept for this place in this tab only (sessionStorage, never in a copied link); site/deal-quick.js
  // reads it, starts its mix from it and says so, with a way back to its own starting mix. The record is rewritten only
  // when the homes or the level change, so a mix set aside in the calculator stays set aside.
  var MARKET_KEY = 'coho-market-scenario-v1';
  // A mix goes across too (paul, 27 Dec 2026, "build the handoff fixes"): mx holds the homes at each of 30-60% AMI,
  // u their total and t the top level, so a calculator that reads only u and t still gets the same homes.
  // The starting spread on show: an earlier one-level scenario for this place no longer stands, so the calculator
  // opens on its own start, which is the same spread.
  function dropScenario(g) {
    try {
      var o = JSON.parse(global.sessionStorage.getItem(MARKET_KEY) || 'null');
      if (o && o.g === g) global.sessionStorage.removeItem(MARKET_KEY);
    } catch (e) { /* storage off */ }
  }
  function keepScenario(g, u, t, mix) {
    try {
      var mx = mix ? JSON.stringify(mix) : null;
      var o = JSON.parse(global.sessionStorage.getItem(MARKET_KEY) || 'null');
      if (o && o.g === g && +o.u === u && +o.t === t && (o.mx ? JSON.stringify(o.mx) : null) === mx) return;
      var keep = { v: 1, g: g, u: u, t: t, at: Date.now() };
      if (mix) keep.mx = mix;
      global.sessionStorage.setItem(MARKET_KEY, JSON.stringify(keep));
    } catch (e) { /* storage off: the calculator opens on its starting mix, as before */ }
  }
  function market(params) {
    var g = params.get('g');
    // A site first (paul, 15 Nov 2026: "Market check should allow a site (address)"), then a whole town or county.
    // One way to start (new-visitor test, 6 Dec 2026): with a place already picked the check opens on it, and "Change
    // area" (pick=1) comes back here; with none, one box takes a town, county or address, with one button.
    var S = global.LabStep, w = S && S.working ? S.working() : null;
    if (!g && w && !params.get('pick')) {
      history.replaceState(null, '', '#/market?g=' + encodeURIComponent(w.geoid));
      params = mp(); g = w.geoid;
    }
    if (!g) return T.head({ kind: 'tool', crumbs: T.trail('deal', 'Rental market check', [{ label: 'Market check', href: '#/market?pick=1' }]), title: 'Rental market check', step: freeStep('#/market'),
      answer: 'Renters, rents, tax credit supply and a capture rate for a site or any Colorado place, from public data.' }) +
      siteFormHtml('', null, true) +
      '<p class="note">Or start with an example: <a href="#/market?g=0828745">Fruita</a>, <a href="#/market?g=08077">Mesa County</a>, <a href="#/market?g=0812045">Carbondale</a>.</p>';
    var s = gather(g, 'Rental market check');
    if (s.html) return s.html;
    if (global.LabStep && global.LabStep.viewing) global.LabStep.viewing(g); // the market check's place becomes the working place (a kept member site stays)
    var b60 = s.place ? s.place.bands[3] : null;
    var vac = metric(s.c, 'active_market_vacancy_rate_pct');
    var rent = rentPart(s), supply = supplyPart(s);
    var pj = projectOf(params), units = pj.units, tier = pj.tier, mix = pj.mix;
    var cap = capturePart(s, units, tier, false, mix, pj.start, pj.help);
    // The Deal calculator takes what the visitor set: one level (u, t) or a mix (mx). The starting spread is not kept,
    // since the calculator starts on the same even split.
    if (!mix && (params.get('u') || params.get('t'))) keepScenario(g, units, tier, null);
    else if (mix && (!pj.start || units !== 60)) keepScenario(g, units, tier, mix);
    else if (mix) dropScenario(g);
    // With a site, the page answers for the site's market area first: the census tracts suggested round it (or as
    // set on the map), counted by the same engine in site/tract-capture.js. Town and county figures follow.
    var site = shownSite(params), lead = !!(site && global.LabTractCapture), centre = !!(site && site.centre);
    var maHref = LIVE + 'deal-market-analysis.html?geoid=' + encodeURIComponent(g) + (lead && !centre ? '&site=' + site.lat.toFixed(5) + ',' + site.lon.toFixed(5) + '&sl=' + encodeURIComponent(site.label) : '');

    var facts = [
      { value: b60 ? num(b60.households) : '—', label: 'Renter households at or below 60% AMI' + (s.isCounty ? '' : ', ' + s.name), source: 'Census ACS 2020–2024', href: Pl.SRC.acsGap },
      { value: b60 ? num(b60.homes) : '—', label: 'Homes renting at prices they can afford', source: 'Census ACS 2020–2024', href: Pl.SRC.acsGap },
      { value: num(s.county.lowIncomeHomes), label: 'Tax credit homes in compliance, ' + s.countyName, source: 'CHFA property list', href: s.d.lihtc.source },
      { value: vac ? pct(vac.value) : '—', label: 'Homes vacant and for rent or sale' + (s.isCounty ? '' : ', ' + s.name) + (vac && vac.confidence === 'low' && vac.note ? '. ' + vac.note : ''), source: 'Census ACS 2020–2024', href: LINKS.acsRent }
    ];
    var county = siteCounty(params, s);
    // The buyer check in plain sight, not only behind the Building choice (paul, 29 Dec 2026: he could not find it).
    var buyer = { href: '#/for-sale?g=' + encodeURIComponent(g), label: 'Homes for sale? Buyer market check', kind: 'own' };
    var head = lead ? T.head({
      kind: 'tool', crumbs: T.trail('deal', 'Rental market check', [{ label: 'Market check', href: '#/market' }]), title: 'Rental market check: ' + (centre ? s.entry.label : siteTitle(site)), step: freeStep('#/market', g),
      // The page's answer in one line, from the same market-area count as the facts below (redesign, 22 Dec 2026):
      // filled when the tracts are counted (fillSiteFacts), with the county's rate until then.
      lead: { html: '<span data-mk-lead>' + countyLead(cap, units, tier, s) + '</span>', src: '<span data-mk-lead-src>' + esc(countyLeadSrc(s)) + '</span>' },
      // One plain line says what is checked and where (paul, 6 Dec 2026: "the market analysis can be related to a place or a town, its confusing").
      answer: (centre ? 'This checks the market around the center of ' + esc(s.entry.label) + ' (no site picked). Place your site below for an area round it. <a href="#/market?pick=1">Change area</a>' + '<br>' + esc(siteWhere(site, s, county)) + centreTag()
        : 'This checks the market around the site you picked, ' + esc(siteTitle(site)) + '. <a href="#/market?pick=1">Change area</a>' + '<br>' + esc(siteWhere(site, s, county)) + siteTag(params, site)),
      other: buyer,
      meta: '<span class="scope-tag">Free screen, not a market study</span> <span data-mk-area-scope>' + esc(areaScope(null, centre)) + '</span> ' + (centre ? 'County figures follow for comparison.' : 'Town and county figures follow for comparison.'),
      aside: siteFacts(site, units, tier, cap, county, popOf(params) === 'older', mix) +
        '<div class="actions mk-lead-actions"><a class="button-link" href="' + esc(maHref) + '" rel="noopener">' + (centre ? 'Full market study for ' + esc(s.entry.label) + ' ↗' : 'Full market study for this site ↗') + '</a>' +
        (centre ? '<a class="button-link secondary" href="#mk-use">Place your site</a></div>' : '<a class="button-link secondary" href="' + esc(useHere(params)) + '">Use this site in a project</a></div>') +
        (popOf(params) === 'older' ? '<p class="note">The full market study counts family renters for now; the older-adult count is on this page.</p>' : '')
    }) + tractSection(params, s, g) : T.head({
      kind: 'tool', crumbs: T.trail('deal', 'Rental market check', [{ label: 'Market check', href: '#/market' }]), title: 'Rental market check: ' + s.entry.label, step: freeStep('#/market', g),
      lead: { html: countyLead(cap, units, tier, s), src: esc(countyLeadSrc(s)) },
      answer: 'This checks the market around ' + esc(s.entry.label) + ', the place you are working on (no site picked). <a href="#/market?pick=1">Change area</a><br>Who rents here, what they can pay, how rents compare with what a tax credit home can charge, how much tax credit housing the county has, and the capture rate a project would need.',
      other: buyer,
      meta: '<span class="scope-tag">Free screen, not a market study</span> ' + (s.isCounty ? 'Figures are for ' + esc(s.entry.label) + ', the closest public stand-in for a market area.' : 'Town figures are for ' + esc(s.entry.label) + '. Supply and the tax credit rent limit are county-wide, the closest public stand-in for a market area.'),
      facts: facts
    });
    return head +
      '<h2>Renters and the homes priced for them</h2>' + shortLeadP(s) + (s.place ? Pl.gapChart(s.place, null, s.d) : '<p class="note">The income gap file has no row for this place.</p>') +
      '<h2>Rents</h2>' + rent.fig +
      '<h2>Tax credit supply in ' + esc(s.countyName) + '</h2>' + supply.html +
      '<h2>Capture rate</h2>' + cap.html +
      T.rentOwn({ counts: 'renters', id: 'mk-rent-own', here: buyingHereLine(s, g), other: { href: '#/for-sale?g=' + encodeURIComponent(g), label: 'Buyer market check' } }) +
      '<h2 id="mk-pma">Draw the market area</h2>' +
      '<p>' + (lead ? 'The figures at the top use the census tracts COHO suggests round ' + (centre ? 'the center of ' + esc(s.entry.label) : 'the site') + '; the capture rate above uses the whole county. ' : 'This screen uses the whole county. ') + 'A CHFA market study needs a primary market area drawn round the site from whole census tracts; CHFA does not accept a radius. The full market study draws it: place the site, add or drop tracts, and note the natural barriers, school districts, town lines or commute patterns that justify the edge. Demand by income and bedroom size, capture and nearby comparables then count only what is inside it.</p>' +
      '<p><a href="' + esc(maHref) + '" rel="noopener">Open the full market study and draw the market area ↗</a></p>' +
      '<p>Members can then start a <a href="' + CHFA_DRAFT + '" rel="noopener">CHFA-format market study ↗</a>: CHFA\u2019s nine sections in order, the tables public data can fill, six maps, and a Word file for a CHFA-approved analyst to finish. It supports the study; it is not the study CHFA accepts.</p>' +
      '<p class="metric-source">' + Pl.srcLine('CHFA Market Study Guide, Appendix A to the 2027–28 QAP (adopted 25 September 2026, approved 23 October 2026)', 'https://www.chfainfo.com/getContentAsset/fc0028b4-7a54-457d-9a68-050da03ffb89/141d77fc-2e06-49eb-b14c-2ff58f5ce730/2027-2028-QAP.pdf?language=en-US') + '</p>' +
      (lead ? '' : tractSection(params, s, g)) +
      useSection(params, s, g) +
      T.next('Next', [{ href: '#/report?g=' + encodeURIComponent(g), label: 'Free report for ' + s.name }, { href: maHref, label: 'Full market study ↗', secondary: true }, { href: '#/for-sale?g=' + encodeURIComponent(g), label: 'For-sale and ownership here', secondary: true }]);
  }

  // ---- For-sale and ownership ----------------------------------------------------------------
  var BANDS = [[0.6, '60% AMI'], [0.8, '80% AMI'], [1.0, '100% AMI'], [1.2, '120% AMI']];
  var YEARS = 15, MARKET_RATE = 0.03;
  function reachPart(s) {
    var V = global.LabViz, OF = global.OwnershipFinance;
    var ami = s.place ? s.place.rec.ami_4person : null;
    // The typical home is the median recorded sale where the assessor file has one, as the needs assessment and the
    // home page read it (paul, 6 Dec 2026: the assessor's figure, not Zillow, "when we have the data"); else the digest's
    // figure (Zillow, then the Census). homeM stays the digest's figure, shown beside it as another reading.
    var homeM = metric(s.c, 'median_home_value'), sold = salesOf(s);
    var home = sold ? sold.median : homeM ? homeM.value : null;
    var zil = homeM && /zillow/.test(homeM.source_id || '');
    var homeSrc = sold ? [sold.source + ', median of ' + num(sold.n) + ' recorded ' + sold.what + ' sales' + (sold.window ? ', ' + sold.window : '') + (sold.part ? ' (' + sold.part + ')' : ''), sold.url || LINKS.acsValue]
      : [zil ? 'Zillow Home Value Index, ' + homeM.as_of : 'Census ACS 2020–2024', zil ? LINKS.zillow : LINKS.acsValue];
    var rate = OF.MORTGAGE_RATE || null;
    var bands = BANDS.map(function (b) { return [b[1], ami ? OF.maxAffordablePrice(ami, b[0]) : null]; });
    var at80 = bands[1][1];

    // 3.2: who the homes are priced for.
    var short = bands.filter(function (b) { return b[1] != null && home != null && b[1] < home; });
    var reach = V.reachBars({
      // What each income can pay is worked out by the ownership engine from HUD's income limits, not measured, so
      // the badge is the calculated one (Codex on live 07c1541). It still says where the typical home comes from.
      title: 'What each income can pay, against the typical home', scope: Pl.scope({ level: 'calculated', metric: 'What each income can pay', where: s.name,
        from: 'HUD FY2026 income limits through the site’s ownership engine' + (sold ? '; the typical home is the median recorded sale' + (sold.part ? ', ' + sold.part : '') : homeM ? '; the typical home is ' + (homeM.geography_level === 'county' ? s.countyName + '’s figure, standing in for ' + s.name : s.name + '’s own figure') : '') }),
      rows: bands, target: home, targetLabel: 'Typical home',
      answer: home == null ? null : short.length === bands.length ? 'Even a household at 120% AMI falls $' + num(home - bands[3][1]) + ' short of the typical home.'
        : short.length ? 'Households up to ' + short[short.length - 1][0] + ' fall short of the typical home; at 80% AMI the gap is $' + num(home - at80) + '.'
        : 'A household at 60% AMI can afford the typical home.',
      note: 'What a four-person household can pay, from HUD’s area median income and the site’s ownership engine: 30-year loan, 10% down, 30% of income for the payment, taxes, insurance and mortgage insurance' + (rate ? ', at ' + (rate.rateAnnual * 100).toFixed(2) + '% (' + rate.source + ')' : '') + '.',
      source: Pl.srcLine([homeSrc, ['HUD FY2026 income limits', LINKS.il]])
    });
    return { fig: reach, ami: ami, home: home, homeM: homeM, homeSrc: homeSrc, recorded: !!sold, at80: at80, bands: bands, short: short };
  }

  // The free Market check and, for for-sale homes, the free For-sale page are the Market check step, so they draw the
  // step bar (3 Dec 2026). On the member site too, where the bar's step opens the full study and these pages are the
  // same step (site/step-bar.js; paul, 24 Dec 2026: the member market check "doesn't have progress bar").
  // The step these pages are, for the shared page top (T.head draws the bar). The Buyer market check is step 3 on
  // the for-sale path whatever product was picked (paul, 6 Dec 2026: every step page has the same bar).
  function freeStep(route, g) {
    return { at: route, geoid: /^08\d{3}(\d{2})?$/.test(String(g)) ? String(g) : undefined };
  }
  // How many local renter households could buy at a price (paul, 3 Dec 2026: a simple free version of each step). A
  // floor, not a forecast: each household is counted at the bottom of its income band, so it can pay at least what
  // the band's lower limit can. Renters only, as the likely first-time buyers; no pace or capture (those stay in the
  // member study).
  // The buying counts price every band at the 4-person income limit, so they read the 4-person ACS bands. Since HA #3552
  // households_le_ami_pct holds HUD CHAS counts sized to each household, which mixed with the ACS renter total gave Vilas
  // "19 of the 34" though it has 28 renters (Codex P1 on HA #3547). Older records without the ACS copy keep the one field.
  function acsBands(rec) { return rec && (rec.households_le_ami_pct_acs || rec.households_le_ami_pct); }
  var BUY_FLOORS = [['30', '40', 0.3], ['40', '50', 0.4], ['50', '60', 0.5], ['60', '70', 0.6], ['70', '80', 0.7], ['80', '100', 0.8]];
  // Renter households here who could pay a price from income alone, counted the buyer count's way (each band at its
  // floor), with the renters at or below 100% AMI and those above it, who are not priced. Null without the record.
  function renterReach(s, ami, price) {
    var OF = global.OwnershipFinance, rec = s.place && s.place.rec, hh = acsBands(rec);
    if (!OF || !hh || !ami || !(price > 0)) return null;
    // edge: households in a band whose floor can't pay the price but whose top can, so some of them could
    // (Codex on HA #3547: Aurora read "none" though 95% AMI could pay its $463,000 home).
    var total = 0, edge = 0;
    BUY_FLOORS.forEach(function (b) {
      var lo = +hh[b[0]], hi = +hh[b[1]], n = isFinite(lo) && isFinite(hi) ? Math.max(0, hi - lo) : 0;
      var pay = OF.maxAffordablePrice(ami, b[2]), top = OF.maxAffordablePrice(ami, +b[1] / 100);
      if (pay != null && pay >= price) total += n;
      else if (top != null && top >= price) edge += n;
    });
    // The lowest band (at or below 30% AMI) has no floor to price, so it never counts as able to pay; where 30% AMI
    // could pay, it counts with the band-top households (Codex on HA #3547: Vilas, $65,000 home, 15 renters).
    var low = +hh['30'], lowTop = OF.maxAffordablePrice(ami, 0.3);
    if (isFinite(low) && low > 0 && lowTop != null && lowTop >= price) edge += low;
    var all = +rec.renter_households_total, upTo = +hh['100'];
    if (!(all > 0) || !isFinite(upTo)) return null;
    return { total: Math.round(total), edge: Math.round(edge), upTo100: Math.round(upTo), above: Math.max(0, Math.round(all - upTo)), all: Math.round(all) };
  }
  // The Rental market check's line on buying here (paul 27 Dec 2026, plan step 2, with the QA fixes): who could pay the
  // typical home from income alone, the renters over 100% AMI it leaves unpriced, and that the capture rate is unchanged.
  function buyingHereLine(s, g) {
    var r = s.place ? reachPart(s) : null, n = r && r.home ? renterReach(s, r.ami, r.home) : null;
    if (!n) return '';
    return '<strong>Buying here:</strong> counting each income band at its lowest income, ' + (n.total === 0 ? 'none of the ' : esc(num(n.total)) + ' of the ') + esc(num(n.upTo100)) +
      ' renter households earning up to 100% AMI could pay the typical home ($' + esc(num(r.home)) + ', ' + esc(r.homeSrc[0]) + ') from income alone, using the 4-person area median income ($' + esc(num(r.ami)) + ') for every household.' +
      (n.edge > 0 ? ' Another ' + esc(num(n.edge)) + ' are in a band whose top could pay it, so some of them could.' : '') +
      (n.above > 0 ? ' The ' + esc(num(n.above)) + ' earning more were not priced, and some could.' : '') +
      (n.total + n.edge > 0 ? ' Being able to pay doesn’t mean they will buy: many renters who could keep renting, for example to avoid upkeep.' : '') +
      ' The capture rate above does not change. <a href="#/for-sale?g=' + esc(encodeURIComponent(g)) + '">Buyer market check →</a>';
  }
  function buyerPart(s, r, price, sold) {
    var OF = global.OwnershipFinance, rec = s.place && s.place.rec, hh = acsBands(rec);
    if (!OF || !hh || !r.ami) return '';
    var rows = BUY_FLOORS.map(function (b) {
      var lo = +hh[b[0]], hi = +hh[b[1]];
      return { band: b[0] + '–' + b[1] + '% AMI', n: isFinite(lo) && isFinite(hi) ? Math.max(0, hi - lo) : null, pay: OF.maxAffordablePrice(r.ami, b[2]) };
    });
    var can = rows.filter(function (x) { return x.n != null && x.pay != null && x.pay >= price; });
    var total = can.reduce(function (t, x) { return t + x.n; }, 0);
    var rate = OF.MORTGAGE_RATE || null;
    // Count and denominator together: every renter household here, from the same record (Codex P1, HA #3168).
    var all = +rec.renter_households_total;
    // Renters over 100% AMI sit outside every band, so the count is a floor; they are named (audit CP-13, paul 17 Dec 2026).
    var above = all > 0 && isFinite(+hh['100']) ? Math.max(0, Math.round(all - hh['100'])) : 0;
    return '<h2 id="fs-buyers">How many local households could buy</h2>' +
      '<form class="lv-form fs-buy-form" data-fs-buy="' + esc(s.entry.geoid || '') + '" onsubmit="return false"><label for="fs-price">Home price to test</label>' +
      '<input id="fs-price" name="p" type="number" data-money inputmode="numeric" min="50000" max="2000000" step="5000" value="' + esc(Math.round(price)) + '"></form>' +
      '<p class="note">' + (sold ? 'It starts at the recorded sales median, what ' + esc(num(sold.n)) + ' ' + esc(sold.what) + 's here actually sold for, ' + esc(sold.window) + (sold.part ? ': sales in ' + esc(sold.part) + ', so not a town-wide figure' : '') + '.' : 'It starts at the typical home value above.') + ' Change it to test any price.</p>' +
      '<p class="metric-value fs-buy-n">' + (above > 0 ? '<span class="fs-buy-of">at least</span> ' : '') + esc(num(total)) + (all > 0 ? ' <span class="fs-buy-of">of ' + esc(num(all)) + '</span>' : '') + '</p><p>renter households in ' + esc(s.name) + ' could pay $' + esc(num(price)) + ' or more' +
        (all > 0 ? ' (' + esc(Math.round(total / all * 100)) + '% of all renter households here)' : '') +
        (can.length ? ', all at ' + esc(can[0].band.split('–')[0]) + '% AMI and up' : '') + '. ' +
        (above > 0 ? 'The ' + esc(num(above)) + ' renter households earning over 100% AMI are not counted, and some of them could pay it, so this is a floor.</p>' : 'Households above 100% AMI are not counted, so this is a floor.</p>') +
      '<p class="ro-here">Not every household counted here will buy. Some don’t want to, for example to avoid the upkeep of owning, and some lack the savings or credit this count doesn’t check. A renter who buys here opens a rental only if they rented nearby.</p>' +
      '<table class="data-table fs-buy-table"><caption>Renter households by income band (% AMI), and the least each band can pay</caption><thead><tr><th scope="col">Band</th><th scope="col" class="num">Renters</th><th scope="col" class="num">Can pay</th><th scope="col">Reaches it</th></tr></thead><tbody>' +
        rows.map(function (x) { return '<tr><td>' + esc(x.band.replace(' AMI', '')) + '</td><td class="num">' + esc(x.n == null ? '—' : num(x.n)) + '</td><td class="num">' + esc(x.pay == null ? '—' : '$' + num(x.pay)) + '</td><td>' + (x.pay != null && x.pay >= price ? 'Yes' : 'No') + '</td></tr>'; }).join('') + '</tbody></table>' +
      '<p class="note"><strong>Assumed.</strong> Each household is counted at the bottom of its band. What a band can pay comes from the site’s ownership engine for a four-person household: HUD’s area median income, a 30-year loan, 10% down, 30% of income for the payment, taxes, insurance and mortgage insurance' +
        (rate ? ', at ' + (rate.rateAnnual * 100).toFixed(2) + '% (' + esc(rate.source) + ')' : '') + '. Renter counts are Census ACS 2020–2024. No sales pace or capture: the member for-sale study adds those.</p>' +
      '<p class="metric-source">' + Pl.srcLine([['Census ACS 2020–2024', Pl.SRC.acsGap], ['HUD FY2026 income limits', LINKS.il]]) + '</p>' +
      ownersPart() + helpPart(s) +
      T.rentOwn({ counts: 'buyers', id: 'fs-rent-own', other: { href: '#/market?g=' + encodeURIComponent(s.entry.geoid || ''), label: 'Rental market check' } });
  }
  // The limits of each figure on this page and what each does to the count (paul, 3 Dec 2026: "confirm that the census
  // count also doesn't go above 2m a home, determine other limits and clearly document those impacts"). The Census
  // home value tables stop at "$2,000,000 or more": the median is stored as 2,000,001 (js/hna/hna-utils.js
  // ACS_TOP_CODES) and B25075's top range is $2,000,000 or more.
  var ACS_TOP = 2000001;
  function limitsPart(s, r) {
    var m = r.homeM, z = m && /zillow/.test(m.source_id || ''), county = m && m.geography_level === 'county';
    var sold = salesOf(s);
    var here = sold ? 'The typical home value and the buyer count’s test price are the recorded sales median for ' + s.name + (sold.part ? ', ' + sold.part : '') + ' (' + '$' + num(sold.median) + ', ' + sold.window + '); ' + (m && /zillow/.test(m.source_id || '') ? 'Zillow’s' : 'the Census') + ' figure is shown beside it as another reading.' : !m ? 'No typical home value is published for ' + s.name + ', so the test price starts at what a household at 80% AMI can pay.'
      : (county ? s.countyName + '’s figure stands in for ' + s.name + ', which has none of its own. ' : '') +
        (z && /county-adjusted/.test(m.source_id) ? 'The typical home value here is the Census figure for ' + s.name + ', moved to today by ' + s.countyName + '’s Zillow trend, so it carries both sources’ limits.'
          : z ? 'The typical home value here is Zillow’s, for ' + (m.as_of || 'its latest month') + '.'
           : 'The typical home value here is the Census figure' + (m.value >= ACS_TOP ? ', which reads “$2,000,000 or more”: the true middle value is higher and the Census does not say by how much' : '') + '.');
    var li = function (t, b) { return '<li><strong>' + t + '</strong> ' + b + '</li>'; };
    return '<details class="review-rules fs-limits"><summary>What these figures can’t show, and how that moves the count</summary>' +
      '<p>' + esc(here) + ' A starting value that is too low makes more households look able to buy, and one too high makes fewer.</p><ul>' +
      li('Census home value (ACS 2020–2024).', 'Owners’ own estimate of what their home would sell for, averaged over five years of surveys, so it trails today’s prices. Its tables stop at “$2,000,000 or more”: in the priciest towns the middle value and the count of homes above any price over $2,000,000 cannot be read. In small towns the margin of error is wide. Used here only where there are no recorded sales and Zillow has no figure. Effect: in a rising market the value is low, so the count at that price is high.') +
      li('Zillow Home Value Index.', 'A modelled value for a typical home (the middle third of homes by value), smoothed and seasonally adjusted, for the latest month. It is not a sale price and covers about 290 Colorado towns. Used here only where there are no recorded sales. Effect: closer to today’s market than the Census figure, but it can run ahead of what homes actually sell for.') +
      li('Recorded sales (county assessors).', 'Actual sale prices from county records, the 24 months to each county’s latest recorded sale, homes only, with bulk sales left out; a median needs 20 sales. 16 counties so far. Most counties do not mark deed-restricted sales, each home counts only its last sale, and the homes that sold may not match the town’s homes as a whole. ' + (salesOf(s) ? 'Used here for the typical home value and the starting test price. Effect: it is what buyers paid, so it is the most direct test, but it trails the market by up to its window’s age.' : 'Not built for ' + esc(s.countyName) + ' yet, so the test price starts at the typical home value.')) +
      li('Owner homes within reach.', 'Counts owner-occupied homes by the Census value ranges, not homes for sale, with the same “$2,000,000 or more” top range.') +
      li('Renter households by income.', 'Census ACS 2020–2024 counts by band, set against HUD’s income for a household of four whatever its size, so a small household’s reach is overstated and a large one’s understated. Households above 100% AMI and current owners are left out.') +
      li('What a band can pay.', 'The ownership engine’s terms: a 30-year loan at the stated rate, 10% down, 30% of income for the payment, taxes, insurance and mortgage insurance. No other debts, HOA dues or credit score, all of which lower what a lender will approve.') +
      '</ul><p class="metric-source">' + Pl.srcLine([['Census ACS DP04 and B25075 (top range “$2,000,000 or more”)', LINKS.acsValue], ['Zillow Home Value Index', LINKS.zillow]]) + '</p></details>';
  }
  // Who is and isn't in the count (paul, 3 Dec 2026: "if there is any assumed current ownership how that plays into the
  // homes someone can afford"). Renters own no home, so the count assumes savings, not equity; owners are left out.
  function ownersPart() {
    return '<h3>Renters, not current owners</h3>' +
      '<p>The count assumes each renter household buys its first home with no home to sell: the 10% down comes from savings, and the price is set by what its income can carry. Households that already own are left out. An owner who sells brings that home’s equity as a bigger down payment, so can pay more than its income alone allows. Owners moving up are a separate market from first-time buyers, which is what this count measures.</p>';
  }
  // First-time buyer help from the program watchlist: CHFA's statewide down payment programs with a stated amount, and
  // the local providers whose area names this county (or that work statewide). Down payment help mostly stands in for
  // the savings the count assumes; it adds to the price only by its own amount, so the count does not include it.
  function helpPart(s) {
    var w = s.x && s.x.help;
    if (!w || !w.programs) return '';
    var dpa = w.programs.filter(function (p) { return p.status === 'active' && p.level === 'colorado' && /^(grant|dpa-loan)$/.test(p.kind) && p.benefit_amount; });
    var cty = String(s.countyName || '').replace(/ County$/, '');
    var local = (w.local_help || []).filter(function (h) { return (cty && new RegExp('\\b' + cty.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(h.area || '')) || /^Statewide$/.test(h.area || ''); });
    return '<h3>Help for first-time buyers</h3>' +
      '<p>Down payment help mostly replaces the savings this count assumes, so a renter household with little saved can still reach the price shown. It raises the price a household can pay only by the help’s own amount, so the count above does not include it. Most programs set their own income limits and need a participating lender and a homebuyer class.</p>' +
      (dpa.length ? '<ul class="fs-help">' + dpa.map(function (p) {
        return '<li><a href="' + esc(p.source_url) + '">' + esc(p.name) + '</a>: ' + esc(p.what_its_worth) + ' <span class="note">Checked ' + esc(p.last_verified) + '.</span></li>';
      }).join('') + '</ul>' : '') +
      (local.length ? '<p>Local help for ' + esc(s.countyName) + ': ' + local.map(function (h) { return '<a href="' + esc(h.url) + '">' + esc(h.name) + '</a>' + (h.phone ? ' (' + esc(h.phone) + ')' : ''); }).join('; ') + '.</p>' : '') +
      '<p class="note">Every program, with who it is for and how to start: <a href="#/assistance">Housing help</a>. From COHO’s homebuyer program watchlist, checked ' + esc(w.meta && w.meta.last_verified || '') + '.</p>';
  }
  // ---- Buyer market area (paul, 4 Dec 2026: "build a buyer market area"; spec https://claude.ai/artifact/5Dc1EzaUjLfz9iyEtUj6mL,
  // picks 6 Dec 2026: on the free page, owners as a separate move-up line). Whole census tracts, as the rental market
  // area uses: the town's tracts, the county, or the tracts picked on the Rental market check (tr= in the address).
  // Inside them it counts households who could buy at the test price (HUD CHAS 2019-2023 tract table, each income band
  // priced at its lower edge with the ownership engine, the same floor rule as the town count above) and the homes that
  // sold (county assessor records by tract, HA scripts/hna/build_assessor_sales.py). Renters are likely first-time
  // buyers; owners are possible move-up buyers; the two are never added. No pass or fail line: no CHFA or state
  // standard for for-sale capture exists.
  var AREA_FILES = { chas: 'data/market/chas_tract_co.json', sales: 'data/hna/assessor-sales-tracts.json', ptm: 'data/hna/place-tract-membership.json' };
  // CHAS bands by share of HUD area median family income, each priced at its lower edge. The lowest band's floor is
  // no income, so it is never counted.
  var CHAS_BANDS = [['lte30', 'Up to 30%', null], ['31to50', '31–50%', 0.3], ['51to80', '51–80%', 0.5], ['81to100', '81–100%', 0.8], ['100plus', 'Over 100%', 1.0]];
  // A tract counts as part of a town when at least 5% of the town lies in it, or at least half the tract lies in the
  // town, so slivers along a town line drop out. Whole tracts, so the area reaches past the town line.
  var TOWN_SHARE = 0.05, TRACT_SHARE = 0.5;
  function areaTracts(s, a, tr, f) {
    var g = String(s.entry.geoid || '');
    if (a === 'market' && tr.length) return { list: tr, what: 'the ' + tr.length + ' tracts picked on the Rental market check' };
    if (a === 'town' && !s.isCounty) {
      var p = f.ptm && f.ptm.places && f.ptm.places[g];
      var list = p ? (p.tracts || []).filter(function (t) { return t.share_of_place_area >= TOWN_SHARE || t.share_of_tract_area >= TRACT_SHARE; }).map(function (t) { return String(t.tract_geoid); }) : [];
      if (list.length) return { list: list, what: 'the ' + list.length + ' census tract' + (list.length === 1 ? '' : 's') + ' that cover ' + s.name };
    }
    var cty = String(s.fips || '');
    var all = (f.chas.records || []).filter(function (r) { return String(r.county_fips) === cty; }).map(function (r) { return String(r.tract_geoid); });
    return { list: all, what: 'all ' + all.length + ' census tracts in ' + s.countyName, county: true };
  }
  // Households in the tracts by band, for renters and owners separately.
  function areaHouseholds(list, chas) {
    var by = {}; (chas.records || []).forEach(function (r) { by[String(r.tract_geoid)] = r; });
    var out = { renter: {}, owner: {}, renterAll: 0, ownerAll: 0, found: 0 };
    CHAS_BANDS.forEach(function (b) { out.renter[b[0]] = 0; out.owner[b[0]] = 0; });
    list.forEach(function (g) {
      var r = by[g]; if (!r) return;
      out.found += 1;
      CHAS_BANDS.forEach(function (b) {
        out.renter[b[0]] += +((r.renter_hh_by_ami || {})[b[0]] || {}).total || 0;
        out.owner[b[0]] += +((r.owner_hh_by_ami || {})[b[0]] || {}).total || 0;
      });
      out.renterAll += +(r.summary || {}).total_renter_hh || 0;
      out.ownerAll += +(r.summary || {}).total_owner_hh || 0;
    });
    return out;
  }
  // Recorded sales in the tracts: all sales, and sales at or under the nearest price step at or below the test price.
  // Only tracts with 20 or more sales carry the steps (the file's own rule), so sales in smaller tracts are counted in
  // the total but not at the price, and the page says how many.
  function areaSales(list, sales, price) {
    var m = sales.meta || {}, edges = m.price_edges || [];
    var step = -1; edges.forEach(function (e, i) { if (e <= price) step = i; });
    var out = { n: 0, stepN: 0, stepTotal: 0, small: 0, smallTracts: 0, tracts: 0, edge: step > -1 ? edges[step] : null, cum: null, counties: {} };
    list.forEach(function (g) {
      var t = (sales.tracts || {})[g]; if (!t) return;
      out.tracts += 1; out.counties[t.county_fips] = true;
      var n = +(t.all || {}).n || 0; out.n += n;
      if (!t.at_or_under) { out.small += n; out.smallTracts += 1; return; }
      out.stepN += step > -1 ? t.at_or_under[step] : 0;
      out.stepTotal += t.at_or_under[t.at_or_under.length - 1];
      out.cum = out.cum || t.at_or_under.map(function () { return 0; });
      t.at_or_under.forEach(function (x, i) { out.cum[i] += x; });
    });
    // The middle sale, bounded from tract counts (no exact median from them). With an even count the median is the
    // average of two middle sales, so the range runs from the lower one's step to the upper one's (Codex P2 on HA #3267).
    if (out.cum && out.stepTotal >= (m.min_sales_for_median || 20)) {
      var T = out.stepTotal, at = function (r) { return out.cum.findIndex(function (x) { return x >= r; }); };
      var kLo = at(Math.floor((T + 1) / 2)), kHi = at(Math.floor(T / 2) + 1);
      if (kLo > -1 && kHi > -1) out.mid = [kLo > 0 ? edges[Math.min(kLo, edges.length) - 1] : 0, kHi < edges.length ? edges[kHi] : null];
    }
    return out;
  }
  // Years of sales, in months when under two years, so a small project does not read as "0 years".
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function monthOf(d) { var m = /^(\d{4})-(\d{2})/.exec(String(d || '')); return m ? MONTHS[+m[2] - 1] + ' ' + m[1] : String(d || ''); }
  function paceText(y) {
    var m = Math.round(y * 12);
    return y >= 2 ? String(Math.round(y * 10) / 10) + ' years' : m < 1 ? 'less than a month' : m + ' month' + (m === 1 ? '' : 's');
  }
  function areaPart(s, r, price, params) {
    var OF = global.OwnershipFinance;
    if (!OF || !r.ami) return '';
    var f = UI.load(AREA_FILES);
    var headH = '<h2 id="fs-area" data-fs-ami="' + esc(Math.round(r.ami)) + '">Buyers in a market area</h2>';
    if (f.error) return headH + '<p class="callout">' + esc(f.error) + '</p>';
    if (!f.data) return headH + '<p role="status" class="note">Loading the tract counts…</p>';
    var tr = String(params.get('tr') || '').split('.').filter(function (x) { return /^\d{9}$/.test(x); }).map(function (x) { return '08' + x; });
    var a = params.get('a');
    if (a !== 'market' && a !== 'county' && a !== 'town') a = tr.length ? 'market' : s.isCounty ? 'county' : 'town';
    if (a === 'market' && !tr.length) a = s.isCounty ? 'county' : 'town';
    var area = areaTracts(s, a, tr, f.data);
    if (area.county && a === 'town') a = 'county';
    var hh = areaHouseholds(area.list, f.data.chas);
    var bands = CHAS_BANDS.map(function (b) { var pay = b[2] == null ? null : OF.maxAffordablePrice(r.ami, b[2]); return { key: b[0], label: b[1], pay: pay, reach: pay != null && pay >= price, top: b[2] === 1.0 }; });
    var reachR = 0, reachO = 0;
    bands.forEach(function (b) { if (b.reach) { reachR += hh.renter[b.key]; reachO += hh.owner[b.key]; } });
    var sold = areaSales(area.list, f.data.sales, price), sm = f.data.sales.meta || {};
    var planned = Math.max(0, Math.min(5000, Math.round(+params.get('h') || 0)));
    var perYear = sold.edge != null ? sold.stepN / 2 : null;
    var share = function (n, d) { return d > 0 ? ' (' + Math.round(n / d * 100) + '% of ' + num(d) + ')' : ''; };
    var opt = function (v, label, ok) { return ok ? '<label class="rent-own-opt"><input type="radio" name="a" value="' + v + '"' + (a === v ? ' checked' : '') + '><span>' + esc(label) + '</span></label>' : ''; };
    var topNote = bands.some(function (b) { return b.top && b.reach; });
    // The over-100% band is priced at its 100% edge, so above what 100% of area income can pay it counts nobody, yet
    // some of those households could pay. Each count then reads "at least" and names them (audit CP-13, paul 17 Dec
    // 2026, decision 5: Salida at $704,551 read "0 of 2,215 owners could pay").
    var topB = bands.filter(function (b) { return b.top; })[0];
    var uncR = topB && !topB.reach ? hh.renter[topB.key] || 0 : 0, uncO = topB && !topB.reach ? hh.owner[topB.key] || 0 : 0;
    var atLeast = function (u) { return u > 0 ? '<span class="fs-buy-of">at least</span> ' : ''; };
    var uncText = function (u, who) { return u > 0 ? ' The ' + num(u) + ' ' + who + ' households earning over 100% of area median income are not counted: that band is priced at 100%, so some of them could pay it.' : ''; };
    // Every county the area reaches whose sales are not built yet, named with the file's own reason. Picked tracts can
    // span two counties, one built and one not, so each county is checked, not only the page's own (Codex P2 on HA #3267).
    var byCounty = {}; area.list.forEach(function (g) { var c = String(g).slice(0, 5); byCounty[c] = (byCounty[c] || 0) + 1; });
    var gapCounties = Object.keys(byCounty).filter(function (c) { return !(sm.windows || {})[c]; });
    var gapTracts = gapCounties.reduce(function (t, c) { return t + byCounty[c]; }, 0);
    var countyLabel = function (c) { if (c === String(s.fips || '')) return s.countyName; var e = Pl.entryFor(c), l = e && (e.label || e.name); return l ? (/ County$/.test(l) ? l : l + ' County') : 'county ' + c; };
    var notBuilt = gapCounties.map(function (c) {
      var full = countyLabel(c), cn = String(full).replace(/ County$/, ''), why = (sm.not_yet || {})[cn];
      return why ? cn + ': ' + why : 'No recorded sales are built for ' + full + ' yet.';
    });
    if (!sold.tracts && !notBuilt.length) notBuilt.push('No recorded sales fall in this area’s tracts.');
    var partial = sold.tracts > 0 && gapTracts > 0;
    var partText = partial ? ' These sales cover only part of this area: its ' + gapTracts + ' tract' + (gapTracts === 1 ? '' : 's') + ' in ' + gapCounties.map(countyLabel).join(' and ') + ' have no sales built (below).' : '';
    var win = Object.keys(sold.counties).map(function (c) { var w = (sm.windows || {})[c]; return w ? monthOf(w.start) + ' to ' + monthOf(w.end) : null; }).filter(Boolean);
    var winText = win.length ? (win.every(function (w) { return w === win[0]; }) ? win[0] : 'the 24 months to each county’s latest recorded sale') : '';
    return headH +
      '<p>The count above is for the town alone. A buyer market area counts whole census tracts, the way the Rental market check draws its area, and it adds homeowners who could move up and the homes that actually sold there.</p>' +
      '<form class="lv-form fs-area-form" data-fs-area="1" onsubmit="return false"><fieldset class="rent-own"><legend>Area</legend><div class="rent-own-opts">' +
        opt('town', 'Tracts that cover ' + s.name, !s.isCounty) + opt('county', 'All of ' + s.countyName, true) + opt('market', 'Tracts picked on the Rental market check', tr.length > 0) +
      '</div></fieldset>' +
      '<div class="fs-area-planned"><label for="fs-planned">Homes for sale planned (optional)</label><input id="fs-planned" name="h" type="number" inputmode="numeric" min="0" max="5000" step="1" value="' + (planned || '') + '" placeholder="for example 24"></div></form>' +
      '<p class="note">This area: ' + esc(area.what) + (hh.found < area.list.length ? ' (' + (area.list.length - hh.found) + ' with no household counts)' : '') + '. ' +
        (tr.length ? '' : 'To use the tracts you picked for a site, open the <a href="#/market?g=' + encodeURIComponent(s.entry.geoid) + '">Rental market check</a>, place the site, and follow its link back here. ') + '</p>' +
      '<div class="fs-area-figs">' +
        '<p class="metric-value">' + atLeast(uncR) + esc(num(reachR)) + '</p><p><strong>Renter households</strong> in this area could pay $' + esc(num(price)) + ' or more' + share(reachR, hh.renterAll) + ': likely first-time buyers.' + esc(uncText(uncR, 'renter')) + '</p>' +
        '<p class="metric-value">' + atLeast(uncO) + esc(num(reachO)) + '</p><p><strong>Owner households</strong> could pay it from income alone' + share(reachO, hh.ownerAll) + ': possible move-up buyers.' + esc(uncText(uncO, 'owner')) + ' Counted separately, never added to renters; an owner who sells also brings equity, so can often pay more.</p>' +
        (sold.tracts ? '<p class="metric-value">' + esc(num(sold.n)) + '</p><p><strong>Homes sold</strong> in this area' + (winText ? ', ' + esc(winText) : '') + (sold.mid ? '. The middle sale was between $' + esc(num(sold.mid[0])) + ' and ' + (sold.mid[1] ? '$' + esc(num(sold.mid[1])) : 'more') : '') + '.' + esc(partText) + '</p>' +
          (sold.edge != null ? '<p class="metric-value">' + esc(num(perYear)) + '</p><p><strong>Homes sold a year</strong> at or under $' + esc(num(sold.edge)) + (sold.edge !== price ? ' (the nearest price step at or below your test price)' : '') + '.' + (sold.small ? ' Leaves out ' + esc(num(sold.small)) + ' sales in ' + sold.smallTracts + ' tract' + (sold.smallTracts === 1 ? '' : 's') + ' with fewer than 20 sales, which the file does not split by price.' : '') + '</p>' : '<p class="note">Your test price is under the lowest price step ($' + esc(num((sm.price_edges || [])[0])) + '), so no sales count is shown at it.</p>') : '') +
      '</div>' +
      (notBuilt.length ? '<p class="note">' + esc(notBuilt.join(' ')) + (partial ? ' So the sales, the sales a year and the pace count only the rest of this area, while the households count all of it.' : ' So this area shows households but no sales.') + '</p>' : '') +
      (planned ? '<h3>Against ' + esc(num(planned)) + ' homes planned</h3><ul>' +
        '<li>Buyer capture: ' + (reachR > 0 ? (uncR > 0 ? 'at most ' : '') + esc(String(Math.round(planned / reachR * 1000) / 10)) + '% of the renter households who could buy would have to buy here' + (uncR > 0 ? ', since the ' + esc(num(uncR)) + ' earning over 100% of area median income are not counted' : '') + '.'
          : uncR > 0 ? 'not worked out: none of the counted renter households can pay the test price, and the ' + esc(num(uncR)) + ' earning over 100% of area median income are not counted.' : 'no renter household here can pay the test price.') + '</li>' +
        (perYear ? '<li>Pace: the homes planned equal ' + esc(paceText(planned / perYear)) + ' of the area’s sales at or under $' + esc(num(sold.edge)) + (partial ? ', counting only the tracts with sales built' : '') + '.</li>' : '') +
        '</ul><p class="note">No pass or fail line: no CHFA or state standard for for-sale capture exists. The full for-sale market study (members) adds absorption and resale.</p>' : '') +
      '<div class="table-scroll" tabindex="0" role="region" aria-label="Households in this area by income band"><table class="data-table fs-buy-table"><caption>Households by income band (% of area median), and the least each band can pay</caption><thead><tr><th scope="col">Band</th><th scope="col" class="num">Renters</th><th scope="col" class="num">Owners</th><th scope="col" class="num">Can pay</th></tr></thead><tbody>' +
        bands.map(function (b) { return '<tr><td>' + esc(b.label) + '</td><td class="num">' + esc(num(hh.renter[b.key])) + '</td><td class="num">' + esc(num(hh.owner[b.key])) + '</td><td class="num">' + (b.pay == null ? '—' : '$' + esc(num(b.pay)) + (b.top ? '+' : '')) + '<br><span class="note">' + (b.reach ? 'reaches it' : 'short') + '</span></td></tr>'; }).join('') + '</tbody></table></div>' +
      '<p class="note"><strong>Assumed.</strong> Each band is counted at its lower edge with the same ownership engine and terms as the town count above, for a four-person household at HUD’s area median income' + (topNote ? '. The over-100% band is priced at 100% (shown with a +), so it is a floor: in resort counties most buyers sit there' : '') + '. CHAS is HUD’s 2019–2023 tract table, older than the Census 2020–2024 figures above, so the two counts differ in area, years and bands. Most county records do not mark deed-restricted sales, so the sales mix restricted and market homes; each home counts only its last sale.</p>' +
      '<p class="metric-source">' + Pl.srcLine([['HUD CHAS 2019–2023, tract table', 'https://www.huduser.gov/portal/datasets/cp.html'], ['County assessor records, built ' + String(sm.built || '').slice(0, 10), LIVE + 'methods.html'], ['HUD FY2026 income limits', LINKS.il]]) + '</p>';
  }
  // The area pick and the homes planned go in the address, so a shared link opens the same area.
  document.addEventListener('change', function (ev) {
    var form = ev.target.form;
    if (!form || !form.dataset || !form.dataset.fsArea) return;
    var keep = new URLSearchParams((location.hash.split('?')[1]) || '');
    var a = form.querySelector('input[name="a"]:checked'), h = Math.max(0, Math.min(5000, Math.round(+form.h.value) || 0));
    if (a) keep.set('a', a.value);
    if (h) keep.set('h', h); else keep.delete('h');
    history.replaceState(null, '', '#/for-sale?' + keep.toString());
    var id = ev.target.id || null;
    Shell.render();
    var again = id ? document.getElementById(id) : document.querySelector('.fs-area-form input[name="a"]:checked');
    if (again) again.focus();
  });
  document.addEventListener('change', function (ev) {
    var form = ev.target.form;
    if (!form || !form.dataset || !form.dataset.fsBuy) return;
    var v = Math.max(50000, Math.min(2000000, Math.round(+form.p.value) || 0));
    var keep = new URLSearchParams((location.hash.split('?')[1]) || '');
    keep.set('p', v);
    history.replaceState(null, '', '#/for-sale?' + keep.toString());
    Shell.render();
    var again = document.getElementById('fs-price'); if (again) again.focus();
  });

  function forSale(params) {
    var g = params.get('g');
    if (!g) return picker('for-sale', 'Buyer market check', 'What households at each income can pay for a home, against what homes cost, and how shared-equity resale formulas play out. Free.', params.get('q'), 'deal', '', freeStep('#/for-sale'));
    var s = gather(g, 'Buyer market check');
    if (s.html) return s.html;
    var V = global.LabViz, OF = global.OwnershipFinance, OR = global.OwnershipResale;
    if (!OF || !OR) return T.head({ kind: 'tool', crumbs: T.trail('deal', 'Buyer market check'), title: 'Buyer market check' }) + '<p class="callout">The site’s ownership engines did not load.</p>';
    var r = reachPart(s), ami = r.ami, home = r.home, homeM = r.homeM, at80 = r.at80, reach = r.fig;
    var sold = salesOf(s);

    // 3.3: the most a shared-equity home can resell for, year by year, under each formula, from the engine.
    var doc = s.x.resale, conv = OR.conventionList(doc).filter(function (k) { return k.type !== 'recapture'; });
    var input = function (years) {
      var mv = OR.scenarioMarketValue(at80, years, MARKET_RATE);
      return { purchasePrice: at80, holdingPeriodYears: years, unrestrictedMarketValue: mv, marketAppreciation: mv == null ? null : mv - at80, ami4Person: ami, targetAmiPct: 0.80, maxAffordablePrice: OF.maxAffordablePrice };
    };
    var COLORS = [V.COLORS.homes, V.COLORS.blue, V.COLORS.purple];
    var years = []; for (var y = 0; y <= YEARS; y++) years.push(y);
    var series = [{ label: 'Market sale, 3% a year', color: V.COLORS.households, points: years.map(function (y) { return [y, OR.scenarioMarketValue(at80, y, MARKET_RATE)]; }) }]
      .concat(conv.map(function (k, i) { return { label: k.label, color: COLORS[i % COLORS.length], dash: i > 0, points: years.map(function (y) { return [y, OR.evaluateConvention(k, input(y)).maxResalePrice]; }) }; }));
    var lines = at80 ? V.multiLine({
      title: 'What a shared-equity home can resell for, by years owned', scope: '',
      series: series, ref: { y: at80, label: 'Affordable at 80% AMI today' }, xUnit: 'years',
      answer: 'A home bought for $' + num(at80) + ', the most an 80% AMI household can pay here, resells for $' + num(series[0].points[YEARS][1]) + ' on the open market after ' + YEARS + ' years at 3% a year. The resale formulas cap it lower, at $' +
        num(Math.min.apply(null, series.slice(1).map(function (x) { return x.points[YEARS][1]; }))) + ' to $' + num(Math.max.apply(null, series.slice(1).map(function (x) { return x.points[YEARS][1]; }))) + '.',
      note: 'Market growth of 3% a year is the site’s moderate scenario. Recapture is left out: the home sells at market and public money is repaid from the owner’s gain. The shared-appreciation line leaves selling costs out; the next buyer pays them too. Screening only; the deed restriction or ground lease decides the real terms.',
      source: Pl.srcLine([['COHO resale conventions, verified ' + ((doc.meta && doc.meta.last_verified) || ''), LIVE + 'for-sale-market-study.html']])
    }) : '';

    // 3.4: each formula as input, rule and result at 10 years.
    var cards = at80 ? '<div class="resale-cards">' + OR.conventionList(doc).map(function (k) {
      var r = OR.evaluateConvention(k, input(10));
      return '<article class="resale-card"><h3>' + esc(k.label) + '</h3>' +
        '<p><span class="rc-k">Input</span> Bought for $' + num(at80) + '</p>' +
        '<p><span class="rc-k">Rule</span> ' + esc(r.calculationBasis || k.objective || '') + '</p>' +
        '<p><span class="rc-k">After 10 years</span> <strong>' + (r.maxResalePrice != null ? '$' + num(r.maxResalePrice) : 'Not available') + '</strong></p>' +
        '<p class="rc-keep ' + (r.preservesAffordability ? 'rc-yes' : r.preservesAffordability === false ? 'rc-no' : '') + '">' + esc(r.preservationLabel) + '</p>' +
        (k.source_url ? '<p class="note"><a href="' + esc(k.source_url) + '">' + esc(k.source_program || 'Source') + '</a></p>' : '') + '</article>';
    }).join('') + '</div>' : '';

    var facts = [
      // The typical home value is the median recorded sale where there is one (r.recorded); the digest's Zillow or Census
      // figure then follows as a second reading, so neither figure is lost.
      sold ? { value: '$' + num(sold.median), label: 'Typical home value, the median recorded sale' + (s.isCounty ? '' : ', ' + s.name + (sold.part ? ' (' + sold.part + ')' : '')) + ', ' + num(sold.n) + ' ' + sold.what + ' sales, ' + sold.window, source: sold.source, href: sold.url || LINKS.acsValue }
        : { value: home != null ? '$' + num(home) : '—', label: 'Typical home value' + (s.isCounty ? '' : ', ' + s.name), source: homeM && /zillow/.test(homeM.source_id) ? 'Zillow ZHVI' : 'Census ACS', href: homeM && /zillow/.test(homeM.source_id) ? LINKS.zillow : LINKS.acsValue },
      sold && homeM ? { value: '$' + num(homeM.value), label: (/zillow/.test(homeM.source_id) ? 'Zillow’s typical value' : 'Census median value') + (s.isCounty ? '' : ', ' + s.name) + ', another reading', source: /zillow/.test(homeM.source_id) ? 'Zillow ZHVI' : 'Census ACS', href: /zillow/.test(homeM.source_id) ? LINKS.zillow : LINKS.acsValue } : null,
      { value: at80 != null ? '$' + num(at80) : '—', label: 'Most a household at 80% AMI can pay', source: 'COHO ownership engine', href: LIVE + 'methods.html' },
      { value: pct(val(s.c, 'pct_owner_stock_affordable_100ami')) || '—', label: 'Owner homes valued within reach at 100% AMI', source: 'Census ACS B25075', href: LINKS.acsValue },
      { value: pct(val(s.c, 'pct_owner_burdened_30plus')) || '—', label: 'Owners paying over 30% of income', source: 'HUD CHAS', href: 'https://www.huduser.gov/portal/datasets/cp.html' }
    ];
    var rec = val(s.c, 'ownership_need_recommendation');
    return T.head({
      kind: 'tool', crumbs: T.trail('deal', 'Buyer market check', [{ label: 'Market check', href: '#/for-sale' }]), title: 'Buyer market check: ' + s.entry.label, step: freeStep('#/for-sale', g),
      other: { href: '#/market?g=' + encodeURIComponent(g), label: 'Renting? Rental market check', kind: 'rent' },
      // The answer as the page's first big line, the same sentence as the chart under it (whole-site review 23 Dec 2026).
      lead: home == null ? null : { html: r.short.length === r.bands.length ? 'Even a household at 120% AMI falls <em>$' + num(home - r.bands[3][1]) + '</em> short of the typical home.'
          : r.short.length ? 'Households up to ' + esc(r.short[r.short.length - 1][0]) + ' fall short of the typical home; at 80% AMI the gap is <em>$' + num(home - at80) + '</em>.'
          : 'A household at 60% AMI can afford the typical home.',
        src: esc('Typical home: ' + r.homeSrc[0] + '. What each income can pay: HUD FY2026 income limits, four-person household, through the site’s ownership engine.') },
      answer: 'Who can buy here, how far each income falls short of the typical home, and how deed-restricted resale formulas keep homes affordable.',
      meta: '<span class="scope-tag">Free screen, not a for-sale study</span>' + (rec ? ' The HNA reads this place as: ' + esc(rec) + '.' : ''),
      facts: facts.filter(Boolean)
    }) +
      '<h2>Who the homes are priced for</h2>' + (reach || '<p class="note">No home value or income limit is published for this place.</p>') +
      (function () { var price = (function () { var v = +params.get('p'); return v >= 50000 && v <= 2000000 ? Math.round(v) : (sold ? sold.median : home || at80 || 300000); })();
        return buyerPart(s, r, price, sold) + areaPart(s, r, price, params); })() +
      limitsPart(s, r) +
      '<h2>What happens when an owner sells</h2>' + lines +
      '<h2>The resale formulas, side by side</h2>' + cards +
      '<p class="note">' + esc(OR.SCREENING_CAVEAT) + '</p>' +
      '<div class="callout">This is the free Buyer market check. The full for-sale market study (members) goes further for one project: land structures, resale settlements, effective demand and capture.</div>' +
      T.next('Next', [{ href: '#/report?g=' + encodeURIComponent(g), label: 'Free report for ' + s.name }, { href: LIVE + 'for-sale-market-study.html' + (/^\d{5,7}$/.test(String(g)) ? '?geoid=' + encodeURIComponent(g) : ''), label: 'Full for-sale market study (members) ↗', secondary: true }, { href: '#/market?g=' + encodeURIComponent(g), label: 'Market check here', secondary: true }, { href: '#/assistance', label: 'Help for homebuyers', secondary: true }]);
  }

  // ---- Site and market area, for a project (walkthrough, 14 Nov 2026) ---------------------------
  // A project's "Site" and "Need and market: market area" steps had nothing that could fill them. Here the reader
  // places a site (an address, through the same free geocoders as the Data map) and picks the market area: the
  // whole county, or the census tracts whose centre lies within 2, 5 or 10 miles of the site. Whole tracts, as
  // CHFA asks; the radius only picks which tracts, and the page says it is a screening stand-in, not the drawn
  // primary market area. "Use in project" stores the site and the tract list with the chosen project. No figure
  // is worked out here: the project pages recount renters from the tract list with the site's own engine.
  // Address: #/market?g=<geoid>&site=<lat>,<lon>&sl=<label>&ss=<census|osm>&sc=<county>&r=<0|2|5|10>&p=<project>&s=<scenario>&back=<hash>
  // sc is the county the site stands in. A town can span counties (Aurora: Adams, Arapahoe, Douglas), and the page's
  // place gives only the town's main county, so the whole-county area and the saved site take the site's own county.
  var CENTROIDS = { cent: 'data/market/tract_centroids_co.json' };
  var RADII = [0, 2, 5, 10];
  // r: 0 (the county), 2, 5 or 10 miles, or 't' (the tracts suggested round the site, as set on the map above).
  function radiusOf(params, site) {
    if (params.get('r') === 't' && site && global.LabTractCapture) return 't';
    return RADII.indexOf(+params.get('r')) > -1 ? +params.get('r') : (site ? 5 : 0);
  }
  var P = global.LabProjects;
  function mp() { return new URLSearchParams((location.hash.split('?')[1]) || ''); }
  function siteOf(params) {
    var m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(params.get('site') || '');
    if (!m) return null;
    var lat = +m[1], lon = +m[2];
    if (!(lat >= 36.9 && lat <= 41.1 && lon >= -109.1 && lon <= -102)) return null;
    return { lat: lat, lon: lon, label: params.get('sl') || (lat.toFixed(5) + ', ' + lon.toFixed(5)), source: params.get('ss') === 'osm' ? 'openstreetmap' : params.get('ss') === 'census' ? 'census-geocoder' : params.get('ss') === 'device' ? 'device-location' : 'map' };
  }
  // A town picked with no site (paul, 10 Dec 2026: "shouldn't the subcounty level show that jurisdiction's
  // evaluation?"): the check runs the suggested market area from the town's center, the Census Gazetteer point in
  // data/co-place-centroids.json, tagged "Town center", with the county's figures kept for comparison. For what the
  // page shows only: siteOf() stays the picked site, so a project never saves the town center as its site.
  var PLACE_CENTRES = { cen: 'data/co-place-centroids.json' };
  function centreOf(g) {
    if (!/^08\d{5}$/.test(String(g || '')) || !UI || !UI.load) return null;
    var c = UI.load(PLACE_CENTRES), p = c.data && c.data.cen && c.data.cen.byGeoid && c.data.cen.byGeoid[g];
    if (!p || p.lat == null || p.lng == null) return null;
    var lat = +(+p.lat).toFixed(5), lon = +(+p.lng).toFixed(5);
    if (!(lat >= 36.9 && lat <= 41.1 && lon >= -109.1 && lon <= -102)) return null;
    var name = String(p.name || '').replace(/\s(city and county|city|town|CDP)$/, '');
    return { lat: lat, lon: lon, label: name, source: 'centre', centre: true };
  }
  function shownSite(params) { return siteOf(params) || centreOf(params.get('g')); }
  // The market area a project saves: the tracts round the shown site (the town center included, Codex on HA #3344:
  // "Use these tracts" saved the whole county), a radius only round a real site. The saved site stays siteOf().
  // With no choice in the address, the area the page's capture rate is on (the suggested tracts, or the ones picked
  // or drawn), with or without a site (paul, 27 Dec 2026, "build the handoff fixes": the county and a 5-mile circle
  // were the defaults, so a project saved other tracts than the page had counted). The circles and the county stay.
  function areaRadius(params, site, areaSite) {
    var r = params.get('r');
    if ((r === 't' || r == null || r === '') && areaSite && global.LabTractCapture) return 't';
    return r === 't' && areaSite ? radiusOf(params, areaSite) : radiusOf(params, site);
  }
  // The site's own county ({ fips, name }), or the page's county when there is no site or the address names none.
  function siteCounty(params, s) {
    var sc = params.get('sc');
    if (!siteOf(params) || !/^08\d{3}$/.test(sc || '') || sc === s.fips) return { fips: s.fips, name: s.countyName };
    var c = Pl.countyFacts(sc, s.d);
    return c && c.county ? { fips: sc, name: c.county.county_name } : { fips: s.fips, name: s.countyName };
  }
  function miles(a, b) {
    var R = 3958.8, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  // The market area as stored: which tracts, how they were picked, in plain words.
  // county: the site's own county (siteCounty); the page's county when left out.
  function areaFor(s, site, radius, cent, county) {
    if (radius === 't') {
      var TC = global.LabTractCapture, edited = TC ? TC.parseList(mp().get('tr')) : [];
      var picked = TC ? TC.current(site, edited) : null, pa = TC && TC.pickedArea ? TC.pickedArea(site) : null;
      // The best fit for CHFA (paul, 18 Nov 2026) is the default pick: named as such, with the rule's area. Where the
      // best fit is the local market area itself, it keeps the local area's wording; the saved comparison names it.
      if (pa && pa.best && pa.id !== 'suggested' && !edited.length) return { tracts: pa.list.slice(), radiusMiles: null, method: 'best-fit:' + pa.method, areaLabel: 'Census tracts: best fit for CHFA (' + pa.label + ')', pending: false };
      if (pa && pa.id !== 'map' && pa.id !== 'suggested') return { tracts: pa.list.slice(), radiusMiles: null, method: 'compared-area:' + pa.method, areaLabel: 'Census tracts: ' + pa.label + ', picked from the comparison', pending: false };
      return { tracts: (picked || []).slice().sort(), radiusMiles: null, method: edited.length ? 'suggested-tracts-edited' : 'suggested-tracts',
        areaLabel: (edited.length ? 'Census tracts round the ' : 'Census tracts suggested round the ') + (site && site.centre ? 'town’s center' : 'site') + (edited.length ? ', as set on the map' : ''), pending: !picked };
    }
    var cf = county ? county.fips : s.fips, cn = county ? county.name : s.countyName;
    var inCounty = Object.keys(s.x.demand.tracts || {}).filter(function (g) { return g.slice(0, 5) === cf; }).sort();
    if (!site || !radius) return { tracts: inCounty, radiusMiles: null, method: 'county', areaLabel: 'All of ' + cn };
    var tracts = (cent.tracts || []).filter(function (t) { return t.lat != null && t.lon != null && miles(site, t) <= radius; }).map(function (t) { return t.geoid; }).sort();
    return { tracts: tracts, radiusMiles: radius, method: 'tract-centroid-radius', areaLabel: 'Census tracts whose centre is within ' + radius + ' miles of the site' };
  }
  function useHref(site, o) {
    o = o || {};
    var q = new URLSearchParams();
    q.set('g', o.g || '');
    if (site && site.lat != null && site.lon != null) {
      q.set('site', (+site.lat).toFixed(5) + ',' + (+site.lon).toFixed(5));
      if (site.label) q.set('sl', site.label);
      if (/^08\d{3}$/.test(site.countyFips || '')) q.set('sc', site.countyFips);
    }
    if (o.radius) q.set('r', o.radius);
    if (o.project) q.set('p', o.project);
    if (o.scenario) q.set('s', o.scenario);
    if (o.back) q.set('back', o.back);
    q.set('at', 'mk-use');
    return '#/market?' + q.toString();
  }
  // ---- A site's head: its own market area first (paul, 15 Nov 2026) ------------------------------------------
  // The title names the site, not the town; the line under it the town and county it stands in. The four figures are
  // the ones the market-area box below draws (LabTractCapture.now), filled in when it has counted, so the head and
  // the box can never disagree. The county's capture rate stands beside the site's, for comparison.
  // Shares as each part of the page writes them: the market-area box one decimal always (tract-capture.js), the
  // county capture rate as its own section does (capturePart).
  function shareBox(x) { return x == null || !isFinite(x) ? '—' : (Math.round(x * 1000) / 10).toFixed(1) + '%'; }
  function shareCounty(x) { return (Math.round(x * 1000) / 10).toFixed(1).replace(/\.0$/, '') + '%'; }
  // paul 31 Dec 2026 ("do all recommended items", release register P-3d): under 50 renter households who qualify, HUD's
  // sample is too small for a precise rate. The count stays, labelled; a rate over 100% is shown as "over 100%" (boxes)
  // or "more homes than renters who qualify" (sentences). 50 is the same cut as the HNA low-count rule (places.js
  // MIN_RENTERS; digest meta min_renters, HA #3574). Nothing is counted differently.
  var MIN_QUALIFIED = 50;
  function thinQ(q) { return typeof q === 'number' && isFinite(q) && q < MIN_QUALIFIED; }
  function overQ(cap, q) { return thinQ(q) && cap != null && isFinite(cap) && cap > 1; }
  function boxQ(cap, q) { return overQ(cap, q) ? 'Over 100%' : shareBox(cap); }
  // A two-count range: the low rate goes with the larger count, the high rate with the smaller one.
  function rangeQ(lo, hi, qBig, qSmall, f) {
    f = f || shareBox;
    if (overQ(lo, qBig)) return f === shareBox ? 'Over 100%' : 'more than 100%';
    return f(lo) + (f === shareBox ? '–' : ' to ') + (overQ(hi, qSmall) ? (f === shareBox ? 'over 100%' : 'more than 100%') : f(hi));
  }
  function thinWords(q) { return 'HUD\u2019s sample here is small: about ' + num(q) + ' renter household' + (q === 1 ? '' : 's') + ' qualify, and the true count could be several times that.'; }
  // The US Census Geocoder answers in capitals ("544 ROOD AVE"); a title reads them as words ("544 Rood Ave"), with
  // compass points as written (N, SW) and ordinals in lower case (5th).
  function tidy(text) {
    if (/[a-z]/.test(text)) return text;
    return text.toLowerCase().replace(/\b([a-z])([a-z]*)\b/g, function (w, a, b) {
      return /^(n|s|e|w|ne|nw|se|sw|co|us|sh|cr)$/.test(w) ? w.toUpperCase() : a.toUpperCase() + b;
    });
  }
  // How exact the site's point is (an address, the street only, a map click, the device), beside the site line.
  function siteTag(params, site) {
    var G = global.CohoGeocode;
    if (!site || !G || !G.precisionTag) return '';
    var ss = params.get('ss');
    return G.precisionTag(G.precision(ss, site.label), ss);
  }
  function centreTag() {
    var G = global.CohoGeocode;
    return G && G.precisionTag ? G.precisionTag('centre', 'centre') : '';
  }
  function bareLabel(t) { return global.CohoGeocode && global.CohoGeocode.bare ? global.CohoGeocode.bare(t) : t; }
  function siteTitle(site) {
    var first = tidy(String(site.label || '').split(',')[0].trim());
    return first && !/^-?\d+(\.\d+)?$/.test(first) ? first : 'a site at ' + site.lat.toFixed(5) + ', ' + site.lon.toFixed(5);
  }
  function siteWhere(site, s, county) {
    var town = String(s.entry.geoid).length === 7 ? s.entry.label : null;
    return 'In ' + (town ? town + ', ' : '') + county.name + '.';
  }
  function areaScope(now, centre) {
    var n = now && now.tracts, round = centre ? 'the town’s center' : 'the site';
    if (!n) return 'Figures at the top are for the census tracts COHO suggests round ' + round + ', as soon as they are worked out (map below).';
    if (now.label) return 'Figures at the top are for ' + now.label + ': ' + n + (n === 1 ? ' whole census tract' : ' whole census tracts') + ' (compared below).';
    return 'Figures at the top are for ' + (now.edited ? 'your market area: ' : centre ? 'the suggested market area round the town’s center: ' : 'the site’s suggested market area: ') + n + (n === 1 ? ' whole census tract' : ' whole census tracts') + ' round it (map below).';
  }
  // The project form further down, with everything in the address kept (the market area as set on the map too).
  function useHere(params) { var q = new URLSearchParams(params); q.set('at', 'mk-use'); return '#/market?' + q.toString(); }
  function siteFacts(site, units, tier, cap, county, older, mix) {
    var key = global.LabTractCapture.keyOf(site);
    var li = function (k, label, source) {
      // A rate tile carries a bar, 0 to 100%, with CHFA's 85% line on penetration (redesign, 22 Dec 2026): the phone's
      // first picture on this page. Filled with the figure (fillSiteFacts).
      // The capture bar also carries a lighter band for the range when two income counts disagree (fillSiteFacts).
      var bar = k === 'capture' || k === 'pen' ? '<span class="fact-bar" aria-hidden="true" data-mk-bar="' + k + '"><i></i>' + (k === 'capture' ? '<b hidden></b>' : '') + (k === 'pen' ? '<u style="left:85%"></u>' : '') + '</span>' : '';
      return '<li><span class="fact-value" data-mk-area="' + k + '">…</span>' + bar + '<span class="fact-label" data-mk-area-label="' + k + '">' + esc(label) + '</span><span class="fact-source" data-mk-area-src="' + k + '">' + esc(source) + '</span></li>';
    };
    var spread = mix ? mixSpreadWords(mix) : null;
    return '<ul class="fact-strip mk-site-facts" data-mk-area-for="' + esc(key) + '" data-units="' + units + '" data-tier="' + tier + '"' + (mix ? ' data-mix="' + esc(spread) + '"' : '') +
      ' data-county-cap="' + esc(cap.capture != null ? (overQ(cap.capture, cap.qualified) ? 'over 100%' : shareCounty(cap.capture)) : '') + '" data-county="' + esc(county.name) + '">' +
      li('qualified', mix ? 'Renter households who qualify at any of ' + spread + ', market area' : (older ? 'Older-adult renter households (62+) who qualify' : 'Renter households who qualify') + ' for a ' + tier + '% AMI home, market area', older ? 'HUD CHAS, Census ACS PUMS, CHFA older-adult rules' : 'Census ACS 2020–2024, CHFA rules') +
      li('capture', mix ? 'Capture rate, ' + num(units) + ' homes spread over ' + spread : 'Capture rate, ' + num(units) + (older ? ' older-adult' : '') + ' homes at ' + tier + '% AMI', 'COHO capture engine') +
      li('existing', 'Tax credit homes in the market area', 'HUD tax credit property list') +
      li('pen', older ? 'Penetration: shown for family projects only' : 'Penetration, all tax credit homes (CHFA line: 85%)', 'COHO capture engine') + '</ul>' +
      // The mix level by level, each level's homes over the renters who qualify at it (paul, 27 Dec 2026); filled by fillSiteFacts.
      (mix ? '<div class="mk-mix" data-mk-mix hidden></div>' : '') +
      // Why the rate is a range, when HUD's and the Census's income counts disagree (paul, 27 Dec 2026); filled by fillSiteFacts.
      '<p class="note mk-range-why" data-mk-range-why hidden></p>' +
      // Need-vs-market audit F17 (paul card 20 Dec 2026): what the rate leaves out, and that it is not the place's need.
      '<p class="note mk-not-counted">Not in this rate: in-commuters (the readings below add a quarter), renters priced out of nearby towns, and growth after 2026; CHFA counts those only where comparable properties show them. This is demand for one project today, not the place\u2019s 10-year housing need.</p>';
  }
  // The page top's answer: how much of the renters who qualify one project would need (the capture rate).
  function countyLead(cap, units, tier, s) {
    var thinTail = cap && thinQ(cap.qualified) ? ' HUD\u2019s sample here is small.' : '';
    return cap && cap.capture != null && overQ(cap.capture, cap.qualified) ? esc(num(units)) + ' homes are <em>more than</em> the ' + esc(num(cap.qualified)) + ' renter households in ' + esc(s.countyName) + ' who qualify for a ' + esc(tier) + '% AMI home.' + thinTail
      : cap && cap.capture != null ? esc(num(units)) + ' homes would need <em>' + esc(shareCounty(cap.capture)) + '</em> of the ' + esc(num(cap.qualified)) + ' renter households in ' + esc(s.countyName) + ' who qualify for a ' + esc(tier) + '% AMI home.' + thinTail
      : cap && cap.reason ? 'No capture rate yet: ' + esc(cap.reason) + '.' : 'No capture rate here: no renter household qualifies under CHFA’s rules.';
  }
  function countyLeadSrc(s) { return 'Capture rate across the whole county. COHO capture engine, Census ACS 2020–2024, CHFA rules.'; }
  function fillSiteFacts() {
    var TC = global.LabTractCapture, ul = document.querySelector && document.querySelector('[data-mk-area-for]');
    if (!TC || !ul) return;
    var site = shownSite(mp());
    if (!site || TC.keyOf(site) !== ul.getAttribute('data-mk-area-for')) return;
    var now = TC.now(site);
    if (!now) return;
    var m = now.m, rg = m && m.capture != null ? now.range : null, mx = ul.getAttribute('data-mix') ? now.mix : null, set = function (k, v, label) {
      var e = ul.querySelector('[data-mk-area="' + k + '"]'); if (e) e.textContent = v;
      var l = label && ul.querySelector('[data-mk-area-label="' + k + '"]'); if (l) l.textContent = label;
    };
    var cc = ul.getAttribute('data-county-cap'), tier = ul.getAttribute('data-tier'), units = +ul.getAttribute('data-units');
    var rgBig = rg ? Math.max(rg.hud.q, rg.census.q) : null, rgSmall = rg ? Math.min(rg.hud.q, rg.census.q) : null;
    var mxBig = mx ? (mx.capRange && mx.census ? Math.max(mx.q, mx.census.q) : mx.q) : null, mxSmall = mx ? (mx.capRange && mx.census ? Math.min(mx.q, mx.census.q) : mx.q) : null;
    var isThin = mx ? thinQ(mxSmall) : rg ? thinQ(rgSmall) : m ? thinQ(m.qualified) : false;
    var thinArea = isThin ? ' HUD\u2019s sample here is small.' : '';
    var mq = mx && mx.capRange && mx.census ? num(Math.min(mx.q, mx.census.q)) + '–' + num(Math.max(mx.q, mx.census.q)) : mx ? num(mx.q) : null;
    set('qualified', mx ? mq : m ? (rg ? num(Math.min(rg.hud.q, rg.census.q)) + '–' + num(Math.max(rg.hud.q, rg.census.q)) : num(m.qualified)) : '—');
    // Renters are counted as of 2026 when the estimate loaded (site/tract-capture.js), so the source says so.
    var src = ul.querySelector('[data-mk-area-src="qualified"]');
    if (src) src.textContent = now.older ? 'HUD CHAS, Census ACS PUMS, CHFA older-adult rules' + (now.est26 ? ', grown to 2026 (estimate)' : '')
      : ((mx ? mx.capRange : rg) ? 'HUD CHAS 2019–2023 and Census renter incomes; ' : '') + (now.est26 ? 'Census ACS 2020–2024 grown to 2026 (estimate), CHFA rules' : 'Census ACS 2020–2024, CHFA rules');
    // Need-vs-market audit F17 (paul card 20 Dec 2026): the all-levels rate beside the one-level rate, on the first screen.
    // Codex on HA #3443: the CHFA all-levels rate is a different count (adds the comparable homes, counts renters at
    // every level up to the top one), so it is named as CHFA's and given its own homes and renters, never as a lower
    // rate for the same renters.
    var all = now.all ? 'CHFA’s all-levels rate: ' + shareBox(now.all.rate) + ', ' + num(now.all.homes) + ' homes (this project plus ' +
      num(now.all.existing) + ' comparable) over ' + num(now.all.qualified) + ' renters who qualify at any level to ' + now.all.top + '% AMI' : null;
    var spread = ul.getAttribute('data-mix'), one = rg ? rangeQ(rg.capLo, rg.capHi, rgBig, rgSmall) : m && m.capture != null ? boxQ(m.capture, m.qualified) : 'no capture rate (no renter household qualifies at that level)';
    if (mx) set('capture', mx.capRange ? rangeQ(mx.capRange[0], mx.capRange[1], mxBig, mxSmall) : boxQ(mx.capture, mx.q), 'Capture rate, ' + num(units) + ' homes over renters who qualify at any of ' + spread +
      (mx.capRange ? ', by HUD’s and the Census’s income counts' : '') + '. If all ' + num(units) + ' were at ' + tier + '% AMI: ' + one +
      (mx.help && mx.help.capture != null ? '. With rental help on ' + num(mx.help.homes) + ' of the homes (COHO’s assumption, below): ' + shareBox(mx.help.capture) : ''));
    else set('capture', m && m.capture != null ? (rg ? rangeQ(rg.capLo, rg.capHi, rgBig, rgSmall) : boxQ(m.capture, m.qualified)) : '—', 'Capture rate, ' + num(units) + ' homes over renters who qualify at ' + tier + '% AMI' + (rg ? ', by the Census’s and HUD’s income counts' : '') +
      (cc ? ' (' + ul.getAttribute('data-county') + ': ' + cc + ')' : '') + (all ? '. ' + all : ''));
    set('existing', m ? num(m.existing) : '—', 'Tax credit homes in the market area' + (m ? ', ' + num(m.projects) + (m.projects === 1 ? ' property' : ' properties') : ''));
    set('pen', m && m.pen != null ? shareBox(m.pen) : '—');
    var pct = function (x) { return x != null && isFinite(x) ? Math.max(0, Math.min(100, x * 100)) : 0; };
    var capLo = mx ? (mx.capRange ? mx.capRange[0] : mx.capture) : rg ? rg.capLo : m && m.capture, capBand = mx ? mx.capRange : rg ? [rg.capLo, rg.capHi] : null;
    [['capture', capLo], ['pen', m && m.pen]].forEach(function (b) {
      var e = ul.querySelector('[data-mk-bar="' + b[0] + '"] i');
      if (e) e.style.width = b[1] != null && isFinite(b[1]) ? pct(b[1]).toFixed(1) + '%' : '0';
    });
    var band = ul.querySelector('[data-mk-bar="capture"] b');
    if (band) { band.hidden = !capBand; if (capBand) { band.style.left = pct(capBand[0]).toFixed(1) + '%'; band.style.width = Math.max(0, pct(capBand[1]) - pct(capBand[0])).toFixed(1) + '%'; } }
    // The mix level by level: each level's homes over the renters who qualify at that level (HUD's count; a range where
    // the Census's count is more than 10 points away).
    var mixEl = document.querySelector('[data-mk-mix]');
    if (mixEl) {
      mixEl.hidden = !mx;
      mixEl.innerHTML = mx ? '<p class="mk-mix-h">Capture rate at each level</p><ul class="mk-mix-rows">' + mx.rows.map(function (r) {
        var lo = r.capRange ? r.capRange[0] : r.capture, hi = r.capRange ? r.capRange[1] : null;
        return '<li><span class="mk-mix-lv">' + r.tier + '% AMI</span><span class="fact-bar" aria-hidden="true"><i style="width:' + pct(lo).toFixed(1) + '%"></i>' + (hi != null ? '<b style="left:' + pct(lo).toFixed(1) + '%;width:' + Math.max(0, pct(hi) - pct(lo)).toFixed(1) + '%"></b>' : '') + '</span>' +
          '<span class="mk-mix-v">' + (hi != null ? rangeQ(lo, hi, r.q, r.q) : r.capture != null ? boxQ(r.capture, r.q) : '—') + '</span><span class="mk-mix-n">' + num(r.homes) + (r.homes === 1 ? ' home' : ' homes') + ' ÷ ' + (r.q != null ? num(r.q) : '—') + ' who qualify</span></li>';
      }).join('') + (mx.commuters && mx.commuters.capture != null ? '<li class="mk-mix-ic"><span class="mk-mix-lv">With in-commuters</span><span class="fact-bar" aria-hidden="true"><i style="width:' + pct(mx.commuters.capture).toFixed(1) + '%"></i></span><span class="mk-mix-v">' + shareBox(mx.commuters.capture) + '</span><span class="mk-mix-n">' + num(units) + ' homes ÷ (' + num(mx.q) + ' + ' + num(mx.commuters.households) + ' workers’ households who could move in)</span></li>' : '') +
        '</ul><p class="fact-source">' + (mx.commuters && mx.commuters.capture != null ? 'With in-commuters: a quarter of those who work in the market area and live 15+ miles away or in another state, as households at these pay levels (LEHD LODES 2024)' + (mx.commuters.partial ? ', counted only to ' + mx.commuters.edge + '% AMI, since the pay data cannot split the band above it' : '') + '; tenure unknown, and CHFA counts them only where comparable properties show them. ' : '') + 'That level’s homes over the renter households in the market area who qualify at it. HUD CHAS 2019–2023' + (mx.ranged ? ' and Census renter incomes' : '') + ', CHFA 2026 limits, COHO capture engine.</p>' : '';
    }
    var why = document.querySelector('[data-mk-range-why]'), whyText = mx && mx.why ? mx.why : rg ? rg.why : '';
    if (why) { why.hidden = !whyText; why.textContent = whyText; }
    var sc = document.querySelector('[data-mk-area-scope]'); if (sc) sc.textContent = areaScope(now, !!site.centre);
    var ld = document.querySelector('[data-mk-lead]'), ls = document.querySelector('[data-mk-lead-src]');
    // The headline follows the market area as it is now, also when it has no rate (Codex on HA #3463: an area with no
    // qualifying renters, or with every tract taken out, kept the last area's figure).
    if (ld) {
      var areaWords = (now.label || 'the market area') + ', ' + num(now.tracts || 0) + (now.tracts === 1 ? ' census tract' : ' census tracts');
      if (mx) {
        // A mix leads with its own rate, then its tightest level, then every home at the top level as one scenario.
        // A level whose count is a measured zero cannot fill its homes from this area: it is named first, as the tightest
        // (Codex on HA #3504); a count that is missing (null) is left out, never read as zero.
        var tight = mx.rows.filter(function (r) { return r.capture != null; }).sort(function (x, y) { return y.capture - x.capture; })[0];
        var none = mx.rows.filter(function (r) { return r.q === 0 && r.homes > 0; }), noneHomes = none.reduce(function (n, r) { return n + r.homes; }, 0);
        var noneLv = none.map(function (r) { return r.tier + '%'; }), noneWords = noneLv.length > 1 ? noneLv.slice(0, -1).join(', ') + ' and ' + noneLv[noneLv.length - 1] : noneLv[0];
        ld.innerHTML = esc(num(units)) + ' homes spread over ' + esc(spread) + ' would need <em>' + esc(mx.capRange ? rangeQ(mx.capRange[0], mx.capRange[1], mxBig, mxSmall, shareCounty) : overQ(mx.capture, mx.q) ? 'more than 100%' : shareCounty(mx.capture)) + '</em> of the ' + esc(mq) + ' renter households who qualify at any of those levels' +
          (none.length ? '; no renter household in the market area qualifies at ' + esc(noneWords) + ' AMI, so ' + esc(num(noneHomes)) + ' of the homes have no renters there to draw on'
            : tight && mx.rows.length > 1 ? '; the tightest level, ' + esc(tight.tier) + '% AMI, would need ' + esc(overQ(tight.capture, tight.q) ? 'more homes than the renters who qualify there' : shareCounty(tight.capture)) : '') + '. All ' + esc(num(units)) + ' at ' + esc(tier) + '% AMI ' + (m && m.capture != null ? 'would need ' + esc(rg ? rangeQ(rg.capLo, rg.capHi, rgBig, rgSmall, shareCounty) : overQ(m.capture, m.qualified) ? 'more than 100%' : shareCounty(m.capture))
            : 'would have no capture rate: no renter household in the market area qualifies at that level') + '.' + thinArea;
        if (ls) ls.textContent = 'Capture rate for the mix (' + mx.rows.map(function (r) { return num(r.homes) + ' at ' + r.tier + '%'; }).join(', ') + ' AMI) across ' + areaWords + '. COHO capture engine, HUD CHAS 2019–2023' + (mx.ranged || rg ? ' and Census renter incomes' : '') + ', Census ACS 2020–2024' + (now.est26 ? ' grown to 2026' : '') + ', CHFA rules.';
      } else if (m && m.capture != null) {
        // Two income counts that disagree by more than 10 points: the headline is the range, with each count named.
        ld.innerHTML = (rg ? esc(num(units)) + ' homes would need <em>' + esc(rangeQ(rg.capLo, rg.capHi, rgBig, rgSmall, shareCounty)) + '</em> of the renter households who qualify for a ' + esc(tier) + '% AMI home: ' +
            esc(num(rg.census.q)) + ' by the Census’s count of renter incomes, ' + esc(num(rg.hud.q)) + ' by HUD’s.'
          : overQ(m.capture, m.qualified) ? esc(num(units)) + ' homes are <em>more than</em> the ' + esc(num(m.qualified)) + ' renter households who qualify for a ' + esc(tier) + '% AMI home.'
          : esc(num(units)) + ' homes would need <em>' + esc(shareCounty(m.capture)) + '</em> of the ' + esc(num(m.qualified)) + ' renter households who qualify for a ' + esc(tier) + '% AMI home.') + thinArea;
        if (ls) ls.textContent = 'Capture rate at ' + tier + '% AMI across ' + areaWords + '. COHO capture engine, ' + (rg ? 'HUD CHAS 2019–2023 and Census renter incomes, ' : '') + 'Census ACS 2020–2024' + (now.est26 ? ' grown to 2026' : '') + ', CHFA rules.';
      } else {
        // An unmeasured count (the older-adult file still loading or failed) keeps its own reason, as the market area
        // section does (site/tract-capture.js drawHead); "no household qualifies" is only for a measured zero (Codex on HA #3463).
        var why = m && m.reason ? String(m.reason) : '';
        ld.textContent = !now.tracts ? 'No capture rate yet: the market area has no census tracts in it.'
          : why ? 'No capture rate yet: ' + why + '.' : 'No capture rate here: no renter household in the market area qualifies under CHFA’s rules.';
        if (ls) ls.textContent = !now.tracts ? 'Put tracts back on the map below to see the rate.' : 'Across ' + areaWords + '. COHO capture engine, Census ACS 2020–2024, CHFA rules.';
      }
    }
  }
  document.addEventListener('tc:drawn', fillSiteFacts);

  // Who the homes are for (pop=older: CHFA's older-adult rules, paul approved 18 Nov 2026); family by default.
  function popOf(params) { return params.get('pop') === 'older' ? 'older' : 'family'; }
  // Suggested market area round the site, with a tap map and capture as tracts go in or out (site/tract-capture.js).
  var TCF = global.LabTractCapture ? global.LabTractCapture.FILES : {};
  function tractSection(params, s, g) {
    var TC = global.LabTractCapture;
    if (!TC) return '';
    var site = shownSite(params);
    var head = '<h2 id="mk-tracts">Suggested market area</h2>';
    if (!site) return head + '<p>Place a site and COHO suggests the census tracts for its market area, says why for each, and shows how the capture rate moves as you add or drop them.</p>' +
      (global.LabPickSite ? '<div class="actions mk-pick"><button type="button" class="button-link" data-mk-pick="locate">Use my location</button>' +
        '<button type="button" class="button-link secondary" data-mk-pick="map">Pick on the map</button></div>' : '<p><a href="#mk-use">Place the site below</a>.</p>');
    var pj = projectOf(params), units = pj.units, tier = pj.tier, mix = pj.mix;
    return head + '<p>Whole census tracts round ' + (site.centre ? 'the center of ' + esc(s.entry.label) + ' (no site picked; distances are from the town’s center)' : esc(site.label)) + ', each with the reason it is in or out. Tap a tract to see what it does to the capture rate; the project is ' + num(units) + ' homes ' + (mix ? 'spread ' + mixLevels(mix).map(function (t) { return num(mix[t]) + ' at ' + t + '%'; }).join(', ') + ' AMI' : 'at ' + tier + '% AMI') + ', as set under Capture rate.</p>' +
      TC.section({ s: s, site: site, units: units, tier: tier, mix: mix, edited: TC.parseList(params.get('tr')), help: pj.help, ta: params.get('ta'), pop: popOf(params), mig: popOf(params) === 'older' ? Math.max(0, Math.min(50, Math.round(+params.get('im')) || 0)) : 0 });
  }
  // The site box: an address (US Census Geocoder, then OpenStreetMap), where you are, or a tap on a map. start: the
  // Market check's first screen, where it is the first way in rather than an option under a place.
  function siteFormHtml(g, site, start) {
    return '<form class="stack' + (start ? ' search mk-start' : '') + '" data-mk-site="' + esc(g) + '" autocomplete="off">' +
      '<label for="mk-site-q">' + (start ? 'A town, county or site address' : 'Site address') + '</label>' +
      '<div class="dm-search-row"><input id="mk-site-q" name="mkq" type="search"' + (start ? ' data-place-picker="Pick a place"' : ' data-geo-suggest') + ' value="' + esc(site ? site.label : '') + '" placeholder="' + (start ? 'e.g. Fruita, Mesa County or 250 N 5th St, Grand Junction' : 'e.g. 250 N 5th St, Grand Junction') + '" aria-describedby="mk-site-help"><button type="submit">' + (start ? 'Check' : 'Find') + '</button></div>' +
      // Or where you are, or a tap on a map (LabPickSite): the county and town are worked out in the browser.
      // The start screen keeps to one box and one button; where you are and a tap on the map wait on the result page's
      // site box, a step later.
      (global.LabPickSite && !start ? '<div class="actions mk-pick"><button type="button" class="button-link secondary" data-mk-pick="locate">Use my location</button>' +
        '<button type="button" class="button-link secondary" data-mk-pick="map">Pick on the map</button></div>' : '') +
      '<p class="note" id="mk-site-help">' + (start ? '' : 'Optional. ') + 'Addresses go to the free <a href="https://geocoding.geo.census.gov/geocoder/" rel="noopener">US Census Geocoder</a> when you press ' + (start ? 'Check' : 'Find') + ', and to <a href="https://nominatim.openstreetmap.org/" rel="noopener">OpenStreetMap</a> if Census has no match.' + (start ? ' The town and county are worked out in your browser.' : '') + '</p>' +
      '<p class="mk-site-status note" aria-live="polite">' + (site ? 'Site: ' + esc(bareLabel(site.label)) + ' (' + site.lat.toFixed(5) + ', ' + site.lon.toFixed(5) + ').' + siteTag(mp(), site) : '') + '</p></form>';
  }
  function useSection(params, s, g) {
    var site = siteOf(params), areaSite = shownSite(params), r = areaRadius(params, site, areaSite), county = siteCounty(params, s);
    var done = params.get('added');
    var head = '<h2 id="mk-use">Use a site and market area in a project</h2>';
    if (done) {
      var dp = P && P.get(params.get('p'));
      return head + '<div class="callout" role="status"><p><strong>Added to ' + esc(dp ? dp.name : 'the project') + '.</strong> ' + esc(done) + '</p>' +
        '<div class="actions">' + (dp ? '<a class="button-link" href="#/project/' + esc(dp.projectId) + '">Open the project</a>' : '') + '</div></div>';
    }
    var cent = areaSite && r ? UI.load(CENTROIDS) : { data: { cent: {} } };
    var area = cent.data ? areaFor(s, areaSite, r, cent.data.cent, county) : null;
    var siteForm = siteFormHtml(g, site, false);
    var radios = '<fieldset><legend>Market area</legend>' + RADII.map(function (m) {
      var dis = m && !site;
      return '<label><input type="radio" name="mk-r" value="' + m + '"' + (m === r ? ' checked' : '') + (dis ? ' disabled' : '') + '> ' +
        (m ? 'Census tracts whose centre is within ' + m + ' miles of the site' + (dis ? ' (find a site first)' : '') : 'All of ' + esc(county.name)) + '</label>';
    }).join('') + (areaSite && global.LabTractCapture ? '<label><input type="radio" name="mk-r" value="t"' + (r === 't' ? ' checked' : '') + '> The market area picked above (the suggested tracts' + (site ? '' : ' round the town’s center') + ' unless you pick or draw another)' +
      (area && area.tracts.length ? ' (<span data-tc-count>' + area.tracts.length + '</span>)' : ' (<span data-tc-count>working them out</span>)') + '</label>' : '') + '</fieldset>';
    var areaNote = !area ? (cent.error ? '<p class="callout">' + esc(cent.error) + '</p>' : '<p class="note" role="status">Loading the census tract centres…</p>')
      : '<p class="note">' + esc(area.areaLabel) + ': ' + num(area.tracts.length) + (area.tracts.length === 1 ? ' whole census tract.' : ' whole census tracts.') +
        (area.method === 'county' ? '' : /^(suggested|compared)/.test(area.method) ? ' Why each tract is in is listed under Suggested market area above. COHO\u2019s screening rules, not CHFA\u2019s: a CHFA market study draws the area and justifies its edge.' : ' A tract counts when its centre (Census TIGER 2020) is inside the radius. This is a screening stand-in: a CHFA market study draws the area from whole tracts and justifies its edge.') + '</p>';
    var mine = P ? P.list() : [];
    var want = params.get('p') && params.get('s') ? params.get('p') + '|' + params.get('s') : null;
    var here = s.entry.label;
    // Each project and scenario, with its place said plainly; "Scenario A" only when a project has more than one.
    // A new project is always offered (paul, 26 Nov 2026: "this should allow a new project").
    var picked = false;
    var rows = mine.map(function (p) {
      var full = P.get(p.projectId);
      if (!full) return '';
      var many = full.scenarios.length > 1;
      return full.scenarios.map(function (sc) {
        var v = p.projectId + '|' + sc.scenarioId, j = p.jurisdiction;
        if (v === want) picked = true;
        var place = !j ? 'No place yet, so it takes ' + esc(here)
          : 'Place: ' + esc(j.name) + (String(j.geoid) === String(g) ? '' : '. Its place will not change');
        return '<label><input type="radio" name="target" required value="' + esc(v) + '"' + (v === want ? ' checked' : '') + '> <span>' + esc(p.name) + (many ? ' · ' + esc(sc.name) : '') +
          ' <span class="note" style="display:block">' + place + '</span></span></label>';
      }).join('');
    }).join('');
    // A name no project here has yet, so two projects are not told apart only by their place.
    var taken = mine.map(function (p) { return String(p.name).toLowerCase(); });
    var suggest = site && site.label ? site.label : here + ' site', tryName = suggest;
    for (var k = 2; taken.indexOf(tryName.toLowerCase()) > -1; k++) tryName = suggest + ' ' + k;
    suggest = tryName;
    var choose = !P ? ''
      : '<form class="stack" data-mk-use="' + esc(g) + '"><fieldset><legend>Add to which project?</legend>' + rows +
      '<label><input type="radio" name="target" required value="new"' + (picked ? '' : ' checked') + '> <span>A new project' +
      ' <span class="note" style="display:block">Place: ' + esc(here) + '</span></span></label>' +
      '<label class="mk-new-name" style="flex-direction:column;align-items:stretch;gap:.25rem">Name of the new project <input type="text" name="newName" maxlength="80" value="' + esc(suggest) + '"></label></fieldset>' +
      '<p class="note">What is stored: ' + (site ? 'the site’s address and coordinates, and ' : '') + 'the list of census tracts in the market area, and for the area picked above, the homes and AMI levels you set and the capture rates as shown here. A new project, or one with no place yet, takes ' + esc(here) + ' as its place.</p>' +
      '<button type="submit"' + (area && (area.tracts.length || area.pending) ? '' : ' disabled') + '>Save to a project</button></form>';
    return head + '<p>Place the site and pick the market area, then add both to a project. Its Site and market area steps then show them.</p>' + siteForm + '<form data-mk-radius="' + esc(g) + '">' + radios + '</form>' + areaNote + choose;
  }
  function setParams(change) {
    var q = mp();
    Object.keys(change).forEach(function (k) { if (change[k] == null || change[k] === '') q.delete(k); else q.set(k, change[k]); });
    history.replaceState(null, '', '#/market?' + q.toString());
    Shell.render();
  }
  document.addEventListener('submit', function (ev) {
    var form = ev.target;
    if (form.dataset && form.dataset.mkSite != null) {
      ev.preventDefault();
      var text = form.mkq.value.trim(), key = form.dataset.mkSite;
      // The status line of the box on screen now: the page redraws when the places data arrives.
      var live = function () { return document.body.contains(form) ? form : document.querySelector('form[data-mk-site="' + key + '"]') || form; };
      var say = function (t) { var el = live().querySelector('.mk-site-status'); if (el) el.textContent = t; };
      if (!text) { setParams({ site: null, sl: null, ss: null, sc: null, r: null }); return; }
      // A name is matched against the town and county lists, and the county list comes with the places data: wait for
      // it (a few seconds at most) so "Hinsdale County" is never sent to the address services (tool check, 8 Dec 2026).
      // Not P: a var P here would shadow the project store (LabProjects) for the whole handler, and "Add to project"
      // below would fail (found 10 Dec 2026).
      var PL = global.LabPlaces, ps = PL && key === '' && !/\d/.test(text) ? PL.data() : null;
      if (ps && !ps.data && !ps.error && (form._waited || 0) < 60) {
        form._waited = (form._waited || 0) + 1; say('Finding ' + text + '\u2026');
        setTimeout(function () { var f = live(); f._waited = form._waited; if (f.mkq) f.mkq.value = text; f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); }, 100);
        return;
      }
      form._waited = 0;
      form = live();
      // The start box takes a place name too: a name with no digits that matches Colorado places opens the place (one
      // match, or an exact name), or lists the matches; anything else is looked up as an address.
      if (form.dataset.mkSite === '' && !/\d/.test(text)) {
        var hits = placeHits(text);
        var exact = hits.filter(function (e) { return String(e.label).toLowerCase() === text.toLowerCase(); })[0];
        if (exact || hits.length === 1) { location.hash = '#/market?g=' + encodeURIComponent((exact || hits[0]).geoid); return; }
        if (hits.length) {
          var st = form.querySelector('.mk-site-status');
          if (st) st.innerHTML = 'Which one? <ul class="route-list">' + hits.map(function (e) { return '<li><a href="#/market?g=' + esc(e.geoid) + '">' + esc(e.label) + '</a></li>'; }).join('') + '</ul>';
          return;
        }
      }
      if (!global.CohoGeocode) { say('The address lookup is not available on this page.'); return; }
      say('Looking up the address…');
      global.CohoGeocode.find(text).then(function (hit) {
        if (!hit) { say(global.CohoGeocode.miss('type just the town or county name instead')); return; }
        if (!(hit.lat >= 36.9 && hit.lat <= 41.1 && hit.lon >= -109.1 && hit.lon <= -102)) { say('That address is outside Colorado.'); return; }
        // The page's place follows the address, as it does for a site picked on the map, so "Use in project" never
        // saves a site under another town's or county's name, and the whole-county area is the site's own county.
        if (!global.LabPickSite) { say('The address could not be placed in a Colorado jurisdiction on this page.'); return; }
        global.LabPickSite.describe(hit.lat, hit.lon, 0, hit.source || 'address').then(function (d) {
          // Just over the state line (inside the rough box above): the page and its place stay as they were.
          if (!d || d.outside || !(d.placeGeoid || d.countyFips)) { say('That address is outside Colorado. COHO covers Colorado only.'); return; }
          var q = mp();
          setParams({ q: null, g: d.placeGeoid || d.countyFips, site: hit.lat.toFixed(5) + ',' + hit.lon.toFixed(5), sl: hit.label || text, ss: hit.source || null, sc: d.countyFips || null, r: q.get('r') && q.get('r') !== '0' ? q.get('r') : '5', added: null });
        }, function () { say('That address could not be placed in a Colorado jurisdiction. Check the street name and town.'); });
      }, function () { say('The address lookup did not answer. Try again in a moment.'); });
      return;
    }
    if (!form.dataset || form.dataset.mkUse == null) return;
    ev.preventDefault();
    var params = mp(), g = form.dataset.mkUse, s = gather(g, 'Rental market check');
    if (s.html) return;
    var site = siteOf(params), areaSite = shownSite(params), r = areaRadius(params, site, areaSite), county = siteCounty(params, s);
    var cent = areaSite && r ? UI.load(CENTROIDS) : { data: { cent: {} } };
    if (!cent.data) return;
    var area = areaFor(s, areaSite, r, cent.data.cent, county);
    var target = String(new FormData(form).get('target') || '').split('|');
    if (r === 't' && global.LabTractCapture.needsReason && global.LabTractCapture.needsReason(areaSite)) {
      var why = form.querySelector('[data-mk-wait]') || form.appendChild(Object.assign(document.createElement('p'), { className: 'note' }));
      why.setAttribute('data-mk-wait', ''); why.setAttribute('role', 'status');
      why.textContent = 'You picked an area other than the local or regional one. Say why under Compare market areas, then add it.';
      return;
    }
    if ((target[0] !== 'new' && target.length !== 2) || !target[0] || !area.tracts.length) {
      var st = form.querySelector('[data-mk-wait]') || form.appendChild(Object.assign(document.createElement('p'), { className: 'note' }));
      st.setAttribute('data-mk-wait', ''); st.setAttribute('role', 'status');
      st.textContent = area.pending ? 'Still working out the suggested tracts. Try again in a moment.' : 'Pick a project and a market area first.';
      return;
    }
    var pid, sid, p;
    if (target[0] === 'new') {
      var nm = String(new FormData(form).get('newName') || '').trim();
      if (!nm) {
        var nn = form.querySelector('[data-mk-wait]') || form.appendChild(Object.assign(document.createElement('p'), { className: 'note' }));
        nn.setAttribute('data-mk-wait', ''); nn.setAttribute('role', 'status');
        nn.textContent = 'Give the new project a name.';
        return;
      }
      p = P.create({ name: nm, kind: 'development', jurisdiction: { geoid: g, name: s.entry.label } });
      pid = p.projectId; sid = p.scenarios[0].scenarioId;
    } else { pid = target[0]; sid = target[1]; p = P.get(pid); }
    if (!p) return;
    var route = '#/market?' + params.toString();
    if (!p.jurisdiction) P.setJurisdiction(pid, { geoid: g, name: s.entry.label });
    // The place step reads its own record; a scenario without one takes this page's place, as "Use in project" stores it.
    var hasPlace = P.get(pid).attachments.some(function (a) { return a.scenarioId === sid && a.kind === 'place-reference' && a.state !== 'replaced'; });
    if (!hasPlace && P.get(pid).jurisdiction && P.get(pid).jurisdiction.geoid === String(g)) {
      P.attach(pid, sid, { kind: 'place-reference', label: s.entry.label, snapshot: { geoid: String(g), name: s.entry.label, href: s.entry.href || null }, origin: { route: route } });
    }
    var placeGeoid = String(g).length === 7 ? String(g) : null;
    if (site) {
      var sc = P.get(pid).scenarios.filter(function (x) { return x.scenarioId === sid; })[0];
      var had = sc && sc.siteId ? P.get(pid).sites.filter(function (x) { return x.siteId === sc.siteId; })[0] : null;
      if (!had || had.lat !== site.lat || had.lng !== site.lon) P.setSite(pid, sid, { label: site.label, lat: site.lat, lng: site.lon });
      P.attach(pid, sid, { kind: 'site-reference', label: 'Site: ' + site.label,
        snapshot: { lat: site.lat, lon: site.lon, label: site.label, countyFips: county.fips, placeGeoid: placeGeoid, source: site.source },
        origin: { route: route } });
    }
    // The suggested tracts keep each tract's reason and the rules, so a later page reads them without new math.
    // A radius or the county is a screening stand-in and says so.
    var rec = /^(suggested|compared|best-fit)/.test(area.method) && global.LabTractCapture ? global.LabTractCapture.record(areaSite, global.LabTractCapture.parseList(params.get('tr'))) : null;
    P.attach(pid, sid, { kind: 'market-snapshot', label: area.areaLabel + ' (' + area.tracts.length + (area.tracts.length === 1 ? ' tract)' : ' tracts)'),
      snapshot: { tracts: area.tracts, site: site ? { lat: site.lat, lon: site.lon, label: site.label } : null, countyFips: county.fips, areaLabel: area.areaLabel,
        // No site picked: the tracts were suggested round the town's center, kept here so the area can be redrawn.
        townCentre: !site && areaSite && areaSite.centre ? { lat: areaSite.lat, lon: areaSite.lon, placeGeoid: String(g) } : null,
        radiusMiles: area.radiusMiles, method: area.method,
        boundary: /^(suggested|compared|best-fit)/.test(area.method) ? 'tract-picker' : 'buffer', screeningOnly: !/^(suggested|compared|best-fit)/.test(area.method),
        screeningNote: /^(suggested|compared)/.test(area.method) ? 'Whole census tracts, each with a reason. COHO screening rules, not a CHFA market area until an analyst draws it.' : 'Screening only, not a CHFA market area',
        tractReasons: rec ? rec.tracts : null, rules: rec ? rec.rules : null, comparison: rec ? rec.comparison : null,
        // The project the check ran on and its capture figures as the page showed them (null for a circle or the county,
        // or when the figures on show are for other tracts), with the place they were saved for.
        shown: rec ? rec.shown : null, savedForGeoid: String(g), savedForName: s.entry.label,
        // Who the homes are for and any in-migration factor, inside the snapshot the project keeps (Codex, HA #2948).
        population: rec ? rec.population : null,
        tractSource: area.method === 'county' ? 'data/market/chfa_renter_demand_co.json' : /^(suggested|compared|best-fit)/.test(area.method) ? [TCF.cent, TCF.geom, TCF.od, TCF.barriers, TCF.drive, TCF.bands, TCF.schools, TCF.movers].filter(Boolean) : CENTROIDS.cent },
      sourceDates: rec ? rec.sourceDates : { tractCentroids: cent.data.cent && cent.data.cent.meta ? (cent.data.cent.meta.generated || null) : null },
      methodVersions: rec ? { suggestion: 'site/tract-capture.js rules of 18 Nov 2026', capture: rec.population && rec.population.kind === 'older-adult' ? 'CHFA older-adult rate with comparable age-restricted tax credit homes (site/tract-capture.js, 18 Nov 2026)' : 'CHFA rate with comparable family tax credit homes (site/tract-capture.js, 18 Nov 2026)', renters: 'PMAMarketScoring.chfaQualifiedRenters', crossings: 'PMABarriers.proposeTractExclusions' } : null,
      origin: { route: route } });
    var back = params.get('back');
    if (back && /^#\//.test(back)) { location.hash = back; return; }
    setParams({ added: (site ? 'Site: ' + site.label + '. ' : '') + 'Market area: ' + area.areaLabel + ', ' + area.tracts.length + ' tracts.', p: pid, s: sid });
  });
  // "Use my location" / "Pick on the map": the site, its county or town as the page's place, and the radius picked.
  // The full Market Analysis opens on the site and runs its market area analysis on the tracts picked here (paul,
  // 17 Nov 2026: the site "should [transfer] and run the pma"). The link takes the market area as it is when followed,
  // since a map edit or a pick in the comparison changes it without drawing the page again: tr= (tract numbers without
  // the leading 08) and tl= (the area's name), read there by js/components/ma-site-link.js.
  function maWithArea(a) {
    var TC = global.LabTractCapture, href = a.getAttribute('href') || '';
    if (!TC || !TC.pickedArea || !/deal-market-analysis\.html\?/.test(href) || !/[?&]site=/.test(href)) return;
    var i = href.indexOf('?'), q = new URLSearchParams(href.slice(i + 1)), site = siteOf(q);
    var pa = site ? TC.pickedArea(site) : null;
    if (!pa || !pa.list || !pa.list.length) return;
    q.set('tr', pa.list.map(function (g) { return String(g).replace(/^08/, ''); }).join('.'));
    q.set('tl', pa.label);
    a.setAttribute('href', href.slice(0, i + 1) + q.toString());
  }
  // The Rental market check's "For-sale and ownership here" link carries the same tracts (tr=), so the Buyer market
  // check's market area opens on them.
  function saleWithArea(a) {
    var TC = global.LabTractCapture, href = a.getAttribute('href') || '', site = siteOf(mp());
    if (!TC || !TC.pickedArea || !site || !/^#\/for-sale\?/.test(href)) return;
    var pa = TC.pickedArea(site);
    if (!pa || !pa.list || !pa.list.length) return;
    var q = new URLSearchParams(href.split('?')[1]);
    q.set('tr', pa.list.map(function (g) { return String(g).replace(/^08/, ''); }).join('.'));
    q.set('a', 'market');
    a.setAttribute('href', '#/for-sale?' + q.toString());
  }
  ['pointerdown', 'focusin', 'click'].forEach(function (type) {
    document.addEventListener(type, function (ev) {
      var a = ev.target && ev.target.closest && ev.target.closest('a[href*="deal-market-analysis.html"]');
      if (a) maWithArea(a);
      var f = ev.target && ev.target.closest && /^#\/market/.test(location.hash) && ev.target.closest('a[href^="#/for-sale?"]');
      if (f) saleWithArea(f);
    }, true);
  });
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-mk-pick]');
    if (!b || !global.LabPickSite) return;
    ev.preventDefault();
    var q = mp(), r = RADII.indexOf(+q.get('r')) > -1 && +q.get('r') ? +q.get('r') : 5;
    global.LabPickSite.open(function (hit) {
      if (!hit) return;
      setParams({ q: null, g: hit.placeGeoid || hit.countyFips, site: hit.lat.toFixed(5) + ',' + hit.lon.toFixed(5), sl: hit.label,
        ss: hit.source === 'device' ? 'device' : 'map', sc: hit.countyFips || null, r: hit.radiusMiles || 0, added: null, at: 'mk-use' });
    }, { mode: b.getAttribute('data-mk-pick'), radius: r });
  });
  document.addEventListener('change', function (ev) {
    var form = ev.target.form;
    if (!form || !form.dataset || form.dataset.mkRadius == null || ev.target.name !== 'mk-r') return;
    setParams({ r: ev.target.value, added: null });
  });

  Shell.views.market = market;
  Shell.views['for-sale'] = forSale;
  global.LabMarket = { EXTRA: EXTRA, LINKS: LINKS, salesOf: salesOf, market: market, forSale: forSale, BANDS: BANDS, gather: gather, picker: picker, metric: metric, shortName: shortName, rentPart: rentPart, supplyPart: supplyPart, reachPart: reachPart, capturePart: capturePart, PEN_TIERS: PEN_TIERS, useHref: useHref, areaFor: areaFor, siteOf: siteOf,
    // pickSite(callback, { mode, radius }): the site picker (site/pick-site.js), for any page that wants a site.
    pickSite: function (cb, o) { return global.LabPickSite ? global.LabPickSite.open(cb, o) : cb(null); } };
})(window);
