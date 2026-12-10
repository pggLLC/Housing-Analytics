'use strict';

const assert = require('assert');
const { ciOrder } = require('./helpers/ci-wiring');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const { JSDOM } = require('jsdom');
const ROOT = path.join(__dirname, '..');
// The for-sale market study (its page and js/project-market-study/) is member code since 8 Dec 2026: this whole test
// runs in the member build. Here only the free For-sale calculator it links to is checked.
if (!fs.existsSync(path.join(ROOT, 'js/project-market-study/market-study-page.js'))) {
  assert(/data-dc-lock="ownership"/.test(fs.readFileSync(path.join(ROOT, 'for-sale-calculator.html'), 'utf8')), 'the for-sale page opens in ownership mode');
  console.log('market-study-page: the For-sale calculator opens in ownership mode (the study is checked in the member build)');
  process.exit(0);
}
const Page = require('../js/project-market-study/market-study-page.js');
const ProjectScenario = require('../js/project-market-study/project-scenario.js');
const OwnershipFinance = require('../js/hna/ownership-finance.js');
const LandDisposition = require('../js/project-market-study/land-disposition.js');
const Lifecycle = require('../js/project-market-study/shared-equity-lifecycle.js');
const Waterfall = require('../js/project-market-study/resale-waterfall.js');
const EffectiveDemand = require('../js/project-market-study/effective-demand.js');
const ForsaleCapture = require('../js/project-market-study/forsale-capture.js');
const Report = require('../js/project-market-study/market-study-report.js');
const conventions = require('../data/policy/resale-conventions.json');
const landDataset = require('../data/policy/land-disposition-models.json');

const scenarioNames = [
  'example-for-sale.scenario.json', 'example-for-sale-compact.scenario.json',
  'example-for-sale-family.scenario.json', 'example-for-sale-broad-income.scenario.json'
];
const scenarios = scenarioNames.map((name) => require(path.join(ROOT, 'data/fixtures', name)));

function ownershipNeedModule() {
  const context = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js/hna/hna-ownership-need.js'), 'utf8'), context);
  return context.window.HNAOwnershipNeed;
}
function observed(scenario) {
  const module = ownershipNeedModule();
  const chas = require('../data/hna/place-chas.json').places['0828745'];
  const profile = require('../data/hna/summary/0828745.json').acsProfile;
  const need = module.computeOwnershipNeed({
    geographyId: '0828745', geoLevel: 'place', placeChasEntry: chas,
    amiGapEntry: { ami_4person: scenario.local_baseline.ami_4person.value },
    homeValueEntry: scenario.local_baseline.home_value,
    ownerValueSupply: module.ownerValueSupplySeries(profile)
  });
  return EffectiveDemand.fromOwnershipNeed(scenario, need);
}
const data = { scenarios, conventions, observed: observed(scenarios[0]) };
function dom() {
  const instance = new JSDOM('<main><div id="mount"></div></main>', { url: 'http://127.0.0.1/for-sale-market-study.html' });
  return { window: instance.window, mount: instance.window.document.getElementById('mount') };
}
function money(value) {
  return value.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
}
function text(node) { return node.textContent.replace(/\s+/g, ' ').trim(); }

const base = Page.buildModel(data, {});
const defaultDom = dom();
Page.render(defaultDom.mount, base, data);
const bannedProvenanceTokens = /\b(?:observed|modeled|user_entered|not_available|VERIFY|hypothesis_to_test|owner_inputs_pending|is_commitment|observation_class|evidence_basis|primary_source|named_unretrieved|stated_method|machine_inferred|human_verified|unverified)\b/;
const liveText = text(defaultDom.mount); const liveMatch = liveText.match(bannedProvenanceTokens);
assert(!liveMatch, 'live DOM must use novice-facing evidence labels; context ' + liveText.slice(Math.max(0, liveMatch && liveMatch.index - 50), (liveMatch && liveMatch.index || 0) + 80));

