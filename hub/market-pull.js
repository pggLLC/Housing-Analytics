/* The market around a site (paul, 24 Dec 2026, "Build all four"): a secondary market area for the Market check's map,
   and three short panels under it: what draws people here, homes the rental market does not get, and older rentals
   that could be lost to reinvestment. None changes CHFA's rate or any test; every line names its source and date.
   site/tract-capture.js calls LabMarketPull.secondary() for the map and LabMarketPull.html() for the panels.
   Data (Housing-Analytics, read at the pin): data/market/tract_outdoors_co.json (COTREX trails, USGS PAD-US 4.1,
   OpenStreetMap parks), data/market/fhfa_hpi_subcounty_co.json, data/market/redfin_place_market_tracker_co.json,
   data/market/acs_older_rentals_co.json and data/hna/second-homes-str.json. The tract flows (LODES), ACS tract counts
   and the CHFA survey area come from the Market check's own files. Nothing leaves the browser. */
(function (global) {
  'use strict';

  var FILES = {
    outdoors: 'data/market/tract_outdoors_co.json',
    fhfa: 'data/market/fhfa_hpi_subcounty_co.json',
    redfin: 'data/market/redfin_place_market_tracker_co.json',
    older: 'data/market/acs_older_rentals_co.json',
    str: 'data/hna/second-homes-str.json'
  };
  // A tract outside the primary area joins the secondary area when at least this share of the workers who live in it
  // hold a job in the primary area (LODES tract flows), and at least minWorkers of them do; the most tied tracts come
  // first, and they stop once they hold as many renter households as the primary area (so a big job centre such as
  // downtown Denver, which draws from most of the metro, gets a secondary area of its closest ties, not the metro).
  // A COHO screening rule: CHFA's Market Study Guide asks for a primary area only.
  var RULES = { smaShare: 0.10, minWorkers: 25, tightVacancy: 0.05, seasonalTimes: 2 };

  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var num = function (n) { return Math.round(n).toLocaleString('en-US'); };
  var pc0 = function (x) { return Math.round(x * 100) + '%'; };
  var pc1 = function (x) { return (Math.round(x * 1000) / 10).toFixed(1) + '%'; };
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var monthYear = function (s) { var m = /^(\d{4})-(\d{2})/.exec(String(s || '')); return m ? MONTHS[+m[2] - 1] + ' ' + m[1] : ''; };
  var dayMonthYear = function (s) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? (+m[3]) + ' ' + monthYear(s) : monthYear(s); };

  var loading = null;
  // Loads the five files once; a file that fails is null, and its lines are left out with a note.
  function load(get) {
    if (loading) return loading;
    var keys = Object.keys(FILES);
    loading = Promise.all(keys.map(function (k) { return get(FILES[k]).catch(function () { return null; }); })).then(function (h) {
      var d = {}; keys.forEach(function (k, i) { d[k] = h[i]; });
      if (d.fhfa && d.fhfa.tracts && Array.isArray(d.fhfa.tracts)) { var by = {}; d.fhfa.tracts.forEach(function (t) { by[t.tract] = t; }); d.fhfa.by = by; }
      if (d.fhfa && d.fhfa.tracts && !d.fhfa.by) d.fhfa.by = d.fhfa.tracts;
      if (d.fhfa && d.fhfa.by) {
        var all = Object.keys(d.fhfa.by).map(function (g) { return d.fhfa.by[g].change_5y; }).filter(function (v) { return typeof v === 'number' && isFinite(v); }).sort(function (a, b) { return a - b; });
        d.fhfa.median5 = all.length ? (all.length % 2 ? all[(all.length - 1) / 2] : (all[all.length / 2 - 1] + all[all.length / 2]) / 2) : null;
      }
      return d;
    });
    loading.catch(function () { loading = null; });
    return loading;
  }

  // The secondary market area: tracts outside `list` that send at least RULES.smaShare of their resident workers, and
  // at least RULES.minWorkers people, to jobs in `list`, most tied first, up to as many renter households as `list`
  // holds (renterOf(geoid) gives a tract's renters; without it there is no cap). od = the LODES tract flow file
  // ({ pairs: [home, work, jobs] }).
  function secondary(od, list, renterOf) {
    if (!od || !Array.isArray(od.pairs) || !list || !list.length) return [];
    var inA = {}, total = {}, into = {};
    list.forEach(function (g) { inA[g] = true; });
    od.pairs.forEach(function (p) {
      var h = p[0], j = +p[2] || 0;
      if (inA[h]) return;
      total[h] = (total[h] || 0) + j;
      if (inA[p[1]]) into[h] = (into[h] || 0) + j;
    });
    var all = Object.keys(into).filter(function (g) { return into[g] >= RULES.minWorkers && total[g] > 0 && into[g] / total[g] >= RULES.smaShare; })
      .map(function (g) { return { geoid: g, workers: into[g], of: total[g], share: into[g] / total[g] }; })
      .sort(function (a, b) { return b.share - a.share || (a.geoid < b.geoid ? -1 : 1); });
    if (typeof renterOf !== 'function') return all;
    var cap = list.reduce(function (s, g) { return s + (renterOf(g) || 0); }, 0), held = 0, out = [];
    all.some(function (t) { if (held + (renterOf(t.geoid) || 0) > cap) { all.capped = true; return true; } out.push(t); held += renterOf(t.geoid) || 0; return false; });
    out.capped = !!all.capped; out.candidates = all.length;
    return out;
  }

  function acsBy(acs) { var by = {}; (acs || []).forEach(function (t) { by[String(t.geoid)] = t; }); return by; }
  // Seasonal and second homes as a share of all homes (ACS B25004 seasonal, recreational or occasional use, of
  // households + vacant homes). null where no tract has the count.
  function seasonal(by, list) {
    var s = 0, hu = 0, n = 0;
    list.forEach(function (g) { var t = by[g]; if (!t || t.vacant_seasonal == null) return; n++; s += +t.vacant_seasonal || 0; hu += (+t.total_hh || 0) + (+t.vacant || 0); });
    return n && hu > 0 ? { share: s / hu, homes: s, of: hu } : null;
  }
  function renters(by, list) { var r = 0; list.forEach(function (g) { var t = by[g]; if (t && t.renter_hh != null) r += +t.renter_hh || 0; }); return r; }

  // What the panels say, as numbers, for a list of tracts. In: { list, sma, acs, data, town, county, survey, jobs,
  // coreMiles }. Out: plain numbers, each with its source date; null where the data did not load.
  function measure(inp) {
    var d = inp.data || {}, list = inp.list || [], by = acsBy(inp.acs), smaList = (inp.sma || []).map(function (s) { return s.geoid; });
    var all = Object.keys(by);
    // smaOver: tracts met the share rule but the most tied already holds more renters than the market area, so none is
    // drawn (Codex, HA #3483); the map note says so instead of saying no tract qualified.
    var out = { smaOver: !smaList.length && inp.sma && inp.sma.candidates ? inp.sma.candidates : 0, tracts: list.length, renters: renters(by, list), sma: smaList.length ? { capped: !!(inp.sma && inp.sma.capped), candidates: (inp.sma && inp.sma.candidates) || smaList.length, tracts: smaList.length, renters: renters(by, smaList), seasonal: seasonal(by, smaList), workers: (inp.sma || []).reduce(function (s, x) { return s + x.workers; }, 0) } : null,
      seasonal: seasonal(by, list), seasonalState: seasonal(by, all) };
    if (d.fhfa && d.fhfa.by) {
      var ch = list.map(function (g) { var t = d.fhfa.by[g]; return t && typeof t.change_5y === 'number' ? t.change_5y : null; }).filter(function (v) { return v != null; });
      out.price = ch.length ? { low: Math.min.apply(null, ch), high: Math.max.apply(null, ch), n: ch.length, of: list.length, above: ch.filter(function (v) { return d.fhfa.median5 != null && v > d.fhfa.median5; }).length,
        median: d.fhfa.median5, year: (d.fhfa.meta && d.fhfa.meta.latest_year) || null } : null;
    }
    if (d.redfin && d.redfin.places && inp.town) {
      var rp = d.redfin.places, rec = Array.isArray(rp) ? rp.filter(function (p) { return p.geoid === inp.town.geoid; })[0] : rp[inp.town.geoid];
      out.sales = rec && rec.latest && rec.latest.median_sale_price ? { price: rec.latest.median_sale_price, days: rec.latest.median_days_on_market, period: rec.latest_period, town: inp.town.name } : null;
    }
    if (d.outdoors && d.outdoors.tracts) {
      var o = { trail: 0, acres: 0, parks: 0, units: {} };
      list.forEach(function (g) { var t = d.outdoors.tracts[g]; if (!t) return; o.trail += t.trail_mi || 0; o.acres += t.public_acres || 0; o.parks += t.parks || 0;
        (t.top_public || []).forEach(function (u) { o.units[u.name] = (o.units[u.name] || 0) + u.acres; }); });
      o.top = Object.keys(o.units).sort(function (a, b) { return o.units[b] - o.units[a]; }).slice(0, 3);
      o.meta = d.outdoors.meta || {};
      out.outdoors = o;
    }
    if (d.older && d.older.tracts) {
      var ol = 0, rt = 0, had = 0;
      list.forEach(function (g) { var t = d.older.tracts[g]; if (!t) return; had++;
        ['older_small_mid_pre1980', 'older_large_pre1980', 'single_unit_pre1980'].forEach(function (k) { ol += (t[k] && t[k].est) || 0; });
        rt += (t.renter_total && t.renter_total.est) || 0; });
      out.older = had ? { homes: ol, renters: rt } : null;
    }
    if (d.str && d.str.geographies) {
      var gs = d.str.geographies, lic = [];
      [inp.town && inp.town.geoid, inp.county].forEach(function (g) { var r = g && gs[g]; if (r && r.str_licenses && r.str_licenses.units != null) lic.push({ name: r.name, units: r.str_licenses.units, asOf: r.str_licenses.as_of, url: r.str_licenses.source_url }); });
      var cn = inp.county && gs[inp.county];
      out.str = { licenses: lic, places: Object.keys(gs).filter(function (g) { return gs[g].str_licenses; }).length, townName: inp.town ? inp.town.name : null, countyName: cn ? cn.name : null };
    }
    out.survey = inp.survey && inp.survey.vacancy_pct != null ? { rate: inp.survey.vacancy_pct / 100, name: inp.survey.name } : null;
    out.tight = !!(out.survey && out.seasonal && out.seasonalState && out.survey.rate < RULES.tightVacancy && out.seasonal.share > RULES.seasonalTimes * out.seasonalState.share);
    out.jobs = inp.jobs || null;
    return out;
  }

  function box(id, title, items, src) {
    return '<section class="tc-vac tc-pull-box" aria-labelledby="' + id + '"><h3 id="' + id + '">' + esc(title) + '</h3><ul class="tc-vac-list">' + items.join('') + '</ul>' +
      (src ? '<p class="metric-source">' + src + '</p>' : '') + '</section>';
  }
  // The three panels, as HTML. m = measure(); key = a unique suffix for heading ids; links = { preservation }.
  function html(m, key, links) {
    key = esc(key || 'x'); links = links || {};
    var draw = [], lost = [], old = [];
    if (m.price) draw.push('<li><strong>Home prices up ' + (m.price.low === m.price.high ? pc0(m.price.high) : pc0(m.price.low) + ' to ' + pc0(m.price.high)) + '</strong> over five years' + (m.price.n === m.price.of ? ' in every tract here' : m.price.n === 1 ? ' in the one tract of these ' + m.price.of + ' that has a price index' : ' in the ' + m.price.n + ' of these ' + m.price.of + ' tracts that have a price index') + (m.price.median != null ? '. The middle Colorado tract rose ' + pc0(m.price.median) : '') + ' (FHFA tract index, ' + (m.price.year ? (m.price.year - 5) + ' to ' + m.price.year : 'latest five years') + ').</li>');
    if (m.sales) draw.push('<li><strong>Median home sale in ' + esc(m.sales.town) + ': $' + num(m.sales.price) + '</strong>' + (m.sales.days != null ? ', ' + num(m.sales.days) + ' days on the market' : '') + ' (Redfin, ' + monthYear(m.sales.period) + ').</li>');
    if (m.jobs && m.jobs.share != null && m.jobs.total) draw.push('<li><strong>' + pc0(m.jobs.share) + ' of the ' + num(m.jobs.total) + ' jobs</strong> within ' + m.jobs.miles + ' miles are held by people who live in these tracts; the rest live farther away (LODES 2024).</li>');
    if (m.outdoors) {
      var o = m.outdoors, src = o.meta.sources || {};
      draw.push('<li><strong>' + (o.trail >= 0.5 ? num(o.trail) + ' trail miles' : 'No mapped trails') + ', ' + num(o.acres) + ' acres of public land open to all, ' + num(o.parks) + (o.parks === 1 ? ' park' : ' parks') + '</strong> in these tracts' + (o.top.length ? ', including ' + o.top.map(esc).join(', ') : '') +
        ' (COTREX trails' + (src.trails && src.trails.latest_input_date ? ', ' + monthYear(src.trails.latest_input_date) : '') + '; USGS PAD-US 4.1; OpenStreetMap). These say what is near, not how much people want to live here: the price and job lines show that.</li>');
    }
    if (m.seasonal) lost.push('<li><strong>Seasonal and second homes: ' + pc1(m.seasonal.share) + ' of homes here</strong>' + (m.sma && m.sma.seasonal ? ', ' + pc1(m.sma.seasonal.share) + ' in the secondary area' : '') + (m.seasonalState ? '; Colorado ' + pc1(m.seasonalState.share) : '') + ' (homes held for seasonal or occasional use, ACS 2020–2024).</li>');
    if (m.str) {
      lost.push(m.str.licenses.length
        ? '<li><strong>Short-term rental licenses: ' + m.str.licenses.map(function (l) { return esc(l.name) + ' ' + num(l.units) + (l.asOf ? ' (' + dayMonthYear(l.asOf) + ')' : ''); }).join('; ') + '</strong>, from the official registry. A different count and date from the Census, so shown beside it, never added.</li>'
        : '<li><strong>Short-term rental licenses: no official count found yet</strong> for ' + esc([m.str.townName, m.str.countyName].filter(Boolean).join(' or ') || 'this place') + '. COHO has counts for ' + m.str.places + ' places so far. No count is not zero.</li>');
    }
    if (m.tight) lost.push('<li><strong>The capture rate may understate demand here.</strong> With ' + (m.survey.rate > 0 ? pc1(m.survey.rate) + ' of the apartments CHFA surveyed empty' : 'no apartment CHFA surveyed empty') + ' and over twice Colorado’s share of homes held for seasonal use, renters who would come may already live elsewhere.</li>');
    if (m.older && m.older.homes > 0) old.push('<li><strong>About ' + num(m.older.homes) + ' renter homes in buildings from before 1980</strong>' + (m.older.renters ? ', about ' + pc0(m.older.homes / m.older.renters) + ' of renter homes here' : '') + ' (ACS 2020–2024). Older rentals like these usually rent for less with no subsidy.</li>');
    if (m.older && m.older.homes > 0 && m.price) old.push('<li><strong>' + (m.price.above === m.price.n ? (m.price.n === 1 ? 'The one tract' : 'All ' + m.price.n + ' tracts') : m.price.above + ' of ' + m.price.n + ' tracts') + (m.price.n === m.price.of ? '' : ' with a price index') + '</strong> saw prices rise faster than the middle Colorado tract. Where people want to live, an owner gains more by selling or renovating, so these rents tend to rise; a buyer with an affordability goal can keep them.' + (links.preservation ? ' <a href="' + esc(links.preservation) + '">Older rentals and homes at risk</a>.' : '') + '</li>');
    var out = '';
    if (draw.length) out += box('mp-draw-' + key, 'What draws people here', draw);
    if (lost.length) out += box('mp-lost-' + key, 'Homes the rental market does not get', lost);
    if (old.length) out += box('mp-old-' + key, 'Older rentals that could be lost to reinvestment', old);
    return out;
  }
  // The line under the map's key: what the secondary area is, and how many renters it holds.
  function mapNote(m, oos) {
    var s = m.sma;
    return 'Secondary market area: ' + (s ? s.tracts + (s.tracts === 1 ? ' tract' : ' tracts') + ' outside the market area where at least 1 in 10 working residents has a job in it (' + num(s.workers) + ' workers; ' + num(s.renters) + ' renter households)' + (s.capped ? '; the ' + s.tracts + ' most tied of ' + num(s.candidates) + ', up to as many renter households as the market area holds' : '') : m.smaOver ? num(m.smaOver) + (m.smaOver === 1 ? ' tract outside the market area sends' : ' tracts outside the market area send') + ' 1 in 10 of its working residents to jobs in it, but the most tied one alone holds more renter households than the market area, so none is shown' : 'no tract outside the market area sends 1 in 10 of its working residents to jobs in it') +
      ', LODES 2024. It is not in CHFA’s rate, which CHFA tests on the market area alone.' + (oos > 0 ? ' Another ' + num(oos) + ' jobs here are held by people who live in another state; LODES gives only their state, so they are not mapped.' : '');
  }

  global.LabMarketPull = { FILES: FILES, RULES: RULES, load: load, secondary: secondary, measure: measure, html: html, mapNote: mapNote };
})(typeof window !== 'undefined' ? window : this);
