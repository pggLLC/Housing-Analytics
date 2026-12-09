'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const root = path.join(__dirname, '..');
const softFunding = require(path.join(root, 'data', 'policy', 'soft-funding-status.json'));
const component = require(path.join(root, 'js', 'components', 'funding-context-card.js'));
const { fullHere } = require('./helpers/member-code');  // member code since 8 Dec 2026: checked where it is

function render(doc, opts) {
  const dom = new JSDOM('<section id="mount" hidden></section>', { url: 'http://127.0.0.1/' });
  const mount = dom.window.document.getElementById('mount');
  const ctx = component.render(mount, doc, opts || {});
  return { dom, mount, ctx, text: mount.textContent.replace(/\s+/g, ' ') };
}

console.log('\nFunding context card tests');
console.log('='.repeat(38));

assert(softFunding.programs, 'soft-funding data has programs');
assert(softFunding.programs['CEO-BUILDING-ELECTRIFICATION-GRANTS'], 'energy new-construction authority fixture is present');
assert(softFunding.programs['CEO-WAP'], 'retrofit/owner WAP fixture is present');
assert(softFunding.programs['CEO-LBD-SHOWCASE'], 'retrofit LBD fixture is present');

const pmaCtx = component.buildContext(softFunding, {
  surface: 'pma',
  countyFips: '08031',
  executionType: '9%',
  useCase: 'multifamily-new-construction'
});
const pmaIds = new Set(pmaCtx.programs.map((program) => program.id));
assert(pmaCtx.ok, 'PMA funding context is non-vacuous against real data');
assert(pmaIds.has('CEO-BUILDING-ELECTRIFICATION-GRANTS'), 'new-construction energy authority appears');
assert(!pmaIds.has('CEO-WAP'), 'retrofit/owner WAP does not appear in new-construction context');
assert(!pmaIds.has('CEO-LBD-SHOWCASE'), 'retrofit LBD does not appear in new-construction context');
assert(!pmaIds.has('CEO-IRA-HOME-ENERGY-REBATES'), 'retrofit/owner IRA rebates do not appear in new-construction context');

const noCountyCtx = component.buildContext(softFunding, {
  surface: 'deal-calculator',
  executionType: '9%',
  useCase: 'multifamily-new-construction'
});
const noCountyIds = new Set(noCountyCtx.programs.map((program) => program.id));
assert(!noCountyIds.has('Denver-AHTF'), 'county-specific local funds wait for a selected county');

const ownershipCtx = component.buildContext(softFunding, {
  surface: 'deal-calculator',
  countyFips: '08031',
  executionType: 'non-LIHTC',
  useCase: 'owner-occupied'
});
const ownershipIds = new Set(ownershipCtx.programs.map((program) => program.id));
assert(ownershipIds.has('CEO-WAP'), 'owner-occupied context includes WAP');
assert(ownershipIds.has('CEO-IRA-HOME-ENERGY-REBATES'), 'owner-occupied context includes IRA rebate watch');
assert(ownershipIds.has('CEO-SOLAR-FOR-ALL'), 'owner-occupied context includes Solar for All watch');
assert(!ownershipIds.has('CEO-BUILDING-ELECTRIFICATION-GRANTS'), 'developer grant authority does not appear in owner-occupied context');

const empty = render({ lastUpdated: softFunding.lastUpdated, programs: {} }, {
  surface: 'pma',
  countyFips: '08031',
  executionType: '9%',
  useCase: 'multifamily-new-construction'
});
assert.strictEqual(empty.ctx.ok, false, 'empty funding JSON is not treated as successful render');
assert(empty.mount.querySelector('[data-funding-context-empty="true"]'), 'empty data renders visible warning');

