#!/usr/bin/env node
'use strict';
// The downloads carry the gap-filler box's suggestions, each marked not counted (paul 28 Dec 2026, "build the gap
// fillers": the quick estimate, the full calculator, the downloads and the member workbooks share one rule).
//   - the deal file (JSON) has suggestedSources: the rows the box shows, counted: false;
//   - the CSV has a suggested.note row ("not counted") and one suggested.<source> row each, ending "Not counted.";
//   - the PDF (the deal report and the page-picture fallback) names the sources that fit and lists them all in a
//     section headed "Usual gap fillers (suggested, not counted)";
//   - none of it changes a figure: the outputs and the funding gap are the same with the box shown or not;
//   - a deal with no gap, or a market-rate rent setting, writes none of it.
// Uses a neutral invented deal in Pueblo County (08101), never a real project's figures.
const assert = require('node:assert/strict');
const { openPage, setField, sleep, close } = require('./helpers/deal-calculator-page.cjs');
const { createJsPdfMock } = require('./helpers/jspdf-mock.cjs');

let pass = 0, fail = 0;
async function check(name, fn) {
  try { await fn(); pass++; console.log('ok - ' + name); }
  catch (e) { fail++; console.log('not ok - ' + name + '\n  ' + String(e && e.stack || e).split('\n').slice(0, 4).join('\n  ')); }
}
async function pdfText(p, picture) {
  const mock = createJsPdfMock({ wrapText: false });
  p.w.html2canvas = async () => ({ width: 600, height: 1600, toDataURL: () => 'fixture image' });
  p.w.jspdf = { jsPDF: mock.jsPDF };
  let prints = 0; p.w.print = () => { prints++; };
  const report = p.w.DealReportPdf;
  if (picture) p.w.DealReportPdf = undefined;
  try { await p.w.__DealCalcShare.exportPdf(); } finally { p.w.DealReportPdf = report; }
  mock.assertSupported();
  assert(mock.saved, (picture ? 'picture' : 'report') + ' PDF saved');
  assert.equal(prints, 0);
  return mock.text.join('\n');
}

(async () => {
  const p = await openPage('', null);
  setField(p, 'dc-county-select', '08101');
  await sleep(2500);
  const panel = p.d.getElementById('dc-fill-panel');
  const result = p.w.__DealCalc.getResult();

  await check('the example deal has a gap and the box is shown', () => {
    assert(result && result.fundingGap > 0, 'gap ' + (result && result.fundingGap));
    assert(panel && !panel.hidden, 'panel shown');
  });

  const snap = p.w.__DealCalcShare.buildSnapshot();
  await check('the deal file carries the suggestions, counted: false', () => {
    const ss = snap.suggestedSources;
    assert(ss && ss.counted === false, 'counted false');
    assert(/not counted/i.test(ss.note));
    assert(ss.rows.length >= 3, 'rows ' + ss.rows.length);
    const shown = Array.from(p.d.querySelectorAll('#dc-fill-list li')).map(li => li.textContent);
    assert.equal(ss.rows.length, shown.length, 'one row per line the box shows');
    ss.rows.forEach((r, i) => {
      assert(shown[i].startsWith(r.fitLabel + '. ' + r.source + ':'), 'row ' + i + ' matches the box: ' + shown[i].slice(0, 60));
      assert(shown[i].includes(r.text), 'row ' + i + ' text as shown');
    });
    const state = ss.rows.find(r => r.key === 'state');
    assert(state && state.annualCredit > 0 && state.amount === null, 'state credit as a yearly amount');
    assert(/3\.M\.1/.test(ss.rules) && /3\.B\.9/.test(ss.rules), 'rules named');
  });

  await check('the CSV says not counted on every suggested row', () => {
    const csv = p.w.__DealCalcShare.buildCsv(snap);
    const rows = csv.trim().split('\r\n').filter(l => /^"suggested\./.test(l));
    assert(rows.length >= snap.suggestedSources.rows.length + 1, 'rows ' + rows.length);
    assert(/^"suggested\.note","not counted"/.test(rows[0]), rows[0]);
    snap.suggestedSources.rows.forEach(r => {
      const line = rows.find(l => l.startsWith('"suggested.' + r.key + '"'));
      assert(line && /Not counted\."/.test(line), 'suggested.' + r.key + ' ends Not counted.');
    });
  });

  await check('the funding gap and outputs are the same as without the suggestions', () => {
    const csv = p.w.__DealCalcShare.buildCsv(snap);
    const bare = Object.assign({}, snap, { suggestedSources: null });
    const csv0 = p.w.__DealCalcShare.buildCsv(bare);
    assert.equal(csv.split('\r\n').filter(l => !/^"suggested\./.test(l)).join('\r\n'), csv0, 'only suggested rows added');
    assert.equal(snap.outputs.fundingGap.value, result.fundingGap);
  });

  for (const picture of [false, true]) {
    await check((picture ? 'page-picture' : 'deal report') + ' PDF lists them, not counted', async () => {
      const text = (await pdfText(p, picture)).replace(/\s+/g, ' ');
      assert(/Usual gap fillers \(suggested, not counted\)/.test(text), 'section heading');
      snap.suggestedSources.rows.forEach(r => assert(text.includes(r.source), 'names ' + r.source));
      if (!picture) assert(/Usual gap fillers that fit this deal, not counted in these figures/.test(text), 'one line by the gap');
    });
  }

  await check('a market-rate rent setting writes no suggestions', async () => {
    const reg = p.d.getElementById('dc-rent-limit-regime');
    assert(reg, 'rent setting control');
    const old = reg.value;
    const opt = Array.from(reg.options || []).find(o => /market/i.test(o.value));
    assert(opt, 'a market-rate option');
    setField(p, reg.id, opt.value); await sleep(1200);
    const s2 = p.w.__DealCalcShare.buildSnapshot();
    assert.equal(s2.suggestedSources, null);
    assert(!/"suggested\./.test(p.w.__DealCalcShare.buildCsv(s2)));
    setField(p, reg.id, old); await sleep(1200);
    assert(p.w.__DealCalcShare.buildSnapshot().suggestedSources, 'back with tax credit rents');
  });

  await check('no page errors', () => assert.deepEqual(p.errors, []));
  close();
  console.log('# pass ' + pass + '\n# fail ' + fail);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
