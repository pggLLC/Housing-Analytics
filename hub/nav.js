// The one menu: four menus (Get help, Your town, Build a deal, Learn; site map gate 2, 4 Dec 2026). Each opens a panel
// listing its pages with one line on what each answers.
// Pages rebuilt in the lab open here; the rest open the live site, and the panel says which.
(function (global) {
  'use strict';

  // A port into the public site sets LAB_LIVE to its own root, so these links stay on that site.
  var LIVE = global.LAB_LIVE != null ? global.LAB_LIVE : 'https://cohoanalytics.com/';

  // lab: a lab route. path: a live page, linked as cohoanalytics.com shows it today. out: another site, opened as is.
  // The one menu (site map, gate 2, paul 4 Dec 2026: "124 menu entries become 33"; Release 1 of the restructure):
  // four menus, one per kind of visitor, and every tool under one name in one place. Release 1 changes the menu and the
  // step list only: each entry opens the page that does its job today. A page an entry folds in (also:) leaves the menu
  // but keeps its own address, its hub card and its search entry, so no page or tool is lost. placed: the entry opens on
  // the place you are working on, as the steps do. The five steps are the path strip on Build a deal (PATH below), not
  // menu entries.
  var MENUS = [
    { id: 'help', title: 'Get help', question: 'I need a place to live', summary: 'Help to rent, buy or keep a home in Colorado.', hub: '#/assistance', views: ['assistance'], groups: [
      { title: 'Housing help', about: 'Rent help, eviction help, buying a home, and where to search.', items: [
        { label: 'Housing help', lab: '#/assistance', desc: 'Rent help, eviction help and vouchers. English y español.', also: [
          { label: 'Help for renters', lab: '#/guide/renter-help', desc: 'Rent help, eviction and legal help, and vouchers.' }] },
        { label: 'Help for homebuyers', lab: '#/guide/homebuyer-help', desc: 'Down payment help, grants and tax relief for Colorado buyers.' },
        { label: 'Find an affordable rental', out: 'https://www.coloradohousingsearch.com/', desc: 'Income-restricted rentals on ColoradoHousingSearch.com.' },
        { label: 'Housing help line', out: 'https://coloradohousingconnects.org/', desc: 'Colorado Housing Connects, free: 1-844-926-6632.' }] }
    ] },
    { id: 'places', title: 'Your town', question: 'How much housing does my town need, and what can it do?', summary: 'For towns, counties and housing authorities.', hub: '#/places', views: ['places', 'place', 'report'], groups: [
      { title: 'Your place', about: 'One town, county or community: its need, its plan and its options.', items: [
        { placed: true, placePage: true, label: 'Your town’s housing needs', lab: '#/place/0828745', desc: 'Need by income level. Summary free; chapters for members.', also: [
          { label: 'Pick a place', lab: '#/places', desc: 'Find any Colorado town, county or CDP.' },
          { label: 'Free report', lab: '#/report', desc: 'A printable needs and market summary for any place.' },
          { label: 'Scenarios', lab: '#/places/scenario', desc: 'Change the state forecast and see the homes needed.' },
          { label: 'Walking and biking', lab: '#/places/walk-bike', desc: 'How many homes can walk or bike to groceries, schools, care and jobs.' }] },
        { label: 'Prop 123 and housing plan', lab: '#/places/plan', desc: 'State deadlines, what is on record, and next moves.' },
        { label: 'What towns can do', lab: '#/places/attract-housing', desc: 'Local tools to get homes built, most useful first.', also: [
          { label: 'Local incentives', lab: '#/places/incentives', desc: 'Which housing tools each county and town has adopted.' }] },
        { label: 'Starting a housing authority', lab: '#/guide/housing-authority', desc: 'How a Colorado town or county creates one.' },
        { label: 'Homes at risk', lab: '#/opportunity/preservation', desc: 'Affordable homes that could be lost, and when.', also: [
          { draft: true, label: 'Preservation in Colorado', lab: '#/guide/preservation', desc: 'Right to buy, park sales and money to keep homes affordable.' }] }] },
      { title: 'Across Colorado', about: 'How places compare, and the state picture.', items: [
        { members: true, label: 'Compare places', lab: '#/places/ranking', desc: 'Places ranked on need, or two to six side by side.', also: [
          { label: 'Compare 2–6 places', lab: '#/places/compare', desc: 'Two to six places side by side, figure by figure.' }] },
        { label: 'Colorado at a glance', lab: '#/places/deep-dive', desc: 'County markets, tax credit projects, rent gaps and high-cost areas.', also: [
          { label: 'Housing costs by county', lab: '#/places/county-costs', desc: 'County rents, prices, wages and permits, mapped.' },
          { label: 'Multifamily lens', lab: '#/places/multifamily', desc: 'Apartment stock, tenure, rent and cost burden.' },
          // paul, 4 Dec 2026 (Places history card: "Free 15-year card + menu link"): the deep dive's history chapter.
          { label: 'Historical trends', lab: '#/places/deep-dive?tab=history', desc: 'Colorado tax credit awards each year since 1987, stock growth and project size.' }] },
        { label: 'Economy and building costs', lab: '#/places/economy', desc: 'Rates, jobs and inflation that shape deals.', also: [
          { label: 'Construction costs', lab: '#/places/costs', desc: 'Apartment building prices since 2020, and what happened.' }] }] }
    ] },
    { id: 'deal', title: 'Build a deal', question: 'Where can homes be built, and does the deal pencil?', summary: 'For developers, lenders and investors, rent or own.', hub: '#/projects', views: ['opportunities', 'opportunity', 'finder', 'money', 'projects', 'project', 'homes', 'handoff', 'convert', 'financials', 'open-deal', 'open-calc', 'deal-calculator', 'sale-deal', 'use', 'deals', 'equity-pricing', 'pipeline', 'market', 'for-sale', 'recommendation', 'ic-summary', 'design'], groups: [
      { title: 'Rentals', about: 'Tax credit and other rental homes: market and deal.', items: [
        { placed: true, label: 'Rental market check', lab: '#/market', desc: 'Renters, rents and the share a project needs.' },
        { placed: true, members: true, label: 'Market study', path: 'deal-market-analysis.html', desc: 'The full rental market study for one site.' },
        { placed: true, label: 'Deal Calculator', lab: '#/deal-calculator', desc: 'Sources, uses, credits, debt and the gap.' }] },
      { title: 'Homes for sale', about: 'Deed-restricted, land trust and shared-equity homes.', items: [
        { placed: true, label: 'Buyer market check', lab: '#/for-sale', desc: 'Who can buy here, recent sales and resale rules.', also: [
          { members: true, label: 'For-Sale Market Study', path: 'for-sale-market-study.html', desc: 'Buyer demand, capture and resale for one project.' }] },
        { label: 'For-sale deal calculator', lab: '#/sale-deal', desc: 'What buyers can pay, cost per home, and the gap.' }] },
      { title: 'Find a site', about: 'Where to build: towns, land and workers.', items: [
        { label: 'Opportunity Finder', path: 'lihtc-opportunity-finder.html', desc: 'Every town scored for 4% and 9% deals.', also: [
          { label: 'Opportunity Finder, quick view', lab: '#/finder', desc: 'Every town on the facts for 4% and 9% deals, one filter.' }] },
        { label: 'Land value', lab: '#/opportunity/land-value', desc: 'Estimate a site’s land value and a negotiation range.' },
        { label: 'Commuting and jobs', lab: '#/opportunity/commuting', desc: 'Where workers live, where jobs are, and top employers.' }] },
      { title: 'Results and how-to', about: 'The answer, who got funded, credit prices and short guides.', items: [
        { placed: true, label: 'Recommendation', lab: '#/recommendation', desc: 'What a place needs, rent and own, and how sure.' },
        { label: 'Who got funded', lab: '#/deals', desc: 'Every Colorado tax credit award, by round, with its sources.', also: [
          { label: '2026 Round Two awards', lab: '#/deals?round=2026-2', desc: 'CHFA’s latest tax credit awards: 4% and state credits, November 2026.' },
          { label: '2026 Round One awards', lab: '#/deals?round=2026-1', desc: 'CHFA’s 9% and state credit awards, May 2026.' },
          { label: 'CHFA portfolio', lab: '#/opportunity/portfolio', desc: 'Every tax credit property and its homes.' },
          { label: 'Where the money goes', lab: '#/money', desc: 'Housing awards from CHFA, OEDIT and others, traced.' },
          { label: 'Prop 123 land banking', lab: '#/opportunity/land-banking', desc: 'State awards to buy land for future homes.' },
          { label: 'How tax credit deals have changed', lab: '#/tax-credit-history', desc: 'Colorado’s housing tax credit since 1987: deal size, bonds, who it serves.' }] },
        { label: 'Tax credit prices', lab: '#/equity-pricing', desc: 'What investors pay for credits now.', also: [
          { label: 'CRA and pricing', lab: '#/guide/cra-pricing', desc: 'How bank rule changes could move credit prices.' }] },
        { label: 'How deals work', lab: '#/guide/lihtc-basics', desc: 'Short guides: tax credit basics, the team, building and design.', also: [
          { label: 'Who does what', lab: '#/guide/deal-team', desc: 'Bankers, syndicators, lawyers and local partners.' },
          { label: 'How it gets built', lab: '#/pipeline', desc: 'Eight stages from need to homes people can afford.' },
          { label: 'Green building', lab: '#/guide/green-building', desc: 'CHFA green rules, costs and Colorado programs.' },
          { label: 'Design, health and community', lab: '#/design', desc: 'Small homes that work, porches, access rules and what CHFA scores.' },
          { label: 'Resident services', lab: '#/guide/resident-services', desc: 'Services that help residents stay housed.' },
          { label: 'Investor summary', lab: '#/ic-summary', desc: 'One place on one page, for lenders and investors.' },
          { label: 'Your projects', lab: '#/projects', desc: 'Projects saved in this browser, rental or for sale.' }] }] }
    ] },
    { id: 'policy', title: 'Learn', question: 'What is changing, and where does each number come from?', summary: 'News, laws, research and the data behind every figure.', hub: '#/guides', views: ['guides', 'guide', 'news', 'digest', 'housing-posts', 'legislation', 'calendar', 'elections', 'research', 'tax-credit-history', 'middle-income', 'data'], groups: [
      { title: 'News and law', about: 'Dated news, deadlines, laws and elections.', items: [
        { label: 'News', lab: '#/news', desc: 'Colorado housing news, dated and linked, and the Sunday digest.', also: [
          { label: 'Sunday digest', lab: '#/digest', desc: 'The week in Colorado housing news, every item linked to its source.' }] },
        { label: 'Deadlines and events', lab: '#/calendar', desc: 'CHFA round dates, law deadlines, hearings, trainings and conferences.' },
        { label: 'Laws and who decides', lab: '#/legislation', desc: 'Federal and Colorado housing laws, and who holds housing posts.', also: [
          { label: 'AHCIA status', lab: '#/guide/ahcia', desc: 'Where the federal credit expansion stands.' },
          { label: 'Federal rule changes', lab: '#/guide/federal-rules', desc: 'Federal fixes that would help affordable housing, ranked.' },
          { label: 'Fair housing', lab: '#/guide/fair-housing', desc: 'What the federal rollback did, and what survives.' },
          { label: 'Who holds housing posts', lab: '#/housing-posts', desc: 'State housing appointments at DOLA, CHFA, OEDIT and the State Housing Board.' }] },
        { label: 'Elections', lab: '#/elections', desc: 'Ballot measures and results that shape housing policy.' }] },
      { title: 'Research and data', about: 'Briefs and papers, methods, and every data file.', items: [
        { label: 'Research library', lab: '#/guides?at=research-all', desc: 'Every paper, brief and analysis, each with its date.', also: [
          { draft: true, label: 'Commuters and capture rates', lab: '#/guide/commuters-capture', desc: 'How workers who drive in can widen a rental’s market, and the proof CHFA asks for.' },
          { label: 'Middle-income rental', lab: '#/middle-income', desc: 'The middle-income credit, Prop 123 Equity and town deed restrictions: who each serves.' },
          { label: 'White paper', lab: '#/guide/white-paper', desc: 'Deciding about housing with public data.' },
          { label: 'Working paper', lab: '#/guide/working-paper', desc: 'What building a public housing-data system taught.' }] },
        { label: 'Methods', lab: '#/guide/methods', desc: 'How each figure is made.' },
        { label: 'Trust center', lab: '#/data/trust', desc: 'Sources, freshness, the nightly checks and today’s dataset check.', also: [
          { label: 'Data sources', lab: '#/data/sources', desc: 'Every source, its freshness and coverage.' },
          { label: 'About', lab: '#/guide/about', desc: 'Sources, methods and how the site is built.' }] },
        { label: 'Browse the data', lab: '#/data/explorer', desc: 'Every data file behind the site, listed or mapped.', also: [
          { label: 'Data map', lab: '#/data/map', desc: 'Every geographic dataset on a map.' }] },
        { label: 'Glossary', lab: '#/data/glossary', desc: 'Plain definitions of tax credit and housing terms.' }] }
    ] }
  ];
  // The five steps from a town to a deal (paul picked "5 steps", 4 Dec 2026): the path strip at the top of Build a deal,
  // in the same order and under the same names as the step bar (site/step-bar.js PATH). sub: an optional part.
  // Step 3's link is the free check, with the members' full study under it.
  var PATH = [
    { step: 0, label: 'Pick a place', lab: '#/places', desc: 'A town or county.', sub: { label: 'Opportunity Finder', path: 'lihtc-opportunity-finder.html' } },
    { step: 1, placed: true, placePage: true, label: 'Your town’s housing needs', lab: '#/place/0828745', desc: 'Need by income level. Summary free; chapters for members.', sub: { label: 'Growth scenarios', lab: '#/places/scenario', placed: true } },
    { step: 2, placed: true, label: 'Rental market check', lab: '#/market', desc: 'Renters, rents and the share a project needs.', sub: { label: 'Market study', path: 'deal-market-analysis.html', members: true, placed: true } },
    { step: 3, placed: true, label: 'Deal Calculator', lab: '#/deal-calculator', desc: 'Sources, uses and the gap.' },
    { step: 4, placed: true, label: 'Recommendation', lab: '#/recommendation', desc: 'What the steps add up to, and how sure.' }];
  // A guide still in draft (site/guides/<slug>.json has no public page yet) shows in the lab only. The public site has
  // no page for it, so its link opened nothing there (paul's site sweep, 15 Nov 2026).
  if (global.LAB_PORT) MENUS.forEach(function (m) { m.groups.forEach(function (g) { g.items = g.items.filter(function (it) { return !it.draft; }); g.items.forEach(function (it) { if (it.also) it.also = it.also.filter(function (x) { return !x.draft; }); }); }); });

  var esc = function (s) { return global.LabShell.esc(s); };
  // One quiet cue for a member tool (paul, 4 Dec 2026, "gentle ... subtle, but clear"; he picked the quiet word tag):
  // a small grey "Members" word after the name. No tag means free, so no description says "Free." any more.
  var MEMBERS_TAG = '<span class="access-tag" title="Members sign in to use this">Members</span>';
  // In a port into the public site (window.LAB_PORT), a lab route the hub carries stays a route, one it does
  // not carry opens the public page it rebuilds, and a lab page with no public page yet is left out (null).
  var PORT = global.LAB_PORT || null;
  function href(it) { return it.out ? it.out : it.lab ? (PORT ? PORT.href(it.lab) : it.lab) : LIVE + it.path; }
  function isLive(it) { return !PORT && !it.lab && !it.out; }
  // Every drawn link, in order: the menu entries, then the path strip's steps and their parts. A drawn link names its
  // item by its place here (data-item).
  var FLAT = [];
  MENUS.forEach(function (m) { m.groups.forEach(function (g) { g.items.forEach(function (it) { FLAT.push(it); }); }); });
  PATH.forEach(function (st) { FLAT.push(st); if (st.sub) FLAT.push(st.sub); });
  // Every page the menu reaches: its entries and the pages each folds in (also), for the hubs' cards, Search and the
  // site map. menu: the menu's id; group: the column's title.
  function pages() {
    var out = [];
    MENUS.forEach(function (m) { m.groups.forEach(function (g) { g.items.forEach(function (it) {
      out.push({ item: it, menu: m.id, group: g.title });
      (it.also || []).forEach(function (x) { out.push({ item: x, menu: m.id, group: g.title, under: it }); });
    }); }); });
    return out;
  }

  // An entry or step that opens on the working place (placed). The working place is the step bar's (site/step-bar.js,
  // which loads after this file), read when a menu opens, so a place picked on any page carries. Without one it opens
  // as listed: the town's housing needs on Fruita, the sample.
  function working() { var S = global.LabStep; return S && S.working ? S.working() : null; }
  function stepHref(it, w) {
    var S = global.LabStep;
    if (!it.placed || !w || !S || !S.placed) return href(it);
    if (it.path) return LIVE + S.withPlace(it.path, encodeURIComponent(w.geoid));
    var route = it.placePage ? '#/place/' + encodeURIComponent(w.geoid) : S.placed(it.lab, w);
    return (PORT ? PORT.href(route) : route) || href(it);
  }
  // Where an item points, for matching it to the page you are on.
  function target(it) { return it.path || it.lab || it.out; }
  // The item for the page you are on: a live page by its file, a place's page (any chapter) as the town's housing
  // needs, an item with a query only at that exact address, and otherwise the longest route the address starts with.
  // Pick a place (#/places) is marked on its own page only, not on every Places page under it. A step and a menu entry
  // that open the same page are both marked (refresh).
  function hereItem() {
    var hash = location.hash || '#/', at = hash.split('?')[0], file = location.pathname.split('/').pop() || 'index.html';
    var best = null, len = -1;
    FLAT.forEach(function (it) {
      var hit, l;
      if (it.out) return;
      if (it.path) { hit = file === it.path; l = 1000; }
      else if (it.lab.indexOf('?') > -1) { hit = hash === it.lab; l = it.lab.length; }
      else if (it.placePage) { hit = /^#\/place\/\d/.test(at); l = it.lab.length; }
      else if (it.lab === '#/places') { hit = at === it.lab || at === it.lab + '/'; l = it.lab.length; }
      else { hit = at === it.lab || at.indexOf(it.lab + '/') === 0; l = it.lab.length; }
      if (hit && l > len) { best = it; len = l; }
    });
    // A page an entry folds in (also) marks that entry, when no link opens the page itself.
    if (!best) MENUS.forEach(function (m) { m.groups.forEach(function (g) { g.items.forEach(function (it) {
      (it.also || []).forEach(function (x) {
        if (best || !x.lab && !x.path) return;
        if (x.path ? file === x.path : x.lab.indexOf('?') > -1 ? hash === x.lab : x.lab === '#/places' ? at === x.lab || at === x.lab + '/' : at === x.lab || at.indexOf(x.lab + '/') === 0) best = it;
      });
    }); }); });
    return best;
  }
  // Sets each step's link and line, and marks the page you are on "You are here". Run when a menu opens and when the
  // page changes; the menus are drawn once.
  function refresh() {
    var nav = document.getElementById('site-nav');
    if (!nav || !nav.querySelectorAll) return;
    var w = working(), here = hereItem();
    // The path strip names the place its steps open on (the step notes under each step went, design review 4 Dec 2026).
    Array.prototype.forEach.call(nav.querySelectorAll('.mega-path-place'), function (el) {
      el.textContent = w ? ' · working on ' + w.label : '';
    });
    Array.prototype.forEach.call(nav.querySelectorAll('a[data-item]'), function (a) {
      var it = FLAT[+a.getAttribute('data-item')];
      if (!it) return;
      if (it.placed) a.setAttribute('href', stepHref(it, w));
      var tag = a.querySelector('.mega-here');
      if (here && (it === here || target(it) === target(here) || (it.also || []).some(function (x) { return target(x) === target(here); }))) {
        a.classList.add('is-here');
        a.setAttribute('aria-current', 'page');
        if (!tag) { tag = document.createElement('span'); tag.className = 'mega-here'; tag.textContent = 'You are here'; a.querySelector('.mega-label').appendChild(tag); }
      } else {
        a.classList.remove('is-here');
        a.removeAttribute('aria-current');
        if (tag) tag.parentNode.removeChild(tag);
      }
    });
  }

  // One link in a menu or the path strip: its name, the Members tag on a member tool, and where it goes.
  function link(it, extra) {
    var out = !!it.out;
    return '<a href="' + esc(href(it)) + '" data-item="' + FLAT.indexOf(it) + '"' + (isLive(it) || extra && extra.cls ? ' class="' + [extra && extra.cls, isLive(it) ? 'is-live' : ''].filter(Boolean).join(' ') + '"' : '') +
      (out ? ' rel="noopener"' : '') + '><span class="mega-label">' + (extra && extra.num || '') + esc(it.label) + (it.members ? MEMBERS_TAG : '') +
      (isLive(it) ? '<span class="live-tag" aria-label="opens the live site">live site ↗</span>' : '') + (out ? '<span class="out-tag" aria-label="opens another site"> ↗</span>' : '') + '</span>' +
      (it.desc ? '<span class="mega-desc">' + esc(it.desc) + '</span>' : '') + '</a>';
  }

  // The path strip (site map, 4 Dec 2026: "the 5 steps are a path, not menu items"): the five steps in order and
  // numbered, at the top of Build a deal, in one even row. Each opens on the place you are working on, as the step bar
  // does, and the title says which. A step's side route is one small "Or:" line under its text (design review, 4 Dec
  // 2026: the numbered circle says which step, so no "Step 1 of 5" line).
  var WORD = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  function pathStrip() {
    var num = function (n) { return '<span class="start-n" aria-hidden="true">' + (n + 1) + '</span><span class="sr-only">Step ' + (n + 1) + ': </span>'; };
    var items = PATH.filter(function (st) { return href(st) != null; });
    return '<div class="mega-path"><p class="mega-path-title">From a town to a deal, in ' + WORD[PATH.length] + ' steps<span class="mega-path-place"></span></p><ol class="start-steps path-steps">' + items.map(function (st) {
      var sub = st.sub && href(st.sub) != null ? '<p class="path-or">Or: ' + link(st.sub, { cls: 'start-sub' }) + '</p>' : '';
      return '<li>' + link(st, { num: num(st.step) }) + sub + '</li>';
    }).join('') + '</ol></div>';
  }
  // Where the strip's steps and their side routes go: Build a deal's columns leave these out, so each link has one home.
  function stripDest() { var d = {}; PATH.forEach(function (st) { d[target(st)] = 1; if (st.sub) d[target(st.sub)] = 1; }); return d; }

  function panel(m) {
    // At most two columns of links (design review, 4 Dec 2026). A menu with more groups stacks them two to a column,
    // balanced by how many links each holds. Build a deal leaves out what its path strip already links.
    var skip = m.id === 'deal' ? stripDest() : {};
    var groups = m.groups.map(function (g) {
      var items = g.items.filter(function (it) { return href(it) != null && !skip[target(it)]; });
      return items.length ? { n: items.length + 1, html: '<div class="mega-group"><h2 class="mega-title">' + esc(g.title) + '</h2><ul>' + items.map(function (it) { return '<li>' + link(it) + '</li>'; }).join('') + '</ul></div>' } : null;
    }).filter(Boolean);
    var cols = groups.map(function (g) { return g.html; });
    if (groups.length > 2) {
      var total = groups.reduce(function (a, g) { return a + g.n; }, 0), left = [], right = [], run = 0;
      groups.forEach(function (g) { if (!right.length && (run + g.n / 2 <= total / 2 || !left.length)) { left.push(g.html); run += g.n; } else right.push(g.html); });
      cols = [left.join(''), right.join('')].filter(Boolean).map(function (h) { return '<div class="mega-col">' + h + '</div>'; });
    }
    return '<div class="mega" id="mega-' + m.id + '" hidden>' + (m.id === 'deal' ? pathStrip() : '') + '<div class="mega-inner">' +
      // The question and one short line on who the menu is for (paul, 25 Nov 2026; two lines at most, design review 4 Dec 2026).
      '<div class="mega-intro"><p class="mega-question">' + esc(m.question) + '</p>' +
      (m.summary ? '<p class="mega-summary">' + esc(m.summary) + '</p>' : '') +
      (!PORT || PORT.href(m.hub) === m.hub ? '<a class="mega-hub" href="' + esc(m.hub) + '" data-hub="' + esc(m.views[0]) + '">All of ' + esc(m.title) + ' →</a>' : '') + '</div>' +
      cols.join('') + '</div></div>';
  }

  // The header's member link says what it does (nav review, 4 Dec 2026: "Members" did not read as a sign-in). On the
  // member site, which serves these same pages, it is the way back to the member home.
  var ON_MEMBER_SITE = /\.workers\.dev$/.test(String((global.location && global.location.hostname) || ''));

  function render() {
    var nav = document.getElementById('site-nav');
    nav.innerHTML = '<ul class="menus">' +
      MENUS.map(function (m) {
      return '<li class="menu"><button type="button" class="menu-button" aria-expanded="false" aria-controls="mega-' + m.id + '" data-menu="' + m.id + '">' +
        esc(m.title) + '<span class="chev" aria-hidden="true"></span></button>' + panel(m) + '</li>';
    }).join('') + '</ul>' +
      '<span class="nav-utilities">' +
      [['#/search', 'search', 'Search', 'nav-search'], ['#/members', 'members', ON_MEMBER_SITE ? 'Member home' : 'Member sign in', 'nav-members']].map(function (u) {
        var to = PORT ? PORT.href(u[0]) : u[0];
        return to == null ? '' : '<a href="' + esc(to) + '" data-hub="' + u[1] + '"' + (u[3] ? ' class="' + u[3] + '"' : '') + '>' + u[2] + '</a>';
      }).join('') + '</span>';
  }

  function closeAll(except) {
    document.querySelectorAll('.menu-button').forEach(function (b) {
      if (b === except) return;
      b.setAttribute('aria-expanded', 'false');
      document.getElementById(b.getAttribute('aria-controls')).hidden = true;
    });
  }

  function toggle(btn, open) {
    closeAll(btn);
    var on = open == null ? btn.getAttribute('aria-expanded') !== 'true' : open;
    btn.setAttribute('aria-expanded', String(on));
    if (on) refresh();
    document.getElementById(btn.getAttribute('aria-controls')).hidden = !on;
    if (on) fit();
  }

  // A long menu scrolls inside the screen (paul, 16 Nov 2026): the open menu is as tall as the room from its top to the
  // bottom of the screen, and scrolls past that (templates.css). Fitted again when the window is resized or the page
  // scrolls under it. Below 1180px the menus sit in the Menu list, which scrolls as a whole, so the height is let go.
  function fit() {
    var btn = document.querySelector('.menu-button[aria-expanded="true"]');
    var panel = btn && document.getElementById(btn.getAttribute('aria-controls'));
    if (!panel || panel.hidden) return;
    if (getComputedStyle(panel).position !== 'absolute') { panel.style.maxHeight = ''; return; }
    var top = Math.max(0, panel.getBoundingClientRect().top);
    panel.style.maxHeight = Math.max(160, window.innerHeight - top) + 'px';
  }

  function menuFor(view) {
    return MENUS.filter(function (m) { return m.views.indexOf(view) > -1; })[0] || null;
  }

  // The menu button for the section the reader is in shows as current.
  function mark() {
    var at = (location.hash || '#/').split('?')[0];
    var view = at.slice(2).split('/')[0] || 'home';
    // A page listed in a menu, or folded into one of its entries, belongs to that menu (How deals work sits under Build
    // a deal, though guides as a kind belong to Learn); otherwise the view decides.
    var mine = function (it) { return it.lab && (at === it.lab || at.indexOf(it.lab + '/') === 0); };
    var m = MENUS.filter(function (x) { return x.groups.some(function (g) { return g.items.some(function (it) { return mine(it) || (it.also || []).some(mine); }); }); })[0] || menuFor(view);
    // The resident guides belong to Get help, though guides as a kind belong to Learn.
    if (/^#\/(assistance|guide\/(renter-help|homebuyer-help))$/.test(at.replace(/\/$/, ''))) m = MENUS[0];
    document.querySelectorAll('.menu-button').forEach(function (b) {
      if (m && b.dataset.menu === m.id) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
    closeAll();
    refresh();
  }

  // The page wires the menus; the checks in qa/ load this file for its menu list only.
  if (document.getElementById && document.getElementById('site-nav')) {
    render();
    var nav = document.getElementById('site-nav');
    // Below 1180px the open Menu list is a sheet over the whole page (design review, 4 Dec 2026, as Census and GOV.UK
    // do): the header and its Close button stay at the top, the list fills the rest of the screen and scrolls, and the
    // page behind it does not move. Whatever opens or closes the list (the page's Menu button, a link that closes it),
    // the class it sets is watched here, so the sheet follows.
    var sheet = function () {
      var root = document.documentElement, on = nav.classList.contains('open') && global.innerWidth < 1180;
      root.classList.toggle('nav-sheet-open', on);
      var head = document.querySelector('.site-header'), btn = document.querySelector('.menu-toggle');
      // important: some live pages carry an !important top for their own menu, which would otherwise win.
      if (on && head) nav.style.setProperty('top', Math.max(0, Math.round(head.getBoundingClientRect().bottom)) + 'px', 'important'); else nav.style.removeProperty('top');
      if (btn && /^(Menu|Close)$/.test(btn.textContent.trim())) btn.textContent = on ? 'Close' : 'Menu';
    };
    if (global.MutationObserver) new MutationObserver(sheet).observe(nav, { attributes: true, attributeFilter: ['class'] });
    global.addEventListener('resize', sheet);
    nav.addEventListener('click', function (ev) {
      var btn = ev.target.closest('.menu-button');
      if (btn) toggle(btn);
    });
    document.addEventListener('click', function (ev) { if (!ev.target.closest('#site-nav')) closeAll(); });
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape') return;
      var open = document.querySelector('.menu-button[aria-expanded="true"]');
      if (open) { closeAll(); open.focus(); }
    });
    window.addEventListener('hashchange', mark);
    window.addEventListener('resize', fit);
    window.addEventListener('scroll', fit, { passive: true });
    mark();
  }

  // Old pages whose content now lives in a view, and which forward there on the public site (js/path-resolver.js):
  // the written guides since 13 Nov 2026, redirect group A and county costs since 14 Nov, and groups B and C since
  // 15 Nov (paul: "finish everything else", after the content gaps behind them went live). A link to one is pointed at the
  // view, so the reader takes one step, not two, and a view never sends a reader to a page that sends them back.
  // A link with ?classic=1 (the page as written) is left alone.
  var MOVED = {
    'colorado-elections.html': '#/elections', 'commuting.html': '#/opportunity/commuting', 'compare.html': '#/places/compare',
    'construction-commodities.html': '#/places/costs', 'article-pricing.html': '#/equity-pricing', 'land-value.html': '#/opportunity/land-value',
    'deal-summary.html': '#/deals', 'preservation.html': '#/opportunity/preservation', 'hna-scenario-builder.html': '#/places/scenario',
    'recommendation.html': '#/recommendation', 'select-jurisdiction.html': '#/places', 'local-incentives.html': '#/places/incentives',
    'policy-briefs.html': '#/news', 'data-status.html': '#/data/status', 'data-map-browser.html': '#/data/map',
    'article-co-housing-costs.html': '#/places/county-costs',
    'lihtc-guide-for-stakeholders.html': '#/guide/lihtc-basics', 'affordable-deal-team.html': '#/guide/deal-team',
    'green-building-guide.html': '#/guide/green-building', 'resident-services.html': '#/guide/resident-services',
    'cra-expansion-analysis.html': '#/guide/cra-pricing', 'lihtc-enhancement-ahcia.html': '#/guide/ahcia',
    'article-fair-housing-rollback.html': '#/guide/fair-housing', 'article-federal-rule-changes.html': '#/guide/federal-rules',
    'housing-authority-guide.html': '#/guide/housing-authority', 'apa-white-paper.html': '#/guide/white-paper',
    'working-paper.html': '#/guide/working-paper', 'methods.html': '#/guide/methods', 'about.html': '#/guide/about',
    'housing-help.html': '#/guide/renter-help', 'help-for-homebuyers.html': '#/guide/homebuyer-help',
    // Group B.
    'census-dashboard.html': '#/places/multifamily', 'chfa-portfolio.html': '#/opportunity/portfolio', 'colorado-deep-dive.html': '#/places/deep-dive',
    'economic-dashboard.html': '#/places/economy', 'hna-comparative-analysis.html': '#/places/ranking', 'insights.html': '#/research',
    'housing-legislation-2026.html': '#/legislation', 'land-banking-awards.html': '#/opportunity/land-banking', 'pipeline.html': '#/pipeline',
    'data-explorer.html': '#/data/explorer', 'dashboard-data-quality.html': '#/data/quality', 'dashboard-data-sources-ui.html': '#/data/sources',
    'data-review-hub.html': '#/data/trust',
    // Group C: the needs assessment and its five chapters open the place's page on the same chapter.
    'housing-needs-assessment.html': '#/places', 'hna-who-lives-here.html': '#/places', 'hna-what-housing-exists.html': '#/places',
    'hna-what-households-can-afford.html': '#/places', 'hna-where-its-heading.html': '#/places', 'hna-what-to-do.html': '#/places',
    'ic-summary.html': '#/ic-summary', 'where-housing-money-goes.html': '#/money',
    // Duplicates batch 3 (16 Nov 2026): the weekly digest and its earlier editions are the Sunday digest view.
    'sunday-digest.html': '#/digest'
  };
  // The place page's chapter for each needs assessment page (site/hna.js TABS).
  var HNA_TAB = { 'housing-needs-assessment.html': '', 'hna-who-lives-here.html': '/people', 'hna-what-housing-exists.html': '/housing',
    'hna-what-households-can-afford.html': '/afford', 'hna-where-its-heading.html': '/future', 'hna-what-to-do.html': '/action' };
  // The deep dive's tabs, which the old page named in its hash (#tab-funding) and the view takes as ?tab=.
  var DD_TABS = ['deepdive', 'ami-gap', 'market-trends', 'snapshot', 'affordability-geo', 'signals', 'construction', 'history', 'funding', 'market', 'need', 'direction', 'patterns', 'timeline'];
  // Three old tab names the view calls something else (Codex P2 on HA #2877): the old "Colorado Snapshot" and "Market
  // Conditions" tabs (with its policy simulator) are the view's snapshot tab, and "Market patterns" is its patterns tab.
  var DD_OLD = { 'state-comparison': 'snapshot', 'policy-simulator': 'snapshot', 'types': 'patterns' };
  var CO_GEO = /^08\d{3}(\d{2})?$/;
  var GEO = /^\d{5}(\d{2})?$/;
  function movedHref(href) {
    var m = /^(?:https:\/\/(?:www\.)?cohoanalytics\.com\/|\.\/)?([a-z0-9-]+\.html)(\?[^#]*)?(?:#(.*))?$/i.exec(String(href || ''));
    if (!m || !Object.prototype.hasOwnProperty.call(MOVED, m[1].toLowerCase())) return null;
    var file = m[1].toLowerCase(), q = new URLSearchParams((m[2] || '').slice(1)), to = MOVED[file];
    if (q.has('classic')) return null;
    if (file === 'select-jurisdiction.html' && (q.has('next') || q.has('step') || q.has('new'))) return null;
    var g = function (list) { return list.filter(function (x, i, a) { return x && GEO.test(x) && a.indexOf(x) === i; }); };
    if (file === 'deal-summary.html' && /^[a-z0-9-]{1,120}$/.test(q.get('d') || '')) return to + '/' + q.get('d');
    // A county's write-ups (?county=<name>, from the Housing Needs Assessment) open filtered (Codex P2 on HA #2875).
    if (file === 'deal-summary.html' && /^[A-Za-z .'-]{2,40}$/.test(q.get('county') || '')) return to + '?county=' + encodeURIComponent(q.get('county'));
    if (file === 'compare.html') {
      var picked = g(String(q.get('jurisdictions') || '').split(',')).slice(0, 6), t = /^[a-z0-9_-]{1,20}$/.test(q.get('target') || '') ? q.get('target') : '';
      var qs = [picked.length ? 'g=' + picked.join(',') : '', t ? 't=' + t : ''].filter(Boolean).join('&');
      return to + (qs ? '?' + qs : '');
    }
    // An edition of the digest (?date=YYYY-MM-DD, as the Sunday email links it) opens that edition.
    if (file === 'sunday-digest.html' && /^\d{4}-\d{2}-\d{2}$/.test(q.get('date') || '')) return to + '?date=' + q.get('date');
    if (file === 'hna-scenario-builder.html' || file === 'recommendation.html') { var one = g([q.get('geoid'), q.get('fips')]); return to + (one.length ? '?g=' + one[0] : ''); }
    // Local incentives keeps its picked town or county in the hash (#j=<geoid>, js/local-incentives.js geoidFromHash).
    if (file === 'local-incentives.html') { var j = /(?:^|[&?])j=(\d{7}|\d{5})(?!\d)/.exec(m[3] || ''); if (j) return to + '/' + j[1]; }
    if (/^\/guide\//.test(to.slice(1)) && /^[A-Za-z0-9_-]{1,80}$/.test(m[3] || '')) return to + '?at=' + m[3];
    // Group C. A needs assessment page opens the place's page on its chapter. A region or a combined set of places
    // (?region=, ?geos=, ?combinedMode=) stays on the page as written, which is the only place that draws them.
    if (Object.prototype.hasOwnProperty.call(HNA_TAB, file)) {
      // Colorado as a whole has no place page in the hubs, so the statewide assessment (?geoid=08) stays as written too.
      if (q.has('region') || q.has('geos') || q.has('combinedMode') || q.get('geoid') === '08' || q.get('fips') === '08') return null;
      var hg = [q.get('geoid'), q.get('fips')].filter(function (x) { return x && CO_GEO.test(x); })[0];
      // "Ownership Need" opens the assessment at its ownership section, which is on the place's What to do chapter.
      return hg ? '#/place/' + hg + (/^#?affordable-ownership-need-section$/.test(m[3] || '') ? '/action' : HNA_TAB[file]) : to;
    }
    // The investor summary carries its place; one opened from a deal (?dc= or #dc=) stays as written.
    if (file === 'ic-summary.html') {
      if (q.has('dc') || /(?:^|[&?])dc=/.test(m[3] || '')) return null;
      var ig = g([q.get('geoid'), q.get('fips')])[0];
      return to + (ig ? '?g=' + ig : '');
    }
    if (file === 'data-explorer.html' && /^[A-Za-z0-9_./-]{1,200}$/.test(q.get('file') || '') && !/\.\./.test(q.get('file'))) return to + '?file=' + encodeURIComponent(q.get('file'));
    if (file === 'colorado-deep-dive.html') {
      var t2 = /^tab-([a-z-]{1,30})$/.exec(m[3] || ''), tn = t2 && (Object.prototype.hasOwnProperty.call(DD_OLD, t2[1]) ? DD_OLD[t2[1]] : t2[1]);
      if (tn && DD_TABS.indexOf(tn) >= 0) return to + '?tab=' + tn;
    }
    return to;
  }
  // A page that stays at its own address, but whose links open the newer copy of the same tool, with the same query
  // and hash, as js/path-resolver.js LINK_TO does on the public site's own pages (duplicates batch 3). The old Market
  // Analysis stays because the member site's Market screen engine loads it by name; ?classic=1 opens it as written.
  // The views needed it too: the Methods guide's link opened the old page (found in the 2897 live check, 16 Nov 2026).
  var LINK_TO = { 'market-analysis.html': 'deal-market-analysis.html' };
  function linkTo(href) {
    var m = /^((?:https:\/\/(?:www\.)?cohoanalytics\.com\/|\.\/)?)([a-z0-9-]+\.html)((?:\?[^#]*)?(?:#.*)?)$/i.exec(String(href || ''));
    if (!m || !Object.prototype.hasOwnProperty.call(LINK_TO, m[2].toLowerCase())) return null;
    if (/^\?(?:[^#]*&)?classic(?:[=&#]|$)/.test(m[3])) return null;
    return m[1] + LINK_TO[m[2].toLowerCase()] + m[3];
  }
  // Points every moved-page link inside a drawn view at its view (the shell calls this after each draw).
  function retarget(root) {
    if (!root || !root.querySelectorAll) return;
    Array.prototype.forEach.call(root.querySelectorAll('a[href]'), function (a) {
      var to = movedHref(a.getAttribute('href'));
      if (to) { a.setAttribute('href', to); a.removeAttribute('target'); return; }
      var copy = linkTo(a.getAttribute('href'));
      if (copy) a.setAttribute('href', copy);
    });
  }

  global.LabNav = { MENUS: MENUS, PATH: PATH, pages: pages, menuFor: menuFor, href: href, stepHref: stepHref, hereItem: hereItem, refresh: refresh, LIVE: LIVE, MOVED: MOVED, movedHref: movedHref, linkTo: linkTo, retarget: retarget };
})(window);

// Member sign in (paul, 26 Nov 2026). Every "Member sign in" link points at the member site, which
// opens behind a Cloudflare sign-in page that gives a non-member no way back. On cohoanalytics.com
// those links first open member-sign-in.html ("Use the free site" or "Sign in as a member"), with
// the member address in the fragment so a deal in a calculator link never reaches a server. A
// visitor who chose "Sign in as a member" there in the last 30 days goes straight through. The
// live site's js/path-resolver.js carries the same rule for its own pages; whichever loads first
// installs it, once. In the lab, and on the member site, nothing changes.
(function () {
  if (typeof document === 'undefined' || !document.addEventListener || window.__cohoMemberRoute) return;
  if (!/(^|\.)cohoanalytics\.com$/.test(location.hostname)) return;
  window.__cohoMemberRoute = true;
  var MEMBER_HOST = 'coho-backend.communityplanner.workers.dev';
  var DAYS30 = 30 * 24 * 60 * 60 * 1000;
  function goesDirect() {
    try {
      var t = Number(localStorage.getItem('coho_member_signin_direct'));
      return t > 0 && Date.now() - t < DAYS30;
    } catch (e) { return false; }
  }
  // A member-site address this page is about to open by itself (a typed #/members, Shell's leave()): the same rule as
  // a click (Cutover, 28 Nov 2026: a typed #/members went straight to the Cloudflare sign-in, skipping the chooser).
  window.__cohoMemberHref = function (to) {
    var u;
    try { u = new URL(to, location.href); } catch (err) { return to; }
    if (u.hostname !== MEMBER_HOST || goesDirect() || /member-sign-in\.html$/.test(location.pathname)) return to;
    return location.origin + '/member-sign-in.html#to=' + encodeURIComponent(u.href);
  };
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a || /member-sign-in\.html$/.test(location.pathname)) return;
    var u;
    try { u = new URL(a.href, location.href); } catch (err) { return; }
    if (u.hostname !== MEMBER_HOST || goesDirect()) return;
    e.preventDefault();
    location.href = location.origin + '/member-sign-in.html#to=' + encodeURIComponent(u.href);
  });
}());
