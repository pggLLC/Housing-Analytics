#!/usr/bin/env node
/**
 * Step 7 — the recommendation.
 *
 * Every conclusion this repo can reach is computed somewhere and then left
 * there: the HNA's short answer, the AMI-gap module, the ownership screen, the
 * deal calculator. A reader finished the six-step workflow holding six pages
 * and no answer, and #1620 §3 records step 7 as having no owner at all.
 *
 * Two things this file exists to hold:
 *
 * 1. **It is a data contract, not a DOM harvest.** The workflow's own saved
 *    state already IS a harvest — WorkflowState.setStep('hsa', …) stores
 *    `costBurden: "49.5%"`, a formatted string scraped out of a <span> — and a
 *    synthesis built on that inherits every one of its silences: a step never
 *    opened and a step whose element was missing look identical. So place
 *    conclusions come from the jurisdiction digest, which carries value,
 *    confidence, source, vintage, geography level and denominator for all 136
 *    metrics, and the reader's own steps are quoted back as a record rather
 *    than fed into a calculation.
 *
 * 2. **Insufficient evidence is a verdict, not a hole.** 220 of 546
 *    jurisdictions carry `confidence: "low"` on the core need metrics and 199
 *    have a cost-burden rate below the denominator floor. Half the state gets
 *    no recommendation. A page that only worked on the good half would be
 *    wrong for most of Colorado, so the insufficient state has its own text,
 *    its own drawing, and its own list of what is missing — and the headline
 *    never softens it into a hedge that reads like advice.
 */

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const memberCode = createRequire(import.meta.url)('./helpers/member-code.js');
const json = (p) => JSON.parse(read(p));

const Contract = require('../js/workflow/recommendation-contract.js');
const Page = require('../js/workflow/recommendation-page.js');

