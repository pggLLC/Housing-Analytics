'use strict';
// Two gaps (issue #2163 item 3; paul, 30 Nov 2026), applied after every earlier correction. No earlier
// figure changes. Scenario B enters a $1,000,000 source with no status, which counts as pending, so a row
// "Gap with committed money only" is added under the gap. Scenario A has no pending source and no row.
// The note's wording is not frozen here (AGENTS.md copy guards): mask() swaps the note for a token on both
// sides, and noteFacts() checks what the note must say against the engine result.
const TOKEN = '<committed-gap note>';
function mask(figures) {
  const note = figures['dc-su-gap-committed-note'];
  if (!note) return figures;
  const out = {};
  for (const [k, v] of Object.entries(figures)) out[k] = typeof v === 'string' ? v.split(note).join(TOKEN) : v;
  return out;
}
function expectedFigures(scenario, figures) {
  if (scenario !== 'B') return figures;
  const out = { ...figures };
  const row = 'Gap with committed money only' + TOKEN + '$0—';
  out['dc-su-gap-committed'] = '$0';
  out['dc-su-gap-committed-note'] = TOKEN;
  out['dc-su-gap-committed-pct'] = '—';
  out['dc-su-gap-committed-row'] = row;
  const at = '\n            \n            \n              USES';
  if (out['dc-su-table'] && out['dc-su-table'].includes(at)) out['dc-su-table'] = out['dc-su-table'].replace(at, '\n            ' + row + '\n            \n              USES');
  return out;
}
// What the note must say, from the engine result: how many sources and dollars it leaves out, and when the gap
// does not move, the offset the engine reports (credit equity and/or deferred fee rise), in dollars.
function noteFacts(note, gc, money) {
  const total = gc.pending.reduce((a, p) => a + p.amount, 0);
  const need = [gc.pending.length + ' pending source', money(total)];
  if (Math.abs(gc.gap - gc.mainGap) < 1) {
    if (gc.equityRise >= 1) need.push(money(gc.equityRise));
    if (gc.deferredFeeRise >= 1) need.push(money(gc.deferredFeeRise));
  }
  // Each figure must appear as many times as it is needed (the offset can equal the amount left out).
  const want = {};
  need.forEach(f => { want[f] = (want[f] || 0) + 1; });
  return Object.keys(want).filter(f => note.split(f).length - 1 < want[f]).map(f => f + ' x' + want[f]);
}
module.exports = expectedFigures;
module.exports.mask = mask;
module.exports.noteFacts = noteFacts;
