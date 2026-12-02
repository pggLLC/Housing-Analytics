'use strict';
// A deal reopened from its deal file shows the same figures as when it was saved, even when the
// county need data (data/co_ami_gap_by_county.json) arrives after the deal has picked its county.
//
// Found 29 Nov 2026 by the rehearsal file check on the live site: the reopened deal lost the
// "Area shortfall" line and the Concept Recommendation tested a different unit mix ($378,855 of
// supportable debt instead of $250,273), because nothing re-ran the recommendation once the need
// data loaded. The test holds that one file back 12 s, opens the deal file, and compares every
// money and percent figure on the page with the page that saved it.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2' };
const ORIGIN = 'http://example.org';
const FIGURES = () => ((document.querySelector('main').innerText.match(/-?\$-?[\d,]+(?:\.\d+)?[KMB]?|\b\d+(?:\.\d+)?%/g)) || []).sort();

async function serve(ctx, holdGapMs) {
  await ctx.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== ORIGIN) return route.abort();
    const rel = decodeURIComponent(u.pathname.slice(1)) || 'index.html';
    const file = path.resolve(root, rel);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({ status: 404, body: '' });
    if (holdGapMs && /co_ami_gap_by_county\.json$/.test(rel)) await new Promise((r) => setTimeout(r, holdGapMs));
    return route.fulfill({ body: fs.readFileSync(file), contentType: mime[path.extname(file)] || 'application/octet-stream' });
  });
}

(async () => {
  const bundled = chromium.executablePath();
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || (fs.existsSync(bundled) ? bundled : await require('puppeteer').executablePath());
  const browser = await chromium.launch({ headless: true, executablePath, args: ['--no-sandbox'] });
  const dealFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'deal-')), 'mesa.coho.json');
  try {
    const a = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    await serve(a, 0);
    const page = await a.newPage();
    await page.goto(`${ORIGIN}/deal-calculator.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelectorAll('#dc-county-select option').length > 10, null, { timeout: 60000, polling: 300 });
    // The page opens as the quick estimate at every width (1 Dec 2026); this test drives the full calculator, so open it.
    await page.evaluate(() => { const b = document.querySelector('.dcq-btn'); if (b && document.body.classList.contains('dcq-quick')) b.click(); });
    const mesa = await page.$$eval('#dc-county-select option', (o) => (o.find((x) => /Mesa/.test(x.text)) || {}).value);
    await page.selectOption('#dc-county-select', mesa);
    await page.waitForFunction(() => /Area shortfall of/.test(document.querySelector('main').innerText), null, { timeout: 30000, polling: 300 });
    await page.waitForTimeout(1500);
    const saved = await page.evaluate(FIGURES);
    const dl = page.waitForEvent('download');
    await page.click('#dc-share-json');
    await (await dl).saveAs(dealFile);

    const b = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await serve(b, 12000);
    const reopened = await b.newPage();
    await reopened.goto(`${ORIGIN}/deal-calculator.html`, { waitUntil: 'load' });
    await reopened.waitForFunction(() => document.querySelectorAll('#dc-county-select option').length > 10, null, { timeout: 60000, polling: 300 });
    await reopened.evaluate(() => { const b = document.querySelector('.dcq-btn'); if (b && document.body.classList.contains('dcq-quick')) b.click(); });
    await reopened.setInputFiles('#dc-open-file', dealFile);
    // Past the held-back file, then settled.
    await reopened.waitForTimeout(16000);
    const back = await reopened.evaluate(FIGURES);
    const count = (xs) => xs.reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map());
    const A = count(saved), B = count(back), diff = [];
    for (const k of new Set([...A.keys(), ...B.keys()])) if ((A.get(k) || 0) !== (B.get(k) || 0)) diff.push(`${k} x${A.get(k) || 0} saved vs x${B.get(k) || 0} reopened`);
    assert.ok(saved.length > 300, `the saved page was read (${saved.length} figures)`);
    assert.match(await reopened.evaluate(() => document.querySelector('main').innerText), /Area shortfall of/, 'the reopened deal shows the area shortfall line');
    assert.deepEqual(diff, [], 'every figure on the reopened deal matches the saved one');
    console.log(`  ok  deal file reopened with the county need data 12 s late: all ${saved.length} figures match`);
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
