#!/usr/bin/env python3
"""
scripts/hna/build_estimate_2026.py — the "2026 estimate" layer: households,
renters and cost-burdened households carried forward to 2026 from public data.

It never replaces a sourced figure. HUD CHAS 2019-2023 and ACS 2020-2024 stay
as they are; this file sits beside them, labelled as a modeled estimate, with
its inputs, dates and a range.

Method (one place or county):
  1. Households, 2026.
     Towns:    SDO occupied housing units, July 2025 (V2025 municipal estimate)
               x county SDO households 2026 / 2025 (V2025 forecast).
     Counties: SDO households 2026 (V2025 forecast) directly.
     CDPs (no SDO town estimate): ACS 2020-2024 occupied units (DP04_0046E +
               DP04_0047E, centered on 2022) x county SDO households 2026 / 2022.
  2. Renter share: 2020 Census full count (DHC H4) moved by the county's change
     to ACS 2020-2024, held inside the town's own measured shares (Census 2020,
     ACS 2020-2024, CHAS 2019-2023). Counties: ACS 2020-2024 directly.
  3. Income tiers: HUD CHAS 2019-2023 tier shares within each tenure, held.
     CHAS tiers are measured against each year's HUD area median income, so
     holding the share assumes incomes kept pace with the median.
  4. Cost burden: HUD CHAS 2019-2023 burden rate in each tier, applied to the
     2026 tier counts. Rates stay HUD's; only the counts become 2026.

Range (90%): the published 90% margins (ACS renter share, HUD CHAS burdened
and total cells) and SDO's one-year forecast miss (data/hna/forecast-error.json,
two in three, scaled to 90% by 1.645), combined as relative errors in
quadrature. The range does not cover the assumptions in steps 3 and 4.

Inputs:
  data/hna/source/sdo_muni_households.json  (scripts/hna/fetch_sdo_muni_households.py)
  data/hna/source/dola_household_county.csv (SDO V2025, prepared Oct 2026)
  data/hna/acs-reliability.json             (ACS 2020-2024 5-year, DP04)
  data/hna/place-chas.json                  (HUD CHAS 2019-2023 place file)
  data/hna/source/chas/2019thru2023/{place-160,county-050}-Table7.csv (margins)
  data/hna/forecast-error.json, data/hna/place-tract-membership.json

Writes data/hna/estimate-2026.json (or --out PATH). Not yet in build-hna-data.yml (CI freeze):
rerun it by hand after any input above changes; tests/test_estimate_2026.py fails until you do.
"""
from __future__ import annotations

import csv
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
HNA = os.path.join(ROOT, 'data', 'hna')
sys.path.insert(0, os.path.join(ROOT, 'scripts'))
import fetch_chas as fc  # noqa: E402  (Table 7 layout)

OUT = os.path.join(HNA, 'estimate-2026.json')
OUT_TRACTS = os.path.join(HNA, 'estimate-2026-tracts.json')
TRACT_HOUSING = os.path.join(ROOT, 'data', 'market', 'census2020-place-tract-housing-co.json')
SDO_MUNI = os.path.join(HNA, 'source', 'sdo_muni_households.json')
SDO_COUNTY = os.path.join(HNA, 'source', 'dola_household_county.csv')
ACS = os.path.join(HNA, 'acs-reliability.json')
PLACE_CHAS = os.path.join(HNA, 'place-chas.json')
MEMBERSHIP = os.path.join(HNA, 'place-tract-membership.json')
FORECAST_ERROR = os.path.join(HNA, 'forecast-error.json')
CENSUS_TENURE = os.path.join(HNA, 'source', 'census2020_tenure.json')
T7_PLACE = os.path.join(HNA, 'source', 'chas', '2019thru2023', 'place-160-Table7.csv')
T7_COUNTY = os.path.join(HNA, 'source', 'chas', '2019thru2023', 'county-050-Table7.csv')

