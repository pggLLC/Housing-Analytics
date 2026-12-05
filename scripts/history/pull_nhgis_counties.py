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
citation; the raw data are NOT redistributed. County rows never leave the
runner: the JSON holds only COHO's regional sums of county counts (results),
with the citation. County-level figures wait for NHGIS permission.

Usage: IPUMS_API_KEY=... python3 scripts/history/pull_nhgis_counties.py [--list-only]
"""
import argparse, csv, io, json, os, re, sys, time, urllib.parse, urllib.request, zipfile
from datetime import datetime, timezone

IPUMS_HOST = "api.ipums.org"
API = f"https://{IPUMS_HOST}"
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "data", "history", "nhgis-co-regions.json")
PICKS = os.path.join(ROOT, "data", "history", "nhgis-co-counties-tables.json")
CITATION = ("Jonathan Schroeder, David Van Riper, Steven Manson, Grace Cooper, Zachary Krause, Tracy Kugler, "
            "Tsu Zhu, and Steven Ruggles. IPUMS National Historical Geographic Information System: Version 21.0 "
            "[dataset]. Minneapolis, MN: IPUMS. 2026. http://doi.org/10.18128/D050.V21.0")
# Chapter -> description words to match in NHGIS time series table names.
WANT = {
    "homes": [r"^housing units$", r"housing units by occupancy status"],
    "tenure": [r"occupied housing units by tenure$", r"housing units by tenure$"],
    "persons": [r"^total population$", r"^persons$"],
    # Medians cannot be summed into regions; value and rent tables here are the
    # count-by-bracket tables, which can.
    "value": [r"owner-occupied.*by value"],
    "rent": [r"renter-occupied.*by (gross|contract) rent"],
    "vacancy": [r"vacancy status", r"vacant housing units"],
}


def req(path, key, method="GET", body=None):
    data = json.dumps(body).encode() if body is not None else None
    url = path if urllib.parse.urlsplit(path).scheme else API + path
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
        desc = re.sub(r"\s*\[\d+\]$", "", (t.get("description") or "").strip()).lower()
        geogs = [g.get("name") if isinstance(g, dict) else g for g in t.get("geogLevels", [])]
        years = [str(y.get("name") if isinstance(y, dict) else y) for y in t.get("years", [])]
        if "county" not in geogs or not any(y.startswith(("1940", "1950", "1960", "1970", "1980")) for y in years):
            continue
        for ch, pats in WANT.items():
            if any(re.search(p, desc) for p in pats):
                chosen.setdefault(ch, []).append({"name": t["name"], "description": t.get("description"), "years": years})
    return chosen


# A count column is a five-character table code plus a period: a census year
# (AV0AA1970) or an ACS period code (AV0AA175 = 2013-2017). Margin-of-error
# columns end in M and are left out. Medians cannot be summed across counties,
# so no median tables are requested.
COUNT_COL = re.compile(r"^[A-Z0-9]{5}(\d{4}|\d{3})$|^[A-Z0-9]{3}\d{3}$")
# Source (dataset) tables are coded three characters + a three-digit cell
# (e.g. BXR001) and carry NHGIS codes STATEA "080" / COUNTYA "0010" instead of
# FIPS; time series tables carry STATEFP "08" / COUNTYFP "001".


def is_colorado(r):
    return r.get("STATEFP") == "08" or r.get("STATEA") in ("08", "080")


def county_fips(r):
    if r.get("COUNTYFP"):
        return r["COUNTYFP"]
    a = r.get("COUNTYA") or ""
    return a[:3] if len(a) == 4 else a

# When each of today's 64 counties was formed (source: List of counties in Colorado,
# https://en.wikipedia.org/wiki/List_of_counties_in_Colorado ; read 5 Dec 2026),
# and the one former county that existed on a census day. A county is absent
# from a census only if it had not been formed, or had been dissolved, by that
# census day; any other blank is missing (null).
COUNTY_FORMED = {
    "001": "1902-11-15", "003": "1913-03-08", "005": "1861-11-01", "007": "1885-04-14",
    "009": "1889-04-16", "011": "1870-02-11", "013": "1861-11-01", "014": "2001-11-15",
    "015": "1879-02-10", "017": "1889-03-25", "019": "1861-11-01", "021": "1861-11-01",
    "023": "1861-11-01", "025": "1911-05-29", "027": "1877-03-09", "029": "1883-02-11",
    "031": "1902-11-15", "033": "1881-02-19", "035": "1861-11-01", "037": "1883-02-11",
    "039": "1874-02-02", "041": "1861-11-01", "043": "1861-11-01", "045": "1883-02-10",
    "047": "1861-11-01", "049": "1874-02-02", "051": "1877-03-09", "053": "1874-02-10",
    "055": "1861-11-01", "057": "1909-05-05", "059": "1861-11-01", "061": "1889-04-11",
    "063": "1889-04-11", "065": "1861-11-01", "067": "1874-02-10", "069": "1861-11-01",
    "071": "1866-02-09", "073": "1889-04-11", "075": "1887-02-25", "077": "1883-02-14",
    "079": "1893-03-27", "081": "1911-02-27", "083": "1889-04-16", "085": "1883-02-11",
    "087": "1889-02-19", "089": "1889-03-25", "091": "1877-01-18", "093": "1861-11-01",
    "095": "1889-03-27", "097": "1881-02-23", "099": "1889-04-11", "101": "1861-11-01",
    "103": "1889-03-25", "105": "1874-02-10", "107": "1877-01-29", "109": "1866-12-29",
    "111": "1876-05-01", "113": "1883-03-02", "115": "1889-04-09", "117": "1861-11-01",
    "119": "1899-03-23", "121": "1887-02-09", "123": "1861-11-01", "125": "1889-03-15"
}
FORMER_COUNTIES = {"Greenwood County": ("1870-02-11", "1874-02-06")}
# Census days: 1870-1900 June 1, 1910 April 15, 1920 January 1, 1930 on April 1.
CENSUS_DAY = {1870: "06-01", 1880: "06-01", 1890: "06-02", 1900: "06-01", 1910: "04-15", 1920: "01-01"}


def census_date(year):
    return f"{year}-{CENSUS_DAY.get(year, '04-01')}"


def existed(fips, name, period, row_year):
    """True/False when the county's lifetime decides it, None when unknown."""
    yr = row_year if period == "all" else period
    if not (yr and str(yr)[:4].isdigit() and len(str(yr)) == 4):
        return True  # three-digit ACS periods are all 2006 or later
    day = census_date(int(str(yr)[:4]))
    if fips in COUNTY_FORMED:
        return COUNTY_FORMED[fips] <= day
    for n, (start, end) in FORMER_COUNTIES.items():
        if n.lower() in (name or "").lower():
            return start <= day <= end
    return None


