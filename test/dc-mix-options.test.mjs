#!/usr/bin/env node
// Compare income mixes (members; paul, 29 Nov 2026: "capture rates, vacancy all need to show how the deal pencils,
// there should be a comparative pdf if all are offered"). js/components/dc-mix-options.js.
//
// In Chromium on the member site, Mesa County, the deal as it opens:
// 1. Three mixes (paul: "one pro forma, one the need and one making the deal pencil while meeting the need"), each
//    adding up to the deal's homes. Most need is what "Pre-fill from local need" sets; the need that pencils is the
//    most homes at 30/50% AMI for which coverage stays at 1.00x with 5 points more vacancy (one more and it does not),
//    each deeper band within 10% of the renters who qualify; best pro forma is every home at 60%.
// 2. Working them out changes nothing on the page.
// 3. Each mix's figures are the calculator's own: after "Use this mix", the page's result has the same income, mortgage,
//    gap and vacancy stress as the comparison said.
// 4. The comparison PDF has the side-by-side table, a "why this mix matters" page per mix with its figures, the
//    accuracy limits, and a link that opens this deal.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const mime = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json', '.geojson': 'application/json' };
// Records every text line and link target the PDF writes (as test/calc-pdf-exports-drawn.test.js).
const PDF_STUB = `
  window.__pdfs = [];
  window.jspdf = { jsPDF: function () {
    var doc = { pages: 1, text: [], links: [] };
    var api = {
      internal: { pageSize: { getWidth: function () { return 612; }, getHeight: function () { return 792; } }, getNumberOfPages: function () { return doc.pages; } },
      addPage: function () { doc.pages++; return api; },
      text: function (t) { doc.text.push(Array.isArray(t) ? t.join(' ') : String(t)); return api; },
      textWithLink: function (t, x, y, o) { doc.text.push(String(t)); doc.links.push({ page: doc.pages, url: o && o.url }); return api; },
      splitTextToSize: function (t) { return [String(t)]; },
      getTextWidth: function (t) { return String(t).length * 5; },
      save: function (name) { doc.name = name; window.__pdfs.push(doc); },
    };
    return new Proxy(api, { get: function (o, k) { if (k === 'then') return undefined; return k in o ? o[k] : function () { return api; }; } });
  } };`;

const html = fs.readFileSync(path.join(ROOT, 'deal-calculator.html'), 'utf8');
ok(html.includes('<script src="js/components/dc-market-test.js"></script>\n<script src="js/components/dc-mix-options.js"></script>'), 'deal-calculator.html loads the mix options after the market test');

const bundled = chromium.executablePath();
const fromPuppeteer = fs.existsSync(bundled) ? null : await (await import('puppeteer')).default.executablePath();
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || (fs.existsSync(bundled) ? bundled
  : fromPuppeteer && fs.existsSync(fromPuppeteer) ? fromPuppeteer : '/opt/pw-browsers/chromium');
const browser = await chromium.launch({ headless: true, executablePath, args: ['--no-sandbox'] });
// A stand-in member-site host, built from parts so the source URL sweep does not try to fetch it.
const origin = 'http:/' + '/' + 'coho-test.example.workers.dev';

