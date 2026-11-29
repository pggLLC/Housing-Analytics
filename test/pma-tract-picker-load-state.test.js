#!/usr/bin/env node
'use strict';
// An empty tract picker is not always one the reader has to fill (paul, 29 Nov
// 2026: "TRACK PICKER IS EMPTY?"). On the member site a sign-in that runs out
// while the page is open answers the tract files with the sign-in page, and
// Run Analysis used to say "click census tracts" for a map that never drew.
// PMATractPicker.loadState() now says how the last load went, so the page can
// say "still loading", "sign-in ran out" or "loading again". Checks: (a) a 401
// is a failed load marked signin; (b) a page served for a data file is too;
// (c) any other failure is failed, not signin, and a second init at the same
// site loads; (d) loading is reported while the files are on the way; (e) a
// late answer for an earlier site does not overwrite the newer one; (f) in
// jsdom, Run Analysis on an empty picker stops in every state, starts the load
// again only after a failure that was not the sign-in, and its sign-in alert
// agrees with the line under the score; fetch-helper's banner gives sign-in
// advice on 401/403 only. Copy is not pinned (AGENTS.md, Guards).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));

global.window = global;
global.localStorage = { _s: {}, getItem(k) { return this._s[k] || null; }, setItem(k, v) { this._s[k] = v; }, removeItem(k) { delete this._s[k]; } };
const files = {};
let mode = 'ok';
let hold = null;
const okRes = (url) => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: () => Promise.resolve(files[url] = files[url] || read(url)) });
global.fetch = (url) => {
  const tracts = /tract_boundaries_co\.geojson/.test(url);
  if (tracts && mode === '401') return Promise.resolve({ ok: false, status: 401, headers: { get: () => 'text/html' } });
  if (tracts && mode === 'html') return Promise.resolve({ ok: true, status: 200, headers: { get: () => 'text/html; charset=utf-8' }, json: () => Promise.reject(new SyntaxError('<')) });
  if (tracts && mode === 'bad') return Promise.resolve({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: () => Promise.resolve({ features: {} }) });
  if (tracts && mode === '503') return Promise.resolve({ ok: false, status: 503, headers: { get: () => '' } });
  if (tracts && mode === 'hold') return new Promise((resolve) => { hold = () => resolve(okRes(url)); });
  return Promise.resolve(okRes(url));
};
global.L = {
  geoJSON(fc, opts) {
    const layers = [];
    const group = { eachLayer: (fn) => layers.forEach(fn), addTo() { return group; } };
    fc.features.forEach((feature) => {
      const layer = { feature, on() {}, setStyle() {}, bindTooltip() {} };
      opts.onEachFeature(feature, layer);
      layers.push(layer);
    });
    return group;
  },
  polyline: () => ({}),
  layerGroup: () => ({ addTo() { return this; } }),
  DomEvent: { stopPropagation() {} }
};
const map = { removeLayer() {} };
require(path.join(ROOT, 'js/pma-tract-picker.js'));
const P = global.PMATractPicker;
const quiet = console.log; console.log = () => {};
const FRUITA = { lat: 39.16707, lon: -108.71178 };
const BAYFIELD = { lat: 37.23419, lon: -107.59467 };

