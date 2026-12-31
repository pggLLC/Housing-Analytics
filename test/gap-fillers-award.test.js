#!/usr/bin/env node
'use strict';
// "Enter the ones that fit" never records a CHFA award (Codex, 30 Dec 2026; paul's card "Build the fix"). Runs the whole
// full calculator page and presses the button:
//   - it fills the state credit path and yearly amount and opens the state credit section;
//   - it sets the $0.72 starting price only when no price is typed, and keeps a typed one;
//   - "CHFA has awarded this state credit" stays unticked, so the state credit is not in the funding gap;
//   - "Gap if these come through" still counts it, named "entered, not yet awarded", and the box does not offer it again;
//   - the pilot award enters as a Pending gap funding row, as before;
//   - ticking "CHFA has awarded" by hand then counts it: the funding gap drops to the if-awarded figure;
//   - a state credit the pilot award leaves no need for is not offered, and the tap leaves it out;
//   - after the tap the PDF summary and the CSV show "Gap if these come through", alone and with a pending grant or loan.
// Uses a neutral invented deal in Pueblo County (08101), never a real project's figures.
const assert = require('node:assert/strict');
const { openPage, setField, sleep, close } = require('./helpers/deal-calculator-page.cjs');
const { createJsPdfMock } = require('./helpers/jspdf-mock.cjs');

let pass = 0, fail = 0;
async function check(name, fn) {
  try { await fn(); pass++; console.log('ok - ' + name); }
  catch (e) { fail++; console.log('not ok - ' + name + '\n  ' + String(e && e.stack || e).split('\n').slice(0, 4).join('\n  ')); }
}
const money = s => Number(String(s).replace(/[^0-9.-]/g, ''));

async function pdfText(p) {
  const mock = createJsPdfMock({ wrapText: false });
  p.w.html2canvas = async () => ({ width: 600, height: 1600, toDataURL: () => 'fixture image' });
  p.w.jspdf = { jsPDF: mock.jsPDF };
  p.w.print = () => {};
  await p.w.__DealCalcShare.exportPdf();
  mock.assertSupported();
  assert(mock.saved, 'report PDF saved');
  return mock.text.join('\n');
}
// The page starts the first mortgage rate from the latest FRED 10-year Treasury plus the spread, so the example deal's gap
// moved with each data update (#3584: 5.07% left no gap once the state credit was awarded). Pin the rate the test was
// written against so its checks test the gap fillers, not the day's Treasury.
const PINNED_RATE = '7.22';
function pinRate(page) { setField(page, 'dc-rate', PINNED_RATE); }
async function pressEnter(p) {
  const btn = p.d.getElementById('dc-fill-enter');
  assert(btn && !btn.hidden, 'button shown');
  btn.dispatchEvent(new p.w.MouseEvent('click', { bubbles: true }));
  await sleep(1500);
}

