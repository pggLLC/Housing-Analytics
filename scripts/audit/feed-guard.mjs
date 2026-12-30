#!/usr/bin/env node
// Feed guard: a data bot's last check before it commits (self-updating plan, stop 2;
// paul 28 Dec 2026, "do the self-updating plan with the fixes").
//
// The defect it exists for: a fetch that got nothing still passed and stamped the data
// as refreshed. On 28 Dec 2026 the news fetch got 503/429 on all 32 searches, found 0
// stories, passed, and marked policy_briefs.json refreshed that day (fixed for news in
// #3522). This applies the same rule to every feed listed in scripts/audit/feed-guard.json:
//
//   1. Nothing fetched fails: a count of zero, or below the rule's min.
//   2. No fake freshness: because the guard fails before anything is committed, a
//      failed fetch never lands a new "updated" date. (A fetch that succeeded and found
//      the same content is the source confirming nothing changed, which is allowed.)
//   3. No silent shrink: a count down by more than maxDrop from the copy on main fails.
//   4. Sane values: a ranges entry outside its bounds fails.
//   5. No older vintage: a rule's vintage path (e.g. meta.dataset "2024/acs/acs5") must not
//      name an earlier year than the copy on main, and every sameYear path (e.g.
//      counties.*.acs_year) must equal it. On 29 Dec 2026 a Census timeout on ACS 2024 made the
//      data refresh fall back to 2023 and overwrite data/co-county-demographics.json.
//   A rule may name allowZeroWhen ("len:<path>"): when that count is above zero the
//   source has confirmed an empty result, and a count of zero passes.
//
// A failure exits 1 with one ::error line per problem, so the workflow goes red and the
// health inbox (scripts/monitoring/site-health.mjs) lists it. Nothing is written: the
// runner is thrown away, and main keeps the last good file.
//
// Usage: node scripts/audit/feed-guard.mjs [--rules <file>] [--base <git ref>] -- <path>...
//   Paths with no rule pass. --base defaults to HEAD (the copy on main before this run).
//   Exit 0 all pass, 1 a feed failed, 2 bad usage or a broken rules file.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_RULES = path.join(HERE, 'feed-guard.json');

function get(obj, dotted) {
  if (!dotted) return obj;
  let cur = obj;
  for (const k of dotted.split('.')) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = cur[k];
  }
  return cur;
}

/** Count the items a rule's "keys:<path>" or "len:<path>" names, or null when it can't. */
export function countOf(doc, spec, where) {
  const m = /^(keys|len):(.*)$/.exec(spec || '');
  if (!m) throw new Error(`bad count spec "${spec}" (use keys:<path> or len:<path>)`);
  const target = get(doc, m[2]);
  let items;
  if (m[1] === 'keys') {
    if (!target || typeof target !== 'object' || Array.isArray(target)) return null;
    items = Object.values(target);
  } else {
    if (!Array.isArray(target)) return null;
    items = target;
  }
  if (where && where.field) {
    const allowed = new Set(where.in || []);
    items = items.filter((it) => it && typeof it === 'object' && allowed.has(it[where.field]));
  }
  return items.length;
}

function checkCount(label, newDoc, oldDoc, rule) {
  const problems = [];
  const n = countOf(newDoc, rule.count, rule.countWhere);
  if (n == null) {
    problems.push(`${label}: ${rule.count} is missing or the wrong shape`);
    return problems;
  }
  // A confirmed empty result is not "got nothing": allowZeroWhen names a count that the
  // source fills only when it answered (Polymarket lists settled markets in
  // dropped_settled when every curated market has resolved; Codex, #3536).
  const confirmedEmpty = rule.allowZeroWhen && (countOf(newDoc, rule.allowZeroWhen) || 0) > 0;
  if (n === 0 && confirmedEmpty) return problems;
  if (n === 0) problems.push(`${label}: ${rule.count} is 0, so the fetch got nothing`);
  else if (typeof rule.min === 'number' && n < rule.min) {
    problems.push(`${label}: ${rule.count} is ${n}, below the minimum of ${rule.min}`);
  }
  if (oldDoc && typeof rule.maxDrop === 'number') {
    const was = countOf(oldDoc, rule.count, rule.countWhere);
    if (was && n < was * (1 - rule.maxDrop)) {
      const pct = Math.round((1 - n / was) * 100);
      problems.push(`${label}: ${rule.count} fell from ${was} to ${n} (${pct}%), more than the ${Math.round(rule.maxDrop * 100)}% allowed`);
    }
  }
  return problems;
}

