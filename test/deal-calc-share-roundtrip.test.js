'use strict';

// Deal Calculator share link / JSON export round-trip.
//
// Found on main 2026-09-26: the share URL was built from a hand-kept list of
// input ids (SHARE_KEYS) that had stopped growing while the calculator kept
// adding inputs — the county selector, gross SF, the studio split column, the
// ownership resale inputs, the methodology constants. A sender in Mesa County
// in ownership mode saw a max affordable price of $291,723 and a gap of
// $41,610; the recipient opening the link saw every output as "—", because
// the county never arrived and nothing is priced without one.
//
// Held here, on the whole page (every local script the page loads, inline ones
// included, run in page order against the real data files):
//   1. a rental deal and an ownership deal round-trip: every visible output on
//      the recipient's page equals the sender's;
//   2. every form control on the page is either shared or excluded with a
//      reason — a control added to neither is reported, so an input cannot be
//      silently dropped again;
//   3. the JSON export carries the computed outputs, null (never 0) where an
//      output is unavailable, and keeps its inputs shape for importers;
//   4. a unit mix whose tiers exceed Total Units renders no credit figures.

const assert = require('assert');
const { asQuery } = require('./helpers/share-link.cjs');
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

const root = path.join(__dirname, '..');
const PAGE = 'deal-calculator.html';
const ORIGIN = 'http://127.0.0.1/';
const MESA = '08077';

