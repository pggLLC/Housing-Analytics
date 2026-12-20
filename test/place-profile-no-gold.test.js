// No gold on the town profiles (owner rule, 3 Dec 2026: no gold anywhere, sandstone included). Audit CP-10 / Codex
// CX-30 (17 Dec 2026) found the land-holder bar on every static profile typed #d68910 for "companies" while the
// shared palette had dropped gold. Two agreements, not a pinned string:
//   1. every colour the profile template's land bar uses is a name hub/palette.css defines, so the bar follows the
//      shared palette;
//   2. no colour typed anywhere in the template or in the 482 built profiles is gold or sand (hue 25-60 degrees,
//      not grey), so a new chart that types one fails.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
let failed = 0;
const ok = (cond, msg) => { console.log((cond ? '  ✓ ' : '  ✗ ') + msg); if (!cond) failed++; };

const palette = fs.readFileSync(path.join(ROOT, 'hub/palette.css'), 'utf8');
const defined = new Set([...palette.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]));

function hue(hex) {
  const h = hex.length === 4 ? hex.slice(1).split('').map((c) => c + c).join('') : hex.slice(1);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d === 0) return { h: 0, s: 0 };
  const s = d / (1 - Math.abs(max + min - 1));
  let x = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (x * 60 + 360) % 360, s };
}
const gold = (hex) => { const c = hue(hex); return c.s >= 0.25 && c.h >= 25 && c.h <= 60; };

console.log('\nTown profiles: no gold, land bar on the shared palette');
const tpl = fs.readFileSync(path.join(ROOT, 'places/_template.html'), 'utf8');
const bar = /var colors = \{([^}]*)\}/.exec(tpl);
ok(bar, 'the template still draws the land-holder bar from one colours list');
const names = bar ? [...bar[1].matchAll(/var\((--[a-z0-9-]+)\)/g)].map((m) => m[1]) : [];
const typed = bar ? (bar[1].match(/#[0-9a-fA-F]{3,6}\b/g) || []) : [];
ok(names.length === 5 && typed.length === 0, 'all five land-bar colours are palette names, none typed' + (typed.length ? ': ' + typed.join(', ') : ''));
ok(names.every((n) => defined.has(n)), 'hub/palette.css defines each of them: ' + names.join(', '));

const pages = ['places/_template.html'].concat(fs.readdirSync(path.join(ROOT, 'places')).filter((f) => /^08\d{5}\.html$/.test(f)).map((f) => 'places/' + f));
ok(pages.length > 480, 'read ' + pages.length + ' profile files');
const golden = [];
for (const f of pages) {
  const hits = [...new Set(fs.readFileSync(path.join(ROOT, f), 'utf8').match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b(?![0-9a-fA-F])/g) || [])].filter(gold);
  if (hits.length) golden.push(f + ' (' + hits.join(', ') + ')');
}
ok(golden.length === 0, 'no profile types a gold or sand colour' + (golden.length ? ': ' + golden.slice(0, 5).join('; ') + (golden.length > 5 ? ' and ' + (golden.length - 5) + ' more' : '') : ''));
// The test bites: the old gold and sandstone fail, the palette's blue and the theme teal pass.
ok(gold('#d68910') && gold('#c9b79c') && !gold('#2F6FB0') && !gold('#096e65') && !gold('#d5d8dc'), 'the hue rule catches #d68910 and #c9b79c and passes blue, teal and grey');

if (failed) { console.error('\nplace-profile-no-gold: FAIL (' + failed + ')'); process.exit(1); }
console.log('\nplace-profile-no-gold: PASS');
