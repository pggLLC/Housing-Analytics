#!/usr/bin/env python3
"""Build data/hna/recent-mover-tenure.json: of the households that moved into
their home recently, the share that own it, by income band, for each Colorado
county.

Why (paul 25 Dec 2026, "Do both"): the 10-year count splits new households
into renters and owners. Today's split counts long-time owners who bought at
older prices; DOLA's guide leaves the split to the analyst ("There is no firm
formula or definitive data for determining how projected units should be
allocated by tenure; assumptions are required", Housing Needs Assessment
Guide for Colorado Communities, December 2024, p. 46). How households who
moved in within two years rent or own at each income is a measured stand-in
for how new households will.

Source: Census ACS 2020-2024 5-year Public Use Microdata Sample, Colorado
housing records (csv_hco.zip), and the 2020 Census tract to 2020 PUMA
relationship file. Both are downloaded on each run; neither is kept.

Method, one county at a time:
  - PUMAs: every PUMA with at least half of its tracts in the county. Where
    none qualifies (a county inside a larger PUMA), the PUMA holding most of
    the county's tracts. A rural PUMA can cover several counties, so those
    counties share one set of rates; the file names the PUMAs used.
  - Households only (TYPEHUGQ 1), weighted by WGTP. Income is HINCP brought
    to 2024 dollars with ADJINC.
  - Area median income: the weighted median family income (FINCP of family
    households, HHT 1-3) of the same PUMAs, in 2024 dollars, as HUD's median
    family income is a family median. HUD's household-size factors (1 person
    70% ... 8 people 132%) set each household's limit, as CHAS does.
  - Bands as HUD CHAS draws them: at or below 30%, 31-50%, 51-80%, 81-100%,
    over 100% of area median income.
  - Movers: MV 1-2 (moved in within 23 months) and, as a wider reading,
    MV 1-3 (within about 4 years). All households are kept for comparison.
  - Rate used: the two-year movers' owner share where the band has at least
    MIN_RECORDS sample records; otherwise the four-year movers'; otherwise
    Colorado's two-year rate. Each band names which it used.

Limits, also written into the file: movers lean toward renters, because
renters move more often than owners, so these rates read as an upper bound on
the renter share of new households; and they are county-area rates, not a
town's own.

Usage:
  python3 scripts/hna/build_recent_mover_tenure.py           # rewrite the file
  python3 scripts/hna/build_recent_mover_tenure.py --check   # fail if the file differs
"""
import argparse
import csv
import io
import json
import os
import sys
import urllib.request
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'data', 'hna', 'recent-mover-tenure.json')
PUMS_URL = 'https://www2.census.gov/programs-surveys/acs/data/pums/2024/5-Year/csv_hco.zip'
REL_URL = 'https://www2.census.gov/geo/docs/maps-data/data/rel2020/2020_Census_Tract_to_2020_PUMA.txt'
STATE = '08'
MIN_RECORDS = 30
SIZE_FACTOR = {1: 0.70, 2: 0.80, 3: 0.90, 4: 1.00, 5: 1.08, 6: 1.16, 7: 1.24, 8: 1.32}


def size_factor(n):
    """HUD income-limit size factor; past eight people add 8 points a person (FY26 methodology, p. 6)."""
    return SIZE_FACTOR[n] if n <= 8 else 1.32 + 0.08 * (n - 8)
BANDS = ['lte30', '31to50', '51to80', '81to100', '100plus']
GUIDE = 'https://drive.google.com/file/d/1Q9-tcf1Yey6GGzvbwMROtrNYLjVG9-QY/view'


def band(ratio):
    if ratio <= 0.30:
        return 'lte30'
    if ratio <= 0.50:
        return '31to50'
    if ratio <= 0.80:
        return '51to80'
    if ratio <= 1.00:
        return '81to100'
    return '100plus'


def fetch(url, cache):
    if cache and os.path.exists(cache):
        with open(cache, 'rb') as f:
            return f.read()
    with urllib.request.urlopen(url, timeout=300) as r:
        data = r.read()
    if cache:
        with open(cache, 'wb') as f:
            f.write(data)
    return data


def county_pumas(rel_text):
    """{county_fips5: [puma, ...]} by the rule in the module docstring."""
    tracts = {}   # (county, puma) -> tracts
    puma_total = {}
    for line in rel_text.splitlines()[1:]:
        p = line.strip().split(',')
        if len(p) < 4 or p[0] != STATE:
            continue
        county, puma = STATE + p[1], p[3]
        tracts[(county, puma)] = tracts.get((county, puma), 0) + 1
        puma_total[puma] = puma_total.get(puma, 0) + 1
    out = {}
    for county in sorted({c for c, _ in tracts}):
        mine = {pu: n for (c, pu), n in tracts.items() if c == county}
        keep = sorted(pu for pu, n in mine.items() if n * 2 >= puma_total[pu])
        if not keep:
            keep = [max(sorted(mine), key=lambda pu: mine[pu])]
        out[county] = keep
    return out


def wmedian(pairs):
    pairs = sorted(pairs)
    total = sum(w for _, w in pairs)
    if total <= 0:
        return None
    run = 0
    for v, w in pairs:
        run += w
        if run * 2 >= total:
            return v
    return pairs[-1][0]


