'use strict';
// The guided-path rail ticks a step only when the reader's saved project says
// it was completed. It used to tick every step before the current page when
// nothing was recorded, so a first visit to the Deal Calculator showed steps
// 1-5 done while the Recommendation page said none had run.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const pages = execSync('git ls-files "*.html"', { cwd: ROOT }).toString().split('\n').filter(Boolean)
  .filter((f) => fs.readFileSync(path.join(ROOT, f), 'utf8').includes('wf-step__label'));
assert(pages.length >= 10, `found the pages that carry a rail (${pages.length})`);

// 1. No page's HTML claims a step is done before any script has run.
for (const f of pages) {
  const doc = new JSDOM(fs.readFileSync(path.join(ROOT, f), 'utf8')).window.document;
  const claimed = [...doc.querySelectorAll('.wf-step[data-step]')].filter((el) => el.classList.contains('wf-step--done'));
  assert.equal(claimed.length, 0, `${f}: the rail's HTML marks no step done`);
  const deal = doc.querySelector('.wf-step[data-step="4"] .wf-step__label');
  if (deal) assert.equal(deal.textContent, 'Deal calculator', `${f}: step 4 has one name`); // sentence case, as the hub step bar (6 Dec 2026)
}

// 2. With nothing recorded, the script ticks nothing; with a recorded step, it
//    ticks exactly that step.
function rail(project) {
  // The Deal Calculator drew this rail until 25 Nov 2026 and now draws the new pages' bar (hub/step-bar.js), so the
  // old rail is tested where it is still drawn: the classic Market Analysis, step 3 (step 4 of seven before 4 Dec 2026).
  const html = fs.readFileSync(path.join(ROOT, 'market-analysis.html'), 'utf8');
  const dom = new JSDOM(html, { url: 'http://127.0.0.1/market-analysis.html', runScripts: 'outside-only' });
  dom.window.WorkflowState = { getActiveProject: () => project };
  dom.window.eval(fs.readFileSync(path.join(ROOT, 'js', 'components', 'workflow-progress.js'), 'utf8'));
  dom.window.WorkflowProgress.refreshSteps('maWorkflowProgress', 3);
  const steps = [...dom.window.document.querySelectorAll('#maWorkflowProgress .wf-step[data-step]')];
  assert.equal(steps.length, 5, 'the market analysis rail has five steps');
  return steps.filter((el) => el.classList.contains('wf-step--done')).map((el) => Number(el.dataset.step));
}
assert.deepEqual(rail(null), [], 'no project: no step is ticked');
assert.deepEqual(rail({}), [], 'an empty project: no step is ticked');
assert.deepEqual(rail({ jurisdiction: { completedAt: '2026-10-14T00:00:00Z' }, market: { completedAt: null } }), [1],
  'only the recorded step is ticked');

// 3. No rail step is labelled "optional" by the shared stylesheet. It labelled step 2, the Opportunity Finder,
//    until the five steps (4 Dec 2026) made the finder part of step 1 and step 2 the needs assessment: kept,
//    the label would have called a required step optional. A label for an optional step, if one comes back,
//    must name a step the route table has and that step must be the finder.
const theme = fs.readFileSync(path.join(ROOT, 'css', 'site-theme.css'), 'utf8');
const optional = /\.wf-step\[data-step="(\d)"\] \.wf-step__label::after\s*\{[^}]*content:\s*"optional"/.exec(theme);
const wp = fs.readFileSync(path.join(ROOT, 'js', 'components', 'workflow-progress.js'), 'utf8');
if (optional) {
  const stepRow = new RegExp('num: ' + optional[1] + ",\\s*key: '([a-z]+)'").exec(wp);
  assert(stepRow && stepRow[1] === 'opportunity', 'the stylesheet labels rail step ' + optional[1] + ' optional, and it is not the Opportunity Finder');
}

