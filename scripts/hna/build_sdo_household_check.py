#!/usr/bin/env python3
"""SDO's own county counts behind two checks on COHO's 10-year count.

Writes data/hna/sdo-household-check.json (paul 18 Dec 2026, "Build all five").
Both inputs are the SDO files the HNA build already caches in data/hna/source/:

1. Where the forecast starts. SDO's county household file (household-county.csv)
   marks each year Estimate or Projection. In some counties the first forecast
   year jumps away from the last estimate (Las Animas: 6,383 counted in 2025,
   6,654 forecast for 2026, then 6,107 by 2036). Pages show the last estimate,
   the first forecast year and the end year side by side, so a falling forecast
   reads as one path, not as a measurement.

2. Where new homes went. SDO's county profiles (profiles-county.csv) give total
   housing units and households each year. Households added / homes added over
   the last ten profile years is the share of new homes that went to people who
   live in the county; the rest became vacant homes, most of them second and
   seasonal homes in resort counties (Pitkin: 897 homes, 69 households, 8%).
   COHO's carry of today's shortage counts each new permit only at this share.
   Both counts come from one profile vintage, so they describe the same homes.

Usage: python3 scripts/hna/build_sdo_household_check.py
"""
from __future__ import annotations

import csv
import io
import json
import os
import re
import sys
from datetime import datetime, timezone

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = os.path.join(ROOT, 'data', 'hna', 'source')
OUT = os.path.join(ROOT, 'data', 'hna', 'sdo-household-check.json')
HOUSEHOLDS_CSV = os.path.join(SRC, 'dola_household_county.csv')
PROFILES_CSV = os.path.join(SRC, 'dola_profiles_county.csv')
SOURCES_JSON = os.path.join(SRC, 'sdo_sources.json')
GEO_CONFIG = os.path.join(ROOT, 'data', 'hna', 'geo-config.json')
SHARE_YEARS = 10
LAST_YEAR = 2044


def _rows(path: str) -> tuple[str, list[dict]]:
    with open(path, encoding='utf-8') as f:
        text = f.read()
    lines = text.splitlines()
    head = '\n'.join(lines[:3])
    m = re.search(r'Vintage\s+\d{4}[^,\n]*', head)
    start = next(i for i, l in enumerate(lines) if l.startswith('id,'))
    return (m.group(0).strip() if m else ''), list(csv.DictReader(io.StringIO('\n'.join(lines[start:]))))


def _num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def build() -> dict:
    hh_vintage, hh_rows = _rows(HOUSEHOLDS_CSV)
    pr_vintage, pr_rows = _rows(PROFILES_CSV)
    with open(GEO_CONFIG, encoding='utf-8') as f:
        names = {c['geoid']: c.get('name') or c.get('label') for c in json.load(f).get('counties', [])}
    sources = {}
    if os.path.exists(SOURCES_JSON):
        with open(SOURCES_JSON, encoding='utf-8') as f:
            sources = json.load(f)

    hh: dict[str, dict[int, tuple[float, str]]] = {}
    for r in hh_rows:
        if _num(r.get('household_type_id')) != 0 or _num(r.get('age_group_id')) != 0:
            continue
        area, year, total = _num(r.get('area_code')), _num(r.get('year')), _num(r.get('total_households'))
        if area is None or area <= 0 or year is None or total is None:
            continue
        g = '08' + str(int(area)).zfill(3)
        hh.setdefault(g, {})[int(year)] = (total, str(r.get('datatype', '')).strip().lower())

    prof: dict[str, dict[int, dict]] = {}
    for r in pr_rows:
        cf, year = _num(r.get('countyfips')), _num(r.get('year'))
        if cf is None or cf <= 0 or year is None:
            continue
        prof.setdefault('08' + str(int(cf)).zfill(3), {})[int(year)] = {
            'units': _num(r.get('totalhousingunits')), 'households': _num(r.get('households'))}
    last_profile = max(y for d in prof.values() for y in d)
    first_profile = last_profile - SHARE_YEARS

    counties = {}
    for g in sorted(set(hh) | set(prof)):
        if g not in names:
            continue
        series = hh.get(g, {})
        est_years = [y for y, (_, t) in series.items() if t == 'estimate']
        last_est = max(est_years) if est_years else None
        rec = {'name': names[g]}
        if series:
            yrs = [y for y in sorted(series) if 2014 <= y <= LAST_YEAR]
            rec['households'] = {'years': yrs, 'values': [round(series[y][0]) for y in yrs], 'last_estimate_year': last_est}
        a, b = prof.get(g, {}).get(first_profile), prof.get(g, {}).get(last_profile)
        if a and b and None not in (a['units'], b['units'], a['households'], b['households']):
            du, dh = b['units'] - a['units'], b['households'] - a['households']
            # No homes added: nothing to share out, so null (the carry then counts permits in full).
            share = None if du <= 0 else max(0.0, min(1.0, dh / du))
            rec['new_homes'] = {'from': first_profile, 'to': last_profile, 'units_added': round(du),
                                'households_added': round(dh), 'resident_share': None if share is None else round(share, 4)}
        counties[g] = rec

    return {
        'meta': {
            'generated_at': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
            'what': ("SDO's own county household counts and forecast, with the year its forecast starts, and the "
                     "share of homes added over the last ten profile years that went to resident households."),
            'households_source': 'Colorado State Demography Office, County Household Estimates and Forecasts, ' + hh_vintage,
            'households_url': (sources.get('households') or {}).get('url') or 'https://storage.googleapis.com/co-publicdata/household-county.csv',
            'profiles_source': 'Colorado State Demography Office, county profiles (total housing units, households), ' + pr_vintage,
            'profiles_url': 'https://storage.googleapis.com/co-publicdata/profiles-county.csv',
            'method': ('households.values: all households, all ages (household_type_id 0, age_group_id 0); years up to '
                       'last_estimate_year are SDO estimates, later years its forecast. new_homes.resident_share = '
                       '(households in `to` - households in `from`) / (housing units in `to` - housing units in `from`) '
                       'from one profile vintage, held between 0 and 1; null when no homes were added. The rest of the '
                       'added homes became vacant homes (second and seasonal homes, homes for rent or sale, and others).'),
        },
        'counties': counties,
    }


def main() -> int:
    out = build()
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, separators=(',', ':'))
        f.write('\n')
    c = out['counties']
    print(f"wrote {OUT}: {len(c)} counties")
    for g in ('08097', '08071', '08117'):
        if g in c:
            print(' ', g, c[g]['name'], c[g].get('new_homes'), 'last estimate', c[g].get('households', {}).get('last_estimate_year'))
    return 0


if __name__ == '__main__':
    sys.exit(main())
