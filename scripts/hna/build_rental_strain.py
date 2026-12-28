#!/usr/bin/env python3
"""Build data/hna/rental-strain.json: for each Colorado county and each town
with 2,000+ households, how many rentals got built since 2010 and the signs
that renters wanted more than that. The file also gives each municipality's
share of its county's household growth for 2010-2024.

Why (paul 26 Dec 2026, "do the plan", steps 2 and 6; backtest doc sections 8,
9 and 11): the 10-year count splits growth by today's renter share. Where few
rentals got built, today's share is a floor: renters who couldn't find a home
never became households there. The backtest found the renter share of new
homes tracks the renter share of household growth (correlation +0.67 across 77
towns, ACS 2006-10 to 2020-24). Towns that built few rentals saw rents outrun
renter incomes and vacancy and crowding worsen.

Strain rule, per town (universe: 2,000+ households in ACS 2006-2010):
  - Low rental building: renter-occupied homes built since 2010 per 2010
    renter household is at most half the county's.
  - Signs, any of:
      rents outran renter incomes by 10+ points (median gross rent vs median
      renter household income, ACS 2010-2014 to 2020-2024);
      rental vacancy under 3% (ACS 2020-2024);
      renter crowding (over one person per room) up 1+ point (2010-14 to 2020-24).
  - Flagged when building is low and either two signs show, or crowding alone
    rose 2+ points. The crowding-alone test catches places such as Estes Park,
    where crowding rose 2.8 points while rents lagged renter incomes.
  - Reference share for a flagged town: its county's renter share of homes
    built since 2010. Where the county itself built almost no rentals (its
    share under 15%), the share for Colorado outside the ten Front Range metro
    counties is used instead (24% in ACS 2020-2024; the metro counties' 44%
    would overstate a rural town). This catches places such as Fort Morgan,
    where Morgan County's new homes were 12% rentals.
The page counts a flagged town's growth at the higher of today's renter share
and the reference share. The rule never lowers a town's rentals.

Town split (step 6): a municipality's 2020 Census household share of its
county, and its share of county household growth from the 2010 Census to the
State Demography Office's July 2024 estimates. The page shows a blend of the
two beside the count; the count keeps the household share. The growth share
is left out where the county gained fewer than 100 households or under 3%,
since a share of almost no growth swings wildly.

Sources, fetched from data.census.gov on each run (no key needed):
  ACS 5-year 2006-2010 B25003; 2010-2014 and 2020-2024 B25003, B25004, B25014,
  B25064, B25119; 2020-2024 B25036 (year built by tenure); Census 2010 SF1 H4;
  Census 2020 DHC H4. Also data/hna/source/sdo_muni_households.json and
  data/hna/source/dola_household_county.csv (SDO Vintage 2025, already in the repo).

Usage:
  python3 scripts/hna/build_rental_strain.py [--cache DIR]   # rewrite the file
  python3 scripts/hna/build_rental_strain.py --check          # fail if it differs
"""
import argparse
import csv
import json
import os
import sys
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'data', 'hna', 'rental-strain.json')
SDO_MUNI = os.path.join(ROOT, 'data', 'hna', 'source', 'sdo_muni_households.json')
CROSS = os.path.join(ROOT, 'data', 'hna', 'cross-county-places.json')
# V2025, the same vintage as the municipal file (Codex P2 on #3491: the V2024 profiles mixed revisions).
SDO_COUNTY = os.path.join(ROOT, 'data', 'hna', 'source', 'dola_household_county.csv')
API = 'https://data.census.gov/api/access/data/table?id={tid}&g={geo}'
GEO = {'county': '040XX00US08$0500000', 'place': '040XX00US08$1600000', 'state': '0400000US08'}
MIN_HH = 2000
LOW_BUILD = 0.5
RENT_GAP = 0.10
VACANCY = 0.03
CROWD_UP = 0.01
CROWD_ALONE = 0.02
COUNTY_FLOOR = 0.15
# Front Range metro counties: Adams, Arapahoe, Boulder, Broomfield, Denver,
# Douglas, El Paso, Jefferson, Larimer, Weld.
METRO = {'08001', '08005', '08013', '08014', '08031', '08035', '08041', '08059', '08069', '08123'}
MIN_COUNTY_GROWTH = 100
MIN_COUNTY_GROWTH_RATE = 0.03


