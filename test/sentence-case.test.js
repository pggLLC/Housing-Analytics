// Sentence case for page names on the sitemap (scan-to-zero, 6 Dec 2026). Menus and page heads already use
// sentence case (lab qa/sentence-case.test.js); the sitemap's cards must name pages the same way.
// A word after the first is lower case unless it is a proper noun or an acronym in PROPER.
// SHARED_NAME cards keep the name in the classic page-name table (js/navigation.js), because page titles, the
// research catalog and links must agree with it (test/insights-workflow-links.test.js). That list may only shrink.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
let failed = 0;
const ok = (cond, msg) => { console.log((cond ? '  ✓ ' : '  ✗ ') + msg); if (!cond) failed++; };

const PROPER = new Set(['Colorado', "Colorado's", 'CHFA', 'Prop', 'LIHTC', 'HNA', 'CRA', 'COHO', 'Analytics', 'AMI',
  'Affordable Housing Credit Improvement Act']);
const SHARED_NAME = {
  'help-for-homebuyers.html': 'Help for Homebuyers',
  'housing-legislation-2026.html': 'Policy & Legislation',
  'article-pricing.html': 'Tax Credit Equity Markets',
  'cra-expansion-analysis.html': 'CRA Expansion Impact on LIHTC Pricing',
  'colorado-deep-dive.html': 'Colorado Deep Dive'
};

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
ok(cards.length > 50, 'the sitemap has ' + cards.length + ' cards to check');
const bad = cards.filter((c) => !SHARED_NAME[c.href] && !sentenceCase(c.name)).map((c) => c.name);
ok(bad.length === 0, 'every card name is in sentence case' + (bad.length ? ': ' + bad.join('; ') : ''));
const stale = Object.keys(SHARED_NAME).filter((f) => { const c = cards.find((x) => x.href === f); return !c || c.name !== SHARED_NAME[f] || sentenceCase(c.name); });
ok(stale.length === 0, 'the shared-name list only names cards that still need it (take out: ' + (stale.join(', ') || 'none') + ')');
ok(!sentenceCase('Select Jurisdiction') && sentenceCase('Prop 123 land banking awards') && sentenceCase('CHFA portfolio'),
  'the rule catches Title Case and keeps proper nouns and acronyms');

if (failed) { console.error('\nsentence-case: FAIL (' + failed + ')'); process.exit(1); }
console.log('\nsentence-case: PASS');
