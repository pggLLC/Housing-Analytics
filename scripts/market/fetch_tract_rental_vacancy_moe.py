#!/usr/bin/env python3
"""
scripts/market/fetch_tract_rental_vacancy_moe.py

The Census margins of error behind tract rental vacancy in Colorado: homes vacant and for rent (ACS table B25004,
line 2), rented but not yet occupied (B25004, line 3) and renter-occupied homes (B25003, line 3), each with its 90%
margin of error, for every census tract: every term of acs_tract_metrics_co.json's rental vacancy rate.

Why (4 Dec 2026): the member CHFA study draft printed "rental vacancy 0.0%" for a market area and called it a tight
market. The Census publishes the tracts' homes for rent as 0 with a margin of 14 to 19 homes each: its sample found
none, which does not mean there are none. data/market/acs_tract_metrics_co.json carries the estimates but not their
margins, so a figure like that could not be told apart from a measured one. This file adds the margins, so a market
area's rate can show its margin and say when the count is too small to rely on (as HA #3164 did for towns).

Source: Census Reporter's free ACS API (no key), which serves the Census Bureau's published estimates and margins
unchanged: https://api.censusreporter.org/1.0/data/show/acs2024_5yr?table_ids=B25004,B25003&geo_ids=140|04000US08

Output:
    data/market/acs_tract_rental_vacancy_moe_co.json

Usage:
    python3 scripts/market/fetch_tract_rental_vacancy_moe.py

The fetch stops, and leaves the committed file alone, if fewer tracts come back than expected or if the homes-for-rent
estimates disagree with acs_tract_metrics_co.json (the two must be the same ACS release).
"""

import json
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
OUT_FILE = ROOT / "data" / "market" / "acs_tract_rental_vacancy_moe_co.json"
METRICS_FILE = ROOT / "data" / "market" / "acs_tract_metrics_co.json"
RELEASE = "acs2024_5yr"
# One literal (the source URL sweep reads URLs from the diff); RELEASE must match it.
URL = "https://api.censusreporter.org/1.0/data/show/acs2024_5yr?table_ids=B25004,B25003&geo_ids=140|04000US08"
MIN_TRACTS = 1400
MAX_DISAGREE = 0.01  # share of tracts whose homes-for-rent estimate may differ from acs_tract_metrics_co.json


def fetch(url=URL):
    req = urllib.request.Request(url, headers={"User-Agent": "housing-analytics-data-build"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)


def whole(x):
    return None if x is None else int(round(float(x)))


def tracts_from(payload):
    out = {}
    for gid, v in (payload.get("data") or {}).items():
        if not gid.startswith("14000US08"):
            continue
        b4, b3 = v.get("B25004") or {}, v.get("B25003") or {}
        e4, m4, e3, m3 = b4.get("estimate") or {}, b4.get("error") or {}, b3.get("estimate") or {}, b3.get("error") or {}
        out[gid[7:]] = [whole(e4.get("B25004002")), whole(m4.get("B25004002")), whole(e3.get("B25003003")), whole(m3.get("B25003003")),
                        whole(e4.get("B25004003")), whole(m4.get("B25004003"))]
    return out


def check(tracts, metrics_path=None):
    metrics_path = metrics_path or METRICS_FILE
    if len(tracts) < MIN_TRACTS:
        raise SystemExit("only %d tracts came back (expected at least %d); file left alone" % (len(tracts), MIN_TRACTS))
    # Every estimate and every margin, or nothing: a file of null margins would throw away what it exists to hold.
    gaps = [g for g, v in tracts.items() if any(x is None for x in v)]
    if gaps:
        raise SystemExit("%d tracts came back without every estimate and margin (first %s); file left alone" % (len(gaps), gaps[:3]))
    if metrics_path.exists():
        m = {t["geoid"]: t for t in json.loads(metrics_path.read_text()).get("tracts", [])}
        both = [g for g in tracts if g in m and m[g].get("vacant_for_rent") is not None and tracts[g][0] is not None]
        off = [g for g in both if m[g]["vacant_for_rent"] != tracts[g][0]]
        if both and len(off) / len(both) > MAX_DISAGREE:
            raise SystemExit("%d of %d tracts' homes for rent differ from %s (first %s); not the same ACS release? file left alone"
                             % (len(off), len(both), metrics_path.name, off[:3]))


def build(payload, now=None):
    tracts = tracts_from(payload)
    check(tracts)
    rel = payload.get("release") or {}
    return {
        "meta": {
            "title": "Census margins of error for tract rental vacancy, Colorado",
            "source": "U.S. Census Bureau, American Community Survey " + (rel.get("name") or RELEASE) + ", tables B25004 (vacancy status) and B25003 (tenure), via Census Reporter",
            "source_url": URL,
            "census_tables": "https://data.census.gov/table/ACSDT5Y2024.B25004",
            "release": rel.get("id") or RELEASE,
            "years": rel.get("years") or "2020-2024",
            "fetched": (now or datetime.now(timezone.utc)).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "tract_count": len(tracts),
            "columns": ["for_rent", "for_rent_moe", "renter_hh", "renter_hh_moe", "rented_not_occupied", "rented_not_occupied_moe"],
            "fields": {
                "for_rent": "B25004_002E: vacant homes for rent",
                "for_rent_moe": "B25004_002M: its 90% margin of error. A 0 estimate carries the Census's published margin for a zero (for example 0 +/- 14): the sample found none, not that there are none.",
                "renter_hh": "B25003_003E: renter-occupied homes",
                "renter_hh_moe": "B25003_003M: its 90% margin of error",
                "rented_not_occupied": "B25004_003E: vacant homes rented, not yet occupied",
                "rented_not_occupied_moe": "B25004_003M: its 90% margin of error",
            },
            "method": "For an area of several tracts, add the estimates and combine the margins as the root of the sum of their squares (ACS Accuracy of the Data). Rental vacancy is for rent / (renter-occupied + for rent + rented, not occupied), the Census HVS convention acs_tract_metrics_co.json uses. Where the margin on the homes for rent is as large as the count, the rate is not reliable.",
        },
        "tracts": dict(sorted(tracts.items())),
    }


def main():
    out = build(fetch())
    OUT_FILE.write_text(json.dumps(out, separators=(",", ":")) + "\n")
    print("wrote %s: %d tracts" % (OUT_FILE.relative_to(ROOT), out["meta"]["tract_count"]))


if __name__ == "__main__":
    main()
