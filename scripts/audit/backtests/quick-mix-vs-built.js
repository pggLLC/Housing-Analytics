// Backtest of the Build a deal suggested bedroom mix against what Colorado tax credit properties built.
// Methods, all on the area the page uses (town tracts when the page would use them, else the county), tiers 30/40/50/60 equal:
//  A today: PMAMarketScoring.chfaQualifiedRenters run once per size (a household counts toward every size it fits)
//  B once:  one run per tier with 1-3BR all offered (each household counted once, CHFA smallest-fit, 2p split)
//  C stock: ACS 2020-24 renter homes by bedrooms in that place (studio->1, 4+->3)
//  D blend: half B, half C
// Yardstick 1: units by bedroom in HUD LIHTC properties (ArcGIS HUD service, placed in service through 2020).
// Rerun for the retired-methods register (quick-mix-per-size-count). Fetch HUD's Colorado properties first:
//   curl -s 'https://services.arcgis.com/VTyQ9soqVukalItT/arcgis/rest/services/LIHTC/FeatureServer/0/query?where=PROJ_ST%3D%27CO%27&outFields=*&returnGeometry=false&resultRecordCount=2000&f=json' \
//     | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.stringify(JSON.parse(s).features.map(f=>f.attributes))))' > /tmp/co-lihtc.json
//   node scripts/audit/backtests/quick-mix-vs-built.js . /tmp/co-lihtc.json > /tmp/quick-mix-bt.json
//   python3 scripts/audit/backtests/quick-mix-score.py /tmp/quick-mix-bt.json
// (HUD's full lihtcpub.zip, through a later year, has the same fields; huduser.gov refuses automated downloads.)
const path = require('path');
const HA = path.resolve(process.argv[2]), PROPS = require(path.resolve(process.argv[3]));
const M = require(path.join(HA, 'js/market-analysis-scoring.js')); const R = f => require(path.join(HA, f));
const demand = R('data/market/chfa_renter_demand_co.json'), chfa = R('data/chfa-income-rent-limits-2026.json');
const acs = R('data/market/acs_tract_metrics_co.json'), sizes = R('data/market/acs_tract_renter_household_size_co.json');
const memb = R('data/hna/place-tract-membership.json').places, rel = R('data/hna/acs-reliability.json'), beds = R('data/market/acs_renter_bedrooms_co.json');
const idx = {}; (acs.tracts || []).forEach(m => idx[m.geoid] = m); const opts = { acsIdx: idx, sizeIdx: sizes.tracts };
const limits = {}; (chfa.counties || []).forEach(c => limits[c.fips] = c);
const SIZES = ['1br', '2br', '3br'], TIERS = [30, 40, 50, 60];
const num = v => { const n = parseInt(String(v == null ? '' : v).trim(), 10); return isFinite(n) ? n : null; };
function fig(g, k) { let r = rel.geos[g] && rel.geos[g][k]; if (r && r.s === 'acs1' && r.five) r = r.five; return r; }
const share = w => { const t = SIZES.reduce((s, b) => s + Math.max(0, w[b] || 0), 0); if (!(t > 0)) return null; const o = {}; SIZES.forEach(b => o[b] = Math.max(0, w[b] || 0) / t); return o; };
const FRONT = new Set(['001', '005', '013', '014', '031', '035', '041', '059', '069', '101', '123']);
// Properties by place
const byPlace = {};
PROPS.forEach(x => {
  let p = String(x.PLACE_LEVEL || ''); const g = p.length === 6 ? '0' + p : p;
  if (!memb[g]) return;
  const b = { '1br': (num(x.N_0BR) || 0) + (num(x.N_1BR) || 0), '2br': num(x.N_2BR) || 0, '3br': (num(x.N_3BR) || 0) + (num(x.N_4BR) || 0) };
  if (!(b['1br'] + b['2br'] + b['3br'] > 0)) return;
  const eld = String(x.TRGT_ELD) === '1', fam = String(x.TRGT_FAM) === '1';
  const kind = eld && !fam ? 'senior' : 'family';
  const yr = num(x.YR_PIS); const era = yr && yr < 8888 ? (yr >= 2011 ? 'recent' : 'older') : 'unknown';
  (byPlace[g] = byPlace[g] || []).push({ kind, era, b, county: String(x.CURCNTY || '').padStart(3, '0'), yr, units: b['1br'] + b['2br'] + b['3br'] });
});
const out = [];
for (const g of Object.keys(byPlace)) {
  const list = byPlace[g]; const county = '08' + list[0].county;
  const pop = fig(g, 'DP05_0001E'), ren = fig(g, 'DP04_0047E'); const n = pop && pop.e; const band = n >= 20000 ? 'large' : n >= 5000 ? 'mid' : 'small';
  const tt = (memb[g].tracts || []).map(t => ({ geoid: t.tract_geoid, _bufferShare: t.share_of_tract_area })).filter(t => t._bufferShare > 0);
  const useTown = tt.length > 0 && (band === 'large' || (band === 'mid' && ren && (ren.t === 'good' || ren.t === 'fair')));
  const tracts = useTown ? tt : Object.keys(demand.tracts).filter(t => t.slice(0, 5) === county).map(t => ({ geoid: t }));
  // A today: per tier split of equal homes, then summed = average of per-tier shares
  const A = { '1br': 0, '2br': 0, '3br': 0 }, B = { '1br': 0, '2br': 0, '3br': 0 }, Bh = { '1br': 0, '2br': 0, '3br': 0 }, Ah = { '1br': 0, '2br': 0, '3br': 0 };
  const runs = SIZES.map(b => M.chfaQualifiedRenters(demand, limits, tracts, TIERS, [b], opts));
  // As the retired marketMix did: no mix when any run has no value; a level with no qualifying renters at any size
  // takes the split pooled over all levels (splitHomes(..., wts.byTier[t]) || splitHomes(..., wts.all)).
  let okA = !runs.some(r => r.value == null), okB = true, thinCells = 0;
  const perTier = {};
  TIERS.forEach(t => { const w = {}; SIZES.forEach((b, i) => { w[b] = runs[i].byTier[t] > 0 ? runs[i].byTier[t] : 0; Ah[b] += w[b]; if (w[b] < 10) thinCells++; }); perTier[t] = w; });
  TIERS.forEach(t => {
    const s = share(perTier[t]) || share(Ah); if (!s) okA = false; else SIZES.forEach(b => A[b] += s[b] / 4);
    const r = M.chfaQualifiedRenters(demand, limits, tracts, [t], SIZES, opts); const wb = r.byBedroom || {};
    SIZES.forEach(b => Bh[b] += wb[b] || 0);
    const sb = share(wb); if (!sb) okB = false; else SIZES.forEach(b => B[b] += sb[b] / 4);
  });
  const Bone = share(Bh); // B with one split for every level
  const pb = beds.places[g] && beds.places[g].bedrooms;
  const C = pb ? share({ '1br': (pb.studio || 0) + (pb['1br'] || 0), '2br': pb['2br'] || 0, '3br': (pb['3br'] || 0) + (pb['4br'] || 0) + (pb['5plus'] || 0) }) : null;
  const D = C && Bone ? share({ '1br': (Bone['1br'] + C['1br']) / 2, '2br': (Bone['2br'] + C['2br']) / 2, '3br': (Bone['3br'] + C['3br']) / 2 }) : null;
  const built = {};
  for (const kind of ['family', 'senior']) for (const era of ['all', 'recent', 'older']) {
    const sel = list.filter(p => p.kind === kind && (era === 'all' || p.era === era)); if (!sel.length) continue;
    const w = { '1br': 0, '2br': 0, '3br': 0 }; sel.forEach(p => SIZES.forEach(b => w[b] += p.b[b]));
    built[kind + '_' + era] = { props: sel.length, units: w['1br'] + w['2br'] + w['3br'], share: share(w) };
  }
  out.push({ g, name: memb[g].name, county, front: FRONT.has(county.slice(2)), band, pop: n, area: useTown ? 'town' : 'county', tracts: tracts.length,
    A: okA ? A : null, B: okB ? B : null, Bone, C, D, qualified_once: Bh, qualified_persize: Ah, thinCells, built });
}
process.stdout.write(JSON.stringify(out));
