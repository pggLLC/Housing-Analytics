#!/usr/bin/env python3
"""Build data/hna/assessor-sales.json: recorded home sale prices by town and county,
from county assessor records.

Why: the Census median home value is what owners say their home is worth, deed-restricted
homes included, and its top bracket is "$2,000,000 or more"; Zillow's typical value is a
model of market homes. In towns like Aspen the two differ fourfold. Recorded sale prices
are the third, independent reading: what homes actually sold for.

Sources, one per county, each read from a public county or state service (no login):
  - Pitkin: the county's own parcel service (maps.pitkincounty.com), which carries each
    parcel's last recorded sale and marks housing-authority (deed-restricted) accounts.
  - Gunnison: the Assessor's free sales file (every recorded sale, with the Assessor's
    own qualified / not-qualified call), joined to the State of Colorado parcel layer for
    location.
  - Others: the State of Colorado public parcel layer (gis.colorado.gov), last recorded
    sale per parcel as each county reports it to the state (most report once a year).

Rules:
  - Residential homes only (single-family, condo and townhome, duplex, mobile home); land,
    commercial, agricultural and fractional shares are left out.
  - Sales of $25,000 or more. One price recorded on several parcels on one day is a bulk or
    portfolio sale, not a home's price, and is left out.
  - The window is the 24 months ending at the county's latest recorded sale, so a county
    that reports once a year is not cut short.
  - A town or county gets a median only with 20 or more sales; under that the count shows
    and the median is withheld with the reason.
  - Only counts and medians are written. No parcel, address, owner or buyer is kept.

Towns are assigned by the parcel's centre point inside the Census place boundary in
data/co-place-boundaries.geojson.

Usage:
  python3 scripts/hna/build_assessor_sales.py                 # every county below
  python3 scripts/hna/build_assessor_sales.py pitkin routt    # only these (merges)
"""
from __future__ import annotations

import argparse
import datetime as dt
import io
import json
import math
import os
import re
import statistics
import sys
import time
import urllib.parse
import urllib.request

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
OUT = os.path.join(ROOT, 'data', 'hna', 'assessor-sales.json')
PLACES = os.path.join(ROOT, 'data', 'co-place-boundaries.geojson')
TRACTS = os.path.join(ROOT, 'data', 'market', 'tract_boundaries_co.geojson')
TRACT_OUT = os.path.join(ROOT, 'data', 'hna', 'assessor-sales-tracts.json')
HOME_COUNTY = os.path.join(ROOT, 'data', 'hna', 'derived', 'place_county_lookup.json')
CROSS_COUNTY = os.path.join(ROOT, 'data', 'hna', 'cross-county-places.json')


def load_json(path):
    with open(path) as f:
        return json.load(f)


def town_counties():
    """Each town's main county, and for a town in more than one county, its share of people in each."""
    home = load_json(HOME_COUNTY)['places']
    shares = {}
    for g, p in (load_json(CROSS_COUNTY).get('places') or {}).items():
        tot = sum(x.get('population') or 0 for x in p.get('all_counties') or [])
        if tot:
            shares[g] = {x['fips']: (x.get('population') or 0) / tot for x in p['all_counties']}
    return home, shares

STATE_LAYER = 'https://gis.colorado.gov/Public/rest/services/Address_and_Parcel/Colorado_Public_Parcels/MapServer/0'
STATE_PAGE = 'https://gis.colorado.gov/public/rest/services/Address_and_Parcel'
MIN_PRICE = 25000
MIN_N = 20
# Price steps for each tract's sales (the buyer market area counts the sales at or under a price a household can pay):
# every $25,000 to $1,000,000, then wider steps. A tract's steps are written only with MIN_N or more sales, like a median.
PRICE_EDGES = list(range(50000, 1000001, 25000)) + [1250000, 1500000, 2000000, 3000000]
WINDOW_MONTHS = 24
UA = {'User-Agent': 'COHO Analytics assessor-sales build (cohoanalytics.com)'}


