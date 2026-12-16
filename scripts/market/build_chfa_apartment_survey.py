#!/usr/bin/env python3
"""Build data/market/chfa_apartment_survey_co.json from CHFA's Colorado Statewide Apartment Survey PDF.

The Colorado Statewide Apartment Survey is CHFA's quarterly report of rents and vacancy at stabilized market-rate
apartments in 18 Colorado market areas (researched by 1876 Analytics, sponsored by CHFA). It is the dated vacancy
report CHFA itself publishes, so the market area tool shows it beside the capture rate (paul, 3 Dec 2026: "search for
tax credit vacancy reports and date the information").

What it is and is not:
  * market-rate apartments only: the survey "does not include affordable units, age-restricted units, or employee
    housing units". Each area page does print CHFA's count of tax credit (LIHTC) homes in the area, kept here.
  * the seven-county Denver/Boulder metro is not covered (the site uses the Apartment Association of Metro Denver
    report there, data/market/aamd-denver-vacancy.json).
  * stabilized properties only; asking rents before concessions (the survey's "gross"), utilities not tracked;
    rents collected in the last month of the quarter.
  * CHFA's terms: material "may be quoted or reproduced without special permission so long as proper reference is
    given to credit both Colorado Housing and Finance Authority and 1876 Analytics". The file keeps that credit.

Usage (the PDF is fetched by hand from the landing page; CI does not download it):
  python3 scripts/market/build_chfa_apartment_survey.py --pdf Colorado-Statewide-Apartment-Survey-3Q-2026.pdf \
      --url '<the PDF link on CHFA's page>' --published 2026-11-17
Needs `pdftotext` (poppler). Each run replaces the file; the counties each area covers are this script's reading of
the survey's area names (AREA_COUNTIES below), not CHFA's.
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'data' / 'market' / 'chfa_apartment_survey_co.json'
LANDING = 'https://www.chfainfo.com/rental-housing/colorado-statewide-apartment-survey'

# The survey's 18 areas, by the name on each area's own page, with the summary table's short name and the counties
# (5-digit FIPS) whose sites the area stands for. A town-named area (Alamosa, Craig, Durango ...) surveys apartments in
# and near that town; it is matched to its county and the page says which town it is.
AREAS = [
    ('Alamosa', 'Alamosa', ['08003'], 'town'),
    ('Cañon City', 'Cañon City', ['08043'], 'town'),
    ('Colorado Springs Metro Area', 'Colo Spgs Metro Area', ['08041', '08119'], 'metro'),
    ('Craig', 'Craig', ['08081'], 'town'),
    ('Durango', 'Durango', ['08067'], 'town'),
    ('Eagle County', 'Eagle County', ['08037'], 'county'),
    ('Fort Collins Metro Area', 'Fort Collins Metro Area', ['08069'], 'metro'),
    ('Fort Morgan/Wiggins', 'Fort Morgan/Wiggins', ['08087'], 'town'),
    ('Glenwood Springs Metro Area', 'Glenwood Spgs Metro Area', ['08045'], 'metro'),
    ('Grand Junction Metro Area', 'Grand Junction Metro Area', ['08077'], 'metro'),
    ('Greeley Metro Area', 'Greeley Metro Area', ['08123'], 'metro'),
    ('La Junta', 'La Junta', ['08089'], 'town'),
    ('Montrose/Ridgway/Delta', 'Montrose/Ridgway/Delta', ['08085', '08091', '08029'], 'town'),
    ('Pueblo Metro Area', 'Pueblo Metro Area', ['08101'], 'metro'),
    ('Steamboat Springs/Hayden', 'Steamboat Spgs/Hayden', ['08107'], 'town'),
    ('Sterling', 'Sterling', ['08075'], 'town'),
    ('Summit County', 'Summit County', ['08117'], 'county'),
    ('Trinidad', 'Trinidad', ['08071'], 'town'),
]
# Area-page figures: (key, label as printed). Every label must be on every area page; a figure the survey prints as
# N/A is kept as null with a <key>_unavailable reason, and anything else unreadable stops the build.
AREA_FIELDS = [
    ('properties_surveyed', r'No\. Properties Surveyed'),
    ('lihtc_units_chfa', r'LIHTC Units per CHFA'),
    ('est_market_rate_5plus_units', r'Est\. Market Rate 5\+ Units'),
    ('census_5plus_units', r'5\+ Unit Props per Census\*?\*?'),
]
# What each area surveys, in the survey's own terms (its introduction lists the markets "including nearby areas where
# applicable"; Basalt and El Jebel are counted in Glenwood Springs, and Aspen/Snowmass are left out). A town-named
# area surveys apartments in and near that town, not its whole county.
COVERAGE = {
    'Colorado Springs Metro Area': 'The area takes in the Colorado Springs metro: El Paso and Teller counties.',
    'Eagle County': 'The area takes in Eagle County, except Basalt and El Jebel, which the survey counts in its Glenwood Springs area.',
    'Fort Collins Metro Area': 'The area takes in the Fort Collins metro: Larimer County.',
    'Glenwood Springs Metro Area': 'The area takes in Garfield County, plus Basalt and El Jebel; it leaves out Aspen and Snowmass.',
    'Grand Junction Metro Area': 'The area takes in the Grand Junction metro: Mesa County.',
    'Greeley Metro Area': 'The area takes in the Greeley metro: Weld County.',
    'Pueblo Metro Area': 'The area takes in the Pueblo metro: Pueblo County.',
    'Summit County': 'The area takes in Summit County.',
}
# Counties next to a survey area that the survey leaves out. A site there gets the area as the nearest one surveyed,
# labelled as such, never as a survey of its own tracts.
NEARBY = {
    'Glenwood Springs Metro Area': (['08097'], 'Pitkin County: the survey leaves out Aspen and Snowmass, so the Glenwood Springs area is the nearest one surveyed, not a survey of these tracts.'),
}


def coverage_of(name, kind):
    if name in COVERAGE:
        return COVERAGE[name]
    town = name.replace('/', ', ')
    town = re.sub(r', ([^,]+)$', r' and \1', town)
    return f'The area takes in apartments in and near {town}.'


QUARTER_WORD = {'1st': 1, '2nd': 2, '3rd': 3, '4th': 4}
COLLECTED = {1: 'March', 2: 'June', 3: 'September', 4: 'December'}

PCT = r'(-?\d+(?:\.\d+)?)%'
MONEY = r'\$([\d,]+)'


def num(s):
    return None if s is None else float(str(s).replace(',', '').replace('$', '').replace('%', ''))


def pdf_text(pdf):
    try:
        return subprocess.run(['pdftotext', '-layout', str(pdf), '-'], check=True, capture_output=True, text=True).stdout
    except FileNotFoundError:
        sys.exit('pdftotext not found: install poppler')


def survey_quarter(text):
    m = re.search(r'Survey Summary,\s*([1-4])Q\s*(\d{4})', text)
    if not m:
        sys.exit('could not find "Survey Summary, <n>Q <year>": not a Colorado Statewide Apartment Survey?')
    return int(m.group(2)), int(m.group(1))


def summary_rows(text):
    """The 'Survey Summary' table: vacancy, average and median rent, units surveyed, vacant, average year built."""
    start = text.index('Survey Summary,')
    block = text[start:text.index('Statewide Totals', start) + 200]
    rows = {}
    pat = re.compile(r'^(\S.*?)\s+' + PCT + r'\s+' + MONEY + r'\s+' + MONEY + r'\s+\(?\$?[\d,]+\)?\s+([\d,]+)\s+\(?([\d,]+)\)?\s+(\d{4})\s*$')
    for line in block.splitlines():
        m = pat.match(line.rstrip())  # an indented line (a metro's submarket) does not match
        if m:
            rows[m.group(1).strip()] = {
                'vacancy_pct': num(m.group(2)), 'average_rent': num(m.group(3)), 'median_rent': num(m.group(4)),
                'units_surveyed': int(num(m.group(5))), 'vacant_units': int(num(m.group(6))), 'average_year_built': int(m.group(7))}
    return rows


def vacancy_series(text, short, quarters):
    """The vacancy-by-submarket table: one row per area, right-aligned, ending at this quarter."""
    hdr = re.search(r'^Submarket\s+((?:\d{4} [1-4]Q\s*)+)$', text, flags=re.M)
    if not hdr:
        return []
    labels = re.findall(r'(\d{4}) ([1-4])Q', hdr.group(1))
    body = text[hdr.end():hdr.end() + 20000]
    for line in body.splitlines():
        if line.startswith(' ') or not line.strip():
            continue
        if re.match(re.escape(short) + r'\s{2,}', line):
            vals = [num(v) for v in re.findall(PCT, line)]
            pairs = list(zip(labels[-len(vals):], vals))
            return [{'quarter': f'{y}-Q{q}', 'vacancy_pct': v} for (y, q), v in pairs][-quarters:]
    return []


def area_page(text, name, year, q):
    """The area's own page: properties surveyed and CHFA's count of tax credit homes."""
    word = {1: '1st', 2: '2nd', 3: '3rd', 4: '4th'}[q]
    head = f'{name}, {word} Quarter {year}'
    i = text.find(head)
    if i < 0:
        sys.exit(f'{name}: no "{head}" page; the survey\'s layout changed')
    page = text[i:i + 2500]
    got = {}
    for key, label in AREA_FIELDS:
        m = re.search(label + r'\s+([\d,]+|N/A)(?=\s|$)', page)
        if not m:
            sys.exit(f'{name}: could not read "{label}" on its page; the survey\'s layout changed')
        if m.group(1) == 'N/A':
            # The survey itself prints N/A (Trinidad 3Q 2026: CHFA's tax credit count exceeds the Census 5+ count, so
            # there is no market-rate remainder to estimate). Kept as null, with the reason beside it.
            got[key] = None
            got[key + '_unavailable'] = f'The survey prints N/A for this figure on the {name} page ({word} quarter {year}).'
        else:
            got[key] = int(num(m.group(1)))
    return got


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--pdf', required=True)
    ap.add_argument('--url', required=True, help='the PDF link on CHFA\'s landing page')
    ap.add_argument('--published', required=True, help='ISO date CHFA posted the report (the PDF\'s creation date)')
    ap.add_argument('--quarters', type=int, default=8, help='quarters of vacancy history to keep')
    a = ap.parse_args()
    text = pdf_text(a.pdf)
    year, q = survey_quarter(text)
    rows = summary_rows(text)
    state = rows.get('Statewide Totals')
    areas = []
    for name, short, counties, kind in AREAS:
        r = rows.get(short)
        if not r:
            sys.exit(f'{short}: not in the summary table; the survey\'s areas changed, update AREAS')
        page = area_page(text, name, year, q)
        series = vacancy_series(text, short, a.quarters)
        if not series or series[-1]['vacancy_pct'] != r['vacancy_pct']:
            sys.exit(f'{short}: the vacancy history does not end on the summary table\'s {r["vacancy_pct"]}%')
        near = NEARBY.get(name)
        areas.append({'name': name, 'kind': kind, 'counties': counties, 'coverage': coverage_of(name, kind),
                      **({'nearby_counties': near[0], 'nearby_note': near[1]} if near else {}),
                      **r, **page, 'vacancy_history': series})
    out = {
        'meta': {
            'title': 'Colorado Statewide Apartment Survey',
            'publisher': 'Colorado Housing and Finance Authority (CHFA)',
            'author': '1876 Analytics, an affiliate of Apartment Appraisers & Consultants, Inc.',
            'credit': 'Colorado Housing and Finance Authority and 1876 Analytics',
            'quarter': f'{year}-Q{q}',
            'rents_collected': f'{COLLECTED[q]} {year}',
            'published': a.published,
            'source_url': a.url,
            'landing_url': LANDING,
            'next_expected': 'about 15 February, May, August and November (six weeks after each quarter)',
            'covers': 'Stabilized market-rate apartments in 18 Colorado market areas. The survey does not include affordable (tax credit), age-restricted or employee housing units, and does not cover the seven-county Denver/Boulder metro.',
            # The survey's "gross" means before concessions (not net or effective rent), not CHFA's or the Census's
            # gross rent with utilities. Its methods page: utilities included in rents are not tracked, so some
            # properties' rents include some utilities and others none (COHO methods review, item 4).
            'rents': 'Asking rents before concessions, unfurnished (the survey calls them gross rents: not net of concessions). Utilities are not tracked: some properties\' rents include some utilities, others none. Not the same basis as CHFA\'s maximum rents or the Census\'s gross rent, which include tenant-paid utilities.',
            'rent_basis': 'asking_before_concessions_utilities_not_tracked',
            'counties_note': 'counties: the counties whose sites each area stands for, read from the survey\'s area names by this script; coverage says what the area surveys, in the survey\'s terms (a town-named area surveys apartments in and near that town, not its whole county). nearby_counties: counties the survey leaves out that sit next to the area (Pitkin County: Aspen and Snowmass are not surveyed); a site there gets the area as the nearest one surveyed, with nearby_note.',
            'lihtc_note': 'lihtc_units_chfa: the survey\'s own count of tax credit homes in the area, "per CHFA"; they are not in the vacancy or rent figures.',
            'built': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
            'builder': 'scripts/market/build_chfa_apartment_survey.py',
        },
        'statewide': {k: state[k] for k in ('vacancy_pct', 'average_rent', 'median_rent', 'units_surveyed')} if state else None,
        'areas': areas,
    }
    OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False) + '\n')
    print(f'wrote {OUT.relative_to(ROOT)}: {len(areas)} areas, {year}-Q{q}')


if __name__ == '__main__':
    main()
