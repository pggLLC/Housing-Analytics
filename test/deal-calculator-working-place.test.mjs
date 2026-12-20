// The full Deal Calculator keeps the project's place (a town) as the working place while it uses the town's county
// for rent and income limits (independent QA F1, 6 Dec 2026: the hub said "Working on: Fruita"; the full pro forma it
// opened said "Working on: Mesa County", and its HNA, Market and Recommendation links carried the county). Only a
// county someone picks by hand that the place is not in becomes the working place.
//
// Cases (QA F1 acceptance): direct town address, the hub's "Open the full pro forma" link (Fruita and Bayfield),
// slow place list, an old saved county, a shared county deal, reload and back, and a deliberate county change, plus
// the bottom Next link after a keyboard county change (Codex re-check, 7 Dec 2026).
// Run: node test/deal-calculator-working-place.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'http://example.org';
let checks = 0;
const fails = [];
const ok = (cond, msg) => { checks++; if (!cond) fails.push(msg); };
const mime = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json', '.geojson': 'application/json' };

// As test/deal-calculator-shell.test.mjs: Playwright's own browser, else Puppeteer's (CI), else this machine's.
const bundled = chromium.executablePath();
const fromPuppeteer = fs.existsSync(bundled) ? null : await (await import('puppeteer')).default.executablePath();
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || (fs.existsSync(bundled) ? bundled
  : fromPuppeteer && fs.existsSync(fromPuppeteer) ? fromPuppeteer : '/opt/pw-browsers/chromium');
const browser = await chromium.launch({ headless: true, executablePath, args: ['--no-sandbox'] });

const FRUITA = '0828745', MESA = '08077', BAYFIELD = '0805265', LA_PLATA = '08067', BOULDER = '08013';
// The hub's link (hub/deal-quick.js fullTool): the town in the address and in the deal, with its county as an input.
const hubLink = (town, county) => `deal-calculator.html?geoid=${town}#v=1&county-select=${county}&units=40&tdc=15000000&geoid=${town}&from=quick`;

