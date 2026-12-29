#!/usr/bin/env node
// Methods drift check (paul, 28 Dec 2026, "build the methods drift check").
//
// Methods is held to the code by scripts/paper/methods-spec-sources.json. Nothing held the papers, briefs and guides
// to Methods: the 28 Dec audit found the full and short Methods still describing the old town split, the member
// white paper naming retired presets, and a member brief on a replaced CHAS release. This finds three things:
//
//   1. retired words: a phrase in rules.json retired_phrases, anywhere but Methods section 16 or a dated note;
//   2. old data years: a source named with an older release than the one the site uses now;
//   3. due records: a research journal entry whose depends_on_methods sections changed after it was last
//      verified, more than GRACE_DAYS ago.
//
//   node scripts/audit/method-drift/check.mjs [ROOT]     prints findings, exits 1 if any
//
// coho-backend runs scan() on the member pages and member briefs with this same rules file.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const RULES_PATH = path.join(HERE, 'rules.json');
export const GRACE_DAYS = 7;

export function loadRules(file = RULES_PATH) { return JSON.parse(fs.readFileSync(file, 'utf8')); }

// Visible text of an HTML page or the strings of a JSON file, with Methods section 16 taken out.
export function textOf(file, raw) {
  if (file.endsWith('.json')) {
    const out = [];
    const walk = (v) => {
      if (typeof v === 'string') out.push(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(JSON.parse(raw));
    return out.join(' \n ');
  }
  let s = raw.replace(/<script\b[\s\S]*?<\/script[^>]*>|<style\b[\s\S]*?<\/style[^>]*>|<!--[\s\S]*?--!?>/gi, ' ');
  s = s.replace(/<section[^>]*aria-labelledby="m-retired"[\s\S]*?<\/section>/i, ' ');
  s = s.replace(/<[^>]+>/g, ' ');
  const ent = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '\u2019', lsquo: '\u2018',
    ldquo: '\u201c', rdquo: '\u201d', ndash: '\u2013', mdash: '\u2014', middot: '\u00b7', hellip: '\u2026' };
  s = s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
    return ent[e.toLowerCase()] ?? m;
  });
  return s.replace(/\s+/g, ' ');
}

