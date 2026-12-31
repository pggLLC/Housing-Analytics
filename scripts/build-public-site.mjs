#!/usr/bin/env node
import { execFile, spawn } from 'node:child_process';
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { datePages, isArticle, isScriptDrawn, isStampable, parseHistory, stampPage, visibleText } from './lib/page-dates.mjs';
import { pageHistoryPrefetcher } from './lib/page-history-fetch.mjs';
import { isSensitive } from './lib/public-sensitive-patterns.mjs';
import { minifyDistScripts } from './lib/minify-scripts.mjs';
import { SHORT_ALIASES, SHORT_PAGES, shortPage } from './lib/member-short-pages.mjs';
import { canonicalHref, canonicalizeSite } from './lib/canonical.mjs';
import { LANDING_PAGES, landingPage } from './lib/tool-landing-pages.mjs';
import { briefRecords, countyRecords, fundingProgramRecords, glossaryRecords, markdownRecord, pageRecords, redirectAlias, SEARCH_HIDDEN } from './lib/search-index.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = process.env.COHO_PUBLIC_DIST
  ? path.resolve(process.env.COHO_PUBLIC_DIST)
  : path.join(ROOT, 'dist');
const BUILD_LOCK = `${DIST}.lock`;
const execFileAsync = promisify(execFile);

const PRIVATE_ROOT_HTML = new Set([
  'developer.html',
  'developer-where.html',
  'developer-pipeline.html',
  'developer-brief.html',
  'developer-whitepaper.html',
  'developer-methods.html',
  'developer-about.html',
  'developer-round-watch.html',
  'developer-submittal-review.html',
  'developer-deal-workbook.html',
  'indibuild.html',
  'indibuild-where.html',
  'indibuild-pipeline.html',
  'indibuild-brief.html'
]);

const PUBLIC_ROOT_FILES = new Set([
  'CNAME',
  'robots.txt',
  'sitemap.xml',
  'sitemap.html',
  '_headers',
  'LICENSE',
  'favicon.svg',
  // Phones ask for /apple-touch-icon.png by name when a visitor adds the site to a home screen.
  'apple-touch-icon.png'
]);

const PUBLIC_DIRECTORIES = new Set([
  'assets',
  'css',
  'data',
  'docs',
  // The Places and need hub (places-hub.html), built from coho-pathfinder-visual-lab (hub/PORT.json).
  'hub',
  'js',
  'lib',
  'maps',
  'places',
  'schemas'
]);

const PUBLIC_DOCS = new Set([
  'docs/AFFORDABILITY-METHODOLOGY.md',
  'docs/alerts-pipeline.md',
  'docs/CHART_FIX_USAGE.md',
  'docs/CONTRIBUTING.md',
  'docs/DATA-SOURCES.md',
  'docs/DATA_QUALITY.md',
  'docs/DESIGN-SYSTEM.md',
  'docs/LIHTC_FEASIBILITY_CALCULATOR.md',
  'docs/LIHTC-METHODOLOGY.md',
  'docs/PROJECTION-METHODOLOGY.md',
  'docs/SCORECARD-V2.md',
  'docs/SITE_STATE_USAGE.md'
]);

const REQUIRED_PUBLIC_FILES = new Set([
  'data/core/educational-content.json',
  'data/hna/ranking-index.json'
]);

const SERVED_LINK_GUARD_EXEMPT_PATHS = new Set([]);

const SERVED_LINK_GUARD_SKIP_HTML = new Set([
  'places/_template.html'
]);

