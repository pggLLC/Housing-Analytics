#!/usr/bin/env python3
"""Build data/history/colorado-decades.json: Colorado statewide housing history
in the state housing needs assessment's chapter frame.

One-time pull (no workflow). Every point keeps the source line it came from,
verbatim, so tests and pages can show the quote. Sources are public and need
no key: Census historical census of housing tables, Census historical income
tables, and FRED CSV downloads. Today's point comes from data/census-acs-state.json
(same measures, ACS 5-year).

Usage: python3 scripts/history/build_colorado_decades.py [--cache DIR]
"""
import argparse, csv, io, json, os, re, subprocess
from datetime import date, datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "data", "history", "colorado-decades.json")
COH = "https://www2.census.gov/programs-surveys/decennial/tables/time-series/"
FRED = "https://fred.stlouisfed.org/graph/fredgraph.csv?id="
DECADES = [1940, 1950, 1960, 1970, 1980, 1990, 2000]
TODAY = date.today().isoformat()


def fetch(url, cache):
    name = re.sub(r"[^A-Za-z0-9._-]", "_", url.split("//", 1)[1])
    path = os.path.join(cache, name) if cache else None
    if path and os.path.exists(path):
        with open(path, encoding="latin-1") as f:
            return f.read()
    # curl, because FRED drops urllib connections.
    text = subprocess.run(["curl", "-sSfL", "--retry", "3", "-m", "60", url],
                          check=True, capture_output=True).stdout.decode("latin-1")
    if path:
        os.makedirs(cache, exist_ok=True)
        with open(path, "w", encoding="latin-1") as f:
            f.write(text)
    return text


def co_lines(text):
    return [l.rstrip() for l in text.splitlines() if re.match(r"^(CO\s|Colorado\b)", l)]


def nums(line):
    """Numbers in a source line, in order, without the state label."""
    body = re.sub(r"^(CO|Colorado)", "", line)
    return [float(x.replace(",", "").replace("$", "")) for x in re.findall(r"\$?\d[\d,]*\.?\d*", body)]


def point(year, value, url, quote, **extra):
    p = {"year": year, "value": value, "source_url": url, "quote": re.sub(r"\s+", " ", quote).strip()}
    p.update(extra)
    return p


def by_decade_row(fname, cache, label_years):
    """A table with one Colorado row and one column per year (header order)."""
    url = COH + fname
    line = co_lines(fetch(url, cache))[0]
    vals = nums(line)
    out = []
    for y, v in zip(label_years, vals):
        if y in DECADES:
            out.append(point(y, v, url, line, column=str(y)))
    return out


def per_year_file(dirname, stem, cache, pick):
    """One file per decade; pick(vals) returns the value from the Colorado row."""
    out = []
    for y in DECADES:
        url = f"{COH}{dirname}/{stem}{y}.txt"
        try:
            text = fetch(url, cache)
        except Exception:
            continue
        lines = co_lines(text)
        if not lines:
            continue
        v = pick(nums(lines[0]), y)
        if v is not None:
            out.append(point(y, v, url, lines[0]))
    return out


def fred(series, cache, annual="mean", years=None):
    url = FRED + series
    rows = list(csv.reader(io.StringIO(fetch(url, cache))))[1:]
    agg = {}
    for d, v in rows:
        if v in ("", "."):
            continue
        agg.setdefault(int(d[:4]), []).append((d, float(v), v))
    out = []
    for y in sorted(agg):
        if years and y not in years:
            continue
        vals = agg[y]
        if annual == "sum":
            if len(vals) < 12:
                continue
            v = round(sum(x for _, x, _r in vals))
        elif annual == "mean":
            v = round(sum(x for _, x, _r in vals) / len(vals), 2)
        else:
            v = vals[0][1]
        q = "; ".join(f"{d},{r}" for d, _x, r in vals) if len(vals) <= 4 else f"{vals[0][0]},{vals[0][2]} ... {vals[-1][0]},{vals[-1][2]} ({len(vals)} values)"
        out.append(point(y, v, f"https://fred.stlouisfed.org/series/{series}", q, method=annual if len(vals) > 1 else "single"))
    return out


