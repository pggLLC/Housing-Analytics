'use strict';
/**
 * Three HNA statements compare like with like (site deep dive, 2026-10-19).
 *
 *  - Renter burden: the narrative compared the ranking index's ACS share
 *    (Mesa County 51.8%) with the CHAS state row (47.5% in 2019-2023). The ACS state
 *    figure is 52.9%. Each local share is now set against the state figure
 *    from its own source, and says which source.
 *  - Town vs county: 362 places carry the county's vacancy (renter base under
 *    500), and the digest labelled it 'place', so the table showed Rio Blanco
 *    County's 1.9% as Rangely's own against Rangely's 5.5%.
 *  - "Pre-date 1960" summed DP04_0023E, which is 1960-1969.
 *
 * Run: node test/hna-like-for-like-comparisons.test.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { JSDOM } = require('jsdom');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(read(p));
const RANKING = json('data/hna/ranking-index.json');
const ROWS = RANKING.rankings;

// The narrative's statewide CHAS anchors must be the current state summary (a vintage
// refresh once relabelled 47.2% / 23.4% as 2019-2023 while the data said 47.5% / 23.6%).
{
  const st = json('data/hna/chas_affordability_gap.json').state.summary;
  const src = read('js/hna/hna-narratives.js');
  const cb30 = Number(/CO_RENTER_CB30_CHAS\s*=\s*([\d.]+)/.exec(src)[1]);
  const cb50 = Number(/CO_RENTER_CB50\s*=\s*([\d.]+)/.exec(src)[1]);
  assert.equal(cb30, Math.round(st.pct_renter_cb30 * 1000) / 10, 'narrative CHAS renter 30%+ anchor matches the state summary');
  assert.equal(cb50, Math.round(st.pct_renter_cb50 * 1000) / 10, 'narrative CHAS renter 50%+ anchor matches the state summary');
}
const BY_ID = Object.fromEntries(ROWS.map((r) => [r.geoid, r]));
const TEXT_DOC = new JSDOM('').window.document;
const text = (html) => {
  const t = TEXT_DOC.createElement('template');
  t.innerHTML = String(html || '');
  return t.content.textContent;
};

let failures = 0;
async function test(name, fn) {
  try { await fn(); console.log('  ok  ' + name); } catch (e) { failures += 1; console.log('  FAIL ' + name + '\n       ' + e.message); }
}

function summaryFor(geoid) {
  const p = path.join(ROOT, 'data/hna/summary', geoid + '.json');
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')).acsProfile : null;
}

function narrativesContext() {
  const w = {
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve(RANKING) }),
    console,
  };
  w.window = w;
  vm.createContext(w);
  vm.runInContext(read('js/hna/hna-narratives.js'), w);
  return w;
}

function takeaways() {
  const w = { console, setTimeout, clearTimeout, document: { readyState: 'loading', querySelectorAll: () => [], querySelector: () => null, addEventListener() {} }, addEventListener() {} };
  w.window = w;
  vm.createContext(w);
  vm.runInContext(read('js/hna/hna-section-takeaways.js'), w);
  return w.HnaSectionTakeaways.takeaways;
}

(async () => {
  await test('an ACS renter-burden share is compared with the ACS state figure, and says so', async () => {
    const w = narrativesContext();
    await w.HNANarratives._internals.loadRanking();
    let checked = 0;
    for (const row of ROWS) {
      const pcb = row.metrics && row.metrics.pct_cost_burdened;
      const profile = summaryFor(row.geoid);
      if (typeof pcb !== 'number' || !profile) continue;
      const html = w.HNANarratives.buildExecutiveSummary(Object.assign({}, profile, { _geoid: row.geoid, _geoType: row.type }), row.name);
      const t = text(html);
      const m = t.match(/Of (?:the [\d,]+ )?renter households whose rent share can be worked out(?: \(out of [\d,]+\))?, ([\d.]+)% spend 30% or more[^(]*?the Colorado average of ([\d.]+)% on the same basis \(both ([^)]+)\)/);
      assert(!/Of all renter households, [\d.]+% spend 30% or more of their income on rent/.test(t), `${row.geoid}: the ACS share still says "Of all renter households"`);
      if (!m) continue;
      assert.equal(Number(m[1]), pcb, `${row.geoid}: overall share is not the ranking index's ACS figure`);
      // The state figure from the same ACS period as the local share.
      const want = profile._acsSeries === 'acs1'
        ? { co: '51.7', label: new RegExp('ACS 1-year ' + profile._acsYear) }
        : { co: '52.9', label: /ACS 5-year 2020.2024/ };
      assert.equal(m[2], want.co, `${row.geoid} (${profile._acsSeries} ${profile._acsYear}): compared with ${m[2]}%, not the ${want.co}% state figure for the same period`);
      assert(want.label.test(m[3]), `${row.geoid}: comparison does not name its ACS period: ${m[3]}`);
      assert(!/U\.S\. average/.test(t), `${row.geoid}: still compares with the U.S.`);
      checked += 1;
    }
    assert(checked > 300, `only ${checked} geographies checked`);
    // Evening practitioner QA, 3 Nov 2026: 2025 1-year shares were set against
    // the 2020-2024 state figure. Since the 4 Nov 2026 5-year rule every one of
    // these is the 2020-2024 5-year, read against the 5-year state figure
    // (52.9%) with the 4-point rule:
    const expected = [
      ['08077', 'Mesa County', 'county', 'lower than'],      // 48.8%
      ['08005', 'Arapahoe County', 'county', 'in line with'], // 56.4%
      ['0812415', 'Castle Rock', 'place', 'higher than'],     // 62.5%
      ['0812815', 'Centennial', 'place', 'lower than'],       // 47.1%
      ['0828745', 'Fruita', 'place', 'lower than'],           // 43.6%
    ];
    for (const [g, name, type, word] of expected) {
      const t = text(w.HNANarratives.buildExecutiveSummary(Object.assign({}, summaryFor(g), { _geoid: g, _geoType: type }), name));
      assert(new RegExp('renter households whose rent share can be worked out(?: \\(out of [\\d,]+\\))?, [\\d.]+% spend 30% or more of their income on rent, ' + word + ' the Colorado average').test(t), `${name}: expected "${word}": ${t.match(/renter households whose rent share[^.]*\.\d[^.]*/)}`);
    }
    // A period with no state figure on file is stated, not compared.
    const odd = text(w.HNANarratives.buildExecutiveSummary(Object.assign({}, summaryFor('08077'), { _geoid: '08077', _geoType: 'county', _acsSeries: 'acs1', _acsYear: 2019 }), 'Mesa County'));
    assert(/\(ACS 1-year 2019\)/.test(odd) && /No Colorado renter figure for ACS 1-year 2019 is on file/.test(odd) && !/Colorado average of/.test(odd), odd);
  });

  // Codex CX-55 and audit CP-J02 (paul 17 Dec 2026): with the utilities and tenure file loaded, Salida names the base
  // of its renter share (941 of 1,030) and sets the rent against renter income, about level inside the margin.
  await test('Salida: the renter share names its base and the rent is set against renter income', async () => {
    const TEN = json('data/hna/tenure-income.json');
    const w = new JSDOM('', { runScripts: 'outside-only', url: 'https://cohoanalytics.com/housing-needs-assessment.html' }).window;
    w.fetch = (u) => Promise.resolve({ ok: true, json: () => Promise.resolve(/tenure-income/.test(u) ? TEN : RANKING) });
    for (const f of ['js/utils/format-money.js', 'js/hna/ownership-finance.js', 'js/hna/hna-ownership-need.js', 'js/hna/hna-utils.js', 'js/hna/hna-narratives.js']) w.eval(read(f));
    await w.HNANarratives._internals.loadRanking();
    await w.HNANarratives._internals.loadTenure();
    const t = text(w.HNANarratives.buildExecutiveSummary(Object.assign({}, summaryFor('0867280'), { _geoid: '0867280', _geoType: 'place' }), 'Salida'));
    assert(/Of the 941 renter households whose rent share can be worked out \(out of 1,030\), 58\.0% spend 30% or more of their income on rent, higher than the Colorado average of 52\.9% on the same basis \(both ACS 5-year 2020.2024\)\./.test(t), t);
    assert(!/Of all renter households/.test(t), 'Salida still says "Of all renter households"');
    assert(/The median renter household is about level with the median rent\./.test(t), 'headline: ' + t.slice(0, 400));
    assert(/The median renter household earns \$49,688, give or take \$12,721 \(ACS 5-year 2020.2024, B25119\), so renters are about level with the median rent\./.test(t), t);
    assert(!/can afford the median rent/.test(t) && !/\$70,045[^.]*rent/.test(t), 'rent still paired with all-household income');
    assert(/more than the \$70,045 median income of all households here, owners included \(ACS 5-year 2020.2024\)\./.test(t), 'the home line names whose median it is: ' + t);
    assert(/The median renter household is about level with the median rent\. The median home is out of reach of a median-income household\./.test(t), 'two-sentence headline');
    // No renter median published: no rent comparison, and it says so.
    const none = Object.keys(TEN.geos).find((g) => !(TEN.geos[g].renter > 0) && summaryFor(g) && summaryFor(g).DP04_0134E > 0);
    if (none) {
      const tn = text(w.HNANarratives.buildExecutiveSummary(Object.assign({}, summaryFor(none), { _geoid: none, _geoType: 'place' }), 'X'));
      assert(/Census does not publish a median renter household income here/.test(tn) && !/median rent\./.test(tn.split('Census does not publish')[0].replace(/Median gross rent[^.]*\./, '')), none + ': ' + tn.slice(0, 300));
    }
  });

  await test('the rent-burden takeaway uses the same overall share and names each source', () => {
    const fn = takeaways()['Rent burden distribution'];
    const line = text(fn({ renterCb30: 51.8, renterCb30FromAcs: true, renterCb50: 22, profile: { _acsSeries: 'acs5', _acsYear: 2024 } }));
    assert(/51\.8% of renters are cost-burdened \(ACS 2020.2024\)/.test(line), line);
    const oneYear = text(fn({ renterCb30: 56.7, renterCb30FromAcs: true, renterCb50: 22, profile: { _acsSeries: 'acs1', _acsYear: 2025 } }));
    assert(/56\.7% of renters are cost-burdened \(ACS 1-year 2025\)/.test(oneYear), oneYear);
    assert(/22\.0% pay half their income or more \(HUD CHAS 2019.2023\)/.test(line), line);
    const chas = text(fn({ renterCb30: 39.4, renterCb50: 30.3 }));
    assert(/39\.4% of renters are cost-burdened \(HUD CHAS 2019.2023\)/.test(chas), chas);
  });

  await test('"built before 1960" leaves out the 1960s', () => {
    const fn = takeaways()['Age of Housing Stock'];
    // 100 units, 40 of them in the 1960s and 10 before 1960.
    const profile = { DP04_0017E: 0, DP04_0018E: 10, DP04_0019E: 10, DP04_0020E: 10, DP04_0021E: 10, DP04_0022E: 10,
      DP04_0023E: 40, DP04_0024E: 5, DP04_0025E: 3, DP04_0026E: 2 };
    const line = text(fn({ profile }));
    assert(/10\.0% of units were built before 1960/.test(line), line);
  });

  await test('a town carrying its county\'s vacancy is labelled county, and the town table leaves it out', () => {
    const C = require(path.join(ROOT, 'js/hna/county-comparison.js'));
    const dir = path.join(ROOT, 'data/hna/jurisdiction-metrics-digest');
    let substituted = 0;
    for (const row of ROWS) {
      if (row.type === 'county') continue;
      const f = path.join(dir, row.geoid + '.json');
      if (!fs.existsSync(f)) continue;
      const d = JSON.parse(fs.readFileSync(f, 'utf8'));
      const v = d.metrics && d.metrics.vacancy_rate_pct;
      if (!v) continue;
      const county = row.metrics.vacancy_adjustment_method === 'county_active_market_small_renter_base';
      assert.equal(v.geography_level, county ? 'county_context' : 'place', `${row.geoid}: vacancy labelled ${v.geography_level}`);
      if (!county) continue;
      substituted += 1;
      const cf = path.join(dir, row.containingCounty + '.json');
      if (!fs.existsSync(cf)) continue;
      const out = C.compare(d, JSON.parse(fs.readFileSync(cf, 'utf8')));
      assert(!out.rows.some((r) => r.key === 'vacancy_rate_pct'), `${row.geoid}: county vacancy shown as the town's`);
    }
    assert(substituted >= 1, 'no place carries the county vacancy, so the check is empty');
    assert.equal(BY_ID['0862880'].metrics.vacancy_adjustment_method, 'county_active_market_small_renter_base');
  });

  await test('a burden share the ranking index rejected is reported as rejected to every renderer', async () => {
    const w = narrativesContext();
    Object.assign(w, { URLSearchParams, URL, location: { search: '', href: 'http://localhost/' } });
    vm.runInContext(read('js/hna/hna-utils.js'), w);
    const U = w.HNAUtils;
    assert.equal(typeof U.acsBurdenRejected, 'function', 'HNAUtils.acsBurdenRejected missing');
    const rejected = ROWS.filter((r) => r.metrics && r.metrics.pct_cost_burdened === null);
    assert(rejected.length >= 1, 'no rejected share, so the check is empty');
    assert.equal(await U.acsBurdenRejected('0852570'), true, 'Mount Crested Butte not reported as rejected'); // was Rangely until CHAS 2019-2023 (10 Dec 2026)
    assert.equal(await U.acsBurdenRejected('08077'), false, 'Mesa County reported as rejected');
    for (const r of rejected) assert.equal(await U.acsBurdenRejected(r.geoid), true, r.geoid);
  });

  if (failures) { console.log(failures + ' failed'); process.exit(1); }
  console.log('all passed');
})();
