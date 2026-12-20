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

// Title Case names, and the sentence-case "Market analysis" a label or link would carry (audit CP-16, 17 Dec 2026: the
// guard was case-sensitive, so Recommendation's "Market analysis" link passed). Sentence-case "Market study" stays
// allowed in prose: it is the document CHFA asks for ("Market study: CHFA requires one ..."), not a tool's name.
const NAME = /\b(Market Analysis|Market analysis|Market Study(?! Guide))\b/g;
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


// Words drawn after load (audit CP-16): the page scan above strips scripts, so a label a script writes, like the
// Recommendation step list's "Market analysis" (js/workflow/recommendation-contract.js), never reached it. Every string
// in the site's own scripts that IS a retired name, the whole string, is a label or link text and fails here.
// Comments are taken out first, so a note that says why a name changed is fine.
console.log('\nRetired names in scripts: no label or link a script writes is "Market analysis" or "Market study"');
const LABEL = /(['"`])(Market [Aa]nalysis|Market [Ss]tudy)\1/g;
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
const scriptDirs = ['js', 'hub'];
const walk = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (e.name === 'vendor' ? [] : walk(path.join(dir, e.name))) : (e.name.endsWith('.js') ? [path.join(dir, e.name)] : []));
const scripts = scriptDirs.flatMap(walk);
const labelled = [];
for (const f of scripts) {
  const hits = stripComments(fs.readFileSync(path.join(ROOT, f), 'utf8')).match(LABEL);
  if (hits) labelled.push(f + ' (' + [...new Set(hits)].join(', ') + ')');
}
ok(scripts.length > 100, 'the scan read ' + scripts.length + ' scripts in js/ and hub/');
ok(labelled.length === 0, 'no script writes a retired name as a label' + (labelled.length ? ': ' + labelled.join('; ') : ''));
ok((stripComments("{ key: 'market', label: 'Market analysis' }").match(LABEL) || []).length === 1, 'a sentence-case label in a script is caught');
ok((stripComments("// was 'Market analysis'\n{ label: 'Rental market check', note: 'run the market analysis' }").match(LABEL) || []).length === 0,
  'a comment and a common noun inside a longer string pass');
ok((pageText('<body><a href="#">Market analysis</a></body>').match(NAME) || []).length === 1, 'sentence-case "Market analysis" as link text is caught');

if (failed) { console.error('\nretired-names: FAIL (' + failed + ')'); process.exit(1); }
console.log('\nretired-names: PASS');
