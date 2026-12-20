"""Lecture des fichiers de changement, controles et construction du plan (dry run hors ligne).

Le plan est la piece centrale : il liste, ligne par ligne, la valeur avant, la valeur apres
et le statut prevu. C'est exactement ce plan (identifie par son empreinte SHA-256) qui est
ensuite envoye a OneStream, d'abord en DryRun puis en Apply.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import re
import unicodedata
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path

NEW_MEMBER_NAME_RE = re.compile(r"^[A-Za-z0-9_.\-]{1,100}$")
CURRENCY_RE = re.compile(r"^[A-Z]{3}$")
TRUE_VALUES = {"true", "vrai", "oui", "yes", "1", "o", "y"}
FALSE_VALUES = {"false", "faux", "non", "no", "0", "n", ""}

# Statuts possibles d'une ligne de plan
WOULD_UPDATE = "would_update"
WOULD_CREATE = "would_create"
UNCHANGED = "unchanged"
ERROR = "error"
ACTIONABLE = {WOULD_UPDATE, WOULD_CREATE}


@dataclass
class Issue:
    level: str  # "error" | "warning"
    line: int | None
    member: str | None
    code: str
    message: str


# --------------------------------------------------------------------------- lecture CSV


def decode_bytes(raw: bytes) -> str:
    """UTF-8 (avec ou sans BOM) d'abord, sinon Windows-1252 (exports Excel francais)."""
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        return raw.decode("cp1252")


def detect_delimiter(header_line: str) -> str:
    counts = {d: header_line.count(d) for d in (";", ",", "\t")}
    return max(counts, key=counts.get) if any(counts.values()) else ";"


def read_csv(path: Path | str) -> tuple[list[dict], str, list[Issue]]:
    """Retourne (lignes, sha256 du fichier, anomalies de structure).

    Chaque ligne est un dict avec des cles en minuscules et une cle technique `_line`
    (numero de ligne dans le fichier, en-tete = ligne 1).
    """
    raw = Path(path).read_bytes()
    sha = hashlib.sha256(raw).hexdigest()
    text = decode_bytes(raw)
    issues: list[Issue] = []
    if not text.strip():
        return [], sha, [Issue("error", None, None, "empty_file", "Fichier vide.")]
    delim = detect_delimiter(text.splitlines()[0])
    reader = csv.DictReader(io.StringIO(text, newline=""), delimiter=delim)
    rows: list[dict] = []
    for record in reader:
        line = reader.line_num
        if None in record:
            issues.append(Issue("error", line, None, "extra_columns",
                                "Plus de colonnes que l'en-tete (separateur dans une valeur non entouree de guillemets ?)."))
            record.pop(None)
        clean = {(k or "").strip().lower(): (v if v is not None else "") for k, v in record.items()}
        if not any(str(v).strip() for v in clean.values()):
            continue  # ligne vide
        clean["_line"] = line
        rows.append(clean)
    return rows, sha, issues


def load_snapshot(path: Path | str | None) -> dict[str, dict] | None:
    """Snapshot d'une dimension : CSV name;description[;parent]. Cle = nom en casefold."""
    if not path or not Path(path).exists():
        return None
    rows, _, _ = read_csv(path)
    snap: dict[str, dict] = {}
    for r in rows:
        name = (r.get("name") or r.get("member") or "").strip()
        if name:
            snap[name.casefold()] = {"name": name, "description": r.get("description", ""), "parent": r.get("parent", "")}
    return snap


# --------------------------------------------------------------------------- controles unitaires


def check_text(value: str, field: str, line: int, member: str | None, max_len: int, required: bool = True) -> list[Issue]:
    out: list[Issue] = []
    if value == "":
        if required:
            out.append(Issue("error", line, member, f"{field}_empty", f"{field} vide."))
        return out
    if value != value.strip():
        out.append(Issue("error", line, member, f"{field}_spaces",
                         f"{field} : espace en debut ou fin de valeur (corriger la source, rien n'est nettoye automatiquement)."))
    if any(unicodedata.category(c) == "Cc" for c in value):
        out.append(Issue("error", line, member, f"{field}_control_char",
                         f"{field} : caractere de controle (retour ligne, tabulation...)."))
    if "  " in value:
        out.append(Issue("warning", line, member, f"{field}_double_space", f"{field} : double espace."))
    if len(value) > max_len:
        out.append(Issue("error", line, member, f"{field}_too_long", f"{field} : {len(value)} caracteres (max {max_len})."))
    if unicodedata.normalize("NFC", value) != value:
        out.append(Issue("warning", line, member, f"{field}_not_nfc",
                         f"{field} : accents en forme decomposee (copier-coller Mac/PDF ?)."))
    return out


def parse_bool(value: str) -> bool | None:
    v = (value or "").strip().lower()
    if v in TRUE_VALUES:
        return True
    if v in FALSE_VALUES:
        return False
    return None


