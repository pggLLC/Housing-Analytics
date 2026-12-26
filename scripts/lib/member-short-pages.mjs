// The full tools paul moved behind sign-in (25 Nov 2026, "approve the member moves"; batch B, the needs assessment pages). The public build keeps each
// address, so no link, bookmark or shared link breaks, and serves a short free page there instead: what the tool is,
// the free version to use, and a member sign-in link to the same page on the member site. The member site
// (coho-backend member-pages.json) serves the full page from this checkout at the same address.
//
// Methods and the two papers keep their own masthead and their free sections; the rest are written here.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { blocks, build } from '../build-member-chrome.mjs';

// Each short tool page wears the new pages' header, menu and footer (scripts/build-member-chrome.mjs --public),
// as every free page does (paul, 28 Nov 2026: the old header was still showing on these).
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let chrome;
const inChrome = (html, file) => build(html, chrome || (chrome = blocks(fs.readFileSync(path.join(ROOT, 'deal-hub.html'), 'utf8'), fs.readFileSync(path.join(ROOT, 'hub/palette.css'), 'utf8'), { public: true })), file);

// The member site's address, built from its host so it is a link target only.
export const MEMBER_SITE = new URL('https://members.cohoanalytics.com/').href;

// A place carried in the old page's query (?geoid=, ?fips=, ?g=) goes to the free page as the hub's ?g=.
const CARRY = `<script>
(function () {
  var q = new URLSearchParams(location.search), g = [q.get('geoid'), q.get('fips'), q.get('g')].filter(function (x) { return /^\\d{5}(\\d{2})?$/.test(x || ''); })[0];
  document.querySelectorAll('[data-carry-place]').forEach(function (a) {
    if (!g) return;
    // A place page carries its place in the route (#/place/<geoid>); the other hubs take ?g=.
    if (a.hasAttribute('data-place-route')) a.href = a.getAttribute('href').split('#')[0] + '#/place/' + g;
    else a.href = a.getAttribute('href') + (a.getAttribute('href').indexOf('?') === -1 ? '?g=' : '&g=') + g;
  });
  document.querySelectorAll('[data-member-link]').forEach(function (a) { a.href = a.getAttribute('href') + location.search + location.hash; });
})();
</script>`;

// The seven-step bar on a short page that is a step: the full page's own files, after the chrome's, then the place in
// the address looked up in data/hna/geo-config.json, so the bar names the town ("Fruita"), not its code.
const STEP_SCRIPTS = `<script src="js/components/jurisdiction-url-context.js"></script>
<script src="hub/step-bar.js"></script>
<script src="js/components/ma-step-bar.js"></script>
<script>window.JurisdictionUrlContext && window.JurisdictionUrlContext.resolve();</script>
`;

const TOOLS = {
  'deal-market-analysis.html': {
    title: 'Full market study',
    description: 'The full site market study is a member tool. The free market check shows renters, rents, new supply and a capture rate for any Colorado place.',
    lede: 'The full market study for one site is a member tool. For any Colorado town or county, the free market check shows renters, rents, homes being built and a capture rate.',
    members: ['Draw the market area around your site', 'Capture rate, rents and comparable properties for that area', 'Environmental, flood and parcel layers on the map', 'A PDF to share with a lender or attach to an application'],
    free: { href: 'deal-hub.html#/market', label: 'Run the free market check' },
    freeGets: ['Renters and what they earn', 'Rents and the homes being built', 'A capture rate for the town or county'],
    who: { who: 'Developers and lenders testing one site', how: 'Run the free market check for your town now; members draw the market area around the site.' },
    // Step 4 of the seven from a town to a deal: the short page keeps the bar every step draws (paul, 2 Dec 2026:
    // "missing the 7 item sub menu?"), drawn as the full page draws it (js/components/ma-step-bar.js, hub/step-bar.js).
    step: true
  },
  'for-sale-market-study.html': {
    title: 'Full for-sale market study',
    description: 'The full for-sale project study is a member tool. The free Buyer market check shows what each income can pay for a home in any Colorado place.',
    lede: 'The full for-sale study is a member tool. The free Buyer market check shows what each income can pay for a home in any Colorado town, and how resale formulas work.',
    members: ['Test project scenarios and land structures', 'Shared equity and resale over the years', 'Effective demand and capture for a for-sale project'],
    free: { href: 'deal-hub.html#/for-sale', label: 'Open the free Buyer market check' },
    freeGets: ['What each income can pay for a home', 'How resale formulas work'],
    who: { who: 'Builders and towns planning homes for sale', how: 'Open the free Buyer market check for your town now; members test a project’s scenarios.' }
  },
  'lihtc-opportunity-finder.html': {
    title: 'Opportunity finder: ranked view',
    description: 'The ranked view of the opportunity finder is a member tool. The free opportunity finder lists every Colorado town on the facts that matter for 4% and 9% tax credit deals.',
    lede: 'The ranked view of the opportunity finder is a member tool. The free opportunity finder lists every Colorado town on the facts that matter for 4% and 9% tax credit deals, without a score.',
    members: ['A weighted score for every town', 'Weights tuned to the deal type you pick', 'Local support points and flags where survey data is thin'],
    free: { href: 'opportunities-hub.html#/finder', label: 'Open the free opportunity finder' },
    freeGets: ['Every Colorado town on the facts that matter for 4% and 9% tax credit deals', 'No score: you sort the list your way'],
    who: { who: 'Developers choosing where to file for tax credits', how: 'Use the free list of every town now; members add a weighted score.' }
  }
};
// The old-format market study page, still linked from older pages and bookmarks.
TOOLS['market-analysis.html'] = TOOLS['deal-market-analysis.html'];

