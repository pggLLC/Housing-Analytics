#!/usr/bin/env node
'use strict';
// The Deal Calculator's HOME and Prop 123 rent settings. Every limit the page
// uses must equal what js/chfa-rent-limits.js resolves from the data files, the
// Prop 123 choices must agree with the rules file, and a limit the program does
// not allow must leave revenue unavailable rather than borrowing another rent.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM, VirtualConsole } = require('jsdom');
const limits = require('../js/chfa-rent-limits.js');
globalThis.COHO_TODAY = '2026-12-30';
const chfa = require('../data/chfa-income-rent-limits-2026.json');
const hud = require('../data/hud-fmr-income-limits.json');
const home = require('../data/hud-home-rent-limits-co-2026.json');
const rules = require('../data/policy/prop123-rental-rules.json');
const zori = require('../data/market/zori_rents_co.json');
const bedroomMix = require('../data/market/acs_renter_bedrooms_co.json');
const read = (p) => fs.readFileSync(p, 'utf8');
const settle = () => new Promise((r) => setImmediate(r));
const BEDROOMS = [['studio', 'efficiency'], ['1br', '1BR'], ['2br', '2BR'], ['3br', '3BR'], ['4br', '4BR']];
const TIERS = [20, 30, 40, 50, 60, 70, 80, 100, 110, 120];
const COUNTY = '08031';
const SUMMIT = '08117';

function change(w, id, value, event = 'change') {
  const el = w.document.getElementById(id);
  assert(el, id);
  if (el.type === 'checkbox') el.checked = value;
  else el.value = String(value);
  assert.equal(el.type === 'checkbox' ? el.checked : el.value, el.type === 'checkbox' ? value : String(value), `${id} has no option ${value}`);
  el.dispatchEvent(new w.Event(event, { bubbles: true }));
}

async function calculator(today = '2026-12-30') {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => { if (!e.message.startsWith('Not implemented')) errors.push(e.message); });
  const w = new JSDOM('<main><div id="dealCalcMount"></div></main>', { url: 'https://example.org/deal-calculator.html', runScripts: 'outside-only', virtualConsole: vc }).window;
  // Petitions hold for their 2024-2026 cycle; pin the page's date.
  w.COHO_TODAY = today;
  w.setTimeout = () => 0;
  w.setInterval = () => 0;
  const files = [['chfa-income-rent-limits', chfa], ['hud-fmr-income-limits', hud], ['hud-home-rent-limits', home],
    ['prop123-rental-rules', rules], ['zori_rents_co', zori], ['acs_renter_bedrooms_co', bedroomMix]];
  w.fetch = (url) => {
    const hit = files.find(([k]) => String(url).includes(k));
    return Promise.resolve({ ok: !!hit, json: () => Promise.resolve(hit ? JSON.parse(JSON.stringify(hit[1])) : null) });
  };
  for (const file of ['js/components/zori-rent-utils.js', 'js/utils/format-money.js', 'js/data-connectors/hud-fmr.js', 'js/deal-calculator-math.js',
    'js/chfa-rent-limits.js', 'js/deal-cost-basis.js', 'js/deal-operating-budget.js', 'js/deal-engine.js', 'js/deal-calculator.js', 'js/deal-calculator-report-meta.js', 'js/deal-calculator-share.js']) {
    if (file === 'js/chfa-rent-limits.js') await w.HudFmr.load();
    w.eval(read(file));
  }
  for (let i = 0; i < 5; i++) await settle();
  assert.deepEqual(errors, [], 'no script errors');
  w.__DealCalc.setChfaRentTable(chfa);
  w.__DealCalc.updateAmiLimitsFromFmr(COUNTY);
  return w;
}

function pickOnly(w, tier) {
  for (const t of TIERS) { change(w, 'dc-units-' + t, 0, 'input'); change(w, 'dc-chk-' + t, t === tier, 'input'); }
  change(w, 'dc-units', 1, 'input');
  change(w, 'dc-units-' + tier, 1, 'input');
}
const rents = (w) => w.document.getElementById('dc-r-rents').textContent.trim();
const money = (n) => '$' + Math.round(n).toLocaleString('en-US');

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  PASS ' + name); }
  catch (e) { failed++; console.error('  FAIL ' + name + ': ' + e.stack); }
}