// The steps card, then six house-card sections, render from the real baseline fixture.
assert.deepStrictEqual(
  Array.from(defaultDom.mount.querySelectorAll(':scope > section')).map((node) => node.id),
  ['ms-steps', 'ms-s1', 'ms-s2', 'ms-s3', 'ms-s4', 'ms-s5', 'ms-s6']
);
// The cost per home the build gap reads is step 2 of that card, above every section (paul, 6 Dec 2026: "not sure
// where to enter a cost per home"), with its unit and why it has no default; section 1 points back to it.
assert(defaultDom.mount.querySelector('#ms-steps #ms-tdc-per-home'), 'the cost box sits in the steps card');
assert.strictEqual(defaultDom.mount.querySelectorAll('#ms-tdc-per-home').length, 1, 'one cost box on the page');
assert(/\(\$\)/.test(defaultDom.mount.querySelector('label[for="ms-tdc-per-home"]').textContent), 'the cost label names its unit');
assert(/No default/.test(defaultDom.mount.querySelector('#ms-tdc-help').textContent), 'the help line says why there is no default');
assert(defaultDom.mount.querySelector('#ms-s1 a[href="#ms-tdc-per-home"]'), 'section 1 links back to the cost box');
assert.strictEqual(defaultDom.mount.querySelector('.ms-result-bar').getAttribute('data-build-gap-bar'), 'pending', 'no cost: the result line asks for one');

// S1: direct ProjectScenario output, explicit TDC degradation, pending inputs,
// and candidate-only partner language are all visible.
const directDerived = ProjectScenario.derive(scenarios[0], OwnershipFinance);
directDerived.bands.forEach((band) => {
  // The finding is said in plain words, not the engine's 'sufficient' / 'insufficient' flag (clarity check, 25 Nov).
  const finding = { sufficient: 'Gap covered', insufficient: 'even with the most down-payment help on offer', unknown: 'Assistance comparison unavailable' }[band.assistanceRangeCheck];
  assert(finding && text(defaultDom.mount.querySelector('#ms-s1')).includes(finding), 'finding for ' + band.assistanceRangeCheck);
  assert(text(defaultDom.mount.querySelector('#ms-s1')).includes(money(band.maxAffordablePrice)));
  assert(text(defaultDom.mount.querySelector('#ms-s1')).includes(money(band.gapVsLocalPrice)));
});
assert(text(defaultDom.mount.querySelector('#ms-s1')).includes('Owner input required'));
// Values still needed are named in words, never as the fixture's raw keys:
// every pending key's plain label (the one the report also uses) is shown,
// and no pending key reaches the reader.
scenarios[0].meta.owner_inputs_pending.forEach((id) => {
  assert(text(defaultDom.mount.querySelector('#ms-s1')).includes(Report.PLAIN_LABELS.pending[id] || Report.humanize(id)),
    `section 1 does not name the pending value ${id} in words`);
  // A single-word key ("phasing") is also an ordinary word in its label.
  if (/_/.test(id)) assert(!new RegExp(`\\b${id}\\b`).test(text(defaultDom.mount.querySelector('#ms-s1'))),
    `section 1 shows the raw key ${id}`);
});
assert(scenarios[0].meta.owner_inputs_pending.some((id) => /_/.test(id)), 'the raw-key check needs a key that looks like one');
assert(text(defaultDom.mount.querySelector('#ms-s1')).includes('candidate; no commitment has been made'));
assert(!text(defaultDom.mount.querySelector('#ms-s1')).includes('TDC per unit: 0'));
assert.strictEqual((text(defaultDom.mount).match(/Screening arithmetic for analyst review; verify source evidence and owner inputs before project use\./g) || []).length, 1);
const firstBand = directDerived.bands[0];
const firstAssistance = scenarios[0].assistance_ranges[0];
const firstResidual = Math.max(0, firstBand.gapVsLocalPrice) - firstAssistance.range[1];
assert(text(defaultDom.mount.querySelector('#ms-s1')).includes(`Still ${money(firstResidual)} short`));
assert(defaultDom.mount.querySelector('#ms-s1 .ms-affordability-gap strong'));

