'use strict';
// The tornado chart reads the concept screen's equity range as dollar strings ("$12.2M"). It used to parse "$12.2M" as
// 12.2 dollars and a missing range as $0; now it reads K and M, and a missing range shows as unavailable (HA #3568).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'components', 'tornado-sensitivity.js'), 'utf8');
function chart(sens) {
  const dom = new JSDOM('<!doctype html><div id="m"></div>', { runScripts: 'outside-only' });
  dom.window.eval(src);
  dom.window.TornadoSensitivity.render(sens, 'm');
  return dom.window.document.getElementById('m');
}
const base = { demandSignalRange: { low: 'weak', high: 'strong' }, saturationRange: { low: '1 project', high: '3 projects' } };
let n = 0;
const m1 = chart(Object.assign({ equityPricingRange: { low: '$12.2M', high: '$13.1M', note: 'x' } }, base));
assert.match(m1.textContent, /\$12\.2M/); assert.match(m1.textContent, /\$13\.1M/); assert.doesNotMatch(m1.textContent, /\$0\.0M/); n++;
const m2 = chart(Object.assign({ equityPricingRange: { low: null, high: null, note: 'x' } }, base));
assert.doesNotMatch(m2.textContent, /\$0\.0M/);
assert.match(m2.textContent, /Equity sensitivity is unavailable/); n++;
const m3 = chart(Object.assign({ equityPricingRange: { low: '$450K', high: '$520K' } }, base));
assert.match(m3.textContent, /\$0\.5M/); n++;
console.log('tornado-sensitivity-equity: ' + n + ' passed');
