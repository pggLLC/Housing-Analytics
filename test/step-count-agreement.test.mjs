#!/usr/bin/env node
/**
 * Every page that numbers the guided path must agree with the step rail.
 *
 * On 2026-10-14 a persona walk of the live site found four different answers
 * to "how many steps are there?": the menu called the Opportunity Finder
 * "Step 1" and Select Jurisdiction "Step 2"; the rail has seven steps with
 * Jurisdiction first; LIHTC Basics and the comparison page said "the 5-step
 * workflow"; and the Opportunity Finder banner pointed at an "8-step
 * methodology" (the Pipeline page, a different, longer sequence). A first-time
 * walker meets all four in the first few minutes.
 *
 * The rail (js/components/workflow-progress.js STEPS) is the source of truth.
 * This test asserts agreement with it, not any particular wording:
 *   1. every "Step N" in the menu names the page the rail puts at step N;
 *   2. any "<count>-step workflow / guided path" claim equals the rail length;
 *   3. the Pipeline is described in stages, so nothing calls it "N-step";
 *   4. the Pipeline page's own headings and labels say Stage, not Step.
 */

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// ── The rail ───────────────────────────────────────────────────────────────
const dom = new JSDOM('<!doctype html><main></main>', {
  url: 'https://cohoanalytics.com/select-jurisdiction.html', runScripts: 'outside-only',
});
dom.window.eval(read('js/components/workflow-progress.js'));
const WP = dom.window.WorkflowProgress;
assert.ok(WP && Array.isArray(WP.STEPS) && WP.STEPS.length > 0, 'WorkflowProgress.STEPS not exposed');
const RAIL = WP.STEPS;
const N = RAIL.length;
const byNum = new Map(RAIL.map((s) => [s.num, s.href]));

// The Needs Assessment step may open any of its parts or the full report.
const HNA_PAGES = new Set(['housing-needs-assessment.html', 'hna-what-housing-exists.html']);
// Since the five steps (4 Dec 2026) two optional pages are parts of a step rather than steps of their own: the
// Opportunity Finder of step 1 (it chooses a place) and the Scenario Builder of step 2 (it refines the need).
const PART_OF = { 'lihtc-opportunity-finder.html': 1, 'hna-scenario-builder.html': 2 };
const sameStep = (a, b, num) => a === b || (HNA_PAGES.has(a) && HNA_PAGES.has(b)) || PART_OF[b] === num;

// ── 1. Menu "Step N" labels ────────────────────────────────────────────────
const nav = read('js/navigation.js');
const navSteps = [...nav.matchAll(/href:\s*"([^"]+)"[^}]*desc:\s*"Step (\d+)\b/g)]
  .map((m) => ({ href: m[1].split('#')[0].split('?')[0], num: Number(m[2]) }));
assert.ok(navSteps.length >= N, `expected the menu to number at least ${N} steps, found ${navSteps.length}`);
for (const { href, num } of navSteps) {
  assert.ok(byNum.has(num), `menu says Step ${num} for ${href}; the rail has only ${N} steps`);
  assert.ok(sameStep(byNum.get(num), href, num),
    `menu calls ${href} "Step ${num}", but the rail puts ${byNum.get(num)} at step ${num}`);
}

