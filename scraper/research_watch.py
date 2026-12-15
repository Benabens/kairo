"""Garde-fou de la lecture des programmes de recherche : alerte quand elle ne se fait plus.

Du 02/11 au 15/12/2026, `research_programs.py sync` n'a enfilé aucun job `research_read`
(il sautait avec exit 0, étape tolérée) et personne n'a été prévenu. Cette étape, jouée par le
scan quotidien juste après `sync`, regarde l'état et alerte (Sentry `kairo-workers`, via
`ops_sentry`) dans deux cas :

  * des pages attendent une lecture ET aucun job `research_read` n'a abouti (`done`) depuis N
    jours (ou jamais) — l'enfilement ou la lecture ne marche plus ;
  * un job `research_read` reste ouvert (queued / waiting / running) depuis plus de N jours —
    le worker claude-cli du Mac est éteint ou bloqué.

N = 3 par défaut (`KAIRO_RESEARCH_READ_ALERT_DAYS`). Rien à lire et aucun job coincé : silence.
Un job ouvert depuis moins de N jours est une lecture en route : la règle « pas de lecture »
se tait jusque-là. Lecture seule de `llm_job` (service_role), aucune migration.

    uv run python research_watch.py     # étape du scan quotidien (cron.py)
"""

from __future__ import annotations

import os
import sys
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path

from dotenv import load_dotenv

import ops_sentry

JOB_KIND = "research_read"
OPEN_STATUSES = ["queued", "waiting", "running"]
DEFAULT_DAYS = 3
ENV_DAYS = "KAIRO_RESEARCH_READ_ALERT_DAYS"

Alert = Callable[..., bool]


def alert_days() -> int:
    try:
        days = int(os.environ.get(ENV_DAYS, ""))
    except ValueError:
        return DEFAULT_DAYS
    return days if days > 0 else DEFAULT_DAYS


def _when(value: str) -> datetime:
    return datetime.fromisoformat(str(value).replace("Z", "+00:00"))


def _oldest_open(client) -> dict | None:
    rows = (
        client.table("llm_job")
        .select("status,created_at")
        .eq("kind", JOB_KIND)
        .in_("status", OPEN_STATUSES)
        .order("created_at")
        .limit(1)
        .execute()
        .data
    )
    return rows[0] if rows else None


def _last_done(client) -> datetime | None:
    rows = (
        client.table("llm_job")
        .select("finished_at")
        .eq("kind", JOB_KIND)
        .eq("status", "done")
        .order("finished_at", desc=True)
        .limit(1)
        .execute()
        .data
    )
    return _when(rows[0]["finished_at"]) if rows and rows[0].get("finished_at") else None


def watch(
    client,
    *,
    pending: list[dict],
    now: datetime,
    days: int = DEFAULT_DAYS,
    alert: Alert = ops_sentry.alert,
    log=print,
) -> str:
    """`ok`, `stuck` (job ouvert trop longtemps) ou `no-read` (pages en attente, rien lu depuis
    N jours). Chaque cas alerte une fois par passe, avec ce qu'il faut vérifier."""
    limit = timedelta(days=days)
    opened = _oldest_open(client)
    if opened and now - _when(opened["created_at"]) > limit:
        age = (now - _when(opened["created_at"])).days
        log(f"  ⚠ lecture des programmes : un job reste {opened['status']} depuis {age} jour(s)")
        alert(
            f"Lecture des programmes de recherche bloquée : un job {JOB_KIND} est "
            f"{opened['status']} depuis {age} jour(s) (seuil {days}). À faire : vérifier que le "
            "worker claude-cli du Mac tourne (`com.ben.kairo-llm-worker`) et ses journaux.",
            fingerprint=["research-read-stuck"],
        )
        return "stuck"
    if not pending or opened:
        return "ok"  # rien à lire, ou une lecture en route (la règle « bloqué » prend le relais)
    last = _last_done(client)
    if last is not None and now - last <= limit:
        return "ok"
    since = "jamais" if last is None else f"depuis le {last:%d/%m/%Y}"
    log(f"  ⚠ lecture des programmes : {len(pending)} page(s) en attente, aucune lecture {since}")
    alert(
        f"Lecture des programmes de recherche à l'arrêt : {len(pending)} page(s) attendent et "
        f"aucun job {JOB_KIND} n'a abouti {since} (seuil {days} jours). À faire : vérifier "
        "l'enfilement (`research_programs.py enqueue` : propriétaire connu de la base, "
        "`kairo_owner_id`) puis le worker claude-cli du Mac.",
        fingerprint=["research-read-silent"],
    )
    return "no-read"


def main() -> int:
    import db
    import research_programs

    load_dotenv(Path(__file__).resolve().parent / ".env")
    client = db.get_client()
    pending = research_programs.fetch_pending(client)
    verdict = watch(client, pending=pending, now=datetime.now(UTC), days=alert_days())
    print(f"Garde de la lecture des programmes : {verdict} ({len(pending)} page(s) en attente).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