const DIGEST_DIR = 'data/hna/jurisdiction-metrics-digest';
const digest = (geoid) => json(`${DIGEST_DIR}/${geoid}.json`);
const ALL = fs.readdirSync(path.join(ROOT, DIGEST_DIR)).filter((f) => f.endsWith('.json'));

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ✓ ${name}`); }
  catch (e) { failures += 1; console.log(`  ✗ ${name} — ${e.message}`); }
};

console.log('recommendation-leads-with-the-conclusion');

/* ── The contract is built from data, not from other pages ──────────────── */

test('the contract touches no DOM and no network', () => {
  const src = read('js/workflow/recommendation-contract.js');
  assert.ok(!/document\.|window\.|fetch\(|localStorage/.test(src.replace(/^[\s\S]*?function \(\) \{/, '')),
    'the contract reaches for the page or the network; it must take everything as arguments');
  assert.ok(!/new Date\(\)/.test(src),
    'the contract reads the clock, so its output is not reproducible from its inputs');
});

test('every one of the 546 jurisdictions produces a contract', () => {
  // Not a sample. A synthesis that throws on one town in the state is a
  // synthesis nobody can trust to open.
  assert.ok(ALL.length >= 500, `only ${ALL.length} digests found`);
  const broken = [];
  for (const file of ALL) {
    try {
      const contract = Contract.build({
        digest: json(`${DIGEST_DIR}/${file}`), project: null, generatedAt: 'x'
      });
      if (!contract.headline || !contract.headline.verdict) broken.push(`${file}: no headline`);
      const ids = contract.conclusions.map((c) => c.id).join(',');
      if (ids !== Contract.CONCLUSION_IDS.join(',')) broken.push(`${file}: conclusions ${ids}`);
    } catch (e) { broken.push(`${file}: ${e.message}`); }
  }
  assert.deepStrictEqual(broken.slice(0, 10), [], `${broken.length} jurisdictions broke: ${broken.slice(0, 5).join('; ')}`);
});

/* ── Insufficient evidence is a real, common verdict ────────────────────── */

test('insufficient evidence is the outcome for a large share of the state', () => {
  // If this ever collapses to a handful, the thresholds have drifted loose and
  // the page has started answering questions the data cannot answer.
  const states = { established: 0, provisional: 0, insufficient: 0 };
  for (const file of ALL) {
    const contract = Contract.build({ digest: json(`${DIGEST_DIR}/${file}`), project: null, generatedAt: 'x' });
    states[contract.headline.state] += 1;
  }
  assert.ok(states.insufficient > ALL.length * 0.2,
    `only ${states.insufficient} of ${ALL.length} jurisdictions reach "insufficient"; `
    + 'the thresholds have loosened and the page is answering what the data cannot');
  assert.ok(states.insufficient < ALL.length * 0.9,
    `${states.insufficient} of ${ALL.length} are insufficient; the page now says nothing about anywhere`);
});

test('no headline claims more than the digest does', () => {
  // The ownership engine's metrics are tagged medium confidence throughout the
  // digest, so no jurisdiction can currently reach "established" at the
  // headline. That is a true statement about the data, not dead code — pinned
  // so that if the digest ever upgrades those metrics, someone reads this
  // comment instead of assuming the state was always unreachable.
  const established = ALL.filter((file) => {
    const d = json(`${DIGEST_DIR}/${file}`);
    return Contract.build({ digest: d, project: null, generatedAt: 'x' }).headline.state === Contract.ESTABLISHED;
  });
  const ownershipConfidences = new Set(ALL.slice(0, 50).map((file) =>
    json(`${DIGEST_DIR}/${file}`).metrics.ownership_need_recommendation.confidence));
  if (established.length > 0) {
    assert.ok(!ownershipConfidences.has('medium'),
      `${established.length} headlines are "established" while the ownership metric is still `
      + 'medium confidence; the page is claiming more than its source');
  }
});

test('an insufficient conclusion names what is missing and asserts nothing', () => {
  // Coal Creek CDP: cost burden reported as 0% on a low-confidence sample and
  // 15 renter households at or under 30% AMI, under the 50-household minimum
  // for a gap rate. A page that printed those as this CDP's answer would be the
  // exact failure step 7 exists to prevent. (Aetna Estates was the case until
  // 29 Dec 2026: on HUD CHAS it has 55 such households and a gap rate, so its
  // need conclusion is provisional now, HA #3552.)
  const contract = Contract.build({ digest: digest('0815302'), project: null, generatedAt: 'x' });
  const need = contract.conclusions.find((c) => c.id === 'need');
  assert.strictEqual(need.state, Contract.INSUFFICIENT);
  assert.strictEqual(need.verdict, null, 'an insufficient conclusion still asserted a verdict');
  assert.ok(need.blocking.length > 0, 'nothing is listed as blocking');
  for (const line of need.blocking) {
    assert.ok(/—/.test(line), `blocking line does not say why: ${line}`);
  }
  assert.strictEqual(contract.headline.state, Contract.INSUFFICIENT);
  assert.ok(/No recommendation/.test(contract.headline.verdict),
    `the headline hedged instead of declining: ${contract.headline.verdict}`);
});

test('a figure borrowed from another geography is always named as borrowed', () => {
  // The masking bug, stated as an assertion. A place's median home value often
  // arrives as `county_context` — a real number about the surrounding county.
  const borrowed = [];
  for (const file of ALL.slice(0, 120)) {
    const d = json(`${DIGEST_DIR}/${file}`);
    if (d.geography.type === 'county') continue;
    const contract = Contract.build({ digest: d, project: null, generatedAt: 'x' });
    for (const conclusion of contract.conclusions) {
      for (const item of conclusion.evidence) {
        const level = (d.metrics[item.key] || {}).geography_level;
        if (level && level !== 'place' && item.borrowedFrom === null) {
          borrowed.push(`${d.geography.name} ${item.key} is ${level} but is not flagged`);
        }
      }
    }
  }
  assert.deepStrictEqual(borrowed.slice(0, 5), [],
    `${borrowed.length} borrowed figures presented as the jurisdiction's own`);
});

test('a rate on too few households is refused, whatever its confidence says', () => {
  // Exercised directly, because no published metric reaches this branch today:
  // all 3,847 floored metrics in the digest are ALSO tagged low confidence,
  // which is caught one line earlier. That makes the floor check look like
  // dead code in a scan of the data, and a scan is how it would get deleted.
  // It is the guard that matters if the digest ever tags a floored rate as
  // confident — a cost-burden percentage resting on forty households is not a
  // finding at any confidence level.
  const floored = Contract.evidence(
    { made_up: { value: 61.2, confidence: 'high', geography_level: 'place',
      source_id: 'test', as_of: 'test', denominator: 41, min_denominator: 50,
      denominator_floor_applied: true } },
    'made_up', 'Renters paying over 30% of income', { requestedLevel: 'place' });
  assert.strictEqual(floored.state, Contract.INSUFFICIENT,
    'a rate below the denominator floor was accepted because its confidence said high');
  assert.ok(/41/.test(floored.why) && /50/.test(floored.why),
    `the reason does not name the denominator or the floor: ${floored.why}`);

  // And the reality above, recorded: if a floored metric ever arrives without
  // low confidence, this stops being a hypothetical.
  let flooredAndConfident = 0;
  for (const file of ALL) {
    const metrics = json(`${DIGEST_DIR}/${file}`).metrics;
    for (const metric of Object.values(metrics)) {
      if (metric.denominator_floor_applied === true && metric.value !== null
        && metric.confidence !== 'low' && metric.confidence !== 'missing') flooredAndConfident += 1;
    }
  }
  assert.strictEqual(flooredAndConfident, 0,
    `${flooredAndConfident} metrics are now floored AND confident. That is not a failure — it `
    + 'means the branch above is live. Check that the page still refuses them and update this count.');
});

