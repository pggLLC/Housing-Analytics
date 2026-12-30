"""Where the housing news archive lives, and how it is read.

Until 30 Dec 2026 the archive was one file, data/alerts/alerts_archive.json. At
90 days it holds about 8,000 alerts and was heading past the 5 MiB data size
guard (scripts/check-data-file-sizes.mjs) by mid-January, so it is now one file
per month of the alert's date:

    data/alerts/archive/2026-12.json   {"meta": {...}, "alerts": [...]}

November 2026 held 3,279 alerts in 1.55 MiB, so a month file can take about
three times today's news before it nears 5 MiB. Alerts with no date go in
data/alerts/archive/undated.json.

Readers take every month file, plus the old single file while it still exists:
the first news run after the split writes its alerts out as month files and
removes it (scripts/fetch_google_alerts.py). Nothing is dropped for the move.

A file that cannot be read stops the reader with ArchiveUnreadable. The writer
rewrites the whole archive from what it read, so reading a broken file as empty
would lose that month's alerts on the next run.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
ARCHIVE_DIR = REPO_ROOT / 'data' / 'alerts' / 'archive'
LEGACY_FILE = REPO_ROOT / 'data' / 'alerts' / 'alerts_archive.json'
UNDATED = 'undated'
FILE_RE = re.compile(r'^(\d{4}-\d{2}|' + UNDATED + r')\.json$')
_MONTH_RE = re.compile(r'^\d{4}-\d{2}')


class ArchiveUnreadable(Exception):
    """An archive file exists but is not an archive the writer could have made."""


def month_of(alert: dict) -> str:
    """The file an alert belongs in: the YYYY-MM of its date, or 'undated'."""
    date = alert.get('date') or ''
    return date[:7] if isinstance(date, str) and _MONTH_RE.match(date) else UNDATED


def month_files(archive_dir: Path | None = None) -> list[Path]:
    """The month files present, oldest month first ('undated' last)."""
    archive_dir = ARCHIVE_DIR if archive_dir is None else archive_dir
    if not archive_dir.is_dir():
        return []
    return sorted(p for p in archive_dir.iterdir() if p.is_file() and FILE_RE.match(p.name))


def _read(path: Path) -> list[dict]:
    try:
        with open(path, encoding='utf-8') as f:
            data = json.load(f)
    except (OSError, ValueError) as exc:
        raise ArchiveUnreadable(f'{path}: {exc}') from exc
    alerts = data.get('alerts') if isinstance(data, dict) else data
    if not isinstance(alerts, list) or not all(isinstance(a, dict) for a in alerts):
        raise ArchiveUnreadable(f'{path}: no list of alerts')
    return alerts


def _key(alert: dict):
    return alert.get('url') or (alert.get('title'), alert.get('date'), alert.get('source'))


def load(archive_dir: Path | None = None, legacy_file: Path | None = None) -> list[dict]:
    """Every archived alert, newest first, each once.

    Month files come first and win over the old single file, so an alert that is
    in both (a run that stopped between writing the months and removing the old
    file) is read once, as the month file has it.
    """
    legacy_file = LEGACY_FILE if legacy_file is None else legacy_file
    alerts: list[dict] = []
    seen = set()
    sources = month_files(archive_dir)
    if legacy_file.exists():
        sources.append(legacy_file)
    for path in sources:
        for alert in _read(path):
            key = _key(alert)
            if key in seen:
                continue
            seen.add(key)
            alerts.append(alert)
    alerts.sort(key=lambda a: a.get('date') or '', reverse=True)
    return alerts
