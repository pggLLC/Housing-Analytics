#!/usr/bin/env python3
"""
fetch_google_alerts.py — Fetch housing news from RSS feeds into the news archive.

Reads RSS feed URLs (one per line) from ALERT_FEEDS_FILE or the ALERT_FEEDS environment
variable (comma-separated), fetches each feed, and adds new items to the archive:
one file per month at data/alerts/archive/YYYY-MM.json (scripts/news/alerts_archive.py).
The first run after the split (30 Dec 2026) also moves the old single file,
data/alerts/alerts_archive.json, into month files and removes it.

Usage:
    python3 scripts/fetch_google_alerts.py

Environment variables:
    ALERT_FEEDS       — comma-separated list of RSS feed URLs (overrides feed file)
    ALERT_FEEDS_FILE  — path to newline-delimited file of RSS feed URLs
                        (default: scripts/alert_feeds.txt)
    ALERTS_MAX_AGE_DAYS — maximum age of alerts to keep in archive (default: 90)
    ALERTS_WARN_BYTES — month file size that prints a workflow warning (default: 4.5 MiB;
                        nothing is dropped, the 5 MiB data size guard is the limit)
    ALERTS_FEED_SPACING — seconds to wait between two feeds on the same host (default: 2)

Exit status:
    1 when every Google News search failed (the archive is left as it was), so the
    run shows as failed and the backup schedule in weekly_housing_brief.yml tries
    again the same day instead of treating the news as refreshed.
    1 when an archive file cannot be read (nothing is written, so no month is lost).

Output:
    data/alerts/archive/YYYY-MM.json (and undated.json for alerts with no date)
"""

import email.utils
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / 'scripts' / 'news'))
import alerts_archive  # noqa: E402  (scripts/news/alerts_archive.py)

ARCHIVE_DIR = alerts_archive.ARCHIVE_DIR   # one file per month
LEGACY_FILE = alerts_archive.LEGACY_FILE   # the single file used until 30 Dec 2026
DEFAULT_FEEDS_FILE = Path(__file__).parent / 'alert_feeds.txt'
TIMEOUT = 20
# On 28 Dec 2026 news.google.com answered all 32 searches of the 11:53 UTC run with
# 503 or 429, the run found 0 new stories and still reported success. So: space the
# searches out, retry a refused one after a wait, and fail the run when every Google
# search failed. RETRY_WAITS are the waits before the 2nd and 3rd tries; RETRY_BUDGET
# caps all retry waiting in one run. FETCH_DEADLINE caps the whole fetch, requests and
# timeouts included (32 timed-out searches alone take 640s): no retry starts unless it
# can finish inside it, and past it the remaining feeds are skipped and count as
# failed. That leaves the rest of the 15-minute job about 7 minutes.
FEED_SPACING = float(os.environ.get('ALERTS_FEED_SPACING', '2'))
RETRY_WAITS = (5, 20)
RETRY_BUDGET = 240
FETCH_DEADLINE = 420
RETRY_STATUSES = {429, 500, 502, 503, 504}
_sleep = time.sleep  # tests replace these two
_now = time.monotonic
_retry_spent = 0.0
_started: float | None = None
MAX_AGE_DAYS = int(os.environ.get('ALERTS_MAX_AGE_DAYS', '90'))
# The data size guard (scripts/check-data-file-sizes.mjs) fails CI on any data file over
# 5 MiB, and on 27 Dec 2026 the single archive file reached 5.03 MiB at 90 days. The
# writer below keeps every alert, sheds only repeated text, and since 30 Dec 2026 writes
# one file per month (November 2026: 1.55 MiB). Nothing is ever dropped for size
# (AGENTS.md "Nothing is lost"): past this mark a month file warns, well before the guard.
WARN_BYTES = int(os.environ.get('ALERTS_WARN_BYTES', str(int(4.5 * 1024 * 1024))))

# Default topic keyword map — used to auto-tag items
# First match wins. Infrastructure comes first: "water and sewer grant for
# affordable housing" is an infrastructure-funding story, and with
# affordable_housing first no story could ever reach this topic (2026-10-15).
TOPIC_KEYWORDS: dict[str, list[str]] = {
    'infrastructure': ['infrastructure', 'water and sewer', 'wastewater', 'sewer', 'tap fee',
                       'water connection', 'broadband', 'mineral impact', 'eiaf', 'severance tax'],
    'affordable_housing': ['affordable housing', 'low-income housing', 'lihtc', 'tax credit', 'hud'],
    'rent': ['rent', 'rental', 'eviction', 'tenant', 'landlord'],
    'homelessness': ['homeless', 'unsheltered', 'shelter'],
    'zoning': ['zoning', 'rezoning', 'land use', 'upzone', 'density'],
    'market': ['housing market', 'home prices', 'median price', 'mortgage rates'],
    'policy': ['housing bill', 'legislation', 'ordinance', 'proposition 123'],
    'construction': ['construction', 'permits', 'housing starts', 'development'],
}

