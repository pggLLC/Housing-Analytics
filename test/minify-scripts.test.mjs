// Phone speed plan B (paul, 5 Dec 2026): the deploy shrinks dist/ scripts.
// Checks the rules that keep it safe, without needing terser installed:
// what is skipped, that a failed or no-gain shrink ships the file as written,
// that only local names may change, and that the deploy wiring agrees with the build.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MINIFY_OPTIONS, minifySource, shouldMinify, sourceHeader } from '../scripts/lib/minify-scripts.mjs';

// What gets shrunk.
assert.equal(shouldMinify('hub/shell.js'), true);
assert.equal(shouldMinify('js/deal-calculator.js'), true);
assert.equal(shouldMinify('js/vendor/leaflet.js'), false, 'vendor files are not ours to change');
assert.equal(shouldMinify('js/chart.min.js'), false, 'already shrunk');
assert.equal(shouldMinify('data/fred-data.json'), false);
assert.equal(shouldMinify('index.html'), false);

// Only comments, spaces and function-local names may change.
assert.equal(MINIFY_OPTIONS.compress, false, 'no compress rewrites');
assert.equal(MINIFY_OPTIONS.toplevel, false, 'globals shared between scripts keep their names');
assert.equal(MINIFY_OPTIONS.mangle.toplevel, false);
assert.equal(MINIFY_OPTIONS.module, false, 'classic scripts, not modules');

// The header points at the readable source.
// (Built from parts, so the source-URL sweep does not read a made-up commit as a link to check.)
const repo = ['https:', '', 'github.com', 'pggLLC', 'Housing-Analytics', 'blob'].join('/');
assert.equal(sourceHeader('hub/shell.js', 'REF'), `/* Shrunk for speed. Readable source: ${repo}/REF/hub/shell.js */\n`);

const src = 'function add(first, second) {\n  // adds\n  return first + second;\n}\n';
const fake = (code) => ({ minify: async () => ({ code }) });

// A shrink that works is used, header first.
assert.equal(await minifySource(src, fake('function add(n,d){return n+d}'), '/*h*/\n'), '/*h*/\nfunction add(n,d){return n+d}\n');
// A file that will not parse ships as written.
assert.equal(await minifySource(src, { minify: async () => { throw new Error('parse'); } }), null);
// No gain, or empty output, ships as written.
assert.equal(await minifySource(src, fake(src + src)), null);
assert.equal(await minifySource(src, fake('')), null);

// The deploy turns it on, pins terser, and never runs install scripts; the build reads the same names.
const deploy = readFileSync(new URL('../.github/workflows/deploy.yml', import.meta.url), 'utf8');
const build = readFileSync(new URL('../scripts/build-public-site.mjs', import.meta.url), 'utf8');
assert.match(deploy, /COHO_MINIFY: '1'/);
assert.match(deploy, /COHO_TERSER_DIR: \$\{\{ runner\.temp \}\}\/minify/);
assert.match(deploy, /--prefix "\$RUNNER_TEMP\/minify"[^\n]*--ignore-scripts[^\n]*terser@\d+\.\d+\.\d+/);
assert.match(build, /process\.env\.COHO_MINIFY === '1'/);
// Shrinking runs after the sitemap, which reads js/path-resolver.js as text.
assert.ok(build.indexOf('minifyDistScripts(DIST)') > build.indexOf('await generateSitemap();'), 'shrink after the sitemap reads scripts');

console.log('minify-scripts: ok');
