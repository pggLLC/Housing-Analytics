/**
 * The CI suite: which npm scripts test:ci runs, read from test/ci-suite.txt.
 *
 * test:ci used to be eight `npm run a && npm run b && ...` strings in
 * package.json, the longest within a few characters of the 4,000-character cap
 * that kept them from folding back into one line. They now live one script
 * name per line in test/ci-suite.txt, under [part-N] headings, and each
 * ci:part-N script is `node scripts/run-ci-suite.mjs --part N`.
 *
 * Everything that asks "does CI run this?" walks the script graph. A script's
 * children used to be only the `npm run X` references in its body; stepsOf()
 * adds the suite part a ci:part-N script runs, so every walker follows the
 * same edges. Use it rather than matching `npm run` yourself.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const SUITE_FILE = path.join(ROOT, 'test', 'ci-suite.txt');
const STEP_NAME = /^[\w:.-]+$/;

/** Parse the suite text into Map(part -> [script names]) plus any errors. */
function parseSuite(text) {
  const parts = new Map();
  const errors = [];
  let current = null;
  String(text).split('\n').forEach((raw, i) => {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) return;
    const heading = line.match(/^\[(part-\d+)\]$/);
    if (heading) {
      if (parts.has(heading[1])) errors.push(`line ${i + 1}: [${heading[1]}] appears twice`);
      current = heading[1];
      if (!parts.has(current)) parts.set(current, []);
      return;
    }
    if (!current) { errors.push(`line ${i + 1}: "${line}" comes before any [part-N] heading`); return; }
    if (!STEP_NAME.test(line)) { errors.push(`line ${i + 1}: "${line}" is not an npm script name`); return; }
    parts.get(current).push(line);
  });
  return { parts, errors };
}

let cached = null;
/** The suite as committed. Cached: it does not change during a run. */
function readSuite(file) {
  if (file) return parseSuite(fs.readFileSync(file, 'utf8'));
  if (!cached) cached = parseSuite(fs.readFileSync(SUITE_FILE, 'utf8'));
  return cached;
}

/** "part-N" when `body` is a call to the suite runner for one part, else null. */
function suitePartOf(body) {
  const m = String(body || '').match(/scripts\/run-ci-suite\.mjs\s+--part\s+(\d+)\b/);
  return m ? `part-${m[1]}` : null;
}

/**
 * The npm scripts a script body runs directly: its `npm run X` references and,
 * for a suite runner call, that part's steps, in order.
 */
function stepsOf(body, suite) {
  const out = [...String(body || '').matchAll(/npm run (?:-s )?([\w:.-]+)/g)].map((m) => m[1]);
  const part = suitePartOf(body);
  if (part) out.push(...((suite || readSuite()).parts.get(part) || []));
  return out;
}

/** Problems that make the suite unsafe to run, against package.json scripts. */
function validateSuite(suite, scripts) {
  const problems = [...suite.errors];
  const names = [...suite.parts.keys()];
  names.forEach((name, i) => {
    if (name !== `part-${i + 1}`) problems.push(`parts must be numbered part-1, part-2, ... in order; found ${name} at position ${i + 1}`);
    if (!suite.parts.get(name).length) problems.push(`[${name}] has no steps`);
  });
  const seen = new Map();
  for (const [part, steps] of suite.parts) {
    for (const step of steps) {
      if (!Object.prototype.hasOwnProperty.call(scripts, step)) problems.push(`[${part}] ${step}: no such npm script in package.json`);
      if (seen.has(step)) problems.push(`${step} is listed in both [${seen.get(step)}] and [${part}]; it would run twice`);
      else seen.set(step, part);
    }
  }
  for (const name of names) {
    const n = name.slice('part-'.length);
    if (suitePartOf(scripts[`ci:part-${n}`]) !== name) {
      problems.push(`package.json ci:part-${n} should be "node scripts/run-ci-suite.mjs --part ${n}"`);
    }
  }
  return problems;
}

module.exports = { SUITE_FILE, parseSuite, readSuite, suitePartOf, stepsOf, validateSuite };