// The real derivation must render both outcomes distinctly when the source
// inputs support them; this proves the new framing is not a blanket label.
const lowerPriceScenario = JSON.parse(JSON.stringify(scenarios[0]));
lowerPriceScenario.local_baseline.home_value.value = 340000;
const lowerPriceData = { scenarios: [lowerPriceScenario], conventions, observed: observed(lowerPriceScenario) };
const lowerPriceModel = Page.buildModel(lowerPriceData, {});
assert(lowerPriceModel.derived.bands.some((row) => row.assistanceRangeCheck === 'sufficient'));
assert(lowerPriceModel.derived.bands.some((row) => row.assistanceRangeCheck === 'insufficient'));
const lowerPriceDom = dom();
Page.render(lowerPriceDom.mount, lowerPriceModel, lowerPriceData);
assert(text(lowerPriceDom.mount.querySelector('#ms-s1')).includes('Gap covered'));
assert(text(lowerPriceDom.mount.querySelector('#ms-s1')).includes('even with the most down-payment help on offer'));

// S2: policy dataset order is preserved and lifecycle dollars equal direct calls.
const landNodes = Array.from(defaultDom.mount.querySelectorAll('[data-land-model]'));
assert.deepStrictEqual(landNodes.map((node) => node.dataset.landModel), landDataset.models.map((row) => row.id));
const directLand = LandDisposition.compare(Page.LAND_INPUTS);
directLand.forEach((row, index) => {
  const direct = Lifecycle.project(Object.assign({}, Page.lifecycleInput(Lifecycle.SCENARIOS.base, row.engineInputs), {
    formula: { type: 'fixed_simple', annualRate: 0.03, appraisalCap: false }
  }));
  assert(text(landNodes[index]).includes(money(direct.results[5].monthlyHousingCost)));
  assert.strictEqual(Object.keys(row.assessments).length, 15);
});
assert(text(landNodes[0]).includes('Hypothesis to test'));

// S3: every convention/horizon cell is a direct fromConvention result.
const directConvention = Lifecycle.fromConvention(
  conventions, 'fixed_simple', Page.lifecycleInput(Lifecycle.SCENARIOS.base, directLand[0].engineInputs)
);
const fixedCard = defaultDom.mount.querySelector('[data-convention="fixed_simple"]');
[5, 10, 20, 30].forEach((year) => {
  assert(text(fixedCard).includes(money(directConvention.results[year].ownerNetProceeds)));
  assert(text(fixedCard).includes(money(directConvention.results[year].nextBuyerMaxAffordablePrice)));
});
assert(text(defaultDom.mount.querySelector('#ms-s3')).includes('scenario, not a prediction'));
assert(text(defaultDom.mount.querySelector('#ms-s3')).includes('Calculated estimate'));
assert.strictEqual(Array.from(defaultDom.mount.querySelectorAll('#ms-path-select option')).filter((option) => option.textContent.includes('scenario, not a prediction')).length, 0);
assert.strictEqual((text(defaultDom.mount.querySelector('#ms-s3')).match(/Each market path is a scenario, not a prediction\./g) || []).length, 1);

// S4 default uses a real lifecycle year-result; public-source recovery must
// survive that interface. The default formula is fixed appreciation, so no
// public appreciation share is charged on top of it, and the seller's net in
// S4 equals the S3 figure for the same formula and year.
const defaultSettlement = Waterfall.settle(base.selectedConvention.results[base.selectedYear], Page.WATERFALL_INPUTS);
assert.equal(defaultSettlement.publicAppreciationSharePaid, 0);
assert.equal(defaultSettlement.publicSubsidyRetainedInHome, 50000);
assert.equal(defaultSettlement.publicSubsidyRecapturedAtSale, 50000);
assert.equal(defaultSettlement.ownerNetProceeds, base.selectedConvention.results[base.selectedYear].ownerNetProceeds);
assert(text(defaultDom.mount.querySelector('#ms-s4')).includes(money(defaultSettlement.ownerNetProceeds)));
assert(text(fixedCard).includes(money(defaultSettlement.ownerNetProceeds)), 'S3 and S4 show the same seller proceeds');
assert(text(defaultDom.mount.querySelector('#ms-s4')).includes('Not charged: the fixed-appreciation resale formula'));

