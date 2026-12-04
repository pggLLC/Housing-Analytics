"""scripts/market/fetch_hud_assisted_occupancy.py (2026-12-01): HUD occupancy and wait time for assisted homes.

Runs the fetch against a fake HUD service: every row comes through, HUD's negative missing-value codes become null,
no manager contact detail is written, and a short or failed fetch leaves the committed file alone.
"""
import importlib.util
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "scripts" / "market" / "fetch_hud_assisted_occupancy.py"
CONTACT = ["MGMT_CONTACT_FULL_NAME", "MGMT_CONTACT_EMAIL_TEXT", "MGMT_CONTACT_MAIN_PHN_NBR", "EXEC_DIR_EMAIL",
           "HA_PHN_NUM", "PROJECT_MANAGER_NAME_TEXT", "PROPERTY_ON_SITE_PHONE_NUMBER"]


@pytest.fixture()
def mod(tmp_path, monkeypatch):
    spec = importlib.util.spec_from_file_location("fetch_hud_assisted_occupancy", SCRIPT)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    monkeypatch.setattr(m, "OUT_FILE", tmp_path / "hud_assisted_occupancy_co.json")
    monkeypatch.setattr(m, "MIN_ROWS", {"multifamily": 3, "public_housing": 2})
    monkeypatch.setattr(m.time, "sleep", lambda s: None)
    return m


def row(kind, i, **over):
    base = {"OBJECTID": i, "PCT_OCCUPIED": 95.5, "NUMBER_REPORTED": 40, "PCT_REPORTED": 100, "MONTHS_SINCE_REPORT": 6,
            "MONTHS_WAITING": 12, "MONTHS_FROM_MOVEIN": 80, "STD_ADDR": f"{i} Main St", "STD_CITY": "Delta       ",
            "STD_ZIP5": "81416", "STATE2KX": "08", "CNTY2KX": "029", "TRACT2KX": "964500", "LAT": 38.74, "LON": -108.07,
            # Contact fields a real HUD layer carries; the script must not keep any of them.
            **{k: "someone@example.org" for k in CONTACT}}
    if kind == "multifamily":
        base.update({"PROPERTY_ID": 800000 + i, "PROPERTY_NAME_TEXT": f"Invented Apts {i}", "TOTAL_UNIT_COUNT": 41,
                     "TOTAL_ASSISTED_UNIT_COUNT": 40, "TOTAL_AVBL_UNITS": 40, "CLIENT_GROUP_NAME": "Elderly", "TAXCREDIT1": "Y"})
    else:
        base.update({"DEVELOPMENT_CODE": f"CO0{i}", "PROJECT_NAME": f"Invented Homes {i}", "TOTAL_UNITS": 20,
                     "TOTAL_DWELLING_UNITS": 20, "TOTAL_OCCUPIED": 19, "REGULAR_VACANT": 1, "FORMAL_PARTICIPANT_NAME": "Invented HA"})
    base.update(over)
    return base


def fake(mod, monkeypatch, rows, counts=None, fail=None):
    calls = {"n": 0}

    def get(url, params, retries=5):
        calls["n"] += 1
        kind = "multifamily" if "Multifamily" in url else "public_housing"
        if fail == kind:
            raise RuntimeError("ArcGIS error: boom")
        if not url.endswith("/query"):
            return {"editingInfo": {"dataLastEditDate": 1792776208724}}
        if params.get("returnCountOnly"):
            return {"count": (counts or {}).get(kind, len(rows[kind]))}
        off, n = int(params["resultOffset"]), int(params["resultRecordCount"])
        page = rows[kind][off:off + n]
        return {"features": [{"attributes": r} for r in page], "exceededTransferLimit": off + n < len(rows[kind])}

    monkeypatch.setattr(mod, "get", get)
    return calls


def rows_set(n_mf=4, n_ph=3):
    return {"multifamily": [row("multifamily", i) for i in range(1, n_mf + 1)],
            "public_housing": [row("public_housing", 100 + i) for i in range(1, n_ph + 1)]}


def test_complete_fetch_keeps_every_row_and_no_contact(mod, monkeypatch):
    rows = rows_set()
    rows["multifamily"][0].update({"PCT_OCCUPIED": -4, "MONTHS_WAITING": -1, "MONTHS_FROM_MOVEIN": -5})
    rows["multifamily"][1].update({"MONTHS_WAITING": 0})
    monkeypatch.setattr(mod, "PAGE", 2)  # several pages per layer
    fake(mod, monkeypatch, rows)
    assert mod.main() == 0
    doc = json.loads(mod.OUT_FILE.read_text())
    props = doc["properties"]
    assert doc["meta"]["feature_count"] == len(props) == 7
    assert {p["program"] for p in props} == {"multifamily", "public_housing"}
    first = next(p for p in props if p["id"] == "mf-800001")
    # HUD's negative codes are missing values, not zero.
    assert first["pct_occupied"] is None and first["months_waiting"] is None and first["months_from_movein"] is None
    # A reported 0 stays 0.
    assert next(p for p in props if p["id"] == "mf-800002")["months_waiting"] == 0
    assert all(p["tract"] == "08029964500" and p["lon"] < 0 and p["city"] == "Delta" for p in props)
    assert next(p for p in props if p["id"] == "mf-800003")["tax_credit"] is True
    text = mod.OUT_FILE.read_text()
    assert "example.org" not in text and not any(k in text for k in CONTACT)
    assert doc["meta"]["layers"]["multifamily"]["data_last_edited"] == "2026-10-23"


def test_short_fetch_writes_nothing(mod, monkeypatch):
    fake(mod, monkeypatch, rows_set(), counts={"multifamily": 5})  # HUD counts one more than it returns
    with pytest.raises(RuntimeError, match="got 4 rows, HUD counts 5"):
        mod.main()
    assert not mod.OUT_FILE.exists()


def test_too_few_rows_writes_nothing(mod, monkeypatch):
    fake(mod, monkeypatch, rows_set(n_ph=1))
    assert mod.main() == 1
    assert not mod.OUT_FILE.exists()


def test_failed_layer_writes_nothing(mod, monkeypatch):
    fake(mod, monkeypatch, rows_set(), fail="public_housing")
    with pytest.raises(RuntimeError):
        mod.main()
    assert not mod.OUT_FILE.exists()


def test_committed_file_shape():
    doc = json.loads((ROOT / "data" / "market" / "hud_assisted_occupancy_co.json").read_text())
    props = doc["properties"]
    assert doc["meta"]["feature_count"] == len(props) >= 290
    assert len({p["id"] for p in props}) == len(props)
    acs = {t["geoid"] for t in json.loads((ROOT / "data" / "market" / "acs_tract_metrics_co.json").read_text())["tracts"]}
    # Every property sits in a tract the market area tool knows, inside Colorado.
    assert all(p["tract"] in acs for p in props)
    assert all(36.9 <= p["lat"] <= 41.1 and -109.1 <= p["lon"] <= -102.0 for p in props)
    assert all(p["pct_occupied"] is None or 0 <= p["pct_occupied"] <= 100 for p in props)
    assert all(p["months_waiting"] is None or p["months_waiting"] >= 0 for p in props)
    text = json.dumps(doc)
    assert "@" not in text and not any(k in text for k in CONTACT)
