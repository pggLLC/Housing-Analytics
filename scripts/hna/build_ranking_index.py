#!/usr/bin/env python3
"""Build the HNA comparative ranking index.

Reads all data/hna/summary/{geoid}.json files and cross-references:
  - data/hna/projections/{countyFips5}.json  (population projections)
  - data/hna/chas_affordability_gap.json     (cost-burden by AMI tier)
  - data/co_ami_gap_by_county.json           (affordability gap units, county)
  - data/co_ami_gap_by_place.json            (affordability gap units, place;
                                              preferred for places/CDPs)

Writes:
  data/hna/ranking-index.json

Designed to run in GitHub Actions after build_hna_data.py completes.
"""

from __future__ import annotations

import argparse
import glob
import json
import math
import os
import sys
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
sys.path.insert(0, os.path.join(ROOT, "scripts", "lib"))

import transit_stops  # noqa: E402  (the one statewide stop-selection rule)

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

# Membership follows DOLA's planning and management regions, folded into
# six labels: Southwest = Region 9, San Luis Valley = Region 8, Western Slope
# = Regions 10 and 11 (Routt kept with the resort Mountains), Mountains =
# Regions 12 and 13 plus the resort/foothill counties of Region 3 and 4,
# Eastern Plains = Regions 1, 5, 6 and 14. Until 2026-10-14 twelve counties
# were misfiled (Montezuma under San Luis Valley, so Cortez never appeared
# beside Durango; Washington under Western Slope; Baca under Mountains).
# test/region-membership.test.js pins the regions.
REGIONS: dict[str, list[str]] = {
    "Front Range":   ["08001", "08005", "08013", "08014", "08019", "08031",
                      "08035", "08041", "08059", "08069", "08101", "08123"],
    "Western Slope": ["08029", "08045", "08051", "08053", "08077", "08081",
                      "08085", "08091", "08103", "08113"],
    "Mountains":     ["08015", "08027", "08037", "08043", "08047", "08049",
                      "08057", "08065", "08093", "08097", "08107", "08117",
                      "08119"],
    "Eastern Plains":["08009", "08011", "08017", "08025", "08039", "08055",
                      "08061", "08063", "08071", "08073", "08075", "08087",
                      "08089", "08095", "08099", "08115", "08121", "08125"],
    "San Luis Valley":["08003", "08021", "08023", "08079", "08105", "08109"],
    "Southwest":     ["08007", "08033", "08067", "08083", "08111"],
}

# Build reversed lookup: county fips -> region
COUNTY_REGION: dict[str, str] = {}
for _region, _fips_list in REGIONS.items():
    for _fips in _fips_list:
        COUNTY_REGION[_fips] = _region


_ACS_SENTINEL_THRESHOLD: float = -1_000_000.0
# Geographies where more than this fraction of critical metrics are null
# are flagged with hasIncompleteData: true in the ranking output.
_INCOMPLETE_DATA_THRESHOLD = 0.2
_MIN_RATE_DENOMINATOR = 50
_VACANCY_RENTER_BASE_FLOOR = 500

# QAP-aligned axis weights. CHFA's screenable QAP categories are Community
# Need (25 pts) and Geography / Opportunity (20 pts), roughly 55 / 45.
AXIS_WEIGHTS = {
    "community_need": 0.55,
    "opportunity": 0.45,
}

COMMUNITY_NEED_WEIGHTS = {
    "gap_pressure_score": 0.35,
    "cost_burden_pressure_score": 0.25,
    "affordability_intensity_score": 0.15,
    "future_pressure_score": 0.15,
    "overcrowding_score": 0.10,
}

OPPORTUNITY_WEIGHTS = {
    "opportunity_mobility_score": 0.35,
    "walkability_score": 0.25,
    "amenity_access_score": 0.25,
    "qct_dda_score": 0.15,
}

COMMUTER_AUGMENT_ALPHA = 0.20

GAP_COUNT_WEIGHT = 0.4
GAP_RATE_WEIGHT = 0.6

# --- Workforce gap (resident renters plus in-commuters) ------------------
#
# The resident gap counts affordable units against renter households who
# LIVE here. Both terms stop at the municipal boundary, so a place that has
# priced its workforce out reads as satisfied: push the households across
# the line and the gap goes to zero. 190 of 546 geographies carry a resident
# gap of exactly 0, and the arithmetic producing that 0 is correct.
#
# Exporting a workforce is not evidence that housing need was met. The
# commute is the unmet need. So the workforce reading puts the households
# of the people who commute in back on the demand side:
#
#   renter households here at or below 60% AMI
#   + households of today's in-commuters at or below 60% AMI
#   - rental units here affordable at or below 60% AMI
#
# The in-commuters' households come from data/hna/workforce-need.json
# (incommuter_households_le60): LODES in-commuters by pay tier through the
# ACS PUMS crosswalk (data/hna/workforce-ami-crosswalk.json), which turns
# jobs into households and a job's pay into household income against the
# county's limits. Until 2026-10 this reading set one low-wage job (CE01 +
# CE02) against one affordable unit: it counted jobs, not households, called
# every job under $40k a 60% AMI household, and counted jobs held by
# residents who were already on the demand side as renters or owners.
#
# Compared at 60% AMI -- NOT against the 30% AMI stock the resident gap
# uses. Naming this a 30% AMI figure would make it mean something other than
# it says.
# local_low_wage_jobs is still published, as context.
WORKFORCE_WAGE_BANDS = ("CE01", "CE02")
WORKFORCE_COUNTY_WAGE_BANDS = ("low", "medium")
WORKFORCE_SUPPLY_AMI_BAND = "60"
# Below this many households on the demand side the rate is not published:
# the same floor the other rate metrics use, for the same reason.
_MIN_WORKFORCE_JOBS = _MIN_RATE_DENOMINATOR
COST_ALL_RENTER_WEIGHT = 0.40
COST_SEVERE_WEIGHT = 0.30
COST_DEEP_TIER_WEIGHT = 0.30
AFFORDABILITY_HOMEBUYER_WEIGHT = 0.50
AFFORDABILITY_RENTER_WEIGHT = 0.50
FUTURE_UNITS_WEIGHT = 0.70
FUTURE_SENIOR_WEIGHT = 0.30
CONFIDENCE_PENALTY_PER_IMPUTED_FACTOR = 0.03
CONFIDENCE_PENALTY_PER_APPROXIMATED_FIELD = 0.01
MIN_CONFIDENCE_MULTIPLIER = 0.85


def utc_now_z() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def acs_or_none(val):
    """ACS value, or None when the source did not publish one.

    safe_float() maps a missing value to 0.0, which is correct for the many
    call sites that accumulate or count. It is wrong for a PUBLISHED scalar
    metric: `Number(null) === 0` is the defect this repository is built to
    prevent, and Python's int(safe_float(None)) is the same defect in another
    language. A median household income of $0 is not a measurement.

    Until this existed, 83 geographies published median_hh_income: 0 and
    median_home_value: 0 — Seven Hills CDP, Smeltertown, Eldora among them —
    every one of which reads as a measured figure.

    Note the downstream guards were ALREADY written as `median_income > 0`,
    i.e. the authors knew zero was unusable. They just published it anyway.
    """
    if val is None:
        return None
    try:
        f = float(val)
    except (TypeError, ValueError, OverflowError):
        return None
    # The Census sentinel for "not available for this geography".
    if f <= _ACS_SENTINEL_THRESHOLD:
        return None
    return f


def safe_float(val, default: float = 0.0) -> float:
    """Convert value to float, returning *default* on failure or sentinel.

    ACS API responses include -666666666 for variables that are "not
    available" for a geography.  Passing this value through to ranking
    calculations produces wildly incorrect sort results, so any numeric
    value ≤ ``_ACS_SENTINEL_THRESHOLD`` is treated as missing and mapped
    to *default*.
    """
    if val is None:
        return default
    try:
        f = float(val)
        if f <= _ACS_SENTINEL_THRESHOLD:
            return default
        return f
    except (TypeError, ValueError, OverflowError):
        return default




def round_like_math_round(value: float) -> int:
    """Round a whole-unit figure the way the page does (JavaScript Math.round).

    Python's round() is banker's rounding: 352.5 becomes 352 while the HNA page,
    rounding the same ledger value with Math.round, shows 353. The index and the
    page must agree (test/hna-projection-integrity.test.js); the SDO household
    forecast (#2260) produced the first exact half, El Jebel's 352.5. This is
    floor(x + 0.5), Math.round's rule, which also sends a negative half toward
    zero (-352.5 -> -352) where _round_half_up below would give -353.
    """
    return int(math.floor(value + 0.5))


def _load_json(path: str) -> dict | list | None:
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (FileNotFoundError, json.JSONDecodeError) as exc:
        print(f"  [warn] could not load {path}: {exc}", file=sys.stderr)
        return None


# ---------------------------------------------------------------------------
# Transit zone share — DISPLAY-ONLY (#1971, owner decision on #1937/#1943)
# ---------------------------------------------------------------------------
#
# The per-geography share of the HB26-1065 transit-zone screening radius (and
# of CHFA's ½-mile TOD distance) is copied into the index so a surface that
# already reads the index can show it. It is NOT a need or opportunity factor:
# it enters no score, rank, weight, percentile or composite. build() attaches
# it only AFTER every score and rank has been assigned, and
# tests/test_ranking_index_transit_zone.py rebuilds the index with the source
# file perturbed and with it missing, and fails if any other field moves.
#
# Values are copied verbatim, never recomputed or coerced. A geography the
# source does not cover, or a missing source file, gets null values with an
# unavailableReason — never a 0, which would read as "no transit" (#1480).
TRANSIT_ZONE_REL_PATH = "data/hna/transit-zone-by-geography.json"
TRANSIT_ZONE_PATH = os.path.join(ROOT, TRANSIT_ZONE_REL_PATH)

# Per-geography fields copied from the source record. The *_is_exact flags are
# what make a 0 or a 1 honest: the source publishes an absolute only when it is
# proven, and these say which ones are (null = not applicable to this value).
TRANSIT_ZONE_FIELDS = (
    "share_within_radius_confirmed",
    "share_within_radius_any",
    "share_within_half_mile_confirmed",
    "confirmed_stops_inside",
    "zero_is_exact",
    "half_mile_zero_is_exact",
    "full_is_exact",
    "any_full_is_exact",
    "half_mile_full_is_exact",
    "nearest_confirmed_stop_to_boundary_miles",
    "max_boundary_vertex_distance_to_confirmed_stop_miles",
    "nearest_confirmed_stop",
)
_TRANSIT_ZONE_FLAGS = {f for f in TRANSIT_ZONE_FIELDS if f.endswith("_is_exact")}
# Source meta copied into metadata.transitZone: only fields that change when
# the content does. The source's `generated` / `stops_generated` stamps are
# deliberately NOT copied: they move on every weekly run even when no
# geography changes, and copying them would force a full chain rebuild (and
# ~570 timestamp-only files) every week. Surfaces that judge staleness read the
# source file's own stamps (js/transit-zone.js).
TRANSIT_ZONE_META_FIELDS = (
    "stops_file",
    "radius_miles",
    "radius_source",
    "qap_tod_miles",
)


def _transit_zone_value(field: str, value: Any) -> Any:
    """Copy one source value, keeping only the types it may honestly hold."""
    if value is None:
        return None
    if field in _TRANSIT_ZONE_FLAGS:
        return value if isinstance(value, bool) else None
    if field == "nearest_confirmed_stop":
        return dict(value) if isinstance(value, dict) else None
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return value if math.isfinite(value) else None


def load_transit_zone() -> tuple[dict, dict[str, dict]]:
    """Return (metadata block, {geoid: record}) for the display-only copy.

    Read at call time from TRANSIT_ZONE_PATH so the guard test can point it at
    a perturbed or missing file.
    """
    doc = _load_json(TRANSIT_ZONE_PATH)
    geos = doc.get("geographies") if isinstance(doc, dict) else None
    meta_src = (doc.get("meta") or {}) if isinstance(doc, dict) else {}
    meta: dict[str, Any] = {
        "source": TRANSIT_ZONE_REL_PATH,
        "displayOnly": True,
        "note": (
            "Display-only. Copied from the source after every score and rank is "
            "assigned; it is not an input to any score, rank, weight, percentile "
            "or composite. Straight-line distance, confirmed stops only unless "
            "the field says _any."
        ),
    }
    for key in TRANSIT_ZONE_META_FIELDS:
        meta[key] = meta_src.get(key)
    if not isinstance(geos, dict):
        meta["unavailableReason"] = (
            f"{TRANSIT_ZONE_REL_PATH} could not be read, so no geography has a transit zone share."
        )
        return meta, {}
    meta["unavailableReason"] = None
    return meta, {str(k): v for k, v in geos.items() if isinstance(v, dict)}


def transit_zone_record(geoid: str, records: dict[str, dict], meta: dict) -> dict:
    """The per-row display-only transit block. Absent means null plus a reason."""
    rec = records.get(geoid)
    out: dict[str, Any] = {}
    if rec is None:
        for field in TRANSIT_ZONE_FIELDS:
            out[field] = None
        out["unavailableReason"] = meta.get("unavailableReason") or (
            f"{TRANSIT_ZONE_REL_PATH} has no record for this geography."
        )
        return out
    for field in TRANSIT_ZONE_FIELDS:
        out[field] = _transit_zone_value(field, rec.get(field))
    reason = rec.get("unavailableReason")
    if not reason and out["share_within_radius_confirmed"] is None:
        reason = f"{TRANSIT_ZONE_REL_PATH} publishes no transit zone share for this geography."
    out["unavailableReason"] = reason or None
    return out


def transit_zone_copy_disagreements(index_doc: dict) -> list[str]:
    """What in an index's transit copy disagrees with the source file now.

    The one definition of "the copy is current", shared by the freshness test
    and scripts/hna/check_transit_zone_copy.py (the weekly workflow's gate).
    Compares content only — every row's block and the copied meta fields —
    so a source rewritten with nothing but new stamps is still current.
    """
    meta, records = load_transit_zone()
    index_meta = (index_doc.get("metadata") or {}).get("transitZone")
    out: list[str] = []
    if index_meta != meta:
        out.append("metadata.transitZone")
    for row in index_doc.get("rankings") or []:
        geoid = str(row.get("geoid"))
        if row.get("transitZone") != transit_zone_record(geoid, records, meta):
            out.append(geoid)
    return out


_alias_doc = _load_json(os.path.join(ROOT, "data", "hna", "place-phantom-aliases.json")) or {}
PHANTOM_ALIAS_GEOIDS = set(str(k).zfill(7) for k in (_alias_doc.get("aliases", {}) or {}))


def is_phantom_alias_geoid(geoid: str) -> bool:
    return str(geoid).zfill(7) in PHANTOM_ALIAS_GEOIDS


# ---------------------------------------------------------------------------
# Load cross-reference datasets
# ---------------------------------------------------------------------------

def load_ami_gap() -> dict[str, dict]:
    """Return dict keyed by 5-digit county FIPS with AMI gap metrics."""
    path = os.path.join(ROOT, "data", "co_ami_gap_by_county.json")
    data = _load_json(path)
    if not data:
        return {}
    result: dict[str, dict] = {}
    counties = data.get("counties", [])
    if isinstance(counties, list):
        for c in counties:
            fips = str(c.get("fips", "")).zfill(5)
            if fips:
                result[fips] = c
    return result


def load_ami_gap_by_place() -> dict[str, dict]:
    """Return dict keyed by 7-digit place GEOID with place-specific AMI gap metrics.

    This file is produced by ``scripts/hna/build_place_ami_gap.py`` and replaces
    the previous behaviour of proportionally scaling county aggregates by
    population share. Place-specific data fixes the systemic bug where two
    places in the same county (e.g. Fruita and Clifton, both Mesa County)
    appeared to have identical AMI mix profiles. When this file is missing
    or a particular place is absent, callers fall back to county-scaled.
    """
    path = os.path.join(ROOT, "data", "co_ami_gap_by_place.json")
    data = _load_json(path)
    if not data:
        return {}
    places = data.get("places", {})
    if isinstance(places, dict):
        # Normalize keys to 7-digit
        return {str(k).zfill(7): v for k, v in places.items()}
    return {}


