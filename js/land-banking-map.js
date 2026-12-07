/**
 * js/land-banking-map.js
 * The Prop 123 land banking map, on two pages:
 *   - land-banking-awards.html (public): grantee organisations and CHFA's program
 *     contact only, and each town links to its public needs assessment.
 *   - the developer-gated Where to build page, whose section names its own contacts
 *     file (data-lbm-contacts, for the team only) and report link (data-lbm-report). This
 *     file names no gated path, so the public build can ship it; only a page that names
 *     a contacts file ever requests one.
 *
 * Reads data/policy/prop123-land-banking-awards.json (built by
 * scripts/funding/build_land_banking_awards.py from CHFA's award lists). One pin
 * per town; an award listing several towns has a pin in each. Pins sit at the town's
 * Census centre because CHFA lists towns, not addresses.
 *
 * Each award's status (other state funding for the same project, a partner chosen, or
 * nothing found) comes from data/policy/prop123-land-banking-status.json
 * (scripts/funding/build_land_banking_status.py), loaded alongside the awards.
 *
 * Above the map, filters (round, homes planned, who holds the award, status) narrow the
 * pins, and "Colour pins by" picks which of those the pin colours and the key show. The
 * same filters drive the public page's table (js/land-banking-awards.js listens for the
 * "lbm:change" event and reads LandBankingMap.current()).
 *
 * Every count on the section is computed here from the awards file, so the summary
 * line and the pins cannot disagree with it. A contact the award list did not print
 * is labelled "to confirm" until someone confirms it.
 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.LandBankingMap = api;
}(typeof window !== 'undefined' ? window : this, function (global) {
  'use strict';

  var AWARDS = 'data/policy/prop123-land-banking-awards.json';
  var STATUS = 'data/policy/prop123-land-banking-status.json';
  var PURPOSE_TEXT = { 'Rental': 'rental', 'Homeownership': 'for-sale', 'Rental and Homeownership': 'rental and for-sale' };

  function esc(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function safeUrl(u) { return /^https:\/\//.test(String(u || '')) ? String(u) : null; }
  function safeEmail(e) { return /^[^\s@<>"']+@[^\s@<>"']+\.[A-Za-z]{2,}$/.test(String(e || '')) ? String(e) : null; }
  function money(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
  function millions(n) { return '$' + (n / 1e6).toFixed(1) + ' million'; }
  function int(n) { return Math.round(n).toLocaleString('en-US'); }

  // award_id -> contact. CHFA's own list wins over a researched entry.
  function contactIndex(contacts) {
    var by = {};
    if (!contacts) return by;
    (contacts.researched || []).forEach(function (c) { by[c.award_id] = Object.assign({ kind: 'researched' }, c); });
    (contacts.from_award_lists || []).forEach(function (c) { by[c.award_id] = Object.assign({ kind: 'chfa' }, c); });
    return by;
  }

  // The filters and colour groups. Each "of" reads one award's value for that group;
  // the order of "values" is the order of the dropdown and the key.
  var PURPOSE_KEYS = ['Rental', 'Homeownership', 'Rental and Homeownership'];
  var PURPOSE_LABEL = { 'Rental': 'Rental', 'Homeownership': 'For-sale', 'Rental and Homeownership': 'Rental and for-sale' };
  var HOLDER_KEYS = ['government', 'nonprofit'];
  var HOLDER_SHORT = { government: 'Town, county or housing authority', nonprofit: 'Nonprofit or other' };
  var STATUS_KEYS = ['financed', 'applied', 'partner', 'seeking', 'not_funded', 'none_found', 'none'];
  // Colour-blind-safe set (Okabe-Ito order, its orange swapped for a mid purple, as the lab palette's --cat-2: no gold, paul 3 Dec 2026), readable on
  // the light and dark basemaps.
  var COLOURS = ['#0072B2', '#9467BD', '#009E73', '#CC79A7', '#D55E00', '#56B4E9', '#8C8C8C'];
  var MIXED = 'mixed';

  function holderOf(a) { return a && a.status && a.status.holder ? a.status.holder.type : null; }
  function statusOf(a) { return a && a.status ? a.status.status : null; }

  function groups(data) {
    var rounds = ((data && data.meta) || {}).rounds || [];
    var labels = (data && data.statusLabels) || {};
    return {
      purpose: { title: 'Homes planned', of: function (a) { return a.purpose; },
        values: PURPOSE_KEYS.map(function (k) { return { key: k, label: PURPOSE_LABEL[k] }; }) },
      round: { title: 'Award round', of: function (a) { return a.round; },
        values: rounds.map(function (r) { return { key: r.id, label: r.label }; }) },
      holder: { title: 'Held by', of: holderOf,
        values: HOLDER_KEYS.map(function (k) { return { key: k, label: HOLDER_SHORT[k] }; }) },
      status: { title: 'Status', of: statusOf,
        values: STATUS_KEYS.map(function (k) { return { key: k, label: labels[k] || k }; }) }
    };
  }

  // f: { round, purpose, holder, status }, each a key or '' for all.
  function filterAwards(awards, q, f) {
    var s = String(q || '').toLowerCase().trim();
    f = f || {};
    return (awards || []).filter(function (a) {
      if (f.round && a.round !== f.round) return false;
      if (f.purpose && a.purpose !== f.purpose) return false;
      if (f.holder && holderOf(a) !== f.holder) return false;
      if (f.status && statusOf(a) !== f.status) return false;
      if (!s) return true;
      var hay = [a.project, a.sponsor, a.show_project, a.show_sponsor, a.location].concat((a.places || []).map(function (p) { return p.name + ' ' + (p.county || ''); }))
        .join(' ').toLowerCase();
      return hay.indexOf(s) !== -1;
    });
  }

  // A town's colour key: its awards' shared value, or "mixed" when they differ.
  function townKey(town, group) {
    var keys = {};
    town.awards.forEach(function (a) { keys[group.of(a)] = true; });
    var k = Object.keys(keys);
    return k.length === 1 ? k[0] : MIXED;
  }

  function colourFor(group, key) {
    if (key === MIXED) return '#ffffff';
    var i = group.values.map(function (v) { return v.key; }).indexOf(key);
    return COLOURS[i >= 0 ? i % COLOURS.length : COLOURS.length - 1];
  }

  // The key under the map: one swatch per value that has an award on the map now, with
  // its award count, and "several" when a town's awards differ.
  function legendHtml(group, awards, towns) {
    var counts = {};
    (awards || []).forEach(function (a) { var k = group.of(a); counts[k] = (counts[k] || 0) + 1; });
    var items = group.values.filter(function (v) { return counts[v.key]; }).map(function (v) {
      return '<li><span class="lbm-swatch" style="background:' + colourFor(group, v.key) + '" aria-hidden="true"></span>' +
        esc(v.label) + ' <span class="lbm-note">' + int(counts[v.key]) + '</span></li>';
    });
    var mixed = (towns || []).filter(function (t) { return townKey(t, group) === MIXED; }).length;
    if (mixed) items.push('<li><span class="lbm-swatch lbm-swatch-mixed" aria-hidden="true"></span>Town with several kinds <span class="lbm-note">' +
      int(mixed) + (mixed === 1 ? ' town' : ' towns') + '</span></li>');
    return '<p class="lbm-legend-title">Pin color shows ' + esc(group.title.toLowerCase()) + ' (number of awards)</p><ul>' + items.join('') + '</ul>';
  }

  function controlsHtml(data) {
    var g = groups(data);
    var present = function (name) {
      var have = {};
      (data.awards || []).forEach(function (a) { have[g[name].of(a)] = true; });
      return g[name].values.filter(function (v) { return have[v.key]; });
    };
    var sel = function (name, allText) {
      return '<div class="lbm-ctl"><label for="lbmF-' + name + '">' + esc(g[name].title) + '</label>' +
        '<select id="lbmF-' + name + '" data-lbm-filter="' + name + '"><option value="">' + esc(allText) + '</option>' +
        present(name).map(function (v) { return '<option value="' + esc(v.key) + '">' + esc(v.label) + '</option>'; }).join('') +
        '</select></div>';
    };
    var hasStatus = (data.awards || []).some(statusOf);
    var hasHolder = (data.awards || []).some(holderOf);
    var colourBy = ['purpose', 'round'].concat(hasHolder ? ['holder'] : [], hasStatus ? ['status'] : []);
    return sel('round', 'All rounds') + sel('purpose', 'All kinds') +
      (hasHolder ? sel('holder', 'All grantees') : '') + (hasStatus ? sel('status', 'Any status') : '') +
      '<div class="lbm-ctl lbm-ctl-colour"><label for="lbmColour">Color pins by</label><select id="lbmColour" data-lbm-colour>' +
      colourBy.map(function (k) { return '<option value="' + k + '">' + esc(g[k].title) + '</option>'; }).join('') + '</select></div>';
  }

  function readFilters(doc) {
    var f = {};
    Array.prototype.forEach.call(doc.querySelectorAll('[data-lbm-filter]'), function (el) { f[el.getAttribute('data-lbm-filter')] = el.value; });
    return f;
  }

  function summarize(awards) {
    var towns = {};
    var s = { awards: 0, amount: 0, units: 0, towns: 0 };
    (awards || []).forEach(function (a) {
      s.awards += 1;
      s.amount += a.amount_awarded;
      s.units += a.estimated_units;
      (a.places || []).forEach(function (p) { towns[p.geoid] = true; });
    });
    s.towns = Object.keys(towns).length;
    return s;
  }

  function groupByTown(awards) {
    var by = {};
    (awards || []).forEach(function (a) {
      (a.places || []).forEach(function (p) {
        var g = by[p.geoid] || (by[p.geoid] = { geoid: p.geoid, name: p.name, county: p.county, lat: p.lat, lng: p.lng, awards: [] });
        g.awards.push(a);
      });
    });
    return Object.keys(by).map(function (k) { return by[k]; })
      .sort(function (x, y) { return y.awards.length - x.awards.length || x.name.localeCompare(y.name); });
  }

  // The name as readers should see it: CHFA's printed name unless the data gives a
  // corrected one (a typo or a shortened name in the award list).
  function projectName(a) { return a.show_project || a.project; }
  function sponsorName(a) { return a.show_sponsor || a.sponsor; }

  // One dated, sourced line on what has happened to the site since the award.
  function sinceHtml(a) {
    var s = a && a.since;
    if (!s || !s.text) return '';
    var links = (s.sources || []).map(function (x) {
      var u = safeUrl(x.url);
      return u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(x.title) + '</a>' : esc(x.title);
    }).join('; ');
    return '<span class="lbm-since">Since the award: ' + esc(s.text) + (links ? ' <span class="lbm-note">(' + links + ')</span>' : '') + '</span>';
  }

  function roundLabel(data, id) {
    var r = ((data.meta || {}).rounds || []).find(function (x) { return x.id === id; });
    return r ? r.label : id;
  }

  function contactHtml(c, data, contactsMissing) {
    var programEmail = safeEmail((data.meta || {}).program_email);
    var ask = programEmail ? ' Ask CHFA at <a href="mailto:' + esc(programEmail) + '">' + esc(programEmail) + '</a>.' : '';
    if (contactsMissing) return '<span class="lbm-note">Contacts are not in this copy of the data.' + ask + '</span>';
    if (!c || c.status === 'not_found' || (!c.name && !c.phone && !c.email)) {
      return '<span class="lbm-note">No public contact found.' + ask + '</span>';
    }
    var email = safeEmail(c.email);
    var parts = [c.name ? esc(c.name) : null, c.role && c.kind !== 'chfa' ? esc(c.role) : null,
      c.phone ? '<a href="tel:' + esc(String(c.phone).replace(/[^\d+]/g, '')) + '">' + esc(c.phone) + '</a>' : null,
      email ? '<a href="mailto:' + esc(email) + '">' + esc(email) + '</a>' : null].filter(Boolean);
    var url = safeUrl(c.source_url);
    var where = c.kind === 'chfa' ? 'named on CHFA\'s award list' : 'from the grantee\'s website';
    var tag = c.kind === 'chfa' || c.confirmed === true ? '' : ' <span class="lbm-tag">to confirm</span>';
    return parts.join(', ') + ' <span class="lbm-note">(' + (url ? '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + where + '</a>' : where) + ')</span>' + tag;
  }

  // Public pages name no person: the grantee organisation, then CHFA's program contact.
  function publicContactHtml(a, data) {
    var programEmail = safeEmail((data.meta || {}).program_email);
    return 'ask ' + esc(sponsorName(a)) + (programEmail
      ? ', or CHFA\'s land banking team at <a href="mailto:' + esc(programEmail) + '">' + esc(programEmail) + '</a>.'
      : '.');
  }

  function reportLink(town, opts) {
    var base = opts.reportBase && /^[a-z0-9-]+\.html\?geoid=$/.test(opts.reportBase) ? opts.reportBase : null;
    return opts.mode === 'gated' && base
      ? '<a href="' + esc(base) + esc(town.geoid) + '">Open the ' + esc(town.name) + ' report</a>'
      : '<a href="housing-needs-assessment.html?geoid=' + esc(town.geoid) + '&amp;geoType=place&amp;auto=1">Open the ' +
        esc(town.name) + ' housing needs assessment</a>';
  }

  // opts: { mode: 'public' | 'gated', reportBase: 'page.html?geoid=' (gated only) }.
  function popupHtml(town, data, contacts, contactsMissing, opts) {
    opts = opts || { mode: 'public' };
    var mode = opts.mode;
    return '<div class="lbm-popup"><h4>' + esc(town.name) + (town.county ? ' <span class="lbm-note">(' + esc(town.county) + ')</span>' : '') + '</h4><ul>' +
      town.awards.map(function (a) {
        var since = sinceHtml(a);
        var status = statusHtml(a);
        return '<li><strong>' + esc(projectName(a)) + '</strong>: ' + esc(sponsorName(a)) + ', ' + money(a.amount_awarded) + ', about ' +
          int(a.estimated_units) + ' ' + esc(PURPOSE_TEXT[a.purpose] || String(a.purpose || '').toLowerCase()) + ' homes (' + esc(roundLabel(data, a.round)) + ').' +
          (status ? '<br>' + status : '') +
          (since ? '<br>' + since : '') +
          (mode === 'gated' ? '<br>Contact: ' + contactHtml((contacts || {})[a.id], data, contactsMissing)
            : '<br>Questions: ' + publicContactHtml(a, data)) + '</li>';
      }).join('') + '</ul>' + reportLink(town, opts) + '</div>';
  }

  function countText(shown, all) {
    if (shown.awards === all.awards) {
      return int(all.awards) + ' awards, ' + millions(all.amount) + ', for about ' + int(all.units) + ' homes in ' + int(all.towns) + ' towns.';
    }
    return int(shown.awards) + ' of ' + int(all.awards) + ' awards, in ' + int(shown.towns) + (shown.towns === 1 ? ' town' : ' towns') +
      ': ' + (shown.amount ? millions(shown.amount) : '$0') + ' for about ' + int(shown.units) + ' homes.';
  }

  function cssVar(name, fallback) {
    try {
      var v = global.getComputedStyle(global.document.documentElement).getPropertyValue(name).trim();
      return v || fallback;
    } catch (e) { return fallback; }
  }

  var CO_BOUNDS = [[36.99, -109.06], [41.0, -102.04]];

  var COUNTIES = 'data/co-county-boundaries.json';
  function addCountyLines(L, map, dark) {
    if (typeof L.geoJSON !== 'function') return;
    map.createPane('lbmCounties');
    map.getPane('lbmCounties').style.zIndex = 350;   // above the tiles, below the pins
    map.getPane('lbmCounties').style.pointerEvents = 'none';
    getJSON(COUNTIES, true).then(function (gj) {
      if (!gj || !gj.features) return;
      L.geoJSON(gj, {
        pane: 'lbmCounties', interactive: false,
        // Lines only: a fill would sit over the tile labels when someone zooms in.
        style: { color: dark ? '#8b98a8' : '#6b7787', weight: 1, opacity: 0.8, fill: false }
      }).addTo(map);
    });
  }

  function initMap(el) {
    var L = global.L;
    if (!L || !el) return null;
    var map = L.map(el, { scrollWheelZoom: false, zoomSnap: 0.25 });
    map.fitBounds(CO_BOUNDS, { padding: [8, 8] });
    var dark = global.document.documentElement.getAttribute('data-theme') === 'dark';
    // OpenStreetMap streets by default, a Satellite choice and a scale bar (paul's map rule, 11 Nov 2026).
    if (global.COHOBasemaps) global.COHOBasemaps.standard(map, { dark: dark });
    // A browser that blocks the tile hosts shows no basemap at all. County lines from our own
    // copy of the Census boundaries give the pins a recognisable state either way.
    addCountyLines(L, map, dark);
    // Re-measure when the container changes size (a phone rotating, the page reflowing),
    // or Leaflet keeps the first size and leaves part of the map without tiles.
    if (typeof global.ResizeObserver === 'function') {
      try { new global.ResizeObserver(function () { map.invalidateSize(); }).observe(el); } catch (e) { /* map still works at its first size */ }
    }
    return { map: map, layer: L.layerGroup().addTo(map) };
  }

  // Every town answers a tap anywhere within 22px of its pin (a 44px target), measured on
  // screen. Pins can sit closer than that (Denver and Thornton are ~8px apart at state
  // zoom), so a tap that reaches more than one town opens a short list of those towns
  // to choose from instead of guessing; no town's 44px area is cut down by a neighbour.
  var MIN_HIT_RADIUS = 22;
  function pinRadius(t) { return 6 + 3 * Math.sqrt(t.awards.length - 1); }
  function hitRadius(t) { return Math.max(MIN_HIT_RADIUS, pinRadius(t)); }

  function townsNear(towns, point, project) {
    return (towns || []).map(function (t) {
      var p = project([t.lat, t.lng]);
      return { t: t, d: Math.sqrt(Math.pow(p.x - point.x, 2) + Math.pow(p.y - point.y, 2)) };
    }).filter(function (x) { return x.d <= hitRadius(x.t); })
      .sort(function (a, b) { return a.d - b.d || a.t.name.localeCompare(b.t.name); })
      .map(function (x) { return x.t; });
  }

  function nearestTown(towns, point, project) {
    var best = null, bestD = Infinity;
    (towns || []).forEach(function (t) {
      var p = project([t.lat, t.lng]);
      var d = Math.sqrt(Math.pow(p.x - point.x, 2) + Math.pow(p.y - point.y, 2));
      if (d <= hitRadius(t) && d < bestD) { best = t; bestD = d; }
    });
    return best;
  }

  // The town a search names: one whose name matches the search exactly, or else the
  // only town left. A shared award (Trinidad, Walsenburg, Fort Garland) keeps its other
  // towns on the map, so the remaining-town count alone would never open it.
  function townForSearch(towns, q) {
    var s = String(q || '').toLowerCase().trim();
    if (!s) return null;
    var exact = towns.filter(function (t) { return String(t.name).toLowerCase() === s; });
    if (exact.length === 1) return exact[0];
    return towns.length === 1 ? towns[0] : null;
  }

  function drawPins(state, awards) {
    if (!state.mapState) return 0;
    var L = global.L;
    var group = state.colourBy ? groups(state.data)[state.colourBy] : null;
    var colour = cssVar('--accent', '#096e65');
    state.mapState.layer.clearLayers();
    var towns = groupByTown(awards);
    towns.forEach(function (t) {
      var key = group ? townKey(t, group) : null;
      var mixed = key === MIXED;
      L.circleMarker([t.lat, t.lng], {
        radius: pinRadius(t), interactive: false,
        color: mixed ? '#333333' : '#ffffff', weight: mixed ? 2.5 : 1.5,
        fillColor: group ? colourFor(group, key) : colour, fillOpacity: 0.9
      }).addTo(state.mapState.layer);
    });
    state.shownTowns = towns;
    return towns.length;
  }

  // A town's awards open in a panel under the map rather than a popup: on a phone the
  // map is too narrow to hold several awards and their contacts.
  function showTown(state, town) {
    var el = global.document.querySelector('[data-lbm-detail]');
    if (!el) return;
    el.innerHTML = town ? popupHtml(town, state.data, state.contacts, state.contactsMissing, { mode: state.mode, reportBase: state.reportBase }) : '';
    el.hidden = !town;
  }

  // A tap that reaches several close pins: list them, nearest first, to pick one.
  function showChoice(state, towns) {
    var el = global.document.querySelector('[data-lbm-detail]');
    if (!el) return;
    el.innerHTML = '<div class="lbm-popup"><h4>' + towns.length + ' towns are close together here</h4>' +
      '<p class="lbm-note">Pick one, or zoom in on the map.</p><ul class="lbm-choice">' +
      towns.map(function (t) {
        var n = t.awards.length + (t.awards.length === 1 ? ' award' : ' awards');
        return '<li><button type="button" data-lbm-town="' + esc(t.geoid) + '">' + esc(t.name) +
          ' <span class="lbm-note">' + esc(n) + '</span></button></li>';
      }).join('') + '</ul></div>';
    el.hidden = false;
  }

  function onTap(state, towns) {
    if (towns.length === 1) showTown(state, towns[0]);
    else if (towns.length > 1) showChoice(state, towns);
  }

  // The same towns as the pins, as buttons: keyboard and screen-reader users cannot
  // reach an SVG pin, so this list is how they open a town without knowing its name.
  function townListHtml(towns) {
    return (towns || []).slice().sort(function (x, y) { return x.name.localeCompare(y.name); })
      .map(function (t) {
        var n = t.awards.length + (t.awards.length === 1 ? ' award' : ' awards');
        return '<li><button type="button" data-lbm-town="' + esc(t.geoid) + '">' + esc(t.name) +
          ' <span class="lbm-note">' + esc(n) + '</span></button></li>';
      }).join('');
  }

  // A search moves the map to what it found, so a town's pin is read against its own
  // name on the base map rather than a bigger neighbour's (Fruita's pin sits beside the
  // "Grand Junction" label at state zoom). An empty search goes back to the whole state.
  function fitToSearch(state, q) {
    if (!state.mapState) return;
    var map = state.mapState.map;
    var towns = state.towns || [];
    var town = townForSearch(towns, q);
    try {
      if (!String(q || '').trim() || !towns.length) map.fitBounds(CO_BOUNDS, { padding: [8, 8], animate: false });
      else if (town) map.setView([town.lat, town.lng], 11, { animate: false });
      else map.fitBounds(towns.map(function (t) { return [t.lat, t.lng]; }), { padding: [30, 30], maxZoom: 10, animate: false });
    } catch (e) { /* the map keeps its view */ }
  }

  function render(state) {
    var doc = global.document;
    var q = doc.getElementById('lbmSearch').value;
    state.filters = readFilters(doc);
    var colourSel = doc.querySelector('[data-lbm-colour]');
    state.colourBy = colourSel ? colourSel.value : null;
    var shown = filterAwards(state.data.awards, q, state.filters);
    // The public page's headline already gives the totals, so its unfiltered line is short.
    var all = summarize(state.data.awards);
    doc.querySelector('[data-lbm-count]').textContent = shown.length
      ? (state.mode !== 'gated' && shown.length === all.awards ? 'Showing all ' + int(all.awards) + ' awards in ' + int(all.towns) + ' towns.'
        : countText(summarize(shown), all))
      : 'No award matches that search and those filters. Try a town, county or grantee name, or set a filter back to all.';
    drawPins(state, shown);
    state.towns = groupByTown(shown);
    var legend = doc.querySelector('[data-lbm-legend]');
    if (legend) {
      legend.innerHTML = state.colourBy && shown.length ? legendHtml(groups(state.data)[state.colourBy], shown, state.towns) : '';
      legend.hidden = !legend.innerHTML;
    }
    var list = doc.querySelector('[data-lbm-towns]');
    if (list) list.innerHTML = townListHtml(state.towns);
    var listCount = doc.querySelector('[data-lbm-towns-count]');
    if (listCount) listCount.textContent = String(state.towns.length);
    var listLabel = doc.querySelector('[data-lbm-towns-word]');
    if (listLabel) listLabel.textContent = state.towns.length === 1 ? 'town' : 'towns';
    fitToSearch(state, q);
    // A search that names a town, or narrows to one, opens it; otherwise the panel waits for a tap.
    showTown(state, townForSearch(state.towns, q));
    current = { q: q, filters: state.filters, shown: shown };
    try { doc.dispatchEvent(new global.CustomEvent('lbm:change', { detail: current })); } catch (e) { /* old browser: the table keeps the search box's own listener */ }
  }

  // What the map shows now, for the page's table: the search, the filters and the awards.
  var current = null;
  function currentView() { return current; }

  // The controls go under the search box and the key under the map, on both pages, so
  // neither page's HTML has to repeat them.
  function mountControls(doc, data) {
    var search = doc.getElementById('lbmSearch');
    var mapEl = doc.getElementById('lbmMap');
    if (search && !doc.querySelector('[data-lbm-controls]')) {
      var box = doc.createElement('div');
      box.className = 'lbm-controls';
      box.setAttribute('data-lbm-controls', '');
      search.parentNode.insertBefore(box, search.nextSibling);
    }
    var controls = doc.querySelector('[data-lbm-controls]');
    if (controls) controls.innerHTML = controlsHtml(data);
    if (mapEl && !doc.querySelector('[data-lbm-legend]')) {
      var legend = doc.createElement('div');
      legend.className = 'lbm-legend';
      legend.setAttribute('data-lbm-legend', '');
      legend.hidden = true;
      mapEl.parentNode.insertBefore(legend, mapEl.nextSibling);
    }
  }

  // A section that names a contacts file or a report link is the gated version; anything else is public. The
  // gated page names the contacts file only for a team sign-in, so a member's copy keeps its report links and
  // never asks for a file the member site refuses it (member review, 7 Dec 2026); it then reads as contacts missing.
  function pageConfig(doc) {
    var el = doc.querySelector('[data-land-banking-map]');
    var contacts = el && el.getAttribute('data-lbm-contacts');
    var report = el && el.getAttribute('data-lbm-report');
    return contacts || report
      ? { mode: 'gated', contactsPath: contacts || null, reportBase: report || null }
      : { mode: 'public', contactsPath: null, reportBase: null };
  }

  function boot(data, contacts, cfg) {
    var doc = global.document;
    var m = data.meta || {};
    cfg = cfg || pageConfig(doc);
    var state = { data: data, mode: cfg.mode, reportBase: cfg.reportBase, contacts: contactIndex(contacts), contactsMissing: !contacts };
    var url = safeUrl(m.program_url);
    var email = safeEmail(m.program_email);
    var program = doc.querySelector('[data-lbm-program]');
    if (program) program.innerHTML =
      (url ? '<a href="' + esc(url) + '" target="_blank" rel="noopener">CHFA\'s program page</a>' : 'CHFA') +
      (email ? ' · <a href="mailto:' + esc(email) + '">' + esc(email) + '</a>' : '');
    var note = doc.querySelector('[data-lbm-note]');
    if (note) note.textContent = m.location_note || '';
    state.mapState = initMap(doc.getElementById('lbmMap'));
    if (state.mapState) {
      var map = state.mapState.map;
      var project = function (ll) { return map.latLngToContainerPoint(ll); };
      map.on('click', function (e) {
        onTap(state, townsNear(state.shownTowns, e.containerPoint, project));
      });
      map.on('mousemove', function (e) {
        var t = nearestTown(state.shownTowns, e.containerPoint, project);
        map.getContainer().style.cursor = t ? 'pointer' : '';
        map.getContainer().title = t ? t.name + ': ' + t.awards.length + (t.awards.length === 1 ? ' award' : ' awards') : '';
      });
    }
    mountControls(doc, data);
    doc.getElementById('lbmSearch').addEventListener('input', function () { render(state); });
    Array.prototype.forEach.call(doc.querySelectorAll('[data-lbm-filter], [data-lbm-colour]'), function (el) {
      el.addEventListener('change', function () { render(state); });
    });
    // Town buttons live in the list under the map and in the close-pins chooser.
    var section = doc.querySelector('[data-land-banking-map]');
    if (section) section.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-lbm-town]');
      if (!b) return;
      var geoid = b.getAttribute('data-lbm-town');
      var town = (state.towns || []).filter(function (t) { return t.geoid === geoid; })[0];
      showTown(state, town || null);
      var panel = doc.querySelector('[data-lbm-detail]');
      if (town && panel) panel.focus();
    });
    render(state);
    return state;
  }

  // no-store, like DataService.getJSON: a weekly data update must reach a returning browser.
  function getJSON(path, optional) {
    return global.fetch(path, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) { if (optional) return null; throw new Error('HTTP ' + r.status); }
      return r.json();
    }).catch(function (e) { if (optional) return null; throw e; });
  }

  // One request per page load, so a page that also renders the awards elsewhere
  // (the public table) shows the same snapshot as the map.
  // The status file is optional: without it the awards show as before, with no status line.
  var awardsLoad = null;
  function loadAwards() {
    if (!awardsLoad) awardsLoad = Promise.all([getJSON(AWARDS, false), getJSON(STATUS, true)]).then(function (r) {
      return attachStatus(r[0], r[1]);
    });
    return awardsLoad;
  }

  function attachStatus(data, status) {
    var by = (status && status.status) || {};
    data.statusLabels = (status && status.meta && status.meta.labels) || {};
    data.holderNote = (status && status.meta && status.meta.holder_note) || null;
    (data.awards || []).forEach(function (a) { if (by[a.id]) a.status = by[a.id]; });
    return data;
  }

  // Where the project on the site stands: a label, then the dated, sourced detail.
  function statusHtml(a, cls) {
    var s = a && a.status;
    if (!s || !s.label) return '';
    var links = (s.sources || []).map(function (x) {
      var u = safeUrl(x.url);
      return u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(x.title) + '</a>' : esc(x.title);
    }).join('; ');
    var checked = s.status === 'none_found' && s.checked ? ' (checked ' + esc(s.checked) + ')' : '';
    // The table's Status column names itself; the map popup needs the word.
    return '<span class="' + (cls || 'lbm-status') + '"><strong>' + (cls ? '' : 'Status: ') + esc(s.label) + '</strong>' + checked + '.' +
      (s.text ? ' ' + esc(s.text) : '') + (links ? ' <span class="lbm-note">(' + links + ')</span>' : '') + '</span>';
  }

  function start() {
    var doc = global.document;
    if (!doc || !doc.querySelector('[data-land-banking-map]')) return null;
    var cfg = pageConfig(doc);
    // Only the gated page names a contacts file; the public page never requests one.
    return Promise.all([loadAwards(), cfg.contactsPath ? getJSON(cfg.contactsPath, true) : null])
      .then(function (r) { boot(r[0], r[1], cfg); }).catch(function (e) {
      doc.querySelector('[data-lbm-count]').textContent = 'The award list could not be loaded (' + (e && e.message) + '). Try reloading the page.';
    });
  }

  if (global.document && !global.LandBankingMapNoAutoStart) {
    if (global.document.readyState === 'loading') global.document.addEventListener('DOMContentLoaded', start);
    else start();
  }

  return { contactIndex: contactIndex, filterAwards: filterAwards, summarize: summarize, groupByTown: groupByTown,
    popupHtml: popupHtml, groups: groups, townKey: townKey, colourFor: colourFor, legendHtml: legendHtml, controlsHtml: controlsHtml, current: currentView, holderOf: holderOf, PURPOSE_LABEL: PURPOSE_LABEL, sinceHtml: sinceHtml, projectName: projectName, sponsorName: sponsorName, showTown: showTown, townForSearch: townForSearch, hitRadius: hitRadius, nearestTown: nearestTown, townsNear: townsNear, onTap: onTap, townListHtml: townListHtml, contactHtml: contactHtml, publicContactHtml: publicContactHtml, pageConfig: pageConfig, loadAwards: loadAwards, attachStatus: attachStatus, statusHtml: statusHtml, start: start, countText: countText, boot: boot, AWARDS: AWARDS, STATUS: STATUS };
}));
