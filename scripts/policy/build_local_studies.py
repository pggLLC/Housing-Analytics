#!/usr/bin/env python3
"""Build data/hna/local-studies.json: each Colorado place's housing studies,
plans and housing groups, with dates, status and the day each was checked.

One list of documents and one list of organizations, each row naming the
places it covers. A regional study names its counties; a reader shows it on
every town in those counties.

Inputs (all in this repository):
  - data/policy/local-commitment.json "hna": DOLA's SB24-174 approved list
    (saved copy, see scripts/policy/build_local_commitment.py) and the town
    and county documents read by hand (local-commitment/research.jsonl).
  - data/hna/local-resources.json: housingPlans, housingAuthority, advocacy.
  - data/hna/local-studies-additions.json: rows added or corrected by hand,
    each with the day it was read. A row with replaces_url drops the older
    rows for the same places that link there (one URL or a list).

Rules the output keeps (test/local-studies.test.mjs checks them):
  - no search-engine links stand in for a document;
  - no person names, emails or phone numbers (contacts are kept privately);
  - every row has a checked date and a source;
  - status "older" when the document is more than five years old.

Usage:
  python3 scripts/policy/build_local_studies.py           # rewrite the file
  python3 scripts/policy/build_local_studies.py --check   # fail if out of date
"""
import argparse
import json
import os
import re
import sys

LANDING_PAGES = {
    'https://dlg.colorado.gov/housing-plans',
    'https://cdola.colorado.gov/housing-plans',
}
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def read_json(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)
OUT = os.path.join(ROOT, 'data', 'hna', 'local-studies.json')
LC = os.path.join(ROOT, 'data', 'policy', 'local-commitment.json')
LR = os.path.join(ROOT, 'data', 'hna', 'local-resources.json')
ADD = os.path.join(ROOT, 'data', 'hna', 'local-studies-additions.json')
REG = os.path.join(ROOT, 'data', 'hna', 'geography-registry.json')

# Five years, matching the HNA age rule the gated comparisons use.
AS_OF = '2026-12-18'
OLD_YEARS = 5

PLAN_KIND = {
    'HNA': 'hna', 'Comprehensive Plan': 'comprehensive_plan', 'Housing Action Plan': 'housing_action_plan',
    'Housing Plan': 'housing_plan', 'Housing Strategy': 'housing_plan', 'State Plan': 'state_plan', 'QAP': 'state_plan',
}

# What a housing group mainly does, read from its name. Anything the rules do
# not match stays "unlabelled" rather than guessed.
ROLE_RULES = [
    ('housing_authority', r'housing authority|housing partners\b'),
    ('builder', r'habitat for humanity'),
    ('advocacy', r'^housing colorado$|housing coalition|build a generation'),
    ('nonprofit_developer', r'housing trust|mercy housing|brothers redevelopment|rural housing development|greccio|partners in housing|housing resources of|housing solutions|southeast colorado housing|homeward'),
    ('health_services', r'mental health|behavioral|jefferson center|marillac'),
    ('funder', r'united way'),
    ('coordination', r'continuum of care'),
    ('workforce', r'works!'),
    ('services', r'homeless|shelter|rescue mission|food bank|soup kitchen|catholic|volunteers of america|efaa|family center|posada|neighborly|our center|neighbor to neighbor|lift-up|action center|youthzone|hope center'),
]


def role_for(name):
    n = name.lower()
    for role, pat in ROLE_RULES:
        if re.search(pat, n):
            return role
    return 'unlabelled'


def year_of(d):
    m = re.match(r'(\d{4})', str(d or ''))
    return int(m.group(1)) if m else None


def status_for(kind_hint, d, given=None):
    if given:
        return given
    if kind_hint == 'in_progress':
        return 'in_progress'
    y = year_of(d)
    if y and int(AS_OF[:4]) - y > OLD_YEARS:
        return 'older'
    if kind_hint == 'old':
        return 'older'
    return 'final'


def slug(s):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')[:70]


def is_search(u):
    return bool(u) and bool(re.search(r'google\.[a-z.]+/(search|maps)|bing\.com/search', u))


