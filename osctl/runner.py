"""Execution d'un plan contre OneStream (DryRun ou Apply), extraction de snapshot et journalisation."""

from __future__ import annotations

import base64
import csv
import json
import re
from datetime import datetime, timezone
from pathlib import Path

from .changes import ACTIONABLE, ERROR, UNCHANGED, plan_hash

RUN_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
MODES = {"dry-run": "DryRun", "apply": "Apply"}
FINAL_OK = {"would_update", "would_create", "updated", "created", "unchanged"}


def b64url(data: str) -> str:
    return base64.urlsafe_b64encode(data.encode("utf-8")).decode("ascii").rstrip("=")


def chunks(seq: list, size: int):
    for i in range(0, len(seq), size):
        yield i // size, seq[i:i + size]


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


# --------------------------------------------------------------------------- simulation (sans OneStream)


class SimulatedClient:
    """Rejoue le comportement de la regle OneStream a partir du snapshot, sans rien appeler.

    Permet de tester toute la chaine GitHub (workflows, journaux, pages) avant d'avoir les acces.
    """

    def __init__(self):
        self.rows: list[dict] = []

    def execute_sequence(self, sequence_name, subst):
        payload = json.loads(base64.urlsafe_b64decode(subst["Payload"] + "=" * (-len(subst["Payload"]) % 4)))
        for it in payload:
            if subst["Mode"] == "DryRun":
                status = "would_create" if it["Op"] == "AddMember" else "would_update"
            else:
                status = "created" if it["Op"] == "AddMember" else "updated"
            self.rows.append({"RunId": subst["RunId"], "Mode": subst["Mode"], "LineNo": it["Line"],
                              "MemberName": it["Member"], "BeforeValue": it.get("Before"),
                              "AfterValue": it.get("After"), "Status": status,
                              "Message": "SIMULATION - aucun appel OneStream", "UserName": "simulation",
                              "LoggedAt": now_iso()})
        return {"Success": True, "Message": "simulated"}

    def sql_query(self, sql, db_location="Application"):
        m = re.search(r"RunId = '([^']+)' AND Mode = '([^']+)'", sql)
        return [r for r in self.rows if m and r["RunId"] == m.group(1) and r["Mode"] == m.group(2)]


# --------------------------------------------------------------------------- execution


