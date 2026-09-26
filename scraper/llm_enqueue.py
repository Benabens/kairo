"""Enfiler un job LLM à la main ou depuis la CI (chantier LLM, point 7).

    uv run python llm_enqueue.py rescore --reason profile_changed
    uv run python llm_enqueue.py rescore --if-unscored           # CI : s'il reste du non scoré
    uv run python llm_enqueue.py rescore --space job --exclude-intern-titles
    uv run python llm_enqueue.py requirements --days 60
    uv run python llm_enqueue.py deadlines --limit 300
    uv run python llm_enqueue.py --list                          # jobs récents du propriétaire

Idempotent : un seul job ouvert (en attente / en cours) par utilisateur et par type ;
relancer ne crée rien de plus. Le backend est ROUTÉ (propriétaire → claude-cli,
consommé sur le Mac ; externe → sdk, worker CI). Aucun appel LLM ici : on enfile.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from dotenv import load_dotenv

from scoring import routing
from scoring.jobs import KINDS, JobQueue, SupabaseJobStore

ROOT = Path(__file__).resolve().parent


def count_unscored(client) -> int:
    res = (
        client.table("opportunity")
        .select("id", count="exact", head=True)
        .is_("score", "null")
        .neq("rule_action", "drop")
        .execute()
    )
    return int(res.count or 0)


def main() -> None:
    load_dotenv(ROOT / ".env")
    ap = argparse.ArgumentParser(description="Enfile un job LLM (aucun appel LLM ici).")
    ap.add_argument("kind", nargs="?", choices=list(KINDS))
    ap.add_argument("--user", default=None, help="email (défaut : le propriétaire)")
    ap.add_argument("--reason", default="manual")
    ap.add_argument("--space", choices=["internship", "job", "program"], default=None)
    ap.add_argument("--exclude-intern-titles", action="store_true")
    ap.add_argument("--max-stale", type=int, default=None)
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
    user = (args.user or routing.owner_email() or "").strip().lower()
    if not user:
        raise SystemExit(
            "propriétaire inconnu : pose KAIRO_OWNER_EMAIL (ou ALLOWED_EMAIL) ou --user"
        )

    if args.list:
        for job in queue.recent(user, limit=10):
            print(
                f"  {job.status:<8} {job.kind:<13} {job.backend:<10} tentatives {job.attempts:<2} "
                f"{(job.created_at.isoformat(timespec='minutes') if job.created_at else ''):<17} "
                f"{job.error or ''}"
            )
        return
    if not args.kind:
        ap.error("kind requis (rescore | requirements | deadlines) ou --list")

    payload: dict = {"reason": args.reason}
    if args.kind == "rescore":
        if args.if_unscored:
            n = count_unscored(client)
            if n == 0:
                print("Aucune offre sans score — rien à enfiler.")
                return
            payload["unscored"] = n
        if args.space:
            payload["space"] = args.space
        if args.exclude_intern_titles:
            payload["exclude_intern_titles"] = True
        if args.max_stale is not None:
            payload["max_stale"] = args.max_stale
    if args.kind == "requirements" and args.days is not None:
        payload["days"] = args.days
    if args.kind == "deadlines" and args.limit is not None:
        payload["limit"] = args.limit

    job = queue.enqueue(user, args.kind, payload)
    fresh = (
        job.payload.get("reason") == args.reason and job.attempts == 0 and job.status == "queued"
    )
    print(
        f"job {job.kind} pour {job.user_email} : {job.status} ({job.backend}) — "
        + ("enfilé." if fresh else "déjà ouvert, rien de nouveau.")
    )
    sys.stdout.flush()


if __name__ == "__main__":
    main()