// ── 2 and 3. Step-count claims across pages ────────────────────────────────
const WORDS = { five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const files = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'))
  .concat(fs.readdirSync(path.join(ROOT, 'js')).filter((f) => f.endsWith('.js')).map((f) => 'js/' + f))
  .concat(['js/components/workflow-progress.js', 'data/pipeline/content.json']);

let claims = 0;
const bad = [];
for (const f of files) {
  const src = read(f);
  for (const m of src.matchAll(/\b(\d|five|six|seven|eight|nine)-step\s+(workflow|guided path|path|methodology|framework|public)/gi)) {
    claims++;
    const n = /\d/.test(m[1]) ? Number(m[1]) : WORDS[m[1].toLowerCase()];
    const kind = m[2].toLowerCase();
    if (kind === 'methodology' || kind === 'framework' || kind === 'public') {
      bad.push(`${f}: "${m[0]}" (the Pipeline has stages, not steps; call it "${m[1]}-stage")`);
    } else if (n !== N) {
      bad.push(`${f}: "${m[0]}" (the rail has ${N} steps)`);
    }
  }
}
assert.ok(claims > 0, 'scan found no step-count claims at all; the pattern has stopped matching');
assert.deepStrictEqual(bad, [], 'step counts disagree with the rail:\n  ' + bad.join('\n  '));

// ── 4. The Pipeline's own labels use stages ───────────────────────────────
// The menu and banners call the Pipeline "eight stages", so the page itself
// must too: a "Step 3" heading there would read as the rail's step 3.
const pipelineSources = {
  'js/pipeline.js': read('js/pipeline.js').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''),
  'data/pipeline/content.json': read('data/pipeline/content.json'),
  'pipeline.html': read('pipeline.html'),
};
const stageLabels = [];
for (const [f, src] of Object.entries(pipelineSources)) {
  for (const m of src.matchAll(/'Step ' \+|\bSteps? [1-8]\b|Pipeline steps|\b(\d|eight)-step\b/g)) {
    bad.push(`${f}: "${m[0]}" (Pipeline parts are stages)`);
  }
  for (const m of src.matchAll(/'Stage ' \+|\bStage [1-8]\b|Pipeline stages/g)) stageLabels.push(m[0]);
}
assert.ok(stageLabels.includes("'Stage ' +"), 'js/pipeline.js no longer builds "Stage N" headings; the scan below would be vacuous');
assert.ok(stageLabels.includes('Pipeline stages'), 'content.json no longer labels the stat "Pipeline stages"');
assert.deepStrictEqual(bad, [], 'Pipeline labels say steps:\n  ' + bad.join('\n  '));

