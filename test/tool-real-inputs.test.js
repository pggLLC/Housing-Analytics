'use strict';
// Every visitor tool, run the way a visitor runs it, with real Colorado inputs (paul, 8 Dec 2026: "things like this tool
// should have been caught by now ... this needs to be added to a quality check"). The live checks before this only
// confirmed that a tool page loads. This one types a place or an address, picks it, waits for the answer and fails when
// the answer is blank, an error, a stuck "Loading", or a dead end that does not say why and what to do next.
//
// Inputs are public places and public buildings (town halls, a courthouse, Denver's City and County Building), rural
// places, counties with thin data, a half road and rural county roads. Never a private address or a project's figures.
//
// Each case says what a useful answer looks like (want). An address case may instead end in the shared "address not
// found" sentence (site/geocode.js miss(): why, and what to try next), because the Census and OpenStreetMap services are
// outside the site; a blank result or a bare "no match" still fails.
// A case may instead give an agreement check (agree): what the page shows must match the data file it reads, so a
// rewording passes and a wrong figure fails (AGENTS.md: pin the agreement, not the copy).
//
// KNOWN lists cases that fail today and have an owner, so the check can join the quality gate. Empty now; it may only
// hold a case with a named owner thread, and a known case that starts to pass says so.
//
// Usage: node test/tool-real-inputs.test.js            (the repository, served on localhost: the CI quality gate)
//        BASE=https://cohoanalytics.com/ node test/tool-real-inputs.test.js   (the live site: the weekly stale sweep)
//        ONLY=report,market node test/tool-real-inputs.test.js   (some tools only)
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.geojson': 'application/json', '.csv': 'text/csv' };