(async () => {
  await test('HOME settings use HUD\'s table and refuse tiers above the program\'s income limit', async () => {
    const w = await calculator();
    try {
      for (const [regime, field, maxTier] of [['home_high', 'high_home', 80], ['home_low', 'low_home', 50]]) {
        change(w, 'dc-rent-limit-regime', regime);
        assert(w.document.getElementById('dc-const-rent-burden').disabled, 'rent burden does not apply to HOME');
        const byBr = w.__DealCalc.getAmiLimitsByBr();
        let priced = 0;
        for (const tier of TIERS) BEDROOMS.forEach(([br, moduleBr], i) => {
          const expected = tier <= maxTier ? home.counties[COUNTY][field][String(i)] : null;
          assert.equal(byBr[tier][br], expected, `${regime} ${tier} ${br}`);
          assert.equal(limits.rentCeiling({ regime, homeTable: home, fips: COUNTY, tier, bedrooms: moduleBr }).grossRent, expected);
          if (expected != null) priced++;
        });
        assert(priced > 0, regime + ': nothing priced');
        assert(!w.document.getElementById('dc-rent-limit-caveats').hidden, regime + ': HOME caveats shown');
        pickOnly(w, 50);
        assert.equal(rents(w), money(home.counties[COUNTY][field]['2'] * 12), regime + ': rent roll uses the HOME rent');
        pickOnly(w, maxTier + 10 > 80 ? 100 : 60);
        assert(!/\$\s*\d/.test(rents(w)), regime + ': a tier above the limit leaves revenue unavailable');
      }
    } finally { w.close(); }
  });

  await test('Prop 123 programs offered agree with the rules file, and rents follow the chosen program', async () => {
    const w = await calculator();
    try {
      change(w, 'dc-rent-limit-regime', 'prop123');
      assert(!w.document.getElementById('dc-prop123-choices').hidden, 'program choices shown');
      const offered = [...w.document.getElementById('dc-prop123-program').options].map((o) => o.value).filter(Boolean);
      const expected = rules.programs.filter((p) => p.income_rule.type !== 'none' && p.income_rule.max_ami_pct != null && !p.id.includes('lihtc')).map((p) => p.id);
      assert(expected.length >= 2, 'rules file offers too few programs: the scan checked nothing');
      assert.deepEqual(offered, expected);
      const petitions = [...w.document.getElementById('dc-prop123-petition').options].map((o) => o.value).filter(Boolean);
      assert.deepEqual(petitions, rules.rural_resort_petitions.petitions.filter((x) => x.status === 'approved' && x.county_fips.includes(COUNTY)).map((x) => x.jurisdiction));

      // No program chosen: nothing is priced, and the page says why.
      assert(Object.values(w.__DealCalc.getAmiLimitsByBr()).every((row) => Object.values(row).every((v) => v === null)));
      assert(w.document.getElementById('dc-rent-limit-example').textContent.includes(limits.unavailableMessage('prop123_program_missing')));

      for (const program of expected) {
        change(w, 'dc-prop123-program', program);
        const byBr = w.__DealCalc.getAmiLimitsByBr();
        for (const tier of TIERS) for (const [br, moduleBr] of BEDROOMS) {
          const r = limits.rentCeiling({ regime: 'prop123', program, prop123Rules: rules, chfaTable: chfa, fips: COUNTY, tier, bedrooms: moduleBr });
          assert.equal(byBr[tier][br], r.grossRent, `${program} ${tier} ${br}`);
        }
      }
      change(w, 'dc-prop123-program', 'equity');
      assert(w.document.getElementById('dc-rent-limit-caveats').textContent.includes('project average'), 'project-average caveat shown');
      assert(w.document.getElementById('dc-rent-limit-caption').textContent.includes(rules.programs.find((p) => p.id === 'equity').name));
    } finally { w.close(); }
  });

  await test('an approved rural resort petition lifts the Land Banking cap; without it the tier is refused', async () => {
    const w = await calculator();
    try {
      w.__DealCalc.updateAmiLimitsFromFmr(SUMMIT);
      change(w, 'dc-rent-limit-regime', 'prop123');
      change(w, 'dc-prop123-program', 'land_banking');
      assert.equal(w.__DealCalc.getAmiLimitsByBr()[80]['2br'], null, 'above 60% without a petition');
      pickOnly(w, 80);
      assert(!/\$\s*\d/.test(rents(w)), 'revenue unavailable above the cap');
      const summit = rules.rural_resort_petitions.petitions.find((x) => x.jurisdiction === 'Summit County' && x.status === 'approved');
      assert(summit, 'Summit County petition is approved in the rules file');
      change(w, 'dc-prop123-petition', summit.jurisdiction);
      const expected = limits.rentCeiling({ regime: 'prop123', program: 'land_banking', prop123Rules: rules, chfaTable: chfa,
        fips: SUMMIT, tier: 80, bedrooms: '2BR', petitionJurisdiction: summit.jurisdiction }).grossRent;
      assert(expected > 0);
      assert.equal(w.__DealCalc.getAmiLimitsByBr()[80]['2br'], expected);
      assert.equal(rents(w), money(expected * 12));
      assert(w.document.getElementById('dc-rent-limit-caveats').textContent.includes('Summit County'));
      const offered = [...w.document.getElementById('dc-prop123-petition').options].map((o) => o.value).filter(Boolean);
      assert.deepEqual(offered, rules.rural_resort_petitions.petitions.filter((x) => x.status === 'approved' && x.county_fips.includes(SUMMIT)).map((x) => x.jurisdiction));
      // Moving the project to another county drops the petition and its higher limit.
      w.__DealCalc.updateAmiLimitsFromFmr(COUNTY);
      assert.equal(w.document.getElementById('dc-prop123-petition').value, '', 'petition cleared outside its county');
      assert(![...w.document.getElementById('dc-prop123-petition').options].some((o) => o.value === summit.jurisdiction), 'Summit petition not offered in Denver');
      assert.equal(w.__DealCalc.getAmiLimitsByBr()[80]['2br'], null, 'above 60% again outside Summit County');
    } finally { w.close(); }
  });

  await test('after the 2024-2026 cycle an approved petition is listed as ended and cannot be chosen', async () => {
    const w = await calculator('2027-01-01');
    try {
      w.__DealCalc.updateAmiLimitsFromFmr(SUMMIT);
      change(w, 'dc-rent-limit-regime', 'prop123');
      change(w, 'dc-prop123-program', 'land_banking');
      const opt = [...w.document.getElementById('dc-prop123-petition').options].find((o) => o.value === 'Summit County');
      assert(opt, 'Summit County still listed');
      assert(opt.disabled, 'ended petition cannot be chosen');
      assert.equal(opt.textContent, 'Summit County: 2024 to 2026 approval ended, renewal pending');
      assert.equal(w.__DealCalc.getAmiLimitsByBr()[80]['2br'], null, 'above 60% without a petition in force');
    } finally { w.close(); }
  });

  await test('a mix above a project-average program\'s limit leaves revenue unavailable', async () => {
    const w = await calculator();
    try {
      change(w, 'dc-rent-limit-regime', 'prop123');
      const averaged = rules.programs.filter((p) => p.income_rule.type === 'project_average' && p.income_rule.max_ami_pct != null && !p.id.includes('lihtc'));
      assert(averaged.length >= 2, 'no project-average programs offered: the scan checked nothing');
      for (const p of averaged) {
        change(w, 'dc-prop123-program', p.id);
        pickOnly(w, 120);
        assert(!/\$\s*\d/.test(rents(w)), p.id + ': all 120% AMI units leave revenue unavailable');
        assert(w.__DealCalc.getResult().rentsUnknownReason.includes(`at most ${p.income_rule.max_ami_pct}% AMI`), p.id + ': the reason names the limit');
        const tier = [...TIERS].reverse().find((t) => t <= p.income_rule.max_ami_pct);
        pickOnly(w, tier);
        assert.equal(rents(w), money(w.__DealCalc.getAmiLimitsByBr()[tier]['2br'] * 12), p.id + ': a mix at the limit prices');
      }
    } finally { w.close(); }
  });

  await test('switching back to CHFA LIHTC restores the published CHFA rents', async () => {
    const w = await calculator();
    try {
      change(w, 'dc-rent-limit-regime', 'home_low');
      change(w, 'dc-rent-limit-regime', 'chfa_lihtc');
      const county = chfa.counties.find((c) => c.fips === COUNTY);
      assert.equal(w.__DealCalc.getAmiLimitsByBr()[60]['2br'], county.regular_tiers['60'].max_rents['2br']);
      assert(w.document.getElementById('dc-prop123-choices').hidden);
      assert(w.document.getElementById('dc-rent-limit-caveats').hidden);
    } finally { w.close(); }
  });

  // Codex on HA #3582 against #3583: the rural resort box and the state's list must not bring back an ended or
  // denied petition, on a county switch, a reopened deal, a download, or either side of the 2026 cycle's last day.
  const LAKE = '08065', MESA = '08077', PITKIN = '08097';
  const LAKE_PET = 'Lake County (regional)';
  const petitionOpt = (w, name) => [...w.document.getElementById('dc-prop123-petition').options].find((o) => o.value === name);
  const lakeAt80 = (today, petition) => limits.rentCeiling({ regime: 'prop123', chfaTable: chfa, prop123Rules: rules, program: 'land_banking',
    fips: LAKE, tier: 80, bedrooms: '2BR', petitionJurisdiction: petition, today, useHera: false });

  await test('Lake (on the state\'s rural resort list): its petition holds through 31 Dec 2026 and survives a county switch with the box', async () => {
    const w = await calculator('2026-12-31');
    try {
      w.__DealCalc.updateAmiLimitsFromFmr(LAKE);
      change(w, 'dc-rent-limit-regime', 'prop123');
      change(w, 'dc-prop123-program', 'land_banking');
      const opt = petitionOpt(w, LAKE_PET);
      assert(opt && !opt.disabled, 'Lake petition offered on its last day');
      change(w, 'dc-prop123-petition', LAKE_PET);
      const want = lakeAt80('2026-12-31', LAKE_PET).grossRent;
      assert(want > 0, 'engine prices Lake 80% with the petition');
      assert.equal(w.__DealCalc.getAmiLimitsByBr()[80]['2br'], want, 'page matches the engine');
      // To Mesa with the box ticked: Lake's petition is not offered there, and the box adds no petition.
      w.__DealCalc.updateAmiLimitsFromFmr(MESA);
      change(w, 'dc-rural-resort-assume', true);
      assert.equal(w.document.getElementById('dc-prop123-petition').value, '', 'petition cleared outside Lake');
      assert(!petitionOpt(w, LAKE_PET), 'Lake petition not offered in Mesa');
      assert.equal(w.__DealCalc.getRentLimitsMetadata().ruralResort.basis, 'assumed');
      change(w, 'dc-rural-resort-assume', false);
      w.__DealCalc.updateAmiLimitsFromFmr(LAKE);
      assert(petitionOpt(w, LAKE_PET) && !petitionOpt(w, LAKE_PET).disabled, 'offered again back in Lake');
    } finally { w.close(); }
  });

  await test('from 1 Jan 2027 Lake\'s petition is ended: listed disabled, refused on a reopened deal, and left out of the download', async () => {
    const w = await calculator('2027-01-01');
    try {
      w.__DealCalc.updateAmiLimitsFromFmr(LAKE);
      change(w, 'dc-rent-limit-regime', 'prop123');
      change(w, 'dc-prop123-program', 'land_banking');
      const opt = petitionOpt(w, LAKE_PET);
      assert(opt && opt.disabled, 'ended petition listed but disabled');
      assert.equal(opt.textContent, 'Lake County (regional): 2024 to 2026 approval ended, renewal pending');
      assert.equal(w.__DealCalc.getAmiLimitsByBr()[80]['2br'], null, 'no 80% limit without a petition in force');
      // A deal saved in 2026 with the petition, reopened now: the value is put back, then refused on the next sync.
      const sel = w.document.getElementById('dc-prop123-petition');
      sel.value = LAKE_PET;
      const ceiling = lakeAt80('2027-01-01', LAKE_PET);
      assert.equal(ceiling.grossRent, null, 'the engine itself refuses the ended petition');
      assert.equal(ceiling.unavailableReason, 'prop123_petition_ended');
      sel.dispatchEvent(new w.Event('change', { bubbles: true }));
      assert.equal(sel.value, '', 'reopened deal drops the ended petition');
      assert.equal(w.__DealCalc.getAmiLimitsByBr()[80]['2br'], null);
      // Lake stays rural resort on the state's word (that is not a petition), so its 130/140% rows still show, estimated.
      const meta = w.__DealCalc.getRentLimitsMetadata();
      assert.equal(meta.ruralResort.basis, 'state');
      assert(!JSON.stringify(meta).includes(LAKE_PET), 'the download names no ended petition');
    } finally { w.close(); }
  });

  await test('denied petitions are never offered, on either side of the cycle end, with or without the box', async () => {
    for (const today of ['2026-12-31', '2027-01-01']) {
      const w = await calculator(today);
      try {
        change(w, 'dc-rent-limit-regime', 'prop123');
        change(w, 'dc-prop123-program', 'equity');
        w.__DealCalc.updateAmiLimitsFromFmr(PITKIN);
        assert(!petitionOpt(w, 'Town of Basalt'), today + ': Basalt (denied) not offered in Pitkin');
        w.__DealCalc.updateAmiLimitsFromFmr('08067');
        assert(!petitionOpt(w, 'La Plata County (regional)'), today + ': La Plata (denied) not offered');
        w.__DealCalc.updateAmiLimitsFromFmr('08069');
        change(w, 'dc-rural-resort-assume', true);
        assert(!petitionOpt(w, 'Town of Estes Park'), today + ': Estes Park (did not meet requirements) not offered, box ticked');
      } finally { w.close(); }
    }
  });

  console.log(`\ndeal-calc-rent-programs: ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})();