TARGET_YEAR = 2026
ACS_CENTER_YEAR = 2022  # ACS 2020-2024 5-year
TIERS = ('lte30', '31to50', '51to80', '81to100', '100plus')
Z90_FROM_TWO_IN_THREE = 1.645  # forecast-error.json covers two in three (about one standard deviation)
WIDE_RANGE = 0.5  # range wider than half the estimate: flagged


def load(path):
    with open(path, encoding='utf-8') as fh:
        return json.load(fh)


def county_households() -> dict[str, dict[int, float]]:
    out: dict[str, dict[int, float]] = {}
    with open(SDO_COUNTY, newline='', encoding='utf-8') as fh:
        next(fh)  # vintage line
        for r in csv.DictReader(fh):
            if r['household_type_id'] != '0' or r['age_group_id'] != '0':
                continue
            fips = '08' + r['area_code'].zfill(3)
            out.setdefault(fips, {})[int(r['year'])] = float(r['total_households'])
    return out


def blended_series(cty: dict, weights: dict[str, float]) -> dict[int, float]:
    """Growth index for a town split across counties: each year's county households
    relative to 2025, averaged by the town's share in each county. Only the
    ratios between years are used, so the 2025 level of 1.0 is arbitrary."""
    w = {c: v for c, v in weights.items() if (cty.get(c) or {}).get(2025)}
    total = sum(w.values())
    if not total:
        return {}
    years = set.intersection(*(set(cty[c]) for c in w))
    return {y: sum(v * cty[c][y] / cty[c][2025] for c, v in w.items()) / total for y in years}


def sdo_county_vintage() -> str:
    with open(SDO_COUNTY, encoding='utf-8') as fh:
        return fh.readline().split(',')[0].strip()


def t7_margins(path: str, key_fn) -> dict[str, dict]:
    """Per geography, per tenure: 90% margins for the tenure total and the
    cost-burdened (>30%) and severely burdened (>50%) counts, from HUD's
    published cell margins (root of summed squares, the Census approximation)."""
    out = {}
    blocks = {'renter': (fc.RENTER_HAMFI_BLOCKS, 108), 'owner': (fc.OWNER_HAMFI_BLOCKS, 2)}
    with open(path, newline='', encoding='latin-1') as fh:
        for row in csv.DictReader(fh):
            if str(row.get('st', '')).zfill(2) != '08':
                continue
            rec = {}
            for tenure, (tier_blocks, total_col) in blocks.items():
                def m(col):
                    v = row.get(f'T7_moe{col}')
                    try:
                        return float(v)
                    except (TypeError, ValueError):
                        return 0.0
                cb30 = cb50 = 0.0
                for start in tier_blocks.values():
                    for _, mod, sev in fc.HH_TYPE_CB_OFFSETS:
                        cb30 += m(start + mod) ** 2 + m(start + sev) ** 2
                        cb50 += m(start + sev) ** 2
                rec[tenure] = {'total_moe': m(total_col), 'cb30_moe': math.sqrt(cb30), 'cb50_moe': math.sqrt(cb50)}
            out[key_fn(row)] = rec
    return out


def share_moe(x: float, mx: float, y: float, my: float) -> float | None:
    """Census formula for the margin of a proportion x / y (falls back to the
    ratio formula when the term under the root goes negative)."""
    if not y:
        return None
    p = x / y
    inner = mx ** 2 - (p ** 2) * (my ** 2)
    if inner < 0:
        inner = mx ** 2 + (p ** 2) * (my ** 2)
    return math.sqrt(inner) / y


def forecast_rel_error(fe: dict, pop: float | None, years_out: int) -> float:
    idx = 0
    for i, sc in enumerate(fe['sizeClasses']):
        if pop is None or (pop >= sc['min'] and (sc['max'] is None or pop < sc['max'])):
            idx = i
            break
    yo = max(1, min(years_out, len(fe['yearsOut'])))
    return fe['errorPct'][idx][yo - 1] / 100.0 * Z90_FROM_TWO_IN_THREE


