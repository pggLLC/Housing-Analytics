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
  // A span of days in one month ends on its last day: "December 1–15, 2026", "1–15 December 2026".
  { re: new RegExp('\\b' + MON + ' (\\d{1,2})\\s*(?:–|—|-|to|through)\\s*(\\d{1,2}),? (20\\d\\d)\\b', 'gi'), end: (m) => ymd(+m[4], mon(m[1]), +m[3]) },
  { re: new RegExp('\\b(\\d{1,2})\\s*(?:–|—|-|to|through)\\s*(\\d{1,2}) ' + MON + ',? (20\\d\\d)\\b', 'gi'), end: (m) => ymd(+m[4], mon(m[3]), +m[2]) },
  { re: new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)? ' + MON + ',? (20\\d\\d)\\b', 'gi'), end: (m) => ymd(+m[3], mon(m[2]), +m[1]) },
  { re: new RegExp('\\b' + MON + ' (\\d{1,2})(?:st|nd|rd|th)?,? (20\\d\\d)\\b', 'gi'), end: (m) => ymd(+m[3], mon(m[1]), +m[2]) },
  { re: /\b(20\d\d)-(\d\d)-(\d\d)\b/g, end: (m) => ymd(+m[1], +m[2], +m[3]) },
  { re: /\b(20\d\d)-(0[1-9]|1[0-2])\b(?!-\d)/g, end: (m) => lastDay(+m[1], +m[2]) }, // a timeline month, 2026-12
  { re: /\b(\d{1,2})\/(\d{1,2})\/(20\d\d)\b/g, end: (m) => (+m[1] <= 12 ? ymd(+m[3], +m[1], +m[2]) : null) }, // US 12/31/2026
  { re: /\b(first|second|third|fourth|1st|2nd|3rd|4th)[- ]quarter(?: of)?,? (20\d\d)\b/gi, end: (m) => lastDay(+m[2], 3 * (1 + ['first', 'second', 'third', 'fourth'].indexOf({ '1st': 'first', '2nd': 'second', '3rd': 'third', '4th': 'fourth' }[m[1].toLowerCase()] || m[1].toLowerCase()))) },
  { re: /\b([1-4])Q[- ]?(20\d\d)\b/g, end: (m) => lastDay(+m[2], +m[1] * 3) }, // 4Q2026
  { re: /\bQ([1-4])[- ](20\d\d)\b/g, end: (m) => lastDay(+m[2], +m[1] * 3) },
  { re: /\b(20\d\d)(?:[- ]| \()Q([1-4])\)?/g, end: (m) => lastDay(+m[1], +m[2] * 3) },
  // A year with a word that makes it a window ("later in 2026", "by the end of 2026", "summer 2026") ends on 31 December.
  // A bare year is not read: it is mostly history ("the 2026 plan").
  { re: /\b(later in|early-?|mid-?|late-?|(?:the )?end of|(?:the )?(?:spring|summer|fall|autumn|winter)(?: of)?)\s*(20\d\d)\b/gi, end: (m) => ymd(+m[2], 12, 31) },
  { re: /\b(first|second|1st|2nd) half(?: of)? (20\d\d)\b/gi, end: (m) => (/^(first|1st)$/i.test(m[1]) ? ymd(+m[2], 6, 30) : ymd(+m[2], 12, 31)) },
  { re: /\bH([12]) (20\d\d)\b/g, end: (m) => (m[1] === '1' ? ymd(+m[2], 6, 30) : ymd(+m[2], 12, 31)) },
  // A month and year alone ends on the month's last day.
  { re: new RegExp('\\b' + MON + ' (20\\d\\d)\\b', 'gi'), end: (m) => lastDay(+m[2], mon(m[1])) },
];
// A date counts when one of these words sits just before it (or just after, as in "the 31 December 2026 deadline"),
// and none of OVER does. Words like "effective", "approved" or "released" are history, so they are not here.
export const FORWARD = /\b(due(?! to\b)|deadline|target(?:ed|ing)?(?: for)?|anticipated?|projected|planned|estimated|no later than|not later than|expected|next|upcoming|open(?!\s+house)|opens|close(?!\s+(?:reported|recorded|completed|done))|closes|(?:apply|submit|file|renew|review|decide[sd]?) by|on or before|accepted until|starts?|begins?|launch(?:es)?|scheduled|will|coming|forthcoming|takes effect|check(?:ed)? again|goes live|arrives?)\b/i;
export const OVER = /\b(ended|closed|was due|were due|passed|expired|has closed|have closed|ago|last (?:checked|updated|update|report|reviewed|read|revised|modified|edited|year|month|week)|took effect|was scheduled|were scheduled|was expected|already|over now|no longer|renewal pending|published|released|approved|adopted|signed|checked|read on|as of|fetched|queried|opened|began|started|broke ground|moved? in|moving in|(?:ribbon|grand opening)(?![^.;\d\u2026]*\b(?:scheduled|planned|set|expected|coming)\b)|since|completed|topped out|Status: Open|was|were|had|held|lapsed|restored|tested|updated|re-read|posted|marked|dated|created|not(?! later than| yet confirmed| confirmed| yet final| final| verified| yet verified)|used to|then (?:expected|planned|targeted|scheduled|projected|estimated|anticipated)|superseded|replaced|missed|met|cancell?ed|cancels|cancell?ing|scraps|scrapped|drops|dropped|abandon(?:s|ed)|withdrawn)\b/i;
// Words that move a date: the date before them is over ("the 31 December 2026 deadline has been extended"), the date
// after them is the new one and is still read ("extended to 31 December 2026").
const SHIFTED = /\b(extended|postponed|delayed|moved|pushed back|rescheduled)\b/i;
// A web address, for spotting a cited source's title and date (see passedDates).
const CITATION = /\b[a-z0-9-]+\.(?:com|org|gov|net|us|edu|info)\b/i;
const BEFORE = 40, AFTER = 35;
// "by", "until" and "on or before" right before a date make it a cutoff.
const BY = /\b(?:by|until|on or before)\s+$/i;
const PROSPECTIVE = /\b(?:will|must|shall|should|(?<!used )to|can|may|would)\s+(?:not\s+)?be\s+(?:[a-z]+(?:ed|en|wn)|due|held|open|set|built|made|paid|sent|done|shut|met|run|read|cut|put|kept|sold|won|lost|heard)\b/gi;
// ... but not a cutoff that describes what happened: "placed in service by December 31, 2008".
const HISTORIC_BY = /\b(placed in service|built|completed|constructed|allocated|issued|enacted|approved|signed|owned|occupied|received|collected|submitted|filed|sold|leased|reached|recorded|[a-z]+ed (?:more than |over |about |nearly )?[\d,]+ [a-z ]+?|count|counted|total|tally)\s+(?:by|until|on or before)\s+$/i;