def get(url, params=None, timeout=180, tries=4):
    if params:
        url = url + '?' + urllib.parse.urlencode(params)
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
                return r.read()
        except Exception as e:  # network blips: back off and retry
            if i == tries - 1:
                raise
            time.sleep(2 ** i * 3)
    raise RuntimeError('unreachable')


def getjson(url, params=None):
    d = json.loads(get(url, params))
    if isinstance(d, dict) and d.get('error'):
        raise RuntimeError('%s: %s' % (url, d['error']))
    return d


def iso(v):
    """Sale dates as the counties write them: epoch ms, 2026-07-09, 20260709(000000), 7/9/2026( 00:00:00)."""
    if v is None or v == '':
        return None
    if isinstance(v, (int, float)) or re.fullmatch(r'\d{11,13}', str(v)):
        return dt.datetime.fromtimestamp(int(v) / 1000, dt.timezone.utc).date().isoformat()
    if isinstance(v, dt.datetime):
        return v.date().isoformat()
    s = str(v).strip()
    m = re.match(r'^(\d{4})-(\d{2})-(\d{2})', s) or re.match(r'^(\d{4})(\d{2})(\d{2})', s)
    if m:
        return '-'.join(m.groups())
    m = re.match(r'^(\d{1,2})/(\d{1,2})/(\d{4})', s)
    if m:
        return '%s-%02d-%02d' % (m.group(3), int(m.group(1)), int(m.group(2)))
    return None


def num(v):
    try:
        n = float(str(v).replace(',', '').replace('$', ''))
    except (TypeError, ValueError):
        return None
    return None if math.isnan(n) else n


# ---- places -------------------------------------------------------------------------------

def load_places():
    d = load_json(PLACES)
    out = []
    for f in d['features']:
        g = f['geometry']
        polys = g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]
        xs = [p[0] for poly in polys for p in poly[0]]
        ys = [p[1] for poly in polys for p in poly[0]]
        out.append((f['properties']['geoid'], f['properties']['name'], polys, (min(xs), min(ys), max(xs), max(ys))))
    return out


def _in_ring(x, y, ring):
    c, j = False, len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / ((yj - yi) or 1e-12) + xi:
            c = not c
        j = i
    return c


def place_of(x, y, places):
    for geoid, name, polys, (a, b, c, d) in places:
        if a <= x <= c and b <= y <= d:
            for poly in polys:
                if _in_ring(x, y, poly[0]) and not any(_in_ring(x, y, h) for h in poly[1:]):
                    return geoid
    return None


def load_tracts():
    out = []
    for f in load_json(TRACTS)['features']:
        g = f['geometry']
        polys = g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]
        xs = [p[0] for poly in polys for p in poly[0]]
        ys = [p[1] for poly in polys for p in poly[0]]
        out.append((f['properties']['GEOID'], polys, (min(xs), min(ys), max(xs), max(ys))))
    return out


def tract_of(x, y, tracts):
    for geoid, polys, (a, b, c, d) in tracts:
        if a <= x <= c and b <= y <= d:
            for poly in polys:
                if _in_ring(x, y, poly[0]) and not any(_in_ring(x, y, h) for h in poly[1:]):
                    return geoid
    return None


def price_steps(prices):
    """Sales at or under each PRICE_EDGES price, then the total (the last step has no upper limit)."""
    ps = sorted(prices)
    out, i = [], 0
    for e in PRICE_EDGES:
        while i < len(ps) and ps[i] <= e:
            i += 1
        out.append(i)
    return out + [len(ps)]


