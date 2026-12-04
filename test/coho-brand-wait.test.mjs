// js/components/coho-brand.js: a stalled logo request never holds up a download (Codex P2, #3202).
// ready() resolves after its wait even when the helper was already loaded and both logo fetches hang,
// the file is then made with the name in words, and a logo that arrives later is kept for the next file.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = fs.readFileSync(path.join(ROOT, 'js/components/coho-brand.js'), 'utf8');

function load(fetchImpl) {
  const timers = [];
  const ctx = { fetch: fetchImpl, setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, Promise, String, Array, Object, Math, Date };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  return { B: ctx.CohoBrand, timers };
}

test('both logo requests hang: ready() still resolves once its wait runs out, with no logo', async () => {
  const { B, timers } = load(() => new Promise(() => {}));
  let done = false;
  const p = B.ready().then((im) => { done = true; return im; });
  await new Promise((r) => setImmediate(r));
  assert.equal(done, false, 'nothing resolves before the wait');
  const wait = timers.find((t) => t.ms >= 1000 && t.ms <= 5000);
  assert.ok(wait, 'ready() sets a wait of at most 5 seconds');
  wait.fn();
  const im = await p;
  assert.equal(done, true);
  assert.equal(im.logo, null, 'no logo: the file names COHO Analytics in words');
  assert.equal(B.ready(), B.ready(), 'later downloads reuse the finished wait instead of waiting again');
});

test('a fast logo request resolves ready() with the pictures, before the wait', async () => {
  const blob = { type: 'image/jpeg' };
  const ctxFileReader = class { readAsDataURL() { this.result = 'data:image/jpeg;base64,AAAA'; setImmediate(() => this.onload()); } };
  const { B } = (() => {
    const timers = [];
    const ctx = { fetch: () => Promise.resolve({ ok: true, blob: () => Promise.resolve(blob) }), FileReader: ctxFileReader, setTimeout: (fn, ms) => { timers.push({ fn, ms }); }, Promise, String, Array, Object, Math, Date };
    ctx.globalThis = ctx; vm.createContext(ctx); vm.runInContext(SRC, ctx);
    return { B: ctx.CohoBrand };
  })();
  const im = await B.ready();
  assert.equal(im.logo, 'data:image/jpeg;base64,AAAA');
  assert.equal(im.mark, 'data:image/jpeg;base64,AAAA');
});
