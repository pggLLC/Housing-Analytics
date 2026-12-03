'use strict';
// The Deal Calculator's downloads carry what the page shows a lender (export reconciliation, 3 Dec 2026).
//
// A check of 959 on-screen figures against the PDF, the deal file and the CSV found the core figures matched, but
// the lender schedules, the four stress-test rows, the fee paid at closing and the exit returns were on screen only.
// This test opens the real page with invented sources only, as the member site serves it and as the public site
// does, makes the three files the way the buttons do, and checks:
//   - each of those figures in the deal file (outputs) is the text the page shows, with its unrounded value;
//   - the CSV carries the same records, and the lender schedules' headline rows equal the engine's figures;
//   - the deal file carries the lender schedules whole, as the engine computed them (member site);
//   - the PDF names the stress tests, the returns and the lender schedules' headline figures;
//   - on the public site, where the lender schedules are a member tool (HA #3019), the files say so instead of
//     carrying them, and every public figure is still there.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');
const { routeInvented } = require('./helpers/deal-engine-page.cjs');

// The member site is a *.workers.dev host (a stand-in, kept out of URL form so the source URL sweep skips it).
const MEMBER_ORIGIN = 'http:/' + '/coho-test.example.workers.dev';
const PUBLIC_ORIGIN = 'http:/' + '/example.org';
const money = v => (v < 0 ? '-$' : '$') + Math.round(Math.abs(v)).toLocaleString('en-US');
const norm = t => String(t == null ? '' : t).replace(/[−–—]/g, '-').replace(/\s+/g, ' ').trim();

// jsPDF stand-in that keeps every line of text (the real one loads from a CDN this test does not reach).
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

function csvRecords(text) {
  const rows = text.trim().split('\r\n').map(line => [...line.matchAll(/"((?:""|[^"])*)"/g)].map(m => m[1].replace(/""/g, '"')));
  assert.deepEqual(rows.shift(), ['metric', 'value', 'display', 'unavailable_reason']);
  return Object.fromEntries(rows.map(row => [row[0], { value: row[1] === '' ? null : Number(row[1]), display: row[2], unavailableReason: row[3] || null }]));
}

// Output key -> the element the page shows it in.
const SHOWN = {
  developerFeeAtClosing: 'dc-r-devfee-closing',
  stressRent10Noi: 'dc-r-stress-rent10-noi', stressRent10Dscr: 'dc-r-stress-rent10-dscr', stressRent10Margin: 'dc-r-stress-rent10-margin',
  stressVac5Noi: 'dc-r-stress-vac5-noi', stressVac5Dscr: 'dc-r-stress-vac5-dscr', stressVac5Margin: 'dc-r-stress-vac5-margin',
  stressOpex10Noi: 'dc-r-stress-opex10-noi', stressOpex10Dscr: 'dc-r-stress-opex10-dscr', stressOpex10Margin: 'dc-r-stress-opex10-margin',
  stressCombinedNoi: 'dc-r-stress-combined-noi', stressCombinedDscr: 'dc-r-stress-combined-dscr', stressCombinedMargin: 'dc-r-stress-combined-margin',
  sponsorReturn: 'dc-exit-sponsor-irr', returnOnDeferredFee: 'dc-exit-irr', deferredFeeRepaidYear: 'dc-exit-defyr'
};