def parse_pct(value: str, default: float = 100.0) -> float | None:
    v = (value or "").strip().replace(",", ".").rstrip("%").strip()
    if v == "":
        return default
    try:
        return float(v)
    except ValueError:
        return None


def require_columns(rows: list[dict], required: list[str]) -> list[Issue]:
    if not rows:
        return [Issue("error", None, None, "no_rows", "Aucune ligne de changement.")]
    missing = [c for c in required if c not in rows[0]]
    if missing:
        return [Issue("error", 1, None, "missing_columns", f"Colonnes manquantes : {', '.join(missing)}.")]
    return []


# --------------------------------------------------------------------------- validateurs par type


def validate_ud7_rename(rows, snapshot, settings):
    issues = require_columns(rows, ["member", "new_description"])
    if issues:
        return [], issues
    max_len = settings["max_description_length"]
    items: list[dict] = []
    seen: dict[str, int] = {}
    new_desc_owner: dict[str, str] = {}

    for r in rows:
        line, member = r["_line"], r.get("member", "")
        new = r.get("new_description", "")
        row_issues: list[Issue] = []
        row_issues += check_text(member, "member", line, member, 100)
        row_issues += check_text(new, "new_description", line, member, max_len)

        key = member.strip().casefold()
        if key in seen:
            row_issues.append(Issue("error", line, member, "duplicate_member",
                                    f"Membre deja present ligne {seen[key]}."))
        else:
            seen[key] = line

        before = None
        canonical = member
        if snapshot is not None:
            snap = snapshot.get(key)
            if snap is None:
                row_issues.append(Issue("error", line, member, "unknown_member",
                                        "Membre absent du snapshot UD7 (faute de frappe ? snapshot a rafraichir ?)."))
            else:
                before = snap["description"]
                canonical = snap["name"]
                if snap["name"] != member:
                    row_issues.append(Issue("warning", line, member, "member_case",
                                            f"Casse differente du nom OneStream : {snap['name']}."))
        # collisions de descriptions
        nkey = new.strip().casefold()
        if nkey:
            if nkey in new_desc_owner and new_desc_owner[nkey] != key:
                row_issues.append(Issue("warning", line, member, "duplicate_new_description",
                                        f"Meme nouvelle description que {new_desc_owner[nkey]}."))
            new_desc_owner.setdefault(nkey, member)
            if snapshot is not None:
                clash = [s["name"] for k, s in snapshot.items()
                         if k != key and s["description"].strip().casefold() == nkey]
                if clash:
                    row_issues.append(Issue("warning", line, member, "description_already_used",
                                            f"Description deja portee par : {', '.join(clash[:5])}."))

        has_error = any(i.level == "error" for i in row_issues)
        if has_error:
            status = ERROR
        elif before is not None and before == new:
            status = UNCHANGED
        else:
            status = WOULD_UPDATE
        items.append({
            "line": line, "op": "UpdateDescription", "member": canonical,
            "field": "Description", "before": before, "after": new,
            "comment": r.get("comment", ""), "status": status,
            "issues": [asdict(i) for i in row_issues],
        })
        issues += row_issues
    if snapshot is None:
        issues.append(Issue("warning", None, None, "no_snapshot",
                            "Pas de snapshot : existence des membres et valeurs actuelles verifiees seulement au dry run OneStream."))
    return items, issues


def _validate_new_member(rows, snapshot, settings, extra_checks):
    issues = require_columns(rows, ["name", "description", "parent"])
    if issues:
        return [], issues
    max_len = settings["max_description_length"]
    items: list[dict] = []
    created: dict[str, int] = {}
    for r in rows:
        line, name = r["_line"], r.get("name", "")
        parent = r.get("parent", "")
        row_issues: list[Issue] = []
        row_issues += check_text(name, "name", line, name, 100)
        row_issues += check_text(r.get("description", ""), "description", line, name, max_len)
        row_issues += check_text(parent, "parent", line, name, 100)
        if name and not NEW_MEMBER_NAME_RE.match(name):
            row_issues.append(Issue("error", line, name, "invalid_name",
                                    "Nom autorise : lettres non accentuees, chiffres, _ . - (100 max)."))
        key = name.casefold()
        if key in created:
            row_issues.append(Issue("error", line, name, "duplicate_member", f"Deja cree ligne {created[key]}."))
        if snapshot is not None and key in snapshot:
            row_issues.append(Issue("error", line, name, "already_exists", "Le membre existe deja dans OneStream (snapshot)."))
        pkey = parent.casefold()
        if snapshot is not None and pkey and pkey not in snapshot and pkey not in created:
            row_issues.append(Issue("error", line, name, "unknown_parent",
                                    "Parent introuvable (ni dans le snapshot, ni cree plus haut dans le fichier)."))
        props, extra = extra_checks(r, line, name, settings)
        row_issues += extra
        created.setdefault(key, line)
        has_error = any(i.level == "error" for i in row_issues)
        items.append({
            "line": line, "op": "AddMember", "member": name, "field": "Member",
            "before": None, "after": r.get("description", ""), "parent": parent, "props": props,
            "comment": r.get("comment", ""), "status": ERROR if has_error else WOULD_CREATE,
            "issues": [asdict(i) for i in row_issues],
        })
        issues += row_issues
    if snapshot is None:
        issues.append(Issue("warning", None, None, "no_snapshot",
                            "Pas de snapshot : unicite et parent verifies seulement au dry run OneStream."))
    return items, issues


