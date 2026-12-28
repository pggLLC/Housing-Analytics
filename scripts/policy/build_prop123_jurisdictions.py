#!/usr/bin/env python3
"""Build data/policy/prop123_jurisdictions.json from DOLA's own Prop 123 lists.

DOLA publishes four lists, and this file joins them by jurisdiction:

  1. First-cycle (2024-2026) commitment filings: a Google Sheet linked from
     https://cdola.colorado.gov/commitment-filings (217 rows, 22,988 units).
  2. Expedited review ("fast track") policies DOLA has verified: a Google
     Sheet linked from https://cdola.colorado.gov/prop123fasttrack
  3. Jurisdictions DOLA has verified as meeting every statutory requirement
     (fast track plus the unit commitment): a Google Sheet linked from
     https://cdola.colorado.gov/fully-compliant-jurisdictions-under-proposition-123
     (until 2026-11 a numbered table on that page)
  4. Second-cycle (2027-2029) commitments filed in 2026: DOLA's status sheet
     (first tab of the fully compliant workbook), with each filing's status
     (Approved, Contingent Approval, Pending), date and unit goal. The table
     on the commitment-filings page adds when each commitment begins and its
     length for the filings it lists; until 2026-11 it was the only source,
     and it lists 48 of the 155 filings DOLA's sheet holds.

Until 2026-10 the file was typed by hand and had drifted far from DOLA's
lists: 62 of its 217 names were jurisdictions DOLA does not list (and 62 that
DOLA does list were missing), 155 filing dates disagreed, and it still showed
one jurisdiction as having met its commitment when DOLA had verified 41.

Usage:
  python3 scripts/policy/build_prop123_jurisdictions.py
  python3 scripts/policy/build_prop123_jurisdictions.py --from-dir DIR

After writing, it rebuilds data/policy/housing-policy-scorecard.json, which
derives prop123_committed from this file, and runs validate-schemas.

--from-dir reads saved copies (cycle1.csv, fasttrack.csv, commitment-filings.html,
compliant.csv, status.csv) instead of fetching. --skip-filings-page builds without
the commitment-filings page, which answers cloud runners with 403; by 2026-12 the
page no longer holds a second-cycle table, so it only adds begin dates and
lengths, which are then carried from the last build.

A filing that was on DOLA's status sheet at the last build and is gone now is
not dropped silently: it is listed in next_cycle.dropped_from_status_sheet with
what the sheet last said, and the jurisdiction's next_cycle becomes null. The script refuses to write when a
list parses to fewer rows than DOLA states, or when a name in lists 2-4 cannot
be placed, so a changed page leaves the committed file as it was.
"""

import argparse
import csv
import io
import json
import os
import re
import subprocess
import sys
import urllib.request
from html.parser import HTMLParser
from datetime import date, datetime

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUTPUT = os.path.join(ROOT, 'data', 'policy', 'prop123_jurisdictions.json')

FILINGS_PAGE = 'https://cdola.colorado.gov/commitment-filings'
COMPLIANT_PAGE = 'https://cdola.colorado.gov/fully-compliant-jurisdictions-under-proposition-123'
FAST_TRACK_PAGE = 'https://cdola.colorado.gov/prop123fasttrack'
CYCLE1_SHEET = 'https://docs.google.com/spreadsheets/d/1xpZFV506S-nws4oSf-nXJDs168calx620FYDiLqwN9o/export?format=csv&gid=0'
FAST_TRACK_SHEET = 'https://docs.google.com/spreadsheets/d/1MNi6SG8rNaXxVojOAYOMhcz2SmrUCjrjdEhJqgYCSG8/export?format=csv&gid=0'
COMPLIANT_SHEET = 'https://docs.google.com/spreadsheets/d/1OuAIp8mpoR7GNW0kDWb1Ubl5iuRQLJkfvDkW0OQh-Ug/export?format=csv&gid=1420508288'
# Same workbook, first tab: every 2027-2029 filing with DOLA's status.
STATUS_SHEET = 'https://docs.google.com/spreadsheets/d/1OuAIp8mpoR7GNW0kDWb1Ubl5iuRQLJkfvDkW0OQh-Ug/export?format=csv&gid=0'
# DOLA has swapped the first two columns before (Status first until 2026-11,
# Jurisdiction first by 2026-12); either order is read, nothing else.
STATUS_COLUMNS = {'Status', 'Jurisdiction', 'Commitment Date', 'Affordable Unit Goal'}
STATUSES = ('Approved', 'Contingent Approval', 'Pending')
COMPLIANT_HEADER = ['Jurisdiction', 'Date of Fast Track Review Compliance',
                    'Date of Unit Commitment Compliance', 'Required Unit Commitment Met']

