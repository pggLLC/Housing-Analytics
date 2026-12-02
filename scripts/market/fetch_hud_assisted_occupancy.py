#!/usr/bin/env python3
"""
scripts/market/fetch_hud_assisted_occupancy.py

Occupancy and wait time at HUD-assisted rental homes in Colorado: HUD's Picture of
Subsidized Households figures as HUD publishes them on two of its public map layers,
Multifamily Properties - Assisted (project-based Section 8, 202, 811 and similar) and
Public Housing Developments.

The market area tool shows these beside CHFA's capture rate (paul, 2026-12-01: "add
vacancy evidence"). CHFA's 2027-28 QAP looks more favorably on a market area with low
vacancy, and its Market Study Guide asks for each comparable's vacancies and wait list.
These homes are not CHFA's comparables (they carry rent help), so they are shown as
evidence of demand at the lowest incomes, never put into the rate.

Output:
    data/market/hud_assisted_occupancy_co.json

Usage:
    python3 scripts/market/fetch_hud_assisted_occupancy.py

Only the fields below are kept. HUD's layers also carry manager names, phone numbers
and email addresses; none of them is written.

HUD's missing-value codes (negative numbers) are written as null. A wait of 0 months
is kept as HUD reports it; the tool says how many properties report one.

All sources are free and publicly accessible without authentication.
"""

import json
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
OUT_FILE = ROOT / "data" / "market" / "hud_assisted_occupancy_co.json"
HUD = "https://services.arcgis.com/VTyQ9soqVukalItT/arcgis/rest/services"
LAYERS = {
    "multifamily": {
        "service": HUD + "/Multifamily_Properties_Assisted/FeatureServer/0",
        "name": "PROPERTY_NAME_TEXT",
        "fields": ["PROPERTY_ID", "PROPERTY_NAME_TEXT", "TOTAL_UNIT_COUNT", "TOTAL_ASSISTED_UNIT_COUNT", "TOTAL_AVBL_UNITS",
                   "CLIENT_GROUP_NAME", "TAXCREDIT1"],
    },
    "public_housing": {
        "service": HUD + "/Public_Housing_Developments/FeatureServer/0",
        "name": "PROJECT_NAME",
        "fields": ["DEVELOPMENT_CODE", "PROJECT_NAME", "TOTAL_UNITS", "TOTAL_DWELLING_UNITS", "TOTAL_OCCUPIED", "REGULAR_VACANT",
                   "FORMAL_PARTICIPANT_NAME"],
    },
}
# Picture of Subsidized Households fields both layers carry.
PSH = ["PCT_OCCUPIED", "NUMBER_REPORTED", "PCT_REPORTED", "MONTHS_SINCE_REPORT", "MONTHS_WAITING", "MONTHS_FROM_MOVEIN"]
PLACE = ["STD_ADDR", "STD_CITY", "STD_ZIP5", "STATE2KX", "CNTY2KX", "TRACT2KX", "LAT", "LON"]
WHERE = "STD_ST='CO'"
PAGE = 1000
# A fetch that returns far fewer than HUD lists for Colorado stops here instead of replacing the file.
MIN_ROWS = {"multifamily": 250, "public_housing": 40}


def log(msg: str) -> None:
    print(f"[{datetime.now(timezone.utc).strftime('%H:%M:%S')}] {msg}", flush=True)


def get(url: str, params: dict, retries: int = 5) -> dict:
    full = url + "?" + urllib.parse.urlencode(params)
    last = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(full, headers={"User-Agent": "HousingAnalytics/1.0"})
            with urllib.request.urlopen(req, timeout=120) as resp:
                data = json.loads(resp.read())
            if isinstance(data, dict) and "error" in data:
                raise RuntimeError(f"ArcGIS error: {data['error']}")
            return data
        except Exception as exc:  # network, timeout, bad JSON, ArcGIS error
            last = exc
            if attempt < retries - 1:
                time.sleep(3 * (2 ** attempt))
    raise RuntimeError(f"{url}: failed after {retries} attempts: {last}")


def rows_of(layer: dict) -> tuple:
    """Every Colorado row, paged, checked against HUD's own count; and the layer's last data edit."""
    meta = get(layer["service"], {"f": "json"})
    edited = ((meta.get("editingInfo") or {}).get("dataLastEditDate"))
    want = int(get(layer["service"] + "/query", {"where": WHERE, "returnCountOnly": "true", "f": "json"})["count"])
    out, offset = [], 0
    fields = ",".join(["OBJECTID"] + layer["fields"] + PSH + PLACE)
    while True:
        data = get(layer["service"] + "/query", {"where": WHERE, "outFields": fields, "returnGeometry": "false",
                                                 "orderByFields": "OBJECTID", "resultOffset": offset,
                                                 "resultRecordCount": PAGE, "f": "json"})
        feats = [f["attributes"] for f in data.get("features") or []]
        out.extend(feats)
        offset += len(feats)
        if not feats or len(feats) < PAGE and not data.get("exceededTransferLimit"):
            break
    if len({r["OBJECTID"] for r in out}) != want:
        raise RuntimeError(f"{layer['service']}: got {len(out)} rows, HUD counts {want}")
    return out, edited


