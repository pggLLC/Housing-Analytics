'use strict';
// Quality gate, the step count (paul, 4 Dec 2026: "it looks like Home still has the 7 steps??? always read the folds").
// Any text a visitor can see or hear that counts the steps from a town to a deal ("five steps", "All 5 steps",
// "Step 2 of 5", "one of the five steps", "a five-step path", "Step 3 complete?") must agree with the rail
// (js/components/workflow-progress.js STEPS), which since the site restructure's Release 1 (4 Dec 2026) has five.
//
// Folds count: the scan reads every page's whole source, so text inside <details>, collapsed sections, hidden
// panels, aria-labels, titles and the strings scripts draw is read the same as the first screen. Only what no
// visitor can meet is left out: HTML comments and code comments. The lab's own gate (qa/step-count.test.js in
// coho-pathfinder-visual-lab) reads the hub's sources; this one reads the live site's pages, its scripts, the hub
// files ported into hub/, and the data files pages draw text from.
//
// A count that is not about our steps (a court's "three-step burden-shifting framework") is listed in NOT_OURS
// with its reason. Usage: node test/step-count.test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const fails = [];
let n = 0;
const check = (ok, msg) => { n++; if (!ok) fails.push(msg); };

// The rail's own count.
const g = { console, location: { pathname: '/index.html', search: '', hash: '', href: 'https://cohoanalytics.com/' },
  document: { addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; }, readyState: 'complete' },
  localStorage: { getItem() { return null; }, setItem() {} }, addEventListener() {}, setTimeout() {} };
g.window = g;
vm.createContext(g);
vm.runInContext(read('js/components/workflow-progress.js'), g);
const STEPS = g.WorkflowProgress.STEPS.length;
check(STEPS >= 3, 'the rail read only ' + STEPS + ' steps');
// The new pages' bar (hub/step-bar.js) counts the same steps.
const h = { window: {} };
vm.runInNewContext(read('hub/step-bar.js'), h);
check(h.window.LabStep && h.window.LabStep.PATH.length === STEPS,
  'the new pages\' bar has ' + (h.window.LabStep && h.window.LabStep.PATH.length) + ' steps, the rail ' + STEPS);

// What a visitor can meet: pages, scripts, the ported hub and the text data pages draw from.
const SKIP_DIRS = new Set(['node_modules', '.git', 'test', 'tests', 'scripts', 'docs', 'vendor', 'tmp', '.github']);
function walk(dir, out) {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = dir ? dir + '/' + e.name : e.name;
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) walk(rel, out); continue; }
    if (/\.(html|js|mjs)$/.test(e.name) && !/\.min\.js$/.test(e.name)) out.push(rel);
    else if (/\.json$/.test(e.name) && /^(data\/(pipeline|guides|policy|hna\/hna-views)|hub\/)/.test(rel) && fs.statSync(path.join(ROOT, rel)).size < 2e6) out.push(rel);
  }
  return out;
}
const files = walk('', []);

// Comments are the only text no visitor meets. A `//` right after a colon (a web address) is not a comment.
function visible(f, src) {
  if (/\.json$/.test(f)) return src;
  let s = src.replace(/<!--[\s\S]*?-->/g, ' ');
  if (/\.html$/.test(f)) {
    // Script and style bodies: strip their comments, keep their strings (a script may draw them).
    return s.replace(/(<script\b[^>]*>)([\s\S]*?)(<\/script[^>]*>)/gi, (m, a, body, z) => a + stripCode(body) + z)
      .replace(/<style\b[^>]*>[\s\S]*?<\/style[^>]*>/gi, ' ');
  }
  return stripCode(s);
}
function stripCode(s) {
  return s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1');
}

const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const num = (x) => /^\d+$/.test(x) ? Number(x) : WORDS[x.toLowerCase()];
const N = '(\\d+|one|two|three|four|five|six|seven|eight|nine|ten)';
// [pattern, the group holding the count]
const PATTERNS = [
  [new RegExp('\\b' + N + '[- ]steps?\\b', 'gi'), 1],
  [new RegExp('\\bsteps? \\d+ of ' + N + '\\b', 'gi'), 1],
  [new RegExp('\\b(?:one|each|any|all) of (?:the|our) ' + N + ' steps?\\b', 'gi'), 1],
  [new RegExp('\\ball ' + N + ' steps?\\b', 'gi'), 1]
];
// A step named by number on a page ("Step 3 complete?", "(step 2)") must be a step the rail has.
const NAMED = /\bstep (\d+)\b(?! of)/gi;