def load_chas() -> dict[str, dict]:
    """Return dict keyed by 5-digit county FIPS with CHAS cost-burden data."""
    path = os.path.join(ROOT, "data", "hna", "chas_affordability_gap.json")
    data = _load_json(path)
    if not data:
        return {}
    counties = data.get("counties", {})
    if isinstance(counties, dict):
        return counties
    return {}


def load_place_chas() -> dict[str, dict]:
    """Return dict keyed by 7-digit place GEOID with TIGER-apportioned place CHAS.

    Produced by ``scripts/hna/build_place_chas.py`` via area-weighted tract
    apportionment of HUD CHAS 2018-2022 against TIGER 2024 place boundaries.
    Each record carries the same ``renter_hh_by_ami`` schema as the county
    file. When a place is absent (no TIGER coverage), callers fall back to
    the county aggregate so the ranking-index always emits a value.
    """
    path = os.path.join(ROOT, "data", "hna", "place-chas.json")
    data = _load_json(path)
    if not data:
        return {}
    places = data.get("places", {})
    if isinstance(places, dict):
        return {str(k).zfill(7): v for k, v in places.items()}
    return {}


def _affordable_units_at_band(place_gap_rec, county_gap_rec, geo_type, band):
    """Rental units affordable at or below ``band``% AMI, or None if unknown.

    The two source files store the SAME quantity with opposite signs, and the
    place file's key name is the reverse of its contents:

      co_ami_gap_by_place.json   gap_units_minus_households_le_ami_pct
                                 actually holds households - units
                                 (positive = deficit)  => units = hh - value
      co_ami_gap_by_county.json  holds units - households
                                 (negative = deficit)  => units = hh + value

    That is not a convention worth trusting from a distance, so it is stated
    here and matched to the sign handling already in build_entry().
    """
    if place_gap_rec:
        hh = place_gap_rec.get("households_le_ami_pct", {}).get(band)
        val = place_gap_rec.get("gap_units_minus_households_le_ami_pct", {}).get(band)
        if hh is not None and val is not None:
            return max(0.0, safe_float(hh) - safe_float(val))
    if geo_type == "county" and county_gap_rec:
        hh = county_gap_rec.get("households_le_ami_pct", {}).get(band)
        val = county_gap_rec.get("gap_units_minus_households_le_ami_pct", {}).get(band)
        if hh is not None and val is not None:
            return max(0.0, safe_float(hh) + safe_float(val))
    return None


def _renter_households_at_band(place_gap_rec, county_gap_rec, geo_type, band):
    """Renter households at or below ``band``% AMI, from the same record
    _affordable_units_at_band reads its units from, or None if unknown."""
    rec = place_gap_rec or (county_gap_rec if geo_type == "county" else None)
    hh = (rec or {}).get("households_le_ami_pct", {}).get(band)
    if hh is None or (place_gap_rec and place_gap_rec.get("gap_units_minus_households_le_ami_pct", {}).get(band) is None):
        return None
    return safe_float(hh)


def _local_low_wage_jobs(place_lehd_blob, county_lehd_rec, geo_type):
    """Jobs LOCATED here paying <= $3,333/month, or None if unknown.

    Workplace-side LODES, so this counts the jobs a place hosts regardless of
    where the people filling them sleep. A place cannot export this number the
    way it can export its resident households.

    No county-proportional fallback: a place without its own LODES record gets
    None, not a share of its county. A scaled guess would be indistinguishable
    in the output from a measured value, and this metric exists precisely
    because a plausible-looking number hid a real one.
    """
    if place_lehd_blob:
        vals = [place_lehd_blob.get(b) for b in WORKFORCE_WAGE_BANDS]
        if all(v is not None for v in vals):
            return int(sum(safe_float(v) for v in vals))
    if geo_type == "county" and county_lehd_rec:
        annual_wages = county_lehd_rec.get("annualWages") or {}
        if annual_wages:
            latest = max(annual_wages)
            band_counts = annual_wages.get(latest) or {}
            vals = [band_counts.get(b) for b in WORKFORCE_COUNTY_WAGE_BANDS]
            if all(v is not None for v in vals):
                return int(sum(safe_float(v) for v in vals))
    return None


def load_place_lehd() -> dict[str, dict]:
    """Return dict keyed by 7-digit place GEOID with TIGER-apportioned place LEHD.

    Produced by ``scripts/hna/build_place_lehd.py`` from county-level LEHD
    WAC tables apportioned by place-pop share across each county the place
    spans. Each record's ``lehd`` block exposes ``inflow`` / ``within`` /
    ``outflow`` / ``C000`` in the same shape as the county LEHD files.
    """
    path = os.path.join(ROOT, "data", "hna", "place-lehd.json")
    data = _load_json(path)
    if not data:
        return {}
    places = data.get("places", {})
    if isinstance(places, dict):
        return {str(k).zfill(7): v for k, v in places.items()}
    return {}


def load_vacancy_status() -> dict[str, dict]:
    """Return ACS B25004 vacancy-status records keyed by GEOID.

    The cache is produced by ``scripts/hna/build_vacancy_status.py`` from
    Census Reporter. It lets the ranking index separate active-market
    vacancy from seasonal/recreational vacant stock.
    """
    path = os.path.join(ROOT, "data", "hna", "vacancy-status.json")
    data = _load_json(path)
    if not data or not isinstance(data, dict):
        return {}
    geographies = data.get("geographies", {})
    if isinstance(geographies, dict):
        return {str(k): v for k, v in geographies.items()}
    return {}


def load_lehd_index() -> dict[str, dict]:
    """Return dict keyed by 5-digit county FIPS with LEHD commuting data.

    Only county-level LEHD files (8-digit filenames like '08001.json') are
    loaded; place/CDP files are excluded because they roll up to county.
    """
    lehd_dir = os.path.join(ROOT, "data", "hna", "lehd")
    result: dict[str, dict] = {}
    if not os.path.isdir(lehd_dir):
        return result
    for fname in sorted(os.listdir(lehd_dir)):
        if not fname.endswith(".json"):
            continue
        fips = fname[:-5].zfill(5)
        # Only 5-digit county FIPS files (e.g. 08001.json)
        if len(fips) != 5:
            continue
        data = _load_json(os.path.join(lehd_dir, fname))
        if data and isinstance(data, dict):
            result[fips] = data
    return result


def load_projection(county_fips5: str) -> dict | None:
    """Load DOLA population projection for a county."""
    path = os.path.join(ROOT, "data", "hna", "projections", f"{county_fips5}.json")
    return _load_json(path)


_PLACE_PROJECTIONS: dict | None = None


def load_place_projections() -> dict:
    """Per-place 20-year need, apportioned from the county DOLA projection.

    data/hna/projections/places.json covers 472 places and splits each county's
    projection by a documented blend — 0.5 x household share + 0.5 x permit
    share, clamped to [0, 1.0] (the 0.005 floor was removed 4 Nov 2026). The permit half is the point: it puts
    growth where building is actually happening.

    This file already existed and js/hna/hna-renderers.js already read it, so
    the HNA page has been showing a place its own figure while THIS builder
    apportioned the same county projection by current population share. Two
    producers of one number: Longmont's page said 9,387 and its rank was
    computed from 3,693. Across the 367 places where both produced a positive
    figure, 188 differed by more than 25%.

    Population share assumes twenty years of growth distribute exactly like
    today's population, which is the opposite of what a projection is for. The
    blended share is the better-documented method and the one already on screen,
    so the score follows the page rather than the page following the score.
    """
    global _PLACE_PROJECTIONS
    if _PLACE_PROJECTIONS is None:
        doc = _load_json(os.path.join(ROOT, "data", "hna", "projections", "places.json"))
        _PLACE_PROJECTIONS = (doc or {}).get("places", {}) or {}
    return _PLACE_PROJECTIONS


_WORKFORCE_NEED: dict | None = None


def load_workforce_need() -> dict:
    """Present in-commuter need by geoid, from data/hna/workforce-need.json.

    scripts/hna/build_workforce_need.py builds it: the people who commute in
    (LEHD LODES, by pay tier), turned into households at or below 120% AMI by
    the ACS PUMS crosswalk, at two stated shares who would move closer, 25%
    and 50%. No statewide source measures that share, so both are kept.
    Counties and places share one id space (5- and 7-digit geoids).
    """
    global _WORKFORCE_NEED
    if _WORKFORCE_NEED is None:
        doc = _load_json(os.path.join(ROOT, "data", "hna", "workforce-need.json")) or {}
        merged = {}
        merged.update(doc.get("counties") or {})
        merged.update(doc.get("places") or {})
        _WORKFORCE_NEED = merged
    return _WORKFORCE_NEED


def incommuter_need(geoid: str | None) -> tuple[int | None, int | None]:
    """(25% scenario, 50% scenario) homes for today's in-commuters, or
    (None, None) when the geography has no record. Never 0 for unknown."""
    rec = load_workforce_need().get(geoid) if geoid else None
    n = (rec or {}).get("present_incommuter_need") or {}
    low, high = n.get("move_closer_25"), n.get("move_closer_50")
    if not isinstance(low, (int, float)) or isinstance(low, bool):
        return None, None
    if not isinstance(high, (int, float)) or isinstance(high, bool):
        high = None
    return int(low), (int(high) if high is not None else None)


def incommuter_households_le60(geoid: str | None) -> int | None:
    """Households of today's in-commuters at or below 60% AMI, every one of
    them (no move-closer share), or None when the geography has no record."""
    rec = load_workforce_need().get(geoid) if geoid else None
    v = (rec or {}).get("incommuter_households_le60")
    if not isinstance(v, (int, float)) or isinstance(v, bool):
        return None
    return int(v)


def load_sya(county_fips5: str) -> dict | None:
    """Load DOLA single-year-age projection for a county."""
    path = os.path.join(ROOT, "data", "hna", "dola_sya", f"{county_fips5}.json")
    return _load_json(path)


def load_county_populations() -> dict[str, int]:
    """Return dict keyed by 5-digit county FIPS with ACS population.

    Reads DP05_0001E from each county summary file so that place/CDP
    in-commuter counts can be scaled by the place's share of county
    population rather than being assigned the full county inflow.
    """
    summary_dir = os.path.join(ROOT, "data", "hna", "summary")
    result: dict[str, int] = {}
    if not os.path.isdir(summary_dir):
        return result
    for fname in sorted(os.listdir(summary_dir)):
        if not fname.endswith(".json"):
            continue
        fips = fname[:-5]
        if is_phantom_alias_geoid(fips):
            continue
        # Only 5-digit county FIPS files (e.g. 08013.json)
        if len(fips) != 5:
            continue
        data = _load_json(os.path.join(summary_dir, fname))
        if data and isinstance(data, dict):
            pop = safe_float(data.get("acsProfile", {}).get("DP05_0001E", 0))
            if pop > 0:
                result[fips] = int(pop)
    return result


def load_summary_populations() -> dict[str, int]:
    """Return ACS population keyed by any summary GEOID."""
    summary_dir = os.path.join(ROOT, "data", "hna", "summary")
    result: dict[str, int] = {}
    if not os.path.isdir(summary_dir):
        return result
    for fname in sorted(os.listdir(summary_dir)):
        if not fname.endswith(".json"):
            continue
        geoid = fname[:-5]
        if is_phantom_alias_geoid(geoid):
            continue
        data = _load_json(os.path.join(summary_dir, fname))
        if data and isinstance(data, dict):
            pop = safe_float(data.get("acsProfile", {}).get("DP05_0001E"))
            if pop > 0:
                result[geoid] = int(pop)
    return result


def _load_tract_populations() -> dict[str, float]:
    path = os.path.join(ROOT, "data", "market", "acs_tract_metrics_co.json")
    data = _load_json(path) or {}
    tracts = data.get("tracts", []) if isinstance(data, dict) else []
    result: dict[str, float] = {}
    for rec in sorted(tracts, key=lambda r: str(r.get("geoid", ""))):
        geoid = str(rec.get("geoid", ""))
        pop = safe_float(rec.get("pop"))
        if geoid and pop > 0:
            result[geoid] = pop
    return result


def _weighted(values: list[tuple[float, float]]) -> float | None:
    ordered = sorted(values, key=lambda item: (float(item[0]), float(item[1])))
    den = sum((Decimal(str(w)) for _v, w in ordered if w > 0), Decimal("0"))
    if den <= 0:
        return None
    num = sum((Decimal(str(v)) * Decimal(str(w)) for v, w in ordered if w > 0), Decimal("0"))
    return float(num / den)


def _round_half_up(value: float, places: int = 1) -> float:
    quant = Decimal("1") if places <= 0 else Decimal("1").scaleb(-places)
    return float(Decimal(str(value)).quantize(quant, rounding=ROUND_HALF_UP))


def _haversine_miles(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    radius_mi = 3958.8
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlambda / 2) ** 2
    return radius_mi * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def _load_point_features(rel_path: str) -> list[tuple[float, float]]:
    data = _load_json(os.path.join(ROOT, rel_path)) or {}
    result: list[tuple[float, float]] = []
    features = data.get("features", []) if isinstance(data, dict) else []
    for feat in sorted(
        features,
        key=lambda f: tuple(f.get("geometry", {}).get("coordinates", [])) if isinstance(f, dict) else (),
    ):
        geom = feat.get("geometry", {})
        coords = geom.get("coordinates", [])
        if geom.get("type") == "Point" and len(coords) >= 2:
            lon = safe_float(coords[0], default=float("nan"))
            lat = safe_float(coords[1], default=float("nan"))
            if math.isfinite(lat) and math.isfinite(lon):
                result.append((lat, lon))
    return sorted(result)


# Transit part of amenity_access_score (owner decision 2026-09-27). The stops
# are the statewide file's, selected by scripts/lib/transit_stops.py: confirmed
# public scheduled stops (CDOT and/or an agency feed; no private shuttles, no
# demand-response). A place with none within TRANSIT_RADIUS_MILES of its
# centroid but with an OpenStreetMap-only stop in range is scored on the
# OpenStreetMap-only stops instead of 0, and says so in
# metrics.transit_stop_basis. tests/test_transit_stop_selection.py pins both.
TRANSIT_STOPS_REL_PATH = transit_stops.STATEWIDE_STOPS_REL
TRANSIT_RADIUS_MILES = 3.0


def load_transit_points() -> tuple[list[tuple[float, float]], list[tuple[float, float]]]:
    """(confirmed points, OpenStreetMap-only fallback points), each sorted (lat, lon)."""
    stops = transit_stops.load_stops(os.path.join(ROOT, TRANSIT_STOPS_REL_PATH))
    return (
        transit_stops.points(stops[transit_stops.BASIS_CONFIRMED]),
        transit_stops.points(stops[transit_stops.BASIS_OSM_FALLBACK]),
    )


