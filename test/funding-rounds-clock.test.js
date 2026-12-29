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
  // The 2027 MIHTC plan (adopted 19 Nov 2026) adds the next round, so after the last 2026 date the program reads
  // scheduled, not closed; letters of intent close 15 Mar 2027 at 5 pm MT (plan read 29 Dec 2026).
  ['chfa-mihtc', '2026-11-02T17:00:00-07:00', 'scheduled'],
  ['chfa-mihtc', '2026-12-29T12:00:00-07:00', 'open'],
  ['chfa-mihtc', '2027-03-15T16:59:00-06:00', 'open'],
  ['chfa-mihtc', '2027-03-15T17:00:00-06:00', 'closed'],
  // USDA 515 FY2027 new construction pre-applications: 7 Dec 2026 to 22 Feb 2027, 11:59 pm Eastern (notice read 29 Dec 2026).
  ['usda-515', '2026-12-06T12:00:00-07:00', 'scheduled'],
  ['usda-515', '2027-02-22T21:58:00-07:00', 'open'],
  ['usda-515', '2027-02-22T21:59:00-07:00', 'closed'],
];
cases.forEach(([id, when, want]) => {
  const p = byId(id);
  assert(p, id + ' has dated rounds');
  assert.equal(F.currentStatus(p, at(when)), want, id + ' at ' + when);
});

// The round line says when, in Mountain Time.
assert.match(F.roundNote(byId('prop123-ahff-land-banking'), at('2026-11-30T09:00:00-07:00')), /close.*Nov.*30.*2026.*MT/i);
assert.match(F.roundNote(byId('prop123-ahff-land-banking'), at('2026-12-01T09:00:00-07:00')), /opens.*Jan.*4.*2027/i);
// Codex #3437: the round line must agree with the round's own record, not with a frozen sentence. What the
// deadline ends (closes_what) is named with the closing date, so Land Banking's 29 Jan reads as the end of
// application requests, not of submissions; every date the line prints is one the source quote prints; and a
// round with no published closing time says so instead of inventing one.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const denverDay = (iso) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Denver', year: 'numeric', month: 'numeric', day: 'numeric' })
    .formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return MONTHS[Number(parts.month) - 1] + ' ' + Number(parts.day) + ', ' + parts.year;
};
const escapeRe = (t) => String(t).replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
const datesIn = (text) => (String(text).match(/\b(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}\b/g) || []);
function roundLineAgrees(program, when) {
  const note = F.roundNote(program, at(when));
  const r = program.rounds.find((x) => Date.parse(x.closes) >= Date.parse(when) || x === program.rounds[program.rounds.length - 1]);
  const problems = [];
  const closeDay = r.closes_text || denverDay(r.closes);
  if (!note.includes(closeDay)) problems.push('closing date ' + closeDay + ' missing');
  if (r.closes_what && !new RegExp(escapeRe(r.closes_what) + ' closed? ' + escapeRe(closeDay)).test(note)) problems.push('closing date not tied to "' + r.closes_what + '"');
  if (!r.closes_what && /request/i.test(note)) problems.push('a request deadline the record does not carry');
  datesIn(note).forEach((d) => { if (!r.quote.includes(d)) problems.push(d + ' is not in the source quote'); });
  if (r.closes_text && /\d{1,2}:\d{2}/.test(note)) problems.push('a closing time the source does not publish');
  return { note, problems };
}
const lb = byId('prop123-ahff-land-banking');
for (const when of ['2027-01-10T09:00:00-07:00', '2027-02-10T09:00:00-07:00']) {
  const { note, problems } = roundLineAgrees(lb, when);
  assert.deepEqual(problems, [], note);
  assert(datesIn(note).includes('March 15, 2027'), 'the submission deadline is shown with the request deadline: ' + note);
}
const tociCheck = roundLineAgrees(byId('dola-toci'), '2027-04-01T09:00:00-06:00');
assert.deepEqual(tociCheck.problems, [], tociCheck.note);
const toci = tociCheck.note;
{
  // A harmless rewording of the note still agrees.
  const reworded = JSON.parse(JSON.stringify(lb));
  reworded.rounds[1].closes_note = 'Applications and due diligence materials are due by March 15, 2027.';
  assert.deepEqual(roundLineAgrees(reworded, '2027-01-10T09:00:00-07:00').problems, [], 'rewording passes');
  // A date the source does not print is caught.
  const wrong = JSON.parse(JSON.stringify(lb));
  wrong.rounds[1].closes_note = 'Applications and due diligence materials are then due no later than March 1, 2027.';
  assert(roundLineAgrees(wrong, '2027-01-10T09:00:00-07:00').problems.some((x) => /March 1, 2027/.test(x)), 'contradictory date caught');
  // A request deadline moved away from the source's date is caught.
  const moved = JSON.parse(JSON.stringify(lb));
  moved.rounds[1].closes = '2027-01-30T17:00:00-07:00';
  assert(roundLineAgrees(moved, '2027-01-10T09:00:00-07:00').problems.some((x) => /January 30, 2027 missing|not in the source quote/.test(x)), 'a request deadline that disagrees with the source is caught');
}
assert(!/11:59/.test(toci), 'no invented closing time: ' + toci);
assert.match(F.roundNote(byId('prop123-ahff-lihtc-gap'), at('2026-11-30T09:00:00-07:00')), /closed.*Nov.*10.*2026/i);

// Codex #3437: programs applied for through the same round (the same source page and round label) carry the
// same dates, so the guide never calls one route open and the other closed. PEH funding is applied for through
// DOH's Creation of Supportive Housing RFA.
{
  const byRound = new Map();
  programs.forEach((p) => p.rounds.forEach((r) => {
    const key = r.source + ' | ' + r.label;
    (byRound.get(key) || byRound.set(key, []).get(key)).push({ id: p.id, opens: r.opens, closes: r.closes, loi_due: r.loi_due });
  }));
  byRound.forEach((list, key) => list.forEach((x) => assert.deepEqual(
    { opens: x.opens, closes: x.closes, loi_due: x.loi_due },
    { opens: list[0].opens, closes: list[0].closes, loi_due: list[0].loi_due }, key + ': ' + x.id + ' vs ' + list[0].id)));
  const rfa = (id) => byId(id).rounds.map((r) => r.label + ' ' + r.closes).join('; ');
  assert.equal(rfa('prop123-dola-persons-experiencing-homelessness'), rfa('doh-creation-of-supportive-housing-rfa'), 'PEH follows the PSH RFA rounds');
}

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
