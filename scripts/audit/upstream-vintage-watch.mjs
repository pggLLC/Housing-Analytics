#!/usr/bin/env node
/**
 * scripts/audit/upstream-vintage-watch.mjs
 *
 * Watches external data publishers for new vintage releases. Runs weekly
 * on cron and opens or updates one tracking issue for a newer vintage or
 * an unverifiable check that needs human attention.
 *
 * Background — why this exists
 * ----------------------------
 * Most upstream data providers (HUD CHAS, HUD FMR, Census ACS) publish
 * new vintages on a known annual cadence but with no API alerting. Without
 * an automated watcher, "new CHAS vintage shipped 6 months ago and we
 * never upgraded" is the kind of slow drift that's easy to miss.
 *
 * This watcher does two things:
 *   1. Check the configured vintage against source-specific evidence.
 *   2. Record outdated or unverifiable results for the workflow's issue tracker.
 *
 * Sources currently tracked
 * -------------------------
 *   - HUD CHAS: current-vintage ZIP control, then candidate ZIP probes.
 *     A blocked response requires a manual check of the HUD download page.
 *   - HUD FMR: calendar-based refresh heuristic, not publication confirmation.
 *   - Census ACS 5-year: dated release announcement; once its date arrives,
 *     publication must be verified rather than inferred from the calendar.
 *   - CHFA Housing Tax Credit rounds: probes CHFA's award-description page for
 *     each round of this year and last. A published round must be in the
 *     repo, either in CHFA's property feed (data/chfa-lihtc.json) or in a
 *     bridge file under data/affordable-housing/chfa-awards/. CHFA's feed has
 *     gone most of 2026 without a single 2026 award, so without this check a
 *     new round reaches no page until someone notices by hand.
 *
 * Output
 * ------
 *   data/audit/upstream-vintage-watch.json — most recent watch result
 *   GitHub issue (auto-created/updated for outdated or unverifiable sources)
 *
 * Exit codes
 * ----------
 *   0  — watch completed (regardless of findings)
 *   1  — internal error (network failure, parse failure)
 *
 * Usage
 * -----
 *   node scripts/audit/upstream-vintage-watch.mjs
 *   node scripts/audit/upstream-vintage-watch.mjs --json
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const OUT_FILE = path.join(ROOT, 'data', 'audit', 'upstream-vintage-watch.json');

const JSON_OUT = process.argv.includes('--json');

const USER_AGENT = 'HousingAnalytics/1.0 upstream-vintage-watch.mjs';

// A status alone cannot distinguish a ZIP from a 200 HTML challenge. Read only
// the ZIP prefix, then cancel the response; never download the full archive here.
async function probeHudZip(url, fetchImpl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  let response;
  let reader;
  try {
    response = await fetchImpl(url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: controller.signal,
    });
    const http = `HTTP ${response.status}`;
    if (response.status === 404) return { kind: 'not_published', detail: http };
    if (response.status !== 200) return { kind: 'unverifiable', detail: http };
    if (/html/i.test(response.headers.get('content-type') || '')) {
      return { kind: 'unverifiable', detail: `${http}; HTML response` };
    }
    reader = response.body?.getReader();
    const prefix = [];
    while (reader && prefix.length < 2) {
      const { done, value } = await reader.read();
      if (done) break;
      for (const byte of value.subarray(0, 2 - prefix.length)) prefix.push(byte);
    }
    if (prefix[0] !== 0x50 || prefix[1] !== 0x4b) {
      return { kind: 'unverifiable', detail: `${http}; empty or non-ZIP response` };
    }
    return { kind: 'published', detail: http };
  } catch (error) {
    return { kind: 'unverifiable', detail: `network error: ${error.message}` };
  } finally {
    controller.abort();
    clearTimeout(timer);
    try {
      if (reader) await reader.cancel();
      else if (response?.body) await response.body.cancel();
    } catch { /* The aborted stream may already be closed. */ }
  }
}

