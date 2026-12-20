// Findable landing pages for the most-searched tools (paul, 29 Nov 2026: "OK DO IT").
// Each tool now lives in a hub view (places-hub.html#/...), and search engines cannot list a view after "#".
// So the public build writes a short, real page for each at explore/<old file name>: what the tool answers, what
// is in it, and one button into the view. No figures, so nothing here can go stale or disagree with the tool.
// The old addresses keep forwarding as before (js/path-resolver.js), including ?classic=1 and carried places.
// Each page wears the site's header, menu and footer, and the shared page top (breadcrumb, kicker, title, first line:
// hub/templates.js head(), audit CP-P005 17 Dec 2026) (scripts/build-member-chrome.mjs, as the other free pages do),
// so a visitor who lands here from search can reach the rest of the site (visual consistency check, 6 Dec 2026:
// these 12 pages had a bare "COHO Analytics" link and no menu). Served at /explore/, so addresses start at the root.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { blocks, build } from '../build-member-chrome.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let chrome;
const inChrome = (html, file) => build(html, chrome || (chrome = blocks(fs.readFileSync(path.join(ROOT, 'deal-hub.html'), 'utf8'), fs.readFileSync(path.join(ROOT, 'hub/palette.css'), 'utf8'), { public: true, root: '/' })), 'explore/' + file);

export const LANDING_PAGES = new Map(Object.entries({
  'economic-dashboard.html': {
    title: 'Economic dashboard', href: 'places-hub.html#/places/economy',
    lede: 'What money costs, what it costs to build, and whether Colorado’s housing pipeline and demand are holding, read for what they mean for affordable housing deals.',
    parts: ['Interest rates and mortgage credit', 'Construction pay and materials costs', 'Permits, starts and apartment rents', 'More national indicators, labelled as national']
  },
  'article-co-housing-costs.html': {
    title: 'Housing costs by county', href: 'places-hub.html#/places/county-costs',
    lede: 'Rents, rent burden, home prices, construction wages and permits for all 64 Colorado counties, mapped and compared over ten years.',
    parts: ['Interactive county maps', 'Ten years of change in rents and prices', 'Where it is getting worse', 'Construction costs and what predicts price growth']
  },
  'colorado-deep-dive.html': {
    title: 'Colorado deep dive', href: 'places-hub.html#/places/deep-dive',
    lede: 'Rent against income from 1980 to today, where tax credit homes went, what building costs, and the market in each Colorado county.',
    parts: ['Rent against income, every county', 'Funding against rental need', 'Map of DDAs, QCTs and tax credit projects', 'County markets side by side']
  },
  'preservation.html': {
    title: 'Preservation inventory', href: 'opportunities-hub.html#/opportunity/preservation',
    lede: 'Which existing affordable homes in Colorado could be lost, when their affordability terms end, and how the state keeps them.',
    parts: ['When homes could be lost', 'Every listed property, by county', 'Federal rent subsidy contracts ending soon', 'Homes affordable without a subsidy']
  },
  'land-value.html': {
    title: 'Land value', href: 'opportunities-hub.html#/opportunity/land-value',
    lede: 'What a site is worth on the market, the most an affordable project can pay for it, and the room between the two.',
    parts: ['Land sales near the site', 'Support for a land price negotiation', 'A first read on best use']
  },
  'land-banking-awards.html': {
    title: 'Proposition 123 land banking', href: 'opportunities-hub.html#/opportunity/land-banking',
    lede: 'Every award Colorado has made from Proposition 123 to buy land for future affordable homes, where it went, and how to apply.',
    parts: ['Where the awards are, on a map', 'Every award, by round and town', 'Applying now', 'How land banking works']
  },
  'commuting.html': {
    title: 'Commuting and jobs', href: 'opportunities-hub.html#/opportunity/commuting',
    lede: 'Where a Colorado town’s workers live tells you whether its housing fits its jobs: who drives in, from how far, and what the drive costs.',
    parts: ['Who drives in to work', 'Largest employers', 'Why it matters for housing']
  },
  'colorado-elections.html': {
    title: 'Elections and housing', href: 'policy-hub.html#/elections',
    lede: 'Housing measures on Colorado ballots, the results, what candidates have said about housing, and the offices that shape housing policy. Nonpartisan: no endorsements.',
    parts: ['On the ballot', 'Election results', 'Stated housing positions', 'Every ballot checked']
  },
  'housing-legislation-2026.html': {
    title: 'Housing legislation', href: 'policy-hub.html#/legislation',
    lede: 'The federal and Colorado tax credit laws and rules that shape affordable housing deals, when each takes effect, and what each does to a deal.',
    parts: ['When each change takes effect', 'What the federal changes enacted', 'What it means in Colorado', 'Colorado policy watch']
  },
  'local-incentives.html': {
    title: 'Local housing incentives', href: 'places-hub.html#/places/incentives',
    lede: 'The housing tools Colorado towns and counties have adopted, such as fee waivers and fee deferrals, each read from the place’s own code or fee schedule, and what state law allows.',
    parts: ['The tools Colorado places use most', 'Each town and county’s record', 'Tools and what Colorado law allows']
  },
  'where-housing-money-goes.html': {
    title: 'Where the housing money goes', href: 'policy-hub.html#/money',
    lede: 'Affordable housing awards from CHFA, OEDIT and DOLA’s Division of Housing, by county and project, each linked to the list it came from.',
    parts: ['Who funded whom', 'Every award, by county and project']
  },
  'article-pricing.html': {
    title: 'Tax credit equity pricing', href: 'deal-hub.html#/equity-pricing',
    lede: 'What investors pay for each dollar of 9% and 4% housing tax credit, how that price has moved, and what drives it.',
    parts: ['Pricing history', 'What moves the price', 'What state allocation plans assume', 'Transfer and syndication']
  }
}));

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// The breadcrumb every non-step page wears (audit CP-P005, 17 Dec 2026: these landings had none). Same markup and class
// as the hub's own (hub/templates.js crumbs(), styled by hub/templates.css, which these pages load), and the menu's
// words are read from hub/nav.js, so a renamed menu renames the trail here too. Opportunities sits inside Build a deal.
const NAV = fs.readFileSync(path.join(ROOT, 'hub/nav.js'), 'utf8');
const menuTitle = (id) => {
  const m = new RegExp("\\{ id: '" + id + "', title: '([^']+)'").exec(NAV);
  if (!m) throw new Error('tool-landing-pages: hub/nav.js has no menu ' + id);
  return m[1];
};
const HUB_MENU = {
  'places-hub.html': [{ id: 'places', href: 'places-hub.html#/places' }],
  'deal-hub.html': [{ id: 'deal', href: 'deal-hub.html#/projects' }],
  'policy-hub.html': [{ id: 'policy', href: 'policy-hub.html#/guides' }],
  'opportunities-hub.html': [{ id: 'deal', href: 'deal-hub.html#/projects' }, { label: 'Opportunities', href: 'opportunities-hub.html#/opportunities' }]
};
export function landingCrumbs(p) {
  const hub = HUB_MENU[p.href.split('#')[0]];
  if (!hub) throw new Error('tool-landing-pages: no menu for ' + p.href);
  const list = [{ label: 'Home', href: '' }].concat(hub.map((h) => ({ label: h.label || menuTitle(h.id), href: h.href })), [{ label: p.title }]);
  return '<nav class="crumbs" aria-label="Breadcrumb"><ol>' + list.map((c, i) =>
    '<li>' + (i < list.length - 1 ? '<a href="/' + esc(c.href) + '">' + esc(c.label) + '</a>' : '<span aria-current="page">' + esc(c.label) + '</span>') + '</li>').join('') + '</ol></nav>';
}

