#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { isSensitive } from '../scripts/lib/public-sensitive-patterns.mjs';
import { briefRenderedText, pageTabs, pageText, redirectAlias, SEARCH_HIDDEN, wordBag } from '../scripts/lib/search-index.mjs';

execFileSync(process.execPath, ['scripts/build-public-site.mjs'], { stdio: 'inherit' });

// The deploy guard rejects the whole artifact if a forbidden file reaches dist,
// and deploy.yml runs on PUSH ONLY — never on pull_request. So a file that trips
// it cannot be caught before merge, and the failure surfaces as every deploy
// failing while main keeps moving and the live site quietly goes stale. That
// happened on 2026-09-15: #1680 added a sixth parquet to a five-entry
// exclusion list. Run the real guard here, where PRs do see it.
execFileSync(process.execPath, ['scripts/audit/public-artifact-guard.mjs', 'dist'], { stdio: 'inherit' });

function jsonLdBlocks(html) {
  return Array.from(html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi))
    .map((match) => JSON.parse(match[1]));
}

function hasSchemaType(blocks, type) {
  return blocks.some((block) => {
    if (block['@type'] === type) return true;
    return Array.isArray(block['@graph']) && block['@graph'].some((node) => node['@type'] === type);
  });
}

const sitemap = await readFile('dist/sitemap.xml', 'utf8');
const sitemapUrls = sitemap.match(/<loc>https:\/\/[^<]+<\/loc>/g) || [];
const placeUrls = sitemap.match(/<loc>https:\/\/[^<]+\/places\/\d{7}\.html<\/loc>/g) || [];
assert(placeUrls.length >= 480, `expected at least 480 place URLs, found ${placeUrls.length}`);
assert(sitemapUrls.length >= 500, `expected sitemap to include public tool pages plus places, found ${sitemapUrls.length}`);
assert(!sitemap.includes('developer-brief'), 'private developer pages must not enter the sitemap');
assert(!sitemap.includes('_template.html'), 'templates must not enter the sitemap');
assert(!sitemap.includes('404.html'), '404 page must not enter the sitemap');
const curated = JSON.parse(await readFile('dist/data/policy_briefs_curated.json', 'utf8'));
const researchIds = curated.briefs.filter((brief) => brief.is_curated).map((brief) => brief.id).sort();
assert(researchIds.length > 0, 'no curated briefs to check in the public sitemap');
const readerUrls = sitemapUrls.filter((url) => url.includes('/research-brief.html'));
assert.deepEqual(readerUrls.map((loc) => new URL(loc.replace(/<\/?loc>/g, '')).searchParams.get('id')).sort(),
  researchIds, 'the public sitemap must link every existing curated id, never the bare reader');
const reader = await readFile('dist/research-brief.html', 'utf8');
assert(reader.includes('data/policy_briefs_curated.json'), 'the built reader must load the shipped curated feed');
const searchIndex = JSON.parse(await readFile('dist/search-index.json', 'utf8'));
assert(!searchIndex.some((record) => record.u === 'research-brief.html'),
  'search must not send readers to a brief URL without an id');

// Search coverage. Each check derives what the index must hold from what the build serves,
// never from a list kept here: a new county, tab, brief, doc or redirect is covered by itself.
const searchUrls = new Set(searchIndex.map((record) => record.u));
const searchable = (record) => [record.t, record.a, record.k, record.d, record.b].join(' ').toLowerCase();

const ranking = JSON.parse(await readFile('dist/data/hna/ranking-index.json', 'utf8'));
const counties = ranking.rankings.filter((row) => row.type === 'county');
assert.equal(counties.length, 64, 'the ranking index should list all 64 Colorado counties');
for (const county of counties) {
  const record = searchIndex.find((r) => r.u.startsWith(`housing-needs-assessment.html?geoid=${county.geoid}&`));
  assert(record, `search must find ${county.name} (${county.geoid})`);
  assert(record.t.includes(county.name), `${county.geoid}'s search title must carry the name the ranking index gives it`);
}

for (const brief of curated.briefs.filter((b) => b.is_curated)) {
  const record = searchIndex.find((r) => r.u === `research-brief.html?id=${encodeURIComponent(brief.id)}`);
  assert(record, `search must find curated brief ${brief.id}`);
  // Everything the reader renders, long-form sections included, must be searchable too.
  const rendered = briefRenderedText(brief).join(' ');
  const missing = wordBag(pageText(rendered)).split(' ').filter((w) => w.length >= 4 && !searchable(record).includes(w));
  assert.deepEqual(missing.slice(0, 5), [], `brief ${brief.id}: rendered words missing from its search record`);
}