function mon(s) { const k = s.toLowerCase().replace(/\./, '').slice(0, 3); return MONTHS.findIndex((x) => x.startsWith(k)) + 1; }
function ymd(y, m, d) { return m > 0 && d > 0 && d <= 31 ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null; }
function lastDay(y, m) { return m > 0 ? ymd(y, m, new Date(Date.UTC(y, m, 0)).getUTCDate()) : null; }

/** Split visible text into sentences (a line break also ends one, since cards and table rows carry no full stop).
 * A full stop after a month's short name ("Dec. 31, 2026") or a common title does not end a sentence. */
const NO_END = /(?:\b(?:Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|No|St|Mr|Ms|Dr|Inc|Co|vs)|\bU\.S)\.$/;
// A line that is only a date (a fact tile's value, a calendar card's "when") belongs with the line after it, its label:
// "December 31, 2026" then "Next CHFA round date: Full application due".
function dateOnly(line) {
  let rest = line, hit = false;
  for (const p of PATTERNS) rest = rest.replace(new RegExp(p.re.source, p.re.flags), () => { hit = true; return ''; });
  return hit && /^[\s,.:;–—-]*$/.test(rest);
}

export function sentences(text) {
  const out = [];
  const lines = String(text).split(/\n+/);
  for (let i = 0; i < lines.length - 1; i++) {
    if (dateOnly(lines[i]) && lines[i + 1].trim() && !dateOnly(lines[i + 1])) { lines[i] = lines[i].trim() + ': ' + lines[i + 1]; lines.splice(i + 1, 1); }
  }
  for (const line of lines) {
    let cur = '';
    for (const part of line.split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/)) {
      cur = cur ? cur + ' ' + part : part;
      if (!NO_END.test(cur)) { out.push(cur); cur = ''; }
    }
    if (cur) out.push(cur);
  }
  return out.map((s) => s.trim()).filter(Boolean);
}

