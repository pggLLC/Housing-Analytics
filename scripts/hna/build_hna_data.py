#!/usr/bin/env python3
"""Build cached HNA datasets.

Writes:
- data/hna/geo-config.json (county list + featured)
- data/hna/summary/{geoid}.json (ACS profile + S0801 for featured geos)
- data/hna/lehd/{countyFips5}.json (LEHD LODES OD inflow/outflow/within by county,
  plus annual WAC employment snapshots and YoY growth rates for 2019–2024)
- data/hna/dola_sya/{countyFips5}.json (DOLA/SDO single-year-of-age pyramid + senior pressure)

Designed to run in GitHub Actions. All sources are public.
"""

from __future__ import annotations

import csv
from concurrent.futures import ThreadPoolExecutor
import glob
import gzip
import io
import json
import os
import subprocess
import re
import sys
import threading
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))

# Single source of truth for the HNA base year (DOLA SYA + projection vintage).
# See scripts/hna/hna_constants.json. Same value is read by
# scripts/pre_commit_check.py (Check 7) and tests/test_governance_stress.py
# (Probe 6) so the generator and the validators cannot drift.
_HNA_CONSTANTS_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'hna_constants.json')
with open(_HNA_CONSTANTS_PATH, 'r', encoding='utf-8') as _f:
    HNA_BASE_YEAR = int(json.load(_f)['base_year'])

# Diagnostics module - imported lazily to keep startup fast
sys.path.insert(0, os.path.dirname(__file__))
from sdo_sources import fetch_newest as fetch_newest_sdo  # noqa: E402
try:
    import acs_debug_tools as _acs_diag
except ImportError:
    _acs_diag = None  # type: ignore[assignment]

STATE_FIPS_CO = '08'

FEATURED = [
    {"type": "county", "geoid": "08077", "label": "Mesa County"},
    {"type": "place", "geoid": "0828745", "label": "Fruita (city)", "containingCounty": "08077"},
    {"type": "place", "geoid": "0831660", "label": "Grand Junction (city)", "containingCounty": "08077"},
    {"type": "place", "geoid": "0856970", "label": "Palisade (town)", "containingCounty": "08077"},
    {"type": "cdp", "geoid": "0815165", "label": "Clifton (CDP)", "containingCounty": "08077"},
]

OUT = {
    "geo_config": os.path.join(ROOT, 'data', 'hna', 'geo-config.json'),
    "summary_dir": os.path.join(ROOT, 'data', 'hna', 'summary'),
    "lehd_dir": os.path.join(ROOT, 'data', 'hna', 'lehd'),
    "dola_dir": os.path.join(ROOT, 'data', 'hna', 'dola_sya'),
    "proj_dir": os.path.join(ROOT, 'data', 'hna', 'projections'),
    "derived_dir": os.path.join(ROOT, 'data', 'hna', 'derived'),
    "cache_dir": os.path.join(ROOT, 'data', 'hna', 'source'),
    "acs_debug_log": os.path.join(ROOT, 'data', 'hna', 'acs_debug_log.txt'),
}


# ============================================================================
# Helper Functions: Reliability & Resilience
# ============================================================================


_HTTP_NO_CONTENT_COUNT = 0
_HTTP_NO_CONTENT_LOCK = threading.Lock()
# Status of this thread's last http_get_json call, so a caller can tell "the
# vintage has no row" (204/400/404) from "the request never got through".
_HTTP_LAST = threading.local()

DEFAULT_ACS_FETCH_WORKERS = 8
DEFAULT_ACS_HTTP_TIMEOUT_SECONDS = 8
# A short per-request timeout is only safe when paired with retry: an 8s ceiling
# makes a merely slow Census response indistinguishable from a dead one. The
# JSON path previously passed retries=1, which disabled http_get_text's backoff
# entirely, so a single upstream stall failed the whole build (issue #1566).
#
# Two attempts, not three. #1564 chose single-attempt deliberately to protect a
# ~30 min ACS phase (546 geographies, 8 workers, 8s ceiling, measured 703.9s).
# Against the job's timeout-minutes: 120, the worst case where every request
# fails is ~27 min at 1 attempt, ~58 min at 2, and ~91 min at 3. Three attempts
# leaves too little headroom on a degraded upstream -- the build would burn most
# of its budget and still fail, when failing sooner and resuming from the phase
# checkpoint is better. Two costs ~0.3 min at a 1% transient failure rate.
DEFAULT_ACS_HTTP_RETRIES = 2
BUILD_PHASES = frozenset({'geo-config', 'acs', 'lehd', 'dola', 'stamp'})


def _positive_int_env(name: str, default: int) -> int:
    """Read a positive integer setting, failing loudly on invalid values."""
    raw = os.environ.get(name, str(default)).strip()
    try:
        value = int(raw)
    except ValueError as exc:
        raise ValueError(f"{name} must be a positive integer, got {raw!r}") from exc
    if value <= 0:
        raise ValueError(f"{name} must be a positive integer, got {raw!r}")
    return value


def acs_http_timeout_seconds() -> int:
    """Return the per-request timeout for Census API JSON calls."""
    return _positive_int_env(
        'HNA_ACS_HTTP_TIMEOUT_SECONDS', DEFAULT_ACS_HTTP_TIMEOUT_SECONDS
    )


def acs_http_retries() -> int:
    """Return the attempt count for Census API JSON calls.

    Retries cost nothing on the expected-no-content path: http_get_text only
    re-attempts HTTP 408/429/5xx and transport errors, so an ACS1 204 or a 400
    still returns on the first attempt.
    """
    return _positive_int_env('HNA_ACS_HTTP_RETRIES', DEFAULT_ACS_HTTP_RETRIES)


def acs_fetch_workers() -> int:
    """Return the number of independent geography fetches allowed at once."""
    return _positive_int_env('HNA_ACS_FETCH_WORKERS', DEFAULT_ACS_FETCH_WORKERS)


def selected_build_phases() -> frozenset[str]:
    """Return the requested build phases, or every phase by default.

    The workflow uses this boundary to save durable checkpoints after the
    ACS, LEHD, and DOLA phases. Direct/local invocations remain unchanged and
    run the complete build when HNA_BUILD_PHASES is unset.
    """
    raw = os.environ.get('HNA_BUILD_PHASES', '').strip()
    if not raw:
        return BUILD_PHASES
    selected = frozenset(part.strip() for part in raw.split(',') if part.strip())
    unknown = selected - BUILD_PHASES
    if not selected or unknown:
        detail = ', '.join(sorted(unknown)) if unknown else '(none selected)'
        raise ValueError(
            f"HNA_BUILD_PHASES contains invalid phase(s): {detail}; "
            f"expected a comma-separated subset of {', '.join(sorted(BUILD_PHASES))}"
        )
    return selected


def _is_expected_acs1_no_content(url: str, status: int) -> bool:
    """Return whether Census ACS1 reported its normal no-row response."""
    parsed = urllib.parse.urlparse(url)
    return (
        status == 204
        and parsed.hostname == 'api.census.gov'
        and '/acs/acs1' in parsed.path
    )


# Pauses before re-asking a year whose request failed in transit.
TRANSIENT_RETRY_PAUSES = (5, 20, 60)


def _is_transient_status(status: int) -> bool:
    """True for a request that never got an answer (transport error) or got a
    retryable one, as opposed to Census saying the row does not exist."""
    return status == 0 or status in (408, 429, 500, 502, 503, 504)


def utc_now_z() -> str:
    """Return ISO 8601 UTC timestamp string ending with 'Z'."""
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def redact(s: str) -> str:
    """Redact sensitive API keys from logs.

    Only replaces keys that are at least 8 characters long to avoid corrupting
    log output when an env var is accidentally set to a short or single-character
    value (which would replace every occurrence of that character in the URL).
    """
    census_key_val = os.environ.get('CENSUS_API_KEY', '')
    fred_key_val = os.environ.get('FRED_API_KEY', '')
    if len(census_key_val) >= 8:
        s = s.replace(census_key_val, '***CENSUS_API_KEY***')
    if len(fred_key_val) >= 8:
        s = s.replace(fred_key_val, '***FRED_API_KEY***')
    return s


def http_get_text(url: str, timeout: int = 30, retries: int = 3, backoff: float = 1.7) -> tuple[int, str]:
    """Fetch URL with exponential backoff retry.
    
    Returns: (status_code, text)
    On error, returns (status_code, error_message)
    """
    wait = 1
    for attempt in range(retries):
        print(f"→ GET external source  (attempt {attempt + 1}/{retries}, timeout={timeout}s)", file=sys.stderr)
        t0 = time.monotonic()
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "HNA-ETL/1.0"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                body = r.read().decode('utf-8', errors='replace')
                status = r.status
            elapsed = time.monotonic() - t0
            if _is_expected_acs1_no_content(url, status):
                # Census ACS1 returns 204 for geographies outside its
                # publication universe. Callers deliberately retry ACS5, so
                # keep one build-level count instead of emitting thousands of
                # warnings for this expected no-row response.
                global _HTTP_NO_CONTENT_COUNT
                with _HTTP_NO_CONTENT_LOCK:
                    _HTTP_NO_CONTENT_COUNT += 1
            else:
                print(f"← {status} OK  {len(body):,} bytes  {elapsed:.1f}s", file=sys.stderr)
            return (status, body)
        except urllib.error.HTTPError as e:
            elapsed = time.monotonic() - t0
            status = e.code
            try:
                body = e.read().decode('utf-8', errors='replace')
            except Exception:
                body = ''
            print(f"← HTTP {status}  {elapsed:.1f}s  fetching external source (attempt {attempt + 1}/{retries})", file=sys.stderr)
            if status >= 400:
                # Log response body preview for all API errors to aid debugging.
                # Error bodies can echo the request URL (with API key) — redact
                # before truncating so a key can't straddle the cut.
                print(f"  Response: {redact(body)[:1000]}", file=sys.stderr)
            if status in (408, 429, 500, 502, 503, 504) and attempt < retries - 1:
                time.sleep(wait)
                wait *= backoff
                continue
            return (status, body or f"HTTP {status}: {e.reason}")
        except Exception as e:
            elapsed = time.monotonic() - t0
            print(f"← ERROR  {elapsed:.1f}s  fetching external source (attempt {attempt + 1}/{retries}): {e}", file=sys.stderr)
            if attempt < retries - 1:
                time.sleep(wait)
                wait *= backoff
                continue
            return (0, str(e))
    return (0, "Max retries exceeded")


def http_get_json(url: str, timeout: int | None = None) -> dict | list | None:
    """Fetch URL and parse as JSON. Returns None on error."""
    if timeout is None:
        timeout = acs_http_timeout_seconds()
    status, text = http_get_text(url, timeout=timeout, retries=acs_http_retries())
    _HTTP_LAST.status = status
    if _is_expected_acs1_no_content(url, status):
        return None
    if status != 200:
        print(f"⚠ Failed to fetch JSON from external source: HTTP {status}", file=sys.stderr)
        print(f"  Response preview: {redact(text)[:500]}", file=sys.stderr)
        return None
    try:
        return json.loads(text)
    except json.JSONDecodeError as e:
        print(f"⚠ Failed to parse JSON from external source: {e}", file=sys.stderr)
        return None


_ACS5_DETAIL_TENURE_CACHE: dict[str, dict[str, str]] | None = None
_ACS5_DETAIL_TENURE_CACHE_KEY: tuple[int, ...] | None = None
_ACS5_DETAIL_TENURE_LOCK = threading.Lock()


# Census Data Profile variable numbers are NOT stable across ACS releases —
# the same concept is renumbered when the table gains or loses rows. The ACS
# fetch falls back 2024 -> 2023 -> 2022 when a geography is not published in
# the newest vintage, and it was sending the 2024 numbers to every one of
# those years. Census rejects a request containing an unknown variable
# *wholesale*, so one stale number voided the entire batch and the geography
# lost every core field, not one (#1567).
#
# Keyed by the canonical (newest-vintage) name, which is what the cache and
# every client read. Values are the wire name for that year; the mapping is
# the same for acs1 and acs5, verified against each vintage's variables.json.
PROFILE_VAR_ALIASES: dict[str, dict[int, str]] = {
    # "Estimate!!HISPANIC OR LATINO AND RACE!!Total population!!
    #  Not Hispanic or Latino!!White alone"
    'DP05_0096E': {2023: 'DP05_0082E', 2022: 'DP05_0079E'},
}


def profile_var_for_year(canonical: str, year: int) -> str:
    """Wire name to request for *canonical* in *year* (canonical if unaliased)."""
    return PROFILE_VAR_ALIASES.get(canonical, {}).get(year, canonical)


def canonical_profile_var(wire: str, year: int) -> str:
    """Inverse of profile_var_for_year, so responses key back to the canonical
    name and the on-disk cache shape never depends on which year answered."""
    for canon, by_year in PROFILE_VAR_ALIASES.items():
        if by_year.get(year) == wire:
            return canon
    return wire


def _fetch_acs5_detail_tenure_lookup(years_to_try: list[int]) -> dict[str, dict[str, str]]:
    """Fetch ACS5 detail-table ownership supplements for Colorado counties and places."""
    with _ACS5_DETAIL_TENURE_LOCK:
        return _fetch_acs5_detail_tenure_lookup_locked(years_to_try)


def _fetch_acs5_detail_tenure_lookup_locked(years_to_try: list[int]) -> dict[str, dict[str, str]]:
    """Populate the shared tenure lookup while its caller holds the cache lock."""
    global _ACS5_DETAIL_TENURE_CACHE, _ACS5_DETAIL_TENURE_CACHE_KEY
    cache_key = tuple(years_to_try)
    if _ACS5_DETAIL_TENURE_CACHE is not None and _ACS5_DETAIL_TENURE_CACHE_KEY == cache_key:
        return _ACS5_DETAIL_TENURE_CACHE

    lookup: dict[str, dict[str, str]] = {}
    b25075_vars = [f'B25075_{i:03d}E' for i in range(1, 28)]
    vars_ = ['B25003_001E', 'B25003H_001E', *b25075_vars, 'NAME']
    key = census_key()

    def fetch_scope(scope: str) -> bool:
        for year in years_to_try:
            qs = f"get={','.join(vars_)}&for={scope}:*&in=state:{STATE_FIPS_CO}"
            if key:
                qs += f"&key={urllib.parse.quote(key, safe='')}"
            url = f"https://api.census.gov/data/{year}/acs/acs5?{qs}"
            result = http_get_json(url)
            if not result or len(result) <= 1:
                continue
            header = result[0]
            for row in result[1:]:
                rec = {header[i]: row[i] for i in range(len(header))}
                if scope == 'county':
                    geoid = STATE_FIPS_CO + rec['county']
                else:
                    geoid = STATE_FIPS_CO + rec['place']
                # Its own year: the profile can fall back while this answers.
                rec['_acs5DetailYear'] = str(year)
                lookup[geoid] = rec
            if year != years_to_try[0]:
                print(f"ℹ ACS detail tenure/race {scope}:* resolved via acs5 year={year}", file=sys.stderr)
            return True
        print(f"ℹ ACS detail tenure/race {scope}:* unavailable — regional BIPOC households will be unavailable for that scope", file=sys.stderr)
        return False

    fetch_scope('county')
    fetch_scope('place')
    _ACS5_DETAIL_TENURE_CACHE = lookup
    _ACS5_DETAIL_TENURE_CACHE_KEY = cache_key
    return lookup


def _acs5_detail_tenure_for_geo(geo_type: str, geoid: str, years_to_try: list[int]) -> dict[str, str] | None:
    """Return cached ACS5 Detail Table tenure/race fields for one geography."""
    lookup = _fetch_acs5_detail_tenure_lookup(years_to_try)
    return lookup.get(geoid)


# B25070 (gross rent as a percentage of household income) counts. The DP04
# profile gives only percentages: DP04_0141PE (30-34.9%) and DP04_0142PE
# (35% or more). HUD's severe burden line is 50% or more (B25070_010E), and a
# household count needs the denominator the percentages use: renters with a
# computed ratio, B25070_001E minus B25070_011E ("not computed"). Stored raw
# so the page derives shares and counts from the same table and period, and
# stamped so a reader can refuse a count from another period.
B25070_COUNT_VARS = ['B25070_001E', 'B25070_007E', 'B25070_008E',
                     'B25070_009E', 'B25070_010E', 'B25070_011E']


def _fetch_rent_burden_counts(geo_type: str, geoid: str, year: int, series: str) -> dict[str, str] | None:
    """Fetch B25070 burden counts for one geography from the given ACS release."""
    if geo_type == 'county':
        for_ = f"county:{geoid[-3:]}"
        in_ = f"&in=state:{STATE_FIPS_CO}"
    elif geo_type == 'state':
        for_ = f"state:{STATE_FIPS_CO}"
        in_ = ''
    else:
        for_ = f"place:{geoid[2:]}"
        in_ = f"&in=state:{STATE_FIPS_CO}"
    qs = f"get={','.join(B25070_COUNT_VARS)}&for={for_}{in_}"
    key = census_key()
    if key:
        qs += f"&key={urllib.parse.quote(key, safe='')}"
    result = http_get_json(f"https://api.census.gov/data/{year}/acs/{series}?{qs}")
    for pause in TRANSIENT_RETRY_PAUSES:
        if result is not None or not _is_transient_status(getattr(_HTTP_LAST, 'status', 200)):
            break
        time.sleep(pause)
        result = http_get_json(f"https://api.census.gov/data/{year}/acs/{series}?{qs}")
    if not (result and len(result) > 1):
        return None
    row = {result[0][i]: result[1][i] for i in range(len(result[0]))}
    out = {k: row.get(k) for k in B25070_COUNT_VARS}
    out['_b25070Year'] = str(year)
    out['_b25070Series'] = series
    return out


def read_csv_with_banner_skip(path: str, encoding: str = "utf-8") -> tuple[list[str], list[dict]]:
    """Read CSV, auto-detecting and skipping banner rows.
    
    Returns: (header_list, row_list_of_dicts)
    Skips leading rows that don't look like headers (e.g., "Vintage 2023...").
    """
    try:
        with open(path, 'r', encoding=encoding) as f:
            lines = f.readlines()
    except Exception as e:
        print(f"⚠ Error reading {path}: {e}", file=sys.stderr)
        return ([], [])

    # Find first line that looks like a header
    header = None
    start_idx = 0
    for i, line in enumerate(lines):
        fields = [f.strip() for f in line.split(',')]
        # Heuristic: header should have >=3 non-empty fields AND contain a known column
        if len([f for f in fields if f]) >= 3:
            fields_lower = [f.lower() for f in fields]
            if any(col in fields_lower for col in ['fips', 'countyfips', 'geoid', 'age', 'year']):
                header = fields
                start_idx = i
                break

    if header is None:
        print(f"⚠ Could not detect CSV header in {path}", file=sys.stderr)
        return ([], [])

    # Parse remaining rows
    rows = []
    try:
        reader = csv.DictReader(lines[start_idx:])
        for row in reader:
            if row:
                rows.append(row)
    except Exception as e:
        print(f"⚠ Error parsing CSV rows from {path}: {e}", file=sys.stderr)

    return (header, rows)


def census_fetch(url: str, fallback_url: str | None = None) -> dict | None:
    """Fetch Census API with fallback support.
    
    Returns: JSON dict or None on failure.
    Tries primary URL; if HTTP 400, tries fallback_url if provided.
    """
    result = http_get_json(url)
    if result is not None:
        return result

    # If HTTP 400 (Bad Request) and we have a fallback, try it.
    # Deliberately retries=1: http_get_json above has already exhausted its
    # attempts on this same URL, and this call only re-reads the status code to
    # distinguish "bad request, use the fallback" from "upstream unavailable".
    # Retrying here would multiply requests against an endpoint already known
    # to be failing.
    status, _ = http_get_text(url, timeout=acs_http_timeout_seconds(), retries=1)
    if status == 400 and fallback_url:
        print("ℹ Falling back to alternate external source", file=sys.stderr)
        return http_get_json(fallback_url)

    return None


