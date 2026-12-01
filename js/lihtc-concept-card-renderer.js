/**
 * js/lihtc-concept-card-renderer.js
 * Full-featured LIHTC concept recommendation card renderer.
 *
 * Renders a complete, accessible concept recommendation card that replaces
 * the minimal stub used in buffer mode.  Works for both the map-click
 * (buffer) flow and the enhanced PMA (commuting/hybrid) flow.
 *
 * Features rendered:
 *   • Recommended execution (4% vs 9%) with confidence badge (🟢🟡🔴)
 *   • Concept type and estimated total unit count
 *   • Suggested unit mix (studio, 1BR, 2BR, 3BR+)
 *   • Suggested AMI mix (30%, 50%, 60%) with unit counts
 *   • Why this fits — 3–4 rationale bullets
 *   • Key risks — ⚠ warning flags
 *   • Alternative path (when applicable)
 *   • Indicative capital stack (collapsible <details>)
 *   • Important caveats (yellow warning box)
 *   • Housing Needs Fit section — HNA alignment, coverage %, gaps
 *   • Mix check — renters the homes-short counts miss, and whether the mix
 *     pays its way over 15 years (rec.mixCheck, built with js/mix-check.js)
 *   • Export JSON button
 *
 * Depends on (all optional — card gracefully degrades):
 *   window.HousingNeedsFitAnalyzer — housing-needs-fit-analyzer.js
 *
 * Exposes: window.LIHTCConceptCardRenderer
 */
