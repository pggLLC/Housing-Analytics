'use strict';

/**
 * The guided path follows the product being planned (docs/DEVELOPER-TRACKS.md).
 *
 * For-sale ownership swaps the two rental-only slots (the market study and the
 * deal calculator's rental mode) for the ownership tools; since the five steps
 * (4 Dec 2026) the other ownership tools are listed under the rail. Held here:
 *   1. With no product chosen the route is exactly the LIHTC route (STEPS), so
 *      nothing changes for anyone who never picks.
 *   2. Routing changes where a slot leads and what it is called, never its
 *      number or key, so completion and saved projects keep working.
 *   3. Agreement, not copy: every routed slot names a page that exists, with an
 *      anchor that exists, and its label is how the site nav names that page.
 *   4. The hard-coded rails in the pages follow the choice, except the slot
 *      for the page the reader is on.
 *   5. The next-step banner reads the same route as the rail.
 *   6. The chooser offers exactly the products the rail knows.
 *   7. Rental and for-sale keeps the LIHTC route and lists, for each slot the
 *      for-sale route reroutes, that same for-sale page beside it: on the
 *      rail, in the banner, and nowhere for the other products.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const railSrc = read('js/components/workflow-progress.js');
const bannerSrc = read('js/components/workflow-next-action.js');

function page(file, html) {
  const dom = new JSDOM(html || read(file), {
    url: 'https://cohoanalytics.com/' + file,
    runScripts: 'outside-only',
  });
  dom.window.eval(railSrc);
  return dom.window;
}

let failures = 0;
let bannerCheck = null;
function test(name, fn) {
  try { fn(); console.log('  ✓ ' + name); }
  catch (e) { failures += 1; console.log('  ✗ ' + name + ' — ' + e.message); }
}

console.log('\nGuided path: product routes');
console.log('='.repeat(62));

// The hub step bar's name for step n (hub/step-bar.js PATH, one step per line): the other surface step names must
// agree with.
const hubStepName = (n) => {
  const lines = read('hub/step-bar.js').split('\n');
  const at = lines.findIndex((l) => /var PATH = \[\s*$/.test(l));
  assert(at > -1, 'scan found the hub step list');
  // Comment lines inside the list don't count as steps.
  const steps = lines.slice(at + 1).filter((l) => !/^\s*\/\//.test(l));
  const m = /\['([^']+)'/.exec(steps[n - 1]);
  assert(m, 'hub step ' + n + ' has a name');
  return m[1];
};

test('no product chosen: the route is the LIHTC route', () => {
  const WP = page('index.html', '<!doctype html><main></main>').WorkflowProgress;
  assert.strictEqual(WP.getProduct(), null);
  assert.deepStrictEqual(WP.routeSteps().map((s) => [s.num, s.key, s.label, s.href]),
    WP.STEPS.map((s) => [s.num, s.key, s.label, s.href]));
  assert.deepStrictEqual(WP.stepsFor('middle-income-rental').map((s) => s.href), WP.STEPS.map((s) => s.href),
    'middle-income rental walks the LIHTC route');
});

test('for-sale reroutes slots 3 and 4 and keeps numbers and keys', () => {
  const win = page('index.html', '<!doctype html><main></main>');
  const WP = win.WorkflowProgress;
  assert.strictEqual(WP.setProduct('for-sale'), true);
  assert.strictEqual(WP.getProduct(), 'for-sale');
  const route = WP.routeSteps();
  assert.deepStrictEqual(Array.from(route, (s) => [s.num, s.key]), Array.from(WP.STEPS, (s) => [s.num, s.key]));
  assert.deepStrictEqual(Array.from(route.filter((s) => s.routed), (s) => s.num), [3, 4]);
  assert.strictEqual(WP.setProduct('condo-hotel'), false, 'an unknown product is refused');
  assert.strictEqual(WP.getProduct(), 'for-sale');
});

test('every routed slot opens a page and anchor that exist, named as the nav names it', () => {
  const WP = page('index.html', '<!doctype html><main></main>').WorkflowProgress;
  const nav = read('js/navigation.js');
  const navItems = [...nav.matchAll(/label:\s*"([^"]+)",\s*href:\s*"([^"]+)"/g)].map((m) => ({ label: m[1], href: m[2] }));
  const routed = WP.stepsFor('for-sale').filter((s) => s.routed);
  assert(routed.length >= 2, 'scan found the routed slots');
  routed.forEach((s) => {
    const [target, anchor] = s.href.split('#');
    const file = target.split('?')[0];
    assert(fs.existsSync(path.join(ROOT, file)), s.href + ': page exists');
    if (anchor) assert(read(file).includes('id="' + anchor + '"'), s.href + ': anchor exists');
    // An exact link first: the nav links the calculator twice, once per mode.
    const navItem = navItems.find((n) => n.href === s.href)
      || navItems.find((n) => (anchor && n.href.endsWith('#' + anchor)) || (!anchor && n.href === file));
    assert(navItem, s.href + ': the nav links this page');
    // Step 3 carries the step's own name on both routes (paul, 6 Dec 2026), so it agrees with the rail's STEPS and
    // the hub step bar rather than with the nav, which names the tool (AGENTS.md: pin the agreement, not the copy).
    if (s.key === 'market') {
      const canon = WP.STEPS.find((c) => c.num === s.num).label;
      assert.strictEqual(s.label, canon, 'routed step 3 "' + s.label + '" vs the rail\'s step "' + canon + '"');
      assert.strictEqual(hubStepName(s.num), canon, 'hub step bar step 3 "' + hubStepName(s.num) + '" vs the rail "' + canon + '"');
    } else assert(navItem.label.startsWith(s.label), 'rail "' + s.label + '" vs nav "' + navItem.label + '"');
  });
});

test('hard-coded rails follow the choice, except the page the reader is on', () => {
  const win = page('hna-what-to-do.html');
  const WP = win.WorkflowProgress;
  const doc = win.document;
  const label = (n) => doc.querySelector('#hnaWorkflowProgress .wf-step[data-step="' + n + '"] .wf-step__label').textContent.trim();
  const href = (n) => doc.querySelector('#hnaWorkflowProgress .wf-step[data-step="' + n + '"]').getAttribute('href');
  // Step 3 keeps the step's own name on both routes (paul, 6 Dec 2026); the address tells them apart. The name
  // agrees with the rail's STEPS and the hub step bar, not a pinned string.
  const step3 = WP.STEPS.find((s) => s.num === 3).label;
  assert.strictEqual(hubStepName(3), step3, 'the hub step bar names step 3 as the rail does');
  assert.strictEqual(label(3), step3, 'fixture: rental rail before any choice');
  assert.strictEqual(href(3), 'deal-market-analysis.html', 'fixture: step 3 opens the rental study');
  WP.setProduct('for-sale');
  assert.strictEqual(label(3), step3, 'the for-sale route keeps the step name');
  assert.strictEqual(href(3), 'for-sale-market-study.html');
  assert.strictEqual(label(4), 'For-sale deal calculator');
  // The canonical name is the rail's own STEPS (Codex P1 on HA #3211: agree with it, do not pin the wording).
  assert.strictEqual(label(2), WP.STEPS.find((s) => s.num === 2).label, 'the active slot is left alone');
  WP.setProduct('lihtc-rental');
  assert.strictEqual(label(3), step3, 'switching back restores the rental route');
  assert.strictEqual(href(3), 'deal-market-analysis.html');
});

test('the next-step banner reads the same route as the rail', () => {
  const win = page('hna-what-to-do.html', '<!doctype html><main><section class="hero"><h1>x</h1></section></main>');
  win.WorkflowState = { getProgress: () => ({ completedSteps: ['jurisdiction', 'hsa'] }) };
  win.WorkflowProgress.setProduct('for-sale');
  win.eval(bannerSrc);
  const steps = win.WorkflowNextAction.steps();
  assert.deepStrictEqual(steps.keys.map((k) => steps.urls[k]), win.WorkflowProgress.routeSteps().map((s) => s.href));
  win.WorkflowNextAction.render();
  const cta = win.document.querySelector('#workflowNextAction .wf-next-action__cta');
  assert(cta, 'banner renders a forward link');
  assert.strictEqual(cta.getAttribute('href'), 'for-sale-market-study.html');
  const step3 = win.WorkflowProgress.routeSteps().find((s) => s.num === 3).label;
  assert(cta.textContent.includes(step3), 'banner names step 3 as the rail does: "' + step3 + '"');
});

test('the chooser offers exactly the products the rail knows', () => {
  const WP = page('index.html', '<!doctype html><main></main>').WorkflowProgress;
  const html = read('select-jurisdiction.html');
  const offered = [...html.matchAll(/name="sjProduct" value="([^"]+)"/g)].map((m) => m[1]);
  assert.deepStrictEqual(offered.sort(), Array.from(WP.PRODUCTS, (p) => p.id).sort());
});

test('rental and for-sale keeps the LIHTC route and adds the for-sale pages beside it', () => {
  const WP = page('index.html', '<!doctype html><main></main>').WorkflowProgress;
  const mixed = WP.stepsFor('mixed');
  const forSale = WP.stepsFor('for-sale');
  assert.deepStrictEqual(Array.from(mixed, (s) => [s.num, s.key, s.label, s.href]),
    Array.from(WP.STEPS, (s) => [s.num, s.key, s.label, s.href]), 'the rental pages stay');
  const withCompanion = mixed.filter((s) => s.companion);
  assert.strictEqual(withCompanion.length, forSale.filter((s) => s.routed).length, 'scan found the companions');
  withCompanion.forEach((s) => {
    const f = forSale.find((x) => x.num === s.num);
    assert(f.routed, 'step ' + s.num + ' has a companion only where for-sale reroutes');
    assert.deepStrictEqual([s.companion.label, s.companion.href], [f.label, f.href], 'step ' + s.num);
  });
  ['lihtc-rental', 'middle-income-rental', 'for-sale'].forEach((p) =>
    assert(!WP.stepsFor(p).some((s) => s.companion), p + ' has no companions'));
});

test('the rail lists the companions and the ownership pages only while a product with homes for sale is chosen', () => {
  const win = page('hna-what-to-do.html');
  const WP = win.WorkflowProgress;
  const line = () => win.document.querySelector('#hnaWorkflowProgress .wf-companions');
  assert.strictEqual(line(), null, 'fixture: no line before any choice');
  WP.setProduct('mixed');
  assert(line(), 'line appears');
  const hrefs = Array.from(line().querySelectorAll('a'), (a) => a.getAttribute('href'));
  // The companions first, then the ownership pages with no step of their own since the five steps (4 Dec 2026).
  const also = ['hna-what-to-do.html#affordable-ownership-need-section', 'land-value.html'];
  also.forEach((h) => assert(fs.existsSync(path.join(ROOT, h.split('#')[0])), h + ': page exists'));
  assert(read('hna-what-to-do.html').includes('id="affordable-ownership-need-section"'), 'the ownership need anchor exists');
  assert.deepStrictEqual(hrefs, Array.from(WP.routeSteps().filter((s) => s.companion), (s) => s.companion.href).concat(also));
  assert.strictEqual(win.document.querySelector('#hnaWorkflowProgress .wf-step[data-step="3"] .wf-step__label').textContent.trim(),
    WP.STEPS.find((s) => s.num === 3).label, 'step 3 keeps its name');
  assert.strictEqual(win.document.querySelector('#hnaWorkflowProgress .wf-step[data-step="3"]').getAttribute('href'), 'deal-market-analysis.html', 'step 3 still opens the rental page');
  WP.setProduct('mixed');
  assert.strictEqual(win.document.querySelectorAll('#hnaWorkflowProgress .wf-companions').length, 1, 'not duplicated');
  WP.setProduct('lihtc-rental');
  assert.strictEqual(line(), null, 'line goes away');
});

test('the banner names the for-sale page beside the rental one', () => {
  const html = '<!doctype html><main><section class="hero"><h1>x</h1></section></main>';
  const make = (file) => {
    const win = page(file, html);
    win.WorkflowState = { getProgress: () => ({ completedSteps: ['jurisdiction', 'hsa'] }) };
    win.WorkflowProgress.setProduct('mixed');
    win.eval(bannerSrc);
    win.WorkflowNextAction.render();
    return win.document.querySelector('#workflowNextAction');
  };
  const study = WP0().stepsFor('mixed').find((s) => s.key === 'market');
  const onRental = make('deal-market-analysis.html');
  assert(onRental.querySelector('a[href="' + study.companion.href + '"]'), 'rental page links the for-sale study');
  const onStudy = make(study.companion.href);
  assert.match(onStudy.textContent, /Step 3 of 5/, 'the study page is step 3');
  assert(onStudy.querySelector('a[href="' + study.href + '"]'), 'study page links back to the rental page');
});

test('loading a saved project applies that project\'s route', () => {
  const dom = new JSDOM(read('hna-what-to-do.html'), { url: 'https://cohoanalytics.com/hna-what-to-do.html', runScripts: 'outside-only' });
  const win = dom.window;
  win.eval(read('js/workflow-state-core.js'));
  win.eval(read('js/workflow-state-api.js'));
  win.eval(railSrc);
  const WS = win.WorkflowState;
  const WP = win.WorkflowProgress;
  const label3 = () => win.document.querySelector('#hnaWorkflowProgress .wf-step[data-step="3"]').getAttribute('href');
  const rental = WS.newProject('Rental');
  WP.setProduct('lihtc-rental');
  const forSale = WS.newProject('For-sale');
  WP.setProduct('for-sale');
  assert.strictEqual(label3(), 'for-sale-market-study.html', 'fixture: the for-sale project is active');
  WS.loadProject(rental);
  assert.strictEqual(WP.getProduct(), 'lihtc-rental', 'fixture: the loaded project carries its product');
  assert.strictEqual(label3(), 'deal-market-analysis.html', 'the rail follows the loaded project');
  WS.loadProject(forSale);
  assert.strictEqual(label3(), 'for-sale-market-study.html');
  bannerCheck = { win, WS, rental, forSale };
});

// The banner wires its listeners on a deferred init, so this half waits a tick.
const pending = new Promise((resolve) => {
  if (!bannerCheck) return resolve();
  const { win, WS, rental, forSale } = bannerCheck;
  WS.loadProject(rental);
  win.eval(bannerSrc);
  setTimeout(() => {
    test('loading a saved project resets the banner\'s route', () => {
      assert.strictEqual(win.WorkflowNextAction.steps().urls.market, 'deal-market-analysis.html', 'fixture: rental project');
      WS.loadProject(forSale);
      assert.strictEqual(win.WorkflowNextAction.steps().urls.market, 'for-sale-market-study.html', 'the banner drops its cached route');
    });
    resolve();
  }, 0);
});

test('the ownership link opens the for-sale calculator page', () => {
  const WP = WP0();
  const deal = WP.stepsFor('for-sale').find((s) => s.key === 'deal');
  // The nav item that opens it is the one whose label the rail uses.
  const nav = [...read('js/navigation.js').matchAll(/label:\s*"([^"]+)",\s*href:\s*"([^"]+)"/g)]
    .filter((m) => m[1] === deal.label).map((m) => m[2]);
  assert.deepStrictEqual(nav, [deal.href], 'the nav item and the route open the same link');
  // The link opens the calculator's for-sale page, which is locked to ownership mode.
  assert.strictEqual(deal.href, 'for-sale-calculator.html', 'the route opens the for-sale calculator page');
  assert(/<html[^>]*data-dc-lock="ownership"/.test(read('for-sale-calculator.html')), 'the for-sale page is locked to ownership mode');
  const src = read('js/deal-calculator.js');
  const fn = src.match(/function applyModeFromUrl\(\) \{[\s\S]*?\n  \}\n/);
  assert(fn, 'calculator reads its mode from the URL');
  const mode = (search) => {
    const dom = new JSDOM('<input type="radio" name="dc-deal-mode" id="dc-mode-rental" value="rental" checked>'
      + '<input type="radio" name="dc-deal-mode" id="dc-mode-ownership" value="ownership">',
      { url: 'https://cohoanalytics.com/deal-calculator.html' + search, runScripts: 'outside-only' });
    let changed = 0;
    dom.window.document.getElementById('dc-mode-ownership').addEventListener('change', () => { changed += 1; });
    dom.window.eval(fn[0] + '; applyModeFromUrl();');
    return [dom.window.document.querySelector('input[name="dc-deal-mode"]:checked').value, changed];
  };
  // Older links still say ?mode=ownership; the calculator still hears it.
  assert.deepStrictEqual(mode('?mode=ownership'), ['ownership', 1], 'an old ?mode=ownership link opens ownership mode and the calculator hears it');
  assert.deepStrictEqual(mode(''), ['rental', 0], 'no parameter keeps rental');
  assert.deepStrictEqual(mode('?mode=condo'), ['rental', 0], 'an unknown mode keeps rental');
});

test('choosing a jurisdiction returns to a routed step, and only to one', () => {
  const back = (next) => {
    const dom = new JSDOM('<!doctype html><button id="sjContinueBtn">x</button>',
      { url: 'https://cohoanalytics.com/select-jurisdiction.html?next=' + encodeURIComponent(next), runScripts: 'outside-only' });
    dom.window.eval(railSrc);
    dom.window.eval(read('js/jurisdiction-selector.js'));
    return dom.window.JurisdictionSelector.returnTarget();
  };
  const WP = WP0();
  const targets = [];
  WP.PRODUCTS.forEach((p) => WP.stepsFor(p.id).forEach((s) => {
    if (s.routed) targets.push(s.href);
    if (s.companion) targets.push(s.companion.href);
  }));
  assert(targets.includes('for-sale-calculator.html'), 'scan found the for-sale calculator step');
  targets.forEach((href) => assert.strictEqual(back(href), href, href + ' is a step the route sends readers to'));
  assert.strictEqual(back('deal-calculator.html?mode=anything'), null, 'a query the route never uses is refused');
  assert.strictEqual(back('https://example.com/'), null);
});

test('a Next link\'s step=N follows a product change made on the picker', () => {
  const dom = new JSDOM('<!doctype html><button id="sjContinueBtn">x</button>',
    { url: 'https://cohoanalytics.com/select-jurisdiction.html?next=' + encodeURIComponent('deal-market-analysis.html') + '&step=3', runScripts: 'outside-only' });
  dom.window.eval(railSrc);
  dom.window.eval(read('js/jurisdiction-selector.js'));
  // The picker starts on DOMContentLoaded, which jsdom fires after this tick.
  dom.window.document.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
  assert.strictEqual(dom.window.JurisdictionSelector.returnTarget(), 'deal-market-analysis.html', 'rental: step 3 is the market study');
  dom.window.WorkflowProgress.setProduct('for-sale');
  const want = WP0().stepsFor('for-sale').find((s) => s.num === 3).href;
  assert.notStrictEqual(want, 'deal-market-analysis.html', 'fixture: for-sale replaces step 3');
  assert.strictEqual(dom.window.JurisdictionSelector.returnTarget(), want, 'after switching to for-sale, step 3 is the for-sale page');
  const label = WP0().stepsFor('for-sale').find((s) => s.num === 3).label;
  assert.strictEqual(dom.window.document.getElementById('sjContinueBtn').textContent, 'Continue to ' + label + ' \u2192', 'the button names the page it now opens');
});

test('the banner follows the calculator\'s mode, however it was set', () => {
  // A restored share link sets the mode without ?mode=ownership in the URL.
  const win = page('deal-calculator.html', '<!doctype html><main><section class="hero"><h1>x</h1></section></main>');
  win.WorkflowState = { getProgress: () => ({ completedSteps: ['jurisdiction', 'hsa', 'market', 'scenario'] }) };
  win.WorkflowProgress.setProduct('mixed');
  win.eval(bannerSrc);
  win.WorkflowNextAction.render();
  const deal = WP0().stepsFor('mixed').find((s) => s.key === 'deal');
  const links = () => Array.from(win.document.querySelectorAll('#workflowNextAction a'), (a) => a.getAttribute('href'));
  assert(links().includes(deal.companion.href), 'rental mode offers the ownership calculator');
  // What the calculator does on a mode change (deal-calculator.js updateDealModeUi).
  const fn = read('js/deal-calculator.js').match(/var page = isOwnership[\s\S]*?\n    \}\n/);
  assert(fn, 'the calculator declares its mode to the guided path');
  win.eval('(function (isOwnership) {' + fn[0] + '})(true)');
  win.WorkflowNextAction.render();
  assert(links().includes(deal.href), 'ownership mode links back to the rental calculator');
  assert(!links().includes(deal.companion.href), 'and no longer offers itself');
});

function WP0() { return page('index.html', '<!doctype html><main></main>').WorkflowProgress; }

pending.then(() => {
  if (failures) { console.log('\n' + failures + ' failed'); process.exit(1); }
  console.log('\nAll product-route checks passed');
});