def ring_centre(geom):
    rings = (geom or {}).get('rings') or []
    pts = [p for r in rings for p in r]
    if not pts:
        return None
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    return ((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2)


# ---- readers: each yields dicts {key, price, date, type, deed_restricted, x, y} ---------------

def pitkin():
    url = 'https://maps.pitkincounty.com/arcgis/rest/services/Hosted/Parcels/FeatureServer/0/query'
    fields = 'objectid,parcel,account_type,abstractdesc1,sale_price,sale_date'
    off = 0
    while True:
        d = getjson(url, dict(where='1=1', outFields=fields, returnGeometry='false', returnCentroid='true',
                              outSR=4326, resultOffset=off, resultRecordCount=2000, orderByFields='objectid', f='json'))
        fs = d.get('features') or []
        for f in fs:
            a, c = f['attributes'], f.get('centroid') or {}
            desc = a.get('abstractdesc1') or ''
            acct = a.get('account_type') or ''
            if not desc.startswith('Residential-') or acct == 'FRACTIONAL' or 'Not Integral' in desc:
                continue
            t = ('single_family' if ('Single Family' in desc or 'Manufactured' in desc)
                 else 'condo_townhome' if ('Condominium' in desc or 'Townhouse' in desc) else 'other')
            yield dict(key=a.get('parcel'), price=num(a.get('sale_price')), date=iso(a.get('sale_date')), type=t,
                       deed_restricted=acct == 'HOUSING AUTH', x=c.get('x'), y=c.get('y'))
        if not fs or not d.get('exceededTransferLimit'):
            break
        off += len(fs)


def state_pages(where, fields, geometry=True):
    """Every row of the state layer for a where clause, 1000 at a time (the layer's cap)."""
    ids = getjson(STATE_LAYER + '/query', dict(where=where, returnIdsOnly='true', f='json')).get('objectIds') or []
    ids.sort()
    for i in range(0, len(ids), 500):
        chunk = ids[i:i + 500]
        p = dict(objectIds=','.join(map(str, chunk)), outFields=fields, f='json',
                 returnGeometry='true' if geometry else 'false')
        if geometry:
            p.update(outSR=4326, maxAllowableOffset=0.0005, geometryPrecision=5)
        for f in getjson(STATE_LAYER + '/query', p).get('features') or []:
            yield f


def years_since(first):
    """A saleDate filter for every year from `first` to this year (the layer's dates are text in mixed formats)."""
    return '(' + ' OR '.join("saleDate LIKE '%%%d%%'" % y for y in range(first, dt.date.today().year + 1)) + ')'


def state_reader(county, classify, recent_only=True):
    """With recent_only, asks the layer for sales from two years before this one; build_county asks again from an
    earlier year when a county's window starts before that (Codex, PR #3150: Rio Grande's window began in 2023)."""
    def read(since=None):
        where = "countyName='%s' AND salePrice IS NOT NULL AND salePrice <> '' AND salePrice <> '0'" % county
        if recent_only:
            where += ' AND ' + years_since(since or dt.date.today().year - 2)
        for f in state_pages(where, 'parcel_id,landUseCde,landUseDsc,saleDate,salePrice'):
            a = f['attributes']
            t = classify(str(a.get('landUseCde') or '').strip().upper(), str(a.get('landUseDsc') or '').strip().upper())
            if not t:
                continue
            c = ring_centre(f.get('geometry'))
            yield dict(key=a.get('parcel_id'), price=num(a.get('salePrice')), date=iso(a.get('saleDate')), type=t,
                       deed_restricted=None, x=c and c[0], y=c and c[1])
    read.recent = recent_only
    return read


def dpt_codes(code, desc):
    """Colorado Division of Property Taxation abstract codes: 12xx are residential improvements."""
    codes = [c.strip() for c in code.split(',')]
    if '1212' in codes:
        return 'single_family'
    if '1230' in codes:
        return 'condo_townhome'
    if any(c in ('1215', '1220', '1225', '1235') for c in codes):
        return 'other'
    return None


NOT_HOMES = ('VACANT', 'LAND', 'COMMON', 'COMMERCIAL', 'INDUSTRIAL', 'AGRIC', 'EXEMPT', 'APARTMENT', 'OFFICE',
             'RETAIL', 'WAREHOUSE', 'SPECIAL', 'MERCHAND', 'POLITICAL', 'R&D', 'HOTEL', 'LODG')


def by_desc(code, desc):
    """Counties that describe each parcel in words (Arapahoe, Broomfield, Denver, Jefferson, Weld, Elbert,
    Montezuma). A plain "Residential" is a home of unstated type; those counties list vacant land apart."""
    if any(w in desc for w in NOT_HOMES) and 'FARM/RANCH RESIDENCE' not in desc:
        return None
    if any(w in desc for w in ('CONDO', 'TOWNH', 'ROWHOUSE', 'ATTACHED')):
        return 'condo_townhome'
    if 'SINGLE' in desc or desc.startswith('SFR') or 'FARM/RANCH RESIDENCE' in desc:
        return 'single_family'
    if any(w in desc for w in ('DUPLEX', 'TRIPLEX', 'MANUFACTURED', 'MOBILE')):
        return 'other'
    if desc == 'RESIDENTIAL':
        return 'other'
    return None


def routt(code, desc):
    if 'FRACTIONAL' in desc:
        return None
    if code in ('SF', 'AGRES', 'AGRES NI'):
        return 'single_family'
    if code in ('CONDO', 'THM'):
        return 'condo_townhome'
    if code in ('DUPLEX', 'MH'):
        return 'other'
    return None


def san_juan(code, desc):
    return {'RS': 'single_family', 'CD': 'condo_townhome', 'TH': 'condo_townhome', 'MH': 'other'}.get(code)


def gunnison():
    """Assessor sales file: every recorded sale, with the Assessor's qualified call."""
    import openpyxl
    data = get('https://gunnisoncounty.org/DocumentCenter/View/17365/Public-Data---SALES-10726')
    ws = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True).active
    it = ws.iter_rows(values_only=True)
    head = [str(h or '').strip().upper() for h in next(it)]
    sales = {}
    for r in it:
        d = dict(zip(head, r))
        if d.get('TYPE OF TRANSACTION') != 'QUALIFIED SALE' or d.get('ACCOUNT TYPE') != 'Residential':
            continue
        pt, built = d.get('PROPERTY TYPE') or '', str(d.get('BUILT AS DESCRIPTION') or '').upper()
        if pt == 'Condo' or 'TOWNHOUSE' in built:
            t = 'condo_townhome'
        elif pt == 'Residential':
            t = 'other' if 'DUPLEX' in built else 'single_family'
        elif pt == 'Mobile Home':
            t = 'other'
        else:
            continue
        key = re.sub(r'\D', '', str(d.get('PARCEL NO') or ''))
        date = iso(d.get('SALE DATE'))
        if not key or not date:
            continue
        prev = sales.get(key)
        if not prev or date > prev['date']:   # last sale per parcel, as the other counties give
            sales[key] = dict(key=key, price=num(d.get('SALE PRICE')), date=date, type=t, deed_restricted=None)
    # Locate each parcel from the state layer's shape for the same parcel number.
    where = "countyName='Gunnison'"
    for f in state_pages(where, 'parcel_id'):
        k = re.sub(r'\D', '', str(f['attributes'].get('parcel_id') or ''))
        if k in sales and 'x' not in sales[k]:
            c = ring_centre(f.get('geometry'))
            if c:
                sales[k]['x'], sales[k]['y'] = c
    for s in sales.values():
        yield s


