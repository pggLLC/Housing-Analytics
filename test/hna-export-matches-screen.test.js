'use strict';
const { createJsPdfMock } = require('./helpers/jspdf-mock.cjs');
/*
 * The same figure for the same place shows the same value, label, source and
 * year on the page, in the PDF and in the Excel workbook (finish line PC-1),
 * and a missing figure is never written as 0 or dropped (PC-3).
 *
 * Built on the real page (housing-needs-assessment.html), the real page
 * renderer (hna-renderers.js renderSnapshot, renderQctLayer, renderDdaLayer),
 * the real need reconciliation (hna-controller.js buildNeedReconciliation) and
 * the real data files, for Mesa County (08077) and Fruita (0828745). Each
 * export value is asserted equal to what the page shows, read from the same
 * source object, not to a copied string.
 *
 * Defects this pins (all on main before this test):
 *   - the workbook Summary read snapshot fields that do not exist
 *     (medianRent, rentBurdened30Plus, meanCommuteMin), so rent, rent burden
 *     and commute were missing from Excel while the page and PDF showed them;
 *   - `m.ami_gap_60pct || null` turned a real 0 gap into a blank (Mesa);
 *   - the PDF/CSV called the <=30% AMI rental shortfall a "Total housing gap";
 *   - the sources table printed a literal "LEHD WAC 2021" against 2023 data;
 *   - chart sheet names carried the methodology popover's info glyph;
 *   - the workbook had no AMI gap, LIHTC, QCT or DDA rows at all.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('./helpers/jsdom-page.cjs');

const ROOT = path.resolve(__dirname, '..');
const CENSUS_GAP_NOTE = 'renter households minus rentals priced for them (Census; counts every cheap rental as available; 0 = none short)';
const CENSUS_SHORT_NOTE = 'renter households minus rentals priced for them, never lower than the count at a lower income, because homes priced higher cost too much for poorer renters (Census; counts every cheap rental as available; 0 = none short)';
const CENSUS_RAW_NOTE = 'raw Census difference at this band alone, before the never-falls rule; it can fall as income rises, so it is not the homes-short count';
// The page's never-falls rule, worked here from the gap file's households and homes (not its signed field, and not
// the export's code): the shown count at a band is the largest max(0, households - homes) at or below it, 40% and
// 70% included; a band whose own ranking count is missing stays missing.
function shownShort(geoid, band) {
  const own = rankOf(geoid).metrics['ami_gap_' + band + 'pct'];
  if (own == null) return null;
  const file = geoid.length === 7 ? readJson('data/co_ami_gap_by_place.json').places[geoid]
    : readJson('data/co_ami_gap_by_county.json').counties.find((c) => c.fips === geoid);
  let most = own;
  for (const b of ['30', '40', '50', '60', '70', '80', '100']) {
    if (+b > +band) continue;
    const lower = ['30', '50', '60', '80'].includes(b) ? rankOf(geoid).metrics['ami_gap_' + b + 'pct'] : null;
    if (lower != null && lower > most) most = lower;
    if (file && file.households_le_ami_pct[b] != null && file.units_priced_affordable_le_ami_pct[b] != null) {
      most = Math.max(most, Math.max(0, file.households_le_ami_pct[b] - file.units_priced_affordable_le_ami_pct[b]));
    }
  }
  return most;
}
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

function freshRequire(relPath) {
  const abs = path.join(ROOT, relPath);
  delete require.cache[require.resolve(abs)];
  return require(abs);
}

let failures = 0;
let checks = 0;
async function test(name, fn) {
  try { await fn(); checks += 1; console.log('  ok  ' + name); } catch (e) {
    failures += 1;
    console.error('  FAIL ' + name + '\n       ' + (e && e.message ? e.message : e));
  }
}

// ── Browser environment on the real page ─────────────────────────────────
const html = fs.readFileSync(path.join(ROOT, 'housing-needs-assessment.html'), 'utf8');
const dom = new JSDOM(html, { url: 'http://localhost/housing-needs-assessment.html' });
global.window = dom.window;
global.document = dom.window.document;
global.location = dom.window.location;
Object.defineProperty(global, 'navigator', { value: dom.window.navigator, configurable: true });
global.URLSearchParams = dom.window.URLSearchParams;
global.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
const origAdd = dom.window.document.addEventListener.bind(dom.window.document);
dom.window.document.addEventListener = function (type, l, o) {
  if (type === 'DOMContentLoaded') return undefined;
  return origAdd(type, l, o);
};
window.requestAnimationFrame = (fn) => setTimeout(fn, 0);
global.requestAnimationFrame = window.requestAnimationFrame;
window.HTMLCanvasElement.prototype.getContext = function () { return { canvas: this }; };
window.HTMLCanvasElement.prototype.toDataURL = function () { return 'data:image/png;base64,'; };
window.HTMLAnchorElement.prototype.click = function () {};
window.APP_CONFIG = { DATA_VERSION: 'test' };
// A test may stand a modified data file in for the real one (by path).
const FETCH_OVERRIDES = {};
// A test may hold a data file back until it releases it (a slow network).
const FETCH_DELAYS = {};
window.fetch = async function (url) {
  const rel = String(url).replace(/^https?:\/\/[^/]+\//, '').replace(/^\//, '').split('?')[0];
  if (FETCH_DELAYS[rel]) await FETCH_DELAYS[rel];
  if (FETCH_OVERRIDES[rel] !== undefined) {
    const text = JSON.stringify(FETCH_OVERRIDES[rel]);
    return { ok: true, status: 200, json: async () => JSON.parse(text), text: async () => text };
  }
  const abs = path.join(ROOT, rel);
  if (rel.startsWith('data/') && fs.existsSync(abs)) {
    const text = fs.readFileSync(abs, 'utf8');
    return { ok: true, status: 200, json: async () => JSON.parse(text), text: async () => text };
  }
  return { ok: false, status: 404, json: async () => null, text: async () => '' };
};
global.fetch = window.fetch;
// The county PDF's ten-year lead shares the place page's engine (hub/hna-dola.js), as the place page loads it.
window.LabHnaDola = require('../hub/hna-dola.js');
window.fetchWithTimeout = (u) => window.fetch(u);
global.fetchWithTimeout = window.fetchWithTimeout;

let capturedBlob = null;
window.URL.createObjectURL = (b) => { capturedBlob = b; return 'blob:test'; };
window.URL.revokeObjectURL = () => {};
global.URL = window.URL;
global.Blob = window.Blob;

// One chart on the page, under a heading that carries the real methodology
// popover (js/components/methodology-popover.js), which puts "ℹ️ Methodology"
// and its whole body inside the <h2>.
const chartCanvas = document.getElementById('chartTenure');
global.Chart = window.Chart = class { constructor() {} destroy() {} };
window.Chart.instances = {
  0: { canvas: chartCanvas, data: { labels: ['Owner', 'Renter'], datasets: [{ label: 'Share', data: [70, 30] }] }, config: { type: 'bar' } },
};

// Shared strict jsPDF mock: every printed string is kept in order.
const pdf = createJsPdfMock();
const pdfText = pdf.text;
window.jspdf = { jsPDF: pdf.jsPDF };

// ExcelJS stub: sheets by name, rows as the objects passed to addRow.
let sheets = {};
window.ExcelJS = global.ExcelJS = { Workbook: class {
  addWorksheet(name) {
    const rows = [];
    const byN = {};
    const ws = { name, rows, byN, columns: [], addRow: (o) => { rows.push(o); return { font: {} }; },
      getRow: (n) => (byN[n] = byN[n] || { font: {}, fill: {}, values: [] }), getColumn: () => ({}), getCell: () => ({ font: {} }) };
    sheets[name] = ws;
    return ws;
  }
  get xlsx() { return { writeBuffer: async () => new ArrayBuffer(0) }; }
} };

freshRequire('js/transit-zone.js');
freshRequire('js/hna/hna-utils.js');
freshRequire('js/hna/hna-renderers.js');
freshRequire('js/components/methodology-popover.js');
freshRequire('js/hna/hna-export.js');
freshRequire('js/hna/hna-controller.js');

window.MethodologyPopover.attach('#hnaH2Tenure', { what: 'Share of occupied housing units that are owner- vs renter-occupied.', source: 'ACS DP04' });

const warned = [];
const realWarn = console.warn;
console.warn = (...a) => warned.push(a.map(String).join(' '));

// ── Data ───────────────────────────────────────────────────────────────
const rankingIndex = readJson('data/hna/ranking-index.json');
const rankRows = Array.isArray(rankingIndex.rankings) ? rankingIndex.rankings : Object.values(rankingIndex.rankings);
const rankOf = (g) => rankRows.find((r) => r.geoid === g);
const countyLehd = readJson('data/hna/lehd/08077.json');
const placeLehd = readJson('data/hna/place-lehd.json').places;

const CASES = [
  { geoid: '08077', geoType: 'county', county: '08077', lehd: () => countyLehd, qct: { features: [{}, {}] }, dda: null },
  { geoid: '0828745', geoType: 'place', county: '08077', lehd: () => placeLehd['0828745'].lehd,
    qct: { features: [], unavailableReason: 'data/qct-colorado.json and the HUD QCT service both failed to load' },
    dda: { features: [], unavailableReason: 'data/dda-colorado.json and the HUD DDA service both failed to load' } },
];

// The stop file is dated; judge it the day after its build so the panel
// renders figures, not "stale", whatever day the suite runs.
const tzByGeo = readJson('data/hna/transit-zone-by-geography.json');
const tzMapStatus = readJson('data/policy/thiz-map-status.json');
const TZ_FRESH = new Date(Date.parse(tzByGeo.meta.stops_generated) + 86400e3);
const Contract = require(path.join(ROOT, 'js/workflow/recommendation-contract.js'));

function pageText(id) { return document.getElementById(id).textContent.trim(); }
function isBlank(t) { return t === '' || t === '—'; }
function pdfPlain(t) {
  return String(t).replace(/≤/g, '<=').replace(/×/g, 'x').replace(/[‘’]/g, "'")
    .replace(/[—–]/g, '-').replace(/−/g, '-');
}
function summaryRow(label) { return sheets.Summary.rows.find((r) => r.k === label); }

async function exportAll(c) {
  const summary = readJson(`data/hna/summary/${c.geoid}.json`);
  const R = window.HNARenderers;
  const S = window.HNAState;
  R.clearStats();
  S.state.contextCounty = c.county;
  S.state.current = { geoid: c.geoid, geoType: c.geoType, profile: summary.acsProfile };
  const geoType = document.getElementById('geoType');
  const geoSelect = document.getElementById('geoSelect');
  geoType.innerHTML = `<option value="${c.geoType}" selected>${c.geoType}</option>`;
  geoSelect.innerHTML = `<option value="${c.geoid}" selected>${summary.geo.label}</option>`;
  geoType.value = c.geoType;
  geoSelect.value = c.geoid;

  // What the page renders, by the page's own renderers.
  R.renderSnapshot(summary.acsProfile, summary.acsS0801 || null, summary.geo.label, null);
  R.renderQctLayer(c.qct);
  if (c.dda) R.renderDdaLayer(c.county, c.dda, { type: c.geoType, name: summary.geo.label });
  await R.renderTransitZonePanel(c.geoid, c.tzNow || TZ_FRESH);
  // An invented page state, set after the page's own renderers have run.
  if (c.afterRender) c.afterRender();
  // HUD's count of homes short, by the page's own renderer (the controller
  // passes the same file).
  R.renderChasAvailableShortfall(readJson('data/hna/chas_affordable_available.json'), { type: c.geoType, geoid: c.geoid });
  // The controller caches the LEHD blob it rendered under this key (hna-controller.js).
  window.__HNA_LEHD_CACHE = { [c.geoid]: c.lehd() };

  // What the page's need reconciliation shows for the existing gap: it reads
  // housing_gap_units from the jurisdiction digest.
  const digest = readJson(`data/hna/jurisdiction-metrics-digest/${c.geoid}.json`);
  const g = digest.metrics.housing_gap_units;
  const rec = window.HNAController.buildNeedReconciliation({
    endYear: 2044, usedUnits: null, basis: null, growthUnits: null, workforceUnits: null,
    existingGapUnits: g && typeof g === 'object' ? g.value : g,
  });

  sheets = {};
  pdfText.length = 0;
  await window.HNAExport.exportPdf('t.pdf');
  pdf.assertSupported();
  const data = window.__HNA_buildReportData();
  await window.__HNA_exportExcel(data, 't.xlsx');
  window.__HNA_exportCsv(data, 't.csv');
  const csv = await capturedBlob.text();
  const csvRows = csv.split('\r\n').map((line) => (line.match(/"((?:[^"]|"")*)"/g) || []).map((f) => f.slice(1, -1).replace(/""/g, '"')));
  return { summary, data, rec, csvRows, pdf: pdfText.slice() };
}

(async function main() {

  for (const c of CASES) await exportAll(c);

  await test('the exports completed without falling back', async () => {
    const bad = warned.filter((w) => /export failed|falling back/i.test(w));
    assert.deepStrictEqual(bad, [], 'an export fell back: ' + bad.join(' | '));
  });

  for (const c of CASES) {
    const label = `${c.geoType} ${c.geoid}`;

    await test(`${label}: every page stat card is a Summary row, with the page's label and value`, async () => {
      const r = await exportAll(c);
      const cards = [
        ['statPop'], ['statMhi'], ['statHomeValue'], ['statRent'], ['statTenure'],
        ['statRentBurden'], ['statIncomeNeed'], ['statCommute'], ['statBaseUnits'],
      ];
      let shown = 0;
      for (const [id] of cards) {
        const card = document.getElementById(id).closest('.stat');
        const pageLabel = card.querySelector('.k').textContent.trim();
        const row = summaryRow(pageLabel);
        assert(row, `the Summary has no row labelled "${pageLabel}" (the page's card label)`);
        const onPage = pageText(id);
        if (isBlank(onPage)) {
          assert.strictEqual(row.v, 'Unavailable', `"${pageLabel}" is blank on the page but ${JSON.stringify(row.v)} in Excel`);
          assert(row.n && row.n.length > 10, `"${pageLabel}" is Unavailable with no reason`);
        } else {
          shown += 1;
          assert.strictEqual(row.v, onPage, `"${pageLabel}": page ${JSON.stringify(onPage)}, Excel ${JSON.stringify(row.v)}`);
          assert(r.pdf.includes(pdfPlain(onPage)) || pageLabel === 'Current housing units' || pageLabel.startsWith('Rent burdened'),
            `"${pageLabel}": the PDF does not print the page's ${JSON.stringify(onPage)}`);
        }
      }
      assert(shown >= 6, `only ${shown} stat cards rendered — the fixture did not exercise the renderer`);
    });

    await test(`${label}: rent, rent burden and commute reach Excel when the source field exists`, async () => {
      const r = await exportAll(c);
      const p = r.summary.acsProfile;
      const s = r.summary.acsS0801 || {};
      const need = [
        ['statRent', p.DP04_0134E],
        ['statRentBurden', p.DP04_0141PE != null ? p.DP04_0141PE : p.DP04_0142PE],
        ['statCommute', s.S0801_C01_046E],
      ];
      for (const [id, src] of need) {
        if (src == null) continue;
        const pageLabel = document.getElementById(id).closest('.stat').querySelector('.k').textContent.trim();
        const row = summaryRow(pageLabel);
        assert(row && row.v !== 'Unavailable' && row.v != null && row.v !== '',
          `"${pageLabel}" has source data (${src}) but Excel shows ${row ? JSON.stringify(row.v) : 'no row'}`);
      }
    });

    await test(`${label}: the Census homes short in the PDF, CSV and workbook follow the page's never-falls rule`, async () => {
      const r = await exportAll(c);
      const pairs = ['30', '50', '60', '80'].map((t) => ['Homes short, ≤' + t + '% AMI (Census): ' + CENSUS_SHORT_NOTE, shownShort(c.geoid, t)]);
      for (let i = 1; i < pairs.length; i++) {
        if (pairs[i][1] != null && pairs[i - 1][1] != null) assert(pairs[i][1] >= pairs[i - 1][1], 'the expected values fall: ' + JSON.stringify(pairs));
      }
      for (const [lab, want] of pairs) {
        const row = summaryRow(lab);
        assert(row, `the workbook has no "${lab}" row`);
        if (want == null) {
          assert.strictEqual(row.v, 'Unavailable', `${lab}: absent in the data but ${JSON.stringify(row.v)} in Excel`);
          continue;
        }
        assert.strictEqual(row.v, want, `${lab}: page rule ${want}, Excel ${JSON.stringify(row.v)}`);
        const disp = Number(want).toLocaleString('en-US');
        const csvRow = r.csvRows.find((x) => x[0] === lab);
        assert(csvRow && csvRow[1] === disp, `${lab}: page rule ${want}, CSV ${csvRow ? JSON.stringify(csvRow[1]) : 'no row'}`);
        const i = r.pdf.indexOf(lab.replace(/≤/g, '<='));
        assert(i !== -1 && r.pdf[i + 1] === disp, `${lab}: page rule ${want}, PDF ${i === -1 ? 'no row' : JSON.stringify(r.pdf[i + 1])}`);
      }
    });

    await test(`${label}: the raw Census difference stays in the workbook and CSV, labelled raw, and a 0 stays 0; the PDF leaves it out`, async () => {
      const r = await exportAll(c);
      const m = rankOf(c.geoid).metrics;
      const pairs = ['30', '50', '60', '80'].map((t) => ['Census difference, ≤' + t + '% AMI: ' + CENSUS_RAW_NOTE, m['ami_gap_' + t + 'pct']]);
      assert(!r.pdf.some((x) => typeof x === 'string' && x.startsWith('Census difference, ')), 'the PDF prints a raw Census difference as a row');
      for (const [lab, want] of pairs) {
        const row = summaryRow(lab);
        assert(row, `the workbook has no "${lab}" row`);
        if (want == null) {
          assert.strictEqual(row.v, 'Unavailable', `${lab}: absent in the data but ${JSON.stringify(row.v)} in Excel`);
          assert(row.n, `${lab}: Unavailable without a reason`);
          continue;
        }
        assert.strictEqual(row.v, want, `${lab}: data ${want}, Excel ${JSON.stringify(row.v)}`);
        const disp = Number(want).toLocaleString('en-US');
        const csvRow = r.csvRows.find((x) => x[0] === lab);
        assert(csvRow && csvRow[1] === disp, `${lab}: data ${want}, CSV ${csvRow ? JSON.stringify(csvRow[1]) : 'no row'}`);
      }
    });

    await test(`${label}: the <=30% AMI shortfall carries the page's name and the page's number`, async () => {
      const r = await exportAll(c);
      const existing = r.rec.rows.find((x) => x.key === 'existing');
      assert(/≤30% AMI/.test(existing.counts), 'the page no longer defines its existing-shortfall row as <=30% AMI; update the export label with it');
      const row = sheets.Summary.rows.find((x) => typeof x.k === 'string' && x.k.startsWith(existing.label));
      assert(row, `the workbook has no row named for the page's "${existing.label}"`);
      assert(/≤30% AMI/.test(row.k), `the export label "${row.k}" does not say <=30% AMI, as the page does`);
      assert(!/total housing gap/i.test(row.k), 'the <=30% AMI rental gap is still called a total housing gap');
      const want = existing.units === null ? 'Unavailable' : existing.units;
      assert.strictEqual(row.v, want, `page shows ${want}, Excel ${JSON.stringify(row.v)}`);
      const pdfLabel = pdfPlain(row.k);
      const i = r.pdf.indexOf(pdfLabel);
      assert(i !== -1, `the PDF has no "${pdfLabel}" row`);
      assert(!r.pdf.some((t) => /total housing gap/i.test(t)), 'the PDF still says "Total housing gap"');
      assert(!r.csvRows.some((x) => /total housing gap/i.test(x[0] || '')), 'the CSV still says "Total Housing Gap"');
    });

    await test(`${label}: the LODES year is the data's wacYear in the PDF, CSV and workbook`, async () => {
      const r = await exportAll(c);
      const year = String(countyLehd.wacYear);
      assert(/^\d{4}$/.test(year), 'the county LEHD file has no wacYear');
      const lehdRow = summaryRow('LEHD workplace');
      assert(lehdRow && String(lehdRow.v).includes(year), `Excel LEHD source ${lehdRow ? JSON.stringify(lehdRow.v) : 'missing'}; data wacYear ${year}`);
      const i = r.pdf.indexOf('LEHD workplace');
      assert(i !== -1 && r.pdf[i + 1].includes(year), `PDF LEHD source ${i === -1 ? 'missing' : JSON.stringify(r.pdf[i + 1])}; data wacYear ${year}`);
      const csvRow = r.csvRows.find((x) => x[0] === 'LEHD WAC');
      assert(csvRow && csvRow[1].includes(year), `CSV LEHD ${csvRow ? JSON.stringify(csvRow[1]) : 'missing'}; data wacYear ${year}`);
      assert(!r.pdf.some((t) => /LEHD WAC 2021/.test(t)), 'the PDF still prints the literal LEHD WAC 2021');
    });

    await test(`${label}: the ACS period is the loaded profile's, in the JSON, CSV, PDF and workbook`, async () => {
      // Evening practitioner QA, 3 Nov 2026: the label must follow the loaded
      // profile. Since the 4 Nov 2026 decision every county and town loads the
      // 5-year, so Mesa and Fruita both pin the 2020-2024 5-year.
      const r = await exportAll(c);
      const p = r.summary.acsProfile;
      const want = p._acsSeries === 'acs1' ? 'ACS 1-Year ' + p._acsYear : 'ACS 5-Year ' + (p._acsYear - 4) + '-' + p._acsYear;
      if (c.geoid === '08077') assert.strictEqual(want, 'ACS 5-Year 2020-2024', 'Mesa\'s summary is no longer the 2020-2024 5-year; update this pin');
      if (c.geoid === '0828745') assert.strictEqual(want, 'ACS 5-Year 2020-2024', 'Fruita\'s summary is no longer the 2020-2024 5-year; update this pin');
      assert.strictEqual(r.data.vintages.acs, want, 'JSON vintages.acs');
      assert.strictEqual(r.data.vintages.acsSeries, p._acsSeries);
      const csvRow = r.csvRows.find((x) => x[0] === 'ACS');
      assert(csvRow && csvRow[1] === want, `CSV ACS ${csvRow ? JSON.stringify(csvRow[1]) : 'missing'}`);
      assert(r.pdf.some((t) => t === 'Vintage: ' + want), 'PDF cover vintage');
      assert(r.pdf.some((t) => t.includes('drawn from the ' + want + ' profile')), 'PDF section 1 names the period');
      const xl = summaryRow('ACS profile');
      assert(xl && xl.v === want, `Excel ACS profile ${xl ? JSON.stringify(xl.v) : 'missing'}`);
      const other = p._acsSeries === 'acs1' ? '2020-2024' : '1-Year';
      assert(!r.pdf.some((t) => /ACS/.test(t) && t.includes(other) && /Vintage|profile/.test(t)), `the PDF still names ${other} for the profile`);
    });

    await test(`${label}: LIHTC, QCT and DDA rows match the page, with the page's reason when unavailable`, async () => {
      const r = await exportAll(c);
      const cards = [['LIHTC projects', 'statLihtcCount'], ['LIHTC units', 'statLihtcUnits'], ['QCT tracts', 'statQctCount'], ['DDA status', 'statDdaStatus']];
      for (const [lab, id] of cards) {
        const row = summaryRow(lab);
        assert(row, `the workbook has no "${lab}" row`);
        const onPage = pageText(id);
        if (isBlank(onPage) || /^(unavailable|not available)$/i.test(onPage)) {
          assert.strictEqual(row.v, 'Unavailable', `${lab}: page ${JSON.stringify(onPage)}, Excel ${JSON.stringify(row.v)}`);
          assert(row.n && row.n.length > 10, `${lab}: Unavailable with no reason`);
        } else {
          const n = Number(onPage.replace(/,/g, ''));
          assert.strictEqual(row.v, Number.isFinite(n) ? n : onPage, `${lab}: page ${JSON.stringify(onPage)}, Excel ${JSON.stringify(row.v)}`);
        }
      }
      if (c.qct.unavailableReason) {
        assert.strictEqual(pageText('statQctCount'), 'Unavailable', 'fixture: the page did not render QCT as unavailable');
        assert(summaryRow('QCT tracts').n.includes(c.qct.unavailableReason), 'the workbook does not carry the QCT unavailable reason the page gives');
        assert(r.pdf.some((t) => t.includes(pdfPlain(c.qct.unavailableReason))), 'the PDF does not carry the QCT unavailable reason');
      } else {
        assert.strictEqual(summaryRow('QCT tracts').v, c.qct.features.length, 'the QCT count differs from the page');
      }
      if (c.dda && c.dda.unavailableReason) {
        assert.strictEqual(summaryRow('DDA status').n, pageText('statDdaNote'), 'the DDA reason is not the page\'s own note');
      }
    });

    await test(`${label}: the transit zone figures are the panel's, in the PDF, CSV, workbook and recommendation (PC-1)`, async () => {
      const r = await exportAll(c);
      const panel = document.getElementById('hnaTransitZoneContent');
      assert.strictEqual(panel.getAttribute('data-tz-state'), 'ok', 'fixture: the transit panel did not render');
      const tile = (k) => panel.querySelector(`[data-tz="${k}"]`).children[0].textContent.trim();
      const note = panel.querySelector('[data-tz-designation]').textContent.trim();
      const radius = tzByGeo.meta.radius_miles;
      const shareLabel = `Share within ${radius} miles of a confirmed transit stop`;
      // The half-mile row's distance and disclosure are the data's, through
      // TransitZone.qapTodDistance (#1961) — never a copied string.
      const tod = window.TransitZone.qapTodDistance(tzMapStatus);
      assert(tod, 'fixture: the zone-map status file has no readable TOD distance');
      const halfLabel = `Share within ${tod.plainLabel} of a confirmed stop`;
      for (const [lab, shown, disclosure] of [[shareLabel, tile('share')], [halfLabel, tile('half'), tod.disclosure],
        ['Nearest confirmed stop from the centre', tile('nearest')], ['Zone designation', note]]) {
        const row = summaryRow(lab);
        assert(row, `the workbook has no "${lab}" row`);
        assert.strictEqual(row.v, shown, `${lab}: page ${JSON.stringify(shown)}, Excel ${JSON.stringify(row.v)}`);
        const csvRow = r.csvRows.find((x) => x[0] === lab);
        const csvWant = disclosure ? `${shown} (${disclosure})` : shown;
        assert(csvRow && csvRow[1] === csvWant, `${lab}: CSV ${csvRow ? JSON.stringify(csvRow[1]) : 'missing'}`);
        assert(r.pdf.some((t) => t === pdfPlain(shown)), `${lab}: the PDF does not print ${JSON.stringify(shown)}`);
        if (disclosure) {
          assert(row.n && row.n.includes(disclosure), `${lab}: the workbook drops the disclosure (${JSON.stringify(row.n)})`);
          assert(r.pdf.some((t) => t.includes(pdfPlain(disclosure))), `${lab}: the PDF drops the disclosure`);
        }
      }
      assert(panel.querySelector('[data-tz="half"]').textContent.includes(tod.disclosure), 'the page tile drops the disclosure');
      // The recommendation (step 7) shows the same share for the same place.
      const tz = window.TransitZone.areaSummary(tzByGeo, c.geoid, tzMapStatus, TZ_FRESH);
      const rec = Contract.build({ digest: readJson(`data/hna/jurisdiction-metrics-digest/${c.geoid}.json`), project: null,
        generatedAt: 'x', transitZone: tz }).conclusions.find((x) => x.id === 'transit');
      assert.strictEqual(rec.evidence[0].label, shareLabel, 'the recommendation labels the share differently');
      assert.strictEqual(rec.evidence[0].value, tile('share'), 'the recommendation shows a different share from the panel');
      assert.strictEqual(rec.evidence[1].value, tile('half'), 'the recommendation shows a different half-mile share');
      assert(rec.plain.endsWith(note), 'the recommendation does not carry the panel\'s designation note');
    });

    await test(`${label}: no sheet name carries an info glyph or popover text`, async () => {
      const r = await exportAll(c);
      const names = Object.keys(sheets);
      assert(names.length >= 3, 'too few sheets to check: ' + names.join(', '));
      assert(document.getElementById('hnaH2Tenure').textContent.includes('ℹ'), 'fixture: the popover glyph is not in the heading');
      for (const n of names) {
        assert(!/[ℹⓘ️]/.test(n), `sheet name ${JSON.stringify(n)} carries an info glyph`);
        assert(!/Methodolo/.test(n), `sheet name ${JSON.stringify(n)} carries popover text`);
      }
      assert(names.includes('Owner renter shares'), 'the chart sheet is not named after its heading: ' + names.join(', '));
    });
  }

  await test('a DDA note fits the status: Non-DDA is never told "130% basis boost" (closeout ledger P07)', async () => {
    // The old exporter printed "130% basis boost" under every DDA status, so a
    // place outside a DDA read as if it earned the boost. Invented statuses on
    // Fruita's page; the three words are the ones renderDdaLayer writes.
    const setDda = (status, note) => () => {
      document.getElementById('statDdaStatus').textContent = status;
      document.getElementById('statDdaNote').textContent = note;
    };
    const base = CASES[1];
    const non = await exportAll(Object.assign({}, base, { dda: null, afterRender: setDda('Non-DDA', 'Fruita is not in a HUD Difficult Development Area.') }));
    // Agreement, not copy (AGENTS.md, "pin the agreement"): every format carries
    // the exporter's one note for the status, and the claim it makes fits the
    // status. The 130% figure is the claim checked: present only when designated.
    const W = window.__HNA_exportWords, flat = (a) => a.join(' ').replace(/\s+/g, ' ');
    const nonNote = W.ddaNote('Non-DDA'), ddaNote = W.ddaNote('DDA'), unknownNote = W.ddaNote('');
    assert(nonNote && ddaNote && unknownNote && new Set([nonNote, ddaNote, unknownNote]).size === 3, 'the three statuses do not get three notes');
    let row = summaryRow('DDA status');
    assert.strictEqual(row.v, 'Non-DDA');
    assert.strictEqual(row.n, nonNote, 'workbook Non-DDA note is not the exporter\'s');
    assert(!/130%/.test(row.n), 'a Non-DDA place is still told about a 130% boost in the workbook');
    const csvDda = non.csvRows.find((x) => x[0] === 'DDA status');
    assert(csvDda && csvDda[1].startsWith('Non-DDA') && csvDda[1].includes(nonNote) && !/130%/.test(csvDda[1]), 'CSV DDA row: ' + (csvDda && csvDda[1]));
    assert(flat(non.pdf).includes(pdfPlain(nonNote).slice(0, 30)), 'the PDF card does not carry the Non-DDA note');
    assert(!non.pdf.some((s) => /^130% basis boost$/.test(String(s).trim())), 'the PDF still prints the bare "130% basis boost" note');
    // The PDF heading must not claim a designation changes credit pricing.
    assert(!/improv\w*[^.]{0,20}pricing|better (credit )?pric|raises? the (credit )?price/i.test(flat(non.pdf)), 'the PDF heading still says a designation improves credit pricing');

    await exportAll(Object.assign({}, base, { dda: null, afterRender: setDda('DDA', 'Mesa County is a HUD Non-Metropolitan DDA.') }));
    row = summaryRow('DDA status');
    assert.strictEqual(row.v, 'DDA');
    assert.strictEqual(row.n, ddaNote, 'workbook DDA note is not the exporter\'s');
    assert(/130%/.test(row.n), 'a designated place is not told the 130% basis figure');

    // Unknown: the page's own reason, and no claim either way.
    await exportAll(base);
    row = summaryRow('DDA status');
    assert.strictEqual(row.v, 'Unavailable');
    assert(!/130%/.test(row.n) && row.n !== nonNote && row.n !== ddaNote, 'an unknown DDA status makes a claim: ' + row.n);
  });

  await test('reader-facing outputs name the AMI gap method in words; the JSON keeps the code (closeout ledger P09)', async () => {
    const r = await exportAll(CASES[1]);
    const code = r.data.amiGap.source;
    assert.strictEqual(code, rankOf('0828745').metrics._ami_gap_source, 'the JSON no longer carries the ranking index\'s code');
    const words = r.data.amiGap.sourceLabel;
    // The words are the exporter's one definition of this code, and are words, not the code.
    assert.strictEqual(words, window.__HNA_exportWords.amiGapSource[code], 'no definition, or a second one, for ' + code);
    assert(words && words !== code && /\s/.test(words), 'the reader gets the code, not words: ' + words);
    const head = summaryRow('AMI gap & affordability');
    // With HUD's rows in the section, the line names HUD CHAS for them and the Census words for the rest (Codex rehearsal, 4 Dec 2026).
    const hudVintage = r.data.amiGap.hudVintage;
    assert.strictEqual(head.n, 'Source: HUD rows: HUD CHAS' + (hudVintage ? ' ' + hudVintage : '') + ', affordable and available. Census rows: ' + words, 'workbook: ' + head.n);
    const codeRe = new RegExp('\\b' + code + '\\b');
    assert(!sheets.Summary.rows.some((x) => [x.k, x.v, x.n].some((c) => codeRe.test(String(c)))), 'the workbook Summary still shows the code');
    assert(!r.pdf.some((s) => codeRe.test(String(s))), 'the PDF still shows the code');
    assert(r.pdf.join(' ').replace(/\s+/g, ' ').includes(pdfPlain(words).slice(0, 40)), 'the PDF does not show the plain words');
    // The CSV shows both, on separate rows, so the words and the code can be matched.
    const csvWords = r.csvRows.find((x) => x[0] === 'AMI Gap Source');
    const csvCode = r.csvRows.find((x) => x[0] === 'AMI Gap Source (code)');
    assert(csvWords && csvWords[1] === head.n.replace(/^Source: /, '') && csvWords[1].endsWith(words) && csvCode && csvCode[1] === code, 'CSV rows: ' + JSON.stringify([csvWords, csvCode]));
    // The transit designation row carries the exporter's words for its status, not the status code.
    const tz = summaryRow('Zone designation');
    const tzWords = Object.values(window.__HNA_exportWords.transitDesignation);
    assert(tz && !Object.keys(window.__HNA_exportWords.transitDesignation).includes(String(tz.n || '').trim()),
      'the transit designation note is the bare status code: ' + (tz && tz.n));
    assert(tz && (tz.v === 'Unavailable' || tzWords.some((w) => String(tz.n).includes(w))), 'the transit note is not one of the exporter\'s definitions: ' + (tz && tz.n));
  });

  await test('an unavailable transit panel exports its reason, never a share', async () => {
    const stale = new Date(Date.parse(tzByGeo.meta.stops_generated) + 40 * 86400e3);
    const r = await exportAll(Object.assign({}, CASES[0], { tzNow: stale }));
    const panel = document.getElementById('hnaTransitZoneContent');
    assert.strictEqual(panel.getAttribute('data-tz-state'), 'unavailable', 'fixture: stale data did not make the panel unavailable');
    const reason = panel.textContent.replace(/^\s*Unavailable\.\s*/, '').trim();
    const rows = sheets.Summary.rows.filter((x) => /confirmed (transit )?stop|Zone designation/.test(x.k || ''));
    assert.strictEqual(rows.length, 4, 'the workbook dropped transit rows instead of marking them unavailable');
    for (const row of rows) {
      assert.strictEqual(row.v, 'Unavailable', `${row.k}: ${JSON.stringify(row.v)}`);
      assert.strictEqual(row.n, reason, `${row.k}: the reason is not the panel's`);
    }
    assert(!r.csvRows.some((x) => /confirmed (transit )?stop/.test(x[0] || '') && /\d%/.test(x[1] || '')), 'the CSV printed a share for an unavailable panel');
    assert(r.pdf.some((t) => t.includes(pdfPlain(reason))), 'the PDF does not carry the reason');
  });

  await test('a transit panel for another geography, or still loading, is never exported as this one\'s', async () => {
    const tzRows = () => sheets.Summary.rows.filter((x) => /confirmed (transit )?stop|Zone designation/.test(x.k || ''));
    // Panel rendered for Mesa, then the page switches to Fruita before the
    // panel re-renders (the controller does not await it).
    await exportAll(CASES[0]);
    assert.strictEqual(document.getElementById('hnaTransitZoneContent').getAttribute('data-tz-geoid'), '08077');
    const geoSelect = document.getElementById('geoSelect');
    geoSelect.innerHTML = '<option value="0828745" selected>Fruita</option>';
    geoSelect.value = '0828745';
    let data = window.__HNA_buildReportData();
    assert.strictEqual(data.transitZone.state, 'other_geography');
    sheets = {};
    await window.__HNA_exportExcel(data, 't.xlsx');
    assert.strictEqual(tzRows().length, 4);
    for (const row of tzRows()) {
      assert.strictEqual(row.v, 'Unavailable', `${row.k}: Mesa's figure exported under Fruita (${JSON.stringify(row.v)})`);
      assert.match(row.n, /had not loaded for this geography/);
    }
    // The re-render has started but not finished.
    const pending = window.HNARenderers.renderTransitZonePanel('0828745', TZ_FRESH);
    data = window.__HNA_buildReportData();
    assert.strictEqual(data.transitZone.state, 'loading');
    sheets = {};
    await window.__HNA_exportExcel(data, 't.xlsx');
    for (const row of tzRows()) {
      assert.strictEqual(row.v, 'Unavailable', `${row.k}: exported mid-load as ${JSON.stringify(row.v)}`);
      assert.match(row.n, /still loading/);
    }
    await pending;
    assert.strictEqual(window.__HNA_buildReportData().transitZone.state, 'ok', 'fixture: the panel never finished for Fruita');
  });

  // #1961: the straight-line / walking disclosure is the data's. Change the
  // measure in the status file and every export must say the new thing, not
  // the old; remove the distance and no export prints a half-mile share.
  await test('the half-mile disclosure in the PDF, CSV and workbook follows the status file\'s method fields', async () => {
    const STATUS = 'data/policy/thiz-map-status.json';
    const before = window.TransitZone.qapTodDistance(tzMapStatus);
    const walked = JSON.parse(JSON.stringify(tzMapStatus));
    walked.qap_tod_distance.method = 'walking';
    const after = window.TransitZone.qapTodDistance(walked);
    assert(after && after.disclosure !== before.disclosure, 'fixture: changing the method did not change the disclosure');
    FETCH_OVERRIDES[STATUS] = walked;
    try {
      const r = await exportAll(CASES[1]);
      const row = sheets.Summary.rows.find((x) => x.k === `Share within ${after.plainLabel} of a confirmed stop`);
      assert(row && row.n.includes(after.disclosure) && !row.n.includes(before.disclosure), `workbook: ${row && JSON.stringify(row.n)}`);
      const csvRow = r.csvRows.find((x) => x[0] === row.k);
      assert(csvRow && csvRow[1].includes(after.disclosure) && !csvRow[1].includes(before.disclosure), `CSV: ${csvRow && csvRow[1]}`);
      assert(r.pdf.some((t) => t.includes(pdfPlain(after.disclosure))), 'the PDF does not print the new disclosure');
      assert(!r.pdf.some((t) => t.includes(pdfPlain(before.disclosure))), 'the PDF still prints the old disclosure');

      const gone = JSON.parse(JSON.stringify(tzMapStatus));
      delete gone.qap_tod_distance;
      FETCH_OVERRIDES[STATUS] = gone;
      const g = await exportAll(CASES[1]);
      const rows = sheets.Summary.rows.filter((x) => /transit-oriented distance of a confirmed stop/.test(x.k || ''));
      assert.strictEqual(rows.length, 1, 'with no TOD distance the workbook lost or duplicated the half-mile row');
      assert.strictEqual(rows[0].v, 'Unavailable');
      assert.match(rows[0].n, /could not be read/);
      const halfCsv = g.csvRows.find((x) => x[0] === rows[0].k);
      assert(halfCsv && !/\d%/.test(halfCsv[1]), `the CSV printed a half-mile share with no distance: ${halfCsv && halfCsv[1]}`);
      assert(summaryRow(`Share within ${tzByGeo.meta.radius_miles} miles of a confirmed transit stop`).v !== 'Unavailable',
        'a missing TOD distance withdrew the zone-radius share too');
    } finally {
      delete FETCH_OVERRIDES[STATUS];
    }
  });

  await test('a projection figure missing from a view prints Unavailable with the reason, in the CSV, PDF and workbook', async () => {
    // Evening practitioner QA, 3 Nov 2026: on views without the projection
    // chapter the CSV left baseline units and target vacancy blank.
    const ids = ['statBaseUnits', 'statTargetVac'];
    const parked = ids.map((id) => { const el = document.getElementById(id); const ph = document.createComment(id); el.replaceWith(ph); return [el, ph]; });
    window.HNA_VIEW = { id: 'who-lives-here', nav: 'Who lives here' };
    try {
      const r = await exportAll(CASES[0]);
      const why = /Not part of the .Who lives here. view\. The full Housing Needs Assessment page shows it\./;
      for (const label of ['Baseline Housing Units', 'Target Vacancy Rate']) {
        const row = r.csvRows.find((x) => x[0] === label);
        assert(row && /^Unavailable: /.test(row[1]) && why.test(row[1]), `CSV ${label}: ${row ? JSON.stringify(row[1]) : 'missing'}`);
      }
      assert(why.test(r.data.housingStock.unavailableReasons.baselineUnits), 'JSON names the reason');
      const i = r.pdf.indexOf('Baseline housing units');
      assert(i !== -1 && r.pdf.slice(i, i + 4).some((t) => why.test(t)), 'PDF gives the reason under the Unavailable card');
      const xl = summaryRow('Current housing units');
      assert(xl && xl.v === 'Unavailable' && why.test(xl.n), `Excel: ${xl ? JSON.stringify(xl) : 'missing'}`);
    } finally {
      delete window.HNA_VIEW;
      parked.forEach(([el, ph]) => ph.replaceWith(el));
    }
  });

  await test('the workbook does not claim drawn charts it cannot write', async () => {
    // ExcelJS 4.4 has no addChart. The stub above has none either, so a call
    // would fail here instead of being swallowed as it was before 3 Nov 2026.
    const src = fs.readFileSync(path.join(ROOT, 'js/hna/hna-export.js'), 'utf8');
    assert(!/\.addChart\(/.test(src), 'hna-export.js still calls addChart');
    assert(!/re-draws the chart/i.test(src), 'the workbook still says Excel re-draws the chart');
    const btn = document.getElementById('btnExcel').getAttribute('title');
    assert(!/native Excel chart/i.test(btn), 'the Download Excel button still promises native charts: ' + btn);
  });

  await test('every workbook sheet keeps its header in view and on each printed page; long text wraps (closeout ledger P08)', async () => {
    await exportAll(CASES[0]);
    const names = Object.keys(sheets);
    assert(names.length >= 3, 'only ' + names.length + ' sheets'); // Summary, Sources, About; chart sheets need drawn charts, which jsdom has none of
    for (const n of names) {
      const ws = sheets[n], head = ws.pageSetup && ws.pageSetup.printTitlesRow;
      assert(ws.views && ws.views[0] && ws.views[0].state === 'frozen', n + ': header not frozen');
      assert(/^(\d+):\1$/.test(head || '') && Number(head.split(':')[0]) === ws.views[0].ySplit, n + ': print titles ' + head + ' do not match the frozen header');
      assert.strictEqual(ws.pageSetup.fitToWidth, 1, n + ': does not print one page across');
    }
    assert.strictEqual(sheets.Summary.views[0].ySplit, 1, 'Summary header is not row 1');
    const chart = names.find((n) => !['Summary', 'Need reconciliation', 'Sources', 'About', 'Notes & sources'].includes(n));
    if (chart) assert.strictEqual(sheets[chart].views[0].ySplit, 4, chart + ': chart sheet header is not row 4');
    // A worksheet with real rows: text wraps and the row grows, numbers and values are untouched.
    const rows = [[1, ['Metric', 'Value', 'Note']], [2, ['Short', 5455, 'ok']], [3, ['A label long enough to need three lines in a narrow column', 210, 'x'.repeat(130)]]]
      .map(([n, vals]) => ({ n, height: undefined, cells: vals.map((value) => ({ value })) }));
    const before = JSON.stringify(rows.map((r) => r.cells.map((c) => c.value)));
    const fake = { rowCount: 3, getColumn: (c) => ({ width: [20, 12, 40][c - 1] }),
      eachRow: (o, fn) => rows.forEach((r) => fn({ set height(h) { r.height = h; }, eachCell: (o2, f) => r.cells.forEach((c, i) => f(c, i + 1)) }, r.n)) };
    window.__HNA_readableSheet(fake, { filter: true });
    assert.strictEqual(JSON.stringify(rows.map((r) => r.cells.map((c) => c.value))), before, 'a value changed');
    assert(rows[2].cells[0].alignment.wrapText && rows[2].cells[2].alignment.wrapText, 'long text does not wrap');
    assert(!rows[2].cells[1].alignment.wrapText, 'a number was set to wrap');
    assert(rows[2].height >= 45, 'the long row did not grow: ' + rows[2].height);
    assert.strictEqual(rows[1].height, undefined, 'a short row was given a height');
    assert.deepStrictEqual(fake.autoFilter, { from: { row: 1, column: 1 }, to: { row: 1, column: 3 } }, 'no filter on the header');
  });

  await test('Fruita\'s 80% AMI gap reaches the export from the place gap file, raw beside the never-falls count (Codex round 2, finding B; Codex HNA handoff 26 Nov)', async () => {
    // The place file stores households minus units; the export must carry it, not null.
    const placeFile = readJson('data/co_ami_gap_by_place.json');
    const fr = Array.isArray(placeFile.places) ? placeFile.places.find((p) => p.fips === '0828745') : placeFile.places['0828745'];
    const want = Math.max(0, Math.trunc(Number(fr.gap_units_minus_households_le_ami_pct['80'])));
    assert.strictEqual(rankOf('0828745').metrics.ami_gap_80pct, want, 'ranking index lacks the 80% gap');
    const r = await exportAll(CASES.find((c) => c.geoid === '0828745'));
    const find = (o) => {
      if (!o || typeof o !== 'object') return undefined;
      if (Object.prototype.hasOwnProperty.call(o, 'gap80pctUnits')) return o.gap80pctUnits;
      for (const v of Object.values(o)) { const x = find(v); if (x !== undefined) return x; }
      return undefined;
    };
    assert.strictEqual(r.data.amiGap.raw['80'], want, 'export raw 80% is ' + JSON.stringify(r.data.amiGap.raw['80']));
    // Codex found the live PDF and workbook at 103 / 232 / 204 / 37 while the page showed 103 / 232 / 232 / 232.
    assert.deepStrictEqual([r.data.amiGap.gap30pctUnits, r.data.amiGap.gap50pctUnits, r.data.amiGap.gap60pctUnits, find(r.data)],
      ['30', '50', '60', '80'].map((t) => shownShort('0828745', t)), 'export shown gaps');
  });

  await test('under 50 renter households HUD gives no number, on the page or in any download (paul 30 Dec 2026; Codex on #3588)', async () => {
    // Allenspark CDP: 4, 24 and 59 renter households at <=30, <=50 and <=80% AMI (HUD CHAS 2019-2023), 4 short in each.
    const tiers = readJson('data/hna/chas_affordable_available.json').places['0801420'].tiers;
    assert(tiers['30'].renter_households < 50 && tiers['50'].renter_households < 50 && tiers['80'].renter_households >= 50, 'Allenspark no longer straddles the 50-renter rule; pick another place');
    const r = await exportAll({ geoid: '0801420', geoType: 'cdp', county: '08013', lehd: () => (placeLehd['0801420'] || {}).lehd || null, qct: { features: [] }, dda: null });
    for (const t of ['30', '50', '80']) {
      const el = document.getElementById('statChasShort' + t), tiny = tiers[t].renter_households < 50;
      const note = document.getElementById('statChasShort' + t + 'Note').textContent;
      const row = sheets.Summary.rows.find((x) => typeof x.k === 'string' && x.k.startsWith('Homes short, ≤' + t + '% AMI (HUD CHAS'));
      const raw = sheets.Summary.rows.find((x) => typeof x.k === 'string' && x.k.startsWith('HUD households minus affordable and available homes, ≤' + t + '% AMI'));
      const csvRow = r.csvRows.find((x) => typeof x[0] === 'string' && x[0].startsWith('Homes short, ≤' + t + '% AMI (HUD CHAS'));
      const pi = r.pdf.findIndex((x) => typeof x === 'string' && x.startsWith('Homes short, <=' + t + '% AMI (HUD CHAS'));
      if (tiny) {
        assert(el.textContent === '—' && !el.hasAttribute('data-value') && !el.hasAttribute('data-raw') && !el.hasAttribute('data-moe'), t + '%: the tile still carries a number');
        assert(/too small to give a number/.test(note), t + '%: no small-sample note: ' + note);
        assert(row && (row.v === null || !/\d/.test(String(row.v))), t + '%: the workbook shows ' + JSON.stringify(row && row.v));
        assert(!raw || raw.v === null || !/\d/.test(String(raw.v)), t + '%: the workbook raw row shows ' + JSON.stringify(raw && raw.v));
        assert(csvRow && !/^\d/.test(csvRow[1]), t + '%: the CSV shows ' + JSON.stringify(csvRow && csvRow[1]));
        // The reason is the small sample, not "HUD has no count" (Codex P2, #3588).
        assert(/too small to give a number/.test(JSON.stringify(csvRow)), t + '%: the CSV gives the wrong reason: ' + JSON.stringify(csvRow));
        assert(/too small to give a number/.test(JSON.stringify(row)), t + '%: the workbook gives the wrong reason: ' + JSON.stringify(row));
        assert(!raw || /too small to give a number/.test(JSON.stringify(raw)), t + '%: the workbook raw row gives the wrong reason: ' + JSON.stringify(raw));
        const why = r.pdf.find((x) => typeof x === 'string' && x.indexOf('Homes short, <=' + t + '% AMI (HUD CHAS') === 0 && x.indexOf(': ') > 0 && /Unavailable|too small|no affordable/.test(x));
        assert(why && /too small to give a number/.test(why), t + '%: the PDF gives the wrong reason: ' + JSON.stringify(why));
        assert(pi === -1 || !/^\d/.test(r.pdf[pi + 1]), t + '%: the PDF shows ' + JSON.stringify(r.pdf[pi + 1]));
      } else {
        assert(row && row.v === tiers[t].homes_short_nested, t + '%: 50+ renters keeps its number: ' + JSON.stringify(row && row.v));
      }
    }
  });

  await test('HUD\'s count of homes short leads the AMI gap rows and matches CHAS (fix audit 2026-11-10)', async () => {
    // Fruita's HUD homes short, as the place page shows them (hub/places.js hShort: homes_short_nested where the
    // file has it, never-falls; paul, 25 Nov 2026). The pre-run on fd4e299 found the files at HUD's raw 65 at <=80%.
    const chas = readJson('data/hna/chas_affordable_available.json');
    const tiers = chas.places['0828745'].tiers;
    const r = await exportAll(CASES.find((c) => c.geoid === '0828745'));
    const shownHud = (t) => (typeof tiers[t].homes_short_nested === 'number' ? tiers[t].homes_short_nested : tiers[t].homes_short);
    assert(shownHud('50') >= shownHud('30') && shownHud('80') >= shownHud('50'), 'the file\'s nested HUD counts fall');
    for (const t of ['30', '50', '80']) {
      const want = shownHud(t);
      // HUD's own count stays as a raw row in the workbook and CSV, and never in the PDF.
      const rawLab = 'HUD households minus affordable and available homes, ≤' + t + '% AMI (HUD CHAS';
      const rawRow = sheets.Summary.rows.find((x) => typeof x.k === 'string' && x.k.startsWith(rawLab));
      assert(rawRow && rawRow.v === tiers[t].homes_short, `HUD raw ${t}%: CHAS ${tiers[t].homes_short}, Excel ${rawRow ? JSON.stringify(rawRow.v) : 'no row'}`);
      const rawCsv = r.csvRows.find((x) => typeof x[0] === 'string' && x[0].startsWith(rawLab));
      assert(rawCsv && rawCsv[1] === Number(tiers[t].homes_short).toLocaleString('en-US'), `HUD raw ${t}%: CSV ${rawCsv ? rawCsv[1] : 'no row'}`);
      assert(!r.pdf.some((x) => typeof x === 'string' && x.startsWith('HUD households minus')), 'the PDF prints a raw HUD row');
      const pdfLab = 'Homes short, <=' + t + '% AMI (HUD CHAS';
      const pi = r.pdf.findIndex((x) => typeof x === 'string' && x.startsWith(pdfLab));
      // With the likely range the place page shows beside it: COHO's 90% margin from HUD's CHAS cell margins, each end to the nearest 10, low end at least 0.
      const moe = tiers[t].homes_short_nested_moe_90, r10 = (x) => Math.round(x / 10) * 10;
      const rangeTxt = typeof moe === 'number' && want > 0 ? ' (likely ' + (r10(want - moe) <= 0 && moe < want ? 'under 10' : Math.max(0, r10(want - moe)).toLocaleString('en-US')) + '-' + r10(want + moe).toLocaleString('en-US') + ')' : '';
      // paul 30 Dec 2026 (card, "Margin line where range hits 0"): where the low end reaches 0 the downloads give the margin.
      const smallS = !!rangeTxt && Math.max(0, r10(want - moe)) === 0 && moe >= want, mTxt = Math.max(10, r10(moe)).toLocaleString('en-US');
      // The range is COHO's, combined from HUD's CHAS cell margins (QA 6 Dec 2026, F3): its ends agree with the file, and it says whose it is.
      const pdfVal = pi === -1 ? null : r.pdf[pi + 1], wantNum = Number(want).toLocaleString('en-US');
      assert(pdfVal !== null && (smallS ? pdfVal.startsWith(wantNum + ' (small sample: margin about \u00b1' + mTxt + ', wider than the count') && !/likely/.test(pdfVal) : rangeTxt ? pdfVal.startsWith(wantNum + rangeTxt.slice(0, -1)) && /COHO estimate/.test(pdfVal) && !/HUD/.test(pdfVal.slice(wantNum.length)) : pdfVal === wantNum), `HUD ${t}%: page ${want}, PDF ${JSON.stringify(pdfVal)}`);
      const row = sheets.Summary.rows.find((x) => typeof x.k === 'string' && x.k.startsWith('Homes short, ≤' + t + '% AMI (HUD CHAS'));
      assert(row, `the workbook has no HUD homes-short row at ${t}%`);
      assert.strictEqual(row.v, want, `HUD ${t}%: CHAS ${want}, Excel ${JSON.stringify(row.v)}`);
      const csvRow = r.csvRows.find((x) => typeof x[0] === 'string' && x[0].startsWith('Homes short, ≤' + t + '% AMI (HUD CHAS'));
      // HUD's rows carry HUD's definition in the workbook, never the Census method note.
      assert(!/Census|priced-affordable|band households/i.test(String(row.n || '')), `HUD ${t}%: the workbook note carries Census method: ${row.n}`);
      if (smallS) assert(String(row.n || '').startsWith('HUD\u2019s sample here is small: margin about \u00b1' + mTxt + ' (COHO estimate from HUD CHAS data') && !/Likely/.test(String(row.n)), `HUD ${t}%: the workbook note lacks the margin line: ${row.n}`);
      else if (rangeTxt) assert(String(row.n || '').startsWith('Likely ' + rangeTxt.slice(9, -1).replace('-', '\u2013')) && /COHO estimate from HUD CHAS data/.test(String(row.n)) && !/HUD\u2019s margin/.test(String(row.n)), `HUD ${t}%: the workbook note lacks COHO's likely range: ${row.n}`);
      assert(csvRow && csvRow[1] === Number(want).toLocaleString('en-US'), `HUD ${t}%: CSV ${csvRow ? csvRow[1] : 'no row'}`);
      // Codex on HA #3588: the CSV carries the same range or margin line, on its own row.
      const sure = r.csvRows.find((x) => typeof x[0] === 'string' && x[0].startsWith('  How sure (Homes short, ≤' + t + '% AMI'));
      if (smallS) assert(sure && sure[1].startsWith('HUD\u2019s sample here is small: margin about \u00b1' + mTxt), `HUD ${t}%: CSV lacks the margin line: ${sure && sure[1]}`);
      else if (rangeTxt) assert(sure && sure[1].startsWith('Likely ' + rangeTxt.slice(9, -1).replace('-', '\u2013')), `HUD ${t}%: CSV lacks the likely range: ${sure && sure[1]}`);
    }
    const first = r.csvRows.findIndex((x) => typeof x[0] === 'string' && x[0].startsWith('Homes short, ≤30% AMI (HUD CHAS'));
    const census = r.csvRows.findIndex((x) => typeof x[0] === 'string' && x[0].startsWith('Homes short, ≤30% AMI (Census)'));
    assert(first !== -1 && census !== -1 && first < census, 'HUD rows come before the Census rows');
    const pdfText = r.pdf.join(' ');
    assert(!/METHODOLOGY-GAPS/.test(pdfText), 'the PDF still names an internal docs file');
  });

  await test('a county PDF leads with the place page\'s ten-year headline; a town PDF does not (release check 2 Dec 2026, finding 3; Codex P1, HA #3391)', async () => {
    // The county place page opens "Five things to know" with the complete 10-year count (growth, short today, homes
    // that wear out, rent limits that may end) and the matched minimum short at 30% AMI (lab site/place-brief.js).
    // Worked here from the same files and the shared engine, not from the export.
    const D = require('../hub/hna-dola.js');
    const proj = readJson('data/hna/projections/08077.json'), hn = proj.housing_need;
    const vs = readJson('data/hna/vacancy-status.json').geographies['08077'], ch = readJson('data/hna/chas_affordability_gap.json').counties['08077'];
    // Today's shortage is carried to 2026 with the county's 2024–2025 permits, as on the page (methods review item 1).
    const pf = readJson('data/hna/permits.json'), permits = { years: pf.years, units: pf.counties['08077'].units_total };
    // Permits count at the resident share of new homes, and the 2025→2026 seam step is skipped (lab #603).
    const sc = readJson('data/hna/sdo-household-check.json').counties['08077'];
    // The carry's check (observed growth, CHFA's survey vacancy), movers' rates and price class are read the way the
    // place page reads them (hub/place-brief.js), so the PDF and the summary give one count (Codex P1, HA #3582).
    const hh = {}; sc.households.years.forEach((y, n) => { if (y <= sc.households.last_estimate_year) hh[y] = sc.households.values[n]; });
    const check = D.carryCheck(sc, hh, readJson('data/market/chfa_apartment_survey_co.json'), '08077', null);
    const mv = readJson('data/hna/recent-mover-tenure.json').counties['08077'], own = readJson('data/hna/ownership-need.json').records['08077'];
    const T = D.tenYear({ series: hn.tenure_split.incremental_units_needed_tenure_adjusted, baseYear: proj.baseYear, replacement: hn.replacement.cumulative_units,
      ownerShare: hn.tenure_split.owner_share, profile: readJson('data/hna/summary/08077.json').acsProfile, vac: vs, chas: ch,
      credits: D.rentLimitsEnding(readJson('data/hna/lihtc/08077.json').features, null, 2026, 2036), permits, check, from: 2026, to: 2036,
      movers: mv ? mv.owner_share_used : null, pricedOut: !!own && own.affordability_classification === 'priced-out' });
    // The old inputs gave a different count here, so this test would catch the PDF falling back to them.
    const T0 = D.tenYear({ series: hn.tenure_split.incremental_units_needed_tenure_adjusted, baseYear: proj.baseYear, replacement: hn.replacement.cumulative_units,
      ownerShare: hn.tenure_split.owner_share, profile: readJson('data/hna/summary/08077.json').acsProfile, vac: vs, chas: ch,
      credits: D.rentLimitsEnding(readJson('data/hna/lihtc/08077.json').features, null, 2026, 2036), permits,
      check: { residentShare: sc.new_homes ? sc.new_homes.resident_share : null, lastEstimate: sc.households.last_estimate_year }, from: 2026, to: 2036 });
    assert(T.renter !== T0.renter, 'Mesa\'s rentals are the same with the page\'s inputs and the old ones, so this test cannot tell them apart');
    assert(T && T.parts.shortToday && T.parts.shortToday.carried && T.parts.shortToday.carried.seam && T.parts.shortToday.carried.seam.year === 2026 && T.parts.rentLimits && !T.missing.length, 'Mesa\'s 10-year count is incomplete on the committed files');
    const about = (n) => Number(Math.round(n / (Math.abs(n) >= 1000 ? 100 : 10)) * (Math.abs(n) >= 1000 ? 100 : 10)).toLocaleString('en-US');
    const cty = readJson('data/co_ami_gap_by_county.json').counties.find((x) => x.fips === '08077');
    const short30 = cty.min_shortfall_matched_le_ami_pct['30'];
    const mesa = (await exportAll(CASES.find((c) => c.geoid === '08077'))).pdf.map(String).join(' ').replace(/\s+/g, ' ');
    const head = 'Mesa County needs about ' + about(T.total) + ' more homes from 2026 to 2036.';
    const i = mesa.indexOf(head), j = mesa.indexOf('at least ' + Number(short30).toLocaleString('en-US') + ' would be short'), k = mesa.indexOf('1. Demographic snapshot');
    assert(i !== -1, 'the Mesa PDF has no ten-year headline: wanted "' + head + '"');
    assert(mesa.indexOf(T.parts.shortToday.total.toLocaleString('en-US') + ' to ease crowding and low vacancy today') > i, 'the Mesa PDF lead does not carry today\'s shortage');
    assert(mesa.indexOf('About ' + about(T.renter) + ' are rentals and ' + about(T.owner) + ' owner homes.') > i, 'the Mesa PDF lead does not split rentals and owner homes the way the page does: wanted about ' + about(T.renter) + ' rentals');
    assert(j > i && j < k, 'the Mesa PDF does not give the 30% AMI matched minimum (' + short30 + ') before its first section');
    const town = (await exportAll(CASES.find((c) => c.geoid === '0828745'))).pdf.map(String).join(' ');
    assert(!/more homes from 2026 to 2036\./.test(town), 'a town PDF carries the county lead');
  });

  await test('the PDF, workbook and CSV print the 10-year count the place card shows; without the card they say so (paul 31 Dec 2026, "build the export fixes")', async () => {
    // hub/hna.js tenYearCard hands its figures as shown to window.LabHnaTen; the downloads print those, never a count of
    // their own, so a file cannot differ from the card. An invented card state, so the test reads no rounding rule.
    const fr = CASES.find((c) => c.geoid === '0828745');
    window.LabHnaTen = { '0828745': { from: 2026, to: 2036, total: 1070, renter: 530, owner: 540, parts: { growth: 890, shortToday: 90, wearOut: 90, rentLimits: 0 }, decline: false, missing: [], rounded: 10 } };
    try {
      const r = await exportAll(fr), pdf = r.pdf.map(String).join(' ').replace(/\s+/g, ' ');
      assert(pdf.indexOf('Fruita (city) needs about 1,070 more homes from 2026 to 2036.') !== -1 || pdf.indexOf('needs about 1,070 more homes from 2026 to 2036.') !== -1, 'the town PDF does not lead with the card\'s 1,070');
      assert(pdf.indexOf('890 for new households, 90 to ease crowding and low vacancy today and 90 to replace homes that wear out. About 530 are rentals and 540 owner homes.') !== -1, 'the town PDF lead does not give the card\'s parts and split');
      const rows = (sheets.Summary || {}).rows || [];
      const at = (k) => rows.find((x) => x.k === k);
      assert(rows.some((x) => x.k === 'Homes needed, 2026 to 2036 (COHO\u2019s 10-year count)'), 'the workbook has no 10-year section');
      assert(at('Total, 2026 to 2036') && at('Total, 2026 to 2036').v === 1070 && at('For growth').v === 890 && at('Of the total: rentals').v === 530 && at('Of the total: owner homes').v === 540, 'the workbook 10-year rows differ from the card');
      const c = (k) => r.csvRows.find((x) => x[0] === k);
      assert(r.csvRows.some((x) => x[0] === 'SECTION' && x[1] === 'Homes needed, 2026 to 2036 (COHO\u2019s 10-year count)') && c('Total, 2026 to 2036')[1] === '1,070' && c('Of the total: rentals')[1] === '530', 'the CSV 10-year rows differ from the card');
    } finally { delete window.LabHnaTen; }
    const none = await exportAll(fr), noRows = (sheets.Summary || {}).rows || [];
    const tot = noRows.find((x) => x.k === 'Total, 2026 to 2036');
    assert(tot && /Unavailable/i.test(String(tot.v)), 'without the card the workbook should say the count is not in the file, not show a figure');
    assert(!/more homes from 2026 to 2036\./.test(none.pdf.map(String).join(' ')), 'without the card the town PDF should not print a 10-year lead');
    // The accessible-homes row names its base: Table 2's growth, not the 10-year count.
    assert(!/share of the 10-year need/.test(none.pdf.map(String).join(' ')), 'the accessible row still calls Table 2\'s share "the 10-year need"');
  });

  await test('tax credit homes with no opening year are named beside the total in every download, never counted (paul 1 Jan 2027)', async () => {
    // An invented card state: 225 homes with no HUD opening year, left out of the total; then a list with no opening years
    // at all, whose part reads as not known rather than none.
    const fr = CASES.find((c) => c.geoid === '0828745');
    window.LabHnaTen = { '0828745': { from: 2026, to: 2036, total: 1070, renter: 530, owner: 540, parts: { growth: 890, shortToday: 90, wearOut: 90, rentLimits: 0 }, decline: false, missing: [], rounded: 10, undatedUnits: 225, rentLimitsKnown: true } };
    try {
      const r = await exportAll(fr), pdf = r.pdf.map(String).join(' ').replace(/\s+/g, ' ');
      assert(pdf.indexOf('Not in the total: up to 225 more tax credit homes whose rent limits may end') !== -1, 'the PDF lead does not name the 225 homes left out');
      assert(pdf.indexOf('needs about 1,070 more homes') !== -1, 'the total changed');
      const rows = (sheets.Summary || {}).rows || [], at = (k) => rows.find((x) => x.k === k);
      assert(at('Not in the total: tax credit homes with no opening year') && at('Not in the total: tax credit homes with no opening year').v === 225 && at('Total, 2026 to 2036').v === 1070, 'the workbook does not name the 225 homes beside an unchanged total');
      assert(r.csvRows.some((x) => x[0] === 'Not in the total: tax credit homes with no opening year' && x[1] === '225'), 'the CSV does not name the 225 homes');
      window.LabHnaTen['0828745'] = Object.assign({}, window.LabHnaTen['0828745'], { rentLimitsKnown: false });
      await exportAll(fr);
      const rows2 = (sheets.Summary || {}).rows || [];
      assert(!rows2.some((x) => x.k === 'Tax credit rentals whose rent limits may end'), 'an unknown part still prints as a number');
      assert(rows2.some((x) => x.k === 'Tax credit rentals whose rent limits may end: not known'), 'an unknown part is not named as not known');
    } finally { delete window.LabHnaTen; }
  });

  await test('HUD counts survive a browser that groups digits without commas (Codex P2, PR 2769)', async () => {
    // Still on Fruita from the test above. A German or French browser prints
    // 119735 as "119.735" or "119 735"; the export must not read the text.
    const chas = readJson('data/hna/chas_affordable_available.json');
    const tiers = chas.places['0828745'].tiers;
    const el = document.getElementById('statChasShort30');
    const was = el.textContent;
    try {
      el.textContent = '1.210';
      const d = window.__HNA_buildReportData();
      assert.strictEqual(d.amiGap.hudShort['30'], tiers['30'].homes_short,
        'hudShort 30 is ' + JSON.stringify(d.amiGap.hudShort['30']));
    } finally { el.textContent = was; }
  });

  await test('the home value row names the source the page shows for it, in the workbook and the CSV (round-three review)', async () => {
    // Fruita's home value is a Zillow index, not ACS DP04. Mesa County is checked too, so a fixed label cannot pass.
    for (const geoid of ['0828745', '08077']) {
      const r = await exportAll(CASES.find((c) => c.geoid === geoid));
      const shown = document.getElementById('statHomeValueSrc').textContent.replace(/\s+/g, ' ').trim();
      assert(shown && shown !== '\u2014', geoid + ': the page shows no home value source to compare with');
      const row = sheets.Summary.rows.find((x) => typeof x.k === 'string' && /home value/i.test(x.k));
      assert(row, geoid + ': no home value row in the workbook');
      const rowText = JSON.stringify(row);
      assert(rowText.includes(shown.slice(0, 20)), geoid + ': workbook home value row does not carry the page source "' + shown.slice(0, 40) + '": ' + rowText.slice(0, 200));
      if (/zillow/i.test(shown)) assert(!/DP04/.test(rowText), geoid + ': a Zillow value is labelled DP04');
      const csvRow = r.csvRows.find((x) => x[0] === 'Median Home Value source');
      assert(csvRow && csvRow.join(' ').includes(shown.slice(0, 20)), geoid + ': CSV home value row lacks the page source: ' + JSON.stringify(csvRow) + ' vs ' + shown);
    }
  });

  await test('the CHAS disclosure agrees with how the place figures were made: shared out from tracts is an estimate, a county is measured (round-three review)', async () => {
    // What it must agree with: data/hna/place-chas.json records, per place, how its CHAS figures were built.
    const placeChas = readJson('data/hna/place-chas.json');
    const rec = placeChas.places['0828745'];
    assert(rec && /apportion/i.test(rec.source + ' ' + placeChas.meta.method),
      'fixture changed: Fruita\'s place CHAS is no longer recorded as apportioned from tracts (' + JSON.stringify(rec && rec.source) + ')');
    const disclosures = async (geoid) => {
      const r = await exportAll(CASES.find((c) => c.geoid === geoid));
      const csv = r.csvRows.filter((x) => x[0] === 'CHAS Data Source').map((x) => x[1]);
      const pdf = r.pdf.filter((t) => /^CHAS data source:/i.test(t));
      // Non-vacuity on the scan: both downloads must carry the disclosure at all.
      assert(csv.length === 1 && csv[0], geoid + ': the CSV carries no CHAS Data Source row');
      assert(pdf.length === 1, geoid + ': the PDF carries no "CHAS data source" line (' + pdf.length + ')');
      return csv.concat(pdf);
    };
    for (const text of await disclosures('0828745')) {
      assert(!/\bmeasured\b/i.test(text), 'apportioned place CHAS is called measured: ' + text);
      assert(/\bestimate/i.test(text), 'apportioned place CHAS is not disclosed as an estimate: ' + text);
    }
    // A county's CHAS is HUD's own published record, so the same wording there would be the opposite error.
    for (const text of await disclosures('08077')) {
      assert(!/\bestimate/i.test(text), 'a county\'s published CHAS is called an estimate: ' + text);
    }
  });

  await test('a snapshot card grows with a long source line, so no card or text is drawn over another (round-three review)', async () => {
    // The real disclosure a county-adjusted place (Aetna Estates, 0800620) shows under its home value.
    const LONG = 'County-adjusted Zillow/ACS estimate \u00b7 ACS 2020-2024 5-year \u00b7 low \u00b7 low confidence: no current city index';
    await exportAll(CASES.find((c) => c.geoid === '0828745'));
    const el = document.getElementById('statHomeValueSrc');
    const was = el.textContent, realPdf = window.jspdf;
    const wrap = createJsPdfMock({ wrapText: true });
    try {
      el.textContent = LONG;
      window.jspdf = { jsPDF: wrap.jsPDF };
      await window.HNAExport.exportPdf('t.pdf');
      wrap.assertSupported();
    } finally { el.textContent = was; window.jspdf = realPdf; }
    const cards = wrap.calls.filter((c) => c.method === 'roundedRect').map((c) => ({ page: c.page, x: c.args[0], y: c.args[1], w: c.args[2], h: c.args[3] }));
    const texts = wrap.calls.filter((c) => c.method === 'text').map((c) => ({ page: c.page, lines: Array.isArray(c.args[0]) ? c.args[0] : [c.args[0]], x: c.args[1], y: c.args[2], size: c.fontSize, lh: (c.args[3] && c.args[3].lineHeightFactor) || 1.15 }));
    assert(cards.length >= 9, 'the scan found only ' + cards.length + ' cards');
    const long = texts.find((t) => t.lines.join(' ').replace(/\s+/g, '') === LONG.replace(/\s+/g, ''));
    assert(long && long.lines.length >= 3, 'the long source line was not exported wrapped over three lines or more: ' + JSON.stringify(long && long.lines));
    const inCard = (t, c) => t.page === c.page && t.x >= c.x && t.x < c.x + c.w && t.y >= c.y && t.y < c.y + c.h + 40;
    const home = cards.find((c) => inCard(long, c) && long.y <= c.y + c.h);
    assert(home, 'the long source line is not inside any card');
    const lastBaseline = long.y + (long.lines.length - 1) * long.size * long.lh;
    assert(lastBaseline <= home.y + home.h - 2, 'the source line runs past its card: last line at ' + lastBaseline + ', card ends at ' + (home.y + home.h));
    // No card overlaps another, and no card is drawn over the text of the card above it.
    for (const a of cards) for (const b of cards) {
      if (a === b || a.page !== b.page) continue;
      const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      assert(!overlap, 'two cards overlap: ' + JSON.stringify([a, b]));
    }
  });

  await test('a long stat value wraps above its note, never over it (Codex delta check F4: Hinsdale\u2019s estimated surplus)', async () => {
    const VALUE = 'No growth need: 1,234,567 fewer homes than today (households projected to fall)';
    const NOTE = 'Households projected to fall over the forecast, so the stock exceeds the need';
    await exportAll(CASES.find((c) => c.geoid === '0828745'));
    const el = document.getElementById('statUnitsNeed'), basis = document.getElementById('statUnitsNeedBasis');
    assert(el && basis, 'fixture: the units-needed card is missing');
    const was = [el.textContent, basis.textContent], realPdf = window.jspdf;
    const wrap = createJsPdfMock({ wrapText: true });
    try {
      el.textContent = VALUE; basis.textContent = NOTE;
      window.jspdf = { jsPDF: wrap.jsPDF };
      await window.HNAExport.exportPdf('t.pdf');
      wrap.assertSupported();
    } finally { el.textContent = was[0]; basis.textContent = was[1]; window.jspdf = realPdf; }
    const flat = (t) => t.lines.join(' ').replace(/\s+/g, '');
    const texts = wrap.calls.filter((c) => c.method === 'text').map((c) => ({ page: c.page, lines: Array.isArray(c.args[0]) ? c.args[0] : [c.args[0]], x: c.args[1], y: c.args[2], size: c.fontSize, lh: (c.args[3] && c.args[3].lineHeightFactor) || 1.15 }));
    const val = texts.find((t) => flat(t) === VALUE.replace(/\s+/g, ''));
    const note = texts.find((t) => t.page === (val && val.page) && t.x === (val && val.x) && flat(t) === NOTE.replace(/\s+/g, ''));
    assert(val && val.lines.length >= 2, 'the long value was not exported wrapped: ' + JSON.stringify(val && val.lines));
    assert(note, 'the note under the long value was not found beside it');
    const valBottom = val.y + (val.lines.length - 1) * val.size * val.lh;
    assert(note.y - note.size >= valBottom + 1, 'the note is drawn over the value: value ends at ' + valBottom + ', note cap at ' + (note.y - note.size));
    const card = wrap.calls.filter((c) => c.method === 'roundedRect' && c.page === val.page).map((c) => ({ x: c.args[0], y: c.args[1], w: c.args[2], h: c.args[3] }))
      .find((c) => val.x >= c.x && val.x < c.x + c.w && val.y > c.y && val.y < c.y + c.h);
    assert(card, 'the long value is not inside a card');
    const noteBottom = note.y + (note.lines.length - 1) * note.size * note.lh;
    assert(noteBottom <= card.y + card.h - 2, 'the note runs past its card: ' + noteBottom + ' > ' + (card.y + card.h));
  });

  await test('the rent burden sheet names its columns and units, not "Series 1" (Codex delta check F7)', async () => {
    const canvas = document.getElementById('chartRentBurdenBins');
    assert(canvas, 'fixture: the rent burden chart is missing');
    const was = window.Chart.instances;
    let drawn = null;
    try {
      // The chart as hna-renderers.js draws it.
      const realChart = window.Chart;
      let cfg = null;
      window.Chart = global.Chart = class { constructor(ctx, c) { cfg = c; } destroy() {} };
      canvas.getContext = canvas.getContext || (() => ({}));
      window.HNARenderers.renderRentBurdenBins && window.HNARenderers.renderRentBurdenBins({ DP04_0137PE: 16.9, DP04_0138PE: 12, DP04_0139PE: 11, DP04_0140PE: 10, DP04_0141PE: 9, DP04_0142PE: 41.1 });
      window.Chart = global.Chart = realChart;
      assert(cfg, 'the rent burden chart did not draw from the renderer');
      const data = drawn = cfg.data;
      window.Chart.instances = { 0: { canvas, data, config: { type: 'bar' } } };
      sheets = {};
      await window.__HNA_exportExcel(window.__HNA_buildReportData(), 't.xlsx');
    } finally { window.Chart.instances = was; }
    const ws = Object.values(sheets).find((w) => /Rent burden/i.test(w.name));
    assert(ws, 'no rent burden sheet: ' + Object.keys(sheets).join(', '));
    const head = ws.byN[4] && ws.byN[4].values;
    // The headers are whatever the chart says (its canvas's category, its dataset's label), and say something.
    const category = canvas.getAttribute('data-xlsx-category'), series = drawn && drawn.datasets[0].label;
    assert(category && category.trim() && category !== 'Category', 'the chart names no label column: ' + JSON.stringify(category));
    assert(series && series.trim() && !/^Series \d/.test(series), 'the chart names no value column: ' + JSON.stringify(series));
    assert(/%/.test(series), 'the value column gives no unit: ' + series);
    assert(head && head[0] === category, 'label column header ' + JSON.stringify(head && head[0]) + ' is not the chart\u2019s ' + JSON.stringify(category));
    assert.strictEqual(head[1], series, 'value column header is not the chart\u2019s dataset label');
    assert(!head.some((h) => /^Series \d/.test(String(h))), '"Series" header remains');
    assert.strictEqual(ws.byN[5].values[1], 16.9, 'the value changed');
  });

  await test('HUD card on invented records: nested shown, raw kept on data-raw, a missing band stays missing', async () => {
    const R = window.HNARenderers;
    const data = { meta: { vintage: '2018-2022' }, places: { '0899999': { tiers: {
      30: { homes_short: 50, homes_short_nested: 50, renter_households: 80, affordable_available_homes: 30 },
      50: { homes_short: 20, homes_short_nested: 50, renter_households: 120, affordable_available_homes: 100 },
      80: { homes_short_nested: 50 },
    } } }, counties: { '08999': { tiers: { 30: { homes_short: 7, homes_short_nested: 3 }, 50: { homes_short: 0, homes_short_nested: 0 }, 80: { homes_short: 4 } } } } };
    const cell = (t) => document.getElementById('statChasShort' + t);
    R.renderChasAvailableShortfall(data, { type: 'place', geoid: '0899999' });
    assert.strictEqual(cell('30').getAttribute('data-value'), '50', '30%');
    assert.strictEqual(cell('50').getAttribute('data-value'), '50', '50%: nested lifts the band');
    assert.strictEqual(cell('50').getAttribute('data-raw'), '20', '50%: HUD raw kept');
    assert(/never falls/.test(document.getElementById('statChasShort50Note').textContent), 'a lifted band does not say why');
    assert.strictEqual(cell('80').getAttribute('data-value'), null, '80%: own count missing must stay missing');
    assert.strictEqual(cell('80').textContent, '—', '80%: a missing band reads as a dash');
    R.renderChasAvailableShortfall(data, { type: 'county', geoid: '08999' });
    assert.strictEqual(cell('30').getAttribute('data-value'), '7', 'a nested value below the band\'s own count never lowers it');
    assert.strictEqual(cell('50').getAttribute('data-value'), '0', 'a measured zero stays 0');
    assert.strictEqual(cell('80').getAttribute('data-value'), '4', 'no nested field: HUD\'s own count');
  });

  await test('the never-falls rule on invented records: 40% and 70% bands, both signs, missing, measured zero, unknown sign', async () => {
    const f = window.__HNA_neverFallsCensusShort;
    const metrics = { ami_gap_30pct: 10, ami_gap_50pct: 20, ami_gap_60pct: 0, ami_gap_80pct: 30 };
    const gaps = { 30: 10, 40: 50, 50: 20, 60: -5, 70: 80, 80: 30, 100: -100 };
    const flip = Object.fromEntries(Object.entries(gaps).map(([k, v]) => [k, -v]));
    const place = { rec: { gap_units_minus_households_le_ami_pct: gaps }, sign: 'households_minus_units' };
    const county = { rec: { gap_units_minus_households_le_ami_pct: flip }, sign: 'units_minus_households' };
    // The 40% band lifts 50% and 60%; the 70% band lifts 80%; the 100% band, above every shown band, lifts none.
    assert.deepStrictEqual(f(metrics, place), { 30: 10, 50: 50, 60: 50, 80: 80 }, 'place sign');
    assert.deepStrictEqual(f(metrics, county), { 30: 10, 50: 50, 60: 50, 80: 80 }, 'county sign');
    // A band whose own count is missing stays missing; the bands above still count the ones below it.
    assert.deepStrictEqual(f(Object.assign({}, metrics, { ami_gap_60pct: null }), place), { 30: 10, 50: 50, 60: null, 80: 80 }, 'missing 60%');
    assert.deepStrictEqual(f({ ami_gap_30pct: 10, ami_gap_50pct: 5, ami_gap_60pct: '', ami_gap_80pct: 3 }, null), { 30: 10, 50: 10, 60: null, 80: 10 }, 'no gap record');
    // A measured zero is 0, never missing.
    assert.deepStrictEqual(f({ ami_gap_30pct: 0, ami_gap_50pct: 0, ami_gap_60pct: 0, ami_gap_80pct: 0 }, null), { 30: 0, 50: 0, 60: 0, 80: 0 }, 'measured zero');
    // An unknown sign is not guessed: the record is left out.
    assert.deepStrictEqual(f(metrics, { rec: place.rec, sign: 'something_else' }), { 30: 10, 50: 20, 60: 20, 80: 30 }, 'unknown sign');
  });

  await test('HUD\'s workbook rows carry HUD\'s definition even when the AMI gap carries a Census method note', async () => {
    const d = window.__HNA_buildReportData();
    d.amiGap.note = 'Combined cumulative shortfall = sum of max(0, band households minus band priced-affordable units)';
    sheets = {};
    await window.__HNA_exportExcel(d, 't.xlsx');
    for (const t of ['30', '50', '80']) {
      const row = sheets.Summary.rows.find((x) => typeof x.k === 'string' && x.k.startsWith('Homes short, ≤' + t + '% AMI (HUD CHAS'));
      assert(row, 'no HUD row at ' + t);
      if (row.v === 'Unavailable') continue;
      assert(/HUD CHAS/.test(row.n) && !/band households|priced-affordable/.test(row.n), `HUD ${t}%: note ${JSON.stringify(row.n)}`);
    }
    const census = sheets.Summary.rows.find((x) => typeof x.k === 'string' && x.k.startsWith('Homes short, ≤50% AMI (Census)'));
    assert(census && /band households/.test(census.n || ''), 'the Census row lost its method note');
  });

  await test('a CSV clicked before the gap file arrives waits for it, so the 40% band still counts (Codex P2 on #3026)', async () => {
    const c = CASES.find((x) => x.geoid === '0828745');
    await exportAll(c);
    // An invented 40% band above every shown count: only the gap file can lift 50% to it.
    const placeFile = readJson('data/co_ami_gap_by_place.json');
    placeFile.places['0828745'].gap_units_minus_households_le_ami_pct['40'] = 300;
    FETCH_OVERRIDES['data/co_ami_gap_by_place.json'] = placeFile;
    let release;
    FETCH_DELAYS['data/co_ami_gap_by_place.json'] = new Promise((r) => { release = r; });
    try {
      freshRequire('js/hna/hna-export.js');
      capturedBlob = null;
      const done = window.__HNA_exportCsv();
      setTimeout(release, 50);
      await done;
      assert(capturedBlob, 'no CSV was written');
      const csv = await capturedBlob.text();
      const rows = csv.split('\r\n').map((line) => (line.match(/"((?:[^"]|"")*)"/g) || []).map((f) => f.slice(1, -1).replace(/""/g, '"')));
      const r50 = rows.find((x) => x[0] === 'Homes short, ≤50% AMI (Census): ' + CENSUS_SHORT_NOTE);
      assert(r50 && r50[1] === '300', '≤50% in a CSV made before the gap file loaded: ' + JSON.stringify(r50 && r50[1]));
    } finally {
      delete FETCH_DELAYS['data/co_ami_gap_by_place.json'];
      delete FETCH_OVERRIDES['data/co_ami_gap_by_place.json'];
      if (release) release();
    }
  });

  // The free summary (paul, 2 Dec 2026, "Trim the free files"): on the public site the place page asks for the
  // summary edition, which carries what its free Overview shows and none of the members' chapters.
  await test('the free summary PDF and workbook carry the Overview only, and the full files are unchanged', async () => {
    const full = await exportAll(CASES[1]);
    const fullSheets = Object.keys(sheets);
    window.__HNA_summaryEdition = true;
    try {
      warned.length = 0;
      const free = await exportAll(CASES[1]);
      assert(!warned.some((w) => /export failed/i.test(w)), 'a summary export failed: ' + warned.filter((w) => /export failed/i.test(w)).join(' | '));
      const names = Object.keys(sheets);
      assert.deepStrictEqual(names.filter((n) => !['Summary', 'SB24-174 basics', 'Sources', 'About', 'Notes & sources'].includes(n)), [],
        'the summary workbook has chapter sheets: ' + names.join(', '));
      assert(fullSheets.some((n) => !names.includes(n)), 'fixture: the full workbook should have sheets the summary lacks');
      const keys = sheets.Summary.rows.map((r) => r.k || '');
      assert(keys.some((k) => /Homes short/.test(k)), 'the summary workbook lost homes short by income');
      assert(!keys.some((k) => /LIHTC|transit|Current housing units/i.test(k)), 'the summary workbook carries a chapter row: ' + keys.join(' | '));
      const pdfText = free.pdf.join(' ');
      assert(/AMI gap/.test(pdfText) && /Demographic snapshot/.test(pdfText), 'the summary PDF lost the snapshot or the AMI gap');
      assert(/2\. Households/.test(pdfText) && /3\. Existing housing stock/.test(pdfText), 'the summary PDF lost households or the housing stock');
      // Without the place page there are no DOLA tables: the file says so, never a blank or a zero.
      assert(/SB24-174 tables did not load/.test(pdfText), 'the summary PDF does not say the SB24-174 tables did not load');
      assert(sheets['SB24-174 basics'], 'the summary workbook has no SB24-174 basics sheet');
      for (const gone of ['Household composition', 'Race & ethnicity', 'Educational attainment', 'Housing market & cost burden',
        'How the need figures fit together', 'Employment & commute', 'LIHTC properties', 'transit zone', 'Ranking index built']) {
        assert(!pdfText.includes(gone), 'the summary PDF still carries ' + gone);
      }
      assert(/for members/.test(pdfText), 'the summary PDF does not say the chapters are for members');
      assert(full.pdf.join(' ').includes('Household composition'), 'the full PDF lost its chapters');
    } finally {
      delete window.__HNA_summaryEdition;
    }
  });

  await test('the free summary carries DOLA\'s tables and the SB24-174 check from the place page\'s payload', async () => {
    const row = (label, dola, owner, renter) => ({ label, dola, owner, renter, total: owner + renter });
    const t = (rs) => ({ rows: rs, owner: rs.reduce((a, r) => a + r.owner, 0), renter: rs.reduce((a, r) => a + r.renter, 0), total: rs.reduce((a, r) => a + r.total, 0), parts: {} });
    const cu = t([row('≤30% AMI', 'Extremely low income', 10, 20), row('31–50% AMI', 'Very low income', 5, 7)]);
    cu.parts = { rentVacNow: 0.021, ownVacNow: null, forRent: 33, forSale: 12 };
    const ku = t([row('≤30% AMI', 'Extremely low income', 30, 40), row('31–50% AMI', 'Very low income', 6, 8)]);
    window.__HNA_summaryEdition = true;
    window.__HNA_summaryBasics = { status: 'Needs an assessment by 31 December 2026.', years: '2024–2034', catchUp: cu, keepUp: ku,
      accessible: { units: 9, share: 0.112, base: 'people in households' }, pay: { year: 2023, town: true, rows: [{ label: '$15,000 a year or less', jobs: 812 }] },
      checklist: [{ ref: 'VI', item: 'Areas at elevated risk of displacement', state: 'Not built yet' }], prop123: 'Fruita: 2024–2026 commitment Commitment Met.', sources: 'SB24-174.' };
    try {
      const r = await exportAll(CASES[1]);
      const pdfText = r.pdf.join(' ');
      for (const want of ['Table 1', 'Table 2 · Next 10 years, 2024-2034', 'Table 3', 'Table 4', 'About 126 homes', 'Total 30', 'Jobs paying $15,000 a year or less', '812',
        'SB24-174 check', 'Not built yet', 'Rental vacancy now, without seasonal homes (target 5%)', '2.1%', 'Unavailable: not published for this place', 'Commitment Met', 's growth, 2024', 'About 9 of the 84 new homes (11.2% of people in households have a disability)']) {
        assert(pdfText.includes(want), 'the summary PDF lacks ' + want);
      }
      const ks = sheets['SB24-174 basics'].rows.map((x) => (x.k || '') + ' ' + (x.v || '')).join(' | ');
      assert(ks.includes('All homes 126') && ks.includes('Jobs paying $15,000 a year or less 812') && ks.includes('Not built yet'), 'the basics sheet differs from the PDF: ' + ks.slice(0, 300));
    } finally {
      delete window.__HNA_summaryEdition;
      delete window.__HNA_summaryBasics;
    }
  });

  await test('a town where LEHD counts no jobs: its free summary names the data\'s year and gives no share of no jobs (Haswell, 8 Dec 2026)', async () => {
    // Haswell's real place record: 0 jobs located there, the data's year, and no yearly series (a series of a town
    // with no jobs is empty). The summary said "year unavailable: no LEHD data loaded" beside its 2024 job counts,
    // and "Local jobs held by in-commuters: 0%". Fruita's page stands in for the rest; only the LEHD record differs.
    const haswell = placeLehd['0834740'] && placeLehd['0834740'].lehd;
    assert(haswell && haswell.C000 === 0 && Number.isFinite(haswell.year) && !Object.keys(haswell.annualEmployment || {}).length,
      'fixture changed: Haswell is no longer a place with no LEHD jobs and no yearly series');
    window.__HNA_summaryEdition = true;
    window.__HNA_summaryBasics = { status: '', years: '2024\u20132034', catchUp: null, keepUp: null, tooSmall: true, accessible: null,
      pay: { year: haswell.year, town: true, rows: [{ label: '$15,000 a year or less', jobs: 0 }, { label: '$15,000 to $40,000', jobs: 0 }, { label: 'over $40,000', jobs: 0 }] },
      checklist: [], prop123: '', sources: 'SB24-174.' };
    try {
      const r = await exportAll(Object.assign({}, CASES[1], { lehd: () => haswell }));
      const pdfText = r.pdf.join(' ');
      assert(!/year unavailable/.test(pdfText), 'the summary PDF says the LEHD year is unavailable');
      assert(pdfText.includes('LEHD LODES WAC ' + haswell.year), 'the summary PDF does not name LEHD LODES WAC ' + haswell.year);
      assert(pdfText.includes('LEHD LODES8 workplace jobs, ' + haswell.year), 'the jobs section lost its year');
      const share = sheets['SB24-174 basics'].rows.find((x) => x.k === 'Local jobs held by in-commuters');
      assert(share && share.v === 'No share: LEHD counts no jobs here', 'a town with no jobs gets a share: ' + JSON.stringify(share));
      assert(pdfText.includes('No share: LEHD counts no jobs here'), 'the summary PDF differs from the workbook on the share');
    } finally {
      delete window.__HNA_summaryEdition;
      delete window.__HNA_summaryBasics;
    }
    // A real share is still printed, and a band that did not load is not read as no jobs.
    window.__HNA_summaryEdition = true;
    window.__HNA_summaryBasics = { status: '', years: '2024\u20132034', catchUp: null, keepUp: null, tooSmall: true, accessible: null,
      pay: { year: 2024, town: true, rows: [{ label: '$15,000 a year or less', jobs: 0 }, { label: '$15,000 to $40,000', jobs: null }] },
      checklist: [], prop123: '', sources: 'SB24-174.' };
    try {
      const r = await exportAll(CASES[1]);
      const share = sheets['SB24-174 basics'].rows.find((x) => x.k === 'Local jobs held by in-commuters');
      assert(share && share.v === r.data.employment.commuteRatioPct + '%', 'a missing band was read as no jobs: ' + JSON.stringify(share));
    } finally {
      delete window.__HNA_summaryEdition;
      delete window.__HNA_summaryBasics;
    }
  });

  await test('a card\'s margin line and its 5-year twin stay apart from its source in the files (Haswell\'s home value, 8 Dec 2026)', async () => {
    // The page draws the margin and the twin as lines of their own (js/hna/hna-renderers.js applySnapshotReliability).
    await exportAll(CASES[0]);
    const el = document.getElementById('statHomeValueSrc');
    const was = el.innerHTML;
    try {
      el.innerHTML = '<span class="acs-moe" style="display:block">\u00b1$78,885 \u00b7 use with caution (Census range $54,415 to $212,185)</span>'
        + '<a href="#"><span style="white-space:nowrap">ACS 2024</span> <span style="white-space:nowrap">5-year DP04</span></a> \u00b7 raw floor'
        + '<span class="acs-five" style="display:block">5-year: $120,000</span>';
      sheets = {};
      await window.__HNA_exportExcel(window.__HNA_buildReportData(), 't.xlsx');
      const row = sheets.Summary.rows.find((x) => typeof x.k === 'string' && /home value/i.test(x.k));
      const text = JSON.stringify(row);
      assert(text.includes('$212,185) \u00b7 ACS 2024 5-year DP04 \u00b7 raw floor \u00b7 5-year: $120,000'), 'the margin, source and twin run together: ' + text.slice(0, 300));
    } finally { el.innerHTML = was; }
  });

  // Codex on #3552: the export's AMI gap picture and its ≤30% narrative name the source the gap file says it is on,
  // read from the file's meta.demand_source, so an ACS file reads ACS and a CHAS file reads CHAS.
  await test('the AMI gap picture and narrative name the gap file\'s own source (CHAS or ACS, Codex on #3552)', async () => {
    const files = ['data/co_ami_gap_by_place.json', 'data/co_ami_gap_by_county.json'];
    // recSource: the Mesa record's own source (a CHAS file can hold one record fallen back to ACS).
    const run = async (source, recSource) => {
      files.forEach((f) => { const j = readJson(f); j.meta.demand_source = source;
        if (j.counties) j.counties.forEach((r) => { r.demand_source = r.fips === '08077' && recSource ? recSource : source; });
        FETCH_OVERRIDES[f] = j; });
      freshRequire('js/hna/hna-export.js');
      const text = (await exportAll(CASES[0])).pdf.join(' '); // the county lead carries the ≤30% narrative
      // jsdom draws no canvas: a stub context lets the picture build, so its words can be read.
      const proto = window.HTMLCanvasElement.prototype, was = [proto.getContext, proto.toDataURL];
      proto.getContext = () => new Proxy({}, { get: (t, k) => (k === 'measureText' ? () => ({ width: 10 }) : (k in t ? t[k] : () => {})), set: (t, k, v) => { t[k] = v; return true; } });
      proto.toDataURL = () => 'data:image/png;base64,';
      let pic;
      try { pic = window.__HNA_gapPicture('08077'); } finally { [proto.getContext, proto.toDataURL] = was; }
      assert(pic, 'the gap picture did not build');
      return { text, pic: [pic.lead, pic.note, pic.source].join(' ') };
    };
    try {
      const chas = await run('chas_renter_by_hamfi');
      const acs = await run('acs_b25118_four_person_limit');
      const mixed = await run('chas_renter_by_hamfi', 'acs_b25118_four_person_limit');
      assert(/HUD CHAS 2019–2023 \(30–80% AMI\)/.test(chas.pic) && /rented or vacant for rent/.test(chas.pic), 'a CHAS file: the picture does not name CHAS: ' + chas.pic);
      assert(/each household at its own size’s limit/.test(chas.text), 'a CHAS file: the ≤30% narrative does not name CHAS');
      assert(!/CHAS/.test(acs.pic) && !/each household at its own size’s limit/.test(acs.text), 'an ACS file still names CHAS as the gap source: ' + acs.pic);
      assert(!/CHAS/.test(mixed.pic) && !/each household at its own size’s limit/.test(mixed.text), 'a CHAS file whose Mesa record fell back to ACS still names CHAS for Mesa: ' + mixed.pic);
      assert(/Census ACS/.test(acs.pic) && /Census ACS 2020–2024; HUD FY2026 income limits/.test(acs.text), 'an ACS file: the picture or narrative does not name ACS');
    } finally {
      files.forEach((f) => { delete FETCH_OVERRIDES[f]; });
      freshRequire('js/hna/hna-export.js');
    }
  });

  await test('a 0 AMI gap is exercised: Mesa\'s 60% AMI gap is 0 in the data', async () => {
    assert.strictEqual(rankOf('08077').metrics.ami_gap_60pct, 0, 'fixture changed: pick another zero-gap jurisdiction');
  });

  console.warn = realWarn;
  console.log(`\n${checks} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.warn = realWarn; console.error(e); process.exit(1); });
