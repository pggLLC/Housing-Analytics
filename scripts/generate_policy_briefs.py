#!/usr/bin/env python3
"""
generate_policy_briefs.py — Generate AI-assisted policy briefs from alerts and housing data.

Reads the news archive (data/alerts/archive/YYYY-MM.json, one file per month; see
scripts/news/alerts_archive.py) plus key housing datasets, then produces
structured policy brief summaries written to data/policy_briefs.json.

This script generates rule-based briefs when no LLM API is configured, and
can optionally call the OpenAI chat API (GPT-4) for richer summaries when the
OPENAI_API_KEY environment variable is set.

Usage:
    python3 scripts/generate_policy_briefs.py                 # briefs + stories
    python3 scripts/generate_policy_briefs.py --stories-only  # stories only; briefs kept

Environment variables:
    OPENAI_API_KEY  — optional; enables LLM-assisted summary generation
    BRIEFS_MAX      — maximum number of briefs to generate (default: 20)

Output:
    data/policy_briefs.json — `briefs` (per-topic) and `stories` (one per
    headline, read by policy-briefs.html)
"""

from __future__ import annotations

import json
import os
import re
import sys
import textwrap
import urllib.parse
import urllib.request
from datetime import date, datetime, timezone
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / 'scripts' / 'news'))
import outlets as outlet_register  # noqa: E402  (scripts/news/outlets.py)
import agency_releases  # noqa: E402  (scripts/news/agency_releases.py)
import story_summaries  # noqa: E402  (scripts/news/story_summaries.py)
import alerts_archive  # noqa: E402  (scripts/news/alerts_archive.py)
TOOL_WATCH_FILE = REPO_ROOT / 'data' / 'policy' / 'tool-watch.json'
OUT_FILE = REPO_ROOT / 'data' / 'policy_briefs.json'
BRIEFS_MAX = int(os.environ.get('BRIEFS_MAX', '20'))

# Policy topic labels
TOPIC_LABELS: dict[str, str] = {
    'affordable_housing': 'Affordable Housing',
    'rent': 'Rent & Tenants',
    'homelessness': 'Homelessness',
    'zoning': 'Zoning & Land Use',
    'market': 'Housing Market',
    'policy': 'Housing Policy',
    'construction': 'Construction & Permitting',
    'infrastructure': 'Infrastructure & Funding',
    'tool_watch': 'Tool Evaluations',
    'general': 'General',
}

# Datasets that may be referenced in briefs
RELATED_DATA_MAP: dict[str, str] = {
    'affordable_housing': 'data/market/hud_lihtc_co.geojson',
    'rent': 'data/market/acs_tract_metrics_co.json',
    'market': 'data/market/acs_tract_metrics_co.json',
    'zoning': 'data/policy/prop123_jurisdictions.json',
    'policy': 'data/policy/prop123_jurisdictions.json',
    'construction': 'data/market/hud_lihtc_co.geojson',
    'infrastructure': 'data/policy/funding-watch-sources.json',
    'tool_watch': 'data/policy/tool-watch.json',
    'homelessness': 'data/market/acs_tract_metrics_co.json',
    'general': 'data/market/acs_tract_metrics_co.json',
}


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def load_json_safe(path: Path) -> dict | list | None:
    try:
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return None


def group_alerts_by_topic(alerts: list[dict]) -> dict[str, list[dict]]:
    groups: dict[str, list[dict]] = {}
    for alert in alerts:
        topic = alert.get('topic', 'general')
        groups.setdefault(topic, []).append(alert)
    return groups


def tool_watch_alerts() -> list[dict]:
    """Convert curated tool-watch entries into brief-source alert records."""
    data = load_json_safe(TOOL_WATCH_FILE)
    if not isinstance(data, dict):
        return []
    entries = data.get('entries') or []
    meta = data.get('meta') or {}
    alerts: list[dict] = []
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        title = entry.get('title') or entry.get('tool_name') or ''
        source_url = entry.get('source_url') or ''
        if not title or not source_url:
            continue
        vendor = entry.get('vendor') or 'Tool source'
        alerts.append({
            'topic': 'tool_watch',
            'title': title,
            'source': vendor,
            'url': source_url,
            'date': entry.get('last_verified') or meta.get('last_verified') or meta.get('as_of') or '',
            'region': 'National tool evaluation',
            'tool_name': entry.get('tool_name') or title,
            'vendor': vendor,
            'category': entry.get('category') or '',
            'status': entry.get('status') or '',
            'capability_summary': entry.get('capability_summary') or '',
            'relevance_to_coho': entry.get('relevance_to_coho') or '',
            'source_note': entry.get('source_note') or '',
        })
    return alerts


def build_rule_based_brief(topic: str, alerts: list[dict]) -> dict:
    """Generate a structured brief without LLM based on alert aggregation."""
    label = TOPIC_LABELS.get(topic, topic.replace('_', ' ').title())
    recent = sorted(alerts, key=lambda a: a.get('date') or '', reverse=True)[:5]

    titles = [a.get('title', '') for a in recent if a.get('title')]
    regions = list({a.get('region', 'Colorado') for a in recent if a.get('region')})
    sources = list({a.get('source', '') for a in recent if a.get('source')})[:5]

    summary_parts = [
        f"Recent news coverage on {label.lower()} in Colorado covers {len(alerts)} item(s).",
    ]
    if titles:
        summary_parts.append(f"Notable headlines include: {'; '.join(titles[:3])}.")
    if regions:
        summary_parts.append(f"Coverage spans: {', '.join(regions[:4])}.")

    # Build articles list with title, source, link, date for each alert
    articles = []
    for a in sorted(alerts, key=lambda x: x.get('date') or '', reverse=True):
        art = {'title': a.get('title', ''), 'source': a.get('source', '')}
        if a.get('url') or a.get('link'):
            art['link'] = a.get('url') or a['link']
        if a.get('date'):
            art['date'] = a['date'][:10]
        if art['title']:
            articles.append(art)

    return {
        'title': f'{label} Policy Brief — {datetime.now(timezone.utc).strftime("%B %Y")}',
        'policy_topic': label,
        'summary': ' '.join(summary_parts),
        'related_data': RELATED_DATA_MAP.get(topic, ''),
        'sources': sources,
        'articles': articles,
        'alert_count': len(alerts),
        'regions': regions,
        'generated': utc_now(),
    }


def build_tool_watch_brief(alerts: list[dict]) -> dict:
    """Generate the recurring affordable-housing tool-evaluation brief."""
    recent = sorted(alerts, key=lambda a: a.get('date') or '', reverse=True)
    vendors = sorted({a.get('vendor') for a in recent if a.get('vendor')})
    tools = [a.get('tool_name') or a.get('title') for a in recent if a.get('tool_name') or a.get('title')]
    categories = sorted({str(a.get('category') or '').replace('_', ' ') for a in recent if a.get('category')})
    articles = []
    for a in recent:
        title = a.get('title') or a.get('tool_name') or ''
        if not title:
            continue
        art = {
            'title': title,
            'source': a.get('source') or a.get('vendor') or '',
            'link': a.get('url') or a.get('link') or '',
            'date': (a.get('date') or '')[:10],
        }
        if art['link']:
            articles.append(art)

    return {
        'title': f'Affordable Housing Tool Evaluations — {datetime.now(timezone.utc).strftime("%B %Y")}',
        'policy_topic': 'Tool Evaluations',
        'is_tool_evaluation': True,
        'summary': (
            f'The current tool watch tracks {len(recent)} affordable-housing analysis tool(s) '
            f'across {", ".join(vendors) if vendors else "verified public and vendor sources"}. '
            'Use these entries as evaluation prompts for COHO feature parity, source transparency, '
            'and underwriting workflow fit; they are not policy updates or endorsements.'
        ),
        'implications': (
            f'Current comparison areas include {", ".join(categories[:5]) if categories else "rent limits, income limits, and QCT/DDA screening"}. '
            f'Priority tools to re-check this cycle: {", ".join(tools[:4])}. '
            'Before changing COHO behavior, verify each cited source directly and document any bot-blocked vendor pages.'
        ),
        'related_data': RELATED_DATA_MAP.get('tool_watch', ''),
        'sources': vendors[:5],
        'articles': articles,
        'alert_count': len(recent),
        'regions': ['National tool evaluation'],
        'generated': utc_now(),
    }