def http_get(url: str, timeout: int = 60) -> bytes:
    """Original http_get for LEHD (critical path, no fallback)."""
    print(f"→ GET external source  (timeout={timeout}s)", file=sys.stderr)
    t0 = time.monotonic()
    req = urllib.request.Request(url, headers={"User-Agent": "HNA-ETL/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        raw = r.read()
        status = r.status
    elapsed = time.monotonic() - t0
    print(f"← {status} OK  {len(raw):,} bytes  {elapsed:.1f}s", file=sys.stderr)
    return raw


def pick_substr(fields: list[str], *cands: str) -> str | None:
    """Find the first field matching any candidate by exact then case-insensitive substring.

    Tolerates column renames and schema drift without halting the pipeline.
    """
    # Exact match first
    for c in cands:
        if c in fields:
            return c
    # Case-insensitive substring match (allows minor renames)
    fields_lower = [f.lower() for f in fields]
    for c in cands:
        cl = c.lower()
        for i, fl in enumerate(fields_lower):
            if cl in fl:
                return fields[i]
    return None


def detect_header_and_reader(text: str) -> tuple[list[str], 'csv.DictReader | None']:
    """Detect CSV header row, skipping leading banner rows.

    Returns (field_names, DictReader) or ([], None) if no header found.
    Heuristic: the first row with >=3 non-empty comma-separated fields that
    contains at least one known column keyword is treated as the header.
    """
    if not text:
        return ([], None)
    lines = text.splitlines()
    for i, line in enumerate(lines):
        fields = [f.strip() for f in line.split(',')]
        if len([f for f in fields if f]) < 3:
            continue
        fields_lower = [f.lower() for f in fields]
        if any(kw in fl for kw in ['fips', 'county', 'year', 'age', 'pop', 'hh', 'unit', 'vac'] for fl in fields_lower):
            reader = csv.DictReader(lines[i:])
            return (list(reader.fieldnames or []), reader)
    return ([], None)


def fetch_csv_with_cache(url: str, cache_path: str, label: str, timeout: int = 180) -> str | None:
    """Download a CSV, caching to disk on success; fall back to cache on failure.

    Returns the CSV text, or None if both download and cache are unavailable.
    """
    status, text = http_get_text(url, timeout=timeout, retries=3)
    if status == 200:
        try:
            os.makedirs(os.path.dirname(cache_path), exist_ok=True)
            with open(cache_path, 'w', encoding='utf-8') as f:
                f.write(text)
        except Exception as e:
            print(f"⚠ Could not write cache {cache_path}: {e}", file=sys.stderr)
        return text
    # Download failed — try on-disk cache
    if os.path.exists(cache_path):
        print(f"ℹ {label}: download failed (HTTP {status}); using cached file {cache_path}", file=sys.stderr)
        try:
            with open(cache_path, 'r', encoding='utf-8') as f:
                return f.read()
        except Exception as e:
            print(f"⚠ {label}: could not read cache {cache_path}: {e}", file=sys.stderr)
    else:
        print(f"⚠ {label}: download failed (HTTP {status}) and no cache available; skipping", file=sys.stderr)
    return None


# ============================================================================
# Core Functions
# ============================================================================


def ensure_dirs():
    os.makedirs(os.path.dirname(OUT['geo_config']), exist_ok=True)
    os.makedirs(OUT['summary_dir'], exist_ok=True)
    os.makedirs(OUT['lehd_dir'], exist_ok=True)
    os.makedirs(OUT['dola_dir'], exist_ok=True)
    os.makedirs(OUT['proj_dir'], exist_ok=True)
    os.makedirs(OUT['derived_dir'], exist_ok=True)
    os.makedirs(OUT['cache_dir'], exist_ok=True)


import math as _math

# ACS API returns -666666666 for "not available" variables (suppressed data,
# small-population geographies, or questions not asked for a survey type).
# Any value at or below this threshold is treated as a sentinel and normalized
# to None so it cannot corrupt downstream calculations or UI displays.
ACS_SENTINEL_THRESHOLD = -1_000_000


def normalize_acs_value(val):
    """Normalize ACS API sentinel values to None (Python / JSON null).

    The Census ACS API returns -666666666 for variables that are "not
    available" for a given geography.  Downstream code must never store or
    display this value; it should always be represented as null/None.

    Handles int, float, and string representations of the sentinel.
    Also converts empty strings, "NA", "null", and "None" to None, and
    treats any numeric value ≤ ACS_SENTINEL_THRESHOLD as a sentinel.

    Args:
        val: Raw value from an ACS API response dict.

    Returns:
        None if the value is a sentinel or unrepresentable; otherwise the
        original numeric value (preserving int vs float where possible).
    """
    if val is None:
        return None
    try:
        s = str(val).strip()
        if s in ('', 'NA', 'null', 'None', '-'):
            return None
        f = float(s)
        if not _math.isfinite(f):
            return None
        if f <= ACS_SENTINEL_THRESHOLD:
            return None
        # Preserve integer type for whole-number values.
        if f.is_integer():
            return int(f)
        return f
    except (ValueError, OverflowError):
        return None


def normalize_acs_dict(d):
    """Normalize all ACS sentinel values in a dict, returning a new dict.

    Applies :func:`normalize_acs_value` to every value in *d*.  Keys are
    preserved unchanged.  Values that are themselves dicts or lists are not
    recursed into; only the top-level values are processed.

    Args:
        d: A dict of raw ACS variable names → raw Census API values.

    Returns:
        A new dict with the same keys and sentinel values replaced by None.
        Returns *d* unchanged if it is not a dict.
    """
    if not isinstance(d, dict):
        return d
    # The series stamp is text ('acs1' / 'acs5'); as a number it would read as
    # missing, which is how every S0801 stamp was lost before 2026-10-18.
    # Every series stamp is text, _b25070Series included.
    return {k: v if (k.startswith('_') and k.endswith('Series')) else normalize_acs_value(v) for k, v in d.items()}


def safe_float(v):
    try:
        if v is None:
            return None
        s = str(v).strip()
        if s in ('', 'NA', 'null', 'None'):
            return None
        f = float(s)
        if not _math.isfinite(f) or f <= ACS_SENTINEL_THRESHOLD:
            return None
        return f
    except Exception:
        return None


def safe_int(v):
    try:
        f = safe_float(v)
        return int(round(f)) if f is not None else None
    except Exception:
        return None


def annual_growth_rate(p0: float | None, p1: float | None, years: int) -> float | None:
    """Return annualized growth rate (CAGR) between p0 and p1."""
    try:
        if p0 is None or p1 is None or years <= 0 or p0 <= 0 or p1 <= 0:
            return None
        return (p1 / p0) ** (1.0 / years) - 1.0
    except Exception:
        return None


def fetch_acs5_profile_year(year: int, geo_type: str, geoid: str, vars_: list[str]) -> tuple[dict, str]:
    """Fetch ACS 5-year profile for a given year. Returns (row_dict, url)."""
    base = f'https://api.census.gov/data/{year}/acs/acs5/profile'
    if geo_type == 'county':
        for_param = f"county:{geoid[-3:]}"
    else:
        # Both 'place' and 'cdp' geography types use the Census 'place:' prefix;
        # CDPs are classified as places in the Census API geography hierarchy.
        for_param = f"place:{geoid[2:]}"
    key = census_key()
    # Build the query string manually to preserve literal colons in the
    # Census API geography parameters (for= and in=).  urllib.parse.urlencode
    # encodes ':' as '%3A', which the Census API does not decode, causing it
    # to report "ambiguous geography" errors for county-level queries.
    # The API key is percent-encoded separately since it may contain arbitrary
    # characters (e.g. '+', '&', '=') that must be escaped.
    qs = f"get={','.join(vars_)}&for={for_param}&in=state:{STATE_FIPS_CO}"
    if key:
        qs += f"&key={urllib.parse.quote(key, safe='')}"
    url = f"{base}?{qs}"
    arr = json.loads(http_get(url))
    header, row = arr[0], arr[1]
    return ({header[i]: row[i] for i in range(len(header))}, url)


def fetch_counties() -> list[dict]:
    base = 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/1/query'
    params = urllib.parse.urlencode({
        # TIGERweb State_County/MapServer/1 exposes the FIPS field as
        # STATE (not STATEFP). Querying STATEFP returns HTTP 400 "Failed
        # to execute query" and this function was falling through to the
        # empty-list bailout, silently producing builds with no county
        # metadata. Verified via the ArcGIS layer metadata endpoint.
        'where': f"STATE='{STATE_FIPS_CO}'",
        'outFields': 'NAME,GEOID',
        'returnGeometry': 'false',
        'orderByFields': 'NAME',
        'f': 'json'
    })
    url = f"{base}?{params}"
    try:
        data = json.loads(http_get(url))
    except Exception as e:
        print(f"⚠ fetch_counties: network unavailable ({e}); returning empty list", file=sys.stderr)
        return []
    out = []
    for f in data.get('features', []):
        a = f.get('attributes', {})
        geoid = str(a.get('GEOID', '')).zfill(5)
        name = a.get('NAME', '')
        if geoid and name:
            label = name if name.lower().endswith('county') else f"{name} County"
            out.append({'geoid': geoid, 'label': label})
    return out


def build_place_geoid(place_code: str) -> str:
    """Build a 7-digit Colorado place GEOID from a 5-digit Census place code."""
    return STATE_FIPS_CO + place_code.zfill(5)


def fetch_place_county_map(counties: list[dict]) -> dict[str, str]:
    """Build a map from place GEOID to primary containing county FIPS-5.

    Queries each Colorado county for its places using the Census ACS 5-year API.
    Counties are iterated in ascending GEOID order (i.e. ascending 5-digit FIPS,
    which includes the 2-digit state prefix).  For places that span multiple
    counties the county with the lowest full GEOID is recorded as primary.
    """
    key = census_key()
    acs5_year = acs_start_year()
    place_county: dict[str, str] = {}
    # Sort counties by GEOID so multi-county places get a deterministic primary county
    sorted_counties = sorted(counties, key=lambda c: c['geoid'])
    for c in sorted_counties:
        county_code = c['geoid'][2:]  # strip state prefix, get 3-digit county FIPS
        # Census API requires literal comma in geography hierarchy — build manually
        qs = f"get=NAME&for=place:*&in=state:{STATE_FIPS_CO},county:{county_code}"
        if key:
            qs += f"&key={urllib.parse.quote(key, safe='')}"
        url = f"https://api.census.gov/data/{acs5_year}/acs/acs5?{qs}"
        try:
            status, raw = http_get_text(url, timeout=15, retries=2)
            if status != 200:
                continue
            arr = json.loads(raw)
        except Exception:
            continue
        if len(arr) < 2:
            continue
        header = arr[0]
        place_idx = header.index('place') if 'place' in header else -1
        if place_idx < 0:
            continue
        for row in arr[1:]:
            place_code = row[place_idx] if place_idx < len(row) else ''
            if not place_code:
                continue
            geoid = build_place_geoid(place_code)
            if geoid not in place_county:
                place_county[geoid] = c['geoid']
    return place_county


def fetch_places(counties: list[dict] | None = None,
                 place_county: dict[str, str] | None = None) -> list[dict]:
    """Fetch all incorporated places (municipalities) in Colorado from Census API.

    Uses the ACS 5-year name lookup to get GEOIDs and names for all
    incorporated places (cities, towns) in Colorado, with containingCounty
    populated for each place via county-level queries.
    """
    key = census_key()
    acs5_year = acs_start_year()
    # Build query string manually to preserve literal colons in Census API
    # geography params (urlencode encodes ':' as '%3A', breaking the API).
    qs = f"get=NAME&for=place:*&in=state:{STATE_FIPS_CO}"
    if key:
        qs += f"&key={urllib.parse.quote(key, safe='')}"
    url = f"https://api.census.gov/data/{acs5_year}/acs/acs5?{qs}"
    try:
        raw = http_get(url)
        arr = json.loads(raw)
    except Exception as e:
        print(f"⚠ fetch_places: unavailable ({e}); returning empty list", file=sys.stderr)
        return []
    if len(arr) < 2:
        return []
    header = arr[0]
    name_idx = header.index('NAME') if 'NAME' in header else -1
    place_idx = header.index('place') if 'place' in header else -1
    if name_idx < 0 or place_idx < 0:
        return []
    # Build place→county map so every entry gets a containingCounty
    if place_county is None:
        if counties is None:
            counties = fetch_counties()
        place_county = fetch_place_county_map(counties) if counties else {}
    out = []
    cdp_suffixes = (' cdp', ' (cdp)')
    for row in arr[1:]:
        name = row[name_idx] if name_idx < len(row) else ''
        place_code = row[place_idx] if place_idx < len(row) else ''
        if not name or not place_code:
            continue
        # Split "City Name, Colorado" → "City Name"
        label = name.split(',')[0].strip()
        # Skip CDPs (they will be in fetch_cdps)
        label_lower = label.lower()
        if any(label_lower.endswith(s) for s in cdp_suffixes) or 'cdp' in label_lower.split():
            continue
        geoid = build_place_geoid(place_code)
        entry: dict = {'type': 'place', 'geoid': geoid, 'label': label}
        county_fips = place_county.get(geoid)
        if county_fips:
            entry['containingCounty'] = county_fips
        out.append(entry)
    out.sort(key=lambda x: x['label'])
    return out


def fetch_cdps(counties: list[dict] | None = None,
               place_county: dict[str, str] | None = None) -> list[dict]:
    """Fetch all Census-Designated Places (CDPs) in Colorado from Census API,
    with containingCounty populated for each CDP via county-level queries."""
    key = census_key()
    acs5_year = acs_start_year()
    # Build query string manually to preserve literal colons in Census API
    # geography params (urlencode encodes ':' as '%3A', breaking the API).
    qs = f"get=NAME&for=place:*&in=state:{STATE_FIPS_CO}"
    if key:
        qs += f"&key={urllib.parse.quote(key, safe='')}"
    url = f"https://api.census.gov/data/{acs5_year}/acs/acs5?{qs}"
    try:
        raw = http_get(url)
        arr = json.loads(raw)
    except Exception as e:
        print(f"⚠ fetch_cdps: unavailable ({e}); returning empty list", file=sys.stderr)
        return []
    if len(arr) < 2:
        return []
    header = arr[0]
    name_idx = header.index('NAME') if 'NAME' in header else -1
    place_idx = header.index('place') if 'place' in header else -1
    if name_idx < 0 or place_idx < 0:
        return []
    # Reuse place→county map (CDPs appear in the same Census place query)
    if place_county is None:
        if counties is None:
            counties = fetch_counties()
        place_county = fetch_place_county_map(counties) if counties else {}
    out = []
    for row in arr[1:]:
        name = row[name_idx] if name_idx < len(row) else ''
        place_code = row[place_idx] if place_idx < len(row) else ''
        if not name or not place_code:
            continue
        label = name.split(',')[0].strip()
        label_lower = label.lower()
        # Only include CDPs
        if not (any(label_lower.endswith(s) for s in (' cdp', ' (cdp)')) or
                '(cdp)' in label_lower):
            continue
        # Normalise label: strip trailing " CDP" / "(CDP)"
        for suffix in [' (CDP)', ' CDP', ' (cdp)', ' cdp']:
            if label.endswith(suffix):
                label = label[:-len(suffix)].strip() + ' (CDP)'
                break
        geoid = build_place_geoid(place_code)
        entry: dict = {'type': 'cdp', 'geoid': geoid, 'label': label}
        county_fips = place_county.get(geoid)
        if county_fips:
            entry['containingCounty'] = county_fips
        out.append(entry)
    out.sort(key=lambda x: x['label'])
    return out


def census_key() -> str:
    return os.environ.get('CENSUS_API_KEY', '').strip()


def acs_start_year() -> int:
    """Newest ACS 5-year vintage to ask for (ACS_START_YEAR, default 2024).

    The 5-year and 1-year releases are a year apart for most of the year:
    the 2025 1-year came out 2026-10-29, the 2021-25 5-year follows in
    December. One start year for both either asked the 1-year for a stale
    vintage or the 5-year for one not yet published, so each has its own.
    """
    return int(os.environ.get('ACS_START_YEAR', '2024'))


def acs1_start_year() -> int:
    """Newest ACS 1-year vintage to ask for (ACS1_START_YEAR, default 2025)."""
    return int(os.environ.get('ACS1_START_YEAR', '2025'))


def acs_include_1year() -> bool:
    """Whether to ask the ACS 1-year at all (HNA_ACS_INCLUDE_1YEAR, default off).

    Owner decision 2026-11-04: every geography, the state, counties and towns
    alike, uses the ACS 5-year. Mixing a 1-year county with 5-year towns put
    two periods in one comparison and divided 5-year town households by 1-year
    county households in the place projection. Set HNA_ACS_INCLUDE_1YEAR=1 only
    to rebuild the old 1-year-first behaviour on purpose.
    """
    return os.environ.get('HNA_ACS_INCLUDE_1YEAR', '').strip().lower() in ('1', 'true', 'yes')


def acs_attempts(n_fallback: int | None = None) -> list[tuple[int, str]]:
    """(year, series) pairs to try, newest year first.

    By default the 5-year only: acs5 2024, acs5 2023, acs5 2022 (see
    acs_include_1year). With the 1-year switched on, each year's 1-year comes
    before its 5-year, skipping vintages past each series' start: acs1 2025,
    acs1 2024, acs5 2024, acs1 2023, acs5 2023, acs1 2022, acs5 2022."""
    if n_fallback is None:
        n_fallback = int(os.environ.get('ACS_FALLBACK_YEARS', '3'))
    acs5 = acs_start_year()
    if not acs_include_1year():
        return [(year, 'acs5') for year in range(acs5, acs5 - n_fallback, -1)]
    acs1 = acs1_start_year()
    newest, oldest = max(acs1, acs5), min(acs1, acs5) - n_fallback + 1
    pairs = []
    for year in range(newest, oldest - 1, -1):
        if year <= acs1:
            pairs.append((year, 'acs1'))
        if year <= acs5:
            pairs.append((year, 'acs5'))
    return pairs


def _fetch_acs5_b_series(geo_type: str, geoid: str) -> dict | None:
    """Fetch ACS 5-year B-series data for any geography type.

    Used as a fallback when ACS profile (DP) tables fail.  B-series detailed
    tables support all geography types (county, place, CDP) and are more
    stable across ACS releases than DP profile variables.  Results are mapped
    to DP-series variable names for compatibility with the UI.
    """
    # B-series variables available via ACS 5-year for all geographies
    b_vars = [
        'B01003_001E',  # total population           → DP05_0001E
        'B11001_001E',  # total households            → DP02_0001E
        'B19013_001E',  # median household income     → DP03_0062E
        'B25001_001E',  # total housing units         → DP04_0001E
        'B25003_001E',  # occupied housing units total
        'B25003_002E',  # owner-occupied              → DP04_0046PE (%)
        'B25003_003E',  # renter-occupied             → DP04_0047PE (%)
        'B25077_001E',  # median home value           → DP04_0089E
        'B25064_001E',  # median gross rent           → DP04_0134E
        # Structure by units in building              → DP04_0003E–0010E
        'B25024_002E',  # 1-unit detached
        'B25024_003E',  # 1-unit attached
        'B25024_004E',  # 2 units
        'B25024_005E',  # 3–4 units
        'B25024_006E',  # 5–9 units
        'B25024_007E',  # 10–19 units
        'B25024_008E',  # 20–49 units
        'B25024_009E',  # 50+ units
        'B25024_010E',  # mobile home
        # GRAPI rent burden                           → DP04_0142PE–0146PE
        'B25070_001E',  # renter-occupied paying rent (GRAPI denominator)
        'B25070_006E',  # 25.0–29.9 percent
        'B25070_007E',  # 30.0–34.9 percent          → DP04_0145PE
        'B25070_008E',  # 35.0–39.9 percent
        'B25070_009E',  # 40.0–49.9 percent
        'B25070_010E',  # 50.0 percent or more
        'B25070_011E',  # not computed (excluded from the GRAPI denominator)
        # SMOCAPI owner cost burden (housing units with a mortgage)
        # → mapped to DP04_0111PE–DP04_0115PE for renderOwnerCostBurdenChart.
        # B25091 layout verified against
        #   https://api.census.gov/data/2023/acs/acs5/groups/B25091.json
        # Earlier code mis-assumed B25091_001E was the with-mortgage subtotal
        # and that _007E…_011E were the 5 DP-profile bins. They aren't:
        #   _001E = grand total (with + without mortgage)
        #   _002E = with-mortgage subtotal (real SMOCAPI denominator)
        #   _003E <10%   _004E 10–14.9%   _005E 15–19.9%   → DP04_0111PE (<20%)
        #   _006E 20–24.9%                                 → DP04_0112PE
        #   _007E 25–29.9%                                 → DP04_0113PE
        #   _008E 30–34.9%                                 → DP04_0114PE
        #   _009E 35–39.9%  _010E 40–49.9%  _011E ≥50%     → DP04_0115PE (≥35%)
        'B25091_002E',  # with-mortgage subtotal (SMOCAPI denominator)
        'B25091_003E', 'B25091_004E', 'B25091_005E',  # bins summing to <20%
        'B25091_006E',  # 20.0–24.9 percent
        'B25091_007E',  # 25.0–29.9 percent
        'B25091_008E',  # 30.0–34.9 percent
        'B25091_009E', 'B25091_010E', 'B25091_011E',  # bins summing to ≥35%
        'NAME',
    ]

    place_code = geoid[2:]  # strip 2-digit state prefix
    key = census_key()

    # Build geography parameters based on geo_type
    if geo_type == 'county':
        for_param = f"county:{geoid[-3:]}"
    else:
        for_param = f"place:{place_code}"

    start_year = acs_start_year()
    n_fallback = int(os.environ.get('ACS_FALLBACK_YEARS', '3'))
    years_to_try = list(range(start_year, start_year - n_fallback, -1))

    for year in years_to_try:
        base = f'https://api.census.gov/data/{year}/acs/acs5'
        # Build the query string manually to preserve literal colons in the
        # Census API geography parameters (for= and in=).  urllib.parse.urlencode
        # encodes ':' as '%3A', which the Census API does not decode, causing it
        # to report "ambiguous geography" errors for county-level queries.
        qs = f"get={','.join(b_vars)}&for={for_param}&in=state:{STATE_FIPS_CO}"
        if key:
            qs += f"&key={urllib.parse.quote(key, safe='')}"
        url = f"{base}?{qs}"
        result = http_get_json(url)
        if result and len(result) > 1:
            raw = {result[0][i]: result[1][i] for i in range(len(result[0]))}
            print(f"ℹ {geo_type}:{geoid}: resolved via ACS5 B-series year={year}", file=sys.stderr)

            def si(v):
                try:
                    n = int(v)
                    return n if n >= 0 else None
                except Exception:
                    return None

            def sf(v):
                try:
                    n = float(v)
                    return n if n >= 0 else None
                except Exception:
                    return None

            pop = si(raw.get('B01003_001E'))
            occ = si(raw.get('B25003_001E'))
            owner = si(raw.get('B25003_002E'))
            renter = si(raw.get('B25003_003E'))
            # Census's DP04 GRAPI percentages divide by renters with a
            # computed ratio: B25070_001E minus B25070_011E (not computed).
            grapi_all = si(raw.get('B25070_001E'))
            grapi_nc = si(raw.get('B25070_011E'))
            grapi_tot = (grapi_all - grapi_nc) if (grapi_all is not None and grapi_nc is not None) else None
            burden30 = si(raw.get('B25070_007E'))
            burden35a = si(raw.get('B25070_008E'))
            burden35b = si(raw.get('B25070_009E'))
            burden35c = si(raw.get('B25070_010E'))

            # Compute percentages that mirror DP-series fields
            # ACS 2023: DP04_0046PE = owner %, DP04_0047PE = renter % (not swapped)
            owner_pct = round(owner / occ * 100, 1) if (occ and owner is not None) else None
            renter_pct = round(renter / occ * 100, 1) if (occ and renter is not None) else None

            # Aggregate structure "20+" for DP04_0013E (20–49 + 50+)
            s20_49 = si(raw.get('B25024_008E'))
            s50p = si(raw.get('B25024_009E'))
            units_20p = (s20_49 or 0) + (s50p or 0) if (s20_49 is not None or s50p is not None) else None

            # GRAPI burden bins (% of renter-occupied paying rent)
            def grapi_pct(n):
                if n is None or grapi_tot is None or grapi_tot <= 0:
                    return None
                return round(n / grapi_tot * 100, 1)

            b30_34 = burden30
            burden35_total = sum(
                v for v in [burden35a, burden35b, burden35c] if v is not None
            ) if any(v is not None for v in [burden35a, burden35b, burden35c]) else None
            # Pre-compute ≥30% burdened for frontend renderHousingGapSummary (DP04_0136PE slot)
            burden30_plus = (b30_34 or 0) + (burden35_total or 0)

            # SMOCAPI owner cost burden bins → DP04_0111PE-0115PE percentages.
            # B25091_002E is the with-mortgage subtotal (SMOCAPI denominator);
            # the DP04 5-bin profile collapses B25091's 9 finer bins:
            #   <20% = _003E + _004E + _005E
            #   ≥35% = _009E + _010E + _011E
            smocapi_tot = si(raw.get('B25091_002E'))
            def _sum_or_none(vals):
                """Sum non-None values; return None if every input is None."""
                kept = [v for v in vals if v is not None]
                return sum(kept) if kept else None
            owner_lt20  = _sum_or_none([si(raw.get('B25091_003E')),
                                        si(raw.get('B25091_004E')),
                                        si(raw.get('B25091_005E'))])
            owner_20_25 = si(raw.get('B25091_006E'))
            owner_25_30 = si(raw.get('B25091_007E'))
            owner_30_35 = si(raw.get('B25091_008E'))
            owner_35p   = _sum_or_none([si(raw.get('B25091_009E')),
                                        si(raw.get('B25091_010E')),
                                        si(raw.get('B25091_011E'))])
            def smocapi_pct(n):
                if n is None or smocapi_tot is None or smocapi_tot <= 0:
                    return None
                return round(n / smocapi_tot * 100, 1)

            mapped = {
                'DP05_0001E': raw.get('B01003_001E'),
                'DP02_0001E': raw.get('B11001_001E'),
                'DP03_0062E': raw.get('B19013_001E'),
                'DP04_0001E': raw.get('B25001_001E'),
                # Tenure — ACS 2023 correct orientation: DP04_0046PE=owner %, DP04_0047PE=renter %
                'DP04_0046PE': str(owner_pct) if owner_pct is not None else None,
                'DP04_0047PE': str(renter_pct) if renter_pct is not None else None,
                'DP04_0046E': raw.get('B25003_002E'),   # owner HH count
                'DP04_0047E': raw.get('B25003_003E'),   # renter HH count (used by Housing Gap panel)
                'DP04_0089E': raw.get('B25077_001E'),
                'DP04_0134E': raw.get('B25064_001E'),
                # Structure type — ACS 2023 codes: DP04_0007E=1-unit detached … DP04_0014E=mobile home
                # (In older ACS this section started at DP04_0003E; it shifted to DP04_0007E in 2023)
                'DP04_0007E': raw.get('B25024_002E'),   # 1-unit detached
                'DP04_0008E': raw.get('B25024_003E'),   # 1-unit attached
                'DP04_0009E': raw.get('B25024_004E'),   # 2 units
                'DP04_0010E': raw.get('B25024_005E'),   # 3-4 units
                'DP04_0011E': raw.get('B25024_006E'),   # 5-9 units
                'DP04_0012E': raw.get('B25024_007E'),   # 10-19 units
                'DP04_0013E': str(units_20p) if units_20p is not None else None,  # 20+ units
                'DP04_0014E': raw.get('B25024_010E'),   # mobile home
                # GRAPI — store pre-computed ≥30% in DP04_0136PE slot (frontend reads this as cost-burdened %)
                # DP04_0141PE = 30–34.9% bin, DP04_0142PE = 35%+ bin
                'DP04_0136PE': str(grapi_pct(burden30_plus)) if grapi_tot else None,   # ≥30% burdened
                'DP04_0141PE': str(grapi_pct(b30_34)) if b30_34 is not None else None,  # 30–34.9%
                'DP04_0142PE': str(grapi_pct(burden35_total)) if burden35_total is not None else None,  # 35%+
                # SMOCAPI owner cost burden percentages (mortgage-paying owners only)
                'DP04_0111PE': str(smocapi_pct(owner_lt20))  if owner_lt20  is not None else None,  # <20%
                'DP04_0112PE': str(smocapi_pct(owner_20_25)) if owner_20_25 is not None else None,  # 20–25%
                'DP04_0113PE': str(smocapi_pct(owner_25_30)) if owner_25_30 is not None else None,  # 25–30%
                'DP04_0114PE': str(smocapi_pct(owner_30_35)) if owner_30_35 is not None else None,  # 30–35%
                'DP04_0115PE': str(smocapi_pct(owner_35p))   if owner_35p   is not None else None,  # 35%+
                # Raw B25070 counts for the rent-burden household counts and
                # the HUD 50% severe line (see _fetch_rent_burden_counts).
                **{k: raw.get(k) for k in B25070_COUNT_VARS},
                '_b25070Year': str(year),
                '_b25070Series': 'acs5',
                'NAME': raw.get('NAME'),
                '_acsYear': str(year),
                '_acsSeries': 'acs5',
            }
            return mapped

    print(f"⚠ {geo_type}:{geoid}: ACS5 B-series also failed (tried years {years_to_try})", file=sys.stderr)
    return None


def fetch_acs_profile(geo_type: str, geoid: str) -> dict | None:
    """Fetch ACS profile with fallback chain: ACS1/profile → ACS5/profile.
    For CDPs, adds ACS 5-year B-series as a final fallback.

    ACS variable code notes (verified against ACS 5-year 2023 variable list):
    - DP04_0046PE = Owner-occupied %  (DP04_0047PE = Renter-occupied %)
    - Structure type starts at DP04_0007E in ACS 2023 (older years had it at DP04_0003E)
    - GRAPI bins: DP04_0137PE (<15%) … DP04_0142PE (≥35%). DP04_0143–0146 do not exist
      in ACS 2023 and cause HTTP 400 for the entire request if included.
    """
    # Two batches because the Census /profile endpoint caps each request
    # at 50 variables. Batch A is the historical bare-minimum set; batch B
    # was added 2026-05-16 to pre-bake the income / age-of-housing /
    # bedroom-mix codes that the JS-side fetchAcsExtended runs at page
    # load (chartIncomeDistribution / chartHousingAge / chartBedroomMix
    # previously rendered empty whenever the Census API was unreachable,
    # since their fields weren't in the cached summary).
    vars_a = [
        'DP05_0001E',   # Total population
        'DP03_0062E',   # Median household income
        'DP04_0001E',   # Total housing units
        # Housing tenure (ACS 2023: DP04_0046PE=owner %, DP04_0047PE=renter %)
        'DP04_0046PE',  # Owner-occupied %
        'DP04_0047PE',  # Renter-occupied %
        'DP04_0046E',   # Owner-occupied count -- MUST stay in this batch, see vars_c note
        'DP04_0047E',   # Renter-occupied count (used by renderHousingGapSummary)
        'DP04_0089E',   # Median home value (owner)
        'DP04_0134E',   # Median gross rent
        # Occupancy/vacancy (DP04_0003E–0005E in ACS 2023 = vacant HH, homeowner vac rate, rental vac rate)
        'DP04_0005E',   # Rental vacancy rate
        # Structure type (ACS 2023: DP04_0007E = 1-unit detached … DP04_0014E = mobile home)
        # In older ACS years this section started at DP04_0003E; it now starts at DP04_0007E
        'DP04_0007E','DP04_0008E','DP04_0009E','DP04_0010E',
        'DP04_0011E','DP04_0012E','DP04_0013E','DP04_0014E',
        # GRAPI rent burden bins (ACS 2023 confirmed codes; DP04_0144–0146PE do not exist)
        # DP04_0137PE=<15%, DP04_0138PE=15–19.9%, DP04_0139PE=20–24.9%, DP04_0140PE=25–29.9%
        # DP04_0141PE=30–34.9%, DP04_0142PE=35%+
        'DP04_0137PE','DP04_0138PE','DP04_0139PE','DP04_0140PE',
        'DP04_0141PE','DP04_0142PE',
        'NAME',
    ]
    vars_b = [
        # Income brackets (DP03 — renderIncomeDistribution).
        # ACS 2023: DP03_0052E (<$10k) … DP03_0060E ($200k+)
        'DP03_0052E','DP03_0053E','DP03_0054E','DP03_0055E',
        'DP03_0056E','DP03_0057E','DP03_0058E','DP03_0059E','DP03_0060E','DP03_0061E',
        # Year structure built (DP04 — renderHousingAgeChart).
        # ACS 2023: DP04_0017E (2020+) … DP04_0026E (pre-1940)
        'DP04_0017E','DP04_0018E','DP04_0019E','DP04_0020E','DP04_0021E',
        'DP04_0022E','DP04_0023E','DP04_0024E','DP04_0025E','DP04_0026E',
        # Year structure built percentages used by the regional comparison digest.
        'DP04_0023PE','DP04_0024PE','DP04_0025PE','DP04_0026PE',
        # Bedroom mix (DP04 — renderBedroomMixChart).
        # ACS 2023: DP04_0039E (no BR) … DP04_0044E (5+ BR)
        'DP04_0039E','DP04_0040E','DP04_0041E','DP04_0042E','DP04_0043E','DP04_0044E',
        # Owner cost burden / SMOCAPI bins (DP04 — renderOwnerCostBurdenChart).
        # ACS 2023: DP04_0111PE=<20%, DP04_0112PE=20-25%, DP04_0113PE=25-30%,
        # DP04_0114PE=30-35%, DP04_0115PE=35%+. Cost-burdened = 0114PE + 0115PE.
        # Without these in the cache, the Owner Housing Cost Burden chart
        # shows "data not available" for every cached geography (548 files)
        # since the live-fetch fallback only fires on cache miss.
        'DP04_0111PE','DP04_0112PE','DP04_0113PE','DP04_0114PE','DP04_0115PE',
        'NAME',
    ]
    vars_c = [
        # Additional cached profile variables used by HNA renderers and
        # formerly fetched live by fetchAcsExtended when a cached summary
        # was missing them. Keep this optional, like batch B, so one
        # unavailable supplement does not prevent a useful summary.
        # DP04_0046E moved to vars_a on 2026-09-11. It lived here, in an
        # explicitly OPTIONAL batch, while its twin DP04_0047E and both tenure
        # percentages lived in the required batch -- so the two halves of one
        # tenure pair were fetched in separate requests that resolve
        # independently. When they disagreed the record shipped internally
        # inconsistent: 0837875 had owner=294 against renter=135 and a
        # published 35% renter share, which implies owner=251. The
        # CONSISTENCY_GROUPS guard in _merge_preserve_summary only catches a
        # member coming back None; it cannot catch two successful fetches
        # disagreeing. Keeping the pair in one batch is what prevents that.
        'DP04_0002E','DP04_0003E',
        # Owner-occupied home value distribution (DP04_0080E denominator;
        # 0081E-0088E brackets).
        'DP04_0080E','DP04_0081E','DP04_0082E','DP04_0083E','DP04_0084E',
        'DP04_0085E','DP04_0086E','DP04_0087E','DP04_0088E',
        'NAME',
    ]
    vars_d = [
        # Household composition, educational attainment, occupation,
        # labor-force status, race, ethnicity, and senior/disability
        # variables used by the HNA extended panels.
        'DP02_0001E','DP02_0002E','DP02_0004E','DP02_0006E','DP02_0007E',
        'DP02_0008E','DP02_0010E','DP02_0011E','DP02_0012E','DP02_0014E',
        'DP02_0015E','DP02_0016E','DP02_0017E','DP02_0072E',
        'DP02_0059E','DP02_0060E','DP02_0061E','DP02_0062E','DP02_0063E',
        'DP02_0064E','DP02_0065E','DP02_0066E','DP02_0067E','DP02_0068E',
        'DP03_0027E','DP03_0028E','DP03_0029E','DP03_0030E','DP03_0031E',
        'DP03_0002E','DP03_0005E','DP03_0007E',
        'DP05_0016E','DP05_0017E','DP05_0019E','DP05_0024E','DP05_0029E',
        'DP05_0033E','DP05_0035E','DP05_0037E','DP05_0045E','DP05_0053E',
        'DP05_0061E','DP05_0069E','DP05_0074E','DP05_0090E','DP05_0096E',
        'NAME',
    ]
    # Single var_list kept for backward-compat with downstream call sites
    # that still grep "vars_" — concatenated only after all batches run.
    vars_ = vars_a + [v for batch in (vars_b, vars_c, vars_d) for v in batch if v not in vars_a]
    # Every field this build asks for, so a summary that changes series can
    # tell this build's fields (never carried across) from a backfill's.
    PROFILE_REQUESTED_VARS.update(vars_)

    def build_url(year: int, endpoint: str, series: str, batch_vars: list[str]) -> str:
        base = f'https://api.census.gov/data/{year}/acs/{series}/{endpoint}'
        if geo_type == 'county':
            for_ = f"county:{geoid[-3:]}"
        elif geo_type == 'place':
            for_ = f"place:{geoid[2:]}"
        else:
            for_ = f"place:{geoid[2:]}"
        key = census_key()
        # Build the query string manually to preserve literal colons in the
        # Census API geography parameters (for= and in=).  urllib.parse.urlencode
        # encodes ':' as '%3A', which the Census API does not decode, causing it
        # to report "ambiguous geography" errors for county-level queries.
        # Translate to this vintage's variable numbers — see #1567. Unaliased
        # names pass through unchanged, so this is a no-op for 118 of 119.
        wire_vars = [profile_var_for_year(v, year) for v in batch_vars]
        qs = f"get={','.join(wire_vars)}&for={for_}&in=state:{STATE_FIPS_CO}"
        if key:
            qs += f"&key={urllib.parse.quote(key, safe='')}"
        return f"{base}?{qs}"

    def _fetch_from(year: int, series: str, batch_vars: list[str]) -> dict | None:
        url = build_url(year, 'profile', series, batch_vars)
        result = http_get_json(url)
        # A transport error or 408/429/5xx is not "this year has no row": on
        # 2026-10-24 five small places (Olathe, Oak Creek, Nucla, Redstone,
        # Roxborough Park) lost a 2024 request to "Network is unreachable" and
        # were silently stamped with the 2022/2023 profile. Wait and ask the
        # same year again before the caller moves to an older vintage.
        for pause in TRANSIENT_RETRY_PAUSES:
            if result is not None or not _is_transient_status(getattr(_HTTP_LAST, 'status', 200)):
                break
            print(f"ℹ ACS profile {geo_type}:{geoid} {series} {year}: transient failure, retrying in {pause}s", file=sys.stderr)
            time.sleep(pause)
            result = http_get_json(url)
        if not (result and len(result) > 1):
            return None
        # Key by the canonical name so the cache shape — and every client
        # reading it — is identical whichever year answered.
        return {
            canonical_profile_var(result[0][i], year): result[1][i]
            for i in range(len(result[0]))
        }

    def _fetch_batch(batch_vars: list[str], first: tuple[int, str] | None = None
                     ) -> tuple[dict, tuple[int, str]] | None:
        """Try ACS1/profile → ACS5/profile for each year in the fallback window,
        after `first` (batch A's source) when given, so every batch comes from
        the year and series the profile is stamped with whenever it can.
        Returns ({var: value}, (year, series)) on first success, None if all
        attempts fail."""
        if first is not None:
            values = _fetch_from(first[0], first[1], batch_vars)
            if values is not None:
                return values, first
        for year, series in attempts:
            values = _fetch_from(year, series, batch_vars)
            if values is not None:
                if (year, series) != attempts[0]:
                    print(f"ℹ ACS profile {geo_type}:{geoid} batch resolved via {series}/profile year={year}", file=sys.stderr)
                return values, (year, series)
        return None

    # The 5-year only by default, newest first; see acs_attempts() and
    # acs_include_1year(). ACS1_START_YEAR, ACS_START_YEAR and ACS_FALLBACK_YEARS
    # set the window.
    attempts = acs_attempts()
    years_to_try = sorted({y for y, _ in attempts}, reverse=True)

    # Batch A is the historical mandatory set; without it we can't build a
    # useful summary at all. Batch B is the income / housing-age / bedroom-
    # mix supplement — a partial summary (A but not B) is still valuable,
    # so don't block on B failing.
    merged: dict = {}
    got_a = _fetch_batch(vars_a)
    if got_a is None:
        print(f"⚠ Could not fetch ACS profile (batch A) for {geo_type}:{geoid} (tried years {years_to_try})", file=sys.stderr)
        # ACS profile/subject tables may fail for some geographies and ACS years
        # (e.g. CDPs not in profile tables; DP variable numbering can shift between
        # releases).  Fall back to ACS 5-year B-series which covers all geography
        # types and uses stable variable codes.
        print(f"ℹ {geo_type}:{geoid}: attempting ACS5 B-series fallback", file=sys.stderr)
        return _fetch_acs5_b_series(geo_type, geoid)
    a, source = got_a
    merged.update(a)
    # The stamp is where batch A came from: the ACS 1-year for a geography of
    # 65,000 or more, the 5-year otherwise. Before 2026-10-18 nothing here
    # stamped it, so the extended backfill's "acs5" stood on 33 geographies
    # whose figures are 1-year. It covers the profile batches this function
    # fetches, which ask batch A's source first and log any that could not
    # come from it. The B-series tenure/race supplement (B25003, B25075,
    # stamped _acs5DetailYear) and the fields only
    # backfill_hna_extended_acs_cache.mjs fetches (overcrowding's DP04_0076E,
    # 0078E, 0079E; stamped _acs5BackfillYear when it writes them) are 5-year
    # whatever it says, and build_jurisdiction_metrics_digest.mjs labels
    # their metrics from those stamps.
    merged['_acsYear'] = str(source[0])
    merged['_acsSeries'] = source[1]
    if source[1] == 'acs1':
        # The 5-year twin of batch A, same year, so a builder that must compare
        # like with like (scripts/build_acs_rent_co.py) has the 5-year figure.
        # The 5-year for the 1-year's own year may not be out yet (the 2025
        # 1-year lands two months before the 2021-25 5-year), so take the
        # newest 5-year at or before it and stamp the year it really is.
        twin, twin_year = None, None
        for year, series in attempts:
            if series != 'acs5' or year > source[0]:
                continue
            # DP02_0001E (households) rides along so the place projection
            # (build_place_projections.py) can divide 5-year households by
            # 5-year households (owner decision 2026-11-03).
            twin = _fetch_from(year, 'acs5', vars_a + ['DP02_0001E'])
            if twin is not None:
                twin_year = year
                break
        if twin is not None:
            merged['_acs5Profile'] = {**twin, '_acsYear': str(twin_year), '_acsSeries': 'acs5'}
        else:
            print(f"⚠ ACS 5-year twin of batch A for {geo_type}:{geoid} unavailable", file=sys.stderr)

    def _note_source(label: str, got_source: tuple[int, str]) -> None:
        if got_source != source:
            print(f"⚠ ACS profile batch {label} for {geo_type}:{geoid} came from "
                  f"{got_source[1]} {got_source[0]}, not the stamped {source[1]} {source[0]}",
                  file=sys.stderr)

    got_b = _fetch_batch(vars_b, source)
    b = None
    if got_b is not None:
        b, b_source = got_b
        _note_source('B', b_source)
    if b is not None:
        # Preserve earlier-batch values on conflicting keys (NAME, etc.).
        for k, v in b.items():
            merged.setdefault(k, v)
    else:
        print(f"ℹ ACS profile (batch B) for {geo_type}:{geoid} unavailable — income / housing-age / bedroom-mix cards will fall back to live fetch", file=sys.stderr)

    supplements = [
        ('C', vars_c, 'home-value distribution and tenure-count supplements'),
        ('D', vars_d, 'household composition / occupation / labor-force / race / education panels'),
    ]
    for label, batch_vars, description in supplements:
        got = _fetch_batch(batch_vars, source)
        supplement = None
        if got is not None:
            supplement, got_source = got
            _note_source(label, got_source)
        if supplement is not None:
            # Preserve earlier-batch values on conflicting keys (NAME, etc.).
            for k, v in supplement.items():
                merged.setdefault(k, v)
        else:
            print(f"ℹ ACS profile (batch {label}) for {geo_type}:{geoid} unavailable — {description} will fall back to live fetch", file=sys.stderr)

    # Rent-burden counts from the same release as the stamped profile, so the
    # ≥50% share and household counts match DP04_0141PE/0142PE's period.
    burden_counts = _fetch_rent_burden_counts(geo_type, geoid, source[0], source[1])
    if burden_counts is not None:
        merged.update(burden_counts)
    else:
        print(f"ℹ ACS B25070 rent-burden counts for {geo_type}:{geoid} {source[1]} {source[0]} unavailable — "
              "the page withholds burdened household counts and the 50% share", file=sys.stderr)
    twin_profile = merged.get('_acs5Profile')
    if twin_profile is not None:
        twin_counts = _fetch_rent_burden_counts(
            geo_type, geoid, int(twin_profile['_acsYear']), 'acs5')
        if twin_counts is not None:
            twin_profile.update(twin_counts)

    detail_tenure = _acs5_detail_tenure_for_geo(
        geo_type, geoid, [y for y, series in attempts if series == 'acs5'])
    if detail_tenure is not None:
        for k, v in detail_tenure.items():
            merged.setdefault(k, v)
    else:
        print(f"ℹ ACS detail tenure/race supplement for {geo_type}:{geoid} unavailable — regional BIPOC households will be unavailable", file=sys.stderr)
    return merged


def fetch_acs_s0801(geo_type: str, geoid: str) -> dict | None:
    """Fetch ACS S0801 with fallback: ACS1/subject → ACS5/subject."""
    vars_ = [
        'S0801_C01_001E',  # Workers 16+ (count)
        'S0801_C01_002E',  # Car/truck/van total parent (drove-alone + carpooled, %)
        'S0801_C01_003E',  # Drove alone (%)
        'S0801_C01_004E',  # Carpooled (%)
        # 005-008 are carpool sizes and workers per vehicle, not other modes.
        'S0801_C01_009E',  # Public transportation (%)
        'S0801_C01_010E',  # Walked (%)
        'S0801_C01_011E',  # Bicycle (%)
        'S0801_C01_012E',  # Taxi or ride-hailing, motorcycle, or other means (%)
        'S0801_C01_013E',  # Worked from home (%)
        'S0801_C01_046E',  # Mean travel time to work (minutes)
        'NAME'
    ]

    def build_url(year: int, endpoint: str, series: str = 'acs1') -> str:
        base = f'https://api.census.gov/data/{year}/acs/{series}/{endpoint}'
        if geo_type == 'county':
            for_ = f"county:{geoid[-3:]}"
        elif geo_type == 'place':
            for_ = f"place:{geoid[2:]}"
        else:
            for_ = f"place:{geoid[2:]}"
        key = census_key()
        # Build the query string manually to preserve literal colons in the
        # Census API geography parameters (for= and in=).  urllib.parse.urlencode
        # encodes ':' as '%3A', which the Census API does not decode, causing it
        # to report "ambiguous geography" errors for county-level queries.
        qs = f"get={','.join(vars_)}&for={for_}&in=state:{STATE_FIPS_CO}"
        if key:
            qs += f"&key={urllib.parse.quote(key, safe='')}"
        return f"{base}?{qs}"

    # The 5-year only by default, newest first; see acs_attempts().
    attempts = acs_attempts()
    years_to_try = sorted({y for y, _ in attempts}, reverse=True)

    for year, series in attempts:
        if series == 'acs5':
            print(f"ℹ Trying ACS5/subject {year} for {geo_type}:{geoid}", file=sys.stderr)
        result = http_get_json(build_url(year, 'subject', series))
        if result and len(result) > 1:
            if series == 'acs1' and (year, series) != attempts[0]:
                print(f"ℹ Using ACS1/subject {year} for {geo_type}:{geoid}", file=sys.stderr)
            data = {result[0][i]: result[1][i] for i in range(len(result[0]))}
            # Record which vintage and series were actually used (commuting reliability).
            data['_acsYear'] = year
            data['_acsSeries'] = series
            return data

    print(f"⚠ Could not fetch ACS S0801 for {geo_type}:{geoid} (tried years {years_to_try})", file=sys.stderr)
    return None


def fetch_acs_b08301(geo_type: str, geoid: str) -> dict | None:
    """Fetch ACS B08301 (Means of Transportation to Work) with ACS1→ACS5 fallback.

    Returns a normalised dict with keys:
        drive, carpool, transit, walk, bike, work_from_home, other, total
    Each value is an integer worker count, or None when the Census response
    leaves it blank or annotated (a negative value). A missing count is never
    written as a measured zero. A response with no usable total is skipped so
    the next vintage or series is tried.
    """
    # B08301 variable mapping:
    #   B08301_001E – Total workers 16+
    #   B08301_003E – Drove alone
    #   B08301_004E – Carpooled
    #   B08301_010E – Public transit (excl. taxicab)
    #   B08301_018E – Bicycle
    #   B08301_019E – Walked
    #   B08301_016E – Taxi or ride-hailing services
    #   B08301_017E – Motorcycle
    #   B08301_020E – Other means
    #   B08301_021E – Worked from home
    vars_ = [
        'B08301_001E',  # Total
        'B08301_003E',  # Drove alone
        'B08301_004E',  # Carpooled
        'B08301_010E',  # Public transit
        'B08301_018E',  # Bicycle
        'B08301_019E',  # Walked
        'B08301_016E',  # Taxi or ride-hailing
        'B08301_017E',  # Motorcycle
        'B08301_020E',  # Other means
        'B08301_021E',  # Worked from home
        'NAME',
    ]

    def build_url(year: int, series: str = 'acs1') -> str:
        base = f'https://api.census.gov/data/{year}/acs/{series}'
        if geo_type == 'county':
            for_ = f"county:{geoid[-3:]}"
            in_ = f"state:{STATE_FIPS_CO}"
        elif geo_type in ('place', 'cdp'):
            for_ = f"place:{geoid[2:]}"
            in_ = f"state:{STATE_FIPS_CO}"
        else:
            for_ = f"state:{STATE_FIPS_CO}"
            in_ = None
        key = census_key()
        qs = f"get={','.join(vars_)}&for={for_}"
        if in_:
            qs += f"&in={in_}"
        if key:
            qs += f"&key={urllib.parse.quote(key, safe='')}"
        return f"{base}?{qs}"

    def _count(row: dict, key: str) -> int | None:
        # Census marks unavailable estimates with null or a negative annotation
        # value (-1, -666666666, ...). Those are unknown, not zero workers.
        try:
            v = row.get(key)
            n = int(v) if v is not None else None
        except (TypeError, ValueError):
            return None
        return n if n is not None and n >= 0 else None

    raw = None
    used = None
    for year, series in acs_attempts():
        result = http_get_json(build_url(year, series))
        if result and len(result) > 1:
            row = {result[0][i]: result[1][i] for i in range(len(result[0]))}
            if not _count(row, 'B08301_001E'):
                # No usable worker total: this response cannot give shares, so
                # try the next vintage or series instead of keeping it.
                continue
            raw = row
            used = (year, series)
            break

    if not raw:
        print(f"⚠ Could not fetch ACS B08301 for {geo_type}:{geoid}", file=sys.stderr)
        return None

    def _int(key: str) -> int | None:
        return _count(raw, key)

    other_parts = [_int('B08301_016E'), _int('B08301_017E'), _int('B08301_020E')]

    return {
        'total':          _int('B08301_001E'),
        'drive':          _int('B08301_003E'),
        'carpool':        _int('B08301_004E'),
        'transit':        _int('B08301_010E'),
        'bike':           _int('B08301_018E'),
        'walk':           _int('B08301_019E'),
        # Taxi and motorcycle are their own B08301 lines; 'other' carries them
        # with other means so the seven modes add to the total.
        'other':          None if None in other_parts else sum(other_parts),
        'work_from_home': _int('B08301_021E'),
        '_acsYear': used[0],
        '_acsSeries': used[1],
    }


def _run_diagnostics(geo_type: str, geoid: str) -> None:
    """Run ACS diagnostics and log results when all fetch attempts fail."""
    if _acs_diag is None:
        print("⚠ acs_debug_tools not available; skipping diagnostics", file=sys.stderr)
        return
    log_path = OUT['acs_debug_log']
    print(f"ℹ Running ACS diagnostics for {geo_type}:{geoid} → {log_path}", file=sys.stderr)
    result = _acs_diag.run_acs_diagnostics(geo_type, geoid, log_path)
    if result['success']:
        print(f"ℹ Diagnostics found working endpoint: {result['source']}", file=sys.stderr)
    else:
        print(
            f"⚠ ACS diagnostics: all endpoints failed for {geo_type}:{geoid}. "
            f"Log written to {log_path}",
            file=sys.stderr,
        )


# Filled by fetch_acs_profile with every profile field it requests.
PROFILE_REQUESTED_VARS: set[str] = set()


def _endpoint_series(url) -> str | None:
    """'acs1' or 'acs5' from a Census API endpoint such as .../2024/acs/acs5."""
    m = re.search(r'/acs/(acs[15])(?:/|$)', str(url or ''))
    return m.group(1) if m else None


def _merge_preserve_summary(out_path: str, payload: dict) -> tuple[dict, int, bool]:
    """Never let a rebuild replace good data with nulls.

    Two failure modes both surfaced in the 2026-07-05 incident (reverted in
    5ce4be764): (a) transient per-batch fetch failures wrote None over real
    values, and (b) a from-scratch rebuild dropped every variable owned by
    the backfill scripts (e.g. DP04_0078/0079E overcrowding inputs from
    backfill_hna_extended_acs_cache.mjs), because those vars are not in this
    script's fetch lists at all.

    Merge rule, per ACS section: any key whose existing on-disk value is
    non-null and whose freshly fetched value is null/missing keeps the old
    value. Returns (payload, fields_preserved, core_regression) where
    core_regression=True means batch-A-level fields (households, income,
    units) had to be rescued — the signature of a fetch failure rather than
    a backfill-owned variable.
    """
    CORE_FIELDS = ('DP02_0001E', 'DP03_0062E', 'DP04_0001E')
    # Fields that only mean anything together. Preserving one member of a group
    # while a sibling refreshes yields a record that is internally inconsistent:
    # on 2026-09-10 Kit Carson kept DP04_0046E=82 (owner) from the prior vintage
    # while DP04_0047E refreshed 33 -> 27, so the counts implied a 24.8% renter
    # share while the refreshed DP04_0047PE said 27.0%. The tenure anchor in
    # build_place_chas.py reads the counts, place-chas-tenure-anchor.test.js
    # checks them against the percent, and the mismatch failed test:ci.
    # Preserve or refresh each group whole -- an internally consistent older
    # snapshot beats a mixed-vintage one.
    CONSISTENCY_GROUPS = (
        ('DP04_0046E', 'DP04_0047E', 'DP04_0046PE', 'DP04_0047PE'),  # housing tenure
        (*B25070_COUNT_VARS, '_b25070Year', '_b25070Series'),  # rent-burden counts
    )
    if not os.path.exists(out_path):
        return payload, 0, False
    try:
        with open(out_path, 'r', encoding='utf-8') as f:
            existing = json.load(f)
    except Exception:
        return payload, 0, False

    preserved = 0
    core_regression = False
    for section in ('acsProfile', 'acsS0801', 'acsB08301', 'acs5Profile'):
        old_sec = existing.get(section)
        new_sec = payload.get(section)
        if not isinstance(old_sec, dict):
            continue
        if section == 'acsB08301' and not (
                isinstance(old_sec.get('total'), (int, float)) and old_sec['total'] > 0):
            # A commuting section with no worker total gives no shares, and
            # fetch_acs_b08301() now refuses one. Carrying it kept 15 tiny
            # places at all-zero counts through every rebuild (audit
            # 2026-11-03, still there after run 42462951013); leave it null.
            continue
        if not isinstance(new_sec, dict) or not any(
            v is not None for k, v in new_sec.items() if not str(k).startswith('_')
        ):
            # Whole section lost — keep the previous one intact.
            n = sum(1 for v in old_sec.values() if v is not None)
            if n:
                payload[section] = old_sec
                preserved += n
                if section == 'acsProfile':
                    core_regression = True
            continue
        # The 5-year twin is one source by definition: a field from another
        # year would sit under this one's stamp, and the rent file would take
        # it as 2020-2024. Its fields are kept only from the same year.
        if section == 'acs5Profile' and (
                str(old_sec.get('_acsYear')), old_sec.get('_acsSeries')) != (
                str(new_sec.get('_acsYear')), new_sec.get('_acsSeries')):
            continue
        # A section that changed series (the 1-year replaced by the 5-year)
        # keeps nothing this build asked for from the old one: a 1-year value
        # under a 5-year stamp is the mixed vintage this build exists to
        # prevent. Fields this build never asks for (absent from the new
        # section, such as the extended backfill's overcrowding counts) were
        # written by that 5-year backfill, so they and its stamp carry over.
        old_series, new_series = old_sec.get('_acsSeries'), new_sec.get('_acsSeries')
        if section == 'acsB08301':
            # B08301 carries no stamp of its own; its series is in the source endpoint.
            old_series = _endpoint_series((existing.get('source') or {}).get('acs_b08301_endpoint'))
            new_series = _endpoint_series((payload.get('source') or {}).get('acs_b08301_endpoint'))
        if old_series and new_series and old_series != new_series:
            # Only the profile has backfilled fields. A field this build asks
            # for is never carried, even when its batch failed and left it
            # out of the response; nor are the rent-burden counts.
            if section != 'acsProfile':
                continue
            for k, v in old_sec.items():
                if v is None or k in new_sec:
                    continue
                if k in PROFILE_REQUESTED_VARS or k in B25070_COUNT_VARS:
                    continue
                if k.startswith('_') and k != '_acs5BackfillYear':
                    continue
                new_sec[k] = v
                preserved += 1
            continue
        # Whole-group preservation first, so a partial refresh cannot mix
        # vintages inside a group.
        for group in CONSISTENCY_GROUPS:
            in_old = [k for k in group if old_sec.get(k) is not None]
            if not in_old:
                continue
            missing_new = [k for k in group if new_sec.get(k) is None]
            if not missing_new:
                continue          # fully refreshed — leave the new values alone
            for k in in_old:      # partially refreshed — revert the whole group
                if new_sec.get(k) != old_sec.get(k):
                    new_sec[k] = old_sec[k]
                    preserved += 1
                    if k in CORE_FIELDS:
                        core_regression = True

        # A profile field the fresh fetch answered with Census's "not available"
        # code (key present, value None) is the answer for this year, not a lost
        # batch: a value from another year is not kept under this year's stamp,
        # the rule the 5-year twin already follows. A failed batch leaves its
        # keys out and is still kept. Until 17 Dec 2026 Cope, Copper Mountain,
        # Comanche Creek and Echo Hills showed their 2019-2023 median income as
        # 2020-2024 (Codex CX-54); twenty places in the same position already
        # read unavailable.
        other_year = section == 'acsProfile' and (
            str(old_sec.get('_acsYear')), old_sec.get('_acsSeries')) != (
            str(new_sec.get('_acsYear')), new_sec.get('_acsSeries'))
        for k, v in old_sec.items():
            if v is None:
                continue
            if other_year and k in new_sec and new_sec[k] is None and not k.startswith('_'):
                continue
            if new_sec.get(k) is None:
                new_sec[k] = v
                preserved += 1
                if k in CORE_FIELDS:
                    core_regression = True
    # Overcrowding's inputs (DP04_0076E/0078E/0079E) come only from the
    # extended backfill, from the 5-year, and this build keeps them from disk.
    # Until 2026-10-18 nothing else stamped a profile, so the backfill's own
    # _acsYear/_acsSeries is their year; this build now writes its own source
    # there. Carry that year across once, as _acs5BackfillYear (which the
    # backfill writes itself from now on), so a later profile year cannot
    # relabel figures that were not refetched.
    new_prof, old_prof = payload.get('acsProfile'), existing.get('acsProfile')
    if (isinstance(new_prof, dict) and isinstance(old_prof, dict)
            and new_prof.get('_acs5BackfillYear') is None
            and old_prof.get('_acs5BackfillYear') is None
            and old_prof.get('_acsSeries') == 'acs5' and old_prof.get('_acsYear')
            and new_prof.get('DP04_0076E') is not None
            and new_prof.get('DP04_0076E') == old_prof.get('DP04_0076E')):
        new_prof['_acs5BackfillYear'] = str(old_prof['_acsYear'])
    if preserved:
        payload.setdefault('source', {})['merge_preserved_fields'] = preserved
    return payload, preserved, core_regression


def _fetch_summary_components(g: dict) -> tuple[dict | None, dict | None, dict | None, Exception | None]:
    """Fetch the three ACS inputs for one geography without writing files.

    Keeping writes in the caller means out-of-order network completion can
    never change output order or merge-preserve behavior.
    """
    geo_type = g['type']
    geoid = g['geoid']
    try:
        return (
            fetch_acs_profile(geo_type, geoid),
            fetch_acs_s0801(geo_type, geoid),
            fetch_acs_b08301(geo_type, geoid),
            None,
        )
    except Exception as exc:
        return (None, None, None, exc)


def build_summary_cache(max_workers: int | None = None):
    # Build the full list of geographies to cache: FEATURED first, then all
    # counties, places, and CDPs from geo-config that are not already covered.
    all_geos: list[dict] = list(FEATURED)
    featured_geoids = {g['geoid'] for g in FEATURED}

    try:
        with open(OUT['geo_config'], 'r', encoding='utf-8') as _f:
            gc = json.load(_f)
        for c in gc.get('counties', []):
            if c['geoid'] not in featured_geoids:
                all_geos.append({'type': 'county', 'geoid': c['geoid'], 'label': c['label']})
        for p in gc.get('places', []):
            if p['geoid'] not in featured_geoids:
                entry: dict = {'type': 'place', 'geoid': p['geoid'], 'label': p['label']}
                if p.get('containingCounty'):
                    entry['containingCounty'] = p['containingCounty']
                all_geos.append(entry)
        for cdp in gc.get('cdps', []):
            if cdp['geoid'] not in featured_geoids:
                entry = {'type': 'cdp', 'geoid': cdp['geoid'], 'label': cdp['label']}
                if cdp.get('containingCounty'):
                    entry['containingCounty'] = cdp['containingCounty']
                all_geos.append(entry)
    except Exception as e:
        print(f"ℹ build_summary_cache: could not load geo-config ({e}); caching featured geos only", file=sys.stderr)

    start_year = acs1_start_year() if acs_include_1year() else acs_start_year()
    default_series = 'acs1' if acs_include_1year() else 'acs5'
    workers = acs_fetch_workers() if max_workers is None else max_workers
    if workers <= 0:
        raise ValueError(f"max_workers must be positive, got {workers}")
    print(
        f"── ACS summary fetch plan: {len(all_geos)} geographies, "
        f"{workers} worker(s), {acs_http_timeout_seconds()}s request timeout ──"
    )
    geos_written = 0
    geos_preserved = 0
    core_regression_geos = 0
    total_fields_preserved = 0
    diagnostics_pending: list[tuple[str, str]] = []
    fetch_started = time.monotonic()
    with ThreadPoolExecutor(max_workers=workers, thread_name_prefix='hna-acs') as executor:
        # executor.map yields in all_geos order even when requests finish out
        # of order. Serial (workers=1) and concurrent runs therefore pass the
        # same values through the same deterministic write path.
        fetched = executor.map(_fetch_summary_components, all_geos)
        for g, (acs_profile, acs_s0801, acs_b08301, fetch_error) in zip(all_geos, fetched):
            geoid = g['geoid']
            geo_type = g['type']
            out_path = os.path.join(OUT['summary_dir'], f"{geoid}.json")
            try:
                if fetch_error is not None:
                    raise fetch_error
                if acs_profile is None and acs_s0801 is None:
                    print(f"⚠ summary {geo_type}:{geoid}: no ACS data available – diagnostics queued", file=sys.stderr)
                    diagnostics_pending.append((geo_type, geoid))
                    continue
                if acs_profile is None:
                    print(f"⚠ summary {geo_type}:{geoid}: ACS profile missing; writing partial summary", file=sys.stderr)
                if acs_s0801 is None:
                    print(f"⚠ summary {geo_type}:{geoid}: ACS S0801 missing; writing partial summary", file=sys.stderr)
                # Derive actually-used series/year for source endpoint accuracy
                # (commuting reliability: the endpoint should reflect the data truly used).
                s0801_year = (acs_s0801 or {}).get('_acsYear', start_year)
                s0801_series = (acs_s0801 or {}).get('_acsSeries', default_series)
                acs5_twin = (acs_profile or {}).pop('_acs5Profile', None)
                # The B08301 stamps describe the endpoint; the section itself
                # stays the seven mode counts and the total.
                b08301_year = (acs_b08301 or {}).pop('_acsYear', start_year)
                b08301_series = (acs_b08301 or {}).pop('_acsSeries', default_series)
                profile_year = (acs_profile or {}).get('_acsYear') or start_year
                profile_series = (acs_profile or {}).get('_acsSeries') or default_series
                payload = {
                    'updated': utc_now_z(),
                    'geo': g,
                    'acsProfile': normalize_acs_dict(acs_profile),
                    'acsS0801': normalize_acs_dict(acs_s0801),
                    'acsB08301': normalize_acs_dict(acs_b08301),
                    'source': {
                        'acs_profile_endpoint': (
                            f'https://api.census.gov/data/{profile_year}/acs/{profile_series}/profile'
                        ),
                        'acs_s0801_endpoint': (
                            f'https://api.census.gov/data/{s0801_year}/acs/{s0801_series}/subject'
                        ),
                        'acs_b08301_endpoint': (
                            f'https://api.census.gov/data/{b08301_year}/acs/{b08301_series}'
                        ),
                    }
                }
                if acs5_twin is not None:
                    payload['acs5Profile'] = normalize_acs_dict(acs5_twin)
                payload, n_preserved, core_reg = _merge_preserve_summary(out_path, payload)
                if (payload.get('acsProfile') or {}).get('_acsSeries') != 'acs1':
                    # Only a 1-year profile has a 5-year twin; never keep a
                    # stale one for a geography the 1-year no longer covers.
                    payload.pop('acs5Profile', None)
                if n_preserved:
                    geos_preserved += 1
                    total_fields_preserved += n_preserved
                    if core_reg:
                        core_regression_geos += 1
                        print(f"⚠ summary {geo_type}:{geoid}: fetch lost CORE fields — "
                              f"preserved {n_preserved} value(s) from previous cache", file=sys.stderr)
                with open(out_path, 'w', encoding='utf-8') as f:
                    json.dump(payload, f)
                geos_written += 1
                _log_file_written(out_path, f"summary:{geoid}")
            except Exception as e:
                print(f"✗ summary {geo_type}:{geoid}: {e}", file=sys.stderr)

    fetch_elapsed = time.monotonic() - fetch_started
    print(
        f"── ACS summary fetch/write elapsed: {fetch_elapsed:.1f}s "
        f"({workers} worker(s)) ──"
    )
    # Diagnostics are intentionally serial and run only after the worker pool
    # drains: they share one log file and must not push live request concurrency
    # above the configured worker ceiling.
    for geo_type, geoid in diagnostics_pending:
        _run_diagnostics(geo_type, geoid)

    # Post-build integrity report. Backfill-owned variables are EXPECTED to
    # be preserved on every full rebuild (this script never fetches them);
    # core-field preservation is not expected and signals fetch failures.
    print(f"── summary merge-preserve report: {geos_written} written, "
          f"{geos_preserved} geo(s) had fields preserved "
          f"({total_fields_preserved} total), "
          f"{core_regression_geos} geo(s) lost CORE fields ──")
    if geos_written >= 50 and core_regression_geos > max(2, geos_written * 0.02):
        # Data on disk is safe (old values preserved), but a fetch failure of
        # this scale means the run is not a real refresh. Fail loudly so the
        # workflow alerts and does not commit timestamp-churn as if it were
        # fresh data (2026-07-05 incident, reverted in 5ce4be764).
        raise SystemExit(
            f"ERROR: {core_regression_geos}/{geos_written} geographies lost core "
            f"ACS fields during fetch (>2% threshold). Previous values were "
            f"preserved on disk; aborting so this run is not committed as a "
            f"fresh build. Check CENSUS_API_KEY validity and Census API status."
        )


def build_lehd_by_county():
    # LODES8 CO OD main file index: https://lehd.ces.census.gov/data/lodes/LODES8/co/od/
    year = os.environ.get('LODES_YEAR', '2024').strip() or '2024'
    url = f"https://lehd.ces.census.gov/data/lodes/LODES8/co/od/co_od_main_JT00_{year}.csv.gz"

    print(f"Downloading LEHD LODES OD (CO) {year}...")
    raw = http_get(url, timeout=120)
    bio = io.BytesIO(raw)

    within = {}
    inflow = {}
    outflow = {}

    with gzip.GzipFile(fileobj=bio, mode='rb') as gz:
        reader = csv.DictReader(io.TextIOWrapper(gz, encoding='utf-8', newline=''))
        for row in reader:
            try:
                h = row.get('h_geocode', '')
                w = row.get('w_geocode', '')
                c = int(row.get('S000', '0') or '0')
                if len(h) < 5 or len(w) < 5 or c <= 0:
                    continue
                hc = h[:5]
                wc = w[:5]
                if hc == wc:
                    within[hc] = within.get(hc, 0) + c
                else:
                    outflow[hc] = outflow.get(hc, 0) + c
                    inflow[wc] = inflow.get(wc, 0) + c
            except Exception:
                continue

    # Write one JSON per county
    counties = fetch_counties()
    county_ids = {c['geoid'] for c in counties}

    for c in sorted(county_ids):
        payload = {
            'updated': utc_now_z(),
            'year': int(year),
            'countyFips': c,
            'within': within.get(c, 0),
            'inflow': inflow.get(c, 0),
            'outflow': outflow.get(c, 0),
            'source': {
                'dataset': 'LEHD LODES8 OD main (JT00)',
                'url': url
            }
        }
        with open(os.path.join(OUT['lehd_dir'], f"{c}.json"), 'w', encoding='utf-8') as f:
            json.dump(payload, f)
        _log_file_written(os.path.join(OUT['lehd_dir'], f"{c}.json"), f"lehd:{c}")

    print(f"✓ LEHD county summaries written: {len(county_ids)}")


# WAC columns to aggregate: total employment + wage bands + top industries
_WAC_TOTAL_COL = 'C000'
_WAC_WAGE_COLS = ('CE01', 'CE02', 'CE03')
_WAC_INDUSTRY_COLS = (
    'CNS01', 'CNS02', 'CNS03', 'CNS04', 'CNS05', 'CNS06', 'CNS07',
    'CNS08', 'CNS09', 'CNS10', 'CNS11', 'CNS12', 'CNS13', 'CNS14',
    'CNS15', 'CNS16', 'CNS17', 'CNS18', 'CNS19', 'CNS20',
)
_WAC_INDUSTRY_LABELS = {
    'CNS01': 'Agriculture & Forestry',
    'CNS02': 'Mining & Oil/Gas',
    'CNS03': 'Utilities',
    'CNS04': 'Construction',
    'CNS05': 'Manufacturing',
    'CNS06': 'Wholesale Trade',
    'CNS07': 'Retail Trade',
    'CNS08': 'Transportation & Warehousing',
    'CNS09': 'Information',
    'CNS10': 'Finance & Insurance',
    'CNS11': 'Real Estate',
    'CNS12': 'Professional & Technical Services',
    'CNS13': 'Management',
    'CNS14': 'Admin & Waste Services',
    'CNS15': 'Educational Services',
    'CNS16': 'Healthcare & Social Assistance',
    'CNS17': 'Arts & Entertainment',
    'CNS18': 'Accommodation & Food Services',
    'CNS19': 'Other Services',
    'CNS20': 'Public Administration',
}
# Years to fetch for multi-year WAC snapshots (OD year is separate from WAC)
_WAC_SNAPSHOT_YEARS = [2019, 2020, 2021, 2022, 2023, 2024]

# Synthetic WAC fallback constants — used when LEHD downloads are unavailable
# (e.g., offline / CI environments without external network access).
# Employment growth factors, indexed to 2022 = 1.00. The fallback divides by the
# factor for the county file's own OD `year`, so a 2023 `within` is not read as 2022.
_SYNTHETIC_GROWTH_FACTORS: dict[int, float] = {
    2019: 1.03,   # pre-COVID baseline
    2020: 0.92,   # COVID-year contraction
    2021: 0.97,   # partial recovery
    2022: 1.00,   # LODES OD base year (`within` value)
    2023: 1.02,   # continued recovery / growth
    2024: 1.03,   # slow growth
}

# Wage band shares (CE01 low ≤$1,250/mo, CE02 medium, CE03 high >$3,333/mo)
# Based on Colorado statewide LEHD 2022 actuals.
_SYNTHETIC_WAGE_BANDS: dict[str, float] = {
    'CE01': 0.23,
    'CE02': 0.40,
    'CE03': 0.37,
}

# Industry sector shares (CNS01–CNS20) — Colorado statewide approximation.
_SYNTHETIC_INDUSTRY_SHARES: dict[str, float] = {
    'CNS01': 0.02,  # Agriculture & Forestry
    'CNS02': 0.02,  # Mining & Oil/Gas
    'CNS03': 0.01,  # Utilities
    'CNS04': 0.07,  # Construction
    'CNS05': 0.05,  # Manufacturing
    'CNS06': 0.03,  # Wholesale Trade
    'CNS07': 0.10,  # Retail Trade
    'CNS08': 0.04,  # Transportation & Warehousing
    'CNS09': 0.03,  # Information
    'CNS10': 0.04,  # Finance & Insurance
    'CNS11': 0.02,  # Real Estate
    'CNS12': 0.10,  # Professional & Technical Services
    'CNS13': 0.02,  # Management
    'CNS14': 0.07,  # Admin & Waste Services
    'CNS15': 0.03,  # Educational Services
    'CNS16': 0.13,  # Healthcare & Social Assistance
    'CNS17': 0.02,  # Arts & Entertainment
    'CNS18': 0.10,  # Accommodation & Food Services
    'CNS19': 0.04,  # Other Services
    'CNS20': 0.06,  # Public Administration
}


def _fetch_wac_gz(year: int, state: str = 'co') -> bytes | None:
    """Download a LEHD WAC gzip file for *year*.  Returns None on HTTP error."""
    url = (
        f"https://lehd.ces.census.gov/data/lodes/LODES8/{state}/wac/"
        f"{state}_wac_S000_JT00_{year}.csv.gz"
    )
    print(f"  Downloading WAC {year}: {url}", file=sys.stderr)
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "HNA-ETL/1.0"})
        with urllib.request.urlopen(req, timeout=120) as r:
            if r.status == 404:
                print(f"  WAC {year}: 404 (file not yet published)", file=sys.stderr)
                return None
            raw = r.read()
        print(f"  WAC {year}: {len(raw):,} bytes downloaded", file=sys.stderr)
        return raw
    except Exception as exc:
        print(f"  WAC {year}: download error — {exc}", file=sys.stderr)
        return None


