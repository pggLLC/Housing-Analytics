/*
 * The step bar on deal-calculator.html: the same bar, in the same place, as on every other step (hub/step-bar.js
 * draws it; js/components/ma-step-bar.js does the same on Market Analysis). This file says which step this page is
 * and which place it is on.
 *
 * One place: the project's town or county (the address's, else the one the other steps kept). The county the
 * calculator uses for rent and income limits (#dc-county-select) is an input: it names the bar only when someone picks
 * a county by hand that the place is not in (QA F1, 6 Dec 2026). A county picked here also takes down the "Choose a jurisdiction first" notice
 * (js/components/workflow-next-action.js), which is not true here: the calculator draws every figure from the county
 * it is given. No project is created; the place is kept the way the other new pages keep it (LabStep.setWorking).
 *
 * paul, 25 Nov 2026, build plan item 10 (fresh-eyes fix 1: the calculator in the site's own shell, one place picker).
 */
(function () {
  'use strict';
  var el = document.getElementById('dcStepBar');
  var Step = window.LabStep;
  if (!el || !Step || !Step.mount) return;
  // The bar's own address for this step (hub/step-bar.js PATH): a page is "here" when it mounts with that address.
  // The For-sale deal calculator's page (html data-dc-lock="ownership") mounts with its own file, so the bar walks the
  // for-sale path and names step 4 "For-sale deal calculator" (hub/step-bar.js OWN[3]; part 3b, 6 Dec 2026).
  var AT = document.documentElement.getAttribute('data-dc-lock') === 'ownership' ? 'for-sale-calculator.html' : '#/deal-calculator';
  var COUNTY = /^08\d{3}$/;

  function picked() {
    var sel = document.getElementById('dc-county-select') || document.getElementById('dq-county');
    if (!sel || !COUNTY.test(sel.value || '')) return null;
    var opt = sel.options[sel.selectedIndex];
    var name = opt ? String(opt.textContent).split(' — ')[0].trim() : '';
    return name ? { geoid: sel.value, label: name } : null;
  }

  // The notice the calculator never needs: its quick start has its own County field, and the bar's
  // "Pick your county" button goes straight to it. The notice sent people off this page to pick a place, a third
  // prompt for the same thing in a different word (29 Nov 2026 review, paul "do 1 then 3 then 2").
  function notice() {
    Array.prototype.forEach.call(document.querySelectorAll('.wf-next-action--skipped'), function (n) {
      n.style.display = 'none';
    });
  }

  // The banner above the title stays only while it says something the bar does not: why a town's figures are its
  // county's (HUD sets limits by county). Its words are read without the glossary's pop-up text, which the site adds
  // inside the line after "HUD" (that once hid the line for every town: QA F1, 6 Dec 2026).
  function banner() {
    var b = document.getElementById('dcJurisdictionBanner'), sub = document.getElementById('dcJurisdictionSub');
    if (b) b.style.display = sub && /by county, not by town/.test(sub.textContent || '') ? '' : 'none';
  }

  // The working place and the county are two things (QA F1, 6 Dec 2026: the hub said "Working on: Fruita", and the
  // full calculator opened from it said "Working on: Mesa County", so its HNA, Market and Recommendation links went to
  // the county). The place is the project's: the town or county in this page's address or link, else the place kept
  // from the other steps. The county is the calculator's input: HUD and CHFA set rent and income limits by county, so a
  // town's figures use its county. The bar names the place while the county picked is the place's own county, however
  // and whenever that county was filled in. Only a county the person picks by hand that is not the place's county
  // becomes the working place.
  var GEO = /^08\d{3}(\d{2})?$/;
  // Which county each town is in, and its name, from data/hna/geo-config.json (the file
  // js/components/jurisdiction-url-context.js reads). Until it is here, a town's county is unknown, and the bar waits
  // rather than guess (a slow load once named the county from the first render).
  var placeCounty = {}, placeName = {}, geoLoaded = false, resolved = null;
  function shortName(label) { return String(label || '').replace(/\s*\((city|town|CDP|city and county)\)\s*$/i, '').trim(); }
  document.addEventListener('jurisdiction-url-context:resolved', function (ev) {
    var c = ev && ev.detail;
    resolved = c || null;
    if (c && c.placeGeoid && COUNTY.test(c.countyFips || '')) placeCounty[c.placeGeoid] = c.countyFips;
    setTimeout(draw, 0);
  });
  function loadPlaces() {
    var url = typeof window.resolveAssetUrl === 'function' ? window.resolveAssetUrl('data/hna/geo-config.json') : 'data/hna/geo-config.json';
    var done = function () { geoLoaded = true; setTimeout(draw, 0); };
    try {
      fetch(url).then(function (r) { return r.ok ? r.json() : null; }).then(function (cfg) {
        [].concat((cfg && cfg.places) || [], (cfg && cfg.cdps) || []).forEach(function (x) {
          var g = String(x && x.geoid || '');
          if (!/^08\d{5}$/.test(g)) return;
          if (COUNTY.test(String(x.containingCounty || ''))) placeCounty[g] = String(x.containingCounty);
          if (x.label) placeName[g] = shortName(x.label);
        });
        ((cfg && cfg.counties) || []).forEach(function (x) { if (COUNTY.test(String(x && x.geoid || '')) && x.label) placeName[x.geoid] = String(x.label); });
      }).then(done, done);
    } catch (e) { done(); }
  }

  // What this page's address or link says: the place (?geoid= / ?fips=, or the same in a #v=1& share link) and the
  // county a shared deal carries (county-select).
  function linkParams() {
    try { return window.DealCalcLinkParams ? window.DealCalcLinkParams(window.location) : new URLSearchParams(location.search); } catch (e) { return new URLSearchParams(''); }
  }
  function linkPlace() {
    var q, h;
    try { q = new URLSearchParams(location.search); } catch (e) { q = null; }
    h = linkParams();
    var g = String((q && (q.get('geoid') || q.get('fips'))) || h.get('geoid') || h.get('fips') || '');
    return GEO.test(g) ? g : '';
  }
  function linkCounty() {
    var c = String(window.__DealCalcSharedCounty || linkParams().get('county-select') || '');
    return COUNTY.test(c) ? c : '';
  }
  // The project's place: { geoid, label, from: 'link' | 'kept' }, or null.
  function anchor() {
    var w = Step.working && Step.working();
    var g = linkPlace();
    if (g) {
      var label = (w && w.geoid === g && w.label !== g ? w.label : '') || placeName[g] || '';
      if (!label && resolved && resolved.placeGeoid === g && resolved.displayName) label = shortName(resolved.displayName);
      if (!label && resolved && resolved.geoid === g && resolved.displayName) label = shortName(resolved.displayName);
      return { geoid: g, label: label, from: 'link' };
    }
    return w ? { geoid: w.geoid, label: w.label, from: 'kept' } : null;
  }
  // The county a place is in: itself for a county, its containing county for a town, undefined while still loading,
  // '' when the town is not in the list.
  function countyOf(g) {
    if (COUNTY.test(g)) return g;
    if (placeCounty[g]) return placeCounty[g];
    return geoLoaded ? '' : undefined;
  }

  // A county the person picked by hand: a change they made in one of the page's county lists (a trusted event), or
  // the county the Find county / Use my location buttons look up after they press one (that change carries
  // detail.asked: js/deal-calculator.js runLookup). Every other change (the page's own fill on
  // opening, a shared link, a deal file, the place kept from other steps) is the calculator filling its input, which
  // never moves the working place (QA F1: "tell an automatic county prefill apart from a deliberate change").
  var chosenValue = '';
  function selfFilled(value) {
    var c = resolved;
    return !!(c && (c.source === 'workflow' || c.source === 'sitestate') && c.countyFips === value);
  }
  // The bar's "Pick your town or county" button: on this page it says county (the calculator works by county) and
  // goes to the quick start's County field, not off to Places. hub/step-bar.js finds a page's picker only inside
  // #main, and this page's main is #main-content, so the button is handled here (29 Nov 2026 review).
  function countyField() {
    var f = document.getElementById('dq-county') || document.getElementById('dc-county-select');
    return f && f.getClientRects().length ? f : null;
  }
  function needWords() {
    Array.prototype.forEach.call(el.querySelectorAll('[data-sp-need]'), function (b) {
      var t = String(b.textContent || '');
      if (/town or county/.test(t)) b.textContent = t.replace('Pick your town or county', 'Pick your county');
    });
  }
  document.addEventListener('click', function (ev) {
    var t = ev.target.closest && ev.target.closest('[data-sp-need]'), f = t && countyField();
    if (!f) return;
    ev.preventDefault(); ev.stopPropagation();
    f.scrollIntoView({ block: 'center' });
    try { f.focus({ preventScroll: true }); } catch (e) { f.focus(); }
  }, true);
  if (window.MutationObserver) new MutationObserver(needWords).observe(el, { childList: true, subtree: true, characterData: true });

  var shown = '';
  // A page that runs this calculator out of sight, in a hidden frame, to read its figures (the member Deal workbook
  // and Submittal review, and the workbook's invented sample deal) is not the person picking a place. Mounting with a
  // name keeps that place for every other page, and the member site then saved it as the member's site: opening "See
  // a sample deal first" replaced the site a member had kept with Montrose County (member live check, 7 Dec 2026).
  // Drawing the bar at all keeps its place (hub/step-bar.js stepPath) and marks the step visited, so a hidden frame,
  // which no one sees, never draws it.
  var BACKGROUND = (function () {
    try { var f = window.frameElement; return !!f && f.getAttribute('aria-hidden') === 'true'; } catch (e) { return false; }
  }());
  function show(geoid, label) {
    var key = geoid || '-';
    if (shown === key) return;
    shown = key;
    if (BACKGROUND) return;
    Step.mount(el, AT, geoid || null, geoid ? label : null);
    // The page's other links to the next steps (js/components/next-action-cta.js) follow the place the bar names, so
    // a county picked here is the one the next step opens on (Codex re-check, 7 Dec 2026).
    try { document.dispatchEvent(new CustomEvent('workflow:working-place-changed', { detail: { geoid: geoid || null, label: geoid ? label : null } })); } catch (_) {}
  }
  function draw() {
    var p = picked();
    notice();
    banner();
    needWords();
    var w = Step.working && Step.working();
    var a = anchor();
    var ac = a ? countyOf(a.geoid) : '';
    // 1. The county picked is the place's own county (Fruita and Mesa County, Bayfield and La Plata County): the bar
    //    names the place. The place is never widened to its county, nor a county narrowed to a town.
    // Until the place's name is known (the place list is still loading) the bar keeps what it has.
    var wait = function () { if (!shown) show(w && w.geoid, w && w.label); };
    if (a && p && ac === p.geoid) return a.label ? show(a.geoid, a.label) : wait();
    // 2. A town whose county is still loading: never name the county meanwhile. A town in the address is named (the
    //    address wins, and a shared link names a town only with its own county: js/deal-calculator-share.js).
    if (a && p && ac === undefined && !COUNTY.test(a.geoid)) return a.from === 'link' && a.label ? show(a.geoid, a.label) : wait();
    // 3. A county picked by hand that is not the place's county: that county becomes the working place.
    if (p && chosenValue && chosenValue === p.geoid) return show(p.geoid, p.label);
    // 4. A shared deal whose county is not the place's: the link's county is the deal's (its figures are that county's).
    if (p && linkCounty() === p.geoid) return show(p.geoid, p.label);
    // 5. The place in the address, with any other county filled in by the page: the address wins.
    if (a && a.from === 'link') return a.label ? show(a.geoid, a.label) : wait();
    // 6. No place at all: a county in the field is the place, unless it is the page's own fill from the old pages'
    //    saved project or county (member live check, 26 Nov 2026), which is shown in its field only.
    if (!a && p && !selfFilled(p.geoid)) return show(p.geoid, p.label);
    // 7. Otherwise the kept place stays, and a county the page filled in by itself is shown in its field only.
    if (w) return show(w.geoid, w.label);
    if (!shown) show(null);
  }

  loadPlaces();
  draw();
  document.addEventListener('change', function (ev) {
    var t = ev.target;
    if (t && (t.id === 'dc-county-select' || t.id === 'dq-county')) {
      if (ev.isTrusted || (ev.detail && ev.detail.lookup && ev.detail.asked)) {
        if (COUNTY.test(t.value || '')) chosenValue = t.value;
      }
      setTimeout(draw, 0);
    }
  }, true);
  // The county arrives late when it comes from a shared link, a deal file or the place kept from other steps; the
  // notice is drawn late too. Check again once things have loaded, and when the notice appears.
  window.addEventListener('load', function () { setTimeout(draw, 0); setTimeout(draw, 1500); });
  // A new kind of deal (Tax credit, Middle income, For sale), from the bar or the address, redraws the bar for it.
  // A redraw replaces the bar's buttons, so a keyboard user's place on the kind they picked comes back after it.
  document.addEventListener('workflow:product-changed', function () {
    shown = '';
    setTimeout(function () {
      var f = document.activeElement;
      var sel = !(f && el.contains(f)) ? '' : f.hasAttribute('data-sp-tenure-pick') ? '[data-sp-tenure-pick]'
        : f.hasAttribute('data-sp-tenure') ? '[data-sp-tenure="' + f.getAttribute('data-sp-tenure') + '"]' : '';
      draw();
      if (!sel) return;
      var again = el.querySelector(sel);
      if (again && document.activeElement !== again) { try { again.focus({ preventScroll: true }); } catch (e) { again.focus(); } }
    }, 0);
  });
  if (window.MutationObserver) {
    var main = document.getElementById('main-content');
    if (main) new MutationObserver(function () { if (Array.prototype.some.call(document.querySelectorAll('.wf-next-action--skipped'), function (n) { return n.style.display !== 'none'; })) notice(); banner(); })
      .observe(main, { childList: true, subtree: true });
  }
})();
