// Shrinks the public site's scripts in dist/ so phones download about a third less
// (phone speed plan B, paul 5 Dec 2026). The repo keeps the readable source and every
// test runs on it; only the deployed copy is shrunk.
//
// Safe by design:
// - Comments and spaces go, and names local to a function are shortened. Nothing else:
//   no "compress" rewrites, and top-level names (the globals pages and other scripts
//   share) are never touched.
// - A file that fails to parse, or would not get smaller, ships as it is.
// - Each shrunk file starts with a one-line pointer to its readable source.
//
// Runs only when COHO_MINIFY=1 (the deploy sets it). Terser comes from COHO_TERSER_DIR,
// a folder the deploy installs it into, so the repo's own dependencies stay untouched.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

// Already shrunk, or not ours to change.
const SKIP = [/\.min\.js$/, /(^|\/)vendor\//, /(^|\/)node_modules\//];

export const MINIFY_OPTIONS = Object.freeze({
  compress: false,
  mangle: { toplevel: false, safari10: true },
  format: { comments: false, ascii_only: false },
  ecma: 2020,
  module: false,
  toplevel: false
});

export function shouldMinify(relPath) {
  const p = relPath.split(path.sep).join('/');
  return p.endsWith('.js') && !SKIP.some((re) => re.test(p));
}

export function loadTerser(dir = process.env.COHO_TERSER_DIR) {
  const req = createRequire(path.join(dir ? path.resolve(dir) : process.cwd(), 'noop.js'));
  return req('terser');
}

export function sourceHeader(relPath, ref) {
  const p = relPath.split(path.sep).join('/');
  return `/* Shrunk for speed. Readable source: https://github.com/pggLLC/Housing-Analytics/blob/${ref}/${p} */\n`;
}

// Returns the shrunk text, or null when the file should ship as it is.
export async function minifySource(source, terser, header = '') {
  let out;
  try {
    out = (await terser.minify(source, MINIFY_OPTIONS)).code;
  } catch (_) {
    return null;
  }
  if (typeof out !== 'string' || !out.length) return null;
  const text = header + out + '\n';
  return text.length < source.length ? text : null;
}

async function listJs(root, rel = '') {
  const found = [];
  for (const entry of await readdir(path.join(root, rel), { withFileTypes: true })) {
    const childRel = path.join(rel, entry.name);
    if (entry.isDirectory()) found.push(...await listJs(root, childRel));
    else if (entry.isFile() && shouldMinify(childRel)) found.push(childRel);
  }
  return found;
}

export async function minifyDistScripts(dist, { ref = process.env.GITHUB_SHA || 'main', terser = loadTerser() } = {}) {
  const files = await listJs(dist);
  let before = 0;
  let after = 0;
  let shrunk = 0;
  const kept = [];
  for (const rel of files) {
    const abs = path.join(dist, rel);
    const source = await readFile(abs, 'utf8');
    const text = await minifySource(source, terser, sourceHeader(rel, ref));
    before += source.length;
    if (text === null) {
      after += source.length;
      kept.push(rel);
      continue;
    }
    await writeFile(abs, text);
    after += text.length;
    shrunk++;
  }
  return { files: files.length, shrunk, kept, before, after };
}
