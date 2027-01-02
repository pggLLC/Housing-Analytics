#!/usr/bin/env node
// test/data-source-inventory-drift.test.js
// Executable reconciliation between Data Trust Center counts and committed data.

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  ROOT,
  loadSources,
  resolveLocalFile,
  assertInventoryPaths,
} = require('./data-source-inventory-paths.test.js');

// The count map is shared with scripts/audit/refresh-inventory-mtimes.mjs so
// the gate and the fixer can never drift apart on *how* a count is derived.
const {
  JSON_COUNT_PATHS,
  COUNTY_DIRECTORY_IDS,
  valueAt,
  collectionCount,
  countFor,
} = require('../scripts/audit/inventory-count-paths.cjs');

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function coloradoCountyDirectoryCount(directory) {
  const registry = readJson(path.join(ROOT, 'data/hna/geo-config.json'));
  return registry.counties.filter((county) => (
    fs.existsSync(path.join(directory, `${county.geoid}.json`))
  )).length;
}

function actualFeatureCount(source) {
  const file = resolveLocalFile(source.localFile);
  if (COUNTY_DIRECTORY_IDS.has(source.id)) return coloradoCountyDirectoryCount(file);

  if (file.endsWith('.csv')) {
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    return lines.slice(1).filter((line) => line.trim()).length;
  }

  const data = readJson(file);
  if (source.id === 'co-demographics') return 1;
  if (source.id === 'projection-scenarios') return Object.keys(data).length;
  // epa-cleanup-co was a hand-written special case here (superfundSites +
  // brownfieldSites), which put the count rule in the gate but not in the
  // fixer: an EPA refresh adding two brownfield sites turned main red with no
  // automated way back. Both consumers now resolve through countFor(), which
  // handles a summed list of paths, so they cannot diverge again.
  const registered = countFor(source.id, data);
  if (registered !== null) return registered;
  if (Array.isArray(data.features)) return data.features.length;
  throw new Error(`${source.id} has no executable feature-count strategy`);
}

function verifySource(source) {
  if (source.features === null) {
    assert.equal(source.featuresCountable, false, `${source.id} must explicitly disable its count`);
    assert.equal(source.localFile, null, `${source.id} must not advertise an uncounted local file`);
    assert.match(source.featuresUnavailableReason || '', /no .*count|stable record count/i,
      `${source.id} must carry a reason for its unavailable count`);
    assert.match(source.description || '', /no .*count|stable record count/i,
      `${source.id} must show the unavailable-count reason in the rendered description`);
    return;
  }

  assert.equal(typeof source.features, 'number', `${source.id} features must be numeric or null`);
  assert(source.localFile, `${source.id} declares a count without a localFile`);
  const actual = actualFeatureCount(source);
  assert.equal(
    source.features,
    actual,
    `${source.id} declares ${source.features} features but committed data contains ${actual}`,
  );
}

function parseCsvLine(line) {
  const values = [];
  let value = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (quoted && line[index + 1] === '"') {
        value += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === ',' && !quoted) {
      values.push(value);
      value = '';
    } else {
      value += char;
    }
  }
  values.push(value);
  return values;
}

function verifyCsvCounts(sources) {
  const lines = global.DataSourceInventory.toCSV().split('\n');
  const headers = parseCsvLine(lines.shift());
  assert.equal(headers.at(-1), 'features', 'CSV column order must retain features as the final column');
  assert.equal(lines.length, sources.length, 'CSV must contain one row per inventory source');

  const rowsById = new Map(lines.map((line) => {
    const values = parseCsvLine(line);
    return [values[0], Object.fromEntries(headers.map((header, index) => [header, values[index]]))];
  }));

  sources.forEach((source) => {
    const row = rowsById.get(source.id);
    assert(row, `${source.id} must appear in the CSV export`);
    const expected = source.features === null ? '' : String(actualFeatureCount(source));
    assert.equal(
      row.features,
      expected,
      `${source.id} CSV features value must agree with its committed localFile`,
    );
  });

  const ddaRow = rowsById.get('dda-colorado');
  // The 2027 lists (2 Jan 2027): 11 nonmetro counties + 31 Small Area ZIP rows (28 ZIPs) = 42 records.
  const ddaFile = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/dda-colorado.json'), 'utf8'));
  const kinds = ddaFile.features.reduce((n, f) => ((n[f.properties.DDA_KIND] = (n[f.properties.DDA_KIND] || 0) + 1), n), {});
  assert.equal(ddaRow.features, String(ddaFile.features.length), 'DDA CSV row must report every record in data/dda-colorado.json');
  assert.equal(ddaFile.features.length, kinds.county + kinds.zip, 'every DDA record is a nonmetro county or a Small Area ZIP row');
}

