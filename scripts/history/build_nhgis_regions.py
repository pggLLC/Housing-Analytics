#!/usr/bin/env python3
"""Colorado housing by COHO region, 1940-2020, from IPUMS NHGIS.

Input: the regional-sums JSON that .github/workflows/nhgis-county-pull.yml
uploads (county rows never leave the runner; NHGIS terms). Output:
data/history/nhgis-co-regions.json, chart-ready decennial series by region,
each carrying the NHGIS citation.

Usage: python3 scripts/history/build_nhgis_regions.py --artifact PATH --run RUN_ID
"""
import argparse, json, os
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "data", "history", "nhgis-co-regions.json")
DECADES = ["1970", "1980", "1990", "2000", "2010", "2020"]

# NHGIS codes, checked against Census figures COHO already publishes
# (data/history/colorado-decades.json): Colorado housing units 1940 and
# 1970-2000 and owner shares match exactly; seasonal share matches 1980-2000.
SERIES = {
    "population": {"label": "People", "tenure": "all", "unit": "people",
                   "codes": {"A00AA" + y: y for y in ["1940", "1950", "1960"] + DECADES},
                   "nhgis": "Time series A00 Total Population (nominal)",
                   "note": ("Census counts on census day (1 April 2020: 5,773,714). FRED COPOP, used in colorado-decades.json, is the Census "
                            "Bureau's yearly estimate series, so it differs by up to 0.9% (1960); the counts here are the census figures.")},
    "housing_units": {"label": "Homes (housing units)", "tenure": "all", "unit": "homes",
                      "codes": {"BXR001": "1940", **{("A43AA" + y, "A43AB" + y): y for y in DECADES}},
                      "nhgis": "1940 table NT43 Dwelling Units; time series A43 Housing Units by Occupancy Status (occupied + vacant)"},
    "occupied": {"label": "Occupied homes (households)", "tenure": "all", "unit": "homes",
                 "codes": {"BXS001": "1940", **{"A43AA" + y: y for y in DECADES}},
                 "nhgis": "1940 table NT44 Occupied Dwelling Units; time series A43 (occupied)",
                 "note": ("1940 counts every occupied dwelling (316,000 = 146,455 owner + 169,545 tenant). The Census crowding table in "
                          "colorado-decades.json counts only the 311,232 occupied homes that reported persons per room, so its 1940 "
                          "household figure is smaller; 1970-2000 match exactly.")},
    "owner": {"label": "Owner-occupied homes", "tenure": "owner", "unit": "homes",
              "codes": {"BXV001": "1940", **{"B37AA" + y: y for y in DECADES}},
              "nhgis": "1940 table NT47 Occupied Dwelling Units by Tenancy Status (owner); time series B37 Occupied Housing Units by Tenure (owner)"},
    "renter": {"label": "Renter-occupied homes", "tenure": "renter", "unit": "homes",
               "codes": {"BXV002": "1940", **{"B37AB" + y: y for y in DECADES}},
               "nhgis": "1940 table NT47 (tenant); time series B37 (renter)"},
    "seasonal": {"label": "Homes held for seasonal or occasional use", "tenure": "all", "unit": "homes",
                 "codes": {"AT1AD" + y: y for y in DECADES[1:]},
                 "nhgis": "Time series AT1 Vacant Housing Units by Vacancy Status (seasonal, recreational or occasional use)",
                 "note": "1970 left out: NHGIS's 1970 figure (2.9% of Colorado homes) does not match the Census history table's 4.2%, so the 1970 definition differs."},
    "no_bath_1940": {"label": "Homes reporting no bathtub or shower (1940)", "tenure": "all", "unit": "homes",
                     "codes": {"BX7001": "1940"},
                     "nhgis": "1940 table NT58 Dwelling Units which Reported Having No Bathtub or Shower in the Unit"},
    "running_water_1940": {"label": "Homes reporting running water (1940)", "tenure": "all", "unit": "homes",
                           "codes": {"BX6001": "1940"},
                           "nhgis": "1940 table NT57 Dwelling Units which Reported Having Running Water in the Dwelling Unit"},
}


def value(sums, code):
    if isinstance(code, tuple):
        parts = [sums.get(c) for c in code]
        return None if any(p is None for p in parts) else sum(parts)
    return sums.get(code)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--artifact", required=True)
    ap.add_argument("--run", required=True)
    a = ap.parse_args()
    run_id = a.run
    with open(a.artifact) as f:
        art = json.load(f)
    merged = {}
    for t in art["tables"].values():
        for reg, cols in t["sums"].items():
            merged.setdefault(reg, {}).update(cols)
    regions = [r for r in merged if r not in ("Colorado", "Former county (no longer exists)")]
    regions = sorted(regions) + ["Colorado"]
    out_series = {}
    for key, spec in SERIES.items():
        by_region = {}
        for reg in regions:
            pts = {}
            for code, year in spec["codes"].items():
                v = value(merged[reg], code)
                pts[year] = None if v is None else int(round(v))
            by_region[reg] = dict(sorted(pts.items()))
        out_series[key] = {k: v for k, v in spec.items() if k != "codes"} | {"values": by_region}
    # Owner share of occupied homes, a COHO calculation from the counts above.
    share = {}
    for reg in regions:
        o, r = out_series["owner"]["values"][reg], out_series["renter"]["values"][reg]
        share[reg] = {y: (None if o[y] is None or r[y] is None or (o[y] + r[y]) == 0
                          else round(100 * o[y] / (o[y] + r[y]), 1)) for y in o}
    out_series["owner_share"] = {"label": "Share of occupied homes that are owner-occupied", "tenure": "owner",
                                 "unit": "percent", "calc": "owner / (owner + renter) x 100", "values": share}
    out = {
        "meta": {
            "title": "Colorado housing by region, 1940-2020",
            "source": "IPUMS NHGIS, University of Minnesota (www.nhgis.org)",
            "citation": art["meta"]["citation"],
            "terms_url": art["meta"]["terms_url"],
            "license": ("Regional totals are COHO's sums of NHGIS county counts (results). County rows were never "
                        "downloaded or stored (NHGIS terms: no redistribution of the data without permission)."),
            "extract": art["meta"]["extract"],
            "workflow_run": f"https://github.com/pggLLC/Housing-Analytics/actions/runs/{run_id}",
            "regions_from": art["meta"]["regions_from"],
            "years_note": "NHGIS has county housing tables for 1940 and 1970 on; none for 1950 or 1960. People are counted every decade.",
            "former_county": "Greenwood County (1870-1874) is in NHGIS's county tables; it existed in no year shown here.",
            "generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "builder": "scripts/history/build_nhgis_regions.py",
        },
        "regions": regions,
        "series": out_series,
    }
    with open(OUT, "w") as f:
        json.dump(out, f, indent=1)
        f.write("\n")
    print("wrote", OUT)


if __name__ == "__main__":
    main()
