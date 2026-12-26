// The Scenario Builder's low and high migration presets come from the record
// (paul 26 Dec 2026, "do the plan", step 4). This re-derives that record from
// SDO's county components of change and checks the presets and the line pages
// show beside them.
//
// Record: for each Colorado county of 20,000+ people at launch (Broomfield and
// its parent counties combined, since Broomfield split off in 2001), launched
// each year 1980-2015, net migration over the next ten years divided by net
// migration over the ten years up to launch, where that was positive.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const csv = fs.readFileSync(new URL('../data/hna/source/dola_components_county.csv', import.meta.url), 'utf8').split(/\r?\n/).slice(1);
const head = csv[0].split(',');
const col = (k) => head.indexOf(k);
const est = new Map(), mig = new Map();
const put = (m, f, y, v) => { if (!m.has(f)) m.set(f, new Map()); m.get(f).set(y, (m.get(f).get(y) || 0) + v); };
const BROOMFIELD = new Set([1, 13, 14, 59, 123]);
for (const line of csv.slice(1)) {
  const r = line.split(',');
  if (r[col('datatype')] !== 'Estimate') continue;
  let f = Number(r[col('countyfips')]);
  if (f === 0) continue;
  if (BROOMFIELD.has(f)) f = 999;
  const y = Number(r[col('year')]);
  put(est, f, y, Number(r[col('estimate')]));
  put(mig, f, y, Number(r[col('netmig')] || 0));
}
const ratios = [];
for (let L = 1980; L <= 2015; L++) {
  for (const [f, s] of mig) {
    let ok = true; for (let y = L - 9; y <= L + 10; y++) if (!s.has(y)) ok = false;
    if (!ok || !(est.get(f).get(L) >= 20000)) continue;
    let before = 0, after = 0;
    for (let y = L - 9; y <= L; y++) before += s.get(y);
    for (let y = L + 1; y <= L + 10; y++) after += s.get(y);
    if (before > 0) ratios.push(after / before);
  }
}
ratios.sort((a, b) => a - b);
const n = ratios.length, q = (p) => ratios[Math.floor(p * n)];
const outside = ratios.filter((x) => x < 0.5 || x > 1.5).length / n;

const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(new URL('../js/projections/scenario-presets.js', import.meta.url), 'utf8'), ctx);
const P = ctx.window.ScenarioPresets;
assert.equal(P.record.spans, n, 'spans in the record');
assert.deepEqual(Array.from(P.record.middle_half), [Math.round(q(0.25) * 100) / 100, Math.round(q(0.75) * 100) / 100], 'middle half of the record');
assert.equal(P.record.outside_half_to_one_and_a_half, Math.round(outside * 10) / 10, 'share outside 0.5-1.5x');
assert.match(P.record.line, new RegExp((Math.round(outside * 10)) + ' times in 10'), 'the line says the share');
assert.match(P.record.line, /its pace over the ten years before/, 'the line names what it compares with (Codex P1 on #3492): the decade before, not a forecast');
assert.ok(!/the forecast/.test(P.record.line), 'the record is not a forecast error');
assert.equal(P.byKey.low_growth.params.migration_pct, Math.round(q(0.25) * 10) * 10, 'low preset is the low end of the middle half, rounded');
assert.equal(P.byKey.high_growth.params.migration_pct, Math.round(q(0.75) * 10) * 10, 'high preset is the high end of the middle half, rounded');
assert.ok(n > 500, 'non-vacuous: ' + n + ' spans');
console.log('migration-record: PASS (' + n + ' spans; middle half ' + q(0.25).toFixed(2) + '-' + q(0.75).toFixed(2) + 'x; outside 0.5-1.5x ' + Math.round(outside * 100) + '%)');
