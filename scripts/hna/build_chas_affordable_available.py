#!/usr/bin/env python3
"""
build_chas_affordable_available.py — renter homes that are affordable AND
available to each income group, from HUD CHAS Tables 15C and 14B, with
renter households by income from Table 7.

A home is "affordable and available" to households at or below an income
limit when its rent is affordable at that limit and it is either vacant for
rent or already rented by a household at or below the limit. Homes that are
cheap enough but rented by higher-income households do not count: nobody in
the group can move into them. This is the measure HUD's Worst Case Needs
reports and the National Low Income Housing Coalition's "Gap" use.

    households_minus_available(T) = renter households <= T
        - (occupied homes affordable at T rented by households <= T
           + vacant-for-rent homes affordable at T)

Tiers are cumulative (<= 50% includes <= 30%). CHAS has no 60% tier.

homes_short(T) is HUD's tier shortfall, max(0, households_minus_available(T)).

homes_short_nested(T) is this site's rule, not HUD's: the largest
households_minus_available at T or any tier inside it, floored at 0. A
wider tier adds homes that rent above what the lower-income households can
pay, and those homes cannot close the lower tier's shortfall, so it never
shows fewer homes short than a tier it contains. (HUD's figure does: in 34
of 64 counties the <= 50% one is below the <= 30% one.) The Deal
Calculator shows it, and says so.

Statewide figures are computed from the Colorado totals, like any other
geography, so its shortfall equals its households minus its homes.

HUD blocks automated downloads (every request returns HTTP 202 with an
empty body), so the national CSVs are downloaded by hand from
https://www.huduser.gov/portal/datasets/cp.html (County 050 and Place 160
zips) and their Colorado rows are kept under data/hna/source/chas/<vintage>/:

    python3 scripts/hna/build_chas_affordable_available.py --extract DIR
        DIR holds county-050-Table15C.csv, county-050-Table14B.csv,
        county-050-Table7.csv, place-160-Table15C.csv,
        place-160-Table14B.csv and place-160-Table7.csv (national).
    python3 scripts/hna/build_chas_affordable_available.py
        builds data/hna/chas_affordable_available.json from the extracts.

Column layout (checked here on every row, because the files carry no labels):
  Table 15C, renter-occupied homes: est1 total; est2 homes not split by rent
  (lacking complete kitchen or plumbing); est3 the rest. Four rent blocks
  start at est4, est25, est46, est67: rent affordable at <=30%, 30-50%,
  50-80% and >80% of HUD Area Median Family Income (HAMFI). Inside a block,
  household-income subtotals sit at +1, +5, +9, +13, +17 (<=30%, 30-50%,
  50-80%, 80-100%, >100% HAMFI), each followed by three bedroom-size cells.
  Table 14B, vacant for rent: est1 total; est2 not split; est3 the rest;
  rent subtotals at est4, est8, est12, est16 (same rent tiers), each
  followed by three bedroom-size cells.
HUD rounds every cell, so subtotals may differ from their parts by a few
units; the checks allow ROUNDING_TOLERANCE.
"""

import argparse
import csv
import json
import math
import os
import sys
from datetime import datetime, timezone

REPO_ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), '..', '..'))
VINTAGE = '2018thru2022'
VINTAGE_LABEL = '2018-2022'
SOURCE_DIR = os.path.join(REPO_ROOT, 'data', 'hna', 'source', 'chas', VINTAGE)
OUT_FILE = os.path.join(REPO_ROOT, 'data', 'hna', 'chas_affordable_available.json')
GEO_CONFIG = os.path.join(REPO_ROOT, 'data', 'hna', 'geo-config.json')
PHANTOM_ALIAS = os.path.join(REPO_ROOT, 'data', 'hna', 'place-phantom-aliases.json')
COLORADO = '08'
FILES = ('county-050-Table15C.csv', 'county-050-Table14B.csv', 'county-050-Table7.csv',
         'place-160-Table15C.csv', 'place-160-Table14B.csv', 'place-160-Table7.csv')

