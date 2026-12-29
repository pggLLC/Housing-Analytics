'use strict';
// Codex on HA #3550: a jurisdiction with only a 2027-2029 filing (Alamosa County, Northglenn and four others)
// showed "No DOLA filing" on the goal card while the relationship card showed its filing. The goal card and the
// 2024-2026 chart note now name the 2027-2029 goal.
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const ROOT = path.join(__dirname, '..');
let checks = 0, failures = 0;
const ok = (c, m) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m); } };

// Use the chart wrapper exactly as both production pages draw it (Codex 5086101235).
const pageHtml = fs.readFileSync(path.join(__dirname, '..', 'housing-needs-assessment.html'), 'utf8');
const growthWrap = (pageHtml.match(/<div class="[^"]*"[^>]*><canvas id="chartProp123Growth"[^>]*><\/canvas><\/div>/) || [])[0];
if (!growthWrap) { console.log('  ✗ production chartProp123Growth wrapper not found'); process.exit(1); }
const dom = new JSDOM('<section>' + growthWrap + '</section><canvas id="chartProp123Historical"></canvas>'
  + '<div id="prop123BaselineContent"></div><div id="prop123FastTrackContent"></div>', { runScripts: 'outside-only' });
const w = dom.window;
w.Chart = function () { this.destroy = function () {}; };
w.eval(fs.readFileSync(path.join(ROOT, 'js/utils/format-money.js'), 'utf8'));
w.eval(fs.readFileSync(path.join(ROOT, 'js/hna/hna-utils.js'), 'utf8'));
w.HNAState = { charts: {}, state: {} };
w.eval(fs.readFileSync(path.join(ROOT, 'js/hna/hna-renderers.js'), 'utf8'));
w.eval(fs.readFileSync(path.join(ROOT, 'js/prop123-map.js'), 'utf8'));
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/policy/prop123_jurisdictions.json'), 'utf8'));
const rel = w.Prop123Jurisdictions.relationship(data, 'county', 'Alamosa County');
ok(!rel.record && rel.nextCycle && rel.nextCycle.filing && rel.nextCycle.filing.unit_goal != null, 'Alamosa County has only a 2027-2029 filing in the data');
const R = w.HNARenderers;
R.renderProp123BaselineAndFastTrack({}, 'county', 'Alamosa County', rel.record, rel.nextCycle);
const card = w.document.getElementById('prop123BaselineContent').textContent;
const goal = Number(rel.nextCycle.filing.unit_goal).toLocaleString('en-US');
ok(/No 2024–2026 filing/.test(card) && !/No DOLA filing/.test(card), 'goal card says no 2024-2026 filing, not no filing');
ok(card.includes('goal is ' + goal + ' homes'), 'goal card names the 2027-2029 goal (' + goal + ')');
R.renderProp123Section({}, 'county', '08003', rel.record, rel.nextCycle);
const note = w.document.querySelector('[data-hna-chart-scope-note="chartProp123Growth"]');
ok(note && note.textContent.includes(goal + ' homes'), 'the 2024-2026 chart note names the 2027-2029 goal');
R.renderProp123BaselineAndFastTrack({}, 'county', 'Nowhere County', null, null);
ok(/No DOLA filing/.test(w.document.getElementById('prop123BaselineContent').textContent), 'no filing at all still says no DOLA filing');
// Codex on #3550 (round 3): a CDP covered by its county gets the county's goals, said as county-wide.
const cl = w.Prop123Jurisdictions.relationship(data, 'place', 'Clifton (CDP)', 'Mesa County');
ok(!cl.record && cl.coveredBy && cl.coveredCounty === 'Mesa County', 'Clifton is covered by Mesa County in the data');
const clCtx = { geoLabel: 'Clifton (CDP)', sourceLoaded: true, coveredBy: cl.coveredBy, coveredCounty: cl.coveredCounty, countyCount: 0 };
R.renderProp123BaselineAndFastTrack({}, 'place', 'Clifton (CDP)', cl.record, cl.nextCycle, clCtx);
const clCard = w.document.getElementById('prop123BaselineContent').textContent;
ok(/Covered by Mesa County/.test(clCard) && /county-wide/.test(clCard), 'Clifton goal card says Mesa County’s filing covers it, county-wide');
ok(!/Its 2027–2029 filing/.test(clCard) && !/No 2024–2026 filing/.test(clCard) && !/No DOLA filing/.test(clCard), 'Clifton goal card does not give the county goal as Clifton’s own');
if (cl.nextCycle && cl.nextCycle.filing && cl.nextCycle.filing.unit_goal != null) {
  ok(clCard.includes(Number(cl.nextCycle.filing.unit_goal).toLocaleString('en-US') + ' homes'), 'Clifton goal card names Mesa County’s 2027-2029 goal');
}
R.renderProp123Section({}, 'place', '08077', cl.record, cl.nextCycle, clCtx);
const clNote = w.document.querySelector('[data-hna-chart-scope-note="chartProp123Growth"]');
ok(clNote && /Mesa County/.test(clNote.textContent) && /county-wide/.test(clNote.textContent), 'Clifton chart note says the goal is Mesa County’s, county-wide');

// Codex on #3550 (round 3): a failed load is not "no filing", even for a filer such as Durango.
const offCtx = { geoLabel: 'Durango', sourceLoaded: false, coveredBy: null, coveredCounty: null, countyCount: 0 };
R.renderProp123BaselineAndFastTrack({}, 'place', 'Durango', null, null, offCtx);
const offCard = w.document.getElementById('prop123BaselineContent').textContent;
ok(/Source unavailable/.test(offCard) && !/No DOLA filing/.test(offCard) && !/has no commitment filing/.test(offCard), 'failed load says source unavailable, not no filing');
R.renderProp123Section({}, 'place', '08067', null, null, offCtx);
const offNote = w.document.querySelector('[data-hna-chart-scope-note="chartProp123Growth"]');
ok(offNote && /did not load/.test(offNote.textContent), 'failed load chart note says the list did not load');
console.log('  prop123-next-cycle-only: ' + (failures ? 'FAIL (' + failures + ')' : 'PASS') + ' (' + checks + ' checks)');
if (failures) process.exit(1);
