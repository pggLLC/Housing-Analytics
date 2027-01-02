// Economic dashboard (#/places/economy): what money costs, what it costs to build here, whether the Colorado
// pipeline is growing and whether demand is holding, read from the public site's own data files. Colorado series
// come first; the national series the live economic-dashboard.html charts sit in a folded "United States" list
// under each section, labelled national and never compared with Colorado. Every section of the live page has a
// home here (qa/content-parity.json).
//
// Files (all Housing-Analytics data/, pinned in wave 0): fred-data.json, market/co-construction-labor-cost.json,
// market/aamd-denver-vacancy.json, market/colorado-foreclosure-performance.json, hmda/co-state-trends.json,
// census-acs-state.json, kalshi/prediction-market.json, polymarket-data.json, polymarket-curated.json and
// policy/policy-timeline.json. Changes from a year earlier use the live page's rule (yearAgoIndex): the last
// reading on or before the same date a year back, so a month FRED never published is not miscounted.
(function (global) {
  'use strict';
  // AAMD's quarter as "Q2 2026", with the file's vintage_note ("latest public", paul 29 Dec 2026) while AAMD
  // posts newer quarters for members only (data/market/aamd-denver-vacancy.json meta).
  function aamdQuarter(meta) {
    var q = String(meta && meta.vintage || '').replace(/^(\d{4})-(Q\d)$/, '$2 $1');
    return q && meta.vintage_note ? q + ', ' + meta.vintage_note : q;
  }

  var Shell = global.LabShell, T = global.LabTpl, UI = global.LabUI;
  var esc = Shell.esc, num = UI.num;
  var LIVE = 'https://cohoanalytics.com/';
  var LIVE_PAGE = LIVE + 'economic-dashboard.html';
  var FILES = {
    fred: 'data/fred-data.json', labor: 'data/market/co-construction-labor-cost.json', aamd: 'data/market/aamd-denver-vacancy.json',
    fc: 'data/market/colorado-foreclosure-performance.json', hmda: 'data/hmda/co-state-trends.json', census: 'data/census-acs-state.json',
    kalshi: 'data/kalshi/prediction-market.json', poly: 'data/polymarket-data.json', curated: 'data/polymarket-curated.json',
    timeline: 'data/policy/policy-timeline.json'
  };
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  // The national series of the live page, by section, with its titles corrected where they named the wrong
  // series (see the PR notes): units "thousands" and "$M" read as the live cards do.
  var US = {
    money: [
      ['DGS10', '10-year Treasury yield', 'pct', '', 'Permanent loans and tax-exempt bonds price off it.'],
      ['DGS2', '2-year Treasury yield', 'pct', '', 'Moves with what traders expect the Fed to do next.'],
      ['DFF', 'Effective federal funds rate', 'pct', '', 'The Federal Reserve’s policy rate, daily.'],
      ['MORTGAGE30US', '30-year fixed mortgage rate', 'pct', '', 'Freddie Mac weekly survey; sets homebuyer payments.'],
      ['SOFR', 'SOFR (Secured Overnight Financing Rate)', 'pct', '', 'Most construction loans float on it.'],
      ['BAA10Y', 'Moody’s Baa minus 10-year Treasury spread', 'pct', '', 'Extra yield lenders ask over Treasuries; wider means tighter credit.'],
      ['T10Y2Y', 'Yield curve (10-year minus 2-year)', 'pct', '', 'Below zero has come before most recessions.']
    ],
    build: [
      ['WPUIP231120', 'PPI: Net inputs to multifamily residential construction', 'index', '', 'Prices of the goods and services an apartment building uses.'],
      ['WPUIP2310001', 'PPI: Net inputs to new construction, goods', 'index', '', 'All new construction, goods only.'],
      ['WPUIP2312001', 'PPI: Net inputs to nonresidential construction, goods', 'index', '', 'Commercial and public building goods.'],
      ['WPUSI012011', 'PPI: Construction materials (special index)', 'index', '', 'Materials only, all construction.'],
      ['PCU331110331110', 'PPI: Iron and steel mills', 'index', '', 'Rebar, structural steel and framing.'],
      // FRED's own title for WPU0811: Lumber and Wood Products: Softwood Lumber (the old page's chart, content check gap 8).
      ['WPU0811', 'PPI: Softwood lumber (lumber and wood products)', 'index', '', 'Framing lumber.'],
      ['PCU327320327320', 'PPI: Ready-mix concrete', 'index', '', 'Foundations and slabs.'],
      ['PCU327310327310', 'PPI: Cement manufacturing', 'index', '', 'Cement, the binder in concrete and block.'],
      ['CES2000000008', 'Construction average hourly earnings (production and nonsupervisory workers)', 'usd', '', 'National trades pay.'],
      ['ECIALLCIV', 'Employment cost index (total compensation)', 'index', '', 'Wages and benefits, all civilian workers, quarterly.']
    ],
    pipeline: [
      ['HOUST', 'Housing starts', 'int', 'thousands', 'Homes started, yearly rate.'],
      ['PERMIT', 'Building permits', 'int', 'thousands', 'Homes permitted, yearly rate.'],
      ['HOUST5F', 'Multifamily starts (5+ units)', 'int', 'thousands', 'Apartment buildings started, yearly rate.'],
      ['PERMIT5', 'Multifamily permits (5+ units)', 'int', 'thousands', 'Apartment buildings permitted, yearly rate.'],
      ['UNDCONTSA', 'Units under construction', 'int', 'thousands', 'All homes being built now.'],
      ['COMPUTSA', 'U.S. housing completions (all homes)', 'int', 'thousands', 'Homes finished, yearly rate.'],
      ['HSN1F', 'New one-family houses sold', 'int', 'thousands', 'Turns first in a housing cycle.'],
      ['TLRESCONS', 'Construction spending: residential', 'int', '$M', 'Moves with the cycle, yearly rate.'],
      ['USCONS', 'Construction employment, national', 'int', 'thousands', 'Turns last in a housing cycle.']
    ],
    demand: [
      ['UNRATE', 'Unemployment rate', 'pct', '', 'United States, seasonally adjusted.'],
      ['PAYEMS', 'Nonfarm payrolls', 'int', 'thousands', 'Jobs in the United States.'],
      ['CIVPART', 'Labor force participation', 'pct', '', 'Adults working or looking for work.'],
      ['CES0500000003', 'Average hourly earnings', 'usd', '', 'All private workers.'],
      ['JTSJOL', 'Job openings (JOLTS)', 'int', 'thousands', 'Open jobs at month end.'],
      ['ICSA', 'Initial jobless claims', 'int', '', 'New unemployment claims each week.'],
      ['CPIAUCSL', 'CPI: All items', 'index', '', 'Consumer prices, the main inflation measure.'],
      ['CUUR0000SAH1', 'CPI: Shelter', 'index', '', 'Rent and owners’ housing costs.'],
      ['RRVRUSQ156N', 'Rental vacancy rate', 'pct', '', 'Share of rental homes empty, quarterly.'],
      ['RHORUSQ156N', 'Homeownership rate', 'pct', '', 'Share of households that own, quarterly.'],
      ['CSUSHPISA', 'Case-Shiller home price index', 'index', '', 'Repeat sales of the same homes.'],
      ['MSPUS', 'Median sales price of houses', 'usd', '', 'New houses sold, quarterly.']
    ]
  };
  var METROS = [
    ['COSTHPI', 'Colorado', null],
    ['ATNHPIUS19740Q', 'Denver metro', 'MEDDAYONMAR19740'],
    ['ATNHPIUS17820Q', 'Colorado Springs metro', 'MEDDAYONMAR17820'],
    ['ATNHPIUS22660Q', 'Fort Collins metro', 'MEDDAYONMAR22660'],
    ['ATNHPIUS24300Q', 'Grand Junction metro', 'MEDDAYONMAR24300']
  ];

  /* ── Series helpers ── */
  // The date COHO last saved the FRED file, for every FRED source line (format rule, 12 Nov: a dated source on every figure).
  function saved(fred) { var u = String(fred && fred.updated || '').slice(0, 10); return u ? ', saved ' + u : ''; }
  function fredLink(id) { return 'https://fred.stlouisfed.org/series/' + encodeURIComponent(id); }
  function link(text, href) { return /^https?:\/\//.test(String(href || '')) ? '<a href="' + esc(href) + '">' + esc(text) + '</a>' : esc(text); }
  // A series' readings, oldest first: [{ date, value }]. A series the fetcher marked unavailable reads as empty.
  function obs(fred, id) {
    var e = fred.series && fred.series[id];
    if (!e || !e.observations || (e.status && e.status !== 'ok')) return [];
    return e.observations.filter(function (o) { return o && o.date && o.value !== '.' && o.value != null && o.value !== ''; })
      .map(function (o) { return { date: o.date, value: Number(o.value) }; }).filter(function (o) { return isFinite(o.value); });
  }
  function freq(fred, id) { var e = fred.series[id]; return String(e && e.frequency || ''); }
  function dt(iso) { var d = String(iso).split('-'); return new Date(+d[0], +d[1] - 1, +(d[2] || 1)); }
  // The live page's rule: the last reading on or before the same day a year earlier.
  function yearAgoIndex(s, end) {
    end = end == null ? s.length - 1 : end;
    if (end < 1) return -1;
    var t = (+s[end].date.slice(0, 4) - 1) + s[end].date.slice(4, 10);
    for (var i = end - 1; i >= 0; i--) if (s[i].date <= t) return i;
    return -1;
  }
  function backIndex(s, months) {
    var d = dt(s[s.length - 1].date); d.setMonth(d.getMonth() - months);
    var t = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    for (var i = s.length - 2; i >= 0; i--) if (s[i].date <= t) return i;
    return -1;
  }
  function when(iso, f) {
    var d = dt(iso);
    if (/quarter/i.test(f || '')) return 'Q' + (Math.floor(d.getMonth() / 3) + 1) + ' ' + d.getFullYear();
    if (/annual/i.test(f || '')) return String(d.getFullYear());
    if (/daily|weekly/i.test(f || '')) return MON[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
    return MON[d.getMonth()] + ' ' + d.getFullYear();
  }
  function pct(v, dp) { return v == null || !isFinite(v) ? '—' : v.toFixed(dp == null ? 1 : dp) + '%'; }
  function signed(v, dp, unit) { return v == null || !isFinite(v) ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(dp == null ? 1 : dp) + (unit == null ? '%' : unit); }
  function fmtValue(v, fmt, units) {
    if (units === 'thousands') return num(v) + ' thousand';
    if (units === '$M') return Math.abs(v) >= 1000 ? '$' + (v / 1000).toLocaleString('en-US', { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + ' billion' : '$' + num(v) + ' million';
    if (fmt === 'pct') return v.toFixed(2).replace(/\.00$/, '') + '%';
    if (fmt === 'usd') return '$' + v.toLocaleString('en-US', { maximumFractionDigits: Math.abs(v) >= 100 ? 0 : 2, minimumFractionDigits: Math.abs(v) >= 100 ? 0 : 2 });
    if (fmt === 'int') return num(v);
    return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  // The change shown under a reading: points for a rate, per cent for anything else; "on a year" when a reading
  // a year back exists, otherwise against the reading before.
  function change(s, fmt) {
    if (s.length < 2) return null;
    var yi = yearAgoIndex(s), i = yi > -1 ? yi : s.length - 2, last = s[s.length - 1].value, base = s[i].value;
    var d = fmt === 'pct' ? last - base : (base ? (last / base - 1) * 100 : NaN);
    if (!isFinite(d)) return null;
    return { d: d, text: fmt === 'pct' ? signed(d, 2, ' pts') : signed(d), span: yi > -1 ? 'on a year' : 'on the reading before' };
  }
  function yoyPct(s) { var i = yearAgoIndex(s); return i < 0 || !s[i].value ? NaN : (s[s.length - 1].value / s[i].value - 1) * 100; }
  function pts(s, since) { return s.filter(function (o) { return !since || o.date >= since; }).map(function (o) { return [dt(o.date), o.value, o.date]; }); }
  // Daily and weekly readings drawn as each month's last one, so a long line stays light.
  function monthly(p) {
    var out = [], seen = {};
    for (var i = p.length - 1; i >= 0; i--) { var k = p[i][0].getFullYear() * 12 + p[i][0].getMonth(); if (!seen[k]) { seen[k] = 1; out.unshift(p[i]); } }
    return out;
  }

  /* ── A small chart card: one series, its latest reading, its change and its last 120 readings ── */
  function spark(values, label) {
    var W = 300, H = 84, lo = Math.min.apply(null, values), hi = Math.max.apply(null, values), span = (hi - lo) || 1;
    var d = values.map(function (v, i) { return (i ? 'L' : 'M') + (4 + i / Math.max(1, values.length - 1) * (W - 8)).toFixed(1) + ' ' + (6 + (1 - (v - lo) / span) * (H - 12)).toFixed(1); }).join('');
    var zero = lo < 0 && hi > 0 ? '<line x1="4" x2="' + (W - 4) + '" y1="' + (6 + (1 - (0 - lo) / span) * (H - 12)).toFixed(1) + '" y2="' + (6 + (1 - (0 - lo) / span) * (H - 12)).toFixed(1) + '" stroke="var(--grey)" stroke-dasharray="4,3"/>' : '';
    return '<svg class="econ-spark" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="' + esc(label) + '">' + zero +
      '<path d="' + d + '" fill="none" stroke="currentColor" stroke-width="2.25" vector-effect="non-scaling-stroke"/></svg>';
  }
  // The two ends of a sparkline, value and date, so a line with no scale still reads (Gemini round 2, question 8;
  // big visual pass 11-06).
  function ends(a, b) {
    return '<p class="econ-ends"><span><b>' + esc(a[0]) + '</b> ' + esc(a[1]) + '</span><span><b>' + esc(b[0]) + '</b> ' + esc(b[1]) + '</span></p>';
  }
  function card(fred, spec, geo) {
    var id = spec[0], title = spec[1], fmt = spec[2], units = spec[3], what = spec[4];
    var s = obs(fred, id), f = freq(fred, id);
    var head = '<h4><a href="' + esc(fredLink(id)) + '">' + esc(title) + '</a></h4>';
    if (!s.length) return '<li class="econ-card econ-off">' + head + '<p class="econ-v">Not in the data yet</p><p class="econ-what">' + esc(what) + ' FRED series ' + esc(id) + '.</p></li>';
    var last = s[s.length - 1], c = change(s, fmt), win = s.slice(-120);
    return '<li class="econ-card' + (geo === 'co' ? ' econ-co' : '') + '">' + head +
      '<p class="econ-v">' + esc(fmtValue(last.value, fmt, units)) + '</p>' +
      '<p class="econ-when">' + esc(when(last.date, f)) + (c ? ' · <span class="econ-d ' + (c.d > 0 ? 'up' : c.d < 0 ? 'down' : '') + '">' + esc(c.text) + '</span> ' + esc(c.span) : '') + '</p>' +
      spark(win.map(function (o) { return o.value; }), title + ': ' + win.length + ' readings, ' + when(win[0].date, f) + ' to ' + when(last.date, f) + ', latest ' + fmtValue(last.value, fmt, units)) +
      ends([fmtValue(win[0].value, fmt, units), when(win[0].date, f)], [fmtValue(last.value, fmt, units), when(last.date, f)]) +
      '<p class="econ-what">' + esc(what) + '</p></li>';
  }
  function usFold(fred, key, title, take) {
    var list = US[key];
    return '<details class="fold econ-us"><summary><span class="fold-title">' + esc(title) + ' (' + list.length + ' national series)</span>' +
      '<span class="fold-take">' + esc(take) + '</span></summary><div class="panel"><ul class="econ-cards">' +
      list.map(function (x) { return card(fred, x, 'us'); }).join('') + '</ul>' +
      '<p class="note">United States figures, shown for context and not compared with Colorado. Each line is the latest 120 readings: about ten years of a monthly series, two years of a weekly one, six months of a daily one.</p>' +
      '<p class="metric-source">' + link('Federal Reserve Bank of St. Louis (FRED)', 'https://fred.stlouisfed.org/') + '; each title links to its series.</p></div></details>';
  }
  function tiles(list) {
    return '<ul class="econ-tiles">' + list.filter(Boolean).map(function (t) {
      return '<li><span class="econ-tile-v">' + esc(t[0]) + '</span><span class="econ-tile-l">' + esc(t[1]) + '</span>' + (t[2] ? '<span class="econ-tile-s">' + t[2] + '</span>' : '') + '</li>';
    }).join('') + '</ul>';
  }
  function section(id, title, read, body) {
    return '<section class="econ-sec" id="' + id + '" tabindex="-1"><h2>' + esc(title) + '</h2>' + (read ? '<p class="econ-read">' + esc(read) + '</p>' : '') + body + '</section>';
  }
  function moved(d, up, down, flat) { return Math.abs(d) < 0.05 ? flat : d > 0 ? up : down; }

  /* ── 1. What money costs ── */
  function money(fred, since) {
    var t10 = obs(fred, 'DGS10'), m30 = obs(fred, 'MORTGAGE30US'), sofr = obs(fred, 'SOFR');
    if (!t10.length) return section('econ-money', 'What money costs', '', '<p class="callout">The rate series are not in the data yet.</p>');
    var l = t10[t10.length - 1].value, i3 = backIndex(t10, 3), i12 = yearAgoIndex(t10);
    var d3 = i3 > -1 ? l - t10[i3].value : NaN, d12 = i12 > -1 ? l - t10[i12].value : NaN;
    var read = 'The 10-year Treasury, which prices most permanent loans, is ' + pct(l, 2) + ': ' +
      (isFinite(d3) ? moved(d3, 'up ', 'down ', 'flat, ') + (Math.abs(d3) < 0.05 ? '' : Math.abs(d3).toFixed(2) + ' points ') + 'in three months' : '') +
      (isFinite(d12) ? ' and ' + moved(d12, 'up ', 'down ', 'flat ') + (Math.abs(d12) < 0.05 ? '' : Math.abs(d12).toFixed(2) + ' points ') + 'on a year.' : '.') +
      (d12 > 0.05 ? ' The same rents now carry a smaller loan.' : d12 < -0.05 ? ' The same rents now carry a larger loan.' : '');
    var chart = global.LabViz.timeLines({
      title: 'Borrowing costs since ' + since.slice(0, 4),
      // One table row per month: the lines end a month on different days (weekly mortgage, daily Treasuries).
      tableByMonth: true,
      answer: m30.length ? 'The 30-year mortgage is ' + pct(m30[m30.length - 1].value, 2) + ' (' + when(m30[m30.length - 1].date, 'weekly') + '); SOFR, the construction-loan base, is ' + (sofr.length ? pct(sofr[sofr.length - 1].value, 2) : 'not in the file') + '.' : '',
      series: [
        { label: '30-year mortgage', color: 'var(--rust)', points: monthly(pts(m30, since)) },
        { label: '10-year Treasury', color: 'var(--c-blue)', points: monthly(pts(t10, since)) },
        { label: '2-year Treasury', color: 'var(--c-purple)', dash: true, points: monthly(pts(obs(fred, 'DGS2'), since)) },
        { label: 'SOFR', color: 'var(--c-green)', points: monthly(pts(sofr, since)) },
        { label: 'Federal funds', color: 'var(--muted)', dash: true, points: monthly(pts(obs(fred, 'DFF'), since)) }
      ], fmt: function (v) { return v.toFixed(1) + '%'; },
      note: 'Each line is the last reading of each month. These are national rates: a Colorado deal borrows at them.',
      source: link('Freddie Mac', fredLink('MORTGAGE30US')) + ', ' + link('U.S. Treasury', fredLink('DGS10')) + ', ' + link('New York Fed', fredLink('SOFR')) + ' and ' + link('Federal Reserve', fredLink('DFF')) + ', via FRED' + saved(fred)
    });
    return section('econ-money', 'What money costs', read, chart +
      '<p>Equity prices move with rates too: see <a href="#/equity-pricing">tax credit equity prices</a>.</p>' +
      usFold(fred, 'money', 'Every rate and spread', 'Treasuries, the Fed’s rate, SOFR, mortgages, the credit spread and the yield curve.'));
  }

  /* ── 2. What it costs to build in Colorado ── */
  function build(fred, labor) {
    var cocons = obs(fred, 'COCONS'), sum = labor && labor.summary, wage = labor && labor.monthly && labor.monthly.SMU08000002000000003;
    var lastWage = wage && wage.observations[wage.observations.length - 1];
    // The file's own sentence gives the jobs change without saying it is not seasonally adjusted, beside a card that
    // is (paul 15 Nov, Deep dive fixes): the reading is put together here with both labelled.
    var read = sum && sum.period ? 'In ' + MONTH[+sum.period.slice(5, 7) - 1] + ' ' + sum.period.slice(0, 4) + ' (preliminary), Colorado construction hourly pay was ' + signed(sum.laborWageYoyPct) + ' on a year and construction jobs ' + signed(sum.employmentYoyPct) + ' (not seasonally adjusted); prices of inputs to apartment building (U.S.) were ' + signed(sum.materialsYoyPct) + '.' : '';
    var hist = labor && Array.isArray(labor.history) ? labor.history.filter(function (h) { return h.period >= '2019-01'; }) : [];
    var ser = function (k) { return hist.filter(function (h) { return h[k] != null; }).map(function (h) { return [dt(h.period + '-01'), h[k], h.period]; }); };
    var chart = hist.length ? global.LabViz.timeLines({
      title: 'Colorado construction pay and building material prices, change on a year',
      answer: sum ? 'In ' + MONTH[+sum.period.slice(5, 7) - 1] + ' ' + sum.period.slice(0, 4) + ' Colorado construction pay was ' + signed(sum.laborWageYoyPct) + ' on a year and apartment building inputs ' + signed(sum.materialsYoyPct) + '.' : '',
      series: [
        { label: 'Colorado construction hourly pay', color: 'var(--c-green)', points: ser('laborWageYoyPct') },
        { label: 'Colorado construction jobs', color: 'var(--c-blue)', dash: true, points: ser('employmentYoyPct') },
        { label: 'Apartment building inputs (U.S. price index)', color: 'var(--rust)', points: ser('materialsYoyPct') }
      ], fmt: function (v) { return (v > 0 ? '+' : '') + Math.round(v) + '%'; },
      note: 'Pay and jobs are Colorado (BLS, not seasonally adjusted; the latest months are preliminary). Material prices are U.S.-wide: no state price index exists.',
      source: link('BLS State and Metro Employment', 'https://www.bls.gov/sae/') + ' and ' + link('BLS Producer Price Index', fredLink('WPUIP231120')) + ', as gathered by COHO' + (labor && labor.generatedAt ? ', built ' + String(labor.generatedAt).slice(0, 10) : saved(fred))
    }) : '';
    var t = tiles([
      lastWage ? ['$' + lastWage.value.toFixed(2), 'Colorado construction hourly pay, ' + MON[+lastWage.period.slice(5, 7) - 1] + ' ' + lastWage.period.slice(0, 4) + (lastWage.preliminary ? ' (preliminary)' : ''), link('BLS CES', 'https://www.bls.gov/sae/')] : null,
      cocons.length ? [num(cocons[cocons.length - 1].value * 1000), 'Colorado construction jobs, ' + when(cocons[cocons.length - 1].date) + ', ' + signed(yoyPct(cocons)) + ' on a year (seasonally adjusted)', link('BLS via FRED', fredLink('COCONS'))] : null,
      sum ? [signed(sum.materialsYoyPct), 'Apartment building input prices on a year (U.S.)', link('BLS PPI via FRED', fredLink('WPUIP231120'))] : null
    ]);
    return section('econ-build', 'What it costs to build in Colorado', read, t + chart +
      '<ul class="econ-cards econ-co-cards">' + card(fred, ['COCONS', 'Colorado construction jobs', 'int', 'thousands', 'All construction employees in Colorado, seasonally adjusted.'], 'co') + '</ul>' +
      '<p>Trade-by-trade Colorado wages and every material price are on <a href="#/places/costs">construction costs</a>.</p>' +
      usFold(fred, 'build', 'National price indexes and pay', 'Producer prices for building inputs, steel, lumber and concrete, plus national trades pay.'));
  }

  /* ── 3. Is the Colorado pipeline growing? ── */
  function pipeline(fred, since) {
    var p = obs(fred, 'COBPPRIV');
    if (!p.length) return section('econ-pipeline', 'Is the Colorado pipeline growing?', '', '<p class="callout">Colorado permits are not in the data yet.</p>' + usFold(fred, 'pipeline', 'National starts, permits and completions', ''));
    var last = p[p.length - 1], ly = +last.date.slice(0, 4), lm = +last.date.slice(5, 7), now = 0, prev = 0;
    p.forEach(function (o) { var y = +o.date.slice(0, 4), m = +o.date.slice(5, 7); if (m <= lm) { if (y === ly) now += o.value; if (y === ly - 1) prev += o.value; } });
    var ytd = prev ? (now / prev - 1) * 100 : NaN, yi = yearAgoIndex(p), mo = yi > -1 ? (last.value / p[yi].value - 1) * 100 : NaN;
    var read = 'Colorado permitted ' + num(now) + ' homes from January to ' + MONTH[lm - 1] + ' ' + ly + ', ' + (isFinite(ytd) ? signed(ytd) + ' on the same months of ' + (ly - 1) : '') + '. ' +
      (ytd < -2 ? 'Fewer new homes means less competing lease-up, and a thinner contractor bench.' : ytd > 2 ? 'More new homes means more competing lease-up for a deal opening in two or three years.' : 'The pace is about level with last year.');
    var chart = global.LabViz.timeLines({
      title: 'Homes permitted in Colorado each month',
      answer: num(last.value) + ' in ' + MONTH[lm - 1] + ' ' + ly + (isFinite(mo) ? ', ' + signed(mo) + ' on ' + MONTH[lm - 1] + ' ' + (ly - 1) + '.' : '.'),
      series: [{ label: 'Homes permitted, all building types', color: 'var(--c-green)', points: pts(p, since) }], fmt: num,
      note: 'Monthly, not seasonally adjusted, so summers run high. County and town permits are in each place’s needs assessment.',
      source: link('Census Building Permits Survey, via FRED', fredLink('COBPPRIV')) + saved(fred)
    });
    return section('econ-pipeline', 'Is the Colorado pipeline growing?', read,
      tiles([[num(now), 'Colorado homes permitted, Jan–' + MON[lm - 1] + ' ' + ly, link('Census BPS via FRED', fredLink('COBPPRIV'))], [signed(ytd), 'Against the same months of ' + (ly - 1), link('Census BPS via FRED', fredLink('COBPPRIV'))]]) +
      chart + usFold(fred, 'pipeline', 'National starts, permits and completions', 'Starts, permits, homes under construction and finished, and the three housing-cycle readings.'));
  }

  /* ── 4. Is Colorado demand holding? ── */
  function demand(fred, aamd, fc, since) {
    var cour = obs(fred, 'COUR'), out = '';
    var jobs = cour.length ? global.LabViz.timeLines({
      title: 'Unemployment in Colorado',
      answer: 'Colorado’s unemployment rate is ' + pct(cour[cour.length - 1].value) + ' (' + when(cour[cour.length - 1].date) + ')' + (yearAgoIndex(cour) > -1 ? ', against ' + pct(cour[yearAgoIndex(cour)].value) + ' a year earlier.' : '.'),
      series: [{ label: 'Colorado', color: 'var(--pine)', points: pts(cour, since) }], fmt: function (v) { return v.toFixed(0) + '%'; },
      note: 'Seasonally adjusted. The U.S. rate is under the national readings below.', source: link('BLS Local Area Unemployment Statistics, via FRED', fredLink('COUR')) + saved(fred)
    }) : '';
    var m = aamd && aamd.metro, meta = aamd && aamd.meta || {};
    if (m) {
      var rows = Object.keys(aamd.counties || {}).map(function (k) { return { county: k, vac: aamd.counties[k].stabilized_vacancy_pct, rent: aamd.counties[k].average_rent }; });
      out += '<h3>Apartment vacancy in metro Denver</h3>' +
        '<p>Stabilized vacancy is ' + esc(pct(m.stabilized_vacancy_pct)) + ' in ' + esc(aamdQuarter(meta)) + ', against ' + esc(pct(m.stabilized_vacancy_prior_quarter_pct)) + ' the quarter before and ' + esc(pct(m.stabilized_vacancy_year_ago_pct)) + ' a year earlier. Counting buildings still leasing up, it is ' + esc(pct(m.overall_vacancy_pct)) + '.</p>' +
        tiles([[pct(m.stabilized_vacancy_pct), 'Stabilized vacancy', ''], [pct(m.overall_vacancy_pct), 'Including lease-up', ''], ['$' + num(m.average_rent), 'Average asking rent (' + '$' + num(m.average_rent_year_ago) + ' a year earlier)', ''],
          ['$' + num(m.average_concession), 'Average concession a month (' + pct(m.concession_pct_of_gross_rent) + ' of rent)', ''], [signed(m.effective_rent_yoy_pct), 'Rent after concessions, on a year', '']]) +
        UI.table('econ-aamd', 'Stabilized vacancy and average rent by county, metro Denver', [
          { key: 'county', label: 'County' }, { key: 'vac', label: 'Stabilized vacancy', num: true, fmt: function (v) { return pct(v); }, tip: 'Share of units empty in buildings past lease-up.' },
          { key: 'rent', label: 'Average rent', num: true, fmt: function (v) { return '$' + num(v); }, tip: 'Gross asking rent; does not take concessions off.' }], rows, { noun: 'counties', placeholder: 'County' }) +
        '<p class="metric-source">' + link(meta.source || 'Apartment Association of Metro Denver', meta.source_url) + ', ' + esc(aamdQuarter(meta)) + '. Next report expected ' + esc(String(meta.next_expected_update || '').replace(/^(\d{4})-(Q\d)$/, '$2 $1')) + '.</p>';
    }
    var act = obs(fred, 'ACTLISCOUCO'), cut = obs(fred, 'PRIREDCOUCO');
    if (act.length) {
      out += global.LabViz.timeLines({
        title: 'Colorado homes for sale and price cuts',
        answer: num(act[act.length - 1].value) + ' homes listed in ' + when(act[act.length - 1].date) + ' (' + signed(yoyPct(act)) + ' on a year)' + (cut.length ? ', ' + num(cut[cut.length - 1].value) + ' of them with a price cut.' : '.'),
        series: [{ label: 'Active listings', color: 'var(--c-blue)', points: pts(act, since) }, { label: 'Listings with a price cut', color: 'var(--rust)', dash: true, points: pts(cut, since) }], fmt: num,
        note: 'More listings and more cuts mean a softer for-sale market: easier for buyers, slower for a for-sale project.',
        source: link('Realtor.com, via FRED', fredLink('ACTLISCOUCO')) + saved(fred)
      });
    }
    var hpRows = METROS.map(function (x) {
      var s = obs(fred, x[0]); if (!s.length) return null;
      var dm = x[2] ? obs(fred, x[2]) : [], di = dm.length ? yearAgoIndex(dm) : -1;
      return { area: x[1], idx: s[s.length - 1].value, q: when(s[s.length - 1].date, 'quarterly'), yoy: Math.round(yoyPct(s) * 10) / 10, dom: dm.length ? dm[dm.length - 1].value : null, domY: di > -1 ? dm[di].value : null, id: x[0] };
    }).filter(Boolean);
    if (hpRows.length) {
      var up = hpRows.slice(1).sort(function (a, b) { return b.yoy - a.yoy; });
      out += '<h3>Home prices by metro</h3><p>Over the last year, ' + esc(up.map(function (r) { return r.area.replace(' metro', '') + ' ' + signed(r.yoy); }).join(', ')) + '; Colorado as a whole ' + esc(signed(hpRows[0].yoy)) + '. Days on market are the median for homes listed that month.</p>' +
        UI.table('econ-hpi', 'House price index and days on market, Colorado and four metros', [
          { key: 'area', label: 'Area', href: function (r) { return fredLink(r.id); } },
          { key: 'yoy', label: 'Price change on a year', num: true, fmt: function (v) { return signed(v); }, tip: 'FHFA all-transactions house price index against the same quarter a year earlier.' },
          { key: 'q', label: 'Quarter' },
          { key: 'dom', label: 'Days on market', num: true, tip: 'Realtor.com median days on market, latest month.' },
          { key: 'domY', label: 'A year earlier', num: true }], hpRows, { noun: 'areas', placeholder: 'Area' }) +
        '<p class="metric-source">' + link('FHFA house price index', 'https://www.fhfa.gov/data/hpi') + ' and ' + link('Realtor.com', fredLink('MEDDAYONMAR19740')) + ', via FRED' + saved(fred) + '.</p>';
    }
    if (fc && fc.series) {
      var fs = function (k) { var s = fc.series[k]; return s ? s.points.filter(function (x) { return !x.suppressed && x.value_pct != null && x.year >= 2015; }).map(function (x) { return [new Date(x.year, (x.quarter - 1) * 3, 1), x.value_pct, x.period]; }) : []; };
      var sd = fs('serious_delinquency_pct'), ed = fs('early_delinquency_pct'), fp = fs('foreclosure_process_pct');
      out += global.LabViz.timeLines({
        title: 'Colorado mortgages behind on payments',
        answer: sd.length ? pct(ed[ed.length - 1][1]) + ' of Colorado mortgages were 30 to 89 days late in ' + sd[sd.length - 1][2].replace(/^(\d{4})(Q\d)$/, '$2 $1') + ', ' + pct(sd[sd.length - 1][1]) + ' were 90 days or more and ' + pct(fp[fp.length - 1][1]) + ' were in foreclosure.' : '',
        series: [{ label: '30–89 days late', color: 'var(--c-amber)', points: ed }, { label: '90 days or more', color: 'var(--rust)', points: sd }, { label: 'In foreclosure', color: 'var(--pine)', dash: true, points: fp }],
        fmt: function (v) { return v.toFixed(1) + '%'; }, note: 'Share of active mortgages, statewide, quarterly. Rising late payments come before foreclosures and soften the for-sale market.',
        source: link(fc.meta.source, fc.meta.source_landing_url) + ', data through ' + esc(fc.meta.data_through)
      });
    }
    var read = cour.length && m ? 'Colorado unemployment is ' + pct(cour[cour.length - 1].value) + ' and metro Denver apartments are ' + pct(m.stabilized_vacancy_pct) + ' vacant once leased up, with concessions worth ' + pct(m.concession_pct_of_gross_rent) + ' of rent: renters are there, but owners are paying to keep them.' : '';
    // Folds shut behind its title and the one-line reading (paul, 10 Nov: phone length).
    var body = jobs + out + usFold(fred, 'demand', 'National jobs, prices and housing', 'U.S. unemployment, payrolls, pay, openings, claims, consumer prices, vacancy, ownership and home prices.');
    if (global.LabTpl && global.LabTpl.fold) return '<section class="econ-sec" id="econ-demand" tabindex="-1">' + global.LabTpl.fold(esc('Is Colorado demand holding?'), esc(read || 'Jobs, unemployment, apartment vacancy and late mortgage payments in Colorado.'), body, { id: 'econ-demand-h' }) + '</section>';
    return section('econ-demand', 'Is Colorado demand holding?', read, body);
  }

  /* ── 5. Census snapshot (Colorado) ── */
  function census(c) {
    var r = c && (c.data || []).filter(function (x) { return x.state_fips === '08'; })[0];
    if (!r) return section('econ-census', 'Census snapshot', '', '<p class="callout">The Census state file did not load.</p>');
    var renters = r.occupied_housing_units ? r.renter_occupied / r.occupied_housing_units * 100 : null;
    var built = r.housing_units_year_built_total ? r.built_2020_or_later / r.housing_units_year_built_total * 100 : null;
    // Built 2010 or later, as the old page showed it (js/census-geo.js newer_stock_share: B25034 2010 to 2019 plus 2020 on).
    var built10 = r.housing_units_year_built_total && r.built_2010_to_2019 != null ? (r.built_2020_or_later + r.built_2010_to_2019) / r.housing_units_year_built_total * 100 : null;
    // Each tile links its own profile table on data.census.gov, as the old page's tiles did (js/census-geo.js censusTableUrl).
    var tbl = function (t) { return link('ACS ' + (r.year - 4) + '–' + r.year + ', table ' + t, 'https://data.census.gov/table/ACSDP5Y' + r.year + '.' + t + '?g=0400000US08'); };
    return section('econ-census', 'Census snapshot', 'The households every rate and cost on this page is tested against: Colorado, ACS ' + (r.year - 4) + '–' + r.year + '.',
      tiles([[num(r.population_total), 'People', tbl('DP05')], ['$' + num(r.median_household_income), 'Median household income', tbl('DP03')], ['$' + num(r.median_gross_rent), 'Median gross rent', tbl('DP04')],
        ['$' + num(r.median_home_value), 'Median home value (lags the market)', tbl('DP04')], [pct(renters), 'Households that rent', tbl('DP04')],
        built10 != null ? [pct(built10), 'Homes built 2010 or later', tbl('DP04')] : null, [pct(built), 'Homes built 2020 or later', tbl('DP04')]]) +
      '<p>' + link('Colorado’s full profile on data.census.gov', 'https://data.census.gov/profile?g=0400000US08') + '.</p>' +
      '<p>County, city and town figures are in each place’s <a href="#/places">needs assessment</a> and in <a href="#/places/county-costs">housing costs by county</a>.</p>' +
      '<p class="metric-source">' + link('U.S. Census Bureau API, ACS 5-year', 'https://www.census.gov/data/developers/data-sets/acs-5year.html') + ' (tables B01001, B19013, B25064, B25077, B25003, B25034), pulled ' + esc(String(c.meta.pulled_at_utc || '').slice(0, 10)) + '.</p>');
  }

  /* ── 6. Mortgage credit access (HMDA) ── */
  function credit(h) {
    if (!h || !h.years) return section('econ-credit', 'Mortgage credit access: statewide trends', '', '<p class="callout">The HMDA file did not load.</p>');
    var ys = Object.keys(h.years).sort(), ly = ys[ys.length - 1], py = ys[ys.length - 2], L = h.years[ly], P = py ? h.years[py] : null;
    var delta = function (a, b) { return a != null && b ? signed((a / b - 1) * 100) : '—'; };
    var M = [
      ['Originations', function (y) { return y.originations; }, num, function () { return delta(L.originations, P && P.originations); }],
      ['Denial rate', function (y) { return y.denial_rate * 100; }, function (v) { return pct(v); }, function () { return P ? signed((L.denial_rate - P.denial_rate) * 100, 1, ' pts') : '—'; }],
      ['Mean loan amount', function (y) { return y.mean_loan_amount_usd; }, function (v) { return '$' + num(v); }, function () { return delta(L.mean_loan_amount_usd, P && P.mean_loan_amount_usd); }],
      ['Multifamily originations', function (y) { return y.multifamily && y.multifamily.originations; }, num, function () { return delta(L.multifamily && L.multifamily.originations, P && P.multifamily && P.multifamily.originations); }]
    ];
    var cards = M.map(function (m) {
      var vals = ys.map(function (y) { return m[1](h.years[y]); });
      return '<li class="econ-card econ-co"><h4>' + esc(m[0]) + '</h4><p class="econ-v">' + esc(m[2](m[1](L))) + '</p><p class="econ-when">' + esc(ly) + ' · <span class="econ-d">' + esc(m[3]()) + '</span> on ' + esc(py) + '</p>' +
        spark(vals, m[0] + ' in Colorado, ' + ys[0] + ' to ' + ly + ': ' + vals.map(function (v, i) { return ys[i] + ' ' + m[2](v); }).join(', ')) +
        (vals[0] != null && vals[vals.length - 1] != null ? ends([m[2](vals[0]), ys[0]], [m[2](vals[vals.length - 1]), ly]) : '') +
        '<p class="econ-what">' + esc(ys[0] + ' to ' + ly + ', one point a year.') + '</p></li>';
    }).join('');
    var dr = L.denial_rate * 100, drp = P ? P.denial_rate * 100 : null;
    return section('econ-credit', 'Mortgage credit access: statewide trends',
      'Colorado lenders made ' + num(L.originations) + ' home loans in ' + ly + ' and turned down ' + pct(dr) + ' of applications' + (drp != null ? ' (' + pct(drp) + ' in ' + py + ')' : '') + '. Tighter credit, with more denials and fewer loans, tends to come before slower apartment starts.',
      '<ul class="econ-cards">' + cards + '</ul>' +
      '<p class="metric-source">' + link('CFPB HMDA Data Browser', 'https://ffiec.cfpb.gov/data-browser/') + ', Colorado, ' + esc(ys[0]) + '–' + esc(ly) + '. Checked monthly; built ' + esc(String(h.meta.generated_at || '').slice(0, 10)) + '.</p>');
  }

  /* ── 7. Market odds (Kalshi and Polymarket) ── */
  function strikeOf(name) { var h = /above\s+\$?([\d.,]+)/i.exec(String(name || '')); if (!h) return null; var n = parseFloat(h[1].replace(/,/g, '')); return isFinite(n) ? n : null; }
  // The live page's check: on an "above X" ladder a lower line can never be less likely than a higher one. When
  // the prices say otherwise, none of that ladder's lines is shown.
  function ladderChecked(outs) {
    var k = outs.map(function (o) { return strikeOf(o.name); });
    if (outs.length < 2 || k.some(function (x) { return x == null; })) return outs;
    var groups = {}, broken = {};
    outs.forEach(function (o, i) { var g = String(o.name).replace(/above\s+\$?[\d.,]+/i, 'above #'); (groups[g] = groups[g] || []).push(i); });
    Object.keys(groups).forEach(function (g) {
      var pr = groups[g].map(function (i) { return { k: k[i], p: outs[i].prob }; }).filter(function (x) { return typeof x.p === 'number' && isFinite(x.p); }).sort(function (a, b) { return a.k - b.k; });
      if (!pr.every(function (x, j) { return j === 0 || x.p <= pr[j - 1].p; })) groups[g].forEach(function (i) { broken[i] = 1; });
    });
    return outs.map(function (o, i) { return broken[i] ? { name: o.name, prob: null, thin: true } : o; });
  }
  function bars(rows) {
    if (!rows.length) return '';
    // Each bar is drawn on the same 0 to 100% scale, so a 13% line is a short bar on every card.
    return '<ul class="econ-odds-bars">' + rows.map(function (r) {
      return '<li' + (r.settled ? ' class="econ-settled"' : '') + '><span class="econ-odds-l">' + esc(r.label) + '</span><span class="econ-odds-bar"><span style="width:' + (r.settled ? 0 : Math.max(0, Math.min(100, Math.round((r.prob || 0) * 100)))) + '%"></span></span><span class="econ-odds-p">' + (r.settled ? 'Settled' : Math.round(r.prob * 100) + '%') + '</span></li>';
    }).join('') + '</ul>';
  }
  // Kalshi's market title is the question for one line of the ladder, often not the headline line. Ask the
  // question for the line the card leads with, so the headline and the question name the same figure (audit
  // CX-42: "Above 28,000 91%" over "be above 30,000?"). A title with no "above X" to restate is left off.
  function oddsQuestion(title, line) {
    var t = String(title || ''), k = String((line && line.name) || '').replace(/^\s*above\s+/i, '');
    if (!k || !/above\s+\$?[\d.,]+\s*[MK%]?/i.test(t)) return '';
    return t.replace(/above\s+\$?[\d.,]+\s*[MK%]?/i, 'above ' + k);
  }
  function kalshi(k) {
    if (!k || !Array.isArray(k.items) || !k.items.length) return '<p class="note">Kalshi odds are not in the data yet. They are saved weekly.</p>';
    var quiet = [];
    var cards = k.items.map(function (it) {
      var mk = it.market || {}, outs = ladderChecked(it.outcomes || []);
      var priced = outs.filter(function (o) { return typeof o.prob === 'number' && isFinite(o.prob); });
      if (!priced.length) { quiet.push(link(it.label || it.metric, mk.url)); return ''; }
      var even = priced.filter(function (o) { return o.prob >= 0.5; });
      var top = even.length ? even.slice().sort(function (a, b) { return a.prob - b.prob; })[0] : priced.slice().sort(function (a, b) { return b.prob - a.prob; })[0];
      var un = outs.length - priced.length;
      var co = /^colorado/.test(it.metric);
      // One layout for every card: where, title, headline line, bars, then the small print in a fixed order.
      return '<li class="econ-odds-card"><p class="econ-odds-where">' + (co ? 'Colorado' : 'U.S.') + '</p><h4>' + esc(it.label || it.metric) + '</h4>' +
        '<p class="econ-v">' + esc(top.name) + ' <span class="econ-odds-top">' + Math.round(top.prob * 100) + '%</span></p>' +
        bars(priced.map(function (o) { return { label: o.name, prob: o.prob }; })) +
        '<div class="econ-odds-foot">' + (oddsQuestion(mk.title, top) ? '<p class="econ-what">' + esc(oddsQuestion(mk.title, top)) + '</p>' : '') +
        (it.note ? '<p class="econ-what">' + esc(it.note) + '</p>' : '') +
        (un ? '<p class="econ-what">' + (un === 1 ? '1 more line is' : un + ' more lines are') + ' not shown: buyers and sellers are more than 10 points apart, or the prices contradict each other.</p>' : '') +
        '<p class="econ-what">' + (mk.closes ? 'Trading closes ' + esc(when(mk.closes.slice(0, 10), 'daily')) + '. ' : '') + link('View on Kalshi', mk.url) + '</p></div></li>';
    }).join('');
    var co = k.items.filter(function (i) { return /^colorado/.test(i.metric); }).length;
    return '<p>What Kalshi traders pay on upcoming housing figures: ' + (co ? co + ' Colorado figures first (home prices and permits), then ' : '') + 'the year’s highest 30-year mortgage rate and monthly U.S. starts, permits, home prices and rents. A line’s price is the odds the figure lands above it.</p>' +
      '<ul class="econ-odds-grid">' + cards + '</ul>' +
      (quiet.length ? '<p class="note">Too few trades this week for a reading on: ' + quiet.join('; ') + '.</p>' : '') +
      '<p class="metric-source">' + link('Kalshi', 'https://kalshi.com') + ', a U.S. exchange regulated by the CFTC (Commodity Futures Trading Commission). Saved weekly; updated ' + esc(when(String(k.updated).slice(0, 10), 'daily')) + '.</p>';
  }
  function parse(ev) {
    return (ev && ev.markets || []).map(function (m) {
      var pr = [0, 0]; try { pr = JSON.parse(m.outcomePrices); } catch (e) { pr = []; }
      if (!Array.isArray(pr)) pr = [];
      var n = pr.map(Number).filter(function (x) { return !isNaN(x); });
      // priced: the Yes price could be read. A missing one is still counted as 0 in prob, as before,
      // so only cards that check priced (binary) change.
      return { q: m.groupItemTitle || m.question || '', prob: parseFloat(pr[0]) || 0, priced: isFinite(parseFloat(pr[0])), settled: n.length > 1 && Math.max.apply(null, n) >= 0.999 && Math.min.apply(null, n) <= 0.001, vol: parseFloat(m.volume) || 0 };
    }).sort(function (a, b) { return b.prob - a.prob; });
  }
  function vol(ms) { var v = ms.reduce(function (s, m) { return s + m.vol; }, 0); return v >= 1e6 ? '$' + (v / 1e6).toFixed(1) + 'M' : v >= 1e3 ? '$' + Math.round(v / 1e3) + 'K' : '$' + Math.round(v); }
  // One card per curated event, drawn by its role as the live page draws it.
  function polyCard(e, ev) {
    var ms = parse(ev), all = ms.length && ms.every(function (m) { return m.settled; }), body = '', head = '';
    var has = function (w) { return ms.reduce(function (t, m) { return t + (m.q.toLowerCase().indexOf(w) > -1 ? m.prob : 0); }, 0); };
    if (!ms.length) body = '<p class="econ-what">No prices in the data yet.</p>';
    // A binary market whose Yes price can't be read shows Unavailable, never made-up 0% yes, 100% no odds.
    else if (e.role === 'binary' && !ms[ms.length - 1].priced) { head = 'Unavailable'; body = '<p class="econ-what">Unavailable: no readable price in the data yet.</p>'; }
    else if (e.role === 'recession' || e.role === 'binary' || e.role === 'up-down') {
      var y = e.role === 'up-down' ? (ms.filter(function (m) { return /up/i.test(m.q); })[0] || ms[0]).prob : ms[ms.length - 1].prob;
      // A recession market shows both sides, Yes and No, as the old page did (No is 1 less Yes there too).
      // A binary market (one Yes/No question, such as mortgage delinquency) is drawn the same way,
      // but never fills the Colorado recession tile.
      head = all ? 'Settled' : Math.round(y * 100) + '% ' + (e.role === 'up-down' ? 'up' : 'yes, ' + Math.round((1 - y) * 100) + '% no');
      body = bars([{ label: e.role === 'up-down' ? 'Up' : 'Yes', prob: y, settled: all }].concat(e.role === 'recession' || e.role === 'binary' ? [{ label: 'No', prob: 1 - y, settled: all }] : []));
    } else if (e.role === 'fed-decision-pair') {
      var hold = ms.filter(function (m) { return /no change/i.test(m.q); })[0];
      head = all ? 'Settled' : hold ? Math.round(hold.prob * 100) + '% hold' : '';
      body = hold && !all ? bars([{ label: 'Hold', prob: hold.prob }, { label: 'Raise', prob: has('increase') }, { label: 'Cut', prob: has('decrease') }]) : '';
    } else if (e.role === 'brackets') {
      var pre = e.prefix || '', shown = ms.filter(function (m) { return !m.settled && m.prob >= 0.05; }), st = ms.filter(function (m) { return m.settled; }).length, ls = ms.length - shown.length - st;
      var lab = function (q) { return pre + (pre ? q.charAt(0).toLowerCase() + q.slice(1) : q); };
      body = bars((shown.length || st < ms.length ? shown : ms).map(function (m) { return { label: lab(m.q), prob: m.prob, settled: m.settled }; })) +
        ((ls || st) ? '<p class="econ-what">' + esc([ls ? (ls === 1 ? '1 more open line is' : ls + ' more open lines are') + ' under 5%.' : '', st ? (st === 1 ? '1 line has' : st + ' lines have') + ' already settled.' : ''].join(' ').trim()) + '</p>' : '');
    } else {
      var label = function (q) { return q.replace(/Will there be exactly /i, '').replace(/ Federal Reserve.*$/i, '').replace(/^Fed decision in [A-Za-z]+:\s*/i, '').replace(/Will inflation /i, '').replace(/ in 2026\??/i, '').replace(/\?$/, '').trim(); };
      var open = ms.filter(function (m) { return !m.settled; });
      if (e.role === 'fed-decision') { var nc = ms.filter(function (m) { return /no change/i.test(m.q); })[0]; head = all ? 'Settled' : nc ? Math.round(nc.prob * 100) + '% hold' : ''; }
      else if (e.role === 'inflation') { var g4 = ms.filter(function (m) { return /4\s?%/.test(m.q) && !/4\.\d/.test(m.q); })[0]; var lv = g4 && !g4.settled ? g4 : open[0]; head = lv ? Math.round(lv.prob * 100) + '% ' + label(lv.q).toLowerCase() : 'Settled'; }
      else if (open.length) head = label(open[0].q) + ' (' + Math.round(open[0].prob * 100) + '%)';
      body = bars(ms.slice(0, 8).map(function (m) { return { label: label(m.q), prob: m.prob, settled: m.settled }; }));
    }
    return '<li class="econ-odds-card"><p class="econ-badge" style="border-color:' + esc(/^#[0-9a-f]{3,6}$/i.test(e.color || '') ? e.color : 'var(--muted)') + '">' + esc(e.badge || '') + '</p><h4>' + esc(e.label) + '</h4>' +
      (head ? '<p class="econ-v">' + esc(head) + '</p>' : '') + '<p class="econ-what">' + esc(e.description || '') + '</p>' + body +
      '<p class="econ-what">' + (ms.length ? 'Traded ' + esc(vol(ms)) + '. ' : '') + link('View on Polymarket', 'https://polymarket.com/event/' + encodeURIComponent(e.slug)) + '</p></li>';
  }
  function polymarket(p, c) {
    if (!p || !c || !p.events) return '<p class="note">Polymarket odds are not in the data yet. They are saved daily.</p>';
    var live = (c.events || []).filter(function (e) { return p.events[e.slug]; });
    var dropped = (c.events || []).length - live.length;
    var first = function (role) { return live.filter(function (e) { return e.role === role; }).map(function (e) { return { e: e, ms: parse(p.events[e.slug]) }; }).filter(function (x) { return x.ms.length && !x.ms.every(function (m) { return m.settled; }); })[0]; };
    var rec = first('recession'), inf = first('inflation'), infLine = inf && (inf.ms.filter(function (m) { return /4\s?%/.test(m.q) && !/4\.\d/.test(m.q) && !m.settled; })[0] || inf.ms.filter(function (m) { return !m.settled; })[0]);
    var SECT = [['fed', 'Federal Reserve and interest rates'], ['mortgage', 'Mortgage rates'], ['growth', 'Recession risk and economic growth'], ['labor', 'Employment and labor market']];
    return '<p>Polymarket prices are crowd odds on national outcomes that reach Colorado deals through rates, building costs and jobs. They are not forecasts and not advice.</p>' +
      '<h3>Colorado real estate and affordability impact</h3>' +
      '<p>Two national odds read for a Colorado deal: inflation pushes building costs, and a recession slows starts and tax credit deal flow.</p>' +
      tiles([
        ['Construction cost pressure: ' + (infLine ? (infLine.prob > 0.5 ? 'high' : 'moderate') : 'unavailable'), infLine ? 'Odds inflation goes ' + infLine.q.replace(/Will inflation /i, '').replace(/ in 2026\??/i, '').toLowerCase() + ' in 2026: ' + Math.round(infLine.prob * 100) + '%' : 'No open inflation line', ''],
        ['Recession risk: ' + (rec ? Math.round(rec.ms[rec.ms.length - 1].prob * 100) + '%' : 'unavailable'), rec ? rec.e.label.replace(/\?$/, '') : 'No open recession market', '']
      ]) +
      SECT.map(function (s) {
        var es = live.filter(function (e) { return e.section === s[0]; });
        return es.length ? '<h3>' + esc(s[1]) + '</h3><ul class="econ-odds-grid">' + es.map(function (e) { return polyCard(e, p.events[e.slug]); }).join('') + '</ul>' : '';
      }).join('') +
      '<p class="metric-source">' + link('Polymarket', 'https://polymarket.com') + ' public market data, saved daily; updated ' + esc(when(String(p.updated).slice(0, 10), 'daily')) + '.' + (dropped ? ' ' + dropped + (dropped === 1 ? ' market has' : ' markets have') + ' settled and dropped out of the file.' : '') + '</p>';
  }

  /* ── 8. Policy and economic milestones ── */
  function timeline(t) {
    if (!t || !Array.isArray(t.events)) return section('econ-timeline', 'Policy and economic milestones', '', '<p class="callout">Policy timeline unavailable: the file did not load.</p>');
    var today = new Date().toISOString().slice(0, 10);
    return section('econ-timeline', 'Policy and economic milestones', 'Events that moved rates, costs and housing money since 2020. History for context, not a list of programs open today.',
      '<details class="fold"><summary><span class="fold-title">Read the timeline and official sources</span><span class="fold-take">' + t.events.length + ' events, each with its source.</span></summary><div class="panel"><ol class="econ-timeline">' + t.events.map(function (e) {
        var st = e.date < today ? 'historical' : e.status;
        return '<li><p class="econ-when">' + esc(e.date) + ' · ' + esc(st) + '</p><p><strong>' + link(e.title, e.source_url) + '</strong></p><p>' + esc(e.detail) + '</p><p class="econ-what">' + esc(e.verified ? 'Source checked ' + e.verified : 'Not independently verified — ' + (e.note || '')) + '</p></li>';
      }).join('') + '</ol></div></details><p class="metric-source">COHO policy timeline, as of ' + esc(t.meta && t.meta.as_of || '') + '. Current tax credit status is on <a href="#/legislation">legislation</a>.</p>');
  }

  /* ── 9. About this data ── */
  function about(fred) {
    var list = function (k) { return US[k].map(function (x) { return x[0] + ' (' + x[1] + ')'; }).join(', '); };
    return section('econ-about', 'About this data', '',
      '<p><strong>What this page is.</strong> The rates, costs, jobs and supply figures that move affordable housing deals in Colorado, each from a daily saved copy of its source, not a live feed. Pair the rate lines with the <a href="#/deal-calculator">deal calculator</a> before locking an interest rate, and check the consumer price lines against the operating cost growth in a 30-year pro forma.</p>' +
      '<p><strong>What it is not.</strong> A trading screen, a forecast or underwriting advice. FRED revises some past values. Prediction-market odds are prices set by traders, not forecasts from an agency or economist.</p>' +
      '<details class="fold"><summary><span class="fold-title">Sources and method</span><span class="fold-take">Every series by section, and how changes are worked out.</span></summary><div class="panel"><h3>Data sources by section</h3><ul class="econ-src">' +
      '<li><strong>What money costs</strong>: Federal Reserve, U.S. Treasury, New York Fed, Freddie Mac and Moody’s via ' + link('FRED', 'https://fred.stlouisfed.org/') + ': ' + esc(list('money')) + '.</li>' +
      '<li><strong>What it costs to build</strong>: ' + link('BLS State and Metro Employment', 'https://www.bls.gov/sae/') + ' (Colorado construction pay and jobs, series SMU08000002000000003 and SMU08000002000000001), COCONS, and BLS producer prices via FRED: ' + esc(list('build')) + '.</li>' +
      '<li><strong>Pipeline</strong>: ' + link('Census Building Permits Survey', 'https://www.census.gov/construction/bps/') + ' (COBPPRIV) and Census and HUD via FRED: ' + esc(list('pipeline')) + '.</li>' +
      '<li><strong>Demand</strong>: BLS (COUR), ' + link('Apartment Association of Metro Denver', 'https://www.aamdhq.org/') + ', Realtor.com (ACTLISCOUCO, PRIREDCOUCO, median days on market), ' + link('FHFA house price index', 'https://www.fhfa.gov/data/hpi') + ', ' + link('FHFA National Mortgage Database', 'https://www.fhfa.gov/data/nmdb') + ', and via FRED: ' + esc(list('demand')) + '.</li>' +
      '<li><strong>Census snapshot</strong>: ' + link('U.S. Census Bureau ACS 5-year estimates', 'https://www.census.gov/data/developers/data-sets/acs-5year.html') + ', Colorado.</li>' +
      '<li><strong>Mortgage credit</strong>: ' + link('CFPB HMDA Data Browser', 'https://ffiec.cfpb.gov/data-browser/') + ', Colorado, every year since 2018.</li>' +
      '<li><strong>Market odds</strong>: ' + link('Kalshi', 'https://kalshi.com') + ' (saved weekly) and ' + link('Polymarket', 'https://polymarket.com') + ' (saved daily).</li></ul>' +
      '<h3>Methodology</h3>' +
      '<p>FRED series are checked daily and read from a saved copy (this one updated ' + esc(String(fred.updated || '').slice(0, 10)) + '). Each small chart shows the latest 120 readings of its series. A change “on a year” compares the latest reading with the last one on or before the same date a year earlier, so a month that was never published (October 2025, during the federal shutdown) is not counted as a year. A series without a reading a year back is compared with the reading before, and says so. Rates change in points; everything else in per cent.</p>' +
      '<h3 id="econ-method-areas">Regions and counties</h3>' +
      '<p>The six regions are the site’s own groups of Colorado’s 64 counties; each region card lists its counties. A region’s homes permitted add up its counties in Census’s county year-to-date permit files, and a change on a year is shown only when both periods have at least 50 homes. Its unemployment rate is each county’s 2025 average (BLS LAUS) weighted by the county’s households (ACS 5-year). Apartment vacancy is CHFA’s survey of stabilized market-rate apartments; a survey area counts toward the county CHFA lists first for it, and a region shows the range across its survey areas, never an average. Homes for sale (Realtor.com) add up, and their change on a year is rebuilt from each county’s own. Loans turned down are denials over decisions in HMDA, added over the counties; Colorado’s own rate comes from the state HMDA file. A median (income, home value, Zillow’s rent index) is never averaged: a region shows the range. Rates, building material prices, monthly construction pay and jobs, late payments and the market odds exist only for Colorado or the U.S., so they stay statewide when the page is focused on a region or county.</p>' +
      '<p>Prediction-market cards show each contract’s latest saved price. They are not adjusted, averaged or combined with forecasts. A Kalshi line with no reliable price (buyers and sellers more than 10 points apart) is left out and counted, never shown as 0%.</p>' +
      '<p class="note">Screening tool only: for early deal context, not investment advice or an underwriting input. Each series updates on its agency’s own schedule, monthly or quarterly.</p></div></details>');
  }

  /* ── What every section found, and the same page for one region or county (paul, 31 Dec 2026: "The page
     overviews need to clearly indicate/summarize important findings/what's on the page ... It also should allow
     either regional selections or county to focus the information", then "I also want regional assessment...
     front range...etc."). Proposal https://claude.ai/artifact/1XNFxbFwQhogcmwpPSPKdJ. ── */
  // County files for the focus picker and the region cards, loaded after the statewide page draws. Each is keyed by
  // county FIPS, except the LAUS and ACS county files, which are keyed by county name.
  var AREA_FILES = {
    bps: 'data/market/bps_monthly_ytd.json', ind: 'data/co-county-economic-indicators.json', cdemo: 'data/co-county-demographics.json',
    chfa: 'data/market/chfa_apartment_survey_co.json', zori: 'data/market/zori_rents_co.json', rdc: 'data/market/realtor_inventory_co.json',
    hmdaC: 'data/hmda/co-county-aggregates.json'
  };
  function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
  // The site's six regions (LabUI.REGIONS: each county in exactly one), as { id, name, fips[] }.
  function regions() {
    return (UI.REGIONS || []).map(function (r) { return { id: 'r-' + slug(r[0]), name: r[0], fips: r[1].split(' ').map(function (c) { return '08' + c; }) }; });
  }
  function regionOf(fips) { return regions().filter(function (r) { return r.fips.indexOf(fips) > -1; })[0] || null; }
  // ?area= is '' (all of Colorado), a region id (r-front-range) or a county FIPS (08077).
  function parseArea(v, A) {
    v = String(v || '');
    var r = regions().filter(function (x) { return x.id === v; })[0];
    if (r) return { id: r.id, kind: 'region', name: r.name, fips: r.fips, region: r };
    if (/^08\d{3}$/.test(v) && A && A.bps && A.bps.counties[v]) return { id: v, kind: 'county', name: A.bps.counties[v].name, fips: [v], region: regionOf(v) };
    return null;
  }
  function cname(A, f) { return A.bps.counties[f] ? A.bps.counties[f].name.replace(/ County$/, '') : f; }
  // One area's figures from the county files. Sums for counts; the unemployment rate weighted by each county's
  // households (LAUS gives rates only); the loan denial rate as denials over decisions; vacancy as the CHFA survey
  // areas whose main (first) county is in the area. Medians are never averaged: a region shows the county range.
  function areaStats(A, fips) {
    var o = { fips: fips, n: fips.length };
    var b = fips.map(function (f) { return A.bps.counties[f]; }).filter(function (c) { return c && c.ytd && c.prior_ytd; });
    o.permits = b.reduce(function (s, c) { return s + c.ytd.total; }, 0);
    o.permitsPrior = b.reduce(function (s, c) { return s + c.prior_ytd.total; }, 0);
    o.permitsMf = b.reduce(function (s, c) { return s + (c.ytd.multifamily || 0); }, 0);
    var floor = (A.bps.meta && A.bps.meta.change_floor) || 50;
    o.permitsChange = o.permits >= floor && o.permitsPrior >= floor ? (o.permits / o.permitsPrior - 1) * 100 : null;
    var hh = 0, uw = 0, us = [];
    fips.forEach(function (f) {
      var nm = cname(A, f), d = A.cdemo.counties[nm], u = A.ind.counties[nm] && A.ind.counties[nm].unemployment_rate;
      if (d && d.households) o.households = (o.households || 0) + d.households;
      if (d && d.households && u != null) { hh += d.households; uw += u * d.households; us.push(u); }
    });
    o.unemp = hh ? uw / hh : null; o.unempLo = us.length ? Math.min.apply(null, us) : null; o.unempHi = us.length ? Math.max.apply(null, us) : null;
    o.survey = (A.chfa.areas || []).filter(function (a) { return a.counties && fips.indexOf(a.counties[0]) > -1 && a.vacancy_pct != null; })
      .map(function (a) { return { name: a.name, vac: a.vacancy_pct, rent: a.average_rent, units: a.units_surveyed }; });
    var z = fips.map(function (f) { return A.zori.counties[f]; }).filter(function (x) { return x && x.rent; });
    o.zoriN = z.length; o.zori = z.length === 1 ? z[0] : null;
    o.zoriLo = z.length ? Math.min.apply(null, z.map(function (x) { return x.rent; })) : null; o.zoriHi = z.length ? Math.max.apply(null, z.map(function (x) { return x.rent; })) : null;
    var r = fips.map(function (f) { return A.rdc.counties[f]; }).filter(function (x) { return x && x.active_listings != null; });
    o.listings = r.reduce(function (s, x) { return s + x.active_listings; }, 0);
    var before = r.filter(function (x) { return x.active_listings_yy_pct != null; }).reduce(function (s, x) { return s + x.active_listings / (1 + x.active_listings_yy_pct / 100); }, 0);
    o.listingsChange = before ? (r.filter(function (x) { return x.active_listings_yy_pct != null; }).reduce(function (s, x) { return s + x.active_listings; }, 0) / before - 1) * 100 : null;
    o.county = fips.length === 1 ? r[0] || null : null;
    var ys = (A.hmdaC.meta && A.hmdaC.meta.years || []).map(String).sort(), ly = ys[ys.length - 1], py = ys[ys.length - 2];
    var tot = function (y, k) { return fips.reduce(function (s, f) { var c = A.hmdaC.counties[f], v = c && c.years && c.years[y] && c.years[y][k]; return s + (v || 0); }, 0); };
    o.loanYear = ly; o.loanPrevYear = py; o.loans = tot(ly, 'originations');
    o.denial = tot(ly, 'decision_total') ? tot(ly, 'denials') / tot(ly, 'decision_total') * 100 : null;
    o.denialPrev = py && tot(py, 'decision_total') ? tot(py, 'denials') / tot(py, 'decision_total') * 100 : null;
    if (fips.length === 1) { var e = A.ind.counties[cname(A, fips[0])] || {}; o.income = e.median_hh_income; o.homePrice = e.median_home_price; }
    return o;
  }
  function allFips(A) { return Object.keys(A.bps.counties).sort(); }
  // Colorado as a whole: the county sums, except the loan denial rate, which is the state file's (the one the
  // Mortgage credit section shows), so the page never shows two Colorado denial rates.
  var stateHmda = null;
  function stateStats(A) {
    var st = areaStats(A, allFips(A)), h = stateHmda && stateHmda.years && stateHmda.years[st.loanYear];
    if (h && h.denial_rate != null) st.denial = h.denial_rate * 100;
    return st;
  }
  function bpsThrough(A) { var t = String(A.bps.meta && A.bps.meta.through || ''); return t ? MONTH[+t.slice(5, 7) - 1] + ' ' + t.slice(0, 4) : ''; }
  function chfaQ(A) { return String(A.chfa.meta && A.chfa.meta.quarter || '').replace(/^(\d{4})-(Q\d)$/, '$2 $1'); }
  function ym(v) { var t = String(v || ''); return /^\d{4}-\d{2}/.test(t) ? MONTH[+t.slice(5, 7) - 1] + ' ' + t.slice(0, 4) : t; }
  function moreFewer(v) { return v > 0 ? 'more' : 'fewer'; }
  function range(lo, hi, f) { return lo === hi ? f(lo) : f(lo) + ' to ' + f(hi); }

  // The region assessment: two or three plain sentences from the figures, so they change when the data does.
  function regionSay(name, s, st, A) {
    var out = [], thru = bpsThrough(A).replace(/ \d{4}$/, '');
    out.push(name + ' permitted ' + num(s.permits) + ' homes from January to ' + thru + (s.permitsChange != null ? ', ' + Math.abs(s.permitsChange).toFixed(1) + '% ' + moreFewer(s.permitsChange) + ' than a year earlier' : '') +
      ' (' + num(s.permitsMf) + ' in buildings of two or more homes).');
    if (s.survey.length) {
      var lo = Math.min.apply(null, s.survey.map(function (x) { return x.vac; })), hi = Math.max.apply(null, s.survey.map(function (x) { return x.vac; }));
      out.push(s.survey.length === 1 ? s.survey[0].name + ' apartments were ' + pct(s.survey[0].vac) + ' empty in ' + chfaQ(A) + '.' :
        'Apartments in CHFA’s survey areas here were ' + range(lo, hi, pct) + ' empty in ' + chfaQ(A) + '.');
    }
    var bits = [];
    if (s.unemp != null) bits.push('unemployment averaged ' + pct(s.unemp) + ' in 2025' + (st && st.unemp != null ? ' (Colorado ' + pct(st.unemp) + ')' : ''));
    if (s.denial != null) bits.push(pct(s.denial) + ' of home loan applications were turned down in ' + s.loanYear + (st && st.denial != null ? ' (Colorado ' + pct(st.denial) + ')' : ''));
    if (bits.length) out.push(bits[0].charAt(0).toUpperCase() + bits[0].slice(1) + (bits[1] ? ', and ' + bits[1] : '') + '.');
    if (s.zoriN < s.n / 2) out.push('Data is thin here: Zillow’s rent index covers ' + s.zoriN + ' of ' + s.n + ' counties.');
    return out.join(' ');
  }

  // The state monthly permit series over the county files' months, so the two Census releases can be set side by side.
  var fredPermits = null;
  function permitsNote(A) {
    var t = String(A.bps.meta && A.bps.meta.through || ''), y = +t.slice(0, 4), m = +t.slice(5, 7), st = stateStats(A);
    var p = fredPermits ? obs(fredPermits, 'COBPPRIV') : [], a = 0, b = 0;
    p.forEach(function (o) { var oy = +o.date.slice(0, 4), om = +o.date.slice(5, 7); if (om <= m) { if (oy === y) a += o.value; if (oy === y - 1) b += o.value; } });
    return '<p class="note">Region and county permits come from Census’s county year-to-date files, January to ' + esc(bpsThrough(A)) + ', so the regions add up to Colorado’s total there: ' + num(st.permits) + ' homes, ' + esc(signed(st.permitsChange)) + ' on a year. ' +
      (a && b ? 'The Pipeline section uses Census’s monthly state series, which runs a month later; over the same January to ' + esc(MONTH[m - 1]) + ' it shows ' + num(a) + ' homes, ' + esc(signed((a / b - 1) * 100)) + '. The two releases do not match exactly: the county files include Census estimates for permit offices that did not report.' : '') + '</p>';
  }
  function regionsSection(A, here) {
    if (!A) return section('econ-regions', 'Colorado by region', '', '<p role="status" class="note">Loading the county figures…</p>');
    var st = stateStats(A), R = regions(), rows = R.map(function (r) { var s = areaStats(A, r.fips); s.r = r; return s; });
    var fr = rows.filter(function (x) { return x.r.id === 'r-front-range'; })[0], others = rows.filter(function (x) { return x !== fr; });
    var up = others.filter(function (x) { return x.permitsChange > 0; }).length;
    var read = fr && st.households && st.permits ? 'The Front Range holds ' + Math.round(fr.households / st.households * 100) + '% of Colorado’s households and ' + Math.round(fr.permits / st.permits * 100) +
      '% of its homes permitted this year, so statewide figures mostly describe it. Permits ' + (fr.permitsChange < 0 ? 'fell' : 'rose') + ' there and rose in ' + up + ' of the other ' + others.length + ' regions.' : '';
    var cards = '<ul class="econ-regions">' + rows.map(function (s) {
      return '<li class="econ-region' + (here && here.region && here.region.id === s.r.id ? ' is-here' : '') + '"><h3>' + esc(s.r.name) + '</h3>' +
        '<p>' + esc(regionSay(s.r.name, s, st, A)) + '</p>' +
        '<p class="econ-what">' + s.n + ' counties: ' + esc(s.r.fips.map(function (f) { return cname(A, f); }).join(', ')) + '.</p>' +
        '<p><a href="#/places/economy?area=' + esc(s.r.id) + '">Focus the page on ' + esc(s.r.name) + ' →</a></p></li>';
    }).join('') + '</ul>';
    var trows = rows.concat([st]).map(function (s) {
      var lo = s.survey.length ? Math.min.apply(null, s.survey.map(function (x) { return x.vac; })) : null, hi = s.survey.length ? Math.max.apply(null, s.survey.map(function (x) { return x.vac; })) : null;
      return { region: s.r ? s.r.name : 'All of Colorado', hh: s.households, permits: s.permits, change: s.permitsChange == null ? null : Math.round(s.permitsChange * 10) / 10,
        unemp: s.unemp == null ? null : Math.round(s.unemp * 10) / 10, vac: lo == null ? null : range(lo, hi, pct), listings: s.listingsChange == null ? null : Math.round(s.listingsChange),
        denial: s.denial == null ? null : Math.round(s.denial * 10) / 10, id: s.r ? s.r.id : '' };
    });
    var thru = bpsThrough(A);
    return section('econ-regions', 'Colorado by region', read, cards + permitsNote(A) +
      UI.table('econ-region-t', 'Colorado’s six regions side by side', [
        { key: 'region', label: 'Region', href: function (r) { return '#/places/economy' + (r.id ? '?area=' + r.id : ''); } },
        { key: 'hh', label: 'Households', num: true, fmt: num, tip: 'ACS 2020–2024 five-year, summed over the region’s counties.' },
        { key: 'permits', label: 'Homes permitted, Jan–' + thru.slice(0, 3), num: true, fmt: num, tip: 'Census Building Permits Survey county year-to-date files, ' + thru + '; includes Census estimates for offices that did not report.' },
        { key: 'change', label: 'On a year', num: true, fmt: function (v) { return signed(v); }, tip: 'Against the same months a year earlier; left blank where either period has fewer than ' + ((A.bps.meta && A.bps.meta.change_floor) || 50) + ' homes.' },
        { key: 'unemp', label: 'Unemployment, 2025', num: true, fmt: function (v) { return pct(v); }, tip: 'BLS LAUS 2025 annual average, each county weighted by its households (ACS).' },
        { key: 'vac', label: 'Apartments empty', tip: 'CHFA statewide apartment survey, ' + chfaQ(A) + ': range across its survey areas whose main county is in the region. The survey leaves out the seven-county Denver/Boulder metro.' },
        { key: 'listings', label: 'Homes listed, on a year', num: true, fmt: function (v) { return signed(v, 0); }, tip: 'Realtor.com active listings, ' + ym(A.rdc.meta && A.rdc.meta.month) + ', against a year earlier.' },
        { key: 'denial', label: 'Loans turned down', num: true, fmt: function (v) { return pct(v); }, tip: 'CFPB HMDA ' + st.loanYear + ': denials as a share of applications decided.' }
      ], trows, { noun: 'regions', placeholder: 'Region', clip: false }) +
      areaSources(A));
  }
  function areaSources(A) {
    return '<p class="metric-source">' + link('Census Building Permits Survey, county files', A.bps.meta && A.bps.meta.source_url) + ' (Jan–' + esc(bpsThrough(A)) + '); ' +
      link('BLS LAUS', 'https://www.bls.gov/lau/') + ' 2025 annual average and ' + link('Census ACS 2020–2024', 'https://data.census.gov/') + ' households and income; ' +
      link('CHFA statewide apartment survey', A.chfa.meta && A.chfa.meta.landing_url) + ', ' + esc(chfaQ(A)) + '; ' + link('Zillow Observed Rent Index', 'https://www.zillow.com/research/data/') + ', ' + esc(ym(A.zori.meta && A.zori.meta.vintage_month)) + '; ' +
      link('Realtor.com', A.rdc.meta && A.rdc.meta.url) + ', ' + esc(ym(A.rdc.meta && A.rdc.meta.month)) + '; ' + link('CFPB HMDA', 'https://ffiec.cfpb.gov/data-browser/') + ', ' + esc(A.hmdaC.meta && (A.hmdaC.meta.years || []).slice(-1)[0] || '') + '. ' +
      'A region adds up its counties; its unemployment rate weights each county by its households; a median is never averaged, so a region shows the range across its counties.</p>';
  }

  // The focused area's own figures: one section the findings lines point to.
  function areaSection(A, area) {
    var s = areaStats(A, area.fips), st = stateStats(A), thru = bpsThrough(A);
    var t = [
      [num(s.permits), 'Homes permitted, Jan–' + thru + (s.permitsChange != null ? ', ' + signed(s.permitsChange) + ' on a year' : ''), ''],
      s.unemp != null ? [pct(s.unemp), 'Unemployment, 2025 average' + (area.kind === 'region' ? ' (weighted by households)' : ''), ''] : null,
      s.survey.length ? [range(Math.min.apply(null, s.survey.map(function (x) { return x.vac; })), Math.max.apply(null, s.survey.map(function (x) { return x.vac; })), pct), 'Apartments empty, CHFA survey ' + chfaQ(A), ''] : null,
      s.zori ? ['$' + num(s.zori.rent), 'Zillow rent index, ' + ym(A.zori.meta.vintage_month) + ' (' + signed(s.zori.yoy_change_pct) + ' on a year)', ''] : s.zoriN ? ['$' + num(s.zoriLo) + '–$' + num(s.zoriHi), 'Zillow rent index across ' + s.zoriN + ' of ' + s.n + ' counties', ''] : null,
      [num(s.listings), 'Homes listed for sale, ' + ym(A.rdc.meta.month) + (s.listingsChange != null ? ' (' + signed(s.listingsChange, 0) + ' on a year)' : ''), ''],
      s.denial != null ? [pct(s.denial), 'Home loan applications turned down, ' + s.loanYear + ' (' + num(s.loans) + ' loans made)', ''] : null
    ];
    var survey = s.survey.length ? '<h3>Apartments in CHFA’s survey areas</h3>' + UI.table('econ-area-survey', 'Stabilized market-rate apartments, ' + chfaQ(A), [
      { key: 'name', label: 'Survey area' }, { key: 'vac', label: 'Empty', num: true, fmt: function (v) { return pct(v); } },
      { key: 'rent', label: 'Average rent', num: true, fmt: function (v) { return '$' + num(v); }, tip: 'Asking rent before concessions.' },
      { key: 'units', label: 'Units surveyed', num: true, fmt: num, tip: 'A small count makes the vacancy rate jumpy.' }], s.survey, { noun: 'areas', placeholder: 'Area', clip: false }) : '';
    var counties = area.kind === 'region' ? '<h3>Each county</h3>' + UI.table('econ-area-c', 'Counties in ' + area.name, [
      { key: 'county', label: 'County', href: function (r) { return '#/places/economy?area=' + r.f; } },
      { key: 'permits', label: 'Homes permitted, Jan–' + thru.slice(0, 3), num: true, fmt: num },
      { key: 'change', label: 'On a year', num: true, fmt: function (v) { return signed(v); }, tip: 'Blank where either period has fewer than ' + ((A.bps.meta && A.bps.meta.change_floor) || 50) + ' homes.' },
      { key: 'unemp', label: 'Unemployment, 2025', num: true, fmt: function (v) { return pct(v); } },
      { key: 'listings', label: 'Homes listed', num: true, fmt: num },
      { key: 'denial', label: 'Loans turned down', num: true, fmt: function (v) { return pct(v); } }
    ], area.fips.map(function (f) { var c = areaStats(A, [f]); return { f: f, county: cname(A, f), permits: c.permits, change: c.permitsChange == null ? null : Math.round(c.permitsChange * 10) / 10, unemp: c.unemp, listings: c.listings, denial: c.denial == null ? null : Math.round(c.denial * 10) / 10 }; }),
    { noun: 'counties', placeholder: 'County', clip: false }) : '';
    var read = regionSay(area.name, s, st, A) + (area.kind === 'county' && s.income ? ' Median household income is $' + num(s.income) + ' and the median home value $' + num(s.homePrice) + ' (ACS 2020–2024).' : '');
    return section('econ-area', area.name + ': local figures', read, tiles(t) + survey + counties +
      '<p>Rates, building material prices, monthly construction pay and jobs, late payments and the market odds exist only for Colorado or the U.S., so the sections below stay statewide. County construction pay and ten years of county costs are on <a href="#/places/county-costs">housing costs by county</a>; each town’s needs are in its <a href="#/places">needs assessment</a>.</p>' +
      areaSources(A));
  }

  // The picker: All of Colorado, the six regions, the 64 counties. One select; the address keeps the choice.
  function picker(A, area) {
    var v = area ? area.id : '';
    var opt = function (val, label) { return '<option value="' + esc(val) + '"' + (val === v ? ' selected' : '') + '>' + esc(label) + '</option>'; };
    return '<form class="area-pick" data-area-route="#/places/economy"><label for="econ-area-pick">Focus on</label>' +
      '<select id="econ-area-pick" name="area" data-area-pick="1">' + opt('', 'All of Colorado') +
      '<optgroup label="Regions">' + regions().map(function (r) { return opt(r.id, r.name); }).join('') + '</optgroup>' +
      (A ? '<optgroup label="Counties">' + allFips(A).map(function (f) { return opt(f, A.bps.counties[f].name); }).join('') + '</optgroup>' : '') +
      '</select><span class="note">' + esc(area ? (area.kind === 'county' && area.region ? area.region.name + ' region' : area.kind === 'region' ? area.fips.length + ' counties' : '') : 'Or one of six regions or 64 counties') + '</span></form>';
  }

  // One line per section, each with what it found (statewide) or the focused area's figure where one exists.
  function findings(x) {
    var fred = x.fred, labor = x.labor, m = x.aamd && x.aamd.metro, A = x.A, area = x.area, says = [];
    var last = function (id) { var a = obs(fred, id); return a.length ? a[a.length - 1] : null; };
    var t10s = obs(fred, 'DGS10'), t10 = last('DGS10'), t2 = last('DGS2'), m30 = last('MORTGAGE30US'), yi = t10s.length ? yearAgoIndex(t10s) : -1;
    var rates = t10 ? 'The 10-year Treasury is ' + pct(t10.value, 2) + ' (' + when(t10.date, 'daily') + ')' + (yi > -1 ? ', ' + signed(t10.value - t10s[yi].value, 2, ' points') + ' on a year' : '') +
      (t2 ? '; 2-year ' + pct(t2.value, 2) : '') + (m30 ? '; 30-year mortgage ' + pct(m30.value, 2) : '') + '. National rates.' : '';
    var sum = labor && labor.summary, cocons = obs(fred, 'COCONS');
    var buildSay = sum ? 'Colorado construction pay ' + signed(sum.laborWageYoyPct) + (cocons.length ? ' and jobs ' + signed(yoyPct(cocons)) : '') + ' on a year (' + MON[+sum.period.slice(5, 7) - 1] + ' ' + sum.period.slice(0, 4) + ', preliminary); apartment building inputs ' + signed(sum.materialsYoyPct) + ' (U.S. prices).' : '';
    var odds = oddsSay(x.kalshi, x.poly, x.curated);
    if (area && A) {
      var s = areaStats(A, area.fips), st = stateStats(A), thru = bpsThrough(A).replace(/ \d{4}$/, '');
      says.push(['econ-area', 'Homes permitted', num(s.permits) + ' in ' + area.name + ', January to ' + thru + (s.permitsChange != null ? ', ' + Math.abs(s.permitsChange).toFixed(1) + '% ' + moreFewer(s.permitsChange) + ' than a year earlier' : '') + ' (' + num(s.permitsMf) + ' in buildings of two or more homes). Colorado: ' + signed(st.permitsChange) + ' over the same months.']);
      var dem = [];
      if (s.unemp != null) dem.push('Unemployment ' + pct(s.unemp) + ' (2025 average; Colorado ' + pct(st.unemp) + ')');
      if (s.survey.length) dem.push(s.survey.length === 1 ? s.survey[0].name + ' apartments ' + pct(s.survey[0].vac) + ' empty (CHFA survey, ' + chfaQ(A) + ')' : 'apartments ' + range(Math.min.apply(null, s.survey.map(function (y) { return y.vac; })), Math.max.apply(null, s.survey.map(function (y) { return y.vac; })), pct) + ' empty across ' + s.survey.length + ' CHFA survey areas (' + chfaQ(A) + ')');
      if (dem.length) says.push(['econ-area', 'Demand', dem.join('. ') + '.']);
      var rh = [];
      if (s.zori) rh.push('Zillow rent index $' + num(s.zori.rent) + ', ' + signed(s.zori.yoy_change_pct) + ' on a year (' + ym(A.zori.meta.vintage_month) + ')');
      else if (s.zoriN) rh.push('Zillow rent index $' + num(s.zoriLo) + ' to $' + num(s.zoriHi) + ' across ' + s.zoriN + ' of ' + s.n + ' counties');
      else rh.push('No Zillow rent index here');
      rh.push(num(s.listings) + ' homes listed for sale' + (s.listingsChange != null ? ', ' + signed(s.listingsChange, 0) + ' on a year' : '') + (s.county && s.county.median_list_price ? '; median list price $' + num(s.county.median_list_price) : '') + ' (' + ym(A.rdc.meta.month) + ')');
      says.push(['econ-area', 'Rents and homes for sale', rh.join('. ') + '.']);
      if (s.denial != null) says.push(['econ-area', 'Mortgage credit', num(s.loans) + ' home loans in ' + s.loanYear + '; ' + pct(s.denial) + ' of applications turned down' + (s.denialPrev != null ? ' (' + pct(s.denialPrev) + ' in ' + s.loanPrevYear + ')' : '') + '. Colorado: ' + pct(st.denial) + '.']);
      if (rates) says.push(['econ-money', 'What money costs', 'Same for every Colorado deal. ' + rates]);
      if (buildSay) says.push(['econ-build', 'Cost to build', 'Statewide and U.S. only. ' + buildSay]);
      if (odds) says.push(['econ-odds', 'Market odds', 'National and statewide only. ' + odds]);
      says.push(['econ-regions', 'Colorado by region', 'How ' + (area.kind === 'county' && area.region ? area.region.name : area.name) + ' compares with the other regions, with each region’s counties.']);
      return says;
    }
    if (rates) says.push(['econ-money', 'What money costs', rates]);
    if (buildSay) says.push(['econ-build', 'Cost to build', buildSay]);
    var p = obs(fred, 'COBPPRIV');
    if (p.length) {
      var lp = p[p.length - 1], ly = +lp.date.slice(0, 4), lm = +lp.date.slice(5, 7), a = 0, b = 0;
      p.forEach(function (o) { var y = +o.date.slice(0, 4); if (+o.date.slice(5, 7) <= lm) { if (y === ly) a += o.value; if (y === ly - 1) b += o.value; } });
      says.push(['econ-pipeline', 'Pipeline', num(a) + ' homes permitted in Colorado, January to ' + MONTH[lm - 1] + ' ' + ly + (b ? ', ' + Math.abs((a / b - 1) * 100).toFixed(1) + '% ' + moreFewer(a - b) + ' than the same months of ' + (ly - 1) : '') + '.']);
    }
    var cour = last('COUR');
    if (cour || m) says.push(['econ-demand', 'Demand', (cour ? 'Colorado unemployment ' + pct(cour.value) + ' (' + when(cour.date) + ')' : '') + (cour && m ? '. ' : '') + (m ? 'Metro Denver apartments ' + pct(m.stabilized_vacancy_pct) + ' empty once leased up (' + aamdQuarter(x.aamd.meta) + ')' : '') + '.']);
    if (A) {
      var st2 = stateStats(A), R = regions().map(function (r) { var s2 = areaStats(A, r.fips); s2.r = r; return s2; }).filter(function (s2) { return s2.permitsChange != null; }).sort(function (u, v) { return v.permitsChange - u.permitsChange; });
      if (R.length) says.push(['econ-regions', 'Colorado by region', 'Homes permitted from January to ' + bpsThrough(A).replace(/ \d{4}$/, '') + ': ' + R.map(function (s2) { return s2.r.name + ' ' + signed(s2.permitsChange); }).join(', ') + ' (Colorado ' + signed(st2.permitsChange) + '). A written read of each region, with its counties.']);
    } else says.push(['econ-regions', 'Colorado by region', 'A written read of each of the six regions, with its counties.']);
    if (m) says.push(['econ-rents', 'Apartment rents', 'Metro Denver average asking rent $' + num(m.average_rent) + ' (' + aamdQuarter(x.aamd.meta) + '), against $' + num(m.average_rent_year_ago) + ' a year earlier.']);
    var c = x.census && (x.census.data || []).filter(function (r) { return r.state_fips === '08'; })[0];
    if (c) says.push(['econ-census', 'Census snapshot', 'Colorado, ACS ' + (c.year - 4) + '–' + c.year + ': median household income $' + num(c.median_household_income) + ', median gross rent $' + num(c.median_gross_rent) + (c.occupied_housing_units ? ', ' + pct(c.renter_occupied / c.occupied_housing_units * 100) + ' of households rent' : '') + '.']);
    var h = x.hmda;
    if (h && h.years) { var ys = Object.keys(h.years).sort(), L = h.years[ys[ys.length - 1]], P = h.years[ys[ys.length - 2]]; says.push(['econ-credit', 'Mortgage credit', num(L.originations) + ' home loans in ' + ys[ys.length - 1] + '; lenders turned down ' + pct(L.denial_rate * 100) + ' of applications' + (P ? ' (' + pct(P.denial_rate * 100) + ' in ' + ys[ys.length - 2] + ')' : '') + '.']); }
    if (odds) says.push(['econ-odds', 'Market odds', odds]);
    if (x.timeline && x.timeline.events) says.push(['econ-timeline', 'Milestones', x.timeline.events.length + ' events since 2020 that moved rates, costs and housing money, each with its source.']);
    says.push(['econ-about', 'About this data', 'Where every figure comes from, how often it updates and how changes are worked out.']);
    return says;
  }
  // The market odds in one line: each Colorado Kalshi card's headline line, then Polymarket's recession odds.
  function oddsSay(k, p, c) {
    var out = [];
    (k && k.items || []).filter(function (it) { return /^colorado/.test(it.metric); }).forEach(function (it) {
      var priced = ladderChecked(it.outcomes || []).filter(function (o) { return typeof o.prob === 'number' && isFinite(o.prob); });
      if (!priced.length) return;
      var even = priced.filter(function (o) { return o.prob >= 0.5; });
      var top = even.length ? even.slice().sort(function (a, b) { return a.prob - b.prob; })[0] : priced.slice().sort(function (a, b) { return b.prob - a.prob; })[0];
      out.push((it.label || it.metric).replace(/ \([^)]*\)$/, '') + ', ' + String(top.name).toLowerCase() + ': ' + Math.round(top.prob * 100) + '%');
    });
    var rec = p && c && p.events ? (c.events || []).filter(function (e) { return e.role === 'recession' && p.events[e.slug]; }).map(function (e) { return { e: e, ms: parse(p.events[e.slug]) }; }).filter(function (y) { return y.ms.length && !y.ms.every(function (m) { return m.settled; }); })[0] : null;
    var s = out.length ? 'Kalshi prices: ' + out.join('; ') + '.' : '';
    if (rec) s += (s ? ' ' : '') + 'Polymarket, ' + rec.e.label.replace(/\?$/, '').replace(/^US /, 'U.S. ').toLowerCase().replace(/^u\.s\. recession/, 'U.S. recession') + ': ' + Math.round(rec.ms[rec.ms.length - 1].prob * 100) + '%.';
    return s ? s + ' Prices, not forecasts.' : '';
  }
  function areaLead(A, area) {
    var s = areaStats(A, area.fips), st = stateStats(A), out = '';
    if (s.permitsChange != null) out = area.name + ' permitted ' + Math.abs(s.permitsChange).toFixed(1) + '% ' + moreFewer(s.permitsChange) + ' homes from January to ' + bpsThrough(A) + ' than a year earlier (Colorado ' + signed(st.permitsChange) + ')';
    else out = area.name + ' permitted ' + num(s.permits) + ' homes from January to ' + bpsThrough(A).replace(/ \d{4}$/, '');
    if (s.survey.length === 1) out += '; ' + s.survey[0].name + ' apartments are ' + pct(s.survey[0].vac) + ' empty';
    else if (s.survey.length) out += '; apartments are ' + range(Math.min.apply(null, s.survey.map(function (y) { return y.vac; })), Math.max.apply(null, s.survey.map(function (y) { return y.vac; })), pct) + ' empty across its survey areas';
    if (s.unemp != null) out += ', and unemployment averaged ' + pct(s.unemp) + ' in 2025';
    return out + '.';
  }

  function view(params) {
    var title = 'Economy and building costs', s = {};
    Object.keys(FILES).forEach(function (k) { var o = {}; o[k] = FILES[k]; s[k] = UI.load(o); });
    var got = function (k) { return s[k].data ? s[k].data[k] : null; };
    var fred = got('fred');
    if (!fred) return T.head({ kind: 'data', crumbs: T.trail('places', title), title: title }) + (s.fred.error ? '<p class="callout">' + esc(s.fred.error) + '</p>' : '<p role="status" class="note">Loading the data…</p>');
    var since = (new Date().getFullYear() - 6) + '-01-01';
    var labor = got('labor'), aamd = got('aamd');
    var last = function (id) { var a = obs(fred, id); return a.length ? a[a.length - 1] : null; };
    var t10 = last('DGS10'), cour = last('COUR'), p = obs(fred, 'COBPPRIV');
    var ytd = null;
    if (p.length) { var lp = p[p.length - 1], ly = +lp.date.slice(0, 4), lm = +lp.date.slice(5, 7), a = 0, b = 0; p.forEach(function (o) { var y = +o.date.slice(0, 4); if (+o.date.slice(5, 7) <= lm) { if (y === ly) a += o.value; if (y === ly - 1) b += o.value; } }); ytd = { v: b ? (a / b - 1) * 100 : NaN, lm: lm, ly: ly }; }
    var t10s = obs(fred, 'DGS10'), yi = t10s.length ? yearAgoIndex(t10s) : -1;
    // The county files load after the statewide page draws (they are only needed for the picker and the regions).
    var sa = UI.load(AREA_FILES), A = sa.data || null;
    stateHmda = got('hmda');
    fredPermits = fred;
    var area = A ? parseArea(params && params.get ? params.get('area') : '', A) : null;
    var answer = (t10 ? 'Money costs ' + (yi > -1 && t10.value - t10s[yi].value > 0.05 ? 'more than' : yi > -1 && t10.value - t10s[yi].value < -0.05 ? 'less than' : 'about what it did') + ' a year ago' : '') +
      (ytd && isFinite(ytd.v) ? ', Colorado is permitting ' + (ytd.v < 0 ? 'fewer' : 'more') + ' homes' : '') +
      (labor && labor.summary ? ', and building here costs more: pay ' + signed(labor.summary.laborWageYoyPct) + ', materials ' + signed(labor.summary.materialsYoyPct) + ' on a year' : '') + '.';
    var m = aamd && aamd.metro;
    if (area) answer = areaLead(A, area);
    var say = findings({ fred: fred, labor: labor, aamd: aamd, A: A, area: area, kalshi: got('kalshi'), poly: got('poly'), curated: got('curated'), census: got('census'), hmda: got('hmda'), timeline: got('timeline') });
    var otp = T.onThisPage(say.map(function (x) { return { id: x[0], title: x[1], say: x[2] }; }), true);
    var head = T.head({
      kind: 'data', crumbs: T.trail('places', title), title: title, answer: esc(answer),
      aside: picker(A, area) + (sa.error ? '<p class="note">' + esc(sa.error) + '</p>' : ''),
      meta: '<span class="scope-tag">Scope: ' + (area ? esc(area.name) + ' where county figures exist; rates, prices and odds stay statewide or national' : 'Colorado first; national rates and readings labelled as such') + '</span> FRED copy updated ' + esc(String(fred.updated || '').slice(0, 10)) + '.',
      facts: [
        t10 ? { value: pct(t10.value, 2), label: '10-year Treasury, ' + when(t10.date, 'daily'), source: 'Treasury via FRED', href: fredLink('DGS10') } : null,
        ytd ? { value: signed(ytd.v), label: 'Colorado homes permitted, Jan–' + MON[ytd.lm - 1] + ' ' + ytd.ly + ' vs ' + (ytd.ly - 1), source: 'Census via FRED', href: fredLink('COBPPRIV') } : null,
        labor && labor.summary ? { value: signed(labor.summary.laborWageYoyPct), label: 'Colorado construction pay on a year, ' + MON[+labor.summary.period.slice(5, 7) - 1] + ' ' + labor.summary.period.slice(0, 4) + ' (preliminary)', source: 'BLS', href: 'https://www.bls.gov/sae/' } : null,
        cour ? { value: pct(cour.value), label: 'Colorado unemployment, ' + when(cour.date), source: 'BLS via FRED', href: fredLink('COUR') } : null,
        m ? { value: pct(m.stabilized_vacancy_pct), label: 'Metro Denver apartment vacancy, ' + aamdQuarter(aamd.meta), source: 'AAMD', href: aamd.meta.source_url } : null
      ].filter(Boolean)
    });
    var odds = section('econ-odds', 'Market odds', 'What traders are paying on rates, recession, inflation and housing figures. Context only: prices, not forecasts.',
      '<details class="fold econ-odds"><summary><span class="fold-title">Market-priced macro expectations (Kalshi prediction markets)</span><span class="fold-take">Colorado home prices and permits first, then U.S. housing figures.</span></summary><div class="panel">' + kalshi(got('kalshi')) + '</div></details>' +
      '<details class="fold econ-odds"><summary><span class="fold-title">Prediction markets: real estate, finance and economic outlook (Polymarket)</span><span class="fold-take">The Fed, the 10-year, mortgages, recession, growth, inflation and jobs.</span></summary><div class="panel">' + polymarket(got('poly'), got('curated')) + '</div></details>');
    var rents = section('econ-rents', 'Colorado apartment rents', '',
      '<p>' + (m ? 'Metro Denver’s average asking rent is $' + num(m.average_rent) + ' (' + esc(aamdQuarter(aamd.meta)) + ', AAMD), down from $' + num(m.average_rent_year_ago) + ' a year earlier. ' : '') +
      'Rents for every county (Zillow’s observed rent index and Apartment List) are on the <a href="#/places/deep-dive">Colorado deep dive</a> and <a href="#/places/county-costs">housing costs by county</a>; what a household can afford is in each place’s <a href="#/places">needs assessment</a>.</p>');
    // The page story (paul 11-06): after the four questions, what they add up to for a deal, from the same figures.
    var up = t10 && yi > -1 ? t10.value - t10s[yi].value : null;
    var means = T.means([
      up != null && Math.abs(up) > 0.05 ? { who: 'Debt', text: 'The 10-year Treasury is ' + pct(t10.value, 2) + ', ' + (up > 0 ? 'up ' : 'down ') + Math.abs(up).toFixed(2) + ' points on a year, so the same rents carry a ' + (up > 0 ? 'smaller' : 'larger') + ' permanent loan.' } : null,
      labor && labor.summary ? { who: 'Costs', text: 'Apartment building inputs are ' + signed(labor.summary.materialsYoyPct) + ' and Colorado construction pay ' + signed(labor.summary.laborWageYoyPct) + ' on a year. A materials budget priced a year ago is now about that much short.' } : null,
      ytd && isFinite(ytd.v) ? { who: 'Competition', text: 'Colorado permitted ' + Math.abs(ytd.v).toFixed(1) + '% ' + (ytd.v < 0 ? 'fewer' : 'more') + ' homes from January to ' + MONTH[ytd.lm - 1] + ' than a year earlier. ' +
        (ytd.v < -2 ? 'Fewer starts mean less competing lease-up, and a thinner contractor bench.' : ytd.v > 2 ? 'More starts mean more competing lease-up for a deal opening in two or three years.' : 'The pace is about level with last year.') } : null
    ], 'Why it matters for a deal');
    return head + otp + (area ? areaSection(A, area) : '') + money(fred, since) + build(fred, labor) + pipeline(fred, since) + demand(fred, aamd, got('fc'), since) + means + regionsSection(A, area) + rents +
      '<h2 class="econ-more">More indicators</h2><p class="note">Context for the four questions above: households, mortgage credit, market odds and the dates that moved them.</p>' +
      census(got('census')) + credit(got('hmda')) + odds + timeline(got('timeline')) + about(fred) +
      T.source('Federal Reserve Bank of St. Louis (FRED), BLS, Census, AAMD, FHFA, CFPB, Kalshi and Polymarket, as gathered by COHO', LIVE_PAGE, String(fred.updated || '').slice(0, 10)) +
      T.next('What to do next', [{ href: '#/deal-calculator', label: 'Test today\u2019s rates in the Quick tax credit estimate →' }, { href: '#/places/costs', label: 'See costs since 2020', secondary: true }, { href: '#/equity-pricing', label: 'Check tax credit prices', secondary: true }]);
  }

  // The picker moves the page to the picked area; the address keeps it, so a shared link opens the same view.
  document.addEventListener('change', function (ev) {
    var el = ev.target;
    if (!el || !el.dataset || !el.dataset.areaPick) return;
    var form = el.closest('form'), route = (form && form.dataset.areaRoute) || '#/places/economy';
    location.hash = route + (el.value ? '?area=' + encodeURIComponent(el.value) : '');
  });

  global.LabEconomy = { view: view, areaStats: areaStats, regions: regions, parseArea: parseArea, regionSay: regionSay, AREA_FILES: AREA_FILES, FILES: FILES, US: US, yearAgoIndex: yearAgoIndex, change: change, ladderChecked: ladderChecked, parse: parse };
})(window);