function globFiles(root, glob) {
  const dir = path.join(root, path.dirname(glob));
  if (!fs.existsSync(dir)) return [];
  const re = new RegExp('^' + path.basename(glob).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
  return fs.readdirSync(dir).filter((f) => re.test(f)).map((f) => path.join(path.dirname(glob), f)).sort();
}

export function surfaceFiles(root, rules) {
  const out = [];
  for (const s of rules.surfaces) {
    for (const f of globFiles(root, s.glob)) if (!(s.skip || []).includes(path.basename(f))) out.push(f);
  }
  return out;
}

const dash = '\\s*(?:\u2013|\u2014|-|to|through)\\s*';
const near = (t, i, n) => t.slice(Math.max(0, i - n), i + n).replace(/\s+/g, ' ').trim();

function currentVintage(root, v) {
  let d = JSON.parse(fs.readFileSync(path.join(root, v.current_from.file), 'utf8'));
  for (const k of v.current_from.path) d = d && d[k];
  const m = String(d || '').match(/(\d{4})\D+(\d{4})/);
  if (!m) throw new Error(`${v.id}: no release years in ${v.current_from.file}`);
  return [Number(m[1]), Number(m[2])];
}

// Findings for the text of one file. Exported so a test can prove each rule fires.
export function findIn(file, text, rules, current = {}) {
  const found = [];
  const allowed = (rule, snippet) => (rules.allow || []).some((a) => a.file === file && a.rule === rule
    && (!a.contains || snippet.includes(a.contains)));
  const dated = (rules.dated_notes || []).some((d) => d.file === file);
  if (!dated) {
    for (const r of rules.retired_phrases) {
      for (const p of r.patterns) {
        for (const m of text.matchAll(new RegExp(p, 'gi'))) {
          const snippet = near(text, m.index, 90);
          if (!allowed(r.id, snippet)) found.push({ kind: 'retired words', rule: r.id, file, snippet, now: r.now });
        }
      }
    }
    for (const v of rules.vintages || []) {
      const cur = current[v.id];
      if (!cur) continue;
      const re = new RegExp(`\\b(20\\d\\d)${dash}(20)?(\\d\\d)\\b`, 'gi');
      for (const m of text.matchAll(re)) {
        const ctx = text.slice(Math.max(0, m.index - v.window), m.index + m[0].length + v.window);
        if (!ctx.toLowerCase().includes(v.near.toLowerCase())) continue;
        const a = Number(m[1]); const b = 2000 + Number(m[3]);
        if (b - a !== cur[1] - cur[0] || a >= cur[0]) continue;
        const snippet = near(text, m.index, 90);
        if (!allowed(v.id, snippet)) found.push({ kind: 'old data year', rule: v.id, file, snippet, now: `${v.label} ${cur[0]}\u2013${cur[1]}` });
      }
    }
  }
  return found;
}

const addDays = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// When each Methods section last changed: its reviewed date in methods-spec-sources.json, or the date a method it
// describes was retired (retired-methods.json), whichever is later. A retirement moves section 16 (m-retired) and the
// sections rules.json retired_sections names for it; a retirement with no entry there is a finding, never a guess.
export function sectionChanges(root, rules = loadRules()) {
  const spec = JSON.parse(fs.readFileSync(path.join(root, 'scripts/paper/methods-spec-sources.json'), 'utf8'));
  const out = {};
  const unmapped = [];
  for (const s of spec.sections) if (s.reviewed) out[s.section] = s.reviewed;
  const bump = (sec, date) => { if (!out[sec] || out[sec] < date) out[sec] = date; };
  const retiredFile = path.join(root, 'scripts/audit/nothing-lost/retired-methods.json');
  if (fs.existsSync(retiredFile)) {
    for (const m of JSON.parse(fs.readFileSync(retiredFile, 'utf8')).methods || []) {
      if (!m.retired) continue;
      bump('m-retired', m.retired);
      const secs = (rules.retired_sections || {})[m.id];
      if (!secs) { unmapped.push(m.id); continue; }
      for (const sec of secs) bump(sec, m.retired);
    }
  }
  Object.defineProperty(out, 'unmapped', { value: unmapped, enumerable: false });
  return out;
}

export function dueRecords(root, today, journalFile = 'data/research-journal.json', rules = loadRules()) {
  const changes = sectionChanges(root, rules);
  const journal = JSON.parse(fs.readFileSync(path.join(root, journalFile), 'utf8'));
  const found = changes.unmapped.map((id) => ({ kind: 'due record', rule: 'unmapped-retirement', file: 'scripts/audit/method-drift/rules.json',
    snippet: `retired method ${id} names no Methods sections in retired_sections` }));
  for (const e of journal.entries) {
    for (const sec of e.depends_on_methods || []) {
      const changed = changes[sec];
      if (!changed) { found.push({ kind: 'due record', rule: 'unknown-section', file: journalFile, snippet: `${e.id}: no Methods section ${sec}` }); continue; }
      if ((e.last_verified || '') >= changed) continue;
      const due = addDays(changed, GRACE_DAYS);
      if (today > due) {
        found.push({ kind: 'due record', rule: sec, file: journalFile,
          snippet: `${e.id} was last verified ${e.last_verified}; Methods ${sec} changed ${changed}; due ${due}` });
      }
    }
  }
  return found;
}

export function scan(root, { rules = loadRules(), today = null, files = null } = {}) {
  const current = {};
  for (const v of rules.vintages || []) current[v.id] = currentVintage(root, v);
  const found = [];
  for (const f of files || surfaceFiles(root, rules)) {
    const raw = fs.readFileSync(path.join(root, f), 'utf8');
    found.push(...findIn(f, textOf(f, raw), rules, current));
  }
  if (today && fs.existsSync(path.join(root, 'data/research-journal.json'))) found.push(...dueRecords(root, today, 'data/research-journal.json', rules));
  return found;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(process.argv[2] || path.join(HERE, '../../..'));
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver' }).format(new Date());
  const found = scan(root, { today });
  for (const f of found) console.log(`${f.kind} [${f.rule}] ${f.file}: ${f.snippet}${f.now ? `\n    now: ${f.now}` : ''}`);
  console.log(found.length ? `${found.length} finding(s)` : 'method drift: none');
  process.exit(found.length ? 1 : 0);
}
