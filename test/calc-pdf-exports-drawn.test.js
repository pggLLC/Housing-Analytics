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
// every page image) and then opens those images:
//   - every page carries one image, and every image is painted, not blank;
//   - the pages cover the whole capture, nothing cut or repeated;
//   - the file stays small enough to open and email (images under 40 MB);
//   - every chart on the page is drawn before it is captured;
//   - the page is back in its screen layout afterwards.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2' };
const ORIGIN = 'http://example.org';
const MAX_IMAGE_BYTES = 40 * 1024 * 1024;

const PDF_STUB = `
  window.__pdfs = [];
  window.jspdf = { jsPDF: function () {
    var doc = { pages: [[]], text: [] };
    var api = {
      internal: { pageSize: { getWidth: function () { return 612; }, getHeight: function () { return 792; } }, getNumberOfPages: function () { return doc.pages.length; } },
      addPage: function () { doc.pages.push([]); return api; },
      addImage: function (d, fmt, x, y, w, h) { doc.pages[doc.pages.length - 1].push({ data: String(d), fmt: fmt, y: y, h: h }); return api; },
      text: function (t) { doc.text.push(Array.isArray(t) ? t.join(' ') : String(t)); return api; },
      splitTextToSize: function (t) { return [String(t)]; },
      getTextWidth: function (t) { return String(t).length * 5; },
      save: function (name) { doc.name = name; window.__pdfs.push(doc); },
    };
    return new Proxy(api, { get: function (o, k) { return k in o ? o[k] : function () { return api; }; } });
  } };`;

async function inspect(page) {
  return page.evaluate(async () => {
    const doc = window.__pdfs[window.__pdfs.length - 1];
    const pages = [];
    let bytes = 0;
    let coverPt = 0;
    for (const imgs of doc.pages) {
      const out = [];
      for (const im of imgs) {
        bytes += im.data.length;
        coverPt += im.h;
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
    return { name: doc.name, pages, bytes, coverPt, text: doc.text.length };
  });
}

function check(label, r, expectPt) {
  const imagePages = r.pages.filter((p) => p.length);
  assert.ok(imagePages.length >= 5, `${label}: the PDF has the whole calculator (got ${imagePages.length} image pages)`);
  imagePages.forEach((imgs, i) => {
    assert.equal(imgs.length, 1, `${label}: page ${i + 1} carries one image, not the whole capture again`);
    const im = imgs[0];
    assert.equal(im.y, 0, `${label}: page ${i + 1} image starts at the top of the page`);
    assert.ok(im.w > 0, `${label}: page ${i + 1} image opens`);
    assert.ok(im.ink > 0.01, `${label}: page ${i + 1} is drawn, not blank (${(im.ink * 100).toFixed(1)}% ink)`);
  });
  assert.ok(Math.abs(r.coverPt - expectPt) < 2, `${label}: the pages cover the whole capture (${r.coverPt.toFixed(0)} pt of ${expectPt.toFixed(0)} pt)`);
  assert.ok(r.bytes < MAX_IMAGE_BYTES, `${label}: page images total ${(r.bytes / 1048576).toFixed(1)} MB, under ${MAX_IMAGE_BYTES / 1048576} MB`);
  console.log(`  ok  ${label}: ${imagePages.length} pages drawn, ${(r.bytes / 1048576).toFixed(1)} MB of images${r.text ? `, ${r.text} text lines` : ''}`);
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
    await page.waitForFunction(() => window.ExportPanel && window.html2canvas && window.jspdf
      && document.querySelectorAll('#dc-county-select option').length > 10, null, { timeout: 60000, polling: 300 });
    const county = await page.$$eval('#dc-county-select option', (os) => (os.find((o) => /Mesa/.test(o.text)) || {}).value);
    assert.ok(county, 'Mesa County is in the picker');
    await page.selectOption('#dc-county-select', county);
    await page.waitForTimeout(2500);

    // Record, at the moment each PDF captures the page, whether every chart on it is drawn.
    await page.evaluate(() => {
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
    const chartsBlankOnScreen = await page.evaluate(() => Array.from(document.querySelectorAll('main canvas'))
      .filter((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4 * 37) if (d[i]) return false; return c.width > 0; }).length);

    // "Export PDF" (results panel): captures the print layout of the page.
    await page.evaluate(() => { window.__pdfs.length = 0; });
    await page.click('#dcExportBtn');
    await page.waitForFunction(() => window.__pdfs.length === 1, null, { timeout: 120000, polling: 500 });
    const exportR = await inspect(page);
    check('Export PDF', exportR, await page.evaluate(() => window.__capturePt));
    await page.waitForFunction(() => !document.body.classList.contains('dc-print-mode'), null, { timeout: 5000, polling: 200 })
      .catch(() => assert.fail('Export PDF leaves the page in print layout'));

    // "Download PDF" (share bar): screenshots <main> plus text report pages.
    await page.evaluate(() => { window.__pdfs.length = 0; });
    await page.click('#dc-share-pdf');
    await page.waitForFunction(() => window.__pdfs.length === 1, null, { timeout: 120000, polling: 500 });
    const shareR = await inspect(page);
    check('Download PDF', shareR, await page.evaluate(() => window.__capturePt));
    assert.ok(shareR.text > 0, 'Download PDF keeps its searchable report pages');
    assert.equal(await page.evaluate(() => window.__printed || 0), 0, 'neither button fell back to the print dialog');
    const captures = await page.evaluate(() => window.__chartsAtCapture);
    assert.equal(captures.length, 2, 'both buttons captured the page');
    captures.forEach((charts, i) => {
      assert.ok(charts.length >= 1, `capture ${i + 1} includes the calculator's chart`);
      charts.forEach((c) => assert.ok(c.ink > 20, `${i ? 'Download PDF' : 'Export PDF'}: chart ${c.id} is drawn when the page is captured, not blank`));
    });
    assert.deepEqual(errors, [], 'no page errors');
    console.log(`  ok  every chart drawn at capture (${captures[0].length} and ${captures[1].length}), with animation frames held back (${chartsBlankOnScreen} blank on screen before export)`);
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