// ── 5. The homepage resume line agrees with the rail ──────────────────────
// The old strip added 1 to WorkflowState's own five-step numbering and printed "Step 4 of 6" beside a seven-step
// rail. Home was rebuilt on 13 Nov 2026 (index.html draws hub/home.js): its "Continue where you left off" line
// names the place this browser last worked on and links the steps people come back to, and it claims no step
// number, because visiting a page does not mark it done. So: the line is drawn for a returning visitor, any
// "Step x of y" it ever prints has y equal to the rail, every step it links is a rail step, on that place, and
// Home's own count of steps is the rail's.
{
  const { createRequire } = await import('node:module');
  const home = createRequire(import.meta.url)('./helpers/render-home.js');
  const place = { geoid: '0828745', label: 'Fruita' };
  const html = await home.renderHomeReturning(place);
  const line = (/<p class="hh-resume">[\s\S]*?<\/p>/.exec(html) || [])[0];
  assert.ok(line, 'Home draws no "continue where you left off" line for a returning visitor');
  assert.ok(home.text(line).includes(place.label), 'the resume line does not name the place');
  for (const m of home.text(html).matchAll(/Step (\d+) of (\d+)/g)) {
    assert.strictEqual(Number(m[2]), N, `Home says "${m[0]}"; the rail has ${N} steps`);
  }
  const resumeLinks = home.links(line).filter((l) => !/^#\/\?/.test(l.raw));
  assert.ok(resumeLinks.length >= 2, `the resume line links only ${resumeLinks.length} steps`);
  for (const l of resumeLinks) {
    const isAssessment = new RegExp('^#/place/' + place.geoid + '$').test(l.raw);
    const step = isAssessment ? RAIL.find((s) => s.key === 'hsa') : RAIL.find((s) => s.href === home.rebuilds(l.raw));
    assert.ok(step, `resume link "${l.text}" opens ${l.raw}, which is not a step on the rail`);
    assert.ok(l.href, `resume link "${l.text}" has no page to open`);
    assert.ok(isAssessment || new URLSearchParams(l.raw.split('?')[1] || '').get('g') === place.geoid, `resume link "${l.text}" dropped the place`);
  }
  assert.ok(!/class="hh-resume"/.test(await home.renderHome()), 'a resume line is drawn with no place worked on');
  // A place saved by the older workflow, before Home was rebuilt, still resumes (Codex review, PR 2804). The
  // keys and shape are the ones js/workflow-state-core.js and -api.js write.
  const core = fs.readFileSync(new URL('../js/workflow-state-core.js', import.meta.url), 'utf8');
  assert.ok(/var WF_PREFIX = 'coho_wf_';/.test(core), 'js/workflow-state-core.js no longer keeps projects under coho_wf_; update the fallback on Home with it');
  const older = { coho_wf_active: JSON.stringify('p1'), coho_wf_project_p1: JSON.stringify({ id: 'p1', jurisdiction: { geoid: '0828745', name: 'Fruita' } }) };
  const olderLine = (/<p class="hh-resume">[\s\S]*?<\/p>/.exec(await home.renderHomeStoring(older)) || [])[0];
  assert.ok(olderLine && home.text(olderLine).includes('Fruita'), 'a place saved by the older workflow draws no resume line on Home');
  assert.ok(!/class="hh-resume"/.test(await home.renderHomeStoring({ coho_wf_active: JSON.stringify('p1'), coho_wf_project_p1: '{broken' })), 'an unreadable older project draws a resume line');
  assert.ok(!/class="hh-resume"/.test(await home.renderHomeStoring({ coho_wf_active: JSON.stringify('p1'), coho_wf_project_p1: JSON.stringify({ id: 'p1', jurisdiction: {} }) })), 'an older project with no place draws a resume line');
  // Home's controls share one address, and none may erase another's setting (Codex review, PR 2804): picking a
  // role or a town keeps the map's measure and county, and changing the map keeps the town and the role.
  const mixed = await home.renderHome('town=0828745&door=build&m=rent_to_income&county=08077');
  const own = home.links(mixed).filter((l) => /^#\/\?/.test(l.raw) && /(^|[?&])(door|town)=/.test(l.raw));
  assert.ok(own.length >= 5, `Home draws only ${own.length} links that set a role or a town`);
  for (const l of own) {
    const q = new URLSearchParams(l.raw.slice(3));
    assert.ok(q.get('m') === 'rent_to_income' && q.get('county') === '08077', `"${l.text}" opens ${l.raw}, which drops the map's measure or county`);
  }
  const page = await home.boot();
  const CN = page.win.LabCountyNeed, was = { m: CN.state.m, county: CN.state.county, trend: CN.state.trend, hash: page.location.hash };
  try {
    page.location.hash = '#/?town=0828745&door=build';
    Object.assign(CN.state, { m: 'rent_to_income', county: '08077', trend: '' });
    const after = new URLSearchParams(CN.hashFor().replace(/^#\/\??/, ''));
    assert.deepStrictEqual([after.get('town'), after.get('door'), after.get('m'), after.get('county')], ['0828745', 'build', 'rent_to_income', '08077'],
      'changing the map on Home rewrote the address as ' + CN.hashFor() + ', losing the town or the role');
    // Off Home the map's address is its own: nothing from another page's address is carried in.
    page.location.hash = '#/places?q=fruita';
    assert.strictEqual(CN.hashFor(), '#/places?m=rent_to_income&county=08077');
  } finally { Object.assign(CN.state, { m: was.m, county: was.county, trend: was.trend }); page.location.hash = was.hash; }
  assert.strictEqual(home.steps(html).length, N, `Home lists ${home.steps(html).length} steps; the rail has ${N}`);
}

console.log(`step-count-agreement: ${navSteps.length} menu labels and ${claims} count claims agree with the ${N}-step rail`);
