"""Voie manuelle / hors API : appliquer le plan sur un extract XML OneStream.

Usage : extraire la dimension depuis OneStream (Application > Outils > Charger/Extraire >
Extraire > Metadonnees), passer le fichier ici, puis recharger le XML produit dans une
application de test avant la production. Seuls les attributs `description` des membres
concernes sont modifies : le reste du fichier est conserve tel quel.
"""

from __future__ import annotations

import xml.etree.ElementTree as ET
from pathlib import Path

from defusedxml.ElementTree import parse as safe_parse  # protege contre XXE / billion laughs


def patch_xml(plan: dict, xml_in: Path, xml_out: Path) -> list[str]:
    if plan["errors"]:
        raise SystemExit("Le plan contient des erreurs : patch XML refuse.")
    targets = {it["member"].casefold(): it for it in plan["items"]
               if it["op"] == "UpdateDescription" and it["status"] == "would_update"}
    tree = ET.ElementTree(safe_parse(xml_in).getroot())
    root = tree.getroot()

    # On se limite a la dimension cible si on la trouve (element portant name=dim_name).
    scope = root
    for el in root.iter():
        if el.get("name") == plan["dim_name"] and el is not root and "dimension" in el.tag.lower():
            scope = el
            break

    report: list[str] = []
    hits: dict[str, int] = {}
    for el in scope.iter():
        name = el.get("name")
        if name and name.casefold() in targets and "description" in el.attrib and "member" in el.tag.lower():
            it = targets[name.casefold()]
            old = el.get("description")
            el.set("description", it["after"])
            hits[name.casefold()] = hits.get(name.casefold(), 0) + 1
            report.append(f"ligne {it['line']} {name} : '{old}' -> '{it['after']}'")
    for key, it in targets.items():
        n = hits.get(key, 0)
        if n == 0:
            report.append(f"ATTENTION ligne {it['line']} {it['member']} : membre introuvable dans le XML")
        elif n > 1:
            report.append(f"ATTENTION ligne {it['line']} {it['member']} : {n} occurrences modifiees")
    tree.write(xml_out, encoding="utf-8", xml_declaration=True)
    return report
