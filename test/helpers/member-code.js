'use strict';
// The member tools' full code left this repo for coho-backend on 8 Dec 2026 (paul, "go code move"): nine pages
// (this repo keeps a short free page at each address) and the files only they use. A check that reads one of them
// runs where the file is: these tests run here on what stays, and in the member build (coho-backend member/test,
// scripts/run-member-tests.mjs), where the full files are laid back in, on everything.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

// The file's text, or null when it is not in this checkout.
function readIfHere(rel) {
  const p = path.join(ROOT, rel);
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
}

// A member page's short free version (scripts/lib/member-short-pages.mjs): its "Member sign in" link carries
// data-member-link, which no full page has.
function isShortPage(text) {
  return typeof text === 'string' && /<a\b[^>]*\bdata-member-link\b/.test(text);
}

// The full page or file, or null when this checkout has only the short page or nothing.
function fullHere(rel) {
  const t = readIfHere(rel);
  return t != null && !isShortPage(t) ? t : null;
}

// The member files a test case's own source names that this checkout lacks (or has only as a short page). Paths
// written as path.join/resolve pieces ('js', 'market-analysis.js') are read as one path. A case that names one runs
// in the member build instead.
function memberFilesNamed(fn) {
  const src = String(fn).replace(/['"`]\s*,\s*['"`]/g, '/');
  const named = new Set();
  for (const m of src.matchAll(/(?:^|[^\w.-])((?:js|scripts|css)\/[\w./-]+\.(?:js|mjs|css))/g)) named.add(m[1]);
  for (const m of src.matchAll(/['"`/]([\w-]+\.html)['"`]/g)) named.add(m[1]);
  return [...named].filter((rel) => (rel.endsWith('.html') ? fullHere(rel) == null : readIfHere(rel) == null));
}

module.exports = { ROOT, readIfHere, isShortPage, fullHere, memberFilesNamed };
