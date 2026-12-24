#!/usr/bin/env python3
"""Build data/market/tract_outdoors_co.json: trail miles, public land open to the public, and parks, by Colorado tract.

The Market check's "What draws people here" panel sums these over a market area's tracts (lab site/market-pull.js).
They are context, never a score input.

Sources (both public; neither is redistributed raw, only per-tract sums):
- Trails: COTREX, the Colorado Trail Explorer statewide trails layer, on the state's public basemap service
  (Governor's Office of Information Technology). Only features whose type is Trail or Interpretive Trail are
  counted; Road features (forest roads, streets that trails follow) are left out. Each trail line is clipped to the
  tract, so a trail crossing two tracts is split between them.
- Public land: USGS Protected Areas Database of the United States (PAD-US) 4.1, fee layer, Colorado areas whose
  Pub_Access is OA (open access). Overlapping designations are merged first, so land is counted once.
- Parks: OpenStreetMap parks already committed in data/amenities/parks_co.geojson (points), counted per tract.

Lengths and areas are measured in UTM zone 13N (EPSG:26913), which covers Colorado with small distortion.
Tract shapes: data/market/tract_boundaries_co.geojson (simplified, 4 decimals), so small sums are approximate.

Usage:
  python3 scripts/market/build_tract_outdoors_co.py [--cache DIR]   # fetch (or reuse DIR) and write
  python3 scripts/market/build_tract_outdoors_co.py --check          # fail if the committed file has a bad shape
Needs shapely and pyproj (pip install shapely pyproj), as scripts/market/build_walk_bike_access.py does.
"""
import json, os, sys, time, urllib.parse, urllib.request
from datetime import datetime, timezone

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'data', 'market', 'tract_outdoors_co.json')
TRACTS = os.path.join(ROOT, 'data', 'market', 'tract_boundaries_co.geojson')
PARKS = os.path.join(ROOT, 'data', 'amenities', 'parks_co.geojson')
COTREX = 'https://gis.colorado.gov/public/rest/services/OIT/Colorado_State_Basemap/MapServer/40'
PADUS = 'https://edits.nationalmap.gov/arcgis/rest/services/PAD-US/PAD_US_4_1/MapServer/0'
PADUS_CITE = 'U.S. Geological Survey (USGS) Gap Analysis Project (GAP), 2025, Protected Areas Database of the United States (PAD-US) 4.1: U.S. Geological Survey data release, https://doi.org/10.5066/P96WBCHS'
MIN_TRACTS = 1400
PAGE = 1000


def get(url, params, tries=4):
    q = url + '/query?' + urllib.parse.urlencode(params)
    for i in range(tries):
        try:
            req = urllib.request.Request(q, headers={'User-Agent': 'Mozilla/5.0 (data build)'})
            with urllib.request.urlopen(req, timeout=180) as r:
                d = json.loads(r.read().decode('utf-8'))
            if 'error' in d:
                raise RuntimeError(d['error'])
            return d
        except Exception as e:  # network or server error: retry with backoff
            if i == tries - 1:
                raise
            time.sleep(2 ** i * 3)
    raise RuntimeError('no answer from %s' % url)


def fetch_all(url, where, fields, extra=None):
    feats, off = [], 0
    while True:
        p = {'where': where, 'outFields': fields, 'outSR': 4326, 'f': 'geojson', 'resultOffset': off,
             'resultRecordCount': PAGE, 'orderByFields': 'OBJECTID'}
        p.update(extra or {})
        d = get(url, p)
        fs = d.get('features') or []
        feats += fs
        if len(fs) < PAGE and not d.get('exceededTransferLimit') and not (d.get('properties') or {}).get('exceededTransferLimit'):
            break
        off += len(fs)
        if not fs:
            break
    return feats


def cached(cache, name, fn):
    if cache:
        p = os.path.join(cache, name)
        if os.path.exists(p):
            with open(p, encoding='utf-8') as f:
                return json.load(f)
    v = fn()
    if cache:
        os.makedirs(cache, exist_ok=True)
        with open(os.path.join(cache, name), 'w', encoding='utf-8') as f:
            json.dump(v, f)
    return v


def check(doc):
    t = doc.get('tracts') or {}
    if len(t) < MIN_TRACTS:
        sys.exit('only %d tracts, expected at least %d' % (len(t), MIN_TRACTS))
    for g, r in t.items():
        if not (len(g) == 11 and g.startswith('08')):
            sys.exit('bad geoid %r' % g)
        for k in ('trail_mi', 'public_acres', 'parks'):
            if not isinstance(r.get(k), (int, float)) or r[k] < 0:
                sys.exit('%s: bad %s %r' % (g, k, r.get(k)))
        if r.get('area_acres') and r['public_acres'] > r['area_acres'] * 1.01 + 1:
            sys.exit('%s: public land above tract area' % g)
        if any(u['acres'] > r['public_acres'] + 1 for u in r.get('top_public') or []):
            sys.exit('%s: one public unit above the tract public land' % g)
    s = doc.get('meta', {}).get('state', {})
    if not (15000 < s.get('trail_mi', 0) < 30000):
        sys.exit('statewide trail miles %r out of range' % s.get('trail_mi'))


