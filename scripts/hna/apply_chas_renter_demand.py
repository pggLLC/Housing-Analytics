#!/usr/bin/env python3
"""Renter households by AMI from HUD CHAS in the AMI gap files.

Drift review 27 Dec 2026, built on paul's "Do the six waiting items"
(29 Dec 2026). build_place_ami_gap.py counts renter households at or below
each AMI band from ACS 2020-2024 incomes (B25118) against HUD's FY2026
four-person limit for every household. That counts too many: a 2026 limit
sits about two years of raises above 2024 incomes, and a one-person
household is held to a family-of-four limit. HUD CHAS (2019-2023) matches
each household against the limit for its own size in the same years.
Statewide at or below 30% AMI: 245,894 renter households by the ACS method
(sum of county rows; 239,122 on the file's statewide row at the state
limit) against 170,372 in CHAS.

This step runs after build_place_ami_gap.py and puts tiers 30 to 80 of
data/co_ami_gap_by_county.json and data/co_ami_gap_by_place.json on CHAS for
BOTH sides: renter households at or below each tier, and rental homes whose
rent is affordable at that tier (rented or vacant for rent). Moving only the
households would compare 2019-2023 size-adjusted counts with homes priced at
the 2026 four-person rent, which reads as a surplus where HUD's own
affordable-and-available count is short (Pitkin at or below 30%: 169 "to
spare" against HUD's 330 short). 30, 50 and 80 are exact; 40, 60 and 70 split
CHAS's 31-50 and 51-80 groups by the same place's ACS shape. Tier 100 has no CHAS rent
group and stays on ACS (tier_source says so per record). The ACS counts stay
as households_le_ami_pct_acs and units_priced_affordable_le_ami_pct_acs
(and ACS no-cash-rent homes as renter_units_no_cash_rent_acs; the matched
shortfall now allows for CHAS's homes not split by rent). Gap,
coverage and matched shortfall are recomputed. Statewide is the sum of the
64 counties (170,494 at or below 30%), as chas_affordable_available.json
builds it, not CHAS's own state row (170,372).

Reads data/hna/chas_affordable_available.json. No network. Safe to run twice.
"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, 'scripts', 'hna'))
from build_place_ami_gap import AMI_TIERS, matched_shortfall_le  # noqa: E402

COUNTY_FILE = os.path.join(ROOT, 'data', 'co_ami_gap_by_county.json')
PLACE_FILE = os.path.join(ROOT, 'data', 'co_ami_gap_by_place.json')
CHAS_AA = os.path.join(ROOT, 'data', 'hna', 'chas_affordable_available.json')
METHOD = 'chas_renter_by_hamfi'


def load(p):
    with open(p, encoding='utf-8') as f:
        return json.load(f)


def write(p, doc):
    with open(p, 'w', encoding='utf-8') as f:
        json.dump(doc, f, indent=2, ensure_ascii=False)
        f.write('\n')


def chas_households_cumulative(aa):
    """Place renter households by tier from the affordable-and-available file
    (30, 50, 80 cumulative; 40, 60, 70 split within groups)."""
    t = (aa or {}).get('tiers') or {}
    try:
        a, ab, abc = (float(t[k]['renter_households']) for k in ('30', '50', '80'))
    except (KeyError, TypeError, ValueError):
        return None
    return {'30': a, '50': ab, '80': abc}


def chas_homes_cumulative(aa):
    """CHAS rental homes (rented or vacant for rent) whose rent is affordable
    at or below each tier, same HAMFI basis as the households. CHAS rent
    groups stop at 80%, so tier 100 is None (kept on ACS by the caller)."""
    h = (aa or {}).get('homes_by_rent')
    if not h:
        return None
    def grp(k):
        g = h.get(k) or {}
        return float(sum((g.get('rented_by') or {}).values()) + (g.get('vacant_for_rent') or 0))
    a, b, c = grp('le30'), grp('30to50'), grp('50to80')
    return {'30': a, '50': a + b, '80': a + b + c}


def split_within_groups(cum, acs):
    """Fill tiers 40, 60 and 70 inside CHAS's 31-50 and 51-80 groups using
    the same geography's ACS shape: the share of the ACS count between 30 and
    50 that falls at or below 40, and between 50 and 80 at or below 60 and 70.
    An even split is used where the ACS group is empty. Tier 100 is None."""
    def frac(lo, mid, hi, even):
        d = acs[hi] - acs[lo]
        return min(1.0, max(0.0, (acs[mid] - acs[lo]) / d)) if d > 0 else even
    out = dict(cum)
    out['40'] = cum['30'] + (cum['50'] - cum['30']) * frac('30', '40', '50', 0.5)
    out['60'] = cum['50'] + (cum['80'] - cum['50']) * frac('50', '60', '80', 1 / 3)
    out['70'] = cum['50'] + (cum['80'] - cum['50']) * frac('50', '70', '80', 2 / 3)
    return {str(t): (int(round(out[str(t)])) if str(t) in out else None) for t in AMI_TIERS}


def apply(rec, chas, sign, homes=None, not_split=None):
    """sign: 'units_minus_households' (county file) or 'households_minus_units' (place file)."""
    if rec.get('demand_source') == METHOD:  # already applied: work from the kept ACS counts
        acs = rec['households_le_ami_pct_acs']
        acs_units = rec['units_priced_affordable_le_ami_pct_acs']
    else:
        acs = dict(rec['households_le_ami_pct'])
        acs_units = dict(rec['units_priced_affordable_le_ami_pct'])
    rec['households_le_ami_pct_acs'] = acs
    rec['units_priced_affordable_le_ami_pct_acs'] = acs_units
    if not chas or not homes:
        rec['demand_source'] = 'acs_b25118_four_person_limit'
        return False
    chas = split_within_groups(chas, acs)
    homes = split_within_groups(homes, acs_units)
    # Tier 100 has no CHAS rent group: both sides stay on ACS there.
    hh = {k: (chas[k] if homes.get(k) is not None else acs[k]) for k in chas}
    units = {k: (homes[k] if homes.get(k) is not None else acs_units[k]) for k in homes}
    rec['households_le_ami_pct'] = hh
    rec['units_priced_affordable_le_ami_pct'] = units
    rec['tier_source'] = {k: ('chas' if homes.get(k) is not None else 'acs') for k in homes}
    rec['demand_source'] = METHOD
    gap, cov = {}, {}
    for t in AMI_TIERS:
        k = str(t)
        gap[k] = units[k] - hh[k] if sign == 'units_minus_households' else hh[k] - units[k]
        if sign == 'units_minus_households':
            cov[k] = round(units[k] / hh[k], 4) if hh[k] > 0 else None
    rec['gap_units_minus_households_le_ami_pct'] = gap
    if sign == 'units_minus_households':
        rec['coverage_le_ami_pct'] = cov
    # Occupied rental homes that CHAS does not split by rent (no cash rent,
    # mostly) house renter households counted at every tier, so they count as
    # housing someone at every tier, as build_place_ami_gap.py does with ACS's
    # no-cash-rent homes: the most generous assumption, so it stays a minimum.
    # CHAS's own count is used so both sides stay on one source.
    if not_split is not None:
        rec['renter_units_no_cash_rent_acs'] = rec.get('renter_units_no_cash_rent_acs', rec.get('renter_units_no_cash_rent'))
        rec['renter_units_no_cash_rent'] = int(not_split)
    rec['min_shortfall_matched_le_ami_pct'] = matched_shortfall_le(hh, units, int(rec.get('renter_units_no_cash_rent') or 0))
    return True


NOTE = ('Since 29 Dec 2026, tiers 30 to 80 use HUD CHAS 2019-2023 on both sides: renter households matched to '
        'the income limit for their own size, and rental homes (rented or vacant for rent) whose rent is affordable '
        'at the same limit. 40, 60 and 70 split CHAS\'s 31-50 and 51-80 groups by the same geography\'s ACS shape. Tier 100 has no '
        'CHAS rent group and stays on ACS B25118 and B25063 against the four-person FY limit (tier_source). The ACS '
        'counts for every tier stay as households_le_ami_pct_acs and units_priced_affordable_le_ami_pct_acs. Built by '
        'scripts/hna/apply_chas_renter_demand.py. This is a priced count: HUD affordable-and-available homes '
        '(data/hna/chas_affordable_available.json) also subtract homes rented by higher-income households.')


V3_LINE = ('Methodology v3 (29 Dec 2026): tiers 30 to 80 use HUD CHAS 2019-2023 for both sides. Renter households are '
           'matched to the income limit for their own household size; rental homes (rented or vacant for rent) are '
           'counted at or below the rent affordable at the same limit. 40, 60 and 70 split CHAS\'s 31-50 and 51-80 groups '
           'by the same geography\'s ACS shape. Tier 100 has no CHAS rent group and stays on ACS (the v2 method below). '
           'v2 held every household to the four-person FY2026 limit against 2020-2024 incomes, which counted about 1.4 '
           'times as many renter households at or below 30% as CHAS (median of 64 counties). The v2 counts stay as '
           'households_le_ami_pct_acs and units_priced_affordable_le_ami_pct_acs. Methods section 16, '
           'm-retired-ami-gap-acs-four-person-2026-12.')
CHAS_SOURCE = {'name': 'HUD CHAS 2019-2023 (Tables 15C, 14B and 7), tiers 30-80',
               'url': 'https://www.huduser.gov/portal/datasets/cp.html'}


def stamp(doc):
    doc['meta']['methodology_version'] = 3
    m = [l for l in doc.get('methodology', []) if not str(l).startswith('Methodology v3')]
    doc['methodology'] = [V3_LINE] + m
    src = [x for x in doc.get('sources', []) if x.get('url') != CHAS_SOURCE['url']]
    doc['sources'] = src + [CHAS_SOURCE]


def main():
    aa = load(CHAS_AA)

    county = load(COUNTY_FILE)
    n = 0
    for rec in county['counties']:
        a = aa['counties'].get(rec['fips'])
        n += apply(rec, chas_households_cumulative(a), 'units_minus_households', chas_homes_cumulative(a),
                   (a or {}).get('renter_homes_not_split_by_rent'))
    # Statewide = the sum of the 64 counties (as chas_affordable_available.json
    # builds it), not CHAS's own state row (170,372 at or below 30%).
    apply(county['statewide'], chas_households_cumulative(aa['statewide']), 'units_minus_households',
          chas_homes_cumulative(aa['statewide']), aa['statewide'].get('renter_homes_not_split_by_rent'))
    county['meta']['demand_source'] = METHOD
    county['meta']['demand_note'] = NOTE
    county['meta']['chas_vintage'] = (aa.get('meta') or {}).get('vintage') or '2019-2023'
    stamp(county)
    write(COUNTY_FILE, county)

    place = load(PLACE_FILE)
    m = 0
    places = place['places']
    items = places.items() if isinstance(places, dict) else ((r.get('fips'), r) for r in places)
    for geoid, rec in items:
        pa = aa['places'].get(str(geoid))
        m += apply(rec, chas_households_cumulative(pa), 'households_minus_units', chas_homes_cumulative(pa),
                   (pa or {}).get('renter_homes_not_split_by_rent'))
    place.setdefault('meta', {})['demand_source'] = METHOD
    place['meta']['demand_note'] = NOTE
    place['meta']['chas_vintage'] = county['meta']['chas_vintage']
    stamp(place)
    write(PLACE_FILE, place)
    print('counties on CHAS demand: %d of %d; places: %d of %d' % (n, len(county['counties']), m, len(places)))
    st = county['statewide']
    print('statewide <=30%%: %s (ACS %s)' % (st['households_le_ami_pct']['30'], st['households_le_ami_pct_acs']['30']))


if __name__ == '__main__':
    main()
