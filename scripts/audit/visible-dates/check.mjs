#!/usr/bin/env node
/**
 * visible-dates/check.mjs: read the site as a visitor sees it and flag dates that have passed.
 *
 * Why (paul 2 Jan 2027, "do what's good"): the weekly stale sweep read page FILES. That missed three things:
 *   1. old files whose visitors are now sent on to a hub page (economic-dashboard.html lands on
 *      places-hub.html#/places/economy), so the sweep read a page nobody sees;
 *   2. lines built by code from data, such as "Next report expected Q3 2026" on Economy (hub/economy.js
 *      writes it from data/market/aamd-denver-vacancy.json), which are in no HTML file;
 *   3. dates that have passed, such as a 31 December 2026 deadline still written as coming.
 *
 * So this opens every route in a browser (the nothing-lost route list by default, one per page and hash path),
 * follows it to where a visitor lands, opens every fold, and reads the visible text. It then lists forward-looking
 * dates (a word such as "due", "deadline", "expected", "next", "opens" or "apply by" just before or after them) that
 * are before --today. A date whose nearby words say it is over ("ended", "closed", "was due", "published") is left out.
 *
 *   node scripts/audit/visible-dates/check.mjs [--base URL] [--routes FILE] [--only a,b] [--today YYYY-MM-DD]
 *        [--md FILE] [--json FILE] [--dump DIR] [--concurrency N]
 *
 * --dump DIR writes each landed page's visible text to DIR (one .txt per page) for the sweep's prose read.
 * Exit code: 0 always when the crawl ran (flags are for a person to judge), 2 when no page could be read.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..', '..');

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MON = '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?';
// Each pattern returns the last day the date covers, so "Q3 2026" passes only after 30 September 2026.
const PATTERNS = [
  { re: new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)? ' + MON + ',? (20\\d\\d)\\b', 'gi'), end: (m) => ymd(+m[3], mon(m[2]), +m[1]) },
  { re: new RegExp('\\b' + MON + ' (\\d{1,2})(?:st|nd|rd|th)?,? (20\\d\\d)\\b', 'gi'), end: (m) => ymd(+m[3], mon(m[1]), +m[2]) },
  { re: /\b(20\d\d)-(\d\d)-(\d\d)\b/g, end: (m) => ymd(+m[1], +m[2], +m[3]) },
  { re: /\bQ([1-4]) (20\d\d)\b/g, end: (m) => lastDay(+m[2], +m[1] * 3) },
  { re: /\b(20\d\d)-Q([1-4])\b/g, end: (m) => lastDay(+m[1], +m[2] * 3) },
  // A month and year alone counts only beside a forward word (checked below); it ends on the month's last day.
  { re: new RegExp('\\b' + MON + ' (20\\d\\d)\\b', 'gi'), end: (m) => lastDay(+m[2], mon(m[1])), monthOnly: true },
];
// A date counts when one of these words sits just before it (or just after, as in "the 31 December 2026 deadline"),
// and none of OVER does. Words like "effective", "approved" or "released" are history, so they are not here.
export const FORWARD = /\b(due|deadline|expected|next|upcoming|opens?|closes?|(?:apply|submit|file|renew|review|decide[sd]?) by|starts?|begins?|launch(?:es)?|scheduled|will|coming|forthcoming|takes effect|check(?:ed)? again|goes live|arrives?)\b/i;
export const OVER = /\b(ended|closed|was due|were due|passed|expired|has closed|have closed|ago|last|took effect|was scheduled|were scheduled|was expected|already|over now|no longer|renewal pending|published|released|approved|adopted|signed|checked|read on|as of|fetched|queried|opened|began|started|broke ground|moved? in|moving in|ribbon|grand opening|completed|topped out|Status: Open|was|were|had|held|lapsed|restored|tested|updated|re-read|posted|marked|dated|created)\b/i;
// A cited source (a title with its web address) and a dated timeline row record what happened: not read.
const CITATION = /\b[a-z0-9-]+\.(?:com|org|gov|net|us|edu|info)\b/i;
const BEFORE = 40, AFTER = 25;

function mon(s) { const k = s.toLowerCase().replace(/\./, '').slice(0, 3); return MONTHS.findIndex((x) => x.startsWith(k)) + 1; }
function ymd(y, m, d) { return m > 0 && d > 0 && d <= 31 ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null; }
function lastDay(y, m) { return m > 0 ? ymd(y, m, new Date(Date.UTC(y, m, 0)).getUTCDate()) : null; }

/** Split visible text into sentences (a line break also ends one, since cards and table rows carry no full stop). */
export function sentences(text) {
  return String(text).split(/\n+/).flatMap((line) => line.split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/)).map((s) => s.trim()).filter(Boolean);
}

