"""Chargement de la configuration (config/settings.json) et des variables d'environnement."""

from __future__ import annotations

import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SETTINGS_PATH = ROOT / "config" / "settings.json"


def load_settings(path: Path | str | None = None) -> dict:
    p = Path(path) if path else SETTINGS_PATH
    with open(p, encoding="utf-8") as fh:
        return json.load(fh)


def load_dotenv(path: Path | str | None = None) -> None:
    """Charge un fichier .env local (usage poste de travail). N'ecrase pas l'environnement existant."""
    p = Path(path) if path else ROOT / ".env"
    if not p.exists():
        return
    for raw in p.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        value = value.strip().strip('"').strip("'")
        os.environ.setdefault(key.strip(), value)


def change_type_config(settings: dict, change_type: str) -> tuple[dict, dict]:
    """Retourne (config du type de changement, config de la dimension cible)."""
    try:
        ct = settings["change_types"][change_type]
    except KeyError as exc:
        known = ", ".join(settings["change_types"])
        raise SystemExit(f"Type de changement inconnu : {change_type}. Connus : {known}") from exc
    dim = settings["dimensions"][ct["dimension"]]
    return ct, dim
