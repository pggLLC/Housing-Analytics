"""Recent signals of where a county's growth is landing, for one town (shared by the place-share build and the
count reality check, so the two read the same numbers).

Each signal is the town's share of its county's change:
  households_2020_25: SDO town households 2020-25 over SDO county households 2020-25
                      (data/hna/sdo-muni-households.json, data/hna/sdo-household-check.json); county change >= 100
  permits_YY_YY:      Census BPS homes permitted, town over county, only years the town reported all 12 months,
                      at least 5 such years (data/hna/permits.json); county total >= 100
  workers_YY_YY:      LODES workers living in the town, first to last year read, town over county
                      (data/hna/lehd/place-resident-workers.json); county change >= 200
A signal is None when its inputs are missing or the county's change is too small to share out.
"""
from __future__ import annotations

MIN_PERMIT_YEARS = 5


def share(a, b, min_b):
    if a is None or b is None or b < min_b:
        return None
    return a / b


def town_signals(geoid, county, sdo_towns, sdo_counties, permits, workers):
    """Return (signals, permit_years_used, permit_gap_years) for one town."""
    sig = {}
    t = sdo_towns.get(geoid)
    ch = (sdo_counties.get(county) or {}).get('households')
    if t and ch:
        cy = dict(zip(ch['years'], ch['values']))
        th = t.get('occupiedhousingunits') or {}
        if th.get('2020') is not None and th.get('2025') is not None and 2020 in cy and 2025 in cy:
            sig['households_2020_25'] = share(th['2025'] - th['2020'], cy[2025] - cy[2020], 100)
    years = permits['years']
    pp = permits['places'].get(geoid)
    pc = permits['counties'].get(county)
    gaps, used = [], []
    if pp and pc:
        # Same years on both sides: only years the town reported in full (12 months) and the county has a figure.
        # A missing year is left out, never read as 0 homes.
        months = pp.get('months_reported') or [None] * len(years)
        ok = [i for i, y in enumerate(years)
              if pp['units_total'][i] is not None and pc['units_total'][i] is not None and months[i] == 12]
        key = 'permits_%d_%d' % (years[0] % 100, years[-1] % 100)
        sig[key] = share(sum(pp['units_total'][i] for i in ok), sum(pc['units_total'][i] for i in ok), 100) \
            if len(ok) >= MIN_PERMIT_YEARS else None
        used = [years[i] for i in ok]
        gaps = [y for y, m in zip(years, months) if (m is None or m < 12) and y >= 2019]
    wy = sorted(int(y) for y in workers['meta']['years'])
    w0, w1 = str(wy[0]), str(wy[-1])
    lp = workers['places'].get(geoid)
    lc = workers['counties'].get(county)
    if lp and lc and lp['workers'].get(w0) is not None and lp['workers'].get(w1) is not None:
        sig['workers_%s_%s' % (w0[2:], w1[2:])] = share(
            lp['workers'][w1] - lp['workers'][w0], (lc['workers'].get(w1) or 0) - (lc['workers'].get(w0) or 0), 200)
    return sig, used, gaps