# ── News stories: one record per headline ─────────────────────────────────
#
# Housing News (policy-briefs.html) lists headlines, not topic briefs. Each
# alert becomes one story; the same headline from several outlets becomes one
# story with the other outlets under `also`. Tags are decided here, once, so the
# page does not carry its own copy of the rules.
#
# Places come from data/hna/geo-config.json (all 546 geographies) and regions
# from the county map in scripts/hna/build_ranking_index.py, so a headline about
# Sterling is tagged with the same place and region the rest of the site uses.

GEO_CONFIG_FILE = REPO_ROOT / 'data' / 'hna' / 'geo-config.json'
RANKING_BUILDER = REPO_ROOT / 'scripts' / 'hna' / 'build_ranking_index.py'

OTHER_STATE_RE = re.compile(
    r'\b(ohio|minnesota|virginia|illinois|texas|florida|california|new york|massachusetts|'
    r'pennsylvania|michigan|north carolina|south carolina|georgia\b|tennessee|missouri|wisconsin|'
    r'indiana|maryland|washington state|oregon|nevada|arizona|utah|new mexico|kansas|nebraska|iowa|'
    r'oklahoma|arkansas|louisiana|kentucky|alabama|mississippi|west virginia|connecticut|new jersey|'
    r'maine|vermont|new hampshire|rhode island|delaware|north dakota|south dakota|montana|wyoming|'
    r'idaho|hawaii|alaska|richmond, va|atlanta|chicago|houston|los angeles|san diego|pasadena|st\.? louis|'
    r'seattle|portland|burbank|felton|tulsa|indianapolis|trumann|newport|reese apartments|'
    r'streets\.mn|richland source|citybiz|ohfa|wheda|cinnaire|streetsblog|az ?family)\b', re.I)
COLORADO_RE = re.compile(
    r'\b(colorado|colo\.|chfa|dola|cdola|gov\.colorado|cdle|front range|western slope|'
    r'san luis valley|eastern plains|prop(?:osition)?\s*123)\b', re.I)
FEDERAL_RE = re.compile(
    r'\b(federal|u\.s\. congress|congressional|u\.s\. senate|house bill|hud\b|fhfa|fha\b|\birs\b|'
    r'treasury|ahcia|nlihc|nahb|nmhc|nar\b|white house|supreme court|gao\b|cbo\b)\b', re.I)

PROGRAMS: list[tuple[str, re.Pattern]] = [
    ('LIHTC', re.compile(r'\bLIHTC\b|low.income housing tax credit|\btax credits?\b|\bMIHTC\b|\bQAP\b', re.I)),
    ('CHFA', re.compile(r'\bCHFA\b|Colorado Housing and Finance Authority', re.I)),
    ('Prop 123', re.compile(r'\bProp(?:osition)?\s*123\b', re.I)),
    ('Division of Housing', re.compile(r'\bC?DOH\b|Division of Housing|\bDOLA\b|Department of Local Affairs', re.I)),
    ('HUD', re.compile(r'\bHUD\b|Department of Housing and Urban Development', re.I)),
    ('Section 8', re.compile(r'\bSection 8\b|Housing Choice Voucher', re.I)),
]

# Colorado place names that are also everyday words or common elsewhere. They
# are tagged when written as "<name>, Colo…" / "<name>, CO", or when the
# headline already has Colorado context (see find_places); on their own they
# are more often something else ("Golden rule", "Center for…"). Aurora and
# Lakewood are deliberately NOT here: they are among Colorado's largest cities
# and the page has always counted them; "Aurora, Illinois" is still caught by
# OTHER_STATE_RE first.
AMBIGUOUS_PLACE_NAMES = {
    'Alpine', 'Avon', 'Bennett', 'Bonanza', 'Boone', 'Brandon', 'Brush', 'Cathedral',
    'Catherine', 'Center', 'Cope', 'Crawford', 'Crook', 'Crowley', 'Delta', 'Derby', 'Divide', 'Empire',
    'Elizabeth', 'Englewood', 'Erie', 'Evans', 'Evergreen', 'Fairmount', 'Federal Heights', 'Florence',
    'Fountain', 'Frederick', 'Garden City', 'Genoa', 'Glendale', 'Golden', 'Granada', 'Grover',
    'Hasty', 'Hayden', 'Holly', 'Howard', 'Hudson', 'Hugo', 'Joes', 'Kim', 'Kirk', 'Lakeside',
    'Lewis', 'Lincoln Park', 'Lynn', 'Marble', 'Marvel', 'Meridian', 'Midland',
    'Monument', 'Mountain View', 'Norwood', 'Orchard', 'Otis', 'Ovid', 'Paoli', 'Parker', 'Peoria',
    'Pierce', 'Portland', 'Romeo', 'Sheridan', 'Somerset', 'Springfield', 'Sunshine', 'Superior',
    'Vernon', 'Victor', 'Ward', 'Weston', 'Westminster', 'Windsor', 'Wellington', 'Williamsburg',
    'Lafayette', 'Louisville', 'Brighton', 'Eaton', 'Kiowa', 'Laporte', 'Redlands', 'Derby',
    'Eagle', 'Garfield', 'Elbert', 'Pitkin', 'Moffat', 'Montezuma', 'Conejos', 'Arapahoe',
    'Kit Carson', 'Stonegate', 'Security-Widefield', 'Dinosaur', 'Silt', 'Loma', 'Rye',
    'Yuma',
}
# Counties whose name is unique to Colorado, so "<name> County" alone places a
# story in Colorado. Every other Colorado county name also names a county in
# another state (El Paso TX, Summit OH/UT, Otero NM, Adams, Douglas, …) and
# needs Colorado context.
DISTINCT_COUNTY_NAMES = {
    'Larimer', 'Arapahoe', 'Pitkin', 'Routt', 'La Plata', 'Archuleta', 'Alamosa', 'Saguache',
    'Huerfano', 'Rio Blanco', 'Gilpin', 'Chaffee', 'Ouray', 'Broomfield', 'Costilla', 'Conejos',
    'Montezuma', 'Las Animas', 'Weld', 'Moffat', 'Prowers', 'Kit Carson', 'Hinsdale',
    'Eagle', 'Mesa', 'Gunnison',
}


def _base_place_name(label: str) -> str:
    name = re.sub(r'\s*\((city|town|CDP|city and county|consolidated city)\)\s*$', '', label, flags=re.I)
    return name.strip()


def load_geographies(geo_config: dict | None = None, county_region: dict | None = None) -> dict:
    """Name → geography lookup for place tagging.

    Returns {'places': {name: geo}, 'counties': {name: geo}} where geo is
    {geoid, name, type, county, region}. A place name shared by two
    geographies is dropped: a headline cannot tell them apart.
    """
    if geo_config is None:
        geo_config = load_json_safe(GEO_CONFIG_FILE) or {}
    if county_region is None:
        county_region = _county_region()
    counties: dict[str, dict] = {}
    for c in geo_config.get('counties') or []:
        name = re.sub(r'\s+County$', '', c.get('label', '')).strip()
        if name:
            counties[name] = {'geoid': c['geoid'], 'name': c['label'], 'type': 'county',
                              'county': c['geoid'], 'region': county_region.get(c['geoid'])}
    places: dict[str, dict] = {}
    dupes: set[str] = set()
    for kind in ('places', 'cdps'):
        for p in geo_config.get(kind) or []:
            name = _base_place_name(p.get('label', ''))
            if not name or '(' in name:
                continue
            if name in places:
                dupes.add(name)
                continue
            county = p.get('containingCounty') or ''
            places[name] = {'geoid': p['geoid'], 'name': name, 'type': 'place' if kind == 'places' else 'cdp',
                            'county': county, 'region': county_region.get(county)}
    for name in dupes:
        places.pop(name, None)
    return {'places': places, 'counties': counties}


