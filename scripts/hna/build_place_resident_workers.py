#!/usr/bin/env python3
"""
scripts/hna/build_place_resident_workers.py — workers who LIVE in each Colorado town and county,
for the count reality check (scripts/audit/count-reality-check.py).

Source: Census LEHD LODES 8, Residence Area Characteristics (RAC), all jobs (JT00), all workers
(S000), column C000, one file per year, and the LODES block crosswalk that maps each 2020 block
to its place (stplc) and county:
  https://lehd.ces.census.gov/data/lodes/LODES8/co/rac/co_rac_S000_JT00_2024.csv.gz (and the same
  name with each other year read)
  https://lehd.ces.census.gov/data/lodes/LODES8/co/co_xwalk.csv.gz
LODES 8 is on 2020 blocks for every year, so a town's boundary is the same in each year.

A block outside any place counts for its county only. Every Colorado county is written (64), with
null for a year whose file is missing, never 0.

Writes data/hna/lehd/place-resident-workers.json. Exits 1 without writing when the crosswalk or the
newest year cannot be read, or when fewer than 64 counties come back.

Usage:
  python3 scripts/hna/build_place_resident_workers.py [--years 2010,2015,2019,2024] [--cache DIR]
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import gzip
import io
import json
import os
import sys
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(ROOT, 'data', 'hna', 'lehd', 'place-resident-workers.json')
BASE = 'https://lehd.ces.census.gov/data/lodes/LODES8/co'
RAC = BASE + '/rac/co_rac_S000_JT00_{year}.csv.gz'
XWALK = BASE + '/co_xwalk.csv.gz'
DEFAULT_YEARS = (2010, 2015, 2019, 2024)


def fetch(url: str, cache: str | None) -> bytes | None:
    name = url.rsplit('/', 1)[-1]
    if cache:
        p = os.path.join(cache, name)
        if os.path.exists(p):
            with open(p, 'rb') as fh:
                return fh.read()
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'coho-analytics-data-build'})
        with urllib.request.urlopen(req, timeout=180) as r:
            body = r.read()
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise
    if cache:
        os.makedirs(cache, exist_ok=True)
        with open(os.path.join(cache, name), 'wb') as fh:
            fh.write(body)
    return body


def rows(body: bytes):
    return csv.reader(io.TextIOWrapper(gzip.GzipFile(fileobj=io.BytesIO(body)), encoding='utf-8'))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--years', default=','.join(map(str, DEFAULT_YEARS)))
    ap.add_argument('--cache', default=None, help='folder to keep the downloads in (optional)')
    ap.add_argument('--out', default=OUT)
    a = ap.parse_args()
    years = sorted(int(y) for y in a.years.split(','))

    xb = fetch(XWALK, a.cache)
    if not xb:
        print('::error::LODES crosswalk not found', file=sys.stderr)
        return 1
    rd = rows(xb); head = next(rd)
    ib, ip, ipn, ic, icn = (head.index(k) for k in ('tabblk2020', 'stplc', 'stplcname', 'cty', 'ctyname'))
    block = {}; place_name = {}; county_name = {}
    for r in rd:
        block[r[ib]] = (r[ip], r[ic])
        if r[ip] and r[ip] != '9999999':
            place_name[r[ip]] = r[ipn].replace(', CO', '')
        county_name[r[ic]] = r[icn].replace(', CO', '')

    places: dict[str, dict] = {}
    counties: dict[str, dict] = {c: {'name': n, 'workers': {}} for c, n in county_name.items()}
    used, missing = [], []
    for y in years:
        body = fetch(RAC.format(year=y), a.cache)
        if body is None:
            if y == years[-1]:
                print(f'::error::newest year {y} not published', file=sys.stderr)
                return 1
            missing.append(y)
            for c in counties.values():
                c['workers'][str(y)] = None
            continue
        used.append(y)
        rd = rows(body); head = next(rd); iw = head.index('C000'); ig = head.index('h_geocode')
        pc: dict[str, int] = {}; cc: dict[str, int] = {}
        for r in rd:
            p, c = block.get(r[ig], (None, None))
            if c is None:
                continue
            n = int(r[iw]); cc[c] = cc.get(c, 0) + n
            if p and p != '9999999':
                pc[p] = pc.get(p, 0) + n
        for c in counties:
            counties[c]['workers'][str(y)] = cc.get(c, 0)
        for p, n in pc.items():
            places.setdefault(p, {'name': place_name.get(p, p), 'workers': {}})['workers'][str(y)] = n
    for p in places.values():
        for y in used:
            p['workers'].setdefault(str(y), 0)
        for y in missing:
            p['workers'][str(y)] = None
        p['workers'] = {str(y): p['workers'][str(y)] for y in years}
    if len(counties) != 64:
        print(f'::error::expected 64 counties, got {len(counties)}', file=sys.stderr)
        return 1
    out = {
        'meta': {
            'source': 'U.S. Census Bureau, LEHD Origin-Destination Employment Statistics (LODES 8), Residence Area Characteristics, all jobs (JT00), all workers (C000)',
            'source_url': RAC.format(year=used[-1]),
            'source_url_note': 'one file per year; the other years read use the same name with their year',
            'crosswalk_url': XWALK,
            'what': 'Workers who live in each town and county (where they live, not where they work), by year, on fixed 2020 blocks.',
            'years': used,
            'years_missing': missing,
            'years_missing_reason': 'LODES file not published (HTTP 404) when built' if missing else None,
            'generated_at': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
            'generator': 'scripts/hna/build_place_resident_workers.py',
            'note': 'A town not in a year has 0 resident workers that year only if the year was read; a year not read is null.',
        },
        'counties': dict(sorted(counties.items())),
        'places': dict(sorted(places.items())),
    }
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    with open(a.out, 'w') as fh:
        json.dump(out, fh, indent=1, ensure_ascii=False)
        fh.write('\n')
    print(f'wrote {a.out}: {len(places)} places, {len(counties)} counties, years {used}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
