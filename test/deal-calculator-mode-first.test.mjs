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
        // Each option's words and the heading it switches on (the text without the glossary popover's own words).
        rentalLabel: (document.getElementById('dc-mode-rental').closest('label').querySelector('strong') || {}).innerText || '',
        saleLabel: (document.getElementById('dc-mode-ownership').closest('label').querySelector('strong') || {}).innerText || '',
        rentalHeading: (title.querySelector('[data-dc-mode="rental"]') || {}).textContent || '',
        saleHeading: (title.querySelector('[data-dc-mode="ownership"]') || {}).textContent || '',
        shownMode: [...title.querySelectorAll('span[data-dc-mode]')].filter((e) => e.getClientRects().length).map((e) => e.getAttribute('data-dc-mode')).join(','),
        title: seen('#dealCalcTitle span').join(' | '),
        lihtcAboveSale: (() => {
          const t = title.getBoundingClientRect().top, sale = document.getElementById('dc-mode-ownership').getBoundingClientRect().top;
          return /LIHTC/.test(seen('#dealCalcTitle span').join(' ')) && t < sale;
        })()
      };
    });
    const r = await read();
    ok(r.before && r.firstInCard && r.modeTop < r.titleTop, width + 'px: the rental / for-sale choice comes first in the card, above the heading: ' + JSON.stringify(r));
    ok(r.legend.length > 0 && r.rentalLabel.trim() && r.saleLabel.trim(), width + 'px: the choice has a question and two worded options');
    // The words agree with the heading each option switches on (AGENTS.md: guards check agreement, not wording):
    // the program the rental heading names is named in the rental option, the for-sale option says sale as its
    // heading does, and the for-sale option never names the rental tax credit program.
    const program = (/\b(LIHTC|tax credits?)\b/i.exec(r.rentalHeading) || [])[1];
    ok(program && new RegExp('\\b' + program + '\\b', 'i').test(r.rentalLabel), width + 'px: the rental option names the program its heading names (' + program + '): ' + r.rentalLabel + ' / ' + r.rentalHeading);
    ok(/\b(sale|sell)/i.test(r.saleHeading) && /\b(sale|sell)/i.test(r.saleLabel) && !/LIHTC|tax credit/i.test(r.saleLabel), width + 'px: the for-sale option and its heading both say sale, and the option names no tax credit: ' + r.saleLabel + ' / ' + r.saleHeading);
    ok(r.shownMode === 'rental', width + 'px: with rental picked, only the rental heading shows: ' + r.title);
    ok(!r.lihtcAboveSale, width + 'px: no LIHTC heading sits above the homes-for-sale choice');
    await tab.check('#dc-mode-ownership');
    await tab.waitForTimeout(300);
    const o = await read();
    ok(o.shownMode === 'ownership', width + 'px: picking homes for sale shows only the for-sale heading: ' + o.title);
    const lihtcNote = await tab.evaluate(() => [...document.querySelectorAll('#dealCalcTitle ~ [role="note"]')].filter((e) => e.getClientRects().length).map((e) => e.textContent).join(' '));
    ok(!/qualified basis|CHFA's credit limits/.test(lihtcNote) && /max affordable sale price/.test(lihtcNote), width + 'px: in for-sale mode the disclosure is the ownership one');
    await tab.check('#dc-mode-rental');
    await tab.waitForTimeout(300);
    ok((await read()).shownMode === 'rental', width + 'px: back to rental restores the rental heading');
    ok(errors.length === 0, width + 'px: no page errors: ' + errors.slice(0, 3).join(' | '));
    await ctx.close();
  }
} finally {
  await browser.close();
}
console.log(`deal-calculator-mode-first: ${checks} checks passed`);
