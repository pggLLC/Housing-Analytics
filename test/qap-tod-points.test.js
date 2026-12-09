'use strict';

// The ½-mile TOD panel on market-analysis.html quotes CHFA QAP transit points.
// Those figures must agree with the QAP text the repo actually holds
// (data/audit/chfa-qap-watch.json), not with whatever the copy said last. The
// 2027–28 Third Draft is a redline of the adopted plan, so the criterion reads
// "b. Three Five points …": the struck word is the adopted figure and the
// inserted word is the proposed one. Reword the copy freely — change a number
// on one side only and this fails. (#1937 Phase 0)

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

// ── 1. What the QAP text says ─────────────────────────────────────────────
const watch = JSON.parse(read('data/audit/chfa-qap-watch.json'));
const qapDoc = (watch.documents || []).find((d) => /QAP/i.test(d.title || '') && !/summary|presentation/i.test(d.title || ''));
assert.ok(qapDoc && qapDoc.text, 'chfa-qap-watch.json holds no QAP plan text to check against');
const qapText = qapDoc.text.replace(/\s+/g, ' ');

const todMatch = qapText.match(/b\.\s+([A-Za-z]+)(?:\s+([A-Za-z]+))?\s+points may be earned for proposed projects located at an existing or planned (?:TOC or )?TOD site/);
assert.ok(todMatch, 'TOD Project Location criterion not found in the QAP text — the scan found nothing to check');
const w1 = WORDS[todMatch[1].toLowerCase()];
const w2 = todMatch[2] ? WORDS[todMatch[2].toLowerCase()] : undefined;
assert.ok(Number.isInteger(w1), 'TOD points word not recognised: ' + todMatch[1]);
// Redline ("Three Five") → adopted, proposed. A single word means the plan
// was adopted as written and there is no separate proposal.
const qapAdopted = w1;
const qapDraft = Number.isInteger(w2) ? w2 : w1;