/** Forward-looking sentences in `text` whose date ends before `today` (YYYY-MM-DD). */
export function passedDates(text, today) {
  const out = [];
  const seen = new Set();
  for (const s of sentences(text)) {
    if (s.length > 600 || !FORWARD.test(s) || CITATION.test(s)) continue;
    const taken = [];
    for (const p of PATTERNS) {
      p.re.lastIndex = 0;
      let m;
      while ((m = p.re.exec(s))) {
        const a = m.index, b = a + m[0].length;
        if (taken.some(([x, y]) => a < y && b > x)) continue; // a fuller pattern already read this date
        taken.push([a, b]);
        const end = p.end(m);
        if (!end || end >= today) continue;
        if (a === 0 && s[b] === '\t') continue; // a timeline row: "2026-08-25<tab>Demolition begins"
        const near = s.slice(Math.max(0, a - BEFORE), a) + ' \u2026 ' + s.slice(b, b + AFTER);
        if (!FORWARD.test(near) || OVER.test(near)) continue;
        if (p.monthOnly && !FORWARD.test(s.slice(Math.max(0, a - 40), a))) continue;
        const key = s + '|' + m[0];
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ date: m[0], ends: end, sentence: s });
      }
    }
  }
  return out;
}

function args(argv) {
  const o = { base: 'https://cohoanalytics.com/', routes: path.join(ROOT, 'scripts/audit/nothing-lost/routes.txt'), concurrency: 6 };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i].replace(/^--/, '');
    if (['base', 'routes', 'only', 'today', 'md', 'json', 'dump', 'concurrency'].includes(k)) o[k] = argv[++i];
    else throw new Error('unknown flag ' + argv[i]);
  }
  if (!o.today) o.today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver' }).format(new Date());
  if (!/\/$/.test(o.base)) o.base += '/';
  o.concurrency = Math.max(1, +o.concurrency || 6);
  return o;
}