let failures = 0;
async function test(name, fn) {
  try { await fn(); console.log('  ✓ ' + name); }
  catch (e) { failures += 1; console.log('  ✗ ' + name + ' — ' + e.message); }
  // Each page keeps timers running; close them so the next test's pages load
  // at full speed.
  openPages.splice(0).forEach((dom) => dom.window.close());
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(cond, what, ms, errors) {
  const end = Date.now() + (ms || 15000);
  while (Date.now() < end) {
    if (cond()) return;
    await sleep(50);
  }
  throw new Error('timed out waiting for ' + what + (errors && errors.length ? '; page errors: ' + errors.slice(0, 3).join(' | ') : ''));
}

/* ── The whole page, its scripts run in page order ─────────────────────── */

function fileFetch(url) {
  const u = new URL(String(url), ORIGIN + PAGE);
  let body = null;
  if (u.origin + '/' === ORIGIN) {
    try { body = fs.readFileSync(path.join(root, decodeURIComponent(u.pathname)), 'utf8'); } catch (_) { /* 404 */ }
  }
  return Promise.resolve({
    ok: body != null, status: body != null ? 200 : 404,
    json: () => Promise.resolve(JSON.parse(body)), text: () => Promise.resolve(body)
  });
}

const pageSrc = fs.readFileSync(path.join(root, PAGE), 'utf8');
const openPages = [];

async function openPage(search, savedSubject) {
  const vc = new VirtualConsole();
  const errors = [];
  // jsdom's "Not implemented" notices (canvas, scrolling) are not page errors.
  vc.on('jsdomError', (e) => { if (!/^Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(pageSrc, {
    url: ORIGIN + PAGE + (search || ''), runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc
  });
  openPages.push(dom);
  const w = dom.window;
  w.fetch = fileFetch;
  w.COHO_TODAY = '2026-12-30'; // rural resort petitions hold for their 2024-2026 cycle (js/chfa-rent-limits.js)
  w.__DealCalcStartTdc = 20000000; // recorded on the old start (js/deal-calculator.js recordedStartTdc)
  // Every page is a first visit: jsdom shares storage across instances of the
  // same origin, and the recipient of a share link has none of the sender's.
  try { w.localStorage.clear(); w.sessionStorage.clear(); } catch (_) { /* storage unavailable */ }
  if (savedSubject) w.localStorage.setItem('coho.subjectProject.v1', JSON.stringify(savedSubject));
  w.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
  // Classic scripts (head and inline) run as parsed; deferred ones after the
  // parse, in order; then DOMContentLoaded. CDN libraries (PDF export) skipped.
  const deferred = [];
  Array.from(w.document.querySelectorAll('script')).forEach((s) => {
    if (s.type && !/javascript/.test(s.type)) return;
    const src = s.getAttribute('src');
    if (src && /^https?:/.test(src)) return;
    // jsdom has no canvas; Chart.js would throw inside the renderers that
    // draw charts and cut their recalculation short. Without it the page
    // takes its no-chart path, on sender and recipient alike.
    if (src === 'js/vendor/chart.umd.min.js') return;
    const code = src ? fs.readFileSync(path.join(root, src), 'utf8') : s.textContent;
    const run = () => {
      try { w.eval(code + '\n//# sourceURL=' + (src || 'inline')); }
      catch (e) { errors.push((src || 'inline script') + ': ' + e.message); }
    };
    if (src && s.hasAttribute('defer')) deferred.push(run); else run();
  });
  deferred.forEach((run) => run());
  if (w.CohoLazy) w.CohoLazy.timeoutMs = 50; // jsdom fetches no scripts (js/components/lazy-libs.js)
  w.document.dispatchEvent(new w.Event('DOMContentLoaded', { bubbles: true }));
  w.dispatchEvent(new w.Event('load'));
  const d = w.document;
  await waitFor(() => {
    const c = d.getElementById('dc-county-select');
    return c && c.options.length > 60;
  }, 'the county list to load', 20000, errors.concat(['HudFmr loaded=' + (w.HudFmr && w.HudFmr.isLoaded())]));
  // Hydration fires at 350 ms and may wait on async options; let it settle.
  await sleep(search ? 2500 : 600);
  return { w, d, errors };
}

function setField(page, id, value) {
  const el = page.d.getElementById(id);
  assert(el, id + ' does not render');
  if (el.type === 'checkbox' || el.type === 'radio') el.checked = value;
  else el.value = String(value);
  el.dispatchEvent(new page.w.Event('input', { bubbles: true }));
  el.dispatchEvent(new page.w.Event('change', { bubbles: true }));
}
function setSelector(page, selector, value) {
  const el = page.d.querySelector(selector);
  assert(el, selector + ' does not render');
  el.value = value;
  assert.strictEqual(el.value, value, selector + ' has no option ' + value);
  el.dispatchEvent(new page.w.Event('change', { bubbles: true }));
}

// What a reader sees: every rendered output figure, as text. Hidden ones are
// skipped (the other mode's panel), form controls are not outputs.
const OUTPUT_ID = /^(dc-(r|su|own)-|dc-minimum-set-aside-status$|dc-units-sync-warn$|dc-gsf-working$|proFormaMount$)/;
function visibleOutputs(page) {
  const out = {};
  page.d.querySelectorAll('main [id]').forEach((el) => {
    if (!OUTPUT_ID.test(el.id) || /^(INPUT|SELECT|TEXTAREA|OPTION)$/.test(el.tagName)) return;
    if (el.closest('[hidden]')) return;
    out[el.id] = el.textContent.replace(/\s+/g, ' ').trim();
  });
  return out;
}
const isValue = (t) => t && t !== '—' && t !== '-';
// The outputs once the page has stopped re-rendering: two reads 400 ms apart
// that agree. A fixed sleep compared whichever render had landed by then, so a
// slower runner caught the pro forma mid-update on one side of the trip.
async function settledOutputs(page, ms) {
  const end = Date.now() + (ms || 15000);
  let prev = JSON.stringify(visibleOutputs(page));
  for (;;) {
    await sleep(400);
    const next = JSON.stringify(visibleOutputs(page));
    if (next === prev || Date.now() > end) return JSON.parse(next);
    prev = next;
  }
}

function shareSearch(page) {
  // The settings the page builds for Copy share link / Export JSON, as Copy
  // link sends them: in the fragment ("#v=1&..."), which never reaches the
  // server (a full deal in the query drew HTTP 414 on 2026-11-04). The
  // snapshot's url carries the same fragment (Codex delta check D1); the
  // old-link case below opens the query form.
  const snap = page.w.__DealCalcShare.buildSnapshot();
  assert.ok(new URL(snap.url).search === '' && /^#v=1&/.test(new URL(snap.url).hash), 'the deal file url carries the deal in the fragment');
  return new URL(snap.url).hash;
}

async function roundTrip(sender, label, savedSubject) {
  const sent = await settledOutputs(sender);
  const search = shareSearch(sender);
  const recipient = await openPage(search, savedSubject);
  assert.deepStrictEqual(recipient.errors, [], label + ' recipient page raised errors while hydrating');
  const got = await settledOutputs(recipient);
  const diffs = Object.keys(sent).filter((id) => sent[id] !== got[id])
    .map((id) => {
      // Show where the two first differ: a long panel (the pro forma) differs
      // far past any fixed-length prefix.
      const a = sent[id]; const b = String(got[id]);
      let i = 0;
      while (i < a.length && a[i] === b[i]) i++;
      const at = Math.max(0, i - 60);
      return id + ' (from char ' + i + '): sender "' + a.slice(at, i + 120) + '" / recipient "' + b.slice(at, i + 120) + '"';
    });
  assert.deepStrictEqual(diffs, [], label + ' outputs differ after the round trip (' + diffs.length + '):\n      ' +
    diffs.slice(0, 12).join('\n      ') + '\n      URL: ' + search.slice(0, 300));
  return { sent, recipient, search };
}

(async () => {
  console.log('\nDeal Calculator share round-trip');
  console.log('='.repeat(62));

  await test('an ownership deal in Mesa round-trips (the reported defect)', async () => {
    const s = await openPage('');
    setField(s, 'dc-mode-ownership', true);
    setSelector(s, '#dc-county-select', MESA);
    await sleep(300);
    setField(s, 'dc-gross-sf', 64000);
    setField(s, 'dc-sale-target-ami', '100');
    setField(s, 'dc-own-resale-years', 7);
    setField(s, 'dc-own-resale-appreciation', 25000);
    await sleep(200);
    const subsidy = s.d.querySelector('[data-resale-subsidy-type]');
    assert(subsidy, 'the resale convention picker did not render in ownership mode');
    setSelector(s, '[data-resale-subsidy-type]', 'home_development_subsidy');
    await sleep(200);
    const sent = visibleOutputs(s);
    ['dc-own-max-price', 'dc-own-gap-per-unit', 'dc-own-cost-per-sf'].forEach((id) =>
      assert(isValue(sent[id]), 'sender shows no ' + id + ' (' + sent[id] + '); the round trip would compare blanks'));
    const rentalShown = Object.keys(sent).filter((id) => /^dc-r-(basis|credits|equity|rents|mortgage|noi)/.test(id));
    assert.deepStrictEqual(rentalShown, [], 'rental outputs visible in ownership mode');
    const { recipient, search } = await roundTrip(s, 'Ownership');
    assert.strictEqual(recipient.d.getElementById('dc-county-select').value, MESA, 'recipient county is not Mesa');
    assert(recipient.d.getElementById('dc-mode-ownership').checked, 'recipient is not in ownership mode');
    assert.strictEqual(recipient.d.querySelector('[data-resale-subsidy-type]').value, 'home_development_subsidy',
      'recipient resale subsidy type differs');
    // #1874 still holds: an ownership link carries no rental-only input.
    const params = new URLSearchParams(search.replace(/^#v=1&/, ''));
    ['rate-9', 'basis-pct', 'noi', 'dcr', 'equity-price', 'units-60', 'units-60-studio', 'const-rent-burden', 'tr']
      .forEach((k) => assert(!params.has(k), 'ownership share URL carries rental-only ' + k));
    // Release check, 2 Dec 2026: the rental inputs an ownership file leaves out open as on a fresh page, not as
    // field defaults or a legacy manual grid. The perm rate took 6.50% instead of today's rate and the unit mix
    // turned manual, which moved the deferred-fee note's "Remaining" figure on a reopened For-sale deal file.
    assert(!params.has('rate') && !params.has('unit-mix-source'), 'non-vacuous: the ownership link leaves the perm rate and unit-mix source out');
    const val = (p, id) => p.d.getElementById(id).value;
    assert.notStrictEqual(val(s, 'dc-rate'), s.d.getElementById('dc-rate').defaultValue,
      'non-vacuous: the sender\'s perm rate (' + val(s, 'dc-rate') + ') is today\'s, not the field default');
    assert.strictEqual(val(recipient, 'dc-rate'), val(s, 'dc-rate'), 'reopened ownership deal: perm rate ' + val(recipient, 'dc-rate') + ', sender ' + val(s, 'dc-rate'));
    assert.strictEqual(val(recipient, 'dc-unit-mix-source'), val(s, 'dc-unit-mix-source'), 'reopened ownership deal: unit-mix source ' + val(recipient, 'dc-unit-mix-source') + ', sender ' + val(s, 'dc-unit-mix-source'));
    const note = (p) => { const n = p.d.getElementById('dc-deferred-auto-note'); return n.hidden ? '' : n.textContent.replace(/\s+/g, ' ').trim(); };
    assert.strictEqual(note(recipient), note(s), 'reopened ownership deal: deferred-fee note differs');
  });

  await test('a rental deal with a studio split, gross SF, 4% credits and a changed constant round-trips', async () => {
    const s = await openPage('');
    setSelector(s, '#dc-county-select', MESA);
    await sleep(300);
    setField(s, 'dc-rate-4', true);
    setField(s, 'dc-tdc', 18500000);
    setField(s, 'dc-gross-sf', 52000);
    setField(s, 'dc-units-60-studio', 6);
    setField(s, 'dc-units-60-1br', 9);
    setSelector(s, '#dc-rent-limit-regime', 'ami_formula');
    setField(s, 'dc-const-rent-burden', 28);
    setField(s, 'dc-vacancy', 6);
    setField(s, 'dc-gsf-efficiency', 0.83);
    const amount = s.d.querySelector('[data-tranche-id] .dc-tr-amount');
    if (amount) { amount.value = '750000'; amount.dispatchEvent(new s.w.Event('input', { bubbles: true })); }
    await sleep(200);
    const sent = visibleOutputs(s);
    const shown = Object.keys(sent).filter((id) => isValue(sent[id]));
    assert(shown.length >= 25, 'only ' + shown.length + ' rental outputs carry a value; the comparison would be vacuous');
    ['dc-r-credits', 'dc-r-rents', 'dc-r-mortgage', 'dc-su-gap'].forEach((id) =>
      assert(isValue(sent[id]), 'sender shows no ' + id));
    const { recipient } = await roundTrip(s, 'Rental');
    assert.strictEqual(recipient.d.getElementById('dc-units-60-studio').value, '6', 'studio split did not arrive');
    assert(recipient.d.getElementById('dc-rate-4').checked, '4% credit rate did not arrive');
    assert.strictEqual(recipient.d.getElementById('dc-rent-limit-regime').value, 'ami_formula', 'rent-limit regime did not arrive');
    assert(!recipient.d.getElementById('dc-const-rent-burden').disabled, 'formula rent burden remains editable');
  });

  await test('applied allowance URLs and JSON reproduce the sender despite absent or different recipient storage', async () => {
    const saved = (amount) => ({ county_fips: MESA, utility_allowance_basis: {
      method: 'pha', reference: 'Mesa PHA schedule', effective_date: '2026-01-01', resident_paid: ['heat'], bound_county_fips: MESA
    }, unit_mix: ['efficiency', '1BR', '2BR', '3BR', '4BR'].map((bedrooms) => ({ bedrooms, count: 1, utility_allowance: amount, fees: 15 })) });
    const s = await openPage('', saved(150));
    setSelector(s, '#dc-county-select', MESA); await sleep(300);
    const snap = JSON.parse(JSON.stringify(s.w.__DealCalcShare.buildSnapshot()));
    assert.strictEqual(snap.utilityAllowance.applied, true);
    assert.strictEqual(snap.utilityAllowance.perBedroom['2BR'], 150);
    assert.strictEqual(snap.utilityAllowance.countyFips, MESA);
    assert.deepStrictEqual(JSON.parse(new URL(asQuery(snap.url)).searchParams.get('utilityAllowance')), snap.utilityAllowance);
    ['dc-r-rents', 'dc-r-noi-stab', 'dc-su-gap'].forEach((id) => assert(/\$[\d,]+/.test(visibleOutputs(s)[id]), id + ' must be measured'));
    for (const local of [null, saved(300)]) {
      const { recipient } = await roundTrip(s, 'Saved allowance', local);
      assert.strictEqual(recipient.w.localStorage.getItem('coho.subjectProject.v1'), local ? JSON.stringify(local) : null,
        'opening a shared scenario must never write its record to Subject Project');
      const label = recipient.d.getElementById('dc-rent-allowance-status');
      assert.strictEqual(label.dataset.allowanceSource, 'shared');
      assert(label.textContent.includes(snap.utilityAllowance.reference) && label.textContent.includes(snap.utilityAllowance.effectiveDate));
      assert.deepStrictEqual(JSON.parse(JSON.stringify(recipient.w.__DealCalcShare.buildSnapshot().utilityAllowance)), snap.utilityAllowance);
    }
    const gross = await openPage(''); setSelector(gross, '#dc-county-select', MESA); await sleep(300);
    const absent = gross.w.__DealCalcShare.buildSnapshot().utilityAllowance;
    assert.strictEqual(absent.applied, false);
    const { recipient } = await roundTrip(gross, 'Shared gross upper bound', saved(300));
    assert.strictEqual(recipient.d.getElementById('dc-rent-allowance-status').dataset.unavailableReason, absent.reason);
    assert(recipient.d.getElementById('dc-rent-allowance-status').textContent.includes(s.w.ChfaRentLimits.unavailableMessage(absent.reason)));
    const old = new URL(asQuery(snap.url)); old.searchParams.delete('utilityAllowance');
    const oldRecipient = await openPage(old.search, saved(300));
    const localPage = await openPage('', saved(300)); setSelector(localPage, '#dc-county-select', MESA); await sleep(300);
    assert.deepStrictEqual(visibleOutputs(oldRecipient), visibleOutputs(localPage), 'older links must retain normal local lookup');
    assert.notStrictEqual(visibleOutputs(oldRecipient)['dc-r-rents'], visibleOutputs(s)['dc-r-rents'], 'the local fixture must differ from the sender');
    assert.strictEqual(oldRecipient.d.getElementById('dc-rent-allowance-status').dataset.allowanceSource, 'local');
  });

  await test('a mixed-income schedule survives full-page hydration and delayed county/table loads', async () => {
    const limits = require('../js/chfa-rent-limits.js');
    const chfa = require('../data/chfa-income-rent-limits-2026.json');
    const restricted = (tier, count) => ({ ami_tier: tier, bedrooms: '2BR', count,
      proposed_gross_rent: limits.maxGrossRent(chfa, MESA, tier, '2BR').grossRent - 20, utility_allowance: 150, fees: 5 });
    const subject = { county_fips: MESA, total_units: 10, vacancy_rate: 0.03,
      utility_allowance_basis: { method: 'pha', reference: 'County PHA schedule', effective_date: '2026-01-01', resident_paid: ['heat'], bound_county_fips: MESA },
      unit_mix: [restricted(60, 6), restricted(90, 1), restricted(110, 1),
        { ami_tier: 'market', bedrooms: '2BR', count: 2, market_rent: limits.maxGrossRent(chfa, MESA, 100, '2BR').grossRent,
          market_rent_source: 'Comparable property survey' }] };
    const sender = await openPage('', subject);
    setSelector(sender, '#dc-county-select', MESA); await sleep(300);
    const result = limits.rentSchedule(subject, { chfaTable: chfa });
    assert.strictEqual(sender.d.getElementById('dc-r-rents').textContent, '$' + result.totals.annualScheduledRent.toLocaleString('en-US'));
    const { recipient } = await roundTrip(sender, 'Market Analysis schedule');
    assert.strictEqual(recipient.w.localStorage.getItem('coho.subjectProject.v1'), null);
    assert.deepStrictEqual(JSON.parse(JSON.stringify(recipient.w.__DealCalcShare.buildSnapshot().rentSchedule)),
      JSON.parse(JSON.stringify(sender.w.__DealCalcShare.buildSnapshot().rentSchedule)));
  });

  await test('every form control on the page is shared or excluded with a reason', async () => {
    const p = await openPage('');
    const audit = JSON.parse(JSON.stringify(p.w.__DealCalcShare.auditInputs()));
    assert.deepStrictEqual(audit.unaccounted, [], 'controls neither shared nor excluded: ' + audit.unaccounted.join(', '));
    assert(audit.shared.length >= 100, 'only ' + audit.shared.length + ' shared inputs; the scan is not reading the page');
    ['dc-county-select', 'dc-gross-sf', 'dc-units-60-studio', 'dc-own-resale-years', 'dc-const-rent-burden',
      'dc-gsf-standard', 'dc-mode-rental', 'dc-rate-9', 'pf-rent-growth'].forEach((id) =>
      assert(audit.shared.includes(id), id + ' is not shared'));
    assert(!audit.shared.includes('dc-mode-ownership') && !audit.shared.includes('dc-rate-4'),
      'a radio group is carried by more than one key');
    audit.excluded.forEach((e) => assert(e.reason && e.reason.length > 10, 'exclusion without a reason: ' + e.control));
  });

  await test('the guard reports a control added to neither list, and shares a new dc- input', async () => {
    const p = await openPage('');
    const mount = p.d.getElementById('dealCalcMount');
    const stray = p.d.createElement('input');
    stray.id = 'new-unlisted-input';
    mount.appendChild(stray);
    const audit = JSON.parse(JSON.stringify(p.w.__DealCalcShare.auditInputs()));
    assert(p.d.getElementById('new-unlisted-input'), 'sabotage did not apply: the stray input is not on the page');
    assert.deepStrictEqual(audit.unaccounted, ['new-unlisted-input'], 'the guard missed a control in neither list: ' + JSON.stringify(audit.unaccounted));
    stray.remove();

    const added = p.d.createElement('input');
    added.id = 'dc-new-assumption';
    added.value = '42';
    mount.appendChild(added);
    assert(p.w.__DealCalcShare.shareKeys().includes('dc-new-assumption'), 'a new dc- input is not shared');
    assert.strictEqual(new URLSearchParams(shareSearch(p)).get('new-assumption'), '42', 'a new dc- input is missing from the URL');
  });

  await test('the JSON export carries outputs, null where unavailable, and keeps its inputs shape', async () => {
    // No county: nothing is priced, so rent-driven outputs are unavailable.
    const p = await openPage('');
    const snap = p.w.__DealCalcShare.buildSnapshot();
    assert.strictEqual(snap.dealMode, 'rental');
    assert(snap.inputs && typeof snap.inputs.tdc === 'string' && Array.isArray(snap.tranches), 'inputs/tranches shape changed');
    assert(snap.outputs && typeof snap.outputs === 'object', 'the export has no outputs key');
    assert.strictEqual(snap.outputs.annualRents.value, null, 'no county, but annualRents is ' + JSON.stringify(snap.outputs.annualRents));
    assert.strictEqual(snap.outputs.firstMortgage.value, null, 'no county, but firstMortgage is ' + JSON.stringify(snap.outputs.firstMortgage));
    Object.keys(snap.outputs).forEach((k) => {
      const v = snap.outputs[k].value;
      assert(v === null || (typeof v === 'number' && Number.isFinite(v)), k + ' is ' + JSON.stringify(v) + ', neither a value nor null');
      assert(!(v === 0 && /rents|mortgage/i.test(k)), k + ' reports $0 for an unmeasured value');
    });
    assert.strictEqual(snap.outputs.eligibleBasis.display, p.d.getElementById('dc-r-basis').textContent,
      'eligibleBasis is not what the page shows');

    p.w.document.getElementById('dc-mode-ownership').checked = true;
    p.w.document.getElementById('dc-mode-ownership').dispatchEvent(new p.w.Event('change', { bubbles: true }));
    setSelector(p, '#dc-county-select', MESA);
    await sleep(300);
    const own = p.w.__DealCalcShare.buildSnapshot();
    assert.strictEqual(own.dealMode, 'ownership');
    assert.deepStrictEqual(Object.keys(own.outputs).sort(),
      ['costPerGrossSf', 'costPerUnit', 'maxAffordablePrice', 'subsidyGapPerUnit', 'totalOwnershipGap'],
      'ownership outputs carry a rental figure or miss an ownership one');
    assert.strictEqual(own.outputs.maxAffordablePrice.display, p.d.getElementById('dc-own-max-price').textContent.trim());
    assert(isValue(own.outputs.maxAffordablePrice.display), 'Mesa ownership max price unavailable: ' + own.outputs.maxAffordablePrice);
    assert.strictEqual(own.outputs.costPerGrossSf.value, null, 'no gross SF entered, but costPerGrossSf is ' + own.outputs.costPerGrossSf);
  });

  await test('tier units exceeding Total Units render no basis, credits, equity or set-aside verdict', async () => {
    const p = await openPage('');
    setSelector(p, '#dc-county-select', MESA);
    await sleep(300);
    assert(isValue(p.d.getElementById('dc-r-equity').textContent), 'no equity before the sabotage; the check would be vacuous');
    setField(p, 'dc-units', 20);   // default tiers hold 60 units
    const warn = p.d.getElementById('dc-units-sync-warn');
    assert(!warn.hidden && /exceed Total Units/.test(warn.textContent), 'the hard error did not show');
    ['dc-r-basis', 'dc-r-credits', 'dc-r-equity', 'dc-r-rents'].forEach((id) =>
      // No figure: a bare dash, or "Unavailable — <reason>" where the basis panel names the reason (#2160).
      assert.match(p.d.getElementById(id).textContent.trim(), /^(—|Unavailable — \D+)$/, id + ' still renders ' + p.d.getElementById(id).textContent));
    assert(p.d.getElementById('dc-su-gap').textContent.includes(p.w.__DealCalc.getResult().unavailable.gap), 'invalid mix gap carries the engine reason');
    const msa = p.d.getElementById('dc-minimum-set-aside-status').textContent;
    assert(!/Qualifies/.test(msa) && !/60 of 20/.test(msa), 'set-aside still evaluated: ' + msa);
    const snap = p.w.__DealCalcShare.buildSnapshot();
    assert.strictEqual(snap.outputs.creditEquity.value, null, 'JSON export creditEquity is ' + snap.outputs.creditEquity);
    setField(p, 'dc-units', 60);
    assert(isValue(p.d.getElementById('dc-r-equity').textContent), 'equity did not return once the mix was fixed');
  });

  await test('a Prop 123 program and rural resort petition round-trip and price the same rents', async () => {
    const s = await openPage('');
    setSelector(s, '#dc-county-select', '08117');
    setSelector(s, '#dc-rent-limit-regime', 'prop123');
    await waitFor(() => s.d.getElementById('dc-prop123-program').options.length > 1, 'the Prop 123 programs to load', 10000, s.errors);
    setSelector(s, '#dc-prop123-program', 'land_banking');
    setSelector(s, '#dc-prop123-petition', 'Summit County');
    await sleep(300);
    const sent = visibleOutputs(s);
    assert(isValue(sent['dc-r-rents']), 'sender shows no rent roll (' + sent['dc-r-rents'] + ')');
    const { recipient } = await roundTrip(s, 'Prop 123');
    assert.strictEqual(recipient.d.getElementById('dc-prop123-program').value, 'land_banking');
    assert.strictEqual(recipient.d.getElementById('dc-prop123-petition').value, 'Summit County');
  });

  if (failures) {
    console.log('\n' + failures + ' failed');
    process.exit(1);
  }
  console.log('\nAll Deal Calculator share round-trip checks passed');
  process.exit(0);
})();
