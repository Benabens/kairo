"""Worker de la file `llm_job` — un backend par worker, jamais l'autre.

    uv run python llm_worker.py --backend claude-cli --once   # Mac de Ben (LaunchAgent)
    uv run python llm_worker.py --backend sdk --once          # serveur (CI), inactif sans clé API

Prend les jobs `queued` / `waiting` de SON backend dont `run_after` est passé, un par un :
- vérifie que `backend_for(email du job)` correspond bien au worker (sinon `failed`, jamais
  exécuté : un job de tiers ne tourne jamais sur l'abonnement, un job de Ben jamais sur l'API) ;
- `sdk` : plafond global, plafond du compte et quota du plan vérifiés AVANT (`QuotaExceeded`
  → `waiting`, reprise le lendemain ou le mois suivant selon le quota) ;
- backend indisponible (`BackendUnavailable`) → `waiting`, `run_after` = +30 min, aucune erreur ;
- exécute le script du `kind` (score / rescore / deadlines / requirements / apply_plan) en
  sous-processus avec `KAIRO_USER_EMAIL` et `KAIRO_LLM_JOB_ID` posés : le script route lui-même
  via `resolve_for_user()` et enregistre son usage (`llm_usage`) s'il est facturé ;
- `done` / `failed` avec `last_error`, `attempts` incrémenté (abandon après --max-attempts) ;
- chantier backend LLM (018) : chaque passe écrit un JSON d'usage (`--usage-json`) cumulé
  dans `llm_job.usage` / `llm_job.progress` (Réglages : « N offres à renoter · état · backend ·
  tokens ») ; un job `rescore` enchaîne des passes bornées jusqu'à « Rien à noter » ; un job
  sdk tourne en mode lot (Message Batches, `KAIRO_LLM_BATCH_MODE=1`, reprise via `llm_job.batch`) ;
  le worker se signe (`worker` = hôte:pid).
"""

from __future__ import annotations

import argparse
import json
import os
import socket
import subprocess
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

from dotenv import load_dotenv

import db
from scoring import llm, plans, routing
from scoring.jobs import accumulate_usage, advance_progress

ROOT = Path(__file__).resolve().parent
USAGE_DIR = ROOT / "output" / "usage"
RETRY_DELAY_MIN = 30
MAX_ATTEMPTS = 6
# Plafond global atteint : délai avant de revérifier (le plafond peut avoir été relevé).
GLOBAL_CAP_RETRY_H = 6
# Passes d'un job rescore avant de le remettre en attente (backlog immense, limite d'usage…).
MAX_PASSES = 40
# Scripts qui écrivent un JSON d'usage (--usage-json) ; score.py / apply_plan.py non.
USAGE_KINDS: tuple[str, ...] = ("rescore", "deadlines", "requirements")

# kind → commande (les options viennent du payload, liste blanche par kind).
KINDS: dict[str, tuple[list[str], tuple[str, ...]]] = {
    "score": (["score.py"], ("limit",)),
    "rescore": (["rescore.py", "--limit", "0"], ("space", "max_stale", "confirm_mass_rescore")),
    "deadlines": (["deadlines_llm.py"], ("limit",)),
    "requirements": (["requirements.py"], ("days", "limit", "recheck", "ids")),
    "apply_plan": (["apply_plan.py"], ("opportunity", "queued", "force")),
}


# Types réservés au propriétaire : ils travaillent sur le scan du jour ou sur tout le
# catalogue, pas pour le compte du job. `score` écrit le fichier que l'ingestion lit ensuite
# au nom de Ben : exécuté pour un autre compte, il réécrirait SES notes avec le profil de ce
# compte. Même règle que la RPC llm_job_enqueue (032) — ici pour un job écrit autrement.
OWNER_ONLY_KINDS: tuple[str, ...] = ("score", "deadlines", "requirements", "apply_plan")


def now() -> datetime:
    return datetime.now(UTC)


def command_for(kind: str, payload: dict, usage_path: Path | None = None) -> list[str]:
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
    if usage_path is not None and kind in USAGE_KINDS:
        cmd += ["--usage-json", str(usage_path)]
    return cmd


def _read_usage(path: Path | None) -> dict | None:
    if path is None or not path.exists():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    return data if isinstance(data, dict) else None


