#!/usr/bin/env python3
"""HUD Picture of Subsidized Households, Colorado counties, 2009-2025.

Reads the yearly county workbooks HUD publishes (psh-county-YYYY.xlsx, saved by
hand because huduser.gov blocks scripted downloads) and writes
data/history/hud-subsidized-co.json: units under each HUD rental program by
county, COHO region and state. All of these homes are RENTER homes. Housing
Choice Voucher counts are vouchers, not buildings.

Rules:
- one row per county and program: the program-level row (sub_program A, NA or
  N/A); the 2025 file adds sub-program breakdowns, which are skipped;
- negative or blank total_units are HUD suppression codes: kept as null;
- the 2009-2013 files list LIHTC beside the HUD programs; it is not a HUD
  program, is not in HUD's summary row and is left out here (COHO counts tax
  credit homes from CHFA's list instead).

Usage: python3 scripts/history/build_hud_subsidized.py --src DIR
"""
import argparse, json, os, re
from datetime import datetime, timezone
import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "data", "history", "hud-subsidized-co.json")
SOURCE_PAGE = "https://www.huduser.gov/portal/datasets/assthsg.html"
SUMMARY = "Summary of All HUD Programs"
PROGRAM_ROW = {"A", "NA", "N/A", None, ""}


def region_map():
    with open(os.path.join(ROOT, "data", "derived", "funding-vs-need.json")) as f:
        return {c["fips"]: (c["name"], c["region"]) for c in json.load(f)["counties"]}


LEGACY_FULL_LISTING = range(2009, 2014)


def num(v, year):
    # In the 2009-2013 files HUD lists every program for every county, and a
    # blank count means the program has no units there: zero. A blank in any
    # later file is unavailable: null. Negative = a suppression code: null.
    if v is None or v == "":
        return 0 if year in LEGACY_FULL_LISTING else None
    return v if isinstance(v, (int, float)) and v >= 0 else None


def read_year(path, year):
    wb = openpyxl.load_workbook(path, read_only=True)
    try:
        it = wb.worksheets[0].iter_rows(values_only=True)
        head = [str(h).strip().lower() if h is not None else "" for h in next(it)]
        ix = {k: head.index(k) for k in ("states", "entities", "program_label", "sub_program", "total_units", "people_total")
              if k in head}
        rows = {}
        for r in it:
            if not str(r[ix["states"]] or "").upper().startswith("CO "):
                continue
            if r[ix["sub_program"]] not in PROGRAM_ROW:
                continue
            m = re.search(r"(08\d{3}|08XXX)\s*$", str(r[ix["entities"]] or ""))
            label = str(r[ix["program_label"]] or "").strip()
            if not m or not label or label == "LIHTC":
                continue
            # 08999 (2009-2013) and 08XXX (later) are HUD's "no county code" rows.
            fips = "unknown" if m.group(1) in ("08999", "08XXX") else m.group(1)
            rows.setdefault(fips, {})[label] = num(r[ix["total_units"]], year)
        return rows
    finally:
        wb.close()


def add(a, b):
    return None if a is None or b is None else a + b


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True)
    a = ap.parse_args()
    regions = region_map()
    years, files = {}, {}
    for fn in sorted(os.listdir(a.src)):
        m = re.fullmatch(r"psh-county-(\d{4})\.xlsx", fn)
        if not m:
            continue
        y = m.group(1)
        files[y] = fn
        rows = read_year(os.path.join(a.src, fn), int(y))
        counties, reg, state = {}, {}, {}
        for fips, progs in sorted(rows.items()):
            name, region = regions.get(fips, ("County not known (HUD)", "County not known") if fips == "unknown"
                                        else (None, "Not matched to a region"))
            counties[fips] = {"name": name, "region": region, "units": progs}
            for lab, v in progs.items():
                reg.setdefault(region, {})
                reg[region][lab] = add(reg[region].get(lab, 0), v)
                state[lab] = add(state.get(lab, 0), v)
        missing = sorted(set(regions) - set(rows))
        # Every statewide file carries all 64 counties (AGENTS.md). A county
        # HUD's file leaves out gets a record with reported: false and no
        # units, which is not the same as a measured zero.
        for fips in missing:
            name, region = regions[fips]
            counties[fips] = {"name": name, "region": region, "reported": False, "units": {}}
        for fips, c in counties.items():
            c.setdefault("reported", True)
        counties = dict(sorted(counties.items()))
        assert not any(c["region"] == "Not matched to a region" for c in counties.values()), y
        years[y] = {"colorado": state, "regions": reg, "counties": counties, "counties_not_listed": missing}
    out = {
        "meta": {
            "title": "Homes with HUD rental help in Colorado, by county, 2009-2025",
            "source": "U.S. Department of Housing and Urban Development, Picture of Subsidized Households (county files)",
            "source_url": SOURCE_PAGE,
            "files": files,
            "tenure": "renter",
            "measure": "total_units: homes (or vouchers, for Housing Choice Vouchers) under each HUD program at year end",
            "summary_row": SUMMARY,
            "notes": [
                "Vouchers are counted where the household lives; vouchers and homes are both in HUD's summary row.",
                "Null means HUD suppressed or did not report the count. A region or state total with a null part is null.",
                "LIHTC rows in the 2009-2013 files are left out: not a HUD program and not in HUD's summary row.",
                "Program names change over the years (e.g. Section 8 NC/SR becomes Project Based Section 8 in 2014).",
                "Every year lists all 64 counties. A county HUD's file leaves out has reported: false and no units (not a zero); it is also named in counties_not_listed and adds nothing to region and state totals. A blank count in the 2009-2013 files is zero.",
                "HUD's 'no county code' rows are kept as 'County not known' so the state total matches HUD's.",
            ],
            "series_break": {"between": ["2013", "2014"],
                             "why": "HUD regrouped its programs with the 2014 file (Section 8 NC/SR, Section 236 and Multi-Family Other became Project Based Section 8, 202/PRAC, 811/PRAC, S236/BMIR and RentSup/RAP). Colorado's summary falls from 63,325 to 60,751 across the break; COHO has not traced how much is regrouping and how much is real."},
            "regions_from": "data/derived/funding-vs-need.json (counties[].region)",
            "generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "builder": "scripts/history/build_hud_subsidized.py",
        },
        "years": years,
    }
    with open(OUT, "w") as f:
        json.dump(out, f, indent=1)
        f.write("\n")
    for y, d in years.items():
        print(y, "Colorado summary:", d["colorado"].get(SUMMARY), "counties:", len(d["counties"]))


if __name__ == "__main__":
    main()
