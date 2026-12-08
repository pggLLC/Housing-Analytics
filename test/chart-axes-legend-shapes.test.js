#!/usr/bin/env node
'use strict';
/**
 * The chart audit's legend check tells symbols apart by shape as well as color (#3322).
 *
 * scripts/audit/chart-axes-audit.mjs fails a legend whose entries share one color, which is how ten policy events on
 * economic-dashboard.html all drew in one indigo. On 8 Dec 2026 the daily audit failed the needs assessment's transit
 * map legend: its 2-mile screen is an outlined square and its stops are a small dot, in two near colors. A reader
 * tells them apart by shape, so the audit now compares shape (box, dot or line) too.
 *
 * This runs the audit's own in-page check (inspectPage) on fixtures in Chromium:
 *   - the real transit legend, built by js/transit-zone-map.js's own legend(), for a place and statewide: passes;
 *   - two same-color boxes, two same-color dots, two same-color SVG rects: each still fails;
 *   - an SVG dot and an SVG box of one color: passes.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');

// js/transit-zone-map.js keeps legend() private, so take its source as written and run it with the page's colors.
function transitLegend(statewide) {
  const src = fs.readFileSync(path.join(ROOT, 'js/transit-zone-map.js'), 'utf8');
  const m = /\n  function legend\(radius, statewide\) \{[\s\S]*?\n  \}\n/.exec(src);
  assert.ok(m, 'js/transit-zone-map.js still has function legend(radius, statewide)');
  const make = new Function('cssVar', 'isDark', 'esc', m[0] + '\nreturn legend;');
  // The live light-mode colors at the 8 Dec audit: accent #24405e, stop and line ink #1f2937.
  const legend = make((name, fallback) => (name === '--accent' ? '#24405e' : fallback), () => false, String);
  return legend(2, statewide);
}

const box = (c) => '<span style="display:inline-block;width:14px;height:14px;background:' + c + ';"></span>';
const dot = (c) => '<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:' + c + ';"></span>';
const svgOf = (shape) => '<svg width="12" height="12" viewBox="0 0 12 12">' + shape + '</svg>';

const FIXTURES = [
  { id: 'transit-place', html: transitLegend(false), fail: false },
  { id: 'transit-statewide', html: transitLegend(true), fail: false },
  { id: 'two-boxes', html: '<ul class="x-legend"><li>' + box('#24405e') + 'Area A</li><li>' + box('#24405e') + 'Area B</li></ul>', fail: true },
  { id: 'two-dots', html: '<ul class="x-legend"><li>' + dot('#1f2937') + 'Stop A</li><li>' + dot('#1f2937') + 'Stop B</li></ul>', fail: true },
  { id: 'two-svg-rects', html: '<ul class="x-legend"><li>' + svgOf('<rect width="12" height="12" fill="#24405e"/>') + 'Band A</li><li>' +
    svgOf('<rect width="12" height="12" fill="#24405e"/>') + 'Band B</li></ul>', fail: true },
  { id: 'svg-dot-and-box', html: '<ul class="x-legend"><li>' + svgOf('<circle cx="6" cy="6" r="5" fill="#24405e"/>') + 'Site</li><li>' +
    svgOf('<rect width="12" height="12" fill="#24405e"/>') + 'Area</li></ul>', fail: false }
];

(async () => {
  const { inspectPage } = await import(pathToFileURL(path.join(ROOT, 'scripts/audit/chart-axes-audit.mjs')).href);
  const bundled = chromium.executablePath();
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
    (fs.existsSync(bundled) ? bundled : fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : await require('puppeteer').executablePath());
  const browser = await chromium.launch({ headless: true, executablePath, args: ['--no-sandbox'] });
  let passed = 0;
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    for (const f of FIXTURES) {
      await page.setContent('<!doctype html><html><body style="font:16px sans-serif"><div id="' + f.id + '">' + f.html + '</div></body></html>');
      const { failures, legends } = await page.evaluate(inspectPage);
      assert.strictEqual(legends.length, 1, f.id + ': the legend is read (got ' + JSON.stringify(legends) + ')');
      const shared = failures.filter((x) => /legend entries share one color/.test(x.problem));
      if (f.fail) assert.strictEqual(shared.length, 1, f.id + ': same-shape keys of one color still fail');
      else assert.deepStrictEqual(shared, [], f.id + ': keys of different shapes pass');
      console.log('  ✓ ' + f.id + (f.fail ? ' fails: ' + shared[0].problem : ' passes'));
      passed += 1;
    }
  } finally {
    await browser.close();
  }
  console.log('chart-axes-legend-shapes: ' + passed + ' passed');
})().catch((e) => { console.error(e); process.exit(1); });
