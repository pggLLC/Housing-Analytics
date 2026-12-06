// Retired names, folds included (scan-to-zero, 6 Dec 2026; paul: "always read the folds").
//
// Step 3 is "Market check" and the members' tool is the "Full market study", so no page text may name a tool or a page
// "Market Analysis" or "Market Study" (Title Case is a name; "a market study" as a common noun is fine). The industry
// term stays where a page explains it: a page may say PMA only if it also writes "primary market area (PMA)" in full.
// CHFA's own document title, "Market Study Guide", is allowed.
//
// It reads each served page's text the way a reader meets it with every fold open: the body's text with scripts,
// styles and comments taken out (closed <details> still count). Pages that only forward are skipped.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
let failed = 0;
const ok = (cond, msg) => { console.log((cond ? '  ✓ ' : '  ✗ ') + msg); if (!cond) failed++; };

const NAME = /\b(Market Analysis|Market Study(?! Guide))\b/g;
const TERM = /\bPMA\b/;
const EXPLAINED = /primary market area \(PMA\)/i;

const forwards = (html) => /http-equiv="refresh"|location\.replace\(/i.test(html);
function pageText(html) {
  const body = html.split(/<body[^>]*>/i)[1] || '';
  return body
    .replace(/<script\b[\s\S]*?<\/script[^>]*>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style[^>]*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    // Unescape &amp; last, so "&amp;nbsp;" stays the literal text "&nbsp;".
    .replace(/&nbsp;/g, ' ').replace(/&rsquo;/g, '’').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');
}

console.log('\nRetired names: no page names a tool "Market Analysis" or "Market Study"; PMA only where explained');
const files = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html') && !f.startsWith('developer'))
  .concat(fs.readdirSync(path.join(ROOT, 'places')).filter((f) => /^08\d{5}\.html$|^index\.html$/.test(f)).map((f) => 'places/' + f));
let read = 0;
const named = [];
const unexplained = [];
for (const f of files) {
  const html = fs.readFileSync(path.join(ROOT, f), 'utf8');
  if (forwards(html)) continue;
  read++;
  const text = pageText(html);
  const hits = [...new Set(text.match(NAME) || [])];
  if (hits.length) named.push(f + ' (' + hits.join(', ') + ')');
  if (TERM.test(text) && !EXPLAINED.test(text)) unexplained.push(f);
}
ok(read > 500, 'the scan read ' + read + ' served pages');
ok(named.length === 0, 'no page names a tool by a retired name' + (named.length ? ': ' + named.join('; ') : ''));
ok(unexplained.length === 0, 'every page that says PMA also writes "primary market area (PMA)"' + (unexplained.length ? ': ' + unexplained.join(', ') : ''));

// The rule bites both ways: a retired name in a closed fold fails, the explained term and CHFA's title pass.
const fold = '<body><details><summary>More</summary><p>Open the Market Analysis page.</p></details></body>';
ok((pageText(fold).match(NAME) || []).length === 1, 'a retired name inside a closed fold is caught');
const fine = '<body><p>CHFA’s Market Study Guide asks for a primary market area (PMA). The PMA is whole tracts.</p></body>';
ok((pageText(fine).match(NAME) || []).length === 0 && EXPLAINED.test(pageText(fine)), 'CHFA’s title and an explained PMA pass');

if (failed) { console.error('\nretired-names: FAIL (' + failed + ')'); process.exit(1); }
console.log('\nretired-names: PASS');
