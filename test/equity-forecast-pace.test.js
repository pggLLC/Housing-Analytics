// The Deal Calculator's tax credit price panel shows the ARIMA forecast AND the recent pace (an 8-quarter straight
// line), each with its score from a rolling backtest on the same quarterly series (paul, 27 Dec 2026). Checks the
// pace arithmetic, that the score is the backtest it claims, and that the panel draws both lines with the score.
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.resolve(__dirname, '..');
const hist = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/market/lihtc-equity-pricing-history.json'), 'utf8')).quarterly;
const { EconometricForecaster } = require(path.join(ROOT, 'js/forecasting.js'));
const mount = { id: 'dcEquityForecast', innerHTML: '', clientWidth: 560 };
const anchor = { parentNode: { insertBefore() {} }, nextSibling: null };
const win = { EconometricForecaster: new EconometricForecaster(), fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({ quarterly: hist }) }) };
win.window = win;
const doc = { readyState: 'complete', addEventListener() {}, createElement: () => mount,
  getElementById: id => id === 'dcEquityForecast' ? mount : id === 'dc-su-table' ? { parentElement: anchor } : id === 'dc-rate-4' ? { checked: false } : null };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js/components/equity-forecast-panel.js'), 'utf8'),
  Object.assign(win, { document: doc, setTimeout: () => 0, console, Math, Promise, isFinite }));
const P = win.EquityForecastPanel;
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

const line = [0.9, 0.89, 0.88, 0.87, 0.86, 0.85, 0.84, 0.83];
ok(Math.abs(P._pace(line, 4) - 0.79) < 1e-9, 'a straight line extends straight: ' + P._pace(line, 4));
ok(Math.abs(P._pace([0.5, 0.5].concat(line), 1) - 0.82) < 1e-9, 'only the last 8 quarters count');

const indep = {};
for (const key of ['nine', 'four']) {
  const s = P._score(hist, key), v = hist.map(d => d[key]);
  let f = 0, p = 0, k = 0, high = 0;
  for (let t = 8; t <= v.length - 4; t++) {
    const pre = v.slice(0, t), a = v[t + 3];
    const fc = win.EconometricForecaster.forecastPricing(pre.map(x => ({ nine: x })), 8)[3].point;
    f += Math.abs(fc - a); if (fc > a) high++;
    p += Math.abs(P._pace(pre, 4) - a); k++;
  }
  indep[key] = { n: k, forecast: f / k * 100, pace: p / k * 100, high };
  ok(s && s.n === k && Math.abs(s.forecast - f / k * 100) < 1e-9 && Math.abs(s.pace - p / k * 100) < 1e-9, key + ' score is the backtest: ' + JSON.stringify(s));
}

P.render();
setTimeout(() => {
  const h = mount.innerHTML;
  ok(/data-line="pace"/.test(h) && /data-line="forecast"/.test(h), 'both lines drawn');
  // The panel shows the 9% series (the 4% box is unticked); its words must match the backtest computed above.
  const b = indep.nine, c1 = x => (Math.round(x * 10) / 10).toFixed(1);
  const m = h.match(/Tested on this series \((\d+) past quarters, four quarters ahead\): the recent pace missed by (\d+\.\d) cents on average, the forecast by (\d+\.\d) cents([^.]*)\. (The recent pace|The forecast) has tested better\./);
  ok(m && Number(m[1]) === b.n && m[2] === c1(b.pace) && m[3] === c1(b.forecast), 'the score line shows the backtest misses: ' + (m && m.slice(1, 4)) + ' vs ' + JSON.stringify(b));
  ok(m && m[5] === (b.pace < b.forecast ? 'The recent pace' : 'The forecast'), 'the method it calls better is the one that missed less');
  ok(m && (b.high === b.n) === /too high every time/.test(m[4]), 'says "too high every time" only when every forecast was too high');
  ok(/Pace \$0\.\d\d/.test(h) && /Forecast \$0\.\d\d/.test(h), 'each horizon shows both');
  const d = (h.match(/<path[^>]*data-line="pace"[^>]*>/) || [''])[0].match(/ d="([^"]+)"/) || (h.match(/<path[^>]*d="([^"]+)"[^>]*data-line="pace"/) || []);
  const pts = String(d[1] || '').match(/-?\d+(\.\d+)?,-?\d+(\.\d+)?/g).map(q => q.split(',').map(Number));
  const sl = (a, b) => (b[1] - a[1]) / (b[0] - a[0]);
  ok(pts.length > 2 && pts.slice(2).every((q, i) => Math.abs(sl(pts[i], pts[i + 1]) - sl(pts[i + 1], q)) < 1e-6), 'pace line is straight from its first point');
  ok(!/it is not a forecast/.test(h) && !/Trend Extension/.test(h), 'old wording gone');
  console.log('equity forecast + pace: PASS (' + n + ' checks)');
}, 50);
