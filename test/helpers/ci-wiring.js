/**
 * "Is this script wired into CI?" — answered by resolving the npm script
 * graph, not by searching a string.
 *
 * test:ci used to be one 7,595-character line holding all 213 steps, so
 * `scripts['test:ci'].includes('test:my-guard')` happened to work. It is now a
 * chain of ci:part-N groups, and those substring checks all broke at once —
 * the same failure #1740 fixed for scripts/audit/finish-line.mjs, which
 * reported two guards as deleted while both were still running.
 *
 * A substring check also can't tell a step from a comment, an adjacency from a
 * coincidence, or `test:foo` from `test:foo-bar`. This walks `npm run X` and
 * answers about what actually executes.
 */
'use strict';

// Since the suite moved to test/ci-suite.txt, a ci:part-N script runs its
// steps through scripts/run-ci-suite.mjs instead of naming them with
// `npm run`. stepsOf() knows both edges.
const { stepsOf, suitePartOf, readSuite } = require('../../scripts/lib/ci-suite.cjs');

/** Every script reachable from `root` by following `npm run` references and suite parts. */
function reachableFrom(scripts, root, depth) {
  const seen = new Set();
  const queue = [root];
  let guard = 0;
  while (queue.length) {
    if (guard++ > 5000) break;              // cycle safety
    const name = queue.shift();
    if (seen.has(name) || !scripts[name]) continue;
    seen.add(name);
    for (const step of stepsOf(scripts[name])) queue.push(step);
  }
  seen.delete(root);
  return seen;
}

/** True when `name` actually runs as part of `root` (default: test:ci). */
function runsInCi(scripts, name, root) {
  return reachableFrom(scripts, root || 'test:ci').has(name);
}

/** Flattened run order of `root`, one level per `npm run` reference. */
function ciOrder(scripts, root, depth) {
  const d = depth || 0;
  if (d > 6) return [];
  const body = String(scripts[root || 'test:ci'] || '');
  const steps = suitePartOf(body)
    ? readSuite().parts.get(suitePartOf(body)) || []
    : body.split('&&').map((s) => s.trim().replace(/^npm run /, '')).filter(Boolean);
  return steps.reduce((out, step) => out.concat(
    scripts[step] && (/npm run /.test(String(scripts[step])) || suitePartOf(scripts[step]))
      ? ciOrder(scripts, step, d + 1)
      : [step],
  ), []);
}

/** The ci:part-N script whose suite part lists `name` directly, or null. */
function ciPartOf(name) {
  for (const [part, steps] of readSuite().parts) {
    if (steps.includes(name)) return `ci:${part}`;
  }
  return null;
}

module.exports = { runsInCi, reachableFrom, ciOrder, ciPartOf };
