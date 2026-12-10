'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.resolve(__dirname, '..');
const MODULE = path.join(ROOT, 'js/place-chas-lookup.js');
const REAL_CHAS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/hna/place-chas.json'), 'utf8'));
const REAL_ALIASES = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/hna/place-phantom-aliases.json'), 'utf8'));

async function loadHelper(chasDoc) {
  delete require.cache[require.resolve(MODULE)];
  global.window = {
    DataService: {
      baseData: (rel) => rel,
      getJSON: async (url) => url.includes('place-phantom-aliases') ? REAL_ALIASES : chasDoc,
    },
  };
  require(MODULE);
  await window.PlaceChas.init();
  return window.PlaceChas;
}

(async function main() {
  const helper = await loadHelper(REAL_CHAS);
  assert.equal(helper.metadata().vintage_chas, '2019-2023', 'helper exposes the committed CHAS vintage');

  // HUD publishes CHAS for each place (summary level 160); that file is used directly wherever HUD carries the place
  // (1 Dec 2026 error-rate sample). Tract apportionment remains only for places HUD does not publish.
  const aurora = helper.disclosure('0804000');
  assert.equal(aurora.methodLabel, 'HUD place data', 'Aurora uses HUD\'s own place figures');
  assert.equal(aurora.fallback, false, 'HUD place data is not a fallback');
  assert(aurora.text.includes('HUD CHAS 2019-2023'), 'disclosure includes CHAS vintage');
  assert(aurora.text.includes('no tract splitting'), 'disclosure says the figures are not split from tracts');

  // The apportionment labels still exist for places HUD does not publish; test them on synthetic records.
  const synth = JSON.parse(JSON.stringify(REAL_CHAS));
  synth.places['0804000'] = Object.assign({}, synth.places['0804000'], { source: 'population-apportionment' });
  synth.places['0816495'] = Object.assign({}, synth.places['0816495'], { source: 'area-apportionment' });
  synth.places['0834630'] = Object.assign({}, synth.places['0834630'], { source: 'rate-only-fallback' });
  const sh = await loadHelper(synth);
  const pop = sh.disclosure('0804000');
  assert.equal(pop.methodLabel, 'Population-share');
  assert(pop.text.includes('not a direct place measurement'), 'apportioned estimate is not presented as direct measurement');
  const area = sh.disclosure('0816495');
  assert.equal(area.methodLabel, 'Area-share fallback');
  assert.equal(area.areaFallback, true);
  assert(area.text.includes('less reliable'));
  const rate = sh.disclosure('0834630');
  assert.equal(rate.methodLabel, 'Rate-only fallback');
  assert.equal(rate.rateOnlyFallback, true);

  const sourceCounts = Object.values(REAL_CHAS.places).reduce((counts, place) => {
    counts[place.source] = (counts[place.source] || 0) + 1;
    return counts;
  }, {});
  assert(sourceCounts['hud-place-file'] > 450, 'nearly every place uses HUD\'s own place file: ' + JSON.stringify(sourceCounts));
  Object.keys(sourceCounts).forEach((k) => assert(['hud-place-file', 'population-apportionment', 'area-apportionment', 'rate-only-fallback'].includes(k), 'known source ' + k));

  assert.equal(REAL_CHAS.meta.count_low_confidence, 0, 'current dataset has no low-confidence places');
  const lowCoverageDoc = JSON.parse(JSON.stringify(REAL_CHAS));
  lowCoverageDoc.places['0804000'].coverage_share = 0.75;
  lowCoverageDoc.places['0804000'].low_confidence = true;
  const lowHelper = await loadHelper(lowCoverageDoc);
  const lowAurora = lowHelper.disclosure('0804000');
  assert.equal(lowAurora.lowCoverage, true, 'low-coverage flag survives to display disclosure');
  assert(lowAurora.text.includes('75.0% of the place, below the 80% warning threshold'), 'coverage warning uses metadata threshold');

  const renderer = fs.readFileSync(path.join(ROOT, 'js/hna/hna-renderers.js'), 'utf8');
  assert(renderer.includes('placeChasDisclosureHtml(geoid)'), 'AMI-tier caption uses the shared disclosure');
  assert(renderer.includes('placeChasDisclosureHtml(placeGeoid)'), 'owner cost-burden note uses the shared disclosure');
  assert(renderer.includes('placeChasDisclosureHtml(profile._geoid)'), 'housing-gap CHAS figure uses the shared disclosure');
  assert(renderer.includes('placeChasDisclosure(selectedGeo.geoid)'), 'CHAS tier chart uses record-specific disclosure');

  const pageCases = [
    ['0804000', 'hud-place-file', 'HUD place data', 'as HUD publishes them for this place'],
    // Central (0812900) had no HUD place row in 2018-2022; HUD publishes it in 2019-2023, so all 482
    // places now use HUD's place file. The apportionment labels stay covered in place-chas-lookup.test.js.
    ['0812900', 'hud-place-file', 'HUD place data', 'as HUD publishes them for this place'],
  ];
  for (const [geoid, source, label, caveat] of pageCases) {
    const page = fs.readFileSync(path.join(ROOT, 'places', `${geoid}.html`), 'utf8');
    assert(page.includes('"vintage_chas": "2019-2023"'), `${geoid} generated page embeds the CHAS vintage`);
    assert(page.includes(`"source": "${source}"`), `${geoid} generated page embeds its exact apportionment source`);
    const dom = new JSDOM(page, { runScripts: 'dangerously', url: `https://example.test/places/${geoid}.html` });
    assert.equal(dom.window.document.getElementById('psChasMethod').textContent, label, `${geoid} renders the correct method label`);
    assert(dom.window.document.getElementById('psChasWarning').textContent.includes(caveat), `${geoid} renders its method-specific caveat`);
    dom.window.close();
  }

  console.log('hna-chas-vintage-disclosure: PASS (HUD place data; apportionment labels for places HUD does not publish)');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