// Load js/pma-ui-controller.js in jsdom with a stub picker in each load state, place the site, press Run Analysis and
// record the alert, any picker.init calls, any run, and the line under the score after the failure handler.
async function runPage() {
  const { JSDOM } = require('jsdom');
  const src = fs.readFileSync(path.join(ROOT, 'js/pma-ui-controller.js'), 'utf8');
  const states = {
    idle: { state: 'idle' }, ready: { state: 'ready', lat: 1, lon: 1 }, loading: { state: 'loading', lat: 1, lon: 1 },
    signin: { state: 'failed', lat: 1, lon: 1, signin: true }, retry: { state: 'failed', lat: 1, lon: 1, signin: false }
  };
  const out = {};
  for (const [k, st] of Object.entries(states)) {
    const dom = new JSDOM('<!doctype html><body><div id="pmaScoreTier"></div><div id="pmaScoreBoundary"></div>' +
      '<div id="pmaScoreCircle"></div><span id="pmaSiteCoords">39.16707, -108.71178</span>' +
      '<input id="pmaProposedUnits" value="40"><button id="pmaRunBtn"></button></body>',
      { url: 'http://localhost/deal-market-analysis.html', runScripts: 'outside-only' });
    const w = dom.window;
    w.console.log = w.console.warn = w.console.error = w.console.info = () => {};
    const r = { alert: null, inits: [], ran: 0 };
    w.alert = (m) => { r.alert = r.alert || m; };
    w.confirm = () => false;
    let failInit = null;
    w.PMATractPicker = {
      getSelectedGeoids: () => [], getCount: () => 0, loadState: () => st, getRationale: () => '',
      init: (map, lat, lon) => { r.inits.push([lat, lon]); return new Promise((res, rej) => { failInit = rej; }); }
    };
    w.PMAEngine = { _map: () => ({}), runAnalysis: () => { r.ran++; } };
    w.eval(src);
    w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
    w.document.getElementById('pmaRunBtn').click();
    // The line under the score for the same failure, as the picker's failure handler writes it.
    if (st.state === 'failed') {
      const keep = w.PMATractPicker.loadState;
      w.PMATractPicker.loadState = () => st;
      w.PMATractPicker.init = () => Promise.reject(Object.assign(new Error('x'), { signin: st.signin }));
      w.PMAUIController.beginTractPma(39.16707, -108.71178);
      await new Promise((res) => setTimeout(res, 0));
      r.tier = w.document.getElementById('pmaScoreTier').textContent;
      w.PMATractPicker.loadState = keep;
    }
    r.window = w;
    out[k] = r;
  }
  return out;
}

async function bannerFor(codes) {
  const { JSDOM } = require('jsdom');
  const src = fs.readFileSync(path.join(ROOT, 'js/fetch-helper.js'), 'utf8');
  const out = {};
  for (const code of codes) {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/x.html', runScripts: 'outside-only' });
    const w = dom.window;
    w.console.error = () => {};
    w.setTimeout = (fn) => { fn(); return 0; };
    w.fetch = () => code === 'net' ? Promise.reject(new TypeError('Failed to fetch'))
      : Promise.resolve({ ok: false, status: code, json: () => Promise.resolve({}) });
    w.eval(src);
    await w.safeFetchJSON('data/x.json').catch(() => null);
    out[code] = (w.document.getElementById('_fetch-error-banner') || {}).textContent;
  }
  return out;
}