// Counts that are not the steps from a town to a deal: [file prefix, words around it, why].
const NOT_OURS = [
  ['', 'burden-shifting', 'HUD\u2019s 2013 disparate-impact rule, a legal test'],
  ['', 'three-step test', 'a legal test'],
  ['', 'two-step', 'a rate or a procedure, not the path'],
  ['', 'one step', 'ordinary speech ("one step closer")'],
  ['', 'step-down', 'the hub count\u2019s band sizes'],
  ['market-analysis.html', 'step 0 of 9', 'the market area score\u2019s own progress meter (#pmaProgressSteps: nine calculation steps, js/pma-ui-controller.js); engine code, left as it is'],
  ['deal-market-analysis.html', 'step 0 of 9', 'the same meter, on the page written from market-analysis.html'],
  ['data/policy/', 'process step', 'a town\u2019s own permit process, quoted from its source'],
  ['js/pipeline.js', '', 'the Pipeline has stages; test/step-count-agreement.test.mjs holds its words'],
  ['data/pipeline/', '', 'the same']
];
const notOurs = (rel, around) => NOT_OURS.some(([file, words]) => rel.indexOf(file) === 0 && (!words || around.toLowerCase().indexOf(words) > -1));

let seen = 0;
const named = [];
for (const rel of files) {
  const text = visible(rel, read(rel));
  for (const [re, gi] of PATTERNS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) {
      const around = text.slice(Math.max(0, m.index - 70), m.index + m[0].length + 70).replace(/\s+/g, ' ');
      if (notOurs(rel, around)) continue;
      seen++;
      check(num(m[gi]) === STEPS, rel + ': "' + m[0] + '" but the rail has ' + STEPS + ' steps (\u2026' + around + '\u2026)');
    }
  }
  NAMED.lastIndex = 0;
  let k;
  while ((k = NAMED.exec(text))) {
    const around = text.slice(Math.max(0, k.index - 70), k.index + k[0].length + 70).replace(/\s+/g, ' ');
    if (notOurs(rel, around)) continue;
    named.push(rel);
    check(Number(k[1]) >= 1 && Number(k[1]) <= STEPS, rel + ': "' + k[0] + '" but the rail has ' + STEPS + ' steps (\u2026' + around + '\u2026)');
  }
}
// A page's script re-marks its rail with WorkflowProgress.refreshSteps(id, N) (Codex on #3205): N must be the
// step the page itself says it is (its rail's highlighted item, else its analytics step tag), or the script
// overwrites the corrected rail with an old number.
let refreshes = 0;
for (const rel of files.filter((f) => /\.html$/.test(f) && !f.includes('/'))) {
  const src = read(rel);
  const active = src.match(/class="wf-step wf-step--active"[^>]*data-step="(\d+)"/) || src.match(/<script[^>]*data-step="(\d+)"/);
  const re = /refreshSteps\(\s*'[^']+'\s*,\s*(\d+)/g;
  let r;
  while ((r = re.exec(src))) {
    refreshes++;
    check(active && Number(r[1]) === Number(active[1]),
      rel + ': refreshSteps(\u2026, ' + r[1] + ') but the page is step ' + (active ? active[1] : '(none found)'));
    check(Number(r[1]) >= 1 && Number(r[1]) <= STEPS, rel + ': refreshSteps(\u2026, ' + r[1] + ') is past the rail\u2019s ' + STEPS + ' steps');
  }
}
check(refreshes >= 5, 'the scan found only ' + refreshes + ' refreshSteps calls');

// The scan must reach the text it guards: Home's strip, the menu and the step pages all count or name the steps.
// Home's strip and the stakeholder guide; the third, hna-comparative-analysis.html, moved to the member site on 8 Dec 2026.
check(seen >= 2, 'the scan found only ' + seen + ' step counts; it is not reading the pages');
check(named.length >= 5, 'the scan found only ' + named.length + ' named steps; it is not reading the pages');

console.log(fails.length
  ? 'FAIL step-count (' + (n - fails.length) + ' of ' + n + '):\n  ' + fails.join('\n  ')
  : 'PASS step-count (' + n + ' checks, ' + STEPS + ' steps, ' + seen + ' counts and ' + named.length + ' named steps read in ' + files.length + ' files)');
process.exitCode = fails.length ? 1 : 0;