test('a conclusion takes the worst state of its evidence, never the average', () => {
  assert.strictEqual(Contract.worst(['established', 'insufficient']), 'insufficient');
  assert.strictEqual(Contract.worst(['established', 'provisional']), 'provisional');
  assert.strictEqual(Contract.worst(['established', 'established']), 'established');
  // And it shows up in a real record: one solid measure must not carry an
  // absent one.
  const mixed = ALL.map((f) => Contract.build({ digest: json(`${DIGEST_DIR}/${f}`), project: null, generatedAt: 'x' }))
    .flatMap((c) => c.conclusions)
    .filter((c) => new Set(c.evidence.map((e) => e.state)).size > 1);
  assert.ok(mixed.length > 0, 'no conclusion in the whole state has mixed evidence; the scan is blind');
  for (const conclusion of mixed.slice(0, 200)) {
    assert.strictEqual(conclusion.state, Contract.worst(conclusion.evidence.map((e) => e.state)),
      `${conclusion.id} settled above its weakest evidence`);
  }
});

/* ── The reader's own steps are quoted, not recomputed ──────────────────── */

test('an unfinished step says so and links to itself', () => {
  const contract = Contract.build({ digest: digest('0820000'), project: null, generatedAt: 'x' });
  assert.strictEqual(contract.project.length, Contract.STEPS.length);
  for (const step of contract.project) {
    assert.strictEqual(step.status, 'not_run', `${step.key} reported as recorded with no project`);
    assert.deepStrictEqual(step.fields, [], `${step.key} invented values for a step never run`);
    assert.ok(step.href, `${step.key} offers no way to go and do it`);
  }
});

test('a recorded step is quoted verbatim, with its date', () => {
  const project = {
    hsa: { completedAt: '2026-09-15T10:00:00Z', costBurden: '49.5%', population: '715,878' },
    // dealMode is required for figures to be quoted: a save that does not say
    // whether it was a rental or an ownership deal is quoted with no figures
    // (test/ownership-rental-separation.test.js, PC-2).
    deal: { completedAt: '2026-09-15T11:00:00Z', dealMode: 'rental', outputs: { gap: '$4,200,000' } }
  };
  const contract = Contract.build({ digest: digest('0820000'), project, generatedAt: 'x' });
  const hsa = contract.project.find((s) => s.key === 'hsa');
  assert.strictEqual(hsa.status, 'recorded');
  assert.strictEqual(hsa.recordedAt, '2026-09-15T10:00:00Z');
  assert.ok(hsa.fields.some((f) => f.value === '49.5%'),
    'the recorded cost burden was reformatted or recomputed rather than quoted');
  const deal = contract.project.find((s) => s.key === 'deal');
  assert.ok(deal.fields.some((f) => f.value === '$4,200,000'), 'the deal gap was not read from outputs');
  const market = contract.project.find((s) => s.key === 'market');
  assert.strictEqual(market.status, 'not_run', 'a step with no data was reported as recorded');
});

test('a run market analysis is quoted with the score and tier it saved', () => {
  // Market Analysis saves pmaScore and pmaTier (market-analysis.html). This
  // step used to read score/label, which nothing writes, so a run analysis was
  // quoted with no figures (lead L1, 2026-10-26).
  const project = { market: { completedAt: '2026-10-30T01:00:00Z', pmaScore: 72, pmaTier: 'Moderate' } };
  const contract = Contract.build({ digest: digest('0820000'), project, generatedAt: 'x' });
  const market = contract.project.find((s) => s.key === 'market');
  assert.deepStrictEqual(market.fields.map((f) => f.value), ['72', 'Moderate']);
  // The full market page is member code since 8 Dec 2026; the member build checks what it saves.
  if (!memberCode.fullHere('market-analysis.html')) return;
  const src = read('market-analysis.html');
  assert.ok(/pmaScore:\s*site\.pmaScore/.test(src) && /pmaTier:/.test(src),
    'Market Analysis no longer saves the fields this step quotes');
});

