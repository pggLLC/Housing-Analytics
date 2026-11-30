// Findable landing pages for the most-searched tools (paul, 29 Nov 2026: "OK DO IT").
// Each tool now lives in a hub view (places-hub.html#/...), and search engines cannot list a view after "#".
// So the public build writes a short, real page for each at explore/<old file name>: what the tool answers, what
// is in it, and one button into the view. No figures, so nothing here can go stale or disagree with the tool.
// The old addresses keep forwarding as before (js/path-resolver.js), including ?classic=1 and carried places.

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

export function landingPage(file, domain) {
  const p = LANDING_PAGES.get(file);
  if (!p) throw new Error('no landing page for ' + file);
  const url = `https://${domain}/explore/${file}`;
  return `<!DOCTYPE html>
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
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/hub/palette.css">
<style>
  body { margin: 0; background: var(--paper, #F9F9F6); color: var(--ink, #1E293B); font: 1.0625rem/1.6 system-ui, -apple-system, "Segoe UI", sans-serif; }
  header, main, footer { max-width: 44rem; margin: 0 auto; padding: 0 1.25rem; }
  header { padding-top: 1.25rem; }
  header a { color: var(--pine, #1B4D3E); font-weight: 700; text-decoration: none; font-size: 1.2rem; }
  main { padding-top: 2rem; padding-bottom: 2.5rem; }
  .kicker { color: var(--muted, #64748B); font-size: .85rem; letter-spacing: .06em; text-transform: uppercase; margin: 0 0 .4rem; }
  h1 { color: var(--pine, #1B4D3E); font-size: 2rem; line-height: 1.2; margin: 0 0 .75rem; }
  .lede { font-size: 1.15rem; margin: 0 0 1.5rem; }
  .open { display: inline-block; background: var(--pine, #1B4D3E); color: var(--on-fill, #FFFFFF); padding: .8rem 1.3rem; border-radius: 8px; font-weight: 700; text-decoration: none; }
  .open:focus-visible, a:focus-visible { outline: 3px solid var(--gold, #F2C14E); outline-offset: 2px; }
  h2 { font-size: 1.05rem; margin: 2rem 0 .5rem; }
  ul { padding-left: 1.2rem; margin: 0; }
  li { margin: .25rem 0; }
  footer { border-top: 1px solid var(--line, #E2E8F0); padding-top: 1rem; padding-bottom: 2rem; font-size: .95rem; }
  footer a { color: var(--pine, #1B4D3E); margin-right: 1rem; }
  .skip-link { position: absolute; left: -9999px; top: .5rem; background: var(--paper, #F9F9F6); color: var(--pine, #1B4D3E); padding: .5rem .8rem; border-radius: 6px; font-weight: 700; }
  .skip-link:focus { left: .5rem; }
</style>
</head>
<body>
<a class="skip-link" href="#main-content">Skip to content</a>
<header><a href="/">COHO Analytics</a></header>
<main id="main-content">
<p class="kicker">Colorado housing</p>
<h1>${esc(p.title)}</h1>
<p class="lede">${esc(p.lede)}</p>
<p><a class="open" href="/${esc(p.href)}">Open ${esc(p.title)} →</a></p>
<h2>What is in it</h2>
<ul>
${p.parts.map((x) => `<li>${esc(x)}</li>`).join('\n')}
</ul>
<p>Free, no sign-in. Every figure links to its public source.</p>
</main>
<footer><a href="/">Home</a><a href="/policy-hub.html#/guide/methods">Methods</a><a href="/policy-hub.html#/guide/about">About COHO</a></footer>
</body>
</html>
`;
}