def region_map():
    with open(os.path.join(ROOT, "data", "derived", "funding-vs-need.json")) as f:
        return {c["fips"][2:]: c["region"] for c in json.load(f)["counties"]}


def regional_sums(rows, regions):
    """Sum county counts by region. A total with any county value missing is
    null, with the counties that lacked it, never a partial sum or a zero.
    Broomfield before 2001 (not yet formed) is absent, not missing."""
    co = [r for r in rows if is_colorado(r)]
    cols = [c for c in (co[0].keys() if co else []) if COUNT_COL.match(c)]
    sums, missing, absent, unmatched, rows_in = {}, {}, {}, set(), {}
    periods = {}
    for c in cols:
        periods.setdefault(c[5:] if len(c) > 6 else "all", []).append(c)
    for r in co:
        name = r.get("COUNTY") or county_fips(r) or "?"
        reg = regions.get(county_fips(r))
        former = reg is None
        if former:
            # Not one of today's 64 counties: a former county (Greenwood,
            # 1870-1874) in NHGIS's year-by-year county tables. Its counts go
            # to their own bucket and still count toward the state total.
            unmatched.add(name)
            reg = "Former county (no longer exists)"
        # Only documented nonexistence counts as absent: a census before the
        # county was formed or after it was dissolved (COUNTY_FORMED,
        # FORMER_COUNTIES). Any other blank cell is missing (null).
        gone = {p for p in periods if existed(county_fips(r), name, p, r.get("YEAR")) is False}
        for p in gone:
            absent.setdefault(p, []).append(name)
        rows_in.setdefault(reg, []).append(gone)
        for c in cols:
            sums.setdefault(reg, {}).setdefault(c, 0.0)
            if (c[5:] if len(c) > 6 else "all") in gone:
                continue
            try:
                v = float(r[c])
            except (TypeError, ValueError):
                missing.setdefault(reg, {}).setdefault(c, []).append(name)
                continue
            if sums[reg][c] is not None:
                sums[reg][c] += v
    for reg, cs in missing.items():
        for c in cs:
            sums[reg][c] = None
    # A region (or a year) with no county in existence has no total, not a
    # total of zero (e.g. 1790-1850, before Colorado Territory).
    none_existed = set()
    for reg, gones in rows_in.items():
        for p, pcs in periods.items():
            if all(p in g for g in gones):
                for c in pcs:
                    none_existed.add((reg, c))
    state = {}
    for c in cols:
        parts = [v.get(c) for k, v in sums.items() if (k, c) not in none_existed]
        state[c] = None if (not parts or any(p is None for p in parts)) else sum(parts)
    for reg, c in none_existed:
        sums[reg][c] = None
    sums["Colorado"] = state
    return {"counties_read": len(co), "unmatched_counties": sorted(unmatched),
            "absent_by_period": absent, "missing": missing, "sums": sums}


HOUSING_WORDS = re.compile(r"housing|dwelling|rent|value|tenure|occupan|vacan|plumb|room|structure|units|mortgage|household", re.I)


