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
// late answer for an earlier site does not overwrite the newer one; (f) the run
// handler and fetch-helper read it.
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
  mode = 'ok';
  await P.init(map, FRUITA.lat, FRUITA.lon);
  assert.equal(P.loadState().state, 'ready');
  assert(P.getCount() > 0, 'a second load at the same site fills the picker');

  // (d) loading, and (e) a late answer for an earlier site is ignored
  P.clear(map);
  assert.deepEqual(P.loadState(), { state: 'idle' }, 'clear() resets the state');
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

  // (f) the page reads it
  const ui = fs.readFileSync(path.join(ROOT, 'js/pma-ui-controller.js'), 'utf8');
  assert(/picker\.loadState\(\)/.test(ui) && /SIGNIN_RAN_OUT/.test(ui) && /still loading/.test(ui),
    'Run Analysis says loading / sign-in ran out / loading again before "Tract picker is empty"');
  assert(ui.indexOf('picker.loadState ? picker.loadState()') < ui.lastIndexOf("alert('Tract picker is empty"),
    'the load check comes before the empty-picker alert');
  const fh = fs.readFileSync(path.join(ROOT, 'js/fetch-helper.js'), 'utf8');
  assert(/res\.status === 401 \|\| res\.status === 403/.test(fh) && /sign-in may have run out/.test(fh),
    'the data banner says the sign-in may have run out on a 401 or 403');

  console.log = quiet;
  console.log('pma-tract-picker-load-state: ok');
})().catch((e) => { console.log = quiet; console.error(e); process.exit(1); });
