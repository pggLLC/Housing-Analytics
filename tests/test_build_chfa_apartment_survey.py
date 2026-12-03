"""scripts/market/build_chfa_apartment_survey.py (2026-12-03): CHFA's Colorado Statewide Apartment Survey.

The parser on a made-up page in the survey's layout, and the committed file against its own rules: every area has a
dated quarter and publish date, the vacancy history ends on the summary figure, the counties are Colorado's and no
county stands for two areas, and the file says it is market-rate only.
"""
import importlib.util
import json
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "scripts" / "market" / "build_chfa_apartment_survey.py"
DATA = ROOT / "data" / "market" / "chfa_apartment_survey_co.json"

spec = importlib.util.spec_from_file_location("build_chfa_apartment_survey", SCRIPT)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

# Invented figures, in the survey's own layout (pdftotext -layout).
FAKE = """
                             Survey Summary, 3Q 2031
                                 Average                  Median        Avg -                                 Average
Submarket                Vacancy Rents                     Rents       Median       Inventory        Vacant    YOC
Testville                 4.2%    $1,111                  $1,200        ($89)          321             13     1990
Big Metro Area            6.5%    $1,500                  $1,450         $50         12,345            802     2001
      North               6.0%    $1,400                  $1,350         $50          6,000            360     1999
Statewide Totals          5.9%   $1,480                   $1,430         $50         12,666            815     2000

Submarket                 2030 4Q 2031 1Q 2031 2Q 2031 3Q
Testville                          1.0%    2.0%    4.2%
Big Metro Area            7.0%    6.0%   15.5%    6.5%
    North                 5.0%    5.0%    5.0%    6.0%

                                Testville, 3rd Quarter 2031
No. Properties Surveyed          9                                            Vacancy of 4.2% is
Units Surveyed (50+)          321
5+ Unit Props per Census**    700
LIHTC Units per CHFA            150                                            by -$5
Est. Market Rate 5+ Units     550
"""


def test_summary_rows_reads_areas_not_submarkets():
    rows = mod.summary_rows(FAKE)
    assert rows["Testville"] == {"vacancy_pct": 4.2, "average_rent": 1111.0, "median_rent": 1200.0,
                                 "units_surveyed": 321, "vacant_units": 13, "average_year_built": 1990}
    assert rows["Big Metro Area"]["units_surveyed"] == 12345
    assert "North" not in rows, "an indented submarket was read as an area"
    assert rows["Statewide Totals"]["vacancy_pct"] == 5.9


def test_vacancy_history_is_right_aligned_and_dated():
    t = mod.vacancy_series(FAKE, "Testville", 8)
    assert t == [{"quarter": "2031-Q1", "vacancy_pct": 1.0}, {"quarter": "2031-Q2", "vacancy_pct": 2.0},
                 {"quarter": "2031-Q3", "vacancy_pct": 4.2}]
    assert [x["quarter"] for x in mod.vacancy_series(FAKE, "Big Metro Area", 2)] == ["2031-Q2", "2031-Q3"]


def test_area_page_and_quarter():
    assert mod.survey_quarter(FAKE) == (2031, 3)
    page = mod.area_page(FAKE, "Testville", 2031, 3)
    assert page == {"properties_surveyed": 9, "lihtc_units_chfa": 150, "est_market_rate_5plus_units": 550, "census_5plus_units": 700}


def test_area_page_keeps_a_printed_na_with_its_reason_and_stops_on_a_missing_label():
    na = FAKE.replace("Est. Market Rate 5+ Units     550", "Est. Market Rate 5+ Units     N/A")
    page = mod.area_page(na, "Testville", 2031, 3)
    assert page["est_market_rate_5plus_units"] is None and "N/A" in page["est_market_rate_5plus_units_unavailable"]
    assert page["lihtc_units_chfa"] == 150 and "lihtc_units_chfa_unavailable" not in page
    for broken in (FAKE.replace("LIHTC Units per CHFA", "LIHTC Homes per CHFA"),
                   FAKE.replace("Testville, 3rd Quarter 2031", "Testville, Third Quarter 2031")):
        try:
            mod.area_page(broken, "Testville", 2031, 3)
        except SystemExit:
            continue
        raise AssertionError("an unreadable area page was published as null instead of stopping the build")


def test_committed_file():
    d = json.loads(DATA.read_text())
    m = d["meta"]
    assert m["quarter"] and m["published"] and m["rents_collected"] and m["source_url"].startswith("https://www.chfainfo.com/")
    assert "Housing and Finance" in m["credit"] and "1876 Analytics" in m["credit"], "CHFA's terms ask for both credits"
    assert "does not include affordable" in m["covers"], "the file must say the survey is market-rate only"
    assert len(d["areas"]) == len(mod.AREAS)
    seen = {}
    for a in d["areas"]:
        h = a["vacancy_history"]
        assert h and h[-1]["quarter"] == m["quarter"] and h[-1]["vacancy_pct"] == a["vacancy_pct"], a["name"]
        assert 0 <= a["vacancy_pct"] <= 100 and a["average_rent"] > 0 and a["units_surveyed"] > 0, a["name"]
        for c in a["counties"]:
            assert len(c) == 5 and c.startswith("08"), (a["name"], c)
            assert c not in seen, f"{c} stands for both {seen.get(c)} and {a['name']}"
            seen[c] = a["name"]
        for key, _ in mod.AREA_FIELDS:
            assert key in a, (a["name"], key)
            if a[key] is None:
                assert a.get(key + "_unavailable"), f"{a['name']}: {key} is null with no reason"


def test_coverage_is_stated_and_left_out_places_are_not_matched_as_covered():
    d = json.loads(DATA.read_text())
    direct = {c for a in d["areas"] for c in a["counties"]}
    for a in d["areas"]:
        assert a["coverage"], f"{a['name']}: say what the area surveys"
        if a["kind"] == "town":
            assert "in and near" in a["coverage"], f"{a['name']}: a town-named area surveys a town, not its county"
        for c in a.get("nearby_counties", []):
            assert c not in direct, f"{c}: a county the survey leaves out is matched as covered"
            assert a.get("nearby_note"), f"{a['name']}: a nearby county carries its note"
    # The survey leaves out Aspen and Snowmass (Pitkin County): Pitkin is nearby to Glenwood Springs, never covered.
    glen = next(a for a in d["areas"] if a["name"].startswith("Glenwood"))
    assert "08097" not in direct and "08097" in glen.get("nearby_counties", [])


def test_affordable_vacancy_reports_are_dated_and_sourced():
    d = json.loads((ROOT / "data" / "market" / "affordable_vacancy_reports_co.json").read_text())
    assert d["meta"]["searched"] and d["reports"]
    ids = set()
    for r in d["reports"]:
        assert r["id"] not in ids, r["id"]
        ids.add(r["id"])
        assert r["reported"][:4].isdigit() and r["quarter"][:4].isdigit(), f"{r['id']}: every figure carries its date"
        u = urlparse(r["url"])
        assert u.scheme == "https" and u.netloc and r["source"], f"{r['id']}: every figure links its source"
        assert 0 < r["vacancy_pct"] < 100, r["id"]
        assert isinstance(r["quarter_inferred"], bool), r["id"]
        assert r["counties"] and all(len(c) == 5 and c.startswith("08") for c in r["counties"]), r["id"]