# Colorado geography keywords for region tagging
REGION_KEYWORDS: dict[str, list[str]] = {
    'Denver': ['denver'],
    'Colorado Springs': ['colorado springs'],
    'Boulder': ['boulder'],
    'Fort Collins': ['fort collins'],
    'Pueblo': ['pueblo'],
    'Grand Junction': ['grand junction'],
    'Aurora': ['aurora, co', 'aurora, colorado'],
    'Statewide': ['colorado', 'co '],
}


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def parse_rss_date(date_str: str | None) -> str | None:
    """Parse an RFC 2822 date string to ISO-8601 UTC."""
    if not date_str:
        return None
    try:
        parsed = email.utils.parsedate_to_datetime(date_str)
        return parsed.astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    except Exception:
        return date_str


def strip_html(text: str) -> str:
    """Remove HTML tags and decode entities."""
    text = re.sub(r'<[^>]+>', ' ', text or '')
    return html.unescape(text).strip()


def detect_topic(text: str) -> str:
    text_lower = text.lower()
    for topic, keywords in TOPIC_KEYWORDS.items():
        if any(kw in text_lower for kw in keywords):
            return topic
    return 'general'


def detect_region(text: str) -> str:
    text_lower = text.lower()
    for region, keywords in REGION_KEYWORDS.items():
        if any(kw in text_lower for kw in keywords):
            return region
    return 'Colorado'


def _open(url: str) -> bytes:
    req = urllib.request.Request(url, headers={'User-Agent': 'HousingAnalytics/1.0'})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
        return resp.read()


def _retry_after(exc: Exception) -> float | None:
    headers = getattr(exc, 'headers', None)
    value = headers.get('Retry-After') if headers else None
    try:
        return float(value) if value else None
    except ValueError:
        return None


def past_deadline() -> bool:
    return _started is not None and _now() - _started > FETCH_DEADLINE


def http_get(url: str) -> bytes:
    """Fetch url; a 429/5xx answer or a network error is retried after a wait.

    Other HTTP errors (404, 410) fail at once. Retry waiting across the whole run
    is capped by RETRY_BUDGET, and the whole fetch, requests included, by
    FETCH_DEADLINE: past it a feed is skipped without a request.
    """
    global _retry_spent, _started
    if _started is None:
        _started = _now()
    attempt = 0
    while True:
        if past_deadline():
            raise TimeoutError(f'fetch deadline of {FETCH_DEADLINE}s used; feed skipped')
        try:
            return _open(url)
        except Exception as exc:  # noqa: BLE001 - re-raised below when not retryable
            retryable = (exc.code in RETRY_STATUSES) if isinstance(exc, urllib.error.HTTPError) \
                else isinstance(exc, (urllib.error.URLError, TimeoutError, ConnectionError))
            if not retryable or attempt >= len(RETRY_WAITS):
                raise
            wait = min(max(RETRY_WAITS[attempt], _retry_after(exc) or 0), 60)
            if _retry_spent + wait > RETRY_BUDGET or \
                    _now() - _started + wait + TIMEOUT > FETCH_DEADLINE:
                raise
            print(f'  ↻ {exc}; trying again in {wait:.0f}s', file=sys.stderr)
            _retry_spent += wait
            _sleep(wait)
            attempt += 1