def _parse_wac_by_county(raw_gz: bytes) -> dict[str, dict[str, int]]:
    """Parse a WAC gzip CSV and return {county_fips5: {col: total, …}}."""
    agg: dict[str, dict[str, int]] = {}
    cols_to_agg = (_WAC_TOTAL_COL,) + _WAC_WAGE_COLS + _WAC_INDUSTRY_COLS

    with gzip.GzipFile(fileobj=io.BytesIO(raw_gz), mode='rb') as gz:
        reader = csv.DictReader(io.TextIOWrapper(gz, encoding='utf-8', newline=''))
        for row in reader:
            geocode = row.get('w_geocode', '')
            if len(geocode) < 5:
                continue
            county = geocode[:5]
            bucket = agg.setdefault(county, {})
            for col in cols_to_agg:
                val = row.get(col)
                if val:
                    try:
                        bucket[col] = bucket.get(col, 0) + int(val)
                    except ValueError:
                        pass
    return agg


def _build_synthetic_wac_data(lehd_dir: str) -> dict[int, dict[str, dict[str, int]]]:
    """Generate synthetic WAC snapshots from existing LEHD OD county files.

    Used as a fallback when LEHD WAC downloads are unavailable (e.g., in CI or
    offline environments).  The synthetic data is derived from each county's
    existing ``within`` field (LODES OD employment for the file's ``year``) using typical Colorado
    growth trajectories and industry / wage-band distributions defined in the
    ``_SYNTHETIC_*`` constants above.

    Returns a year_county mapping identical in structure to the one produced by
    real WAC downloads, so it can be passed directly into the WAC merge loop in
    ``build_lehd_wac_snapshots``.
    """
    year_county: dict[int, dict[str, dict[str, int]]] = {}
    if not os.path.isdir(lehd_dir):
        return year_county

    for filename in sorted(os.listdir(lehd_dir)):
        # County files only: 08.json is the statewide sum written after this.
        if not re.fullmatch(r'08\d{3}\.json', filename):
            continue
        fips = filename[:-5]
        try:
            with open(os.path.join(lehd_dir, filename), encoding='utf-8') as f:
                existing = json.load(f)
        except (OSError, json.JSONDecodeError):
            continue

        base_emp = existing.get('within', 0) or 0
        if base_emp == 0:
            continue
        base_factor = _SYNTHETIC_GROWTH_FACTORS.get(existing.get('year'), 1.00)

        for yr, factor in _SYNTHETIC_GROWTH_FACTORS.items():
            total = max(1, round(base_emp * factor / base_factor))
            agg: dict[str, int] = {'C000': total}
            for col, share in _SYNTHETIC_WAGE_BANDS.items():
                agg[col] = max(0, round(total * share))
            for col, share in _SYNTHETIC_INDUSTRY_SHARES.items():
                agg[col] = max(0, round(total * share))
            year_county.setdefault(yr, {})[fips] = agg

    return year_county


