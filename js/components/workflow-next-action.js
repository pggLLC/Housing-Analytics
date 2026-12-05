/**
 * workflow-next-action.js — "Recommended Next Action" banner component
 *
 * Renders a contextual banner on each workflow page telling the user
 * what step to take next.  Reads from WorkflowState.getProgress() and
 * the current page's data-step attribute (set on the analytics.js script tag).
 *
 * States:
 *   1. Current step incomplete, prior steps also incomplete → nudge to go back
 *   2. Current step incomplete, all priors done → "Complete this step, then…"
 *   3. Current step complete, next step exists → "Step complete! Continue to…"
 *   4. All 5 steps complete → "Workflow complete — export your summary"
 *
 * Mount:  Looks for an element with id="workflowNextAction" on the page.
 *         If absent, auto-creates one after the first .hero, .sb-hero,
 *         .dc-hero, or .sj-header element inside <main>.
 *
 * Depends on: workflow-state-core.js, workflow-state-api.js
 */
(function (global) {
  'use strict';

  /* ── Constants ─────────────────────────────────────────────────────── */

  /* ── The step sequence: read, never re-declared ──────────────────────
   *
   * workflow-progress.js STEPS is the canonical list and this file consumes
   * it. It used to keep a parallel copy, and the copy drifted — six keys with
   * Opportunity Finder first, against the rail's seven with Jurisdiction
   * first. Two producers of one sequence, so the same screen could show the
   * rail reading one step number and this banner reading another
   * (before 4 Dec 2026, "step 1 of 7" against "Step 2 of 6").
   *
   * The comment that stood here described an EARLIER instance of the same
   * drift ("Step 2 of 5" against "step 3 of 6") and its fix was to re-type the
   * list correctly. That is why it came back: a copy kept in step by hand goes
   * out of step the next time the other one moves. It moved twice — the first
   * two steps swapped, and step 7 was added.
   *
   * Missing step 7 was not a cosmetic fault. Recommendation is the synthesis:
   * workflow-progress.js calls it out as the step without which "the reader
   * finished the route holding six pages and no answer". Absent from this
   * list, the deal calculator announced itself as "Step 6 of 6" and pointed
   * nowhere, so the guided path ended one page short of its own conclusion.
   *
   * The fallback exists only for a page that loads this file without the rail;
   * on every guided-path page workflow-progress.js is loaded first.
   */
  var FALLBACK_STEPS = [
    { key: 'jurisdiction',   label: 'Pick a place',                     href: 'select-jurisdiction.html' },
    { key: 'hsa',            label: 'Your town\u2019s housing needs',     href: 'hna-what-housing-exists.html' },
    { key: 'market',         label: 'Market study',                     href: 'deal-market-analysis.html' },
    { key: 'deal',           label: 'Deal Calculator',                  href: 'deal-calculator.html' },
    { key: 'recommendation', label: 'Recommendation',                   href: 'recommendation.html' }
  ];

  var _canon = null;
  /** {keys, labels, urls} from the rail, resolved once the rail has loaded. */
  function canon() {
    if (_canon) return _canon;
    var WP = global.WorkflowProgress;
    // The route for the reader's product (for-sale swaps three slots for the
    // ownership tools); plain STEPS from a rail that predates product routes.
    var railSteps = WP && typeof WP.routeSteps === 'function' ? WP.routeSteps() : (WP && WP.STEPS);
    var fromRail = Object.prototype.toString.call(railSteps) === '[object Array]'
      && railSteps.length ? railSteps : null;
    var list = fromRail || FALLBACK_STEPS;
    var out = { keys: [], labels: {}, urls: {}, actions: {}, companions: {} };
    for (var i = 0; i < list.length; i++) {
      out.keys.push(list[i].key);
      // A routed slot is a different page, so the rental prose names do not apply.
      out.labels[list[i].key] = (!list[i].routed && STEP_LABEL_OVERRIDES[list[i].key]) || list[i].label;
      out.urls[list[i].key] = list[i].href;
      if (list[i].action) out.actions[list[i].key] = list[i].action;
      // A project with rental and for-sale homes keeps the rental page and
      // gains the for-sale one beside it.
      if (list[i].companion) out.companions[list[i].key] = list[i].companion;
    }
    // Only cache once the real list is in hand, so a fallback read during an
    // unlucky early call cannot freeze the wrong sequence for the page.
    if (fromRail) _canon = out;
    return out;
  }

  /* The rail's labels are short enough to fit the rail's node strip ("Deal",
   * "Scenarios"). Prose needs the full name. Keys absent here use the rail's. */
  var STEP_LABEL_OVERRIDES = {
    deal:     'Deal Calculator'
  };

  /* Steps a reader is not gated on finishing: Opportunity Finder is statewide
   * discovery, and Recommendation is the output, not a task. */
  var UNTRACKED_STEPS = { opportunity: 1, recommendation: 1 };

  /* Steps the route can skip: the Opportunity Finder is for choosing where to
   * work, and a reader who has chosen does not need it. Never offered as
   * "the next step"; pages that want it link to it themselves. */
  var OPTIONAL_STEPS = { opportunity: 1 };

  /* Other pages that ARE a step, beyond the one the rail links to.
   *
   * The rail carries one href per step — the page the guided route sends you
   * to. A step can be served by more than one page: step 3 is the needs
   * assessment, whose rail href is the first chapter, while
   * housing-needs-assessment.html is the same step's full 53-section report.
   * Without this, a reader on the full report gets no banner at all, because
   * URL detection is the only path on a page that renders no rail.
   *
   * Keys are page filenames; values are step keys that must exist in the rail. */
  var STEP_URL_ALIASES = {
    'housing-needs-assessment.html':      'hsa',
    'hna-who-lives-here.html':            'hsa',
    'hna-what-households-can-afford.html': 'hsa',
    'hna-where-its-heading.html':         'hsa',
    'hna-what-to-do.html':                'hsa',
    // The rail sends step 4 to Market Analysis in the new format (written from market-analysis.html by
    // scripts/build-market-analysis-hub.mjs). The old page stays up at its address and is the same step.
    'market-analysis.html':               'market',
    // Five steps since 4 Dec 2026: the Opportunity Finder chooses a place, so it is part of step 1; the Scenario
    // Builder refines the need, so it is part of step 2. Both keep their addresses.
    'lihtc-opportunity-finder.html':      'jurisdiction',
    'hna-scenario-builder.html':          'hsa'
  };
  var STEP_ACTIONS = {
    opportunity:  'Find a jurisdiction with strong LIHTC opportunity to focus your analysis.',
    jurisdiction: 'Lock in the jurisdiction you\'re analyzing for the rest of the workflow.',
    hsa:          'Review affordability gaps and housing need indicators.',
    market:       'Run a PMA scoring analysis for your target site.',
    scenario:     'Build demographic projection scenarios.',
    deal:         'Model your capital stack and pro forma.',
    recommendation: 'Read the synthesis of everything the earlier steps computed.'
  };

  /* ── Detect current page step ──────────────────────────────────────── */

  function _detectCurrentStep() {
    // Match by URL filename FIRST — unambiguous and stable. The page data-step
    // attributes were renumbered when the Opportunity Finder became step 1 of
    // the progress bar (6-step scheme: OF=1, jurisdiction=2, hsa=3, …), which
    // broke the old 5-step STEP_KEYS[num-1] mapping: HNA (data-step=3) resolved
    // to 'market', making the component think HNA was an incomplete *prior*
    // step and render a self-referential "Earlier Step Incomplete → Go to
    // Housing Needs Assessment" banner ON the HNA page (and similar on
    // market/scenario/deal). URL filenames map 1:1 to funnel steps regardless.
    var loc = (global.location.pathname.split('/').pop() || '').toLowerCase();
    var urls = canon().urls;
    if (STEP_URL_ALIASES[loc] && canon().keys.indexOf(STEP_URL_ALIASES[loc]) !== -1) {
      return STEP_URL_ALIASES[loc];
    }
    // A route can open a page with a query (deal-calculator.html?mode=ownership)
    // or an anchor; the page is the file name.
    function file(href) { return String(href).split(/[?#]/)[0]; }
    for (var key in urls) {
      if (loc === file(urls[key])) return key;
    }
    var comp = canon().companions;
    for (var ck in comp) {
      if (loc === file(comp[ck].href)) return ck;
    }
    // Fallback: data-step attribute (only consulted if the URL isn't a known
    // funnel page; numbering follows the 6-step progress-bar scheme:
    // 1=opportunity / 2=jurisdiction / 3=hsa / 4=market / 5=scenario / 6=deal).
    var scriptTag = document.querySelector('script[data-step]');
    if (scriptTag) {
      var num = parseInt(scriptTag.getAttribute('data-step'), 10);
      var ks = canon().keys;
      if (num >= 1 && num <= ks.length) return ks[num - 1];
    }
    return null;
  }

  /* True when the reader is on the for-sale companion of a step, not its page. */
  function _onCompanionPage(key) {
    var c = canon().companions[key];
    if (!c) return false;
    // A page that has more than one mode says which it is showing in
    // data-wf-page (the Deal Calculator: deal-calculator.html?mode=ownership).
    // Otherwise the file name and the query are the page.
    var declared = document.documentElement.getAttribute('data-wf-page');
    var here = declared
      || (global.location.pathname.split('/').pop() || '').toLowerCase() + (global.location.search || '');
    return here === String(c.href).split('#')[0];
  }

  /* "For the for-sale homes, also open …" for a step with a companion page. */
  function _companionSentence(key, onCompanion) {
    var c = canon().companions[key];
    if (!c) return '';
    if (onCompanion) {
      return ' For the rental homes, open <a href="' + canon().urls[key] + '">' + canon().labels[key] + '</a>.';
    }
    return ' For the for-sale homes, also open <a href="' + c.href + '">' + c.label + '</a>.';
  }

  /* ── Find or create mount element ──────────────────────────────────── */

  function _getMount() {
    var existing = document.getElementById('workflowNextAction');
    if (existing) return existing;

    // Auto-create after hero (or jurisdiction banner, or first h1 in main)
    var heroSelectors = ['.hero', '.sb-hero', '.dc-hero', '.sj-header', '.hna-jurisdiction-banner'];
    var anchor = null;
    for (var i = 0; i < heroSelectors.length; i++) {
      anchor = document.querySelector('main ' + heroSelectors[i]);
      if (anchor) break;
    }
    // Fallback: insert after the first container div that holds the h1
    if (!anchor) {
      var h1 = document.querySelector('main h1');
      if (h1) {
        // Walk up to find the wrapping div (not main itself)
        anchor = h1.parentElement;
        if (anchor && anchor.id === 'main-content') anchor = h1;
      }
    }
    if (!anchor) return null;

    var mount = document.createElement('div');
    mount.id = 'workflowNextAction';
    mount.setAttribute('role', 'status');
    mount.setAttribute('aria-live', 'polite');
    anchor.parentNode.insertBefore(mount, anchor.nextSibling);
    return mount;
  }

  /* ── Render ────────────────────────────────────────────────────────── */

  function _render() {
    var WS = global.WorkflowState;
    if (!WS || typeof WS.getProgress !== 'function') return;

    var currentStep = _detectCurrentStep();
    if (!currentStep) return;

    var mount = _getMount();
    if (!mount) return;

    var progress = WS.getProgress();
    var completed = (progress.completedSteps || []).slice();
    try {
      var jx = global.JurisdictionUrlContext &&
        global.JurisdictionUrlContext.resolveSync &&
        global.JurisdictionUrlContext.resolveSync();
      if (jx && (jx.countyFips || jx.fips || jx.geoid) && completed.indexOf('jurisdiction') === -1) {
        completed.push('jurisdiction');
      }
    } catch (_) {}
    // The Opportunity Finder is a discovery step — there's no "complete"
    // action to gate on (it's a browse view). Treat it as auto-complete so
    // downstream pages don't render a misleading "Earlier Step Incomplete →
    // Go to Opportunity Finder" banner just because the user landed via a
    // direct URL. (Since the five steps of 4 Dec 2026 the finder is part of
    // step 1 and has no key in the route, so this no longer counts anywhere.)
    if (completed.indexOf('opportunity') === -1) completed.push('opportunity');
    var CANON = canon();
    var STEP_KEYS = CANON.keys;
    var STEP_LABELS = CANON.labels;
    var STEP_URLS = CANON.urls;
    var currentIdx = STEP_KEYS.indexOf(currentStep);
    var currentDone = completed.indexOf(currentStep) !== -1;
    // Counted over TRACKED steps only. `completed` carries an auto-added
    // 'opportunity', so comparing its raw length against the tracked total
    // declared the workflow finished one real step early. Only keys the route
    // has count: since the five steps (4 Dec 2026) a saved 'scenario' is part of
    // step 2 and no step of its own, and counting it ended the path one step early.
    var completedCount = 0;
    for (var cc = 0; cc < completed.length; cc++) {
      if (!UNTRACKED_STEPS[completed[cc]] && STEP_KEYS.indexOf(completed[cc]) !== -1) completedCount++;
    }
    var nextIncomplete = null;
    // Only the jurisdiction is a prerequisite: every page keys its data off
    // it. The analyses before a page (HNA, Market Analysis, Scenario Builder)
    // are context the page can quote, never inputs it needs — the deal
    // calculator reads its own HUD/CHFA data and only the active project's
    // jurisdiction from WorkflowState. Until 2026-09-23 any skipped prior
    // step raised the amber "Earlier Step Incomplete → Go to …" warning, so a
    // reader who took the HNA's own "Next step → Deal Calculator" link was
    // told to go back to Market Analysis, then Scenario Builder. The site
    // offers those jumps; it must not scold them. Skipped analyses are named
    // in one quiet line under the page's own guidance instead.
    var PREREQUISITE_STEPS = { jurisdiction: 1 };
    var skippedContext = [];
    for (var si = 0; si < currentIdx; si++) {
      var sk = STEP_KEYS[si];
      if (completed.indexOf(sk) === -1 && !PREREQUISITE_STEPS[sk]) skippedContext.push(sk);
    }
    for (var ni = 0; ni < STEP_KEYS.length; ni++) {
      if (completed.indexOf(STEP_KEYS[ni]) === -1) {
        nextIncomplete = STEP_KEYS[ni];
        break;
      }
    }

    // Find the first incomplete step before current
    var firstIncompleteBeforeCurrent = null;
    for (var i = 0; i < currentIdx; i++) {
      if (completed.indexOf(STEP_KEYS[i]) === -1) {
        firstIncompleteBeforeCurrent = STEP_KEYS[i];
        break;
      }
    }

    // Determine banner state
    var icon, heading, body, actionUrl, actionLabel, variant;

    // "All done" = all real tracked steps from STEP_META complete. OF is
    // a discovery step (auto-complete above) so we don't gate on it here.
    var trackedCount = 0;
    for (var tk = 0; tk < STEP_KEYS.length; tk++) {
      if (!UNTRACKED_STEPS[STEP_KEYS[tk]]) trackedCount++;
    }
    if (completedCount >= trackedCount) {
      // State 4: All done
      icon    = '\u2705';  // checkmark
      variant = 'complete';
      heading = 'Workflow Complete';
      body    = 'All ' + trackedCount + ' steps are done. You can export a combined Project Impact Summary or revisit any step to refine your analysis.';
      actionUrl   = null;
      actionLabel = null;

    } else if (firstIncompleteBeforeCurrent && PREREQUISITE_STEPS[firstIncompleteBeforeCurrent] && !UNTRACKED_STEPS[currentStep]) {
      // State 1: a prerequisite (the jurisdiction) is missing. Untracked steps
      // (the Opportunity Finder is statewide discovery) read nothing from a
      // jurisdiction, so they get their own guidance instead of a prompt that
      // would be false there. Checked BEFORE
      // "current step done": the HNA chapters mark themselves complete on
      // read (#1833), so a first-time visitor with no jurisdiction used to see
      // "Step Complete → Continue to Jurisdiction" — a verdict on a step they
      // had not taken, pointing back to the start with no way back here.
      //
      // The site itself sends people here: the homepage links directly into
      // every guided-path page except step 1, so a first-time reader who picks
      // "Deal Calculator" off a job tile arrives with no jurisdiction. Telling
      // them an "Earlier Step" is "Incomplete" blames them for skipping a step
      // they were never shown, and dropping them on step 1 loses the thing
      // they actually asked for.
      //
      // So: say what the page needs, and carry the destination so choosing a
      // jurisdiction returns them here instead of stranding them at the top of
      // the path. `next` is read back through an allowlist in
      // jurisdiction-selector.js — it is a URL a stranger can set.
      var priorKey = firstIncompleteBeforeCurrent;
      icon    = '\u26A0\uFE0F';  // warning
      variant = 'skipped';
      heading = 'Choose a jurisdiction first';
      body    = 'This page reads its numbers from one Colorado community, so it has '
              + 'nothing to show until you pick one. You\'ll come straight back here.';
      actionUrl   = STEP_URLS[priorKey];
      var here = STEP_URLS[currentStep];
      // The needs assessment waits for a pick (#2536) and also offers State of
      // Colorado, so name that choice rather than a statewide view it no longer shows.
      // The Scenario Builder is part of the same step since the five steps
      // (4 Dec 2026) but keeps the general prompt.
      var onScenarioPage = /^hna-scenario-builder\.html$/.test((global.location.pathname.split('/').pop() || '').toLowerCase());
      if (currentStep === 'hsa' && !onScenarioPage) {
        heading = 'Pick a place to see its numbers';
        body    = 'Choose a county, a town, or State of Colorado and this page fills in. '
                + 'You\'ll come straight back here.';
      }
      if (priorKey === 'jurisdiction' && here) {
        actionUrl += (actionUrl.indexOf('?') === -1 ? '?' : '&')
          + 'next=' + encodeURIComponent(here);
      }
      actionLabel = 'Choose a jurisdiction \u2192';

    } else if (currentDone && nextIncomplete && !UNTRACKED_STEPS[currentStep]) {
      // State 3: Current step done, next step exists. Not for untracked steps:
      // "Step Complete" on a statewide page a reader has just opened is a
      // verdict on nothing; they get the current-step guidance below instead.
      var nextKey = nextIncomplete;
      icon    = '\u2192';  // arrow
      variant = 'next';
      heading = 'Step Complete';
      body    = (CANON.actions[nextKey] || STEP_ACTIONS[nextKey]) + _companionSentence(nextKey, false);
      actionUrl   = STEP_URLS[nextKey];
      actionLabel = 'Continue to ' + STEP_LABELS[nextKey] + ' \u2192';

    } else if (!currentDone || UNTRACKED_STEPS[currentStep]) {
      // State 2: Current step incomplete (or untracked), all priors done
      // The next step to recommend skips optional ones. On Select
      // Jurisdiction this banner said "Go on to Opportunity Finder" while the
      // page's own button said "Begin Housing Needs Assessment (step 3)" and
      // called step 2 optional: two prominent, different answers to "what
      // next". The optional step is still offered by the page itself.
      var nextAfterCurrent = null;
      for (var na = currentIdx + 1; na < STEP_KEYS.length; na++) {
        if (OPTIONAL_STEPS[STEP_KEYS[na]]) continue;
        nextAfterCurrent = STEP_KEYS[na];
        break;
      }
      // Sent here from another step to pick a place (select-jurisdiction.html?next=…): the banner names that step,
      // as the page's own button does, not the Needs Assessment (launch audit, 25 Nov: opened from Market Analysis,
      // the page said "continue to Housing Needs Assessment"). Only an allowlisted step href comes back from
      // returnTarget, and only one the canon lists is used.
      if (currentStep === 'jurisdiction') {
        var back = null;
        try { back = global.JurisdictionSelector && global.JurisdictionSelector.returnTarget(); } catch (e) { back = null; }
        for (var bk = 0; back && bk < STEP_KEYS.length; bk++) {
          if (STEP_URLS[STEP_KEYS[bk]] === back && STEP_KEYS[bk] !== 'jurisdiction') { nextAfterCurrent = STEP_KEYS[bk]; break; }
        }
      }
      icon    = '\uD83D\uDCCB';  // clipboard
      variant = 'current';
      heading = 'Step ' + (currentIdx + 1) + ' of ' + STEP_KEYS.length;
      var onComp = _onCompanionPage(currentStep);
      body    = (onComp && CANON.companions[currentStep].action) || CANON.actions[currentStep] || STEP_ACTIONS[currentStep];
      body   += _companionSentence(currentStep, onComp);
      if (nextAfterCurrent) {
        body += ' When you\'re done, you\'ll continue to ' + STEP_LABELS[nextAfterCurrent] + '.';
      }
      if (skippedContext.length) {
        var names = [];
        for (var ci = 0; ci < skippedContext.length; ci++) names.push(STEP_LABELS[skippedContext[ci]]);
        // The link ends the line rather than sitting mid-sentence: the 44px
        // touch target (responsive.css) would otherwise break the sentence.
        body += ' <span class="wf-next-action__advisory">Optional context not yet run: ' + names.join(', ') +
          '. Results here do not depend on it. <a href="' + STEP_URLS[skippedContext[0]] + '">Open ' + STEP_LABELS[skippedContext[0]] + '</a></span>';
      }
      // #1837 F3: from step 4 on, "what do I do next" had no forward control;
      // the only link in this state was the optional-context one, which points
      // BACK. The route must always offer the next step, whether or not this
      // one has been marked done — no later step needs this one's output.
      actionUrl   = nextAfterCurrent ? STEP_URLS[nextAfterCurrent] : null;
      actionLabel = nextAfterCurrent ? 'Go on to ' + STEP_LABELS[nextAfterCurrent] + ' \u2192' : null;

    } else {
      // Edge case: hide
      mount.hidden = true;
      return;
    }

    // One "next" per HNA part. The banner's step-level answer ("Continue to
    // Market Analysis") sent a reader of part 1 past parts 2-5, while the
    // part's own handoff said "Next: Who lives here". On parts 1-4 the banner
    // now points where the handoff does; after the last part both say Market.
    var carryPlace = false;
    if (currentStep === 'hsa' && (variant === 'next' || variant === 'current')) {
      var part = _nextHnaPart();
      if (part) {
        // Both come from the page's DOM and go into innerHTML below, so they
        // are escaped (the href is also limited to hna-*.html).
        actionUrl   = _escHtml(part.href);
        actionLabel = 'Next part: ' + _escHtml(part.label) + ' \u2192';
        body        = 'The needs assessment has five parts. Read them in order, or jump to any part from the list at the end of the page. Market Analysis comes after the last part.';
      } else if (actionUrl && /market-analysis\.html/.test(actionUrl)) {
        carryPlace = true;
      }
    }

    // Build HTML
    mount.hidden = false;
    mount.className = 'wf-next-action wf-next-action--' + variant;
    mount.innerHTML =
      '<div class="wf-next-action__inner">' +
        '<span class="wf-next-action__icon" aria-hidden="true">' + icon + '</span>' +
        '<div class="wf-next-action__text">' +
          '<strong class="wf-next-action__heading">' + heading + '</strong>' +
          '<span class="wf-next-action__body">' + body + '</span>' +
        '</div>' +
        (actionUrl
          ? '<a class="wf-next-action__cta" href="' + actionUrl + '"' + (carryPlace ? ' data-carry-place' : '') + '>' + actionLabel + '</a>'
          : '') +
      '</div>';
  }

  // The next HNA part, as the part's own handoff names it (generated by
  // scripts/hna/build_hna_views.py). Null on the last part, where the handoff
  // leads to Market Analysis, and on pages with no handoff.
  function _escHtml(t) {
    return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function _nextHnaPart() {
    var a = document.querySelector('#hnaChapterHandoff .hna-handoff__actions a[href]');
    if (!a) return null;
    var href = a.getAttribute('href') || '';
    if (!/^hna-[a-z-]+\.html$/.test(href)) return null;
    var label = (a.textContent || '').replace(/^\s*Next:\s*/, '').replace(/\s*\u2192\s*$/, '').trim();
    return label ? { href: href, label: label } : null;
  }

  // Links marked data-carry-place open Market Analysis on the place the
  // reader was looking at. The place is read when the link is followed, not
  // when it is drawn: the HNA selector can change after the banner renders.
  function _carryPlace(e) {
    var a = e.target && e.target.closest ? e.target.closest('a[data-carry-place]') : null;
    if (!a) return;
    var N = global.NextActionCTA;
    var j = N && typeof N.getActiveJurisdiction === 'function' ? N.getActiveJurisdiction() : null;
    if (!j || !j.fips || !/^\d{5}(\d{2})?$/.test(String(j.fips))) return;
    // Only a fixed page and checked values reach the href: the jurisdiction
    // can come from the URL, which a stranger can set.
    var base = (a.getAttribute('href') || '').split('?')[0].split('#')[0];
    if (!/^(deal-)?market-analysis\.html$/.test(base)) return;
    var fips = String(j.fips);
    var geoType = /^(place|cdp|county)$/.test(j.geoType) ? j.geoType : (fips.length === 7 ? 'place' : 'county');
    a.setAttribute('href', base + '?fips=' + fips + '&geoType=' + geoType + '&auto=1');
  }

  /* ── Init ──────────────────────────────────────────────────────────── */

  function init() {
    _render();

    // Re-render when workflow state updates
    document.addEventListener('workflow:step-updated', _render);
    // Another project can carry another product, so the route is re-read.
    document.addEventListener('workflow:project-loaded', function () { _canon = null; _render(); });
    document.addEventListener('jurisdiction-url-context:resolved', _render);
    // A new product changes the route, so the cached sequence is stale.
    document.addEventListener('workflow:product-changed', function () { _canon = null; _render(); });
    // The page switched mode (the Deal Calculator's rental/ownership toggle).
    document.addEventListener('workflow:page-changed', _render);
  }

  // mousedown and keydown run before the browser follows the link, so a
  // middle-click or Enter opens the carried URL too. Registered at load, not
  // in init(), so a link is never followed before the listener exists.
  ['mousedown', 'keydown', 'click'].forEach(function (t) {
    document.addEventListener(t, _carryPlace, true);
  });

  // Run after DOM ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    // Defer slightly to ensure WorkflowState is initialized
    setTimeout(init, 0);
  }

  // Expose for testing. `steps` is the resolved sequence this banner is
  // using, so a guard can prove it equals the rail's rather than trusting
  // that it still reads from it.
  global.WorkflowNextAction = {
    render: _render,
    steps: function () { return canon(); },
    fallbackSteps: function () { return FALLBACK_STEPS.slice(); },
    urlAliases: function () { return STEP_URL_ALIASES; }
  };

})(typeof window !== 'undefined' ? window : this);
