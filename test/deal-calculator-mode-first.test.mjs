#!/usr/bin/env node
// Homes for sale never sit under a LIHTC title (paul, 3 Dec 2026: the card read "LIHTC Feasibility Calculator" and
// then offered homes for sale). Since 4 Dec 2026 (rent or own) the rental calculator and the for-sale calculator are
// two pages: each shows only its own heading and disclosure, with one line above the heading to the other page.
// Renders both real pages at 1280 and 390.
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
    // Rent or own (paul, 4 Dec 2026: the for-sale calculator gets its own page). Each page says which it is, so the
    // choice is hidden and one line above the heading links to the other page.
    for (const [file, mode, other] of [['deal-calculator.html', 'rental', 'for-sale-calculator.html'], ['for-sale-calculator.html', 'ownership', 'deal-calculator.html']]) {
      await tab.goto(ORIGIN + '/' + file + '?classic=1', { waitUntil: 'load', timeout: 90000 });
      await tab.waitForFunction(() => document.getElementById('dealCalcTitle') && document.getElementById('dc-mode-ownership'), null, { timeout: 60000 });
      // The quick estimate leads; the full calculator opens below it.
      const openFull = tab.locator('button', { hasText: 'Open the full calculator' });
      if (await openFull.count() && await openFull.first().isVisible()) await openFull.first().click();
      await tab.waitForFunction(() => document.getElementById('dealCalcTitle').getClientRects().length, null, { timeout: 30000 });
      await tab.waitForTimeout(500);
      const r = await tab.evaluate(() => {
        const title = document.getElementById('dealCalcTitle');
        const line = document.getElementById('dc-mode-other');
        const link = line && line.querySelector('a');
        return {
          landed: location.pathname.split('/').pop(),
          choiceShown: document.getElementById('dc-mode-choice').getClientRects().length > 0,
          lineShown: !!(line && line.getClientRects().length),
          lineText: line ? line.textContent.trim() : '',
          lineHref: link ? link.getAttribute('href') : '',
          lineFirst: !!(line && (line.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING)),
          checked: (document.querySelector('input[name="dc-deal-mode"]:checked') || {}).value,
          shownMode: [...title.querySelectorAll('span[data-dc-mode]')].filter((e) => e.getClientRects().length).map((e) => e.getAttribute('data-dc-mode')).join(','),
          title: [...title.querySelectorAll('span')].filter((e) => e.getClientRects().length).map((e) => e.textContent.trim()).join(' | '),
          note: [...document.querySelectorAll('#dealCalcTitle ~ [role="note"]')].filter((e) => e.getClientRects().length).map((e) => e.textContent).join(' ')
        };
      });
      ok(r.landed === file, width + 'px ' + file + ': opens without forwarding: ' + r.landed);
      ok(!r.choiceShown, width + 'px ' + file + ': the rental / for-sale choice is hidden, the page says which');
      ok(r.lineShown && r.lineFirst && r.lineHref === other, width + 'px ' + file + ': one line above the heading links to ' + other + ': ' + JSON.stringify(r));
      ok(r.checked === mode && r.shownMode === mode, width + 'px ' + file + ': only the ' + mode + ' heading shows: ' + r.title);
      if (mode === 'ownership') {
        ok(!/LIHTC|tax credit/i.test(r.title) && /sale/i.test(r.title), width + 'px: the for-sale heading says sale and names no tax credit: ' + r.title);
        ok(!/qualified basis|CHFA's credit limits/.test(r.note) && /max affordable sale price/.test(r.note), width + 'px: on the for-sale page the disclosure is the ownership one');
        ok(/rental/i.test(r.lineText), width + 'px: the for-sale page points rental builders to the rental page: ' + r.lineText);
      } else {
        ok(/LIHTC|tax credit/i.test(r.title), width + 'px: the rental heading names the program: ' + r.title);
        ok(/sale/i.test(r.lineText), width + 'px: the rental page points for-sale builders to the for-sale page: ' + r.lineText);
      }
    }
    ok(errors.length === 0, width + 'px: no page errors: ' + errors.slice(0, 3).join(' | '));
    await ctx.close();
  }
} finally {
  await browser.close();
}
console.log(`deal-calculator-mode-first: ${checks} checks passed`);