def acs_val(geo: dict, field: str) -> tuple[float | None, float | None]:
    c = geo.get(field) or {}
    return c.get('e'), c.get('m')


def arng(est: float, moe: float, cap: float | None = None) -> dict:
    """Estimate with an absolute 90% margin; a zero estimate keeps its margin."""
    hi = est + moe
    if cap is not None:
        hi = min(hi, cap)
    return {'est': round(est), 'low': round(max(0.0, est - moe)), 'high': round(max(hi, est))}


def product_moe(a: float, ma: float, b: float, mb: float) -> float:
    """Margin of a x b from absolute margins (Census product formula), so a zero
    in either factor does not erase the other's margin."""
    return math.sqrt((a * mb) ** 2 + (b * ma) ** 2)


def build_one(geoid: str, name: str, chas: dict, margins: dict | None, acs: dict,
              hh_base: float, hh_base_source: str, hh_rel: float, census: dict | None = None,
              county_trend: float | None = None, is_county: bool = False,
              hh_abs_moe: float | None = None) -> dict | None:
    renter_pct, renter_pct_moe = acs_val(acs, 'DP04_0047PE')
    if hh_base is None or (renter_pct is None and not census):
        return None
    chas_all = sum((chas.get(f'{tn}_hh_by_ami') or {}).get(t, {}).get('total') or 0
                   for tn in ('renter', 'owner') for t in TIERS)
    chas_renter = sum((chas.get('renter_hh_by_ami') or {}).get(t, {}).get('total') or 0 for t in TIERS)
    shares = {
        'census_2020': census['renter'] / census['occupied'] if census and census.get('occupied') else None,
        'acs_2020_2024': renter_pct / 100.0 if renter_pct is not None else None,
        'chas_2018_2022': chas_renter / chas_all if chas_all else None,
    }
    # Renter share follows the practice SDO and Esri use: start from the 2020 Census
    # full count (no sampling margin) and move it with newer survey data only where
    # the survey is precise. Towns: Census 2020 town share x (ACS 2020-2024 county
    # share / Census 2020 county share). Counties: ACS 2020-2024 directly (county
    # margins are under 2 points). The range runs across all the measured shares.
    # Without a Census count, ACS leads with its published margin.
    if county_trend and shares['census_2020'] is not None:
        lead = 'census_2020_county_trend'
        # A county trend can come from growth elsewhere in the county (Weld's suburbs,
        # not Greeley), so the result is held inside what the town's own Census and
        # surveys measured: never below the lowest or above the highest of them.
        measured = [v for v in shares.values() if v is not None]
        shares[lead] = min(max(shares['census_2020'] * county_trend, min(measured)), max(measured))
    elif shares['acs_2020_2024'] is not None and is_county:
        lead = 'acs_2020_2024'
    elif shares['census_2020'] is not None:
        lead = 'census_2020'
    else:
        lead = 'acs_2020_2024'
    if shares[lead] is None:
        return None
    others = [v for v in shares.values() if v is not None]
    share_lo, share_hi = min(others), max(others)
    if lead == 'acs_2020_2024':
        # ACS leads (counties, or no Census count): its own published margin is part
        # of the range, not only the spread between the measured shares.
        m = (renter_pct_moe or 0.0) / 100.0
        share_lo = max(0.0, min(share_lo, shares[lead] - m))
        share_hi = min(1.0, max(share_hi, shares[lead] + m))
    renter_share = shares[lead]

    hh = hh_base
    # A relative error has nothing to scale when the survey counts zero homes, so the
    # survey's own absolute margin is carried instead (Lynn: ACS 0 +/-20 read "0 (likely
    # 0-0)" beside a 2020 Census count of 5; audit CP-P009, 17 Dec 2026).
    hh_m = hh * hh_rel if hh else (hh_abs_moe or 0.0)
    out = {
        'name': name,
        'households': arng(hh, hh_m),
        'households_source': hh_base_source,
        # The 2020 Census full count of occupied homes (DHC H4), shown beside the survey and this estimate on the
        # place pages' "Check these numbers" (data/hna/source is not shipped, so the count travels here).
        'households_census_2020': census['occupied'] if census and census.get('occupied') else None,
        'renter_share': {k: (round(v, 4) if v is not None else None) for k, v in shares.items()},
        'renter_share_used': lead,
        'renter_share_acs_moe_90': round((renter_pct_moe or 0) / 100.0, 4),
    }
    flags = []
    if share_hi - share_lo > 0.10:
        flags.append('surveys_disagree_on_tenure')
    for tenure in ('renter', 'owner'):
        if tenure == 'renter':
            share, s_lo, s_hi = renter_share, share_lo, share_hi
        else:
            share, s_lo, s_hi = 1 - renter_share, 1 - share_hi, 1 - share_lo
        tiers = chas.get(f'{tenure}_hh_by_ami') or {}
        chas_total = sum((tiers.get(t) or {}).get('total') or 0 for t in TIERS)
        cnt = hh * share
        lo = max(0.0, (hh - hh_m) * s_lo)
        hi = (hh + hh_m) * s_hi
        block = {'households': {'est': round(cnt), 'low': round(min(lo, cnt)), 'high': round(max(hi, cnt))}}
        cnt_m = max(cnt - lo, hi - cnt, product_moe(hh, hh_m, share, 0.0))
        if not chas_total:
            block['note'] = 'HUD CHAS has no households in this tenure here'
            out[tenure] = block
            continue
        by_tier = {}
        cb30 = cb50 = 0.0
        for t in TIERS:
            td = tiers.get(t) or {}
            tshare = (td.get('total') or 0) / chas_total
            tcount = cnt * tshare
            r30 = td.get('pct_cost_burdened_30') or 0.0
            r50 = td.get('pct_cost_burdened_50') or 0.0
            cb30 += tcount * r30
            cb50 += tcount * r50
            by_tier[t] = {'households': round(tcount), 'cost_burdened_30pct': round(tcount * r30),
                          'cost_burdened_50pct': round(tcount * r50)}
        chas_cb30 = sum((tiers.get(t) or {}).get('cost_burdened_30pct') or 0 for t in TIERS)
        chas_cb50 = sum((tiers.get(t) or {}).get('cost_burdened_50pct') or 0 for t in TIERS)
        rate30, rate50 = chas_cb30 / chas_total, chas_cb50 / chas_total
        # Burden-rate margin from HUD's cells; none published for apportioned places.
        m30 = m50 = 0.0
        if margins and tenure in margins:
            mg = margins[tenure]
            m30 = share_moe(chas_cb30, mg['cb30_moe'], chas_total, mg['total_moe']) or 0.0
            m50 = share_moe(chas_cb50, mg['cb50_moe'], chas_total, mg['total_moe']) or 0.0
            block['burden_rate_moe_90'] = round(m30, 4)
        else:
            flags.append(f'{tenure}_burden_margin_unpublished')
        # A burdened count can't exceed the households it is drawn from, so its top is the
        # tenure range's own top. cnt + cnt_m (symmetric) overshot the lopsided renter range
        # in 85 small places (Alma: renters 54-67, burdened 0-75). paul, 3 Dec 2026.
        cap = max(hi, cnt)
        block['cost_burdened_30pct'] = arng(cb30, product_moe(cnt, cnt_m, rate30, m30), cap=cap)
        block['cost_burdened_50pct'] = arng(cb50, product_moe(cnt, cnt_m, rate50, m50), cap=cap)
        block['burden_rate_chas_2018_2022'] = round(rate30, 4)
        block['by_ami'] = by_tier
        block['chas_2018_2022'] = {'households': round(chas_total), 'cost_burdened_30pct': round(chas_cb30),
                                   'cost_burdened_50pct': round(chas_cb50)}
        est = block['cost_burdened_30pct']
        width = est['high'] - est['low']
        if (est['est'] and width / est['est'] > WIDE_RANGE) or (not est['est'] and width):
            flags.append(f'{tenure}_wide_range')
        out[tenure] = block
    if chas.get('source') and chas['source'] != 'hud-place-file':
        flags.append('chas_apportioned_from_tracts')
    out['flags'] = flags
    return out


