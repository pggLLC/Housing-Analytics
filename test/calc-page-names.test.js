'use strict';
// The two calculator pages, read the way a visitor meets them (scan to zero, part 3b, 6 Dec 2026; paul: "always read the
// folds"). Most of their words are drawn by js/deal-calculator.js after load, so a static scan of the HTML
// (test/retired-names.test.js, test/sentence-case.test.js) cannot see them. This renders each page, opens every fold by
// reading textContent, and checks:
//   1. no retired tool name: "Market Analysis", "Market Study" (CHFA's "Market Study Guide" is allowed) or "Deal Calculator";
//   2. PMA only where the page also writes "primary market area (PMA)";
//   3. every heading (h1-h5, legend, summary, th, caption) in sentence case: after the first word, a capital only for an
//      acronym or a name in PROPER (STANDARD.md, scan rule 4);
//   4. on for-sale-calculator.html the step bar's step 4 is "For-sale deal calculator", the name the menu and the
//      for-sale path give that page (hub/step-bar.js OWN[3]), read from that file rather than typed here.
// Known exceptions (site-consistency STANDARD.md): the funding context card's engine strings
// (js/components/funding-context-card.js) wait for a calculator PR with a Codex ask, so its box is left out. The header
// and its menus are frozen and checked by test/shared-parts.test.js.
// Usage: node test/calc-page-names.test.js
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.geojson': 'application/json' };
const server = http.createServer((req, res) => {
  const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': mime[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res);
}).listen(0, '127.0.0.1');

const PAGES = ['deal-calculator.html?geoid=0828745', 'for-sale-calculator.html?geoid=0828745'];
const EXCEPTIONS = '[data-funding-context-surface]';
const NAME = /\b(Market Analysis|Market Study(?! Guide)|Deal Calculator)\b/g;
// Names and words that keep their capital inside a sentence-case heading.
const PROPER = new Set(['Colorado', 'Transit', 'Zone', 'Treasury', 'Prop', 'Round', 'Two', 'Novogradac', 'Denver', 'Front', 'Range']);
// Names that keep their capitals only together: the Housing Outcome Score is a model's name (CLAUDE.md: model
// identities are kept), Fair Market Rent is HUD's program, and a source's own document title stays as published (read
// from the data file that cites it, so it agrees with the source).
const SOURCE_TITLES = [JSON.parse(fs.readFileSync(path.join(ROOT, 'data/chfa-income-rent-limits-2026.json'), 'utf8')).meta.source]
  .map((t) => t.replace(/^CHFA\s*—\s*/, ''));
