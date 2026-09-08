"""Rattrapage : note les offres en base restées SANS score (runs 'none').

    uv run python rescore.py                 # backend auto
    uv run python rescore.py --backend sdk   # CI (après le step Scoring)
    uv run python rescore.py --limit 100

Une offre ingérée pendant une période sans LLM (score NULL) n'est pas garantie
de réapparaître dans un scrape ultérieur (fenêtre hours_old, annonce délistée) :
ce script la note directement depuis la base. Sans backend LLM réel disponible,
il ne fait RIEN — jamais de score inventé.
"""

from __future__ import annotations

import argparse

import db
from ingest import KIND_ALIASES, NON_CORRECTABLE_KINDS, SPACE_BY_KIND, load_profile
from scoring import llm
from scoring.version import build_score_version

_BATCH = 20
_PAGE = 200


def main() -> None:
    ap = argparse.ArgumentParser(description="Score les offres en base sans score.")
    ap.add_argument("--backend", default="auto", choices=["auto", "sdk", "claude-cli"])
    ap.add_argument("--model", default=llm.DEFAULT_MODEL)
    ap.add_argument("--limit", type=int, default=400, help="max d'offres par run")
    args = ap.parse_args()

    client = db.get_client()
    # failure_mode='none' : un échec LLM laisse la ligne NULL (retentée plus tard).
    llm_client, notes = llm.resolve_client(args.backend, args.model, failure_mode="none")
    for n in notes:
        print(f"· {n}")
    if isinstance(llm_client, llm.MockClient):
        print("Aucun backend LLM réel disponible → rien à faire (aucun score inventé).")
        return

    profile = db.merge_profile_from_db(client, load_profile())
    score_version = build_score_version(profile, args.model, "llm")

    rows: list[dict] = []
    while len(rows) < args.limit:
        page = (
            client.table("opportunity")
            .select("id,title,company,location,kind,description,score_version")
            .or_(f"score.is.null,score_version.is.null,score_version.neq.{score_version}")
            .neq("rule_action", "drop")
            .order("scraped_at", desc=True)
            .range(len(rows), min(len(rows) + _PAGE, args.limit) - 1)
            .execute()
            .data
        )
        rows.extend(page)
        if len(page) < _PAGE:
            break
    if not rows:
        print("Aucune offre sans score en base — rien à rattraper.")
        return

    print(f"▸ rescore : {len(rows)} offre(s) sans score, backend {llm_client.mode}")
    updated = 0
    for i in range(0, len(rows), _BATCH):
        batch = rows[i : i + _BATCH]
        scored = llm_client.score_batch(profile, batch, [[] for _ in batch])
        for row, sc in zip(batch, scored, strict=True):
            if sc is None:
                continue  # échec LLM : la ligne reste NULL, retentée au prochain run
            original = (row.get("kind") or "").strip()
            kind_raw = original if original in NON_CORRECTABLE_KINDS else (sc.kind or original)
            kind = KIND_ALIASES.get(kind_raw, kind_raw) or original
            client.table("opportunity").update({
                "score": sc.score,
                "score_reason": sc.reason,
                "score_version": score_version,
                "kind": kind,
                "space": SPACE_BY_KIND.get(kind, "program"),
            }).eq("id", row["id"]).execute()
            updated += 1
        print(f"  lot {i // _BATCH + 1}/{(len(rows) + _BATCH - 1) // _BATCH} — {updated} notée(s)")

    st = llm_client.stats
    print(f"Terminé : {updated}/{len(rows)} notées, coût ${st.cost_usd:.4f}"
          + (f", {st.skipped_batches} lot(s) laissés sans score" if st.skipped_batches else ""))
    for e in st.errors[:3]:
        print(f"  ⚠ {e}")


if __name__ == "__main__":
    main()
