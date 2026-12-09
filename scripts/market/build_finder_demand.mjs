#!/usr/bin/env node
// Counts, for every Colorado place, the renter households who qualify for a new tax-credit home
// within 15 miles of the place's center, and the tax-credit homes already there, with the Market
// analysis page's own engine (market-analysis.html, CHFA Market Study Guide rules). The Opportunity
// Finder reads the result to flag places with too few qualifying renters for a typical 9% building.
//
//   node scripts/market/build_finder_demand.mjs      (needs Playwright's Chromium)
//
// Writes data/market/finder-place-demand.json. Rerun when chfa_renter_demand_co.json, the CHFA
// limits or chfa-lihtc.json change.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const OUT = path.join(ROOT, 'data/market/finder-place-demand.json');
const MILES = 15;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.geojson': 'application/json', '.svg': 'image/svg+xml' };

// The market page and its engine are member code since 8 Dec 2026 (coho-backend gated/). Run with COHO_MEMBER_TREE
// set to a folder that holds them (coho-backend's gated/); every other file is served from this checkout.
const MEMBER_TREE = process.env.COHO_MEMBER_TREE ? path.resolve(process.env.COHO_MEMBER_TREE) : null;
function served(rel) {
  for (const base of [MEMBER_TREE, ROOT].filter(Boolean)) {
    const f = path.join(base, rel);
    if (f.startsWith(base) && fs.existsSync(f) && !fs.statSync(f).isDirectory()) return f;
  }
  return null;
}
{
  const page = served('/market-analysis.html');
  if (!page || /\bdata-member-link\b/.test(fs.readFileSync(page, 'utf8'))) {
    console.error(`${path.basename(new URL(import.meta.url).pathname)}: the market engine is member code; set COHO_MEMBER_TREE to coho-backend gated/.`);
    process.exit(2);
  }
}

const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, `http://${req.headers.host}`).pathname);
  const file = served(rel);
  if (!file) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));

const exe = ['/opt/pw-browsers/chromium'].find((p) => fs.existsSync(p));
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
const page = await browser.newPage();
// Map tiles and other outside requests are not needed for the counts.
await page.route((url) => !url.href.startsWith('http://127.0.0.1'), (route) => route.abort());
await page.goto(`http://127.0.0.1:${server.address().port}/market-analysis.html`);
await page.waitForFunction(() => window.PMAEngine && window.PMAEngine.whenDataReady, null, { timeout: 120000 });
await page.evaluate(() => window.PMAEngine.whenDataReady());

const places = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/co-place-centroids.json'), 'utf8')).byGeoid;
const out = {};
let missing = 0;
for (const [geoid, p] of Object.entries(places)) {
  const got = await page.evaluate(({ lat, lon, miles }) => {
    const E = window.PMAEngine, before = E._state.getLastResult();
    const sel = document.getElementById('pmaBufferSelect');
    sel.value = String(miles);
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    E.runAnalysis(lat, lon);
    const r = E._state.getLastResult();
    if (!r || r === before || r.lat !== lat || r.lon !== lon) return null;
    const den = E.projectCaptureDenominator(r);
    // No denominator means the demand data is unavailable, not zero renters.
    const qualified = den && Number.isFinite(Number(den.value)) ? Math.round(Number(den.value)) : null;
    // Penetration divides existing tax-credit homes by renters who qualify for any tax-credit tier
    // (20 to 80% AMI), the engine's own rule (js/market-analysis.js CHFA_PENETRATION_TIERS); capture
    // divides a new project's homes by renters who qualify for its tier (60% AMI).
    const anyRaw = den ? (den.penetrationValue != null ? den.penetrationValue : den.value) : null;
    const any = Number.isFinite(Number(anyRaw)) && anyRaw != null ? Math.round(Number(anyRaw)) : null;
    return { qualified, qualified_any_tier: any, existing: r.lihtcUnits == null ? null : r.lihtcUnits };
  }, { lat: p.lat, lon: p.lng, miles: MILES });
  if (!got) { missing++; continue; }
  out[geoid] = got;
}
await browser.close();
server.close();

const revision = execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD']).toString().trim();
const meta = {
  title: 'Qualifying renter households and existing tax-credit homes within 15 miles of each Colorado place',
  method: 'Market analysis engine (js/market-analysis.js) run at each place center with a 15-mile market area: qualified is the project capture denominator (renters who qualify at 60% AMI, 1-3 bedrooms, CHFA Market Study Guide demand rules); qualified_any_tier is the penetration denominator (renters who qualify at any tax-credit tier, 20 to 80% AMI); existing homes are the tax-credit homes the engine counts in the area. Each tract counts the share of its homes inside the circle: a town wholly inside counts in full, the rest by land share (2020 Census homes by town and tract).',
  fields: { qualified: 'capture denominator: renter households qualifying at 60% AMI', qualified_any_tier: 'penetration denominator: renter households qualifying at 20 to 80% AMI', existing: 'existing tax-credit homes in the circle' },
  miles: MILES,
  capture_limit: 0.85,
  capture_limit_source: 'CHFA 2027-2028 QAP (adopted), Section 2.B Market Conditions: capture rates above 85 percent are not accepted without additional data to support demand',
  capture_limit_url: 'https://www.chfainfo.com/getContentAsset/fc0028b4-7a54-457d-9a68-050da03ffb89/141d77fc-2e06-49eb-b14c-2ff58f5ce730/2027-2028-QAP.pdf?language=en-US',
  sources: ['data/market/chfa_renter_demand_co.json', 'data/chfa-lihtc.json', 'data/co-place-centroids.json', 'data/market/census2020-place-tract-housing-co.json', 'data/market/place_extents_co.json'],
  built_from: revision,
  generated: new Date().toISOString().slice(0, 10),
  places: Object.keys(out).length,
  places_without_result: missing,
};
fs.writeFileSync(OUT, JSON.stringify({ meta, places: out }, null, 0) + '\n');
console.log(`finder demand: ${meta.places} places, ${missing} without a result -> ${path.relative(ROOT, OUT)}`);
