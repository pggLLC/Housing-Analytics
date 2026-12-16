#!/usr/bin/env python3
"""Tax credit homes CHFA has awarded, or has a 4% letter of intent or application for, that are not yet on its
property list: the pipeline a market area's capture rate would otherwise miss (COHO methods review, item 6).

CHFA's Housing Tax Credit property list (data/market/hud_lihtc_co.geojson) adds a project some months after its
award. CHFA's award reports and rolling federal 4% list name the newer ones. This script reads them from
data/jurisdiction-briefs/_lihtc-applications.json (built by scripts/funding/build_lihtc_applications.py from CHFA's
Applicant Reports, award reports and rolling lists; contacts are never read) and keeps, once per property:

  * awarded 9% or 4% credits in the last three award years, or on CHFA's rolling federal 4% list as a letter of
    intent or an application (in review), and
  * not on CHFA's property list: no list property in the same city has the same name (ignoring words such as
    "Apartments", a trailing city name, and the 4 or 9 CHFA adds to a twinned pair; phase numbers count) or the same
    street address. A name already on the list is an existing property
    being refinanced or rehabilitated, not new homes.

Middle Income Housing Tax Credits (MIHTC) are left out: they serve higher incomes than the 60% AMI homes CHFA
counts as comparable.

Each kept property says whether it is new construction (CHFA's "N"), rehabilitation ("A/R": homes already
there, so not counted as new), or not printed (an award report prints no type; a type printed on the same
property's application is used). Its population is read the same way, special populations first: supportive,
veterans or homeless ("SP", "SH", "PSH", "V", "H") in whole or part, then older adults ("OA", "S", "AL"), then family
("I/F", "F"). Only family projects count. A property renamed between stages keeps its street address, so the same
address and city (and phase) is one property; addresses compare whole, with suffixes and directions spelled one way. Each printed street address is sent to the U.S. Census Bureau
Geocoder (Public_AR_Current) and placed in its 2020 tract; an address the geocoder cannot match, or a scattered-site
project, gets no point and is listed by town, never placed at a town centre. CHFA prints no AMI split for these,
so a consumer counts them at 60% AMI, as it counts list properties with no split.

  python3 scripts/market/build_planned_tax_credit_homes.py            # needs geocoding.geo.census.gov
  python3 scripts/market/build_planned_tax_credit_homes.py --reuse    # keep earlier geocodes (no network)

Writes data/market/chfa_planned_tax_credit_co.json.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import unicodedata
from datetime import datetime, timezone

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
sys.path.insert(0, os.path.dirname(__file__))
from geocode_unfunded_applications import batch_geocode  # noqa: E402

SRC = os.path.join(ROOT, 'data', 'jurisdiction-briefs', '_lihtc-applications.json')
LIST = os.path.join(ROOT, 'data', 'market', 'hud_lihtc_co.geojson')
GEOM = os.path.join(ROOT, 'data', 'market', 'pma_tract_display_geometry.geojson')
OUT = os.path.join(ROOT, 'data', 'market', 'chfa_planned_tax_credit_co.json')
AWARD_YEARS = 3
STAGE_RANK = {'awarded': 3, 'application': 2, 'letter_of_intent': 1}
# Words that do not tell two properties apart. Phase numbers do ("Phase 2" is new homes beside "Phase IB"), so they stay;
# a trailing 4 or 9 is CHFA's tag for the twin of a 4%/9% pair ("Ives II 9") and goes.
FILLER = r'\b(the|apartments?|apts|homes|residences?|lofts|llc|lp|phase|ph|scattered|site|sites)\b'


def norm(s):
    s = unicodedata.normalize('NFKD', s or '').encode('ascii', 'ignore').decode('ascii').lower()
    return re.sub(r'[^a-z0-9]', '', s)


def name_key(s, city=None):
    s = unicodedata.normalize('NFKD', s or '').encode('ascii', 'ignore').decode('ascii').lower()
    s = re.sub(r'\(.*', ' ', s)                      # "(scattered site)", even when the report cut it short
    if not re.search(r'\b(phase|ph)\.?\s*[49]\s*$', s.strip()):  # "Willow Phase 4" keeps its phase number
        s = re.sub(r'\s+[49]\s*$', '', s.strip())    # the 4%/9% twin tag: "Ives II 9"
    if city:                                          # "Parkside Apartments Longmont" in Longmont
        s = re.sub(r'\b' + re.escape(city.lower()) + r'\s*$', '', s.strip())
    return re.sub(r'[^a-z0-9]', '', re.sub(FILLER, ' ', s))


def phase_of(s):
    """The phase a name states ("Phase 2", "Ph IB", a trailing "II"), or None."""
    s = unicodedata.normalize('NFKD', s or '').encode('ascii', 'ignore').decode('ascii').lower()
    s = re.sub(r'\(.*', ' ', s).strip()
    m = re.search(r'\b(?:phase|ph)\.?\s*([a-z0-9]+)', s)
    if m:
        return m.group(1)
    s = re.sub(r'\s+[49]\s*$', '', s)                # the twin tag is not a phase
    m = re.search(r'\s([ivx]+|\d+[a-z]?)$', s)
    return m.group(1) if m else None


SUFFIX = {'street': 'st', 'avenue': 'ave', 'av': 'ave', 'boulevard': 'blvd', 'drive': 'dr', 'road': 'rd', 'court': 'ct',
          'place': 'pl', 'lane': 'ln', 'parkway': 'pkwy', 'circle': 'cir', 'highway': 'hwy', 'terrace': 'ter',
          'north': 'n', 'south': 's', 'east': 'e', 'west': 'w'}


def addr_key(s):
    """House number and the whole street, suffixes and directions spelled one way; unit numbers dropped."""
    s = unicodedata.normalize('NFKD', s or '').encode('ascii', 'ignore').decode('ascii').lower()
    s = re.split(r'\s(?:#|unit|suite|ste|apt|bldg)\b|#', s)[0]
    m = re.match(r'\s*(\d+)\s+(.*)', s)
    if not m:
        return None
    words = [SUFFIX.get(w, w) for w in re.findall(r'[a-z0-9]+', m.group(2))]
    return m.group(1) + ' ' + ' '.join(words) if words else None


def city_names(a):
    return [c.strip() for c in re.split(r',|&| and ', a.get('city') or '') if c.strip()]


def cities(a):
    return [norm(c) for c in city_names(a)]


def stage_of(a):
    if a.get('outcome') == 'awarded':
        return 'awarded'
    if a.get('outcome') == 'in_review':
        return 'application'
    if a.get('outcome') == 'letter_of_intent':
        return 'letter_of_intent'
    return None


def codes(t):
    return {c.strip().upper() for c in re.split(r'[,\s]+', t or '') if c.strip()}


# CHFA's population codes. A project that names a special population, in whole or part, is not plain family housing,
# so those codes are read before the family ones: "I/F, SH" is supportive, "I/F, OA" older adults.
SUPPORTIVE = {'SP', 'SH', 'PSH', 'V', 'H'}
OLDER = {'OA', 'O/A', 'S', 'AL'}
FAMILY = {'I/F', 'F'}


def construction_of(c):
    if 'N' in c:
        return 'new'
    if c & {'A/R', 'A', 'R'}:
        return 'rehab'
    return 'not_printed'


def population_of(c):
    if c & SUPPORTIVE:
        return 'supportive'
    if c & OLDER:
        return 'older_adult'
    if c & FAMILY:
        return 'family'
    return 'not_printed'


def on_list(a, listed):
    ak = addr_key(a.get('address'))
    for raw in city_names(a):
        # Either side may add its city to the name: "Willow Testville" and "Willow", both in Testville.
        keys = {k for k in (name_key(a['name']), name_key(a['name'], raw)) if k}
        for p in listed.get(norm(raw), []):
            if keys & {p['name'], p['name_nocity']}:
                return p['label']
            if ak and ak == p['addr']:
                return p['label']
    return None


def in_ring(lon, lat, ring):
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / ((yj - yi) or 1e-12) + xi:
            inside = not inside
        j = i
    return inside


def point_in(lon, lat, geom):
    """Inside a polygon's outer ring and outside every hole, for any part of a MultiPolygon."""
    polys = geom['coordinates'] if geom['type'] == 'MultiPolygon' else [geom['coordinates']]
    return any(in_ring(lon, lat, poly[0]) and not any(in_ring(lon, lat, h) for h in poly[1:]) for poly in polys)


