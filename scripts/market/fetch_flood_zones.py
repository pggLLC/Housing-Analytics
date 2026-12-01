#!/usr/bin/env python3
"""
scripts/market/fetch_flood_zones.py

Fetch FEMA National Flood Hazard Layer (NFHL) high-risk flood zones for Colorado:
the Special Flood Hazard Area (the 1% annual chance floodplain, zones A, AE, AH,
AO, AR, A99, V, VE).

These polygons feed the Market analysis environmental screen (is the site inside
a high-risk flood zone?) and the Data map's flood layer.

Output:
    data/market/flood_zones_co.geojson

Usage:
    python3 scripts/market/fetch_flood_zones.py            # fetch, check, write
    python3 scripts/market/fetch_flood_zones.py --workers 6

The state is split into half-degree tiles. For every tile the script asks FEMA
how many high-risk polygons it holds, pages through them, and checks it got that
many; a tile that keeps failing is split in four and tried again. If any tile is
still incomplete the script writes nothing and exits 1, so a partial fetch can
never replace the committed file or claim full coverage (2026-12-01: an earlier
run silently lost failed tiles, leaving Mesa County and the Durango area nearly
empty while the file said coverage_pct 100).

The market-data workflow simplifies the written file afterwards
(scripts/simplify-geojson.mjs --keep 5). To rebuild by hand, run the same
command after this script.

All sources are free and publicly accessible without authentication.
"""

import argparse
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
OUT_FILE = ROOT / "data" / "market" / "flood_zones_co.geojson"

STATE_FIPS = "08"
CO_BBOX = (-109.06, 36.99, -102.04, 41.00)
TILE_DEG = 0.5
MAX_SPLIT_DEPTH = 2
PAGE = 1000

# FEMA NFHL ArcGIS REST service (public): Flood Hazard Zones layer.
FEMA_NFHL_URL = "https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/28"
WHERE = "SFHA_TF='T'"


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def log(msg: str, level: str = "INFO") -> None:
    ts = datetime.now(timezone.utc).strftime("%H:%M:%S")
    print(f"[{ts}] [{level}] {msg}", flush=True, file=sys.stderr if level in ("WARN", "ERROR") else sys.stdout)


def fetch_json(params: dict, retries: int = 5, timeout: int = 120) -> dict:
    """One NFHL query, retried with backoff. An ArcGIS error body counts as a failure."""
    url = f"{FEMA_NFHL_URL}/query?{urllib.parse.urlencode(params)}"
    last = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "HousingAnalytics/1.0"})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                data = json.loads(resp.read())
            if isinstance(data, dict) and "error" in data:
                err = data["error"]
                raise RuntimeError(f"ArcGIS error {err.get('code')}: {err.get('message')}")
            return data
        except Exception as exc:  # network, timeout, bad JSON, ArcGIS error
            last = exc
            if attempt < retries - 1:
                time.sleep(3 * (2 ** attempt))
    raise RuntimeError(f"failed after {retries} attempts: {last}")


def _envelope(box) -> dict:
    return {
        "where": WHERE,
        "geometry": ",".join(f"{v:.4f}" for v in box),
        "geometryType": "esriGeometryEnvelope",
        "inSR": "4326",
        "spatialRel": "esriSpatialRelIntersects",
    }


def count_in(box) -> int:
    return int(fetch_json({**_envelope(box), "returnCountOnly": "true", "f": "json"})["count"])


def features_in(box) -> list:
    """Every high-risk polygon that touches the box, paged in OBJECTID order."""
    out, offset = [], 0
    while True:
        data = fetch_json({
            **_envelope(box),
            "outFields": "OBJECTID,FLD_ZONE,SFHA_TF",
            "returnGeometry": "true",
            "outSR": "4326",
            "geometryPrecision": "5",
            "orderByFields": "OBJECTID",
            "resultOffset": str(offset),
            "resultRecordCount": str(PAGE),
            "f": "geojson",
        })
        feats = data.get("features") or []
        out.extend(feats)
        offset += len(feats)
        more = data.get("exceededTransferLimit") or (data.get("properties") or {}).get("exceededTransferLimit")
        # Stop on an empty page, or a short one the server does not flag as cut off; the count check in
        # fetch_tile catches a server that stops early.
        if not feats or (len(feats) < PAGE and not more) or offset > 200 * PAGE:
            break
    return out


def tiles(box=CO_BBOX, step=TILE_DEG) -> list:
    w0, s0, e0, n0 = box
    out, lon = [], w0
    while lon < e0 - 1e-9:
        lat = s0
        while lat < n0 - 1e-9:
            out.append((round(lon, 4), round(lat, 4), round(min(lon + step, e0), 4), round(min(lat + step, n0), 4)))
            lat += step
        lon += step
    return out


def split(box) -> list:
    w, s, e, n = box
    mx, my = (w + e) / 2, (s + n) / 2
    return [(w, s, mx, my), (mx, s, e, my), (w, my, mx, n), (mx, my, e, n)]


