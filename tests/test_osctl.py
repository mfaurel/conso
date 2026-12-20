import json
from pathlib import Path

import pytest

from osctl.changes import build_plan
from osctl.config import load_settings
from osctl.runner import SimulatedClient, run_plan
from osctl.xmlpatch import patch_xml

SETTINGS = load_settings()


def write(tmp: Path, name: str, content: str) -> Path:
    p = tmp / name
    p.write_text(content, encoding="utf-8")
    return p


@pytest.fixture
def snap(tmp_path):
    return write(tmp_path, "snap.csv", "name;description;parent\nA;Alpha;Root\nB;Beta;Root\nC;Gamma;Root\n")


def plan_for(tmp_path, snap, csv_text, change_type="ud7_rename"):
    f = write(tmp_path, "chg.csv", csv_text)
    return build_plan(change_type, f, SETTINGS, snap)


def statuses(plan):
    return {it["member"]: it["status"] for it in plan["items"]}


def codes(plan):
    return {i["code"] for i in plan["issues"]}


def test_rename_statuses(tmp_path, snap):
    plan = plan_for(tmp_path, snap, "member;new_description\nA;Alpha bis\nB;Beta\n")
    assert statuses(plan) == {"A": "would_update", "B": "unchanged"}
    assert plan["errors"] == 0


def test_unknown_member_and_duplicate(tmp_path, snap):
    plan = plan_for(tmp_path, snap, "member;new_description\nZ;Zed\nA;x\nA;y\n")
    assert {"unknown_member", "duplicate_member"} <= codes(plan)
    assert plan["errors"] == 2


def test_spaces_and_control_chars_are_errors(tmp_path, snap):
    plan = plan_for(tmp_path, snap, 'member;new_description\nA; Alpha \nB;"Be\nta"\n')
    assert {"new_description_spaces", "new_description_control_char"} <= codes(plan)


def test_description_clash_is_warning(tmp_path, snap):
    plan = plan_for(tmp_path, snap, "member;new_description\nA;Gamma\n")
    assert "description_already_used" in codes(plan)
    assert plan["errors"] == 0


def test_cp1252_and_comma_delimiter(tmp_path, snap):
    f = tmp_path / "chg.csv"
    f.write_bytes("member,new_description\nA,Créances échues\n".encode("cp1252"))
    plan = build_plan("ud7_rename", f, SETTINGS, snap)
    assert plan["items"][0]["after"] == "Créances échues"


def test_add_entity_rules(tmp_path):
    s = write(tmp_path, "s.csv", "name;description;parent\nHOLD;Holding;Root\nEXIST;Existe;HOLD\n")
    csv_text = ("name;description;parent;currency;ownership_pct;consolidation_pct;method;is_ic\n"
                "NEW1;Filiale 1;HOLD;EUR;100;100;FullConsolidation;oui\n"
                "NEW2;Sous-filiale;NEW1;eur;80;100;;non\n"
                "EXIST;Doublon;HOLD;EUR;;;;oui\n"
                "NEW3;Orphelin;NOPE;EURO;100;100;Magic;peut-etre\n")
    plan = plan_for(tmp_path, s, csv_text, "add_entity")
    st = statuses(plan)
    assert st["NEW1"] == "would_create"
    assert st["NEW2"] == "would_create"  # parent cree plus haut, devise normalisee
    assert st["EXIST"] == "error"
    assert st["NEW3"] == "error"
    assert {"ownership_pct_not_100", "already_exists", "unknown_parent", "invalid_currency",
            "invalid_method", "invalid_is_ic"} <= codes(plan)


def test_run_simulated_writes_logs(tmp_path, snap):
    plan = plan_for(tmp_path, snap, "member;new_description\nA;Alpha bis\nB;Beta\n")
    summary = run_plan(plan, SimulatedClient(), SETTINGS, "dry-run", "t-1", "tester", "test", tmp_path / "logs")
    assert summary["failed"] == 0
    lines = (tmp_path / "logs" / summary["log_file"]).read_text(encoding="utf-8").splitlines()
    assert len(lines) == 2
    index = json.loads((tmp_path / "logs" / "index.json").read_text(encoding="utf-8"))
    assert index[0]["run_id"] == "t-1"


def test_run_refuses_tampered_or_erroneous_plan(tmp_path, snap):
    plan = plan_for(tmp_path, snap, "member;new_description\nA;Alpha bis\n")
    plan["items"][0]["after"] = "autre chose"
    with pytest.raises(SystemExit):
        run_plan(plan, SimulatedClient(), SETTINGS, "apply", "t-2", "x", "", tmp_path / "logs")
    bad = plan_for(tmp_path, snap, "member;new_description\nZ;Zed\n")
    with pytest.raises(SystemExit):
        run_plan(bad, SimulatedClient(), SETTINGS, "apply", "t-3", "x", "", tmp_path / "logs")


def test_patch_xml(tmp_path, snap):
    plan = plan_for(tmp_path, snap, "member;new_description\nA;Alpha bis\n")
    xml = write(tmp_path, "in.xml", '<OneStreamXF><dimension name="UD7_Principal"><members>'
                                    '<member name="A" description="Alpha" /><member name="B" description="Beta" />'
                                    '</members></dimension></OneStreamXF>')
    out = tmp_path / "out.xml"
    report = patch_xml(plan, xml, out)
    assert "Alpha bis" in out.read_text(encoding="utf-8")
    assert not any(r.startswith("ATTENTION") for r in report)
