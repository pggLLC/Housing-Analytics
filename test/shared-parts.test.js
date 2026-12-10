'use strict';
// Shared parts only (paul's project rules, 6 Dec 2026: "isn't this just one style that has to be modified?"). Every
// page in the five steps draws its top through one function (hub/templates.js head with a step): the step bar with one
// place line and no breadcrumb, then kicker, title and first line. This renders each step page as cohoanalytics.com
// serves it, at 1280 and 390, and measures its shared parts against one reference page, the Rental market check: the
// page top, the header and its menus (closed and open), the title and body fonts, the primary and secondary buttons,
// and the one segmented switch (reference: the finder's view switch). Page bodies may differ; any difference in a
// shared part fails. The reference changes only on purpose, with before and after shots in its PR.
//
// The classic pages that still draw their own top are listed in ALLOWED below. The list may only shrink: a page on it
// that now matches fails too, so it must come off the list in the PR that converts it.
// Usage: node test/shared-parts.test.js   (the lab runs the same check, qa/shared-parts.test.js)
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
// The member tools' short public pages (scripts/lib/member-short-pages.mjs) exist only in the public build, so they are
// made here and served at short-<page> from the site's root, as cohoanalytics.com serves them at <page>.
const SHORT = {};
const server = http.createServer((req, res) => {
  const name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  if (SHORT[name]) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(SHORT[name]); }
  const file = path.join(ROOT, name);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': mime[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res);
}).listen(0, '127.0.0.1');
const G = '0828745';
const REF = 'deal-hub.html#/market?g=' + G;
// Every step page: step 1 (picker, finder), step 2 (a place's chapters, scenarios), step 3 (rental and buyer market
// checks), step 4 (deal calculator, quick for-sale estimate), step 5 (recommendation).
const PAGES = ['places-hub.html#/places', 'opportunities-hub.html#/finder', 'places-hub.html#/place/' + G + '/overview',
  'places-hub.html#/places/scenario?g=' + G, REF, 'deal-hub.html#/for-sale?g=' + G, 'deal-hub.html#/deal-calculator?g=' + G,
  'deal-hub.html#/sale-deal?g=' + G, 'deal-hub.html#/recommendation?g=' + G,
  // The Full market study's short public page, a step 3 page like the Rental market check.
  'short-deal-market-analysis.html?geoid=' + G,
  // The two calculator pages (step 4), on the shared top since this PR: the page head sits between the bar and <main>.
  'deal-calculator.html?geoid=' + G, 'for-sale-calculator.html?geoid=' + G,
];
// The other short member pages are not steps: a breadcrumb instead of the step bar, the same top and parts otherwise.
const SHORT_PAGES = ['for-sale-market-study.html', 'lihtc-opportunity-finder.html', 'hna-who-lives-here.html', 'hna-comparative-analysis.html'];
// They are measured against a hub page that is not a step either: the research library, under Learn.
const NONSTEP_REF = 'policy-hub.html#/research';
// Classic step and tool pages that still draw their own top. Each comes off in the PR that moves it onto the shared
// top: the calculator pages in their own PR (Codex and paul), the Full market study after HA #3253 (merged).
// Since 8 Dec 2026 the three pages that were listed here are member pages: this repo keeps only their short free
// pages, measured above (PAGES, SHORT_PAGES), and the full pages are held to the standard in the member build.
const ALLOWED = [];
const fails = []; let n = 0; const allowedSame = {};
const check = (ok, msg) => { n++; if (!ok) fails.push(msg); };

// Every step indicator on the page: the step bar, and any other visible "Step N of M" line outside it.
function steps() {
  const bars = document.querySelectorAll('nav.step-path').length;
  const extra = [...document.querySelectorAll('body *')].filter(e => !e.closest('nav.step-path') && e.children.length === 0 && e.getClientRects().length && /\bStep \d+ of \d+/.test(e.textContent)).map(e => e.textContent.trim().slice(0, 60));
  return { bars, extra };
}