RENT_BLOCKS = (4, 25, 46, 67)
INCOME_OFFSETS = (1, 5, 9, 13, 17)
VACANT_RENT = (4, 8, 12, 16)
# Table 7 (layout documented in scripts/fetch_chas.py): est108 renter total,
# renter income-tier subtotals at the head of each 21-cell block.
T7_RENTER_TOTAL = 108
T7_RENTER_INCOME = (109, 130, 151, 172, 193)
TIERS = (('30', 1), ('50', 2), ('80', 3))
# Who rents the homes in each rent tier (Table 15C) and how many stand vacant
# for rent (Table 14B). Not cumulative: each rent tier and income group alone.
RENT_KEYS = ('le30', '30to50', '50to80', 'over80')
INCOME_KEYS = ('le30', '30to50', '50to80', '80to100', 'over100')
ROUNDING_TOLERANCE = 25


def extract(national_dir):
    os.makedirs(SOURCE_DIR, exist_ok=True)
    for name in FILES:
        src = os.path.join(national_dir, name)
        with open(src, newline='', encoding='latin-1') as fh:
            reader = csv.reader(fh)
            header = next(reader)
            st = header.index('st')
            rows = [r for r in reader if r[st] == COLORADO]
        if not rows:
            sys.exit(f'{src}: no Colorado rows')
        if any(r[0] != VINTAGE for r in rows):
            sys.exit(f'{src}: rows are not vintage {VINTAGE}')
        dst = os.path.join(SOURCE_DIR, name)
        with open(dst, 'w', newline='', encoding='utf-8') as fh:
            w = csv.writer(fh, lineterminator='\n')
            w.writerow(header)
            w.writerows(rows)
        print(f'{dst}: {len(rows)} Colorado rows')


def read(name, prefix):
    """GEOID -> (name, estimates, margins): each cell's estimate and HUD's published 90% margin of error."""
    out = {}
    with open(os.path.join(SOURCE_DIR, name), newline='', encoding='utf-8') as fh:
        for r in csv.DictReader(fh):
            est, moe = {}, {}
            for k, v in r.items():
                if k.startswith(prefix + '_est'):
                    est[int(k[len(prefix) + 4:])] = int(float(v))
                elif k.startswith(prefix + '_moe'):
                    moe[int(k[len(prefix) + 4:])] = float(v)
            out[r['geoid'].split('US', 1)[1]] = (r['name'], est, moe)
    return out


def rss(margins):
    """The Census Bureau's approximation for the 90% margin of a sum or difference of estimates: the square root of
    the sum of the squared margins (ACS General Handbook, ch. 8). HUD publishes no margin for the shortfall, so this
    is an approximation, rounded to a whole home."""
    return round(math.sqrt(sum(m * m for m in margins)))


def near(a, b):
    return abs(a - b) <= ROUNDING_TOLERANCE


def compute(geoid, t15, t14, t7, m15, m14):
    if not near(t15[2] + t15[3], t15[1]) or not near(sum(t15[b] for b in RENT_BLOCKS), t15[3]):
        raise ValueError(f'{geoid}: Table 15C rent blocks do not add up; layout changed?')
    for b in RENT_BLOCKS:
        if not near(sum(t15[b + o] for o in INCOME_OFFSETS), t15[b]):
            raise ValueError(f'{geoid}: Table 15C income cells in block {b} do not add up')
    if not near(t14[2] + t14[3], t14[1]) or not near(sum(t14[b] for b in VACANT_RENT), t14[3]):
        raise ValueError(f'{geoid}: Table 14B rent cells do not add up; layout changed?')
    # Every renter household counts on the demand side, including those in
    # homes Table 15C does not split by rent (no complete kitchen or
    # plumbing); HUD divides by all households in the income group. Those
    # homes stay out of the supply side.
    households = [t7[i] for i in T7_RENTER_INCOME]
    if not near(sum(households), t7[T7_RENTER_TOTAL]) or not near(t7[T7_RENTER_TOTAL], t15[1]):
        raise ValueError(f'{geoid}: Table 7 renter households do not match Table 15C renter homes')
    occupied = [[t15[b + o] for o in INCOME_OFFSETS] for b in RENT_BLOCKS]  # [rent][income]
    vacant = [t14[b] for b in VACANT_RENT]
    tiers = {}
    worst, worst_moe = 0, None
    for tier, k in TIERS:
        hh = sum(households[:k])
        rented = sum(occupied[r][i] for r in range(k) for i in range(k))
        vac = sum(vacant[:k])
        aa = rented + vac
        # The margin of households_minus_available, worked from the cells that make it up without sharing
        # households: renters in the group living in homes priced above the tier, homes Table 15C does not split
        # by rent (all of them, so the margin errs wide), less vacant homes at the tier. Households minus homes
        # taken straight would count the group's households in affordable homes on both sides.
        moe = rss([m15[RENT_BLOCKS[r] + INCOME_OFFSETS[i]] for r in range(k, len(RENT_BLOCKS)) for i in range(k)]
                  + [m15[2]] + [m14[VACANT_RENT[r]] for r in range(k)])
        if hh - aa > worst:
            worst, worst_moe = hh - aa, moe
        tiers[tier] = {
            'renter_households': hh,
            'affordable_available_homes': aa,
            'occupied_by_group': rented,
            'vacant_for_rent': vac,
            'households_minus_available': hh - aa,
            'homes_short': max(0, hh - aa),
            'homes_short_nested': worst,
            # None, never 0, when there is nobody in the group to divide by.
            'homes_per_100_households': round(100 * aa / hh, 1) if hh > 0 else None,
            # Approximate 90% margins (see rss): of households_minus_available at this tier, and of the tier that
            # sets homes_short_nested (this tier's own when no tier inside it is short by more).
            'homes_short_moe_90': moe,
            'homes_short_nested_moe_90': worst_moe if worst_moe is not None else moe,
        }
    homes_by_rent = {
        RENT_KEYS[r]: {
            'rented_by': {INCOME_KEYS[i]: occupied[r][i] for i in range(len(INCOME_KEYS))},
            'vacant_for_rent': vacant[r],
        }
        for r in range(len(RENT_KEYS))
    }
    return {
        'renter_homes_not_split_by_rent': t15[2],
        'vacant_for_rent_not_split_by_rent': t14[2],
        'tiers': tiers,
        'homes_by_rent': homes_by_rent,
    }


