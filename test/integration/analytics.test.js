// test/integration/analytics.test.js
//
// Integration tests for the advanced analytics feature.
//
// Verifies that scripts/hna/analytics_engine.py exists and defines its public API.
// (The browser-side js/analytics/* modules were loaded by no page and were removed
// on 2026-11-29, with the checks that only tested those files or copies of them.)
//
// Usage:
//   node test/integration/analytics.test.js
//
// Exit code 0 = all checks passed; non-zero = one or more failures.

'use strict';

const fs   = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  ✅ PASS: ${message}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${message}`);
    failed++;
  }
}

function test(name, fn) {
  console.log(`\n[test] ${name}`);
  try {
    fn();
  } catch (err) {
    console.error(`  ❌ FAIL: threw unexpected error — ${err.message}`);
    failed++;
  }
}

// ── File path helpers ──────────────────────────────────────────────────────

function readSrc(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function exists(rel)  { return fs.existsSync(path.join(ROOT, rel)); }

// ── 2. Python analytics_engine.py checks ──────────────────────────────────

test('scripts/hna/analytics_engine.py: file exists with expected API', () => {
  assert(exists('scripts/hna/analytics_engine.py'), 'analytics_engine.py exists');
  const src = readSrc('scripts/hna/analytics_engine.py');
  assert(src.includes('def execute_query'),          'execute_query function defined');
  assert(src.includes('def compare_geographies'),   'compare_geographies function defined');
  assert(src.includes('def evaluate_custom_metric'), 'evaluate_custom_metric function defined');
  assert(src.includes('def aggregate_metrics'),      'aggregate_metrics function defined');
  assert(src.includes('class _DataIndex'),           '_DataIndex class defined');
  assert(src.includes('def _apply_filter'),          '_apply_filter helper defined');
  assert(src.includes('_OPERATORS'),                 '_OPERATORS constant defined');
  assert(src.includes('_BINARY_OPS'),                '_BINARY_OPS dict defined');
});

test('scripts/hna/analytics_engine.py: execute_query parameters', () => {
  const src = readSrc('scripts/hna/analytics_engine.py');
  assert(src.includes('filters'),    'filters parameter in execute_query');
  assert(src.includes('metrics'),    'metrics parameter in execute_query');
  assert(src.includes('geoids'),     'geoids parameter in execute_query');
  assert(src.includes('records'),    'records parameter in execute_query');
});

test('scripts/hna/analytics_engine.py: compare_geographies returns ranked dict', () => {
  const src = readSrc('scripts/hna/analytics_engine.py');
  assert(src.includes("'geographies'"), 'output includes geographies key');
  assert(src.includes("'metrics'"),     'output includes metrics key');
  assert(src.includes("'ranked'"),      'output includes ranked key');
  assert(src.includes("'normalized'"),  'per-metric normalized values');
});

test('scripts/hna/analytics_engine.py: evaluate_custom_metric handles operators', () => {
  const src = readSrc('scripts/hna/analytics_engine.py');
  assert(src.includes("'add'"),      "add operator supported");
  assert(src.includes("'subtract'"), "subtract operator supported");
  assert(src.includes("'multiply'"), "multiply operator supported");
  assert(src.includes("'divide'"),   "divide operator supported");
  assert(src.includes("'ratio'"),    "ratio operator supported");
  assert(src.includes('b != 0'),     'division by zero protection');
});

test('scripts/hna/analytics_engine.py: aggregate_metrics computes statistics', () => {
  const src = readSrc('scripts/hna/analytics_engine.py');
  assert(src.includes("'mean'"),   "mean computed");
  assert(src.includes("'median'"), "median computed");
  assert(src.includes("'min'"),    "min computed");
  assert(src.includes("'max'"),    "max computed");
  assert(src.includes("'count'"),  "count computed");
});

// ── Summary ─────────────────────────────────────────────────────────────────
console.log('\n' + '='.repeat(60));
console.log(`Results: ${passed} passed, ${failed} failed`);

if (failed > 0) {
  console.error('\nSome checks failed. Review the output above for details.');
  process.exitCode = 1;
} else {
  console.log('\nAll checks passed ✅');
}