def _county_region() -> dict:
    """County FIPS → region, read from the ranking-index builder (one source)."""
    import importlib.util
    spec = importlib.util.spec_from_file_location('build_ranking_index', RANKING_BUILDER)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return dict(mod.COUNTY_REGION)


_PLACE_PATTERN_CACHE: dict[int, re.Pattern] = {}


def _place_pattern(geos: dict) -> re.Pattern:
    key = id(geos)
    if key not in _PLACE_PATTERN_CACHE:
        names = [re.escape(n) + r'\s+County' for n in geos['counties']] + [re.escape(n) for n in geos['places']]
        names.sort(key=len, reverse=True)
        # Case-sensitive on purpose: "Golden" the town, not "golden" the adjective.
        _PLACE_PATTERN_CACHE[key] = re.compile(r'(?<![\w-])(' + '|'.join(names) + r')(?![\w-])')
    return _PLACE_PATTERN_CACHE[key]


# Words that turn a place name into the name of something else.
NAME_CONTINUATION_RE = re.compile(
    r'\s+(Commons|Apartments|Apts|Village|Villas|Place|Street|St\b|Road|Rd\b|Avenue|Ave\b|'
    r'Boulevard|Blvd|Drive|Heights|Plaza|Square|Center|Centre|Court|Lofts|Flats|Station|Crossing|'
    r'Gardens|Pointe?|Terrace|Ridge|Group|Foundation|Capital|Partners|Companies|Company|LLC|Inc|'
    r'Corp|Rule|Opportunity|Age)\b')


def find_places(title: str, geos: dict, source: str = '',
                trusted_outlet: bool = True) -> tuple[list[dict], bool]:
    """Colorado geographies named in a headline.

    Returns (geographies, distinct) where distinct is True when at least one
    of them could only be in Colorado, so the headline is Colorado news even
    without the word "Colorado". An outlet the register has not checked gets
    no Colorado context from its name (see story_scope).
    """
    found: list[dict] = []
    distinct = False
    colorado_context = bool(COLORADO_RE.search(title) or
                            (trusted_outlet and COLORADO_SOURCE_RE.search(source or '')))
    for m in _place_pattern(geos).finditer(title):
        text = m.group(1)
        after = title[m.end():m.end() + 12]
        tagged_colorado = bool(re.match(r',\s*(Colo\b|Colorado\b|CO\b)', after))
        if text.endswith('County'):
            name = re.sub(r'\s+County$', '', text)
            geo = geos['counties'].get(name)
            if not geo:
                continue
            if name in DISTINCT_COUNTY_NAMES or tagged_colorado:
                distinct = True
            elif not colorado_context:
                continue
        else:
            geo = geos['places'].get(text)
            if not geo:
                continue
            if text in AMBIGUOUS_PLACE_NAMES and not tagged_colorado:
                # With Colorado context, take it, unless the next word makes
                # it part of a property or company name ("Crawford Commons").
                if not colorado_context or NAME_CONTINUATION_RE.match(title[m.end():]):
                    continue
            else:
                distinct = True
        if all(g['geoid'] != geo['geoid'] for g in found):
            found.append(geo)
    return found, distinct


def split_title(raw_title: str, source: str) -> tuple[str, str]:
    """Google News titles end in " - Publisher"; return (headline, publisher)."""
    t = (raw_title or '').strip()
    src = (source or '').strip()
    if src:
        for sep in (' - ', ' – ', ' — '):
            suffix = sep + src
            if len(t) > len(suffix) and t.endswith(suffix):
                return t[:-len(suffix)].strip(), src
    m = re.match(r'^(.+?)\s+[-–—]\s+([^-–—]{2,80})$', t)
    if m:
        return m.group(1).strip(), m.group(2).strip()
    return t, src


def norm_title(t: str) -> str:
    t = re.sub(r'[‐-―-]', ' ', (t or '').lower())
    t = re.sub(r'[^a-z0-9 ]', '', t)
    return re.sub(r'\s+', ' ', t).strip()


# "E. Colorado Blvd." is a street in Pasadena, not the state: on 2026-10-18
# Housing News led its Statewide list with two Pasadena stories ("Hearing on Up
# to $42 Million in Bonds for East Colorado Housing Project", Pasadena Now;
# "1976 E. Colorado Blvd.", Urbanize LA). A street or directional use of the
# word does not make a headline Colorado news.
COLORADO_STREET_RE = re.compile(
    r'\b(?:E|W|N|S|East|West|North|South)\.?\s+Colorado(?:\s+(?:Blvd|Boulevard|Ave|Avenue|St|Street|Road|Rd)\b\.?)?'
    r'|\bColorado\s+(?:Blvd|Boulevard|Ave|Avenue|Street)\b\.?')

# Housing News is housing news. The searches return the rest of a paper too:
# on 2026-10-18 the page listed a murder bail ruling, "This Denver house
# inspired a famous horror film" and a congressional fundraising record. A
# headline is left out only when it says nothing about housing AND names
# something plainly off topic (crime, a campaign, traffic, a film). A headline
# that is merely indirect stays: "Hope is at the core of organization's
# purpose" is about 240 affordable homes, and the Mile High Line is a 20,000
# home plan, though neither headline says so (Codex review of #2372). Bare
# "house" is not a housing word: it is also the state House and the U.S. House.
HOUSING_TITLE_RE = re.compile(
    r'\b(housing|houses|homes?|to house|house (?:and|people|residents|workers|families)|homeless\w*|'
    r'home ?own\w*|home ?buy\w*|home-?build\w*|homebuild\w*|rent\w*|tenant\w*|landlord\w*|apartment\w*|evict\w*|mortgage\w*|'
    r'(?:re)?zon(?:e|es|ed|ing)|land|lots?|parcels?|develop\w*|units?|afford\w*|lihtc|tax credits?|chfa|'
    r'prop(?:osition)?\s*123|hud|section 8|vouchers?|real estate|condo\w*|townhom\w*|densit\w*|adus?|'
    r'accessory dwelling|permit\w*|construct\w*|builders?|buildings?|shelters?|propert(?:y|ies)|'
    r'subdivision\w*|annex\w*|infill|workforce|dwellings?|residential|neighborhoods?|displace\w*|'
    r'gentrif\w*|fha|fhfa|bonds?|tap fees?|water|sewer|infrastructure|grants?|mixed.income|multifamily|'
    r'growth|groundbreaking|community land trust)\b', re.I)
OFF_TOPIC_RE = re.compile(
    r'\b(murder\w*|homicide|bail|convict\w*|sentenced|arrest\w*|shooting|stabbing|citizenship|'
    r'fundrais\w*|house race|q&a|candidates? (?:for|running)|running for|'
    r'horror|film|movie|interstate|i-70|closes again|road closure|flooding|mud and debris|ash borer|'
    r'pest|fitness|rideshare|ice facility|wealthiest|photos of|'
    # paul, 2026-10-22: a snowy-winter forecast, the Big Bend border wall and
    # a healthcare grant all reached Housing News. Snowmass and Winter Park
    # are towns, not weather.
    r'snow(?!mass)\w*|winter(?!\s+(?:park|shelters?|housing|beds?))|weather|storms?|avalanche\w*|border wall|data cent(?:er|re)s?|'
    r'police|airports?|school enrollment|healthcare|hospitals?|judges?|race to succeed|governor\'?s race|'
    # A road crash is off topic; "Homebuilder Sentiment Crashes" keeps its housing word.
    r'crash\w*)\b', re.I)
