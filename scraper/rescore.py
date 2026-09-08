"""Rattrapage / re-scoring des offres en base, sous plafond de coût LLM.

    uv run python rescore.py                         # backend auto, plafonds par défaut
    uv run python rescore.py --backend sdk           # CI (après le step Scoring)
    uv run python rescore.py --dry-run               # plan + coût estimé, aucun appel
    uv run python rescore.py --confirm-mass-rescore  # renote TOUT l'ancien profil (coûteux)

Deux populations, traitées dans cet ordre :

1. offres SANS score (run CI sans clé, quota atteint) — rattrapage prioritaire,
   plafonné par --limit (KAIRO_MAX_NEW_SCORES, 400 par défaut) ;
2. offres notées avec une ANCIENNE stratégie (mots-clés changés dans Réglages,
   prompt ou modèle modifié) — re-scoring plafonné par --max-stale
   (KAIRO_MAX_RESCORE_STALE, 100 par défaut). Changer un mot-clé ne relance
   plus ~900 offres d'un coup : le rattrapage est progressif, run après run.
   Tout renoter d'un coup exige --confirm-mass-rescore (input `mass_rescore`
   du workflow) ; le coût estimé est affiché avant tout appel.

Sans backend LLM réel disponible, le script ne fait RIEN — jamais de score inventé.
"""

from __future__ import annotations

import argparse
import os
from collections.abc import Callable

import db
from ingest import KIND_ALIASES, NON_CORRECTABLE_KINDS, SPACE_BY_KIND, load_profile
from scoring import llm
from scoring.version import build_score_version

_BATCH = 20
_PAGE = 200
_SELECT = "id,title,company,location,kind,description,score,score_version"
# Ordre de grandeur par offre (prompt compact + JSON de sortie) pour l'estimation.
_EST_IN_TOKENS, _EST_OUT_TOKENS = 260, 60


def estimate_cost_usd(n_offers: int, model: str) -> float:
    """Coût LLM approximatif (USD) pour noter `n_offers` offres avec `model`."""
    price_in, price_out = llm._price_for(model)
    return n_offers * (_EST_IN_TOKENS * price_in + _EST_OUT_TOKENS * price_out) / 1e6


def plan_rescore(
    unscored: list[dict],
    stale: list[dict],
    max_unscored: int,
    max_stale: int,
    confirm_mass: bool,
) -> tuple[list[dict], list[str]]:
    """Borne les deux populations ; retourne (offres à noter, notes explicatives).

    Les offres sans score passent d'abord (0 = illimité). Les offres à ancienne
    stratégie sont plafonnées à `max_stale` sauf confirmation explicite.
    """
    notes: list[str] = []
    if max_unscored > 0 and len(unscored) > max_unscored:
        notes.append(
            f"{len(unscored) - max_unscored} offre(s) sans score différée(s) "
            f"(plafond {max_unscored} par run)"
        )
        unscored = unscored[:max_unscored]
    if stale and not confirm_mass and len(stale) > max_stale:
        notes.append(
            f"{len(stale)} offre(s) notée(s) avec une ancienne stratégie : re-scoring "
            f"plafonné à {max_stale} par run — relance avec --confirm-mass-rescore "
            "pour tout renoter d'un coup"
        )
        stale = stale[:max_stale]
    return unscored + stale, notes


def _fetch(build: Callable[[], object], limit: int) -> list[dict]:
    """Pagine une requête PostgREST jusqu'à `limit` lignes (0 = tout)."""
    rows: list[dict] = []
    while limit <= 0 or len(rows) < limit:
        hi = len(rows) + _PAGE - 1 if limit <= 0 else min(len(rows) + _PAGE, limit) - 1
        page = build().range(len(rows), hi).execute().data  # type: ignore[attr-defined]
        rows.extend(page)
        if len(page) < _PAGE:
            break
    return rows


def fetch_candidates(
    client, score_version: str, max_unscored: int, max_stale: int, confirm_mass: bool
) -> tuple[list[dict], list[dict]]:
    """(sans score, à ancienne stratégie) — hors offres écartées par les règles."""

    def base():
        return (
            client.table("opportunity")
            .select(_SELECT)
            .neq("rule_action", "drop")
            .order("scraped_at", desc=True)
        )

    def unscored_q():
        return base().is_("score", "null")

    def stale_q():
        return base().not_.is_("score", "null").or_(
            f"score_version.is.null,score_version.neq.{score_version}"
        )

    unscored = _fetch(unscored_q, max_unscored)
    # On lit les « stale » au-delà du plafond pour annoncer le retard réel,
    # borné pour ne pas télécharger toute la base sans confirmation.
    stale = _fetch(stale_q, 0 if confirm_mass else max(max_stale * 5, 500))
    return unscored, stale


def main() -> None:
    ap = argparse.ArgumentParser(
        description="Note les offres en base sans score ou notées avec une ancienne stratégie."
    )
    ap.add_argument("--backend", default="auto", choices=["auto", "sdk", "claude-cli"])
    ap.add_argument("--model", default=llm.DEFAULT_MODEL)
    ap.add_argument(
        "--limit",
        type=int,
        default=int(os.environ.get("KAIRO_MAX_NEW_SCORES") or 400),
        help="max d'offres SANS score notées par run (KAIRO_MAX_NEW_SCORES ; 0 = illimité)",
    )
    ap.add_argument(
        "--max-stale",
        type=int,
        default=int(os.environ.get("KAIRO_MAX_RESCORE_STALE") or 100),
        help="max d'offres à ANCIENNE stratégie renotées par run (KAIRO_MAX_RESCORE_STALE)",
    )
    ap.add_argument(
        "--confirm-mass-rescore",
        action="store_true",
        help="lève le plafond --max-stale : renote TOUTES les offres à ancienne stratégie",
    )
    ap.add_argument(
        "--dry-run", action="store_true", help="plan + coût estimé, aucun appel LLM ni écriture"
    )
    args = ap.parse_args()

    client = db.get_client()
    profile = db.merge_profile_from_db(client, load_profile())
    score_version = build_score_version(profile, args.model, "llm")

    unscored, stale = fetch_candidates(
        client, score_version, args.limit, args.max_stale, args.confirm_mass_rescore
    )
    rows, notes = plan_rescore(
        unscored, stale, args.limit, args.max_stale, args.confirm_mass_rescore
    )
    print(
        f"▸ rescore : {len(unscored)} sans score, {len(stale)} à ancienne stratégie "
        f"→ {len(rows)} à noter ce run "
        f"(≈ ${estimate_cost_usd(len(rows), args.model):.2f} avec {args.model})"
    )
    for n in notes:
        print(f"  · {n}")
    if not rows:
        print("Rien à noter — rien à faire.")
        return
    if args.dry_run:
        print("--dry-run : aucun appel LLM, aucune écriture.")
        return

    # failure_mode='none' : un échec LLM laisse la ligne en l'état (retentée plus tard).
    llm_client, llm_notes = llm.resolve_client(args.backend, args.model, failure_mode="none")
    for n in llm_notes:
        print(f"· {n}")
    if isinstance(llm_client, llm.MockClient):
        print("Aucun backend LLM réel disponible → rien à faire (aucun score inventé).")
        return

    print(f"▸ backend {llm_client.mode}")
    updated = 0
    for i in range(0, len(rows), _BATCH):
        batch = rows[i : i + _BATCH]
        scored = llm_client.score_batch(profile, batch, [[] for _ in batch])
        for row, sc in zip(batch, scored, strict=True):
            if sc is None:
                continue  # échec LLM : la ligne reste telle quelle, retentée au prochain run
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
