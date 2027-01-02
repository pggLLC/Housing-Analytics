#!/usr/bin/env node
/**
 * url-health-sweep.mjs  (F14, 2026-05-26)
 *
 * Periodic URL health monitor. Distinct from `source-url-sweep.mjs` which
 * is a PR-time blocking check over changed files; this one runs on a cron,
 * sweeps ALL external URLs in the repo, and maintains a persistent
 * `data/url-health.json` cache used both for:
 *
 *   1. Browser display — OF / Compare / HNA pages can show "verified
 *      YYYY-MM-DD" next to external resource links so users know the
 *      data is current.
 *   2. Weekly issue filing — diff vs. last sweep surfaces newly-broken
 *      URLs as a single GitHub issue for maintainer triage.
 *
 * Scans:
 *   - data/hna/local-resources.json (every URL field)
 *   - data/policy/*.json
 *   - All root-level *.html (anchor hrefs)
 *   - docs/**\/*.md (markdown URL references)
 *
 * Cache shape (data/url-health.json):
 *   {
 *     "lastSweepAt": "2026-05-26T...",
 *     "urlCount": 234,
 *     "byUrl": {
 *       "https://example.com/...": {
 *         "status": "ok" | "broken" | "auth" | "timeout" | "allow",
 *         "httpStatus": 200,
 *         "lastCheckedAt": "2026-05-26T...",
 *         "lastOkAt":       "2026-05-26T...",   // preserved if status !== ok
 *         "firstSeenAt":    "2026-05-26T...",   // preserved across sweeps
 *         "redirectTo":     "https://...",      // when applicable
 *         "consecutiveFailures": 0
 *       }
 *     }
 *   }
 *
 * CLI:
 *   node scripts/audit/url-health-sweep.mjs                 # full sweep + write cache
 *   node scripts/audit/url-health-sweep.mjs --diff-only     # print newly-broken since last sweep
 *   node scripts/audit/url-health-sweep.mjs --dry-run       # probe + report, don't write cache
 *   node scripts/audit/url-health-sweep.mjs --list-urls     # print collected URLs, don't probe
 *
 * Exit codes:
 *   0 — sweep completed (regardless of how many URLs failed)
 *   2 — script-level failure (filesystem error, etc.)
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BROWSER_USER_AGENT,
  BROWSER_ACCEPT,
  checkUrl,
  diffConfirmedSweeps,
  isSkippableUrl,
  looksLikeCspValue,
  sanitizeExtractedUrl
} from './url-health-policy.mjs';
import { isTemporaryLink } from './url-temporary-link.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const CACHE_PATH = path.join(ROOT, 'data', 'url-health.json');

const TIMEOUT_MS = 10_000;
const CONCURRENT = 6;
const NOW = new Date().toISOString();

const DRY_RUN  = process.argv.includes('--dry-run');
const DIFF_ONLY = process.argv.includes('--diff-only');
// Print what collection produced without probing anything. Used to audit the
// extractor and to prune cache entries the extractor no longer yields.
const LIST_URLS = process.argv.includes('--list-urls');

// Re-use the allow-list from source-url-sweep — these are known-good URLs
// that block CI user-agents (DOL, BLS, CHFA QAP, etc.). Keep in sync.
const ALLOW_LIST = new Set([
  // St. Vrain Habitat for Humanity (data/hna/local-resources.json, Boulder County group): CI's fetch fails on the
  // host, but the page loads with its own title ("St. Vrain Habitat, affordable homes in Longmont") to a client
  // outside CI, read 2026-12-20 (HA #3427).
  'https://stvrainhabitat.org/',
  // Preservation in Colorado (preservation-guide.html): colorado.gov answers scripted clients with 403; all three
  // read through a web reader 2026-12-10 (DOH Sell a Park; DOLA Prop 123 unit counting; CHFA Prop 123 slides on OEDIT).
  'https://doh.colorado.gov/sell-a-park',
  'https://cdola.colorado.gov/unit-counting',
  'https://oedit.colorado.gov/sites/coedit/files/documents/chfa_prop_123_stakeholder_engagement_meeting_slides_1_1.pdf',
  // laplatahousing.colorado.gov (CloudFront) answers CI with 404 and other
  // scripted clients with 403, but serves these documents to a reader fetch;
  // both read 2026-11-12 (RHA DIDF release; RHA Resolution 2025-05). Cited by
  // data/policy/local-housing-funds.json (La Plata catalyst fund records).
  'https://laplatahousing.colorado.gov/sites/laplatahousing/files/documents/DIDF%20Funds%20RHA%20Press%20Release%204.3.24.pdf',
  'https://laplatahousing.colorado.gov/sites/laplatahousing/files/documents/Resolution%2025-05_Catalyst%20Transfer_251211.pdf',
  // Colorado Springs Chamber & EDC — 403s every non-browser client, including
  // curl with a full browser UA, but loads normally in a real browser
  // (verified 2026-09-09: "Business in Colorado Springs | Colorado Springs
  // Chamber & EDC", redirects www -> apex). WAF bot-blocking, not rot (#1549).
  'https://www.coloradospringschamberedc.com/',
  'https://coloradospringschamberedc.com/',
  // Bot-blocked / transient hosts verified live in a real browser during the
  // 2026-07-20 weekly sweep triage (#1268). All returned 200 (or a Cloudflare
  // bot-gate for congress.gov) with a browser UA; none are genuinely dead.
  // Keep in sync with source-url-sweep.mjs.
  // Redfin WAF returns 405 to CI; verified live 2026-10-05; cited by
  // data/market/redfin-city-observations-co.json
  // (Colorado Springs supplement, #2089).
  'https://www.redfin.com/city/4147/CO/Colorado-Springs/housing-market',
  // CBS News returns 406 to CI probes; verified live 2026-10-20 (200 with a
  // browser UA); cited by data/deals/arapahoe-psh-aurora.json.
  'https://www.cbsnews.com/colorado/news/us-bank-grant-brothers-redevelopment-build-affordable-homes-aurora',
  // Same CBS 406 to CI; verified live 2026-10-21 (200 with a browser UA);
  // cited by data/deals/grove-at-cottonwood-broomfield.json.
  'https://www.cbsnews.com/colorado/news/new-neuro-diverse-affordable-housing-broomfield',
  // CBS 406 to CI; verified live 2026-10-30; cited by the neuro-inclusive housing brief.
  'https://www.cbsnews.com/colorado/news/nonprofit-castle-rock-hotel-housing-adults-intellectual-developmental-disabilities',
  // cited by data/deals/harvest-hill-broomfield.json; verified live 2026-10-21.
  'https://www.cbsnews.com/colorado/news/harvest-hill-broomfield-groundbreaking-affordable-housing/',
  // Kittle Property Group answers non-browser clients with a 307 loop; verified
  // live 2026-10-21 (200 with a browser UA); cited by data/deals/compass-pointe-pueblo.json.
  'https://kittleproperties.com/uncategorized/bringing-sought-after-rental-housing-to-pueblo-colorado/',
  // FinancialContent's Business Wire reprint loops redirects for non-browser clients; verified
  // live 2026-10-21 (200 with a browser UA); cited by data/deals/addie-at-metro-center-aurora.json.
  'https://markets.financialcontent.com/woonsocketcall/article/bizwire-2024-1-8-april-housing-and-dominium-bring-development-partnership-to-colorado-with-plans-for-222-new-affordable-housing-units',
  'https://cdphe.colorado.gov/air-pollution/building-performance-standard-rule',
  'https://dpt.colorado.gov/property-tax-exemption-for-senior-citizens-and-veterans-with-a-disability',
  'https://federalfunds.colorado.gov/solar-for-all',
  'https://www.aspendailynews.com/news/aspen-voters-approve-tax-on-strs/article_38fb65be-5fd1-11ed-a044-07397408fcc4.html',
  'https://www.colorado.gov/governor/news/polis-administration-announces-funding-support-large-building-energy-efficiency-and',
  'https://www.congress.gov/bill/119th-congress/house-bill/2854',
  'https://www.congress.gov/bill/119th-congress/senate-bill/1686',
  'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Transportation/MapServer/2/query',
  'https://pagosasprings.co.gov/AgendaCenter',
  'https://overpass-api.de/api/interpreter',
  // MCDC Geocorr: Node fetch from CI fails before any HTTP status on every try
  // since 2026-10-24, and curl fails certificate verification. Cited by
  // methods.html as an example block-weighted crosswalk; recheck in a browser.
  "https://mcdc.missouri.edu/applications/geocorr.html",
  'https://ffiec.cfpb.gov/v2/data-browser-api/view/aggregations',
  'https://www.novoco.com/',
  'https://www.ncsha.org/',
  'https://www.congress.gov/',
  'https://www.cbre.com/insights',
  'https://www.ffiec.gov/craadweb/main.aspx',
  'https://www.dol.gov/agencies/whd/government-contracts/construction',
  // Verified 2026-08-16: these agency pages return HTTP 403 even with the
  // shared browser UA. They are true WAF bot-blocks, not missing pages.
  'https://www.dol.gov/general/topic/benefits-other',
  'https://www.rd.usda.gov/programs-services/single-family-housing-programs/single-family-housing-direct-home-loans',
  'https://www.rd.usda.gov/programs-services/single-family-housing-programs/single-family-housing-guaranteed-loan-program',
  'https://cdola.colorado.gov/commitment-filings',
  'https://cdola.colorado.gov/housing',
  'https://cdola.colorado.gov/prop123',
  // DOLA releases cited by southwest awards in dola-awards.json. cdola.colorado.gov
  // answers CI with 404; both read live through a web reader 2026-10-30.
  'https://cdola.colorado.gov/press-release/more-than-17-million-has-been-granted-by-the-department-of-local-affairs-to-support',
  'https://cdola.colorado.gov/press-release/the-department-of-local-affairs-awards-over-31m-in-second-round-of-the',
  // HNA renderer source links that are public agency/program landing pages
  // but block or reset CI fetches. Keep in sync with source-url-sweep.mjs.
  'https://co.chfainfo.com/',
  'https://co.chfainfo.com/find-a-tax-credit-property',
  'https://www.rd.usda.gov/programs-services/multifamily-housing-programs/',
  'https://storage.googleapis.com/co-publicdata/profiles-county.csv',
  'https://storage.googleapis.com/co-publicdata/components-change-county.csv',
  'https://storage.googleapis.com/co-publicdata/sya-county.csv',
  // P5: removed 'https://trading-api.kalshi.com/trade-api/v2' — experimental
  // sentiment overlay not used in production scoring; the endpoint rate-limits
  // anonymous requests to 429 which polluted the broken-URL report.
  'https://www.bls.gov/cew/',
  'https://www.bls.gov/ppi/',
  'https://www.bls.gov/ppi',
  'https://www.bls.gov/cps',
  'https://www.bls.gov/jlt',
  'https://www.bls.gov/lau/',
  'https://www.bls.gov/data/',
  'https://dlg.colorado.gov/',
  'https://lehd.ces.census.gov/data/lodes/LODES8/',
  'https://lehd.ces.census.gov/doc/help/onthemap/LODESTechDoc.pdf',
  'https://www.jchs.harvard.edu/',
  // Town of Bayfield: Cloudflare challenge to every non-browser client
  // (403, cf-mitigated: challenge); verified in a browser 2026-10-29.
  'https://www.bayfieldgov.org/',
  // SAGE (AERA Open) and the LODES 2023 and 2024 primary-jobs files answer 403 to non-browser clients;
  // both verified in a browser 2026-10-29 (cited on commuting.html and in commute-strength.json).
  'https://doi.org/10.1177/23328584241287792',
  'https://lehd.ces.census.gov/data/lodes/LODES8/co/od/co_od_main_JT01_2023.csv.gz',
  'https://lehd.ces.census.gov/data/lodes/LODES8/co/od/co_od_main_JT01_2024.csv.gz',
  'https://lehd.ces.census.gov/data/lodes/LODES8/co/co_xwalk.csv.gz',
  'https://www.fema.gov/flood-maps',
  'https://www.rd.usda.gov/data-sets/multi-family-housing-rentals',
  // Employer, school and hospital home pages in local-resources.json that
  // block CI probes but opened in a real browser on 2026-12-18.
  'https://craighospital.org/',
  'https://www.bannerhealth.com/',
  'https://www.bannerhealth.com/locations/greeley/north-colorado-medical-center',
  'https://www.hpe.com/',
  'https://www.ibm.com/',
  'https://www.cortez.k12.co.us/',
  'https://www.moffatsd.org/',
  'https://home.army.mil/carson/',
  // Public data/news/program sources that are live in browsers but regularly
  // hit Census session handling or publisher/agency WAFs from CI probes.
  'https://data.census.gov/',
  'https://data.census.gov/table/ACSDP5Y2023.DP03',
  'https://data.census.gov/table/ACSDP5Y2023.DP04',
  'https://data.census.gov/table/ACSDP5Y2023.S0801',
  'https://data.census.gov/table/ACSDP5Y2024.DP03',
  'https://data.census.gov/table/ACSDP5Y2024.DP04',
  'https://data.census.gov/table/ACSDP5Y2024.DP05',
  'https://data.census.gov/table/ACSDT1Y2023.B25014',
  'https://data.census.gov/table/ACSDT1Y2023.B25070',
  'https://data.census.gov/table/ACSDT5Y2023.B19001',
  'https://data.census.gov/table/ACSDT5Y2023.B25063',
  'https://www.aspendailynews.com/news/real-estate-transfer-taxes-generated-24m-for-aspen-in-2024/article_ddb7c460-d4b1-11ef-a44f-c73b4485ca71.html',
  'https://www.aspendailynews.com/election2024/worker-housing-1a-question-wins-in-pitco-snowmass/article_cc595d4c-9c02-11ef-ab38-ab00dd3f75ac.html',
  'https://www.aspendailynews.com/news/pitco-to-give-2-million-more-to-housing-coalition/article_fc9686ac-dc33-4227-a0ef-6fd7a3036cea.html',
  'https://kdvr.com/2018/08/28/new-marijuana-taxes-will-fund-affordable-housing-in-denver/',
  'https://kdvr.com/news/new-marijuana-taxes-will-fund-affordable-housing-in-denver/',
  'https://www.fcgov.com/socialsustainability/landbank',
  'https://www.fcgov.com/socialsustainability/developmentincentives',
  'https://www.colorado.gov/governor/news/11451-laying-groundwork-more-housing-affordable-polis-administration-announces-first',
  'https://homesfund.org/mortgage-assistance/',
  'https://www.themountainmail.com/news/article_d76b5c16-0d6a-11ef-8fd8-6794e7e5b324.html',
  'https://polymarket.com/event/april-unemployment-rate-372',
  'https://polymarket.com/event/fed-decision-in-april',
  'https://polymarket.com/event/fed-decision-in-june-825',
  'https://polymarket.com/event/gdp-growth-in-2026',
  'https://polymarket.com/event/how-high-will-inflation-get-in-2026',
  'https://polymarket.com/event/how-many-fed-rate-cuts-in-2026',
  'https://polymarket.com/event/tech-layoffs-up-or-down-in-2026',
  'https://polymarket.com/event/us-recession-by-end-of-2026',
  'https://polymarket.com/event/what-will-the-median-home-value-in-chicago-be-on-april-30',
  'https://polymarket.com/event/what-will-the-median-home-value-in-the-los-angeles-metro-area-be-on-april-30',
  'https://polymarket.com/event/what-will-the-median-home-value-in-the-us-be-on-april-30',
  // Bot-blocked / transient hosts verified live in a real browser during the
  // 2026-07-30 weekly sweep triage (#1326). All returned 200 with a browser UA
  // (novoco Cloudflare-gates CI but both tool pages render live); none are dead.
  // Keep in sync with source-url-sweep.mjs.
  'https://andthewest.stanford.edu/2019/astride-two-wests-colorado-county-faces-a-tricky-economic-balance/',
  'https://www.chaffeecountytimes.com/news/chaffee-county-rejects-lodging-tax/article_53e3089a-a079-48b4-a8c8-9c5c0e76db4b.html',
  'https://www.deltaschools.com/',
  'https://www.novoco.com/products/novogradac-qualified-census-tract-estimator',
  'https://www.novoco.com/resource-centers/affordable-housing-tax-credits/rent-income-limit-calculator',
  'https://www.purgatory.ski/',
  // Weekly sweep 2026-11-08 (#2744). These load for a normal client; the sweep
  // is blocked or times out. Keep in sync with source-url-sweep.mjs.
  // FRED series pages time out for automated clients (every fred.stlouisfed.org
  // /series page in data/url-health.json does). Both series are live: the FRED
  // API fetch writes them to data/fred-data.json daily. Cited by
  // economic-dashboard.html and js/census-geo.js.
  'https://fred.stlouisfed.org/series/COMPUTSA',
  'https://fred.stlouisfed.org/series/UNDCONTSA',
  // CBS News returns 406 to CI probes; 200 with a plain client 2026-11-08;
  // cited by data/deals/warren-village-iii-denver.json.
  'https://www.cbsnews.com/colorado/news/crews-break-ground-on-warren-village-iii-affordable-housing-services-expansion/',
  // 1310 KFKA returns 503 to CI on two sweeps; 200 with a plain client
  // 2026-11-08 ("Construction Underway On Housing Development In Greeley");
  // cited by data/deals/starrise-at-north-weld-village-greeley.json.
  'https://1310kfka.com/news/06/construction-underway-on-housing-development-in-greeley/'
]);

/* ── URL collection ───────────────────────────────────────────────── */

