#!/usr/bin/env python3
"""Check CHFA's landing page for a newer Colorado Statewide Apartment Survey and rebuild if there is one.

build_chfa_apartment_survey.py reads a PDF someone downloaded. This finds the newest quarter linked on
https://www.chfainfo.com/rental-housing/colorado-statewide-apartment-survey, and when it is newer than the
quarter in data/market/chfa_apartment_survey_co.json, downloads it and runs the builder with the PDF's link
and its creation date (the builder's --published). The weekly workflow fetch-chfa-apartment-survey.yml then
opens a PR, because the survey's vacancy and rents are shown figures that paul reviews.

    python3 scripts/market/check_chfa_apartment_survey.py          # rebuild only if a newer quarter is posted
    python3 scripts/market/check_chfa_apartment_survey.py --force  # rebuild the newest quarter regardless

Exits 0 with nothing written when the file already has the newest quarter. Needs pdftotext and pdfinfo (poppler).
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'data' / 'market' / 'chfa_apartment_survey_co.json'
LANDING = 'https://www.chfainfo.com/rental-housing/colorado-statewide-apartment-survey'
BASE = 'https://www.chfainfo.com'
UA = 'Housing-Analytics data refresh (cohoanalytics.com)'


def get(url: str) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=120) as r:
        return r.read()


def newest() -> tuple[str, str]:
    """('2026-Q3', absolute PDF url) for the newest quarter linked on the landing page."""
    html = get(LANDING).decode('utf-8', 'replace')
    best = None
    for path in set(re.findall(r'href="(/get(?:ContentAsset|attachment)/[^"]*Apartment-Survey[^"]*\.pdf[^"]*)"', html)):
        m = re.search(r'-(?:Q([1-4])-?(\d{4})|([1-4])Q-?(\d{4}))\.pdf', path)
        if not m:
            continue
        q, y = (m.group(1), m.group(2)) if m.group(1) else (m.group(3), m.group(4))
        key = (int(y), int(q))
        if best is None or key > best[0]:
            best = (key, BASE + path.replace('&amp;', '&'))
    if not best:
        raise SystemExit('No survey PDF link found on ' + LANDING)
    (y, q), url = best
    return f'{y}-Q{q}', url


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--force', action='store_true')
    a = ap.parse_args()
    have = json.loads(OUT.read_text()).get('meta', {}).get('quarter') if OUT.exists() else None
    quarter, url = newest()
    if have and quarter <= have and not a.force:
        print(f'CHFA survey: newest posted is {quarter}; the file already has {have}. Nothing to do.')
        return 0
    pdf = Path(tempfile.mkdtemp()) / 'survey.pdf'
    pdf.write_bytes(get(url))
    info = subprocess.run(['pdfinfo', str(pdf)], capture_output=True, text=True, check=True).stdout
    m = re.search(r'CreationDate:\s+\w{3}\s+(\w{3})\s+(\d{1,2})\s+[\d:]+\s+(\d{4})', info)
    if not m:
        raise SystemExit('No CreationDate in the PDF; run the builder by hand with --published')
    months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split()
    published = '%s-%02d-%02d' % (m.group(3), months.index(m.group(1)) + 1, int(m.group(2)))
    print(f'CHFA survey: building {quarter} (posted {published}) from {url}')
    subprocess.run([sys.executable, str(ROOT / 'scripts' / 'market' / 'build_chfa_apartment_survey.py'),
                    '--pdf', str(pdf), '--url', url, '--published', published], check=True)
    built = json.loads(OUT.read_text())['meta']['quarter']
    if built != quarter:
        raise SystemExit(f'The link says {quarter} but the PDF built as {built}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
