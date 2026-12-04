'use strict';
// The fetch helper keeps no copy of data files in browser storage.
// It used to save each small file in localStorage ('_fh_' + path) for 24 h,
// keyed without the site build, so after a deploy a returning visitor kept
// seeing old figures for a day or more (paul, 4 Dec 2026). Now every call
// goes to the network (the browser's HTTP cache still applies), and copies
// saved by the old code are removed on load without touching saved work.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'js', 'fetch-helper.js'), 'utf8');

function load(seed) {
  const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/market-analysis.html', runScripts: 'outside-only' });
  const w = dom.window;
  w.console.error = w.console.warn = () => {};
  Object.entries(seed || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
  w.eval(SRC);
  assert.strictEqual(typeof w.safeFetchJSON, 'function', 'fetch helper did not load');
  return w;
}
function entry(data) { return JSON.stringify({ ts: Date.now(), data }); }

(async () => {
  // Old saved copies are removed on load; every other key is kept.
  const keep = {
    'coho.subjectProject.v1': '{"name":"kept"}',
    'pma_last_result_v1': '{"ts":1}',
    'coho-lab.projects': '[]',
    'coho-analytics-scheme': 'dark',
  };
  let w = load(Object.assign({ '_fh_data/big.json': entry('x'.repeat(300000)), '_fh_data/small.json': entry({ old: true }) }, keep));
  assert.strictEqual(w.localStorage.getItem('_fh_data/big.json'), null, 'an old large copy survived load');
  assert.strictEqual(w.localStorage.getItem('_fh_data/small.json'), null, 'an old small copy survived load');
  Object.entries(keep).forEach(([k, v]) => assert.strictEqual(w.localStorage.getItem(k), v, 'saved key ' + k + ' was touched'));

  // Each call fetches the current file and saves nothing.
  w = load();
  let version = 1, calls = 0;
  w.fetch = () => { calls++; return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ version }) }); };
  const first = await w.safeFetchJSON('data/small.json');
  assert.strictEqual(first.version, 1, 'the file was not returned to the caller');
  version = 2;
  const second = await w.safeFetchJSON('data/small.json');
  assert.strictEqual(second.version, 2, 'a later call returned an old copy instead of the current file');
  assert.strictEqual(calls, 2, 'a later call did not go to the network');
  for (let i = 0; i < w.localStorage.length; i++) {
    assert.ok(w.localStorage.key(i).indexOf('_fh_') !== 0, 'a data copy was saved: ' + w.localStorage.key(i));
  }
  console.log('fetch-helper-cache-size: PASS (no saved data copies; old copies cleared, saved work kept)');
})().catch((e) => { console.error('fetch-helper-cache-size: FAIL —', e.message); process.exit(1); });