function isHttpUrl(s) {
  return typeof s === 'string' && /^https?:\/\//i.test(s);
}

// Sanitize first (decode entities, shed prose/markdown/CSP punctuation), then
// canonicalize. Returns null when the raw match was never a URL.
function normalizeUrl(url) {
  const cleaned = sanitizeExtractedUrl(url);
  if (!cleaned) return null;
  try {
    const u = new URL(cleaned);
    u.hash = '';
    return u.toString();
  } catch (_) {
    return cleaned;
  }
}

function addUrl(set, raw) {
  const normalized = normalizeUrl(raw);
  if (normalized) set.add(normalized);
}

function collectUrlsFromObject(obj, out = []) {
  if (obj == null) return out;
  if (typeof obj === 'string') {
    if (isHttpUrl(obj)) out.push(obj);
    return out;
  }
  if (Array.isArray(obj)) {
    for (const v of obj) collectUrlsFromObject(v, out);
    return out;
  }
  if (typeof obj === 'object') {
    for (const v of Object.values(obj)) collectUrlsFromObject(v, out);
  }
  return out;
}

async function collectAllUrls() {
  const urls = new Set();

  // 1. data/hna/local-resources.json (every URL field)
  try {
    const lr = JSON.parse(await fs.readFile(path.join(ROOT, 'data/hna/local-resources.json'), 'utf8'));
    for (const u of collectUrlsFromObject(lr)) addUrl(urls, u);
  } catch (_) {}

  // 1b. data/hna/local-studies-additions.json (hand-checked studies and plans)
  try {
    const la = JSON.parse(await fs.readFile(path.join(ROOT, 'data/hna/local-studies-additions.json'), 'utf8'));
    for (const u of collectUrlsFromObject(la)) addUrl(urls, u);
  } catch (_) {}

  // 2. data/policy/*.json
  try {
    const policyDir = path.join(ROOT, 'data', 'policy');
    const policyFiles = await fs.readdir(policyDir);
    for (const f of policyFiles.filter((f) => f.endsWith('.json'))) {
      try {
        const parsed = JSON.parse(await fs.readFile(path.join(policyDir, f), 'utf8'));
        for (const u of collectUrlsFromObject(parsed)) addUrl(urls, u);
      } catch (_) {}
    }
  } catch (_) {}

  // 2b. data/deals/*.json (hand-researched deal summaries: sources and pictures)
  try {
    const dealsDir = path.join(ROOT, 'data', 'deals');
    const dealFiles = await fs.readdir(dealsDir);
    for (const f of dealFiles.filter((f) => f.endsWith('.json') && f !== 'index.json')) {
      try {
        const parsed = JSON.parse(await fs.readFile(path.join(dealsDir, f), 'utf8'));
        for (const u of collectUrlsFromObject(parsed)) addUrl(urls, u);
      } catch (_) {}
    }
  } catch (_) {}

  // 3. Root-level *.html files (href attrs)
  const hrefRx = /href\s*=\s*["']([^"']+)["']/gi;
  const rootEntries = await fs.readdir(ROOT, { withFileTypes: true });
  for (const e of rootEntries) {
    if (!e.isFile() || !e.name.toLowerCase().endsWith('.html')) continue;
    const src = await fs.readFile(path.join(ROOT, e.name), 'utf8');
    let m;
    while ((m = hrefRx.exec(src)) !== null) {
      const href = (m[1] || '').trim();
      if (isHttpUrl(href)) addUrl(urls, href);
    }
  }

  // 4. docs/**/*.md (markdown URL refs, link refs, and bare URLs)
  async function walkMd(dir) {
    let entries;
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch (_) { return; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        await walkMd(p);
      } else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) {
        const src = await fs.readFile(p, 'utf8');
        for (const line of src.split(/\r?\n/)) {
          // A documented Content-Security-Policy value is a list of source
          // expressions, not of fetchable documents. Probing them yields
          // wildcard hosts and directive-separator fragments that can never
          // return 200 (#1552).
          if (looksLikeCspValue(line)) continue;
          const rx = /https?:\/\/[^\s"'`<>)\]]+/g;
          let m;
          while ((m = rx.exec(line)) !== null) {
            addUrl(urls, m[0]);
          }
        }
      }
    }
  }
  await walkMd(path.join(ROOT, 'docs'));

  return [...urls].sort();
}