def fetch_tile(box, depth: int = 0) -> tuple:
    """(features, failed boxes, [([w, s, e, n, FEMA's count], [OBJECTIDs])] for each complete box).

    A tile is complete when it returns as many polygons as FEMA counts for it."""
    try:
        want = count_in(box)
        got = features_in(box) if want else []
        ids = {(f.get("properties") or {}).get("OBJECTID") for f in got}
        if len(ids) >= want:
            return got, [], [([*box, want], sorted(i for i in ids if i is not None))]
        problem = f"got {len(ids)} of {want} polygons"
    except Exception as exc:
        problem = str(exc)
    if depth < MAX_SPLIT_DEPTH:
        log(f"  tile {box}: {problem}; splitting in four", level="WARN")
        feats, failed, counted = [], [], []
        for sub in split(box):
            f, bad, cnt = fetch_tile(sub, depth + 1)
            feats.extend(f)
            failed.extend(bad)
            counted.extend(cnt)
        return feats, failed, counted
    log(f"  tile {box}: {problem}; giving up", level="ERROR")
    return [], [box], []


def classify_risk(zone: str) -> str:
    """Every polygon fetched is in the SFHA, so all are high risk; kept for the screen's field."""
    return "high"


def build(workers: int) -> tuple:
    all_tiles = tiles()
    log(f"Fetching FEMA NFHL high-risk flood zones for Colorado: {len(all_tiles)} tiles, {workers} at a time")
    with ThreadPoolExecutor(max_workers=workers) as pool:
        results = list(pool.map(fetch_tile, all_tiles))
    by_id, failed = {}, []
    counted = []
    for feats, bad, cnt in results:
        failed.extend(bad)
        counted.extend(cnt)
        for f in feats:
            props = f.get("properties") or {}
            oid = props.get("OBJECTID")
            geom = f.get("geometry") or {}
            # FEMA returns a few polygons with no rings at all; they carry no area to screen against.
            if oid is None or oid in by_id or not geom.get("coordinates"):
                continue
            zone = str(props.get("FLD_ZONE") or "").strip().upper()
            # The same three fields the committed file and the simplify step keep.
            by_id[oid] = {"type": "Feature", "geometry": f["geometry"],
                          "properties": {"FLD_ZONE": zone, "risk_category": classify_risk(zone), "sfha": True}}
    oids = sorted(by_id)
    features = [by_id[k] for k in oids]
    return features, failed, len(all_tiles), counted, oids


def area(box) -> float:
    return (box[2] - box[0]) * (box[3] - box[1])


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--workers", type=int, default=6)
    args = ap.parse_args()

    generated = utc_now()
    features, failed, n_tiles, counted, oids = build(args.workers)
    covered = 100.0 * (1 - sum(area(b) for b in failed) / area(CO_BBOX))
    if failed or not features:
        log(f"Incomplete: {len(failed)} tile(s) failed ({covered:.1f}% of the state fetched). "
            f"{OUT_FILE.name} is left as it was.", level="ERROR")
        for b in failed:
            log(f"  missing {b}", level="ERROR")
        return 1

    zones = {}
    for f in features:
        z = f["properties"]["FLD_ZONE"]
        zones[z] = zones.get(z, 0) + 1
    doc = {
        "type": "FeatureCollection",
        "meta": {
            "source": "FEMA National Flood Hazard Layer (NFHL), Flood Hazard Zones (MapServer/28)",
            "url": "https://msc.fema.gov/portal/home",
            "service": FEMA_NFHL_URL,
            "state": "Colorado",
            "state_fips": STATE_FIPS,
            "vintage": "Current effective",
            "generated": generated,
            "filter": WHERE + " (Special Flood Hazard Area: the 1% annual chance floodplain)",
            "feature_count": len(features),
            "high_risk_features": len(features),
            "zones": dict(sorted(zones.items())),
            "tiles": n_tiles,
            # FEMA's own count of high-risk polygons touching each fetched box, so a later check can find a
            # box the file has lost (test/flood-zones-coverage.test.js).
            "tile_counts": [[round(v, 4) for v in c[:4]] + [c[4]] for c, _ in counted],
            # FEMA's OBJECTID of each feature, in feature order (the simplify step keeps the order), and the
            # OBJECTIDs each box returned: a polygon lost from the file is missing by name, not just by count.
            "objectids": oids,
            "tile_objectids": [ids for _, ids in counted],
            "tile_deg": TILE_DEG,
            "coverage_pct": round(covered, 1),
            "coverage_rule": "Share of the Colorado bounding box whose tiles returned every polygon FEMA counts there. "
                             "The script writes nothing unless this is 100.",
            "risk_categories": {"high": "Zones A, AE, AH, AO, AR, A99, V, VE (SFHA)"},
            "note": "High-risk zones only. Simplified for the browser by scripts/simplify-geojson.mjs --keep 5. "
                    "Rebuild via scripts/market/fetch_flood_zones.py.",
        },
        "features": features,
    }
    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    OUT_FILE.write_text(json.dumps(doc, separators=(",", ":")) + "\n", encoding="utf-8")
    log(f"Wrote {len(features)} high-risk flood polygons ({n_tiles} tiles, 100% coverage) to {OUT_FILE}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