(async () => {
  // 1. No price typed: the tap sets the starting price and leaves the award unticked.
  const p = await openPage('', null);
  setField(p, 'dc-county-select', '08101');
  await sleep(2500);
  pinRate(p);
  await sleep(1500);
  const before = p.w.__DealCalc.getResult();
  const offer = p.w.__DealCalc.getGapFillers ? p.w.__DealCalc.getGapFillers() : null;
  await check('the example deal has a gap and the box offers the state credit', () => {
    assert(before && before.fundingGap > 0, 'gap ' + (before && before.fundingGap));
    const st = offer && offer.rows.find(r => r.key === 'state');
    assert(st && st.fit === 'yes' && st.annualCredit > 0, 'state credit fits: ' + JSON.stringify(st));
    assert(!p.d.getElementById('dc-state-awarded').checked, 'starts unticked');
  });
  const want = offer.rows.find(r => r.key === 'state');
  await pressEnter(p);
  const afterTap = p.w.__DealCalc.getResult();

  await check('the tap fills the path, the amount and the starting price', () => {
    assert.equal(p.d.getElementById('dc-state-path').value, 'with_9pct');
    assert.equal(Number(p.d.getElementById('dc-state-annual').value), want.annualCredit);
    assert.equal(Number(p.d.getElementById('dc-state-price').value), 0.72);
    assert(p.d.getElementById('dc-state-credit-wrap').open, 'section opened');
  });
  await check('the tap leaves "CHFA has awarded" unticked, and the gap stays known without the state credit', () => {
    assert.equal(p.d.getElementById('dc-state-awarded').checked, false);
    assert(Number.isFinite(afterTap.fundingGap) && afterTap.fundingGap > 0, 'gap known: ' + afterTap.fundingGap);
    assert.equal(afterTap.stateEquity, 0, 'the state credit counts $0');
    assert.equal(afterTap.costBasis.stateCredit.pending, true);
    assert(/not yet awarded/.test(afterTap.costBasis.stateCredit.pendingNote));
  });
  await check('the pilot award enters as a Pending gap funding row', () => {
    const rows = p.w.DealCalcSoftTranches().filter(t => Number(t.amount) > 0);
    const pilot = rows.filter(t => t.program === 'doh_hdg' || t.program === 'prop123');
    assert(pilot.length >= 1, 'pilot row entered: ' + JSON.stringify(rows.map(t => t.program)));
    pilot.forEach(t => assert.equal(t.status || 'pending', 'pending'));
  });
  let ifAwarded;
  await check('the box no longer offers the state credit; it reads entered, not yet awarded', () => {
    const g = p.w.__DealCalc.getGapFillers();
    const st = g.rows.find(r => r.key === 'state');
    assert.equal(st.fit, 'have');
    assert(/not yet awarded/.test(st.text), st.text);
    assert.equal(st.fitLabel, 'Entered');
    assert(!g.rows.some(r => r.fit === 'yes' && r.key === 'state'), 'not offered');
    const btn = p.d.getElementById('dc-fill-enter');
    assert(btn.hidden || !/state/i.test(btn.textContent), 'button no longer offers it');
  });
  await check('"Gap if these come through" counts it, marked entered, not yet awarded', () => {
    const row = p.d.getElementById('dc-su-gap-ifawarded-row');
    assert(row, 'row shown');
    const note = p.d.getElementById('dc-su-gap-ifawarded-note').textContent;
    assert(/state credit \(entered, not yet awarded\)/.test(note), note);
    assert(/Not counted in the gap above/.test(note));
    ifAwarded = money(p.d.getElementById('dc-su-gap-ifawarded').textContent);
    assert(ifAwarded < afterTap.fundingGap - 1000, 'if-awarded ' + ifAwarded + ' below gap ' + afterTap.fundingGap);
  });

  // 2. Ticking by hand counts it.
  const aw = p.d.getElementById('dc-state-awarded');
  aw.checked = true; aw.dispatchEvent(new p.w.Event('change', { bubbles: true }));
  await sleep(1500);
  const ticked = p.w.__DealCalc.getResult();
  await check('ticking "CHFA has awarded" by hand counts it in the funding gap', () => {
    assert(ticked.fundingGap < afterTap.fundingGap - 1000, 'gap ' + afterTap.fundingGap + ' -> ' + ticked.fundingGap);
    assert(Math.abs(Math.max(ticked.fundingGap, 0) - ifAwarded) <= 1, 'gap now = the if-awarded figure ' + ifAwarded + ' vs ' + ticked.fundingGap);
    const g = p.w.__DealCalc.getGapFillers();
    if (Math.max(ticked.fundingGap, 0) === 0) {
      // Nothing is left to fill: the calculator hides the gap fillers on purpose (renderGapFillers needs a gap).
      assert.equal(g, null, 'no gap fillers with no gap');
      assert.equal(p.d.getElementById('dc-fill-panel').hidden, true, 'the panel is hidden');
    } else {
      const st = g && g.rows.find(r => r.key === 'state');
      assert(st && st.fit === 'have' && !/not yet awarded/.test(st.text), 'reads entered: ' + (st && st.text));
    }
  });
  close(p);

  // 3. A typed price is kept.
  const q = await openPage('', null);
  setField(q, 'dc-county-select', '08101');
  await sleep(2500);
  pinRate(q);
  await sleep(1500);
  setField(q, 'dc-state-price', '0.81');
  await sleep(1500);
  await pressEnter(q);
  await check('a typed state credit price is kept, and the award stays unticked', () => {
    assert.equal(Number(q.d.getElementById('dc-state-price').value), 0.81);
    assert.equal(q.d.getElementById('dc-state-awarded').checked, false);
  });
  close(q);

  // 4. The downloads after the tap show what the page shows (paul's card, 31 Dec 2026): the deal report's summary has
  //    "Gap if these come through (not counted)" beside the funding gap and names the state credit entered, not yet
  //    awarded; the CSV and the appendix say the figure counts it. With a pending grant or loan as well.
  const PENDING = { program: 'other', amount: 200000, rate: 0, term: 0, maturity: 0, ioYears: 0, loanType: 'amortizing', cashflowPayPct: 100, priority: 7, fundSource: 'nonfederal', status: 'pending' };
  for (const extra of [null, Object.assign({}, PENDING, { mode: 'grant' }), Object.assign({}, PENDING, { mode: 'loan', rate: 3, term: 30, maturity: 30 })]) {
    const name = extra ? 'with a pending $200,000 ' + extra.mode : 'state credit only';
    const d = await openPage('', null);
    setField(d, 'dc-county-select', '08101');
    await sleep(2500);
    pinRate(d);
    await sleep(1500);
    if (extra) { d.w.DealCalcAddTranche(Object.assign({}, extra)); d.d.getElementById('dc-state-price').dispatchEvent(new d.w.Event('input', { bubbles: true })); await sleep(1500); }
    await pressEnter(d);
    await check('after the tap, ' + name + ': the PDF summary and the CSV show "Gap if these come through"', async () => {
      // Every expectation comes from the page and the snapshot (AGENTS.md: guards assert agreement, not wording).
      const shown = d.d.getElementById('dc-su-gap-ifawarded').textContent.trim();
      assert(/^\$[0-9,]+$/.test(shown), 'page row ' + shown);
      const rowEl = d.d.getElementById('dc-su-gap-ifawarded-row');
      const pageLabel = rowEl.querySelector('td').childNodes[0].textContent.trim();
      const pageNote = d.d.getElementById('dc-su-gap-ifawarded-note').textContent;
      const snap = d.w.__DealCalcShare.buildSnapshot(), ss = snap.suggestedSources;
      assert.equal(ss.statePending, true);
      const names = Array.from(ss.ifAwardedNames || []);
      assert(names.length >= 1, 'the export names what the figure counts');
      names.forEach(n => assert(pageNote.includes(n), 'the page row names ' + n));
      const stateName = names.find(n => /state credit/i.test(n));
      assert(stateName, 'the pending state credit is one of them: ' + names.join(' / '));
      const pendingWords = (stateName.match(/\(([^)]+)\)/) || [])[1].split(/,\s*/).pop(); // the page's own words for "pending"
      const lines = await pdfText(d), flat = lines.replace(/\s+/g, ' ');
      const at = flat.indexOf('The deal at a glance'), glance = flat.slice(at, at + 2500);
      assert(at >= 0, 'summary section');
      const labelLine = lines.split('\n').find(l => l.trim().startsWith(pageLabel)) || '';
      assert(labelLine, 'summary row with the page label ' + pageLabel);
      assert(/not counted/i.test(labelLine), 'the summary row says not counted: ' + labelLine);
      assert(glance.includes(shown), 'summary figure ' + shown + ' as on the page');
      names.forEach(n => assert(glance.includes(n.replace(/\u2019/g, "'")) || glance.includes(n), 'the summary names ' + n));
      const appendix = lines.split('\n').filter(l => l.startsWith(pageLabel + ' (')).sort((x, y) => y.length - x.length)[0] || ''; // the appendix sentence, not the summary label
      assert(appendix.includes(pendingWords) && /not counted|none of them is counted/i.test(appendix), 'appendix line counts the pending state credit and says not counted: ' + appendix);
      const csv = d.w.__DealCalcShare.buildCsv(snap);
      const row = csv.split('\r\n').find(l => /^"suggested\.gapWithFits"/.test(l)) || '';
      const cells = row.split('","');
      assert(Number.isFinite(Number(cells[1])) && Math.abs(Math.max(Number(cells[1]), 0) - Number(shown.replace(/[^0-9]/g, ''))) <= 1, 'CSV figure as on the page: ' + row);
      assert(cells[2].startsWith(pageLabel) && cells[2].includes(pendingWords) && /not counted/i.test(cells[2]), 'CSV label: ' + row);
      if (extra) assert(/200,000/.test(glance) || /200,000/.test(flat), 'the pending ' + extra.mode + ' is in the report');
    });
    close(d);
  }

  // 5. When the pilot award alone covers what is left, the state credit is not offered and the tap leaves it out.
  const n = await openPage('', null);
  setField(n, 'dc-county-select', '08101');
  await sleep(2500);
  pinRate(n);
  await sleep(1500);
  const g0 = n.w.__DealCalc.getResult().fundingGap;
  // An invented local grant that leaves $1,000,000 of gap, less than the pilot award.
  n.w.DealCalcAddTranche({ program: 'other', amount: Math.round(g0 - 1000000), mode: 'grant', rate: 0, term: 0, maturity: 0, ioYears: 0,
    loanType: 'amortizing', cashflowPayPct: 100, priority: 7, fundSource: 'nonfederal' });
  n.d.getElementById('dc-state-price').dispatchEvent(new n.w.Event('input', { bubbles: true }));
  await sleep(1500);
  await check('a state credit the pilot award leaves no need for is not offered, and the tap does not enter it', async () => {
    const g = n.w.__DealCalc.getGapFillers();
    const st = g.rows.find(r => r.key === 'state'), pilot = g.rows.find(r => r.fit === 'yes');
    assert(n.w.__DealCalc.getResult().fundingGap > 0, 'non-vacuous: a gap is left');
    assert(pilot && pilot.key !== 'state', 'the pilot award still fits: ' + JSON.stringify(pilot));
    assert.notEqual(st.fit, 'yes', 'state credit not offered: ' + st.fit);
    assert(/QAP 3\.M\.1/.test(st.text), st.text);
    await pressEnter(n);
    assert(!(Number(n.d.getElementById('dc-state-annual').value) > 0), 'no state credit entered');
    assert.equal(n.d.getElementById('dc-state-awarded').checked, false);
  });
  close(n);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