# DOLA's page states these for the first cycle; the sheet must agree.
CYCLE1_FILINGS = 217
CYCLE1_UNITS = 22988

# DOLA's cdola.colorado.gov answers a non-browser user agent with 403.
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36'

# Misspellings in DOLA's lists, mapped to the cycle-1 spelling.
ALIASES = {
    'ridgeway': 'ridgway',
    'plateville': 'platteville',
}

# The status sheet calls a county's unincorporated area "X County
# Unincorporated"; the commitment is the county's. One row reads "Archuleta
# Commitment Unincorporated".
def status_name(raw):
    n = re.sub(r'\s+', ' ', raw).strip().replace(' & ', ' and ')
    n = re.sub(r'\s+Commitment\s+Unincorporated$', ' County', n, flags=re.I)
    return re.sub(r'\s+Unincorporated$', '', n, flags=re.I)

TRIBES = {
    'southern ute': 'Southern Ute Indian Tribe',
    'ute mountain ute': 'Ute Mountain Ute Tribe',
}

NOTE = (
    'Local government Proposition 123 affordable housing commitments, joined from DOLA\'s '
    'own lists: first-cycle (2024-2026) commitment filings, verified expedited review '
    '("fast track") policies, jurisdictions verified as meeting every statutory requirement, '
    'and second-cycle (2027-2029) commitments filed so far in 2026. Built by '
    'scripts/policy/build_prop123_jurisdictions.py. HB26-1313 (signed and effective '
    '2026-05-26 under its safety clause) replaces the 3% annual-growth eligibility requirement '
    'with permit-and-job-growth targets beginning the 3-year cycle on 2027-01-01; the '
    'required_commitment values below describe the current cycle.'
)


def fetch(url):
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode('utf-8')


class _TableParser(HTMLParser):
    """Collects the text of every table cell, row by row.

    An HTML parser rather than regular expressions, so markup inside a cell
    (DOLA wraps numbers in <p>) and odd tag spellings are handled the way a
    browser would. Text outside a cell is ignored.
    """

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.rows, self._row, self._cell = [], None, None

    def handle_starttag(self, tag, attrs):
        if tag == 'tr':
            self._row = []
        elif tag in ('td', 'th') and self._row is not None:
            self._cell = []

    def handle_endtag(self, tag):
        if tag in ('td', 'th') and self._cell is not None:
            self._row.append(re.sub(r'\s+', ' ', ''.join(self._cell)).strip())
            self._cell = None
        elif tag == 'tr' and self._row is not None:
            self.rows.append(self._row)
            self._row = None

    def handle_data(self, data):
        if self._cell is not None:
            self._cell.append(data)


def table_rows(src):
    """Cell text of every <tr> on a page, header rows included."""
    p = _TableParser()
    p.feed(src)
    p.close()
    return p.rows


def iso(d):
    d = (d or '').strip()
    if not d:
        return None
    for fmt in ('%m/%d/%Y', '%m/%d/%y'):
        try:
            return datetime.strptime(d, fmt).date().isoformat()
        except ValueError:
            pass
    raise ValueError('unparseable date: %r' % d)


def to_int(v):
    v = (v or '').replace(',', '').strip()
    return int(v) if re.fullmatch(r'\d+', v) else None


