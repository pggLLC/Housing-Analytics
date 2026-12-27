// Every page that draws a street (Leaflet) map loads hub/map-reset.js before Leaflet, so every map that zooms
// gets one Reset button (paul, 24 Dec 2026: "maps that allow zoom, should generally have a extent reset button").
// Usage: node test/map-reset.test.js
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const LEAFLET = /<script[^>]+src="[^"]*leaflet[^"]*\.js"/i;
const RESET = '<script src="hub/map-reset.js"></script>';
const fails = [];
let pages = 0;
for (const f of fs.readdirSync(root).filter(n => n.endsWith('.html'))) {
  const html = fs.readFileSync(path.join(root, f), 'utf8');
  const m = LEAFLET.exec(html);
  if (!m) continue;
  pages++;
  const r = html.indexOf(RESET);
  if (r < 0) fails.push(f + ': loads Leaflet but not hub/map-reset.js');
  else if (r > m.index) fails.push(f + ': loads hub/map-reset.js after Leaflet');
}
if (!fs.existsSync(path.join(root, 'hub/map-reset.js'))) fails.push('hub/map-reset.js is missing');
// Phone tap size: the button is at least 44px tall and wide, on touch screens too (persona pass, 2026-10-14).
const js = fs.existsSync(path.join(root, 'hub/map-reset.js')) ? fs.readFileSync(path.join(root, 'hub/map-reset.js'), 'utf8') : '';
for (const rule of js.match(/a\.map-reset-btn\{[^}]*\}/g) || []) {
  for (const [, prop, px] of rule.matchAll(/(?:^|[{;])((?:min-)?(?:height|width)|line-height):(\d+)px/g)) {
    if (Number(px) < 44) fails.push('hub/map-reset.js: ' + prop + ' ' + px + 'px is under the 44px tap size');
  }
}
// A real height declaration (not line-height) in both the plain and the touch rule: Leaflet sets .leaflet-bar a
// to 26px and .leaflet-touch .leaflet-bar a to 30px, and line-height alone does not make the box taller.
const tall = (sel) => new RegExp(sel + 'a\\.map-reset-btn\\{(?:[^}]*;)?height:(\\d+)px').exec(js);
for (const [name, sel] of [['plain', "'\\.leaflet-control\\.map-reset "], ['touch', '\\.leaflet-touch \\.leaflet-control\\.map-reset ']]) {
  const m = tall(sel);
  if (!m || Number(m[1]) < 44) fails.push('hub/map-reset.js: the ' + name + ' Reset rule must set height to 44px or more');
}
if (pages === 0) fails.push('scanned no page with a street map: the Leaflet matcher no longer matches the site');
if (fails.length) { console.error('map reset: FAIL\n  ' + fails.join('\n  ')); process.exit(1); }
console.log('map reset: PASS (' + pages + ' pages with a street map)');
