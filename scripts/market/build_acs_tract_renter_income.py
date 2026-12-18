#!/usr/bin/env python3
"""Renter households by household income, by tract, from the official 2020–24 ACS B25118.

COHO methods review, item 11. The market check's qualified-renter count reads each renter's income as a share of
AMI from HUD CHAS 2019–2023. Where AMI has risen faster than renters' pay, more renters now sit in the lower bands
than that count shows. This file holds the Census's own 2020–2024 renter incomes (in 2024 dollars) in its eleven
dollar ranges, so a second count can set them against CHFA's 2026 limits and both can be shown.

One row per Colorado tract: [renter households, then the eleven ranges in order], and the published 90% margins in
the same order. A count the Census did not publish stays null, never 0.
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SOURCE_URL = 'https://www2.census.gov/programs-surveys/acs/summary_file/2024/table-based-SF/data/5YRData/acsdt5y2024-b25118.dat'
OUT = ROOT / 'data/market/acs_tract_renter_income_co.json'
# B25118_014 is renter-occupied; 015-025 are its income ranges, lowest first.
RENTER_TOTAL = 14
RANGES = list(range(15, 26))
EDGES = [0, 5000, 10000, 15000, 20000, 25000, 35000, 50000, 75000, 100000, 150000, None]
NOT_PUBLISHED = '-666666666'


def _num(v):
    v = (v or '').strip()
    if not v or v == NOT_PUBLISHED or v.startswith('-'):
        return None
    return int(v)


def row_of(row):
    """[renter households, the eleven ranges] and their margins, from one source row."""
    cells = [RENTER_TOTAL] + RANGES
    est = [_num(row.get(f'B25118_E{n:03d}')) for n in cells]
    moe = [_num(row.get(f'B25118_M{n:03d}')) for n in cells]
    return est, moe


def build(stream):
    result = {
        'meta': {
            'source': 'Census ACS 2020–2024 5-year, B25118 tenure by household income in the past 12 months (2024 dollars)',
            'source_url': SOURCE_URL,
            'vintage': '2020–2024',
            'acs_year': 2024,
            'dollars': 2024,
            'table': 'B25118',
            'universe': 'Renter-occupied housing units (B25118_014)',
            'fields': ['renter_hh'] + [f'B25118_{n:03d}' for n in RANGES],
            'edges': EDGES,
            'edges_note': 'Each range runs from its edge to the next; the last (150,000 or more) is open.',
            'moe': '90% margin of error as published, same order; null where the Census gives none',
            'use': ('A second qualified-renter count: these incomes against CHFA\'s 2026 limits, shown beside the count from '
                    'HUD CHAS 2019–2023, never in its place (COHO methods review, item 11).'),
            'generator': 'scripts/market/build_acs_tract_renter_income.py',
        },
        'tracts': {},
    }
    for row in csv.DictReader(stream, delimiter='|'):
        gid = row['GEO_ID']
        if not gid.startswith('1400000US08'):
            continue
        est, moe = row_of(row)
        result['tracts'][gid[9:]] = {'hh': est, 'moe': moe}
    n = len(result['tracts'])
    if n < 1400:
        raise ValueError(f'Missing Colorado tracts in official B25118 source: {n}')
    for gid, rec in result['tracts'].items():
        hh = rec['hh']
        if hh[0] is not None and all(v is not None for v in hh[1:]) and sum(hh[1:]) != hh[0]:
            raise ValueError(f'{gid}: income ranges do not add to renter households')
    result['meta']['tract_count'] = n
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, help='a downloaded acsdt5y2024-b25118.dat')
    parser.add_argument('--out', type=Path, default=OUT)
    args = parser.parse_args()
    raw = args.source.read_bytes() if args.source else urllib.request.urlopen(SOURCE_URL, timeout=180).read()
    result = build(io.StringIO(raw.decode('utf-8-sig')))
    args.out.write_text(json.dumps(result, separators=(',', ':')) + '\n')
    print(f"Wrote {args.out}: {result['meta']['tract_count']} tracts")


if __name__ == '__main__':
    main()
