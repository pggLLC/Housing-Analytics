/**
 * js/pma-tract-picker.js
 * CHFA-compliant tract picker for the PMA tool.
 *
 * CHFA's 2025-26 Market Study Guide (Appendix A) is explicit: "Radius
 * boundaries are not allowed. The market boundary must include entire
 * census tracts." The buffer/radius mode in this tool is a first-pass
 * screening proxy. This module exposes the real interaction — click to
 * add / remove whole tracts, build a tract-union boundary, and pass the
 * explicit GEOID set to the analysis runner so aggregation respects the
 * picked set rather than a radius.
 *
 * Exposed as window.PMATractPicker. Depends on Leaflet (window.L) and
 * the tract_boundaries_co.geojson + tract_centroids_co.json files in
 * data/market/.
 */
(function () {
  'use strict';

  /* ── Constants ────────────────────────────────────────────────────── */
  var TRACT_BOUNDARIES_URL = 'data/market/tract_boundaries_co.geojson';
  var TRACT_CENTROIDS_URL  = 'data/market/tract_centroids_co.json';
  var BARRIERS_URL         = 'data/market/natural_barriers_co.geojson';
  var NEARBY_RADIUS_MI     = 12;     // show tracts within this radius of click
  var AUTOSELECT_RADIUS_MI = 4;      // pre-select tracts within this radius
                                     // (4 mi handles rural sites where the
                                     // closest tract centroid is ~3-4 mi away)
  // The site's own town is always in the starting market area (paul, 27 Nov
  // 2026: "the pma for bayfield doesn't include bayfield!"). A rural tract's
  // centre can sit 6-8 miles from the town inside it, so the radius alone
  // missed the site's own tract in Bayfield and about 120 other towns and
  // CDPs. Starting set: the tract the site is in, then every tract holding at
  // least TOWN_TRACT_SHARE of the town's 2020 homes. The town is the Census
  // place the site is in, or the nearest one within TOWN_EDGE_MI of its edge.
  var PLACE_BOUNDARIES_URL = 'data/co-place-boundaries.geojson';
  var PLACE_HOMES_URL      = 'data/market/census2020-place-tract-housing-co.json';
  var TOWN_TRACT_SHARE     = 0.10;
  var TOWN_EDGE_MI         = 1;

  var STYLE_UNSELECTED = {
    color:       '#7a7a7a',
    weight:      1,
    fillColor:   '#7a7a7a',
    fillOpacity: 0.04,
    dashArray:   '3 3'
  };
  var STYLE_SELECTED = {
    color:       '#096e65',
    weight:      2,
    fillColor:   '#096e65',
    fillOpacity: 0.18,
    dashArray:   null
  };
  /* A selected tract that a natural feature separates from the site, before
     the analyst applies the proposal: still in the market area, drawn so
     the analyst can see what Apply would remove. */
  var STYLE_PROPOSED_OUT = {
    color:       '#b91c1c',
    weight:      2,
    fillColor:   '#b91c1c',
    fillOpacity: 0.10,
    dashArray:   '6 4'
  };
  var STYLE_HOVER = {
    weight:      3,
    fillOpacity: 0.28
  };

  /* Color for the unified PMA boundary outline drawn on top of the
     individual tract polygons. Matches STYLE_SELECTED.color so the
     outline reads as part of the same set. Thicker stroke makes the
     PMA hull pop visually. */
  var STYLE_UNION_OUTLINE = {
    color:   '#096e65',
    weight:  4,
    opacity: 0.95
  };

  /* ── State ────────────────────────────────────────────────────────── */
  var _boundariesCache  = null;       // full GeoJSON FeatureCollection
  var _centroidsCache   = null;       // { GEOID: { lat, lon } }
  var _tractLayer       = null;       // L.GeoJSON layer for nearby tracts
  var _unionLayer       = null;       // L.LayerGroup of polylines tracing the PMA hull
  var _map              = null;       // active Leaflet map (for redrawing the union)
  var _selected         = new Set();  // selected tract GEOIDs
  var _autoSelected     = new Set();  // snapshot of init-time auto-pick (for curation diff)
  var _rationale        = '';         // analyst's per-PMA boundary rationale (CHFA Appendix A)
  var _onChange         = null;       // user callback(selectedGeoids)
  var _siteCenter       = null;       // { lat, lon }
  var _townCache        = null;       // Promise of { places, homes } or null parts
  var _home             = null;       // { siteTract, town: {geoid, name, tracts[]} } for the last init
  var _readyAt          = null;       // { lat, lon } of the last init that finished loading, or null
  var _load             = { state: 'idle' };  // the last init: idle | loading | ready | failed (see loadState)
  var _loadGen          = 0;          // bumped by each init, so a late answer for an earlier site is ignored
  var _barriersCache    = null;       // { features, generated }, or false when the file failed
  var _nf               = _nfOff();   // natural-feature option state (see getNaturalFeatures)
  var _nfGen            = 0;          // bumped on off/clear, so a late proposal is dropped

  function _nfOff() {
    return { status: 'off', reason: null, supported: null, vintage: null,
             proposed: [], kept: {}, preApply: null, rationaleSummary: null };
  }

  /* ── Persistence ──────────────────────────────────────────────────── */
  var STORAGE_KEY = 'coho.pmaTractPicker.v1';

  function _persist() {
    // A transient site (Use my location, or a point opened from a link) is not kept in the browser's storage.
    if (typeof window !== 'undefined' && window.CohoSiteTransient) return;
    try {
      var payload = {
        siteCenter: _siteCenter,
        selected: Array.from(_selected),
        autoSelected: Array.from(_autoSelected),
        rationale: _rationale,
        naturalFeatures: _nf,
        updated_at: Date.now()
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (e) { /* localStorage unavailable; non-fatal */ }
  }

  function _loadPersisted() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var p = JSON.parse(raw);
      // Drop if older than 7 days — tract selections shouldn't dangle forever
      if (!p || !p.updated_at || (Date.now() - p.updated_at) > 7 * 86400 * 1000) {
        localStorage.removeItem(STORAGE_KEY);
        return null;
      }
      return p;
    } catch (e) { return null; }
  }

  /* ── Utility ──────────────────────────────────────────────────────── */
  function _haversineMi(lat1, lon1, lat2, lon2) {
    var R = 3958.8;
    var dLat = (lat2 - lat1) * Math.PI / 180;
    var dLon = (lon2 - lon1) * Math.PI / 180;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // On the member site a sign-in that ran out while the page was open answers a data file with the sign-in page
  // (401 or 403, or a redirect to it), not the file. The error says so (err.signin), so the page can tell the reader to
  // reload and sign in, rather than to click tracts that never drew (paul, 29 Nov 2026: "TRACK PICKER IS EMPTY?").
  function _fetchJSON(url) {
    var fetcher = (window.fetchWithBase) ? window.fetchWithBase : window.fetch.bind(window);
    return fetcher(url).then(function (r) {
      if (!r || !r.ok) {
        var err = new Error('fetch failed: ' + url + (r ? ' (HTTP ' + r.status + ')' : ''));
        if (r && (r.status === 401 || r.status === 403)) err.signin = true;
        throw err;
      }
      var type = (r.headers && r.headers.get && r.headers.get('Content-Type')) || '';
      if (/text\/html/i.test(type)) {
        var html = new Error('fetch failed: ' + url + ' answered with a page, not data');
        html.signin = true;
        throw html;
      }
      return r.json();
    });
  }

  function _loadData() {
    var bP = _boundariesCache
      ? Promise.resolve(_boundariesCache)
      : _fetchJSON(TRACT_BOUNDARIES_URL).then(function (gj) {
          _boundariesCache = gj;
          return gj;
        });
    var cP = _centroidsCache
      ? Promise.resolve(_centroidsCache)
      : _fetchJSON(TRACT_CENTROIDS_URL).then(function (cj) {
          // Normalize to { GEOID: { lat, lon } }
          var map = {};
          var arr = Array.isArray(cj) ? cj : (cj && cj.tracts) || [];
          arr.forEach(function (t) {
            var gid = t.GEOID || t.geoid || t.GEOID20 || t.tract_geoid;
            var lat = t.lat || t.LAT || t.centroid_lat;
            var lon = t.lon || t.LON || t.centroid_lon;
            if (gid && typeof lat === 'number' && typeof lon === 'number') {
              map[gid] = { lat: lat, lon: lon };
            }
          });
          _centroidsCache = map;
          return map;
        });
    return Promise.all([bP, cP]).then(function (arr) {
      return { boundaries: arr[0], centroids: arr[1] };
    });
  }

  /* Town files are optional: if either is missing, the site's own tract is
     still added and the town step is skipped. */
  function _loadTownData() {
    if (!_townCache) {
      var soft = function (url) {
        try { return _fetchJSON(url).catch(function () { return null; }); }
        catch (e) { return Promise.resolve(null); }
      };
      _townCache = Promise.all([soft(PLACE_BOUNDARIES_URL), soft(PLACE_HOMES_URL)]).then(function (a) {
        return { places: a[0] && a[0].features ? a[0] : null, homes: a[1] && a[1].places ? a[1] : null };
      });
    }
    return _townCache;
  }

  function _rings(geom) {
    if (!geom) return [];
    if (geom.type === 'Polygon') return [geom.coordinates];
    if (geom.type === 'MultiPolygon') return geom.coordinates;
    return [];
  }
  function _featureContains(f, lat, lon) {
    return _rings(f && f.geometry).some(function (poly) {
      return poly.length && _ringContains(poly[0], lon, lat) &&
        !poly.slice(1).some(function (h) { return _ringContains(h, lon, lat); });
    });
  }
  // Miles from the point to the nearest edge of the feature (flat-earth, fine at a mile).
  function _edgeMiles(f, lat, lon) {
    var kx = 69.17 * Math.cos(lat * Math.PI / 180), ky = 69.05, best = Infinity;
    _rings(f && f.geometry).forEach(function (poly) {
      poly.forEach(function (ring) {
        for (var i = 1; i < ring.length; i++) {
          var ax = (ring[i - 1][0] - lon) * kx, ay = (ring[i - 1][1] - lat) * ky;
          var bx = (ring[i][0] - lon) * kx, by = (ring[i][1] - lat) * ky;
          var dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
          var t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
          var px = ax + t * dx, py = ay + t * dy, d = Math.sqrt(px * px + py * py);
          if (d < best) best = d;
        }
      });
    });
    return best;
  }

  /**
   * The site's home: the tract it is in, and its town with the tracts that
   * hold at least TOWN_TRACT_SHARE of the town's homes. Pure: a test can run it.
   */
  function homeTracts(lat, lon, tractFeatures, placeFC, placeHomes) {
    var siteTract = null;
    (tractFeatures || []).some(function (f) {
      if (_featureContains(f, lat, lon)) { siteTract = _featureGeoid(f); return true; }
      return false;
    });
    var town = null;
    if (placeFC && placeHomes && placeHomes.places) {
      var hit = null, near = null, nearD = Infinity;
      (placeFC.features || []).forEach(function (f) {
        if (hit) return;
        var gid = f.properties && (f.properties.geoid || f.properties.GEOID);
        if (!gid || !placeHomes.places[gid]) return;
        if (_featureContains(f, lat, lon)) { hit = f; return; }
        var d = _edgeMiles(f, lat, lon);
        if (d < nearD) { nearD = d; near = f; }
      });
      var pick = hit || (nearD <= TOWN_EDGE_MI ? near : null);
      if (pick) {
        var pg = pick.properties.geoid || pick.properties.GEOID;
        var info = placeHomes.places[pg], total = +info.housing_units || 0;
        var tracts = total > 0 ? (info.tracts || []).filter(function (t) {
          return (+t.housing_units || 0) / total >= TOWN_TRACT_SHARE;
        }).map(function (t) { return String(t.tract_geoid); }) : [];
        town = { geoid: pg, name: info.name || pick.properties.name, inside: !!hit, tracts: tracts };
      }
    }
    return { siteTract: siteTract, town: town };
  }

  /* The picker draws in the shared selectionPane (js/map-panes.js), above
     the county/QCT/DDA fills, so its tracts receive the clicks. Falls back to
     Leaflet's overlayPane where the shared stack is not loaded. */
  function _selectionPane(map) {
    var panes = window.MapPanes && typeof window.MapPanes.ensureStack === 'function'
      ? window.MapPanes.ensureStack(map) : null;
    return panes && panes.selectionPane ? panes.selectionPane : 'overlayPane';
  }

  /* ── Hover handlers (declared at module scope so styling
   *    helpers can re-apply them per feature redraw) ──────────────── */
  function _onLayerEvents(feature, layer) {
    var gid = _featureGeoid(feature);
    if (!gid) return;
    layer.on({
      click: function (e) {
        // A tract toggle is not a new site. Without this the click also
        // reached the map, which moved the site marker and re-ran the
        // analysis on every tract the analyst added or removed.
        if (e && window.L && window.L.DomEvent) window.L.DomEvent.stopPropagation(e);
        if (_selected.has(gid)) {
          _selected.delete(gid);
          // Removing a kept tract by hand undoes the keep, so no record
          // says "kept" for a tract the boundary leaves out.
          delete _nf.kept[gid];
        } else {
          _selected.add(gid);
        }
        _applyStyle(layer, gid);
        _changed();
      },
      mouseover: function () {
        layer.setStyle(STYLE_HOVER);
      },
      mouseout: function () {
        _applyStyle(layer, gid);
      }
    });
    layer.bindTooltip(_tooltipText(gid), { sticky: true, opacity: 0.9 });
  }

  function _tooltipText(gid) {
    var p = _proposalFor(gid);
    var state = _selected.has(gid) ? 'selected' : 'click to add';
    if (p) {
      var kept = Object.prototype.hasOwnProperty.call(_nf.kept, gid);
      if (kept) state += ' · kept across ' + p.feature;
      else if (_nf.status === 'proposed' && _selected.has(gid)) state += ' · proposed out: across ' + p.feature;
      else if (_nf.status === 'applied' && !_selected.has(gid)) state += ' · excluded: across ' + p.feature;
    }
    return 'Tract ' + gid + ' · ' + state;
  }

  function _proposalFor(gid) {
    if (_nf.status !== 'proposed' && _nf.status !== 'applied') return null;
    for (var i = 0; i < _nf.proposed.length; i++) {
      if (_nf.proposed[i].geoid === gid) return _nf.proposed[i];
    }
    return null;
  }

  /* Every selection change ends here: save, redraw the outline, tell the page. */
  function _changed() {
    // A keep belongs to a tract in the market area: a kept tract removed by
    // hand or by Clear all loses it, and adding it back needs a new choice.
    Object.keys(_nf.kept).forEach(function (gid) {
      if (!_selected.has(gid)) delete _nf.kept[gid];
    });
    // Before Apply the whole proposal (status, reason, tracts) follows the
    // selection, so a tract added across a feature is drawn and offered
    // Keep before Apply can remove it, and a selection that no longer
    // reaches a feature says so.
    if ((_nf.status === 'proposed' || _nf.status === 'no_features') && _barriersCache) {
      var r = _computeProposal(_barriersCache);
      _nf.status   = r.status;
      _nf.reason   = r.reason;
      _nf.proposed = r.exclusions;
      _restyleAll();
    }
    _syncRationaleSummary();
    _persist();
    _drawUnionOutline();
    if (typeof _onChange === 'function') _onChange(Array.from(_selected));
  }

  function _restyleAll() {
    if (!_tractLayer || typeof _tractLayer.eachLayer !== 'function') return;
    _tractLayer.eachLayer(function (layer) {
      var gid = layer && _featureGeoid(layer.feature);
      if (gid && layer.setStyle) _applyStyle(layer, gid);
    });
  }

  function _featureGeoid(feature) {
    if (!feature || !feature.properties) return null;
    return feature.properties.GEOID ||
           feature.properties.geoid ||
           feature.properties.GEOID20 ||
           null;
  }

  function _applyStyle(layer, gid) {
    var style = _selected.has(gid) ? STYLE_SELECTED : STYLE_UNSELECTED;
    if (_selected.has(gid) && _nf.status === 'proposed' && _proposalFor(gid) &&
        !Object.prototype.hasOwnProperty.call(_nf.kept, gid)) {
      style = STYLE_PROPOSED_OUT;
    }
    layer.setStyle(style);
    if (typeof layer.setTooltipContent === 'function' && layer.getTooltip && layer.getTooltip()) {
      layer.setTooltipContent(_tooltipText(gid));
    }
  }

  /* ── Public API ───────────────────────────────────────────────────── */

  /**
   * Initialize the tract picker at a given click point.
   * Fetches boundaries + centroids if not cached, filters to tracts
   * whose centroid is within NEARBY_RADIUS_MI miles, pre-selects those
   * within AUTOSELECT_RADIUS_MI miles, and renders the GeoJSON layer.
   *
   * @param {L.Map}    map
   * @param {number}   lat
   * @param {number}   lon
   * @param {function} [onChange] — called with Array<GEOID> on each toggle
   * @returns {Promise<{selected: string[], visible: number}>}
   */
  function init(map, lat, lon, onChange) {
    if (!window.L || !map || typeof lat !== 'number' || typeof lon !== 'number') {
      return Promise.reject(new Error('PMATractPicker.init: invalid arguments'));
    }
    // clear() resets the site, so it runs first; before 2026-10-17 it ran
    // after, which left the site null for the saved selection and for the
    // natural-feature test.
    clear(map);
    _siteCenter = { lat: lat, lon: lon };
    _onChange   = onChange || null;
    var gen = ++_loadGen;
    _load = { state: 'loading', lat: lat, lon: lon };

    return Promise.all([_loadData(), _loadTownData()]).then(function (both) {
      var data = both[0], townData = both[1] || {};
      _home = homeTracts(lat, lon, data.boundaries.features, townData.places, townData.homes);
      var homeSet = new Set();
      if (_home.siteTract) homeSet.add(_home.siteTract);
      if (_home.town) _home.town.tracts.forEach(function (g) { homeSet.add(g); });
      // Filter to nearby tracts by centroid distance; the site's own tract and
      // town tracts are always drawn, however far their centres are.
      var nearby = (data.boundaries.features || []).filter(function (f) {
        var gid = _featureGeoid(f);
        if (!gid) return false;
        if (homeSet.has(gid)) return true;
        var c = data.centroids[gid];
        if (!c) return false;
        return _haversineMi(lat, lon, c.lat, c.lon) <= NEARBY_RADIUS_MI;
      });

      // Restore persisted selection if the user is returning to the same site
      // (within ~0.5 mi of the prior init point) — otherwise pre-select from
      // the auto-radius. 0.5 mi tolerance handles small map drag jiggles +
      // refining a site location across reloads.
      var persisted = _loadPersisted();
      var sameSite = persisted && persisted.siteCenter &&
        _haversineMi(lat, lon, persisted.siteCenter.lat, persisted.siteCenter.lon) < 0.5;

      // A saved set nobody edited (it equals its own auto-pick) is drawn again
      // with today's rule, so a set saved before the own-town fix gets the town.
      var savedUnedited = sameSite && persisted.selected && persisted.autoSelected &&
        _setsEqual(new Set(persisted.selected), new Set(persisted.autoSelected)) &&
        !(persisted.naturalFeatures && persisted.naturalFeatures.status === 'applied');
      _selected = new Set();
      if (savedUnedited) {
        _rationale = persisted.rationale || '';
        sameSite = false;
      }
      var restored = !!(sameSite && persisted.selected && persisted.selected.length);
      if (restored) {
        persisted.selected.forEach(function (gid) { _selected.add(gid); });
        _rationale = persisted.rationale || '';
        if (persisted.naturalFeatures && persisted.naturalFeatures.status) {
          _nf = Object.assign(_nfOff(), persisted.naturalFeatures);
          // Crossings and the protected site tract were computed from the
          // saved point. A moved site gets back its selection from before
          // Apply, without the generated sentence, and the option starts off.
          var moved = Math.abs(persisted.siteCenter.lat - lat) > 1e-7 ||
            Math.abs(persisted.siteCenter.lon - lon) > 1e-7;
          if (moved && _nf.status === 'applied') {
            if (Array.isArray(_nf.preApply)) _selected = new Set(_nf.preApply);
            var marker = _nf.rationaleSummary;
            if (marker && _rationale.indexOf(marker) >= 0) {
              _rationale = _rationale.replace(marker, '').replace(/\n{2,}/g, '\n').trim();
            }
            _nf = _nfOff();
          }
        }
        console.log('[PMATractPicker] restored ' + _selected.size + ' tracts from localStorage');
      } else {
        nearby.forEach(function (f) {
          var gid = _featureGeoid(f);
          var c   = data.centroids[gid];
          if (c && _haversineMi(lat, lon, c.lat, c.lon) <= AUTOSELECT_RADIUS_MI) {
            _selected.add(gid);
          }
        });
      }

      // If the radius picked nothing (rural with sparse centroids), grab
      // the single closest tract so the user has a working starting set.
      // The site's own tract and town are added on top, so this pick stays.
      if (_selected.size === 0 && nearby.length > 0) {
        var closest = null, bestD = Infinity;
        nearby.forEach(function (f) {
          var gid = _featureGeoid(f);
          var c   = data.centroids[gid];
          if (!c) return;
          var d = _haversineMi(lat, lon, c.lat, c.lon);
          if (d < bestD) { bestD = d; closest = gid; }
        });
        if (closest) _selected.add(closest);
      }
      if (!restored) {
        homeSet.forEach(function (gid) { _selected.add(gid); });
      }

      // Snapshot the auto-pick set so we can later tell whether the analyst
      // has actually curated the boundary (CHFA Appendix A expects a justified
      // tract set, not an unedited radius snapped to tract edges).
      _autoSelected = sameSite && persisted.autoSelected && persisted.autoSelected.length
        ? new Set(persisted.autoSelected)
        : new Set(_selected);
      _persist();

      _tractLayer = window.L.geoJSON(
        { type: 'FeatureCollection', features: nearby },
        {
          pane: _selectionPane(map),
          style: function (feature) {
            var gid = _featureGeoid(feature);
            return _selected.has(gid) ? STYLE_SELECTED : STYLE_UNSELECTED;
          },
          onEachFeature: _onLayerEvents
        }
      ).addTo(map);

      _map = map;
      _drawUnionOutline();

      if (typeof _onChange === 'function') _onChange(Array.from(_selected));

      _readyAt = { lat: lat, lon: lon };
      if (gen === _loadGen) _load = { state: 'ready', lat: lat, lon: lon };

      console.log('[PMATractPicker] init: ' + nearby.length + ' visible, ' +
        _selected.size + ' pre-selected near ' + lat.toFixed(4) + ',' + lon.toFixed(4));

      return { selected: Array.from(_selected), visible: nearby.length };
    }).catch(function (err) {
      // After the step above, so a file that loads but cannot be drawn counts as a failed load too.
      if (gen === _loadGen) _load = { state: 'failed', lat: lat, lon: lon, signin: !!(err && err.signin) };
      throw err;
    });
  }

  /**
   * Compute the union outline of the currently-selected tract polygons
   * by deduplicating shared interior edges. Each edge that appears in
   * exactly one selected polygon is a hull edge; edges that appear in
   * two adjacent selected polygons are interior and we drop them.
   *
   * Renders the surviving edges as a single LayerGroup of polylines
   * styled as STYLE_UNION_OUTLINE so the PMA reads as one merged shape
   * sitting on top of the per-tract fill.
   *
   * Pure-JS, no turf.js needed. Vertex precision: rounds to ~5 decimals
   * (≈1 m) so floating-point jitter from the source geojson doesn't
   * defeat the dedup.
   */
  function _drawUnionOutline() {
    if (!_map || !window.L) return;
    if (_unionLayer) {
      try { _map.removeLayer(_unionLayer); } catch (e) { /* ignore */ }
      _unionLayer = null;
    }
    if (!_selected.size || !_boundariesCache) return;

    // Collect the selected polygons (with their outer rings).
    // Source data: TIGER state file simplified per-tract — adjacent tracts
    // do NOT share byte-identical vertices, so pure string-key dedup of
    // edges only catches ~7% of true tract-tract seams. Switched to a
    // topology test: for each edge, offset its midpoint slightly
    // perpendicular OUTWARD; if that outside-point is inside any OTHER
    // selected polygon, treat the edge as a shared seam (interior).
    var selectedRings = [];
    (_boundariesCache.features || []).forEach(function (f) {
      var gid = _featureGeoid(f);
      if (!_selected.has(gid) || !f.geometry) return;
      var coords = f.geometry.coordinates;
      if (f.geometry.type === 'Polygon') {
        selectedRings.push({ gid: gid, rings: coords });
      } else if (f.geometry.type === 'MultiPolygon') {
        coords.forEach(function (poly) { selectedRings.push({ gid: gid, rings: poly }); });
      }
    });
    if (!selectedRings.length) return;

    // Point-in-polygon: standard ray-casting on the outer ring only.
    function _pip(point, ring) {
      var x = point[0], y = point[1];
      var inside = false;
      for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        var xi = ring[i][0], yi = ring[i][1];
        var xj = ring[j][0], yj = ring[j][1];
        var intersect = ((yi > y) !== (yj > y)) &&
          (x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi);
        if (intersect) inside = !inside;
      }
      return inside;
    }

    // ε for perpendicular offset — small enough to land just outside the
    // current edge but inside an adjacent polygon if one exists. At ~CO
    // latitude, 0.00015° ≈ 16 m, smaller than the 4dp source precision
    // gap (~10-100 m typical) but enough to clear floating-point noise.
    var EPS_DEG = 0.00015;

    var hullSegments = [];

    selectedRings.forEach(function (s) {
      // Walk the outer ring only (s.rings[0]) — holes don't matter for
      // the PMA hull.
      var ring = s.rings[0];
      for (var i = 0; i < ring.length - 1; i++) {
        var a = ring[i], b = ring[i + 1];
        var mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
        // Edge vector
        var dx = b[0] - a[0], dy = b[1] - a[1];
        var len = Math.sqrt(dx * dx + dy * dy) || 1;
        // Right-perpendicular unit, scaled to EPS_DEG
        var nx = (dy / len) * EPS_DEG;
        var ny = (-dx / len) * EPS_DEG;
        // Probe both sides — one will land outside the current tract.
        var pLeft  = [mx + nx, my + ny];
        var pRight = [mx - nx, my - ny];
        // Determine which side is OUTSIDE the current tract.
        var leftInsideSelf  = _pip(pLeft, ring);
        var rightInsideSelf = _pip(pRight, ring);
        var outsidePoint = leftInsideSelf ? pRight : pLeft;
        // If the outside-point lies inside any OTHER selected polygon,
        // this edge is a shared seam → interior. Skip drawing.
        var isInteriorSeam = false;
        for (var k = 0; k < selectedRings.length; k++) {
          var other = selectedRings[k];
          if (other.gid === s.gid) continue;
          if (_pip(outsidePoint, other.rings[0])) {
            isInteriorSeam = true;
            break;
          }
        }
        if (!isInteriorSeam) {
          // GeoJSON [lon, lat] → Leaflet [lat, lon]
          hullSegments.push([[a[1], a[0]], [b[1], b[0]]]);
        }
      }
    });

    if (!hullSegments.length) return;
    var lines = hullSegments.map(function (seg) {
      // Same pane as the tracts so the outline draws above the county fills;
      // not interactive, so it never takes a click meant for a tract.
      return window.L.polyline(seg, Object.assign({}, STYLE_UNION_OUTLINE,
        { pane: _selectionPane(_map), interactive: false }));
    });
    _unionLayer = window.L.layerGroup(lines).addTo(_map);
  }

  /**
   * Remove the tract layer from the map and reset state.
   * @param {L.Map} map
   */
  function clear(map) {
    if (_tractLayer && map) {
      try { map.removeLayer(_tractLayer); } catch (e) { /* ignore */ }
    }
    if (_unionLayer && map) {
      try { map.removeLayer(_unionLayer); } catch (e) { /* ignore */ }
    }
    _tractLayer   = null;
    _unionLayer   = null;
    _map          = null;
    _selected     = new Set();
    _autoSelected = new Set();
    _rationale    = '';
    _siteCenter   = null;
    _home         = null;
    _readyAt      = null;
    _load         = { state: 'idle' };
    _loadGen++;
    _nf           = _nfOff();
    _nfGen++;
  }

  function _setsEqual(a, b) {
    if (a.size !== b.size) return false;
    var ok = true;
    a.forEach(function (v) { if (!b.has(v)) ok = false; });
    return ok;
  }

  /**
   * True when the analyst has either toggled any tract relative to the
   * auto-pick OR written a non-empty rationale. We treat a written rationale
   * as curation even without a tract toggle — sometimes the auto-ring is the
   * right answer and the analyst explains why.
   */
  function wasCurated() {
    if (_rationale && _rationale.trim().length > 0) return true;
    return !_setsEqual(_selected, _autoSelected);
  }

  function setRationale(text) {
    _rationale = String(text == null ? '' : text).slice(0, 2000);
    _persist();
  }

  function getRationale() {
    return _rationale;
  }

  /**
   * @returns {object} metadata for justification narrative + audit trail
   */
  function getCurationMetadata() {
    return {
      autoSelected:        Array.from(_autoSelected).sort(),
      selected:            Array.from(_selected).sort(),
      curated:             wasCurated(),
      rationale:           _rationale,
      autoSelectRadiusMi:  AUTOSELECT_RADIUS_MI,
      naturalFeatures:     getNaturalFeatures()
    };
  }

  /**
   * @returns {string[]} currently-selected tract GEOIDs
   */
  /** The site's own tract and town from the last init: { siteTract, town } or null. */
  function getHome() {
    return _home ? JSON.parse(JSON.stringify(_home)) : null;
  }

  function getSelectedGeoids() {
    return Array.from(_selected);
  }

  function getCount() {
    return _selected.size;
  }

  // Where the picker last finished loading, even when nothing near the site could be picked (a rural site with no
  // tract centroid within 12 miles). Null before the first load and after clear(). Market check's link waits on this
  // (js/components/ma-site-link.js), not on the selection count.
  function readyAt() {
    return _readyAt ? { lat: _readyAt.lat, lon: _readyAt.lon } : null;
  }

  // How the last init went: { state: 'idle' } before any, else 'loading', 'ready' or 'failed' with its site, and on a
  // failure signin: true when the files came back as the member sign-in page. Run Analysis reads this, so an empty
  // picker that is still loading, or that never loaded, is not reported as one the reader has to fill.
  function loadState() {
    var o = { state: _load.state };
    if (_load.state !== 'idle') { o.lat = _load.lat; o.lon = _load.lon; }
    if (_load.state === 'failed') o.signin = !!_load.signin;
    return o;
  }

  /**
   * Build a GeoJSON FeatureCollection of the selected whole-tract polygons.
   * Leaflet can render this directly, and downstream aggregation can use the
   * explicit GEOID list without pretending the boundary is a radius or hull.
   *
   * @returns {object|null} GeoJSON FeatureCollection or null when empty
   */
  function getBoundary() {
    if (_selected.size === 0 || !_boundariesCache || !Array.isArray(_boundariesCache.features)) return null;
    var selected = _boundariesCache.features.filter(function (f) {
      var gid = _featureGeoid(f);
      return gid && _selected.has(gid);
    });
    if (!selected.length) return null;
    var curated = wasCurated();
    return {
      type: 'FeatureCollection',
      properties: {
        source:      'pma-tract-picker',
        tract_count: selected.length,
        curated:     curated,
        rationale:   _rationale || null
      },
      features: selected.map(function (f) {
        var copy = {
          type: 'Feature',
          properties: Object.assign({}, f.properties || {}),
          geometry: f.geometry
        };
        copy.properties.source   = 'pma-tract-picker';
        copy.properties.selected = true;
        return copy;
      })
    };
  }

  function clearSelection() {
    _selected = new Set();
    _restyleAll();
    _changed();
  }

  // Replace the selection with whole tracts chosen elsewhere: Market check's market area, opened here from its
  // "Full Market Analysis" link (js/components/ma-site-link.js). Only 11-digit tract GEOIDs are taken. A list that
  // differs from the 4-mile auto-pick counts as curated, as a hand edit does.
  function setSelection(geoids) {
    _selected = new Set((geoids || []).map(String).filter(function (g) { return /^\d{11}$/.test(g); }));
    // A regional or county area can reach past the 12-mile layer drawn at init. Draw those tracts too, so each one can
    // be clicked, inspected and removed like the rest (the layer's own style and click handlers apply to added data).
    if (_tractLayer && typeof _tractLayer.addData === 'function' && typeof _tractLayer.eachLayer === 'function' &&
        _boundariesCache && Array.isArray(_boundariesCache.features)) {
      var drawn = new Set();
      _tractLayer.eachLayer(function (layer) { var g = layer && _featureGeoid(layer.feature); if (g) drawn.add(g); });
      var missing = _boundariesCache.features.filter(function (f) {
        var g = _featureGeoid(f);
        return g && _selected.has(g) && !drawn.has(g);
      });
      if (missing.length) _tractLayer.addData({ type: 'FeatureCollection', features: missing });
    }
    // Natural-feature state restored for the earlier selection (its proposal, exclusions and pre-Apply snapshot)
    // belongs to tracts no longer selected: drop it, and any pending proposal, as turning the option off does, so the
    // report does not credit exclusions to this area and Off cannot bring the old tracts back. Its sentence leaves
    // the rationale with it.
    var marker = _nf.rationaleSummary;
    _nf = _nfOff();
    _nf.rationaleSummary = marker;
    _nfGen++;
    _restyleAll();
    _changed();
    return _selected.size;
  }

  /* ── Natural features as a market-area limit ─────────────────────── */
  // Off by default. Turned on, COHO proposes the selected tracts that a
  // supported feature separates from the site (PMABarriers.
  // proposeTractExclusions); nothing leaves the market area until Apply.
  // A tract a bridge or interchange connects is kept with the analyst's
  // reason, and turning the option off restores the selection from before
  // Apply. Tracts stay whole: counts are sums over getSelectedGeoids().

  function _loadBarriers() {
    // Only a loaded file is kept; a failed load is retried the next time
    // the option is turned on.
    if (_barriersCache) return Promise.resolve(_barriersCache);
    return _fetchJSON(BARRIERS_URL).then(function (gj) {
      var features = gj && Array.isArray(gj.features) ? gj.features : [];
      _barriersCache = features.length
        ? { features: features, generated: (gj.meta && gj.meta.generated) || null }
        : null;
      return _barriersCache || false;
    }).catch(function () {
      _barriersCache = null;
      return false;
    });
  }

  function _ringContains(ring, x, y) {
    var inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }

  /* The tract the site sits in. It is never proposed for exclusion: a
     market area without the site's own tract is not a market area. A point
     inside a hole belongs to the tract that fills the hole, not this one. */
  function _siteGeoid() {
    if (!_siteCenter || !_boundariesCache) return null;
    var x = _siteCenter.lon, y = _siteCenter.lat;
    var features = _boundariesCache.features || [];
    for (var i = 0; i < features.length; i++) {
      var g = features[i].geometry;
      if (!g) continue;
      var polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      for (var k = 0; k < polys.length; k++) {
        var rings = polys[k];
        if (!rings[0] || !_ringContains(rings[0], x, y)) continue;
        var inHole = false;
        for (var h = 1; h < rings.length; h++) {
          if (rings[h] && _ringContains(rings[h], x, y)) { inHole = true; break; }
        }
        if (!inHole) return _featureGeoid(features[i]);
      }
    }
    return null;
  }

  function _computeProposal(barriers) {
    var B = window.PMABarriers;
    var tracts = Array.from(_selected).map(function (gid) {
      var c = _centroidsCache && _centroidsCache[gid];
      return c ? { geoid: gid, lat: c.lat, lon: c.lon } : null;
    }).filter(Boolean);
    if (!B || typeof B.proposeTractExclusions !== 'function') {
      return { status: 'unavailable', reason: 'the natural-feature module did not load', supported: null, exclusions: [] };
    }
    return B.proposeTractExclusions(_siteCenter.lat, _siteCenter.lon, tracts,
      barriers ? barriers.features : null, _siteGeoid());
  }

  /**
   * Turn the option on: propose exclusions from the current selection.
   * @returns {Promise<object>} getNaturalFeatures()
   */
  function proposeNaturalFeatures() {
    if (!_siteCenter) return Promise.resolve(getNaturalFeatures());
    var gen = ++_nfGen;
    return _loadBarriers().then(function (barriers) {
      // Turned off, or a new site, while the file was loading.
      if (gen !== _nfGen) return getNaturalFeatures();
      var r = _computeProposal(barriers);
      _nf = Object.assign(_nfOff(), {
        status:    r.status,
        reason:    r.reason,
        supported: r.supported,
        vintage:   barriers ? barriers.generated : null,
        proposed:  r.exclusions,
        kept:      _nf.kept || {},
        rationaleSummary: _nf.rationaleSummary || null
      });
      _restyleAll();
      _persist();
      return getNaturalFeatures();
    });
  }

  /**
   * Remove the proposed tracts that are not kept. The proposal is re-run on
   * the selection as it stands, so tracts added since it was drawn are tested
   * too. The selection from before Apply is stored for turning the option off.
   * @returns {object} getNaturalFeatures()
   */
  function applyNaturalFeatures() {
    if (_nf.status !== 'proposed') return getNaturalFeatures();
    // Exactly the proposal on screen (kept current by _changed), no other.
    _nf.preApply = Array.from(_selected).sort();
    _nf.status   = 'applied';
    _nf.proposed.forEach(function (p) {
      if (!Object.prototype.hasOwnProperty.call(_nf.kept, p.geoid)) _selected.delete(p.geoid);
    });
    // Pre-fill the rationale with what was done; the analyst can edit it.
    var summary = naturalFeatureSummary();
    if (summary && _rationale.indexOf(summary) < 0) {
      _rationale = (_rationale.trim() ? _rationale.trim() + '\n' : '') + summary;
      _nf.rationaleSummary = summary;
    }
    _restyleAll();
    _changed();
    return getNaturalFeatures();
  }

  /* The sentence Apply wrote into the rationale follows later keeps and
     re-adds, and leaves when the option is turned off, so the rationale
     never disagrees with the narrative's own count. The marker is saved
     with the state, so this holds after a reload too. Text the analyst
     edited no longer contains the marker and is left alone. */
  function _syncRationaleSummary() {
    var marker = _nf.rationaleSummary;
    if (!marker || _rationale.indexOf(marker) < 0) return;
    var next = naturalFeatureSummary();
    if (next === marker) return;
    _rationale = _rationale.replace(marker, next).replace(/\n{2,}/g, '\n').trim();
    _nf.rationaleSummary = next || null;
  }

  /**
   * Keep (or stop keeping) a proposed tract because a crossing connects it.
   * After Apply, keeping puts the tract back and un-keeping removes it.
   */
  function setNaturalFeatureKeep(geoid, keep, reason) {
    if (!_proposalFor(geoid)) return getNaturalFeatures();
    if (keep) _nf.kept[geoid] = String(reason == null ? '' : reason).slice(0, 200);
    else delete _nf.kept[geoid];
    if (_nf.status === 'applied') {
      if (keep) _selected.add(geoid); else _selected.delete(geoid);
    }
    _restyleAll();
    _changed();
    return getNaturalFeatures();
  }

  /** Turn the option off; an applied proposal is undone exactly. */
  function turnOffNaturalFeatures() {
    if (_nf.status === 'applied' && Array.isArray(_nf.preApply)) {
      _selected = new Set(_nf.preApply);
    }
    var marker = _nf.rationaleSummary;
    _nf = _nfOff();
    _nf.rationaleSummary = marker;   // so _changed() takes the sentence out
    _nfGen++;
    _restyleAll();
    _changed();
    return getNaturalFeatures();
  }

  /**
   * The option's state, as every surface reads it (narrative, audit export,
   * saved run). Each proposed tract carries how it got its state:
   * 'proposed out' (before Apply), 'excluded by feature', 'kept: crossing',
   * or 're-added by analyst' (excluded, then clicked back in).
   */
  function getNaturalFeatures() {
    var out = { status: _nf.status };
    if (_nf.status === 'off') return out;
    out.reason           = _nf.reason;
    out.supportedFeatures = _nf.supported;
    out.inventoryVintage = _nf.vintage;
    out.test             = 'straight line from the site to the tract centroid crosses the feature';
    out.preApply         = _nf.preApply ? _nf.preApply.slice() : null;
    out.tracts = _nf.proposed.map(function (p) {
      var kept = Object.prototype.hasOwnProperty.call(_nf.kept, p.geoid);
      var inSet = _selected.has(p.geoid);
      var state;
      if (kept && (inSet || _nf.status === 'proposed')) state = 'kept: crossing';
      else if (_nf.status === 'proposed') state = 'proposed out';
      else state = inSet ? 're-added by analyst' : 'excluded by feature';
      var t = { geoid: p.geoid, feature: p.feature, featureType: p.featureType, state: state };
      if (state === 'kept: crossing') t.keepReason = _nf.kept[p.geoid];
      return t;
    });
    return out;
  }

  /** A plain sentence for the rationale box, generated from getNaturalFeatures(). */
  function naturalFeatureSummary() {
    var nf = getNaturalFeatures();
    if (nf.status !== 'applied') return '';
    var excluded = nf.tracts.filter(function (t) { return t.state === 'excluded by feature'; });
    var kept = nf.tracts.filter(function (t) { return t.state === 'kept: crossing'; });
    var features = [];
    excluded.forEach(function (t) { if (features.indexOf(t.feature) < 0) features.push(t.feature); });
    var text = 'Excluded ' + excluded.length + ' tract' + (excluded.length === 1 ? '' : 's') +
      (features.length ? ' across ' + features.join(', ') : '') + '.';
    if (kept.length) {
      text += ' Kept ' + kept.length + ' for crossings: ' + kept.map(function (t) {
        return t.geoid + (t.keepReason ? ' (' + t.keepReason + ')' : '');
      }).join('; ') + '.';
    }
    return text;
  }

  window.PMATractPicker = {
    init:                init,
    clear:               clear,
    getSelectedGeoids:   getSelectedGeoids,
    getCount:            getCount,
    readyAt:             readyAt,
    loadState:           loadState,
    clearSelection:      clearSelection,
    setSelection:        setSelection,
    getBoundary:         getBoundary,
    wasCurated:          wasCurated,
    setRationale:        setRationale,
    getRationale:        getRationale,
    getCurationMetadata: getCurationMetadata,
    proposeNaturalFeatures: proposeNaturalFeatures,
    applyNaturalFeatures:   applyNaturalFeatures,
    setNaturalFeatureKeep:  setNaturalFeatureKeep,
    turnOffNaturalFeatures: turnOffNaturalFeatures,
    getNaturalFeatures:     getNaturalFeatures,
    naturalFeatureSummary:  naturalFeatureSummary,
    siteGeoid:              _siteGeoid,
    getHome:                getHome,
    homeTracts:             homeTracts
  };
})();