// 4. A page opened for a named place (?geoid=) sends every step to that place,
//    even when the reader saved another county; the picker stays plain, and a
//    value that is not a Colorado GEOID never reaches an href.
function railHrefs(search, project) {
  const html = fs.readFileSync(path.join(ROOT, 'market-analysis.html'), 'utf8');
  const dom = new JSDOM(html, { url: 'http://127.0.0.1/market-analysis.html' + search, runScripts: 'outside-only' });
  dom.window.WorkflowState = { getActiveProject: () => project };
  dom.window.eval(wp);
  dom.window.WorkflowProgress.refreshSteps('maWorkflowProgress', 3);
  return [...dom.window.document.querySelectorAll('a.wf-step[href]')].map((a) => a.getAttribute('href'));
}
const savedMesa = { jurisdiction: { geoType: 'county', geoid: '08077', countyFips: '08077' } };
const carried = railHrefs('?geoid=08031', savedMesa);
assert(carried.length >= 4, `the market analysis rail has its step links (${carried.length})`);
carried.forEach((h) => {
  if (/^select-jurisdiction\.html/.test(h)) assert(!/geoid=/.test(h), 'the picker link stays plain');
  else assert(/[?&]geoid=08031(&|#|$)/.test(h) && !/08077/.test(h), `${h} carries the page's place, not the saved county`);
});
assert(railHrefs('?fips=0828745&geoType=cdp', savedMesa).some((h) => /deal-calculator\.html\?geoType=cdp&geoid=0828745$/.test(h)),
  'a town or CDP link keeps its geography type');
assert(railHrefs('', savedMesa).every((h) => !/geoid=/.test(h)), 'with no place in the link, the rail is unchanged');
assert(railHrefs('?geoid=%22%3E%3Cscript%3E', savedMesa).every((h) => !/geoid=|script/i.test(h)), 'a value that is not a GEOID is ignored');
assert(railHrefs('?geoid=08031&geoType=evil', savedMesa).every((h) => !/evil/.test(h)), 'an unknown geography type is dropped');

// 4b. A place loaded on the page after arrival (the Scenario Builder's Load)
//     wins over the arrival URL, so the rail and the page's own Continue link
//     model the same place.
{
  const html = fs.readFileSync(path.join(ROOT, 'market-analysis.html'), 'utf8');
  const dom = new JSDOM(html, { url: 'http://127.0.0.1/market-analysis.html?geoid=08031', runScripts: 'outside-only' });
  dom.window.WorkflowState = { getActiveProject: () => savedMesa };
  dom.window.eval(wp);
  dom.window.WorkflowProgress.refreshSteps('maWorkflowProgress', 3);
  dom.window.WorkflowProgress.setPagePlace('08077', 'county');
  const after = [...dom.window.document.querySelectorAll('a.wf-step[href]')].map((a) => a.getAttribute('href'))
    .filter((h) => !/^select-jurisdiction/.test(h));
  assert(after.length >= 3 && after.every((h) => /geoid=08077/.test(h) && !/08031/.test(h)), `after a new place loads, the rail follows it: ${after.join(' ')}`);
  dom.window.WorkflowProgress.setPagePlace('x"><b>', 'county');
  assert([...dom.window.document.querySelectorAll('a.wf-step[href]')].every((a) => !/<b>/.test(a.getAttribute('href'))), 'a bad value is ignored');
}
const sbPage = fs.readFileSync(path.join(ROOT, 'hna-scenario-builder.html'), 'utf8');
assert(/scenario-builder:state[\s\S]{0,1500}WorkflowProgress\.setPagePlace\(geo\.geoid/.test(sbPage), 'the Scenario Builder tells the rail when it loads a place');

// 5. The Scenario Builder takes a ?geoid= link without a geoType (the hub pages
//    and this rail send those) instead of falling back to the saved place.
const sb = fs.readFileSync(path.join(ROOT, 'hna-scenario-builder.html'), 'utf8');
assert(/var requestedGeoid = urlParams\.get\('geoid'\) \|\| urlParams\.get\('fips'\);\s*if \(!requestedGeoid\) return false;/.test(sb),
  'the Scenario Builder no longer requires geoType in the link');
assert(/requestedGeoType = geoIndex\[requestedGeoid\]\.type/.test(sb), 'it takes the type from its own geography list');

console.log('workflow-rail-truthful: PASS');