const BLOCKED_PATHS = [
  '.git',
  '.github',
  '.agents',
  '.codex',
  '.claude',
  '.pytest_cache',
  '.cache',
  'node_modules',
  'scripts',
  'test',
  'tests',
  'tools',
  'serverless',
  'cloudflare-worker',
  'work',
  'out',
  'audit-report',
  'monitoring-reports',
  'accessibility-audit-results',
  'archive',
  'private',
  '__MACOSX',
  'docs/indibuild-pipeline-prototype',
  'docs/developer-pipeline-prototype',
  'docs/security',
  'docs/qa',
  'data/reports',
  'data/discovery-reports',
  'data/audit',
  'data/jurisdiction-briefs',
  'data/hna/source',
  'data/zillow',
  'data/url-health.json',
  'data/co-housing-costs/drivers_ranking.csv',
  'data/co-housing-costs/README.md',
  'js/indibuild-gate.js',
  'js/developer-gate.js',
  'js/components/jurisdiction-brief.js',
  'js/components/pipeline-add-button.js',
  'js/components/pipeline-store.js',
  'js/components/private-workspace.js',
  'js/where-to-build.js',
  'js/where-to-build-charts.js',
  'js/whitepaper'
];

function toPosix(relPath) {
  return relPath.split(path.sep).join('/');
}

function isBlocked(relPath) {
  const posix = toPosix(relPath);
  if (posix.split('/').some((part) => /(^\._| 2($|\.))/.test(part))) return true;
  // Block .parquet by EXTENSION, exactly as scripts/audit/public-artifact-guard.mjs
  // does. These are the pipeline's binary inputs, not site content.
  //
  // This was previously an enumeration of five parquet files by name, and the
  // repo had six: acs_tract_latest.parquet was missing from the list, reached
  // dist/, and the deploy guard rejected the artifact — so EVERY deploy failed
  // and the live site went stale while main kept moving. A hand-synced list of
  // files that must agree with a rule expressed elsewhere is a deploy outage
  // waiting for the next file. Matching the guard's rule removes the class.
  if (path.extname(posix).toLowerCase() === '.parquet') return true;
  return BLOCKED_PATHS.some((blocked) => posix === blocked || posix.startsWith(`${blocked}/`));
}

function isPublicDocPath(relPath) {
  const posix = toPosix(relPath);
  return PUBLIC_DOCS.has(posix) || posix === 'docs/methodology' || posix.startsWith('docs/methodology/');
}

async function copyRecursive(srcRel, destRel = srcRel) {
  if (isBlocked(srcRel)) return;
  if (toPosix(srcRel).startsWith('docs/') && !isPublicDocPath(srcRel)) {
    return;
  }

  const src = path.join(ROOT, srcRel);
  const dest = path.join(DIST, destRel);
  const info = await stat(src);

  if (info.isDirectory()) {
    await mkdir(dest, { recursive: true });
    const entries = await readdir(src);
    for (const entry of entries) {
      await copyRecursive(path.join(srcRel, entry), path.join(destRel, entry));
    }
    return;
  }

  if (info.isFile()) {
    await mkdir(path.dirname(dest), { recursive: true });
    await cp(src, dest, { force: true });
  }
}

async function main() {
  await rm(DIST, { recursive: true, force: true });
  await mkdir(DIST, { recursive: true });

  const rootEntries = await readdir(ROOT, { withFileTypes: true });
  for (const entry of rootEntries) {
    const name = entry.name;
    if (name === 'dist' || isBlocked(name)) continue;

    if (entry.isFile()) {
      if (PRIVATE_ROOT_HTML.has(name)) continue;
      // A full tool moved behind sign-in (paul, 25 Nov 2026): the short free page at the same address.
      if (SHORT_PAGES.has(name)) {
        await writeFile(path.join(DIST, name), shortPage(name, await readFile(path.join(ROOT, name), 'utf8')));
        continue;
      }
      if (name.endsWith('.html') || PUBLIC_ROOT_FILES.has(name)) {
        await copyRecursive(name);
      }
      continue;
    }

    if (entry.isDirectory() && PUBLIC_DIRECTORIES.has(name)) {
      await copyRecursive(name);
    }
  }

  for (const relPath of REQUIRED_PUBLIC_FILES) {
    if (!isBlocked(relPath)) {
      await copyRecursive(relPath);
    }
  }

  await filterPublicManifests();
  await injectStructuredData();
  await stampPageDates();
  // Short real pages for the most-searched tools, at explore/<name>, so search engines can list them
  // (scripts/lib/tool-landing-pages.mjs). Old addresses and their forwards are untouched.
  // Written after the date stamp: they carry no figures and have no git history, so they get no "Last updated"
  // line and no sitemap <lastmod> (an unknown date, not a guessed one), and COHO_REQUIRE_PAGE_DATES still holds.
  await mkdir(path.join(DIST, 'explore'), { recursive: true });
  const domain = await publicDomain();
  for (const name of LANDING_PAGES.keys()) await writeFile(path.join(DIST, 'explore', name), landingPage(name, domain));
  // Every page written: one canonical address each (scripts/lib/canonical.mjs), before the sitemap reads them.
  await canonicalize(domain);
  // After the date stamp, so the index holds the words the served page shows.
  await generateSearchIndex();
  await generateSitemap();
  await validateServedHtmlLinks();
  // Last, after every step above that reads a script's text (the sitemap reads js/path-resolver.js).
  // The deploy sets COHO_MINIFY=1; local and test builds keep readable scripts (scripts/lib/minify-scripts.mjs).
  if (process.env.COHO_MINIFY === '1') {
    const m = await minifyDistScripts(DIST);
    const kb = (n) => Math.round(n / 1024).toLocaleString('en-US');
    console.log(`Shrank ${m.shrunk} of ${m.files} scripts: ${kb(m.before)} KB -> ${kb(m.after)} KB before gzip.`);
    if (m.kept.length) console.log(`Shipped as written (would not parse or shrink): ${m.kept.join(', ')}`);
  }

  console.log(`Built public site artifact at ${path.relative(ROOT, DIST)}/`);
}

