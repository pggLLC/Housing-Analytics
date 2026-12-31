// page-dates.mjs — the date each served page's content last changed, from git.
//
// Every public page carries a visible "Last updated" date, stamped into the
// built artifact by scripts/build-public-site.mjs. The date is the last commit
// that changed what the page SAYS: its visible text, with scripts, styles,
// comments and markup stripped. The last commit to touch the file is not that
// date. On 2026-09-28 the last commits to the AHCIA, CRA and legislation pages
// were layout sweeps (#1806, #1889) while their text dated from June and July;
// stamping the commit date would have told readers June's analysis was
// September's. A copy edit counts; so does a regenerated number on a place
// profile, because the reader sees a different figure.
//
// Only the last-changed date is derived. A file's FIRST commit is not its
// publication date (the history begins 2026-02-20 with an import, and several
// pages were later rewritten under the same name), so no "Published" date is
// derived here. Pages that declare an editorial publication date keep it.
//
// A shallow clone cannot answer the question. In a depth-1 checkout every file
// appears to have been changed in the one commit present, which is how the
// live sitemap came to report all 547 URLs as changed on the deploy day. So a
// shallow repository yields NO dates — the stamp and <lastmod> are omitted —
// rather than a wrong one.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

export const STAMP_CLASS = 'coho-page-date';

// Pages that are not reader-facing documents: a social-card render target, a
// not-found page, the place-page template, and map fragments embedded in iframes.
// research-brief.html is a shell for several briefs loaded by ?id=; each brief
// prints its own "Published" date from its record, and one file date stamped on
// the shell would be wrong for all but one of them.
export function isStampable(relPath) {
  const p = relPath.split('\\').join('/');
  if (!p.endsWith('.html')) return false;
  if (p === '404.html' || p === 'og-card.html' || p === 'places/_template.html') return false;
  if (p === 'research-brief.html') return false;
  if (p.startsWith('assets/')) return false;
  // The build's own short tool pages (scripts/lib/tool-landing-pages.mjs): no figures and no git history.
  if (p.startsWith('explore/')) return false;
  return true;
}

// A hub shell (Home and the *-hub.html pages since the November 2026 rebuild)
// is an empty #main that script fills, so the file's own text says nothing
// about when what a reader sees last changed: on 15 Nov 2026 the rebuilt Home
// went live stamped "Last updated November 13, 2026". These pages get no stamp
// and no sitemap <lastmod>, an unknown date rather than a wrong one; their
// figures carry their own data dates. Comments are dropped first because the
// shells describe <main> in one.
// Since phone speed plan A (lab #482, 5 Dec 2026) a hub page carries its start route's heading in #main, closed by
// <!--/first-screen-->, so phones show it before the scripts run; the scripts then redraw #main whole. That copy is
// still script-drawn, so it is set aside before the check.
const FIRST_SCREEN = /(<div id="main"[^>]*>)[\s\S]*?<\/div><!--\/first-screen-->/i;
export function isScriptDrawn(html) {
  const m = /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(withoutComments(String(html || '').replace(FIRST_SCREEN, '$1</div>')));
  return !!m && visibleText(m[1]) === '';
}

// Cuts every <!-- ... --> span with a plain scan, and everything after an
// unclosed "<!--". Build-time reading of the repo's own HTML; never output.
function withoutComments(s) {
  let out = '';
  let i = 0;
  for (;;) {
    const open = s.indexOf('<!--', i);
    if (open < 0) return out + s.slice(i);
    out += s.slice(i, open);
    const close = s.indexOf('-->', open + 4);
    if (close < 0) return out;
    i = close + 3;
  }
}

// Documents a reader reads top to bottom: the date goes under the title,
// where a reader of an article looks for it. Every other page (tools,
// dashboards, the homepage, place profiles) gets it at the foot of <main>.
export const ARTICLE_PAGES = new Set([
  'about.html',
  'apa-white-paper.html',
  'colorado-deep-dive.html',
  'colorado-elections.html',
  'cra-expansion-analysis.html',
  'help-for-homebuyers.html',
  'housing-legislation-2026.html',
  'insights.html',
  'lihtc-enhancement-ahcia.html',
  'lihtc-guide-for-stakeholders.html',
  'methods.html',
  'privacy-policy.html',
  'terms-of-use.html',
  'working-paper.html'
]);

export function isArticle(relPath) {
  const p = relPath.split('\\').join('/');
  return ARTICLE_PAGES.has(p) || /^article-[^/]+\.html$/.test(p);
}

// Parse `git log --format='@%H %cs' --name-only` output (newest commit first)
// into Map<path, [{ sha, date }]> listing every commit that touched each path,
// newest first.
export function parseHistory(stdout) {
  const history = new Map();
  let current = null;
  for (const raw of stdout.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('@')) {
      const m = /^@([0-9a-f]{7,64}) (\d{4}-\d{2}-\d{2})$/.exec(line);
      current = m ? { sha: m[1], date: m[2] } : null;
      continue;
    }
    if (!current) continue;
    if (!history.has(line)) history.set(line, []);
    history.get(line).push(current);
  }
  return history;
}