def fetch(tid, geo, cache):
    path = cache and os.path.join(cache, f'{tid}.{geo}.json')
    if path and os.path.exists(path):
        with open(path) as f:
            return json.load(f)
    last = None
    for i in range(4):
        try:
            req = urllib.request.Request(API.format(tid=tid, geo=GEO[geo]), headers={'User-Agent': 'Mozilla/5.0 (housing-analytics build)'})
            with urllib.request.urlopen(req, timeout=180) as r:
                d = json.load(r)
            if 'response' not in d:
                raise RuntimeError(f'{tid} {geo}: no data in answer')
            if path:
                with open(path, 'w') as f:
                    json.dump(d, f)
            return d
        except Exception as e:  # network hiccups: retry, then fail loudly
            last = e
            time.sleep(3 * (i + 1))
    raise SystemExit(f'fetch failed for {tid} {geo}: {last}')


def table(tid, geo, cache):
    rows = fetch(tid, geo, cache)['response']['data']
    head = rows[0]
    out = {}
    for r in rows[1:]:
        rec = dict(zip(head, r))
        out[rec['GEO_ID'].split('US')[1]] = rec
    return out


def num(rec, key):
    # Census marks a withheld estimate with a negative sentinel (-666666666, -222222222 and kin).
    # Every figure read here is a count, a rent or an income, so any negative value is withheld, not measured.
    try:
        v = float(rec[key])
    except (KeyError, TypeError, ValueError):
        return None
    return v if v >= 0 else None


def rnd(x, d=4):
    return None if x is None else round(x, d)


# These places got new codes in November 2010 (Census Bureau boundary change log, Colorado p. 7; the same
# CODE_2010 as scripts/hna/build_place_hamilton_perry.py). ACS 2006-2010 and Census 2010 carry the old code;
# ACS 2010-2014 already carries the new one (Codex P2s on #3491).
CODE_2010 = {
    '0812387': '0812390',  # Castle Pines city <- Castle Pines North city
    '0812393': '0812387',  # Castle Pines Village CDP <- Castle Pines CDP
    '0858785': '0858758',  # Phippsburg CDP
    '0882900': '0882905',  # Watkins CDP
}


def old(g):
    return CODE_2010.get(g, g)


def total(rec, keys):
    # A sum of Census cells is withheld when any cell is (Codex P2 on #3491): never a partial sum.
    vals = [num(rec, k) for k in keys] if rec else [None]
    return None if None in vals else sum(vals)


def measures(geo, cache):
    t = {}
    for y, tabs in ((2010, ('B25003',)), (2014, ('B25003', 'B25004', 'B25014', 'B25064', 'B25119')),
                    (2024, ('B25003', 'B25004', 'B25014', 'B25064', 'B25119', 'B25036'))):
        for tb in tabs:
            t[(y, tb)] = table(f'ACSDT5Y{y}.{tb}', geo, cache)

    def vac(y, g):
        g = old(g) if y == 2010 else g
        v, h = t[(y, 'B25004')].get(g), t[(y, 'B25003')].get(g)
        if not v or not h:
            return None
        fr, rn, rr = num(v, 'B25004_002E'), num(v, 'B25004_003E'), num(h, 'B25003_003E')
        return fr / (fr + rn + rr) if None not in (fr, rn, rr) and fr + rn + rr else None

    def crowd(y, g):
        c = t[(y, 'B25014')].get(old(g) if y == 2010 else g)
        if not c:
            return None
        tot = num(c, 'B25014_008E')
        over = total(c, ('B25014_011E', 'B25014_012E', 'B25014_013E'))
        return over / tot if tot and over is not None else None

    out = {}
    for g, h24 in t[(2024, 'B25003')].items():
        h10 = t[(2010, 'B25003')].get(old(g))
        if not h10:
            continue
        o10, r10 = num(h10, 'B25003_002E'), num(h10, 'B25003_003E')
        if None in (o10, r10):
            continue
        b = t[(2024, 'B25036')].get(g, {})
        new_r = total(b, ('B25036_014E', 'B25036_015E'))
        new_o = total(b, ('B25036_003E', 'B25036_004E'))
        rent14, rent24 = num(t[(2014, 'B25064')].get(g, {}), 'B25064_001E'), num(t[(2024, 'B25064')].get(g, {}), 'B25064_001E')
        inc14, inc24 = num(t[(2014, 'B25119')].get(g, {}), 'B25119_003E'), num(t[(2024, 'B25119')].get(g, {}), 'B25119_003E')
        ok_gap = all(x is not None and x > 0 for x in (rent14, rent24, inc14, inc24))
        gap = rent24 / rent14 - inc24 / inc14 if ok_gap else None
        vac24, c14, c24 = vac(2024, g), crowd(2014, g), crowd(2024, g)
        why = {}
        if gap is None:
            why['rent_vs_income_2014_2024'] = 'Census withheld median gross rent or median renter household income for 2010-2014 or 2020-2024'
        if vac24 is None:
            why['rental_vacancy_2024'] = 'Census withheld vacant-for-rent or renter-occupied counts for 2020-2024'
        if c14 is None or c24 is None:
            why['crowding'] = 'Census withheld renter occupants-per-room counts for 2010-2014 or 2020-2024'
        if new_r is None or new_o is None:
            why['homes_built_2010_on'] = 'Census withheld a year-built-by-tenure count for 2020-2024 (B25036)'
        built = new_r is not None and new_o is not None
        out[g] = {
            'name': h24['NAME'].split(',')[0],
            'households_2010': int(o10 + r10),
            'renters_2010': int(r10),
            'renter_homes_built_2010_on': int(new_r) if new_r is not None else None,
            'owner_homes_built_2010_on': int(new_o) if new_o is not None else None,
            'new_rental_share': rnd(new_r / (new_r + new_o)) if built and new_r + new_o else None,
            'rental_building': rnd(new_r / r10) if new_r is not None and r10 else None,
            'rent_vs_income_2014_2024': rnd(gap),
            'rental_vacancy_2024': rnd(vac24),
            'crowding_2014': rnd(c14),
            'crowding_2024': rnd(c24),
        }
        if why:
            out[g]['unavailable'] = why
    return out


