#!/usr/bin/env node
/**
 * Step 2 of the guided path opens the assessment in parts, not the full report.
 * (Step 2 before 4 Dec 2026, when the path had seven steps; the five steps made it step 2.)
 *
 * The canonical housing-needs-assessment.html is 53 sections and ~15,800 words.
 * A planner who had just chosen their town was redirected straight into it —
 * that redirect, not the rail, is where the guided path stopped being guided.
 *
 * The rail turned out to live in TWO places: js/components/workflow-progress.js
 * AND hard-coded markup in ten HTML pages. Changing the component alone changed
 * nothing for any of them, and the browser showed the old target while the file
 * on disk showed the new one. One rail, two producers — the same shape as
 * co-county-demographics.json. That is what most of this file guards.
 *
 * The relationship also has to stay two-way: every part offers "Full report →",
 * and before this the full report offered nothing back, so anyone arriving
 * there from search or a bookmark met 53 sections with no sign the parts
 * existed.
 */

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHAPTER = 'hna-what-housing-exists.html';
const FULL = 'housing-needs-assessment.html';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

let failures = 0;
const pass = (m) => console.log(`  ✓ ${m}`);
const fail = (m) => { failures += 1; console.log(`  ✗ ${m}`); };
const test = (name, fn) => {
  try { fn(); pass(name); } catch (e) { fail(`${name} — ${e.message}`); }
};
// The member tools (the comparison page and its scripts among them) left this repo for coho-backend on 8 Dec 2026:
// a case that reads one runs in the member build. A short free page carries data-member-link.
const memberHere = (p) => fs.existsSync(path.join(ROOT, p)) && !/<a\b[^>]*\bdata-member-link\b/.test(read(p));
const memberTest = (files, name, fn) => (files.every(memberHere) ? test(name, fn) : console.log(`  - in the member build: ${name}`));

console.log('guided-path-enters-the-chapters');

const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));
const railed = pages.filter((f) => read(f).includes('data-step="2"'));

test('the scan finds the hard-coded rails', () => {
  // Without this every assertion below passes by finding nothing — which is
  // exactly how the JS-only change looked correct while ten pages disagreed.
  assert.ok(railed.length >= 8,
    `only ${railed.length} pages carry a rail; the markup has changed shape and this guard is now blind`);
});

test('no rail sends step 2 to the full report', () => {
  const offenders = [];
  for (const f of railed) {
    const m = /<a class="wf-step[^"]*" href="([^"]+)"[^>]*data-step="2"/.exec(read(f));
    if (m && m[1] !== CHAPTER) offenders.push(`${f} → ${m[1]}`);
  }
  assert.deepStrictEqual([...offenders], [],
    `these send a novice into the 53-section full report: ${offenders.join(', ')}`);
});

test('at least one rail actually links to step 2', () => {
  // On the assessment pages themselves step 2 is the current step and renders
  // unlinked. If NO page links it, the assertion above is vacuous.
  const linking = railed.filter((f) => new RegExp(`<a class="wf-step[^"]*" href="${CHAPTER}"[^>]*data-step="2"`).test(read(f)));
  // Two of the three pages that linked it are member pages since 8 Dec 2026; the member build has them.
  assert.ok(linking.length >= (memberHere('hna-comparative-analysis.html') ? 3 : 1),
    `only ${linking.length} pages link step 2; expected the other steps' pages to link it`);
});

test('the rail component agrees with the markup', () => {
  // Two producers of the same rail. They diverged silently once already.
  const src = read('js/components/workflow-progress.js');
  const m = /num: 2[\s\S]{0,400}?href: '([^']+)'/.exec(src);
  assert.ok(m, 'step 2 is gone from the rail component');
  assert.strictEqual(m[1], CHAPTER,
    `the rail component points step 2 at ${m[1]} while the markup points at ${CHAPTER}`);
});

test('choosing a jurisdiction opens part 1, not the full report', () => {
  // The moment that actually matters: this is where a novice meets the
  // assessment for the first time.
  // Pins the CLAIM, not the statement's shape (#1746): the chapters are the
  // DEFAULT destination. Since 2026-09-23 the redirect also honours a ?next=
  // allowlist, so a reader sent to pick a jurisdiction from the deal
  // calculator is returned there — the default when nothing asked for
  // anything else must still be part 1, never the 53-section report.
  const src = read('js/jurisdiction-selector.js');
  const redirect = /global\.location\.href = ([^;]+);/.exec(src);
  assert.ok(redirect, 'the post-selection redirect is gone entirely');
  assert.ok(redirect[1].includes(`'${CHAPTER}'`),
    `the post-selection redirect no longer defaults to the chapters: ${redirect[1]}`);
  assert.ok(!redirect[1].includes("'housing-needs-assessment.html'"),
    'the redirect into the full report is back');
});

// Home is drawn by hub/home.js since the 13 Nov 2026 rebuild, so its step 2 is read from the page as drawn.
const { renderHome, steps: homeSteps } = createRequire(import.meta.url)('./helpers/render-home.js');
const HOME_STEP_3 = homeSteps(await renderHome()).find((c) => Number(c.num) === 2);