// What a reader sees, as a comparable string: no executable scripts, styles,
// comments, tags or attribute values, whitespace collapsed, two common
// entities decoded. Embedded JSON data blocks are KEPT: the 482 place profiles
// render their figures from <script id="place-data" type="application/json">,
// so a data rebuild changes what a reader sees without touching a text node.
export function visibleText(html) {
  return String(html)
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[^>]*\btype\s*=\s*["']application\/(?:ld\+)?json["'][^>]*>([\s\S]*?)<\/script>/gi, ' $1 ')
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

// Date of the newest commit whose visible text differs from the version before
// it. `commits` is newest first; `readText(sha)` resolves to that version's
// visibleText, or null if it cannot be read. A page whose text never changed
// is dated by its oldest commit. Returns null when a needed version is
// unreadable — an unknown date, never a guessed one.
export async function contentChangedDate(commits, readText) {
  if (!commits || !commits.length) return null;
  let newer = null;
  for (const commit of commits) {
    const text = await readText(commit.sha);
    if (text === null) return null;
    if (newer !== null && text !== newer.text) return newer.date;
    newer = { text, date: commit.date };
  }
  return newer.date;
}

// Versions each page may read in the first round of datePages(); every later round doubles it.
// Most pages settle in the first round (two or three versions).
export const FIRST_ROUND_VERSIONS = 3;
const NEEDS_OLDER = Symbol('needs an older version than this round fetched');

// Dates every page in `history` (parseHistory) with contentChangedDate. readText(relPath, sha)
// returns that version's visibleText, or null when it cannot be read.
// With a `prefetch(pairs)` (scripts/lib/page-history-fetch.mjs, for a partial clone), dating runs
// in rounds: each round first hands prefetch the next [sha, relPath] versions every undated page
// may read (3, then 6, 12, ...), and a page that needs a version older than that waits for the
// next round. Without one (a full clone), every version is on disk and one round dates them all.
// Either way contentChangedDate alone decides each date, so both give the same dates.
export async function datePages(history, readText, prefetch = null) {
  const dates = new Map();
  const fetchedTo = new Map();
  let pending = [...history];
  let step = prefetch ? FIRST_ROUND_VERSIONS : Infinity;
  while (pending.length) {
    if (prefetch) {
      const pairs = [];
      for (const [relPath, commits] of pending) {
        const from = fetchedTo.get(relPath) || 0;
        const to = Math.min(commits.length, from + step);
        for (let i = from; i < to; i++) pairs.push([commits[i].sha, relPath]);
        fetchedTo.set(relPath, to);
      }
      await prefetch(pairs);
    }
    const next = [];
    for (const entry of pending) {
      const [relPath, commits] = entry;
      const limit = prefetch ? fetchedTo.get(relPath) : commits.length;
      const position = new Map(commits.map((commit, i) => [commit.sha, i]));
      try {
        const date = await contentChangedDate(commits, async (sha) => {
          if (position.get(sha) >= limit) throw NEEDS_OLDER;
          return readText(relPath, sha);
        });
        if (date) dates.set(relPath, date);
      } catch (error) {
        if (error !== NEEDS_OLDER) throw error;
        next.push(entry);
      }
    }
    pending = next;
    step *= 2;
  }
  return dates;
}

export function formatLongDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  if (!m) return null;
  const month = MONTHS[Number(m[2]) - 1];
  if (!month) return null;
  return `${month} ${Number(m[3])}, ${m[1]}`;
}

function stampHtml(iso) {
  return `<p class="${STAMP_CLASS}" style="font-size:.8rem;color:var(--muted);margin:.25rem 0 1rem;" ` +
    `title="The last date this page's text changed. Figures on the page carry their own data dates.">` +
    `Last updated <time datetime="${iso}">${formatLongDate(iso)}</time></p>`;
}

// An article that already prints an editorial date near its title (e.g.
// "Published: June 10, 2026 · Updated: July 16, 2026") gets the stamp at the
// foot of <main> instead, so two different dates never sit side by side
// under one heading.
const EDITORIAL_DATE = /\b(Published|Updated)\s*:?\s*(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},\s+\d{4}/;

// Insert the meta tag and the visible stamp. Returns the html unchanged when
// the date is unknown or the page is already stamped.
export function stampPage(html, iso, { article = false } = {}) {
  if (!formatLongDate(iso)) return html;
  if (html.includes(`class="${STAMP_CLASS}"`)) return html;

  let out = html.replace(/<\/head>/i, `  <meta name="coho:page-updated" content="${iso}">\n</head>`);
  const stamp = stampHtml(iso);

  const mainOpen = out.search(/<main\b/i);
  const mainClose = out.search(/<\/main>/i);
  const hasEditorialDate = EDITORIAL_DATE.test(mainOpen >= 0 ? out.slice(mainOpen, mainClose >= 0 ? mainClose : undefined) : out);

  if (article && !hasEditorialDate) {
    // Directly under the page's first heading, where a reader looks for a date.
    const from = mainOpen >= 0 ? mainOpen : 0;
    const h1Close = out.slice(from).search(/<\/h1>/i);
    if (h1Close >= 0) {
      const at = from + h1Close + '</h1>'.length;
      return out.slice(0, at) + '\n' + stamp + out.slice(at);
    }
  }
  if (mainClose >= 0) return out.slice(0, mainClose) + stamp + '\n' + out.slice(mainClose);
  const bodyClose = out.search(/<\/body>/i);
  if (bodyClose >= 0) return out.slice(0, bodyClose) + stamp + '\n' + out.slice(bodyClose);
  return out;
}