def census_households(geo, cache):
    h10 = {g: num(r, 'H004001') for g, r in table('DECENNIALSF12010.H4', geo, cache).items()}
    h20 = {}
    for g, r in table('DECENNIALDHC2020.H4', geo, cache).items():
        parts = [num(r, k) for k in ('H4_002N', 'H4_003N', 'H4_004N')]
        h20[g] = sum(parts) if None not in parts else None
    return h10, h20


def sdo_county_2024():
    out = {}
    with open(SDO_COUNTY) as f:
        rows = csv.reader(f)
        next(rows)
        head = next(rows)
        for r in rows:
            rec = dict(zip(head, r))
            if (rec.get('year') == '2024' and rec.get('household_type_id') == '0' and rec.get('age_group_id') == '0'
                    and rec.get('datatype') == 'Estimate' and rec.get('area_code', '0').isdigit() and int(rec['area_code']) > 0):
                out['08%03d' % int(rec['area_code'])] = float(rec['total_households'])
    if len(out) != 64:
        raise SystemExit(f'{SDO_COUNTY}: expected 64 counties for 2024, found {len(out)}')
    return out


def flag(town, county, rural_share):
    s = []
    if town['rent_vs_income_2014_2024'] is not None and town['rent_vs_income_2014_2024'] >= RENT_GAP:
        s.append('rents_outran_incomes')
    if town['rental_vacancy_2024'] is not None and town['rental_vacancy_2024'] < VACANCY:
        s.append('low_rental_vacancy')
    up = None if None in (town['crowding_2014'], town['crowding_2024']) else town['crowding_2024'] - town['crowding_2014']
    if up is not None and up >= CROWD_UP:
        s.append('more_crowding')
    low = (town['rental_building'] is not None and county and county['rental_building'] is not None
           and town['rental_building'] <= LOW_BUILD * county['rental_building'])
    flagged = bool(low and (len(s) >= 2 or (up is not None and up >= CROWD_ALONE)))
    ref, basis = None, None
    if flagged:
        cs = county['new_rental_share']
        if cs is not None and cs >= COUNTY_FLOOR:
            ref, basis = cs, 'county'
        else:
            ref, basis = rural_share, 'colorado_outside_metro'
    return {'low_rental_building': bool(low), 'signs': s, 'flagged': flagged,
            'reference_share': rnd(ref), 'reference_basis': basis}


