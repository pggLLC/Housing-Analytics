// A for-sale deal shows and reports only what bears on it (Codex whole-site audit #3275, 6 Dec 2026): the for-sale
// page showed "30 LIHTC units / 50 total", an unavailable applicable fraction, "Qualified basis $0" and the rental
// deferred-fee controls, and its PDF appendix listed LIHTC set-aside and mix, rents, vacancy, debt and basis columns.
// Checks the for-sale page and its PDF and deal-file record, then rental -> for-sale -> rental on one page.
// Invented figures only. Run: node test/for-sale-rental-only.test.mjs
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
// A text-only jsPDF: records every string the report writes (as test/calc-pdf-exports-drawn.test.js).
const PDF_STUB = `window.__pdfs = []; window.jspdf = { jsPDF: function () {
  var doc = { text: [] }; var api = {
    internal: { pageSize: { getWidth: function () { return 612; }, getHeight: function () { return 792; } }, getNumberOfPages: function () { return 1; } },
    text: function (t) { doc.text.push(Array.isArray(t) ? t.join(' ') : String(t)); return api; },
    textWithLink: function (t) { doc.text.push(String(t)); return api; },
    splitTextToSize: function (t) { return [String(t)]; }, getTextWidth: function (t) { return String(t).length * 5; },
    save: function () { window.__pdfs.push(doc); } };
  return new Proxy(api, { get: function (o, k) { if (k === 'then') return undefined; return k in o ? o[k] : function () { return api; }; } });
} };`;

const bundled = chromium.executablePath();
const fromPuppeteer = fs.existsSync(bundled) ? null : await (await import('puppeteer')).default.executablePath();
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || (fs.existsSync(bundled) ? bundled
  : fromPuppeteer && fs.existsSync(fromPuppeteer) ? fromPuppeteer : '/opt/pw-browsers/chromium');
const browser = await chromium.launch({ headless: true, executablePath, args: ['--no-sandbox'] });

// Invented 50-home, $20M mixed deal: 15 homes at 30% AMI, 15 at 40%, 20 at 100%.
const DEAL = 'rent-limit-regime=chfa_lihtc&minimum-set-aside=40-60&tdc=20000000&units=50&sale-target-ami=80&county-select=08077&chk-30=1&units-30=15&chk-40=1&units-40=15&chk-100=1&units-100=20' +
  ['20', '50', '60', '70', '80', '110', '120'].map((t) => `&chk-${t}=0&units-${t}=0`).join('');

async function open(page, w) {
  const tab = await browser.newPage({ viewport: { width: w, height: 900 } });
  tab.errors = [];
  tab.on('pageerror', (e) => tab.errors.push(String(e)));
  await tab.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === 'cdn.jsdelivr.net' && /jspdf/.test(u.pathname)) return route.fulfill({ body: PDF_STUB, contentType: 'text/javascript' });
    if (u.origin !== ORIGIN) return route.abort();
    const f = path.resolve(ROOT, decodeURIComponent(u.pathname.slice(1)));
    if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ body: fs.readFileSync(f), contentType: mime[path.extname(f)] || 'application/octet-stream' });
  });
  await tab.goto(`${ORIGIN}/${page}`, { waitUntil: 'load' });
  await tab.waitForFunction(() => window.__DealCalc && window.__DealCalc.getResult && window.__DealCalc.getResult(), null, { timeout: 60000 });
  await tab.waitForTimeout(2500);
  await tab.evaluate(() => { const b = document.querySelector('.dcq-btn'); if (b && document.body.classList.contains('dcq-quick')) b.click(); });
  await tab.waitForTimeout(800);
  return tab;
}
const shown = (tab, id) => tab.evaluate((id) => { const e = document.getElementById(id); return !!(e && !e.hidden && e.getClientRects().length); }, id);
const record = (tab) => tab.evaluate(() => {
  const R = window.DealCalculatorReportMeta.buildReportMeta();
  return R.assumptions.concat(R.needsSource).concat(R.sources.flatMap((s) => s.fields)).map((f) => f.id);
});
async function pdfText(tab) {
  await tab.evaluate(() => { window.__pdfs = []; });
  await tab.click('#dc-share-pdf');
  await tab.waitForFunction(() => window.__pdfs && window.__pdfs.length, null, { timeout: 120000 });
  return tab.evaluate(() => window.__pdfs[0].text.join('\n'));
}
const RENTAL_IDS = ['dc-minimum-set-aside', 'dc-rent-limit-regime', 'dc-vacancy', 'dc-senior-mode', 'dc-deferred-pct'];