// Steps: fill (type into a box), pick (type, then tap the first matching place in the list), select (a dropdown option
// whose label starts with the text), click (a button by its words).
// A page still working: a loading line, or Land value's own "Looking up sales near the site…".
const BUSY = /Loading|Looking up/;
const MISS = /has this address\. Rural and county roads|did not answer|address lookup is not available/;
// The step bar's phone menu (data-sp-tenure-pick, lab #705) is a select in main too: the page's own picker is the one meant.
const CASES = [
  ['home', 'index.html', [['pick', '#home-place', 'Bayfield']], /Bayfield[\s\S]*renter households/],
  ['home', 'index.html', [['pick', '#home-place', 'Mineral County']], /Mineral County[\s\S]*renter households/],
  ['places', 'places-hub.html#/places', [['pick', '#place-q', 'Lake City']], /Housing needs assessment/],
  ['places', 'places-hub.html#/places', [['pick', '#place-q', 'San Juan County']], /Housing needs assessment/],
  ['report', 'places-hub.html#/report', [['pick', '#report-q', 'Fruita']], /Free report: Fruita[\s\S]*Renter households/],
  ['report', 'places-hub.html#/report', [['pick', '#report-q', 'Hinsdale County']], /Free report: Hinsdale County/],
  ['report', 'places-hub.html#/report', [['fill', '#report-q', 'Xyzzyq']], /No Colorado town or county matches[\s\S]*Check the spelling/],
  // Scenarios: the year-by-year table must agree with the forecast file the page reads for that place (a town's row in
  // the HNA place ledger, a county's own forecast), not with any sentence on the page.
  ['scenario', 'places-hub.html#/places/scenario', [['select', '#sc-g', 'Bayfield']], null, false, null,
    scenarioAgrees('data/hna/projections/places.json', (d) => d.places['0805265'], 'incremental_units_needed')],
  ['scenario', 'places-hub.html#/places/scenario', [['select', '#sc-g', 'Mineral County']], null, false, null,
    scenarioAgrees('data/hna/projections/08079.json', (d) => ({ years: d.years, v: d.housing_need.incremental_units_needed_dola }), 'v')],
  ['walk-bike', 'places-hub.html#/places/walk-bike', [['fill', '#wb-q', 'Lake City'], ['click', 'Show']], /In Lake City, \d+% of homes/],
  ['walk-bike', 'places-hub.html#/places/walk-bike', [['fill', '#wb-q', '448 E 1st St, Salida, CO'], ['click', 'Show']], /Around this address, \d+% of homes/, true],
  ['plan', 'places-hub.html#/places/plan', [['pick', '#plan-pick-q', 'Salida']], /Housing plan: Salida/],
  ['plan', 'places-hub.html#/places/plan', [['pick', '#plan-pick-q', 'Hinsdale County']], /Housing plan: Hinsdale County/],
  ['attract', 'places-hub.html#/places/attract-housing', [['select', 'main select:not([data-sp-tenure-pick])', 'San Juan County']], /DOLA/],
  ['incentives', 'places-hub.html#/places/incentives', [['fill', '#incentives-q', 'Fruita']], /1 of [\d,]+ jurisdictions/],
  ['finder', 'opportunities-hub.html#/finder', [['fill', '#finder-q', 'Hinsdale County']], /Lake City/],
  ['market', 'deal-hub.html#/market', [['fill', '#mk-site-q', 'Bayfield'], ['click', 'Check']], /Rental market check: Bayfield/],
  ['market', 'deal-hub.html#/market', [['fill', '#mk-site-q', 'Hinsdale County'], ['click', 'Check']], /Rental market check: Hinsdale County/],
  ['market', 'deal-hub.html#/market', [['fill', '#mk-site-q', '317 Henson St, Lake City, CO'], ['click', 'Check']], /Rental market check: 317 Henson St[\s\S]*Capture rate/, true],
  ['market', 'deal-hub.html#/market', [['fill', '#mk-site-q', 'K 1/2 Rd, Fruita, CO'], ['click', 'Check']], /Rental market check: K 1\/2/, true, /I 1\/2 Road/],
  ['market', 'deal-hub.html#/market', [['fill', '#mk-site-q', 'County Road 501, Bayfield, CO'], ['click', 'Check']], /Rental market check: County Road 501/, true],
  ['deal-calc', 'deal-hub.html#/deal-calculator', [['select', 'main select:not([data-sp-tenure-pick])', 'Hinsdale County']], /Working on: Hinsdale County/],
  ['recommendation', 'deal-hub.html#/recommendation', [['pick', '#recommendation-q', 'Bayfield']], /Recommendation: Bayfield[\s\S]*(homes for every 100|homes short for renters up to \d+% AMI[\s\S]*per 100)/], // the strip's title gives HUD's and Census's counts since lab #620
  ['recommendation', 'deal-hub.html#/recommendation', [['pick', '#recommendation-q', 'Mineral County']], /Recommendation: Mineral County/],
  ['for-sale', 'deal-hub.html#/for-sale', [['pick', '#for-sale-q', 'Salida']], /Buyer market check: Salida/],
  ['for-sale', 'deal-hub.html#/for-sale', [['pick', '#for-sale-q', 'San Juan County']], /Buyer market check: San Juan County/],
  ['sale-deal', 'deal-hub.html#/sale-deal', [['select', 'main select:not([data-sp-tenure-pick])', 'Mineral County']], /Price a buyer at 80% can pay\s*\$[\d,]+/],
  ['land-value', 'opportunities-hub.html#/opportunity/land-value', [['fill', 'main input[type=text]', '325 E Aspen Ave, Fruita, CO'], ['fill', 'main input[type=number]', '3'], ['click', 'Find sales near this site']], /vacant-land sales within [\d.]+ miles|sold for a middle of \$[\d,]+ an acre/, true],
  // Find pressed before the acres: the status under the button must say the acres are missing, not stay blank.
  ['land-value', 'opportunities-hub.html#/opportunity/land-value', [['fill', 'main input[type=text]', '250 N 5th St, Grand Junction, CO'], ['click', 'Find sales near this site']], null, false, null,
    async (page) => {
      await page.waitForFunction(() => { const e = document.querySelector('[data-lv-status]'); return e && e.textContent.trim(); }, null, { timeout: 15000 }).catch(() => {});
      const t = await page.evaluate(() => { const e = document.querySelector('[data-lv-status]'); return e ? e.textContent.trim() : null; });
      return t == null ? 'no status line under Find' : !t ? 'Find without acres leaves the status blank' : /acre/i.test(t) ? '' : 'status does not ask for the acres: ' + t;
    }],
  ['commuting', 'opportunities-hub.html#/opportunity/commuting', [['select', 'main select:not([data-sp-tenure-pick])', 'Fruita']], /Fruita \(city\): [\d,]+ of its [\d,]+ jobs/],
  ['ic-summary', 'deal-hub.html#/ic-summary', [['select', '#ic-g', 'Hinsdale County']], /one-page view of Hinsdale County/],
  ['data-map', 'data-hub.html#/data/map', [['fill', '#dm-q', 'Salida'], ['click', 'Find']], /around Salida/],
  ['data-map', 'data-hub.html#/data/map', [['fill', '#dm-q', '1199 Bayfield Pkwy, Bayfield, CO'], ['click', 'Find']], /around 1199 Bayfield/i, true],
  ['search', 'index.html#/search', [['fill', '#search-q', 'Lake City']], /\d+ results?/],
  ['deals', 'deal-hub.html#/deals', [['fill', '#deals-q', 'Hinsdale']], /No deals here match[\s\S]*Clear the filter/],
  ['glossary', 'data-hub.html#/data/glossary', [['fill', '#gloss-q', 'Xyzzyq']], /No terms here match[\s\S]*Clear the filter/],
  ['full-calc', 'deal-calculator.html', [['select', '#dq-county', 'Mesa County']], /Credit equity: \$[\d,]+/],
  ['forsale-calc', 'for-sale-calculator.html', [['select', '#dc-county-select', 'Chaffee County']], /Chaffee County/],
];
// A check that the scenario table (its data-v cells, not its words) matches the forecast file. Fetched through the page,
// so it reads the same file in the repository and on the live site. Returns why it fails, or ''.
function scenarioAgrees(file, rowOf, key) {
  return async (page) => {
    await page.waitForSelector('[data-table="sc-years"] tbody tr', { timeout: 40000 }).catch(() => {});
    return page.evaluate(async ([file, rowOf, key]) => {
      const rows = [...document.querySelectorAll('[data-table="sc-years"] tbody tr')]
        .map((tr) => [...tr.querySelectorAll('td')].map((td) => td.getAttribute('data-v')));
      if (rows.length < 2) return 'no year-by-year table';
      const rec = new Function('d', 'return (' + rowOf + ')(d)')(await (await fetch(file)).json());
      if (!rec) return 'no forecast row in ' + file;
      for (const r of rows) {
        const i = rec.years.indexOf(Number(r[0]));
        if (i < 0) return 'year ' + r[0] + ' is not in ' + file;
        const shown = Math.round(Number(r[3])), want = Math.round(rec[key][i]);
        if (shown !== want) return r[0] + ': table shows ' + shown + ' homes, ' + file + ' has ' + want;
      }
      return '';
    }, [file, String(rowOf), key]);
  };
}
// Fails today, with an owner. Shrink only.
const KNOWN = {
};
const BAD = /\bNaN\b|\bundefined\b|\[object Object\]|\bInfinity\b/;

