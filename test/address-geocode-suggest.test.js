// The Colorado address list that drops down under an address box (js/address-geocode.js, data-geo-suggest; the lab keeps the same check in qa/geocode-suggest.test.js).
// No network: Photon's answers here are made up, in its published GeoJSON shape. Checks what the list
// keeps (Colorado only, the typed street's numbers, the typed house number), that a picked address is
// used as picked, that a page can send the requests its own way, and the list in a page: it opens a
// moment after typing, credits OpenStreetMap, moves with the arrow keys, and Enter fills the box and
// sends its form.
const { JSDOM } = require('jsdom');
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'address-geocode.js'), 'utf8');
const G = require('../js/address-geocode.js');
const fails = []; let n = 0;
const check = (ok, msg) => { n++; if (!ok) fails.push(msg); };

const feat = (lon, lat, p) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: Object.assign({ state: 'Colorado', country: 'United States' }, p) });
const answer = { features: [
  feat(-105.01, 39.70, { osm_key: 'building', type: 'house', housenumber: '412', street: 'Example Street', city: 'Denver', postcode: '80223' }),
  feat(-105.01, 39.70, { osm_key: 'amenity', type: 'house', housenumber: '412', street: 'Example Street', city: 'Denver', postcode: '80223', name: 'A shop' }), // same address twice
  feat(-105.02, 39.71, { osm_key: 'building', type: 'house', housenumber: '4120', street: 'Example Street', city: 'Denver', postcode: '80223' }),
  feat(-105.03, 39.72, { osm_key: 'building', type: 'house', housenumber: '87', street: 'Example Street', city: 'Denver', postcode: '80223' }), // other house number
  feat(-108.70, 39.16, { osm_key: 'highway', type: 'street', name: 'Example Mesa Road', county: 'Mesa County', postcode: '81521' }), // street only, no town
  feat(-111.90, 40.76, { osm_key: 'building', type: 'house', housenumber: '412', street: 'Example Street', city: 'Salt Lake City', state: 'Utah' }),
] };

const list = G.fromPhoton(answer, '412 Example');
check(list.length === 3, 'keeps three: ' + list.map((h) => h.value).join(' | '));
check(list[0].value === '412 Example Street, Denver, CO 80223' && list[0].exact === true, 'house address: ' + (list[0] && list[0].value));
check(list.some((h) => /^4120 /.test(h.value)), 'a longer house number that starts with the typed one stays');
check(!list.some((h) => /^87 /.test(h.value)), 'another house number is left out');
check(!list.some((h) => /Salt Lake/.test(h.value)), 'outside Colorado is left out');
const road = list.filter((h) => !h.exact)[0];
check(road && road.value === '412 Example Mesa Road, Mesa County, CO 81521', 'street only keeps the typed number: ' + (road && road.value));
check(road && /street only/.test(road.label), 'street only says so in its label');
const cr = { features: [feat(-104.5, 37.2, { osm_key: 'highway', type: 'street', name: 'County Road 233', county: 'Las Animas' }),
  feat(-105.9, 40.1, { osm_key: 'building', type: 'house', housenumber: '233', street: 'County Road 836', county: 'Grand' })] };
const crList = G.fromPhoton(cr, '23 County Road 23');
check(crList.length === 1 && /County Road 233, Las Animas County/.test(crList[0].value), 'County Road 23 keeps 233, not 836: ' + crList.map((h) => h.value).join(' | '));
check(G.fromPhoton(answer, '412 Example Street Denver CO 80223').some((h) => h.exact) && G.fromPhoton(answer, '412 Example Street, Denver CO 80223').some((h) => h.exact), 'a ZIP typed with or without a comma is not a street number');
check(G.photonUrl('1 A St').indexOf('https://photon.komoot.io/api/?q=1%20A%20St&bbox=') === 0, 'asks Photon with a Colorado box');