// S4: inject the documented worked example, still produced by the real engine,
// and pin its settlement outputs in the rendered DOM.
const workedYear = {
  year: 10, appraisalConstrainedPrice: 520000, remainingFirstMortgagePrincipal: 206667,
  subordinateBalances: [{ label: 'Public deferred assistance', balance: 50000, publicSource: true }],
  unrestrictedMarketValue: 600000, capitalImprovementCredit: 5000,
  nextBuyerMaxAffordablePrice: 480000, scenarioLabel: 'worked example — scenario, not a prediction'
};
const worked = Waterfall.settle(workedYear, Page.WATERFALL_INPUTS);
const workedModel = Object.assign({}, base, { settlement: worked });
const workedDom = dom();
Page.render(workedDom.mount, workedModel, data);
assert(text(workedDom.mount.querySelector('#ms-s4')).includes('$202,133'));
assert(text(workedDom.mount.querySelector('#ms-s4')).includes('$80,000'));
assert(text(workedDom.mount.querySelector('#ms-s4')).includes('$20,000'));

// A real settlement that raises the transparency warning must make a visible,
// non-hidden alert block in the DOM.
const warningYear = Object.assign({}, workedYear, {
  appraisalConstrainedPrice: 200000, remainingFirstMortgagePrincipal: 0,
  subordinateBalances: [{ label: 'Public second', balance: 100000, publicSource: true }],
  capitalImprovementCredit: 0
});
const warning = Waterfall.settle(warningYear, Object.assign({}, Page.WATERFALL_INPUTS, {
  sellingCosts: 0, sellingCostRate: undefined, returnOwnerDownPayment: false,
  ownerDownPayment: 0, originalRestrictedPrice: 100000,
  publicAppreciationShare: 0.5, totalOwnerCashInvested: 80000
}));
assert.strictEqual(warning.ownerNetTransparencyWarning, true);
const warningDom = dom();
Page.render(warningDom.mount, Object.assign({}, base, { settlement: warning }), data);
const warningBlock = warningDom.mount.querySelector('[data-transparency-warning="visible"]');
assert(warningBlock && !warningBlock.hidden);
assert.strictEqual(warningBlock.getAttribute('role'), 'alert');
assert(text(warningBlock).includes(warning.ownerNetTransparencyNote));

// S5 default: real all-null funnel is unavailable, every basis is present,
// and the observed protected label is verbatim.
assert.strictEqual(base.funnel.effectiveDemand, 'not_available');
EffectiveDemand.STAGE_IDS.forEach((id) => {
  assert(text(defaultDom.mount.querySelector('#ms-s5')).includes(EffectiveDemand.DEFAULT_ASSUMPTIONS[id].basis));
});
assert(text(defaultDom.mount.querySelector('#ms-s5')).includes(EffectiveDemand.PROTECTED_LABEL));
assert(text(defaultDom.mount.querySelector('#ms-s5')).includes('Owner input required'));

// S6 default propagates unavailability and retains exact protected caveats.
assert(text(defaultDom.mount.querySelector('#ms-s6')).includes(base.capture.competitiveSupplyNote));
assert(text(defaultDom.mount.querySelector('#ms-s6')).includes(base.capture.captureHumilityCaveat));
assert(text(defaultDom.mount.querySelector('#ms-s6')).includes('denominator: Owner input required'));
assert(!text(defaultDom.mount.querySelector('#ms-s6')).includes('Owner input required: 0'));