/** The first four-digit year in a value ("2024/acs/acs5" -> 2024, 2024 -> 2024), or null. */
export function yearOf(v) {
  const m = /(?:^|\D)((?:19|20)\d{2})(?:\D|$)/.exec(String(v == null ? '' : v));
  return m ? Number(m[1]) : null;
}

/** Values at a dotted path where a "*" segment stands for every key or item. */
function valuesAt(doc, dotted) {
  let cur = [doc];
  for (const k of dotted.split('.')) {
    const next = [];
    for (const c of cur) {
      if (c == null || typeof c !== 'object') continue;
      if (k === '*') next.push(...Object.values(c));
      else next.push(c[k]);
    }
    cur = next;
  }
  return cur;
}

function checkVintage(file, newDoc, oldDoc, v) {
  const problems = [];
  const now = yearOf(get(newDoc, v.path));
  if (now == null) {
    problems.push(`${file}: ${v.path} names no year`);
    return problems;
  }
  const was = oldDoc ? yearOf(get(oldDoc, v.path)) : null;
  if (was != null && now < was) problems.push(`${file}: ${v.path} went back from ${was} to ${now}; keep the newer file`);
  for (const p of v.sameYear || []) {
    const off = valuesAt(newDoc, p).filter((x) => yearOf(x) !== now);
    if (off.length) problems.push(`${file}: ${off.length} value(s) at ${p} are not ${now}`);
  }
  return problems;
}

/** Every problem with one feed file, as plain sentences. Empty means it passes. */
export function checkFeed(file, newDoc, oldDoc, rule) {
  const problems = [...checkCount(file, newDoc, oldDoc, rule)];
  for (const extra of rule.also || []) problems.push(...checkCount(file, newDoc, oldDoc, extra));
  if (rule.vintage) problems.push(...checkVintage(file, newDoc, oldDoc, rule.vintage));
  for (const r of rule.ranges || []) {
    const v = get(newDoc, r.path);
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      problems.push(`${file}: ${r.path} is not a number (${JSON.stringify(v)})`);
    } else if ((typeof r.min === 'number' && v < r.min) || (typeof r.max === 'number' && v > r.max)) {
      problems.push(`${file}: ${r.path} is ${v}, outside ${r.min} to ${r.max}`);
    }
  }
  return problems;
}

function readAtRef(ref, file, cwd) {
  try {
    const text = execFileSync('git', ['show', `${ref}:${file}`], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 512 * 1024 * 1024 });
    return JSON.parse(text);
  } catch {
    return null; // new file, or not JSON on main: no shrink comparison
  }
}

export function run(argv, { cwd = process.cwd(), log = console.log, err = console.error } = {}) {
  let rulesFile = DEFAULT_RULES;
  let base = 'HEAD';
  const files = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--rules') rulesFile = argv[++i];
    else if (a === '--base') base = argv[++i];
    else if (a === '--') files.push(...argv.slice(i + 1)), (i = argv.length);
    else files.push(a);
  }
  let rules;
  try {
    rules = JSON.parse(fs.readFileSync(rulesFile, 'utf8')).rules;
    if (!rules || typeof rules !== 'object') throw new Error('no "rules" object');
  } catch (e) {
    err(`::error::feed-guard: cannot read ${rulesFile}: ${e.message}`);
    return 2;
  }
  const norm = (p) => path.relative(cwd, path.resolve(cwd, p)).split(path.sep).join('/');
  let failed = 0;
  let checked = 0;
  for (const raw of files) {
    const file = norm(raw);
    const rule = rules[file];
    if (!rule) continue;
    checked += 1;
    let newDoc;
    try {
      newDoc = JSON.parse(fs.readFileSync(path.join(cwd, file), 'utf8'));
    } catch (e) {
      err(`::error file=${file}::feed-guard: ${file} is missing or not valid JSON (${e.message})`);
      failed += 1;
      continue;
    }
    const problems = checkFeed(file, newDoc, readAtRef(base, file, cwd), rule);
    if (problems.length) {
      failed += 1;
      for (const p of problems) err(`::error file=${file}::feed-guard: ${p}. Nothing was committed; main keeps the last good file.`);
    } else {
      log(`feed-guard: ${file} passes`);
    }
  }
  log(`feed-guard: ${checked} guarded file(s) checked, ${failed} failed`);
  return failed ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(run(process.argv.slice(2)));
}
