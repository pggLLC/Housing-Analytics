// The likely range beside HUD's homes-short count is COHO's estimate, not HUD's (outside QA report, 6 Dec 2026, F3):
// HUD publishes no margin for the shortfall itself; scripts/hna/build_chas_affordable_available.py combines HUD's
// CHAS cell margins by root sum of squares. No public page, script or download may call the range HUD's estimate or
// HUD's published margin, and the place page and the HNA downloads must carry COHO's label.
// Usage: node test/chas-range-label.test.js
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const BANNED = [/HUD(’|\\u2019|'|&rsquo;)s estimate has a margin/i, /HUD(’|\\u2019|'|&rsquo;)s published margin/i];
const failures = [];
let files = 0;
function scan(p) {
  files++;
  const t = fs.readFileSync(p, 'utf8');
  BANNED.forEach((re) => { if (re.test(t)) failures.push(path.relative(root, p) + ' says ' + re); });
}
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!/^(node_modules|vendor|\.git)$/.test(e.name)) walk(p); }
    else if (/\.(js|mjs|html)$/.test(e.name)) scan(p);
  }
}
['js', 'hub'].forEach((d) => walk(path.join(root, d)));
fs.readdirSync(root).filter((f) => /\.html$/.test(f)).forEach((f) => scan(path.join(root, f)));
const need = { 'hub/places.js': 'COHO estimate from HUD CHAS data', 'js/hna/hna-export.js': 'COHO estimate from HUD CHAS data' };
Object.keys(need).forEach((f) => {
  if (!fs.readFileSync(path.join(root, f), 'utf8').includes(need[f])) failures.push(f + ' draws the likely range without COHO’s label');
});
if (failures.length) { console.error('FAIL chas-range-label:\n  ' + failures.join('\n  ')); process.exit(1); }
console.log('PASS chas-range-label: ' + files + ' files, no range called HUD’s');
