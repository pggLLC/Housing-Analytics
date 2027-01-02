#!/usr/bin/env node
// Exercise real Git/rebase/push in disposable local remotes. Build commands
// are deterministic stubs here; the PR also records an actual CHFA chain run.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'derived-rebase-'));
const helper = fs.readFileSync(path.join(root, 'scripts/commit-with-derived-chain.sh'), 'utf8');
const outputs = [...helper.match(/^PATHS=\(([\s\S]*?)^\)/m)[1].matchAll(/^\s+([A-Za-z][A-Za-z0-9_./-]+)\s*$/gm)].map(m => m[1]);
const dirs = new Set(['data/hna/ranking-scenarios', 'data/hna/jurisdiction-metrics-digest', 'data/jurisdiction-briefs', 'places', 'data/paper']);
// Every chain step must live under a CHAIN_READS path, or update-PR mode would miss a change to it.
const reads = helper.match(/^CHAIN_READS=\(([^)]*)\)/m)[1].trim().split(/\s+/);
{
  const { CHAIN } = await import(path.join(root, 'scripts/rebuild-derived.mjs'));
  for (const step of CHAIN) {
    const file = step.argv.find(a => /\.(mjs|js|py)$/.test(a));
    if (file) assert(reads.some(r => file === r || file.startsWith(r + '/')), `${step.id}: ${file} is not under CHAIN_READS`);
  }
  for (const must of ['data', 'places', 'scripts']) assert(reads.includes(must), must + ' is in CHAIN_READS');
}
function run(cmd, args, cwd, env = process.env, success = true) {
  const r = spawnSync(cmd, args, { cwd, env, encoding: 'utf8' });
  if (success) assert.equal(r.status, 0, `${cmd} ${args.join(' ')}\n${r.stdout}\n${r.stderr}`);
  return r;
}
const git = (cwd, ...args) => run('git', args, cwd).stdout.trim();
const write = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, value); };
try {
  for (const [label, branch, conflict] of [['manifests', 'main', false], ['tail-conflict', 'main', false], ['derived-conflict', 'main', false], ['selected-ref', 'verify-data', false], ['source-conflict', 'main', true], ['keeps-moving', 'main', false], ['keeps-moving-input', 'main', false], ['moved-twice-two-tries', 'main', false], ['moved-twice-recovers', 'main', false], ['push-rejected', 'main', false], ['pr-page-only', 'main', false], ['pr-chain-input', 'main', false], ['direct-page-only', 'main', false]]) {
    // 2026-11-29: the CHFA and ACS refreshes lost two attempts each to PR merges and pushed nothing.
    // keeps-moving*: the branch moves on every rebuild, so all three default tries fail.
    // moved-twice-*: it moves once more during the first retry; a third try recovers, two do not.
    // push-rejected: it moves between the clean rebase and the push.
    // pr-*: update-PR mode (a push to main that opens a PR). A page-only move on main pushes after one
    // chain (1 Jan 2027: queue merges made the permits and CAR rebuilds time out on three); a move in
    // a chain input still rebuilds from the new tip. direct-page-only: outside PR mode it still rebuilds.
    const prMode = label.startsWith('pr-');
    const pageOnly = label.endsWith('page-only');
    const attempts = label === 'moved-twice-two-tries' ? '2' : undefined;
    const failsAfter = { 'keeps-moving': 3, 'keeps-moving-input': 3, 'moved-twice-two-tries': 2 }[label];
    const recoversAt = { 'moved-twice-recovers': 3, 'push-rejected': 3 }[label];
    const dir = path.join(temp, label); fs.mkdirSync(dir);
    const origin = path.join(dir, 'origin.git'), work = path.join(dir, 'work'), peer = path.join(dir, 'peer'), bin = path.join(dir, 'bin');
    fs.mkdirSync(work); fs.mkdirSync(bin);
    git(dir, 'init', '--bare', origin);
    git(work, 'init', '-b', branch); git(work, 'config', 'user.name', 'Test'); git(work, 'config', 'user.email', 'test@example.invalid');
    write(path.join(work, 'scripts/commit-with-derived-chain.sh'), helper);
    for (const output of outputs) write(path.join(work, output, ...(dirs.has(output) ? ['fixture.json'] : [])), 'baseline\n');
    write(path.join(work, 'scripts/push-update-pr.sh'), fs.readFileSync(path.join(root, 'scripts/push-update-pr.sh'), 'utf8'));
    write(path.join(work, 'data/source.json'), '{"value":"before"}\n');
    write(path.join(work, 'data/remote.json'), '{"revision":0}\n');
    git(work, 'add', '.'); git(work, 'commit', '-m', 'baseline'); git(work, 'remote', 'add', 'origin', origin); git(work, 'push', '-u', 'origin', branch);
    git(dir, 'clone', '--branch', branch, origin, peer); git(peer, 'config', 'user.name', 'Test'); git(peer, 'config', 'user.email', 'test@example.invalid');
    for (const name of ['data/_manifest.json', 'data/manifest.json']) write(path.join(peer, name), 'concurrent manifest\n');
    // The tail case moves only the tail, so the chain need not run again.
    if (label !== 'tail-conflict' && !pageOnly) write(path.join(peer, 'data/remote.json'), '{"revision":1}\n');
    if (pageOnly) write(path.join(peer, 'about.html'), 'a page edit on main\n');
    if (label === 'derived-conflict') write(path.join(peer, 'data/hna/ranking-index.json'), 'concurrent derived output\n');
    // 2026-11-04: the BPS rebuild conflicted twice on these, which nearly every commit to main rewrites.
    // data/paper/added.json is new on both sides: an add/add the dropped tail must not carry.
    if (label === 'tail-conflict') for (const name of ['data/paper/fixture.json', 'data/paper/added.json', 'methods.html', 'working-paper.html', 'AGENTS.md']) write(path.join(peer, name), 'concurrent tail\n');
    if (conflict) write(path.join(peer, 'data/source.json'), '{"value":"remote"}\n');
    git(peer, 'add', '.'); git(peer, 'commit', '-m', 'concurrent source and manifest update'); git(peer, 'push');
    const remoteBefore = git(peer, 'rev-parse', 'HEAD');
    write(path.join(work, 'data/source.json'), '{"value":"local"}\n');
    const counter = path.join(dir, 'build-count');
    const generator = `#!${process.execPath}\nconst fs=require('fs'),path=require('path'),cp=require('child_process');\n` +
      `const peer=${JSON.stringify(peer)},label=${JSON.stringify(label)};\n` +
      `const movePeer=(file,value)=>{fs.writeFileSync(path.join(peer,file),value);for(const args of [['add','.'],['commit','-m','another concurrent update'],['push']])cp.execFileSync('git',args,{cwd:peer,stdio:'pipe'});};\n` +
      `if(process.argv.includes('rebuild:derived')){const counter=${JSON.stringify(counter)};const n=Number(fs.existsSync(counter)?fs.readFileSync(counter,'utf8'):0)+1;fs.writeFileSync(counter,String(n));` +
      `if(label.startsWith('keeps-moving') && n>=2)movePeer(label==='keeps-moving'?'data/hna/ranking-index.json':'data/remote.json','newer remote change '+n);` +
      `if(label.startsWith('moved-twice') && n===2)movePeer('data/remote.json','{"revision":2}\\n');}\n` +
      `const pushMark=${JSON.stringify(path.join(dir, 'push-moved'))};\n` +
      `if(label==='push-rejected' && process.argv.includes('scripts/rebuild_manifest.py') && !fs.existsSync(pushMark)){fs.writeFileSync(pushMark,'1');movePeer('data/remote.json','{"revision":2}\\n');}\n` +
      `const write=(p,v)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,v)};\n` +
      `const data=fs.readFileSync('data/source.json','utf8')+fs.readFileSync('data/remote.json','utf8');\n` +
      `if(process.argv.includes('rebuild:derived')) for(const p of ${JSON.stringify(outputs.map(p => dirs.has(p) ? p + '/fixture.json' : p))})write(p,'derived:'+data);\n` +
      `if(process.argv.includes('rebuild:derived'))write('data/paper/added.json','derived:'+data);\n` +
      `if(process.argv.includes('paper:build'))for(const p of ['data/paper/fixture.json','data/paper/added.json','methods.html','working-paper.html'])write(p,'paper:'+data);\n` +
      `if(process.argv.includes('audit:file-manifest'))write('data/_manifest.json','manifest:'+data);\n` +
      `if(process.argv.includes('scripts/rebuild_manifest.py'))write('data/manifest.json','bytes:'+fs.readFileSync('data/_manifest.json','utf8'));\n`;
    for (const name of ['npm', 'python3']) { write(path.join(bin, name), generator); fs.chmodSync(path.join(bin, name), 0o755); }
    write(path.join(bin, 'node'), '#!/bin/sh\nexit 0\n'); fs.chmodSync(path.join(bin, 'node'), 0o755);
    const result = run('bash', ['scripts/commit-with-derived-chain.sh', 'Refresh source and derived data', '--', 'data/source.json'], work,
      { ...process.env, GITHUB_ACTIONS: "false", PATH: bin + path.delimiter + process.env.PATH, DERIVED_COMMIT_BRANCH: branch, GITHUB_OUTPUT: path.join(dir, 'output'), ...(attempts ? { DERIVED_COMMIT_ATTEMPTS: attempts } : {}), DERIVED_COMMIT_PR_MODE: prMode ? 'true' : 'false' }, false);
    const remoteAfter = git(dir, '--git-dir=' + origin, 'rev-parse', 'refs/heads/' + branch);
    const builds = Number(fs.readFileSync(counter, 'utf8'));
    if (conflict || failsAfter) {
      assert.notEqual(result.status, 0, 'an input conflict, or a branch that outruns every try, must fail');
      assert.equal(remoteAfter, git(peer, 'rev-parse', 'HEAD'), 'a failed run must never push the local refresh');
      assert.equal(builds, conflict ? 1 : failsAfter, 'stops after DERIVED_COMMIT_ATTEMPTS tries (default 3)');
    } else {
      assert.equal(result.status, 0, result.stdout + result.stderr);
      const retried = label !== 'tail-conflict' && label !== 'pr-page-only';
      const rev = recoversAt ? 2 : retried && !pageOnly ? 1 : 0;
      assert.equal(builds, recoversAt || (retried ? 2 : 1), recoversAt
        ? 'initial chain plus two retries from the newest tip'
        : retried
        ? 'initial chain plus exactly one retry from the new tip'
        : 'a concurrent paper, inventory or manifest change (or, in update-PR mode, a page change) needs no second chain run');
      if (pageOnly) assert.equal(fs.readFileSync(path.join(work, 'about.html'), 'utf8'), 'a page edit on main\n', 'the page change on main is kept');
      assert.equal(git(work, 'rev-parse', 'HEAD^'), recoversAt ? git(peer, 'rev-parse', 'HEAD') : remoteBefore, 'one input+derived commit follows the remote head');
      assert.equal(remoteAfter, git(work, 'rev-parse', 'HEAD'));
      const files = git(work, 'diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD').split('\n');
      for (const required of ['data/source.json', 'data/hna/ranking-index.json', 'data/_manifest.json', 'data/manifest.json']) assert(files.includes(required), required);
      assert(fs.readFileSync(path.join(work, 'data/hna/ranking-index.json'), 'utf8').includes(`"revision":${rev}`), 'the ranking index is rebuilt from the new tip, not retained from the failed commit');
      assert(fs.readFileSync(path.join(work, 'data/_manifest.json'), 'utf8').includes(`"revision":${rev}`), 'manifest regenerated from rebased tree');
      assert.equal(fs.readFileSync(path.join(work, 'data/manifest.json'), 'utf8'), 'bytes:' + fs.readFileSync(path.join(work, 'data/_manifest.json'), 'utf8'));
      for (const name of ['data/paper/fixture.json', 'data/paper/added.json', 'methods.html', 'working-paper.html']) {
        assert.equal(fs.readFileSync(path.join(work, name), 'utf8'), `paper:{"value":"local"}\n{"revision":${rev}}\n`, name + ' rebuilt from the rebased tree');
        assert(files.includes(name), name + ' is in the pushed commit');
      }
      assert.equal(git(work, 'status', '--porcelain'), '', 'nothing left uncommitted');
    }
    console.log(`derived commit: ${label} PASS (real Git; deterministic build fixture)`);
  }
} finally { fs.rmSync(temp, { recursive: true, force: true }); }
