#!/usr/bin/env node
/**
 * "Continue in Financials" under the Deal Calculator (js/components/calc-financials-link.js on deal-calculator.html).
 *
 * These checks lived in test/market-analysis-hub-page.test.mjs (block 10), which left HA with the Market Analysis
 * page on 8 Dec 2026. The calculator and its link stay public, so the part about them stays here, as it was:
 *  1. the page loads the link script just after js/deal-calculator-share.js, after the calculator, with the site notes;
 *  2. the rental and for-sale routes open views the Deal hub registers and hub/lab-config.js lets through, and those
 *     views read what the link sends (subject; mode-rental and tdc);
 *  3. in a page with the calculator drawn, the link sits under it, carries the share settings and the subject project
 *     as they are when it is used, and is absent before the calculator or the share script is there;
 *  4. in the for-sale mode it opens the for-sale screen, says so, and sends no subject project.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const scripts = html => [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map(m => m[1]);
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };

// 1. Load order on deal-calculator.html.
const calcScripts = scripts(read('deal-calculator.html'));
const at = f => calcScripts.indexOf(f);
ok(at('js/deal-calculator.js') > -1, 'deal-calculator.html no longer loads the calculator');
['js/data-connectors/hud-egis.js', 'js/transit-zone.js', 'js/components/calc-site-context.js'].forEach(f =>
  ok(at(f) > at('js/deal-calculator.js'), 'deal-calculator.html should load ' + f + ' after the calculator, for the site notes'));
ok(at('js/deal-calculator-share.js') > -1 && at('js/components/calc-financials-link.js') === at('js/deal-calculator-share.js') + 1,
  'the Financials link must load just after js/deal-calculator-share.js, whose settings it carries');
const src = read('js/components/calc-financials-link.js');
ok(!/DealCalcLinkParams\s*=/.test(src), 'on deal-calculator.html the Financials link must not hide the page\'s own share link');

// 2. The routes agree with the views the Deal hub registers.
const route = (/var ROUTE = '([^']+)';/.exec(src) || [])[1] || '';
const m = /^([a-z0-9-]+\.html)#\/([a-z0-9-]+)\?v=1&$/.exec(route);
ok(m, 'the hand-off route is not "<page>#/<view>?v=1&": ' + route);
const [, hubFile, view] = m;
const hubScripts = scripts(read(hubFile));
const registering = v => hubScripts.filter(f => f.startsWith('hub/') && fs.existsSync(path.join(root, f)) &&
  new RegExp("Shell\\.views\\[['\"]" + v + "['\"]\\]\\s*=").test(read(f)));
const registers = registering(view);
ok(registers.length === 1, hubFile + ' does not load a script that registers the "' + view + '" view the hand-off opens');
const hubs = JSON.parse((/var HUBS = (\{.*?\}), STARTS = /.exec(read('hub/lab-config.js')) || [])[1] || '{}');
ok((hubs[hubFile] || []).some(re => new RegExp(re).test('#/' + view) || new RegExp(re).test('#/' + view + '/')),
  'hub/lab-config.js does not let #/' + view + ' through on ' + hubFile + ', so the link would land on its start page');
ok(/['"]subject['"]/.test(read(registers[0])), registers[0] + ' no longer reads the subject setting the hand-off sends');

const sale = (/var SALE_ROUTE = '([^']+)';/.exec(src) || [])[1] || '';
const sm = /^([a-z0-9-]+\.html)#\/([a-z0-9-]+)\?v=1&$/.exec(sale);
ok(sm && sm[1] === hubFile, 'the for-sale hand-off route is not "' + hubFile + '#/<view>?v=1&": ' + sale);
const saleView = sm[2];
const saleReg = registering(saleView);
ok(saleReg.length === 1, hubFile + ' does not load a script that registers the "' + saleView + '" view the for-sale hand-off opens');
ok((hubs[hubFile] || []).some(re => new RegExp(re).test('#/' + saleView)), 'hub/lab-config.js does not let #/' + saleView + ' through on ' + hubFile);
ok(/mode-rental/.test(read(saleReg[0])) && /tdc/.test(read(saleReg[0])), saleReg[0] + ' no longer reads the for-sale settings the hand-off sends');

// 3. What the script does, in a page with the calculator drawn. The share script and subject project are stand-ins.
const opened = [];
const run = async ({ drawn = true, share = true, subject = { total_units: 40, unit_mix: [{ br: 2, ami: 60, count: 40 }] } } = {}) => {
  const dom = new JSDOM('<!doctype html><body><main id="main-content"><div id="dealCalcMount">' + (drawn ? '<input id="dc-units" value="40">' : '') + '</div></main></body>',
    { runScripts: 'outside-only', url: 'https://example.com/deal-calculator.html?units=40' });
  const w = dom.window;
  opened.push(w);
  const snap = { q: 'units=40&tr=a%3D1' };
  if (share) w.__DealCalcShare = { buildSnapshot: () => ({ url: 'https://example.com/deal-calculator.html#v=1&' + snap.q }) };
  if (subject) w.SubjectProject = { get: () => subject };
  w.eval(src);
  if (w.document.readyState === 'loading') await new Promise(r => w.document.addEventListener('DOMContentLoaded', r));
  const p = w.document.getElementById('maCalcHandoff');
  return { w, p, a: p && p.querySelector('a'), snap };
};
const parts = h => ({ route: h.slice(0, h.indexOf('?') + 1), q: new URLSearchParams(h.slice(h.indexOf('?') + 1)) });

try {
  const t = await run();
  ok(t.p && t.p.previousElementSibling && t.p.previousElementSibling.id === 'dealCalcMount', 'the link should sit just under the calculator');
  const href = () => t.a.getAttribute('href');
  ok(parts(href()).route === route.slice(0, -('v=1&'.length)) && parts(href()).q.get('v') === '1', 'the link should open the hub route with v=1 first');
  ok(/Financials/.test(t.a.textContent), 'the rental link should say Financials: ' + t.a.textContent);
  ok(parts(href()).q.get('units') === '40' && parts(href()).q.get('tr') === 'a=1', 'the link should carry the share script\'s settings as they are');
  ok(JSON.stringify(JSON.parse(parts(href()).q.get('subject'))) === JSON.stringify({ total_units: 40, unit_mix: [{ br: 2, ami: 60, count: 40 }] }), 'the link should carry the subject project whole');
  t.snap.q = 'units=52';
  t.a.dispatchEvent(new t.w.Event('pointerdown'));
  ok(parts(href()).q.get('units') === '52', 'the link should carry the numbers on screen when it is used, not when it was drawn');
  ok(t.a.textContent.trim() && t.p.querySelector('#' + t.a.getAttribute('aria-describedby')), 'the link should have words and a described note');
  ok(!parts((await run({ subject: null })).a.getAttribute('href')).q.has('subject'), 'with no subject project the link should still open, without one');
  ok(!(await run({ drawn: false })).p && !(await run({ share: false })).p, 'before the calculator is drawn, or without the share script, there should be no link yet');

  // 4. The for-sale mode.
  const own = await run();
  own.snap.q = 'mode-rental=ownership&tdc=18500000&units=42&county-select=08077';
  own.a.dispatchEvent(new own.w.Event('focus'));
  const oh = own.a.getAttribute('href');
  ok(oh.startsWith(sale) && parts(oh).q.get('mode-rental') === 'ownership' && parts(oh).q.get('tdc') === '18500000' && parts(oh).q.get('county-select') === '08077',
    'in the for-sale mode the link should open the for-sale screen with the share settings: ' + oh);
  ok(!parts(oh).q.has('subject'), 'a for-sale link carries no subject project');
  ok(!/Financials/.test(own.a.textContent) && /for sale/i.test(own.a.textContent), 'in the for-sale mode the link should not say Financials: ' + own.a.textContent);
  own.snap.q = 'units=40';
  own.a.dispatchEvent(new own.w.Event('focus'));
  ok(own.a.getAttribute('href').startsWith(route) && /Financials/.test(own.a.textContent), 'back in the rental mode the link should open Financials again');
} finally {
  opened.forEach(x => x.close()); // the script keeps looking for the calculator for a minute
}
console.log('calc-financials-link: ' + checks + ' checks passed');