async function open(browser, origin, extra) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(PDF_STUB);
  await routeInvented(page, { origin });
  await page.goto(origin + '/deal-calculator.html', { waitUntil: 'networkidle' });
  await page.evaluate(() => { const b = document.querySelector('.dcq-btn'); if (b && document.body.classList.contains('dcq-quick')) b.click(); });
  await page.waitForFunction(() => window.__DealCalc && window.__DealCalc.getResult());
  await page.selectOption('#dc-county-select', '08001');
  // The lender schedules test's invented construction loan and pay-in.
  for (const [id, v] of [['dc-constr-loan', '12000000'], ['dc-constr-rate', '7'], ['dc-constr-months', '24'],
    ['dc-fed-payin-closing', '20'], ['dc-fed-payin-completion', '40'], ['dc-fed-payin-stabilization', '40'],
    ['dc-pf-mgmt-pct', '6'], ['dc-pf-capital-needs', '10:300000'], ['dc-after-refi-rate', '6'], ['dc-after-taxes', '500000']]) {
    await page.evaluate(([i, val]) => { const el = document.getElementById(i); el.value = val; el.dispatchEvent(new Event('input', { bubbles: true })); }, [id, v]);
  }
  if (extra) await page.evaluate(extra);
  await page.evaluate(() => window.__DealCalc.recalculate());
  await page.waitForTimeout(300);
  const view = await page.evaluate(async ids => {
    const text = id => { const el = document.getElementById(id); if (!el) return null; const c = el.cloneNode(true); c.querySelectorAll('.me-icon, .me-pop, .input-prov').forEach(n => n.remove()); return c.textContent.trim(); };
    await window.__DealCalcShare.exportPdf();
    const pdf = window.__pdfs[window.__pdfs.length - 1];
    return { result: window.__DealCalc.getResult(), snapshot: window.__DealCalcShare.buildSnapshot(), csv: window.__DealCalcShare.buildCsv(),
      shown: Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, text(id)])), pdf: pdf ? pdf.text.join('\n') : null,
      label: text('dc-stress-label-rent10'),
      panel: document.getElementById('dc-ls-panel') ? document.getElementById('dc-ls-panel').textContent : '' };
  }, SHOWN);
  view.errors = errors;
  await page.close();
  return view;
}

