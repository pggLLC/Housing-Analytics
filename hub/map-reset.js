// One "Reset" button on every street map that zooms (paul, 24 Dec 2026: "maps that allow zoom, should generally have
// a extent reset button"). The lab's drawn SVG maps have theirs in site/map-zoom.js; this gives every Leaflet map on
// both sites the same button, worded the same: "Reset", "Reset: show the whole map".
//
// It is one shared part, not a per-map change: it hooks Leaflet itself (L.Map.addInitHook), so every map a page
// builds gets the button. Load it before Leaflet or after it, as long as it runs before the page builds its maps: if
// Leaflet is not there yet, it waits for window.L to be set and hooks it then (Leaflet sets window.L last).
//
// The whole view is the view the page itself sets: its last setView or fitBounds that no hand on the map caused, so a
// new place picked outside the map (a menu, a search) moves the whole view with it, and a zoom by hand does not. A
// map that does not zoom (no zoom buttons, wheel, pinch, double-click or box zoom, or a single zoom level) gets none.
(function (global) {
  'use strict';
  if (global.__cohoMapReset) return;
  global.__cohoMapReset = true;

  var LABEL = 'Reset: show the whole map';
  var CSS = '.leaflet-control.map-reset a.map-reset-btn{width:auto;min-width:44px;height:44px;padding:0 10px;font:600 13px/44px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-decoration:none;color:#1e293b;cursor:pointer}' +
    '.leaflet-touch .leaflet-control.map-reset a.map-reset-btn{height:44px;line-height:44px}' +
    '.leaflet-control.map-reset a.map-reset-btn[aria-disabled="true"]{color:#94a3b8;cursor:default}' +
    ':root.dark-mode .leaflet-control.map-reset a.map-reset-btn{color:#1e293b}';

  function style(doc) {
    if (!doc || doc.getElementById('map-reset-css')) return;
    var s = doc.createElement('style');
    s.id = 'map-reset-css';
    s.textContent = CSS;
    (doc.head || doc.documentElement).appendChild(s);
  }

  function install(L) {
    if (!L || !L.Map || !L.Control || L.Map.__cohoReset) return;
    L.Map.__cohoReset = true;
    var P = L.Map.prototype, fit = P.fitBounds, view = P.setView;

    // The page's own view. setView also runs inside every zoom and pan, so only a call from outside them (depth 0)
    // counts, and not one that a hand on the map just caused (wheel, pinch, double-click, box zoom, keys).
    var HAND_MS = 700;
    function byHand(map) { return map.__resetInput && Date.now() - map.__resetInput < HAND_MS; }
    function keep(map, home) { if (!map.__resetDepth && !byHand(map)) map.__resetHome = home; }
    P.fitBounds = function (bounds, opts) {
      try { keep(this, { b: L.latLngBounds(bounds), o: opts ? L.extend({}, opts) : null }); } catch (e) { /* not bounds */ }
      this.__resetDepth = (this.__resetDepth || 0) + 1;
      try { return fit.apply(this, arguments); } finally { this.__resetDepth--; }
    };
    P.setView = function (center, zoom) {
      if (center != null && zoom != null) { try { keep(this, { c: L.latLng(center), z: zoom }); } catch (e) { /* not a point */ } }
      this.__resetDepth = (this.__resetDepth || 0) + 1;
      try { return view.apply(this, arguments); } finally { this.__resetDepth--; }
    };
    ['setZoom', 'zoomIn', 'zoomOut', 'setZoomAround', 'panTo', 'panInsideBounds', 'flyTo', 'flyToBounds', 'invalidateSize', '_resetView'].forEach(function (k) {
      var f = P[k];
      if (typeof f !== 'function') return;
      P[k] = function () {
        this.__resetDepth = (this.__resetDepth || 0) + 1;
        try { return f.apply(this, arguments); } finally { this.__resetDepth--; }
      };
    });

    function zoomable(map) {
      var on = function (h) { return !!(map[h] && map[h].enabled && map[h].enabled()); };
      if (map.getMinZoom && map.getMaxZoom && map.getMinZoom() === map.getMaxZoom()) return false;
      return !!map.zoomControl || on('scrollWheelZoom') || on('touchZoom') || on('doubleClickZoom') || on('boxZoom');
    }
    function reset(map) {
      var h = map.__resetHome;
      if (!h) return;
      if (h.b) fit.call(map, h.b, h.o || undefined);
      else view.call(map, h.c, h.z);
    }

    var Reset = L.Control.extend({
      options: { position: 'topleft' },
      onAdd: function (map) {
        style(global.document);
        var bar = L.DomUtil.create('div', 'leaflet-bar leaflet-control map-reset');
        var a = L.DomUtil.create('a', 'map-reset-btn', bar);
        a.href = '#';
        a.setAttribute('role', 'button');
        a.setAttribute('aria-label', LABEL);
        a.title = LABEL;
        a.textContent = 'Reset';
        L.DomEvent.disableClickPropagation(bar);
        L.DomEvent.on(a, 'click', function (e) { L.DomEvent.preventDefault(e); reset(map); });
        return bar;
      }
    });
    L.Control.MapReset = Reset;

    L.Map.addInitHook(function () {
      var map = this, c = map.getContainer && map.getContainer();
      if (!c || map.options.resetControl === false) return;
      // A hand on the map: a view change in the next moment is the visitor's, not the page's.
      var touched = function () { map.__resetInput = Date.now(); };
      ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'wheel', 'touchstart', 'touchend', 'keydown', 'dblclick'].forEach(function (ev) { c.addEventListener(ev, touched, { passive: true, capture: true }); });
      var ctl = new Reset();
      map.resetControl = ctl;
      map.addControl(ctl);
      map.whenReady(function () {
        if (!map.__resetHome) map.__resetHome = { c: map.getCenter(), z: map.getZoom() };
        if (!zoomable(map)) { map.removeControl(ctl); map.resetControl = null; return; }
        // Beside the zoom buttons, wherever the page put them.
        if (map.zoomControl && map.zoomControl.getPosition() !== ctl.getPosition()) ctl.setPosition(map.zoomControl.getPosition());
      });
    });
  }

  if (global.L && global.L.Map) { install(global.L); return; }
  try {
    var held;
    Object.defineProperty(global, 'L', {
      configurable: true, enumerable: true,
      get: function () { return held; },
      set: function (v) { held = v; if (v && v.Map) install(v); }
    });
  } catch (e) { /* window.L can't be watched: maps built here get no button */ }
}(typeof window !== 'undefined' ? window : this));
