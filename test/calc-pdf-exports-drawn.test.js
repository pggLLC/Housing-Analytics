'use strict';
// Both Deal Calculator PDFs come out whole, drawn and a sensible size, the way
// a real browser makes them (QA/QC, 29 Nov 2026).
//
// Why this exists: launch rehearsals clicked every export in headless Chromium
// and passed, while real browsers gave blank charts (HA #3067) and a 486 MB
// "Export PDF" that left the page in print layout (HA #3068). Headless Chromium
// runs animation frames that a real browser holds back in a frame out of sight
// or a tab in the background, and nothing opened the file that came out.
//
// So this test holds animation frames back for the whole visit, clicks the two
// PDF buttons, records what goes into each file (jsPDF is a stand-in that keeps
// every line of text and every picture) and then reads it back.
//
// Both buttons make the deal report (js/deal-report-pdf.js, 29 Nov 2026): a short
// written report checked against the calculator's own results (checkReport), with
// "Pre-fill from local need" splitting the homes by bedroom size from local renters.
// If the report cannot be built, each button falls back to a page picture PDF:
//   - every page carries one image, and every image is painted, not blank;
//   - the pages cover the whole capture, nothing cut or repeated;
//   - images under 40 MB; every chart drawn before it is captured;
//   - the page is back in its screen layout afterwards, no print dialog.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2' };
const ORIGIN = 'http://example.org';
const MAX_IMAGE_BYTES = 40 * 1024 * 1024;
const MAX_REPORT_BYTES = 5 * 1024 * 1024;

const PDF_STUB = `
  window.__pdfs = [];
  window.jspdf = { jsPDF: function () {
    var doc = { pages: [[]], text: [], pageText: [0], links: [] }; var cur = 0;
    var api = {
      internal: { pageSize: { getWidth: function () { return 612; }, getHeight: function () { return 792; } }, getNumberOfPages: function () { return doc.pages.length; } },
      addPage: function () { doc.pages.push([]); doc.pageText.push(0); cur = doc.pages.length - 1; return api; },
      addImage: function (d, fmt, x, y, w, h, alias) { doc.pages[cur].push({ data: String(d), fmt: fmt, x: x, y: y, w: w, h: h, alias: alias }); return api; },
      text: function (t) { doc.text.push(Array.isArray(t) ? t.join(' ') : String(t)); doc.pageText[cur] += 1; return api; },
      textWithLink: function (t, x, y, o) { doc.text.push(String(t)); doc.links.push({ page: cur + 1, url: o && o.url }); doc.pageText[cur] += 1; return api; },
      setPage: function (n) { cur = n - 1; return api; },
      splitTextToSize: function (t) { return [String(t)]; },
      getTextWidth: function (t) { return String(t).length * 5; },
      save: function (name) { doc.name = name; window.__pdfs.push(doc); },
    };
    // Not a promise: an unknown 'then' would make await wait for ever.
    return new Proxy(api, { get: function (o, k) { if (k === 'then') return undefined; return k in o ? o[k] : function () { return api; }; } });
  } };`;

async function inspect(page) {
  return page.evaluate(async () => {
    const doc = window.__pdfs[window.__pdfs.length - 1];
    const pages = [];
    let bytes = 0;
    for (const imgs of doc.pages) {
      const out = [];
      for (const im of imgs) {
        bytes += im.data.length;
        out.push(await new Promise((res) => {
          const el = new Image();
          el.onload = () => {
            const c = document.createElement('canvas');
            c.width = el.width; c.height = el.height;
            const x = c.getContext('2d');
            x.drawImage(el, 0, 0);
            const d = x.getImageData(0, 0, c.width, c.height).data;
            let ink = 0; let n = 0;
            for (let i = 0; i < d.length; i += 4 * 97) { n++; if (d[i] < 200 || d[i + 1] < 200 || d[i + 2] < 200) ink++; }
            res({ fmt: im.fmt, x: im.x, y: im.y, h: im.h, wPt: im.w, alias: im.alias, w: el.width, px: el.height, ink: ink / n });
          };
          el.onerror = () => res({ fmt: im.fmt, x: im.x, y: im.y, h: im.h, wPt: im.w, alias: im.alias, w: 0, px: 0, ink: 0 });
          el.src = im.data;
        }));
      }
      pages.push(out);
    }
    return { name: doc.name, pages, bytes, text: doc.text, pageText: doc.pageText, links: doc.links };
  });
}

