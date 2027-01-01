# `js/components/equity-forecast-panel.js`

js/components/equity-forecast-panel.js
LIHTC equity pricing: the ARIMA forward curve AND the recent pace (an 8-quarter straight line), side by side
(paul, 27 Dec 2026: "I think we should have the forcast and trend line"). Each line carries its own score from a
rolling backtest on this same quarterly series, worked out here on every load (_score), so the label never goes
stale: the forecast made at each past quarter vs what pricing did four quarters later.
With ~19 quarters of history this extends the trend; the panel says so.
with 95% confidence interval on the Deal Calculator page.

Uses js/forecasting.js (EconometricForecaster.forecastPricing) for
ARIMA(2,1,1) model. Historical data from data/market/lihtc-equity-pricing-history.json.

Renders:
  - Historical sparkline (last 12 quarters)
  - 8-quarter forecast with 95% CI shaded band
  - Current vs forecast pricing comparison
  - Market stress context from live FRED data

Mount: creates #dcEquityForecast after the Assumptions panel in deal-calculator.html

_No documented symbols — module has a file-header comment only._