def locate(county, field, keys):
    """Centre points from the state layer for the given account or parcel numbers in one county."""
    out, keys = {}, sorted(set(k for k in keys if k))
    for i in range(0, len(keys), 150):
        chunk = keys[i:i + 150]
        where = "countyName='%s' AND %s IN (%s)" % (county, field, ','.join("'%s'" % k.replace("'", '') for k in chunk))
        d = getjson(STATE_LAYER + '/query', dict(where=where, outFields=field, returnGeometry='true', outSR=4326,
                                                 maxAllowableOffset=0.0005, geometryPrecision=5, f='json'))
        for f in d.get('features') or []:
            k, c = str(f['attributes'].get(field) or '').strip(), ring_centre(f.get('geometry'))
            if k and c and k not in out:
                out[k] = c
    return out


COUNTIES = {
    'pitkin': dict(fips='08097', name='Pitkin', read=pitkin, deed_flag=True,
                   source='Pitkin County Assessor parcel records (county map service), last recorded sale per parcel',
                   url='https://maps.pitkincounty.com/arcgis/rest/services/Hosted/Parcels/FeatureServer/0',
                   note='Housing-authority (deed-restricted) homes are marked by the Assessor and shown apart.'),
    'gunnison': dict(fips='08051', name='Gunnison', read=gunnison, deed_flag=False,
                     source='Gunnison County Assessor sales file, qualified sales only',
                     url='https://www.gunnisoncounty.org/821/Database-Downloads',
                     note='The Assessor marks each sale qualified (an open-market sale) or not; only qualified sales count. Deed-restricted homes are not marked.'),
    'routt': dict(fips='08107', name='Routt', read=state_reader('Routt', routt), deed_flag=False,
                  source='State of Colorado public parcel layer, as Routt County reports it',
                  url=STATE_PAGE, note='Fractional shares are left out. Deed-restricted homes are not marked.'),
    'eagle': dict(fips='08037', name='Eagle', read=state_reader('Eagle', dpt_codes), deed_flag=False,
                  source='State of Colorado public parcel layer, as Eagle County reports it',
                  url=STATE_PAGE, condos_short=True,
                  note='Most condominium units are not separate parcels in the state layer, so condo sales are undercounted and the median leans to single-family homes. Deed-restricted homes are not marked.'),
    'hinsdale': dict(fips='08053', name='Hinsdale', read=state_reader('Hinsdale', dpt_codes), deed_flag=False,
                     source='State of Colorado public parcel layer, as Hinsdale County reports it', url=STATE_PAGE,
                     note='Deed-restricted homes are not marked.'),
    'gilpin': dict(fips='08047', name='Gilpin', read=state_reader('Gilpin', dpt_codes), deed_flag=False,
                   source='State of Colorado public parcel layer, as Gilpin County reports it', url=STATE_PAGE,
                   note='Deed-restricted homes are not marked.'),
    'san-juan': dict(fips='08111', name='San Juan', read=state_reader('San Juan', san_juan), deed_flag=False,
                     source='State of Colorado public parcel layer, as San Juan County reports it', url=STATE_PAGE,
                     note='Deed-restricted homes are not marked.'),
    'mesa': dict(fips='08077', name='Mesa', read=state_reader('Mesa', dpt_codes), deed_flag=False,
                 source='State of Colorado public parcel layer, as Mesa County reports it', url=STATE_PAGE,
                 note='Deed-restricted homes are not marked.'),
    'rio-grande': dict(fips='08105', name='Rio Grande', read=state_reader('Rio Grande', dpt_codes), deed_flag=False,
                       source='State of Colorado public parcel layer, as Rio Grande County reports it', url=STATE_PAGE,
                       note='Deed-restricted homes are not marked.'),
}
for _slug, _name, _fips, _recent, _note in (
        ('arapahoe', 'Arapahoe', '08005', True, ''),
        ('broomfield', 'Broomfield', '08014', True, ''),
        ('denver', 'Denver', '08031', True, ''),
        ('jefferson', 'Jefferson', '08059', True, ''),
        ('weld', 'Weld', '08123', True, 'The county records homes only as "Residential", so sales are not split by type. '),
        ('elbert', 'Elbert', '08039', True, 'The county records homes only as "Residential", so sales are not split by type. '),
        ('montezuma', 'Montezuma', '08083', False, 'The county records homes only as "Residential", so sales are not split by type. ')):
    COUNTIES[_slug] = dict(fips=_fips, name=_name, read=state_reader(_name, by_desc, recent_only=_recent), deed_flag=False,
                           source='State of Colorado public parcel layer, as %s County reports it' % _name, url=STATE_PAGE,
                           note=_note + 'Deed-restricted homes are not marked.')

