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
// Both buttons make the deal report (js/deal-report-pdf.js, 29 Nov 2026):
//   - every page has text; every section heading and table column is there;
//   - every figure the screen shows is in the report as text (3% slack for
//     chart axis labels, which travel inside the chart picture);
//   - each chart is a picture, drawn, not blank; the file stays small.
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
    var doc = { pages: [[]], text: [], pageText: [0] }; var cur = 0;
    var api = {
      internal: { pageSize: { getWidth: function () { return 612; }, getHeight: function () { return 792; } }, getNumberOfPages: function () { return doc.pages.length; } },
      addPage: function () { doc.pages.push([]); doc.pageText.push(0); cur = doc.pages.length - 1; return api; },
      addImage: function (d, fmt, x, y, w, h) { doc.pages[cur].push({ data: String(d), fmt: fmt, y: y, h: h }); return api; },
      text: function (t) { doc.text.push(Array.isArray(t) ? t.join(' ') : String(t)); doc.pageText[cur] += 1; return api; },
      textWithLink: function (t) { doc.text.push(String(t)); doc.pageText[cur] += 1; return api; },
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
            res({ fmt: im.fmt, y: im.y, h: im.h, w: el.width, px: el.height, ink: ink / n });
          };
          el.onerror = () => res({ fmt: im.fmt, y: im.y, h: im.h, w: 0, px: 0, ink: 0 });
          el.src = im.data;
        }));
      }
      pages.push(out);
    }
    return { name: doc.name, pages, bytes, text: doc.text, pageText: doc.pageText };
  });
}

// Every figure the screen shows (money, percent) as it would be read off the page.
const norm = (t) => String(t).replace(/[−–—]/g, '-').replace(/\s+/g, ' ');

// The deal report: real text, every table, charts as pictures, a small file.
function checkReport(label, r, screen) {
  const text = norm(r.text.join('\n'));
  assert.ok(r.pages.length >= 5, `${label}: the report has the whole calculator (got ${r.pages.length} pages)`);
  r.pageText.forEach((n, i) => assert.ok(n > 0, `${label}: page ${i + 1} has text, not blank`));
  for (const h of screen.headings) assert.ok(text.includes(h), `${label}: section "${h}" is in the report`);
  const lower = text.toLowerCase();
  for (const t of screen.tableHeads) assert.ok(lower.includes(t.toLowerCase()), `${label}: table column "${t}" is in the report`);
  for (const sl of screen.sliders) {
    const at = text.indexOf(sl.name);
    assert.ok(at !== -1 && text.slice(at, at + sl.name.length + 40).includes(sl.value), `${label}: slider "${sl.name}" is in the report with its setting ${sl.value}`);
  }
  const missing = screen.figures.filter((f) => !text.includes(f));
  assert.ok(screen.figures.length > 100, `${label}: the screen figures were read (${screen.figures.length})`);
  assert.ok(missing.length <= Math.ceil(screen.figures.length * 0.03),
    `${label}: every figure on screen is in the report as text (missing ${missing.length} of ${screen.figures.length}: ${missing.slice(0, 12).join(', ')})`);
  const imgs = r.pages.flat();
  assert.ok(imgs.length >= screen.charts, `${label}: each chart on screen is in the report (${imgs.length} pictures, ${screen.charts} charts)`);
  imgs.forEach((im, i) => {
    assert.ok(im.w > 0, `${label}: picture ${i + 1} opens`);
    assert.ok(im.ink > 0.01, `${label}: picture ${i + 1} is drawn, not blank (${(im.ink * 100).toFixed(1)}% ink)`);
  });
  assert.ok(r.bytes < MAX_REPORT_BYTES, `${label}: pictures total ${(r.bytes / 1048576).toFixed(2)} MB, under ${MAX_REPORT_BYTES / 1048576} MB`);
  assert.ok(/Open this deal in the Deal Calculator/.test(text), `${label}: the cover links back to the deal`);
  assert.ok(/Page 1 of \d+/.test(text), `${label}: pages are numbered`);
  if (process.env.DEBUG_PDF) console.log('missing:', missing.join(' | '));
  console.log(`  ok  ${label}: ${r.pages.length} pages of text, ${imgs.length} charts drawn, ${screen.figures.length - missing.length}/${screen.figures.length} screen figures, ${screen.sliders.length} slider settings, ${(r.bytes / 1048576).toFixed(2)} MB of pictures`);
}

