"""The news archive is one file per month, and moving to it loses no story.

On 27 Dec 2026 the single file data/alerts/alerts_archive.json reached 5.03 MiB
at 90 days and turned main red on the 5 MiB data size guard. Dropping repeated
summaries (PR #3505) bought about two weeks. Since 30 Dec 2026 the archive is
data/alerts/archive/YYYY-MM.json (scripts/news/alerts_archive.py), and the first
news run moves the old file's alerts into month files and removes it. These tests
use no network and never touch the committed archive.
"""

import email.utils
import importlib.util
import json
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
NOW = datetime.now(timezone.utc)


def iso(days_ago: float) -> str:
    return (NOW - timedelta(days=days_ago)).strftime('%Y-%m-%dT%H:%M:%SZ')


def load(tmp_path, monkeypatch):
    spec = importlib.util.spec_from_file_location('fetch_google_alerts', ROOT / 'scripts' / 'fetch_google_alerts.py')
    fga = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(fga)
    monkeypatch.setattr(fga, '_sleep', lambda s: None)
    monkeypatch.setattr(fga, 'ARCHIVE_DIR', tmp_path / 'archive')
    monkeypatch.setattr(fga, 'LEGACY_FILE', tmp_path / 'alerts_archive.json')
    return fga


def alert(i: int, days_ago: float) -> dict:
    return {'title': f'Story {i} - Gazette', 'source': 'Gazette', 'date': iso(days_ago),
            'url': f'https://example.com/{i}', 'topic': 'rent'}


def rss(url: str, days_ago: float) -> bytes:
    when = email.utils.format_datetime(NOW - timedelta(days=days_ago), usegmt=True)
    return (f'<rss><channel><item><title>New story - Gazette</title><link>{url}</link>'
            f'<pubDate>{when}</pubDate><description>x</description></item></channel></rss>').encode()


def run(fga, monkeypatch, body=None):
    feed = 'https://www.example.org/feed/'
    monkeypatch.setattr(fga, '_open', lambda url: body if body is not None else rss('https://example.com/new', 1))
    monkeypatch.setenv('ALERT_FEEDS', feed)
    return fga.main()


def legacy(fga, alerts):
    meta = {'generated': iso(1), 'feed_count': 33, 'alert_count': len(alerts), 'max_age_days': 90}
    fga.LEGACY_FILE.write_text(fga.serialize_archive(meta, alerts), encoding='utf-8')


def test_first_run_moves_every_story_into_month_files(tmp_path, monkeypatch):
    fga = load(tmp_path, monkeypatch)
    old = [alert(i, d) for i, d in enumerate([2, 20, 40, 60, 80, 89])]
    undated = {'title': 'No date - Gazette', 'url': 'https://example.com/undated'}
    legacy(fga, old + [undated])

    assert run(fga, monkeypatch) == 0
    assert not fga.LEGACY_FILE.exists()
    files = fga.alerts_archive.month_files(fga.ARCHIVE_DIR)
    want = {fga.alerts_archive.month_of(a) for a in old} | {fga.alerts_archive.month_of({'date': iso(1)})} | {'undated'}
    assert {p.stem for p in files} == want
    urls = {a['url'] for a in fga.load_archive()}
    assert urls == {a['url'] for a in old} | {undated['url'], 'https://example.com/new'}
    total = 0
    for path in files:
        data = json.loads(path.read_text(encoding='utf-8'))
        assert data['meta']['month'] == path.stem
        assert data['meta']['alert_count'] == len(data['alerts'])
        assert all(fga.alerts_archive.month_of(a) == path.stem for a in data['alerts'])
        total += len(data['alerts'])
        assert data['meta']['archive_alert_count'] == len(urls)
    assert total == len(urls)


def test_a_month_past_the_age_limit_is_removed(tmp_path, monkeypatch):
    fga = load(tmp_path, monkeypatch)
    legacy(fga, [alert(1, 2), alert(2, 150)])
    assert run(fga, monkeypatch) == 0
    gone = fga.alerts_archive.month_of(alert(2, 150))
    assert not (fga.ARCHIVE_DIR / f'{gone}.json').exists()
    assert {a['url'] for a in fga.load_archive()} == {'https://example.com/1', 'https://example.com/new'}


def test_a_broken_month_file_stops_the_run_and_nothing_is_written(tmp_path, monkeypatch):
    fga = load(tmp_path, monkeypatch)
    legacy(fga, [alert(1, 2), alert(2, 40)])
    assert run(fga, monkeypatch) == 0
    files = fga.alerts_archive.month_files(fga.ARCHIVE_DIR)
    broken = files[0]
    broken.write_text('{"meta":{},"alerts":[\n{"title":"cut off', encoding='utf-8')
    before = {p.name: p.read_bytes() for p in fga.ARCHIVE_DIR.iterdir()}

    calls = []
    monkeypatch.setattr(fga, '_open', lambda url: calls.append(url))
    assert fga.main() == 1
    assert calls == []
    assert {p.name: p.read_bytes() for p in fga.ARCHIVE_DIR.iterdir()} == before
    with pytest.raises(fga.alerts_archive.ArchiveUnreadable):
        fga.load_archive()


