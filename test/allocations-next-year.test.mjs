// The coming year's housing credit rate (data/allocations.json next), shown beside this year's ceiling: it is the
// year after, its rate and small-state minimum sit in the IRS quote, and no state total is claimed before the IRS
// lists that year's populations.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const d = JSON.parse(readFileSync(new URL('../data/allocations.json', import.meta.url), 'utf8'));

test('next year: rate and minimum from the IRS quote, no state totals yet', () => {
  const n = d.next;
  assert.ok(n, 'allocations.json has no next-year record');
  assert.equal(n.year, d.year + 1);
  assert.ok(n.source.quote.includes('$' + n.perCapitaRate.toFixed(2)), 'the rate is not in the quote');
  assert.ok(n.source.quote.includes('$' + n.smallStateMinimum.toLocaleString('en-US')), 'the minimum is not in the quote');
  assert.ok(n.source.quote.includes('calendar year ' + n.year), 'the quote does not name the year');
  assert.match(n.source.url, /^https:\/\/www\.irs\.gov\//);
  assert.equal(n.stateTotals, null, 'state totals wait for the IRS population notice');
});
