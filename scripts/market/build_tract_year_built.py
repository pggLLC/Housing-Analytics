#!/usr/bin/env python3
"""Build data/market/acs_tract_year_built_co.json: homes built before 1970, by Colorado census tract.

DOLA's Displacement Risk Assessment Guidance (v2, 31 July 2025, Table 1) lists the share of homes built before
1970 as one of four baseline displacement indicators (DOLA Output VI). The HNA's State check chapter reads this file
beside data/market/chas_tract_co.json (low income, renters paying 30%+) and acs_tract_metrics_co.json (renters).

Source: ACS 2024 5-year table B25034 (year structure built), every Colorado tract, through Census Reporter (the
route scripts/hna/build_place_ami_gap.py uses without a Census key). Before 1970 = B25034008 (1960-69) + B25034009
(1950-59) + B25034010 (1940-49) + B25034011 (1939 or earlier), of B25034001 (all homes). Counts are copied as
published; the margin of error for the sum is the square root of the summed squares (Census ACS handbook, ch. 8).

Usage:
  python3 scripts/market/build_tract_year_built.py            # fetch and write
  python3 scripts/market/build_tract_year_built.py --check    # fail if the committed file has a bad shape
"""
import json, math, os, sys, urllib.request
from datetime import date

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'data', 'market', 'acs_tract_year_built_co.json')
RELEASE = 'acs2024_5yr'
URL = f'https://api.censusreporter.org/1.0/data/show/{RELEASE}?table_ids=B25034&geo_ids=140|04000US08'
PRE1970 = ['B25034008', 'B25034009', 'B25034010', 'B25034011']
MIN_TRACTS = 1400


def check(doc):
    recs = doc.get('records') or []
    if len(recs) < MIN_TRACTS:
        sys.exit('only %d tracts, expected at least %d' % (len(recs), MIN_TRACTS))
    for r in recs:
        if not (isinstance(r.get('geoid'), str) and len(r['geoid']) == 11 and r['geoid'].startswith('08')):
            sys.exit('bad geoid %r' % r.get('geoid'))
        if r['total'] is not None and r['pre1970'] is not None and r['pre1970'] > r['total']:
            sys.exit('%s: pre1970 above total' % r['geoid'])


def main():
    if '--check' in sys.argv:
        with open(OUT, encoding='utf-8') as f:
            check(json.load(f))
        print('acs_tract_year_built_co.json is well formed')
        return
    req = urllib.request.Request(URL, headers={'User-Agent': 'Mozilla/5.0 (data build)'})
    with urllib.request.urlopen(req, timeout=180) as r:
        src = json.loads(r.read().decode('utf-8'))
    if src.get('release', {}).get('id') != RELEASE:
        sys.exit('Census Reporter served %r, expected %s' % (src.get('release'), RELEASE))
    recs = []
    for gid, body in sorted(src['data'].items()):
        est, err = body['B25034']['estimate'], body['B25034']['error']
        total = est.get('B25034001')
        parts = [est.get(k) for k in PRE1970]
        pre = None if any(p is None for p in parts) else int(sum(parts))
        moe = None if any(err.get(k) is None for k in PRE1970) else round(math.sqrt(sum(err[k] ** 2 for k in PRE1970)))
        recs.append({'geoid': gid.split('US')[1], 'pre1970': pre, 'pre1970_moe': moe,
                     'total': None if total is None else int(total)})
    doc = {
        'meta': {
            'source': 'US Census Bureau, ACS 2024 5-year (2020-2024), table B25034 Year Structure Built',
            'source_url': 'https://data.census.gov/table/ACSDT5Y2024.B25034',
            'fetched_via': 'Census Reporter API',
            'vintage': '2020-2024',
            'generated': date.today().isoformat(),
            'fields': {'pre1970': 'B25034008 + B25034009 + B25034010 + B25034011 (built 1969 or earlier)',
                       'pre1970_moe': 'square root of the summed squared margins of the four cells (90%)',
                       'total': 'B25034001, all housing units'},
            'used_for': "DOLA Output VI baseline indicator 'homes built before 1970' (Displacement Risk Assessment Guidance v2, Table 1)",
            'note': 'Rebuild via scripts/market/build_tract_year_built.py',
        },
        'records': recs,
    }
    check(doc)
    with open(OUT, 'w') as f:
        json.dump(doc, f, separators=(',', ':'))
        f.write('\n')
    print('wrote %s: %d tracts' % (os.path.relpath(OUT, ROOT), len(recs)))


if __name__ == '__main__':
    main()
