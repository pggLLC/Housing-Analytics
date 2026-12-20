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
// The scripts are read token by token (strings, template text, comments and regex literals told apart), so a "//"
// inside a URL string never hides the label after it (Codex P2 on #3429), and a comment saying why a name changed is fine.
console.log('\nRetired names in scripts: no label or link a script writes is "Market analysis" or "Market study"');
const RETIRED_LABEL = /^(Market [Aa]nalysis|Market [Ss]tudy)$/;
// Every string literal and template-literal text chunk in src, comments skipped.
function scriptStrings(src) {
  const out = [];
  let i = 0, prev = '';  // prev: the last significant character outside strings and comments, to tell a regex from a division
  const regexCan = (c) => c === '' || /[(,=:[!&|?{};+\-*%<>~^]/.test(c);
  while (i < src.length) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { const n = src.indexOf('\n', i); i = n < 0 ? src.length : n; continue; }
    if (c === '/' && d === '*') { const n = src.indexOf('*/', i + 2); i = n < 0 ? src.length : n + 2; continue; }
    if (c === "'" || c === '"') {
      let j = i + 1, v = '';
      while (j < src.length && src[j] !== c && src[j] !== '\n') { if (src[j] === '\\') { v += src[j + 1] || ''; j += 2; } else v += src[j++]; }
      out.push(v); i = j + 1; prev = 'a'; continue;
    }
    if (c === '`') {
      let j = i + 1, v = '';
      while (j < src.length && src[j] !== '`') {
        if (src[j] === '\\') { v += src[j + 1] || ''; j += 2; continue; }
        if (src[j] === '$' && src[j + 1] === '{') {  // close the chunk, skip the expression (nested braces counted)
          out.push(v); v = ''; let depth = 1; const from = j += 2;
          while (j < src.length && depth) { if (src[j] === '{') depth++; else if (src[j] === '}') depth--; j++; }
          out.push(...scriptStrings(src.slice(from, j - 1)));  // the expression's own strings
          continue;
        }
        v += src[j++];
      }
      out.push(v); i = j + 1; prev = 'a'; continue;
    }
    if (c === '/' && regexCan(prev)) {  // a regex literal: skip to its closing slash, minding classes and escapes
      let j = i + 1, cls = false;
      while (j < src.length && src[j] !== '\n') { if (src[j] === '\\') { j += 2; continue; } if (src[j] === '[') cls = true; else if (src[j] === ']') cls = false; else if (src[j] === '/' && !cls) break; j++; }
      i = j + 1; prev = 'a'; continue;
    }
    if (!/\s/.test(c)) prev = /[A-Za-z0-9_$)\]]/.test(c) ? (/[A-Za-z]/.test(c) && /\b(return|typeof|case|in|of)$/.test(src.slice(Math.max(0, i - 7), i + 1)) ? '' : 'a') : c;
    i++;
  }
  return out;
}
const scriptDirs = ['js', 'hub'];
const walk = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (e.name === 'vendor' ? [] : walk(path.join(dir, e.name))) : (e.name.endsWith('.js') ? [path.join(dir, e.name)] : []));
const scripts = scriptDirs.flatMap(walk);
const labelled = [];
for (const f of scripts) {
  const hits = scriptStrings(fs.readFileSync(path.join(ROOT, f), 'utf8')).filter((v) => RETIRED_LABEL.test(v.trim()));
  if (hits.length) labelled.push(f + ' (' + [...new Set(hits)].join(', ') + ')');
}
const caught = (src) => scriptStrings(src).filter((v) => RETIRED_LABEL.test(v.trim())).length;
ok(scripts.length > 100, 'the scan read ' + scripts.length + ' scripts in js/ and hub/');
ok(labelled.length === 0, 'no script writes a retired name as a label' + (labelled.length ? ': ' + labelled.join('; ') : ''));
ok(caught("{ key: 'market', label: 'Market analysis' }") === 1, 'a sentence-case label in a script is caught');
ok(caught("const url = 'https://example.org/a//b'; const label = 'Market analysis';") === 1, 'a "//" inside a string does not hide the label after it');
ok(caught("const u = \"a/*b\"; const l = \"Market study\"; /* 'Market analysis' */") === 1, 'a "/*" inside a string does not hide a label; a real block comment is skipped');
ok(caught("var re = /'/; var l = `Market analysis`; var t = `x ${'Market study'} y`;") === 2, 'a quote inside a regex literal is skipped; template text and the strings in its expressions are read');
ok(caught("// was 'Market analysis'\n{ label: 'Rental market check', note: 'run the market analysis' }") === 0,
  'a comment and a common noun inside a longer string pass');
ok((pageText('<body><a href="#">Market analysis</a></body>').match(NAME) || []).length === 1, 'sentence-case "Market analysis" as link text is caught');

if (failed) { console.error('\nretired-names: FAIL (' + failed + ')'); process.exit(1); }
console.log('\nretired-names: PASS');
