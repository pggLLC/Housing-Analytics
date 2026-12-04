"""scripts/market/fetch_tract_rental_vacancy_moe.py (2026-12-04): Census margins behind tract rental vacancy.

Runs the build on an invented Census Reporter answer: each tract keeps its estimates and margins (a 0 keeps its
published margin), only Colorado tracts are kept, and a short answer or one that disagrees with
acs_tract_metrics_co.json stops the build without writing the file.
"""
import importlib.util
import json
from datetime import datetime, timezone
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "scripts" / "market" / "fetch_tract_rental_vacancy_moe.py"


@pytest.fixture()
def mod(tmp_path, monkeypatch):
    spec = importlib.util.spec_from_file_location("fetch_tract_rental_vacancy_moe", SCRIPT)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    monkeypatch.setattr(m, "MIN_TRACTS", 3)
    monkeypatch.setattr(m, "OUT_FILE", tmp_path / "out.json")
    metrics = tmp_path / "metrics.json"
    metrics.write_text(json.dumps({"tracts": [
        {"geoid": "08900000100", "vacant_for_rent": 0}, {"geoid": "08900000200", "vacant_for_rent": 12},
        {"geoid": "08900000300", "vacant_for_rent": 40}]}))
    monkeypatch.setattr(m, "METRICS_FILE", metrics)
    return m


def tract(fr, frm, r, rm, rno=3.0, rnom=5.0):
    return {"B25004": {"estimate": {"B25004002": fr, "B25004003": rno}, "error": {"B25004002": frm, "B25004003": rnom}},
            "B25003": {"estimate": {"B25003003": r}, "error": {"B25003003": rm}}}


def payload(**over):
    data = {"14000US08900000100": tract(0.0, 14.0, 545.0, 118.0), "14000US08900000200": tract(12.0, 19.0, 300.0, 80.0),
            "14000US08900000300": tract(40.0, 33.0, 900.0, 150.0), "14000US49000000100": tract(5.0, 9.0, 10.0, 8.0)}
    data.update(over)
    return {"release": {"id": "acs2024_5yr", "name": "ACS 2024 5-year", "years": "2020-2024"}, "data": data}


def test_keeps_estimates_and_margins(mod):
    out = mod.build(payload(), now=datetime(2026, 12, 4, tzinfo=timezone.utc))
    assert out["tracts"]["08900000100"] == [0, 14, 545, 118, 3, 5]
    assert out["tracts"]["08900000300"] == [40, 33, 900, 150, 3, 5]
    assert "49000000100" not in out["tracts"]
    assert out["meta"]["tract_count"] == 3 and out["meta"]["columns"][1] == "for_rent_moe"
    assert out["meta"]["release"] == "acs2024_5yr" and out["meta"]["fetched"] == "2026-12-04T00:00:00Z"


def test_short_answer_stops(mod):
    p = payload()
    del p["data"]["14000US08900000300"]
    with pytest.raises(SystemExit):
        mod.build(p)


def test_missing_margins_stop(mod):
    p = payload()
    for v in p["data"].values():
        del v["B25004"]["error"]
    with pytest.raises(SystemExit):
        mod.build(p)
    p = payload()
    del p["data"]["14000US08900000200"]["B25003"]["error"]["B25003003"]
    with pytest.raises(SystemExit):
        mod.build(p)


def test_disagreeing_release_stops(mod):
    with pytest.raises(SystemExit):
        mod.build(payload(**{"14000US08900000200": tract(99.0, 19.0, 300.0, 80.0)}))


def test_committed_file_matches_metrics():
    out = json.loads((ROOT / "data" / "market" / "acs_tract_rental_vacancy_moe_co.json").read_text())
    metrics = {t["geoid"]: t for t in json.loads((ROOT / "data" / "market" / "acs_tract_metrics_co.json").read_text())["tracts"]}
    assert out["meta"]["tract_count"] == len(out["tracts"]) >= 1400
    both = [g for g in out["tracts"] if g in metrics and metrics[g].get("vacant_for_rent") is not None]
    assert both and sum(metrics[g]["vacant_for_rent"] != out["tracts"][g][0] for g in both) <= 0.01 * len(both)
    assert all(v[1] is not None and v[1] > 0 for v in out["tracts"].values() if v[0] == 0), "a 0 keeps its published margin"
    assert all(x is not None for v in out["tracts"].values() for x in v), "every estimate and margin present"
    # Every term of the published rate is here: for rent / (renters + for rent + rented, not occupied).
    for g in both[:200]:
        v, t = out["tracts"][g], metrics[g]
        if t.get("rental_vacancy_rate") is not None and v[0] + v[2] + v[4] > 0:
            assert abs(round(v[0] / (v[0] + v[2] + v[4]), 4) - t["rental_vacancy_rate"]) < 0.0011, g
