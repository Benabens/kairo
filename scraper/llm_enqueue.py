"""Enfiler un job LLM à la main ou depuis la CI (chantier backend LLM, point 7).

    uv run python llm_enqueue.py rescore --reason profile_changed
    uv run python llm_enqueue.py rescore --if-unscored           # CI : s'il reste du non scoré
    uv run python llm_enqueue.py rescore --space job --confirm-mass-rescore --max-stale 1500
    uv run python llm_enqueue.py requirements --days 60
    uv run python llm_enqueue.py deadlines --limit 300
    uv run python llm_enqueue.py --list                          # jobs récents du propriétaire

Idempotent : un seul job ouvert (en attente / en cours) par utilisateur et par type ;
relancer ne crée rien de plus. Le backend est ROUTÉ (`routing.backend_for` : propriétaire
→ claude-cli, consommé sur le Mac par `llm_worker.py --backend claude-cli` ; externe →
sdk, worker CI). Les options du payload sont celles que `llm_worker.command_for`
accepte (liste blanche par type). Aucun appel LLM ici : on enfile.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

import personal
from scoring import routing
from scoring.jobs import JOB_KINDS, JobQueue, SupabaseJobStore

ROOT = Path(__file__).resolve().parent


def count_unscored(client: Any) -> int:
    res = (
        client.table(personal.VIEW)
        .select("id", count="exact", head=True)
        .is_("score", "null")
        .or_(personal.NOT_DROPPED)
        .execute()
    )
    return int(res.count or 0)


def build_payload(args: argparse.Namespace, unscored: int | None = None) -> dict:
    """Options du job — uniquement celles de la liste blanche de llm_worker.command_for."""
    payload: dict = {"reason": args.reason}
    if unscored is not None:
        payload["unscored"] = unscored
    if args.kind == "rescore":
        if args.space:
            payload["space"] = args.space
        if args.max_stale is not None:
            payload["max_stale"] = args.max_stale
        if args.confirm_mass_rescore:
            payload["confirm_mass_rescore"] = True
    elif args.kind == "requirements":
        if args.days is not None:
            payload["days"] = args.days
        if args.limit is not None:
            payload["limit"] = args.limit
    elif args.kind == "deadlines" and args.limit is not None:
        payload["limit"] = args.limit
    return payload


def main() -> None:
    load_dotenv(ROOT / ".env")
    ap = argparse.ArgumentParser(description="Enfile un job LLM (aucun appel LLM ici).")
    ap.add_argument("kind", nargs="?", choices=[k for k in JOB_KINDS if k != "apply_plan"])
    ap.add_argument("--user", default=None, help="email (défaut : le propriétaire)")
    ap.add_argument("--reason", default="manual")
    ap.add_argument("--space", choices=["internship", "job", "program"], default=None)
    ap.add_argument("--max-stale", type=int, default=None)
    ap.add_argument("--confirm-mass-rescore", action="store_true")
    ap.add_argument("--days", type=int, default=None)
    ap.add_argument("--limit", type=int, default=None)
    ap.add_argument(
        "--if-unscored",
        action="store_true",
        help="rescore : n'enfile que s'il reste des offres sans score (CI après ingestion)",
    )
    ap.add_argument("--list", action="store_true", help="jobs récents, sans rien enfiler")
    args = ap.parse_args()

    import db

    client = db.get_client()
    queue = JobQueue(SupabaseJobStore(client))
    # Configuration manquante = enfilement SAUTÉ avec un message, jamais un run rouge
    # (la CI appelle ce script après l'ingestion : les offres restent NULL, rattrapées
    # par nightly_update.sh) — exit 0.
    email = (args.user or "").strip().lower()
    if email:
        user_id = routing.user_id_for(client, email)
        if not user_id:
            print(f"utilisateur {email} inconnu dans auth.users (vue kairo_users) — sauté.")
            return
        backend = routing.backend_for(email)
    else:
        # Le propriétaire, tel que le dit la base : Railway n'a pas ALLOWED_EMAIL.
        user_id, why = routing.owner_for_enqueue(client)
        if not user_id:
            print(f"{why} Rien à faire.")
            return
        email, backend = "le propriétaire", routing.CLI

    if args.list:
        for job in queue.recent(user_id, limit=10):
            when = job.created_at.isoformat(timespec="minutes") if job.created_at else ""
            print(
                f"  {job.status:<8} {job.kind:<13} {job.backend:<10} tentatives {job.attempts:<2} "
                f"{when:<17} {job.last_error or ''}"
            )
        return
    if not args.kind:
        ap.error("kind requis (score | rescore | deadlines | requirements) ou --list")

    unscored: int | None = None
    if args.kind == "rescore" and args.if_unscored:
        unscored = count_unscored(client)
        if unscored == 0:
            print("Aucune offre sans score — rien à enfiler.")
            return
    payload = build_payload(args, unscored)
    job, created = queue.enqueue_or_existing(user_id, args.kind, payload, backend=backend)
    print(
        f"job {job.kind} pour {email} : {job.status} ({job.backend}) — "
        + ("enfilé." if created else "déjà ouvert, rien de nouveau.")
    )
    sys.stdout.flush()


if __name__ == "__main__":
    main()
