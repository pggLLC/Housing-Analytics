// Sentence case for page names on the sitemap (scan-to-zero, 6 Dec 2026). Menus and page heads already use
// sentence case (lab qa/sentence-case.test.js); the sitemap's cards must name pages the same way.
// A word after the first is lower case unless it is a proper noun or an acronym in PROPER.
// Cards whose name another test ties to a source keep that source's name (see SOURCES below).
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
let failed = 0;
const ok = (cond, msg) => { console.log((cond ? '  ✓ ' : '  ✗ ') + msg); if (!cond) failed++; };

const PROPER = new Set(['Colorado', "Colorado's", 'CHFA', 'Prop', 'LIHTC', 'HNA', 'CRA', 'COHO', 'Analytics', 'AMI',
  'Affordable Housing Credit Improvement Act']);
// Cards whose name another test ties to a source (agreement, not wording): the classic page-name table in
// js/navigation.js (test/insights-workflow-links.test.js), the papers' document guide (test/document-guide.test.mjs)
// and the page's own h1 (test/agency-funding.test.mjs). Each card must show exactly its source's name, read here,
// so rewording the source and the card together stays green. A page leaves the list once its source is sentence case.
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const nav = read('js/navigation.js');
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function navName(file) {
  // pageNames entries win; menu GROUPS labels fill the rest (the order js/navigation.js uses).
  const own = new RegExp('"' + esc(file) + '":\\s*"([^"]+)"').exec(nav);
  if (own) return own[1];
  const item = new RegExp('label:\\s*"([^"]+)",\\s*href:\\s*"' + esc(file) + '"').exec(nav);
  return item ? item[1] : null;
}
function guideName(file) {
  const m = new RegExp('class="doc-guide__name"><a href="' + esc(file) + '"[^>]*>([^<]+)</a>').exec(read('apa-white-paper.html'));
  return m ? m[1].trim() : null;
}
function h1Name(file) {
  const m = /<h1[^>]*>([^<]+)</.exec(read(file));
  return m ? m[1].replace(/&#39;|&rsquo;/g, "'").trim() : null;
}
const SOURCES = {
  'help-for-homebuyers.html': navName, 'housing-legislation-2026.html': navName, 'article-pricing.html': navName,
  'cra-expansion-analysis.html': navName, 'colorado-deep-dive.html': navName,
  'apa-white-paper.html': guideName, 'working-paper.html': guideName,
  'where-housing-money-goes.html': h1Name
};
const SHARED_FILES = Object.keys(SOURCES);
const SHARED_NAME = Object.fromEntries(SHARED_FILES.map((f) => [f, SOURCES[f](f)]));

function sentenceCase(name) {
  if (PROPER.has(name)) return true;
  return name.split(/\s+/).slice(1).every((w) => {
    const word = w.replace(/^[("']+|[)",.:;']+$/g, '');
    return !/^[A-Z]/.test(word) || PROPER.has(word) || /^[A-Z0-9-]{2,}$/.test(word) || /^\d/.test(word);
  });
}

console.log('\nSentence case: sitemap card names');
const html = fs.readFileSync(path.join(ROOT, 'sitemap.html'), 'utf8');
const cards = [...html.matchAll(/<a class="site-card" href="([^"]+)">\s*<div class="site-card-name">([^<]+)<\/div>/g)]
  .map((m) => ({ href: m[1], name: m[2].replace(/&amp;/g, '&').trim() }));
ok(SHARED_FILES.every((f) => SHARED_NAME[f]), 'every source names its card');
ok(cards.length > 50, 'the sitemap has ' + cards.length + ' cards to check');
const bad = cards.filter((c) => !SHARED_NAME[c.href] && !sentenceCase(c.name)).map((c) => c.name);
ok(bad.length === 0, 'every card name is in sentence case' + (bad.length ? ': ' + bad.join('; ') : ''));
const drift = SHARED_FILES.filter((f) => { const c = cards.find((x) => x.href === f); return !c || c.name !== SHARED_NAME[f]; });
ok(drift.length === 0, 'tied cards show their source\'s name' + (drift.length ? ': ' + drift.join(', ') : ''));
const stale = SHARED_FILES.filter((f) => SHARED_NAME[f] && sentenceCase(SHARED_NAME[f]));
ok(stale.length === 0, 'the tied list only names pages whose source is still Title Case (take out: ' + (stale.join(', ') || 'none') + ')');
ok(!sentenceCase('Select Jurisdiction') && sentenceCase('Prop 123 land banking awards') && sentenceCase('CHFA portfolio'),
  'the rule catches Title Case and keeps proper nouns and acronyms');

if (failed) { console.error('\nsentence-case: FAIL (' + failed + ')'); process.exit(1); }
console.log('\nsentence-case: PASS');
