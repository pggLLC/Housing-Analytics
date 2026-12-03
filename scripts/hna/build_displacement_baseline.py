#!/usr/bin/env python3
"""Build data/market/displacement-baseline-tracts.json: DOLA's four baseline displacement indicators for every
Colorado census tract, with the Colorado rate for each (DOLA Output VI, the State check chapter).

DOLA, Displacement Risk Assessment Guidance v2 (31 July 2025), Table 1, baseline indicators:
  low     low-income households, 80% AMI or less  HUD CHAS 2018-2022 (data/market/chas_tract_co.json):
          renter + owner households in the 30%-or-less, 31-50% and 51-80% tiers, of all renter + owner households
  rent    renter households                        ACS 2020-2024 B25003 (data/market/acs_tract_metrics_co.json)
  rburd   renters paying 30%+ of income            HUD CHAS 2018-2022: renter_cb30_count of total_renter_hh
          (cost burden as DOLA's Table 2 defines it)
  pre1970 homes built before 1970                  ACS 2020-2024 B25034 (data/market/acs_tract_year_built_co.json)

Each tract value is [count, universe] as the source publishes it; nothing is split or re-weighted. The Colorado
rate is the sum of counts over the sum of universes across all tracts. Same reading as the member site's
displacement page, so the two agree.

Usage: python3 scripts/hna/build_displacement_baseline.py [--check]
"""
import json, os, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'data', 'market', 'displacement-baseline-tracts.json')
SRC = {
    'chas': 'data/market/chas_tract_co.json',
    'acs': 'data/market/acs_tract_metrics_co.json',
    'built': 'data/market/acs_tract_year_built_co.json',
}
LOW = ['lte30', '31to50', '51to80']
KEYS = ['low', 'rent', 'rburd', 'pre1970']


def load(p):
    with open(os.path.join(ROOT, p), encoding='utf-8') as f:
        return json.load(f)


def build():
    chas = {r['tract_geoid']: r for r in load(SRC['chas'])['records']}
    acs_doc = load(SRC['acs'])
    acs = {r['geoid']: r for r in (acs_doc.get('tracts') or acs_doc.get('records'))}
    built_doc = load(SRC['built'])
    built = {r['geoid']: r for r in built_doc['records']}
    chas_doc = load(SRC['chas'])
    vintages = {k: (d.get('meta') or {}).get('vintage') for k, d in (('chas', chas_doc), ('acs', acs_doc), ('built', built_doc))}
    tracts = {}
    for g in sorted(set(chas) | set(acs) | set(built)):
        t = {}
        c = chas.get(g)
        if c:
            s = c.get('summary') or {}
            u = (s.get('total_renter_hh') or 0) + (s.get('total_owner_hh') or 0)
            n = sum(((c.get(side) or {}).get(k) or {}).get('total') or 0 for side in ('renter_hh_by_ami', 'owner_hh_by_ami') for k in LOW)
            t['low'] = [n, u] if u else None
            t['rburd'] = [s.get('renter_cb30_count'), s.get('total_renter_hh')] if s.get('total_renter_hh') else None
        a = acs.get(g)
        t['rent'] = [a['renter_hh'], a['total_hh']] if a and a.get('total_hh') and a.get('renter_hh') is not None else None
        b = built.get(g)
        t['pre1970'] = [b['pre1970'], b['total']] if b and b.get('total') and b.get('pre1970') is not None else None
        tracts[g] = [t.get(k) for k in KEYS]
    state = {}
    for i, k in enumerate(KEYS):
        n = sum(v[i][0] for v in tracts.values() if v[i])
        u = sum(v[i][1] for v in tracts.values() if v[i])
        state[k] = round(n / u, 4) if u else None
    return {
        'meta': {
            'title': "DOLA's four baseline displacement indicators by census tract (Output VI)",
            'method': 'DOLA, Displacement Risk Assessment Guidance v2, 31 July 2025, Table 1',
            'method_url': 'https://dlg.colorado.gov/housing-plans',
            'order': KEYS,
            'labels': {'low': 'Low-income households (80% AMI or less)', 'rent': 'Renter households',
                       'rburd': 'Renters paying 30%+ of income', 'pre1970': 'Homes built before 1970'},
            'sources': {
                'low': 'HUD CHAS 2018-2022, tract (' + SRC['chas'] + ')',
                'rent': 'ACS 2020-2024 B25003, tract (' + SRC['acs'] + ')',
                'rburd': 'HUD CHAS 2018-2022, tract (' + SRC['chas'] + ')',
                'pre1970': 'ACS 2020-2024 B25034, tract (' + SRC['built'] + ')',
            },
            'value': '[count, universe] as published; null where the source has none',
            # CI compares these with the sources' own vintages, so a refresh that brings a new ACS or CHAS year fails
            # until this file is rebuilt (a figure change, for paul's OK). The source-refresh workflows don't run this
            # builder (the CI freeze, Dec 2026), so CI checks the vintage, not every count; --check compares every count.
            'vintages': vintages,
            'note': 'Rebuild via scripts/hna/build_displacement_baseline.py after any of the three source files changes.',
        },
        'state': state,
        'tracts': tracts,
    }


def main():
    doc = build()
    if '--check' in sys.argv:
        with open(OUT, encoding='utf-8') as f:
            if json.load(f) != json.loads(json.dumps(doc)):
                sys.exit('data/market/displacement-baseline-tracts.json is out of date: run python3 scripts/hna/build_displacement_baseline.py')
        print('displacement-baseline-tracts.json is current')
        return
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(doc, f, separators=(',', ':'))
        f.write('\n')
    print('wrote %s: %d tracts; Colorado %s' % (os.path.relpath(OUT, ROOT), len(doc['tracts']), doc['state']))


if __name__ == '__main__':
    main()
