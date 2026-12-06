#!/usr/bin/env node
// Builds deal-market-analysis.html: the full Market Analysis in the new format, from market-analysis.html.
//
// The tool itself is not copied or rewritten. This script reads market-analysis.html, the page the tool is
// maintained on, and writes the same body (every control, table, chart, map, download and script, in the same
// order) inside the new pages' header, menu, footer and look. So a figure on the new page comes from the same
// code, fed the same inputs, as the figure on the old page, and a fix to the old page reaches the new one the
// next time this runs. test/market-analysis-hub-page.test.mjs fails when the written page is out of date.
//
//   node scripts/build-market-analysis-hub.mjs          write deal-market-analysis.html
//   node scripts/build-market-analysis-hub.mjs --check  exit 1 when the page on disk differs from a fresh build
//
// What changes, and nothing else:
//   1. the head: title, description, canonical address, the new pages' fonts, palette and sheets, one bridging sheet
//   2. the header and footer: the new pages' own (hub/page-chrome.js and hub/nav.js draw the five menus)
//   3. js/navigation.js, js/dark-mode-toggle.js and js/mobile-menu.js are not loaded (the new header does their
//      jobs); js/glossary.js, which navigation.js used to load, is loaded the same way at the same moment
//   4. a trail back to Build a deal above the heading
//   5. a row above the page with the place being worked on and the saved projects: the old header's pill and its
//      list of recent projects (js/components/ma-place-row.js fills it)
//   6. (retired 24 Nov 2026: the page no longer draws a copy of the Deal Calculator; it links to
//      deal-calculator.html, which now carries "Continue in Financials", js/components/calc-financials-link.js)
//   7. the step bar is the new pages' own (hub/step-bar.js, drawn by js/components/ma-step-bar.js), the same
//      bar in the same place as on every other step, where the old page has its own (paul, 15 Nov: the bar looked
//      and sat differently here, and its Scenarios step led to a page without one)
//   8. a site sent from Market check (?site=lat,lon&sl=) is typed into the page's own address box as "lat, lon"
//      and found there, as a person pasting coordinates would (js/components/ma-site-link.js)
//   9. the report's row of section links gets three stops inside the market-area tool (site score, supply,
//      capture), keeps the #pma= address when a link is used, and marks the section on screen
//      (js/components/ma-section-nav.js; paul, 18 Nov 2026). Navigation only.
// The body and every script of the tool are carried as they are.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = 'market-analysis.html';
const TARGET = 'deal-market-analysis.html';

// The new pages' sheets a page outside the hubs needs for the header, menu, footer and base type (as the place profiles load them).
const HUB_SHEETS = ['shell.css', 'visual-pass.css', 'templates.css', 'look.css', 'type-scale.css'];
const DROPPED_SCRIPTS = ['js/navigation.js', 'js/dark-mode-toggle.js', 'js/mobile-menu.js'];

// js/navigation.js did three things for this page besides drawing the header: it added js/glossary.js to the end
// of the body at the moment it ran, it announced 'nav:rendered' (the Watchlist listens for it), and it gave the page
// the site's favicon. An inline module runs in the same turn a deferred script would, so the glossary starts and
// the announcement goes out at the same moment as on the old page; the favicon is a link in the head, as on the hubs.
const GLOSSARY = '  <script type="module">/* The glossary and the header announcement, as js/navigation.js did them. */\n' +
  '  if (!document.getElementById(\'glossary-script\')) { const gs = document.createElement(\'script\'); gs.id = \'glossary-script\'; gs.src = \'js/glossary.js\'; document.body.appendChild(gs); }\n' +
  '  document.dispatchEvent(new CustomEvent(\'nav:rendered\'));</script>\n';

function must(cond, what) { if (!cond) throw new Error('build-market-analysis-hub: ' + SOURCE + ' ' + what); }

// The new pages' header and footer, word for word as scripts/build-port.js writes them on a hub page.
function chromeFrom(hubPage) {
  const header = /<header class="site-header">[\s\S]*?<\/header>/.exec(hubPage);
  const footer = /<footer class="site-footer">[\s\S]*?<\/footer>/.exec(hubPage);
  if (!header || !footer) throw new Error('build-market-analysis-hub: deal-hub.html no longer carries the header and footer the way this reads them');
  return { header: header[0], footer: footer[0] };
}