export function landingPage(file, domain) {
  const p = LANDING_PAGES.get(file);
  if (!p) throw new Error('no landing page for ' + file);
  const url = `https://${domain}/explore/${file}`;
  return inChrome(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(p.title)} · COHO Analytics</title>
<meta name="description" content="${esc(p.lede)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:title" content="${esc(p.title)} · COHO Analytics">
<meta property="og:description" content="${esc(p.lede)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${esc(url)}">
<style>
  /* The top padding is the one the shared page top cancels (hub/templates.css .page-head margin-top: -1rem on phones,
     -1.5rem wider), so the breadcrumb sits where it does on the hub pages (audit 20 Dec: it was 8-16px lower). */
  main.landing { max-width: 44rem; margin: 0 auto; padding: 1rem 1.25rem 2.5rem; }
  @media (min-width: 768px) { main.landing { padding-top: 1.5rem; } }
  main.landing .page-head .crumbs { line-height: 1.5; }
  main.landing .open { display: inline-block; background: var(--pine, #1B4D3E); color: var(--on-fill, #FFFFFF); padding: .8rem 1.3rem; border-radius: 8px; font-weight: 700; text-decoration: none; }
  main.landing h2 { font-size: 1.05rem; margin: 2rem 0 .5rem; }
  main.landing ul { padding-left: 1.2rem; margin: 0; }
  main.landing li { margin: .25rem 0; }
  main.landing .more a { color: var(--pine, #1B4D3E); margin-right: 1rem; }
</style>
</head>
<body>
<a class="skip-link" href="#main-content">Skip to content</a>
<main id="main-content" class="landing">
<header class="page-head page-hub" data-template="prose">${landingCrumbs(p)}<p class="page-kind">Colorado housing</p><h1>${esc(p.title)}</h1><p class="page-answer">${esc(p.lede)}</p></header>
<p><a class="open" href="/${esc(p.href)}">Open ${esc(p.title)} →</a></p>
<h2>What is in it</h2>
<ul>
${p.parts.map((x) => `<li>${esc(x)}</li>`).join('\n')}
</ul>
<p>Free, no sign-in. Every figure links to its public source.</p>
<p class="more"><a href="/">Home</a><a href="/policy-hub.html#/guide/methods">Methods</a><a href="/policy-hub.html#/guide/about">About COHO</a></p>
</main>
</body>
</html>
`, file);
}