(async () => {
  // Not asked until it reads like an address.
  let asked = 0;
  G.use({ photon: () => { asked++; return Promise.resolve(answer); } });
  check((await G.suggest('Example Street')).length === 0 && asked === 0, 'no house number: not asked');
  check((await G.suggest('412 E')).length === 0 && asked === 0, 'too little after the number: not asked');
  G.use({ photon: () => { asked++; return Promise.resolve({ features: [] }); } });
  await G.suggest('250 N 5th');
  check(asked === 1, 'a one-letter direction after the number still asks');
  asked = 0;
  G.use({ photon: () => { asked++; return Promise.resolve(answer); } });
  check((await G.suggest('412 Example')).length === 3 && asked === 1, 'asked through the page\'s own function');
  await G.suggest('412 Example');
  check(asked === 1, 'the same text is asked once');

  // A page that asks Census and OpenStreetMap its own way.
  let via = [];
  G.use({ census: (t) => { via.push('census'); return Promise.resolve({ result: { addressMatches: [] } }); },
    osm: (t) => { via.push('osm'); return Promise.resolve([{ lat: '39.08', lon: '-108.45', address: { house_number: '3200', road: 'E Road', village: 'Clifton', county: 'Mesa County', state: 'Colorado', postcode: '81520' } }]); } });
  const hit = await G.find('3200 E Road, Clifton, CO 81520');
  check(via.join() === 'census,osm' && hit && hit.exact, 'find asks through the page\'s functions, Census first: ' + via.join());

  // The list in a page.
  const dom = new JSDOM('<!doctype html><form id="f"><div class="row"><input id="q" name="q" type="search" data-geo-suggest></div></form>', { runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.eval(src);
  w.CohoGeocode.use({ photon: () => Promise.resolve(answer) });
  const input = w.document.getElementById('q');
  let sent = 0;
  w.document.getElementById('f').addEventListener('submit', (ev) => { ev.preventDefault(); sent++; });
  let pickedEv = null;
  input.addEventListener('geopick', (ev) => { pickedEv = ev.detail; });
  input.focus();
  input.value = '412 Example';
  input.dispatchEvent(new w.Event('input', { bubbles: true }));
  check(!w.document.querySelector('.geo-suggest'), 'waits a moment after the last key');
  await new Promise((r) => setTimeout(r, 500));
  const box = w.document.querySelector('.geo-suggest');
  check(box && !box.hidden && box.querySelectorAll('[data-geo-pick]').length === 3, 'list opens with three addresses');
  check(box && /OpenStreetMap contributors/.test(box.textContent) && box.querySelector('a[href="https://www.openstreetmap.org/copyright"]'), 'list credits OpenStreetMap');
  check(input.getAttribute('aria-expanded') === 'true' && input.getAttribute('aria-controls') === box.id, 'box says the list is open');
  const key = (k) => input.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  key('ArrowDown');
  check(input.getAttribute('aria-activedescendant') === box.id + '-0', 'arrow down marks the first address');
  key('Enter');
  check(input.value === '412 Example Street, Denver, CO 80223', 'Enter fills the box: ' + input.value);
  check(sent === 1, 'Enter sends the form once: ' + sent);
  check(pickedEv && pickedEv.lon === -105.01 && pickedEv.exact === true, 'Enter fires geopick with the address');
  check(box.hidden, 'list closes after a pick');
  const picked = await w.CohoGeocode.find(input.value);
  check(picked && picked.lon === -105.01 && picked.lat === 39.70 && picked.source === 'osm', 'a picked address is used as picked');
  check(!/Census/.test(w.CohoGeocode.note(picked)), 'a picked address does not say Census lacks it: ' + w.CohoGeocode.note(picked));

  // An edit closes the old list, so Enter sends the new text instead of an old suggestion.
  input.value = '412 Example';
  input.dispatchEvent(new w.Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 500));
  key('ArrowDown');
  input.value = '999 Different Street';
  input.dispatchEvent(new w.Event('input', { bubbles: true }));
  pickedEv = null;
  key('Enter');
  check(input.value === '999 Different Street' && pickedEv === null && box.hidden, 'after an edit, Enter does not pick an old suggestion: ' + input.value);
  sent = 1;

  // Escape closes; a "fill" box fills without sending its form.
  input.setAttribute('data-geo-suggest', 'fill');
  input.value = '412 Exampl';
  input.dispatchEvent(new w.Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 500));
  check(!box.hidden, 'list opens again');
  key('Escape');
  check(box.hidden, 'Escape closes the list');
  input.value = '412 Exam';
  input.dispatchEvent(new w.Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 500));
  const btn = box.querySelectorAll('[data-geo-pick]')[1];
  btn.dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  btn.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  check(/^4120 Example Street/.test(input.value) && sent === 1, 'a tap fills a "fill" box without sending the form: ' + input.value + ', sent ' + sent);

  // The Market Analysis pages: their address box gets the list, and a pick drops the pin.
  for (const page of ['market-analysis.html', 'deal-market-analysis.html']) {
    const html = fs.readFileSync(path.join(__dirname, '..', page), 'utf8');
    check(/<input id="pmaAddressInput"[^>]*data-geo-suggest/.test(html), page + ': address box gets the list');
  }
  check(/input\.addEventListener\('geopick'/.test(fs.readFileSync(path.join(__dirname, '..', 'js', 'market-analysis.js'), 'utf8')), 'market analysis drops the pin on a pick');

  console.log(fails.length ? 'geocode suggest: FAIL ' + fails.length + '/' + n + '\n  ' + fails.join('\n  ') : 'geocode suggest: PASS ' + n + ' checks');
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.log('geocode suggest: FAIL ' + e.stack); process.exit(1); });