// The new pages write their small print (menu headings, footer lines, the trail) in the palette's --muted. The tool's
// own theme uses that same name for its secondary text, and on this page it has to keep doing so. So the header,
// footer and trail get the palette's own value back, read from hub/palette.css when the page is built: light, and
// dark both ways the palette switches (the system setting, and the site's own toggle).
function chromeMuted(palette) {
  const cut = palette.indexOf('@media screen and (prefers-color-scheme: dark)');
  const light = /--muted:\s*([^;]+);/.exec(palette.slice(0, cut));
  const dark = [...palette.slice(cut).matchAll(/--muted:\s*([^;]+);/g)].map(m => m[1].trim());
  if (cut < 0 || !light || dark.length !== 2 || dark[0] !== dark[1]) throw new Error('build-market-analysis-hub: hub/palette.css no longer sets --muted once for light and twice, alike, for dark');
  const where = ':is(.skip-link, .site-header, .site-footer, .crumbs, .ma-step-bar, .ma-page-head)';
  return '  <style>/* The header, footer, trail, step bar and page head keep the new pages\' small-print colour (hub/palette.css, read at build). */\n' +
    '  ' + where + ' { --muted: ' + light[1].trim() + '; }\n' +
    '  @media screen and (prefers-color-scheme: dark) { :root:not(.light-mode) ' + where + ' { --muted: ' + dark[0] + '; } }\n' +
    '  @media screen { :root.dark-mode ' + where + ' { --muted: ' + dark[0] + '; } }</style>\n';
}