def main():
    if '--check' in sys.argv:
        with open(OUT, encoding='utf-8') as f:
            check(json.load(f))
        print('tract_outdoors_co.json is well formed')
        return
    import numpy as np
    import shapely
    from shapely.geometry import shape, Point
    from shapely.ops import unary_union
    from shapely.strtree import STRtree
    from pyproj import Transformer
    cache = sys.argv[sys.argv.index('--cache') + 1] if '--cache' in sys.argv else None
    tr = Transformer.from_crs('EPSG:4326', 'EPSG:26913', always_xy=True)
    proj = lambda g: shapely.transform(g, lambda c: np.column_stack(tr.transform(c[:, 0], c[:, 1])))
    M_PER_MI, M2_PER_ACRE = 1609.344, 4046.8564224

    with open(TRACTS, encoding='utf-8') as f:
        tg = json.load(f)
    tracts = [(str(ft['properties']['GEOID']), proj(shape(ft['geometry']).buffer(0)), int(ft['properties'].get('AREALAND') or 0)) for ft in tg['features']]

    trail_meta = get(COTREX, {'where': "type IN ('Trail','Interpretive Trail')", 'outStatistics': json.dumps([
        {'statisticType': 'max', 'onStatisticField': 'INPUT_DATE', 'outStatisticFieldName': 'latest'},
        {'statisticType': 'count', 'onStatisticField': 'OBJECTID', 'outStatisticFieldName': 'n'}]), 'f': 'json'})
    tm = trail_meta['features'][0]['attributes']
    latest = datetime.fromtimestamp(tm['latest'] / 1000, tz=timezone.utc).strftime('%Y-%m-%d') if tm.get('latest') else None
    trails = cached(cache, 'cotrex_trails.json', lambda: fetch_all(COTREX, "type IN ('Trail','Interpretive Trail')", 'OBJECTID,type'))
    if len(trails) < tm['n'] * 0.98:
        sys.exit('fetched %d trail features of %d' % (len(trails), tm['n']))
    pad = cached(cache, 'padus41_co_oa.json', lambda: fetch_all(PADUS, "State_Nm='CO' AND Pub_Access='OA'", 'OBJECTID,Unit_Nm,Mang_Name,Des_Tp,GIS_Acres', {'maxAllowableOffset': 0.0002}))

    tl = [proj(shape(f['geometry'])) for f in trails if f.get('geometry')]
    pl = []
    for f in pad:
        if not f.get('geometry'):
            continue
        g = proj(shape(f['geometry']).buffer(0))
        if not g.is_empty:
            pl.append((g, f['properties'].get('Unit_Nm') or '', f['properties'].get('Mang_Name') or ''))
    ttree, ptree = STRtree(tl), STRtree([p[0] for p in pl])
    with open(PARKS, encoding='utf-8') as f:
        parks = [proj(Point(ft['geometry']['coordinates'])) for ft in json.load(f)['features'] if ft.get('geometry')]
    ktree = STRtree(parks)

    out, state_mi, state_ac = {}, 0.0, 0.0
    for gid, poly, land in tracts:
        mi = sum(tl[i].intersection(poly).length for i in ttree.query(poly, predicate='intersects')) / M_PER_MI
        hits = [pl[i] for i in ptree.query(poly, predicate='intersects')]
        pub = unary_union([h[0].intersection(poly) for h in hits]) if hits else None
        ac = (pub.area / M2_PER_ACRE) if pub is not None and not pub.is_empty else 0.0
        # One unit can have several PAD-US records that overlap (e.g. fee and easement parts): merge them per unit
        # before measuring, as for the tract total, so no unit can show more acres than the tract's public land.
        parts = {}
        for g, nm, mg in hits:
            if nm:
                parts.setdefault((nm, mg), []).append(g.intersection(poly))
        units = {}
        for k, gs in parts.items():
            a = unary_union(gs).area / M2_PER_ACRE
            if a >= 1:
                units[k] = a
        top = [{'name': k[0], 'manager': k[1], 'acres': round(v)} for k, v in sorted(units.items(), key=lambda x: -x[1])[:3]]
        nparks = len(ktree.query(poly, predicate='contains'))
        state_mi += mi
        state_ac += ac
        out[gid] = {'trail_mi': round(mi, 1), 'public_acres': round(ac), 'land_acres': round(land / M2_PER_ACRE), 'area_acres': round(poly.area / M2_PER_ACRE),
                    'parks': nparks, 'top_public': top}

    doc = {
        'meta': {
            'title': 'Trails, public land open to the public, and parks, by Colorado census tract',
            'generated': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
            'generator': 'scripts/market/build_tract_outdoors_co.py',
            'used_for': 'Market check, "What draws people here": context only, never a score input',
            'sources': {
                'trails': {'name': 'COTREX (Colorado Trail Explorer) trails, Colorado state basemap service',
                           'url': COTREX, 'page': 'https://trails.colorado.gov/', 'features': len(trails),
                           'latest_input_date': latest, 'filter': "type IN ('Trail','Interpretive Trail'); Road features left out"},
                'public_land': {'name': 'USGS PAD-US 4.1, fee layer', 'url': PADUS, 'citation': PADUS_CITE,
                                'filter': "State_Nm='CO' AND Pub_Access='OA' (open access)", 'features': len(pl),
                                'release': '2025'},
                'parks': {'name': 'OpenStreetMap parks (points)', 'file': 'data/amenities/parks_co.geojson'},
                'tracts': {'file': 'data/market/tract_boundaries_co.geojson'}},
            'method': 'Trail lines clipped to each tract and measured in UTM 13N (EPSG:26913). Public land: open-access PAD-US areas merged so overlaps count once, clipped to the tract. Parks: OpenStreetMap park points inside the tract. Tract shapes are simplified, so small sums are approximate.',
            'fetched': datetime.now(timezone.utc).strftime('%Y-%m-%d'),
            'state': {'trail_mi': round(state_mi), 'public_acres': round(state_ac)},
        },
        'tracts': dict(sorted(out.items())),
    }
    check(doc)
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(doc, f, separators=(',', ':'))
        f.write('\n')
    print('wrote %s: %d tracts, %d trail miles, %d public acres' % (OUT, len(out), state_mi, state_ac))


if __name__ == '__main__':
    main()
