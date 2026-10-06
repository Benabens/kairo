"""Pousse le `headline` de profile.yaml dans la table `profile` de Supabase.

    uv run python sync_profile_headline.py            # montre l'ancien et le nouveau, n'écrit rien
    uv run python sync_profile_headline.py --apply    # écrit

La table `profile` (éditée dans les Réglages de l'app) FAIT FOI sur le YAML
(`db.merge_profile_from_db`) : corriger le YAML seul ne change pas ce que le LLM
lit. Seul le headline est touché — jamais les mots-clés, exclusions ou
localisations édités dans l'app. Changer le headline change `score_version` :
toutes les notes deviennent « stale » pour rescore.py (voir rescore_all.sh).
"""

from __future__ import annotations

import argparse
from pathlib import Path

from dotenv import load_dotenv

import db
import personal
from ingest import load_profile

ROOT = Path(__file__).resolve().parent


def main() -> None:
    load_dotenv(ROOT / ".env")
    ap = argparse.ArgumentParser(description="headline profile.yaml → table profile")
    ap.add_argument("--apply", action="store_true", help="écrit (sinon aperçu seul)")
    args = ap.parse_args()
    new = " ".join(str(load_profile().get("headline", "")).split())
    if not new:
        raise SystemExit("profile.yaml : headline vide, rien à pousser.")
    client = db.get_client()
    rows = (
        client.table("profile")
        .select("id,headline")
        .eq("user_id", personal.user_of(client))
        .limit(1)
        .execute()
        .data
    )
    if not rows:
        raise SystemExit("table profile vide — lance d'abord ingest.py (seed).")
    old = " ".join(str(rows[0].get("headline") or "").split())
    print(f"Ancien : {old[:160]}{'…' if len(old) > 160 else ''}")
    print(f"Nouveau : {new[:160]}{'…' if len(new) > 160 else ''}")
    if old == new:
        print("Identiques — rien à faire.")
        return
    if not args.apply:
        print("Aperçu seul : ajoute --apply pour écrire.")
        return
    client.table("profile").update({"headline": new}).eq("id", rows[0]["id"]).execute()
    print(
        "Headline mis à jour dans la table profile — les scores existants sont désormais « stale »."
    )


if __name__ == "__main__":
    main()