async function publicDomain() {
  try {
    return (await readFile(path.join(ROOT, 'CNAME'), 'utf8')).trim();
  } catch (_) {
    return 'cohoanalytics.com';
  }
}

function jsonLdScript(value) {
  const json = JSON.stringify(value).replace(/</g, '\\u003c');
  return `  <script type="application/ld+json">${json}</script>\n`;
}

async function injectStructuredData() {
  const domain = await publicDomain();
  const siteUrl = `https://${domain}/`;
  const indexPath = path.join(DIST, 'index.html');

  try {
    let html = await readFile(indexPath, 'utf8');
    if (!html.includes('application/ld+json')) {
      const graph = {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'Organization',
            '@id': `${siteUrl}#organization`,
            name: 'COHO Analytics',
            url: siteUrl
          },
          {
            '@type': 'WebSite',
            '@id': `${siteUrl}#website`,
            url: siteUrl,
            name: 'COHO Analytics',
            publisher: { '@id': `${siteUrl}#organization` },
            potentialAction: {
              '@type': 'SearchAction',
              target: `${siteUrl}search.html?q={search_term_string}`,
              'query-input': 'required name=search_term_string'
            }
          }
        ]
      };
      html = html.replace('</head>', `${jsonLdScript(graph)}</head>`);
      await writeFile(indexPath, html);
    }
  } catch (err) {
    console.warn(`index structured data skipped: ${err.message}`);
  }

  const placesDir = path.join(DIST, 'places');
  try {
    const entries = await readdir(placesDir);
    let count = 0;
    for (const name of entries) {
      if (!/^\d{7}\.html$/.test(name)) continue;
      const filePath = path.join(placesDir, name);
      let html = await readFile(filePath, 'utf8');
      if (html.includes('application/ld+json')) continue;
      const dataMatch = html.match(/<script id="place-data" type="application\/json">\s*([\s\S]*?)\s*<\/script>/i);
      if (!dataMatch) continue;
      const data = JSON.parse(dataMatch[1]);
      const geoid = name.slice(0, -5);
      const url = `${siteUrl}places/${name}`;
      const schema = {
        '@context': 'https://schema.org',
        '@type': 'Dataset',
        name: `${data.name || geoid} Housing Profile`,
        description: `Housing needs and affordability profile for ${data.name || geoid}, Colorado.`,
        url,
        creator: { '@id': `${siteUrl}#organization` },
        spatialCoverage: {
          '@type': 'Place',
          name: `${data.name || geoid}, Colorado`,
          identifier: geoid,
          containedInPlace: data.county_name && data.county_name !== 'Unknown'
            ? { '@type': 'AdministrativeArea', name: `${data.county_name} County, Colorado` }
            : undefined
        },
        isBasedOn: [
          'https://www.huduser.gov/portal/datasets/cp.html',
          'https://www.census.gov/geographies/mapping-files/time-series/geo/tiger-line-file.html'
        ]
      };
      html = html.replace('</head>', `${jsonLdScript(schema)}</head>`);
      await writeFile(filePath, html);
      count++;
    }
    console.log(`Injected structured data into ${count} place profiles.`);
  } catch (err) {
    console.warn(`place structured data skipped: ${err.message}`);
  }
}

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// Reads blobs through one long-lived `git cat-file --batch`, so dating ~540
// pages costs one process rather than thousands.
function blobReader() {
  const proc = spawn('git', ['cat-file', '--batch'], { cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'] });
  // Keep the end of git's own error output for the failure message below.
  let stderrTail = '';
  proc.stderr.on('data', (chunk) => { stderrTail = (stderrTail + chunk).slice(-2000); });
  let buffer = Buffer.alloc(0);
  const waiting = [];
  proc.stdout.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (waiting.length) {
      const nl = buffer.indexOf(10);
      if (nl < 0) return;
      const header = buffer.subarray(0, nl).toString();
      if (/ missing$/.test(header)) {
        buffer = buffer.subarray(nl + 1);
        waiting.shift()(null);
        continue;
      }
      const size = Number(header.split(' ')[2]);
      if (buffer.length < nl + 1 + size + 1) return;
      const body = buffer.subarray(nl + 1, nl + 1 + size).toString('utf8');
      buffer = buffer.subarray(nl + 1 + size + 1);
      waiting.shift()(body);
    }
  });
  // If git stops early (a partial clone's lazy blob fetch can fail when GitHub is unwell),
  // a pending read would never settle and Node would exit 0 mid-build with no search index,
  // sitemap or error. Fail every pending and later read loudly instead.
  let failure = null;
  const fail = (why) => {
    if (failure) return;
    const said = stderrTail.trim().split('\n').filter((line) => !/uses promisor remotes/.test(line)).slice(-3).join(' / ');
    failure = new Error(`git cat-file stopped before reading every page's history (${why}${said ? `: ${said}` : ''}); rerun the build.`);
    while (waiting.length) waiting.shift()(failure);
  };
  proc.on('error', (error) => fail(error.message));
  proc.stdin.on('error', (error) => fail(error.message));
  // 'close' rather than 'exit': it comes after stderr is fully read, so the message has git's words.
  proc.on('close', (code, signal) => { if (waiting.length) fail(signal ? `signal ${signal}` : `exit code ${code}`); else failure = failure || new Error('git cat-file already closed'); });
  return {
    read(spec) {
      if (failure) return Promise.reject(failure);
      return new Promise((resolve, reject) => {
        waiting.push((body) => (body instanceof Error ? reject(body) : resolve(body)));
        proc.stdin.write(`${spec}\n`);
      });
    },
    close() { proc.stdin.end(); }
  };
}