// Words that join two dates into one span ("Q4 2026–Q1 2027", "December 2026 to March 2027"): the span ends on the later.
const RANGE = /^\s*(?:–|—|-|to|through|until|or)\s*$/i; // "Q4 2026 or Q1 2027" is one window too
// A clause ends at these marks, so a "last checked" in one clause does not cancel a "next review" in another.
// A dated timeline row is judged by its words like any other line.
const CLAUSE = /[;·|]/; // not a tab: a table row's cells read together ("Applications due<tab>December 31, 2026")

function dateMatches(s) {
  const found = [];
  for (const p of PATTERNS) {
    p.re.lastIndex = 0;
    let m;
    while ((m = p.re.exec(s))) {
      const a = m.index, b = a + m[0].length;
      if (found.some((x) => a < x.b && b > x.a)) continue; // a fuller pattern already read this date
      const end = p.end(m);
      if (end) found.push({ a, b, text: m[0], end });
    }
  }
  found.sort((x, y) => x.a - y.a);
  const out = [];
  for (let i = 0; i < found.length; i++) {
    const d = found[i], next = found[i + 1];
    if (next && RANGE.test(s.slice(d.b, next.a))) {
      out.push({ ...d, b: next.b, text: s.slice(d.a, next.b), end: next.end > d.end ? next.end : d.end });
      i++;
    } else out.push(d);
  }
  return out;
}