# These words are in HOUSING_TITLE_RE because housing stories use them, but
# so does everything else: "border wall construction", "water bill", "fire at
# abandoned building". On their own they do not outweigh an off-topic word.
WEAK_HOUSING_RE = re.compile(
    r'(?:construct\w*|develop\w*|land|lots?|parcels?|permit\w*|buildings?|shelters?|propert(?:y|ies)|water|'
    r'sewer|infrastructure|grants?|growth|bonds?|neighborhoods?|workforce|groundbreaking|annex\w*|'
    # "Education Tax Credit", "Scholarship Tax Credit" (Governor's newsroom, 18 Dec 2026, audit CP-P002):
    # a tax credit is housing only beside a housing word ("Housing Tax Credit", "LIHTC", "CHFA").
    r'tax credits?)', re.I)
# A crime or fire story is not housing news because it happened at an
# apartment ("Man arrested on suspicion of setting fires near Pueblo
# apartments", paul 2026-10-22). Only a housing-policy word keeps one:
# "Marshall Fire survivors rebuild homes", "shooting at homeless shelter".
# "Police" is left to OFF_TOPIC_RE: "Former police station converted into
# 40 apartments" is a housing project (Codex review of #2459).
INCIDENT_RE = re.compile(
    r'\b(arrest\w*|suspect\w*|suspicion|shooting|stabbing|homicide|murder\w*|arson\w*|'
    r'fires?(?![\s-]+(?:codes?|safety|sprinklers?|alarms?|marshal))|firefighters?|blaze|vandal\w*|shelter-in-place|standoff)\b', re.I)
HOUSING_POLICY_RE = re.compile(
    r'\b(housing|afford\w*|rent(?:s|ers?|al|als)?|tenant\w*|landlord\w*|evict\w*|(?:re)?zon(?:e|es|ed|ing)|'
    r'homeless\w*|lihtc|tax credits?|rebuild\w*|recovery|displace\w*|mortgage\w*|chfa|hud|'
    r'home (?:prices|sales|values)|housing market|homebuild\w*|home-builders?)\b', re.I)


# National housing trends, from a short list of outlets and research
# sources only (paul, 2026-10-20: "only very strong researched national
# trends with very reputable sources"). He sent two WSJ stories the Colorado
# searches could not find: "The Immigration Crackdown Is Making It Much Harder
# to Build Houses" and "A New Type of Mortgage Is Reviving Long Abandoned
# Neighborhoods". Matched against the publisher name Google News gives.
NATIONAL_SOURCE_RE = re.compile(
    r'^(?:WSJ|The Wall Street Journal|Wall Street Journal|The New York Times|The Washington Post|'
    r'Bloomberg(?:\.com| CityLab)?|Reuters|AP News|Associated Press|Financial Times|The Economist|NPR|'
    r'Joint Center for Housing Studies|Harvard Joint Center for Housing Studies|Urban Institute|'
    r'Brookings|Terner Center(?: for Housing Innovation)?|Eye On Housing|NAHB|Freddie Mac|Fannie Mae|'
    r'National Low Income Housing Coalition|Pew Research Center|The Pew Charitable Trusts|'
    r'Federal Reserve(?: Bank of [A-Za-z. ]+)?|[A-Za-z. ]+ Federal Reserve Bank|Federal Reserve Board)$', re.I)
# A trend headline names the housing market itself: building, lending, prices,
# rents, supply. "It's a great time to buy a house — if you can stomach a 7%
# rate" is advice and "Inflation Accelerated in September" is not housing.
NATIONAL_TREND_RE = re.compile(
    r'\b(housing|home-?build\w*|homebuild\w*|builders?|build (?:houses|homes)|mortgage\w*|'
    # Bare "construction" also means a border wall or a data center.
    r'home (?:prices|sales|values)|(?:new|existing)[- ]homes?|building permits|'
    r'(?:home|housing|residential|apartment|multifamily)[- ]construction|construction (?:spending|starts|costs|workers)|'
    r'multifamily|rental market|apartment (?:supply|construction|market)|single-family)\b', re.I)
# Left out even from those outlets: opinion and commentary, first-person or
# advice pieces, and other countries' housing news. The searches are global,
# so the country list is long (Codex review of #2404: "Dutch home prices").
NATIONAL_SKIP_RE = re.compile(
    # "Neanderthals Used Wood for Tools, Housing — and Murder?" (NYT, 2026-11-03)
    # is a science story: prehistory and archaeology are not the housing market.
    # Only words with no market sense: "ancient zoning rules", "fossil-fuel
    # prices" and "an ice age for home sales" stay (Codex review of #2673).
    r'\b(?:neanderthals?|prehistor\w*|archaeolog\w*|dinosaurs?|stone age)\b|'
    r'\bborder wall\b|^(?:opinion|commentary|column|op-ed|editorial|letters?)\b|\b(?:photos?|around the world)\b|\b(?:i|i\'m|i’m|my|we|you|your)\b|'
    r'\b(?:china|chinese|beijing|shanghai|u\.?k\.?|britain|british|england|english|scotland|scottish|'
    r'wales|welsh|london|canada|canadian|toronto|vancouver|montreal|ontario|australia\w*|sydney|'
    r'melbourne|new zealand|ireland|irish|dublin|europe\w*|euro ?zone|eu|germany|german|berlin|france|'
    r'french|paris|spain|spanish|madrid|barcelona|portugal|portuguese|lisbon|italy|italian|netherlands|'
    r'dutch|amsterdam|belgi\w+|swiss|switzerland|austria\w*|sweden|swedish|norway|norwegian|denmark|'
    r'danish|finland|finnish|poland|polish|greece|greek|turkey|turkish|japan\w*|tokyo|india|indian|'
    r'pakistan\w*|bangladesh\w*|mexico|mexican|brazil\w*|argentin\w+|chile\w*|colombia\w*|peru\w*|'
    r'hong kong|taiwan\w*|singapore\w*|malaysia\w*|indonesia\w*|philippine\w*|thai\w*|vietnam\w*|'
    r'korea\w*|seoul|dubai|uae|emirati|saudi\w*|qatar\w*|egypt\w*|israel\w*|lebanon|lebanese|'
    r'hezbollah|gaza|iran\w*|iraq\w*|syria\w*|ukrain\w*|russia\w*|moscow|africa\w*|nigeria\w*|'
    r'kenya\w*|ghana\w*|venezuel\w*|caracas|cuba\w*|havana|haiti\w*|dominican|jamaica\w*|guatemal\w*|'
    r'hondura\w*|salvador\w*|nicaragua\w*|panama(?!\s+city\b.*\bfl(?:orida|a\.?)\b)\w*|costa rica\w*|ecuador\w*|bolivia\w*|uruguay\w*|'
    r'paraguay\w*|latin america\w*|caribbean|asia\w*|middle east\w*|morocc\w*|ethiopia\w*|afghan\w*|'
    r'sri lanka\w*|nepal\w*|myanmar|cambodia\w*|mongolia\w*|iceland\w*|hungar\w*|czech\w*|romania\w*|'
    r'bulgaria\w*|serbia\w*|croatia\w*)\b'
    # "Cuban Americans", "Asian-American buyers": a U.S. community, not a place abroad.
    # Panama City counts as Florida only when the headline says so.
    r'(?![\s-]+americans?\b)', re.I)


def is_national_trend(title: str, source: str) -> bool:
    """A national housing-trend story from one of the listed outlets."""
    title = title or ''
    if not NATIONAL_SOURCE_RE.match((source or '').strip()):
        return False
    # A site's own home page ("Joint Center for Housing Studies - Joint Center
    # for Housing Studies") comes back from the research search.
    if norm_title(title) and norm_title(title) in norm_title(source):
        return False
    return bool(NATIONAL_TREND_RE.search(title)) and not NATIONAL_SKIP_RE.search(title)


