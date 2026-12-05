#!/usr/bin/env python3
"""One-time pull of IPUMS NHGIS county time series for Colorado (1940-1990 and on).

Reads the key from the IPUMS_API_KEY environment variable (a GitHub secret);
never prints it. Steps:
  1. list NHGIS time series tables from the metadata API and keep those whose
     description matches the history chapters and that offer county data;
  2. submit one extract (county level, CSV with header, time by column);
  3. poll until complete, download, keep only Colorado rows (STATEFP 08);
  4. write data/history/nhgis-co-counties.json with the NHGIS citation.

License (NHGIS terms, read 5 Dec 2026): results may be published with the
citation; the raw data are NOT redistributed. The JSON keeps only the Colorado
county values the page charts, with the citation, and no page offers it as a
download until NHGIS grants permission.

Usage: IPUMS_API_KEY=... python3 scripts/history/pull_nhgis_counties.py [--list-only]
"""
import argparse, csv, io, json, os, re, sys, time, urllib.request, zipfile
from datetime import datetime, timezone

API = "https://api.ipums.org"
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "data", "history", "nhgis-co-counties.json")
PICKS = os.path.join(ROOT, "data", "history", "nhgis-co-counties-tables.json")
CITATION = ("Jonathan Schroeder, David Van Riper, Steven Manson, Grace Cooper, Zachary Krause, Tracy Kugler, "
            "Tsu Zhu, and Steven Ruggles. IPUMS National Historical Geographic Information System: Version 21.0 "
            "[dataset]. Minneapolis, MN: IPUMS. 2026. http://doi.org/10.18128/D050.V21.0")
# Chapter -> description words to match in NHGIS time series table names.
WANT = {
    "homes": [r"^housing units$", r"housing units by occupancy status"],
    "tenure": [r"occupied housing units by tenure$", r"housing units by tenure$"],
    "persons": [r"^total population$", r"^persons$"],
    "value": [r"median value", r"owner-occupied.*value"],
    "rent": [r"median (gross|contract) rent", r"renter-occupied.*rent"],
    "vacancy": [r"vacancy status", r"vacant housing units"],
}


def req(path, key, method="GET", body=None):
    data = json.dumps(body).encode() if body is not None else None
    url = path if path.startswith("https://") else API + path
    r = urllib.request.Request(url, data=data, method=method,
                               headers={"Authorization": key, "Content-Type": "application/json"})
    with urllib.request.urlopen(r, timeout=120) as resp:
        return resp.read()


def list_tables(key):
    out, page = [], 1
    while True:
        j = json.loads(req(f"/metadata/time_series_tables?collection=nhgis&version=2&pageNumber={page}&pageSize=2500", key))
        out += j.get("data", [])
        if not j.get("links", {}).get("nextPage"):
            return out
        page += 1


def pick(tables):
    chosen = {}
    for t in tables:
        desc = (t.get("description") or "").strip().lower()
        geogs = [g.get("name") if isinstance(g, dict) else g for g in t.get("geogLevels", [])]
        years = [str(y.get("name") if isinstance(y, dict) else y) for y in t.get("years", [])]
        if "county" not in geogs or not any(y.startswith(("1940", "1950", "1960", "1970", "1980")) for y in years):
            continue
        for ch, pats in WANT.items():
            if any(re.search(p, desc) for p in pats):
                chosen.setdefault(ch, []).append({"name": t["name"], "description": t.get("description"), "years": years})
    return chosen


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--list-only", action="store_true")
    a = ap.parse_args()
    key = os.environ.get("IPUMS_API_KEY")
    if not key:
        sys.exit("IPUMS_API_KEY is not set")
    chosen = pick(list_tables(key))
    os.makedirs(os.path.dirname(PICKS), exist_ok=True)
    with open(PICKS, "w") as f:
        json.dump({"read": datetime.now(timezone.utc).strftime("%Y-%m-%d"), "chosen": chosen}, f, indent=1)
    for ch, ts in chosen.items():
        for t in ts:
            print(f"{ch}: {t['name']} | {t['description']} | {', '.join(t['years'])}")
    if a.list_only or not chosen:
        return
    names = sorted({t["name"] for v in chosen.values() for t in v})
    body = {"timeSeriesTables": {n: {"geogLevels": ["county"]} for n in names},
            "timeSeriesTableLayout": "time_by_column_layout", "dataFormat": "csv_header",
            "description": "COHO Colorado then and now: county history"}
    ext = json.loads(req("/extracts/?collection=nhgis&version=2", key, "POST", body))
    num = ext["number"]
    print("extract", num, "submitted")
    for _ in range(120):
        st = json.loads(req(f"/extracts/{num}?collection=nhgis&version=2", key))
        print("status", st.get("status"))
        if st.get("status") == "completed":
            break
        if st.get("status") in ("failed", "canceled"):
            sys.exit("extract " + st["status"])
        time.sleep(30)
    else:
        sys.exit("extract did not finish in an hour")
    blob = req(st["downloadLinks"]["tableData"]["url"], key)
    out = {"meta": {"title": "Colorado counties, NHGIS time series", "citation": CITATION,
                    "license": "NHGIS terms: publish results with citation; no redistribution of the data without permission. Not offered as a download.",
                    "terms_url": "https://nhgis.org/ipums-nhgis-terms-use", "extract": num,
                    "generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "tables": chosen}, "tables": {}}
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        for n in z.namelist():
            if not n.endswith(".csv"):
                continue
            rows = list(csv.DictReader(io.TextIOWrapper(z.open(n), encoding="latin-1")))
            co = [r for r in rows if r.get("STATEFP") == "08" or r.get("STATE") == "Colorado"]
            out["tables"][os.path.basename(n)] = co
    with open(OUT, "w") as f:
        json.dump(out, f, indent=1)
        f.write("\n")
    print("wrote", OUT, sum(len(v) for v in out["tables"].values()), "Colorado rows")


if __name__ == "__main__":
    main()
