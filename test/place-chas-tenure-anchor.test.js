const assert = require('assert');
const fs = require('fs');
const path = require('path');

// Place CHAS (1 Dec 2026): wherever HUD publishes a place (CHAS place file, summary level 160), its figures are
// HUD's own, with no tract split and no ACS tenure anchor. The anchor survives only for places HUD does not publish.
const ROOT = path.join(__dirname, '..');
const placeChas = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/hna/place-chas.json'), 'utf8'));
const csv = fs.readFileSync(path.join(ROOT, 'data/hna/source/chas/2019thru2023/place-160-Table7.csv'), 'latin1').split(/\r?\n/);

// HUD's place rows, parsed on their own (quoted names hold commas).
function parseLine(line) {
  const out = []; let cur = '', q = false;
  for (const ch of line) {
    if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur); return out;
}
const head = parseLine(csv[0]);
const col = (name) => head.indexOf(name);
const hud = {};
for (const line of csv.slice(1)) {
  if (!line) continue;
  const r = parseLine(line);
  if (r[col('st')].padStart(2, '0') !== '08') continue;
  hud['08' + r[col('place')].padStart(5, '0')] = { renters: +r[col('T7_est108')], owners: +r[col('T7_est2')] };
}

let hudCount = 0, anchored = 0;
for (const [geoid, entry] of Object.entries(placeChas.places || {})) {
  if (entry.source === 'hud-place-file') {
    hudCount++;
    const h = hud[geoid];
    assert.ok(h, `${geoid} is marked HUD's place file but is not in it`);
    assert.ok(!(entry.tenure_anchor && entry.tenure_anchor.applied), `${geoid}: HUD's own figures are never re-anchored`);
    // HUD's renter and owner totals, within HUD's rounding of the tier cells.
    assert.ok(Math.abs(entry.summary.total_renter_hh - h.renters) <= 25, `${geoid} renters ${entry.summary.total_renter_hh} vs HUD ${h.renters}`);
    assert.ok(Math.abs(entry.summary.total_owner_hh - h.owners) <= 25, `${geoid} owners ${entry.summary.total_owner_hh} vs HUD ${h.owners}`);
  } else {
    assert.ok(!hud[geoid], `${geoid} is in HUD's place file but still uses ${entry.source}`);
    if (entry.tenure_anchor && entry.tenure_anchor.applied) anchored++;
  }
}
// HUD rounds each cell on its own; burdened households are held to the tier total so no share passes 100%.
for (const [geoid, entry] of Object.entries(placeChas.places || {})) {
  for (const side of ['renter_hh_by_ami', 'owner_hh_by_ami']) {
    for (const [tier, t] of Object.entries(entry[side] || {})) {
      assert.ok(t.cost_burdened_30pct <= t.total + 1e-9 && t.cost_burdened_50pct <= t.cost_burdened_30pct + 1e-9,
        `${geoid} ${side} ${tier}: ${t.cost_burdened_30pct} burdened of ${t.total}`);
    }
  }
}
// A share with no households under it is unknown, not 0% (AGENTS.md: null, never 0). Non-vacuous: HUD's file
// has places with no renters (Maysville).
let zeroDenoms = 0;
for (const [geoid, entry] of Object.entries(placeChas.places || {})) {
  const sm = entry.summary;
  for (const [side, total, keys] of [['renter', sm.total_renter_hh, ['renter_cb30_share', 'renter_cb50_share']],
    ['owner', sm.total_owner_hh, ['owner_cb30_share', 'owner_cb50_share']]]) {
    if (total) continue;
    zeroDenoms++;
    for (const k of keys) assert.strictEqual(sm[k], null, `${geoid} ${k} with no ${side} households`);
    assert.strictEqual((sm.shares_unavailable_reason || {})[side], 'no_households', `${geoid} says why`);
  }
  for (const grp of ['renter_hh_by_ami', 'owner_hh_by_ami']) {
    for (const [tier, t] of Object.entries(entry[grp] || {})) {
      if (!t.total) assert.ok(t.pct_cost_burdened_30 === null && t.pct_cost_burdened_50 === null, `${geoid} ${grp} ${tier} rate with no households`);
    }
  }
}
assert.ok(zeroDenoms > 0, 'expected some places where HUD counts no renters or no owners');
assert.ok(hudCount > 450, `expected nearly every place on HUD's place file, got ${hudCount}`);

// Spot checks against HUD's place file (error-rate sample, 1 Dec 2026; restated for CHAS 2019-2023, 10 Dec 2026).
const share = (g, k) => placeChas.places[g].summary[k];
assert.ok(Math.abs(share('0803620', 'owner_cb30_share') - 0.3963) < 0.001, 'Aspen owners paying 30%+: HUD 39.6% (2019-2023)');
assert.equal(placeChas.places['0849490'].summary.total_renter_hh, 0, 'Maysville: HUD counts no renter households');
assert.ok(Math.abs(share('0828745', 'renter_cb30_share') - 0.3564) < 0.001, 'Fruita renters paying 30%+: HUD 35.6% (2019-2023)');

// The reliability strip reads its CHAS rate from the crosscheck file; it must be the place file's own rate
// (Codex P2 on #3110: Commerce City's strip still judged the old tract-split 0.5184).
const cross = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/processed/rent_burden_crosscheck.json'), 'utf8')).geos;
let crossChecked = 0;
for (const [geoid, entry] of Object.entries(placeChas.places || {})) {
  const c = cross[geoid];
  if (!c) continue;
  crossChecked++;
  assert.strictEqual(c.renter_cb30.chas.rate, entry.summary.renter_cb30_share, `${geoid} crosscheck CHAS 30% rate is the place file's`);
  assert.strictEqual(c.renter_cb50.chas.rate, entry.summary.renter_cb50_share, `${geoid} crosscheck CHAS 50% rate is the place file's`);
}
assert.ok(crossChecked > 450, 'crosscheck covers the places: ' + crossChecked);

const basaltLookup = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/hna/derived/place_county_lookup.json'), 'utf8'));
assert.equal(basaltLookup.places['0804935'], '08037', 'Basalt place-county lookup stays anchored to Eagle County');

console.log(`place-chas-tenure-anchor: ${hudCount} places on HUD's place file, ${anchored} apportioned places tenure-anchored`);
