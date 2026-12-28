/**
 * js/components/equity-forecast-panel.js
 * LIHTC equity pricing: the ARIMA forward curve AND the recent pace (an 8-quarter straight line), side by side
 * (paul, 27 Dec 2026: "I think we should have the forcast and trend line"). Each line carries its own score from a
 * rolling backtest on this same quarterly series, worked out here on every load (_score), so the label never goes
 * stale: the forecast made at each past quarter vs what pricing did four quarters later.
 * With ~19 quarters of history this extends the trend; the panel says so.
 * with 95% confidence interval on the Deal Calculator page.
 *
 * Uses js/forecasting.js (EconometricForecaster.forecastPricing) for
 * ARIMA(2,1,1) model. Historical data from data/market/lihtc-equity-pricing-history.json.
 *
 * Renders:
 *   - Historical sparkline (last 12 quarters)
 *   - 8-quarter forecast with 95% CI shaded band
 *   - Current vs forecast pricing comparison
 *   - Market stress context from live FRED data
 *
 * Mount: creates #dcEquityForecast after the Assumptions panel in deal-calculator.html
 */
(function (global) {
  'use strict';

  var _mountId = 'dcEquityForecast';
  var _history = null;
  var _forecast9 = null;
  var _forecast4 = null;

  /* ── Load historical data ───────────────────────────────────────── */

  function _loadHistory() {
    if (_history) return Promise.resolve(_history);
    var base = global.APP_BASE_PATH || '';
    var url = base + 'data/market/lihtc-equity-pricing-history.json';
    return fetch(url)
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (data) {
        _history = data.quarterly || [];
        return _history;
      })
      .catch(function (err) {
        console.warn('[equity-forecast] Failed to load pricing history:', err.message);
        if (global.CohoToast) global.CohoToast.show('Equity pricing history unavailable.', 'warn');
        return [];
      });
  }

  /* ── Run ARIMA forecast ─────────────────────────────────────────── */

  function _runForecast(history, creditType) {
    var EF = global.EconometricForecaster;
    if (!EF || typeof EF.forecastPricing !== 'function') return null;
    if (!history || history.length < 8) return null;

    var key = creditType === '4%' ? 'four' : 'nine';
    var data = history.map(function (d) { return { nine: d[key] || d.nine }; });
    try {
      return EF.forecastPricing(data, 8);
    } catch (e) {
      console.warn('[equity-forecast] ARIMA failed:', e.message);
      return null;
    }
  }

  /* ── Recent pace: 8-quarter straight line ───────────────────────── */

  var PACE_Q = 8;
  // The least-squares line through the last PACE_Q values, extended h quarters past the last one.
  function _pace(values, h) {
    var w = values.slice(-PACE_Q), m = w.length, sx = 0, sy = 0, sxx = 0, sxy = 0;
    if (m < 2) return null;
    w.forEach(function (v, i) { sx += i; sy += v; sxx += i * i; sxy += i * v; });
    var b = (m * sxy - sx * sy) / (m * sxx - sx * sx), a = (sy - b * sx) / m;
    return a + b * (m - 1 + h);
  }
  function _paceCurve(history, key, n) {
    var v = history.map(function (d) { return d[key]; }), out = [];
    for (var h = 1; h <= n; h++) out.push({ point: _pace(v, h) });
    return out;
  }
  // Rolling backtest, four quarters ahead: from each quarter with at least 8 behind it, both methods forecast, and
  // each is compared with what pricing was four quarters later. Mean miss and mean lean in cents.
  function _score(history, key) {
    var EF = global.EconometricForecaster, v = history.map(function (d) { return d[key]; });
    var f = [], p = [], lean = [];
    for (var t = 8; t <= v.length - 4; t++) {
      var prefix = v.slice(0, t), actual = v[t + 3], fc = null;
      try { fc = EF.forecastPricing(prefix.map(function (x) { return { nine: x }; }), 8)[3].point; } catch (e) { fc = null; }
      if (fc == null || !isFinite(fc)) continue;
      f.push(Math.abs(fc - actual)); lean.push(fc - actual); p.push(Math.abs(_pace(prefix, 4) - actual));
    }
    if (!f.length) return null;
    var mean = function (a) { return a.reduce(function (s, x) { return s + x; }, 0) / a.length * 100; };
    return { n: f.length, forecast: mean(f), pace: mean(p), lean: mean(lean), high: lean.filter(function (x) { return x > 0; }).length };
  }

  /* ── SVG sparkline with CI band ─────────────────────────────────── */

  function _buildChart(history, forecast, creditType, width, pace) {
    var key = creditType === '4%' ? 'four' : 'nine';
    var label = creditType === '4%' ? '4%' : '9%';

    // Last 12 quarters of history
    var hist = history.slice(-12);
    if (!hist.length || !forecast || !forecast.length) return '';

    // Combine for scaling
    var allValues = hist.map(function (d) { return d[key]; });
    var fcastPoints = forecast.map(function (f) { return f.point; });
    var fcastLower = forecast.map(function (f) { return f.lower; });
    var fcastUpper = forecast.map(function (f) { return f.upper; });
    var pacePoints = (pace || []).map(function (f) { return f.point; });
    var allVals = allValues.concat(fcastPoints, fcastLower, fcastUpper, pacePoints);

    var minVal = Math.min.apply(null, allVals) - 0.02;
    var maxVal = Math.max.apply(null, allVals) + 0.02;
    var range = maxVal - minVal || 0.10;

    var totalPts = hist.length + forecast.length;
    // Drawn at the width it is shown at, so one drawing unit is one pixel
    // and the 11-12 px labels stay readable. A fixed 520-wide drawing
    // shrank its labels to under 3 px in the phone column.
    var W = Math.max(180, Math.min(520, Math.round(width || 520)));
    var narrow = W < 420;
    var H = narrow ? 170 : 150;
    var padL = 46;
    var padR = 12;
    var padT = 14;
    var padB = 30;
    var chartW = W - padL - padR;
    var chartH = H - padT - padB;

    function x(i) { return padL + (i / (totalPts - 1)) * chartW; }
    function y(v) { return padT + chartH - ((v - minVal) / range) * chartH; }

    // CI band polygon (forecast region)
    var ciBandPts = '';
    for (var i = 0; i < forecast.length; i++) {
      ciBandPts += x(hist.length + i) + ',' + y(fcastUpper[i]) + ' ';
    }
    for (var j = forecast.length - 1; j >= 0; j--) {
      ciBandPts += x(hist.length + j) + ',' + y(fcastLower[j]) + ' ';
    }

    // Historical line
    var histLine = hist.map(function (d, i) {
      return (i === 0 ? 'M' : 'L') + x(i) + ',' + y(d[key]);
    }).join(' ');

    // Forecast line
    var fcastLine = 'M' + x(hist.length - 1) + ',' + y(hist[hist.length - 1][key]) + ' ';
    fcastLine += forecast.map(function (f, i) {
      return 'L' + x(hist.length + i) + ',' + y(f.point);
    }).join(' ');

    // Recent pace line: starts where the fitted line stands this quarter, not at the observed price, so it stays straight
    var pace0 = pace && pace.length ? _pace(history.map(function (d) { return d[key]; }), 0) : null;
    var paceLine = pace && pace.length && pace0 != null ? 'M' + x(hist.length - 1) + ',' + y(pace0) + ' ' + pace.map(function (f, i) {
      return 'L' + x(hist.length + i) + ',' + y(f.point);
    }).join(' ') : '';
    var lastPace = pace && pace.length ? pace[pace.length - 1] : null;

    // Divider line (now vs forecast)
    var divX = x(hist.length - 1);

    // Y-axis labels
    var yLabels = '';
    var steps = narrow ? 4 : 5;
    for (var s = 0; s <= steps; s++) {
      var val = minVal + (range * s / steps);
      yLabels += '<text x="' + (padL - 4) + '" y="' + (y(val) + 3) + '" ' +
        'font-size="11" fill="var(--muted)" text-anchor="end">$' + val.toFixed(2) + '</text>';
      yLabels += '<line x1="' + padL + '" y1="' + y(val) + '" x2="' + (W - padR) + '" y2="' + y(val) + '" ' +
        'stroke="var(--border)" stroke-width="0.5" stroke-dasharray="2,3"/>';
    }

    // X-axis labels (every 4th quarter)
    var xLabels = '';
    var allQuarters = hist.map(function (d) { return d.quarter; });
    for (var fi = 0; fi < forecast.length; fi++) {
      var lastQ = hist[hist.length - 1].quarter;
      var parts = lastQ.split('-');
      var yr = parseInt(parts[0]);
      var qn = parseInt(parts[1].replace('Q', ''));
      qn += fi + 1;
      while (qn > 4) { qn -= 4; yr++; }
      allQuarters.push(yr + '-Q' + qn);
    }
    for (var xi = 0; xi < allQuarters.length; xi += (narrow ? 6 : 3)) {
      var qLabel = allQuarters[xi].replace(/^\d{2}/, '');
      xLabels += '<text x="' + x(xi) + '" y="' + (H - 4) + '" ' +
        'font-size="11" fill="var(--muted)" text-anchor="middle">' + qLabel + '</text>';
    }

    // Final forecast value annotation
    var lastFcast = forecast[forecast.length - 1];
    var annotX = x(totalPts - 1);
    var annotY = y(lastFcast.point);

    return '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;max-height:200px;" aria-label="LIHTC ' + label + ' equity pricing forecast chart">' +
      // Grid
      yLabels + xLabels +
      // CI band
      '<polygon points="' + ciBandPts + '" fill="var(--accent)" opacity="0.12"/>' +
      // Divider
      '<line x1="' + divX + '" y1="' + padT + '" x2="' + divX + '" y2="' + (H - padB) + '" ' +
        'stroke="var(--muted)" stroke-width="1" stroke-dasharray="3,3" opacity="0.5"/>' +
      '<text x="' + (divX - 3) + '" y="' + (padT + 10) + '" font-size="11" fill="var(--muted)" text-anchor="end">Now</text>' +
      // Historical line
      '<path d="' + histLine + '" fill="none" stroke="var(--text)" stroke-width="1.5" stroke-linejoin="round"/>' +
      // Forecast line
      '<path d="' + fcastLine + '" fill="none" stroke="var(--accent)" stroke-width="1.5" stroke-dasharray="4,3" stroke-linejoin="round" data-line="forecast"/>' +
      // Recent pace line and its end value
      (paceLine ? '<path d="' + paceLine + '" fill="none" stroke="var(--good,#047857)" stroke-width="2" stroke-linejoin="round" data-line="pace"/>' +
        '<circle cx="' + annotX + '" cy="' + y(lastPace.point) + '" r="3" fill="var(--good,#047857)"/>' +
        '<text x="' + (annotX - 4) + '" y="' + (y(lastPace.point) + (lastPace.point < lastFcast.lower ? 14 : -6)) + '" font-size="12" fill="var(--good,#047857)" text-anchor="end" font-weight="700">$' + lastPace.point.toFixed(2) + '</text>' : '') +
      // Current dot
      '<circle cx="' + divX + '" cy="' + y(hist[hist.length - 1][key]) + '" r="3" fill="var(--text)"/>' +
      // Forecast end dot + label
      '<circle cx="' + annotX + '" cy="' + annotY + '" r="3" fill="var(--accent)"/>' +
      '<text x="' + (annotX - 4) + '" y="' + (annotY - 6) + '" font-size="12" fill="var(--accent)" text-anchor="end" font-weight="700">' +
        '$' + lastFcast.point.toFixed(2) +
      '</text>' +
      '<text x="' + (annotX - 4) + '" y="' + (annotY + 12) + '" font-size="11" fill="var(--muted)" text-anchor="end">' +
        '[$' + lastFcast.lower.toFixed(2) + '–$' + lastFcast.upper.toFixed(2) + ']' +
      '</text>' +
    '</svg>';
  }

  /* ── Market stress context from FRED ────────────────────────────── */

  function _getMarketContext() {
    var LMR = global.LiveMarketRates;
    if (!LMR || typeof LMR.getRates !== 'function') return null;
    var rates = LMR.getRates();
    if (!rates || !rates.mortgageRate) return null;

    var signals = [];
    // No credit-spread signal: the Baa spread shows no stable relationship
    // with Novogradac pricing (article-pricing.html#tceDrivers), and the
    // cents-per-credit range this line used to show had no source.
    if (rates.yieldCurveInverted) {
      signals.push({ type: 'warn', text: 'Inverted yield curve signals potential recession — investor demand may soften.' });
    }
    if (rates.mortgageRate >= 7.5) {
      signals.push({ type: 'info', text: 'High rate environment reduces LIHTC project IRRs — equity pricing typically compresses.' });
    } else if (rates.mortgageRate < 5.0) {
      signals.push({ type: 'info', text: 'Low rate environment generally supports stronger equity pricing.' });
    }
    return signals.length > 0 ? signals : null;
  }

  /* ── Render ─────────────────────────────────────────────────────── */

  function render() {
    _loadHistory().then(function (history) {
      if (!history || history.length < 8) return;

      var EF = global.EconometricForecaster;
      if (!EF) return;

      // Run forecasts for both credit types
      _forecast9 = _runForecast(history, '9%');
      _forecast4 = _runForecast(history, '4%');

      if (!_forecast9 && !_forecast4) return;

      _renderInner(history);
    });
  }

  function _renderInner(history) {
    // Determine current credit type selection
    var rate4 = document.getElementById('dc-rate-4');
    var is4Pct = rate4 && rate4.checked;
    var creditType = is4Pct ? '4%' : '9%';
    var forecast = is4Pct ? _forecast4 : _forecast9;
    var key = is4Pct ? 'four' : 'nine';
    var pace = _paceCurve(history, key, forecast ? forecast.length : 8);
    var score = _score(history, key);

    if (!forecast) return;

    // Find or create mount after Assumptions panel
    var mount = document.getElementById(_mountId);
    if (!mount) {
      // Insert after the Sources & Uses fieldset's parent div
      var suTable = document.getElementById('dc-su-table');
      var sfBreakdown = document.getElementById('dcSoftFundingBreakdown');
      var insertAfter = sfBreakdown || (suTable ? suTable.parentElement : null);
      if (!insertAfter) return;

      mount = document.createElement('div');
      mount.id = _mountId;
      mount.style.cssText = 'margin-top:16px;padding:14px;border:1px solid var(--border);border-radius:var(--radius);background:var(--card,#fff);';
      insertAfter.parentNode.insertBefore(mount, insertAfter.nextSibling);
    }

    // Current pricing
    var lastHist = history[history.length - 1];
    var current = lastHist[key];
    var lastFcast = forecast[forecast.length - 1];

    // Direction of each line over the eight quarters
    var lastPace = pace[pace.length - 1];
    function dir(to) {
      var d = to - current;
      return d > 0.005 ? '▲ up' : d < -0.005 ? '▼ down' : '● flat';
    }

    // Build chart
    var chartMount = document.getElementById(_mountId);
    var chartSvg = _buildChart(history, forecast, creditType, chartMount ? chartMount.clientWidth - 38 : 520, pace);
    var c = function (v) { return (Math.round(v * 10) / 10).toFixed(1); };
    var scoreLine = score ? 'Tested on this series (' + score.n + ' past quarters, four quarters ahead): the recent pace missed by ' + c(score.pace) +
      ' cents on average, the forecast by ' + c(score.forecast) + ' cents' + (score.high === score.n ? ', too high every time' : score.lean > 0 ? ', mostly too high' : '') +
      '. ' + (score.pace < score.forecast ? 'The recent pace has tested better.' : 'The forecast has tested better.') : '';

    // Market context
    var marketCtx = _getMarketContext();
    var ctxHtml = '';
    if (marketCtx) {
      ctxHtml = '<div style="margin-top:8px;">';
      for (var i = 0; i < marketCtx.length; i++) {
        var s = marketCtx[i];
        var bg = s.type === 'warn' ? 'var(--warn-dim,#fef3c7)' : 'var(--info-dim,#dbeafe)';
        var clr = s.type === 'warn' ? 'var(--warn,#d97706)' : 'var(--info,#2563eb)';
        ctxHtml += '<div style="padding:4px 10px;background:' + bg + ';border-radius:3px;font-size:.8125rem;color:' + clr + ';margin-bottom:4px;">' + s.text + '</div>';
      }
      ctxHtml += '</div>';
    }

    // Summary stats
    var q2Fcast = forecast.length >= 2 ? forecast[1] : forecast[0];
    var q4Fcast = forecast.length >= 4 ? forecast[3] : forecast[forecast.length - 1];

    mount.innerHTML =
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">' +
        '<div>' +
          '<strong style="font-size:.88rem;">Tax credit price: forecast and recent pace</strong>' +
          '<span style="font-size:.8125rem;color:var(--muted);margin-left:8px;">' + creditType + ' credits · national, ' + history.length + ' quarters</span>' +
        '</div>' +
        '<span style="font-size:.82rem;font-weight:700;"><span style="color:var(--good,#047857);">Recent pace ' + dir(lastPace.point) + '</span> · <span style="color:var(--accent);">Forecast ' + dir(lastFcast.point) + '</span></span>' +
      '</div>' +
      (scoreLine ? '<p data-score style="font-size:.8125rem;margin:0 0 8px;line-height:1.4;"><strong>' + scoreLine + '</strong></p>' : '') +

      // Chart
      '<div style="background:var(--bg2);border-radius:6px;padding:8px 4px 0;">' + chartSvg + '</div>' +
      '<p style="font-size:.8125rem;color:var(--muted);margin:6px 0 0;"><span style="color:var(--good,#047857);font-weight:700;">━ Recent pace</span>: the straight line through the last ' + PACE_Q + ' quarters, extended. ' +
        '<span style="color:var(--accent);font-weight:700;">┅ Forecast</span>: ARIMA(2,1,1), shaded band 95%.</p>' +

      // Stats row
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(120px, 100%),1fr));gap:8px;margin-top:10px;">' +
        '<div style="text-align:center;padding:6px;border-radius:4px;background:var(--bg2);">' +
          '<div style="font-size:.8125rem;color:var(--muted);">Current</div>' +
          '<div style="font-size:1rem;font-weight:800;">$' + current.toFixed(2) + '</div>' +
          '<div style="font-size:.8125rem;color:var(--muted);">' + lastHist.quarter + '</div>' +
        '</div>' +
        '<div style="text-align:center;padding:6px;border-radius:4px;background:var(--bg2);">' +
          '<div style="font-size:.8125rem;color:var(--muted);">+2 Qtrs</div>' +
          '<div style="font-size:1rem;font-weight:800;color:var(--good,#047857);">Pace $' + pace[Math.min(1, pace.length - 1)].point.toFixed(2) + '</div>' +
          '<div style="font-size:.9rem;font-weight:700;color:var(--accent);">Forecast $' + q2Fcast.point.toFixed(2) + '</div>' +
          '<div style="font-size:.8125rem;color:var(--muted);">[$' + q2Fcast.lower.toFixed(2) + '–$' + q2Fcast.upper.toFixed(2) + ']</div>' +
        '</div>' +
        '<div style="text-align:center;padding:6px;border-radius:4px;background:var(--bg2);">' +
          '<div style="font-size:.8125rem;color:var(--muted);">+4 Qtrs</div>' +
          '<div style="font-size:1rem;font-weight:800;color:var(--good,#047857);">Pace $' + pace[Math.min(3, pace.length - 1)].point.toFixed(2) + '</div>' +
          '<div style="font-size:.9rem;font-weight:700;color:var(--accent);">Forecast $' + q4Fcast.point.toFixed(2) + '</div>' +
          '<div style="font-size:.8125rem;color:var(--muted);">[$' + q4Fcast.lower.toFixed(2) + '–$' + q4Fcast.upper.toFixed(2) + ']</div>' +
        '</div>' +
        '<div style="text-align:center;padding:6px;border-radius:4px;background:var(--bg2);">' +
          '<div style="font-size:.8125rem;color:var(--muted);">+8 Qtrs</div>' +
          '<div style="font-size:1rem;font-weight:800;color:var(--good,#047857);">Pace $' + pace[pace.length - 1].point.toFixed(2) + '</div>' +
          '<div style="font-size:.9rem;font-weight:700;color:var(--accent);">Forecast $' + lastFcast.point.toFixed(2) + '</div>' +
          '<div style="font-size:.8125rem;color:var(--muted);">[$' + lastFcast.lower.toFixed(2) + '–$' + lastFcast.upper.toFixed(2) + ']</div>' +
        '</div>' +
      '</div>' +

      // Market context
      ctxHtml +

      // Disclaimer
      '<p style="font-size:.8125rem;color:var(--muted);margin:8px 0 0;line-height:1.4;">' +
        'Both lines use only ' + _history.length + ' quarters of national pricing (Novogradac), so neither can see a turn coming; a straight line misses one, and this history holds only one. ' +
        'No interest-rate series predicted pricing over this period: see <a href="article-pricing.html#tceDrivers">what moves LIHTC pricing</a>. ' +
        'Actual pricing depends on investor appetite, CRA demand, credit supply, legislative changes, and macro conditions. ' +
        'Not investment advice — consult your syndicator or financial advisor.' +
      '</p>';
  }

  /* ── Init ────────────────────────────────────────────────────────── */

  function init() {
    render();

    // Re-render when credit type changes
    document.addEventListener('soft-funding:refresh', function () {
      if (_history) _renderInner(_history);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(init, 900); });
  } else {
    setTimeout(init, 900);
  }

  global.EquityForecastPanel = { render: render, _pace: _pace, _score: _score, _paceCurve: _paceCurve };

})(typeof window !== 'undefined' ? window : this);
