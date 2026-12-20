// Land value tool: the asking price check (js/components/land-value-tool.js evaluateAsk).
// Run: node test/land-value-ask.test.js. Invented figures only.
'use strict';
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'js/components/land-value-tool.js'), 'utf8');
const win = {};
new Function('window', 'document', src)(win, { addEventListener() {}, getElementById() { return null; }, readyState: 'complete' });
const T = win.LandValueTool;
let n = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL: ' + m); process.exit(1); } n++; };

const res = T.computeResidual({ tdc: 20000000, equityAndDebt: 18000000, softSources: 2500000, deferredFee: 500000, offSiteCosts: 200000 });
ok(res.adjustedResidual === 800000, 'residual is sources less cost less off-site work');
// A blank homes or acres box gives no per-home or per-acre figure, and sales give no site value without acres (paul 20 Dec: was 1 acre).
ok(res.perUnit === null && res.perAcre === null, 'no homes or acres entered, no per-home or per-acre figure');
const r2 = T.computeResidual({ tdc: 20000000, equityAndDebt: 18000000, softSources: 2500000, deferredFee: 500000, offSiteCosts: 200000, totalUnits: 40, siteAcres: 2 });
ok(r2.perUnit === 20000 && r2.perAcre === 400000, 'with homes and acres, per home and per acre');
const sales = [{ pricePerAcre: 300000 }, { pricePerAcre: 400000 }, { pricePerAcre: 500000 }];
const noAcres = T.analyzeComps(sales, '');
ok(noAcres.medianPerAcre === 400000 && noAcres.estimatedValue === null && noAcres.rangeValue.low === null, 'sales with no site acres: a price an acre, no site value');
ok(T.analyzeComps(sales, 2).estimatedValue === 800000, 'sales times the site acres');
const nb = T.computeNegotiationBand(noAcres, res, 50);
ok(nb.market === null && nb.seller === null && nb.publicPartner === null && nb.valueUnknown === true, 'band with no site value keeps it unknown (null), never 0 or NaN');
ok(T.computeNegotiationBand(T.analyzeComps(sales, 2), res, 50).market === 800000 && !T.computeNegotiationBand(T.analyzeComps(sales, 2), res, 50).valueUnknown, 'with acres the band has the site value');
ok(T.evaluateAsk(0, res, 0, 40) === null && T.evaluateAsk('', res, 0, 40) === null, 'no price entered, no check');
const fits = T.evaluateAsk(600000, res, 0, 40);
ok(fits.verdict === 'fits' && fits.room === 200000 && fits.perUnit === 5000, 'a price under the most the deal can pay fits, with the room per home');
const short = T.evaluateAsk(1200000, res, 0, 40);
ok(short.verdict === 'short' && short.room === -400000 && Math.abs(short.covered - 2 / 3) < 1e-9, 'a price over it is short by the difference');
const disc = T.evaluateAsk(1200000, res, 50, 40);
ok(disc.net === 600000 && disc.verdict === 'fits', 'a public discount comes off the price first');
ok(T.evaluateAsk(1200000, res, 100, 40).verdict === 'free', 'donated land is free');
const none = T.evaluateAsk(500000, T.computeResidual({ tdc: 20000000, equityAndDebt: 15000000 }), 0, 0);
ok(none.verdict === 'none' && none.max === 0 && none.perUnit === null, 'a deal with no room for land shows the whole price as a gap');
const unk = T.evaluateAsk(600000, null, 0, 40);
ok(unk.verdict === 'unknown' && unk.max === null && unk.room === null && /total development cost/.test(unk.reason), 'with no cost or sources the check is unknown, never a fit');
ok(T.evaluateAsk(600000, null, 100, 40).verdict === 'free', 'donated land is free even before the deal is entered');
console.log('land-value-ask: ' + n + ' checks passed');
