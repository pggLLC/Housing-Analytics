#!/usr/bin/env node
/**
 * url-health-rolling.mjs — the running list of links that stay broken.
 *
 * The weekly sweep (url-health-sweep.mjs) files an issue only for links that
 * worked last week and broke this week. A link that was broken from the day it
 * was added never shows up there, and by Dec 2026 105 links had never opened.
 *
 * This script reads data/url-health.json and lists every link that has failed
 * two or more sweeps in a row (status broken or timeout), and that a file in
 * the repo still uses. For each link it names the file and, for JSON files,
 * the top-level key (for local-resources.json that is the place, such as
 * place:0873825). The weekly workflow puts the result in one standing issue
 * labelled url-health-rolling, so the Monday sweep can turn it into a fix PR.
 *
 * Bot blocks (auth, ratelimit) are left out: they open in a real browser.
 *
 * Usage:
 *   node scripts/audit/url-health-rolling.mjs            # markdown to stdout
 *   node scripts/audit/url-health-rolling.mjs --json     # JSON to stdout
 *   ... --health <file>   read another health cache (tests use a fixture)
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sanitizeExtractedUrl } from './url-health-policy.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const MIN_FAILS = 2;
const FAILING = new Set(['broken', 'timeout']);

async function readJson(rel) {
  try { return JSON.parse(await fs.readFile(path.join(ROOT, rel), 'utf8')); } catch (_) { return null; }
}

async function listFiles(dir, ext) {
  try {
    const names = await fs.readdir(path.join(ROOT, dir));
    return names.filter((n) => n.endsWith(ext)).map((n) => path.posix.join(dir, n));
  } catch (_) { return []; }
}

async function listMarkdown(dir) {
  const out = [];
  let entries = [];
  try { entries = await fs.readdir(path.join(ROOT, dir), { withFileTypes: true }); } catch (_) { return out; }
  for (const e of entries) {
    const rel = path.posix.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await listMarkdown(rel)));
    else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) out.push(rel);
  }
  return out;
}

// Which files (and top-level JSON keys) hold each url.
async function whereUsed() {
  const where = new Map();
  // Same key the sweep stores: sanitizeExtractedUrl, then drop the #hash
  // (normalizeUrl in url-health-sweep.mjs). A url in backticks or followed by
  // punctuation would otherwise never match its health record.
  const add = (raw, label) => {
    const cleaned = sanitizeExtractedUrl(raw);
    if (!cleaned) return;
    let url = cleaned;
    try { const u = new URL(cleaned); u.hash = ''; url = u.toString(); } catch (_) {}
    if (!where.has(url)) where.set(url, new Set());
    where.get(url).add(label);
  };
  const jsonFiles = [
    'data/hna/local-resources.json',
    'data/hna/local-studies-additions.json',
    ...(await listFiles('data/policy', '.json')),
    ...(await listFiles('data/deals', '.json')),
  ];
  const urlRx = /https?:\/\/[^\s"'<>)\]]+/g;
  for (const rel of jsonFiles) {
    const data = await readJson(rel);
    if (!data || typeof data !== 'object') continue;
    const entries = Array.isArray(data) ? data.map((v, i) => [String(i), v]) : Object.entries(data);
    for (const [key, val] of entries) {
      const text = JSON.stringify(val) || '';
      for (const u of text.match(urlRx) || []) add(u, rel + ' → ' + key);
    }
  }
  // The same scope url-health-sweep.mjs monitors: root HTML and docs/**/*.md.
  const textFiles = [...(await listFiles('.', '.html')), ...(await listMarkdown('docs'))];
  for (const rel of textFiles) {
    const text = await fs.readFile(path.join(ROOT, rel), 'utf8').catch(() => '');
    for (const u of text.match(urlRx) || []) add(u, rel);
  }
  return where;
}

async function main() {
  const hi = process.argv.indexOf('--health');
  const healthPath = hi > 0 ? path.resolve(process.argv[hi + 1]) : path.join(ROOT, 'data/url-health.json');
  let health = null;
  try { health = JSON.parse(await fs.readFile(healthPath, 'utf8')); } catch (_) {}
  if (!health || !health.byUrl) throw new Error(healthPath + ' has no byUrl');
  const where = await whereUsed();
  const rows = [];
  for (const [url, r] of Object.entries(health.byUrl)) {
    if (!FAILING.has(r.status) || (r.consecutiveFailures || 0) < MIN_FAILS) continue;
    const used = where.get(url);
    if (!used) continue; // no longer used anywhere: nothing to fix
    rows.push({
      url,
      status: r.status,
      httpStatus: r.httpStatus || null,
      weeksFailing: r.consecutiveFailures,
      lastOkAt: r.lastOkAt ? r.lastOkAt.slice(0, 10) : 'never',
      usedIn: [...used].sort(),
    });
  }
  rows.sort((a, b) => b.weeksFailing - a.weeksFailing || a.url.localeCompare(b.url));

  if (process.argv.includes('--json')) {
    process.stdout.write(JSON.stringify({
      sweptAt: health.lastSweepAt,
      inspected: Object.keys(health.byUrl).length,
      urlsInFiles: where.size,
      count: rows.length,
      rows,
    }, null, 2) + '\n');
    return;
  }
  const date = String(health.lastSweepAt || '').slice(0, 10);
  const never = rows.filter((r) => r.lastOkAt === 'never').length;
  const out = [
    `**${rows.length}** link(s) still used on the site have failed ${MIN_FAILS} or more weekly sweeps in a row (sweep of ${date}). ${never} of them have never opened.`,
    '',
    'This list is rewritten every Friday. A link drops off once it opens again or no file uses it.',
    'The Monday stale sweep fixes these in one PR: find the page on the owner\'s own site (its menu, not a guessed path), replace the link, or remove it when the page is gone.',
    '',
    '| Link | Status | Weeks failing | Last opened | Used in |',
    '|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.url} | ${r.status}${r.httpStatus ? ' ' + r.httpStatus : ''} | ${r.weeksFailing} | ${r.lastOkAt} | ${r.usedIn.map((u) => '`' + u + '`').join('<br>')} |`),
    '',
    'Bot blocks (403, 429) are left out: they open in a real browser. A false alarm goes in `ALLOW_LIST` in `scripts/audit/url-health-sweep.mjs`.',
    '',
    '_Kept up to date by `.github/workflows/url-health-weekly.yml` with `scripts/audit/url-health-rolling.mjs`._',
  ];
  process.stdout.write(out.join('\n') + '\n');
}

main().catch((e) => { console.error(e.message); process.exit(1); });
