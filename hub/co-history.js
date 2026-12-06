// Colorado then and now (#/places/then-and-now): Colorado's housing history, statewide, told in the chapters of the
// state's November 2026 housing needs assessment. Each chapter asks the state study's question of every decade back
// to 1940 and ends on today's figure. paul, 5 Dec 2026: "I like the chapter frame structure if there is enough data
// to present a historical perspective" and "which is better own page?" (own page, linked from the deep dive).
//
// Everything comes from HA's data/history/colorado-decades.json, built by HA's scripts/history/build_colorado_decades.py
// from the Census Bureau's historical housing and income tables, FRED and the ACS. A chapter is shown only with at
// least four dated points. Census history and the ACS use the same measures; the state study's own figures (a sale
// price, an asking rent, single-family permits) are different measures and are shown beside the lines, labelled.
(function (global) {
  'use strict';

  var Shell = global.LabShell, T = global.LabTpl, UI = global.LabUI, Viz = global.LabViz;
  var esc = Shell.esc;
  var ROUTE = '#/places/then-and-now';
  var FILES = { d: 'data/history/colorado-decades.json', r: 'data/history/nhgis-co-regions.json', h: 'data/history/hud-subsidized-co.json', b: 'data/history/colorado-before-1940.json' };
  var C = Viz.COLORS;
  var COH = 'https://www2.census.gov/programs-surveys/decennial/tables/time-series/';

  function num(v) { return Math.round(v).toLocaleString('en-US'); }
  function money(v) { return '$' + num(v); }
  function pct(v) { return (Math.round(v * 10) / 10).toFixed(1) + '%'; }
  function yrs(v) { return (Math.round(v * 10) / 10).toFixed(1); }
  function day(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? (+m[3]) + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[2] - 1] + ' ' + m[1] : iso; }
  var INCOME = 'https://www2.census.gov/programs-surveys/decennial/tables/time-series/historical-income-states/state1.csv';
  function link(text, href) { return '<a href="' + esc(href) + '">' + esc(text) + '</a>'; }
  function src(html) { return '<p class="metric-source">' + html + '</p>'; }
  function sec(id, title, body) { return '<section id="' + id + '" tabindex="-1" class="th-sec"><h2>' + esc(title) + '</h2>' + body + '</section>'; }

  function chapter(d, id) { return (d.chapters || []).filter(function (c) { return c.id === id; })[0]; }
  function series(ch, id) { return ch && ch.series.filter(function (s) { return s.id === id; })[0]; }
  function at(s, y) { var p = s && s.points.filter(function (q) { return q.year === y; })[0]; return p ? p.value : null; }
  function first(s) { return s.points[0]; }
  function last(s) { return s.points[s.points.length - 1]; }
  function pts(s) { return s.points.map(function (p) { return [p.year, p.value]; }); }

  // Where a line's points came from, linked: Census tables, FRED series pages, or the ACS file.
  function sourceOf(ss) {
    var seen = {}, out = [];
    ss.forEach(function (s) {
      s.points.forEach(function (p) {
        var u = p.source_url || '';
        // Income and ACS points come from other Census files than the census of housing tables, so each keeps its own
        // citation (Codex on HA #3222: the income chart pointed at the housing tables).
        var key = /historical-income-states/.test(u) ? 'income' : /census-acs|programs-surveys\/acs/.test(u) || p.vintage ? 'acs' :
          /census\.gov/.test(u) ? 'census' : /fred\.stlouisfed/.test(u) ? u : null;
        if (!key || seen[key]) return;
        seen[key] = 1;
        if (key === 'income') out.push(link('Census Bureau historical income tables, median household income by state', INCOME));
        else if (key === 'census') out.push(link('Census Bureau historical census of housing tables', COH));
        else if (key === 'acs') out.push('Census Bureau ' + esc(p.vintage || 'ACS 5-year'));
        else out.push(link('FRED, ' + u.split('/').pop(), u));
      });
    });
    return out.join('; ') + '. Read ' + esc(ssRead) + '.';
  }
  var ssRead = '';

  // The state study's own figure for today, when it measures something different from the line.
  function stateStudy(ch) {
    return (ch.state_study_today || []).map(function (r) {
      return '<p class="note"><strong>The state study today:</strong> ' + esc(r.text) + '. ' + link('Colorado statewide housing needs assessment', r.source_url) + ', PDF page ' + esc(r.pdf_page) + '.</p>';
    }).join('');
  }

  // After 2000 the Census history tables stop; each line's last point is the ACS 5-year estimate of the same measure.
  // Dollar lines say how that point was moved to 2000 dollars, with the index linked.
  // Where the Census survey (ACS) counts a different set of homes or uses a different definition, its latest figure
  // is shown beside the line, never joined to it, with what changed (Codex on HA #3242).
  function acsBeside(s, fmt, what) {
    var t = s && s.acs_today;
    if (!t) return '';
    return '<p class="note"><strong>' + esc(t.year) + ' (Census survey, ' + esc(t.vintage) + '):</strong> ' + esc(what) + ' ' + fmt(t.value) +
      (t.cpi_source ? ' in 2000 dollars, moved by COHO with the consumer price index (' + link('CPI-U, BLS via FRED', t.cpi_source) + ')' : '') +
      '. Not on the line: ' + esc(t.definition_break) + ' ' + link('Census Bureau guidance', t.break_source) + '.</p>';
  }
  function pastNote(ss) {
    var acs = ss.map(last).filter(function (p) { return p && p.vintage && p.year > 2000; })[0];
    return acs ? '<p class="note">The census tables end in 2000; the ' + acs.year + ' point is the Census survey (' + esc(acs.vintage) + '), the same measure.</p>' : '';
  }

  function chart(o) {
    return Viz.timeLines({ title: o.title, answer: o.answer, zero: o.zero, fmt: o.fmt, unit: o.unit, whenOf: function (y) { return String(y); },
      series: o.lines.map(function (l) { return { label: l.label, color: l.color, dash: l.dash, points: pts(l.s) }; }),
      source: sourceOf(o.lines.map(function (l) { return l.s; })) });
  }

  // The short story: five findings, each worked from the file.
  function story(d) {
    var own = series(chapter(d, 'tenure'), 'ownership_census'), val = series(chapter(d, 'owner_market'), 'value_real'),
      rent = series(chapter(d, 'renter_market'), 'rent_real'), crowd = series(chapter(d, 'quality'), 'crowded'),
      p2i = series(chapter(d, 'affordability'), 'price_to_income'), r2i = series(chapter(d, 'affordability'), 'rent_to_income'),
      pop = series(chapter(d, 'population'), 'population'), ownA = series(chapter(d, 'tenure'), 'ownership_acs');
    var li = [
      'Colorado grew from ' + num(first(pop).value * 1000) + ' people in ' + first(pop).year + ' to ' + num(last(pop).value * 1000) + ' in ' + last(pop).year + '.',
      '<strong>Owners:</strong> ' + pct(first(own).value) + ' of households owned their home in ' + first(own).year + ', ' + pct(at(own, 2000)) + ' in 2000' + (ownA ? ' and ' + pct(last(ownA).value) + ' in ' + last(ownA).year : '') + '.',
      '<strong>Owners:</strong> after inflation, the median home value rose about ' + (Math.round(last(val).value / first(val).value * 10) / 10) + ' times from ' + first(val).year + ' to ' + last(val).year + '. <strong>Renters:</strong> the median rent rose about ' + (Math.round(last(rent).value / first(rent).value * 10) / 10) + ' times.',
      'By 1980 crowding had fallen from ' + pct(first(crowd).value) + ' of homes to ' + pct(at(crowd, 1980)) + ' (' + pct(last(crowd).value) + ' in ' + last(crowd).year + '). Since then the problem has been cost.',
      '<strong>Owners:</strong> the median home was worth ' + yrs(first(p2i).value) + ' years of median household income in ' + first(p2i).year + ' and ' + yrs(last(p2i).value) + ' in ' + last(p2i).year + '. <strong>Renters:</strong> a year of median rent took ' + pct(first(r2i).value) + ' of median income in ' + first(r2i).year + ' and ' + pct(last(r2i).value) + ' in ' + last(r2i).year + '.'
    ];
    return '<ol class="th-story">' + li.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ol>';
  }

  function popSec(ch) {
    var s = series(ch, 'population');
    return chart({ title: 'People living in Colorado, ' + first(s).year + ' to ' + last(s).year, answer: 'From ' + num(first(s).value * 1000) + ' to ' + num(last(s).value * 1000) + '.',
      lines: [{ label: 'People (thousands)', color: C.pine, s: s }], fmt: function (v) { return num(v) + 'k'; } }) +
      '<p class="note">Yearly estimates for each census year, in thousands. The 2025 figure is the latest estimate.</p>';
  }

  function hhSec(ch) {
    var hh = series(ch, 'households'), la = series(ch, 'living_alone');
    return chart({ title: 'Households, ' + first(hh).year + ' to ' + last(hh).year, answer: num(first(hh).value) + ' households in ' + first(hh).year + '; ' + num(last(hh).value) + ' in ' + last(hh).year + '.',
      lines: [{ label: 'Households (all)', color: C.households, s: hh }] }) +
      chart({ title: 'Homes with one person living alone', answer: pct(first(la).value) + ' in ' + first(la).year + ', ' + pct(last(la).value) + ' in ' + last(la).year + '. Smaller households need more homes for the same number of people.',
        lines: [{ label: 'Living alone (all households)', color: C.purple, s: la }], fmt: pct }) +
      pastNote([la]) +
      stateStudy(ch);
  }

  function tenureSec(ch) {
    var c = series(ch, 'ownership_census'), sv = series(ch, 'ownership_survey'), acs = series(ch, 'ownership_acs');
    var a = last(acs);
    return chart({ title: 'Households that own their home', answer: pct(first(c).value) + ' in ' + first(c).year + ', ' + pct(last(c).value) + ' in ' + last(c).year + ', and ' + pct(a.value) + ' in the ' + esc(a.vintage) + ' survey. Everyone else rents.',
      lines: [{ label: 'Owners, census every ten years', color: C.pine, s: c }, { label: 'Owners, yearly survey', color: C.blue, dash: true, s: sv }], fmt: pct, zero: false }) +
      '<p class="note">The yearly survey is a smaller sample than the census, so it moves more and runs a little lower. Read the trend from each line, not the gap between them.</p>' +
      stateStudy(ch);
  }

  function econSec(ch) {
    var r = series(ch, 'income_real_1999'), sv = series(ch, 'income_real_survey');
    return chart({ title: 'Median household income, after inflation (census)', answer: money(first(r).value) + ' in ' + first(r).year + ' and ' + money(last(r).value) + ' in ' + last(r).year + ', in 1999 dollars.',
      lines: [{ label: 'All households, 1999 dollars', color: C.pine, s: r }], fmt: money, zero: false }) +
      chart({ title: 'Median household income each year (survey)', answer: money(first(sv).value) + ' in ' + first(sv).year + ' and ' + money(last(sv).value) + ' in ' + last(sv).year + ', adjusted for inflation by the Census Bureau.',
        lines: [{ label: 'All households, inflation-adjusted', color: C.blue, s: sv }], fmt: money, zero: false }) +
      '<p class="note">Incomes here count every household, renters and owners together. The census asked about the year before each count, so 1999 incomes go with the 2000 census.</p>';
  }

  function stockSec(ch) {
    var h = series(ch, 'homes'), apt = series(ch, 'apartments_share'), mob = series(ch, 'mobile_share'), sea = series(ch, 'seasonal_share'), pm = series(ch, 'permits');
    var peak = pm.points.reduce(function (a, b) { return b.value > a.value ? b : a; });
    return chart({ title: 'All homes in Colorado, ' + first(h).year + ' to ' + last(h).year, answer: num(first(h).value) + ' homes in ' + first(h).year + '; ' + num(last(h).value) + ' in ' + last(h).year + '.',
      lines: [{ label: 'Homes (renter, owner and vacant)', color: C.homes, s: h }] }) +
      chart({ title: 'What kind of homes', answer: 'Homes in buildings of five or more units went from ' + pct(first(apt).value) + ' in ' + first(apt).year + ' to ' + pct(last(apt).value) + ' in ' + last(apt).year + '. Vacation homes stayed near ' + pct(last(sea).value) + ' statewide.',
        lines: [{ label: 'In buildings of 5+ units', color: C.blue, s: apt }, { label: 'Held for seasonal use', color: C.households, s: sea }, { label: 'Mobile homes (from 1980)', color: C.purple, dash: true, s: mob }], fmt: pct }) +
      pastNote([apt, sea, mob]) +
      chart({ title: 'Homes permitted each year, ' + first(pm).year + ' to ' + last(pm).year, answer: 'The most in one year was ' + num(peak.value) + ' in ' + peak.year + '; ' + num(last(pm).value) + ' in ' + last(pm).year + '.',
        lines: [{ label: 'Homes permitted (all types)', color: C.pine, s: pm }] }) +
      '<p class="note">Vacation homes are a small share statewide but much larger in the mountains: see <a href="#th-regions">Across Colorado</a> below.</p>' +
      stateStudy(ch);
  }

  function ownerSec(ch) {
    var v = series(ch, 'value_real'), ix = series(ch, 'price_index');
    return chart({ title: 'Owners: median home value, after inflation', answer: money(first(v).value) + ' in ' + first(v).year + ' and ' + money(last(v).value) + ' in ' + last(v).year + ', in 2000 dollars. The 1980s oil bust shows as a drop from 1980 to 1990.',
      lines: [{ label: 'Owner homes, 2000 dollars', color: C.pine, s: v }], fmt: money }) +
      chart({ title: 'Owners: home price index (first quarter of 1980 = 100)', answer: 'About ' + num(at(ix, 1980)) + ' on average in 1980 and ' + num(last(ix).value) + ' in ' + last(ix).year + ', before inflation.',
        lines: [{ label: 'Owner homes, price index', color: C.blue, s: ix }] }) +
      acsBeside(v, money, 'Median home value (owners)') + stateStudy(ch);
  }

  function renterSec(ch) {
    var r = series(ch, 'rent_real'), vac = series(ch, 'rental_vacancy');
    return chart({ title: 'Renters: median gross rent, after inflation', answer: money(first(r).value) + ' a month in ' + first(r).year + ' and ' + money(last(r).value) + ' in ' + last(r).year + ', in 2000 dollars. Gross rent includes utilities.',
      lines: [{ label: 'Renter homes, 2000 dollars', color: C.households, s: r }], fmt: money }) +
      chart({ title: 'Renters: share of rental homes empty and for rent', answer: pct(first(vac).value) + ' in ' + first(vac).year + ' and ' + pct(last(vac).value) + ' in ' + last(vac).year + '. Lower means fewer choices for renters.',
        lines: [{ label: 'Rental vacancy rate', color: C.blue, s: vac }], fmt: pct }) +
      acsBeside(r, money, 'Median gross rent (renters)') + stateStudy(ch);
  }

  function qualitySec(ch) {
    var cr = series(ch, 'crowded'), pl = series(ch, 'no_plumbing');
    return chart({ title: 'Crowded homes and homes without full plumbing', answer: 'Homes lacking complete plumbing fell from ' + pct(first(pl).value) + ' in ' + first(pl).year + ' to ' + pct(last(pl).value) + ' in ' + last(pl).year + '. Crowding fell to ' + pct(at(cr, 1980)) + ' in 1980, rose to ' + pct(at(cr, 2000)) + ' in 2000 and was ' + pct(last(cr).value) + ' in ' + last(cr).year + '.',
      lines: [{ label: 'Lacking complete plumbing', color: C.purple, s: pl }, { label: 'More than one person per room', color: C.households, s: cr }], fmt: pct }) +
      pastNote([cr, pl]) + acsBeside(pl, pct, 'Homes lacking complete plumbing') + '<p class="note">Crowding counts occupied homes and plumbing counts all homes, renter and owner. The state study does not have this chapter; it shows what Colorado fixed before cost became the problem.</p>';
  }

  function affordSec(ch) {
    var p = series(ch, 'price_to_income'), r = series(ch, 'rent_to_income');
    var rows = p.points.map(function (x, i) { return '<tr><th scope="row">' + x.year + '</th><td>' + x.value + ' years</td><td>' + pct(r.points[i].value) + '</td></tr>'; }).join('');
    return '<div class="table-wrap"><table class="data-table"><caption>How far a typical income goes</caption><thead><tr><th scope="col">Year</th><th scope="col">Owners: median home value in years of median income</th><th scope="col">Renters: a year of median rent as a share of median income</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<p class="note">COHO worked these from the census figures above. Income counts all households, not only renters, so the rent share understates what renters themselves pay. The last row uses the Census survey, ' + esc(last(p).calc.replace(/^.*\((ACS[^)]*)\)$/, '$1')) + '.</p>' +
      src(link('Census Bureau historical census of housing tables', COH) + '; ' + link('Census Bureau historical income tables', 'https://www.census.gov/data/tables/time-series/dec/historical-income-states.html') + '. Read ' + esc(ssRead) + '.');
  }

  // Across Colorado: the six regions side by side, so the Front Range does not drown out the rest. Counts are COHO's
  // sums of NHGIS county tables (HA data/history/nhgis-co-regions.json, never county rows: NHGIS terms) and HUD's
  // county files (HA data/history/hud-subsidized-co.json). Every chart is a share or a ratio, so a small region's
  // bar is as long as its story, not its population.
  var NHGIS = 'https://www.nhgis.org';
  function nhgisSrc(r) { return link('IPUMS NHGIS, University of Minnesota, www.nhgis.org', NHGIS) + ' (Census county tables, summed by COHO into six regions). Read ' + esc(day(r.meta.generated)) + '.'; }
  function times(v) { return (Math.round(v * 10) / 10).toFixed(1) + ' times'; }
  function regionSec(r, h) {
    var S = r.series, regs = r.regions.filter(function (x) { return x !== 'Colorado'; }), all = regs.concat(['Colorado']);
    var V = function (k, reg, y) { var v = S[k].values[reg]; return v ? v[y] : null; };
    var share = function (k, reg, y) { var a = V(k, reg, y), b = V('housing_units', reg, y); return a == null || !b ? null : 100 * a / b; };
    var by = function (f) { return regs.map(function (x) { return [x, f(x)]; }).filter(function (x) { return x[1] != null; }).sort(function (a, b) { return a[1] - b[1]; }); };
    var name = function (x) { return x === 'Front Range' ? 'the Front Range' : x === 'Colorado' ? 'Colorado' : 'the ' + x; };
    var cap = function (x) { return x.charAt(0).toUpperCase() + x.slice(1); };

    var o40 = by(function (x) { return V('owner_share', x, '1940'); }), o20 = by(function (x) { return V('owner_share', x, '2020'); });
    var own = Viz.pairedBars({ title: 'Owners: share of households that own their home, 1940 and 2020', label: 'Owner share by region, 1940 and 2020',
      answer: 'In 1940 owners ranged from ' + pct(o40[0][1]) + ' (' + name(o40[0][0]) + ') to ' + pct(o40[o40.length - 1][1]) + ' (' + name(o40[o40.length - 1][0]) + '). By 2020 every region was above ' + Math.floor(o20[0][1]) + '%, highest in ' + name(o20[o20.length - 1][0]) + ' (' + pct(o20[o20.length - 1][1]) + '). Everyone else rents.',
      rows: all.map(function (x) { return [x, V('owner_share', x, '1940'), V('owner_share', x, '2020')]; }), series: [['1940', C.muted], ['2020', C.pine]], source: nhgisSrc(r), noCsv: true });

    var nb = by(function (x) { return share('no_bath_1940', x, '1940'); });
    var bath = Viz.orderedBars({ title: 'Homes with no bathtub or shower, 1940', label: 'Homes with no bathtub or shower by region, 1940', noShare: true, fmt: pct, unit: 'of homes',
      answer: cap(name(nb[nb.length - 1][0])) + ': ' + pct(nb[nb.length - 1][1]) + ' of homes. ' + cap(name(nb[0][0])) + ': ' + pct(nb[0][1]) + '. Colorado: ' + pct(share('no_bath_1940', 'Colorado', '1940')) + '.',
      rows: all.map(function (x) { return [x, share('no_bath_1940', x, '1940')]; }), colorOf: function (row) { return row[0] === 'Colorado' ? C.ink : C.purple; }, source: nhgisSrc(r), noCsv: true });

    var gr = by(function (x) { var a = V('housing_units', x, '1940'), b = V('housing_units', x, '2020'); return a && b != null ? b / a : null; });
    var grow = Viz.orderedBars({ title: 'Homes in 2020 for every home in 1940', label: 'Growth in homes by region, 1940 to 2020', noShare: true, fmt: times,
      answer: cap(name(gr[gr.length - 1][0])) + ' has ' + times(gr[gr.length - 1][1]) + ' as many homes as in 1940; ' + name(gr[0][0]) + ', ' + times(gr[0][1]) + '. Colorado went from ' + num(V('housing_units', 'Colorado', '1940')) + ' homes to ' + num(V('housing_units', 'Colorado', '2020')) + '.',
      rows: all.map(function (x) { var a = V('housing_units', x, '1940'), b = V('housing_units', x, '2020'); return [x, a && b != null ? b / a : null]; }), colorOf: function (row) { return row[0] === 'Colorado' ? C.ink : C.homes; }, source: nhgisSrc(r), noCsv: true });

    var s20 = by(function (x) { return share('seasonal', x, '2020'); });
    var sea = Viz.pairedBars({ title: 'Homes held for seasonal or occasional use, 1980 and 2020', label: 'Seasonal homes by region, 1980 and 2020',
      answer: cap(name(s20[s20.length - 1][0])) + ': ' + pct(s20[s20.length - 1][1]) + ' of homes in 2020, against ' + pct(share('seasonal', 'Colorado', '2020')) + ' statewide. These homes have no year-round household, renter or owner.',
      rows: all.map(function (x) { return [x, share('seasonal', x, '1980'), share('seasonal', x, '2020')]; }), series: [['1980', C.muted], ['2020', C.households]], source: nhgisSrc(r), noCsv: true });

    var out = '<p class="note">Colorado’s six regions side by side. Each chart is a share or a ratio, so a small region counts as much as a big one. The census county tables cover 1940 and 1970 on; the Census has no county housing tables for 1950 or 1960 in this source.</p>' +
      own + '<p class="note">' + esc(S.owner_share.calc ? 'COHO worked the share from owner and renter counts: ' + S.owner_share.calc + '.' : '') + '</p>' + bath +
      '<p class="note">Counts homes that reported no bathtub or shower, out of all homes. Some homes did not answer, so this is a floor.</p>' + grow + sea +
      '<p class="note">1970 is left out: the 1970 county tables count seasonal homes under a different definition from the Census history table.</p>';

    if (h && h.years) {
      var ys = Object.keys(h.years).sort(), y0 = ys[0], y1 = ys[ys.length - 1], SUM = h.meta.summary_row;
      var hv = function (y, reg) { var g = reg === 'Colorado' ? h.years[y].colorado : (h.years[y].regions || {})[reg]; return g && g[SUM] != null ? g[SUM] : null; };
      var rows = all.map(function (x) {
        var a = hv(y0, x), b = hv(y1, x), ch = a && b != null ? Math.round((b - a) / a * 1000) / 10 : null;
        return '<tr' + (x === 'Colorado' ? ' class="total"' : '') + '><th scope="row">' + esc(x) + '</th><td>' + (a == null ? 'Not reported' : num(a)) + '</td><td>' + (b == null ? 'Not reported' : num(b)) + '</td><td>' + (ch == null ? '–' : (ch > 0 ? '+' : '') + ch.toFixed(1) + '%') + '</td></tr>';
      }).join('');
      var br = h.meta.series_break, chg = function (x) { var a = hv(y0, x), b = hv(y1, x); return a && b != null ? b - a : null; };
      var up = regs.filter(function (x) { return chg(x) > 0; }), down = regs.filter(function (x) { return chg(x) < 0; });
      var list = function (xs) { return xs.map(name).join(', ').replace(/, ([^,]*)$/, ' and $1'); };
      out += '<h3>Renters: homes with HUD rental help, ' + y0 + ' and ' + y1 + '</h3>' +
        '<p>' + (up.length ? cap(list(up)) + ' had more homes with HUD help in ' + y1 + ' than in ' + y0 + '. ' : '') + (down.length ? cap(list(down)) + ' had fewer.' : '') + '</p>' +
        '<div class="table-wrap"><table class="data-table"><caption>Renter homes and vouchers under HUD programs, by region</caption><thead><tr><th scope="col">Region</th><th scope="col">' + y0 + '</th><th scope="col">' + y1 + '</th><th scope="col">Change</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
        '<p class="note">Public housing, project-based homes and Housing Choice Vouchers, counted where the household lives. Tax credit homes are not HUD programs and are not in these counts. Colorado’s total includes a few homes HUD lists with no county.' +
        (br ? ' HUD regrouped its programs between ' + esc(br.between[0]) + ' and ' + esc(br.between[1]) + ', so read the change as a rough guide.' : '') + '</p>' +
        src(link('HUD, Picture of Subsidized Households (county files ' + y0 + '–' + y1 + ')', h.meta.source_url) + ', summed by COHO into six regions. Read ' + esc(day(h.meta.generated)) + '.');
    }
    return out + '<details class="th-cite"><summary>How to cite the census county tables</summary><p class="note">' + esc(r.meta.citation) + '</p><p class="note">' + esc(r.meta.license) + '</p></details>';
  }

  // Before 1940 (paul, 6 Dec 2026: the histories left out Native Americans and the people who built the towns). A
  // hand-entered, sourced timeline from HA data/history/colorado-before-1940.json: every line keeps its source's own
  // words, and HA's test checks each figure against them. Tribal history is quoted from the tribes' own pages.
  function srcList(list) {
    return src(list.map(function (x) { return link(x.name, x.url); }).join('; ') + '. Read ' + esc(day(list[0].opened)) + '.');
  }
  function beforeSec(b) {
    return '<p class="note">' + esc(b.meta.why) + '</p><ol class="th-timeline">' + b.timeline.map(function (e) {
      return '<li><p class="th-when"><strong>' + esc(e.year) + '</strong> · ' + esc(e.where) + '</p><p>' + esc(e.text) + '</p>' + srcList(e.sources) + '</li>';
    }).join('') + '</ol><p class="note">The Census began counting homes in 1940. From here on, the page follows those counts.</p>';
  }
  function tribalSec(b) {
    var t = b.tribal_today, g = t.grants;
    var rows = g.rows.map(function (r) { return '<tr><th scope="row">' + esc(r.tribe) + ' (' + esc(r.city) + ')</th><td>' + money(r.fy2025) + '</td><td>' + money(r.fy2026) + '</td></tr>'; }).join('');
    return '<p>' + esc(t.intro) + ' HUD sends each a yearly housing grant set by formula. Two recent tax credit projects in Montezuma County serve tribal families.</p>' +
      '<div class="table-wrap"><table class="data-table"><caption>' + esc(g.name) + '</caption><thead><tr><th scope="col">Tribe</th><th scope="col">2025</th><th scope="col">2026</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      srcList(g.sources) +
      '<h3>Renters: tax credit homes for tribal families</h3><ul>' + t.homes.map(function (h) {
        return '<li>' + esc(h.text) + ' ' + link('Deal file →', '#/deals/' + h.deal) + '</li>';
      }).join('') + '</ul>' +
      '<p class="note">' + esc(t.census_not_shown.text) + '</p><details class="th-cite"><summary>Why the reservation figures are left out</summary><ul class="note">' +
      t.census_not_shown.detail.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' + srcList(t.census_not_shown.sources) + '</details>';
  }

  var BUILDERS = { population: popSec, households: hhSec, tenure: tenureSec, economy: econSec, stock: stockSec, owner_market: ownerSec, renter_market: renterSec, quality: qualitySec, affordability: affordSec };

  function view() {
    var s = UI.load(FILES);
    var crumbs = T.trail('places', 'Colorado then and now');
    var title = 'Colorado then and now';
    if (!s.data) return T.head({ kind: 'brief', crumbs: crumbs, title: title }) + (s.error ? '<p class="callout">' + esc(s.error) + '</p>' : '<p role="status" class="note">Loading…</p>');
    var b = s.data.b && s.data.b.timeline ? s.data.b : null;
    var d = s.data.d, reg = s.data.r && s.data.r.series ? regionSec(s.data.r, s.data.h) : '';
    ssRead = day(d.meta.read);
    var shown = d.chapters.filter(function (c) { return c.meets_rule && BUILDERS[c.id]; });
    var own = series(chapter(d, 'tenure'), 'ownership_census'), p2i = series(chapter(d, 'affordability'), 'price_to_income'),
      r2i = series(chapter(d, 'affordability'), 'rent_to_income'), crowd = series(chapter(d, 'quality'), 'crowded');
    return T.head({
      kind: 'brief', crumbs: crumbs, title: title,
      answer: 'Colorado’s housing since 1940, in the chapters of the state’s 2026 housing study. By 1980 the state had mostly fixed crowded homes and homes without plumbing. Since then the problem has been cost: the median home now costs ' + yrs(last(p2i).value) + ' years of median income, against ' + yrs(first(p2i).value) + ' in ' + first(p2i).year + '.',
      facts: [
        { value: pct(first(own).value), label: 'Owners: households that owned their home, ' + first(own).year, source: 'Census', href: COH },
        { value: yrs(last(p2i).value) + ' yrs', label: 'Owners: median home value in years of median income, ' + last(p2i).year + ' (' + yrs(first(p2i).value) + ' in ' + first(p2i).year + ')', source: 'COHO from Census', href: COH },
        { value: pct(last(r2i).value), label: 'Renters: a year of median rent as a share of median income, ' + last(r2i).year + ' (' + pct(first(r2i).value) + ' in ' + first(r2i).year + ')', source: 'COHO from Census', href: COH },
        { value: pct(first(crowd).value), label: 'Homes with more than one person per room, ' + first(crowd).year + ' (' + pct(at(crowd, 1980)) + ' in 1980)', source: 'Census', href: COH }
      ]
    }) +
      T.onThisPage([{ id: 'th-story', title: 'The short story' }].concat(b ? [{ id: 'th-before', title: 'Before 1940' }] : [], shown.map(function (c) { return { id: 'th-' + c.id, title: c.hna_chapter.replace(/ \(.*\)$/, '') }; }), reg ? [{ id: 'th-regions', title: 'Across Colorado' }] : [], b ? [{ id: 'th-tribal', title: 'Tribal homes today' }] : [], [{ id: 'th-next', title: 'Coming next' }]), true) +
      sec('th-story', 'The short story', story(d) + '<p class="note">Each chapter below follows the state study’s order and asks its question of every decade we have data for. A chapter appears only if it has at least four dated points.</p>') +
      (b ? sec('th-before', 'Who lived here, and who built the towns, before 1940?', beforeSec(b)) : '') +
      shown.map(function (c) { return sec('th-' + c.id, c.question, '<p class="th-chapter">State study chapter: ' + esc(c.hna_chapter) + '</p>' + BUILDERS[c.id](c)); }).join('') +
      (reg ? sec('th-regions', 'How has each part of Colorado changed?', reg) : '') +
      (b ? sec('th-tribal', 'What housing help reaches Colorado’s tribes today?', tribalSec(b)) : '') +
      sec('th-next', 'Coming next', '<ul>' + (d.meta.not_yet || []).filter(function (n) { return !(reg && /^Regions/.test(n.chapter)); }).map(function (n) { return '<li><strong>' + esc(n.chapter) + '.</strong> ' + esc(n.why.replace(/\(IPUMS API key\)/, '(a free data account COHO is setting up)').replace(/block automated download/, 'cannot yet be downloaded automatically')) + '</li>'; }).join('') +
        '<li><strong>Laws on the timeline.</strong> Dated state housing laws, from the Division of Housing in 1970 to Proposition 123 in 2022, marked on these charts.</li></ul>') +
      T.next('Next', [{ href: '#/places/deep-dive?tab=history', label: 'Tax credit homes each year since 1987 →' }, { href: '#/research/brief/co-state-housing-study-2026', label: 'What Colorado’s first statewide housing study found', secondary: true }, { href: '#/places', label: 'Your town’s needs today', secondary: true }]);
  }

  var hub = Shell.views.places;
  Shell.views.places = function (params, parts) {
    return parts && parts[1] === 'then-and-now' ? view() : hub(params, parts);
  };
  global.LabCoHistory = { view: view, FILES: FILES, ROUTE: ROUTE, BUILDERS: BUILDERS };
})(window);
