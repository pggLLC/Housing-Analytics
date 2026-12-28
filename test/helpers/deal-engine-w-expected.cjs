'use strict';
// Stage 1 partnership defaults (paul "build stage 1", 28 Dec 2026), applied last. The investor now takes 10% of
// the yearly cash and is bought out at year 15 for its 10% of the value left; before, it took 99.99% of the cash
// and the sale repaid its capital plus an 8% return first, which left the sponsor nothing from the sale. Only the
// sponsor's return and the cash the split pays the sponsor change; every other figure is unchanged.
const SPONSOR = { A: { was: { irr: '0.0%', cash: '$760,194' }, now: { irr: '24.5%', cash: '$8,088,495' } },
  B: { was: { irr: '0.0%', cash: '$760,194' }, now: { irr: '23.3%', cash: '$6,686,325' } } };
module.exports = function expectedFigures(scenario, figures) {
  const out = { ...figures };
  const s = SPONSOR[scenario];
  if (!s || !s.now.irr) return out;
  out['dc-exit-sponsor-irr'] = s.now.irr;
  out['dc-exit-summary'] = out['dc-exit-summary'].replace("(from the partnership split)\n          " + s.was.irr + "\n", "(from the partnership split)\n          " + s.now.irr + "\n");
  out['dc-exit-notes'] = out['dc-exit-notes'].replace('pays the sponsor: ' + s.was.cash + ' over the hold', 'pays the sponsor: ' + s.now.cash + ' over the hold');
  return out;
};