/** One route per page and hash path: query variants (towns, doors, regions) share a page's wording. */
export function routeList(file, only) {
  if (only) return only.split(',').map((s) => s.trim()).filter(Boolean);
  const seen = new Set();
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const r = line.trim();
    if (!r || r.startsWith('//')) continue;
    seen.add(r.replace(/\?[^#]*$/, '').replace(/(#\/[^?]*)\?.*$/, '$1'));
  }
  return [...seen].sort();
}

async function launch() {
  const { chromium } = require('playwright');
  let executablePath = process.env.PW_CHROMIUM || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  if (!executablePath) {
    const bundled = chromium.executablePath();
    executablePath = fs.existsSync(bundled) ? bundled : (fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : await require('puppeteer').executablePath());
  }
  return chromium.launch({ headless: true, executablePath, args: ['--no-sandbox'] });
}

async function read(ctx, url) {
  const page = await ctx.newPage();
  try {
    await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(1500);
    // Open every fold, twice, for parts drawn after the first opening.
    for (let round = 0; round < 2; round++) {
      await page.evaluate(() => {
        document.querySelectorAll('details:not([open])').forEach((d) => { d.open = true; });
      }).catch(() => {});
      await page.waitForTimeout(500);
    }
    const text = await page.evaluate(() => document.body ? document.body.innerText : '');
    return { landed: page.url(), text };
  } finally {
    await page.close().catch(() => {});
  }
}

function landedKey(u) { return String(u).replace(/^https?:\/\/[^/]+\//, '').replace(/^index\.html(?=#|$)/, '') || '#/'; }

export async function crawl(o) {
  const routes = routeList(o.routes, o.only);
  const browser = await launch();
  const ctx = await browser.newContext({ timezoneId: 'America/Denver', viewport: { width: 1280, height: 900 } });
  const pages = new Map(); // landed page -> { routes: [], text }
  const failed = [];
  let i = 0;
  async function worker() {
    while (i < routes.length) {
      const r = routes[i++];
      try {
        const { landed, text } = await read(ctx, o.base + r.replace(/^\//, ''));
        const key = landedKey(landed);
        if (!pages.has(key)) pages.set(key, { routes: [], text });
        pages.get(key).routes.push(r);
      } catch (e) { failed.push({ route: r, error: String(e.message || e).slice(0, 200) }); }
    }
  }
  await Promise.all(Array.from({ length: o.concurrency }, worker));
  await browser.close();
  return { routes, pages, failed };
}

export function report(o, { routes, pages, failed }) {
  const flags = [];
  const moved = [];
  // Tracked-deal records go last: their dated histories hold most of the flags, and a stale status there ("opening
  // expected December 2026") belongs to the deal tracker, not to the page wording.
  const isDeal = (k) => /#\/deals\//.test(k);
  const order = [...pages].sort((a, b) => (isDeal(a[0]) - isDeal(b[0])) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  for (const [landed, p] of order) {
    for (const r of p.routes) if (landedKey(r) !== landed && !landed.startsWith(landedKey(r))) moved.push({ route: r, landed });
    for (const f of passedDates(p.text, o.today)) flags.push({ page: landed, ...f });
  }
  const md = [`# Passed dates on the visible site (${o.today})`, '',
    `Read ${routes.length} routes on ${o.base}; they land on ${pages.size} pages. ${failed.length} could not be read.`,
    `${flags.length} forward-looking lines carry a date that has passed. Each needs a person: update it, say it is over, or leave it if it is history.`, ''];
  let last = null, deals = false;
  for (const f of flags) {
    if (!deals && isDeal(f.page)) {
      deals = true;
      md.push('', `# Tracked deals (${flags.filter((x) => isDeal(x.page)).length} lines)`, 'Project records: many lines are dated history. Look for a status or target still written as coming.', '');
    }
    if (f.page !== last) { md.push(`## ${f.page}`); last = f.page; }
    md.push(`- **${f.date}** (ended ${f.ends}): ${f.sentence.replace(/\s+/g, ' ').slice(0, 300)}`);
  }
  if (moved.length) {
    md.push('', `## Old files that now send visitors on (${moved.length})`, 'Read the page they land on, not the file.', '');
    for (const m of moved) md.push(`- ${m.route} → ${m.landed}`);
  }
  if (failed.length) { md.push('', '## Not read', ''); for (const f of failed) md.push(`- ${f.route}: ${f.error}`); }
  return { today: o.today, base: o.base, routes: routes.length, pages: pages.size, flags, moved, failed, md: md.join('\n') + '\n' };
}

async function main() {
  const o = args(process.argv.slice(2));
  const res = await crawl(o);
  const out = report(o, res);
  if (o.dump) {
    fs.mkdirSync(o.dump, { recursive: true });
    for (const [landed, p] of res.pages) {
      const name = landed.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'home';
      fs.writeFileSync(path.join(o.dump, name.slice(0, 150) + '.txt'), `# ${landed}\n# routes: ${p.routes.join(' ')}\n\n${p.text}\n`);
    }
  }
  if (o.md) fs.writeFileSync(o.md, out.md);
  if (o.json) { const { md, ...rest } = out; fs.writeFileSync(o.json, JSON.stringify(rest, null, 1) + '\n'); }
  console.log(`visible-dates: ${out.routes} routes, ${out.pages} pages, ${out.flags.length} passed dates, ${out.moved.length} moved, ${out.failed.length} not read`);
  if (!o.md) process.stdout.write(out.md);
  process.exit(out.pages ? 0 : 2);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  main().catch((e) => { console.error(e); process.exit(2); });
}
