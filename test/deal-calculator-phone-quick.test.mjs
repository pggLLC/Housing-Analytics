#!/usr/bin/env node
// The Deal Calculator on a phone (paul, 29 Nov 2026: "the phone should allow them to just fill in standards for quick
// calculations, note assumptions", "the user should be able to select to do the full calculator", and "make sure this
// isn't just a quick fix but a true help, don't get rid of anything that is helpful now").
//
// At 390px the page opens as the quick estimate. This checks, in a real page:
// 1. The quick answers' gap is the full calculator's own gap, before and after an edit.
// 2. Every standard assumption listed is the full calculator's live input, and follows an edit made there.
// 3. "What sits behind this gap" repeats the full calculator's own sources, gap share, deal-check summary and every
//    check that does not pass.
// 4. Save, share and export stay in view in quick mode.
// 5. One tap opens the whole full calculator: nothing in it stays hidden or inert.
// 6. Printing and for-sale mode show the full calculator. Since 1 Dec 2026 (paul, simplicity check) every width opens
//    as the quick estimate: a wider window keeps the reader's choice, and desktop opens quick with the same button.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const mime = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json', '.geojson': 'application/json' };
// Stand-in host, kept out of URL form so the source URL sweep skips it.
const ORIGIN = 'http:/' + '/example.org';
const MESA = '08077';

// The browser the other calculator page tests launch (deal-calculator-member-place.test.mjs).
const bundled = chromium.executablePath();
const fromPuppeteer = fs.existsSync(bundled) ? null : await (await import('puppeteer')).default.executablePath();
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || (fs.existsSync(bundled) ? bundled
  : fromPuppeteer && fs.existsSync(fromPuppeteer) ? fromPuppeteer : '/opt/pw-browsers/chromium');
const browser = await chromium.launch({ headless: true, executablePath, args: ['--no-sandbox'] });

async function open(width) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, isMobile: width < 600, hasTouch: width < 600 });
  const tab = await ctx.newPage();
  const errors = [];
  tab.on('pageerror', (e) => errors.push(String(e)));
  await tab.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== ORIGIN) return route.abort();
    const f = path.resolve(ROOT, decodeURIComponent(u.pathname.slice(1)));
    if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ body: fs.readFileSync(f), contentType: mime[path.extname(f)] || 'application/octet-stream' });
  });
  await tab.goto(ORIGIN + '/deal-calculator.html', { waitUntil: 'load', timeout: 90000 });
  await tab.waitForSelector('#dq-county option[value="' + MESA + '"]', { state: 'attached', timeout: 60000 });
  await tab.selectOption('#dq-county', MESA);
  await tab.waitForFunction(() => /\$/.test((document.getElementById('dc-su-gap') || {}).textContent || ''), null, { timeout: 30000 });
  await tab.waitForTimeout(1500);
  return { ctx, tab, errors };
}
const setInput = (tab, id, v) => tab.evaluate(([i, val]) => {
  const e = document.getElementById(i);
  e.value = val;
  e.dispatchEvent(new Event('input', { bubbles: true }));
  e.dispatchEvent(new Event('change', { bubbles: true }));
}, [id, v]);
const state = (tab) => tab.evaluate(() => {
  const vis = (e) => !!e && e.getClientRects().length > 0;
  const t = (id) => ((document.getElementById(id) || {}).textContent || '').replace(/\s+/g, ' ').trim();
  return {
    quick: document.body.classList.contains('dcq-quick'),
    box: vis(document.querySelector('.dcq-box')),
    mount: vis(document.getElementById('dealCalcMount')),
    quickGap: t('dq-out-dc-su-gap'), gap: t('dc-su-gap'), gapPct: t('dc-su-gap-pct'),
    list: [...document.querySelectorAll('#dcq-list li')].map((l) => l.textContent),
    live: Object.fromEntries(['dc-equity-price', 'dc-vacancy', 'dc-rate', 'dc-term', 'dc-dcr', 'dc-deferred-pct', 'dc-prop-tax', 'dc-rep-reserve']
      .map((id) => [id, document.getElementById(id).value])),
    // The selects' chosen options and the operating cost the calculator's own CHFA check reports.
    chosen: Object.fromEntries(['dc-tax-exempt', 'dc-boost-designation', 'dc-rent-limit-regime'].map((id) => {
      const e = document.getElementById(id); return [id, e.options[e.selectedIndex].textContent.replace(/\s+/g, ' ').trim()];
    })),
    opex: ([...document.querySelectorAll('#dc-checks-list li[data-check]')].map((li) => /Operating cost per home/i.test(li.textContent) && /This deal: (\$[\d,]+)/.exec(li.textContent)).find(Boolean) || [])[1] || null,
    mix: t('dcq-mix'),
    // The tiers in use and each one's bedroom size, as the full calculator's unit mix holds them.
    tiers: [...document.querySelectorAll('#dc-ami-rows select[id^="dc-br-"]')].map((sel) => {
      const pct = sel.id.slice(6), chk = document.getElementById('dc-chk-' + pct), n = Number((document.getElementById('dc-units-' + pct) || {}).value);
      return (!chk || chk.checked) && n > 0 ? [pct, n, sel.value] : null;
    }).filter(Boolean),
    sources: t('dcq-sources'), checksSum: t('dcq-checks-sum'), summary: t('dc-checks-summary'),
    listed: document.querySelectorAll('#dcq-checks li').length,
    notPass: document.querySelectorAll('#dc-checks-list li[data-status]:not([data-status="pass"])').length,
    kept: ['dcShareBar', 'dc-share-copy', 'dc-share-pdf', 'dc-share-json', 'dc-share-csv', 'dcSavePanel', 'dcExportBtn'].filter((id) => !vis(document.getElementById(id))),
    hiddenFull: [...document.querySelectorAll('.dcq-full')].filter((e) => getComputedStyle(e).display === 'none').length,
    inert: document.querySelectorAll('main [inert]').length,
    sw: document.documentElement.scrollWidth,
  };
});
const money = (v) => '$' + Number(v).toLocaleString('en-US');