def total(records):
    keys = ('renter_households', 'affordable_available_homes', 'occupied_by_group', 'vacant_for_rent')
    out = {'renter_homes_not_split_by_rent': sum(r['renter_homes_not_split_by_rent'] for r in records),
           'vacant_for_rent_not_split_by_rent': sum(r['vacant_for_rent_not_split_by_rent'] for r in records),
           'tiers': {}}
    worst, worst_moe = 0, None
    for tier, _ in TIERS:
        t = {k: sum(r['tiers'][tier][k] for r in records) for k in keys}
        t['households_minus_available'] = t['renter_households'] - t['affordable_available_homes']
        # Counties are separate samples, so their margins combine the same way.
        moe = rss([r['tiers'][tier]['homes_short_moe_90'] for r in records])
        if t['households_minus_available'] > worst:
            worst, worst_moe = t['households_minus_available'], moe
        t['homes_short'] = max(0, t['households_minus_available'])
        t['homes_short_nested'] = worst
        t['homes_per_100_households'] = (round(100 * t['affordable_available_homes'] / t['renter_households'], 1)
                                         if t['renter_households'] > 0 else None)
        t['homes_short_moe_90'] = moe
        t['homes_short_nested_moe_90'] = worst_moe if worst_moe is not None else moe
        out['tiers'][tier] = t
    out['homes_by_rent'] = {
        rk: {
            'rented_by': {ik: sum(r['homes_by_rent'][rk]['rented_by'][ik] for r in records) for ik in INCOME_KEYS},
            'vacant_for_rent': sum(r['homes_by_rent'][rk]['vacant_for_rent'] for r in records),
        }
        for rk in RENT_KEYS
    }
    return out


def site_place_key():
    """CHAS GEOID -> the GEOID the site uses. A few places carry a different
    GEOID on the site (data/hna/place-phantom-aliases.json); a record whose
    CHAS GEOID is not on the site but whose alias is, is filed under the alias."""
    with open(GEO_CONFIG, encoding='utf-8') as fh:
        geo = json.load(fh)
    site = {p['geoid'] for p in geo['places'] + geo['cdps']}
    with open(PHANTOM_ALIAS, encoding='utf-8') as fh:
        aliases = json.load(fh)['aliases']
    return lambda g: aliases[g] if g not in site and aliases.get(g) in site else g


