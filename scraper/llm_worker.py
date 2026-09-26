"""Worker de la file `llm_job` — un backend par worker, jamais l'autre.

    uv run python llm_worker.py --backend claude-cli --once   # Mac de Ben (LaunchAgent)
    uv run python llm_worker.py --backend sdk --once          # serveur (CI), inactif sans clé API

Prend les jobs `queued` / `waiting` de SON backend dont `run_after` est passé, un par un :
- vérifie que `backend_for(email du job)` correspond bien au worker (sinon `failed`, jamais
  exécuté : un job de tiers ne tourne jamais sur l'abonnement, un job de Ben jamais sur l'API) ;
- `sdk` : plafond mensuel vérifié AVANT (`QuotaExceeded` → `waiting`, reprise le mois suivant) ;
- backend indisponible (`BackendUnavailable`) → `waiting`, `run_after` = +30 min, aucune erreur ;
- exécute le script du `kind` (score / rescore / deadlines / requirements / apply_plan) en
  sous-processus avec `KAIRO_USER_EMAIL` et `KAIRO_LLM_JOB_ID` posés : le script route lui-même
  via `resolve_for_user()` et enregistre son usage (`llm_usage`) s'il est facturé ;
- `done` / `failed` avec `last_error`, `attempts` incrémenté (abandon après --max-attempts).
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

from dotenv import load_dotenv

import db
from scoring import llm, plans, routing

ROOT = Path(__file__).resolve().parent
RETRY_DELAY_MIN = 30
MAX_ATTEMPTS = 6

# kind → commande (les options viennent du payload, liste blanche par kind).
KINDS: dict[str, tuple[list[str], tuple[str, ...]]] = {
    "score": (["score.py"], ("limit",)),
    "rescore": (["rescore.py", "--limit", "0"], ("space", "max_stale", "confirm_mass_rescore")),
    "deadlines": (["deadlines_llm.py"], ("limit",)),
    "requirements": (["requirements.py"], ("days", "limit", "recheck", "ids")),
    "apply_plan": (["apply_plan.py"], ("opportunity", "queued", "force")),
}


def now() -> datetime:
    return datetime.now(UTC)


def command_for(kind: str, payload: dict) -> list[str]:
    base, allowed = KINDS[kind]
    cmd = [sys.executable, *base]
    for key in allowed:
        if key not in payload:
            continue
        flag = "--" + key.replace("_", "-")
        val = payload[key]
        if isinstance(val, bool):
            if val:
                cmd.append(flag)
        else:
            cmd += [flag, str(val)]
    return cmd


def pick_jobs(client, backend: str, limit: int) -> list[dict]:
    return (
        client.table("llm_job")
        .select("id,user_id,kind,payload,backend,status,attempts")
        .eq("backend", backend)
        .in_("status", ["queued", "waiting"])
        .lte("run_after", now().isoformat())
        .order("created_at")
        .limit(limit)
        .execute()
        .data
    )


def email_of(client, user_id: str) -> str | None:
    rows = client.table("kairo_users").select("email").eq("id", user_id).execute().data
    return rows[0]["email"] if rows else None


def _update(client, job_id: str, **fields) -> None:
    client.table("llm_job").update(fields).eq("id", job_id).execute()


def run_job(client, job: dict, backend: str, *, max_attempts: int = MAX_ATTEMPTS, log=print) -> str:
    """Exécute un job ; retourne le statut final (done / waiting / failed)."""
    job_id = job["id"]
    email = email_of(client, job["user_id"])
    wanted = routing.backend_for(email)
    if not email or wanted != backend:
        _update(
            client,
            job_id,
            status="failed",
            finished_at=now().isoformat(),
            last_error=(
                f"routage refusé : {email or 'utilisateur inconnu'} → {wanted}, worker {backend}"
            ),
        )
        log(f"  ✗ {job_id[:8]} refusé (utilisateur → {wanted}, worker {backend})")
        return "failed"
    if job["kind"] not in KINDS:
        _update(
            client,
            job_id,
            status="failed",
            finished_at=now().isoformat(),
            last_error=f"kind inconnu {job['kind']}",
        )
        return "failed"
    attempts = int(job.get("attempts") or 0) + 1
    try:
        route = routing.resolve_for_user(email, failure_mode="none")
        if route.backend == routing.SDK:
            payload = job.get("payload") or {}
            items = int(payload.get("limit") or payload.get("items") or 0)
            routing.check_quota(
                client,
                job["user_id"],
                estimated_usd=float(
                    payload.get("estimated_usd") or max(1, items) * plans.EST_USD_PER_OFFER
                ),
                kind=job["kind"],
                items=items,
            )
    except routing.BackendUnavailable as e:
        _update(
            client,
            job_id,
            status="waiting",
            run_after=(now() + timedelta(minutes=RETRY_DELAY_MIN)).isoformat(),
            last_error=str(e),
        )
        log(f"  · {job_id[:8]} attend ({e})")
        return "waiting"
    except routing.QuotaExceeded as e:
        nxt = (now().replace(day=1) + timedelta(days=32)).replace(
            day=1, hour=0, minute=0, second=0, microsecond=0
        )
        _update(client, job_id, status="waiting", run_after=nxt.isoformat(), last_error=str(e))
        log(f"  · {job_id[:8]} plafond atteint ({e}) — reprise {nxt:%Y-%m-%d}")
        return "waiting"
    except routing.RoutingError as e:
        _update(client, job_id, status="failed", finished_at=now().isoformat(), last_error=str(e))
        log(f"  ✗ {job_id[:8]} routage : {e}")
        return "failed"
    _update(
        client,
        job_id,
        status="running",
        attempts=attempts,
        started_at=now().isoformat(),
        last_error=None,
    )
    cmd = command_for(job["kind"], job.get("payload") or {})
    env = dict(
        os.environ, KAIRO_USER_EMAIL=email, KAIRO_LLM_JOB_ID=job_id, KAIRO_LLM_KIND=job["kind"]
    )
    log(f"  ▶ {job_id[:8]} {job['kind']} ({email}, {backend}) : {' '.join(cmd[1:])}")
    try:
        res = subprocess.run(
            cmd, cwd=ROOT, env=env, capture_output=True, text=True, timeout=6 * 3600
        )
    except subprocess.TimeoutExpired:
        _update(
            client, job_id, status="failed", finished_at=now().isoformat(), last_error="timeout 6 h"
        )
        return "failed"
    tail = (res.stdout + res.stderr)[-1500:]
    if res.returncode == 0:
        _update(client, job_id, status="done", finished_at=now().isoformat(), last_error=None)
        log(f"  ✓ {job_id[:8]} terminé")
        return "done"
    if attempts >= max_attempts:
        _update(
            client,
            job_id,
            status="failed",
            finished_at=now().isoformat(),
            last_error=f"exit {res.returncode} après {attempts} tentatives : {tail[-400:]}",
        )
        log(f"  ✗ {job_id[:8]} abandonné (exit {res.returncode})")
        return "failed"
    _update(
        client,
        job_id,
        status="waiting",
        run_after=(now() + timedelta(minutes=RETRY_DELAY_MIN)).isoformat(),
        last_error=f"exit {res.returncode} : {tail[-400:]}",
    )
    log(
        f"  · {job_id[:8]} en échec (exit {res.returncode}) — "
        f"nouvelle tentative dans {RETRY_DELAY_MIN} min"
    )
    return "waiting"


def main() -> None:
    load_dotenv(ROOT / ".env")
    ap = argparse.ArgumentParser(description="Worker de la file llm_job (un backend par worker).")
    ap.add_argument("--backend", required=True, choices=list(routing.BACKENDS))
    ap.add_argument("--once", action="store_true", help="une passe puis sortie (LaunchAgent / CI)")
    ap.add_argument("--limit", type=int, default=20, help="jobs par passe")
    args = ap.parse_args()
    if args.backend == routing.SDK and not os.environ.get("ANTHROPIC_API_KEY"):
        print("Worker sdk inactif : ANTHROPIC_API_KEY absente (aucun appel payant).")
        return
    if not routing.owner_email():
        # Fail closed : sans propriétaire connu, impossible de garantir le routage.
        raise SystemExit("ALLOWED_EMAIL manquant (scraper/.env ou app/.env.local) — worker refusé.")
    client = db.get_client()
    jobs = pick_jobs(client, args.backend, args.limit)
    print(
        f"▸ worker {args.backend} — {len(jobs)} job(s) à traiter · "
        f"propriétaire {routing.owner_email() or '(non défini)'} · modèle {llm.default_model()}"
    )
    for job in jobs:
        run_job(client, job, args.backend)
    print("Terminé.")


if __name__ == "__main__":
    main()
