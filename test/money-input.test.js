'use strict';

// Dollar boxes show commas (paul, 6 Dec 2026: "dollars should have commas everywhere"), and nothing that reads
// them changes: js/money-input.js turns a data-money number box into a text box that shows 20,000,000 while its
// .value still hands back "20000000", as the number box did, so the math, share links, deal files, saved deals
// and the PDF read the same digits. This checks that contract in jsdom, and that the calculator's dollar boxes
// carry data-money.

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'js/money-input.js'), 'utf8');
let passed = 0;
function check(name, fn) { fn(); passed++; console.log('  ok', name); }

const dom = new JSDOM('<!doctype html><body>' +
  '<input id="tdc" type="number" data-money min="0" step="100000" value="20000000">' +
  '<input id="gain" type="number" data-money="signed" step="1000" value="-25000">' +
  '<input id="rate" type="number" step="0.01" value="6.5">' +
  '<input id="cap" type="number" data-money min="0" max="5000" step="1000" value="4500">' +
  '<input id="ro" type="number" data-money readonly value="1857">' +
  '</body>', { runScripts: 'outside-only', pretendToBeVisual: true });
const w = dom.window, d = w.document;
w.eval(src);
const $ = (id) => d.getElementById(id);
const shown = (el) => w.HTMLInputElement.prototype.__lookupGetter__('value').call(el);

