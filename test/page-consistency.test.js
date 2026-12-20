// Every free page a visitor can land on wears the site's one header, menu and type (visual consistency check,
// 6 Dec 2026: the 12 /explore/ search landing pages had a bare "COHO Analytics" link, no menu, a narrow system-font
// h1 and 17px text, while the other 532 pages shared one header).
//
// What it checks, without a browser:
//   1. Each /explore/ landing page the public build writes (scripts/lib/tool-landing-pages.mjs) has exactly one
//      site header and one site footer, loads the menu (hub/nav.js) and the shared sheets, is a chrome-page (so
//      css/member-chrome.css sets its 16px text and display-font h1), and sets no body font or h1 font of its own.
//   2. Each root page the site serves, apart from pages that only forward and the allow list below, draws the
//      shared header: the site-header block, js/navigation.js (which loads it on classic pages) or hub/nav.js.
// The allow list may only shrink: a page added to it needs a reason, and a page that gains the header must leave it.
'use strict';
const fs = require('fs');
const path = require('path');
const { fullHere } = require('./helpers/member-code');  // member code since 8 Dec 2026: checked where it is

const ROOT = path.resolve(__dirname, '..');
let failed = 0;
const ok = (cond, msg) => { console.log((cond ? '  ✓ ' : '  ✗ ') + msg); if (!cond) failed++; };

// Pages that are not meant to carry the site header, each with its reason.
const ALLOWED = {
  'ic-summary.html': 'a one-page print layout for browser-print to PDF',
  'og-card.html': 'the source of the share picture, rendered to an image, never read as a page'
};