// Per-page content dates (scripts/lib/page-dates.mjs), or null when the clone
// is shallow and cannot say. deploy.yml sets COHO_REQUIRE_PAGE_DATES so a
// shallow deploy fails instead of shipping undated pages.
let pageDatesPromise = null;
function loadPageDates() {
  if (!pageDatesPromise) pageDatesPromise = (async () => {
    let shallow = true;
    try {
      const { stdout } = await execFileAsync('git', ['rev-parse', '--is-shallow-repository'], { cwd: ROOT });
      shallow = stdout.trim() !== 'false';
    } catch (_) { /* not a git checkout */ }
    if (shallow) {
      const msg = 'Page dates unavailable: this clone is shallow or not a git checkout, so no "Last updated" stamps or sitemap <lastmod> are written.';
      if (process.env.COHO_REQUIRE_PAGE_DATES === '1') throw new Error(`${msg} Check out with fetch-depth: 0.`);
      console.warn(msg);
      return null;
    }
    const { stdout } = await execFileAsync('git',
      ['log', '--format=@%H %cs', '--name-only', '--', '*.html'],
      { cwd: ROOT, maxBuffer: 256 * 1024 * 1024 });
    const history = parseHistory(stdout);
    // A partial clone (deploy.yml) downloads the old versions in batched rounds before reading
    // them (scripts/lib/page-history-fetch.mjs); a full clone has them all and fetches nothing.
    const prefetch = await pageHistoryPrefetcher(ROOT);
    const reader = blobReader();
    try {
      const dates = await datePages(history, async (relPath, sha) => {
        const body = await reader.read(`${sha}:${relPath}`);
        return body === null ? null : visibleText(body);
      }, prefetch);
      if (prefetch) {
        const { rounds, requests, blobs } = prefetch.stats;
        console.log(`Page dates: downloaded ${blobs} old page versions in ${requests} request(s) over ${rounds} round(s).`);
      }
      return dates;
    } finally {
      reader.close();
    }
  })();
  return pageDatesPromise;
}