const rendered = render(softFunding, {
  surface: 'deal-calculator',
  countyFips: '08031',
  executionType: 'non-LIHTC',
  useCase: 'owner-occupied'
});
assert(rendered.text.includes('CONTEXT'), 'render pins context badge');
assert(rendered.text.includes('Does not change PMA scores'), 'render says no PMA score change');
assert(rendered.text.includes('Deal Calculator outputs'), 'render says no Deal Calculator output change');
// Agreement, not copy (AGENTS.md "Guards"): each rendered row with no confirmed money says so in
// the words its own status calls for, and claims no amount. Which program carries which status
// is the data's business (CEO-IRA-HOME-ENERGY-REBATES moved from VERIFY to closed, 2026-11-03).
{
  // Meaning, not sentences: a VERIFY card says it is not verified, a closed card says it is closed.
  const SAYS = { VERIFY: /not (yet )?verified/i, closed: /closed/i };
  const checkNoMoneyRows = (out, doc, label) => {
    let checked = 0;
    for (const card of out.mount.querySelectorAll('[data-funding-context-program]')) {
      const p = doc.programs[card.getAttribute('data-funding-context-program')];
      if (!p || !SAYS[p.status]) continue;
      checked++;
      assert(SAYS[p.status].test(card.textContent), `${label}: ${card.getAttribute('data-funding-context-program')} is ${p.status} and its card must say so`);
      assert(!/currently tracked|\$[0-9]/.test(card.textContent.replace(p.description || '', '')), `${label}: ${card.getAttribute('data-funding-context-program')} is ${p.status} and must not claim an amount`);
    }
    return checked;
  };
  assert(checkNoMoneyRows(rendered, softFunding, 'published data') > 0, 'the scan found at least one VERIFY or closed row to check');
  // Sabotage both ways: the same row read as VERIFY still agrees; a closed row given an amount fails.
  const asVerify = JSON.parse(JSON.stringify(softFunding));
  asVerify.programs['CEO-IRA-HOME-ENERGY-REBATES'].status = 'VERIFY';
  assert.strictEqual(asVerify.programs['CEO-IRA-HOME-ENERGY-REBATES'].status, 'VERIFY', 'sabotage applied');
  const verifyOut = render(asVerify, { surface: 'deal-calculator', countyFips: '08031', executionType: 'non-LIHTC', useCase: 'owner-occupied' });
  assert(checkNoMoneyRows(verifyOut, asVerify, 'VERIFY copy') > 0, 'the VERIFY copy was checked');
  const withMoney = JSON.parse(JSON.stringify(softFunding));
  withMoney.programs['CEO-IRA-HOME-ENERGY-REBATES'].status = 'closed';
  withMoney.programs['CEO-IRA-HOME-ENERGY-REBATES'].available = 250000;
  assert.strictEqual(withMoney.programs['CEO-IRA-HOME-ENERGY-REBATES'].available, 250000, 'sabotage applied');
  const moneyOut = render(withMoney, { surface: 'deal-calculator', countyFips: '08031', executionType: 'non-LIHTC', useCase: 'owner-occupied' });
  // A dollar figure left in a closed record must not reach the card: the program's own page wins.
  assert.strictEqual(checkNoMoneyRows(moneyOut, withMoney, 'closed with an amount') > 0, true, 'a closed row with a stale amount still reads as closed, with no amount');
  // A closed card that did show an amount is caught.
  const fake = new (require('jsdom').JSDOM)('<div><div data-funding-context-program="CEO-IRA-HOME-ENERGY-REBATES">Closed. $250,000 currently tracked</div></div>');
  assert.throws(() => checkNoMoneyRows({ mount: fake.window.document }, withMoney, 'closed card showing money'), /must not claim/, 'a closed card showing an amount is caught');
  // Rewording stays green: a closed card in other words still agrees.
  const reworded = new (require('jsdom').JSDOM)('<div><div data-funding-context-program="CEO-IRA-HOME-ENERGY-REBATES">Closed. No round is open.</div></div>');
  assert.strictEqual(checkNoMoneyRows({ mount: reworded.window.document }, withMoney, 'reworded'), 1, 'a reworded closed card stays green');
}

