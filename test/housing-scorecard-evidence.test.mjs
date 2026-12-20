// Housing policy scorecard: every "yes" for a needs assessment, a comprehensive plan or a housing nonprofit rests on
// a listed item with its own page, and a missing listing is unknown, not "no" (absence from a partial list is not
// evidence of absence). Guards the 19 Dec 2026 regression where removing Google-search stand-ins from
// data/hna/local-resources.json turned 115 places' nonprofits from yes to no.
// Run: node test/housing-scorecard-evidence.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const sc = read('data/policy/housing-policy-scorecard.json');
const lr = read('data/hna/local-resources.json');
const ls = read('data/hna/local-studies.json');
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };

const NONPROFIT_ROLES = new Set(['nonprofit_developer', 'builder', 'advocacy', 'services', 'coordination', 'funder']);
const CONSOLIDATED = { '08031': '0820000', '08014': '0809280' };
const alias = (g) => [g, CONSOLIDATED[g], ...Object.keys(CONSOLIDATED).filter((c) => CONSOLIDATED[c] === g)].filter(Boolean);
const docKinds = {}, groups = {};
for (const d of ls.documents) {
  if (!d.url || d.status === 'draft' || d.status === 'in_progress') continue;
  for (const g of d.covers) for (const k of alias(g)) (docKinds[k] = docKinds[k] || new Set()).add(d.kind);
}
for (const o of ls.organizations) {
  if (!o.url || o.kind !== 'group' || !NONPROFIT_ROLES.has(o.role)) continue;
  for (const g of o.serves) for (const k of alias(g)) groups[k] = (groups[k] || 0) + 1;
}
const real = (u) => /^https?:\/\//.test(u || '') && !/google\.com\/search/.test(u);
for (const v of Object.values(lr)) for (const f of ['advocacy', 'housingPlans']) for (const x of v[f] || []) ok(!x.url || real(x.url), `${f} ${x.name}: no search stand-in`);

const geo = read('data/hna/geo-config.json');
const countyOf = {};
for (const x of [...(geo.places || []), ...(geo.cdps || [])]) countyOf[x.geoid] = x.containingCounty;
const county = {};
for (const [g, s] of Object.entries(sc.scores)) if (s.type === 'county') county[g] = s;
for (const [g, s] of Object.entries(sc.scores)) {
  const d = s.dimensions, key = `${s.type}:${g}`, e = lr[key] || {};
  ok(d.has_housing_nonprofits !== false, `${s.name}: nonprofits is yes or unknown, never "no" from a partial list`);
  if (d.has_housing_nonprofits === true) {
    const c = countyOf[g];
    ok((e.advocacy || []).length || groups[g] || (c && (((lr[`county:${c}`] || {}).advocacy || []).length || groups[c])),
      `${s.name}: a nonprofits yes has a listed group (housing authorities do not count)`);
  }
  const plans = e.housingPlans || [];
  if (d.has_hna === true) ok(plans.some((p) => /^(HNA|HOUSING NEEDS ASSESSMENT)$/i.test(p.type || '')) || ['hna', 'regional_hna'].some((k) => docKinds[g] && docKinds[g].has(k)), `${s.name}: a yes for a needs assessment has a listed one`);
  if (d.has_comp_plan === true && s.type !== 'county') ok(plans.some((p) => /^(comprehensive plan|master plan|comp plan)$/i.test(p.type || '')) || (docKinds[g] && docKinds[g].has('comprehensive_plan')), `${s.name}: a yes for a comprehensive plan has a listed one`);
  if (s.type === 'county') ok(d.has_comp_plan === true, `${s.name}: counties must adopt master plans`);
  ok(s.totalScore === Object.values(d).filter((v) => v === true).length && s.knownDimensions === Object.values(d).filter((v) => v !== null).length, `${s.name}: totals match its dimensions`);
}
ok(!Object.values(ls.organizations).some((o) => o.kind === 'housing_authority' && NONPROFIT_ROLES.has(o.role)), 'no housing authority carries a nonprofit role');
for (const [c, p] of Object.entries(CONSOLIDATED)) for (const k of ['has_hna', 'has_comp_plan', 'has_housing_nonprofits'])
  ok(!(sc.scores[c].dimensions[k] === true && sc.scores[p].dimensions[k] === false) && !(sc.scores[p].dimensions[k] === true && sc.scores[c].dimensions[k] === false), `${sc.scores[p].name}: city and county agree on ${k}`);
const den = sc.scores['0820000'];
ok(den && den.dimensions.has_comp_plan === true && den.dimensions.has_housing_nonprofits === true, 'Denver keeps its comprehensive plan and nonprofits');
ok(den.totalScore >= 6, `Denver scores ${den.totalScore}`);
ok(sc.metadata.dataSources.localStudies === 'data/hna/local-studies.json', 'the scorecard names the studies file as a source');
console.log(`housing-scorecard-evidence: PASS (${checks} checks)`);
