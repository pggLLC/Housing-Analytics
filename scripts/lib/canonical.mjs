// One canonical address for every page the public build serves (Search Console, 7 Dec 2026: "Duplicate without
// user-selected canonical"). GitHub Pages serves the same file at /about and /about.html, and at / and /index.html,
// so a page that does not name its own address leaves Google to pick one of two identical URLs. Old addresses that
// forward to a hub view, and short member pages that copy another, also served a page of their own with no pointer
// to the page they stand in for.
//
// Run once over the built site, after every page is written and before the sitemap is drawn:
//   - every indexable page gets exactly one absolute <link rel="canonical">, written here, never page by page;
//   - a forwarded address (js/path-resolver.js MOVED_PAGES) points at its findable explore/ page when there is one,
//     otherwise at the hub page it forwards to (the view after "#" is not an address search engines keep);
//   - a short page that is a copy of another (member-short-pages.mjs SHORT_ALIASES) points at that page;
//   - a canonical a page already wrote is kept, made absolute, and followed through forwards and copies, so no
//     canonical lands on a page that itself forwards;
//   - fragments other pages embed (map files under assets/) and the place-page template are marked noindex;
//   - the brief reader names its address itself (research-brief.html), because one file serves every brief by ?id=.
// The sitemap then lists only pages whose canonical is their own address.

import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const CANONICAL_TAG = /<link\b[^>]*\brel=["']?canonical["']?[^>]*>/gi;
const NOINDEX = /<meta[^>]+name=["']?robots["']?[^>]+content=["'][^"']*noindex/i;

// Served, but not pages: embedded map frames and the template the place pages are made from.
export function isFragment(relPath) {
  return /^assets\/.+\.html$/.test(relPath) || relPath === 'places/_template.html';
}

// One file, many briefs by ?id=: the reader sets each brief's canonical when it draws it.
export const SELF_CANONICAL_PAGES = new Set(['research-brief.html']);

// The address a served file answers to: index.html is its folder.
export function urlFor(base, relPath) {
  if (relPath === 'index.html') return base;
  if (relPath.endsWith('/index.html')) return base + relPath.slice(0, -'index.html'.length);
  return base + relPath;
}

export function canonicalHref(html) {
  const tag = (html.match(CANONICAL_TAG) || [])[0];
  if (!tag) return null;
  const m = /\bhref=["']([^"']*)["']/i.exec(tag);
  return m ? m[1] : null;
}

// Where a page's canonical belongs, as a site path ('' for Home), following forwards and copies.
export function resolveTarget(relPath, written, { moved, aliases, landing }) {
  const seen = new Set();
  let target = relPath;
  if (written) {
    const url = new URL(written, 'https://x.invalid/' + relPath);
    target = decodeURIComponent(url.pathname.slice(1)) || 'index.html';
    if (target.endsWith('/')) target += 'index.html';
  }
  for (;;) {
    if (seen.has(target)) throw new Error(`canonical: loop through ${[...seen].join(' -> ')}`);
    seen.add(target);
    if (aliases.has(target)) { target = aliases.get(target); continue; }
    if (moved.has(target)) {
      target = landing.has(target) ? `explore/${target}` : moved.get(target).split('#')[0].split('?')[0];
      continue;
    }
    return target;
  }
}

function setCanonical(html, href) {
  const tag = `<link rel="canonical" href="${href.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">`;
  const stripped = html.replace(CANONICAL_TAG, '');
  if (!/<\/head>/i.test(stripped)) throw new Error('canonical: page has no </head>');
  return stripped.replace(/<\/head>/i, `  ${tag}\n</head>`);
}

function setNoindex(html) {
  if (NOINDEX.test(html)) return html.replace(CANONICAL_TAG, '');
  const meta = '<meta name="robots" content="noindex">';
  const stripped = html.replace(CANONICAL_TAG, '');
  if (/<\/head>/i.test(stripped)) return stripped.replace(/<\/head>/i, `  ${meta}\n</head>`);
  // A bare fragment with no <head>: the robots line still reads at the top.
  return `${meta}\n${stripped}`;
}

export async function canonicalizeSite(dist, { base, moved, aliases, landing }) {
  const counts = { self: 0, pointed: 0, noindex: 0, skipped: 0 };
  async function walk(rel = '') {
    for (const entry of await readdir(path.join(dist, rel || '.'), { withFileTypes: true })) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        // Data, scripts and styles hold no pages.
        if (!rel && ['data', 'js', 'css', 'vendor', 'node_modules'].includes(entry.name)) continue;
        await walk(childRel);
        continue;
      }
      if (!entry.name.endsWith('.html')) continue;
      const file = path.join(dist, childRel);
      const html = await readFile(file, 'utf8');
      if (isFragment(childRel)) {
        const out = setNoindex(html);
        if (out !== html) await writeFile(file, out);
        counts.noindex++;
        continue;
      }
      if (NOINDEX.test(html) || SELF_CANONICAL_PAGES.has(childRel) || childRel === '404.html') { counts.skipped++; continue; }
      const target = resolveTarget(childRel, canonicalHref(html), { moved, aliases, landing });
      const href = urlFor(base, target);
      if (target === childRel) counts.self++; else counts.pointed++;
      const out = setCanonical(html, href);
      if (out !== html) await writeFile(file, out);
    }
  }
  await walk();
  return counts;
}
