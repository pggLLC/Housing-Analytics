#!/usr/bin/env node
/**
 * The post-merge bot may skip a commit only when nothing a check reads moved.
 *
 * scripts/audit/generated-change-can-wait.mjs lets archive-audit-post-merge.yml
 * leave the commit count, line counts, timestamps and unchecked generated docs
 * for its daily run. If it ever answers "can wait" for a change the two-hourly
 * ci-checks on main reads as committed, main goes red until the next day. So
 * every "can wait" rule here is paired with a change that must land, built
 * from the files as committed, and the page check runs the real injector.
 */

import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  mustLand, parseNameStatus, reinject, SELF_GENERATED, UNCHECKED_DOCS,
} from '../scripts/audit/generated-change-can-wait.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
const text = (obj) => `${JSON.stringify(obj, null, 2)}\n`;

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ✓ ${name}`); }
  catch (e) { failures += 1; console.log(`  ✗ ${name} — ${e.message}`); }
};
const waits = (file, before, after, ctx) => assert.strictEqual(mustLand(file, before, after, ctx), null,
  `${file} should be able to wait`);
const lands = (file, before, after, ctx) => assert.ok(mustLand(file, before, after, ctx),
  `${file} must land, but the check said it can wait`);

console.log('generated-change-can-wait');

const figuresText = read('data/paper/figures.json');
const figures = JSON.parse(figuresText);

/** A numeric figure the paper's drift gate checks, i.e. not in `volatile`. */
function gatedNumber(doc) {
  const vol = doc.volatile || [];
  const hit = (p) => vol.some((v) => p === v || p.startsWith(`${v}.`));
  const walk = (node, p) => {
    if (typeof node === 'number' && !hit(p) && !p.startsWith('unavailable')) return p;
    if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) {
        const found = walk(v, p ? `${p}.${k}` : k);
        if (found) return found;
      }
    }
    return null;
  };
  return walk(doc, '');
}
function setPath(obj, dotted, value) {
  const keys = dotted.split('.');
  let node = obj;
  for (const k of keys.slice(0, -1)) node = node[k];
  node[keys[keys.length - 1]] = value;
}
function getPath(obj, dotted) { return dotted.split('.').reduce((o, k) => o[k], obj); }

/** figures.json as the next merge would leave it: history moved, Colorado did not. */
function nextCommit(doc) {
  const out = JSON.parse(JSON.stringify(doc));
  out.generated_from_commit = 'ffffffffff';
  if (out.methods) out.methods.extracted_at_commit = 'ffffffffff';
  out.repo.total_commits += 7;
  out.repo.last_commit = '2099-01-01';
  return out;
}

test('the probe finds a gated figure to change', () => {
  assert.ok(gatedNumber(figures), 'no numeric figure outside `volatile`: the must-land cases below would be vacuous');
  assert.ok((figures.volatile || []).includes('repo.total_commits'), 'repo.total_commits is no longer volatile');
});

test('figures.json: commit count and hash can wait; a gated figure, or the volatile list, must land', () => {
  waits('data/paper/figures.json', figuresText, text(nextCommit(figures)));
  const gated = nextCommit(figures);
  const p = gatedNumber(figures);
  setPath(gated, p, getPath(gated, p) + 1);
  lands('data/paper/figures.json', figuresText, text(gated));
  const shorter = nextCommit(figures);
  shorter.volatile = shorter.volatile.slice(1);
  lands('data/paper/figures.json', figuresText, text(shorter));
});

test('model-parameters.json: its commit stamp can wait; a parameter must land', () => {
  const before = read('data/paper/model-parameters.json');
  const doc = JSON.parse(before);
  waits('data/paper/model-parameters.json', before, text({ ...doc, extracted_at_commit: 'ffffffffff' }));
  lands('data/paper/model-parameters.json', before, text({ ...doc, ranking: { changed: true } }));
});

test('quarantine-candidates.json: its timestamp can wait; the list must land', () => {
  const before = read('data/audit/quarantine-candidates.json');
  const doc = JSON.parse(before);
  waits('data/audit/quarantine-candidates.json', before, text({ ...doc, generated_at: '2099-01-01T00:00:00.000Z' }));
  lands('data/audit/quarantine-candidates.json', before,
    text({ ...doc, candidates: [...(doc.candidates || []), 'js/invented.js'] }));
});

test('data/_manifest.json: stamps and the job\'s own file sizes can wait; a data file entry must land', () => {
  const before = read('data/_manifest.json');
  const doc = JSON.parse(before);
  const own = doc.files.find((e) => SELF_GENERATED.includes(`data/${e.path}`));
  const other = doc.files.find((e) => !SELF_GENERATED.includes(`data/${e.path}`));
  assert.ok(own && other, 'manifest has no entry to vary');
  const moved = JSON.parse(before);
  moved.meta.generated_at = '2099-01-01T00:00:00.000Z';
  moved.meta.total_size_bytes += 3;
  for (const e of moved.files) e.mtime = '2099-01-01T00:00:00.000Z';
  moved.files.find((e) => e.path === own.path).size_bytes += 3;
  waits('data/_manifest.json', before, text(moved));
  const real = JSON.parse(JSON.stringify(moved));
  real.files.find((e) => e.path === other.path).size_bytes += 1;
  lands('data/_manifest.json', before, text(real));
  const added = JSON.parse(before);
  added.files.push({ ...other, path: 'invented/new-file.json' });
  lands('data/_manifest.json', before, text(added));
});

test('data/manifest.json: its stamp and the job\'s own file sizes can wait; a data file entry must land', () => {
  const before = read('data/manifest.json');
  const doc = JSON.parse(before);
  const other = Object.keys(doc.files).find((f) => !SELF_GENERATED.includes(f));
  const moved = JSON.parse(before);
  moved.generated = '2099-01-01T00:00:00.000000Z';
  moved.files['data/paper/figures.json'].bytes += 2;
  waits('data/manifest.json', before, text(moved));
  const real = JSON.parse(JSON.stringify(moved));
  real.files[other].bytes = (real.files[other].bytes || 0) + 1;
  lands('data/manifest.json', before, text(real));
});

test('the working paper and methods page: new volatile figures can wait; prose or a filled placeholder must land', () => {
  const ctx = { figuresBefore: figuresText };
  const later = text(nextCommit(figures));
  // Since 8 Dec 2026 both pages here are the short public versions (the full text is member code in coho-backend).
  // The short working paper keeps no volatile figure, so a page the new figures leave alone is skipped; at least
  // one page must still carry one, or the case is vacuous.
  let checked = 0;
  for (const page of ['working-paper.html', 'methods.html']) {
    const before = read(page);
    const regenerated = reinject(before, later);
    if (regenerated === before) continue;
    checked++;
    waits(page, before, regenerated, ctx);
    lands(page, before, regenerated.replace('</main>', '<p>An edited sentence.</p></main>'), ctx);
  }
  assert(checked > 0, 'the new commit count changed neither page, so the case is vacuous');
  // A page whose committed copy disagrees with the committed figures is a
  // real change when regeneration fixes it.
  const before = read('working-paper.html');
  const stale = before.replace(/(data-figure="inventory\.counties"[^>]*>)[^<]*/, '$1stale');
  assert.notStrictEqual(stale, before, 'no inventory.counties figure in working-paper.html to make stale');
  lands('working-paper.html', stale, before, ctx);
});

test('unchecked generated docs can wait; any other file must land', () => {
  for (const doc of UNCHECKED_DOCS) waits(doc, 'a\n', 'b\n');
  for (const f of ['AGENTS.md', 'README.md', 'js/data-source-inventory.js', 'data/hna/place-chas.json']) {
    lands(f, 'a\n', 'b\n');
  }
  lands('data/paper/figures.json', '{', '{}');
});

test('no check reads an "unchecked" generated doc', () => {
  // Who may name them: the generator, the weekly docs job, this check, and the
  // link audit that skips the inventory.
  const allowed = new Set([
    'scripts/sync-docs.mjs',
    '.github/workflows/docs-sync.yml',
    'scripts/audit/generated-change-can-wait.mjs',
    'scripts/audit/repo-link-audit.mjs',
    'test/generated-change-can-wait.test.mjs',
  ]);
  for (const doc of UNCHECKED_DOCS) {
    const name = path.basename(doc);
    let hits = '';
    try {
      hits = execFileSync('git', ['grep', '-l', '-F', name, '--', 'test', 'tests', 'scripts', '.github', 'package.json'],
        { cwd: ROOT, encoding: 'utf8' });
    } catch { /* no match */ }
    const readers = hits.split('\n').filter(Boolean).filter((f) => !allowed.has(f));
    assert.deepStrictEqual(readers, [],
      `${doc} is read by ${readers.join(', ')}; a doc a check reads must land after the merge, so take it off UNCHECKED_DOCS`);
  }
});

test('git name-status parsing keeps renames and copies whole', () => {
  const parsed = parseNameStatus('M\0a.json\0R100\0old.md\0new.md\0A\0b.js\0');
  assert.deepStrictEqual(parsed, [
    { status: 'M', file: 'a.json' }, { status: 'R100', file: 'new.md' }, { status: 'A', file: 'b.js' },
  ]);
});

test('the workflow commits everything on its daily run and asks only after a merge', () => {
  const wf = read('.github/workflows/archive-audit-post-merge.yml');
  assert.ok(/^\s{2}schedule:\s*\n\s+-\s*cron:\s*'[^']+'/m.test(wf), 'no daily schedule: what a push run skips would never land');
  assert.ok(/github\.event_name \}\}" = "push" \]\s*\\\s*\n\s*&& node scripts\/audit\/generated-change-can-wait\.mjs/.test(wf),
    'the can-wait check is not limited to push runs, so the daily run could skip too');
});

if (failures) {
  console.log(`  generated-change-can-wait: FAIL (${failures})`);
  process.exit(1);
}
console.log('  generated-change-can-wait: PASS');