def parse_feed(url: str, failed: list[str] | None = None) -> list[dict]:
    """Parse an RSS/Atom feed and return a list of alert items.

    A feed that cannot be fetched returns [] and, when failed is given, is added to it.
    """
    try:
        raw = http_get(url)
    except Exception as exc:
        print(f'  ⚠ Could not fetch {url}: {exc}', file=sys.stderr)
        if failed is not None:
            failed.append(url)
        return []

    items = []
    try:
        root = ET.fromstring(raw)
        ns = {'atom': 'http://www.w3.org/2005/Atom'}

        # Detect RSS vs Atom
        if root.tag == 'rss' or root.tag.endswith('}rss'):
            # RSS 2.0
            for item in root.iter('item'):
                title = strip_html(item.findtext('title', ''))
                link = item.findtext('link', '').strip()
                desc = strip_html(item.findtext('description', ''))
                pub_date = parse_rss_date(item.findtext('pubDate'))
                source = item.findtext('source', '') or urllib.parse.urlparse(url).netloc
                # Google News gives the publisher's own address in
                # <source url="...">. The display name is whatever a site
                # calls itself; the address is what the outlet register
                # (scripts/news/outlets.py) checks.
                source_el = item.find('source')
                source_url = source_el.get('url', '') if source_el is not None else ''
                source_domain = urllib.parse.urlparse(source_url).netloc.lower().removeprefix('www.')
                full_text = f'{title} {desc}'
                items.append({
                    'title': title,
                    'date': pub_date,
                    'source': strip_html(source) or url,
                    **({'source_domain': source_domain} if source_domain else {}),
                    'url': link,
                    'topic': detect_topic(full_text),
                    'region': detect_region(full_text),
                    'summary': desc[:300] if desc else '',
                })
        else:
            # Atom
            for entry in root.iter('{http://www.w3.org/2005/Atom}entry'):
                title = strip_html(entry.findtext('{http://www.w3.org/2005/Atom}title', ''))
                link_el = entry.find('{http://www.w3.org/2005/Atom}link')
                link = link_el.get('href', '') if link_el is not None else ''
                summary_el = entry.find('{http://www.w3.org/2005/Atom}summary')
                desc = strip_html(summary_el.text if summary_el is not None else '')
                pub_date = parse_rss_date(entry.findtext('{http://www.w3.org/2005/Atom}updated') or
                                          entry.findtext('{http://www.w3.org/2005/Atom}published'))
                full_text = f'{title} {desc}'
                items.append({
                    'title': title,
                    'date': pub_date,
                    'source': url,
                    'url': link,
                    'topic': detect_topic(full_text),
                    'region': detect_region(full_text),
                    'summary': desc[:300] if desc else '',
                })
    except Exception as exc:
        print(f'  ⚠ Could not parse feed {url}: {exc}', file=sys.stderr)

    return items


def _bare(text: str) -> str:
    return re.sub(r'[\W_]+', '', html.unescape(text or '')).lower()


def summary_repeats_title(alert: dict) -> bool:
    """True when the feed's summary only repeats the headline and publisher.

    Google News items carry "<headline> - <publisher>" as the title and
    "<headline>  <publisher>" as the summary, which was about 0.75 MB of the
    archive (27 Dec 2026). Nothing reads an alert's summary (generate_policy_briefs
    builds stories from the title), and a summary that says more is kept.
    """
    summary = _bare(alert.get('summary', ''))
    if not summary:
        return False
    title, source = _bare(alert.get('title', '')), _bare(alert.get('source', ''))
    return summary in (title, title + source)


def serialize_archive(meta: dict, alerts: list[dict]) -> str:
    """One alert per line, no padding: a readable line diff at a fraction of indent=2's size."""
    rows = ',\n'.join(json.dumps(a, ensure_ascii=False, separators=(',', ':')) for a in alerts)
    head = json.dumps(meta, ensure_ascii=False, separators=(',', ':'))
    return '{"meta":' + head + ',"alerts":[\n' + rows + ('\n' if rows else '') + ']}\n'


def archive_body(meta: dict, alerts: list[dict], warn_bytes: int | None = None) -> tuple[str, str]:
    """The archive file's text, with every alert, and a warning when it is getting large.

    Repeated summaries are dropped in place; no alert is ever dropped here.
    """
    for a in alerts:
        if summary_repeats_title(a):
            a.pop('summary', None)
    body = serialize_archive(meta, alerts)
    json.loads(body)  # never write a file the next run cannot read
    limit = WARN_BYTES if warn_bytes is None else warn_bytes
    size = len(body.encode('utf-8'))
    warning = ''
    if size > limit:
        month = meta.get('month')
        name = f'alerts archive {month}' if month else 'alerts archive'
        warning = (f'::warning::{name} is {size} bytes, over {limit}: every alert is kept, '
                   f'but the 5 MiB data size guard will fail soon; split the month files '
                   f'further or shorten ALERTS_MAX_AGE_DAYS with paul\'s OK')
    return body, warning


def is_google_news(url: str) -> bool:
    return urllib.parse.urlparse(url).netloc == 'news.google.com'


def load_archive() -> list[dict]:
    """Every archived alert: the month files, plus the old single file while it exists.

    Raises alerts_archive.ArchiveUnreadable for a broken file. Until 30 Dec 2026 a
    broken archive was read as empty, which the next write would have made permanent.
    """
    return alerts_archive.load(ARCHIVE_DIR, LEGACY_FILE)