/** Check the known published archive before probing possible newer vintages. */
export async function watchHudChas(fetchImpl = fetch) {
  const fetchScript = await fs.readFile(path.join(ROOT, 'scripts', 'fetch_chas.py'), 'utf8');
  const m = /(^|[^A-Z0-9_])VINTAGE\s*=\s*['"]([\d-]+)['"]/m.exec(fetchScript);
  const currentVintage = m ? m[2] : 'unknown';
  const base = { source: 'HUD CHAS', current_vintage: currentVintage };
  const unverifiable = (notes) => ({
    ...base, latest_vintage: null, is_outdated: null, status: 'unverifiable', notes,
  });
  if (!/^\d{4}-\d{4}$/.test(currentVintage)) {
    return unverifiable('Could not parse current CHAS VINTAGE from fetch_chas.py; CHAS vintage not checked');
  }
  const [curStart, curEnd] = currentVintage.split('-').map(Number);
  const archiveUrl = (bump) =>
    `https://www.huduser.gov/portal/datasets/cp/${curStart + bump}thru${curEnd + bump}-140-csv.zip`;
  const control = await probeHudZip(archiveUrl(0), fetchImpl);
  if (control.kind !== 'published') {
    return unverifiable(`HUD blocks automated requests (${control.detail}); CHAS vintage not checked`);
  }
  // Walk up to three years for skipped releases. Only a 404 establishes absence;
  // an ambiguous candidate must not produce a "no newer vintage" conclusion.
  for (let bump = 1; bump <= 3; bump++) {
    const candidate = await probeHudZip(archiveUrl(bump), fetchImpl);
    if (candidate.kind === 'published') {
      return {
        ...base, latest_vintage: `${curStart + bump}-${curEnd + bump}`,
        is_outdated: true, status: 'verified',
        notes: 'Newer CHAS ZIP detected after verifying the current-vintage control.',
      };
    }
    if (candidate.kind !== 'not_published') {
      return unverifiable(`HUD candidate probe unverifiable (${candidate.detail}); CHAS vintage not checked`);
    }
  }
  return {
    ...base, latest_vintage: null, is_outdated: false, status: 'verified',
    notes: `No newer CHAS vintage published (current ZIP verified; candidates through ${curStart + 3}-${curEnd + 3} returned 404).`,
  };
}

/**
 * HUD FMR — HUD publishes each fiscal year's FMRs before it takes effect
 * on Oct 1. We read the fiscal year out of data/hud-fmr-income-limits.json
 * and compare it with the federal fiscal year in effect.
 */
export async function watchHudFmr(now = new Date(), root = ROOT) {
  let currentFy = null;
  try {
    const text = await fs.readFile(
      path.join(root, 'data', 'hud-fmr-income-limits.json'),
      'utf8',
    );
    const data = JSON.parse(text);
    currentFy = data?.meta?.fiscal_year || null;
  } catch { /* ignore */ }

  // US Federal fiscal year transitions Oct 1
  const month = now.getMonth() + 1;
  const year = now.getFullYear();
  const currentUsFy = month >= 10 ? year + 1 : year;

  // FMRs for FY N take effect Oct 1 of N-1 and are published before then,
  // so any file older than the FY in effect is outdated. (This used to allow
  // two years and stayed quiet while FY2027 FMRs were in effect.)
  const isOutdated = currentFy != null && currentFy < currentUsFy;

  return {
    source: 'HUD FMR',
    current_vintage: currentFy ? `FY${currentFy}` : 'unknown',
    latest_vintage: `FY${currentUsFy}`,
    is_outdated: isOutdated,
    notes: isOutdated
      ? `FY${currentUsFy} FMRs are in effect (since Oct 1); the file holds FY${currentFy}. Run scripts/fetch_fmr_api.py.`
      : 'Matches the fiscal year in effect.',
  };
}

/**
 * Census ACS 5-year — a normal release month is not proof of publication.
 * The Census notice of December 23 schedules the 2025 product for January 21, 2027.
 */
export async function watchAcs5Year(now = new Date(), root = ROOT) {
  let configuredYear = null;
  try {
    const text = await fs.readFile(
      path.join(root, 'scripts', 'hna', 'build_place_ami_gap.py'),
      'utf8',
    );
    const m = /DEFAULT_VINTAGE\s*=\s*(\d{4})/.exec(text);
    configuredYear = m ? Number(m[1]) : null;
  } catch { /* ignore */ }

  const releaseDate = '2027-01-21';
  const day = now.toISOString().slice(0, 10);
  const scheduled = day >= '2026-12-23' && day < releaseDate;
  return {
    source: 'Census ACS 5-year',
    current_vintage: configuredYear ? String(configuredYear) : 'unknown',
    latest_vintage: scheduled ? '2024' : null,
    next_vintage: '2025',
    announced_release_date: releaseDate,
    release_notice: 'https://www.census.gov/newsroom/press-releases/2026/acs-5-year-release-date.html',
    status: scheduled ? 'scheduled' : 'unverifiable',
    is_outdated: scheduled && configuredYear != null ? configuredYear < 2024 : null,
    notes: scheduled
      ? 'Census announced the 2021-2025 five-year release for January 21, 2027. The 2020-2024 five-year product remains the latest until that release; do not infer availability from December.'
      : 'The announced release date is not proof that a product was published. Verify the Census release and API before declaring a newer vintage available or current.',
  };
}

/**
 * CHFA Housing Tax Credit rounds. CHFA announces Round One (9% credits,
 * around May) and Round Two (4% + State credits, around November) on a page
 * per round, one "Sponsor:" line per development. A round is in the feed only
 * when the feed has at least as many awards from that year with that round's
 * credit as the page lists; one 4% and State award made between rounds does
 * not cover a whole Round Two. Otherwise it needs a bridge file for the round.
 */
const CHFA_ROUNDS = [
  { n: 'one', label: 'Round One', credit: /9%/ },
  { n: 'two', label: 'Round Two', credit: /4% and State/ },
];
export const chfaRoundUrl = (year, n) =>
  `https://www.chfainfo.com/rental-housing/housing-credit/${year}-round-${n}-award-descriptions`;
export const chfaBridgeRel = (year, n) =>
  path.join('data', 'affordable-housing', 'chfa-awards', `${year}-round-${n}.json`);

async function probeChfaPage(url, fetchImpl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetchImpl(url, { headers: { 'User-Agent': USER_AGENT }, signal: controller.signal });
    if (response.status === 404) return { kind: 'not_published', detail: 'HTTP 404' };
    if (response.status !== 200) return { kind: 'unverifiable', detail: `HTTP ${response.status}` };
    // A published round lists each development with its sponsor. A 200 page
    // without one is not evidence either way.
    const text = await response.text();
    const listed = (text.match(/Sponsor:/g) || []).length;
    return listed
      ? { kind: 'published', detail: 'HTTP 200', listed }
      : { kind: 'unverifiable', detail: 'HTTP 200 without any award listing' };
  } catch (error) {
    return { kind: 'unverifiable', detail: `network error: ${error.message}` };
  } finally {
    controller.abort();
    clearTimeout(timer);
  }
}

