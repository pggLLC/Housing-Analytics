#!/usr/bin/env node
/**
 * The CI suite runner (scripts/run-ci-suite.mjs) and the suite file it reads.
 *
 * Runs the real runner against a throwaway package.json and suite in a temp
 * directory, so a failing step here is invented, not one of the repo's. Checks
 * that a part runs past a failure and still exits 1, that --bail stops, that
 * GitHub annotations are escaped, and that a bad suite stops the run with
 * exit 2 before anything runs. Then checks the committed suite is valid.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { parseSuite, readSuite, stepsOf, validateSuite } = require('../scripts/lib/ci-suite.cjs');

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ✓ ${name}`); } catch (e) { failures++; console.error(`  ✗ ${name}\n    ${e.message}`); }
};

const sandbox = mkdtempSync(path.join(os.tmpdir(), 'run-ci-suite-'));
mkdirSync(path.join(sandbox, 'scripts', 'lib'), { recursive: true });
mkdirSync(path.join(sandbox, 'test'));
cpSync(path.join(ROOT, 'scripts', 'run-ci-suite.mjs'), path.join(sandbox, 'scripts', 'run-ci-suite.mjs'));
cpSync(path.join(ROOT, 'scripts', 'lib', 'ci-suite.cjs'), path.join(sandbox, 'scripts', 'lib', 'ci-suite.cjs'));
const exit = (code) => `node -e "process.exit(${code})"`;
writeFileSync(path.join(sandbox, 'package.json'), JSON.stringify({
  name: 'run-ci-suite-sandbox',
  private: true,
  scripts: {
    'ci:part-1': 'node scripts/run-ci-suite.mjs --part 1',
    'ci:part-2': 'node scripts/run-ci-suite.mjs --part 2',
    'step:ok-a': exit(0),
    'step:fails': exit(3),
    'step:ok-b': exit(0),
    'step:also-fails': exit(1),
  },
}, null, 2));
const writeSuite = (text) => writeFileSync(path.join(sandbox, 'test', 'ci-suite.txt'), text);
const run = (...args) => {
  const env = { ...process.env };
  delete env.GITHUB_ACTIONS;
  const r = spawnSync(process.execPath, ['scripts/run-ci-suite.mjs', ...args], { cwd: sandbox, encoding: 'utf8', env });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};
const GOOD = '# comment\n[part-1]\nstep:ok-a\nstep:fails   # trailing comment\nstep:ok-b\n\n[part-2]\nstep:also-fails\n';

try {
  writeSuite(GOOD);

  test('a part runs every step past a failure, names it, and exits 1', () => {
    const { code, out } = run('--part', '1');
    assert.equal(code, 1);
    assert.match(out, /3 step\(s\) run, 2 passed, 1 failed/);
    assert.match(out, /✗ \[part-1\] npm run step:fails \(exit 3\)/);
    assert.match(out, /npm run step:ok-b/, 'the step after the failure still ran');
  });

  test('--all runs every part and names every failure', () => {
    const { code, out } = run('--all');
    assert.equal(code, 1);
    assert.match(out, /4 step\(s\) run, 2 passed, 2 failed/);
    assert.match(out, /\[part-1\] npm run step:fails/);
    assert.match(out, /\[part-2\] npm run step:also-fails/);
  });

  test('--bail stops at the first failure', () => {
    const { code, out } = run('--part', '1', '--bail');
    assert.equal(code, 1);
    assert.match(out, /2 step\(s\) run, 1 passed, 1 failed/);
  });

  test('a passing part exits 0', () => {
    writeSuite('[part-1]\nstep:ok-a\nstep:ok-b\n[part-2]\nstep:also-fails\n');
    const { code, out } = run('--part', '1');
    assert.equal(code, 0, out);
    writeSuite(GOOD);
  });

  test('in GitHub Actions each step is a log group and a failure an escaped annotation', () => {
    const r = spawnSync(process.execPath, ['scripts/run-ci-suite.mjs', '--part', '1'],
      { cwd: sandbox, encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: 'true' } });
    assert.equal(r.status, 1);
    assert.equal((r.stdout.match(/^::group::/gm) || []).length, 3);
    assert.equal((r.stdout.match(/^::endgroup::/gm) || []).length, 3);
    assert.match(r.stdout, /^::error title=part-1%3A step%3Afails::npm run step:fails failed \(exit 3\)/m);
  });

  test('--list prints the steps and runs nothing', () => {
    const { code, out } = run('--list', '2');
    assert.equal(code, 0);
    assert.equal(out.trim(), '[part-2]\nstep:also-fails');
  });

  test('a bad suite stops the run with exit 2 before any step runs', () => {
    writeSuite('[part-1]\nstep:ok-a\nstep:ok-a\nstep:no-such\n[part-3]\nstep:ok-b\n');
    const { code, out } = run('--part', '1');
    assert.equal(code, 2);
    assert.doesNotMatch(out, /== part-1|npm run step:ok-a\b/, 'no step ran');
    assert.match(out, /step:ok-a is listed in both \[part-1\] and \[part-1\]/);
    assert.match(out, /\[part-1\] step:no-such: no such npm script/);
    assert.match(out, /found part-3 at position 2/);
    assert.match(out, /ci:part-3 should be "node scripts\/run-ci-suite\.mjs --part 3"/);
    writeSuite(GOOD);
  });

  test('an unknown part or a missing part number is a usage error, exit 2', () => {
    assert.equal(run('--part', '9').code, 2);
    assert.equal(run().code, 2);
  });

  test('a step before any heading, or one that is not a script name, is a parse error', () => {
    const { errors } = parseSuite('stray\n[part-1]\nnpm run x\n');
    assert.equal(errors.length, 2);
    assert.match(errors[0], /line 1: "stray" comes before any \[part-N\] heading/);
    assert.match(errors[1], /line 3: "npm run x" is not an npm script name/);
  });

  test('stepsOf follows both `npm run` references and a suite part', () => {
    const suite = parseSuite('[part-1]\na\nb\n');
    assert.deepEqual(stepsOf('npm run x && npm run -s y', suite), ['x', 'y']);
    assert.deepEqual(stepsOf('node scripts/run-ci-suite.mjs --part 1', suite), ['a', 'b']);
  });
} finally {
  rmSync(sandbox, { recursive: true, force: true });
}

test('the committed test/ci-suite.txt is valid against package.json', () => {
  const problems = validateSuite(readSuite(), require('../package.json').scripts);
  assert.deepEqual(problems, []);
});

if (failures) {
  console.error(`run-ci-suite: ${failures} failed`);
  process.exit(1);
}
console.log('run-ci-suite: PASS');