def parse_name(raw):
    """DOLA writes "Akron, Town of", "Adams, County of" or "Adams County".

    Returns (key, display name, kind, type). The display name follows the
    form this file has always used ("Town of Akron", "Adams County").
    """
    n = re.sub(r'\s+', ' ', raw).strip().replace(' & ', ' and ')
    m = re.fullmatch(r'(.+?),\s*(Town|City|County|City and County|Tribe)(?: of)?', n, flags=re.I)
    # The fast-track sheet also drops the comma ("Parker Town of"); only the
    # trailing "of" marks that form, so a bare "Lake City" stays a name.
    m = m or re.fullmatch(r'(.+?)\s+(Town|City|City and County) of', n, flags=re.I)
    if m:
        base, form = m.group(1).strip(), m.group(2).title().replace('And', 'and')
    elif re.search(r'\sTribe$', n, flags=re.I):
        # The status and fully compliant sheets write "Southern Ute Tribe".
        base, form = re.sub(r'\s+Tribe$', '', n, flags=re.I).strip(), 'Tribe'
    elif re.search(r'\sCounty$', n, flags=re.I):
        base, form = re.sub(r'\s+County$', '', n, flags=re.I).strip(), 'County'
    else:
        m = re.fullmatch(r'(Town|City|City and County) of (.+)', n, flags=re.I)
        if m:
            form, base = m.group(1).title().replace('And', 'and'), m.group(2).strip()
        else:
            # A bare name ("Central City") in the later lists; place_key
            # resolves it against the cycle-1 filings.
            form, base = 'Municipality', n
    key_base = base.lower().replace('mt.', 'mount')
    key_base = ALIASES.get(key_base, key_base)
    if form == 'Tribe':
        # "Southern Ute Indian Tribe" (fast-track sheet) is the cycle-1
        # "Southern Ute, Tribe of".
        key_base = key_base.replace(' indian', '')
        return 'tribe:' + key_base, TRIBES.get(key_base, base + ' Tribe'), 'tribe', 'Tribe'
    if form == 'County':
        return 'county:' + key_base, base + ' County', 'county', 'County'
    if form == 'City and County':
        return 'citycounty:' + key_base, 'City and County of ' + base, 'county', 'City/County'
    if form == 'Municipality':
        return 'place:' + key_base, base, 'municipality', form
    return 'place:' + key_base, form + ' of ' + base, 'municipality', form


def place_key(index, raw):
    """Key for a name from lists 2-4, which spell some names differently."""
    key = parse_name(raw)[0]
    if key in index:
        return key
    base = key.split(':', 1)[1]
    # A city-and-county is listed as either; a "City of Central" is DOLA's
    # cycle-1 spelling of Central City.
    for alt in ('citycounty:' + base, 'place:' + base, 'county:' + base,
                'place:' + base.replace('central city', 'central')):
        if alt in index:
            return alt
    return None


