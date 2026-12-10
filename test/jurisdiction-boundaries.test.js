#!/usr/bin/env node
'use strict';
// js/components/jurisdiction-boundaries.js draws county, town and CDP outlines
// on the HNA pages' maps and answers getBoundary() lookups. Its only HA test
// (geography-naming) moved to the member build with the market page on
// 8 Dec 2026, so this checks the public module directly, against the committed
// boundary files and a recording stand-in for Leaflet.
//
//   1. getBoundary finds Fruita (place), Clifton (CDP) and Mesa County in the
//      committed files, one fetch per file however many lookups.
//   2. Unknown ids, unknown types, a missing id, a feature with no polygon,
//      and a failed load all give null, never a guess.
//   3. attach draws counties at once, towns from zoom 9 and CDPs from zoom 10
//      (each in its own layer), follows zoom changes, and detach removes all.
//   4. Every HNA page that has a map loads the module before the controller.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const PLACES = JSON.parse(read('data/co-place-boundaries.geojson'));
const COUNTIES = JSON.parse(read('data/co-county-boundaries.json'));

function load({ files = { 'data/co-place-boundaries.geojson': PLACES, 'data/co-county-boundaries.json': COUNTIES }, fail = false } = {}) {
  const fetched = [];
  const warns = [];
  const win = {
    console: { log() {}, warn: (...a) => warns.push(a.join(' ')), error() {} },
    fetch: (url) => {
      fetched.push(url);
      if (fail) return Promise.reject(new Error('offline'));
      const body = files[url];
      return Promise.resolve({ ok: body !== undefined, json: () => Promise.resolve(body) });
    },
    Promise, Object, Array, String, WeakMap,
  };
  win.window = win;
  vm.createContext(win);
  vm.runInContext(read('js/components/jurisdiction-boundaries.js'), win, { filename: 'jurisdiction-boundaries.js' });
  return { JB: win.JurisdictionBoundaries, win, fetched, warns };
}

// A recording stand-in for Leaflet: enough of L.geoJSON and a map to see
// which layers are on the map at which zoom.
function fakeLeaflet(win) {
  win.L = {
    geoJSON(gj, opts) {
      const layer = {
        features: gj.features || [], style: opts.style,
        addTo(map) { map.layers.add(layer); return layer; },
        bringToBack() {},
      };
      return layer;
    },
  };
  return function fakeMap(zoom) {
    const handlers = {};
    return {
      zoom, layers: new Set(),
      getZoom() { return this.zoom; },
      hasLayer(l) { return this.layers.has(l); },
      removeLayer(l) { this.layers.delete(l); },
      on(ev, fn) { (handlers[ev] = handlers[ev] || []).push(fn); },
      off(ev, fn) { handlers[ev] = (handlers[ev] || []).filter((f) => f !== fn); },
      zoomTo(z) { this.zoom = z; (handlers.zoomend || []).forEach((fn) => fn()); },
      handlers,
    };
  };
}
const settle = () => new Promise((r) => setImmediate(r));
const geoidOf = (f) => String(f.properties.geoid || f.properties.GEOID);

const queue = [];
const test = (name, fn) => queue.push([name, fn]);

test('getBoundary finds a town, a CDP and a county in the committed files, fetching each file once', async () => {
  const { JB, fetched } = load();
  const fruita = await JB.getBoundary('place', '0828745');
  assert.ok(fruita, 'Fruita is in data/co-place-boundaries.geojson');
  assert.equal(geoidOf(fruita), '0828745');
  assert.ok(['Polygon', 'MultiPolygon'].includes(fruita.geometry.type));
  const clifton = await JB.getBoundary('cdp', '0815165');
  assert.ok(clifton, 'Clifton CDP is in the place file');
  assert.equal(geoidOf(clifton), '0815165');
  const mesa = await JB.getBoundary('county', '08077');
  assert.ok(mesa, 'Mesa County is in data/co-county-boundaries.json');
  assert.equal(geoidOf(mesa), '08077');
  await JB.getBoundary('place', '0845970');
  assert.equal(fetched.filter((u) => u === 'data/co-place-boundaries.geojson').length, 1, 'the place file is fetched once');
  assert.equal(fetched.filter((u) => u === 'data/co-county-boundaries.json').length, 1, 'the county file is fetched once');
});

