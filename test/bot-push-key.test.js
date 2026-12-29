#!/usr/bin/env node
// test/bot-push-key.test.js
//
// Main's "Required checks" ruleset (self-updating plan, stop 3) lets only deploy
// keys past, so every job that pushes must set up .github/actions/bot-push-key
// straight after its checkout. That action must do nothing while no key is set,
// and once one is, send pushes over SSH and give every commit the skip-CI marker:
// deploy-key pushes start other workflows, which the built-in token never did.
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const yaml = require('js-yaml');

let passed = 0;
function check(cond, msg) { assert.ok(cond, msg); passed += 1; console.log(`  ✓ ${msg}`); }
const ROOT = path.resolve(__dirname, '..');
const WF_DIR = path.join(ROOT, '.github', 'workflows');
const SETUP = path.join(ROOT, '.github', 'actions', 'bot-push-key', 'setup.sh');
// Every script that pushes, directly or by calling one that does (found, not listed,
// so a new wrapper such as commit-summary-backfill.sh cannot slip by: Codex, #3543).
function pushingScripts() {
  const all = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p); } else if (/\.(sh|js|mjs|cjs|py)$/.test(e.name)) all.push([p, fs.readFileSync(p, 'utf8')]);
    }
  })(path.join(ROOT, 'scripts'));
  const found = new Set(all.filter(([, t]) => /\bgit push\b/.test(t)).map(([p]) => p));
  for (let grew = true; grew;) {
    grew = false;
    for (const [p, t] of all) {
      if (!found.has(p) && [...found].some((q) => t.includes(path.basename(q)))) { found.add(p); grew = true; }
    }
  }
  return [...found].map((p) => path.basename(p));
}
const SCRIPTS = pushingScripts();
const PUSHES = new RegExp(['git push', ...SCRIPTS].map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'));
check(SCRIPTS.includes('commit-summary-backfill.sh') && SCRIPTS.includes('push-data-commit.sh'), `found ${SCRIPTS.length} pushing scripts, wrappers included`);
const MARKER = `[${'skip'} ${'ci'}]`;


// 1. Every pushing job sets the key up right after its checkout.
let jobs = 0;
for (const f of fs.readdirSync(WF_DIR).filter((n) => n.endsWith('.yml'))) {
  const doc = yaml.load(fs.readFileSync(path.join(WF_DIR, f), 'utf8'));
  for (const [name, job] of Object.entries((doc && doc.jobs) || {})) {
    const steps = job.steps || [];
    if (!PUSHES.test(JSON.stringify(steps))) continue;
    jobs += 1;
    const i = steps.findIndex((s) => s.uses === './.github/actions/bot-push-key');
    assert.ok(i > 0, `${f} ${name}: pushes but never sets up the deploy key`);
    assert.ok(String(steps[i - 1].uses || '').startsWith('actions/checkout'), `${f} ${name}: the deploy-key step must follow a checkout`);
    assert.strictEqual(steps[i].with && steps[i].with.key, '${{ secrets.BOT_DEPLOY_KEY }}', `${f} ${name}: key must be secrets.BOT_DEPLOY_KEY`);
    // Only main may read the key: it sits in the data-bots environment, and the job asks for
    // that environment on main only (QA, #3543). Off main the key is empty and the action does nothing.
    const env = job.environment || {};
    assert.strictEqual(env.name, "${{ github.ref == 'refs/heads/main' && 'data-bots' || '' }}", `${f} ${name}: must use the data-bots environment on main only`);
    assert.strictEqual(env.deployment, false, `${f} ${name}: environment must set deployment: false`);
    // Every shell step must at least parse: the probe once shipped with an unclosed quote (QA, #3543).
    for (const st of steps) {
      if (!st.run || (st.shell && !/bash|sh/.test(st.shell))) continue;
      const script = st.run.replace(/\$\{\{[\s\S]*?\}\}/g, 'X');
      try { execFileSync('bash', ['-n'], { input: script, stdio: ['pipe', 'ignore', 'pipe'] }); } catch (e) {
        assert.fail(`${f} ${name} step "${st.name || st.run.slice(0, 40)}": bash cannot parse it: ${String(e.stderr || e.message).trim()}`);
      }
    }
  }
}
check(jobs >= 46, `all ${jobs} pushing jobs set up the deploy key after their checkout, on main only, and their shell steps parse`);

// 2. The marker is built at run time, never written into the action.
const src = fs.readFileSync(SETUP, 'utf8') + fs.readFileSync(path.join(path.dirname(SETUP), 'action.yml'), 'utf8');
check(!src.toLowerCase().includes(MARKER), 'the action never writes the skip-CI marker literally');

// 3. Behaviour, in a scratch repository.
// Leave out this machine's own git settings (URL rewrites and the like).
const GIT_ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_CONFIG_(COUNT|KEY_|VALUE_|PARAMETERS)/.test(k)));
Object.assign(GIT_ENV, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' });
function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-key-'));
  const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8', env: GIT_ENV }).trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'bot@example.com');
  git('config', 'user.name', 'bot');
  git('remote', 'add', 'origin', 'https://example.com/o/r.git');
  return { dir, git };
}
function run(dir, env) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-key-bin-'));
  // A stand-in for `gh api meta`: one host key line.
  fs.writeFileSync(path.join(bin, 'gh'), '#!/bin/sh\necho "ssh-ed25519 AAAAexample"\n', { mode: 0o755 });
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-key-home-'));
  return execFileSync('bash', [SETUP], {
    cwd: dir, encoding: 'utf8',
    env: { ...GIT_ENV, PATH: `${bin}:${process.env.PATH}`, HOME: home, GITHUB_REPOSITORY: 'o/r', CHECKOUT: '.', ...env },
  });
}