const onLive = !!process.env.BASE;
let server, BASE = process.env.BASE;
if (!onLive) {
  server = http.createServer((req, res) => {
    const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': mime[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res);
  }).listen(0, '127.0.0.1');
}

async function step(page, s) {
  const [kind, sel, text] = s;
  if (kind === 'fill' || kind === 'pick') {
    const box = page.locator(sel).first();
    await box.waitFor({ state: 'visible', timeout: 20000 });
    await box.click(); await box.fill(''); await box.pressSequentially(text, { delay: 15 });
    if (kind === 'fill') return;
    // The list under the box: tap the first entry that starts with the typed name (not the header or step bar).
    await page.waitForFunction((name) => [...document.querySelectorAll('main a, main button, main [role=option]')]
      .some((e) => e.getBoundingClientRect().height > 0 && e.textContent.trim().toLowerCase().startsWith(name)), text.toLowerCase(), { timeout: 15000 }).catch(() => {});
    const hit = await page.evaluate((name) => {
      const c = [...document.querySelectorAll('main a, main button, main [role=option]')].filter((e) => e.getBoundingClientRect().height > 0 && !e.closest('nav, [class*="step"]'));
      const m = c.find((e) => e.textContent.trim().toLowerCase().startsWith(name));
      if (m) { m.click(); return true; }
      return false;
    }, text.toLowerCase());
    if (!hit) await page.keyboard.press('Enter');
  } else if (kind === 'select') {
    const box = page.locator(sel).first();
    await box.waitFor({ state: 'visible', timeout: 20000 });
    // A dropdown filled from a data file: wait for its options before choosing one.
    await page.waitForFunction(([s, name]) => { const e = document.querySelector(s); return e && [...e.options].some((o) => o.label.toLowerCase().includes(name)); }, [sel, text.toLowerCase().replace(/ county$/, '')], { timeout: 15000 }).catch(() => {});
    const label = await box.evaluate((e, name) => { const o = [...e.options].find((x) => x.label.toLowerCase().startsWith(name)) || [...e.options].find((x) => x.label.toLowerCase().includes(name)); return o ? o.label : null; }, text.toLowerCase());
    if (!label) throw new Error('no option "' + text + '" in ' + sel);
    await box.selectOption({ label });
  } else if (kind === 'click') {
    await page.locator('main button', { hasText: sel }).first().click({ timeout: 10000 });
  }
}

