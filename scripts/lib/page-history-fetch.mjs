// Downloads the old page versions that page dating reads, in a few batched requests.
//
// Page dates (scripts/lib/page-dates.mjs) read each page's old versions, newest first, until its
// visible text changes. The deploy checks out a partial clone (deploy.yml: `filter: blob:none`), so
// most old versions are not on disk, and git would fetch each one alone as it is read: about 880
// requests a build. One failed request stopped the deploy on 30 Dec 2026 ("git cat-file stopped
// before reading every page's history (exit code 128)"). datePages() asks for what each round of
// dating needs, and this module fetches it in one request per round, with retries, before anything
// is read. A full clone has every version already: pageHistoryPrefetcher() returns null and nothing
// is fetched.
import { spawn } from 'node:child_process';

// Waits before the 2nd, 3rd and 4th try of a failed batch.
export const RETRY_WAITS_MS = [5000, 15000, 45000];
// Paths per `git ls-tree` call, to stay far below the OS argument limit.
const PATHS_PER_CALL = 400;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Runs git and resolves with its stdout; rejects with git's own stderr in the message.
export function gitRunner(cwd) {
  return (args, input = null) => new Promise((resolve, reject) => {
    const proc = spawn('git', args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    const out = [];
    let err = '';
    proc.stdout.on('data', (chunk) => out.push(chunk));
    proc.stderr.on('data', (chunk) => { err = (err + chunk).slice(-4000); });
    proc.stdin.on('error', () => { /* git exited before reading stdin; its exit code says why */ });
    proc.on('error', reject);
    proc.on('close', (code, signal) => {
      if (code === 0) return resolve(Buffer.concat(out).toString('utf8'));
      const why = signal ? `signal ${signal}` : `exit code ${code}`;
      const detail = err.trim().split('\n').slice(-3).join(' / ');
      reject(new Error(detail ? `${why}: ${detail}` : why));
    });
    proc.stdin.end(input === null ? '' : input);
  });
}

// The promisor remote's name ("origin") in a partial clone, or null in a full clone. Current git
// marks it remote.<name>.promisor = true; older git wrote extensions.partialClone = <name>.
export async function partialCloneRemote(git) {
  let out;
  try {
    out = await git(['config', '--get-regexp', '^(remote\\..+\\.promisor|extensions\\.partialclone)$']);
  } catch (_) {
    return null; // exit code 1: neither is set, so this is a full clone
  }
  let legacy = null;
  for (const line of out.split('\n')) {
    const promisor = /^remote\.(.+)\.promisor (?:true|yes|on|1)$/i.exec(line.trim());
    if (promisor) return promisor[1];
    const named = /^extensions\.partialclone (.+)$/i.exec(line.trim());
    if (named) legacy = named[1];
  }
  return legacy;
}

// Blob ids already on disk. A partial clone holds only a few thousand objects, so this is quick,
// and it lists only what is local: it never triggers a download.
export async function localBlobs(git) {
  const out = await git(['cat-file', '--batch-all-objects', '--batch-check=%(objectname) %(objecttype)']);
  const ids = new Set();
  for (const line of out.split('\n')) {
    const sp = line.indexOf(' ');
    if (sp > 0 && line.slice(sp + 1) === 'blob') ids.add(line.slice(0, sp));
  }
  return ids;
}

// Blob id of each [commit, path] pair, read from the commits' trees (trees are always on disk in a
// blob:none clone, so this downloads nothing). A path that a commit deleted has no blob: it is
// left out, and the read later reports it missing exactly as it does today.
export async function blobIds(git, pairs) {
  const byCommit = new Map();
  for (const [sha, relPath] of pairs) {
    if (!byCommit.has(sha)) byCommit.set(sha, new Set());
    byCommit.get(sha).add(relPath);
  }
  const ids = new Set();
  for (const [sha, paths] of byCommit) {
    const list = [...paths];
    for (let i = 0; i < list.length; i += PATHS_PER_CALL) {
      const out = await git(['--literal-pathspecs', 'ls-tree', '-z', '--format=%(objecttype) %(objectname)', sha, '--',
        ...list.slice(i, i + PATHS_PER_CALL)]);
      for (const record of out.split('\0')) {
        const [type, id] = record.split(' ');
        if (type === 'blob' && id) ids.add(id);
      }
    }
  }
  return ids;
}

// Calls attempt() until it works, waiting `waits[i]` ms before try i + 2. After the last wait a
// failure stops the build: a page dated from a partial history would be dated wrong.
export async function withRetries(attempt, { waits = RETRY_WAITS_MS, wait = sleep, log = console.warn } = {}) {
  for (let tryNo = 1; ; tryNo++) {
    try {
      return await attempt();
    } catch (error) {
      if (tryNo > waits.length) {
        throw new Error(`Could not download old page versions for page dates after ${tryNo} tries (${error.message}); rerun the build.`);
      }
      const ms = waits[tryNo - 1];
      log(`Page dates: downloading old page versions failed (try ${tryNo} of ${waits.length + 1}: ${error.message}); trying again in ${ms / 1000} s.`);
      await wait(ms);
    }
  }
}

// prefetch(pairs) for datePages(): downloads every blob in `pairs` that is not on disk yet, in one
// request. `stats` counts rounds, requests and blobs for the build log.
export function historyPrefetcher({ git, remote, local, waits, wait, log }) {
  const have = new Set(local);
  const stats = { rounds: 0, requests: 0, blobs: 0 };
  async function prefetch(pairs) {
    stats.rounds++;
    const missing = [...await blobIds(git, pairs)].filter((id) => !have.has(id));
    if (!missing.length) return;
    // The same request git makes for one missing object, given every id at once.
    await withRetries(() => {
      stats.requests++;
      return git(['-c', 'fetch.negotiationAlgorithm=noop', 'fetch', '--quiet', '--no-tags', '--no-write-fetch-head',
        '--recurse-submodules=no', '--filter=blob:none', '--stdin', remote], `${missing.join('\n')}\n`);
    }, { waits, wait, log });
    for (const id of missing) have.add(id);
    stats.blobs += missing.length;
  }
  prefetch.stats = stats;
  return prefetch;
}

// The prefetch for this checkout, or null when it is a full clone (nothing to download).
export async function pageHistoryPrefetcher(cwd, options = {}) {
  const git = options.git || gitRunner(cwd);
  const remote = await partialCloneRemote(git);
  if (!remote) return null;
  return historyPrefetcher({ git, remote, local: await localBlobs(git), ...options });
}