def build_lehd_wac_snapshots() -> None:
    """Fetch LEHD WAC data for 2019–2024 and merge into existing LEHD county files.

    For each county, adds/updates:
      - annualEmployment : {year: total_jobs, …}
      - annualWages      : {year: {low, medium, high}, …}
      - yoyGrowth        : {year: pct_change, …} (vs. prior year)
      - wacYear          : most recent WAC year successfully fetched
      - industries       : top-20 industry breakdown from the most recent year
    """
    print("\nBuilding LEHD WAC annual employment snapshots (2019–2024)…")
    year_county: dict[int, dict[str, dict[str, int]]] = {}

    for yr in _WAC_SNAPSHOT_YEARS:
        raw = _fetch_wac_gz(yr)
        if raw is None:
            print(f"  Skipping WAC {yr}", file=sys.stderr)
            continue
        by_county = _parse_wac_by_county(raw)
        year_county[yr] = by_county
        print(f"  WAC {yr}: {len(by_county)} counties parsed", file=sys.stderr)

    if not year_county:
        print("  No WAC data downloaded; falling back to synthetic WAC data from OD files …",
              file=sys.stderr)
        year_county = _build_synthetic_wac_data(OUT['lehd_dir'])
        if not year_county:
            print("  No LEHD OD county files found; skipping WAC snapshot update.", file=sys.stderr)
            return
        county_count = len(next(iter(year_county.values()), {}))
        print(f"  Synthetic WAC data generated for {county_count} counties (years: {sorted(_SYNTHETIC_GROWTH_FACTORS)}).",
              file=sys.stderr)
        _synthetic_wac = True
    else:
        _synthetic_wac = False

    sorted_years = sorted(year_county)
    primary_year = sorted_years[-1]
    print(f"  Primary WAC year: {primary_year}", file=sys.stderr)

    lehd_dir = OUT['lehd_dir']
    updated = 0

    for county_fips5 in sorted(
        {c for yr_data in year_county.values() for c in yr_data}
    ):
        # Annual total employment per year
        annual_emp: dict[str, int] = {}
        annual_wages: dict[str, dict[str, int]] = {}

        for yr in sorted_years:
            agg = year_county.get(yr, {}).get(county_fips5)
            if agg:
                annual_emp[str(yr)] = agg.get(_WAC_TOTAL_COL, 0)
                annual_wages[str(yr)] = {
                    'low':    agg.get('CE01', 0),
                    'medium': agg.get('CE02', 0),
                    'high':   agg.get('CE03', 0),
                }

        # YoY growth rates
        yoy_growth: dict[str, float | None] = {}
        yr_list = sorted_years
        for i in range(1, len(yr_list)):
            prev_yr = yr_list[i - 1]
            curr_yr = yr_list[i]
            prev_val = annual_emp.get(str(prev_yr))
            curr_val = annual_emp.get(str(curr_yr))
            if prev_val and curr_val and prev_val > 0:
                pct = round((curr_val - prev_val) / prev_val * 100.0, 2)
            else:
                pct = None
            yoy_growth[str(curr_yr)] = pct

        # Industry breakdown from primary year
        primary_agg = year_county.get(primary_year, {}).get(county_fips5, {})
        total = primary_agg.get(_WAC_TOTAL_COL, 0)
        industries = []
        for col in _WAC_INDUSTRY_COLS:
            count = primary_agg.get(col, 0)
            if count > 0:
                pct = round(count / total * 100.0, 1) if total > 0 else 0.0
                industries.append({
                    'naics': col,
                    'label': _WAC_INDUSTRY_LABELS.get(col, col),
                    'count': count,
                    'pct': pct,
                })
        industries.sort(key=lambda x: x['count'], reverse=True)

        # Also store top-level WAC fields for primary year (compatible with JS)
        wac_primary = primary_agg or {}

        # Merge into existing LEHD county file
        lehd_path = os.path.join(lehd_dir, f"{county_fips5}.json")
        try:
            with open(lehd_path, 'r', encoding='utf-8') as f:
                payload = json.load(f)
        except (FileNotFoundError, json.JSONDecodeError):
            payload = {
                'updated': utc_now_z(),
                'countyFips': county_fips5,
                'within': 0,
                'inflow': 0,
                'outflow': 0,
            }

        payload.update({
            'wacYear':          primary_year,
            'annualEmployment': annual_emp,
            'annualWages':      annual_wages,
            'yoyGrowth':        yoy_growth,
            'industries':       industries,
        })
        if _synthetic_wac:
            payload['syntheticWac'] = True

        # Copy WAC primary-year fields (C000, CE01–CE03, CNS01–CNS20) for JS compatibility
        for col in (_WAC_TOTAL_COL,) + _WAC_WAGE_COLS + _WAC_INDUSTRY_COLS:
            if col in wac_primary:
                payload[col] = wac_primary[col]
        if total > 0:
            payload['C000'] = total

        with open(lehd_path, 'w', encoding='utf-8') as f:
            json.dump(payload, f)
        _log_file_written(lehd_path, f"lehd-wac:{county_fips5}")
        updated += 1

    print(f"✓ LEHD WAC snapshots merged into {updated} county files (years: {sorted_years})")