async function stampPageDates() {
  const lastChanged = await loadPageDates();
  if (!lastChanged) return;
  let stamped = 0;
  const undated = [];
  async function walk(rel = '') {
    const entries = await readdir(path.join(DIST, rel || '.'), { withFileTypes: true });
    for (const entry of entries) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) { await walk(childRel); continue; }
      if (!isStampable(childRel)) continue;
      const filePath = path.join(DIST, childRel);
      const html = await readFile(filePath, 'utf8');
      if (/<meta[^>]+http-equiv=["']?refresh/i.test(html)) continue;
      // A page that asks not to be indexed (the deprecated census dashboard,
      // the gated developer pages) does not belong in the sitemap either.
      if (/<meta[^>]+name=["']?robots["']?[^>]+content=["'][^"']*noindex/i.test(html)) continue;
      // A hub shell's words are drawn by script, so its file date is not the date of what a reader sees.
      if (isScriptDrawn(html)) continue;
      const iso = lastChanged.get(toPosix(childRel));
      if (!iso) { undated.push(toPosix(childRel)); continue; }
      const next = stampPage(html, iso, { article: isArticle(childRel) });
      if (next !== html) { await writeFile(filePath, next); stamped++; }
    }
  }
  await walk();
  console.log(`Stamped "Last updated" on ${stamped} pages.`);
  if (undated.length) {
    const msg = `No commit date for ${undated.length} served page(s): ${undated.slice(0, 10).join(', ')}`;
    if (process.env.COHO_REQUIRE_PAGE_DATES === '1') throw new Error(msg);
    console.warn(msg);
  }
}

// The forwards in js/path-resolver.js MOVED_PAGES, old file -> hub view, read from the served script.
async function movedPages() {
  const resolver = await readFile(path.join(DIST, 'js/path-resolver.js'), 'utf8');
  const movedBlock = /var MOVED_PAGES = (\{[^;]*\});/.exec(resolver);
  if (!movedBlock) throw new Error('sitemap: MOVED_PAGES not found in js/path-resolver.js');
  const moved = new Map([...movedBlock[1].matchAll(/^\s*'([^']+\.html)'\s*:\s*'([^']+)'/gm)].map((m) => [m[1], m[2]]));
  if (moved.size < 10) throw new Error(`sitemap: only ${moved.size} forwarded pages read from MOVED_PAGES`);
  return moved;
}

async function canonicalize(domain) {
  const counts = await canonicalizeSite(DIST, {
    base: `https://${domain}/`,
    moved: await movedPages(),
    aliases: SHORT_ALIASES,
    landing: new Set(LANDING_PAGES.keys())
  });
  console.log(`Canonical addresses: ${counts.self} own, ${counts.pointed} pointed at another page, ${counts.noindex} fragments noindexed, ${counts.skipped} skipped.`);
}

async function generateSitemap() {
  const domain = await publicDomain();
  const base = `https://${domain}/`;
  const skip = new Set(['404.html', 'places/_template.html']);
  // An old address that forwards to a hub view (js/path-resolver.js MOVED_PAGES) is not a page of its own:
  // search engines follow it to the hub, so listing it only adds "page with redirect" noise (paul, 29 Nov).
  const moved = await movedPages();
  const urls = [];
  const lastChanged = await loadPageDates();
  // Unknown (shallow clone, untracked file) omits <lastmod>, which the sitemap
  // protocol allows; a guessed date would tell crawlers something false.
  const gitLastmod = async (relPath) => (lastChanged ? lastChanged.get(toPosix(relPath)) || null : null);

  async function walk(rel = '') {
    const entries = await readdir(path.join(DIST, rel || '.'), { withFileTypes: true });
    for (const entry of entries) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        await walk(childRel);
        continue;
      }
      if (!entry.name.endsWith('.html') || skip.has(toPosix(childRel)) || SEARCH_HIDDEN.has(toPosix(childRel)) || moved.has(toPosix(childRel))) continue;
      const html = await readFile(path.join(DIST, childRel), 'utf8');
      if (/<meta[^>]+http-equiv=["']?refresh/i.test(html)) continue;
      // A page that asks not to be indexed (the deprecated census dashboard,
      // the gated developer pages) does not belong in the sitemap either.
      if (/<meta[^>]+name=["']?robots["']?[^>]+content=["'][^"']*noindex/i.test(html)) continue;
      // A reader URL needs a curated id; its bare path is a not-found state.
      if (childRel === 'research-brief.html') {
        const curated = JSON.parse(await readFile(path.join(DIST, 'data/policy_briefs_curated.json'), 'utf8'));
        for (const brief of curated.briefs.filter((item) => item.is_curated)) {
          urls.push({
            loc: `${base}research-brief.html?id=${encodeURIComponent(brief.id)}`,
            // Each brief's own date, the one its page prints as "Published";
            // the feed's commit date would re-date every brief on any edit.
            lastmod: /^\d{4}-\d{2}-\d{2}/.test(brief.generated || '') ? brief.generated.slice(0, 10) : null
          });
        }
        continue;
      }
      // A folder's index.html is served, and named, as the folder (places/), as its canonical says.
      const urlPath = toPosix(childRel).replace(/(^|\/)index\.html$/, '$1');
      // Only a page that is its own canonical: a copy or a forward names another page, which is listed instead.
      const canonical = canonicalHref(html);
      if (canonical !== `${base}${urlPath}`) continue;
      urls.push({
        loc: `${base}${urlPath}`,
        // A hub shell's file date is not the date of what a reader sees (page-dates.mjs isScriptDrawn).
        lastmod: isScriptDrawn(html) ? null : await gitLastmod(childRel)
      });
    }
  }

  await walk();
  urls.sort((a, b) => a.loc.localeCompare(b.loc));
  const body = urls.map(({ loc, lastmod }) =>
    `  <url>\n    <loc>${xmlEscape(loc)}</loc>\n` +
    (lastmod ? `    <lastmod>${lastmod}</lastmod>\n` : '') +
    `  </url>`
  ).join('\n');
  await writeFile(
    path.join(DIST, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`
  );
  console.log(`Generated sitemap.xml (${urls.length} URLs).`);
}

async function generateSearchIndex() {
  // Build search-index.json for the header search box and search.html. Every public page, split
  // into one record per page-level tab; its visible words; the 64 counties (which have no page of
  // their own); curated research briefs; the public methodology docs; and the old names of pages
  // that now redirect. Non-fatal by design: a failure here logs and continues — the search index
  // must never break the deploy (see deploy-gate lessons).
  try {
    // Research briefs are reached by id (briefRecords below), not the empty reader shell.
    const SKIP_FILES = new Set(['_template.html', '404.html', 'research-brief.html']);
    const records = [];
    const aliases = [];
    async function walk(rel) {
      const entries = await readdir(path.join(DIST, rel || '.'), { withFileTypes: true });
      for (const entry of entries) {
        const childRel = rel ? `${rel}/${entry.name}` : entry.name;
        if (entry.isDirectory()) { await walk(childRel); continue; }
        const relPath = toPosix(childRel);
        if (SEARCH_HIDDEN.has(relPath)) continue;
        // Every Markdown file the build serves is public (copyRecursive admits only public docs).
        if (relPath.endsWith('.md') && relPath.startsWith('docs/')) {
          records.push(markdownRecord(relPath, await readFile(path.join(DIST, childRel), 'utf8')));
          continue;
        }
        if (!entry.name.endsWith('.html') || SKIP_FILES.has(entry.name)) continue;
        const html = await readFile(path.join(DIST, childRel), 'utf8');
        const redirect = redirectAlias(relPath, html);
        // A retired name the public guard forbids (e.g. an old brand) is not offered as an alias.
        if (redirect) { if (!isSensitive(redirect.alias)) aliases.push(redirect); continue; }
        if (/<meta[^>]+http-equiv=["']?refresh/i.test(html)) continue;
      // A page that asks not to be indexed (the deprecated census dashboard,
      // the gated developer pages) does not belong in the sitemap either.
      if (/<meta[^>]+name=["']?robots["']?[^>]+content=["'][^"']*noindex/i.test(html)) continue; // off-site redirect
        // The place profiles share one template, so their body words would match every topic
        // query 480 times over; their names and headings are what tell them apart.
        // The sitemap page lists every page by name, so its words would match every search; it is
        // found by its own name and its SEARCH_WORDS.
        records.push(...pageRecords(relPath, html, { body: !/^places\/\d+\.html$/.test(relPath) && relPath !== 'sitemap.html' }));
      }
    }
    await walk('');
    const rankingIndex = JSON.parse(await readFile(path.join(DIST, 'data/hna/ranking-index.json'), 'utf8'));
    records.push(...countyRecords(rankingIndex));
    try {
      const curated = JSON.parse(await readFile(path.join(DIST, 'data/policy_briefs_curated.json'), 'utf8'));
      records.push(...briefRecords(curated));
    } catch (err) {
      console.warn(`search-index: curated briefs skipped: ${err.message}`);
    }
    const fundingGuide = JSON.parse(await readFile(path.join(DIST, 'data/policy/co-developer-funding-guide.json'), 'utf8'));
    records.push(...fundingProgramRecords(fundingGuide));
    const glossary = JSON.parse(await readFile(path.join(DIST, 'data/glossary.json'), 'utf8'));
    records.push(...glossaryRecords(glossary));
    // An old page name finds the page (or tab) it now redirects to.
    const byUrl = new Map(records.map((r) => [r.u, r]));
    for (const { alias, target } of aliases) {
      const rec = byUrl.get(target) || byUrl.get(target.replace(/#.*$/, ''));
      if (!rec) continue;
      rec.a = rec.a ? `${rec.a} · ${alias}` : alias;
    }
    records.sort((a, b) => a.u.localeCompare(b.u));
    await writeFile(path.join(DIST, 'search-index.json'), JSON.stringify(records));
    console.log(`Generated search-index.json (${records.length} records).`);
  } catch (err) {
    console.warn(`search-index generation skipped: ${err.message}`);
  }
}

function isSkippableHref(href) {
  if (!href) return true;
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith('#')) return true;
  if (trimmed.includes('{{') || trimmed.includes('${')) return true;
  if (/^(?:mailto|tel|sms|javascript|data|blob):/i.test(trimmed)) return true;
  if (trimmed.startsWith('//')) return true;
  return false;
}

function safeDecodePathname(pathname) {
  try {
    return decodeURIComponent(pathname);
  } catch (_) {
    return pathname;
  }
}

async function distTargetExists(relPath) {
  const normalized = toPosix(path.normalize(relPath)).replace(/^(\.\.\/)+/, '');
  if (!normalized || normalized === '.') return true;
  const candidates = [normalized];
  if (normalized.endsWith('/')) candidates.push(`${normalized}index.html`);
  if (!path.extname(normalized)) candidates.push(`${normalized}/index.html`);
  for (const candidate of candidates) {
    if (await existsInDist(candidate)) return true;
  }
  return false;
}

async function validateServedHtmlLinks() {
  const domain = await publicDomain();
  const siteOrigin = `https://${domain}`;
  const missing = [];
  const hrefRe = /\bhref\s*=\s*["']([^"']+)["']/gi;

  async function walk(rel = '') {
    const entries = await readdir(path.join(DIST, rel || '.'), { withFileTypes: true });
    for (const entry of entries) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        await walk(childRel);
        continue;
      }
      if (!entry.name.endsWith('.html') || SERVED_LINK_GUARD_SKIP_HTML.has(toPosix(childRel))) continue;
      const html = await readFile(path.join(DIST, childRel), 'utf8');
      const baseUrl = `${siteOrigin}/${toPosix(childRel)}`;
      let match;
      while ((match = hrefRe.exec(html)) !== null) {
        const href = (match[1] || '').trim();
        if (isSkippableHref(href)) continue;
        let url;
        try {
          url = new URL(href, baseUrl);
        } catch (_) {
          missing.push(`${toPosix(childRel)} -> ${href} (invalid URL)`);
          continue;
        }
        if (url.origin !== siteOrigin) continue;
        const relTarget = safeDecodePathname(url.pathname).replace(/^\/+/, '') || 'index.html';
        if (SERVED_LINK_GUARD_EXEMPT_PATHS.has(relTarget)) continue;
        if (!await distTargetExists(relTarget)) {
          missing.push(`${toPosix(childRel)} -> ${href} (missing ${relTarget})`);
        }
      }
    }
  }

  await walk('');
  if (missing.length) {
    throw new Error(
      'Public build contains served HTML links to files absent from dist/:\n' +
      missing.slice(0, 100).map((m) => `  - ${m}`).join('\n') +
      (missing.length > 100 ? `\n  ... ${missing.length - 100} more` : '')
    );
  }
  console.log('Validated served HTML links against public build output.');
}

async function existsInDist(relPath) {
  try {
    const info = await stat(path.join(DIST, relPath));
    return info.isFile();
  } catch (_) {
    return false;
  }
}

async function filterPublicManifests() {
  const manifestPath = path.join(DIST, 'data', 'manifest.json');
  try {
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    if (manifest && manifest.files && typeof manifest.files === 'object' && !Array.isArray(manifest.files)) {
      const filtered = {};
      for (const [relPath, meta] of Object.entries(manifest.files)) {
        if (!isBlocked(relPath) && await existsInDist(relPath)) {
          filtered[relPath] = meta;
        }
      }
      manifest.files = filtered;
      await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    }
  } catch (_) {
    // Optional legacy manifest; ignore if absent or malformed.
  }

  const explorerManifestPath = path.join(DIST, 'data', '_manifest.json');
  try {
    const manifest = JSON.parse(await readFile(explorerManifestPath, 'utf8'));
    if (manifest && Array.isArray(manifest.files)) {
      const filtered = [];
      for (const entry of manifest.files) {
        const relPath = entry && entry.path ? `data/${entry.path}` : null;
        if (relPath && !isBlocked(relPath) && await existsInDist(relPath)) {
          filtered.push(entry);
        }
      }
      manifest.files = filtered;
      if (manifest.meta) {
        manifest.meta.file_count = filtered.length;
        manifest.meta.total_size_bytes = filtered.reduce((sum, entry) => sum + (Number(entry.size_bytes) || 0), 0);
      }
      await writeFile(explorerManifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    }
  } catch (_) {
    // Optional data-explorer manifest; ignore if absent or malformed.
  }
}

async function acquireBuildLock() {
  for (let attempt = 0; attempt < 240; attempt++) {
    try {
      await mkdir(BUILD_LOCK);
      await writeFile(path.join(BUILD_LOCK, 'owner'), `${process.pid}\n`);
      return;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const info = await stat(BUILD_LOCK).catch(() => null);
      if (info && Date.now() - info.mtimeMs > 5 * 60 * 1000) {
        await rm(BUILD_LOCK, { recursive: true, force: true });
        continue;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  throw new Error('Timed out waiting for another public build to finish.');
}

async function run() {
  await acquireBuildLock();
  try {
    await main();
  } finally {
    await rm(BUILD_LOCK, { recursive: true, force: true });
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