# Counties checked and not usable yet, with the reason (so the page can say so).
NOT_YET = {
    'Garfield': 'The state layer gives Garfield sale prices, but its land-use codes do not say which parcels are homes.',
    'La Plata': 'The state layer marks La Plata parcels only as "Residential", which mixes homes with vacant lots.',
    'Archuleta': 'The state layer gives Archuleta sale prices under codes it does not describe.',
    'Lake': 'The state layer has no sale dates for Lake County.',
    'Summit': 'Summit County sends no sale prices to the state layer and has no public sales file found yet.',
    'San Miguel': 'San Miguel County sends no sale prices to the state layer and has no public sales file found yet.',
    'Grand': 'Grand County sends no sale prices to the state layer and has no public sales file found yet.',
    'Chaffee': 'Chaffee County sends no sale prices to the state layer and has no public sales file found yet.',
    'Adams': 'The state layer marks Adams parcels only as "Residential", which does not separate homes from residential lots.',
    'Rio Blanco': 'The state layer has no sale dates for Rio Blanco County.',
    'El Paso': 'El Paso posts three months of sales at a time; a 24-month window builds up from next year.',
    'Boulder': 'Boulder County\'s posted sales list is complete for July 2022 to June 2024 only; later months hold a small share of sales.',
}


# ---- aggregate ----------------------------------------------------------------------------