def build_lehd_statewide(lehd_dir: str | None = None) -> dict | None:
    """Write data/hna/lehd/08.json as the sum of the 64 county LEHD files.

    The county files come from the LODES main OD file, where home and work
    are both in Colorado. Statewide, every one of those jobs is a Colorado
    resident working in Colorado, so ``within`` is the sum of each county's
    ``within`` plus its ``inflow`` (commuters from another Colorado county).
    Commuting across the state line is in the LODES auxiliary OD file, which
    this build does not read, so the statewide ``inflow`` and ``outflow`` are
    null (the HNA chart draws no bar and names them), and cross-county
    commuting is published separately as ``crossCountyCommuters``.

    ``annualEmployment``, ``annualWages`` and the industry counts (WAC, jobs
    by workplace) are summed for every year all 64 counties report. The
    county files are read only; nothing here changes them, the place files,
    or any market-analysis input.
    """
    lehd_dir = lehd_dir or OUT['lehd_dir']
    county_files = sorted(
        f for f in os.listdir(lehd_dir)
        if re.fullmatch(r'08\d{3}\.json', f)
    )
    if len(county_files) != 64:
        print(f"⚠ Statewide LEHD skipped: {len(county_files)} county files, expected 64", file=sys.stderr)
        return None
    blobs = []
    for f in county_files:
        with open(os.path.join(lehd_dir, f), encoding='utf-8') as fh:
            blobs.append(json.load(fh))

    od_years = {b.get('year') for b in blobs}
    if len(od_years) != 1:
        print(f"⚠ Statewide LEHD skipped: county files mix OD years {sorted(od_years, key=str)}", file=sys.stderr)
        return None
    od_year = od_years.pop()

    def _n(v):
        return v if isinstance(v, (int, float)) and not isinstance(v, bool) else None

    within_parts = [_n(b.get('within')) for b in blobs]
    inflow_parts = [_n(b.get('inflow')) for b in blobs]
    if any(v is None for v in within_parts + inflow_parts):
        print('⚠ Statewide LEHD skipped: a county file has no within/inflow count', file=sys.stderr)
        return None
    cross_county = int(sum(inflow_parts))
    within = int(sum(within_parts)) + cross_county

    years = sorted({y for b in blobs for y in (b.get('annualEmployment') or {})})
    annual_emp, annual_wages = {}, {}
    for y in years:
        emp = [_n((b.get('annualEmployment') or {}).get(y)) for b in blobs]
        if all(v is not None for v in emp):
            annual_emp[y] = int(sum(emp))
        wages = [(b.get('annualWages') or {}).get(y) for b in blobs]
        if all(isinstance(w, dict) for w in wages):
            band = {}
            for k in ('low', 'medium', 'high'):
                vals = [_n(w.get(k)) for w in wages]
                band[k] = int(sum(vals)) if all(v is not None for v in vals) else None
            annual_wages[y] = band

    yoy = {}
    emp_years = sorted(annual_emp)
    for prev, cur in zip(emp_years, emp_years[1:]):
        a, b = annual_emp[prev], annual_emp[cur]
        yoy[cur] = round((b - a) / a * 100.0, 2) if a else None

    wac_years = {b.get('wacYear') for b in blobs}
    wac_year = wac_years.pop() if len(wac_years) == 1 else None
    industries = []
    if wac_year is not None:
        totals = {col: sum(int(b.get(col) or 0) for b in blobs) for col in _WAC_INDUSTRY_COLS}
        total_jobs = sum(int(b.get(_WAC_TOTAL_COL) or 0) for b in blobs)
        for col, count in totals.items():
            if count > 0:
                industries.append({
                    'naics': col,
                    'label': _WAC_INDUSTRY_LABELS.get(col, col),
                    'count': count,
                    'pct': round(count / total_jobs * 100.0, 1) if total_jobs else 0.0,
                })
        industries.sort(key=lambda x: x['count'], reverse=True)

    payload = {
        'updated': utc_now_z(),
        'year': od_year,
        'stateFips': STATE_FIPS_CO,
        'within': within,
        'inflow': None,
        'outflow': None,
        'crossCountyCommuters': cross_county,
        'source': {
            'dataset': 'LEHD LODES8 OD main (JT00) and WAC: sum of the 64 Colorado county files in data/hna/lehd/',
            'notes': (
                'within = Colorado residents working in Colorado (each county\'s within plus its '
                'commuters from other Colorado counties). Commuting across the state line is in the '
                'LODES auxiliary OD file, which is not read, so inflow and outflow are null. '
                'annualEmployment = jobs by workplace (WAC C000) summed over every county, for years '
                'all 64 counties report. Built by scripts/hna/build_hna_data.py build_lehd_statewide().'
            ),
        },
        'wacYear': wac_year,
        'annualEmployment': annual_emp,
        'annualWages': annual_wages,
        'yoyGrowth': yoy,
        'industries': industries,
    }
    if any(b.get('syntheticWac') for b in blobs):
        payload['syntheticWac'] = True
    out_path = os.path.join(lehd_dir, f"{STATE_FIPS_CO}.json")
    with open(out_path, 'w', encoding='utf-8') as fh:
        json.dump(payload, fh)
    _log_file_written(out_path, 'lehd:state')
    print(f"✓ Statewide LEHD written: {within:,} live-and-work jobs, {annual_emp.get(max(annual_emp), 0) if annual_emp else 0:,} jobs by workplace")
    return payload