test('unknown, untyped, empty and failed lookups are null, never a guess', async () => {
  const { JB } = load();
  assert.equal(await JB.getBoundary('place', '0899999'), null, 'an id not in the file');
  assert.equal(await JB.getBoundary('state', '08'), null, 'a type the module does not hold');
  assert.equal(await JB.getBoundary('place', ''), null, 'no id');
  const noPolygon = load({ files: {
    'data/co-place-boundaries.geojson': { type: 'FeatureCollection', features: [
      { properties: { geoid: '0800001' }, geometry: null },
      { properties: { geoid: '0800002' }, geometry: { type: 'Point', coordinates: [-105, 39] } },
      { properties: { geoid: '0800003' }, geometry: { type: 'Polygon', coordinates: [] } },
    ] } } });
  for (const id of ['0800001', '0800002', '0800003']) {
    assert.equal(await noPolygon.JB.getBoundary('place', id), null, id + ': a feature with no polygon is not a boundary');
  }
  const missing = load({ files: {} });
  assert.equal(await missing.JB.getBoundary('county', '08077'), null, 'an HTTP error gives null');
  const offline = load({ fail: true });
  assert.equal(await offline.JB.getBoundary('place', '0828745'), null, 'a failed fetch gives null');
  assert.ok(offline.warns.some((w) => /place fetch failed/.test(w)), 'and says so in the console');
});

test('attach draws counties at once, towns from zoom 9 and CDPs from zoom 10, and detach removes them', async () => {
  const { JB, win } = load();
  const makeMap = fakeLeaflet(win);
  const map = makeMap(7);
  const handle = JB.attach(map);
  await settle(); await settle();
  const layers = handle.getLayers();
  assert.ok(layers.countyLayer && map.hasLayer(layers.countyLayer), 'counties show at state zoom');
  assert.equal(layers.countyLayer.features.length, COUNTIES.features.length, 'every county is drawn');
  assert.ok(layers.placeLayer && layers.cdpLayer, 'towns and CDPs get separate layers');
  const cdps = PLACES.features.filter((f) => f.properties.type === 'cdp').length;
  assert.equal(layers.cdpLayer.features.length, cdps, 'every CDP is in the CDP layer');
  assert.equal(layers.placeLayer.features.length, PLACES.features.length - cdps, 'every other place is in the town layer');
  assert.equal(layers.cdpLayer.style.dashArray, '3 3', 'CDPs are drawn dashed, apart from towns');
  assert.ok(!map.hasLayer(layers.placeLayer) && !map.hasLayer(layers.cdpLayer), 'no town or CDP outlines at zoom 7');
  map.zoomTo(9);
  assert.ok(map.hasLayer(layers.placeLayer) && !map.hasLayer(layers.cdpLayer), 'towns from zoom 9, CDPs not yet');
  map.zoomTo(10);
  assert.ok(map.hasLayer(layers.placeLayer) && map.hasLayer(layers.cdpLayer), 'both at zoom 10');
  map.zoomTo(8);
  assert.ok(!map.hasLayer(layers.placeLayer) && !map.hasLayer(layers.cdpLayer), 'both leave again when zooming out');
  handle.detach();
  assert.equal(map.layers.size, 0, 'detach removes every outline');
  assert.equal((map.handlers.zoomend || []).length, 0, 'and its zoom handler');
});

test('options turn layers off, and no Leaflet means no attach, not an error', async () => {
  const { JB, win } = load();
  const makeMap = fakeLeaflet(win);
  const map = makeMap(12);
  const handle = JB.attach(map, { showCdps: false, showCounties: false });
  await settle(); await settle();
  const layers = handle.getLayers();
  assert.ok(!layers.countyLayer && !layers.cdpLayer, 'turned-off layers are not built');
  assert.ok(map.hasLayer(layers.placeLayer), 'towns still show at zoom 12');
  const bare = load();
  assert.equal(bare.JB.attach({}), undefined);
  assert.ok(bare.warns.some((w) => /no map or Leaflet/.test(w)));
});

test('every HNA page with a map loads the module before the HNA controller', () => {
  const pages = ['housing-needs-assessment.html', 'hna-who-lives-here.html', 'hna-what-housing-exists.html',
    'hna-what-households-can-afford.html', 'hna-where-its-heading.html', 'hna-what-to-do.html'];
  for (const page of pages) {
    const html = read(page);
    const at = html.indexOf('js/components/jurisdiction-boundaries.js');
    const ctl = html.indexOf('js/hna/hna-controller.js');
    assert.ok(at > 0, page + ' loads jurisdiction-boundaries.js');
    assert.ok(ctl < 0 || at < ctl, page + ' loads it before the controller that calls attach');
  }
  assert.match(read('js/hna/hna-controller.js'), /JurisdictionBoundaries\.attach\(/, 'the HNA controller still attaches the outlines');
});

(async () => {
  let failed = 0;
  for (const [name, fn] of queue) {
    try { await fn(); console.log('  PASS ' + name); }
    catch (e) { failed++; console.error('  FAIL ' + name + '\n' + e.stack); }
  }
  console.log(`jurisdiction-boundaries: ${queue.length - failed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})();