def test_month_files_win_over_the_old_file_and_each_story_is_read_once(tmp_path, monkeypatch):
    fga = load(tmp_path, monkeypatch)
    a = alert(1, 2)
    month = fga.ARCHIVE_DIR / f'{fga.alerts_archive.month_of(a)}.json'
    month.parent.mkdir()
    month.write_text(fga.serialize_archive({}, [{**a, 'source_domain': 'gazette.com'}]), encoding='utf-8')
    legacy(fga, [a, alert(2, 3)])
    got = fga.load_archive()
    assert [x['url'] for x in got] == ['https://example.com/1', 'https://example.com/2']
    assert got[0]['source_domain'] == 'gazette.com'


def test_a_rewrite_keeps_every_alert_byte_for_byte(tmp_path, monkeypatch):
    """Writing what was read gives the same month files (no story or field changes)."""
    fga = load(tmp_path, monkeypatch)
    legacy(fga, [alert(i, d) for i, d in enumerate([1, 1, 30, 31, 60])])
    meta = {'generated': iso(0), 'feed_count': 1, 'alert_count': 5, 'max_age_days': 90}
    fga.write_archive(meta, fga.load_archive())
    first = {p.name: p.read_bytes() for p in fga.ARCHIVE_DIR.iterdir()}
    fga.write_archive(meta, fga.load_archive())
    assert {p.name: p.read_bytes() for p in fga.ARCHIVE_DIR.iterdir()} == first
    assert not any(name.endswith('.tmp') for name in first)


def test_news_page_reads_the_same_stories_from_month_files(tmp_path, monkeypatch):
    sys.path.insert(0, str(ROOT / 'scripts'))
    import generate_policy_briefs as gpb
    fga = load(tmp_path, monkeypatch)
    alerts = [alert(i, d) for i, d in enumerate([1, 2, 33, 64])]
    legacy(fga, alerts)
    monkeypatch.setattr(gpb.alerts_archive, 'ARCHIVE_DIR', fga.ARCHIVE_DIR)
    monkeypatch.setattr(gpb.alerts_archive, 'LEGACY_FILE', fga.LEGACY_FILE)
    before = gpb.load_alerts()
    fga.write_archive({'generated': iso(0)}, fga.load_archive())
    assert not fga.LEGACY_FILE.exists()
    assert gpb.load_alerts() == before == alerts


def test_the_workflow_stages_the_month_files_and_the_old_files_removal(tmp_path):
    """The commit step's git adds, run in a scratch repository, in both layouts."""
    text = (ROOT / '.github' / 'workflows' / 'weekly_housing_brief.yml').read_text(encoding='utf-8')
    start = text.index('git add -A -- data/alerts/archive')
    end = text.index('          fi\n', start) + len('          fi\n')
    step = 'set -eo pipefail\n' + '\n'.join(line.strip() for line in text[start:end].splitlines())

    def git(*args):
        return subprocess.run(['git', '-C', str(tmp_path), *args], check=True,
                              capture_output=True, text=True).stdout

    git('init', '-q')
    git('config', 'user.email', 'test@example.com')
    git('config', 'user.name', 'test')
    alerts = tmp_path / 'data' / 'alerts'
    alerts.mkdir(parents=True)
    (alerts / 'alerts_archive.json').write_text('{}')
    git('add', '.')
    git('commit', '-qm', 'old layout')

    # First run: month files written, the old file removed.
    (alerts / 'alerts_archive.json').unlink()
    (alerts / 'archive').mkdir()
    (alerts / 'archive' / '2026-11.json').write_text('{}')
    (alerts / 'archive' / '2026-12.json').write_text('{}')
    subprocess.run(['bash', '-c', step], cwd=tmp_path, check=True)
    assert git('diff', '--cached', '--name-status', '--no-renames').split() == [
        'D', 'data/alerts/alerts_archive.json', 'A', 'data/alerts/archive/2026-11.json',
        'A', 'data/alerts/archive/2026-12.json']
    git('commit', '-qm', 'month files')

    # A later run: no old file any more, one month rolled off, one changed.
    (alerts / 'archive' / '2026-11.json').unlink()
    (alerts / 'archive' / '2026-12.json').write_text('{"x":1}')
    subprocess.run(['bash', '-c', step], cwd=tmp_path, check=True)
    assert git('diff', '--cached', '--name-status', '--no-renames').split() == [
        'D', 'data/alerts/archive/2026-11.json', 'M', 'data/alerts/archive/2026-12.json']