const sources = loadSources();
assertInventoryPaths(sources);
sources.forEach(verifySource);
verifyCsvCounts(sources);

for (const id of ['cde-schools-co', 'cdle-job-postings-co', 'cdot-traffic-co']) {
  const source = sources.find((entry) => entry.id === id);
  assert.match(source.description, /excluded from production PMA scoring/i,
    `${id} must disclose its exclusion from production scoring`);
  assert.doesNotMatch(source.description, /used for .*scoring/i,
    `${id} must not claim to drive production scoring`);
}

const scoringDoc = fs.readFileSync(path.join(ROOT, 'docs/PMA_SCORING.md'), 'utf8');
for (const label of ['CDLE vacancy rates', 'CDE school quality', 'CDOT traffic connectivity']) {
  assert.match(scoringDoc, new RegExp(`\\| ${label} \\| Excluded \\|`),
    `${label} must be documented as excluded`);
}
assert.match(scoringDoc, /measured terms are renormalized/i,
  'workforce methodology must disclose measured-term renormalization');

// Non-vacuous sabotage guard: a one-record DDA drift must be rejected.
const dda = sources.find((source) => source.id === 'dda-colorado');
assert.throws(
  () => verifySource(Object.assign({}, dda, { features: dda.features + 1 })),
  new RegExp(`declares ${dda.features + 1} features but committed data contains ${dda.features}`),
);


// data-manifest counts the files in data/manifest.json, which the post-merge
// job rebuilds. If that job does not re-sync the counts after the rebuild, a
// merge that adds a data file leaves main failing this test (#1922: the
// daily sync wrote 1616 back, then the rebuild made it 1617).
{
  const postMerge = fs.readFileSync(path.join(ROOT, '.github/workflows/archive-audit-post-merge.yml'), 'utf8');
  const at = (needle) => postMerge.indexOf(needle);
  const rebuild = at('python3 scripts/rebuild_manifest.py');
  const resync = at('node scripts/audit/refresh-inventory-mtimes.mjs');
  const gate = at('node test/data-source-inventory-drift.test.js');
  assert(rebuild > 0, 'the post-merge job no longer rebuilds data/manifest.json; revisit this guard');
  assert(resync > rebuild, 'the post-merge job must re-sync inventory counts after rebuilding the manifest');
  assert(gate > resync, 'the post-merge job must verify the re-synced counts before committing');
  assert(/git checkout -- [^\n]*js\/data-source-inventory\.js/.test(postMerge),
    'an unverified post-merge refresh must also restore js/data-source-inventory.js');

  // PRs regenerate the same manifest without committing generated output.
  // H2 adds 66 data files: leaving the old count behind fails before pytest.
  const ci = fs.readFileSync(path.join(ROOT, '.github/workflows/ci-checks.yml'), 'utf8');
  const prepare = fs.readFileSync(path.join(ROOT, 'scripts/prepare-generated-artifacts.sh'), 'utf8');
  const ciRebuild = prepare.indexOf('python3 scripts/rebuild_manifest.py');
  const ciResync = prepare.indexOf('node scripts/audit/refresh-inventory-mtimes.mjs');
  const ciPrepare = ci.indexOf('run: bash scripts/prepare-generated-artifacts.sh');
  // The shared preparation step is anchored and reused by each CI job.
  const ciGate = ci.indexOf('run: ${{ matrix.suite }}');
  assert(ciRebuild > 0 && ciResync > ciRebuild && ciPrepare > 0 && ciGate > ciPrepare,
    'PR CI must re-sync generated inventory counts after rebuilding manifests and before the drift gate');
}

console.log(`data-source-inventory drift: PASS (${sources.length} sources reconciled)`);
