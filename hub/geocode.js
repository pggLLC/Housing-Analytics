// One Colorado address lookup for every map with an address box.
//
// 1. The US Census Geocoder (free, no key) finds the house number on its address ranges. It sends no
//    CORS headers, so the browser asks it the JSONP way, as its documentation says
//    (https://geocoding.geo.census.gov/geocoder/Geocoding_Services_API.pdf).
// 2. When Census has no Colorado match, which happens on streets newer than its address list
//    (new subdivisions, some county and grid roads), OpenStreetMap's Nominatim is asked once,
//    one request per Enter as its usage policy asks
//    (https://nominatim.org/release-docs/latest/api/Search/). Its answer is used only if the street name it returns is the street that was
//    typed, so "County Road 233" never lands on County Road 320. When OpenStreetMap knows the
//    street but not the house number, the answer says the pin is on the street, not at the door.
//
// 3. While an address is typed into a box marked data-geo-suggest, a list of Colorado addresses to pick
//    from drops down (OpenStreetMap through Photon, credited in the list). A picked address is used as is.
//
// CohoGeocode.find(text) resolves { lon, lat, label, source: 'census' | 'osm', exact } or null,
// and rejects only when neither service answered. CohoGeocode.street and .sameStreet are exported
// for the checks.
(function (global) {
  'use strict';

  var CENSUS = 'https://geocoding.geo.census.gov/geocoder/locations/onelineaddress';
  var OSM = 'https://nominatim.openstreetmap.org/search';
  // A search area, not a map frame: Colorado's box with a few hundred metres to spare, so an address on
  // the state line is not cut off. The map decides afterwards whether the point is in Colorado.
  var CO_BOX = '-109.1,41.05,-102,36.95';
  var TYPE = /^(road|rd|street|st|avenue|ave|av|drive|dr|lane|ln|court|ct|circle|cir|boulevard|blvd|way|place|pl|highway|hwy|trail|trl|parkway|pkwy|terrace|ter|loop|county|cnty|cr|co|state|sh|us|n|s|e|w|ne|nw|se|sw|north|south|east|west|northeast|northwest|southeast|southwest|the)$/;

  function inColorado(lon, lat) { return lon <= -102 && lon >= -109.1 && lat >= 36.95 && lat <= 41.05; }
  function withState(text) { return /\b(co|colorado)\b/i.test(text) ? text : text + ', CO'; }

  // Lower case with accents dropped, so "Cañon City" and "Canon City" read the same.
  function fold(text) {
    return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }
  // Street directions, in short form: "123 West Colfax Ave" -> ['w'].
  var DIR = { n: 'n', s: 's', e: 'e', w: 'w', ne: 'ne', nw: 'nw', se: 'se', sw: 'sw', north: 'n', south: 's', east: 'e', west: 'w',
    northeast: 'ne', northwest: 'nw', southeast: 'se', southwest: 'sw' };
  function dirs(text) {
    return fold(String(text || '').split(',')[0]).split(/[^a-z0-9]+/)
      .filter(function (w) { return Object.prototype.hasOwnProperty.call(DIR, w); }).map(function (w) { return DIR[w]; });
  }
  // Road types, in short form, so "Street" and "St" agree and "Street" and "Avenue" do not.
  var KIND = { road: 'rd', rd: 'rd', cr: 'rd', street: 'st', st: 'st', avenue: 'ave', ave: 'ave', av: 'ave', drive: 'dr', dr: 'dr',
    lane: 'ln', ln: 'ln', court: 'ct', ct: 'ct', circle: 'cir', cir: 'cir', boulevard: 'blvd', blvd: 'blvd', way: 'way', place: 'pl',
    pl: 'pl', trail: 'trl', trl: 'trl', parkway: 'pkwy', pkwy: 'pkwy', terrace: 'ter', ter: 'ter', loop: 'loop', highway: 'hwy', hwy: 'hwy' };
  function kinds(text) {
    return fold(String(text || '').split(',')[0]).split(/[^a-z0-9]+/)
      .filter(function (w) { return Object.prototype.hasOwnProperty.call(KIND, w); }).map(function (w) { return KIND[w]; });
  }
  // The words of the street part (before the first comma), without road-type or direction words, and
  // with a half road ("18 1/2", "E 1/2") kept as one token: "45 Kestrel Ridge Road, Penrose" ->
  // ['45', 'kestrel', 'ridge']; "1340 18 1/2 Rd" -> ['1340', '18half']; "200 Avenue A" -> ['200', 'a'].
  // When only numbers would be left, a letter or direction right before a road type is the street's
  // name, not a direction: Mesa County's "3268 E Road" -> ['3268', 'e'], "North Avenue" -> ['north'].
  function street(text) {
    var words = fold(String(text || '').split(',')[0]
      .replace(/\b(\d+)\s*(1\/2|\u00bd)/g, '$1half')
      .replace(/\b([a-z])\s*(1\/2|\u00bd)/gi, '$1half'))
      .replace(/[^a-z0-9\s]/g, ' ').trim().split(/\s+/);
    // The first road type, and whether only numbers come before the letter that precedes it.
    var at = -1;
    for (var i = 1; i < words.length && at < 0; i++) if (Object.prototype.hasOwnProperty.call(KIND, words[i])) at = i;
    var named = at > 0 && Object.prototype.hasOwnProperty.call(DIR, words[at - 1]) &&
      words.slice(0, at - 1).every(function (w) { return !w || NUM.test(w) || TYPE.test(w); });
    return words.filter(function (w, i) { return w && (!TYPE.test(w) || (named && i === at - 1)); });
  }
  var NUM = /^\d/;
  function close(a, b) {
    if (a === b) return true;
    // A half road is its own street: Mesa County's K 1/2 Road is not I 1/2 Road, a letter apart (tool check, 8 Dec 2026).
    if (/half$/.test(a) || /half$/.test(b)) return false;
    if (Math.abs(a.length - b.length) > 1 || a.length < 5 || /\d/.test(a + b)) return false;
    var i = 0, j = 0, edits = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++edits > 1) return false;
      if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
    }
    return edits + (a.length - i) + (b.length - j) <= 1;
  }
  // The returned street is the typed one when every number in it was typed (so "19 Road" never stands
  // in for "18 Road", nor County Road 320 for 233) and every typed word is in it, allowing one wrong
  // letter in a long word, and every word of it was typed. The typed text may carry one extra
  // leading number, its house number, and, when it has no comma, a trailing town, state and ZIP:
  // once the street words run out, the rest must all be words of the returned place (town, county, ZIP) or "Colorado". A typed ZIP must be
  // the returned one, when one came back. A direction or road type given on both sides must agree, so
  // East Colfax is never taken for West Colfax, nor Main Street for Main Avenue; one given on one side
  // only is allowed, as the two services often leave it out.
  function sameStreet(typed, road, place) {
    var want = street(typed), have = street(road);
    var where = fold(place).split(/[^a-z0-9]+/).filter(Boolean).concat(['colorado']);
    var zips = where.filter(function (w) { return /^8\d{4}$/.test(w); });
    if (!have.length) return !want.length;
    var dt = dirs(typed), dh = dirs(road);
    if (dt.length && dh.length && !dt.some(function (d) { return dh.indexOf(d) > -1; })) return false;
    var kt = kinds(typed), kh = kinds(road);
    if (kt.length && kh.length && !kt.some(function (k) { return kh.indexOf(k) > -1; })) return false;
    if (!have.filter(function (h) { return NUM.test(h); }).every(function (h) { return want.indexOf(h) > -1; })) return false;
    if (want.length > 1 && NUM.test(want[0]) && have.indexOf(want[0]) < 0) want = want.slice(1);
    var used = [], tail = false;
    for (var i = 0; i < want.length; i++) {
      var w = want[i];
      if (!tail && have.some(function (h) { return close(w, h); })) { used.push(w); continue; }
      if (used.length && (where.indexOf(w) > -1 || (/^8\d{4}$/.test(w) && !zips.length))) { tail = true; continue; }
      return false;
    }
    // And the other way: every word of the returned street was typed, so "Old Main Street" is not
    // taken for "Main Street".
    return used.length > 0 && have.every(function (h) { return used.some(function (w) { return close(w, h); }); });
  }

  // The town and ZIP typed after the street (after a comma) must not contradict the returned place.
  // When both were typed, one agreeing is enough, since ZIP areas and town limits differ.
  function samePlace(typed, place, postcode) {
    var after = fold(String(typed || '').split(',').slice(1).join(' '));
    var zip = (after.match(/\b(8\d{4})\b/) || [])[1];
    var town = after.replace(/\b(co|colorado|usa|us|8\d{4})\b/g, ' ').split(/[^a-z]+/).filter(Boolean);
    var words = fold(place).split(/[^a-z0-9]+/);
    var pc = String(postcode || '').slice(0, 5);
    var zipOk = !zip || !pc ? null : zip === pc;
    var townOk = !town.length ? null : town.every(function (w) { return words.indexOf(w) > -1; });
    if (zipOk === null) return townOk !== false;
    if (townOk === null) return zipOk;
    return zipOk || townOk;
  }

  // How each service is asked. A page whose rules keep the browser from asking these services itself (the
  // member site asks them through its own server) passes its own functions to CohoGeocode.use().
  var via = {}, picked = {};
  function use(fns) { Object.keys(fns || {}).forEach(function (k) { via[k] = fns[k]; }); }

  var n = 0;
  function jsonp(url) {
    return new Promise(function (resolve, reject) {
      var name = '__cohoGeocode' + (++n), s = global.document.createElement('script'), done = false;
      var timer = setTimeout(function () { finish(); reject(new Error('timeout')); }, 12000);
      function finish() { done = true; clearTimeout(timer); try { delete global[name]; } catch (e) { global[name] = undefined; } if (s.parentNode) s.parentNode.removeChild(s); }
      global[name] = function (d) { if (done) return; finish(); resolve(d); };
      s.onerror = function () { if (done) return; finish(); reject(new Error('blocked')); };
      s.src = url + '&callback=' + name;
      global.document.head.appendChild(s);
    });
  }

  function census(text) {
    return (via.census ? via.census(text) : jsonp(CENSUS + '?address=' + encodeURIComponent(text) + '&benchmark=Public_AR_Current&format=jsonp')).then(function (d) {
      var zip = (text.match(/\b(8\d{4})\b/) || [])[1];
      var town = fold(String(text).split(',')[1]).replace(/\b(co|colorado|8\d{4})\b/g, '').replace(/[^a-z\s]/g, '').trim();
      var m = ((d && d.result && d.result.addressMatches) || []).filter(function (x) {
        var a = x.addressComponents || {};
        if (String(a.state).toUpperCase() !== 'CO') return false;
        // Census sometimes answers a street it cannot find with another street in another town
        // ("18 Road and K Road, Fruita" came back as a road in Cortez). A typed ZIP or town that
        // disagrees, with a street that does not match either, means it guessed. Census spells
        // some street words its own way, so a matching town and ZIP is enough on its own.
        var otherPlace = (zip && a.zip && a.zip !== zip) || (town && a.city && fold(a.city) !== town);
        return !(otherPlace && !sameStreet(text, x.matchedAddress, [a.city, a.zip].join(' ')));
      })[0];
      if (!m) return null;
      return { lon: Number(m.coordinates.x), lat: Number(m.coordinates.y), label: m.matchedAddress, source: 'census', exact: true };
    });
  }

  function osm(text) {
    var url = OSM + '?format=jsonv2&addressdetails=1&limit=5&countrycodes=us&bounded=1&viewbox=' + CO_BOX + '&q=' + encodeURIComponent(text);
    var ask = via.osm ? via.osm(text) : typeof global.fetch !== 'function' ? Promise.resolve(null)
      : global.fetch(url, { headers: { Accept: 'application/json' } }).then(function (r) { return r.ok ? r.json() : []; });
    return ask.then(function (list) {
      var num = (String(text).trim().match(/^(\d+[a-z]?)\b/i) || [])[1];
      var hit = (list || []).filter(function (x) {
        var a = x.address || {}, lon = Number(x.lon), lat = Number(x.lat);
        return a.state === 'Colorado' && inColorado(lon, lat) && a.road &&
          sameStreet(text, a.road, [a.city, a.town, a.village, a.hamlet, a.suburb, a.county, a.postcode].join(' ')) &&
          samePlace(text, [a.city, a.town, a.village, a.hamlet, a.suburb, a.county].join(' '), a.postcode);
      })[0];
      if (!hit) return null;
      var a = hit.address, town = a.city || a.town || a.village || a.hamlet || a.county || '';
      var exact = !!(num && a.house_number && String(a.house_number).toLowerCase() === num.toLowerCase());
      // A street-only answer says so in its own label, which the maps show beside the pin.
      var label = (exact ? a.house_number + ' ' : '') + a.road + (town ? ', ' + town : '') + ', CO' + (a.postcode ? ' ' + a.postcode : '') +
        (exact ? '' : ' (street only: house number not mapped yet)');
      return { lon: Number(hit.lon), lat: Number(hit.lat), label: label, source: 'osm', exact: exact };
    });
  }

  function find(text) {
    var typed = String(text || '').trim();
    // An address picked from the list goes where the list said, without asking again.
    if (Object.prototype.hasOwnProperty.call(picked, typed)) return Promise.resolve(picked[typed]);
    var q = withState(typed), censusDown = false;
    return census(q).catch(function () { censusDown = true; return null; }).then(function (hit) {
      if (hit) return hit;
      return osm(q).catch(function (err) { if (censusDown) throw err; return null; });
    });
  }

  // What every address box says when neither service has the address: why, and what to do next. orElse is the
  // page's own other way in ("tap the map where the site is"). One sentence for every map, so they never disagree.
  function miss(orElse) {
    return 'Neither the US Census Geocoder nor OpenStreetMap has this address. Rural and county roads are often missing from both. ' +
      'Check the street name and town, put the house number first (for example 1234 County Road 501, Bayfield)' + (orElse ? ', or ' + orElse : '') + '.';
  }

  // What to say beside the pin, so a street-only answer is never read as the door.
  function note(hit) {
    if (!hit) return '';
    if (hit.source === 'census') return 'Found by the US Census Geocoder: ' + hit.label + '.';
    if (hit.picked && hit.exact) return 'Picked from the OpenStreetMap address list: ' + hit.label + '.';
    return hit.exact
      ? 'Found on OpenStreetMap: ' + hit.label + '. The Census address list does not have it yet.'
      : 'Close, not exact: OpenStreetMap knows ' + hit.label.replace(/ \(street only[^)]*\)$/, '') + ' but not this house number, so the pin is on the street. Tap or click the map to move it.';
  }

  // How exact a site's point is (paul, 5 Dec 2026): a short tag that always shows beside the site line, with the
  // full sentence on tap, on results that depend on the point (capture area, distances, flood, the map pin) and
  // never on town or county figures. Kinds: exact (Census or OpenStreetMap found the house number), street (the
  // street is mapped but not the house number, so the point is on the road), click (placed on the map), device
  // (the device's location), centre (no site: the town's centre stands in).
  var STREET_ONLY = /\s*\(street only[^)]*\)\s*$/i;
  function precision(source, label, exact) {
    var s = String(source || '').toLowerCase();
    if (/^(map|click|map-click|pin)$/.test(s)) return 'click';
    if (/^(device|device-location|gps)$/.test(s)) return 'device';
    if (/^(centre|center|town|place|centroid)$/.test(s)) return 'centre';
    if (/^(census|census-geocoder|osm|openstreetmap|address)$/.test(s)) return exact === false || STREET_ONLY.test(String(label || '')) ? 'street' : 'exact';
    return null;
  }
  var PRECISION = {
    exact: ['Exact address', function (src) { return 'Placed at this address by ' + (/census/i.test(src || '') ? 'the US Census Geocoder' : /osm|openstreetmap/i.test(src || '') ? 'OpenStreetMap' : 'the US Census Geocoder or OpenStreetMap') + '.'; }],
    street: ['Street only', function () { return 'This house number isn’t on the map yet, so the point sits on the road. Click the map to move it to the lot.'; }],
    click: ['Map click', function () { return 'You placed this point on the map.'; }],
    device: ['Your location', function () { return 'Placed where your device said you are. Check the pin.'; }],
    centre: ['Town center', function () { return 'No site picked. Distances are from the town’s center.'; }]
  };
  function precisionText(kind, source) { var k = PRECISION[kind]; return k ? k[0] + ': ' + k[1](source) : ''; }
  function precisionTag(kind, source) {
    var k = PRECISION[kind];
    if (!k) return '';
    // A button, not <details>, so a printed page or PDF can still show the sentence.
    return '<span class="geo-precision" data-precision="' + kind + '"><button type="button" class="geo-precision-tag" aria-expanded="false">' + k[0] + '</button>' +
      '<span class="geo-precision-why" hidden> ' + k[1](source) + '</span></span>';
  }
  // The address without its "(street only: ...)" ending, for a site line that carries the tag instead.
  function bare(label) { return String(label || '').replace(STREET_ONLY, ''); }

  // Addresses to pick from while typing, Colorado only. Photon (https://photon.komoot.io), a free
  // OpenStreetMap search with no key, is built for search as you type, which Nominatim's usage policy
  // does not allow. The list is asked only once the box reads like an address (a house number and a
  // few letters of the street), a moment after the last key, and the same text is never asked twice.
  var PHOTON = 'https://photon.komoot.io/api/';
  var PHOTON_BOX = '-109.1,36.95,-102,41.05';
  function photonUrl(text) {
    return PHOTON + '?q=' + encodeURIComponent(text) + '&bbox=' + PHOTON_BOX + '&limit=10&lang=en&layer=house&layer=street';
  }
  function wantsList(text) { return /^\s*\d+[a-z]?\s+[^,\s][^,]{2,}/i.test(String(text || '')); }
  // Every number in the typed street must begin a number in the suggested one, so a list for
  // "County Road 233" never offers County Road 836.
  function numbersFit(typed, road) {
    // A Colorado ZIP typed without a comma ("... Denver CO 80203") is not a street number.
    var want = street(typed).slice(1).filter(function (w) { return NUM.test(w) && !/^8\d{4}$/.test(w); }), have = street(road).filter(function (w) { return NUM.test(w); });
    return want.every(function (w) { return have.some(function (h) { return h.indexOf(w) === 0; }); });
  }
  function fromPhoton(d, text) {
    var num = (String(text).trim().match(/^(\d+[a-z]?)\b/i) || [])[1], seen = {}, out = [];
    ((d && d.features) || []).forEach(function (f) {
      var p = f.properties || {}, c = (f.geometry && f.geometry.coordinates) || [], lon = Number(c[0]), lat = Number(c[1]);
      if (p.state !== 'Colorado' || !inColorado(lon, lat)) return;
      var house = p.housenumber && p.street, road = house ? p.street : p.osm_key === 'highway' && p.name;
      if (!road || !numbersFit(text, road)) return;
      if (house && num && String(p.housenumber).toLowerCase().indexOf(num.toLowerCase()) !== 0) return;
      var town = p.city || (p.county ? p.county.replace(/ County$/, '') + ' County' : '');
      var where = (town ? ', ' + town : '') + ', CO' + (p.postcode ? ' ' + String(p.postcode).slice(0, 5) : '');
      var value = (house ? p.housenumber + ' ' : num ? num + ' ' : '') + road + where;
      if (seen[value]) return;
      seen[value] = 1;
      out.push({ value: value, lon: lon, lat: lat, exact: !!house, source: 'osm',
        label: house ? value : road + where + ' (street only: house number not mapped yet)' });
    });
    return out.slice(0, 6);
  }
  var asked = {};
  function suggest(text) {
    var t = String(text || '').trim();
    if (!wantsList(t)) return Promise.resolve([]);
    if (asked[t]) return asked[t];
    var ask = via.photon ? via.photon(t) : typeof global.fetch !== 'function' ? Promise.resolve(null)
      : global.fetch(photonUrl(t), { headers: { Accept: 'application/json' } }).then(function (r) { return r.ok ? r.json() : null; });
    asked[t] = ask.then(function (d) { return fromPhoton(d, t); }, function () { delete asked[t]; return []; });
    return asked[t];
  }

  // The list itself: any text box with data-geo-suggest gets it. Pages draw their boxes again and again,
  // so it listens on the document, and it puts its list right after the box. Arrow keys move through it,
  // Enter or a tap picks, Escape closes. Picking fills the box, fires a geopick event on it and sends its
  // form, as Enter would (data-geo-suggest="fill" only fills it).
  if (global.document && global.document.addEventListener) {
    var doc = global.document, listTimer = null, seq = 0;
    // The lab's tokens (--ink, --paper, --line-strong) first, then the public site's (--text, --accent-dim, --border-strong),
    // so the list follows light and dark on both.
    var CSS = '.geo-suggest{position:absolute;z-index:1100;left:0;right:0;top:100%;margin:.25rem 0 0;padding:.25rem 0;list-style:none;' +
      'background:var(--card,Canvas);color:var(--ink,var(--text,CanvasText));border:1px solid var(--line-strong,var(--border-strong,var(--border,GrayText)));border-radius:8px;box-shadow:0 8px 24px var(--shade-soft,transparent);max-height:22rem;overflow:auto}' +
      '.geo-suggest[hidden]{display:none}.geo-suggest li{margin:0}.geo-suggest button{display:block;width:100%;min-height:44px;padding:.4rem .75rem;font:inherit;font-size:15px;' +
      'text-align:left;color:inherit;background:none;border:0;cursor:pointer}.geo-suggest button:hover,.geo-suggest button:focus-visible,.geo-suggest button[aria-selected=true]{background:var(--paper,var(--accent-dim,var(--bg2,ButtonFace)));outline:none}' +
      '.geo-suggest small{display:block;opacity:.75;font-size:13px}.geo-suggest .geo-credit{padding:.3rem .75rem;font-size:12px;opacity:.75}.geo-suggest .geo-credit a{color:inherit}';
    // The location tag: small, grey, never cut off (it wraps as a whole), the sentence below it when tapped.
    var TAG_CSS = '.geo-precision{display:inline;font-size:13px;line-height:1.35}' +
      '.geo-precision-tag{display:inline-block;margin:0 0 0 .35rem;padding:.1rem .55rem;min-height:24px;font:inherit;font-size:13px;white-space:nowrap;cursor:pointer;vertical-align:baseline;' +
      'border-radius:999px;border:1px solid var(--line-strong,var(--border-strong,var(--border,GrayText)));color:var(--muted,var(--ink,var(--text,CanvasText)));background:var(--paper,var(--bg2,transparent))}' +
      '.geo-precision-tag:focus-visible{outline:2px solid currentColor;outline-offset:2px}' +
      '.geo-precision-why{display:block;margin:.3rem 0 0;color:var(--ink,var(--text,CanvasText))}.geo-precision-why[hidden]{display:none}' +
      '@media print{.geo-precision-tag{border:0;padding:0;margin-left:.35rem;font-weight:700}.geo-precision-tag::after{content:":"}.geo-precision-why[hidden],.geo-precision-why{display:inline!important;margin:0}}';
    if (doc.head && !doc.getElementById('geo-precision-style')) { var tst = doc.createElement('style'); tst.id = 'geo-precision-style'; tst.textContent = TAG_CSS; doc.head.appendChild(tst); }
    doc.addEventListener('click', function (ev) {
      var t = ev.target.closest && ev.target.closest('.geo-precision-tag');
      if (!t) return;
      var why = t.nextElementSibling, open = t.getAttribute('aria-expanded') !== 'true';
      t.setAttribute('aria-expanded', String(open));
      if (why) why.hidden = !open;
    });
    var addStyle = function () {
      if (doc.getElementById('geo-suggest-style')) return;
      var st = doc.createElement('style'); st.id = 'geo-suggest-style'; st.textContent = CSS; doc.head.appendChild(st);
    };
    var escHtml = function (t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
    var boxOf = function (input) { var b = input.nextElementSibling; return b && b.classList.contains('geo-suggest') ? b : null; };
    var hideList = function (input) { var b = boxOf(input); if (b) b.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
    var drawList = function (input, list) {
      var b = boxOf(input);
      if (!list.length || doc.activeElement !== input) { if (b) hideList(input); return; }
      addStyle();
      if (!b) {
        b = doc.createElement('ul'); b.className = 'geo-suggest'; b.id = (input.id || 'geo') + '-suggest'; b.setAttribute('role', 'listbox');
        b.setAttribute('aria-label', 'Colorado addresses');
        input.parentNode.insertBefore(b, input.nextSibling);
        if (global.getComputedStyle && global.getComputedStyle(input.parentNode).position === 'static') input.parentNode.style.position = 'relative';
      }
      input._geoList = list;
      b.innerHTML = list.map(function (h, i) {
        return '<li role="option" id="' + b.id + '-' + i + '"><button type="button" tabindex="-1" data-geo-pick="' + i + '">' + escHtml(h.value) +
          (h.exact ? '' : '<small>Street only: this house number is not on the map yet</small>') + '</button></li>';
      }).join('') + '<li class="geo-credit" role="presentation">Suggestions: <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>, via Photon</li>';
      b.hidden = false;
      input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list'); input.setAttribute('aria-controls', b.id); input.setAttribute('aria-expanded', 'true');
    };
    var pickOne = function (input, i) {
      var h = (input._geoList || [])[i];
      if (!h) return;
      picked[h.value] = { lon: h.lon, lat: h.lat, label: h.label, source: 'osm', exact: h.exact, picked: true };
      input.value = h.value;
      hideList(input);
      input._geoQuiet = true;
      input.dispatchEvent(new global.Event('input', { bubbles: true }));
      input.dispatchEvent(new global.Event('change', { bubbles: true }));
      input._geoQuiet = false;
      // A page whose box has no form listens for geopick instead.
      input.dispatchEvent(new global.CustomEvent('geopick', { bubbles: true, detail: picked[h.value] }));
      var f = input.getAttribute('data-geo-suggest') === 'fill' ? null : input.form;
      if (f && f.requestSubmit) f.requestSubmit(); else if (f) f.dispatchEvent(new global.Event('submit', { bubbles: true, cancelable: true }));
    };
    var buttonsOf = function (input) { var b = boxOf(input); return b ? Array.prototype.slice.call(b.querySelectorAll('[data-geo-pick]')) : []; };
    doc.addEventListener('input', function (ev) {
      var input = ev.target;
      if (!input.hasAttribute || !input.hasAttribute('data-geo-suggest') || input._geoQuiet) return;
      clearTimeout(listTimer);
      // Any change closes the list it had, so Enter never picks a suggestion for text no longer in the box.
      hideList(input);
      var mine = ++seq, text = input.value;
      if (!wantsList(text)) return;
      listTimer = setTimeout(function () {
        suggest(text).then(function (list) { if (mine === seq && input.value === text) drawList(input, list); });
      }, 350);
    });
    doc.addEventListener('keydown', function (ev) {
      var input = ev.target;
      if (!input.hasAttribute || !input.hasAttribute('data-geo-suggest')) return;
      var b = boxOf(input), btns = buttonsOf(input);
      if (!b || b.hidden || !btns.length) return;
      var i = btns.findIndex(function (x) { return x.getAttribute('aria-selected') === 'true'; });
      var mark = function (j) {
        btns.forEach(function (x, k) { x.setAttribute('aria-selected', String(k === j)); });
        input.setAttribute('aria-activedescendant', b.id + '-' + j);
        if (btns[j].scrollIntoView) btns[j].scrollIntoView({ block: 'nearest' });
      };
      if (ev.key === 'ArrowDown') { ev.preventDefault(); mark(Math.min(btns.length - 1, i + 1)); }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); if (i > 0) mark(i - 1); }
      else if (ev.key === 'Enter' && i >= 0) { ev.preventDefault(); ev.stopPropagation(); pickOne(input, i); }
      else if (ev.key === 'Escape') { ev.preventDefault(); hideList(input); }
    }, true);
    // mousedown, not click, so the box keeps focus and the list is still there when the tap lands.
    doc.addEventListener('mousedown', function (ev) {
      var btn = ev.target.closest && ev.target.closest('.geo-suggest [data-geo-pick]');
      if (!btn) return;
      ev.preventDefault();
      var input = btn.closest('.geo-suggest').previousElementSibling;
      if (input) pickOne(input, Number(btn.getAttribute('data-geo-pick')));
    });
    doc.addEventListener('click', function (ev) {
      var btn = ev.target.closest && ev.target.closest('.geo-suggest [data-geo-pick]');
      if (!btn || btn.closest('.geo-suggest').hidden) return;
      ev.preventDefault();
      pickOne(btn.closest('.geo-suggest').previousElementSibling, Number(btn.getAttribute('data-geo-pick')));
    });
    doc.addEventListener('focusout', function (ev) {
      var input = ev.target;
      if (input.hasAttribute && input.hasAttribute('data-geo-suggest')) setTimeout(function () { if (doc.activeElement !== input) hideList(input); }, 150);
    });
  }

  var api = { find: find, miss: miss, note: note, precision: precision, precisionTag: precisionTag, precisionText: precisionText, bare: bare, suggest: suggest, use: use, street: street, sameStreet: sameStreet, samePlace: samePlace, fromPhoton: fromPhoton, photonUrl: photonUrl };
  if (typeof module === 'object' && module.exports) module.exports = api;
  global.CohoGeocode = api;
})(typeof window !== 'undefined' ? window : globalThis);