const NAMES = ['Housing Outcome Score', 'Fair Market Rents', 'Fair Market Rent'].concat(SOURCE_TITLES);
const OWN4 = (fs.readFileSync(path.join(ROOT, 'hub/step-bar.js'), 'utf8').match(/^\s*3: \['([^']+)'/m) || [])[1];

let failed = 0, n = 0;
const ok = (cond, msg) => { n++; console.log((cond ? '  ✓ ' : '  ✗ ') + msg); if (!cond) failed++; };
// A heading is in sentence case when no word after the first starts with a capital, apart from acronyms and PROPER.
// A colon, a middle dot, a dash or a fold mark starts a new phrase, whose first word may take a capital.
function sentenceCase(text) {
  let t = text;
  NAMES.forEach((name) => { t = t.split(name).join('name'); });
  return t.split(/[:·—–▸|]|[.?!]\s/).flatMap((phrase) => phrase.replace(/[()“”"'’,/]+/g, ' ').split(/\s+/).filter((w) => /[A-Za-z]/.test(w)).slice(1))
    .filter((w) => /^[A-Z][a-z]/.test(w) && !PROPER.has(w.split('-')[0]));
}

(async () => {
  // The same browser lookup as test/shared-parts.test.js: the CI runner has puppeteer's Chrome, not Playwright's own.
  const bundled = chromium.executablePath();
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || (fs.existsSync(bundled) ? bundled : fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : await require('puppeteer').executablePath());
  const browser = await chromium.launch({ headless: true, executablePath, args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  for (const url of PAGES) {
    const file = url.split('?')[0];
    console.log('\n' + file);
    await page.goto('http://127.0.0.1:' + server.address().port + '/' + url, { waitUntil: 'load' });
    await page.waitForTimeout(2500);
    const got = await page.evaluate((exceptions) => {
      const body = document.body.cloneNode(true);
      body.querySelectorAll('script,style,noscript,template,header.site-header,' + exceptions).forEach((e) => e.remove());
      const text = body.textContent.replace(/\s+/g, ' ');
      // A heading's words as a reader meets them: its text and inline elements, without what is hidden, what is set
      // smaller than the heading (help and source notes), or block content a fold carries under its first line.
      const own = (el) => {
        const size = parseFloat(getComputedStyle(el).fontSize);
        const out = [];
        let stop = false;
        // A line break ends the heading's first line; what follows is a note under it.
        const walk = (node) => node.childNodes.forEach((c) => {
          if (stop) return;
          if (c.nodeType === 3) { out.push(c.textContent); return; }
          if (c.nodeName === 'BR') { stop = true; return; }
          if (c.nodeType !== 1 || c.matches('[role="tooltip"], button, sup, small, .provenance, .sr-only, .visually-hidden')) return;
          const st = getComputedStyle(c);
          if (c.hidden || st.display === 'none' || /^(block|flex|grid|list-item|table)$/.test(st.display) || parseFloat(st.fontSize) < size - 0.5) return;
          walk(c);
        });
        walk(el);
        return out.join('').replace(/\s+/g, ' ').trim();
      };
      const skip = (el) => el.closest('header.site-header, ' + exceptions);
      const heads = [...document.querySelectorAll('main h1, main h2, main h3, main h4, main h5, main legend, main summary, main th, main caption')]
        .filter((el) => !skip(el)).map(own).filter((t) => /[A-Za-z]/.test(t));
      // The check reads the page's own structures: a title made of mode spans, and a word wrapped in a span.
      const probe = (html) => { const d = document.createElement('div'); d.innerHTML = html; document.querySelector('main').appendChild(d); const t = own(d.firstElementChild); d.remove(); return t; };
      const probes = [probe('<h2><span data-dc-mode="rental">LIHTC Feasibility Calculator</span></h2>'), probe('<legend>Debt <span>Sizing</span></legend>')];
      const cur = document.querySelector('nav.step-path ol > li.sp-current .sp-name') || document.querySelector('nav.step-path ol > li.sp-current');
      return { text, heads, probes, step: cur ? cur.textContent.replace(/\s+/g, ' ').trim() : '' };
    }, EXCEPTIONS);
    const names = [...new Set(got.text.match(NAME) || [])];
    ok(names.length === 0, 'no retired tool name' + (names.length ? ': ' + names.join(', ') : ''));
    ok(!/\bPMA\b/.test(got.text) || /primary market area \(PMA\)/i.test(got.text), 'PMA only where "primary market area (PMA)" is written out');
    ok(got.probes.every((t) => sentenceCase(t).length > 0), 'Title Case inside a heading\'s spans is caught: ' + got.probes.join(' | '));
    const off = got.heads.map((h) => [h, sentenceCase(h)]).filter(([, w]) => w.length);
    ok(got.heads.length > 20 && off.length === 0, got.heads.length + ' headings, all in sentence case' + (off.length ? ': ' + off.map(([h, w]) => '"' + h + '" (' + w.join(' ') + ')').join('; ') : ''));
    if (file === 'for-sale-calculator.html') ok(!!OWN4 && got.step.indexOf(OWN4) > -1, 'step 4 in the bar is "' + OWN4 + '" (got "' + got.step + '")');
  }
  // The checks bite: a Title Case heading, a retired name and the model's name are told apart.
  ok(sentenceCase('Debt Sizing').length === 1 && sentenceCase('Debt sizing (Colorado DOH layout)').length === 0 && sentenceCase('Housing Outcome Score').length === 0 && sentenceCase('Data quality: All sources current').length === 0 && sentenceCase('Eligible Soft-Funding sources').length === 1, 'the sentence-case rule catches Title Case and keeps names');
  ok(('Use Market Analysis schedule'.match(NAME) || []).length === 1 && ('CHFA Market Study Guide'.match(NAME) || []).length === 0, 'the name rule catches a retired name and allows CHFA\'s guide');
  await browser.close(); server.close();
  if (failed) { console.error('\ncalc-page-names: FAIL (' + failed + ' of ' + n + ')'); process.exit(1); }
  console.log('\ncalc-page-names: PASS (' + n + ')');
})().catch((e) => { console.error(e); process.exit(1); });
