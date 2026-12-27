"""The news archive stays under the 5 MiB data size guard without losing stories.

On 27 Dec 2026 data/alerts/alerts_archive.json reached 5.03 MiB at 90 days and
the guard (scripts/check-data-file-sizes.mjs) turned main red. The writer now
drops a feed summary only when it repeats the headline, writes one compact
alert per line, and trims the oldest alerts only past ALERTS_MAX_BYTES.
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


def test_committed_archive_fits_the_budget():
    archive = ROOT / 'data' / 'alerts' / 'alerts_archive.json'
    data = json.loads(archive.read_text(encoding='utf-8'))
    alerts = [{k: v for k, v in a.items() if not (k == 'summary' and fga.summary_repeats_title(a))}
              for a in data['alerts']]
    rewritten = fga.serialize_archive(data['meta'], alerts).encode('utf-8')
    assert len(rewritten) <= fga.MAX_BYTES, f'{len(rewritten)} bytes once rewritten, budget {fga.MAX_BYTES}'
    assert fga.MAX_BYTES < 5 * 1024 * 1024, 'the budget must stay under the 5 MiB size guard'
