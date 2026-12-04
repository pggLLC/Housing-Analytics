#!/usr/bin/env python3
"""Fill awards_read in data/policy/prop123-money-ledger.json from COHO's award files.

Reads data/policy/funding-awards/ledger.json (OEDIT's Prop 123 programs, administered
with CHFA) and data/policy/funding-awards/dola-awards.json (DOLA Prop 123 programs).
Sums by state fiscal year (July to June) and program, keeping awarded and
requested-only dollars apart, so a selection list that prints only the amount
requested is never counted as an award. The curated parts of the ledger are not
touched. Run after either award file changes:

  python3 scripts/policy/build_prop123_money_ledger.py
  python3 scripts/policy/build_prop123_money_ledger.py --check   # exit 1 if stale
"""
import collections
import re
import json
import os
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
LEDGER = os.path.join(ROOT, 'data', 'policy', 'prop123-money-ledger.json')
OEDIT = os.path.join(ROOT, 'data', 'policy', 'funding-awards', 'ledger.json')
DOLA = os.path.join(ROOT, 'data', 'policy', 'funding-awards', 'dola-awards.json')
# An award whose printed program also names another source (for example "Prop 123 AHOP, SB22-159") publishes no
# Prop 123 share, so its dollars are kept apart as mixed_source and never added to the Prop 123 total.
# HOME (the federal program) is matched in capitals only, so "Home Ownership" is not read as HOME.
OTHER_SOURCE = re.compile(r'SB\s?22-?159|\bHOME\b|\bHDG\b|Housing Development Grant|\bCDBG\b|Housing Trust Fund|\bHTF\b')


def fy_label(short):
    # 'FY23-24' -> 'FY 2023-24'
    a, b = short[2:].split('-')
    return 'FY 20%s-%s' % (a, b)


def fy_from_date(iso):
    y, m = int(iso[:4]), int(iso[5:7])
    end = y + 1 if m >= 7 else y
    return 'FY %d-%02d' % (end - 1, end % 100)


def build():
    rows = collections.defaultdict(lambda: {'awarded_dollars': 0, 'awarded_count': 0, 'requested_only_dollars': 0, 'requested_only_count': 0, 'mixed_source_dollars': 0, 'mixed_source_count': 0, 'no_amount_count': 0})
    with open(OEDIT) as f:
        oedit = json.load(f)
    for r in oedit['awards']:
        if 'Prop 123' not in (r.get('program') or ''):
            continue
        fy = fy_label(r['fiscal_year']) if r.get('fiscal_year') else 'Year not printed'
        k = (fy, 'OEDIT', r['program'])
        if r.get('amount_awarded'):
            rows[k]['awarded_dollars'] += r['amount_awarded']; rows[k]['awarded_count'] += 1
        elif r.get('amount_requested'):
            rows[k]['requested_only_dollars'] += r['amount_requested']; rows[k]['requested_only_count'] += 1
        else:
            rows[k]['no_amount_count'] += 1
    with open(DOLA) as f:
        dola = json.load(f)
    for r in dola['awards']:
        if 'Prop 123' not in (r.get('program') or ''):
            continue
        fy = fy_from_date(r['announced']) if r.get('announced') else 'Year not printed'
        k = (fy, 'DOLA', r['program'])
        amt = r.get('amount') or 0
        if amt and OTHER_SOURCE.search(r.get('program_as_printed') or ''):
            rows[k]['mixed_source_dollars'] += amt; rows[k]['mixed_source_count'] += 1
        elif amt and r.get('amount_basis') == 'awarded':
            rows[k]['awarded_dollars'] += amt; rows[k]['awarded_count'] += 1
        elif amt:
            rows[k]['requested_only_dollars'] += amt; rows[k]['requested_only_count'] += 1
        else:
            rows[k]['no_amount_count'] += 1
    out = []
    for (fy, agency, program) in sorted(rows):
        v = rows[(fy, agency, program)]
        out.append(dict({'fy': fy, 'agency': agency, 'program': program}, **{k: round(x) if isinstance(x, float) else x for k, x in v.items()}))
    return {
        'built_by': 'scripts/policy/build_prop123_money_ledger.py',
        'from': {
            'oedit': {'file': 'data/policy/funding-awards/ledger.json', 'generated_at': oedit['meta'].get('generated_at')},
            'dola': {'file': 'data/policy/funding-awards/dola-awards.json', 'captured': dola['meta'].get('captured')},
        },
        'caveat': 'Awards COHO has read from award lists and DOLA board records. Not all spending: DOLA homelessness, local planning and some support-fund awards are not in these files, a selection that prints only the amount requested is kept apart as requested_only, and an award that also names another source (no Prop 123 share published) is kept apart as mixed_source.',
        'rows': out,
    }


def main():
    with open(LEDGER) as f:
        led = json.load(f)
    if '--check' in sys.argv:
        if led.get('awards_read') != build():
            print('awards_read is stale: run python3 scripts/policy/build_prop123_money_ledger.py')
            return 1
        print('awards_read matches the award files')
        return 0
    led['awards_read'] = build()
    with open(LEDGER, 'w') as f:
        json.dump(led, f, indent=1, ensure_ascii=False)
        f.write('\n')
    for r in led['awards_read']['rows']:
        print(r['fy'], r['agency'], r['program'], r['awarded_dollars'], r['requested_only_dollars'])
    return 0


if __name__ == '__main__':
    sys.exit(main())
