#!/usr/bin/env python3
"""HUD CPD formula allocations for Colorado grantees -> data/policy/hud_cpd_allocations_co.json

HUD's Office of Community Planning and Development posts each fiscal year's formula
allocations for every grantee as one workbook:
    https://www.hud.gov/sites/dfiles/CPD/documents/FY{year}-Formula-Allocations-All-Grantees.xlsx
(listed on https://www.hud.gov/hud-partners/community-budget-26 for FY2026). Only FY2022
onward is posted under this name; earlier years return 404 (checked 5 Dec 2026).

This keeps the Colorado rows (STA == 'CO'): the State of Colorado, entitlement cities and
counties, and HOME consortia, with each program's dollars as HUD prints them:
    CDBG   Community Development Block Grant
    RHP    Recovery Housing Program
    HOME   HOME Investment Partnerships
    ESG    Emergency Solutions Grants
    HOPWA  Housing Opportunities for Persons With AIDS
    HTF    Housing Trust Fund (State of Colorado only)
A program a grantee does not receive is 0 in HUD's file and stays 0 here. Columns are read
by header name, because the column set differs by year (FY2026 adds TYPE).

    python3 scripts/fetch_hud_cpd_allocations.py            # every posted year from 2022
    python3 scripts/fetch_hud_cpd_allocations.py --first 2022

Writes only when a year's rows change, so a scheduled run with nothing new leaves the file alone.
"""
from __future__ import annotations

import argparse
import datetime as dt
import io
import json
import sys
import urllib.error
import urllib.request
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "policy" / "hud_cpd_allocations_co.json"
URL = "https://www.hud.gov/sites/dfiles/CPD/documents/FY{year}-Formula-Allocations-All-Grantees.xlsx"
PAGE = "https://www.hud.gov/hud-partners/community-budget-26"
UA = "Housing-Analytics data refresh (cohoanalytics.com)"
PROGRAMS = ["CDBG", "RHP", "HOME", "ESG", "HOPWA", "HTF"]


def get(url: str) -> bytes | None:
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=120) as r:
            return r.read()
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise


def dollars(v) -> float:
    if v in (None, ""):
        return 0
    n = float(v)
    return int(n) if n == int(n) else round(n, 2)


def read(data: bytes, year: int) -> list[dict]:
    ws = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True).worksheets[0]
    head, out = None, []
    for row in ws.iter_rows(values_only=True):
        cells = [str(c).strip() if c is not None else "" for c in row]
        if head is None:
            if "NAME" in cells and "STA" in cells:
                head = {h: i for i, h in enumerate(cells) if h}
                missing = [p for p in PROGRAMS + ["KEY"] if p not in head]
                if missing:
                    raise SystemExit(f"FY{year}: header lacks {missing}")
            continue
        if cells[head["STA"]] != "CO":
            continue
        rec = {"name": cells[head["NAME"]]}
        if "TYPE" in head:
            rec["type"] = cells[head["TYPE"]] or None
        for p in PROGRAMS:
            rec[p.lower()] = dollars(row[head[p]])
        rec["key"] = cells[head["KEY"]]
        ck = head.get("CNSRTKEY", head.get("CNSRT"))
        rec["consortium_key"] = (cells[ck] if ck is not None else "") or None
        out.append(rec)
    if head is None:
        raise SystemExit(f"FY{year}: no NAME/STA header row")
    if not any(r["name"] == "State of Colorado" for r in out):
        raise SystemExit(f"FY{year}: no State of Colorado row; the layout may have changed")
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--first", type=int, default=2022)
    a = ap.parse_args()
    old = json.loads(OUT.read_text()) if OUT.exists() else {"years": {}}
    years, files = {}, {}
    y = a.first
    while True:
        data = get(URL.format(year=y))
        if data is None:
            break
        years[str(y)] = read(data, y)
        files[str(y)] = URL.format(year=y)
        y += 1
    if not years:
        raise SystemExit("No allocation workbook found from FY%d" % a.first)
    if years == old.get("years"):
        print("HUD CPD allocations: FY%s-FY%s unchanged" % (min(years), max(years)))
        return 0
    totals = {fy: {p.lower(): round(sum(r[p.lower()] for r in rows), 2) for p in PROGRAMS} for fy, rows in years.items()}
    doc = {
        "meta": {
            "source": "HUD Office of Community Planning and Development, formula program allocations (all grantees)",
            "source_page": PAGE,
            "files": files,
            "scope": "Colorado grantees only (STA = CO): the State of Colorado, entitlement cities and counties, and HOME consortia.",
            "programs": {"cdbg": "Community Development Block Grant", "rhp": "Recovery Housing Program",
                         "home": "HOME Investment Partnerships", "esg": "Emergency Solutions Grants",
                         "hopwa": "Housing Opportunities for Persons With AIDS", "htf": "Housing Trust Fund"},
            "units": "US dollars as HUD prints them; 0 means the grantee gets none of that program.",
            "coverage_note": "HUD posts this workbook only from FY2022 (earlier years return 404, checked 2026-12-05).",
            "consortium_note": "consortium_key links a city or county to the HOME consortium that receives its HOME funds.",
            "generated": dt.date.today().isoformat(),
            "builder": "scripts/fetch_hud_cpd_allocations.py",
        },
        "totals": totals,
        "years": years,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(doc, indent=1) + "\n")
    print("HUD CPD allocations: FY%s-FY%s, %s Colorado grantees in FY%s -> %s" % (
        min(years), max(years), len(years[max(years)]), max(years), OUT.relative_to(ROOT)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
