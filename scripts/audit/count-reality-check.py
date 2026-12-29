#!/usr/bin/env python3
"""
scripts/audit/count-reality-check.py — does each town's 10-year count agree with what the town
actually did? (paul, 27-28 Dec 2026: "this stuff needs to be caught" / "build the reality check").

It flags; it never changes a figure. A flag means a person checks the town before quoting it.

Checks, all read from the site's own data files:

1. Town share of county growth. The count gives each town a fixed share of its county's forecast
   growth (data/hna/projections/places.json, household share). Three observed shares of the
   county's change are set beside it:
     - households:  SDO town households 2020-25 vs SDO county households 2020-25
                    (data/hna/sdo-muni-households.json, data/hna/sdo-household-check.json)
     - permits:     Census BPS homes permitted 2016-25, town vs county, over the same years: only
                    years the town reported all 12 months (at least 5 such years, else no signal)
                    (data/hna/permits.json)
     - workers:     LODES workers living in the town, first vs last year read, town vs county
                    (data/hna/lehd/place-resident-workers.json)
   Flag: the median signal moves the town's 10-year growth part by at least 25 homes and at least
   25% of that part, and at least two signals point the same way by 1.25x or more.
   Not tested: places under the small-place rule, places that cross county lines, and counties
   whose 10-year growth is under 50 homes (shares of almost nothing mean nothing).
2. Missing permit months: a year since 2019 with fewer than 12 months reported to BPS, for every
   place with a permit record, tested above or not.
3. Funded homes by income band. State-recorded affordable homes funded or building since 2023
   (data/market/development-activity.json), grouped by the band their program allows:
   rentals at or below 60% AMI (tax credits, Prop 123 concessionary debt), rentals averaging up
   to 90% AMI (Prop 123 equity, C.R.S. 29-32-104(1)(b)), middle-income tax credit (MIHTC),
   for-sale up to 100% AMI, land only (land banking, no homes yet) and band not recorded. Only
   awarded events set the band; an unfunded application does not. Only the first is set against renter need at or
   below 80% AMI, and only against HUD's homes short today (data/hna/chas_affordable_available.json,
   CHAS 2019-2023), which leaves out growth and homes lost, so it understates need. Flag: funded
   rentals at or below 60% AMI reach HUD's homes short today at or below 80% AMI. Such a town
   still needs its growth and loss rows checked before anyone says need is met.
4. County forecast pace: SDO's 2026-36 household growth vs its own 2015-25 estimates, flagged when
   under half, over double (and 100+ households apart), or falling.

Not here: the count's "short today" carry and tier rows, which only the place page's engine
(hub/hna-dola.js tenYear) computes.

Usage:
  python3 scripts/audit/count-reality-check.py [--out FILE.json] [--md FILE.md] [--compare OLD.json]
  --compare marks flags that are new, or whose gap grew by 25 homes or more, since OLD.json.
Exits 0 whatever it finds; 1 only when an input file is missing or malformed.
"""
from __future__ import annotations

import argparse
import json
import os
import statistics
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))

MIN_COUNTY_GROWTH = 50      # homes over 10 years
MIN_GAP_HOMES = 25
MIN_GAP_SHARE = 0.25        # of the town's growth part
AGREE = 1.25                # a signal "points the same way" at this ratio or beyond
WORSE_BY = 25               # homes, for --compare
PIPE_FROM_YEAR = 2023
PIPE_STAGES = ('funded', 'under_construction', 'land_funded')
BANDS = ('rent_le60', 'rent_avg90', 'rent_mihtc', 'own_le100', 'land_only', 'band_not_recorded')


def load(rel):
    with open(os.path.join(ROOT, rel), encoding='utf-8') as fh:
        return json.load(fh)


def share(a, b, min_b):
    if a is None or b is None or b < min_b:
        return None
    return a / b


FUNDED_EVENT_STAGES = ('funded', 'under_construction', 'land_funded')
MIN_PERMIT_YEARS = 5


def band(project):
    """The income band that a project's awarded programs allow (see the module docstring).

    Only awarded events count (funded, under construction, land funded); an application that was
    not funded says nothing about the homes. MIHTC is middle-income (average up to 80% AMI, homes
    up to 100%), so it never counts as a rental at or below 60% AMI."""
    progs = [(e.get('program') or '').lower() for e in project.get('events', []) if e.get('stage') in FUNDED_EVENT_STAGES]
    low = lambda t: 'mihtc' not in t and ('lihtc' in t or 'housing tax credit' in t)
    if any(low(t) or 'concessionary' in t for t in progs):
        return 'rent_le60'
    if any(k in t for t in progs for k in ('ahop', 'homeownership', 'for-sale')):
        return 'own_le100'
    if any('equity' in t for t in progs):
        return 'rent_avg90'
    if any('mihtc' in t for t in progs):
        return 'rent_mihtc'
    if progs and all('land banking' in t for t in progs):
        return 'land_only'
    return 'band_not_recorded'


