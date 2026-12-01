"""scripts/market/fetch_flood_zones.py writes the flood file only when every tile is complete (2026-12-01).

An earlier run dropped tiles that failed, kept going, and still wrote coverage_pct 100, which left Mesa County
and the Durango area nearly empty. These tests run the fetch against a fake FEMA service.
"""
import importlib.util
import json
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "market" / "fetch_flood_zones.py"


@pytest.fixture()
def mod(tmp_path, monkeypatch):
    spec = importlib.util.spec_from_file_location("fetch_flood_zones", SCRIPT)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    monkeypatch.setattr(m, "OUT_FILE", tmp_path / "flood_zones_co.geojson")
    monkeypatch.setattr(m, "MAX_SPLIT_DEPTH", 1)
    monkeypatch.setattr(m.sys, "argv", ["fetch_flood_zones.py", "--workers", "2"])
    return m


def square(oid, box, zone="AE"):
    w, s = box[0], box[1]
    ring = [[w, s], [w + 0.001, s], [w + 0.001, s + 0.001], [w, s]]
    return {"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [ring]},
            "properties": {"OBJECTID": oid, "FLD_ZONE": zone, "SFHA_TF": "T"}}


def fake_service(m, monkeypatch, broken=None, short=None):
    """Each box holds one polygon, keyed by its corner; `broken` boxes always fail, `short` ones return none."""
    ids = {}

    def oid(box):
        return ids.setdefault((round(box[0], 4), round(box[1], 4)), len(ids) + 1)

    def count_in(box):
        if broken and broken(box):
            raise RuntimeError("timed out")
        return 1

    def features_in(box):
        if broken and broken(box):
            raise RuntimeError("timed out")
        return [] if short and short(box) else [square(oid(box), box)]

    monkeypatch.setattr(m, "count_in", count_in)
    monkeypatch.setattr(m, "features_in", features_in)


def test_complete_fetch_writes_full_coverage(mod, monkeypatch):
    fake_service(mod, monkeypatch)
    assert mod.main() == 0
    doc = json.loads(mod.OUT_FILE.read_text())
    assert doc["meta"]["coverage_pct"] == 100.0
    assert doc["meta"]["feature_count"] == len(doc["features"]) == doc["meta"]["tiles"]
    # FEMA's count for every box, for the file's own coverage check.
    assert len(doc["meta"]["tile_counts"]) == doc["meta"]["tiles"] and all(c[4] == 1 for c in doc["meta"]["tile_counts"])
    # Each feature's OBJECTID in feature order, and each box's OBJECTIDs, for the file's check by name.
    assert doc["meta"]["objectids"] == sorted(doc["meta"]["objectids"]) and len(doc["meta"]["objectids"]) == len(doc["features"])
    assert sorted(i for ids in doc["meta"]["tile_objectids"] for i in ids) == doc["meta"]["objectids"]
    assert all(f["properties"] == {"FLD_ZONE": "AE", "risk_category": "high", "sfha": True} for f in doc["features"])


def test_a_failing_tile_writes_nothing_and_exits_1(mod, monkeypatch, capsys):
    mod.OUT_FILE.write_text("committed")
    # The tile round Grand Junction fails every time, even split in four.
    fake_service(mod, monkeypatch, broken=lambda b: b[0] < -108.5 < b[2] + 1e-9 and b[1] <= 39.0 < b[3])
    assert mod.main() == 1
    assert mod.OUT_FILE.read_text() == "committed"
    assert "Incomplete" in capsys.readouterr().err


def test_a_tile_that_returns_fewer_polygons_than_counted_is_incomplete(mod, monkeypatch):
    fake_service(mod, monkeypatch, short=lambda b: b[0] < -107.9 < b[2] and b[1] < 37.3 < b[3])
    assert mod.main() == 1
    assert not mod.OUT_FILE.exists()


def test_a_tile_that_fails_once_is_split_and_completed(mod, monkeypatch):
    big = lambda b: (b[2] - b[0]) > 0.3 and b[0] < -105.0 < b[2] and b[1] < 39.7 < b[3]
    fake_service(mod, monkeypatch, broken=big)
    assert mod.main() == 0
    doc = json.loads(mod.OUT_FILE.read_text())
    assert doc["meta"]["coverage_pct"] == 100.0
    assert doc["meta"]["feature_count"] == doc["meta"]["tiles"] + 3  # the split tile's four quarters
    assert len(doc["meta"]["tile_counts"]) == doc["meta"]["tiles"] + 3


def test_tiles_cover_the_state_once():
    spec = importlib.util.spec_from_file_location("ffz", SCRIPT)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    t = m.tiles()
    assert abs(sum(m.area(b) for b in t) - m.area(m.CO_BBOX)) < 1e-6
