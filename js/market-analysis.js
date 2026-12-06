/**
 * js/market-analysis.js
 * Primary market area (PMA) scoring engine.
 *
 * Responsibilities:
 *  - Leaflet map initialization & site marker placement
 *  - PMA circular buffer calculation via Haversine distance
 *  - ACS tract metric aggregation within buffer
 *  - HUD LIHTC project filtering & counting
 *  - 5-dimension weighted PMA scoring:
 *      Demand (30%), Capture Risk (25%), Rent Pressure (15%),
 *      Land/Supply (15%), Workforce (15%)
 *  - CHFA-style capture-rate simulator
 *  - JSON + CSV export utilities
 *
 * Data loaded via DataService.getJSON() — no hardcoded fetch() calls.
 */
(function () {
  'use strict';

  /* ── Constants ─────────────────────────────────────────────────── */
  var BUFFER_OPTIONS   = [3, 5, 10, 15]; // miles
  var PMAScoring = window.PMAMarketScoring;
  var COMMUTE_SHAPED_MODULE_SRC = 'js/pma-commute-shaped.js';

  /**
   * Get county-specific 4-person AMI from HudFmr connector. Returns null
   * if the county FIPS can't be resolved or HudFmr hasn't loaded — callers
   * must handle the null case explicitly rather than relying on a statewide
   * substitute (see scoreRentPressure / workforce scorer for the pattern).
   * @param {string|null} countyFips - 5-digit county FIPS code
   * @returns {number|null} 4-person AMI in dollars, or null if unresolved
   */
  function _getCountyAmi(countyFips) {
    if (countyFips && window.HudFmr) {
      try {
        var summary = window.HudFmr.getSummaryByFips(countyFips);
        if (summary && summary.ami_4person && summary.ami_4person > 0) {
          return summary.ami_4person;
        }
      } catch (e) { /* fall through */ }
    }
    return null;
  }
  var STATEWIDE_TRACT_COUNT = 1500;      // expected Colorado census tract count (~2020 Census)
  var COVERAGE_PRODUCTION_THRESHOLD = 0.80; // 80% = production-ready threshold

  // PMA dimension weights (must sum to 1.0)
  var WEIGHTS = PMAScoring.WEIGHTS;

  // Risk thresholds (per PMA_SCORING.md)
  var RISK = PMAScoring.RISK;

  /* ── State ─────────────────────────────────────────────────────── */
  var map          = null;
  var siteMarker   = null;
  var bufferCircle = null;
  var todCircle    = null;   // QAP transit-oriented (TOD) ring; distance from _qapTod()
  var todMarkers   = null;   // L.layerGroup for highlighted transit stops inside the TOD ring
  var isochroneRingsLayer = null;  // L.featureGroup of walking + biking rings
  var siteLatLng   = null;
  // Must match the `selected` option of #pmaBufferSelect in
  // market-analysis.html and _bufferMiles in js/pma-ui-controller.js —
  // guarded by a three-way agreement test in test/pma-scoring.test.js
  // (#1160). bindBufferSelect() re-syncs from the live select at init.
  var bufferMiles  = 3;

  // CHFA QAP transit points (Project Location criterion). The adopted plan
  // and the draft differ, so both are shown and labelled. Must agree with the
  // "b. Three Five points … TOC or TOD site" redline in
  // data/audit/chfa-qap-watch.json — guarded by test/qap-tod-points.test.js.
  var QAP_TOD = {
    section:       '§5.B.2.b',
    adoptedPoints: 5,
    adoptedPlan:   'adopted 2027–28 QAP',
    draftPoints:   5,
    draftPlan:     'adopted 2027–28 QAP',
    ruralSection:  '§5.B.3.b'
  };
  var QAP_TOD_POINTS_LABEL = QAP_TOD.adoptedPoints + ' CHFA pts';

  // Walking + biking ring radii (miles). The ½-mile walking ring is the
  // canonical CHFA TOD-scoring ring drawn separately as `todCircle` — skipped
  // here to avoid visual overlap. Mode is used for tooltip labels + coloring.
  var ISOCHRONE_RINGS = [
    { miles: 0.25, mode: 'walk', color: '#16a34a' }, // 5-min walk
    { miles: 0.75, mode: 'walk', color: '#22c55e' }, // 15-min walk
    { miles: 1.0,  mode: 'walk', color: '#86efac' }, // 20-min walk
    { miles: 2.0,  mode: 'bike', color: '#2563eb' }, // 10-min bike
    { miles: 3.0,  mode: 'bike', color: '#3b82f6' }, // 15-min bike
    { miles: 5.0,  mode: 'bike', color: '#93c5fd' }  // 25-min bike
  ];
  var lastResult   = null;
  // Why neighborhood_access.json could not supply amenities (load failed or
  // held no records); null while loading or once loaded.
  var amenityUnavailableReason = null;
  var _scenarioScorer = null; // computePma bound to the last run's inputs
  // Re-render hook for the LIHTC concept card's constraint screening.
  // Set on each runAnalysis() so the async flood-zone loader (see
  // loadOverlays) can re-run the environmental screen once the ~28MB
  // FEMA geojson resolves — the first analysis may screen against an
  // empty flood layer. Mirrors the softFunding re-render pattern.
  var _rerenderConcept = null;
  var _softFundingStatus = null;
  var _commuteShapedLoadPromise = null;

  // F218 — non-LIHTC affordable inventory cache (HUD MF, USDA RD, PBV-local,
  // preservation candidates). Pre-warmed at module init; consumed by
  // runAnalysis() to extend the supply count beyond LIHTC-only. See the
  // F218 comment block near the runAnalysis call site for context.
  var _nonLihtcPropsCache = [];
  var _nonLihtcPropsReady = false;  // F222 — flips true when load resolves
  var _lastRunParams = null;        // F222 — last runAnalysis args; used to re-fire on cache arrival
  (function _warmAffordableCache() {
    if (window.AffordableHousingLayer && typeof window.AffordableHousingLayer.loadProperties === 'function') {
      window.AffordableHousingLayer.loadProperties().then(function (props) {
        if (!Array.isArray(props)) {
          _nonLihtcPropsReady = true;
          return;
        }
        _nonLihtcPropsCache = props.filter(function (p) {
          // Skip LIHTC-tagged (those come through the existing lihtcInBuffer path)
          var pt = p && p.program_type;
          if (Array.isArray(pt) && pt.some(function (t) { return /^lihtc/i.test(t); })) return false;
          return p && p.lat != null && p.lng != null;
        });
        _nonLihtcPropsReady = true;
        // F222 — Broadcast so any stale PMA result on screen can re-run.
        // runAnalysis subscribes to this and re-fires itself transparently.
        try { document.dispatchEvent(new CustomEvent('coho:affordable-cache-ready')); } catch (_) {}
      }).catch(function () { _nonLihtcPropsCache = []; _nonLihtcPropsReady = true; });
    } else {
      _nonLihtcPropsReady = true;  // No layer to wait for; degrade gracefully
    }
  })();

  // F222 — Re-run hook: when properties.json finally arrives, if a runAnalysis
  // result is on screen (we cached its lat/lon in _lastRunParams), transparently
  // recompute with the full inventory. The loading-notice pill disappears in
  // the re-run, signaling the result is now complete.
  document.addEventListener('coho:affordable-cache-ready', function () {
    if (_lastRunParams && typeof runAnalysis === 'function') {
      try { runAnalysis(_lastRunParams.lat, _lastRunParams.lon, _lastRunParams.options || {}); } catch (_) {}
    }
  });
  var dataLoaded   = false;  // true once loadData() has settled
  var dataReadyPromise = null; // saved custom PMAs must use the loaded bindings
  // Callers that ask before the load has started (the UI controller's
  // deferred script runs before DOMContentLoaded) wait for it instead of
  // getting an already-resolved promise and restoring against no data.
  var dataReadyWaiters = [];
  var contextRevision = 0; // includes direct engine calls from jurisdiction deep links

  // ── CHFA rural classification ─────────────────────────────────────
  // Colorado counties that fall inside a HUD MSA or HMFA (per the FMR
  // boundaries in scripts/fetch_fmr_api.py). The complement of this
  // set is the ~46 "rural" counties used for the rural TOD-flag
  // override and CHFA's rural set-aside scoring. Mountain resort
  // HMFAs (Eagle/Pitkin/Summit) are NOT rural — they have transit
  // (RFTA, Summit Stage, etc.) and shouldn't be treated as rural.
  var METRO_HMFA_FIPS_CO = {
    // Denver MSA (10)
    '08001':1,'08005':1,'08014':1,'08019':1,'08031':1,
    '08035':1,'08039':1,'08047':1,'08059':1,'08093':1,
    // Boulder MSA
    '08013':1,
    // Colorado Springs MSA
    '08041':1,'08119':1,
    // Fort Collins MSA
    '08069':1,
    // Greeley MSA
    '08123':1,
    // Mountain resort HMFAs (transit exists; not "rural")
    '08037':1,'08097':1,'08117':1
  };
  function _siteCountyFips(lat, lon) {
    // 1) If site lat/lon provided AND tractCentroids loaded, find the
    // nearest tract — most accurate signal for the actual placed site.
    // tractsInBuffer iterates centroids by haversine distance; for a
    // sparse rural area we need a wide enough radius to find SOMETHING.
    // 15 miles guarantees coverage even in Yuma / Mineral / South Park.
    try {
      if (lat != null && lon != null && typeof tractsInBuffer === 'function') {
        var t = tractsInBuffer(lat, lon, 15);
        if (t && t.length) {
          // Pick the closest by haversine to lat/lon — first tract is the
          // smallest haversine distance per tractsInBuffer's sort order.
          // (If not sorted, this still works for the common-case where
          // the buffer pool isn't tiny.)
          var bestId = null, bestD = Infinity;
          for (var ti = 0; ti < t.length; ti++) {
            var c = t[ti];
            if (!c || !c.geoid) continue;
            var d = haversine(lat, lon, c.lat, c.lon);
            if (d < bestD) { bestD = d; bestId = c.geoid; }
          }
          if (bestId) return String(bestId).slice(0, 5);
        }
      }
    } catch (_) {}
    // 2) Use the last-analyzed buffer tracts (after runAnalysis has set
    // lastResult). Buffer can straddle counties — take the most common
    // tract-county prefix.
    try {
      if (lastResult && lastResult._tractIds && lastResult._tractIds.length) {
        var counts = {};
        for (var i = 0; i < lastResult._tractIds.length; i++) {
          var c = String(lastResult._tractIds[i]).slice(0, 5);
          counts[c] = (counts[c] || 0) + 1;
        }
        var best = null, bestCount = 0;
        for (var k in counts) {
          if (counts[k] > bestCount) { bestCount = counts[k]; best = k; }
        }
        if (best) return best;
      }
    } catch (_) {}
    // 3) Fall back to WorkflowState — gives a reasonable default if
    // the user hits TOD render before any analysis has run.
    try {
      var proj = window.WorkflowState && WorkflowState.getActiveProject &&
                 WorkflowState.getActiveProject();
      var jx = proj && (proj.jurisdiction || (proj.steps && proj.steps.jurisdiction));
      var fips = jx && (jx.fips || jx.countyFips);
      if (fips) {
        var s = String(fips);
        if (s.length === 5) return s;
        if (s.length === 7) return s.slice(0, 5);
      }
    } catch (_) {}
    return null;
  }
  function isRuralCountyFips(fips) {
    if (!fips) return false;
    return !METRO_HMFA_FIPS_CO[fips];
  }

  var tractCentroids      = null;
  var tractGeometryIndex  = null;
  var tractDisplayGeometryData = null;
  var barrierAwareInputs  = null;
  var tractGeometryDisabledForTest = false;
  var acsMetrics          = null;
  var lihtcFeatures       = null;
  var lihtcLoadError      = false;  // true when LIHTC data failed to load
  var prop123Jurisdictions = null;
  var dolaData            = null;   // DOLA county demographics (more current than ACS)
  var chasData            = null;   // HUD CHAS AMI-tier renter HH (D: capture-rate denominator)
  var chfaDemand          = null;   // tract CHAS tiers + PUMA size/income mix (CHFA-style qualified renters)
  var chfaLimitsByFips    = null;   // CHFA 2026 income and rent limits, keyed by county FIPS
  var chfaSizeIdx         = null;   // ACS 2020-24 B25009 renter households by size, keyed by tract
  // CHFA computes demand per AMI tier (QAP Appendix A, section 7). The page
  // does not know the tiers of the existing stock, so existing affordable
  // penetration divides by renters who qualify for any tax-credit tier
  // (CHFA's 2026 tiers up to 80% AMI). A proposed project's capture divides
  // by renters who qualify for its own tiers: 60% AMI unless the simulator's
  // mix says otherwise.
  var CHFA_PENETRATION_TIERS = [20, 30, 40, 45, 50, 55, 60, 70, 80];
  var CHFA_CAPTURE_TIERS     = [60];
  var referenceProjects   = null;   // benchmark reference set
  var unfundedApplications = null;  // applications CHFA did not fund, scored the same way
  var lastQuality         = null;   // last data quality assessment
  var lastBenchmark       = null;   // last benchmark result
  var lastPipeline        = null;   // last pipeline result
  var lastScenarios       = null;   // last scenario results
  var lastConfidence      = null;   // last heuristic confidence result

  // Workforce dimension data (loaded via data connectors)
  var workforceDataLoaded = false;

  // Overlay layer references
  var countyLayer  = null;
  var qctLayer     = null;
  var ddaLayer     = null;
  var lihtcLayer   = null;
  var layerControl = null;

  /* ── Haversine distance (miles) ─────────────────────────────────── */
  function haversine(lat1, lon1, lat2, lon2) {
    var R  = 3958.8; // Earth radius in miles
    var dL = (lat2 - lat1) * Math.PI / 180;
    var dO = (lon2 - lon1) * Math.PI / 180;
    var a  = Math.sin(dL / 2) * Math.sin(dL / 2) +
             Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
             Math.sin(dO / 2) * Math.sin(dO / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  /* ── Check if a circular buffer intersects a tract ─────────────── */
  /**
   * Returns true when the circular buffer (centre lat/lon, radius in miles)
   * overlaps the tract.  When the tract carries a bounding-box derived from
   * the original polygon geometry we use a circle-bbox intersection test,
   * which correctly captures tracts that straddle the buffer boundary even
   * when their centroid lies just outside the radius.  Without a bbox we
   * fall back to the legacy centroid-distance check.
   *
   * bbox format: [minLon, minLat, maxLon, maxLat]
   */
  function tractInBuffer(t, lat, lon, miles) {
    if (t.bbox && t.bbox.length === 4) {
      // Circle-bbox intersection: clamp site coordinates to the bbox extents,
      // then measure the Haversine distance to that nearest boundary point.
      var nearestLat = Math.max(t.bbox[1], Math.min(lat, t.bbox[3]));
      var nearestLon = Math.max(t.bbox[0], Math.min(lon, t.bbox[2]));
      return haversine(lat, lon, nearestLat, nearestLon) <= miles;
    }
    // Fallback: centroid distance (legacy behaviour)
    return haversine(lat, lon, t.lat, t.lon) <= miles;
  }

  // F80: tract-buffer overlap fraction. Estimates what share of the tract's
  // area sits inside the analysis buffer, used to apportion population /
  // household counts. Critical in rural CO where a single tract can span
  // hundreds of square miles — Silt's 3 mi buffer was counting 14,910
  // households (whole rural Garfield tracts) when the actual buffer covers
  // ~1,300. With apportionment the rural tracts only contribute the
  // proportion of their area that's actually in the circle.
  //
  // Method: tract polygon ∩ circular buffer area apportionment. The tract
  // ring coordinates are projected to local miles around the selected site,
  // clipped against a 72-segment buffer circle, and divided by the tract's
  // projected polygon area. If display geometry is unavailable, fall back to
  // the pre-PR-B bbox approximation so offline sessions still run.
  var _MILES_PER_DEG_LAT = 69.0;
  var _BUFFER_CIRCLE_SEGMENTS = 72;

  function _featureGeoid(feature) {
    var p = feature && feature.properties;
    return p && (p.GEOID || p.geoid || p.GEOID20 || p.tract_geoid);
  }

  function _indexTractGeometry(geojson) {
    var index = {};
    (geojson && geojson.features || []).forEach(function (feature) {
      var geoid = _featureGeoid(feature);
      if (geoid && feature.geometry) index[String(geoid)] = feature.geometry;
    });
    return index;
  }

  function _boundaryForTracts(tracts) {
    if (!tractGeometryIndex || !tracts || !tracts.length) return null;
    var features = [];
    tracts.forEach(function (t) {
      var geoid = t && (t.geoid || t.GEOID || t.GEOID20 || t.tract_geoid);
      var geom = geoid && tractGeometryIndex[String(geoid)];
      if (geom) {
        features.push({
          type: 'Feature',
          properties: { geoid: String(geoid) },
          geometry: geom
        });
      }
    });
    return features.length ? { type: 'FeatureCollection', features: features } : null;
  }

  function _commuteShapedToggle() {
    return document.getElementById('pmaCommuteShapedToggle');
  }

  function _setCommuteShapedWarning(message) {
    var warn = document.getElementById('pmaCommuteShapedWarning');
    if (!warn) return;
    warn.hidden = !message;
    warn.textContent = message || '';
  }

  function _isCommuteShapedRequested() {
    var cb = _commuteShapedToggle();
    return !!(cb && cb.checked);
  }

  function _loadCommuteShapedModule() {
    if (window.PMACommuteShaped) return Promise.resolve(window.PMACommuteShaped);
    if (_commuteShapedLoadPromise) return _commuteShapedLoadPromise;
    _commuteShapedLoadPromise = new Promise(function (resolve, reject) {
      if (typeof document === 'undefined' || !document.createElement) {
        reject(new Error('Document unavailable'));
        return;
      }
      var script = document.createElement('script');
      script.src = COMMUTE_SHAPED_MODULE_SRC;
      script.defer = true;
      script.onload = function () {
        if (window.PMACommuteShaped) resolve(window.PMACommuteShaped);
        else reject(new Error('Commute-shaped PMA module unavailable'));
      };
      script.onerror = function () { reject(new Error('Commute-shaped PMA module failed to load')); };
      document.head.appendChild(script);
    });
    return _commuteShapedLoadPromise;
  }

  function _commuteShapedOffState() {
    return {
      enabled: false,
      available: !!window.PMACommuteShaped,
      blocked: false,
      mode_label: 'Circular buffer PMA',
      scoring_effect: 'off'
    };
  }

  function _blockCommuteShaped(message) {
    var cb = _commuteShapedToggle();
    if (cb) {
      cb.checked = false;
      cb.disabled = true;
    }
    _setCommuteShapedWarning(message || 'Commute-shaped PMA data unavailable — circular-buffer PMA in use');
  }

  function _projectLonLat(coord, originLat, originLon) {
    var milesPerDegLon = _MILES_PER_DEG_LAT * Math.cos(originLat * Math.PI / 180);
    return {
      x: (coord[0] - originLon) * milesPerDegLon,
      y: (coord[1] - originLat) * _MILES_PER_DEG_LAT
    };
  }

  function _ringArea(points) {
    if (!points || points.length < 3) return 0;
    var sum = 0;
    for (var i = 0; i < points.length; i++) {
      var a = points[i];
      var b = points[(i + 1) % points.length];
      sum += a.x * b.y - b.x * a.y;
    }
    return sum / 2;
  }

  function _circleClipPolygon(radiusMiles) {
    var pts = [];
    for (var i = 0; i < _BUFFER_CIRCLE_SEGMENTS; i++) {
      var a = (Math.PI * 2 * i) / _BUFFER_CIRCLE_SEGMENTS;
      pts.push({ x: Math.cos(a) * radiusMiles, y: Math.sin(a) * radiusMiles });
    }
    return pts;
  }

  function _isInsideClipEdge(point, edgeA, edgeB) {
    return ((edgeB.x - edgeA.x) * (point.y - edgeA.y) -
            (edgeB.y - edgeA.y) * (point.x - edgeA.x)) >= -1e-9;
  }

  function _lineIntersection(a, b, edgeA, edgeB) {
    var dx1 = b.x - a.x;
    var dy1 = b.y - a.y;
    var dx2 = edgeB.x - edgeA.x;
    var dy2 = edgeB.y - edgeA.y;
    var denom = dx1 * dy2 - dy1 * dx2;
    if (Math.abs(denom) < 1e-12) return b;
    var t = ((edgeA.x - a.x) * dy2 - (edgeA.y - a.y) * dx2) / denom;
    return { x: a.x + t * dx1, y: a.y + t * dy1 };
  }

  function _clipPolygon(subject, clip) {
    var output = subject.slice();
    for (var i = 0; i < clip.length; i++) {
      var edgeA = clip[i];
      var edgeB = clip[(i + 1) % clip.length];
      var input = output;
      output = [];
      if (!input.length) break;
      var s = input[input.length - 1];
      for (var j = 0; j < input.length; j++) {
        var e = input[j];
        var eInside = _isInsideClipEdge(e, edgeA, edgeB);
        var sInside = _isInsideClipEdge(s, edgeA, edgeB);
        if (eInside) {
          if (!sInside) output.push(_lineIntersection(s, e, edgeA, edgeB));
          output.push(e);
        } else if (sInside) {
          output.push(_lineIntersection(s, e, edgeA, edgeB));
        }
        s = e;
      }
    }
    return output;
  }

  function _geometryRings(geometry) {
    if (!geometry) return [];
    if (geometry.type === 'Polygon') return [geometry.coordinates || []];
    if (geometry.type === 'MultiPolygon') return geometry.coordinates || [];
    return [];
  }

  function _polygonBufferShareFromGeometry(geometry, lat, lon, miles) {
    var clip = _circleClipPolygon(miles);
    var totalArea = 0;
    var clippedArea = 0;
    _geometryRings(geometry).forEach(function (polygon) {
      (polygon || []).forEach(function (ring, ringIndex) {
        if (!ring || ring.length < 4) return;
        var pts = ring.slice(0, -1).map(function (coord) {
          return _projectLonLat(coord, lat, lon);
        });
        var ringArea = Math.abs(_ringArea(pts));
        if (ringArea <= 0) return;
        var clipped = _clipPolygon(pts, clip);
        var clippedRingArea = Math.abs(_ringArea(clipped));
        var sign = ringIndex === 0 ? 1 : -1;
        totalArea += sign * ringArea;
        clippedArea += sign * clippedRingArea;
      });
    });
    if (totalArea <= 0) return null;
    return Math.max(0, Math.min(1, clippedArea / totalArea));
  }

  function _bboxBufferShare(t, lat, lon, miles) {
    if (!t || !t.bbox || t.bbox.length !== 4) return null;
    var west = t.bbox[0], south = t.bbox[1], east = t.bbox[2], north = t.bbox[3];
    var milesPerDegLon = _MILES_PER_DEG_LAT * Math.cos(((south + north) / 2) * Math.PI / 180);
    var tractH = (north - south) * _MILES_PER_DEG_LAT;
    var tractW = (east  - west)  * milesPerDegLon;
    var tractAreaMi2 = Math.max(0.001, tractH * tractW);
    var dLat = miles / _MILES_PER_DEG_LAT;
    var dLon = milesPerDegLon > 0 ? (miles / milesPerDegLon) : dLat;
    var bWest  = lon - dLon, bEast  = lon + dLon;
    var bSouth = lat - dLat, bNorth = lat + dLat;
    var ixW = Math.max(west,  bWest);
    var ixE = Math.min(east,  bEast);
    var ixS = Math.max(south, bSouth);
    var ixN = Math.min(north, bNorth);
    if (ixE <= ixW || ixN <= ixS) return 0;
    var ixH = (ixN - ixS) * _MILES_PER_DEG_LAT;
    var ixW2 = (ixE - ixW) * milesPerDegLon;
    var rectIntersect = ixH * ixW2;
    var fullSquare = (2 * dLat * _MILES_PER_DEG_LAT) * (2 * dLon * milesPerDegLon);
    var fillFraction = fullSquare > 0 ? Math.min(1, rectIntersect / fullSquare) : 0;
    var circleAdj = 0.785 + (1 - fillFraction) * (1 - 0.785);
    return Math.max(0, Math.min(1, (rectIntersect * circleAdj) / tractAreaMi2));
  }

  function _areaBufferShare(t, lat, lon, miles) {
    var geoid = t.geoid || t.GEOID || t.GEOID20 || t.tract_geoid;
    var geom = geoid && tractGeometryIndex ? tractGeometryIndex[String(geoid)] : null;
    if (geom) {
      var polygonShare = _polygonBufferShareFromGeometry(geom, lat, lon, miles);
      if (typeof polygonShare === 'number' && isFinite(polygonShare)) {
        return polygonShare;
      }
    }
    var bboxShare = _bboxBufferShare(t, lat, lon, miles);
    if (typeof bboxShare === 'number' && isFinite(bboxShare)) return bboxShare;
    if (typeof t.lat !== 'number' || typeof t.lon !== 'number') return 1;
    var d = haversine(lat, lon, t.lat, t.lon);
    if (d >= miles) return 0;
    return Math.max(0.1, 1 - 0.9 * (d / miles));
  }

  // Where a tract's homes are, not just its land (2026-12-01). A big rural tract's people mostly
  // live in its town: Meeker holds 1,139 of its tract's 1,969 homes (2020 Census) on a sliver of
  // the tract's 1,984 square miles, so counting the tract by land share alone (a third inside a
  // 15-mile circle round Meeker) dropped two-thirds of Meeker's renters. Each town's homes in the
  // tract now count in full when the town's part of the tract lies wholly inside the circle, not
  // at all when it lies wholly outside, and by land share when the circle cuts it; homes outside
  // any town still count by land share. 2020 Census block homes by place and tract
  // (data/market/census2020-place-tract-housing-co.json) and each town's bounding box
  // (data/market/place_extents_co.json). Without either file the share is the land share, as before.
  var placeHomesByTract = null;   // tract GEOID -> { total, places: [[placeGeoid, homes]] }
  var placeExtents      = null;   // place GEOID -> [west, south, east, north]

  function _indexPlaceHomes(data) {
    if (!data || !data.places) return null;
    var idx = {};
    var totals = data.tract_housing_units || {};
    Object.keys(data.places).forEach(function (pg) {
      (data.places[pg].tracts || []).forEach(function (row) {
        var g = String(row.tract_geoid);
        if (!(row.housing_units > 0)) return;
        if (!idx[g]) idx[g] = { total: Number(totals[g] || row.tract_housing_units) || 0, places: [] };
        idx[g].places.push([pg, Number(row.housing_units)]);
      });
    });
    return idx;
  }

  // 'in', 'out' or 'cut': where a box [west, south, east, north] sits against the circle.
  function _boxAgainstCircle(box, lat, lon, miles) {
    var nearLat = Math.max(box[1], Math.min(lat, box[3]));
    var nearLon = Math.max(box[0], Math.min(lon, box[2]));
    if (haversine(lat, lon, nearLat, nearLon) > miles) return 'out';
    var farLat = Math.abs(lat - box[1]) > Math.abs(lat - box[3]) ? box[1] : box[3];
    var farLon = Math.abs(lon - box[0]) > Math.abs(lon - box[2]) ? box[0] : box[2];
    return haversine(lat, lon, farLat, farLon) <= miles ? 'in' : 'cut';
  }

  function _homesAwareShare(t, areaShare, lat, lon, miles) {
    var geoid = String(t.geoid || t.GEOID || t.GEOID20 || t.tract_geoid || '');
    var row = placeHomesByTract && placeExtents ? placeHomesByTract[geoid] : null;
    if (!row || !(row.total > 0)) return areaShare;
    var tb = t.bbox && t.bbox.length === 4 ? t.bbox : null;
    var inside = 0, inTowns = 0;
    for (var i = 0; i < row.places.length; i++) {
      var box = placeExtents[row.places[i][0]];
      var homes = row.places[i][1];
      inTowns += homes;
      if (!box) { inside += homes * areaShare; continue; }
      // The town's part of this tract: the overlap of the two boxes when the tract's box is known.
      var part = tb ? [Math.max(box[0], tb[0]), Math.max(box[1], tb[1]), Math.min(box[2], tb[2]), Math.min(box[3], tb[3])] : box;
      if (part[0] > part[2] || part[1] > part[3]) part = box;
      var where = _boxAgainstCircle(part, lat, lon, miles);
      inside += where === 'in' ? homes : where === 'out' ? 0 : homes * areaShare;
    }
    inside += Math.max(0, row.total - inTowns) * areaShare;
    return Math.max(0, Math.min(1, inside / row.total));
  }

  function tractBufferShare(t, lat, lon, miles) {
    if (!t) return 1;
    return _homesAwareShare(t, _areaBufferShare(t, lat, lon, miles), lat, lon, miles);
  }

  /* ── Get tracts within buffer ───────────────────────────────────── */
  function tractsInBuffer(lat, lon, miles) {
    var tracts = tractCentroids && (tractCentroids.tracts || tractCentroids);
    if (!tracts || !tracts.length) return [];
    var bboxCount     = 0;
    var centroidCount = 0;
    // F80: attach a per-tract share so aggregateAcs() can apportion
    // population / household counts that scale with area (not rates). This
    // is the fix for the Silt "14,910 households" complaint — rural tracts
    // were being counted whole even when the buffer only clipped a corner.
    var included = tracts.filter(function (t) {
      var inBuf = tractInBuffer(t, lat, lon, miles);
      if (inBuf) {
        (t.bbox && t.bbox.length === 4) ? bboxCount++ : centroidCount++;
        t._bufferShare = tractBufferShare(t, lat, lon, miles);
      }
      return inBuf;
    });
    return included;
  }

  function tractsByGeoids(geoids) {
    var tracts = tractCentroids && (tractCentroids.tracts || tractCentroids);
    if (!tracts || !tracts.length || !Array.isArray(geoids) || !geoids.length) return [];
    var wanted = {};
    geoids.forEach(function (gid) {
      if (gid) wanted[String(gid)] = true;
    });
    return tracts.filter(function (t) {
      return wanted[String(t.geoid || t.GEOID || '')];
    }).map(function (t) {
      var copy = Object.assign({}, t);
      copy._bufferShare = 1;
      copy._selectionSource = 'tract-picker';
      return copy;
    });
  }

  /* ── Custom PMA readiness (#1932) ──────────────────────────────── */
  function _htmlEscape(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function _listGeoids(ids) {
    return ids.length <= 5 ? ids.join(', ') : ids.slice(0, 5).join(', ') + ' and ' + (ids.length - 5) + ' more';
  }

  /**
   * A custom PMA's conclusions — the score, capture rate and competitive
   * density — describe that PMA only when three bindings are all in place:
   * a site anchor, a mapped boundary covering every selected tract, and a
   * tract record for every selected tract. Missing any one of them, the old
   * path still produced a score: a null boundary silently counted supply in
   * a radius around the site while the card said "whole census tracts you
   * selected", and an unbound tract was dropped from the demand pool without
   * a word.
   *
   * Returns null when the custom PMA is bound, otherwise the reason its
   * conclusions are not yet available. Never a default.
   */
  function customPmaBlockReason(lat, lon, geoids, boundary, boundTracts, acsIdx) {
    if (typeof lat !== 'number' || typeof lon !== 'number' || !isFinite(lat) || !isFinite(lon)
        || (lat === 0 && lon === 0)) {
      return 'no site anchor — place the site (address, parcel or coordinates) on the map first';
    }
    var wanted = (Array.isArray(geoids) ? geoids : []).map(String).filter(Boolean);
    if (!wanted.length) {
      return 'no census tracts are selected — pick the tracts that make up the market area';
    }
    var features = boundary && Array.isArray(boundary.features) ? boundary.features : null;
    if (!features || !features.length) {
      return 'the market-area boundary has not been mapped — the tract boundary file did not load, so the selected tracts cannot be drawn or used to count supply';
    }
    var mapped = {};
    features.forEach(function (f) {
      var p = (f && f.properties) || {};
      var gid = p.GEOID || p.geoid || p.GEOID20;
      if (gid) mapped[String(gid)] = true;
    });
    var unmapped = wanted.filter(function (g) { return !mapped[g]; });
    if (unmapped.length) {
      return unmapped.length + ' of ' + wanted.length + ' selected tracts have no mapped boundary (' + _listGeoids(unmapped) + ')';
    }
    var bound = {};
    (boundTracts || []).forEach(function (t) { bound[String(t.geoid || t.GEOID || '')] = true; });
    var unbound = wanted.filter(function (g) { return !bound[g] || !(acsIdx && acsIdx[g]); });
    if (unbound.length) {
      return unbound.length + ' of ' + wanted.length + ' selected tracts have no ACS tract record (' + _listGeoids(unbound) + ')';
    }
    return null;
  }

  /** The same check against the data this page has loaded, for other modules. */
  function customPmaReadiness(lat, lon, options) {
    options = options || {};
    var geoids = Array.isArray(options.tractGeoids) ? options.tractGeoids : [];
    // Same recovery runAnalysis() does: the module copies can be empty while
    // the page-wide cache holds the loaded files.
    var cache = window.PMADataCache;
    if (cache) {
      if ((!tractCentroids || !(tractCentroids.tracts || tractCentroids).length) && cache.has('tractCentroids')) {
        tractCentroids = cache.get('tractCentroids');
      }
      if ((!acsMetrics || !(acsMetrics.tracts || []).length) && cache.has('acsMetrics')) {
        acsMetrics = cache.get('acsMetrics');
      }
    }
    var reason = customPmaBlockReason(lat, lon, geoids, options.tractBoundary || null,
      tractsByGeoids(geoids), buildAcsIndex(acsMetrics && acsMetrics.tracts));
    return { ready: reason === null, reason: reason };
  }

  /* No conclusion is shown for a custom PMA that is not bound: the previous
     result is cleared (exports refuse without it), the result cards are
     hidden, and the score card says what is missing. */
  function blockCustomPma(reason) {
    setResultPending(true);
    var uic = window.PMAUIController;
    if (uic && uic.clearConclusions) uic.clearConclusions();
    if (uic && uic.hideChartLoading) uic.hideChartLoading('pmaRadarChart');
    setHtml('pmaScoreWrap', '<div class="pma-empty" data-custom-pma-blocked="true">'
      + 'Custom PMA conclusions are not yet available — ' + _htmlEscape(reason) + '.</div>');
  }

  /* ── Statewide tract coverage utility ──────────────────────────── */
  /**
   * Compute statewide tract coverage vs. expected Colorado tract count.
   * @returns {{ loaded: number, expected: number, pct: number, isProductionReady: boolean, label: string }}
   */
  function computeCoverage() {
    var tracts = tractCentroids && (tractCentroids.tracts || tractCentroids);
    var loaded = (tracts && tracts.length) ? tracts.length : 0;
    var pct    = Math.round((loaded / STATEWIDE_TRACT_COUNT) * 100);
    return {
      loaded:            loaded,
      expected:          STATEWIDE_TRACT_COUNT,
      pct:               pct,
      isProductionReady: (loaded / STATEWIDE_TRACT_COUNT) >= COVERAGE_PRODUCTION_THRESHOLD,
      label:             'Coverage: ' + loaded + ' / ' + STATEWIDE_TRACT_COUNT + ' tracts (' + pct + '%)'
    };
  }

  /* ── Build ACS index by geoid ───────────────────────────────────── */
  function buildAcsIndex(metrics) {
    var idx = {};
    (metrics || []).forEach(function (m) { idx[m.geoid] = m; });
    return idx;
  }

  /* ── Aggregate ACS metrics for buffer tracts ────────────────────── */
  function aggregateAcs(tracts, acsIdx) {
    // Tract metrics aggregation. The ACS tract file
    // (data/market/acs_tract_metrics_co.json) carries one record per tract
    // with both count fields (population, HHs, vacant) and rate fields
    // (median rent, cost-burden rate, vacancy rate). We apportion counts
    // by F80 buffer-share and average rates unweighted across all tracts.
    //
    // E (2026-05-30) — added demographic breadth fields: median_age,
    // avg_hh_size_owner/renter, pct_bachelors_plus, renter_by_structure.
    var totals = {
      pop: 0, renter_hh: 0, owner_hh: 0, total_hh: 0,
      vacant: 0, rent_sum: 0, income_sum: 0,
      rent_n: 0, income_n: 0, rent_excluded: 0, income_excluded: 0,
      cost_burden_sum: 0, vacancy_rate_sum: 0,
      severe_burden_sum: 0, severe_burden_n: 0,
      poverty_sum: 0, poverty_n: 0,
      unemp_sum: 0, unemp_n: 0,
      // E — demographic breadth accumulators
      median_age_sum: 0, median_age_n: 0,
      hh_size_owner_sum: 0, hh_size_owner_n: 0,
      hh_size_renter_sum: 0, hh_size_renter_n: 0,
      bachelors_sum: 0, bachelors_n: 0,
      // #1163 — rental-vacancy counts (apportioned), so the buffer-level
      // rate is derived from summed counts, not averaged tract rates.
      vacant_for_rent: 0, rented_not_occupied: 0, vacant_seasonal: 0,
      renter_by_structure: null,  // initialized lazily below
      n: 0
    };
    // Renter-by-structure buckets (apportioned counts).
    var STRUCT_KEYS = ['total','detached_1','attached_1','units_2','units_3_4',
                       'units_5_9','units_10_19','units_20_49','units_50p','mobile_boat'];
    tracts.forEach(function (t) {
      var m = acsIdx[t.geoid];
      if (!m) return;
      // F80: apportion COUNT fields by the tract's share of area inside the
      // buffer; leave RATE fields at their native value (a rate is the same
      // across the tract — clipping doesn't change percent cost-burdened).
      // Default share = 1 when no bbox is available (legacy behavior).
      var share = (typeof t._bufferShare === 'number') ? t._bufferShare : 1;
      totals.pop          += (m.pop          || 0) * share;
      totals.renter_hh    += (m.renter_hh    || 0) * share;
      totals.owner_hh     += (m.owner_hh     || 0) * share;
      totals.total_hh     += (m.total_hh     || 0) * share;
      totals.vacant       += (m.vacant       || 0) * share;
      totals.vacant_for_rent     += (m.vacant_for_rent     || 0) * share;
      totals.rented_not_occupied += (m.rented_not_occupied || 0) * share;
      totals.vacant_seasonal     += (m.vacant_seasonal     || 0) * share;
      // Rates are unweighted averages — don't multiply by share.
      // A median the Census did not publish (null, or 0 in a tract file
      // built before scripts/market/build_public_market_data.py stopped
      // coercing the suppression sentinel) is not a $0 rent or income.
      // Leave it out of that median's average and count it, so the page can
      // say how many tracts were left out. Rent and income are counted
      // separately: a tract can publish one and not the other.
      var rentV = m.median_gross_rent == null ? NaN : Number(m.median_gross_rent);
      if (rentV > 0) { totals.rent_sum += rentV; totals.rent_n++; }
      else totals.rent_excluded++;
      var incomeV = m.median_hh_income == null ? NaN : Number(m.median_hh_income);
      if (incomeV > 0) { totals.income_sum += incomeV; totals.income_n++; }
      else totals.income_excluded++;
      totals.cost_burden_sum  += m.cost_burden_rate || 0;
      totals.vacancy_rate_sum += m.vacancy_rate    || 0;
      if (Number.isFinite(+m.severe_cost_burden_rate)) {
        totals.severe_burden_sum += +m.severe_cost_burden_rate;
        totals.severe_burden_n++;
      }
      if (Number.isFinite(+m.poverty_rate)) {
        totals.poverty_sum += +m.poverty_rate;
        totals.poverty_n++;
      }
      if (Number.isFinite(+m.unemployment_rate)) {
        totals.unemp_sum += +m.unemployment_rate;
        totals.unemp_n++;
      }
      // ── E — demographics breadth ────────────────────────────────────
      if (Number.isFinite(+m.median_age)) {
        totals.median_age_sum += +m.median_age;
        totals.median_age_n++;
      }
      if (Number.isFinite(+m.avg_hh_size_owner)) {
        totals.hh_size_owner_sum += +m.avg_hh_size_owner;
        totals.hh_size_owner_n++;
      }
      if (Number.isFinite(+m.avg_hh_size_renter)) {
        totals.hh_size_renter_sum += +m.avg_hh_size_renter;
        totals.hh_size_renter_n++;
      }
      if (Number.isFinite(+m.pct_bachelors_plus)) {
        totals.bachelors_sum += +m.pct_bachelors_plus;
        totals.bachelors_n++;
      }
      if (m.renter_by_structure) {
        if (!totals.renter_by_structure) {
          totals.renter_by_structure = {};
          STRUCT_KEYS.forEach(function (k) { totals.renter_by_structure[k] = 0; });
        }
        STRUCT_KEYS.forEach(function (k) {
          var v = m.renter_by_structure[k];
          if (typeof v === 'number') totals.renter_by_structure[k] += v * share;
        });
      }
      totals.n++;
    });
    if (!totals.n) return null;

    // Round apportioned structure counts.
    var rbs = totals.renter_by_structure;
    if (rbs) {
      STRUCT_KEYS.forEach(function (k) { rbs[k] = Math.round(rbs[k]); });
    }

    var rentalUniverse = totals.renter_hh + totals.vacant_for_rent + totals.rented_not_occupied;
    var seasonalShare = totals.vacant > 0 ? Math.min(1, Math.max(0, totals.vacant_seasonal / totals.vacant)) : 0;
    var strAdjustedVacantForRent = totals.vacant_for_rent * (1 - seasonalShare);
    var strAdjustedRentalUniverse = totals.renter_hh + strAdjustedVacantForRent + totals.rented_not_occupied;

    return {
      // F80: round the apportioned floats back to whole counts for display.
      pop:              Math.round(totals.pop),
      renter_hh:        Math.round(totals.renter_hh),
      total_hh:         Math.round(totals.total_hh),
      vacant:           Math.round(totals.vacant),
      // Averages of the published tract medians; null, never 0, when no
      // tract in the buffer has one.
      median_gross_rent:   totals.rent_n   ? totals.rent_sum   / totals.rent_n   : null,
      median_hh_income:    totals.income_n ? totals.income_sum / totals.income_n : null,
      median_gross_rent_excluded_tracts: totals.rent_excluded,
      median_hh_income_excluded_tracts:  totals.income_excluded,
      cost_burden_rate:    totals.n ? totals.cost_burden_sum  / totals.n : 0,
      vacancy_rate:        totals.n ? totals.vacancy_rate_sum / totals.n : 0,
      // #1163 — buffer-level rental vacancy from summed apportioned counts
      // (HVS convention). Null when the buffer has no rental universe —
      // scoring's legacy fallback handles that case.
      vacant_for_rent:     Math.round(totals.vacant_for_rent),
      rented_not_occupied: Math.round(totals.rented_not_occupied),
      vacant_seasonal:     Math.round(totals.vacant_seasonal),
      seasonal_vacancy_share: seasonalShare,
      str_adjusted_vacant_for_rent: Math.round(strAdjustedVacantForRent),
      rental_vacancy_rate: rentalUniverse > 0
        ? totals.vacant_for_rent / rentalUniverse
        : null,
      str_adjusted_rental_vacancy_rate: strAdjustedRentalUniverse > 0
        ? strAdjustedVacantForRent / strAdjustedRentalUniverse
        : null,
      severe_cost_burden_rate: totals.severe_burden_n
        ? totals.severe_burden_sum / totals.severe_burden_n : null,
      poverty_rate:        totals.poverty_n
        ? totals.poverty_sum / totals.poverty_n : null,
      unemployment_rate:   totals.unemp_n
        ? totals.unemp_sum / totals.unemp_n : null,
      // E — demographic breadth roll-ups
      median_age:          totals.median_age_n
        ? Math.round(totals.median_age_sum / totals.median_age_n * 10) / 10 : null,
      avg_hh_size_owner:   totals.hh_size_owner_n
        ? Math.round(totals.hh_size_owner_sum / totals.hh_size_owner_n * 100) / 100 : null,
      avg_hh_size_renter:  totals.hh_size_renter_n
        ? Math.round(totals.hh_size_renter_sum / totals.hh_size_renter_n * 100) / 100 : null,
      pct_bachelors_plus:  totals.bachelors_n
        ? Math.round(totals.bachelors_sum / totals.bachelors_n * 10000) / 10000 : null,
      renter_by_structure: rbs,
      tract_count:      totals.n
    };
  }

  /* ── LIHTC projects within buffer ───────────────────────────────── */
  // The ACS vintage of the tract metrics this page actually loaded
  // (data/market/acs_tract_metrics_co.json meta.vintage is the 5-year
  // period's end year), so export labels cannot drift from the data.
  // null when the file carries no vintage — unknown, not guessed.
  function _acsVintageLabel() {
    var v = acsMetrics && acsMetrics.meta ? parseInt(acsMetrics.meta.vintage, 10) : NaN;
    return Number.isFinite(v) && v > 2000 ? 'ACS 5-Year ' + (v - 4) + '-' + v : null;
  }

  function lihtcInBuffer(lat, lon, miles) {
    if (!lihtcFeatures) return [];
    return lihtcFeatures.filter(function (f) {
      var c = f.geometry && f.geometry.coordinates;
      if (!c) return false;
      return haversine(lat, lon, c[1], c[0]) <= miles;
    });
  }

  function pointInRing(lon, lat, ring) {
    var inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = +ring[i][0], yi = +ring[i][1];
      var xj = +ring[j][0], yj = +ring[j][1];
      var intersects = ((yi > lat) !== (yj > lat)) &&
        (lon < (xj - xi) * (lat - yi) / ((yj - yi) || 1e-12) + xi);
      if (intersects) inside = !inside;
    }
    return inside;
  }

  function pointInPolygonCoords(lon, lat, rings) {
    if (!rings || !rings.length || !pointInRing(lon, lat, rings[0])) return false;
    for (var h = 1; h < rings.length; h++) {
      if (pointInRing(lon, lat, rings[h])) return false;
    }
    return true;
  }

  function pointInBoundary(lon, lat, boundary) {
    if (!boundary || !isFinite(lon) || !isFinite(lat)) return false;
    var features = boundary.type === 'FeatureCollection'
      ? boundary.features
      : (boundary.type === 'Feature' ? [boundary] : [{ geometry: boundary }]);
    return (features || []).some(function (feature) {
      var geom = feature && feature.geometry;
      if (!geom || !geom.coordinates) return false;
      if (geom.type === 'Polygon') return pointInPolygonCoords(lon, lat, geom.coordinates);
      if (geom.type === 'MultiPolygon') {
        return geom.coordinates.some(function (poly) {
          return pointInPolygonCoords(lon, lat, poly);
        });
      }
      return false;
    });
  }

  function lihtcInBoundary(boundary) {
    if (!lihtcFeatures) return [];
    return lihtcFeatures.filter(function (f) {
      var c = f.geometry && f.geometry.coordinates;
      if (!c) return false;
      return pointInBoundary(+c[0], +c[1], boundary);
    });
  }

  /* ── Prop 123 jurisdiction check ────────────────────────────────── */
  function isInProp123Jurisdiction(feature) {
    if (!prop123Jurisdictions || !prop123Jurisdictions.length) return false;
    var p = feature.properties || {};
    // hud_lihtc_co.geojson uses CITY; chfa-lihtc.json uses PROJ_CTY
    var city = (p.CITY || p.PROJ_CTY || p.city || '').toString().toLowerCase().trim();
    if (!city) return false;
    return prop123Jurisdictions.some(function (j) {
      return (j.name || '').toLowerCase().includes(city);
    });
  }

  /* ── PMA Scoring Engine ─────────────────────────────────────────── */
  function scoreDemand(acs) {
    // PMA demand dimension — captures how acutely the buffer needs more
    // affordable housing. 2026-05-25 expansion: previously only used
    // cost_burden_rate + renter_share. Now blends in severe cost burden
    // and poverty rate when ACS tract data has them (small-N tracts may
    // suppress these). Severity signals + poverty are core inputs to
    // HUD's worst-case-needs framework; including them aligns PMA's
    // demand reading with the federal policy lens.
    //
    //   cost_burden        weight 0.45  (existing baseline)
    //   severe_cost_burden weight 0.20  (NEW — distinguishes deep distress)
    //   poverty            weight 0.10  (NEW — needs-anchored)
    //   renter_share       weight 0.25  (existing; slightly reduced)
    //
    // When the new fields are unavailable (small-N suppression), their
    // weights redistribute proportionally to the available ones so the
    // demand dimension never deflates for missing supplementary data.
    return PMAScoring.scoreDemand(acs);
  }

  /**
   * D — Compute LIHTC-eligible renter HH count from CHAS, scaled to the
   * buffer's tract-level renter footprint by county.
   *
   * CHFA market study standard: capture-rate denominator should be renter
   * households at or below the project's max target AMI (typically 80% for
   * federal LIHTC). Currently we used `acs.renter_hh` which counts ALL
   * renters regardless of income — systematically over-counts the
   * denominator and under-states capture risk. CHAS data lets us narrow to
   * the income-qualified pool that CHFA's QAP scoring actually evaluates.
   *
   * @param {Array<Object>} bufTracts - tracts with _bufferShare set by F80
   * @returns {{
   *   value: number|null,
   *   tier_breakdown: Object|null,
   *   source: 'chas'|'unavailable',
   *   counties: Array<{fips:string, share:number, lihtc_eligible:number}>
   * }}
   */
  function _chasLihtcEligibleRenters(bufTracts, acsIdx) {
    return PMAScoring.chasLihtcEligibleRenters(chasData && chasData.counties, bufTracts, acsIdx);
  }

  /*
   * Renter households that qualify for units at the given AMI tiers under
   * CHFA's Market Study Guide rules (QAP Appendix A, section 7): income at or
   * under the tier limit for the household's size, income high enough that
   * the maximum tax-credit rent is no more than 40% of it, and a household
   * that fits an offered unit (1-3 bedroom unless the simulator says
   * otherwise). See scripts/market/build_chfa_renter_demand.py.
   *
   * The tract ACS file goes along so the count is scaled to ACS 2020-24
   * renter households and matched to the area's own average renter
   * household size. rule 'smallest' is the older bedroom rule, used only
   * as a labelled comparison.
   */
  var _chfaAcsIdxCache = null, _chfaAcsIdxFor = null;
  function _chfaAcsIdx() {
    var rows = acsMetrics && acsMetrics.tracts;
    if (!rows || !rows.length) return null;
    if (_chfaAcsIdxFor !== rows) { _chfaAcsIdxCache = buildAcsIndex(rows); _chfaAcsIdxFor = rows; }
    return _chfaAcsIdxCache;
  }
  function _chfaQualifiedRenters(bufTracts, tiers, bedrooms, rule) {
    return PMAScoring.chfaQualifiedRenters(chfaDemand, chfaLimitsByFips, bufTracts, tiers, bedrooms,
      { rule: rule, acsIdx: _chfaAcsIdx(), sizeIdx: chfaSizeIdx });
  }

  var BEDROOM_INPUTS = ['pmaBr0', 'pmaBr1', 'pmaBr2', 'pmaBr3'];
  // Bedroom sizes ticked on the simulator, e.g. ['2br', '3br'].
  // Sizes come from the box ids, never the boxes' value text, so nothing
  // from the page is written back into the result HTML.
  var BEDROOM_CODES = { pmaBr0: '0br', pmaBr1: '1br', pmaBr2: '2br', pmaBr3: '3br' };
  function _offeredBedrooms() {
    return BEDROOM_INPUTS.filter(function (id) { var b = el(id); return b && b.checked; })
      .map(function (id) { return BEDROOM_CODES[id]; });
  }
  function _bedroomLabel(list) {
    return list.map(function (b) { return b === '0br' ? 'studio' : b.toUpperCase(); }).join('/');
  }
  // Focus stays on the bedroom box, so tell screen readers what changed.
  function _announceSimulator() {
    var live = el('maLiveRegion'), sim = el('pmaSimResult');
    if (!live || !sim) return;
    var rate = sim.querySelector('.pma-stat-value#pmaProposedCaptureRate');
    var msg = rate && sim.dataset.denominator
      ? 'Capture rate ' + rate.textContent + ' of ' + Number(sim.dataset.denominator).toLocaleString() + ' qualified renter households.'
      : (sim.firstElementChild ? sim.firstElementChild.textContent : '').replace(/\s+/g, ' ').trim().slice(0, 200);
    live.textContent = '';
    setTimeout(function () { live.textContent = msg; }, 50);
  }
  function _isDefaultBedrooms(list) {
    var d = PMAScoring.CHFA_DEFAULT_BEDROOMS || ['1br', '2br', '3br'];
    return list.length === d.length && d.every(function (b) { return list.indexOf(b) !== -1; });
  }

  function scoreCaptureRisk(acs, existingUnits, proposedUnits, chasEligible) {
    // D — Prefer CHAS LIHTC-eligible renter HH (≤80% AMI) as the denominator;
    // fall back to ACS renter_hh when CHAS unavailable.
    // A CHFA-rule count of zero is a finding, not a missing input: no renter
    // here qualifies for a tax-credit unit, so there is no rate to score and
    // no broader pool stands in for it.
    if (chasEligible && chasEligible.source === 'chfa_qualified' && chasEligible.value === 0) {
      return { score: null, capture: null, qualRenters: 0, denominatorSource: 'chfa_qualified',
        chasBreakdown: chasEligible.tier_breakdown || null, unavailable: true,
        unavailableReason: 'no renter households in this market area qualify for a tax-credit unit (20-80% AMI) under CHFA rules' };
    }
    var res = PMAScoring.scoreCaptureRisk(acs, existingUnits, proposedUnits, chasEligible);
    // With neither CHAS eligible renters nor an ACS renter count, the shared
    // helper divides by 1, so any existing unit reads as capture far above
    // 100% and scores 0. That is an unknown, not a finding: withhold the
    // score and capture (the overall score drops the dimension and says
    // so). The helper is hash-pinned by test/pma-scoring.test.js, so the
    // guard lives here, as it does for rent pressure.
    if (res && res.denominatorSource === 'fallback_1') {
      res.score = null;
      res.capture = null;
      res.qualRenters = null;
      res.unavailable = true;
      res.unavailableReason = 'no count of income-qualified renter households is available for this market area';
    }
    return res;
  }

  /**
   * Score rent pressure: how far market rents exceed 60% AMI affordable threshold.
   *
   * IMPORTANT: If countyAmi is not provided (e.g. county FIPS couldn't be
   * resolved from buffer tracts, or HudFmr data hasn't loaded), this returns
   * `unavailable: true` with score=null rather than silently substituting a
   * statewide AMI. CO AMI varies from ~$52k (rural counties) to ~$124k
   * (Denver MSA) — the statewide $95k default was systematically wrong by
   * ±30% for most CO counties and could invert the rent-pressure signal
   * (flagging affordable markets as pressured, or vice versa) in the
   * direction that matters most for LIHTC decisions. Surfacing unavailable
   * is more honest than fabricating a number.
   *
   * @param {Object} acs - Aggregated ACS tract metrics
   * @param {number} [countyAmi] - County-specific 4-person AMI
   * @returns {{ score: number|null, ratio: number, amiUsed: number|null, amiSource: string, unavailable: boolean }}
   */
  function scoreRentPressure(acs, countyAmi) {
    var res = PMAScoring.scoreRentPressure(acs, countyAmi);
    if (res.unavailable) {
      res.unavailableReason = 'county 4-person AMI could not be resolved';
      return res;
    }
    // No measured rent is not a rent of $0. The shared helper turns a
    // missing median into ratio 0, which scores as no rent pressure at all.
    // Exclude the dimension instead (the overall score redistributes its
    // weight) and say why. The helper is hash-pinned by
    // test/pma-scoring.test.js, so the guard lives here.
    var rent = acs && acs.median_gross_rent != null ? Number(acs.median_gross_rent) : NaN;
    if (!(rent > 0)) {
      return { score: null, ratio: null, amiUsed: countyAmi, amiSource: 'county', unavailable: true,
        unavailableReason: 'the Census published no median rent for any tract in this market area' };
    }
    return res;
  }

  /**
   * Market tightness score based on vacancy rate.
   * NOTE: This measures how fully-occupied the existing housing stock is.
   * It does NOT measure land availability for new construction.
   * Low vacancy = tight market = strong demand signal.
   * @param {Object} acs
   * @returns {number} 0-100 score
   */
  function scoreMarketTightness(acs) {
    // ACS small-N suppression now emits null for vacancy_rate. The old
    // `acs.vacancy_rate || 0` coerce produced a max-tight score (100)
    // for every suppressed place — a false "tight market" signal that
    // pollutes the composite. Default to 0.05 (~CO statewide vacancy)
    // to match site-selection-score.js's `_safe(acs.vacancy_rate, 0.05)`,
    // yielding a neutral ~58 instead of a misleading 100. Coverage
    // metadata still flags the underlying suppression in fallbackReasons.
    return PMAScoring.scoreMarketTightness(acs);
  }

  /**
   * Internal workforce scorer that also returns data-coverage metadata.
   * @private
   */
  function _scoreWorkforceWithCoverage(acs, lat, lon, bufTracts, countyAmi) {
    // Weighted composite workforce score (0–100) using 5 alternative data sources:
    //   25% LODES job accessibility
    //   25% ACS educational attainment + employment (proxied via ACS income/burden)
    //   20% CDLE vacancy rates (inverse: low vacancy = less workforce risk)
    //   15% CDE school quality proximity
    //   15% CDOT traffic connectivity

    var LODES  = window.LodesCommute;
    // window.CdleJobs / CdeSchools / CdotTraffic are intentionally not read —
    // their backing files are synthetic (#1560) and the sub-scores are excluded
    // below. The connector modules still exist for when real data replaces them.

    var realSources  = 0;
    // Deliberately still 5, not 2. The dimension is designed around five
    // sub-sources and three are excluded, so it IS partial — the Data Coverage
    // panel should show amber with the exclusions named, not a green "full"
    // that overstates confidence while `reasons` lists three missing inputs.
    // Reporting 'full' off two of five would be the same overstatement this
    // change exists to remove.
    var totalSources = 5;
    var reasons      = [];

    // ── 1. LODES job accessibility (25%) ────────────────────────────
    // null, not 50: the composite below drops unmeasured terms and renormalises,
    // so an unloaded LODES excludes itself instead of contributing a neutral.
    var lodesScore = null;
    if (LODES) {
      var tractGeoids = (bufTracts || []).map(function (t) { return t.geoid; });
      var lodesAgg = LODES.aggregateForBuffer(tractGeoids);
      lodesScore = LODES.scoreJobAccessibility(lodesAgg);
      if (lodesAgg !== null && lodesAgg !== undefined) { realSources++; } else { reasons.push('LODES: no tract overlap found'); }
    } else {
      reasons.push('LODES: window.LodesCommute not loaded (data/market/lodes_co.json)');
    }

    // ── 2. ACS-based educational attainment + employment (25%) ──────
    // Proxy via median HH income relative to the COUNTY's AMI (not the
    // statewide AMI). A rural county with $55k median HH income and $52k
    // AMI has a strong workforce profile (106% of local AMI); dividing
    // that $55k by the statewide $95k AMI mis-computes the ratio as 58%
    // and mis-reports the tract as "low income." Require county AMI; if
    // unavailable, this sub-score is skipped (set to null) rather than
    // using a 50 neutral that silently inflates composite.
    var acsWfScore = null;
    var incomeRatio = null;
    if (acs && acs.median_hh_income && countyAmi && countyAmi > 0) {
      incomeRatio = Math.min(2.0, acs.median_hh_income / countyAmi);
      realSources++;
      // Scale 0–2 → 0–100, centred at 1.0
      acsWfScore = Math.min(100, Math.max(0, Math.round(incomeRatio * 60)));
    } else if (!countyAmi) {
      reasons.push('ACS workforce proxy: county AMI unresolved, sub-score excluded');
    } else if (!acs || !acs.median_hh_income) {
      reasons.push('ACS workforce proxy: median_hh_income absent, sub-score excluded');
    }

    // ── 3. CDLE vacancy rates (20%) — low vacancy = tight labour = risk ──
    // ── EXCLUDED (#1560) ──
    // the synthetic fixture (deleted 2026-09-09) declares itself "Synthetic
    // approximation for PMA workforce scoring" in its own meta.note. The
    // aggregation code is removed rather than left commented; it is one
    // `git revert` away, and dead code invites someone to re-enable it
    // without re-checking whether the data became real.
    var cdleScore = null;
    reasons.push('CDLE vacancy (20%): excluded — no CDLE labor-market source is wired in');

    // ── 4. CDE school quality proximity (15%) ───────────────────────
    // ── EXCLUDED (#1560) ──
    // the synthetic fixture (deleted 2026-09-09) is synthetic by its own meta.note and
    // independently wrong: every county FIPS in it mismatches
    // data/hna/geo-config.json (Douglas carries Denver's 08031), and Denver
    // Public Schools is listed at 10.1% free-and-reduced lunch against a real
    // 60-70%. It reached CHFA scoring through the PMA >= 60 / >= 75 thresholds,
    // which are 15 points apart — the same size as this weight.
    var cdeScore = null;
    reasons.push('CDE school quality (15%): excluded — no CDE school-performance source is wired in');

    // ── 5. CDOT traffic connectivity (15%) ──────────────────────────
    // ── EXCLUDED (#1560) ──
    // the synthetic fixture (deleted 2026-09-09) is synthetic by its own meta.note, from
    // the same 2026-03-09 generation batch as the CDE and CDLE files.
    var cdotScore = null;
    reasons.push('CDOT connectivity (15%): excluded — no CDOT traffic source is wired in');

    // Weighted mean over the sub-scores that were actually measured.
    //
    // This generalises what the ACS sub-score already did by hand: when a term
    // is null it is dropped and the remaining weights are renormalised, rather
    // than filled with a neutral. The original comment here said a 50-neutral
    // "silently inflated every tract's workforce score whenever ACS AMI data
    // was missing" — that reasoning applies to every term, so the rule is now
    // uniform instead of special-cased for one of five.
    //
    // Three of the five are currently excluded as synthetic (#1560), so in
    // practice this runs on LODES + ACS renormalised to 1.0. coverageLevel
    // below reports that honestly as 'partial' rather than 'full'.
    var terms = [
      { score: lodesScore,  weight: 0.25 },
      { score: acsWfScore,  weight: 0.25 },
      { score: cdleScore,   weight: 0.20 },
      { score: cdeScore,    weight: 0.15 },
      { score: cdotScore,   weight: 0.15 }
    ].filter(function (t) { return t.score !== null && t.score !== undefined && isFinite(t.score); });

    var weightSum = terms.reduce(function (a, t) { return a + t.weight; }, 0);
    // No measured sub-score is an absence, not a zero. Callers get null and
    // coverageLevel 'fallback' rather than a confident 0 out of 100.
    var composite = weightSum > 0
      ? Math.round(terms.reduce(function (a, t) { return a + t.score * t.weight; }, 0) / weightSum)
      : null;

    if (composite === null) {
      return { score: null, coverageLevel: 'fallback', reasons: reasons };
    }

    var score = Math.min(100, Math.max(0, composite));
    var coverageLevel = realSources === totalSources ? 'full'
      : realSources > 0 ? 'partial'
      : 'fallback';

    return { score: score, coverageLevel: coverageLevel, reasons: reasons };
  }

  function scoreWorkforce(acs, lat, lon, bufTracts, countyAmi) {
    return _scoreWorkforceWithCoverage(acs, lat, lon, bufTracts, countyAmi).score;
  }

  /**
   * Compute LIHTC recency context from nearby features. A market with its
   * last allocation in 2018 reads very differently from one last funded
   * in 2024. COHO uses this temporal signal to flag recent supply or
   * gaps in the record for further market review.
   *
   * @param {Array} nearbyFeatures - LIHTC GeoJSON features from lihtcInBuffer
   * @returns {{mostRecentYear:number|null, yearsSince:number|null, recentAllocations5yr:number, activityLevel:string, note:string|null}}
   */
  function _computeLihtcRecency(nearbyFeatures) {
    var currentYear = new Date().getFullYear();
    var years = (nearbyFeatures || []).map(function (f) {
      var p = (f && f.properties) || {};
      // Award / allocation year — when CHFA awarded the credits. There is no
      // placed-in-service year to fall back to: the CHFA feed's YR_PIS is
      // AwardYear copied by scripts/fetch-chfa-lihtc.js.
      return parseInt(p.YR_ALLOC || p.AwardYear || p.yearAllocated || 0, 10);
    }).filter(function (y) { return y > 1985 && y <= currentYear; });

    if (!years.length) {
      return {
        mostRecentYear: null,
        yearsSince: null,
        recentAllocations5yr: 0,
        activityLevel: 'no-data',
        note: null
      };
    }

    var mostRecent = Math.max.apply(null, years);
    var yearsSince = currentYear - mostRecent;
    var recent5yr = years.filter(function (y) { return currentYear - y <= 5; }).length;

    // Activity labels:
    //  - 'very-active': 3+ allocations in last 5 years (COHO supply screen;
    //    not a CHFA award limit)
    //  - 'active': 1-2 allocations in last 5 years (normal activity)
    //  - 'quiet': last allocation 6-10 years ago (gap; opportunity)
    //  - 'dormant': 11+ years since last allocation (long gap in the record)
    var activityLevel, note;
    if (recent5yr >= 3) {
      activityLevel = 'very-active';
      note = recent5yr + ' LIHTC allocations within the PMA in the last 5 years. ' +
        'Review competing supply and absorption; this COHO screening flag is not a CHFA award limit.';
    } else if (recent5yr >= 1) {
      activityLevel = 'active';
      note = 'Most recent LIHTC allocation: ' + mostRecent + ' (' + yearsSince + ' yr' +
        (yearsSince === 1 ? '' : 's') + ' ago). Market has active LIHTC pipeline.';
    } else if (yearsSince <= 10) {
      activityLevel = 'quiet';
      note = 'No LIHTC allocations in the last 5 years (most recent: ' + mostRecent + '). ' +
        'Possible unmet-demand signal; verify against HNA gap data.';
    } else {
      activityLevel = 'dormant';
      note = 'No LIHTC allocations in the last 10+ years (most recent: ' + mostRecent + '). ' +
        'Long gap in the record — verify unmet need and current supply before drawing a conclusion.';
    }

    return {
      mostRecentYear: mostRecent,
      yearsSince: yearsSince,
      recentAllocations5yr: recent5yr,
      activityLevel: activityLevel,
      note: note
    };
  }

  function computePma(acs, existingLihtcUnits, proposedUnits, lat, lon, bufTracts, countyAmi, nearbyLihtcFeatures, acsIdx) {
    proposedUnits = proposedUnits || 0;

    var demandScore        = scoreDemand(acs);
    // D — Pre-compute LIHTC-eligible renter HH from CHAS (≤80% AMI tiers) so
    // capture-rate uses the income-qualified denominator CHFA expects, not
    // raw ACS renter_hh.
    // CHFA-style counts first; the county CHAS share (all renters at or
    // under 80% AMI) only when their inputs did not load.
    var chfaPenetration    = _chfaQualifiedRenters(bufTracts, CHFA_PENETRATION_TIERS);
    var chfaCounted        = chfaPenetration.source === 'chfa_qualified';
    var chfaCapture        = chfaCounted ? _chfaQualifiedRenters(bufTracts, CHFA_CAPTURE_TIERS) : null;
    var chasEligible       = chfaCounted
      ? { value: chfaPenetration.value, tier_breakdown: chfaPenetration.byTier, source: 'chfa_qualified', counties: [] }
      : _chasLihtcEligibleRenters(bufTracts, acsIdx);
    var captureObj         = scoreCaptureRisk(acs, existingLihtcUnits, proposedUnits, chasEligible);
    var rentPressureObj    = scoreRentPressure(acs, countyAmi);
    var lihtcRecency       = _computeLihtcRecency(nearbyLihtcFeatures);
    // Market tightness score (vacancy-based demand signal — NOT land availability)
    var _bridgeLandCtx = (window.BridgeMarketSummary && window.BridgeMarketSummary.isAvailable())
      ? window.BridgeMarketSummary.getLandCostContext(lat, lon)
      : null;
    var SSS = window.SiteSelectionScore || {};
    // scoreLandSupplyWithBridge now returns { score, unavailable } per the
    // null-propagation refactor — unwrap defensively. If the Bridge path
    // reports unavailable (ACS missing), fall back to the local
    // scoreMarketTightness which accepts a defaulted vacancy_rate.
    //
    // #1163/#1171: both paths score rental vacancy against the single 0.10
    // ceiling (PMAScoring.RENTAL_VACANCY_CEILING), preferring the STR proxy
    // rate when the tract data includes vacant_seasonal. Enabling Bridge/MLS
    // no longer changes the vacancy normalization, only adds the land-cost
    // blend. Raw rental vacancy and legacy total vacancy remain fallbacks for
    // stale tract files.
    var _landResult = (SSS.scoreLandSupplyWithBridge && _bridgeLandCtx)
      ? SSS.scoreLandSupplyWithBridge(acs, _bridgeLandCtx)
      : null;
    var _mtDetail = PMAScoring.scoreMarketTightnessDetail
      ? PMAScoring.scoreMarketTightnessDetail(acs)
      : { score: scoreMarketTightness(acs), basis: 'legacy_total_vacancy' };
    var marketTightnessScore;
    if (_landResult && !_landResult.unavailable && typeof _landResult.score === 'number') {
      marketTightnessScore = _landResult.score;
    } else {
      marketTightnessScore = _mtDetail.score;
    }

    // Enhance market score with Bridge transaction velocity
    var _bridgeVelCtx = (window.BridgeMarketSummary && window.BridgeMarketSummary.isAvailable())
      ? window.BridgeMarketSummary.getMarketVelocity(lat, lon)
      : null;
    var wfResult           = _scoreWorkforceWithCoverage(acs, lat, lon, bufTracts, countyAmi);
    var workforceScore     = wfResult.score;

    // Bridge market velocity (used in result metadata)
    var _bridgeVelocityLabel = _bridgeVelCtx ? _bridgeVelCtx.label : 'unknown';

    // Weighted mean over the dimensions that were actually measured.
    //
    // rentPressure already had this treatment by hand, with the note that a 0
    // "would deflate overall by ~15 pts for every site where county FIPS
    // resolution failed". workforceScore can now be null too — three of its
    // five sub-sources are excluded as synthetic (#1560) — and `null * 0.15`
    // is 0, so the same deflation would have arrived through a different door.
    // Generalised rather than special-cased twice.
    var dims = [
      { score: demandScore,           weight: WEIGHTS.demand },
      { score: captureObj.score,      weight: WEIGHTS.captureRisk },
      { score: rentPressureObj.unavailable ? null : rentPressureObj.score,
                                      weight: WEIGHTS.rentPressure },
      { score: marketTightnessScore,  weight: WEIGHTS.landSupply },
      { score: workforceScore,        weight: WEIGHTS.workforce }
    ].filter(function (d) { return d.score !== null && d.score !== undefined && isFinite(d.score); });

    var dimWeightSum = dims.reduce(function (a, d) { return a + d.weight; }, 0);
    var overall = dimWeightSum > 0
      ? Math.round(dims.reduce(function (a, d) { return a + d.score * d.weight; }, 0) / dimWeightSum)
      : null;

    var flags = [];
    if ((acs.cost_burden_rate || 0) >= RISK.costBurdenHigh) {
      flags.push({ level: 'bad', text: 'High cost-burden pressure (≥45%)' });
    }
    if (captureObj.capture > RISK.captureHigh) {
      // captureObj.capture is (existing + proposed units) ÷ qualified
      // renters. With no proposed units (the headline) it is existing
      // affordable penetration alone, not a capture rate for any project.
      flags.push({ level: 'warn', text: 'High ' + MEASURE_NAMES.penetration.toLowerCase() +
        (proposedUnits > 0 ? ' including the ' + proposedUnits + ' proposed units' : '') +
        ' (above ' + Math.round(RISK.captureHigh * 100) + '% of qualified renters)' });
    }
    if (!rentPressureObj.unavailable && rentPressureObj.ratio >= RISK.rentPressureElev) {
      flags.push({ level: 'warn', text: 'Elevated rent pressure (market ÷ affordable ≥ 1.10)' });
    }
    if (rentPressureObj.unavailable) {
      flags.push({ level: 'warn', text: rentPressureObj.amiSource === 'unavailable'
        ? 'Rent-pressure score unavailable — county AMI could not be resolved (buffer crosses ambiguous county lines, or HUD FMR data not loaded)'
        : 'Rent-pressure score unavailable — ' + rentPressureObj.unavailableReason });
    }

    // COHO recency flags surface recent supply versus gaps in the record;
    // they do not establish CHFA award priorities.
    if (lihtcRecency.activityLevel === 'very-active') {
      flags.push({ level: 'warn', text: lihtcRecency.note });
    } else if (lihtcRecency.activityLevel === 'dormant') {
      flags.push({ level: 'ok', text: lihtcRecency.note });
    }

    if (!flags.length) {
      flags.push({ level: 'ok', text: 'No critical risk flags detected' });
    }

    // ── Build data coverage diagnostic ────────────────────────────────
    var fallbackReasons = {};
    if (wfResult.reasons.length) fallbackReasons.workforce = wfResult.reasons.join('; ');

    var demandCoverage;
    if (!acs) {
      demandCoverage = 'fallback';
      fallbackReasons.demand = 'No ACS data available (data/market/acs_tract_metrics_co.json)';
    } else if (acs.cost_burden_rate != null && acs.renter_hh != null && acs.total_hh != null) {
      demandCoverage = 'full';
    } else {
      demandCoverage = 'partial';
      fallbackReasons.demand = 'ACS present but missing cost_burden_rate or renter_hh/total_hh fields';
    }

    var captureRiskCoverage;
    if (captureObj.denominatorSource === 'chfa_qualified' || captureObj.denominatorSource === 'chas_lihtc_eligible') {
      captureRiskCoverage = 'full';
    } else if (!acs || acs.renter_hh == null) {
      captureRiskCoverage = 'fallback';
      fallbackReasons.capture_risk = 'CHAS + ACS renter_hh both missing; capture score withheld (dimension excluded from overall, weight redistributed)';
    } else {
      captureRiskCoverage = 'partial';
      fallbackReasons.capture_risk =
        'CHAS AMI-tier renter HH unavailable; using total ACS renter_hh — over-counts denominator, ' +
        'under-states true LIHTC capture risk. Rebuild data/hna/chas_affordability_gap.json to enable.';
    }

    var rentPressureCoverage;
    if (rentPressureObj.unavailable) {
      rentPressureCoverage = 'unavailable';
      fallbackReasons.rent_pressure = rentPressureObj.amiSource === 'unavailable'
        ? 'County 4-person AMI could not be resolved from HUD FMR data; rent-pressure dimension excluded from overall (weight redistributed)'
        : 'Rent-pressure dimension excluded from overall (weight redistributed): ' + rentPressureObj.unavailableReason;
    } else {
      rentPressureCoverage = 'full';
    }

    var marketTightnessCoverage;
    if (!acs || acs.vacancy_rate == null) {
      marketTightnessCoverage = 'fallback';
      fallbackReasons.market_tightness = 'ACS vacancy missing or suppressed; a 5% stand-in was used (close to Colorado rental vacancy; total vacancy statewide is about 8%) — score does not reflect actual market tightness';
    } else {
      marketTightnessCoverage = 'full';
    }

    var pmaDataCoverage = {
      demand:            demandCoverage,
      capture_risk:      captureRiskCoverage,
      rent_pressure:     rentPressureCoverage,
      market_tightness:  marketTightnessCoverage,
      // Backward compat alias
      land_supply:       marketTightnessCoverage,
      workforce:         wfResult.coverageLevel
    };

    return {
      overall:       Math.min(100, Math.max(0, overall)),
      dimensions: {
        demand:           demandScore,
        captureRisk:      captureObj.score,
        rentPressure:     rentPressureObj.score,
        marketTightness:  marketTightnessScore,
        // Backward compat alias — downstream may reference landSupply
        landSupply:       marketTightnessScore,
        workforce:        workforceScore
      },
      // User-facing labels for each dimension (used by renderers)
      dimensionLabels: {
        demand:          'Demand',
        captureRisk:     'Competitive Density',
        rentPressure:    'Rent Pressure',
        marketTightness: 'Market Tightness',
        workforce:       'Workforce'
      },
      // Proxy disclosures — what each metric actually measures
      dimensionNotes: {
        captureRisk:     captureObj.denominatorSource === 'chfa_qualified'
          ? 'Existing affordable units divided by renter households that qualify for a tax-credit unit at 20-80% AMI under CHFA market-study rules ' +
            '(income limit by household size, rent no more than 40% of income, household fits a 1-3 bedroom unit). ' +
            'Tract counts from HUD CHAS ' + _chfaMeta('chas') + '; size and income mix from ACS ' + _chfaMeta('pums') + ' PUMS. ' +
            'Scored against 85%, the capture line in CHFA\'s 2027-28 QAP (the 2025-26 QAP sets no number).'
          : captureObj.denominatorSource === 'chas_lihtc_eligible'
          ? 'Ratio of total affordable units to LIHTC-eligible renter HH (≤80% AMI from CHAS ' +
            (chasData && chasData.meta && chasData.meta.vintage ? chasData.meta.vintage : '?') +
            '), scaled to the PMA buffer using county income mix'
          : 'Ratio of total affordable units to ALL renter households in buffer (ACS total — over-counts LIHTC demand pool)',
        marketTightness: (_mtDetail.basis === 'rental_vacancy_str_adjusted'
          ? 'STR-adjusted rental-vacancy signal (Census HVS convention with seasonal-share discount applied as an STR proxy — verify against local STR-license data; 0.10 ceiling) — measures lease-up risk, NOT land availability'
          : (_mtDetail.basis === 'rental_vacancy'
            ? 'Rental-vacancy signal (Census HVS convention: for-rent ÷ rental universe, 0.10 ceiling; raw fallback because seasonal-vacancy field is absent) — measures lease-up risk, NOT land availability'
            : 'TOTAL vacancy rate signal (legacy fallback — rental-vacancy fields absent from tract data; includes seasonal units, which overstates softness in resort markets)'))
          + (PMAScoring.isStrDistorted && PMAScoring.isStrDistorted(acs)
            ? ' ⚠ STR-DISTORTED: residual ACS short-term/vacation rental contamination may remain after the seasonal-share proxy discount. Verify against local STR-license and long-term listing data (#1171).'
            : ''),
        rentPressure:    rentPressureObj.unavailable
          ? 'Rent-pressure score unavailable — ' + (rentPressureObj.unavailableReason || 'county 4-person AMI could not be resolved') + '. Dimension excluded from overall.'
          : 'Market rent vs. 60% AMI affordable rent threshold (county AMI: $' + rentPressureObj.amiUsed.toLocaleString() + ')'
            + (acs && acs.median_gross_rent_excluded_tracts
              ? '. Market rent averages the tracts with a published median; ' + acs.median_gross_rent_excluded_tracts + ' tract(s) without one are left out, not counted as $0'
              : '')
      },
      dimensionDataAvailable: {
        demand:          demandCoverage !== 'fallback',
        captureRisk:     captureRiskCoverage !== 'fallback',
        // `rentPressureCoverage` is now 'unavailable' (county AMI missing),
        // 'fallback' (ACS missing), or 'full'. Only 'full' counts as available.
        rentPressure:    rentPressureCoverage === 'full',
        marketTightness: marketTightnessCoverage !== 'fallback',
        landSupply:      marketTightnessCoverage !== 'fallback',
        workforce:       wfResult.coverageLevel !== 'fallback'
      },
      capture:         captureObj.capture,
      // D — Surface the capture-rate denominator so renderers / methodology
      // disclosure can show which population pool drove the score.
      captureDenominator: {
        value:  captureObj.qualRenters,
        source: captureObj.denominatorSource,
        chas_tier_breakdown: captureObj.chasBreakdown,
        chas_counties:       chasEligible.counties || [],
        tiers:               captureObj.denominatorSource === 'chfa_qualified' ? CHFA_PENETRATION_TIERS.slice() : null,
        // The proposed project's own pool (60% AMI units by default).
        // A real count of zero is kept: no renter here qualifies for 60% units.
        project:             captureObj.denominatorSource === 'chfa_qualified' && chfaCapture && chfaCapture.source === 'chfa_qualified'
          ? { value: chfaCapture.value, source: 'chfa_qualified', tiers: CHFA_CAPTURE_TIERS.slice() }
          : null,
        // geoid + buffer share only, so the simulator can recount for its own tiers.
        tracts:              captureObj.denominatorSource === 'chfa_qualified'
          ? bufTracts.map(function (t) { return { geoid: t.geoid, _bufferShare: t._bufferShare }; })
          : null
      },
      rentRatio:       rentPressureObj.ratio,
      amiUsed:         rentPressureObj.amiUsed,
      amiSource:       rentPressureObj.amiSource,
      flags:           flags,
      pma_data_coverage: pmaDataCoverage,
      fallback_reasons:  fallbackReasons,
      bridgeLandContext:  _bridgeLandCtx,
      bridgeVelocity:    _bridgeVelCtx,
      lihtcRecency:      lihtcRecency
    };
  }

  /* ── Capture-rate simulator ─────────────────────────────────────── */
  function simulateCapture(qualRenters, proposedUnits, amiMix, existingUnits, penetrationPool) {
    // amiMix: { ami30: n, ami40: n, ami50: n, ami60: n, ami70: n, ami80: n, ami90: n, ami110: n, ami120: n }
    var totalProposed = Object.values(amiMix).reduce(function (s, v) { return s + (v || 0); }, 0);
    if (totalProposed > 0) proposedUnits = totalProposed;
    var capture = qualRenters > 0 ? proposedUnits / qualRenters : 0;
    var captureRate = Math.round(capture * 1000) / 10; // pct, 1 decimal
    // CHFA's check is penetration: existing + planned + proposed tax-credit
    // units over qualified renters (Appendix A demand table). 85% is the line
    // in CHFA's 2027-28 QAP above which it asks for more demand data;
    // the 2025-26 QAP sets no number, and neither sets a middle band. The pool is the
    // penetration pool when the page has one, else the capture pool.
    // A measured zero penetration pool (no renter qualifies at 20-80% AMI)
    // has no CHFA check to make: withhold it rather than borrow the project's
    // pool, which for a 90-120% workforce mix is not CHFA's table at all.
    if (penetrationPool === 0) {
      return {
        proposedUnits: proposedUnits, captureRate: captureRate,
        penetrationRate: null, risk: null,
        riskLabel: '85% check not available'
      };
    }
    var penDen = penetrationPool > 0 ? penetrationPool : qualRenters;
    // Tax-credit tiers only (80% AMI and below): workforce units at 90-120%
    // AMI are not in CHFA's table or in the 20-80% pool.
    var taxCreditProposed = totalProposed > 0
      ? Object.keys(amiMix).reduce(function (sum, k) {
          return parseInt(k.slice(3), 10) <= 80 ? sum + (amiMix[k] || 0) : sum;
        }, 0)
      : proposedUnits;
    var penetration = penDen > 0 ? ((existingUnits || 0) + taxCreditProposed) / penDen : 0;
    // CHFA's 85% line is on capture rates (2027-28 QAP p. 9), and its demand
    // table counts existing, planned and proposed tax-credit units against
    // households at the project's own AMI levels (p. 85). Existing units are
    // not split by tier here, so two ratios stand in for it, and either one
    // over 85% is over: the project alone against its own pool (a floor on
    // CHFA's ratio, which adds existing units), and all tax-credit units
    // against the 20-80% pool. 2026-11-04 QA: 24 homes at 60% AMI over 17
    // qualified renters read "Under 85%" from a 33.8% all-tier penetration.
    // The project ratio counts only when every unit is a tax-credit unit:
    // workforce units at 90-120% AMI are not in CHFA's table.
    var projectOver = taxCreditProposed === proposedUnits && proposedUnits > 0 && capture > RISK.captureHigh;
    var penetrationOver = penetration > RISK.captureHigh;
    return {
      proposedUnits: proposedUnits, captureRate: captureRate,
      penetrationRate: Math.round(penetration * 1000) / 10,
      projectOver: projectOver, penetrationOver: penetrationOver,
      risk: (projectOver || penetrationOver) ? 'High' : 'Low',
      riskLabel: projectOver ? 'Over 85%: the project alone (CHFA 2027–28 QAP)'
        : penetrationOver ? 'Over 85% with existing units (CHFA 2027–28 QAP)'
        : 'Under 85% on both ratios (CHFA 2027–28 QAP)'
    };
  }

  function _chfaMeta(key) {
    var src = chfaDemand && chfaDemand.meta && chfaDemand.meta.sources && chfaDemand.meta.sources[key];
    return (src && src.vintage) || '?';
  }

  /*
   * Two ratios on this page share one denominator, and must not share a
   * name. The headline divides EXISTING affordable units by qualified renter
   * households: that is penetration of the existing stock. The simulator and
   * the scenario table divide the PROPOSED project's units by the same
   * households: that is the project's capture rate, the measure CHFA means
   * by "capture rate". Both were called "Capture rate". These names are used
   * on screen and in the exports; market-analysis.html and its Help dialog
   * must agree with them (test/pma-capture-naming.test.js).
   */
  var MEASURE_NAMES = {
    penetration: 'Existing affordable penetration',
    capture:     'Proposed-project capture'
  };

  /**
   * The one denominator every capture rate on this page divides by (audit
   * F3). The headline and the simulator divided by CHAS LIHTC-eligible
   * renters while showing the ACS renter total beside them, and the scenario
   * table divided by that total: for Fruita, 100 units read 16.7% in one card
   * and 10.1% in the next. null when there is no denominator at all; a rate
   * over the scoring model's placeholder of 1 is not a rate.
   */
  function captureDenominator(result) {
    var d = result && result.captureDenominator;
    if (!d || !(Number(d.value) > 0) || d.source === 'fallback_1') return null;
    var chfa = d.source === 'chfa_qualified';
    var chas = d.source === 'chas_lihtc_eligible';
    return {
      value: Number(d.value),
      source: d.source,
      tiers: d.tiers || null,
      tracts: d.tracts || null,
      label: chfa
        ? 'renter households that qualify for a tax-credit unit at 20\u201380% AMI (CHFA market-study rules; HUD CHAS + ACS PUMS)'
        : chas
        ? 'LIHTC-eligible renter households (\u226480% AMI, HUD CHAS)'
        : 'renter households of all incomes (ACS; CHAS unavailable)',
      short: chfa ? 'Renter HH qualified for 20\u201380% AMI units (CHFA rules)'
        : chas ? 'LIHTC-eligible renter HH (\u226480% AMI)' : 'Renter HH, all incomes (ACS)',
    };
  }

  /**
   * The pool a PROPOSED project's capture divides by. With the CHFA-rule
   * counts it is the renters who qualify for the project's own tiers (60% AMI
   * by default); without them it is the one denominator above, as before.
   */
  function projectCaptureDenominator(result) {
    var pen = captureDenominator(result);
    var cd = result && result.captureDenominator;
    if (!pen && cd && cd.source === 'chfa_qualified' && cd.value === 0) {
      // No renter qualifies at any tier, so none qualifies for the project's.
      pen = { value: 0, source: 'chfa_qualified', tracts: cd.tracts };
    }
    var p = cd && cd.project;
    if (!pen || pen.source !== 'chfa_qualified' || !p || !(Number(p.value) >= 0)) return pen;
    return {
      value: Number(p.value), source: 'chfa_qualified', tiers: p.tiers || [60], tracts: pen.tracts,
      penetrationValue: pen.value,
      label: 'renter households that qualify for a ' + (p.tiers || [60]).join('/') + '% AMI unit (CHFA market-study rules; HUD CHAS + ACS PUMS)',
      short: 'Renter HH qualified for ' + (p.tiers || [60]).join('/') + '% AMI units (CHFA rules)'
    };
  }

  // CHFA reports capture for each AMI tier as well as overall (QAP Appendix
  // A, section 7). The overall rate above divides all units by renters who
  // qualify for any offered tier, each household once; with more than one
  // tier, this line shows each tier's own units over its own renters.
  function _tierCaptureLine(den, amiMix) {
    var byTier = den && den.byTier;
    var tiers = (den && den.tiers) || [];
    if (!byTier || tiers.length < 2) return '';
    var parts = tiers.map(function (t) {
      var units = amiMix['ami' + t] || 0;
      var q = byTier[t] || 0;
      return t + '% AMI: ' + units + ' units \u00f7 ' + q.toLocaleString() + ' renter HH = ' +
        (q > 0 ? (Math.round(units / q * 1000) / 10) + '%' : 'no qualified renters');
    });
    return '<p class="pma-tier-capture" style="margin:.35rem 0 0;font-size:var(--tiny);color:var(--muted)">By tier (CHFA reports each): ' +
      parts.join('; ') + '.</p>';
  }

  function _noQualifiedLine(tiers) {
    return 'No renter households in this PMA qualify for units at ' + (tiers || [60]).join('/') +
      '% AMI under CHFA rules, so there is no capture rate for this mix.';
  }

  function _denominatorLine(den) {
    return den
      ? '\u00f7 ' + den.value.toLocaleString() + ' ' + den.label
      : 'No renter-household count for this PMA, so no penetration or capture rate.';
  }

  /* ── Tier label ─────────────────────────────────────────────────── */
  /**
   * The PMA score's scale, read off scoreTier() itself (0-100), so the
   * legend under the score cannot disagree with the label beside it
   * (audit F2). market-analysis-scoring.js is hash-pinned, so the scale is
   * derived here rather than exported from it.
   */
  function scoreScaleLegend() {
    var spans = [];
    for (var v = 100; v >= 0; v--) {
      var label = scoreTier(v).label;
      if (!spans.length || spans[spans.length - 1].label !== label) spans.push({ label: label, hi: v, lo: v });
      else spans[spans.length - 1].lo = v;
    }
    return spans.map(function (t) { return t.label + ' ' + t.lo + '\u2013' + t.hi; }).join(' \u00b7 ');
  }

  function scoreTier(s) {
    return PMAScoring.scoreTier(s);
  }

  /* ── UI helpers ─────────────────────────────────────────────────── */
  function el(id) { return document.getElementById(id); }

  function _cap(str) {
    if (!str) return '';
    return str.charAt(0).toUpperCase() + str.slice(1);
  }

  function setHtml(id, html) {
    var e = el(id);
    if (e) e.innerHTML = html;
  }

  function setText(id, txt) {
    var e = el(id);
    if (e) e.textContent = txt;
  }

  function showEmpty(id, msg) {
    setHtml(id, '<div class="pma-empty">' + (msg || 'Click the map to set a site location.') + '</div>');
  }

  /* ── Render results ─────────────────────────────────────────────── */
  /**
   * Say, on the score card itself, what boundary the score was computed on.
   *
   * CHFA's Market Study Guide requires a PMA of whole census tracts; a
   * circular buffer is a screening proxy. The card used to show the same
   * "Marginal Site" score either way, with only "Relative indicator only"
   * beneath it, so a buffer screen read as a PMA result (audit F13).
   */
  function renderScoreBoundary(result) {
    var node = el('pmaScoreBoundary');
    var area = el('maMarketArea');
    var isTract = result && result.boundaryMethod === 'tract-picker';
    var mi = result && result.bufferMiles != null ? (+result.bufferMiles).toFixed(1) + '-mile ' : '';
    var tracts = result && result.tractCount != null ? result.tractCount : 'selected';
    // Both labels describe this result, never the method/radius controls for
    // a future run. Also works when the score card is absent on a surface.
    if (area) {
      area.dataset.boundary = !result ? 'not_drawn' : isTract ? 'tract' : 'buffer';
      area.textContent = 'Market area: ' + (!result ? 'not yet drawn.'
        : isTract ? tracts + ' census tracts you selected'
        : mi + 'circular buffer around your site — not the jurisdiction boundary');
      // Walkthrough 2026-10-21 (R2): before a run, the first phone screen's
      // one instruction is this link, ahead of the step card's forward button.
      if (!result) {
        var start = document.createElement('a');
        start.href = '#pmaMap';
        start.className = 'ma-start';
        start.textContent = 'Start here: place your site on the map';
        area.appendChild(start);
      }
    }
    // With no result, the controller owns the pending/unavailable score status.
    if (!node || !result) return;
    node.dataset.boundary = isTract ? 'tract' : 'buffer';
    if (isTract) {
      node.textContent = 'PMA: ' + tracts + ' whole census tracts you selected';
      node.style.color = 'var(--muted)';
    } else {
      node.textContent = 'Screening only \u2014 ' + mi + 'circular buffer, not a CHFA market area '
        + '(CHFA requires whole census tracts; use the Tract picker)';
      node.style.color = 'var(--warn-text, #8a6914)';
    }
    node.hidden = false;
  }

  function renderScore(result) {
    var tier = scoreTier(result.overall);
    var scoreEl = el('pmaScoreCircle');
    if (scoreEl) {
      scoreEl.textContent = result.overall;
      scoreEl.style.borderColor = tier.color;
      // Use a CSS-variable-aware dim background defined per tier
      var tierDimVar = { Strong: '--good-dim', Moderate: '--accent-dim', Marginal: '--warn-dim', Weak: '--bad-dim' };
      var dimVar = tierDimVar[tier.label] || '--accent-dim';
      scoreEl.style.background = 'var(' + dimVar + ')';
    }
    setText('pmaScoreTier', tier.label + ' Site');
    var scaleEl = el('pmaScoreScale');
    if (scaleEl) scaleEl.textContent = 'Scale: ' + scoreScaleLegend();
    setText('pmaTractCount', result.tractCount || '—');
    renderScoreBoundary(result);
    renderPmaSiteSummary(result);
    renderPmaFundingContext(result);

    // Fallback disclosure: warn when dimensions lack real data
    var _dimAvailCheck = result.dimensionDataAvailable || {};
    var _dimKeysCheck  = ['demand', 'captureRisk', 'rentPressure', 'marketTightness', 'workforce'];
    var fallbackCount  = _dimKeysCheck.filter(function (k) { return _dimAvailCheck[k] === false; }).length;
    var fallbackNoteEl = el('pmaFallbackNote');
    if (!fallbackNoteEl) {
      // Create the warning container once, right after the score tier element
      var tierEl = el('pmaScoreTier');
      if (tierEl && tierEl.parentNode) {
        fallbackNoteEl = document.createElement('div');
        fallbackNoteEl.id = 'pmaFallbackNote';
        fallbackNoteEl.style.cssText = 'margin-top:.4rem;font-size:.8125rem;line-height:1.4;padding:.35rem .5rem;border-radius:4px;display:none';
        tierEl.parentNode.insertBefore(fallbackNoteEl, tierEl.nextSibling);
      }
    }
    if (fallbackNoteEl) {
      if (fallbackCount >= 3) {
        fallbackNoteEl.style.display = 'block';
        fallbackNoteEl.style.background = 'rgba(192,57,43,.12)';
        fallbackNoteEl.style.border = '1px solid var(--bad, #c0392b)';
        fallbackNoteEl.style.color = 'var(--bad, #c0392b)';
        fallbackNoteEl.innerHTML = '\u26A0 This score is preliminary — ' + fallbackCount +
          ' of 5 dimensions lack data for this location.';
      } else if (fallbackCount >= 1) {
        fallbackNoteEl.style.display = 'block';
        fallbackNoteEl.style.background = 'rgba(230,162,60,.12)';
        fallbackNoteEl.style.border = '1px solid var(--warn, #e6a23c)';
        fallbackNoteEl.style.color = 'var(--warn-text, #8a6914)';
        fallbackNoteEl.innerHTML = 'Note: ' + fallbackCount +
          ' dimension' + (fallbackCount > 1 ? 's' : '') +
          ' using estimated defaults. See breakdown below.';
      } else {
        fallbackNoteEl.style.display = 'none';
        fallbackNoteEl.innerHTML = '';
      }
    }

    // Top driver / drag footer — one-line plain-English "why" under the score.
    // Ranks each dimension by weight × score (contribution to composite) to
    // identify the strongest pull-up and the biggest drag. "Drag" surfaces
    // only when the lowest dimension's score is meaningfully below average
    // (< 45 — the "Moderate" floor on the bar coloring scale); otherwise we
    // show only the top driver to avoid misleading users about a balanced
    // score. Skipped entirely when fewer than 2 dimensions have real data.
    //
    // Phase-4 follow-up: the same one-liner is ALSO mounted as a footer
    // beneath the dimension list (#pmaDimDrivers), so users scrolling the
    // dimension breakdown don't lose the headline "why" from the score
    // card above. Mirrors the OF detail-panel pattern from F163.
    var _pmaDriverHtml = null;
    (function _renderPmaDrivers() {
      var _dims = result.dimensions || {};
      var _avail = result.dimensionDataAvailable || {};
      var DRIVER_DIMS = [
        { key: 'demand',          label: 'Demand',              weight: WEIGHTS.demand,
          moveUp: 'cost-burden rises or LIHTC-eligible renter share grows' },
        { key: 'captureRisk',     label: 'Competitive Density', weight: WEIGHTS.captureRisk,
          moveUp: 'existing affordable supply thins relative to renter demand' },
        { key: 'rentPressure',    label: 'Rent Pressure',       weight: WEIGHTS.rentPressure,
          moveUp: 'market rents pull further above the 60% AMI affordable rent' },
        { key: 'marketTightness', label: 'Market Tightness',    weight: WEIGHTS.landSupply,
          moveUp: 'vacancy tightens (existing stock fills up)' },
        { key: 'workforce',       label: 'Workforce',           weight: WEIGHTS.workforce,
          moveUp: 'commute-to-jobs match and employer proximity improve' }
      ];
      var rated = DRIVER_DIMS
        .filter(function (d) { return _avail[d.key] !== false && Number.isFinite(_dims[d.key]); })
        .map(function (d) {
          return { label: d.label, score: _dims[d.key], weight: d.weight,
                   contribution: _dims[d.key] * d.weight, moveUp: d.moveUp };
        });
      var driverEl = el('pmaScoreDrivers');
      if (rated.length < 2) {
        if (driverEl) { driverEl.style.display = 'none'; driverEl.innerHTML = ''; }
        return;
      }
      if (!driverEl) {
        var anchor = el('pmaFallbackNote') || el('pmaScoreTier');
        if (anchor && anchor.parentNode) {
          driverEl = document.createElement('div');
          driverEl.id = 'pmaScoreDrivers';
          driverEl.className = 'pma-score-drivers';
          driverEl.style.cssText = 'margin-top:.4rem;font-size:.8125rem;line-height:1.45;' +
            'color:var(--muted, #6b7280);font-style:italic';
          anchor.parentNode.insertBefore(driverEl, anchor.nextSibling);
        }
      }
      if (!driverEl) return;
      var sorted = rated.slice().sort(function (a, b) { return b.contribution - a.contribution; });
      var top = sorted[0];
      var bot = sorted[sorted.length - 1];
      var avg = rated.reduce(function (s, d) { return s + d.score; }, 0) / rated.length;
      var showDrag = bot && bot !== top && (bot.score < 45 || bot.score < avg - 12);
      var html = '<strong style="font-style:normal;color:var(--text)">Top driver:</strong> ' +
        top.label + ' (+' + Math.round(top.score) + ').';
      if (showDrag) {
        html += ' <strong style="font-style:normal;color:var(--text)">Drag:</strong> ' +
          bot.label + ' (' + Math.round(bot.score) + ').' +
          ' Would move up if ' + bot.moveUp + '.';
      }
      driverEl.style.display = 'block';
      driverEl.innerHTML = html;
      _pmaDriverHtml = html;
    })();

    var dims = result.dimensions;
    var dimAvail = result.dimensionDataAvailable || {};
    var dimNames  = ['demand', 'captureRisk', 'rentPressure', 'marketTightness', 'workforce'];
    var dimLabels = ['Demand', 'Competitive Density', 'Rent Pressure', 'Market Tightness', 'Workforce'];
    var dimDescs  = [
      'Income-qualified renter demand within the buffer. Higher = more households at LIHTC-eligible incomes relative to existing supply.',
      MEASURE_NAMES.penetration + ': existing affordable units ÷ renter households — not the ' + MEASURE_NAMES.capture.toLowerCase() + ' rate. Lower density = higher score.',
      'How far market rents have pulled above the capped rents an income-restricted building may charge. The wider that gap, the more people are priced out of the open market and the more demand there is for restricted units.',
      'How fully occupied existing housing stock is (vacancy signal). Low vacancy = tight market = strong demand. This does NOT measure land availability for new construction.',
      'Workforce housing alignment: commuting patterns, major employer proximity, and job-to-housing ratio within the buffer.'
    ];
    // Per-dimension verify hints — surfaced below each bar when real data is present.
    // Links point to the authoritative source users should cross-check.
    var dimVerify = {
      captureRisk:     '⚠ Verify: ratio only — <a href="https://www.chfainfo.com/rental-housing/housing-credit" target="_blank" rel="noopener">CHFA market analysis</a> requires income-qualified demand study',
      rentPressure:    '⚠ Verify: <a href="https://www.huduser.gov/portal/datasets/fmr.html" target="_blank" rel="noopener">HUD FMR</a> (lags ~18 mo) · spot-check vs. current market rents',
      marketTightness: '⚠ Verify: ACS 5-yr vacancy (lags ~18 mo) · does not reflect buildable-land constraints'
    };
    function _scopeBadge(scope, options) {
      return (window.DataScope && typeof window.DataScope.scopeBadge === 'function')
        ? window.DataScope.scopeBadge(scope, options || {})
        : '';
    }
    var listEl = el('pmaDimList');
    if (listEl) {
      listEl.innerHTML = dimNames.map(function (k, i) {
        var sRaw = dims[k];
        var s = Number.isFinite(sRaw) ? sRaw : 0;
        var hasData = dimAvail[k] !== false;
        var barColor = !hasData ? 'var(--muted, #666)' :
          s >= 70 ? 'var(--good)' : s >= 45 ? 'var(--accent)' : s >= 25 ? 'var(--warn)' : 'var(--bad)';
        // F245 — Bar visibility fix. Original `width: ' + s + '%'` rendered
        // a zero-width (invisible) bar when a dimension scored 0 OR when
        // the fallback path produced 0 — which is what users saw for
        // Demand + Workforce when LODES + ACS aggregation came back empty.
        // Three visually distinct cases now:
        //   (a) hasData false (fallback used): diagonal-stripe pattern at
        //       full width, muted — reads as "no data."
        //   (b) hasData & s > 0: solid color, width s%, 4px floor.
        //   (c) hasData & s = 0: small grey nub — reads as "scored zero."
        var barInnerStyle;
        if (!hasData) {
          barInnerStyle = 'width:100%;background:repeating-linear-gradient(135deg,var(--muted,#666) 0 4px,transparent 4px 8px);opacity:.55';
        } else if (s > 0) {
          barInnerStyle = 'width:' + s + '%;min-width:4px;background:' + barColor;
        } else {
          barInnerStyle = 'width:6px;background:var(--muted,#666);opacity:.5';
        }
        var stubLabel = hasData ? '' :
          ' <span style="font-size:.7em;color:var(--warn,#c0392b);font-weight:600;margin-left:.25rem" ' +
          'title="Score based on fallback defaults — real data not available">(estimated)</span>';
        var verifyHint = (hasData && dimVerify[k])
          ? '<span class="kpi-source kpi-verify" style="display:block;margin-top:.25rem;font-size:.8125rem">' + dimVerify[k] + '</span>'
          : '';
        if (k === 'captureRisk' && result.captureDenominator && result.captureDenominator.source === 'chfa_qualified') {
          verifyHint += '<span class="kpi-source kpi-scope" style="display:block;margin-top:.2rem;font-size:.8125rem">' +
            'Qualified renters: tract income-tier counts, with each tier split by household size and income using the ' +
            'surrounding Census PUMA (a larger area of about 100,000+ people).</span>';
        } else if (k === 'captureRisk' && result.captureDenominator && result.captureDenominator.source === 'chas_lihtc_eligible') {
          verifyHint += '<span class="kpi-source kpi-scope" style="display:block;margin-top:.2rem;font-size:.8125rem">' +
            'CHAS denominator scope ' + _scopeBadge('county', { inline: true }) +
            ' county income mix scaled to PMA buffer.</span>';
        }
        // Tooltip uses the site-wide .info-tooltip pattern (<details>/<summary>)
        // instead of native HTML title attrs — title attrs don't show on touch
        // devices and a parent <li> title silently masks a nested span's title.
        var descSafe = dimDescs[i].replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
        var lblSafe  = dimLabels[i].replace(/"/g, '&quot;');
        return '<li class="pma-dim-item">' +
          '<span class="pma-dim-name">' + dimLabels[i] + stubLabel +
            '<details class="info-tooltip">' +
              '<summary aria-label="About ' + lblSafe + '">i</summary>' +
              '<div class="info-tooltip-body"><p>' + descSafe + '</p></div>' +
            '</details>' +
          '</span>' +
          '<div class="pma-dim-bar-wrap">' +
            '<div class="pma-dim-bar" style="' + barInnerStyle + '"></div>' +
            verifyHint +
          '</div>' +
          '<span class="pma-dim-score" style="' + (hasData ? '' : 'color:var(--muted,#666);font-style:italic') + '">' +
            (hasData ? s : '<abbr title="No data available for this dimension" style="text-decoration:none;cursor:help">\u2014</abbr>' +
              ' <span style="font-size:.65em;color:var(--muted,#888)">(no data)</span>') +
          '</span>' +
        '</li>';
      }).join('') +
      '<li style="margin-top:.5rem;padding:.5rem .3rem;border-top:1px solid var(--border)">' +
        '<details style="font-size:.8125rem;color:var(--muted)">' +
          '<summary style="cursor:pointer;font-weight:600;color:var(--text)">What do these scores mean?</summary>' +
          '<dl style="margin:.4rem 0 0;display:flex;flex-direction:column;gap:.35rem">' +
            dimNames.map(function (k, i) {
              return '<div><dt style="font-weight:600;color:var(--text)">' + dimLabels[i] + '</dt>' +
                     '<dd style="margin:0;color:var(--muted)">' + dimDescs[i] + '</dd></div>';
            }).join('') +
            '<div><dt style="font-weight:600;color:var(--text)">Score range</dt>' +
              '<dd style="margin:0;color:var(--muted)">0–100. ' +
                '<span style="color:var(--good)">■ 70–100 Strong</span> · ' +
                '<span style="color:var(--accent)">■ 45–69 Moderate</span> · ' +
                '<span style="color:var(--warn)">■ 25–44 Marginal</span> · ' +
                '<span style="color:var(--bad)">■ 0–24 Weak</span>' +
              '</dd></div>' +
            '<div><dt style="font-weight:600;color:var(--warn,#c0392b)">* Estimated scores</dt>' +
              '<dd style="margin:0;color:var(--muted)">Scores marked with * or (estimated) are based on ' +
                'fallback defaults because real data was not available. Check the Data Coverage panel below ' +
                'for details on which data sources are live vs. unavailable.</dd></div>' +
          '</dl>' +
        '</details>' +
      '</li>';

      // Phase-4 follow-up — mirror the score-card driver one-liner as a
      // footer beneath the dimension list. Same html as #pmaScoreDrivers
      // so a user scrolling the breakdown still sees the headline "why".
      var dimDriverEl = el('pmaDimDrivers');
      if (_pmaDriverHtml) {
        if (!dimDriverEl) {
          dimDriverEl = document.createElement('div');
          dimDriverEl.id = 'pmaDimDrivers';
          dimDriverEl.className = 'pma-dim-drivers';
          dimDriverEl.style.cssText = 'margin-top:.5rem;padding:.4rem .55rem;' +
            'border-top:1px dashed var(--border);font-size:.8125rem;line-height:1.45;' +
            'color:var(--muted, #6b7280);font-style:italic';
          if (listEl.parentNode) {
            listEl.parentNode.insertBefore(dimDriverEl, listEl.nextSibling);
          }
        }
        dimDriverEl.style.display = 'block';
        dimDriverEl.innerHTML = _pmaDriverHtml;
      } else if (dimDriverEl) {
        dimDriverEl.style.display = 'none';
        dimDriverEl.innerHTML = '';
      }
    }

    // Bridge market context card
    // Skip the card entirely when both inputs are "unknown" (the upstream
    // connector's stub state) — otherwise the placeholder pill "Land: Unknown
    // cost" + "pending Bridge API sync" advertises a paid integration that
    // most users don't have access to.
    if (result.bridgeLandContext || result.bridgeVelocity) {
      var bridgeCardEl = el('pmaBridgeContext');
      if (bridgeCardEl) {
        var lc = result.bridgeLandContext || {};
        var mv = result.bridgeVelocity || {};
        var hasRealLand = lc.tier && lc.tier !== 'unknown';
        var hasRealVel  = mv.label && mv.label !== 'unknown';
        if (!hasRealLand && !hasRealVel) {
          bridgeCardEl.style.display = 'none';
          bridgeCardEl.innerHTML = '';
        } else {
          var tierColor = lc.tier === 'low' ? 'var(--good)' : lc.tier === 'high' ? 'var(--bad)' : 'var(--accent)';
          bridgeCardEl.innerHTML =
            '<div style="font-size:.8125rem;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.04em;margin-bottom:.4rem">Market Context · Bridge Data</div>' +
            '<div style="display:flex;gap:.75rem;flex-wrap:wrap">' +
              (hasRealLand ? '<span style="background:' + tierColor + ';color:#fff;padding:2px 8px;border-radius:10px;font-size:.8125rem;font-weight:600">Land: ' + lc.tier.charAt(0).toUpperCase() + lc.tier.slice(1) + ' cost</span>' : '') +
              (lc.regionName ? '<span style="font-size:.8125rem;color:var(--muted)">' + lc.regionName + '</span>' : '') +
              (hasRealVel ? '<span style="font-size:.8125rem;color:var(--muted)">Market: ' + mv.label + '</span>' : '') +
              (lc.isRural ? '<span style="background:var(--accent);color:var(--on-accent,#fff);padding:2px 7px;border-radius:10px;font-size:.8125rem;font-weight:600">Rural market</span>' : '') +
            '</div>' +
            (hasRealLand && lc.note ? '<div style="font-size:.8125rem;color:var(--muted);margin-top:.3rem">' + lc.note + '</div>' : '');
          bridgeCardEl.style.display = '';
        }
      }
    }

    var flagsEl = el('pmaFlags');
    if (flagsEl) {
      flagsEl.innerHTML = result.flags.map(function (f) {
        return '<div class="pma-flag pma-flag-' + f.level + '">' +
          (f.level === 'ok' ? '✓ ' : f.level === 'warn' ? '⚠ ' : '✕ ') +
          f.text + '</div>';
      }).join('');
    }

    setText('pmaAffordableCount', result.affordableCount);
    setText('pmaAffordableBreakdown',
      result.lihtcCount + ' LIHTC · ' + result.otherAssistedCount + ' other assisted');
    function _fmtUnits(n) { return n != null ? n.toLocaleString() : 'Value unavailable'; }
    // Same figure the capture rate divides (affordableUnitsKnown), shown as
    // unavailable when no project in the PMA reports a unit count.
    setText('pmaLihtcUnits',
      _fmtUnits(result.affordableUnits == null ? null : result.affordableUnitsKnown));
    setText('pmaAffordableUnitsBreakdown',
      _fmtUnits(result.lihtcUnits) + ' LIHTC · ' + _fmtUnits(result.otherAssistedUnits) + ' other assisted');
    var unitsNote = el('pmaAffordableUnitsNote');
    if (unitsNote) {
      // Every way the supply total departs from a plain sum is disclosed:
      // projects without a unit count, projects counted at total units, and
      // other-assisted records removed as duplicates of a LIHTC project.
      var supplyNotes = [
        result.affordableUnitsUnavailableReason,
        result.affordableUnitsFallbackReason,
        result.affordableDuplicatesReason
      ].filter(Boolean).join(' ');
      unitsNote.textContent = supplyNotes;
      unitsNote.hidden = !supplyNotes;
    }
    var capDen = captureDenominator(result);
    setText('pmaCaptureRate', capDen && Number.isFinite(result.capture) ? (result.capture * 100).toFixed(1) + '%' : '\u2014');
    var capDenEl = el('pmaCaptureDenominator');
    if (capDenEl) {
      // The capture numerator: existing affordable units from projects that
      // report a unit count (LIHTC + other assisted), the same figure
      // computePma scored and #pmaLihtcUnits shows.
      var exUnits = result.affordableUnitsKnown;
      var noneQualify = !capDen && result.captureDenominator && result.captureDenominator.source === 'chfa_qualified' &&
        result.captureDenominator.value === 0;
      capDenEl.textContent = capDen
        ? exUnits.toLocaleString() + ' existing affordable units (LIHTC and other subsidized) ' + _denominatorLine(capDen)
        : noneQualify
        ? 'No renter households in this PMA qualify for a tax-credit unit (20\u201380% AMI) under CHFA rules, so there is no penetration rate.'
        : _denominatorLine(null);
      capDenEl.dataset.denominator = capDen ? String(capDen.value) : (noneQualify ? '0' : '');
      capDenEl.dataset.numerator = capDen ? String(exUnits) : '';
    }
    setText('pmaRenterHh', (result.acs.renter_hh || 0).toLocaleString());
    setText('pmaLihtcProp123', result.prop123Count != null ? result.prop123Count : '—');

    // Surface the last recorded award year as COHO supply context.
    var rec = result.lihtcRecency;
    if (rec && rec.mostRecentYear != null) {
      setText('pmaLihtcLastFunded',
        rec.mostRecentYear + ' (' + rec.yearsSince + ' yr' +
        (rec.yearsSince === 1 ? '' : 's') + ' ago' +
        (rec.recentAllocations5yr > 0 ? ', ' + rec.recentAllocations5yr + ' in last 5 yrs' : '') +
        ')'
      );
    } else {
      setText('pmaLihtcLastFunded', 'No prior LIHTC in buffer');
    }

    renderDataCoverage(result);
    updateRadarChart(result.dimensions, result.dimensionDataAvailable);
    updateSimulator(result);
    renderBenchmark(result);
    renderPipeline(result);
    renderScenarios(result);
    renderHmdaContext(result);
    // F83: comparable-deals panel — LIHTC outside the PMA buffer.
    renderNearbyLihtcOutsidePma(result);
    // Per-jurisdiction CHFA LIHTC award history (same component the HNA
    // jurisdiction view + IC packet use, scoped to the dominant county
    // by tract share — the county that contributes the most area to the
    // PMA buffer / tract picker selection).
    renderPmaChfaAwardHistory(result);
    // Curated narrative briefs are surfaced only in the internal review tools.
    // (Developer Tools, password-gated) — not on the public PMA card.
  }

  function renderPmaChfaAwardHistory(result) {
    var card = document.getElementById('pmaChfaAwardHistoryCard');
    var mount = document.getElementById('pmaChfaAwardHistoryMount');
    var scopeEl = document.getElementById('pmaChfaAwardHistoryScope');
    if (!card || !mount || !window.ChfaAwardHistory) return;

    // Pick the county that contributes the most tract-share to the PMA.
    // Falls back to the first tract's county when shares aren't populated.
    var byCounty = {};
    var byCountyName = {};
    (result.tracts || []).forEach(function (t) {
      var fips5 = (t.geoid || '').slice(0, 5);
      if (!fips5) return;
      byCounty[fips5] = (byCounty[fips5] || 0) + (typeof t.share === 'number' ? t.share : 1);
      if (t.countyName) byCountyName[fips5] = t.countyName;
    });
    var fipsKeys = Object.keys(byCounty);
    if (!fipsKeys.length) {
      card.hidden = true;
      return;
    }
    fipsKeys.sort(function (a, b) { return byCounty[b] - byCounty[a]; });
    var dominantFips5 = fipsKeys[0];
    var dominantName  = byCountyName[dominantFips5] || '';

    if (scopeEl) {
      scopeEl.textContent = dominantName
        ? '· ' + dominantName + ' County (FIPS ' + dominantFips5 + ')'
        : '· FIPS ' + dominantFips5;
    }

    // The component takes a 3-digit county FIPS (it prefixes "08" itself).
    window.ChfaAwardHistory.attach(mount, {
      countyFips: dominantFips5.slice(-3),
      cityName:   null   // PMA scope is county, not place
    });
    card.hidden = false;
  }

  /* ── F83: Nearby LIHTC OUTSIDE the PMA ─────────────────────────────
   * Pulls every LIHTC project within the user-chosen outer radius (default
   * 25 mi) MINUS those already counted inside the PMA buffer. Sorted by
   * straight-line distance from the site; shows project name, city, miles
   * away, CHFA award year, unit totals, and credit type. Doesn't
   * affect capture or competitive-supply scoring — just regional context. */
  var _pmaLastSite = null;
  function renderNearbyLihtcOutsidePma(result) {
    if (!result) return;
    _pmaLastSite = { lat: result.lat, lon: result.lon, bufferMiles: result.bufferMiles };
    _updateNearbyLihtcTable();
  }
  function _updateNearbyLihtcTable() {
    var tbody = document.querySelector('#pmaNearbyLihtc tbody');
    if (!tbody || !_pmaLastSite) return;
    var radiusSel = document.getElementById('pmaNearbyRadius');
    var outer = radiusSel ? Math.max(1, parseFloat(radiusSel.value) || 25) : 25;
    var inner = (_pmaLastSite.bufferMiles || 3);
    var lat = _pmaLastSite.lat, lon = _pmaLastSite.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !lihtcFeatures) {
      tbody.innerHTML = '<tr><td colspan="6" style="padding:8px;color:var(--muted)">No LIHTC features loaded.</td></tr>';
      return;
    }
    var rows = [];
    for (var i = 0; i < lihtcFeatures.length; i++) {
      var f = lihtcFeatures[i];
      var c = f.geometry && f.geometry.coordinates;
      if (!c) continue;
      var d = haversine(lat, lon, c[1], c[0]);
      if (d <= inner || d > outer) continue; // strictly outside PMA, inside outer ring
      var p = f.properties || {};
      var yr = parseInt(p.AwardYear || p.YR_ALLOC, 10);  // award year, not an opening year
      if (!Number.isFinite(yr) || yr < 1980 || yr > 2030) yr = null;
      var units = +(p.N_UNITS || p.TOTAL_UNITS || 0) || null;
      var liUnits = +(p.LI_UNITS || 0) || null;
      var credit = (p.CREDIT || '').toString().trim();
      var creditShort = /9/.test(credit) ? '9%' : /4/.test(credit) ? '4%' : (credit || '—');
      rows.push({
        d: d,
        name: (p.PROJECT || p.proj_name || '(unnamed)').toString(),
        city: (p.PROJ_CTY || p.proj_cty || p.CITY || '').toString(),
        yr: yr,
        units: units,
        liUnits: liUnits,
        credit: creditShort,
      });
    }
    rows.sort(function (a, b) { return a.d - b.d; });
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="6" style="padding:8px;color:var(--muted)">No LIHTC properties between ' +
        inner.toFixed(1) + ' mi and ' + outer.toFixed(0) + ' mi of the site.</td></tr>';
      return;
    }
    var MAX = 20;
    var shown = rows.slice(0, MAX);
    function esc(s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
        return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c];
      });
    }
    tbody.innerHTML = shown.map(function (r) {
      var cityTC = r.city ? r.city.toLowerCase().replace(/(^|\s)\w/g, function (m) { return m.toUpperCase(); }) : '—';
      return '<tr style="border-top:1px solid var(--border)">' +
        '<td style="padding:6px 8px">' + esc(r.name) + '</td>' +
        '<td style="padding:6px 8px">' + esc(cityTC) + '</td>' +
        '<td style="padding:6px 8px;text-align:right;font-variant-numeric:tabular-nums">' + r.d.toFixed(1) + ' mi</td>' +
        '<td style="padding:6px 8px;text-align:right;font-variant-numeric:tabular-nums">' + (r.yr || '—') + '</td>' +
        '<td style="padding:6px 8px;text-align:right;font-variant-numeric:tabular-nums">' +
          (r.units != null ? r.units : '—') +
          (r.liUnits != null ? ' (' + r.liUnits + ')' : '') +
        '</td>' +
        '<td style="padding:6px 8px">' + esc(r.credit) + '</td>' +
      '</tr>';
    }).join('') +
    (rows.length > MAX ? '<tr><td colspan="6" style="padding:6px 8px;color:var(--muted);font-size:.8125rem">+' +
      (rows.length - MAX) + ' more within ' + outer + ' mi (showing nearest ' + MAX + ').</td></tr>' : '');
  }
  // Wire the radius selector — recompute on change without re-running the
  // whole PMA analysis.
  document.addEventListener('change', function (e) {
    if (e.target && e.target.id === 'pmaNearbyRadius') _updateNearbyLihtcTable();
  });

  /* ── Mortgage credit access (HMDA + cross-county disclosure) ─────────
   * Shows buffer-primary-county HMDA metrics (origination volume, denial
   * rate, mean loan, multifamily share) with state benchmark, plus a
   * cross-county disclosure when the PMA buffer spans multiple counties
   * — meaning the parcel's HUD AMI tier depends on which side of the
   * line it sits.
   *
   * Why both signals in one card: the same investor question — "what's
   * the credit/AMI environment for this site?" — needs both the credit
   * picture (HMDA) and the AMI-tier ambiguity (cross-county). Putting
   * them together avoids forcing the user to look in two places. */
  function renderHmdaContext(result) {
    var mountEl = el('pmaHmdaResult');
    if (!mountEl) return;
    if (!result || !result._tractIds || !result._tractIds.length) {
      mountEl.innerHTML = '<div class="pma-empty">Place a site to load mortgage credit context.</div>';
      return;
    }
    if (!window.HmdaLookup) {
      mountEl.innerHTML = '<div class="pma-empty">HMDA module not loaded.</div>';
      return;
    }

    // Identify counties touched by the PMA buffer (5-digit FIPS prefix
    // of each tract). Sort by frequency descending → largest is the
    // primary county.
    var counts = {};
    result._tractIds.forEach(function (geoid) {
      var c = String(geoid).slice(0, 5);
      counts[c] = (counts[c] || 0) + 1;
    });
    var rankedCounties = Object.keys(counts).sort(function (a, b) {
      return counts[b] - counts[a];
    });
    var primaryFips = rankedCounties[0];
    var crossCounty = rankedCounties.length > 1;

    window.HmdaLookup.init().then(function () {
      var comparison = window.HmdaLookup.getCountyVsState(primaryFips);
      if (!comparison) {
        mountEl.innerHTML =
          '<div class="pma-empty">HMDA data unavailable for FIPS ' + primaryFips + '.</div>';
        return;
      }
      var html = '<div style="line-height:1.5;font-size:var(--small);">' +
        window.HmdaLookup.formatCountyCallout(comparison, comparison.county.name) +
        '</div>';

      // Buffer crosses counties → show a secondary line listing the
      // other counties in the buffer with their denial rates so the
      // analyst can see the full picture.
      if (crossCounty) {
        var others = rankedCounties.slice(1).map(function (fips) {
          var c = window.HmdaLookup.getCounty(fips);
          if (!c) return null;
          return c.name + ' (' + (c.denial_rate * 100).toFixed(1) + '% denial)';
        }).filter(Boolean);
        html += '<div style="margin-top:0.5rem;padding:0.4rem 0.6rem;border-radius:4px;' +
          'background:rgba(59,130,246,0.08);border:1px solid rgba(59,130,246,0.3);' +
          'color:var(--text);font-size:var(--tiny);">' +
          '<strong>⚠ PMA buffer spans ' + rankedCounties.length + ' counties.</strong> ' +
          'HUD AMI is set per-county; if the parcel is on the wrong side of the county line, ' +
          'the binding AMI tier may differ. Other counties in buffer: ' + others.join(', ') +
          '.</div>';
      }
      mountEl.innerHTML = html;
    });
  }

  /* ── Data Coverage panel ────────────────────────────────────────── */
  function renderDataCoverage(result) {
    var coverageEl = el('pmaDataCoverage');
    if (!coverageEl) return;

    var cov     = result.pma_data_coverage;
    var reasons = result.fallback_reasons || {};
    if (!cov) {
      coverageEl.innerHTML = '<div class="pma-empty">Coverage data not available.</div>';
      return;
    }

    var COLOR = { full: 'var(--good)', partial: 'var(--warn)', fallback: 'var(--bad)' };
    var ICON  = { full: '✓', partial: '~', fallback: '✕' };

    var dims = [
      { key: 'demand',       label: 'Demand' },
      { key: 'capture_risk', label: 'Competitive Density' },
      { key: 'rent_pressure',label: 'Rent Pressure' },
      { key: 'land_supply',  label: 'Market Tightness' },
      { key: 'workforce',    label: 'Workforce' }
    ];

    var rows = dims.map(function (d) {
      var level  = cov[d.key] || 'fallback';
      var reason = reasons[d.key] ? ' — ' + reasons[d.key] : '';
      return '<tr>' +
        '<td style="padding:.15rem .4rem;color:var(--faint)">' + d.label + '</td>' +
        '<td style="padding:.15rem .4rem;font-weight:600;color:' + (COLOR[level] || '') + '">' + ICON[level] + ' ' + level + '</td>' +
        '<td style="padding:.15rem .4rem;font-size:.78em;color:var(--faint)">' + reason + '</td>' +
      '</tr>';
    }).join('');

    // Enhanced pipeline data sources (from PMA Analysis Runner).
    //
    // Each label gets a known-cached default — all six data files DO exist
    // in the repo (transit_stops_statewide_co.geojson, epa_sld_co.json,
    // opportunity_insights_co.json, utility_capacity_co.geojson,
    // food_access_co.json) — so the prior all-null initialisation that left
    // the panel showing six "unavailable" rows was misleading. The default
    // is "cached" (local-file backed). The analysis runner can still
    // override with 'live' / 'stub' / 'unavailable' when it observes the
    // actual status during a run.
    var pipelineSources = [
      { label: 'Transit Stops',      source: 'cached',
        file: 'data/amenities/transit_stops_statewide_co.geojson' },
      { label: 'EPA Walkability',    source: result._epaDataSource     || 'cached',
        file: 'data/market/epa_sld_co.json' },
      { label: 'HUD AFFH',           source: 'cached',
        file: 'data/market/opportunity_insights_co.json (AFFH proxy via Opportunity Insights)' },
      { label: 'HUD Opp. Atlas',     source: 'cached',
        file: 'data/market/opportunity_insights_co.json' },
      { label: 'Utility Capacity',   source: 'cached',
        file: 'data/market/utility_capacity_co.geojson' },
      { label: 'USDA Food Access',   source: 'cached',
        file: 'data/market/food_access_co.json' }
    ];

    // Derive source info from the analysis runner results if available
    var ar = result._analysisResults || {};
    if (ar.transit) {
      // The PMA transit score reads the local stop file ('local-stops');
      // 'unavailable' when it did not load (the score is then null).
      if (ar.transit._stopDataSource === 'unavailable') pipelineSources[0].source = 'unavailable';
      pipelineSources[1].source = ar.transit._epaDataSource || (ar.transit.epaDataAvailable ? 'epa-live' : pipelineSources[1].source);
    }
    if (ar.opportunities && ar.opportunities._dataSources) {
      pipelineSources[2].source = ar.opportunities._dataSources.affh  || pipelineSources[2].source;
      pipelineSources[3].source = ar.opportunities._dataSources.atlas || pipelineSources[3].source;
    }
    if (ar.infrastructure && ar.infrastructure._dataAvailability) {
      var infraAvail = ar.infrastructure._dataAvailability;
      pipelineSources[4].source = infraAvail.stubSources.indexOf('utility')     === -1 ? 'live' : pipelineSources[4].source;
      pipelineSources[5].source = infraAvail.stubSources.indexOf('foodAccess')  === -1 ? 'live' : pipelineSources[5].source;
    }

    var pipelineRows = pipelineSources.map(function (ps) {
      var src = ps.source || 'unavailable';
      var isLive   = src === 'live' || src === 'local-gtfs' || src === 'epa-live';
      var isCached = src === 'cached';
      var levelStr, icon, color, note;
      if (isLive) {
        levelStr = 'live';      icon = '✓'; color = 'var(--good)';            note = src;
      } else if (isCached) {
        levelStr = 'cached';    icon = '●'; color = 'var(--accent,#1a73e8)'; note = ps.file || 'local cache file';
      } else if (src === 'stub') {
        levelStr = 'stub';      icon = '—'; color = 'var(--warn,#a84608)';   note = 'Stub data only';
      } else {
        levelStr = 'unavailable'; icon = '—'; color = 'var(--muted, #888)';  note = 'Data not available';
      }
      return '<tr>' +
        '<td style="padding:.15rem .4rem;color:var(--faint)">' + ps.label + '</td>' +
        '<td style="padding:.15rem .4rem;font-weight:600;color:' + color + '">' + icon + ' ' + levelStr + '</td>' +
        '<td style="padding:.15rem .4rem;font-size:.78em;color:var(--faint)">' + note + '</td>' +
      '</tr>';
    }).join('');

    var fallbackNote = '';
    var fallbackCount = dims.filter(function (d) { return (cov[d.key] || 'fallback') === 'fallback'; }).length;
    var pipelineUnavail = pipelineSources.filter(function (ps) {
      var src = ps.source || 'unavailable';
      // 'cached' is healthy (local file backing) — only count true unavailable/stub.
      return src === 'unavailable' || src === 'stub' || !src;
    }).length;
    if (fallbackCount > 0 || pipelineUnavail > 0) {
      fallbackNote = '<p style="margin:.5rem 0 0;font-size:.75em;color:var(--warn,#c0392b);font-style:italic;">' +
        'Scores marked (est.) or with unavailable data sources use default assumptions. ' +
        'See fallback reasons above for details.</p>';
    }

    coverageEl.innerHTML =
      '<table style="width:100%;border-collapse:collapse;font-size:.82em">' +
        '<thead><tr>' +
          '<th style="text-align:left;padding:.15rem .4rem;color:var(--faint);font-weight:400">Dimension</th>' +
          '<th style="text-align:left;padding:.15rem .4rem;color:var(--faint);font-weight:400">Coverage</th>' +
          '<th style="text-align:left;padding:.15rem .4rem;color:var(--faint);font-weight:400">Notes</th>' +
        '</tr></thead>' +
        '<tbody>' + rows + '</tbody>' +
      '</table>' +
      '<h5 style="margin:.75rem 0 .25rem;font-size:.82em;color:var(--faint)">Enhanced Pipeline Sources</h5>' +
      '<table style="width:100%;border-collapse:collapse;font-size:.82em">' +
        '<tbody>' + pipelineRows + '</tbody>' +
      '</table>' +
      fallbackNote;
  }

  /* ── Radar chart ─────────────────────────────────────────────────── */
  var radarChart = null;

  function updateRadarChart(dims, dimAvail) {
    var canvas = el('pmaRadarChart');
    if (!canvas || !window.Chart) return;

    dimAvail = dimAvail || {};
    var dimKeys = ['demand', 'captureRisk', 'rentPressure', 'marketTightness', 'workforce'];
    var data = [
      dims.demand,
      dims.captureRisk,
      dims.rentPressure,
      dims.marketTightness || dims.landSupply,
      dims.workforce
    ];

    // Per-point colors: muted for estimated, accent for real data
    var cs = getComputedStyle(document.documentElement);
    var accent = cs.getPropertyValue('--accent').trim() || '#0a7e74';
    var muted  = cs.getPropertyValue('--muted').trim()  || '#476080';
    var border = cs.getPropertyValue('--border').trim() || 'rgba(13,31,53,.11)';
    var warnColor = cs.getPropertyValue('--warn').trim() || '#c0392b';

    var pointColors = dimKeys.map(function (k) {
      return dimAvail[k] !== false ? accent : (muted || '#999');
    });
    var pointStyles = dimKeys.map(function (k) {
      return dimAvail[k] !== false ? 'circle' : 'triangle';
    });
    var pointRadii = dimKeys.map(function (k) {
      return dimAvail[k] !== false ? 3 : 5;
    });

    // Labels: append "(est.)" for estimated dimensions
    // Two-word labels go on two lines, and the chart keeps a margin, so the
    // side labels fit inside the 300 px chart instead of being cut off.
    var labels = [['Demand'], ['Competitive', 'Density'], ['Rent', 'Pressure'], ['Market', 'Tightness'], ['Workforce']].map(function (lbl, i) {
      return dimAvail[dimKeys[i]] !== false ? lbl : lbl.concat('(est.)');
    });

    if (radarChart) {
      radarChart.data.labels = labels;
      radarChart.data.datasets[0].data = data;
      radarChart.data.datasets[0].pointBackgroundColor = pointColors;
      radarChart.data.datasets[0].pointStyle = pointStyles;
      radarChart.data.datasets[0].pointRadius = pointRadii;
      radarChart.update();
      return;
    }
    radarChart = new window.Chart(canvas, {
      type: 'radar',
      data: {
        labels: labels,
        datasets: [{
          label: 'PMA Score',
          data: data,
          borderColor: accent,
          backgroundColor: 'rgba(14,165,160,.15)',
          pointBackgroundColor: pointColors,
          pointStyle: pointStyles,
          pointRadius: pointRadii,
          borderWidth: 2
        }]
      },
      options: {
        responsive: true,
        layout: { padding: 6 },
        scales: {
          r: {
            min: 0, max: 100,
            ticks: { stepSize: 25, color: muted, font: { size: 10 } },
            grid: { color: border },
            pointLabels: { color: muted, font: { size: 11 } }
          }
        },
        plugins: {
          legend: { display: false }
        }
      }
    });
  }

  /* ── Capture-rate simulator UI ───────────────────────────────────── */
  function explainCapture(result, sim, denominator, reason) {
    var figure = el('pmaProposedCaptureRate');
    if (!figure) return;
    var source = denominator && denominator.source === 'chfa_qualified'
      ? { vintage: 'CHAS ' + _chfaMeta('chas') + ', PUMS ' + _chfaMeta('pums') + ', CHFA 2026 limits' }
      : denominator && denominator.source === 'chas_lihtc_eligible' ? chasData && chasData.meta : null;
    figure.methodologyContext = { proposedUnits: sim && sim.proposedUnits, qualifiedRenters: denominator && denominator.value,
      denominatorLabel: denominator && denominator.label, unavailableReason: reason,
      sources: (denominator ? denominator.label : 'Renter source unavailable') + ' · ' +
        (source && (source.vintage || source.vintage_chas) || acsMetrics && acsMetrics.meta && acsMetrics.meta.vintage || 'source date not supplied with this run') +
        ' · selected PMA: ' + (result && result.tractCount != null ? result.tractCount + ' tracts' : 'geography unavailable') };
  }
  function updateSimulator(result) {
    var simEl = el('pmaSimResult');
    if (!simEl) return;

    // Validate unit mix before computing capture rate. If AMI tiers exceed
    // total, the inputs are logically inconsistent — show a placeholder
    // instead of misleading capture-rate numbers.
    var mix = validateUnitMix();
    if (!mix.valid) {
      simEl.innerHTML =
        '<div id="pmaProposedCaptureRate" data-methodology-key="project-capture" data-methodology-placement="after" class="pma-empty">' + MEASURE_NAMES.capture + ' rate unavailable — fix the unit-mix error above.</div>';
      explainCapture(result, null, null, 'the unit mix is inconsistent; fix the unit-mix error');
      return;
    }

    var proposed = parseInt(el('pmaProposedUnits') && el('pmaProposedUnits').value, 10) || 100;
    var amiMix = {
      ami30:  parseInt(el('pmaAmi30')  && el('pmaAmi30').value,  10) || 0,
      ami40:  parseInt(el('pmaAmi40')  && el('pmaAmi40').value,  10) || 0,
      ami50:  parseInt(el('pmaAmi50')  && el('pmaAmi50').value,  10) || 0,
      ami60:  parseInt(el('pmaAmi60')  && el('pmaAmi60').value,  10) || 0,
      ami70:  parseInt(el('pmaAmi70')  && el('pmaAmi70').value,  10) || 0,
      ami80:  parseInt(el('pmaAmi80')  && el('pmaAmi80').value,  10) || 0,
      ami90:  parseInt(el('pmaAmi90')  && el('pmaAmi90').value,  10) || 0,
      ami110: parseInt(el('pmaAmi110') && el('pmaAmi110').value, 10) || 0,
      ami120: parseInt(el('pmaAmi120') && el('pmaAmi120').value, 10) || 0
    };
    // All units at 60% AMI only when no tier has any units; an explicit 0 at
    // 60% with units elsewhere stays 0, so no phantom tax-credit units.
    if (!Object.keys(amiMix).some(function (k) { return amiMix[k] > 0; })) amiMix.ami60 = proposed;

    // D — Prefer CHAS-derived LIHTC-eligible renter HH from the result; only
    // fall back to ACS total renter_hh when CHAS context is missing.
    var simDen = projectCaptureDenominator(result);
    var penPool = simDen && simDen.penetrationValue;
    if (!simDen) {
      simEl.innerHTML = '<div id="pmaProposedCaptureRate" data-methodology-key="project-capture" data-methodology-placement="after" class="pma-empty">' + _denominatorLine(null) + '</div>';
      explainCapture(result, null, null, 'no renter-household count is available for this PMA');
      simEl.dataset.denominator = '';
      return;
    }
    // The CHFA count depends on the tiers and the bedroom sizes: recount for
    // this mix. With the default all-60%, 1-3BR mix this is the headline
    // count, so every card still divides by one number.
    var bedrooms = _offeredBedrooms();
    if (!bedrooms.length) {
      simEl.innerHTML = '<div id="pmaProposedCaptureRate" data-methodology-key="project-capture" data-methodology-placement="after" class="pma-empty">' +
        'Tick at least one bedroom size to count the renters this project would serve.</div>';
      explainCapture(result, null, null, 'no bedroom size is ticked');
      simEl.dataset.denominator = '';
      return;
    }
    var defaultBr = _isDefaultBedrooms(bedrooms);
    if (simDen.source === 'chfa_qualified' && simDen.tracts) {
      var mixTiers = Object.keys(amiMix).filter(function (k) { return amiMix[k] > 0; })
        .map(function (k) { return parseInt(k.slice(3), 10); });
      var sameTiers = mixTiers.length === (simDen.tiers || []).length &&
        mixTiers.every(function (t) { return simDen.tiers.indexOf(t) !== -1; });
      if (mixTiers.length && (!sameTiers || !defaultBr)) {
        var recount = _chfaQualifiedRenters(simDen.tracts, mixTiers, bedrooms);
        if (recount.source === 'chfa_qualified') {
          var brText = defaultBr ? '' : ' ' + _bedroomLabel(bedrooms);
          simDen = Object.assign({}, simDen, {
            value: recount.value, tiers: mixTiers, byTier: recount.byTier, bedrooms: bedrooms,
            label: 'renter households that qualify for' + brText + ' units at ' + mixTiers.join('/') + '% AMI (CHFA market-study rules; HUD CHAS + ACS PUMS)',
            short: 'Renter HH qualified for ' + mixTiers.join('/') + '% AMI' + brText + ' units (CHFA rules)'
          });
        }
      }
    }
    // The counting choices behind this number, and the older bedroom rule.
    var counted = null;
    if (simDen.source === 'chfa_qualified' && simDen.tracts) {
      var detTiers = simDen.tiers || [60];
      var detail = _chfaQualifiedRenters(simDen.tracts, detTiers, bedrooms);
      var older = _chfaQualifiedRenters(simDen.tracts, detTiers, bedrooms, 'smallest');
      counted = function (units) { return _demandCountedHtml(detail, older, units); };
    }
    // Penetration is a whole-market check: existing tax-credit units have no
    // bedroom split, so its 20-80% pool stays at 1-3BR whatever the project
    // offers, and the line says so when the sizes were applied to capture.
    var penScope = (!defaultBr && simDen.bedrooms)
      ? ' (whole market, 1\u20133BR: existing units are not split by bedroom size)'
      : '';
    // The CHAS and ACS fallbacks carry no household sizes to filter.
    var brNote = (!defaultBr && !simDen.bedrooms)
      ? '<p class="pma-sim-note" style="font-size:var(--tiny);color:var(--muted);margin:0.4rem 0 0">Bedroom sizes are not applied: this count has no household sizes, so it counts renters of every size.</p>'
      : '';
    if (simDen.source === 'chfa_qualified' && !(simDen.value > 0)) {
      // A real count of zero: no renter here qualifies for this mix.
      simEl.innerHTML = '<div id="pmaProposedCaptureRate" data-methodology-key="project-capture" data-methodology-placement="after" class="pma-empty">' +
        _noQualifiedLine(simDen.tiers) + '</div>';
      explainCapture(result, null, null, 'no renter households qualify for this AMI mix');
      simEl.dataset.denominator = '0';
      return;
    }
    // CHFA's table counts tax-credit units only, not HUD, USDA or PBV units.
    var sim = simulateCapture(simDen.value, proposed, amiMix, result && result.lihtcUnits, penPool);
    simEl.dataset.denominator = String(simDen.value);
    simEl.innerHTML =
      '<div class="pma-stat-grid">' +
        '<div class="pma-stat"><div class="pma-stat-value">' + sim.proposedUnits + '</div><div class="pma-stat-label">Proposed units</div></div>' +
        '<div class="pma-stat"><div id="pmaProposedCaptureRate" data-methodology-key="project-capture" data-methodology-placement="after" class="pma-stat-value">' + sim.captureRate + '%</div><div class="pma-stat-label">' + MEASURE_NAMES.capture + ' rate: ' +
          sim.proposedUnits.toLocaleString() + ' proposed units of ' + simDen.value.toLocaleString() + ' renter HH that qualify for them</div></div>' +
        '<div class="pma-stat"><div class="pma-stat-value" style="color:' +
          (sim.risk === 'High' ? 'var(--bad)' : sim.risk === 'Moderate' ? 'var(--warn)' : sim.risk ? 'var(--good)' : 'var(--text-muted)') + '">' +
          sim.riskLabel + '</div><div class="pma-stat-label">' +
          (sim.penetrationRate == null
            ? 'No renter households here qualify at 20\u201380% AMI' + penScope + ', so there is no tax-credit penetration to check'
            : 'Tax-credit units (existing, incl. funded not yet open) + proposed: ' + sim.penetrationRate + '% of ' +
              (penPool ? penPool.toLocaleString() + ' renter HH qualified at 20\u201380% AMI' + penScope : 'the same renters')) + '</div></div>' +
        '<div class="pma-stat"><div class="pma-stat-value">' + simDen.value.toLocaleString() + '</div><div class="pma-stat-label">' + simDen.short + ' \u2014 the denominator</div></div>' +
      '</div>' + _tierCaptureLine(simDen, amiMix) + brNote + (counted ? counted(sim.proposedUnits) : '') +
      '<p class="pma-sim-note" style="font-size:var(--tiny);color:var(--muted);margin:0.4rem 0 0">' +
        'CHFA does not accept a project that needs more than 85% of the households that qualify without more data to support demand, and its demand table counts existing, planned and proposed tax-credit units against households at the project\'s own AMI levels ' +
        '(<a href="https://www.chfainfo.com/getContentAsset/fc0028b4-7a54-457d-9a68-050da03ffb89/141d77fc-2e06-49eb-b14c-2ff58f5ce730/2027-2028-QAP.pdf?language=en-US" target="_blank" rel="noopener noreferrer">2027–28 QAP</a>, pp. 9 and 85). ' +
        'Existing units here are not split by AMI tier, so both ratios are shown and either one over 85% is over. A whole-market screen, not CHFA\'s finding.</p>';
    explainCapture(result, sim, simDen, null);
  }

  function _pct(n) { return Math.round(n * 100) + '%'; }
  // "How demand is counted": the three counting choices behind the capture
  // rate, in plain words, with the older bedroom rule as a comparison.
  function _demandCountedHtml(cur, older, proposed) {
    if (!cur || cur.source !== 'chfa_qualified' || !cur.assumptions) return '';
    var a = cur.assumptions;
    var items = [];
    var rs = a.renterScale;
    if (rs && rs.tractsScaled) {
      items.push('<strong>Renters:</strong> HUD CHAS 2018–22 income groups for each tract, scaled to the ' +
        rs.acsRenters.toLocaleString() + ' renter households in the newer ACS 2020–24 count (CHAS alone: ' +
        rs.chasRenters.toLocaleString() + ').' +
        (rs.tractsNotScaled ? ' ' + rs.tractsNotScaled + ' tract' + (rs.tractsNotScaled === 1 ? ' has' : 's have') +
          ' no usable ACS renter count and ' + (rs.tractsNotScaled === 1 ? 'stays' : 'stay') + ' at the CHAS count.' : ''));
    } else {
      items.push('<strong>Renters:</strong> HUD CHAS 2018–22 income groups for each tract. No ACS 2020–24 renter count loaded, so they are not updated.');
    }
    var sizeShare = function (sh) {
      return sh ? [0, 1, 2, 3, 4, 5].map(function (k) { return _pct(sh[k]); }).join(' / ') : '';
    };
    if (a.sizeMatched) {
      items.push('<strong>Household size:</strong> renter households here are ' + sizeShare(a.areaSizeShares) +
        ' with 1 / 2 / 3 / 4 / 5 / 6+ people (ACS 2020\u201324, table B25009, ' + a.sizeTracts + ' tract' + (a.sizeTracts === 1 ? '' : 's') +
        '; average ' + a.areaRenterSize.toFixed(2) + '). The Census sample for the wider region is ' + sizeShare(a.pumsSizeShares) +
        ', so its sizes are reweighted to match this area.');
    } else if (a.areaSizeShares) {
      items.push('<strong>Household size:</strong> the wider region\'s Census sample could not be matched to this area\'s published sizes (' +
        sizeShare(a.areaSizeShares) + '), so it is used as it is.');
    } else {
      items.push('<strong>Household size:</strong> no published renter household sizes for these tracts, so the wider region\'s Census sample is used as it is.');
    }
    if (typeof a.studentsRemoved === 'number' && Number.isFinite(a.studentsRemoved)) {
      items.push('<strong>Students:</strong> ' + (a.studentsRemoved > 0 ? a.studentsRemoved.toLocaleString() + ' households' : 'No households') +
        ' in which everyone attends college ' + (a.studentsRemoved === 1 ? 'is' : 'are') + ' left out, because tax credit homes generally cannot go to all-student households. ' +
        'The Census does not say who studies full time or who meets an exception, so this may remove a few too many (ACS PUMS 2020\u201324).');
    }
    var off = cur.bedrooms || [];
    var split = a.rule === 'shared' && off.indexOf('1br') !== -1 && off.indexOf('2br') !== -1;
    var st = a.statewideSplit;
    var two;
    if (split) {
      var sh = a.twoPersonSmallShare;
      var lw = a.localWeight || 0;
      two = '2 people: ' + (sh != null ? _pct(sh) + ' to a 1BR, ' + _pct(1 - sh) + ' to a 2BR' : 'shared between a 1BR and a 2BR') +
        '. That is how two-person renters at 20\u201360% AMI live in this area\'s Census region (ACS PUMS 2020\u201324, ' +
        (a.localCases || 0).toLocaleString() + ' sample households)' +
        (st && lw < 1 ? ', blended ' + _pct(lw) + ' local and ' + _pct(1 - lw) + ' statewide (' + _pct(st.share) +
          ' to a 1BR, ' + st.cases.toLocaleString() + ' households) because a small sample is noisy' : '') + '.';
    }
    // Built from the same assignment the count used, for the sizes offered.
    var fit = a.fit || [];
    var fitParts = [], left = [];
    var who = ['1 person', '2 people', '3 people', '4 people', '5 people', '6 or more people'];
    for (var n = 0; n < 6; n++) {
      var f = fit[n];
      if (!f) { left.push(n); continue; }
      if (n === 1 && split) { fitParts.push(two); continue; }
      var label = _bedroomLabel(f);
      var last = fitParts.length && fitParts[fitParts.length - 1];
      if (last && last.label === label && last.to === n - 1) { last.to = n; continue; }
      fitParts.push({ from: n, to: n, label: label });
    }
    var fitText = fitParts.map(function (p) {
      if (typeof p === 'string') return p;
      var w = p.from === p.to ? who[p.from] : (p.from + 1) + '\u2013' + (p.to + 1) + ' people';
      return w + ': ' + p.label + '.';
    }).join(' ');
    var leftText = left.length ? ' Not counted, because no offered size fits them: ' + left.map(function (n) { return who[n]; }).join(', ') + '.' : '';
    items.push('<strong>Bedroom fit:</strong> ' + fitText + leftText + ' Each household goes to the smallest offered size it fits. CHFA\'s size limits apply (studio 1, 1BR 1\u20132, 2BR 2\u20133, 3BR 3\u20135).');
    var brs = Object.keys(cur.byBedroom || {}).filter(function (b) { return off.indexOf(b) !== -1; }).sort();
    if (brs.length) {
      items.push('<strong>Qualified renters by bedroom:</strong> ' + brs.map(function (b) {
        return _bedroomLabel([b]) + ' ' + (cur.byBedroom[b] || 0).toLocaleString();
      }).join(' · ') + ' (rounded; a two-person household can count partly toward each).');
    }
    if (split && older && older.source === 'chfa_qualified' && older.value != null) {
      var oldRate = older.value > 0 ? (Math.round(proposed / older.value * 1000) / 10) + '%' : 'none';
      items.push('<strong>Older rule, for comparison:</strong> if every two-person household took a 1BR (the smallest home that fits), ' +
        older.value.toLocaleString() + ' renter households would qualify and capture would be ' + oldRate + '.');
    }
    items.push('<strong>Compared with CHFA\'s guide:</strong> CHFA sets the 40% rent test, the most people each bedroom size may hold, and counts renters ' +
      '\u201cas of the current date\u201d (<a href="https://www.chfainfo.com/getContentAsset/fc0028b4-7a54-457d-9a68-050da03ffb89/141d77fc-2e06-49eb-b14c-2ff58f5ce730/2027-2028-QAP.pdf?language=en-US" target="_blank" rel="noopener noreferrer">2027\u201328 QAP</a>, Appendix A section 7, p. 83). ' +
      'Updating CHAS to the newer ACS count follows that. CHFA does not say which size a two-person household rents, how to set household sizes, or how to treat students: ' +
      'those are our choices from Census data, so the older rule is shown beside them.');
    return '<details class="pma-demand-counted" style="margin:.5rem 0 0;font-size:var(--tiny);color:var(--muted)">' +
      '<summary style="cursor:pointer;min-height:44px;display:flex;align-items:center;font-weight:600;color:var(--text)">How demand is counted</summary>' +
      '<ul style="margin:.25rem 0 .25rem 1.1rem;padding:0;line-height:1.5">' + items.map(function (t) { return '<li>' + t + '</li>'; }).join('') + '</ul>' +
      '<p style="margin:.25rem 0 0;font-size:var(--tiny);color:var(--muted)">Sources: <a href="https://www.census.gov/programs-surveys/acs/microdata.html" target="_blank" rel="noopener noreferrer">ACS PUMS 2020–24</a> (bedrooms, sizes, incomes), ' +
      '<a href="https://www.huduser.gov/portal/datasets/cp.html" target="_blank" rel="noopener noreferrer">HUD CHAS 2018–22</a> (income groups), ' +
      'ACS 2020–24 5-year tables B25003 and B25009 (renter households, households by size). Counted 8 Nov 2026.</p>' +
      '</details>';
  }

  /* ── Peer Benchmarking render ────────────────────────────────────── */
  function renderBenchmark(result) {
    var el2 = el('pmaBenchmarkResult');
    if (!el2) return;
    var ENH = window.PMAEnhancements;
    if (!ENH) { el2.innerHTML = '<div class="pma-empty">Enhancement module not loaded.</div>'; return; }

    var refProjects = referenceProjects && referenceProjects.projects ? referenceProjects.projects : [];
    var overall = Number.isFinite(result.overall) ? result.overall : null;
    var bench = ENH.benchmarkVsReference(overall, result, refProjects);
    lastBenchmark = bench;

    if (!bench.available) {
      el2.innerHTML = '<div class="pma-empty">' + (bench.reason || 'Reference data unavailable.') + '</div>';
      return;
    }

    var tier = bench.tier;
    function escHtml(v) {
      return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
        return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c];
      });
    }
    var rows = bench.comparable.slice(0, 3).map(function (p) {
      return '<tr>' +
        '<td style="padding:0.25rem 0.4rem">' + escHtml(p.name || '—') +
          '<div style="color:var(--faint)">' + escHtml([p.city, p.market_type].filter(Boolean).join(' · ') || '—') + '</div></td>' +
        '<td style="padding:0.25rem 0.4rem;text-align:center">' + escHtml(p.year_alloc != null ? String(p.year_alloc) : '—') + '</td>' +
        '<td style="padding:0.25rem 0.4rem;text-align:center;font-weight:600">' + p.pma_score + '</td>' +
        '</tr>';
    }).join('');

    el2.innerHTML =
      '<div class="pma-benchmark-header">' +
        '<div class="pma-benchmark-percentile" style="color:' + tier.color + '">' + bench.percentile + '<sup>th</sup></div>' +
        '<div class="pma-benchmark-label">' +
          '<div style="font-weight:700;font-size:var(--small)">' + tier.label + ' of ' + bench.referenceCount + ' CHFA reference properties (awarded 2015–2025)</div>' +
          '<div style="font-size:var(--tiny);color:var(--faint)">Each scored by this page today at the same ' + escHtml(bench.buffer || '') + '-mile buffer. Median: ' + bench.median + ' | Mean: ' + bench.mean + ' | Range: ' + bench.min + '–' + bench.max + '</div>' +
        '</div>' +
      '</div>' +
      (rows ? '<table class="pma-bench-table" style="width:100%;border-collapse:collapse;font-size:var(--tiny);margin-top:0.6rem">' +
        '<thead><tr>' +
          '<th style="text-align:left;padding:0.2rem 0.4rem;color:var(--faint);font-weight:600">Property (city · CHFA area)</th>' +
          '<th style="text-align:center;padding:0.2rem 0.4rem;color:var(--faint);font-weight:600">Awarded</th>' +
          '<th style="text-align:center;padding:0.2rem 0.4rem;color:var(--faint);font-weight:600">Score today</th>' +
        '</tr></thead><tbody>' + rows + '</tbody></table>' +
        '<p style="font-size:var(--tiny);color:var(--faint);margin-top:0.4rem">CHFA reference properties with similar scores: within ±10 points at the same buffer. They are not matched on deal type, unit mix or location.</p>' : '') +
      notFundedHtml(result.bufferMiles, refProjects, escHtml);
  }

  // Funded against not funded in the same years: a high rank among winners only means something
  // if losers score lower. Says so in words, at the site's own buffer.
  function notFundedHtml(buffer, refProjects, escHtml) {
    var ENH = window.PMAEnhancements;
    var pts = unfundedApplications && unfundedApplications.points;
    if (!ENH || !ENH.fundedVsNotFunded || !pts) return '';
    var all = ENH.fundedVsNotFunded(buffer, refProjects, pts, null);
    if (!all) return '';
    var nine = ENH.fundedVsNotFunded(buffer, refProjects, pts, '9%');
    var m = unfundedApplications.meta || {};
    var yrs = all.years[0] + '–' + all.years[1];
    return '<p class="pma-bench-contrast" style="font-size:var(--tiny);margin-top:0.5rem">' +
      '<strong>Against applications CHFA did not fund (' + yrs + '):</strong> at this buffer the ' + all.notFunded +
      ' not funded have a median score of ' + all.notFundedMedian + ', against ' + all.fundedMedian + ' for the ' + all.funded +
      ' funded in the same years, so our score ' + escHtml(all.verdict) + ' (a funded property outscores a not-funded one ' +
      Math.round(all.separation * 100) + '% of the time; 50% is a coin toss).' +
      (nine ? ' For 9% deals alone: ' + nine.notFundedMedian + ' not funded against ' + nine.fundedMedian + ' funded, ' + Math.round(nine.separation * 100) + '%.' : '') +
      ' Read the rank above as where the site sits among past winners, not as its chance of an award.' +
      '<span style="display:block;color:var(--faint)">Not funded: CHFA Applicant Reports, each property once at its latest application, and only if it never applied again or won later; ' +
      (m.mapped != null ? m.mapped + ' of ' + m.applications + ' mapped by the Census geocoder' : 'mapped by the Census geocoder') +
      '. A funded property\'s own homes count in its area\'s existing supply; a not-funded one\'s were not built with these credits.</span></p>';
  }

  /* ── Competitive Pipeline render ─────────────────────────────────── */
  function renderPipeline(result) {
    var el2 = el('pmaPipelineResult');
    if (!el2) return;
    var ENH = window.PMAEnhancements;
    if (!ENH) { el2.innerHTML = '<div class="pma-empty">Enhancement module not loaded.</div>'; return; }

    var pipeline = ENH.analyzeCompetitivePipeline(lihtcFeatures || [], result.lat, result.lon, result.bufferMiles);
    lastPipeline = pipeline;

    if (!pipeline.available) {
      el2.innerHTML = '<div class="pma-empty">No LIHTC features available.</div>';
      return;
    }

    var stages = ENH.PIPELINE_STAGES;
    var satClass = pipeline.saturation ? ' pma-flag-warn' : ' pma-flag-ok';
    var rows = pipeline.projects.slice(0, 5).map(function (p) {
      return '<tr>' +
        '<td style="padding:0.2rem 0.4rem">' + p.name + '</td>' +
        '<td style="padding:0.2rem 0.4rem;text-align:center">' + p.dist + ' mi</td>' +
        '<td style="padding:0.2rem 0.4rem;text-align:center">' + p.units + '</td>' +
        '<td style="padding:0.2rem 0.4rem;text-align:center;color:var(--faint)">' + (p.year || '—') + '</td>' +
        '<td style="padding:0.2rem 0.4rem;text-align:center;font-size:var(--tiny)" data-stage-basis="' + (p.stageBasis || '') + '">' + (p.stageLabel || p.stage) + '</td>' +
        '</tr>';
    }).join('');

    el2.innerHTML =
      '<div class="pma-stat-grid" style="margin-bottom:0.6rem">' +
        '<div class="pma-stat"><div class="pma-stat-value">' + pipeline.total + '</div><div class="pma-stat-label">Total in buffer</div></div>' +
        '<div class="pma-stat"><div class="pma-stat-value">' + pipeline.active + '</div><div class="pma-stat-label">Not yet operating</div></div>' +
        '<div class="pma-stat"><div class="pma-stat-value">' + (pipeline.totalActiveUnits || 0).toLocaleString() + '</div><div class="pma-stat-label">Units not yet operating</div></div>' +
        '<div class="pma-stat"><div class="pma-stat-value">' + (pipeline.estimatedAbsorptionMonths || 0) + ' mo</div><div class="pma-stat-label">Est. absorption (heuristic: ' + pipeline.absorptionUnitsPerMonth + ' units/mo)</div></div>' +
      '</div>' +
      '<p class="pma-pipeline-basis" style="margin:0 0 0.5rem;font-size:var(--tiny);color:var(--muted)">' +
        'Stage comes from CHFA only where its status names the phase (\u201cPre-Compliance - Construction Phase\u201d). ' +
        '\u201cActive Compliance\u201d does not show a property has opened, so those projects and any without a status are estimated from the award year and marked \u201cest.\u201d' +
        (pipeline.activeStagesEstimated ? ' (' + pipeline.activeStagesEstimated + ' of the ' + pipeline.active + ' not yet operating here)' : '') +
        '; verify with local planning records. ' + pipeline.absorptionBasis + '.' +
      '</p>' +
      (pipeline.saturation ? '<div class="pma-flag pma-flag-warn" style="margin-bottom:0.5rem">⚠ Submarket saturation warning: ' + pipeline.active + ' active projects (threshold: ' + ENH.SATURATION_THRESHOLD + ')</div>' : '') +
      (rows ? '<table class="pma-bench-table" style="width:100%;border-collapse:collapse;font-size:var(--tiny)">' +
        '<thead><tr>' +
          '<th style="text-align:left;padding:0.2rem 0.4rem;color:var(--faint)">Project</th>' +
          '<th style="text-align:center;padding:0.2rem 0.4rem;color:var(--faint)">Dist</th>' +
          '<th style="text-align:center;padding:0.2rem 0.4rem;color:var(--faint)">Units</th>' +
          '<th style="text-align:center;padding:0.2rem 0.4rem;color:var(--faint)">Year</th>' +
          '<th style="text-align:center;padding:0.2rem 0.4rem;color:var(--faint)">Stage</th>' +
        '</tr></thead><tbody>' + rows + '</tbody></table>' : '');
  }

  /* ── Scenario Analysis render ─────────────────────────────────────── */
  function renderScenarios(result) {
    var el2 = el('pmaScenarioResult');
    if (!el2) return;
    var ENH = window.PMAEnhancements;
    if (!ENH) { el2.innerHTML = '<div class="pma-empty">Enhancement module not loaded.</div>'; return; }

    var proposed = parseInt(el('pmaProposedUnits') && el('pmaProposedUnits').value, 10) || 100;
    var scenDen = projectCaptureDenominator(result);
    if (scenDen && scenDen.source === 'chfa_qualified' && !(scenDen.value > 0)) {
      el2.dataset.denominator = '0';
      lastScenarios = [];
      el2.innerHTML = '<div class="pma-empty">' + _noQualifiedLine(scenDen.tiers) + '</div>';
      return;
    }
    var scenarioList = [{ label: 'No proposed project (the PMA score above)', proposedUnits: 0, amiMix: { ami60: 0 }, noProject: true }]
      .concat(ENH.defaultScenarios(proposed));
    var scenarios = scenDen ? ENH.generateScenarios(
      result.acs,
      result.affordableUnitsKnown,
      scenarioList,
      scenDen.value,
      _scenarioScorer,
      scenDen.penetrationValue,
      result.lihtcUnits
    ) : [];
    el2.dataset.denominator = scenDen ? String(scenDen.value) : '';
    lastScenarios = scenarios;

    if (!scenarios || !scenarios.length) {
      el2.innerHTML = '<div class="pma-empty">' + (scenDen ? 'Could not generate scenarios.' : _denominatorLine(null)) + '</div>';
      return;
    }

    var rows = scenarios.map(function (s) {
      var tier = scoreTier(s.overall);
      return '<tr data-units="' + s.proposedUnits + '" data-score="' + s.overall + '">' +
        '<td style="padding:0.25rem 0.5rem">' + s.label + '</td>' +
        '<td style="padding:0.25rem 0.5rem;text-align:center;font-weight:700;color:' + tier.color + '">' + s.overall + '</td>' +
        (s.proposedUnits > 0
          ? '<td style="padding:0.25rem 0.5rem;text-align:center">' + s.captureRate + '%</td>' +
            '<td style="padding:0.25rem 0.5rem;text-align:center;color:' + (s.risk === 'High' ? 'var(--bad)' : s.risk === 'Moderate' ? 'var(--warn)' : s.risk ? 'var(--good)' : 'var(--text-muted)') + '">' + (s.riskLabel || s.risk) + '</td>'
          : '<td style="padding:0.25rem 0.5rem;text-align:center">\u2014</td><td style="padding:0.25rem 0.5rem;text-align:center">\u2014</td>') +
        '</tr>';
    }).join('');

    el2.innerHTML =
      '<table class="pma-bench-table" style="width:100%;border-collapse:collapse;font-size:var(--tiny)">' +
        '<thead><tr>' +
          '<th style="text-align:left;padding:0.2rem 0.5rem;color:var(--faint)">Scenario</th>' +
          '<th style="text-align:center;padding:0.2rem 0.5rem;color:var(--faint)">PMA Score</th>' +
          '<th style="text-align:center;padding:0.2rem 0.5rem;color:var(--faint)">' + MEASURE_NAMES.capture + ' rate</th>' +
          '<th style="text-align:center;padding:0.2rem 0.5rem;color:var(--faint)">85% check (CHFA 2027-28 QAP)</th>' +
        '</tr></thead><tbody>' + rows + '</tbody></table>' +
      '<p class="pma-capture-denominator" style="margin:.35rem 0 0;font-size:var(--tiny);color:var(--muted)">' + '<span data-methodology-key="project-capture">' + MEASURE_NAMES.capture + ' methodology</span>. Demand pool: ' + (scenDen ? scenDen.label : 'unavailable') + '. Not the ' + MEASURE_NAMES.penetration.toLowerCase() + ' above, which divides existing units.</p>';
  }

  /* ── Run analysis ───────────────────────────────────────────────── */
  // Look up nearest-amenity distances for the PMA Site Summary card, as flat
  // numbers (the renderer's fmtMi() expects a finite number), keeping the
  // full {name, distanceMiles, score} entries on _detail. Marked _pending until
  // neighborhood_access.json has loaded: getAccessScore() would otherwise
  // return blank defaults that read as "nothing nearby". The loader
  // refreshes lastResult's amenities when the file arrives, and marks them
  // _unavailable (with the reason) when it fails or holds no records.
  function siteAmenities(lat, lon) {
    var OA = window.OsmAmenities;
    if (!OA || typeof OA.getAccessScore !== 'function') {
      return { _unavailable: 'the amenity connector did not load.' };
    }
    if (amenityUnavailableReason) {
      return { _unavailable: amenityUnavailableReason };
    }
    if (typeof OA.isLoaded === 'function' && !OA.isLoaded()) {
      return { _pending: true };
    }
    var _access = OA.getAccessScore(lat, lon);
    if (!_access) return {};
    return {
      grocery:      _access.grocery     && _access.grocery.distanceMiles,
      healthcare:   _access.healthcare  && _access.healthcare.distanceMiles,
      schools:      _access.schools     && _access.schools.distanceMiles,
      parks:        _access.parks       && _access.parks.distanceMiles,
      transit:      _access.transit     && _access.transit.distanceMiles,
      hospitals:    _access.hospitals   && _access.hospitals.distanceMiles,
      childcare:    _access.childcare   && _access.childcare.distanceMiles,
      _detail: _access
    };
  }

  function runAnalysis(lat, lon, options) {
    contextRevision++;
    options = options || {};
    var analysisMethod = options.method || 'buffer';
    var selectedTractGeoids = Array.isArray(options.tractGeoids) ? options.tractGeoids : [];
    var selectedTractBoundary = analysisMethod === 'tract' ? options.tractBoundary : null;
    // Show chart loading overlay (uses PMAUIController helpers when available)
    var _uic = window.PMAUIController;
    if (_uic && _uic.showChartLoading) _uic.showChartLoading('pmaRadarChart');

    // ── Recover from global cache if module-level variables are stale ──
    // This fixes the "No ACS data" error on the second (and subsequent) map
    // clicks where the reference could become stale between analysis runs.
    var _cache = window.PMADataCache;
    if (_cache) {
      if ((!tractCentroids || !(tractCentroids.tracts || tractCentroids).length) &&
          _cache.has('tractCentroids')) {
        tractCentroids = _cache.get('tractCentroids');
      }
      if ((!acsMetrics || !(acsMetrics.tracts || []).length) &&
          _cache.has('acsMetrics')) {
        acsMetrics = _cache.get('acsMetrics');
      }
      if (!tractGeometryDisabledForTest &&
          (!tractGeometryIndex || !Object.keys(tractGeometryIndex).length) &&
          _cache.has('pmaTractGeometryIndex')) {
        tractGeometryIndex = _cache.get('pmaTractGeometryIndex');
      }
    }

    // Guard: data files missing or empty — give a specific actionable message
    var centroidList = tractCentroids && (tractCentroids.tracts || tractCentroids);
    if (!centroidList || centroidList.length === 0) {
      showEmpty('pmaScoreWrap',
        'ACS data isn\'t available: tract centroid file is missing or empty. ' +
        'Please try again later; the next scheduled data build restores it.');
      return;
    }
    if (!acsMetrics || !(acsMetrics.tracts || []).length) {
      showEmpty('pmaScoreWrap',
        'ACS data isn\'t available: ACS tract metrics file is missing or empty. ' +
        'Please try again later; the next scheduled data build restores it.');
      return;
    }

    var acsIdx = buildAcsIndex(acsMetrics && acsMetrics.tracts);
    var bufTracts = analysisMethod === 'tract'
      ? tractsByGeoids(selectedTractGeoids)
      : tractsInBuffer(lat, lon, bufferMiles);
    if (analysisMethod === 'tract') {
      var customBlock = customPmaBlockReason(lat, lon, selectedTractGeoids, selectedTractBoundary, bufTracts, acsIdx);
      if (customBlock) { blockCustomPma(customBlock); return; }
    }
    var barrierAwareContext = null;
    function applyBarrierAware(tracts) {
      var BA = window.PMABarrierAware;
      if (!BA || !BA.isEnabled || !BA.isEnabled() || typeof BA.applyToTracts !== 'function') {
        barrierAwareContext = BA && BA.getState ? BA.getState() : {
          enabled: false,
          available: false,
          mode_label: 'Barrier-aware downweight off'
        };
        return tracts;
      }
      var applied = BA.applyToTracts(tracts, {
        site: { lat: lat, lon: lon },
        displayGeometry: tractDisplayGeometryData,
        barrierData: barrierAwareInputs && barrierAwareInputs.barrierData,
        fixture: barrierAwareInputs && barrierAwareInputs.fixture
      });
      barrierAwareContext = applied && applied.state ? applied.state : (BA.getState ? BA.getState() : null);
      return applied && applied.tracts ? applied.tracts : tracts;
    }
    bufTracts = applyBarrierAware(bufTracts);
    var commuteShapedContext = _commuteShapedOffState();
    if (_isCommuteShapedRequested()) {
      if (!window.PMACommuteShaped) {
        _setCommuteShapedWarning('Loading commute-shaped PMA data…');
        _loadCommuteShapedModule().then(function (mod) {
          return mod && typeof mod.loadInputs === 'function' ? mod.loadInputs() : null;
        }).then(function () {
          runAnalysis(lat, lon, options);
        }).catch(function (err) {
          _blockCommuteShaped((err && err.message) || 'Commute-shaped PMA module unavailable');
          runAnalysis(lat, lon, options);
        });
        return;
      }
      var CS = window.PMACommuteShaped;
      var csState = CS && CS.getState ? CS.getState() : null;
      if (CS && typeof CS.loadInputs === 'function' && (!csState || (!csState.available && !csState.blocked))) {
        _setCommuteShapedWarning('Loading commute-shaped PMA data…');
        CS.loadInputs().then(function () {
          runAnalysis(lat, lon, options);
        }).catch(function (err) {
          _blockCommuteShaped((err && err.message) || 'Commute-shaped PMA data unavailable');
          runAnalysis(lat, lon, options);
        });
        return;
      }
      if (CS && typeof CS.applyToTracts === 'function') {
        var shaped = CS.applyToTracts(bufTracts, {
          site: { lat: lat, lon: lon }
        });
        commuteShapedContext = shaped && shaped.state ? shaped.state : (CS.getState ? CS.getState() : _commuteShapedOffState());
        if (commuteShapedContext && commuteShapedContext.enabled && shaped && Array.isArray(shaped.tracts)) {
          bufTracts = shaped.tracts;
          _setCommuteShapedWarning('');
        } else if (commuteShapedContext && commuteShapedContext.blocked) {
          _blockCommuteShaped(commuteShapedContext.warning);
        }
      }
    } else {
      _setCommuteShapedWarning('');
    }
    var acs = aggregateAcs(bufTracts, acsIdx);

    // If no ACS matches (or no centroids found) try expanding to larger radii.
    var effectiveBuffer = bufferMiles;
    if (!acs && analysisMethod !== 'tract') {
      var fallbackSizes = BUFFER_OPTIONS.filter(function (s) { return s > bufferMiles; });
      for (var fi = 0; fi < fallbackSizes.length; fi++) {
        var fallbackMiles = fallbackSizes[fi];
        var fallbackTracts = tractsInBuffer(lat, lon, fallbackMiles);
        fallbackTracts = applyBarrierAware(fallbackTracts);
        if (_isCommuteShapedRequested() && window.PMACommuteShaped && typeof window.PMACommuteShaped.applyToTracts === 'function') {
          var fallbackShaped = window.PMACommuteShaped.applyToTracts(fallbackTracts, {
            site: { lat: lat, lon: lon }
          });
          if (fallbackShaped && fallbackShaped.state) commuteShapedContext = fallbackShaped.state;
          if (commuteShapedContext && commuteShapedContext.enabled && Array.isArray(fallbackShaped.tracts)) {
            fallbackTracts = fallbackShaped.tracts;
          }
        }
        var fallbackAcs = aggregateAcs(fallbackTracts, acsIdx);
        if (fallbackAcs) {
          acs = fallbackAcs;
          bufTracts = fallbackTracts;
          effectiveBuffer = fallbackMiles;
          console.warn('[market-analysis] ACS data not found at ' + bufferMiles + 'mi; expanded to ' + fallbackMiles + 'mi');
          break;
        }
      }
    }

    if (!acs) {
      console.warn('[market-analysis] ACS data not found at any buffer radius (checked: ' +
        [bufferMiles].concat(BUFFER_OPTIONS.filter(function (s) { return s > bufferMiles; })).join(', ') + ' mi)');
      showEmpty('pmaScoreWrap',
        analysisMethod === 'tract'
          ? 'No ACS tract data found for the selected census tracts. Add a different tract or refresh market data coverage.'
          : 'No ACS tract data found within ' +
            (BUFFER_OPTIONS[BUFFER_OPTIONS.length - 1] || bufferMiles) + ' miles. ' +
            'Try a different location, or run the "Generate Market Analysis Data" workflow to refresh coverage.');
      return;
    }

    var commuteShapedBoundary = commuteShapedContext && commuteShapedContext.enabled
      ? _boundaryForTracts(bufTracts)
      : null;
    var nearbyLihtc = (commuteShapedBoundary || selectedTractBoundary)
      ? lihtcInBoundary(commuteShapedBoundary || selectedTractBoundary)
      : lihtcInBuffer(lat, lon, effectiveBuffer);
    if (lihtcLoadError) {
      showEmpty('pmaScoreWrap',
        'LIHTC data is unavailable — PMA score cannot be computed. ' +
        'Please try again later; the next scheduled data build restores it.');
      return;
    }
    // F218 — Add non-LIHTC affordable inventory (HUD MF, USDA RD, PBV-local,
    // preservation candidates) to the supply count BEFORE PMA scoring math.
    // The Capture Rate KPI + Competitive Density dimension previously used
    // LIHTC-only units, which under-counted places like Silt (Silt Senior
    // Housing — 20 PBV-local units, no LIHTC) and inflated their PMA score.
    // F217 fixed the display panel; F218 fixes the scoring engine.
    //
    // The lookup is sync against a pre-warmed cache. AffordableHousingLayer.
    // loadProperties() is fired at module init below; by the time runAnalysis
    // runs (after user clicks "Run market analysis"), the props cache is
    // populated. Degrades gracefully: if cache empty, supply = LIHTC-only
    // and a methodology note flags the gap.
    //
    // The two parts stay separate on the result (lihtcCount vs
    // otherAssistedCount; affordableCount is their sum) so every surface can
    // label what it counts. Projects without a reported unit count are
    // counted and disclosed, not summed as 0 units. Units are affordable
    // units (LIHTC LI_UNITS, other-assisted assisted_units), and an
    // other-assisted record that is the same property as a LIHTC feature in
    // this PMA is dropped so the property is counted once — see
    // js/market-analysis-supply.js.
    var supplyBoundary = commuteShapedBoundary || selectedTractBoundary;
    var nearbyOtherAssisted = (_nonLihtcPropsCache || []).filter(function (p) {
      if (p.lat == null || p.lng == null) return false;
      return supplyBoundary
        ? pointInBoundary(+p.lng, +p.lat, supplyBoundary)
        : haversine(lat, lon, +p.lat, +p.lng) <= effectiveBuffer;
    });
    var supply = window.PMAAffordableSupply.summarizeAffordableSupply(nearbyLihtc, nearbyOtherAssisted);
    // F222 — Cache race fix. Track last run's params so the cache-ready
    // event can re-fire runAnalysis with the same coords once props.json
    // arrives. Show a transient "loading inventory…" pill so the user
    // knows they're seeing partial results.
    var _affordableCacheStale = !_nonLihtcPropsReady;
    if (_affordableCacheStale) {
      _lastRunParams = { lat: lat, lon: lon, options: options };
      var notice = document.createElement('div');
      notice.id = 'pma-affordable-loading-notice';
      notice.style.cssText = 'background:var(--warn-dim);border:1px solid var(--warn);color:var(--warn);' +
        'padding:6px 12px;border-radius:6px;margin:.5rem 0;font-size:.82rem;';
      notice.textContent = '⟳ Loading non-LIHTC affordable inventory (HUD MF / USDA RD / PBV / preservation) — score will refresh automatically.';
      var scoreWrap = document.getElementById('pmaScoreWrap');
      if (scoreWrap && !document.getElementById('pma-affordable-loading-notice')) {
        scoreWrap.parentNode.insertBefore(notice, scoreWrap);
      }
    } else {
      var oldNotice = document.getElementById('pma-affordable-loading-notice');
      if (oldNotice) oldNotice.remove();
    }
    var prop123Count = nearbyLihtc.filter(function (f) { return isInProp123Jurisdiction(f); }).length;
    // Derive dominant county FIPS from buffer tracts for county-specific AMI
    var _pmaCountyFips = null;
    if (bufTracts.length) {
      var _cfVotes = {};
      bufTracts.forEach(function (t) {
        var gid = t.geoid || t.GEOID || '';
        var cf = gid.substring(0, 5);
        if (cf.length === 5) { _cfVotes[cf] = (_cfVotes[cf] || 0) + 1; }
      });
      var _bestCf = null, _bestCfN = 0;
      Object.keys(_cfVotes).forEach(function (k) {
        if (_cfVotes[k] > _bestCfN) { _bestCfN = _cfVotes[k]; _bestCf = k; }
      });
      _pmaCountyFips = _bestCf;
    }
    var _pmaCountyAmi = _getCountyAmi(_pmaCountyFips);
    var affordableUnitsKnown = supply.affordableUnitsKnown;
    var pma          = computePma(acs, affordableUnitsKnown, 0, lat, lon, bufTracts, _pmaCountyAmi, nearbyLihtc, acsIdx);
    // The scenario table scores each unit count with exactly these inputs,
    // so its no-project row is this score (audit F2). It used to call
    // computePma(acs, existing, units) with no site, tracts, AMI or CHAS
    // data, and read 58 beside a headline of 57.
    _scenarioScorer = function (units) {
      return computePma(acs, affordableUnitsKnown, units, lat, lon, bufTracts, _pmaCountyAmi, nearbyLihtc, acsIdx);
    };

    // Heuristic confidence score
    var CONF = window.PMAConfidence;
    var confidence = null;
    if (CONF) {
      var acsVintage = (acsMetrics && acsMetrics.meta && acsMetrics.meta.vintage) ||
                       (acsMetrics && acsMetrics.meta && acsMetrics.meta.year)    || 2022;
      var _effectiveBufferTracts = bufTracts.reduce(function (s, t) {
        return s + (typeof t._bufferShare === 'number' ? t._bufferShare : 1);
      }, 0);
      confidence = CONF.compute({
        acsTracts:            (acsMetrics && acsMetrics.tracts) || [],
        lihtcCount:           (lihtcFeatures || []).length,
        centroidCount: ((tractCentroids && tractCentroids.tracts) || tractCentroids || []).length,
        bufferTracts:         bufTracts.length,
        effectiveBufferTracts: _effectiveBufferTracts,
        acsVintage:           acsVintage
      });
      lastConfidence = confidence;
      CONF.renderConfidenceBadge('pmaHeuristicConfidence', confidence);
    }

    // Enrich with DOLA county-level demographics if available.
    // DOLA provides more current population/housing estimates than ACS
    // (annual vs. 5-year rolling average).
    var dolaEnrichment = null;
    if (dolaData && dolaData.counties) {
      var pmaCountyFips = {};
      bufTracts.forEach(function (t) { pmaCountyFips[t.geoid.slice(0, 5)] = true; });
      var dolaCounties = {};
      var dolaTotalPop = 0, dolaTotalHU = 0, dolaTotalVacant = 0;
      Object.keys(pmaCountyFips).forEach(function (fips) {
        var cd = dolaData.counties[fips];
        if (cd && !cd._noData) {
          dolaCounties[fips] = cd;
          dolaTotalPop    += cd.population    || 0;
          dolaTotalHU     += cd.housingUnits  || 0;
          dolaTotalVacant += cd.vacantUnits   || 0;
        }
      });
      if (Object.keys(dolaCounties).length) {
        dolaEnrichment = {
          year: dolaData.meta.year,
          counties: dolaCounties,
          aggregated: {
            population:   dolaTotalPop,
            housingUnits: dolaTotalHU,
            vacantUnits:  dolaTotalVacant,
            vacancyRate:  dolaTotalHU > 0 ? Math.round((dolaTotalVacant / dolaTotalHU) * 10000) / 10000 : null
          },
          _source: 'DOLA State Demography Office'
        };
      }
    }

    // Nearest-amenity distances for the PMA Site Summary card.
    var _siteAmenities = siteAmenities(lat, lon);

    // K — Per-tract breakdown for the PMA Site Summary. Each tract's
    // _bufferShare is the tract-polygon ∩ buffer area share when the
    // lightweight PMA geometry artifact is available, with bbox fallback
    // for offline sessions. We surface those shares — plus per-tract
    // population, household, and (via LODES C000 if loaded) job counts —
    // as a tract-list table so the user can audit which tracts the buffer
    // actually clips.
    var lodesIdx = (window.LodesCommute && typeof window.LodesCommute.getTractJobs === 'function')
      ? window.LodesCommute : null;
    var bufferTotalPop = 0, bufferTotalHh = 0, bufferTotalJobs = 0;
    var bufferTractsDetail = bufTracts.map(function (t) {
      var m = acsIdx[t.geoid] || {};
      var share = (typeof t._bufferShare === 'number') ? t._bufferShare : 1;
      var pop = Math.round((m.pop || 0) * share);
      var hh  = Math.round((m.total_hh || 0) * share);
      var jobs = lodesIdx
        ? Math.round((lodesIdx.getTractJobs(t.geoid) || 0) * share)
        : null;
      bufferTotalPop  += pop;
      bufferTotalHh   += hh;
      if (jobs != null) bufferTotalJobs += jobs;
      return {
        geoid: t.geoid,
        countyName: t.county_name || (t.geoid.slice(2, 5) || ''),
        share: share,
        barrierBadge: t._barrierBadge || null,
        barrierAware: !!t._barrierAware,
        barrierBaseShare: typeof t._bufferShareBase === 'number' ? t._bufferShareBase : null,
        barrierMultiplier: typeof t._barrierMultiplier === 'number' ? t._barrierMultiplier : null,
        barrierCrossings: t._barrierCrossings || null,
        commuteShapedExtension: !!t._commuteShapedExtension,
        commuteShapedBadge: t._commuteShapeBadge || null,
        commuteFlowJobs: t._commuteFlowJobs || null,
        commuteOrientationShare: typeof t._commuteOrientationShare === 'number' ? t._commuteOrientationShare : null,
        commuteDriveMinutes: typeof t._commuteDriveMinutes === 'number' ? t._commuteDriveMinutes : null,
        bboxSource: t.bbox_source || (t.bbox ? 'unknown' : 'centroid'),
        pop: pop,
        households: hh,
        jobs: jobs,
        renterHh: Math.round((m.renter_hh || 0) * share),
        medianRent: m.median_gross_rent || null
      };
    }).sort(function (a, b) { return b.share - a.share; });

    lastResult = Object.assign({}, pma, {
      lat: lat, lon: lon, bufferMiles: effectiveBuffer,
      boundaryMethod: analysisMethod === 'tract' ? 'tract-picker' : 'buffer',
      tractGeoids: analysisMethod === 'tract' ? selectedTractGeoids.slice() : null,
      tractCount: bufTracts.length, acs: acs,
      lihtcCount: supply.lihtcCount, lihtcUnits: supply.lihtcUnits,
      otherAssistedCount: supply.otherAssistedCount, otherAssistedUnits: supply.otherAssistedUnits,
      affordableCount: supply.affordableCount, affordableUnits: supply.affordableUnits,
      affordableUnitsKnown: affordableUnitsKnown,
      affordableUnitsUnknownCount: supply.unitsUnknownCount,
      affordableUnitsUnavailableReason: supply.unitsUnavailableReason,
      affordableUnitsFallbackCount: supply.unitsFallbackCount,
      affordableUnitsFallbackReason: supply.unitsFallbackReason,
      affordableDuplicatesRemoved: supply.duplicatesRemoved,
      affordableDuplicatesReason: supply.duplicatesReason,
      acsVintageLabel: _acsVintageLabel(),
      prop123Count: prop123Count,
      confidence: confidence,
      dolaContext: dolaEnrichment,
      amenities: _siteAmenities,
      barrierAware: barrierAwareContext || (window.PMABarrierAware && window.PMABarrierAware.getState
        ? window.PMABarrierAware.getState()
        : { enabled: false, mode_label: 'Barrier-aware downweight off' }),
      commuteShapedPma: commuteShapedContext,
      _tractIds: bufTracts.map(function (t) { return t.geoid; }),
      // K — exposes the per-tract clip percentages for the breakdown card.
      bufferTractsDetail: bufferTractsDetail,
      bufferTotals: {
        pop:        bufferTotalPop,
        households: bufferTotalHh,
        jobs:       lodesIdx ? bufferTotalJobs : null
      }
    });
    if (window.PMACommuteContext && typeof window.PMACommuteContext.attachResult === 'function') {
      window.PMACommuteContext.attachResult(lastResult);
    }

    setResultPending(false);
    renderScore(lastResult);
    // Hide chart loading overlay after rendering
    var _uic2 = window.PMAUIController;
    if (_uic2 && _uic2.hideChartLoading) _uic2.hideChartLoading('pmaRadarChart');
    setText('pmaRunBtn', 'Re-run Analysis');

    // Make the Explain Score button visible and functional in buffer mode.
    // pma-ui-controller.js _initExplainScore will pick up lastResult via PMAEngine.
    var explainBtn = document.getElementById('pmaExplainScoreBtn');
    if (explainBtn) { explainBtn.hidden = false; }

    // Render PMA boundary polygon (buffer mode) and SMA ring if toggled.
    (function () {
      var delineation = window.PMADelineation;
      if (!delineation) return;
      delineation.renderPmaLayer(map, lat, lon, effectiveBuffer, bufTracts);
      var smaCheck = document.getElementById('pmaSmaToggle');
      if (smaCheck && smaCheck.checked) {
        delineation.renderSmaLayer(map, lat, lon, true);
      }
      // Update parcel/zoning layer if already visible
      var parcelCheck = document.getElementById('pmaParcelZoningToggle');
      if (parcelCheck && parcelCheck.checked && window.PMAParcelZoning) {
        window.PMAParcelZoning.renderParcelZoningLayer(map, lat, lon, effectiveBuffer);
      }
      var commuteContextCheck = document.getElementById('pmaCommuteContextToggle');
      if (commuteContextCheck && commuteContextCheck.checked && window.PMACommuteContext) {
        window.PMACommuteContext.render(map, lastResult).then(function (data) {
          if (data && data.blocked) {
            commuteContextCheck.checked = false;
            _showLayerToast('⚠ ' + data.warning, true);
          }
        });
      } else if (window.PMACommuteContext && commuteContextCheck && !commuteContextCheck.checked) {
        window.PMACommuteContext.clear(map);
      }
    }());

    // ── Trigger concept recommendation for buffer mode ───────────────
    (function () {
      var predictor = window.LIHTCDealPredictor;
      var bridge    = window.HNAMarketBridge;
      var card      = document.getElementById('lihtcConceptCard');
      if (!predictor || !card) return;

      var proposedUnits = parseInt((document.getElementById('pmaProposedUnits') || {}).value || '60', 10) || 60;
      var dealInputs = {
        pmaScore:           pma.pma_score || null,
        proposedUnits:      proposedUnits,
        // The county the market area mostly sits in, so the concept's mix
        // check can read local need and rent limits. Without it the card
        // said "No county is selected" on every run.
        countyFips:         _dominantCountyFromResult(lastResult),
        competitiveSetSize: supply.affordableCount,
        marketVacancy:      acs.vacancy_rate || null,
        // LIHTC recency — allows predictor to flag saturation (many recent
        // allocations = CHFA geo-distribution pressure) vs. gap (dormant
        // market = opportunity) separately from raw count.
        mostRecentLihtcYear: pma.lihtcRecency && pma.lihtcRecency.mostRecentYear,
        recentAllocations5yr: pma.lihtcRecency && pma.lihtcRecency.recentAllocations5yr,
        lihtcActivityLevel:  pma.lihtcRecency && pma.lihtcRecency.activityLevel
      };

      var needProfile = null;
      if (bridge) {
        var hnaState = window.HNAState;
        var hnaData  = hnaState ? (hnaState.chasData || hnaState.affordabilityGap || null) : null;
        if (hnaData) {
          needProfile = bridge.buildNeedProfile(hnaData, { score: dealInputs.pmaScore, method: 'buffer' });
          dealInputs  = bridge.toDealInputs(needProfile, dealInputs);
        }
      }

      var rec = predictor.predictConcept(dealInputs);

      // Compute housing needs fit when HNA data is available
      var hnsFit = null;
      var hnaFitAnalyzer = window.HousingNeedsFitAnalyzer;
      if (hnaFitAnalyzer && needProfile) {
        hnsFit = hnaFitAnalyzer.analyzeHousingNeedsFit(needProfile, rec, { proposedUnits: proposedUnits });
      }

      // ── Phase 2.1: Constraint screening ─────────────────────────
      // Wrapped so it can be re-run once the async flood-zone data
      // finishes loading. The primary FEMA geojson (~28MB) frequently
      // resolves AFTER the first analysis, so the first pass may screen
      // the environmental constraints against an empty flood layer
      // (EnvironmentalScreening returns a 'pending' flood state until
      // then). loadOverlays() invokes _rerenderConcept after load() so
      // the card refreshes with the real flood zone — mirrors the
      // softFunding re-render pattern below.
      function buildAndRenderConcept() {
        var constraints = {};

        // Environmental screening
        var envScreening = window.EnvironmentalScreening;
        if (envScreening && typeof envScreening.assess === 'function') {
          constraints.environmental = envScreening.assess(lat, lon, 1.0);
        }

        // Public land overlay
        var landOverlay = window.PublicLandOverlay;
        if (landOverlay && typeof landOverlay.assess === 'function') {
          var geoid = (pma && pma.geoid) || (dealInputs && dealInputs.geoid) || null;
          var countyFips = geoid ? String(geoid).substring(0, 5) : null;
          constraints.publicLand = landOverlay.assess(lat, lon, countyFips);
        }

        // Soft funding tracker
        var fundTracker = window.SoftFundingTracker;
        if (fundTracker && typeof fundTracker.check === 'function') {
          var fundFips = (dealInputs && dealInputs.geoid) || null;
          var fundYear = new Date().getFullYear();
          constraints.softFunding = fundTracker.check(fundFips, fundYear);
        }

        // Use the full renderer when available (preferred path)
        var renderer = window.LIHTCConceptCardRenderer;
        if (renderer && typeof renderer.render === 'function') {
          renderer.render(card, rec, hnsFit, constraints);
          return;
        }

        // Fallback: simple summary (shown only when the renderer script has not loaded)
        var badge = rec.confidenceBadge || '';
        card.hidden = false;
        card.innerHTML = '<p style="margin:0;"><strong>' + badge + ' ' +
          rec.recommendedExecution + ' ' + _cap(rec.conceptType) + ' Housing</strong> — ' +
          rec.confidence + ' confidence</p>' +
          '<p style="margin:.4rem 0 0;font-size:.85rem;">' +
          (rec.keyRationale[0] ? rec.keyRationale[0] : '') + '</p>';
        var liveRegion = document.getElementById('lihtcConceptLiveRegion');
        if (liveRegion) {
          liveRegion.textContent = 'Concept recommendation: ' + rec.recommendedExecution + ' ' + rec.conceptType + ' housing, ' + rec.confidence + ' confidence.';
        }
      }

      // Expose for the async flood-data re-render, then render now.
      _rerenderConcept = buildAndRenderConcept;
      buildAndRenderConcept();
    }());

    // ── Delegate to MAController to populate the 8 report sections ──
    // Normalise the aggregated ACS field names to match what MARenderers
    // and SiteSelectionScore expect, then push the data into MAState before
    // calling MAController.runAnalysis() so that _getAcs() / _getLihtc()
    // can retrieve it through the secondary (MAState) path.
    var MAC = window.MAController;
    if (MAC && typeof MAC.runAnalysis === 'function') {
      var MA = window.MAState;
      if (MA) {
        var _totalHh = acs.total_hh || 0;
        MA.setState({
          acs: {
            pop:                acs.pop,
            renter_hh:          acs.renter_hh,
            owner_hh:           Math.max(0, _totalHh - (acs.renter_hh || 0)),
            total_hh:           _totalHh,
            vacant:             acs.vacant,
            med_gross_rent:     acs.median_gross_rent,
            med_hh_income:      acs.median_hh_income,
            med_gross_rent_excluded_tracts: acs.median_gross_rent_excluded_tracts || 0,
            med_hh_income_excluded_tracts:  acs.median_hh_income_excluded_tracts || 0,
            cost_burden_rate:   acs.cost_burden_rate,
            renter_share:       (_totalHh > 0 && acs.renter_hh != null) ? acs.renter_hh / _totalHh : null,
            vacancy_rate:       acs.vacancy_rate,
            tract_count:        acs.tract_count,
            // F98c — these three ACS fields ARE in the current extract (added in
            // PR #889; see aggregateAcs above). Previously stubbed to null
            // because the renderer didn't have them; renderers now read them
            // (PMA Site Summary + LIHTC-demand context). Stubbing to null
            // here was hiding the Severe Cost-Burden / Poverty / Unemployment
            // cards entirely whenever the rendering path went through MAState.
            severe_burden_rate: acs.severe_cost_burden_rate,
            poverty_rate:       acs.poverty_rate,
            unemployment_rate:  acs.unemployment_rate
          },
          lihtc: nearbyLihtc || []
        });
      }
      var _isCentroid = !!(_jurisdictionCentroid &&
        _jurisdictionCentroid.lat === lat && _jurisdictionCentroid.lon === lon);
      // The radius the PMA actually used (ACS fallback may widen it), so the
      // saved buffer and score describe the same analysis.
      MAC.runAnalysis(lat, lon, effectiveBuffer,
        { siteSource: _isCentroid ? 'jurisdiction_centroid' : 'site' });
    } else {
      console.warn('[market-analysis] MAController not available — report sections will not render.');
    }
  }

  /* ── Map setup ───────────────────────────────────────────────────── */
  function initMap() {
    var L = window.L;
    if (!L) { console.error('[market-analysis] Leaflet not available'); return; }

    map = L.map('pmaMap', { zoomControl: true, maxBoundsViscosity: 1.0 }).setView([39.5501, -105.7821], 7);
    if (window.MapPanes && typeof window.MapPanes.ensureStack === 'function') {
      window.MapPanes.ensureStack(map);
    }
    if (window.addMapHomeButton) { addMapHomeButton(map, { center: [39.5501, -105.7821], zoom: 7 }); }
    // Expose map so the page's inline jurisdiction logic can flyTo county centroids (#13)
    window._cohoMap = map;

    // F100 — Decorative county + place + CDP overlay. County outlines are
    // always visible; place boundaries kick in at zoom 9 (county fits screen),
    // CDPs at zoom 10. This makes deep-link verification visible without
    // requiring the user to wait for a per-place TIGERweb fetch.
    if (window.JurisdictionBoundaries) {
      try {
        window.JurisdictionBoundaries.attach(map, {
          showCounties: true,
          showPlaces:   true,
          showCdps:     true,
          placesMinZoom: 9,
          cdpsMinZoom:   10,
        });
      } catch (e) { console.warn('[pma] jurisdiction boundaries attach failed', e); }
    }

    // F119 — All affordable housing properties color-coded by program.
    // F121: interactive:false so clicks pass through to the site-placement
    // handler. The popups that opened on click were distracting and blocked
    // the primary PMA workflow (click empty space → place site marker).
    if (window.AffordableHousingLayer) {
      try { window.AffordableHousingLayer.attach(map, {
        showLegend:  true,
        interactive: false,
      }); }
      catch (e) { console.warn('[pma] affordable housing layer attach failed', e); }
    }

    // Restrict pan/zoom tightly to Colorado state boundary + minimal padding.
    // Colorado extent: N 41.0°, S 37.0°, W -109.05°, E -102.05°.
    var coloradoBounds = L.latLngBounds(
      L.latLng(37.0, -109.05),
      L.latLng(41.0, -102.05)
    );
    map.setMaxBounds(coloradoBounds.pad(0.05));
    map.setMinZoom(7);

    // Add a loading overlay that disappears once data is ready.
    var mapEl = document.getElementById('pmaMap');
    if (mapEl) {
      var loadDiv = document.createElement('div');
      loadDiv.id = 'pmaMapLoadingOverlay';
      loadDiv.style.cssText = [
        'position:absolute;inset:0;z-index:1000;display:flex;',
        'align-items:center;justify-content:center;',
        'background:rgba(var(--card-rgb,255,255,255),.82);',
        'font-size:.9rem;font-weight:600;color:var(--muted);',
        'pointer-events:none;border-radius:inherit;',
      ].join('');
      loadDiv.textContent = 'Loading map data…';
      mapEl.style.position = 'relative';
      mapEl.appendChild(loadDiv);
    }

    // Basemap: OpenStreetMap streets by default (paul's map rule, 11 Nov 2026), with Esri World
    // Imagery for screening a site by eye (parcels, buildings, parking) and the light Esri canvas
    // as a quieter choice. A scale bar in miles. See js/config/basemaps.js.
    window.COHOBasemaps.standard(map, { extra: { 'Light (Esri canvas)': window.COHOBasemaps.light() } });

    map.on('click', function (e) {
      if (!dataLoaded) {
        showEmpty('pmaScoreWrap', 'Data is still loading — please wait a moment then try again.');
        return;
      }
      placeSiteMarker(e.latlng.lat, e.latlng.lng);
      analyzeNewSite(e.latlng.lat, e.latlng.lng);
      _setPrecision('click');
    });

    // Address-based site selection via free US Census Geocoder.
    // No API key required; rate-limit is generous (docs say "reasonable
    // interactive use"). Restricts results to Colorado (STATE=08) because
    // our downstream PMA analysis only has CO data loaded.
    _wireAddressSearch();
  }

  /**
   * Wire up the "Find a Colorado address" input/button to the free US
   * Census Geocoder. Picks the first match, validates it's in Colorado
   * (STATE=08), then fires the existing placeSiteMarker + runAnalysis
   * flow — same code path as a map click.
   */
  // How exact the site's point is (paul, 5 Dec 2026): a short tag after the address status line, always shown, the
  // full sentence on tap (js/address-geocode.js). kind: exact | street | click | device; null clears it (typed
  // coordinates are the reader's own numbers).
  function _setPrecision(kind, src) {
    var status = document.getElementById('pmaAddressStatus');
    if (!status || !status.parentNode) return;
    var tag = document.getElementById('pmaPrecision');
    if (!tag) {
      tag = document.createElement('span');
      tag.id = 'pmaPrecision';
      status.parentNode.insertBefore(tag, status.nextSibling);
    }
    var G = window.CohoGeocode;
    tag.innerHTML = kind && G && G.precisionTag ? G.precisionTag(kind, src) : '';
  }

  function _wireAddressSearch() {
    var input = document.getElementById('pmaAddressInput');
    var btn   = document.getElementById('pmaAddressSearchBtn');
    var status = document.getElementById('pmaAddressStatus');
    if (!input || !btn || !status) return;   // page variant without search UI

    function _setStatus(msg, level) {
      status.textContent = msg || '';
      status.style.color = level === 'error' ? 'var(--bad, #c0392b)'
                        : level === 'ok' ? 'var(--good, #047857)'
                        : 'var(--muted, #666)';
    }

    // Colorado bounding box for coordinate validation. Matches the bounds
    // used by scripts/generate_tract_centroids.py so a pin that passes here
    // is guaranteed to land inside the loaded tract dataset.
    var CO_LAT_MIN = 36.9, CO_LAT_MAX = 41.1;
    var CO_LON_MIN = -109.1, CO_LON_MAX = -101.9;

    /**
     * Parse "lat, lon" / "lat lon" / "lat,lon" (with optional ° / N / S /
     * E / W decorations). Returns { lat, lon } when the input looks like a
     * coordinate pair, else null. Does NOT validate against Colorado
     * bounds — caller decides whether to fall through to address geocoding.
     */
    function _parseLatLon(q) {
      var s = String(q || '').trim()
                .replace(/[°º]/g, ' ')          // drop degree marks
                .replace(/\s+/g, ' ');
      var m = s.match(/^\s*(-?\d+(?:\.\d+)?)\s*([NS])?\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*([EW])?\s*$/i);
      if (!m) return null;
      var lat = parseFloat(m[1]);
      var lon = parseFloat(m[3]);
      if (!isFinite(lat) || !isFinite(lon)) return null;
      // Apply N/S/E/W signs when present (overrides the leading minus).
      if (m[2] && m[2].toUpperCase() === 'S') lat = -Math.abs(lat);
      if (m[2] && m[2].toUpperCase() === 'N') lat =  Math.abs(lat);
      if (m[4] && m[4].toUpperCase() === 'W') lon = -Math.abs(lon);
      if (m[4] && m[4].toUpperCase() === 'E') lon =  Math.abs(lon);
      return { lat: lat, lon: lon };
    }

    function _submit() {
      var q = (input.value || '').trim();
      if (!q) {
        _setStatus('Enter a Colorado street address, place name, or "lat, lon" pin.', 'error');
        input.focus();
        return;
      }
      if (!dataLoaded) {
        _setStatus('Data is still loading — wait a moment then try again.', 'error');
        return;
      }

      // Coordinate short-circuit: if the input parses as a lat/lon pair,
      // skip the Census Geocoder and drop the pin directly. Saves a round
      // trip and lets users paste coordinates from Google Maps, GIS exports,
      // or earlier PMA runs.
      var pin = _parseLatLon(q);
      if (pin) {
        // Detect the common "forgot the minus" mistake on longitude. CO is
        // entirely west of the prime meridian, so a positive lon in CO-lat
        // range is almost certainly the user's coordinates with the sign
        // dropped — flip it and warn rather than reject silently.
        var flippedLon = false;
        if (pin.lon > 0 && pin.lon >= -CO_LON_MAX && pin.lon <= -CO_LON_MIN) {
          pin.lon = -pin.lon;
          flippedLon = true;
        }
        if (pin.lat < CO_LAT_MIN || pin.lat > CO_LAT_MAX ||
            pin.lon < CO_LON_MIN || pin.lon > CO_LON_MAX) {
          _setStatus(
            'Coordinates (' + pin.lat.toFixed(4) + ', ' + pin.lon.toFixed(4) + ') ' +
            'fall outside Colorado (lat 36.9–41.1, lon −109.1 to −101.9). ' +
            'Check the order — Colorado uses positive lat, negative lon.',
            'error'
          );
          return;
        }
        map.setView([pin.lat, pin.lon], 13);
        placeSiteMarker(pin.lat, pin.lon);
        analyzeNewSite(pin.lat, pin.lon);
        _setPrecision(null);
        _setStatus(
          'Pin dropped at ' + pin.lat.toFixed(4) + ', ' + pin.lon.toFixed(4) +
          (flippedLon ? ' (flipped positive lon to negative — CO is west of the prime meridian)' : ''),
          'ok'
        );
        return;
      }

      btn.disabled = true;
      _setStatus('Looking up “' + q + '”…', 'info');

      // js/address-geocode.js: the US Census Geocoder first (asked the JSONP way; it sends no CORS
      // headers, so a plain fetch() is blocked by every browser), then OpenStreetMap when Census
      // has no match, as on streets newer than its address list.
      if (!window.CohoGeocode) {
        _setStatus('The address lookup did not load. Click the map to place the site instead.', 'error');
        btn.disabled = false;
        return;
      }
      window.CohoGeocode.find(q)
        .then(function (hit) {
          if (!hit) {
            throw new Error('No Colorado match from the US Census Geocoder or OpenStreetMap. Check the street name and town, or click the map.');
          }
          var lat = hit.lat, lon = hit.lon;
          if (!isFinite(lat) || !isFinite(lon) ||
              lat < CO_LAT_MIN || lat > CO_LAT_MAX || lon < CO_LON_MIN || lon > CO_LON_MAX) {
            throw new Error('That address is outside Colorado. This site is Colorado-only.');
          }
          // Hand off to the same flow as a map click.
          map.setView([lat, lon], hit.exact ? 13 : 15);
          placeSiteMarker(lat, lon);
          analyzeNewSite(lat, lon);
          _setStatus(window.CohoGeocode.note(hit) + ' (' + lat.toFixed(4) + ', ' + lon.toFixed(4) + ')', 'ok');
          _setPrecision(window.CohoGeocode.precision ? window.CohoGeocode.precision(hit.source, hit.label, hit.exact) : null, hit.source);
        })
        .catch(function (err) {
          _setStatus(err && err.message && !/^(timeout|blocked|Failed to fetch)$/.test(err.message) ? err.message : 'The address lookup did not answer. Try again, or click the map instead.', 'error');
        })
        .then(function () {
          btn.disabled = false;
        });
    }

    btn.addEventListener('click', _submit);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); _submit(); }
    });
    // An address picked from the Colorado list under the box (js/address-geocode.js) drops the pin straight away.
    input.addEventListener('geopick', function () { _submit(); });

    // "Use my location" (paul, 16 Nov 2026): the device's position, read once on the press, dropped as a pin the
    // same way as typed coordinates. Not stored and not sent anywhere; the browser asks permission first.
    var locBtn = document.getElementById('pmaLocateBtn');
    if (locBtn) locBtn.addEventListener('click', function () {
      if (!navigator.geolocation) { _setStatus('This browser does not share a location. Type an address or click the map.', 'error'); return; }
      if (!dataLoaded) { _setStatus('Data is still loading — wait a moment then try again.', 'error'); return; }
      locBtn.disabled = true;
      _setStatus('Asking your device where you are…', 'info');
      navigator.geolocation.getCurrentPosition(function (pos) {
        locBtn.disabled = false;
        var lat = pos.coords.latitude, lon = pos.coords.longitude, acc = pos.coords.accuracy;
        if (!(lat >= CO_LAT_MIN && lat <= CO_LAT_MAX && lon >= CO_LON_MIN && lon <= CO_LON_MAX)) {
          _setStatus('You are outside Colorado (' + lat.toFixed(3) + ', ' + lon.toFixed(3) + '). Type a Colorado address or click the map.', 'error');
          return;
        }
        input.value = lat.toFixed(5) + ', ' + lon.toFixed(5);
        map.setView([lat, lon], 15);
        placeSiteMarker(lat, lon, { transient: true });
        analyzeNewSite(lat, lon);
        _setPrecision('device');
        var within = Number.isFinite(acc) ? (acc >= 1000 ? (Math.round(acc / 100) / 10) + ' km' : Math.round(acc) + ' m') : '';
        _setStatus('Pin dropped at your location (' + lat.toFixed(4) + ', ' + lon.toFixed(4) + ')' +
          (within ? ', within ' + within + '.' : '.') +
          (!Number.isFinite(acc) || acc > 200 ? ' That is rough, so check the pin on the map before you rely on it.' : '') +
          ' Drag the pin to adjust. This check is not saved unless you save it.', 'ok');
      }, function (e) {
        locBtn.disabled = false;
        var why = { 1: 'Location is turned off for this site. Allow it in the browser, or type an address.', 2: 'Your device could not find its position. Type an address or click the map.', 3: 'Finding your position took too long. Try again, or type an address.' };
        _setStatus(why[e && e.code] || 'Your position is not available. Type an address or click the map.', 'error');
      }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
    });

    // A point in the address (?lat=..&lon=..), as the member Site brief and Environmental screen link here with
    // "Compare this site": checked once the data is in, for this visit only, until the person saves it.
    var q = null;
    try { q = new URLSearchParams(window.location.search); } catch (_) {}
    var qLat = q ? parseFloat(q.get('lat')) : NaN, qLon = q ? parseFloat(q.get('lon')) : NaN;
    if (q && q.get('auto') !== '1' && Number.isFinite(qLat) && Number.isFinite(qLon)) {
      if (!(qLat >= CO_LAT_MIN && qLat <= CO_LAT_MAX && qLon >= CO_LON_MIN && qLon <= CO_LON_MAX)) {
        _setStatus('The point in this link (' + qLat + ', ' + qLon + ') is outside Colorado.', 'error');
      } else {
        var tries = 0;
        (function openLinked() {
          if (!dataLoaded) { if (++tries < 120) setTimeout(openLinked, 500); return; }
          input.value = qLat.toFixed(5) + ', ' + qLon.toFixed(5);
          map.setView([qLat, qLon], 15);
          placeSiteMarker(qLat, qLon, { transient: true });
          analyzeNewSite(qLat, qLon);
          _setStatus('Opened at the point from the link (' + qLat.toFixed(4) + ', ' + qLon.toFixed(4) + '). Drag the pin to adjust. This check is not saved unless you save it.', 'ok');
        })();
      }
    }
  }

  /* ── Overlay layer styles ────────────────────────────────────────── */
  var OVERLAY_STYLES = {
    county: { color: '#334155', weight: 1.5, fillOpacity: 0, dashArray: null },
    qct:    { color: '#7c3aed', weight: 1,   fillColor: '#7c3aed', fillOpacity: 0.10 },
    dda:    { color: '#b45309', weight: 1,   fillColor: '#b45309', fillOpacity: 0.12 }
  };

  /* ── Build overlay layers and Leaflet layer control ─────────────── */
  function initOverlayLayers(countyGj, qctGj, ddaGj) {
    var L = window.L;
    if (!L || !map) return;

    var overlayMaps = {};

    // County boundaries — added to map by default (visible on load)
    if (countyGj && Array.isArray(countyGj.features) && countyGj.features.length > 0) {
      countyLayer = L.geoJSON(countyGj, {
        pane: 'fillsPane',
        style: OVERLAY_STYLES.county,
        onEachFeature: function (f, layer) {
          var name = (f.properties && (f.properties.NAME || f.properties.NAMELSAD)) || 'County';
          layer.bindTooltip(name, { sticky: true, className: 'pma-tooltip' });
        }
      });
      countyLayer.addTo(map);
      overlayMaps['County Boundaries'] = countyLayer;
    }

    // QCTs
    if (qctGj && Array.isArray(qctGj.features) && qctGj.features.length > 0) {
      qctLayer = L.geoJSON(qctGj, {
        pane: 'fillsPane',
        style: OVERLAY_STYLES.qct,
        onEachFeature: function (f, layer) {
          var id = (f.properties && (f.properties.GEOID || f.properties.geoid)) || '';
          layer.bindTooltip('QCT ' + id, { sticky: true, className: 'pma-tooltip' });
        }
      });
      // Visible by default, matching countyLayer/lihtcLayer below — QCT/DDA
      // status is a primary screening input (it affects eligible basis), not
      // an optional add-on, so it shouldn't be hidden behind the collapsed
      // top-right layer-control toggle a first-time visitor has no reason to
      // find. The legend already lists a QCT swatch unconditionally, which
      // only makes sense if the layer is actually showing.
      qctLayer.addTo(map);
      overlayMaps['Qualified Census Tracts'] = qctLayer;
    }

    // DDAs
    if (ddaGj && Array.isArray(ddaGj.features) && ddaGj.features.length > 0) {
      ddaLayer = L.geoJSON(ddaGj, {
        pane: 'fillsPane',
        style: OVERLAY_STYLES.dda,
        onEachFeature: function (f, layer) {
          var p = f.properties || {};
          var label = p.DDA_NAME || p.NAME || p.ZCTA5 || p.ZIP || 'DDA';
          layer.bindTooltip('DDA: ' + label, { sticky: true, className: 'pma-tooltip' });
        }
      });
      ddaLayer.addTo(map);
      overlayMaps['Difficult Dev Areas'] = ddaLayer;
    }

    // LIHTC project markers (circle markers)
    if (lihtcFeatures && lihtcFeatures.length > 0) {
      var lihtcGj = { type: 'FeatureCollection', features: lihtcFeatures };
      lihtcLayer = L.geoJSON(lihtcGj, {
        pointToLayer: function (f, latlng) {
          var inProp123 = isInProp123Jurisdiction(f);
          return window.L.circleMarker(latlng, {
            pane: 'pointsPane',
            radius: 5,
            color: inProp123 ? '#7c3aed' : '#0a7e74',
            fillColor: inProp123 ? '#7c3aed' : '#0a7e74',
            fillOpacity: 0.7, weight: 1.5
          });
        },
        onEachFeature: function (f, layer) {
          var p = f.properties || {};
          var name = p.PROJECT || p.PROJECT_NAME || p.project_name || 'LIHTC Project';
          var units = p.N_UNITS || p.TOTAL_UNITS || p.total_units || '?';
          var year  = p.YR_ALLOC || p.YEAR_ALLOC  || p.year_alloc  || '';
          var prop123Badge = isInProp123Jurisdiction(f) ? '<br><span style="color:#7c3aed;font-weight:600">✓ Prop 123 Jurisdiction</span>' : '';
          layer.bindTooltip(
            name + '<br>' + units + ' units' + (year ? ' (' + year + ')' : '') + prop123Badge,
            { sticky: true, className: 'pma-tooltip' }
          );
        }
      });
      lihtcLayer.addTo(map);
      overlayMaps['LIHTC Projects'] = lihtcLayer;
    }

    // Add Leaflet layer control (top-right, after zoom control)
    if (Object.keys(overlayMaps).length > 0) {
      if (layerControl) map.removeControl(layerControl);
      layerControl = L.control.layers(null, overlayMaps, {
        collapsed: true,
        position: 'topright'
      }).addTo(map);
    }

    // Add compact map legend
    addMapLegend(overlayMaps);
  }

  /* ── Map legend ─────────────────────────────────────────────────── */
  /*
   * The PMA map legend (F211): default-collapsed, header toggles .is-collapsed.
   * Built here rather than inline in onAdd so the glossary guard can test the
   * page's real legend markup (test/glossary-skips-hidden-text.test.js).
   */
  function buildPmaLegend(overlayMaps) {
    // F211 — Collapsible legend (matches OF + AHL pattern). Default-collapsed
    // per F184 site-wide policy so the legend doesn't obscure the map on
    // mobile or eat space on desktop. Click the header → toggle .is-collapsed.
    var div = L.DomUtil.create('div', 'pma-legend is-collapsed');
    var items = [];
    if (overlayMaps['County Boundaries']) {
      items.push('<span class="pma-legend-swatch" style="border:2px solid #334155;background:transparent"></span> Counties');
    }
    if (overlayMaps['Qualified Census Tracts']) {
      items.push('<span class="pma-legend-swatch" style="background:#7c3aed;opacity:.6"></span> QCT');
    }
    if (overlayMaps['Difficult Dev Areas']) {
      items.push('<span class="pma-legend-swatch" style="background:#b45309;opacity:.6"></span> DDA');
    }
    if (overlayMaps['LIHTC Projects']) {
      items.push('<span class="pma-legend-swatch pma-legend-circle" style="background:#0a7e74"></span> LIHTC');
    }
    div.innerHTML =
      '<button type="button" class="pma-legend-toggle" aria-label="Toggle legend" aria-expanded="false" ' +
               'style="background:none;border:none;cursor:pointer;font-weight:700;font-size:.8125rem;color:var(--text);padding:0;display:flex;align-items:center;gap:6px;width:100%;text-align:left;">' +
        '<span class="pma-legend-caret" style="display:inline-block;transition:transform .15s;">▸</span>' +
        '<span>Legend</span>' +
      '</button>' +
      // F216 — body display driven by CSS via .is-collapsed class (single
      // source of truth). Previously inline display:none + class toggle
      // were both used; if anyone removed the inline thinking the class
      // handled it, the toggle silently broke.
      '<div class="pma-legend-body" style="margin-top:6px;">' +
        items.map(function (i) { return '<div>' + i + '</div>'; }).join('') +
      '</div>';
    // Prevent map drag/zoom propagation when clicking inside the legend
    L.DomEvent.disableClickPropagation(div);
    L.DomEvent.disableScrollPropagation(div);
    // Toggle handler
    var btn = div.querySelector('.pma-legend-toggle');
    var caret = div.querySelector('.pma-legend-caret');
    btn.addEventListener('click', function () {
      var collapsed = div.classList.toggle('is-collapsed');
      btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      if (caret) caret.style.transform = collapsed ? 'rotate(0deg)' : 'rotate(90deg)';
    });
    return div;
  }

  function addMapLegend(overlayMaps) {
    var L = window.L;
    if (!L || !map || !Object.keys(overlayMaps).length) return;

    var legend = L.control({ position: 'bottomleft' });
    legend.onAdd = function () { return buildPmaLegend(overlayMaps); };
    legend.addTo(map);
  }

  /* ── Site-radius scoping for dense point layers ──────────────────
     The amenity layers are statewide files -- retail alone is 10,017 points,
     transit stops 7,888 -- and the loader rendered every feature with no
     filtering and no clustering. In a PMA the question is never "where is all
     retail in Colorado", it is "what serves THIS site", so a statewide dump is
     both slow and the wrong answer. commutingFlows already scopes to the site
     by haversine; these layers now do the same.

     With a site selected: everything within max(buffer x 1.5, 5) miles.
     Without one: whatever is in the current viewport, so the map still shows
     something useful before an analysis has been run. */
  function _haversineMiles(lat1, lon1, lat2, lon2) {
    var R = 3958.8;
    var dLat = (lat2 - lat1) * Math.PI / 180;
    var dLon = (lon2 - lon1) * Math.PI / 180;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  /* Set from the `pma-site-selected` event, which the controller dispatches with
     {lat, lon, bufferMiles} once an analysis completes. Deliberately NOT read
     from _pmaLastSite: that is assigned by renderNearbyLihtcOutsidePma(), a
     table renderer, so scoping would depend on an unrelated panel having
     rendered first and would silently no-op if it had not. _pmaLastSite stays
     as a fallback for a site established before this listener ran. */
  var _scopeSite = null;

  function _scopeToSite(gj) {
    if (!gj || !Array.isArray(gj.features)) return gj;
    var site = _scopeSite || _pmaLastSite;
    var hasSite = !!(site && typeof site.lat === 'number' && typeof site.lon === 'number');
    var radius = hasSite ? Math.max((site.bufferMiles || 3) * 1.5, 5) : 0;

    var bounds = null;
    if (!hasSite && map && typeof map.getBounds === 'function') {
      // The map lives in a collapsed section on first load, so its container can
      // have zero width and getBounds() then returns a box whose west equals its
      // east. Filtering against that box drops every feature and the layer comes
      // up empty with a "nothing nearby" toast -- which is what a user hits the
      // very first time they open a layer. Re-measure, then verify the box is
      // actually two-dimensional before trusting it.
      if (typeof map.invalidateSize === 'function') {
        try { map.invalidateSize({ animate: false }); } catch (_) { /* not yet in DOM */ }
      }
      var b = map.getBounds();
      var degenerate = !b || b.getWest() === b.getEast() || b.getNorth() === b.getSouth();
      if (!degenerate) bounds = b;
    }
    // No site and no usable viewport: show the layer unscoped rather than empty.
    if (!hasSite && !bounds) return gj;

    var kept = gj.features.filter(function (f) {
      var g = f && f.geometry;
      if (!g || g.type !== 'Point' || !Array.isArray(g.coordinates)) return true; // non-points pass through
      var lon = g.coordinates[0], lat = g.coordinates[1];
      if (typeof lat !== 'number' || typeof lon !== 'number') return false;
      return hasSite
        ? _haversineMiles(site.lat, site.lon, lat, lon) <= radius
        : bounds.contains([lat, lon]);
    });
    return { type: 'FeatureCollection', features: kept, _scopedTo: hasSite ? 'site' : 'view' };
  }

  /* ── PMA layer toggle wiring ───────────────────────────────────── */
  var LAYER_CONFIG = {
    lihtc:             { src: null, style: null },                                                           // handled by initOverlayLayers
    sma:               { src: 'co-county-boundaries.json',                    style: { color: '#6366f1', weight: 1, fillOpacity: 0.05 } },
    transit:           { src: 'market/transit_routes_co.geojson',              style: { color: '#0ea5e9', weight: 2, opacity: 0.7 } },
    transitStops:      { src: 'amenities/transit_stops_statewide_co.geojson',  siteRadius: true,
                         pointStyle: { radius: 4, fillColor: '#0ea5e9', color: '#fff', weight: 1, fillOpacity: 0.8 } },
    // Stays on the NCES file deliberately. data/amenities/schools_co.geojson has
    // 2,944 features to this one's 1,941, but it is OSM-derived and carries only
    // a name; the NCES copy carries enrollment, grade span, type and charter/
    // magnet/Title I status, which is what a housing analysis needs. Higher
    // feature count is not the better source here.
    schools:           { src: 'market/schools_co.geojson',                     siteRadius: true,
                         pointStyle: { radius: 5, fillColor: '#f59e0b', color: '#fff', weight: 1, fillOpacity: 0.8 } },
    opportunities:     { src: 'market/opportunity_zones_co.geojson',          style: { color: '#10b981', weight: 1.5, fillOpacity: 0.15 },
                         arcgis: 'https://services.arcgis.com/VTyQ9soqVukalItT/arcgis/rest/services/Opportunity_Zones_2/FeatureServer/0',
                         arcgisWhere: "STATEFP='08'" },
    flood:             { src: 'market/flood_zones_co.geojson',                style: { color: '#3b82f6', weight: 1, fillOpacity: 0.2 },
                         tileService: 'https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer',
                         tileLayers: '28',
                         tileLabel: 'FEMA Flood Zones' },
    barriers:          { src: 'market/natural_barriers_co.geojson',           style: { color: '#ef4444', weight: 1.5, fillOpacity: 0.15 } },
    // CDC EJI scores one whole tract each, so the layer shades the tract (the 2020 shapes in
    // pma_tract_display_geometry), not a dot at its middle (paul, 5 Dec 2026). Only high and moderate
    // tracts are drawn, as on the Data map: red is high (75th US percentile and up), amber moderate.
    envJustice:        { src: 'market/environmental_constraints_co.geojson',
                         shapes: 'market/pma_tract_display_geometry.geojson',
                         keep: function (p) { return p.risk_category === 'high' || p.risk_category === 'moderate'; } },
    commuting:         { src: 'market/commuting_co.geojson',
                         pointStyle: { radius: 5, fillColor: '#6366f1', color: '#312e81', weight: 1, fillOpacity: 0.6 } },
    walkability:       { src: 'market/walkability_co.geojson',
                         pointStyle: { radius: 5, fillColor: '#10b981', color: '#065f46', weight: 1, fillOpacity: 0.6 } },
    employmentCenters: { src: 'market/employment_centers_co.geojson',
                         pointStyle: { radius: 4, fillColor: '#8b5cf6', color: '#fff', weight: 1, fillOpacity: 0.7 } },
    grocery:           { src: 'amenities/grocery_co.geojson',                  siteRadius: true,
                         pointStyle: { radius: 4, fillColor: '#22c55e', color: '#fff', weight: 1, fillOpacity: 0.8 } },
    healthcare:        { src: 'amenities/healthcare_co.geojson',               siteRadius: true,
                         pointStyle: { radius: 4, fillColor: '#ef4444', color: '#fff', weight: 1, fillOpacity: 0.8 } },
    parks:             { src: 'amenities/parks_co.geojson',                    siteRadius: true,
                         pointStyle: { radius: 4, fillColor: '#16a34a', color: '#fff', weight: 1, fillOpacity: 0.7 } },
    // 10,017 features, and 88% of them are restaurants and fast food (5,464 +
    // 3,420); genuine shops number about 1,154. Labelled "Retail & dining" on
    // the toggle rather than "Retail", which would read as shopping. Grocery is
    // a separate layer and is not duplicated here.
    retail:            { src: 'amenities/retail_nodes_co.geojson',             siteRadius: true,
                         pointStyle: { radius: 3.5, fillColor: '#a855f7', color: '#fff', weight: 1, fillOpacity: 0.75 } },
    hospitals:         { src: 'market/hospitals_co.geojson',
                         pointStyle: { radius: 6, fillColor: '#dc2626', color: '#fff', weight: 2, fillOpacity: 0.9 } },
    childcare:         { src: 'market/childcare_co.geojson',
                         pointStyle: { radius: 4, fillColor: '#f97316', color: '#fff', weight: 1, fillOpacity: 0.8 } },
    infrastructure:    { src: 'market/utility_capacity_co.geojson',
                         pointStyle: { radius: 5, fillColor: '#0891b2', color: '#164e63', weight: 1, fillOpacity: 0.6 } },
    housingPolicy:     { src: 'market/housing_policy_jurisdictions_co.geojson' },
    parcelZoning:      { src: 'market/landuse_zoning_proxy_co.geojson',
                         pointStyle: { radius: 5, fillColor: '#8b5cf6', color: '#fff', weight: 1, fillOpacity: 0.7 } },
    commutingFlows:    { src: 'market/lodes_od_arcs_co.geojson' },
    commuteContext:    { src: null },
    listings:          { src: null }    // handled externally (Bridge API)
  };

  /* ── Layer status toast ──────────────────────────────────────────── */
  var _toastEl = null;
  function _showLayerToast(msg, isError) {
    if (!_toastEl) {
      _toastEl = document.createElement('div');
      _toastEl.style.cssText = 'position:fixed;bottom:1.5rem;left:50%;transform:translateX(-50%);' +
        'padding:.65rem 1.2rem;border-radius:8px;font-size:.82rem;z-index:10000;' +
        'box-shadow:0 2px 12px rgba(0,0,0,.25);transition:opacity .3s;pointer-events:none;max-width:90vw;text-align:center;';
      document.body.appendChild(_toastEl);
    }
    _toastEl.style.background = isError ? '#dc2626' : 'var(--accent, #096e65)';
    _toastEl.style.color = '#fff';
    _toastEl.textContent = msg;
    _toastEl.style.opacity = '1';
    clearTimeout(_toastEl._timer);
    _toastEl._timer = setTimeout(function () { _toastEl.style.opacity = '0'; }, isError ? 6000 : 3000);
  }

  /* Persistent coverage note under a layer's checkbox label. */
  function _showCoverageNote(cb, note) {
    var label = cb && cb.closest ? cb.closest('label') : null;
    if (!label || !label.parentNode) return;
    var el = label.parentNode.querySelector('.layer-coverage-note[data-for="' + cb.dataset.layer + '"]');
    if (!el) {
      el = document.createElement('div');
      el.className = 'layer-coverage-note';
      el.dataset.for = cb.dataset.layer;
      el.style.cssText = 'font-size:.75rem;color:var(--muted, #64748b);margin:.1rem 0 .3rem 1.5rem;line-height:1.3;';
      label.parentNode.insertBefore(el, label.nextSibling);
    }
    el.textContent = note;
  }

  var _mapLayers = {};  // cache: data-layer key -> L.geoJSON layer
  var _rawLayerData = {};  // cache: data-layer key -> unscoped statewide GeoJSON

  /* Re-scope site-filtered layers when the analysed site moves. Without this a
     layer toggled on before an analysis would keep showing the viewport scope
     from whenever it was first opened. */
  document.addEventListener('pma-site-selected', function (e) {
    var d = e && e.detail;
    if (d && typeof d.lat === 'number' && typeof d.lon === 'number') {
      _scopeSite = { lat: d.lat, lon: d.lon, bufferMiles: d.bufferMiles };
    }
    Object.keys(_rawLayerData).forEach(function (key) {
      var layer = _mapLayers[key];
      if (!layer) return;
      var wasVisible = map && map.hasLayer(layer);
      if (wasVisible) map.removeLayer(layer);
      delete _mapLayers[key];          // force a rebuild at the new scope
      if (wasVisible) {
        var cb = document.querySelector('.pma-layer-toggle[data-layer="' + key + '"]');
        if (cb) { cb.checked = false; cb.click(); }   // re-run the loader
      }
    });
  });

  function initLayerToggles() {
    var L = window.L;
    var DS = window.DataService;
    if (!L || !map) { console.warn('[market-analysis] initLayerToggles: Leaflet or map not ready'); return; }

    var checkboxes = document.querySelectorAll('.pma-layer-toggle');
    for (var i = 0; i < checkboxes.length; i++) {
      (function (cb) {
        var key = cb.getAttribute('data-layer');
        if (!key) return;

        var cfg = LAYER_CONFIG[key];

        // Skip keys not in config (e.g. future additions)
        if (!cfg) return;

        // Disable checkboxes for layers with no data source and no special handling
        if (!cfg.src && !cfg.tileService && !cfg.arcgis && key !== 'lihtc' && key !== 'listings' && key !== 'commuteContext') {
          cb.disabled = true;
          var noData = document.createElement('small');
          noData.textContent = ' (no data)';
          noData.style.color = 'var(--muted, #94a3b8)';
          cb.parentNode.appendChild(noData);
          return;
        }

        // LIHTC toggle — wire to existing lihtcLayer from initOverlayLayers
        if (key === 'lihtc') {
          cb.addEventListener('change', function () {
            if (!lihtcLayer) return;
            if (cb.checked) {
              if (!map.hasLayer(lihtcLayer)) lihtcLayer.addTo(map);
            } else {
              map.removeLayer(lihtcLayer);
            }
          });
          return;
        }

        // Listings — skip, handled by external Bridge API integration
        if (key === 'listings') return;

        // D-lite commute context — committed LODES WAC + each tract's largest OD arcs only.
        // This overlay is disclosure/context only and never feeds PMA scoring,
        // tract selection, or buffer logic.
        if (key === 'commuteContext') {
          cb.addEventListener('change', function () {
            var ctx = window.PMACommuteContext;
            if (!ctx) {
              cb.checked = false;
              _showLayerToast('⚠ Commute context module unavailable', true);
              return;
            }
            if (!cb.checked) {
              ctx.clear(map);
              return;
            }
            ctx.render(map, lastResult).then(function (data) {
              if (data && data.blocked) {
                cb.checked = false;
                _showLayerToast('⚠ ' + data.warning, true);
              }
            });
          });
          return;
        }

        // ── Tile service layers (ArcGIS MapServer image tiles) ──
        if (cfg.tileService) {
          cb.addEventListener('change', function () {
            if (cb.checked) {
              if (_mapLayers[key]) {
                if (!map.hasLayer(_mapLayers[key])) _mapLayers[key].addTo(map);
                return;
              }
              // Leaflet custom tile layer using ArcGIS export endpoint
              var layer = L.tileLayer(
                cfg.tileService + '/export?bbox={bbox}&bboxSR=4326&imageSR=4326' +
                '&size=256,256&format=png32&transparent=true&layers=show:' +
                (cfg.tileLayers || '0') + '&f=image',
                { attribution: cfg.tileLabel || 'ArcGIS', opacity: 0.65, maxZoom: 18,
                  // Custom bbox substitution for ArcGIS export
                  // Leaflet doesn't natively support {bbox}, so we override getTileUrl
                }
              );
              // Override getTileUrl to provide bbox from tile coords
              layer.getTileUrl = function (coords) {
                var tileSize = this.getTileSize();
                var nw = this._map.unproject([coords.x * tileSize.x, coords.y * tileSize.y], coords.z);
                var se = this._map.unproject([(coords.x + 1) * tileSize.x, (coords.y + 1) * tileSize.y], coords.z);
                var bbox = [se.lng, se.lat, nw.lng, nw.lat].join(',');
                return cfg.tileService + '/export?bbox=' + bbox +
                  '&bboxSR=4326&imageSR=4326&size=' + tileSize.x + ',' + tileSize.y +
                  '&format=png32&transparent=true&layers=show:' + (cfg.tileLayers || '0') + '&f=image';
              };
              function loadStaticFallback() {
                if (!cfg.src) return;
                var url = (DS && typeof DS.baseData === 'function') ? DS.baseData(cfg.src) : ('data/' + cfg.src);
                var fetchPromise = (DS && typeof DS.getJSON === 'function')
                  ? DS.getJSON(url)
                  : fetch(url).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
                fetchPromise.then(function (gj) {
                  if (!gj || !gj.features || !gj.features.length) throw new Error('empty response');
                  var fallback = L.geoJSON(gj, { pane: 'fillsPane', style: cfg.style });
                  _mapLayers[key] = fallback;
                  if (cb.checked) fallback.addTo(map);
                  _showLayerToast('⚠ ' + (cfg.tileLabel || key) + ' live service down — loaded cached data', true);
                }).catch(function (err) {
                  console.warn('[market-analysis] Static fallback failed for "' + key + '":', err);
                  cb.checked = false;
                  _showLayerToast('⚠ ' + (cfg.tileLabel || key) + ' data unavailable', true);
                });
              }
              // Detect errors (service down)
              layer.on('tileerror', function () {
                if (!layer._errorShown) {
                  layer._errorShown = true;
                  if (map.hasLayer(layer)) map.removeLayer(layer);
                  loadStaticFallback();
                }
              });
              layer.on('load', function () {
                if (!layer._loadShown && !layer._errorShown) {
                  layer._loadShown = true;
                  _showLayerToast('✓ ' + (cfg.tileLabel || key) + ' loaded', false);
                }
              });
              _mapLayers[key] = layer;
              layer.addTo(map);
            } else {
              if (_mapLayers[key] && map.hasLayer(_mapLayers[key])) map.removeLayer(_mapLayers[key]);
            }
          });
          return;
        }

        // Standard GeoJSON layers (with optional ArcGIS FeatureServer primary + local fallback)
        cb.addEventListener('change', function () {
          if (cb.checked) {
            // Already cached — just re-add to map
            if (_mapLayers[key]) {
              if (!map.hasLayer(_mapLayers[key])) _mapLayers[key].addTo(map);
              return;
            }

            // Helper to create GeoJSON layer from data
            function _createLayer(gj) {
              if (!gj || !gj.features || gj.features.length === 0) {
                console.warn('[market-analysis] Layer "' + key + '": empty or invalid GeoJSON');
                return;
              }
              // A file's own coverage note (e.g. categories kept from an older
              // pull) stays beside the layer label, not only in a toast.
              var _coverageNote = gj.metadata && gj.metadata.coverage_note;
              if (_coverageNote) _showCoverageNote(cb, _coverageNote);
              if (cfg.siteRadius) {
                var _full = gj.features.length;
                _rawLayerData[key] = gj;          // keep the statewide copy to re-scope on site change
                gj = _scopeToSite(gj);
                if (!gj.features.length) {
                  _showLayerToast('No ' + key + ' features near this ' +
                    (gj._scopedTo === 'site' ? 'site' : 'map view'));
                  return;
                }
                if (gj.features.length < _full) {
                  console.info('[market-analysis] Layer "' + key + '": ' + gj.features.length +
                    ' of ' + _full + ' features shown (scoped to ' + gj._scopedTo + ')');
                } else if (gj._scopedTo !== 'site' && _full > 2000) {
                  // Nothing was trimmed and there is no site yet -- on the default
                  // statewide view that means every feature renders. Say so rather
                  // than leaving the user with a slow map and no explanation; the
                  // layer re-scopes automatically once an analysis runs.
                  _showLayerToast('Showing all ' + _full.toLocaleString() +
                    ' statewide — run an analysis to scope this to your site');
                }
              }
              var opts = { pane: 'fillsPane' };
              if (cfg.pointStyle) {
                opts.pointToLayer = function (feature, latlng) {
                  var ps = Object.assign({}, cfg.pointStyle);
                  ps.pane = 'pointsPane';
                  var fp = feature.properties || {};

                  // Dynamic styling for walkability (green gradient by score)
                  if (key === 'walkability' && fp.walk_score != null) {
                    var ws = fp.walk_score;
                    ps.fillColor = ws >= 70 ? '#10b981' : ws >= 40 ? '#f59e0b' : '#ef4444';
                    ps.radius = 4 + Math.round(ws / 25);
                  }

                  // Dynamic styling for commuting (size by volume, color by net flow)
                  if (key === 'commuting' && fp.netFlow != null) {
                    var total = (fp.inCommuters || 0) + (fp.outCommuters || 0);
                    ps.radius = Math.max(3, Math.min(10, 3 + Math.log10(Math.max(total, 1)) * 1.5));
                    ps.fillColor = fp.netFlow > 0 ? '#6366f1' : fp.netFlow < 0 ? '#f97316' : '#94a3b8';
                  }

                  // Dynamic styling for parcel zoning proxy (color by zone type)
                  if (key === 'parcelZoning' && fp.zone_proxy) {
                    var zp = fp.zone_proxy;
                    ps.fillColor = zp === 'multifamily_residential' ? '#10b981'
                      : zp === 'townhome_residential' ? '#3b82f6'
                      : zp === 'mixed_use' ? '#8b5cf6'
                      : zp === 'vacant_developable' ? '#f59e0b'
                      : zp === 'commercial' ? '#6b7280'
                      : zp === 'industrial' ? '#dc2626' : '#94a3b8';
                    ps.radius = 5;
                  }

                  // Dynamic styling for EJI (red gradient by risk)
                  if (key === 'envJustice' && fp.eji_percentile != null) {
                    var eji = fp.eji_percentile;
                    ps.fillColor = eji >= 0.75 ? '#ef4444' : eji >= 0.5 ? '#f59e0b' : '#22c55e';
                  }

                  return L.circleMarker(latlng, ps);
                };
              }
              if (cfg.style) {
                opts.style = cfg.style;
              }
              if (key === 'envJustice') {
                opts.style = function (feature) {
                  var high = (feature.properties || {}).risk_category === 'high';
                  return { fillColor: high ? '#ef4444' : '#f59e0b', color: high ? '#b91c1c' : '#b45309',
                           weight: 0.8, fillOpacity: high ? 0.45 : 0.3 };
                };
              }
              // Arc style for commuting OD flows
              if (key === 'commutingFlows') {
                opts.style = function (feature) {
                  var p = feature.properties || {};
                  var jobs = p.jobs || 0;
                  var dist = p.distance_miles || 0;
                  // Width by job count (log scale), color by distance
                  var weight = Math.max(1.5, Math.min(6, 1 + Math.log10(Math.max(jobs, 1)) * 1.5));
                  var color = dist > 30 ? '#ef4444' : dist > 15 ? '#f59e0b' : '#6366f1';
                  var opacity = Math.max(0.25, Math.min(0.7, jobs / 500));
                  return { color: color, weight: weight, opacity: opacity, dashArray: null };
                };
              }
              // Choropleth style for housing policy jurisdictions
              if (key === 'housingPolicy') {
                opts.style = function (feature) {
                  var p = feature.properties || {};
                  // Rate against the dimensions actually assessed: an unknown
                  // dimension is not a missing policy.
                  var score = p.totalScore || 0;
                  var max = p.knownDimensions != null ? p.knownDimensions : (p.maxPossible || 7);
                  var ratio = max > 0 ? score / max : 0;
                  var fillColor = p.has_iz_ordinance ? '#10b981'
                    : ratio >= 0.7 ? '#3b82f6'
                    : ratio >= 0.4 ? '#f59e0b'
                    : '#94a3b8';
                  return {
                    fillColor: fillColor,
                    color: p.has_iz_ordinance ? '#059669' : '#6b7280',
                    weight: p.geo_type === 'county' ? 1.5 : 1,
                    fillOpacity: 0.15,
                    opacity: 0.6
                  };
                };
              }
              opts.onEachFeature = function (feature, layer) {
                var p = feature.properties || {};
                var tip = '';

                // Custom tooltips for enriched layers
                if (key === 'walkability' && p.walk_score != null) {
                  tip = '<b>EPA walkability: ' + (p.walkability_index != null ? p.walkability_index : '—') + ' of 20</b>' +
                        ' (' + p.walk_score + ' on a 0-100 scale)' +
                        '<br><span style="font-size:0.8em;opacity:0.8;">Block group ' + (p.geoid || '') + ' · EPA Smart Location Database</span>';
                  layer.bindTooltip(tip, { sticky: true, className: 'pma-tooltip' });
                  return;
                }
                if (key === 'commuting' && p.netFlow != null) {
                  var arrow = p.netFlow > 0 ? '↑' : p.netFlow < 0 ? '↓' : '→';
                  tip = '<b>Net: ' + arrow + ' ' + Math.abs(p.netFlow).toLocaleString() + '</b>' +
                        '<br>In: ' + (p.inCommuters || 0).toLocaleString() +
                        ' · Out: ' + (p.outCommuters || 0).toLocaleString() +
                        '<br>Jobs: ' + (p.totalJobs || 0).toLocaleString() +
                        ' · J/H: ' + (p.jobHousingRatio || 0) +
                        '<br><span style="font-size:0.8em;opacity:0.8;">Tract ' + (p.geoid || '') + '</span>';
                  layer.bindTooltip(tip, { sticky: true, className: 'pma-tooltip' });
                  return;
                }
                if (key === 'envJustice' && p.eji_percentile != null) {
                  tip = '<b>EJI: ' + (p.eji_percentile * 100).toFixed(1) + '%</b> (' + (p.risk_category || '') + ')' +
                        '<br>Env: ' + ((p.env_burden || 0) * 100).toFixed(1) + '%' +
                        ' · Social: ' + ((p.social_vuln || 0) * 100).toFixed(1) + '%' +
                        '<br><span style="font-size:0.8em;opacity:0.8;">Tract ' + (p.geoid || '') + '</span>';
                  layer.bindTooltip(tip, { sticky: true, className: 'pma-tooltip' });
                  return;
                }

                if (key === 'commutingFlows' && p.home_tract) {
                  var wageBreak = '';
                  if (p.low_wage || p.mid_wage || p.high_wage) {
                    wageBreak = '<br>Low: ' + (p.low_wage || 0).toLocaleString() +
                      ' · Mid: ' + (p.mid_wage || 0).toLocaleString() +
                      ' · High: ' + (p.high_wage || 0).toLocaleString();
                  }
                  tip = '<b>' + (p.jobs || 0).toLocaleString() + ' commuters</b>' +
                    '<br>Home: ' + p.home_tract + ' → Work: ' + p.work_tract +
                    '<br>Distance: ' + (p.distance_miles || 0) + ' mi' +
                    wageBreak +
                    '<br><span style="font-size:0.8em;opacity:0.8;">One of this tract\'s largest flows, not all commuting</span>';
                  layer.bindTooltip(tip, { sticky: true, className: 'pma-tooltip' });
                  return;
                }
                if (key === 'parcelZoning' && p.zone_proxy) {
                  var zLabel = (p.zone_proxy || '').replace(/_/g, ' ');
                  zLabel = zLabel.charAt(0).toUpperCase() + zLabel.slice(1);
                  // OpenStreetMap tags say what is mapped there today, not
                  // what zoning allows. The old "MF Suitability" number was a
                  // fixed value per tag (apartments 90, industrial 20), not a
                  // measurement, so it is not shown.
                  tip = '<b>' + zLabel + '</b>' +
                    (p.name ? '<br>' + p.name : '') +
                    (p.building ? '<br>Building: ' + p.building : '') +
                    (p.count > 1 ? '<br>' + p.count + ' OSM features merged into this point' : '') +
                    '<br><span style="font-size:0.75em;color:var(--muted)">OpenStreetMap feature, not zoning. Check the town\'s zoning map.</span>';
                  layer.bindTooltip(tip, { sticky: true, className: 'pma-tooltip' });
                  return;
                }
                if (key === 'housingPolicy') {
                  var pills = [];
                  if (p.has_iz_ordinance)      pills.push('IZ');
                  if (p.has_local_funding)     pills.push('Funding');
                  if (p.has_housing_authority) pills.push('HA');
                  if (p.has_comp_plan)         pills.push('Comp Plan');
                  if (p.prop123_committed)     pills.push('Prop 123');
                  if (p.has_hna)               pills.push('HNA');
                  if (p.has_housing_nonprofits) pills.push('Nonprofits');
                  var pillsHtml = pills.length > 0
                    ? pills.map(function (l) { return '<span style="display:inline-block;padding:1px 5px;border-radius:3px;background:#e0f2fe;color:#0369a1;font-size:.8125rem;margin:1px">' + l + '</span>'; }).join(' ')
                    : '<span style="color:#94a3b8;font-size:.8em">None confirmed</span>';
                  var izDetail = '';
                  if (p.iz_type) {
                    izDetail = '<br><span style="font-size:.8em">IZ: ' + p.iz_type.replace(/_/g, ' ') +
                      (p.iz_set_aside_pct ? ' (' + p.iz_set_aside_pct + '% set-aside)' : '') +
                      (p.iz_ami_target ? ' @ ' + p.iz_ami_target : '') + '</span>';
                  }
                  var known = p.knownDimensions != null ? p.knownDimensions : (p.maxPossible || 7);
                  var unknown = (p.maxPossible || 7) - known;
                  tip = '<b>' + (p.name || '') + '</b> — ' + (p.totalScore || 0) + ' of ' + known + ' assessed' +
                        (unknown > 0 ? ' (' + unknown + ' not yet known)' : '') +
                        '<br>' + pillsHtml + izDetail;
                  layer.bindTooltip(tip, { sticky: true, className: 'pma-tooltip' });
                  return;
                }
                if (key === 'infrastructure' && p.utility_type) {
                  var iName = p.NAME || p.name || '';
                  tip = '<b>' + iName + '</b>' +
                        '<br>Type: ' + (p.utility_type || '').replace(/_/g, ' ') +
                        '<br>Constraint: ' + (p.constraint_level || '—') +
                        (p.notes ? '<br><span style="font-size:0.8em;opacity:0.8;">' + p.notes.substring(0, 80) + '</span>' : '');
                  layer.bindTooltip(tip, { sticky: true, className: 'pma-tooltip' });
                  return;
                }

                var name = p.NAME || p.name || p.NAMELSAD || p.Name || p.school_name || p.geoid || '';
                if (name) layer.bindTooltip(name, { sticky: true, className: 'pma-tooltip' });
              };
              _mapLayers[key] = L.geoJSON(gj, opts);
              _mapLayers[key].addTo(map);
              _showLayerToast('✓ ' + key + ' (' + gj.features.length + ' features)' +
                (_coverageNote ? ' · ' + _coverageNote : ''), false);
            }

            // Helper to load from local GeoJSON file
            function _loadLocal() {
              if (!cfg.src) return;
              var url = (DS && typeof DS.baseData === 'function') ? DS.baseData(cfg.src) : ('data/' + cfg.src);
              var fetchPromise = (DS && typeof DS.getJSON === 'function')
                ? DS.getJSON(url)
                : fetch(url).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
              if (cfg.shapes) {
                // Tract scores joined onto tract shapes by GEOID.
                var shapesUrl = (DS && typeof DS.baseData === 'function') ? DS.baseData(cfg.shapes) : ('data/' + cfg.shapes);
                var shapesPromise = (DS && typeof DS.getJSON === 'function')
                  ? DS.getJSON(shapesUrl)
                  : fetch(shapesUrl).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
                fetchPromise = Promise.all([fetchPromise, shapesPromise]).then(function (both) {
                  var byGeoid = {};
                  ((both[0] && both[0].features) || []).forEach(function (f) {
                    var p = f.properties || {};
                    if (p.geoid && (!cfg.keep || cfg.keep(p))) byGeoid[String(p.geoid)] = p;
                  });
                  return {
                    type: 'FeatureCollection',
                    meta: both[0] && both[0].meta,
                    features: ((both[1] && both[1].features) || []).filter(function (f) {
                      return f.geometry && byGeoid[String((f.properties || {}).GEOID)];
                    }).map(function (f) {
                      return { type: 'Feature', geometry: f.geometry, properties: byGeoid[String(f.properties.GEOID)] };
                    })
                  };
                });
              }
              fetchPromise.then(_createLayer).catch(function (err) {
                console.warn('[market-analysis] Local fallback failed for "' + key + '":', err);
                _showLayerToast('⚠ ' + key + ' — data unavailable', true);
              });
            }

            // If ArcGIS FeatureServer is configured, try it first with local fallback
            if (cfg.arcgis) {
              var qs = 'where=' + encodeURIComponent(cfg.arcgisWhere || '1=1') +
                '&outFields=*&returnGeometry=true&f=geojson&outSR=4326&resultRecordCount=5000';
              fetch(cfg.arcgis + '/query?' + qs, { signal: AbortSignal.timeout(15000) })
                .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
                .then(function (gj) {
                  if (gj.error) throw new Error(gj.error.message || 'ArcGIS error');
                  if (gj.features && gj.features.length > 0) {
                    _createLayer(gj);
                  } else {
                    throw new Error('empty response');
                  }
                })
                .catch(function (err) {
                  console.warn('[market-analysis] ArcGIS service failed for "' + key + '":', err.message, '— falling back to local');
                  _showLayerToast('⚠ ' + key + ' live service down — loading cached data', true);
                  _loadLocal();
                });
            } else {
              // No ArcGIS — just load local
              _loadLocal();
            }
          } else {
            // Unchecked — remove from map
            if (_mapLayers[key] && map.hasLayer(_mapLayers[key])) {
              map.removeLayer(_mapLayers[key]);
            }
          }
        });
      })(checkboxes[i]);
    }
  }

  /* ── Load overlay GeoJSON files ──────────────────────────────────── */
  function loadOverlays() {
    var DS = window.DataService;
    if (!DS) return Promise.resolve();
    return Promise.all([
      DS.getJSON(DS.baseData('co-county-boundaries.json')).catch(function () { return null; }),
      DS.getJSON(DS.baseData('qct-colorado.json')).catch(function () { return null; }),
      DS.getJSON(DS.baseData('dda-colorado.json')).catch(function () { return null; }),
      DS.getJSON(DS.baseData('environmental/epa-superfund-co.json')).catch(function () { return null; }),
      DS.getJSON(DS.baseData('policy/soft-funding-status.json')).catch(function () { return null; }),
      DS.getJSON(DS.baseData('policy/county-ownership.json')).catch(function () { return null; })
    ]).then(function (results) {
      initOverlayLayers(results[0], results[1], results[2]);

      // Load constraint module data (Phase 2.1)
      var envScreening = window.EnvironmentalScreening;
      if (envScreening && typeof envScreening.load === 'function') {
        // Load FEMA flood zones — full statewide NFHL geojson (~27MB,
        // ~12k features, April 2026 vintage). Was previously pointing
        // at the 5-feature stub at data/environmental/fema-flood-co.geojson,
        // which left envScreening blind to most of Colorado. The full file
        // is heavier on first load but browser-cached after; the stub stays
        // as a last-resort fallback for offline / network-blocked sessions.
        var femaPrimary  = DS.baseData('market/flood_zones_co.geojson');
        var femaFallback = DS.baseData('environmental/fema-flood-co.geojson');
        function _fetchJson(url, timeoutMs) {
          return (typeof window.fetchWithTimeout === 'function')
            ? window.fetchWithTimeout(url, {}, timeoutMs || 30000, 1)
                .then(function (r) { return r.ok ? r.json() : null; })
            : fetch(url).then(function (r) { return r.ok ? r.json() : null; });
        }
        _fetchJson(femaPrimary, 30000)
          .catch(function () { return null; })
          .then(function (gj) {
            if (gj && gj.features && gj.features.length > 0) return gj;
            console.info('[envScreening] Full FEMA geojson unavailable — falling back to environmental/ stub.');
            return _fetchJson(femaFallback, 10000).catch(function () { return null; });
          })
          .then(function (floodGeoJSON) {
            envScreening.load(floodGeoJSON, results[3]);
            // Re-run the concept-card constraint screening now that the
            // flood features are available — the first analysis may have
            // screened against an empty (still-loading) flood layer.
            // Mirrors the softFunding re-render above.
            if (typeof _rerenderConcept === 'function') _rerenderConcept();
          });
      }

      var fundTracker = window.SoftFundingTracker;
      if (fundTracker && typeof fundTracker.load === 'function' && results[4]) {
        _softFundingStatus = results[4];
        fundTracker.load(results[4]);
        if (lastResult) renderPmaFundingContext(lastResult);
      }

      var landOverlay = window.PublicLandOverlay;
      if (landOverlay && typeof landOverlay.load === 'function' && results[5]) {
        landOverlay.load(results[5]);
      }
    }).catch(function (e) {
      console.warn('[market-analysis] Overlay load failed:', e);
    });
  }

  /**
   * Populate the consolidated PMA Site Summary card from a runAnalysis()
   * result. Surfaces the geographic + access facts the analysis already
   * collects, in one place, with a methodology disclosure (incl. the
   * rural transit fallback). Skips silently if the card isn't on the
   * page (defensive — other pages may share this module).
   */
  function renderPmaSiteSummary(result) {
    var card = document.getElementById('pmaSiteSummary');
    if (!card || !result) return;
    card.style.display = '';

    function setSum(id, val) { var e = document.getElementById(id); if (e) e.textContent = val; }
    function fmtMi(d) {
      if (d == null || !Number.isFinite(+d)) return '—';
      var n = +d;
      if (n < 0.1) return '<0.1 mi';
      return n.toFixed(2) + ' mi';
    }
    function fmtInt(n) {
      if (n == null || !Number.isFinite(+n)) return '—';
      return Math.round(+n).toLocaleString('en-US');
    }

    // Boundary description
    var bufferMi = result.bufferMiles != null ? +result.bufferMiles : null;
    var commuteShaped = result.commuteShapedPma || null;
    setSum('pmaSumBoundary',
      commuteShaped && commuteShaped.enabled
        ? commuteShaped.mode_label + ' · ' + (commuteShaped.seed_tract_count || 0) +
          ' seed + ' + (commuteShaped.extension_tract_count || 0) + ' extended tracts'
        : result.boundaryMethod === 'tract-picker'
        ? 'Selected whole census tracts'
        : bufferMi != null
          ? bufferMi.toFixed(1) + '-mile circular buffer'
          : 'Circular buffer (radius pending)');
    var commuteContext = result.commuteContextOverlay || (window.PMACommuteContext && window.PMACommuteContext.getState
      ? window.PMACommuteContext.getState()
      : null);
    setSum('pmaSumCommuteContext',
      commuteContext && commuteContext.enabled
        ? commuteContext.mode_label + ' — does not change PMA scores or tract selection'
        : 'Off — does not change PMA scores or tract selection');

    // Tract count
    setSum('pmaSumTracts',
      result.tractCount != null ? result.tractCount + ' ACS tracts' : '—');

    // Housing-unit / renter aggregates from the selected PMA tract set.
    var acs = result.acs || {};
    var totalHh = (acs.total_hh != null) ? +acs.total_hh : null;
    var renterHh = (acs.renter_hh != null) ? +acs.renter_hh : null;
    setSum('pmaSumUnits',  totalHh  != null ? '≈ ' + fmtInt(totalHh)  + ' households' : '—');
    setSum('pmaSumRenters', renterHh != null
      ? fmtInt(renterHh) + ' renter households'
        + (totalHh > 0 ? ' (' + Math.round((renterHh / totalHh) * 100) + '% of total)' : '')
      : '—');

    // ── New severity / need indicators (PR #889) ─────────────────────
    // ACS tract-level rates rolled up by aggregateAcs(). Small-N tracts
    // may suppress one or more — null → "—" rather than 0%.
    function fmtPctRate(r) {
      if (r == null || !Number.isFinite(+r)) return '—';
      var n = +r;
      // Stored as a 0–1 decimal in the tract metrics file.
      return (n * 100).toFixed(1) + '%';
    }
    setSum('pmaSumSevereBurden',  fmtPctRate(acs.severe_cost_burden_rate));
    setSum('pmaSumPoverty',       fmtPctRate(acs.poverty_rate));

    // Where the market area's working residents work: LODES primary jobs by home tract,
    // weighted by each tract's share in the market area. Context only, no score effect.
    var wpEl = document.getElementById('pmaSumWorkplaces');
    if (wpEl) {
      var wpTok = {};
      wpEl._tok = wpTok;
      result.workplaces = null;
      if (!window.PMAWorkplaces) {
        wpEl.textContent = '—';
      } else {
        wpEl.textContent = 'Loading…';
        var wpTracts = (result.bufferTractsDetail || []).map(function (t) { return { geoid: t.geoid, share: t.share }; });
        window.PMAWorkplaces.load().then(function (data) {
          if (wpEl._tok !== wpTok) return;
          var s = window.PMAWorkplaces.summarize(data, wpTracts);
          result.workplaces = s;
          wpEl.textContent = window.PMAWorkplaces.sentence(s) || 'No commuting figures for these tracts';
        });
      }
    }
    // Other towns inside the tract-drawn area, and the jobs there by where
    // their workers live. The jobs file is large (LODES tract pairs), so it
    // loads only when asked. Context only, no score or demand effect.
    var townsEl = document.getElementById('pmaSumOtherTowns');
    var inflowEl = document.getElementById('pmaSumInflow');
    if (townsEl && inflowEl) {
      var twTok = {};
      townsEl._tok = twTok;
      result.areaTowns = null;
      result.areaInflow = null;
      var AT = window.PMAAreaTowns;
      if (!AT) {
        townsEl.textContent = '—';
        inflowEl.textContent = '—';
      } else {
        var twTracts = (result.bufferTractsDetail || []).map(function (t) { return { geoid: t.geoid, share: t.share }; });
        townsEl.textContent = 'Loading…';
        inflowEl.textContent = '';
        AT.load(AT.PLACES_PATH).then(function (placeDoc) {
          if (townsEl._tok !== twTok) return;
          var towns = AT.townsInArea(placeDoc, twTracts);
          result.areaTowns = towns;
          townsEl.textContent = AT.townsSentence(towns) || 'No town figures for these tracts';
          if (!towns) {
            inflowEl.textContent = AT.inflowSentence(AT.inflow({ pairs: [] }, null, twTracts, null, {}));
            return;
          }
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn btn-secondary';
          btn.style.cssText = 'min-height:44px;font-size:var(--tiny);white-space:normal;max-width:100%;text-align:left';
          btn.textContent = 'Count jobs and in-commuters (large file, about 14 MB)';
          inflowEl.textContent = '';
          inflowEl.appendChild(btn);
          btn.addEventListener('click', function () {
            inflowEl.textContent = 'Loading…';
            Promise.all([AT.load(AT.OD_PATH), AT.load(AT.COUNTIES_PATH)]).then(function (docs) {
              if (townsEl._tok !== twTok) return;
              var counties = {};
              ((docs[1] && docs[1].counties) || []).forEach(function (c) { counties[c.geoid] = c.label; });
              var s = AT.inflow(docs[0], placeDoc, twTracts, towns, counties);
              result.areaInflow = s;
              inflowEl.textContent = AT.inflowSentence(s, towns) || 'No job figures for these tracts';
            });
          });
        });
      }
    }
    setSum('pmaSumUnemployment',  fmtPctRate(acs.unemployment_rate));

    // Amenity distances — already in straight-line miles when available
    var a = result.amenities || {};
    // The statewide stop file carries no rail/bus mode, so this is the
    // nearest stop of any kind. It said "rural fallback" at every site,
    // downtown Greeley included, because transit_rail/transit_bus are never
    // flattened onto result.amenities. The OpenStreetMap-only caveat now
    // comes from the stop's own basis (OsmAmenities.transitSelection).
    var transitAny  = a.transit;
    var transitBasis = a._detail && a._detail.transit ? a._detail.transit.transitStopBasis : null;
    var transitStr;
    if (transitAny != null) {
      transitStr = fmtMi(transitAny) + (transitBasis === 'openstreetmap_unconfirmed'
        ? ' (mapped only in OpenStreetMap; confirm service with the agency)'
        : '');
    } else if (a._pending) {
      transitStr = 'Amenity data still loading';
    } else if (a._unavailable) {
      transitStr = 'Amenity data unavailable: ' + a._unavailable;
    } else {
      transitStr = 'No transit stop found';
    }
    setSum('pmaSumTransit', transitStr);
    setSum('pmaSumGrocery',    fmtMi(a.grocery));
    setSum('pmaSumHealthcare', fmtMi(a.healthcare));
    setSum('pmaSumSchool',     fmtMi(a.schools));
    setSum('pmaSumPark',       fmtMi(a.parks));

    // K — Render the per-tract breakdown table. Shows each tract's buffer
    // share + apportioned population, households, and (when LODES is
    // loaded) jobs. With TIGER 2020 bboxes now in tract_centroids_co.json,
    // these shares are real circle×polygon intersections instead of the
    // distance-ramp heuristic.
    var bufferHost = document.getElementById('pmaTractBreakdown');
    var details = Array.isArray(result.bufferTractsDetail) ? result.bufferTractsDetail : null;
    if (bufferHost) {
      if (!details || !details.length) {
        bufferHost.innerHTML = '';
      } else {
        var hasJobs = details.some(function (d) { return d.jobs != null; });
        var totals = result.bufferTotals || {};
        var thStyle = 'text-align:left;padding:6px 8px;border-bottom:1px solid var(--border);font-weight:600;font-size:.8125rem;color:var(--muted);text-transform:uppercase;letter-spacing:.03em;';
        var tdStyle = 'padding:5px 8px;border-bottom:1px solid color-mix(in oklab, var(--border) 50%, transparent 50%);font-size:.85rem;';
        var numStyle = tdStyle + 'text-align:right;font-variant-numeric:tabular-nums;';
        var barrierState = result.barrierAware || {};
        var barrierChip = '';
        var escMini = function (s) {
          return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) {
            return ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[ch];
          });
        };
        if (barrierState.enabled && barrierState.warning) {
          barrierChip = '<span role="alert" style="font-size:.8125rem;color:var(--warn,#d97706);border:1px solid var(--warn,#d97706);border-radius:999px;padding:2px 7px;">' +
            escMini(barrierState.warning) + '</span>';
        } else if (barrierState.enabled) {
          barrierChip = '<span style="font-size:.8125rem;color:var(--accent,#2563eb);border:1px solid var(--accent,#2563eb);border-radius:999px;padding:2px 7px;">Barrier-aware beta</span>';
        }
        var shapedState = result.commuteShapedPma || {};
        var shapedChip = shapedState.enabled
          ? '<span style="font-size:.8125rem;color:var(--accent,#2563eb);border:1px solid var(--accent,#2563eb);border-radius:999px;padding:2px 7px;">Commute-shaped PMA beta</span>'
          : '';
        var rows = details.slice(0, 30).map(function (d) {
          var sharePct = (d.share * 100).toFixed(0) + '%';
          var bboxBadge = d.bboxSource === 'tiger2020'
            ? '<span title="TIGER tract geometry available" style="font-size:.8125rem;color:var(--good,#047857);">●</span>'
            : '<span title="Centroid fallback — coarser estimate" style="font-size:.8125rem;color:var(--warn,#d97706);">●</span>';
          var barrierBadge = d.barrierBadge
            ? '<div style="margin-top:3px;font-size:.8125rem;color:var(--warn,#d97706);">' + escMini(d.barrierBadge) + '</div>'
            : '';
          var commuteBadge = d.commuteShapedBadge
            ? '<div style="margin-top:3px;font-size:.8125rem;color:var(--accent,#2563eb);">' +
              escMini(d.commuteShapedBadge) +
              (d.commuteDriveMinutes != null ? ' · nearest hub ' + (+d.commuteDriveMinutes).toFixed(0) + ' min' : '') +
              '</div>'
            : '';
          return '<tr>' +
            '<td style="' + tdStyle + '">' + bboxBadge + ' ' + d.geoid + ' <span style="color:var(--muted);font-size:.8125rem;">' + (d.countyName || '') + '</span>' + barrierBadge + commuteBadge + '</td>' +
            '<td style="' + numStyle + '">' + sharePct + '</td>' +
            '<td style="' + numStyle + '">' + (d.pop != null ? fmtInt(d.pop) : '—') + '</td>' +
            '<td style="' + numStyle + '">' + (d.households != null ? fmtInt(d.households) : '—') + '</td>' +
            (hasJobs
              ? '<td style="' + numStyle + '">' + (d.jobs != null ? fmtInt(d.jobs) : '—') + '</td>'
              : '') +
            '</tr>';
        }).join('');
        var isTractPicker = result.boundaryMethod === 'tract-picker';
        var moreNote = details.length > 30
          ? '<p style="font-size:.8125rem;color:var(--muted);margin:6px 0 0;">Showing top 30 of ' + details.length + ' tracts (sorted by ' + (isTractPicker ? 'selected GEOID' : 'buffer share') + ').</p>'
          : '';
        bufferHost.innerHTML =
          '<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:6px;flex-wrap:wrap;gap:6px;">' +
            '<h4 style="margin:0;font-size:.95rem;font-weight:700;">Tract-level breakdown</h4>' +
            '<span style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;font-size:.8125rem;color:var(--muted);">' +
              barrierChip + shapedChip + '<span>Real polygon ●  ·  centroid fallback ●</span></span>' +
          '</div>' +
          '<p style="font-size:.8125rem;color:var(--muted);margin:0 0 8px;line-height:1.45;">' +
            (shapedState.enabled
              ? 'Commute-shaped PMA beta starts with the circular-buffer tracts and adds whole tracts supported by LODES 2024 OD flow evidence. '
              : isTractPicker
              ? details.length + ' selected whole tract' + (details.length === 1 ? '' : 's') + ' define this PMA. Counts below are full-tract ACS aggregates. '
              : details.length + ' tract' + (details.length === 1 ? '' : 's') + ' clip the ' +
                (result.bufferMiles ? result.bufferMiles.toFixed(1) : '?') + '-mi buffer. ' +
                'Counts below are apportioned by each tract’s polygon-clip share. ') +
            (shapedState.enabled ? 'Commute-shaped PMA totals: ' : isTractPicker ? 'Selected tract totals: ' : 'Buffer totals: ') + fmtInt(totals.pop || 0) + ' pop · ' +
            fmtInt(totals.households || 0) + ' HH' +
            (hasJobs ? ' · ' + fmtInt(totals.jobs || 0) + ' jobs' : '') + '.' +
          '</p>' +
          '<div style="max-height:280px;overflow-y:auto;border:1px solid var(--border);border-radius:6px;">' +
            '<table style="width:100%;border-collapse:collapse;">' +
              '<thead style="position:sticky;top:0;background:var(--card);"><tr>' +
                '<th style="' + thStyle + '">Tract GEOID · County</th>' +
                '<th style="' + thStyle + 'text-align:right;">' + (shapedState.enabled ? 'Weight' : 'Clip %') + '</th>' +
                '<th style="' + thStyle + 'text-align:right;">Pop</th>' +
                '<th style="' + thStyle + 'text-align:right;">HH</th>' +
                (hasJobs ? '<th style="' + thStyle + 'text-align:right;">Jobs</th>' : '') +
              '</tr></thead>' +
              '<tbody>' + rows + '</tbody>' +
            '</table>' +
          '</div>' +
          moreNote;
      }
    }

    // Vacancy context card — reads ACS B25004 tract metrics for the same
    // buffer tracts. Renders inline; the card stays hidden until called.
    if (window.VacancyContext && Array.isArray(result.bufferTractsDetail)) {
      var vacancyHost = document.getElementById('pmaVacancyContextMount');
      var vacancyCard = document.getElementById('pmaVacancyContextCard');
      if (vacancyHost && vacancyCard) {
        var bufferGeoids = result.bufferTractsDetail.map(function (d) { return d.geoid; });
        var weights = {};
        // A real zero overlap stays zero; only a missing share counts as whole.
        result.bufferTractsDetail.forEach(function (d) {
          weights[d.geoid] = Number.isFinite(d.share) ? d.share : 1;
        });
        vacancyCard.style.display = '';
        window.VacancyContext.render(vacancyHost, {
          bufferTracts: bufferGeoids, weightsByTract: weights
        });
      }
    }
  }

  function _dominantCountyFromResult(result) {
    var ids = (result && (result._tractIds || result.tractGeoids)) || [];
    var counts = {};
    ids.forEach(function (geoid) {
      var fips = String(geoid || '').slice(0, 5);
      if (/^08\d{3}$/.test(fips)) counts[fips] = (counts[fips] || 0) + 1;
    });
    var best = null;
    Object.keys(counts).forEach(function (fips) {
      if (!best || counts[fips] > counts[best]) best = fips;
    });
    return best;
  }

  function renderPmaFundingContext(result) {
    var mount = document.getElementById('pmaFundingContextCard');
    var renderer = window.FundingContextCard;
    if (!mount || !renderer || typeof renderer.render !== 'function') return;
    if (!result) {
      mount.hidden = true;
      return;
    }
    renderer.render(mount, _softFundingStatus, {
      surface: 'pma',
      countyFips: _dominantCountyFromResult(result),
      executionType: '9%',
      useCase: 'multifamily-new-construction'
    });
  }

  /* Every way of placing a site -- map click, typed coordinates, address
     search -- comes here, so none of them can skip the selected method.
     The Tract picker is the default (CHFA requires whole census tracts). Each
     entry point used to run a circular buffer regardless, so the first result
     anyone saw was a radius screen under a tab reading "Tract picker" (audit
     F13). In tract mode the site opens the picker; the analysis runs on the
     tracts once they are reviewed. */
  function analyzeNewSite(lat, lon) {
    var uic = window.PMAUIController;
    if (uic && typeof uic.getMethod === 'function' && uic.getMethod() === 'tract'
        && typeof uic.beginTractPma === 'function' && uic.beginTractPma(lat, lon)) {
      setResultPending(true);
      return;
    }
    runAnalysis(lat, lon);
  }

  /* While a new tract PMA waits to be run, the previous site's results must
     not stay on screen or be exportable under a marker and boundary that now
     mean a different site. lastResult is cleared (every export refuses
     without it), the result cards are hidden by
     body[data-pma-result-state="pending"] in css/pages/market-analysis.css,
     and the export buttons are disabled. The next completed analysis
     restores all three. */
  var PMA_RESULT_EXPORT_BTNS = ['pmaPdfBtn', 'pmaExportBtn', 'pmaExportCsvBtn', 'pmaExportJsonBtn',
    'pmaExportJson', 'pmaExportCsv', 'pmaExportMeta', 'pmaExportAuditJson'];
  function setResultPending(pending) {
    if (pending) {
      lastResult = null;
      // A deferred re-run (coho:affordable-cache-ready) would otherwise
      // recompute the previous site and bring its results back under the
      // new site's marker (Codex review of #1888).
      _lastRunParams = null;
      // The previous site's PMA boundary and SMA ring are drawn by
      // PMADelineation, outside the layers placeSiteMarker() and the picker
      // clear; they stayed on the map beside the new site (Codex review of
      // #1900).
      if (window.PMADelineation && typeof window.PMADelineation.removeAllBoundaries === 'function' && map) {
        try { window.PMADelineation.removeAllBoundaries(map); } catch (_) {}
      }
    }
    document.body.setAttribute('data-pma-result-state', pending ? 'pending' : 'current');
    PMA_RESULT_EXPORT_BTNS.forEach(function (id) {
      var b = el(id);
      if (b) b.disabled = !!pending;
    });
    if (pending) {
      var explainBtn = el('pmaExplainScoreBtn');
      if (explainBtn) explainBtn.hidden = true;
    }
  }

  // Set when placeSiteMarker() is given a jurisdiction centroid (the ?auto=1
  // deep-link run) instead of a chosen site; any other placement clears it.
  // runAnalysis() tells MAController so QCT/DDA stays unknown for a centroid.
  var _jurisdictionCentroid = null;

  function placeSiteMarker(lat, lon, opts) {
    contextRevision++;
    // A transient site (Use my location, or a point opened from a link) is screened for this visit only: the
    // page's own browser storage skips it (js/site-state.js setPmaResults, js/pma-tract-picker.js, js/market-analysis-cache-fix.js) until the
    // person saves it to Compare Sites (paul, 16 Nov 2026: "Initial screening doesn't save, but user saves to
    // compare sites later"). Map clicks and typed addresses are kept as before.
    window.CohoSiteTransient = !!(opts && opts.transient);
    siteLatLng = { lat: lat, lon: lon };
    _jurisdictionCentroid = (opts && opts.jurisdictionCentroid) ? { lat: lat, lon: lon } : null;
    // Keep PMAEngine shim up-to-date so other modules can read last site coords.
    if (window.PMAEngine) {
      window.PMAEngine._lastLat = lat;
      window.PMAEngine._lastLon = lon;
    }
    document.dispatchEvent(new CustomEvent('pma:site-placed', { detail: { lat: lat, lon: lon } }));
    // Publish/clear site evidence immediately, even before map drawing or analysis.
    _renderTransitZoneGate(lat, lon);
    var L = window.L;
    if (!L) return;

    if (siteMarker) map.removeLayer(siteMarker);
    if (bufferCircle) map.removeLayer(bufferCircle);
    if (todCircle) { map.removeLayer(todCircle); todCircle = null; }
    if (todMarkers) map.removeLayer(todMarkers);

    // The pin can be dragged to the right parcel or corner; letting go checks the new point (paul, 16 Nov 2026).
    siteMarker = L.marker([lat, lon], {
      pane: 'pointsPane', draggable: true, keyboard: true, title: 'The site: drag to move it',
      alt: 'Site pin', icon: L.divIcon({ className: 'pma-site-pin', iconSize: [44, 44], iconAnchor: [22, 22] })
    }).addTo(map);
    siteMarker.on('dragend', function (ev) {
      var p = ev.target.getLatLng(), box = document.getElementById('pmaAddressInput'), st = document.getElementById('pmaAddressStatus');
      if (!(p.lat >= 36.9 && p.lat <= 41.1 && p.lng >= -109.1 && p.lng <= -101.9)) {
        ev.target.setLatLng([lat, lon]);
        if (st) st.textContent = 'That spot is outside Colorado; the pin went back.';
        return;
      }
      if (box) box.value = p.lat.toFixed(5) + ', ' + p.lng.toFixed(5);
      placeSiteMarker(p.lat, p.lng, { transient: !!window.CohoSiteTransient });
      analyzeNewSite(p.lat, p.lng);
      if (st) st.textContent = 'Pin moved to ' + p.lat.toFixed(4) + ', ' + p.lng.toFixed(4) + '. Checking the new spot.';
      // The point is now where the reader put it, not where the lookup did (Codex on HA #3229).
      _setPrecision('click');
    });

    var radiusMeters = bufferMiles * 1609.34;
    bufferCircle = L.circle([lat, lon], {
      radius: radiusMeters,
      color: 'var(--accent)', fillColor: 'var(--accent)',
      fillOpacity: 0.05, weight: 1.5, dashArray: '6 4'
    }).addTo(map);

    // QAP TOD ring and stop check. The distance is read from the zone-map
    // status file (see _qapTod); until it arrives nothing is drawn and the
    // TOD panel says it is checking. _tzEnsureMapStatus redraws on arrival.
    _tzEnsureMapStatus();
    _drawTodRing(lat, lon);

    // Walking + biking concentric rings (toggleable; off by default)
    _refreshIsochroneRings(lat, lon);

    setText('pmaSiteCoords', lat.toFixed(5) + ', ' + lon.toFixed(5));
  }

  /**
   * Build the walking + biking concentric-ring overlay around (lat, lon).
   *
   * Rings are computed as straight-line buffers (matching how CHFA QAP
   * scoring works for transit/amenity proximity points) — not network
   * isochrones. A future enhancement could fetch real network-aware
   * isochrones from OSRM or Valhalla and cache per-site, but for screening
   * the straight-line approximation is what reviewers actually use.
   *
   * Honors the #pmaIsochroneToggle checkbox: rings are only added to the
   * map when checked, but the layer is built either way so toggling on/off
   * is instant.
   */
  function _refreshIsochroneRings(lat, lon) {
    var L = window.L;
    if (!L || !map) return;

    // Tear down any existing ring layer
    if (isochroneRingsLayer) {
      if (map.hasLayer(isochroneRingsLayer)) map.removeLayer(isochroneRingsLayer);
      isochroneRingsLayer = null;
    }

    var rings = [];
    for (var i = 0; i < ISOCHRONE_RINGS.length; i++) {
      var r = ISOCHRONE_RINGS[i];
      var radiusMeters = r.miles * 1609.34;
      var ring = L.circle([lat, lon], {
        radius: radiusMeters,
        color: r.color,
        fillColor: r.color,
        fillOpacity: 0.0,                 // fill off — rings only, not solid disks
        weight: 1.5,
        dashArray: r.mode === 'walk' ? '4 4' : '6 8',
        interactive: true
      });
      var label = (r.miles < 1
        ? (r.miles * 5280).toFixed(0) + ' ft'
        : r.miles + ' mi') +
        ' · ' + (r.mode === 'walk' ? 'walking' : 'biking');
      ring.bindTooltip(label, { sticky: true, className: 'pma-tooltip' });
      rings.push(ring);
    }
    isochroneRingsLayer = L.featureGroup(rings);

    var cb = document.getElementById('pmaIsochroneToggle');
    if (cb && cb.checked) {
      isochroneRingsLayer.addTo(map);
    }
  }

  /**
   * Find transit stops within ½ mile and render as highlighted markers.
   * Also counts them for the TOD score panel.
   */
  // ── HB26-1065 transit-zone gate (#1937 Phase 4) ───────────────────────
  // Shown next to the PMA score, never inside it: zone status is an
  // eligibility gate plus a funding line, not a weighted dimension (owner
  // decision on #1937). The answer comes from TransitZone (js/transit-zone.js)
  // over the same statewide stop file the TOD check loads, so the PMA,
  // the HNA panel and the deal calculator cannot disagree.
  var _tzMapStatus = null, _tzMapStatusState = 'idle', _tzStopsFailed = false;
  var _tzZones = null, _tzZonesState = 'idle';
  var _tzHelper = null, _tzHelperStops = null, _tzHelperZones = null, _tzHelperStatus = null;
  // OEDIT's zone polygons, once thiz-map-status.json says they are published
  // and names the committed file. Only a file under data/ is fetched.
  function _tzLoadZones() {
    var file = _tzMapStatus && _tzMapStatus.status === 'published' ? _tzMapStatus.zones_file : null;
    if (!file) { _tzZonesState = 'none'; return; }
    if (typeof file !== 'string' || !/^data\/[\w\/.-]+\.(geo)?json$/.test(file) || file.indexOf('..') !== -1) {
      _tzZonesState = 'failed'; return;
    }
    _tzZonesState = 'loading';
    fetch(file)
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (j) { _tzZones = j; _tzZonesState = 'ok'; })
      .catch(function () { _tzZonesState = 'failed'; })
      .then(function () { if (siteLatLng) _renderTransitZoneGate(siteLatLng.lat, siteLatLng.lon); });
  }
  function _tzEscape(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  // One fetch of the zone-map status file serves the gate and the TOD ring
  // (it holds both the zone radius and the QAP transit-oriented distance).
  function _tzEnsureMapStatus() {
    if (_tzMapStatusState !== 'idle') return;
    _tzMapStatusState = 'loading';
    fetch('data/policy/thiz-map-status.json')
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (j) { _tzMapStatus = j; _tzMapStatusState = 'ok'; })
      .catch(function () { _tzMapStatusState = 'failed'; })
      .then(function () {
        if (!siteLatLng) return;
        _renderTransitZoneGate(siteLatLng.lat, siteLatLng.lon);
        _drawTodRing(siteLatLng.lat, siteLatLng.lon, _tzStopsFailed && !_rawLayerData['transitStops']);
      });
  }
  function _renderTransitZoneGate(lat, lon) {
    var box = el('pmaTransitZoneGate');
    if (box) box.hidden = false;
    _tzEnsureMapStatus();
    var stops = _rawLayerData['transitStops'];
    var source = typeof _jurisdictionCentroid !== 'undefined' && _jurisdictionCentroid
      ? 'jurisdiction_centroid' : 'site';
    var dc = window.__DealCalc;
    function show(state, html, result) {
      if (box) {
        box.setAttribute('data-tz-state', state);
        box.innerHTML = html;
      }
      var controller = window.MAController;
      if (controller && typeof controller.setSiteTransitEvidence === 'function') {
        controller.setSiteTransitEvidence(lat, lon, source, result);
      }
      if (dc && typeof dc.setTransitZoneContext === 'function') dc.setTransitZoneContext(result || null);
      return result || null;
    }
    if (!window.TransitZone) {
      return show('unavailable', '<strong>THIZ / transit-program status: Unknown.</strong> The zone screen did not load. Transit accessibility: Unavailable.', null);
    }
    if (_tzMapStatusState === 'ok' && _tzZonesState === 'idle') _tzLoadZones();
    if (!stops && !_tzStopsFailed) _requestTodStops();
    // Program geography is independent of stop-data success and PMA radius.
    var zones = _tzZonesState === 'ok' ? _tzZones : null;
    var status = _tzMapStatusState === 'ok' ? _tzMapStatus : null;
    if (!_tzHelper || _tzHelperStops !== stops || _tzHelperZones !== zones || _tzHelperStatus !== status) {
      _tzHelper = window.TransitZone.create({ stops: stops, mapStatus: status, zones: zones });
      _tzHelperStops = stops;
      _tzHelperZones = zones;
      _tzHelperStatus = status;
    }
    var r = _tzHelper.status(lat, lon, source);
    var p = r.program;
    var loading = _tzMapStatusState === 'loading' || _tzZonesState === 'loading' || (!stops && !_tzStopsFailed);
    var label = p.qualified === true ? 'Yes' : p.qualified === false ? 'No' : 'Unknown';
    var designation = p.qualified === true ? 'official_in' : p.qualified === false ? 'official_out' : 'provisional';
    var html = '<div><strong>THIZ / transit-program status:</strong> <span data-thiz-qualified="' +
      String(p.qualified) + '"' + (p.qualified === true ? ' class="pma-tz-pill"' : '') + '>' + label + '</span></div>';
    html += '<div data-tz-designation="' + designation + '">' +
      _tzEscape(p.unavailableReason || (p.qualified ? 'The site is inside the official mapped zone.' : 'The site is outside the complete official mapped zones.')) + '</div>';
    if (p.facilityId) {
      var facStatus = { concept_design: 'planned (concept/design)', under_construction: 'under construction' }[p.facilityStatus];
      html += '<div>Qualifying facility: ' + _tzEscape(p.facilityName || p.facilityId) +
        ' (' + _tzEscape(String(p.facilityType).replace(/_/g, ' ')) +
        (p.facilityAgency ? ', ' + _tzEscape(p.facilityAgency) : '') +
        (facStatus ? ', ' + _tzEscape(facStatus) : '') + '; OEDIT ID ' + _tzEscape(p.facilityId) + ')' +
        (p.distanceMiles != null ? ' · ' + _tzEscape(p.distanceMiles.toFixed(2)) + ' mi, straight-line (haversine).' : '.') + '</div>';
    }
    html += '<div>' + _tzEscape(p.programRule) + '</div><div>Source: ' + _tzEscape(p.source) +
      ' · ' + _tzEscape(p.dataset) + (p.vintage ? ' · ' + _tzEscape(p.vintage) : ' · map vintage unavailable') + '</div>';
    var sourceUrl = p.vintage ? p.sourceUrl : p.ruleSourceUrl;
    if (sourceUrl && /^https:\/\//.test(sourceUrl)) html += '<div><a href="' + _tzEscape(sourceUrl) + '">' +
      (p.vintage ? 'Controlling map' : 'Program rule') + '</a></div>';
    html += '<div><strong>Transit accessibility:</strong> ';
    var near = r.nearestStop;
    if (near) {
      html += 'Nearest stop: ' + _tzEscape(near.name || 'unnamed') +
        (near.id ? ' (ID ' + _tzEscape(near.id) + ')' : '') + ' · ' + _tzEscape(near.distanceMiles) +
        ' mi, straight-line (haversine) · ' + _tzEscape(near.agency || 'agency unavailable') +
        ' · ' + _tzEscape(near.reliability || 'reliability unavailable') +
        (near.service ? ' · service: ' + _tzEscape(near.service.replace(/_/g, ' ')) : '') +
        '. Routes and frequency are unavailable in this stop dataset.';
    } else {
      html += 'Unavailable. ' + _tzEscape(r.unavailableReason || 'No stop distance could be measured.');
    }
    html += '</div>' + (r.stopsVintage ? '<div>Stop data: ' + _tzEscape(r.stopsVintage) + '</div>' : '');
    html += '<div>The PMA describes resident demand. Nearby transit does not establish THIZ eligibility.</div>';
    if (loading) html += '<div>Transit evidence: checking available sources…</div>';
    if (window.TransitZone.fundingPath(r)) {
      html += '<div>Possible funding source: the Transit Zone state credit — see the deal calculator’s Soft funding stack.</div>';
    }
    return show(loading ? 'loading' : r.status, html, r);
  }

  var _todStopsRequested = false;

  // The CHFA QAP transit-oriented (TOD) distance and its straight-line /
  // walking disclosure, from data/policy/thiz-map-status.json through
  // TransitZone.qapTodDistance (#1961) — the same value the needs assessment,
  // the recommendation and the exports use. Null while the file is loading or
  // when it cannot be read: the ring is then not drawn and the TOD panel says
  // why. There is no fallback distance.
  function _qapTod() {
    var TZ = window.TransitZone;
    return _tzMapStatusState === 'ok' && TZ && typeof TZ.qapTodDistance === 'function'
      ? TZ.qapTodDistance(_tzMapStatus) : null;
  }

  // stopsFailed: pass true when redrawing for a site whose stop fetch already
  // failed, so the redraw reports the failure instead of fetching again.
  function _drawTodRing(lat, lon, stopsFailed) {
    var L = window.L;
    if (!L || !map) return;
    if (todCircle) { map.removeLayer(todCircle); todCircle = null; }
    var tod = _qapTod();
    if (tod) {
      todCircle = L.circle([lat, lon], {
        radius: tod.meters,
        color: '#0ea5e9', fillColor: '#0ea5e9',
        fillOpacity: 0.06, weight: 2, dashArray: '4 4'
      }).addTo(map);
      todCircle.bindTooltip(tod.label + ' TOD ring (' + QAP_TOD_POINTS_LABEL + '). ' + tod.disclosure,
        { sticky: true, className: 'pma-tooltip' });
    }
    _highlightTodTransit(lat, lon, stopsFailed);
  }

  function _requestTodStops() {
    if (_todStopsRequested || _rawLayerData['transitStops']) return;
    _todStopsRequested = true;
    var DS = window.DataService;
    var src = LAYER_CONFIG.transitStops.src;
    var url = (DS && typeof DS.baseData === 'function') ? DS.baseData(src) : ('data/' + src);
    // DataService.fetchTransitStops is the same file, fetched once per page
    // and shared with the PMA transit score; use it when it is on the page.
    // (test/pma-transit-stops.test.js checks the two paths are one file.)
    var p = (DS && typeof DS.fetchTransitStops === 'function')
      ? DS.fetchTransitStops().then(function (r) { if (!r.geojson) throw new Error(r.unavailableReason); return r.geojson; })
      : (DS && typeof DS.getJSON === 'function')
      ? DS.getJSON(url)
      : fetch(url).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
    p.then(function (gj) {
      if (!gj || !Array.isArray(gj.features)) throw new Error('no features');
      if (!_rawLayerData['transitStops']) _rawLayerData['transitStops'] = gj;
      if (siteLatLng) _highlightTodTransit(siteLatLng.lat, siteLatLng.lon);
      if (siteLatLng) _renderTransitZoneGate(siteLatLng.lat, siteLatLng.lon);
    }).catch(function (err) {
      _todStopsRequested = false;   // allow a retry on the next site
      _tzStopsFailed = true;
      if (siteLatLng) _renderTransitZoneGate(siteLatLng.lat, siteLatLng.lon);
      console.warn('[market-analysis] statewide transit stops unavailable for the TOD check:', err);
      if (siteLatLng) _highlightTodTransit(siteLatLng.lat, siteLatLng.lon, true);
    });
  }

  function _highlightTodTransit(lat, lon, loadFailed) {
    var L = window.L;
    if (!L) return;
    if (todMarkers) map.removeLayer(todMarkers);
    todMarkers = L.layerGroup().addTo(map);

    var tod = _qapTod();
    var count = 0;
    var stopDataChecked = false;

    // Check the cached statewide stop file first. Not the rendered layer:
    // that is trimmed to the previous analysis site (_scopeToSite), so for a
    // new site it could hold none of the nearby stops and report "none".
    // The statewide file loads with the Transit Stops layer; if the layer has
    // not been opened, fetch it once and re-run this check when it arrives.
    // The statewide file already includes unconfirmed OSM stops. The older
    // amenities file has no operator classification and cannot safely fill
    // in for it: it could reintroduce a private shuttle we just excluded.
    var rawStops = _rawLayerData['transitStops'];
    if (!rawStops && !loadFailed) _requestTodStops();
    var unconfirmedCount = 0;
    if (tod && rawStops && Array.isArray(rawStops.features)) {
      stopDataChecked = true;
      rawStops.features.forEach(function (f) {
        var c = f && f.geometry && f.geometry.type === 'Point' ? f.geometry.coordinates : null;
        if (!c || typeof c[0] !== 'number' || typeof c[1] !== 'number') return;
        // Private airport/hotel shuttle pickups are mapped, but they are not
        // public transit, and on-demand (GTFS-Flex) stops are not a defined
        // route (owner decision 2026-09-27), so neither counts toward TOD points.
        if (f.properties && f.properties.operator === 'private_shuttle') return;
        if (f.properties && f.properties.service === 'demand_response') return;
        if (haversine(lat, lon, c[1], c[0]) <= tod.miles) {
          count++;
          if (f.properties && f.properties.reliability === 'unconfirmed') unconfirmedCount++;
          L.circleMarker([c[1], c[0]], {
            pane: 'pointsPane',
            radius: 7, fillColor: '#facc15', color: '#0ea5e9',
            weight: 2, fillOpacity: 0.9
          }).bindTooltip((f.properties && f.properties.name) || 'Transit stop',
            { sticky: true, className: 'pma-tooltip' }
          ).addTo(todMarkers);
        }
      });
    }

    // Update TOD panel.
    //
    // Rural framing: sites in non-metro counties that lack ½-mile transit
    // aren't "failing" — the QAP scores non-metro location separately
    // (QAP_TOD.ruralSection). When the site county is non-metro (per HUD MSA
    // boundaries), show a neutral framing instead of a red ✗.
    //
    // The count is straight-line, and the QAP measures walk distance, so
    // an eligible result is a screen, not a scoring determination: every
    // result branch ends with tod.disclosure, the shared wording built from
    // the data's method fields. With no stop data, or no readable TOD
    // distance, the result is "Unavailable", never "No transit".
    var todPanel = document.getElementById('pmaTodPanel');
    var todContent = document.getElementById('pmaTodContent');
    if (todPanel && todContent) {
      todPanel.style.display = '';
      var eligible = count > 0;
      var ruralFips = _siteCountyFips(lat, lon);
      var isRural = isRuralCountyFips(ruralFips);
      var pointsNote = QAP_TOD.adoptedPoints + ' points under the ' + QAP_TOD.adoptedPlan +
                       ' (' + QAP_TOD.section + '), which also counts TOC sites; the 2025–26 QAP gave 3.';
      var iconColor, iconSym, headline, detail;
      var within = tod ? ' within ' + tod.label : '';
      var disclosure = tod ? ' <span data-tod-disclosure>' + String(tod.disclosure).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      }) + '</span>' : '';
      if (!tod) {
        iconColor = 'var(--muted,#6b7280)';
        iconSym   = '?';
        headline  = 'Transit check unavailable';
        detail    = _tzMapStatusState === 'failed' || _tzMapStatusState === 'ok' || !window.TransitZone
          ? 'The CHFA QAP transit-oriented distance could not be read from the zone-map status file, so this site has not been checked.'
          : 'The zone-map status file that sets the CHFA QAP transit-oriented distance is still loading. This site has not been checked; the result will update when it arrives.';
      } else if (eligible && unconfirmedCount === count) {
        // Only OpenStreetMap stops, which neither CDOT nor an agency feed
        // publishes: a lead to check, not a finding.
        iconColor = 'var(--warn,#d97706)';
        iconSym   = '?';
        headline  = 'Possible TOD site — unconfirmed stop only';
        detail    = count + ' stop' + (count !== 1 ? 's' : '') + within + ' ' +
                    'appear only in OpenStreetMap; neither CDOT nor the transit ' +
                    'agency lists ' + (count !== 1 ? 'them' : 'it') + '. Confirm ' +
                    'service with the agency before counting ' + QAP_TOD.section +
                    ' points. ' + pointsNote + disclosure;
      } else if (eligible) {
        iconColor = 'var(--good,#16a34a)';
        iconSym   = '✓';
        headline  = 'Likely TOD site — ' + QAP_TOD_POINTS_LABEL;
        detail    = count + ' transit stop' + (count !== 1 ? 's' : '') + within + '. ' +
                    pointsNote + disclosure;
      } else if (!stopDataChecked) {
        iconColor = 'var(--muted,#6b7280)';
        iconSym   = '?';
        headline  = 'Transit check unavailable';
        detail    = loadFailed
          ? 'The statewide transit stop file could not be loaded. This site has not been checked. Reload the page or turn on the transit stops layer to retry.'
          : 'The statewide transit stop file is still loading. This site has not been checked; the result will update when the file arrives.';
      } else if (isRural) {
        iconColor = 'var(--warn,#d97706)';
        iconSym   = 'ℹ';
        headline  = 'Rural site — TOD criterion doesn\'t apply';
        detail    = 'No fixed-route transit stop found' + within + ' ' +
                    '(common in a rural CO county). Non-metro projects ' +
                    'score location points under ' + QAP_TOD.ruralSection +
                    ', which doesn\'t require transit proximity.' + disclosure;
      } else {
        iconColor = 'var(--bad,#dc2626)';
        iconSym   = '✗';
        headline  = 'No transit stop found' + within;
        detail    = 'No stop' + within + ' in the statewide stop data (CDOT, ' +
                    'agency feeds and OpenStreetMap). A new or seasonal stop ' +
                    'can be missing, so check the transit agency\'s map before ' +
                    'ruling out ' + QAP_TOD.section + ' points.' + disclosure;
      }
      todContent.innerHTML =
        '<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">' +
          '<span style="display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:50%;' +
          'background:' + iconColor + ';color:#fff;font-size:.85rem;font-weight:700">' +
          iconSym + '</span>' +
          '<span style="font-weight:600;font-size:.95rem">' + headline + '</span>' +
        '</div>' +
        '<div style="font-size:.82rem;color:var(--muted);line-height:1.45">' + detail + '</div>';
    }

    return count;
  }

  /* ── Buffer selector ─────────────────────────────────────────────── */
  function bindBufferSelect() {
    var sel = el('pmaBufferSelect');
    if (!sel) return;
    // #1160: sync module state to whatever the HTML marks as selected, so
    // programmatic runAnalysis() calls (no change event) use the same
    // default the UI displays.
    bufferMiles = parseInt(sel.value, 10) || bufferMiles;
    sel.addEventListener('change', function () {
      bufferMiles = parseInt(sel.value, 10) || 3;
      if (siteLatLng) {
        // Same point, new buffer: a centroid stays a centroid.
        placeSiteMarker(siteLatLng.lat, siteLatLng.lon, { jurisdictionCentroid: !!_jurisdictionCentroid, transient: !!window.CohoSiteTransient });
        runAnalysis(siteLatLng.lat, siteLatLng.lon);
      }
    });
  }

  /* ── Re-run button + screening-tool acknowledgement modal ────────── */
  // User-trust intervention from methodology-gaps recommendation
  // (#860 cross-cutting). The "Screening tool only" disclaimers in
  // the page intro + Site Score area get tuned-out after a few
  // sessions. Showing a one-time modal on the first Run Analysis
  // click each 30 days forces a conscious acknowledgement before
  // confident-looking numbers appear. localStorage-gated so it's
  // not annoying — fires once per browser per month.
  var PMA_ACK_KEY = 'pma.screeningAck.v1';
  var PMA_ACK_TTL_MS = 30 * 24 * 60 * 60 * 1000;  // 30 days

  function _pmaAckRecent() {
    try {
      var raw = localStorage.getItem(PMA_ACK_KEY);
      if (!raw) return false;
      var t = parseInt(raw, 10);
      if (!Number.isFinite(t)) return false;
      return (Date.now() - t) < PMA_ACK_TTL_MS;
    } catch (_) { return true; /* localStorage blocked → don't nag */ }
  }

  function _showPmaAckModal(onAccept) {
    var existing = document.getElementById('pmaAckModal');
    if (existing) existing.remove();

    var overlay = document.createElement('div');
    overlay.id = 'pmaAckModal';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'pmaAckTitle');
    overlay.style.cssText =
      'position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:9999;' +
      'display:flex;align-items:center;justify-content:center;padding:1rem;';

    overlay.innerHTML =
      '<div style="background:var(--card,#fff);color:var(--text,#1a1a2e);' +
        'border:1px solid var(--border,#ddd);border-radius:8px;max-width:520px;' +
        'box-shadow:0 8px 32px rgba(0,0,0,.25);padding:1.25rem 1.5rem;line-height:1.55;">' +
        '<h2 id="pmaAckTitle" style="margin:0 0 .6rem;font-size:1.1rem;color:var(--warn,#d97706);">' +
          '⚠ Screening tool — not a market study' +
        '</h2>' +
        '<p style="margin:0 0 .6rem;font-size:.92rem;">' +
          'The PMA analysis you\'re about to run uses public data (ACS, HUD CHAS, ' +
          'HUD LIHTC, LEHD, FRED) to score sites for early-stage screening. The numbers ' +
          'will look confident and specific, but they are not a substitute for:' +
        '</p>' +
        '<ul style="margin:0 0 .65rem 1.25rem;font-size:.88rem;">' +
          '<li>A CHFA-required third-party market study (deals ≥60 units)</li>' +
          '<li>Lender underwriting or syndicator pre-screening</li>' +
          '<li>Site-specific due diligence (traffic, schools, environmental)</li>' +
        '</ul>' +
        '<p style="margin:0 0 1rem;font-size:.88rem;color:var(--muted,#666);">' +
          'See the "When to commission a professional market study" card below the ' +
          'analysis for escalation triggers.' +
        '</p>' +
        '<div style="display:flex;gap:.5rem;justify-content:flex-end;align-items:center;">' +
          '<span style="font-size:.8125rem;color:var(--faint,#888);margin-right:auto;">' +
            'Shown once every 30 days per browser.' +
          '</span>' +
          '<button type="button" id="pmaAckAccept" ' +
            'style="padding:.45rem 1.1rem;background:var(--accent,#096e65);' +
            'color:var(--on-accent,#fff);border:none;border-radius:6px;font-weight:600;cursor:pointer;">' +
            'I understand — run the screening' +
          '</button>' +
        '</div>' +
      '</div>';

    document.body.appendChild(overlay);
    var btn = overlay.querySelector('#pmaAckAccept');
    btn.addEventListener('click', function () {
      try { localStorage.setItem(PMA_ACK_KEY, String(Date.now())); } catch (_) {}
      overlay.remove();
      if (typeof onAccept === 'function') onAccept();
    });
    // Focus accept button for keyboard users
    setTimeout(function () { try { btn.focus(); } catch (_) {} }, 0);
  }

  function _runAnalysisWithAck() {
    if (!siteLatLng) return;
    if (_pmaAckRecent()) {
      runAnalysis(siteLatLng.lat, siteLatLng.lon);
    } else {
      _showPmaAckModal(function () {
        runAnalysis(siteLatLng.lat, siteLatLng.lon);
      });
    }
  }

  function bindRunBtn() {
    var btn = el('pmaRunBtn');
    if (!btn) return;
    btn.addEventListener('click', _runAnalysisWithAck);
  }

  function bindCommuteShapedToggle() {
    var cb = _commuteShapedToggle();
    if (!cb) return;
    cb.addEventListener('change', function () {
      if (!cb.checked) {
        _setCommuteShapedWarning('');
        if (siteLatLng) runAnalysis(siteLatLng.lat, siteLatLng.lon);
        return;
      }
      _setCommuteShapedWarning('Loading commute-shaped PMA data…');
      _loadCommuteShapedModule().then(function (mod) {
        return mod && typeof mod.loadInputs === 'function' ? mod.loadInputs() : null;
      }).then(function () {
        var st = window.PMACommuteShaped && window.PMACommuteShaped.getState
          ? window.PMACommuteShaped.getState()
          : null;
        if (st && st.blocked) {
          _blockCommuteShaped(st.warning);
        } else {
          _setCommuteShapedWarning('');
        }
        if (siteLatLng) runAnalysis(siteLatLng.lat, siteLatLng.lon);
      }).catch(function (err) {
        _blockCommuteShaped((err && err.message) || 'Commute-shaped PMA data unavailable');
        if (siteLatLng) runAnalysis(siteLatLng.lat, siteLatLng.lon);
      });
    });
  }

  /* ── CSV / JSON export ───────────────────────────────────────────── */
  /**
   * Serialize the last PMA analysis result into a structured object
   * suitable for downstream re-analysis. Pulls from `lastResult` (the
   * runAnalysis composite) plus the per-section data the controller
   * collects. Falls back gracefully when fields aren't populated.
   */
  function _buildPmaReportData() {
    var r = lastResult || {};
    var bufferM = r.bufferMiles || bufferMiles || 3;
    var acs = r.acs || {};
    var dims = r.dimensions || {};
    var dimAvail = r.dimensionDataAvailable || {};
    var coverage = r.pmaDataCoverage || {};
    var fundingContext = window.FundingContextCard && typeof window.FundingContextCard.buildContext === 'function'
      ? window.FundingContextCard.buildContext(_softFundingStatus, {
          surface: 'pma',
          countyFips: _dominantCountyFromResult(r),
          executionType: '9%',
          useCase: 'multifamily-new-construction'
        })
      : null;
    return {
      exportedAt:  new Date().toISOString(),
      generatedBy: 'COHO Analytics Market Analysis (PMA) Export',
      disclaimer:  'Screening tool only. PMA score is a public-data screening signal, not a substitute for a CHFA-required market study. The default mode is circular buffer; commute-shaped PMA is beta and opt-in. Known limits are listed on the Methods page (cohoanalytics.com/methods.html).',
      vintages: {
        acs:  r.acsVintageLabel || _acsVintageLabel(),
        chas: 'HUD CHAS 2018-2022',
        lehd: 'LEHD WAC 2024',
        fmr:  'HUD FMR FY2027',
        lihtc:'HUD LIHTC Database (most recent quarterly)'
      },
      site: {
        latitude:    r.lat,
        longitude:   r.lon,
        bufferMiles: bufferM,
        boundaryMethod: r.commuteShapedPma && r.commuteShapedPma.enabled
          ? 'commute-shaped PMA beta (LODES OD workplace-anchored extension)'
          : 'circular buffer (screening simplification)',
        pmaMode: r.commuteShapedPma && r.commuteShapedPma.enabled
          ? r.commuteShapedPma.mode_label
          : 'Circular buffer PMA',
        commuteShapedPma: r.commuteShapedPma || {
          enabled: false,
          mode_label: 'Circular buffer PMA',
          scoring_effect: 'off'
        },
        tractsInBuffer: r.tractCount,
        tractGeoids:    (r._tractIds || []).slice(0, 50),
        barrierAware: r.barrierAware || {
          enabled: false,
          mode_label: 'Barrier-aware downweight off'
        },
        commuteContextOverlay: r.commuteContextOverlay || {
          enabled: false,
          mode_label: 'Commute context overlay off'
        },
        fundingContext: fundingContext ? {
          mode_label: 'Jurisdiction funding context — disclosure only',
          use_case: fundingContext.meta && fundingContext.meta.useCase,
          program_count: fundingContext.programs.length,
          program_ids: fundingContext.programs.map(function (p) { return p.id; }),
          scoring_effect: 'none'
        } : null
      },
      overall: {
        score:      r.overall,
        tier:       (function () { try { return scoreTier(r.overall).label; } catch (e) { return null; } })(),
        // Confidence is an object in some result shapes ({ label, score }
        // or { level, reasons }). Serialize defensively so CSV doesn't
        // render "[object Object]" — prefer label, then level, then score.
        confidence: (function () {
          var c = r.confidence;
          if (c == null) return null;
          if (typeof c === 'string' || typeof c === 'number') return c;
          if (typeof c === 'object') return c.label || c.level || c.score || JSON.stringify(c).slice(0, 60);
          return String(c);
        })()
      },
      dimensions: {
        demand:           dims.demand,
        captureRisk:      dims.captureRisk,
        rentPressure:     dims.rentPressure,
        marketTightness:  dims.marketTightness,
        workforce:        dims.workforce
      },
      dimensionDataAvailable: {
        demand:           !!dimAvail.demand,
        captureRisk:      !!dimAvail.captureRisk,
        rentPressure:     !!dimAvail.rentPressure,
        marketTightness:  !!dimAvail.marketTightness,
        workforce:        !!dimAvail.workforce
      },
      dataCoverage: coverage,
      acsAggregates: {
        totalHouseholds:   acs.total_hh,
        renterHouseholds:  acs.renter_hh,
        renterShare:       (acs.total_hh && acs.renter_hh) ? +(acs.renter_hh / acs.total_hh * 100).toFixed(1) : null,
        costBurdenRate:    acs.cost_burden_rate,
        medianGrossRent:   acs.median_gross_rent,
        medianGrossRentExcludedTracts: acs.median_gross_rent_excluded_tracts || 0,
        medianHhIncome:    acs.median_hh_income,
        medianHhIncomeExcludedTracts:  acs.median_hh_income_excluded_tracts || 0,
        vacancyRate:       acs.vacancy_rate
      },
      supply: {
        lihtcProjectsInBuffer: r.lihtcCount,
        lihtcUnitsInBuffer:    r.lihtcUnits,
        otherAssistedProjectsInBuffer: r.otherAssistedCount,
        otherAssistedUnitsInBuffer:    r.otherAssistedUnits,
        affordableProjectsInBuffer:    r.affordableCount,
        affordableUnitsInBuffer:       r.affordableUnits,
        projectsWithoutUnitCount:      r.affordableUnitsUnknownCount,
        affordableUnitsUnavailableReason: r.affordableUnitsUnavailableReason,
        projectsCountedAtTotalUnits:   r.affordableUnitsFallbackCount,
        affordableUnitsFallbackReason: r.affordableUnitsFallbackReason,
        duplicateRecordsRemoved:       r.affordableDuplicatesRemoved,
        affordableDuplicatesReason:    r.affordableDuplicatesReason,
        prop123ProjectsInBuffer: r.prop123Count
      },
      // The rate and the count it divides by travel together (F3). The key
      // is kept for existing consumers; `measure` names what it is: existing
      // affordable units ÷ qualified renters, not a capture rate.
      captureRate: (function () {
        var den = captureDenominator(r);
        return {
          measure: MEASURE_NAMES.penetration,
          existingPct: den && Number.isFinite(r.capture) ? +(r.capture * 100).toFixed(1) : null,
          denominator: den ? den.value : null,
          denominatorSource: den ? den.source : null,
          denominatorLabel: den ? den.label : null
        };
      })(),
      summaryFromCard: (function () {
        var sumGet = function (id) { var e = document.getElementById(id); return e ? e.textContent.trim() : null; };
        return {
          boundary:   sumGet('pmaSumBoundary'),
          commuteContext: sumGet('pmaSumCommuteContext'),
          tracts:     sumGet('pmaSumTracts'),
          units:      sumGet('pmaSumUnits'),
          renters:    sumGet('pmaSumRenters'),
          transit:    sumGet('pmaSumTransit'),
          grocery:    sumGet('pmaSumGrocery'),
          healthcare: sumGet('pmaSumHealthcare'),
          school:     sumGet('pmaSumSchool'),
          park:       sumGet('pmaSumPark'),
          workplaces: sumGet('pmaSumWorkplaces')
        };
      })(),
      // Where the market area's working residents work (LODES primary jobs). Context only:
      // it adds no demand and changes no score.
      workplaces: lastResult.workplaces || null
    };
  }

  function _pmaTriggerDownload(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 100);
  }

  function _pmaCsvEscape(v) {
    if (v == null) return '';
    var s = String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  // The Sources and About metadata every table download on the site carries
  // (js/components/table-export.js), read from the source inventory. Null
  // when the page has not loaded that component.
  function _describePmaReport(d) {
    var TX = window.TableExport;
    var reports = window.TableExportRegistry && window.TableExportRegistry.reports;
    var entry = reports && reports['pma-site-analysis'];
    if (!TX || typeof TX.describe !== 'function' || !entry) return null;
    var s = d.site || {};
    return TX.describe({
      title: entry.title,
      description: entry.description,
      sources: entry.sources,
      notes: entry.notes,
      selection: [
        ['Site', s.latitude != null && s.longitude != null ? s.latitude + ', ' + s.longitude : null],
        ['Market area', s.pmaMode],
        ['Buffer (miles)', s.bufferMiles]
      ]
    }).catch(function () { return null; });
  }

  function exportPmaCsv() {
    if (!lastResult) {
      alert('Run an analysis first, then download the CSV.');
      return;
    }
    var d = _buildPmaReportData();
    var fmtNum = function (n) { return (n == null) ? '' : (+n).toLocaleString('en-US'); };
    var fmtPct = function (n) { return (n == null) ? '' : (+n).toFixed(1) + '%'; };
    var s = d.site, ov = d.overall, dim = d.dimensions, av = d.dimensionDataAvailable;
    var ag = d.acsAggregates, sp = d.supply, sc = d.summaryFromCard, dq = d.dataCoverage, v = d.vintages;
    var rows = [
      ['Field', 'Value'],
      ['Report Type', 'PMA Site Analysis'],
      ['Generated By', d.generatedBy],
      ['Exported At', d.exportedAt],
      ['Disclaimer', d.disclaimer],
      ['', ''],
      ['SECTION', 'Site'],
      ['Latitude', s.latitude],
      ['Longitude', s.longitude],
      ['Buffer (miles)', s.bufferMiles],
      ['PMA Mode', s.pmaMode],
      ['Boundary Method', s.boundaryMethod],
      ['Commute-Shaped PMA', s.commuteShapedPma && s.commuteShapedPma.mode_label],
      ['Commute-Shaped Disclosure', s.commuteShapedPma && s.commuteShapedPma.disclosure],
      ['Commute-Shaped Extension Tracts', s.commuteShapedPma && (s.commuteShapedPma.extension_tracts || []).join('; ')],
      ['Commute-Shaped Calibration Source', s.commuteShapedPma && s.commuteShapedPma.calibration_source],
      ['Barrier-Aware Mode', s.barrierAware && s.barrierAware.mode_label],
      ['Barrier-Aware Warning', s.barrierAware && s.barrierAware.warning],
      ['Barrier Inventory Vintage', s.barrierAware && s.barrierAware.inventory_vintage],
      ['Barrier Multiplier Source', s.barrierAware && s.barrierAware.multiplier_source],
      ['Commute Context Overlay', s.commuteContextOverlay && s.commuteContextOverlay.mode_label],
      ['Commute Context Disclosure', s.commuteContextOverlay && s.commuteContextOverlay.legend],
      ['Funding Context Mode', s.fundingContext && s.fundingContext.mode_label],
      ['Funding Context Use Case', s.fundingContext && s.fundingContext.use_case],
      ['Funding Context Program Count', s.fundingContext && s.fundingContext.program_count],
      ['Funding Context Program IDs', s.fundingContext && (s.fundingContext.program_ids || []).join('; ')],
      ['Funding Context Scoring Effect', s.fundingContext && s.fundingContext.scoring_effect],
      ['ACS Tracts in Buffer', s.tractsInBuffer],
      ['Tract GEOIDs (first 50)', (s.tractGeoids || []).join('; ')],
      ['', ''],
      ['SECTION', 'Data Vintages'],
      ['ACS',   v.acs],
      ['CHAS',  v.chas],
      ['LEHD',  v.lehd],
      ['FMR',   v.fmr],
      ['LIHTC', v.lihtc],
      ['', ''],
      ['SECTION', 'Overall Score'],
      ['Score (0-100)', ov.score],
      ['Tier',          ov.tier],
      ['Confidence',    ov.confidence],
      ['', ''],
      ['SECTION', 'Dimension Scores (0-100)'],
      ['Demand',           dim.demand],
      ['Capture Risk',     dim.captureRisk],
      ['Rent Pressure',    dim.rentPressure],
      ['Market Tightness', dim.marketTightness],
      ['Workforce',        dim.workforce],
      ['', ''],
      ['SECTION', 'Dimension Data Availability'],
      ['Demand',           String(av.demand)],
      ['Capture Risk',     String(av.captureRisk)],
      ['Rent Pressure',    String(av.rentPressure)],
      ['Market Tightness', String(av.marketTightness)],
      ['Workforce',        String(av.workforce)],
      ['', ''],
      ['SECTION', 'ACS Aggregates (sum over buffer tracts)'],
      ['Total Households',     fmtNum(ag.totalHouseholds)],
      ['Renter Households',    fmtNum(ag.renterHouseholds)],
      ['Renter Share',         fmtPct(ag.renterShare)],
      ['Cost-Burden Rate',     fmtPct(ag.costBurdenRate)],
      // An average of tract medians: whole dollars, as on screen.
      ['Median Gross Rent',    ag.medianGrossRent != null ? '$' + fmtNum(Math.round(ag.medianGrossRent)) : ''],
      ['Tracts Left Out of Median Rent (no published median)', fmtNum(ag.medianGrossRentExcludedTracts || 0)],
      ['Median Household Income', ag.medianHhIncome != null ? '$' + fmtNum(Math.round(ag.medianHhIncome)) : ''],
      ['Tracts Left Out of Median Income (no published median)', fmtNum(ag.medianHhIncomeExcludedTracts || 0)],
      ['Vacancy Rate',         fmtPct(ag.vacancyRate)],
      ['', ''],
      ['SECTION', 'Existing Affordable Supply in Buffer'],
      ['LIHTC Projects',       fmtNum(sp.lihtcProjectsInBuffer)],
      ['LIHTC Income-Restricted Units', fmtNum(sp.lihtcUnitsInBuffer)],
      ['Other Assisted Projects (HUD MF / USDA RD / PBV / preservation)', fmtNum(sp.otherAssistedProjectsInBuffer)],
      ['Other Assisted Units', fmtNum(sp.otherAssistedUnitsInBuffer)],
      ['Existing Affordable Projects', fmtNum(sp.affordableProjectsInBuffer)],
      ['Existing Affordable Units', fmtNum(sp.affordableUnitsInBuffer)],
      ['Projects Without Unit Count', fmtNum(sp.projectsWithoutUnitCount)],
      ['Unit Count Note', sp.affordableUnitsUnavailableReason || ''],
      ['Projects Counted at Total Units', fmtNum(sp.projectsCountedAtTotalUnits)],
      ['Total-Units Note', sp.affordableUnitsFallbackReason || ''],
      ['Duplicate Records Removed', fmtNum(sp.duplicateRecordsRemoved)],
      ['Duplicate Note', sp.affordableDuplicatesReason || ''],
      ['Prop 123 Projects',    fmtNum(sp.prop123ProjectsInBuffer)],
      ['', ''],
      ['SECTION', 'PMA Site Summary Card'],
      ['Boundary',    sc.boundary],
      ['Census Tracts', sc.tracts],
      ['Housing Units in Buffer', sc.units],
      ['Rental Households',       sc.renters],
      ['Nearest Transit',    sc.transit],
      ['Nearest Full Grocery Store', sc.grocery],
      ['Nearest Clinic or Hospital', sc.healthcare],
      ['Nearest School',     sc.school],
      ['Nearest Park',       sc.park],
      ['Where Residents Work (context, no score effect)', sc.workplaces],
      ['', ''],
      ['SECTION', 'Data Coverage Diagnostic (per dimension)'],
      ['Demand',           dq.demand || ''],
      ['Capture Risk',     dq.capture_risk || ''],
      ['Rent Pressure',    dq.rent_pressure || ''],
      ['Market Tightness', dq.market_tightness || ''],
      ['Workforce',        dq.workforce || '']
    ];
    var coord = (s.latitude != null && s.longitude != null)
      ? '_' + s.latitude.toFixed(4) + '_' + s.longitude.toFixed(4)
      : '';
    function finish(meta) {
      var all = meta ? rows.concat([['', '']], meta.fieldRows) : rows;
      var csv = all.map(function (r) {
        return r.map(_pmaCsvEscape).join(',');
      }).join('\n');
      var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      _pmaTriggerDownload(blob, 'pma-site-analysis' + coord + '.csv');
    }
    var pending = _describePmaReport(d);
    if (pending) return pending.then(finish);
    finish(null);
  }

  function exportPmaJson() {
    if (!lastResult) {
      alert('Run an analysis first, then download the JSON.');
      return;
    }
    var d = _buildPmaReportData();
    var blob = new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' });
    var coord = (d.site.latitude != null && d.site.longitude != null)
      ? '_' + d.site.latitude.toFixed(4) + '_' + d.site.longitude.toFixed(4)
      : '';
    _pmaTriggerDownload(blob, 'pma-site-analysis' + coord + '.json');
  }

  function bindPmaExportButtons() {
    var csvBtn = el('pmaExportCsvBtn');
    if (csvBtn) csvBtn.addEventListener('click', exportPmaCsv);
    var jsonBtn = el('pmaExportJsonBtn');
    if (jsonBtn) jsonBtn.addEventListener('click', exportPmaJson);
  }

  /* ── AMI mix inputs ─────────────────────────────────────────────── */
  // Three-state unit-mix integrity check (matches Deal Calculator pattern):
  //   sum > total   → HARD ERROR (red): physically impossible — block sim output.
  //   sum < total   → Informational (blue): diff is unrestricted market-rate units.
  //   sum === total → Hidden: all clear.
  // Returns { valid: bool, total: int, amiSum: int, unrestricted: int }.
  function validateUnitMix() {
    var total = parseInt((el('pmaProposedUnits') || {}).value, 10) || 0;
    var amiSum = ['pmaAmi30','pmaAmi40','pmaAmi50','pmaAmi60','pmaAmi70','pmaAmi80','pmaAmi90','pmaAmi110','pmaAmi120']
      .reduce(function (acc, id) {
        return acc + (parseInt((el(id) || {}).value, 10) || 0);
      }, 0);
    var warnEl = el('pma-units-sync-warn');
    var valid = true;
    if (warnEl) {
      if (total > 0 && amiSum > total) {
        // HARD ERROR — AMI tiers exceed total
        // Theme colours, so the note reads in dark mode too (paul, 6 Dec 2026).
        warnEl.style.background = 'var(--bad-dim, #fee2e2)';
        warnEl.style.border = '1px solid color-mix(in oklab, var(--card, #fff) 55%, var(--bad, #b91c1c) 45%)';
        warnEl.style.color = 'var(--text, #1f2937)';
        warnEl.innerHTML =
          '❌ <strong>AMI-tier units (' + amiSum + ') exceed Total Units (' + total +
          ').</strong> Each AMI tier is a subset of the total — they cannot sum to more ' +
          'than the total. Reduce one or more tier inputs, or increase Total proposed units.';
        warnEl.hidden = false;
        valid = false;
      } else if (total > 0 && amiSum > 0 && amiSum < total) {
        // INFORMATIONAL — diff is unrestricted market-rate units
        var unrestricted = total - amiSum;
        warnEl.style.background = 'var(--info-dim, #eff6ff)';
        warnEl.style.border = '1px solid color-mix(in oklab, var(--card, #fff) 55%, var(--info, #2563eb) 45%)';
        warnEl.style.color = 'var(--text, #1f2937)';
        warnEl.innerHTML =
          'ℹ <strong>' + unrestricted + ' unrestricted market-rate unit' +
          (unrestricted === 1 ? '' : 's') + '</strong> ' +
          '(Total ' + total + ' − AMI-tier sum ' + amiSum + '). ' +
          'These have no AMI restriction. If you meant all units to be tier-restricted, ' +
          'increase a tier or reduce Total proposed units.';
        warnEl.hidden = false;
      } else {
        warnEl.hidden = true;
      }
    }
    return {
      valid: valid,
      total: total,
      amiSum: amiSum,
      unrestricted: Math.max(0, total - amiSum)
    };
  }

  function bindAmiInputs() {
    ['pmaProposedUnits','pmaAmi30','pmaAmi40','pmaAmi50','pmaAmi60','pmaAmi70','pmaAmi80','pmaAmi90','pmaAmi110','pmaAmi120'].forEach(function (id) {
      var inp = el(id);
      if (!inp) return;
      inp.addEventListener('input', function () {
        validateUnitMix();
        if (lastResult) updateSimulator(lastResult);
      });
    });
    BEDROOM_INPUTS.forEach(function (id) {
      var box = el(id);
      if (box) box.addEventListener('change', function () {
        if (!lastResult) return;
        updateSimulator(lastResult);
        _announceSimulator();
      });
    });
    // Run once on load so any default values are validated.
    validateUnitMix();
  }

  /* ── Export ─────────────────────────────────────────────────────── */
  function exportJson(download) {
    if (!lastResult) return;
    var result = Object.assign({}, lastResult);
    var SP = window.SubjectProject, limits = window.ChfaRentLimits;
    // Capture the subject at click time, before waiting for the shared table.
    var subject = SP && typeof SP.get === 'function' ? SP.get() : null;
    function finish(schedule) {
      result.rentSchedule = schedule;
      if (download !== false) {
        var blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'pma-result.json';
        a.click();
      }
      return result;
    }
    if (!subject || !limits || !SP.loadChfa) return finish({ unavailableReason: 'subject_project_unavailable' });
    return SP.loadChfa().then(function (table) {
      return finish(limits.rentSchedule(subject, { chfaTable: table }));
    }, function () {
      return finish({ unavailableReason: 'chfa_table_unavailable' });
    });
  }

  function exportCsv() {
    if (!lastResult) return;
    var exported = exportJson(false);
    function download(r) {
      var d = r.dimensions;
      var rows = [
        ['field', 'value'],
        ['overall_score', r.overall],
        ['tier', scoreTier(r.overall).label],
        ['lat', r.lat],
        ['lon', r.lon],
        ['buffer_miles', r.bufferMiles],
        ['pma_mode', r.commuteShapedPma && r.commuteShapedPma.enabled ? r.commuteShapedPma.mode_label : 'Circular buffer PMA'],
        ['commute_shaped_disclosure', r.commuteShapedPma ? (r.commuteShapedPma.disclosure || '') : ''],
        ['commute_shaped_extension_tracts', r.commuteShapedPma ? ((r.commuteShapedPma.extension_tracts || []).join(';')) : ''],
        ['commute_context_overlay', r.commuteContextOverlay ? r.commuteContextOverlay.mode_label : 'Commute context overlay off'],
        ['commute_context_disclosure', r.commuteContextOverlay ? r.commuteContextOverlay.legend : ''],
        ['tract_count', r.tractCount],
        ['renter_hh', r.acs.renter_hh],
        ['cost_burden_rate', r.acs.cost_burden_rate],
        ['median_gross_rent', r.acs.median_gross_rent == null ? '' : r.acs.median_gross_rent],
        ['median_gross_rent_excluded_tracts', r.acs.median_gross_rent_excluded_tracts || 0],
        ['median_hh_income', r.acs.median_hh_income == null ? '' : r.acs.median_hh_income],
        ['median_hh_income_excluded_tracts', r.acs.median_hh_income_excluded_tracts || 0],
        ['vacancy_rate', r.acs.vacancy_rate],
        ['lihtc_count', r.lihtcCount],
        ['lihtc_units', r.lihtcUnits],
        ['other_assisted_count', r.otherAssistedCount],
        ['other_assisted_units', r.otherAssistedUnits],
        ['affordable_count', r.affordableCount],
        ['affordable_units', r.affordableUnits],
        ['affordable_units_unknown_projects', r.affordableUnitsUnknownCount],
        ['affordable_units_total_units_fallback_projects', r.affordableUnitsFallbackCount],
        ['affordable_duplicates_removed', r.affordableDuplicatesRemoved],
        ['capture_rate_measure', MEASURE_NAMES.penetration],
        ['capture_rate', captureDenominator(r) ? r.capture : ''],
        ['capture_rate_denominator', captureDenominator(r) ? captureDenominator(r).value : ''],
        ['capture_rate_denominator_source', captureDenominator(r) ? captureDenominator(r).source : ''],
        ['dim_demand', d.demand],
        ['dim_capture_risk', d.captureRisk],
        ['dim_rent_pressure', d.rentPressure],
        ['dim_land_supply', d.landSupply],
        ['dim_workforce', d.workforce],
        ['confidence_score', r.confidence ? r.confidence.score : ''],
        ['confidence_level', r.confidence ? r.confidence.level : ''],
        ['confidence_completeness', r.confidence ? r.confidence.factors.completeness : ''],
        ['confidence_freshness', r.confidence ? r.confidence.factors.freshness : ''],
        ['confidence_lihtc_coverage', r.confidence ? r.confidence.factors.lihtcCoverage : ''],
        ['confidence_sample_size', r.confidence ? r.confidence.factors.sampleSize : ''],
        ['confidence_buffer_depth', r.confidence ? r.confidence.factors.bufferDepth : '']
      ];
      var schedule = r.rentSchedule;
      if (schedule.rows) {
        schedule.rows.forEach(function (row) { rows.push(['rent_schedule.row.' + row.rowNumber, JSON.stringify(row)]); });
        rows.push(['rent_schedule.totals', JSON.stringify(schedule.totals)]);
        rows.push(['rent_schedule.sources', JSON.stringify(schedule.sourceMeta)]);
        rows.push(['rent_schedule.unavailable_reason', schedule.totals.unavailableReason || schedule.totals.effectiveRentUnavailableReason || '']);
      } else rows.push(['rent_schedule.unavailable_reason', schedule.unavailableReason]);
      function finish(meta) {
        var all = meta ? rows.concat([['', '']], meta.fieldRows) : rows;
        var csv = all.map(function (row) { return row.map(function (value) {
          var text = value == null ? '' : String(value);
          return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
        }).join(','); }).join('\n');
        var blob = new Blob([csv], { type: 'text/csv' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'pma-result.csv';
        a.click();
      }
      var pending = _describePmaReport({ site: {
        latitude: r.lat, longitude: r.lon, bufferMiles: r.bufferMiles,
        pmaMode: r.commuteShapedPma && r.commuteShapedPma.enabled ? r.commuteShapedPma.mode_label : 'Circular buffer PMA'
      } });
      if (pending) return pending.then(finish);
      finish(null);
    }
    return exported && typeof exported.then === 'function' ? exported.then(download) : download(exported);
  }

  function exportWithFullMetadata() {
    if (!lastResult) return;
    var ENH = window.PMAEnhancements;
    if (!ENH) { exportJson(); return; }
    // Use the JSON export's click-time subject snapshot and shared table load.
    var exported = exportJson(false);
    var quality = lastQuality, scenarios = lastScenarios;
    var benchmark = lastBenchmark, pipeline = lastPipeline;
    function download(result) {
      var payload = ENH.exportWithMetadata(result, quality, scenarios, benchmark, pipeline);
      var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'pma-result-full-' + new Date().toISOString().slice(0, 10) + '.json';
      a.click();
    }
    return exported && typeof exported.then === 'function' ? exported.then(download) : download(exported);
  }

  function bindExport() {
    var jsonBtn = el('pmaExportJson');
    var csvBtn  = el('pmaExportCsv');
    var metaBtn = el('pmaExportMeta');
    if (jsonBtn) jsonBtn.addEventListener('click', exportJson);
    if (csvBtn)  csvBtn.addEventListener('click', exportCsv);
    if (metaBtn) metaBtn.addEventListener('click', exportWithFullMetadata);
  }

  /* ── Data loading ───────────────────────────────────────────────── */
  function loadData() {
    var DS = window.DataService;
    if (!DS) { console.error('[market-analysis] DataService not available'); return Promise.reject(new Error('DataService missing')); }
    // Load Prop 123 jurisdictions in parallel (non-fatal if unavailable)
    DS.getJSON(DS.baseData('policy/prop123_jurisdictions.json')).then(function (data) {
      var list = (data && data.jurisdictions) ? data.jurisdictions : (Array.isArray(data) ? data : []);
      prop123Jurisdictions = list;
    }).catch(function () { /* optional data — ignore errors */ });

    // Load reference projects for benchmarking (non-fatal)
    DS.getJSON(DS.baseData('market/reference-projects.json')).then(function (data) {
      referenceProjects = data || null;
    }).catch(function () { /* optional — ignore errors */ });
    // Applications CHFA did not fund, scored the same way, so the peer set is not winners-only (non-fatal)
    DS.getJSON(DS.baseData('market/unfunded-application-points.json')).then(function (data) {
      unfundedApplications = data || null;
    }).catch(function () { /* optional — ignore errors */ });

    // Load each file individually so we can report specific failures
    var WORKFLOW_HINT = 'please try again later; the next scheduled data build restores it.';

    function fetchFile(path) {
      return DS.getJSON(DS.baseData(path)).catch(function (e) {
        return { _loadError: true, _missing: true, _msg: e && e.message };
      });
    }

    return Promise.all([
      fetchFile('market/tract_centroids_co.json'),
      fetchFile('market/acs_tract_metrics_co.json'),
      fetchFile('market/pma_tract_display_geometry.geojson'),
      (window.HudLihtc ? window.HudLihtc.load() : fetchFile('market/hud_lihtc_co.geojson')).catch(function (e) {
        return { _loadError: true, _missing: true, _msg: e && e.message };
      }),
      (window.PMABarrierAware && window.PMABarrierAware.isEnabled && window.PMABarrierAware.isEnabled() &&
       typeof window.PMABarrierAware.loadInputs === 'function'
        ? window.PMABarrierAware.loadInputs()
        : Promise.resolve(null)),
      // CHFA-style qualified renters (tract CHAS tiers + PUMA size/income
      // mix) and CHFA's 2026 limits for the rent floor. Loaded before the
      // page is ready, so no analysis runs on the fallback by accident.
      // Without either file the capture rate uses the county CHAS share.
      fetchFile('market/chfa_renter_demand_co.json'),
      fetchFile('chfa-income-rent-limits-2026.json'),
      // LODES job counts for the workforce dimension, for the same reason.
      // Loaded after the page was ready, a deep-linked analysis often ran
      // first and scored workforce without them, so one link read 63 on one
      // load and 65 on the next.
      window.LodesCommute ? window.LodesCommute.loadMetrics().catch(function () { return null; }) : Promise.resolve(null),
      // HUD's county 4-person AMI (js/data-connectors/hud-fmr.js) for the rent-pressure and workforce dimensions
      // (_getCountyAmi). The copy of the Deal Calculator this page used to draw loaded it as it started; the page
      // now links to the calculator (24 Nov 2026), so it loads it here, before the page is ready, as above.
      window.HudFmr && typeof window.HudFmr.load === 'function' ? window.HudFmr.load().catch(function () { return null; }) : Promise.resolve(null),
      // Published renter household sizes by tract (ACS B25009), matched by
      // the CHFA count. Without it the count uses the regional sizes as they are.
      fetchFile('market/acs_tract_renter_household_size_co.json').catch(function () { return null; }),
      // Homes by town and tract, and each town's box, for where a tract's homes are (tractBufferShare).
      // Optional: without them each tract counts by its land share inside the circle, as before.
      fetchFile('market/census2020-place-tract-housing-co.json'),
      fetchFile('market/place_extents_co.json')
    ]).then(function (results) {      var statusParts = [];

      var tractData = results[0];
      if (tractData && tractData._loadError) {
        statusParts.push('Tract centroid data missing — ' + WORKFLOW_HINT);
        tractCentroids = { tracts: [] };
      } else {
        tractCentroids = tractData || { tracts: [] };
        if (!(tractCentroids.tracts || []).length) {
          statusParts.push('Tract centroid data is empty — ' + WORKFLOW_HINT);
        }
      }

      var acsData = results[1];
      if (acsData && acsData._loadError) {
        statusParts.push('ACS tract metrics missing — ' + WORKFLOW_HINT);
        acsMetrics = { tracts: [] };
      } else {
        acsMetrics = acsData || { tracts: [] };
        if (!(acsMetrics.tracts || []).length) {
          statusParts.push('ACS tract metrics empty — ' + WORKFLOW_HINT);
        } else if (window.PMADataCache) {
          // Persist the successfully loaded ACS data globally so subsequent
          // runAnalysis() calls can recover it if the module variable is stale.
          window.PMADataCache.set('acsMetrics', acsMetrics);
          window.PMADataCache.set('tractCentroids', tractData || tractCentroids);
        }
      }

      var geometryData = results[2];
      if (geometryData && geometryData._loadError) {
        tractGeometryIndex = null;
        tractDisplayGeometryData = null;
        statusParts.push('PMA tract geometry missing — using bbox apportionment fallback.');
      } else {
        tractDisplayGeometryData = geometryData;
        tractGeometryIndex = _indexTractGeometry(geometryData);
        if (window.PMADataCache) {
          window.PMADataCache.set('pmaTractGeometryIndex', tractGeometryIndex);
        }
      }

      var lihtcData = results[3];
      barrierAwareInputs = results[4] || null;
      if (lihtcData && lihtcData._loadError) {
        console.warn('[market-analysis] LIHTC data missing:', lihtcData._msg);
        lihtcFeatures = [];
        lihtcLoadError = true;
      } else {
        lihtcFeatures = (lihtcData && lihtcData.features) || [];
        lihtcLoadError = false;
      }

      var demandData = results[5];
      chfaDemand = demandData && !demandData._loadError && demandData.tracts && demandData.pumas ? demandData : null;
      var limitsData = results[6];
      var sizeData = results[9];
      var placeHomesData = results[10], extentData = results[11];
      placeHomesByTract = placeHomesData && !placeHomesData._loadError ? _indexPlaceHomes(placeHomesData) : null;
      placeExtents = extentData && !extentData._loadError && extentData.places ? extentData.places : null;
      chfaSizeIdx = sizeData && !sizeData._loadError && sizeData.tracts ? sizeData.tracts : null;
      chfaLimitsByFips = null;
      if (limitsData && !limitsData._loadError && limitsData.counties) {
        chfaLimitsByFips = {};
        limitsData.counties.forEach(function (c) { if (c && c.fips) chfaLimitsByFips[c.fips] = c; });
      }
      if (!chfaDemand || !chfaLimitsByFips) {
        console.warn('[market-analysis] CHFA renter counts unavailable — capture rate uses the county CHAS share');
      }

      dataLoaded = true;
      // Hide the map loading overlay now that data is ready.
      var mapOverlay = document.getElementById('pmaMapLoadingOverlay');
      if (mapOverlay) mapOverlay.style.display = 'none';
      // Load workforce data connectors in parallel (non-fatal if any fail)
      var workforcePromises = [
        Promise.resolve(), // LODES: loaded with the main data above
        window.CdleJobs      ? window.CdleJobs.loadMetrics().catch(function () {})     : Promise.resolve(),
        window.CdeSchools    ? window.CdeSchools.loadMetrics().catch(function () {})   : Promise.resolve(),
        window.CdotTraffic   ? window.CdotTraffic.loadMetrics().catch(function () {})  : Promise.resolve()
      ];
      Promise.all(workforcePromises).then(function () {
        workforceDataLoaded = true;
      });

      // Load NHPD preservation data: not loaded. data/market/nhpd_co.geojson
      // is a 20-record stub (its own meta says so) whose property names
      // mostly match no CHFA, HUD or USDA record, and fetch_nhpd.py has no
      // working endpoint. Showing those names as nearby subsidized
      // properties with expiry dates would put unverified records in the
      // competitive set, so the connector stays unloaded and coverage
      // reads "unavailable" until a verified NHPD export exists.
      if (window.Nhpd && typeof window.Nhpd.loadInventory === 'function') {
        window.Nhpd.loadInventory(null);
      }
      window.__nhpdLoadPromise = Promise.resolve();

      // Load DOLA county demographics (non-fatal — supplements ACS with more
      // current population/housing estimates from the CO State Demography Office).
      DS.getJSON(DS.baseData('market/dola_demographics_co.json'))
        .then(function (data) {
          if (data && data.counties && !data.meta.error) {
            dolaData = data;
            if (window.PMADataCache) {
              window.PMADataCache.set('dolaData', data);
            }
            console.log('[market-analysis] DOLA data loaded: ' +
              Object.keys(data.counties).length + ' counties (' + (data.meta.year || '?') + ')');
          }
        })
        .catch(function () {
          console.warn('[market-analysis] DOLA demographics unavailable (optional enrichment)');
        });

      // D — Load HUD CHAS AMI-tier renter HH counts. These are the proper
      // LIHTC-eligible-demand denominator for capture-rate calculations
      // (sum of renter HH in tiers ≤30%, 31-50%, 51-80% AMI). Non-fatal:
      // capture-rate falls back to acs.renter_hh if this isn't available.
      DS.getJSON(DS.baseData('hna/chas_affordability_gap.json'))
        .then(function (data) {
          if (data && data.counties) {
            chasData = data;
            if (window.PMADataCache) {
              window.PMADataCache.set('chasData', data);
            }
            console.log('[market-analysis] CHAS loaded: ' +
              Object.keys(data.counties).length + ' counties (vintage ' +
              (data.meta && data.meta.vintage ? data.meta.vintage : '?') + ')');
          }
        })
        .catch(function () {
          console.warn('[market-analysis] CHAS data unavailable — capture rate will use ACS renter_hh denominator');
        });

      // Load OSM amenity seed data into OsmAmenities connector (non-fatal).
      // A site analyzed before the file settles got _pending amenities; fill
      // them in once it loads, or mark them unavailable if it cannot.
      // MAController read OsmAmenities.isLoaded() as false for that run too,
      // so its Neighborhood Access card and access score are re-run for the
      // same site once the amenities are in.
      var settleSiteAmenities = function () {
        // The "What's near this site" block keeps its own copy of the
        // reason: it may be drawn before or after this settles.
        if (amenityUnavailableReason && window.WhatsNear) {
          window.WhatsNear.setPlacesUnavailable(amenityUnavailableReason);
        }
        if (lastResult && lastResult.amenities && lastResult.amenities._pending) {
          lastResult.amenities = siteAmenities(lastResult.lat, lastResult.lon);
          renderPmaSiteSummary(lastResult);
          var MAC = window.MAController;
          if (!lastResult.amenities._unavailable && MAC && typeof MAC.runAnalysis === 'function') {
            var isCentroid = !!(_jurisdictionCentroid &&
              _jurisdictionCentroid.lat === lastResult.lat && _jurisdictionCentroid.lon === lastResult.lon);
            MAC.runAnalysis(lastResult.lat, lastResult.lon, lastResult.bufferMiles,
              { siteSource: isCentroid ? 'jurisdiction_centroid' : 'site' });
          }
        }
      };
      amenityUnavailableReason = null;
      if (window.OsmAmenities && DS) {
        DS.getJSON(DS.baseData('derived/market-analysis/neighborhood_access.json'))
          .then(function (data) {
            var records = data && Array.isArray(data.amenities) ? data.amenities : [];
            if (records.length > 0) {
              window.OsmAmenities.loadAmenities(records);
            } else {
              amenityUnavailableReason = 'the amenity file has no records.';
            }
            settleSiteAmenities();
          })
          .catch(function (e) {
            console.warn('[market-analysis] neighborhood_access.json unavailable:', e && e.message);
            amenityUnavailableReason = 'the amenity file did not load.';
            settleSiteAmenities();
          });
      } else if (window.OsmAmenities) {
        amenityUnavailableReason = 'the data service did not load.';
        settleSiteAmenities();
      }

      // Data quality assessment
      var DQ = window.PMADataQuality;
      if (DQ) {
        lastQuality = DQ.calculateDataQuality(acsMetrics, lihtcFeatures, tractCentroids);
        renderDataQualityBanner(lastQuality, tractData && tractData.meta, lihtcData && lihtcData.meta);
      }

      var hint = el('pmaDataStatus');
      if (statusParts.length > 0) {
        if (hint) hint.textContent = 'Data warning: ' + statusParts.join(' ');
      } else {
        if (hint) hint.textContent = 'Data loaded — click map to begin analysis.';
      }

      var tsEl = el('pmaDataTimestamp');
      if (tsEl) {
        var generated = (tractData && tractData.meta && tractData.meta.generated) || null;
        if (generated) {
          var generatedDate = new Date(generated);
          var generatedLabel = isNaN(generatedDate.getTime())
            ? generated
            : generatedDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
          tsEl.textContent = 'Data as of ' + generatedLabel;
        } else {
          // No stamp in the file is an unknown date, never today's.
          tsEl.textContent = 'Data date unavailable';
        }
      }
    });
  }

  /* ── Data quality banner render ──────────────────────────────────── */
  function renderDataQualityBanner(quality, tractMeta, lihtcMeta) {
    var DQ = window.PMADataQuality;
    var banner = el('pmaDataQualityBanner');
    if (!banner || !DQ || !quality) return;

    // Coverage pills
    var acsEl    = el('pmaQualityAcs');
    var lihtcEl  = el('pmaQualityLihtc');
    var tracksEl = el('pmaQualityTracks');
    if (acsEl)    acsEl.textContent    = 'ACS ' + quality.counts.acs + '/' + quality.thresholds.acs.target;
    if (lihtcEl)  lihtcEl.textContent  = 'LIHTC ' + quality.counts.lihtc + '/' + quality.thresholds.lihtc.target;
    if (tracksEl) tracksEl.textContent = 'Tracts ' + quality.counts.centroids + '/' + quality.thresholds.centroids.target;

    // Color-code coverage pills
    function coverageColor(actual, minimum, target) {
      if (actual >= target)   return 'var(--good)';
      if (actual >= minimum)  return 'var(--warn)';
      return 'var(--bad)';
    }
    if (acsEl)    acsEl.style.color    = coverageColor(quality.counts.acs,       DQ.THRESHOLDS.acs.minimum,       DQ.THRESHOLDS.acs.target);
    if (lihtcEl)  lihtcEl.style.color  = coverageColor(quality.counts.lihtc,     DQ.THRESHOLDS.lihtc.minimum,     DQ.THRESHOLDS.lihtc.target);
    if (tracksEl) tracksEl.style.color = coverageColor(quality.counts.centroids, DQ.THRESHOLDS.centroids.minimum, DQ.THRESHOLDS.centroids.target);

    // Statewide coverage label
    var cov = computeCoverage();
    var covEl = el('pmaStatewideCoverage');
    if (covEl) {
      covEl.textContent = cov.label;
      covEl.style.color = cov.isProductionReady ? 'var(--good)' : 'var(--warn)';
    }

    // Production-readiness warning banner
    var prodWarnEl = el('pmaCoverageWarning');
    if (prodWarnEl) {
      if (!cov.isProductionReady) {
        prodWarnEl.textContent = '⚠ Data coverage is below production scale (' + cov.pct +
          '% of ~' + cov.expected + ' statewide tracts) — results may not represent the full PMA.';
        prodWarnEl.style.display = '';
      } else {
        prodWarnEl.style.display = 'none';
      }
    }

    // Confidence badge
    var confEl = el('pmaConfidenceScore');
    if (confEl) {
      var conf = quality.confidence;
      confEl.textContent = Math.round(conf * 100) + '% — ' + quality.label.text;
      confEl.style.color = quality.label.color;
    }

    // Freshness
    var freshEl = el('pmaFreshnessIndicator');
    if (freshEl) {
      var generated = (tractMeta && tractMeta.generated) || null;
      var freshness = DQ.checkDataFreshness(generated);
      freshEl.textContent = freshness.text;
      freshEl.style.color = freshness.color;
    }

    // Warnings
    var validation = DQ.validateMarketData(acsMetrics, lihtcFeatures, tractCentroids);
    var warnEl = el('pmaQualityWarnings');
    if (warnEl) {
      var msgs = validation.errors.concat(validation.warnings);
      if (msgs.length > 0) {
        warnEl.innerHTML = msgs.map(function (m) {
          return '<div class="pma-quality-warn-item">⚠ ' + m + '</div>';
        }).join('');
        warnEl.style.display = '';
      } else {
        warnEl.style.display = 'none';
      }
    }

    banner.style.display = '';
  }

  /* ── Init ───────────────────────────────────────────────────────── */
  document.addEventListener('DOMContentLoaded', function () {
    initMap();
    initLayerToggles();
    bindBufferSelect();
    bindRunBtn();
    bindCommuteShapedToggle();
    bindPmaExportButtons();
    bindAmiInputs();
    bindExport();

    // Mark which figures are the user's and which are the tool's starting
    // assumptions. 99 of the 106 visible fields on this page arrive pre-filled
    // — a 3-mile buffer, 100 proposed units, and AMI tier counts of 0 that read
    // identically whether the user chose "none at this tier" or has not filled
    // the form in yet. Additive and read-only with respect to values, so it
    // cannot alter a score. See AGENTS.md, "An unmeasurable quantity is null,
    // never 0" — this is the same problem in the input layer.
    if (window.InputProvenance && typeof window.InputProvenance.apply === 'function') {
      try { window.InputProvenance.apply(document); } catch (_) { /* never break init */ }
    }

    // Walking + biking isochrone rings toggle. The layer is rebuilt every
    // time the site moves; here we just show/hide the cached layer.
    var isoCb = document.getElementById('pmaIsochroneToggle');
    if (isoCb) {
      isoCb.addEventListener('change', function () {
        if (!isochroneRingsLayer) return;
        if (isoCb.checked) {
          if (!map.hasLayer(isochroneRingsLayer)) isochroneRingsLayer.addTo(map);
        } else {
          if (map.hasLayer(isochroneRingsLayer)) map.removeLayer(isochroneRingsLayer);
        }
      });
    }

    // Validate required modules are available.
    ['DataService', 'MAState', 'MARenderers', 'SiteSelectionScore', 'MAController'].forEach(function (name) {
      if (!window[name]) {
        console.warn('[market-analysis] module not found: ' + name);
      }
    });

    // Filter commuting flow arcs to site buffer when PMA analysis runs
    var _allFlowArcs = null; // cache full dataset
    document.addEventListener('pma-site-selected', function (e) {
      var site = e.detail;
      if (!site || !site.lat || !site.lon) return;

      // If commutingFlows layer isn't loaded yet, nothing to filter
      if (!_mapLayers['commutingFlows'] && !_allFlowArcs) return;

      // Cache full arc dataset on first filter
      if (!_allFlowArcs && _mapLayers['commutingFlows']) {
        _allFlowArcs = _mapLayers['commutingFlows'].toGeoJSON();
      }
      if (!_allFlowArcs || !_allFlowArcs.features) return;

      var bufMi = site.bufferMiles || 3;
      // Expand filter radius to catch arcs that start/end near the site
      var filterRadius = Math.max(bufMi * 2, 15);

      // Haversine for filtering
      function _hav(lat1, lon1, lat2, lon2) {
        var R = 3958.8;
        var dL = (lat2 - lat1) * Math.PI / 180;
        var dO = (lon2 - lon1) * Math.PI / 180;
        var a = Math.sin(dL / 2) * Math.sin(dL / 2) +
                Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
                Math.sin(dO / 2) * Math.sin(dO / 2);
        return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      }

      var filtered = _allFlowArcs.features.filter(function (f) {
        if (!f.geometry || !f.geometry.coordinates || f.geometry.coordinates.length < 2) return false;
        var home = f.geometry.coordinates[0]; // [lon, lat]
        var work = f.geometry.coordinates[1];
        var dHome = _hav(site.lat, site.lon, home[1], home[0]);
        var dWork = _hav(site.lat, site.lon, work[1], work[0]);
        // Keep arcs where either endpoint is within filter radius
        return dHome <= filterRadius || dWork <= filterRadius;
      });

      // Remove old layer and replace with filtered
      if (_mapLayers['commutingFlows'] && map.hasLayer(_mapLayers['commutingFlows'])) {
        map.removeLayer(_mapLayers['commutingFlows']);
      }

      var cfg = LAYER_CONFIG['commutingFlows'];
      var opts = {};
      opts.style = function (feature) {
        var p = feature.properties || {};
        var jobs = p.jobs || 0;
        var dist = p.distance_miles || 0;
        var weight = Math.max(1.5, Math.min(6, 1 + Math.log10(Math.max(jobs, 1)) * 1.5));
        var color = dist > 30 ? '#ef4444' : dist > 15 ? '#f59e0b' : '#6366f1';
        var opacity = Math.max(0.25, Math.min(0.7, jobs / 500));
        return { color: color, weight: weight, opacity: opacity };
      };
      opts.onEachFeature = function (feature, layer) {
        var p = feature.properties || {};
        var wageBreak = '';
        if (p.low_wage || p.mid_wage || p.high_wage) {
          wageBreak = '<br>Low: ' + (p.low_wage || 0).toLocaleString() +
            ' · Mid: ' + (p.mid_wage || 0).toLocaleString() +
            ' · High: ' + (p.high_wage || 0).toLocaleString();
        }
        var tip = '<b>' + (p.jobs || 0).toLocaleString() + ' commuters</b>' +
          '<br>Home: ' + p.home_tract + ' → Work: ' + p.work_tract +
          '<br>Distance: ' + (p.distance_miles || 0) + ' mi' + wageBreak +
          '<br><span style="font-size:0.8em;opacity:0.8;">One of this tract\'s largest flows, not all commuting</span>';
        layer.bindTooltip(tip, { sticky: true, className: 'pma-tooltip' });
      };

      _mapLayers['commutingFlows'] = L.geoJSON(
        { type: 'FeatureCollection', features: filtered },
        Object.assign({ pane: 'fillsPane' }, opts)
      );

      // Only add to map if checkbox is checked
      var cb = document.querySelector('[data-layer="commutingFlows"]');
      if (cb && cb.checked) {
        _mapLayers['commutingFlows'].addTo(map);
      }
      _showLayerToast('✓ Commuting arcs: ' + filtered.length + ' near site (of ' + _allFlowArcs.features.length + ')', false);
    });

    // Listen for live Regrid parcel data from controller
    document.addEventListener('regrid-parcels-loaded', function (e) {
      var gj = e.detail;
      if (!gj || !gj.features || !gj.features.length) return;
      // Replace or merge into parcelZoning layer
      if (_mapLayers['parcelZoning'] && map) {
        map.removeLayer(_mapLayers['parcelZoning']);
      }
      var cfg = LAYER_CONFIG['parcelZoning'];
      var opts = {};
      if (cfg && cfg.pointStyle) {
        opts.pointToLayer = function (feature, latlng) {
          var ps = Object.assign({}, cfg.pointStyle);
          ps.pane = 'pointsPane';
          var fp = feature.properties || {};
          var zp = fp.zone_proxy || '';
          ps.fillColor = zp === 'multifamily_residential' ? '#10b981'
            : zp === 'vacant_developable' ? '#f59e0b'
            : zp === 'commercial' ? '#6b7280' : '#8b5cf6';
          ps.radius = (fp.mf_suitability || 50) >= 70 ? 6 : 4;
          return L.circleMarker(latlng, ps);
        };
      }
      opts.pane = 'fillsPane';
      opts.onEachFeature = function (feature, layer) {
        var p = feature.properties || {};
        var tip = '<b>' + (p.address || p.zone_proxy || 'Parcel').replace(/_/g, ' ') + '</b>' +
          (p.zoning ? '<br>Zoning: ' + p.zoning : '') +
          (p.landUseCode ? '<br>Use: ' + p.landUseCode : '') +
          (p.acres ? '<br>Acres: ' + parseFloat(p.acres).toFixed(2) : '') +
          '<br>MF Score: ' + (p.mf_suitability || 0) +
          '<br><span style="font-size:.75em;opacity:.7">Source: Regrid API</span>';
        layer.bindTooltip(tip, { sticky: true, className: 'pma-tooltip' });
      };
      _mapLayers['parcelZoning'] = L.geoJSON(gj, opts);
      // Only add to map if the checkbox is checked
      var cb = document.querySelector('[data-layer="parcelZoning"]');
      if (cb && cb.checked) {
        _mapLayers['parcelZoning'].addTo(map);
      }
      _showLayerToast('✓ Regrid parcels (' + gj.features.length + ')', false);
    });

    dataReadyPromise = loadData().then(function () {
      // Load overlay layers after main data is ready (lihtcFeatures now set)
      loadOverlays();
    }).catch(function (err) {
      console.error('[market-analysis] loadData() failed:', err);
      dataLoaded = true;
      var mapOverlay = document.getElementById('pmaMapLoadingOverlay');
      if (mapOverlay) { mapOverlay.textContent = 'Data service unavailable — click to place a site.'; }
      var hint = el('pmaDataStatus');
      if (hint) hint.textContent = 'Warning: data service unavailable.';
      loadOverlays();
    });
    dataReadyWaiters.splice(0).forEach(function (resolve) { resolve(dataReadyPromise); });
  });

  /* ── PMA polygon generator (buffer | commuting | hybrid) ────────── */
  /**
   * Generate a PMA polygon using one of three methods:
   *   "buffer"    – legacy circular buffer (existing behaviour)
   *   "commuting" – LEHD/LODES commuting-flow polygon via PMACommuting
   *   "hybrid"    – commuting polygon further constrained by schools + transit
   *
   * @param {number} lat
   * @param {number} lon
   * @param {string} [method]      - "buffer" | "commuting" | "hybrid" (default: "buffer")
   * @param {number} [bufferMiles] - radius for buffer method (default: 5)
   * @returns {Promise<{polygon: object|null, method: string, captureRate: number|null}>}
   */
  function generatePmaPolygon(lat, lon, method, bufferMiles) {
    // F82: default switched to 'hybrid' (LODES tract-shed + buffer fallback)
    // so the PMA follows tract boundaries the way CHFA's market-feasibility
    // guidance + standard market studies expect. Buffer is still selectable
    // for sites where LODES data is sparse.
    method      = method      || 'hybrid';
    bufferMiles = bufferMiles || 3;

    if (method === 'buffer') {
      var commMod = window.PMACommuting;
      var poly = commMod
        ? commMod._buildCirclePolygon(lat, lon, bufferMiles, 32)
        : null;
      return Promise.resolve({ polygon: poly, method: 'buffer', captureRate: null,
        captureUnavailableReason: 'Commuting capture was not calculated for the buffer boundary.' });
    }

    var pmaComm = window.PMACommuting;
    if (!pmaComm) {
      // Fall back to buffer if module not loaded
      return generatePmaPolygon(lat, lon, 'buffer', bufferMiles);
    }

    return pmaComm.fetchLODESWorkplaces(lat, lon).then(function (lodesData) {
      var flowResult  = pmaComm.analyzeCommutingFlows(lodesData.workplaces || []);
      var boundResult = pmaComm.generateCommutingBoundary(lat, lon, flowResult);

      if (method === 'hybrid') {
        // Hybrid: commuting boundary + note on schools/transit alignment
        // (full spatial merge requires server-side; return commuting polygon with hybrid flag)
        return {
          polygon:     boundResult.boundary,
          method:      'hybrid',
          captureRate: boundResult.captureRate,
          captureUnavailableReason: boundResult.captureUnavailableReason,
          zoneCentroids: boundResult.zoneCentroids
        };
      }

      return {
        polygon:     boundResult.boundary,
        method:      'commuting',
        captureRate: boundResult.captureRate,
        captureUnavailableReason: boundResult.captureUnavailableReason,
        zoneCentroids: boundResult.zoneCentroids
      };
    }).catch(function () {
      return generatePmaPolygon(lat, lon, 'buffer', bufferMiles);
    });
  }

  // Expose for testing
  window.PMAEngine = {
    _map:                    function () { return map; },
    // F98 — exposed so the HTML can fire analysis programmatically on
    // deep-link arrival (?auto=1 from Developer brief / OF). Previously
    // runAnalysis was only callable via map click, so deep-links populated
    // the map + jurisdiction banner but never the PMA Site Summary card.
    runAnalysis:             function (lat, lon, options) { return runAnalysis(lat, lon, options); },
    placeSiteMarker:         function (lat, lon, opts) { return placeSiteMarker(lat, lon, opts); },
    renderScoreBoundary:     renderScoreBoundary,
    pointInBoundary:         pointInBoundary,
    haversine:               haversine,
    tractInBuffer:           tractInBuffer,
    tractBufferShare:        tractBufferShare,
    _setTractGeometryIndexForTest: function (index) {
      tractGeometryDisabledForTest = index === null;
      tractGeometryIndex = index || null;
    },
    // Renders the pipeline card from a result and LIHTC features a test
    // supplies (test/pma-pipeline-stage.test.js).
    _renderPipelineForTest:  function (result, features) { lihtcFeatures = features; renderPipeline(result); },
    // Lets a test drive the real export buttons on a result it built with
    // computePma()/aggregateAcs() (test/pma-suppressed-acs-not-zero.test.js).
    _setLastResultForTest:   function (result) { lastResult = result; },
    // Renders the simulator and scenario table from a result a test builds
    // (test/pma-capture-naming.test.js).
    _renderCaptureSurfacesForTest: function (result) { updateSimulator(result); renderScenarios(result); },
    _polygonBufferShareFromGeometry: _polygonBufferShareFromGeometry,
    _bboxBufferShare:        _bboxBufferShare,
    _setPlaceHomesForTest:   function (homes, extents) { placeHomesByTract = homes ? _indexPlaceHomes(homes) : null; placeExtents = extents || null; },
    computePma:              computePma,
    computeCoverage:         computeCoverage,
    customPmaReadiness:      customPmaReadiness,
    blockCustomPma:          blockCustomPma,
    whenDataReady:           function () {
      return dataReadyPromise || new Promise(function (resolve) { dataReadyWaiters.push(resolve); });
    },
    getContextRevision:     function () { return contextRevision; },
    generatePmaPolygon:      generatePmaPolygon,
    simulateCapture:         simulateCapture,
    captureDenominator:      captureDenominator,
    projectCaptureDenominator: projectCaptureDenominator,
    buildPmaLegend:          buildPmaLegend,
    MEASURE_NAMES:           MEASURE_NAMES,
    scoreScaleLegend:        scoreScaleLegend,
    scoreTier:               scoreTier,
    aggregateAcs:            aggregateAcs,
    isInProp123Jurisdiction: isInProp123Jurisdiction,
    scoreWorkforce:          scoreWorkforce,
    WEIGHTS:                 WEIGHTS,
    RISK:                    RISK,
    STATEWIDE_TRACT_COUNT:   STATEWIDE_TRACT_COUNT,
    COVERAGE_PRODUCTION_THRESHOLD: COVERAGE_PRODUCTION_THRESHOLD,
    OVERLAY_STYLES:          OVERLAY_STYLES,
    _state: {
      getLihtcLoadError:    function () { return lihtcLoadError; },
      getLastResult:        function () { return lastResult; },
      getLastQuality:       function () { return lastQuality; },
      getLastBenchmark:     function () { return lastBenchmark; },
      getLastPipeline:      function () { return lastPipeline; },
      getLastScenarios:     function () { return lastScenarios; },
      getLastConfidence:    function () { return lastConfidence; },
      getReferenceProjects: function () { return referenceProjects; },
      getDolaData:          function () { return dolaData; }
    }
  };

}());
