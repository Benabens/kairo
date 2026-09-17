"""Remet à 0 le score des offres ÉCARTÉES par les règles qui en gardent un.

    uv run python reset_dropped_scores.py --dry-run   # liste, aucune écriture
    uv run python reset_dropped_scores.py             # remet à 0 (raison « [écarté par règles] … »)

Une offre `rule_action = drop` doit avoir score 0 : c'est ce que l'app appelle
« écartée » (masquée par le filtre « Pertinents », visible sous « Tous »).
Historiquement, `db._merge` gardait le score existant quand une offre déjà
notée se faisait re-DROPper par une règle (ex. « Senior » ajouté aux termes de
séniorité) — y compris un score de REPLI heuristique, affiché « provisoire »
au milieu des pertinentes. Ce script rattrape ces lignes :

- seules les offres `rule_action = drop` à score > 0 sont concernées ;
- les règles sont RE-APPLIQUÉES (profil courant) : une offre que les règles
  ne dropperaient plus aujourd'hui est laissée telle quelle et signalée ;
- la raison devient « [écarté par règles] <raisons des règles> · ancien score
  N remis à 0 le <date> » (trace lisible, rien de perdu), score_version vidé ;
- aucune suppression, aucun autre champ touché.
"""

from __future__ import annotations

import argparse
from datetime import UTC, datetime
from pathlib import Path

from dotenv import load_dotenv

import db
from ingest import load_profile
from scoring import rules

ROOT = Path(__file__).resolve().parent
_SELECT = "id,title,company,location,kind,score,score_reason,score_version,rule_flags"


def fetch_scored_drops(client) -> list[dict]:
    return (
        client.table("opportunity")
        .select(_SELECT)
        .eq("rule_action", "drop")
        .gt("score", 0)
        .order("score", desc=True)
        .execute()
        .data
    )


def reset_reason(row: dict, res: rules.RuleResult, today: str) -> str:
    heuristic = str(row.get("score_reason") or "").startswith("[heuristique]")
    kind = "heuristique" if heuristic else "LLM"
    return (
        "[écarté par règles] "
        + "; ".join(res.reasons)
        + f" · ancien score {row['score']} ({kind}) remis à 0 le {today}"
    )


def main() -> None:
    load_dotenv(ROOT / ".env")
    ap = argparse.ArgumentParser(description="Score 0 pour les offres écartées par les règles.")
    ap.add_argument("--dry-run", action="store_true", help="liste seulement, aucune écriture")
    args = ap.parse_args()

    client = db.get_client()
    profile = db.merge_profile_from_db(client, load_profile())
    rows = fetch_scored_drops(client)
    print(f"▸ {len(rows)} offre(s) écartée(s) (rule_action = drop) avec un score > 0")
    if not rows:
        return
    today = datetime.now(UTC).date().isoformat()
    done = skipped = 0
    for row in rows:
        res = rules.apply_rules(row, profile)
        title = " ".join((row.get("title") or "").split())[:52]
        if res.action != rules.DROP:
            skipped += 1
            print(f"  ⚠ laissée : {row['score']:>3}  {title:<52}  les règles ne l'écartent plus")
            continue
        reason = reset_reason(row, res, today)
        print(f"  {row['score']:>3} → 0  {title:<52}  {'; '.join(res.reasons)}")
        if not args.dry_run:
            (
                client.table("opportunity")
                .update({"score": 0, "score_reason": reason, "score_version": None})
                .eq("id", row["id"])
                .eq("rule_action", "drop")
                .execute()
            )
            done += 1
    if args.dry_run:
        print(
            f"--dry-run : {len(rows) - skipped} à remettre à 0, {skipped} laissée(s). "
            "Aucune écriture."
        )
    else:
        print(f"Terminé : {done} remise(s) à 0, {skipped} laissée(s).")
        still = (
            client.table("opportunity")
            .select("id", count="exact", head=True)
            .eq("rule_action", "drop")
            .gt("score", 0)
            .execute()
            .count
        )
        print(f"Reste en base : {still} offre(s) écartée(s) à score > 0.")


if __name__ == "__main__":
    main()
