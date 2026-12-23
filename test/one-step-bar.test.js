'use strict';
// One step bar, the shared one, on every page (paul, 23 Dec 2026: "some of the old menus appear", then "how are we
// still getting this after over 3400 QAs?"). The old workflow-progress rail drew only when a visitor had chosen a
// product (homes for sale, or rental and for sale), and every page check loads pages with nothing chosen, so no check
// ever saw it. This one renders every top-level page and the hub step routes three times: with no product chosen,
// with "for-sale" and with "mixed" (localStorage coho:guided-product, as js/components/workflow-progress.js reads it),
// and fails a view that shows any of:
//   1. the old rail (.wf-progress-wrap, .workflow-progress) or its "Also for homes for sale" line (.wf-companions);
//   2. more than one shared step bar (.step-path);
//   3. a step bar and a breadcrumb together (STANDARD.md: step pages show the step bar only), counting a page's own
//      breadcrumb line ("A / B" links);
//   4. an "Also for homes for sale" line anywhere outside the shared bar.
// The member site runs this same file over its own pages (coho-backend member/test/one-step-bar.test.mjs).
// Usage: node test/one-step-bar.test.js            (PAGES=a.html,b.html to check some pages only)
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require('playwright');
const ROOT = process.env.ONE_STEP_BAR_ROOT || path.join(__dirname, '..');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.geojson': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const server = http.createServer((req, res) => {
  const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': mime[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res);
}).listen(0, '127.0.0.1');

const PLACE = '0828745';
// Every top-level page but a forwarding stub, each with a place in its address (most step pages draw their bar for one).
const FILES = fs.readdirSync(ROOT).filter((f) => /\.html$/.test(f) && !/http-equiv=["']?refresh/i.test(fs.readFileSync(path.join(ROOT, f), 'utf8').slice(0, 4000)));
// The step routes the hub pages draw (hub/step-bar.js PATH and OWN), with a place.
const ROUTES = ['places-hub.html#/places', 'opportunities-hub.html#/finder', 'places-hub.html#/place/' + PLACE, 'places-hub.html#/places/scenario?g=' + PLACE,
  'deal-hub.html#/market?g=' + PLACE, 'deal-hub.html#/for-sale?g=' + PLACE, 'deal-hub.html#/deal-calculator?g=' + PLACE,
  'deal-hub.html#/sale-deal?g=' + PLACE, 'deal-hub.html#/recommendation?g=' + PLACE].filter((r) => fs.existsSync(path.join(ROOT, r.split('#')[0])));
const ONLY = (process.env.PAGES || '').split(',').filter(Boolean);
const VIEWS = (ONLY.length ? ONLY : FILES.map((f) => f + '?geoid=' + PLACE).concat(ROUTES));
const PRODUCTS = ['', 'for-sale', 'mixed'];

// Read in the page: what of the four the view shows.
function inspect() {
  const vis = (e) => { if (!e) return false; const s = getComputedStyle(e), b = e.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && b.width > 0 && b.height > 0; };
  const all = (sel) => [...document.querySelectorAll(sel)].filter(vis);
  const bars = all('.step-path').filter((e) => !e.parentElement.closest('.step-path'));
  const crumbs = all('nav[aria-label="Breadcrumb" i], .crumbs, .breadcrumb, .breadcrumbs').filter((e) => !e.closest('.step-path, .site-header, .site-footer'));
  // A page's own breadcrumb: a short line of two or more links joined by slashes.
  const hand = all('p').filter((p) => !p.closest('.step-path, .site-header, .site-footer') && p.querySelectorAll('a').length >= 2 && p.textContent.length < 90 &&
    [...p.childNodes].every((n) => (n.nodeType === 1 && n.tagName === 'A') || (n.nodeType === 3 && /^\s*\/?\s*$/.test(n.textContent))) && /\//.test(p.textContent));
  const also = all('p, div, span, li').filter((e) => !e.closest('.step-path') && e.children.length < 12 && /^\s*(Also for homes for sale|For the for-sale homes, also)\b/.test(e.textContent));
  const out = [];
  if (all('.wf-progress-wrap, .workflow-progress').length) out.push('draws the old step bar');
  if (all('.wf-companions').length) out.push('draws the old rail\u2019s "Also for homes for sale" line');
  if (bars.length > 1) out.push('draws ' + bars.length + ' step bars');
  if ((bars.length || all('.wf-progress-wrap, .workflow-progress').length) && (crumbs.length || hand.length)) out.push('shows a breadcrumb beside the step bar' + (hand.length ? ' ("' + hand[0].textContent.trim() + '")' : ''));
  if (also.length) out.push('shows an "Also for homes for sale" line outside the shared step bar');
  return out;
}

let failed = 0, n = 0;
(async () => {
  // The same browser lookup as test/shared-parts.test.js: the CI runner has puppeteer's Chrome, not Playwright's own.
  const bundled = chromium.executablePath();
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || (fs.existsSync(bundled) ? bundled : fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : await require('puppeteer').executablePath());
  const browser = await chromium.launch({ headless: true, executablePath, args: ['--no-sandbox'] });
  const jobs = [];
  // Both widths: a phone style can show a rail or a breadcrumb that the desktop hides.
  const WIDTHS = [[390, 844], [1280, 900]];
  VIEWS.forEach((v) => PRODUCTS.forEach((p) => WIDTHS.forEach((w) => jobs.push([v, p, w]))));
  const bad = [];
  let next = 0;
  async function worker() {
    for (;;) {
      const job = jobs[next++];
      if (!job) return;
      const [view, product, [w, h]] = job;
      const ctx = await browser.newContext({ viewport: { width: w, height: h } });
      // The local member gate (the member site sits behind Cloudflare Access); the product the visitor chose.
      await ctx.addInitScript((p) => { try { sessionStorage.setItem('ib-auth-v1', JSON.stringify({ ts: Date.now() })); if (p) localStorage.setItem('coho:guided-product', p); } catch (e) { /* blocked */ } }, product);
      const page = await ctx.newPage();
      // Nothing from outside: a page's own look does not depend on it, and the check must not wait on the network.
      await page.route('**/*', (r) => (/^http:\/\/127\.0\.0\.1:/.test(r.request().url()) ? r.continue() : r.abort()));
      try {
        await page.goto('http://127.0.0.1:' + server.address().port + '/' + view, { waitUntil: 'load', timeout: 45000 });
        await page.waitForTimeout(2500);
        const found = await page.evaluate(inspect);
        n++;
        if (found.length) bad.push(view + ' [' + (product || 'no product') + ', ' + w + 'px]: ' + found.join('; '));
      } catch (e) {
        n++; bad.push(view + ' [' + (product || 'no product') + ', ' + w + 'px]: did not load (' + e.message.split('\n')[0] + ')');
      }
      await ctx.close();
    }
  }
  await Promise.all([1, 2, 3, 4, 5, 6].map(worker));
  await browser.close();
  server.close();
  bad.sort().forEach((b) => console.log('  \u2717 ' + b));
  failed = bad.length;
  const pages = new Set(bad.map((b) => b.split(' [')[0])).size;
  console.log('\none step bar: ' + (failed ? 'FAIL' : 'PASS') + ' (' + n + ' views, ' + VIEWS.length + ' pages x ' + PRODUCTS.length + ' product choices x 2 widths; ' +
    (failed ? failed + ' views on ' + pages + ' pages fail)' : 'all pass)'));
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
