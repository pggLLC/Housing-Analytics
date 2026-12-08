#!/usr/bin/env node
/**
 * Can the post-merge regeneration wait for the daily run?
 *
 * archive-audit-post-merge.yml regenerates the working paper, the manifests
 * and the generated docs after every merge to main. Most of what that changes
 * moves on nearly every commit, whatever the commit was: the commit count and
 * hash, line counts, file sizes in the generated docs, and the generated_at /
 * mtime stamps. Committing that after every merge made about a third of main's
 * history "Automated quarantine, audit, and documentation after merge", and
 * each of those commits dispatched one more Pages deploy.
 *
 * Some of what it regenerates must land right away, because the two-hourly
 * ci-checks run on main verifies it as committed without regenerating it: the
 * README/AGENTS.md inventory line, the data manifests' entries for data files,
 * every gated figure in the working paper, js/data-source-inventory.js. Those
 * still commit after the merge, exactly as before.
 *
 * This decides, for the changes staged in the index, whether ALL of them are
 * of the first kind. If so the push-triggered run does not commit and the
 * daily scheduled run carries them. Anything this file does not positively
 * recognise as able to wait counts as needing a commit, so the failure mode is
 * "commits as before".
 *
 * Can wait:
 *   - data/paper/figures.json: the paths the generator lists in `volatile`
 *     (repository history, line counts, test-file count) and the commit stamps
 *   - data/paper/model-parameters.json: its commit stamp
 *   - data/audit/quarantine-candidates.json: its generated_at
 *   - data/_manifest.json, data/manifest.json: generated stamps, mtimes, the
 *     total size, and the sizes of the files this job itself generates
 *   - UNCHECKED_DOCS: generated for people; no test or workflow reads them
 *   - working-paper.html, methods.html: only if putting the committed
 *     figures back into the regenerated page gives the committed page exactly
 *
 *   node scripts/audit/generated-change-can-wait.mjs
 *     exit 0  every staged change can wait (do not commit now)
 *     exit 1  something must land now, or nothing is staged (commit as usual)
 *     exit 2  could not decide (treat as must land)
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Files this job writes itself; their sizes in the manifests follow from their content. */
export const SELF_GENERATED = [
  'data/paper/figures.json',
  'data/paper/model-parameters.json',
  'data/audit/quarantine-candidates.json',
  'data/_manifest.json',
  'data/manifest.json',
];

/**
 * Docs scripts/sync-docs.mjs writes for people to read. No test and no
 * workflow other than the two that regenerate them reads them, so they may
 * lag main by up to a day. test/generated-change-can-wait.test.mjs fails if a
 * check starts reading one; take it off this list then.
 */
export const UNCHECKED_DOCS = [
  'docs/GENERATED-INVENTORY.md',
  'docs/DATA_SOURCES_TABLE.md',
  'docs/SITE-DESIGN-AUDIT.md',
  'docs/data-architecture.md',
  'docs/data-sources-audit.md',
  'docs/implementation-status.md',
];

const STAMP_KEYS = new Set(['generated_from_commit', 'extracted_at_commit']);

function clone(value) { return JSON.parse(JSON.stringify(value)); }

/** Delete "a.b.c" from obj, if present. */
function deletePath(obj, dotted) {
  const keys = dotted.split('.');
  let node = obj;
  for (let i = 0; i < keys.length - 1; i += 1) {
    if (node == null || typeof node !== 'object') return;
    node = node[keys[i]];
  }
  if (node != null && typeof node === 'object') delete node[keys[keys.length - 1]];
}

