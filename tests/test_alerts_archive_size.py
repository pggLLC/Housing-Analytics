"""The news archive stays under the 5 MiB data size guard without losing stories.

On 27 Dec 2026 data/alerts/alerts_archive.json reached 5.03 MiB at 90 days and
the guard (scripts/check-data-file-sizes.mjs) turned main red. The writer now
drops a feed summary only when it repeats the headline and writes one compact
alert per line. It never drops an alert for size; past ALERTS_WARN_BYTES it warns.
Since 30 Dec 2026 the archive is one file per month (tests/test_alerts_archive_months.py),
and the warning mark applies to each month file.
"""

import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('fetch_google_alerts', ROOT / 'scripts' / 'fetch_google_alerts.py')
fga = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fga)

GOOGLE_NEWS = {
    'title': 'DOJ asks for new judge in legal dispute - The Washington Post',
    'source': 'The Washington Post',
    'summary': 'DOJ asks for new judge in legal dispute \u00a0\u00a0 The Washington Post',
    'date': '2026-12-27T06:24:46Z',
    'url': 'https://news.google.com/rss/articles/x',
}


def test_repeated_summary_is_recognised():
    assert fga.summary_repeats_title(GOOGLE_NEWS)
    assert fga.summary_repeats_title({**GOOGLE_NEWS, 'summary': GOOGLE_NEWS['title']})


def test_summary_that_says_more_is_kept():
    longer = {**GOOGLE_NEWS, 'summary': 'The city council voted 5-2 to waive tap fees for 48 rental homes.'}
    assert not fga.summary_repeats_title(longer)
    assert not fga.summary_repeats_title({**GOOGLE_NEWS, 'summary': ''})
    assert not fga.summary_repeats_title({k: v for k, v in GOOGLE_NEWS.items() if k != 'summary'})


def test_serialized_archive_reads_back_unchanged():
    alerts = [GOOGLE_NEWS, {**GOOGLE_NEWS, 'url': 'https://example.org/a', 'title': 'Caf\u00e9 \u201chousing\u201d'}]
    meta = {'generated': '2026-12-27T00:00:00Z', 'alert_count': 2, 'max_age_days': 90}
    body = fga.serialize_archive(meta, alerts)
    assert json.loads(body) == {'meta': meta, 'alerts': alerts}
    # One alert per line keeps the daily commit a readable line diff.
    assert len(body.splitlines()) == len(alerts) + 2
    assert json.loads(fga.serialize_archive(meta, [])) == {'meta': meta, 'alerts': []}


def test_no_alert_is_dropped_for_size():
    alerts = [{**GOOGLE_NEWS, 'url': f'https://example.org/{i}'} for i in range(5)]
    meta = {'alert_count': 5}
    body, warning = fga.archive_body(meta, [dict(a) for a in alerts], warn_bytes=10)
    kept = json.loads(body)['alerts']
    assert [a['url'] for a in kept] == [a['url'] for a in alerts]
    assert all('summary' not in a for a in kept)
    assert warning.startswith('::warning::') and 'every alert is kept' in warning
    assert fga.archive_body(meta, [dict(a) for a in alerts])[1] == ''


def test_committed_archive_rewrites_under_the_warning_mark():
    """Every month of the committed archive, in either layout, rewrites under the mark."""
    alerts = fga.load_archive()
    assert alerts, 'no committed news archive found'
    months = {}
    for alert in alerts:
        months.setdefault(fga.alerts_archive.month_of(alert), []).append(dict(alert))
    for month, group in months.items():
        body, warning = fga.archive_body({'month': month, 'alert_count': len(group)}, group)
        assert len(json.loads(body)['alerts']) == len(group)
        assert not warning, warning
    assert fga.WARN_BYTES < 5 * 1024 * 1024, 'the warning must come before the 5 MiB size guard fails'