def paged(path, key):
    out, page = [], 1
    while True:
        j = json.loads(req(f"{path}?collection=nhgis&version=2&pageNumber={page}&pageSize=2500", key))
        out += j.get("data", [])
        if not j.get("links", {}).get("nextPage"):
            return out
        page += 1


def catalog(key):
    """Print NHGIS source datasets 1940-1990 with county data, and their housing
    tables (names and descriptions only: metadata, not data)."""
    found = []
    for d in paged("/metadata/datasets", key):
        name = d.get("name", "")
        if not re.match(r"^19[4-9]0_", name):
            continue
        det = json.loads(req(f"/metadata/datasets/{name}?collection=nhgis&version=2", key))
        geogs = [g.get("name") for g in det.get("geogLevels", [])]
        if "county" not in geogs:
            continue
        for t in det.get("dataTables", []):
            desc = t.get("description") or ""
            if HOUSING_WORDS.search(desc):
                found.append({"dataset": name, "table": t.get("name"), "code": t.get("nhgisCode"),
                              "description": desc, "universe": t.get("universe")})
                print(f"{name}:{t.get('name')} | {t.get('nhgisCode')} | {desc} | {t.get('universe')}")
    return found


def explicit(spec, key):
    """--tables 'A43,B37,1950_cHsgA:NT5' -> time series names and dataset tables.
    Medians, averages, rates and other non-counts are refused: they cannot be
    summed into regions."""
    ts, ds = [], {}
    for item in [x.strip() for x in spec.split(",") if x.strip()]:
        if ":" in item:
            dset, tab = item.split(":", 1)
            ds.setdefault(dset, []).append(tab)
        else:
            ts.append(item)
    NON_ADDITIVE = re.compile(r"median|average|\bmean\b|per capita|\brates?\b|percent", re.I)
    if ts:
        known = {t["name"]: t.get("description") or "" for t in list_tables(key)}
        for n in ts:
            if n not in known:
                sys.exit(f"{n} is not an NHGIS time series table")
            if NON_ADDITIVE.search(known[n]):
                sys.exit(f"{n} is not a count ({known[n]}); it cannot be summed into regions")
    for dset, tabs in ds.items():
        det = json.loads(req(f"/metadata/datasets/{dset}?collection=nhgis&version=2", key))
        descs = {t.get("name"): t.get("description") or "" for t in det.get("dataTables", [])}
        for t in tabs:
            if t not in descs:
                sys.exit(f"{dset}:{t} is not an NHGIS table")
            if NON_ADDITIVE.search(descs[t]):
                sys.exit(f"{dset}:{t} is not a count ({descs[t]}); it cannot be summed into regions")
    return ts, ds


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--list-only", action="store_true")
    ap.add_argument("--catalog", action="store_true")
    ap.add_argument("--tables", default="")
    a = ap.parse_args()
    key = os.environ.get("IPUMS_API_KEY")
    if not key:
        sys.exit("IPUMS_API_KEY is not set")
    if a.catalog:
        found = catalog(key)
        print(len(found), "housing tables with county data, 1940-1990")
        return
    if a.tables:
        ts, ds = explicit(a.tables, key)
        chosen = {"explicit": [{"name": n} for n in ts] + [{"name": f"{k}:{t}"} for k, v in ds.items() for t in v]}
        body = {"dataFormat": "csv_header", "description": "COHO Colorado then and now: county history"}
        if ts:
            body["timeSeriesTables"] = {n: {"geogLevels": ["county"]} for n in ts}
            body["timeSeriesTableLayout"] = "time_by_column_layout"
        if ds:
            body["datasets"] = {k: {"dataTables": v, "geogLevels": ["county"]} for k, v in ds.items()}
        run_extract(key, body, chosen)
        return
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
    run_extract(key, body, chosen)


def run_extract(key, body, chosen):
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
    regions = region_map()
    out = {"meta": {"title": "Colorado regions, from NHGIS county tables", "citation": CITATION,
                    "license": ("NHGIS terms: results may be published with the citation; the data are not "
                                "redistributed without permission. This file holds only COHO's regional sums "
                                "of county counts. County rows never leave the runner."),
                    "terms_url": "https://www.nhgis.org/ipums-nhgis-terms-use", "extract": num,
                    "regions_from": "data/derived/funding-vs-need.json (counties[].region)",
                    "generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "tables": chosen},
           "tables": {}}
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        for n in z.namelist():
            if n.endswith(".csv"):
                with z.open(n) as fh:
                    rows = list(csv.DictReader(io.TextIOWrapper(fh, encoding="latin-1")))
                out["tables"][os.path.basename(n)] = regional_sums(rows, regions)
    with open(OUT, "w") as f:
        json.dump(out, f, indent=1)
        f.write("\n")
    print("wrote", OUT, "with regional sums for", len(out["tables"]), "tables")

if __name__ == "__main__":
    main()
