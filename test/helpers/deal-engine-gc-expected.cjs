'use strict';
// Two gaps (issue #2163 item 3; paul, 30 Nov 2026), applied after every earlier correction. No earlier
// figure changes. Scenario B enters a $1,000,000 source with no status, which counts as pending, so a row
// "Gap with committed money only" is added under the gap. The credit is sized to need, so without the
// pending source the gap is still $0. Scenario A has no pending source and no new row.
const NOTE = 'Leaves out 1 pending source ($1,000,000). The gap does not change because the model raises the credit request or the deferred fee to cover it; check those rows. Mark a source Committed once it is awarded.';
module.exports = function expectedFigures(scenario, figures) {
  if (scenario !== 'B') return figures;
  const out = { ...figures };
  const row = 'Gap with committed money only' + NOTE + '$0—';
  out['dc-su-gap-committed'] = '$0';
  out['dc-su-gap-committed-note'] = NOTE;
  out['dc-su-gap-committed-pct'] = '—';
  out['dc-su-gap-committed-row'] = row;
  const at = '\n            \n            \n              USES';
  if (out['dc-su-table'] && out['dc-su-table'].includes(at)) out['dc-su-table'] = out['dc-su-table'].replace(at, '\n            ' + row + '\n            \n              USES');
  return out;
};