// Entering a complete real assumption set recomputes S5/S6 through the engines.
const interactive = dom();
Page.start(interactive.mount, data);
const typed = interactive.mount.querySelector('[data-stage-id="household_size_compatibility"]');
typed.focus();
typed.value = '0';
typed.dispatchEvent(new interactive.window.Event('input', { bubbles: true }));
typed.value = '0.8';
typed.dispatchEvent(new interactive.window.Event('input', { bubbles: true }));
assert.strictEqual(typed.isConnected, true);
assert.strictEqual(interactive.window.document.activeElement, typed);
assert.strictEqual(typed.value, '0.8');
typed.dispatchEvent(new interactive.window.Event('change', { bubbles: true }));
assert.strictEqual(interactive.mount.querySelector('[data-stage-id="household_size_compatibility"]').value, '0.8');
// The scenario settings in sections 3 and 4 fold, and say how many they hold and how many differ from the first view.
{
  const sum = (k) => interactive.mount.querySelector('details[data-settings="' + k + '"] > summary').textContent;
  assert.strictEqual(sum('s3'), 'Settings (1) \u00b7 none changed');
  assert.strictEqual(sum('s4'), 'Settings (2) \u00b7 none changed');
  const yearSel = interactive.mount.querySelector('#ms-year-select');
  const other = Array.from(yearSel.options).find((o) => o.value !== yearSel.value);
  assert(other, 'non-vacuous: the year menu has a second choice');
  yearSel.value = other.value; yearSel.dispatchEvent(new interactive.window.Event('change', { bubbles: true }));
  assert.strictEqual(sum('s4'), 'Settings (2) \u00b7 1 changed');
  assert.strictEqual(interactive.mount.querySelector('details[data-settings="s4"]').open, true, 'changed settings stay open');
}
assert.strictEqual(interactive.mount.querySelector('[data-stage-id="household_size_compatibility"]').placeholder, '0–1');
assert(text(interactive.mount.querySelector('#ms-s5')).includes('(decimal share, e.g. 0.8 = 80%)'));
const shares = {};
EffectiveDemand.STAGE_IDS.forEach((id) => { shares[id] = id === 'contract_fallout' ? 0.85 : 0.8; });
EffectiveDemand.STAGE_IDS.forEach((id) => {
  const input = interactive.mount.querySelector(`[data-stage-id="${id}"]`);
  input.value = '0';
  input.dispatchEvent(new interactive.window.Event('input', { bubbles: true }));
  input.value = String(shares[id]);
  input.dispatchEvent(new interactive.window.Event('input', { bubbles: true }));
  input.dispatchEvent(new interactive.window.Event('change', { bubbles: true }));
});
const directResolved = Page.buildModel(data, { assumptions: shares });
assert.strictEqual(typeof directResolved.funnel.effectiveDemand, 'number');
// Household counts render as whole households; the engine value keeps its
// precision. The page shows the engine's figure, rounded, nothing else.
assert(text(interactive.mount.querySelector('#ms-s5')).includes(Math.round(directResolved.funnel.effectiveDemand).toLocaleString('en-US')));
const directThirty = directResolved.capture.scenarios.find((item) => item.selloutMonths === 30);
assert(text(interactive.mount.querySelector('#ms-s6')).includes(
  'denominator: ' + Math.round(directThirty.totalProjectPenetration.denominator.value).toLocaleString('en-US') + ' '
));
{
  // Every "Households left" cell is a whole number, and equals the engine's
  // count rounded — agreement with the funnel, not a pinned string.
  const stages = directResolved.funnel.stages;
  const cells = Array.from(interactive.mount.querySelectorAll('#ms-s5 tbody tr')).map((tr) =>
    (tr.querySelector('td:first-child').textContent === 'Starting pool' ? tr.children[1] : tr.children[2]).textContent.trim());
  assert.strictEqual(cells.length, stages.length, 'the funnel table lost rows');
  assert(stages.some((stage) => typeof stage.outputCount === 'number' && !Number.isInteger(stage.outputCount)),
    'no fractional household count in the fixture, so the rounding check would pass vacuously');
  stages.forEach((stage, i) => {
    assert(!/\d\.\d/.test(cells[i]), `funnel row ${i} shows a fractional household count: ${cells[i]}`);
    if (typeof stage.outputCount === 'number') {
      assert.strictEqual(cells[i], Math.round(stage.outputCount).toLocaleString('en-US'),
        `funnel row ${i}: page shows ${cells[i]} for ${stage.outputCount} households`);
    }
  });
}
assert(interactive.mount.querySelectorAll('#ms-s6 .ms-denominator').length > 0);
const s6Html = interactive.mount.querySelector('#ms-s6').innerHTML;
const evenSchedule = '≈2.08 / month × 24 months (total 50)';
assert.strictEqual(Report.formatSchedule(directResolved.capture.scenarios.find((item) => item.selloutMonths === 24).monthlyClosings, 50), evenSchedule);
assert.strictEqual(Report.formatSchedule([1, 1.2345, 47.7655], 50), 'total 50 — 1 · 1.23 · 47.77');
assert(s6Html.includes(evenSchedule));
assert(s6Html.includes('25 · 25'));
const firstYear = directResolved.capture.scenarios.find((item) => item.selloutMonths === 30).annualCaptureRate[0];
const expectedAnnualPercent = firstYear.value.toLocaleString('en-US', {
  style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1
});
const expectedAnnualPool = Report.formatHouseholds(firstYear.denominator.value);
const annualCell = interactive.mount.querySelector('#ms-s6 tbody tr:nth-child(2) td:nth-child(4)');
assert.strictEqual(annualCell.innerHTML.split(/<br\s*\/?\s*>/i).length,
  directResolved.capture.scenarios.find((item) => item.selloutMonths === 30).annualCaptureRate.length,
  'page annual capture must show one entry for each model year');