function measure() {
  const bar = document.querySelector('nav.step-path');
  const crumbs = [...document.querySelectorAll('nav.crumbs')].filter(c => c.getClientRects().length);
  const h1 = document.querySelector('main .page-head h1') || document.querySelector('.page-head h1') || document.querySelector('main h1');
  const kind = document.querySelector('main .page-head .page-kind') || document.querySelector('.page-head .page-kind');
  const st = el => { if (!el) return null; const c = getComputedStyle(el); return [c.fontFamily, c.fontSize, c.fontWeight, c.color, c.lineHeight].join(' | '); };
  const seg = {};
  if (bar) bar.querySelectorAll('ol > li').forEach(li => {
    const key = li.classList.contains('sp-current') ? 'current' : li.classList.contains('sp-done') ? 'done' : li.classList.contains('sp-visited') ? 'visited' : 'todo';
    const box = li.querySelector('.sp-box');
    seg[key] = box ? getComputedStyle(box, '::before').backgroundColor + ' ' + getComputedStyle(box, '::before').height : null;
  });
  const place = bar && bar.querySelector('.sp-where .sp-place');
  const header = document.querySelector('header.site-header');
  const vis = el => el && el.getClientRects().length > 0;
  const boxStyle = el => { if (!el) return null; const c = getComputedStyle(el); return [c.backgroundColor, c.color, c.borderTopWidth, c.borderTopColor, c.borderRadius, c.fontFamily, c.fontSize, c.fontWeight, c.paddingTop, c.paddingLeft, c.minHeight].join(' | '); };
  const menus = [...document.querySelectorAll('header.site-header .menu-button:not([aria-current]), header.site-header .menu-toggle')].filter(vis).map(boxStyle);
  const current = document.querySelector('header.site-header .menu-button[aria-current]');
  const probe = document.createElement('p'); probe.textContent = 'Probe'; (document.querySelector('main') || document.body).appendChild(probe);
  const b = getComputedStyle(document.body);
  const prim = [...document.querySelectorAll('main .button-link:not(.secondary)')].find(vis);
  const sec = [...document.querySelectorAll('main .button-link.secondary')].find(vis);
  const bodyP = st(probe); probe.remove();
  const segs = [...document.querySelectorAll('main .seg-switch')].filter(vis).map(sw => {
    const on = sw.querySelector(':scope > [aria-current], :scope > [aria-pressed="true"]');
    const off = sw.querySelector(':scope > :not([aria-current]):not([aria-pressed="true"])');
    return [Math.round(sw.getBoundingClientRect().height), boxStyle(on) + ' | ' + (on ? getComputedStyle(on).boxShadow : ''), boxStyle(off)].join(' # ');
  });
  return {
    // Each style once: which menu is the current one (and so left out) differs by page.
    menus: [...new Set(menus)].join(' || '), currentMenu: vis(current) ? boxStyle(current) : null, bodyFont: [b.fontFamily, b.fontSize, b.lineHeight, b.color].join(' | '), bodyP,
    primary: boxStyle(prim), secondary: boxStyle(sec), segs,
    header: header ? Math.round(header.getBoundingClientRect().height) : null,
    // The bar's segments, and the title's distance under the bar: a long step name may wrap the bar's text line.
    bar: !!bar, barH: bar ? Math.round((bar.querySelector('ol') || bar).getBoundingClientRect().height) : null, crumbs: crumbs.length,
    seg, place: place ? place.innerHTML.replace(/href="[^"]*"/g, '').replace(/\s+/g, ' ').trim() : null,
    placeText: place ? place.textContent.replace(/\s+/g, ' ').trim() : '', placeLinks: place ? [...place.querySelectorAll('a[href]')].map(a => a.getAttribute('href')) : [],
    kindStyle: st(kind), h1Style: st(h1), h1Top: h1 ? Math.round(h1.getBoundingClientRect().top - (bar ? bar.getBoundingClientRect().bottom : -scrollY)) : null,
    title: h1 ? h1.textContent.trim() : null
  };
}

async function openMenu() {
  const vis = el => el && el.getClientRects().length > 0;
  const box = el => { if (!el) return null; const c = getComputedStyle(el); const r = el.getBoundingClientRect(); return [c.backgroundColor, c.borderTopWidth, c.boxShadow, c.paddingTop, c.fontFamily, Math.round(r.left), Math.round(r.width)].join(' | '); };
  const font = el => { if (!el) return null; const c = getComputedStyle(el); return [c.fontFamily, c.fontSize, c.fontWeight, c.color].join(' | '); };
  const toggle = document.querySelector('header.site-header .menu-toggle');
  const btn = document.querySelector('header.site-header .menu-button');
  if (vis(toggle)) toggle.click(); else if (btn) btn.click();
  await new Promise(r => setTimeout(r, 250));
  if (vis(toggle) && btn && btn.getAttribute('aria-expanded') !== 'true') { btn.click(); await new Promise(r => setTimeout(r, 250)); }
  const panel = [...document.querySelectorAll('header.site-header .mega')].find(vis);
  const out = [box(document.querySelector('#site-nav')), box(panel), font(panel && panel.querySelector('.mega-label')), font(panel && panel.querySelector('.mega-desc')), font(panel && panel.querySelector('.mega-title'))].join(' || ');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  if (btn && btn.getAttribute('aria-expanded') === 'true') btn.click();
  if (vis(toggle) && toggle.getAttribute('aria-expanded') === 'true') toggle.click();
  return out;
}