def says_housing(title: str) -> bool:
    """The headline itself names housing (a strong HOUSING_TITLE_RE match): the bar for the Today box's top stories."""
    return any(not WEAK_HOUSING_RE.fullmatch(m.group(0)) for m in HOUSING_TITLE_RE.finditer(title or ''))


def is_housing_headline(title: str, source: str = '') -> bool:
    title = title or ''
    if INCIDENT_RE.search(title) and not HOUSING_POLICY_RE.search(title):
        return False
    # A listed national outlet's story has already passed the stricter
    # NATIONAL_TREND_RE test ("US building permits crash to 10-year low").
    if NATIONAL_SOURCE_RE.match((source or '').strip()) and is_national_trend(title, source):
        return True
    strong = any(not WEAK_HOUSING_RE.fullmatch(m.group(0)) for m in HOUSING_TITLE_RE.finditer(title))
    # The indirect-headline allowance below is for local outlets, whose
    # housing searches return a nonprofit or a city plan by name ("Hope is at
    # the core of organization's purpose"). A listed national outlet covers
    # everything, so its story must say housing outright: "Foie Gras Is at
    # Risk of Disappearing From Menus in DC and Denver" (Bloomberg, 2026-11-03)
    # led Housing News on a place name alone.
    if NATIONAL_SOURCE_RE.match((source or '').strip()):
        return strong
    return strong or not OFF_TOPIC_RE.search(title)


def story_scope(title: str, source: str, distinct_place: bool, trusted_outlet: bool = True) -> str | None:
    """'colorado', 'federal', 'national' (a trend story from a listed outlet), or None."""
    title = COLORADO_STREET_RE.sub(' ', title or '')
    # An unchecked outlet's name says nothing about where a story is: "Colorado
    # Mystery Outlet" is not Colorado context (Codex review of #2607).
    hay = f'{title} {source}' if trusted_outlet else title
    # A headline that says Colorado outright is Colorado news even when it names
    # another state ("Colorado lawmakers borrow Oregon zoning reforms"). Only the
    # headline counts here: a bare town name ("Aurora, Illinois") or a Colorado
    # outlet carrying another state's story still falls to OTHER_STATE_RE.
    if COLORADO_RE.search(title):
        return 'colorado'
    # A national outlet's own name is not a place: "The New York Times" would
    # otherwise read as New York news (Codex review of #2404).
    if NATIONAL_SOURCE_RE.match((source or '').strip()):
        hay = title
    if OTHER_STATE_RE.search(hay):
        return None
    if distinct_place or COLORADO_RE.search(hay):
        return 'colorado'
    # A Colorado outlet ("Sterling Journal-Advocate", "The Durango Herald").
    # Only a checked one: an imposter site picks a name like "Denver City
    # Wire" so that it reads as local (outlet register, 2026-10-31). An
    # unchecked outlet's story counts as Colorado news only when the headline
    # itself names Colorado or a Colorado place.
    if trusted_outlet and COLORADO_SOURCE_RE.search(source or ''):
        return 'colorado'
    # The national outlets publish everything; only their housing-trend
    # stories count, as federal news when they name a federal body.
    if NATIONAL_SOURCE_RE.match((source or '').strip()):
        if not is_national_trend(title, source):
            return None
        return 'federal' if FEDERAL_RE.search(title) else 'national'
    if FEDERAL_RE.search(hay):
        return 'federal'
    return None


# Colorado outlets. A story from one of these is Colorado context: it counts
# as Colorado news, and an everyday-word place name in it ("Golden's condos",
# "Parker") is taken as the Colorado place.
COLORADO_SOURCE_RE = re.compile(
    r'\b(Denver|Aurora|Boulder|Pueblo|Greeley|Longmont|Loveland|Durango|Aspen|Vail|Summit Daily|'
    r'Steamboat|Telluride|Sterling|Grand Junction|Glenwood|Fort Collins|Colorado Springs|'
    r'Craig|Cortez|Montrose|Alamosa|Canon City|Cañon City|Trinidad|Estes Park|Denverite|'
    r'Coloradoan|Westword|BusinessDen|Post Independent|Sky-Hi|9news|KOAA|KRDO|KKTV|KDVR|KUSA|'
    r'Denver7|KJCT|KREX|KUNC|Rocky Mountain PBS|CPR News|Golden Transcript|Parker Chronicle|'
    r'Castle Rock News-Press|Littleton Independent|Englewood Herald|Lone Tree Voice|'
    r'Highlands Ranch Herald|Arvada Press|Lakewood Sentinel|Canyon Courier|Elbert County News|'
    r'North Forty News|Daily Sentinel|Chieftain|Reporter-Herald|Times-Call|Daily Camera|'
    r'Crested Butte News|Mountain Mail|WesternSlopeNow|Yellow Scene|Larimer County|'
    r'Douglas County|Jefferson County|Adams County|El Paso County|Weld County)\b')


# Property listings, not news. The per-jurisdiction searches added on
# 2026-10-14 (scripts/news/brief_news_feeds.py) return them for small towns:
# "124 Deer Trail Ave, Carbondale, CO 81623 - Realtor.com".
LISTING_SOURCE_RE = re.compile(
    r'^(Realtor\.com|Zillow|Redfin|Trulia|Homes\.com|Apartments\.com|Rent\.com|LoopNet|Crexi|'
    r'RE/MAX|Coldwell Banker|Compass|Movoto|Rocket Homes|ApartmentFinder|Apartment Guide)\b', re.I)
LISTING_TITLE_RE = re.compile(r'^\d+\s+\S.*,\s*CO\s+8\d{4}\b')


_REGISTER = None


def outlet_register_now():
    """data/alerts/outlet-register.json plus the review issue's decisions, read once."""
    global _REGISTER
    if _REGISTER is None:
        _REGISTER = outlet_register.load_register()
    return _REGISTER


def alert_outlet(a: dict) -> dict:
    """{'status': checked|weak|blocked|unverified, 'label', 'tier'} for an alert's publisher."""
    _, source = split_title(a.get('title', ''), a.get('source', ''))
    return outlet_register_now().lookup(source, a.get('source_domain', ''))


def alert_scope(a: dict, geos: dict) -> tuple[str | None, str, str, list[dict]]:
    """(scope, headline, publisher, places) for one alert; scope None means out of scope.

    The briefs and the stories use this one rule, so a brief never summarises a
    headline the Housing News page left out as another state's news.
    """
    title, source = split_title(a.get('title', ''), a.get('source', ''))
    if not title:
        return None, title, source, []
    outlet = alert_outlet(a)
    if outlet['status'] == 'blocked':
        return None, title, source, []
    trusted = outlet['status'] == 'checked'
    places, distinct = find_places(title, geos, source, trusted)
    scope = story_scope(title, source, distinct, trusted)
    if LISTING_SOURCE_RE.search(source or '') or LISTING_TITLE_RE.search(title):
        scope = None
    if not is_housing_headline(title, source):
        scope = None
    return scope, title, source, places


def in_scope_alerts(alerts: list[dict], geos: dict) -> list[dict]:
    """The alerts a brief may summarise: tool-watch items plus every in-scope headline."""
    # National trend stories are shown on the page but not summarised: the
    # briefs are about Colorado and federal policy.
    return [a for a in alerts
            if a.get('topic') == 'tool_watch' or alert_scope(a, geos)[0] not in (None, 'national')]


# The national outlets all report the same release on the same day ("U.S.
# Housing Starts Dropped Again in September", WSJ; "US Housing Starts Fall to
# Four-Month Low", Bloomberg; "US single-family housing starts ... tumble",
# Reuters). Same-day headlines that share a two-word phrase, or headlines
# within three days that share two, are one story; the others are listed
# under it as "Also".
NATIONAL_STOPWORDS = {'us', 'u', 's', 'the', 'a', 'an', 'in', 'of', 'to', 'as', 'for', 'and', 'on', 'at',
                      'is', 'are', 'its', 'it', 'by', 'with', 'from', 'new', 'again', 'more', 'than',
                      'america', "america's", 'americans', "americans'", "nation's", 'national'}