{
  const { dir, git } = repo();
  const out = run(dir, { BOT_KEY: '' });
  check(/workflow token/.test(out), 'with no key it says pushes keep the workflow token');
  check(git('remote', 'get-url', '--push', 'origin') === 'https://example.com/o/r.git', 'with no key the push address is unchanged');
  git('commit', '-q', '--allow-empty', '-m', 'data: refresh');
  check(!git('log', '-1', '--format=%B').includes(MARKER), 'with no key commits are left as they are');
}
{
  const { dir, git } = repo();
  run(dir, { BOT_KEY: 'not-a-real-key' });
  check(git('remote', 'get-url', '--push', 'origin') === 'git@github.com:o/r.git', 'with a key pushes go over SSH');
  check(git('remote', 'get-url', 'origin') === 'https://example.com/o/r.git', 'with a key fetches keep the token address');
  check(/IdentitiesOnly=yes/.test(git('config', 'core.sshCommand')) && /StrictHostKeyChecking=yes/.test(git('config', 'core.sshCommand')), 'SSH uses only that key and checks GitHub\'s host key');
  git('commit', '-q', '--allow-empty', '-m', 'data: refresh');
  check(git('log', '-1', '--format=%B').includes(MARKER), 'with a key every commit carries the skip-CI marker');
  git('commit', '-q', '--allow-empty', '--amend', '--no-edit');
  const body = git('log', '-1', '--format=%B');
  check(body.split(MARKER).length === 2, 'amending does not add the marker twice');
  git('checkout', '-q', '-b', 'claude/some-branch');
  git('commit', '-q', '--allow-empty', '-m', 'data: helper pushes HEAD:main from a named branch');
  check(git('log', '-1', '--format=%B').includes(MARKER), 'a main-bound commit made on a named branch still carries the marker');
  execFileSync('git', ['commit', '-q', '--allow-empty', '-m', 'docs: sync'], { cwd: dir, env: { ...GIT_ENV, BOT_PR_BRANCH: '1' } });
  check(!git('log', '-1', '--format=%B').includes(MARKER), 'a commit for a bot PR branch carries no marker (a squash merge would skip main\'s deploy)');
  git('checkout', '-q', '--detach');
  execFileSync('git', ['commit', '-q', '--allow-empty', '-m', 'data: to a branch'], { cwd: dir, env: { ...GIT_ENV, DATA_COMMIT_BRANCH: 'feature' } });
  check(!git('log', '-1', '--format=%B').includes(MARKER), 'a data commit bound for a branch other than main carries no marker');
  git('checkout', '-q', 'main');
  git('commit', '-q', '--allow-empty', '-m', 'data: to main');
  check(git('log', '-1', '--format=%B').includes(MARKER), 'a commit on main carries the marker');
}

console.log(`bot-push-key: all ${passed} checks pass`);