test('a deal or scenario saved for another place is not quoted as this one', () => {
  // A place change kept the old deal and scenario on the Recommendation (L3).
  // Saves now carry savedForGeoid (workflow-state-api.js setStep).
  const project = {
    jurisdiction: { geoid: '0820000', completedAt: '2026-10-30T02:00:00Z' },
    scenario: { completedAt: '2026-10-29T10:00:00Z', county: 'Mesa County', savedForGeoid: '0828745', savedForName: 'Fruita' },
    deal: { completedAt: '2026-10-29T11:00:00Z', dealMode: 'rental', outputs: { gap: '$4,200,000' },
      savedForGeoid: '0828745', savedForName: 'Fruita' }
  };
  const contract = Contract.build({ digest: digest('0820000'), project, generatedAt: 'x' });
  for (const key of ['scenario', 'deal']) {
    const step = contract.project.find((s) => s.key === key);
    assert.strictEqual(step.fields.length, 0, key + ' quoted another place\'s figures');
    assert.ok(step.savedElsewhere && /Saved for Fruita/.test(step.note), key + ' did not say where it was saved');
  }
  assert.ok(contract.projectStepsNotRun.some((l) => l.startsWith('Deal test')), 'a deal for another place was counted as covering this one');
  // The same place, or a save from before the stamp existed, is quoted as before.
  project.deal.savedForGeoid = '0820000';
  delete project.scenario.savedForGeoid;
  const again = Contract.build({ digest: digest('0820000'), project, generatedAt: 'x' });
  assert.ok(again.project.find((s) => s.key === 'deal').fields.some((f) => f.value === '$4,200,000'));
  assert.ok(again.project.find((s) => s.key === 'scenario').fields.some((f) => f.value === 'Mesa County'));
});

test('a needs assessment saved for another place is not quoted as this one (Codex review, 2 Dec 2026)', () => {
  // The old HNA pages saved population, rent and burden with no place stamp. A
  // place changed afterwards left Fruita's figures quoted on Mesa County's page.
  const hsa = { completedAt: '2026-11-01T00:00:00Z', geography: 'Fruita (city)',
    population: '13,970', medianRent: '$1,234', costBurden: '41%' };
  const build = (jurisdiction, step) => Contract.build({ digest: digest(jurisdiction.geoid),
    project: { jurisdiction, hsa: step }, generatedAt: 'x' }).project.find((s) => s.key === 'hsa');
  const mesa = { geoid: '08077', name: 'Mesa County', geoType: 'county', completedAt: '2026-11-02T00:00:00Z' };
  const fruita = { geoid: '0828745', name: 'Fruita', geoType: 'place', countyName: 'Mesa County', completedAt: '2026-11-02T00:00:00Z' };
  let step = build(mesa, hsa);
  assert.strictEqual(step.fields.length, 0, 'Mesa County quoted Fruita\'s needs assessment figures');
  assert.ok(step.savedElsewhere && /Saved for Fruita/.test(step.note), 'the step did not say where it was saved');
  assert.strictEqual(step.status, 'recorded', 'the recorded step was dropped rather than named');
  // The same place is quoted, however the label is written.
  for (const name of ['Fruita', 'Fruita city', 'Fruita (city)']) {
    step = build(Object.assign({}, fruita, { name }), hsa);
    assert.ok(step.fields.some((f) => f.value === '13,970'), name + ': the same place was not quoted');
  }
  // A town is not covered by its county's assessment.
  step = build(fruita, Object.assign({}, hsa, { geography: 'Mesa County' }));
  assert.strictEqual(step.fields.length, 0, 'a county assessment was quoted as the town\'s');
  // No label: the place recorded after the snapshot means it may be another place's.
  const bare = Object.assign({}, hsa); delete bare.geography;
  assert.strictEqual(build(mesa, bare).fields.length, 0, 'an unlabelled snapshot older than the place change was quoted');
  assert.ok(build(Object.assign({}, mesa, { completedAt: '2026-10-01T00:00:00Z' }), bare).fields.length > 0,
    'an unlabelled snapshot saved after the place was picked was dropped');
  // A stamp, where one exists, wins.
  assert.ok(build(mesa, Object.assign({}, hsa, { savedForGeoid: '08077' })).fields.length > 0);
});

test('a project step save records the jurisdiction it was saved under', () => {
  const w = new JSDOM('<body></body>', { url: 'https://example.org/', runScripts: 'outside-only' }).window;
  ['js/workflow-state-core.js', 'js/workflow-state-api.js'].forEach((p) => w.eval(read(p)));
  const WS = w.WorkflowState;
  WS.setJurisdiction({ geoid: '0828745', name: 'Fruita', geoType: 'place', countyFips: '08077' });
  WS.setStep('deal', { completedAt: '2026-10-30T01:00:00Z', dealMode: 'rental' });
  WS.setJurisdiction({ geoid: '0820000', name: 'Denver', geoType: 'place', countyFips: '08031' });
  assert.strictEqual(WS.getStep('deal').savedForGeoid, '0828745', 'the deal save did not record its place');
  assert.strictEqual(WS.getStep('deal').completedAt, '2026-10-30T01:00:00Z', 'a place change erased the saved deal');
  assert.ok(!WS.isStepComplete('deal'), 'a deal saved for Fruita still counts as done for Denver');
  assert.ok(!WS.getProgress().completedSteps.includes('deal'), 'project progress still lists the other place\'s deal');
  // A step written without a result (the market clear on a place change) is not stamped.
  assert.ok(!WS.getStep('market').savedForGeoid);
  // A caller that names the geography its result is for keeps it: the Scenario
  // Builder can project Mesa County while Denver is the workflow's place.
  WS.setStep('scenario', { completedAt: '2026-10-30T02:00:00Z', geoid: '08077', savedForGeoid: '08077' });
  assert.strictEqual(WS.getStep('scenario').savedForGeoid, '08077');
});