def towns(inputs):
    P, SDO, SC, PM, LW = (inputs[k] for k in ('places', 'sdo_towns', 'sdo_counties', 'permits', 'workers'))
    years = PM['years']
    wy = sorted(int(y) for y in LW['meta']['years'])
    w0, w1 = str(wy[0]), str(wy[-1])
    out, skipped = [], {'cross_county': 0, 'too_small': 0, 'county_not_growing': 0, 'under_two_signals': 0}
    for g, r in sorted(P.items()):
        if r.get('cross_county'):
            skipped['cross_county'] += 1; continue
        if r.get('too_small'):
            skipped['too_small'] += 1; continue
        c = r['containing_county']; yrs = r['years']; ita = r['incremental_tenure_adjusted']
        # The share the count gives the town: shares.blended since HA #3517 (half household share, half
        # 2010-2024 growth share), else the household share. The county's growth is the town's growth part over it.
        own = r['shares'].get('blended') or r['shares']['household']
        if not own or 2026 not in yrs or 2036 not in yrs:
            skipped['county_not_growing'] += 1; continue
        grow = ita[yrs.index(2036)] - ita[yrs.index(2026)]
        county_grow = grow / own
        if county_grow < MIN_COUNTY_GROWTH:
            skipped['county_not_growing'] += 1; continue
        sig = {}
        t = SDO.get(g); ch = (SC.get(c) or {}).get('households')
        if t and ch:
            cy = dict(zip(ch['years'], ch['values']))
            th = t.get('occupiedhousingunits') or {}
            if th.get('2020') is not None and th.get('2025') is not None and 2020 in cy and 2025 in cy:
                sig['households_2020_25'] = share(th['2025'] - th['2020'], cy[2025] - cy[2020], 100)
        pp = PM['places'].get(g); pc = PM['counties'].get(c)
        gaps, permit_years = [], []
        if pp and pc:
            # Same years on both sides: only years the town reported in full (12 months) and the
            # county has a figure. A missing year is left out, never read as 0 homes.
            months = pp.get('months_reported') or [None] * len(years)
            ok = [i for i, y in enumerate(years)
                  if pp['units_total'][i] is not None and pc['units_total'][i] is not None and months[i] == 12]
            key = 'permits_%d_%d' % (years[0] % 100, years[-1] % 100)
            sig[key] = share(sum(pp['units_total'][i] for i in ok), sum(pc['units_total'][i] for i in ok), 100) \
                if len(ok) >= MIN_PERMIT_YEARS else None
            permit_years = [years[i] for i in ok]
            gaps = [y for y, m in zip(years, months) if (m is None or m < 12) and y >= 2019]
        lp = LW['places'].get(g); lc = LW['counties'].get(c)
        if lp and lc and lp['workers'].get(w0) is not None and lp['workers'].get(w1) is not None:
            sig['workers_%s_%s' % (w0[2:], w1[2:])] = share(
                lp['workers'][w1] - lp['workers'][w0], (lc['workers'].get(w1) or 0) - (lc['workers'].get(w0) or 0), 200)
        vals = [v for v in sig.values() if v is not None]
        if len(vals) < 2:
            skipped['under_two_signals'] += 1; continue
        med = statistics.median(vals)
        gap = (med - own) * county_grow
        hi = sum(1 for v in vals if v >= AGREE * own)
        lo = sum(1 for v in vals if v <= own / AGREE)
        flag = abs(gap) >= max(MIN_GAP_HOMES, MIN_GAP_SHARE * grow) and ((gap > 0 and hi >= 2) or (gap < 0 and lo >= 2))
        out.append({
            'geoid': g, 'name': r['name'], 'county': c,
            'growth_part_10yr': round(grow), 'count_share': round(own, 4),
            'signals': {k: (round(v, 4) if v is not None else None) for k, v in sig.items()},
            'signal_median': round(med, 4), 'signal_growth_10yr': round(med * county_grow),
            'gap_homes': round(gap), 'direction': 'count_low' if gap > 0 else 'count_high',
            'flag': bool(flag), 'permit_months_missing': gaps, 'permit_years_used': permit_years,
        })
    out.sort(key=lambda x: -abs(x['gap_homes']))
    return out, skipped