export async function watchChfaRounds(fetchImpl = fetch, now = new Date(), root = ROOT) {
  const base = { source: 'CHFA tax credit rounds' };
  let features;
  try {
    features = JSON.parse(await fs.readFile(path.join(root, 'data', 'chfa-lihtc.json'), 'utf8')).features || [];
  } catch (e) {
    return { ...base, current_vintage: null, latest_vintage: null, is_outdated: null, status: 'unverifiable',
      notes: `Could not read data/chfa-lihtc.json (${e.message}); CHFA rounds not checked` };
  }
  const feedCount = (year, credit) => features.filter((f) => {
    const p = f.properties || {};
    return Number(p.AwardYear) === year && credit.test(String(p.CREDIT || p.TypeOfCredits || ''));
  }).length;
  const hasBridge = async (year, n) => {
    try { await fs.access(path.join(root, chfaBridgeRel(year, n))); return true; } catch { return false; }
  };

  const year = now.getUTCFullYear();
  const covered = [];
  const missing = [];
  const unverifiable = [];
  for (const y of [year - 1, year]) {
    for (const r of CHFA_ROUNDS) {
      const name = `${y} ${r.label}`;
      const probe = await probeChfaPage(chfaRoundUrl(y, r.n), fetchImpl);
      const inFeed = probe.kind === 'published' && feedCount(y, r.credit) >= probe.listed;
      const where = inFeed ? 'feed' : (await hasBridge(y, r.n)) ? 'bridge' : null;
      if (probe.kind === 'published') (where ? covered : missing).push(where ? `${name} (${where})` : name);
      else if (probe.kind === 'unverifiable') unverifiable.push(`${name}: ${probe.detail}`);
      else if (where) covered.push(`${name} (${where})`);
    }
  }
  const current = covered.length ? covered[covered.length - 1] : null;
  if (missing.length) {
    return {
      ...base, current_vintage: current, latest_vintage: missing[missing.length - 1], is_outdated: true, status: 'verified',
      notes: `CHFA has published ${missing.join(', ')}, which is in neither data/chfa-lihtc.json nor a bridge file. ` +
        `Parse the round into ${chfaBridgeRel('<year>', '<one|two>')} (same shape as 2026-round-one.json, with county / county_fips).`,
    };
  }
  if (unverifiable.length) {
    return { ...base, current_vintage: current, latest_vintage: null, is_outdated: null, status: 'unverifiable',
      notes: `CHFA round pages could not be read (${unverifiable.join('; ')}); rounds not checked` };
  }
  return { ...base, current_vintage: current, latest_vintage: current, is_outdated: false, status: 'verified',
    notes: `Every published CHFA round for ${year - 1}-${year} is in the repo (${covered.join(', ')}).` };
}

