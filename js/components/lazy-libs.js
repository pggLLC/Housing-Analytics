/**
 * lazy-libs.js — loads the big libraries a page needs only now and then, when they are needed.
 *
 * The Deal Calculator used to load Chart.js, html2canvas and jsPDF (about 235 KB gzipped) before it
 * could draw anything, though most visits never make a PDF and the chart sits far down the page.
 * Now the PDF libraries load on the first PDF press and the chart library when the chart comes near
 * the screen (or a PDF needs it). Same files, same versions; no figure changes.
 *
 *   CohoLazy.load('pdf')   -> Promise: html2canvas + jsPDF (and Chart.js, so the PDF shows the chart)
 *   CohoLazy.load('chart') -> Promise: Chart.js, then the site chart theme
 *
 * A library already on the page is never loaded again. A load that fails or stalls rejects, so each
 * caller's own fallback (print dialog, no-chart note) still runs.
 */
(function (global) {
  'use strict';
  var doc = global.document;
  var me = doc && doc.currentScript && doc.currentScript.src;
  // Paths are resolved from this file (js/components/), so the page's own folder does not matter.
  var base = me ? me.replace(/js\/components\/[^\/?#]*([?#].*)?$/, '') : '';
  var JSPDF = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js';
  var pending = {};
  var api;

  function url(src) { return /^https?:/.test(src) ? src : base + src; }

  function script(src) {
    var u = url(src);
    if (pending[u]) return pending[u];
    var p = new Promise(function (resolve, reject) {
      var s = doc.createElement('script');
      var timer = setTimeout(function () { fail(new Error(src + ' took too long to load')); }, api.timeoutMs);
      function fail(err) { clearTimeout(timer); delete pending[u]; reject(err); }
      s.src = u;
      s.async = false;
      s.onload = function () { clearTimeout(timer); resolve(); };
      s.onerror = function () { fail(new Error(src + ' did not load')); };
      (doc.head || doc.documentElement).appendChild(s);
    });
    pending[u] = p;
    return p;
  }

  var chartP = null;
  function chart() {
    if (global.Chart && !chartP) return Promise.resolve();
    if (!chartP) {
      chartP = script('js/vendor/chart.umd.min.js')
        .then(function () { return script('js/components/chart-theme.js').catch(function () { /* charts draw unthemed */ }); })
        .then(function () {
          // Told at once, so a chart waiting for the library (js/pro-forma.js) is drawn before a PDF captures the page.
          try { doc.dispatchEvent(new CustomEvent('coho:chart-ready')); } catch (_) { /* old browser: the chart's own wait still draws it */ }
        }, function (err) { chartP = null; throw err; });
    }
    return chartP;
  }

  function pdf() {
    var need = [];
    if (!global.html2canvas) need.push(script('js/vendor/html2canvas-pro.min.js'));
    if (!global.jspdf) need.push(script(JSPDF));
    // The chart is part of the page picture; a chart that will not load must not stop the PDF.
    need.push(chart().catch(function () {}));
    return Promise.all(need);
  }

  api = {
    // On a slow phone line jsPDF alone can take several seconds.
    timeoutMs: 20000,
    load: function (name) {
      if (name === 'chart') return chart();
      if (name === 'pdf') return pdf();
      return Promise.reject(new Error('unknown library ' + name));
    }
  };
  global.CohoLazy = api;
})(typeof window !== 'undefined' ? window : this);