(async () => {
  assert.deepEqual(P.loadState(), { state: 'idle' }, 'idle before any load');

  // (a) 401: the member sign-in ran out
  mode = '401';
  await assert.rejects(P.init(map, FRUITA.lat, FRUITA.lon));
  assert.deepEqual(P.loadState(), { state: 'failed', lat: FRUITA.lat, lon: FRUITA.lon, signin: true });
  assert.equal(P.getCount(), 0);
  assert.equal(P.readyAt(), null);

  // (b) the sign-in page served in place of a data file
  mode = 'html';
  await assert.rejects(P.init(map, FRUITA.lat, FRUITA.lon));
  assert.equal(P.loadState().signin, true, 'an HTML answer is read as the sign-in page');

  // (c) any other failure: failed, not signin; the files are tried again next time
  mode = '503';
  await assert.rejects(P.init(map, FRUITA.lat, FRUITA.lon));
  assert.deepEqual(P.loadState(), { state: 'failed', lat: FRUITA.lat, lon: FRUITA.lon, signin: false });
  // a file that loads but cannot be drawn is a failed load too, not one still loading
  mode = 'bad';
  await assert.rejects(P.init(map, FRUITA.lat, FRUITA.lon));
  assert.deepEqual(P.loadState(), { state: 'failed', lat: FRUITA.lat, lon: FRUITA.lon, signin: false });
  delete require.cache[require.resolve(path.join(ROOT, 'js/pma-tract-picker.js'))];
  require(path.join(ROOT, 'js/pma-tract-picker.js'));
  const P2 = global.PMATractPicker;
  mode = 'ok';
  await P2.init(map, FRUITA.lat, FRUITA.lon);
  assert.equal(P2.loadState().state, 'ready');
  assert(P2.getCount() > 0, 'a second load at the same site fills the picker');

  // (d) loading, and (e) a late answer for an earlier site is ignored
  P2.clear(map);
  assert.deepEqual(P2.loadState(), { state: 'idle' }, 'clear() resets the state');
  // The boundaries are cached after the first good load, so drop the cache by reloading the module.
  delete require.cache[require.resolve(path.join(ROOT, 'js/pma-tract-picker.js'))];
  require(path.join(ROOT, 'js/pma-tract-picker.js'));
  const Q = global.PMATractPicker;
  mode = 'hold';
  const first = Q.init(map, FRUITA.lat, FRUITA.lon).catch(() => null);
  assert.equal(Q.loadState().state, 'loading', 'loading while the files are on the way');
  const release = hold;
  mode = 'ok';
  const second = Q.init(map, BAYFIELD.lat, BAYFIELD.lon).catch(() => null);
  assert.equal(Q.loadState().lat, BAYFIELD.lat, 'the newer site is the one reported');
  release();
  await Promise.all([first, second]);
  assert.equal(Q.loadState().lat, BAYFIELD.lat, 'the earlier site, answering late, does not take over');

  // (f) Run Analysis with an empty picker, in jsdom against js/pma-ui-controller.js: what it does in each load state.
  // The copy is the page's choice; what is pinned is the behaviour (which state stops the run, which one starts the
  // load again at the site) and one agreement: the alert for a sign-in that ran out says the same as the line the page
  // writes under the score for that failure, so the two places cannot tell the reader different things.
  console.log = quiet;
  const runs = await runPage();
  const empty = runs.idle.alert;
  assert(empty && runs.ready.alert === empty, 'an empty picker that loaded (or never started) keeps the "add tracts" alert');
  for (const k of ['loading', 'signin', 'retry']) {
    assert(runs[k].alert && runs[k].alert !== empty, k + ': Run Analysis says something other than "add tracts"');
    assert.equal(runs[k].ran, 0, k + ': nothing runs on an empty picker');
  }
  assert.notEqual(runs.loading.alert, runs.signin.alert);
  assert.notEqual(runs.signin.alert, runs.retry.alert);
  assert.deepEqual(runs.retry.inits, [[39.16707, -108.71178]], 'a failed load that was not the sign-in is started again at the site');
  assert.deepEqual(runs.loading.inits, [], 'a load still on its way is left to finish');
  assert.deepEqual(runs.signin.inits, [], 'a sign-in that ran out is not retried (it would fail the same way)');
  assert.equal(runs.signin.alert, runs.signin.tier, 'the sign-in alert and the line under the score say the same thing');
  assert(runs.signin.tier && runs.signin.tier !== runs.retry.tier, 'the line under the score names the sign-in only when that was the cause');

  // fetch-helper: a 401 or 403 data file gets the sign-in advice in the banner; any other failure keeps the default.
  // 'net' is a fetch that never answers (offline, or blocked on the way to the sign-in host).
  const banners = await bannerFor([401, 403, 500, 'net']);
  assert(banners[401] && banners[500], 'each failure shows a banner');
  assert.equal(banners[401], banners[403], '401 and 403 read the same');
  assert.equal(banners[500], banners.net, 'a server error and a lost connection read the same, as before');
  assert.notEqual(banners[401], banners[500], 'a sign-in failure is not reported as a plain data error');

  console.log('pma-tract-picker-load-state: ok');
})().catch((e) => { console.log = quiet; console.error(e); process.exit(1); });