(function () {
  'use strict';

  /* ── Style injection (runs once) ─────────────────────────────────── */
  var _styleInjected = false;

  function _injectStyle() {
    if (_styleInjected || typeof document === 'undefined') return;
    _styleInjected = true;
    var s = document.createElement('style');
    s.textContent = [
      /* Card-level layout */
      '.lihtc-cc{font-family:inherit;font-size:.9rem;line-height:1.45;}',
      '.lihtc-cc h3{margin:0 0 .75rem;font-size:1.05rem;}',
      '.lihtc-cc h4{margin:.75rem 0 .35rem;font-size:.85rem;font-weight:600;}',
      '.lihtc-cc ul{margin:.25rem 0;padding-left:1.3rem;}',
      '.lihtc-cc li{margin:.2rem 0;}',
      /* Mix tables */
      '.lihtc-cc-mixes{display:flex;gap:1.5rem;flex-wrap:wrap;margin:.5rem 0 .25rem;}',
      '.lihtc-cc table{font-size:.82rem;border-collapse:collapse;}',
      '.lihtc-cc td{padding:.2rem .5rem;}',
      '.lihtc-cc td:first-child{color:var(--text-muted,#aaa);}',
      '.lihtc-cc td:last-child{font-weight:600;}',
      /* Risk section */
      '.lihtc-cc-risks{color:var(--warning,#c0392b);}',
      '.lihtc-cc-risks h4{color:inherit;}',
      '.lihtc-cc-risks li{color:inherit;}',
      /* Capital stack */
      '.lihtc-cc details{margin:.75rem 0;}',
      '.lihtc-cc summary{cursor:pointer;font-size:.85rem;font-weight:600;',
      '  padding:.3rem 0;list-style:none;}',
      '.lihtc-cc summary::before{content:"▶ ";}',
      '.lihtc-cc details[open] summary::before{content:"▼ ";}',
      /* Caveats */
      '.lihtc-cc-caveat{margin:.75rem 0 0;padding:.5rem .75rem;',
      '  background:var(--warning-bg,rgba(243,156,18,.1));',
      '  border-left:3px solid var(--warning-accent,#f39c12);',
      '  font-size:.8125rem;color:var(--text-muted,#aaa);}',
      /* HNA section */
      '.lihtc-cc-hna{margin:.75rem 0 0;padding:.5rem .75rem;',
      '  background:var(--card-alt,rgba(9,110,101,.08));',
      '  border-left:3px solid var(--accent,#096e65);',
      '  border-radius:0 4px 4px 0;}',
      '.lihtc-cc-hna h4{margin:.25rem 0 .4rem;color:var(--accent,#096e65);}',
      '.lihtc-cc-hna-coverage{display:flex;gap:.75rem;flex-wrap:wrap;margin:.35rem 0;}',
      '.lihtc-cc-hna-bar{display:inline-block;width:100%;height:6px;',
      '  background:var(--border,#333);border-radius:3px;overflow:hidden;',
      '  vertical-align:middle;}',
      '.lihtc-cc-hna-fill{display:block;height:100%;',
      '  background:var(--accent,#096e65);border-radius:3px;}',
      '.lihtc-cc-hna-tier{font-size:.8125rem;min-width:90px;}',
      /* Mix check */
      '.lihtc-cc-mixcheck{margin:.75rem 0 0;font-size:.85rem;line-height:1.45;overflow-wrap:anywhere;}',
      '.lihtc-cc-mixcheck h4{margin:.6rem 0 .3rem;font-size:.85rem;font-weight:600;}',
      '.lihtc-cc-mixcheck ul{margin:.25rem 0;padding-left:1.2rem;}',
      '.lihtc-cc-mixcheck li{margin:.2rem 0;}',
      '.lihtc-cc-mixcheck p{margin:.3rem 0;}',
      '.lihtc-cc-mixcheck .lihtc-cc-small{font-size:.8125rem;color:var(--text-muted,var(--muted,#666));}',
      '.lihtc-cc-badge-strong{color:#096e65;}',
      '.lihtc-cc-badge-partial{color:#f39c12;}',
      '.lihtc-cc-badge-weak{color:#c0392b;}',
      /* Constraint sections */
      '.lihtc-cc-constraint{margin:.75rem 0 0;padding:.5rem .75rem;',
      '  border:1px solid var(--border,#333);border-radius:4px;font-size:.84rem;}',
      '.lihtc-cc-constraint h4{margin:.15rem 0 .4rem;font-size:.84rem;display:flex;',
      '  align-items:center;gap:.4rem;cursor:pointer;}',
      '.lihtc-cc-constraint-grid{display:grid;grid-template-columns:1fr 1fr;gap:.2rem .75rem;',
      '  margin:.35rem 0;font-size:.8125rem;}',
      '.lihtc-cc-constraint-grid dt{color:var(--text-muted,#aaa);margin:0;}',
      '.lihtc-cc-constraint-grid dd{margin:0;font-weight:600;}',
      '.lihtc-cc-constraint-narrative{margin:.35rem 0 0;font-size:.8125rem;',
      '  color:var(--text-muted,#aaa);font-style:italic;}',
      /* Actions */
      '.lihtc-cc-actions{margin-top:.75rem;display:flex;gap:.5rem;flex-wrap:wrap;}',
      '.lihtc-cc-btn{padding:.35rem .9rem;font-size:.82rem;border:none;',
      '  border-radius:4px;cursor:pointer;}',
      '.lihtc-cc-btn-primary{background:var(--accent,#096e65);color: var(--on-accent, #fff);}',
      '.lihtc-cc-btn-primary:hover{opacity:.9;}',
    ].join('');
    document.head.appendChild(s);
  }

  /* ── Utilities ───────────────────────────────────────────────────── */

  /** HTML-escape a string. */
  function _esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /** Capitalise first letter. */
  function _cap(str) {
    if (!str) return '';
    return String(str).charAt(0).toUpperCase() + String(str).slice(1);
  }

  /** Format dollar amount as "$1.4M" / "$250K" / "$18K". */
  function _fmtM(n) {
    if (n == null || String(n).trim() === '') return 'Unavailable';
    n = Number(n);
    if (!Number.isFinite(n)) return 'Unavailable';
    if (n >= 1e6)  return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1000) return '$' + Math.round(n / 1000) + 'K';
    return '$' + Math.round(n);
  }

  /** Build an HTML table row with a label/value pair. */
  function _trow(label, value) {
    return '<tr><td>' + _esc(label) + '</td><td>' + _esc(String(value)) + '</td></tr>';
  }

  /** Sum all numeric values in an object. */
  function _sumObj(obj) {
    return Object.keys(obj || {}).reduce(function (s, k) {
      var n = parseFloat(obj[k]) || 0;
      return s + n;
    }, 0);
  }

  /* ── HNA section builder ─────────────────────────────────────────── */

  function _buildHnaSection(hnsFit) {
    if (!hnsFit || hnsFit.coveragePct == null) return '';

    var alignLabel = { strong: '🟢 Strong', partial: '🟡 Partial', weak: '🔴 Weak' }[hnsFit.alignment] || hnsFit.alignment;
    var alignClass = 'lihtc-cc-badge-' + (hnsFit.alignment || 'weak');

    var tierBars = [
      { label: '30% AMI', pct: hnsFit.needCoverage.ami30 },
      { label: '50% AMI', pct: hnsFit.needCoverage.ami50 },
      { label: '60% AMI', pct: hnsFit.needCoverage.ami60 }
    ].filter(function (t) { return t.pct > 0; }).map(function (t) {
      return '<div class="lihtc-cc-hna-tier">' +
        '<span style="font-size:.8125rem;">' + _esc(t.label) + ' — ' + t.pct + '% coverage</span>' +
        '<span class="lihtc-cc-hna-bar" role="img" aria-label="' + _esc(t.label) + ' coverage ' + t.pct + '%">' +
        '<span class="lihtc-cc-hna-fill" style="width:' + t.pct + '%"></span></span>' +
        '</div>';
    }).join('');

    var pointsList = (hnsFit.alignmentPoints || []).map(function (p) {
      return '<li>' + _esc(p) + '</li>';
    }).join('');

    var gapsList = hnsFit.gaps && hnsFit.gaps.length > 0
      ? '<p style="margin:.4rem 0 0;font-size:.8125rem;color:var(--text-muted,#aaa);">' +
        '<strong>Un-addressed gaps:</strong> ' +
        _esc(hnsFit.gaps.join(' · ')) + '</p>'
      : '';

    return [
      '<section class="lihtc-cc-hna" aria-label="Housing needs fit">',
        '<h4>🏘 Housing Needs Fit — ' + _esc(hnsFit.geography) + '</h4>',
        '<p style="margin:0 0 .35rem;font-size:.82rem;">',
          'Alignment: <strong class="' + alignClass + '">' + alignLabel + '</strong> · ',
          'Need coverage: <strong>' + hnsFit.needCoverage.total + '%</strong>',
        '</p>',
        tierBars ? '<div class="lihtc-cc-hna-coverage">' + tierBars + '</div>' : '',
        '<ul style="margin:.35rem 0;padding-left:1.25rem;font-size:.82rem;">' + pointsList + '</ul>',
        gapsList,
      '</section>'
    ].join('');
  }

  /* ── Capital stack builder ───────────────────────────────────────── */

  function _buildStackSection(stack) {
    if (!stack || !stack.totalDevelopmentCost) return '';
    return [
      '<details>',
        '<summary>Indicative Capital Stack (before any state credit)</summary>',
        '<table style="margin-top:.35rem;">',
          _trow('Total Dev Cost',  _fmtM(stack.totalDevelopmentCost)),
          _trow('LIHTC Equity',    _fmtM(stack.equity)),
          _trow('1st Mortgage',    _fmtM(stack.firstMortgage)),
          _trow('Local Soft',      _fmtM(stack.localSoft)),
          _trow('Deferred Dev Fee',_fmtM(stack.deferredFee)),
          (stack.unavailableReason === 'soft_funding_missing' ? '<tr data-unavailable-reason="soft_funding_missing"><td colspan="2">Local soft-funding amount is missing; what is left for the mortgage is unavailable.</td></tr>' : ''),
          _trow('Left for the first mortgage and other sources', _fmtM(stack.leftForMortgage)),
          (stack.unavailableReason === 'mortgage_needs_income' ? '<tr data-unavailable-reason="mortgage_needs_income"><td colspan="2">The first mortgage depends on rents and operating costs, which this card does not have. Size it in the Deal Calculator (CHFA needs at least 1.15 debt coverage).</td></tr>' : ''),
        '</table>',
        '<p style="margin:.4rem 0 0;font-size:.8125rem;color:var(--text-muted,#aaa);">',
          'Rough order-of-magnitude estimate only. Engage a LIHTC syndicator for current equity pricing.',
        '</p>',
      '</details>'
    ].join('');
  }

  /* ── Constraint sections builder ────────────────────────────────── */

  function _buildConstraintSections(constraints) {
    if (!constraints || typeof constraints !== 'object') return '';
    var sections = [];

    /* Environmental */
    var env = constraints.environmental;
    if (env && typeof env === 'object') {
      var flood = env.floodZone || {};
      var soil  = env.soil || {};
      var haz   = env.hazmat || {};
      sections.push([
        '<details class="lihtc-cc-constraint">',
          '<summary role="button"><h4>🌍 Environmental Fit ' + _esc(env.riskBadge || '') + '</h4></summary>',
          '<dl class="lihtc-cc-constraint-grid">',
            '<dt>Flood Risk</dt><dd>' + _esc(_cap(flood.riskLevel || 'unknown')) + ' (Zone ' + _esc(flood.zone || '?') + ')</dd>',
            '<dt>Soil Stability</dt><dd>' + _esc(_cap(soil.stability || 'unknown')) + '</dd>',
            '<dt>Hazmat Proximity</dt>',
            '<dd>' + (haz.unavailableReason
              ? '⚪ Indeterminate'
              : haz.superfundSites > 0
              ? '🔴 ' + haz.superfundSites + ' Superfund site' + (haz.superfundSites > 1 ? 's' : '')
              : haz.brownfieldSites > 0
                ? '🟡 ' + haz.brownfieldSites + ' brownfield site' + (haz.brownfieldSites > 1 ? 's' : '')
                : '🟢 Clear') + '</dd>',
            '<dt>Overall Risk</dt><dd>' + _esc(env.riskBadge || '') + '</dd>',
          '</dl>',
          haz.unavailableReason ? '<p role="note" class="lihtc-cc-constraint-narrative"><strong>Hazmat coverage:</strong> ' + _esc(haz.unavailableReason) + '</p>' : '',
          env.narrative ? '<p class="lihtc-cc-constraint-narrative">' + _esc(env.narrative) + '</p>' : '',
        '</details>'
      ].join(''));
    }

    /* Public Land */
    var land = constraints.publicLand;
    if (land && typeof land === 'object') {
      if (land.unavailableReason) {
        sections.push([
          '<details class="lihtc-cc-constraint">',
            '<summary role="button"><h4>🏛️ Public Ownership &amp; CLT — ' + _esc(_cap(land.coverageLabel)) + '</h4></summary>',
            '<p class="lihtc-cc-constraint-narrative">' + _esc(land.unavailableReason) + '</p>',
          '</details>'
        ].join(''));
        land = null;
      }
    }
    if (land && typeof land === 'object') {
      var oppBadge = { strong: '🟢 Strong', moderate: '🟡 Moderate', none: '🔴 None' }[land.opportunity] || land.opportunity;
      sections.push([
        '<details class="lihtc-cc-constraint">',
          '<summary role="button"><h4>🏛️ Public Ownership &amp; CLT ' + _esc(oppBadge) + '</h4></summary>',
          '<dl class="lihtc-cc-constraint-grid">',
            '<dt>Owner</dt><dd>' + _esc(land.ownership || 'Unknown') + '</dd>',
            '<dt>Owner Type</dt><dd>' + _esc(_cap(land.ownerType || 'private')) + '</dd>',
            '<dt>CLT Present</dt><dd>' + (land.isCLT ? '✅ ' + _esc(land.cltName || 'Yes') : '—') + '</dd>',
            '<dt>Opportunity</dt><dd>' + _esc(oppBadge) + '</dd>',
          '</dl>',
          land.financialBenefit && land.financialBenefit.subsidy > 0 ? [
            '<p style="margin:.35rem 0 0;font-size:.8125rem;">',
              '<strong>Est. subsidy advantage:</strong> ' +
              _esc(_fmtM(land.financialBenefit.subsidy)),
            '</p>',
            land.financialBenefit.explanation
              ? '<p class="lihtc-cc-constraint-narrative">' + _esc(land.financialBenefit.explanation) + '</p>'
              : ''
          ].join('') : '',
          land.narrative ? '<p class="lihtc-cc-constraint-narrative">' + _esc(land.narrative) + '</p>' : '',
        '</details>'
      ].join(''));
    }

    /* Soft Funding */
    var fund = constraints.softFunding;
    if (fund && typeof fund === 'object') {
      var compBadge = { high: '🟡 High competition', moderate: '🟢 Moderate competition', low: '🟢 Low competition' }[fund.competitiveness]
        || _cap(fund.competitiveness || '');
      // Dollar-figure policy (2026-04): the Available $ readout was pulled
      // because quarterly admin-maintained balances drifted between
      // refreshes. Users now see program + deadline + competition and
      // are pointed at the admin for a live number.
      sections.push([
        '<details class="lihtc-cc-constraint">',
          '<summary role="button"><h4>💰 Soft Funding Status</h4></summary>',
          '<dl class="lihtc-cc-constraint-grid">',
            '<dt>Program</dt><dd>' + _esc(fund.program || '—') + '</dd>',
            '<dt>Deadline</dt><dd>' + (fund.deadline
              ? _esc(fund.deadline) + (fund.daysRemaining !== null ? ' (' + fund.daysRemaining + ' days)' : '')
              : '—') + '</dd>',
            '<dt>Competition</dt><dd>' + _esc(compBadge) + '</dd>',
          '</dl>',
          '<p style="margin:.35rem 0 0;font-size:.8125rem;color:var(--muted);line-height:1.45;">' +
            'Current balance not shown — verify with the program admin before modelling a specific source.' +
          '</p>',
          fund.warning ? '<p style="margin:.35rem 0 0;font-size:.8125rem;color:var(--warning,#c0392b);">⚠ ' + _esc(fund.warning) + '</p>' : '',
          fund.narrative ? '<p class="lihtc-cc-constraint-narrative">' + _esc(fund.narrative) + '</p>' : '',
          fund.lastUpdated ? '<p class="lihtc-cc-constraint-narrative">Catalog last updated: ' + _esc(fund.lastUpdated) + '</p>' : '',
        '</details>'
      ].join(''));
    }

    return sections.join('');
  }

  /* ── Mix check section ───────────────────────────────────────────── */

  /**
   * HTML for rec.mixCheck: the need notes, one sentence on whether the
   * recommended mix pays its way over CHFA's 15-year pro forma, the per-tier
   * lines (opts.tierLines !== false) and the assumptions in small print.
   * Shared by this card and the Deal Calculator's concept card.
   */
  function mixCheckHtml(mc, opts) {
    opts = opts || {};
    if (!mc) return '';
    _injectStyle();
    // Inline sizes: host pages style bare <p> more specifically than this card does.
    var P = ' style="margin:.3rem 0;font-size:.85rem;line-height:1.45;"';
    var SMALL = ' class="lihtc-cc-small" style="margin:.3rem 0;font-size:.8125rem;line-height:1.4;color:var(--text-muted,var(--muted,#666));"';
    var h = '<section class="lihtc-cc-mixcheck" aria-label="Need the homes-short counts miss, and whether the mix pays its way">';
    if (mc.notes && mc.notes.length) {
      h += '<h4>Renters the homes-short counts miss</h4><ul>' +
        mc.notes.map(function (n) { return '<li>' + _esc(n) + '</li>'; }).join('') + '</ul>';
    }
    h += '<h4>Does this mix pay its way over 15 years?</h4>';
    var tested = mc.mixUnits ? ['30', '40', '50', '60'].filter(function (t) { return mc.mixUnits[t] > 0; })
      .map(function (t) { return mc.mixUnits[t] + ' at ' + t + '%'; }) : [];
    if (mc.sentence) {
      var rentsUsed = mc.pencil && mc.pencil.mix && mc.pencil.mix.byBedroom ? 'each at its bedroom size\'s rent limit' : 'two-bedroom rents';
      if (tested.length) h += '<p' + P + '>Mix tested (homes by AMI level, ' + rentsUsed + '): ' + _esc(tested.join(', ')) + '.</p>';
      h += '<p data-mix-pencil' + P + '>' + _esc(mc.sentence) + '</p>';
      if (opts.tierLines !== false && mc.tierLines && mc.tierLines.length) {
        h += '<ul style="font-size:.85rem;">' + mc.tierLines.map(function (t) { return '<li>' + _esc(t) + '</li>'; }).join('') + '</ul>';
      }
      if (mc.assumptionsText) h += '<p' + SMALL + '>' + _esc(mc.assumptionsText) + '</p>';
    } else {
      h += '<p' + SMALL + ' data-unavailable-reason="' + _esc(mc.pending ? 'loading' : 'mix_check_unavailable') + '">Not available: ' +
        _esc(mc.unavailableReason || 'no reason recorded.') + '</p>';
    }
    if (mc.sources && mc.sources.length) {
      h += '<p' + SMALL + '>Sources: ' + _esc(mc.sources.join('; ')) + '; CHFA underwriting rules.</p>';
    }
    return h + '</section>';
  }

  /* ── Main render ─────────────────────────────────────────────────── */

  /**
   * Renders the full concept card into `container`.
   *
   * @param {HTMLElement}  container    - Target DOM element (e.g. #lihtcConceptCard).
   * @param {Object}       rec          - DealRecommendation from LIHTCDealPredictor.predictConcept().
   * @param {Object|null}  [hnsFit]     - Optional HNSFit from HousingNeedsFitAnalyzer.analyzeHousingNeedsFit().
   * @param {Object|null}  [constraints] - Optional constraint data { environmental, publicLand, softFunding }
   */
  function render(container, rec, hnsFit, constraints) {
    if (!container || !rec) return;
    _injectStyle();

    var badge    = rec.confidenceBadge || '';
    var conf     = _cap(rec.confidence || 'unknown');
    var exec     = _esc(rec.recommendedExecution || '');
    var concept  = _esc(rec.conceptType || '');
    var headline = exec + ' ' + _cap(concept) + ' Housing';

    var unitMix = rec.suggestedUnitMix  || {};
    var amiMix  = rec.suggestedAMIMix   || {};
    var stack   = rec.indicativeCapitalStack || {};

    var totalUnits = _sumObj(unitMix) || rec.totalUnits || 0;

    /* ── Unit mix table ──────────────────────────────────────────── */
    var unitRows = [];
    if (unitMix.studio  != null) unitRows.push(_trow('Studio',  unitMix.studio  + ' units'));
    if (unitMix.oneBR   != null) unitRows.push(_trow('1-BR',    unitMix.oneBR   + ' units'));
    if (unitMix.twoBR   != null) unitRows.push(_trow('2-BR',    unitMix.twoBR   + ' units'));
    if (unitMix.threeBR != null) unitRows.push(_trow('3-BR',    unitMix.threeBR + ' units'));
    if (unitMix.fourBRPlus != null && unitMix.fourBRPlus > 0) {
      unitRows.push(_trow('4-BR+', unitMix.fourBRPlus + ' units'));
    }

    /* ── AMI mix table ───────────────────────────────────────────── */
    var amiRows = [];
    if (amiMix.ami30 != null) amiRows.push(_trow('30% AMI', amiMix.ami30));
    if (amiMix.ami40 != null && parseFloat(amiMix.ami40) > 0) {
      amiRows.push(_trow('40% AMI', amiMix.ami40));
    }
    if (amiMix.ami50 != null) amiRows.push(_trow('50% AMI', amiMix.ami50));
    if (amiMix.ami60 != null) amiRows.push(_trow('60% AMI', amiMix.ami60));

    /* ── Rationale list ──────────────────────────────────────────── */
    var rationaleItems = (rec.keyRationale || []).map(function (r) {
      return '<li>' + _esc(r) + '</li>';
    }).join('');

    /* ── Risk list ───────────────────────────────────────────────── */
    var riskSection = '';
    if (rec.keyRisks && rec.keyRisks.length > 0) {
      riskSection = [
        '<section class="lihtc-cc-risks" aria-label="Key risks">',
          '<h4>⚠ Key Risks</h4>',
          '<ul>',
            rec.keyRisks.map(function (r) { return '<li>' + _esc(r) + '</li>'; }).join(''),
          '</ul>',
        '</section>'
      ].join('');
    }

    /* ── Alternative path ────────────────────────────────────────── */
    var altPath = rec.alternativePath
      ? '<p style="margin:.6rem 0 0;font-size:.85rem;font-style:italic;">' +
        '<strong>Alternative path:</strong> ' + _esc(rec.alternativePath) + '</p>'
      : '';

    /* ── HNA section ─────────────────────────────────────────────── */
    var hnaSection = _buildHnaSection(hnsFit);

    /* ── Capital stack section ───────────────────────────────────── */
    var stackSection = _buildStackSection(stack);

    /* ── Caveats box ─────────────────────────────────────────────── */
    var caveatsHtml = '';
    if (rec.caveats && rec.caveats.length > 0) {
      caveatsHtml = [
        '<div class="lihtc-cc-caveat" role="note" aria-label="Important caveats">',
          '<strong>⚠ Important:</strong> ',
          rec.caveats.map(function (c) { return _esc(c); }).join(' '),
        '</div>'
      ].join('');
    }

    /* ── Constraint sections ─────────────────────────────────────── */
    var constraintSections = _buildConstraintSections(constraints || null);

    /* ── Assemble ────────────────────────────────────────────────── */
    container.innerHTML = [
      '<div class="lihtc-cc">',

        /* Header */
        '<h3>',
          badge + ' Recommended: <strong>' + headline + '</strong>',
          (totalUnits > 0
            ? ' <span style="font-weight:400;font-size:.88em;">(' + totalUnits + ' units)</span>'
            : ''),
          ' <span style="font-size:.75em;font-weight:400;color:var(--text-muted,#aaa);">' +
            conf + ' confidence</span>',
        '</h3>',

        /* Rationale */
        '<section aria-label="Why this fits">',
          '<h4>Why This Fits</h4>',
          '<ul>' + rationaleItems + '</ul>',
        '</section>',

        /* Mix tables */
        '<div class="lihtc-cc-mixes">',
          unitRows.length > 0 ? [
            '<div>',
              '<h4>Unit Mix</h4>',
              '<table>' + unitRows.join('') + '</table>',
            '</div>'
          ].join('') : '',
          amiRows.length > 0 ? [
            '<div>',
              '<h4>AMI Mix</h4>',
              '<table>' + amiRows.join('') + '</table>',
            '</div>'
          ].join('') : '',
        '</div>',

        /* Capital stack */
        stackSection,

        /* Risks */
        riskSection,

        /* Alternative path */
        altPath,

        /* HNA section */
        hnaSection,

        /* Need notes and the 15-year pencil test */
        mixCheckHtml(rec.mixCheck),

        /* Constraint sections (environmental, public land, soft funding, CHFA) */
        constraintSections,

        /* Caveats */
        caveatsHtml,

        /* Actions */
        '<div class="lihtc-cc-actions">',
          '<button class="lihtc-cc-btn lihtc-cc-btn-primary" ',
            'id="lihtcExportConceptBtn" type="button">Export Concept JSON</button>',
        '</div>',

      '</div>'
    ].join('');

    container.hidden = false;

    /* ── Wire export button ──────────────────────────────────────── */
    var exportBtn = document.getElementById('lihtcExportConceptBtn');
    if (exportBtn) {
      exportBtn.addEventListener('click', function () {
        var payload = { recommendation: rec, housingNeedsFit: hnsFit || null, constraints: constraints || null };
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

    /* ── Announce update to screen readers ───────────────────────── */
    if (window.__announceUpdate) {
      window.__announceUpdate(
        'LIHTC concept recommendation updated: ' + headline + ', ' + conf + ' confidence.'
      );
    }

    var liveRegion = document.getElementById('lihtcConceptLiveRegion');
    if (liveRegion) {
      liveRegion.textContent = 'Concept recommendation: ' +
        exec + ' ' + concept + ' housing, ' + rec.confidence + ' confidence.';
    }
  }

  /* ── Expose ──────────────────────────────────────────────────────── */
  var api = {
    render: render,
    mixCheckHtml: mixCheckHtml
  };
  if (typeof window !== 'undefined') window.LIHTCConceptCardRenderer = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

}());