test('the homepage entry opens the chapters, not the full report', () => {
  // The old card linked the first chapter page. The rebuilt card opens a place's assessment on the Places hub
  // (#/place/<geoid>), which is drawn as an overview with one tab per chapter. What must hold is what this file
  // is for: a first-time visitor lands in the chaptered assessment, with part 1 one tab away, and is not sent
  // into the full report (housing-needs-assessment.html).
  const step3 = HOME_STEP_3;
  assert.ok(step3 && step3.raw, 'the homepage has a step 2 link');
  // A visitor with no place picked opens the place picker first (lab #511, 6 Dec 2026: Home no longer opens a
  // sample town's assessment); with a place picked it opens that place's chaptered assessment.
  assert.ok(/^#\/place\/\d{5,7}$/.test(step3.raw) || step3.raw === '#/places', `step 2 opens ${step3.raw}, not a place's assessment or the place picker`);
  assert.ok(/^places-hub\.html#\/place(s$|\/)/.test(step3.href), `step 2 opens ${step3.href}, not the Places hub`);
  assert.ok(!step3.href.includes('housing-needs-assessment.html'),
    'the homepage sends a first-time visitor into the full report');
  const tabs = /var TABS = \[([\s\S]*?)\];/.exec(read('hub/hna.js'));
  assert.ok(tabs, 'hub/hna.js no longer lists the assessment chapters as TABS');
  const live = [...tabs[1].matchAll(/live:\s*'([^']+)'/g)].map((m) => m[1]);
  assert.ok(live.length >= 4, `only ${live.length} chapters found in hub/hna.js`);
  assert.ok(live.includes(CHAPTER), `the place page step 2 opens has no tab for part 1 (${CHAPTER})`);
});

test('resuming a saved project still opens the full report, on purpose', () => {
  // Deliberately NOT changed. Someone resuming saved work wants the whole
  // thing, not to be restarted at part 1. Pinned so that if it ever changes it
  // is a decision rather than a sweep.
  const src = read('js/jurisdiction-selector.js');
  assert.ok(/sj-recent-card__resume" href="housing-needs-assessment\.html"/.test(src),
    'the resume card was repointed at the chapters — if that is intended, change '
    + 'this assertion deliberately; a returning user is not a first-time reader');
});

memberTest(['js/hna/hna-ranking-index.js', 'js/hna/hna-comparison.js'], 'the comparison table opens part 1, from every producer of that link', () => {
  // 546 rows, each with an "Open HNA" link — the way a reader starts an
  // assessment from the ranking table. TWO files build those links:
  // hna-ranking-index.js (which normally wins) and hna-comparison.js (a
  // fallback that returns early when a row already has one).
  //
  // Editing the fallback alone changed nothing on screen and looked correct in
  // the diff. That is how the second producer was found — by loading the page,
  // not by reading the code. Both are pinned here.
  const ranking = read('js/hna/hna-ranking-index.js');
  const m = /const HNA_PAGE\s+= '([^']+)'/.exec(ranking);
  assert.ok(m, 'HNA_PAGE is gone from hna-ranking-index.js');
  assert.strictEqual(m[1], CHAPTER,
    `the ranking table sends all 546 rows to ${m[1]}; this one constant decides `
    + 'where every row goes');

  const fallback = read('js/hna/hna-comparison.js');
  assert.ok(fallback.includes(`<a href="${CHAPTER}?fips=`),
    'the hna-comparison.js fallback still builds a link to the full report; it '
    + 'runs whenever a row has no link yet, so it must agree with the primary');
});

memberTest(['hna-comparative-analysis.html'], 'the comparison page keeps the reader in the guided path', () => {
  // An excursion FROM step 2, reached by "Compare all jurisdictions →". With
  // no rail a reader lost their place entirely — the back button was the only
  // way home.
  const src = read('hna-comparative-analysis.html');
  assert.ok(src.includes('data-step="2"'), 'hna-comparative-analysis.html has no workflow rail');
  assert.ok(/<a class="wf-step[^"]*" href="hna-what-housing-exists\.html"[^>]*data-step="2"/.test(src),
    'step 2 is not a link back to the assessment. It must not be marked active: '
    + 'this page is not the needs assessment, and an active step renders unlinked, '
    + 'leaving no way back to what the reader stepped away from');
  assert.ok(src.includes('js/components/workflow-progress.js'),
    'the rail component is not loaded, so the markup renders unstyled — the '
    + 'styles ship inside that script, not in the CSS files');
});

test('the full report offers the parts back', () => {
  const src = read(FULL);
  const switchers = (src.match(/class="hna-view-switcher"/g) || []).length;
  assert.strictEqual(switchers, 1,
    `the full report carries ${switchers} switchers; it needs exactly one, or it is a dead end`);
  const views = JSON.parse(read('data/hna/hna-views.json')).views;
  for (const v of views) {
    assert.ok(src.includes(`href="${v.slug}"`), `the full report does not link to ${v.slug}`);
  }
});

test('each part carries exactly one switcher, and it reaches the full report', () => {
  // The canonical switcher is inherited by the generated views and removed by
  // reframe(). If that removal stops matching, every view ships two rows of
  // tabs — the first marking "Full report" as the current page while the
  // reader is plainly not on it.
  const views = JSON.parse(read('data/hna/hna-views.json')).views;
  for (const v of views) {
    const src = read(v.slug);
    const n = (src.match(/class="hna-view-switcher"/g) || []).length;
    assert.strictEqual(n, 1, `${v.slug} carries ${n} switchers`);
    assert.ok(!src.includes('id="hnaFullReportSwitcher"'),
      `${v.slug} inherited the canonical switcher; reframe() is no longer removing it`);
    assert.ok(src.includes(`href="${FULL}"`), `${v.slug} cannot reach the full report`);
  }
});

test('the generator fails loudly if the canonical switcher moves', () => {
  const gen = read('scripts/hna/build_hna_views.py');
  assert.ok(/hnaFullReportSwitcher/.test(gen), 'the generator no longer knows about the canonical switcher');
  assert.ok(/the canonical full-report switcher was not found/.test(gen),
    'the generator would silently ship two switchers if the anchor moved');
});

console.log(failures === 0
  ? '  guided-path-enters-the-chapters: PASS'
  : `  guided-path-enters-the-chapters: FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
