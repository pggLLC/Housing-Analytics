// Sentence case for page names on the sitemap (scan-to-zero, 6 Dec 2026). Menus and page heads already use
// sentence case (lab qa/sentence-case.test.js); the sitemap's cards must name pages the same way.
// A word after the first is lower case unless it is a proper noun or an acronym in PROPER.
// SHARED_FILES cards keep the name in the classic page-name table (js/navigation.js), because page titles, the
// research catalog and links must agree with it (test/insights-workflow-links.test.js). That list may only shrink.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
let failed = 0;
const ok = (cond, msg) => { console.log((cond ? '  ✓ ' : '  ✗ ') + msg); if (!cond) failed++; };

const PROPER = new Set(['Colorado', "Colorado's", 'CHFA', 'Prop', 'LIHTC', 'HNA', 'CRA', 'COHO', 'Analytics', 'AMI',
  'Affordable Housing Credit Improvement Act']);
// Cards named by the shared classic page-name table. Each must show exactly that table's name (read from
// js/navigation.js, the source the agreement test uses), so rewording the table and the card together stays green.
const SHARED_FILES = ['help-for-homebuyers.html', 'housing-legislation-2026.html', 'article-pricing.html',
  'cra-expansion-analysis.html', 'colorado-deep-dive.html'];
const nav = fs.readFileSync(path.join(ROOT, 'js/navigation.js'), 'utf8');
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function sharedName(file) {
  // pageNames entries win; menu GROUPS labels fill the rest (the order js/navigation.js uses).
  const own = new RegExp('"' + esc(file) + '":\\s*"([^"]+)"').exec(nav);
  if (own) return own[1];
  const item = new RegExp('label:\\s*"([^"]+)",\\s*href:\\s*"' + esc(file) + '"').exec(nav);
  return item ? item[1] : null;
}
const SHARED_NAME = Object.fromEntries(SHARED_FILES.map((f) => [f, sharedName(f)]));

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
ok(SHARED_FILES.every((f) => SHARED_NAME[f]), 'js/navigation.js names every shared-name page');
ok(cards.length > 50, 'the sitemap has ' + cards.length + ' cards to check');
const bad = cards.filter((c) => !SHARED_NAME[c.href] && !sentenceCase(c.name)).map((c) => c.name);
ok(bad.length === 0, 'every card name is in sentence case' + (bad.length ? ': ' + bad.join('; ') : ''));
const drift = SHARED_FILES.filter((f) => { const c = cards.find((x) => x.href === f); return !c || c.name !== SHARED_NAME[f]; });
ok(drift.length === 0, 'shared-name cards show the name js/navigation.js gives them' + (drift.length ? ': ' + drift.join(', ') : ''));
const stale = SHARED_FILES.filter((f) => SHARED_NAME[f] && sentenceCase(SHARED_NAME[f]));
ok(stale.length === 0, 'the shared-name list only names pages whose shared name is still Title Case (take out: ' + (stale.join(', ') || 'none') + ')');
ok(!sentenceCase('Select Jurisdiction') && sentenceCase('Prop 123 land banking awards') && sentenceCase('CHFA portfolio'),
  'the rule catches Title Case and keeps proper nouns and acronyms');

if (failed) { console.error('\nsentence-case: FAIL (' + failed + ')'); process.exit(1); }
console.log('\nsentence-case: PASS');
