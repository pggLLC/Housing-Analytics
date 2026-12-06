/*
 * The place and saved-projects row of deal-market-analysis.html.
 *
 * On market-analysis.html the header (js/navigation.js) carries a pill with the place the visitor is working on.
 * A click on it opens a short list: up to three saved projects, the open one marked, and "New Project". The new
 * pages' header has no such pill, so the new page keeps the list here: at the right end of the step bar's "Working on"
 * line when there is room, else in a slim row of its own under the bar.
 *
 * Nothing new is stored or computed. The place is read the way the step bar and the tool read it (the address,
 * else the open project, else the county), for the list's "Change place" link. The row names no place: the step bar
 * keeps the page's only "Working on" line, and the tool's banner says "This checks the market around <place>". The projects are WorkflowState.listProjects(), the first three, as
 * in the pill. Opening one calls WorkflowState.loadProject(id), as the pill does. "New project" goes to the same
 * address (select-jurisdiction.html?new=1) and clears the county first, as the pill does.
 *
 * The row is an empty <div id="maPlaceRow"> written by scripts/build-market-analysis-hub.mjs. Without this
 * script it stays hidden.
 */
(function () {
  'use strict';

  var row = document.getElementById('maPlaceRow');
  if (!row) return;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // The place, read where the step bar above it reads it (js/components/ma-step-bar.js): the address, else the open
  // project, else the chosen county, through js/components/jurisdiction-url-context.js. The tool's own banner reads
  // the same order, so the step bar, this line and the tool always name one place (paul, 6 Dec 2026: the bar said
  // Fruita, from the address, while this row said Clifton, from the saved project). "Town · County", or the county.
  function clean(s) { return String(s || '').replace(/\s*\((?:city|town|CDP)\)/i, '').trim(); }
  function placeLabel() {
    var c = null;
    try { var C = window.JurisdictionUrlContext; c = C && C.resolveSync ? C.resolveSync() : null; } catch (_) {}
    if (!c) return '';
    var county = clean(c.countyName);
    if (county && !/county$/i.test(county)) county += ' County';
    if (c.geoType === 'county' || /^\d{5}$/.test(String(c.geoid || c.fips || ''))) return county || clean(c.displayName);
    var town = clean(c.displayName);
    if (!town || /^\d+$/.test(town)) return county;
    return county && county !== town ? town + ' · ' + county : town;
  }

  function projects() {
    try { return (window.WorkflowState && window.WorkflowState.listProjects()) || []; } catch (_) { return []; }
  }

  function activeId() {
    try {
      var a = window.WorkflowState && window.WorkflowState.getActiveProject();
      // The pill reads a.id, which a project does not carry (its id is _meta.projectId), so the pill never marks
      // the open project. Read both, so the mark the pill means to draw is drawn here.
      return a && (a.id || (a._meta && a._meta.projectId));
    } catch (_) { return null; }
  }

  function draw() {
    var place = placeLabel();
    var list = projects().slice(0, 3);
    var cur = activeId();
    // The place is named once by the step bar ("Working on") and once by the tool's own line ("This checks the market
    // around"), both from the same source; this row keeps only the saved projects (paul, 6 Dec 2026).
    var html = '' +
      '<details class="ma-place-row__projects"><summary>Saved projects</summary><div class="ma-place-row__menu">';
    if (list.length) {
      html += '<p class="ma-place-row__label" id="maPlaceRowLabel">Recent projects</p><ul aria-labelledby="maPlaceRowLabel">';
      list.forEach(function (p) {
        var open = p.id === cur;
        html += '<li><button type="button" data-proj-id="' + esc(p.id) + '"' + (open ? ' aria-current="true"' : '') + '>' +
          esc((p.name || 'Untitled project').slice(0, 28)) + (open ? ' <span class="ma-place-row__now">open now</span>' : '') +
          '</button></li>';
      });
      html += '</ul>';
    } else {
      html += '<p class="ma-place-row__label">No project is saved in this browser yet.</p>';
    }
    html += '<a class="ma-place-row__new" href="select-jurisdiction.html?new=1">New project</a>' +
      '<a class="ma-place-row__change" href="select-jurisdiction.html">' + (place ? 'Change place' : 'Choose a place') + '</a>' +
      '</div></details>';
    row.innerHTML = html;
    row.hidden = false;
    seat();
  }

  // Where the fold sits (paul, 6 Dec 2026: "Saved projects" floated alone on the right, over an empty gap). When the
  // step bar's "Working on" line (or, with no place, its "Step 3 of 5" line) leaves room at its right end, the fold
  // sits there and the row takes no height. When it does not (a phone), the row stays a slim line of its own under
  // the bar, from the left like the bar's own lines.
  function lineOf(bar) {
    var pick = function (sel) {
      var all = bar.querySelectorAll(sel);
      for (var i = 0; i < all.length; i++) { var r = all[i].getBoundingClientRect(); if (r.width && r.height) return all[i]; }
      return null;
    };
    return pick('.sp-where .sp-place') || pick('.sp-where .sp-of');
  }
  function seat() {
    row.classList.remove('is-seated');
    var fold0 = row.querySelector('details');
    if (fold0) { fold0.style.top = ''; fold0.style.right = ''; }
    var bar = document.getElementById('maStepBar'), sum = row.querySelector('summary');
    var line = bar && sum && lineOf(bar);
    if (!line || !document.createRange) return;
    var range = document.createRange();
    range.selectNodeContents(line);
    var rects = range.getClientRects(), last = rects.length ? rects[rects.length - 1] : line.getBoundingClientRect();
    var where = line.closest('.sp-where') || line, edge = where.getBoundingClientRect().right;
    // The bar's own right-hand control ("All 5 steps", a button) on the same line keeps its place.
    Array.prototype.forEach.call(where.querySelectorAll('a, button'), function (a) {
      if (line.contains(a)) return;
      var r = a.getBoundingClientRect();
      if (r.width && r.bottom > last.top && r.top < last.bottom) edge = Math.min(edge, r.left - 16);
    });
    if (last.right + 24 > edge - sum.offsetWidth) return;
    row.classList.add('is-seated');
    var box = row.getBoundingClientRect(), fold = sum.parentNode;
    fold.style.top = Math.round(last.top + last.height / 2 - box.top - sum.offsetHeight / 2) + 'px';
    fold.style.right = Math.max(0, Math.round(box.right - edge)) + 'px';
  }
  var seatQueued = false;
  function seatSoon() {
    if (seatQueued) return;
    seatQueued = true;
    (window.requestAnimationFrame || window.setTimeout)(function () { seatQueued = false; if (!row.hidden) seat(); });
  }
  window.addEventListener('resize', seatSoon);
  // The step bar draws again when the place changes (hub/step-bar.js mount), which moves its line.
  if (window.MutationObserver) {
    var barEl = document.getElementById('maStepBar');
    if (barEl) new MutationObserver(seatSoon).observe(barEl, { childList: true, subtree: true, characterData: true });
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(seatSoon);

  function menu() { return row.querySelector('details'); }

  row.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target : null;
    if (!t) return;
    var btn = t.closest('[data-proj-id]');
    if (btn) {
      try { if (window.WorkflowState) window.WorkflowState.loadProject(btn.getAttribute('data-proj-id')); } catch (_) {}
      draw();
      var s = row.querySelector('summary');
      if (s) s.focus();
      return;
    }
    if (t.closest('.ma-place-row__new')) {
      // So the new project does not take the old county into its name (as the pill does).
      try { if (window.SiteState && window.SiteState.setCounty) window.SiteState.setCounty(null); } catch (_) {}
    }
  });

  // A click anywhere else, or Escape, closes the list.
  document.addEventListener('click', function (e) {
    var d = menu();
    if (d && d.open && !d.contains(e.target)) d.open = false;
  });
  document.addEventListener('keydown', function (e) {
    var d = menu();
    if (e.key === 'Escape' && d && d.open) {
      d.open = false;
      var s = d.querySelector('summary');
      if (s) s.focus();
    }
  });

  // The place changes when a step is saved or another project is opened: draw again, unless the list is open.
  function redraw() { var d = menu(); if (!d || !d.open) draw(); }
  document.addEventListener('workflow:step-updated', redraw);
  document.addEventListener('workflow:project-loaded', redraw);
  // A town in the address is named once the place list has loaded; the county changing changes the place too.
  ['jurisdiction-url-context:resolved', 'sitestate:county-changed', 'jurisdiction-changed'].forEach(function (n) { document.addEventListener(n, redraw); });

  // The page head's "How to use this page" opens the page's own help (js/help-modal.js), whose "?" button on the title
  // is hidden there (css/pages/market-analysis-hub.css).
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest('[data-ma-help]') : null;
    if (!t) return;
    var help = document.getElementById('helpTriggerBtn');
    if (help) help.click();
  });

  draw();
}());
