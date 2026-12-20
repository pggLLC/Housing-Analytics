#!/usr/bin/env node
/**
 * Funding programs with dated rounds show open, scheduled or closed from the clock, not from a stored
 * status word. Each program with `rounds` in data/policy/co-developer-funding-guide.json is checked the
 * minute before and at each deadline (Denver time), and the round line on the card names the date.
 * Codex model audit F4 / site audit 30 Nov 2026: Land Banking's rural round closed 30 Nov 2026 at 5pm MT
 * while the page said open through 31 Dec.
 */
'use strict';
const assert = require('assert');
const F = require('../js/funding-fit.js');
const guide = require('../data/policy/co-developer-funding-guide.json');

const programs = (guide.programs || guide).filter((p) => Array.isArray(p.rounds) && p.rounds.length);
const byId = (id) => programs.find((p) => p.id === id);
assert(programs.length >= 5, 'dated rounds present');

// Every round carries a source quote and parses.
programs.forEach((p) => p.rounds.forEach((r) => {
  assert(r.opens || r.closes, p.id + ' round has a date');
  ['opens', 'closes'].forEach((k) => { if (r[k]) assert(Number.isFinite(Date.parse(r[k])), p.id + ' ' + k); });
  assert(r.quote && r.quote.length > 10 && /^https:\/\//.test(r.source || ''), p.id + ' round quotes its source');
}));

const at = (s) => new Date(s);
const cases = [
  ['prop123-ahff-land-banking', '2026-11-30T16:59:00-07:00', 'open'],
  ['prop123-ahff-land-banking', '2026-11-30T17:00:00-07:00', 'scheduled'],
  ['prop123-ahff-land-banking', '2026-12-31T12:00:00-07:00', 'scheduled'],
  // The all-projects round: opens 4 Jan 2027, application requests close 29 Jan 2027 at 5 pm MT (page read 18 Dec 2026).
  ['prop123-ahff-land-banking', '2027-01-02T12:00:00-07:00', 'scheduled'],
  ['prop123-ahff-land-banking', '2027-01-04T12:00:00-07:00', 'open'],
  ['prop123-ahff-land-banking', '2027-01-29T16:59:00-07:00', 'open'],
  ['prop123-ahff-land-banking', '2027-02-15T12:00:00-07:00', 'closed'],
  ['dola-toci', '2027-03-21T12:00:00-06:00', 'scheduled'],
  ['dola-toci', '2027-04-01T12:00:00-06:00', 'open'],
  ['doh-creation-of-supportive-housing-rfa', '2026-12-20T12:00:00-07:00', 'open'],
  ['doh-creation-of-supportive-housing-rfa', '2027-11-02T12:00:00-07:00', 'closed'],
  ['prop123-ahff-equity', '2026-11-23T12:00:00-07:00', 'scheduled'],
  ['prop123-ahff-equity', '2026-12-16T16:59:00-07:00', 'open'],
  ['prop123-ahff-equity', '2026-12-16T17:00:00-07:00', 'closed'],
  ['prop123-ahff-lihtc-gap', '2026-11-10T16:59:00-07:00', 'open'],
  ['prop123-ahff-lihtc-gap', '2026-11-30T12:00:00-07:00', 'closed'],
  ['chfa-mihtc', '2026-11-02T17:00:00-07:00', 'closed'],
];
cases.forEach(([id, when, want]) => {
  const p = byId(id);
  assert(p, id + ' has dated rounds');
  assert.equal(F.currentStatus(p, at(when)), want, id + ' at ' + when);
});

// The round line says when, in Mountain Time.
assert.match(F.roundNote(byId('prop123-ahff-land-banking'), at('2026-11-30T09:00:00-07:00')), /close.*Nov.*30.*2026.*MT/i);
assert.match(F.roundNote(byId('prop123-ahff-land-banking'), at('2026-12-01T09:00:00-07:00')), /opens.*Jan.*4.*2027/i);
// Codex #3437: Land Banking's 29 Jan date ends application requests, not submissions; TOCI publishes no closing time.
const lbJan = F.roundNote(byId('prop123-ahff-land-banking'), at('2027-01-10T09:00:00-07:00'));
assert.match(lbJan, /requests for an application close January 29, 2027 at 5:00 PM MT\. Applications and due diligence materials are then due no later than March 15, 2027\./, lbJan);
const lbFeb = F.roundNote(byId('prop123-ahff-land-banking'), at('2027-02-10T09:00:00-07:00'));
assert.match(lbFeb, /requests for an application closed January 29, 2027.*March 15, 2027/, lbFeb);
const toci = F.roundNote(byId('dola-toci'), at('2027-04-01T09:00:00-06:00'));
assert.match(toci, /applications close April 26, 2027 \(time not published\)\./, toci);
assert(!/11:59/.test(toci), 'no invented closing time: ' + toci);
assert.match(F.roundNote(byId('prop123-ahff-lihtc-gap'), at('2026-11-30T09:00:00-07:00')), /closed.*Nov.*10.*2026/i);

// Programs without rounds keep their stored status.
assert.equal(F.currentStatus({ status: 'rolling' }, at('2026-11-30T12:00:00-07:00')), 'rolling');
assert(!F.roundNote({ status: 'rolling' }), 'no round line without rounds');

// The soft-funding catalog closes a record at its exact deadline too (Codex review of #3097), so the tracker never
// offers Equity after 16 Dec 2026 5pm MT or Land Banking after 30 Nov 2026 5pm MT.
{
  const T = require('../js/soft-funding-tracker.js');
  const soft = require('../data/policy/soft-funding-status.json');
  for (const [id, before, after] of [['PROP123-EQUITY', '2026-12-16T16:59:00-07:00', '2026-12-16T17:00:00-07:00'],
    ['PROP123-LBTF', '2026-11-30T16:59:00-07:00', '2026-11-30T17:00:00-07:00']]) {
    const p = soft.programs[id];
    assert(p && p.closes_at, id + ' has its exact deadline');
    assert.equal(T.isConfirmed(p, Date.parse(before)), p.status === 'active', id + ' eligible the minute before');
    assert.equal(T.isConfirmed(p, Date.parse(after)), false, id + ' not eligible at the deadline');
  }
  T.load(soft);
  T._setNowForTest('2026-12-01T09:00:00-07:00');
  assert(T.getEligiblePrograms('08031', null, { includeMarket: true }).some((x) => x.key === 'PROP123-EQUITY'), 'Equity offered on 1 Dec (non-vacuous)');
  T._setNowForTest('2026-12-17T09:00:00-07:00');
  assert(!T.getEligiblePrograms('08031', null, { includeMarket: true }).some((x) => (x.key || x.id) === 'PROP123-EQUITY'), 'Equity not offered on 17 Dec');
  T._setNowForTest(null);
}

// Sabotage: a round whose close is in the past cannot read open.
const stale = { status: 'open', rounds: [{ opens: '2026-01-01T00:00:00-07:00', closes: '2026-02-01T17:00:00-07:00', quote: 'x'.repeat(20) }] };
assert.equal(F.currentStatus(stale, at('2026-11-30T12:00:00-07:00')), 'closed');

console.log('funding-rounds-clock: PASS (' + programs.length + ' programs, ' + cases.length + ' clock cases)');
