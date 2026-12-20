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
// Every way a page can type a colour, turned into #rrggbb (Codex P2 on #3429: #rrggbbaa, rgb() and the keyword "gold"
// slipped past a hex-only scan). Named colours: the CSS keywords whose hue falls in the gold/sand range.
const NAMED = { gold: '#ffd700', goldenrod: '#daa520', darkgoldenrod: '#b8860b', palegoldenrod: '#eee8aa', khaki: '#f0e68c',
  darkkhaki: '#bdb76b', tan: '#d2b48c', burlywood: '#deb887', wheat: '#f5deb3', sandybrown: '#f4a460', orange: '#ffa500',
  darkorange: '#ff8c00', moccasin: '#ffe4b5', navajowhite: '#ffdead', peru: '#cd853f', goldenrodyellow: '#fafad2' };
const to2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
function colours(text) {
  const out = [];
  for (const m of text.matchAll(/#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b/g)) {
    const h = m[1].length <= 4 ? m[1].slice(0, 3).split('').map((c) => c + c).join('') : m[1].slice(0, 6);
    out.push(['#' + m[1], '#' + h]);
  }
  for (const m of text.matchAll(/rgba?\(\s*([\d.]+)%?[\s,]+([\d.]+)%?[\s,]+([\d.]+)%?/gi)) {
    const pct = /%/.test(m[0]);
    out.push([m[0] + ')', '#' + [m[1], m[2], m[3]].map((v) => to2(pct ? v * 2.55 : +v)).join('')]);
  }
  for (const m of text.matchAll(/hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%/gi)) {
    if (+m[2] >= 25 && ((+m[1] % 360) >= 25 && (+m[1] % 360) <= 60)) out.push([m[0] + ')', '#d68910']);  // gold hue, saturated
  }
  for (const m of text.matchAll(/(?:[:'"]|\bcolor\s*=\s*)\s*(gold|goldenrod|darkgoldenrod|palegoldenrod|khaki|darkkhaki|tan|burlywood|wheat|sandybrown|orange|darkorange|moccasin|navajowhite|peru)\b(?![-\w ])/g))
    out.push([m[1], NAMED[m[1].toLowerCase()]]);
  return out;
}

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
  const hits = [...new Set(colours(fs.readFileSync(path.join(ROOT, f), 'utf8')).filter((c) => gold(c[1])).map((c) => c[0]))];
  if (hits.length) golden.push(f + ' (' + hits.join(', ') + ')');
}
ok(golden.length === 0, 'no profile types a gold or sand colour' + (golden.length ? ': ' + golden.slice(0, 5).join('; ') + (golden.length > 5 ? ' and ' + (golden.length - 5) + ' more' : '') : ''));
// The test bites: the old gold and sandstone fail, the palette's blue and the theme teal pass.
ok(gold('#d68910') && gold('#c9b79c') && !gold('#2F6FB0') && !gold('#096e65') && !gold('#d5d8dc'), 'the hue rule catches #d68910 and #c9b79c and passes blue, teal and grey');
const golden1 = (t) => colours(t).filter((c) => gold(c[1])).length;
ok(golden1('background:#d68910ff') === 1 && golden1('fill: rgb(214, 137, 16)') === 1 && golden1("color: gold;") === 1 &&
  golden1("{ companies: 'goldenrod' }") === 1 && golden1('stroke:hsl(38, 86%, 45%)') === 1 && golden1('#fd7') === 1,
  'gold written as #rrggbbaa, rgb(), hsl(), a keyword or short hex is caught');
ok(golden1("background: var(--c-amber); color: #2F6FB0; border: rgba(15, 23, 42, .08)") === 0 && golden1('no gold here, a golden rule') === 0,
  'palette names, blue, a grey shadow and the word "gold" in prose pass');

if (failed) { console.error('\nplace-profile-no-gold: FAIL (' + failed + ')'); process.exit(1); }
console.log('\nplace-profile-no-gold: PASS');
