#!/usr/bin/env node
'use strict';
// Walkthrough 2026-10-20 (R2): the first phone screen of each workflow page
// gives an answer (a sourced figure) or one instruction, ahead of menus and
// explainer text. The rent-schedule suite guards Market Analysis's empty state.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { fullHere } = require('./helpers/member-code');  // member code since 8 Dec 2026: checked where it is
const read = (p) => fs.readFileSync(p, 'utf8');

const hnaPages = ['housing-needs-assessment.html', 'hna-what-housing-exists.html', 'hna-who-lives-here.html',
  'hna-what-households-can-afford.html', 'hna-where-its-heading.html', 'hna-what-to-do.html'];
for (const p of hnaPages) {
  const html = read(p);
  const strip = html.indexOf('id="hnaDecisionStrip"');
  const hero = html.indexOf('<section class="hero"');
  assert(strip > 0 && hero > 0, p + ' keeps the short answer and the hero');
  assert(strip < hero, p + ': the short answer comes before the hero');
}

const dc = read('deal-calculator.html');
// The start line is the shared page head's first line (one page top, 6 Dec 2026).
const start = dc.indexOf('class="page-answer"');
assert(start > 0, 'Deal Calculator has a start instruction');
assert(start < dc.indexOf('class="dc-lead"'), 'the instruction comes before the explainer');
assert.match(dc.slice(start, start + 400), /href="#dc-inputs-col"/, 'the instruction links to the inputs');
for (const mode of ['rental', 'ownership']) {
  assert.match(dc, new RegExp('class="page-answer" data-dc-mode="' + mode + '"'), 'a start instruction in ' + mode + ' mode');
}
assert(read('js/deal-calculator.js').includes('id="dc-inputs-col"'), 'the link target exists');

const ma = fullHere('market-analysis.html');
if (ma) {
  assert.match(ma, /id="maMarketArea"[^>]*>[^<]*<a class="ma-start" href="#pmaMap">/, 'Market Analysis opens with a link to place a site');
  assert(ma.includes('id="pmaMap"'), 'the link target exists');
  assert(read('js/market-analysis.js').includes("start.href = '#pmaMap'"), 'the pre-run label keeps the link after a reset');
}

console.log('Answer-first screen: ' + (hnaPages.length + 2) + ' pages checked');