async function open(ctx, { slowPlaces = 0 } = {}) {
  const tab = await ctx.newPage();
  tab.errors = [];
  tab.on('pageerror', (e) => tab.errors.push(String(e)));
  await tab.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== ORIGIN) return route.abort();
    const f = path.resolve(ROOT, decodeURIComponent(u.pathname.slice(1)));
    if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return route.fulfill({ status: 404, body: '' });
    if (slowPlaces && u.pathname.endsWith('/data/hna/geo-config.json')) await new Promise((r) => setTimeout(r, slowPlaces));
    return route.fulfill({ body: fs.readFileSync(f), contentType: mime[path.extname(f)] || 'application/octet-stream' });
  });
  return tab;
}
// What the page says about its place: the bar's "Working on" line, its step links, the county field, the kept place.
const state = (tab) => tab.evaluate(() => {
  const bar = document.getElementById('dcStepBar');
  const kept = (() => { try { return JSON.parse(localStorage.getItem('coho-lab-working') || 'null'); } catch (e) { return null; } })();
  const hrefs = [...bar.querySelectorAll('a')].map((a) => a.getAttribute('href') || '');
  const g = (re) => { const h = hrefs.find((x) => re.test(x)); const m = h && h.match(/(?:geoid=|g=|place\/)(\d{5,7})/); return m ? m[1] : ''; };
  return {
    bar: (bar.textContent || '').replace(/\s+/g, ' '),
    hna: g(/places-hub\.html#\/place\//), market: g(/deal-market-analysis|#\/market/), rec: g(/#\/recommendation/),
    // The bottom "Next: Step 5" link (js/components/next-action-cta.js) follows the bar too (Codex re-check, 7 Dec 2026).
    cta: (() => { const a = document.querySelector('.naca-next'); const m = a && (a.getAttribute('href') || '').match(/(?:geoid=|g=|fips=)(\d{5,7})/); return m ? m[1] : ''; })(),
    county: (document.getElementById('dc-county-select') || {}).value || '',
    kept: kept && kept.geoid, keptLabel: kept && kept.label,
  };
});
async function settle(tab) {
  await tab.waitForFunction(() => { const s = document.getElementById('dc-county-select'); return s && s.options.length > 5; }, null, { timeout: 60000 });
  await tab.waitForTimeout(2500);
}
function expectPlace(s, where, geoid, name, county) {
  ok(new RegExp('Working on:?\\s*' + name).test(s.bar) && !/Working on:?\s*\w+ County/.test(s.bar.replace(new RegExp('Working on:?\\s*' + name, 'g'), '')), `${where}: bar says "${s.bar.slice(0, 120)}", not ${name}`);
  ok(s.hna === geoid && s.market === geoid && s.rec === geoid, `${where}: step links carry HNA ${s.hna}, Market ${s.market}, Recommendation ${s.rec}, not ${geoid}`);
  ok(s.kept === geoid, `${where}: kept place is ${s.kept}, not ${geoid}`);
  ok(s.cta === geoid, `${where}: the bottom Next link carries ${s.cta}, not ${geoid}`);
  if (county) ok(s.county === county, `${where}: rent county is ${s.county}, not ${county}`);
}

try {
  // 1. A town's address in a clean browser.
  for (const [town, name, county] of [[FRUITA, 'Fruita', MESA], [BAYFIELD, 'Bayfield', LA_PLATA]]) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const tab = await open(ctx);
    await tab.goto(`${ORIGIN}/deal-calculator.html?geoid=${town}`, { waitUntil: 'load' });
    await settle(tab);
    expectPlace(await state(tab), `direct ?geoid=${town}`, town, name, county);
    // The banner under the bar is about the limits only: no second "Analyzing <county>" place line, no second Change.
    const b = await tab.evaluate(() => { const e = document.getElementById('dcJurisdictionBanner'); const c = e && e.querySelector('.hna-jurisdiction-banner__change'); return { on: !!(e && e.getClientRects().length), text: e ? e.innerText.replace(/\s+/g, ' ') : '', change: !!(c && c.getClientRects().length) }; });
    const countyName = await tab.$eval('#dc-county-select', (s) => s.options[s.selectedIndex].textContent.split(' — ')[0].trim());
    ok(b.on && /Rent and income limits/.test(b.text) && b.text.includes(countyName) && b.text.includes(name) && !/^\s*Analyzing/.test(b.text), `direct ${name}: banner reads "${b.text.slice(0, 160)}" (on ${b.on}, county ${countyName})`);
    ok(!b.change, `direct ${name}: the banner shows a second Change`);
    ok(!tab.errors.length, `direct ${name}: page errors ${tab.errors.slice(0, 2).join(' | ')}`);
    await ctx.close();
  }

  // 2. The hub's link, in a clean browser and with the hub's kept town (same site, so the same storage).
  for (const [town, name, county] of [[FRUITA, 'Fruita', MESA], [BAYFIELD, 'Bayfield', LA_PLATA]]) {
    for (const keptFirst of [false, true]) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } });
      if (keptFirst) await ctx.addInitScript(([g, l]) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('coho-lab-working', JSON.stringify({ geoid: g, label: l, at: Date.now() })); } }, [town, name]);
      const tab = await open(ctx);
      await tab.goto(`${ORIGIN}/${hubLink(town, county)}`, { waitUntil: 'load' });
      await settle(tab);
      const where = `hub link ${name}${keptFirst ? ' (kept from hub)' : ' (clean)'}`;
      expectPlace(await state(tab), where, town, name, county);
      // 6. Reload and back keep it.
      await tab.reload({ waitUntil: 'load' });
      await settle(tab);
      expectPlace(await state(tab), where + ' after reload', town, name, county);
      await tab.goto(`${ORIGIN}/deal-reference.html`, { waitUntil: 'load' });
      await tab.goBack({ waitUntil: 'load' });
      await settle(tab);
      expectPlace(await state(tab), where + ' after back', town, name, county);
      // The link it would share names the town and its county.
      const share = await tab.evaluate(() => { try { return String(window.__DealCalcShare && window.__DealCalcShare.serialize ? window.__DealCalcShare.serialize() : ''); } catch (e) { return ''; } });
      if (share) ok(share.includes('geoid=' + town) && share.includes('county-select=' + county), `${where}: share link ${share.slice(0, 80)} lost the town or county`);
      // The PDF report names the town as the place and the county as the limits' area (Codex on HA #3272).
      const pdf = await tab.evaluate(async () => {
        let got = null;
        window.jspdf = window.jspdf || { jsPDF: function () {} };
        window.html2canvas = window.html2canvas || function () {};
        window.DealReportPdf = Object.assign({}, window.DealReportPdf, {
          build: async (_j, opts) => { got = { place: opts.place, subtitle: opts.subtitle }; return { pdf: { save() {}, setProperties() {} } }; },
          finish() {},
        });
        try { await window.__DealCalcShare.exportPdf('x.pdf'); } catch (e) { /* captured above */ }
        return got;
      });
      ok(pdf && pdf.place.startsWith(name + ', ') && /County/.test(pdf.place) && pdf.subtitle.startsWith(name + ' (rent and income limits: '), `${where}: PDF place "${pdf && pdf.place}" / subtitle "${pdf && pdf.subtitle && pdf.subtitle.slice(0, 80)}"`);
      await ctx.close();
    }
  }

  // 3. A slow place list: the bar never names the county while it waits.
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const tab = await open(ctx, { slowPlaces: 5000 });
    const seen = new Set();
    await tab.goto(`${ORIGIN}/${hubLink(FRUITA, MESA)}`, { waitUntil: 'domcontentloaded' });
    for (let i = 0; i < 40; i++) {
      const t = await tab.evaluate(() => (document.getElementById('dcStepBar') || {}).textContent || '').catch(() => '');
      const m = t.replace(/\s+/g, ' ').match(/Working on:?\s*([A-Z][\w ]+?)\s*·/);
      if (m) seen.add(m[1]);
      await tab.waitForTimeout(200);
    }
    await settle(tab);
    ok(![...seen].some((x) => /County/.test(x)), `slow place list: the bar named ${[...seen].join(', ')} while waiting`);
    expectPlace(await state(tab), 'slow place list', FRUITA, 'Fruita', MESA);
    await ctx.close();
  }

  // 4. An old saved county (the old pages' SiteState) with the town kept from the other steps: the town stays.
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('coho_state_county', JSON.stringify({ fips: '08041', name: 'El Paso County' })); localStorage.setItem('coho-lab-working', JSON.stringify({ geoid: '0828745', label: 'Fruita', at: Date.now() })); } });
    const tab = await open(ctx);
    await tab.goto(`${ORIGIN}/deal-calculator.html`, { waitUntil: 'load' });
    await settle(tab);
    const s = await state(tab);
    expectPlace(s, 'old saved El Paso County, kept Fruita', FRUITA, 'Fruita', MESA);
    // And with only the old county and no kept place, the page's own fill is shown in the field, never kept.
    await tab.evaluate(() => localStorage.removeItem('coho-lab-working'));
    await tab.reload({ waitUntil: 'load' });
    await settle(tab);
    const s2 = await state(tab);
    ok(!s2.kept || s2.kept !== '08041' || s2.county !== '08041', `old saved county alone: the page's own fill ${s2.county} became the kept place`);
    await ctx.close();
  }

  // 5. A shared county deal (no town in it) opened in a browser kept on Fruita: the deal's county is the place.
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('coho-lab-working', JSON.stringify({ geoid: '0828745', label: 'Fruita', at: Date.now() })); } });
    const tab = await open(ctx);
    await tab.goto(`${ORIGIN}/deal-calculator.html#v=1&county-select=${BOULDER}&units=40`, { waitUntil: 'load' });
    await settle(tab);
    expectPlace(await state(tab), 'shared Boulder County deal', BOULDER, 'Boulder County', BOULDER);
    // A shared Fruita deal (town with its county) opens on Fruita.
    // (Only the fragment changes, so the page reloads itself: js/deal-calculator-share.js.)
    await Promise.all([tab.waitForEvent('load'), tab.evaluate((h) => { location.hash = h; }, `v=1&county-select=${MESA}&units=40&geoid=${FRUITA}`)]);
    await settle(tab);
    expectPlace(await state(tab), 'shared Fruita deal', FRUITA, 'Fruita', MESA);
    await ctx.close();
  }

  // 6. A page that runs the calculator in a hidden frame to read its figures (the member Deal workbook's sample deal,
  //    county-select=08085) never moves the place kept in the browser (member live check, 7 Dec 2026: the sample
  //    replaced the site a member had kept with Montrose County). A frame that is not hidden still follows its deal.
  for (const hidden of [true, false]) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.addInitScript(() => { if (window === window.top && !sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('coho-lab-working', JSON.stringify({ geoid: '0828745', label: 'Fruita', at: Date.now() })); } });
    const tab = await open(ctx);
    await tab.goto(`${ORIGIN}/about.html`, { waitUntil: 'load' });
    await tab.evaluate((h) => {
      const f = document.createElement('iframe');
      if (h) f.setAttribute('aria-hidden', 'true');
      f.id = 'bg'; f.style.cssText = 'width:1200px;height:900px';
      f.src = 'deal-calculator.html#v=1&county-select=08085';
      document.body.appendChild(f);
    }, hidden);
    const frame = await (await tab.waitForSelector('#bg')).contentFrame();
    await frame.waitForFunction(() => { const s = document.getElementById('dc-county-select'); return s && s.value === '08085'; }, null, { timeout: 60000 });
    await tab.waitForTimeout(3000);
    const kept = await tab.evaluate(() => { try { return JSON.parse(localStorage.getItem('coho-lab-working') || 'null'); } catch (e) { return null; } });
    if (hidden) ok(kept && kept.geoid === FRUITA, `hidden calculator frame on Montrose County moved the kept place to ${kept && kept.geoid}`);
    else ok(kept && kept.geoid === '08085', `visible calculator frame on a shared Montrose County deal kept ${kept && kept.geoid}, not the deal's county`);
    await ctx.close();
  }

  // 7. Picking by hand: the town's own county keeps the town; another county becomes the place. A county the page
  //    sets by script (not a person) never moves the place.
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const tab = await open(ctx);
    await tab.goto(`${ORIGIN}/${hubLink(FRUITA, MESA)}`, { waitUntil: 'load' });
    await settle(tab);
    await tab.evaluate(() => { if (document.body.classList.contains('dcq-quick')) { const b = document.querySelector('.dcq-btn'); if (b) b.click(); } });
    await tab.waitForTimeout(300);
    const scripted = async (v) => tab.evaluate((val) => { const s = document.getElementById('dc-county-select'); s.value = val; s.dispatchEvent(new Event('change', { bubbles: true })); }, v);
    await scripted(BOULDER);
    await tab.waitForTimeout(800);
    expectPlace(await state(tab), 'county set by script', FRUITA, 'Fruita');
    // A county lookup a linked site starts by itself is a fill; one the person pressed a button for is a pick.
    const lookup = async (v, asked) => tab.evaluate(([val, a]) => { const s = document.getElementById('dc-county-select'); s.value = val; s.dispatchEvent(new CustomEvent('change', { bubbles: true, detail: { lookup: true, asked: a } })); }, [v, asked]);
    await lookup(BOULDER, false);
    await tab.waitForTimeout(800);
    expectPlace(await state(tab), 'county lookup nobody asked for', FRUITA, 'Fruita');
    await lookup(BOULDER, true);
    await tab.waitForTimeout(800);
    expectPlace(await state(tab), 'county lookup the person asked for', BOULDER, 'Boulder County', BOULDER);
    await lookup(MESA, true);
    await tab.waitForTimeout(800);
    expectPlace(await state(tab), 'asked lookup back to Mesa County', FRUITA, 'Fruita', MESA);
    await scripted(MESA);
    await tab.waitForTimeout(500);
    // A person's pick (a trusted change, from the keyboard) of Mesa County keeps Fruita.
    const pick = async (v) => {
      await tab.focus('#dc-county-select');
      for (let i = 0; i < 80; i++) {
        const cur = await tab.$eval('#dc-county-select', (s) => s.value);
        if (cur === v) break;
        const dir = await tab.$eval('#dc-county-select', (s, val) => [...s.options].findIndex((o) => o.value === val) > s.selectedIndex ? 'ArrowDown' : 'ArrowUp', v);
        await tab.keyboard.press(dir);
      }
      await tab.waitForTimeout(800);
    };
    await pick(BOULDER);
    const s = await state(tab);
    ok(s.county === BOULDER, `hand pick: the field is ${s.county}, not Boulder County`);
    expectPlace(s, 'hand pick of Boulder County', BOULDER, 'Boulder County', BOULDER);
    // Back to Mesa County by hand: the address's town is in it again, so the bar names the town again.
    await pick(MESA);
    expectPlace(await state(tab), 'hand pick back to Mesa County', FRUITA, 'Fruita', MESA);
    await ctx.close();
  }

  // 8. Codex re-check (7 Dec 2026): from Bayfield's hub card, open the full pro forma and change the county by keyboard
  //    (Home, H, Tab) to Hinsdale County. The bar moves to Hinsdale; the separate bottom "Next: Step 5, Recommendation"
  //    link must too, and following it must open Recommendation on Hinsdale County, at phone and desktop widths.
  for (const width of [390, 1280]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    const tab = await open(ctx);
    await tab.goto(`${ORIGIN}/deal-hub.html#/deal-calculator?g=${BAYFIELD}`, { waitUntil: 'load' });
    // The visible one: since audit batch 3 (CP-J03, 20 Dec 2026) the hub also has a "Next: full pro forma" link at the
    // top of the result column, shown only at 1100px and wider, so at phone width the first match in the page is hidden.
    const full = tab.locator('a:visible', { hasText: 'full pro forma' }).first();
    await full.waitFor({ timeout: 60000 });
    await full.click();
    await tab.waitForURL(/deal-calculator\.html/, { timeout: 60000 });
    await settle(tab);
    await tab.evaluate(() => { const b = document.querySelector('.dcq-btn'); if (b && document.body.classList.contains('dcq-quick')) b.click(); });
    await tab.waitForTimeout(800);
    expectPlace(await state(tab), `${width}px hub card to full pro forma`, BAYFIELD, 'Bayfield', LA_PLATA);
    await tab.focus('#dc-county-select');
    await tab.keyboard.press('Home');
    await tab.keyboard.press('h');
    await tab.keyboard.press('Tab');
    await tab.waitForTimeout(1500);
    expectPlace(await state(tab), `${width}px keyboard pick of Hinsdale County`, '08053', 'Hinsdale County', '08053');
    await tab.click('.naca-next');
    await tab.waitForURL(/recommendation/, { timeout: 60000 });
    await tab.waitForFunction(() => /Recommendation/.test((document.querySelector('h1') || {}).textContent || ''), null, { timeout: 60000 });
    await tab.waitForTimeout(1500);
    const h1 = await tab.$eval('h1', (e) => e.textContent.replace(/\s+/g, ' ').trim());
    ok(/Hinsdale County/.test(h1) && !/Bayfield/.test(h1), `${width}px bottom link opened "${h1}", not Recommendation: Hinsdale County`);
    await ctx.close();
  }
} finally {
  await browser.close();
}
if (fails.length) { console.error(fails.join('\n')); console.error(`deal-calculator-working-place: ${fails.length} of ${checks} checks failed`); process.exit(1); }
console.log(`deal-calculator-working-place: ${checks} checks passed`);
