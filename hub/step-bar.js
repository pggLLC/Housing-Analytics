// The five-step bar from a town to a deal, the working place it names, and the slim line that rides at the top once
// the bar scrolls away. Moved out of site/hna.js (15 Nov 2026) so every step page draws the same bar: the hub views
// call LabStep.path, and the full Market Analysis (the public site's deal-market-analysis.html, built by its
// scripts/build-market-analysis-hub.mjs) calls LabStep.mount. Loads after shell.js and before hna.js.
(function (global) {
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  };
  // The live site's address (a port sets LAB_LIVE to its own root, as site/places.js reads it).
  var LIVE = function () { return global.LAB_LIVE != null ? global.LAB_LIVE : 'https://cohoanalytics.com/'; };
  // A lab route as this page should link it: in a port, LAB_PORT points a route at the hub page that carries it, so
  // the bar works the same on a page outside the hubs.
  var go = function (h) {
    var P = global.LAB_PORT, to = P && P.href && /^#\//.test(h || '') ? P.href(h) : null;
    return to || h;
  };

  // The steps from a town to a deal recommendation (js/components/workflow-progress.js kept the live site's seven;
  // the lab has five since 4 Dec 2026). Only "you are here" is marked: the lab records no progress, because visiting a page is
  // not evidence that a step is done. Every step is a page that draws this same bar (paul, 15 Nov: the bar was
  // missing on Scenarios and drawn differently on Market Analysis); qa/journey-steps.js walks them all.
  // Five steps since 4 Dec 2026 (paul picked "5 steps" in the nav review): only place, need, market, deal and
  // recommendation follow one from another. The Opportunity Finder chooses a place, so it is part of step 1; growth
  // scenarios refine the need, so they are part of step 2. A step's fifth entry lists the routes that count as it.
  var PATH = [
    ['Pick a place', 'A town or county, or find one with the Opportunity Finder', '#/places', null, ['#/finder']],
    ['Housing needs', 'Need by income level, and growth scenarios', 'here', null, ['#/places/scenario']],
    // On the member site this step opens the full study, and the free Rental market check (#/market) is the same step
    // when a member opens it (paul, 24 Dec 2026: the member market check "doesn't have progress bar").
    ['Market check', 'The full market study for a site (members)', null, 'deal-market-analysis.html', ['#/market']],
    // Named for the kind of deal (paul, 28 Dec 2026, "Rename the calculators"): the full page, as on the for-sale path,
    // with the Quick tax credit estimate (#/deal-calculator) counted as this step too. rentalCalc names it for the product.
    ['Tax credit deal calculator', 'Sources, uses and the gap', null, 'deal-calculator.html', ['#/deal-calculator']],
    ['Recommendation', 'What the data says, and how sure', '#/recommendation']];
  // The product a developer chose on the live site (js/components/workflow-progress.js getProduct: the open
  // project's choice, else this browser's). For-sale homes walk the same slots, but two of them are rental
  // tools, so they open the ownership tools instead; a project with rental and for-sale homes keeps the rental steps
  // and lists the ownership tools under the bar. The step a page is stays as it is. (Codex P2 on HA #2878: the full
  // Market Analysis's old rail did this, and the shared bar had dropped it.) Keyed by step, counted from 0.
  var PRODUCT_KEY = 'coho:guided-product';
  var PRODUCTS = ['lihtc-rental', 'middle-income-rental', 'for-sale', 'mixed'];
  // Five steps (4 Dec 2026): the market and deal steps swap to the ownership tools; who can afford to buy is in the
  // needs assessment's What to do chapter, and land value is listed under the bar.
  var OWN = {
    // The free For-sale page (#/for-sale) is this step too when a member opens it (24 Dec 2026, as #/market above).
    2: ['Market check', 'Full for-sale market study (members): buyer demand, capture and resale', 'for-sale-market-study.html', null, '#/for-sale'],
    // The for-sale deal calculator has its own live page (paul, 4 Dec 2026, rent-or-own paths; HA #3239). A fourth entry
    // would make the step a lab route; a fifth is a lab page that is also this step (the quick for-sale estimate).
    3: ['For-sale deal calculator', 'The subsidy gap per home', 'for-sale-calculator.html', null, '#/sale-deal']
  };
  var OWN_ALSO = [['Ownership need', 'hna-what-to-do.html#affordable-ownership-need-section'], ['Land value', 'land-value.html']];
  function product() {
    try {
      var WS = global.WorkflowState, p = WS && typeof WS.get === 'function' ? WS.get('product') : null;
      if (PRODUCTS.indexOf(p) > -1) return p;
    } catch (e) { /* no project */ }
    try { var k = global.localStorage.getItem(PRODUCT_KEY); return PRODUCTS.indexOf(k) > -1 ? k : null; } catch (e) { return null; }
  }
  // A live-site page with the place in its address, before any #section.
  function withPlace(href, g) {
    if (!g) return href;
    var h = href.indexOf('#'), hash = h < 0 ? '' : href.slice(h), base = h < 0 ? href : href.slice(0, h);
    return base + (base.indexOf('?') < 0 ? '?' : '&') + 'geoid=' + g + hash;
  }
  // The working place (paul 11-11: the bar has the menu he wants, but the pick must carry from page to page, and
  // you should always know which place you are on). The last place a page opened on is kept in this browser; a
  // place in the address always wins and becomes the working place.
  var WORK_KEY = 'coho-lab-working';
  // The member site's "Working on" line (js/whitepaper/member-place.js) keeps the same place under MEMBER_KEY as
  // {geoid, name}. The two are kept in step (paul, 13 Nov: a place picked on a member page left these pages at
  // "No place picked yet"): every write goes to both with the time it was made, and a read takes the newer one.
  // A value with no time counts as oldest; on a tie the member line's place wins. On the public site nothing
  // reads MEMBER_KEY; it stays in that browser like WORK_KEY.
  var MEMBER_KEY = 'coho-member-place';
  var GEO = /^08\d{3}(\d{2})?$/;
  function kept(key) {
    try {
      var x = JSON.parse(global.localStorage.getItem(key) || 'null');
      if (!x || typeof x !== 'object' || !GEO.test(String(x.geoid || ''))) return null;
      var at = Number(x.at);
      return { geoid: String(x.geoid), label: String((key === WORK_KEY ? x.label : x.name) || '').slice(0, 80), at: isFinite(at) && at > 0 ? at : 0 };
    } catch (e) { return null; }
  }
  function nameFor(geoid) {
    var cat = global.LabShell && global.LabShell.catalog && global.LabShell.catalog();
    var e = cat && cat.entries.filter(function (x) { return x.geoid === geoid; })[0];
    if (!e && global.LabPlaces && global.LabPlaces.entryFor) e = global.LabPlaces.entryFor(geoid);
    return e && e.label ? String(e.label) : '';
  }
  function working() {
    var a = kept(MEMBER_KEY), b = kept(WORK_KEY);
    var w = a && b ? (b.at > a.at ? b : a) : (a || b);
    if (!w) return null;
    // A place picked by its code alone (a member link) is named here when the catalog knows it.
    var label = w.label && w.label !== w.geoid ? w.label : nameFor(w.geoid) || w.geoid;
    return { geoid: w.geoid, label: label };
  }
  function setWorking(geoid, label) {
    if (!GEO.test(String(geoid || ''))) return null;
    // A page that knows only the code (the full Market Analysis has no place list) keeps the name already kept for it.
    var was = working(), known = was && was.geoid === geoid && was.label !== geoid ? was.label : '';
    var w = { geoid: geoid, label: label || nameFor(geoid) || known || geoid };
    var at = Date.now();
    try {
      global.localStorage.setItem(WORK_KEY, JSON.stringify({ geoid: w.geoid, label: w.label, at: at }));
      global.localStorage.setItem(MEMBER_KEY, JSON.stringify({ geoid: w.geoid, name: w.label === w.geoid ? '' : w.label, at: at }));
    } catch (err) { /* storage off: the address still carries it */ }
    return w;
  }
  // The member site keeps one site, an address or a town (coho-backend gated/js/whitepaper/member-place.js, under
  // SITE_KEY), and a link never replaces it by itself (paul, 1 Dec 2026). A hub page opened on a place from its
  // address used to make that place the working place, newer than the site, so just opening Las Animas County
  // replaced a member's kept K 4/10 Road, Fruita (member deploy check, 18 Dec 2026). So while a site is kept and is
  // still the current one (no place picked after it), a page opened on another place shows it without keeping it,
  // and the bar offers one tap to make it the site. A pick (a search, the map, a page's own picker) still keeps it.
  // The public site keeps no site, so there every page opened on a place still makes it the working place.
  var SITE_KEY = 'coho-member-site';
  function keptSite() {
    var x;
    try { x = JSON.parse(global.localStorage.getItem(SITE_KEY) || 'null'); } catch (e) { return null; }
    if (!x || typeof x !== 'object') return null;
    var geoid = GEO.test(String(x.geoid || '')) ? String(x.geoid) : '', at = Number(x.at);
    var label = String(x.label || x.name || '').slice(0, 120);
    if (!geoid && !label) return null;
    var s = { geoid: geoid, label: label || nameFor(geoid) || geoid, at: isFinite(at) && at > 0 ? at : 0 };
    // As member-place.js reads it: a town or county picked after the site, somewhere else, replaces it.
    var a = kept(MEMBER_KEY), b = kept(WORK_KEY), p = a && b ? (b.at > a.at ? b : a) : (a || b);
    return p && p.at > s.at && p.geoid !== s.geoid ? null : s;
  }
  // The place a page opened on from its address: kept as the working place, unless a member site is kept elsewhere.
  function viewing(geoid, label) {
    if (!GEO.test(String(geoid || ''))) return null;
    var site = keptSite();
    if (site && site.geoid !== geoid) return { geoid: geoid, label: label || nameFor(geoid) || geoid, viewing: true, site: site };
    return setWorking(geoid, label);
  }
  function clearWorking() {
    try { global.localStorage.removeItem(WORK_KEY); global.localStorage.removeItem(MEMBER_KEY); } catch (e) { /* nothing kept */ }
  }
  // A step's lab route on the working place w ({geoid, label}). The bar and the menus (site/nav.js) both open a step
  // here, so the two cannot drift. The place goes as g on every lab step, so a page that forwards to the live site
  // opens on it (QA/QC F01, 12 Nov: the Deal calculator step opened on a county saved earlier in the browser).
  // placedStep takes and returns a step [name, line, route]; placed takes and returns a route.
  function placedStep(s, w) {
    if (!w) return s;
    var g = encodeURIComponent(w.geoid);
    if (s[2] === '#/finder') s = [s[0], s[1], '#/finder?q=' + encodeURIComponent(w.label) + '&g=' + g];
    if (s[2] === '#/recommendation') s = [s[0], s[1], '#/recommendation?g=' + g];
    if (s[2] === '#/deal-calculator') s = [s[0], s[1], '#/deal-calculator?g=' + g];
    if (s[2] === '#/places/scenario') s = [s[0], s[1], '#/places/scenario?g=' + g];
    if (s[2] === '#/market') s = [s[0], s[1], '#/market?g=' + g];
    if (s[2] === '#/for-sale') s = [s[0], s[1], '#/for-sale?g=' + g];
    if (s[2] === '#/sale-deal') s = [s[0], s[1], '#/sale-deal?g=' + g];
    return s;
  }
  function placed(route, w) { return placedStep(['', '', route], w)[2]; }
  // With no place picked, the line is a button, not a grey note (paul, 26 Nov 2026: once you scroll past a page's
  // picker nothing says a place is still needed, and on Places the old link opened the page you were on). The button
  // goes to this page's own picker when it has one (a field marked data-place-picker, whose value is the button's
  // words there, such as "Pick a county"), and only otherwise to Places, where the search box is ready to type in.
  var NEED = 'Pick your town or county';
  var PICK_FLAG = 'coho-sp-pick';
  function pagePicker() {
    var d = global.document; if (!d) return null;
    var all = d.querySelectorAll('#main [data-place-picker]');
    for (var i = 0; i < all.length; i++) if (all[i].getClientRects().length) return all[i];
    return null;
  }
  function toPicker(el) {
    el.scrollIntoView({ block: 'center' });
    try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
    if (el.tagName === 'INPUT' && !el.value) {
      var box = el.closest('form') || el.parentNode, hint = box.querySelector('.sp-hint');
      if (!hint) { hint = global.document.createElement('p'); hint.className = 'sp-hint'; hint.setAttribute('role', 'status'); box.appendChild(hint); }
      hint.textContent = 'Type a town or county name, then tap it in the list.';
    }
  }
  // An empty-state card's button (the Deal calculator's quick estimate) goes to the same picker, bar or no bar.
  if (global.document && global.document.addEventListener) global.document.addEventListener('click', function (ev) {
    var t = ev.target.closest && ev.target.closest('[data-to-picker]'), p = t && pagePicker();
    if (p) { ev.preventDefault(); toPicker(p); }
  });
  // The plain link to the other market check (site/templates.js o.other, data-page-other="rent" or "own") also sets the
  // Building choice, as the Building switch does, so the step bar and its Next link follow the check the visitor opened
  // (Codex on HA #3545: from For sale, "Renting? Rental market check" kept the for-sale path). A choice that already fits
  // stays: Middle income is a rental, Some of each walks both.
  function otherKind(kind) {
    var p = product();
    if (kind === 'own' && p !== 'for-sale' && p !== 'mixed') return 'own';
    if (kind === 'rent' && p === 'for-sale') return 'rent';
    return null;
  }
  if (global.document && global.document.addEventListener) global.document.addEventListener('click', function (ev) {
    var t = ev.target.closest && ev.target.closest('[data-page-other]'), k = t && otherKind(t.getAttribute('data-page-other'));
    if (!k) return;
    var want = setTenure(k);
    try { global.dispatchEvent(new global.CustomEvent('coho:product', { detail: want })); } catch (e) { /* old browser: the bar redraws on the new page */ }
  });
  // The button's words and arrow: this page's picker's own words, and which way it is from here.
  function needLabel() {
    var d = global.document, btns = d ? d.querySelectorAll('[data-sp-need]') : [];
    if (!btns.length) return;
    var p = pagePicker(), words = p ? p.getAttribute('data-place-picker') || NEED : NEED, arrow = '';
    if (p) { var r = p.getBoundingClientRect(); arrow = r.bottom < 0 ? ' \u2191' : r.top > global.innerHeight ? ' \u2193' : ''; }
    Array.prototype.forEach.call(btns, function (b) { var t = words + arrow; if (b.textContent !== t) b.textContent = t; });
  }
  // away: drawn off the HNA, so the HNA step links to its picker; at: the lab route that is "you are here" instead;
  // geoid: the place this page is on (it becomes the working place). Without one, the bar uses the working place,
  // and offers Clear; a page that is about one place offers only Change.
  // Steps with a recorded completion in the open project (the live site's WorkflowState, read as
  // js/components/workflow-progress.js getDoneSteps reads it: a step saved for another place does not count). Visiting
  // a page is not evidence, so with no project nothing is done (UX review, 6 Dec 2026: done, current and to-do states).
  var DONE_KEYS = ['jurisdiction', 'hsa', 'market', 'deal', 'recommendation'];
  // shown: the place the bar names. A project for another place marks nothing here (Codex P2 on HA #3255: a Mesa
  // County project's done steps showed as done on a Boulder County study opened by address).
  function doneSteps(shown, rental) {
    var WS = global.WorkflowState, proj = null;
    try { proj = WS && typeof WS.getActiveProject === 'function' ? WS.getActiveProject() : null; } catch (e) { proj = null; }
    var lab = labDone(shown, rental);
    if (!proj) return lab;
    var here = proj.jurisdiction && proj.jurisdiction.geoid;
    if (shown && here && String(shown) !== String(here)) return lab;
    return DONE_KEYS.map(function (k, i) {
      var d = proj[k] || (proj.steps && proj.steps[k]);
      var elsewhere = d && d.savedForGeoid && here && String(d.savedForGeoid) !== String(here);
      return (d && d.completedAt && !elsewhere) || lab.indexOf(i) > -1 ? i : -1;
    }).filter(function (i) { return i > -1; });
  }
  // Work saved on these pages (site/project-store.js), for the place the bar names (how-to walk, 28 Dec 2026: saving a
  // market check or a quick estimate never ticked its step, since only the live site's WorkflowState was read). A saved
  // Rental market check is step 3 and a saved quick estimate or Financials run step 4, on the rental path only: the
  // for-sale path's steps 3 and 4 are the Buyer market check and the For-sale deal calculator, which save nothing here.
  // Only current work counts: an attachment replaced by a newer one, or marked stale by a change, does not.
  function labDone(shown, rental) {
    var P = global.LabProjects, out = [];
    if (!P || !shown || !rental) return out;
    try {
      P.list().forEach(function (x) {
        if (!x.jurisdiction || String(x.jurisdiction.geoid) !== String(shown)) return;
        var p = P.get(x.projectId);
        ((p && p.attachments) || []).forEach(function (a) {
          if (a.state !== 'attached') return;
          var i = a.kind === 'market-snapshot' ? 2 : a.kind === 'quick-estimate' || a.kind === 'financials' ? 3 : -1;
          if (i > -1 && out.indexOf(i) < 0) out.push(i);
        });
      });
    } catch (e) { return []; }
    return out;
  }
  // Three states, as the USWDS step indicator has them (paul, 8 Dec 2026: "what does green bar vs thick blue mean?
  // ... which ever is ux design standard and easiest to understand"): done (a green line and a check), this step (the
  // thick line and a bold name) and not done (grey). Opening a page is not done, so a step opened without a saved
  // result stays grey; it replaces the 6 Dec "visited" fill, which looked like done without the check.
  // title: the page's own title. When it names the working place, the bar doesn't name it again (paul, 6 Dec 2026:
  // "do we really need fruita twice?"); it keeps the step and a Change place link. The slim bar that shows once the
  // title has scrolled away still names the place.
  // Rentals or homes for sale, on every step bar (paul, 28 Dec 2026: "they should be able to go back to rental or for
  // sale option"). Before this only the Build a deal page could change it, and no step page linked there. The same two
  // words as the member site's switch (coho-backend developer-nav.js switchHtml). Some of each presses both.
  var OWN_PAGES = ['#/for-sale', '#/sale-deal', OWN[3][2], OWN[2][2]];
  // The same step for the other kind of home: a tap on the switch on one of these pages opens it.
  var OTHER = { '#/market': '#/for-sale', '#/middle-income': '#/for-sale', '#/deal-calculator': '#/sale-deal', 'deal-calculator.html': OWN[3][2],
    'deal-market-analysis.html': OWN[2][2], 'market-analysis.html': OWN[2][2], '#/for-sale': '#/market', '#/sale-deal': '#/deal-calculator' };
  OTHER[OWN[3][2]] = 'deal-calculator.html'; OTHER[OWN[2][2]] = 'deal-market-analysis.html';
  // Free on the public site: the hubs ask LabShell; a live-site page without the hubs (the full calculators) goes by the
  // address, so its bar opens the free market checks too, not the member studies (rent or own walk, 28 Dec 2026).
  function memberOnlyHere() {
    if (global.LabShell && global.LabShell.memberOnly) return !!global.LabShell.memberOnly();
    var host = String((global.location && global.location.hostname) || '');
    return /^(www\.)?cohoanalytics\.com$/.test(host);
  }
  // Three kinds (paul, 28 Dec 2026: "shouldn't it also delineate tax credit vs other rentals?"): tax credit rentals,
  // middle-income rentals and homes for sale. Both rentals walk the rental steps; Some of each presses its two.
  // Only on the deal steps (paul, 28 Dec: "they are present even when not building?"): Pick a place and Housing needs
  // are for residents and towns too, so the switch starts at Market check (and on the member study pages, which mark no step).
  var KINDS = [['rent', 'Tax credit', 'lihtc-rental'], ['mid', 'Middle income', 'middle-income-rental'], ['own', 'For sale', 'for-sale']];
  function tenureRow(prod) {
    var on = function (k) { return k === 'own' ? prod === 'for-sale' || prod === 'mixed' : k === 'mid' ? prod === 'middle-income-rental' : prod !== 'for-sale' && prod !== 'middle-income-rental'; };
    return '<span class="sp-tenure" role="group" aria-label="What you are building"><span class="sp-ten-label">Building: </span>' + KINDS.map(function (x) {
      return '<button type="button" class="sp-ten" data-sp-tenure="' + x[0] + '" aria-pressed="' + (on(x[0]) ? 'true' : 'false') + '">' + x[1] + '</button>';
    }).join('') + '</span>' +
      // On a phone the three pills became a third row (paul, 28 Dec: "the building pills look awful on a phone"):
      // there one short drop-down sits beside Change place instead. Same three choices, same handler.
      '<label class="sp-ten-pick"><span class="sp-ten-pick-l">Building</span><select data-sp-tenure-pick="1">' + KINDS.map(function (x) {
        return '<option value="' + x[0] + '"' + (on(x[0]) ? ' selected' : '') + '>' + x[1] + '</option>';
      }).join('') + '</select></label>';
  }
  function setTenure(k) {
    var want = (KINDS.filter(function (x) { return x[0] === k; })[0] || KINDS[0])[2];
    var WP = global.WorkflowProgress;
    if (WP && typeof WP.setProduct === 'function' && WP.setProduct(want)) return want;
    try { global.localStorage.setItem(PRODUCT_KEY, want); } catch (e) { /* storage off: this page still switches */ }
    try {
      var WS = global.WorkflowState;
      if (WS && typeof WS.getActiveProject === 'function' && WS.getActiveProject() && typeof WS.set === 'function') WS.set('product', want);
    } catch (e) { /* no project */ }
    return want;
  }
  // Where the switch goes on this page: the same step for the other kind of home, or null to stay and redraw.
  function tenureHref(k, at) {
    // The full rental calculator draws its bar as the quick one's step (js/components/dc-step-bar.js); its own other
    // kind is the full for-sale calculator.
    if (at === '#/deal-calculator' && /deal-calculator\.html$/.test(String((global.location && global.location.pathname) || ''))) at = 'deal-calculator.html';
    var to = OTHER[at], isOwn = OWN_PAGES.indexOf(at) > -1;
    if (!to || (k === 'own') === isOwn) return null;
    var w = stepPath.w || working(), g = w ? encodeURIComponent(w.geoid) : '';
    // On the public site the full studies are for members: open the free check for that kind of home instead.
    if (memberOnlyHere() && (to === OWN[2][2] || to === 'deal-market-analysis.html')) to = k === 'own' ? '#/for-sale' : '#/market';
    // Middle income opens the full page with its credit section open (paul, 28 Dec 2026, "Rename the calculators").
    if (to === 'deal-calculator.html' && k === 'mid') to += '?kind=mid';
    return to.charAt(0) === '#' ? go(placed(to, w)) : LIVE() + withPlace(to, g);
  }
  // Step 4 on the rental path (paul, 28 Dec 2026, "Rename the calculators"): a middle-income rental opens the full page
  // with its Middle-income credit section open (?kind=mid; HA js/deal-calculator.js applyKindTitle). The quick page
  // (#/deal-calculator off the full page) is the Quick tax credit estimate, as #/sale-deal is the Quick for-sale estimate:
  // it sizes the tax credit only. The full page mounts the bar with '#/deal-calculator' (HA js/components/dc-step-bar.js).
  function rentalCalc(prod, at) {
    var mid = prod === 'middle-income-rental';
    var full = /deal-calculator\.html$/.test(String((global.location && global.location.pathname) || ''));
    var name = at === '#/deal-calculator' && !full ? 'Quick tax credit estimate' : mid ? 'Middle-income deal calculator' : PATH[3][0];
    return [name, mid ? 'The gap and the middle-income credit' : PATH[3][1], null, mid ? 'deal-calculator.html?kind=mid' : PATH[3][3], PATH[3][4]];
  }
  function stepPath(away, at, geoid, title) {
    var w = geoid ? viewing(geoid) || { geoid: geoid, label: geoid } : working();
    var g = w ? encodeURIComponent(w.geoid) : '';
    // The Buyer market check and the Quick for-sale estimate are for-sale steps whatever product was picked, so their
    // bar walks the for-sale path (one page top, 6 Dec 2026). A mixed project keeps its rental path and "also" line.
    var chosen = product(), prod = chosen;
    // So is the For-sale deal calculator's own page (for-sale-calculator.html), which mounts the bar with its file.
    // A rental page keeps the chosen path (Codex P2 on HA #2878), and the bar's Rentals | Homes for sale switch now takes
    // a visitor back to rentals in one tap (rent or own walk, 28 Dec 2026).
    if (OWN_PAGES.indexOf(at) > -1 && prod !== 'mixed') prod = 'for-sale';
    stepPath.at = at;
    stepPath.w = w; // the place the bar is drawn for, so the tenure switch keeps it (Codex on HA #3514)
    // On the public site a step whose tool is for members opens its free version (paul, 3 Dec 2026, "now me 3, 4
    // and 5"): Market Analysis opens the free Market check, and for for-sale homes Ownership Need and the For-Sale
    // Market Study open the free For-sale and ownership page. Members keep the full tools.
    var free = memberOnlyHere();
    var hereAt = -1, hereName = '', done = doneSteps(w && w.geoid, prod !== 'for-sale'), hrefs = [], names = [];
    var items = PATH.map(function (s, i) {
      if (i === 3) s = rentalCalc(prod, at);
      // Named for the tool it opens (nav review, 4 Dec 2026), under the menu's names (one menu, 4 Dec 2026): the free
      // Rental market check, or the members' Market study. On the public site the bar never says "live site": it is one.
      if (free && !s[2] && s[3] === 'deal-market-analysis.html') s = ['Market check', 'Free rental market check: renters, rents, capture', '#/market'];
      var also = s[4] || [];
      var ownFree = free && prod === 'for-sale' && i === 2 ? [OWN[i][0], 'Free buyer market check: buyers, prices and resale', '#/for-sale'] : null;
      // The step this page is: matched on the step's own route (or, for a live-site step, its file) before the
      // Needs Assessment step is pointed elsewhere, so a page is never two steps at once. The free For-sale page is
      // the for-sale study's step (4), not Ownership Need's, which also links to it.
      // The quick for-sale estimate (#/sale-deal) is step 4 on the for-sale path, under the calculator's name.
      // A live-site page that is a for-sale step mounts the bar with its own file: the For-sale deal calculator (4) and,
      // on the member site, the full For-sale market study (3; paul, 23 Dec 2026: its old rail is gone, so this bar must
      // mark it as here).
      var ownAt = !!at && !!OWN[i] && (OWN[i][3] === at || OWN[i][4] === at || ((i === 2 || i === 3) && OWN[i][2] === at));
      var isAt = !!at && (s[2] === at || (!s[2] && s[3] === at) || also.indexOf(at) > -1 || (i === 2 && !!ownFree && ownFree[2] === at) || ownAt);
      // #/sale-deal is the Quick for-sale estimate, one name per tool (new-visitor test, 6 Dec 2026): the full
      // For-sale deal calculator is for-sale-calculator.html only.
      if (ownAt) s = [at === '#/sale-deal' ? 'Quick for-sale estimate' : OWN[i][0], OWN[i][1], at];
      // For-sale homes: the ownership tool, on the live site (or its free page), unless this page is that step.
      if (prod === 'for-sale' && OWN[i] && !isAt) s = ownFree || (OWN[i][3] ? [OWN[i][0], OWN[i][1], OWN[i][3]] : [OWN[i][0], OWN[i][1], null, OWN[i][2]]);
      else if (ownFree && isAt) s = ownFree;
      if (away && s[2] === 'here') s = [s[0], s[1], w ? '#/place/' + g : '#/places'];
      if (isAt) s = [s[0], s[1], 'here'];
      // Every lab step opens on the working place.
      s = placedStep(s, w);
      var here = s[2] === 'here', live = !s[2];
      if (here) { hereAt = i; hereName = s[0]; }
      // Step 1 is done once a place is picked: picking it is the whole step. Every other step is done only with a
      // saved result (doneSteps). The place itself is named once, on the Working-on line (one page top, 6 Dec 2026).
      var picked = i === 0 && !!w;
      // The step this page is shows as current, even once done, so "you are here" looks the same on every step.
      var isDone = (picked || done.indexOf(i) > -1) && !here;
      names[i] = s[0]; hrefs[i] = here ? null : live ? LIVE() + withPlace(s[3], g) : go(s[2]);
      var label = '<span class="sp-n" aria-hidden="true">' + (isDone ? '✓' : i + 1) + '</span><span class="sp-title">' + esc(s[0]) + (isDone ? '<span class="sp-sr"> (done)</span>' : here ? '' : '<span class="sp-sr"> (not done)</span>') + (live && !global.LAB_PORT ? ' <span class="live-tag" aria-hidden="true">↗</span><span class="sp-sr"> (opens the live site)</span>' : '') + '</span>' +
        '<span class="sp-text">' + esc(s[1]) + '</span>' + (here ? '<span class="sp-here">You are here</span>' : '');
      return '<li class="' + [here ? 'sp-current' : '', isDone ? 'sp-done' : ''].filter(Boolean).join(' ') + '"' + (here ? ' aria-current="step"' : '') + '>' +
        // With no place picked, a step that can only open Places takes the cursor to this page's town search instead
        // (dead-end paths review, 25 Dec 2026: on Places it linked to the page it was on and did nothing).
        (here ? '<span class="sp-box">' + label + '</span>' : '<a class="sp-box" href="' + esc(live ? LIVE() + withPlace(s[3], g) : go(s[2])) + '"' + (!w && !live && s[2] === '#/places' ? ' data-sp-pick="1"' : '') + '>' + label + '</a>') + '</li>';
    });
    // Rental and for-sale homes: the ownership tools, listed under the bar.
    // For-sale homes alone: who can buy and the land value, which have no step of their own since the bar has five.
    var ownAlso = OWN_ALSO.map(function (x) { return '<a href="' + esc(LIVE() + withPlace(x[1], g)) + '">' + esc(x[0]) + '</a>'; });
    var also = prod === 'mixed' ? '<p class="sp-also">For the for-sale homes, also: ' + Object.keys(OWN).map(function (i) {
      return '<a href="' + esc(OWN[i][3] ? go(placed(OWN[i][3], w)) : LIVE() + withPlace(OWN[i][2], g)) + '">' + esc(+i === 2 ? 'Full for-sale market study' : OWN[i][0]) + '</a> (step ' + (+i + 1) + ')';
    }).concat(ownAlso).join(' · ') + '</p>' : chosen === 'for-sale' ? '<p class="sp-also">Also for homes for sale: ' + ownAlso.join(' · ') + '</p>'
      // Middle-income rentals walk the rental steps; the guide to their credit, Prop 123 Equity and deed restrictions is listed under the bar.
      : chosen === 'middle-income-rental' ? '<p class="sp-also">Also for middle-income rentals: <a href="' + esc(go('#/middle-income')) + '">Middle-income rental guide</a></p>' : '';
    // One line says where you are: the step, and the place, with a way to change or clear it. The same line rides
    // at the top of the screen once the bar scrolls away (bindStepBar).
    var step = hereAt > -1 ? '<span class="sp-of">Step ' + (hereAt + 1) + ' of ' + PATH.length + ' · <strong>' + esc(hereName || PATH[hereAt][0]) + '</strong></span>' : '';
    // Viewing a place while the member's site is kept elsewhere: both are named, with one tap to switch.
    var keep = w && w.viewing ? ' · Your site: <strong>' + esc(w.site.label) + '</strong> <button type="button" class="sp-keep" data-sp-keep="' + esc(w.geoid) + '" data-sp-label="' + esc(w.label) + '">Make ' + esc(w.label) + ' my site</button>' : '';
    var place = '<span class="sp-place">' + (w && w.viewing ? 'Viewing: <strong>' + esc(w.label) + '</strong>' + keep : w ? 'Working on: <strong>' + esc(w.label) + '</strong> · <a href="' + esc(go('#/places')) + '" data-sp-pick="1">Change</a>'
      : '<span class="sp-none">No place picked yet.</span> <a class="sp-need" data-sp-need="1" href="' + esc(go('#/places')) + '">' + NEED + '</a>') + '</span>';
    // Change takes the cursor to this page's town search when it has one (paul, 28 Dec 2026: on Pick a place it
    // linked to the page it was on and did nothing), and otherwise opens Places with its search box ready.
    var where = step + place;
    var named = w && title && String(title).indexOf(w.label) > -1;
    var top = named ? step + '<span class="sp-place">' + (keep ? keep.slice(3) : '<a class="sp-change" href="' + esc(go('#/places')) + '" data-sp-pick="1">Change place</a>') + '</span>' : where;
    // The next step as a link on a phone (UX review, 6 Dec 2026; a plain link since paul, 28 Dec): the step after this
    // one, or the first step not done when no step is marked here. Its step name sits in .sp-next-to, which a phone
    // hides (for screen readers only) where the link shares the Building line, so the bar keeps one height.
    var ni = hereAt > -1 ? hereAt + 1 : PATH.map(function (x, i) { return i; }).filter(function (i) { return done.indexOf(i) < 0; })[0];
    // No place yet and the next step needs one: the button says so and takes the cursor to the town search (data-sp-need),
    // never a link back to the page it is on. (data-sp-pick works as data-sp-need but keeps its own words.)
    var needFirst = !w && ni != null && hrefs[ni] === go('#/places');
    var nextBtn = needFirst ? '<p class="sp-next"><a class="sp-next-link" data-sp-pick="1" href="' + esc(hrefs[ni]) + '">Next<span class="sp-next-to">: ' + esc(names[ni]) + '</span>\u00a0→</a></p>' :
      ni != null && ni < PATH.length && hrefs[ni] ? '<p class="sp-next"><a class="sp-next-link" href="' + esc(hrefs[ni]) + '">Next<span class="sp-next-to">: ' + esc(names[ni]) + '</span>\u00a0→</a></p>' :
      // On the last step the same row goes back one step, so the bar keeps its height from step to step.
      hereAt > 0 && hrefs[hereAt - 1] ? '<p class="sp-next"><a class="sp-next-link sp-back" href="' + esc(hrefs[hereAt - 1]) + '">←\u00a0Back<span class="sp-next-to">: ' + esc(names[hereAt - 1]) + '</span></a></p>' : '';
    return '<nav class="step-path' + (hereAt > -1 ? ' sp-has-here' : '') + '" aria-label="From a town to a deal, ' + PATH.length + ' steps"><p class="sp-where">' + top + (hereAt === 0 || hereAt === 1 ? '' : tenureRow(prod)) +
      '<button type="button" class="sp-all" data-sp-all="1" aria-expanded="false">All ' + PATH.length + ' steps</button></p><ol>' + items.join('') + '</ol>' + nextBtn + also + '</nav>' +
      '<div class="sp-sticky" data-sp-sticky="1" hidden><p class="sp-where">' + where + '<a class="sp-up" href="#" data-sp-up="1">Steps</a>' +
      '<button type="button" class="sp-toggle" data-sp-fold="1" aria-expanded="' + (spFolded() ? 'false' : 'true') + '">' + (spFolded() ? 'Show steps' : 'Hide') + '</button></p></div>';
  }
  // Once per page load: Clear, All steps, and the slim bar that shows while the step bar is scrolled out of view.
  // On a phone the slim line and the tab row can be folded away (paul, 12 Nov); the choice holds for the visit.
  function spFolded() { return !!(global.document && global.document.documentElement.classList.contains('sp-folded')); }
  // One handler for the pills and the phone drop-down: store the kind, then open the other kind's step or redraw.
  function pickTenure(k, refocus) {
    var dest = tenureHref(k, stepPath.at);
    var want = setTenure(k);
    // A page that names itself by the kind (the full rental calculator's title) hears the new choice.
    try { global.dispatchEvent(new global.CustomEvent('coho:product', { detail: want })); } catch (e) { /* old browser: the bar still redraws */ }
    if (dest) { global.location.href = dest; return; }
    if (global.LabShell && global.LabShell.render) global.LabShell.render(); else if (mount.el) mount(mount.el, mount.at);
    var again = global.document.querySelector('.step-path ' + refocus);
    if (again) again.focus();
  }
  function bindStepBar() {
    if (bindStepBar.done || !global.document) return;
    bindStepBar.done = true;
    document.addEventListener('change', function (ev) {
      var s = ev.target;
      if (s && s.hasAttribute && s.hasAttribute('data-sp-tenure-pick')) pickTenure(s.value, '[data-sp-tenure-pick]');
    });
    document.addEventListener('click', function (ev) {
      var t = ev.target.closest && ev.target.closest('[data-sp-clear], [data-sp-all], [data-sp-up], [data-sp-fold], [data-sp-need], [data-sp-pick], [data-sp-keep], [data-sp-tenure]');
      if (!t) return;
      if (t.hasAttribute('data-sp-tenure')) { pickTenure(t.getAttribute('data-sp-tenure'), '[data-sp-tenure="' + t.getAttribute('data-sp-tenure') + '"]'); return; }
      if (t.hasAttribute('data-sp-keep')) {
        // The member's own choice: this place becomes the working place and, on the member site, the site.
        setWorking(t.getAttribute('data-sp-keep'), t.getAttribute('data-sp-label') || undefined);
        if (global.LabShell && global.LabShell.render) global.LabShell.render(); else if (mount.el) mount(mount.el, mount.at);
        headerPlace(); return;
      }
      if (t.hasAttribute('data-sp-need') || t.hasAttribute('data-sp-pick')) {
        var p = pagePicker();
        if (p) { ev.preventDefault(); toPicker(p); return; }
        // Off to Places: its search box takes the cursor once it is drawn there.
        try { global.sessionStorage.setItem(PICK_FLAG, '1'); } catch (e) { /* the link still opens Places */ }
        return;
      }
      if (t.hasAttribute('data-sp-fold')) {
        var fold = !spFolded();
        document.documentElement.classList.toggle('sp-folded', fold);
        t.setAttribute('aria-expanded', fold ? 'false' : 'true'); t.textContent = fold ? 'Show steps' : 'Hide';
        check(); return;
      }
      if (t.hasAttribute('data-sp-clear')) { clearWorking(); if (global.LabShell && global.LabShell.render) global.LabShell.render(); else if (mount.el) mount(mount.el, mount.at); headerPlace(); }
      else if (t.hasAttribute('data-sp-all')) { var nav = t.closest('.step-path'), on = !nav.classList.contains('sp-open'); nav.classList.toggle('sp-open', on); t.setAttribute('aria-expanded', on ? 'true' : 'false'); t.textContent = on ? 'Fewer steps' : 'All ' + PATH.length + ' steps'; }
      else { ev.preventDefault(); var bar = document.querySelector('.step-path'); if (bar) bar.scrollIntoView({ block: 'start' }); }
    });
    // On scroll (one check a frame): the slim bar shows once the step bar's bottom has passed the top of the screen.
    var queued = false;
    // The button's words, and the picker a tap on another page asked for, once this page has drawn it.
    function needCheck() {
      needLabel();
      var flag = null; try { flag = global.sessionStorage.getItem(PICK_FLAG); } catch (e) { /* none */ }
      if (flag) { var pp = pagePicker(); if (pp) { try { global.sessionStorage.removeItem(PICK_FLAG); } catch (e) { /* once */ } toPicker(pp); } }
    }
    function check() {
      queued = false;
      needCheck();
      var root = document.documentElement, head = document.querySelector('.site-header');
      // The main navigation sticks at the top; everything else that sticks sits under it.
      var hdr = head && global.getComputedStyle(head).position === 'sticky' ? Math.ceil(head.getBoundingClientRect().height) : 0;
      root.style.setProperty('--hdr-h', hdr + 'px');
      var bar = document.querySelector('.step-path'), slim = document.querySelector('[data-sp-sticky]');
      if (slim) slim.hidden = !bar || bar.getBoundingClientRect().bottom > hdr;
      // Anything else that sticks to the top (the calculator's result strip, the tab row) sits under the slim bar, never behind it.
      var sp = slim && !slim.hidden ? Math.ceil(slim.getBoundingClientRect().height) : 0;
      root.style.setProperty('--sp-top', sp + 'px');
      // The tab row's height counts toward where a jump lands only while it is stuck under the bars.
      var tabs = document.querySelector('#main .tabs'), tr = tabs && global.getComputedStyle(tabs).position === 'sticky' ? tabs.getBoundingClientRect() : null;
      var th = tr && tr.top <= hdr + sp + 1 ? Math.ceil(tr.height) : 0;
      root.style.setProperty('--tabs-h', th + 'px');
      // A pinned strip (Financials' sources bar) shows once the full one it copies has scrolled up under the bars.
      Array.prototype.forEach.call(global.document.querySelectorAll('[data-pin-after]'), function (pin) {
        var full = global.document.querySelector(pin.getAttribute('data-pin-after'));
        pin.hidden = !full || !full.getClientRects().length || full.getBoundingClientRect().bottom > hdr + sp + th;
      });
      // The calculator's result strip sticks under the bars too; a field moved into view by keyboard clears it as well.
      var live = global.document.querySelector('.quick-live'), lr = live && live.getClientRects().length ? live.getBoundingClientRect() : null;
      var pinned = global.document.querySelector('[data-pin-after]:not([hidden])');
      root.style.setProperty('--live-h', lr && lr.top <= hdr + sp + 1 ? Math.ceil(lr.height) + 'px' : pinned ? Math.ceil(pinned.getBoundingClientRect().height) + 'px' : '0px');
    }
    bindStepBar.check = check;
    // Keyboard focus never lands under the sticky header, step line, tabs or result strip (WCAG 2.4.11): a field the
    // browser leaves half-covered is scrolled down to just below them. The page region itself is not a field: the
    // shell moves focus to it when the address changes, and a pick on the same page keeps the reader's place.
    global.document.addEventListener('focusin', function (ev) {
      var t = ev.target;
      if (!t || t.id === 'main' || !t.getBoundingClientRect || (t.closest && t.closest('.site-header, [data-sp-sticky], .step-path, #main .tabs, .quick-live, [data-pin-after]'))) return;
      var cs = global.getComputedStyle(global.document.documentElement), px = function (n) { return parseFloat(cs.getPropertyValue(n)) || 0; };
      var cover = px('--hdr-h') + px('--sp-top') + px('--tabs-h') + px('--live-h');
      var r = t.getBoundingClientRect();
      if (cover && r.top < cover + 4) global.scrollBy({ top: r.top - cover - 8, behavior: 'instant' });
    });
    global.addEventListener('scroll', function () { if (!queued) { queued = true; global.requestAnimationFrame(check); } }, { passive: true });
    global.addEventListener('resize', function () { if (!queued) { queued = true; global.requestAnimationFrame(check); } }, { passive: true });
    // A page drawn after its data loads gets its picker late: look again for a few seconds.
    var soon = function () { global.setTimeout(check, 0); [400, 1200, 2500].forEach(function (ms) { global.setTimeout(needCheck, ms); }); };
    global.addEventListener('hashchange', soon);
    soon();
  }
  // The working place in the main header (paul 18 Nov 2026, "do the small and low risk"): on a page with no step bar
  // (the state picture, data, policy, guides), the header names the place this browser is working on, so it is never
  // lost between pages. A page with the bar already names it in the bar's "Working on" line and in the slim line that
  // rides at the top, so the header leaves it out there rather than say it twice. It links to that place's page.
  function headerPlace() {
    var d = global.document, head = d && d.querySelector('.site-header');
    if (!head) return;
    var line = head.querySelector('[data-hdr-place]'), w = working(), onBar = !!d.querySelector('.step-path');
    // While a view still shows its "Loading" line it has not drawn its step bar yet: leave the header as it is, so the
    // line does not appear for a moment and then go, pushing the page down and back up (Codex F6, 26 Nov 2026).
    if (!onBar && d.querySelector('#main > p.note[role="status"]')) return;
    var show = !!w && !onBar;
    head.classList.toggle('has-place', show);
    if (!show) { if (line) line.hidden = true; return; }
    if (!line) {
      line = d.createElement('p');
      line.className = 'hdr-place';
      line.setAttribute('data-hdr-place', '1');
      head.appendChild(line);
    }
    // The same words as the step bar's line: the place, with a way to change it.
    line.innerHTML = 'Working on: <a href="' + esc(go('#/place/' + encodeURIComponent(w.geoid))) + '"><strong>' + esc(w.label) + '</strong></a>' +
      ' <a class="hdr-place-change" href="' + esc(go('#/places')) + '" data-sp-pick="1">Change</a>';
    line.hidden = false;
  }
  headerPlace.bind = function () {
    if (headerPlace.bound || !global.document || typeof global.addEventListener !== 'function') return;
    headerPlace.bound = true;
    var later = function () { global.setTimeout(headerPlace, 0); };
    // After the hubs' router has drawn the new view (shell.js listens first), and when another tab changes the place.
    global.addEventListener('hashchange', later);
    global.addEventListener('storage', function (ev) { if (!ev || ev.key === WORK_KEY || ev.key === MEMBER_KEY) later(); });
    global.addEventListener('load', later);
    if (global.document.readyState === 'loading') global.document.addEventListener('DOMContentLoaded', later); else later();
  };
  headerPlace.bind();

  // Draws the bar into an element on a page outside the hubs (the full Market Analysis); Clear draws it again. at is
  // that page's own step (its file); geoid and label are the place it is on, when it has one.
  function mount(el, at, geoid, label) {
    if (!el) return;
    mount.el = el; mount.at = at;
    if (geoid && label) viewing(geoid, label);
    el.innerHTML = stepPath(true, at, geoid);
    bindStepBar();
    headerPlace();
  }
  if (global.LabShell) bindStepBar();

  global.LabStep = { PATH: PATH, OWN: OWN, product: product, placed: placed, withPlace: withPlace, WORK_KEY: WORK_KEY, MEMBER_KEY: MEMBER_KEY, working: working, setWorking: setWorking, viewing: viewing, keptSite: keptSite, nameFor: nameFor, headerPlace: headerPlace, clearWorking: clearWorking, path: stepPath, tenureHref: tenureHref, otherKind: otherKind, mount: mount, bind: bindStepBar,
    refresh: function () { if (bindStepBar.check) bindStepBar.check(); } };
})(window);