// Every funding program opens its own card from search; the cards are drawn from JSON,
// so the tab's static HTML does not carry their names.
const fundingGuide = JSON.parse(await readFile('dist/data/policy/co-developer-funding-guide.json', 'utf8'));
assert(fundingGuide.programs.length > 0, 'no funding programs to check in search');
for (const program of fundingGuide.programs) {
  const record = searchIndex.find((r) => r.u === `colorado-deep-dive.html?program=${encodeURIComponent(program.id)}#tab-funding`);
  assert(record, `search must find funding program ${program.id}`);
  assert(record.t.includes(program.name), `${program.id}'s search title must carry the program's name`);
}

const servedDocs = (await readdir('dist/docs', { recursive: true })).filter((name) => name.endsWith('.md'));
assert(servedDocs.length > 0, 'no public methodology docs found to check in search');
// Contributor notes the build serves (SEARCH_HIDDEN) are left out on purpose; every other doc is found.
for (const name of servedDocs) {
  const rel = `docs/${name.split(path.sep).join('/')}`;
  if (SEARCH_HIDDEN.has(rel)) assert(!searchUrls.has(rel), `search must leave out ${rel} (${SEARCH_HIDDEN.get(rel)})`);
  else assert(searchUrls.has(rel), `search must find ${rel}`);
}