/** Remove the commit stamps wherever they sit. */
function dropStamps(node) {
  if (Array.isArray(node)) { node.forEach(dropStamps); return node; }
  if (node && typeof node === 'object') {
    for (const key of Object.keys(node)) {
      if (STAMP_KEYS.has(key)) delete node[key];
      else dropStamps(node[key]);
    }
  }
  return node;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function figuresNormal(doc, volatile) {
  const out = dropStamps(clone(doc));
  for (const p of volatile) deletePath(out, p);
  delete out.volatile; // compared on its own: changing the list must land
  return out;
}

function dataManifestNormal(doc) {
  const out = clone(doc);
  if (out.meta) { delete out.meta.generated_at; delete out.meta.total_size_bytes; }
  for (const entry of out.files || []) {
    delete entry.mtime;
    if (SELF_GENERATED.includes(`data/${entry.path}`)) delete entry.size_bytes;
  }
  return out;
}

function manifestNormal(doc) {
  const out = clone(doc);
  delete out.generated;
  for (const [file, entry] of Object.entries(out.files || {})) {
    if (SELF_GENERATED.includes(file) && entry && typeof entry === 'object') delete entry.bytes;
  }
  return out;
}

/** Put the committed figures back into a regenerated page, with the real injector. */
export function reinject(stagedHtml, committedFiguresText) {
  const dir = mkdtempSync(path.join(tmpdir(), 'coho-can-wait-'));
  try {
    const page = path.join(dir, 'page.html');
    const figures = path.join(dir, 'figures.json');
    writeFileSync(page, stagedHtml);
    writeFileSync(figures, committedFiguresText);
    execFileSync(process.execPath, [path.join(ROOT, 'scripts/paper/inject-paper-figures.mjs')], {
      cwd: ROOT,
      env: { ...process.env, PAPER_PAGE: page, PAPER_FIGURES: figures },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    return readFileSync(page, 'utf8');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Why must the change from `before` to `after` in `file` land now?
 * Returns null when it can wait, or a short reason when it cannot.
 * `ctx.figuresBefore` is the committed data/paper/figures.json text, which the
 * page check needs.
 */
export function mustLand(file, before, after, ctx = {}) {
  if (UNCHECKED_DOCS.includes(file)) return null;
  try {
    switch (file) {
      case 'data/paper/figures.json': {
        const a = JSON.parse(before);
        const b = JSON.parse(after);
        if (!same(a.volatile, b.volatile)) return 'the volatile list itself changed';
        const vol = b.volatile || [];
        return same(figuresNormal(a, vol), figuresNormal(b, vol)) ? null : 'a gated figure changed';
      }
      case 'data/paper/model-parameters.json':
        return same(dropStamps(JSON.parse(before)), dropStamps(JSON.parse(after))) ? null : 'a model parameter changed';
      case 'data/audit/quarantine-candidates.json': {
        const a = JSON.parse(before);
        const b = JSON.parse(after);
        delete a.generated_at; delete b.generated_at;
        return same(a, b) ? null : 'the quarantine candidates changed';
      }
      case 'data/_manifest.json':
        return same(dataManifestNormal(JSON.parse(before)), dataManifestNormal(JSON.parse(after)))
          ? null : 'a data file entry changed';
      case 'data/manifest.json':
        return same(manifestNormal(JSON.parse(before)), manifestNormal(JSON.parse(after)))
          ? null : 'a data file entry changed';
      case 'working-paper.html':
      case 'methods.html': {
        if (ctx.figuresBefore == null) return 'no committed figures to check the page against';
        const restored = (ctx.reinject || reinject)(after, ctx.figuresBefore);
        return restored === before ? null : 'the page changed beyond its volatile figures';
      }
      default:
        return 'not a file this check knows';
    }
  } catch (e) {
    return `could not compare (${e.message})`;
  }
}

/** Parse `git diff --name-status -z` output into [{ status, file }]. */
export function parseNameStatus(raw) {
  const parts = raw.split('\0').filter(Boolean);
  const out = [];
  for (let i = 0; i < parts.length;) {
    const status = parts[i];
    const paths = /^[RC]/.test(status) ? 2 : 1;
    out.push({ status, file: parts[i + paths] });
    i += 1 + paths;
  }
  return out;
}

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
}

function main() {
  const changes = parseNameStatus(git(['diff', '--cached', '--name-status', '-z']));
  if (!changes.length) { console.log('Nothing staged.'); return 1; }
  const show = (spec) => { try { return git(['show', spec]); } catch { return null; } };
  const ctx = { figuresBefore: show('HEAD:data/paper/figures.json') };
  let land = 0;
  for (const { status, file } of changes) {
    let why;
    if (status !== 'M') why = `status ${status}`;
    else {
      const before = show(`HEAD:${file}`);
      const after = show(`:${file}`);
      why = before == null || after == null ? 'could not read both versions' : mustLand(file, before, after, ctx);
    }
    if (why) land += 1;
    console.log(`${why ? 'must land' : 'can wait '} ${file}${why ? ` (${why})` : ''}`);
  }
  if (land) { console.log(`${land} of ${changes.length} changed file(s) must land now.`); return 1; }
  console.log(`All ${changes.length} changed file(s) can wait for the daily run.`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let code;
  try { code = main(); } catch (e) { console.error(e.message); code = 2; }
  process.exit(code);
}