def build():
    groups = {}
    place_key = site_place_key()
    for level, width in (('county', 5), ('place', 7)):
        t15 = read(f'{level}-{"050" if level == "county" else "160"}-Table15C.csv', 'T15C')
        t14 = read(f'{level}-{"050" if level == "county" else "160"}-Table14B.csv', 'T14B')
        t7 = read(f'{level}-{"050" if level == "county" else "160"}-Table7.csv', 'T7')
        if not set(t15) == set(t14) == set(t7):
            sys.exit(f'{level}: Tables 15C, 14B and 7 cover different geographies')
        recs = {}
        for g in sorted(t15):
            if len(g) != width:
                sys.exit(f'{level}: unexpected GEOID {g}')
            rec = {'name': t15[g][0].replace(', Colorado', '')}
            key = place_key(g) if level == 'place' else g
            if key != g:
                rec['chas_geoid'] = g
            rec.update(compute(g, t15[g][1], t14[g][1], t7[g][1], t15[g][2], t14[g][2]))
            if key in recs:
                sys.exit(f'{level}: two CHAS rows map to {key}')
            recs[key] = rec
        groups[level] = recs
    if len(groups['county']) != 64:
        sys.exit(f'expected 64 Colorado counties, got {len(groups["county"])}')
    statewide = total(list(groups['county'].values()))
    statewide['name'] = 'Colorado'
    doc = {
        'meta': {
            'source': 'HUD CHAS (Comprehensive Housing Affordability Strategy), Tables 15C, 14B and 7',
            'url': 'https://www.huduser.gov/portal/datasets/cp.html',
            'vintage': VINTAGE_LABEL,
            'generated': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
            'builder': 'scripts/hna/build_chas_affordable_available.py',
            'source_extracts': f'data/hna/source/chas/{VINTAGE}/',
            'income_basis': 'HUD Area Median Family Income (HAMFI) for each area, adjusted for household size',
            'tiers': {'30': 'at or below 30% HAMFI', '50': 'at or below 50% HAMFI (includes <=30%)',
                      '80': 'at or below 80% HAMFI (includes <=50%)'},
            'method': ('Affordable and available homes at a tier = homes whose rent is affordable at the tier and '
                       'that are vacant for rent or rented by a household at or below the tier. households_minus_available = '
                       'renter households at or below the tier minus those homes; homes_short = that, floored at 0 '
                       '(HUD). homes_short_nested (this site, not HUD) = the largest households_minus_available at '
                       'the tier or any tier inside it, floored at 0: homes that rent above what lower-income '
                       'households can pay cannot close their shortfall. Statewide is computed from the sum of the '
                       '64 counties\' households and homes. Renter households by income are CHAS Table 7 totals, so '
                       'households in homes lacking a complete kitchen or plumbing count; those homes are not split by '
                       'rent in Table 15C and are left out of the supply. Small places carry wide margins of error. '
                       'homes_by_rent = renter-occupied homes in each rent tier (rent affordable at <=30%, 30-50%, '
                       '50-80% or over 80% HAMFI) by the income of the household renting them, and vacant-for-rent '
                       'homes in that tier; each tier and income group alone, not cumulative (Tables 15C and 14B).'),
            'margins': ('homes_short_moe_90 = an approximate 90% margin of error of households_minus_available at the tier, '
                        'from HUD\'s published cell margins combined by the Census Bureau\'s formula for sums (square root '
                        'of the sum of squared margins; ACS General Handbook, ch. 8). It is worked from the cells that make '
                        'the shortfall up without sharing households: renter households in the group living in homes priced '
                        'above the tier, all homes not split by rent (so it errs wide), and vacant-for-rent homes at the '
                        'tier. homes_short_nested_moe_90 = the same margin for the tier that sets homes_short_nested. '
                        'Statewide margins combine the 64 counties\' margins. HUD publishes no margin for the shortfall '
                        'itself.'),
            'county_count': len(groups['county']),
            'place_count': len(groups['place']),
        },
        'statewide': statewide,
        'counties': groups['county'],
        'places': groups['place'],
    }
    with open(OUT_FILE, 'w', encoding='utf-8') as fh:
        json.dump(doc, fh, indent=2, ensure_ascii=False)
        fh.write('\n')
    s = statewide['tiers']
    print(f'{OUT_FILE}: {len(groups["county"])} counties, {len(groups["place"])} places; '
          f'statewide <=30% {s["30"]["homes_per_100_households"]} per 100, short {s["30"]["homes_short"]:,}')


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[1])
    ap.add_argument('--extract', metavar='DIR', help='keep the Colorado rows of the national CSVs in DIR first')
    args = ap.parse_args()
    if args.extract:
        extract(args.extract)
    build()