def main() -> int:
    out_path = sys.argv[sys.argv.index('--out') + 1] if '--out' in sys.argv else OUT
    sdo = load(SDO_MUNI)
    cty = county_households()
    acs = load(ACS)['geos']
    pchas = load(PLACE_CHAS)['places']
    members = load(MEMBERSHIP)['places']
    fe = load(FORECAST_ERROR)
    c20 = load(CENSUS_TENURE)
    county_chas = {}
    with open(T7_COUNTY, newline='', encoding='latin-1') as fh:
        county_rows = list(csv.DictReader(fh))
    for row in county_rows:
        if str(row.get('st', '')).zfill(2) == '08':
            fips = '08' + str(row['cnty']).zfill(3)
            county_chas[fips] = {
                'renter_hh_by_ami': {t: _tier(row, s) for t, s in fc.RENTER_HAMFI_BLOCKS.items()},
                'owner_hh_by_ami': {t: _tier(row, s) for t, s in fc.OWNER_HAMFI_BLOCKS.items()},
                'name': row['name'].replace(', Colorado', ''),
            }
    pm = t7_margins(T7_PLACE, lambda r: '08' + str(r['place']).zfill(5))
    cm = t7_margins(T7_COUNTY, lambda r: '08' + str(r['cnty']).zfill(3))

    counties = {}
    for fips, ch in sorted(county_chas.items()):
        series = cty.get(fips) or {}
        hh = series.get(TARGET_YEAR)
        if hh is None or fips not in acs:
            continue
        pop = hh * 2.4
        rel = forecast_rel_error(fe, pop, TARGET_YEAR - 2025)
        rec = build_one(fips, ch['name'], ch, cm.get(fips), acs[fips], hh,
                        f'SDO households {TARGET_YEAR} (V2025 forecast)', rel, census=c20['counties'].get(fips),
                        is_county=True)
        if rec:
            counties[fips] = rec

    # County tenure trend, Census 2020 count to ACS 2020-2024, for the town shares.
    trend = {}
    for fips, cc in c20['counties'].items():
        a = (acs.get(fips) or {}).get('DP04_0047PE') or {}
        if cc.get('occupied') and cc.get('renter') and a.get('e') is not None:
            trend[fips] = (a['e'] / 100.0) / (cc['renter'] / cc['occupied'])

    places = {}
    towns = sdo['towns']
    for geoid, ch in sorted(pchas.items()):
        if geoid not in acs:
            continue
        tracts = (members.get(geoid) or {}).get('tracts') or []
        if not tracts:
            continue
        # A town in several counties: add up its area share in each county (Longmont is
        # 81% Boulder over many tracts, 19% Weld), label it with the largest, and weight
        # the county growth rates by those shares.
        by_county: dict[str, float] = {}
        for t in tracts:
            c = t['tract_geoid'][:5]
            by_county[c] = by_county.get(c, 0.0) + (t.get('share_of_place_area') or 0.0)
        county = max(by_county, key=by_county.get)
        cs = blended_series(cty, by_county)
        town = towns.get(geoid)
        occ25 = ((town or {}).get('occupiedhousingunits') or {}).get('2025')
        hh_abs = None
        if occ25 and cs.get(2025) and cs.get(TARGET_YEAR):
            hh = occ25 * cs[TARGET_YEAR] / cs[2025]
            pop = ((town.get('householdpopulation') or {}).get('2025'))
            rel = forecast_rel_error(fe, pop, 1)
            src = f'SDO town households July 2025 x county SDO growth 2025-{TARGET_YEAR}'
        else:
            e46, m46 = acs_val(acs[geoid], 'DP04_0046E')
            e47, m47 = acs_val(acs[geoid], 'DP04_0047E')
            if e46 is None or e47 is None or not cs.get(ACS_CENTER_YEAR) or not cs.get(TARGET_YEAR):
                continue
            base = e46 + e47
            hh = base * cs[TARGET_YEAR] / cs[ACS_CENTER_YEAR]
            acs_rel = math.hypot(m46 or 0, m47 or 0) / base if base else 0
            rel = math.hypot(acs_rel, forecast_rel_error(fe, base * 2.4, TARGET_YEAR - ACS_CENTER_YEAR))
            hh_abs = None if base else math.hypot(m46 or 0, m47 or 0) * cs[TARGET_YEAR] / cs[ACS_CENTER_YEAR]
            src = f'ACS 2020-2024 households x county SDO growth {ACS_CENTER_YEAR}-{TARGET_YEAR} (no SDO town estimate)'
        rec = build_one(geoid, ch.get('name'), ch, pm.get(geoid), acs[geoid], hh, src, rel,
                        census=c20['places'].get(geoid), county_trend=trend.get(county),
                        hh_abs_moe=hh_abs)
        if rec:
            rec['county'] = county
            if not occ25:
                rec['flags'].append('no_sdo_town_estimate')
            places[geoid] = rec

    # Tracts (for the market area tool): household growth from ACS 2020-2024 (centered
    # on 2022) to 2026, blended by where each tract's 2020 homes sit. The share in an
    # SDO-estimated town grows with that town (SDO July 2022 to July 2025, then the
    # county's 2025-2026 forecast); the rest grows with its county (SDO 2022 to 2026).
    # Renters are assumed to grow with households (each tract keeps its ACS renter
    # share). The range is the one-year forecast miss for the town or county.
    tract_doc = build_tracts(cty, towns, fe)
    with open(sys.argv[sys.argv.index('--out-tracts') + 1] if '--out-tracts' in sys.argv else OUT_TRACTS, 'w', encoding='utf-8') as fh:
        json.dump(tract_doc, fh, separators=(',', ':'), ensure_ascii=False)
        fh.write('\n')

    doc = {
        'meta': {
            'label': f'{TARGET_YEAR} estimate',
            'what': f'Households, renters and cost-burdened households carried forward to {TARGET_YEAR}. '
                    'A modeled estimate shown beside, never instead of, HUD CHAS 2019-2023 and ACS 2020-2024.',
            'target_year': TARGET_YEAR,
            'method': __doc__.split('Method (one place or county):')[1].split('Inputs:')[0].strip(),
            'inputs': {
                'households_towns': f"{sdo['meta']['source']}, vintage {sdo['meta']['vintage']}, {sdo['meta']['source_page_url']}",
                'households_counties': f'Colorado State Demography Office county households, {sdo_county_vintage()}',
                'renter_share': 'U.S. Census Bureau ACS 2020-2024 5-year, DP04_0047PE, 90% margin',
                'income_tiers_and_burden': 'HUD CHAS 2019-2023 Table 7 (place file summary level 160; county file 050), released 30 Nov 2026',
                'forecast_error': 'data/hna/forecast-error.json (SDO county estimates 1970-2025, back-tested trend forecasts)',
            },
            'range': 'Approximate 90% range from published margins and the one-year forecast miss. '
                     'It does not cover holding income-tier shares or burden rates at 2019-2023.',
            'not_covered': [
                'Incomes are not aged: CHAS tier shares are held, which assumes incomes kept pace with the area median.',
                'Burden rates are 2019-2023 and only partly capture the 2021-2023 rent run-up.',
                'Moves of households between tracts inside a town are not modeled.',
            ],
            'sdo_towns_not_served': sdo['meta'].get('not_served', {}),
            'place_count': len(places),
            'county_count': len(counties),
        },
        'counties': counties,
        'places': places,
    }
    with open(out_path, 'w', encoding='utf-8') as fh:
        json.dump(doc, fh, indent=1, ensure_ascii=False)
        fh.write('\n')
    print(f'{len(places)} places, {len(counties)} counties; wrote {out_path}')
    return 0