const servedRootPages = (await readdir('dist')).filter((name) => name.endsWith('.html'));
let tabbedPages = 0;
let redirects = 0;
for (const name of servedRootPages) {
  const html = await readFile(`dist/${name}`, 'utf8');
  const tabs = pageTabs(html);
  if (tabs.length > 1) {
    tabbedPages++;
    tabs.forEach((tab, i) => {
      const url = i === 0 ? name : `${name}#${tab.id}`;
      const record = searchIndex.find((r) => r.u === url);
      assert(record, `search must have its own result for the "${tab.label}" tab of ${name}`);
      assert(record.k.includes(tab.label), `${url}'s result must carry its tab's label, "${tab.label}"`);
    });
  }
  const redirect = redirectAlias(name, html);
  if (redirect && !searchUrls.has(name) && !isSensitive(redirect.alias)) {
    redirects++;
    const target = searchIndex.find((r) => r.u === redirect.target) ||
      searchIndex.find((r) => r.u === redirect.target.replace(/#.*$/, ''));
    assert(target, `${name} redirects to ${redirect.target}, which search does not index`);
    assert((target.a || '').includes(redirect.alias), `searching "${redirect.alias}" must find ${redirect.target}, where ${name} now goes`);
  }
  // Every word a reader can see on an untabbed page is searchable, unless the page hit the word cap.
  // Not the sitemap page: it names every page, so its words would match every search; the build
  // indexes it by its title and headings only.
  const record = tabs.length > 1 || name === 'sitemap.html' ? null : searchIndex.find((r) => r.u === name);
  if (record && (record.b || '').split(' ').length < 1499) {
    const text = searchable(record);
    const missing = wordBag(pageText(html)).split(' ')
      .filter((word) => word.length >= 4 && !text.includes(word));
    assert.deepEqual(missing.slice(0, 5), [], `${name}: visible words missing from its search record`);
  }
}
assert(tabbedPages > 0, 'no page with page-level tabs found; the tab coverage check checked nothing');
assert(redirects > 0, 'no redirect stubs found; the old-name check checked nothing');

// The ranking js/site-search.js applies, run against the built index.
const { rank } = createRequire(import.meta.url)('../js/site-search.js');
const runSearch = (q) => rank(searchIndex, q);
const firstFor = (q) => (runSearch(q)[0] || {}).u;
const constructionTab = searchIndex.find((r) => /construction/i.test(r.u + r.k) && r.u.includes('#'));
assert(constructionTab, 'expected a Construction Labor & Costs tab result');
assert.equal(firstFor(constructionTab.k.split(' · ')[0]), constructionTab.u, 'a tab\'s own name must rank that tab first');
assert(firstFor(counties[0].name).startsWith(`housing-needs-assessment.html?geoid=${counties[0].geoid}&`),
  `searching "${counties[0].name}" must rank the county first`);
const bodyOnly = (q) => rank([{ t: 'Page', u: 'p.html', d: '', k: '', b: 'family dynamic' }], q);
assert.equal(bodyOnly('ami').length, 0, 'body words match from the start of a word: "ami" must not hit "family"');
assert.equal(bodyOnly('fam').length, 1, 'a body word must match its own prefix');

const index = await readFile('dist/index.html', 'utf8');
const indexJsonLd = jsonLdBlocks(index);
assert(hasSchemaType(indexJsonLd, 'Organization'), 'index must include Organization JSON-LD');
assert(hasSchemaType(indexJsonLd, 'WebSite'), 'index must include WebSite JSON-LD');

const silt = await readFile('dist/places/0870195.html', 'utf8');
const siltJsonLd = jsonLdBlocks(silt);
assert(hasSchemaType(siltJsonLd, 'Place'), 'place pages must include Place JSON-LD');
assert(hasSchemaType(siltJsonLd, 'Dataset'), 'place pages must include Dataset JSON-LD');
assert(JSON.stringify(siltJsonLd).includes('"identifier":"0870195"'), 'place JSON-LD must include its GEOID');

// One canonical address per page (Search Console, 7 Dec 2026: "Duplicate without user-selected canonical").
// GitHub Pages serves /about and /about.html as one file, so every indexable page must name its own address, and
// a forward or a copy must name a page that names itself (no chains). Derived from what dist serves, not a list.
{
  const base = 'https://cohoanalytics.com/';
  const canonTags = (html) => html.match(/<link\b[^>]*\brel=["']?canonical["']?[^>]*>/gi) || [];
  const hrefOf = (tag) => (/\bhref=["']([^"']*)["']/i.exec(tag) || [])[1];
  const noindex = (html) => /<meta[^>]+name=["']?robots["']?[^>]+content=["'][^"']*noindex/i.test(html);
  const pages = new Map();
  async function walkHtml(rel = '') {
    for (const entry of await readdir(path.join('dist', rel || '.'), { withFileTypes: true })) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) { if (!(rel === '' && ['data', 'js', 'css', 'vendor'].includes(entry.name))) await walkHtml(childRel); continue; }
      if (entry.name.endsWith('.html')) pages.set(childRel, await readFile(path.join('dist', childRel), 'utf8'));
    }
  }
  await walkHtml();
  const urlOf = (rel) => base + rel.replace(/(^|\/)index\.html$/, '$1');
  const byUrl = new Map([...pages.keys()].map((rel) => [urlOf(rel), rel]));
  const selfCanonical = new Set();
  let checked = 0;
  for (const [rel, html] of pages) {
    const tags = canonTags(html);
    if (noindex(html) || rel === '404.html' || rel === 'research-brief.html') {
      assert.equal(tags.length, 0, `${rel}: a page that is not indexed, or names its address at run time, carries no static canonical`);
      continue;
    }
    assert.equal(tags.length, 1, `${rel}: an indexable page needs exactly one canonical, found ${tags.length}`);
    const href = hrefOf(tags[0]);
    assert(href && href.startsWith(base), `${rel}: canonical must be an absolute ${base} address, got ${href}`);
    const target = byUrl.get(href);
    assert(target, `${rel}: canonical ${href} is not a page the build serves`);
    assert.equal(hrefOf(canonTags(pages.get(target))[0] || ''), href, `${rel}: canonical ${href} names a page that names another (a chain)`);
    if (href === urlOf(rel)) selfCanonical.add(href);
    checked++;
  }
  // A forwarded address (js/path-resolver.js MOVED_PAGES) and a short-page copy stand in for another page,
  // so their canonical must name that page, never themselves.
  const resolverJs = await readFile('dist/js/path-resolver.js', 'utf8');
  const movedFiles = [...(/var MOVED_PAGES = (\{[^;]*\});/.exec(resolverJs) || [, ''])[1].matchAll(/^\s*'([^']+\.html)'\s*:/gm)].map((m) => m[1]);
  assert(movedFiles.length >= 10, `expected the forwarded pages from MOVED_PAGES, read ${movedFiles.length}`);
  for (const rel of [...movedFiles, 'market-analysis.html'].filter((f) => pages.has(f))) {
    assert.notEqual(hrefOf(canonTags(pages.get(rel))[0] || ''), urlOf(rel), `${rel} forwards or copies another page, so it must not be its own canonical`);
  }
  assert(checked >= 500, `expected the canonical check to cover the public pages, covered ${checked}`);
  assert(pages.has('assets/co-housing-costs/maps/co_county_vacancy_latest.html') ? noindex(pages.get('assets/co-housing-costs/maps/co_county_vacancy_latest.html')) : true,
    'embedded map fragments are marked noindex');
  const listed = sitemapUrls.map((loc) => loc.replace(/<\/?loc>/g, '')).filter((loc) => !loc.includes('/research-brief.html?'));
  assert.deepEqual(listed.filter((loc) => !selfCanonical.has(loc)), [], 'the sitemap lists only pages that are their own canonical');
  assert(/canonical\.href = 'https:\/\/cohoanalytics\.com\/research-brief\.html\?id=' \+ encodeURIComponent\(brief\.id\)/.test(reader),
    'the brief reader names each brief\'s own address as its canonical');
}

console.log(`Public build metadata: PASS (${sitemapUrls.length} URLs, ${placeUrls.length} place URLs, ${searchIndex.length} search records)`);
