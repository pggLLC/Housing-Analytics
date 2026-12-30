"""A blocked Google News run retries, spaces its searches and fails loudly.

On 28 Dec 2026 news.google.com answered every search of the morning run with 503
or 429. The run found 0 new stories, still passed, and stamped the news as
refreshed, so the backup run skipped. These tests use no network.
"""

import importlib.util
import io
import email.utils
import urllib.error
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load(tmp_path, monkeypatch):
    spec = importlib.util.spec_from_file_location('fetch_google_alerts', ROOT / 'scripts' / 'fetch_google_alerts.py')
    fga = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(fga)
    waits = []
    monkeypatch.setattr(fga, '_sleep', waits.append)
    monkeypatch.setattr(fga, 'ARCHIVE_DIR', tmp_path / 'archive')
    monkeypatch.setattr(fga, 'LEGACY_FILE', tmp_path / 'alerts_archive.json')
    return fga, waits


def http_error(code):
    return urllib.error.HTTPError('https://news.google.com/rss', code, 'x', {}, io.BytesIO(b''))


# Dated yesterday so the 90-day prune in main() never drops it as time passes.
RSS = (b'<rss><channel><item><title>Town OKs 48 homes - Gazette</title>'
       b'<link>https://example.com/town-oks-48-homes</link>'
       b'<pubDate>' + email.utils.format_datetime(datetime.now(timezone.utc) - timedelta(days=1), usegmt=True).encode()
       + b'</pubDate><description>x</description>'
       b'</item></channel></rss>')
FEEDS = ['https://news.google.com/rss/search?q=a', 'https://news.google.com/rss/search?q=b']


def test_refused_search_is_retried_then_succeeds(tmp_path, monkeypatch):
    fga, waits = load(tmp_path, monkeypatch)
    answers = [http_error(503), http_error(429), RSS]

    def fake_open(url):
        a = answers.pop(0)
        if isinstance(a, Exception):
            raise a
        return a
    monkeypatch.setattr(fga, '_open', fake_open)
    assert fga.http_get(FEEDS[0]) == RSS
    assert waits == list(fga.RETRY_WAITS)


def test_gone_feed_is_not_retried(tmp_path, monkeypatch):
    fga, waits = load(tmp_path, monkeypatch)
    calls = []

    def fake_open(url):
        calls.append(url)
        raise http_error(410)
    monkeypatch.setattr(fga, '_open', fake_open)
    assert fga.parse_feed('https://www.ncsha.org/feed/') == []
    assert len(calls) == 1 and waits == []


def test_every_google_search_failing_fails_the_run_and_keeps_the_archive(tmp_path, monkeypatch):
    fga, waits = load(tmp_path, monkeypatch)
    before = '{"meta":{},"alerts":[\n{"title":"old","date":"2026-12-25T11:02:00Z","url":"u"}\n]}\n'
    fga.LEGACY_FILE.write_text(before)

    def fake_open(url):
        raise http_error(503)
    monkeypatch.setattr(fga, '_open', fake_open)
    monkeypatch.setenv('ALERT_FEEDS', ','.join(FEEDS + ['https://www.ncsha.org/feed/']))
    assert fga.main() == 1
    assert fga.LEGACY_FILE.read_text() == before
    assert not fga.ARCHIVE_DIR.exists()
    assert sum(waits) <= fga.RETRY_BUDGET + fga.FEED_SPACING * len(FEEDS)


def test_searches_are_spaced_and_a_partial_failure_still_writes(tmp_path, monkeypatch):
    fga, waits = load(tmp_path, monkeypatch)

    def fake_open(url):
        if url == FEEDS[1]:
            raise http_error(404)
        return RSS
    monkeypatch.setattr(fga, '_open', fake_open)
    monkeypatch.setenv('ALERT_FEEDS', ','.join(FEEDS))
    assert fga.main() == 0
    assert waits == [fga.FEED_SPACING]
    assert [a['title'] for a in fga.load_archive()] == ['Town OKs 48 homes - Gazette']


def test_retry_budget_caps_waiting(tmp_path, monkeypatch):
    fga, waits = load(tmp_path, monkeypatch)
    monkeypatch.setattr(fga, '_open', lambda url: (_ for _ in ()).throw(http_error(503)))
    for _ in range(40):
        fga.parse_feed(FEEDS[0])
    assert sum(waits) <= fga.RETRY_BUDGET


def test_timeouts_cannot_outrun_the_job(tmp_path, monkeypatch):
    """32 searches that each time out after 20s must leave the fetch inside FETCH_DEADLINE."""
    fga, _ = load(tmp_path, monkeypatch)
    clock = [0.0]
    monkeypatch.setattr(fga, '_now', lambda: clock[0])
    monkeypatch.setattr(fga, '_sleep', lambda s: clock.__setitem__(0, clock[0] + s))
    requests = []

    def fake_open(url):
        requests.append(url)
        clock[0] += fga.TIMEOUT
        raise TimeoutError('timed out')
    monkeypatch.setattr(fga, '_open', fake_open)
    feeds = [f'https://news.google.com/rss/search?q={i}' for i in range(32)]
    monkeypatch.setenv('ALERT_FEEDS', ','.join(feeds))
    assert fga.main() == 1
    assert clock[0] <= fga.FETCH_DEADLINE + fga.TIMEOUT + fga.FEED_SPACING
    assert len(requests) < 32
