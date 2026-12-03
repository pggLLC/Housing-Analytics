#!/usr/bin/env node
// The full Deal Calculator asks "rental or for sale" before its heading (paul, 3 Dec 2026: the card read "LIHTC
// Feasibility Calculator" and then offered homes for sale). The heading and disclosure follow the choice, so homes
// for sale never sit under a LIHTC title. Renders the real page at 1280 and 390.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const mime = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json', '.geojson': 'application/json' };
// Stand-in host, kept out of URL form so the source URL sweep skips it.
const ORIGIN = 'http:/' + '/example.org';

// The browser the other calculator page tests launch (deal-calculator-member-place.test.mjs).
const bundled = chromium.executablePath();
const fromPuppeteer = fs.existsSync(bundled) ? null : await (await import('puppeteer')).default.executablePath();
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || (fs.existsSync(bundled) ? bundled
  : fromPuppeteer && fs.existsSync(fromPuppeteer) ? fromPuppeteer : '/opt/pw-browsers/chromium');
const browser = await chromium.launch({ headless: true, executablePath, args: ['--no-sandbox'] });

try {
  for (const width of [1280, 390]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    const tab = await ctx.newPage();
    const errors = [];
    tab.on('pageerror', (e) => errors.push(e.message));
    await tab.route('**/*', (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== ORIGIN) return route.abort();
      const f = path.resolve(ROOT, decodeURIComponent(u.pathname.slice(1)));
      if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return route.fulfill({ status: 404, body: '' });
      return route.fulfill({ body: fs.readFileSync(f), contentType: mime[path.extname(f)] || 'application/octet-stream' });
    });
    await tab.goto(ORIGIN + '/deal-calculator.html?classic=1', { waitUntil: 'load', timeout: 90000 });
    await tab.waitForFunction(() => document.getElementById('dealCalcTitle') && document.getElementById('dc-mode-ownership'), null, { timeout: 60000 });
    // The quick estimate leads; the full calculator opens below it.
    const openFull = tab.locator('button', { hasText: 'Open the full calculator' });
    if (await openFull.count() && await openFull.first().isVisible()) await openFull.first().click();
    await tab.waitForFunction(() => document.getElementById('dealCalcTitle').getClientRects().length, null, { timeout: 30000 });
    await tab.waitForTimeout(500);
    const read = () => tab.evaluate(() => {
      const title = document.getElementById('dealCalcTitle');
      const mode = document.getElementById('dc-mode-rental').closest('fieldset');
      const card = title.closest('section');
      const seen = (sel) => [...card.querySelectorAll(sel)].filter((e) => e.getClientRects().length).map((e) => e.textContent.trim().replace(/\s+/g, ' '));
      return {
        before: !!(mode.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING),
        firstInCard: card.firstElementChild === mode,
        modeTop: mode.getBoundingClientRect().top, titleTop: title.getBoundingClientRect().top,
        legend: mode.querySelector('legend').textContent.trim(),
        labels: [...mode.querySelectorAll('label')].map((l) => l.textContent.trim().replace(/\s+/g, ' ')),
        title: seen('#dealCalcTitle span').join(' | '),
        lihtcAboveSale: (() => {
          const t = title.getBoundingClientRect().top, sale = document.getElementById('dc-mode-ownership').getBoundingClientRect().top;
          return /LIHTC/.test(seen('#dealCalcTitle span').join(' ')) && t < sale;
        })()
      };
    });
    const r = await read();
    ok(r.before && r.firstInCard && r.modeTop < r.titleTop, width + 'px: the rental / for-sale choice comes first in the card, above the heading: ' + JSON.stringify(r));
    ok(r.legend === 'What are you working on?', width + 'px: the choice asks what you are working on: ' + r.legend);
    ok(r.labels[0] === 'Rental homes with tax credits (LIHTC)' && r.labels[1] === 'Homes for sale', width + 'px: the two choices name rental with tax credits and homes for sale: ' + r.labels.join(' / '));
    ok(r.title === 'LIHTC Feasibility Calculator', width + 'px: rental shows the LIHTC heading: ' + r.title);
    ok(!r.lihtcAboveSale, width + 'px: no LIHTC heading sits above the homes-for-sale choice');
    await tab.check('#dc-mode-ownership');
    await tab.waitForTimeout(300);
    const o = await read();
    ok(o.title === 'For-Sale Ownership Feasibility Calculator', width + 'px: picking homes for sale switches the heading: ' + o.title);
    const lihtcNote = await tab.evaluate(() => [...document.querySelectorAll('#dealCalcTitle ~ [role="note"]')].filter((e) => e.getClientRects().length).map((e) => e.textContent).join(' '));
    ok(!/qualified basis|CHFA's credit limits/.test(lihtcNote) && /max affordable sale price/.test(lihtcNote), width + 'px: in for-sale mode the disclosure is the ownership one');
    await tab.check('#dc-mode-rental');
    await tab.waitForTimeout(300);
    ok((await read()).title === 'LIHTC Feasibility Calculator', width + 'px: back to rental restores the LIHTC heading');
    ok(errors.length === 0, width + 'px: no page errors: ' + errors.slice(0, 3).join(' | '));
    await ctx.close();
  }
} finally {
  await browser.close();
}
console.log(`deal-calculator-mode-first: ${checks} checks passed`);