# Phrases every housing story uses; sharing one says nothing about being the
# same story ("US housing market slows" and "US housing market inventory
# improves", Codex review of #2404).
NATIONAL_GENERIC_PHRASES = {('housing', 'market'), ('mortgage', 'rates'), ('home', 'prices'),
                            ('housing', 'crisis'), ('housing', 'shortage'), ('affordable', 'housing'),
                            ('housing', 'costs'), ('home', 'buyers'), ('rent', 'prices')}


def _phrases(title: str) -> set[tuple[str, str]]:
    t = re.sub(r'\bhome[\s-]+builders?\b', 'homebuilder', (title or '').lower())
    words = [w for w in re.findall(r"[a-z0-9']+", t.replace('’', "'")) if w not in NATIONAL_STOPWORDS]
    return set(zip(words, words[1:])) - NATIONAL_GENERIC_PHRASES


def _words(title: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9']+", (title or '').lower().replace('’', "'"))
            if w not in NATIONAL_STOPWORDS}


# Words a rewrite swaps without changing the story.
REWRITE_FILLER = {'edge', 'edges', 'amid', 'after', 'as', 'while', 'further', 'slightly', 'sharply', 'again'}
# Only market movement is interchangeable wording; "approves" and "extends"
# are different actions (Codex review of #2459).
MOVE_RE = re.compile(r'(?:ris(?:e|es|ing)|rose|fall\w*|fell|lower\w*|higher|drop\w*|slid\w*|slip\w*|'
                     r'climb\w*|jump\w*|gain\w*|declin\w*|sink\w*|sank)', re.I)


def _same_subject(a: str, b: str) -> bool:
    """Same words once the verbs of movement and filler are set aside.

    "Treasury Yields Fall on String of Weak Housing Data" and "Treasury
    Yields Edge Lower Amid String of Weak Housing Data" are one story; "HUD
    approves housing grants for veterans" and "... for seniors" are two
    (Codex review of #2459).
    """
    def core(t: str) -> set[str]:
        return {w for w in _words(t) if w not in REWRITE_FILLER and not MOVE_RE.fullmatch(w)}
    ca, cb = core(a), core(b)
    return bool(ca) and ca == cb


# "HUD raises mortgage insurance premiums" and "HUD cuts mortgage insurance
# premiums" share most words but report opposite actions (Codex review of
# #2459); "Yields Fall" and "Yields Edge Lower" move the same way.
UP_RE = re.compile(r'\b(rais\w*|ris(?:e|es|ing)|rose|increas\w*|expand\w*|boost\w*|lift\w*|gain\w*|'
                   r'higher|jump\w*|climb\w*|approv\w*|allow\w*|add\w*|resum\w*|extend\w*)\b', re.I)
DOWN_RE = re.compile(r'\b(cut\w*|fall\w*|fell|drop\w*|lower\w*|decreas\w*|trim\w*|slash\w*|reduc\w*|'
                     r'halt\w*|end(?:s|ed|ing)?|block\w*|reject\w*|remov\w*|slid\w*|declin\w*|pause\w*)\b', re.I)


def _opposite_moves(a: str, b: str) -> bool:
    up_a, up_b = bool(UP_RE.search(a)), bool(UP_RE.search(b))
    down_a, down_b = bool(DOWN_RE.search(a)), bool(DOWN_RE.search(b))
    return (up_a and down_b and not up_b) or (down_a and up_b and not down_b)


def same_national_story(s: dict, kept: list[dict]) -> dict | None:
    mine = _phrases(s['title'])
    try:
        day = date.fromisoformat(s['date'])
    except ValueError:
        return None
    for k in kept:
        if k['scope'] not in ('national', 'federal'):
            continue
        # Federal stories fold only into the same outlet's rewrite: "HUD cuts
        # housing voucher funding" and "HUD expands housing voucher
        # eligibility" are two actions (Codex review of #2459).
        federal = 'federal' in (k['scope'], s['scope'])
        if federal and k['source'] != s['source']:
            continue
        try:
            gap = abs((date.fromisoformat(k['date']) - day).days)
        except ValueError:
            continue
        shared = len(mine & _phrases(k['title']))
        # One phrase is enough on the same day ("housing starts"); across
        # days it takes two, so "build houses" alone does not fold the WSJ
        # immigration story into a Virginia subdivision story.
        # A federal rewrite keeps the same subject and the same direction.
        if federal and (gap or not _same_subject(s['title'], k['title'])
                        or _opposite_moves(s['title'], k['title'])):
            continue
        if (gap == 0 or shared >= 2) and gap <= 3 and shared:
            return k
    return None


def sourcing_fields(outlet: dict, domain: str = '') -> dict:
    """The story's outlet check, as the page reads it: `sourcing` is checked,
    weak or unverified; `sourcing_label` says why when it is not checked."""
    out = {'sourcing': outlet['status']}
    if outlet['status'] != 'checked':
        out['sourcing_label'] = outlet['label']
    d = outlet_register.norm_domain(domain)
    if d:
        out['source_domain'] = d
    return out


def build_stories(alerts: list[dict], geos: dict | None = None) -> tuple[list[dict], dict]:
    """Every in-scope alert as a story, newest first, same headlines merged.

    Returns (stories, counts) where counts explains what was left out.
    """
    if geos is None:
        geos = load_geographies()
    raw: list[dict] = []
    counts = {'alerts': 0, 'out_of_scope': 0, 'merged': 0, 'blocked': 0}
    for a in alerts:
        if a.get('topic') == 'tool_watch':
            continue
        counts['alerts'] += 1
        scope, title, source, places = alert_scope(a, geos)
        if not title:
            continue
        if scope is None:
            counts['out_of_scope'] += 1
            if alert_outlet(a)['status'] == 'blocked':
                counts['blocked'] += 1
            continue
        regions: list[str] = []
        for g in places:
            if g.get('region') and g['region'] not in regions:
                regions.append(g['region'])
        outlet = alert_outlet(a)
        raw.append({
            'title': title,
            'source': source or 'Unknown publisher',
            **sourcing_fields(outlet, a.get('source_domain', '')),
            'link': a.get('url') or a.get('link') or '',
            'date': (a.get('date') or '')[:10],
            'scope': scope,
            'programs': [name for name, rx in PROGRAMS if rx.search(title)],
            'places': [{'geoid': g['geoid'], 'name': g['name'], 'type': g['type']} for g in places],
            'regions': regions,
            'also': [],
        })
    # Newest first; on the same date a Colorado or federal copy of a headline
    # comes before a national outlet's, so the story keeps its Colorado scope
    # whatever order the feeds returned it in (Codex review of #2404).
    raw.sort(key=lambda s: (s['date'], s['scope'] != 'national'), reverse=True)
    by_key: dict[str, dict] = {}
    stories: list[dict] = []
    for s in raw:
        key = norm_title(s['title'])
        seen = by_key.get(key)
        # A reworded headline from the same outlet on the same day is one
        # story too: WSJ ran "Treasury Yields Fall on String of Weak Housing
        # Data" and "Treasury Yields Edge Lower Amid String of Weak Housing
        # Data" on 2026-10-20 (paul, 2026-10-22).
        if not seen and s['scope'] in ('national', 'federal'):
            seen = same_national_story(s, stories)
        if seen:
            counts['merged'] += 1
            if s['source'] != seen['source'] and all(x['source'] != s['source'] for x in seen['also']):
                seen['also'].append({'source': s['source'], 'link': s['link'], 'date': s['date']})
            continue
        by_key[key] = s
        stories.append(s)
    return stories, counts