const norm = (t) => String(t).replace(/[−–—]/g, '-').replace(/\s+/g, ' ');
const money = (v) => '$' + Math.round(v).toLocaleString('en-US');

// The deal report (29 Nov 2026 rewrite): a short written report, then an appendix with every input.
//   - the body names the deal's key figures exactly as the calculator shows them;
//   - every home row is there: income limit, size, homes, rent;
//   - the cash flow covers the hold period, year by year, and stops there;
//   - no "0 (worked example)" or "[illustrative]" lines in the body: those belong to the appendix;
//   - every page has text, the cover links back, pages are numbered, no pictures, a short file.
function checkReport(label, r, want) {
  const text = norm(r.text.join('\n'));
  const cut = text.indexOf('Appendix: sources, inputs and methods');
  assert.ok(cut > 0, `${label}: the appendix with every input is there`);
  const body = text.slice(0, cut);
  r.pageText.forEach((n, i) => assert.ok(n > 0, `${label}: page ${i + 1} has text, not blank`));
  for (const h of want.headings) assert.ok(body.includes(h), `${label}: section "${h}" is in the report`);
  for (const [k, v] of Object.entries(want.figures)) assert.ok(body.includes(v), `${label}: ${k} ${v} is in the report as the calculator shows it`);
  for (const row of want.rows) {
    const line = [row.tier, row.size, String(row.units), money(row.rent)].join(' ');
    assert.ok(body.includes(line), `${label}: home row "${line}" is in the report`);
  }
  for (let y = 1; y <= want.years; y++) assert.ok(new RegExp('(^|\\s)' + y + ' \\$').test(body), `${label}: cash flow year ${y} is in the report`);
  assert.ok(!new RegExp('(^|\\s)' + (want.years + 1) + ' \\$[\\d,]+ \\$').test(body), `${label}: the cash flow stops at the hold period (${want.years} years)`);
  assert.ok(!/\(worked example\)|\[illustrative\]|\[assumption\]/.test(body), `${label}: no input-by-input lines in the body`);
  assert.equal(r.pages.flat().length, 0, `${label}: no page pictures`);
  assert.ok(r.bytes < MAX_REPORT_BYTES, `${label}: under ${MAX_REPORT_BYTES / 1048576} MB`);
  // The cover link must open this deal: its target is the calculator's own share link for the deal (Codex P1, #3072).
  const cover = (r.links || []).filter((l) => l.page === 1);
  assert.ok(cover.length > 0, `${label}: the cover carries a link`);
  assert.ok(cover.some((l) => l.url === want.url), `${label}: the cover link opens this deal (${cover.map((l) => l.url).join(', ')} vs ${want.url})`);
  assert.ok(/Page 1 of \d+/.test(text), `${label}: pages are numbered`);
  assert.ok(r.pages.length <= 12, `${label}: a short report (${r.pages.length} pages with the appendix)`);
  console.log(`  ok  ${label}: ${r.pages.length} pages, ${Object.keys(want.figures).length} key figures, ${want.rows.length} home rows, ${want.years}-year cash flow, appendix`);
}

// What the calculator shows: its own display text for each key figure, its home rows and its hold period.
async function expected(page) {
  return page.evaluate(() => {
    const DC = window.__DealCalc, r = DC.getResult(), o = DC.getOutputRecords(r, 'rental');
    const figures = {};
    ['totalDevelopmentCost', 'annualCredits', 'creditEquity', 'firstMortgage', 'deferredDeveloperFee', 'fundingGap', 'dscr', 'breakEvenOccupancy', 'annualRents', 'stabilizedNoi']
      .forEach((k) => { if (o[k] && o[k].display && !o[k].unavailableReason) figures[k] = o[k].display; });
    const size = (b) => { const m = /^(\d)BR$/i.exec(b); return m ? m[1] + '-bedroom' : 'studio'; };
    return { figures, years: r.projection.years, url: window.__DealCalcShare.buildSnapshot().url,
      rows: r.pricedRows.filter((x) => x.units > 0).map((x) => ({ tier: x.tier === 'market' ? 'Market rate' : x.tier + '% AMI', size: size(x.bedrooms), units: x.units, rent: x.contractRent != null ? x.contractRent : x.rent })),
      headings: ['The deal at a glance', 'Homes and rents', 'Sources and uses', 'Operating budget, year 1', 'Main assumptions'] };
  });
}