def build_tracts(cty: dict, towns: dict, fe: dict) -> dict:
    th = load(TRACT_HOUSING)
    tract_units = th['tract_housing_units']
    town_growth = {}
    for g, t in towns.items():
        occ = t.get('occupiedhousingunits') or {}
        pop = (t.get('householdpopulation') or {}).get('2025')
        if occ.get(str(ACS_CENTER_YEAR)) and occ.get('2025'):
            town_growth[g] = (occ['2025'] / occ[str(ACS_CENTER_YEAR)], pop)
    in_town: dict[str, list] = {}
    for g, p in th['places'].items():
        if g not in town_growth:
            continue
        for t in p.get('tracts') or []:
            in_town.setdefault(t['tract_geoid'], []).append((g, t['housing_units']))
    out = {}
    for tract, units in sorted(tract_units.items()):
        cs = cty.get(tract[:5]) or {}
        if not units or not cs.get(ACS_CENTER_YEAR) or not cs.get(2025) or not cs.get(TARGET_YEAR):
            continue
        step = cs[TARGET_YEAR] / cs[2025]
        c_growth = cs[TARGET_YEAR] / cs[ACS_CENTER_YEAR]
        c_rel = forecast_rel_error(fe, cs[TARGET_YEAR] * 2.4, 1)
        f = rel2 = 0.0
        left = 1.0
        for g, u in in_town.get(tract, []):
            share = min(u / units, left)
            gr, pop = town_growth[g]
            f += share * gr * step
            rel2 += (share * forecast_rel_error(fe, pop, 1)) ** 2
            left -= share
        f += left * c_growth
        rel2 += (left * c_rel) ** 2
        rel = math.sqrt(rel2)
        out[tract] = [round(f, 4), round(f * (1 - rel), 4), round(f * (1 + rel), 4)]
    return {
        'meta': {
            'label': f'{TARGET_YEAR} estimate',
            'what': 'Per census tract: [factor, low, high] to carry ACS 2020-2024 households (centered on 2022) '
                    f'to {TARGET_YEAR}. Multiply a tract\'s ACS renter households by the factor.',
            'method': 'Blended by where the tract\'s 2020 Census homes sit: the part in an SDO-estimated town grows with '
                      'that town (SDO July 2022 to July 2025 households, then the county forecast to 2026); the rest '
                      'with its county (SDO 2022 to 2026). Renters grow with households. Range: one-year forecast miss '
                      '(data/hna/forecast-error.json, scaled to 90%).',
            'inputs': ['data/hna/source/sdo_muni_households.json', 'data/hna/source/dola_household_county.csv',
                       'data/market/census2020-place-tract-housing-co.json', 'data/hna/forecast-error.json'],
            'tract_count': len(out),
        },
        'tracts': out,
    }


def _tier(row, start):
    b = fc._extract_tier_from_block(row, start)
    total = float(b['total'])
    cb30 = min(float(b['mod_burdened'] + b['severely_burdened']), total)
    cb50 = min(float(b['severely_burdened']), cb30)
    return {'total': total, 'cost_burdened_30pct': cb30, 'cost_burdened_50pct': cb50,
            'pct_cost_burdened_30': cb30 / total if total else None,
            'pct_cost_burdened_50': cb50 / total if total else None}


if __name__ == '__main__':
    sys.exit(main())