test('a save on a page opened for another place is stamped with that place', () => {
  // Market Analysis opened at ?geoid=08077 shows Mesa County while Denver is
  // the workflow's place; its save must not be recorded as Denver's.
  const load = (url) => {
    const w = new JSDOM('<body></body>', { url, runScripts: 'outside-only' }).window;
    ['js/workflow-state-core.js', 'js/workflow-state-api.js'].forEach((p) => w.eval(read(p)));
    w.WorkflowState.setJurisdiction({ geoid: '08031', name: 'Denver County', geoType: 'county' });
    w.WorkflowState.setStep('market', { completedAt: '2026-10-30T03:00:00Z', pmaScore: 61 });
    return w.WorkflowState.getStep('market');
  };
  assert.strictEqual(load('https://example.org/market-analysis.html?geoid=08077').savedForGeoid, '08077',
    'a Mesa County market save was stamped as the Denver project');
  assert.strictEqual(load('https://example.org/market-analysis.html?geoid=08031').savedForGeoid, '08031');
  assert.strictEqual(load('https://example.org/market-analysis.html').savedForGeoid, '08031');
});

/* ── What the reader sees ───────────────────────────────────────────────── */

function renderFor(geoid, project) {
  const dom = new JSDOM('<main><div id="mount"></div></main>', { url: 'http://127.0.0.1/recommendation.html' });
  const contract = Contract.build({ digest: digest(geoid), project: project || null, generatedAt: 'x' });
  const mount = dom.window.document.getElementById('mount');
  Page.render(mount, contract);
  return { dom, mount, contract };
}

test('the conclusion is literally first on the page', () => {
  const { mount } = renderFor('0820000');
  const first = mount.firstElementChild;
  assert.ok(first.classList.contains('rec-headline'),
    `the page opens with .${first.className} instead of the verdict`);
  const verdict = first.querySelector('.rec-headline__verdict');
  assert.ok(verdict && verdict.textContent.trim().length > 0, 'the headline carries no verdict');
  // And nothing a reader has to work through comes before it.
  const firstTable = mount.querySelector('table');
  if (firstTable) {
    const order = first.compareDocumentPosition(firstTable);
    assert.ok(order & first.ownerDocument.defaultView.Node.DOCUMENT_POSITION_FOLLOWING,
      'a table renders above the verdict');
  }
});

test('the evidence is present but folded away', () => {
  const { mount, contract } = renderFor('0820000');
  const details = mount.querySelectorAll('.rec-conclusion details.rec-evidence');
  assert.strictEqual(details.length, contract.conclusions.length, `${details.length} evidence blocks; expected one per conclusion`);
  for (const node of details) {
    assert.strictEqual(node.hasAttribute('open'), false,
      'evidence is expanded by default, which puts a table between the reader and the answer');
    assert.ok(node.querySelector('table'), 'an evidence block holds no table');
  }
});

test('an insufficient verdict is drawn as a different thing, not a red number', () => {
  const { mount } = renderFor('0800620');
  const headline = mount.querySelector('.rec-headline');
  assert.strictEqual(headline.getAttribute('data-state'), 'insufficient');
  assert.ok(/No recommendation/.test(headline.textContent),
    'the insufficient headline reads as an answer rather than a refusal');
  const blocked = mount.querySelectorAll('.rec-conclusion[data-state="insufficient"] .rec-blocking li');
  assert.ok(blocked.length > 0, 'nothing on screen says what is missing');
  const none = mount.querySelectorAll('.rec-conclusion[data-state="insufficient"] .rec-none');
  assert.ok(none.length > 0, 'an unanswered question still shows a verdict');
});

test('every rendered figure carries its source and its standing', () => {
  const { mount } = renderFor('0820000');
  const rows = mount.querySelectorAll('.rec-table tbody tr');
  assert.ok(rows.length >= 8, `only ${rows.length} evidence rows rendered`);
  for (const row of rows) {
    assert.ok(row.getAttribute('data-state'), 'an evidence row carries no standing');
    assert.ok(row.querySelector('.rec-chip'), 'an evidence row shows no standing chip');
    assert.ok(row.children.length === 5, 'the evidence table lost a column');
    assert.ok(row.children[3].textContent.trim().length > 0, 'an evidence row names no source');
  }
});

