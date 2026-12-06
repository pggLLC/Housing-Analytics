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

  console.log(failed ? `\nPage consistency: ${failed} failed` : '\nPage consistency: PASS');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