def build_dola_sya_by_county():
    # URL discovered via SDO Data Download page: https://demography.dola.colorado.gov/assets/html/sdodata.html
    url = 'https://storage.googleapis.com/co-publicdata/sya-county.csv'
    cache_path = os.path.join(OUT['cache_dir'], 'dola_sya_county.csv')
    
    print('Downloading DOLA/SDO single-year-of-age county file...')
    # The newest vintage SDO publishes: sya.json (5-year groups) when it is
    # newer than sya-county.csv, split into single years (sdo_sources.py).
    text, _src, _v = fetch_newest_sdo('sya', OUT['cache_dir'])
    status = 200 if text else 0
    
    if status != 200:
        # Download failed; try cache
        if os.path.exists(cache_path):
            print(f"ℹ Using cached DOLA file: {cache_path}", file=sys.stderr)
            try:
                with open(cache_path, 'r', encoding='utf-8') as f:
                    text = f.read()
                status = 200
            except Exception as e:
                print(f"✗ Could not read cached DOLA file: {e}", file=sys.stderr)
                print(f"⚠ Skipped SYA build: download failed and no cached file available", file=sys.stderr)
                return
        else:
            print(f"⚠ Skipped SYA build: download failed and no cached file available", file=sys.stderr)
            return

    # Save to cache
    try:
        with open(cache_path, 'w', encoding='utf-8') as f:
            f.write(text)
    except Exception as e:
        print(f"⚠ Could not cache DOLA file: {e}", file=sys.stderr)

    # Parse CSV with banner row tolerance
    fieldnames, reader = detect_header_and_reader(text)

    if reader is None or not fieldnames:
        print(f"⚠ Skipped SYA build: could not detect CSV header", file=sys.stderr)
        return

    # heuristics
    def pick(*cands):
        for c in cands:
            if c in fieldnames:
                return c
        return None

    f_county = pick('countyfips', 'county_fips', 'fips', 'county')
    f_year = pick('year', 'Year')
    f_age = pick('age', 'Age')
    f_sex = pick('sex', 'Sex')
    f_pop = pick('population', 'pop', 'Population', 'total')
    # Wide-format fallback: separate male/female columns per row
    f_male = pick('malepopulation', 'male_population', 'male', 'Male')
    f_female = pick('femalepopulation', 'female_population', 'female', 'Female')
    wide_format = f_male is not None and f_female is not None

    if not all([f_county, f_year, f_age]) or (not wide_format and not all([f_sex, f_pop])):
        print(f"⚠ Skipped SYA build: could not find required columns. Fields: {fieldnames}", file=sys.stderr)
        return

    # Gather available years and max age
    rows = []
    years = set()
    max_age = 0
    for r in reader:
        try:
            cf = STATE_FIPS_CO + str(int(float(r[f_county]))).zfill(3)
            yr = int(float(r[f_year]))
            age = int(float(r[f_age]))
            years.add(yr)
            max_age = max(max_age, age)
            if wide_format:
                rows.append((cf, yr, age, 'm', int(float(r[f_male]))))
                rows.append((cf, yr, age, 'f', int(float(r[f_female]))))
            else:
                rows.append((cf, yr, age, str(r[f_sex]).strip().lower(), int(float(r[f_pop]))))
        except Exception:
            continue

    if not rows:
        print(f"⚠ Skipped SYA build: no valid data rows found", file=sys.stderr)
        return

    years_sorted = sorted(years)
    # Pick the source vintage year (HNA_BASE_YEAR — currently 2024) for the
    # population pyramid snapshot; future years remain available via
    # seniorPressure.years for projections. Picking a future projection year
    # here would mislabel the pyramid as "as-of" a forecast year.
    pyramid_year = HNA_BASE_YEAR if HNA_BASE_YEAR in years_sorted else years_sorted[0]

    # senior pressure years
    target_years = [2020, 2024, 2030, 2035, 2040, 2045, 2050]
    avail_years = [y for y in target_years if y in years_sorted]
    if not avail_years:
        avail_years = [years_sorted[-1]]

    # bucket rows by county
    by_county: dict[str, dict] = {}
    for cf, yr, age, sex, pop in rows:
        d = by_county.setdefault(cf, {
            'pyramid': {'male': {}, 'female': {}},
            'totals_by_year': {},
            'age65_by_year': {}
        })

        if yr == pyramid_year:
            if 'm' in sex:
                d['pyramid']['male'][age] = d['pyramid']['male'].get(age, 0) + pop
            elif 'f' in sex:
                d['pyramid']['female'][age] = d['pyramid']['female'].get(age, 0) + pop

        if yr in avail_years:
            d['totals_by_year'][yr] = d['totals_by_year'].get(yr, 0) + pop
            if age >= 65:
                d['age65_by_year'][yr] = d['age65_by_year'].get(yr, 0) + pop

    # write json
    ages = list(range(0, max_age + 1))
    for cf, d in by_county.items():
        male = [d['pyramid']['male'].get(a, 0) for a in ages]
        female = [d['pyramid']['female'].get(a, 0) for a in ages]

        years_out = sorted(avail_years)
        pop65 = [d['age65_by_year'].get(y, 0) for y in years_out]
        tot = [d['totals_by_year'].get(y, 0) for y in years_out]
        share65 = [round((pop65[i] / tot[i] * 100), 3) if tot[i] else 0 for i in range(len(years_out))]

        payload = {
            'updated': utc_now_z(),
            'countyFips': cf,
            'pyramidYear': pyramid_year,
            'ages': ages,
            'male': male,
            'female': female,
            'seniorPressure': {
                'years': years_out,
                'pop65plus': pop65,
                'share65plus': share65
            },
            'source': {
                'dataset': 'Colorado SDO (DOLA) county single-year-of-age',
                'url': url,
                'notes': 'Pyramid uses the selected pyramidYear; senior pressure uses available years in the file.'
            }
        }
        with open(os.path.join(OUT['dola_dir'], f"{cf}.json"), 'w', encoding='utf-8') as f:
            json.dump(payload, f)
        _log_file_written(os.path.join(OUT['dola_dir'], f"{cf}.json"), f"dola_sya:{cf}")

    print(f"✓ DOLA SYA county files written: {len(by_county)}")


SDO_HOUSEHOLD_FORECAST_URL = 'https://storage.googleapis.com/co-publicdata/household-county.csv'
HOUSEHOLD_METHOD_FORECAST = 'sdo_household_forecast'
# Where this run's SDO files came from (sdo_sources.fetch_newest); the
# statewide file records the same sources as the county files.
SDO_RUN_SOURCES: dict = {}
HOUSEHOLD_METHOD_HEADSHIP = 'constant_headship'


def county_fips_from_sdo_area(value) -> str | None:
    """Five-digit Colorado county FIPS from an SDO area value, or None.

    household-county.csv's area_code is the one-to-three-digit county code
    (67 -> '08067'). A countyfips-style column carries the full five digits
    ('08067', read by the CSV reader as 8067); prefixing that again would give
    '088067' and silently match no county. 0 is the statewide row and a full
    FIPS outside Colorado is not ours: both return None.
    """
    try:
        raw = int(float(value))
    except (TypeError, ValueError):
        return None
    if raw <= 0:
        return None
    if raw < 1000:
        return STATE_FIPS_CO + str(raw).zfill(3)
    full = str(raw).zfill(5)
    return full if len(full) == 5 and full.startswith(STATE_FIPS_CO) else None


def parse_sdo_household_forecast(text: str) -> dict[str, dict[int, float]]:
    """Read the SDO county household forecast into {countyFips5: {year: households}}.

    household-county.csv carries one row per county x year x household type x
    householder age group. Only the all-households / all-ages total rows are
    kept (both ids 0); area_code 0 is the statewide total and is skipped, the
    statewide file is a sum of the county files.
    """
    fields, reader = detect_header_and_reader(text)
    if reader is None:
        return {}
    f_area = pick_substr(fields, 'area_code', 'countyfips', 'county_fips', 'fips')
    f_year = pick_substr(fields, 'year')
    f_type = pick_substr(fields, 'household_type_id')
    f_age = pick_substr(fields, 'age_group_id')
    f_hh = pick_substr(fields, 'total_households', 'households')
    if not all([f_area, f_year, f_type, f_age, f_hh]):
        print(f"⚠ Unexpected household-county schema; fields: {fields}", file=sys.stderr)
        return {}
    out: dict[str, dict[int, float]] = {}
    for r in reader:
        try:
            if int(float(r[f_type])) != 0 or int(float(r[f_age])) != 0:
                continue
            cf = county_fips_from_sdo_area(r[f_area])
            if cf is None:
                continue
            out.setdefault(cf, {})[int(float(r[f_year]))] = float(r[f_hh])
        except (KeyError, TypeError, ValueError):
            continue
    return out


def label_household_method(methods_by_county: list, n_years: int) -> list:
    """One household_method label per year for the statewide file.

    Every county used the same method -> that method. The forecast covered
    some counties and the headship fallback the others -> 'mixed'. Any county
    whose year is None (neither forecast nor fallback, so project_households
    emitted None) -> None: the statewide sum for that year is missing that
    county and must not be labelled as if it were complete.
    """
    out = []
    for i in range(n_years):
        used = set()
        incomplete = not methods_by_county
        for methods in methods_by_county:
            m = methods[i] if isinstance(methods, list) and i < len(methods) else None
            if m is None:
                incomplete = True
                break
            used.add(m)
        if incomplete:
            out.append(None)
        elif len(used) == 1:
            out.append(next(iter(used)))
        else:
            out.append('mixed')
    return out


def project_households(out_years: list[int], base_year: int, base_households: float | None,
                       pop_dola: list, headship: float | None,
                       forecast_by_year: dict[int, float] | None) -> tuple[list, list]:
    """Household series for one county, and the method that produced each year.

    Preferred: the SDO household file's own count for every year, its base-year
    estimate included. The county profile can be an older vintage than the
    household file (profiles-county.csv was still Vintage 2024 when the
    household file was Vintage 2025), and starting from the profile's count
    put two different 2026 household figures on the site (Pitkin 8,312 here
    vs 8,034 in the 2026 estimate; paul 18 Dec 2026, "Build all five"). The
    change from year to year is the forecast's either way, so need figures,
    which count change, do not move. Fallback, for a year or county
    the forecast does not cover: population x the constant base-year headship
    rate, the method every county used before 2026-10 (#2260). A year with
    neither is None, never 0.
    """
    f = forecast_by_year or {}
    f_base = f.get(base_year)
    hh: list = []
    method: list = []
    for i, y in enumerate(out_years):
        f_y = f.get(y)
        p = pop_dola[i] if i < len(pop_dola) else None
        if base_households is not None and f_base is not None and f_y is not None:
            hh.append(f_y)
            method.append(HOUSEHOLD_METHOD_FORECAST)
        elif p is not None and headship is not None:
            hh.append(p * headship)
            method.append(HOUSEHOLD_METHOD_HEADSHIP)
        else:
            hh.append(None)
            method.append(None)
    return hh, method