try {
  for (const w of [390, 1280]) {
    const tab = await open(`for-sale-calculator.html#v=1&mode-rental=ownership&${DEAL}`, w);
    const where = `for-sale @ ${w}px`;
    ok(await tab.evaluate(() => document.querySelector('input[name="dc-deal-mode"]:checked').value) === 'ownership', `${where}: opens in for-sale mode`);
    ok(!(await shown(tab, 'dc-applicable-fraction-note')), `${where}: no LIHTC units / applicable fraction / qualified basis note`);
    // Open with rental tiers that add up past the homes: no tier error or "unrestricted market-rate units" note on for-sale.
    await tab.evaluate(() => { const e = document.getElementById('dc-units-50'); if (e) { e.value = '30'; e.dispatchEvent(new Event('input', { bubbles: true })); } });
    await tab.waitForTimeout(600);
    ok(!(await shown(tab, 'dc-units-sync-warn')), `${where}: no AMI-tier unit-mix message about the hidden rental mix`);
    for (const id of ['dc-deferred-pct', 'dc-deferred-repay-cap', 'dc-deferred-auto-balance', 'dc-r-deferred', 'dc-r-devfee-closing'])
      ok(!(await shown(tab, id)), `${where}: rental deferred-fee control ${id} hidden`);
    ok(await shown(tab, 'dc-r-devfee'), `${where}: the developer fee itself still shows`);
    ok(await shown(tab, 'dc-tdc'), `${where}: total development cost still shows`);
    const ids = await record(tab);
    RENTAL_IDS.forEach((id) => ok(!ids.includes(id), `${where}: deal-file record leaves out rental-only ${id}`));
    ok(!ids.some((id) => /^dc-units-\d+$|^dc-br-\d+$/.test(id)), `${where}: no LIHTC income-tier mix in the record`);
    ok(!ids.some((id) => /^dc-cost-[a-z0-9_]+-(basis|eligible)$/.test(id)), `${where}: no eligible-basis budget columns in the record`);
    ok(ids.includes('dc-tdc') && ids.includes('dc-sale-target-ami') && ids.includes('dc-units'), `${where}: the record keeps cost, homes and the sale target`);
    ok(ids.some((id) => /^dc-cost-[a-z0-9_]+$/.test(id)), `${where}: the record keeps the budget amounts`);
    const t = await pdfText(tab), app = t.slice(t.indexOf('Appendix'));
    ok(app.length > 100, `${where}: the PDF has its appendix`);
    for (const word of ['set-aside', 'In eligible basis', 'Part in basis', 'Vacancy', 'vacancy', 'LIHTC', 'Monthly rent for unrestricted'])
      ok(!app.includes(word), `${where}: PDF appendix does not mention "${word}"`);
    ok(/Total cost to develop/.test(app) && /ownership affordability screen/.test(app), `${where}: PDF appendix keeps the for-sale inputs`);
    ok(tab.errors.length === 0, `${where}: no page errors (${tab.errors.join(' | ')})`);
    await tab.close();
  }

  // Rental -> for-sale -> rental on the rental page: rental parts come back whole.
  const tab = await open(`deal-calculator.html#v=1&mode-rental=rental&${DEAL}`, 1280);
  const flip = (id) => tab.evaluate((id) => { const r = document.getElementById(id); r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }, id);
  const look = async () => ({ af: await shown(tab, 'dc-applicable-fraction-note'), deferred: await shown(tab, 'dc-deferred-pct'), ids: await record(tab) });
  const a = await look();
  await flip('dc-mode-ownership'); await tab.waitForTimeout(1200);
  const b = await look();
  await flip('dc-mode-rental'); await tab.waitForTimeout(1200);
  const c = await look();
  ok(a.af && a.deferred && a.ids.includes('dc-minimum-set-aside'), 'rental: mixed-income note, deferred fee and set-aside in the record');
  ok(!b.af && !b.deferred && !b.ids.includes('dc-minimum-set-aside'), 'rental -> for-sale: those leave');
  ok(c.af && c.deferred && c.ids.includes('dc-minimum-set-aside') && c.ids.length === a.ids.length, `for-sale -> rental: all come back (${a.ids.length} -> ${c.ids.length} record fields)`);
  ok(c.ids.some((id) => /-basis$/.test(id)), 'for-sale -> rental: basis columns come back');
  await tab.evaluate(() => { const e = document.getElementById('dc-units-50'); e.value = '30'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await tab.waitForTimeout(600);
  ok(await shown(tab, 'dc-units-sync-warn') && /exceed Total Units/.test(await tab.$eval('#dc-units-sync-warn', (e) => e.textContent)), 'rental: tiers past the homes still show the AMI-tier error');
  ok(/set-aside/.test(await pdfText(tab)), 'rental PDF still lists the set-aside');
  await tab.close();
} finally {
  await browser.close();
}
console.log(fails.length ? fails.map((f) => '  FAIL ' + f).join('\n') : '');
console.log(`for-sale-rental-only: ${fails.length ? 'FAIL' : 'PASS'} (${checks - fails.length}/${checks} checks; invented data only)`);
process.exitCode = fails.length ? 1 : 0;
