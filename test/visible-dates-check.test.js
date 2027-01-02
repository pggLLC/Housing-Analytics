'use strict';
// scripts/audit/visible-dates/check.mjs: the weekly stale sweep reads pages as visitors see them.
// Checks (paul 2 Jan 2027, "do what's good"): an old file that sends visitors on is read where it lands, a line
// built by code from data is read, a line inside a fold is read, and only forward-looking dates that have passed
// are flagged.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const FIX = path.join(__dirname, 'fixtures', 'visible-dates');
let failed = 0;
function test(name, fn) {
  return Promise.resolve().then(fn).then(() => console.log('  ok  ' + name), (e) => { failed++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); });
}

(async () => {
  const mod = await import(path.join(ROOT, 'scripts/audit/visible-dates/check.mjs'));
  const { passedDates, routeList, crawl, report, outsideRepo, writeDump, writeSafe } = mod;
  const TODAY = '2027-01-04';

  await test('flags a passed quarter and a passed deadline', () => {
    const f = passedDates('Next report expected Q3 2026.\nLocal housing needs assessments are due December 31, 2026.', TODAY);
    assert.deepStrictEqual(f.map((x) => x.date), ['Q3 2026', 'December 31, 2026']);
    assert.strictEqual(f[0].ends, '2026-09-30');
  });
  await test('leaves out future dates, history and dates said to be over', () => {
    const f = passedDates([
      'Applications open 15 March 2027 for the next round.',
      'Second-cycle filings were due 1 November 2026.',
      'Last checked 28 December 2026 · next review by 11 January 2027.',
      'The law was approved on May 30, 2024 and took effect August 7, 2024.',
      'Summit County: 2024 to 2026 approval ended, renewal pending.',
    ].join('\n'), TODAY);
    assert.deepStrictEqual(f, []);
  });
  await test('a quarter counts until its last day', () => {
    assert.strictEqual(passedDates('Next report expected Q4 2026.', '2026-12-31').length, 0);
    assert.strictEqual(passedDates('Next report expected Q4 2026.', '2027-01-01').length, 1);
  });
  // Codex review of HA #3663, 2 Jan 2027: each case below was a miss or a false flag.
  await test('a short month name with a full stop is read whole', () => {
    assert.deepStrictEqual(passedDates('Applications are due Dec. 31, 2026.', TODAY).map((x) => x.date), ['Dec. 31, 2026']);
  });
  await test('a "last checked" in another clause does not cancel a passed review date', () => {
    assert.deepStrictEqual(passedDates('Next review due January 1, 2027; last checked December 28, 2026.', TODAY).map((x) => x.date), ['January 1, 2027']);
  });
  await test('a deadline that names its source is still read; a cited title with its date is not', () => {
    assert.strictEqual(passedDates('Applications are due December 31, 2026; see hud.gov for details.', TODAY).length, 1);
    assert.strictEqual(passedDates('Longmont Leader, Corner Opens in Boulder County (2025-09-03). www.longmontleader.com/x', TODAY).length, 0);
  });
  await test('a span of dates ends on its later date', () => {
    assert.strictEqual(passedDates('Completion expected Q4 2026–Q1 2027.', TODAY).length, 0);
    assert.strictEqual(passedDates('Completion expected Q3 2026 to Q4 2026.', TODAY)[0].ends, '2026-12-31');
  });
  await test('a deadline said not to apply, or moved, is not flagged', () => {
    assert.strictEqual(passedDates('Applications are not due December 31, 2026.', TODAY).length, 0);
    assert.strictEqual(passedDates('The December 31, 2026 deadline has been extended.', TODAY).length, 0);
  });
  await test('reports may not be written inside the repository', () => {
    assert.strictEqual(outsideRepo(path.join(ROOT, 'index.html')), false);
    assert.strictEqual(outsideRepo(path.join(ROOT, 'no-such-dir', 'x.md')), false);
    assert.strictEqual(outsideRepo(path.join(require('os').tmpdir(), 'visible-dates.md')), true);
  });
  // Codex review of HA #3663, second round.
  await test('a month-only date with a forward word after it is flagged', () => {
    assert.strictEqual(passedDates('December 2026 deadline.', TODAY).length, 1);
  });
  await test('"due to" gives a reason, not a deadline', () => {
    assert.strictEqual(passedDates('Rents rose on December 31, 2026 due to inflation.', TODAY).length, 0);
  });
  await test('a US numeric date is read', () => {
    assert.deepStrictEqual(passedDates('Applications are due 12/31/2026.', TODAY).map((x) => x.ends), ['2026-12-31']);
  });
  await test('?classic=1 is kept: it shows the old page instead of forwarding it', () => {
    assert.ok(routeList(path.join(ROOT, 'scripts/audit/nothing-lost/routes.txt')).includes('housing-legislation-2026.html?classic=1'));
  });
  // Codex review of HA #3663, third round.
  await test('"due to DOLA by" a passed date is flagged', () => {
    assert.strictEqual(passedDates('It is due to DOLA by December 31, 2026 and must follow DOLA’s method.', TODAY).length, 1);
  });
  await test('a deadline said to be missed or met is not flagged', () => {
    assert.strictEqual(passedDates('Missed the November 1, 2026 deadline.', TODAY).length, 0);
    assert.strictEqual(passedDates('The deadline of December 31, 2026 has been met.', TODAY).length, 0);
  });
  await test('no-break spaces inside a date are read as spaces', () => {
    assert.strictEqual(passedDates('Applications due 31\u00a0December\u00a02026.', TODAY).length, 1);
    assert.strictEqual(passedDates('Next report expected Q3\u00a02026.', TODAY).length, 1);
  });
  // Codex review of HA #3663, fourth round.
  await test('a table row reads its cells together, either way round', () => {
    assert.strictEqual(passedDates('Applications due\tDecember 31, 2026', TODAY).length, 1);
    assert.strictEqual(passedDates('December 31, 2026\tApplications due', TODAY).length, 1);
    assert.strictEqual(passedDates('2026-08-25\tDemolition began', TODAY).length, 0);
  });
  await test('a span of days in one month ends on its last day', () => {
    assert.deepStrictEqual(passedDates('Applications are due December 1–15, 2026.', TODAY).map((x) => x.ends), ['2026-12-15']);
    assert.deepStrictEqual(passedDates('Applications are due 1–15 December 2026.', TODAY).map((x) => x.ends), ['2026-12-15']);
  });
  await test('the text dump never writes through a link', () => {
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'vd-dump-'));
    const target = path.join(dir, 'target.txt');
    fs.writeFileSync(target, 'keep');
    fs.symlinkSync(target, path.join(dir, 'hub.html_economy.txt'));
    assert.throws(() => writeDump(dir, new Map([['hub.html#/economy', { routes: ['x'], text: 'y' }]])), /through a link/);
    assert.strictEqual(fs.readFileSync(target, 'utf8'), 'keep');
    writeDump(dir, new Map([['other.html', { routes: ['other.html'], text: 'z' }]]));
    assert.ok(fs.readFileSync(path.join(dir, 'other.html.txt'), 'utf8').includes('z'));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  // Codex review of HA #3663, fifth round.
  await test('the new date of an extension is read; the old one is not', () => {
    assert.strictEqual(passedDates('The extended deadline is December 31, 2026.', TODAY).length, 1);
    assert.strictEqual(passedDates('The deadline has been extended to December 31, 2026.', TODAY).length, 1);
    assert.strictEqual(passedDates('The December 31, 2026 deadline has been extended.', TODAY).length, 0);
  });
  await test('a cancelled deadline is not flagged', () => {
    assert.strictEqual(passedDates('Applications due December 31, 2026 have been cancelled.', TODAY).length, 0);
  });
  await test('?next= and ?step= are kept: the page stays put and its wording follows them', () => {
    assert.ok(routeList(path.join(ROOT, 'scripts/audit/nothing-lost/routes.txt')).includes('select-jurisdiction.html?next=recommendation.html&step=5'));
  });
  await test('a report path that is a link, even a dangling one, is refused', () => {
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'vd-out-'));
    fs.symlinkSync(path.join(ROOT, 'no-such-file.md'), path.join(dir, 'report.md'));
    assert.strictEqual(outsideRepo(path.join(dir, 'report.md')), false);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  // Codex review of HA #3663, sixth round.
  await test('a long sentence is still read', () => {
    assert.strictEqual(passedDates('Applications are due December 31, 2026, ' + 'and the rules explain more. '.repeat(40), TODAY).length, 1);
  });
  await test('another event\'s forward words do not make an earlier date look coming', () => {
    assert.deepStrictEqual(passedDates('Applications received December 1, 2026 and next round opens March 1, 2027.', TODAY), []);
  });
  await test('"Last day to apply by" a passed date is flagged', () => {
    assert.strictEqual(passedDates('Last day to apply by December 31, 2026.', TODAY).length, 1);
  });
  await test('hub ?source= routes are kept: they show a source\'s own detail', () => {
    assert.ok(routeList(path.join(ROOT, 'scripts/audit/nothing-lost/routes.txt')).includes('data-hub.html#/data/sources?source=car-market-report'));
  });
  // Codex review of HA #3663, seventh round.
  await test('a spelled-out quarter ends on its last day', () => {
    assert.deepStrictEqual(passedDates('Next report expected fourth quarter of 2026.', TODAY).map((x) => x.ends), ['2026-12-31']);
    assert.strictEqual(passedDates('Next report expected fourth quarter of 2026.', '2026-12-31').length, 0);
  });
  await test('"no later than" is a deadline; "placed in service by" is history', () => {
    assert.strictEqual(passedDates('Applications must be received no later than December 31, 2026.', TODAY).length, 1);
    assert.strictEqual(passedDates('HERA Special limits apply only to tax credit projects placed in service by December 31, 2008.', TODAY).length, 0);
  });
  await test('a report replaces a hard-linked file instead of writing into it', () => {
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'vd-hard-'));
    const shared = path.join(dir, 'shared.txt'), out = path.join(dir, 'report.md');
    fs.writeFileSync(shared, 'keep');
    fs.linkSync(shared, out);
    writeSafe(out, 'new');
    assert.strictEqual(fs.readFileSync(shared, 'utf8'), 'keep');
    assert.strictEqual(fs.readFileSync(out, 'utf8'), 'new');
    fs.rmSync(dir, { recursive: true, force: true });
  });
  // Codex review of HA #3663, eighth round.
  await test('"will be published" and "must be completed by" a passed date are flagged', () => {
    assert.strictEqual(passedDates('Next report will be published December 31, 2026.', TODAY).length, 1);
    assert.strictEqual(passedDates('Applications must be completed by December 31, 2026.', TODAY).length, 1);
    assert.strictEqual(passedDates('The report was published December 31, 2026.', TODAY).length, 0);
  });
  // Codex review of HA #3663, ninth round.
  await test('"will not be due" keeps its negation', () => {
    assert.strictEqual(passedDates('Applications will not be due December 31, 2026.', TODAY).length, 0);
  });
  await test('?id= is kept: research-brief.html shows a brief only with it', () => {
    const r = routeList(path.join(ROOT, 'scripts/audit/nothing-lost/routes.txt'));
    assert.ok(r.includes('research-brief.html?id=co-fee-reductions-2026'));
  });
  // Codex review of HA #3663, tenth round.
  await test('a year window such as "later in 2026" ends on 31 December', () => {
    assert.strictEqual(passedDates('Construction is expected to start later in 2026.', TODAY).length, 1);
    assert.strictEqual(passedDates('Construction is expected to start later in 2026.', '2026-12-31').length, 0);
    assert.strictEqual(passedDates('The next 2026 plan is online.', TODAY).length, 0);
  });
  await test('"…, but the round was cancelled" speaks of the same date', () => {
    assert.strictEqual(passedDates('Applications due December 31, 2026, but the round was cancelled.', TODAY).length, 0);
  });
  await test('?date= is kept: it picks a digest edition', () => {
    assert.ok(routeList(path.join(ROOT, 'scripts/audit/nothing-lost/routes.txt')).some((r) => /^sunday-digest\.html\?classic=1&date=/.test(r)));
  });
  // Codex review of HA #3663, eleventh round.
  await test('"open since" a date is history', () => {
    assert.strictEqual(passedDates('Applications have been open since December 1, 2026.', TODAY).length, 0);
  });
  await test('a scheduled grand opening is still read; a held one is not', () => {
    assert.strictEqual(passedDates('Grand opening scheduled 2026-09-17.', TODAY).length, 1);
    assert.strictEqual(passedDates('Grand opening 2026-09-17.', TODAY).length, 0);
  });
  await test('"Submit by the end of 2026" keeps its by', () => {
    assert.strictEqual(passedDates('Submit by the end of 2026.', TODAY).length, 1);
  });
  // Codex review of HA #3663, twelfth round.
  await test('"2026 Q4" is a quarter', () => {
    assert.strictEqual(passedDates('Next report expected 2026 Q4.', TODAY).length, 1);
    assert.strictEqual(passedDates('Next report expected 2026 Q4.', '2026-12-31').length, 0);
  });
  await test('a date alone on its line is read with the label below it', () => {
    assert.strictEqual(passedDates('December 31, 2026\nNext CHFA round date: Full application due', TODAY).length, 1);
    assert.strictEqual(passedDates('December 31, 2026\nGrand opening held', TODAY).length, 0);
  });
  await test('"used to be due" is a former deadline', () => {
    assert.strictEqual(passedDates('Applications used to be due December 31, 2026.', TODAY).length, 0);
  });
  // Codex review of HA #3663, thirteenth round.
  await test("contractions negate: aren't, isn’t, won't", () => {
    assert.strictEqual(passedDates("Applications aren't due December 31, 2026.", TODAY).length, 0);
    assert.strictEqual(passedDates('The report isn’t expected December 31, 2026.', TODAY).length, 0);
    assert.strictEqual(passedDates("It won't be due December 31, 2026.", TODAY).length, 0);
  });
  await test('hash ?date= is kept for hub digest editions', () => {
    assert.ok(routeList(path.join(ROOT, 'scripts/audit/nothing-lost/routes.txt')).some((r) => /#\/digest\?date=/.test(r)));
  });
  // Codex review of HA #3663, fourteenth round.
  await test('a recorded receipt "by" a date is history', () => {
    assert.strictEqual(passedDates('A temporary leasing website is live, and the Town received more than 150 interest emails by 2026-09-16.', TODAY).length, 0);
    assert.strictEqual(passedDates('Submit applications by 2026-09-16.', TODAY).length, 1);
  });
  await test('", not January 2027" does not cancel the date before it', () => {
    assert.deepStrictEqual(passedDates('Applications are due December 31, 2026, not January 2027.', TODAY).map((f) => f.date), ['December 31, 2026']);
  });
  await test('"until" and "on or before" are cutoffs', () => {
    assert.strictEqual(passedDates('Applications accepted until December 31, 2026.', TODAY).length, 1);
    assert.strictEqual(passedDates('Submit applications on or before December 31, 2026.', TODAY).length, 1);
  });
  // Codex review of HA #3663, fifteenth round.
  await test('"the count until" a date is a past cutoff', () => {
    assert.strictEqual(passedDates('By the forecast and permits alone (the count until 30 Dec 2026) it would be 250.', TODAY).length, 0);
  });
  await test('a negative consequence does not cancel the deadline', () => {
    assert.strictEqual(passedDates('Applications must be received by December 31, 2026 or they will not be considered.', TODAY).length, 1);
  });
  await test('?round= is kept for deal rounds', () => {
    assert.ok(routeList(path.join(ROOT, 'scripts/audit/nothing-lost/routes.txt')).some((r) => /#\/deals\?round=/.test(r)));
  });
  // Codex review of HA #3663, sixteenth round.
  await test('"2026 (Q4)" is a quarter', () => {
    assert.strictEqual(passedDates('Next report expected 2026 (Q4).', TODAY).length, 1);
  });
  await test('targeted, anticipated, projected, planned and estimated dates are read', () => {
    assert.strictEqual(passedDates('Next step: the financial closing targeted for December 2026.', TODAY).length, 1);
    assert.strictEqual(passedDates('Completion anticipated December 2026.', TODAY).length, 1);
  });
  // Codex review of HA #3663, seventeenth round.
  await test('"stated in March 2026" is when it was said', () => {
    assert.deepStrictEqual(passedDates("2026-11\tShea's target construction start (stated in March 2026); leasing targeted for 2028", TODAY).map((f) => f.date), ['2026-11']);
  });
  await test('a timeline month 2026-12 ends on 31 December', () => {
    assert.strictEqual(passedDates('2026-12\tOpening expected, per the leasing page', TODAY).length, 1);
    assert.strictEqual(passedDates('2026-12\tOpening expected, per the leasing page', '2026-12-31').length, 0);
  });
  await test('?g= is kept: reports and recommendations need a place', () => {
    assert.ok(routeList(path.join(ROOT, 'scripts/audit/nothing-lost/routes.txt')).some((r) => /#\/report\?g=/.test(r)));
  });
  // Codex review of HA #3663, eighteenth round.
  await test('"not confirmed" qualifies a target, it does not cancel it', () => {
    assert.strictEqual(passedDates('Completion expected December 2026 (not yet confirmed).', TODAY).length, 1);
    assert.strictEqual(passedDates('Status: completion targeted September 2026, not confirmed', TODAY).length, 1);
  });
  await test('"Built and open (October 2024)" is history', () => {
    assert.strictEqual(passedDates('Status: Built and open (October 2024).', TODAY).length, 0);
  });
  // Codex review of HA #3663, nineteenth round.
  await test('half-year windows end on 30 June or 31 December', () => {
    assert.strictEqual(passedDates('Completion targeted for the second half of 2026', TODAY).length, 1);
    assert.strictEqual(passedDates('Closing targeted for the first half of 2026', '2026-06-30').length, 0);
  });
  await test('"to be this project" is not prospective', () => {
    assert.strictEqual(passedDates('Building permit issued 2025-09-04 (inferred to be this project).', TODAY).length, 0);
  });
  await test('a table row keeps its whole event cell', () => {
    assert.strictEqual(passedDates('2026-09-15\tGunnison County Housing Authority board scheduled to consider the TWG property management agreement', TODAY).length, 1);
  });
  // Codex review of HA #3663, twentieth round.
  await test('late-2026 and early-2026 are year windows', () => {
    assert.strictEqual(passedDates('Groundbreaking targeted for late-2026.', TODAY).length, 1);
  });
  await test('"Q4 2026 or Q1 2027" is one window ending in March 2027', () => {
    assert.strictEqual(passedDates('Completion expected Q4 2026 or Q1 2027.', TODAY).length, 0);
  });
  await test('a report date in a row is not given the later target\'s words', () => {
    assert.strictEqual(passedDates('2026-04\tRMC annual report lists Townview: 160 units, construction start about Q2 2027', TODAY).length, 0);
  });
  // Codex review of HA #3663, twenty-first round.
  await test('an "open house" is an event name, not an opening', () => {
    assert.strictEqual(passedDates("2026-03\tOpen house event at the building (photo gallery on Artspace's page)", TODAY).length, 0);
  });
  await test('"per May 2025 city slides" dates the source', () => {
    assert.strictEqual(passedDates('2027-07-31\tTargeted completion per May 2025 city slides', TODAY).length, 0);
  });
  // Codex review of HA #3663, twenty-second round.
  await test('"fourth-quarter 2026" is a quarter', () => {
    assert.strictEqual(passedDates('Next report expected fourth-quarter 2026.', TODAY).length, 1);
    assert.strictEqual(passedDates('Next report expected fourth-quarter 2026.', '2026-12-31').length, 0);
  });
  await test('"then expected" is a former expectation', () => {
    assert.strictEqual(passedDates('Groundbreaking reported (completion then expected in spring 2025)', TODAY).length, 0);
  });
  // Codex review of HA #3663, twenty-third round.
  await test('"cancels its planned" is a cancelled plan', () => {
    assert.strictEqual(passedDates('2023-11-30\tDenver cancels its planned micro-community at 5000 Tower Road', TODAY).length, 0);
  });
  await test('"Q4-2026" is a quarter', () => {
    assert.strictEqual(passedDates('Next report expected Q4-2026.', TODAY).length, 1);
  });
  await test('an "unless" condition does not cancel the deadline', () => {
    assert.strictEqual(passedDates('Applications are due December 31, 2026 unless an extension is approved.', TODAY).length, 1);
  });
  // Codex review of HA #3663, twenty-fourth round (follow-up).
  await test('"Financial close reported" is history', () => {
    assert.strictEqual(passedDates('2026-09-14\tFinancial close reported', TODAY).length, 0);
    assert.strictEqual(passedDates('Financial close expected 2026-09-14.', TODAY).length, 1);
  });
  await test('"4Q2026" is a quarter', () => {
    assert.strictEqual(passedDates('Next report expected 4Q2026.', TODAY).length, 1);
    assert.strictEqual(passedDates('Next report expected 4Q2026.', '2026-12-31').length, 0);
  });
  await test('"Grand opening and ribbon cutting scheduled" is one scheduled event', () => {
    assert.strictEqual(passedDates('2026-09-17\tGrand opening and ribbon cutting scheduled, per a report the day before', TODAY).length, 1);
  });
  // Codex review of HA #3665.
  await test("another event's scheduling words don't revive a past opening", () => {
    assert.strictEqual(passedDates('Grand opening December 1, 2026, next inspection scheduled March 1, 2027.', TODAY).length, 0);
  });
  await test('"set to begin" keeps a grand opening prospective', () => {
    assert.strictEqual(passedDates('Grand opening is set to begin December 31, 2026.', TODAY).length, 1);
  });
  await test('route list keeps one route per page and hash path', () => {
    assert.deepStrictEqual(routeList(path.join(FIX, 'routes.txt')), ['hub.html#/economy', 'missing.html', 'old-page.html']);
  });
  await test('the default route list is the nothing-lost list and reads', () => {
    const r = routeList(path.join(ROOT, 'scripts/audit/nothing-lost/routes.txt'));
    assert.ok(r.length > 100, 'expected the full route list, got ' + r.length);
  });

  // In a browser: old file -> landed page, code-built line, fold opened.
  const server = http.createServer((req, res) => {
    const f = path.join(FIX, decodeURIComponent(req.url.split(/[?#]/)[0]).replace(/^\/+/, '') || 'hub.html');
    if (!f.startsWith(FIX) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    fs.createReadStream(f).pipe(res);
  }).listen(0, '127.0.0.1');
  await new Promise((r) => server.on('listening', r));
  const o = { base: 'http://127.0.0.1:' + server.address().port + '/', routes: path.join(FIX, 'routes.txt'), today: TODAY, concurrency: 2 };
  let out;
  await test('crawls the fixture site', async () => {
    out = report(o, await crawl(o));
    assert.ok(out.pages >= 1, 'read at least one page');
  });
  if (out) {
    await test('a page that answers with an error is reported as not read', () => {
      // Chromium answers an empty 404 with a navigation error, a 404 page with its status: either is "not read".
      assert.deepStrictEqual(out.failed.map((f) => f.route), ['missing.html']);
      assert.match(out.failed[0].error, /HTTP 404|RESPONSE_CODE/);
    });
    await test('an old file is read where visitors land', () => {
      assert.strictEqual(out.pages, 1, 'old-page.html and hub.html#/economy land on one page');
      assert.deepStrictEqual(out.moved, [{ route: 'old-page.html', landed: 'hub.html#/economy' }]);
      assert.ok(!out.flags.some((f) => /1 March 2030/.test(f.sentence)), 'the old file text is not read');
    });
    await test('a line built by code, a line in a fold and a row behind "Show all" are flagged', () => {
      assert.deepStrictEqual(out.flags.map((f) => f.date).sort(), ['1 March 2026', 'December 31, 2026', 'Q2 2026', 'Q2 2026', 'Q2 2026', 'Q2 2026', 'Q3 2026']);
      assert.ok(out.flags.every((f) => f.page === 'hub.html#/economy'));
      assert.ok(/Q3 2026/.test(out.md) && /old-page\.html → hub\.html#\/economy/.test(out.md));
    });
  }
  server.close();
  if (failed) { console.log(failed + ' failed'); process.exit(1); }
  console.log('visible-dates check: all passed');
})().catch((e) => { console.error(e); process.exit(1); });