def pick_jobs(client, backend: str, limit: int) -> list[dict]:
    return (
        client.table("llm_job")
        .select("id,user_id,kind,payload,backend,status,attempts,progress,usage")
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


def _claim(client, job_id: str, **fields) -> bool:
    """Réclamation ATOMIQUE : `UPDATE … WHERE id = … AND status IN (queued, waiting)` — si un
    autre consommateur (LaunchAgent toutes les 30 min, nightly_update.sh) l'a pris entre la
    lecture et ici, aucune ligne ne bouge et le job n'est pas exécuté deux fois."""
    data = (
        client.table("llm_job")
        .update(fields)
        .eq("id", job_id)
        .in_("status", ["queued", "waiting"])
        .execute()
        .data
    )
    return bool(data)


def run_job(client, job: dict, backend: str, *, max_attempts: int = MAX_ATTEMPTS, log=print) -> str:
    """Exécute un job ; retourne le statut final (done / waiting / failed / skipped)."""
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
    if job["kind"] in OWNER_ONLY_KINDS and not routing.is_owner(email):
        _update(
            client,
            job_id,
            status="failed",
            finished_at=now().isoformat(),
            last_error=f"type de job réservé au propriétaire ({job['kind']})",
        )
        log(f"  ✗ {job_id[:8]} refusé ({job['kind']} : réservé au propriétaire)")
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
                    payload.get("estimated_usd")
                    or plans.estimate_usd(job["kind"], items, batch=job["kind"] in USAGE_KINDS)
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
    except routing.GlobalCapReached as e:
        # Ben peut relever KAIRO_SPEND_CAP_USD en cours de mois : on revérifie régulièrement.
        nxt = min(e.retry_at or now(), now() + timedelta(hours=GLOBAL_CAP_RETRY_H))
        _update(client, job_id, status="waiting", run_after=nxt.isoformat(), last_error=str(e))
        log(f"  ‼ {job_id[:8]} {e} — aucun appel payant, nouvel essai {nxt:%Y-%m-%d %H:%M}")
        return "waiting"
    except routing.QuotaExceeded as e:
        nxt = e.retry_at or routing.next_period_start("month")
        _update(client, job_id, status="waiting", run_after=nxt.isoformat(), last_error=str(e))
        log(f"  · {job_id[:8]} plafond atteint ({e}) — reprise {nxt:%Y-%m-%d}")
        return "waiting"
    except routing.RoutingError as e:
        _update(client, job_id, status="failed", finished_at=now().isoformat(), last_error=str(e))
        log(f"  ✗ {job_id[:8]} routage : {e}")
        return "failed"
    if not _claim(
        client,
        job_id,
        status="running",
        attempts=attempts,
        started_at=now().isoformat(),
        last_error=None,
        worker=f"{socket.gethostname()}:{os.getpid()}",
    ):
        log(f"  · {job_id[:8]} déjà pris par un autre worker — ignoré")
        return "skipped"
    env = dict(
        os.environ,
        KAIRO_USER_EMAIL=email,
        KAIRO_LLM_JOB_ID=job_id,
        KAIRO_LLM_KIND=job["kind"],
        # sdk : Message Batches (moitié prix, reprise via llm_job.batch) ; CLI : appels directs.
        KAIRO_LLM_BATCH_MODE="1" if backend == routing.SDK else "0",
    )
    env.pop("KAIRO_LLM_BACKEND", None)  # le backend découle de l'utilisateur, jamais de l'env
    progress = dict(job.get("progress") or {})
    usage_total = dict(job.get("usage") or {})
    passes = 0
    while True:
        usage_path: Path | None = None
        if job["kind"] in USAGE_KINDS:
            USAGE_DIR.mkdir(parents=True, exist_ok=True)
            usage_path = USAGE_DIR / f"{job_id}-{attempts}-{passes}.json"
        cmd = command_for(job["kind"], job.get("payload") or {}, usage_path)
        log(f"  ▶ {job_id[:8]} {job['kind']} ({email}, {backend}) : {' '.join(cmd[1:])}")
        try:
            res = subprocess.run(
                cmd, cwd=ROOT, env=env, capture_output=True, text=True, timeout=6 * 3600
            )
        except subprocess.TimeoutExpired:
            # Pas « failed » : le registre Message Batches (llm_job.batch) et le cumul
            # restent, la prochaine tentative REPREND là où la passe s'est arrêtée.
            _update(
                client, job_id, status="waiting",
                run_after=(now() + timedelta(minutes=RETRY_DELAY_MIN)).isoformat(),
                last_error="passe interrompue après 6 h — reprise plus tard",
            )
            log(f"  · {job_id[:8]} passe interrompue après 6 h — reprise plus tard")
            return "waiting"
        passes += 1
        usage = _read_usage(usage_path)
        if usage is not None:
            # Ce qui a été fait est compté, même si la passe finit en échec.
            usage_total = accumulate_usage(usage_total, usage)
            progress = advance_progress(progress, usage)
            _update(client, job_id, usage=usage_total, progress=progress)
            log(
                f"  · passe {passes} : {usage.get('scored', 0)} traitée(s), "
                f"reste {usage.get('remaining', '?')} · "
                f"{int(usage.get('input_tokens', 0)) + int(usage.get('output_tokens', 0))} tokens"
            )
        if res.returncode != 0:
            break
        if job["kind"] == "rescore" and usage is not None and not usage.get("nothing_to_do"):
            if passes >= MAX_PASSES:
                _update(
                    client, job_id, status="waiting",
                    run_after=(now() + timedelta(minutes=RETRY_DELAY_MIN)).isoformat(),
                    last_error=f"{passes} passes sans épuiser le backlog — reprise plus tard",
                )
                log(f"  · {job_id[:8]} {passes} passes, backlog non épuisé — reprise plus tard")
                return "waiting"
            continue  # encore des offres à noter : passe suivante
        break
    tail = (res.stdout + res.stderr)[-1500:]
    if res.returncode == 0:
        _update(client, job_id, status="done", finished_at=now().isoformat(), last_error=None)
        log(f"  ✓ {job_id[:8]} terminé — {progress.get('scored', 0)} traitée(s)")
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