def months_before(iso_date, months):
    y, m, d = map(int, iso_date.split('-'))
    m -= months
    while m <= 0:
        m += 12
        y -= 1
    # Keep the day, clamped to the target month's last day (2026-07-31 less 24 months is 2024-07-31; 2026-03-31
    # less one month is 2026-02-28).
    last = (dt.date(y + (m == 12), m % 12 + 1, 1) - dt.timedelta(days=1)).day
    return '%04d-%02d-%02d' % (y, m, min(d, last))


def stats(prices):
    n = len(prices)
    if n < MIN_N:
        return dict(n=n, median=None, why='fewer than %d sales' % MIN_N)
    q = statistics.quantiles(prices, n=4, method='inclusive')
    return dict(n=n, median=round(statistics.median(prices)), p25=round(q[0]), p75=round(q[2]))


def summarise(sales, deed_flag):
    out = dict(all=stats([s['price'] for s in sales]))
    for t in ('single_family', 'condo_townhome', 'other'):
        out[t] = stats([s['price'] for s in sales if s['type'] == t and not s.get('deed_restricted')])
    if deed_flag:
        out['market'] = stats([s['price'] for s in sales if not s['deed_restricted']])
        out['deed_restricted'] = stats([s['price'] for s in sales if s['deed_restricted']])
    return out