def funded(inputs, tested):
    DEV, AA = inputs['development'], inputs['chas_aa']
    by = {}
    for p in DEV['projects']:
        g = p.get('place_geoid')
        if not g or p.get('stage') not in PIPE_STAGES or (p.get('latest_year') or 0) < PIPE_FROM_YEAR or not p.get('total_units'):
            continue
        b = band(p)
        e = by.setdefault(g, {**{k: 0 for k in BANDS}, 'projects': []})
        e[b] += p['total_units']
        e['projects'].append({'name': p['name'], 'homes': p['total_units'], 'band': b, 'stage': p['stage'], 'year': p.get('latest_year')})
    rows = []
    for g, e in sorted(by.items()):
        tiers = (AA.get(g) or {}).get('tiers') or {}
        short80 = (tiers.get('80') or {}).get('homes_short_nested')
        short30 = (tiers.get('30') or {}).get('homes_short_nested')
        t = tested.get(g)
        rows.append({
            'geoid': g, 'name': (AA.get(g) or {}).get('name') or g,
            'funded_total': sum(e[k] for k in BANDS),
            **{k: e[k] for k in BANDS},
            'hud_short_today_le30': short30, 'hud_short_today_le80': short80,
            'growth_part_10yr': t['growth_part_10yr'] if t else None,
            'flag': short80 is not None and e['rent_le60'] > 0 and e['rent_le60'] >= short80,
            'projects': e['projects'],
        })
    rows.sort(key=lambda x: -x['funded_total'])
    return rows


def permit_gaps(inputs):
    """Every place with a BPS permit record, tested or not: years since 2019 with fewer than 12
    months reported (or none). Kept apart from the growth test so its exclusions hide nothing."""
    PM = inputs['permits']; years = PM['years']; out = []
    for g, pp in sorted(PM['places'].items()):
        months = pp.get('months_reported') or [None] * len(years)
        miss = [y for y, m in zip(years, months) if y >= 2019 and (m is None or m < 12)]
        if miss:
            out.append({'geoid': g, 'name': pp.get('name') or g, 'county': pp.get('containingCounty'), 'years_missing': miss})
    out.sort(key=lambda x: (-len(x['years_missing']), x['name']))
    return out


def counties(inputs):
    SC, PM = inputs['sdo_counties'], inputs['permits']['counties']
    out = []
    for c, v in sorted(SC.items()):
        h = dict(zip(v['households']['years'], v['households']['values']))
        if not all(y in h for y in (2015, 2025, 2026, 2036)):
            continue
        fut, past = h[2036] - h[2026], h[2025] - h[2015]
        ratio = fut / past if past > 0 else None
        flag = fut < 0 or (ratio is not None and (ratio < 0.5 or ratio > 2) and abs(fut - past) >= 100)
        out.append({'county': c, 'name': v['name'], 'households_next_10': fut, 'households_past_10': past,
                    'ratio': round(ratio, 2) if ratio is not None else None,
                    'permits_past_10': sum(x or 0 for x in (PM.get(c) or {}).get('units_total') or []), 'flag': bool(flag)})
    out.sort(key=lambda x: -abs(x['households_next_10'] - x['households_past_10']))
    return out


def compare(result, old):
    prev = {t['geoid']: t for t in (old or {}).get('towns', []) if t.get('flag')}
    for t in result['towns']:
        if not t['flag']:
            continue
        p = prev.get(t['geoid'])
        t['change'] = 'new' if not p else ('worse' if abs(t['gap_homes']) - abs(p['gap_homes']) >= WORSE_BY else None)
    now = {t['geoid'] for t in result['towns'] if t['flag']}
    result['summary']['cleared_since_last'] = sorted(g for g in prev if g not in now)
    result['summary']['new'] = sum(1 for t in result['towns'] if t.get('change') == 'new')
    result['summary']['worse'] = sum(1 for t in result['towns'] if t.get('change') == 'worse')


def run():
    inputs = {
        'places': load('data/hna/projections/places.json')['places'],
        'sdo_towns': load('data/hna/sdo-muni-households.json')['towns'],
        'sdo_counties': load('data/hna/sdo-household-check.json')['counties'],
        'permits': load('data/hna/permits.json'),
        'workers': load('data/hna/lehd/place-resident-workers.json'),
        'development': load('data/market/development-activity.json'),
        'chas_aa': load('data/hna/chas_affordable_available.json')['places'],
    }
    tw, skipped = towns(inputs)
    tested = {t['geoid']: t for t in tw}
    fd = funded(inputs, tested)
    ct = counties(inputs)
    pg = permit_gaps(inputs)
    fl = [t for t in tw if t['flag']]
    return {
        'meta': {
            'what': 'Count reality check: town 10-year counts against what each town did. Flags only; changes no figure.',
            'generator': 'scripts/audit/count-reality-check.py',
            'rules': {'min_gap_homes': MIN_GAP_HOMES, 'min_gap_share_of_growth': MIN_GAP_SHARE, 'signals_agree_at': AGREE,
                      'min_county_growth_homes': MIN_COUNTY_GROWTH, 'funded_since': PIPE_FROM_YEAR},
            'inputs': {'workers_years': inputs['workers']['meta']['years'], 'permit_years': inputs['permits']['years'],
                       'projections_generated': load('data/hna/projections/places.json')['meta'].get('generated_at')},
        },
        'summary': {
            'towns_tested': len(tw), 'towns_flagged': len(fl),
            'count_low': sum(1 for t in fl if t['direction'] == 'count_low'),
            'count_high': sum(1 for t in fl if t['direction'] == 'count_high'),
            'not_tested': skipped,
            'permit_months_missing': len(pg),
            'permit_months_missing_tested_towns': sum(1 for t in tw if t['permit_months_missing']),
            'funded_reaches_hud_short_le80': sum(1 for f in fd if f['flag']),
            'counties_flagged': sum(1 for c in ct if c['flag']),
        },
        'towns': tw, 'funded': fd, 'counties': ct, 'permit_gaps': pg,
    }