// Batch B (paul, 25 Nov 2026, "do it": HNA option B). The needs assessment's chapters, scenarios and comparisons are
// for members; every town and county keeps a free summary and report on its place page. A place in the old page's
// query (?geoid=, ?fips=) opens that place's page (places-hub.html#/place/<geoid>), otherwise the list of places.
// housing-needs-assessment.html itself stays whole: the place page's free PDF and Excel report are built from it in a
// hidden frame (hub/hna.js oldHnaUrl), and the place page's Local partners links into it (Codex P1 on HA #3015). Its
// chapters are gated where visitors read them, on the place page (lab port).
// The menu each short page sits in, for its breadcrumb (hub/nav.js): Build a deal, unless the entry names another.
const DEAL_MENU = { label: 'Build a deal', href: 'deal-hub.html#/projects' };
const TOWN_MENU = { label: 'Town or county', href: 'places-hub.html#/places' };
const HNA_FREE = { href: 'places-hub.html#/places', label: 'Open the free place summary', place: true };
const HNA_MEMBERS = ['All six chapters for any Colorado town or county', 'Scenarios for growth and policy', 'Side-by-side comparisons and rankings of places'];
const chapter = (title, what) => ({
  title,
  description: `${title} is a chapter of the needs assessment, for members. Every Colorado town and county has a free summary and report on its place page.`,
  lede: `${what} is a chapter of the full needs assessment, which is for members. Every Colorado town and county has a free summary and a free report on its place page.`,
  members: HNA_MEMBERS,
  free: HNA_FREE,
  menu: TOWN_MENU
});
Object.assign(TOOLS, {
  'hna-who-lives-here.html': chapter('Who lives here', 'Who lives here, the people and households of a place,'),
  'hna-what-housing-exists.html': chapter('What housing exists', 'What housing exists, the homes a place has today,'),
  'hna-what-households-can-afford.html': chapter('What households can afford', 'What households can afford, renters and owners side by side,'),
  'hna-where-its-heading.html': chapter('Where it’s heading', 'Where it’s heading, the growth and need ahead,'),
  'hna-what-to-do.html': chapter('What to do', 'What to do, the actions that fit a place,'),
  'hna-scenario-builder.html': {
    title: 'Scenario builder',
    description: 'The needs assessment scenario builder is for members. Every Colorado town and county has a free summary and report on its place page.',
    lede: 'The scenario builder, which tests growth and policy choices for a place, is for members. Every Colorado town and county has a free summary and a free report on its place page.',
    members: HNA_MEMBERS,
    free: HNA_FREE,
    menu: TOWN_MENU
  },
  'hna-comparative-analysis.html': {
    title: 'Compare places',
    description: 'Comparing places side by side is for members. Every Colorado town and county has a free summary and report on its place page.',
    lede: 'Comparing places side by side is for members. Every Colorado town and county has a free summary and a free report on its place page.',
    members: HNA_MEMBERS,
    free: HNA_FREE,
    menu: TOWN_MENU
  }
});