def run_plan(plan: dict, client, settings: dict, mode: str, run_id: str, actor: str, reason: str,
             logs_dir: Path, expected_plan_sha: str | None = None) -> dict:
    if mode not in MODES:
        raise SystemExit(f"Mode inconnu : {mode}")
    if not RUN_ID_RE.match(run_id):
        raise SystemExit("run_id invalide (A-Z a-z 0-9 _ - uniquement).")
    if plan_hash(plan) != plan["plan_sha256"]:
        raise SystemExit("Le plan a ete modifie depuis sa generation (empreinte differente) : refus.")
    if expected_plan_sha and expected_plan_sha != plan["plan_sha256"]:
        raise SystemExit("Le plan ne correspond pas a celui valide au dry run : refus.")
    if plan["errors"]:
        raise SystemExit(f"Le plan contient {plan['errors']} erreur(s) : corriger le fichier avant toute execution.")

    os_mode = MODES[mode]
    actionable = [it for it in plan["items"] if it["status"] in ACTIONABLE]
    for idx, chunk in chunks(actionable, settings["chunk_size"]):
        payload = [{"Line": it["line"], "Op": it["op"], "Member": it["member"], "Before": it["before"],
                    "After": it["after"], "Parent": it.get("parent"), "Props": it.get("props")} for it in chunk]
        client.execute_sequence(settings["sequence_name"], {
            "RunId": run_id, "Mode": os_mode, "ChangeType": plan["change_type"],
            "DimType": plan["dim_type"], "DimName": plan["dim_name"], "Chunk": idx,
            "Payload": b64url(json.dumps(payload, ensure_ascii=False)),
        })

    remote = {}
    if actionable:
        sql = (f"SELECT RunId, Mode, LineNo, MemberName, BeforeValue, AfterValue, Status, Message, UserName, LoggedAt "
               f"FROM {settings['log_table']} WHERE RunId = '{run_id}' AND Mode = '{os_mode}' ORDER BY LogId")
        for row in client.sql_query(sql):
            remote[int(row["LineNo"])] = row

    entries = []
    for it in plan["items"]:
        base = {"run_id": run_id, "ts": now_iso(), "mode": mode, "actor": actor, "reason": reason,
                "change_type": plan["change_type"], "dimension": plan["dim_name"], "line": it["line"],
                "member": it["member"], "field": it["field"], "before_planned": it["before"], "after": it["after"],
                "plan_sha256": plan["plan_sha256"], "git_commit": plan.get("git_commit", "")}
        if it["status"] in ACTIONABLE:
            r = remote.get(it["line"])
            if r is None:
                base |= {"status": "missing_result", "message": "Aucune ligne de retour OneStream pour cette ligne.",
                         "before_onestream": None, "onestream_user": None}
            else:
                base |= {"status": r["Status"], "message": r.get("Message") or "",
                         "before_onestream": r.get("BeforeValue"), "onestream_user": r.get("UserName")}
        elif it["status"] == UNCHANGED:
            base |= {"status": "unchanged", "message": "Valeur identique : rien a faire.",
                     "before_onestream": None, "onestream_user": None}
        else:
            base |= {"status": ERROR, "message": "; ".join(i["message"] for i in it["issues"]),
                     "before_onestream": None, "onestream_user": None}
        entries.append(base)

    return write_logs(entries, plan, mode, run_id, actor, reason, logs_dir)