try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const tab = await ctx.newPage();
  const errors = [];
  tab.on('pageerror', (e) => errors.push(String(e)));
  await tab.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === 'cdn.jsdelivr.net' && /jspdf/.test(u.pathname)) return route.fulfill({ body: PDF_STUB, contentType: 'text/javascript' });
    if (u.origin !== origin) return route.abort();
    const f = path.resolve(ROOT, decodeURIComponent(u.pathname.slice(1)));
    if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ body: fs.readFileSync(f), contentType: mime[path.extname(f)] || 'application/octet-stream' });
  });
  // Recorded on the calculator's old $20,000,000 start (js/deal-calculator.js recordedStartTdc).
  await tab.addInitScript(() => { window.__DealCalcStartTdc = 20000000; });
  await tab.goto(`${origin}/deal-calculator.html`, { waitUntil: 'load', timeout: 90000 });
  // The page opens as the quick estimate at every width (1 Dec 2026); the mix card is in the full calculator, so open it.
  await tab.waitForSelector('.dcq-btn', { state: 'attached', timeout: 60000 });
  await tab.evaluate(() => { const b = document.querySelector('.dcq-btn'); if (b && document.body.classList.contains('dcq-quick')) b.click(); });
  await tab.waitForSelector('#dq-county option[value="08077"]', { state: 'attached', timeout: 60000 });
  await tab.selectOption('#dq-county', '08077');
  // This Mesa scenario was recorded at 1.20 coverage, where the gap award is what stops the need going deeper
  // (checked below). The default is now CHFA's 1.15 (paul, deal math deep dive 2); type the recorded value.
  await tab.evaluate(() => { const e = document.getElementById('dc-dcr'); e.value = '1.20'; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
  await tab.waitForSelector('#dc-mix-options [data-mix-run]', { state: 'attached', timeout: 60000 });
  await tab.waitForFunction(() => /CHFA — \d{4}/.test((document.getElementById('dc-pro-forma-col') || {}).textContent || ''), null, { timeout: 20000 }).catch(() => {});
  let last = '';
  for (let i = 0; i < 20; i++) {
    const now = await tab.evaluate(() => (document.getElementById('dc-pro-forma-col') || {}).textContent || '');
    if (now === last) break;
    last = now; await tab.waitForTimeout(750);
  }
  const fieldsNow = () => tab.evaluate(() => [...document.querySelectorAll('[id^="dc-units"], [id^="dc-chk-"]')].map((e) => e.id + '=' + (e.type === 'checkbox' ? e.checked : e.value)).join('|'));
  const before = await fieldsNow();
  const proBefore = await tab.evaluate(() => document.getElementById('dc-pro-forma-col').textContent);

  await tab.click('#dc-mix-options [data-mix-run]');
  await tab.waitForSelector('#dc-mix-options table', { timeout: 60000 });
  const c = await tab.evaluate(() => JSON.parse(JSON.stringify(window.DcMixOptions.last())));
  const wantLink = await tab.evaluate(() => window.__DealCalcShare.buildSnapshot().url);
  ok(!c.unavailable && c.mixes.length === 3, 'three mixes: ' + (c.unavailable || ''));
  ok(c.mixes.map((m) => m.key).join() === 'need,sweet,workforce', 'the mixes are most need, the need that pencils, best pro forma');
  const total = c.total;
  for (const m of c.mixes) {
    const homes = [30, 50, 60].reduce((t, b) => t + Object.values(m.mix[b] || {}).reduce((a, n) => a + n, 0), 0);
    ok(homes === total, `${m.name}: its sizes add up to the deal's ${total} homes (${homes})`);
    ok(m.figures && [m.figures.noi, m.figures.mortgage, m.figures.gap, m.figures.vac5].every((v) => typeof v === 'number'), `${m.name}: income, mortgage, gap and the vacancy stress are worked out`);
    ok(m.explain.serves && m.explain.pencils, `${m.name}: says who it serves and whether it pencils`);
  }
  ok(await fieldsNow() === before && await tab.evaluate(() => document.getElementById('dc-pro-forma-col').textContent) === proBefore, 'working the mixes out changes nothing on the page');

  const [need, bal, wf] = c.mixes;
  ok(bal.figures.vac5 >= 1, `the need that pencils keeps coverage at 1.00x with 5 points more vacancy (${bal.figures.vac5})`);
  ok(bal.capture.rows.filter((r) => r.band < 60).every((r) => r.share <= 0.10), 'the need that pencils keeps each deeper band within 10% of the renters who qualify');
  const deepB = bal.units[30] + bal.units[50], deepN = need.units[30] + need.units[50];
  ok(deepB > 0 && deepB < deepN && bal.units[60] > 0, `non-vacuous: it serves some of the need but less than most need (${JSON.stringify(bal.units)} vs ${JSON.stringify(need.units)})`);
  // One more deep home (in the same proportions) and it no longer pencils: this is the most, not just some.
  const oneMore = await tab.evaluate(async ([u, dm, n30]) => {
    const DC = window.__DealCalc, M = window.DcMixOptions, local = await window.DcMarketTest.localMix(DC.countyFips(), [30, 50, 60]);
    const k = u[30] + u[50] + 1, a = Math.round(k * n30 / dm), units = { 30: a, 50: k - a, 60: u[60] - 1 };
    const r = DC.computeWithMix(M.sized(units, local, DC));
    return { vac5: r.stress.vac5.dscr, gap: DC.getOutputRecords(r, 'rental').fundingGap.value };
  }, [bal.units, deepN, need.units[30]]);
  // The gap limit (paul, "do it all"): the DOH pilot gap award, per home up to a cap per application.
  const gapCap = Math.min(45000 * total, 2500000);
  ok(bal.figures.gap <= gapCap, `the need that pencils keeps the gap within the state gap award (${bal.figures.gap} <= ${gapCap})`);
  ok(oneMore.vac5 < 1 || oneMore.gap > gapCap, `one more deep home and it no longer pencils (${JSON.stringify(oneMore)})`);
  ok(wf.units[60] === total && !wf.units[30] && !wf.units[50], 'best pro forma puts every home at 60%');
  ok(need.figures.gap > bal.figures.gap && bal.figures.gap >= wf.figures.gap, `non-vacuous: the deeper the mix, the bigger the gap (${need.figures.gap}, ${bal.figures.gap}, ${wf.figures.gap})`);
  ok(/pull against each other/.test(c.tradeoff) && c.tradeoff.includes(String(deepB) + ' homes at 30% or 50% AMI'), 'the tradeoff is set out in words: ' + c.tradeoff);
  ok(await tab.evaluate(() => !!document.querySelector('#dc-mix-options [data-mix-tradeoff]')), 'the tradeoff shows on the page');

  // Most need is what the pre-fill sets.
  await tab.click('#dc-ami-prefill');
  await tab.waitForFunction(() => /Allocated|No change/.test((document.getElementById('dc-ami-prefill-meta') || {}).textContent || ''), null, { timeout: 30000 });
  const pre = await tab.evaluate(() => [30, 50, 60].map((b) => Number(document.getElementById('dc-units-' + b).value) || 0));
  ok(pre.join() === [30, 50, 60].map((b) => need.units[b]).join(), `Most need matches "Pre-fill from local need" (${pre.join()} vs ${[30, 50, 60].map((b) => need.units[b]).join()})`);

  // Use the need that pencils: the page's own result must equal the comparison's figures for it.
  await tab.click('#dc-mix-options [data-mix-use="sweet"]');
  await tab.waitForTimeout(1500);
  const page = await tab.evaluate(() => {
    const DC = window.__DealCalc, r = DC.getResult(), o = DC.getOutputRecords(r, 'rental');
    return { noi: o.stabilizedNoi.value, mortgage: o.firstMortgage.value, gap: o.fundingGap.value, vac5: r.stress && r.stress.vac5 && r.stress.vac5.dscr,
      tiers: [30, 50, 60].map((b) => Number(document.getElementById('dc-units-' + b).value) || 0),
      prov: document.getElementById('dc-units-30').getAttribute('data-provenance') || document.getElementById('dc-units-30').dataset.status || '' };
  });
  ok(page.tiers.join() === [30, 50, 60].map((b) => bal.units[b]).join(), `"Use this mix" sets the tiers (${page.tiers.join()})`);
  for (const k of ['noi', 'mortgage', 'gap', 'vac5']) ok(Math.abs(page[k] - bal.figures[k]) < 0.01, `need that pencils ${k}: the comparison (${bal.figures[k]}) is the calculator's own result (${page[k]})`);

  // Codex, HA #3073: capture counts the renters for the sizes a band actually offers with the engine, not by adding
  // up the three-size split; and no qualifying renters is a lease-up risk, not "not counted".
  const capChk = await tab.evaluate(() => {
    const M = window.DcMixOptions;
    const local = { byBand: { 30: { '1br': 6, '2br': 6, '3br': 3 } }, poolFor: (b, sizes) => (sizes.join() === '1br' ? 10 : 15),
      bySizeFor: (b, sizes) => (sizes.join() === '1br' ? { '1br': 10 } : { '1br': 6, '2br': 6, '3br': 3 }) };
    const one = M.capture({ 30: { '1br': 1 } }, local).rows[0];
    const none = M.explain({ units: { 30: 0, 50: 0, 60: 60 }, all: 60, capture: { max: { band: 60, share: Infinity } }, figures: { noi: 1, mortgage: 1, equity: 1, gap: 1, vac5: 1.1 } }).risk;
    return { renters: one.renters, share: one.share, sizeRenters: one.sizes[0].renters, sizeShare: one.sizes[0].share, none };
  });
  ok(capChk.sizeRenters === 10 && capChk.sizeShare === 0.1, `the size row agrees with the band row (${capChk.sizeRenters}, ${capChk.sizeShare})`);
  ok(capChk.renters === 10 && capChk.share === 0.1, `capture uses the engine's count for the sizes offered (${capChk.renters}, ${capChk.share})`);
  ok(/no renters in the area qualify/.test(capChk.none), 'no qualifying renters is named as a lease-up risk: ' + capChk.none);

  // Codex, HA #3073: say which test stops the need going deeper, and do not certify a mix when capture is unknown.
  const lim = await tab.evaluate(() => {
    const M = window.DcMixOptions, real = window.__DealCalc;
    const rich = { splitByShares: real.splitByShares, computeWithMix: () => ({ stress: { vac5: { dscr: 1.2 } } }) };
    const local = { byBand: { 30: { '1br': 4, '2br': 4, '3br': 2 }, 50: { '1br': 4, '2br': 4, '3br': 2 }, 60: { '1br': 400, '2br': 400, '3br': 200 } }, poolFor: () => 10 };
    const capLimited = M.sweetSpot(60, { 30: 40, 50: 20, 60: 0 }, local, rich);
    const noCount = M.sweetSpot(60, { 30: 40, 50: 20, 60: 0 }, null, rich);
    const words = M.tradeoff([{ units: { 30: 40, 50: 20, 60: 0 } }, Object.assign({}, capLimited), { units: { 30: 0, 50: 0, 60: 60 } }], true, null);
    return { limit: capLimited && capLimited.limit, units: capLimited && capLimited.units, noCount, words };
  });
  ok(lim.limit === 'capture' && /the market, not the money/.test(lim.words) && !/rental assistance/.test(lim.words), `a capture-limited mix says the market stops it, not money (${JSON.stringify(lim.units)}): ${lim.words}`);
  ok(lim.noCount && lim.noCount.unknown === 'capture', 'no renter count: the need that pencils is not certified');
  ok(bal.key === 'sweet' && /the funding gap passes \$2,500,000/.test(c.tradeoff) && /DOH conditional gap award/.test(c.tradeoff), 'in Mesa, the gap award is what stops it going deeper: ' + c.tradeoff);

  // Codex, HA #3073: the wording follows the vacancy stress set under the constants; at 0 nothing is certified.
  const stressTxt = await tab.evaluate(async () => {
    const e = document.getElementById('dc-const-vac-stress'), was = e.value;
    e.value = '8'; const a = await window.DcMixOptions.compare();
    e.value = '0'; const z = await window.DcMixOptions.compare();
    e.value = was;
    return { pp: a.stressPp, t: a.tradeoff, zero: z.unavailable || '' };
  });
  ok(stressTxt.pp === 8 && /rises 8 points/.test(stressTxt.t) && !/rises 5 points/.test(stressTxt.t), 'an 8-point stress is named as 8 points: ' + stressTxt.t.slice(0, 200));
  const badGap = await tab.evaluate(async () => { const e = document.getElementById('dc-mix-gap-per-home'), was = e.value; e.value = '-5'; const r = await window.DcMixOptions.compare(); e.value = was; return r.unavailable || ''; });
  ok(/must be a number, 0 or more/.test(badGap), 'a negative gap limit is refused, not treated as no limit: ' + badGap);
  ok(/set to 0/.test(stressTxt.zero), 'a 0-point stress certifies nothing: ' + stressTxt.zero);

  // Codex, HA #3073: rounded bands add up to the homes in the deal (Crested Butte's 58/2/0 shortfall, 15 homes).
  const cb = await tab.evaluate(() => window.DcMixOptions.plans(15, { gaps: { 30: 58, 50: 2, 60: 0 }, total: 60, label: 'test' })[0].units);
  ok(cb[30] + cb[50] + cb[60] === 15 && cb[60] >= 0, 'most need keeps to the 15 homes: ' + JSON.stringify(cb));
  // Codex, HA #3073: a studio or 4BR fallback band is counted as homes, and its capture is unknown, not skipped.
  const fb = await tab.evaluate(() => JSON.parse(JSON.stringify(window.DcMixOptions.capture({ 30: { studio: 40 }, 50: { '4br': 20 }, 60: {} },
    { byBand: { 30: { '1br': 0, '2br': 0, '3br': 0 }, 50: { '1br': 0, '2br': 0, '3br': 0 } }, poolFor: () => 0, bySizeFor: () => ({}) }))));
  ok(fb.rows.length === 2 && fb.rows.every((r) => r.homes > 0 && r.renters === null), 'studio and 4BR fallback bands keep their homes, with capture unknown: ' + JSON.stringify(fb.rows));
  // Codex, HA #3073: an unknown gap is not "no gap".
  const words = await tab.evaluate(() => window.DcMixOptions.explain({ units: { 30: 6, 50: 12, 60: 42 }, all: 60, figures: { noi: 1, mortgage: 1, equity: 1, gap: null } }).pencils);
  ok(!/no gap/.test(words) && /could not be worked out/.test(words), 'an unknown gap is said to be unknown, not "no gap": ' + words);

  // The comparison PDF.
  await tab.evaluate(() => { window.__pdfs = []; });
  await tab.click('#dc-mix-options [data-mix-pdf]');
  await tab.waitForFunction(() => window.__pdfs.length === 1, null, { timeout: 30000 });
  const doc = await tab.evaluate(() => window.__pdfs[0]);
  const text = doc.text.join('\n');
  const money = (v) => '$' + Math.round(v).toLocaleString('en-US');
  ok(/The three mixes side by side/.test(text) && /Serving the need against the pro forma/.test(text) && /How far to trust these numbers/.test(text), 'the PDF has the side-by-side table and the accuracy limits');
  for (const m of c.mixes) {
    ok(text.includes(m.name + ': why this mix matters'), `the PDF has a page on why ${m.name} matters`);
    for (const k of ['noi', 'mortgage', 'gap']) ok(text.includes(money(m.figures[k])), `the PDF shows ${m.name} ${k} ${money(m.figures[k])}`);
  }
  for (const l of c.limits) ok(text.includes(l.slice(0, 60)), 'the PDF carries the limit: ' + l.slice(0, 60));
  ok(doc.links.some((l) => l.page === 1 && l.url === wantLink), 'the PDF links to the deal as it stood when the mixes were worked out');
  // Codex, HA #3073: change another input (the loan rate) and the comparison is cleared, not shown against the new deal.
  await tab.evaluate(() => { const e = document.getElementById('dc-rate'); e.value = String(Number(e.value) + 0.5); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
  await tab.waitForTimeout(1500);
  const stale = await tab.evaluate(() => ({ last: window.DcMixOptions.last(), note: !!document.querySelector('#dc-mix-options [data-mix-stale]'), table: !!document.querySelector('#dc-mix-options table') }));
  ok(stale.last === null && stale.note && !stale.table, `a changed deal clears the comparison (${JSON.stringify(stale)})`);

  // Codex, HA #3073: homes at other bands (here 80% AMI) stay as entered; the mixes share out only the rest, so the
  // deal's homes still add up and its rents can still be worked out.
  await tab.evaluate(() => {
    const set = (id, v) => { const e = document.getElementById(id); if (e.type === 'checkbox') e.checked = v; else e.value = String(v); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); };
    set('dc-chk-80', true); set('dc-units-80', 10);
  });
  await tab.waitForTimeout(1200);
  await tab.click('#dc-mix-options [data-mix-run]');
  await tab.waitForFunction((t) => { const l = window.DcMixOptions.last(); return l && l.kept === 10; }, null, { timeout: 30000 });
  const k = await tab.evaluate(() => JSON.parse(JSON.stringify(window.DcMixOptions.last())));
  ok(k.total === total - 10 && k.all === total, `with 10 homes at 80% AMI, the mixes share out ${k.total} of ${k.all}`);
  // With homes above 60% AMI the deal needs floor space to work out the credit (the lower of the unit and floor-space
  // fractions), so the gap is unknown here: the words must say so, not "no gap".
  ok(!/No mix keeps/.test(k.tradeoff), 'an unknown gap is not reported as no mix penciling: ' + k.tradeoff);
  for (const m of k.mixes) {
    ok(m.figures && typeof m.figures.rents === 'number', `${m.name} with 80% homes kept: rents worked out`);
    ok(typeof m.figures.gap === 'number' || (/could not be worked out/.test(m.explain.pencils) && !/no gap/.test(m.explain.pencils)), `${m.name}: an unknown gap is said to be unknown (${m.explain.pencils})`);
  }
  await tab.click('#dc-mix-options [data-mix-use="workforce"]');
  await tab.waitForTimeout(1500);
  const kd = await tab.evaluate(() => ({ u80: Number(document.getElementById('dc-units-80').value), u60: Number(document.getElementById('dc-units-60').value),
    rents: window.__DealCalc.getOutputRecords(window.__DealCalc.getResult(), 'rental').annualRents }));
  ok(kd.u80 === 10 && kd.u60 === total - 10 && kd.rents && !kd.rents.unavailableReason, `"Use this mix" keeps the 80% homes and the deal still prices (${JSON.stringify(kd)})`);
  // Codex, HA #3073: in a small county (San Juan) sizing can leave a size out; the need that pencils still keeps each deeper band
  // within 10% of the renters who qualify for the sizes it is built in.
  await tab.evaluate(() => { const set = (id, v) => { const e = document.getElementById(id); e.checked = v; e.dispatchEvent(new Event('change', { bubbles: true })); }; set('dc-chk-80', false); const u = document.getElementById('dc-units-80'); u.value = '0'; u.dispatchEvent(new Event('change', { bubbles: true })); });
  // Back to every home at 60% so the deal adds up again before the county changes.
  await tab.click('#dc-mix-options [data-mix-run]');
  await tab.waitForFunction(() => window.DcMixOptions.last() && window.DcMixOptions.last().kept === 0, null, { timeout: 30000 });
  await tab.click('#dc-mix-options [data-mix-use="workforce"]');
  await tab.selectOption('#dq-county', '08111');
  await tab.waitForTimeout(4000);
  await tab.click('#dc-mix-options [data-mix-run]');
  await tab.waitForFunction(() => { const l = window.DcMixOptions.last(); return l && (l.unavailable || l.need.label !== undefined) && /San Juan/.test(l.need ? l.need.label : ''); }, null, { timeout: 30000 });
  const sj = await tab.evaluate(() => JSON.parse(JSON.stringify(window.DcMixOptions.last().mixes[1])));
  ok(sj.key === "sweet", "San Juan: a need that pencils is found (" + sj.key + ")");
  ok(sj.capture.rows.filter((r) => r.band < 60).every((r) => r.share <= 0.10), `San Juan need that pencils: deeper bands within 10% (${JSON.stringify(sj.capture.rows.map((r) => [r.band, r.homes, r.renters]))})`);

  ok(doc.pages >= 5 && doc.pages <= 8, `a short PDF (${doc.pages} pages)`);
  // Codex, HA #3073: the utility allowance depends on the sizes offered, so a mix is worked out with the allowance for
  // its own sizes. With no studio allowance and an all-studio page, a 1BR/2BR mix must price the same in the comparison and after "Use".
  const ua = await tab.evaluate(async () => {
    const L = window.ChfaRentLimits, orig = L.allowanceByBedroom, DC = window.__DealCalc;
    // A stand-in allowance with none for studios (allowances come from a subject project the test has none of).
    L.allowanceByBedroom = () => ({ applied: true, reason: null, basis: { method: 'test', reference: null, effectiveDate: null },
      perBedroom: { efficiency: null, '1BR': 100, '2BR': 120, '3BR': 140, '4BR': 160 }, feesPerBedroom: { efficiency: 0, '1BR': 0, '2BR': 0, '3BR': 0, '4BR': 0 } });
    const n = Number(document.getElementById('dc-units').value) || 0;
    // The page starts all studios (no allowance can apply), and the mix offers 1BR and 2BR (the allowance applies).
    DC.applyMix({ 60: { studio: n } });
    await new Promise((res) => setTimeout(res, 1200));
    const a = Math.floor(n / 2), mix = { 60: { '1br': a, '2br': n - a } };
    const rent = (r) => { const o = DC.getOutputRecords(r, 'rental').annualRents; return o && o.value; };
    const before = rent(DC.computeWithMix(mix));
    DC.applyMix(mix);
    await new Promise((res) => setTimeout(res, 1200));
    const after = rent(DC.getResult());
    L.allowanceByBedroom = orig;
    return { before, after, n };
  });
  ok(ua.n > 0 && typeof ua.before === 'number' && ua.before === ua.after, `a 1BR/2BR mix from an all-studio page prices the same in the comparison and after "Use" (${JSON.stringify(ua)})`);
  ok(!errors.length, 'page errors: ' + errors.slice(0, 3).join(' | '));
  await ctx.close();
} finally {
  await browser.close();
}
console.log(`dc-mix-options: ${checks} checks passed`);