async function run(browser, c) {
  const [tool, route, steps, want, address, never, agree] = c;
  const name = tool + ' ' + steps.map((s) => s[2] || '').filter(Boolean)[0];
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message.split('\n')[0]));
  let text = '', why = '';
  try {
    await page.goto(BASE + route, { waitUntil: 'load', timeout: 45000 });
    for (const s of steps) await step(page, s);
    if (agree) {
      why = await agree(page);
      text = await page.evaluate(() => (document.querySelector('main') || document.body).innerText);
      if (!why && (text.match(BAD) || [])[0]) why = 'shows "' + text.match(BAD)[0] + '"';
      await page.close();
      return { name, why, missed: false, errors };
    }
    // Wait for the answer (or the address-miss sentence), up to 40 s: slow data and the geocoders included.
    await page.waitForFunction(([w, m, a]) => {
      const t = (document.querySelector('main') || document.body).innerText;
      return new RegExp(w[0], w[1]).test(t) || (a && new RegExp(m[0], m[1]).test(t));
    }, [[want.source, want.flags], [MISS.source, MISS.flags], !!address], { timeout: 40000 }).catch(() => {});
    text = await page.evaluate(() => (document.querySelector('main') || document.body).innerText);
    // A look-up still running at 40 s gets 40 s more: Land value's "Find sales" reads the state's parcel sales
    // service page by page, and on a slow afternoon it ran past 40 s and failed the gate with no fault on the page
    // (10 Dec 2026, CI on main). A page still busy after 80 s fails as "still loading".
    if (!want.test(text) && BUSY.test(text)) {
      await page.waitForFunction(([w, m, a, b]) => {
        const t = (document.querySelector('main') || document.body).innerText;
        return new RegExp(w[0], w[1]).test(t) || (a && new RegExp(m[0], m[1]).test(t)) || !new RegExp(b[0], b[1]).test(t);
      }, [[want.source, want.flags], [MISS.source, MISS.flags], !!address, [BUSY.source, BUSY.flags]], { timeout: 40000 }).catch(() => {});
      text = await page.evaluate(() => (document.querySelector('main') || document.body).innerText);
    }
    const good = want.test(text);
    if (good) why = '';
    else if (address && MISS.test(text)) why = '';
    else if (BUSY.test(text)) why = 'still loading after 80 s';
    else why = 'no useful answer: ' + text.replace(/\s+/g, ' ').slice(-160);
    if (!why && never && never.test(text)) why = 'answered for another street (' + text.match(never)[0] + ')';
    const bad = !why && good && (text.match(BAD) || [])[0];
    if (bad) why = 'shows "' + bad + '"';
  } catch (e) { why = 'error: ' + e.message.split('\n')[0]; }
  await page.close();
  return { name, why, missed: address && MISS.test(text) && !why && !want.test(text), errors };
}

(async () => {
  if (!onLive) { await new Promise((r) => server.on('listening', r)); BASE = 'http://127.0.0.1:' + server.address().port + '/'; }
  if (!/\/$/.test(BASE)) BASE += '/';
  const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
  const cases = CASES.filter((c) => !only || only.includes(c[0]));
  // PW_CHROMIUM: a local Chromium when the installed Playwright's own browser is not downloaded.
  // The browser: PW_CHROMIUM, else Playwright's own Chromium, else Puppeteer's (installed by npm ci), as
  // test/calc-pdf-exports-drawn.test.js does, so the check runs on a CI runner that never downloads Playwright's.
  const bundled = chromium.executablePath();
  const executablePath = process.env.PW_CHROMIUM || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
    (fs.existsSync(bundled) ? bundled : await require('puppeteer').executablePath());
  const browser = await chromium.launch({ headless: true, executablePath, args: ['--no-sandbox'] });
  const results = [];
  for (let i = 0; i < cases.length; i += 4) {
    results.push(...await Promise.all(cases.slice(i, i + 4).map((c) => run(browser, c))));
  }
  await browser.close();
  if (server) server.close();
  let failed = 0, known = 0, fixed = [];
  for (const r of results) {
    const k = KNOWN[r.name];
    if (!r.why) {
      console.log('  ✓ ' + r.name + (r.missed ? ' (not found: the page says why and what to try next)' : ''));
      if (k) fixed.push(r.name);
    } else if (k) { known++; console.log('  · ' + r.name + ': known, ' + k + ' (' + r.why + ')'); }
    else { failed++; console.log('  ✗ ' + r.name + ': ' + r.why); }
    if (r.errors.length) console.log('      page errors: ' + [...new Set(r.errors)].slice(0, 2).join(' ; '));
  }
  fixed.forEach((n) => console.log('  ! ' + n + ' passes now: remove it from KNOWN in test/tool-real-inputs.test.js'));
  console.log('\ntool real inputs (' + (onLive ? BASE : 'repository') + '): ' + (results.length - failed - known) + ' pass, ' + failed + ' fail, ' + known + ' known');
  process.exit(failed ? 1 : 0);
})();
