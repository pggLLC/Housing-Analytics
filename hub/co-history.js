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
  var FILES = { d: 'data/history/colorado-decades.json' };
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
      pop = series(chapter(d, 'population'), 'population');
    var li = [
      'Colorado grew from ' + num(first(pop).value * 1000) + ' people in ' + first(pop).year + ' to ' + num(last(pop).value * 1000) + ' in ' + last(pop).year + '.',
      '<strong>Owners:</strong> ' + pct(first(own).value) + ' of households owned their home in ' + first(own).year + ', rising to ' + pct(at(own, 2000)) + ' by 2000.',
      '<strong>Owners:</strong> after inflation, the median home value rose about ' + (Math.round(at(val, 2000) / first(val).value * 10) / 10) + ' times from 1940 to 2000. <strong>Renters:</strong> the median rent rose about ' + (Math.round(at(rent, 2000) / first(rent).value * 10) / 10) + ' times.',
      'By 1980 crowding had fallen from ' + pct(first(crowd).value) + ' of homes to ' + pct(at(crowd, 1980)) + '. Since then the problem has been cost.',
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
      chart({ title: 'Homes permitted each year, ' + first(pm).year + ' to ' + last(pm).year, answer: 'The most in one year was ' + num(peak.value) + ' in ' + peak.year + '; ' + num(last(pm).value) + ' in ' + last(pm).year + '.',
        lines: [{ label: 'Homes permitted (all types)', color: C.pine, s: pm }] }) +
      '<p class="note">Vacation homes are a small share statewide but much larger in mountain counties. County lines need the census county tables, which are next.</p>' +
      stateStudy(ch);
  }

  function ownerSec(ch) {
    var v = series(ch, 'value_real'), ix = series(ch, 'price_index');
    return chart({ title: 'Owners: median home value, after inflation', answer: money(first(v).value) + ' in ' + first(v).year + ' and ' + money(last(v).value) + ' in ' + last(v).year + ', in 2000 dollars. The 1980s oil bust shows as a drop from 1980 to 1990.',
      lines: [{ label: 'Owner homes, 2000 dollars', color: C.pine, s: v }], fmt: money }) +
      chart({ title: 'Owners: home price index (first quarter of 1980 = 100)', answer: 'About ' + num(at(ix, 1980)) + ' on average in 1980 and ' + num(last(ix).value) + ' in ' + last(ix).year + ', before inflation.',
        lines: [{ label: 'Owner homes, price index', color: C.blue, s: ix }] }) +
      stateStudy(ch);
  }

  function renterSec(ch) {
    var r = series(ch, 'rent_real'), vac = series(ch, 'rental_vacancy');
    return chart({ title: 'Renters: median gross rent, after inflation', answer: money(first(r).value) + ' a month in ' + first(r).year + ' and ' + money(last(r).value) + ' in ' + last(r).year + ', in 2000 dollars. Gross rent includes utilities.',
      lines: [{ label: 'Renter homes, 2000 dollars', color: C.households, s: r }], fmt: money }) +
      chart({ title: 'Renters: share of rental homes empty and for rent', answer: pct(first(vac).value) + ' in ' + first(vac).year + ' and ' + pct(last(vac).value) + ' in ' + last(vac).year + '. Lower means fewer choices for renters.',
        lines: [{ label: 'Rental vacancy rate', color: C.blue, s: vac }], fmt: pct }) +
      stateStudy(ch);
  }

  function qualitySec(ch) {
    var cr = series(ch, 'crowded'), pl = series(ch, 'no_plumbing');
    return chart({ title: 'Crowded homes and homes without full plumbing', answer: 'Homes lacking complete plumbing fell from ' + pct(first(pl).value) + ' in ' + first(pl).year + ' to ' + pct(last(pl).value) + ' in ' + last(pl).year + '. Crowding fell to ' + pct(at(cr, 1980)) + ' in 1980, then rose to ' + pct(last(cr).value) + ' by ' + last(cr).year + '.',
      lines: [{ label: 'Lacking complete plumbing', color: C.purple, s: pl }, { label: 'More than one person per room', color: C.households, s: cr }], fmt: pct }) +
      '<p class="note">These count all occupied homes, renter and owner. The state study does not have this chapter; it shows what Colorado fixed before cost became the problem.</p>';
  }

  function affordSec(ch) {
    var p = series(ch, 'price_to_income'), r = series(ch, 'rent_to_income');
    var rows = p.points.map(function (x, i) { return '<tr><th scope="row">' + x.year + '</th><td>' + x.value + ' years</td><td>' + pct(r.points[i].value) + '</td></tr>'; }).join('');
    return '<div class="table-wrap"><table class="data-table"><caption>How far a typical income goes</caption><thead><tr><th scope="col">Year</th><th scope="col">Owners: median home value in years of median income</th><th scope="col">Renters: a year of median rent as a share of median income</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<p class="note">COHO worked these from the census figures above. Income counts all households, not only renters, so the rent share understates what renters themselves pay. The last row uses the Census survey, ' + esc(last(p).calc.replace(/^.*\((ACS[^)]*)\)$/, '$1')) + '.</p>' +
      src(link('Census Bureau historical census of housing tables', COH) + '; ' + link('Census Bureau historical income tables', 'https://www.census.gov/data/tables/time-series/dec/historical-income-states.html') + '. Read ' + esc(ssRead) + '.');
  }

  var BUILDERS = { population: popSec, households: hhSec, tenure: tenureSec, economy: econSec, stock: stockSec, owner_market: ownerSec, renter_market: renterSec, quality: qualitySec, affordability: affordSec };

  function view() {
    var s = UI.load(FILES);
    var crumbs = T.trail('places', 'Colorado then and now');
    var title = 'Colorado then and now';
    if (!s.data) return T.head({ kind: 'brief', crumbs: crumbs, title: title }) + (s.error ? '<p class="callout">' + esc(s.error) + '</p>' : '<p role="status" class="note">Loading…</p>');
    var d = s.data.d;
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
      T.onThisPage([{ id: 'th-story', title: 'The short story' }].concat(shown.map(function (c) { return { id: 'th-' + c.id, title: c.hna_chapter.replace(/ \(.*\)$/, '') }; }), [{ id: 'th-next', title: 'Coming next' }]), true) +
      sec('th-story', 'The short story', story(d) + '<p class="note">Each chapter below follows the state study’s order and asks its question of every decade we have data for. A chapter appears only if it has at least four dated points.</p>') +
      shown.map(function (c) { return sec('th-' + c.id, c.question, '<p class="th-chapter">State study chapter: ' + esc(c.hna_chapter) + '</p>' + BUILDERS[c.id](c)); }).join('') +
      sec('th-next', 'Coming next', '<ul>' + (d.meta.not_yet || []).map(function (n) { return '<li><strong>' + esc(n.chapter) + '.</strong> ' + esc(n.why.replace(/\(IPUMS API key\)/, '(a free data account COHO is setting up)').replace(/block automated download/, 'cannot yet be downloaded automatically')) + '</li>'; }).join('') +
        '<li><strong>Laws on the timeline.</strong> Dated state housing laws, from the Division of Housing in 1970 to Proposition 123 in 2022, marked on these charts.</li></ul>') +
      T.next('Next', [{ href: '#/places/deep-dive?tab=history', label: 'Tax credit homes each year since 1987 →' }, { href: '#/research/brief/co-state-housing-study-2026', label: 'What Colorado’s first statewide housing study found', secondary: true }, { href: '#/places', label: 'Your town’s needs today', secondary: true }]);
  }

  var hub = Shell.views.places;
  Shell.views.places = function (params, parts) {
    return parts && parts[1] === 'then-and-now' ? view() : hub(params, parts);
  };
  global.LabCoHistory = { view: view, FILES: FILES, ROUTE: ROUTE, BUILDERS: BUILDERS };
})(window);
