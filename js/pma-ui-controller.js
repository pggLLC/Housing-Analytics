/**
 * js/pma-ui-controller.js
 * UI controller for the enhanced PMA delineation tool on market-analysis.html.
 *
 * Responsibilities:
 *  - Tab switching between buffer / commuting / hybrid methods
 *  - Show/hide layer picker for non-buffer modes
 *  - Hook into the existing pmaRunBtn click to trigger PMAAnalysisRunner
 *  - Drive the progress bar (step label, fill width, %, step count)
 *  - Render justification narrative, subsidy-expiry risk, and incentive badges
 *  - "Explain Score" and "Export Audit Trail" buttons
 *
 * Depends on (loaded before this script, all deferred):
 *   window.PMAAnalysisRunner   — js/pma-analysis-runner.js
 *   window.PMAJustification    — js/pma-justification.js
 *   window.PMAEngine           — js/market-analysis.js
 *
 * Backward-compatible: when PMAAnalysisRunner is absent the existing
 * buffer-based flow continues to work uninterrupted.
 */
(function () {
  'use strict';

  /* ── Chart loading-state helpers (self-contained for this page) ──── */
  function _showChartLoading(canvasId) {
    var el = document.getElementById(canvasId);
    if (!el) return;
    var box = el.closest('.chart-box') || el.parentElement;
    if (!box) return;
    box.style.position = 'relative';
    var overlay = box.querySelector('.chart-loading');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.className = 'chart-loading';
      overlay.innerHTML = '<div class="chart-spinner"></div><span class="chart-loading-label">Loading\u2026</span>';
      box.appendChild(overlay);
    }
    overlay.hidden = false;
  }
  function _hideChartLoading(canvasId) {
    var el = document.getElementById(canvasId);
    if (!el) return;
    var box = el.closest('.chart-box') || el.parentElement;
    if (!box) return;
    var overlay = box.querySelector('.chart-loading');
    if (overlay) overlay.hidden = true;
  }

  /* ── CSS for active tab state (injected once) ────────────────────── */
  var STYLE_INJECTED = false;
  function _injectStyle() {
    if (STYLE_INJECTED || typeof document === 'undefined') return;
    STYLE_INJECTED = true;
    var s = document.createElement('style');
    s.textContent = [
      '.pma-tab{background:var(--card,#1e1e1e);color:var(--text,#eee);transition:background .15s,border-color .15s;}',
      '.pma-tab--active{background:var(--accent,#096e65)!important;color: var(--on-accent, #fff)!important;',
      '  border-color:var(--accent,#096e65)!important;}',
      '.pma-tab:hover:not(.pma-tab--active){background:var(--border,#2a2a2a);}',
      '#pmaProgressFill{will-change:width;}',
      '.pma-restored-banner{padding:.4rem .75rem;background:var(--card-alt,rgba(9,110,101,.12));',
      '  border-left:3px solid var(--accent,#096e65);border-radius:4px;font-size:.82rem;margin:.5rem 0;}',
      '.pma-restored-banner__dismiss{margin-left:.5rem;font-size:.8125rem;background:none;',
      '  border:1px solid var(--accent,#096e65);border-radius:3px;',
      '  color:var(--accent,#096e65);cursor:pointer;}'
    ].join('');
    document.head.appendChild(s);
  }

  /* ── Element references ─────────────────────────────────────────── */
  function $id(id) { return document.getElementById(id); }

  function _dataScopeBadge(scope, options) {
    if (window.DataScope && typeof window.DataScope.scopeBadge === 'function') {
      return window.DataScope.scopeBadge(scope, options || {});
    }
    return scope === 'county'
      ? '<span class="ds-pill ds-pill--county" style="display:inline-block;padding:1px 6px;border-radius:3px;font-size:.8125rem;font-weight:600;line-height:1.3;background:var(--warn-dim,#3f2a1a);color:var(--warn,#fbbf24);border:1px solid var(--warn,#fbbf24);">county-scope</span>'
      : '';
  }

  /* ── Internal state ─────────────────────────────────────────────── */
  // CHFA tightening (2026-06-11): default to Tract picker. CHFA Market
  // Study Guide (Appendix A, 2027-28 QAP) does not allow radius boundaries
  // — the PMA must be defined by whole census tracts justified by
  // municipal/county/tract/natural/school-district boundaries. The other
  // modes (buffer/commuting/hybrid) remain available for screening only.
  var _method       = 'tract';
  var TRACT_PICKER_ENABLED = true;
  // 3 mi is the buffer default when the user falls back to a radius
  // screening mode (more honest than the previous 5 mi, which routinely
  // swept neighboring incorporated places into the buffer).
  var _bufferMiles  = 3;
  var _lastScoreRun = null;
  var _running      = false;
  var _conclusionRevision = 0;

  // Invalidate both the displayed conclusions and callbacks from older runs.
  function _clearConclusions() {
    _conclusionRevision++;
    _lastScoreRun = null;
    ['pmaJustificationCard', 'lihtcConceptCard', 'pmaExplainScoreBtn'].forEach(function (id) {
      var c = $id(id);
      if (c) c.hidden = true;
    });
    ['pmaJustificationNarrative', 'pmaSubsidyRiskList', 'pmaAbsorptionRiskBody',
      'pmaIncentiveBadges', 'lihtcConceptCard'].forEach(function (id) {
      var c = $id(id);
      if (c) c.textContent = '';
    });
    var audit = $id('pmaExportAuditJson');
    if (audit) audit.disabled = true;
  }

  /* ── Preload CHFA LIHTC and AMI gap data for predictor enrichment ── */
  (function _preloadPredictorData() {
    if (typeof fetch !== 'function') return;
    var resolver = (typeof window.resolveAssetUrl === 'function') ? window.resolveAssetUrl : function (p) { return p; };

    // CHFA LIHTC awards
    fetch(resolver('data/chfa-lihtc.json')).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (data) {
      window._chfaLihtcCache = data;
    }).catch(function () {});

    // AMI gap by county
    fetch(resolver('data/co_ami_gap_by_county.json')).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (data) {
      window._amiGapCache = data;
    }).catch(function () {});
  })();

  /**
   * Count CHFA awards in a county from the last 5 years (2021-2026).
   */
  function _applyChfaAwards(dealInputs, countyFips, chfaData) {
    if (!chfaData || !chfaData.features) return;
    var count = 0;
    var fips = String(countyFips).padStart(5, '0');
    for (var i = 0; i < chfaData.features.length; i++) {
      var props = chfaData.features[i].properties;
      if (!props) continue;
      var projFips = String(props.CNTY_FIPS || '').padStart(5, '0');
      if (projFips !== fips) continue;
      var yr = parseInt(props.YR_ALLOC, 10);
      if (yr >= 2021 && yr <= 2026) count++;
    }
    dealInputs.chfaHistoricalAwards = count;
  }

  /**
   * Look up the county affordability gap score from AMI gap data.
   */
  function _applyAmiGap(dealInputs, countyFips, amiGapData) {
    if (!amiGapData || !amiGapData.counties) return;
    var fips = String(countyFips).padStart(5, '0');
    for (var i = 0; i < amiGapData.counties.length; i++) {
      var c = amiGapData.counties[i];
      if (String(c.fips).padStart(5, '0') === fips) {
        // Compute a 0-100 affordability gap score from coverage at 50% AMI
        // Lower coverage = higher gap. Renter-based coverage can exceed 1
        // (supply surplus), so clamp to [0, 100].
        var coverage50 = c.coverage_le_ami_pct && c.coverage_le_ami_pct['50'];
        if (coverage50 != null) {
          dealInputs.countyAffordabilityGap = Math.max(0, Math.min(100, Math.round((1 - coverage50) * 100)));
        }
        // Pass AMI-specific gap unit counts for the enhanced predictor.
        // County convention: units − households, NEGATIVE = deficit. A
        // positive value is a surplus — clamp to 0 instead of abs()-ing
        // it into phantom need.
        // The thresholds are cumulative ("at or below"), so they are turned
        // into non-overlapping bands before the predictor sums them.
        var P = window.LIHTCDealPredictor;
        var shortfall = P && P.amiShortfallFromCounty ? P.amiShortfallFromCounty(c) : null;
        if (shortfall && !dealInputs.ami30UnitsNeeded) {
          dealInputs.ami30Scope = 'area';
          dealInputs.ami30UnitsNeeded = shortfall.ami30UnitsNeeded;
          dealInputs.ami50UnitsNeeded = shortfall.ami50UnitsNeeded;
          dealInputs.ami60UnitsNeeded = shortfall.ami60UnitsNeeded;
        }
        if (shortfall && !dealInputs.amiGapCumulative) dealInputs.amiGapCumulative = shortfall.amiGapCumulative;
        break;
      }
    }
  }

  /* ── Progress bar helpers ────────────────────────────────────────── */
  function _progressShow() {
    var wrap = $id('pmaProgressWrap');
    if (wrap) wrap.style.display = 'block';
  }
  function _progressHide() {
    var wrap = $id('pmaProgressWrap');
    if (wrap) wrap.style.display = 'none';
  }
  function _progressUpdate(step) {
    var label = $id('pmaProgressLabel');
    var pct   = $id('pmaProgressPct');
    var fill  = $id('pmaProgressFill');
    var bar   = $id('pmaProgressBar');
    var steps = $id('pmaProgressSteps');
    var total = (window.PMAAnalysisRunner && window.PMAAnalysisRunner.STEPS)
      ? window.PMAAnalysisRunner.STEPS.length : 9;

    if (label) label.textContent = step.label  || '…';
    if (pct)   pct.textContent   = step.pct    + ' %';
    if (fill)  fill.style.width  = step.pct    + '%';
    if (bar)   bar.setAttribute('aria-valuenow', String(step.pct));
    if (steps) steps.textContent = 'Step ' + step.index + ' of ' + total;
    if (window.__announceUpdate) window.__announceUpdate(step.label);
  }
  function _progressComplete() {
    var fill  = $id('pmaProgressFill');
    var pct   = $id('pmaProgressPct');
    var label = $id('pmaProgressLabel');
    var bar   = $id('pmaProgressBar');
    if (fill)  fill.style.width = '100%';
    if (pct)   pct.textContent  = '100 %';
    if (label) label.textContent = 'Analysis complete ✓';
    if (bar)   bar.setAttribute('aria-valuenow', '100');
    // Auto-hide after 1.5 s
    setTimeout(_progressHide, 1500);
  }

  /* ── Render LIHTC concept card ───────────────────────────────────── */
  function _renderConceptCard(scoreRun) {
    var card = $id('lihtcConceptCard');
    if (!card) return;

    var predictor = (typeof window !== 'undefined') ? window.LIHTCDealPredictor : null;
    var bridge    = (typeof window !== 'undefined') ? window.HNAMarketBridge    : null;
    if (!predictor) { card.hidden = true; return; }

    // Build need profile if bridge available
    var needProfile = null;
    var hnaState    = (typeof window !== 'undefined' && window.HNAState) ? window.HNAState : null;
    var hnaData     = hnaState ? (hnaState.chasData || hnaState.affordabilityGap || null) : null;
    if (bridge && hnaData) {
      needProfile = bridge.buildNeedProfile(hnaData, scoreRun && scoreRun.pma);
    }

    // Assemble deal inputs
    var proposedUnits = parseInt(($id('pmaProposedUnits') || {}).value || '60', 10) || 60;
    var pmaScore    = null;
    var pmaResult   = scoreRun && (scoreRun.pma || scoreRun._analysisResults);
    if (pmaResult)  pmaScore = pmaResult.pma_score || pmaResult.score || null;

    var dealInputs = {
      pmaScore:           pmaScore,
      proposedUnits:      proposedUnits,
      competitiveSetSize: scoreRun && scoreRun.competitiveSet
        ? (scoreRun.competitiveSet.competitiveSetSize || 0) : 0
    };

    if (needProfile && bridge) {
      dealInputs = bridge.toDealInputs(needProfile, dealInputs);
    }

    // Wire CHFA historical awards — count projects in selected county with
    // YR_ALLOC in last 5 years (2021-2026) from cached chfa-lihtc.json
    var countyFips = dealInputs.geoid || null;
    if (!countyFips) {
      try {
        var _proj = window.WorkflowState && window.WorkflowState.getActiveProject();
        var _jx   = _proj && (_proj.jurisdiction || (_proj.steps && _proj.steps.jurisdiction));
        // WorkflowState / select-jurisdiction.js / HNA all write the
        // county FIPS to `jx.fips` — the `jx.countyFips` field doesn't
        // exist anywhere in the schema, so this lookup silently returned
        // undefined and the PMA CHFA-awards / AMI-gap data never wired
        // when the user came from a prior workflow step.
        if (_jx && _jx.fips) countyFips = _jx.fips;
      } catch (_) {}
      if (!countyFips) {
        try {
          var _sc = window.SiteState && window.SiteState.getCounty();
          if (_sc && _sc.fips) countyFips = _sc.fips;
        } catch (_) {}
      }
      // Last resort: the county most of the market area's tracts sit in.
      if (!countyFips && pmaResult) {
        var _ids = pmaResult._tractIds || pmaResult.tractGeoids || [];
        var _n = {};
        _ids.forEach(function (g) {
          var f = String(g || '').slice(0, 5);
          if (/^08\d{3}$/.test(f)) _n[f] = (_n[f] || 0) + 1;
        });
        Object.keys(_n).forEach(function (f) { if (!countyFips || _n[f] > _n[countyFips]) countyFips = f; });
      }
    }
    if (countyFips) {
      dealInputs.geoid = countyFips;
      // CHFA historical awards (from cached data if available)
      if (window._chfaLihtcCache) {
        _applyChfaAwards(dealInputs, countyFips, window._chfaLihtcCache);
      }
      // County affordability gap (from cached data if available)
      if (window._amiGapCache) {
        _applyAmiGap(dealInputs, countyFips, window._amiGapCache);
      }
    }

    // Wire soft funding data from SoftFundingTracker if loaded
    if (window.SoftFundingTracker && typeof window.SoftFundingTracker.check === 'function' && countyFips) {
      try {
        var fundResult = window.SoftFundingTracker.check(countyFips, new Date().getFullYear());
        if (fundResult && typeof fundResult.available === 'number'
            && Number.isFinite(fundResult.available) && fundResult.available >= 0) {
          dealInputs.softFundingAvailable = fundResult.available;
        }
      } catch (_) {}
    }

    // Use enhanced predictor when available, fall back to base
    var rec = (window.LIHTCDealPredictorEnhanced
      ? window.LIHTCDealPredictorEnhanced.predictEnhanced(dealInputs).base
      : predictor.predictConcept(dealInputs));

    // The mix check's county files load once per page; draw again when they arrive.
    if (rec.mixCheck && rec.mixCheck.pending && predictor.whenMixDataReady) {
      var _rev = _conclusionRevision;
      predictor.whenMixDataReady().then(function () { if (_rev === _conclusionRevision) _renderConceptCard(scoreRun); });
    }

    // Compute housing needs fit when HNA data is available
    var hnsFit = null;
    var hnaFitAnalyzer = window.HousingNeedsFitAnalyzer;
    if (hnaFitAnalyzer && needProfile) {
      hnsFit = hnaFitAnalyzer.analyzeHousingNeedsFit(needProfile, rec, { proposedUnits: proposedUnits });
    }

    // Use the full renderer when available (preferred)
    var renderer = window.LIHTCConceptCardRenderer;
    if (renderer && typeof renderer.render === 'function') {
      renderer.render(card, rec, hnsFit);
      _renderDealHandoffScopeNote(card, dealInputs);
      return;
    }

    // Fallback: inline renderer (kept in sync with LIHTCConceptCardRenderer)
    _drawConceptCard(card, rec, hnsFit);
    _renderDealHandoffScopeNote(card, dealInputs);
  }

  function _renderDealHandoffScopeNote(card, dealInputs) {
    if (!card || !dealInputs) return;
    var parts = [];
    if (dealInputs.countyAffordabilityGap != null) {
      parts.push('county affordability gap');
    }
    if (dealInputs.chfaHistoricalAwards != null) {
      parts.push('CHFA award count');
    }
    if (!parts.length) return;
    var note = document.createElement('p');
    note.className = 'pma-deal-handoff-scope-note';
    note.style.cssText = 'margin:.5rem 0 0;font-size:.8125rem;color:var(--text-muted,#aaa);line-height:1.4;';
    note.innerHTML = '<strong>Deal handoff inputs:</strong> ' + _esc(parts.join(' and ')) + ' ' +
      _dataScopeBadge('county', { inline: true }) +
      ' <span style="color:var(--text-muted,#aaa)">County-scope context; not site- or place-specific.</span>';
    card.appendChild(note);
  }

  // Need notes and the pencil sentence (js/mix-check.js), for when the full
  // renderer is not loaded; LIHTCConceptCardRenderer.mixCheckHtml is the full form.
  function _mixCheckFallbackHtml(mc) {
    if (!mc) return '';
    var small = 'margin:.35rem 0 0;font-size:.8125rem;color:var(--text-muted,#aaa);';
    return '<section aria-label="Need the homes-short counts miss, and whether the mix pays its way" style="margin:.75rem 0 0;font-size:.85rem;overflow-wrap:anywhere;">' +
      (mc.notes && mc.notes.length ? '<h4 style="margin:0 0 .25rem;font-size:.85rem;">Renters the homes-short counts miss</h4><ul style="margin:0;padding-left:1.25rem;">' +
        mc.notes.map(function (n) { return '<li>' + _esc(n) + '</li>'; }).join('') + '</ul>' : '') +
      '<h4 style="margin:.5rem 0 .25rem;font-size:.85rem;">Does this mix pay its way over 15 years?</h4>' +
      (mc.sentence ? '<p style="margin:0;">' + _esc(mc.sentence) + '</p>' +
        (mc.assumptionsText ? '<p style="' + small + '">' + _esc(mc.assumptionsText) + '</p>' : '')
        : '<p style="' + small + '">Not available: ' + _esc(mc.unavailableReason || 'no reason recorded.') + '</p>') +
      '</section>';
  }

  function _drawConceptCard(card, rec, hnsFit) {
    var badge    = _esc(rec.confidenceBadge || '');
    var conf     = _esc(rec.confidence     || '');
    var exec     = _esc(rec.recommendedExecution || '');
    var concept  = _esc(rec.conceptType   || '');
    var headline = exec + ' ' + _capitalise(concept) + ' Housing';

    var unitMix = rec.suggestedUnitMix || {};
    var amiMix  = rec.suggestedAMIMix  || {};
    var matrix  = rec.suggestedMatrix  || null;
    var stack   = rec.indicativeCapitalStack || {};

    function _row(label, value) {
      return '<tr><td style="padding:.25rem .5rem;color:var(--text-muted,#aaa);">' + _esc(label) + '</td>' +
             '<td style="padding:.25rem .5rem;font-weight:600;">' + _esc(String(value)) + '</td></tr>';
    }

    function _renderAmiMatrix(m) {
      // m: { tiers:[{ami, studio, oneBR, twoBR, threeBR, fourBRPlus, total}…], totals:{…, all} }
      var BED_LABELS = [
        { key: 'studio',     label: 'Studio' },
        { key: 'oneBR',      label: '1-BR'   },
        { key: 'twoBR',      label: '2-BR'   },
        { key: 'threeBR',    label: '3-BR'   },
        { key: 'fourBRPlus', label: '4-BR+'  }
      ];
      var bedCols = BED_LABELS.filter(function (b) {
        // Drop columns that are zero across all rows AND zero in totals,
        // so 4-BR doesn't add visual clutter when no 4-BR units are
        // proposed (the common case for non-large-family concepts).
        var allZero = m.tiers.every(function (t) { return !(t[b.key] > 0); });
        return !allZero || (m.totals && m.totals[b.key] > 0);
      });
      var th = function (txt, align) {
        return '<th style="padding:.25rem .5rem;text-align:' + (align || 'right') +
               ';font-weight:600;color:var(--text-muted,#aaa);border-bottom:1px solid var(--border,#444);">' +
               _esc(txt) + '</th>';
      };
      var td = function (txt, weight, align) {
        return '<td style="padding:.25rem .5rem;text-align:' + (align || 'right') +
               ';font-weight:' + (weight || 'normal') + ';">' + _esc(txt) + '</td>';
      };
      var header = '<tr>' + th('AMI tier', 'left') +
                   bedCols.map(function (b) { return th(b.label); }).join('') +
                   th('Row total') + '</tr>';
      var rows = m.tiers.map(function (t) {
        return '<tr>' +
          td(t.ami + '% AMI', '600', 'left') +
          bedCols.map(function (b) { return td(String(t[b.key] || 0)); }).join('') +
          td(String(t.total || 0), '700') +
        '</tr>';
      }).join('');
      var totals = m.totals || {};
      var totalsRow =
        '<tr class="total" style="border-top:2px solid var(--border,#444);">' +
          td('Column total', '700', 'left') +
          bedCols.map(function (b) { return td(String(totals[b.key] || 0), '700'); }).join('') +
          td(String(totals.all || 0), '700') +
        '</tr>';
      return '<table style="font-size:.82rem;border-collapse:collapse;width:100%;max-width:560px;">' +
        '<thead>' + header + '</thead>' +
        '<tbody>' + rows + totalsRow + '</tbody>' +
      '</table>';
    }

    // Housing Needs Fit section
    var hnaHtml = '';
    if (hnsFit && hnsFit.alignmentPoints && hnsFit.alignmentPoints.length > 0) {
      var alignEmoji = { strong: '🟢', partial: '🟡', weak: '🔴' }[hnsFit.alignment] || '🔴';
      hnaHtml = [
        '<section aria-label="Housing needs fit" style="margin:.75rem 0 0;padding:.5rem .75rem;',
          'background:var(--card-alt,rgba(9,110,101,.08));border-left:3px solid var(--accent,#096e65);">',
          '<h4 style="margin:0 0 .35rem;font-size:.85rem;color:var(--accent,#096e65);">',
            '🏘 Housing Needs Fit — ' + _esc(hnsFit.geography) + '</h4>',
          '<p style="margin:0 0 .25rem;font-size:.82rem;">',
            'Alignment: <strong>' + alignEmoji + ' ' + _esc(_capitalise(hnsFit.alignment)) + '</strong> · ',
            'Coverage: <strong>' + hnsFit.needCoverage.total + '%</strong>',
          '</p>',
          '<ul style="margin:.25rem 0;padding-left:1.25rem;font-size:.82rem;">',
            hnsFit.alignmentPoints.map(function (p) { return '<li>' + _esc(p) + '</li>'; }).join(''),
          '</ul>',
        '</section>'
      ].join('');
    }

    card.innerHTML = [
      '<h3 style="margin:0 0 .5rem;font-size:1.1rem;">',
        badge + ' Recommended Concept: <strong>' + headline + '</strong>',
        ' <span style="font-size:.75em;font-weight:400;color:var(--text-muted,#aaa);">' + conf + ' confidence</span>',
      '</h3>',

      '<section aria-label="Why this fits">',
        '<h4 style="margin:.75rem 0 .25rem;font-size:.9rem;">Why This Fits</h4>',
        '<ul style="margin:0;padding-left:1.25rem;">',
          (rec.keyRationale || []).map(function (r) { return '<li>' + _esc(r) + '</li>'; }).join(''),
        '</ul>',
      '</section>',

      '<section aria-label="Suggested mixes" style="display:flex;gap:1.5rem;flex-wrap:wrap;margin:.75rem 0;">',
        // ── AMI × Bedroom matrix (the table CHFA actually wants) ──
        // Replaces the previous two flat distributions (Unit Mix +
        // AMI Mix) which couldn't be reconciled into a real allocation
        // because per-unit rent caps depend on BOTH axes.
        '<div style="flex:1 1 100%;">',
          '<h4 style="margin:0 0 .25rem;font-size:.85rem;">Unit Allocation by AMI × Bedroom</h4>',
          (matrix && matrix.tiers && matrix.tiers.length
            ? _renderAmiMatrix(matrix)
            : '<p style="color:var(--text-muted,#aaa);font-size:.8125rem;">Matrix unavailable for this concept.</p>'),
          '<p style="margin:.35rem 0 0;font-size:.8125rem;color:var(--text-muted,#aaa);line-height:1.35;">' +
            'Cells are starting allocations using CHFA-preference skew (deeper AMI → larger units). ' +
            'Refine for QAP scoring categories (e.g. minimum unit counts at specific AMI × bedroom combinations).' +
          '</p>',
        '</div>',
        '<div>',
          '<h4 style="margin:0 0 .25rem;font-size:.85rem;">Capital Stack (indicative)</h4>',
          '<table style="font-size:.82rem;border-collapse:collapse;">',
            _row('Total Cost',    _fmtM(stack.totalDevelopmentCost)),
            _row('Equity',        _fmtM(stack.equity)),
            _row('1st Mortgage',  _fmtM(stack.firstMortgage)),
            _row('Local Soft',    _fmtM(stack.localSoft)),
            _row('Deferred Fee',  _fmtM(stack.deferredFee)),
            (stack.unavailableReason === 'soft_funding_missing' ? '<tr data-unavailable-reason="soft_funding_missing"><td colspan="2">Local soft-funding amount is missing; what is left for the mortgage is unavailable.</td></tr>' : ''),
            _row('Left for mortgage and other sources', _fmtM(stack.leftForMortgage)),
            (stack.unavailableReason === 'mortgage_needs_income' ? '<tr data-unavailable-reason="mortgage_needs_income"><td colspan="2">The first mortgage depends on rents and operating costs, which this card does not have. Size it in the Deal Calculator (CHFA needs at least 1.15 debt coverage).</td></tr>' : ''),
          '</table>',
        '</div>',
      '</section>',

      (rec.keyRisks && rec.keyRisks.length > 0 ? [
        '<section aria-label="Key risks">',
          '<h4 style="margin:.75rem 0 .25rem;font-size:.9rem;color:var(--warning,#c0392b);">⚠ Key Risks</h4>',
          '<ul style="margin:0;padding-left:1.25rem;color:var(--warning,#c0392b);">',
            rec.keyRisks.map(function (r) { return '<li>' + _esc(r) + '</li>'; }).join(''),
          '</ul>',
        '</section>'
      ].join('') : ''),

      (rec.alternativePath ? [
        '<p style="margin:.75rem 0 0;font-size:.85rem;font-style:italic;">',
          '<strong>Alternative path:</strong> ' + _esc(rec.alternativePath),
        '</p>'
      ].join('') : ''),

      hnaHtml,

      _mixCheckFallbackHtml(rec.mixCheck),

      '<p style="margin:.75rem 0 0;font-size:.8125rem;color:var(--text-muted,#aaa);border-top:1px solid var(--border,#333);padding-top:.5rem;">',
        _esc(rec.caveats && rec.caveats[0] ? rec.caveats[0] : ''),
      '</p>',

      '<div style="margin-top:.75rem;display:flex;gap:.5rem;">',
        '<button id="lihtcExportConceptBtn" type="button" ',
          'style="padding:.35rem .9rem;font-size:.82rem;background:var(--accent,#096e65);color:var(--on-accent,#fff);',
          'border:none;border-radius:4px;cursor:pointer;">Export Concept</button>',
      '</div>'
    ].join('');

    card.hidden = false;

    var exportBtn = $id('lihtcExportConceptBtn');
    if (exportBtn) {
      exportBtn.addEventListener('click', function () {
        var payload = { recommendation: rec, housingNeedsFit: hnsFit || null };
        var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        var url  = URL.createObjectURL(blob);
        var a    = document.createElement('a');
        a.href     = url;
        a.download = 'lihtc-concept-recommendation.json';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      });
    }

    if (window.__announceUpdate) {
      window.__announceUpdate('LIHTC concept recommendation updated: ' + headline + ', ' + conf + ' confidence.');
    }
  }

  function _capitalise(str) {
    if (!str) return '';
    return str.charAt(0).toUpperCase() + str.slice(1);
  }

  function _fmtM(n) {
    if (n == null || String(n).trim() === '') return 'Unavailable';
    n = Number(n);
    if (!Number.isFinite(n)) return 'Unavailable';
    if (n >= 1000000) return '$' + (n / 1000000).toFixed(1) + 'M';
    if (n >= 1000)    return '$' + Math.round(n / 1000) + 'K';
    return '$' + Math.round(n);
  }

  /* ── Render justification card ───────────────────────────────────── */
  function _renderJustification(scoreRun) {
    var card = $id('pmaJustificationCard');
    if (!card) return;

    var just = window.PMAJustification;
    if (!just) { card.hidden = true; return; }

    var narrative = just.generateNarrative(scoreRun);
    var narEl = $id('pmaJustificationNarrative');
    if (narEl) narEl.textContent = narrative;

    // Subsidy expiry risk
    var compSet = scoreRun.competitiveSet || {};
    var expiry  = compSet.subsidyExpiryRisk || [];
    var coverageReason = compSet.preservationRiskUnavailableReason ||
      'NHPD coverage is unverified. Preservation totals and risk are unknown; no matching record does not mean no preservation risk.';
    var riskWrap = $id('pmaSubsidyRiskWrap');
    var riskList = $id('pmaSubsidyRiskList');
    if (riskWrap && riskList) {
      riskList.innerHTML = '<p>' + _esc(coverageReason) + '</p>' + expiry.map(function (p) {
          return '<div style="padding:.2rem 0;border-bottom:1px solid var(--border,#333);">' +
                 '<strong>' + _esc(p.property) + '</strong> — expiry ' + (p.expiryYear || 'unknown') +
                 ', ' + (p.atRiskUnits || '?') + ' units in snapshot record (verify current status)</div>';
        }).join('');
      if (!expiry.length) riskList.innerHTML += '<p>No matching expirations in the loaded subset; total preservation risk remains unknown.</p>';
      riskWrap.hidden = false;
    }

    // Absorption risk (competitive supply share) — was previously computed
    // by the PMA runner (results.absorptionRisk) but never rendered.
    // Surfacing it here so a banker can see whether the proposed unit count
    // vs the existing competitive set raises a saturation flag. Deliberately
    // NOT labeled "capture rate": that term is reserved for the demand-pool
    // metric (units ÷ income-qualified renter HH) in the stat tile — this is
    // a supply-÷-supply ratio with a different threshold (see #1148).
    var absorption = scoreRun.absorptionRisk || (scoreRun._analysisResults && scoreRun._analysisResults.absorptionRisk) || null;
    var absWrap = $id('pmaAbsorptionRiskWrap');
    var absBody = $id('pmaAbsorptionRiskBody');
    if (absWrap && absBody) {
      if (absorption && (absorption.unavailableReason || !compSet.nhpdCoverage || !compSet.nhpdCoverage.complete)) {
        absBody.innerHTML = '<div><strong>Absorption risk not assessed.</strong> ' +
          _esc(absorption.unavailableReason || coverageReason) + '</div>' +
          (absorption.totalCompetitiveUnits > 0 && typeof absorption.captureRate === 'number'
            ? '<p>Observed-record competitive supply share: ' + (absorption.captureRate * 100).toFixed(1) +
              '% (' + absorption.proposedUnits + ' proposed / ' +
              (absorption.totalCompetitiveUnits + absorption.proposedUnits) +
              ' observed plus proposed units). This subset ratio does not establish market absorption or a complete competitive inventory.</p>' : '');
        absWrap.hidden = false;
      } else if (absorption && typeof absorption.captureRate === 'number') {
        var risk = String(absorption.risk || 'unknown');
        var riskColor = risk === 'low'      ? 'var(--good,#047857)'
                      : risk === 'moderate' ? 'var(--warn,#d97706)'
                      : risk === 'high'     ? 'var(--bad,#dc2626)'
                      :                       'var(--muted,#888)';
        var riskLabel = risk.charAt(0).toUpperCase() + risk.slice(1);
        var captureRatePct = (absorption.captureRate * 100).toFixed(1);
        var compUnits = absorption.totalCompetitiveUnits || 0;
        var compCount = absorption.competitivePropertyCount || 0;
        var propUnits = absorption.proposedUnits || 0;
        absBody.innerHTML =
          '<div><strong style="color:' + riskColor + ';">' + _esc(riskLabel) + '</strong> ' +
            '— competitive supply share: <strong>' + captureRatePct + '%</strong> ' +
            '(' + propUnits + ' proposed / ' + (compUnits + propUnits) + ' total).' +
          '</div>' +
          '<div style="font-size:.92em;color:var(--muted,#888);margin-top:.25rem;">' +
            'Based on ' + compCount + ' nearby competitive ' +
            (compCount === 1 ? 'property' : 'properties') + ' totaling ' + compUnits + ' units. ' +
            (risk === 'high'
               ? 'High competitive supply share suggests the proposed deal may struggle to lease at proforma absorption rates.'
            : risk === 'moderate'
               ? 'Moderate supply share — verify lease-up assumptions vs comparable lease-up timelines.'
            :  'Low supply share — proposed unit count is well-absorbed by the local market.') +
          '</div>';
        absWrap.hidden = false;
      } else {
        absWrap.hidden = true;
      }
    }

    // Incentive eligibility badges
    var badgeWrap = $id('pmaIncentiveBadges');
    if (badgeWrap) {
      var opps = scoreRun.opportunities || {};
      var elig = opps.incentiveEligibility || {};
      var badges = [];
      if (opps.siteOpportunityZone && opps.siteOpportunityZone.inZone === true &&
          elig.qualifiedOpportunityZone === true) {
        badges.push({ label: 'Opportunity Zone (site)', color: '#1a6b3c' });
      }
      badgeWrap.innerHTML = badges.map(function (b) {
        return '<span style="display:inline-block;padding:.2rem .6rem;border-radius:12px;font-size:.75em;' +
               'background:' + b.color + ';color:#fff;">' + _esc(b.label) + '</span>';
      }).join('');
    }

    card.hidden = false;
  }

  function _esc(str) {
    return String(str || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ── Field validation helpers (Audit 5.2) ───────────────────────── */

  /**
   * Show an inline validation error for a form field.
   * Sets aria-invalid on the input and un-hides the companion error span.
   *
   * @param {string} inputId - The input element's id (e.g. 'pmaAmi30')
   * @param {string} msg     - Human-readable error message
   */
  function _showFieldError(inputId, msg) {
    var inp  = $id(inputId);
    var span = $id(inputId + '-error');
    if (inp)  { inp.setAttribute('aria-invalid', 'true'); }
    if (span) { span.textContent = msg; span.hidden = false; }
  }

  /**
   * Clear an inline validation error for a form field.
   *
   * @param {string} inputId - The input element's id
   */
  function _clearFieldError(inputId) {
    var inp  = $id(inputId);
    var span = $id(inputId + '-error');
    if (inp)  { inp.removeAttribute('aria-invalid'); }
    if (span) { span.textContent = ''; span.hidden = true; }
  }

  /** Clear all AMI field errors. */
  var _AMI_FIELDS = ['pmaProposedUnits','pmaAmi30','pmaAmi40','pmaAmi50','pmaAmi60','pmaAmi80','pmaAmi90','pmaAmi110','pmaAmi120'];
  function _clearAllFieldErrors() {
    _AMI_FIELDS.forEach(_clearFieldError);
  }

  /**
   * Validate the capture-rate simulator inputs.
   * Returns true when valid; shows inline errors and returns false otherwise.
   */
  function _validateAmiInputs() {
    _clearAllFieldErrors();
    var valid = true;

    var proposedEl = $id('pmaProposedUnits');
    var proposed   = parseInt((proposedEl || {}).value, 10);
    if (!proposed || proposed < 1) {
      _showFieldError('pmaProposedUnits', 'Enter at least 1 unit.');
      valid = false;
    }

    var amiIds = ['pmaAmi30','pmaAmi40','pmaAmi50','pmaAmi60','pmaAmi80','pmaAmi90','pmaAmi110','pmaAmi120'];
    var sum = 0;
    amiIds.forEach(function (id) {
      var el = $id(id);
      var v  = parseInt((el || {}).value, 10) || 0;
      if (v < 0) {
        _showFieldError(id, 'Value cannot be negative.');
        valid = false;
      }
      sum += v;
    });

    if (valid && proposed && sum > proposed) {
      _showFieldError('pmaAmi30', 'AMI unit total (' + sum + ') exceeds proposed units (' + proposed + ').');
      valid = false;
    }

    return valid;
  }

  /* ── Main analysis trigger ───────────────────────────────────────── */
  function _runEnhancedAnalysis(lat, lon) {
    if (_running) return;
    var runner = window.PMAAnalysisRunner;
    if (!runner) return;   // fall through to existing buffer flow
    var revision = ++_conclusionRevision;

    _running = true;
    _showChartLoading('pmaRadarChart');
    _progressShow();
    _progressUpdate({ index: 0, total: 9, label: 'Starting analysis…', pct: 0 });

    var explainBtn = $id('pmaExplainScoreBtn');
    if (explainBtn) explainBtn.hidden = true;

    var proposed = parseInt(($id('pmaProposedUnits') || {}).value || '100', 10) || 100;
    var runOptions = { method: _method, bufferMiles: _bufferMiles, proposedUnits: proposed };
    // A buffer or hybrid run replaces the tract results; a tract run sets the key below.
    _lastRunTractKey = null;

    // Tract-picker mode: pass explicit GEOID list + boundary polygon to the runner.
    // The run-button handler (_initRunButton) already gated empty selection +
    // uncurated auto-pick confirm. The guards below are defense-in-depth for
    // any future programmatic caller that bypasses the button.
    if (_method === 'tract' && window.PMATractPicker) {
      var pickerER = window.PMATractPicker;
      var pickedER = pickerER.getSelectedGeoids();
      if (!pickedER || pickedER.length === 0) {
        alert('Tract picker is empty. Click census tracts on the map to add them to the PMA, then run analysis again.');
        _running = false;
        _hideChartLoading('pmaRadarChart');
        _progressHide();
        return;
      }
      runOptions.tractGeoids   = pickedER;
      runOptions.tractBoundary = pickerER.getBoundary();
      _lastRunTractKey = _currentTractKey();
      _lastRunTractSite = _getLastCoords();
      // The justification narrative and the concept-card recommendation are
      // conclusions about this PMA too. PMAEngine.runAnalysis has already
      // said on the score card why it is not bound; nothing is drawn here
      // either, and the previous run's narrative is taken down (#1932).
      var engER = window.PMAEngine;
      var readyER = engER && typeof engER.customPmaReadiness === 'function'
        ? engER.customPmaReadiness(lat, lon, runOptions)
        : { ready: false, reason: 'the market-analysis engine did not load' };
      if (!readyER.ready) {
        _clearConclusions();
        _running = false;
        _hideChartLoading('pmaRadarChart');
        _progressHide();
        return;
      }
    }

    // The site this run belongs to, as the page records it (lat/lon above
    // may be parsed from rounded display text, so compare like with like).
    var engStart = window.PMAEngine;
    var siteAtStart = engStart ? [engStart._lastLat, engStart._lastLon] : null;

    runner.run(lat, lon, runOptions)
    .on('progress', _progressUpdate)
    .on('complete', function (scoreRun) {
      _running = false;
      _hideChartLoading('pmaRadarChart');
      _progressComplete();
      if (revision !== _conclusionRevision) return;
      // The site moved while this run was in flight: its result, boundaries
      // and permalink describe the previous site. Discard the whole
      // completion rather than drawing it over the new one (Codex review of
      // #1909).
      var engNow = window.PMAEngine;
      if (siteAtStart && engNow
          && (engNow._lastLat !== siteAtStart[0] || engNow._lastLon !== siteAtStart[1])) {
        return;
      }
      _lastScoreRun = scoreRun;
      _attachTractSelectionToScoreRun(scoreRun);
      _renderJustification(scoreRun);
      _renderConceptCard(scoreRun);
      if (explainBtn) explainBtn.hidden = false;
      var auditBtn = $id('pmaExportAuditJson');
      if (auditBtn) auditBtn.disabled = false;

      // Persist result to localStorage (survives page refresh for 24 h)
      if (window.PMADataCache && window.PMADataCache.saveLastResult) {
        window.PMADataCache.saveLastResult(lat, lon, runOptions, scoreRun);
      }

      // Update URL hash so the run can be shared or bookmarked
      _writePermalink(lat, lon, runOptions);

      // Render PMA delineation polygon and optional SMA ring
      var delineation = window.PMADelineation;
      var mapRef = window.PMAEngine && window.PMAEngine._map();
      // A new site placed while this run was finishing has already cleared
      // the boundaries; drawing this run's would put the previous site's
      // PMA back under the new marker.
      var siteMoved = document.body.getAttribute('data-pma-result-state') === 'pending';
      if (delineation && mapRef && !siteMoved) {
        var displayTracts = (scoreRun && Array.isArray(scoreRun.bufferTractsDetail))
          ? scoreRun.bufferTractsDetail.map(function (d) {
              return { geoid: d.geoid, share: d.share };
            })
          : null;
        delineation.renderPmaLayer(mapRef, lat, lon, _bufferMiles, displayTracts);

        // If the analysis produced a commuting boundary, overlay it
        if (scoreRun && scoreRun.boundary) {
          delineation.renderCommutingBoundary(mapRef, scoreRun.boundary);
        }

        // Respect the SMA toggle
        var smaCheck = $id('pmaSmaToggle');
        if (smaCheck && smaCheck.checked) {
          delineation.renderSmaLayer(mapRef, lat, lon, true);
        }
      }
    })
    .on('error', function (err) {
      _running = false;
      _hideChartLoading('pmaRadarChart');
      _progressHide();
      console.error('[PMAUIController] Analysis error:', err);
    });
  }

  /* ── Tab switching ───────────────────────────────────────────────── */
  function _initTabs() {
    var tabs   = document.querySelectorAll('[data-pma-method]');
    var panels = {
      buffer:    $id('pmaMethodPanel-buffer'),
      commuting: $id('pmaMethodPanel-commuting'),
      hybrid:    $id('pmaMethodPanel-hybrid'),
      tract:     $id('pmaMethodPanel-tract')
    };
    var layerPickerWrap = $id('pmaLayerPickerWrap');
    var bufferSelect    = $id('pmaBufferSelect');

    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        _conclusionRevision++;
        if (tab.dataset.pmaMethod === 'tract' && !TRACT_PICKER_ENABLED) {
          return;
        }
        tabs.forEach(function (t) {
          t.setAttribute('aria-selected', 'false');
          t.classList.remove('pma-tab--active');
        });
        tab.setAttribute('aria-selected', 'true');
        tab.classList.add('pma-tab--active');

        _method = tab.dataset.pmaMethod || 'buffer';

        Object.keys(panels).forEach(function (k) {
          if (panels[k]) panels[k].hidden = (k !== _method);
        });

        // Show layer picker for non-buffer modes
        if (layerPickerWrap) layerPickerWrap.hidden = (_method === 'buffer');

        // Buffer select only relevant in buffer mode
        if (bufferSelect) bufferSelect.disabled = (_method !== 'buffer');

        // Tract picker: when entering, init from last placed coords (if any);
        // when leaving, clear the layer so it doesn't clutter other modes.
        var picker = window.PMATractPicker;
        var mapRef = window.PMAEngine && window.PMAEngine._map && window.PMAEngine._map();
        if (_method === 'tract') {
          if (!TRACT_PICKER_ENABLED) {
            _method = 'hybrid';
            var hybridTab = document.querySelector('[data-pma-method="hybrid"]');
            if (hybridTab) hybridTab.click();
            return;
          }
          var coords = _getLastCoords();
          if (picker && mapRef && coords) {
            _startTractPicker(coords.lat, coords.lon);
          } else {
            // Tract tab activated but no site placed yet — at least wire up
            // the rationale textarea so input handlers exist when picker inits.
            _wireTractRationaleInput();
          }
        } else if (picker && mapRef) {
          picker.clear(mapRef);
          _hideTractSummary();
        }
      });
    });

    // Buffer radius change
    if (bufferSelect) {
      bufferSelect.addEventListener('change', function () {
        _bufferMiles = parseInt(bufferSelect.value, 10) || 3;
      });
    }

    // Clear-all in tract panel
    var tractClear = $id('pmaTractClearBtn');
    if (tractClear) {
      tractClear.addEventListener('click', function () {
        var picker = window.PMATractPicker;
        if (picker && typeof picker.clearSelection === 'function') {
          picker.clearSelection();
        }
      });
    }
  }

  function _getLastCoords() {
    var eng = window.PMAEngine;
    if (eng && typeof eng._lastLat === 'number' && typeof eng._lastLon === 'number') {
      return { lat: eng._lastLat, lon: eng._lastLon };
    }
    var el = $id('pmaSiteCoords');
    if (el) {
      var m = (el.textContent || '').match(/([\d.\-]+)\s*,\s*([\d.\-]+)/);
      if (m) return { lat: parseFloat(m[1]), lon: parseFloat(m[2]) };
    }
    return null;
  }

  /* Start the tract picker at a site: the tab activation and a map click in
     tract mode both come here, so the two cannot drift. */
  function _startTractPicker(lat, lon) {
    var picker = window.PMATractPicker;
    var mapRef = window.PMAEngine && window.PMAEngine._map && window.PMAEngine._map();
    if (!picker || !mapRef || typeof picker.init !== 'function') return false;
    // Reopening the tract tab at the run's own site keeps the key, so a later
    // tract change still takes the results down. Any other site has its own
    // pending state, and the previous run's key no longer applies.
    if (!_lastRunTractSite || Math.abs(_lastRunTractSite.lat - lat) > 1e-7 ||
        Math.abs(_lastRunTractSite.lon - lon) > 1e-7) {
      _lastRunTractKey = null;
    }
    picker.init(mapRef, lat, lon, _onTractSelectionChange)
      .then(function (r) {
        // picker.init resets rationale to ''; mirror that in the textarea
        // A returning site restores its saved rationale; show it, so the
        // box and the narrative say the same thing.
        var ta = $id('pmaTractRationale');
        if (ta) ta.value = picker.getRationale ? picker.getRationale() : '';
        _wireTractRationaleInput();
        _wireNaturalFeatures();
        // A saved state from before Apply is checked again against the
        // feature file, so later selection changes are tested as well.
        var nfSaved = picker.getNaturalFeatures ? picker.getNaturalFeatures() : { status: 'off' };
        if (nfSaved.status !== 'off' && nfSaved.status !== 'applied') _proposeNaturalFeatures();
        _onTractSelectionChange(r.selected);
      })
      .catch(function (err) {
        console.warn('[PMATractPicker] init failed:', err);
        // The caller has already committed to the picker (the previous
        // site's results are hidden and no buffer ran), so a silent failure
        // left an empty picker and a pending card (Codex review of #1888).
        // Say what failed and what to do instead. A load for an earlier site
        // that a newer one replaced says nothing.
        var st = picker.loadState ? picker.loadState() : null;
        if (st && st.state !== 'failed') return;
        _showTractPickerFailure(!!(st && st.signin));
      });
    return true;
  }

  var SIGNIN_RAN_OUT = 'Your member sign-in ran out while this page was open, so the census tracts did not load. '
    + 'Reload the page to sign in again.';

  function _showTractPickerFailure(signin) {
    var tier = $id('pmaScoreTier');
    if (tier) {
      tier.textContent = signin ? SIGNIN_RAN_OUT
        : 'Census tract data did not load, so the tract picker could not open. '
        + 'Reload the page to try again, or choose Buffer to screen this site with a radius.';
    }
    var boundary = $id('pmaScoreBoundary');
    if (boundary) {
      boundary.dataset.boundary = 'unavailable';
      boundary.textContent = 'PMA: tract data unavailable';
      boundary.hidden = false;
    }
  }

  /* A map click in tract mode: open the picker at the site and say what to
     do next, instead of silently running a circular buffer. Returns false
     when the picker cannot start, so the caller falls back to its old path. */
  function beginTractPma(lat, lon) {
    _conclusionRevision++;
    if (!TRACT_PICKER_ENABLED || !_startTractPicker(lat, lon)) return false;
    var circle = $id('pmaScoreCircle');
    if (circle) { circle.textContent = '\u2014'; circle.style.borderColor = ''; circle.style.background = ''; }
    var tier = $id('pmaScoreTier');
    if (tier) tier.textContent = 'Site placed \u2014 review the pre-selected census tracts on the map, then Run Analysis';
    var boundary = $id('pmaScoreBoundary');
    if (boundary) {
      boundary.dataset.boundary = 'pending';
      boundary.textContent = 'PMA: whole census tracts, not yet run';
      boundary.hidden = false;
    }
    return true;
  }

  /* The tract set the shown results were computed from. A later change to
     the set (a click, Apply, Keep, Clear all, turning natural features off)
     takes those results down, so the counts, narrative and exports never
     describe a boundary other than the one on the map. */
  var _lastRunTractKey = null;
  // The site that run was for. Opening the picker anywhere else is a new site.
  var _lastRunTractSite = null;
  // What a tract run's results depend on: the GEOIDs, and the natural-feature
  // record the narrative and exports carry once it is used (applied, or
  // reported as unavailable / none nearby). A proposal not yet applied
  // changes neither, so it does not count.
  function _tractKey(selection) {
    if (!selection) return '';
    var key = (selection.selected || []).slice().sort().join(',');
    var nf = selection.naturalFeatures;
    if (nf && nf.status && nf.status !== 'off' && nf.status !== 'proposed') {
      key += '|' + nf.status + ':' + (nf.tracts || []).map(function (t) {
        return t.geoid + '=' + t.state + (t.keepReason ? '(' + t.keepReason + ')' : '');
      }).sort().join(';');
    }
    return key;
  }
  function _currentTractKey() {
    var picker = window.PMATractPicker;
    return picker && typeof picker.getCurationMetadata === 'function'
      ? _tractKey(picker.getCurationMetadata()) : null;
  }

  function _invalidateIfTractsChanged() {
    if (_lastRunTractKey === null || _method !== 'tract') return;
    if (_currentTractKey() === _lastRunTractKey) return;
    // A run still in flight was started on the old set too. Taking its
    // results down also bumps the conclusion revision (clearConclusions), so
    // its completion cannot republish them for a boundary no longer on the map.
    // A restored run leaves the attribute unset, so only 'pending' (results
    // already down) is skipped.
    if (!_running && document.body.getAttribute('data-pma-result-state') === 'pending') return;
    _lastRunTractKey = null;
    var eng = window.PMAEngine;
    if (eng && typeof eng.blockCustomPma === 'function') {
      eng.blockCustomPma('the selected tracts changed after the last run; press Run Analysis to update the results');
    } else {
      _clearConclusions();
    }
  }

  function _onTractSelectionChange(geoids) {
    _invalidateIfTractsChanged();
    var summary = $id('pmaTractPickerSummary');
    var countEl = $id('pmaSelectedTractCount');
    var listEl  = $id('pmaTractGeoidList');
    if (summary) summary.hidden = false;
    if (countEl) countEl.textContent = (geoids && geoids.length) || 0;
    if (listEl) {
      listEl.textContent = (geoids && geoids.length)
        ? geoids.sort().join(', ')
        : '(none — click tracts on the map to add them)';
    }
    _refreshTractCurationBanner();
    _renderNaturalFeatures();
  }

  /* ── Natural features as a market-area limit ─────────────────────── */
  // The picker holds the state (PMATractPicker.getNaturalFeatures); this
  // draws it and passes the analyst's choices back.

  // True while the first proposal waits on the barrier file; the toggle stays
  // checked meanwhile so the analyst can uncheck it to cancel.
  var _nfLoading = false;
  var _nfLoadToken = 0;

  function _proposeNaturalFeatures() {
    var picker = window.PMATractPicker;
    if (!picker || typeof picker.proposeNaturalFeatures !== 'function') return;
    var status = $id('pmaNfStatus');
    var token = ++_nfLoadToken;
    _nfLoading = true;
    if (status) { status.hidden = false; status.textContent = 'Checking natural features\u2026'; }
    function settled() {
      if (token !== _nfLoadToken) return;   // superseded by a later toggle
      _nfLoading = false;
      // A proposal that settles as unavailable or none-nearby changes the
      // record a completed run carries, without a selection change.
      _invalidateIfTractsChanged();
      _renderNaturalFeatures();
    }
    picker.proposeNaturalFeatures().then(settled, settled);
  }

  function _wireNaturalFeatures() {
    var toggle = $id('pmaNfToggle');
    if (!toggle || toggle._wired) return;
    toggle._wired = true;
    var list = $id('pmaNfSupportedList');
    if (list && window.PMABarriers && window.PMABarriers.SUPPORTED_FEATURES) {
      list.textContent = window.PMABarriers.SUPPORTED_FEATURES;
    }
    toggle.addEventListener('change', function () {
      var picker = window.PMATractPicker;
      if (!picker) return;
      if (toggle.checked) {
        _proposeNaturalFeatures();
        if (_nfLoading) return;
      } else {
        _nfLoading = false;
        _nfLoadToken++;
        picker.turnOffNaturalFeatures();
      }
      _renderNaturalFeatures();
    });
    var apply = $id('pmaNfApply');
    if (apply) {
      apply.addEventListener('click', function () {
        var picker = window.PMATractPicker;
        if (!picker) return;
        picker.applyNaturalFeatures();
        _refreshTractCurationBanner();
        _renderNaturalFeatures();
      });
    }
  }

  function _renderNaturalFeatures() {
    var picker = window.PMATractPicker;
    var toggle = $id('pmaNfToggle');
    var status = $id('pmaNfStatus');
    var list   = $id('pmaNfList');
    var apply  = $id('pmaNfApply');
    if (!picker || typeof picker.getNaturalFeatures !== 'function' || !status || !list) return;
    var nf = picker.getNaturalFeatures();
    if (_nfLoading && nf.status === 'off') {
      if (toggle) toggle.checked = true;
      return;
    }
    if (toggle) toggle.checked = nf.status !== 'off';
    // The picker keeps its generated rationale sentence current; mirror it
    // unless the analyst is typing in the box.
    var ta = $id('pmaTractRationale');
    if (ta && document.activeElement !== ta && typeof picker.getRationale === 'function'
        && ta.value !== picker.getRationale()) {
      ta.value = picker.getRationale();
    }
    var tracts = nf.tracts || [];
    var excluded = tracts.filter(function (t) { return t.state === 'excluded by feature'; }).length;
    var kept = tracts.filter(function (t) { return t.state === 'kept: crossing'; }).length;
    var text = '';
    if (nf.status === 'unavailable') {
      text = 'Natural-feature data unavailable for this area; the market area is your tract selection only.';
    } else if (nf.status === 'no_features') {
      text = 'None of the supported features lies between the site and your selected tracts. The market area is your tract selection only.';
    } else if (nf.status === 'proposed' && !tracts.length) {
      text = 'None of your selected tracts is across a supported feature. The market area is your tract selection only.';
    } else if (nf.status === 'proposed') {
      text = tracts.length + ' of your selected tracts ' + (tracts.length === 1 ? 'is' : 'are') +
        ' across a supported feature (dashed red on the map). Keep any that a bridge, interchange or underpass connects, then press Apply. Nothing leaves the market area until you do.';
    } else if (nf.status === 'applied') {
      text = 'Applied: ' + excluded + ' tract' + (excluded === 1 ? '' : 's') + ' excluded, ' + kept +
        ' kept for crossings. You can still add or remove any tract on the map; turning this off restores your selection from before Apply.';
    }
    status.hidden = !text;
    if (text) status.textContent = text;
    if (apply) apply.hidden = !(nf.status === 'proposed' && tracts.length);

    list.textContent = '';
    list.hidden = !tracts.length;
    tracts.forEach(function (t) {
      var li = document.createElement('li');
      li.style.cssText = 'padding:.3rem 0;border-top:1px solid var(--border)';
      li.dataset.geoid = t.geoid;
      li.dataset.state = t.state;
      var head = document.createElement('div');
      head.textContent = 'Tract ' + t.geoid + ' \u00b7 across ' + t.feature + ' \u00b7 ' + t.state;
      li.appendChild(head);
      var id = 'pmaNfKeep-' + t.geoid;
      var label = document.createElement('label');
      label.setAttribute('for', id);
      label.style.cssText = 'display:inline-flex;gap:.45rem;align-items:center;cursor:pointer;min-height:44px;min-width:44px';
      var box = document.createElement('input');
      box.type = 'checkbox';
      box.id = id;
      box.checked = t.state === 'kept: crossing';
      box.style.cssText = 'width:20px;height:20px;margin:0';
      label.appendChild(box);
      label.appendChild(document.createTextNode('Keep (crossing or connection)'));
      li.appendChild(label);
      var reason = document.createElement('input');
      reason.type = 'text';
      reason.maxLength = 200;
      reason.placeholder = 'e.g., bridge at 22 Rd';
      reason.setAttribute('aria-label', 'Crossing that connects tract ' + t.geoid);
      reason.value = t.keepReason || '';
      reason.style.cssText = (box.checked ? 'display:block;' : 'display:none;') + 'width:100%;min-height:44px;margin-top:.2rem;padding:.25rem .4rem;font-size:.8125rem;border:1px solid var(--border);border-radius:4px;background:var(--card);color:var(--text)';
      li.appendChild(reason);
      box.addEventListener('change', function () {
        picker.setNaturalFeatureKeep(t.geoid, box.checked, reason.value);
        if (box.checked) { var r = list.querySelector('li[data-geoid="' + t.geoid + '"] input[type="text"]'); if (r) r.focus(); }
      });
      reason.addEventListener('change', function () {
        if (box.checked) picker.setNaturalFeatureKeep(t.geoid, true, reason.value);
      });
      list.appendChild(li);
    });
  }

  function _refreshTractCurationBanner() {
    var banner = $id('pmaTractUncuratedBanner');
    if (!banner) return;
    var picker = window.PMATractPicker;
    if (!picker || typeof picker.wasCurated !== 'function') {
      banner.hidden = true;
      return;
    }
    var hasPick = typeof picker.getCount === 'function' ? picker.getCount() > 0 : true;
    banner.hidden = !hasPick || picker.wasCurated();
  }

  function _wireTractRationaleInput() {
    var ta = $id('pmaTractRationale');
    if (!ta || ta._wired) return;
    ta._wired = true;
    ta.addEventListener('input', function () {
      var picker = window.PMATractPicker;
      if (picker && typeof picker.setRationale === 'function') {
        picker.setRationale(ta.value);
      }
      _refreshTractCurationBanner();
    });
  }

  /**
   * Confirm with the analyst when they're about to run analysis on an
   * unedited 4-mi auto-pick ring. CHFA Appendix A expects a justified
   * boundary, not a radius snapped to tract edges. Returns true when the
   * run should proceed; false when the analyst cancels.
   */
  function _confirmTractCuration(picker) {
    if (!picker || typeof picker.wasCurated !== 'function') return true;
    if (picker.wasCurated()) return true;
    var msg =
      'The current selection is the 4-mile auto-pick ring — no tracts have ' +
      'been added or removed and no rationale has been written.\n\n' +
      'CHFA Market Study Guide (Appendix A) expects a boundary justified by ' +
      'natural barriers, school districts, jurisdictional lines, or a ' +
      'commute shed — not a radius snapped to tract edges.\n\n' +
      'Run anyway? (You can still refine the selection and write a ' +
      'rationale before re-running.)';
    if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
      return window.confirm(msg);
    }
    return true;
  }

  /**
   * Stamp the current Tract-picker selection + curation state onto the
   * scoreRun so the justification narrative and the persisted audit trail
   * include the tract list and analyst rationale.
   */
  function _attachTractSelectionToScoreRun(scoreRun) {
    if (!scoreRun || _method !== 'tract') return;
    var picker = window.PMATractPicker;
    if (!picker || typeof picker.getCurationMetadata !== 'function') return;
    scoreRun.pmaTractSelection = picker.getCurationMetadata();
  }

  function _hideTractSummary() {
    var summary = $id('pmaTractPickerSummary');
    if (summary) summary.hidden = true;
  }

  /* ── Intercept existing Run Analysis button ──────────────────────── */
  function _initRunButton() {
    var runBtn = $id('pmaRunBtn');
    if (!runBtn) return;

    runBtn.addEventListener('click', function (evt) {
      // Validate AMI inputs before any analysis mode
      if (!_validateAmiInputs()) return;

      // Only intercept non-buffer modes (buffer flow handled by market-analysis.js)
      if (_method === 'buffer') return;
      if (_method === 'tract' && !TRACT_PICKER_ENABLED) {
        alert('Tract picker is temporarily unavailable while tract data is regenerated. Use Hybrid or Tract-based mode for current screening.');
        return;
      }

      // Read coords from pmaSiteCoords or from Leaflet marker if available
      var lat, lon;
      var siteCoords = ($id('pmaSiteCoords') || {}).textContent || '';
      var m = siteCoords.match(/([\d.\-]+)\s*,\s*([\d.\-]+)/);
      if (m) {
        lat = parseFloat(m[1]);
        lon = parseFloat(m[2]);
      } else if (window.PMAEngine && window.PMAEngine._lastLat) {
        lat = window.PMAEngine._lastLat;
        lon = window.PMAEngine._lastLon;
      }

      if (!lat || !lon) {
        // No site placed yet — let existing flow show its own message
        return;
      }

      var proposed = parseInt(($id('pmaProposedUnits') || {}).value || '100', 10) || 100;
      var runOptions = { method: _method, bufferMiles: _bufferMiles, proposedUnits: proposed };
      _lastRunTractKey = null;
      if (_method === 'tract') {
        var picker = window.PMATractPicker;
        var picked = picker && picker.getSelectedGeoids ? picker.getSelectedGeoids() : [];
        // An empty picker that is still loading, or whose files never came,
        // is not one the reader has to fill: say what happened instead.
        var load = picker && picker.loadState ? picker.loadState() : null;
        if ((!picked || !picked.length) && load && (load.state === 'loading' || load.state === 'failed')) {
          if (load.state === 'loading') {
            alert('The census tracts are still loading. Press Run Analysis again once they show on the map.');
          } else if (load.signin) {
            alert(SIGNIN_RAN_OUT);
          } else {
            // Try the files again at this site; the picker fills when they come.
            _startTractPicker(lat, lon);
            alert('The census tracts did not load, so they are loading again now. Press Run Analysis once they show on the map. If they still do not show, reload the page.');
          }
          if (evt) {
            evt.preventDefault();
            evt.stopImmediatePropagation();
          }
          return;
        }
        if (!picked || !picked.length) {
          alert('Tract picker is empty. Click census tracts on the map to add them to the PMA, then run analysis again.');
          if (evt) {
            evt.preventDefault();
            evt.stopImmediatePropagation();
          }
          return;
        }
        if (!_confirmTractCuration(picker)) {
          if (evt) {
            evt.preventDefault();
            evt.stopImmediatePropagation();
          }
          return;
        }
        runOptions.tractGeoids = picked;
        runOptions.tractBoundary = picker && picker.getBoundary ? picker.getBoundary() : null;
        _lastRunTractKey = _currentTractKey();
        _lastRunTractSite = _getLastCoords();
        if (window.PMAEngine && typeof window.PMAEngine.runAnalysis === 'function') {
          window.PMAEngine.runAnalysis(lat, lon, runOptions);
        }
        if (evt) {
          evt.preventDefault();
          evt.stopImmediatePropagation();
        }
      }

      // For commuting/hybrid: run enhanced pipeline in parallel with
      // the existing ACS scoring (which the original click handler still fires)
      _runEnhancedAnalysis(lat, lon);
    }, true);   // capture phase — fires before market-analysis.js handler
  }

  /* ── Explain Score button ────────────────────────────────────────── */
  function _initExplainScore() {
    var btn = $id('pmaExplainScoreBtn');
    if (!btn) return;
    btn.addEventListener('click', function () {
      // In enhanced (commuting / hybrid) mode _lastScoreRun is set by the runner.
      // In buffer mode, fall back to the result stored in PMAEngine._state.
      var scoreRun = _lastScoreRun ||
        (window.PMAEngine && window.PMAEngine._state && window.PMAEngine._state.getLastResult
          ? window.PMAEngine._state.getLastResult()
          : null);

      if (!scoreRun) {
        alert('No analysis has been run yet — click a location on the map first.');
        return;
      }

      var just = window.PMAJustification;
      if (!just) {
        // Fallback summary when PMAJustification module is not loaded (buffer mode)
        var r = scoreRun;
        var lines = [
          'Score: '            + (r.pma_score != null ? r.pma_score : '—'),
          'Buffer radius: '    + (r.bufferMiles || '—') + ' miles',
          'Tracts in buffer: ' + (r.tractCount  || '—'),
          'Population: '       + (r.acs && r.acs.pop ? r.acs.pop.toLocaleString() : '—'),
          'Renter households: '+ (r.acs && r.acs.renter_hh ? r.acs.renter_hh.toLocaleString() : '—'),
          'Median gross rent: '+ (r.acs && r.acs.median_gross_rent
              ? '$' + Math.round(r.acs.median_gross_rent).toLocaleString() : '—'),
          'Median HH income: ' + (r.acs && r.acs.median_hh_income
              ? '$' + Math.round(r.acs.median_hh_income).toLocaleString() : '—'),
          'Cost burden rate: ' + (r.acs && r.acs.cost_burden_rate != null
              ? (r.acs.cost_burden_rate * 100).toFixed(1) + '%' : '—'),
          'LIHTC projects: '   + (r.lihtcCount  != null ? r.lihtcCount  : '—'),
          'LIHTC units: '      + (r.lihtcUnits  != null ? r.lihtcUnits  : '—'),
          '',
          'See browser console for full result object.'
        ];
        console.log('[PMAExplainScore] Buffer-mode result:', r);
        alert(lines.join('\n'));
        return;
      }

      var trail = just.generateAuditTrail(scoreRun);
      var info = [
        'Run ID: '       + trail.run_id,
        'Data vintage: ' + (trail.data_vintage || 'ACS vintage not supplied with this run') +
          (trail.data_vintage_note ? ' (' + trail.data_vintage_note + ')' : ''),
        'LODES vintage: ' + trail.lodes_vintage,
        'Quality: '      + trail.data_quality,
        '',
        'Decision layers: ' + (trail.layers || []).join(', '),
        '',
        'See browser console (PMAJustification: Audit Trail) for full details.'
      ].join('\n');
      console.log('[PMAJustification] Audit Trail:', trail);
      alert(info);
    });
  }

  /* ── Export Audit Trail JSON ─────────────────────────────────────── */
  function _initExportAudit() {
    var btn = $id('pmaExportAuditJson');
    if (!btn) return;
    btn.addEventListener('click', function () {
      var just = window.PMAJustification;
      if (!just) { alert('PMAJustification module not loaded.'); return; }
      if (!_lastScoreRun) return; // never fall back to the module's older run
      var json  = just.exportToJSON(_lastScoreRun);
      var blob  = new Blob([json], { type: 'application/json' });
      var url   = URL.createObjectURL(blob);
      var a     = document.createElement('a');
      a.href    = url;
      a.download = 'pma-audit-trail.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    });
  }

  /* ── URL permalink helpers ───────────────────────────────────────── */

  /**
   * Encode analysis parameters into the URL hash so the run can be shared
   * or bookmarked. Format: #pma=lat,lon,method,bufferMiles,proposedUnits
   *
   * @param {number} lat
   * @param {number} lon
   * @param {object} options
   */
  function _writePermalink(lat, lon, options) {
    try {
      if (typeof window === 'undefined' || !window.history || !window.history.replaceState) return;
      // A transient site (Use my location, or a ?lat=&lon= link) is not kept in the address either; an older
      // #pma= link is dropped so a reload cannot reopen a different point (Codex review of #2902).
      if (window.CohoSiteTransient) {
        if (/^#pma=/.test(window.location.hash || '')) window.history.replaceState(null, '', window.location.pathname + window.location.search);
        return;
      }
      var parts = [
        lat.toFixed(6),
        lon.toFixed(6),
        options.method        || 'buffer',
        options.bufferMiles   || 5,
        options.proposedUnits || 100
      ];
      window.history.replaceState(null, '', '#pma=' + parts.join(','));
    } catch (_) {}
  }

  /**
   * Parse a PMA permalink from the URL hash and return an object with
   * { lat, lon, method, bufferMiles, proposedUnits } or null when absent.
   *
   * @returns {{ lat:number, lon:number, method:string, bufferMiles:number, proposedUnits:number }|null}
   */
  function _readPermalink() {
    try {
      var hash = (typeof window !== 'undefined' && window.location.hash) || '';
      var m = hash.match(/^#pma=([\d.\-]+),([\d.\-]+),(\w+),([\d.]+),([\d.]+)/);
      if (!m) return null;
      return {
        lat:           parseFloat(m[1]),
        lon:           parseFloat(m[2]),
        method:        m[3],
        bufferMiles:   parseInt(m[4], 10) || 5,
        proposedUnits: parseInt(m[5], 10) || 100
      };
    } catch (_) { return null; }
  }

  /* A saved run and a permalink describe the same run when every input the
     permalink carries matches, read with _writePermalink's defaults. */
  function _permalinkMatchesStored(permalink, stored) {
    var opts = stored.options || {};
    // The permalink rounds to six decimals.
    return Math.abs(Number(stored.lat) - permalink.lat) <= 1e-6 &&
      Math.abs(Number(stored.lon) - permalink.lon) <= 1e-6 &&
      (opts.method || 'buffer') === permalink.method &&
      (parseInt(opts.bufferMiles, 10) || 5) === permalink.bufferMiles &&
      (parseInt(opts.proposedUnits, 10) || 100) === permalink.proposedUnits;
  }

  /**
   * On page load, restore the last PMA run from localStorage (if within TTL)
   * OR from a URL permalink hash.  The URL hash takes priority so shared
   * links always reproduce the correct analysis context; the saved run is
   * kept only when the hash names its own site and method.
   *
   * When a restorable state is found, the form controls are pre-populated
   * and an informational banner is shown near the run button.
   */
  function _restoreLastRun() {
    var permalink = _readPermalink();
    var stored    = null;

    if (window.PMADataCache && window.PMADataCache.loadLastResult) {
      stored = window.PMADataCache.loadLastResult();
    }
    // Every run writes its own permalink, so a reload carries one. The saved
    // run still applies when the link names that same site and method; a link
    // to anything else restores only its inputs, as before.
    if (permalink && stored && !_permalinkMatchesStored(permalink, stored)) stored = null;

    // Every cached method belongs to its recorded jurisdiction. Legacy entries
    // cannot establish that binding and must be run again.
    if (stored && stored.scoreRun) {
      var currentJurisdiction = window.WorkflowState && window.WorkflowState.getJurisdiction
        ? window.WorkflowState.getJurisdiction() : null;
      var savedJurisdiction = stored.jurisdiction;
      var jurisdictionMissing = !savedJurisdiction || !savedJurisdiction.geoid;
      var savedCountyFips = savedJurisdiction && savedJurisdiction.countyFips || null;
      var currentCountyFips = currentJurisdiction && currentJurisdiction.countyFips || null;
      // The cache records GEOIDs, not geoType: counties use 5 digits and
      // places/CDPs use 7. A statewide GEOID has no county binding.
      var countyMissing = !jurisdictionMissing && /^(?:\d{5}|\d{7})$/.test(savedJurisdiction.geoid) && !savedCountyFips;
      if (jurisdictionMissing || countyMissing || !currentJurisdiction || savedJurisdiction.geoid !== currentJurisdiction.geoid ||
          savedCountyFips !== currentCountyFips) {
        var reason = jurisdictionMissing
          ? 'Your last analysis has no saved jurisdiction. Run a new analysis for the selected jurisdiction.'
          : countyMissing ? 'Your last analysis has no saved county binding. Run a new analysis for the selected jurisdiction.'
          : 'Your last analysis was for ' + (savedJurisdiction.name || savedJurisdiction.geoid) +
            '; run a new one for ' + (currentJurisdiction && (currentJurisdiction.name || currentJurisdiction.geoid) || 'your selected jurisdiction') + '.';
        _clearConclusions();
        if (window.PMAEngine && window.PMAEngine.blockCustomPma) window.PMAEngine.blockCustomPma(reason);
        if (window.SiteState && window.SiteState.clearPmaResults) window.SiteState.clearPmaResults();
        document.body.setAttribute('data-pma-result-state', 'pending');
        document.querySelectorAll('[id^="pmaExport"]').forEach(function (b) { b.disabled = true; });
        var jurisdictionWrap = $id('pmaScoreWrap');
        if (jurisdictionWrap) {
          jurisdictionWrap.textContent = reason;
          jurisdictionWrap.setAttribute('role', 'status');
          jurisdictionWrap.dataset.unavailableReason = jurisdictionMissing ? 'saved_jurisdiction_missing'
            : countyMissing ? 'saved_county_missing' : 'saved_jurisdiction_mismatch';
        }
        var staleBanner = $id('pmaRestoredBanner');
        if (staleBanner) staleBanner.remove();
        return;
      }
    }

    // A cached conclusion has no exemption from today's site, boundary and
    // ACS bindings. Check before even the missing-coordinate early return.
    var storedOptions = (stored && stored.options) || {};
    if (stored && stored.scoreRun && (storedOptions.method === 'tract' || stored.scoreRun.pmaTractSelection)) {
      var eng = window.PMAEngine;
      var ready = eng && typeof eng.customPmaReadiness === 'function'
        ? eng.customPmaReadiness(stored.lat, stored.lon, storedOptions)
        : { ready: false, reason: 'the market-analysis engine did not load' };
      if (!ready.ready) {
        _clearConclusions();
        if (eng && eng.blockCustomPma) {
          eng.blockCustomPma(ready.reason);
        } else {
          document.body.setAttribute('data-pma-result-state', 'pending');
          document.querySelectorAll('[id^="pmaExport"]').forEach(function (b) { b.disabled = true; });
          var wrap = $id('pmaScoreWrap');
          if (wrap) wrap.textContent = 'Custom PMA conclusions are unavailable — ' + ready.reason;
        }
        var oldBanner = $id('pmaRestoredBanner');
        if (oldBanner) oldBanner.remove();
        return;
      }
    }

    // Resolve the source of restoration parameters (permalink has priority)
    var source = null;
    if (permalink) {
      source = permalink;
    } else if (stored) {
      source = {
        lat:           stored.lat,
        lon:           stored.lon,
        method:        storedOptions.method,
        bufferMiles:   storedOptions.bufferMiles,
        proposedUnits: storedOptions.proposedUnits
      };
    }
    if (!source || !source.lat || !source.lon) return;

    // Pre-populate method tabs
    if (source.method === 'tract' && !TRACT_PICKER_ENABLED) {
      source.method = 'hybrid';
    }
    if (source.method && source.method !== 'buffer') {
      var tab = document.querySelector('[data-pma-method="' + source.method + '"]');
      if (tab) tab.click();
    }

    // Pre-populate buffer select
    var bufSel = $id('pmaBufferSelect');
    if (bufSel && source.bufferMiles) {
      bufSel.value = String(source.bufferMiles);
      _bufferMiles = source.bufferMiles;
    }

    // Pre-populate proposed units
    var unitsEl = $id('pmaProposedUnits');
    if (unitsEl && source.proposedUnits) {
      unitsEl.value = String(source.proposedUnits);
    }

    // Show a restoration banner so the user knows results were restored.
    // Build the banner using DOM APIs only (no innerHTML) to avoid any XSS risk.
    var banner = document.createElement('div');
    banner.id = 'pmaRestoredBanner';
    banner.setAttribute('role', 'status');
    banner.setAttribute('aria-live', 'polite');
    banner.className = 'pma-restored-banner';

    var icon = document.createElement('span');
    icon.textContent = '📍 ';

    var strong = document.createElement('strong');
    strong.textContent = 'Restoring analysis';

    // A reload of your own run carries its permalink too; it is the saved run.
    var originLabel = permalink && !(stored && stored.scoreRun) ? 'shared link' : 'previous session';
    var coords = ' from ' + originLabel + ' — lat ' +
                 parseFloat(source.lat).toFixed(4) + ', lon ' +
                 parseFloat(source.lon).toFixed(4) + '. ' +
                 // Only the narrative and the recommendation are saved; the
                 // score card, the site and the map are drawn by a new run.
                 (stored && stored.scoreRun
                   ? 'The narrative and recommendation below are from that run. To redraw the score and the map, click the site on the map and press Run Analysis. '
                   : 'Click the site on the map and press Run Analysis to see the results. ');

    var coordText = document.createTextNode(coords);

    var dismissBtn = document.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.className = 'pma-restored-banner__dismiss';
    dismissBtn.textContent = 'Dismiss';
    dismissBtn.addEventListener('click', function () {
      var el = $id('pmaRestoredBanner');
      if (el) el.remove();
    });

    banner.appendChild(icon);
    banner.appendChild(strong);
    banner.appendChild(coordText);
    banner.appendChild(dismissBtn);

    var runBtn = $id('pmaRunBtn');
    if (runBtn && runBtn.parentNode) {
      runBtn.parentNode.insertBefore(banner, runBtn);
    }

    // If we have a full scoreRun from storage, re-render the cards
    if (stored && stored.scoreRun) {
      _lastScoreRun = stored.scoreRun;
      // A restored tract run is invalidated by later changes like a fresh one.
      if (stored.scoreRun.pmaTractSelection) {
        _lastRunTractKey = _tractKey(stored.scoreRun.pmaTractSelection);
        _lastRunTractSite = { lat: parseFloat(source.lat), lon: parseFloat(source.lon) };
      }
      _renderJustification(stored.scoreRun);
      _renderConceptCard(stored.scoreRun);
      // The score card is not saved; say so rather than "Select a site".
      var restoredTier = $id('pmaScoreTier');
      var runLabel = (($id('pmaRunBtn') || {}).textContent || '').trim() || 'Run Analysis';
      if (restoredTier) restoredTier.textContent = 'Score not redrawn yet \u2014 click the site on the map, then ' + runLabel;
      var explainBtn = $id('pmaExplainScoreBtn');
      if (explainBtn) explainBtn.hidden = false;
      var auditBtn = $id('pmaExportAuditJson');
      if (auditBtn) auditBtn.disabled = false;
      console.log('[PMAUIController] Restored previous scoreRun from localStorage');
    }
  }

  /* ── Bootstrap ───────────────────────────────────────────────────── */
  function _init() {
    _injectStyle();
    _initTabs();
    _initRunButton();
    _initExplainScore();
    _initExportAudit();
    _wireTractRationaleInput();
    // DOMContentLoaded starts the engine's asynchronous source load first.
    // Wait for it, and abandon restoration if the user has since begun work.
    var revision = _conclusionRevision;
    var engine = window.PMAEngine;
    var engineRevision = engine && engine.getContextRevision ? engine.getContextRevision() : null;
    var dataReady = engine && engine.whenDataReady ? engine.whenDataReady() : Promise.resolve();
    dataReady.then(function () {
      if (engineRevision !== null && engine.getContextRevision() !== engineRevision) return;
      if (revision === _conclusionRevision && !_lastScoreRun) _restoreLastRun();
    });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', _init);
    } else {
      _init();
    }
  }

  /* ── Public API (minimal, for testing) ──────────────────────────── */
  if (typeof window !== 'undefined') {
    window.PMAUIController = {
      getMethod:        function () { return _method; },
      beginTractPma:    beginTractPma,
      getLastScoreRun:  function () { return _lastScoreRun; },
      clearConclusions: _clearConclusions,
      runEnhanced:      _runEnhancedAnalysis,
      showChartLoading: _showChartLoading,
      hideChartLoading: _hideChartLoading,
      writePermalink:   _writePermalink,
      readPermalink:    _readPermalink,
      restoreLastRun:   _restoreLastRun
    };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { getMethod: function () { return _method; } };
  }

}());
