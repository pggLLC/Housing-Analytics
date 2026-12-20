'use strict';
// Audit CX-36: the Design guide's graphic reads data/hna/dola_sya/08000.json,
// but the brief's prose was typed from an older forecast (870,000 / 18.2% /
// 20.7% beside a graphic showing 875K / 18.6% / 20.6%). Every 65+ count and
// share the brief states must round from the same file the graphic reads.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const sp = JSON.parse(fs.readFileSync('data/hna/dola_sya/08000.json', 'utf8')).seniorPressure;
const brief = JSON.parse(fs.readFileSync('data/policy_briefs_curated.json', 'utf8'))
  .briefs.find(b => b.id === 'livability-universal-design-2026');
assert.ok(brief, 'universal design brief present');
const at = y => { const i = sp.years.indexOf(y); assert.ok(i > -1, 'year ' + y + ' in file'); return { n: sp.pop65plus[i], s: sp.share65plus[i] }; };
const words = n => n >= 1e6 ? (Math.round(n / 1e4) / 100) + ' million' : (Math.round(n / 5000) * 5000).toLocaleString('en-US');
const pct = s => (Math.round(s * 10) / 10).toFixed(1) + '%';
const text = JSON.stringify(brief);
let checked = 0;
for (const y of [2020, 2030, 2050]) {
  const v = at(y);
  const re = new RegExp('about ([0-9.,]+(?: million)?) in ' + y, 'g');
  for (const m of text.matchAll(re)) { assert.equal(m[1], words(v.n), y + ' count matches the file'); checked++; }
}
for (const m of text.matchAll(/in (2020|2030|2050)(?: \(|, )([0-9.]+%)/g)) {
  assert.equal(m[2], pct(at(+m[1]).s), m[1] + ' share matches the file'); checked++;
}
assert.ok(checked >= 6, 'found the brief figures (' + checked + ')');
console.log('design-brief-seniors: ' + checked + ' figures match data/hna/dola_sya/08000.json');