def generate_llm_brief(topic: str, alerts: list[dict], api_key: str) -> dict | None:
    """Attempt to generate a richer brief using the OpenAI API."""
    label = TOPIC_LABELS.get(topic, topic.replace('_', ' ').title())
    recent = sorted(alerts, key=lambda a: a.get('date') or '', reverse=True)[:10]
    headlines = '\n'.join(
        f"- {a.get('date','')[:10]} | {a.get('source','')}: {a.get('title','')}"
        for a in recent if a.get('title')
    )

    prompt = textwrap.dedent(f"""
        You are a housing policy analyst. Based on the following recent news headlines about
        {label} in Colorado, write a concise policy brief with these fields:
        - title (one sentence)
        - summary (2-3 sentences)
        - implications (2-3 sentences, actionable)

        Recent headlines:
        {headlines}

        Respond in JSON with keys: title, summary, implications
    """).strip()

    payload = json.dumps({
        'model': 'gpt-4o-mini',
        'messages': [{'role': 'user', 'content': prompt}],
        'max_tokens': 400,
        'temperature': 0.3,
    }).encode()

    req = urllib.request.Request(
        'https://api.openai.com/v1/chat/completions',
        data=payload,
        headers={
            'Authorization': f'Bearer {api_key}',
            'Content-Type': 'application/json',
        },
        method='POST',
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            result = json.loads(resp.read())
        content = result['choices'][0]['message']['content']
        # Parse JSON from LLM response — strip markdown code fences if present.
        # GPT models often wrap output in ```json ... ``` blocks.
        stripped = content.strip()
        lines = stripped.splitlines()
        if lines and lines[0].rstrip() in ('```', '```json'):
            # Remove opening fence line; remove trailing closing fence line if present
            inner = lines[1:]
            if inner and inner[-1].strip() == '```':
                inner = inner[:-1]
            stripped = '\n'.join(inner).strip()
        llm_data = json.loads(stripped)
        sources = list({a.get('source', '') for a in recent if a.get('source')})[:5]
        regions = list({a.get('region', 'Colorado') for a in recent if a.get('region')})
        articles = []
        for a in sorted(alerts, key=lambda x: x.get('date') or '', reverse=True):
            art = {'title': a.get('title', ''), 'source': a.get('source', '')}
            if a.get('url') or a.get('link'):
                art['link'] = a.get('url') or a['link']
            if a.get('date'):
                art['date'] = a['date'][:10]
            if art['title']:
                articles.append(art)
        return {
            'title': llm_data.get('title', ''),
            'policy_topic': label,
            'summary': llm_data.get('summary', ''),
            'implications': llm_data.get('implications', ''),
            'related_data': RELATED_DATA_MAP.get(topic, ''),
            'sources': sources,
            'articles': articles,
            'alert_count': len(alerts),
            'regions': regions,
            'generated': utc_now(),
        }
    except Exception as exc:
        print(f'  ⚠ LLM brief generation failed for {topic}: {exc}', file=sys.stderr)
        return None


def stories_meta(counts: dict) -> dict:
    return {
        'generated': utc_now(),
        'source_alerts': counts['alerts'],
        'out_of_scope': counts['out_of_scope'],
        'merged_duplicates': counts['merged'],
        'blocked_outlets': counts.get('blocked', 0),
        'method': (
            'One story per headline, newest first. Other-state news is left out. Places are '
            'matched against the 546 geographies in data/hna/geo-config.json; regions follow '
            'the county map in scripts/hna/build_ranking_index.py. Each publisher is looked up '
            'in data/alerts/outlet-register.json: checked outlets carry no tag, others are '
            'tagged "Unverified outlet" or "Weak sourcing", and documented imposter sites are left out.'
        ),
    }


OWNER_NEWS_FILE = REPO_ROOT / 'data' / 'alerts' / 'owner-news.json'


def _link_key(url: str) -> str:
    # Same rule as owner_news_picks.norm_url: tracking tags off, the rest kept.
    p = urllib.parse.urlsplit((url or '').strip())
    host = p.netloc.lower().removeprefix('www.')
    query = urllib.parse.urlencode(sorted(
        (k, v) for k, v in urllib.parse.parse_qsl(p.query)
        if not re.match(r'^(utm_\w+|fbclid|gclid|mc_cid|mc_eid|cmpid|ref|src|smid|mod|ocid|cid)$', k, re.I)))
    return (f'{host}{p.path.rstrip("/")}'.lower() + (f'?{query}' if query else '')) if host else ''


def with_owner_picks(stories: list[dict], geos: dict, path: str | None = None) -> list[dict]:
    """Add the owner's published picks (scripts/news/owner_news_picks.py) to the stories.

    A pick is a story the owner chose himself, so the scope and topic filters
    do not drop it: it is Colorado or federal news when the usual rule says
    so, and national otherwise. A pick already on the page is marked, not
    added twice.
    """
    data = load_json_safe(path or OWNER_NEWS_FILE)
    items = data.get('items', []) if isinstance(data, dict) else []
    by_key = {norm_title(s['title']): s for s in stories}
    # The same article can carry a different headline in the feed and on its
    # own page, so its address is a key too.
    by_link = {_link_key(s.get('link', '')): s for s in stories if s.get('link')}
    for s in stories:
        for a in s.get('also', []):
            if a.get('link'):
                by_link.setdefault(_link_key(a['link']), s)
    out = list(stories)
    for it in items:
        if it.get('status') != 'published' or not it.get('title'):
            continue
        key = norm_title(it['title'])
        lk = _link_key(it.get('link', ''))
        same = by_key.get(key) or (by_link.get(lk) if lk else None)
        if same:
            same['picked'] = True
            continue
        outlet = outlet_register_now().lookup(it.get('source', ''), it.get('link', '') and urllib.parse.urlsplit(it['link']).netloc)
        if outlet['status'] == 'blocked':
            continue
        trusted = outlet['status'] == 'checked'
        places, distinct = find_places(it['title'], geos, it.get('source', ''), trusted)
        regions: list[str] = []
        for g in places:
            if g.get('region') and g['region'] not in regions:
                regions.append(g['region'])
        story = {
            'title': it['title'],
            'source': it.get('source') or 'Unknown publisher',
            **sourcing_fields(outlet, urllib.parse.urlsplit(it.get('link') or '').netloc),
            'link': it.get('link') or '',
            'date': (it.get('date') or '')[:10],
            'scope': story_scope(it['title'], it.get('source', ''), distinct, trusted) or 'national',
            'programs': [name for name, rx in PROGRAMS if rx.search(it['title'])],
            'places': [{'geoid': g['geoid'], 'name': g['name'], 'type': g['type']} for g in places],
            'regions': regions,
            'also': [],
            'picked': True,
        }
        by_key[key] = story
        if story['link']:
            by_link[_link_key(story['link'])] = story
        out.append(story)
    out.sort(key=lambda s: s['date'], reverse=True)
    return out


AGENCY_DAYS = 7  # agency releases stay in the story list for a week


def with_agency_releases(stories: list[dict], geos: dict, prior: dict | None) -> tuple[list[dict], dict, dict]:
    """Add the agencies' own releases to the stories, and write the day's summary.

    paul, 2026-11-17: the news missed CHFA's 2026 Round Two awards, which no
    outlet the searches read had covered. scripts/news/agency_releases.py reads
    CHFA, DOLA, OEDIT and the Governor's newsroom directly. Its state (which
    links were seen, and when) is kept in the `agency` block of the output, so
    the daily workflow needs no change. NEWS_AGENCY_OFFLINE=1 skips the reads
    and keeps the last block (tests, local runs without network).
    """
    today = datetime.now(timezone.utc).astimezone(agency_releases.DENVER).date()
    if os.environ.get('NEWS_AGENCY_OFFLINE') == '1':
        block = prior or {'items': [], 'sources': [], 'sources_read': [], 'first_seen': {}}
    else:
        block = agency_releases.collect(prior, today.isoformat())
    by_key = {norm_title(s['title']) for s in stories}
    by_link = {_link_key(s.get('link', '')) for s in stories if s.get('link')}
    # a release an outlet story already carries as other coverage is that story
    by_link |= {_link_key(a['link']) for s in stories for a in s.get('also') or [] if a.get('link')}
    out = list(stories)
    added: dict[str, dict] = {}
    since = date.fromordinal(today.toordinal() - AGENCY_DAYS).isoformat()
    for st in agency_releases.agency_stories(block, since):
        key = norm_title(st['title'])
        if key in by_key or _link_key(st['link']) in by_link:
            continue
        # Two newsrooms can post one release under one headline: on 2026-12-15 DOLA and the
        # Governor's Office both ran the ADU grants release. The first is the story; the
        # other is its other coverage, as build_stories() does for outlets.
        if key in added:
            first = added[key]
            if st['source'] != first['source'] and all(x['source'] != st['source'] for x in first['also']):
                first['also'].append({'source': st['source'], 'link': st['link'], 'date': st['date']})
            by_link.add(_link_key(st['link']))
            continue
        if not says_housing(st['title']):  # the same headline rule as the Today box (audit CP-P002)
            continue
        places, _ = find_places(st['title'], geos, st['source'], True)
        st['places'] = [{'geoid': g['geoid'], 'name': g['name'], 'type': g['type']} for g in places]
        st['regions'] = list(dict.fromkeys(g['region'] for g in places if g.get('region')))
        st['programs'] = [name for name, rx in PROGRAMS if rx.search(st['title'])]
        st.setdefault('also', [])
        added[key] = st
        out.append(st)
    out.sort(key=lambda s: s['date'], reverse=True)
    for it in block.get('items', []):  # the first run (17 Nov) wrote summaries onto these records
        it.pop('summary', None)
        it.pop('ai', None)
    summary = agency_releases.summarize_today(out, block, about=says_housing)
    # Each story's own summary (scripts/news/story_summaries.py), cached in the block, and a
    # labelled AI line from it (paul, 2026-11-17: "AI-written, labelled"). paul, 2026-11-18: every
    # recent story in the list gets one, "so people would know what is in the link".
    cache = dict((prior or {}).get('summaries') or {})
    fetcher = _offline if os.environ.get('NEWS_AGENCY_OFFLINE') == '1' else story_summaries.fetch
    api_key = os.environ.get('OPENAI_API_KEY', '').strip()
    story_since = date.fromordinal(today.toordinal() - story_summaries.STORY_DAYS).isoformat()
    kept = story_summaries.with_story_summaries(out, cache, api_key, today.isoformat(), story_since, fetcher=fetcher)
    summary, today_kept = story_summaries.with_summaries(summary, cache, fetcher=fetcher, pool=out)
    summary = story_summaries.with_ai(summary, cache, api_key)
    block['summaries'] = {**kept, **today_kept}
    return out, block, summary


def _offline(url: str) -> str:
    raise OSError('offline')


def load_alerts() -> list[dict]:
    """Every archived alert, newest first (month files, plus the old single file while
    it exists). A broken archive file stops the run (alerts_archive.ArchiveUnreadable)
    rather than publishing a news page with that month's stories missing."""
    return alerts_archive.load()


def refresh_stories_only() -> int:
    """Rebuild `stories` in the existing output without touching the briefs.

    The weekly workflows write the briefs with an LLM key this repo does not
    have locally; regenerating them here would replace those summaries with
    rule-based ones. This mode leaves them alone.
    """
    existing = load_json_safe(OUT_FILE)
    if not isinstance(existing, dict) or not isinstance(existing.get('briefs'), list):
        print(f'✗ {OUT_FILE} has no briefs to keep; run without --stories-only', file=sys.stderr)
        return 1
    geos = load_geographies()
    stories, counts = build_stories(load_alerts(), geos)
    stories = with_owner_picks(stories, geos)
    stories, existing['agency'], existing['today'] = with_agency_releases(stories, geos, existing.get('agency'))
    existing['stories'] = stories
    # A brief written before a scope rule changed can still list a headline the
    # rule now leaves out (Pasadena's "E. Colorado Blvd." on 2026-10-19): drop
    # those links so the briefs and the stories agree.
    for b in existing['briefs']:
        if b.get('topic') == 'tool_watch' or b.get('is_tool_evaluation') or not isinstance(b.get('articles'), list):
            continue
        b['articles'] = [x for x in b['articles']
                         if alert_scope({'title': x.get('title', ''), 'source': x.get('source', '')}, geos)[0] is not None]
        if isinstance(b.get('sources'), list):
            kept = {x.get('source') for x in b['articles']}
            b['sources'] = [src for src in b['sources'] if src in kept]
    existing['stories_meta'] = stories_meta(counts)
    with open(OUT_FILE, 'w', encoding='utf-8') as f:
        json.dump(existing, f, indent=2)
    print(f'✓ Wrote {len(stories)} stories to {OUT_FILE} (briefs unchanged)')
    return 0


def main() -> int:
    if '--stories-only' in sys.argv[1:]:
        return refresh_stories_only()
    api_key = os.environ.get('OPENAI_API_KEY', '').strip()

    alerts = load_alerts()

    if not alerts:
        print('ℹ No alerts found. Run fetch_google_alerts.py first.', file=sys.stderr)

    tool_alerts = tool_watch_alerts()
    if tool_alerts:
        alerts.extend(tool_alerts)

    geos = load_geographies()
    brief_alerts = in_scope_alerts(alerts, geos)
    print(f'Generating policy briefs from {len(brief_alerts)} in-scope alert(s) '
          f'of {len(alerts)}…')
    groups = group_alerts_by_topic(brief_alerts)

    # Sort topics by alert count (most active topics first)
    sorted_topics = sorted(groups.items(), key=lambda kv: len(kv[1]), reverse=True)

    briefs = []
    llm_used = False
    for topic, topic_alerts in sorted_topics[:BRIEFS_MAX]:
        print(f'  Topic: {topic} ({len(topic_alerts)} alerts)')
        brief = None
        if topic == 'tool_watch':
            brief = build_tool_watch_brief(topic_alerts)
        elif api_key:
            brief = generate_llm_brief(topic, topic_alerts, api_key)
            if brief is not None:
                llm_used = True
        if brief is None:
            brief = build_rule_based_brief(topic, topic_alerts)
        briefs.append(brief)

    if api_key:
        print(f'  OPENAI_API_KEY present; LLM mode: {"active" if llm_used else "fell back to rule-based"}')
    else:
        print('  OPENAI_API_KEY not set — using rule-based mode')

    stories, story_counts = build_stories(alerts, geos)
    stories = with_owner_picks(stories, geos)
    prior = load_json_safe(OUT_FILE)
    stories, agency, today = with_agency_releases(stories, geos, prior.get('agency') if isinstance(prior, dict) else None)
    print(f'  Agency releases: {len(agency.get("items", []))} listed; today: {len(today["lines"])} summary line(s)')
    print(f'  Stories: {len(stories)} ({story_counts["merged"]} duplicate headline(s) merged, '
          f'{story_counts["out_of_scope"]} out of scope)')

    output = {
        'meta': {
            'generated': utc_now(),
            'brief_count': len(briefs),
            'source_alerts': len(alerts),
            'methodology': (
                'Policy briefs generated using GPT-4o-mini (LLM-assisted mode).'
                if llm_used else
                'Policy briefs generated using rule-based headline aggregation. '
                'Set OPENAI_API_KEY to enable LLM-assisted summaries.'
            ),
        },
        'briefs': briefs,
        'stories': stories,
        'stories_meta': stories_meta(story_counts),
        'today': today,
        'agency': agency,
    }

    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT_FILE, 'w', encoding='utf-8') as f:
        json.dump(output, f, indent=2)

    print(f'✓ Wrote {len(briefs)} brief(s) to {OUT_FILE}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
