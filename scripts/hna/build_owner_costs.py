#!/usr/bin/env python3
"""County property tax and homeowners insurance rates for the ownership
affordability engine (js/hna/ownership-finance.js).

Drift review 27 Dec 2026, built on paul's "Do the six waiting items"
(29 Dec 2026). Replaces the flat 0.65% property tax and 0.35% insurance:
0.65% was above every county's measured rate, and 0.35% was about half of
what Colorado owners paid for insurance.

Property tax rate, per county: ACS 2020-2024 median real estate taxes paid
(B25103) / median value of owner-occupied homes (B25077).

Insurance, per county: Treasury FIO "Premiums Per Policy" for 2022 by ZIP
(Analyses of U.S. Homeowners Insurance Markets, 2018-2022), weighted into
counties by owner households (ACS B25003 by ZCTA) and the ZCTA's land area
in each county (Census 2020 ZCTA-county relationship file), then carried to
the latest month by the BLS producer price index for homeowners insurance
(FRED PCU5241265241262; latest month / 2022 average). The rate is that
premium / the county's ACS median value, so at the county's median home it
gives the FIO premium, and it scales with the price of the home.

A county whose FIO ZIPs cover under half of its owner households keeps the
statewide insurance rate (the FIO data leave out small ZIPs).

Sources are in data/hna/source/owner-costs/. Output:
data/hna/county-owner-costs.json.
"""
import csv
import json
import os
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.path.join(ROOT, 'data', 'hna', 'source', 'owner-costs')
OUT = os.path.join(ROOT, 'data', 'hna', 'county-owner-costs.json')
FIO_YEAR = '2022'
MIN_COVERAGE = 0.5


def rows(name):
    with open(os.path.join(SRC, name), newline='', encoding='utf-8') as f:
        return list(csv.DictReader(f))


def main():
    prem = {r['zip']: float(r['premiums_per_policy']) for r in rows('fio_premiums_per_policy_co.csv') if r['year'] == FIO_YEAR}
    owners = {r['zcta']: int(r['owner_households_B25003_002E'] or 0) for r in rows('acs_b25003_owners_zcta_co.csv')}
    share = defaultdict(dict)
    for r in rows('zcta_county_co.csv'):
        share[r['zcta']][r['county_fips']] = float(r['arealand_part'] or 0)
    for z, parts in share.items():
        tot = sum(parts.values()) or 1.0
        for c in parts:
            parts[c] /= tot

    ppi = [(r['observation_date'], float(r['PCU5241265241262'])) for r in rows('ppi_pcu5241265241262.csv') if r['PCU5241265241262'] not in ('', '.')]
    base = [v for d, v in ppi if d.startswith(FIO_YEAR + '-')]
    base_avg = sum(base) / len(base)
    latest_date, latest = ppi[-1]
    factor = latest / base_avg

    acs = {r['fips']: r for r in rows('acs_b25103_b25077_county.csv')}

    def premium_for(pred):
        num = den = allw = 0.0
        for z, parts in share.items():
            for c, s in parts.items():
                if not pred(c):
                    continue
                w = owners.get(z, 0) * s
                allw += w
                if z in prem:
                    num += prem[z] * w
                    den += w
        return (num / den if den else None), (den / allw if allw else None)

    st = acs['08']
    st_value = float(st['median_value_B25077_001E'])
    st_prem, st_cov = premium_for(lambda c: True)
    st_prem_now = st_prem * factor
    state = {
        'name': 'Colorado',
        'property_tax_rate': round(float(st['median_real_estate_taxes_B25103_001E']) / st_value, 5),
        'median_real_estate_taxes': int(st['median_real_estate_taxes_B25103_001E']),
        'median_value_acs': int(st_value),
        'insurance_premium_2022': round(st_prem),
        'insurance_premium_now': round(st_prem_now),
        'insurance_rate': round(st_prem_now / st_value, 5),
        'fio_owner_coverage': round(st_cov, 3),
    }

    counties = {}
    for fips, r in sorted(acs.items()):
        if fips == '08':
            continue
        value = float(r['median_value_B25077_001E'])
        tax = float(r['median_real_estate_taxes_B25103_001E'])
        p, cov = premium_for(lambda c, f=fips: c == f)
        row = {
            'name': r['name'].replace(', Colorado', ''),
            'property_tax_rate': round(tax / value, 5),
            'median_real_estate_taxes': int(tax),
            'median_value_acs': int(value),
            'fio_owner_coverage': round(cov, 3) if cov is not None else None,
        }
        if p is not None and cov is not None and cov >= MIN_COVERAGE:
            row.update({
                'insurance_premium_2022': round(p),
                'insurance_premium_now': round(p * factor),
                'insurance_rate': round(p * factor / value, 5),
                'insurance_source': 'fio_county',
            })
        else:
            row.update({'insurance_rate': state['insurance_rate'], 'insurance_source': 'state (FIO ZIPs cover under half of owners)'})
        counties[fips] = row

    out = {
        'meta': {
            'about': 'County property tax and homeowners insurance as shares of home value, for the ownership affordability engine. Built by scripts/hna/build_owner_costs.py.',
            'property_tax': 'ACS 2020-2024 5-year: median real estate taxes paid (B25103_001E) / median value of owner-occupied homes (B25077_001E).',
            'insurance': 'Treasury FIO Premiums Per Policy ' + FIO_YEAR + ' by ZIP, weighted by owner households (ACS 2020-2024 B25003 by ZCTA) and ZCTA land area in each county (Census 2020 ZCTA-county relationship file); x BLS PPI homeowners insurance (FRED PCU5241265241262) ' + latest_date[:7] + ' / ' + FIO_YEAR + ' average; / ACS median value. Counties whose FIO ZIPs cover under half of owner households use the statewide rate.',
            'ppi_factor': round(factor, 4),
            'ppi_latest_month': latest_date[:7],
            'sources': {
                'fio': 'https://home.treasury.gov/system/files/311/Supporting_Underlying_Metrics_and_Disclaimer_for_Analyses_of_US_Homeowners_Insurance_Markets_2018-2022.xlsx',
                'ppi': 'https://fred.stlouisfed.org/series/PCU5241265241262',
                'acs_b25103': 'https://data.census.gov/table/ACSDT5Y2024.B25103',
                'acs_b25077': 'https://data.census.gov/table/ACSDT5Y2024.B25077',
                'acs_b25003': 'https://data.census.gov/table/ACSDT5Y2024.B25003',
                'zcta_county': 'https://www2.census.gov/geo/docs/maps-data/data/rel2020/zcta520/tab20_zcta520_county20_natl.txt',
            },
            'refresh': 'Update the files in data/hna/source/owner-costs/ (new ACS 5-year: B25103, B25077, B25003; new PPI month; a new FIO release) and rerun this script.',
        },
        'state': state,
        'counties': counties,
    }
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, indent=1, ensure_ascii=False)
        f.write('\n')
    print('state', state)
    for f in ('08067', '08077', '08031', '08097'):
        print(f, counties[f])
    print('counties on state insurance:', sum(1 for c in counties.values() if c['insurance_source'] != 'fio_county'))


if __name__ == '__main__':
    main()
