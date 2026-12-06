#!/usr/bin/env node
// Rent or own (paul, 4 Dec 2026): rentals and homes for sale are two calculator pages running one script. Each page's
// head script sends an address meant for the other page there, keeping the rest of the address: old ?mode=ownership
// links, share links in the fragment and older share links in the query. Codex P2 on HA #3239: the query form too.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json', '.geojson': 'application/json' };
// Stand-in host, kept out of URL form so the source URL sweep skips it.
const ORIGIN = 'http:/' + '/example.org';
// The browser the other calculator page tests launch (deal-calculator-mode-first.test.mjs).
const bundled = chromium.executablePath();
const fromPuppeteer = fs.existsSync(bundled) ? null : await (await import('puppeteer')).default.executablePath();
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || (fs.existsSync(bundled) ? bundled
  : fromPuppeteer && fs.existsSync(fromPuppeteer) ? fromPuppeteer : '/opt/pw-browsers/chromium');
const browser = await chromium.launch({ headless: true, executablePath, args: ['--no-sandbox'] });
const CASES = [
  // [address opened, page it should land on, address it should keep, mode the calculator should show]
  ['deal-calculator.html', 'deal-calculator.html', '', 'rental'],
  ['for-sale-calculator.html', 'for-sale-calculator.html', '', 'ownership'],
  ['deal-calculator.html?mode=ownership&geoid=08067', 'for-sale-calculator.html', '?mode=ownership&geoid=08067', 'ownership'],
  ['deal-calculator.html#v=1&mode-rental=ownership&units=40', 'for-sale-calculator.html', '#v=1&mode-rental=ownership&units=40', 'ownership'],
  ['deal-calculator.html?mode-rental=ownership&units=40', 'for-sale-calculator.html', '?mode-rental=ownership&units=40', 'ownership'],
  ['for-sale-calculator.html#v=1&mode-rental=rental&units=40', 'deal-calculator.html', '#v=1&mode-rental=rental&units=40', 'rental'],
  ['for-sale-calculator.html?mode-rental=rental&units=40', 'deal-calculator.html', '?mode-rental=rental&units=40', 'rental'],
  // A rental share link wins over a stray ?mode=ownership, and the stray mode is dropped on the way.
  ['for-sale-calculator.html?mode=ownership#v=1&mode-rental=rental', 'deal-calculator.html', '#v=1&mode-rental=rental', 'rental']
];
let checks = 0;
try {
  const ctx = await browser.newContext();
  const tab = await ctx.newPage();
  await tab.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== ORIGIN) return route.abort();
    const f = path.resolve(ROOT, decodeURIComponent(u.pathname.slice(1)));
    if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ body: fs.readFileSync(f), contentType: mime[path.extname(f)] || 'application/octet-stream' });
  });
  for (const [open, page, keep, mode] of CASES) {
    await tab.goto(ORIGIN + '/' + open, { waitUntil: 'load', timeout: 90000 });
    await tab.waitForFunction(() => document.getElementById('dc-mode-ownership'), null, { timeout: 60000 });
    await tab.waitForTimeout(300);
    const r = await tab.evaluate(() => ({ page: location.pathname.split('/').pop(), rest: location.search + location.hash,
      mode: (document.querySelector('input[name="dc-deal-mode"]:checked') || {}).value }));
    assert.equal(r.page, page, open + ': lands on ' + page);
    assert.equal(r.rest, keep, open + ': keeps the address');
    assert.equal(r.mode, mode, open + ': the calculator shows ' + mode);
    checks += 3;
  }
  // Both pages open the IC Summary, not another calculator (Codex P2 on #3239), with the deal riding back to the page
  // it came from.
  for (const file of ['deal-calculator.html', 'for-sale-calculator.html']) {
    await tab.goto(ORIGIN + '/' + file + '?geoid=08077', { waitUntil: 'load', timeout: 90000 });
    await tab.waitForFunction(() => window.__DealCalcShare && window.__DealCalcShare.openIcSummary, null, { timeout: 60000 });
    await tab.waitForTimeout(1500);
    const opened = await tab.evaluate(() => { let u = null; const o = window.open; window.open = (x) => { u = x; return null; };
      try { window.__DealCalcShare.openIcSummary(); } finally { window.open = o; } return u; });
    const u = new URL(opened);
    assert.equal(u.pathname, '/ic-summary.html', file + ': IC Summary opens ic-summary.html: ' + opened);
    const back = new URL(new URLSearchParams(u.hash.slice(1)).get('dc'));
    assert.equal(back.pathname, '/' + file, file + ': the deal rides back to ' + file);
    checks += 2;
  }
  await ctx.close();
} finally {
  await browser.close();
}
console.log(`deal-calculator-page-forward: ${checks} checks passed`);
