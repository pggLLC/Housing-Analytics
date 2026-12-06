'use strict';
// Middle-income credit (MIHTC) row (rent or own, paul 4-6 Dec 2026), applied last. Every earlier number is unchanged:
// the sources table gains one hidden row for MIHTC equity, $0 when no MIHTC homes are entered, just above the added
// credit row, like the state credit row above it.
const ROW = 'Middle-income credit (MIHTC) equity, after its investor fees\n              $0\n              —';
module.exports = function expectedFigures(scenario, figures) {
  const out = { ...figures };
  out['dc-su-mihtc'] = '$0';
  out['dc-su-mihtc-pct'] = '—';
  out['dc-su-mihtc-row'] = ROW;
  const added = 'Added credit equity, after its investor fees\n              $0\n              —';
  if (typeof out['dc-su-table'] === 'string' && out['dc-su-table'].includes(added)) {
    out['dc-su-table'] = out['dc-su-table'].replace(added, ROW + '\n            \n            \n              ' + added);
  }
  return out;
};
