#!/usr/bin/env node
/**
 * Run the CI test suite, or one part of it, from test/ci-suite.txt.
 *
 *   node scripts/run-ci-suite.mjs --part 3     run [part-3] (what `npm run ci:part-3` does)
 *   node scripts/run-ci-suite.mjs --all        run every part, in order
 *   node scripts/run-ci-suite.mjs --list [N]   print the steps, run nothing
 *   node scripts/run-ci-suite.mjs --check      validate the suite against package.json
 *   add --bail to stop at the first failing step
 *
 * Each step is `npm run -s <name>`, in order. A failing step does not stop the
 * part: the `&&` chains this replaces hid every failure after the first, so a
 * red part could take several rounds to clear. The summary at the end names
 * every failure, and the exit code is 1 if any step failed.
 *
 * The suite is validated before anything runs: an unknown script name, a step
 * listed twice, or a ci:part-N script that does not call this runner stops the
 * run with exit code 2.
 */

import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { readSuite, validateSuite } = require('./lib/ci-suite.cjs');

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const valueAfter = (name) => { const i = args.indexOf(name); return i === -1 ? null : args[i + 1]; };

function usage(message) {
  if (message) console.error(`run-ci-suite: ${message}`);
  console.error('Usage: node scripts/run-ci-suite.mjs (--part N | --all | --list [N] | --check) [--bail]');
  process.exit(2);
}

const scripts = require(path.join(ROOT, 'package.json')).scripts || {};
const suite = readSuite();
const problems = validateSuite(suite, scripts);
if (problems.length) {
  console.error(`run-ci-suite: test/ci-suite.txt has ${problems.length} problem(s):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(2);
}
if (flag('--check')) {
  const total = [...suite.parts.values()].reduce((n, steps) => n + steps.length, 0);
  console.log(`run-ci-suite: ${suite.parts.size} parts, ${total} steps, all valid.`);
  process.exit(0);
}

function partsFromArgs() {
  if (flag('--all')) return [...suite.parts.keys()];
  const n = valueAfter('--part') ?? (flag('--list') ? valueAfter('--list') : null);
  if (n == null || n.startsWith('--')) return flag('--list') ? [...suite.parts.keys()] : usage('say which part: --part N, or --all');
  if (!suite.parts.has(`part-${n}`)) usage(`no [part-${n}] in test/ci-suite.txt (parts: ${[...suite.parts.keys()].join(', ')})`);
  return [`part-${n}`];
}

const selected = partsFromArgs();

if (flag('--list')) {
  for (const part of selected) {
    console.log(`[${part}]`);
    for (const step of suite.parts.get(part)) console.log(step);
  }
  process.exit(0);
}

const inActions = process.env.GITHUB_ACTIONS === 'true';
// Workflow-command escaping, as @actions/core does it: script names carry ':'.
const escapeData = (v) => String(v).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escapeProperty = (v) => escapeData(v).replace(/:/g, '%3A').replace(/,/g, '%2C');
const seconds = (ms) => `${(ms / 1000).toFixed(1)}s`;
const bail = flag('--bail');
const results = [];
const started = Date.now();

outer:
for (const part of selected) {
  const steps = suite.parts.get(part);
  console.log(`\n== ${part}: ${steps.length} steps`);
  for (const [i, step] of steps.entries()) {
    const label = `[${part} ${i + 1}/${steps.length}] npm run ${step}`;
    if (inActions) console.log(`::group::${label}`); else console.log(`\n${label}`);
    const t0 = Date.now();
    const run = spawnSync('npm', ['run', '-s', step], { cwd: ROOT, stdio: 'inherit' });
    const ms = Date.now() - t0;
    const code = run.status ?? (run.signal ? `signal ${run.signal}` : 1);
    if (inActions) console.log('::endgroup::');
    const ok = run.status === 0;
    results.push({ part, step, ok, code, ms });
    if (!ok) {
      const msg = `npm run ${step} failed (${typeof code === 'number' ? `exit ${code}` : code}) after ${seconds(ms)}`;
      if (inActions) console.log(`::error title=${escapeProperty(`${part}: ${step}`)}::${escapeData(msg)}`);
      else console.error(`  ✗ ${msg}`);
      if (bail) break outer;
    }
  }
}

const failed = results.filter((r) => !r.ok);
const slowest = [...results].sort((a, b) => b.ms - a.ms).slice(0, 5);
console.log(`\n== run-ci-suite: ${selected.join(', ')}`);
console.log(`   ${results.length} step(s) run, ${results.length - failed.length} passed, ${failed.length} failed, ${seconds(Date.now() - started)}`);
console.log(`   slowest: ${slowest.map((r) => `${r.step} ${seconds(r.ms)}`).join(', ')}`);
if (failed.length) {
  console.log('   failed:');
  for (const r of failed) console.log(`     ✗ [${r.part}] npm run ${r.step} (${typeof r.code === 'number' ? `exit ${r.code}` : r.code})`);
  process.exit(1);
}