const firstAnnualLine = interactive.window.document.createElement('span');
firstAnnualLine.innerHTML = annualCell.innerHTML.split(/<br\s*\/?\s*>/i)[0];
const annualLine = firstAnnualLine.textContent;
const displayedPercent = annualLine.match(/\d[\d,]*(?:\.\d+)?%/g) || [];
const displayedPool = displayedPercent.length === 1
  ? annualLine.slice(annualLine.indexOf(displayedPercent[0]) + displayedPercent[0].length).match(/<1|\d[\d,]*/g) || []
  : [];
assert.deepStrictEqual(displayedPercent, [expectedAnnualPercent], 'page annual percentage must agree with the engine');
assert.deepStrictEqual(displayedPool, [expectedAnnualPool], 'page annual pool must agree with the engine');
assert(!/\d\.\d{4,}/.test(s6Html), 'S6 must not expose floating-point noise');

// A fresh render is session-clean: no assumption survives and no persistence API exists.
const fresh = dom();
Page.start(fresh.mount, data);
assert.strictEqual(fresh.mount.querySelector('[data-stage-id="contract_fallout"]').value, '');
assert(text(fresh.mount.querySelector('#ms-s5')).includes('Owner input required'));

const source = fs.readFileSync(path.join(ROOT, 'js/project-market-study/market-study-page.js'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'for-sale-market-study.html'), 'utf8');
const numericClone = defaultDom.mount.cloneNode(true);
numericClone.querySelectorAll('.ms-assistance-residual').forEach((node) => node.remove());
// Section 1's affordable price and gap cells move with the shared weekly
// mortgage rate; they are checked against ProjectScenario.derive above, so the
// snapshot leaves them out and a rate refresh needs no edit here.
numericClone.querySelectorAll('#ms-s1 td.ms-affordability-gap').forEach((gapCell) => {
  gapCell.previousElementSibling.remove(); gapCell.remove();
});
// The AMI comparison's Homes and band cells must agree with the scenario's income mix (source,
// not snapshot), so the snapshot below leaves the Homes cells out and a mix change needs no hash edit.
const amiRows = [...defaultDom.mount.querySelectorAll('#ms-s1 table[aria-label="AMI comparison"] tbody tr')];
assert.strictEqual(amiRows.length, scenarios[0].program.ami_mix.length, 'one AMI comparison row per income band');
amiRows.forEach((row, i) => {
  const band = scenarios[0].program.ami_mix[i];
  const cells = row.querySelectorAll('td');
  assert.strictEqual(text(cells[0]).trim(), String(band.count), `AMI row ${i + 1} homes match the scenario`);
  assert.strictEqual(text(cells[1]).trim(), `${Math.round(band.band[0] * 100)}%–${Math.round(band.band[1] * 100)}%`, `AMI row ${i + 1} band matches the scenario`);
});
numericClone.querySelectorAll('#ms-s1 table[aria-label="AMI comparison"] tbody tr').forEach((row) => row.querySelector('td').remove());
const numericText = text(numericClone);
const numericTokens = (numericText.match(/\$\d[\d,]*(?:\.\d+)?/g) || []).concat(numericText.match(/-?\d+(?:\.\d+)?%/g) || []);
// The one token added since #1514 is APCHA's improvement cap. Pin what it
// must agree with, not the snapshot: the cap the cited regulation states (as
// quoted in the convention's source note) is the cap the APCHA card renders,
// inside the card's statement of what the calculation leaves out.
const apchaConvention = conventions.conventions.find((item) => item.id === 'apcha_fixed_simple');
const regulationCap = (apchaConvention.source_note.match(/(\d+)%\s*of\s*purchase price/i) || [])[1];
assert(regulationCap, 'APCHA source note quotes the regulation improvement cap');
const apchaCard = text(defaultDom.mount.querySelector('[data-convention="apcha_fixed_simple"]') || interactive.mount.querySelector('[data-convention="apcha_fixed_simple"]'));
assert(new RegExp(`up to ${regulationCap}% of the purchase price[^.]*not (?:calculated|modeled)`).test(apchaCard),
  'APCHA card states the regulation improvement cap as excluded from the calculated cap');
