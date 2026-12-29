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

const dom = new JSDOM('<div class="chart-box"><canvas id="chartProp123Growth"></canvas></div><canvas id="chartProp123Historical"></canvas>'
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
console.log('  prop123-next-cycle-only: ' + (failures ? 'FAIL (' + failures + ')' : 'PASS') + ' (' + checks + ' checks)');
if (failures) process.exit(1);
