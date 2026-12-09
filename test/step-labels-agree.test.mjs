#!/usr/bin/env node
// Step labels on a page must agree with the step the page is (Codex audit,
// 2026-10-17): the Scenario Builder's footer said "Step 4 complete?" while its
// rail said Step 5, Market Analysis said "Step 3 complete?" as step 4, and the
// route map asked how "rents, mix and growth" change need on a page that has
// no rent or unit-mix control.
//
// 1. Every step number a continue-panel footer names equals the page's own data-step, which must
//    equal workflow-progress.js STEPS for that page.
// 2. The route map's question for the scenario step may name only inputs the
//    Scenario Builder actually offers as controls.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const w = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' }).window;
w.eval(read('js/components/workflow-progress.js'));
w.eval(read('js/components/guided-route-map.js'));
const progressSrc = read('js/components/workflow-progress.js');
const steps = [...progressSrc.matchAll(/\{\s*num:\s*(\d+),\s*key:\s*'(\w+)'[^}]*href:\s*'([^']+)'/g)]
  .map((m) => ({ num: Number(m[1]), key: m[2], href: m[3] }));
assert(steps.length >= 5, `read the canonical steps (${steps.length})`);

// 1. footers. The HNA chapter pages are views generated from the canonical
//    HNA page, so they resolve to the same rail step as it does.
const hnaViews = JSON.parse(read('data/hna/hna-views.json')).views.map((v) => v.slug);
const isHnaFamily = (f) => f === 'housing-needs-assessment.html' || hnaViews.includes(f);
// A page written from another page (deal-market-analysis.html is market-analysis.html in the new format; both are
// member pages since 8 Dec 2026, written in the member build) is the same rail step as the page it is written from, whichever of the
// two the rail sends visitors to.
const WRITTEN_FROM = { 'deal-market-analysis.html': 'market-analysis.html' };
// Since the five steps (4 Dec 2026) the Scenario Builder is part of step 2 (the needs step) and the Opportunity
// Finder part of step 1, so each resolves to the step it is part of.
const PART_OF = { 'hna-scenario-builder.html': 'hsa', 'lihtc-opportunity-finder.html': 'jurisdiction' };
const railStepFor = (f) => steps.find((s) => s.href === f || s.href === WRITTEN_FROM[f] || WRITTEN_FROM[s.href] === f) ||
  (isHnaFamily(f) ? steps.find((s) => isHnaFamily(s.href)) : undefined) || steps.find((s) => s.key === PART_OF[f]);
const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));
// A page that draws the new pages' step bar (hub/step-bar.js) instead of the old one: the bar is drawn by
// script, and the step it marks is the one whose page is this file (deal-market-analysis.html, paul 15 Nov 2026).
const newBar = (() => { const win = {}; vm.runInNewContext(read('hub/step-bar.js'), { window: win }); return win.LabStep.PATH; })();
const newBarStep = (f) => newBar.findIndex((s) => s[3] === f) + 1;
let footers = 0;
for (const f of pages) {
  const html = read(f);
  if (!html.includes('hna-continue-panel')) continue;
  const doc = new JSDOM(html).window.document;
  // Find the footer by its structure, not its sentence: any step number the
  // continue panel prints is a claim about which step this page is, however
  // it is worded or marked up.
  for (const panel of doc.querySelectorAll('.hna-continue-panel')) {
    const said = panel.textContent.match(/\bstep\s+(\d+)\b/i);
    if (!said) continue;
    footers++;
    // What the visitor sees: the rail item marked as the current step (its
    // data-step and its printed number), plus the analytics step tag.
    // The highlighted item and the one announced to screen readers are
    // checked separately: each must be unique, and they must be the same item.
    const lit = doc.querySelectorAll('.wf-step--active');
    const current = doc.querySelectorAll('.wf-step[aria-current="step"]');
    if (!lit.length && !current.length && doc.getElementById('maStepBar') && /src="hub\/step-bar\.js"/.test(html)) {
      const n = newBarStep(f), canonical = railStepFor(f);
      assert.equal(Number(said[1]), n, `${f}: footer says step ${said[1]}, the new pages' bar marks step ${n}`);
      assert(canonical && canonical.num === n, `${f}: the new pages' bar marks step ${n} but the canonical rail (workflow-progress.js) makes it step ${canonical && canonical.num}`);
      continue;
    }
    assert.equal(lit.length, 1, `${f}: expected one highlighted rail step, found ${lit.length}`);
    assert.equal(current.length, 1, `${f}: expected one aria-current rail step, found ${current.length}`);
    assert(lit[0] === current[0], `${f}: the highlighted rail step and the aria-current one are different items`);
    const active = lit[0];
    const shown = active.querySelector('.wf-step__num');
    const own = [active.getAttribute('data-step'), shown && shown.textContent.trim(),
      (doc.querySelector('script[data-step]') || active).getAttribute('data-step')];
    for (const n of own) {
      assert.equal(Number(said[1]), Number(n), `${f}: footer says step ${said[1]}, the page's rail/step tags say ${own.join('/')}`);
    }
    const canonical = railStepFor(f);
    assert(canonical, `${f} has a step footer but resolves to no rail step`);
    assert.equal(Number(said[1]), canonical.num, `${f}: shows step ${said[1]} but the canonical rail (workflow-progress.js) makes it step ${canonical.num}`);
  }
}
assert(footers >= 3, `the scan found step footers to check (${footers})`);

// 2. the scenario question vs the scenario page's controls
// The Scenario Builder is part of step 2 since the five steps (4 Dec 2026), not a step of its own; its question
// stays in the route map for that page.
// The full Scenario Builder is member code since 8 Dec 2026 (its controls are checked in the member build); here it
// is a short page with no controls.
const sbHtml = read('hna-scenario-builder.html');
let named = ['(scenario page is member code)'];
if (!/<a\b[^>]*\bdata-member-link\b/.test(sbHtml)) {
  const question = w.GuidedRouteMap.ANSWERS.scenario.toLowerCase();
  const page = new JSDOM(sbHtml).window.document;
  const controls = [...page.querySelectorAll('.sb-slider-label span:first-child, input[type=range][aria-label]')]
    .map((e) => (e.getAttribute('aria-label') || e.textContent).toLowerCase()).join(' | ');
  assert(controls.length > 0, 'the scan found the Scenario Builder controls');
  // Every word of the question that is not framing (what the page answers:
  // how ... change the homes needed) must name a control on the page, so any
  // added input such as "zoning" or "rents" fails unless the page offers it.
  const FRAMING = new Set(['how', 'could', 'would', 'might', 'does', 'do', 'will', 'can', 'change', 'changes',
    'affect', 'the', 'a', 'an', 'and', 'or', 'of', 'in', 'to', 'people', 'homes', 'housing', 'needed', 'need']);
  // Whole words, singular: "births" matches "Birth rate"; "birthdays" does not.
  const stem = (word) => word.replace(/s$/, '');
  const controlStems = new Set(controls.split(/[^a-z]+/).filter(Boolean).map(stem));
  named = question.split(/[^a-z]+/).filter((t) => t && !FRAMING.has(t));
  assert(named.length > 0, `the scenario question names at least one input ("${question}")`);
  for (const t of named) {
    assert(controlStems.has(stem(t)),
      `the scenario question names "${t}" but the Scenario Builder has no such control (${controls})`);
  }
}

console.log(`step-labels-agree: PASS (${footers} footers, scenario question names ${named.join(', ')})`);