def write_archive(meta: dict, alerts: list[dict]) -> list[str]:
    """Write the archive as one file per month and remove the files it replaces.

    `alerts` is the whole archive, newest first. Every month file is built and
    checked before any is written. A month file left with no alerts (all past
    MAX_AGE_DAYS) is removed, and so is the old single file, whose alerts are all in
    `alerts`. Returns the workflow warnings for month files past WARN_BYTES.
    """
    months: dict[str, list[dict]] = {}
    for alert in alerts:
        months.setdefault(alerts_archive.month_of(alert), []).append(alert)
    bodies: dict[str, str] = {}
    warnings: list[str] = []
    for month, group in months.items():
        month_meta = {
            'generated': meta.get('generated'),
            'month': month,
            'alert_count': len(group),
            'archive_alert_count': len(alerts),
            'feed_count': meta.get('feed_count'),
            'max_age_days': meta.get('max_age_days'),
        }
        bodies[month], warning = archive_body(month_meta, group)
        if warning:
            warnings.append(warning)

    ARCHIVE_DIR.mkdir(parents=True, exist_ok=True)
    for month, body in bodies.items():
        path = ARCHIVE_DIR / f'{month}.json'
        tmp = path.with_name(path.name + '.tmp')
        tmp.write_text(body, encoding='utf-8')
        os.replace(tmp, path)
    for path in alerts_archive.month_files(ARCHIVE_DIR):
        if path.stem not in bodies:
            path.unlink()
    if LEGACY_FILE.exists():
        LEGACY_FILE.unlink()
    return warnings


def main() -> int:
    # Determine feed list
    feeds_env = os.environ.get('ALERT_FEEDS', '').strip()
    feeds_file = os.environ.get('ALERT_FEEDS_FILE', str(DEFAULT_FEEDS_FILE))

    if feeds_env:
        feeds = [f.strip() for f in feeds_env.split(',') if f.strip()]
    elif Path(feeds_file).exists():
        feeds = [line.strip() for line in Path(feeds_file).read_text().splitlines()
                 if line.strip() and not line.startswith('#')]
    else:
        print('ℹ No feeds configured. Create scripts/alert_feeds.txt or set ALERT_FEEDS env var.', file=sys.stderr)
        feeds = []

    try:
        existing = load_archive()
    except alerts_archive.ArchiveUnreadable as exc:
        print(f'::error::The news archive could not be read ({exc}); nothing was fetched or '
              f'written, so no month of stories is lost. Fix or restore that file.', file=sys.stderr)
        return 1
    print(f'Fetching {len(feeds)} RSS feed(s)… ({len(existing)} alerts archived)')
    existing_urls = {a.get('url') for a in existing if a.get('url')}

    new_items = []
    failed: list[str] = []
    last_host = None
    for feed_url in feeds:
        host = urllib.parse.urlparse(feed_url).netloc
        if host == last_host and FEED_SPACING > 0 and not past_deadline():
            _sleep(FEED_SPACING)
        last_host = host
        print(f'  Fetching: {feed_url}')
        items = parse_feed(feed_url, failed)
        for item in items:
            if item.get('url') and item['url'] not in existing_urls:
                new_items.append(item)
                existing_urls.add(item['url'])
            elif item.get('source_domain') and item.get('url'):
                # An item archived before the publisher's address was kept
                # gets it when a feed returns the item again.
                for old in existing:
                    if old.get('url') == item['url'] and not old.get('source_domain'):
                        old['source_domain'] = item['source_domain']
    print(f'  Found {len(new_items)} new item(s); {len(failed)} of {len(feeds)} feed(s) failed')

    google = [f for f in feeds if is_google_news(f)]
    google_failed = [f for f in failed if is_google_news(f)]
    if google and len(google_failed) == len(google):
        print(f'::error::All {len(google)} Google News searches failed (blocked or down); '
              f'the archive was left as it was so the backup run tries again today.',
              file=sys.stderr)
        return 1
    if google_failed:
        print(f'::warning::{len(google_failed)} of {len(google)} Google News searches failed; '
              f'their stories wait for the next run.', file=sys.stderr)

    # Merge and prune by age
    cutoff = (datetime.now(timezone.utc) - timedelta(days=MAX_AGE_DAYS)).strftime('%Y-%m-%dT%H:%M:%SZ')
    all_alerts = new_items + existing
    all_alerts = [a for a in all_alerts if not a.get('date') or a['date'] >= cutoff]

    # Sort by date descending
    all_alerts.sort(key=lambda a: a.get('date') or '', reverse=True)

    meta = {
        'generated': utc_now(),
        'feed_count': len(feeds),
        'alert_count': len(all_alerts),
        'max_age_days': MAX_AGE_DAYS,
    }
    for warning in write_archive(meta, all_alerts):
        print(warning, file=sys.stderr)

    files = alerts_archive.month_files(ARCHIVE_DIR)
    print(f'✓ Archive has {len(all_alerts)} alerts in {len(files)} month file(s) → {ARCHIVE_DIR}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
