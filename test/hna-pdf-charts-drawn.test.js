'use strict';
// Every chart in the summary report PDF is drawn, even when the browser holds
// back animation frames (paul, 29 Nov 2026: "charts are not downloading in the
// free report!"). The place page builds that PDF from the HNA page loaded in a
// frame out of sight, and a browser may pause animation frames there, or in a
// tab in the background. Chart.js puts off resize() and update() while a first
// animation is still waiting for a frame, so the builder grabbed each canvas
// before it was ever drawn: 6 of 7 charts came out blank.
//
// Real page, real controller, real export module, real data files, Chart.js
// from js/vendor. requestAnimationFrame never fires. jsPDF is a small stand-in
// that records each image it is given; the test then counts painted pixels in
// each one.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json' };
const ORIGIN = 'http://example.org';
const FRUITA = '0828745';

const PDF_STUB = `
  window.__images = [];
  window.__saved = [];
  window.__text = [];
  window.jspdf = { jsPDF: function () {
    var api = {
      internal: { pageSize: { getWidth: function () { return 612; }, getHeight: function () { return 792; } }, getNumberOfPages: function () { return 1; } },
      text: function (t) { window.__text.push(Array.isArray(t) ? t.join(' ') : String(t)); return api; },
      addImage: function (d) { if (typeof d === 'string') window.__images.push(d); return api; },
      splitTextToSize: function (t) { return [String(t)]; },
      getTextWidth: function (t) { return String(t).length * 5; },
      save: function (name) { window.__saved.push(name); },
    };
    return new Proxy(api, { get: function (o, k) { return k in o ? o[k] : function () { return api; }; } });
  } };`;

(async () => {
  const bundled = chromium.executablePath();
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || (fs.existsSync(bundled) ? bundled : await require('puppeteer').executablePath());
  const browser = await chromium.launch({ headless: true, executablePath, args: ['--no-sandbox'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    // Animation frames are held back for the whole visit, as in a frame out of sight. (So the waits below poll
    // on a timer: Playwright's default polling runs on animation frames.)
    await page.addInitScript(() => { window.requestAnimationFrame = function () { return 1; }; });
    await page.route('**/*', async (route) => {
      const u = new URL(route.request().url());
      if (u.hostname === 'cdn.jsdelivr.net' && /jspdf/.test(u.pathname)) return route.fulfill({ body: PDF_STUB, contentType: 'text/javascript' });
      if (u.origin !== ORIGIN) return route.abort();
      const rel = decodeURIComponent(u.pathname.slice(1)) || 'index.html';
      const file = path.resolve(root, rel);
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({ status: 404, body: '' });
      return route.fulfill({ body: fs.readFileSync(file), contentType: mime[path.extname(file)] || 'application/octet-stream' });
    });
    // The address the place page's report frame opens (hub/hna.js oldHnaUrl).
    await page.goto(`${ORIGIN}/housing-needs-assessment.html?geoid=${FRUITA}&auto=1&classic=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction((g) => window.HNAController && window.HNAController.whenSettled && window.__HNA_exportPdf && window.jspdf
      && window.HNAState && window.HNAState.state.current && String(window.HNAState.state.current.geoid) === g, FRUITA, { timeout: 60000, polling: 300 });
    await page.waitForLoadState('load');
    await page.evaluate(() => window.HNAController.whenSettled());
    await page.waitForFunction(() => window.Chart && Object.values(window.Chart.instances || {}).length >= 5, null, { timeout: 30000, polling: 300 });

    const result = await page.evaluate(async () => {
      // Whether js/glossary.js wraps a term in a card's source line depends on what was on screen when it swept,
      // so wrap one here the way it does: the home value card's source, as in paul's Fruita PDF (29 Nov).
      const src = document.getElementById('statHomeValueSrc');
      if (src && !src.querySelector('.gl-tooltip-popup')) {
        src.innerHTML = src.innerHTML.replace('ZHVI', '<abbr class="gl-tooltip-trigger" tabindex="0" aria-label="Zillow Home Value Index" data-glossary-term="ZHVI">ZHVI' +
          '<span class="gl-tooltip-popup" aria-hidden="true"><strong>Zillow Home Value Index</strong>Zillow\'s estimate of the typical home value in an area.</span></abbr>');
      }
      await window.__HNA_exportPdf();
      const out = [];
      for (const u of window.__images) {
        out.push(await new Promise((res) => {
          const im = new Image();
          im.onload = () => {
            const c = document.createElement('canvas');
            c.width = im.width; c.height = im.height;
            const x = c.getContext('2d');
            x.drawImage(im, 0, 0);
            const d = x.getImageData(0, 0, c.width, c.height).data;
            let ink = 0;
            for (let i = 3; i < d.length; i += 40) if (d[i]) ink += 1;
            res({ w: im.width, h: im.height, ink });
          };
          im.onerror = () => res({ w: 0, h: 0, ink: 0 });
          im.src = u;
        }));
      }
      return { saved: window.__saved, images: out, text: window.__text.join('\n') };
    });

    assert.equal(result.saved.length, 1, 'one PDF is written');
    assert.ok(result.images.length >= 5, `the PDF carries the page's charts (got ${result.images.length})`);
    result.images.forEach((im, i) => {
      assert.ok(im.ink > 500, `chart ${i + 1} of ${result.images.length} is drawn, not blank (${im.w}x${im.h}, ${im.ink} painted samples)`);
    });
    // Glossary pop-ups stay out of the file's text: the home value card's source once read
    // "Zillow ZHVIZillow Home Value IndexZillow's estimate of the typical home value in an area." (29 Nov).
    const leaks = await page.evaluate(() => Array.from(document.querySelectorAll('.gl-tooltip-popup'))
      .map((n) => String(n.textContent || '').replace(/\s+/g, ' ').trim()).filter((t) => t.length > 25));
    assert.ok(leaks.length > 0, 'the page has glossary pop-ups to check against');
    for (const t of leaks) assert.ok(!result.text.replace(/\s+/g, ' ').includes(t), `the PDF text should not carry the glossary pop-up "${t.slice(0, 60)}"`);
    console.log(`  ok  no glossary pop-up text (${leaks.length} checked) in the PDF`);
    console.log(`  ok  ${result.images.length} of ${result.images.length} PDF charts drawn with animation frames held back`);
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