// The screenshot PDF, kept as the fallback if the report cannot be built.
// With the COHO Analytics brand (js/components/coho-brand.js, paul 4 Dec 2026) the picture sits inside the
// page margins under the logo band, so the logo and the small mark are set aside before the checks below, and
// the capture's height is measured at the narrower picture width. pageW 612 pt is US Letter.
const BRAND = new Set(['coho-logo', 'coho-mark']);
function checkScreenshot(label, r, expectPt, opts = {}) {
  const branded = r.pages.some((p) => p.some((im) => BRAND.has(im.alias)));
  if (opts.branded !== undefined) assert.equal(branded, opts.branded, `${label}: ${opts.branded ? 'carries' : 'does not carry'} the COHO Analytics logo`);
  r = Object.assign({}, r, { pages: r.pages.map((p) => p.filter((im) => !BRAND.has(im.alias))) });
  const imagePages = r.pages.filter((p) => p.length);
  const margin = branded ? imagePages[0][0].x : 0;
  if (branded) {
    assert.ok(margin > 0 && imagePages.every((p) => Math.abs(p[0].x - margin) < 0.01), `${label}: every picture sits inside the same side margin`);
    expectPt *= (612 - 2 * margin) / 612;
  }
  assert.ok(imagePages.length >= 5, `${label}: the PDF has the whole calculator (got ${imagePages.length} image pages)`);
  let coverPt = 0;
  imagePages.forEach((imgs, i) => {
    assert.equal(imgs.length, 1, `${label}: page ${i + 1} carries one image, not the whole capture again`);
    const im = imgs[0];
    coverPt += im.h;
    // Unbranded: edge to edge from the top. Branded: page 1 under the logo band, the rest at the top margin.
    if (!branded) assert.equal(im.y, 0, `${label}: page ${i + 1} image starts at the top of the page`);
    else if (i === 0) assert.ok(im.y >= 90, `${label}: page 1 picture starts under the logo band (y ${im.y})`);
    else assert.equal(im.y, margin, `${label}: page ${i + 1} picture starts at the top margin`);
    if (branded) assert.ok(im.y + im.h <= 792 - margin + 0.5, `${label}: page ${i + 1} picture ends above the bottom margin and footer`);
    // The last page may be a short strip (under an inch) of the page's bottom margin, depending on where the page height
    // falls against a page break (it did once the member mix card joined the page, 29 Nov 2026); every other page must carry ink.
    const tail = i === imagePages.length - 1 && im.h < 72;
    // A sparse stretch of light input boxes can fall alone on a phone page (about 0.9% ink); a blank page draws none.
    assert.ok(tail || im.ink > 0.005, `${label}: page ${i + 1} is drawn, not blank (${(im.ink * 100).toFixed(1)}% ink)`);
  });
  assert.ok(Math.abs(coverPt - expectPt) < 2, `${label}: the pages cover the whole capture (${coverPt.toFixed(0)} pt of ${expectPt.toFixed(0)} pt)`);
  assert.ok(r.bytes < MAX_IMAGE_BYTES, `${label}: page images total ${(r.bytes / 1048576).toFixed(1)} MB, under ${MAX_IMAGE_BYTES / 1048576} MB`);
  console.log(`  ok  ${label}: ${imagePages.length} pages drawn, ${(r.bytes / 1048576).toFixed(1)} MB of images`);
}