def num(v):
    """HUD writes missing values as negative codes (-1, -4, -5 and so on)."""
    if v is None or isinstance(v, str) and not v.strip():
        return None
    try:
        n = float(v)
    except (TypeError, ValueError):
        return None
    return None if n < 0 else (int(n) if n == int(n) else round(n, 2))


def coord(v, lo, hi):
    try:
        n = float(v)
    except (TypeError, ValueError):
        return None
    return round(n, 5) if lo <= n <= hi else None


def text(v, n=120):
    return " ".join(str(v or "").split())[:n]


def tract(r):
    s, c, t = text(r.get("STATE2KX")), text(r.get("CNTY2KX")), text(r.get("TRACT2KX"))
    return s + c + t if len(s) == 2 and len(c) == 3 and len(t) == 6 and s == "08" else None


def record(kind: str, r: dict) -> dict:
    lat, lon = coord(r.get("LAT"), 36.9, 41.1), coord(r.get("LON"), -109.1, -102.0)
    if kind == "multifamily":
        units = num(r.get("TOTAL_UNIT_COUNT"))
        assisted = num(r.get("TOTAL_ASSISTED_UNIT_COUNT"))
        group = text(r.get("CLIENT_GROUP_NAME"), 60)
        ident = "mf-" + text(r.get("PROPERTY_ID"), 20)
        tax_credit = text(r.get("TAXCREDIT1"), 1).upper() == "Y"
    else:
        units = num(r.get("TOTAL_DWELLING_UNITS")) or num(r.get("TOTAL_UNITS"))
        assisted = num(r.get("TOTAL_UNITS"))
        group = "Public housing"
        ident = "ph-" + text(r.get("DEVELOPMENT_CODE"), 20)
        tax_credit = False
    return {
        "id": ident,
        "program": kind,
        "name": text(r.get(LAYERS[kind]["name"])),
        "group": group,
        "address": text(r.get("STD_ADDR")),
        "city": text(r.get("STD_CITY"), 60),
        "zip": text(r.get("STD_ZIP5"), 5),
        "tract": tract(r),
        "lat": lat,
        "lon": lon,
        "units": units,
        "assisted_units": assisted,
        "tax_credit": tax_credit,
        "pct_occupied": num(r.get("PCT_OCCUPIED")),
        "pct_reported": num(r.get("PCT_REPORTED")),
        "number_reported": num(r.get("NUMBER_REPORTED")),
        "months_since_report": num(r.get("MONTHS_SINCE_REPORT")),
        "months_waiting": num(r.get("MONTHS_WAITING")),
        "months_from_movein": num(r.get("MONTHS_FROM_MOVEIN")),
    }


def main() -> int:
    props, edited = [], {}
    for kind, layer in LAYERS.items():
        rows, when = rows_of(layer)
        if len(rows) < MIN_ROWS[kind]:
            log(f"ERROR: {kind}: only {len(rows)} Colorado rows (expected at least {MIN_ROWS[kind]}); file left as it was")
            return 1
        edited[kind] = datetime.fromtimestamp(when / 1000, timezone.utc).strftime("%Y-%m-%d") if when else None
        props.extend(record(kind, r) for r in rows)
        log(f"{kind}: {len(rows)} Colorado properties")
    props.sort(key=lambda p: (p["program"], p["id"]))
    ids = [p["id"] for p in props]
    if len(set(ids)) != len(ids):
        log("ERROR: duplicate property ids; file left as it was")
        return 1
    doc = {
        "meta": {
            "source": "HUD Picture of Subsidized Households figures, as published on HUD's public map layers "
                      "Multifamily Properties - Assisted and Public Housing Developments",
            "url": "https://www.huduser.gov/portal/datasets/assthsg.html",
            "layers": {k: {"service": v["service"], "data_last_edited": edited[k]} for k, v in LAYERS.items()},
            "state": "Colorado",
            "state_fips": "08",
            "generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "feature_count": len(props),
            "fields": {
                "pct_occupied": "Share of available homes occupied when last reported (HUD)",
                "months_waiting": "Average months on the wait list for households admitted in the past year (HUD); "
                                  "HUD reports 0 for many properties",
                "months_from_movein": "Average months since current households moved in (HUD)",
                "pct_reported": "Share of the property's households HUD has a current record for",
                "months_since_report": "Average months since those records",
                "tract": "2020 census tract, from HUD's geocode",
                "tax_credit": "HUD marks the property as also financed with housing tax credits (multifamily only)",
            },
            "note": "HUD's missing-value codes are null. Manager names, phone numbers and email addresses on HUD's "
                    "layers are not kept. Rebuild via scripts/market/fetch_hud_assisted_occupancy.py.",
        },
        "properties": props,
    }
    OUT_FILE.write_text(json.dumps(doc, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    log(f"Wrote {len(props)} properties to {OUT_FILE}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
