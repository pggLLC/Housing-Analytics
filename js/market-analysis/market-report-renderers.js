/**
 * js/market-analysis/market-report-renderers.js
 * Section-level HTML rendering functions for the market analysis report.
 * Exposes window.MARenderers.
 *
 * Each render function writes into a named DOM element.  If data is
 * null or unavailable, a styled "Data unavailable" card is rendered
 * instead.  All HTML is assembled via string concatenation (no template
 * literal dependencies) so the module is fully ES5-compatible.
 */
(function () {
  'use strict';

  /* ── DOM helpers ────────────────────────────────────────────────── */

  /**
   * Return the element with the given id, or null.
   * @param {string} id
   * @returns {Element|null}
   */
  function _el(id) {
    return document.getElementById(id);
  }

  /**
   * Set the innerHTML of a section element.
   * @param {string} id
   * @param {string} html
   */
  function _render(id, html) {
    var el = _el(id);
    if (el) { el.innerHTML = html; }
  }

  /** HTML-escape text before inserting it into generated markup. */
  function _esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* ── Shared card builders ───────────────────────────────────────── */

  /**
   * Build an unavailable-data card.
   * @param {string} label - Section label shown in the card.
   * @returns {string} HTML string.
   */
  function _unavailableCard(label) {
    return (
      '<div class="callout" style="border-color:var(--border);background:var(--bg2);padding:1rem 1.25rem;">' +
        '<span style="color:var(--muted);font-size:var(--small);">&#x2014; ' +
        _esc(label || 'Data') + ' unavailable</span>' +
      '</div>'
    );
  }

  /**
   * Build a loading spinner HTML string.
   * @returns {string}
   */
  function _spinner() {
    return (
      '<div style="text-align:center;padding:2rem 0;">' +
        '<span class="spinner" aria-hidden="true" style="' +
          'display:inline-block;width:28px;height:28px;border:3px solid var(--border);' +
          'border-top-color:var(--accent);border-radius:50%;animation:spin 0.8s linear infinite;">' +
        '</span>' +
        '<p style="margin-top:0.75rem;color:var(--muted);font-size:var(--small);">Loading\u2026</p>' +
      '</div>'
    );
  }

  /**
   * Build a score badge HTML string.
   * @param {number} score  - 0–100.
   * @param {string} [label]
   * @returns {string}
   */
  function _scoreBadge(score, label) {
    var color = (score >= 70) ? 'var(--good)' : (score >= 45) ? 'var(--warn)' : 'var(--bad)';
    return (
      '<span class="badge" style="background:' + color + ';color:#fff;font-weight:700;font-size:1rem;padding:4px 12px;border-radius:999px;">' +
        (typeof score === 'number' ? score : '—') +
        (label ? ' <span style="font-size:.8125rem;font-weight:400;opacity:0.9;">' + _esc(label) + '</span>' : '') +
      '</span>'
    );
  }

  /**
   * Build a metric row: label + formatted value side-by-side.
   * @param {string} label
   * @param {string|number} value
   * @param {string} [color] - Optional CSS color for value text.
   * @returns {string}
   */
  function _metricRow(label, value, color) {
    var valStyle = color ? ' style="color:' + color + ';font-weight:600;"' : ' style="font-weight:600;"';
    return (
      '<div style="display:flex;justify-content:space-between;align-items:baseline;' +
             'padding:0.35rem 0;border-bottom:1px solid var(--border);">' +
        '<span style="color:var(--muted);font-size:var(--small);">' + _esc(label) + '</span>' +
        '<span' + valStyle + '>' + (value !== null && value !== undefined ? value : '—') + '</span>' +
      '</div>'
    );
  }

  /**
   * Build a section heading.
   * @param {string} title
   * @returns {string}
   */
  function _sectionHeading(title) {
    return '<h3 style="margin:0 0 1rem;font-size:1rem;font-weight:700;color:var(--text);">' + _esc(title) + '</h3>';
  }

  // One "How this is scored" link per section, to the matching Methods section (paul, 5 Dec 2026).
  function _methodLink(anchor) {
    return '<div style="font-size:.8125rem;margin:-0.75rem 0 0.25rem;"><a data-method-link href="methods.html#' + _esc(anchor) + '">How this is scored</a></div>';
  }

  /* ── Format helpers (falls back to plain maths if MAUtils absent) ── */

  function _fmtN(n, d) {
    var u = window.MAUtils;
    if (u && typeof u.formatNumber === 'function') return u.formatNumber(n, d);
    if (n === null || n === undefined || isNaN(n)) return '—';
    return Number(n).toLocaleString('en-US');
  }

  function _fmtPct(r, d) {
    var u = window.MAUtils;
    if (u && typeof u.formatPct === 'function') return u.formatPct(r, d);
    if (r === null || r === undefined || isNaN(r)) return '—';
    return (Number(r) * 100).toFixed(d !== undefined ? d : 1) + '%';
  }

  function _fmtCur(n) {
    var u = window.MAUtils;
    if (u && typeof u.formatCurrency === 'function') return u.formatCurrency(n);
    if (n === null || n === undefined || isNaN(n)) return '—';
    return '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  }

  function _band(score) {
    var u = window.MAUtils;
    if (u && typeof u.opportunityBand === 'function') return u.opportunityBand(score);
    if (typeof score !== 'number' || isNaN(score)) return null;
    if (score >= 70) return 'High';
    if (score >= 45) return 'Moderate';
    return 'Lower';
  }

  /* ── Public renderers ───────────────────────────────────────────── */

  /**
   * Render the executive summary card.
   * @param {object|null} scores - Result from SiteSelectionScore.computeScore().
   * @param {object|null} acs    - Aggregated ACS metrics.
   */
  function renderExecutiveSummary(scores, acs) {
    if (!scores) {
      _render('maExecSummaryContent', _unavailableCard('Executive Summary'));
      return;
    }

    var band       = _band(scores.final_score);
    var bandColor  = (band === 'High') ? 'var(--good)' : (band === 'Moderate') ? 'var(--warn)'
      : band ? 'var(--bad)' : 'var(--muted)';
    // A second model on a second scale. It was headed "Composite Score"
    // with an "Opportunity Band" beside the PMA score's own tier, and
    // nothing said which one was the answer (audit F2).
    var bands = (window.MAUtils && window.MAUtils.OPPORTUNITY_BANDS) || [];
    var legend = bands.map(function (b, i) {
      var hi = i > 0 ? bands[i - 1].min - 1 : 100;
      return b.label + ' ' + (b.min === -Infinity ? '0\u2013' + hi : b.min + '\u2013' + hi);
    }).join(' \u00b7 ');
    var narrative  = scores.narrative || '';

    var html = (
      '<div style="display:grid;gap:1rem;">' +
        '<div style="display:flex;align-items:center;gap:1rem;flex-wrap:wrap;">' +
          '<div>' +
            '<div style="font-size:.8125rem;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:0.05em;margin-bottom:0.25rem;">Site-selection index (secondary)</div>' +
            '<span data-score-role="secondary" data-score="' + _esc(String(scores.final_score)) + '">' + _scoreBadge(scores.final_score) + '</span>' +
          '</div>' +
          '<div>' +
            '<div style="font-size:.8125rem;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:0.05em;margin-bottom:0.25rem;">Opportunity band</div>' +
            '<span class="pill" style="background:' + bandColor + ';color:#fff;border-color:' + bandColor + ';font-weight:700;">' + (band || 'Not available') + '</span>' +
          '</div>' +
        '</div>' +
        '<p class="ma-score-scale" style="margin:0;font-size:var(--tiny);color:var(--muted);">' +
          'A separate site-selection model on its own scale (' + legend + '). ' +
          'The primary result is the PMA score in the Site Score card; the two are not comparable.' +
        '</p>' +
        (narrative
          ? '<p style="margin:0;font-size:var(--small);color:var(--muted);line-height:1.55;">' + _esc(narrative) + '</p>'
          : '') +
        '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(min(140px, 100%),1fr));gap:0.5rem;">' +
          _componentChip('Demand',      scores.demand_score) +
          _componentChip('Subsidy',     scores.subsidy_score) +
          _componentChip('Feasibility', scores.feasibility_score) +
          _componentChip('Access',      scores.access_score) +
          _componentChip('Policy',      scores.policy_score) +
          _componentChip('Market',      scores.market_score) +
        '</div>' +
      '</div>'
    );

    _render('maExecSummaryContent', html);
  }

  /**
   * Build a small component score chip.
   * @private
   */
  function _componentChip(label, score) {
    // An unavailable component (null) is shown as a dash, never as a 0.
    var known = typeof score === 'number' && isFinite(score);
    var s     = known ? score : '\u2014';
    var color = !known ? 'var(--muted)' : (s >= 70) ? 'var(--good)' : (s >= 45) ? 'var(--warn)' : 'var(--bad)';
    return (
      '<div style="background:var(--card2);border:1px solid var(--border);border-radius:8px;' +
             'padding:0.5rem 0.75rem;display:flex;flex-direction:column;gap:0.15rem;">' +
        '<span style="font-size:.8125rem;color:var(--muted);text-transform:uppercase;letter-spacing:0.04em;">' + _esc(label) + '</span>' +
        '<span style="font-size:1.1rem;font-weight:700;color:' + color + ';">' + s + '</span>' +
      '</div>'
    );
  }

  /**
   * Render the market demand section.
   * @param {object|null} acs - Aggregated ACS metrics.
   */
  function renderMarketDemand(acs) {
    if (!acs || typeof acs !== 'object') {
      _render('maMarketDemandContent', _unavailableCard('Market Demand'));
      return;
    }

    var html = (
      '<div style="display:grid;gap:0.5rem;">' +
        _sectionHeading('Demand Indicators') +
        _metricRow('Total Population',     _fmtN(acs.pop)) +
        _metricRow('Renter Households',    _fmtN(acs.renter_hh)) +
        _metricRow('Owner Households',     _fmtN(acs.owner_hh)) +
        _metricRow('Cost-Burden Rate',     _fmtPct(acs.cost_burden_rate),  _burdenColor(acs.cost_burden_rate)) +
        _metricRow('Severe Cost-Burden',   _fmtPct(acs.severe_burden_rate), _burdenColor(acs.severe_burden_rate)) +
        _metricRow('Poverty Rate',         _fmtPct(acs.poverty_rate),       _burdenColor(acs.poverty_rate)) +
        _metricRow('Renter Share',         _fmtPct(acs.renter_share)) +
        _metricRow('Median HH Income',     _fmtCur(acs.med_hh_income)) +
        _metricRow('Median Gross Rent',    _fmtCur(acs.med_gross_rent)) +
        _medianBasisNote(acs) +
        _metricRow('Unemployment Rate',    _fmtPct(acs.unemployment_rate)) +
      '</div>'
    );

    _render('maMarketDemandContent', html);
  }

  /**
   * The two medians above are averages of the Census tract medians in the
   * market area, not a median measured for the area itself. A tract the
   * Census published no median for is left out of that average rather than
   * counted as $0, and this line says how many were left out.
   * @private
   */
  function _medianBasisNote(acs) {
    var hasMedian = acs.med_gross_rent != null || acs.med_hh_income != null;
    var r = Number(acs.med_gross_rent_excluded_tracts) || 0;
    var i = Number(acs.med_hh_income_excluded_tracts) || 0;
    if (!hasMedian && !r && !i) return '';
    var parts = [];
    if (r) parts.push(r + ' tract' + (r === 1 ? '' : 's') + ' for rent');
    if (i) parts.push(i + ' tract' + (i === 1 ? '' : 's') + ' for income');
    return '<div class="ma-median-basis-note" style="font-size:.8125rem;color:var(--faint);font-style:italic;">' +
      'Averages of the Census tract medians in this area.' +
      (parts.length
        ? ' The Census published no median for ' + parts.join(' and ') +
          '; those tracts are left out, not counted as $0.'
        : '') +
      '</div>';
  }

  /** @private */
  function _burdenColor(rate) {
    if (rate === null || rate === undefined) return null;
    if (rate >= 0.45) return 'var(--bad)';
    if (rate >= 0.30) return 'var(--warn)';
    return 'var(--good)';
  }

  /**
   * Render the affordable supply section.
   * @param {Array|null} lihtcData - Array of LIHTC GeoJSON features.
   * @param {Array|null} [otherAffordable] - F217 — Non-LIHTC affordable
   *   property records (HUD MF, USDA RD, PBV-local, preservation-source inventory)
   *   from the unified data/affordable-housing/properties.json, already
   *   filtered to the PMA buffer by the controller. Without this, the
   *   "Total Affordable Units" count silently excludes e.g. Silt Senior
   *   Housing (PBV-local + preservation-candidate, NOT lihtc-tagged).
   */
  function renderAffordableSupply(lihtcData, otherAffordable) {
    if (!lihtcData || !Array.isArray(lihtcData)) {
      _render('maAffordableSupplyContent', _unavailableCard('Affordable Supply'));
      return;
    }
    var other = Array.isArray(otherAffordable) ? otherAffordable : [];

    var lihtcUnits = 0;
    var lihtcProj  = lihtcData.length;
    lihtcData.forEach(function (f) {
      var p = (f && f.properties) ? f.properties : f;
      lihtcUnits += parseInt(p.TOTAL_UNITS || p.total_units || p.N_UNITS || p.n_units || 0, 10);
    });
    // F217 — Non-LIHTC affordable inventory (HUD MF / USDA RD / PBV-local /
    // preservation-source inventory). Sum total_units; fall back to assisted_units.
    var otherUnits = 0;
    var otherProj  = other.length;
    other.forEach(function (p) {
      otherUnits += parseInt(p.total_units || p.assisted_units || 0, 10);
    });
    var totalProj  = lihtcProj + otherProj;
    var totalUnits = lihtcUnits + otherUnits;

    // Recent projects (allocated in last 10 years).
    var now    = new Date().getFullYear();
    var recent = lihtcData.filter(function (f) {
      var p = (f && f.properties) ? f.properties : f;
      var yr = parseInt(p.YEAR_ALLOC || p.YR_ALLOC || p.year_alloc || 0, 10);
      return yr >= now - 10;
    }).length;

    // Count projects by pipeline stage with the classifier the pipeline card
    // uses (PMAEnhancements.classifyPipelineStage): a CHFA status where it
    // names the phase, and otherwise the award year, marked as an estimate. Without that module there is no consistent way to read a stage,
    // so no pipeline is shown rather than a guessed one.
    var ENH = window.PMAEnhancements;
    var STG = ENH && ENH.PIPELINE_STAGES;
    var order = STG ? [STG.construction, STG.entitled, STG.prePermit] : [];
    var stageCounts = {}, stageEstimated = {};
    order.forEach(function (s) { stageCounts[s] = 0; stageEstimated[s] = 0; });
    if (ENH && typeof ENH.classifyPipelineStage === 'function') {
      lihtcData.forEach(function (f) {
        var c = ENH.classifyPipelineStage((f && f.properties) ? f.properties : f, now);
        if (!Object.prototype.hasOwnProperty.call(stageCounts, c.stage)) return;
        stageCounts[c.stage]++;
        if (c.estimated) stageEstimated[c.stage]++;
      });
    }

    var pipelineActive = order.reduce(function (a, s) { return a + stageCounts[s]; }, 0);
    var pipelineHtml = '';
    if (pipelineActive > 0) {
      pipelineHtml = (
        '<div style="margin-top:0.75rem;">' +
          _sectionHeading('Construction Pipeline') +
          order.map(function (s) {
            if (!stageCounts[s]) return '';
            var est = stageEstimated[s];
            return _metricRow(s, String(stageCounts[s]) + (est ? ' (' + est + ' est. from award year)' : ''));
          }).join('') +
          '<div style="font-size:.8125rem;color:var(--faint);margin-top:.25rem;font-style:italic;">Stage from CHFA where its status names the phase (under construction); otherwise estimated from award year, because “Active Compliance” does not show a property has opened. Verify with local planning records.</div>' +
        '</div>'
      );
    }

    // F217 — surface the LIHTC vs non-LIHTC breakdown so the user sees the
    // composition. Total Affordable Units is the rolled-up figure including
    // HUD MF / USDA RD / PBV-local / preservation-source inventory.
    var nonLihtcRowHtml = otherProj > 0
      ? _metricRow('+ HUD MF / USDA / PBV / preservation-source', _fmtN(otherProj) + ' (' + _fmtN(otherUnits) + ' units)')
      : '';

    // Build a combined project list — LIHTC first, then non-LIHTC.
    var combinedListHtml = '';
    if (totalProj > 0) {
      combinedListHtml = '<div style="margin-top:0.75rem;">' +
        _sectionHeading('Project List') +
        _lihtcTable(lihtcData) +
        (otherProj > 0 ? _nonLihtcTable(other) : '') +
      '</div>';
    }

    var html = (
      '<div style="display:grid;gap:0.5rem;">' +
        _sectionHeading('Affordable Supply Within Buffer') +
        _metricRow('LIHTC projects', _fmtN(lihtcProj) + ' (' + _fmtN(lihtcUnits) + ' units)') +
        nonLihtcRowHtml +
        _metricRow('Total Affordable Units', _fmtN(totalUnits)) +
        _metricRow('LIHTC projects (last 10 yrs)', _fmtN(recent)) +
        combinedListHtml +
        pipelineHtml +
      '</div>'
    );

    _render('maAffordableSupplyContent', html);
  }

  /**
   * @private F217 — Compact non-LIHTC affordable project table. Shows
   * program type so the reader can see WHY each project counts (HUD MF
   * vs PBV vs USDA RD vs preservation-source inventory).
   */
  function _nonLihtcTable(props) {
    if (!Array.isArray(props) || !props.length) return '';
    var rows = '';
    var shown = Math.min(props.length, 8);
    for (var i = 0; i < shown; i++) {
      var p = props[i] || {};
      var name = p.property_name || 'Property';
      var city = p.city || '—';
      var units = parseInt(p.total_units || p.assisted_units || 0, 10) || '—';
      // Find the most-specific program tag for the label
      var pt = Array.isArray(p.program_type) ? p.program_type : [];
      var label = pt.find(function (t) { return /hud.?multifamily|hud.?mf/i.test(t); }) ? 'HUD MF' :
                  pt.find(function (t) { return /usda/i.test(t); }) ? 'USDA RD' :
                  pt.find(function (t) { return /pbv/i.test(t); }) ? 'PBV' :
                  pt.find(function (t) { return /preservation/i.test(t); }) ? 'Preservation' :
                  'Other';
      rows += '<tr>' +
        '<td style="padding:.25rem .4rem;border-bottom:1px solid var(--border);font-weight:500;">' + _esc(name) + '</td>' +
        '<td style="padding:.25rem .4rem;border-bottom:1px solid var(--border);color:var(--muted);">' + _esc(city) + '</td>' +
        '<td style="padding:.25rem .4rem;border-bottom:1px solid var(--border);text-align:right;">' + units + '</td>' +
        '<td style="padding:.25rem .4rem;border-bottom:1px solid var(--border);text-align:center;color:var(--muted);font-size:.8125rem;">' + label + '</td>' +
      '</tr>';
    }
    var more = props.length > shown ? '<tr><td colspan="4" style="padding:.25rem .4rem;color:var(--faint);font-style:italic;text-align:center;font-size:.8125rem;">+ ' + (props.length - shown) + ' more</td></tr>' : '';
    return '<details style="margin-top:.5rem;">' +
      '<summary style="cursor:pointer;font-size:.85rem;font-weight:600;color:var(--accent);">▸ Non-LIHTC affordable (' + props.length + ')</summary>' +
      '<table style="width:100%;border-collapse:collapse;font-size:.82rem;margin-top:.4rem;">' +
        '<thead><tr style="background:var(--bg2);">' +
          '<th style="text-align:left;padding:.3rem .4rem;font-weight:600;color:var(--muted);">Project</th>' +
          '<th style="text-align:left;padding:.3rem .4rem;font-weight:600;color:var(--muted);">City</th>' +
          '<th style="text-align:right;padding:.3rem .4rem;font-weight:600;color:var(--muted);">Units</th>' +
          '<th style="text-align:center;padding:.3rem .4rem;font-weight:600;color:var(--muted);">Type</th>' +
        '</tr></thead>' +
        '<tbody>' + rows + more + '</tbody>' +
      '</table>' +
    '</details>';
  }

  /** @private Build a compact LIHTC project table. */
  function _lihtcTable(features) {
    var rows = '';
    var shown = Math.min(features.length, 10);
    for (var i = 0; i < shown; i++) {
      var p     = (features[i] && features[i].properties) ? features[i].properties : features[i];
      var name  = p.PROJECT_NAME || p.PROJECT || p.project_name || 'LIHTC Project';
      var city  = p.CITY || p.PROJ_CTY || p.city || '—';
      // Parse unit count safely; any non-numeric value yields '—'.
      var rawUnits = p.TOTAL_UNITS || p.total_units || p.N_UNITS || p.n_units;
      var units = (rawUnits !== null && rawUnits !== undefined && !isNaN(Number(rawUnits)))
        ? String(Number(rawUnits)) : '—';
      var yr    = p.YEAR_ALLOC  || p.YR_ALLOC || p.year_alloc  || '—';
      var now = new Date().getFullYear();
      var yrNum = parseInt(yr, 10) || 0;
      var stage, stageColor;
      if (!yrNum || yrNum <= now - 5) { stage = 'Complete'; stageColor = 'var(--muted)'; }
      else if (yrNum >= now - 1) { stage = 'Construction'; stageColor = 'var(--warn)'; }
      else if (yrNum >= now - 3) { stage = 'Entitled'; stageColor = '#2563eb'; }
      else { stage = 'Pre-Permit'; stageColor = 'var(--accent)'; }
      rows += (
        '<tr>' +
          '<td style="padding:4px 6px;font-size:var(--small);">' + _esc(name) + '</td>' +
          '<td style="padding:4px 6px;font-size:var(--small);">' + _esc(city) + '</td>' +
          '<td style="padding:4px 6px;font-size:var(--small);text-align:right;">' + units + '</td>' +
          '<td style="padding:4px 6px;font-size:var(--small);text-align:right;">' + yr + '</td>' +
          '<td style="padding:4px 6px;font-size:var(--small);"><span style="display:inline-block;padding:1px 6px;border-radius:999px;font-size:.8125rem;font-weight:600;background:' + stageColor + ';color:#fff;">' + stage + '</span></td>' +
        '</tr>'
      );
    }
    if (features.length > shown) {
      rows += (
        '<tr><td colspan="5" style="padding:4px 6px;font-size:var(--small);color:var(--muted);">' +
          '\u2026 and ' + (features.length - shown) + ' more.' +
        '</td></tr>'
      );
    }
    return (
      '<table style="width:100%;border-collapse:collapse;">' +
        '<thead><tr>' +
          '<th style="text-align:left;padding:4px 6px;font-size:var(--small);border-bottom:1px solid var(--border);">Name</th>' +
          '<th style="text-align:left;padding:4px 6px;font-size:var(--small);border-bottom:1px solid var(--border);">City</th>' +
          '<th style="text-align:right;padding:4px 6px;font-size:var(--small);border-bottom:1px solid var(--border);">Units</th>' +
          '<th style="text-align:right;padding:4px 6px;font-size:var(--small);border-bottom:1px solid var(--border);">Yr</th>' +
          '<th style="text-align:left;padding:4px 6px;font-size:var(--small);border-bottom:1px solid var(--border);">Est. Status</th>' +
        '</tr></thead>' +
        '<tbody>' + rows + '</tbody>' +
      '</table>' +
      '<div style="font-size:.8125rem;color:var(--faint);margin-top:.4rem;font-style:italic;">Pipeline status estimated from CHFA allocation year only \u2014 not verified against actual construction status.</div>'
    );
  }

  /**
   * Render the subsidy opportunities section.
   * @param {object|null} subsidyData - e.g. { qct, dda, fmrRatio, nearbySubsidized, subsidy_score,
   *   designationEvidence } (designationEvidence from HudEgis.checkDesignation).
   */
  function renderSubsidyOpportunities(subsidyData) {
    if (!subsidyData || typeof subsidyData !== 'object') {
      _render('maSubsidyOppContent', _unavailableCard('Subsidy Opportunities'));
      return;
    }

    var qct    = subsidyData.qct || subsidyData.qctFlag;
    var dda    = subsidyData.dda || subsidyData.ddaFlag;
    // null = designation unknown (overlay not loaded). Never render it as "No".
    var qctUnknown = !qct && (subsidyData.qct === null || subsidyData.qctFlag === null);
    var ddaUnknown = !dda && (subsidyData.dda === null || subsidyData.ddaFlag === null);
    var unknownPill = '<span class="pill" title="' +
      _esc(subsidyData.designationUnavailableReason || 'HUD designation data unavailable') +
      '">Unknown</span>';
    // What matched and which HUD vintage said so (HudEgis evidence): the QCT
    // tract GEOID / DDA name when inside, and "HUD <year> QCT/DDA" from the
    // data file's own metadata. No year in the file → no year shown.
    var ev = subsidyData.designationEvidence || null;
    function _desigSource(layer, label) {
      if (!layer) return '';
      var src = 'HUD ' + (layer.year != null ? layer.year + ' ' : '') + label;
      return '<span class="ma-desig-source" data-desig-source="' + _esc(label) + '"' +
        ' title="' + _esc((layer.source || 'source not stated') + (layer.file ? ' — ' + layer.file : '')) + '"' +
        ' style="color:var(--muted);font-weight:400;font-size:var(--small);margin-left:0.4rem;">' +
        _esc(src) + '</span>';
    }
    var qctMatch = ev && ev.qct && ev.qct.inside === true && ev.qct.tractGeoid
      ? ' <span class="ma-desig-match" data-qct-tract="' + _esc(ev.qct.tractGeoid) + '">Tract ' + _esc(ev.qct.tractGeoid) + '</span>' : '';
    var ddaMatch = ev && ev.dda && ev.dda.inside === true && (ev.dda.ddaName || ev.dda.ddaCode)
      ? ' <span class="ma-desig-match" data-dda-code="' + _esc(ev.dda.ddaCode || '') + '">' +
        _esc(ev.dda.ddaName || ev.dda.ddaCode) + '</span>' : '';
    var qctSrc = ev && ev.qct && ev.qct.inside != null ? _desigSource(ev.qct, 'QCT') : '';
    var ddaSrc = ev && ev.dda && ev.dda.inside != null ? _desigSource(ev.dda, 'DDA') : '';
    var fmr    = subsidyData.fmrRatio;
    var nearby = subsidyData.nearbySubsidized;
    var score  = subsidyData.subsidy_score;

    var html = (
      '<div style="display:grid;gap:0.5rem;">' +
        _sectionHeading('Subsidy Eligibility') +
        _metricRow('Qualified Census Tract (QCT)',
          (qct ? '<span class="pill good">Yes</span>' + qctMatch : (qctUnknown ? unknownPill : '<span class="pill">No</span>')) +
            (qctUnknown ? '' : qctSrc)) +
        _metricRow('Difficult Development Area (DDA)',
          (dda ? '<span class="pill good">Yes</span>' + ddaMatch : (ddaUnknown ? unknownPill : '<span class="pill">No</span>')) +
            (ddaUnknown ? '' : ddaSrc)) +
        (fmr !== null && fmr !== undefined
          ? _metricRow('Market / FMR Ratio', _fmtN(fmr, 2),
              fmr >= 1.1 ? 'var(--warn)' : 'var(--good)')
          : '') +
        (nearby !== null && nearby !== undefined
          ? _metricRow('Subsidized Units Nearby', _fmtN(nearby))
          : '') +
        (typeof score === 'number'
          ? _metricRow('Subsidy Score', _scoreBadge(score))
          : '') +
      '</div>'
    );

    _render('maSubsidyOppContent', html);
  }

  /**
   * Render the site feasibility section.
   * @param {object|null} feasibilityData - e.g. { floodRisk, soilScore, cleanupFlag, feasibility_score }.
   */
  /**
   * A CDC EJI national percentile rank (0-1) as a rating first, with the percentile as the detail:
   * by quarter of US tracts, Low (under 25th), Moderate (25th-50th), High (50th-75th), Very high (75th and up).
   */
  function _ejiRating(v) {
    var label = v >= 0.75 ? 'Very high' : v >= 0.5 ? 'High' : v >= 0.25 ? 'Moderate' : 'Low';
    var cls = v >= 0.75 ? 'bad' : v >= 0.5 ? 'warn' : v >= 0.25 ? '' : 'good';
    return '<span class="pill' + (cls ? ' ' + cls : '') + '">' + label + '</span>' +
      ' <span style="font-size:.8125rem;color:var(--muted);">higher than ' + Math.floor(v * 100) + '% of US tracts</span>';
  }

  function renderSiteFeasibility(feasibilityData) {
    if (!feasibilityData || typeof feasibilityData !== 'object') {
      _render('maSiteFeasibilityContent', _unavailableCard('Site Feasibility'));
      return;
    }

    var fd    = feasibilityData;
    var score = fd.feasibility_score;

    var floodLabels = ['None', 'Low', 'Moderate', 'High'];
    // null = the flood layer did not load for this site: say so, never "None".
    var floodKnown  = Number.isFinite(fd.floodRisk);
    var floodLabel  = floodKnown ? floodLabels[Math.min(Math.max(Math.round(fd.floodRisk), 0), 3)] : 'Not assessed';
    var floodColor  = !floodKnown ? 'var(--muted)' : (fd.floodRisk >= 2) ? 'var(--bad)' : (fd.floodRisk >= 1) ? 'var(--warn)' : 'var(--good)';

    var envScore = fd.soilScore;
    var envColor = (envScore >= 70) ? 'var(--good)' : (envScore >= 40) ? 'var(--warn)' : 'var(--bad)';

    var html = (
      '<div style="display:grid;gap:0.5rem;">' +
        _sectionHeading('Physical Site Conditions') + _methodLink('m-site-feasibility') +
        _metricRow('FEMA Flood Risk', floodLabel, floodColor) +
        (!floodKnown && fd.floodUnavailableReason
          ? '<div data-flood-unavailable style="font-size:.8125rem;color:var(--muted);">Feasibility is scored without flood risk: ' + _esc(fd.floodUnavailableReason) + '.</div>'
          : '') +
        _metricRow('Environmental Score', _fmtN(envScore, 0) + ' / 100', envColor) +
        (fd.ejiMetrics && fd.ejiMetrics.unavailableReason
          ? '<div data-eji-unavailable style="font-size:.8125rem;color:var(--muted);">Environmental score set to a neutral 50: ' + _esc(fd.ejiMetrics.unavailableReason) + '.</div>'
          : '')
    );

    // CDC EJI 2024 for the site's own tract. Ratings lead and the percentile is the detail (paul, 5 Dec 2026,
    // "site-relevant parts, ratings first"). Only the four site parts feed the Environmental Score; the
    // neighborhood measures are shown for context and are not scored.
    var eji = fd.ejiMetrics;
    if (eji && (eji.parts || eji.ejiPercentile != null)) {
      var partsRow = function (label, v) {
        return _metricRow(label, v == null ? 'No CDC data' : _ejiRating(v));
      };
      var p = eji.parts || {};
      html += '<div style="margin-top:0.75rem;"></div>' +
        _sectionHeading('Site environment (scored)') + _methodLink('m-site-env') +
        partsRow('Air pollution', p.air) +
        partsRow('Hazardous and toxic sites', p.toxicSites) +
        partsRow('Highways, rail and airports', p.transport) +
        partsRow('Water pollution', p.water) +
        '<div data-eji-screen style="font-size:.8125rem;color:var(--muted);">The Environmental Score is 100 minus the average of these four ranks. ' +
          'It is a screen from tract data, not a site finding: CHFA requires a Phase I environmental report for every application.</div>' +
        '<div style="margin-top:0.75rem;"></div>' +
        _sectionHeading('Neighborhood need (shown, not scored)') + _methodLink('m-site-need') +
        _metricRow('Overall environmental justice index', eji.ejiPercentile != null ? _ejiRating(eji.ejiPercentile) : '—') +
        _metricRow('Social vulnerability', eji.socialVuln != null ? _ejiRating(eji.socialVuln) : '—') +
        // CDC's health module is not a percentile: it counts how many of five conditions (heart disease,
        // asthma, cancer, poor mental health, diabetes) are in the top third, times 0.2 (EJI 2024 docs).
        _metricRow('Health conditions', eji.healthVuln != null ? Math.round(eji.healthVuln * 5) + ' of 5 high' : '—');
      html += '<div data-eji-source style="font-size:.8125rem;color:var(--muted);margin-top:0.25rem;">' +
        (eji.tractGeoid ? 'Tract ' + _esc(eji.tractGeoid) + ', the census tract the site sits in. ' : '') +
        'Source: CDC Environmental Justice Index 2024 (2020 tracts). Ratings are by quarter of all US tracts.</div>';
    }

    html += (typeof score === 'number'
      ? _metricRow('Feasibility Score', _scoreBadge(score))
      : '') +
    '</div>';

    _render('maSiteFeasibilityContent', html);
  }

  /**
   * Render the neighborhood access section with walkability & bikeability.
   * @param {object|null} accessData - { amenities, walkability, access_score }.
   */
  function renderNeighborhoodAccess(accessData) {
    if (!accessData || typeof accessData !== 'object') {
      _render('maNeighborhoodAccessContent', _unavailableCard('Neighborhood Access'));
      return;
    }

    var amenities   = accessData.amenities || accessData;
    var walkability = accessData.walkability || null;
    var score       = accessData.access_score;

    function _distRow(label, dist) {
      var d = (dist !== null && dist !== undefined) ? _fmtN(dist, 2) + ' mi' : '—';
      var c = (typeof dist === 'number') ? ((dist <= 0.5) ? 'var(--good)' : (dist <= 1.5) ? 'var(--warn)' : 'var(--bad)') : null;
      return _metricRow(label, d, c);
    }

    // On Market Analysis the "What's near this site" block (whats-near.js,
    // drawn into #maWhatsNear by the controller) replaces the nearest-distance
    // rows with names, counts within 1 and 3 miles, and jobs nearby.
    var html = window.WhatsNear ? (
      '<div style="display:grid;gap:0.5rem;">' +
        '<div id="maWhatsNear" style="min-width:0;max-width:100%;"></div>'
    ) : (
      '<div style="display:grid;gap:0.5rem;">' +
        _sectionHeading('Distance to Amenities') +
        _distRow('Full grocery store', amenities.grocery) +
        _distRow('Convenience or general store', amenities.convenience) +
        _distRow('Transit Stop',      amenities.transit) +
        _distRow('Park / Open Space', amenities.parks) +
        _distRow('Clinic or hospital', amenities.healthcare) +
        _distRow('Pharmacy',          amenities.pharmacy) +
        _distRow('School',            amenities.schools) +
        _distRow('Hospital',          amenities.hospitals) +
        _distRow('Child Care Center', amenities.childcare)
    );

    // Walkability & Bikeability section
    if (walkability) {
      html += '<div style="margin-top:0.75rem;"></div>' +
        _sectionHeading('Walkability & Bikeability') +
        // The walk score is EPA's National Walkability Index rescaled to 0-100,
        // so its colour follows EPA's category (the label), not the 40 / 60
        // score breaks used for the bike score.
        _walkBikeRow('Walkability', walkability.walkScore, walkability.walkLabel,
          WALK_CATEGORY_COLORS[walkability.walkLabel] || null) +
        _walkBikeRow('Bikeability', walkability.bikeScore, walkability.bikeLabel);

      // Supporting EPA metrics
      html += '<div style="margin-top:0.5rem;padding:0.6rem 0.75rem;background:var(--bg2);border-radius:var(--radius-sm,4px);font-size:var(--small);">' +
        '<div style="font-weight:600;color:var(--muted);margin-bottom:0.35rem;font-size:.8125rem;text-transform:uppercase;letter-spacing:0.04em;">EPA Smart Location Factors</div>' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:0.25rem 1rem;">';

      if (walkability.walkabilityIndex != null) {
        html += _miniMetric('EPA Walkability Index', _fmtN(walkability.walkabilityIndex, 1) + ' of 20');
      }
      if (walkability.intersectionDensity != null) {
        html += _miniMetric('Intersection Density', walkability.intersectionDensity);
      }
      // EPA D4A is a distance, not a frequency or a score (see
      // EPA_D4A_NOT_A_SCORE_REASON in epa-walkability.js). Blank in EPA's data
      // means no stop within ~3/4 mile or no transit feed, never 0 m.
      html += _miniMetric('Nearest Transit Stop',
        typeof walkability.nearestTransitStopMeters === 'number'
          ? _fmtN(walkability.nearestTransitStopMeters, 0) + ' m (' +
            _fmtN(walkability.nearestTransitStopMeters / 1609.344, 2) + ' mi)'
          : 'None reported');
      if (walkability.transitScoreUnavailableReason) {
        html += '<div style="grid-column:1 / -1;color:var(--muted);font-size:.8125rem;line-height:1.35;">' +
          _esc(walkability.transitScoreUnavailableReason) +
          (typeof walkability.nearestTransitStopMeters === 'number'
            ? ' Distance is averaged over ' + walkability.transitStopBlockGroupCount + ' of ' +
              walkability.blockGroupCount + ' block group(s)' +
              (walkability.transitStopBlockGroupCount < walkability.blockGroupCount
                ? '; EPA leaves the rest blank (no stop within ~3/4 mile, or no transit feed).'
                : '.')
            : ' EPA reports no stop within ~3/4 mile (or no transit feed) for these block groups.') +
          '</div>';
      }
      if (walkability.landUseMix != null) {
        html += _miniMetric('Land-Use Mix', walkability.landUseMix);
      }
      if (walkability.autoNetDensity != null) {
        html += _miniMetric('Auto Network Density', walkability.autoNetDensity);
      }

      html += '</div></div>';
    } else if (accessData.walkabilityUnavailableReason) {
      html += '<div style="margin-top:0.75rem;"></div>' +
        _sectionHeading('Walkability & Bikeability') +
        _metricRow('Walkability', 'Unavailable') +
        _metricRow('Bikeability', 'Unavailable') +
        '<div style="color:var(--muted);font-size:.8125rem;line-height:1.35;margin-top:0.35rem;">' +
          _esc(String(accessData.walkabilityUnavailableReason).charAt(0).toUpperCase() +
            String(accessData.walkabilityUnavailableReason).slice(1)) +
          '. The access score uses amenity distances only.' +
        '</div>';
    }

    html += (typeof score === 'number'
      ? _metricRow('Access Score', _scoreBadge(score))
      : '') +
    '</div>';

    _render('maNeighborhoodAccessContent', html);
  }

  /**
   * Build a walkability/bikeability score row with gauge bar.
   * @private
   */
  var WALK_CATEGORY_COLORS = {
    'Most walkable':  'var(--good)',
    'Above average':  'var(--good)',
    'Below average':  'var(--warn)',
    'Least walkable': 'var(--bad)'
  };

  function _walkBikeRow(label, score, labelText, colorOverride) {
    if (typeof score !== 'number') {
      return _metricRow(label, 'Unavailable');
    }
    var s = score;
    var color = colorOverride ||
      ((s >= 60) ? 'var(--good)' : (s >= 40) ? 'var(--warn)' : 'var(--bad)');
    return (
      '<div style="display:flex;justify-content:space-between;align-items:center;' +
             'padding:0.45rem 0;border-bottom:1px solid var(--border);">' +
        '<span style="color:var(--muted);font-size:var(--small);">' + _esc(label) + '</span>' +
        '<div style="display:flex;align-items:center;gap:0.5rem;">' +
          '<div style="width:80px;height:8px;background:var(--bg2);border-radius:4px;overflow:hidden;">' +
            '<div style="width:' + s + '%;height:100%;background:' + color + ';border-radius:4px;transition:width 0.3s;"></div>' +
          '</div>' +
          '<span style="font-weight:700;color:' + color + ';min-width:28px;text-align:right;">' + s + '</span>' +
          '<span style="font-size:.8125rem;color:var(--muted);min-width:55px;">' + _esc(labelText || '') + '</span>' +
        '</div>' +
      '</div>'
    );
  }

  /**
   * Build a compact metric for the EPA factors grid.
   * @private
   */
  function _miniMetric(label, value) {
    return (
      '<div style="display:flex;justify-content:space-between;padding:0.15rem 0;">' +
        '<span style="color:var(--muted);font-size:.8125rem;">' + _esc(label) + '</span>' +
        '<span style="font-weight:600;font-size:.8125rem;">' + _esc(value) + '</span>' +
      '</div>'
    );
  }

  /**
   * Render the policy overlays section.
   * @param {object|null} policyData - e.g. { zoningCapacity, publicOwnership, overlayCount, overlays[], policy_score }.
   */
  function renderPolicyOverlays(policyData) {
    if (!policyData || typeof policyData !== 'object') {
      _render('maPolicyOverlaysContent', _unavailableCard('Policy Overlays'));
      return;
    }

    var pd    = policyData;
    var score = pd.policy_score;

    var overlayList = '';
    if (Array.isArray(pd.overlays) && pd.overlays.length > 0) {
      overlayList = '<div style="margin-top:0.5rem;display:flex;flex-wrap:wrap;gap:0.35rem;">';
      pd.overlays.forEach(function (o) {
        overlayList += '<span class="pill good" style="font-size:.8125rem;">' + _esc(o) + '</span>';
      });
      overlayList += '</div>';
    }

    var html = (
      '<div style="display:grid;gap:0.5rem;">' +
        _sectionHeading('Housing Policy Context')
    );

    // Show jurisdiction name if available
    if (pd.jurisdictionName) {
      html += _metricRow('Jurisdiction', '<strong>' + _esc(pd.jurisdictionName) + '</strong>');
    }

    html += _metricRow('Supportive Policy Dimensions', _fmtN(pd.overlayCount, 0) + ' / 7');

    if (pd.policyTotalScore != null && pd.policyTotalScore > 0) {
      var scColor = pd.policyTotalScore >= 5 ? 'var(--good)' :
                    pd.policyTotalScore >= 3 ? 'var(--warn)' : 'var(--bad)';
      html += _metricRow('Scorecard Total', _fmtN(pd.policyTotalScore, 0) + ' / 7', scColor);
    }

    html += _metricRow('Inclusionary Zoning',
      pd.zoningCapacity > 0
        ? '<span class="pill good">Yes</span>'
        : '<span class="pill">No</span>') +
      _metricRow('Housing Authority Present',
        pd.publicOwnership
          ? '<span class="pill good">Yes</span>'
          : '<span class="pill">No</span>') +
      overlayList +
      (typeof score === 'number'
        ? _metricRow('Policy Score', _scoreBadge(score))
        : '') +
    '</div>';

    _render('maPolicyOverlaysContent', html);
  }

  /**
   * Render the opportunities summary section.
   * @param {object|null} opportunitiesData - e.g. { items: [{ title, description, priority }] }.
   */
  function renderOpportunities(opportunitiesData) {
    if (!opportunitiesData || typeof opportunitiesData !== 'object') {
      _render('maOpportunitiesContent', _unavailableCard('Opportunities'));
      return;
    }

    var items = opportunitiesData.items || [];

    if (!items.length) {
      _render('maOpportunitiesContent', _unavailableCard('Opportunities'));
      return;
    }

    var cards = '';
    items.forEach(function (item) {
      var pri   = (item.priority || '').toLowerCase();
      var color = (pri === 'high') ? 'var(--good)' : (pri === 'moderate') ? 'var(--warn)' : 'var(--muted)';
      cards += (
        '<div style="border:1px solid var(--border);border-left:4px solid ' + color + ';' +
               'background:var(--card2);border-radius:6px;padding:0.75rem 1rem;display:grid;gap:0.25rem;">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;">' +
            '<strong style="font-size:var(--small);color:var(--text);">' + _esc(item.title || 'Opportunity') + '</strong>' +
            (item.priority
              ? '<span class="pill" style="background:' + color + ';color:#fff;border-color:' + color + ';font-size:.8125rem;">' +
                  _esc(item.priority) + '</span>'
              : '') +
          '</div>' +
          (item.description
            ? '<p style="margin:0;font-size:var(--small);color:var(--muted);line-height:1.45;">' + _esc(item.description) + '</p>'
            : '') +
        '</div>'
      );
    });

    _render('maOpportunitiesContent',
      '<div style="display:grid;gap:0.75rem;">' +
        _sectionHeading('Strategic Opportunities') +
        cards +
      '</div>'
    );
  }

  /* ── Status helpers ─────────────────────────────────────────────── */

  /**
   * Replace a section's content with a loading spinner.
   * @param {string} sectionId - Element id.
   */
  function showSectionLoading(sectionId) {
    _render(sectionId, _spinner());
  }

  /**
   * Replace a section's content with an error message card.
   * @param {string} sectionId - Element id.
   * @param {string} msg       - Error message text.
   */
  function showSectionError(sectionId, msg) {
    _render(sectionId,
      '<div class="callout callout-warn" style="padding:0.75rem 1rem;">' +
        '<strong style="color:var(--bad);">&#9888; Error:</strong> ' +
        '<span style="font-size:var(--small);color:var(--muted);">' + _esc(msg || 'An unexpected error occurred.') + '</span>' +
      '</div>'
    );
  }

  /**
   * Render the infrastructure feasibility section (supplementary indicator).
   * NOT part of the main 5-dimension scoring — supplementary from public data.
   * @param {object|null} data - { score: number, justification: object }
   */
  function renderInfrastructure(data) {
    if (!data || data.score == null) {
      _render('maInfrastructureContent', _unavailableCard('Infrastructure Feasibility'));
      return;
    }
    var j = data.justification || {};
    var score = data.score;

    var _infraRow = function (label, value, note) {
      var display = value != null ? String(Math.round(value)) + '/100' : '—';
      return '<div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid color-mix(in srgb, var(--border) 50%, transparent);">' +
        '<span style="font-size:var(--small);color:var(--text);">' + _esc(label) + '</span>' +
        '<span style="font-size:var(--small);font-weight:600;">' + display +
          (note ? ' <span style="color:var(--faint);font-weight:400;font-size:.8125rem;">(' + _esc(note) + ')</span>' : '') +
        '</span></div>';
    };

    var html =
      '<div style="display:grid;gap:0.5rem;">' +
        _sectionHeading('Infrastructure Feasibility (Supplementary)') +
        '<div style="font-size:.8125rem;color:var(--warn);padding:4px 8px;background:color-mix(in srgb, var(--warn) 8%, transparent);border-radius:6px;margin-bottom:.4rem;">' +
          'Directional indicators from public datasets. Does not replace Phase I ESA, geotechnical survey, utility will-serve letters, or FEMA flood determination.' +
        '</div>' +
        _infraRow('Composite Score', score) +
        _infraRow('Flood Risk',
          j.floodRiskPercent != null ? 100 - j.floodRiskPercent * 100 : null,
          j.floodUnavailableReason || 'FEMA NFHL') +
        _infraRow('Climate Resilience', j.climateResilienceScore,
          j.climateUnavailableReason || 'NOAA') +
        _infraRow('Utility Capacity', j.sewerCapacityAdequate != null ? (j.sewerCapacityAdequate ? 80 : 30) : null,
          j.utilityUnavailableReason || 'est. headroom') +
        _infraRow('Food Access', j.foodAccessScore, 'USDA Atlas') +
      '</div>';

    _render('maInfrastructureContent', html);
  }

  /* ── Export / Print report ───────────────────────────────────────── */

  /**
   * Collect rendered report HTML and open in a new print-ready window.
   * Captures the current state of all 8 report sections plus site metadata.
   */
  // The COHO Analytics logo for the printable report, as a full link (the report opens in a blank window).
  var BRAND_LOGO = (function () {
    try {
      var cs = document.currentScript;
      var base = cs && cs.src ? cs.src.replace(/js\/market-analysis\/market-report-renderers\.js.*$/, '') : '';
      return new URL(base + 'assets/brand/coho-logo.png', location.href).href;
    } catch (e) { return ''; }
  })();

  function exportReport() {
    var sections = [
      { id: 'maExecSummaryContent',       title: 'Executive Summary' },
      { id: 'maMarketDemandContent',       title: 'Market Demand Analysis' },
      { id: 'maAffordableSupplyContent',   title: 'Existing Affordable Supply' },
      { id: 'maSubsidyOppContent',         title: 'Subsidy & Finance Opportunities' },
      { id: 'maSiteFeasibilityContent',    title: 'Site Feasibility Constraints' },
      { id: 'maNeighborhoodAccessContent', title: 'Neighborhood Access & Services' },
      { id: 'maPolicyOverlaysContent',     title: 'Policy & Eligibility Overlays' },
      { id: 'maOpportunitiesContent',      title: 'Ranked Development Opportunities' }
    ];

    // Gather site info
    var siteInfo = '';
    var st = window.MAState;
    var stNow = st && typeof st.getState === 'function' ? st.getState() : null;
    // Nothing has been run yet: say so, as the CSV and JSON buttons do,
    // instead of doing nothing.
    if (!stNow || !stNow.site || typeof stNow.site.lat !== 'number' || typeof stNow.site.lon !== 'number') {
      alert('Run an analysis first, then export the report.');
      return;
    }
    if (st) {
      var s = (typeof st.getState === 'function') ? st.getState() : null;
      if (s && s.site) {
        siteInfo = '<p style="color:#666;font-size:14px;">Site: ' +
          s.site.lat.toFixed(5) + ', ' + s.site.lon.toFixed(5) +
          ' &middot; Buffer: ' + (s.site.bufferMiles || 5) + ' mi</p>';
      }
    }

    // Collect score from the circle
    var scoreEl = document.getElementById('pmaScoreCircle');
    var scoreVal = scoreEl ? scoreEl.textContent : '—';
    var tierEl = document.getElementById('pmaScoreTier');
    var tierVal = tierEl ? tierEl.textContent : '';

    // Build report body
    var body = '';
    for (var i = 0; i < sections.length; i++) {
      var el = _el(sections[i].id);
      var content = el ? el.innerHTML : '<p style="color:#999;">Section not generated.</p>';
      body += '<div class="report-section">' +
        '<h2>' + sections[i].title + '</h2>' +
        content +
        '</div>';
    }

    var now = new Date();
    var dateStr = now.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

    // Attempt to capture the map as an image
    var mapEl = document.getElementById('map');
    var capturePromise;
    if (mapEl && window.html2canvas) {
      capturePromise = window.html2canvas(mapEl, {
        useCORS: true,
        allowTaint: true,
        scale: 1.5,
        backgroundColor: '#fff',
        logging: false
      }).then(function (canvas) {
        return canvas.toDataURL('image/png');
      }).catch(function (err) {
        console.warn('[exportReport] Map capture failed:', err);
        return null;
      });
    } else {
      capturePromise = Promise.resolve(null);
    }

    capturePromise.then(function (mapDataUrl) {
      var mapSection = '';
      if (mapDataUrl) {
        mapSection = '<div class="report-section">' +
          '<h2>Site Map</h2>' +
          '<img src="' + mapDataUrl + '" style="width:100%;max-height:500px;object-fit:contain;border:1px solid #ddd;border-radius:6px;" alt="PMA site map screenshot">' +
          '</div>';
      }

      var html = '<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8">' +
        '<title>PMA Site Analysis Report</title>' +
        '<style>' +
          '* { box-sizing: border-box; margin: 0; padding: 0; }' +
          // The sections are copied from the page, which colors its score
          // badges and pills with the site theme. Without these the badges
          // printed white text on nothing. Light-theme values from
          // css/site-theme.css.
          ':root { --good: #036549; --warn: #a84608; --bad: #991b1b; --muted: #374151; --text: #0d1f35; ' +
          '  --faint: #4b5563; --border: rgba(13,31,53,.11); --bg2: #e4ecf4; --card2: #f7fafd; --accent: #096e65; ' +
          '  --small: 0.875rem; --tiny: 0.8125rem; --radius-sm: 6px; }' +
          // Glossary pop-ups are hidden on the page until hovered; in a
          // printed report they would read as text pasted into the sentence.
          '.gl-tooltip-popup { display: none !important; }' +
          'body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; ' +
          '  color: #1a1a2e; background: #fff; padding: 2rem; max-width: 900px; margin: 0 auto; line-height: 1.5; }' +
          'h1 { font-size: 1.75rem; border-bottom: 3px solid #1e3a5f; padding-bottom: 0.5rem; margin-bottom: 0.5rem; }' +
          'h2 { font-size: 1.15rem; color: #1e3a5f; margin: 1.5rem 0 0.75rem; padding-bottom: 0.35rem; border-bottom: 1px solid #ddd; }' +
          '.report-header { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 0.5rem; }' +
          '.report-score { font-size: 2.5rem; font-weight: 800; color: #1e3a5f; }' +
          '.report-section { break-inside: avoid; margin-bottom: 0.5rem; }' +
          '.badge, .pill { display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: .8125rem; font-weight: 600; }' +
          '.pill.good { background: #22c55e; color: #fff; }' +
          '.pill.warn { background: #f59e0b; color: #fff; }' +
          'table { border-collapse: collapse; width: 100%; }' +
          'td, th { padding: 4px 8px; border-bottom: 1px solid #eee; font-size: 0.85rem; }' +
          '.callout { border-left: 3px solid #ddd; padding: 0.5rem 0.75rem; margin: 0.5rem 0; background: #f8f9fa; }' +
          // Print: the page margin alone frames the report (the body padding doubled it), sections
          // follow on instead of each jumping to a new page, and a heading stays with its text.
          '@media print { body { padding: 0; max-width: none; } .no-print { display: none !important; } ' +
          '  .report-section { break-inside: auto; } h2 { break-after: avoid; } tr, .callout, img { break-inside: avoid; } ' +
          '  thead { display: table-header-group; } img { max-height: 400px; } }' +
          '@page { margin: 0.6in; size: letter; }' +
          // The COHO Analytics cover band: the logo top left with clear space, the kind of document at right.
          '.brand-band { display: flex; justify-content: space-between; align-items: center; padding: 0 0 14px; margin-bottom: 18px; border-bottom: 2px solid #8cc4e0; }' +
          '.brand-band img { width: 160px; height: auto; display: block; }' +
          '.brand-band span { font-size: .8125rem; font-weight: 700; color: #2e5a73; }' +
        '</style></head><body>' +
        '<div class="brand-band">' + (BRAND_LOGO ? '<img src="' + _esc(BRAND_LOGO) + '" alt="COHO Analytics">' : '<strong>COHO Analytics</strong>') +
          '<span>Market analysis report</span></div>' +
        '<div class="report-header">' +
          '<div><h1>PMA Site Analysis Report</h1>' + siteInfo + '</div>' +
          '<div style="text-align:right;">' +
            '<div class="report-score">' + _esc(scoreVal) + '</div>' +
            '<div style="font-size:0.85rem;color:#666;">PMA score' + (tierVal ? ' \u00b7 ' + _esc(tierVal) : '') + '</div>' +
          '</div>' +
        '</div>' +
        mapSection +
        body +
        '<div style="margin-top:2rem;padding-top:1rem;border-top:1px solid #ddd;font-size:.8125rem;color:#999;">' +
          'Generated ' + dateStr + ' by COHO Analytics &middot; PMA Screening Tool &middot; ' +
          'Data: Census ACS, HUD LIHTC, CDC EJI, EPA SLD, FEMA NFHL, OSM, CDPHE, CDHS' +
          (mapDataUrl ? '' : '<br><em>Map screenshot unavailable — enable pop-ups and ensure html2canvas is loaded.</em>') +
          '<br>This report is for early-stage site identification only and is not a substitute for a formal CHFA-required PMA.' +
        '</div>' +
        '<div class="no-print" style="margin-top:1rem;text-align:center;">' +
          '<button onclick="window.print()" style="padding:0.6rem 2rem;font-size:1rem;background:#1e3a5f;color:#fff;border:none;border-radius:6px;cursor:pointer;">Print / Save as PDF</button>' +
        '</div>' +
        '</body></html>';

      var win = window.open('', '_blank');
      if (win) {
        win.document.write(html);
        win.document.close();
      } else {
        alert('Pop-up blocked. Please allow pop-ups for this site to export the report.');
      }
    });
  }

  /* ── Expose ─────────────────────────────────────────────────────── */
  window.MARenderers = {
    renderExecutiveSummary:    renderExecutiveSummary,
    renderMarketDemand:        renderMarketDemand,
    renderAffordableSupply:    renderAffordableSupply,
    renderSubsidyOpportunities: renderSubsidyOpportunities,
    renderSiteFeasibility:     renderSiteFeasibility,
    renderNeighborhoodAccess:  renderNeighborhoodAccess,
    renderPolicyOverlays:      renderPolicyOverlays,
    renderOpportunities:       renderOpportunities,
    renderInfrastructure:      renderInfrastructure,
    showSectionLoading:        showSectionLoading,
    showSectionError:          showSectionError,
    exportReport:              exportReport
  };

}());