def _entity_checks(r, line, name, settings):
    out: list[Issue] = []
    currency = r.get("currency", "").strip().upper()
    if not CURRENCY_RE.match(currency):
        out.append(Issue("error", line, name, "invalid_currency", "Devise attendue sur 3 lettres ISO (EUR, USD...)."))
    own = parse_pct(r.get("ownership_pct", ""))
    cons = parse_pct(r.get("consolidation_pct", ""))
    for label, v in (("ownership_pct", own), ("consolidation_pct", cons)):
        if v is None or not 0 <= v <= 100:
            out.append(Issue("error", line, name, f"invalid_{label}", f"{label} doit etre un nombre entre 0 et 100."))
        elif v != 100:
            out.append(Issue("warning", line, name, f"{label}_not_100",
                             f"{label} = {v} : hors perimetre 'detenu a 100 %', verifier les minoritaires."))
    method = (r.get("method", "") or "FullConsolidation").strip()
    if method not in settings["allowed_consolidation_methods"]:
        out.append(Issue("error", line, name, "invalid_method", f"Methode inconnue : {method}."))
    is_ic = parse_bool(r.get("is_ic", ""))
    if is_ic is None:
        out.append(Issue("error", line, name, "invalid_is_ic", "is_ic attendu : oui/non."))
    props = {"Currency": currency, "OwnershipPct": own, "ConsolidationPct": cons,
             "Method": method, "IsIC": bool(is_ic)}
    return props, out


def _account_checks(r, line, name, settings):
    out: list[Issue] = []
    acc_type = r.get("account_type", "").strip()
    if acc_type not in settings["allowed_account_types"]:
        out.append(Issue("error", line, name, "invalid_account_type",
                         f"Type de compte inconnu : '{acc_type}'. Attendus : {', '.join(settings['allowed_account_types'])}."))
    is_ic = parse_bool(r.get("is_ic", ""))
    if is_ic is None:
        out.append(Issue("error", line, name, "invalid_is_ic", "is_ic attendu : oui/non."))
    return {"AccountType": acc_type, "IsIC": bool(is_ic)}, out


def validate_add_entity(rows, snapshot, settings):
    return _validate_new_member(rows, snapshot, settings, _entity_checks)


def validate_add_account(rows, snapshot, settings):
    return _validate_new_member(rows, snapshot, settings, _account_checks)


VALIDATORS = {
    "ud7_rename": validate_ud7_rename,
    "add_entity": validate_add_entity,
    "add_account": validate_add_account,
}


# --------------------------------------------------------------------------- plan


def build_plan(change_type: str, file: Path | str, settings: dict, snapshot_path: Path | str | None,
               git_commit: str = "", actor: str = "") -> dict:
    ct = settings["change_types"][change_type]
    dim = settings["dimensions"][ct["dimension"]]
    rows, sha, issues = read_csv(file)
    snapshot = load_snapshot(snapshot_path)
    items, more = VALIDATORS[change_type](rows, snapshot, settings)
    issues += more
    summary: dict[str, int] = {}
    for it in items:
        summary[it["status"]] = summary.get(it["status"], 0) + 1
    plan = {
        "schema": "osctl.plan/1",
        "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "change_type": change_type,
        "dim_type": dim["dim_type"],
        "dim_name": dim["dim_name"],
        "source_file": _rel(file),
        "source_sha256": sha,
        "snapshot_used": bool(snapshot is not None),
        "git_commit": git_commit,
        "actor": actor,
        "summary": summary,
        "errors": sum(1 for i in issues if i.level == "error"),
        "warnings": sum(1 for i in issues if i.level == "warning"),
        "issues": [asdict(i) for i in issues],
        "items": items,
    }
    plan["plan_sha256"] = plan_hash(plan)
    return plan


def _rel(file) -> str:
    p = Path(file).resolve()
    root = Path(__file__).resolve().parent.parent
    try:
        return p.relative_to(root).as_posix()
    except ValueError:
        return p.name


def plan_hash(plan: dict) -> str:
    """Empreinte du contenu a appliquer (independante de la date de creation)."""
    core = {k: plan[k] for k in ("change_type", "dim_type", "dim_name", "source_sha256", "items")}
    return hashlib.sha256(json.dumps(core, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()