def write_logs(entries, plan, mode, run_id, actor, reason, logs_dir: Path) -> dict:
    month = datetime.now(timezone.utc).strftime("%Y-%m")
    run_dir = logs_dir / "runs" / month
    run_dir.mkdir(parents=True, exist_ok=True)
    jsonl = run_dir / f"{run_id}_{mode}.jsonl"
    with open(jsonl, "w", encoding="utf-8", newline="\n") as fh:
        for e in entries:
            fh.write(json.dumps(e, ensure_ascii=False) + "\n")
    counts: dict[str, int] = {}
    for e in entries:
        counts[e["status"]] = counts.get(e["status"], 0) + 1
    failed = sum(v for k, v in counts.items() if k not in FINAL_OK)
    summary = {"run_id": run_id, "mode": mode, "ts": now_iso(), "actor": actor, "reason": reason,
               "change_type": plan["change_type"], "dimension": plan["dim_name"],
               "plan_sha256": plan["plan_sha256"], "source_file": plan["source_file"],
               "git_commit": plan.get("git_commit", ""), "counts": counts, "failed": failed,
               "log_file": jsonl.relative_to(logs_dir).as_posix()}
    index_path = logs_dir / "index.json"
    index = json.loads(index_path.read_text(encoding="utf-8")) if index_path.exists() else []
    index = [r for r in index if not (r["run_id"] == run_id and r["mode"] == mode)]
    index.insert(0, summary)
    index_path.write_text(json.dumps(index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    summary["entries"] = entries
    return summary


def merge_logs(src: Path, dest: Path) -> int:
    """Copie les journaux JSONL trouves sous src et fusionne leurs index dans dest/index.json."""
    import shutil
    dest_index = dest / "index.json"
    index = json.loads(dest_index.read_text(encoding="utf-8")) if dest_index.exists() else []
    added = []
    for idx_file in sorted(src.rglob("index.json")):
        base = idx_file.parent
        for entry in json.loads(idx_file.read_text(encoding="utf-8")):
            target = dest / entry["log_file"]
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(base / entry["log_file"], target)
            index = [r for r in index if not (r["run_id"] == entry["run_id"] and r["mode"] == entry["mode"])]
            added.append(entry)
    added.sort(key=lambda e: e["ts"], reverse=True)
    dest_index.parent.mkdir(parents=True, exist_ok=True)
    dest_index.write_text(json.dumps(added + index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return len(added)


# --------------------------------------------------------------------------- extraction de snapshot


def extract_snapshot(client, settings: dict, dim_key: str, run_id: str, out: Path) -> int:
    dim = settings["dimensions"][dim_key]
    client.execute_sequence(settings["sequence_name"], {
        "RunId": run_id, "Mode": "Extract", "ChangeType": "extract", "DimType": dim["dim_type"],
        "DimName": dim["dim_name"], "Chunk": 0, "MemberFilter": dim["member_filter"], "Payload": "",
    })
    sql = (f"SELECT MemberName, BeforeValue, AfterValue FROM {settings['log_table']} "
           f"WHERE RunId = '{run_id}' AND Mode = 'Extract' ORDER BY MemberName")
    rows = client.sql_query(sql)
    out.parent.mkdir(parents=True, exist_ok=True)
    with open(out, "w", encoding="utf-8-sig", newline="") as fh:
        w = csv.writer(fh, delimiter=";")
        w.writerow(["name", "description", "parent"])
        for r in rows:
            # Extract : BeforeValue = description, AfterValue = parent
            w.writerow([r["MemberName"], r.get("BeforeValue") or "", r.get("AfterValue") or ""])
    return len(rows)


# --------------------------------------------------------------------------- rapports


def plan_markdown(plan: dict) -> str:
    lines = [f"## Plan `{plan['change_type']}` sur `{plan['dim_name']}`", "",
             f"- Fichier : `{plan['source_file']}` (sha256 `{plan['source_sha256'][:12]}`)",
             f"- Empreinte du plan : `{plan['plan_sha256'][:12]}`",
             f"- Snapshot utilise : {'oui' if plan['snapshot_used'] else 'non'}",
             f"- Erreurs : **{plan['errors']}** / avertissements : {plan['warnings']}",
             "- Repartition : " + ", ".join(f"{k} = {v}" for k, v in sorted(plan["summary"].items())), ""]
    general = [i for i in plan["issues"] if i["line"] is None]
    for i in general:
        lines.append(f"> {'ERREUR' if i['level'] == 'error' else 'Attention'} : {i['message']}")
    lines += ["", "| Ligne | Membre | Avant | Apres | Statut | Remarques |", "|---|---|---|---|---|---|"]
    for it in plan["items"][:500]:
        remarks = "<br>".join(i["message"] for i in it["issues"])
        lines.append(f"| {it['line']} | `{it['member']}` | {_md(it['before'])} | {_md(it['after'])} | {it['status']} | {_md(remarks)} |")
    if len(plan["items"]) > 500:
        lines.append(f"\n... {len(plan['items']) - 500} lignes supplementaires dans l'artefact plan.json")
    return "\n".join(lines) + "\n"


def run_markdown(summary: dict) -> str:
    lines = [f"## Execution `{summary['mode']}` : run `{summary['run_id']}`", "",
             f"- Demandeur : {summary['actor']} / motif : {summary['reason'] or '(non renseigne)'}",
             f"- Empreinte du plan : `{summary['plan_sha256'][:12]}`",
             "- Resultats : " + ", ".join(f"{k} = {v}" for k, v in sorted(summary["counts"].items())),
             f"- **Lignes en echec : {summary['failed']}**", "",
             "| Ligne | Membre | Avant (OneStream) | Apres | Statut | Message |", "|---|---|---|---|---|---|"]
    for e in summary["entries"][:500]:
        before = e["before_onestream"] if e["before_onestream"] is not None else e["before_planned"]
        lines.append(f"| {e['line']} | `{e['member']}` | {_md(before)} | {_md(e['after'])} | {e['status']} | {_md(e['message'])} |")
    return "\n".join(lines) + "\n"


def _md(v) -> str:
    if v is None:
        return "-"
    return str(v).replace("|", "\\|").replace("\n", " ")