test('the page never prints a raw provenance token at a reader', () => {
  const { mount } = renderFor('0820000');
  const text = mount.textContent;
  for (const token of ['county_context', 'hud-chas-place-apportioned', 'undefined', 'null', 'NaN', '[object']) {
    if (token === 'hud-chas-place-apportioned') {
      // Source ids ARE shown, deliberately — they are how a reader re-checks a
      // figure. They belong in the source column and nowhere else.
      continue;
    }
    assert.ok(!text.includes(token), `"${token}" reached the reader`);
  }
});

/* ── The evidence links back to the steps that produced it ──────────────── */

test('every conclusion says where it was computed, and that place exists', () => {
  // #1620 §6 criterion 7: "one screen, conclusion first, then evidence links
  // back to steps 2-6". Shipped without this half — the evidence tables named
  // a source_id and nothing more, so a reader could see a figure came from
  // `hud-chas-place-apportioned` and still have no way to reach the working.
  //
  // The link is checked against the target markup, not just spelled correctly.
  // A chapter that moves a section should break the build rather than ship a
  // link that scrolls nowhere, which is indistinguishable from a working one
  // until someone clicks it.
  const contract = Contract.build({ digest: digest('0820000'), project: null, generatedAt: 'x' });
  assert.deepStrictEqual(contract.conclusions.map((c) => c.id), Contract.CONCLUSION_IDS);
  for (const conclusion of contract.conclusions) {
    const at = conclusion.computedAt;
    assert.ok(at, `${conclusion.id} does not say where it was computed`);
    assert.ok(fs.existsSync(path.join(ROOT, at.page)), `${conclusion.id} points at ${at.page}, which does not exist`);
    assert.ok(read(at.page).includes(`id="${at.anchor}"`),
      `${conclusion.id} links to ${at.page}#${at.anchor}, but that page has no element with that id`);
    assert.ok(at.label && at.label.length > 3, `${conclusion.id} has no readable link text`);
  }
});

test('an insufficient conclusion still links to the evidence it lacks', () => {
  // The reader told their evidence is too thin is the one who most wants to go
  // and look at it. Dropping the link on the unanswered questions would leave
  // exactly the wrong half linked.
  const contract = Contract.build({ digest: digest('0800620'), project: null, generatedAt: 'x' });
  const blocked = contract.conclusions.filter((c) => c.state === Contract.INSUFFICIENT);
  assert.ok(blocked.length > 0, 'the sample jurisdiction answers everything; pick another');
  for (const conclusion of blocked) {
    assert.ok(conclusion.computedAt, `${conclusion.id} lost its link because it could not be answered`);
  }
});