/* ── Probe ────────────────────────────────────────────────────────── */

async function probeUrl(url) {
  const skipReason = isSkippableUrl(url);
  if (skipReason) {
    return { url, status: 'skip', httpStatus: null, redirectTo: null, message: skipReason };
  }
  if (ALLOW_LIST.has(url)) {
    return { url, status: 'allow', httpStatus: null, redirectTo: null, message: 'allow-listed' };
  }
  const ac = new AbortController();
  const timeout = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    let res;
    try {
      res = await fetch(url, {
        method: 'HEAD', redirect: 'follow', signal: ac.signal,
        headers: { 'User-Agent': BROWSER_USER_AGENT, 'Accept': BROWSER_ACCEPT }
      });
      // Some otherwise-live servers reject or mishandle HEAD with statuses
      // beyond 403/405 (FHLB Topeka returns 500). Confirm every non-OK HEAD
      // with the existing lightweight GET path before calling it broken.
      if (!res.ok) {
        res = await fetch(url, {
          method: 'GET', redirect: 'follow', signal: ac.signal,
          headers: { Range: 'bytes=0-0', 'User-Agent': BROWSER_USER_AGENT, 'Accept': BROWSER_ACCEPT }
        });
      }
    } catch (_) {
      res = await fetch(url, {
        method: 'GET', redirect: 'follow', signal: ac.signal,
        headers: { Range: 'bytes=0-0', 'User-Agent': BROWSER_USER_AGENT, 'Accept': BROWSER_ACCEPT }
      });
    }
    clearTimeout(timeout);
    // A temporary signed link (isTemporaryLink) expires within minutes: storing it
    // would make url-health.json carry a link that fails the new-link check (#3639).
    const redirectTo = (res.url && normalizeUrl(res.url) !== url && !isTemporaryLink(res.url)) ? normalizeUrl(res.url) : null;
    if (res.ok) return { url, status: 'ok', httpStatus: res.status, redirectTo, message: '' };
    // Parity with source-url-sweep.mjs's F162 bucket, which already treats the
    // 401/403/407/429 cluster as "server is alive, it just declined this
    // client" rather than rot. 407 was missing here and would have fallen
    // through to 'broken'.
    if (res.status === 401 || res.status === 403 || res.status === 407) {
      return { url, status: 'auth', httpStatus: res.status, redirectTo, message: 'auth-required' };
    }
    if (res.status === 404) {
      return { url, status: 'broken', httpStatus: 404, redirectTo, message: 'not found' };
    }
    // 429 is the one status that positively PROVES the host is alive: it is the
    // server answering "you are asking too often". Routing it into 'broken' as
    // an "unexpected status" reported our own repo's workflow file as a dead
    // link on the 2026-09-11 sweep (#1591) purely because the sweep's own
    // concurrency tripped github.com's rate limiter.
    if (res.status === 429) {
      return { url, status: 'ratelimit', httpStatus: 429, redirectTo, message: 'rate-limited' };
    }
    return { url, status: 'broken', httpStatus: res.status, redirectTo, message: 'unexpected status' };
  } catch (err) {
    clearTimeout(timeout);
    if (err && (err.name === 'AbortError' || /aborted|timeout/i.test(String(err)))) {
      return { url, status: 'timeout', httpStatus: null, redirectTo: null, message: 'timeout' };
    }
    return { url, status: 'broken', httpStatus: null, redirectTo: null, message: String(err).slice(0, 120) };
  }
}

