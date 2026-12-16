#!/usr/bin/env python3
"""Publish an estimate of tenant-paid utilities per county from the official 2020–24 ACS.

Gross rent is contract rent plus the utilities and fuels the renter pays. The
Census publishes both as aggregates over the same renters (renter-occupied
units paying cash rent), so the mean tenant-paid utilities is

    (aggregate gross rent B25065 - aggregate contract rent B25060) / units paying cash rent (B25063_002)

for each county and the state. All sizes together: the Census publishes no
contract rent by bedrooms. A rent quoted without utilities (CHFA's apartment
survey) plus this is an estimate of its gross rent, the basis of CHFA's
maximum rents (COHO methods review, item 4). It is a stand-in for a utility
allowance, not a PHA or CHFA allowance schedule.
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SUMMARY_DIR = 'https://www2.census.gov/programs-surveys/acs/summary_file/2024/table-based-SF/data/5YRData/'


def table_url(t):
    return SUMMARY_DIR + 'acsdt5y2024-' + t + '.dat'
TABLES = {'b25065': 'B25065_E001', 'b25060': 'B25060_E001', 'b25063': 'B25063_E002'}
OUT = ROOT / 'data/market/acs_tenant_utilities_co.json'


def read_table(stream, column, wanted):
    out = {}
    for row in csv.DictReader(stream, delimiter='|'):
        if row['GEO_ID'] in wanted:
            v = (row.get(column) or '').strip()
            out[row['GEO_ID']] = int(v) if v.isdigit() else None
    return out


def build(streams, config):
    wanted = {'0400000US08': ('state', '08', 'Colorado')}
    for g in config['counties']:
        wanted['0500000US' + g['geoid']] = ('counties', g['geoid'], g['label'])
    cols = {t: read_table(streams[t], TABLES[t], wanted) for t in TABLES}
    result = {
        'meta': {
            'source': 'Census ACS 2020–2024 5-year: B25065 aggregate gross rent, B25060 aggregate contract rent, B25063 renter units paying cash rent',
            'source_urls': [table_url(t) for t in TABLES],
            'vintage': '2020–2024',
            'acs_year': 2024,
            'formula': '(B25065_001E - B25060_001E) / B25063_002E, dollars a month',
            'meaning': 'Mean utilities and fuels paid by renters paying cash rent, all sizes. An estimate to add to a rent quoted without utilities; not a PHA or CHFA utility allowance.',
            'generator': 'scripts/market/build_acs_tenant_utilities.py',
        },
        'state': None, 'counties': {},
    }
    for gid, (kind, geoid, name) in wanted.items():
        gross, contract, units = cols['b25065'].get(gid), cols['b25060'].get(gid), cols['b25063'].get(gid)
        ok = gross is not None and contract is not None and units and gross >= contract
        rec = {'name': name, 'tenant_utilities_monthly': round((gross - contract) / units) if ok else None,
               'aggregate_gross_rent': gross, 'aggregate_contract_rent': contract, 'units_cash_rent': units,
               'unavailable_reason': None if ok else 'tenant_utilities_unavailable'}
        if kind == 'state':
            result['state'] = rec
        else:
            result['counties'][geoid] = rec
    if len(result['counties']) != 64 or not result['state'] or result['state']['tenant_utilities_monthly'] is None:
        raise ValueError('Missing Colorado geographies in the official ACS summary files')
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source-dir', type=Path, help='a folder holding acsdt5y2024-b25065.dat, -b25060.dat and -b25063.dat')
    args = parser.parse_args()
    config = json.loads((ROOT / 'data/hna/geo-config.json').read_text())
    streams = {}
    for t in TABLES:
        raw = ((args.source_dir / f'acsdt5y2024-{t}.dat').read_bytes() if args.source_dir
               else urllib.request.urlopen(table_url(t), timeout=180).read())
        streams[t] = io.StringIO(raw.decode('utf-8-sig'))
    result = build(streams, config)
    OUT.write_text(json.dumps(result, indent=1) + '\n')
    print(f"Wrote {OUT}: Colorado ${result['state']['tenant_utilities_monthly']}/month, {len(result['counties'])} counties")


if __name__ == '__main__':
    main()