def pct(v):
    return '' if v is None else '%d%%' % round(v * 100)


def markdown(res, limit=25):
    s = res['summary']
    lines = [
        '### Count reality check',
        '',
        f"**{s['towns_flagged']} of {s['towns_tested']} towns flagged** ({s['count_low']} count looks low, {s['count_high']} looks high)"
        + (f"; {s['new']} new, {s['worse']} worse than {s.get('compared_to', 'the last run')}" if 'new' in s else '') + '.',
        f"Also: {s['permit_months_missing']} places with a permit record miss months since 2019 ({s['permit_months_missing_tested_towns']} of them tested above); {s['funded_reaches_hud_short_le80']} towns whose funded rentals at or below 60% AMI reach HUD's homes short today at or below 80% AMI; {s['counties_flagged']} counties whose forecast is far from the last 10 years.",
        '',
        'A flag means: check the town before quoting its count. Count\'s share = the town\'s share of county growth in `data/hna/projections/places.json`. '
        'Signals, each the town\'s share of the county\'s change: Households = SDO 2020-25 (`sdo-muni-households.json` vs `sdo-household-check.json`); '
        'Permits = Census BPS homes permitted 2016-25, years the town reported all 12 months (`permits.json`); '
        'Resident workers = LODES workers living there, first to last year read (`lehd/place-resident-workers.json`). '
        f"Flag: the middle signal moves the 2026-36 growth part by at least {MIN_GAP_HOMES} homes and {round(MIN_GAP_SHARE * 100)}% of it (the Gap), "
        f"and at least two signals point the same way by {AGREE}x. Funded homes count only awarded programs since {PIPE_FROM_YEAR}.",
        '',
        '| Town | Growth part (homes) | Count\'s share | Households | Permits | Resident workers | Gap (homes) | Note |',
        '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ]
    for t in [t for t in res['towns'] if t['flag']][:limit]:
        sg = list(t['signals'].items())
        get = lambda pre: next((v for k, v in sg if k.startswith(pre)), None)
        note = []
        if t.get('change'):
            note.append(t['change'])
        if t['permit_months_missing']:
            note.append('permit months missing ' + ' '.join(map(str, t['permit_months_missing'])))
        lines.append(f"| {t['name']} | {t['growth_part_10yr']:,} | {pct(t['count_share'])} | {pct(get('households'))} | {pct(get('permits'))} | {pct(get('workers'))} | {t['gap_homes']:+,} | {'; '.join(note)} |")
    rest = s['towns_flagged'] - min(limit, s['towns_flagged'])
    if rest > 0:
        lines.append(f'\n{rest} more flagged towns in the full report (JSON artifact of this run).')
    if s.get('cleared_since_last'):
        lines.append('\nNo longer flagged: ' + ', '.join(s['cleared_since_last']))
    return '\n'.join(lines) + '\n'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out'); ap.add_argument('--md'); ap.add_argument('--compare')
    ap.add_argument('--compare-label', default='the last run', help='what --compare is, for the report')
    a = ap.parse_args()
    try:
        res = run()
    except (OSError, KeyError, ValueError) as e:
        print(f'::error::count reality check could not read its inputs: {e!r}', file=sys.stderr)
        return 1
    if a.compare and os.path.exists(a.compare):
        with open(a.compare, encoding='utf-8') as fh:
            compare(res, json.load(fh))
        res['summary']['compared_to'] = a.compare_label
    if a.out:
        with open(a.out, 'w', encoding='utf-8') as fh:
            json.dump(res, fh, indent=1, ensure_ascii=False)
    md = markdown(res)
    if a.md:
        with open(a.md, 'w', encoding='utf-8') as fh:
            fh.write(md)
    print(md)
    return 0


if __name__ == '__main__':
    sys.exit(main())
