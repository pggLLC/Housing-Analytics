#!/usr/bin/env python3
"""Publish median gross rent by bedrooms from the official 2020–24 ACS B25031.

One row per Colorado tract, county, town and CDP: the published median gross
rent for each bedroom count and its 90% margin of error. Gross rent (contract
rent plus utilities) is the same basis as CHFA's maximum rents, so a market
check can compare a two-bedroom rent with CHFA's two-bedroom limit.

A median the Census did not publish stays null. The Census tops its medians
at "3,500+" and floors them at "100-"; those keep the published edge as the
value and say which way it is open, never a guessed number.
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SOURCE_URL = 'https://www2.census.gov/programs-surveys/acs/summary_file/2024/table-based-SF/data/5YRData/acsdt5y2024-b25031.dat'
OUT = ROOT / 'data/market/acs_rent_by_bedrooms_co.json'
# B25031_001 is all sizes; 002-007 are no bedroom through 5 or more. The keys
# match data/chfa-income-rent-limits-2026.json max_rents (0br-4br).
FIELDS = dict(zip(('all', '0br', '1br', '2br', '3br', '4br', '5plus'), range(1, 8)))
NOT_PUBLISHED = '-666666666'
OPEN_MOE = '-333333333'       # the estimate is a published edge (3,500+ or 100-)
TOP_EDGE, BOTTOM_EDGE = 3501, 99


def _cell(row, kind, n):
    return (row.get(f'B25031_{kind}{n:03d}') or '').strip()


def rents(row):
    """The medians, margins and open edges of one source row."""
    median, moe, open_ended = {}, {}, {}
    for key, n in FIELDS.items():
        e, m = _cell(row, 'E', n), _cell(row, 'M', n)
        if not e or e == NOT_PUBLISHED or e.startswith('-'):
            median[key], moe[key] = None, None
            continue
        value = int(e)
        median[key] = value
        if m == OPEN_MOE:
            moe[key] = None
            if value >= TOP_EDGE:
                open_ended[key] = 'above'
            elif value <= BOTTOM_EDGE:
                open_ended[key] = 'below'
            else:
                raise ValueError(f'Open margin on an unbounded median: {row["GEO_ID"]} {key}={value}')
        else:
            moe[key] = int(m) if m.isdigit() else None
    return median, moe, open_ended


def build(stream, config):
    names = {}
    for g in config['counties']:
        names['0500000US' + g['geoid']] = ('counties', g['geoid'], g['label'], g['geoid'])
    for kind in ('places', 'cdps'):
        for g in config[kind]:
            names['1600000US' + g['geoid']] = ('places', g['geoid'], g['label'], g.get('containingCounty'))
    result = {
        'meta': {
            'source': 'Census ACS 2020–2024 5-year, B25031 median gross rent by bedrooms',
            'source_url': SOURCE_URL,
            'vintage': '2020–2024',
            'acs_year': 2024,
            'table': 'B25031',
            'universe': 'Renter-occupied housing units paying cash rent',
            'fields': {k: f'B25031_{n:03d}E' for k, n in FIELDS.items()},
            'moe': '90% margin of error as published (B25031_0NNM); null where the Census gives none',
            'open_ended': '"above" = the Census published 3,500+ (value 3501); "below" = 100- (value 99)',
            'method': 'Published medians for each geography; a missing median stays null, never 0 or a county value.',
            'generator': 'scripts/market/build_acs_rent_by_bedrooms.py',
        },
        'tracts': {}, 'counties': {}, 'places': {},
    }
    for row in csv.DictReader(stream, delimiter='|'):
        gid = row['GEO_ID']
        if gid.startswith('1400000US08'):
            kind, geoid, name, county = 'tracts', gid[9:], None, gid[9:14]
        elif gid in names:
            kind, geoid, name, county = names[gid]
        else:
            continue
        median, moe, open_ended = rents(row)
        rec = {'median_gross_rent': median, 'moe': moe}
        if open_ended:
            rec['open_ended'] = open_ended
        if name:
            rec = {'name': name, 'county_fips': county, **rec}
        result[kind][geoid] = rec
    want_places = len(config['places']) + len(config['cdps'])
    if len(result['counties']) != 64 or len(result['places']) != want_places or len(result['tracts']) < 1400:
        raise ValueError('Missing Colorado geographies in official B25031 source: '
                         f"{len(result['counties'])} counties, {len(result['places'])}/{want_places} places, "
                         f"{len(result['tracts'])} tracts")
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, help='a downloaded acsdt5y2024-b25031.dat')
    parser.add_argument('--out', type=Path, default=OUT)
    args = parser.parse_args()
    config = json.loads((ROOT / 'data/hna/geo-config.json').read_text())
    raw = args.source.read_bytes() if args.source else urllib.request.urlopen(SOURCE_URL, timeout=180).read()
    result = build(io.StringIO(raw.decode('utf-8-sig')), config)
    args.out.write_text(json.dumps(result, separators=(',', ':')) + '\n')
    print(f"Wrote {args.out}: {len(result['tracts'])} tracts, {len(result['counties'])} counties, "
          f"{len(result['places'])} places")


if __name__ == '__main__':
    main()