export function build(src, hubPage, palette) {
  const chrome = chromeFrom(hubPage);
  let out = src;
  const swap = (re, to, what) => { must(re.test(out), 'no longer has ' + what); out = out.replace(re, to); };

  // 1. Head.
  swap(/<title>[^<]*<\/title>/, '<title>Full market study · COHO Analytics</title>', 'a title');
  must(!/rel="canonical"/.test(out), 'now names a canonical address; decide which page owns it');
  swap(/(<meta name="description"[^>]*>)/, '$1\n  <link rel="canonical" href="https://cohoanalytics.com/' + TARGET + '">\n  <link rel="icon" href="favicon.svg" type="image/svg+xml">', 'a description');
  must(!/<link rel="icon"/.test(src), 'now declares its own favicon; drop the one this adds');
  swap(/<head>/, '<head>\n  <!-- Built from ' + SOURCE + ' by scripts/build-market-analysis-hub.mjs. Do not edit by hand: change ' + SOURCE + ' or the script, then run it. -->\n' +
    '  <script>/* Light or dark, before the page paints (the site\'s own key and classes). */\n' +
    '  try { var s = localStorage.getItem(\'coho-analytics-scheme\'); if (s === \'dark\' || s === \'light\') document.documentElement.classList.add(s + \'-mode\'); } catch (e) {}</script>', 'a head');
  // The new look goes after the page's own sheets, so it wins where both speak.
  const lastSheet = out.lastIndexOf('<link rel="stylesheet"', out.indexOf('</head>'));
  must(lastSheet > 0, 'no longer lists stylesheets in its head');
  const lineEnd = out.indexOf('\n', lastSheet);
  out = out.slice(0, lineEnd + 1) +
    '  <link rel="stylesheet" href="hub/palette.css">\n' +
    '  <link rel="preconnect" href="https://fonts.googleapis.com">\n' +
    '  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n' +
    '  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600;9..144,700&display=swap">\n' +
    // The new pages' sheets go in a cascade layer. A layered rule gives way to every unlayered one, so the tool's own
    // sheets keep deciding the tool's layout however the new pages' sheets change later, and
    // css/pages/market-analysis-hub.css hands the header, menu and footer back to this layer alone.
    '  <style>' + HUB_SHEETS.map(f => '@import url("hub/' + f + '") layer(hub);').join(' ') + '</style>\n' +
    '  <link rel="stylesheet" href="css/pages/market-analysis-hub.css">\n' +
    chromeMuted(palette) +
    out.slice(lineEnd + 1);

  // 2. Header and footer.
  swap(/<header class="site-header">[\s\S]*?<\/header>/, chrome.header, 'the header navigation.js fills');
  swap(/<footer id="site-footer"><\/footer>/, chrome.footer, 'the footer navigation.js fills');
  // The source page is already marked tool-page (shared title size, Release 3); keep one class attribute.
  swap(/<body([^>]*?)(?: class="tool-page")?>/, '<body$1 data-menu="deal" class="tool-page">', 'a body');

  // 3. Scripts the new header replaces.
  DROPPED_SCRIPTS.forEach(f => {
    const tag = '<script defer src="' + f + '"></script>\n';
    const at = out.indexOf(tag);
    must(at > -1 && out.indexOf(tag, at + 1) === -1, 'no longer loads ' + f + ' once, deferred');
    const lineStart = out.lastIndexOf('\n', at) + 1;
    must(out.slice(lineStart, at).trim() === '', 'no longer has ' + f + ' on a line of its own');
    out = out.slice(0, lineStart) + (f === 'js/navigation.js' ? GLOSSARY : '') + out.slice(at + tag.length);
  });
  // 5. The old header's place pill and its list of saved projects, as a row above <main>. Outside <main>, so the
  //    body stays the old page's body, control for control.
  swap(/([ \t]*)<main id="main-content">\n/, '$1<div id="maPlaceRow" class="ma-place-row" role="region" aria-label="Place and saved projects" hidden></div>\n$1<main id="main-content">\n', 'a main');
  // 8. A site Market check sends: typed into the page's own address box once the data has loaded. Deferred, last of
  //    the page's own scripts, before the new header's.
  swap(/<\/body>/, '<script defer src="js/components/ma-site-link.js"></script>\n</body>', 'a closing body tag');
  swap(/<\/body>/, '<script src="js/components/ma-place-row.js"></script>\n<script src="hub/lab-config.js"></script>\n<script src="hub/page-chrome.js"></script>\n<script src="hub/nav.js"></script>\n</body>', 'a closing body tag');
  // 7. The step bar: the old page's bar (a block above <main> that js/components/workflow-progress.js ticks)
  //    gives way to an empty block in the same place, which js/components/ma-step-bar.js fills with the new pages'
  //    bar (hub/step-bar.js). Its refreshSteps call in the tool's own script finds no old bar and does nothing.
  swap(/[ \t]*<!-- Workflow progress bar[^\n]*-->\n[ \t]*<div class="wf-progress-wrap" id="maWorkflowProgress">\n[\s\S]*?\n  <\/div>\n/,
    '  <!-- The step bar, as on every other step: js/components/ma-step-bar.js draws it (hub/step-bar.js). -->\n  <div id="maStepBar" class="ma-step-bar"></div>\n', 'the step bar above <main>');
  swap(/<\/body>/, '<script src="hub/step-bar.js"></script>\n<script src="js/components/ma-step-bar.js"></script>\n</body>', 'a closing body tag');
  // 9. The section row's extra stops and address-keeping jumps, after the step bar has measured the header.
  swap(/<\/body>/, '<script src="js/components/ma-section-nav.js"></script>\n</body>', 'a closing body tag');

  // 4. The page head, as on the Rental market check and every other tool page (paul, 6 Dec 2026: the top of this page
  //    did not match the other steps). The trail, the kind of page, the title and the start line move out of <main>
  //    into the new pages' head (hub/templates.css .page-head: the tinted band under the step bar). What stays in
  //    <main> is the old page's body, control for control, less those three lines. The page's help ("How to use this
  //    page", js/help-modal.js) is a text button on the start line, not a "?" circle on the title.
  // A step page: the step bar is its one strip, so the head has no breadcrumb (one page top, 6 Dec 2026).
  const hero = /\n {6}<span class="kicker">[^<]*<\/span>\n {6}<h1>([\s\S]*?)<\/h1>\n {6}<p class="ma-start-line">([\s\S]*?)<\/p>(?=\n)/;
  const parts = hero.exec(out);
  must(parts, 'no longer has the heading block (kicker, title, start line) at the top of .ma-hero');
  out = out.replace(hero, '');
  const head = '  <header class="page-head page-tool page-step ma-page-head" data-template="tool">\n' +
    '    <p class="page-kind">Tool</p>\n' +
    '    <h1>' + parts[1] + '</h1>\n' +
    '    <p class="page-answer">' + parts[2] + ' <button type="button" class="ma-help-link" data-ma-help>How to use this page</button></p>\n' +
    '  </header>\n';
  swap(/([ \t]*)<main id="main-content">\n/, head + '$1<main id="main-content">\n', 'a main');
  // One step indicator per page (UX re-test, 6 Dec 2026): the step bar. The old "Step 3 of 5 · Go on to …" box goes.
  swap(/[ \t]*<script defer src="js\/components\/workflow-next-action\.js"><\/script>\n/, '', 'the step box script');

  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const fresh = build(fs.readFileSync(path.join(root, SOURCE), 'utf8'), fs.readFileSync(path.join(root, 'deal-hub.html'), 'utf8'), fs.readFileSync(path.join(root, 'hub/palette.css'), 'utf8'));
  const file = path.join(root, TARGET);
  if (process.argv.includes('--check')) {
    const same = fs.existsSync(file) && fs.readFileSync(file, 'utf8') === fresh;
    console.log(TARGET + (same ? ': up to date' : ': OUT OF DATE, run node scripts/build-market-analysis-hub.mjs'));
    process.exit(same ? 0 : 1);
  }
  fs.writeFileSync(file, fresh);
  console.log('wrote ' + TARGET + ' (' + fresh.length + ' characters) from ' + SOURCE);
}