def build():
    lc = read_json(LC)
    lr = read_json(LR)
    add = read_json(ADD)
    geos = {g['geoid'] for g in read_json(REG)['geographies']}

    docs = {}   # key url (or landing page#place) -> doc

    def put(doc, geoid):
        # A url names one document, except DOLA's housing-plans landing page,
        # which several DOLA rows share (Eagle, Gunnison, Meeker, Silt, ...).
        # There the place name at the start of the title tells them apart;
        # rows for the same place at that page are the same document.
        key = doc['url']
        if key.rstrip('/') in LANDING_PAGES:
            stem = re.split(r'\s+(?:Regional|Housing|HNA)\b', doc.get('title') or '', maxsplit=1)[0]
            key = key + '#' + stem.strip().lower()
        cur = docs.get(key)
        if cur:
            if geoid not in cur['covers']:
                cur['covers'].append(geoid)
            if doc.get('dola_approved') and not cur.get('dola_approved'):
                cur['dola_approved'] = doc['dola_approved']
            if (doc.get('checked') or '') > (cur.get('checked') or ''):
                cur['checked'] = doc['checked']
            return
        doc['covers'] = [geoid]
        docs[key] = doc

    for geoid, rows in sorted(lc['hna'].items()):
        for r in rows:
            if not r.get('url') or is_search(r['url']):
                continue
            regional = r['kind'] == 'regional'
            kind = 'regional_hna' if regional else 'hna'
            src = 'dola' if r['source'] == 'dola' else 'town_page'
            put({
                'kind': kind,
                'status': status_for(r['kind'], r.get('date')),
                'title': r['title'],
                'date': r.get('date'),
                'url': r['url'],
                'dola_approved': r.get('dola_approved'),
                'source': src,
                'checked': r.get('checked') or lc['sources']['dola']['as_of'],
            }, geoid)

    for key, e in sorted(lr.items()):
        if ':' not in key:
            continue
        geoid = key.split(':')[1]
        for p in e.get('housingPlans') or []:
            u = p.get('url')
            if not u or is_search(u):
                continue
            put({
                'kind': PLAN_KIND.get(p.get('type'), 'housing_plan'),
                'status': status_for(None, p.get('year')),
                'title': p.get('name') or p.get('type'),
                'date': str(p['year']) if p.get('year') else None,
                'url': u,
                'source': 'town_page',
                'checked': None,
            }, geoid)

    replaced = {}
    for a in add['documents']:
        urls = a.get('replaces_url') or []
        for u in ([urls] if isinstance(urls, str) else urls):
            for g in a['covers']:
                replaced.setdefault(u, set()).add(g)
    # A hand row that replaces an older link removes that link from the places it covers.
    for u, gs in replaced.items():
        for k in [k for k, d in docs.items() if d['url'] == u]:
            d = docs[k]
            d['covers'] = [g for g in d['covers'] if g not in gs]
            if not d['covers']:
                del docs[k]
    for a in add['documents']:
        row = {k: v for k, v in a.items() if k not in ('replaces_url', 'id')}
        key = a['url'] + '##' + a['id']   # two documents can share a project page
        row['covers'] = list(a['covers'])
        docs[key] = row

    out_docs = []
    for key, d in docs.items():
        d['covers'] = sorted(g for g in d['covers'] if g in geos or g == '08')
        if not d['covers']:
            continue
        d['id'] = slug((d.get('title') or 'study') + '-' + (str(d.get('date') or '')[:4]))
        clean = {k: v for k, v in d.items() if v not in (None, '', [])}
        clean.setdefault('checked', None)
        if clean['checked'] is None:
            clean['checked_note'] = 'Link carried over from the local resources file; page not re-read yet.'
        out_docs.append(clean)
    # ids must be unique
    seen = {}
    for d in out_docs:
        n = seen.get(d['id'], 0)
        seen[d['id']] = n + 1
        if n:
            d['id'] += '-' + str(n + 1)
    out_docs.sort(key=lambda d: (d['covers'][0], d['kind'], d['id']))

    orgs = {}
    for key, e in sorted(lr.items()):
        if ':' not in key:
            continue
        geoid = key.split(':')[1] if key != 'state:08' else '08'
        for field, kind in (('housingAuthority', 'housing_authority'), ('advocacy', 'group')):
            for o in e.get(field) or []:
                name = (o.get('name') or '').strip()
                if not name:
                    continue
                u = o.get('url')
                if is_search(u):
                    u = None
                k = (o.get('hudCode') or name.lower())
                cur = orgs.get(k)
                if not cur:
                    cur = {'name': name, 'kind': kind, 'serves': []}
                    if kind == 'group':
                        cur['role'] = role_for(name)
                    for f in ('hudCode', 'stateAuditorId'):
                        if o.get(f):
                            cur[f] = o[f]
                    if u:
                        cur['url'] = u
                    lc_date = o.get('legalCheck') or o.get('capacity_last_verified')
                    if lc_date:
                        cur['checked'] = lc_date
                    orgs[k] = cur
                elif u and not cur.get('url'):
                    cur['url'] = u
                if geoid not in cur['serves']:
                    cur['serves'].append(geoid)
    out_orgs = []
    for o in orgs.values():
        o['serves'] = sorted(o['serves'])
        o.setdefault('checked', None)
        if o['checked'] is None:
            o['checked_note'] = 'Carried over from the local resources file; not re-read yet.'
        out_orgs.append(o)
    out_orgs.sort(key=lambda o: (o['kind'], o['name'].lower()))

    places = set()
    for d in out_docs:
        places.update(d['covers'])
    return {
        'meta': {
            'title': 'Housing studies, plans and housing groups by Colorado place',
            'as_of': AS_OF,
            'built_by': 'scripts/policy/build_local_studies.py',
            'sources': {
                'dola': lc['sources']['dola'],
                'research': lc['sources']['research'],
                'local_resources': 'data/hna/local-resources.json',
                'additions': 'data/hna/local-studies-additions.json',
            },
            'rules': [
                'A regional study lists its counties in covers; it applies to every town in them.',
                'status: final, draft, in_progress, or older (more than %d years old on %s).' % (OLD_YEARS, AS_OF),
                'No search-engine links, no person names, emails or phone numbers.',
                'checked is the day the link was last opened and read; null means carried over and not yet re-read.',
                'Group role is read from the name by fixed rules (build script ROLE_RULES); unlabelled means no rule matched.',
            ],
            'counts': {
                'documents': len(out_docs),
                'organizations': len(out_orgs),
                'geographies_with_a_document': len(places),
            },
        },
        'documents': out_docs,
        'organizations': out_orgs,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--check', action='store_true')
    a = ap.parse_args()
    data = build()
    text = json.dumps(data, indent=2, ensure_ascii=False) + '\n'
    if a.check:
        cur = ''
        if os.path.exists(OUT):
            with open(OUT, encoding='utf-8') as f:
                cur = f.read()
        if cur != text:
            print('data/hna/local-studies.json is out of date: run python3 scripts/policy/build_local_studies.py')
            sys.exit(1)
        print('local-studies: up to date')
        return
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write(text)
    print('wrote %s: %s' % (os.path.relpath(OUT, ROOT), data['meta']['counts']))


if __name__ == '__main__':
    main()
