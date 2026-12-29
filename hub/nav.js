// The one menu: four menus (Town or county, Build a deal, Learn, Get help; site map gate 2, 4 Dec 2026; Get help at the right end, 5 Dec) and Members, before Get help. Each opens a panel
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
    { id: 'places', title: 'Town or county', question: 'How much housing does my town or county need, and what can it do?', summary: 'For towns, counties and housing authorities.', hub: '#/places', views: ['places', 'place', 'report'], groups: [
      { title: 'Your place', about: 'One town, county or community: its need, its plan and its options.', items: [
        { placed: true, placePage: true, label: 'Housing needs', lab: '#/place/0828745', desc: 'Need by income level. Summary free; chapters for members.', also: [
          { label: 'Pick a place', lab: '#/places', desc: 'Find any Colorado town, county or CDP.' },
          { label: 'Free report', lab: '#/report', desc: 'A printable needs and market summary for any place.' },
          { label: 'Growth scenarios', lab: '#/places/scenario', desc: 'Change the state forecast and see the homes needed.' },
          { label: 'Walking and biking', lab: '#/places/walk-bike', desc: 'How many homes can walk or bike to groceries, schools, care and jobs.' }] },
        { label: 'Prop 123 and housing plan', lab: '#/places/plan', desc: 'State deadlines, what is on record, and next moves.' },
        { label: 'What towns can do', lab: '#/places/attract-housing', desc: 'Local tools to get homes built, most useful first.', also: [
          { label: 'Local incentives', lab: '#/places/incentives', desc: 'Which housing tools each county and town has adopted.' }] },
        { label: 'Starting a housing authority', lab: '#/guide/housing-authority', desc: 'How a Colorado town or county creates one.' },
        { label: 'Homes at risk', lab: '#/opportunity/preservation', desc: 'Affordable homes whose restrictions end, and when.', also: [
          { held: true, label: 'Preservation in Colorado', lab: '#/guide/preservation', desc: 'Right to buy, park sales and money to keep homes affordable.' }] }] },
      { title: 'Across Colorado', about: 'How places compare, and the state picture.', items: [
        { members: true, label: 'Compare places', lab: '#/places/ranking', desc: 'Places ranked on need, or two to six side by side.', also: [
          { label: 'Compare 2–6 places', lab: '#/places/compare', desc: 'Two to six places side by side, figure by figure.' }] },
        { label: 'Colorado at a glance', lab: '#/places/deep-dive', desc: 'County markets, tax credit projects, rent gaps and high-cost areas.', also: [
          { label: 'Housing costs by county', lab: '#/places/county-costs', desc: 'County rents, prices, wages and permits, mapped.' },
          { label: 'Multifamily lens', lab: '#/places/multifamily', desc: 'Apartment stock, tenure, rent and cost burden.' },
          // paul, 4 Dec 2026 (Places history card: "Free 15-year card + menu link"): the deep dive's history chapter.
          { label: 'Historical trends', lab: '#/places/deep-dive?tab=history', desc: 'Colorado tax credit awards each year since 1987, stock growth and project size.' }] },
        // paul, 5 Dec 2026 ("which is better own page?"): Colorado's housing since 1940, in the state study's chapters.
        { label: 'Colorado then and now', lab: '#/places/then-and-now', desc: 'Homes, rents, owning and crowding since 1940, chapter by chapter.' },
        { label: 'Economy and building costs', lab: '#/places/economy', desc: 'Rates, jobs and inflation that shape deals.', also: [
          { label: 'Construction costs', lab: '#/places/costs', desc: 'Apartment building prices since 2020, and what happened.' }] }] }
    ] },
    { id: 'deal', title: 'Build a deal', question: 'Where can homes be built, and does the deal pencil?', summary: 'For developers, lenders and investors, rent or own.', hub: '#/projects', views: ['opportunities', 'opportunity', 'finder', 'money', 'projects', 'project', 'homes', 'handoff', 'convert', 'financials', 'open-deal', 'open-calc', 'deal-calculator', 'sale-deal', 'use', 'deals', 'equity-pricing', 'pipeline', 'market', 'for-sale', 'recommendation', 'ic-summary', 'design'], groups: [
      { title: 'Rentals', about: 'Tax credit and other rental homes: market and deal.', items: [
        { placed: true, label: 'Rental market check', lab: '#/market', desc: 'Renters, rents and the share a project needs.' },
        { placed: true, members: true, label: 'Full market study', path: 'deal-market-analysis.html', desc: 'The full rental market study for one site.' },
        // Named for the kind of deal (paul, 28 Dec 2026, "Rename the calculators"), as the for-sale entry below is.
        // The path strip above links this and the Quick tax credit estimate under it, so the menu leaves them out (one
        // home per link, qa/one-home.test.js); middle income has its own entry.
        { placed: true, label: 'Tax credit deal calculator', path: 'deal-calculator.html', desc: 'Sources, uses, credits, debt and the gap.' },
        { placed: true, label: 'Middle-income deal calculator', path: 'deal-calculator.html?kind=mid', desc: 'The full calculator with its middle-income tax credit section open.' }] },
      { title: 'Homes for sale', about: 'Deed-restricted, land trust and shared-equity homes.', items: [
        { placed: true, label: 'Buyer market check', lab: '#/for-sale', desc: 'Free: who can buy here, recent sales and resale rules.', also: [
          { members: true, label: 'Full for-sale market study', path: 'for-sale-market-study.html', desc: 'The full study for one project: buyer demand, capture and resale.' }] },
        { label: 'For-sale deal calculator', path: 'for-sale-calculator.html', desc: 'What buyers can pay, cost per home, and the gap.', also: [
          { label: 'Quick for-sale estimate', lab: '#/sale-deal', desc: 'A first look at the gap per home, with a link to the full calculator.' }] }] },
      { title: 'Find a site', about: 'Where to build: towns, land and workers.', items: [
        { label: 'Find a site', lab: '#/opportunities', desc: 'Compare places, then the record sets and every site-finding tool, on one page.' },
        // The free finder first; the members' scored finder is its Ranked view (UX review, paul 6 Dec 2026).
        { label: 'Opportunity finder', lab: '#/finder', desc: 'Every town on the facts for 4% and 9% deals. Free.', also: [
          { members: true, label: 'Ranked view', path: 'lihtc-opportunity-finder.html', desc: 'One weighted score per town, with weights you set.' }] },
        { label: 'Land value', lab: '#/opportunity/land-value', desc: 'Estimate a site’s land value and a negotiation range.' },
        { label: 'Commuting and jobs', lab: '#/opportunity/commuting', desc: 'Where workers live, where jobs are, and top employers.' }] },
      { title: 'Results and how-to', about: 'The answer, who got funded, credit prices and short guides.', items: [
        { placed: true, label: 'Recommendation', lab: '#/recommendation', desc: 'What a place needs, rent and own, and how sure.' },
        { label: 'Who got funded', lab: '#/deals', desc: 'Every Colorado tax credit award, by round, with its sources.', also: [
          { label: '2026 Round Two awards', lab: '#/deals?round=2026-2', desc: 'CHFA’s latest tax credit awards: 4% and state credits, November 2026.' },
          { label: '2026 Round One awards', lab: '#/deals?round=2026-1', desc: 'CHFA’s 9% and state credit awards, May 2026.' },
          { label: 'CHFA portfolio', lab: '#/opportunity/portfolio', desc: 'Every tax credit property and its homes.' },
          { label: 'Prop 123 land banking', lab: '#/opportunity/land-banking', desc: 'State awards to buy land for future homes.' },
          { label: 'How tax credit deals have changed', lab: '#/tax-credit-history', desc: 'Colorado’s housing tax credit since 1987: deal size, bonds, who it serves.' }] },
        { label: 'Where the money goes', lab: '#/money', desc: 'Housing awards from CHFA, OEDIT and others, traced.' },
        { label: 'Tax credit prices', lab: '#/equity-pricing', desc: 'What investors pay for credits now.', also: [
          { label: 'CRA and pricing', lab: '#/guide/cra-pricing', desc: 'How bank rule changes could move credit prices.' }] },
        { label: 'How deals work', lab: '#/guide/lihtc-basics', desc: 'Short guides: tax credit basics, the team, building and design.', also: [
          { label: 'Who does what', lab: '#/guide/deal-team', desc: 'Bankers, syndicators, lawyers and local partners.' },
          { label: 'How it gets built', lab: '#/pipeline', desc: 'Eight stages from need to homes people can afford.' },
          { label: 'Green building', lab: '#/guide/green-building', desc: 'CHFA green rules, costs and Colorado programs.' },
          { label: 'Design, health and community', lab: '#/design', desc: 'Small homes that work, porches, access rules and what CHFA scores.' },
          { label: 'Resident services', lab: '#/guide/resident-services', desc: 'Services that help residents stay housed.' },
          { label: 'Investor summary', lab: '#/ic-summary', desc: 'One place on one page, for lenders and investors.' }] },
        { label: 'Your projects', lab: '#/projects', desc: 'Projects saved in this browser, rental or for sale.' }] }
    ] },
    { id: 'policy', title: 'Learn', question: 'What is changing, and where does each number come from?', summary: 'News, laws, research and the data behind every figure.', hub: '#/guides', views: ['guides', 'guide', 'news', 'digest', 'housing-posts', 'legislation', 'calendar', 'elections', 'research', 'tax-credit-history', 'middle-income', 'data'], groups: [
      { title: 'News and law', about: 'Dated news, deadlines, laws and elections.', items: [
        { label: 'News', lab: '#/news', desc: 'Colorado housing news, dated and linked, and the Sunday digest.', also: [
          { label: 'Sunday digest', lab: '#/digest', desc: 'The week in Colorado housing news, every item linked to its source.' }] },
        { label: 'Deadlines and events', lab: '#/calendar', desc: 'CHFA round dates, law deadlines, hearings, trainings and conferences.' },
        { label: 'Laws and who decides', lab: '#/legislation', desc: 'Federal and Colorado housing laws, and who holds housing posts.', also: [
          { label: 'AHCIA status', lab: '#/guide/ahcia', desc: 'Where the federal credit expansion stands.' },
          { label: 'Federal rule changes', lab: '#/guide/federal-rules', desc: 'Federal fixes that would help affordable housing, ranked.' },
          { label: 'Fair housing', lab: '#/guide/fair-housing', desc: 'What changed in federal fair housing rules, and what stays.' },
          { label: 'Who holds housing posts', lab: '#/housing-posts', desc: 'State housing appointments at DOLA, CHFA, OEDIT and the State Housing Board.' }] },
        { label: 'Elections', lab: '#/elections', desc: 'Ballot measures and results that shape housing policy.' }] },
      { title: 'Research and data', about: 'Briefs and papers, methods, and every data file.', items: [
        // How to use this site (paul, 29 Dec 2026, "publish one guide"): the one guide to the site, first in its group.
        { label: 'How to use this site', lab: '#/guide/site-guide', desc: 'The four menus, the five deal steps, and eight short how-tos.' },
        { label: 'Data and methods', lab: '#/data', desc: 'Every data file, method and check, on one page.' },
        { label: 'Research library', lab: '#/research', desc: 'Every paper, brief and guide in one list: search, sort and filter.', also: [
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
    ] },
    { id: 'help', title: 'Get help', question: 'I need a place to live', summary: 'Help to rent, buy or keep a home in Colorado.', hub: '#/assistance', views: ['assistance'], groups: [
      { title: 'Housing help', about: 'Rent help, eviction help, buying a home, and where to search.', items: [
        { label: 'Housing help', lab: '#/assistance', desc: 'Rent help, eviction help and vouchers. English y español.', also: [
          { label: 'Help for renters', lab: '#/guide/renter-help', desc: 'Rent help, eviction and legal help, and vouchers.' }] },
        { label: 'Help for homebuyers', lab: '#/guide/homebuyer-help', desc: 'Down payment help, grants and tax relief for Colorado buyers.' },
        { label: 'Find an affordable rental', out: 'https://www.coloradohousingsearch.com/', desc: 'Income-restricted rentals on ColoradoHousingSearch.com.' },
        { label: 'Housing help line', out: 'https://coloradohousingconnects.org/', desc: 'Colorado Housing Connects, free: 1-844-926-6632.' }] }
    ] }
  ];
  // The five steps from a town to a deal (paul picked "5 steps", 4 Dec 2026): the path strip at the top of Build a deal,
  // in the same order and under the same names as the step bar (site/step-bar.js PATH). sub: an optional part.
  // Step 3's link is the free check, with the members' full study under it.
  var PATH = [
    { step: 0, label: 'Pick a place', lab: '#/places', desc: 'A town or county.', sub: { label: 'Opportunity finder', lab: '#/finder' } },
    { step: 1, placed: true, placePage: true, label: 'Housing needs', lab: '#/place/0828745', desc: 'Need by income level. Summary free; chapters for members.', sub: { label: 'Growth scenarios', lab: '#/places/scenario', placed: true } },
    { step: 2, placed: true, label: 'Market check', lab: '#/market', desc: 'Renters, rents and the share a project needs.', sub: { label: 'Full market study', path: 'deal-market-analysis.html', members: true, placed: true } },
    { step: 3, placed: true, label: 'Tax credit deal calculator', path: 'deal-calculator.html', desc: 'Sources, uses and the gap.', sub: { label: 'Quick tax credit estimate', lab: '#/deal-calculator', placed: true } },
    { step: 4, placed: true, label: 'Recommendation', lab: '#/recommendation', desc: 'What the steps add up to, and how sure.' }];
  // Members, the fifth menu (paul picked option A, 4 Dec 2026: "Members becomes the fifth top menu"). Signed out it is one
  // link, "Member sign in". Signed in, it opens the member tools in the member menu's five groups, under the member
  // site's own names and addresses (coho-backend gated/js/whitepaper/developer-nav.js, backend #220), plus Team for the
  // team only. These are links into the member site; the public site carries none of these pages, and they are not in
  // MENUS, so they never reach the hubs' cards, Search or the site map. mem: the member site's page. desc: one line of
  // ten words or fewer, from member home's own lines where it has one. run: starts a small subhead in its group, as the
  // member menu's page row does ("Site", "Deal"), so no run in a column is over eight links.
  // This file ships on the public site, whose artifact guard (Housing-Analytics scripts/audit/public-artifact-guard.mjs,
  // FORBIDDEN_REFERENCES) refuses the names of the member site's private pages. So the list below names none of them,
  // and Member home opens the member site's root. Members lose nothing: on member pages the member site's own menu
  // (window.DeveloperNav, read by adoptDeveloperNav below) supplies the full list, private pages included. The lines
  // for those pages are kept here by label (MORE_DESC), so a link the member site supplies still gets its line.
  var MORE_DESC = {
    'Deal workbook': 'Your saved deals, set out for a lender or partner',
    'Submittal review': 'Check a draft 9% application against CHFA’s scoring',
    'Jurisdiction report': 'One town or county’s full housing report',
    'Next round': 'Who is likely to apply in CHFA’s next round',
    'Where to build': 'Every place ranked for the deal type you chase',
    'Methods': 'What each member reading means and where it comes from',
    'Pipeline': 'Your pipeline places and the sites in them'
  };
  var MEMBER_GROUPS = [
    { title: 'Site and deal', items: [
      { run: 'Site', label: 'Site brief', mem: 'developer-site-brief.html', desc: 'One site: zoning, hazards, market and who to call' },
      { label: 'Market screen', mem: 'developer-market-screen.html', desc: 'How a town’s rental market scores for a tax-credit project' },
      { label: 'Compare market areas', mem: 'developer-pma-compare.html', desc: 'The analyst’s or CHFA’s tracts beside COHO’s best fit' },
      { label: 'Environmental screen', mem: 'developer-env-screen.html', desc: 'Public hazard records on and around a site' },
      { label: 'Commuters', mem: 'developer-commuters.html', desc: 'Who drives in, out and through a town or county' },
      { label: 'Full market study', mem: 'deal-market-analysis.html', desc: 'Market area, capture, rents and comparables for one site' },
      { label: 'For-sale study', mem: 'for-sale-market-study.html', desc: 'Buyer demand, capture and resale for one project' },
      { run: 'Deal', label: 'Tax credit deal calculator', mem: 'deal-calculator.html', desc: 'Build a deal and save it to your workbook' },
      { label: 'Investor returns', mem: 'developer-investor-returns.html', desc: 'Credits, depreciation, exit taxes and the investor’s yield' },
      { label: 'State credit price', mem: 'developer-state-credit-price.html', desc: 'What Colorado deals expect per dollar of state credit' },
      { label: 'My partners', mem: 'developer-my-partners.html', desc: 'Your own list of lenders, investors and consultants' }] },
    { title: 'CHFA application', items: [
      { label: 'CHFA market study draft', mem: 'developer-chfa-market-study.html', desc: 'A market study in the order of CHFA’s guide' },
      { label: 'Tax credit readiness', mem: 'developer-app-readiness.html', desc: 'What a place and project score before you apply' }] },
    { title: 'Rounds and places', items: [
      { label: 'Entitled land', mem: 'developer-entitled-land.html', desc: 'Land for sale approved or zoned for a townhome deal' },
      { label: 'Parcel sales', mem: 'developer-parcel-sales.html', desc: 'What land and homes last sold for, parcel by parcel' },
      { label: 'Preservation first', mem: 'developer-preservation-first.html', desc: 'Affordable rentals whose restrictions end soon, most at risk first' }] },
    { title: 'Town work', items: [
      { label: 'Prop 123 strategy', mem: 'developer-prop123.html', desc: 'Land holder, developer and housing authority: who does what' },
      { label: 'Prop 123 filing kit', mem: 'developer-prop123-filing.html', desc: 'A town’s Prop 123 standing, goal and counting homes' },
      { label: 'Action plan builder', mem: 'developer-action-plan.html', desc: 'A town’s housing action plan, drafted from COHO’s data' },
      { label: 'Displacement risk', mem: 'developer-sb174-pack.html', desc: 'SB24-174 displacement indicators by census tract' },
      { label: 'Fiscal impact and land', mem: 'developer-fiscal-impact.html', desc: 'Taxes, fees and land value with and without exemptions' }] },
    { title: 'Research', items: [
      { label: 'Research library', mem: 'developer-research.html', desc: 'Every member brief, the full Methods and papers' }] },
    // The owners' and team's own pages. The member site already refuses them to other sign-ins; the menu hides them
    // too until /api/me says this sign-in is on the team (html.coho-team, as the member menu does), so a member meets
    // no dead link.
    { title: 'Team', team: true, items: [
      { label: 'Dossiers', mem: 'dossiers/', desc: 'The team’s working files' },
      { label: 'Brief figure changes', mem: 'developer-brief-changes.html', desc: 'Every brief figure version and its approval' },
      { label: 'Filing kit requests', mem: 'developer-kit-requests.html', desc: 'Towns that asked for the filing kit' }] }];
  var MEMBERS_MENU = { id: 'members', title: 'Members', question: 'Your member tools', summary: 'Site and deal checks, CHFA applications, rounds, town work and research.', views: [], groups: MEMBER_GROUPS };
  // A guide still in draft (site/guides/<slug>.json has no public page yet) shows in the lab only. The public site has
  // no page for it, so its link opened nothing there (paul's site sweep, 15 Nov 2026). A held item has its public page
  // but stays out of the public menu while the menus are frozen (paul, 6 Dec 2026: no menu changes until a new
  // visitor tests five tasks); the page is reached from its links and the guides list until then.
  var hidden = function (it) { return it.draft || it.held; };
  if (global.LAB_PORT) MENUS.forEach(function (m) { m.groups.forEach(function (g) { g.items = g.items.filter(function (it) { return !hidden(it); }); g.items.forEach(function (it) { if (it.also) it.also = it.also.filter(function (x) { return !hidden(x); }); }); }); });

  var esc = function (s) { return global.LabShell.esc(s); };
  // One quiet cue for a member tool (paul, 4 Dec 2026, "gentle ... subtle, but clear"; he picked the quiet word tag):
  // a small grey "Members" word after the name. No tag means free, so no description says "Free." any more.
  var MEMBERS_TAG = '<span class="access-tag" title="Members sign in to use this">Members</span>';
  // In a port into the public site (window.LAB_PORT), a lab route the hub carries stays a route, one it does
  // not carry opens the public page it rebuilds, and a lab page with no public page yet is left out (null).
  var PORT = global.LAB_PORT || null;
  // Signed in as a member: the page is served by the member site, which serves every page, public ones included, only
  // behind its sign-in. That is the same signal the member site's "Member ✓" (coho-backend js/member/member-mark.js)
  // stands on. LAB_SIGNED_IN lets the lab's checks and screenshots draw the signed-in menu.
  // The member site answers at two addresses while it moves to members.cohoanalytics.com (paul, 6 Dec 2026): the old
  // *.workers.dev one and the new one. Either is the member site; the bare cohoanalytics.com never is.
  var ON_MEMBER_SITE = /\.workers\.dev$|^members\.cohoanalytics\.com$/.test(String((global.location && global.location.hostname) || ''));
  var SIGNED_IN = ON_MEMBER_SITE || global.LAB_SIGNED_IN === true;
  var MEMBER_SITE = 'https://members.cohoanalytics.com/';
  // The Members tag says "this needs a sign-in", so it shows on the public site only: signed in, every menu item is
  // open and none carries it (paul, 24 Dec 2026, one rule for both sites: "Tags on the public site only").
  function tagFor() { return SIGNED_IN ? '' : MEMBERS_TAG; }
  function memberHref(file) { return (ON_MEMBER_SITE ? '/' : MEMBER_SITE) + file; }
  function href(it) { return it.mem ? memberHref(it.mem) : it.out ? it.out : it.lab ? (PORT ? PORT.href(it.lab) : it.lab) : LIVE + it.path; }
  function isLive(it) { return !PORT && !it.lab && !it.out && !it.mem; }
  // Every drawn link, in order: the menu entries, then the path strip's steps and their parts. A drawn link names its
  // item by its place here (data-item).
  var FLAT = [];
  MENUS.forEach(function (m) { m.groups.forEach(function (g) { g.items.forEach(function (it) { FLAT.push(it); }); }); });
  PATH.forEach(function (st) { FLAT.push(st); if (st.sub) FLAT.push(st.sub); });
  MEMBER_GROUPS.forEach(function (g) { g.items.forEach(function (it) { FLAT.push(it); }); });
  // On member pages the member site's own menu (coho-backend developer-nav.js) publishes its groups as
  // window.DeveloperNav.GROUPS (label, title, pages; team: true is team-only). Where it is there, the Members menu
  // takes its groups and pages from it, so the two cannot drift (member UX thread, 4 Dec 2026); the list above is the
  // fallback everywhere else. A page it lists "under" another, or hides, stays out, as in the member row. The lines
  // under each link stay this file's, matched by address; a page this file does not know yet shows without one.
  var adopted = false;
  // Member home: the member site's root (which lands on member home), unless its own menu names its home page
  // (window.DeveloperNav.HOME, { href, label }, backend #225).
  var safeMem = function (h) { return typeof h === 'string' && /^[\w][\w\-\/.]*$/.test(h) && h.indexOf('..') === -1; };
  function memberHome() {
    var H = global.DeveloperNav && global.DeveloperNav.HOME, h = H && typeof H === 'object' ? H.href : H;
    return safeMem(h) ? h : '';
  }
  function adoptDeveloperNav() {
    var D = global.DeveloperNav;
    if (adopted || !D || !Array.isArray(D.GROUPS)) return false;
    var known = {};
    MEMBER_GROUPS.forEach(function (g) { g.items.forEach(function (it) { known[it.mem] = it; }); });
    var safe = safeMem;
    var groups = D.GROUPS.map(function (g) {
      var items = (g && Array.isArray(g.pages) ? g.pages : []).filter(function (p) { return p && safe(p.href) && typeof p.label === 'string' && !p.hidden && !p.under; })
        .map(function (p) {
          var it = { label: p.label, mem: p.href };
          if (typeof p.run === 'string') it.run = p.run;
          var d = (known[p.href] && known[p.href].desc) || (Object.prototype.hasOwnProperty.call(MORE_DESC, p.label) && MORE_DESC[p.label]);
          if (d) it.desc = d;
          return it;
        });
      return { title: String(g && g.label || ''), team: !!(g && g.team), items: items };
    }).filter(function (g) { return g.title && g.items.length; });
    if (!groups.length) return false;
    adopted = true;
    MEMBER_GROUPS.length = 0;
    groups.forEach(function (g) { MEMBER_GROUPS.push(g); g.items.forEach(function (it) { FLAT.push(it); }); });
    return true;
  }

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
  // as listed, except the town's housing needs, which opens the picker (Pick a place): a new visitor must never land
  // on a sample town that then becomes their working place (walkthrough, 6 Dec 2026).
  var PICK = '#/places';
  function working() { var S = global.LabStep; return S && S.working ? S.working() : null; }
  function stepHref(it, w) {
    var S = global.LabStep;
    if (it.placePage && !w) return PORT ? PORT.href(PICK) : PICK;
    if (!it.placed || !w || !S || !S.placed) return href(it);
    if (it.path) return LIVE + S.withPlace(it.path, encodeURIComponent(w.geoid));
    var route = it.placePage ? '#/place/' + encodeURIComponent(w.geoid) : S.placed(it.lab, w);
    return (PORT ? PORT.href(route) : route) || href(it);
  }
  // Where an item points, for matching it to the page you are on.
  function target(it) { return it.mem ? 'member:' + it.mem : it.path || it.lab || it.out; }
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
      if (it.mem) { hit = ON_MEMBER_SITE && (it.mem === 'dossiers/' ? /\/dossiers\//.test(location.pathname) : file === it.mem); l = 1000; }
      else if (it.path) { hit = file === it.path; l = 1000; }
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
      // With no working place the town's housing needs says it opens the picker.
      if (it.placePage) {
        var pick = a.querySelector('.mega-pick');
        if (!w && !pick) { pick = document.createElement('span'); pick.className = 'mega-pick'; pick.textContent = 'Pick a place'; a.querySelector('.mega-label').appendChild(pick); }
        else if (w && pick) pick.parentNode.removeChild(pick);
      }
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
    var w = it.placePage ? working() : null;
    return '<a href="' + esc(it.placePage ? stepHref(it, w) : href(it)) + '" data-item="' + FLAT.indexOf(it) + '"' + (isLive(it) || extra && extra.cls ? ' class="' + [extra && extra.cls, isLive(it) ? 'is-live' : ''].filter(Boolean).join(' ') + '"' : '') +
      (out ? ' rel="noopener"' : '') + '><span class="mega-label">' + (extra && extra.num || '') + esc(it.label) + (it.members ? tagFor() : '') +
      (it.placePage && !w ? '<span class="mega-pick">Pick a place</span>' : '') + (isLive(it) ? '<span class="live-tag" aria-label="opens the live site">live site ↗</span>' : '') + (out ? '<span class="out-tag" aria-label="opens another site"> ↗</span>' : '') + '</span>' +
      (it.desc ? '<span class="mega-desc">' + esc(it.desc) + '</span>' : '') + '</a>';
  }

  // The pages an entry folds in (it.also), as one small "Also:" line under it (paul, 5 Dec 2026: the larger menu
  // told him more about each hub). Each link keeps its one-line description as a tooltip and for screen readers.
  function alsoLine(it) {
    var xs = (it.also || []).filter(function (x) { return href(x) != null; });
    if (!xs.length) return '';
    return '<p class="mega-also"><span class="mega-also-k">Also:</span> ' + xs.map(function (x) {
      return '<a href="' + esc(href(x)) + '"' + (x.desc ? ' title="' + esc(x.desc) + '" aria-label="' + esc(x.label + ': ' + x.desc) + '"' : '') + (x.out ? ' rel="noopener"' : '') + '>' + esc(x.label) + (x.members ? tagFor() : '') + '</a>';
    }).join('<span aria-hidden="true"> · </span>') + '</p>';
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
      // A run label (it.run) closes the list so far and opens a new one under a small subhead.
      var body = '<ul>' + items.map(function (it, i) {
        return (it.run ? (i ? '</ul>' : '') + '<h3 class="mega-run">' + esc(it.run) + '</h3>' + (i ? '<ul>' : '') : '') + '<li>' + link(it) + alsoLine(it) + '</li>';
      }).join('') + '</ul>';
      if (items[0] && items[0].run) body = body.replace(/^<ul>(<h3 class="mega-run">[^<]*<\/h3>)/, '$1<ul>');
      return items.length ? { n: items.length + 1, html: '<div class="mega-group"' + (g.team ? ' data-team-only' : '') + '><h2 class="mega-title">' + esc(g.title) + '</h2>' + body + '</div>' } : null;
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
      // The member home link carries data-hub="members", so the member site marks it "Member ✓" with Sign out beside it.
      (m.id === 'members' ? '<a class="mega-hub" href="' + esc(memberHref(memberHome())) + '" data-hub="members">Member home →</a>' :
        // Every menu ends its intro with "All of …" (UX review, 6 Dec 2026: only two did; on the public site the
        // port hid the others, whose hubs are other pages).
        // Get help's hub is its first line, Housing help, so it has no "All of" line above it (menu QA, 6 Dec 2026:
        // rent help is the top line).
        (PORT ? PORT.href(m.hub) : m.hub) != null && m.groups[0].items[0].lab !== m.hub ? '<a class="mega-hub" href="' + esc(PORT ? PORT.href(m.hub) : m.hub) + '" data-hub="' + esc(m.views[0]) + '">All of ' + esc(m.title) + ' →</a>' : '') + '</div>' +
      cols.join('') +
      // Signed in, Sign out is the Members menu's last line (paul, 6 Dec 2026: it sat loose and bold in the bar).
      (m.id === 'members' ? '<p class="mega-signout"><a href="' + esc(memberHref('logout')) + '" data-signout="1">Sign out</a></p>' : '') +
      '</div></div>';
  }

  // The fifth menu. Signed out: one link that says what it does (nav review, 4 Dec 2026: "Members" did not read as a
  // sign-in), styled as a menu so it sits in the row and on the phone sheet with the others. Signed in: a menu like
  // the other four.
  function membersMenu() {
    if (SIGNED_IN) adoptDeveloperNav();
    if (SIGNED_IN) return '<li class="menu menu-members"><button type="button" class="menu-button" aria-expanded="false" aria-controls="mega-members" data-menu="members">' +
      'Members<span class="chev" aria-hidden="true"></span></button>' + panel(MEMBERS_MENU) + '</li>';
    var to = PORT ? PORT.href('#/members') : '#/members';
    return to == null ? '' : '<li class="menu menu-members"><a class="menu-button nav-members" href="' + esc(to) + '" data-hub="members">Member sign in</a></li>';
  }

  function render() {
    var nav = document.getElementById('site-nav');
    // Get help sits at the right end, after Members (paul, 5 Dec 2026: "get help should be at the right of the menu,
    // not the first"); on a phone that is the last row of the Menu sheet.
    var li = function (m) {
      return '<li class="menu' + (m.id === 'help' ? ' menu-help' : '') + '"><button type="button" class="menu-button" aria-expanded="false" aria-controls="mega-' + m.id + '" data-menu="' + m.id + '">' +
        esc(m.title) + '<span class="chev" aria-hidden="true"></span></button>' + panel(m) + '</li>';
    };
    // Signed out, "Member sign in" is a plain item at the end, after Get help (paul, 6 Dec 2026: the boxed Members
    // looked different from the other menus); signed in, Members is the fifth menu, before Get help.
    var help = MENUS.filter(function (m) { return m.id === 'help'; }).map(li).join('');
    nav.innerHTML = '<ul class="menus">' +
      MENUS.filter(function (m) { return m.id !== 'help'; }).map(li).join('') +
      (SIGNED_IN ? membersMenu() + help : help + membersMenu()) + '</ul>' +
      '<span class="nav-utilities">' +
      // A real search field with an icon (UX review, 6 Dec 2026: "Search" was grey text). It opens the site's Search
      // page with the words, as the link did without them.
      [['#/search', 'search', 'Search', 'nav-search']].map(function (u) {
        var to = PORT ? PORT.href(u[0]) : u[0];
        return to == null ? '' : '<form class="nav-search-form" role="search" action="' + esc(to) + '"><label class="sr-only" for="nav-q">Search the site</label>' +
          '<input id="nav-q" type="search" name="q" placeholder="Search" autocomplete="off">' +
          '<button type="submit" aria-label="Search"><svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg></button>' +
          '<a class="nav-search" href="' + esc(to) + '" data-hub="' + u[1] + '" hidden>' + u[2] + '</a></form>';
      }).join('') + '</span>';
  }

  // Draws the Members menu again (after it takes the member site's groups); returns its new button.
  // The member site calls this once its menu has loaded (coho-backend member-mark.js, backend #225). Where the header is
  // already drawn, the Members menu is redrawn at once, so it never keeps the fallback list after the groups are taken.
  function adoptAndRedraw() {
    var ok = adoptDeveloperNav();
    if (ok && typeof document !== 'undefined' && document.querySelector) redrawMembers();
    return ok;
  }
  function redrawMembers() {
    var li = document.querySelector('#site-nav .menu-members');
    if (!li) return null;
    var tmp = document.createElement('ul');
    tmp.innerHTML = membersMenu();
    li.parentNode.replaceChild(tmp.firstChild, li);
    refresh();
    return document.querySelector('#site-nav button[data-menu="members"]');
  }
  function closeAll(except) {
    // Buttons only: signed out, the Members entry is a link styled as a menu.
    document.querySelectorAll('button.menu-button').forEach(function (b) {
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
    if (/^#\/(assistance|guide\/(renter-help|homebuyer-help))$/.test(at.replace(/\/$/, ''))) m = MENUS.filter(function (x) { return x.id === 'help'; })[0];
    // On the member site, a member page (developer-*, dossiers) belongs to Members.
    var file = location.pathname.split('/').pop() || '';
    if (SIGNED_IN && ON_MEMBER_SITE && (/^developer/.test(file) || /\/dossiers\//.test(location.pathname))) m = MEMBERS_MENU;
    document.querySelectorAll('.menu-button').forEach(function (b) {
      if (m && b.dataset.menu === m.id) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
    // The section's name beside the logo where the menus are folded and there is room (paul, 6 Dec 2026: "you're not
    // sure what page you are on"); the breadcrumb says the same to screen readers, so this is hidden from them.
    var brand = document.querySelector('.site-header .brand');
    if (brand) {
      var sec = brand.parentNode.querySelector('.brand-section');
      var onHome = /^(index\.html)?$/.test(file) && (!at || at === '#/' || at === '#');
      if (m && !onHome) {
        if (!sec) { sec = document.createElement('span'); sec.className = 'brand-section'; sec.setAttribute('aria-hidden', 'true'); brand.parentNode.insertBefore(sec, brand.nextSibling); }
        sec.textContent = m.title;
      } else if (sec) sec.parentNode.removeChild(sec);
    }
    closeAll();
    refresh();
  }

  // The page wires the menus; the checks in qa/ load this file for its menu list only.
  if (document.getElementById && document.getElementById('site-nav')) {
    render();
    var nav = document.getElementById('site-nav');
    // On a phone Get help is drawn first in the Menu sheet (templates.css, `order: -1`), so it is also first in keyboard
    // and screen-reader order there (audit CP-09, 17 Dec 2026: Tab reached it last). On a wide screen it goes back to
    // where render() put it, at the right end, so the frozen desktop menu (6 Dec 2026) is unchanged.
    var phoneMenu = global.matchMedia ? global.matchMedia('(max-width: 1179px)') : null;
    var placeHelp = function () {
      var ul = nav.querySelector('.menus'), help = ul && ul.querySelector(':scope > li.menu-help');
      if (!help) return;
      if (phoneMenu && phoneMenu.matches) {
        if (ul.firstElementChild !== help) { help.labHome = { next: help.nextElementSibling }; ul.insertBefore(help, ul.firstElementChild); }
      } else if (help.labHome) {
        ul.insertBefore(help, help.labHome.next && help.labHome.next.parentNode === ul ? help.labHome.next : null);
        help.labHome = null;
      }
    };
    placeHelp();
    if (phoneMenu) (phoneMenu.addEventListener ? phoneMenu.addEventListener('change', placeHelp) : phoneMenu.addListener(placeHelp));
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
    nav.addEventListener('submit', function (ev) {
      var form = ev.target.closest && ev.target.closest('form.nav-search-form');
      if (!form) return;
      ev.preventDefault();
      // The target comes from code, never from the page (CodeQL: DOM text reinterpreted as a URL).
      var q = (form.querySelector('input[name="q"]') || {}).value || '', to = PORT ? PORT.href('#/search') : '#/search';
      if (to == null) return;
      location.href = to + (q.trim() ? (to.indexOf('?') > -1 ? '&' : '?') + 'q=' + encodeURIComponent(q.trim()) : '');
    });
    nav.addEventListener('click', function (ev) {
      // Sign out also forgets this tab's member key, as the member site's own Sign out does (member-mark.js).
      if (ev.target.closest('a[data-signout]')) { try { global.sessionStorage.removeItem('ib-auth-v1'); } catch (e) { /* storage blocked */ } }
      var btn = ev.target.closest('button.menu-button');
      // The member site's menu may load after this file: take its groups the first time Members opens.
      // The redraw detaches the clicked button, so the page-level listener below would read this click as outside the
      // menu and close it again: the click stops here, so the first click opens the redrawn menu (Codex, HA #3212).
      if (btn && btn.getAttribute('data-menu') === 'members' && adoptDeveloperNav()) { btn = redrawMembers() || btn; ev.stopPropagation(); }
      if (btn) toggle(btn);
    });
    document.addEventListener('click', function (ev) { if (!ev.target.closest('#site-nav')) closeAll(); });
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape') return;
      var open = document.querySelector('.menu-button[aria-expanded="true"]');
      if (open) { closeAll(); open.focus(); }
    });
    // Team or member: the member site's /api/me answers { team: true|false } for this sign-in (as the member menu asks).
    if (ON_MEMBER_SITE && global.fetch) global.fetch('/api/me', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (me) { if (me && me.team) document.documentElement.classList.add('coho-team'); }).catch(function () { /* stay a member's menu */ });
    if (SIGNED_IN) document.addEventListener('DOMContentLoaded', function () { if (adoptDeveloperNav()) redrawMembers(); });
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
    tagMemberLinks(root);
  }
  // Dead-end fix (paul 26 Dec "finish the small tasks"): 56 of 95 links into member-only tools said nothing about
  // members, so a visitor met a sign-in wall. A signed-out visitor now sees the menus' own "Members" tag on each such
  // link in a page, unless the link or the short card around it already says members. Menus draw their own tag.
  var MEMBER_ONLY = /(?:^|\/)(?:deal-market-analysis|for-sale-market-study|lihtc-opportunity-finder)\.html(?:[?#]|$)|#\/places\/(?:ranking|compare)(?:[?\/]|$)|^https:\/\/members\.cohoanalytics\.com(?:\/|$)/i;
  function tagMemberLinks(root) {
    if (SIGNED_IN || !root || !root.querySelectorAll) return;
    Array.prototype.forEach.call(root.querySelectorAll('a[href]'), function (a) {
      if (!MEMBER_ONLY.test(a.getAttribute('href') || '') || a.querySelector('.access-tag, .member-tag') || (a.nextElementSibling && a.nextElementSibling.classList.contains('access-tag'))) return;
      if (a.closest('header, footer, nav, .mega, .step-path')) return;
      var own = (a.textContent || '') + ' ' + (a.getAttribute('aria-label') || '') + ' ' + (a.getAttribute('title') || '');
      var card = a.closest('li, p, td, .card, .callout, .next-box');
      var near = card && (card.textContent || '').length < 400 ? card.textContent : '';
      if (/\bmember/i.test(own + ' ' + near)) return;
      // Beside the link, not in it, so the link keeps its own name (nothing lost reads names).
      a.insertAdjacentHTML('afterend', ' ' + MEMBERS_TAG);
    });
  }

  global.LabNav = { MENUS: MENUS, PATH: PATH, pages: pages, menuFor: menuFor, href: href, stepHref: stepHref, hereItem: hereItem, refresh: refresh, LIVE: LIVE, MOVED: MOVED, movedHref: movedHref, linkTo: linkTo, retarget: retarget, tagMemberLinks: tagMemberLinks, MEMBER_GROUPS: MEMBER_GROUPS, SIGNED_IN: SIGNED_IN, membersMenu: membersMenu, adoptDeveloperNav: adoptAndRedraw };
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
  // The member site itself (members.cohoanalytics.com, or the old workers.dev address) never routes through the chooser.
  var MEMBER_HOSTS = /^(coho-backend\.communityplanner\.workers\.dev|members\.cohoanalytics\.com)$/;
  if (!/(^|\.)cohoanalytics\.com$/.test(location.hostname) || MEMBER_HOSTS.test(location.hostname)) return;
  window.__cohoMemberRoute = true;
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
    if (!MEMBER_HOSTS.test(u.hostname) || goesDirect() || /member-sign-in\.html$/.test(location.pathname)) return to;
    return location.origin + '/member-sign-in.html#to=' + encodeURIComponent(u.href);
  };
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a || /member-sign-in\.html$/.test(location.pathname)) return;
    var u;
    try { u = new URL(a.href, location.href); } catch (err) { return; }
    if (!MEMBER_HOSTS.test(u.hostname) || goesDirect()) return;
    e.preventDefault();
    location.href = location.origin + '/member-sign-in.html#to=' + encodeURIComponent(u.href);
  });
}());

// The site's email address is not written into any page, so address-harvesting bots that read page source don't find it
// (paul, 5 Dec 2026: "code the phone number and email to be protected"). A link carries it encoded instead: data-h is
// the mailto: address and data-l the link's words, each reversed and then base64. This turns each such link back into an
// ordinary mailto: link for people, on the page as it loads and on views drawn later (guides, routes). Without
// JavaScript the link reads "Email us" and opens the questions and feedback form.
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  function unhide(s) {
    try { return new TextDecoder().decode(Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); })).split('').reverse().join(''); } catch (e) { return ''; }
  }
  function run(root) {
    var links = (root || document).querySelectorAll ? (root || document).querySelectorAll('a[data-h]') : [];
    for (var i = 0; i < links.length; i++) {
      var a = links[i], h = unhide(a.getAttribute('data-h'));
      if (h.indexOf('mailto:') !== 0) continue;
      a.setAttribute('href', h);
      var l = unhide(a.getAttribute('data-l') || '');
      if (l) a.textContent = l;
      a.removeAttribute('data-h'); a.removeAttribute('data-l');
    }
  }
  run(document);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { run(document); });
  if (typeof MutationObserver === 'function' && document.body) {
    var queued = false;
    new MutationObserver(function () {
      if (queued) return;
      queued = true;
      (window.requestAnimationFrame || setTimeout)(function () { queued = false; run(document); });
    }).observe(document.body, { childList: true, subtree: true });
  }
}());

// Back button for the home-screen app (paul, 28 Dec 2026: "when added to home page on iphone there is no back
// button"). Since iOS 26 every site added to the Home Screen opens as a web app with no Safari bar. The public site's
// js/app-back.js draws the button in front of the logo; it is loaded only in that mode, so a browser tab never
// fetches it. The public pages outside the hubs load the same file from js/navigation.js.
(function () {
  try {
    if (!(window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches)) return;
  } catch (e) { return; }
  if (document.querySelector('script[src*="js/app-back.js"]')) return;
  var s = document.createElement('script');
  s.src = (window.LAB_VENDOR || '') + 'js/app-back.js';
  s.defer = true;
  document.head.appendChild(s);
}());