/** Forward-looking sentences in `text` whose date ends before `today` (YYYY-MM-DD). */
export function passedDates(text, today) {
  const out = [];
  const seen = new Set();
  // No-break and thin spaces (from &nbsp;) read as spaces, so "Q3&nbsp;2026" is a date like "Q3 2026".
  for (const s of sentences(String(text).replace(/[\u00a0\u2007\u202f]/g, ' '))) {
    const dates = dateMatches(s);
    dates.forEach((d, i) => {
      const { a, b, end } = d;
      if (end >= today) return;
      // A cited source: a web address in the sentence and the date in brackets right after a title, "(2025-09-03)".
      if (CITATION.test(s) && s[a - 1] === '(' && s[b] === ')') return;
      // The words read around a date stop at its neighbours and at "and" / "but", so another event's "next round
      // opens March 2027" does not make an earlier date look coming.
      const prevEnd = i > 0 ? dates[i - 1].b : 0, nextStart = i + 1 < dates.length ? dates[i + 1].a : s.length;
      let before = s.slice(Math.max(prevEnd, a - BEFORE), a), after = s.slice(b, Math.min(nextStart, b + AFTER));
      // A table row ("2026-09-15<tab>…board scheduled to consider…"): the whole cell after the date is its context.
      // Only when the cell holds no other date: words before a later date belong to that date.
      if (/^\s*$/.test(s.slice(prevEnd, a)) && s[b] === '\t' && nextStart === s.length) after = s.slice(b, nextStart);
      const wholeAfter = after; // "…, but the round was cancelled" still speaks of this date
      after = after.replace(/^([^.;]*?\b(?:grand opening|ribbon cutting|groundbreaking)) and ((?:grand opening|ribbon cutting|groundbreaking)\b)/i, '$1 & $2');
      after = after.split(/\b(?:and|but|while|whereas|or (?:they|it|you|the|your|an?|else|otherwise)|unless|except|if)\b/i)[0]; // "…, or they will not be considered" is a consequence
      // "Built and open (October 2024)": a finished state joined by "and" is one clause.
      before = before.replace(/\b(built|completed|finished|constructed|renovated|leased up) and (open|occupied|leasing|operating)\b/gi, '$1 already $2');
      // "Grand opening and ribbon cutting scheduled": two names for one event stay together.
      before = before.replace(/\b(grand opening|ribbon cutting|groundbreaking|open house) and (grand opening|ribbon cutting|groundbreaking|open house)\b/gi, '$1 & $2');
      before = before.split(/\b(?:and|but|while|whereas)\b/i).pop();
      const cb = before.split(CLAUSE); before = cb[cb.length - 1];
      after = after.split(CLAUSE)[0];
      // ", not January 2027": the "not" belongs to the next date, not this one.
      if (nextStart <= b + AFTER) after = after.replace(/\bnot\s*$/i, '');
      const near = before + ' \u2026 ' + after;
      // "by" right before a date is a deadline too ("due to DOLA by December 31, 2026").
      // "will be published", "must be completed by": a participle after will/must/shall/to be is still to come.
      // Contractions read as their words: "aren't due" -> "are not due", "won't be" -> "will not be".
      const plain = (t) => t.replace(/\bwon[’']t\b/gi, 'will not').replace(/\bcan[’']t\b/gi, 'can not').replace(/n[’']t\b/gi, ' not').replace(PROSPECTIVE, (m) => (/\bnot\b/i.test(m) ? ' will not ' : ' will '));
      if (!(FORWARD.test(plain(near)) || (BY.test(before) && !HISTORIC_BY.test(plain(before)))) || OVER.test(plain(near)) || SHIFTED.test(after)) return;
      if (/\bbut\b/i.test(wholeAfter) && (OVER.test(plain(wholeAfter.split(/\bbut\b/i)[1])) || SHIFTED.test(wholeAfter.split(/\bbut\b/i)[1]))) return;
      // "(stated in March 2026)": the date says when something was said, not when it happens.
      if (/\b(?:(?:stated|announced|said|reported|noted|written|posted|quoted)(?:\s+(?:in|on))?|per|according to|citing)\s*$/i.test(before)) return;
      const key = s + '|' + d.text;
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ date: d.text, ends: end, sentence: s });
    });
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
    // ?classic=1 shows an old page as written instead of forwarding it (js/path-resolver.js), so it is kept.
    // So do ?next=, ?step= and ?new=: the page then stays put and its wording follows them (js/path-resolver.js).
    // ?id= and ?date= pick the record or edition a page shows (research-brief.html shows "Brief not found" without it).
    const q = (r.split('#')[0].split('?')[1] || '').split('&').filter((kv) => /^(classic|next|step|new|id|date)(=|$)/.test(kv));
    // In a hub route, ?source=, ?tab=, ?view= and ?kind= pick which text shows (hub/data-hub.js sourceDetail); the
    // rest (towns, counties, calculator and map state) share the route's wording.
    const h = r.includes('#') ? (r.split('#')[1].split('?')[1] || '').split('&').filter((kv) => /^(source|tab|view|kind|date|round|g)=/.test(kv)) : [];
    let base = r.replace(/\?[^#]*$/, '').replace(/(#\/[^?]*)\?.*$/, '$1').replace(/^([^#?]*)\?[^#]*/, '$1');
    if (q.length) base = base.replace(/^([^#]*)/, '$1?' + q.join('&'));
    if (h.length) base += '?' + h.join('&');
    seen.add(base);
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
    // A page that fails to load, or answers with an error, is reported as not read, never read as a page.
    const res = await page.goto(url, { waitUntil: 'load', timeout: 60000 });
    if (!res) throw new Error('no response');
    if (res.status() >= 400) throw new Error('HTTP ' + res.status());
    // Hub pages keep a connection or two open; a slow settle is not a failure.
    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(1500);
    // Open every fold, twice, for parts drawn after the first opening.
    for (let round = 0; round < 2; round++) {
      // Folds, and the buttons that only reveal more of the same page (a clipped table's "Show all", a disclosure
      // button with aria-controls, "Show more" / "Read more"), as the nothing-lost crawler opens them.
      // One button at a time, looked up again after each press, since a press can redraw its container and detach
      // the rest (js/agency-funding.js redraws its table per group). Pressed buttons are marked; 60 presses at most.
      await page.evaluate(async () => {
        const reveal = /^\s*(show (all|more)|read more|see all|more)\b/i;
        const next = () => [...document.querySelectorAll('[data-unclip], button[aria-expanded="false"][aria-controls], button')].find((b) =>
          b.isConnected && !b.hasAttribute('data-vd-pressed') && b.type !== 'submit' &&
          !b.closest('nav, header, [role="menu"], [role="menubar"]') &&
          (b.matches('[data-unclip], [aria-expanded="false"][aria-controls]') || reveal.test(b.textContent || '')));
        for (let n = 0; n < 60; n++) {
          document.querySelectorAll('details:not([open])').forEach((d) => { d.open = true; });
          const b = next();
          if (!b) break;
          b.setAttribute('data-vd-pressed', '');
          try { b.click(); } catch (e) { /* a button that fails to open leaves its part closed */ }
          await new Promise((r) => setTimeout(r, 50));
        }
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
      } catch (e) { failed.push({ route: r, error: String(e.message || e).split('\n')[0].slice(0, 200) }); }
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

/** Reports go outside the checkout: the audit must never write into the repository or the site it reads. */
export function outsideRepo(dest, root = ROOT) {
  const abs = path.resolve(dest);
  // A link as the destination, even a dangling one, could point anywhere: refused.
  try { if (fs.lstatSync(abs).isSymbolicLink()) return false; } catch (e) { /* not there yet */ }
  let dir = abs;
  while (!fs.existsSync(dir)) dir = path.dirname(dir); // the nearest folder that exists, links resolved
  const real = path.join(fs.realpathSync(dir), path.relative(dir, abs));
  const repo = fs.realpathSync(root);
  return real !== repo && !real.startsWith(repo + path.sep);
}

/** Write a new file beside dest and move it into place: an existing dest, even one hard-linked to a repository file,
 * is replaced, never written into. */
export function writeSafe(dest, data, root = ROOT) {
  if (!outsideRepo(dest, root)) throw new Error('refusing to write inside the repository or through a link: ' + dest);
  const tmp = path.join(path.dirname(path.resolve(dest)), '.' + path.basename(dest) + '.' + process.pid + '.tmp');
  fs.writeFileSync(tmp, data, { flag: 'wx' });
  fs.renameSync(tmp, dest);
}

/** Write each landed page's text to dir. Never through a link left in a reused folder, never into the repository. */
export function writeDump(dir, pages, root = ROOT) {
  fs.mkdirSync(dir, { recursive: true });
  for (const [landed, p] of pages) {
    const name = landed.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'home';
    const file = path.join(dir, name.slice(0, 150) + '.txt');
    let isLink = false;
    try { isLink = fs.lstatSync(file).isSymbolicLink(); } catch (e) { /* not there yet */ }
    if (isLink) throw new Error('refusing to write through a link: ' + file);
    if (!outsideRepo(path.dirname(file), root) || !outsideRepo(file, root)) throw new Error('refusing to write inside the repository: ' + file);
    writeSafe(file, `# ${landed}\n# routes: ${p.routes.join(' ')}\n\n${p.text}\n`);
  }
}

async function main() {
  const o = args(process.argv.slice(2));
  for (const k of ['md', 'json', 'dump']) {
    if (o[k] && !outsideRepo(o[k])) throw new Error(`--${k} ${o[k]} is inside the repository; write reports elsewhere (for example /tmp)`);
  }
  const res = await crawl(o);
  const out = report(o, res);
  if (o.dump) writeDump(o.dump, res.pages);
  if (o.md) writeSafe(o.md, out.md);
  if (o.json) { const { md, ...rest } = out; writeSafe(o.json, JSON.stringify(rest, null, 1) + '\n'); }
  console.log(`visible-dates: ${out.routes} routes, ${out.pages} pages, ${out.flags.length} passed dates, ${out.moved.length} moved, ${out.failed.length} not read`);
  if (!o.md) process.stdout.write(out.md);
  process.exit(out.pages ? 0 : 2);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  main().catch((e) => { console.error(e); process.exit(2); });
}