def tract_of(lat, lon, shapes):
    for gid, (box, geom) in shapes.items():
        if box[0] <= lon <= box[2] and box[1] <= lat <= box[3] and point_in(lon, lat, geom):
            return gid
    return None


def load(p):
    with open(p) as f:
        return json.load(f)


def build(apps, features, shapes, geocode, now_year):
    listed = {}
    for f in features:
        pr = f['properties']
        listed.setdefault(norm(pr.get('PROJ_CTY')), []).append(
            {'name': name_key(pr.get('PROJECT')), 'name_nocity': name_key(pr.get('PROJECT'), pr.get('PROJ_CTY')),
             'addr': addr_key(pr.get('PROJ_ADD')), 'label': pr.get('PROJECT')})
    # The type a property printed on any of its rows (an award report prints none).
    printed = {}
    for a in apps:
        if a.get('type'):
            printed.setdefault((name_key(a['name']), tuple(cities(a))), a['type'])
            if a.get('address'):
                printed.setdefault(('addr', addr_key(a['address']), tuple(cities(a))), a['type'])
    best, same_addr = {}, {}
    for a in apps:
        st = stage_of(a)
        if not st or a.get('credit_type') not in ('9%', '4%'):
            continue
        if st == 'awarded' and (a.get('year') or 0) <= now_year - AWARD_YEARS:
            continue
        k = (name_key(a['name']), tuple(cities(a)))
        # A property renamed between stages keeps its street address: the same address and city (and the same phase,
        # if either name states one) is the same property, under the key it was first seen with.
        ak = addr_key(a.get('address'))
        if ak:
            k = same_addr.setdefault((ak, tuple(cities(a)), phase_of(a['name'])), k)
        cur = best.get(k)
        if not cur or (STAGE_RANK[st], a.get('year') or 0, bool(a.get('address'))) > (STAGE_RANK[cur[0]], cur[1].get('year') or 0, bool(cur[1].get('address'))):
            best[k] = (st, a)
    projects, left_out = [], []
    for k, (st, a) in sorted(best.items(), key=lambda kv: (kv[1][1].get('county_fips') or '', kv[1][1]['name'])):
        hit = on_list(a, listed)
        if hit:
            left_out.append({'name': a['name'], 'city': a.get('city'), 'year': a.get('year'), 'stage': st,
                             'why': 'on CHFA\'s property list as ' + hit})
            continue
        t = a.get('type') or printed.get(k) or (a.get('address') and printed.get(('addr', addr_key(a['address']), tuple(cities(a)))))
        c = codes(t)
        rec = {'name': a['name'], 'city': a.get('city'), 'county_fips': a.get('county_fips'),
               'place_geoids': a.get('place_geoids') or [], 'address': a.get('address'),
               'year': a.get('year'), 'stage': st, 'credit_type': a.get('credit_type'),
               'round_label': a.get('round_label'), 'type_printed': t or None,
               'construction': construction_of(c), 'population': population_of(c),
               'total_units': a.get('total_units'), 'restricted_units': a.get('restricted_units'),
               'scattered_site': bool(a.get('sites')) or 'scattered' in (a['name'] or '').lower(),
               'lat': None, 'lon': None, 'tract_geoid': None, 'match': None,
               'source_url': (a.get('award') or {}).get('source_url') or a.get('source_url')}
        if rec['address'] and not rec['scattered_site']:
            g = geocode(rec)
            if g:
                rec['match'], rec['lat'], rec['lon'] = g[0], g[2], g[3]
                rec['tract_geoid'] = tract_of(g[2], g[3], shapes)
        if rec['construction'] == 'rehab':
            rec['not_counted'] = 'rehabilitation of homes already there'
        elif rec['population'] in ('older_adult', 'supportive'):
            rec['not_counted'] = 'not family housing: counted only for a project of the same population'
        elif not rec['tract_geoid']:
            rec['not_counted'] = 'no mapped address (scattered sites, or the geocoder found no match): listed by town'
        elif rec['population'] != 'family':
            rec['not_counted'] = 'who it is for is not printed: counted only when it is confirmed family housing'
        else:
            rec['not_counted'] = None
        projects.append(rec)
    return projects, left_out


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--reuse', action='store_true', help='keep the geocodes in the existing output')
    args = ap.parse_args()
    src = load(SRC)
    feats = load(LIST)['features']
    shapes = {}
    for f in load(GEOM)['features']:
        g = f['geometry']
        pts = [c for poly in (g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]) for c in poly[0]]
        shapes[str(f['properties']['GEOID'])] = ([min(p[0] for p in pts), min(p[1] for p in pts),
                                                  max(p[0] for p in pts), max(p[1] for p in pts)], g)
    old = {}
    if args.reuse and os.path.exists(OUT):
        for p in load(OUT)['projects']:
            if p.get('lat') is not None:
                old[(p['name'], p.get('address'))] = (p['match'], None, p['lat'], p['lon'])
    pending = {}

    def geocode(rec):
        k = (rec['name'], rec['address'])
        if args.reuse:
            return old.get(k)
        pending[str(len(pending))] = rec
        return None

    now_year = datetime.now(timezone.utc).year
    projects, left_out = build(src['applications'], feats, shapes, geocode, now_year)
    if pending:
        res = batch_geocode([(i, r['address'], r['city']) for i, r in pending.items()])
        geo = {(r['name'], r['address']): res.get(i) for i, r in pending.items()}
        projects, left_out = build(src['applications'], feats, shapes, lambda rec: geo.get((rec['name'], rec['address'])), now_year)
    counted = [p for p in projects if not p['not_counted']]
    out = {
        'meta': {
            'title': 'Tax credit homes awarded or in CHFA\'s 4% pipeline, not yet on CHFA\'s property list',
            'source': 'CHFA award reports, Applicant Reports and the rolling federal 4% list, as read into data/jurisdiction-briefs/_lihtc-applications.json',
            'source_landing': 'https://www.chfainfo.com/rental-housing/housing-credit/awards',
            'source_generated': src['meta'].get('generated_at'),
            'property_list': 'data/market/hud_lihtc_co.geojson (CHFA Housing Tax Credit property list)',
            'rule': (f'Awarded 9% or 4% credits in the last {AWARD_YEARS} award years, or a letter of intent or application on CHFA\'s rolling '
                     'federal 4% list; once per property, at its latest stage; left out when a property of the same name or '
                     'street address in the same city is already on CHFA\'s list. MIHTC left out.'),
            'counting': 'Counted as comparable family homes when new construction (or type not printed), family, and placed in a tract; no AMI split is printed, so counted at 60% AMI. Rehabilitation, older-adult and supportive projects, and projects with no mapped address, are listed with why.',
            'stages': {'awarded': 'on a CHFA award report', 'application': 'an application on CHFA\'s rolling federal 4% list, no award yet',
                       'letter_of_intent': 'a letter of intent on CHFA\'s rolling federal 4% list'},
            'geocoder': 'U.S. Census Bureau Geocoder, Public_AR_Current; tract from data/market/pma_tract_display_geometry.geojson',
            'built': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
            'builder': 'scripts/market/build_planned_tax_credit_homes.py',
            'project_count': len(projects), 'counted_count': len(counted),
            'counted_homes': sum(p['restricted_units'] or 0 for p in counted),
        },
        'projects': projects,
        'already_on_list': left_out,
    }
    with open(OUT, 'w') as f:
        json.dump(out, f, indent=1, ensure_ascii=False)
        f.write('\n')
    print(f"wrote {os.path.relpath(OUT, ROOT)}: {len(projects)} projects, {len(counted)} counted "
          f"({out['meta']['counted_homes']} homes), {len(left_out)} already on CHFA's list")


if __name__ == '__main__':
    main()
