// Lab shell: Home, the hubs, All tools and Members, with hash routes so browser Back works.
// Every public-site page comes from route-catalog.json (built by scripts/build-route-catalog.js).
(function (global) {
  'use strict';

  var STATUS = {
    current: 'Current tool',
    members: 'Members only',
    lab: 'Lab screen',
    unfinished: 'Not built yet',
    alias: 'Old address',
    'not-public': 'Not a visitor page'
  };

  // Lab-only destinations. Step numbers refer to docs/first-slice.md and the readiness review.
  var LAB = {
    projects: [
      { label: 'Prototype: guided project analysis', href: '../index.html', status: 'lab', note: 'The recovered Version 8 prototype, with sample data. Used as an interaction reference only.' },
      { label: 'Homes and affordability schedule', href: null, status: 'unfinished', note: 'Step 4. Includes the handoff review and manual mix conversion.' },
      { label: 'Financials on the real Deal Engine', href: '#/projects', status: 'lab', note: 'Open a project, set the homes and rents, then run the deal calculator on it.' }
    ],
    // Member pages that live only on the member site (coho-backend gated/), so they are not in
    // route-catalog.json, which lists the public repo's pages. Linked, never copied.
    members: [
      { label: 'Entitled land for sale', href: 'https://members.cohoanalytics.com/developer-entitled-land.html', status: 'members', note: 'Western Slope land on the market that is approved, or zoned, for a 30 to 50 home townhome tax credit deal, with each approval\u2019s source and what to confirm with the town.' },
      { label: 'Market screen', href: 'https://members.cohoanalytics.com/developer-market-screen.html', status: 'members', note: 'How a town or site\u2019s rental market scores for a tax credit project, the share of qualifying renters a project needs, and the affordable housing already there.' },
      { label: 'CHFA market study draft', href: 'https://members.cohoanalytics.com/developer-chfa-market-study.html', status: 'members', note: 'A tax credit project and a market area of whole census tracts laid against CHFA\u2019s Market Study Guide: the nine sections, every table public data can fill, six maps and a Word draft for an approved analyst to finish. Not a CHFA market study.' },
      { label: 'Where to look', href: 'https://members.cohoanalytics.com/developer-finder.html', status: 'members', note: 'Every Colorado town ranked for the kind of tax credit deal you are chasing: need, years since the last award, basis boost, renter scale and local readiness.' },
      { label: 'Site environmental screen', href: 'https://members.cohoanalytics.com/developer-env-screen.html', status: 'members', note: 'A step 1 records screen for one site: flood zone, wetlands, nearby cleanup, tank and well records, and what a Phase I should cover. Not a Phase I.' },
      { label: 'Site brief', href: 'https://members.cohoanalytics.com/developer-site-brief.html', status: 'members', note: 'One page on a parcel from its address: the county record, who owns it, nearby land sales one by one, a best-use first read and what to ask next.' },
      { label: 'Parcel sales', href: 'https://members.cohoanalytics.com/developer-parcel-sales.html', status: 'members', note: 'What land and homes last sold for, parcel by parcel, from state and county records, with room to add your own sales.' },
      { label: 'Commuters', href: 'https://members.cohoanalytics.com/developer-commuters.html', status: 'members', note: 'Who drives in, out and through each Colorado town or county, from LODES 2024 and the ACS, with what a market study can count.' },
      { label: 'Investor returns', href: 'https://members.cohoanalytics.com/developer-investor-returns.html', status: 'members', note: 'Credits, depreciation, capital accounts, exit taxes and after-tax yield from the investor\u2019s side of a deal.' },
      { label: 'Next places', href: 'https://members.cohoanalytics.com/developer-next-places.html', status: 'members', note: 'Where CHFA tax credit awards have tended to land over ten years, read beside a need-only baseline. A look back, not a forecast or an approval chance.' },
      { label: 'Where money goes furthest', href: 'https://members.cohoanalytics.com/developer-frontier.html', status: 'members', note: 'Where a 9% deal meets the most need for the least credit requested, with signs of local gap money. An illustration, not an award schedule.' },
      { label: 'Preservation first', href: 'https://members.cohoanalytics.com/developer-preservation-first.html', status: 'members', note: 'Affordable rentals whose HUD contract, USDA restriction or tax credit use period ends soon, with the most homes at risk first.' },
      { label: 'Prop 123 strategy', href: 'https://members.cohoanalytics.com/developer-prop123.html', status: 'members', note: 'How a nonprofit holding land, a developer and the housing authority work together with Prop 123 money: each step, who carries which risk, property tax, and who in each place already holds land-banked land.' },
      { label: 'Where a deal pencils', href: 'https://members.cohoanalytics.com/developer-deal-pencil.html', status: 'members', note: 'A standard 9% and 4% family deal run through the deal calculator\u2019s engine in every Colorado town, with the most a deal can cost per home and still close.' },
      { label: 'My partners', href: 'https://members.cohoanalytics.com/developer-my-partners.html', status: 'members', note: 'The firms you work with, shown in the Local players section of every dossier. Only you see them.' },
      // Member tools whose public address now shows a short page with the free alternative (paul, 26 Oct, 30 Oct and
      // 25 Nov). Members open the full tool at the same address on the member site.
      { label: 'Full market study (site market area)', href: 'https://members.cohoanalytics.com/deal-market-analysis.html', status: 'members', note: 'The full study for one site: market area, demand, rents and capture. The free Market check is on this site.' },
      { label: 'Full for-sale market study', href: 'https://members.cohoanalytics.com/for-sale-market-study.html', status: 'members', note: 'The full for-sale study for one place. The free For-sale and ownership screen is on this site.' }
    ]
  };

  var HUBS = {
    places: { title: 'Town or county', lede: 'Look up a Colorado town or county, see its housing need, and compare it with others.' },
    opportunities: { title: 'Find a site', lede: 'Find locations, existing affordable housing at risk, public land and awards.' },
    projects: { title: 'Build a deal', lede: 'Test a site, set the homes and rents, and run the numbers. You can explore without starting a project.' },
    guides: { title: 'Policy and research', lede: 'Plain guides to how affordable housing gets built and paid for in Colorado, plus policy and news.' },
    data: { title: 'Data and methods', lede: 'Where each number comes from, how fresh it is, and how the calculations work.' },
    assistance: { title: 'Housing help', lede: 'Help for people looking for a home to buy or rent. No project or account needed.' },
    members: { title: 'Member tools', lede: 'Market screen, site and environmental checks, land sales, deal workbook, investor returns, pipeline and round watch for the developer team.' },
    tools: { title: 'All tools', lede: 'Every page on the site in one list. Search by name.' }
  };

  var catalog = null;
  var main = document.getElementById('main');
  var announce = document.getElementById('announce');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function parseHash() {
    var raw = (location.hash || '#/').slice(1);
    var q = raw.indexOf('?');
    var parts = (q > -1 ? raw.slice(0, q) : raw).split('/').filter(Boolean);
    var params = new URLSearchParams(q > -1 ? raw.slice(q + 1) : '');
    return { view: parts[0] || 'home', parts: parts, params: params };
  }

  // The live site's own error page (404.html) is listed so every page is accounted for, but it is
  // not somewhere a reader means to go back to, so it never enters the recent list.
  var NOT_RECENT = /\/404\.html$/;
  function remember(entry) {
    if (NOT_RECENT.test(entry.href || '')) return;
    try {
      var list = JSON.parse(localStorage.getItem('coho-lab-recent') || '[]').filter(function (x) { return x.href !== entry.href; });
      list.unshift({ label: entry.label, href: entry.href });
      localStorage.setItem('coho-lab-recent', JSON.stringify(list.slice(0, 5)));
    } catch (_) { /* recent list is a convenience only */ }
  }

  function recent() {
    try { return JSON.parse(localStorage.getItem('coho-lab-recent') || '[]').filter(function (x) { return !NOT_RECENT.test(x.href || ''); }); } catch (_) { return []; }
  }

  // A page whose own description is missing or cut short (UX review, 6 Dec 2026: "IC Summary" with none,
  // "Commuting and Jobs: Where Colorado") gets the menu's line for it.
  var NOTE_FIX = { 'ic-summary.html': 'One place on one page, for lenders and investors.', 'commuting.html': 'Where workers live, where jobs are, and what a daily drive costs.' };
  // A page the menus name goes by the menu's name in every list (Codex whole-site review V2, 6 Dec 2026: the picker
  // listed "Projection Scenario Builder", "Select Jurisdiction" and "Construction Commodities Forecast" for the menus'
  // Scenarios, Pick a place and Construction costs). The page title stays the catalog's record; only the shown name changes.
  var menuNames = null;
  function menuName(href) {
    var N = global.LabNav;
    if (!href || !N || !N.MENUS) return null;
    if (!menuNames) {
      menuNames = {};
      var add = function (it) { if (it && it.lab && it.label && !it.placePage && !menuNames[it.lab]) menuNames[it.lab] = it.label; };
      N.MENUS.forEach(function (m) { (m.groups || []).forEach(function (g) { (g.items || []).forEach(function (it) { add(it); (it.also || []).forEach(add); }); }); });
    }
    return menuNames[href] || null;
  }
  // By the catalog page's own address: the page forwards to a view (LabNav.MOVED), and the view's menu name is shown.
  // Read by path, never by a link's retargeted address, which can fall back to a hub route that names something else.
  // A view several old pages forward to (the Housing Needs Assessment chapters all open the picker until a place is
  // picked) names none of them, except the old picker page itself, which is Pick a place.
  function shownName(e) {
    var N = global.LabNav, moved = N && N.MOVED, to = moved && e.path ? moved[e.path] : null;
    if (!to) return e.label;
    var shared = Object.keys(moved).filter(function (p) { return moved[p] === to; }).length > 1;
    return (!shared || e.path === 'select-jurisdiction.html' ? menuName(to) : null) || e.label;
  }
  // Dead-end fix (paul 26 Dec "finish the small tasks"): the article's 8 county map files are bare pages, with no
  // header, title or way back. Each Guides entry also opens the same map inside Housing costs by county, which has the
  // site's header and a way back; the map file's own link stays, as nothing may be lost (Codex, HA #3497).
  var MAP_VIEW = { co_county_construction_wages: '?m=wages&at=cc-map', co_county_fhfa_hpi_change_10y: '?m=hpi10&at=cc-map',
    co_county_median_rent_latest: '?m=rent&at=cc-map', co_county_permits_per_capita: '?m=permits&at=cc-map', co_county_rent_burden_30_latest: '?m=burden&at=cc-map',
    co_county_vacancy_latest: '?m=vacancy&at=cc-map', co_county_rent_change_10y_win: '?at=cc-win10', co_county_rent_change_15y_win: '?at=cc-win15' };
  function inCountyView(e) {
    var k = String(e.path || '').replace(/^.*\//, '').replace(/\.html$/, '');
    return MAP_VIEW[k] == null ? e : Object.assign({}, e, { viewHref: '#/places/county-costs' + MAP_VIEW[k] });
  }

  function item(e) {
    var shown = shownName(e);
    var link = e.href
      ? '<a href="' + esc(e.href) + '" data-route-path="' + esc(e.path || '') + '">' + esc(e.path === '404.html' ? 'The site\u2019s \u201cPage not found\u201d screen' : shown) + '</a>'
      : '<span class="unlinked">' + esc(e.label) + '</span>';
    var note = e.status === 'alias' ? 'Forwards to ' + e.target + '.' : (e.note && e.note.split(' ').length > 3 ? e.note : NOTE_FIX[e.path] || e.note);
    var use = e.role === 'generated-place'
      ? '<a class="use-link" href="#/use?' + esc(String(new URLSearchParams({ kind: 'place-reference', geoid: e.geoid, label: e.label, href: e.href, from: location.hash || '#/' }))) + '">Save to a project</a>'
      : e.viewHref ? '<a class="use-link" href="' + esc(e.viewHref) + '">Open in Housing costs by county \u2192</a>' : '';
    return '<li>' + link + '<span class="status status-' + esc(e.status) + '">' + esc(STATUS[e.status]) + '</span>' +
      (note ? '<p class="note"' + (e.noteTerms ? ' data-no-source="' + esc(e.noteTerms) + '"' : '') + '>' + esc(note) +
        // A description that states a figure names the figure's dated source (scripts/build-route-catalog.js).
        (e.noteSource ? ' Source: <a href="' + esc(e.noteSource.href) + '">' + esc(e.noteSource.label) + '</a>.' : '') + '</p>' : '') + use + '</li>';
  }

  function list(entries) {
    return '<ul class="route-list">' + entries.map(item).join('') + '</ul>';
  }

  // The full list in groups: one card per group with its count, each opening its folded list.
  var GROUPS = [['places', 'Town or county'], ['opportunities', 'Find a site'], ['guides', 'Policy and research'], ['data', 'Data and methods'],
    ['members', 'Member tools'], ['projects', 'Projects'], ['assistance', 'Housing help'], ['home', 'Home'], ['utilities', 'Site pages'], ['aliases', 'Old addresses']];
  function groups(entries) {
    var named = GROUPS.map(function (g) { return g[0]; });
    var sets = GROUPS.map(function (g) { return [g, entries.filter(function (e) { return e.hub === g[0]; })]; })
      .concat([[['other', 'Other'], entries.filter(function (e) { return named.indexOf(e.hub) < 0; })]])
      .filter(function (x) { return x[1].length; });
    var here = location.hash.split('?')[0];
    return '<ul class="tool-groups">' + sets.map(function (x) {
      return '<li><a href="' + esc(here) + '" data-jump="tools-' + esc(x[0][0]) + '"><span class="tg-n">' + x[1].length + '</span><span class="tg-t">' + esc(x[0][1]) + '</span></a></li>';
    }).join('') + '</ul>' + sets.map(function (x) {
      return '<details class="tool-group" id="tools-' + esc(x[0][0]) + '"><summary>' + esc(x[0][1]) + ' <span class="note">(' + x[1].length + ')</span></summary>' + list(x[1]) + '</details>';
    }).join('');
  }

  function inHub(hub, filter) {
    return catalog.entries.filter(function (e) { return e.hub === hub && (!filter || filter(e)); });
  }

  function matches(q) {
    var words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return function (e) {
      // The list shows the menu's name (shownName); search finds a tool by that name or its catalog label.
      var hay = (e.label + ' ' + shownName(e) + ' ' + e.path + ' ' + (e.geoid || '')).toLowerCase();
      return words.every(function (w) { return hay.indexOf(w) > -1; });
    };
  }

  // picker: this box is the page's place picker, and these are the step bar's button words for it (site/step-bar.js).
  function searchBox(id, label, value, placeholder, picker) {
    return '<form class="search" role="search" data-search="' + id + '">' +
      '<label for="' + id + '">' + esc(label) + '</label>' +
      '<input id="' + id + '" name="q" type="search" autocomplete="off" value="' + esc(value) + '" placeholder="' + esc(placeholder) + '"' + (picker ? ' data-place-picker="' + esc(picker) + '"' : '') + '>' +
      '</form>';
  }

  function capped(entries, max) {
    var shown = entries.slice(0, max);
    return '<p class="count" role="status">' + (entries.length === 0 ? 'No matches.' : entries.length > max
      ? 'Showing ' + max + ' of ' + entries.length + '. Type more to narrow the list.' : entries.length + (entries.length === 1 ? ' match.' : ' matches.')) + '</p>' + list(shown);
  }

  // Build a deal lists its tools once: not itself, not market-analysis.html (it forwards to
  // deal-market-analysis.html, already listed), and not the bare brief reader, which needs a brief id.
  var PROJECT_TOOLS_SKIP = ['deal-hub.html', 'market-analysis.html', 'research-brief.html'];

  var VIEWS = {
    home: function () {
      var r = recent();
      return '<h1>Colorado housing, from need to a project</h1>' +
        '<p class="lede">Start with a place, an opportunity or a project. Every tool on the site is still here.</p>' +
        searchBox('home-place', 'Find a town or county', '', 'For example Fruita or Mesa County') +
        '<ul class="choices">' +
        choice('#/places', 'Town or county', 'Housing need, incomes and rents for any Colorado place.') +
        choice('#/opportunities', 'Find an opportunity', 'Locations, preservation risks, public land and awards.') +
        choice('#/projects', 'Scope a project', 'Market, homes and rents, then the financials.') +
        choice('#/assistance', 'Get housing help', 'For people looking to buy or rent a home.') +
        choice('#/guides', 'Guides and research', 'How deals work in Colorado, policy and news.') +
        choice('#/data', 'Data and methods', 'Sources, freshness and how the calculations work.') +
        '</ul>' +
        (r.length ? '<h2>Recent in this browser</h2>' + '<ul class="route-list">' + r.map(function (x) { return '<li><a href="' + esc(x.href) + '">' + esc(x.label) + '</a></li>'; }).join('') + '</ul>' : '') +
        '<p><a href="#/tools">See all ' + catalog.total + ' pages</a></p>';
    },
    places: function (p) {
      var q = p.get('q') || '';
      var tools = inHub('places', function (e) { return e.role !== 'generated-place' && e.role !== 'directory'; });
      var profiles = inHub('places', function (e) { return e.role === 'generated-place'; });
      return hubHead('places') +
        searchBox('place-q', 'Find a town or county profile', q, 'Name or GEOID') +
        (q ? capped(profiles.filter(matches(q)), 25) : '<p class="count">' + profiles.length + ' place profiles. Type a name to find one.</p>') +
        '<h2>Tools for any place</h2>' + list(tools) +
        '<h2>Directory</h2>' + list(inHub('places', function (e) { return e.role === 'directory'; }));
    },
    opportunities: function () { return hubHead('opportunities') + list(inHub('opportunities')); },
    projects: function () {
      var mine = LabProjects.list();
      var legacy = LabProjects.legacyPreview();
      return hubHead('projects') + rentOwn() +
        '<div class="callout">Exploring never starts a project. Results go into a project only when you choose \u201cSave to a project\u201d.</div>' +
        '<h2>Your projects</h2>' + (LabProjects.persistent() ? '<p class="note">Saved in this browser only. Nothing is sent anywhere.</p>' : NOT_STORED) +
        (mine.length ? '<ul class="route-list">' + mine.map(function (p) {
          return '<li><a href="#/project/' + esc(p.projectId) + '">' + esc(p.name) + '</a><span class="status">' + esc(KIND[p.kind]) + '</span>' +
            '<p class="note">' + esc(p.jurisdiction ? p.jurisdiction.name : 'No place set') + ' \u00b7 ' + (LabProjects.isTemporary(p.projectId) ? 'not saved, this visit only' : 'saved ' + esc(when(p.savedAt))) + '</p></li>';
        }).join('') + '</ul>' : '<p>No projects yet.</p>') +
        newProjectForm('', '') +
        '<p class="note"><a href="#/open-deal">Open a shared deal</a> from a share link or deal file.</p>' +
        (legacy.subject || legacy.projects.length ? '<div class="callout">This browser also has records from the full market study or the older workflow pages. They are not used here unless you import them from a project page.</div>' : '') +
        '<h2>Current project tools</h2>' + list(inHub('projects', function (e) { return PROJECT_TOOLS_SKIP.indexOf(e.path) < 0; })) +
        // CHFA's deadlines, moved here from Home's old "Due next" (paul, 5 Dec 2026; site/home.js dueSection), for the type
        // picked in "What are you building?" (paul, 8 Dec 2026).
        (global.LabDue ? global.LabDue.section('developers', rentOwnNow()) : '');
    },
    guides: function () {
      return hubHead('guides') +
        list(inHub('guides', function (e) { return e.role !== 'embedded-map'; })) +
        '<h2>Maps from the Colorado housing costs article</h2>' + list(inHub('guides', function (e) { return e.role === 'embedded-map'; }).map(inCountyView));
    },
    data: function () { return hubHead('data') + list(inHub('data')); },
    assistance: function () { return hubHead('assistance') + list(inHub('assistance')); },
    members: function () {
      return hubHead('members') +
        '<div class="callout">These tools stay on the member site, behind the same sign-in and gate as today. This site links to them and does not copy them or their data. <a href="#/request-access">Request a quote</a> for access.</div>' +
        list(LAB.members.concat(inHub('members')));
    },
    project: function (p, parts) { return projectView(LabProjects.get(parts[1]), p.get('delete') === 'ask', p.get('place') || ''); },
    use: function (p) { return useView(p); },
    tools: function (p) {
      var q = p.get('q') || '';
      var all = catalog.entries.filter(function (e) { return e.hub !== 'internal'; });
      var nonPlace = all.filter(function (e) { return e.role !== 'generated-place'; });
      return hubHead('tools') + searchBox('tools-q', 'Search all pages', q, 'Tool, guide or place name') +
        (q ? capped(all.filter(matches(q)), 50) : '<p class="count">' + nonPlace.length + ' tools and guides, plus ' + (all.length - nonPlace.length) + ' place profiles (search to find one).</p>' + groups(nonPlace)) +
        '<h2>Other files</h2>' + list(catalog.entries.filter(function (e) { return e.hub === 'internal'; }));
    }
  };

  var KIND = { development: 'Development site', strategy: 'Place strategy' };
  var EVIDENCE = [
    { kind: 'place-reference', title: 'Need and market: place', step: null },
    { kind: 'market-snapshot', title: 'Need and market: market area', step: 4 },
    { kind: 'site-reference', title: 'Site', step: null },
    { kind: 'rent-schedule', title: 'Homes and affordability', step: null },
    { kind: 'financials', title: 'Financials', step: null },
    { kind: 'quick-estimate', title: 'Quick tax credit estimate', step: null }
  ];
  var STATE = { 'not attached': 'Not added', attached: 'Added, not reviewed', reviewed: 'Reviewed', stale: 'Out of date' };

  function when(iso) { return iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'never'; }

  function newProjectForm(name, place, extra) {
    return '<form class="stack" data-action="create">' + (extra || '') +
      '<h2>Start a project</h2>' +
      '<label for="np-name">Project name</label><input id="np-name" name="name" required value="' + esc(name) + '">' +
      '<fieldset><legend>What kind of project?</legend>' +
      '<label><input type="radio" name="kind" value="development" checked> A development site: one site, its homes and its numbers</label>' +
      '<label><input type="radio" name="kind" value="strategy"> A place strategy: a plan for one jurisdiction that can list several sites</label></fieldset>' +
      '<p class="note">' + (place ? 'Place: ' + esc(place) : 'On the next page you give the site\u2019s address, or its jurisdiction (town, city or county).') + '</p>' +
      '<button type="submit">Start project</button></form>';
  }

  // Shown wherever a project would otherwise read as saved while the browser is refusing to store it.
  var NOT_STORED = '<div class="callout" role="alert"><p><strong>Not saved.</strong> This browser is not storing data for this site (private browsing, blocked site data or full storage), ' +
    'so projects last only until this tab is closed or reloaded. To keep one, open its Financials and use \u201cDownload deal file\u201d, or allow site data and start again.</p></div>';

  // Every Colorado place a project can be in: the town and CDP profiles, and the 64 counties once the place data
  // has loaded (that load redraws the page).
  function placeOptions() {
    var Pl = global.LabPlaces, counties = [];
    if (Pl) { Pl.data(); counties = Pl.countyEntries(); }
    return counties.concat(catalog.entries.filter(function (e) { return e.role === 'generated-place' && e.geoid; }));
  }
  function placeHits(q, opts) {
    var words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
    return opts.filter(function (e) { var hay = (e.label + ' ' + e.geoid).toLowerCase(); return words.every(function (w) { return hay.indexOf(w) > -1; }); });
  }
  // A place with its county ("Glendale, Arapahoe County"), so two places that share a name can be told apart
  // before one is saved. Until the place data has loaded, a name that two places share carries its GEOID.
  function placeLabel(e, list) {
    var Pl = global.LabPlaces, sh = Pl && Pl.data(), d = sh && sh.data;
    if (String(e.geoid).length === 5) return e.label;
    var rec = d && d.gapPlace && d.gapPlace.places[e.geoid], fips = rec && rec.containing_county_fips;
    var c = fips && Pl.countyEntries().filter(function (x) { return x.geoid === fips; })[0];
    if (c) return e.label + ', ' + c.label;
    var twin = (list || []).some(function (x) { return x !== e && x.label === e.label; });
    return twin ? e.label + ' (' + e.geoid + ')' : e.label;
  }
  // A place named exactly as the project is ("grand junction", "Fruita project"). It is offered, never set unasked.
  function namedPlace(name, opts) {
    var n = String(name || '').toLowerCase().replace(/\s+project(\s+\d+)?$/, '').replace(/\s+/g, ' ').trim();
    var hits = opts.filter(function (e) { return e.label.toLowerCase() === n; });
    return hits.length === 1 ? hits[0] : null;
  }

  // A site found by its address (paul, 5 Dec 2026: "not an address now?"). The Rental market check finds it, works
  // out its town and county, and saves the site to this project and scenario, then comes back here.
  function addressHref(p, s) {
    return '#/market?p=' + encodeURIComponent(p.projectId) + '&s=' + encodeURIComponent(s.scenarioId) + '&back=' + encodeURIComponent('#/project/' + p.projectId);
  }

  // Where the project is. With no place the project page asks for one first: the Recommendation and the place's
  // need figures read the project's place, and nothing else on these pages sets it.
  function placeSection(p, q) {
    var opts = placeOptions(), hits = q ? placeHits(q, opts).slice(0, 8) : [];
    var guess = !p.jurisdiction ? namedPlace(p.name, opts) : null;
    var pick = function (e, words, cls) { return '<button type="submit" name="geoid" value="' + esc(e.geoid) + '"' + (cls ? ' class="' + cls + '"' : '') + '>' + esc(words) + '</button>'; };
    var body = '<form class="search" role="search" data-place-search="' + esc(p.projectId) + '"><label for="project-place-q">Find a jurisdiction: town, city or county</label>' +
      '<input id="project-place-q" name="q" type="search" autocomplete="off" value="' + esc(q) + '" placeholder="For example Grand Junction or Mesa County"></form>' +
      (q ? (hits.length ? '<form data-action="set-place" data-project="' + esc(p.projectId) + '"><ul class="place-picks">' +
        hits.map(function (e) { return '<li>' + pick(e, placeLabel(e, opts), 'quiet') + '</li>'; }).join('') + '</ul></form>'
        : '<p class="note">No Colorado place matches that name.</p>') : '');
    if (!p.jurisdiction) {
      return '<section class="callout project-place" aria-labelledby="project-place-h"><h2 id="project-place-h">Where is this project?</h2>' +
        '<p>' + (p.kind === 'development' ? 'Start with the site\u2019s address, or its jurisdiction (town, city or county).' : 'Pick its jurisdiction (town, city or county) first.') + ' The Recommendation reads the project\u2019s place, and so do the place\u2019s need figures.</p>' +
        (p.kind === 'development' && p.scenarios && p.scenarios[0] ? '<p>Have the site\u2019s address? <a class="button-link secondary" href="' + esc(addressHref(p, p.scenarios[0])) + '">Find the site by address</a></p>' +
          '<p class="note">The address sets the jurisdiction for you, and the site is saved with the project.</p><p class="note">Or pick the jurisdiction:</p>' : '') +
        (guess && !q ? '<form data-action="set-place" data-project="' + esc(p.projectId) + '"><p>Is it in ' + esc(placeLabel(guess, opts)) + '?</p>' + pick(guess, 'Use ' + guess.label) + '</form><p class="note">Or find another place:</p>' : '') +
        body + '</section>';
    }
    return '<details class="project-place"' + (q ? ' open' : '') + '><summary>Change the place</summary>' +
      '<p class="note">The place, market area, homes and rents and Financials run saved for ' + esc(p.jurisdiction.name) + ' are then marked out of date. Nothing is deleted.</p>' + body + '</details>';
  }

  // The one thing to do next in a scenario, so the project page always has a way forward.
  function nextStep(p, s) {
    var at = esc(p.projectId) + '/' + esc(s.scenarioId);
    var st = function (kind) { return LabProjects.stateOf(p.projectId, s.scenarioId, kind); };
    // A unit-grid scenario carries its homes and rents in Financials, so it needs no saved schedule.
    var grid = p.overrides && p.overrides[s.scenarioId] && p.overrides[s.scenarioId].manualMix;
    var go = function (href, words, why) { return '<p class="next-step"><strong>Next:</strong> ' + (why ? esc(why) + ' ' : '') + '<a class="button-link" href="' + href + '">' + esc(words) + '</a></p>'; };
    if (!p.jurisdiction) return '<p class="next-step"><strong>Next:</strong> pick the project\u2019s jurisdiction, above.</p>';
    if (!grid && st('rent-schedule') === 'not attached') return go('#/homes/' + at, 'Set homes and rents');
    if (!grid && st('rent-schedule') === 'stale') return go('#/homes/' + at, 'Save homes and rents again', 'The homes and rents are out of date.');
    if (st('financials') === 'not attached') return go('#/financials/' + at, 'Run Financials');
    if (st('financials') === 'stale') return go('#/financials/' + at, 'Run Financials again', 'The saved run is out of date.');
    return go('#/recommendation?g=' + esc(encodeURIComponent(p.jurisdiction.geoid)) + '&amp;p=' + esc(encodeURIComponent(p.projectId)) + '&amp;s=' + esc(encodeURIComponent(s.scenarioId)),
      'See the Recommendation for ' + p.jurisdiction.name);
  }

  // A saved project opens under its own place (release check, 31 Dec 2026: "Salida site" opened with "Working on:
  // Lake County", the last place visited). Its place becomes the working place, as a page opened on a place does
  // (site/step-bar.js viewing: a member's kept site still stays, and the bar offers the one tap to switch).
  function workOnProject(p) {
    if (p && p.jurisdiction && global.LabStep && global.LabStep.viewing) global.LabStep.viewing(p.jurisdiction.geoid, p.jurisdiction.name);
  }
  function projectView(p, askDelete, placeQ) {
    workOnProject(p);
    if (!p) return '<a class="back-link" href="#/projects">\u2190 Projects</a><h1>Project not found</h1><p class="lede">It is not saved in this browser.</p>';
    var rows = p.scenarios.map(function (s) {
      return '<h3>' + esc(s.name) + '</h3><ul class="route-list">' + EVIDENCE.map(function (ev) {
        var st = LabProjects.stateOf(p.projectId, s.scenarioId, ev.kind);
        var att = p.attachments.filter(function (a) { return a.scenarioId === s.scenarioId && a.kind === ev.kind && a.state !== 'replaced'; })[0];
        var detail = att ? esc(att.label) + '. ' + (att.staleReason ? esc(att.staleReason) + '. ' : '') + 'Added ' + esc(when(att.attachedAt)) + '.'
          : ev.step && ev.kind !== 'rent-schedule' ? 'Not built yet (step ' + ev.step + ').' : 'Nothing added yet.';
        var back = att && att.origin && att.origin.route ? ' <a href="' + esc(att.origin.route) + '">Open where it came from</a>' : '';
        if (ev.kind === 'site-reference' && !att) back += ' <a href="' + esc(addressHref(p, s)) + '">Find the site by address</a>';
        if (ev.kind === 'rent-schedule') back += ' <a href="#/homes/' + esc(p.projectId) + '/' + esc(s.scenarioId) + '">' + (att ? 'Open the schedule' : 'Set homes and rents') + '</a>';
        return '<li><span class="unlinked">' + esc(ev.title) + '</span><span class="status state-' + esc(st.replace(' ', '-')) + '">' + esc(STATE[st]) + '</span>' +
          '<p class="note">' + detail + back + '</p></li>';
      }).join('') + '</ul>' + nextStep(p, s) + (global.LabStart ? global.LabStart.section(p, s) : '');
    }).join('');
    return '<a class="back-link" href="#/projects">\u2190 Projects</a><h1>' + esc(p.name) + '</h1>' +
      '<p class="lede">' + esc(KIND[p.kind]) + ' \u00b7 ' + esc(p.jurisdiction ? p.jurisdiction.name : 'No place set') + '</p>' +
      (LabProjects.isTemporary(p.projectId) ? NOT_STORED : '') + (p.jurisdiction ? '' : placeSection(p, placeQ)) +
      '<p class="note">' + (LabProjects.isTemporary(p.projectId) ? 'Last changed ' : 'Saved in this browser ') + esc(when(p.savedAt)) + '. \u201cAdded\u201d means the evidence is stored with the project; \u201cReviewed\u201d means someone checked it.</p>' +
      (p.jurisdiction ? placeSection(p, placeQ) : '') +
      rows + '<h2>Brief</h2><p>Not built yet. It will list assumptions, open questions and sources, and will not give a verdict the evidence does not support.</p>' +
      // The confirmation is part of the page: a browser dialog is not shown in every place the lab runs.
      (askDelete
        ? '<form data-action="delete" data-project="' + esc(p.projectId) + '" class="callout" role="alert"><p><strong>Delete ' + esc(p.name) + ' from this browser?</strong> Its scenarios and saved evidence go too. This cannot be undone.</p>' +
          '<div class="actions"><button type="submit" name="confirm" value="yes">Delete the project</button><a class="button-link secondary" href="#/project/' + esc(p.projectId) + '">Keep it</a></div></form>'
        : '<form data-action="delete" data-project="' + esc(p.projectId) + '"><button type="submit" class="quiet">Delete this project from this browser</button></form>');
  }

  // "Fruita project", then "Fruita project 2", so a second project never looks like the first.
  function freshName(base, mine) {
    var taken = mine.map(function (p) { return p.name; });
    if (taken.indexOf(base) < 0) return base;
    for (var n = 2; ; n++) if (taken.indexOf(base + ' ' + n) < 0) return base + ' ' + n;
  }

  function useView(params) {
    var label = params.get('label') || '';
    var from = params.get('from') || '#/';
    var mine = LabProjects.list();
    var done = params.get('done');
    if (done) {
      return '<h1>Added to ' + esc(done) + '</h1><p class="lede">' + esc(label) + ' is now part of that project.</p>' +
        '<p><a class="button-link" href="' + esc(from) + '">Back to where you were</a></p>' +
        '<p><a href="#/project/' + esc(params.get('project')) + '">Open the project</a></p>';
    }
    return '<a class="back-link" href="' + esc(from) + '">\u2190 Back without adding</a>' +
      '<h1>Use in a project</h1><p class="lede">Add <strong>' + esc(label) + '</strong> to a project. Nothing is added until you confirm.</p>' +
      '<p class="note">What is stored: a link to the place profile and its ID. Figures are not copied, so they stay as the place profile shows them.</p>' +
      (mine.length ? '<form class="stack" data-action="attach"><fieldset><legend>Choose a project</legend>' + mine.map(function (p) {
        var full = LabProjects.get(p.projectId);
        var conflict = p.jurisdiction && p.jurisdiction.geoid !== params.get('geoid')
          ? ' <span class="note">This project is in ' + esc(p.jurisdiction.name) + '; its place will not change.</span>'
          : !p.jurisdiction ? ' <span class="note">It has no place yet, so its place becomes ' + esc(label) + '.</span>' : '';
        return full.scenarios.map(function (s) {
          // Two projects can share a name, so each choice also shows its place and when it was saved.
          return '<label><input type="radio" name="target" required value="' + esc(p.projectId + '|' + s.scenarioId) + '"> ' + esc(p.name) + ' (' + esc(s.name) + ')' +
            ' <span class="note">' + esc(p.jurisdiction ? p.jurisdiction.name : 'No place set') + ' \u00b7 saved ' + esc(when(p.savedAt)) + '</span>' + conflict + '</label>';
        }).join('');
      }).join('') + '</fieldset><button type="submit">Add to this project</button></form><p>Or start a new one:</p>' : '') +
      newProjectForm(freshName(label + ' project', mine), label, '<input type="hidden" name="attachAfter" value="1">');
  }

  function choice(href, title, text) {
    return '<li class="choice"><a href="' + href + '"><h3>' + esc(title) + '</h3><p>' + esc(text) + '</p></a></li>';
  }

  // Which of the five menus each hub sits under, for its breadcrumbs.
  var HUB_MENU = { places: 'places', opportunities: 'deal', projects: 'deal', guides: 'policy', data: 'data' };
  // Rent or own (paul, 4 Dec 2026, proposal "Rent or own paths"): one choice, kept in this browser under the key the step
  // bar already reads (site/step-bar.js PRODUCT_KEY, the live site's js/components/workflow-progress.js), so the steps
  // open the for-sale tools for homes for sale. Before this only the old New project page could set it. An open
  // project's own choice still wins there (step-bar.js product()).
  var RENT_OWN = [
    ['lihtc-rental', 'Rental homes', 'Tax credit rentals for households earning up to 80% of area median income (AMI).', [['#/market', 'Rental market check'], ['deal-calculator.html', 'Tax credit deal calculator']]],
    ['middle-income-rental', 'Middle-income rental', 'Rentals for households earning 80% to 120% of area median income (AMI), up to 140% in rural resort counties. The rental market check counts renters only up to 80%.', [['#/middle-income', 'the Middle-income rental guide'], ['deal-calculator.html?kind=mid', 'the Middle-income deal calculator']]],
    ['for-sale', 'Homes for sale', 'Deed-restricted, land trust or shared-equity homes.', [['#/for-sale', 'Buyer market check'], ['for-sale-calculator.html', 'For-sale deal calculator']]],
    ['mixed', 'Some of each', 'Rental steps first, with the for-sale tools listed under the step bar.', [['#/market', 'Rental market check'], ['#/for-sale', 'Buyer market check']]]];
  var RENT_OWN_KEY = 'coho:guided-product';
  function rentOwnNow() {
    var S = global.LabStep, p = S && S.product ? S.product() : null;
    return RENT_OWN.some(function (r) { return r[0] === p; }) ? p : null;
  }
  function rentOwn() {
    var now = rentOwnNow();
    var pick = RENT_OWN.filter(function (r) { return r[0] === now; })[0];
    return '<fieldset class="rent-own" id="rent-own" data-no-source="definition"><legend>What are you building?</legend><div class="rent-own-opts">' +
      RENT_OWN.map(function (r) {
        return '<label class="rent-own-opt"><input type="radio" name="rent-own" value="' + esc(r[0]) + '"' + (r[0] === now ? ' checked' : '') + '>' +
          '<span><strong>' + esc(r[1]) + '</strong><span class="note">' + esc(r[2]) + '</span></span></label>';
      }).join('') + '</div>' +
      '<p class="note" aria-live="polite">' + (pick ? 'Start with ' + pick[3].map(function (l) { return '<a href="' + esc(PORT_HREF(l[0])) + '">' + esc(l[1]) + '</a>'; }).join(' or ') + '. The step bar follows this choice.'
        : 'Pick one and the step bar opens the tools that fit: rental tools for rentals, buyer and for-sale tools for homes for sale. Kept in this browser only.') + '</p></fieldset>';
  }
  // A lab route opens its ported page; a live-site file (no #) opens on the live site, or on the site a port is part of.
  function PORT_HREF(route) {
    if (route.charAt(0) !== '#') return (global.LAB_LIVE != null ? global.LAB_LIVE : 'https://cohoanalytics.com/') + route;
    var P = global.LAB_PORT; return P && P.href ? (P.href(route) || route) : route;
  }
  function hubHead(key) {
    var T = global.LabTpl;
    if (!T) return '<a class="back-link" href="#/">← Home</a><h1>' + esc(HUBS[key].title) + '</h1><p class="lede">' + esc(HUBS[key].lede) + '</p>';
    var t = HUB_MENU[key] ? T.trail(HUB_MENU[key]) : null, menu = t && t[1] && t[1].label !== HUBS[key].title ? t[1].label : null;
    var crumbs = t ? t.slice(0, 1).concat([{ label: HUBS[key].title }]) : [{ label: 'Home', href: '#/' }, { label: HUBS[key].title }];
    return T.head({ kind: 'hub', crumbs: crumbs, title: HUBS[key].title, answer: esc(HUBS[key].lede), kindLabel: menu });
  }

  // The control that has focus, described so it can be found again after the page is redrawn.
  var lastTab = null;
  document.addEventListener('keydown', function (ev) { lastTab = ev.key === 'Tab' ? { at: Date.now(), back: ev.shiftKey } : null; }, true);
  var lastIn = null;
  document.addEventListener('focusin', function (ev) { lastIn = ev.target; }, true);
  function heldFocus() {
    var el = document.activeElement, tab = lastTab && Date.now() - lastTab.at < 250 ? lastTab : null;
    // While Tab is moving focus the browser reports no focused control, so use the one being left.
    if ((!el || el === document.body) && tab && lastIn && main.contains(lastIn)) el = lastIn;
    else tab = null;
    if (!el || el === main || !main.contains(el)) return null;
    var sel = el.id ? '#' + (global.CSS && CSS.escape ? CSS.escape(el.id) : el.id)
      : el.name ? el.tagName.toLowerCase() + '[name="' + String(el.name).replace(/["\\]/g, '\\$&') + '"]' +
        (el.type === 'radio' ? '[value="' + String(el.value).replace(/["\\]/g, '\\$&') + '"]' : '') : null;
    return sel ? { sel: sel, tab: tab } : null;
  }
  function refocus(held) {
    global.setTimeout(function () {
      var now = document.activeElement;
      if (now && now !== document.body && now !== main && document.contains(now)) return;
      var el; try { el = main.querySelector(held.sel); } catch (e) { el = null; }
      if (!el) return;
      if (held.tab) {
        var all = Array.prototype.filter.call(main.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])'),
          function (n) { return n === el || (!n.disabled && n.type !== 'hidden' && !n.closest('details:not([open]) > :not(summary)') && n.getClientRects().length); });
        var next = all[all.indexOf(el) + (held.tab.back ? -1 : 1)];
        if (next) el = next;
      }
      el.focus({ preventScroll: true });
    }, 0);
  }

  function render() {
    var route = parseHash();
    // In a port into the public site (window.LAB_PORT), a route that hub does not carry opens the public
    // page it rebuilds instead; replace() keeps Back on the page the reader came from.
    var away = global.LAB_PORT && global.LAB_PORT.leave(location.hash || '#/');
    // A member-site address goes through the member sign-in chooser on cohoanalytics.com, as a click does (nav.js).
    if (away) { location.replace(typeof global.__cohoMemberHref === 'function' ? global.__cohoMemberHref(away) : away); return; }
    // The view is looked up by the route table's own names, never by the address text itself.
    var key = Object.keys(VIEWS).filter(function (k) { return k === route.view; })[0];
    var view = key && typeof VIEWS[key] === 'function' ? VIEWS[key] : null;
    // Which place the charts on this page describe; a place page sets it, every other page leaves it empty,
    // so a chart's CSV never carries the last place visited.
    global.LAB_VIZ_CONTEXT = null;
    var held = heldFocus();
    main.innerHTML = typeof view === 'function' ? view(route.params, route.parts)
      : VIEWS['not-found'] ? VIEWS['not-found'](route.params, route.parts) : '<h1>Page not found</h1><p class="lede">There is no page at this address.</p><p><a href="#/">Go to Home</a></p>';
    // A link to an old page that now forwards to a view goes straight to the view (site/nav.js MOVED).
    if (global.LabNav && global.LabNav.retarget) global.LabNav.retarget(main);
    // The step bar sits in one place on every page that has it: first in the page, just under the main
    // navigation (paul, 12 Nov), with its slim line right after it.
    var spBar = main.querySelector('.step-path');
    if (spBar && main.firstChild !== spBar) {
      var spSlim = main.querySelector('[data-sp-sticky]');
      main.insertBefore(spBar, main.firstChild);
      if (spSlim) main.insertBefore(spSlim, spBar.nextSibling);
    }
    // A tab row that swipes sideways on a phone opens with the current tab in view.
    var curTab = main.querySelector('.tabs [aria-current="page"]'), tabList = curTab && curTab.closest('ul');
    if (tabList && tabList.scrollWidth > tabList.clientWidth) tabList.scrollLeft = Math.max(0, curTab.offsetLeft - tabList.offsetLeft - 16);
    // Fold the source lines before anything below measures the page, so a redraw keeps the reader's place.
    // Folding measures the new page (a one-line source stays open, site/templates.js oneLine). That first layout can
    // let the browser's scroll anchoring nudge the reader on a redraw in place, so put them back where they were.
    var foldY = global.scrollY;
    if (global.LabTpl && global.LabTpl.foldSources) global.LabTpl.foldSources();
    if (render.started && global.scrollY !== foldY) global.scrollTo(0, foldY);
    if (global.LabTpl && global.LabTpl.sortable) global.LabTpl.sortable();
    if (global.LabTpl && global.LabTpl.pageTabs) global.LabTpl.pageTabs();
    // A port points each link at what that site carries (window.LAB_PORT.fix).
    if (global.LAB_PORT && global.LAB_PORT.fix) global.LAB_PORT.fix(main);
    // The header names the working place on a page with no step bar (site/step-bar.js headerPlace).
    if (global.LabStep && global.LabStep.headerPlace) global.LabStep.headerPlace();
    // The two resident guides sit under Housing help, so that link shows as current on them.
    var navView = /^#\/guide\/(renter-help|homebuyer-help)\/?$/.test((location.hash || '').split('?')[0]) ? 'assistance' : route.view;
    document.querySelectorAll('.site-nav a').forEach(function (a) {
      if (a.dataset.hub === navView) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    var h1 = main.querySelector('h1');
    var suffix = global.LAB_TITLE || 'COHO lab preview';
    document.title = (route.view === 'home' ? suffix : h1.textContent + ' · ' + suffix);
    announce.textContent = h1.textContent;
    // A re-render for data that arrived (same address) leaves the menu as the reader has it; only a move closes it.
    if (!render.started || render.last !== location.hash) closeMenu();
    // Keep focus in the search box while typing; otherwise move focus to the new view.
    var input = main.querySelector('input[name="q"]');
    if (input && route.params.get('q') != null) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
    // A re-render for data that arrived (same address) leaves focus where the reader has it.
    else if (render.started && render.last !== location.hash) main.focus({ preventScroll: true });
    // A redraw in place (a field was changed) rebuilds the form. Put focus back on the field the reader was
    // using, or on the next one if they pressed Tab to leave it, so a keyboard user is not sent to the top.
    if (held && render.started && render.path === location.hash.split('?')[0]) refocus(held);
    // A link to another page opens at its top, as a new page would on the live site. A change to the same
    // page's address (a filter, a picker, a tab) keeps the reader where they are.
    var path = location.hash.split('?')[0];
    if (render.started && render.path !== path) global.scrollTo(0, 0);
    render.path = path;
    render.started = true;
    render.last = location.hash;
  }

  function closeMenu() {
    var nav = document.getElementById('site-nav');
    nav.classList.remove('open');
    document.querySelector('.menu-toggle').setAttribute('aria-expanded', 'false');
  }

  // Search terms live in the hash, so Back restores the list a visitor was looking at.
  main.addEventListener('input', function (ev) {
    var form = ev.target.form;
    // The project page's place search rides in its own address, so the list survives a redraw and Back.
    if (form && form.dataset.placeSearch) {
      history.replaceState(null, '', '#/project/' + form.dataset.placeSearch + (ev.target.value ? '?place=' + encodeURIComponent(ev.target.value) : ''));
      render();
      return;
    }
    if (!form || !form.dataset.search) return;
    var target = form.dataset.search === 'tools-q' ? 'tools' : form.dataset.search === 'search-q' ? 'search' : 'places';
    var next = '#/' + target + (ev.target.value ? '?q=' + encodeURIComponent(ev.target.value) : '');
    if (form.dataset.search === 'home-place') {
      // The rebuilt Home answers on Home: the search rides in its own address (#/?q=), with the role picked.
      if (!global.LabHome) { location.hash = next; return; }
      var hp = new URLSearchParams(parseHash().params);
      hp.delete('town');
      if (ev.target.value) hp.set('q', ev.target.value); else hp.delete('q');
      var hs = hp.toString();
      history.replaceState(null, '', '#/' + (hs ? '?' + hs : ''));
      render();
      return;
    }
    history.replaceState(null, '', next);
    render();
  });
  main.addEventListener('change', function (ev) {
    var t = ev.target;
    if (!t || t.name !== 'rent-own') return;
    try { global.localStorage.setItem(RENT_OWN_KEY, t.value); } catch (e) { /* storage off: the choice lasts this page only */ }
    render();
    if (global.LabStep && global.LabStep.refresh) global.LabStep.refresh();
    var back = document.querySelector('input[name="rent-own"][value="' + t.value + '"]');
    if (back) back.focus();
  });
  main.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var form = ev.target;
    // Enter in Home's search picks the first match, and Home answers for it.
    if (form.dataset && form.dataset.search === 'home-place') {
      var hit = global.LabHome && global.LabHome.firstMatch ? global.LabHome.firstMatch(form.querySelector('input').value) : null;
      if (hit) { var sp = new URLSearchParams(parseHash().params); sp.delete('q'); sp.set('town', hit.geoid); location.hash = '#/?' + sp.toString(); }
      return;
    }
    var route = parseHash();
    var p = route.params;
    var fd = new FormData(form);
    function attachTo(projectId, scenarioId) {
      var project = LabProjects.get(projectId);
      // A project with no place takes the place added to it; one that has a place keeps it.
      if (!project.jurisdiction && p.get('geoid')) project = LabProjects.setJurisdiction(projectId, { geoid: p.get('geoid'), name: p.get('label') });
      LabProjects.attach(projectId, scenarioId, {
        kind: 'place-reference', label: p.get('label'),
        snapshot: { geoid: p.get('geoid'), name: p.get('label'), href: p.get('href') },
        origin: { route: p.get('from') || '#/' }
      });
      var done = new URLSearchParams(p);
      done.set('done', project.name); done.set('project', projectId);
      // Replace the chooser in history, so Back from the confirmation returns to the origin.
      history.replaceState(null, '', '#/use?' + done);
      render();
    }
    if (form.dataset.action === 'create') {
      var place = route.view === 'use' ? { geoid: p.get('geoid'), name: p.get('label') } : null;
      var created = LabProjects.create({ name: fd.get('name'), kind: fd.get('kind'), jurisdiction: place });
      if (fd.get('attachAfter')) attachTo(created.projectId, created.scenarios[0].scenarioId);
      else location.hash = '#/project/' + created.projectId;
    } else if (form.dataset.action === 'set-place') {
      // Set from the project page: the project's place, and the place itself added to each scenario, as "Use in
      // project" adds it from a place page.
      var pid = form.dataset.project, geoid = ev.submitter && ev.submitter.value;
      var hit = placeOptions().filter(function (e) { return e.geoid === geoid; })[0];
      if (!hit || !LabProjects.get(pid)) return;
      LabProjects.setJurisdiction(pid, { geoid: hit.geoid, name: hit.label });
      LabProjects.get(pid).scenarios.forEach(function (sc) {
        LabProjects.attach(pid, sc.scenarioId, { kind: 'place-reference', label: hit.label, snapshot: { geoid: hit.geoid, name: hit.label, href: hit.path }, origin: { route: '#/place/' + hit.geoid } });
      });
      history.replaceState(null, '', '#/project/' + pid);
      render();
    } else if (form.dataset.action === 'attach') {
      var target = String(fd.get('target')).split('|');
      attachTo(target[0], target[1]);
    } else if (form.dataset.action === 'delete') {
      if (ev.submitter && ev.submitter.value === 'yes') {
        LabProjects.remove(form.dataset.project);
        location.hash = '#/projects';
      } else {
        location.hash = '#/project/' + form.dataset.project + '?delete=ask';
      }
    }
  });
  // The skip link must not change the hash, or the router would treat #main as a page.
  document.querySelector('.skip-link').addEventListener('click', function (ev) { ev.preventDefault(); main.focus(); });
  main.addEventListener('click', function (ev) {
    var a = ev.target.closest('a[data-route-path]');
    if (a) remember({ label: a.textContent, href: a.getAttribute('href') });
  });
  (function () {
    var html = document.documentElement;
    // Light or dark: follows the device until the reader picks one; the pick is kept (the site's own key).
    // paul, 5 Dec 2026: the switch had moved to the footer and could not be found, so it is back in the header as a
    // small sun/moon button next to Menu; the footer keeps a worded copy. Both buttons drive the same choice.
    var btn = document.querySelector('.theme-toggle');
    if (btn) {
      var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
      var isDark = function () { return html.classList.contains('dark-mode') || (!html.classList.contains('light-mode') && !!(mq && mq.matches)); };
      var SUN = '<svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></svg>';
      var MOON = '<svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z"/></svg>';
      var foot = document.querySelector('.site-footer'), footBtn = null;
      if (foot && foot.contains(btn)) { footBtn = btn; btn = null; }
      else if (foot && !foot.querySelector('.theme-toggle')) { footBtn = document.createElement('button'); footBtn.type = 'button'; footBtn.className = 'theme-toggle in-footer'; var holder = document.createElement('p'); holder.className = 'footer-theme'; holder.appendChild(footBtn); foot.appendChild(holder); }
      if (btn) btn.classList.add('in-header');
      var label = function () {
        var d = isDark(), word = d ? 'Light mode' : 'Dark mode', aria = d ? 'Switch to light mode' : 'Switch to dark mode';
        if (btn) { btn.innerHTML = d ? SUN : MOON; btn.setAttribute('aria-label', aria); btn.setAttribute('title', word); btn.setAttribute('aria-pressed', String(d)); }
        if (footBtn) { footBtn.textContent = word; footBtn.setAttribute('aria-label', aria); footBtn.setAttribute('aria-pressed', String(d)); }
      };
      var flip = function () {
        var next = isDark() ? 'light' : 'dark';
        html.classList.remove('dark-mode', 'light-mode'); html.classList.add(next + '-mode');
        try { localStorage.setItem('coho-analytics-scheme', next); } catch (e) {}
        label();
      };
      if (btn) btn.addEventListener('click', flip);
      if (footBtn) footBtn.addEventListener('click', flip);
      if (mq && mq.addEventListener) mq.addEventListener('change', label);
      label();
    }
  })();
  document.querySelector('.menu-toggle').addEventListener('click', function () {
    var nav = document.getElementById('site-nav');
    var open = nav.classList.toggle('open');
    this.setAttribute('aria-expanded', String(open));
  });

  // Member-only views (paul, 25 Nov 2026, "approve the member moves" and "do it": the needs assessment's chapters,
  // scenarios, ranking and compare are for members). On the public site a view asks memberOnly() and, when it says
  // yes, shows memberCard() in its place; the member site (coho-backend, members.cohoanalytics.com or the old *.workers.dev) serves this same page and
  // shows the full view. The lab shows everything unless the address asks for the public view (?view=public).
  var MEMBER_SITE = 'https://members.cohoanalytics.com/';
  function memberOnly() {
    var host = String((global.location && global.location.hostname) || '');
    if (/\.workers\.dev$|^members\.cohoanalytics\.com$/.test(host)) return false;
    if (/[?&]view=public(&|$)/.test(String((global.location && global.location.search) || ''))) return true;
    return !!global.LAB_PORT;
  }
  // o: { title, what (one plain line), gets: [lines], free: [{ href, label }], page, id }. The member link opens the same
  // page and route on the member site.
  // One gold "Member" tag on every member part (paul, 28 Nov 2026, "is there a tag that should show a member page?",
  // "before the walkthrough"). It shows on the public site's member cards and stays when a member opens the part, so
  // a member can tell what their sign-in unlocked. The colours match the member site's Member \u2713 (member-mark.js).
  // One word with the menus' Members tag (site/nav.js MEMBERS_TAG; Codex whole-site review, 6 Dec 2026: tabs read "Member").
  function memberTag() { return '<span class="member-tag">Members</span>'; }
  // An unlocked member view: the tag on its own line above the view's first heading.
  function memberMark(html) {
    var s = String(html == null ? '' : html), i = s.search(/<h[12][\s>]/);
    var row = '<p class="member-tag-row">' + memberTag() + '</p>';
    return i < 0 ? row + s : s.slice(0, i) + row + s.slice(i);
  }
  function memberCard(o) {
    var page = String((global.location && global.location.pathname) || '').split('/').pop() || 'index.html';
    var to = MEMBER_SITE + page + String((global.location && global.location.hash) || '');
    // o.id names the heading when one page shows more than one card (Financials: lender schedules and the scenario
    // comparison).
    var hid = o.id || 'member-card-h';
    return '<section class="callout member-card" aria-labelledby="' + esc(hid) + '"><p class="ma-kicker member-tag-row">' + memberTag() + '</p>' +
      // A gated view that is the whole page (ranking, compare, scenarios) titles the page with it (page: true); a
      // gated chapter sits under its place's own h1.
      (o.page ? '<h1 id="' + esc(hid) + '">' + esc(o.title) + '</h1>' : '<h2 id="' + esc(hid) + '">' + esc(o.title) + '</h2>') + (o.what ? '<p>' + esc(o.what) + '</p>' : '') +
      (o.gets && o.gets.length ? '<ul>' + o.gets.map(function (g) { return '<li>' + esc(g) + '</li>'; }).join('') + '</ul>' : '') +
      '<div class="actions">' + (o.free || []).map(function (f) { return '<a class="button-link" href="' + esc(f.href) + '">' + esc(f.label) + '</a>'; }).join('') +
      '<a class="button-link' + ((o.free || []).length ? ' secondary' : '') + '" href="' + esc(to) + '">Member sign in</a>' +
      // A visitor without a sign-in asks through the request page, which says what members get (29 Nov 2026).
      '<a class="button-link secondary" href="#/request-access">Request member access</a></div></section>';
  }

  // Other lab modules (homes.js) add their views here before the first render.
  global.LabShell = {
    memberOnly: memberOnly, memberCard: memberCard, memberTag: memberTag, memberMark: memberMark, MEMBER_SITE: MEMBER_SITE,
    views: VIEWS, esc: esc, when: when, KIND: KIND, render: function () { render(); },
    // For views built in other files (places.js): the same catalog, rows and search box as the hubs here.
    catalog: function () { return catalog; }, list: list, searchBox: searchBox, hubHead: hubHead, matches: matches,
    inHub: function (hub, filter) { return inHub(hub, filter); }, recent: recent, choice: choice, workOnProject: workOnProject
  };

  // The first render waits for every script on the page, so views added by later files (homes.js,
  // financials.js, places.js) are in place even when the catalog arrives before they have run.
  var ready = new Promise(function (resolve) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', resolve); else resolve();
  });
  Promise.all([fetch((global.LAB_SITE || '') + 'route-catalog.json').then(function (r) { return r.json(); }), ready]).then(function (got) {
    catalog = got[0];
    window.addEventListener('hashchange', render);
    render();
  }).catch(function () {
    main.innerHTML = '<h1>The page list did not load</h1><p class="lede">Open this page through the local server described in the README.</p>';
  });
})(window);