def build_county(slug, places, names, home, shares, tracts):
    c = COUNTIES[slug]
    today = dt.date.today().isoformat()

    def fetch(**kw):
        raw = [s for s in c['read'](**kw) if s.get('key') and s.get('date') and s.get('price')]
        # One row per parcel and sale (some services repeat a parcel for each co-owner).
        seen, out = set(), []
        for s in raw:
            k = (s['key'], s['date'])
            if k not in seen:
                seen.add(k)
                out.append(s)
        return out

    rows = fetch()
    # A sale dated after today is a keying error in the county's record; it must not set the window.
    latest = max(s['date'] for s in rows if s['date'] <= today)
    first_asked = dt.date.today().year - 2
    if getattr(c['read'], 'recent', False) and int(months_before(latest, WINDOW_MONTHS)[:4]) < first_asked:
        rows = fetch(since=int(months_before(latest, WINDOW_MONTHS)[:4]))
        latest = max(s['date'] for s in rows if s['date'] <= today)
    future = sum(1 for s in rows if s['date'] > today)
    rows = [s for s in rows if s['date'] <= today]
    start = months_before(latest, WINDOW_MONTHS)
    rows = [s for s in rows if start < s['date'] <= latest and s['price'] >= MIN_PRICE]
    bulk = {}
    for s in rows:
        bulk[(s['date'], s['price'])] = bulk.get((s['date'], s['price']), 0) + 1
    dropped_bulk = sum(1 for s in rows if bulk[(s['date'], s['price'])] > 1)
    rows = [s for s in rows if bulk[(s['date'], s['price'])] == 1]
    # Each year of the window should hold a like number of sales. Where one year holds under half the other's, the
    # county's records are not complete for the window (Boulder's posted list, 2 Dec 2026), and the county is not built.
    mid = months_before(latest, WINDOW_MONTHS // 2)
    halves = [sum(1 for s in rows if s['date'] <= mid), sum(1 for s in rows if s['date'] > mid)]
    if min(halves) < 0.5 * max(halves):
        mon = lambda d: dt.date.fromisoformat(d).strftime('%B %Y')
        why = ('%s County\'s records hold %d sales from %s to %s and %d from %s to %s, so they are not complete for the '
               'whole window.' % (c['name'], halves[0], mon(start), mon(mid), halves[1], mon(mid), mon(latest)))
        print('%s: not built. %s' % (c['name'], why), file=sys.stderr)
        return None, why, None
    by_place = {}
    by_tract = {}
    unplaced = 0
    outside_tracts = 0
    for s in rows:
        # A sale with no location counts in the county's totals only: it may lie inside a town, so it joins
        # neither a town nor the unincorporated group (Codex, PR #3150).
        if s.get('x') is None:
            unplaced += 1
            continue
        g = place_of(s['x'], s['y'], places)
        by_place.setdefault(g or 'unincorporated', []).append(s)
        # The tract, for the buyer market area. A centre that falls in no tract of this county (a boundary or a
        # simplified tract edge) counts in the county's totals only.
        t = tract_of(s['x'], s['y'], tracts)
        if t and t[:5] == c['fips']:
            by_tract.setdefault(t, []).append(s)
        else:
            outside_tracts += 1
    county = dict(name=c['name'] + ' County', source=c['source'], source_url=c['url'], note=c['note'],
                  window=dict(start=start, end=latest), sales=len(rows), sales_each_year=halves, bulk_sales_dropped=dropped_bulk, future_dated_dropped=future,
                  sales_without_location=unplaced, summary=summarise(rows, c['deed_flag']),
                  condos_undercounted=bool(c.get('condos_short')))
    places_out, other = {}, 0
    for g, ss in by_place.items():
        if g == 'unincorporated':
            county['unincorporated'] = summarise(ss, c['deed_flag'])
            continue
        # A town in more than one county takes its figure from its main county only, so one county's build never
        # overwrites another's; sales in the part of a town whose main county is another are counted here only.
        if home.get(g, c['fips']) != c['fips']:
            other += len(ss)
            continue
        places_out[g] = dict(name=names[g], county_fips=c['fips'], window=dict(start=start, end=latest),
                             summary=summarise(ss, c['deed_flag']))
        if g in shares:
            places_out[g]['county_part'] = dict(fips=c['fips'], share_of_people=round(shares[g].get(c['fips'], 0), 3))
    county['sales_in_other_county_towns'] = other
    tract_counts = dict(sales=len(rows), in_tracts=sum(len(v) for v in by_tract.values()), without_location=unplaced,
                        outside_tracts=outside_tracts)
    tracts_out = {}
    for t, ss in sorted(by_tract.items()):
        prices = [x['price'] for x in ss]
        row = dict(county_fips=c['fips'], all=stats(prices))
        if len(prices) >= MIN_N:
            row['at_or_under'] = price_steps(prices)
        tracts_out[t] = row
    tracts_out = dict(counts=tract_counts, tracts=tracts_out)
    print('%s: %d sales %s..%s, %d bulk dropped, %d without location, %d places' % (
        c['name'], len(rows), start, latest, dropped_bulk, unplaced, len(places_out)), file=sys.stderr)
    return county, places_out, tracts_out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('county', nargs='*', help='slugs: ' + ', '.join(COUNTIES))
    args = ap.parse_args()
    slugs = args.county or list(COUNTIES)
    places = load_places()
    home, shares = town_counties()
    names = {g: n for g, n, _, _ in places}
    tracts = load_tracts()
    old_tracts = {}
    if os.path.exists(TRACT_OUT):
        with open(TRACT_OUT) as f:
            old_tracts = json.load(f).get('tracts') or {}
    out_tracts = dict(old_tracts)
    tract_counts = {}
    if os.path.exists(TRACT_OUT):
        with open(TRACT_OUT) as f:
            tract_counts = (json.load(f).get('meta') or {}).get('county_counts') or {}
    old = {}
    if os.path.exists(OUT):
        with open(OUT) as f:
            old = json.load(f)
    counties = dict(old.get('counties') or {})
    out_places = dict(old.get('places') or {})
    # Reasons a county is not built: the fixed list, plus any county an earlier run found incomplete.
    not_yet = {k: v for k, v in ((old.get('meta') or {}).get('not_yet') or {}).items()
               if k not in {COUNTIES[s]['name'] for s in slugs}}
    not_yet.update(NOT_YET)
    for slug in slugs:
        fips = COUNTIES[slug]['fips']
        county, ps, ts = build_county(slug, places, names, home, shares, tracts)
        for g in [g for g, p in out_places.items() if p.get('county_fips') == fips]:
            del out_places[g]
        for t in [t for t in out_tracts if t[:5] == fips]:
            del out_tracts[t]
        if county is None:
            counties.pop(fips, None)
            not_yet[COUNTIES[slug]['name']] = ps
            continue
        counties[fips] = county
        not_yet.pop(COUNTIES[slug]['name'], None)
        out_places.update(ps)
        out_tracts.update(ts['tracts'])
        tract_counts[fips] = ts['counts']
    # Drop a county no longer in the builder (Boulder, 2 Dec 2026).
    known = {c['fips'] for c in COUNTIES.values()}
    for fips in [f for f in counties if f not in known]:
        del counties[fips]
        for g in [g for g, p in out_places.items() if p.get('county_fips') == fips]:
            del out_places[g]
        for t in [t for t in out_tracts if t[:5] == fips]:
            del out_tracts[t]
    out_tracts = {t: r for t, r in out_tracts.items() if t[:5] in counties}
    tract_counts = {f: n for f, n in tract_counts.items() if f in counties}
    doc = dict(
        meta=dict(
            built=dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
            what='Recorded home sale prices from county assessor records: residential sales of $25,000 or more in the 24 months to each county\'s latest recorded sale. Counts and medians only.',
            rules=['Homes only: single-family, condo and townhome, duplex and mobile home; no land, commercial, agricultural or fractional shares.',
                   'One price recorded on several parcels on one day is a bulk sale and is left out.',
                   'A median is shown only with %d or more sales.' % MIN_N,
                   'Each parcel counts its last recorded sale only.',
                   'Towns are assigned by the parcel centre inside the Census place boundary.'],
            builder='scripts/hna/build_assessor_sales.py',
            min_sales_for_median=MIN_N,
            not_yet=dict(sorted(not_yet.items()))),
        counties=dict(sorted(counties.items())),
        places=dict(sorted(out_places.items())))
    with open(OUT, 'w') as f:
        json.dump(doc, f, indent=1)
        f.write('\n')
    print('wrote', os.path.relpath(OUT, ROOT), len(counties), 'counties', len(out_places), 'places', file=sys.stderr)
    # The same sales by Census tract, for the buyer market area: kept apart from assessor-sales.json so the
    # town and county pages that read it do not load every tract.
    tdoc = dict(
        meta=dict(
            built=doc['meta']['built'],
            what='The recorded home sales in data/hna/assessor-sales.json, counted by Census tract (the parcel centre '
                 'inside the tract boundary in data/market/tract_boundaries_co.geojson). Counts, medians and counts at '
                 'or under set prices only.',
            builder='scripts/hna/build_assessor_sales.py',
            same_as='data/hna/assessor-sales.json',
            min_sales_for_median=MIN_N,
            price_edges=PRICE_EDGES,
            at_or_under='Sales at or under each price_edges price, then all sales. Written only for a tract with %d or '
                        'more sales.' % MIN_N,
            windows={f: c['window'] for f, c in sorted(counties.items())},
            # Each county's sales: in a tract, with no location, or with a centre in no tract of the county. The three
            # add up to the county's sales in assessor-sales.json (test/assessor-sales-tracts.test.js).
            county_counts=dict(sorted(tract_counts.items())),
            not_yet=doc['meta']['not_yet']),
        tracts=dict(sorted(out_tracts.items())))
    with open(TRACT_OUT, 'w') as f:
        json.dump(tdoc, f, separators=(',', ':'))
        f.write('\n')
    print('wrote', os.path.relpath(TRACT_OUT, ROOT), len(out_tracts), 'tracts', file=sys.stderr)


if __name__ == '__main__':
    main()
