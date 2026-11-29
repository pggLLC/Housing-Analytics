'use strict';
// A place the Census survey sampled no residents in reads that in words, never "(pop. 0)"
// or "a small ... with 0 residents". Ten Colorado places come out at 0 in the 2020-2024 survey (Wolcott, Carbonate,
// Conejos, Fulford, Hartsel, Leyner, Lynn, McCoy, Norrie, Vernon): real data, as the 2020 census
// counted a few dozen people or fewer in each (QA/QC, 29 Nov 2026).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { JSDOM } = require('jsdom');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const RANKING = JSON.parse(read('data/hna/ranking-index.json'));
const doc = new JSDOM('').window.document;
const text = (html) => { const t = doc.createElement('template'); t.innerHTML = String(html || ''); return t.content.textContent; };

(async () => {
  // A burden lead, as the page's place CHAS gives Wolcott (62% of renters at or under 30% AMI), so the headline is built.
  const PlaceChas = { lookup: () => ({ summary: { renter_cb30_share: 0.4 }, renter_hh_by_ami: { lte30: { total: 21, cost_burdened_30pct: 13, pct_cost_burdened_30: 0.619 } } }) };
  const w = { fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve(RANKING) }), console, PlaceChas };
  w.window = w;
  vm.createContext(w);
  vm.runInContext(read('js/hna/hna-narratives.js'), w);
  await w.HNANarratives._internals.loadRanking();

  let zero = 0; let worded = 0;
  for (const row of RANKING.rankings) {
    const f = path.join(ROOT, 'data/hna/summary', row.geoid + '.json');
    if (!fs.existsSync(f)) continue;
    const profile = JSON.parse(fs.readFileSync(f, 'utf8')).acsProfile;
    if (!profile || Number(profile.DP05_0001E) !== 0) continue;
    zero += 1;
    const t = text(w.HNANarratives.buildExecutiveSummary(Object.assign({}, profile, { _geoid: row.geoid, _geoType: row.type }), row.name));
    assert(!/pop\. 0\b|\bwith 0 residents\b/.test(t), `${row.geoid} ${row.name}: summary says "0 residents": ${t.slice(0, 160)}`);
    assert(!/is a small /.test(t), `${row.geoid} ${row.name}: a place with no residents sampled is called small: ${t.slice(0, 160)}`);
    if (/sampled no residents/.test(t)) worded += 1;
  }
  assert(zero >= 1, 'the data has places the survey sampled no residents in (the check has something to check)');
  assert.equal(worded, zero, `every headline says in words that no residents were sampled (${worded} of ${zero})`);
  console.log(`  ok  ${zero} places with 0 residents sampled: each headline says so in words, none says "0 residents" or "small"`);
})().catch((e) => { console.error(e.message || e); process.exit(1); });