def build(cache=None):
    counties = measures('county', cache)
    places = measures('place', cache)
    state = measures('state', cache)['08']
    rural = [v for c, v in counties.items() if c not in METRO]
    if any(v['renter_homes_built_2010_on'] is None or v['owner_homes_built_2010_on'] is None for v in rural):
        raise SystemExit('a rural county has a withheld year-built-by-tenure count; the rural reference share needs all of them')
    r_new = sum(v['renter_homes_built_2010_on'] for v in rural)
    o_new = sum(v['owner_homes_built_2010_on'] for v in rural)
    rural_share = rnd(r_new / (r_new + o_new))
    with open(os.path.join(ROOT, 'data', 'hna', 'derived', 'place_county_lookup.json')) as f:
        lookup = json.load(f)['places']
    with open(SDO_MUNI) as f:
        sdo = json.load(f)['towns']
    with open(CROSS) as f:
        cross = json.load(f)['places']
    c24 = sdo_county_2024()
    p10, p20 = census_households('place', cache)
    k10, k20 = census_households('county', cache)
    out_places = {}
    for g, v in sorted(places.items()):
        cty = lookup.get(g)
        row = dict(v, county=cty)
        if v['households_2010'] >= MIN_HH:
            row['strain'] = flag(v, counties.get(cty), rural_share)
        s24 = ((sdo.get(g) or {}).get('occupiedhousingunits') or {}).get('2024')
        if g in cross:
            # Whole-town counts over one county's would mix geographies (Codex P2 on HA #3491); withheld until
            # county-part counts for both endpoints are in the repo.
            row['town_split'] = {'household_share_2020': None, 'growth_share_2010_2024': None, 'blend': None,
                                 'unavailable': 'town spans more than one county (data/hna/cross-county-places.json)'}
        elif cty and s24 and p10.get(old(g)) and p20.get(g) and k10.get(cty) and k20.get(cty) and c24.get(cty):
            grow = c24[cty] - k10[cty]
            share = p20[g] / k20[cty]
            ok = grow >= MIN_COUNTY_GROWTH and grow >= MIN_COUNTY_GROWTH_RATE * k10[cty]
            gshare = max(0.0, (s24 - p10[old(g)]) / grow) if ok else None
            # The two counts the growth share is built from, so a page can show the town's own 2010 pace (paul 28 Dec 2026).
            row['town_split'] = {'household_share_2020': rnd(share), 'growth_share_2010_2024': rnd(gshare),
                                 'blend': rnd((share + gshare) / 2) if gshare is not None else None,
                                 'households_2010': p10[old(g)], 'households_2024': s24}
        out_places[g] = row
    flagged = sorted(g for g, r in out_places.items() if (r.get('strain') or {}).get('flagged'))
    return {
        'meta': {
            'built': 'scripts/hna/build_rental_strain.py',
            'why': 'paul 26 Dec 2026, "do the plan" steps 2 and 6 (backtest doc sections 8, 9, 11)',
            'sources': [
                'U.S. Census Bureau, ACS 5-year 2006-2010, 2010-2014 and 2020-2024: B25003, B25004, B25014, B25036, B25064, B25119 (data.census.gov)',
                'U.S. Census Bureau, Census 2010 SF1 H4 and Census 2020 DHC H4 (data.census.gov)',
                'Colorado State Demography Office, Vintage 2025: municipal households July 2024 (data/hna/source/sdo_muni_households.json) and county households 2024 (data/hna/source/dola_household_county.csv)',
            ],
            'rule': {
                'universe': f'towns with {MIN_HH}+ households in ACS 2006-2010',
                'low_rental_building': f'renter homes built since 2010 per 2010 renter household at most {LOW_BUILD} x the county\'s',
                'signs': f'rents outran renter incomes by {int(RENT_GAP * 100)}+ points (2014-2024); rental vacancy under {int(VACANCY * 100)}% (2024); renter crowding up {int(CROWD_UP * 100)}+ point (2014-2024)',
                'flagged': f'low rental building and two signs, or crowding alone up {int(CROWD_ALONE * 100)}+ points',
                'reference_share': f'county renter share of homes built since 2010; Colorado outside the Front Range metro counties where the county\'s is under {int(COUNTY_FLOOR * 100)}%',
                'withheld': 'a Census sentinel (any negative value) counts as withheld, not measured; each place lists what was withheld under unavailable',
                'town_split': f'left out for towns in more than one county (data/hna/cross-county-places.json); growth share left out where the county gained under {MIN_COUNTY_GROWTH} households or {int(MIN_COUNTY_GROWTH_RATE * 100)}% from 2010 to 2024; a town that lost households counts 0',
                'use': 'growth counted at the higher of today\'s renter share and the reference share; never lowers rentals',
            },
            'limits': 'ACS figures for towns carry survey noise; small towns are left out. Built-since-2010 counts are homes standing and occupied in 2020-2024. Growth shares include annexed homes.',
            'colorado': state,
            'colorado_outside_metro_new_rental_share': rural_share,
            'flagged': flagged,
        },
        'counties': counties,
        'places': out_places,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--cache')
    ap.add_argument('--check', action='store_true')
    a = ap.parse_args()
    if a.cache:
        os.makedirs(a.cache, exist_ok=True)
    data = build(a.cache)
    text = json.dumps(data, indent=1, sort_keys=True) + '\n'
    if a.check:
        with open(OUT) as f:
            if f.read() != text:
                sys.exit('rental-strain.json: out of date; rerun scripts/hna/build_rental_strain.py')
        print('rental-strain.json: up to date')
        return
    with open(OUT, 'w') as f:
        f.write(text)
    print(f"wrote data/hna/rental-strain.json: {len(data['counties'])} counties, {len(data['places'])} places, {len(data['meta']['flagged'])} flagged")


if __name__ == '__main__':
    main()
