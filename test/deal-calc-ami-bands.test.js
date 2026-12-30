'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const root = path.join(__dirname, '..');
const dcSrc = fs.readFileSync(path.join(root, 'js', 'deal-calculator.js'), 'utf8');
const shareSrc = fs.readFileSync(path.join(root, 'js', 'deal-calculator-share.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'deal-calculator.html'), 'utf8');
const hudData = JSON.parse(fs.readFileSync(path.join(root, 'data', 'hud-fmr-income-limits.json'), 'utf8'));

const EXPECTED_BANDS = [20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140];

function dollarsToNumber(text) {
  return Number(String(text || '').replace(/[^0-9.-]/g, ''));
}

function assertIncludes(haystack, needle, message) {
  assert(haystack.includes(needle), message + ' - missing "' + needle + '"');
}

// The share list is read from the page by deal-calculator-share.js, so the
// check is that these ids, rendered as page inputs, are in the list it builds.
function sharedKeysFor(ids) {
  const shareDom = new JSDOM('<!doctype html><body><main>' +
    ids.map((id) => '<input id="' + id + '">').join('') + '</main></body>',
    { url: 'http://127.0.0.1/deal-calculator.html', runScripts: 'outside-only' });
  shareDom.window.eval(shareSrc);
  const keys = Array.from(shareDom.window.__DealCalcShare.shareKeys());
  shareDom.window.close();
  return keys;
}

// MIHTC income band: every band the calculator states next to the credit must
// agree with mihtc_income_range in the underwriting rules (CHFA 2027 plan,
// Section 2), whatever the wording. Ranges are read as "80% to 120%",
// "80%&ndash;120%", "80–120%" or "80-120%"; "up to N%" beside "rural resort"
// must be the rural resort ceiling. Middle-income bands named in the
// disclosure ("110% and 120%") must sit inside the range.
const rules = JSON.parse(fs.readFileSync(path.join(root, 'data', 'policy', 'lihtc-underwriting-rules.json'), 'utf8'));
function findRule(node, key) {
  if (!node || typeof node !== 'object') return null;
  if (Object.prototype.hasOwnProperty.call(node, key)) return node[key];
  for (const v of Object.values(node)) { const hit = findRule(v, key); if (hit) return hit; }
  return null;
}
const mihtcRange = findRule(rules, 'mihtc_income_range');
assert(mihtcRange && Number.isFinite(mihtcRange.min_ami_pct) && Number.isFinite(mihtcRange.max_ami_pct),
  'mihtc_income_range rule with min_ami_pct and max_ami_pct');

const MIHTC_LINE = /MIHTC|Middle[- ]Income Housing Tax Credit|middle-income credit/i;
const RANGE = /(\d{2,3})\s*%?\s*(?:&ndash;|\u2013|-|to)\s*(\d{2,3})\s*%/g;
// The rent-rows key and the middle-income credit section must name the same credit, by its acronym.
function checkKeyNamesSection(keyText, sectionText) {
  const acronym = (text) => { const m = text.match(/\(([A-Z]{3,})\)/); return m ? m[1] : null; };
  const section = acronym(sectionText);
  assert(section, 'the middle-income credit section names its credit: ' + sectionText);
  const key = acronym(keyText);
  assert(key, 'rows key names no credit: ' + keyText);
  assert.strictEqual(key, section, 'rows key names ' + key + ' but the credit section is ' + section);
}

function checkMihtcDisclosure(src, rule) {
  let found = 0;
  src.split('\n').filter((line) => MIHTC_LINE.test(line)).forEach((line) => {
    const text = line.replace(/<[^>]+>/g, ' ');
    let m;
    RANGE.lastIndex = 0;
    while ((m = RANGE.exec(text))) {
      const lo = Number(m[1]); const hi = Number(m[2]);
      if (lo < 50) continue; // e.g. "30% to 40%" credit percentages, not AMI bands
      found += 1;
      assert(lo === rule.min_ami_pct && hi === rule.max_ami_pct,
        'MIHTC disclosure states ' + lo + '-' + hi + '% but mihtc_income_range is ' +
        rule.min_ami_pct + '-' + rule.max_ami_pct + '%: ' + text.trim().slice(0, 160));
    }
    const resort = text.match(/up to (\d{2,3})%[^.]{0,40}rural resort/i);
    if (resort) {
      assert.strictEqual(Number(resort[1]), rule.max_ami_pct_rural_resort,
        'MIHTC rural resort ceiling ' + resort[1] + '% but mihtc_income_range is ' + rule.max_ami_pct_rural_resort + '%');
    }
    const named = text.match(/(\d{2,3})% and (\d{2,3})%[^.]{0,40}(?:middle-income|MIHTC)/i);
    if (named) {
      [named[1], named[2]].map(Number).forEach((band) => assert(
        band >= rule.min_ami_pct && band <= rule.max_ami_pct,
        'middle-income band ' + band + '% is outside mihtc_income_range'));
    }
  });
  assert(found > 0, 'no MIHTC income band stated next to the credit');
  return found;
}

function makeDom() {
  const dom = new JSDOM('<!DOCTYPE html><body><div id="dealCalcMount"></div></body>', {
    url: 'http://127.0.0.1/deal-calculator.html'
  });
  global.document = dom.window.document;
  global.window = dom.window;
  global.HTMLElement = dom.window.HTMLElement;
  global.Event = dom.window.Event;
  global.CustomEvent = dom.window.CustomEvent;
  window.DealCalculatorMath = require('../js/deal-calculator-math.js');
  return dom;
}

function buildRentLimits() {
  const flat = {};
  const byBr = {};
  EXPECTED_BANDS.forEach((pct) => {
    const rent = 1000 + (pct * 10);
    flat[pct] = rent;
    byBr[pct] = {
      studio: rent,
      '1br': rent,
      '2br': rent,
      '3br': rent,
      '4br': rent
    };
  });
  return { flat, byBr };
}

function setInput(id, value) {
  const el = document.getElementById(id);
  assert(el, id + ' renders');
  el.value = String(value);
}

function setChecked(id, checked) {
  const el = document.getElementById(id);
  assert(el, id + ' renders');
  el.checked = !!checked;
}

function readOutputs() {
  return {
    rents: dollarsToNumber(document.getElementById('dc-r-rents').textContent),
    basis: dollarsToNumber(document.getElementById('dc-r-basis').textContent),
    credits: dollarsToNumber(document.getElementById('dc-r-credits').textContent)
  };
}

async function main() {
  console.log('\nDeal Calculator 110%/120% AMI band tests');
  console.log('='.repeat(52));

  assertIncludes(dcSrc, 'var DEAL_AMI_BANDS = [20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140]', 'central AMI band list guard');
  checkMihtcDisclosure(dcSrc, mihtcRange);
  // The guard must accept a reworded disclosure and refuse one that states a
  // band the rule does not hold.
  checkMihtcDisclosure('<p>Middle Income Housing Tax Credit (MIHTC) homes serve 80 to 120% AMI, ' +
    'up to 140% in rural resort counties.</p>\n<p>110% and 120% homes may carry MIHTC.</p>', mihtcRange);
  assert.throws(() => checkMihtcDisclosure('<p>Homes with the MIHTC serve 60%&ndash;100% AMI.</p>', mihtcRange),
    /MIHTC disclosure states 60-100%/, 'a contradictory MIHTC band must fail the guard');
  assert.throws(() => checkMihtcDisclosure('<p>MIHTC homes serve 80% to 120% AMI, up to 150% in rural resort counties.</p>', mihtcRange),
    /rural resort ceiling 150%/, 'a contradictory rural resort ceiling must fail the guard');
  assert.throws(() => checkMihtcDisclosure('<p>Nothing about the credit here.</p>', mihtcRange),
    /no MIHTC income band/, 'a missing MIHTC band must fail the guard');
  assertIncludes(dcSrc, 'not LIHTC-credit-eligible', 'credit-ineligibility label disclosure');
  const bandKeys = sharedKeysFor(['dc-units-110', 'dc-chk-120', 'dc-br-120']);
  ['dc-units-110', 'dc-chk-120', 'dc-br-120'].forEach((id) =>
    assert(bandKeys.includes(id), id + ' is not a share key'));
  // The JSON save lives in the setup script both calculator pages load.
  assertIncludes(html, 'src="js/components/dc-page-setup.js"', 'calculator page loads the shared setup script');
  assertIncludes(fs.readFileSync(path.join(root, 'js/components/dc-page-setup.js'), 'utf8'),
    '[20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140].reduce', 'JSON export band-list guard');

  let dom = makeDom();
  window.safeFetchJSON = function (assetPath) {
    assert.strictEqual(assetPath, 'data/hud-fmr-income-limits.json', 'HudFmr loads the committed county income-limit file');
    return Promise.resolve(hudData);
  };
  require('../js/data-connectors/hud-fmr.js');
  await window.HudFmr.load();
  const rentLimitsModule = require('../js/chfa-rent-limits.js');
  const chfa = require('../data/chfa-income-rent-limits-2026.json');
  const denver = chfa.counties.find((c) => c.fips === '08031');
  for (const tier of [110, 120]) {
    assert.strictEqual(rentLimitsModule.rentCeiling({ chfaTable: chfa, fips: denver.fips,
      tier, bedrooms: '2BR' }).grossRent, denver.regular_tiers[tier].max_rents['2br']);
  }
  assert.strictEqual(window.HudFmr.getGrossRentLimit, undefined, 'duplicate helper retired');

  delete require.cache[require.resolve('../js/deal-calculator.js')];
  dom = makeDom();
  require('../js/deal-calculator.js');
  document.dispatchEvent(new Event('DOMContentLoaded', { bubbles: true }));

  const dc = window.__DealCalc;
  assert.deepStrictEqual(dc.getAmiBands(), EXPECTED_BANDS, 'runtime AMI bands expose every federal and middle-income tier');
  assert.strictEqual(dc.isLihtcCreditEligiblePct(100), false, '100% AMI is not LIHTC-credit-eligible');
  assert.strictEqual(dc.isLihtcCreditEligiblePct(110), false, '110% AMI is not LIHTC-credit-eligible');
  assert.strictEqual(dc.isLihtcCreditEligiblePct(120), false, '120% AMI is not LIHTC-credit-eligible');

  EXPECTED_BANDS.forEach((pct) => {
    assert(document.getElementById('dc-chk-' + pct), pct + '% AMI checkbox renders');
    assert(document.getElementById('dc-units-' + pct), pct + '% AMI unit input renders');
    assert(document.getElementById('dc-br-' + pct), pct + '% AMI bedroom selector renders');
  });
  assert(document.body.textContent.includes('110% AMI'), '110% AMI rendered label');
  assert(document.body.textContent.includes('120% AMI'), '120% AMI rendered label');
  // The 110/120% bands are labelled with the program that serves them. MIHTC
  // is the 80–120% AMI credit (HB24-1316); the TOC credit targets 30–80% AMI
  // like LIHTC, so naming it here (as this label once did) was wrong.
  assert(/middle-income/.test(document.getElementById('dc-ami-label-110').textContent), '110% AMI row is labelled middle-income');
  // The program is named once, in the key above the rows, so the row labels stay short (paul, 30 Dec 2026).
  // Agreement, not copy (AGENTS.md "Guards: pin the agreement"): the key must name the same credit as the
  // calculator's own middle-income credit section, which sizes it.
  const mihtcSection = document.querySelector('#dc-mihtc-wrap summary').textContent;
  checkKeyNamesSection(document.getElementById('dc-ami-rows-key').textContent, mihtcSection);
  checkKeyNamesSection('Rows marked middle-income carry the Colorado Middle Income Housing Tax Credit (MIHTC).', mihtcSection);
  assert.throws(() => checkKeyNamesSection('Middle-income rows carry the transit-oriented credit (TOC).', mihtcSection),
    /names TOC/, 'a key naming another credit must fail the guard');
  assert.throws(() => checkKeyNamesSection('Middle-income rows carry a state credit.', mihtcSection),
    /names no credit/, 'a key naming no credit must fail the guard');
  assert(!/MIHTC\/TOC/.test(document.body.textContent), 'the TOC credit is not a middle-income program');

  const rentLimits = buildRentLimits();
  dc._setAmiLimitsForTest(rentLimits.flat, rentLimits.byBr, '08031');
  setInput('dc-tdc', 20000000);
  setInput('dc-units', 70);
  // #2160: with unrestricted units the floor-space fraction is needed too.
  setInput('dc-res-sf', 70000);
  setInput('dc-restricted-sf', 60000);
  setInput('dc-equity-price', 0.86);
  EXPECTED_BANDS.forEach((pct) => {
    if (pct > 60) {
      setChecked('dc-chk-' + pct, false);
      setInput('dc-units-' + pct, 0);
    }
  });
  dc.recalculate();
  const baseline = readOutputs();

  // Middle-income levels follow CHFA's 2027 MIHTC plan (pp. 38-39): 80-120%, and 130/140% only in rural resort counties.
  const label = (pct) => document.getElementById('dc-ami-label-' + pct).textContent;
  assert(/middle-income/.test(label(80)) && /Average Income Test/.test(label(80)), '80% AMI: middle-income, federal only under AIT: ' + label(80));
  for (const pct of [90, 100]) assert(/middle-income/.test(label(pct)) && !/workforce/.test(label(pct)), pct + '% AMI is a middle-income row: ' + label(pct));
  assert(/workforce/.test(label(70)), '70% AMI stays a workforce row');
  assert(/rural resort counties only/.test(label(130)), '130% AMI says rural resort counties only');
  assert.strictEqual(document.getElementById('dc-ami-row-130').style.display, 'none', '130% AMI row hidden outside a rural resort county');
  assert.strictEqual(document.getElementById('dc-ami-row-140').style.display, 'none', '140% AMI row hidden outside a rural resort county');
  setInput('dc-units-130', 2);
  dc.recalculate();
  assert.strictEqual(document.getElementById('dc-ami-row-130').style.display, 'block', 'a 130% row that holds homes stays visible');
  setInput('dc-units-130', 0);
  dc.recalculate();
  // Each row's Studio-4BR counts are folded under "Mix sizes"; a folded row still names what it holds.
  const mix = document.getElementById('dc-mix-60');
  assert(mix && mix.tagName === 'DETAILS' && !mix.open, '60% AMI sizes start folded under Mix sizes');
  assert(mix.contains(document.getElementById('dc-units-60-studio')), 'the size counts sit inside the fold');
  assert.strictEqual(document.getElementById('dc-mix-sum-60').textContent, '', 'an empty mix shows no summary');
  setInput('dc-units-60-studio', 2);
  setInput('dc-units-60-2br', 3);
  dc.recalculate();
  assert.strictEqual(document.getElementById('dc-mix-sum-60').textContent, '(2 studio, 3 2BR)', 'a folded mix names its counts');
  setInput('dc-units-60-studio', 0);
  setInput('dc-units-60-2br', 0);
  dc.recalculate();

  setChecked('dc-chk-120', true);
  setInput('dc-units-120', 10);
  dc.recalculate();
  const with120 = readOutputs();

  assert(with120.rents > baseline.rents, '120% AMI row contributes rent/income');
  assert.strictEqual(with120.basis, baseline.basis, '120% AMI row stays outside LIHTC basis; total residential units already set applicable fraction');
  assert.strictEqual(with120.credits, baseline.credits, '120% AMI row stays outside federal LIHTC credits');

  console.log('All Deal Calculator AMI band tests passed.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
