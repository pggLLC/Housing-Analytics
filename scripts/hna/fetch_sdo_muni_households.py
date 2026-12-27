#!/usr/bin/env python3
"""
scripts/hna/fetch_sdo_muni_households.py — the State Demography Office's
municipal households (occupied housing units), household population and
housing units for every incorporated Colorado town, for the 2026 estimate
layer (scripts/hna/build_estimate_2026.py).

Source: SDO's municipal estimates lookup
  https://gis.dola.colorado.gov/lookups/munipophousing?year=...&placefips=...&compressed=no&stats=...
Estimates are as of July 1 of each year. Occupied housing units equal
households. 2020 is SDO's estimate built on the 2020 Census count.

A town in several counties comes back as one row per county part plus a
"(Total)" row (countyfips 999); the total is kept. A zero is kept as null.

Writes data/hna/source/sdo_muni_households.json. Exits 1 without writing when
the lookup fails or returns fewer towns than geo-config lists.

Usage:
  python3 scripts/hna/fetch_sdo_muni_households.py
"""
from __future__ import annotations

import json
import os
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
GEO_CONFIG = os.path.join(ROOT, 'data', 'hna', 'geo-config.json')
OUT = os.path.join(ROOT, 'data', 'hna', 'source', 'sdo_muni_households.json')
# The public build leaves out data/hna/source/, but the place pages' forecast check (hub/hna.js, DOLA guide p. 45)
# reads each town's SDO household estimates, so the same file is also written where the site ships it.
OUT_PUBLIC = os.path.join(ROOT, 'data', 'hna', 'sdo-muni-households.json')
URL = 'https://gis.dola.colorado.gov/lookups/munipophousing'
PAGE = 'https://demography.dola.colorado.gov/assets/html/population.html'
STATS = ('occupiedhousingunits', 'householdpopulation', 'totalhousingunits')
FIRST_YEAR = 2020
BATCH = 60


def fetch(years: list[int], codes: list[int], stat: str) -> list[dict] | None:
    url = (f"{URL}?year={','.join(map(str, years))}&placefips={','.join(map(str, codes))}"
           f'&compressed=no&stats={stat}')
    req = urllib.request.Request(url, headers={'User-Agent': 'COHO-Analytics/1.0 (+municipal estimates)'})
    with urllib.request.urlopen(req, timeout=120) as r:
        body = r.read()
    if body.startswith(b'one of your'):
        return None
    return json.loads(body)


def latest_year(code: int) -> int:
    year = FIRST_YEAR + 4
    while fetch([year + 1], [code], STATS[0]):
        year += 1
    return year


def to_int(v) -> int | None:
    try:
        n = int(round(float(v)))
    except (TypeError, ValueError):
        return None
    return n or None


def main() -> int:
    with open(GEO_CONFIG) as fh:
        geo = json.load(fh)
    towns = {p['geoid']: p['label'] for p in geo['places']}
    codes = sorted(int(g[2:]) for g in towns)
    try:
        last = latest_year(20000)
        years = list(range(FIRST_YEAR, last + 1))
        by_town: dict[str, dict] = {}
        for stat in STATS:
            for i in range(0, len(codes), BATCH):
                for r in fetch(years, codes[i:i + BATCH], stat) or []:
                    g = f"08{int(r['placefips']):05d}"
                    rec = by_town.setdefault(g, {'total': {}, 'parts': {}})
                    key = (stat, r['year'])
                    v = to_int(r.get(stat))
                    if r['countyfips'] == 999:
                        rec['total'][key] = v
                    else:
                        rec['parts'].setdefault(key, []).append(v)
    except (OSError, ValueError) as err:
        print(f'SDO municipal lookup failed: {err!r}; nothing written', file=sys.stderr)
        return 1
    out = {}
    for g, rec in sorted(by_town.items()):
        row = {'name': towns.get(g)}
        for stat in STATS:
            series = {}
            for y in years:
                key = (stat, y)
                if key in rec['total']:
                    v = rec['total'][key]
                else:
                    parts = rec['parts'].get(key) or []
                    v = parts[0] if len(parts) == 1 else None
                series[str(y)] = v
            row[stat] = series
        out[g] = row
    missing = sorted(set(towns) - set(out))
    # SDO's V2025 lookup no longer serves Central City (checked 1 Dec 2026); a
    # town it drops is listed, never filled in. More than a handful missing
    # means the lookup is broken, so nothing is written.
    if len(missing) > 3:
        print(f'SDO returned {len(out)} of {len(towns)} towns; nothing written', file=sys.stderr)
        return 1
    doc = {
        'meta': {
            'source': 'Colorado State Demography Office, municipal population and housing estimates',
            'source_url': URL, 'source_page_url': PAGE,
            'measures': {
                'occupiedhousingunits': 'households (occupied housing units), July 1',
                'householdpopulation': 'population less group quarters, July 1',
                'totalhousingunits': 'all housing units, July 1',
            },
            'vintage': last, 'years': years,
            'generated_at': f'{last}-07-01T00:00:00Z',
            'generated_at_note': "the latest estimate's reference date, not the time this ran",
            'town_count': len(out),
            'not_served': {g: towns[g] for g in missing},
        },
        'towns': out,
    }
    for path in (OUT, OUT_PUBLIC):
        with open(path, 'w') as fh:
            json.dump(doc, fh, indent=1, ensure_ascii=False)
            fh.write('\n')
    print(f'{len(out)} towns, {years[0]}-{years[-1]}; wrote {os.path.relpath(OUT, ROOT)} and {os.path.relpath(OUT_PUBLIC, ROOT)}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