// 110 -> 108 on 2026-10-18: the capture caveat stopped quoting figures from a
// private market study; those two percentage tokens are the only change.
// 108 -> 100 on 2026-10-23: the eight section 1 price and gap cells left the
// snapshot (see above); the remaining 100 tokens hash the same on main.
assert.strictEqual(numericTokens.length, 100, 'only residual shortfalls may add rendered money or percentage tokens');
// 2026-10-20: S4 no longer charges a public appreciation share on top of the
// fixed-appreciation formula, so its share line reads $0, the subsidy split
// reads $50,000 / $50,000, and owner net reads $179,374, the S3 figure.
// 2026-11-29: the AMI comparison's Homes cells left the snapshot (checked against the scenario above).
// The hash is the same on main with the old example and here with the new one, so no other token moved.
assert.strictEqual(crypto.createHash('sha256').update(JSON.stringify(numericTokens)).digest('hex'), 'a92074509f856b0326b85c06c3cb88ba5c4a06264556c22c451166f79e5c2707', 'pre-existing rendered money and percentage tokens must match current main');
function productionGuard(moduleSource) {
  const lower = moduleSource.toLowerCase();
  ['recom' + 'mended', 'pref' + 'erred', 'win' + 'ner', 'best option', 'merit score'].forEach((term) => {
    assert(!lower.includes(term), `prohibited merit language: ${term}`);
  });
  assert(!/\.sort\s*\(/.test(moduleSource), 'no ordering transform');
  assert(!/localStorage|sessionStorage/.test(moduleSource), 'no browser persistence');
  assert(!/(model|result|row|item|stage|funnel|capture)\.[A-Za-z0-9_.]+\s*[+*\/-]\s*/.test(moduleSource), 'no arithmetic on engine outputs');
  assert(moduleSource.includes('data-transparency-warning="visible"'), 'visible transparency warning contract');
  assert(!/data-transparency-warning="visible"[^>]*hidden/.test(moduleSource), 'warning cannot be hidden');
  assert(moduleSource.includes('class="ms-denominator"'), 'denominator rendering contract');
  assert(moduleSource.includes('Owner input required'), 'labeled unavailability contract');
}
productionGuard(source);
assert(!source.includes('localStorage'));
assert(html.includes('Screening estimate, not a completed market study') || html.includes('screening estimate, not a completed market study'));
assert(html.includes('anything you do not supply is marked as unavailable instead of being guessed'));

// QA sabotage contracts: each prohibited mutation must trip the same guard.
assert.throws(() => productionGuard(source.replace('data-transparency-warning="visible"', 'data-transparency-warning="visible" hidden')), /warning cannot be hidden/);
assert.throws(() => productionGuard(`${source}\n/* recommended badge */`), /prohibited merit language/);
assert.throws(() => productionGuard(source.replace('class="ms-denominator"', 'class="ms-denominator-removed"')), /denominator rendering contract/);
assert.throws(() => productionGuard(source.replace('Owner input required', '0')), /labeled unavailability contract/);

const pkg = require('../package.json');
assert.strictEqual(pkg.scripts['test:market-study-page'], 'node test/market-study-page.test.js');
{
  const o = ciOrder(pkg.scripts);
  assert(o.indexOf('test:market-study-page') > o.indexOf('test:forsale-capture'),
    'market-study-page must run after forsale-capture');
}

// Build gap: blank until the reader types a cost; then per band and for the project.
{
  const gapDom = dom();
  Page.start(gapDom.mount, data);
  const s1 = () => text(gapDom.mount.querySelector('#ms-s1'));
  assert(gapDom.mount.querySelector('[data-build-gap="pending"]'), 'no cost -> gap pending');
  assert.strictEqual(gapDom.mount.querySelector('#ms-tdc-per-home').value, '', 'no default cost');
  const field = gapDom.mount.querySelector('#ms-tdc-per-home');
  field.value = '400000';
  field.dispatchEvent(new gapDom.window.Event('change', { bubbles: true }));
  assert(gapDom.mount.querySelector('[data-build-gap="ready"]'), 'cost entered -> gap shown');
  assert.strictEqual(gapDom.mount.querySelector('.ms-result-bar').getAttribute('data-build-gap-bar'), 'ready', 'cost entered -> the result line shows the gap');
  // Codex P1 (skeptic read): the headline gap names the example project and the method beside it; the phone copy says "example project".
  assert(/Basis: the example project ".+" \(\d[\d,]* homes/.test(gapDom.mount.querySelector('#ms-steps .ms-basis').textContent), 'the gap names its example project and home count');
  assert(/example project/.test(gapDom.mount.querySelector('.ms-result-float').textContent), 'the phone copy says it is the example project');
  const priced = Page.buildModel(data, { tdcPerUnit: 400000 });
  priced.derived.bands.forEach((row) => {
    if (row.buildGapPerHome > 0) assert(s1().includes(money(row.buildGapPerHome)), 'band gap shown');
  });
  assert(s1().includes(money(priced.derived.tdcDependent.projectGap)), 'project gap shown');
  assert(s1().includes(money(priced.derived.tdcDependent.bandGapTotal)), 'band-by-band total shown');
  assert.strictEqual(gapDom.mount.querySelector('#ms-tdc-per-home').value, '400000', 'cost survives the repaint');
  // The link must open the calculator's for-sale page, which is locked to ownership mode.
  const calcLink = gapDom.mount.querySelector('#ms-s1 a[href="for-sale-calculator.html"]');
  assert(calcLink, 'gap links to the for-sale calculator');
  assert(/data-dc-lock="ownership"/.test(fs.readFileSync(path.join(__dirname, '..', 'for-sale-calculator.html'), 'utf8')), 'the for-sale page opens in ownership mode');
  assert(!bannedProvenanceTokens.test(text(gapDom.mount)), 'gap uses novice labels');
  field.value = '';
  gapDom.mount.querySelector('#ms-tdc-per-home').value = '';
  gapDom.mount.querySelector('#ms-tdc-per-home').dispatchEvent(new gapDom.window.Event('change', { bubbles: true }));
  assert(gapDom.mount.querySelector('[data-build-gap="pending"]'), 'cleared cost -> back to pending');
}

console.log('market-study-page tests passed');