check('a dollar box becomes a text box with a number keypad and shows commas', () => {
  assert.strictEqual($('tdc').type, 'text');
  assert.strictEqual($('tdc').getAttribute('inputmode'), 'decimal');
  assert.strictEqual(shown($('tdc')), '20,000,000');
});
check('reading it gives the plain number a number box gave', () => {
  assert.strictEqual($('tdc').value, '20000000');
  assert.strictEqual(Number($('tdc').value), 20000000);
});
check('a box that may go below zero gets the full keyboard and keeps its sign', () => {
  assert.strictEqual($('gain').getAttribute('inputmode'), 'text');
  assert.strictEqual(shown($('gain')), '-25,000');
  assert.strictEqual($('gain').value, '-25000');
});
check('a box without data-money is left a number box', () => {
  assert.strictEqual($('rate').type, 'number');
  assert.strictEqual($('rate').value, '6.5');
});
check('writing a number shows commas and reads back exactly, cents included', () => {
  $('tdc').value = 1234567.5;
  assert.strictEqual(shown($('tdc')), '1,234,567.5');
  assert.strictEqual($('tdc').value, '1234567.5');
  $('tdc').value = '';
  assert.strictEqual($('tdc').value, '');
  assert.strictEqual(shown($('tdc')), '');
});
check('typed commas, spaces and a dollar sign read as the plain number', () => {
  $('tdc').focus();
  ['25,500,000', '$25,500,000', ' 25 500 000 '].forEach((typed) => {
    w.HTMLInputElement.prototype.__lookupSetter__('value').call($('tdc'), typed);
    assert.strictEqual($('tdc').value, '25500000', typed);
  });
});
check('text that is not a number reads as blank, as a number box does', () => {
  ['abc', '-', '.', '1,2a'].forEach((typed) => {
    w.HTMLInputElement.prototype.__lookupSetter__('value').call($('tdc'), typed);
    assert.strictEqual($('tdc').value, '', typed);
  });
});
check('while the person types, a write keeps their text; leaving the box puts commas back', () => {
  $('tdc').focus();
  $('tdc').value = '3000000';
  assert.strictEqual(shown($('tdc')), '3000000');
  $('tdc').blur();
  assert.strictEqual(shown($('tdc')), '3,000,000');
  assert.strictEqual($('tdc').value, '3000000');
});
check('arrow keys still step by the box step, within min and max, and tell the page', () => {
  let inputs = 0, changes = 0;
  $('cap').addEventListener('input', () => inputs++);
  $('cap').addEventListener('change', () => changes++);
  const key = (k) => $('cap').dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  key('ArrowUp');
  assert.strictEqual($('cap').value, '5000', 'capped at max');
  key('ArrowDown'); key('ArrowDown');
  assert.strictEqual($('cap').value, '3000');
  assert.strictEqual(inputs, 3); assert.strictEqual(changes, 3);
  for (let i = 0; i < 6; i++) key('ArrowDown');
  assert.strictEqual($('cap').value, '0', 'held at min');
});
check('arrow keys follow the step grid as a number box does (Codex on #3245)', () => {
  const tdc = $('tdc');
  const key = (k) => tdc.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  tdc.value = '25550000'; key('ArrowUp');
  assert.strictEqual(tdc.value, '25600000', 'off the grid goes up to the next grid value');
  tdc.value = '25550000'; key('ArrowDown');
  assert.strictEqual(tdc.value, '25500000', 'off the grid goes down to the grid value below');
  key('ArrowDown');
  assert.strictEqual(tdc.value, '25400000', 'on the grid moves one step');
  // With no min, the grid starts at the markup's value (-25000, step 1000).
  const gain = $('gain');
  gain.value = '-24500';
  gain.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
  assert.strictEqual(gain.value, '-24000');
  tdc.value = '20000000';
});
check('leaving a box with text that is not a number clears it, so it never shows what the math reads as blank', () => {
  const tdc = $('tdc'); let changes = 0;
  const h = () => changes++; tdc.addEventListener('change', h);
  tdc.focus();
  w.HTMLInputElement.prototype.__lookupSetter__('value').call(tdc, '1,500.00.00');
  assert.strictEqual(tdc.value, '');
  tdc.blur();
  assert.strictEqual(shown(tdc), '');
  assert.strictEqual(changes, 1, 'the page hears the change');
  tdc.focus(); w.HTMLInputElement.prototype.__lookupSetter__('value').call(tdc, '1,500,000'); tdc.blur();
  assert.strictEqual(shown(tdc), '1,500,000'); assert.strictEqual(changes, 1, 'a good number is left alone');
  tdc.removeEventListener('change', h); tdc.value = '20000000';
});
check('a read-only box shows commas and arrow keys leave it alone', () => {
  assert.strictEqual(shown($('ro')), '1,857');
  $('ro').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
  assert.strictEqual($('ro').value, '1857');
});
(async () => {
  const late = d.createElement('div');
  late.innerHTML = '<input id="late" type="number" data-money value="45000">';
  d.body.appendChild(late);
  await new Promise((r) => setTimeout(r, 0));
  assert.strictEqual($('late').type, 'text');
  assert.strictEqual(shown($('late')), '45,000');
  assert.strictEqual($('late').value, '45000');
  passed++; console.log('  ok a box drawn after load gets commas too');

  // The calculator's dollar boxes carry data-money; its rate, percent and count boxes do not.
  const calc = fs.readFileSync(path.join(root, 'js/deal-calculator.js'), 'utf8');
  const page = fs.readFileSync(path.join(root, 'deal-calculator.html'), 'utf8');
  const quick = fs.readFileSync(path.join(root, 'js/deal-calculator-quick.js'), 'utf8');
  const mix = fs.readFileSync(path.join(root, 'js/components/dc-mix-options.js'), 'utf8');
  const tagged = (text, id) => new RegExp('id="' + id + '" type="number" data-money').test(text);
  ['dc-tdc', 'dc-senior-amount', 'dc-noi', 'dc-prop-tax', 'dc-rep-reserve', 'dc-grant-outside', 'dc-bond-amount',
    'dc-constr-loan', 'dc-credit-requested', 'dc-own-resale-principal', 'dc-pf-appraised', 'dc-size-land']
    .forEach((id) => assert.ok(tagged(calc, id), id + ' carries data-money'));
  ['dc-rate', 'dc-term', 'dc-units', 'dc-vacancy', 'dc-equity-price', 'dc-dcr']
    .forEach((id) => assert.ok(!tagged(calc, id), id + ' is not a dollar box'));
  ['rvbHomePrice', 'rvbMonthlyRent', 'dc-wf-lp-equity', 'dc-wf-buyout'].forEach((id) => assert.ok(tagged(page, id), id));
  assert.ok(!tagged(page, 'rvbMortgageRate'));
  assert.ok(tagged(quick, 'dq-tdc')); assert.ok(!tagged(quick, 'dq-units'));
  assert.ok(tagged(mix, 'dc-mix-gap-per-home'));
  assert.ok(/<script defer src="js\/money-input\.js"><\/script>\s*<script defer src="js\/deal-calculator\.js">/.test(page),
    'money-input.js loads before the calculator');
  // The for-sale page runs the same script, so it loads the same files (Codex audit V1, 6 Dec 2026: it had no
  // money-input.js, so its dollar boxes showed no commas).
  const forSale = fs.readFileSync(path.join(root, 'for-sale-calculator.html'), 'utf8');
  assert.ok(/<script defer src="js\/money-input\.js"><\/script>\s*<script defer src="js\/deal-calculator\.js">/.test(forSale),
    'money-input.js loads before the calculator on the for-sale page');
  const scripts = (t) => [...new Set(t.match(/src="js\/[^"]+"/g))].sort();
  assert.deepStrictEqual(scripts(forSale), scripts(page), 'the rental and for-sale calculator pages load the same js/ files');
  passed++; console.log('  ok the calculator\'s dollar boxes are marked, and only those');

  // In a real browser, new FormData(form) (how the deal hub reads its forms) gets the plain number too.
  let chromium = null;
  try { ({ chromium } = require('playwright')); } catch (e) { /* no browser here */ }
  if (chromium) {
    // The same browser the other page tests use: Playwright's own, else Puppeteer's (CI), else the preinstalled one.
    const bundled = chromium.executablePath();
    let fromPuppeteer = null;
    if (!fs.existsSync(bundled)) { try { fromPuppeteer = await (await import('puppeteer')).default.executablePath(); } catch (e) { /* not installed */ } }
    const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || (fs.existsSync(bundled) ? bundled
      : fromPuppeteer && fs.existsSync(fromPuppeteer) ? fromPuppeteer : '/opt/pw-browsers/chromium');
    const browser = await chromium.launch({ headless: true, executablePath, args: ['--no-sandbox'] });
    try {
      const page = await browser.newPage();
      await page.setContent('<form><input name="tdc" type="number" data-money value="20000000">' +
        '<input name="rate" type="number" value="6.5"><input name="cost" type="number" data-money value="1000">' +
        '<input name="cost" type="number" data-money value="2500000"></form>');
      await page.addScriptTag({ content: src });
      const got = await page.evaluate(() => {
        const f = document.forms[0], fd = new FormData(f);
        return { shown: f.elements.tdc.matches(':placeholder-shown') ? '' : HTMLInputElement.prototype.__lookupGetter__('value').call(f.elements.tdc),
          tdc: fd.get('tdc'), rate: fd.get('rate'), cost: fd.getAll('cost') };
      });
      assert.strictEqual(got.shown, '20,000,000');
      assert.strictEqual(got.tdc, '20000000');
      assert.strictEqual(got.rate, '6.5');
      assert.deepStrictEqual(got.cost, ['1000', '2500000']);
      passed++; console.log('  ok in a browser, a form read with FormData gets the plain number');

      // Arrow keys land where the browser's own number box would (stepUp/stepDown), in range and out of it.
      const grids = ['min="0" step="100000"', 'min="0" step="1000"', 'step="1000" value="-25000"', 'min="1" step="1"',
        'min="0" max="5000" step="1000"', 'min="0" step="25" value="350"', 'step="10000" value="500000"'];
      const values = ['0', '1', '25550000', '24999', '-24500', '350', '362', '4999', '5000', '7000', '', '123456.5', '-1'];
      const differ = [];
      for (const attrs of grids) {
        await page.setContent('<input id="n" type="number" ' + attrs + '><input id="m" type="number" data-money ' + attrs + '>');
        await page.addScriptTag({ content: src });
        for (const v of values) for (const k of ['ArrowUp', 'ArrowDown']) {
          const r = await page.evaluate(([v, k]) => {
            const n = document.getElementById('n'), m = document.getElementById('m'); n.value = v; m.value = v;
            try { if (k === 'ArrowUp') n.stepUp(); else n.stepDown(); } catch (e) { /* the box keeps its value */ }
            m.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
            return [n.value, m.value];
          }, [v, k]);
          if (r[0] !== r[1]) differ.push(attrs + ' ' + JSON.stringify(v) + ' ' + k + ': number box ' + r[0] + ', dollar box ' + r[1]);
        }
      }
      assert.deepStrictEqual(differ, [], 'arrow keys step as a number box does');
      passed++; console.log('  ok arrow keys land where a number box would, in ' + grids.length * values.length * 2 + ' cases');
    } finally { await browser.close(); }
  } else console.log('  (skipped the browser FormData check: Playwright is not installed)');
  console.log(`money-input: ${passed} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