test('the rendered page carries one back-link per conclusion', () => {
  const { mount, contract } = renderFor('0820000');
  const links = mount.querySelectorAll('.rec-conclusion .rec-source-link a');
  assert.strictEqual(links.length, contract.conclusions.length, `${links.length} back-links rendered; expected one per conclusion`);
  for (const link of links) {
    const href = link.getAttribute('href');
    assert.ok(/^[a-z0-9-]+\.html#[A-Za-z][\w-]*$/.test(href), `back-link href is malformed: ${href}`);
    assert.ok(link.textContent.trim().length > 6, 'a back-link has no readable text');
  }
});

test('a recorded step keeps its link, not only an unfinished one', () => {
  // It had the relationship backwards: the step a reader most wants to reopen
  // is the one they already did and now want to change.
  const project = {
    hsa: { completedAt: '2026-09-15T10:00:00Z', costBurden: '49.5%' },
    deal: { completedAt: '2026-09-15T11:00:00Z', outputs: { gap: '$4,200,000' } }
  };
  const { mount } = renderFor('0820000', project);
  const steps = mount.querySelectorAll('.rec-step');
  assert.strictEqual(steps.length, Contract.STEPS.length);
  for (const step of steps) {
    const link = step.querySelector('a[href]');
    assert.ok(link, `the ${step.dataset.stepKey} step (${step.dataset.status}) offers no way back to it`);
    const expected = Contract.STEPS.find((s) => s.key === step.dataset.stepKey).href;
    assert.strictEqual(link.getAttribute('href'), expected,
      `the ${step.dataset.stepKey} step links somewhere other than its own page`);
  }
  const recorded = mount.querySelectorAll('.rec-step[data-status="recorded"] a[href]');
  assert.strictEqual(recorded.length, 2, 'the recorded steps lost their links again');
});

test('the PDF spells out the path a reader cannot click', () => {
  const lines = [];
  const stub = function () {
    return {
      internal: { pageSize: { getWidth: () => 612, getHeight: () => 792 } },
      setFontSize() {}, setFont() {}, setTextColor() {}, addPage() {},
      splitTextToSize: (t) => [String(t)],
      text: (t) => lines.push(Array.isArray(t) ? t.join(' ') : String(t))
    };
  };
  const { contract } = renderFor('0820000');
  Page.exportPdf(contract, stub);
  const body = lines.join('\n');
  for (const conclusion of contract.conclusions) {
    assert.ok(body.includes(conclusion.computedAt.page),
      `the PDF never says where "${conclusion.question}" was computed; it is the copy that gets forwarded`);
  }
});

/* ── The recommendation is the last step on the route ───────────────────── */
// Step 7 of seven until the five steps (4 Dec 2026), step 5 of five since: read from the rail, not pinned.
const LAST = (() => {
  const all = [...read('js/components/workflow-progress.js').matchAll(/\{ num: (\d+),[^}]*href: '([^']+)' \}/g)];
  const m = all[all.length - 1];
  return m ? { num: Number(m[1]), href: m[2] } : null;
})();

test('the recommendation is the last step on every rail, and the component agrees', () => {
  assert.ok(LAST, 'the rail component has no steps');
  assert.strictEqual(LAST.href, 'recommendation.html', 'the rail component\'s last step is not the recommendation');
  const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));
  const railed = pages.filter((f) => read(f).includes('class="wf-step'));
  // Four railed pages are short pages here since 8 Dec 2026 (member code); they count toward the floor, not the scan.
  const shortRail = ['hna-comparative-analysis.html', 'hna-scenario-builder.html', 'lihtc-opportunity-finder.html', 'market-analysis.html']
    .filter((f) => fs.existsSync(path.join(ROOT, f)) && memberCode.isShortPage(read(f))).length;
  // Pages that draw the shared step bar (hub/step-bar.js) in place of the old rail count toward the floor too: the old
  // rail is being retired page by page (one step bar on every page, 23 Dec 2026), and that bar ends on the recommendation.
  const sharedPath = (read('hub/step-bar.js').match(/var PATH = \[([\s\S]*?)\]\];/) || [])[1] || '';
  const lastShared = sharedPath.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('[')).pop() || '';
  assert.ok(lastShared.includes("'#/recommendation'"), 'the shared step bar\'s last step is not the recommendation');
  const sharedBar = pages.filter((f) => !railed.includes(f) && read(f).includes('class="ma-step-bar"')).length;
  assert.ok(railed.length + shortRail + sharedBar >= 12,
    `only ${railed.length} rails and ${sharedBar} shared step bars found`);
  const missing = railed.filter((f) => !new RegExp('data-step="' + LAST.num + '"').test(read(f)));
  assert.deepStrictEqual(missing, [], `these rails stop before step ${LAST.num}: ${missing.join(', ')}`);
  const beyond = railed.filter((f) => new RegExp('data-step="' + (LAST.num + 1) + '"').test(read(f)));
  assert.deepStrictEqual(beyond, [], `these rails run past step ${LAST.num}: ${beyond.join(', ')}`);
});

// Home is drawn by hub/home.js since the 13 Nov 2026 rebuild; the cards are read from the page as drawn.
const homeHelper = require('./helpers/render-home.js');
const HOME_CARDS = homeHelper.steps(await homeHelper.renderHome());

test('the homepage offers it as the last card', () => {
  const cards = HOME_CARDS;
  const last = cards.find((c) => Number(c.num) === LAST.num);
  assert.ok(last && last.raw, `no step ${LAST.num} card on the homepage`);
  assert.strictEqual(homeHelper.rebuilds(last.raw), 'recommendation.html', `step ${LAST.num} does not open the recommendation`);
  assert.ok(last.href && fs.existsSync(path.join(ROOT, last.page)), `step ${LAST.num} opens ${last.href}, which is not a page here`);
  assert.strictEqual(last.num, String(LAST.num).padStart(2, '0'), `the last card is not numbered ${String(LAST.num).padStart(2, '0')}`);
  assert.strictEqual(cards.indexOf(last), cards.length - 1, 'the recommendation is not the last card in order');
});

test('the page loads what it needs, and nothing it does not', () => {
  const html = read('recommendation.html');
  for (const src of ['js/workflow-state-core.js', 'js/workflow-state-api.js',
    'js/components/jurisdiction-url-context.js', 'js/workflow/recommendation-contract.js',
    'js/workflow/recommendation-page.js']) {
    assert.ok(html.includes(`src="${src}"`), `recommendation.html does not load ${src}`);
  }
  assert.ok(!/hna-renderers\.js|hna-export\.js/.test(html),
    'the page pulls in the HNA page\'s modules; step 7 must read the contract, not another page');
});

/* ── Export ─────────────────────────────────────────────────────────────── */