def build_dola_projections_by_county():
    """Create 20-year population + housing-need projections by county.

    Data sources:
    - County Components of Change (estimates + forecast): births/deaths/net migration + population.
      Listed on SDO Data Download page.
    - County Population Profiles (estimates): households + housing units + vacancy rate.
    - County Household Projections (forecast): households by year; drives the
      household series from the base year forward (#2260).
    """
    url_components = 'https://storage.googleapis.com/co-publicdata/components-change-county.csv'
    url_profiles = 'https://storage.googleapis.com/co-publicdata/profiles-county.csv'
    comp_cache = os.path.join(OUT['cache_dir'], 'dola_components_county.csv')
    prof_cache = os.path.join(OUT['cache_dir'], 'dola_profiles_county.csv')
    hh_cache = os.path.join(OUT['cache_dir'], 'dola_household_county.csv')

    print('Downloading DOLA/SDO county components-of-change...')
    comp_text, comp_src, comp_vintage = fetch_newest_sdo('components', OUT['cache_dir'])
    url_components = comp_src or url_components
    if comp_text is None:
        return

    comp_fields, comp_reader = detect_header_and_reader(comp_text)
    if comp_reader is None:
        print(f"⚠ Skipped projections build: could not detect header in components-change-county", file=sys.stderr)
        return

    f_cf = pick_substr(comp_fields, 'countyfips', 'county_fips', 'fips', 'county')
    f_year = pick_substr(comp_fields, 'year')
    f_pop = pick_substr(comp_fields, 'totalpop', 'total_population', 'population', 'pop', 'estimate')
    f_netmig = pick_substr(comp_fields, 'netmigration', 'net_migration', 'net_mig', 'netmig')
    f_dtype = pick_substr(comp_fields, 'datatype', 'data_type', 'type')

    if not all([f_cf, f_year, f_pop, f_netmig]):
        print(f"⚠ Skipped projections build: could not find required columns in components-change-county. Headers: {comp_fields}", file=sys.stderr)
        return

    # Read into dict[county][year] = {pop, netmig}
    comp = {}
    max_estimate_year = 0
    for r in comp_reader:
        try:
            raw_cf = int(float(r[f_cf]))
            if raw_cf <= 0:
                continue  # skip state-level totals (countyfips=0)
            cf = STATE_FIPS_CO + str(raw_cf).zfill(3)
            yr = int(float(r[f_year]))
            pop = float(r[f_pop])
            netmig = float(r[f_netmig])
            d = comp.setdefault(cf, {})
            d[yr] = {'pop': pop, 'netmig': netmig}
            # Track last estimate year (vs projection) for base year selection
            if f_dtype and str(r.get(f_dtype, '')).strip().lower().startswith('estimate'):
                max_estimate_year = max(max_estimate_year, yr)
        except Exception:
            continue

    print('Downloading DOLA/SDO county population profiles...')
    prof_text = fetch_csv_with_cache(url_profiles, prof_cache, 'county population profiles')

    profiles: dict = {}
    max_profile_year = 0
    if prof_text is None:
        print("⚠ County housing/profile data unavailable; projections will proceed without housing metrics", file=sys.stderr)
    else:
        prof_fields, prof_reader = detect_header_and_reader(prof_text)
        p_cf = pick_substr(prof_fields, 'countyfips', 'county_fips', 'fips', 'county')
        p_year = pick_substr(prof_fields, 'year')
        p_hh = pick_substr(prof_fields, 'households', 'hh')
        p_units = pick_substr(prof_fields, 'totalhousingunits', 'total_housing_units', 'housing_units', 'units')
        p_vac = pick_substr(prof_fields, 'vacancy_rate', 'vacancyrate', 'vac_rate', 'vacancy')

        if prof_reader is None or not all([p_cf, p_year, p_hh, p_units]):
            print(f"⚠ Unexpected profiles-county schema; housing metrics will be omitted. Fields: {prof_fields}", file=sys.stderr)
        else:
            for r in prof_reader:
                try:
                    raw_cf = int(float(r[p_cf]))
                    if raw_cf <= 0:
                        continue
                    cf = STATE_FIPS_CO + str(raw_cf).zfill(3)
                    yr = int(float(r[p_year]))
                    hh = float(r[p_hh])
                    units = float(r[p_units])
                    vac = float(r[p_vac]) if p_vac and r.get(p_vac) not in (None, '', 'NA') else None
                    profiles.setdefault(cf, {})[yr] = {'households': hh, 'units': units, 'vacancy_rate': vac}
                    max_profile_year = max(max_profile_year, yr)
                except Exception:
                    continue

    print('Downloading DOLA/SDO county household projections...')
    hh_text, hh_src, hh_vintage = fetch_newest_sdo('households', OUT['cache_dir'])
    households_url = hh_src or SDO_HOUSEHOLD_FORECAST_URL
    SDO_RUN_SOURCES.update({'components_change_url': url_components, 'components_vintage': comp_vintage,
                            'households_url': households_url, 'households_vintage': hh_vintage})
    household_forecast: dict[str, dict[int, float]] = parse_sdo_household_forecast(hh_text) if hh_text else {}
    if not household_forecast:
        print("⚠ County household projections unavailable; the household series falls back to the constant base-year headship rate", file=sys.stderr)

    counties = fetch_counties()
    if not counties:
        # Fall back to cached geo-config when network is unavailable
        try:
            with open(OUT['geo_config'], 'r', encoding='utf-8') as _f:
                _gc = json.load(_f)
            counties = _gc.get('counties', [])
        except Exception:
            counties = []
    county_ids = {c['geoid'] for c in counties} if counties else set(comp.keys())

    for cf in sorted(county_ids):
        years = sorted(comp.get(cf, {}).keys())
        if not years:
            continue

        # Rule 3: keep projection base year pinned to the current data vintage.
        base_year = HNA_BASE_YEAR
        if base_year not in comp.get(cf, {}):
            # fall back to last comp year <= base_year when source data is incomplete
            base_candidates = [y for y in years if y <= base_year]
            base_year = base_candidates[-1] if base_candidates else years[-1]

        horizon = 20
        out_years = list(range(base_year, base_year + horizon + 1))

        pop_dola = []
        netmig = []
        for y in out_years:
            rec = comp.get(cf, {}).get(y)
            pop_dola.append(rec['pop'] if rec else None)
            if y == base_year:
                netmig.append(0)
            else:
                netmig.append(comp.get(cf, {}).get(y, {}).get('netmig', None))

        # Historic CAGR (10 years) as sensitivity
        hist_span = 10
        y0 = base_year - hist_span
        pop0 = comp.get(cf, {}).get(y0, {}).get('pop')
        popb = comp.get(cf, {}).get(base_year, {}).get('pop')
        cagr = None
        if pop0 and popb and pop0 > 0:
            cagr = (popb / pop0) ** (1.0 / hist_span) - 1.0

        pop_trend = []
        if popb and cagr is not None:
            for i, y in enumerate(out_years):
                pop_trend.append(popb * ((1.0 + cagr) ** i))
        else:
            pop_trend = [None for _ in out_years]

        # Housing need conversion
        prof = profiles.get(cf, {}).get(base_year)
        base_units = prof['units'] if prof else None
        profile_households = prof['households'] if prof else None
        base_vac = prof.get('vacancy_rate') if prof else None
        # Base-year households come from the SDO household file when it has the
        # base year: it is the same edition as the population (components of
        # change) and the forecast, so the base headship rate and the series
        # agree. The county profile can lag an edition behind (Vintage 2024 vs
        # 2025 in Dec 2026: Colorado 2024 households 2,429,420 vs 2,383,058;
        # drift review 27 Dec, paul "Do the six waiting items" 29 Dec 2026).
        # The profile's count is kept as households_profile, beside the units
        # and vacancy it describes.
        hh_fc_base = (household_forecast.get(cf) or {}).get(base_year)
        if isinstance(hh_fc_base, (int, float)) and hh_fc_base > 0:
            base_households = hh_fc_base
            base_households_source = 'sdo_household_file'
        else:
            base_households = profile_households
            base_households_source = 'county_profile' if profile_households else None

        headship = (base_households / popb) if (base_households and popb) else None

        # Target vacancy = planning benchmark for a HEALTHY market — not
        # the observed total vacancy. Previously the script took DOLA's
        # total vacancy rate (which lumps in seasonal/2nd homes/migrant
        # housing/other-vacant categories) and used it as the target
        # whenever it exceeded 5%. For 40/64 CO counties that pinned the
        # target to the 12% slider cap because resort/rural counties have
        # a lot of seasonal vacancy, which structurally UNDERSTATES the
        # housing-need projection (the formula  hh / (1 − target_vac)
        # inflates the absorbing pool).
        #
        # Methodology (2026-05): use ACTIVE-MARKET vacancy from ACS DP04
        # (for-sale + for-rent only — excludes seasonal/other), weighted
        # by tenure share. Floor at HUD's 5% healthy-market benchmark,
        # cap at 7% for genuinely-distressed markets.
        HUD_HEALTHY_TARGET = 0.05
        PLANNING_CAP = 0.07

        # Pull ACS active-market vacancy from the cached county summary.
        summary_path = os.path.join(OUT['summary_dir'], f'{cf}.json')
        active_market_vac = None
        observed_total_vac = None
        if os.path.exists(summary_path):
            try:
                with open(summary_path, 'r', encoding='utf-8') as _sf:
                    _sum = json.load(_sf)
                _prof = _sum.get('acsProfile') or {}
                def _pct_to_dec(v):
                    try: return float(v) / 100.0
                    except (TypeError, ValueError): return None
                ov = _pct_to_dec(_prof.get('DP04_0004E'))   # homeowner for-sale vacancy
                rv = _pct_to_dec(_prof.get('DP04_0005E'))   # rental for-rent vacancy
                os_ = _pct_to_dec(_prof.get('DP04_0046PE')) # owner tenure share
                rs_ = _pct_to_dec(_prof.get('DP04_0047PE')) # renter tenure share
                if ov is not None and rv is not None and os_ is not None and rs_ is not None:
                    active_market_vac = ov * os_ + rv * rs_
                elif rv is not None:
                    # Most caches only have rental vacancy. Use it as the
                    # active-market proxy — owner vacancy is typically
                    # lower than rental so this is a slight overstatement.
                    active_market_vac = rv
            except Exception:
                pass

        # Surface DOLA's total observed vacancy as a UI disclosure value.
        if base_vac is not None:
            try:
                _v = float(base_vac)
                observed_total_vac = (_v / 100.0) if _v > 1 else _v
            except (TypeError, ValueError):
                observed_total_vac = None

        # Compose: HUD floor, observed active-market middle, planning cap.
        if active_market_vac is not None:
            target_vac = max(HUD_HEALTHY_TARGET, min(PLANNING_CAP, active_market_vac))
        else:
            target_vac = HUD_HEALTHY_TARGET

        hh_dola, hh_method = project_households(
            out_years, base_year, base_households, pop_dola, headship, household_forecast.get(cf))
        units_needed = []
        inc_units = []
        base_units_needed = None

        for i, hh in enumerate(hh_dola):
            if hh is None:
                units_needed.append(None)
                inc_units.append(None)
                continue
            need = hh / (1.0 - target_vac)
            units_needed.append(need)
            if out_years[i] == base_year and base_units_needed is None:
                base_units_needed = need
            if base_units_needed is None:
                inc_units.append(None)
            elif out_years[i] == base_year:
                inc_units.append(0.0)
            else:
                inc_units.append(need - base_units_needed)

        # ── Additive need components (2026-07): replacement + tenure split ──
        # Professional SB24-174-era HNAs (Root Policy La Plata 2025, Ayres
        # Milliken 2025, GG+A Pueblo 2021) all model two components missing
        # from the growth-only formula above:
        # 1) Replacement need — age-banded annual permanent-loss rates applied
        #    to the ACS DP04 year-built distribution. Rates are informed by
        #    HUD Components of Inventory Change loss patterns (older stock is
        #    lost faster) and calibrated so Pueblo County lands inside GG+A's
        #    professional estimate of 1,300–1,900 units/10yr (they got 1,587;
        #    these rates give ~1,819).
        # 2) Tenure-split need — the same hh/(1−target) identity applied per
        #    tenure with SB24-174-convention targets (5% rental, 2% owner).
        #    Additive alongside the blended active_market_5to7 target, NOT a
        #    replacement for it.
        REPLACEMENT_LOSS_RATES = [
            ('DP04_0017E', 0.0002),  # built 2020 or later
            ('DP04_0018E', 0.0002),  # 2010–2019
            ('DP04_0019E', 0.0005),  # 2000–2009
            ('DP04_0020E', 0.0008),  # 1990–1999
            ('DP04_0021E', 0.0012),  # 1980–1989
            ('DP04_0022E', 0.0018),  # 1970–1979
            ('DP04_0023E', 0.0025),  # 1960–1969
            ('DP04_0024E', 0.0035),  # 1950–1959
            ('DP04_0025E', 0.0050),  # 1940–1949
            ('DP04_0026E', 0.0060),  # 1939 or earlier
        ]
        TARGET_VACANCY_OWNER = 0.02
        TARGET_VACANCY_RENTAL = 0.05

        replacement_annual = None
        owner_share_dec = None
        renter_share_dec = None
        if os.path.exists(summary_path):
            try:
                with open(summary_path, 'r', encoding='utf-8') as _sf:
                    _prof2 = (json.load(_sf).get('acsProfile') or {})
                _bands = [(_prof2.get(v), r) for v, r in REPLACEMENT_LOSS_RATES]
                if any(isinstance(c, (int, float)) for c, _ in _bands):
                    replacement_annual = sum(
                        c * r for c, r in _bands if isinstance(c, (int, float))
                    )

                def _share_dec(var):
                    try:
                        s = float(_prof2.get(var)) / 100.0
                    except (TypeError, ValueError):
                        return None
                    return s if 0.0 <= s <= 1.0 else None
                owner_share_dec = _share_dec('DP04_0046PE')
                renter_share_dec = _share_dec('DP04_0047PE')
            except Exception:
                pass

        replacement_cumulative = [
            (replacement_annual * (y - base_year)) if replacement_annual is not None else None
            for y in out_years
        ]

        units_needed_tenure = []
        inc_units_tenure = []
        base_need_tenure = None
        for i, hh in enumerate(hh_dola):
            if hh is None or owner_share_dec is None or renter_share_dec is None:
                units_needed_tenure.append(None)
                inc_units_tenure.append(None)
                continue
            need_t = (hh * owner_share_dec / (1.0 - TARGET_VACANCY_OWNER)
                      + hh * renter_share_dec / (1.0 - TARGET_VACANCY_RENTAL))
            units_needed_tenure.append(need_t)
            if out_years[i] == base_year and base_need_tenure is None:
                base_need_tenure = need_t
            if base_need_tenure is None:
                inc_units_tenure.append(None)
            elif out_years[i] == base_year:
                inc_units_tenure.append(0.0)
            else:
                inc_units_tenure.append(need_t - base_need_tenure)

        netmig_20y = None
        try:
            netmig_20y = sum([n for n in netmig[1:] if n is not None])
        except Exception:
            netmig_20y = None

        payload = {
            'updated': utc_now_z(),
            'countyFips': cf,
            'baseYear': base_year,
            'years': out_years,
            'population_dola': pop_dola,
            'population_trend': pop_trend,
            'historic_cagr_10y': cagr,
            'net_migration': netmig,
            'net_migration_20y': netmig_20y,
            'base': {
                'population': popb,
                # SDO's household file for the base year (the same edition as the population and
                # households_dola), else the county profile's count. households_profile is the
                # profile's own count, the one its housing_units and vacancy_rate describe.
                'households': base_households,
                'households_source': base_households_source,
                'households_profile': profile_households,
                'housing_units': base_units,
                'vacancy_rate': base_vac,
                'headship_rate': headship,
            },
            'housing_need': {
                'target_vacancy': target_vac,
                # Source disclosure for the UI: surface what FED the target.
                # observed_total_vac = DOLA's total vacancy (includes seasonal
                # / second homes); active_market_vac = ACS DP04 active-market
                # subset used in the planning target calc.
                'observed_total_vacancy': observed_total_vac,
                'active_market_vacancy': active_market_vac,
                'target_vacancy_methodology': (
                    'active_market_5to7'
                    if active_market_vac is not None
                    else 'hud_default_5pct'
                ),
                'households_dola': hh_dola,
                'household_method': hh_method,
                'units_needed_dola': units_needed,
                'incremental_units_needed_dola': inc_units,
                'replacement': {
                    'annual_units': replacement_annual,
                    'cumulative_units': replacement_cumulative,
                    'method': (
                        'Age-banded annual permanent-loss rates (HUD Components '
                        'of Inventory Change-informed) applied to ACS DP04_0017E'
                        '-0026E year-built stock; calibrated against GG+A Pueblo '
                        '2021 (1,587 units/10yr). Additive to growth-based need.'
                    ),
                },
                'tenure_split': {
                    'owner_share': owner_share_dec,
                    'renter_share': renter_share_dec,
                    'target_vacancy_owner': TARGET_VACANCY_OWNER,
                    'target_vacancy_rental': TARGET_VACANCY_RENTAL,
                    'units_needed_tenure_adjusted': units_needed_tenure,
                    'incremental_units_needed_tenure_adjusted': inc_units_tenure,
                    'method': (
                        'SB24-174 convention (per Root Policy La Plata 2025): '
                        'households x tenure share / (1 - tenure target vacancy),'
                        ' summed. Alternative view alongside active_market_5to7.'
                    ),
                },
            },
            'source': {
                'components_change_url': url_components,
                'profiles_url': url_profiles,
                'households_url': households_url,
                'components_vintage': comp_vintage,
                'households_vintage': hh_vintage,
                'notes': ('Population and net migration from county components-of-change; '
                          'base-year households from the SDO county household file (the same edition '
                          'as the population; households_profile keeps the county profile\'s count), '
                          'units and vacancy from county profiles; households_dola '
                          'is the SDO county household file\'s own estimate or forecast for every year '
                          '(household_method "sdo_household_forecast"), falling back to population x the constant '
                          'base-year headship rate ("constant_headship") where the forecast has no value.')
            }
        }

        with open(os.path.join(OUT['proj_dir'], f"{cf}.json"), 'w', encoding='utf-8') as f:
            json.dump(payload, f)
        _log_file_written(os.path.join(OUT['proj_dir'], f"{cf}.json"), f"projections:{cf}")

    print(f"✓ DOLA projections written: {len(county_ids)}")

    # Build statewide aggregate (08.json) immediately after all county files exist.
    _build_state_projection_aggregate()