async function probeAll(urls) {
  const results = new Array(urls.length);
  let i = 0;
  async function worker() {
    while (i < urls.length) {
      const idx = i++;
      results[idx] = await checkUrl(urls[idx], probeUrl);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENT }, worker));
  return results;
}

/* ── Cache merge ──────────────────────────────────────────────────── */

async function loadCache() {
  try {
    const raw = await fs.readFile(CACHE_PATH, 'utf8');
    return JSON.parse(raw);
  } catch (_) {
    return { lastSweepAt: null, urlCount: 0, byUrl: {} };
  }
}

function mergeIntoCache(prev, results) {
  const byUrl = {};
  for (const r of results) {
    const existing = prev.byUrl[r.url] || {};
    const entry = {
      status: r.status,
      httpStatus: r.httpStatus ?? null,
      lastCheckedAt: NOW,
      // 'skip' is treated as a non-failure (development artifact / template
      // placeholder / API endpoint reference) so it doesn't pollute the
      // failure metrics in the Data Health dashboard.
      lastOkAt: (r.status === 'ok' || r.status === 'allow' || r.status === 'skip') ? NOW : (existing.lastOkAt || null),
      firstSeenAt: existing.firstSeenAt || NOW,
      consecutiveFailures: (r.status === 'ok' || r.status === 'allow' || r.status === 'skip')
        ? 0
        : (existing.consecutiveFailures || 0) + 1
    };
    if (r.redirectTo) entry.redirectTo = r.redirectTo;
    byUrl[r.url] = entry;
  }
  return { lastSweepAt: NOW, urlCount: results.length, byUrl };
}