// ── Runner ─────────────────────────────────────────────────────────

export function buildWatchPayload(results) {
  return {
    generated_at: new Date().toISOString(),
    sources: results,
    summary: {
      checked: results.length,
      outdated: results.filter(r => r.is_outdated).length,
      errors: results.filter(r => r.error || r.status === 'unverifiable').length,
    },
  };
}

async function main() {
  if (!JSON_OUT) console.log('Watching upstream vintage releases...\n');

  const results = await Promise.all([
    watchHudChas().catch(e => ({ source: 'HUD CHAS', error: e.message })),
    watchHudFmr().catch(e => ({ source: 'HUD FMR', error: e.message })),
    watchAcs5Year().catch(e => ({ source: 'Census ACS 5-year', error: e.message })),
    watchChfaRounds().catch(e => ({ source: 'CHFA tax credit rounds', error: e.message })),
  ]);

  const payload = buildWatchPayload(results);
  const outdated = results.filter(r => r.is_outdated);

  await fs.mkdir(path.dirname(OUT_FILE), { recursive: true });
  await fs.writeFile(OUT_FILE, JSON.stringify(payload, null, 2));

  if (JSON_OUT) {
    console.log(JSON.stringify(payload, null, 2));
  } else {
    for (const r of results) {
      const flag = r.error || r.status === 'unverifiable' ? '✗' : r.is_outdated ? '⚠' : '✓';
      console.log(`  ${flag} ${r.source.padEnd(22)} current=${(r.current_vintage || '?').padEnd(12)} latest=${(r.latest_vintage || '?')}`);
      if (r.notes) console.log(`     ${r.notes}`);
      if (r.error) console.log(`     error: ${r.error}`);
    }
    console.log(`\n${outdated.length} of ${results.length} sources outdated.`);
    console.log(`Output: ${OUT_FILE}`);
    if (outdated.length > 0) {
      console.log('\n→ Open a GitHub issue or run the corresponding fetch script to upgrade.');
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => {
    console.error('upstream-vintage-watch crashed:', err);
    process.exit(1);
  });
}