const iraCard = rendered.mount.querySelector('[data-funding-context-program="CEO-IRA-HOME-ENERGY-REBATES"]');
assert(iraCard, 'IRA rebate watch card renders');
assert(!/\$[0-9]/.test(iraCard.textContent), 'IRA rebate watch card contains no fabricated dollar amount');

// Statuses read from the program's own page reach the card (2026-10-26 source check).
{
  const pma = render(softFunding, { surface: 'pma', countyFips: '08031', executionType: '9%', useCase: 'multifamily-new-construction' });
  const ended = pma.mount.querySelector('[data-funding-context-program="CEO-BUILDING-ELECTRIFICATION-GRANTS"]');
  assert(ended, 'the ended electrification grant still renders as context');
  // Agreement, not copy (AGENTS.md "Guards"): every program the data marks ended or paused
  // must say on its card that no money is available, and must not claim any.
  const disclosesNone = (t) => /\b(no funding|not available|unavailable)\b/i.test(t);
  const claimsMoney = (t) => /currently tracked|verify current availability|\$[0-9]/.test(t);
  const checkUnavailable = (doc, label) => {
    const out = render(doc, { surface: 'pma', countyFips: '08031', executionType: '9%', useCase: 'multifamily-new-construction' });
    let checked = 0;
    for (const [id, p] of Object.entries(doc.programs)) {
      if (p.status !== 'ended' && p.status !== 'paused') continue;
      const card = out.mount.querySelector(`[data-funding-context-program="${id}"]`);
      if (!card) continue;
      checked++;
      assert(disclosesNone(card.textContent), `${label}: ${id} is ${p.status} and its card must say no funding is available`);
      assert(!claimsMoney(card.textContent), `${label}: ${id} is ${p.status} and its card must not claim available money`);
    }
    return checked;
  };
  assert(checkUnavailable(softFunding, 'published data') > 0, 'the scan found at least one ended or paused program to check');
  // Rewording stays green; a contradictory claim fails.
  assert(disclosesNone('Ended: not available to new applicants.') && !claimsMoney('Ended: not available to new applicants.'), 'a reworded disclosure still passes');
  assert(claimsMoney('Ended. $250,000 currently tracked'), 'an availability claim on an ended program is caught');
  // Sabotage: a dollar figure left on an ended record must not turn into an availability claim.
  {
    const doc = JSON.parse(JSON.stringify(softFunding));
    doc.programs['CEO-BUILDING-ELECTRIFICATION-GRANTS'].available = 250000;
    assert.strictEqual(doc.programs['CEO-BUILDING-ELECTRIFICATION-GRANTS'].available, 250000, 'sabotage applied');
    assert(checkUnavailable(doc, 'ended record with a leftover amount') > 0, 'sabotaged record was checked');
  }
  const pill = ended.querySelector('[data-funding-context-status]');
  assert(pill && /ended/.test(pill.textContent) && /pill bad/.test(pill.className), 'an ended program carries a visible ended status');
  for (const [id, p] of Object.entries(softFunding.programs)) {
    if (p.status === 'retired') assert(!pma.mount.querySelector(`[data-funding-context-program="${id}"]`), `${id} is retired and must not render`);
  }
  // Sabotage: a retired copy of a rendered row disappears; an un-retired one comes back.
  const doc = JSON.parse(JSON.stringify(softFunding));
  doc.programs['CEO-BUILDING-ELECTRIFICATION-GRANTS'].status = 'retired';
  const gone = render(doc, { surface: 'pma', countyFips: '08031', executionType: '9%', useCase: 'multifamily-new-construction' });
  assert(!gone.mount.querySelector('[data-funding-context-program="CEO-BUILDING-ELECTRIFICATION-GRANTS"]'), 'sabotage: a retired row is hidden');
}