(async () => {
  const bundled = chromium.executablePath();
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || (fs.existsSync(bundled) ? bundled : await require('puppeteer').executablePath());
  const browser = await chromium.launch({ headless: true, executablePath, args: ['--no-sandbox'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e.message)));
    if (process.env.DEBUG_PDF) page.on('console', (m) => console.log('[page]', m.type(), m.text().slice(0, 300)));
    // Animation frames held back for the whole visit, as a real browser does out of sight.
    await page.addInitScript(() => { window.requestAnimationFrame = function () { return 1; }; window.print = function () { window.__printed = (window.__printed || 0) + 1; }; });
    await page.route('**/*', async (route) => {
      const u = new URL(route.request().url());
      if (u.hostname === 'cdn.jsdelivr.net' && /jspdf/.test(u.pathname)) return route.fulfill({ body: PDF_STUB, contentType: 'text/javascript' });
      if (u.origin !== ORIGIN) return route.abort();
      const rel = decodeURIComponent(u.pathname.slice(1)) || 'index.html';
      const file = path.resolve(root, rel);
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({ status: 404, body: '' });
      return route.fulfill({ body: fs.readFileSync(file), contentType: mime[path.extname(file)] || 'application/octet-stream' });
    });
    await page.goto(`${ORIGIN}/deal-calculator.html`, { waitUntil: 'load' });
    // html2canvas, jsPDF and Chart.js load on the first PDF press (js/components/lazy-libs.js, 5 Dec 2026), so the page
    // opens without them.
    await page.waitForFunction(() => window.ExportPanel && window.DealReportPdf && window.CohoLazy
      && document.querySelectorAll('#dc-county-select option').length > 10, null, { timeout: 60000, polling: 300 });
    assert.equal(await page.evaluate(() => !!(window.html2canvas || window.jspdf)), false,
      'the PDF libraries wait for a PDF press (phone speed)');
    // The page opens as the quick estimate at every width (1 Dec 2026); this test drives the full calculator, so open it.
    await page.evaluate(() => { const b = document.querySelector('.dcq-btn'); if (b && document.body.classList.contains('dcq-quick')) b.click(); });
    const county = await page.$$eval('#dc-county-select option', (os) => (os.find((o) => /Mesa/.test(o.text)) || {}).value);
    assert.ok(county, 'Mesa County is in the picker');
    await page.selectOption('#dc-county-select', county);
    await page.waitForTimeout(2500);

    const want = await expected(page);
    assert.ok(Object.keys(want.figures).length >= 8 && want.rows.length >= 1, 'the calculator results were read');

    // "Export PDF" (results panel) and "Download PDF" (share bar) both make the deal report.
    await page.evaluate(() => { window.__pdfs = []; });
    await page.click('#dcExportBtn');
    await page.waitForFunction(() => window.__pdfs.length === 1, null, { timeout: +(process.env.PDF_TIMEOUT || 120000), polling: 500 });
    checkReport('Export PDF', await inspect(page), want);
    await page.waitForFunction(() => !document.body.classList.contains('dc-print-mode'), null, { timeout: 5000, polling: 200 })
      .catch(() => assert.fail('Export PDF leaves the page in print layout'));

    await page.evaluate(() => { window.__pdfs = []; });
    await page.click('#dc-share-pdf');
    await page.waitForFunction(() => window.__pdfs.length === 1, null, { timeout: +(process.env.PDF_TIMEOUT || 120000), polling: 500 });
    checkReport('Download PDF', await inspect(page), want);

    // The worked example has every home at 2 bedrooms, and the report says that is the starting setting.
    assert.ok(/starting setting, not a mix drawn from local need/.test(norm((await inspect(page)).text.join(' '))), 'a single default size is called out');
    // "Pre-fill from local need" also splits each band by bedroom size from the local renter count (paul, 29 Nov 2026).
    await page.click('#dc-ami-prefill');
    await page.waitForFunction(() => /Bedroom sizes from local renters/.test(document.getElementById('dc-ami-prefill-meta').textContent), null, { timeout: 60000, polling: 300 });
    await page.waitForTimeout(1500);
    const mix = await page.evaluate(() => [30, 40, 50, 60].map((t) => {
      const units = +document.getElementById('dc-units-' + t).value || 0;
      const split = ['studio', '1br', '2br', '3br', '4br'].map((b) => +document.getElementById('dc-units-' + t + '-' + b).value || 0);
      return { t, units, split, sum: split.reduce((a, b) => a + b, 0), prov: document.getElementById('dc-units-' + t + '-1br').getAttribute('data-provenance') };
    }));
    mix.forEach((m) => assert.equal(m.sum, m.units ? m.units : 0, `${m.t}% AMI: the bedroom split adds up to the band's ${m.units} homes`));
    assert.ok(mix.some((m) => m.split.filter((n) => n > 0).length > 1), 'at least one band gets more than one size');
    assert.ok(mix.filter((m) => m.units).every((m) => m.prov === 'data'), 'each split is marked with its source');
    const mixed = await expected(page);
    await page.evaluate(() => { window.__pdfs = []; });
    await page.click('#dc-share-pdf');
    await page.waitForFunction(() => window.__pdfs.length === 1, null, { timeout: +(process.env.PDF_TIMEOUT || 120000), polling: 500 });
    const mixedR = await inspect(page);
    checkReport('Download PDF, local bedroom mix', mixedR, mixed);
    assert.ok(!/starting setting/.test(norm(mixedR.text.join(' '))), 'no default-size note once a local mix is set');

    // Market-rate rents carry no credits: the report must not say the deal is financed with them (Codex P2, #3072).
    await page.selectOption('#dc-rent-limit-regime', 'market');
    await page.waitForTimeout(1500);
    await page.evaluate(() => { window.__pdfs = []; });
    await page.click('#dc-share-pdf');
    await page.waitForFunction(() => window.__pdfs.length === 1, null, { timeout: +(process.env.PDF_TIMEOUT || 120000), polling: 500 });
    const mkt = norm((await inspect(page)).text.join(' '));
    assert.ok(/financed with no tax credits/.test(mkt) && !/financed with 9% competitive credits/.test(mkt), 'market-rate rents: the report claims no credit financing');
    await page.selectOption('#dc-rent-limit-regime', 'chfa_lihtc');
    await page.waitForTimeout(1500);
    console.log('  ok  market-rate rents: no credit financing claimed');

    // Unrestricted homes carry their rent in the engine's `rent` field; the report must print it (Codex P2, #3072).
    const baseUnits = await page.inputValue('#dc-units');
    await page.fill('#dc-units', String(+baseUnits + 10));
    await page.dispatchEvent('#dc-units', 'input'); await page.dispatchEvent('#dc-units', 'change');
    await page.waitForTimeout(1500);
    const withMkt = await expected(page);
    const mktRows = withMkt.rows.filter((x) => x.tier === 'Market rate');
    assert.ok(mktRows.length && mktRows.every((x) => typeof x.rent === 'number'), 'the calculator prices the unrestricted homes');
    await page.evaluate(() => { window.__pdfs = []; });
    await page.click('#dc-share-pdf');
    await page.waitForFunction(() => window.__pdfs.length === 1, null, { timeout: +(process.env.PDF_TIMEOUT || 120000), polling: 500 });
    checkReport('Download PDF, with unrestricted homes', await inspect(page), withMkt);
    await page.fill('#dc-units', baseUnits);
    await page.dispatchEvent('#dc-units', 'input'); await page.dispatchEvent('#dc-units', 'change');
    await page.waitForTimeout(1500);

    // If the report cannot be built, both buttons still give a whole, drawn screenshot PDF.
    // Record, at the moment each PDF captures the page, whether every chart on it is drawn.
    // Load them as a PDF press does, so the capture can be watched.
    await page.evaluate(() => window.CohoLazy.load('pdf'));
    await page.evaluate(() => {
      window.__report = window.DealReportPdf; window.__realBuild = window.DealReportPdf.build;
      window.DealReportPdf.build = function () { return Promise.reject(new Error('report unavailable (test)')); };
      const real = window.html2canvas;
      window.__chartsAtCapture = [];
      window.html2canvas = function (node, opts) {
        window.__chartsAtCapture.push(Array.from(node.querySelectorAll('canvas')).filter((c) => {
          const r = c.getBoundingClientRect(); return r.width > 2 && r.height > 2 && getComputedStyle(c).display !== 'none';
        }).map((c) => {
          const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
          let ink = 0; for (let i = 3; i < d.length; i += 4 * 37) if (d[i]) ink++;
          return { id: c.id || (c.parentElement && c.parentElement.id) || '?', ink };
        }));
        return real.call(this, node, opts).then((cv) => { window.__capturePt = cv.height * (612 / cv.width); return cv; });
      };
    });
    await page.evaluate(() => { window.__pdfs = []; });
    await page.click('#dc-share-pdf');
    await page.waitForFunction(() => window.__pdfs.length === 1, null, { timeout: +(process.env.PDF_TIMEOUT || 120000), polling: 500 });
    const shareR = await inspect(page);
    checkScreenshot('Download PDF, fallback', shareR, await page.evaluate(() => window.__capturePt));
    assert.ok(shareR.text.length > 0, 'the fallback keeps its searchable report pages');

    await page.evaluate(() => { window.DealReportPdf = undefined; window.__pdfs = []; });
    await page.click('#dcExportBtn');
    await page.waitForFunction(() => window.__pdfs.length === 1, null, { timeout: +(process.env.PDF_TIMEOUT || 120000), polling: 500 });
    checkScreenshot('Export PDF, fallback', await inspect(page), await page.evaluate(() => window.__capturePt), { branded: true });
    await page.waitForFunction(() => !document.body.classList.contains('dc-print-mode'), null, { timeout: 5000, polling: 200 })
      .catch(() => assert.fail('Export PDF fallback leaves the page in print layout'));

    assert.equal(await page.evaluate(() => window.__printed || 0), 0, 'no button fell back to the print dialog');
    const captures = await page.evaluate(() => window.__chartsAtCapture);
    assert.equal(captures.length, 2, 'both fallbacks captured the page');
    captures.forEach((charts, i) => {
      assert.ok(charts.length >= 1, `capture ${i + 1} includes the calculator's chart`);
      charts.forEach((c) => assert.ok(c.ink > 20, `${i ? 'Export PDF' : 'Download PDF'} fallback: chart ${c.id} is drawn when the page is captured, not blank`));
    });
    // A phone (29 Nov 2026 file check): at 390 px the calculator is ~47,000 px tall. The page
    // picture went past what a browser canvas holds and came out as 108-118 blank pages.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(1500);
    if (!(await page.isVisible('#dc-county-select')) && (await page.$('.dcq-btn'))) { await page.click('.dcq-btn'); await page.waitForTimeout(1500); }
    const phoneTall = await page.$eval('main', (m) => m.scrollHeight);
    assert.ok(phoneTall > 30000, `the phone layout is the tall case (${phoneTall} px)`);
    await page.evaluate(() => { window.DealReportPdf = undefined; window.__pdfs = []; });
    await page.click('#dc-share-pdf');
    await page.waitForFunction(() => window.__pdfs.length === 1, null, { timeout: +(process.env.PDF_TIMEOUT || 120000), polling: 500 });
    checkScreenshot('Download PDF fallback on a phone', await inspect(page), await page.evaluate(() => window.__capturePt));
    await page.evaluate(() => { window.DealReportPdf = window.__report; window.DealReportPdf.build = window.__realBuild; window.__pdfs = []; });
    await page.click('#dc-share-pdf');
    await page.waitForFunction(() => window.__pdfs.length === 1, null, { timeout: +(process.env.PDF_TIMEOUT || 120000), polling: 500 });
    const phone = await inspect(page);
    assert.ok(phone.pages.length >= 3 && phone.pages.length <= 12, `report on a phone: a sensible page count (${phone.pages.length})`);
    phone.pageText.forEach((n, i) => assert.ok(n > 0, `report on a phone: page ${i + 1} has text`));
    phone.pages.flat().forEach((im, i) => assert.ok(im.ink > 0.01, `report on a phone: picture ${i + 1} is drawn`));
    console.log(`  ok  on a phone (${phoneTall} px tall): fallback ${'drawn'}, report ${phone.pages.length} pages of text`);
    assert.deepEqual(errors, [], 'no page errors');
    console.log(`  ok  fallback charts drawn at capture (${captures[0].length} and ${captures[1].length}), with animation frames held back`);
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
