"""Ligne de commande : python -m osctl <commande> ...

  validate  : controle un fichier de changement (aucun appel OneStream)
  plan      : produit le plan JSON + rapport markdown (dry run hors ligne)
  run       : execute un plan dans OneStream en mode dry-run ou apply (ou --simulate)
  extract   : rafraichit le snapshot CSV d'une dimension depuis OneStream
  patch-xml : applique un plan de renommage sur un extract XML OneStream (voie manuelle)
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

from .changes import build_plan
from .client import OneStreamClient, OneStreamError
from .config import ROOT, change_type_config, load_dotenv, load_settings
from .runner import SimulatedClient, extract_snapshot, merge_logs, plan_markdown, run_markdown, run_plan
from .xmlpatch import patch_xml


def _git_commit() -> str:
    if os.environ.get("GITHUB_SHA"):
        return os.environ["GITHUB_SHA"]
    try:
        return subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True,
                                       stderr=subprocess.DEVNULL).strip()
    except Exception:
        return ""


def _actor() -> str:
    return os.environ.get("GITHUB_ACTOR") or os.environ.get("USERNAME") or os.environ.get("USER") or "inconnu"


def _summary(md: str) -> None:
    """Ecrit dans le resume du job GitHub Actions, sinon sur la sortie standard."""
    target = os.environ.get("GITHUB_STEP_SUMMARY")
    if target:
        with open(target, "a", encoding="utf-8") as fh:
            fh.write(md + "\n")
    else:
        print(md)


def _client(args, settings):
    if args.simulate:
        return SimulatedClient()
    return OneStreamClient.from_env(settings)


def main(argv: list[str] | None = None) -> int:
    load_dotenv()
    settings = load_settings()
    p = argparse.ArgumentParser(prog="osctl", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)

    for name in ("validate", "plan"):
        sp = sub.add_parser(name)
        sp.add_argument("--type", required=True, choices=list(settings["change_types"]))
        sp.add_argument("--file", help="CSV des changements (defaut : celui de config/settings.json)")
        sp.add_argument("--snapshot", help="CSV snapshot de la dimension (defaut : config)")
        sp.add_argument("--out", default="out/plan.json")

    sp = sub.add_parser("run")
    sp.add_argument("--plan", default="out/plan.json")
    sp.add_argument("--mode", required=True, choices=["dry-run", "apply"])
    sp.add_argument("--run-id", default=None)
    sp.add_argument("--reason", default="")
    sp.add_argument("--expect-plan-sha", default=None, help="refuse si le plan differe de celui du dry run")
    sp.add_argument("--logs-dir", default="logs")
    sp.add_argument("--simulate", action="store_true", help="aucun appel OneStream : simulation a partir du plan")

    sp = sub.add_parser("extract")
    sp.add_argument("--dimension", required=True, choices=list(settings["dimensions"]))
    sp.add_argument("--run-id", default=None)
    sp.add_argument("--out", default=None)

    sp = sub.add_parser("merge-logs", help="fusionne des journaux d'artefacts dans logs/")
    sp.add_argument("--src", required=True)
    sp.add_argument("--dest", default="logs")

    sp = sub.add_parser("patch-xml")
    sp.add_argument("--plan", default="out/plan.json")
    sp.add_argument("--xml", required=True)
    sp.add_argument("--out", required=True)

    args = p.parse_args(argv)

    try:
        if args.cmd in ("validate", "plan"):
            ct, dim = change_type_config(settings, args.type)
            file = Path(args.file or ROOT / ct["file"])
            snapshot = Path(args.snapshot) if args.snapshot else ROOT / dim["snapshot"]
            plan = build_plan(args.type, file, settings, snapshot, _git_commit(), _actor())
            md = plan_markdown(plan)
            if args.cmd == "plan":
                out = Path(args.out)
                out.parent.mkdir(parents=True, exist_ok=True)
                out.write_text(json.dumps(plan, ensure_ascii=False, indent=2), encoding="utf-8")
                out.with_suffix(".md").write_text(md, encoding="utf-8")
                print(f"Plan ecrit : {out} (empreinte {plan['plan_sha256']})")
                if os.environ.get("GITHUB_OUTPUT"):
                    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as fh:
                        fh.write(f"plan_sha256={plan['plan_sha256']}\n")
                        fh.write(f"actionable={sum(plan['summary'].get(k, 0) for k in ('would_update', 'would_create'))}\n")
            _summary(md)
            return 1 if plan["errors"] else 0

        if args.cmd == "run":
            plan = json.loads(Path(args.plan).read_text(encoding="utf-8"))
            run_id = args.run_id or os.environ.get("GITHUB_RUN_ID", "") + "-" + os.environ.get("GITHUB_RUN_ATTEMPT", "1")
            if run_id.startswith("-"):
                from datetime import datetime
                run_id = "local-" + datetime.now().strftime("%Y%m%d-%H%M%S")
            summary = run_plan(plan, _client(args, settings), settings, args.mode, run_id, _actor(),
                               args.reason, Path(args.logs_dir), args.expect_plan_sha)
            _summary(run_markdown(summary))
            print(f"Journal : {Path(args.logs_dir) / summary['log_file']}")
            return 1 if summary["failed"] else 0

        if args.cmd == "extract":
            dim = settings["dimensions"][args.dimension]
            run_id = args.run_id or "extract-" + os.environ.get("GITHUB_RUN_ID", "local")
            out = Path(args.out or ROOT / dim["snapshot"])
            n = extract_snapshot(_client(argparse.Namespace(simulate=False), settings), settings, args.dimension, run_id, out)
            print(f"{n} membres extraits dans {out}")
            return 0 if n else 1

        if args.cmd == "merge-logs":
            n = merge_logs(Path(args.src), Path(args.dest))
            print(f"{n} run(s) fusionne(s) dans {args.dest}")
            return 0

        if args.cmd == "patch-xml":
            plan = json.loads(Path(args.plan).read_text(encoding="utf-8"))
            for line in patch_xml(plan, Path(args.xml), Path(args.out)):
                print(line)
            print(f"XML ecrit : {args.out} -> a charger d'abord dans une application de test.")
            return 0
    except OneStreamError as exc:
        print(f"ERREUR OneStream : {exc}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