const marketHtml = fullHere('market-analysis.html');  // the full Market Analysis is member code since 8 Dec 2026
const dealHtml = fs.readFileSync(path.join(root, 'deal-calculator.html'), 'utf8');
const marketJs = fullHere('js/market-analysis.js');
const dealJs = fs.readFileSync(path.join(root, 'js', 'deal-calculator.js'), 'utf8');
const marketRenderWindow = marketJs && marketJs.slice(
  marketJs.indexOf('function renderPmaFundingContext'),
  marketJs.indexOf('function placeSiteMarker')
);
const dealRenderWindow = dealJs.slice(
  dealJs.indexOf('function _renderFundingContextCard'),
  dealJs.indexOf('// -------------------------------------------------------------------', dealJs.indexOf('function _renderFundingContextCard'))
);
if (marketHtml) assert(marketHtml.includes('js/components/funding-context-card.js'), 'PMA page loads funding context component');
assert(dealHtml.includes('js/components/funding-context-card.js'), 'Deal Calculator page loads funding context component');
if (marketHtml) assert(marketHtml.includes('pmaFundingContextCard'), 'PMA page has funding context mount');
assert(dealJs.includes('dc-funding-context-card'), 'Deal Calculator has funding context mount');
if (marketRenderWindow) assert(marketRenderWindow.includes('function renderPmaFundingContext'), 'PMA funding render function is present');
assert(dealRenderWindow.includes('function _renderFundingContextCard'), 'Deal funding render function is present');

// Behavioral non-scored contract: execute the PMA funding render path against
// the live component. A render-path mutation such as
// `window.PMAMarketScoring.WEIGHTS.demand = 0.99` must fail this assertion.
if (marketRenderWindow) {
  const scoringSrc = fs.readFileSync(path.join(root, 'js', 'market-analysis-scoring.js'), 'utf8');
  const behaviorDom = new JSDOM('<div id="pmaFundingContextCard"></div>', { url: 'http://127.0.0.1/market-analysis.html', runScripts: 'outside-only' });
  const w = behaviorDom.window;
  w.eval(scoringSrc);
  w.eval(fs.readFileSync(path.join(root, 'js', 'provenance-label.js'), 'utf8'));
  w.eval(fs.readFileSync(path.join(root, 'js', 'utils', 'format-money.js'), 'utf8'));
  w.eval(fs.readFileSync(path.join(root, 'js', 'components', 'funding-context-card.js'), 'utf8'));
  w.__softFundingStatus = softFunding;
  const before = JSON.stringify({
    weights: w.PMAMarketScoring.WEIGHTS,
    risk: w.PMAMarketScoring.RISK || null
  });
  const renderScript = [
    '(function(){',
    'var _softFundingStatus = window.__softFundingStatus;',
    'function _dominantCountyFromResult(){ return "08031"; }',
    marketRenderWindow.replace(/^function renderPmaFundingContext/, 'var renderPmaFundingContext = function renderPmaFundingContext'),
    'renderPmaFundingContext({ tractGeoids: ["080310001001"] });',
    '})();'
  ].join('\n');
  assert.doesNotThrow(() => w.eval(renderScript), 'PMA funding render path executes without swallowed errors');
  const fundingText = w.document.getElementById('pmaFundingContextCard').textContent.replace(/\s+/g, ' ');
  assert(fundingText.includes('CONTEXT'), 'executed PMA render produces funding-context DOM output');
  assert(fundingText.includes('Does not change PMA scores'), 'executed PMA render preserves non-scored disclosure');
  const after = JSON.stringify({
    weights: w.PMAMarketScoring.WEIGHTS,
    risk: w.PMAMarketScoring.RISK || null
  });
  assert.strictEqual(after, before, 'executing the PMA funding render path leaves scoring constants byte-identical');
}

const packageJson = fs.readFileSync(path.join(root, 'package.json'), 'utf8');
assert(packageJson.includes('test:funding-context-card'), 'npm script exists');
assert(require('./helpers/ci-wiring').runsInCi(JSON.parse(packageJson).scripts, 'test:funding-context-card'), 'test:ci includes funding context guard');

console.log('All Funding Context Card tests passed.');