const sectionMatch = qapText.match(/Projects in non-metro counties[^.]*?\(must meet requirements of Section (5\.B\.\d+\.[a-z])/);
assert.ok(sectionMatch, 'non-metro county priority not found in the QAP text');
const qapRuralSection = '§' + sectionMatch[1];

// ── 2. What the code says ─────────────────────────────────────────────────
// The market page and engine (js/market-analysis.js, its QAP_TOD constant and TOD panel) are member code since
// 8 Dec 2026: those checks run in the member build. The QAP reading, shared copy, js/ scan and transit zone run here.
const { readIfHere, fullHere } = require('./helpers/member-code');
const maSrc = readIfHere('js/market-analysis.js');
let codeAdopted, codeDraft, codeRural;
if (maSrc) {
const constBlock = maSrc.match(/var QAP_TOD = \{([\s\S]*?)\};/);
assert.ok(constBlock, 'QAP_TOD constant missing from js/market-analysis.js');
const field = (name) => {
  const m = constBlock[1].match(new RegExp(name + ':\\s*([^,\\n]+)'));
  assert.ok(m, 'QAP_TOD.' + name + ' missing');
  return m[1].trim().replace(/^'|'$/g, '');
};
codeAdopted = Number(field('adoptedPoints'));
codeDraft = Number(field('draftPoints'));
codeRural = field('ruralSection');

assert.equal(codeAdopted, qapAdopted, `QAP_TOD.adoptedPoints (${codeAdopted}) disagrees with the QAP text (${qapAdopted})`);
assert.equal(codeDraft, qapDraft, `QAP_TOD.draftPoints (${codeDraft}) disagrees with the QAP text (${qapDraft})`);
assert.equal(codeRural, qapRuralSection, `QAP_TOD.ruralSection (${codeRural}) disagrees with the QAP text (${qapRuralSection})`);

// The panel builds its copy from QAP_TOD; no literal points figure may bypass it.
assert.doesNotMatch(maSrc, /['"][^'"\n]*\b\d+ CHFA (?:QAP )?(?:pts|points)\b/,
  'js/market-analysis.js hardcodes a CHFA points figure instead of reading QAP_TOD');
}

// Static copy that cannot read the constant must quote the same figures:
// every "N pts" / "N QAP points" / "proposes N" in it must be the adopted or
// proposed figure, and each figure must appear at least once.
function checkCopy(label, text) {
  const nums = [];
  for (const m of text.matchAll(/\b(\d+)\s+(?:CHFA\s+)?(?:QAP\s+)?(?:pts|points)\b|\(?(\d+)\s+proposed\)?|proposes\s+(\d+)/g)) {
    nums.push(Number(m[1] || m[2] || m[3]));
  }
  assert.ok(nums.length > 0, `${label}: no points figure found — the scan found nothing to check`);
  for (const n of nums) {
    assert.ok(n === qapAdopted || n === qapDraft, `${label} quotes ${n} points; the QAP text says ${qapAdopted} (adopted) / ${qapDraft} (proposed)`);
  }
  assert.ok(nums.includes(qapAdopted), `${label} does not show the adopted figure (${qapAdopted})`);
  assert.ok(nums.includes(qapDraft), `${label} does not show the proposed figure (${qapDraft})`);
}
const html = fullHere('market-analysis.html');
if (html) {
  const todCard = html.slice(html.indexOf('id="pmaTodPanel"'), html.indexOf('id="pmaTodContent"'));
  assert.ok(todCard.length > 0, 'TOD panel not found in market-analysis.html');
  checkCopy('market-analysis.html TOD panel', todCard);
}
const glossarySrc = read('js/components/inline-glossary.js');
const todGloss = (glossarySrc.match(/'TOD':\s*'([^']*)'/) || [])[1];
assert.ok(todGloss, 'TOD entry missing from inline glossary');
checkCopy('inline glossary TOD entry', todGloss);

// ── 3. The fallback stop search actually searches ─────────────────────────
// The TOD panel fallback once called getNearestByType('transit_stop', lat,
// lon, r) — type first, against a (lat, lon, type) signature — so it always
// returned null and counted 0. No caller may pass a string first again.
const jsFiles = [];
(function walk(dir) {
  for (const ent of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = path.join(dir, ent.name);
    if (ent.isDirectory()) { if (ent.name !== 'vendor') walk(rel); } else if (ent.name.endsWith('.js')) jsFiles.push(rel);
  }
})('js');
assert.ok(jsFiles.length > 50, 'js/ scan found too few files to be meaningful');
for (const f of jsFiles) {
  assert.doesNotMatch(read(f), /\.(?:getNearestByType|getWithinRadius)\(\s*['"]/, `${f} passes the amenity type first`);
}
// The first source must be the unscoped statewide stop cache, not the map
// layer, which _scopeToSite trims to the previous analysis site.
if (maSrc) {
  const todFn = (maSrc.match(/function _highlightTodTransit[\s\S]*?\n  \}\n/) || [])[0];
  assert.ok(todFn, '_highlightTodTransit not found');
  assert.match(todFn, /_rawLayerData\['transitStops'\]/, 'TOD check does not read the statewide stop cache');
  assert.doesNotMatch(todFn, /_mapLayers\['transitStops'\]/, 'TOD check reads the site-scoped map layer');

  const sandbox = { window: {}, console: { log() {}, warn() {} } };
  vm.createContext(sandbox);
  vm.runInContext(read('js/data-connectors/osm-amenities.js'), sandbox);
  const A = sandbox.window.OsmAmenities;
  assert.equal(A.getWithinRadius(39.74, -104.99, 'transit_stop', 0.5), null, 'unloaded data must return null, not an empty list');
  A.loadAmenities([
    { type: 'transit_stop', name: 'Near', lat: 39.7400, lon: -104.9900 },
    { type: 'transit_stop', name: 'Mid', lat: 39.7440, lon: -104.9900 },
    { type: 'transit_stop', name: 'Far', lat: 39.8000, lon: -104.9900 },
    { type: 'grocery', name: 'Shop', lat: 39.7401, lon: -104.9900 }
  ]);
  const hits = A.getWithinRadius(39.7401, -104.9900, 'transit_stop', 0.5);
  assert.deepEqual(Array.from(hits, (h) => h.name), ['Near', 'Mid'], 'expected the two stops inside ½ mile, nearest first');
  assert.deepEqual(Array.from(A.getWithinRadius(40.5, -106.0, 'transit_stop', 0.5)), [], 'a real search with no hits returns an empty list');
  assert.equal(A.getNearestByType(39.7401, -104.99, 'transit_stop').name, 'Near');
}

console.log(`qap-tod-points: QAP ${qapAdopted}→${qapDraft} pts, rural ${qapRuralSection}; ${jsFiles.length} js files scanned — OK`);

// Exercise the real panel and fetch callback: OSM's unclassified legacy
// fallback cannot establish statewide coverage or reintroduce private stops.
//
// #1961: the TOD distance is thiz-map-status.json's, read through
// TransitZone.qapTodDistance, and every result the panel gives carries that
// helper's straight-line / walking disclosure. The disclosure is compared
// with the helper's output for the status file in force, never with a copy.
const TZ = require('../js/transit-zone.js');
const mapStatus = JSON.parse(read('data/policy/thiz-map-status.json'));
const tod = TZ.qapTodDistance(mapStatus);
assert.ok(tod, 'thiz-map-status.json has no readable qap_tod_distance');
async function checkTodPanel() {
  const elements = { pmaTodPanel: { style: {} }, pmaTodContent: { innerHTML: '' } };
  const layer = { addTo() { return this; } };
  const marker = { bindTooltip() { return this; }, addTo() { return this; } };
  const markerOptions = [];
  const rings = [];
  let rejectFetch;
  let requests = 0;
  let fallbackCalls = 0;
  let legacyHits = [];
  // The zone gate (#1947) is re-rendered by the same fetch handlers; it is
  // defined outside the slice run here, so record its calls instead.
  const gateCalls = [];
  const ctx = {
    _renderTransitZoneGate: (lat, lon) => gateCalls.push([lat, lon]),
    _tzStopsFailed: false,
    _tzMapStatus: mapStatus,
    _tzMapStatusState: 'ok',
    window: {
      TransitZone: TZ,
      L: { layerGroup: () => layer, circleMarker: (latlng, options) => { markerOptions.push(options); return marker; },
           circle: (latlng, options) => { const ring = { options, tip: null, bindTooltip(t) { this.tip = t; return this; }, addTo() { return this; } };
             rings.push(ring); return ring; } },
      DataService: { getJSON() { requests++; return new Promise((_, reject) => { rejectFetch = reject; }); } },
      OsmAmenities: { getWithinRadius() { fallbackCalls++; return legacyHits; } }
    },
    document: { getElementById: id => elements[id] },
    console: { warn() {} },
    map: { removeLayer() {} }, todMarkers: null, todCircle: null, _rawLayerData: {},
    siteLatLng: { lat: 39.74, lon: -104.99 },
    LAYER_CONFIG: { transitStops: { src: layerSrcForTest() } },
    _siteCountyFips: () => '08031', isRuralCountyFips: () => false,
    QAP_TOD: { adoptedPoints: codeAdopted, draftPoints: codeDraft, ruralSection: codeRural },
    QAP_TOD_POINTS_LABEL: 'QAP',
  };
  vm.createContext(ctx);
  const haversineFn = (maSrc.match(/function haversine\([\s\S]*?\n  \}/) || [])[0];
  assert.ok(haversineFn, 'real distance calculation was not found');
  const requestStart = maSrc.indexOf('var _todStopsRequested =');
  const requestEnd = maSrc.indexOf('/* ── Buffer selector', requestStart);
  assert.ok(requestStart >= 0 && requestEnd > requestStart, 'TOD request and rendering functions were not found');
  vm.runInContext(haversineFn + '\n' + maSrc.slice(requestStart, requestEnd), ctx);
  const render = () => ctx._highlightTodTransit(39.74, -104.99);
  assert.equal(render(), 0);
  assert.match(elements.pmaTodContent.innerHTML, /unavailable/i);
  assert.match(elements.pmaTodContent.innerHTML, /not been checked/i);
  assert.equal(fallbackCalls, 0);
  rejectFetch(new Error('fixture network failure'));
  await new Promise(resolve => setImmediate(resolve));
  assert.match(elements.pmaTodContent.innerHTML, /could not be loaded/i);
  assert.match(elements.pmaTodContent.innerHTML, /not been checked/i);
  assert.equal(requests, 1, 'failed fetch must not trigger a retry loop');
  assert.equal(ctx._tzStopsFailed, true, 'a failed stop fetch must mark the zone gate unavailable');
  assert.deepEqual(gateCalls, [[39.74, -104.99]], 'a failed stop fetch must re-render the zone gate for the site');

  const stop = properties => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [-104.99, 39.74] }, properties });
  const privateStop = stop({ name: 'Private pickup', operator: 'private_shuttle', reliability: 'confirmed' });
  legacyHits = [{ lat: 39.74, lon: -104.99, name: 'Private pickup' }];
  ctx._rawLayerData.transitStops = { features: [privateStop] };
  assert.equal(render(), 0, 'private-only site must not qualify through the legacy fallback');
  assert.equal(fallbackCalls, 0);
  assert.doesNotMatch(elements.pmaTodContent.innerHTML, /Possible TOD|Likely TOD/);
  ctx._rawLayerData.transitStops.features.push(stop({ name: 'Mapped public stop', operator: 'public', reliability: 'unconfirmed' }));
  assert.equal(render(), 1);
  assert.match(elements.pmaTodContent.innerHTML, /unconfirmed stop only/i);
  ctx._rawLayerData.transitStops.features.push(stop({ name: 'Agency stop', operator: 'public', reliability: 'confirmed' }));
  assert.equal(render(), 2);
  assert.match(elements.pmaTodContent.innerHTML, /Likely TOD/);
  assert.equal(markerOptions.length, 3, 'only public stops draw TOD markers');
  assert.ok(markerOptions.every(options => options.pane === 'pointsPane'), 'TOD markers stay above polygon fills');

  // Every result branch carries the shared disclosure: unconfirmed-only,
  // likely, and both "no stop found" branches (metro and rural).
  const disclosed = (what) => {
    const d = elements.pmaTodContent.innerHTML.match(/<span data-tod-disclosure>([^<]*)<\/span>/);
    assert.ok(d, `${what}: the TOD result has no disclosure`);
    return d[1];
  };
  assert.equal(disclosed('likely'), tod.disclosure);
  ctx._rawLayerData.transitStops = { features: [stop({ name: 'Mapped public stop', operator: 'public', reliability: 'unconfirmed' })] };
  assert.equal(render(), 1);
  assert.match(elements.pmaTodContent.innerHTML, /unconfirmed stop only/i);
  assert.equal(disclosed('unconfirmed only'), tod.disclosure);
  const far = { type: 'Feature', geometry: { type: 'Point', coordinates: [-104.90, 39.74] }, properties: { name: 'Far', operator: 'public', reliability: 'confirmed' } };
  ctx._rawLayerData.transitStops = { features: [far] };
  assert.equal(render(), 0);
  assert.match(elements.pmaTodContent.innerHTML, new RegExp('No transit stop found within ' + tod.label));
  assert.equal(disclosed('no stop found'), tod.disclosure);
  ctx.isRuralCountyFips = () => true;
  assert.equal(render(), 0);
  assert.match(elements.pmaTodContent.innerHTML, /Rural site/);
  assert.equal(disclosed('rural, no stop found'), tod.disclosure);
  ctx.isRuralCountyFips = () => false;

  // The distance is the data's: a stop just inside it counts, just outside
  // it does not.
  const at = (miles) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [-104.99 + (miles * 1609.344) / (111320 * Math.cos(39.74 * Math.PI / 180)), 39.74] },
    properties: { name: 'Edge', operator: 'public', reliability: 'confirmed' } });
  ctx._rawLayerData.transitStops = { features: [at(tod.miles * 0.98)] };
  assert.equal(render(), 1, 'a stop just inside the data\'s TOD distance was not counted');
  ctx._rawLayerData.transitStops = { features: [at(tod.miles * 1.02)] };
  assert.equal(render(), 0, 'a stop just outside the data\'s TOD distance was counted');

  // Change the measure in the status file: the rendered text follows it.
  const walked = JSON.parse(JSON.stringify(mapStatus));
  walked.qap_tod_distance.method = 'walking';
  const after = TZ.qapTodDistance(walked);
  assert.notEqual(after.disclosure, tod.disclosure, 'fixture: the method change did not change the disclosure');
  ctx._tzMapStatus = walked;
  ctx._rawLayerData.transitStops = { features: [far] };
  render();
  assert.equal(disclosed('after a method change'), after.disclosure);

  // The ring is drawn at the data's distance, with the disclosure on it.
  ctx._tzMapStatus = mapStatus;
  ctx._drawTodRing(39.74, -104.99);
  assert.equal(rings.length, 1);
  assert.equal(rings[0].options.radius, tod.meters, 'the TOD ring is not the data\'s distance');
  assert.ok(rings[0].tip.includes(tod.disclosure), 'the TOD ring tooltip drops the disclosure');

  // No readable distance: no ring, no count, and the panel says why —
  // never a result from a fallback distance.
  ctx.todCircle = null;
  for (const [state, status, re] of [['loading', null, /still loading/], ['failed', null, /could not be read/],
    ['ok', Object.assign({}, mapStatus, { qap_tod_distance: undefined }), /could not be read/]]) {
    ctx._tzMapStatusState = state;
    ctx._tzMapStatus = status;
    ctx._rawLayerData.transitStops = { features: [at(0.01)] };
    const before = rings.length;
    ctx._drawTodRing(39.74, -104.99);
    assert.equal(rings.length, before, `${state}: a TOD ring was drawn without a distance`);
    assert.equal(render(), 0, `${state}: stops were counted without a distance`);
    assert.match(elements.pmaTodContent.innerHTML, /unavailable/i);
    assert.match(elements.pmaTodContent.innerHTML, re);
    assert.doesNotMatch(elements.pmaTodContent.innerHTML, /Likely TOD|No transit stop found|Rural site/);
  }
  console.log('TOD panel: unavailable, failed fetch, private-only, OSM-only, mixed public sources, disclosure on every result, data distance — OK');
}

function layerSrcForTest() {
  return (maSrc.match(/transitStops:\s*\{\s*src:\s*'([^']+)'/) || [])[1];
}
if (maSrc) checkTodPanel().catch(err => { console.error(err); process.exitCode = 1; });