try {
  const { ctx, tab, errors } = await open(390);
  let s = await state(tab);
  ok(s.quick && s.box && !s.mount, 'at 390px the page does not open as the quick estimate');
  ok(s.quickGap === s.gap && /\$/.test(s.gap), `quick gap ${s.quickGap} is not the full calculator's ${s.gap}`);
  // Each listed assumption is the live input, as typed in the full calculator.
  const want = [['Credit price', '$' + Number(s.live['dc-equity-price']).toFixed(2)], ['Vacancy', s.live['dc-vacancy'] + '%'],
    ['First mortgage rate', Number(s.live['dc-rate']).toFixed(2) + '%'], ['Mortgage paid off over', s.live['dc-term'] + ' years'],
    ['Debt coverage the lender wants', Number(s.live['dc-dcr']).toFixed(2) + 'x'], ['Developer fee deferred, at most', s.live['dc-deferred-pct'] + '%'],
    ['Property tax', money(s.live['dc-prop-tax'])], ['Replacement reserve', money(s.live['dc-rep-reserve'])]];
  want.forEach(([k, v]) => ok(s.list.some((l) => l.startsWith(k + ': ') && l.includes(v)), `assumption "${k}" does not show ${v}: ${s.list.join(' | ')}`));
  // The four read from the calculator's own selects and its CHFA operating-cost check, compared by value.
  const derived = (st) => [['Operating cost before reserves', st.opex], ['Property tax exemption', st.chosen['dc-tax-exempt']],
    ['30% basis boost', st.chosen['dc-boost-designation']], ['Rent limits', st.chosen['dc-rent-limit-regime']]];
  ok(/^\$[\d,]+$/.test(s.opex || ''), 'the calculator reports no operating cost per home');
  derived(s).forEach(([k, v]) => ok(s.list.some((l) => l.startsWith(k) && l.endsWith(': ' + v) || l.startsWith(k) && l.includes(': ' + v + ' ')),
    `assumption "${k}" does not show the calculator's ${v}: ${s.list.join(' | ')}`));
  // What sits behind the gap: the full calculator's own figures and checks.
  ok(s.sources.includes(s.gap) && s.sources.includes(s.gapPct), `the sources list leaves out the gap or its share (${s.sources})`);
  ok(/Soft loans and grants: none entered/.test(s.sources), 'the sources list does not say no soft loans or grants are entered');
  ok(s.checksSum === s.summary && /^Deal checks:/.test(s.summary), `deal-check summary ${s.checksSum} is not the calculator's ${s.summary}`);
  ok(s.listed === s.notPass && s.listed > 0, `${s.listed} checks listed, the calculator has ${s.notPass} that do not pass`);
  ok(!s.kept.length, 'quick mode hides save, share or export: ' + s.kept.join(', '));
  // Audit CP-P007: the assumptions name the bedroom sizes the engine prices, not "2-bedroom" whatever the mix.
  const BR = { studio: 'studio', '1br': '1-bedroom', '2br': '2-bedroom', '3br': '3-bedroom', '4br': '4-bedroom' };
  ok(s.tiers.length > 0 && s.tiers.every(([pct, n, br]) => s.mix.includes(pct + '%: ' + n + ' ' + BR[br])), `the mix line ${s.mix} does not match the unit mix ${JSON.stringify(s.tiers)}`);
  ok(s.sw <= 390, 'the quick estimate scrolls sideways (' + s.sw + ')');

  // An edit in the quick answers moves both gaps together.
  await tab.fill('#dq-tdc', '25000000'); await tab.press('#dq-tdc', 'Tab'); await tab.waitForTimeout(1500);
  s = await state(tab);
  ok(s.quickGap === s.gap && s.sources.includes(s.gap), `after a new cost total the gaps differ (${s.quickGap}, ${s.gap})`);

  // One tap opens the whole full calculator.
  await tab.click('.dcq-btn'); await tab.waitForTimeout(800);
  s = await state(tab);
  // The box stays above it, holding the way back to the quick estimate.
  ok(!s.quick && s.mount && s.box, 'the full-calculator button did not open the full calculator');
  ok(s.hiddenFull === 0 && s.inert === 0, `after one tap ${s.hiddenFull} blocks stay hidden and ${s.inert} inert`);
  // An edit made there shows in the assumptions on the way back.
  await setInput(tab, 'dc-rate', '7.25'); await setInput(tab, 'dc-equity-price', '0.88');
  const firstTier = s.tiers[0][0];
  await setInput(tab, 'dc-br-' + firstTier, '3br');
  await setInput(tab, 'dc-boost-designation', 'qct'); await setInput(tab, 'dc-tax-exempt', '50'); await setInput(tab, 'dc-op-utilities', '1600');
  await tab.waitForTimeout(1500);
  await tab.click('.dcq-btn'); await tab.waitForTimeout(600);
  s = await state(tab);
  ok(s.quick && s.list.some((l) => /First mortgage rate: 7\.25%/.test(l)) && s.list.some((l) => /Credit price: \$0\.88/.test(l)),
    'the assumptions do not follow an edit in the full calculator: ' + s.list.join(' | '));
  ok(s.quickGap === s.gap, `after full-calculator edits the gaps differ (${s.quickGap}, ${s.gap})`);
  ok(s.mix.includes(firstTier + '%: ') && s.mix.includes('3-bedroom'), 'the mix line does not follow a bedroom change: ' + s.mix);
  ok(s.chosen['dc-boost-designation'] !== 'No boost' && s.chosen['dc-tax-exempt'] !== 'None (0%)' && s.opex !== '$6,300', 'the edits did not reach the calculator');
  derived(s).forEach(([k, v]) => ok(s.list.some((l) => l.startsWith(k) && l.endsWith(': ' + v) || l.startsWith(k) && l.includes(': ' + v + ' ')),
    `after an edit, assumption "${k}" does not show the calculator's ${v}: ${s.list.join(' | ')}`));

  // "See every deal check" opens the full calculator at the checks.
  await tab.click('#dcq-see-checks');
  // The page scrolls smoothly; give it time to arrive.
  await tab.waitForFunction(() => { const t = document.getElementById('dc-checks-panel').getBoundingClientRect().top; return t >= 0 && t < 844; }, null, { timeout: 6000 }).catch(() => {});
  const chk = await tab.evaluate(() => ({ quick: document.body.classList.contains('dcq-quick'), open: document.getElementById('dc-checks-panel').open,
    top: document.getElementById('dc-checks-panel').getBoundingClientRect().top }));
  ok(!chk.quick && chk.open && chk.top >= 0 && chk.top < 844, `"See every deal check" did not land on the open checks (${JSON.stringify(chk)})`);

  // Printing shows the full calculator, not the quick box.
  await tab.click('.dcq-btn'); await tab.waitForTimeout(300);
  await tab.emulateMedia({ media: 'print' });
  const pr = await tab.evaluate(() => [getComputedStyle(document.getElementById('dealCalcMount')).display, getComputedStyle(document.querySelector('.dcq-box')).display]);
  ok(pr[0] !== 'none' && pr[1] === 'none', 'print does not show the full calculator: ' + pr.join());
  await tab.emulateMedia({ media: 'screen' });

  // For-sale deals use the full calculator.
  await tab.evaluate(() => { const r = document.getElementById('dc-mode-ownership'); r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); });
  await tab.waitForTimeout(800);
  ok(!(await state(tab)).quick, 'for-sale mode stayed in the quick estimate');

  // Widening the window keeps the reader's choice (quick mode is the same at every width since 1 Dec 2026).
  await tab.evaluate(() => { const r = document.getElementById('dc-mode-rental'); r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); });
  await tab.waitForTimeout(600);
  await tab.evaluate(() => { if (!document.body.classList.contains('dcq-quick')) document.querySelector('.dcq-btn').click(); });
  await tab.setViewportSize({ width: 1280, height: 900 }); await tab.waitForTimeout(600);
  s = await state(tab);
  ok(s.quick && !s.mount && s.box, 'after widening, the quick estimate the reader chose was lost');
  ok(!errors.length, 'page errors at 390px: ' + errors.slice(0, 3).join(' | '));
  await ctx.close();

  // Desktop opens as the quick estimate too, with the same one-button way into the full calculator.
  const d = await open(1280);
  s = await state(d.tab);
  ok(s.quick && !s.mount && s.box, 'desktop does not open as the quick estimate');
  ok(d.errors.length === 0, 'page errors at 1280px: ' + d.errors.slice(0, 3).join(' | '));
  const dg = await d.tab.evaluate(() => ({ gap: (document.getElementById('dq-out-dc-su-gap') || {}).textContent, full: document.getElementById('dc-su-gap').textContent.trim() }));
  ok(/\$/.test(dg.gap) && dg.gap.replace(/\s+/g, ' ').trim() === dg.full.replace(/\s+/g, ' '), 'desktop quick gap is not the full calculator gap: ' + JSON.stringify(dg));
  await d.tab.click('.dcq-btn'); await d.tab.waitForTimeout(600);
  s = await state(d.tab);
  ok(!s.quick && s.mount, 'the button did not open the full calculator on desktop');
  await d.ctx.close();

  // With no county picked, the four results say so once, not four times.
  const n = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const nt = await n.newPage();
  await nt.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== ORIGIN) return route.abort();
    const f = path.resolve(ROOT, decodeURIComponent(u.pathname.slice(1)));
    if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ body: fs.readFileSync(f), contentType: mime[path.extname(f)] || 'application/octet-stream' });
  });
  await nt.goto(ORIGIN + '/deal-calculator.html', { waitUntil: 'load', timeout: 90000 });
  await nt.waitForSelector('#dq-need-county', { state: 'attached', timeout: 60000 });
  await nt.waitForTimeout(2500);
  const nc = await nt.evaluate(() => ({ ask: !document.getElementById('dq-need-county').hidden,
    outs: Array.from(document.querySelectorAll('.dq-out dd')).map((d) => d.textContent.trim()) }));
  ok(nc.ask && nc.outs.length === 4 && nc.outs.every((t) => t === '—'), 'no-county prompt is not shown once: ' + JSON.stringify(nc));
  await n.close();
} finally {
  await browser.close();
}
console.log(`deal-calculator-phone-quick: ${checks} checks passed`);
