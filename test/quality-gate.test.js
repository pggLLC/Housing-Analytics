#!/usr/bin/env node
'use strict';
// Quality gate (site restructure, paul 4 Dec 2026: "I need quality control"). The hub pages (hub/) are built in the
// lab and checked there (qa/plain-words.test.js, qa/one-home.test.js); this checks the pages made here:
//  1. Plain words: no AI-speak (test/quality/words.json aiSpeak) in the text of a root page or a js/ string, and no
//     unexplained jargon in the classic menu's labels and lines (js/navigation.js GROUPS).
//  2. One home: the classic menu lists each page once, under one name.
//  3. One step list: the classic step rail (js/components/workflow-progress.js) and the hub step bar (hub/step-bar.js)
//     name the same steps in the same order, and a step opens the same page from both.
// Problems already on the site when the gate started are in test/quality/baseline.json; counts may only go down.
// Run with --baseline after a clean-up to lower it, never to let a new problem in.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ROOT = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const words = JSON.parse(read('test/quality/words.json'));
const basePath = path.join(ROOT, 'test/quality/baseline.json');
const found = {};
const add = (where, key, n) => { if (!n) return; (found[where] = found[where] || {})[key] = n; };
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const count = (text, term, cs) => (text.match(new RegExp('(^|[^A-Za-z0-9-])' + reEsc(term).replace(/'/g, "['’]") + '(?![A-Za-z0-9-])', cs ? 'g' : 'gi')) || []).length;
// The text a visitor can see in a source file. JS: every string literal, read with a small scanner that skips
// comments only outside strings and decodes escapes, so "a // b" and 'it\'s' are read as written. HTML: text nodes
// plus the attributes a visitor sees or hears (alt, title, placeholder, aria-label, value, content of a description).
function decode(s) {
  return s.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[\s\S])/g, (m, e) => {
    if (e[0] === 'u') return String.fromCodePoint(parseInt(e.replace(/[u{}]/g, ''), 16));
    if (e[0] === 'x' && e.length === 3) return String.fromCharCode(parseInt(e.slice(1), 16));
    return { n: '\n', t: '\t', r: '', b: '', f: '', v: '', '0': '' }[e] != null ? { n: '\n', t: '\t', r: '', b: '', f: '', v: '', '0': '' }[e] : e;
  });
}
function jsStrings(src) {
  const out = []; let i = 0; const n = src.length;
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1, buf = '';
      while (j < n && src[j] !== c) { if (src[j] === '\\') { buf += src.slice(j, j + 2); j += 2; continue; } if (c !== '`' && src[j] === '\n') break; buf += src[j]; j++; }
      out.push(decode(buf)); i = j + 1; continue;
    }
    i++;
  }
  return out;
}
const SEEN_ATTRS = /\s(?:alt|title|placeholder|aria-label|aria-description|value|label)\s*=\s*("([^"]*)"|'([^']*)')/gi;
function htmlText(src) {
  // Inline scripts write page copy too: read their strings before the blocks are dropped.
  const inline = [];
  src.replace(/<script\b([^>]*)>([\s\S]*?)<\/script[^>]*>/gi, (m, attrs, code) => { if (!/\bsrc\s*=/.test(attrs)) inline.push(jsStrings(code).map(t => t.replace(/<[^>]+>/g, ' ')).join('\n')); return m; });
  const body = src.replace(/<script\b[\s\S]*?<\/script[^>]*>/gi, ' ').replace(/<style\b[\s\S]*?<\/style[^>]*>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  const attrs = []; let m;
  while ((m = SEEN_ATTRS.exec(body))) attrs.push(m[2] != null ? m[2] : m[3]);
  const desc = body.match(/<meta[^>]+name=["']description["'][^>]*>/gi) || [];
  desc.forEach(t => { const c = t.match(/content=["']([^"']*)["']/i); if (c) attrs.push(c[1]); });
  return body.replace(/<[^>]+>/g, ' ') + '\n' + attrs.join('\n') + '\n' + inline.join('\n');
}
function visible(file) {
  const src = read(file);
  return file.endsWith('.html') ? htmlText(src) : jsStrings(src).map(t => t.replace(/<[^>]+>/g, ' ')).join('\n');
}

// 1. Plain words.
const pages = fs.readdirSync(ROOT).filter(f => f.endsWith('.html'));
const scripts = [];
(function walk(dir) { for (const f of fs.readdirSync(path.join(ROOT, dir))) { const p = path.join(dir, f); if (fs.statSync(path.join(ROOT, p)).isDirectory()) { if (!/vendor/.test(f)) walk(p); } else if (f.endsWith('.js')) scripts.push(p); } })('js');
for (const f of pages.concat(scripts)) { const t = visible(f); for (const term of Object.keys(words.aiSpeak)) add(f, 'ai:' + term, count(t, term, false)); }
// An array literal from a source file, by the name it is declared with.
function arrayFrom(file, decl) {
  const src = read(file), at = src.indexOf(decl);
  if (at < 0) throw new Error(file + ' has no ' + decl);
  const open = src.indexOf('[', at);
  let depth = 0, end = open;
  for (; end < src.length; end++) { if (src[end] === '[') depth++; if (src[end] === ']' && --depth === 0) break; }
  return vm.runInNewContext('(' + src.slice(open, end + 1) + ')');
}
const GROUPS = arrayFrom('js/navigation.js', 'const GROUPS = [');
const items = [];
GROUPS.forEach(g => (g.items || []).forEach(it => { if (it.href) items.push(Object.assign({ group: g.label }, it)); }));
for (const it of items) for (const term of Object.keys(words.jargon)) add('menu:' + it.group + ' > ' + it.label, 'jargon:' + term, count(it.label + ' . ' + (it.desc || ''), term, term === term.toUpperCase()));

// A scan that reads nothing must fail, not pass as an improvement.
const assert = require('node:assert/strict');
assert.ok(items.length >= 20, 'the classic menu read only ' + items.length + ' items: js/navigation.js GROUPS changed shape');
assert.ok(pages.length >= 20 && scripts.length >= 20, 'too few pages or scripts found to scan');

// 2. One home in the classic menu.
const by = (k) => { const m = {}; items.forEach(it => { const v = k === 'label' ? it.label.toLowerCase() : it.href; m[v] = (m[v] || 0) + 1; }); return m; };
for (const [label, n] of Object.entries(by('label'))) if (n > 1) add('menu', 'same name: ' + label, n);
for (const [href, n] of Object.entries(by('href'))) if (n > 1) add('menu', 'same page: ' + href, n);

// 3. One step list.
const rail = arrayFrom('js/components/workflow-progress.js', 'var STEPS = [');
const bar = arrayFrom('hub/step-bar.js', 'var PATH = [');
assert.ok(rail.length >= 3 && bar.length >= 3, 'a step list read empty: rail ' + rail.length + ', bar ' + bar.length);
if (rail.length !== bar.length) add('steps', 'count: rail ' + rail.length + ', bar ' + bar.length, 1);
// 'here' on the hub bar means the place page (#/place/<geoid>), the hub's needs assessment. Only the needs step (the
// rail's key 'hsa', "Housing needs" since 5 Dec 2026, "Your town's housing needs" from the five steps of 4 Dec 2026) may use it, and then the rail
// must open one of the needs assessment pages.
const HNA_PAGE = /^(housing-needs-assessment|hna-[a-z-]+)\.html$/;
rail.forEach((s, i) => {
  const b = bar[i] || [];
  if (s.label !== b[0]) add('steps', 'step ' + (i + 1) + ' name: ' + s.label + ' / ' + b[0], 1);
  const barPage = b[3] || b[2];
  if (barPage === 'here') {
    if (s.key !== 'hsa' || !HNA_PAGE.test(s.href)) add('steps', 'step ' + (i + 1) + ' page: ' + s.href + ' / here (place page)', 1);
  } else if (!barPage || barPage !== s.href) add('steps', 'step ' + (i + 1) + ' page: ' + s.href + ' / ' + barPage, 1);
});

if (process.argv.includes('--baseline')) {
  fs.writeFileSync(basePath, JSON.stringify({ _about: 'Known problems when the quality gate started (4 Dec 2026). Counts may only go down; the site restructure clears them.', found }, null, 1) + '\n');
  console.log('PASS quality-gate: baseline written (' + Object.keys(found).length + ' places)');
  process.exit(0);
}
const base = fs.existsSync(basePath) ? JSON.parse(fs.readFileSync(basePath, 'utf8')).found : {};
const fails = []; let n = 0, lower = 0;
for (const where of Object.keys(found)) for (const key of Object.keys(found[where])) {
  n++;
  const was = (base[where] || {})[key] || 0, now = found[where][key];
  if (now > was) { const term = key.split(':')[1]; fails.push(where + ': ' + key + ' ' + now + 'x (was ' + was + ')' + (words.aiSpeak[term] || words.jargon[term] ? '; try "' + (words.aiSpeak[term] || words.jargon[term]) + '"' : '')); }
}
for (const where of Object.keys(base)) for (const key of Object.keys(base[where])) if (((found[where] || {})[key] || 0) < base[where][key]) lower++;
if (lower) console.log('note: ' + lower + ' baseline entries can come down (run with --baseline)');
console.log(fails.length ? 'FAIL quality-gate: ' + fails.join(' | ') : 'PASS quality-gate (' + n + ' known, none new)');
process.exit(fails.length ? 1 : 0);