def read_households(zip_bytes):
    """[(puma, owner, mv, income_2024, persons, weight, family_income_2024 or None)]."""
    rows = []
    with zipfile.ZipFile(io.BytesIO(zip_bytes)) as z:
        name = [n for n in z.namelist() if n.lower().endswith('.csv')][0]
        with z.open(name) as f:
            for r in csv.DictReader(io.TextIOWrapper(f, encoding='utf-8')):
                if r['TYPEHUGQ'] != '1' or r['TEN'] in ('', '0') or r['NP'] in ('', '0'):
                    continue
                adj = int(r['ADJINC']) / 1e6
                inc = float(r['HINCP'] or 0) * adj
                fam = float(r['FINCP']) * adj if r['HHT'] in ('1', '2', '3') and r['FINCP'] not in ('', None) else None
                rows.append((r['PUMA'], r['TEN'] in ('1', '2'), int(r['MV'] or 0), inc, int(r['NP']), int(r['WGTP']), fam))
    return rows


def rates(rows, mfi):
    """Owner share by band for three groups, with sample records and weighted households."""
    acc = {g: {b: [0, 0, 0] for b in BANDS} for g in ('movers_2y', 'movers_4y', 'all')}
    for _, owner, mv, inc, np_, w, _ in rows:
        b = band(inc / (mfi * size_factor(np_)))
        groups = ['all'] + (['movers_4y'] if mv in (1, 2, 3) else []) + (['movers_2y'] if mv in (1, 2) else [])
        for g in groups:
            a = acc[g][b]
            a[0] += w if owner else 0
            a[1] += w
            a[2] += 1
    out = {}
    for g, bs in acc.items():
        out[g] = {b: {'owner_share': round(o / t, 4) if t else None, 'households': t, 'records': n} for b, (o, t, n) in bs.items()}
    return out


def build(cache_dir=None):
    rel = fetch(REL_URL, cache_dir and os.path.join(cache_dir, 'rel2020.txt')).decode('utf-8-sig')
    zb = fetch(PUMS_URL, cache_dir and os.path.join(cache_dir, 'csv_hco.zip'))
    hh = read_households(zb)
    by_puma = {}
    for r in hh:
        by_puma.setdefault(r[0], []).append(r)
    cp = county_pumas(rel)

    def area(pumas):
        rows = [r for pu in pumas for r in by_puma.get(pu, [])]
        mfi = wmedian([(r[6], r[5]) for r in rows if r[6] is not None])
        return rows, mfi

    st_rows, st_mfi = area(sorted(by_puma))
    state = rates(st_rows, st_mfi)
    counties = {}
    for county, pumas in cp.items():
        rows, mfi = area(pumas)
        if not rows or not mfi:
            continue
        rs = rates(rows, mfi)
        used = {}
        for b in BANDS:
            two, four = rs['movers_2y'][b], rs['movers_4y'][b]
            if two['records'] >= MIN_RECORDS and two['owner_share'] is not None:
                used[b] = {'owner_share': two['owner_share'], 'basis': 'movers_2y'}
            elif four['records'] >= MIN_RECORDS and four['owner_share'] is not None:
                used[b] = {'owner_share': four['owner_share'], 'basis': 'movers_4y'}
            else:
                used[b] = {'owner_share': state['movers_2y'][b]['owner_share'], 'basis': 'colorado_movers_2y'}
        counties[county] = {'pumas': pumas, 'median_family_income_2024': round(mfi), 'owner_share_used': used, 'groups': rs}
    return {
        'meta': {
            'about': 'Of households that moved into their home recently, the share that own it, by income band (share of area median income), for each Colorado county. Used to split new households into renters and owners.',
            'source': 'U.S. Census Bureau, American Community Survey 2020-2024 5-year Public Use Microdata Sample, Colorado housing records; 2020 Census tract to 2020 PUMA relationship file',
            'source_url': PUMS_URL,
            'relationship_url': REL_URL,
            'vintage': '2020-2024',
            'method': 'Households (TYPEHUGQ 1) weighted by WGTP; HINCP and FINCP in 2024 dollars (ADJINC). Area median income = weighted median family income of the same PUMAs; HUD household-size factors 70%-132%. Bands as HUD CHAS: <=30, 31-50, 51-80, 81-100, >100% of area median income. movers_2y = MV 1-2 (moved in within 23 months); movers_4y = MV 1-3. A county uses every PUMA with at least half its tracts in the county, else the PUMA holding most of its tracts.',
            'rule': 'owner_share_used: the two-year movers\' share where the band has at least %d sample records, else the four-year movers\', else Colorado\'s two-year rate; basis names which.' % MIN_RECORDS,
            'limits': 'Movers lean toward renters, because renters move more often than owners, so these shares read as an upper bound on the renter share of new households. Rates are for the county\'s PUMA area, not a town\'s own; a rural PUMA covers several counties.',
            'why': 'DOLA leaves the tenure split to the analyst: "There is no firm formula or definitive data for determining how projected units should be allocated by tenure; assumptions are required" (Housing Needs Assessment Guide for Colorado Communities, December 2024, p. 46).',
            'guide_url': GUIDE,
            'built_by': 'scripts/hna/build_recent_mover_tenure.py',
        },
        'colorado': {'median_family_income_2024': round(st_mfi), 'groups': state},
        'counties': counties,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--check', action='store_true')
    ap.add_argument('--cache', help='folder to keep the downloads in between runs')
    a = ap.parse_args()
    if a.cache:
        os.makedirs(a.cache, exist_ok=True)
    data = build(a.cache)
    text = json.dumps(data, indent=1, sort_keys=True) + '\n'
    if a.check:
        with open(OUT, encoding='utf-8') as f:
            if f.read() != text:
                print('recent-mover-tenure.json is out of date', file=sys.stderr)
                sys.exit(1)
        print('recent-mover-tenure.json: up to date')
        return
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write(text)
    print('wrote %s: %d counties' % (os.path.relpath(OUT, ROOT), len(data['counties'])))


if __name__ == '__main__':
    main()