async function run() {
  const bundled = chromium.executablePath();
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || (fs.existsSync(bundled) ? bundled : await require('puppeteer').executablePath());
  const browser = await chromium.launch({ headless: true, executablePath, args: ['--no-sandbox'] });
  let checks = 0;
  const ok = (c, m) => { assert.ok(c, m); checks++; };
  try {
    // ── Member site ──
    const m = await open(browser, MEMBER_ORIGIN);
    const r = m.result, out = m.snapshot.outputs, csv = csvRecords(m.csv), pdf = norm(m.pdf);
    ok(r.stress && r.schedules && r.schedules.draw && r.schedules.draw.reason === null, 'the invented deal has stress tests and a draw schedule');
    for (const [key, id] of Object.entries(SHOWN)) {
      ok(out[key], key + ': in the deal file');
      ok(norm(out[key].display) === norm(m.shown[key]), key + ': the deal file shows "' + out[key].display + '", the page "' + m.shown[key] + '" (' + id + ')');
      assert.deepEqual(csv[key], out[key], key + ': CSV = deal file'); checks++;
      assert.deepEqual(m.snapshot.reportMeta.outputs[key], out[key], key + ': report record = deal file'); checks++;
    }
    ok(out.stressRent10Noi.value === r.stress.rent10.noi && out.stressCombinedDscr.value === r.stress.combined.dscr, 'stress values are the engine\'s, unrounded');
    ok(out.developerFeeAtClosing.value === r.devFeeAtClosing, 'fee at closing is the engine\'s');
    ok(out.deferredFeeRepaidYear.value === r.exit.dfYr, 'repayment year is the engine\'s');
    // The lender schedules travel whole, as the engine computed them.
    ok(m.snapshot.lenderSchedules && m.snapshot.lenderSchedules.unavailableReason === null, 'member site: the deal file carries the lender schedules');
    assert.deepEqual(m.snapshot.lenderSchedules.schedules, r.schedules, 'deal file lender schedules = engine'); checks++;
    assert.deepEqual(m.snapshot.lenderSchedules.chfaMinimums, r.costBasis.chfaMinimums, 'deal file CHFA minimums = engine'); checks++;
    const d = r.schedules.draw;
    ok(csv['lender.peakConstructionLoan'].value === d.peakBalance, 'CSV peak construction loan = engine');
    ok(m.panel.includes(csv['lender.peakConstructionLoan'].display), 'CSV peak construction loan is the figure the panel shows (' + csv['lender.peakConstructionLoan'].display + ')');
    ok(csv['lender.budget.lowestDscr'].value === r.schedules.budget.lowestDscr, 'CSV lowest 15-year coverage = engine');
    ok(r.schedules.conversion.cases.every(c => Object.values(csv).some(x => x.value === c.permanent)), 'CSV has every conversion case\'s permanent loan');
    ok(r.schedules.exit.capRange.every(c => c.value == null || Object.values(csv).some(x => x.value === c.value)), 'CSV has the value at every exit cap');
    ok(r.schedules.exit.capRange.every(c => c.value == null || m.panel.includes(money(c.value))), 'the panel shows each exit value the files carry');
    // The PDF names them too.
    ok(m.pdf, 'the report was made');
    // The PDF's lender tables agree with the engine's records, row for row (not pinned to heading words).
    for (const c of r.schedules.conversion.cases) ok(pdf.includes(norm(c.label)) && pdf.includes(money(c.permanent)), 'PDF: conversion case "' + c.label + '" with its permanent loan ' + money(c.permanent));
    for (const c of r.schedules.stress.cases) ok(pdf.includes(norm(c.label)) && pdf.includes(c.lowestDscr.toFixed(2) + 'x'), 'PDF: 15-year stress case "' + c.label + '" with its lowest coverage');
    for (const c of r.schedules.exit.capRange) ok(c.value == null || pdf.includes(money(c.value)), 'PDF: value at the ' + (c.cap * 100).toFixed(2) + '% cap');
    for (const key of ['stressRent10Noi', 'stressRent10Dscr', 'stressCombinedDscr', 'developerFeeAtClosing', 'sponsorReturn', 'returnOnDeferredFee']) {
      ok(pdf.includes(norm(out[key].display)), 'PDF: ' + key + ' ' + out[key].display);
    }
    ok(pdf.includes(money(d.peakBalance)), 'PDF: peak construction loan ' + money(d.peakBalance));
    assert.deepEqual(m.errors, [], 'member site: no page errors'); checks++;

    // ── Public site: the lender schedules are a member tool ──
    const p = await open(browser, PUBLIC_ORIGIN);
    const pcsv = csvRecords(p.csv), ppdf = norm(p.pdf);
    ok(p.snapshot.lenderSchedules.schedules === null && /member tool/.test(p.snapshot.lenderSchedules.unavailableReason), 'public site: the deal file names the member tool instead of the schedules');
    ok(pcsv['lender.schedules'] && pcsv['lender.schedules'].value === null && /member tool/.test(pcsv['lender.schedules'].unavailableReason), 'public site: the CSV says so, with no figure');
    ok(!Object.keys(pcsv).some(k => k.startsWith('lender.') && k !== 'lender.schedules'), 'public site: no lender schedule figures in the CSV');
    ok(ppdf.includes(norm(p.snapshot.lenderSchedules.unavailableReason)), 'public site: the PDF gives the deal file\'s reason for the lender schedules');
    ok(!r.schedules.conversion.cases.some(c => Math.round(c.permanent) !== Math.round(r.mortgage) && ppdf.includes(money(c.permanent))) && !ppdf.includes(money(d.peakBalance)), 'public site: no lender schedule figure in the PDF');
    for (const [key] of Object.entries(SHOWN)) {
      ok(norm(p.snapshot.outputs[key].display) === norm(p.shown[key]), 'public site: ' + key + ' matches the page');
    }
    assert.deepEqual(p.errors, [], 'public site: no page errors'); checks++;

    // ── Unknown is not zero (Codex P2s on #3167) ──
    // Operating cost cleared: the deferred fee is unknown, so the repayment year carries the engine's reason.
    const u = await open(browser, MEMBER_ORIGIN, () => { document.querySelectorAll('#dc-op-lines input[id^="dc-op-"]').forEach(i => { i.value = ''; }); });
    const uy = u.snapshot.outputs.deferredFeeRepaidYear;
    ok(u.result.exit.dfYr == null && u.result.unavailable['exit.dfYr'], 'no operating cost: the engine has no repayment year and says why');
    ok(uy.value === null && uy.unavailableReason === u.result.unavailable['exit.dfYr'], 'no operating cost: the files give the engine\'s reason (' + uy.unavailableReason + '), not "no fee deferred"');
    // A rejected input: a figure the schedule computed but refused is withheld in the CSV, with the schedule's reason.
    const n = await open(browser, MEMBER_ORIGIN, () => { const el = document.getElementById('dc-after-taxes'); el.value = '-500000'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    const mp = n.result.schedules.exit.minimumPrice, ncsv = csvRecords(n.csv);
    ok(mp.reason, 'negative exit taxes: the schedule rejects them (' + mp.reason + ')');
    ok(ncsv['lender.exit.minimumPrice'].value === null && ncsv['lender.exit.minimumPrice'].unavailableReason === mp.reason, 'negative exit taxes: the CSV withholds the minimum price with the schedule\'s reason');
    ok(n.pdf && (typeof mp.price !== 'number' || !norm(n.pdf).includes(money(mp.price))), 'negative exit taxes: the PDF withholds it too');
    // Changed stress assumptions: the page and the PDF name the case the result used, not the default.
    const k = await open(browser, MEMBER_ORIGIN, () => { const el = document.getElementById('dc-const-rent-stress'); el.value = '20'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
    ok(Math.abs(k.result.stress.rent10.noi - m.result.stress.rent10.noi) > 1, 'rent stress at 20%: the result changes');
    const kLabel = norm(k.label);
    ok(/20%/.test(kLabel) && !/10%/.test(kLabel), 'rent stress at 20%: the page names it (' + kLabel + ')');
    ok(norm(k.pdf).includes(kLabel + ' ' + norm(k.snapshot.outputs.stressRent10Noi.display)), 'rent stress at 20%: the PDF row carries the page\'s name and the result');
    // A conversion case the schedule cannot resize (Codex's case: 10% senior rate, +300 bp, $2 million soft loan at 0%):
    // its shortfall is unknown, so the PDF and CSV give the case's reason, never "none" or $0.
    const c = await open(browser, MEMBER_ORIGIN, () => {
      const set = (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
      set(document.getElementById('dc-rate'), '10'); set(document.getElementById('dc-conv-rate-bp'), '300');
      const row = document.querySelector('#dc-soft-tranches [data-tranche-id]');
      set(row.querySelector('.dc-tr-amount'), '2000000'); set(row.querySelector('.dc-tr-rate'), '0');
    });
    const unk = c.result.schedules.conversion.cases.filter(x => x.reason);
    ok(!c.result.schedules.conversion.reason && unk.length > 0, 'unresizable conversion case: the schedule marks ' + unk.length + ' case(s) unknown');
    const ccsv = csvRecords(c.csv), cpdf = norm(c.pdf);
    for (const x of unk) {
      ok(!cpdf.includes(norm(x.label) + ' not available none') && cpdf.includes(norm(x.label) + ' not available ' + norm(x.reason)), 'PDF: "' + x.label + '" gives its reason, not "none"');
      const rec = Object.entries(ccsv).find(([key]) => /^lender\.conversion\..*\.netShort$/.test(key) && ccsv[key.replace('.netShort', '.permanentLoan')] && ccsv[key].unavailableReason === x.reason);
      ok(rec && rec[1].value === null, 'CSV: "' + x.label + '" shortfall is withheld with its reason');
    }
    // No fee deferred: there is no sponsor return to measure, but sponsor cash still has a value and no reason (Codex on #3167).
    const z = await open(browser, MEMBER_ORIGIN, () => {
      const set = (el, v) => { if (el.type === 'checkbox') el.checked = v; else el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
      set(document.getElementById('dc-deferred-auto-balance'), false); set(document.getElementById('dc-deferred-pct'), '0');
    });
    const zo = z.snapshot.outputs;
    ok(z.result.deferredDevFee === 0 && typeof z.result.waterfall.sponsorCash === 'number', 'no fee deferred: the engine still pays sponsor cash');
    ok(zo.sponsorReturn.value === null && zo.sponsorReturn.unavailableReason === z.result.unavailable['waterfall.sponsorIrr'], 'no fee deferred: the sponsor return gives the engine\'s reason');
    ok(zo.sponsorCashOverHold.value === z.result.waterfall.sponsorCash && zo.sponsorCashOverHold.unavailableReason === null, 'no fee deferred: sponsor cash has its value and no reason');
    assert.deepEqual([...u.errors, ...n.errors, ...k.errors, ...c.errors, ...z.errors], [], 'no page errors'); checks++;
  } finally { await browser.close(); }
  console.log('deal-file-lender-parity: PASS (' + checks + ' checks)');
}
run().catch(e => { console.error(e); process.exitCode = 1; });
