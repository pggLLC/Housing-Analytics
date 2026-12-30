/* The calculator page's own setup (step bar styles, the place banner, links), shared by the rental and for-sale
   calculator pages: one copy, never two (6 Dec 2026: the for-sale page's inline copy kept the old "Analyzing <county>"
   banner after the rental page was fixed). */
(function () {
  'use strict';

  /* ── Inject workflow progress bar styles ─────────────────────────── */
  var s = document.createElement('style');
  s.textContent = [
    /* Sticky below the site header — see housing-needs-assessment.html. */
    /* F180 — standardized to 1200px to match HNA/PMA/Scenario/OF */
    '.hna-jurisdiction-banner{max-width:1400px;margin:12px auto 0;padding:0 18px;}',
    '.hna-jurisdiction-banner__inner{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 16px;background:color-mix(in oklab,var(--card) 88%,var(--accent) 12%);border:1px solid color-mix(in oklab,var(--border) 40%,var(--accent) 60%);border-radius:8px;flex-wrap:wrap;}',
    '.hna-jurisdiction-banner__info{display:flex;align-items:baseline;gap:4px;flex-wrap:wrap;}',
    '.hna-jurisdiction-banner__label{font-size:.8125rem;color:var(--muted);font-weight:600;margin-right:6px;}',
    '.hna-jurisdiction-banner__sub{font-size:.8125rem;color:var(--muted);margin-left:8px;}',
    '.hna-jurisdiction-banner__change{font-size:.8125rem;color:var(--accent);text-decoration:none;font-weight:700;white-space:nowrap;}',
    '.hna-jurisdiction-banner__change:hover{text-decoration:underline;}',
    '.hna-continue-panel{max-width:1400px;margin:32px auto 0;padding:0 18px 48px;}',
    '.hna-continue-panel__inner{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:20px 24px;background:var(--card);border:1px solid var(--border);border-radius:10px;flex-wrap:wrap;}',
    '.hna-continue-panel__text{flex:1;min-width:200px;}',
    '.hna-continue-panel__text strong{display:block;margin-bottom:4px;font-size:1rem;}',
    '.hna-continue-panel__text span{font-size:.88rem;color:var(--muted);}',
    '.hna-continue-panel__actions{display:flex;gap:10px;flex-wrap:wrap;}',
    '/* !important needed to override .btn\'s accent-bg + white-text — we want the secondary-surface styling here for AA contrast on small bold text. */',
    '.hna-save-btn{padding:10px 18px;background:var(--bg2) !important;border:1px solid var(--border);border-radius:6px;font-weight:700;cursor:pointer;color:var(--text) !important;}',
    '.hna-save-btn:hover{border-color:var(--accent);color:var(--accent) !important;}',
    '.hna-save-confirmation{padding:8px 16px;font-size:.85rem;font-weight:700;color:var(--good,#047857);margin-top:8px;}',
    '@media(max-width:640px){',
    '  .hna-continue-panel__inner{flex-direction:column;align-items:flex-start;}',
    '}'
  ].join('');
  document.head.appendChild(s);

  /* ── Jurisdiction banner ─────────────────────────────────────────── */
  function updateJurisdictionBanner() {
    var banner = document.getElementById('dcJurisdictionBanner');
    var nameEl = document.getElementById('dcJurisdictionName');
    var subEl  = document.getElementById('dcJurisdictionSub');
    if (!banner || !nameEl) return;

    var countyName = null;
    var cityName   = null;

    try {
      var ctx = window.JurisdictionUrlContext &&
        window.JurisdictionUrlContext.resolveSync &&
        window.JurisdictionUrlContext.resolveSync();
      if (ctx) {
        countyName = ctx.countyName || null;
        cityName = ctx.geoType === 'county' ? null : (ctx.displayName || null);
      }
    } catch (_) {}

    // A place named in the address (?geoid= or ?fips=) is the place this page
    // analyses: the county inputs are set from it, so the banner names it too.
    // The browser's saved project only names the place when the address does
    // not (Codex content QA C01, 22 Nov 2026: a saved Mesa County project
    // headed a Hinsdale County calculation).
    var urlNamesPlace = false;
    try {
      urlNamesPlace = !!(window.JurisdictionUrlContext &&
        window.JurisdictionUrlContext.isUrlContextPresent &&
        window.JurisdictionUrlContext.isUrlContextPresent());
    } catch (_) {}
    var countyFipsShown = null;
    try {
      var ctx0 = window.JurisdictionUrlContext && window.JurisdictionUrlContext.resolveSync &&
        window.JurisdictionUrlContext.resolveSync();
      if (ctx0 && ctx0.countyFips) countyFipsShown = String(ctx0.countyFips);
    } catch (_) {}

    if (!urlNamesPlace) try {
      var proj = window.WorkflowState && window.WorkflowState.getActiveProject();
      var jx = proj && (proj.jurisdiction || (proj.steps && proj.steps.jurisdiction));
      if (jx) {
        countyFipsShown = jx.countyFips || (jx.geoType === 'county' ? jx.geoid : null) || jx.fips || countyFipsShown;
        // jx.name is the SELECTED geography's own name, which for a
        // place/CDP is a city name (e.g. "Fruita (city)") — assigning it
        // to countyName unconditionally mislabeled it as a county
        // ("Fruita (city) County"). Only a county selection's own name
        // belongs in countyName; otherwise use jx.countyName (the true
        // containing county) and put the place name in cityName.
        if (jx.geoType === 'county') {
          countyName = jx.name || jx.countyName || null;
          cityName   = null;
        } else {
          countyName = jx.countyName || countyName;
          cityName   = jx.displayName || jx.name || jx.cityName || cityName;
        }
      }
    } catch (_) {}

    if (!countyName) {
      try {
        var sc = window.SiteState && window.SiteState.getCounty();
        if (sc && sc.name) countyName = sc.name;
      } catch (_) {}
    }

    // The county picked in the calculator wins over both: the banner names the
    // county whose limits the inputs use, also after the reader changes it here.
    var changedHere = false;
    try {
      var cSel = document.getElementById('dc-county-select');
      var picked = cSel && /^\d{5}$/.test(cSel.value || '') ? cSel.value : null;
      var shownFips = countyFipsShown ? ('08' + String(countyFipsShown).replace(/^08/, '').padStart(3, '0')).slice(-5) : null;
      if (picked && picked !== shownFips) {
        var opt = cSel.options[cSel.selectedIndex];
        var pickedName = opt ? String(opt.textContent).split(' \u2014 ')[0].trim() : null;
        if (pickedName) { countyName = pickedName; cityName = null; changedHere = !!shownFips; }
      } else if (picked && !countyName) {
        // Same county, but its name is not loaded yet: name it from the picker.
        var opt2 = cSel.options[cSel.selectedIndex];
        var name2 = opt2 ? String(opt2.textContent).split(' \u2014 ')[0].trim() : null;
        if (name2) countyName = name2;
      }
    } catch (_) {}

    if (countyName) {
      var countyLabel = /county$/i.test(countyName) ? countyName : countyName + ' County';
      nameEl.textContent = countyLabel;
      // Walkthrough 2026-10-20 (R4): a town opened here headed with its
      // county and no reason, so a reader couldn't tell whose figures these
      // are. HUD publishes rent and income limits by county, not by town.
      // With a town, this line is about the limits only: the step bar's "Working on" line names the place, so
      // the banner neither says "Analyzing" nor offers a second Change (QA F1, 6 Dec 2026; one Working-on line).
      var town = cityName ? String(cityName).replace(/\s*\((city|town|CDP|city and county)\)\s*$/i, '') : '';
      if (subEl) subEl.textContent = cityName
        ? '\u00b7 ' + town + ' is in ' + countyLabel + ', and HUD sets these limits by county, not by town.'
        : changedHere ? '\u00b7 County changed on this page.' : '';
      var labelEl = banner.querySelector && banner.querySelector('.hna-jurisdiction-banner__label');
      if (labelEl) labelEl.textContent = cityName ? 'Rent and income limits' : 'Analyzing';
      var changeEl = banner.querySelector && banner.querySelector('.hna-jurisdiction-banner__change');
      if (changeEl) changeEl.style.display = cityName ? 'none' : '';
      banner.removeAttribute('hidden');
    }
  }

  /* ── Read current deal calculator state from DOM ─────────────────── */
  function readDealState() {
    function safeVal(id) {
      var el = document.getElementById(id);
      return el ? el.value : null;
    }
    function safeChecked(id) {
      var el = document.getElementById(id);
      return el ? el.checked : null;
    }
    function outText(id) {
      var el = document.getElementById(id);
      var t = el ? String(el.textContent || '').trim() : '';
      // '—' is the panel's placeholder for "not computed", not a value.
      return t && t !== '\u2014' && t !== '-' ? t : null;
    }
    var modeEl = document.querySelector('input[name="dc-deal-mode"]:checked');
    var dealMode = modeEl && modeEl.value === 'ownership' ? 'ownership' : 'rental';

    // PC-2: an ownership save carries no tax-credit, basis, NOI or LIHTC-debt
    // field at all. The rental panel is still computed (and still sits in
    // the DOM, hidden) in ownership mode, so reading it here is what put
    // "Annual credits $1,440,000" on an ownership project's Recommendation.
    if (dealMode === 'ownership') {
      return {
        completedAt: new Date().toISOString(),
        dealMode:    'ownership',
        tdc:         safeVal('dc-tdc'),
        units:       safeVal('dc-units'),
        countyFips:  safeVal('dc-county-select'),
        saleTargetAmiPct: safeVal('dc-sale-target-ami'),
        outputs: {
          costPerUnit:        outText('dc-own-cost-per-unit'),
          maxAffordablePrice: outText('dc-own-max-price'),
          subsidyGapPerUnit:  outText('dc-own-gap-per-unit'),
          totalOwnershipGap:  outText('dc-own-total-gap')
        },
        // setStep merges into the saved step, so an earlier rental save's results are cleared, not left
        // for the Housing Outcome Score to read as this for-sale deal's gap.
        results: null
      };
    }
    return {
      completedAt:  new Date().toISOString(),
      dealMode:     'rental',
      creditType:   safeChecked('dc-rate-9') ? '9%' : '4%',
      tdc:          safeVal('dc-tdc'),
      units:        safeVal('dc-units'),
      minimumSetAsideElection: safeVal('dc-minimum-set-aside'),
      rentLimits: window.__DealCalc ? window.__DealCalc.getRentLimitsMetadata() : null,
      boostDesignation: (document.getElementById('dc-boost-designation') || {}).value || null,
      equityPrice:  safeVal('dc-equity-price'),
      noi:          safeVal('dc-noi'),
      dcr:          safeVal('dc-dcr'),
      interestRate: safeVal('dc-rate'),
      loanTerm:     safeVal('dc-term'),
      countyFips:   safeVal('dc-county-select'),
      unitMix: [20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140].reduce(function (acc, pct) {
        acc[pct] = {
          units: safeVal('dc-units-' + pct),
          enabled: safeChecked('dc-chk-' + pct),
          bedrooms: (document.getElementById('dc-br-' + pct) || {}).value || null
        };
        return acc;
      }, {}),
      outputs: {
        eligibleBasis:   (document.getElementById('dc-r-basis')    || {}).textContent || null,
        annualCredits:   (document.getElementById('dc-r-credits')  || {}).textContent || null,
        creditEquity:    (document.getElementById('dc-r-equity')   || {}).textContent || null,
        // State credit equity is its own source in Sources & Uses (#2160).
        stateCreditEquity: outText('dc-su-state'),
        annualRents:     (document.getElementById('dc-r-rents')    || {}).textContent || null,
        mortgageConst:   (document.getElementById('dc-r-mc')       || {}).textContent || null,
        firstMortgage:   (document.getElementById('dc-r-mortgage') || {}).textContent || null,
        gap:             (document.getElementById('dc-su-gap')     || {}).textContent || null
      },
      results: dealResults()
    };
  }

  // The numbers a later step scores from (js/housing-outcome-score.js reads results.gapPct). `outputs` above
  // is the displayed text; these come from the engine's own records. A gap the engine cannot work out stays
  // null with its reason, never 0.
  function dealResults() {
    var dc = window.__DealCalc;
    if (!dc || !dc.getOutputRecords || !dc.getResult) return null;
    var r = dc.getResult(), o = dc.getOutputRecords(r, 'rental');
    var num = function (rec) { return rec && typeof rec.value === 'number' && Number.isFinite(rec.value) ? rec.value : null; };
    var gap = num(o.fundingGap), tdc = num(o.totalDevelopmentCost);
    return {
      fundingGap: gap,
      fundingGapReason: gap == null ? (o.fundingGap && o.fundingGap.unavailableReason) || 'The Deal Calculator did not work out a funding gap.' : null,
      totalDevelopmentCost: tdc,
      // The engine's gap share of total cost (js/deal-engine.js gapPct, a fraction), in percent: the scorer's unit.
      gapPct: gap != null && tdc > 0 && r && typeof r.gapPct === 'number' && Number.isFinite(r.gapPct) ? r.gapPct * 100 : null
    };
  }

  // Expose for deal-comparison.js to capture snapshots
  window._dcReadDealState = readDealState;

  /* ── Save to project ─────────────────────────────────────────────── */
  // The calculator analyzes the county in its picker, which can differ from
  // the workflow's place, e.g. after a Scenario Builder link for another
  // county. The picker is the truth: the URL only seeds it, and a county
  // picked afterwards wins. The deal counts as this place's when the picked
  // county is the place or its county; otherwise it is recorded as saved for
  // the URL's place (when the picker still holds the URL's county context)
  // or for the picked county. With no county picked, the URL decides.
  function dealSaveGeography(j, urlGeoid, county, countyName) {
    if (!j || !j.geoid) return null;
    var here = [String(j.geoid)];
    if (j.countyFips) here.push(String(j.countyFips));
    var mine = { savedForGeoid: j.geoid, savedForName: j.displayName || j.name || null };
    var countyKnown = county && String(j.geoid).length !== 2 && (j.countyFips || String(j.geoid).length === 5);
    if (countyKnown) {
      if (here.indexOf(String(county)) !== -1) return mine;
      var urlPlace = urlGeoid && String(urlGeoid).length > 5 && here.indexOf(String(urlGeoid)) === -1;
      return urlPlace ? { savedForGeoid: String(urlGeoid), savedForName: null }
                      : { savedForGeoid: String(county), savedForName: countyName || null };
    }
    if (!urlGeoid || here.indexOf(String(urlGeoid)) !== -1) return mine;
    return { savedForGeoid: String(urlGeoid), savedForName: String(urlGeoid) === String(county) ? countyName || null : null };
  }

  function saveDealToProject() {
    if (!window.WorkflowState) return false;
    try {
      var snapshot = readDealState();
      var urlGeoid = null;
      try { urlGeoid = new URLSearchParams(window.location.search).get('geoid'); } catch (_) {}
      var countySel = document.getElementById('dc-county-select');
      var countyName = countySel && countySel.selectedIndex >= 0 && countySel.options[countySel.selectedIndex] ? countySel.options[countySel.selectedIndex].text : null;
      var where = dealSaveGeography(WorkflowState.getJurisdiction ? WorkflowState.getJurisdiction() : null,
        urlGeoid, countySel ? countySel.value || null : null, countyName);
      if (where) { snapshot.savedForGeoid = where.savedForGeoid; snapshot.savedForName = where.savedForName; }
      WorkflowState.setStep('deal', snapshot);
      // The Housing Outcome Score reads the saved deal step, so it is drawn again with this save's gap.
      if (window.HOSRenderer && typeof window.HOSRenderer.render === 'function') window.HOSRenderer.render();
      return true;
    } catch (e) {
      console.warn('[DealCalc] Failed to save to WorkflowState:', e);
      return false;
    }
  }

  /* ── Wire save + export buttons ──────────────────────────────────── */
  function wireSaveExport() {
    var saveBtn    = document.getElementById('dcSaveBtn');
    var exportBtn  = document.getElementById('dcExportBtn');
    var confirm    = document.getElementById('dcSaveConfirm');

    if (saveBtn) {
      saveBtn.addEventListener('click', function () {
        var ok = saveDealToProject();
        if (confirm) {
          confirm.hidden = false;
          if (!ok) confirm.textContent = 'Save failed — WorkflowState not available.';
          setTimeout(function () { confirm.hidden = true; }, 3500);
        }
      });
    }

    if (exportBtn) {
      exportBtn.addEventListener('click', function () {
        // L3 — IC packet PDF export. Toggle .dc-print-mode + stamp the
        // current date on <main> so the print CSS can render an IC-style
        // cover header and hide chrome (educational copy, sliders, the
        // "Add tranche" button, methodology accordions, etc.).
        var body = document.body;
        var mainEl = document.querySelector('main');
        var now = new Date();
        var dateStr = now.toLocaleString('en-US', {
          year: 'numeric', month: 'long', day: 'numeric',
          hour: 'numeric', minute: '2-digit'
        });
        body.classList.add('dc-print-mode');
        if (mainEl) mainEl.setAttribute('data-print-date', dateStr);
        // Use ExportPanel if available, fallback to native print dialog.
        // Either way, clean up the print-mode class after the dialog closes.
        var cleanup = function () {
          body.classList.remove('dc-print-mode');
          if (mainEl) mainEl.removeAttribute('data-print-date');
          window.removeEventListener('afterprint', cleanup);
        };
        window.addEventListener('afterprint', cleanup);
        var share = window.__DealCalcShare;
        if (share && typeof share.exportPdf === 'function' && window.DealReportPdf) {
          // The same deal report as "Download PDF" (text and real tables).
          var stamp = new Date().toISOString().slice(0, 10);
          share.exportPdf('coho-pro-forma-' + stamp + '.pdf').then(cleanup, cleanup);
        } else if (window.ExportPanel) {
          // A PDF download fires no afterprint, so take the page out of
          // print layout once the file is made (or the print fallback runs).
          var made = ExportPanel.exportDeal({});
          if (made && typeof made.then === 'function') made.then(cleanup, cleanup);
          else cleanup();
        } else {
          // Small delay lets the CSS class take effect before the print
          // dialog snapshots the page.
          setTimeout(function () { window.print(); }, 50);
        }
      });
    }
  }

  /* ── Init ────────────────────────────────────────────────────────── */
  function init() {
    updateJurisdictionBanner();
    document.addEventListener('jurisdiction-url-context:resolved', updateJurisdictionBanner);
    document.addEventListener('change', function (e) {
      if (e.target && e.target.id === 'dc-county-select') updateJurisdictionBanner();
    });
    wireSaveExport();
    // Fix #2: update progress bar step completion from WorkflowState
    if (window.WorkflowProgress) WorkflowProgress.refreshSteps('dcWorkflowProgress', 4);
    // LIHTC contextual tips for this step
    if (window.LihtcTips) {
      LihtcTips.render('lihtcTipsMount-dc',
        ['eligible_basis', 'equity_price', 'dscr', 'capital_stack'],
        { heading: 'Deal Structure Concepts' });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

}());