def build(src, prev=None):
    prev = prev or {}
    # 1. First-cycle filings.
    rows = list(csv.DictReader(io.StringIO(src['cycle1'])))
    units_col = next(c for c in rows[0] if c.lower().startswith('proposed'))
    records, index = [], {}
    for r in rows:
        name = (r.get('Jurisdiction') or '').strip()
        if not name:
            continue
        key, display, kind, typ = parse_name(name)
        if key in index:
            raise ValueError('duplicate jurisdiction in cycle-1 sheet: %s' % name)
        units = to_int(r[units_col])
        if units is None:
            raise ValueError('no unit count for %s' % name)
        rec = {
            'name': display,
            'kind': kind,
            'type': typ,
            'required_commitment': '3% annual affordable housing unit increase',
            'commitment_length': (r.get('Length of Commitment') or '').strip(),
            'proposed_units': units,
            'status': 'Committed',
            'filing_date': iso(r.get('Date of Commitment')),
            'source_url': FILINGS_PAGE,
            'fast_track': False,
            'fast_track_adopted': None,
            'fast_track_instrument': None,
            'compliance_verified': None,
            'next_cycle': None,
        }
        index[key] = rec
        records.append(rec)
    total = sum(r['proposed_units'] for r in records)
    if len(records) != CYCLE1_FILINGS or total != CYCLE1_UNITS:
        raise ValueError('cycle-1 sheet has %d filings / %d units; DOLA states %d / %d'
                         % (len(records), total, CYCLE1_FILINGS, CYCLE1_UNITS))

    unplaced = []
    fast_track_only = []

    # 2. Verified fast-track policies.
    ft_rows = list(csv.reader(io.StringIO(src['fasttrack'])))
    ft_updated = None
    ft_count = 0
    for r in ft_rows[1:]:
        name = (r[0] if r else '').strip()
        m = re.match(r'Last updated:\s*(\S+)', name)
        if m:
            ft_updated = iso(m.group(1))
            continue
        if not name or name.startswith('*'):
            continue
        ft_count += 1
        key = place_key(index, name)
        if key is None:
            # A government can adopt fast track without a first-cycle
            # commitment (it may file for the second cycle instead).
            fast_track_only.append({'name': parse_name(name)[1],
                                    'fast_track_adopted': iso(r[1]) if len(r) > 1 else None})
            continue
        rec = index[key]
        rec['fast_track'] = True
        rec['fast_track_adopted'] = iso(r[1]) if len(r) > 1 else None
        rec['fast_track_instrument'] = next((c.strip() for c in r[2:4] if c.strip()), None)
    if ft_count < 100:
        raise ValueError('fast-track sheet parsed to %d rows; expected 100 or more' % ft_count)

    # 3. Fully compliant (unit commitment met and fast track verified).
    # The sheet has no row numbers, so every row must be whole: a name, both
    # verification dates and a unit count. A changed header stops the build.
    met = 0
    items = 0
    c_rows = list(csv.reader(io.StringIO(src['compliant'])))
    if not c_rows or [c.strip() for c in c_rows[0][:4]] != COMPLIANT_HEADER:
        raise ValueError('fully compliant sheet header changed: %r' % (c_rows[0] if c_rows else None))
    for row in c_rows[1:]:
        if not row or not row[0].strip():
            continue
        items += 1
        # DOLA writes N/A in both unit columns for a tribe it verified on fast
        # track alone (both Ute tribes, 2026-12-18); those are kept as unknown,
        # never zero. Any other gap is an incomplete row.
        units_na = len(row) >= 4 and row[2].strip().upper() == 'N/A' and row[3].strip().upper() == 'N/A'
        if len(row) < 4 or not row[1].strip() or (not units_na and (not row[2].strip() or to_int(row[3]) is None)):
            raise ValueError('fully compliant row %r is incomplete' % (row,))
        if units_na and parse_name(row[0])[2] != 'tribe':
            raise ValueError('fully compliant row %r has N/A units but is not a tribe' % (row,))
        key = place_key(index, row[0])
        if key is None:
            unplaced.append(('fully compliant', row[0]))
            continue
        rec = index[key]
        if rec['status'] == 'Commitment Met':
            raise ValueError('%s is listed twice as fully compliant' % row[0])
        rec['status'] = 'Commitment Met'
        rec['compliance_verified'] = {
            'expedited_review': iso(row[1]),
            'unit_commitment': None if units_na else iso(row[2]),
            'required_units_met': None if units_na else to_int(row[3]),
        }
        met += 1
    if not items:
        raise ValueError('no rows parsed from the fully compliant sheet')

    # 4. Second-cycle commitments filed in 2026. DOLA's status sheet lists
    # every filing; the commitment-filings page adds begin date and length
    # for the ones it lists.
    page = {}
    for row in (table_rows(src['filings']) if src.get('filings') else []):
        if len(row) != 5 or not re.search(r'\d+/\d+/\d{4}', row[1]) or not re.search(r'years?', row[3]):
            continue
        if to_int(row[4]) is None:
            # A goal DOLA has not stated is unknown, not zero; summing it as 0
            # would understate unit_goal_total.
            raise ValueError('second-cycle filing %s has no numeric unit goal: %r' % (row[0], row[4]))
        page[parse_name(row[0])[0]] = row
    # With no second-cycle table on the page, keep the begin date and length
    # the page gave at an earlier build.
    prev_nc = {f['name']: f for f in ((prev.get('next_cycle') or {}).get('filings') or [])}
    carry = not page
    s_rows = list(csv.reader(io.StringIO(src['status'])))
    head = [c.strip() for c in s_rows[0][:4]] if s_rows else []
    if set(head) != STATUS_COLUMNS:
        raise ValueError('status sheet header changed: %r' % (s_rows[0] if s_rows else None))
    order = [head.index(c) for c in ('Status', 'Jurisdiction', 'Commitment Date', 'Affordable Unit Goal')]
    next_cycle, seen = [], set()
    for raw in s_rows[1:]:
        if not any(c.strip() for c in raw[:4]):
            continue
        # A short or nameless row is a parse failure, never a missing filing:
        # skipping it would list the jurisdiction as dropped by DOLA.
        if len(raw) < 4:
            raise ValueError('status sheet row %r has fewer than 4 columns' % (raw,))
        row = [raw[i] for i in order]
        if not row[1].strip():
            raise ValueError('status sheet row %r has no jurisdiction' % (raw,))
        status = row[0].strip()
        if status not in STATUSES:
            raise ValueError('status sheet row %r has an unknown status' % (row,))
        name = status_name(row[1])
        key, display = parse_name(name)[:2]
        if key in seen:
            raise ValueError('%s is listed twice in the status sheet' % row[1])
        seen.add(key)
        # The page and the sheet spell a few names differently ("City of
        # Central" / "Central City, City of"), as place_key allows for.
        on_page = next((page.pop(k) for k in (key, key.replace('central city', 'central'))
                        if k in page), None)
        # DOLA writes "N/A" where a filing has no date or goal (a tribe).
        na = lambda v: '' if v.strip().upper() == 'N/A' else v
        row = [row[0], row[1], na(row[2]), na(row[3])]
        goal = to_int(row[3])
        if row[3].strip() and goal is None:
            raise ValueError('status sheet row %r has a unit goal that is not a number' % (row,))
        if goal is None and on_page:
            goal = to_int(on_page[4])
        entry = {
            # The page's submission date where it lists the filing; the
            # sheet's commitment date is a day earlier for a few.
            'submitted': iso(on_page[1]) if on_page else iso(row[2]),
            'status': status,
            'begins': iso(on_page[2]) if on_page else None,
            'length': on_page[3] if on_page else None,
            # None when DOLA has not stated it: unknown, never zero.
            'unit_goal': goal,
        }
        # Stricter than place_key: a county and a town of the same name are
        # different filers (Alamosa County has no 2024-2026 commitment, the
        # City of Alamosa does), so never cross county and town here.
        kind, base = key.split(':', 1)
        placed = next((k for k in (key, 'citycounty:' + base if kind in ('county', 'place') else None,
                                   'place:' + base.replace('central city', 'central') if kind == 'place' else None)
                       if k and k in index), None)
        if placed is not None:
            if index[placed]['next_cycle'] is not None:
                raise ValueError('two status-sheet rows place on %s' % index[placed]['name'])
            index[placed]['next_cycle'] = entry
        out_name = index[placed]['name'] if placed else display
        if carry and out_name in prev_nc and prev_nc[out_name].get('begins'):
            # The filings the page listed: keep its submission date too, as
            # the build always preferred it.
            for f in ('submitted', 'begins', 'length'):
                entry[f] = prev_nc[out_name].get(f)
        next_cycle.append(dict({'name': out_name}, **entry))
    if page:
        raise ValueError('filings on the commitment-filings page missing from the status sheet: %s'
                         % sorted(r[0] for r in page.values()))
    if not next_cycle:
        raise ValueError('no second-cycle rows parsed from the status sheet')

    if unplaced:
        raise ValueError('names DOLA lists that match no cycle-1 filing: %s' % unplaced)

    # Filings on the sheet at the last build that are gone now, plus any
    # flagged earlier that have not come back.
    # Compare by key, not display name: a filing can change name between
    # builds when it newly places on its cycle-1 record ("Southern Ute Tribe"
    # became "Southern Ute Indian Tribe" in 2026-12).
    def drop_key(n):
        return parse_name(n)[0]
    now_keys = {drop_key(e['name']) for e in next_cycle}
    dropped = [d for d in ((prev.get('next_cycle') or {}).get('dropped_from_status_sheet') or [])
               if drop_key(d['name']) not in now_keys]
    flagged = {drop_key(d['name']) for d in dropped}
    for name, f in sorted(prev_nc.items()):
        if drop_key(name) not in now_keys and drop_key(name) not in flagged:
            dropped.append({
                'name': name,
                'last_status': f.get('status'),
                'submitted': f.get('submitted'),
                'unit_goal': f.get('unit_goal'),
                'last_listed_build': prev.get('updated'),
                'missing_since_build': date.today().isoformat(),
                'note': 'On DOLA\'s status sheet at the last build, not on it now. DOLA gives no reason; '
                        'confirm with DOLA before calling it withdrawn or rejected.',
            })

    records.sort(key=lambda r: (r['kind'] != 'county', r['name'].lower()))
    return {
        'updated': date.today().isoformat(),
        'source_url': FILINGS_PAGE,
        'sources': {
            'cycle1_filings': {'page': FILINGS_PAGE, 'sheet': CYCLE1_SHEET.split('/export')[0]},
            'fast_track': {'page': FAST_TRACK_PAGE, 'sheet': FAST_TRACK_SHEET.split('/export')[0],
                           'sheet_last_updated': ft_updated},
            'fully_compliant': {'page': COMPLIANT_PAGE, 'sheet': COMPLIANT_SHEET.split('/export')[0]},
            'next_cycle_filings': {'page': FILINGS_PAGE,
                                   'begins_and_length': ('read from this page' if not carry else
                                                         'carried from earlier builds: the page had no '
                                                         'second-cycle table at this build')},
            'next_cycle_status': {'page': COMPLIANT_PAGE, 'sheet': STATUS_SHEET.split('/export')[0]},
        },
        'note': NOTE,
        'total_projected_units': total,
        'fast_track_count': sum(1 for r in records if r['fast_track']),
        'fast_track_without_cycle1_commitment': fast_track_only,
        'commitment_met_count': met,
        'next_cycle': {
            'cycle': '2027-2029',
            'filing_deadline': '2026-11-01',
            'filed_count': len(next_cycle),
            'status_counts': {st: sum(1 for e in next_cycle if e['status'] == st) for st in STATUSES},
            # The total of the goals DOLA states; unit_goal_unstated filings
            # have none yet and are not counted as zero.
            'unit_goal_total': sum(e['unit_goal'] for e in next_cycle if e['unit_goal'] is not None),
            'unit_goal_unstated': sum(1 for e in next_cycle if e['unit_goal'] is None),
            'filings': sorted(next_cycle, key=lambda e: e['name'].lower()),
            'dropped_from_status_sheet': dropped,
        },
        'jurisdictions': records,
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--from-dir', help='read saved copies instead of fetching')
    ap.add_argument('--skip-filings-page', action='store_true',
                    help='build without the commitment-filings page (403 from cloud runners)')
    args = ap.parse_args()
    if args.from_dir:
        def rd(name):
            with open(os.path.join(args.from_dir, name), encoding='utf-8') as fh:
                return fh.read()
        src = {'cycle1': rd('cycle1.csv'), 'fasttrack': rd('fasttrack.csv'),
               'filings': None if args.skip_filings_page else rd('commitment-filings.html'),
               'compliant': rd('compliant.csv'),
               'status': rd('status.csv')}
    else:
        src = {'cycle1': fetch(CYCLE1_SHEET), 'fasttrack': fetch(FAST_TRACK_SHEET),
               'filings': None if args.skip_filings_page else fetch(FILINGS_PAGE),
               'compliant': fetch(COMPLIANT_SHEET),
               'status': fetch(STATUS_SHEET)}
    try:
        prev = {}
        if os.path.exists(OUTPUT):
            with open(OUTPUT, encoding='utf-8') as fh:
                prev = json.load(fh)
        out = build(src, prev)
        # DOLA's verifications and second-cycle filings only accumulate, so a
        # smaller count means a list did not parse in full.
        for label, now, before in (
            ('commitment_met_count', out['commitment_met_count'], prev.get('commitment_met_count')),
            # A filing DOLA took off the sheet is flagged in dropped_from_status_sheet,
            # so count it here; any other fall still stops the build.
            ('next_cycle filed_count', out['next_cycle']['filed_count'] + sum(
                1 for d in out['next_cycle']['dropped_from_status_sheet']
                if d['missing_since_build'] == out['updated']),
             (prev.get('next_cycle') or {}).get('filed_count')),
        ):
            if isinstance(before, int) and now < before:
                raise ValueError('%s fell from %d to %d' % (label, before, now))
    except ValueError as e:
        print('build_prop123_jurisdictions: %s; file left unchanged' % e, file=sys.stderr)
        return 1
    with open(OUTPUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, indent=2, ensure_ascii=False)
        f.write('\n')
    print('wrote %s: %d jurisdictions, %d fast track, %d met, %d second-cycle filings'
          % (os.path.relpath(OUTPUT, ROOT), len(out['jurisdictions']), out['fast_track_count'],
             out['commitment_met_count'], out['next_cycle']['filed_count']))
    # Files derived from this one, then the schema gate (AGENTS.md rule 3).
    # The two byte manifests are regenerated by ci-checks on the PR.
    for cmd in (['python3', 'scripts/policy/build_housing_scorecard.py'],
                ['python3', 'scripts/policy/build_leading_signals.py'],
                ['node', 'scripts/validate-schemas.js']):
        print('running ' + ' '.join(cmd))
        if subprocess.run(cmd, cwd=ROOT, stdout=subprocess.DEVNULL).returncode != 0:
            print('build_prop123_jurisdictions: %s failed' % ' '.join(cmd), file=sys.stderr)
            return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