def _rounded_miles(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """The distance amenity_component compares with its radius."""
    return round(_haversine_miles(lat1, lon1, lat2, lon2), 4)


def amenity_component(lat: float, lon: float, points: list[tuple[float, float]], radius: float) -> tuple[float, int]:
    """(0-100 score, count within radius) for one amenity type at a centroid."""
    distances = sorted(_rounded_miles(lat, lon, plat, plon) for plat, plon in points)
    within = [d for d in distances if d <= radius]
    nearest = min(distances) if distances else None
    count_score = min(len(within), 5) / 5 * 40
    distance_score = 0.0
    if nearest is not None and nearest <= radius:
        distance_score = max(0.0, (1 - nearest / radius) * 60)
    return _round_half_up(min(100.0, count_score + distance_score), 0), len(within)


def transit_stops_meta() -> dict:
    """metadata.transitStops: which stops the transit component used.

    stops_content_sha256 is the stop file's content fingerprint (features,
    never stamps); scripts/hna/check_transit_stop_copies.py compares it with
    the file so the weekly refresh rebuilds only when a stop changed.
    """
    confirmed, osm_fallback = load_transit_points()
    return {
        "source": TRANSIT_STOPS_REL_PATH,
        "selection": "scripts/lib/transit_stops.py",
        "radius_miles": TRANSIT_RADIUS_MILES,
        "confirmed_stops": len(confirmed),
        "openstreetmap_fallback_candidates": len(osm_fallback),
        "stops_content_sha256": transit_stops.content_fingerprint(os.path.join(ROOT, TRANSIT_STOPS_REL_PATH)),
        "note": (
            "Transit part of amenity_access_score: confirmed public scheduled stops (CDOT and/or an "
            "agency feed; no private shuttles, no demand-response). A place with none within "
            "radius_miles but an OpenStreetMap-only stop there is scored on the OpenStreetMap-only "
            "stops; metrics.transit_stop_basis says which. School-bus names and school-service tags "
            "are excluded from both classes by the shared selection rule."
        ),
    }


def load_fixed_amenity_points() -> dict[str, tuple[list[tuple[float, float]], float]]:
    """{type: (points, radius miles)} for the amenity types scored on a fixed list.

    Transit is not here: its stops are chosen per centroid (select_transit_points).
    """
    return {
        "grocery": (_load_point_features("data/amenities/grocery_co.geojson"), 8.0),
        "healthcare": (_load_point_features("data/amenities/healthcare_co.geojson"), 10.0),
        "schools": (_load_point_features("data/amenities/schools_co.geojson"), 6.0),
    }


def select_transit_points(lat: float, lon: float, confirmed, osm_fallback) -> tuple[str, list[tuple[float, float]]]:
    """(transit_stop_basis, the stops this centroid's transit score uses)."""
    return transit_stops.select_for_point(
        lat, lon, TRANSIT_RADIUS_MILES, confirmed, osm_fallback, _rounded_miles
    )


def build_opportunity_context() -> dict[str, dict]:
    """Aggregate tract/amenity opportunity layers to place and county GEOIDs.

    Place tract aggregation is population-weighted using tract population times
    share_of_tract_area. When tract population is unavailable, share_of_place_area
    provides a deterministic fallback. County rows are county-context aggregates.
    """
    membership_data = _load_json(os.path.join(ROOT, "data", "hna", "place-tract-membership.json")) or {}
    memberships = membership_data.get("places", {}) if isinstance(membership_data, dict) else {}
    tract_pop = _load_tract_populations()

    oi = _load_json(os.path.join(ROOT, "data", "market", "opportunity_insights_co.json")) or {}
    mobility_by_tract = {
        str(k): safe_float(v.get("mobilityIndex"), default=float("nan"))
        for k, v in sorted((oi.get("tracts", {}) if isinstance(oi, dict) else {}).items())
    }

    walk_data = _load_json(os.path.join(ROOT, "data", "market", "walkability_scores_co.json")) or {}
    walk_by_tract = {}
    walk_rows = walk_data.get("tracts", []) if isinstance(walk_data, dict) else []
    for rec in sorted(walk_rows, key=lambda r: str(r.get("geoid", ""))):
        geoid = str(rec.get("geoid", ""))
        walk = safe_float(rec.get("walk_score"), default=float("nan"))
        transit = safe_float(rec.get("transit_score"), default=float("nan"))
        if geoid and math.isfinite(walk) and math.isfinite(transit):
            walk_by_tract[geoid] = (walk + transit) / 2
        elif geoid and math.isfinite(walk):
            walk_by_tract[geoid] = walk

    qct_tracts_seen = set()
    qct = _load_json(os.path.join(ROOT, "data", "qct-colorado.json")) or {}
    qct_features = qct.get("features", []) if isinstance(qct, dict) else []
    for feat in sorted(qct_features, key=lambda f: str(f.get("properties", {}).get("GEOID", ""))):
        geoid = str(feat.get("properties", {}).get("GEOID", ""))
        if len(geoid) == 11:
            qct_tracts_seen.add(geoid)
    qct_tracts = sorted(qct_tracts_seen)
    qct_tract_lookup = set(qct_tracts)

    dda_counties_seen = set()
    dda = _load_json(os.path.join(ROOT, "data", "dda-colorado.json")) or {}
    dda_features = dda.get("features", []) if isinstance(dda, dict) else []
    for feat in sorted(dda_features, key=lambda f: str(f.get("properties", {}).get("GEOID", ""))):
        geoid = str(feat.get("properties", {}).get("GEOID", ""))
        if len(geoid) == 5:
            dda_counties_seen.add(geoid)
    dda_counties = sorted(dda_counties_seen)
    dda_county_lookup = set(dda_counties)

    centroids_data = _load_json(os.path.join(ROOT, "data", "co-place-centroids.json")) or {}
    centroids = centroids_data.get("byGeoid", {}) if isinstance(centroids_data, dict) else {}
    amenities = load_fixed_amenity_points()
    # Transit is chosen per centroid (select_transit_points), not a fixed list.
    transit_confirmed, transit_osm_fallback = load_transit_points()
    populations = load_summary_populations()

    place_context: dict[str, dict] = {}
    county_parts: dict[str, list[tuple[dict, float]]] = {}

    for place_geoid, place in sorted(memberships.items()):
        tract_rows = place.get("tracts", [])
        mobility_vals: list[tuple[float, float]] = []
        walk_vals: list[tuple[float, float]] = []
        qct_num = 0.0
        qct_den = 0.0
        counties_seen: set[str] = set()
        for row in sorted(tract_rows, key=lambda r: str(r.get("tract_geoid", ""))):
            tract = str(row.get("tract_geoid", ""))
            counties_seen.add(tract[:5])
            share = safe_float(row.get("share_of_tract_area", row.get("share_of_place_area", 0)))
            fallback_share = safe_float(row.get("share_of_place_area", 0))
            weight = tract_pop.get(tract, 0) * share
            if weight <= 0:
                weight = fallback_share
            mob = mobility_by_tract.get(tract)
            if isinstance(mob, (int, float)) and math.isfinite(mob):
                mobility_vals.append((mob, weight))
            walk = walk_by_tract.get(tract)
            if isinstance(walk, (int, float)) and math.isfinite(walk):
                walk_vals.append((walk, weight))
            qct_den += max(weight, 0)
            if tract in qct_tract_lookup:
                qct_num += max(weight, 0)

        mobility_score = _weighted(mobility_vals)
        walkability_score = _weighted(walk_vals)
        qct_share = (qct_num / qct_den) if qct_den > 0 else 0.0
        containing_county = sorted(counties_seen)[0] if counties_seen else str(place_geoid)[:5]
        dda_share = 1.0 if containing_county in dda_county_lookup else 0.0
        qct_dda_score = max(qct_share, dda_share) * 100

        amenity_scores: dict[str, float] = {}
        amenity_counts: dict[str, int] = {}
        centroid = centroids.get(str(place_geoid).zfill(7), {})
        lat = safe_float(centroid.get("lat"), default=float("nan"))
        lon = safe_float(centroid.get("lng"), default=float("nan"))
        # No centroid means transit access was not measured: "missing", never "none".
        transit_stop_basis = "missing"
        if math.isfinite(lat) and math.isfinite(lon):
            transit_stop_basis, transit_points = select_transit_points(
                lat, lon, transit_confirmed, transit_osm_fallback
            )
            per_type = dict(amenities)
            per_type["transit"] = (transit_points, TRANSIT_RADIUS_MILES)
            for key, (points, radius) in sorted(per_type.items()):
                amenity_scores[key], amenity_counts[key] = amenity_component(lat, lon, points, radius)
        amenity_access_score = _weighted([(v, 1.0) for v in amenity_scores.values()])
        amenity_context = "rural_sparsity" if amenity_counts and sum(amenity_counts.values()) == 0 else "centroid_radius"

        rec = {
            "opportunity_mobility_score": _round_half_up(mobility_score, 1) if mobility_score is not None else None,
            "walkability_score": _round_half_up(walkability_score, 1) if walkability_score is not None else None,
            "amenity_access_score": _round_half_up(amenity_access_score, 0) if amenity_access_score is not None else None,
            "qct_dda_score": _round_half_up(qct_dda_score, 1),
            "qct_share_pct": _round_half_up(qct_share * 100, 1),
            "dda_share_pct": _round_half_up(dda_share * 100, 1),
            "amenity_access_context": amenity_context,
            "transit_stop_basis": transit_stop_basis,
            "opportunity_geography_level": "place",
            "_opportunity_aggregated_fields": [],
        }
        place_context[str(place_geoid).zfill(7)] = rec
        pop_weight = populations.get(str(place_geoid).zfill(7), 0) or 0
        for county in sorted(counties_seen or {containing_county}):
            county_parts.setdefault(county, []).append((rec, pop_weight or 1.0))

    context = dict(place_context)
    aliases = _load_json(os.path.join(ROOT, "data", "hna", "place-phantom-aliases.json")) or {}
    for alias, canonical in sorted((aliases.get("aliases", {}) if isinstance(aliases, dict) else {}).items()):
        alias7 = str(alias).zfill(7)
        canonical7 = str(canonical).zfill(7)
        if canonical7 in context and alias7 not in context:
            alias_rec = dict(context[canonical7])
            alias_rec["opportunity_geography_level"] = "place_alias"
            alias_rec["_opportunity_aggregated_fields"] = list(alias_rec.get("_opportunity_aggregated_fields", [])) + [
                "opportunity_alias_from_canonical_place"
            ]
            context[alias7] = alias_rec
    for county, parts in sorted(county_parts.items()):
        ordered_parts = sorted(
            parts,
            key=lambda item: (
                safe_float(item[0].get("opportunity_mobility_score"), default=-1),
                safe_float(item[0].get("walkability_score"), default=-1),
                safe_float(item[0].get("amenity_access_score"), default=-1),
                safe_float(item[0].get("qct_dda_score"), default=-1),
                safe_float(item[1], default=0),
            ),
        )
        rec: dict[str, Any] = {}
        for key in ("opportunity_mobility_score", "walkability_score", "amenity_access_score", "qct_dda_score", "qct_share_pct", "dda_share_pct"):
            val = _weighted([
                (safe_float(part.get(key), default=float("nan")), weight)
                for part, weight in ordered_parts
                if isinstance(part.get(key), (int, float))
            ])
            rec[key] = _round_half_up(val, 1) if val is not None else None
        rec["amenity_access_context"] = "county_context"
        # A county row aggregates its places; each place row carries its own basis.
        rec["transit_stop_basis"] = "county_context"
        rec["opportunity_geography_level"] = "county_context"
        rec["_opportunity_aggregated_fields"] = [
            "opportunity_mobility_score",
            "walkability_score",
            "amenity_access_score",
            "qct_dda_score",
        ]
        context[county] = rec
    return context


# ---------------------------------------------------------------------------
# Metric computation
# ---------------------------------------------------------------------------

def _get_county_fips(geoid: str, geo_type: str) -> str:
    """Derive the 5-digit county FIPS from a geoid."""
    if geo_type == "county":
        return geoid[:5].zfill(5)
    # For places/CDPs, look up containingCounty from summary data
    return ""


def compute_metrics(
    summary: dict,
    ami_gap_by_county: dict[str, dict],
    ami_gap_by_place: dict[str, dict],
    chas_by_county: dict[str, dict],
    lehd_by_county: dict[str, dict],
    county_populations: dict[str, int] | None = None,
    chas_by_place: dict[str, dict] | None = None,
    lehd_by_place: dict[str, dict] | None = None,
    opportunity_context: dict[str, dict] | None = None,
    vacancy_status: dict[str, dict] | None = None,
) -> dict:
    """Derive ranking metrics from a summary record.

    Returns a metrics dict with:
      housing_gap_units          int   — rental gap at 30% AMI (renter HH vs affordable units)
      ami_gap_50pct              int   — unit deficit at or below 50% AMI (cumulative; includes the ≤30% households)
      ami_gap_80pct              int   — unit deficit at or below 80% AMI (cumulative; feeds the HNA export, not ranked)
      ami_gap_60pct              int   — unit deficit at or below 60% AMI (cumulative; never add the tiers)
      pct_cost_burdened          float — % renters paying ≥30% of income (CHAS or ACS fallback)
      pct_burdened_lte30         float — CHAS: % of ≤30% AMI renters that are cost-burdened
      pct_burdened_31to50        float — CHAS: % of 31–50% AMI renters that are cost-burdened
      pct_burdened_51to80        float — CHAS: % of 51–80% AMI renters that are cost-burdened
      missing_ami_tiers          list  — AMI bands with coverage < 75% and deficit > 100 units
      in_commuters               int   — LEHD inflow (workers coming in from other counties)
      commute_ratio              float — inflow / (inflow + within), 0–100 pct
      population_projection_20yr int   — projected population 20 years out
      population                 int   — current ACS population
      median_hh_income           int   — ACS median household income
      vacancy_rate               float — rental vacancy %
      pct_renters                float — % renter-occupied
    """
    geo = summary.get("geo", {})
    geo_type: str = geo.get("type", "county")
    geoid: str = geo.get("geoid", "")

    acs = summary.get("acsProfile", {})

    # Track which critical ACS fields are null/missing for data quality reporting.
    # After ETL normalization, sentinel values are already stored as null (None).
    CRITICAL_ACS_FIELDS = [
        "DP05_0001E",   # population
        "DP03_0062E",   # median household income
        "DP04_0089E",   # median home value (used by HNA display only)
        "DP04_0134E",   # median gross rent
        "DP04_0047PE",  # % renter-occupied
    ]
    null_critical_count = sum(
        1 for f in CRITICAL_ACS_FIELDS if acs.get(f) is None
    )

    # Published scalars read as None when absent, never coerced to 0.
    _pop = acs_or_none(acs.get("DP05_0001E"))
    _hh = acs_or_none(acs.get("DP02_0001E"))
    _inc = acs_or_none(acs.get("DP03_0062E"))
    _rent = acs_or_none(acs.get("DP04_0134E"))
    population = int(_pop) if _pop is not None else None
    households = int(_hh) if _hh is not None else None
    median_income = int(_inc) if _inc is not None else None
    pct_renter = acs_or_none(acs.get("DP04_0047PE"))
    gross_rent = int(_rent) if _rent is not None else None

    # Determine county FIPS for cross-reference lookups
    county_fips5 = ""
    if geo_type == "county":
        county_fips5 = geoid[:5].zfill(5) if geoid else ""
    else:
        # For places/CDPs, containingCounty may be in the summary geo block
        county_fips5 = geo.get("containingCounty", geoid[:5]).zfill(5)

    # Housing stock composition by structure type (ACS DP04 UNITS IN
    # STRUCTURE bins). ACS does NOT publish vacancy split by structure
    # type — vacancy_rate above is whole-rental-market only. These
    # composition shares give the user the context needed to interpret
    # a single vacancy figure: a 5% vacancy in a market that's 80%
    # multifamily reads very differently than 5% in a market that's
    # 80% single-family detached.
    #   pct_multifamily = 5+-unit structures (industry LIHTC convention)
    #   pct_sf_detached  = 1-unit detached (single-family-owner-occupied)
    #   pct_2to4_units    = small multifamily / duplex-fourplex
    pct_multifamily = 0.0
    pct_sf_detached = 0.0
    pct_2to4_units = 0.0
    # ACS DP04 structure-type breakdown (sum 0007E..0014E gives the
    # structure-of-units denom; DP04_0006E exists in the API but isn't
    # populated in our cached summaries, so derive the denom locally).
    _sf_detached = safe_float(acs.get("DP04_0007E"))
    _sf_attached = safe_float(acs.get("DP04_0008E"))
    _2units      = safe_float(acs.get("DP04_0009E"))
    _3to4        = safe_float(acs.get("DP04_0010E"))
    _5to9        = safe_float(acs.get("DP04_0011E"))
    _10to19      = safe_float(acs.get("DP04_0012E"))
    _20plus      = safe_float(acs.get("DP04_0013E"))
    _mobile      = safe_float(acs.get("DP04_0014E"))
    _struct_total = (_sf_detached + _sf_attached + _2units + _3to4
                     + _5to9 + _10to19 + _20plus + _mobile)
    if _struct_total > 0:
        _mf_5plus = _5to9 + _10to19 + _20plus
        _2to4 = _2units + _3to4
        pct_multifamily = round((_mf_5plus / _struct_total) * 100, 1)
        pct_sf_detached = round((_sf_detached / _struct_total) * 100, 1)
        pct_2to4_units  = round((_2to4 / _struct_total) * 100, 1)

    # Vacancy adjustment:
    # DP04_0005E is raw ACS rental vacancy. It is useful context, but it
    # cannot distinguish a structural resort/seasonal vacancy market from
    # true for-rent/for-sale market slack. Use B25004 active-market vacant
    # units (for-rent + for-sale-only) divided by total housing units as the
    # ranking vacancy input, and keep the raw and seasonal components beside
    # it for transparency. Below a 500 estimated-renter-unit floor, fall back
    # to the containing county's active-market rate so one-year place noise
    # (e.g. Milliken's small renter base) does not masquerade as slack.
    #
    # Field meaning:
    #   DP04_0001E = total housing units
    #   DP04_0003E = total vacant units (count)
    #   DP04_0004E = HOMEOWNER vacancy rate (percentage)
    #   DP04_0005E = RENTAL vacancy rate (percentage)
    #   B25004_002E + B25004_004E = active-market vacant units
    total_units = int(safe_float(acs.get("DP04_0001E")))
    rental_units = int(total_units * (pct_renter / 100.0)) if total_units and pct_renter else 0
    vac_raw = acs.get("DP04_0005E")
    raw_rental_vacancy_rate = None if vac_raw is None else round(min(50.0, max(0.0, safe_float(vac_raw))), 1)

    def _vacancy_components(record: dict | None, units: int) -> dict[str, float | None]:
        if not record or units <= 0:
            return {
                "active_market_vacancy_rate": None,
                "raw_total_vacancy_rate": None,
                "seasonal_vacancy_rate": None,
                "seasonal_share_of_vacant": None,
            }
        active_market = safe_float(record.get("active_market_vacant"))
        vacant_total = safe_float(record.get("vacant_total"))
        seasonal = safe_float(record.get("seasonal_recreational_occasional"))
        seasonal_share = record.get("seasonal_share_of_vacant")
        return {
            "active_market_vacancy_rate": round(min(50.0, max(0.0, active_market / units * 100)), 1),
            "raw_total_vacancy_rate": round(min(50.0, max(0.0, vacant_total / units * 100)), 1),
            "seasonal_vacancy_rate": round(min(50.0, max(0.0, seasonal / units * 100)), 1),
            "seasonal_share_of_vacant": (
                round(float(seasonal_share) * 100, 1)
                if isinstance(seasonal_share, (int, float))
                else None
            ),
        }

    vac_status = vacancy_status or {}
    own_vacancy = vac_status.get(geoid)
    county_vacancy = vac_status.get(county_fips5)
    own_vac = _vacancy_components(own_vacancy, total_units)

    county_total_units = 0
    if geo_type == "county":
        county_total_units = total_units
    elif county_fips5:
        county_summary = _load_json(os.path.join(ROOT, "data", "hna", "summary", f"{county_fips5}.json")) or {}
        county_total_units = int(safe_float(county_summary.get("acsProfile", {}).get("DP04_0001E")))
    county_vac = _vacancy_components(county_vacancy, county_total_units)

    active_market_vacancy_rate = own_vac["active_market_vacancy_rate"]
    raw_total_vacancy_rate = own_vac["raw_total_vacancy_rate"]
    seasonal_vacancy_rate = own_vac["seasonal_vacancy_rate"]
    seasonal_share_of_vacant = own_vac["seasonal_share_of_vacant"]
    vacancy_adjustment_method = "active_market_b25004"
    vacancy_rate = active_market_vacancy_rate

    if geo_type != "county" and rental_units < _VACANCY_RENTER_BASE_FLOOR and county_vac["active_market_vacancy_rate"] is not None:
        vacancy_rate = county_vac["active_market_vacancy_rate"]
        vacancy_adjustment_method = "county_active_market_small_renter_base"
    elif vacancy_rate is None and raw_rental_vacancy_rate is not None and rental_units >= _MIN_RATE_DENOMINATOR:
        vacancy_rate = raw_rental_vacancy_rate
        vacancy_adjustment_method = "acs_rental_vacancy_rate_fallback"
    elif vacancy_rate is None:
        vacancy_adjustment_method = "missing"

    # Cost burden:
    #   Primary: ACS DP04 GRAPI bins (DP04_0141PE + DP04_0142PE) = share of
    #     renter households paying ≥30% of income. This field is present for
    #     both counties and places/CDPs, so it's the most accurate per-place
    #     signal.
    #   Legacy: DP04_0146PE was the "computed" cost-burden % but is null in
    #     our ACS payloads, so we derive from the bins directly.
    #   For counties, this ACS value is still overridden below by CHAS
    #     aggregation which is more precise for AMI-tier stratification.
    # Absence must stay absent. safe_float's 0.0 default is right for a value
    # that is genuinely zero and wrong for one that was never published: with
    # both bins null — true for 110 of 477 places — `0 + 0` was emitted as a
    # measured 0% and carried `confidence: high`. Commerce City reported 0% of
    # 6,116 renter households cost-burdened while this repo's own CHAS file
    # held renter_cb30_share 0.5184, and reported 27.5% paying over HALF their
    # income in the adjacent field — a subset larger than its own superset.
    #
    # pct_renter_severe_burdened, twenty lines below, has always initialised to
    # None and stayed None when its source was missing, and acs_or_none() was
    # already here for exactly this — it just had not been applied to a rate.
    # This is that same discipline, on the field that needed it most. (#1722)
    grapi_30to34 = acs_or_none(acs.get("DP04_0141PE"))
    grapi_35plus = acs_or_none(acs.get("DP04_0142PE"))
    # ACS publishes DP04_0141PE and DP04_0142PE rounded to one decimal place
    # independently. Their sum can therefore exceed 100 by up to ~0.2 pts
    # purely from rounding (e.g. Louviers CDP: 49.7 + 50.4 = 100.1). Clamp
    # to [0, 100] so the downstream `pct_cost_burdened ∈ [0, 100]` invariant
    # holds for ranking + UI display. Pre-fix: integration test
    # `All pct_cost_burdened values in [0,100]` failed for ~1 entry per build.
    if grapi_30to34 is None or grapi_35plus is None:
        # One bin without the other is half a measurement, not a smaller one.
        pct_cost_burdened_acs = None
    else:
        pct_cost_burdened_acs = round(
            max(0.0, min(100.0, grapi_30to34 + grapi_35plus)),
            1,
        )

    pct_cost_burdened = pct_cost_burdened_acs

    occ_units_overcrowding = safe_float(acs.get("DP04_0076E"), None)
    crowd_101_150 = safe_float(acs.get("DP04_0078E"), None)
    crowd_151_plus = safe_float(acs.get("DP04_0079E"), None)
    overcrowding_rate = None
    if (
        occ_units_overcrowding is not None
        and occ_units_overcrowding >= _MIN_RATE_DENOMINATOR
        and crowd_101_150 is not None
        and crowd_151_plus is not None
    ):
        overcrowding_rate = round(
            100 * (int(crowd_101_150) + int(crowd_151_plus)) / int(occ_units_overcrowding),
            1,
        )

    # --- AMI gap at 30% AMI (rental unit deficit) ---
    # Resolution order:
    #   1. Place-specific data from co_ami_gap_by_place.json (preferred for
    #      places/CDPs; built directly from ACS B25118+B25063 per place —
    #      renter households vs affordable rental units since methodology v2).
    #   2. County aggregate from co_ami_gap_by_county.json, scaled by
    #      population share for places/CDPs (legacy fallback).
    # The place-level path fixes the systemic bug where Fruita and Clifton
    # (both Mesa County) appeared identical because the county aggregate was
    # scaled by population without using each place's actual income/rent
    # distribution. See scripts/hna/build_place_ami_gap.py for methodology.
    housing_gap_units = 0
    ami_gap_30 = 0
    ami_gap_50 = 0
    ami_gap_60 = 0
    ami_gap_80 = 0
    low_income_households_lte30 = 0
    missing_ami_tiers: list[str] = []
    ami_gap_source = "none"  # one of: none, place_acs_direct, county_direct, county_proportional

    place_geoid7 = ""
    if geo_type != "county" and geoid:
        place_geoid7 = str(geoid).zfill(7)

    place_data = ami_gap_by_place.get(place_geoid7) if place_geoid7 else None

    if place_data:
        gap_dict = place_data.get("gap_units_minus_households_le_ami_pct", {})
        coverage_dict = place_data.get("coverage_le_ami_pct", {})

        def _place_gap_abs(band: str) -> int:
            # Place file stores households − units: POSITIVE = deficit.
            # A negative value is a genuine surplus, not a deficit — abs()
            # would wrongly report surplus places as needing units (real
            # since methodology v2: renter-based demand puts ~60 places in
            # surplus at 30% AMI).
            return int(max(0.0, safe_float(gap_dict.get(band, 0))))

        low_income_households_lte30 = int(safe_float(
            place_data.get("households_le_ami_pct", {}).get("30", 0)
        ))
        housing_gap_units = _place_gap_abs("30")
        ami_gap_50 = _place_gap_abs("50")
        ami_gap_60 = _place_gap_abs("60")
        ami_gap_80 = _place_gap_abs("80")
        ami_gap_30 = housing_gap_units
        ami_gap_source = "place_acs_direct"

        # Identify missing AMI tiers from place coverage
        for band, label in [("30", "30%"), ("40", "40%"), ("50", "50%"),
                            ("60", "60%"), ("70", "70%"), ("80", "80%")]:
            cov = safe_float(coverage_dict.get(band, 1.0))
            deficit = int(max(0.0, safe_float(gap_dict.get(band, 0))))
            if cov < 0.75 and deficit > 100:
                missing_ami_tiers.append(label)

    elif county_fips5 and county_fips5 in ami_gap_by_county:
        county_data = ami_gap_by_county[county_fips5]
        gap_dict = county_data.get("gap_units_minus_households_le_ami_pct", {})
        coverage_dict = county_data.get("coverage_le_ami_pct", {})

        def _county_gap_abs(band: str) -> int:
            # County file stores units − households: NEGATIVE = deficit.
            # Positive values are surpluses; clamp them to 0 rather than
            # abs()-ing them into phantom need.
            return int(max(0.0, -safe_float(gap_dict.get(band, 0))))

        county_gap_30 = _county_gap_abs("30")
        county_gap_50 = _county_gap_abs("50")
        county_gap_60 = _county_gap_abs("60")
        county_gap_80 = _county_gap_abs("80")
        county_low_income_lte30 = int(safe_float(
            county_data.get("households_le_ami_pct", {}).get("30", 0)
        ))

        if geo_type == "county":
            housing_gap_units = county_gap_30
            ami_gap_50 = county_gap_50
            ami_gap_60 = county_gap_60
            ami_gap_80 = county_gap_80
            low_income_households_lte30 = county_low_income_lte30
            ami_gap_source = "county_direct"
        else:
            # Legacy fallback: scale county aggregate by population share.
            # Triggers only when place_acs_direct data is missing for this
            # place (e.g. very small CDPs where ACS suppresses cells).
            # Prefer ACS county population (from county_populations); fall back
            # to households_le_ami_pct["100"] when the county summary is absent.
            county_total = float((county_populations or {}).get(county_fips5, 0))
            if county_total <= 0:
                county_total = safe_float(
                    county_data.get("households_le_ami_pct", {}).get("100", households or 1)
                )
            place_pop = population or 0
            share = min(place_pop / county_total, 1.0) if county_total else 0.0
            housing_gap_units = int(county_gap_30 * share)
            ami_gap_50 = int(county_gap_50 * share)
            ami_gap_60 = int(county_gap_60 * share)
            ami_gap_80 = int(county_gap_80 * share)
            low_income_households_lte30 = int(county_low_income_lte30 * share)
            ami_gap_source = "county_proportional"
        ami_gap_30 = housing_gap_units

        # Identify missing AMI tiers: coverage < 75% and absolute deficit > 100 units
        for band, label in [("30", "30%"), ("40", "40%"), ("50", "50%"),
                            ("60", "60%"), ("70", "70%"), ("80", "80%")]:
            cov = safe_float(coverage_dict.get(band, 1.0))
            raw_deficit = int(max(0.0, -safe_float(gap_dict.get(band, 0))))
            # Scale deficit to place/CDP size using the same share already computed
            if geo_type == "county":
                deficit = raw_deficit
            else:
                county_total_miss = float((county_populations or {}).get(county_fips5, 0))
                if county_total_miss <= 0:
                    county_total_miss = safe_float(
                        county_data.get("households_le_ami_pct", {}).get("100", 1)
                    )
                place_pop_miss = population or 0
                share_miss = min(place_pop_miss / county_total_miss, 1.0) if county_total_miss else 0.0
                deficit = int(raw_deficit * share_miss)
            if cov < 0.75 and deficit > 100:
                missing_ami_tiers.append(label)

    housing_gap_rate_lte30 = None
    if low_income_households_lte30 >= _MIN_RATE_DENOMINATOR:
        housing_gap_rate_lte30 = round(
            (housing_gap_units / max(low_income_households_lte30, 1)) * 100,
            1,
        )

    # --- CHAS cost-burden override and demographic stratification ---
    # Resolution order:
    #   1. Place-specific CHAS from data/hna/place-chas.json (preferred for
    #      places/CDPs; built via TIGER 2024 spatial apportionment of tract-
    #      level CHAS 2018-2022).
    #   2. County aggregate from data/hna/chas_affordability_gap.json
    #      (counties + fallback for places not covered by place-chas).
    # Pre-fix: every place inherited its county's tier burden rates, so
    # any two places in the same county showed identical pct_burdened_*.
    pct_burdened_lte30 = 0.0
    pct_burdened_31to50 = 0.0
    pct_burdened_51to80 = 0.0
    pct_burdened_81to100 = 0.0
    pct_burdened_100plus = 0.0
    pct_renter_severe_burdened = None
    pct_deep_tier_burdened = None
    # Owner-side single aggregate (≥30% of income spent on housing). Surfaced
    # so Compare can fall back to CHAS when ACS DP04 SMOCAPI bins are
    # small-N-suppressed for CDPs / small places.
    pct_owner_burdened_30plus = 0.0
    chas_source = "none"  # one of: none, place, county

    def _place_tier_pct(td: dict) -> float:
        """Place-CHAS tier %: prefer the pre-computed ratio; fall back to
        cost_burdened_30pct / total when only counts are present."""
        pct = safe_float(td.get("pct_cost_burdened_30"))
        if pct:
            return round(pct * 100, 1)
        total = safe_float(td.get("total", 0))
        burdened = safe_float(td.get("cost_burdened_30pct", 0))
        # No households in the tier (HUD's place file): unknown, not 0%.
        return round((burdened / total) * 100, 1) if total > 0 else None

    place_chas_rec = (chas_by_place or {}).get(place_geoid7) if place_geoid7 else None
    if place_chas_rec:
        rba = place_chas_rec.get("renter_hh_by_ami", {})
        pct_burdened_lte30   = _place_tier_pct(rba.get("lte30", {}))
        pct_burdened_31to50  = _place_tier_pct(rba.get("31to50", {}))
        pct_burdened_51to80  = _place_tier_pct(rba.get("51to80", {}))
        pct_burdened_81to100 = _place_tier_pct(rba.get("81to100", {}))
        pct_burdened_100plus = _place_tier_pct(rba.get("100plus", {}))
        _owner_raw = place_chas_rec.get("summary", {}).get("owner_cb30_share")
        owner_share = safe_float(_owner_raw)
        pct_owner_burdened_30plus = None if _owner_raw is None else (round(owner_share * 100, 1) if owner_share else 0.0)
        severe_share = safe_float(place_chas_rec.get("summary", {}).get("renter_cb50_share"))
        if severe_share:
            pct_renter_severe_burdened = round(severe_share * 100, 1)
        deep_total = sum(safe_float(rba.get(k, {}).get("total", 0)) for k in ("lte30", "31to50"))
        deep_burdened = sum(safe_float(rba.get(k, {}).get("cost_burdened_30pct", 0)) for k in ("lte30", "31to50"))
        if deep_total >= _MIN_RATE_DENOMINATOR:
            pct_deep_tier_burdened = round((deep_burdened / deep_total) * 100, 1)
        chas_source = "place"
    elif county_fips5 in chas_by_county:
        chas_county = chas_by_county[county_fips5]
        renter_data = chas_county.get("renter_hh_by_ami", {})
        owner_data  = chas_county.get("owner_hh_by_ami", {})

        def _tier_pct(key: str, src: dict = renter_data) -> float:
            td = src.get(key, {})
            total = safe_float(td.get("total", 0))
            # County file has both `cost_burdened` (legacy) and the canonical
            # `cost_burdened_30pct`. Prefer the canonical field so the same
            # helper works against either schema vintage.
            burdened = safe_float(td.get("cost_burdened_30pct", td.get("cost_burdened", 0)))
            return round((burdened / total) * 100, 1) if total > 0 else 0.0

        pct_burdened_lte30   = _tier_pct("lte30")
        pct_burdened_31to50  = _tier_pct("31to50")
        pct_burdened_51to80  = _tier_pct("51to80")
        pct_burdened_81to100 = _tier_pct("81to100")
        pct_burdened_100plus = _tier_pct("100plus")

        # Owner aggregate ≥30% of income: sum cost_burdened_30pct across
        # all owner tiers, divide by total owner households across tiers.
        if owner_data:
            owner_total    = sum(safe_float(owner_data.get(k, {}).get("total", 0))                  for k in ("lte30", "31to50", "51to80", "81to100", "100plus"))
            owner_burdened = sum(safe_float(owner_data.get(k, {}).get("cost_burdened_30pct", 0))    for k in ("lte30", "31to50", "51to80", "81to100", "100plus"))
            pct_owner_burdened_30plus = round((owner_burdened / owner_total) * 100, 1) if owner_total > 0 else 0.0

        chas_summary = chas_county.get("summary", {})
        severe_share = safe_float(chas_summary.get("renter_cb50_share"))
        if severe_share:
            pct_renter_severe_burdened = round(severe_share * 100, 1)
        else:
            renter_total = sum(safe_float(renter_data.get(k, {}).get("total", 0)) for k in ("lte30", "31to50", "51to80", "81to100", "100plus"))
            severe_total = sum(safe_float(renter_data.get(k, {}).get("cost_burdened_50pct", 0)) for k in ("lte30", "31to50", "51to80", "81to100", "100plus"))
            if renter_total >= _MIN_RATE_DENOMINATOR:
                pct_renter_severe_burdened = round((severe_total / renter_total) * 100, 1)

        deep_total = sum(safe_float(renter_data.get(k, {}).get("total", 0)) for k in ("lte30", "31to50"))
        deep_burdened = sum(safe_float(renter_data.get(k, {}).get("cost_burdened_30pct", renter_data.get(k, {}).get("cost_burdened", 0))) for k in ("lte30", "31to50"))
        if deep_total >= _MIN_RATE_DENOMINATOR:
            pct_deep_tier_burdened = round((deep_burdened / deep_total) * 100, 1)

        chas_source = "county"

        # Note: we intentionally keep pct_cost_burdened as the GRAPI-derived
        # value (DP04_0141PE + DP04_0142PE) so the metric is comparable across
        # counties and places (both populated from the geography's own ACS
        # profile). CHAS aggregation would filter to ≤100% AMI renters only,
        # which gives a materially different number than "all renters" and
        # isn't what the UI label ("% cost-burdened renters") claims.
        # CHAS is still the source for the AMI-tier stratified fields below.

    # --- LEHD in-commuting stats ---
    # Resolution order:
    #   1. Place-specific LEHD from data/hna/place-lehd.json (preferred for
    #      places/CDPs; produced by spatial apportionment of county WAC
    #      tables, with cross-county composition where the place spans
    #      multiple counties).
    #   2. County aggregate from data/hna/lehd/{fips}.json, scaled by the
    #      place's share of county population (legacy fallback for places
    #      not in the spatial-join coverage).
    in_commuters = 0
    commute_ratio = 0.0
    lehd_source = "none"  # one of: none, place, county_direct, county_proportional

    place_lehd_rec = (lehd_by_place or {}).get(place_geoid7) if place_geoid7 else None
    place_lehd_blob = place_lehd_rec.get("lehd") if place_lehd_rec else None

    if place_lehd_blob:
        place_inflow = int(safe_float(place_lehd_blob.get("inflow", 0)))
        place_within = int(safe_float(place_lehd_blob.get("within", 0)))
        place_total  = place_inflow + place_within
        in_commuters = place_inflow
        if place_total > 0:
            commute_ratio = round((place_inflow / place_total) * 100, 1)
        lehd_source = "place"
    elif county_fips5 and county_fips5 in lehd_by_county:
        lehd = lehd_by_county[county_fips5]
        raw_inflow  = int(safe_float(lehd.get("inflow",  0)))
        raw_within  = int(safe_float(lehd.get("within",  0)))
        total_employed = raw_inflow + raw_within
        if total_employed > 0:
            commute_ratio = round((raw_inflow / total_employed) * 100, 1)
        if geo_type == "county":
            in_commuters = raw_inflow
            lehd_source = "county_direct"
        else:
            # Scale county inflow by this place's share of county population.
            # county_populations is keyed by 5-digit county FIPS and holds the
            # ACS total population loaded from the county's summary file.
            county_pop = (county_populations or {}).get(county_fips5, 0)
            if county_pop > 0 and population > 0:
                share = min(population / county_pop, 1.0)
                in_commuters = int(raw_inflow * share)
                lehd_source = "county_proportional"
            # else: in_commuters stays 0 (county population unknown)

    # methods-spec:begin need-inputs  (methods.html §06 describes this block;
    # test/methods-spec-sources.test.mjs fails when it changes unreviewed)
    # --- Workforce gap: resident renters plus in-commuters ---------------
    #
    # See the Workforce gap block at the top. The resident gap asks "do the
    # people living here have affordable housing"; a place answers yes by
    # having no such people left. This also counts the lower-income
    # households of the people who commute in, which its boundary cannot
    # flatter.
    local_low_wage_jobs = _local_low_wage_jobs(
        place_lehd_blob,
        lehd_by_county.get(county_fips5) if county_fips5 else None,
        geo_type,
    )
    affordable_units_lte60 = _affordable_units_at_band(
        place_data,
        ami_gap_by_county.get(county_fips5) if county_fips5 else None,
        geo_type,
        WORKFORCE_SUPPLY_AMI_BAND,
    )

    renter_households_lte60 = _renter_households_at_band(
        place_data,
        ami_gap_by_county.get(county_fips5) if county_fips5 else None,
        geo_type,
        WORKFORCE_SUPPLY_AMI_BAND,
    )
    incommuter_households_lte60 = incommuter_households_le60(geoid)

    workforce_gap_units = None
    workforce_gap_pct = None
    workforce_gap_basis = None
    workforce_households_lte60 = None

    if (renter_households_lte60 is not None and incommuter_households_lte60 is not None
            and affordable_units_lte60 is not None):
        workforce_households_lte60 = int(round(renter_households_lte60 + incommuter_households_lte60))
        workforce_gap_units = int(max(0, workforce_households_lte60 - round(affordable_units_lte60)))
        workforce_gap_basis = (
            "place_renters_plus_incommuters_vs_units_lte60"
            if place_data
            else "county_renters_plus_incommuters_vs_units_lte60"
        )
        # A place with more affordable units than lower-income renters and
        # in-commuters scores 0 here, and that 0 is real -- it is the answer
        # to a question that was asked and came back negative. It is not the
        # absence-shaped 0 this metric was built to replace, which is why the
        # basis is emitted alongside it.
        if workforce_households_lte60 >= _MIN_WORKFORCE_JOBS:
            workforce_gap_pct = round(
                workforce_gap_units / workforce_households_lte60 * 100, 1
            )

    # --- 20-year population projection ---
    population_projection_20yr = 0
    future_units_needed_20yr = None
    senior_share_growth_pp = None
    projection_basis = None
    place_too_small = False
    if geo_type == "county" and county_fips5:
        proj = load_projection(county_fips5)
        if proj:
            base_year = proj.get("baseYear", 2024)
            years = proj.get("years", [])
            pop_dola = proj.get("population_dola", [])
            target_year = base_year + 20
            if target_year in years:
                idx = years.index(target_year)
                if idx < len(pop_dola):
                    population_projection_20yr = int(safe_float(pop_dola[idx]))
            elif pop_dola:
                # Use last available year
                population_projection_20yr = int(safe_float(pop_dola[-1]))
            future_units = proj.get("housing_need", {}).get("incremental_units_needed_dola", [])
            if future_units:
                future_units_needed_20yr = round_like_math_round(safe_float(future_units[-1]))
                # A county is its own geography — no apportionment happens, and
                # saying so keeps every row's basis answerable rather than
                # leaving the county rows blank and the reader guessing.
                projection_basis = "county_direct"
    else:
        # Prefer the place ledger. It covers 472 of 482 places; the ten it does
        # not are handled by the population-share path below, which stays as
        # the fallback rather than being deleted.
        place_proj = load_place_projections().get(geoid) if geoid else None
        incremental = (place_proj or {}).get("incremental_units_needed") or []
        # Under 250 households the ledger marks the place too small for a town
        # forecast (build_place_projections.SMALL_PLACE_HOUSEHOLDS). The page
        # says so and points to the county. The figure is still computed here,
        # as the future-pressure score's input, and hidden from the published
        # fields below; the population-share fallback must not stand in for it.
        place_too_small = bool((place_proj or {}).get("too_small"))
        if incremental:
            future_units_needed_20yr = round_like_math_round(safe_float(incremental[-1]))
            projection_basis = (place_proj or {}).get("method") or "place_ledger"
        # population_projection_20yr is independent of the units-needed
        # ledger above and must run whether or not this place has a ledger
        # row: it used to be gated on `not incremental`, so any place WITH a
        # ledger entry (472 of 482) silently kept the 0 default instead of a
        # real figure — Fruita's page read "a -100.0% contraction... implies
        # a net loss of ~5,307 households" from that leftover 0. The inner
        # `future_units_needed_20yr is None` check below already keeps this
        # block from overwriting a ledger-sourced units figure.
        if county_fips5:
            proj = load_projection(county_fips5)
            if proj and population:
                pop_dola = proj.get("population_dola", [])
                base_pop = safe_float(pop_dola[0]) if pop_dola else 0
                last_pop = safe_float(pop_dola[-1]) if pop_dola else 0
                if base_pop > 0:
                    # Allocate the county's INCREMENTAL population growth by this
                    # place's blended_share (0.5 x current household share + 0.5 x
                    # its share of recent county building permits — the same
                    # figure the units-needed ledger above already uses) rather
                    # than scaling the place's own current population by the
                    # county's overall growth factor. Pure population-share
                    # scaling assumes the next 20 years of growth distribute
                    # exactly like today's population; the permit half of the
                    # blend is what makes it local — it puts growth where
                    # building is actually happening now, not just where people
                    # already live. Falls back to pure population-share when a
                    # place has no ledger entry (10 of 482) or no permit data.
                    blended_share = (place_proj or {}).get("shares", {}).get("blended")
                    if blended_share is not None:
                        population_projection_20yr = int(population + (last_pop - base_pop) * safe_float(blended_share))
                    else:
                        growth_factor = last_pop / base_pop
                        population_projection_20yr = int(population * growth_factor)
                    future_units = proj.get("housing_need", {}).get("incremental_units_needed_dola", [])
                    if future_units and future_units_needed_20yr is None and not place_too_small:
                        share = min(population / base_pop, 1.0)
                        future_units_needed_20yr = round_like_math_round(safe_float(future_units[-1]) * share)
                        projection_basis = "county_population_share"

    # ── Today's in-commuters, added to resident growth ────────────────────
    #
    # Resident growth cannot see a workforce that has already been priced out:
    # they are not residents, so they are not projected households. Pitkin
    # County's resident figure was -3 while 9,682 people commuted in.
    #
    # Until 2026-10 the fix was max(resident growth, workforce_gap_units), and
    # for most places the jobs reading won. That reading then counted one
    # low-wage job as one home, included jobs held by residents who already
    # have a home, and was a present shortfall in a 20-year slot: Aspen
    # published 4,447 homes against 73 of growth. The workforce reading stays
    # in the community-need score (gap pressure), where it was built to sit,
    # and leaves this figure.
    #
    # The figure is now the two parts a practitioner needs assessment adds:
    # homes for household growth, plus homes for the in-commuters who would
    # move closer today (data/hna/workforce-need.json: households, not jobs,
    # a quarter of in-commuter households at or below 120% AMI; the half
    # scenario is published beside it as incommuter_need_units_high). A place with no
    # in-commuter record keeps resident growth alone and says so in
    # future_units_reading; a place with no growth projection gets no figure,
    # because a sum with an unknown part is unknown.
    #
    # Keep the growth-only figure as its own metric. test:hna-projection-
    # integrity asserts the index and data/hna/projections/places.json agree on
    # the 20-year growth number for 400+ places: the ledger IS the place-level
    # producer, so the ledger is checked against growth and the sum on top.
    future_units_growth_20yr = future_units_needed_20yr
    incommuter_need_units, incommuter_need_units_high = incommuter_need(geoid)
    future_units_basis_reading = None
    if future_units_growth_20yr is not None:
        if incommuter_need_units is not None:
            future_units_needed_20yr = int(future_units_growth_20yr + incommuter_need_units)
            future_units_basis_reading = "resident_growth_plus_incommuters"
        else:
            future_units_basis_reading = "resident_growth"
    # The score keeps ranking a small place on its (low-precision) figure, so
    # its rank does not move because the number is no longer shown: dropping
    # the factor would renormalize the score and lift ~500 ranks. What is
    # published says too small, as the page does.
    future_units_score_input = future_units_needed_20yr
    if place_too_small:
        future_units_needed_20yr = None
        future_units_growth_20yr = None
        projection_basis = None  # no figure, so no apportionment to name
        future_units_basis_reading = "too_small"

    # methods-spec:end need-inputs

    sya = load_sya(county_fips5) if county_fips5 else None
    if sya:
        pressure = sya.get("seniorPressure", {})
        years = pressure.get("years", [])
        shares = pressure.get("share65plus", [])
        if years and shares and 2024 in years:
            base_idx = years.index(2024)
            target_year = 2044
            target_idx = None
            for i, year in enumerate(years):
                if year >= target_year:
                    target_idx = i
                    break
            if target_idx is None:
                target_idx = len(years) - 1
            if base_idx < len(shares) and target_idx < len(shares):
                senior_share_growth_pp = round(
                    safe_float(shares[target_idx]) - safe_float(shares[base_idx]),
                    2,
                )

    # None when neither source publishes a value. The confidence marker already
    # said "missing" here while the VALUE was published as 0 — a flag beside a
    # coerced zero that no consumer reads. A $0 median home value is not a
    # measurement of a cheap town.
    median_home_value_obj = acs.get("median_home_value")
    median_home_value = None
    home_value_confidence = "missing"
    if isinstance(median_home_value_obj, dict):
        cascade = acs_or_none(median_home_value_obj.get("value"))
        if cascade is not None and cascade > 0:
            median_home_value = int(cascade)
            home_value_confidence = str(median_home_value_obj.get("confidence", "missing"))
    if median_home_value is None:
        raw = acs_or_none(acs.get("DP04_0089E"))
        if raw is not None and raw > 0:
            median_home_value = int(raw)
            home_value_confidence = "acs_raw"
        else:
            home_value_confidence = "missing"

    home_value_to_income = None
    rent_to_income = None
    if median_income and median_income > 0 and median_home_value and median_home_value > 0:
        home_value_to_income = round(median_home_value / median_income, 2)
    if median_income and median_income > 0 and gross_rent and gross_rent > 0:
        rent_to_income = round(((gross_rent * 12) / median_income) * 100, 1)

    opp_key = geoid if geo_type == "county" else place_geoid7
    opp = (opportunity_context or {}).get(opp_key, {})
    opportunity_mobility_score = opp.get("opportunity_mobility_score")
    walkability_score = opp.get("walkability_score")
    amenity_access_score = opp.get("amenity_access_score")
    qct_dda_score = opp.get("qct_dda_score")
    qct_share = opp.get("qct_share_pct")
    dda_share = opp.get("dda_share_pct")
    opportunity_geography_level = opp.get("opportunity_geography_level", "missing")
    amenity_access_context = opp.get("amenity_access_context", "missing")
    transit_stop_basis = opp.get("transit_stop_basis", "missing")

    imputed_score_factors: list[str] = []
    if housing_gap_rate_lte30 is None:
        imputed_score_factors.append("housing_gap_rate_lte30")
    if pct_renter_severe_burdened is None:
        imputed_score_factors.append("pct_renter_severe_burdened")
    if pct_deep_tier_burdened is None:
        imputed_score_factors.append("pct_deep_tier_burdened")
    if home_value_to_income is None:
        imputed_score_factors.append("home_value_to_income")
    if rent_to_income is None:
        imputed_score_factors.append("rent_to_income")
    if vacancy_rate is None:
        imputed_score_factors.append("vacancy_rate_pct")
    if future_units_score_input is None:
        imputed_score_factors.append("future_units_needed_20yr")
    if senior_share_growth_pp is None:
        imputed_score_factors.append("senior_share_growth_pp")
    for key, value in (
        ("opportunity_mobility_score", opportunity_mobility_score),
        ("walkability_score", walkability_score),
        ("amenity_access_score", amenity_access_score),
        ("qct_dda_score", qct_dda_score),
    ):
        if not isinstance(value, (int, float)):
            imputed_score_factors.append(key)

    # Flag fields whose place-level values are downscaled from county sources
    # (per Q2b decision: approximate rather than hide). Consumers can surface
    # a disclaimer in the UI.
    #
    # Fields are added conditionally based on which resolution path each
    # one took:
    #   - AMI gap fields: place_acs_direct → not approximated; county_proportional → approximated.
    #   - CHAS pct_burdened_* tiers: chas_source == "place" → not approximated; "county" → approximated.
    #   - LEHD in_commuters: lehd_source == "place" → not approximated; county_proportional → approximated.
    #   - population_projection_20yr: place-level values are always scaled
    #     from the county DOLA projection by current population share, so
    #     this is unconditional for every non-county geography.
    approximated_fields: list[str] = []
    if geo_type != "county":
        if ami_gap_source != "place_acs_direct":
            approximated_fields.extend([
                "ami_gap_30pct",
                "ami_gap_50pct",
                "ami_gap_60pct",
                "ami_gap_80pct",
                "missing_ami_tiers",
            ])
        if chas_source != "place":
            approximated_fields.extend([
                "pct_burdened_lte30",
                "pct_burdened_31to50",
                "pct_burdened_51to80",
                "pct_burdened_81to100",
                "pct_burdened_100plus",
                "pct_owner_burdened_30plus",
            ])
        if lehd_source != "place":
            approximated_fields.append("in_commuters")
        if vacancy_adjustment_method == "county_active_market_small_renter_base":
            approximated_fields.append("vacancy_rate_pct")
        approximated_fields.append("population_projection_20yr")
    opportunity_aggregated_fields = list(opp.get("_opportunity_aggregated_fields", [])) if isinstance(opp, dict) else []

    # A zero contradicted by the other source is not a measurement.
    #
    # Two absence-as-zero mechanisms reach this field. The first is a null ACS
    # payload, handled where the bins are read. The second is ACS publishing a
    # LITERAL 0 in both GRAPI bins for a small sample — St. Ann Highlands, 42
    # renter households, 0% in both bins while CHAS reports 75.2% burdened.
    # That is a suppression artefact, and it is detectable precisely because it
    # produces an impossible pair: severe cost burden (over half of income)
    # larger than total cost burden (over 30%), its own superset.
    #
    # 50 places were in that state. GRAPI stays the source for comparability
    # (see the note further down); a GRAPI zero that CHAS contradicts is simply
    # dropped rather than swapped, because the two are computed over different
    # renter universes and substituting one for the other silently changes what
    # the field means. (#1722)
    # The test is the impossibility itself, not just the zero case: Crestone
    # reported 3.4% total against 38.1% severe. Both CHAS shares are taken over
    # the same all-renter denominator as GRAPI (verified: renter_cb50_count /
    # total_renter_hh reproduces renter_cb50_share), so they ARE comparable and
    # severe exceeding total is impossible rather than merely odd.
    # Compare like with like. renter_cb30_share and renter_cb50_share are taken
    # over ALL renter households, the same denominator GRAPI uses, so both are
    # directly comparable to pct_cost_burdened.
    #
    # The per-AMI-tier rates are NOT: burden among the poorest tier runs far
    # above the all-renter average by construction (Commerce City, 86.6% in the
    # lte30 tier against 51.8% overall). Testing against tiers nulled 89% of
    # the field in one build — caught by the over-correction check in
    # test:no-coerced-zeros, which exists because a fix that destroys the metric
    # passes every "no false zeros" assertion.
    _chas_overall = None
    if place_chas_rec:
        _sum = place_chas_rec.get("summary", {}) or {}
        _cands = [
            v * 100 for v in (
                _sum.get("renter_cb30_share"), _sum.get("renter_cb50_share"),
            )
            if isinstance(v, (int, float))
        ]
        _chas_overall = max(_cands) if _cands else None
    # Only the CATEGORICAL contradictions. "CHAS is higher than GRAPI" is not
    # one: the two sources disagree routinely and in both directions (median
    # CHAS minus GRAPI is -8.2, GRAPI is higher in 279 of 399 places), and the
    # positive gaps run continuously from +0.2 to +75.2 with no break to put a
    # threshold in. Nulling on any disagreement discarded 89% of the field in
    # one build; nulling above a picked number would just be a number I picked.
    #
    # Two things are categorical rather than matters of degree:
    #   1. GRAPI reports 0% — not a small share, NO burdened renter at all —
    #      while CHAS reports some. Zero is a claim about existence, and it is
    #      flatly contradicted. St. Ann Highlands: 0% against CHAS 75.2% on 42
    #      renter households.
    #   2. Severe burden exceeds total burden. A subset cannot be larger than
    #      its superset, and both shares use the same all-renter denominator.
    #      Crestone: 3.4% total against 38.1% severe.
    #
    # Near-zero-but-not-zero cases that fail neither test (Lake City 1.9%
    # against CHAS 22.9%) are left alone. They look wrong, and deciding they
    # ARE wrong needs a judgement about ACS small-sample behaviour that belongs
    # in the issue, not in a silent build rule.
    _grapi_denies_what_chas_reports = (
        pct_cost_burdened == 0
        and isinstance(_chas_overall, (int, float))
        and _chas_overall > 0
    )
    _subset_exceeds_superset = (
        isinstance(pct_renter_severe_burdened, (int, float))
        and isinstance(pct_cost_burdened, (int, float))
        and pct_renter_severe_burdened > pct_cost_burdened
    )
    if isinstance(pct_cost_burdened, (int, float)) and (
        _grapi_denies_what_chas_reports or _subset_exceeds_superset
    ):
        pct_cost_burdened = None

    return {
        "housing_gap_units": housing_gap_units,
        "local_low_wage_jobs": local_low_wage_jobs,
        "affordable_units_lte60": (
            int(affordable_units_lte60) if affordable_units_lte60 is not None else None
        ),
        "renter_households_lte60": (
            int(round(renter_households_lte60)) if renter_households_lte60 is not None else None
        ),
        "incommuter_households_lte60": incommuter_households_lte60,
        "workforce_households_lte60": workforce_households_lte60,
        "workforce_gap_units": workforce_gap_units,
        "workforce_gap_pct": workforce_gap_pct,
        "workforce_gap_basis": workforce_gap_basis,
        "low_income_households_lte30": low_income_households_lte30,
        "housing_gap_rate_lte30": housing_gap_rate_lte30,
        "pct_cost_burdened": None if pct_cost_burdened is None else round(pct_cost_burdened, 1),
        "pct_renter_severe_burdened": pct_renter_severe_burdened,
        "pct_deep_tier_burdened": pct_deep_tier_burdened,
        "ami_gap_30pct": ami_gap_30,
        "ami_gap_50pct": ami_gap_50,
        "ami_gap_60pct": ami_gap_60,
        "ami_gap_80pct": ami_gap_80,
        "pct_burdened_lte30": pct_burdened_lte30,
        "pct_burdened_31to50": pct_burdened_31to50,
        "pct_burdened_51to80": pct_burdened_51to80,
        "pct_burdened_81to100": pct_burdened_81to100,
        "pct_burdened_100plus": pct_burdened_100plus,
        "pct_owner_burdened_30plus": pct_owner_burdened_30plus,
        "missing_ami_tiers": missing_ami_tiers,
        "in_commuters": in_commuters,
        "commute_ratio": commute_ratio,
        "population_projection_20yr": population_projection_20yr,
        "future_units_needed_20yr": future_units_needed_20yr,
        # Score input only: equals future_units_needed_20yr except for places
        # under 250 households, where the published figure is null.
        "_future_units_score_input": future_units_score_input,
        # Which apportionment produced the figure above. Two methods existed
        # for years and nothing on the row said which one you were reading.
        "future_units_basis": projection_basis,
        # What the figure counts. A number this size is not actionable without
        # it: "resident_growth_plus_incommuters" is household growth plus homes
        # for a quarter of today's in-commuter households at or below 120% AMI;
        # "resident_growth" is growth alone, where no in-commuter record exists.
        "future_units_reading": future_units_basis_reading,
        # The resident-growth component, before today's in-commuters are added.
        # This is the quantity data/hna/projections/places.json produces, and
        # what test:hna-projection-integrity compares against.
        "future_units_growth_20yr": future_units_growth_20yr,
        # The in-commuter component (25% move closer) and its 50% scenario.
        "incommuter_need_units": incommuter_need_units,
        "incommuter_need_units_high": incommuter_need_units_high,
        "senior_share_growth_pp": senior_share_growth_pp,
        "overcrowding_rate_pct": overcrowding_rate,
        "population": population,
        "median_hh_income": median_income,
        "median_home_value": median_home_value,
        "home_value_to_income": home_value_to_income,
        "rent_to_income": rent_to_income,
        "home_value_confidence": home_value_confidence,
        "opportunity_mobility_score": opportunity_mobility_score,
        "walkability_score": walkability_score,
        "amenity_access_score": amenity_access_score,
        "qct_dda_score": qct_dda_score,
        "qct_share_pct": qct_share,
        "dda_share_pct": dda_share,
        "opportunity_geography_level": opportunity_geography_level,
        "amenity_access_context": amenity_access_context,
        "transit_stop_basis": transit_stop_basis,
        "vacancy_rate_pct": vacancy_rate,
        "active_market_vacancy_rate_pct": active_market_vacancy_rate,
        "raw_rental_vacancy_rate_pct": raw_rental_vacancy_rate,
        "raw_total_vacancy_rate_pct": raw_total_vacancy_rate,
        "seasonal_vacancy_rate_pct": seasonal_vacancy_rate,
        "seasonal_share_of_vacant": seasonal_share_of_vacant,
        "vacancy_renter_base": rental_units,
        "vacancy_adjustment_method": vacancy_adjustment_method,
        "pct_renters": round(pct_renter, 1) if pct_renter is not None else None,
        "pct_multifamily": pct_multifamily,
        "pct_sf_detached": pct_sf_detached,
        "pct_2to4_units": pct_2to4_units,
        "gross_rent_median": gross_rent,
        "_ami_gap_source": ami_gap_source,
        "_chas_source": chas_source,
        "_lehd_source": lehd_source,
        "_null_critical_count": null_critical_count,
        "_approximated_fields": approximated_fields,
        "_imputed_score_factors": imputed_score_factors,
        "_opportunity_aggregated_fields": opportunity_aggregated_fields,
    }


# ---------------------------------------------------------------------------
# Percentile computation
# ---------------------------------------------------------------------------

COMMUTER_COUNT_WEIGHT = 0.5
COMMUTER_RATIO_WEIGHT = 0.5


def compute_percentile_ranks(
    entries: list[dict],
    metric: str,
    *,
    within_geo_type: bool = False,
) -> dict[str, float]:
    """Return {geoid: percentile_rank} for a metric.

    By default this preserves the historical mixed-pool behavior. For HNA
    scoring, use within_geo_type=True so counties, places, and CDPs are each
    ranked against comparable geographies.
    """
    result: dict[str, float] = {}
    pools: dict[str, list[dict]] = {"all": entries}
    if within_geo_type:
        pools = {}
        for entry in entries:
            pools.setdefault(entry.get("type", "unknown"), []).append(entry)

    for _pool_name, pool_entries in sorted(pools.items()):
        values = [
            (e["geoid"], e["metrics"].get(metric))
            for e in pool_entries
            if isinstance(e.get("metrics", {}).get(metric), (int, float))
        ]
        values_sorted = sorted(values, key=lambda x: (x[1], x[0]))
        n = len(values_sorted)
        for rank_idx, (geoid, _val) in enumerate(values_sorted):
            # percentile rank = (rank / n) * 100
            result[geoid] = round((rank_idx / max(n - 1, 1)) * 100, 1)
    return result


def _weighted_average(parts: list[tuple[float | None, float]]) -> float | None:
    """Weighted average that re-normalizes around missing factor parts."""
    total_weight = 0.0
    total = 0.0
    for value, weight in parts:
        if isinstance(value, (int, float)):
            total += float(value) * weight
            total_weight += weight
    if total_weight <= 0:
        return None
    return total / total_weight


def _pct(percentiles: dict[str, float], geoid: str) -> float | None:
    return percentiles.get(geoid)


# ---------------------------------------------------------------------------
# Main build function
# ---------------------------------------------------------------------------

def apply_config(
    gap_count_weight: float | None = None,
    gap_rate_weight: float | None = None,
    commuter_augment_alpha: float | None = None,
    min_rate_denominator: int | None = None,
) -> None:
    global GAP_COUNT_WEIGHT, GAP_RATE_WEIGHT, COMMUTER_AUGMENT_ALPHA, _MIN_RATE_DENOMINATOR
    if gap_count_weight is not None:
        GAP_COUNT_WEIGHT = gap_count_weight
    if gap_rate_weight is not None:
        GAP_RATE_WEIGHT = gap_rate_weight
    if commuter_augment_alpha is not None:
        COMMUTER_AUGMENT_ALPHA = commuter_augment_alpha
    if min_rate_denominator is not None:
        _MIN_RATE_DENOMINATOR = min_rate_denominator


def build(out_path: str | None = None) -> None:
    summary_dir = os.path.join(ROOT, "data", "hna", "summary")
    out_path = out_path or os.path.join(ROOT, "data", "hna", "ranking-index.json")

    print("Loading cross-reference datasets…", file=sys.stderr)
    ami_gap = load_ami_gap()
    ami_gap_place = load_ami_gap_by_place()
    chas = load_chas()
    chas_place = load_place_chas()
    lehd = load_lehd_index()
    lehd_place = load_place_lehd()
    county_pops = load_county_populations()
    opportunity_context = build_opportunity_context()
    vacancy_status = load_vacancy_status()
    print(f"  AMI gap counties: {len(ami_gap)}", file=sys.stderr)
    print(f"  AMI gap places (place-specific):  {len(ami_gap_place)}", file=sys.stderr)
    print(f"  CHAS counties: {len(chas)}", file=sys.stderr)
    print(f"  CHAS places (TIGER-apportioned):  {len(chas_place)}", file=sys.stderr)
    print(f"  LEHD counties: {len(lehd)}", file=sys.stderr)
    print(f"  LEHD places (TIGER-apportioned):  {len(lehd_place)}", file=sys.stderr)
    print(f"  County populations: {len(county_pops)}", file=sys.stderr)
    print(f"  Opportunity aggregates: {len(opportunity_context)}", file=sys.stderr)
    print(f"  Vacancy-status geographies: {len(vacancy_status)}", file=sys.stderr)

    # Load all summary files
    all_files = sorted(glob.glob(os.path.join(summary_dir, "*.json")))
    print(f"Found {len(all_files)} summary files", file=sys.stderr)

    entries: list[dict] = []
    county_count = 0
    place_count = 0
    cdp_count = 0

    for path in all_files:
        geoid = os.path.basename(path).replace(".json", "")
        if is_phantom_alias_geoid(geoid):
            continue
        summary = _load_json(path)
        if not summary:
            continue

        geo = summary.get("geo", {})
        geo_type = geo.get("type", "")
        label = geo.get("label", geoid)

        # Skip statewide summary (geoid="08", type="state") and any unrecognized types
        if geo_type not in ("county", "place", "cdp") or not geoid:
            continue

        # Derive region (counties directly; places inherit from containingCounty)
        county_fips5 = ""
        if geo_type == "county":
            county_fips5 = geoid[:5].zfill(5)
        else:
            county_fips5 = geo.get("containingCounty", geoid[:5]).zfill(5)

        region = COUNTY_REGION.get(county_fips5, "Other")

        try:
            metrics = compute_metrics(
                summary, ami_gap, ami_gap_place, chas, lehd, county_pops,
                chas_by_place=chas_place, lehd_by_place=lehd_place,
                opportunity_context=opportunity_context,
                vacancy_status=vacancy_status,
            )
        except Exception as exc:
            print(f"  [warn] metrics failed for {geoid}: {exc}", file=sys.stderr)
            # This dict describes a CRASH, not a jurisdiction. It already sets
            # the medians and the opportunity scores to None; the cost-burden
            # family was fabricating 0.0, which publishes a failed computation
            # as "nobody here is cost-burdened" (#1722).
            #
            # The rest of this fallback still fabricates zeros for the gap,
            # commuters, tenure and vacancy families. Those are left alone here
            # rather than swept, because each has consumers that have not been
            # checked for null-tolerance and this change is scoped to the
            # cost-burden defect. See the issue for the wider problem.
            metrics = {
                "housing_gap_units": 0,
                "local_low_wage_jobs": None,
                "affordable_units_lte60": None,
                "renter_households_lte60": None,
                "incommuter_households_lte60": None,
                "workforce_households_lte60": None,
                "workforce_gap_units": None,
                "workforce_gap_pct": None,
                "workforce_gap_basis": None,
                "low_income_households_lte30": 0,
                "housing_gap_rate_lte30": None,
                "pct_cost_burdened": None,
                "pct_renter_severe_burdened": None,
                "pct_deep_tier_burdened": None,
                "ami_gap_30pct": 0,
                "ami_gap_50pct": 0,
                "ami_gap_60pct": 0,
                # New field: unknown on a crash, never a fabricated 0 (AGENTS.md).
                "ami_gap_80pct": None,
                "pct_burdened_lte30": None,
                "pct_burdened_31to50": None,
                "pct_burdened_51to80": None,
                "pct_burdened_81to100": None,
                "pct_burdened_100plus": None,
                "pct_owner_burdened_30plus": None,
                "missing_ami_tiers": [],
                "in_commuters": 0,
                "commute_ratio": 0.0,
                "population_projection_20yr": 0,
                "future_units_needed_20yr": None,
                "senior_share_growth_pp": None,
                "population": None,
                "median_hh_income": None,
                "median_home_value": None,
                "home_value_to_income": None,
                "rent_to_income": None,
                "home_value_confidence": "missing",
                "opportunity_mobility_score": None,
                "walkability_score": None,
                "amenity_access_score": None,
                "qct_dda_score": None,
                "qct_share_pct": None,
                "dda_share_pct": None,
                "opportunity_geography_level": "missing",
                "amenity_access_context": "missing",
                "transit_stop_basis": "missing",
                "vacancy_rate_pct": 0.0,
                "active_market_vacancy_rate_pct": None,
                "raw_rental_vacancy_rate_pct": None,
                "raw_total_vacancy_rate_pct": None,
                "seasonal_vacancy_rate_pct": None,
                "seasonal_share_of_vacant": None,
                "vacancy_renter_base": 0,
                "vacancy_adjustment_method": "missing",
                "pct_renters": 0.0,
                "pct_multifamily": 0.0,
                "pct_sf_detached": 0.0,
                "pct_2to4_units": 0.0,
                "gross_rent_median": 0,
                "_ami_gap_source": "none",
                "_chas_source": "none",
                "_lehd_source": "none",
                "_null_critical_count": 0,
                "_approximated_fields": [],
                "_imputed_score_factors": [
                    "housing_gap_rate_lte30",
                    "pct_renter_severe_burdened",
                    "pct_deep_tier_burdened",
                    "home_value_to_income",
                    "rent_to_income",
                    "future_units_needed_20yr",
                    "senior_share_growth_pp",
                    "opportunity_mobility_score",
                    "walkability_score",
                    "amenity_access_score",
                    "qct_dda_score",
                ],
                "_opportunity_aggregated_fields": [],
            }

        # Extract data-quality flags and remove private keys from public metrics dict.
        null_critical_count = metrics.pop("_null_critical_count", 0)
        approximated_fields = metrics.pop("_approximated_fields", [])
        imputed_score_factors = metrics.pop("_imputed_score_factors", [])
        opportunity_aggregated_fields = metrics.pop("_opportunity_aggregated_fields", [])
        total_critical = 5  # number of CRITICAL_ACS_FIELDS checked in compute_metrics
        has_incomplete_data = (
            null_critical_count > 0
            and (null_critical_count / total_critical) > _INCOMPLETE_DATA_THRESHOLD
        ) or bool(imputed_score_factors)

        data_quality = {}
        if approximated_fields:
            data_quality["approximated_fields"] = approximated_fields
            # The 20-yr projection is the only field that uses the county
            # value directly (no scaling); every other approximated field
            # is population-share-scaled. Surface the right basis so
            # downstream UIs (Compare's approximation notice) don't claim
            # scaling when only the projection is flagged.
            _scaled = [f for f in approximated_fields if f != "population_projection_20yr"]
            data_quality["approximation_basis"] = (
                "county_scaled_by_population_share" if _scaled
                else "county_value_used_directly"
            )
        if imputed_score_factors:
            data_quality["imputed_score_factors"] = imputed_score_factors
        if opportunity_aggregated_fields:
            data_quality["opportunity_aggregated_fields"] = opportunity_aggregated_fields

        entry = {
            "geoid": geoid,
            "name": label,
            "type": geo_type,
            "region": region,
            "containingCounty": county_fips5,
            "metrics": metrics,
            "hasIncompleteData": has_incomplete_data,
            "nullCriticalMetrics": null_critical_count,
            "dataQuality": data_quality,
            "percentileRank": 0,  # filled in after sorting
            "medianComparison": 1.0,
        }
        entries.append(entry)

        if geo_type == "county":
            county_count += 1
        elif geo_type == "place":
            place_count += 1
        elif geo_type == "cdp":
            cdp_count += 1

    print(f"Processed: {county_count} counties, {place_count} places, {cdp_count} CDPs",
          file=sys.stderr)

    # methods-spec:begin scoring-chain  (methods.html §06 writes this block out
    # as formulas; test/methods-spec-sources.test.mjs fails when it changes
    # unreviewed)
    # Compute percentile ranks for B1 component scores. All scored factors use
    # per-geo-type pools so places rank against places, counties rank against
    # counties, and CDPs rank against CDPs.
    pct_gap_count = compute_percentile_ranks(entries, "housing_gap_units", within_geo_type=True)
    pct_gap_rate = compute_percentile_ranks(entries, "housing_gap_rate_lte30", within_geo_type=True)
    pct_wf_gap_count = compute_percentile_ranks(entries, "workforce_gap_units", within_geo_type=True)
    pct_wf_gap_rate = compute_percentile_ranks(entries, "workforce_gap_pct", within_geo_type=True)
    pct_cb = compute_percentile_ranks(entries, "pct_cost_burdened", within_geo_type=True)
    pct_severe_cb = compute_percentile_ranks(entries, "pct_renter_severe_burdened", within_geo_type=True)
    pct_deep_cb = compute_percentile_ranks(entries, "pct_deep_tier_burdened", within_geo_type=True)
    pct_home_value_income = compute_percentile_ranks(entries, "home_value_to_income", within_geo_type=True)
    pct_rent_income = compute_percentile_ranks(entries, "rent_to_income", within_geo_type=True)
    pct_future_units = compute_percentile_ranks(entries, "_future_units_score_input", within_geo_type=True)
    pct_senior_growth = compute_percentile_ranks(entries, "senior_share_growth_pp", within_geo_type=True)
    pct_overcrowding = compute_percentile_ranks(entries, "overcrowding_rate_pct", within_geo_type=True)
    pct_mobility = compute_percentile_ranks(entries, "opportunity_mobility_score", within_geo_type=True)
    pct_walkability = compute_percentile_ranks(entries, "walkability_score", within_geo_type=True)
    pct_amenity = compute_percentile_ranks(entries, "amenity_access_score", within_geo_type=True)
    pct_qct_dda = compute_percentile_ranks(entries, "qct_dda_score", within_geo_type=True)
    pct_in = compute_percentile_ranks(entries, "in_commuters", within_geo_type=True)
    pct_commute_ratio = compute_percentile_ranks(entries, "commute_ratio", within_geo_type=True)

    # Materialize QAP-aligned axes. Commuter pressure augments community need
    # only; it never subtracts from a high-burden / low-commute geography.
    for e in entries:
        gid = e["geoid"]
        # Gap pressure is the WORSE of two readings of the same question.
        #
        #   resident   affordable units vs renter households who live here
        #   workforce  affordable units vs the low-wage jobs located here
        #
        # max(), not a blend, and the direction is the whole point: a place is
        # in need if EITHER its residents are underserved OR the workforce it
        # employs cannot afford to live in it. Because it is a maximum, adding
        # the workforce reading can only raise a gap score, never lower one --
        # no geography loses standing because this metric arrived. Ranks still
        # move, since ranks are relative, but no score is reduced by it.
        #
        # A blend would have let a near-zero resident gap drag a severe
        # workforce gap back down, which is the failure being fixed.
        resident_gap_pressure = _weighted_average([
            (_pct(pct_gap_count, gid), GAP_COUNT_WEIGHT),
            (_pct(pct_gap_rate, gid), GAP_RATE_WEIGHT),
        ])
        workforce_gap_pressure = None
        if e["metrics"].get("workforce_gap_units") is not None:
            workforce_gap_pressure = _weighted_average([
                (_pct(pct_wf_gap_count, gid), GAP_COUNT_WEIGHT),
                (_pct(pct_wf_gap_rate, gid), GAP_RATE_WEIGHT),
            ])
        gap_pressure = max(
            [v for v in (resident_gap_pressure, workforce_gap_pressure) if v is not None],
            default=0.0,
        )
        cost_burden_pressure = _weighted_average([
            (_pct(pct_cb, gid), COST_ALL_RENTER_WEIGHT),
            (_pct(pct_severe_cb, gid), COST_SEVERE_WEIGHT),
            (_pct(pct_deep_cb, gid), COST_DEEP_TIER_WEIGHT),
        ])
        affordability_intensity = _weighted_average([
            (_pct(pct_home_value_income, gid), AFFORDABILITY_HOMEBUYER_WEIGHT),
            (_pct(pct_rent_income, gid), AFFORDABILITY_RENTER_WEIGHT),
        ])
        future_pressure = _weighted_average([
            (_pct(pct_future_units, gid), FUTURE_UNITS_WEIGHT),
            (_pct(pct_senior_growth, gid), FUTURE_SENIOR_WEIGHT),
        ])
        opportunity_score = _weighted_average([
            (_pct(pct_mobility, gid), OPPORTUNITY_WEIGHTS["opportunity_mobility_score"]),
            (_pct(pct_walkability, gid), OPPORTUNITY_WEIGHTS["walkability_score"]),
            (_pct(pct_amenity, gid), OPPORTUNITY_WEIGHTS["amenity_access_score"]),
            (_pct(pct_qct_dda, gid), OPPORTUNITY_WEIGHTS["qct_dda_score"]),
        ])
        commuter_pressure = (
            COMMUTER_COUNT_WEIGHT * pct_in.get(gid, 0.0)
            + COMMUTER_RATIO_WEIGHT * pct_commute_ratio.get(gid, 0.0)
        )
        overcrowding_score = (
            _pct(pct_overcrowding, gid)
            if e["metrics"].get("overcrowding_rate_pct") is not None
            else None
        )
        community_need_core = _weighted_average([
            (gap_pressure, COMMUNITY_NEED_WEIGHTS["gap_pressure_score"]),
            (cost_burden_pressure, COMMUNITY_NEED_WEIGHTS["cost_burden_pressure_score"]),
            (affordability_intensity, COMMUNITY_NEED_WEIGHTS["affordability_intensity_score"]),
            (future_pressure, COMMUNITY_NEED_WEIGHTS["future_pressure_score"]),
            (overcrowding_score, COMMUNITY_NEED_WEIGHTS["overcrowding_score"]),
        ]) or 0.0
        community_need_augmented = min(
            100.0,
            community_need_core * (1 + COMMUTER_AUGMENT_ALPHA * (commuter_pressure / 100.0)),
        )
        factor_scores = {
            "gap_pressure_score": gap_pressure,
            "resident_gap_pressure_score": resident_gap_pressure,
            "workforce_gap_pressure_score": workforce_gap_pressure,
            "cost_burden_pressure_score": cost_burden_pressure,
            "affordability_intensity_score": affordability_intensity,
            "future_pressure_score": future_pressure,
            "overcrowding_score": overcrowding_score,
            "commuter_pressure_score": commuter_pressure,
            "opportunity_score_raw": opportunity_score,
        }
        # Scores that are allowed to be absent stay absent. `round(value or 0)`
        # would publish 0.0 for "not measured", which reads as "measured, and
        # it is the floor" -- the same confusion this whole metric exists to
        # undo. overcrowding_score was already handled this way; the workforce
        # score joins it rather than getting a special case of its own.
        nullable_scores = {"overcrowding_score", "workforce_gap_pressure_score"}
        for key, value in factor_scores.items():
            if key in nullable_scores and value is None:
                e["metrics"][key] = None
            else:
                e["metrics"][key] = round(value or 0.0, 1)
        e["metrics"]["commuter_pressure_score"] = round(commuter_pressure, 1)
        e["metrics"]["community_need_core_score"] = round(community_need_core, 1)
        e["metrics"]["community_need_augmented_raw"] = round(community_need_augmented, 1)

    pct_community_need = compute_percentile_ranks(
        entries, "community_need_augmented_raw", within_geo_type=True
    )

    # overall_need_score: QAP-aligned weighted blend of Community Need and
    # Opportunity, with a light confidence penalty for imputed / aggregated
    # inputs. Higher = stronger need-plus-opportunity screen.
    for e in entries:
        gid = e["geoid"]
        dq = e.get("dataQuality", {})
        confidence_penalty = 0.0
        confidence_penalty += len(dq.get("imputed_score_factors", [])) * CONFIDENCE_PENALTY_PER_IMPUTED_FACTOR
        confidence_penalty += len(dq.get("approximated_fields", [])) * CONFIDENCE_PENALTY_PER_APPROXIMATED_FIELD
        confidence_penalty += len(dq.get("opportunity_aggregated_fields", [])) * 0.005
        if e["metrics"].get("home_value_confidence") in ("low", "acs_raw"):
            confidence_penalty += 0.02
        if e["metrics"].get("opportunity_geography_level") == "county_context":
            confidence_penalty += 0.02
        confidence_multiplier = round(max(MIN_CONFIDENCE_MULTIPLIER, 1.0 - confidence_penalty), 3)

        community_need = pct_community_need.get(gid, 0.0)
        opportunity_score = e["metrics"].get("opportunity_score_raw", 0.0)
        raw_score = _weighted_average([
            (community_need, AXIS_WEIGHTS["community_need"]),
            (opportunity_score, AXIS_WEIGHTS["opportunity"]),
        ]) or 0.0
        e["metrics"]["community_need_score"] = round(community_need, 1)
        e["metrics"]["opportunity_score"] = round(opportunity_score, 1)
        e["metrics"]["overall_need_score_raw"] = round(raw_score, 1)
        e["metrics"]["score_confidence_multiplier"] = confidence_multiplier
        score = round(min(100.0, max(0.0, raw_score)) * confidence_multiplier, 1)
        e["metrics"]["overall_need_score"] = score

    # methods-spec:end scoring-chain

    # The gap percentile, under a name that says which metric it describes.
    # It used to be published as `percentileRank` and displayed beside the
    # rank, where it read as the percentile OF that rank. It is not: it is the
    # percentile of housing_gap_units within geo type, while rank is global and
    # ordered by overall_need_score. percentileRank is now derived from rank
    # itself, below, after ranks are assigned.
    for e in entries:
        e["gapPercentile"] = pct_gap_count.get(e["geoid"], 0.0)

    # Compute median comparison (relative to median housing_gap_units)
    all_gap_vals = sorted(
        [e["metrics"]["housing_gap_units"] for e in entries if e["metrics"]["housing_gap_units"] > 0]
    )
    if all_gap_vals:
        mid = len(all_gap_vals) // 2
        median_gap = all_gap_vals[mid] if len(all_gap_vals) % 2 else (all_gap_vals[mid - 1] + all_gap_vals[mid]) / 2
        for e in entries:
            gap = e["metrics"]["housing_gap_units"]
            e["medianComparison"] = round(gap / max(median_gap, 1), 2) if gap else 0.0
    else:
        median_gap = 0

    # Sort by overall_need_score descending, then assign rank
    entries.sort(key=lambda e: (-e["metrics"]["overall_need_score"], e["geoid"]))
    for rank_idx, e in enumerate(entries):
        e["rank"] = rank_idx + 1

    # percentileRank is derived from `rank`, not computed alongside it.
    #
    # Computing it separately is what broke it. Even pointed at the right
    # metric, compute_percentile_ranks breaks ties by (value, geoid) ascending
    # while rank breaks by (-score, geoid): within a tie group the BETTER rank
    # took the LOWER percentile, which produced 158 inversions across the
    # state. Two orderings of the same data will always find a way to
    # disagree.
    #
    # Deriving it makes the agreement structural. Rank 1 is the 100th
    # percentile and rank n is the 0th, by construction, with no tolerance to
    # pick and no tie-break to keep in sync.
    total_ranked = len(entries)
    for e in entries:
        e["percentileRank"] = round(
            (total_ranked - e["rank"]) / max(total_ranked - 1, 1) * 100, 1
        )

    # Display-only transit zone share (#1971). Attached here, after every
    # score, rank and percentile above is final, so nothing above can read
    # it. It lives beside `metrics`, not in it: the digest builder and other
    # consumers iterate `metrics`, and this must not become a metric.
    transit_zone_meta, transit_zone_records = load_transit_zone()
    for e in entries:
        e["transitZone"] = transit_zone_record(e["geoid"], transit_zone_records, transit_zone_meta)

    # Build output
    metrics_meta = [
        {
            "id": "overall_need_score",
            "label": "Overall Housing Need Score",
            "description": (
                "QAP-aligned screening index (0–100) blending Community Need (55%) "
                "and Opportunity / Geography (45%). Community Need uses B1 need "
                "factors with commuter pressure as an augment-only multiplier. "
                "Opportunity blends mobility, walkability, "
                "amenity access, and QCT/DDA context. Entries with imputed, county-"
                "context, or aggregated inputs receive a light confidence down-weight."
            ),
            "unit": "score",
            "sortOrder": "descending",
        },
        {
            "id": "community_need_score",
            "label": "Community Need Axis",
            "description": "Type-scoped percentile score for QAP-style community need after commuter augment-only adjustment",
            "unit": "score",
            "sortOrder": "descending",
        },
        {
            "id": "opportunity_score",
            "label": "Opportunity Axis",
            "description": "Type-scoped percentile blend of mobility, walkability/transit, amenity access, and QCT/DDA context",
            "unit": "score",
            "sortOrder": "descending",
        },
        {
            "id": "gap_pressure_score",
            "label": "Gap Pressure Score",
            "description": "Type-scoped percentile blend of absolute 30% AMI unit gap and gap rate per low-income household",
            "unit": "score",
            "sortOrder": "descending",
        },
        {
            "id": "opportunity_mobility_score",
            "label": "Opportunity Mobility Score",
            "description": "Population-weighted Opportunity Insights tract mobility index aggregated to geography",
            "unit": "score",
            "sortOrder": "descending",
        },
        {
            "id": "walkability_score",
            "label": "Walkability / Transit Score",
            "description": "Population-weighted EPA Smart Location walk/transit score aggregated from tracts",
            "unit": "score",
            "sortOrder": "descending",
        },
        {
            "id": "amenity_access_score",
            "label": "Amenity Access Score",
            "description": "Centroid-radius access score for grocery, healthcare, schools, and transit stops (statewide stop file: confirmed public scheduled stops; OpenStreetMap-only stops only where no confirmed stop is in range, flagged in transit_stop_basis); rural sparsity is labeled in context fields",
            "unit": "score",
            "sortOrder": "descending",
        },
        {
            "id": "qct_dda_score",
            "label": "QCT / DDA Score",
            "description": "QCT tract-share or county-level DDA context for the LIHTC 30% basis-boost geography signal",
            "unit": "score",
            "sortOrder": "descending",
        },
        {
            "id": "housing_gap_rate_lte30",
            "label": "30% AMI Gap Rate",
            "description": "30% AMI unit deficit divided by households at or below 30% AMI; suppressed below the minimum denominator floor",
            "unit": "percent",
            "sortOrder": "descending",
        },
        {
            "id": "cost_burden_pressure_score",
            "label": "Cost-Burden Pressure Score",
            "description": "Type-scoped percentile blend of all-renter cost burden, severe renter burden, and deep-tier renter burden",
            "unit": "score",
            "sortOrder": "descending",
        },
        {
            "id": "pct_renter_severe_burdened",
            "label": "% Severely Rent-Burdened",
            "description": "HUD CHAS share of renter households paying at least 50% of income on housing",
            "unit": "percent",
            "sortOrder": "descending",
        },
        {
            "id": "pct_deep_tier_burdened",
            "label": "% Burdened at ≤50% AMI",
            "description": "HUD CHAS share of renter households at or below 50% AMI paying at least 30% of income on housing",
            "unit": "percent",
            "sortOrder": "descending",
        },
        {
            "id": "affordability_intensity_score",
            "label": "Affordability Intensity Score",
            "description": "Type-scoped percentile blend of median home value-to-income and median gross rent-to-income ratios",
            "unit": "score",
            "sortOrder": "descending",
        },
        {
            "id": "future_pressure_score",
            "label": "Future Pressure Score",
            "description": "Type-scoped percentile blend of DOLA 20-year incremental unit need and senior-share growth",
            "unit": "score",
            "sortOrder": "descending",
        },
        {
            "id": "overcrowding_score",
            "label": "Overcrowding Pressure Score",
            "description": "Type-scoped percentile rank of ACS occupied units with more than 1.0 occupants per room",
            "unit": "score",
            "sortOrder": "descending",
        },
        {
            "id": "housing_gap_units",
            "label": "Housing Units Needed (30% AMI)",
            "description": "Deficit of affordable housing units at 30% AMI",
            "unit": "units",
            "sortOrder": "descending",
        },
        {
            "id": "local_low_wage_jobs",
            "label": "Local jobs paying under $40k",
            "description": (
                "LODES workplace jobs in LODES earnings bands CE01 + CE02 "
                "(up to $3,333/month). Counts jobs LOCATED here, whoever fills "
                "them and wherever they sleep. Context only since 2026-10: the "
                "workforce gap counts households, not jobs."
            ),
            "unit": "jobs",
            "sortOrder": "descending",
        },
        {
            "id": "affordable_units_lte60",
            "label": "Rental units affordable at 60% AMI or below",
            "description": (
                "Supply side of the workforce gap. The 60% band, not the 30% "
                "band used by housing_gap_units: the workforce gap asks about "
                "lower-income working households, not only the lowest-income."
            ),
            "unit": "units",
            "sortOrder": "descending",
        },
        {
            "id": "renter_households_lte60",
            "label": "Renter households at 60% AMI or below",
            "description": (
                "Renter households living here with incomes at or below 60% "
                "AMI, from the same record as affordable_units_lte60."
            ),
            "unit": "households",
            "sortOrder": "descending",
        },
        {
            "id": "incommuter_households_lte60",
            "label": "In-commuter households at 60% AMI or below",
            "description": (
                "Households of everyone who commutes in to work here (LODES "
                "primary jobs) with incomes at or below 60% AMI, through the "
                "ACS PUMS crosswalk in data/hna/workforce-need.json. No "
                "move-closer share is applied."
            ),
            "unit": "households",
            "sortOrder": "descending",
        },
        {
            "id": "workforce_households_lte60",
            "label": "Renter and in-commuter households at 60% AMI or below",
            "description": (
                "renter_households_lte60 plus incommuter_households_lte60: the "
                "demand side of the workforce gap."
            ),
            "unit": "households",
            "sortOrder": "descending",
        },
        {
            "id": "workforce_gap_units",
            "label": "Workforce housing gap",
            "description": (
                "workforce_households_lte60 minus affordable_units_lte60, "
                "floored at zero: lower-income renters here and households of "
                "lower-income in-commuters with no affordable rental here to "
                "match them. In-commuters stay on the demand side, so a "
                "jurisdiction cannot zero it out by pricing its workforce into "
                "the next town."
            ),
            "unit": "units",
            "sortOrder": "descending",
        },
        {
            "id": "workforce_gap_pct",
            "label": "% of lower-income renter and in-commuter households without a matching affordable rental",
            "description": (
                "workforce_gap_units as a share of workforce_households_lte60. "
                "Suppressed below 50 households, the same denominator floor "
                "the other rate metrics use."
            ),
            "unit": "percent",
            "sortOrder": "descending",
        },
        {
            "id": "workforce_gap_basis",
            "label": "Workforce gap basis",
            "description": (
                "Which sources produced the workforce gap: "
                "place_renters_plus_incommuters_vs_units_lte60 or "
                "county_renters_plus_incommuters_vs_units_lte60. Absent when "
                "any part is unknown, in which case the gap itself is null "
                "rather than 0."
            ),
            "unit": "category",
            "sortOrder": "ascending",
        },
        {
            "id": "pct_cost_burdened",
            "label": "% Rent-Burdened Households",
            "description": "Percentage of renter households paying ≥30% of income on housing",
            "unit": "percent",
            "sortOrder": "descending",
        },
        {
            "id": "overcrowding_rate_pct",
            "label": "% Overcrowded Households",
            "description": "ACS DP04 occupied units with 1.01 or more occupants per room divided by occupied units; suppressed below the minimum denominator floor",
            "unit": "percent",
            "sortOrder": "descending",
        },
        {
            "id": "ami_gap_30pct",
            "label": "Units Needed at 30% AMI",
            "description": "Unit deficit at 30% of Area Median Income",
            "unit": "units",
            "sortOrder": "descending",
        },
        {
            "id": "ami_gap_50pct",
            "label": "Units Needed at 50% AMI",
            "description": "Unit deficit at 50% of Area Median Income",
            "unit": "units",
            "sortOrder": "descending",
        },
        {
            "id": "ami_gap_60pct",
            "label": "Units Needed at 60% AMI",
            "description": "Unit deficit at 60% of Area Median Income (primary LIHTC tier)",
            "unit": "units",
            "sortOrder": "descending",
        },
        {
            "id": "pct_burdened_lte30",
            "label": "% Burdened at ≤30% AMI",
            "description": "CHAS: percentage of renter households at or below 30% AMI that are cost-burdened",
            "unit": "percent",
            "sortOrder": "descending",
        },
        {
            "id": "pct_burdened_31to50",
            "label": "% Burdened at 31–50% AMI",
            "description": "CHAS: percentage of renter households at 31–50% AMI that are cost-burdened",
            "unit": "percent",
            "sortOrder": "descending",
        },
        {
            "id": "pct_burdened_51to80",
            "label": "% Burdened at 51–80% AMI",
            "description": "CHAS: percentage of renter households at 51–80% AMI that are cost-burdened",
            "unit": "percent",
            "sortOrder": "descending",
        },
        {
            "id": "in_commuters",
            "label": "In-Commuters (LEHD)",
            "description": "Workers employed in this county who live in another county (LEHD LODES OD)",
            "unit": "persons",
            "sortOrder": "descending",
        },
        {
            "id": "commute_ratio",
            "label": "In-Commute Ratio",
            "description": "Share of local jobs filled by workers living outside the geography (%)",
            "unit": "percent",
            "sortOrder": "descending",
        },
        {
            "id": "commuter_pressure_score",
            "label": "Commuter Pressure Score",
            "description": "Type-scoped percentile blend of in-commuter count (50%) and in-commute ratio (50%)",
            "unit": "score",
            "sortOrder": "descending",
        },
        {
            "id": "score_confidence_multiplier",
            "label": "Score Confidence Multiplier",
            "description": "Multiplier applied to the raw composite score for imputed or county-approximated score inputs",
            "unit": "ratio",
            "sortOrder": "descending",
        },
        {
            "id": "population_projection_20yr",
            "label": "Population (20-yr Projection)",
            "description": "DOLA-projected population approximately 20 years from base year",
            "unit": "persons",
            "sortOrder": "descending",
        },
        {
            "id": "population",
            "label": "Current Population",
            "description": "ACS 5-year estimate of total population",
            "unit": "persons",
            "sortOrder": "descending",
        },
        {
            "id": "median_hh_income",
            "label": "Median Household Income",
            "description": "ACS median household income (most recent vintage)",
            "unit": "dollars",
            "sortOrder": "descending",
        },
        {
            "id": "pct_renters",
            "label": "% Renter-Occupied",
            "description": "Percentage of occupied housing units that are renter-occupied",
            "unit": "percent",
            "sortOrder": "descending",
        },
        {
            "id": "vacancy_rate_pct",
            "label": "Active-Market Vacancy Rate",
            "description": "ACS B25004 for-rent plus for-sale-only vacant units divided by total housing units; small renter-base places fall back to county active-market vacancy",
            "unit": "percent",
            "sortOrder": "descending",
        },
        {
            "id": "raw_rental_vacancy_rate",
            "label": "Raw Rental Vacancy Rate",
            "description": "ACS DP04 raw rental vacancy rate retained for transparency",
            "unit": "percent",
            "sortOrder": "descending",
        },
        {
            "id": "seasonal_share_of_vacant",
            "label": "Seasonal Share of Vacant Units",
            "description": "ACS B25004 seasonal, recreational, or occasional-use vacant units as a share of all vacant units",
            "unit": "percent",
            "sortOrder": "descending",
        },
        {
            "id": "gross_rent_median",
            "label": "Median Gross Rent",
            "description": "ACS median gross rent (rent + utilities)",
            "unit": "dollars",
            "sortOrder": "descending",
        },
    ]

    output = {
        "metadata": {
            "generatedAt": utc_now_z(),
            "version": "1.0",
            "totalCounties": county_count,
            "totalPlaces": place_count,
            "totalCDPs": cdp_count,
            "totalEntries": len(entries),
            "medianHousingGap": int(median_gap),
            "note": (
                "Rankings derived from ACS 5-year estimates, DOLA population projections, "
                "HUD CHAS cost-burden data, LEHD LODES commuting flows, AMI gap modeling, "
                "ACS B25004 vacancy status, Opportunity Insights, EPA Smart Location data, "
                "amenities, and QCT/DDA context. "
                "Overall need score weights: 55% community need and 45% opportunity. "
                "Commuter pressure is an augment-only community-need multiplier, not a standalone weight. "
                "Generated by scripts/hna/build_ranking_index.py."
            ),
            "transitZone": transit_zone_meta,
            "transitStops": transit_stops_meta(),
        },
        "metrics": metrics_meta,
        "rankings": entries,
    }

    # The score input is internal: a place under 250 households must not
    # publish a figure its page calls too small to forecast.
    for e in entries:
        (e.get("metrics") or {}).pop("_future_units_score_input", None)

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as fh:
        json.dump(output, fh, indent=2, ensure_ascii=False)

    print(f"✓ Wrote {out_path} ({len(entries)} entries)", file=sys.stderr)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build the HNA comparative ranking index.")
    parser.add_argument("--output", default=os.path.join(ROOT, "data", "hna", "ranking-index.json"))
    parser.add_argument("--gap-count-weight", type=float, default=None)
    parser.add_argument("--gap-rate-weight", type=float, default=None)
    parser.add_argument("--commuter-augment-alpha", type=float, default=None)
    parser.add_argument("--min-rate-denominator", type=int, default=None)
    args = parser.parse_args(argv)

    apply_config(
        gap_count_weight=args.gap_count_weight,
        gap_rate_weight=args.gap_rate_weight,
        commuter_augment_alpha=args.commuter_augment_alpha,
        min_rate_denominator=args.min_rate_denominator,
    )
    build(out_path=args.output)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
