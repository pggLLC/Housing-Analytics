// test/unit-mix-validation.test.js
//
// Source-grep tests verifying the three-state unit-mix integrity check
// is wired into BOTH the Deal Calculator and the Market Analysis PMA
// capture-rate simulator.
//
// What we're enforcing:
//   1. Both sites detect amiSum > totalUnits (HARD ERROR, red panel)
//   2. Both sites detect amiSum < totalUnits (INFO, blue panel,
//      surfaces the unrestricted market-rate unit count)
//   3. Both sites hide the panel when amiSum === totalUnits
//   4. Deal Calculator makes annualRents UNKNOWN on hard error, so the
//      downstream NOI/DSCR/gap render as '—' rather than as figures
//   5. Market Analysis short-circuits the capture-rate simulator on
//      hard error (shows placeholder rather than misleading capture %)
//   6. Market Analysis HTML has a #pma-units-sync-warn container
//
// Run: node test/unit-mix-validation.test.js
//
// We use source-grep (not full DOM simulation) because the validation
// logic is a single function in each file and the DOM wiring is a
// separate concern verified by the smoke test.

'use strict';

const fs   = require('fs');
const path = require('path');
const { fullHere } = require('./helpers/member-code');  // member code since 8 Dec 2026: checked where it is

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log('  ✅ PASS: ' + message);
    passed++;
  } else {
    console.error('  ❌ FAIL: ' + message);
    failed++;
  }
}

function readRel(rel) {
  return fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
}

console.log('\n[test] Deal Calculator: three-state unit-mix indicator');
const dcSrc = readRel('js/deal-calculator.js') + '\n' + readRel('js/deal-engine.js');
assert(
  /amiUnitSum\s*>\s*units/.test(dcSrc),
  'Deal Calculator detects AMI sum > total (HARD ERROR branch)'
);
assert(
  /amiUnitSum\s*<\s*units/.test(dcSrc),
  'Deal Calculator detects AMI sum < total (INFO branch)'
);
assert(
  /unrestricted market-rate unit/i.test(dcSrc),
  'Deal Calculator surfaces unrestricted market-rate unit count'
);
assert(
  /unitMixError\s*=\s*true/.test(dcSrc),
  'Deal Calculator sets unitMixError flag on hard-error path'
);
// This assertion used to require `annualRents = 0` and was named "zeros
// annualRents". It was pinning the defect: zero is finite, so NOI, DSCR,
// break-even occupancy and the funding gap were all computed from it and
// rendered as numbers. The comment beside the code said "block downstream
// calc" — zero does not block.
//
// NaN and not null, because `null * x` is 0 in JavaScript and would
// reintroduce the same coercion one line later.
assert(
  /if\s*\(\s*unitMixError\s*\)\s*\{[\s\S]{0,600}annualRents\s*=\s*NaN/.test(dcSrc),
  'Deal Calculator makes annualRents unknown (NaN) when the unit mix is broken'
);
assert(
  !/if\s*\(\s*unitMixError\s*\)\s*\{[\s\S]{0,600}annualRents\s*=\s*0\s*;/.test(dcSrc),
  'Deal Calculator no longer zeros annualRents — a $0 rent roll is a figure, not a blocked calculation'
);

// The market page and its script are member code since 8 Dec 2026: these checks run in the member build.
if (fullHere('js/market-analysis.js') && fullHere('market-analysis.html')) {
  console.log('\n[test] Market Analysis: three-state unit-mix indicator');
  const maSrc = readRel('js/market-analysis.js');
  assert(
    /function\s+validateUnitMix\s*\(\s*\)/.test(maSrc),
    'Market Analysis defines validateUnitMix() helper'
  );
  assert(
    /amiSum\s*>\s*total/.test(maSrc),
    'Market Analysis detects AMI sum > total (HARD ERROR branch)'
  );
  assert(
    /amiSum\s*<\s*total/.test(maSrc),
    'Market Analysis detects AMI sum < total (INFO branch)'
  );
  assert(
    /unrestricted market-rate unit/i.test(maSrc),
    'Market Analysis surfaces unrestricted market-rate unit count'
  );
  assert(
    // The short-circuit withholds the simulator's rate; the measure's name
    // comes from MEASURE_NAMES (test/pma-capture-naming.test.js).
    /rate unavailable — fix the unit-mix error/i.test(maSrc),
    'Market Analysis short-circuits simulator on hard error'
  );
  assert(
    /addEventListener\(['"]input['"][\s\S]{0,120}validateUnitMix\s*\(\s*\)/.test(maSrc),
    'Market Analysis runs validateUnitMix() on input event'
  );

  console.log('\n[test] Market Analysis HTML container present');
  const maHtml = readRel('market-analysis.html');
  assert(
    /id="pma-units-sync-warn"/.test(maHtml),
    'market-analysis.html contains #pma-units-sync-warn container'
  );
  assert(
    /role="status"[^>]*aria-live="polite"/.test(maHtml) ||
      /aria-live="polite"[^>]*role="status"/.test(maHtml),
    'Sync indicator has accessible role+aria-live (live region)'
  );

  console.log('\n[test] Both sites use consistent visual styling');
  assert(
    dcSrc.includes('#fee2e2') && maSrc.includes('#fee2e2'),
    'Both sites use the same red-50 error background (#fee2e2)'
  );
  assert(
    dcSrc.includes('#eff6ff') && maSrc.includes('#eff6ff'),
    'Both sites use the same blue-50 info background (#eff6ff)'
  );
}


console.log('\n=========================================');
console.log('Results: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);
