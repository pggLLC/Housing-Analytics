#!/usr/bin/env python3
"""
scripts/hna/fetch_census2020_tenure.py — renter- and owner-occupied households
from the 2020 Census full count (DHC table H4) for every Colorado place and
county, for the 2026 estimate layer.

The 2020 Census counted every household, so these shares have no sampling
margin (the Census Bureau's disclosure noise is small at the household level).
SDO's estimates and Esri's both start from this count.

Source: https://data.census.gov/table/DECENNIALDHC2020.H4 via the
data.census.gov access API (no key needed).

Writes data/hna/source/census2020_tenure.json. Exits 1 without writing when
the API fails or returns too few places or counties.
"""
from __future__ import annotations

import json
import os
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(ROOT, 'data', 'hna', 'source', 'census2020_tenure.json')
API = 'https://data.census.gov/api/access/data/table?id=DECENNIALDHC2020.H4&g=040XX00US08${level}'
TABLE_URL = 'https://data.census.gov/table/DECENNIALDHC2020.H4'


def fetch(level: str) -> dict[str, dict]:
    req = urllib.request.Request(API.format(level=level), headers={'User-Agent': 'COHO-Analytics/1.0 (+census tenure)'})
    with urllib.request.urlopen(req, timeout=180) as r:
        rows = json.load(r)['response']['data']
    head = rows[0]
    ix = {k: head.index(k) for k in ('GEO_ID', 'NAME', 'H4_001N', 'H4_002N', 'H4_003N', 'H4_004N')}
    out = {}
    for r in rows[1:]:
        geoid = r[ix['GEO_ID']].split('US', 1)[1]
        occupied = int(r[ix['H4_001N']])
        renter = int(r[ix['H4_004N']])
        out[geoid] = {'name': r[ix['NAME']].replace(', Colorado', ''), 'occupied': occupied,
                      'renter': renter, 'owner': occupied - renter}
    return out


def main() -> int:
    try:
        places = fetch('1600000')
        counties = fetch('0500000')
    except (OSError, ValueError, KeyError) as err:
        print(f'Census DHC H4 fetch failed: {err!r}; nothing written', file=sys.stderr)
        return 1
    if len(places) < 450 or len(counties) != 64:
        print(f'Census DHC H4 returned {len(places)} places, {len(counties)} counties; nothing written', file=sys.stderr)
        return 1
    doc = {
        'meta': {
            'source': 'U.S. Census Bureau, 2020 Census Demographic and Housing Characteristics (DHC), table H4 (tenure)',
            'source_url': TABLE_URL,
            'reference_date': '2020-04-01',
            'fields': 'occupied = H4_001N; renter = H4_004N (renter occupied); owner = occupied - renter',
            'place_count': len(places), 'county_count': len(counties),
        },
        'places': dict(sorted(places.items())),
        'counties': dict(sorted(counties.items())),
    }
    with open(OUT, 'w', encoding='utf-8') as fh:
        json.dump(doc, fh, indent=1, ensure_ascii=False)
        fh.write('\n')
    print(f'{len(places)} places, {len(counties)} counties; wrote {os.path.relpath(OUT, ROOT)}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