def _build_state_projection_aggregate():
    """Aggregate all 64 county projection files into a single statewide 08.json.

    This file is required by the HNA dashboard when the user selects the
    Colorado statewide geography (geoType='state', geoid='08').
    """
    county_files = sorted(glob.glob(os.path.join(OUT['proj_dir'], '08???.json')))
    if not county_files:
        print('⚠ No county projection files found; skipping statewide aggregate', file=sys.stderr)
        return

    county_data = []
    for path in county_files:
        try:
            with open(path, encoding='utf-8') as f:
                county_data.append(json.load(f))
        except Exception as e:
            print(f'⚠ Could not read {path}: {e}', file=sys.stderr)

    if not county_data:
        return

    years = county_data[0].get('years', [])
    n = len(years)

    def _sum_series(key):
        result = []
        for i in range(n):
            total = sum(
                d[key][i]
                for d in county_data
                if d.get(key) and len(d[key]) > i and d[key][i] is not None
            )
            result.append(round(total, 2))
        return result

    def _sum_housing_series(key):
        # A statewide total exists only for a year every county has a value
        # for. A sum that skipped a county would present fewer than 64
        # counties as Colorado, and nothing downstream could tell; such a
        # year is None, never a partial number (AGENTS.md, absence rule).
        result = []
        for i in range(n):
            values = []
            for d in county_data:
                series = (d.get('housing_need') or {}).get(key)
                v = series[i] if isinstance(series, list) and len(series) > i else None
                if v is None:
                    values = None
                    break
                values.append(v)
            result.append(round(sum(values), 2) if values is not None else None)
        return result

    def _sum_base_field(key):
        return sum(d['base'][key] for d in county_data if d.get('base') and d['base'].get(key))

    total_base_pop = _sum_base_field('population')
    total_base_hh = _sum_base_field('households')
    total_base_units = _sum_base_field('housing_units')
    base_headship = (total_base_hh / total_base_pop) if total_base_pop else 0

    weighted_cagr = sum(
        d.get('historic_cagr_10y', 0) * d['base'].get('population', 0)
        for d in county_data if d.get('base') and d['base'].get('population')
    )
    state_cagr = weighted_cagr / total_base_pop if total_base_pop else 0

    total_nm_20y = sum(d.get('net_migration_20y', 0) for d in county_data)

    weighted_vac = sum(
        d['housing_need'].get('target_vacancy', 0.05) * d['base'].get('housing_units', 0)
        for d in county_data if d.get('housing_need') and d.get('base')
    )
    state_target_vac = weighted_vac / total_base_units if total_base_units else 0.05

    def _weighted_housing_rate(key):
        # Housing-units-weighted mean over counties that report the rate.
        # The statewide summary cache can't supply these (its DP04 fields
        # hold counts, not rates), so the dashboard reads them from here.
        num = den = 0.0
        for d in county_data:
            v = (d.get('housing_need') or {}).get(key)
            u = (d.get('base') or {}).get('housing_units')
            if v is None or not u:
                continue
            num += v * u
            den += u
        return (num / den) if den else None

    state_active_market_vac = _weighted_housing_rate('active_market_vacancy')
    state_observed_total_vac = _weighted_housing_rate('observed_total_vacancy')

    rounded_total_base_hh = round(total_base_hh, 2)
    rounded_total_base_units = round(total_base_units, 2)

    # Derived statewide vacancy rate: percentage of units that are vacant.
    # Compute from the rounded aggregate base totals used in payload, and keep
    # 5 decimal places so housing_units ~= households / (1 - vacancy_rate/100)
    # remains within tolerance after serialization/rounding.
    # The profile's own households describe its units, so the vacancy rate uses them,
    # not the SDO household file's count that base.households now carries.
    profile_hh = round(sum(
        (d['base'].get('households_profile') or d['base'].get('households') or 0)
        for d in county_data if d.get('base')), 2)
    state_vacancy_rate = round(
        (1 - profile_hh / rounded_total_base_units) * 100, 5
    ) if rounded_total_base_units else 0.0
    vacancy_denominator = 1.0 - (state_vacancy_rate / 100.0)
    statewide_housing_units = round(
        profile_hh / vacancy_denominator, 2
    ) if vacancy_denominator > 0 else 0.0

    households_dola = _sum_housing_series('households_dola')
    units_needed_dola = _sum_housing_series('units_needed_dola')
    # One label per year: the method every county used, 'mixed' when the
    # forecast covered some counties and the headship fallback the others,
    # None when any county has no value for the year (the sum is incomplete).
    household_method = label_household_method(
        [(d.get('housing_need') or {}).get('household_method') for d in county_data], len(years)
    )
    if HNA_BASE_YEAR not in years:
        raise ValueError(f'State projection years missing base year {HNA_BASE_YEAR}')
    base_year_idx = years.index(HNA_BASE_YEAR)
    base_units_needed = units_needed_dola[base_year_idx] if units_needed_dola else None
    # A year with no statewide total has no statewide increment either.
    incremental_units_needed_dola = [
        round(v - base_units_needed, 2) if (v is not None and base_units_needed is not None) else None
        for v in units_needed_dola
    ]
    if base_year_idx >= len(incremental_units_needed_dola):
        raise ValueError(
            'State projection incremental_units_needed_dola array length mismatch '
            '(derived from units_needed_dola): '
            f'expected at least {base_year_idx + 1} elements, got {len(incremental_units_needed_dola)}'
        )
    if base_units_needed is not None:
        incremental_units_needed_dola[base_year_idx] = 0.0

    payload = {
        'updated': utc_now_z(),
        'countyFips': STATE_FIPS_CO,
        'stateFips': STATE_FIPS_CO,
        'label': 'Colorado (statewide)',
        'baseYear': HNA_BASE_YEAR,
        'years': years,
        'population_dola': _sum_series('population_dola'),
        'population_trend': _sum_series('population_trend'),
        'historic_cagr_10y': state_cagr,
        'net_migration': _sum_series('net_migration'),
        'net_migration_20y': round(total_nm_20y, 2),
        'base': {
            'population': round(total_base_pop, 2),
            'households': rounded_total_base_hh,
            'households_source': 'sum of county base households (SDO household file where it has the base year)',
            'households_profile': profile_hh,
            'housing_units': statewide_housing_units,
            'vacancy_rate': state_vacancy_rate,
            'headship_rate': base_headship,
        },
        'housing_need': {
            'target_vacancy': state_target_vac,
            'observed_total_vacancy': state_observed_total_vac,
            'active_market_vacancy': state_active_market_vac,
            'target_vacancy_methodology': (
                'active_market_5to7_units_weighted'
                if state_active_market_vac is not None
                else 'hud_default_5pct'
            ),
            'households_dola': households_dola,
            'household_method': household_method,
            'units_needed_dola': units_needed_dola,
            'incremental_units_needed_dola': incremental_units_needed_dola,
        },
        'source': {
            'components_change_url': SDO_RUN_SOURCES.get('components_change_url', 'https://storage.googleapis.com/co-publicdata/components-change-county.csv'),
            'profiles_url': 'https://storage.googleapis.com/co-publicdata/profiles-county.csv',
            'households_url': SDO_RUN_SOURCES.get('households_url', SDO_HOUSEHOLD_FORECAST_URL),
            'components_vintage': SDO_RUN_SOURCES.get('components_vintage'),
            'households_vintage': SDO_RUN_SOURCES.get('households_vintage'),
            'notes': (
                'Colorado statewide aggregate: sum of all 64 county projections. '
                'Population and net migration from county components-of-change; '
                'base-year households from the SDO county household file (same edition as the '
                'population), units and vacancy from county profiles; '
                'households after the base year follow the SDO county household '
                'forecast (household_method "sdo_household_forecast"), with population x '
                'the constant base-year headship rate as the fallback ("constant_headship"); '
                '"mixed" where counties differ within a year. A year any county has no '
                'value for is null in household_method and in the statewide households_dola, '
                'units_needed_dola and incremental_units_needed_dola, never a partial sum.'
            ),
        },
    }

    out_path = os.path.join(OUT['proj_dir'], f"{STATE_FIPS_CO}.json")
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(payload, f)
    _log_file_written(out_path, f"projections:{STATE_FIPS_CO}")
    print(f"✓ DOLA statewide projection written: {out_path}")


def build_geo_derived_inputs():
    """Precompute derived inputs used by municipal/CDP projection scaling.

    Output:
      data/hna/derived/geo-derived.json

    For each featured geo, compute:
    - share0: latest ACS5 population share of containing county
    - pop_cagr: annualized growth rate between two ACS5 years
    - relative_pop_cagr: pop_cagr minus county pop_cagr
    - headship_base + slope per year (households/population)

    These are surfaced on the HNA page so others can validate assumptions.
    """

    y0 = int(os.environ.get('HNA_ACS5_TREND_Y0', '2018'))
    y1 = int(os.environ.get('HNA_ACS5_TREND_Y1', '2023'))
    if y1 <= y0:
        y0, y1 = 2018, 2023

    vars_ = ['NAME', 'DP05_0001E', 'DP02_0001E', 'DP04_0001E']

    derived = {
        'updated': utc_now_z(),
        'acs5_years': {'y0': y0, 'y1': y1},
        'geos': {}
    }

    county_cache: dict[str, tuple[dict, str, dict, str]] = {}

    def get_county(county_geoid: str):
        if county_geoid in county_cache:
            return county_cache[county_geoid]
        r0, u0 = fetch_acs5_profile_year(y0, 'county', county_geoid, vars_)
        r1, u1 = fetch_acs5_profile_year(y1, 'county', county_geoid, vars_)
        county_cache[county_geoid] = (r0, u0, r1, u1)
        return county_cache[county_geoid]

    for g in FEATURED:
        geo_type = g['type']
        geoid = g['geoid']
        containing = g.get('containingCounty') if geo_type != 'county' else geoid
        if not containing:
            continue

        try:
            r0, u0 = fetch_acs5_profile_year(y0, geo_type, geoid, vars_)
            r1, u1 = fetch_acs5_profile_year(y1, geo_type, geoid, vars_)

            pop0 = safe_float(r0.get('DP05_0001E'))
            pop1 = safe_float(r1.get('DP05_0001E'))
            hh0 = safe_float(r0.get('DP02_0001E'))
            hh1 = safe_float(r1.get('DP02_0001E'))
            units1 = safe_float(r1.get('DP04_0001E'))

            head0 = (hh0 / pop0) if (hh0 is not None and pop0 and pop0 > 0) else None
            head1 = (hh1 / pop1) if (hh1 is not None and pop1 and pop1 > 0) else None
            head_slope = ((head1 - head0) / (y1 - y0)) if (head0 is not None and head1 is not None) else None
            pop_cagr = annual_growth_rate(pop0, pop1, (y1 - y0))

            c0, cu0, c1, cu1 = get_county(containing)
            cpop0 = safe_float(c0.get('DP05_0001E'))
            cpop1 = safe_float(c1.get('DP05_0001E'))
            county_cagr = annual_growth_rate(cpop0, cpop1, (y1 - y0))

            share0 = (pop1 / cpop1) if (geo_type != 'county' and pop1 is not None and cpop1 and cpop1 > 0) else (1.0 if geo_type == 'county' else None)
            rel_growth = (pop_cagr - county_cagr) if (pop_cagr is not None and county_cagr is not None and geo_type != 'county') else None

            derived['geos'][geoid] = {
                'type': geo_type,
                'label': g.get('label'),
                'containingCounty': containing,
                'acs5': {
                    'pop_y0': safe_int(pop0),
                    'pop_y1': safe_int(pop1),
                    'hh_y0': safe_int(hh0),
                    'hh_y1': safe_int(hh1),
                    'units_y1': safe_int(units1),
                    'headship_y0': head0,
                    'headship_y1': head1
                },
                'derived': {
                    'share0': share0,
                    'pop_cagr': pop_cagr,
                    'county_pop_cagr': county_cagr,
                    'relative_pop_cagr': rel_growth,
                    'headship_base': head1 if head1 is not None else head0,
                    'headship_slope_per_year': head_slope
                },
                'sources': {
                    'acs5_y0_url': u0,
                    'acs5_y1_url': u1,
                    'county_acs5_y0_url': cu0,
                    'county_acs5_y1_url': cu1
                }
            }

            print(f"✓ derived inputs {geo_type}:{geoid}")
        except Exception as e:
            print(f"✗ derived inputs {geo_type}:{geoid}: {e}", file=sys.stderr)

    out_path = os.path.join(OUT['derived_dir'], 'geo-derived.json')
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(derived, f)
    _log_file_written(out_path, 'derived:geo-derived')


def write_geo_config():
    # Allow CI to skip geo-config regeneration (e.g. when the file has been
    # manually expanded with TIGERweb-sourced geographies that Census ACS
    # may not return).  Accepts any truthy value: "true", "1", "yes", etc.
    if os.environ.get('SKIP_GEO_CONFIG', '').lower() in ('true', '1', 'yes'):
        print("ℹ geo-config: SKIP_GEO_CONFIG is set; keeping existing file", file=sys.stderr)
        return

    counties = fetch_counties()
    if not counties:
        # Network unavailable — preserve existing geo-config if present
        if os.path.exists(OUT['geo_config']):
            print("ℹ geo-config: network unavailable; keeping existing cached file", file=sys.stderr)
            return
    # Build place→county map once and share across places and CDPs to avoid
    # redundant API calls (fetch_place_county_map makes one request per county).
    place_county = fetch_place_county_map(counties) if counties else {}
    places = fetch_places(counties=counties, place_county=place_county)
    cdps = fetch_cdps(counties=counties, place_county=place_county)

    # Guard: if the existing geo-config has more geographies than Census ACS
    # returned, preserve it to avoid regressing a manually expanded config.
    if os.path.exists(OUT['geo_config']):
        try:
            with open(OUT['geo_config'], 'r', encoding='utf-8') as _f:
                existing = json.load(_f)
            existing_total = (len(existing.get('counties', [])) +
                              len(existing.get('places', [])) +
                              len(existing.get('cdps', [])))
            new_total = len(counties) + len(places) + len(cdps)
            if existing_total > new_total:
                print(f"⚠ geo-config: existing file has {existing_total} geographies vs {new_total} "
                      f"from Census ACS; keeping existing file to avoid regression. "
                      f"Set SKIP_GEO_CONFIG=false to force overwrite.", file=sys.stderr)
                return
        except Exception:
            pass  # can't read existing file; overwrite is fine

    payload = {
        'updated': utc_now_z(),
        'featured': FEATURED,
        'counties': counties,
        'places': places,
        'cdps': cdps,
        'source': {
            'county_list': 'TIGERweb State_County MapServer/1',
            'place_list': f"Census ACS 5-year {acs_start_year()} place names (Colorado; regenerated by build_hna_data.py via GitHub Actions)",
        }
    }
    with open(OUT['geo_config'], 'w', encoding='utf-8') as f:
        json.dump(payload, f)
    _log_file_written(OUT['geo_config'], 'geo-config')
    print(f"✓ geo-config counties: {len(counties)}, places: {len(places)}, cdps: {len(cdps)}")


def _log_step(name: str) -> None:
    """Print a timestamped section header to stdout."""
    print(f"\n── {name} [{utc_now_z()}] ──")


def _count_dir(path: str) -> int:
    """Return the number of files directly inside *path* (non-recursive)."""
    try:
        return sum(1 for e in os.scandir(path) if e.is_file())
    except FileNotFoundError:
        return 0


def _safe_getsize(path: str) -> int:
    """Return the byte size of *path*, or 0 if the file does not exist or cannot be read."""
    try:
        return os.path.getsize(path)
    except OSError:
        return 0


def _sum_dir_bytes(path: str) -> int:
    """Return total byte size of all files directly inside *path* (non-recursive)."""
    try:
        return sum(e.stat().st_size for e in os.scandir(path) if e.is_file())
    except FileNotFoundError:
        return 0


def _log_file_written(path: str, label: str) -> None:
    """Print file size after writing; warn to stderr on zero-byte output."""
    try:
        size = os.path.getsize(path)
    except OSError as e:
        print(f"⚠ could not stat {path}: {e}", file=sys.stderr)
        return
    if size == 0:
        print(f"⚠ wrote 0 bytes ({label}): {path}", file=sys.stderr)
    else:
        print(f"  ✓ wrote {size:,} bytes ({label}): {path}")


def _print_summary() -> None:
    """Print file counts and byte totals for every HNA output directory."""
    print("\n=== HNA Build file summary ===")
    # Expected counts reflect the full Colorado geography set processed by the pipeline:
    #   summary/     – one file per county (64) + places/CDPs (~480) = ~544 total
    #   lehd/        – one file per Colorado county (64)
    #   dola_sya/    – one file per Colorado county (64)
    #   projections/ – one file per Colorado county (64)
    rows = [
        ('geo-config.json', 1 if os.path.exists(OUT['geo_config']) else 0,
         _safe_getsize(OUT['geo_config']), 1),
        ('summary/', _count_dir(OUT['summary_dir']), _sum_dir_bytes(OUT['summary_dir']), 544),
        ('lehd/', _count_dir(OUT['lehd_dir']), _sum_dir_bytes(OUT['lehd_dir']), 64),
        ('dola_sya/', _count_dir(OUT['dola_dir']), _sum_dir_bytes(OUT['dola_dir']), 64),
        ('projections/', _count_dir(OUT['proj_dir']), _sum_dir_bytes(OUT['proj_dir']), 64),
        ('derived/', _count_dir(OUT['derived_dir']), _sum_dir_bytes(OUT['derived_dir']), 1),
    ]
    empty_labels = []
    for label, count, total_bytes, expected in rows:
        icon = '✓' if count >= expected else ('⚠' if count > 0 else '✗')
        if count > 0 and total_bytes == 0:
            empty_labels.append(label)
        print(f"  {icon} {label}: {count} file(s), {total_bytes:,} bytes (expected ≥{expected})")
    if empty_labels:
        print(f"  ⚠ zero-byte output detected in: {', '.join(empty_labels)}", file=sys.stderr)

    # Overall key presence check
    key = census_key()
    key_status = f'set ({len(key)} chars)' if key else 'NOT SET — Census API calls will be unauthenticated'
    print(f"  ℹ CENSUS_API_KEY: {key_status}")
    print(
        f"  ℹ Expected ACS1 HTTP 204 no-content responses: {_HTTP_NO_CONTENT_COUNT} "
        "(handled as no data so caller fallbacks can run)"
    )
    print(f"── Done [{utc_now_z()}] ──\n")


def stamp_home_value_cascade() -> None:
    """Restore summary median_home_value values from the committed cascade."""
    script = os.path.join(ROOT, 'scripts', 'hna', 'stamp_home_value_cascade.mjs')
    subprocess.run(['node', script], cwd=ROOT, check=True)


def main():
    phases = selected_build_phases()
    print(f"── HNA data build starting [{utc_now_z()}] ──")
    print(f"  ROOT: {ROOT}")
    print(f"  CENSUS_API_KEY: {'set' if census_key() else 'NOT SET'}")
    print(f"  ACS_START_YEAR: {acs_start_year()}")
    print(f"  SKIP_ACS: {os.environ.get('SKIP_ACS', 'false')}")
    print(f"  SKIP_LEHD: {os.environ.get('SKIP_LEHD', 'false')}")
    print(f"  SKIP_DOLA: {os.environ.get('SKIP_DOLA', 'false')}")
    print(f"  HNA_BUILD_PHASES: {','.join(sorted(phases))}")

    ensure_dirs()

    if 'geo-config' in phases:
        _log_step('geo-config')
        write_geo_config()

    if 'acs' in phases and os.environ.get('SKIP_ACS', '').lower() != 'true':
        _log_step('ACS summary cache')
        build_summary_cache()
        if os.environ.get('SKIP_DERIVED', '').lower() != 'true':
            _log_step('geo-derived inputs')
            build_geo_derived_inputs()
    elif 'acs' in phases:
        print('  ℹ Skipping ACS (SKIP_ACS=true)')

    if 'lehd' in phases and os.environ.get('SKIP_LEHD', '').lower() != 'true':
        _log_step('LEHD by county')
        build_lehd_by_county()
        _log_step('LEHD WAC annual snapshots (2019–2024)')
        build_lehd_wac_snapshots()
        _log_step('LEHD statewide aggregate (sum of county files)')
        build_lehd_statewide()
    elif 'lehd' in phases:
        print('  ℹ Skipping LEHD (SKIP_LEHD=true)')

    if 'dola' in phases and os.environ.get('SKIP_DOLA', '').lower() != 'true':
        _log_step('DOLA SYA by county')
        build_dola_sya_by_county()
        _log_step('DOLA projections by county')
        build_dola_projections_by_county()
    elif 'dola' in phases:
        print('  ℹ Skipping DOLA (SKIP_DOLA=true)')

    if 'stamp' in phases:
        _log_step('home-value cascade summary stamp')
        stamp_home_value_cascade()

    _print_summary()


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        import traceback
        traceback.print_exc()
        print(f"ERROR: {e}", file=sys.stderr)
        sys.exit(1)