/* ── Main ─────────────────────────────────────────────────────────── */

async function main() {
  console.error('[url-health] Collecting URLs from repo…');
  const urls = await collectAllUrls();
  console.error(`[url-health] ${urls.length} unique URLs found.`);

  if (LIST_URLS) {
    for (const u of urls) console.log(u);
    return;
  }

  const prev = await loadCache();

  if (DIFF_ONLY) {
    // Print last cache's summary without re-probing
    const totalBroken = Object.values(prev.byUrl).filter((e) => e.status === 'broken' || e.status === 'timeout').length;
    console.log(JSON.stringify({
      lastSweepAt: prev.lastSweepAt,
      totalUrls: Object.keys(prev.byUrl).length,
      totalBroken
    }, null, 2));
    return;
  }

  console.error(`[url-health] Probing ${urls.length} URLs (concurrency=${CONCURRENT}, timeout=${TIMEOUT_MS}ms)…`);
  const t0 = Date.now();
  const results = await probeAll(urls);
  const ms = Date.now() - t0;
  console.error(`[url-health] Probed ${results.length} URLs in ${(ms / 1000).toFixed(1)}s.`);

  const next = mergeIntoCache(prev, results);
  const diff = diffConfirmedSweeps(prev, next);

  const summary = {
    lastSweepAt: NOW,
    urlCount: urls.length,
    statusBreakdown: results.reduce((a, r) => {
      a[r.status] = (a[r.status] || 0) + 1;
      return a;
    }, {}),
    newlyBroken: diff.newlyBroken,
    unconfirmed: diff.unconfirmed,
    stillBroken: diff.stillBroken.slice(0, 50),  // cap for readability
    recovered: diff.recovered
  };

  if (!DRY_RUN) {
    await fs.writeFile(CACHE_PATH, JSON.stringify(next, null, 2) + '\n');
    console.error(`[url-health] Cache written to ${path.relative(ROOT, CACHE_PATH)}`);
  } else {
    console.error('[url-health] --dry-run: cache NOT written.');
  }

  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error('[url-health] FATAL:', err);
  process.exit(2);
});