(async () => {
  const { shortPage } = await import(path.join(ROOT, 'scripts/lib/member-short-pages.mjs'));
  for (const f of ['deal-market-analysis.html', ...SHORT_PAGES]) SHORT['/short-' + f] = shortPage(f, fs.readFileSync(path.join(ROOT, f), 'utf8'));
  if (!server.listening) await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const bundled = chromium.executablePath();
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || (fs.existsSync(bundled) ? bundled : fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : await require('puppeteer').executablePath());
  // One font on every machine: system-ui and sans-serif resolve to DejaVu Sans (on the CI runner and most Linux
  // machines), so a line that wraps in CI wraps here too. DejaVu is wider than the fonts phones use, so it errs strict.
  const fc = path.join(require('os').tmpdir(), 'shared-parts-fonts.conf');
  const pin = f => '<match target="pattern"><test name="family"><string>' + f + '</string></test><edit name="family" mode="prepend" binding="strong"><string>DejaVu Sans</string></edit></match>';
  fs.writeFileSync(fc, '<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><include ignore_missing="yes">/etc/fonts/fonts.conf</include>' + pin('system-ui') + pin('sans-serif') + '</fontconfig>');
  const browser = await chromium.launch({ headless: true, executablePath, args: ['--no-sandbox'], env: { ...process.env, FONTCONFIG_FILE: fc } });
  const wait = page => page.waitForFunction(() => { const m = document.querySelector('main'); const h = m && (m.querySelector('h1') || document.querySelector('.page-head h1')); return h && !/Loading/.test(m.textContent.slice(0, 600)); }, null, { timeout: 60000 }).catch(() => {});
  for (const width of [1280, 390]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    // Shared assets the test server cannot serve (fonts, maps, the member site) are left out; they draw no top.
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort());
    await ctx.addInitScript(g => { try { localStorage.setItem('coho-lab-working', JSON.stringify({ geoid: g, label: 'Fruita', at: 1 })); } catch (e) { /* none */ } }, G);
    const page = await ctx.newPage();
    const got = {};
    for (const r of PAGES) {
      await page.goto(base + r); await wait(page); await page.waitForTimeout(800);
      got[r] = await page.evaluate(measure);
      got[r].open = await page.evaluate(openMenu);
      got[r].steps = await page.evaluate(steps);
    }
    const ref = got[REF];
    check(ref.bar && ref.crumbs === 0 && ref.h1Top && ref.menus && ref.bodyP && /\|/.test(ref.open), width + 'px reference is not fully measured: ' + JSON.stringify(ref));
    const fin = got['opportunities-hub.html#/finder'];
    const segRef = (fin.segs || [])[0];
    // One line, 44px, on desktop; on a phone every page's switch must match the finder's (checked below).
    check(segRef && (width < 500 || +segRef.split(' # ')[0] === 44), width + 'px: the finder has no one-line 44px view switch: ' + segRef);
    // Agreements, not copy (AGENTS.md): the place line names the working place and links to the place picker.
    const toPicker = links => links.some(h => /#\/places$/.test(h));
    const unnamed = fin.place;
    check(/Fruita/.test(fin.placeText) && toPicker(fin.placeLinks), width + 'px: the finder\'s place line does not name Fruita with a link to the picker: ' + fin.placeText);
    for (const r of PAGES) {
      if (r === REF) continue;
      const m = got[r], at = width + 'px ' + r;
      check(m.bar, at + ': no step bar');
      // One step indicator per page (UX re-test, 6 Dec 2026): the bar, and no second "Step N of 5" box below it.
      check(m.steps.bars === 1 && m.steps.extra.length === 0, at + ': ' + m.steps.bars + ' step bars and other step lines: ' + m.steps.extra.join(' | '));
      check(m.crumbs === 0, at + ': shows a breadcrumb under the step bar');
      // A title that names the place: the bar doesn't name it again, and still links to the picker.
      if (m.title && m.title.indexOf('Fruita') > -1) check(!/Fruita/.test(m.placeText) && toPicker(m.placeLinks), at + ': the title names Fruita and the bar names it again or has no way to change it: ' + m.placeText);
      else check(m.place === unnamed, at + ': place ' + JSON.stringify(m.place) + ' vs ' + JSON.stringify(unnamed));
      for (const k of ['header', 'barH', 'kindStyle', 'h1Style', 'h1Top', 'menus', 'open', 'bodyFont', 'bodyP'])
        check(m[k] === ref[k], at + ': ' + k + ' ' + JSON.stringify(m[k]) + ' vs reference ' + JSON.stringify(ref[k]));
      if (m.currentMenu && ref.currentMenu) check(m.currentMenu === ref.currentMenu, at + ': the current menu ' + m.currentMenu + ' vs reference ' + ref.currentMenu);
      for (const k of ['primary', 'secondary']) if (m[k] && ref[k]) check(m[k] === ref[k], at + ': ' + k + ' button ' + m[k] + ' vs reference ' + ref[k]);
      // On a phone a switch with longer labels may wrap to two lines; its style must still be the finder's.
      const segStyle = x => width < 500 ? String(x).split(' # ').slice(1).join(' # ') : x;
      m.segs.forEach((x, i) => check(segStyle(x) === segStyle(segRef), at + ': segmented switch ' + (i + 1) + ' ' + x + ' vs ' + segRef));
      for (const k of Object.keys(m.seg)) if (ref.seg[k]) check(m.seg[k] === ref.seg[k], at + ': ' + k + ' segment ' + m.seg[k] + ' vs ' + ref.seg[k]);
    }
    await page.goto(base + NONSTEP_REF); await wait(page); await page.waitForTimeout(800);
    const nref = await page.evaluate(measure);
    check(!nref.bar && nref.crumbs === 1 && nref.h1Top, width + 'px ' + NONSTEP_REF + ' is not a page with one breadcrumb and no step bar: ' + JSON.stringify(nref));
    for (const f of SHORT_PAGES) {
      await page.goto(base + 'short-' + f + '?geoid=' + G); await wait(page); await page.waitForTimeout(800);
      const m = await page.evaluate(measure), at = width + 'px ' + f + ' (short public page)';
      m.open = await page.evaluate(openMenu);
      check(!m.bar && m.crumbs === 1, at + ': not a step, so one breadcrumb and no step bar (bar ' + m.bar + ', breadcrumbs ' + m.crumbs + ')');
      for (const k of ['header', 'h1Top']) check(m[k] === nref[k], at + ': ' + k + ' ' + JSON.stringify(m[k]) + ' vs ' + NONSTEP_REF + ' ' + JSON.stringify(nref[k]));
      for (const k of ['kindStyle', 'h1Style', 'menus', 'open', 'bodyFont', 'bodyP', 'primary', 'secondary'])
        check(m[k] === ref[k], at + ': ' + k + ' ' + JSON.stringify(m[k]) + ' vs reference ' + JSON.stringify(ref[k]));
    }
    // The allow list only shrinks: a listed page that now draws the shared top (its header, h1 and step bar match the
    // reference) must come off the list.
    for (const f of ALLOWED) {
      check(fs.existsSync(path.join(ROOT, f)), 'allow list names a page that is gone: ' + f);
      await page.goto(base + f + '?geoid=' + G); await page.waitForTimeout(2500);
      const m = await page.evaluate(measure);
      const same = m.bar && m.crumbs === 0 && m.header === ref.header && m.h1Style === ref.h1Style && m.h1Top === ref.h1Top && m.barH === ref.barH;
      // A page matches when it matches at every width (the Full market study matches at 1280; on a phone its saved-projects
      // row still sits between the bar and the title).
      allowedSame[f] = (allowedSame[f] === undefined ? true : allowedSame[f]) && !!same;
    }
    await ctx.close();
  }
  for (const f of ALLOWED) check(!allowedSame[f], f + ' now matches the shared top at both widths: take it off the allow list in test/shared-parts.test.js');
  await browser.close(); server.close();
  console.log('shared parts: ' + (fails.length ? 'FAIL (' + fails.length + ' of ' + n + ')' : 'PASS (' + n + ' checks)'));
  fails.forEach(f => console.log('  ' + f));
  process.exit(fails.length ? 1 : 0);
})();