// Sections kept on the public copy of each long page; everything else goes to members.
const LONG = {
  'methods.html': {
    keep: ['m-footprint', 'm-conventions', 'm-capture'],
    note: 'This is the short version of Methods: how the site is built and its environmental footprint, the conventions and core sources every page follows, and how a capture rate is counted. The full Methods, with every formula, the scoring chain and the known defects, is for members.'
  },
  'working-paper.html': {
    keep: ['s-exec'],
    note: 'This is the executive summary of the working paper. The full paper, with the case study, the method and its PDF, is for members.'
  },
  'apa-white-paper.html': {
    keep: ['summary-h'],
    note: 'This is the summary of the white paper. The full paper, with the worked example and how to read the site’s charts, is for members.'
  }
};

export const SHORT_PAGES = new Set([...Object.keys(TOOLS), ...Object.keys(LONG)]);
// A short page that is the same entry as an earlier one (market-analysis.html is deal-market-analysis.html) is a copy:
// its canonical names the first address (scripts/lib/canonical.mjs), so search engines keep one of the two.
export const SHORT_ALIASES = new Map();
{
  const firstOf = new Map();
  for (const [file, entry] of Object.entries(TOOLS)) {
    if (firstOf.has(entry)) SHORT_ALIASES.set(file, firstOf.get(entry));
    else firstOf.set(entry, file);
  }
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function memberButtons(file) {
  return `<p class="member-short-actions"><a class="button-link" data-member-link href="${MEMBER_SITE}${file}">Member sign in</a> ` +
    `<a class="button-link secondary" href="index.html#/request-access">Request member access</a></p>`;
}

function toolPage(file, t) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="theme-color" content="#096e65" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#0fd4cf" media="(prefers-color-scheme: dark)">
  <title>${esc(t.title)} | COHO Analytics</title>
  <meta name="description" content="${esc(t.description)}">
  <meta property="og:title" content="${esc(t.title)} | COHO Analytics">
  <meta property="og:description" content="${esc(t.description)}">
  <meta property="og:type" content="website">
  <meta property="og:image" content="assets/og-image.png">
  <link rel="stylesheet" href="css/site-theme.css">
  <link rel="stylesheet" href="css/layout.css">
  <link rel="stylesheet" href="css/pages.css">
  <script src="js/path-resolver.js"></script>
  <script src="js/config.js"></script>
  <script src="js/site-state.js"></script>
  <script defer src="js/navigation.js"></script>
  <script defer src="js/dark-mode-toggle.js"></script>
  <script defer src="js/mobile-menu.js"></script>
  <style>
    /* The page top is the hub pages' shared top (hub/templates.css .page-head, layer hub), as every step and tool page
       draws it (paul's project rules, 6 Dec 2026: shared parts only). Only the body under it is laid out here. */
    main.member-short:not(#_) { max-width: 1040px; margin: 0 auto; padding: 1.5rem 16px 3rem; border: 0; border-radius: 0; background: none; box-shadow: none; box-sizing: border-box; }
    @media (min-width: 1100px) { main.member-short:not(#_) { max-width: 1200px; } }
    @media (max-width: 767px) { main.member-short:not(#_) { padding-top: 1rem; } }
    /* Under the step bar the title sits as it does on the hub pages (hub/templates.css .step-path ~ .page-head). */
    main.member-short.has-step:not(#_) { padding-top: 0; }
    @layer hub { main.member-short .page-head.page-step { margin-top: 0; } }
    /* Running text in the hub pages' body type (hub/type-scale.css); the buttons are the hub's (css/member-chrome.css). */
    body.chrome-page:not(#_) { line-height: 1.5; }
    /* The old theme greys every p and li with !important (css/site-theme.css); running text here is the hub's ink. */
    main.member-short :is(p, li):not(#_) { color: var(--ink) !important; line-height: 1.5; }
    .member-short-body { max-width: 44rem; }
    .member-short-body ul { padding-left: 1.2em; }
    .member-short-actions { display: flex; flex-wrap: wrap; gap: .6rem; margin: 1.2rem 0; }
    /* Redesign (23 Dec 2026): the free tool first, then what members get as one card with a tick on each line, so the
       page reads as two clear choices and leaves no blank half at desktop width. */
    .member-short-body:has(> .ms-card) { max-width: none; display: grid; grid-template-columns: minmax(0, 1fr); gap: 1rem; margin-top: 1.25rem; }
    .ms-card > :first-child { margin-top: 0; } .ms-card > :last-child { margin-bottom: 0; }
    .ms-free:not(#_) { padding: 1.25rem 1.4rem; border: 1px solid var(--grey-line); border-radius: 12px; }
    .ms-tag:not(#_) { margin: 0 0 .5rem; font-size: 12px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--slate-text) !important; }
    .ms-members:not(#_) { padding: 1.25rem 1.4rem; border: 1px solid var(--grey-line); border-radius: 12px; background: var(--card); }
    .ms-members h2:not(#_) { margin: 0 0 .6rem; }
    .ms-card ul:not(#_) { list-style: none; padding: 0; margin: 0; display: grid; gap: .45rem; }
    .ms-card li:not(#_) { position: relative; padding-left: 1.6rem; }
    .ms-card li:not(#_)::before { content: ""; position: absolute; left: .15rem; top: .3em; width: .55rem; height: .9rem; border: solid var(--pine); border-width: 0 3px 3px 0; transform: rotate(45deg); }
    .ms-members .note:not(#_) { font-size: 13px; color: var(--slate-text) !important; }
    /* Returning members reach sign-in on a phone's first screen (review of HA #3474); wider screens show the card. */
    .ms-top-signin:not(#_) { margin: .9rem 0 0; font-size: 14px; }
    .ms-top-signin a:not(#_) { color: var(--ink); font-weight: 600; }
    @media (min-width: 900px) {
      .ms-top-signin:not(#_) { display: none; }
      .member-short-body:has(> .ms-card) { grid-template-columns: minmax(0, 1fr) minmax(0, 1.6fr); align-items: stretch; gap: 1.5rem; }
      .ms-members ul:not(#_) { grid-template-columns: 1fr 1fr; gap: .6rem 1.5rem; }
      .ms-free .member-short-actions:not(#_) { margin: 1rem 0 0; }
    }
  </style>
</head>
<body>
  <a class="skip-link" href="#main-content">Skip to main content</a>
  <header id="site-header"></header>
${t.step ? '  <div id="maStepBar" class="ma-step-bar"></div>\n' : ''}  <main id="main-content" class="member-short${t.step ? ' has-step' : ''}">
    <header class="page-head page-tool${t.step ? ' page-step' : ''}${t.who ? ' has-lead' : ''}" data-template="tool">
${t.step ? '' : `      <nav class="crumbs" aria-label="Breadcrumb"><ol><li><a href="index.html">Home</a></li><li><a href="${(t.menu || DEAL_MENU).href}">${esc((t.menu || DEAL_MENU).label)}</a></li><li><span aria-current="page">${esc(t.title)}</span></li></ol></nav>\n`}      <p class="page-kind">Tool</p>
      <h1>${esc(t.title)} <span class="access-tag">Members</span></h1>
      <p class="page-answer">${esc(t.lede)}</p>
${t.who ? `      <p class="page-who"><span class="pw-who"><b>Who it’s for</b> ${esc(t.who.who)}</span><span class="pw-how"><b>How to use it</b> ${esc(t.who.how)}</span></p>\n` : ''}    </header>
${t.who ? `    <p class="ms-top-signin"><a data-member-link href="${MEMBER_SITE}${file}">Members: sign in</a></p>\n` : ''}    <div class="member-short-body">
    <section class="ms-card ms-free" aria-label="Free">
    <p class="ms-tag">Free for every Colorado town and county</p>
${t.freeGets ? `    <ul>${t.freeGets.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>\n` : ''}    <p class="member-short-actions"><a class="button-link" data-carry-place${t.free.place ? ' data-place-route' : ''} href="${t.free.href}">${esc(t.free.label)}</a></p>
    </section>
    <section class="ms-card ms-members">
    <h2>What members get</h2>
    <ul>${t.members.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>
    ${memberButtons(file)}
    <p class="note">Members open this same address on the member site and get the full tool.</p>
    </section>
    </div>
  </main>
  <script src="js/contrast-guard.js"></script>
  <footer id="site-footer"></footer>
${CARRY}
</body>
</html>
`;
}

// The end of the element that opens at `start` (a <section ...> tag), counting nested sections.
function sectionEnd(html, start) {
  const re = /<\/?section\b[^>]*>/gi;
  re.lastIndex = start;
  let depth = 0, m;
  while ((m = re.exec(html))) {
    depth += m[0][1] === '/' ? -1 : 1;
    if (depth === 0) return m.index + m[0].length;
  }
  throw new Error('member-short-pages: unclosed <section>');
}

// The long page with every top-level article section not in `keep` taken out, listed instead in one member card
// where the first of them was. Each removed section's ids stay on its line in the card, so a link to it still lands.
const MARK = '<!--member-short-card-->';
export function longPage(file, html) {
  const spec = LONG[file];
  const removed = [];
  let out = '', i = 0;
  const open = /<section\b[^>]*>/gi;
  let m;
  while ((m = open.exec(html))) {
    const end = sectionEnd(html, m.index);
    const block = html.slice(m.index, end);
    const ids = [(/aria-labelledby="([^"]+)"/.exec(m[0]) || [])[1], (/\bid="([^"]+)"/.exec(m[0]) || [])[1]].filter(Boolean);
    const heading = /<h2[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/h2>/i.exec(block);
    if (heading) ids.push(heading[1]);
    // Every id inside the section too (methods #m-sampling-error sits under §10), so links into it still land.
    for (const d of block.matchAll(/\bid="([^"]+)"/g)) ids.push(d[1]);
    const keep = ids.some((x) => spec.keep.includes(x));
    if (!keep && heading) {
      removed.push({ ids: [...new Set(ids)], hid: heading[1], title: heading[2].replace(/<span class="num">[^<]*<\/span>/, '').trim() });
      out += html.slice(i, m.index) + (removed.length === 1 ? MARK : '');
      i = end;
    }
    open.lastIndex = end;
  }
  out += html.slice(i);
  if (!removed.length) throw new Error(`member-short-pages: nothing to take out of ${file}`);
  const gone = new Set(removed.flatMap((r) => r.ids));
  // Contents entries for sections that left.
  out = out.replace(/\s*<li><a href="#([^"]+)">[\s\S]*?<\/a><\/li>/g, (li, id) => (gone.has(id) ? '' : li));
  // A paragraph that sends readers into a section that left goes too ("Reviewers are asked to attack §05 first").
  out = out.replace(/\s*<p>(?:(?!<\/p>)[\s\S])*?Reviewers are asked(?:(?!<\/p>)[\s\S])*?<\/p>/g, '');
  const card = `<section class="member-short-card" aria-labelledby="member-short-h">
        <h2 id="member-short-h">The full version is for members</h2>
        <p>${esc(spec.note)}</p>
        <ul>${removed.map((r) => `<li id="${esc(r.hid)}">${r.ids.filter((x) => x !== r.hid).map((x) => `<span id="${esc(x)}"></span>`).join('')}${r.title}</li>`).join('')}</ul>
        ${memberButtons(file)}
      </section>`;
  out = out.replace(MARK, card)
    // The page's own description and masthead say it is the full text; on the public copy they say what it is.
    .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(spec.note)}">`)
    .replace(/(<h1\b[^>]*>[\s\S]*?<\/h1>)/, `$1\n<p class="note member-short-banner"><strong>Short version.</strong> The full text is for members. The member box below lists what it adds.</p>`);
  return out.replace('</body>', `${CARRY}\n</body>`);
}

export function shortPage(file, html) {
  if (TOOLS[file]) {
    const html = inChrome(toolPage(file, TOOLS[file]), file);
    // After the chrome's scripts: the bar links each step through hub/lab-config.js (LAB_PORT), as on the full page.
    // The chrome already loads hub/step-bar.js (the menu's working place, scripts/build-member-chrome.mjs): load it once.
    const steps = /src="\/?hub\/step-bar\.js"/.test(html) ? STEP_SCRIPTS.replace('<script src="hub/step-bar.js"></script>\n', '') : STEP_SCRIPTS;
    return TOOLS[file].step ? html.replace(/<\/body>(?![\s\S]*<\/body>)/, steps + '</body>') : html;
  }
  // Since the full text left this repo (paul, 8 Dec 2026, "go code move": it lives in coho-backend gated/), the file
  // here IS the short version, committed as longPage() wrote it. Cutting it again would cut the kept sections' card.
  if (LONG[file] && html.includes('class="member-short-card"')) return html;
  if (LONG[file]) return longPage(file, html);
  throw new Error(`member-short-pages: no short page for ${file}`);
}