test('the export is built from the contract, not from the screen', () => {
  const src = read('js/workflow/recommendation-page.js');
  const exportBody = src.slice(src.indexOf('function exportPdf'));
  assert.ok(!/document\.|getElementById|querySelector|canvas/.test(exportBody),
    'the PDF builder reads the DOM; on this page that would export someone else\'s screen');
});

test('the PDF is named after the jurisdiction it is about', () => {
  const { contract } = renderFor('0820000');
  assert.strictEqual(Page.pdfFilename(contract), 'denver-city-recommendation.pdf');
  const empty = Contract.build({ digest: null, project: null, generatedAt: 'x' });
  assert.strictEqual(Page.pdfFilename(empty), 'no-jurisdiction-recommendation.pdf');
});

test('the PDF carries the verdict and every blocking reason', () => {
  const lines = [];
  const stub = function () {
    return {
      internal: { pageSize: { getWidth: () => 612, getHeight: () => 792 } },
      setFontSize() {}, setFont() {}, setTextColor() {}, addPage() {},
      splitTextToSize: (t) => [String(t)],
      text: (t) => lines.push(Array.isArray(t) ? t.join(' ') : String(t))
    };
  };
  const { contract } = renderFor('0800620');
  Page.exportPdf(contract, stub);
  const body = lines.join('\n');
  assert.ok(body.includes(contract.headline.verdict), 'the PDF omits the verdict');
  for (const conclusion of contract.conclusions) {
    assert.ok(body.includes(conclusion.question), `the PDF omits "${conclusion.question}"`);
    for (const line of conclusion.blocking) {
      assert.ok(body.includes(line), 'the PDF drops a blocking reason, so it reads more certain than the page');
    }
  }
  assert.ok(/not a housing needs study|Screening synthesis/i.test(body),
    'the exported document carries no screening disclosure');
});

test('no jurisdiction gives a usable page rather than an empty one', () => {
  const dom = new JSDOM('<main><div id="mount"></div></main>', { url: 'http://127.0.0.1/recommendation.html' });
  const contract = Contract.build({ digest: null, project: null, generatedAt: 'x' });
  Page.render(dom.window.document.getElementById('mount'), contract);
  const text = dom.window.document.getElementById('mount').textContent;
  assert.ok(/No jurisdiction selected/.test(text), 'the empty state says nothing');
  assert.ok(/Choose a jurisdiction/.test(text), 'the empty state offers no way forward');
  assert.strictEqual(contract.conclusions.length, 0, 'conclusions were invented with no jurisdiction');
});

test('a deal saved for another county is stamped with the county the calculator analyzed', () => {
  // The save lives in the setup script both calculator pages load.
  assert.ok(read('deal-calculator.html').includes('src="js/components/dc-page-setup.js"'), 'deal-calculator.html no longer loads js/components/dc-page-setup.js');
  const html = read('js/components/dc-page-setup.js');
  const m = html.match(/function dealSaveGeography\([\s\S]*?\n  \}\n/);
  assert.ok(m, 'js/components/dc-page-setup.js has no dealSaveGeography');
  assert.ok(/dealSaveGeography\(WorkflowState\.getJurisdiction/.test(html), 'saveDealToProject does not stamp its geography');
  const geo = new Function(m[0] + '; return dealSaveGeography;')();
  const denver = { geoid: '08031', countyFips: '08031', displayName: 'Denver County' };
  const louisville = { geoid: '0846355', countyFips: '08013', displayName: 'Louisville' };
  assert.deepStrictEqual(geo(denver, null, '08031', 'Denver County'), { savedForGeoid: '08031', savedForName: 'Denver County' });
  assert.deepStrictEqual(geo(louisville, '0846355', '08013', 'Boulder County'), { savedForGeoid: '0846355', savedForName: 'Louisville' });
  assert.deepStrictEqual(geo(denver, '08077', '08077', 'Mesa County'), { savedForGeoid: '08077', savedForName: 'Mesa County' },
    'a Scenario Builder link for Mesa County was stamped as the Denver project');
  assert.deepStrictEqual(geo(denver, null, '08077', 'Mesa County'), { savedForGeoid: '08077', savedForName: 'Mesa County' },
    'a county picked in the calculator was stamped as the workflow place');
  assert.deepStrictEqual(geo(denver, '08077', '08031', 'Denver County'), { savedForGeoid: '08031', savedForName: 'Denver County' },
    'Denver picked after a Mesa link was stamped as Mesa');
  assert.strictEqual(geo({ geoid: '08', displayName: 'State of Colorado' }, null, '08077', 'Mesa County').savedForGeoid, '08');
  assert.strictEqual(geo(null, '08077', '08077', 'Mesa County'), null);
});

console.log(failures === 0
  ? '  recommendation-leads-with-the-conclusion: PASS'
  : `  recommendation-leads-with-the-conclusion: FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
