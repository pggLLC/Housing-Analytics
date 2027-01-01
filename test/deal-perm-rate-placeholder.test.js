'use strict';
// The mortgage rate field starts at the page's 6.50% placeholder. Until the 10-year Treasury hint
// (data/fred-data.json DGS10 + data/policy/lihtc-assumptions.json permRateSpreadOverTreasury) or a person writes it,
// that rate is not sourced. Release check, 31 Dec 2026: when the Treasury rate did not load the page stayed silent
// and the PDF, CSV and deal file showed 6.50% as if it were a rate. Now:
//   - Treasury files missing: a visible note on the page, "placeholder, not sourced" in the assumptions panel, the
//     PDF's Main assumptions, the CSV (input.rate.basis) and the deal file (permRate), and the field's source tag
//     reads "Not yet verified";
//   - Treasury files served: the rate is DGS10 + the stated spread, read from the same files, and nothing says
//     placeholder;
//   - a rate the person types: nothing says placeholder, even with the Treasury files missing.
// Invented deal inputs only.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { routeInvented } = require('./helpers/deal-engine-page.cjs');

const root = path.join(__dirname, '..');
const read = rel => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
const ORIGIN = 'http:/' + '/example.org';
const PDF_STUB = `
  window.__pdfs = [];
  window.jspdf = { jsPDF: function () {
    var doc = { text: [] };
    var api = {
      internal: { pageSize: { getWidth: function () { return 612; }, getHeight: function () { return 792; } }, getNumberOfPages: function () { return 1; } },
      text: function (t) { doc.text.push(Array.isArray(t) ? t.join(' ') : String(t)); return api; },
      textWithLink: function (t) { doc.text.push(String(t)); return api; },
      splitTextToSize: function (t) { return [String(t)]; },
      getTextWidth: function (t) { return String(t).length * 5; },
      save: function (name) { doc.name = name; window.__pdfs.push(doc); }
    };
    return new Proxy(api, { get: function (o, k) { if (k === 'then') return undefined; return k in o ? o[k] : function () { return api; }; } });
  } };`;