// The screenshot PDF, kept as the fallback if the report cannot be built.
function checkScreenshot(label, r, expectPt) {
  const imagePages = r.pages.filter((p) => p.length);
  assert.ok(imagePages.length >= 5, `${label}: the PDF has the whole calculator (got ${imagePages.length} image pages)`);
  let coverPt = 0;
  imagePages.forEach((imgs, i) => {
    assert.equal(imgs.length, 1, `${label}: page ${i + 1} carries one image, not the whole capture again`);
    const im = imgs[0];
    coverPt += im.h;
    assert.equal(im.y, 0, `${label}: page ${i + 1} image starts at the top of the page`);
    assert.ok(im.ink > 0.01, `${label}: page ${i + 1} is drawn, not blank (${(im.ink * 100).toFixed(1)}% ink)`);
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
    await page.waitForFunction(() => window.ExportPanel && window.html2canvas && window.jspdf && window.DealReportPdf
      && document.querySelectorAll('#dc-county-select option').length > 10, null, { timeout: 60000, polling: 300 });
    const county = await page.$$eval('#dc-county-select option', (os) => (os.find((o) => /Mesa/.test(o.text)) || {}).value);
    assert.ok(county, 'Mesa County is in the picker');
    await page.selectOption('#dc-county-select', county);
    await page.waitForTimeout(2500);

    // Open the folded sections that hold sliders (stress test, waterfall), as a person checking them would.
    await page.evaluate(() => document.querySelectorAll('main details').forEach((d) => { if (d.querySelector('input[type=range]')) d.open = true; }));
    await page.waitForTimeout(800);
    // What the screen shows, read the way the report cleans text for a PDF font.
    const screen = await page.evaluate(() => {
      const clean = window.DealReportPdf.clean;
      const main = document.querySelector('main');
      const seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[aria-hidden="true"]'); };
      const headings = Array.from(main.querySelectorAll('h2')).filter(seen).map((h) => clean(h.innerText).replace(/\s+/g, ' ').trim()).filter((t) => t.length > 3);
      const tableHeads = Array.from(new Set(Array.from(main.querySelectorAll('table')).filter(seen).flatMap((t) => t.rows[0] ? Array.from(t.rows[0].cells) : [])
        .map((c) => clean(c.innerText).replace(/\s+/g, ' ').trim()).filter((t) => t.length > 1)));
      const figures = Array.from(new Set((clean(main.innerText).replace(/[−]/g, '-').match(/-?\$-?[\d,]+(?:\.\d+)?[KMB]?|\b\d+(?:\.\d+)?%/g) || [])));
      const charts = Array.from(main.querySelectorAll('canvas')).filter(seen).length
        + Array.from(main.querySelectorAll('svg')).filter((v) => { const r = v.getBoundingClientRect(); return seen(v) && r.width >= 120 && r.height >= 60; }).length;
      // Every visible slider, by its label as shown ("LIHTC equity price stress: $0.82/credit").
      const sliders = Array.from(main.querySelectorAll('input[type=range]')).filter(seen).map((r) => {
        const l = (r.labels && r.labels[0]) || r.closest('label');
        const v = l && (l.querySelector('strong[id$="-label"]') || l.querySelector('strong'));
        return l && v ? { name: clean(l.innerText).split(':')[0].replace(/\s+/g, ' ').trim(), value: clean(v.innerText).trim() } : null;
      }).filter(Boolean);
      return { headings, tableHeads, figures, charts, sliders };
    });
    assert.ok(screen.headings.length >= 3 && screen.tableHeads.length >= 10 && screen.charts >= 1 && screen.sliders.length >= 3, `the screen was read (${JSON.stringify({ h: screen.headings.length, t: screen.tableHeads.length, c: screen.charts, s: screen.sliders.length })})`);

    // "Export PDF" (results panel) and "Download PDF" (share bar) both make the deal report.
    await page.evaluate(() => { window.__pdfs.length = 0; });
    await page.click('#dcExportBtn');
    await page.waitForFunction(() => window.__pdfs.length === 1, null, { timeout: +(process.env.PDF_TIMEOUT || 120000), polling: 500 });
    checkReport('Export PDF', await inspect(page), screen);
    await page.waitForFunction(() => !document.body.classList.contains('dc-print-mode'), null, { timeout: 5000, polling: 200 })
      .catch(() => assert.fail('Export PDF leaves the page in print layout'));

    await page.evaluate(() => { window.__pdfs.length = 0; });
    await page.click('#dc-share-pdf');
    await page.waitForFunction(() => window.__pdfs.length === 1, null, { timeout: +(process.env.PDF_TIMEOUT || 120000), polling: 500 });
    checkReport('Download PDF', await inspect(page), screen);

    // If the report cannot be built, both buttons still give a whole, drawn screenshot PDF.
    // Record, at the moment each PDF captures the page, whether every chart on it is drawn.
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
    await page.evaluate(() => { window.__pdfs.length = 0; });
    await page.click('#dc-share-pdf');
    await page.waitForFunction(() => window.__pdfs.length === 1, null, { timeout: +(process.env.PDF_TIMEOUT || 120000), polling: 500 });
    const shareR = await inspect(page);
    checkScreenshot('Download PDF, fallback', shareR, await page.evaluate(() => window.__capturePt));
    assert.ok(shareR.text.length > 0, 'the fallback keeps its searchable report pages');

    await page.evaluate(() => { window.DealReportPdf = undefined; window.__pdfs.length = 0; });
    await page.click('#dcExportBtn');
    await page.waitForFunction(() => window.__pdfs.length === 1, null, { timeout: +(process.env.PDF_TIMEOUT || 120000), polling: 500 });
    checkScreenshot('Export PDF, fallback', await inspect(page), await page.evaluate(() => window.__capturePt));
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
    await page.evaluate(() => { window.DealReportPdf = undefined; window.__pdfs.length = 0; });
    await page.click('#dc-share-pdf');
    await page.waitForFunction(() => window.__pdfs.length === 1, null, { timeout: +(process.env.PDF_TIMEOUT || 120000), polling: 500 });
    checkScreenshot('Download PDF fallback on a phone', await inspect(page), await page.evaluate(() => window.__capturePt));
    await page.evaluate(() => { window.DealReportPdf = window.__report; window.DealReportPdf.build = window.__realBuild; window.__pdfs.length = 0; });
    await page.click('#dc-share-pdf');
    await page.waitForFunction(() => window.__pdfs.length === 1, null, { timeout: +(process.env.PDF_TIMEOUT || 120000), polling: 500 });
    const phone = await inspect(page);
    assert.ok(phone.pages.length >= 5 && phone.pages.length < 60, `report on a phone: a sensible page count (${phone.pages.length})`);
    phone.pageText.forEach((n, i) => assert.ok(n > 0, `report on a phone: page ${i + 1} has text`));
    phone.pages.flat().forEach((im, i) => assert.ok(im.ink > 0.01, `report on a phone: picture ${i + 1} is drawn`));
    console.log(`  ok  on a phone (${phoneTall} px tall): fallback ${'drawn'}, report ${phone.pages.length} pages of text`);
    assert.deepEqual(errors, [], 'no page errors');
    console.log(`  ok  fallback charts drawn at capture (${captures[0].length} and ${captures[1].length}), with animation frames held back`);
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
