// How exact a site's point is (paul, 5 Dec 2026): the tag js/address-geocode.js draws beside a site line (the lab
// keeps the same check in qa/location-tag.test.js). Checks the kinds, that no source means no tag, that the
// sentence starts folded and opens on a tap, and that Market Analysis sets the tag on each way a site is placed.
// Wording is not pinned. Run: node test/address-geocode-precision.test.js
const { JSDOM } = require('jsdom');
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'address-geocode.js'), 'utf8');
const G = require('../js/address-geocode.js');
const fails = []; let n = 0;
const check = (ok, msg) => { n++; if (!ok) fails.push(msg); };

const STREET = 'Example Road, Testtown, CO 81000 (street only: house number not mapped yet)';
check(G.precision('census', '1 Main St, Testtown, CO') === 'exact' && G.precision('osm', '1 Main St') === 'exact', 'a house number found is exact');
check(G.precision('osm', STREET) === 'street' && G.precision('osm', '1 Main St', false) === 'street', 'street only');
check(G.precision('map') === 'click' && G.precision('device') === 'device' && G.precision('centre') === 'centre', 'map, device, town center');
check(G.precision(null, '1 Main St') === null, 'no source: no tag');
check(G.bare(STREET) === 'Example Road, Testtown, CO 81000', 'bare drops the street-only ending');
const kinds = ['exact', 'street', 'click', 'device', 'centre'];
const labels = kinds.map((k) => /<button[^>]*>([^<]+)<\/button>/.exec(G.precisionTag(k))[1]);
check(new Set(labels).size === kinds.length && labels.every((l) => l.length <= 14), 'each kind has its own short label: ' + labels.join(' | '));
check(kinds.every((k) => G.precisionText(k).length > 20), 'each kind has a sentence for reports');
check(G.precisionTag('nope') === '', 'unknown kind: nothing');

const dom = new JSDOM('<!doctype html><head></head><body><p id="s">Site</p></body>', { runScripts: 'outside-only' });
const w = dom.window;
w.eval(src);
check(w.document.getElementById('geo-precision-style'), 'the tag style is added once the lookup loads');
w.document.getElementById('s').insertAdjacentHTML('beforeend', w.CohoGeocode.precisionTag('street', 'osm'));
const btn = w.document.querySelector('.geo-precision-tag'), why = w.document.querySelector('.geo-precision-why');
check(btn && why && why.hidden && btn.getAttribute('aria-expanded') === 'false', 'sentence starts folded');
btn.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
check(!why.hidden && btn.getAttribute('aria-expanded') === 'true', 'a tap opens it');
btn.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
check(why.hidden, 'a second tap folds it');

const ma = fs.readFileSync(path.join(__dirname, '..', 'js', 'market-analysis.js'), 'utf8');
check(/_setPrecision\('click'\)/.test(ma), 'Market Analysis: a map click sets the map click tag');
check(/_setPrecision\('device'\)/.test(ma), 'Market Analysis: Use my location sets its tag');
check(/_setPrecision\(window\.CohoGeocode\.precision/.test(ma), 'Market Analysis: an address sets the tag from the lookup');
check(/_setPrecision\(null\)/.test(ma), 'Market Analysis: typed coordinates clear it');
const drag = ma.slice(ma.indexOf("siteMarker.on('dragend'"), ma.indexOf("siteMarker.on('dragend'") + 1200);
check(/_setPrecision\('click'\)/.test(drag), 'Market Analysis: dragging the pin makes it a map click, so an address tag never describes a moved point');

console.log(fails.length ? 'geocode precision: FAIL ' + fails.length + '/' + n + '\n  ' + fails.join('\n  ') : 'geocode precision: PASS ' + n + ' checks');
process.exit(fails.length ? 1 : 0);