def acs_today():
    with open(os.path.join(ROOT, "data", "census-acs-state.json")) as f:
        d = json.load(f)
    co = next(r for r in d["data"] if r["state_fips"] == "08")
    src = "data/census-acs-state.json"
    yr = co["year"]
    label = f"ACS 5-year {yr - 4} to {yr}"
    mk = lambda v, field: point(yr, v, src, f"{field}: {co[field]}", vintage=label, measure_note="ACS 5-year estimate, same measure as the Census history")
    return co, mk, label


# ACS 5-year detailed tables for Colorado, through Census Reporter's API (the Census API now needs a key here).
# Each gives the same measure as a Census history table, so it extends that line past 2000 (paul, 6 Dec 2026:
# "histories shouldn't stop at 2000").
CR_HOST = "censusreporter.org"


def cr_table(tables):
    return f"https://{CR_HOST}/data/table/?table={tables}&geo_ids=04000US08"


CR_TABLES = ["B11001", "B25001", "B25004", "B25014", "B25024", "B25047", "B25064", "B25077"]


def acs_tables(cache, year):
    # The same 5-year release as data/census-acs-state.json ("latest" would pick the 1-year release for a state).
    url = f"https://api.censusreporter.org/1.0/data/show/acs{year}_5yr?table_ids=" + ",".join(CR_TABLES) + "&geo_ids=04000US08"
    d = json.loads(fetch(url, cache))
    rel = d["release"]
    est = {}
    for t in d["data"]["04000US08"].values():
        est.update({k: int(v) for k, v in t["estimate"].items()})
    yr = int(rel["years"].split("-")[1])
    label = f"ACS 5-year {yr - 4} to {yr}"

    def pt(value, tables, calc):
        return {"year": yr, "value": value, "vintage": label, "calc": calc,
                "source_url": cr_table(tables),
                "measure_note": "ACS 5-year estimate, same measure as the Census history table"}

    def share(num_keys, den_key, tables, what):
        n = sum(est[k] for k in num_keys)
        return pt(round(100 * n / est[den_key], 1), tables,
                  f"{what}: {' + '.join(f'{k} {est[k]:,}' for k in num_keys)} / {den_key} {est[den_key]:,}")

    out = {
        "living_alone": share(["B11001008"], "B11001001", "B11001", "one-person households / households"),
        "apartments_share": share(["B25024006", "B25024007", "B25024008", "B25024009"], "B25024001", "B25024", "homes in buildings of 5+ units / all homes"),
        "mobile_share": share(["B25024010"], "B25024001", "B25024", "mobile homes / all homes"),
        "seasonal_share": share(["B25004006"], "B25001001", "B25004,B25001", "vacant for seasonal use / all homes"),
        "crowded": share(["B25014005", "B25014006", "B25014007", "B25014011", "B25014012", "B25014013"], "B25014001", "B25014", "more than 1.00 person per room / occupied homes"),
        "no_plumbing": share(["B25047003"], "B25047001", "B25047", "lacking complete plumbing / all homes"),
    }
    return out, est, yr, label


ACS_TODAY = {}