const forwards = (html) => /http-equiv="refresh"|location\.replace\(/i.test(html);
const drawsHeader = (html) => /<header class="site-header">|src="\/?js\/navigation\.js"|src="\/?hub\/nav\.js"/.test(html);

(async () => {
  console.log('\nPage consistency: one header, menu and type on every free page');

  const MENU_TITLES = [...fs.readFileSync(path.join(ROOT, 'hub/nav.js'), 'utf8').matchAll(/\{ id: '[a-z]+', title: '([^']+)'/g)].map((m) => m[1]);
  const { LANDING_PAGES, landingPage } = await import(path.join(ROOT, 'scripts/lib/tool-landing-pages.mjs'));
  for (const name of LANDING_PAGES.keys()) {
    const html = landingPage(name, 'cohoanalytics.com');
    const one = (re) => (html.match(re) || []).length === 1;
    const style = (/<style>([\s\S]*?)<\/style>\s*<\/head>/.exec(html) || ['', ''])[1];
    ok(one(/<header class="site-header">/g) && one(/<footer class="site-footer">/g) &&
      /src="\/hub\/nav\.js"/.test(html) && /@import url\("\/hub\/look\.css"\)/.test(html) &&
      /<body[^>]*class="[^"]*\bchrome-page\b/.test(html) &&
      !/(^|[\s,}])body\s*\{[^}]*font/.test(style) && !/h1\s*\{[^}]*font-(family|size)/.test(style),
    `explore/${name}: site header, menu, footer and shared type`);
    // A breadcrumb, not a step bar (audit CP-P005): the hub's own markup, its menu named in hub/nav.js's words, its last
    // item the page's own title, and every link a page the build serves.
    const crumbs = (/<nav class="crumbs" aria-label="Breadcrumb">([\s\S]*?)<\/nav>/.exec(html) || [])[1];
    const items = crumbs ? [...crumbs.matchAll(/<li>(?:<a [^>]*>|<span [^>]*>)([^<]*)<\/(?:a|span)><\/li>/g)].map((m) => m[1]) : [];
    const links = crumbs ? [...crumbs.matchAll(/href="\/([^"#]*)/g)].map((m) => m[1] || 'index.html') : [];
    const h1 = (/<h1>([^<]*)<\/h1>/.exec(html) || [])[1];
    ok(crumbs && one(/class="crumbs"/g) && !/<[a-z]+[^>]*class="[^"]*\b(ma-step-bar|step-bar)\b/.test(html) && items[0] === 'Home' &&
      MENU_TITLES.indexOf(items[1]) > -1 && items[items.length - 1] === h1 && links.every((f) => fs.existsSync(path.join(ROOT, f))),
    `explore/${name}: breadcrumb ${items.join(' / ')} (menu from hub/nav.js, ends on the title, links served)`);
  }

  const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html') && !f.startsWith('developer'));
  const missing = [];
  for (const f of pages) {
    const html = fs.readFileSync(path.join(ROOT, f), 'utf8');
    if (forwards(html) || drawsHeader(html)) continue;
    missing.push(f);
  }
  const unexpected = missing.filter((f) => !ALLOWED[f]);
  ok(unexpected.length === 0, `every served root page draws the site header (${pages.length} pages; missing: ${unexpected.join(', ') || 'none'})`);
  const stale = Object.keys(ALLOWED).filter((f) => !missing.includes(f));
  ok(stale.length === 0, `the allow list only names pages that still lack the header (take out: ${stale.join(', ') || 'none'})`);

  // 3. One type scale (Release 3, 6 Dec 2026): classic pages take their heading sizes from the same tokens as the hub
  //    pages: an answer or guide title is 36px (28px on phones), a tool page title 30px (26px), never the old clamps. Where hub/look.css
  //    carries the tokens, both copies must agree.
  const theme = fs.readFileSync(path.join(ROOT, 'css/site-theme.css'), 'utf8');
  const tok = (css) => { const o = {}; const root = (/:root\s*\{([\s\S]*?)\n\}/.exec(css) || ['', css])[1];
    for (const m of root.matchAll(/--(fs-[a-z0-9-]+):\s*([0-9.]+px)/g)) if (!(m[1] in o)) o[m[1]] = m[2]; return o; };
  const want = { 'fs-title': '36px', 'fs-title-tool': '30px', 'fs-figure': '26px', 'fs-h2': '22px', 'fs-h3': '18px', 'fs-body': '16px', 'fs-small': '14px', 'fs-note': '13px' };
  const got = tok(theme);
  ok(Object.keys(want).every((k) => got[k] === want[k]), `site-theme.css type tokens match the scale (${JSON.stringify(got)})`);
  ok(/--h1:\s*var\(--fs-title\)/.test(theme) && /body:is\(\.tool-page, \.member-page\) \{ --h1: var\(--fs-title-tool\); \}/.test(theme) && /--h2:\s*var\(--fs-h2\)/.test(theme) && /--h3:\s*var\(--fs-h3\)/.test(theme),
    'classic h1, h2 and h3 read the shared tokens (title 36px, tool title 30px, h2 22px, h3 18px)');
  ok(/@media \(max-width: 600px\) \{ :root \{ --fs-title: 28px; --fs-title-tool: 26px;/.test(theme), 'phone titles step down to 28px and 26px');
  // Shared parts only (paul, 6 Dec 2026): no page sheet or page <style> sets the title size; tool pages say so with
  // body class="tool-page" (or member-page) and the shared rule in site-theme.css does the rest.
  const pageSheets = fs.readdirSync(path.join(ROOT, 'css/pages')).filter((f) => f.endsWith('.css'));
  const ownTitle = pageSheets.filter((f) => /--h1\s*:|(^|[\s,}])h1\s*\{[^}]*font-size/.test(fs.readFileSync(path.join(ROOT, 'css/pages', f), 'utf8')));
  ok(ownTitle.length === 0, `no page sheet sets its own title size (${ownTitle.join(', ') || 'none'})`);
  const ownTitleHtml = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html') && !ALLOWED[f] && !f.endsWith('-hub.html') && !f.startsWith('developer'))
    .filter((f) => ((fs.readFileSync(path.join(ROOT, f), 'utf8').match(/<style[^>]*>[\s\S]*?<\/style>/g) || []).join('')).match(/[^{}]*\bh1\s*\{[^}]*font-size/));
  ok(ownTitleHtml.length === 0, `no page <style> sets its own title size (${ownTitleHtml.join(', ') || 'none'})`);
  for (const f of ['market-analysis.html', 'deal-calculator.html', 'deal-market-analysis.html', 'for-sale-calculator.html'])
    // A member tool's short free page (since 8 Dec 2026) is not a tool page; the member build checks the full one.
    if (fullHere(f)) ok(/<body[^>]*class="[^"]*\btool-page\b/.test(fullHere(f)), `${f} is marked as a tool page, so it takes the tool title`);
  const resp = fs.readFileSync(path.join(ROOT, 'css/responsive.css'), 'utf8');
  ok(!/--h1:\s*clamp/.test(resp + theme), 'no page title size is set by a clamp outside the scale');
  const look = path.join(ROOT, 'hub/look.css');
  const hub = fs.existsSync(look) ? tok(fs.readFileSync(look, 'utf8')) : {};
  ok(Object.keys(hub).every((k) => !(k in want) || hub[k] === want[k]), `hub/look.css tokens agree where present (${Object.keys(hub).length} found)`);

  // The shared page top sits at one height everywhere (audit 20 Dec 2026: town profiles and /explore/ landings had
  // the breadcrumb 8-16px lower than the hub pages). Profiles load the one type scale; a landing's top padding is
  // the one the shared page top cancels (-1rem on phones, -1.5rem wider, hub/templates.css).
  const placeDir = path.join(ROOT, 'places');
  const profiles = fs.readdirSync(placeDir).filter((f) => f.endsWith('.html'));
  const noScale = profiles.filter((f) => !/<link rel="stylesheet" href="\.\.\/hub\/type-scale\.css">/.test(fs.readFileSync(path.join(placeDir, f), 'utf8')));
  ok(noScale.length === 0, `every places/ page loads hub/type-scale.css (${profiles.length - noScale.length} of ${profiles.length}${noScale.length ? '; missing: ' + noScale.slice(0, 5).join(', ') : ''})`);
  const landSrc = fs.readFileSync(path.join(ROOT, 'scripts/lib/tool-landing-pages.mjs'), 'utf8');
  ok(/main\.landing \{[^}]*padding: 1rem /.test(landSrc) && /@media \(min-width: 768px\) \{ main\.landing \{ padding-top: 1\.5rem; \} \}/.test(landSrc),
    'the /explore/ landings pad their top by what the shared page top cancels (1rem, 1.5rem from 768px)');

  console.log(failed ? `\nPage consistency: ${failed} failed` : '\nPage consistency: PASS');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