function latestDgs10(doc) {
  const obs = doc.series.DGS10.observations || doc.series.DGS10.data;
  for (let i = obs.length - 1; i >= 0; i--) {
    const n = Number(obs[i].value);
    if (obs[i].value !== '.' && obs[i].value !== '' && Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

async function open(browser, { treasury, typed }) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(PDF_STUB);
  await routeInvented(page, { origin: ORIGIN });
  if (treasury) {
    // Registered after the invented router, so these two real files win over its data/ 404.
    for (const rel of ['data/fred-data.json', 'data/policy/lihtc-assumptions.json']) {
      await page.route('**/' + rel, route => route.fulfill({ body: fs.readFileSync(path.join(root, rel)), contentType: 'application/json' }));
    }
  }
  await page.goto(ORIGIN + '/deal-calculator.html', { waitUntil: 'networkidle' });
  await page.evaluate(() => { const b = document.querySelector('.dcq-btn'); if (b && document.body.classList.contains('dcq-quick')) b.click(); });
  await page.waitForFunction(() => window.__DealCalc && window.__DealCalc.getResult());
  await page.selectOption('#dc-county-select', '08001');
  await page.waitForTimeout(600);
  if (typed) await page.fill('#dc-rate', typed);
  await page.evaluate(() => window.__DealCalc.recalculate());
  await page.waitForTimeout(300);
  const view = await page.evaluate(async () => {
    await window.__DealCalcShare.exportPdf();
    const pdf = window.__pdfs[window.__pdfs.length - 1];
    const el = document.getElementById('dc-rate');
    const note = document.getElementById('dc-perm-rate-placeholder');
    return { rate: el.value, note: note ? note.textContent : null, noteVisible: !!(note && note.offsetParent),
      assump: document.getElementById('dc-assump-rate').textContent, status: window.__DealCalc.getPermRateStatus(),
      snapshot: window.__DealCalcShare.buildSnapshot(), csv: window.__DealCalcShare.buildCsv(),
      prov: window.InputProvenance && window.InputProvenance.get(el), pdf: pdf ? pdf.text.join('\n') : null };
  });
  view.errors = errors;
  await page.close();
  return view;
}

const mortgageLine = pdf => (String(pdf).split('\n').find((l, i, a) => /^Mortgage rate:?$/.test(a[i - 1] || '')) || '');

async function run() {
  const bundled = chromium.executablePath();
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || (fs.existsSync(bundled) ? bundled : await require('puppeteer').executablePath());
  const browser = await chromium.launch({ headless: true, executablePath, args: ['--no-sandbox'] });
  let checks = 0;
  const ok = (c, m) => { assert.ok(c, m); checks++; };
  try {
    // Treasury files missing: the placeholder is said everywhere.
    const miss = await open(browser, {});
    ok(miss.errors.length === 0, 'no page errors: ' + miss.errors.join(' | '));
    const def = '6.5';
    ok(miss.rate === def, 'non-vacuous: the field still holds the placeholder ' + miss.rate);
    ok(miss.noteVisible && /did not load/.test(miss.note) && /^Placeholder rate, not sourced\./.test(miss.note), 'a visible note says the Treasury rate did not load: ' + miss.note);
    ok(miss.assump === '6.50% (placeholder, not sourced)', 'assumptions panel: ' + miss.assump);
    ok(miss.status.placeholder === true && miss.status.treasuryLoaded === false, 'status says placeholder, Treasury not loaded');
    ok(miss.snapshot.permRate && miss.snapshot.permRate.placeholder === true && /did not load/.test(miss.snapshot.permRate.reason), 'deal file carries permRate with the reason');
    ok(/"input\.rate\.basis","placeholder","Mortgage rate 6\.50%: placeholder, not sourced","The 10-year Treasury rate/.test(miss.csv), 'CSV row input.rate.basis');
    ok(/^6\.50% \(placeholder, not sourced: the 10-year Treasury rate did not load; enter your lender's rate\)$/.test(mortgageLine(miss.pdf)), 'PDF Main assumptions: ' + mortgageLine(miss.pdf));
    ok(miss.prov && miss.prov.status === 'needs-source', 'the field\'s source tag is Not yet verified: ' + (miss.prov && miss.prov.status));

    // Treasury files served: the rate is the one the files give, and nothing says placeholder (sabotage the other way).
    const t10 = latestDgs10(read('data/fred-data.json'));
    const spread = read('data/policy/lihtc-assumptions.json').permRateSpreadOverTreasury.spreadPct;
    ok(t10 > 0 && spread >= 0, 'the committed files give a 10-year value and a spread');
    const live = await open(browser, { treasury: true });
    ok(live.errors.length === 0, 'no page errors: ' + live.errors.join(' | '));
    ok(live.rate === (t10 + spread).toFixed(2), 'rate = latest DGS10 + stated spread: ' + live.rate + ' vs ' + (t10 + spread).toFixed(2));
    ok(live.note === null, 'no placeholder note when the Treasury rate loads');
    ok(live.assump === (t10 + spread).toFixed(2) + '%', 'assumptions panel shows the sourced rate: ' + live.assump);
    ok(live.snapshot.permRate.placeholder === false && !/input\.rate\.basis/.test(live.csv), 'deal file and CSV do not say placeholder');
    ok(mortgageLine(live.pdf) === (t10 + spread).toFixed(2) + '%', 'PDF rate line is the sourced rate: ' + mortgageLine(live.pdf));

    // A typed rate is the person's, even with the Treasury files missing.
    const typed = await open(browser, { typed: '7.10' });
    ok(typed.rate === '7.10' && typed.status.placeholder === false, 'a typed rate is not a placeholder');
    ok(typed.assump === '7.10%' && !/input\.rate\.basis/.test(typed.csv) && !/placeholder/.test(mortgageLine(typed.pdf)), 'nothing says placeholder for a typed rate');
    ok(!/placeholder/i.test(typed.note || ''), 'the note no longer calls a typed rate a placeholder: ' + typed.note);
  } finally {
    await browser.close();
  }
  console.log('deal-perm-rate-placeholder: PASS (' + checks + ' checks; invented deal, real Treasury files)');
}
run().catch(e => { console.error(e); process.exit(1); });