def series(sid, label, unit, tenure, points, note=None):
    s = {"id": sid, "label": label, "unit": unit, "tenure": tenure, "points": points}
    if note:
        s["note"] = note
    if sid in ACS_TODAY:
        # The latest figure, beside the line rather than on it: its definition or universe differs.
        s["acs_today"] = ACS_TODAY[sid]
    return s


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default=None)
    a = ap.parse_args()
    c = a.cache

    owner_years = [2000, 1990, 1980, 1970, 1960, 1950, 1940, 1930, 1920, 1910, 1900]
    rev = list(reversed(DECADES))  # header order 2000..1940
    co, today, acs_label = acs_today()

    # Households = occupied units reported in the crowding tables (first number).
    households = per_year_file("coh-crowding", "crowding", c, lambda v, y: v[0])
    crowded = per_year_file("coh-crowding", "crowding", c, lambda v, y: v[2])
    units_total = per_year_file("coh-vacation", "vacation", c, lambda v, y: v[0])
    seasonal_pct = per_year_file("coh-vacation", "vacation", c, lambda v, y: v[2])

    # Homes by type: share in buildings of 5+ units, and mobile homes (1980+ columns).
    def five_plus(v, y):
        # columns: [1det n,%, 1att n,%, 2-4 n,%, 5+ n,%, ...]; percents at odd positions
        return v[7]
    def mobile(v, y):
        if y < 1980:
            return None
        return v[9]
    apt_share = per_year_file("coh-units", "units", c, five_plus)
    mobile_share = per_year_file("coh-units", "units", c, mobile)

    # Plumbing: rows come in decade pairs: (1990,1980), (1970,1960), (1950,1940).
    url = COH + "coh-plumbing/plumbing-tab.txt"
    pl = co_lines(fetch(url, c))
    plumbing = []
    for line, (ya, yb) in zip(pl, [(1990, 1980), (1970, 1960), (1950, 1940)]):
        v = nums(line)
        plumbing += [point(ya, v[2], url, line, column=str(ya)), point(yb, v[5], url, line, column=str(yb))]
    plumbing.sort(key=lambda p: p["year"])

    # Living alone (rates file: 2000..1940).
    livealone = by_decade_row("coh-livealone/livealone-rates.txt", c, rev)

    # Incomes (1999 dollars, CPI-U-RS) from Census historical income table S1.
    url = COH + "historical-income-states/state1.csv"
    row = next(r for r in csv.reader(io.StringIO(fetch(url, c))) if r and r[0] == "Colorado")
    line = ",".join(row)
    v = [float(x.replace(",", "").replace("$", "")) for x in row[1:]]
    income_real = [point(1999, v[0], url, line, column="1999"), point(1989, v[2], url, line, column="1989 (1999 dollars)"),
                   point(1979, v[4], url, line, column="1979 (1999 dollars)"), point(1969, v[6], url, line, column="1969 (1999 dollars)")]
    income_current = [point(1999, v[0], url, line, column="1999"), point(1989, v[1], url, line, column="1989 current dollars"),
                      point(1979, v[3], url, line, column="1979 current dollars"), point(1969, v[5], url, line, column="1969 current dollars")]
    income_real.sort(key=lambda p: p["year"]); income_current.sort(key=lambda p: p["year"])

    values_real = by_decade_row("coh-values/values-adj.txt", c, rev)
    values_cur = by_decade_row("coh-values/values-unadj.txt", c, rev)
    rents_real = by_decade_row("coh-grossrents/grossrents-adj.txt", c, rev)
    rents_cur = by_decade_row("coh-grossrents/grossrents-unadj.txt", c, rev)
    ownership = by_decade_row("coh-owner/owner-tab.txt", c, owner_years)
    for lst in (values_real, values_cur, rents_real, rents_cur, ownership, livealone):
        lst.sort(key=lambda p: p["year"])

    # Affordability ratios (COHO calculation): census-year value or yearly gross rent
    # against the median household income of the year before (the income year the
    # same census asked about). Current dollars on both sides.
    inc = {p["year"] + 1: p["value"] for p in income_current}
    val = {p["year"]: p["value"] for p in values_cur}
    rnt = {p["year"]: p["value"] for p in rents_cur}
    price_to_income, rent_to_income = [], []
    for y in (1970, 1980, 1990, 2000):
        price_to_income.append({"year": y, "value": round(val[y] / inc[y], 2), "calc": f"median value {val[y]:,.0f} / median household income {inc[y]:,.0f} ({y - 1})"})
        rent_to_income.append({"year": y, "value": round(100 * 12 * rnt[y] / inc[y], 1), "calc": f"12 x median gross rent {rnt[y]:,.0f} / median household income {inc[y]:,.0f} ({y - 1})"})
    ty = co["year"]
    price_to_income.append({"year": ty, "value": round(co["median_home_value"] / co["median_household_income"], 2), "calc": f"ACS median value {co['median_home_value']:,} / median household income {co['median_household_income']:,} ({acs_label})"})
    rent_to_income.append({"year": ty, "value": round(100 * 12 * co["median_gross_rent"] / co["median_household_income"], 1), "calc": f"12 x ACS median gross rent {co['median_gross_rent']:,} / median household income {co['median_household_income']:,} ({acs_label})"})

    own_today = round(100 * co["owner_occupied"] / co["occupied_housing_units"], 1)

    # Past 2000: the ACS 5-year point for every Census history line that has one (same measure).
    acs, est, ayr, alabel = acs_tables(c, co["year"])
    for lst, key in ((livealone, "living_alone"), (apt_share, "apartments_share"), (mobile_share, "mobile_share"),
                     (seasonal_pct, "seasonal_share"), (crowded, "crowded")):
        lst.append(acs[key])
    # Plumbing, values and rents changed definition or universe in the ACS (Codex on HA #3242), so their ACS
    # figure is NOT added to the Census line: it rides beside it as acs_today, with the break stated.
    acs_side = {"no_plumbing": dict(acs["no_plumbing"], measure_note="ACS 5-year estimate; a different definition from the Census line",
        definition_break="The Census history counted a home as lacking complete plumbing if it lacked hot and cold piped water, a bathtub or shower, or a flush toilet. The ACS dropped the flush toilet from its definition in 2016, and the Census Bureau warns the two are not directly comparable.",
        break_source="https://www.census.gov/programs-surveys/acs/guidance/comparing-acs-data/2016.html")}
    # Values and rents in 2000 dollars: COHO moves the ACS dollars (already in ACS-year dollars) back to 2000 with the
    # CPI-U yearly average (BLS, via FRED). The Census history used CPI-U-RS, which BLS does not let this build download;
    # the two indexes move almost together since 2000, and the point says which index it used.
    cpi = {p["year"]: p["value"] for p in fred("CPIAUCNS", c, annual="mean", years={2000, ayr})}
    k = cpi[2000] / cpi[ayr]
    breaks = {
        "B25077001": ("value_real", "The Census history counts owner-occupied single-family homes on less than ten acres with no business or medical office on the property; the ACS median counts every owner-occupied home, condos and mobile homes included."),
        "B25064001": ("rent_real", "The Census history leaves out one-family houses on ten or more acres; the ACS median does not, and the Census Bureau marks the two rent figures as not to be compared."),
    }
    for code, tables, what in (("B25077001", "B25077", "median home value"), ("B25064001", "B25064", "median gross rent")):
        acs_side[breaks[code][0]] = ({"year": ayr, "value": round(est[code] * k, -2 if code == "B25077001" else 0), "vintage": alabel,
                    "source_url": cr_table(tables),
                    "calc": f"ACS {what} {est[code]:,} ({ayr} dollars) x CPI-U 2000 {cpi[2000]} / CPI-U {ayr} {cpi[ayr]}",
                    "measure_note": "ACS 5-year estimate moved to 2000 dollars by COHO with CPI-U (the Census table used CPI-U-RS); a different set of homes from the Census line",
                    "cpi_source": "https://fred.stlouisfed.org/series/CPIAUCNS",
                    "definition_break": breaks[code][1],
                    "break_source": "https://www.census.gov/programs-surveys/acs/guidance/comparing-acs-data/2016.html"})

    ACS_TODAY.update(acs_side)

    chapters = [
        {"id": "population", "hna_chapter": "Population", "question": "How fast has Colorado grown?",
         "series": [series("population", "People living in Colorado (thousands)", "thousand people", "all",
                           fred("COPOP", c, annual="first", years=set(DECADES + [2010, 2020, 2025])))]},
        {"id": "households", "hna_chapter": "Households and size", "question": "How many households, and how big are they?",
         "series": [series("households", "Households (occupied homes)", "households", "all",
                           households + [today(co["occupied_housing_units"], "occupied_housing_units")]),
                    series("living_alone", "Homes with one person living alone", "percent", "all", livealone)]},
        {"id": "tenure", "hna_chapter": "Tenure", "question": "How many households own their home?",
         "series": [series("ownership_census", "Households that own their home (Census)", "percent", "owner", ownership),
                    series("ownership_survey", "Households that own their home (Census survey, yearly)", "percent", "owner", fred("COHOWN", c, annual="first")),
                    series("ownership_acs", "Households that own their home (ACS)", "percent", "owner",
                           [{"year": ty, "value": own_today, "vintage": acs_label, "source_url": "data/census-acs-state.json",
                             "calc": f"owner_occupied {co['owner_occupied']:,} / occupied_housing_units {co['occupied_housing_units']:,}"}])]},
        {"id": "economy", "hna_chapter": "Economy", "question": "Have incomes kept up?",
         "series": [series("income_real_1999", "Median household income (1999 dollars)", "dollars_1999", "all", income_real),
                    series("income_real_survey", "Median household income (Census survey, inflation-adjusted)", "dollars_real", "all", fred("MEHOINUSCOA672N", c, annual="first"),
                           note="FRED states the dollar year on the series page; the Census survey (CPS) is a different measure from the decennial census.")]},
        {"id": "stock", "hna_chapter": "Housing stock and building", "question": "How many homes, and what kind?",
         "series": [series("homes", "All homes (housing units)", "units", "all", units_total + [today(co["housing_units_year_built_total"], "housing_units_year_built_total")]),
                    series("apartments_share", "Homes in buildings of 5 or more units", "percent", "all", apt_share),
                    series("mobile_share", "Mobile homes", "percent", "all", mobile_share),
                    series("seasonal_share", "Homes held for seasonal or occasional use", "percent", "all", seasonal_pct),
                    series("permits", "Homes permitted each year (privately owned)", "units", "all", fred("COBPPRIV", c, annual="sum"))]},
        {"id": "owner_market", "hna_chapter": "Owner market", "question": "What has happened to home values?",
         "series": [series("value_real", "Median home value, owner homes (2000 dollars)", "dollars_2000", "owner", values_real),
                    series("price_index", "Home price index (1980 Q1 = 100; yearly average of quarters)", "index", "owner", fred("COSTHPI", c, annual="mean")),
                    series("owner_vacancy", "Owner vacancy rate", "percent", "owner", fred("COHVAC", c, annual="first"))]},
        {"id": "renter_market", "hna_chapter": "Renter market", "question": "What has happened to rents?",
         "series": [series("rent_real", "Median gross rent, renter homes (2000 dollars)", "dollars_2000", "renter", rents_real),
                    series("rental_vacancy", "Rental vacancy rate", "percent", "renter", fred("CORVAC", c, annual="first"))]},
        {"id": "quality", "hna_chapter": "Housing quality (not in the state study)", "question": "Are homes crowded or missing basics?",
         "series": [series("crowded", "Homes with more than one person per room", "percent", "all", crowded),
                    series("no_plumbing", "Homes lacking complete plumbing", "percent", "all", plumbing)]},
        {"id": "affordability", "hna_chapter": "Affordability", "question": "How far does a typical income go?",
         "series": [series("price_to_income", "Median home value divided by median household income", "ratio", "owner", price_to_income,
                           note="COHO calculation from the Census figures above; current dollars on both sides. Value counts owner homes; income counts all households."),
                    series("rent_to_income", "A year of median rent as a share of median household income", "percent", "renter", rent_to_income,
                           note="COHO calculation; income counts all households, not only renters, so it understates renters' own burden.")]},
    ]

    hna_url = "https://drive.google.com/uc?export=download&id=1T9pIRab6usCUyPfg7C3n-D9YSDTD3IS4"  # DOLA-linked PDF, as cited by brief co-state-housing-study-2026
    hna = {
        "households": [("2.43 people per household in 2026 (peak 2.57 in 1998), State Demography Office", 34,
                        "The statewide average household size peaked at 2.57 in 1998 and was 2.43 as of 2026")],
        "tenure": [("64.1% of households own, 2026", 31, "An estimated 64.1% of households in Colorado are currently homeowners")],
        "stock": [("2.75 million homes, 1 July 2026", 10, "As of July 1, 2026, there were 2.75 million housing units in Colorado"),
                  ("17,400 single-family homes permitted in 2025 (single-family and townhomes only, so lower than all permits)", 61, "to 17,400 permitted in 2025")],
        "owner_market": [("Median sale price $547,900, June 2026 (a sale price, not the Census median value)", 10, "The current median Colorado home sales price of $547,900")],
        "renter_market": [("Average asking apartment rent $1,752, second quarter 2026 (an asking rent for apartments, not the Census median gross rent)", 65, "fell 1.5% to $1,752")],
    }
    for ch in chapters:
        if ch["id"] in hna:
            ch["state_study_today"] = [{"text": t, "pdf_page": pg, "quote": q,
                                        "source": "Colorado Statewide Housing Needs Assessment, DOLA, November 2026", "source_url": hna_url} for t, pg, q in hna[ch["id"]]]
    for ch in chapters:
        ch["dated_points"] = len({p["year"] for s in ch["series"] for p in s["points"]})
        ch["meets_rule"] = ch["dated_points"] >= 4

    out = {
        "meta": {
            "title": "Colorado housing then and now (statewide)",
            "generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "read": TODAY,
            "builder": "scripts/history/build_colorado_decades.py",
            "frame": "Chapters follow the Colorado statewide housing needs assessment (DOLA, Nov 2026).",
            "rule": "A chapter is shown only with at least 4 dated statewide points.",
            "dollars": "Census inflation-adjusted values and rents are in 2000 dollars (CPI-U-RS), as published. The ACS point after 2000 is moved to 2000 dollars by COHO with CPI-U.",
            "past_2000": "Census history tables end in 2000 (plumbing in 1990). Where the ACS 5-year estimate measures the same thing, it is the line's last point; where its definition or universe differs (plumbing, home value, gross rent) it is acs_today beside the line, with the break stated. Yearly lines (FRED) run to their latest year.",
            "not_yet": [
                {"chapter": "Homelessness", "why": "HUD point-in-time counts (from 2007) block automated download."},
            ],
            "sources": [
                {"name": "Census Bureau, historical census of housing tables", "url": COH},
                {"name": "Census Bureau, historical income tables (states)", "url": COH + "historical-income-states/"},
                {"name": "FRED, Federal Reserve Bank of St. Louis", "url": "https://fred.stlouisfed.org/"},
                {"name": "Census Bureau ACS 5-year, via data/census-acs-state.json", "url": "https://www.census.gov/programs-surveys/acs"},
                {"name": "Census Bureau ACS 5-year detailed tables, via Census Reporter", "url": "https://censusreporter.org/profiles/04000US08-colorado/"},
            ],
        },
        "chapters": chapters,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(out, f, indent=1)
        f.write("\n")
    for ch in chapters:
        print(f"{ch['id']:14} {ch['dated_points']:3} points  rule={'yes' if ch['meets_rule'] else 'NO'}")


if __name__ == "__main__":
    main()
