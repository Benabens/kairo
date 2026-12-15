"""Worker de la file `llm_job` — un backend par worker, jamais l'autre.

    uv run python llm_worker.py --backend claude-cli --once   # Mac de Ben (LaunchAgent)
    uv run python llm_worker.py --backend sdk --loop          # Railway, inactif sans clé API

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
  le worker se signe (`worker` = hôte:pid) ;
- lancement public : pour un autre compte, le worker `sdk` ne connaît QUE `rescore`, qui lance
  la notation du compte (account_score.py), avec un budget décidé ici
  (`routing.score_budget`) ; un lot Message Batches pas encore fini (sortie 75) rend la
  main sans user de tentative ; `--loop`
  tourne en continu (Railway), enfile la notation du jour des comptes actifs, remet en file
  un job resté `running` après un arrêt, et s'arrête proprement sur SIGTERM ;
- classement (migration 100) : un job `rerank` (backend `none`) n'appelle aucune IA. Le worker
  `sdk` le prend pour tous les comptes, propriétaire compris, avant les jobs d'IA, et lance
  `rerank.py --user-id` sans consulter ni routage ni quota ;
- Capture du Réseau (migration 115) : un job `capture_extract` est la note qu'une personne
  attend DEVANT SON ÉCRAN parce que Gemini n'a pas répondu. Il a sa voie rapide
  (`serve_captures`, un fil à part : une longue passe de notation ne le fait pas patienter),
  s'exécute dans le processus (un appel, `capture_extract.py`), et ne « retente plus tard »
  jamais : lu tout de suite, ou échec dit à l'écran. `--captures` ne sert que cette voie
  (LaunchAgent `com.ben.kairo-capture-worker` sur le Mac du propriétaire) ;
- Échéances (migration 161) : un job `agenda_extract` est le bilan qu'une personne a collé
  dans la page Échéances. Même voie rapide, mêmes règles (`FAST_LANES`, `agenda_extract.py`).
"""

from __future__ import annotations

import argparse
import contextlib
import json
import os
import re
import signal
import socket
import subprocess
import sys
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

from dotenv import load_dotenv
from postgrest import ReturnMethod

import agenda_extract
import capture_extract
import cv_chat
import cv_jury
import cv_sheet
import db
import interview_reference
import lab_contact
import lab_worker
import ops_sentry
import switches
import wakeup
from mail import connect as mail_connect
from mail import read as mail_read
from mail import resend as mail_resend
from scoring import limiter, llm, plans, routing
from scoring.jobs import EX_PENDING, accumulate_usage, advance_progress

ROOT = Path(__file__).resolve().parent
USAGE_DIR = ROOT / "output" / "usage"
RETRY_DELAY_MIN = 30
MAX_ATTEMPTS = 6
# Plafond global atteint : délai avant de revérifier (le plafond peut avoir été relevé).
GLOBAL_CAP_RETRY_H = 6
# Passes d'un job rescore avant de le remettre en attente (backlog immense, limite d'usage…).
MAX_PASSES = 40
# Jobs dus relus avant d'en choisir `limit` : assez large pour qu'un abonné passe devant.
PICK_POOL = 100
# Scripts qui écrivent un JSON d'usage (--usage-json) ; score.py / apply_plan.py non.
USAGE_KINDS: tuple[str, ...] = (
    "rescore",
    "deadlines",
    "requirements",
    "research_read",
    "apply_policy_read",
)

# Un autre compte n'a que `rescore` (OWNER_ONLY_KINDS plus bas, llm_job_enqueue 032) : le
# worker sdk lance alors la notation DU COMPTE (account_score.py), jamais rescore.py, qui
# note avec le profil de Ben.
PENDING_RETRY_MIN = 2
BATCH_MAX_WAIT_S = "45"
# Une passe de notation d'un compte est courte (première notation : une à deux minutes ; lot :
# une minute puis la main est rendue) : au-delà de 10 min elle est coupée, et un job sdk
# `running` depuis 20 min a perdu son worker. Les passes du Mac durent jusqu'à 6 h.
ACCOUNT_PASS_TIMEOUT_S = 600
STALE_RUNNING_MIN: dict[str, int] = {routing.SDK: 20, routing.CLI: 7 * 60}
STALE_SWEEP_MIN = 10
# Notation du jour : après le scrape de 06:00 UTC.
DAILY_HOUR_UTC = 7

# kind → commande (les options viennent du payload, liste blanche par kind).
KINDS: dict[str, tuple[list[str], tuple[str, ...]]] = {
    "score": (["score.py"], ("limit",)),
    "rescore": (["rescore.py", "--limit", "0"], ("space", "max_stale", "confirm_mass_rescore")),
    "deadlines": (["deadlines_llm.py"], ("limit",)),
    "requirements": (["requirements.py"], ("days", "limit", "recheck", "ids")),
    "apply_plan": (["apply_plan.py"], ("opportunity", "queued", "force")),
    # Pages des programmes de recherche (migration 192) : un travail du catalogue, fait pour le
    # propriétaire sur son abonnement (`research_programs.py`).
    "research_read": (["research_programs.py", "read"], ("limit",)),
    # Règles de candidature des firmes (migration 199) : pages carrières et annonces directes des
    # firmes de tête, lues pour le propriétaire sur son abonnement (`apply_policy.py`) — le modèle
    # cite, le code vérifie la phrase dans la page.
    "apply_policy_read": (["apply_policy.py", "read"], ("limit",)),
}


# Types réservés au propriétaire : ils travaillent sur le scan du jour ou sur tout le
# catalogue, pas pour le compte du job. `score` écrit le fichier que l'ingestion lit ensuite
# au nom de Ben : exécuté pour un autre compte, il réécrirait SES notes avec le profil de ce
# compte. Même règle que la RPC llm_job_enqueue (032) — ici pour un job écrit autrement.
#
# `requirements` n'en est plus (13/10, docs/RANKING.md § 8) : pour un autre compte, le
# worker lit les exigences des annonces en tête de SON classement, avec SON profil
# (`requirements.py --top`), dans un budget que le worker décide. Le compte ne peut toujours
# pas enfiler ce job lui-même (RPC `llm_job_enqueue`) : c'est le worker qui le crée.
OWNER_ONLY_KINDS: tuple[str, ...] = (
    "score",
    "deadlines",
    "apply_plan",
    "research_read",
    "apply_policy_read",
)


# Jobs SANS IA (migration 100, backend `none`) : le recalcul du classement d'un compte après
# un changement de profil. Rien n'est appelé, donc ni routage, ni quota, ni plafond. Le worker
# toujours allumé (sdk, Railway) les prend pour TOUS les comptes, propriétaire compris, et
# avant les jobs d'IA : ils durent quelques secondes et quelqu'un attend devant son écran.
NO_LLM = "none"
NO_LLM_KINDS: tuple[str, ...] = ("rerank",)
NO_LLM_PASS_TIMEOUT_S = 900


# Capture du Réseau (migration 115) : la voie rapide regarde la file toutes les 2 s (Railway)
# ou 3 s (Mac), comme le faisait le worker du copilote ; le ménage des notes restées en file passe
# toutes les 5 minutes.
CAPTURE_POLL_S: dict[str, float] = {routing.SDK: 2.0, routing.CLI: 3.0}
# Au repos (aucun job des voies rapides depuis CAPTURE_HOT_MIN minutes), la voie ne regarde plus
# la file qu'une fois toutes les CAPTURE_IDLE_S secondes, par UNE requête (`lane_has_work`) au
# lieu de cinq. Avant (15/11) : ~250 000 lectures vides de `llm_job` par jour pour un seul compte
# actif, soit l'essentiel de l'egress et des journaux du plan Free de Supabase.
CAPTURE_IDLE_S: dict[str, float] = {routing.SDK: 6.0, routing.CLI: 10.0}
CAPTURE_HOT_MIN = 5
CAPTURE_PURGE_EVERY_MIN = 5
# Une note reste en file 15 minutes au plus (c'est ce que dit la politique de confidentialité) :
# effacée passé 10 minutes, par un ménage qui repasse toutes les 5.
CAPTURE_KEEP_MIN = 10
_CAPTURE_COLUMNS = "id,user_id,kind,payload,backend,status,attempts,created_at"
# Ce que la voie rapide lit pour CHOISIR un job : jamais le contenu (la note, le bilan) — le job
# est relu par son id au moment de le servir (egress, 30/11).
_LANE_PICK_COLUMNS = "id,user_id,kind,backend,status,attempts,created_at"


@dataclass(frozen=True)
class FastLane:
    """Une voie rapide : quelqu'un attend la réponse devant son écran — une note de la Capture
    (115), un bilan des Échéances (161). Un appel, tout de suite ou pas du tout."""

    kind: str
    # Dans le journal : « capture », « bilan » (jamais le contenu).
    label: str
    # Le champ du payload que le modèle lit, et celui du résultat que l'écran attend.
    content_key: str
    result_key: str
    stale_after_s: int
    call_timeout_s: float
    read: Callable[[object, dict], dict]
    public_open: Callable[[], bool]
    public_env: str


FAST_LANES: dict[str, FastLane] = {
    capture_extract.KIND: FastLane(
        kind=capture_extract.KIND,
        label="capture",
        content_key="note",
        result_key="extraction",
        stale_after_s=capture_extract.STALE_AFTER_S,
        call_timeout_s=capture_extract.CALL_TIMEOUT_S,
        read=capture_extract.extract,
        public_open=plans.capture_public_open,
        public_env=plans.CAPTURE_PUBLIC_ENV,
    ),
    agenda_extract.KIND: FastLane(
        kind=agenda_extract.KIND,
        label="bilan",
        content_key="text",
        result_key="reading",
        stale_after_s=agenda_extract.STALE_AFTER_S,
        call_timeout_s=agenda_extract.CALL_TIMEOUT_S,
        read=agenda_extract.extract,
        public_open=plans.agenda_public_open,
        public_env=plans.AGENDA_PUBLIC_ENV,
    ),
}
# Le ménage des voies rapides (RPC) : celui de la Capture (115) toujours là ; ceux qu'une
# migration plus récente apporte (161) peuvent manquer — leur absence n'arrête rien.
CAPTURE_PURGE = "capture_job_purge"
LATER_PURGES: tuple[str, ...] = ("agenda_job_purge",)


# Arrêt demandé (SIGTERM d'un redéploiement) : la passe en cours est interrompue et son job
# remis en file tout de suite — il ne reste pas « running » jusqu'au balayage des orphelins.
STOP = threading.Event()


def request_stop(*_signal) -> None:
    first = not STOP.is_set()
    STOP.set()
    if first:
        with contextlib.suppress(OSError):
            os.killpg(os.getpgrp(), signal.SIGTERM)  # la passe en cours (sous-processus)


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


def account_command(budget: routing.ScoreBudget, usage_path: Path | None) -> list[str]:
    """Notation d'un compte : le budget vient du worker, jamais du payload."""
    cmd = [sys.executable, "account_score.py", "--limit", str(budget.limit)]
    cmd += ["--usage-kind", budget.usage_kind]
    if usage_path is not None:
        cmd += ["--usage-json", str(usage_path)]
    return cmd


def eligibility_command(limit: int, usage_path: Path | None) -> list[str]:
    """Exigences des annonces en tête du classement d'un compte : au plus `limit` nouvelles
    lectures (le reste de son quota du jour), décidé par le worker, jamais par le payload."""
    cmd = [sys.executable, "requirements.py", "--top", str(plans.eligibility_top())]
    cmd += ["--limit", str(limit), "--kind", "all"]
    if usage_path is not None:
        cmd += ["--usage-json", str(usage_path)]
    return cmd


def enqueue_for(client, user_id: str, kind: str, backend: str, reason: str) -> bool:
    """Le worker enfile lui-même la suite d'un job pour un compte. Idempotent : un job du
    même type déjà ouvert pour ce compte suffit (index unique de la 018)."""
    open_jobs = (
        client.table("llm_job")
        .select("id")
        .eq("user_id", user_id)
        .eq("kind", kind)
        .in_("status", ["queued", "waiting", "running"])
        .execute()
        .data
    )
    if open_jobs:
        return False
    try:
        client.table("llm_job").insert(
            {
                "user_id": user_id,
                "kind": kind,
                "backend": backend,
                "status": "queued",
                "payload": {"reason": reason},
            }
        ).execute()
    except Exception as exc:  # noqa: BLE001
        if "23505" in str(exc) or "duplicate key" in str(exc):
            return False  # enfilé entre la lecture et l'écriture : c'est fait
        raise
    return True


def follow_up(client, job: dict, *, log=print) -> None:
    """Ce qui suit le job réussi d'un compte PUBLIC : sa notation → les exigences de la tête
    de son classement ; ces exigences → le recalcul de son classement (elles y repartent :
    niveau demandé, sponsoring). Un enfilement raté ne défait pas le job : le lendemain, la
    notation du jour relance la chaîne, et le scan recalcule tous les classements."""
    nxt = {"rescore": ("requirements", routing.SDK), "requirements": ("rerank", NO_LLM)}.get(
        job["kind"]
    )
    if nxt is None or (nxt[0] == "requirements" and plans.eligibility_top() <= 0):
        return  # rien à enchaîner, ou éligibilité coupée par le réglage du service
    try:
        if enqueue_for(client, job["user_id"], nxt[0], nxt[1], f"after_{job['kind']}"):
            log(f"  · {job['id'][:8]} → {nxt[0]} enfilé pour le compte")
    except Exception as exc:  # noqa: BLE001 — la suite n'est pas le job
        log(f"  ⚠ {job['id'][:8]} suite non enfilée ({type(exc).__name__}: {exc})")


def rerank_command(job: dict) -> list[str]:
    """Recalcul du classement du compte du job — rien ne vient de son payload. Les annonces
    que la base marque « à relire » (texte ou exigences changés, lecture d'une version
    d'avant) le sont d'abord : sans leurs faits à jour, leur lecture attendrait. Une file à
    jour ne coûte qu'une requête."""
    return [sys.executable, "rerank.py", "--user-id", str(job["user_id"]), "--stale-facts"]


def _read_usage(path: Path | None) -> dict | None:
    if path is None or not path.exists():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    return data if isinstance(data, dict) else None


def backends_of(backend: str) -> list[str]:
    """Les backends dont un worker prend les jobs : le sien, et — pour le worker toujours
    allumé (sdk) — les jobs sans IA de tous les comptes."""
    return [backend, NO_LLM] if backend == routing.SDK else [backend]


def paused_kinds(client) -> tuple[str, ...]:
    """Les jobs que les interrupteurs coupent (migration 236, docs/SWITCHES.md) : ils restent en
    file, intacts, et partent à la reprise. `ai_scoring` : la notation et les lectures du modèle
    (KINDS) ; `gmail_sync` : la lecture des boîtes Gmail (`mail_gmail`). Le reste (Capture, Mon
    CV, Courrier transféré, classement sans IA) n'est pas concerné."""
    paused: tuple[str, ...] = ()
    if not switches.is_on("ai_scoring", client):
        paused += tuple(KINDS)
    if not switches.is_on("gmail_sync", client):
        paused += (mail_connect.KIND,)
    return paused


def pick_jobs(client, backend: str, limit: int, skip_kinds: tuple[str, ...] = ()) -> list[dict]:
    """Les jobs dus, les plus anciens d'abord. Pour le backend facturé, ceux des abonnés
    passent devant (à statut égal, l'ordre d'arrivée est gardé) : un compte qui paie n'attend
    pas derrière les jobs des comptes sans abonnement, que le worker referme. Le worker
    facturé prend aussi les jobs sans IA de tous les comptes, en premier — lus à part, pour
    qu'une longue file de jobs d'IA ne les repousse pas hors de la fenêtre relue. `skip_kinds` :
    les jobs qu'un autre fil sert (la voie rapide) ne sont pas lus — ni leur contenu."""

    def due(job_backend: str, count: int) -> list[dict]:
        query = (
            client.table("llm_job")
            .select("id,user_id,kind,payload,backend,status,attempts,progress,usage")
            .eq("backend", job_backend)
            .in_("status", ["queued", "waiting"])
            .lte("run_after", now().isoformat())
        )
        if skip_kinds:
            query = query.not_.in_("kind", list(skip_kinds))
        return query.order("created_at").limit(count).execute().data

    first = due(NO_LLM, limit) if NO_LLM in backends_of(backend) else []
    rows = due(backend, max(limit, PICK_POOL))
    if backend == routing.SDK and len(rows) > 1:
        pro = routing.subscribed_users(client, {r["user_id"] for r in rows})
        rows = sorted(rows, key=lambda r: r["user_id"] not in pro)  # tri stable
    return [*first, *rows][:limit]


def email_of(client, user_id: str) -> str | None:
    rows = client.table("kairo_users").select("email").eq("id", user_id).execute().data
    return rows[0]["email"] if rows else None


# Catégorie fermée de l'échec (`llm_job.error_kind`, migration 245), dans l'ordre où on la cherche :
# l'admin traduit la catégorie au lieu d'afficher le texte brut. Les sites qui connaissent la cause
# (plafond, quota, abonnement) la passent eux-mêmes ; les autres se lisent dans le message.
_ERROR_KINDS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("access", re.compile(r"routage refusé|réservé au propriétaire|abonnement kairo requis", re.I)),
    ("interrupted", re.compile(r"interrompue|worker arrêté", re.I)),
    ("quota", re.compile(r"\b429\b|rate.?limit", re.I)),
    (
        "network",
        re.compile(
            r"timed? ?out|timeout|connect(ion)?\s*error|APIConnectionError|ConnectTimeout|"
            r"\b5(00|02|03|04|29)\b|overloaded|temporarily unavailable|connection (reset|refused)",
            re.I,
        ),
    ),
    (
        "unreadable",
        re.compile(r"JSONDecodeError|json invalide|illisible|ValidationError|parse", re.I),
    ),
)
# Faux une fois que la base a dit ne pas connaître la colonne (245 pas encore appliquée).
_ERROR_KIND_COLUMN = True


def error_kind_of(message: str | None) -> str:
    """Catégorie d'un message d'erreur : network, quota, unreadable, access, interrupted, unknown
    (`cap` n'est posé que par le site du plafond, qui le sait)."""
    text = message or ""
    return next((kind for kind, pattern in _ERROR_KINDS if pattern.search(text)), "unknown")


def _update(client, job_id: str, **fields) -> None:
    """Écrit le travail ; `last_error` posé → `error_kind` aussi (donné, sinon lu dans le message),
    `last_error` effacé → `error_kind` aussi. Avant la 245, la même écriture sans la colonne."""
    _write_job(lambda f: client.table("llm_job").update(f).eq("id", job_id).execute(), fields)


def _done_unless_again(client, job_id: str, last_error: str | None = None) -> list:
    """Passe le travail à « done » sauf si `payload.again` est posé (un UPDATE conditionnel) ;
    rend les lignes écrites (vide = à refaire)."""
    fields = {"status": "done", "finished_at": now().isoformat(), "last_error": last_error}
    return _write_job(
        lambda f: client.table("llm_job")
        .update(f)
        .eq("id", job_id)
        .is_("payload->>again", "null")
        .execute()
        .data,
        fields,
    )


def _write_job(write, fields: dict):
    """Pose `error_kind` à côté de `last_error`, puis écrit ; avant la 245 (colonne absente),
    réécrit sans elle et ne la propose plus."""
    global _ERROR_KIND_COLUMN
    if "last_error" in fields and "error_kind" not in fields:
        err = fields["last_error"]
        fields["error_kind"] = error_kind_of(err) if err else None
    if not _ERROR_KIND_COLUMN:
        fields.pop("error_kind", None)
    try:
        return write(fields)
    except Exception as e:
        if "error_kind" not in fields or "error_kind" not in str(e):
            raise
        _ERROR_KIND_COLUMN = False
        fields.pop("error_kind")
        return write(fields)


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


def run_job(
    client,
    job: dict,
    backend: str,
    *,
    max_attempts: int = MAX_ATTEMPTS,
    log=print,
    get_json=None,
) -> str:
    """Exécute un job ; retourne le statut final (done / waiting / failed / skipped).
    `get_json` : lecture d'OpenAlex pour un job `lab_contact` (tests : sans réseau)."""
    job_id = job["id"]
    if job["kind"] in NO_LLM_KINDS:
        return run_no_llm_job(client, job, max_attempts=max_attempts, log=log)
    if job["kind"] in FAST_LANES:
        return run_capture_job(client, job, backend, log=log)
    if job["kind"] == mail_read.KIND:
        return run_mail_job(client, job, backend, log=log)
    if job["kind"] == mail_connect.KIND:
        return run_mail_gmail_job(client, job, backend, log=log)
    if job["kind"] == cv_sheet.KIND:
        return run_cv_sheet_job(client, job, backend, log=log)
    if job["kind"] == cv_jury.KIND:
        return run_cv_jury_job(client, job, backend, log=log)
    if job["kind"] == cv_chat.KIND:
        return run_cv_chat_job(client, job, backend, log=log)
    if job["kind"] == lab_worker.KIND:
        return run_lab_job(client, job, backend, log=log, get_json=get_json)
    if job["kind"] == interview_reference.KIND:
        return run_interview_reference_job(client, job, backend, log=log)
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
    budget: routing.ScoreBudget | None = None
    head: int | None = None  # exigences d'un compte public : annonces à lire ce passage
    try:
        route = routing.resolve_for_user(email, failure_mode="none")
        if route.backend == routing.SDK and job["kind"] == "requirements":
            # Le reste du quota du jour d'extractions, puis les plafonds de dépense — global
            # et du compte — sur le coût de ces lectures. Tout AVANT le premier appel.
            head = routing.extraction_budget(client, job["user_id"])
            routing.check_quota(
                client,
                job["user_id"],
                estimated_usd=plans.estimate_usd("requirements", head),
                kind="requirements",
                items=head,
                engaged=routing.engaged_usd(client, exclude_job_id=job_id),
            )
        elif route.backend == routing.SDK:
            # Budget de CE passage (première notation, ou reste du quota du jour), puis
            # plafonds de dépense — global et du compte — sur son coût estimé.
            budget = routing.score_budget(client, job["user_id"])
            routing.check_quota(
                client,
                job["user_id"],
                estimated_usd=plans.estimate_usd(
                    "score", budget.limit, batch=not budget.onboarding
                ),
                engaged=routing.engaged_usd(client, exclude_job_id=job_id),
            )
    except routing.BackendUnavailable as e:
        _update(
            client,
            job_id,
            status="waiting",
            run_after=(now() + timedelta(minutes=RETRY_DELAY_MIN)).isoformat(),
            last_error=str(e),
            error_kind="network",
        )
        log(f"  · {job_id[:8]} attend ({e})")
        return "waiting"
    except routing.NoSubscription as e:
        # Rien à attendre : sans abonnement, le job ne reprendra pas tout seul. S'abonner rend
        # l'IA aux jobs suivants (notation du jour, changement de profil).
        _update(
            client,
            job_id,
            status="failed",
            finished_at=now().isoformat(),
            last_error=str(e),
            error_kind="access",
        )
        log(f"  ✗ {job_id[:8]} sans abonnement — aucun appel payant")
        return "failed"
    except routing.GlobalCapReached as e:
        # Ben peut relever KAIRO_SPEND_CAP_USD en cours de mois : on revérifie régulièrement.
        nxt = min(e.retry_at or now(), now() + timedelta(hours=GLOBAL_CAP_RETRY_H))
        _update(
            client,
            job_id,
            status="waiting",
            run_after=nxt.isoformat(),
            last_error=str(e),
            error_kind="cap",
        )
        log(f"  ‼ {job_id[:8]} {e} — aucun appel payant, nouvel essai {nxt:%Y-%m-%d %H:%M}")
        return "waiting"
    except routing.QuotaExceeded as e:
        nxt = e.retry_at or routing.next_period_start("month")
        _update(
            client,
            job_id,
            status="waiting",
            run_after=nxt.isoformat(),
            last_error=str(e),
            error_kind="quota",
        )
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
        # sdk : Message Batches (moitié prix, reprise via llm_job.batch), sauf la première
        # notation d'un compte, en appels directs pour répondre dans la minute ; CLI : directs.
        KAIRO_LLM_BATCH_MODE="1" if budget is not None and not budget.onboarding else "0",
    )
    # La passe d'un compte public (notation, ou exigences de la tête de son classement) :
    # courte, bornée par le worker, jamais des heures comme celles du Mac.
    public = budget is not None or head is not None
    if public:
        env.setdefault("KAIRO_BATCH_MAX_WAIT_S", BATCH_MAX_WAIT_S)
        # La passe sort d'elle-même (usage journalisé) une minute avant d'être coupée.
        env.setdefault("KAIRO_PASS_SOFT_TIMEOUT_S", str(max(60, ACCOUNT_PASS_TIMEOUT_S - 60)))
    env.pop("KAIRO_LLM_BACKEND", None)  # le backend découle de l'utilisateur, jamais de l'env
    progress = dict(job.get("progress") or {})
    usage_total = dict(job.get("usage") or {})
    passes = 0
    while True:
        usage_path: Path | None = None
        if job["kind"] in USAGE_KINDS or public:
            USAGE_DIR.mkdir(parents=True, exist_ok=True)
            usage_path = USAGE_DIR / f"{job_id}-{attempts}-{passes}.json"
        if budget is not None:
            cmd = account_command(budget, usage_path)
        elif head is not None:
            cmd = eligibility_command(head, usage_path)
        else:
            cmd = command_for(job["kind"], job.get("payload") or {}, usage_path)
        # Le compte par son identifiant : jamais une adresse dans un journal hébergé.
        log(
            f"  ▶ {job_id[:8]} {job['kind']} (compte {str(job['user_id'])[:8]}, {backend}) : "
            f"{' '.join(cmd[1:])}"
        )
        try:
            res = subprocess.run(
                cmd,
                cwd=ROOT,
                env=env,
                capture_output=True,
                text=True,
                timeout=ACCOUNT_PASS_TIMEOUT_S if public else 6 * 3600,
            )
        except subprocess.TimeoutExpired:
            if attempts >= max_attempts:
                # Une passe qui dépasse sa durée à chaque essai ne tourne pas indéfiniment.
                _update(
                    client,
                    job_id,
                    status="failed",
                    finished_at=now().isoformat(),
                    last_error=f"passe interrompue (durée maximale) {attempts} fois — abandon",
                )
                log(f"  ✗ {job_id[:8]} abandonné (durée maximale, {attempts} tentatives)")
                return "failed"
            # Pas « failed » : le registre Message Batches (llm_job.batch) et le cumul
            # restent, la prochaine tentative REPREND là où la passe s'est arrêtée.
            _update(
                client,
                job_id,
                status="waiting",
                run_after=(now() + timedelta(minutes=RETRY_DELAY_MIN)).isoformat(),
                last_error="passe interrompue (durée maximale) — reprise plus tard",
            )
            log(f"  · {job_id[:8]} passe interrompue (durée maximale) — reprise plus tard")
            return "waiting"
        if STOP.is_set() and res.returncode not in (0, EX_PENDING):
            _update(
                client,
                job_id,
                status="waiting",
                attempts=attempts - 1,
                run_after=now().isoformat(),
                last_error="worker arrêté — repris au redémarrage",
            )
            log(f"  · {job_id[:8]} interrompu par l'arrêt du worker — remis en file")
            return "waiting"
        if res.returncode == EX_PENDING and budget is not None:
            # Rien n'a échoué : le lot est chez Anthropic. On rend la main (les autres
            # comptes passent), sans user de tentative ; le registre du job garde le lot.
            _update(
                client,
                job_id,
                status="waiting",
                attempts=attempts - 1,
                run_after=(now() + timedelta(minutes=PENDING_RETRY_MIN)).isoformat(),
                last_error=None,
            )
            log(
                f"  · {job_id[:8]} lot en cours chez Anthropic — "
                f"repris dans {PENDING_RETRY_MIN} min"
            )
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
                    client,
                    job_id,
                    status="waiting",
                    run_after=(now() + timedelta(minutes=RETRY_DELAY_MIN)).isoformat(),
                    last_error=f"{passes} passes sans épuiser le backlog — reprise plus tard",
                )
                log(f"  · {job_id[:8]} {passes} passes, backlog non épuisé — reprise plus tard")
                return "waiting"
            continue  # encore des offres à noter : passe suivante
        break
    if res.returncode == 0:
        _update(client, job_id, status="done", finished_at=now().isoformat(), last_error=None)
        log(f"  ✓ {job_id[:8]} terminé — {progress.get('scored', 0)} traitée(s)")
        # Aucune exigence lue pendant ce job (tête du classement déjà connue) : rien n'a changé
        # au catalogue, donc rien à reclasser. Ce qui compte est ce qui a été LU (`scored`,
        # cumulé sur les passes), pas ce qui reste à lire.
        nothing_read = (
            job["kind"] == "requirements"
            and usage is not None
            and int(progress.get("scored") or 0) == 0
        )
        if public and not nothing_read:
            follow_up(client, job, log=log)
        return "done"
    return _settle_failure(client, job_id, res, attempts, max_attempts, log)


def _settle_failure(client, job_id: str, res, attempts: int, max_attempts: int, log) -> str:
    """Une passe sortie en erreur : nouvelle tentative plus tard, abandon après la dernière."""
    tail = (res.stdout + res.stderr)[-1500:]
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


def run_no_llm_job(client, job: dict, *, max_attempts: int = MAX_ATTEMPTS, log=print) -> str:
    """Un job sans IA : réclamé, lancé pour le compte du job, terminé ou retenté. Aucune
    adresse n'est lue, aucun backend résolu, aucun quota consulté."""
    job_id = job["id"]
    attempts = int(job.get("attempts") or 0) + 1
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
    cmd = rerank_command(job)
    log(f"  ▶ {job_id[:8]} {job['kind']} (compte {str(job['user_id'])[:8]}) : {' '.join(cmd[1:])}")
    # Le compte est celui du job (`--user-id`), jamais celui qu'un job précédent a laissé.
    env = {k: v for k, v in os.environ.items() if k not in ("KAIRO_USER_EMAIL", "KAIRO_LLM_JOB_ID")}
    try:
        res = subprocess.run(
            cmd, cwd=ROOT, env=env, capture_output=True, text=True, timeout=NO_LLM_PASS_TIMEOUT_S
        )
    except subprocess.TimeoutExpired:
        res = subprocess.CompletedProcess(cmd, 124, "", "passe interrompue (durée maximale)")
    if STOP.is_set() and res.returncode != 0:
        _update(
            client,
            job_id,
            status="waiting",
            attempts=attempts - 1,
            run_after=now().isoformat(),
            last_error="worker arrêté — repris au redémarrage",
        )
        log(f"  · {job_id[:8]} interrompu par l'arrêt du worker — remis en file")
        return "waiting"
    if res.returncode != 0:
        return _settle_failure(client, job_id, res, attempts, max_attempts, log)
    # Terminé — sauf si le profil a encore changé pendant la passe : la RPC a alors marqué le
    # job « à refaire » (`payload.again`, migration 100) au lieu d'en créer un second. Un seul
    # UPDATE conditionnel : soit il passe à « done », soit le drapeau y est et il repart ;
    # jamais « à jour » sur un classement calculé avec le profil d'avant.
    finished = _done_unless_again(client, job_id)
    if finished:
        log(f"  ✓ {job_id[:8]} terminé")
        return "done"
    rows = client.table("llm_job").select("payload").eq("id", job_id).execute().data
    payload = {k: v for k, v in ((rows[0].get("payload") if rows else None) or {}).items()}
    payload.pop("again", None)
    _update(
        client,
        job_id,
        status="queued",
        attempts=attempts - 1,
        run_after=now().isoformat(),
        payload=payload,
    )
    log(f"  · {job_id[:8]} profil modifié pendant la passe — relancé")
    return "waiting"


# --------------------------------------------------------------------------- #
# Adresse de suivi : les messages de recruteurs reçus pour un compte (migration 156)
# --------------------------------------------------------------------------- #
MAIL_RETRY_MIN = 30


def purge_mail(client, *, log=print) -> None:
    """Ménage du courrier, TOUS les comptes (passe d'entretien du worker, pas un job de compte) :
    messages restés en file de l'adresse de suivi (7 jours), journal ancien (400 jours, défaut
    de `mail_purge`). Migrations absentes ou panne : rien, on repassera."""
    for rpc in ("mail_inbound_purge", "mail_purge"):
        try:
            gone = int(client.rpc(rpc, {}).execute().data or 0)
        except Exception:  # noqa: BLE001 — 155 / 156 pas encore appliquées : rien à purger
            continue
        if gone:
            log(f"  · ménage du courrier ({rpc}) : {gone} ligne(s) effacée(s)")


def run_mail_job(client, job: dict, backend: str, *, log=print) -> str:
    """Lit les messages en file d'un compte (`mail/resend.py`). Routage, plafonds et quota du
    plan comme tout job d'IA, vérifiés AVANT l'appel ; jamais un contenu de message ni une
    adresse dans la file ou le journal (des nombres seulement)."""
    job_id, user_id = job["id"], job["user_id"]
    email = email_of(client, user_id)
    wanted = routing.backend_for(email)
    if not email or wanted != backend:
        _update(
            client,
            job_id,
            status="failed",
            finished_at=now().isoformat(),
            last_error=f"routage refusé : compte → {wanted}, worker {backend}",
        )
        log(f"  ✗ {job_id[:8]} courrier refusé (compte → {wanted}, worker {backend})")
        return "failed"
    pending = client.rpc("mail_inbound_pending", {"p_user": user_id, "p_limit": 40}).execute().data
    items = max(1, len(pending or []))
    try:
        route = routing.resolve_for_user(email, failure_mode="none")
        if route.backend == routing.SDK:
            routing.check_quota(
                client,
                user_id,
                estimated_usd=plans.estimate_usd(mail_read.KIND, items),
                kind=mail_read.KIND,
                items=items,
                engaged=routing.engaged_usd(client, exclude_job_id=job_id),
            )
    except routing.BackendUnavailable as e:
        retry = now() + timedelta(minutes=MAIL_RETRY_MIN)
        _update(client, job_id, status="waiting", run_after=retry.isoformat(), last_error=str(e))
        log(f"  · {job_id[:8]} courrier en attente ({e})")
        return "waiting"
    except (routing.GlobalCapReached, routing.QuotaExceeded) as e:
        retry = e.retry_at or routing.next_period_start("month")
        _update(client, job_id, status="waiting", run_after=retry.isoformat(), last_error=str(e))
        log(f"  · {job_id[:8]} courrier : plafond atteint — reprise {retry:%Y-%m-%d}")
        return "waiting"
    except routing.RoutingError as e:
        _update(
            client,
            job_id,
            status="failed",
            finished_at=now().isoformat(),
            last_error=str(e).replace(email, "[compte]"),
        )
        return "failed"
    attempts = int(job.get("attempts") or 0) + 1
    if not _claim(
        client,
        job_id,
        status="running",
        attempts=attempts,
        started_at=now().isoformat(),
        last_error=None,
        worker=f"{socket.gethostname()}:{os.getpid()}",
    ):
        log(f"  · {job_id[:8]} courrier déjà pris par un autre worker — ignoré")
        return "skipped"
    log(f"  ▶ {job_id[:8]} courrier (compte {str(user_id)[:8]}, {backend})")
    report = None
    try:
        report = mail_resend.run_user(client, route.client, user_id)
    except Exception as exc:  # noqa: BLE001 — réseau, Resend : le job repassera
        retry = now() + timedelta(minutes=MAIL_RETRY_MIN)
        _update(
            client,
            job_id,
            status="waiting",
            attempts=attempts,
            run_after=retry.isoformat(),
            last_error=_capture_failure(exc),
        )
        log(f"  · {job_id[:8]} courrier interrompu ({_capture_failure(exc)}) — nouvel essai")
        return "waiting"
    finally:
        try:
            routing.record_usage(
                client,
                route,
                user_id=user_id,
                job_id=job_id,
                kind=mail_read.KIND,
                items=report.read if report else 0,
            )
        except Exception as exc:  # noqa: BLE001 — le comptage ne fait pas échouer la lecture
            log(f"  ⚠ {job_id[:8]} usage non enregistré ({type(exc).__name__})")
    # Un message arrivé pendant la lecture a marqué le job « à refaire » (payload.again).
    finished = _done_unless_again(client, job_id, report.error)
    if finished:
        log(f"  ✓ {job_id[:8]} courrier : {report.read} lu(s), {report.recorded} enregistré(s)")
        return "done"
    rows = client.table("llm_job").select("payload").eq("id", job_id).execute().data
    payload = {k: v for k, v in ((rows[0].get("payload") if rows else None) or {}).items()}
    payload.pop("again", None)
    _update(
        client,
        job_id,
        status="queued",
        attempts=attempts - 1,
        run_after=now().isoformat(),
        payload=payload,
    )
    log(f"  · {job_id[:8]} courrier : nouveaux messages pendant la lecture — relancé")
    return "waiting"


# --------------------------------------------------------------------------- #
# Boîte Gmail connectée (migration 177) : une lecture par job, toutes les 15 minutes
# --------------------------------------------------------------------------- #
GMAIL_EVERY_MIN = 15
# Rattrapage pas fini : le job suivant part presque tout de suite.
GMAIL_BACKFILL_NEXT_S = 60


def enqueue_gmail(client, *, log=print) -> int:
    """Une lecture (`mail_gmail`) par boîte connectée d'un compte qui a accès, sauf si une attend
    déjà (`mail_gmail_enqueue`, 177) ; et les jetons des boîtes déconnectées révoqués chez Google
    (`mail_connect.revoke_pending`). Sans la 177 ou sans la clé : rien."""
    try:
        revoked = mail_connect.revoke_pending(client)
        if revoked:
            log(f"  · boîtes Gmail : {revoked} accès retiré(s) chez Google")
    except Exception:  # noqa: BLE001 — 177 absente, clé absente, panne : on repassera
        pass
    try:
        data = client.rpc("mail_gmail_enqueue", {}).execute().data
    except Exception:  # noqa: BLE001 — 177 pas encore appliquée, ou panne : on repassera
        return 0
    n = data if isinstance(data, int) else 0
    if n:
        log(f"  · boîtes Gmail : {n} lecture(s) enfilée(s)")
    return n


def run_mail_gmail_job(client, job: dict, backend: str, *, log=print) -> str:
    """Lit la boîte Gmail connectée d'un compte (`mail/connect.py`). Routage, plafonds et quota
    du plan comme tout job d'IA, vérifiés AVANT l'appel ; jamais un contenu ni une adresse dans
    la file ou le journal (des nombres seulement)."""
    job_id, user_id = job["id"], job["user_id"]
    email = email_of(client, user_id)
    wanted = routing.backend_for(email)
    if not email or wanted != backend:
        _update(
            client,
            job_id,
            status="failed",
            finished_at=now().isoformat(),
            last_error=f"routage refusé : compte → {wanted}, worker {backend}",
        )
        log(f"  ✗ {job_id[:8]} Gmail refusé (compte → {wanted}, worker {backend})")
        return "failed"
    account = mail_connect.account_of(client, user_id)
    if account is None:
        # Déconnectée, ou plus d'accès (paywall) : rien à lire, rien à appeler.
        _update(client, job_id, status="done", finished_at=now().isoformat(), last_error=None)
        return "done"
    limit = mail_connect.LIMIT
    try:
        route = routing.resolve_for_user(email, failure_mode="none")
        if route.backend == routing.SDK:
            # Au plus ce qui reste du quota du plan : jamais une lecture au-delà.
            left = routing.quota_left(client, user_id, mail_connect.KIND)
            limit = max(1, min(mail_connect.LIMIT, left))
            routing.check_quota(
                client,
                user_id,
                estimated_usd=plans.estimate_usd(mail_connect.KIND, limit),
                kind=mail_connect.KIND,
                items=limit,
                engaged=routing.engaged_usd(client, exclude_job_id=job_id),
            )
        else:
            # Le propriétaire est lu par son abonnement (rien à compter) : de plus gros lots, pour
            # que son rattrapage ne dépende pas de la cadence de son Mac.
            limit = mail_connect.OWNER_LIMIT
    except routing.BackendUnavailable as e:
        retry = now() + timedelta(minutes=MAIL_RETRY_MIN)
        _update(client, job_id, status="waiting", run_after=retry.isoformat(), last_error=str(e))
        log(f"  · {job_id[:8]} Gmail en attente ({e})")
        return "waiting"
    except (routing.GlobalCapReached, routing.QuotaExceeded) as e:
        retry = e.retry_at or routing.next_period_start("month")
        _update(client, job_id, status="waiting", run_after=retry.isoformat(), last_error=str(e))
        log(f"  · {job_id[:8]} Gmail : plafond atteint — reprise {retry:%Y-%m-%d}")
        return "waiting"
    except routing.RoutingError as e:
        _update(
            client,
            job_id,
            status="failed",
            finished_at=now().isoformat(),
            last_error=str(e).replace(email, "[compte]"),
        )
        return "failed"
    attempts = int(job.get("attempts") or 0) + 1
    if not _claim(
        client,
        job_id,
        status="running",
        attempts=attempts,
        started_at=now().isoformat(),
        last_error=None,
        worker=f"{socket.gethostname()}:{os.getpid()}",
    ):
        log(f"  · {job_id[:8]} Gmail déjà pris par un autre worker — ignoré")
        return "skipped"
    log(f"  ▶ {job_id[:8]} Gmail (compte {str(user_id)[:8]}, {backend})")
    outcome = None
    try:
        outcome = mail_connect.run_account(client, route.client, account, now=now(), limit=limit)
    except Exception as exc:  # noqa: BLE001 — réseau, Gmail : le job repassera
        retry = now() + timedelta(minutes=MAIL_RETRY_MIN)
        _update(
            client,
            job_id,
            status="waiting",
            attempts=attempts,
            run_after=retry.isoformat(),
            last_error=_capture_failure(exc),
        )
        log(f"  · {job_id[:8]} Gmail interrompu ({_capture_failure(exc)}) — nouvel essai")
        return "waiting"
    finally:
        try:
            routing.record_usage(
                client,
                route,
                user_id=user_id,
                job_id=job_id,
                kind=mail_connect.KIND,
                items=outcome.read if outcome else 0,
            )
        except Exception as exc:  # noqa: BLE001 — le comptage ne fait pas échouer la lecture
            log(f"  ⚠ {job_id[:8]} usage non enregistré ({type(exc).__name__})")
    cost = _gmail_cost(outcome.usage)
    if outcome.retry_after:
        # Gmail limitait encore le débit après ses attentes : ce qui est lu est gardé, le job
        # repart plus tard — ni un échec, ni une reconnexion.
        _update(
            client,
            job_id,
            status="waiting",
            attempts=0,
            run_after=(now() + outcome.retry_after).isoformat(),
            last_error=outcome.error,
        )
        log(
            f"  · {job_id[:8]} Gmail : {outcome.read} lu(s), débit limité par Google — "
            f"reprise dans {int(outcome.retry_after.total_seconds() // 60)} min{cost}"
        )
        return "waiting"
    if outcome.more:
        _update(
            client,
            job_id,
            status="waiting",
            attempts=0,
            run_after=(now() + timedelta(seconds=GMAIL_BACKFILL_NEXT_S)).isoformat(),
            last_error=None,
        )
        log(f"  ↻ {job_id[:8]} Gmail : {outcome.read} lu(s), rattrapage à suivre{cost}")
        return "waiting"
    _update(client, job_id, status="done", finished_at=now().isoformat(), last_error=outcome.error)
    log(f"  ✓ {job_id[:8]} Gmail : {outcome.read} lu(s){cost}")
    return "done"


def _gmail_cost(usage: dict | None) -> str:
    """Ce qu'une lecture a coûté chez Google, pour le journal (des nombres seulement)."""
    if not usage:
        return ""
    calls = usage.get("calls") or {}
    s = (
        f" · {sum(calls.values())} appels Gmail ({calls.get('list', 0)} listes, "
        f"{calls.get('metadata', 0)} en-têtes, {calls.get('full', 0)} entiers), "
        f"{usage.get('units', 0)} unités"
    )
    if usage.get("throttled"):
        s += f", {usage['throttled']} refus de débit"
    if usage.get("waited_s"):
        s += f", {usage['waited_s']} s d'attente"
    return s


# --------------------------------------------------------------------------- #
# Capture du Réseau : une note lue pendant que quelqu'un attend (migration 115)
# --------------------------------------------------------------------------- #
def _capture_age_s(job: dict) -> float:
    """Secondes depuis la mise en file ; date illisible = à l'instant (on lit la note)."""
    try:
        created = datetime.fromisoformat(str(job.get("created_at")).replace("Z", "+00:00"))
    except ValueError:
        return 0.0
    if created.tzinfo is None:
        created = created.replace(tzinfo=UTC)
    return (now() - created).total_seconds()


# Raison montrée à l'écran → catégorie de l'admin ; « error » se lit dans le détail.
_CAPTURE_REASON_KINDS = {
    "subscription": "access",
    "closed": "access",
    "cap": "cap",
    "quota": "quota",
    "expired": "interrupted",
}


def _fail_capture(
    client,
    job: dict,
    reason: str,
    detail: str,
    *,
    log,
    running: bool = False,
    strip: bool = False,
    retry_at: datetime | None = None,
) -> str:
    """La note ne sera pas lue : l'écran en reçoit la RAISON (`result.reason`, et pour un quota
    la date à laquelle il se renouvelle), le détail reste dans la file. Jamais sur un job que
    le compte a fermé entre-temps."""
    result: dict = {"reason": reason}
    if retry_at is not None:
        result["retry_at"] = retry_at.isoformat()
    fields: dict = {
        "status": "failed",
        "finished_at": now().isoformat(),
        "result": result,
        "last_error": detail[:300],
    }
    kind = _CAPTURE_REASON_KINDS.get(reason)
    if kind:
        fields["error_kind"] = kind
    if strip:
        fields["payload"] = {}

    def write(f: dict):
        query = client.table("llm_job").update(f).eq("id", job["id"])
        if running:
            return query.eq("status", "running").execute()
        return query.in_("status", ["queued", "waiting"]).execute()

    _write_job(write, fields)
    who = str(job["user_id"])[:8]
    label = FAST_LANES[job["kind"]].label if job.get("kind") in FAST_LANES else "capture"
    log(f"  ✗ {job['id'][:8]} {label} (compte {who}) : {reason} — {detail[:120]}")
    return "failed"


def _capture_failure(exc: BaseException) -> str:
    """Ce que la file et le journal gardent d'une panne du modèle : son TYPE et, s'il y en a
    un, son statut HTTP. Jamais son message — le backend CLI y cite la sortie de `claude`,
    donc la réponse du modèle, donc des noms tirés de la note."""
    status = getattr(exc, "status_code", None)
    return f"{type(exc).__name__} {status}" if isinstance(status, int) else type(exc).__name__


def _bound_capture_call(
    llm_client,
    *,
    timeout: float = capture_extract.CALL_TIMEOUT_S,
    lane: str = "capture",
    slots: int = 1,
) -> None:
    """Un appel court, sans longue série de nouvelles tentatives : l'écran attend une minute.
    Et son propre slot d'appel : le budget global (deux appels à la fois) est tenu par les
    passes de notation, derrière lesquelles la note de quelqu'un qui attend ne fait pas la
    queue — au plus un appel de plus sur la machine. « Mon CV » a son slot à lui (`lane`) ; le
    Jury en a trois, ses Juges lisent en même temps (`slots`)."""
    llm_client.limiter_config = limiter.LimiterConfig(
        lock_dir=os.path.join(limiter.LOCK_DIR, lane), slots=slots
    )
    backend = getattr(llm_client, "backend", None)
    if hasattr(backend, "timeout"):  # CLI : durée du sous-processus `claude -p`
        backend.timeout = timeout
    sdk = getattr(backend, "client", None)
    if hasattr(sdk, "with_options"):  # SDK anthropic : délai et tentatives de CET appel
        backend.client = sdk.with_options(timeout=timeout, max_retries=1)


def run_capture_job(client, job: dict, backend: str, *, log=print) -> str:
    """Lit le contenu d'un job d'une voie rapide (`FAST_LANES` : la note d'un job
    `capture_extract`, le bilan d'un job `agenda_extract`) — tout de suite ou pas du tout.

    Même règle de routage que tout job d'IA (le propriétaire sur son abonnement, un autre
    compte sur l'API, jamais l'inverse) ; pour l'API : interrupteur du service, plafond global,
    plafond du compte et quota du jour vérifiés AVANT l'appel. Aucune attente « on réessaiera
    dans 30 minutes » : backend indisponible, quota atteint ou erreur du modèle ferment le job
    avec leur raison, que l'écran dit à la personne. Ni la note ni une adresse dans un journal."""
    lane = FAST_LANES[job["kind"]]
    job_id = job["id"]
    rows = client.table("llm_job").select(_CAPTURE_COLUMNS).eq("id", job_id).execute().data
    # Le choix ne lit pas le contenu (`_LANE_PICK_COLUMNS`) : un job effacé entre-temps (ménage)
    # n'a plus rien à servir.
    job = rows[0] if rows else {**job, "status": "gone"}
    if job.get("status") not in ("queued", "waiting"):
        log(f"  · {job_id[:8]} {lane.label} déjà pris ou fermé — ignoré")
        return "skipped"
    payload = job.get("payload") or {}
    if _capture_age_s(job) > lane.stale_after_s:
        return _fail_capture(
            client, job, "expired", "expirée : personne ne l'attend plus", log=log, strip=True
        )
    email = email_of(client, job["user_id"])
    wanted = routing.backend_for(email)
    if not email or wanted != backend:
        who = "compte inconnu" if not email else f"compte → {wanted}"
        detail = f"routage refusé : {who}, worker {backend}"
        return _fail_capture(client, job, "error", detail, log=log)
    content = str(payload.get(lane.content_key) or "").strip()
    if not content:
        return _fail_capture(client, job, "error", "job vide", log=log, strip=True)
    try:
        route = routing.resolve_for_user(email, failure_mode="none")
        if route.backend == routing.SDK:
            if not lane.public_open():
                return _fail_capture(
                    client,
                    job,
                    "closed",
                    f"{lane.label} : comptes publics coupés ({lane.public_env}=0)",
                    log=log,
                )
            routing.check_quota(
                client,
                job["user_id"],
                estimated_usd=plans.estimate_usd(lane.kind, 1),
                kind=lane.kind,
                items=1,
                engaged=routing.engaged_usd(client, exclude_job_id=job_id),
            )
    except routing.NoSubscription as e:
        return _fail_capture(client, job, "subscription", str(e), log=log)
    except routing.GlobalCapReached as e:
        return _fail_capture(client, job, "cap", str(e), log=log)
    except routing.QuotaExceeded as e:
        return _fail_capture(client, job, "quota", str(e), log=log, retry_at=e.retry_at)
    except (routing.BackendUnavailable, routing.RoutingError) as e:
        # Un refus de routage peut nommer le compte : jamais une adresse en file ni au journal.
        return _fail_capture(client, job, "error", str(e).replace(email, "[compte]"), log=log)
    if not _claim(
        client,
        job_id,
        status="running",
        attempts=int(job.get("attempts") or 0) + 1,
        started_at=now().isoformat(),
        last_error=None,
        worker=f"{socket.gethostname()}:{os.getpid()}",
    ):
        log(f"  · {job_id[:8]} {lane.label} déjà pris par un autre worker — ignoré")
        return "skipped"
    log(f"  ▶ {job_id[:8]} {lane.label} (compte {str(job['user_id'])[:8]}, {backend})")
    _bound_capture_call(route.client, timeout=lane.call_timeout_s)
    try:
        answer = lane.read(route.client, {**payload, lane.content_key: content})
    except Exception as exc:  # noqa: BLE001 — quelle que soit la panne, l'écran doit le savoir
        return _fail_capture(client, job, "error", _capture_failure(exc), log=log, running=True)
    finally:
        try:
            # Un appel payé est compté, que sa réponse ait servi ou non (sdk seulement).
            routing.record_usage(
                client,
                route,
                user_id=job["user_id"],
                job_id=job_id,
                kind=lane.kind,
                items=1,
            )
        except Exception as exc:  # noqa: BLE001 — le comptage ne fait pas échouer la lecture
            log(f"  ⚠ {job_id[:8]} usage non enregistré ({type(exc).__name__})")
    # Seulement si le job tourne encore : fermé par le compte pendant l'appel (écran quitté,
    # nouvelle note), sa ligne a été vidée et ne reçoit rien.
    written = (
        client.table("llm_job")
        .update(
            {
                "status": "done",
                "finished_at": now().isoformat(),
                "last_error": None,
                "result": {lane.result_key: answer, "model": route.client.model},
            }
        )
        .eq("id", job_id)
        .eq("status", "running")
        .execute()
        .data
    )
    if not written:
        log(f"  · {job_id[:8]} {lane.label} fermé pendant la lecture — rien n'est rendu")
        return "skipped"
    log(f"  ✓ {job_id[:8]} {lane.label} lu")
    return "done"


# --- « Mon CV » : job `cv_sheet` (migration 165) -----------------------------------------
#
# Un job par compte (index de la 018) vide la file de ses lignes « à proposer » (`requested_at`).
# Chaque ligne est un appel, compté comme un élément du quota mensuel du compte. Ce qui ne
# peut pas être proposé (quota, plafond, service coupé, panne) se dit SUR la ligne
# (`proposal_error`), jamais dans la file avec du contenu. Le worker n'écrit que la proposition.

CV_PAYWALL = "paywall"  # sans abonnement : « Réservé à l'abonnement Pro » (190), pas un quota
CV_LANE_LINES = 1  # voie rapide : une ligne par passage, la Capture n'attend pas derrière
CV_RUN_LINES = 20  # passe ordinaire (Railway en boucle, LaunchAgent du Mac)
CV_MAX_FAILURES = 3
_CV_LINE_COLUMNS = "id,user_id,position,kind,section,parent_id,text,retired_at,sheet,requested_at"


def _cv_lines(client, user_id: str) -> list[dict]:
    return client.table("cv_line").select(_CV_LINE_COLUMNS).eq("user_id", user_id).execute().data


def _cv_waiting(lines: list[dict]) -> list[dict]:
    """Les lignes demandées, les plus anciennes demandes d'abord (puis l'ordre du CV)."""
    waiting = [r for r in lines if r.get("requested_at") and not r.get("retired_at")]
    return sorted(waiting, key=lambda r: (str(r["requested_at"]), r.get("position") or 0))


def _cv_line_failed(
    client, user_id: str, line_ids: list[str], reason: str, retry_at=None, *, asked=None
) -> None:
    """La raison est dite sur chaque ligne ; elle n'est plus « en file ». `asked` : seulement si
    la demande est celle que l'appel servait (redemandée entre-temps, elle reste en file)."""
    if not line_ids:
        return

    def tell(why: str) -> None:
        query = (
            client.table("cv_line")
            .update(
                {
                    "requested_at": None,
                    "proposal_error": why,
                    "proposal_retry_at": retry_at.isoformat() if retry_at is not None else None,
                }
            )
            .eq("user_id", user_id)
            .in_("id", line_ids)
        )
        if asked is not None:
            query = query.eq("requested_at", asked)
        query.execute()

    try:
        tell(reason)
    except Exception as exc:  # noqa: BLE001 — seule une base sans la 190 refuse « paywall »
        if reason != CV_PAYWALL or "proposal_error_check" not in str(exc):
            raise
        # La valeur admise la plus proche avant la 190 : « pas ouvertes sur ton compte ».
        tell("closed")


def _cv_fail_waiting(client, user_id: str, reason: str, retry_at=None) -> None:
    waiting = [r["id"] for r in _cv_waiting(_cv_lines(client, user_id))]
    _cv_line_failed(client, user_id, waiting, reason, retry_at)


def _cv_profile(client, user_id: str, backend: str) -> str:
    """Le profil candidat du compte comme source (faits de parcours seulement) : le fichier
    local du propriétaire sur son Mac, la base pour tout autre compte. Absent ou illisible :
    pas de profil, la fiche se propose depuis le CV seul."""
    try:
        if backend == routing.CLI:
            from apply import profile as prof

            data = prof.closed_profile(prof.load_profile())
        else:
            from apply import cloud

            data, _bank, _documents = cloud.load_profile(client, user_id, None, sealed_part=False)
    except Exception:  # noqa: BLE001 — profil absent, refusé ou illisible : le CV suffit
        return ""
    return cv_sheet.profile_text(data)


def _cv_close(client, job_id: str, status: str, detail: str | None = None) -> None:
    client.table("llm_job").update(
        {"status": status, "finished_at": now().isoformat(), "last_error": detail}
    ).eq("id", job_id).eq("status", "running").execute()


def run_cv_sheet_job(
    client, job: dict, backend: str, *, log=print, max_lines: int = CV_RUN_LINES
) -> str:
    """Propose la fiche des lignes demandées d'un compte, `max_lines` au plus par passage.

    Même routage que tout job d'IA (le propriétaire sur son abonnement, un autre compte sur
    l'API, jamais l'inverse) ; pour l'API : interrupteur du service, plafond global, plafond et
    quota mensuel du compte vérifiés AVANT chaque appel. Rend « queued » quand il reste des
    lignes (le job repasse), « done » sinon. Ni ligne du CV ni adresse dans un journal."""
    job_id, user_id = job["id"], job["user_id"]
    rows = (
        client.table("llm_job")
        .select("id,user_id,kind,status,attempts")
        .eq("id", job_id)
        .execute()
        .data
    )
    job = rows[0] if rows else job
    if job.get("status") not in ("queued", "waiting"):
        log(f"  · {job_id[:8]} fiches du CV déjà prises — ignoré")
        return "skipped"
    who = str(user_id)[:8]
    email = email_of(client, user_id)
    wanted = routing.backend_for(email)
    if not email or wanted != backend:
        to = "compte inconnu" if not email else f"compte → {wanted}"
        detail = f"routage refusé : {to}, worker {backend}"
        _update(client, job_id, status="failed", finished_at=now().isoformat(), last_error=detail)
        _cv_fail_waiting(client, user_id, "error")
        log(f"  ✗ {job_id[:8]} fiches du CV (compte {who}) : {detail}")
        return "failed"
    if not _claim(
        client,
        job_id,
        status="running",
        attempts=int(job.get("attempts") or 0) + 1,
        started_at=now().isoformat(),
        last_error=None,
        worker=f"{socket.gethostname()}:{os.getpid()}",
    ):
        log(f"  · {job_id[:8]} fiches du CV déjà prises par un autre worker — ignoré")
        return "skipped"
    try:
        route = routing.resolve_for_user(email, failure_mode="none")
    except (routing.BackendUnavailable, routing.RoutingError) as e:
        _cv_fail_waiting(client, user_id, "error")
        _cv_close(client, job_id, "failed", str(e).replace(email, "[compte]")[:300])
        log(f"  ✗ {job_id[:8]} fiches du CV (compte {who}) : routage indisponible")
        return "failed"
    _bound_capture_call(route.client, timeout=cv_sheet.CALL_TIMEOUT_S, lane="cv")
    profile = _cv_profile(client, user_id, route.backend)
    done = failures = 0
    while done < max_lines:
        lines = _cv_lines(client, user_id)
        waiting = _cv_waiting(lines)
        if not waiting:
            break
        target = waiting[0]
        asked = target["requested_at"]  # la demande servie par CET appel
        if route.backend == routing.SDK:
            stop = None
            try:
                if not plans.cv_public_open():
                    stop = ("closed", None, f"{plans.CV_PUBLIC_ENV}=0")
                else:
                    routing.check_quota(
                        client,
                        user_id,
                        estimated_usd=plans.estimate_usd(cv_sheet.KIND, 1),
                        kind=cv_sheet.KIND,
                        items=1,
                        engaged=routing.engaged_usd(client, exclude_job_id=job_id),
                    )
            except routing.GlobalCapReached:
                stop = ("cap", None, "plafond global atteint")
            except routing.NoSubscription:
                # Avant le quota : sans abonnement, ce n'est pas « le quota du mois » qui manque.
                stop = (CV_PAYWALL, None, "abonnement requis")
            except routing.QuotaExceeded as e:
                stop = ("quota", e.retry_at, "quota du mois atteint")
            if stop:
                reason, retry_at, detail = stop
                _cv_line_failed(client, user_id, [r["id"] for r in waiting], reason, retry_at)
                _cv_close(client, job_id, "failed", detail)
                log(f"  ✗ {job_id[:8]} fiches du CV (compte {who}) : {reason}")
                return "failed"
        route.client.stats = llm.Stats()  # l'usage de CET appel, pas celui des précédents
        try:
            proposal, rejected = cv_sheet.propose(route.client, lines, target["id"], profile)
        except Exception as exc:  # noqa: BLE001 — la ligne dit l'échec, les autres continuent
            failures += 1
            _cv_line_failed(client, user_id, [target["id"]], "error", asked=asked)
            why = _capture_failure(exc)
            log(f"  ✗ {job_id[:8]} fiche {target['id'][:8]} (compte {who}) : {why}")
            if failures >= CV_MAX_FAILURES:
                _cv_fail_waiting(client, user_id, "error")
                break
            continue
        finally:
            try:
                routing.record_usage(
                    client, route, user_id=user_id, job_id=job_id, kind=cv_sheet.KIND, items=1
                )
            except Exception as exc:  # noqa: BLE001 — le comptage ne fait pas échouer la fiche
                log(f"  ⚠ {job_id[:8]} usage non enregistré ({type(exc).__name__})")
        failures = 0
        client.table("cv_line").update(
            {
                "proposal": proposal,
                "proposal_at": now().isoformat(),
                "proposal_model": route.client.model,
                "proposal_error": None,
            }
        ).eq("id", target["id"]).eq("user_id", user_id).execute()
        # Redemandée pendant l'appel : la demande reste, la ligne repassera.
        client.table("cv_line").update({"requested_at": None}).eq("id", target["id"]).eq(
            "user_id", user_id
        ).eq("requested_at", asked).execute()
        done += 1
        log(f"  ✓ {job_id[:8]} fiche {target['id'][:8]} proposée ({rejected} écarté(s))")
    if _cv_waiting(_cv_lines(client, user_id)):
        requeue = {"status": "queued", "started_at": None}
        client.table("llm_job").update(requeue).eq("id", job_id).eq("status", "running").execute()
        return "queued"
    _cv_close(client, job_id, "done")
    # Une ligne demandée juste avant la fermeture n'a vu qu'un job « running » : on en rouvre un.
    if _cv_waiting(_cv_lines(client, user_id)):
        with contextlib.suppress(Exception):
            client.table("llm_job").insert(
                {"user_id": user_id, "kind": cv_sheet.KIND, "backend": backend, "payload": {}}
            ).execute()
    return "done"


def pick_cv_jobs(client, backend: str, limit: int = 2, kind: str = cv_sheet.KIND) -> list[dict]:
    """Les jobs « Mon CV » (`kind` : fiches ou jury) en file pour CE backend, les plus anciens
    d'abord."""
    return (
        client.table("llm_job")
        .select(_LANE_PICK_COLUMNS)
        .eq("backend", backend)
        .eq("kind", kind)
        .in_("status", ["queued", "waiting"])
        # Un job remis en file après une ligne repasse derrière les autres comptes (tour à tour).
        .order("updated_at")
        .limit(limit)
        .execute()
        .data
    )


# --- « Mon CV » adapté à une offre : job `cv_jury` (migration 179) --------------------------
#
# Un job par compte (index de la 018) passe sur ses Adaptations en attente : le Jury
# (`jury_status` = queued : trois Juges en même temps, une passe = 1 du quota « fiches de Mon
# CV ») puis la Demande en plus (`request_status` = queued : un appel, compté dans la dépense
# mais pas comme un nouveau jury). Ce qui ne peut pas être fait (quota, plafond, service coupé,
# panne, offre que le compte ne voit pas) se dit SUR l'Adaptation, jamais dans la file avec du
# contenu. Le worker ne lit jamais l'en-tête du PDF (coordonnées) et n'écrit que le jury et les
# Corrections de la demande. Relancé pendant l'appel : sa réponse n'est pas écrite (le nouveau CV
# de base passera au tour suivant).

CV_JURY_LANE = 1  # voie rapide : une Adaptation par passage
CV_JURY_RUN = 5  # passe ordinaire
_CV_ADAPT_COLUMNS = (
    "id,user_id,opportunity_id,base,jury_status,jury_requested_at,request,request_status,"
    "request_count,request_corrections,scope,targets"
)


def _cv_adaptations_waiting(client, user_id: str) -> list[dict]:
    rows = (
        client.table("cv_adaptation")
        .select(_CV_ADAPT_COLUMNS)
        .eq("user_id", user_id)
        .execute()
        .data
    )
    waiting = [r for r in rows if "queued" in (r.get("jury_status"), r.get("request_status"))]
    return sorted(waiting, key=lambda r: str(r.get("jury_requested_at") or ""))


def _cv_adapt_write(client, row: dict, fields: dict, **same) -> None:
    """Écrit sur l'Adaptation SI elle n'a pas été relancée depuis la lecture (et, pour la
    demande, si aucune autre demande n'est arrivée : `same`)."""
    # `minimal` : PostgREST ne relit pas la ligne (le worker n'a pas le droit de lire `header`).
    query = (
        client.table("cv_adaptation")
        .update(fields, returning=ReturnMethod.minimal)
        .eq("id", row["id"])
        .eq("user_id", row["user_id"])
        .eq("jury_requested_at", row["jury_requested_at"])
    )
    for column, value in same.items():
        query = query.eq(column, value)
    query.execute()


def _cv_mark_failed(client, row: dict, reason: str, retry_at=None) -> None:
    """Ce qui attendait sur l'Adaptation (le jury, la demande, ou les deux) dit l'échec."""
    fields: dict = {}
    if row.get("jury_status") == "queued":
        fields["jury_status"] = reason
        fields["jury_retry_at"] = retry_at.isoformat() if retry_at else None
    if row.get("request_status") == "queued":
        fields["request_status"] = reason
    if fields:
        _cv_adapt_write(client, row, fields)


def _cv_offer(client, row: dict, owner: bool) -> dict | None:
    """L'offre de l'Adaptation, si ce compte la voit (même règle que la 033 : jamais une offre
    réservée au propriétaire, ni l'offre privée d'un autre compte, lue pour lui). Le Crible
    (198) n'a pas d'offre : il lit les Cibles que la base a copiées."""
    if row.get("scope") == "base":
        return cv_jury.targets_offer(row.get("targets"))
    rows = (
        client.table("opportunity")
        .select("id,title,company,location,description,owner_only,added_by")
        .eq("id", row["opportunity_id"])
        .execute()
        .data
    )
    offer = rows[0] if rows else None
    if not offer:
        return None
    added_by = offer.get("added_by")
    if added_by is not None and added_by != row["user_id"]:
        return None
    if added_by is None and offer.get("owner_only") and not owner:
        return None
    return offer


def _cv_sheets(client, user_id: str, base: list[dict]) -> dict[str, dict]:
    """Ce que la personne a écrit sur les Lignes copiées (ses notes : une Source)."""
    ids = [str(r["id"]) for r in base if r.get("id")]
    if not ids:
        return {}
    rows = (
        client.table("cv_line")
        .select("id,sheet")
        .eq("user_id", user_id)
        .in_("id", ids)
        .execute()
        .data
    )
    return {r["id"]: r.get("sheet") or {} for r in rows}


def _cv_budget(client, route, user_id: str, job_id: str, items: int, kind: str = cv_jury.KIND):
    """None si l'appel peut partir ; sinon (raison, reprise) — service coupé, plafond, quota.
    Même règle pour le Jury et la Discussion (`kind` : leur quota)."""
    if route.backend != routing.SDK:
        return None
    try:
        if not plans.cv_public_open():
            return ("closed", None)
        routing.check_quota(
            client,
            user_id,
            estimated_usd=plans.estimate_usd(kind, 1),
            kind=kind,
            items=items,
            engaged=routing.engaged_usd(client, exclude_job_id=job_id),
        )
    except routing.GlobalCapReached:
        return ("cap", None)
    except routing.QuotaExceeded as e:
        return ("quota", e.retry_at)
    return None


def _cv_usage(
    client, route, user_id: str, job_id: str, items: int, log, kind: str = cv_jury.KIND
) -> None:
    try:
        routing.record_usage(client, route, user_id=user_id, job_id=job_id, kind=kind, items=items)
    except Exception as exc:  # noqa: BLE001 — le comptage ne fait pas échouer la passe
        log(f"  ⚠ {job_id[:8]} usage non enregistré ({type(exc).__name__})")


def _cv_jury_pass(client, route, row: dict, src, job_id: str, who: str, log) -> bool:
    """Le Jury d'une Adaptation. Vrai s'il a pu lire (la demande peut suivre)."""
    stop = _cv_budget(client, route, row["user_id"], job_id, 1)
    if stop:
        _cv_mark_failed(client, row, *stop)
        log(f"  ✗ {job_id[:8]} jury (compte {who}) : {stop[0]}")
        return False
    route.client.stats = llm.Stats()  # l'usage de CETTE passe, pas celui des précédentes
    try:
        reading = cv_jury.run_jury(route.client, src, log=log)
    except Exception as exc:  # noqa: BLE001 — l'Adaptation dit l'échec, les autres continuent
        _cv_mark_failed(client, row, "error")
        log(f"  ✗ {job_id[:8]} jury {row['id'][:8]} (compte {who}) : {_capture_failure(exc)}")
        return False
    finally:
        _cv_usage(client, route, row["user_id"], job_id, 1, log)
    _cv_adapt_write(
        client,
        row,
        {
            "objections": reading.objections,
            "verdicts": reading.verdicts,
            "battle": reading.battle,
            "jury_status": "done",
            "jury_at": now().isoformat(),
            "jury_model": route.client.model,
            "jury_retry_at": None,
        },
    )
    log(
        f"  ✓ {job_id[:8]} jury {row['id'][:8]} : {len(reading.objections)} objection(s), "
        f"{reading.rejected} écart(s)"
    )
    return True


def _cv_request_pass(client, route, row: dict, src, job_id: str, who: str, log) -> None:
    """La Demande en plus : ses Corrections s'AJOUTENT aux précédentes."""
    count = row.get("request_count")
    stop = _cv_budget(client, route, row["user_id"], job_id, 0)
    if stop:
        _cv_adapt_write(client, row, {"request_status": stop[0]}, request_count=count)
        log(f"  ✗ {job_id[:8]} demande (compte {who}) : {stop[0]}")
        return
    before = list(row.get("request_corrections") or [])
    route.client.stats = llm.Stats()
    try:
        added, rejected = cv_jury.run_request(route.client, src, start=len(before) + 1)
    except Exception as exc:  # noqa: BLE001
        _cv_adapt_write(client, row, {"request_status": "error"}, request_count=count)
        log(f"  ✗ {job_id[:8]} demande {row['id'][:8]} (compte {who}) : {_capture_failure(exc)}")
        return
    finally:
        _cv_usage(client, route, row["user_id"], job_id, 0, log)
    # Une seule écriture, gardée : une autre demande arrivée pendant l'appel sera lue au tour
    # suivant (celle-ci ne la marque pas « lue »).
    _cv_adapt_write(
        client,
        row,
        {
            "request_corrections": before + added,
            "request_status": "done",
            "request_at": now().isoformat(),
        },
        request_count=count,
    )
    log(
        f"  ✓ {job_id[:8]} demande {row['id'][:8]} : {len(added)} correction(s), "
        f"{rejected} écart(s)"
    )


def run_cv_jury_job(
    client, job: dict, backend: str, *, log=print, max_adaptations: int = CV_JURY_RUN
) -> str:
    """Le Jury et les Demandes en plus des Adaptations d'un compte, `max_adaptations` au plus
    par passage. Même routage que tout job d'IA (le propriétaire sur son abonnement, un autre
    compte sur l'API, jamais l'inverse) ; pour l'API, interrupteur `KAIRO_CV_PUBLIC`, plafond
    global, plafond et quota du compte vérifiés AVANT chaque appel. Rend « queued » quand il
    reste des Adaptations en attente, « done » sinon. Ni Ligne du CV ni adresse dans un journal."""
    job_id, user_id = job["id"], job["user_id"]
    rows = (
        client.table("llm_job")
        .select("id,user_id,kind,status,attempts")
        .eq("id", job_id)
        .execute()
        .data
    )
    job = rows[0] if rows else job
    if job.get("status") not in ("queued", "waiting"):
        log(f"  · {job_id[:8]} jury déjà pris — ignoré")
        return "skipped"
    who = str(user_id)[:8]
    email = email_of(client, user_id)
    wanted = routing.backend_for(email)
    if not email or wanted != backend:
        to = "compte inconnu" if not email else f"compte → {wanted}"
        detail = f"routage refusé : {to}, worker {backend}"
        _update(client, job_id, status="failed", finished_at=now().isoformat(), last_error=detail)
        for row in _cv_adaptations_waiting(client, user_id):
            _cv_mark_failed(client, row, "error")
        log(f"  ✗ {job_id[:8]} jury (compte {who}) : {detail}")
        return "failed"
    if not _claim(
        client,
        job_id,
        status="running",
        attempts=int(job.get("attempts") or 0) + 1,
        started_at=now().isoformat(),
        last_error=None,
        worker=f"{socket.gethostname()}:{os.getpid()}",
    ):
        log(f"  · {job_id[:8]} jury déjà pris par un autre worker — ignoré")
        return "skipped"
    try:
        route = routing.resolve_for_user(email, failure_mode="none")
    except (routing.BackendUnavailable, routing.RoutingError) as e:
        for row in _cv_adaptations_waiting(client, user_id):
            _cv_mark_failed(client, row, "error")
        _cv_close(client, job_id, "failed", str(e).replace(email, "[compte]")[:300])
        log(f"  ✗ {job_id[:8]} jury (compte {who}) : routage indisponible")
        return "failed"
    _bound_capture_call(
        route.client, timeout=cv_jury.CALL_TIMEOUT_S, lane="cv-jury", slots=len(cv_jury.JUDGES)
    )
    profile = _cv_profile(client, user_id, route.backend)
    owner = routing.is_owner(email)
    done = 0
    seen: set[str] = set()
    while done < max_adaptations:
        waiting = [r for r in _cv_adaptations_waiting(client, user_id) if r["id"] not in seen]
        if not waiting:
            break
        row = waiting[0]
        seen.add(row["id"])
        done += 1
        offer = _cv_offer(client, row, owner)
        if offer is None:
            _cv_mark_failed(client, row, "error")
            log(
                f"  ✗ {job_id[:8]} jury {row['id'][:8]} (compte {who}) : "
                "offre non lisible pour ce compte"
            )
            continue
        base = row.get("base") or []
        sheets = _cv_sheets(client, user_id, base)
        src = cv_jury.Sources.of(base, sheets, profile, offer)
        if row.get("jury_status") == "queued" and not _cv_jury_pass(
            client, route, row, src, job_id, who, log
        ):
            continue
        if row.get("request_status") == "queued":
            # La demande appartient à une passe lue (et comptée) : jamais sans jury, ni vide.
            jury_read = row.get("jury_status") in ("queued", "done")
            if not jury_read or not str(row.get("request") or "").strip():
                stopped = row.get("jury_status") in ("quota", "cap", "closed")
                reason = row.get("jury_status") if stopped else "error"
                _cv_adapt_write(client, row, {"request_status": reason})
                continue
            asked = cv_jury.Sources.of(base, sheets, profile, offer, request=str(row["request"]))
            _cv_request_pass(client, route, row, asked, job_id, who, log)
    # Il en reste (trop pour ce passage, ou relancée pendant l'appel) : le job repasse.
    if _cv_adaptations_waiting(client, user_id):
        requeue = {"status": "queued", "started_at": None}
        client.table("llm_job").update(requeue).eq("id", job_id).eq("status", "running").execute()
        return "queued"
    _cv_close(client, job_id, "done")
    # Une Adaptation demandée juste avant la fermeture n'a vu qu'un job « running » : on en
    # rouvre un.
    if _cv_adaptations_waiting(client, user_id):
        with contextlib.suppress(Exception):
            client.table("llm_job").insert(
                {"user_id": user_id, "kind": cv_jury.KIND, "backend": backend, "payload": {}}
            ).execute()
    return "done"


# --- « Mon CV » : la Discussion d'une Ligne, job `cv_chat` (migration 198) -----------------------
#
# Un job par compte (index de la 018) passe sur ses Discussions en file (`cv_line_chat.status` =
# queued) : un tour = un appel = 1 du quota « tours de Discussion ». Le tour range la Fiche de la
# Ligne (colonne du worker) puis ajoute la question suivante de Kairo — seulement si la personne
# n'a rien envoyé pendant l'appel (garde sur `requested_at` : sinon le tour suivant reprend tout).
# Ce qui ne peut pas être fait (quota, plafond, service coupé, panne) se dit SUR la Discussion,
# jamais dans la file avec du contenu. Ni message ni Ligne dans un journal.

CV_CHAT_LANE = 1  # voie rapide : une Discussion par passage, la personne attend sa question
CV_CHAT_RUN = 10  # passe ordinaire
_CV_CHAT_LINE_COLUMNS = "id,user_id,position,kind,section,parent_id,text,sheet"
_CV_CHAT_MESSAGE_COLUMNS = "id,author,kind,title,body,created_at"


def _cv_chats_waiting(client, user_id: str) -> list[dict]:
    rows = (
        client.table("cv_line_chat")
        .select("line_id,user_id,status,requested_at,fiche")
        .eq("user_id", user_id)
        .eq("status", "queued")
        .execute()
        .data
    )
    # Des copies : la garde compare à ce qui a été LU, même si la ligne change pendant l'appel.
    return sorted((dict(r) for r in rows), key=lambda r: str(r.get("requested_at") or ""))


def _cv_chat_write(client, chat: dict, fields: dict) -> bool:
    """Écrit sur la Discussion SI rien n'est arrivé depuis la lecture (même demande). Vrai si
    l'écriture a eu lieu."""
    rows = (
        client.table("cv_line_chat")
        .update(fields)
        .eq("line_id", chat["line_id"])
        .eq("user_id", chat["user_id"])
        .eq("requested_at", chat["requested_at"])
        .execute()
        .data
    )
    return bool(rows)


def _cv_chat_sources(client, chat: dict, profile: str) -> cv_chat.Sources | None:
    user_id, line_id = chat["user_id"], chat["line_id"]
    lines = (
        client.table("cv_line").select(_CV_CHAT_LINE_COLUMNS).eq("user_id", user_id).execute().data
    )
    if not any(r["id"] == line_id for r in lines):
        return None
    messages = (
        client.table("cv_line_message")
        .select(_CV_CHAT_MESSAGE_COLUMNS)
        .eq("user_id", user_id)
        .eq("line_id", line_id)
        .order("created_at")
        .execute()
        .data
    )
    line = next(r for r in lines if r["id"] == line_id)
    sheet = line.get("sheet") if isinstance(line.get("sheet"), dict) else {}
    person_items = [i for i in sheet.get("items") or [] if isinstance(i, dict)]
    return cv_chat.Sources.of(
        lines,
        line_id,
        messages,
        profile=profile,
        person_items=person_items,
        fiche=chat.get("fiche") or {},
        seen=[k for k in sheet.get("seen") or [] if isinstance(k, str)],
    )


def _cv_chat_turn(client, route, chat: dict, src, job_id: str, who: str, log) -> None:
    stop = _cv_budget(client, route, chat["user_id"], job_id, 1, kind=cv_chat.KIND)
    if stop:
        reason, retry_at = stop
        _cv_chat_write(
            client, chat, {"status": reason, "retry_at": retry_at.isoformat() if retry_at else None}
        )
        log(f"  ✗ {job_id[:8]} discussion (compte {who}) : {reason}")
        return
    route.client.stats = llm.Stats()
    try:
        got = cv_chat.turn(route.client, src)
    except Exception as exc:  # noqa: BLE001 — la Discussion dit l'échec, les autres continuent
        _cv_chat_write(client, chat, {"status": "error"})
        log(f"  ✗ {job_id[:8]} discussion (compte {who}) : {_capture_failure(exc)}")
        return
    finally:
        _cv_usage(client, route, chat["user_id"], job_id, 1, log, kind=cv_chat.KIND)
    at = now().isoformat()
    written = _cv_chat_write(
        client,
        chat,
        {
            "fiche": {"v": 1, "items": got.fiche, "removed": got.removed},
            "fiche_at": at,
            "model": route.client.model,
            "status": "done",
            "answered_at": at,
            "retry_at": None,
        },
    )
    if not written:
        log(
            f"  · {job_id[:8]} discussion (compte {who}) : message arrivé pendant l'appel, "
            "tour repris"
        )
        return
    if got.reply:
        try:
            client.table("cv_line_message").insert(
                {
                    "user_id": chat["user_id"],
                    "line_id": chat["line_id"],
                    "author": "kairo",
                    "body": got.reply,
                }
            ).execute()
        except Exception as exc:  # noqa: BLE001 — la fiche est écrite ; seule la question manque
            log(f"  ⚠ {job_id[:8]} question de Kairo non écrite ({type(exc).__name__})")
    log(
        f"  ✓ {job_id[:8]} discussion : fiche de {len(got.fiche)} élément(s), "
        f"{got.rejected} écart(s)"
    )


def run_cv_chat_job(
    client, job: dict, backend: str, *, log=print, max_chats: int = CV_CHAT_RUN
) -> str:
    """Les tours de Discussion en file d'un compte, `max_chats` au plus par passage. Même
    routage que tout job d'IA (le propriétaire sur son abonnement, un autre compte sur l'API,
    jamais l'inverse) ; pour l'API, interrupteur `KAIRO_CV_PUBLIC`, plafond global, plafond et
    quota du compte vérifiés AVANT chaque appel. Rend « queued » quand il reste des tours en
    file, « done » sinon."""
    job_id, user_id = job["id"], job["user_id"]
    rows = (
        client.table("llm_job")
        .select("id,user_id,kind,status,attempts")
        .eq("id", job_id)
        .execute()
        .data
    )
    job = rows[0] if rows else job
    if job.get("status") not in ("queued", "waiting"):
        log(f"  · {job_id[:8]} discussion déjà prise — ignorée")
        return "skipped"
    who = str(user_id)[:8]
    email = email_of(client, user_id)
    wanted = routing.backend_for(email)
    if not email or wanted != backend:
        to = "compte inconnu" if not email else f"compte → {wanted}"
        detail = f"routage refusé : {to}, worker {backend}"
        _update(client, job_id, status="failed", finished_at=now().isoformat(), last_error=detail)
        for chat in _cv_chats_waiting(client, user_id):
            _cv_chat_write(client, chat, {"status": "error"})
        log(f"  ✗ {job_id[:8]} discussion (compte {who}) : {detail}")
        return "failed"
    if not _claim(
        client,
        job_id,
        status="running",
        attempts=int(job.get("attempts") or 0) + 1,
        started_at=now().isoformat(),
        last_error=None,
        worker=f"{socket.gethostname()}:{os.getpid()}",
    ):
        log(f"  · {job_id[:8]} discussion déjà prise par un autre worker — ignorée")
        return "skipped"
    try:
        route = routing.resolve_for_user(email, failure_mode="none")
    except (routing.BackendUnavailable, routing.RoutingError) as e:
        for chat in _cv_chats_waiting(client, user_id):
            _cv_chat_write(client, chat, {"status": "error"})
        _cv_close(client, job_id, "failed", str(e).replace(email, "[compte]")[:300])
        log(f"  ✗ {job_id[:8]} discussion (compte {who}) : routage indisponible")
        return "failed"
    _bound_capture_call(route.client, timeout=cv_chat.CALL_TIMEOUT_S, lane="cv-chat")
    profile = _cv_profile(client, user_id, route.backend)
    done = 0
    seen: set[str] = set()
    while done < max_chats:
        waiting = [c for c in _cv_chats_waiting(client, user_id) if c["line_id"] not in seen]
        if not waiting:
            break
        chat = waiting[0]
        seen.add(chat["line_id"])
        done += 1
        src = _cv_chat_sources(client, chat, profile)
        if src is None:
            _cv_chat_write(client, chat, {"status": "error"})
            continue
        _cv_chat_turn(client, route, chat, src, job_id, who, log)
    if _cv_chats_waiting(client, user_id):
        requeue = {"status": "queued", "started_at": None}
        client.table("llm_job").update(requeue).eq("id", job_id).eq("status", "running").execute()
        return "queued"
    _cv_close(client, job_id, "done")
    # Un message envoyé juste avant la fermeture n'a vu qu'un job « running » : on en rouvre un.
    if _cv_chats_waiting(client, user_id):
        with contextlib.suppress(Exception):
            client.table("llm_job").insert(
                {"user_id": user_id, "kind": cv_chat.KIND, "backend": backend, "payload": {}}
            ).execute()
    return "done"


# --- Entretiens : la Réponse de référence d'un exercice, job `interview_reference` (249) ------
#
# Un job par compte (index de la 018) vide ses réponses demandées (`interview_reference.status` =
# queued) : une réponse = un appel = 1 du quota du mois. Le worker ne lit que la question
# (`interview_reference_work`) et n'écrit que la réponse. Ce qui ne peut pas être fait (abonnement,
# quota, plafond, service coupé, panne) se dit SUR l'exercice, jamais dans la file. Une réponse déjà
# écrite reste lisible si sa nouvelle version échoue. Ni question ni réponse dans un journal.

REFERENCE_LANE = 2  # voie rapide : deux réponses par passage, la Capture n'attend pas derrière
REFERENCE_RUN = 20  # passe ordinaire
REFERENCE_MAX_FAILURES = 3


def _references_waiting(client, user_id: str, limit: int = 60) -> list[dict]:
    """Les questions dont la réponse est demandée, les plus anciennes demandes d'abord."""
    params = {"p_user": user_id, "p_limit": limit}
    return client.rpc("interview_reference_work", params).execute().data or []


def _reference_write(client, user_id: str, row: dict, fields: dict) -> bool:
    """Écrit SI la demande est toujours celle que l'appel servait (redemandée : elle repassera)."""
    rows = (
        client.table("interview_reference")
        .update(fields)
        .eq("exercise_id", row["exercise_id"])
        .eq("user_id", user_id)
        .eq("requested_at", row["requested_at"])
        .execute()
        .data
    )
    return bool(rows)


def _reference_failed(client, user_id: str, rows: list[dict], reason: str, retry_at=None) -> None:
    at = retry_at.isoformat() if retry_at is not None else None
    for row in rows:
        _reference_write(
            client, user_id, row, {"status": "failed", "error": reason, "retry_at": at}
        )


def _reference_stop(client, route, user_id: str, job_id: str):
    """None si l'appel peut partir ; sinon (raison, reprise). Vérifié AVANT chaque appel facturé."""
    if route.backend != routing.SDK:
        return None
    if not plans.reference_public_open():
        return ("closed", None)
    try:
        routing.check_quota(
            client,
            user_id,
            estimated_usd=plans.estimate_usd(interview_reference.KIND, 1),
            kind=interview_reference.KIND,
            items=1,
            engaged=routing.engaged_usd(client, exclude_job_id=job_id),
        )
    except routing.GlobalCapReached:
        return ("cap", None)
    except routing.NoSubscription:
        return ("paywall", None)
    except routing.QuotaExceeded as e:
        return ("quota", e.retry_at)
    return None


def run_interview_reference_job(
    client, job: dict, backend: str, *, log=print, max_answers: int = REFERENCE_RUN
) -> str:
    """Écrit les réponses de référence demandées d'un compte, `max_answers` au plus par passage.
    Même routage que tout job d'IA (le propriétaire sur son abonnement, un autre compte sur l'API,
    jamais l'inverse). Rend « queued » quand il en reste (le job repasse), « done » sinon."""
    job_id, user_id = job["id"], job["user_id"]
    rows = (
        client.table("llm_job")
        .select("id,user_id,kind,status,attempts")
        .eq("id", job_id)
        .execute()
        .data
    )
    job = rows[0] if rows else job
    if job.get("status") not in ("queued", "waiting"):
        log(f"  · {job_id[:8]} réponses de référence déjà prises — ignoré")
        return "skipped"
    who = str(user_id)[:8]
    email = email_of(client, user_id)
    wanted = routing.backend_for(email)
    if not email or wanted != backend:
        to = "compte inconnu" if not email else f"compte → {wanted}"
        detail = f"routage refusé : {to}, worker {backend}"
        _update(client, job_id, status="failed", finished_at=now().isoformat(), last_error=detail)
        _reference_failed(client, user_id, _references_waiting(client, user_id), "error")
        log(f"  ✗ {job_id[:8]} réponses de référence (compte {who}) : {detail}")
        return "failed"
    if not _claim(
        client,
        job_id,
        status="running",
        attempts=int(job.get("attempts") or 0) + 1,
        started_at=now().isoformat(),
        last_error=None,
        worker=f"{socket.gethostname()}:{os.getpid()}",
    ):
        log(f"  · {job_id[:8]} réponses de référence déjà prises par un autre worker — ignoré")
        return "skipped"
    try:
        route = routing.resolve_for_user(email, failure_mode="none")
    except (routing.BackendUnavailable, routing.RoutingError) as e:
        _reference_failed(client, user_id, _references_waiting(client, user_id), "error")
        _cv_close(client, job_id, "failed", str(e).replace(email, "[compte]")[:300])
        log(f"  ✗ {job_id[:8]} réponses de référence (compte {who}) : routage indisponible")
        return "failed"
    _bound_capture_call(route.client, timeout=interview_reference.CALL_TIMEOUT_S, lane="reference")
    done = failures = 0
    while done + failures < max_answers:
        waiting = _references_waiting(client, user_id)
        if not waiting:
            break
        stop = _reference_stop(client, route, user_id, job_id)
        if stop:
            reason, retry_at = stop
            _reference_failed(client, user_id, waiting, reason, retry_at)
            _cv_close(client, job_id, "failed", f"réponses de référence : {reason}")
            log(f"  ✗ {job_id[:8]} réponses de référence (compte {who}) : {reason}")
            return "failed"
        row = waiting[0]
        route.client.stats = llm.Stats()  # l'usage de CET appel, pas celui des précédents
        try:
            body = interview_reference.write(route.client, row)
        except Exception as exc:  # noqa: BLE001 — l'exercice dit l'échec, les autres continuent
            failures += 1
            log(f"  ✗ {job_id[:8]} référence (compte {who}) : {_capture_failure(exc)}")
            broken = failures >= REFERENCE_MAX_FAILURES
            _reference_failed(client, user_id, waiting if broken else [row], "error")
            if broken:
                break
            continue
        finally:
            _cv_usage(client, route, user_id, job_id, 1, log, kind=interview_reference.KIND)
        fields = {
            "status": "ready",
            "body": body,
            "error": None,
            "retry_at": None,
            "model": route.client.model,
            "ready_at": now().isoformat(),
        }
        _reference_write(client, user_id, row, fields)
        done += 1
        log(f"  ✓ {job_id[:8]} réponse de référence écrite ({len(body)} caractères)")
    if _references_waiting(client, user_id, 1):
        requeue = {"status": "queued", "started_at": None}
        client.table("llm_job").update(requeue).eq("id", job_id).eq("status", "running").execute()
        return "queued"
    _cv_close(client, job_id, "done")
    # Demandée juste avant la fermeture, elle n'a vu qu'un job « running » : on en rouvre un.
    if _references_waiting(client, user_id, 1):
        with contextlib.suppress(Exception):
            client.table("llm_job").insert(
                {
                    "user_id": user_id,
                    "kind": interview_reference.KIND,
                    "backend": backend,
                    "payload": {},
                }
            ).execute()
    return "done"


# --- « Écrire à un labo » : job `lab_contact` (migration 211) ------------------------------
#
# Un job par compte vide ses demandes : publications à lire (OpenAlex, sans IA ni quota),
# puis brouillons en file — chacun un appel, compté comme un élément du quota mensuel. Ce qui
# ne peut pas être écrit (quota, plafond, service coupé, panne, réponse refusée par le code) se
# dit SUR le brouillon (`error`), jamais dans le journal avec du contenu.

LAB_DRAFTS_PER_PASS = lab_worker.DRAFTS_PER_PASS


def _lab_pending(client, user_id: str) -> bool:
    asked = (
        client.table("lab_contact")
        .select("id,papers_requested_at")
        .eq("user_id", user_id)
        .execute()
        .data
        or []
    )
    return any(r.get("papers_requested_at") for r in asked) or bool(
        lab_worker.queued_drafts(client, user_id)
    )


def _lab_fail_all(client, user_id: str, reason: str) -> None:
    """Routage refusé ou indisponible : chaque demande le dit, rien ne reste en file."""
    for draft in lab_worker.queued_drafts(client, user_id):
        lab_worker.set_draft(client, user_id, draft["id"], {"status": "failed", "error": reason})
    asked = client.table("lab_contact").select("id,papers_requested_at").eq("user_id", user_id)
    for contact in asked.execute().data or []:
        if contact.get("papers_requested_at"):
            lab_worker.set_contact(
                client,
                user_id,
                contact["id"],
                {"papers_requested_at": None, "papers_error": reason},
            )


def run_lab_job(client, job: dict, backend: str, *, log=print, get_json=None) -> str:
    """Les demandes « Écrire à un labo » d'un compte : publications, puis au plus
    `LAB_DRAFTS_PER_PASS` brouillons. Même routage que tout job d'IA (le propriétaire sur son
    abonnement, un autre compte sur l'API, jamais l'inverse) ; pour l'API : interrupteur du
    service, plafond global, plafond et quota mensuel du compte vérifiés AVANT chaque brouillon.
    Rend « queued » quand il reste des demandes, « done » sinon."""
    job_id, user_id = job["id"], job["user_id"]
    rows = client.table("llm_job").select("id,status,attempts").eq("id", job_id).execute().data
    job = {**job, **rows[0]} if rows else job
    if job.get("status") not in ("queued", "waiting"):
        log(f"  · {job_id[:8]} labo déjà pris — ignoré")
        return "skipped"
    who = str(user_id)[:8]
    email = email_of(client, user_id)
    wanted = routing.backend_for(email)
    if not email or wanted != backend:
        to = "compte inconnu" if not email else f"compte → {wanted}"
        detail = f"routage refusé : {to}, worker {backend}"
        _update(client, job_id, status="failed", finished_at=now().isoformat(), last_error=detail)
        _lab_fail_all(client, user_id, "error")
        log(f"  ✗ {job_id[:8]} labo (compte {who}) : {detail}")
        return "failed"
    if not _claim(
        client,
        job_id,
        status="running",
        attempts=int(job.get("attempts") or 0) + 1,
        started_at=now().isoformat(),
        last_error=None,
        worker=f"{socket.gethostname()}:{os.getpid()}",
    ):
        log(f"  · {job_id[:8]} labo déjà pris par un autre worker — ignoré")
        return "skipped"
    read = lab_worker.papers_pass(
        client, user_id, get_json=get_json or lab_worker.openalex_json, now=now()
    )
    if read:
        log(f"  ✓ {job_id[:8]} publications lues pour {read} responsable(s) (compte {who})")
    if lab_worker.queued_drafts(client, user_id):
        try:
            route = routing.resolve_for_user(email, failure_mode="none")
        except (routing.BackendUnavailable, routing.RoutingError) as e:
            _lab_fail_all(client, user_id, "error")
            _cv_close(client, job_id, "failed", str(e).replace(email, "[compte]")[:300])
            log(f"  ✗ {job_id[:8]} labo (compte {who}) : routage indisponible")
            return "failed"
        _bound_capture_call(route.client, timeout=cv_sheet.CALL_TIMEOUT_S, lane="lab")

        def before_call() -> str | None:
            if route.backend != routing.SDK:
                return None
            if not plans.lab_public_open():
                return "closed"
            try:
                routing.check_quota(
                    client,
                    user_id,
                    estimated_usd=plans.estimate_usd(lab_worker.KIND, 1),
                    kind=lab_worker.KIND,
                    items=1,
                    engaged=routing.engaged_usd(client, exclude_job_id=job_id),
                )
            except routing.GlobalCapReached:
                return "cap"
            except routing.QuotaExceeded:
                return "quota"
            return None

        def complete(system: str, user: str) -> str:
            route.client.stats = llm.Stats()  # l'usage de CET appel
            try:
                comp = route.client.complete_structured(
                    system, user, max_out=1500, schema=lab_contact.DRAFT_SCHEMA
                )
            finally:
                try:
                    routing.record_usage(
                        client, route, user_id=user_id, job_id=job_id, kind=lab_worker.KIND, items=1
                    )
                except Exception as exc:  # noqa: BLE001 — le comptage ne fait pas échouer
                    log(f"  ⚠ {job_id[:8]} usage non enregistré ({type(exc).__name__})")
            return json.dumps(comp.structured) if isinstance(comp.structured, dict) else comp.text

        done = lab_worker.drafts_pass(
            client,
            user_id,
            complete=complete,
            now=now(),
            model=route.client.model,
            limit=LAB_DRAFTS_PER_PASS,
            before_call=before_call,
        )
        log(f"  ✓ {job_id[:8]} {len(done)} brouillon(s) traité(s) (compte {who})")
    if _lab_pending(client, user_id):
        requeue = {"status": "queued", "started_at": None}
        client.table("llm_job").update(requeue).eq("id", job_id).eq("status", "running").execute()
        return "queued"
    _cv_close(client, job_id, "done")
    # Une demande arrivée juste avant la fermeture n'a vu qu'un job « running » : on en rouvre un.
    if _lab_pending(client, user_id):
        with contextlib.suppress(Exception):
            client.table("llm_job").insert(
                {"user_id": user_id, "kind": lab_worker.KIND, "backend": backend, "payload": {}}
            ).execute()
    return "done"


def pick_lab_jobs(client, backend: str, limit: int = 2) -> list[dict]:
    """Les jobs « Écrire à un labo » en file pour CE backend, tour à tour entre comptes."""
    return (
        client.table("llm_job")
        .select(_LANE_PICK_COLUMNS)
        .eq("backend", backend)
        .eq("kind", lab_worker.KIND)
        .in_("status", ["queued", "waiting"])
        .order("updated_at")
        .limit(limit)
        .execute()
        .data
    )


def pick_capture_jobs(client, backend: str, limit: int = 5) -> list[dict]:
    """Les jobs des voies rapides (notes, bilans) en file pour CE backend, les plus anciens
    d'abord."""
    return (
        client.table("llm_job")
        .select(_LANE_PICK_COLUMNS)
        .eq("backend", backend)
        .in_("kind", list(FAST_LANES))
        .in_("status", ["queued", "waiting"])
        .order("created_at")
        .limit(limit)
        .execute()
        .data
    )


def purge_captures(client, *, log=print) -> int:
    """Ménage des voies rapides (RPC `capture_job_purge` 115, `agenda_job_purge` 161) : une note
    ou un bilan ne reste pas en file — celui d'un écran fermé sans prévenir est effacé, son job
    annulé. Tous les comptes. La note de la Capture d'abord ; une RPC de bilan absente (161 pas
    encore appliquée) est dite au journal et n'arrête rien."""
    swept = client.rpc(CAPTURE_PURGE, {"p_minutes": CAPTURE_KEEP_MIN}).execute().data
    count = int(swept or 0)
    for name in LATER_PURGES:
        try:
            count += int(client.rpc(name, {"p_minutes": CAPTURE_KEEP_MIN}).execute().data or 0)
        except Exception as exc:  # noqa: BLE001 — migration pas encore appliquée
            log(f"  · ménage {name} indisponible ({type(exc).__name__})")
    if count:
        log(f"  · ménage : {count} note(s) ou bilan(s) effacé(s) de la file")
    return count


def lane_kinds() -> list[str]:
    """Tous les `kind` servis par la voie rapide (notes, bilans, Mon CV, Jury, Discussion, labo,
    réponses de référence)."""
    return [
        *FAST_LANES,
        cv_sheet.KIND,
        cv_chat.KIND,
        cv_jury.KIND,
        lab_worker.KIND,
        interview_reference.KIND,
    ]


def lane_has_work(client, backend: str) -> bool:
    """Une seule lecture (un id au plus) : y a-t-il quelque chose en file pour la voie rapide ?"""
    rows = (
        client.table("llm_job")
        .select("id")
        .eq("backend", backend)
        .in_("kind", lane_kinds())
        .in_("status", ["queued", "waiting"])
        .limit(1)
        .execute()
        .data
    )
    return bool(rows)


def lane_note(backend: str) -> Callable[[wakeup.Note], bool]:
    """Les notifications qui réveillent la voie rapide de CE backend."""
    kinds = set(lane_kinds())
    return lambda n: n.table == "llm_job" and n.backend == backend and n.kind in kinds


def serve_captures(
    client,
    backend: str,
    *,
    interval: float,
    stop: threading.Event,
    log=print,
    idle: float | None = None,
    waker: wakeup.Waker | None = None,
    filet: float | None = None,
) -> None:
    """Voie rapide des notes de la Capture, jusqu'à l'arrêt. Un incident (réseau, base) ne
    l'arrête pas : on repasse ; une coupure pour quota (402) l'endort 30 min (une ligne).

    Avec `waker` (écoute de `kairo_jobs`, migration 230) : réveillée par chaque job qui entre en
    file pour elle, sinon un seul regard (`lane_has_work`) toutes les `filet` secondes ; le
    ménage des notes ne passe que si une note ou un bilan est entré depuis peu. Sans écoute
    (pas d'URL, connexion perdue) : l'ancien rythme — serré (`interval`) pendant
    CAPTURE_HOT_MIN minutes après un job servi, sinon une sonde toutes les `idle` secondes."""
    idle = CAPTURE_IDLE_S.get(backend, interval) if idle is None else idle
    filet = wakeup.filet_s() if filet is None else filet
    gate = wakeup.QuotaGate("voie rapide", log)
    next_purge = now()
    hot_until = now()
    woken = True  # premier passage : un regard sur la file
    first = True  # et un ménage : la file a pu se remplir sans nous
    while not stop.is_set():
        listening = waker is not None and waker.listening
        wait = interval if now() < hot_until else max(interval, idle)
        try:
            if now() >= next_purge:
                next_purge = now() + timedelta(minutes=CAPTURE_PURGE_EVERY_MIN)
                if first or _purge_due(waker, listening):
                    purge_captures(client, log=log)
                first = False
            # Écoute : un regard (filet) seulement si aucune notification ne nous a réveillés.
            probe = not woken if listening else now() >= hot_until
            if probe and not lane_has_work(client, backend):
                gate.ok()
                woken = _lane_rest(waker, listening, wait, filet, next_purge, stop)
                continue
            hot_until = now() + timedelta(minutes=CAPTURE_HOT_MIN)
            wait = interval
            captures = pick_capture_jobs(client, backend)
            for job in captures:
                if stop.is_set():
                    break
                run_capture_job(client, job, backend, log=log)
            # « Mon CV » : une ligne par passage, entre deux regards sur les notes en file.
            for job in pick_cv_jobs(client, backend):
                if stop.is_set():
                    break
                run_cv_sheet_job(client, job, backend, log=log, max_lines=CV_LANE_LINES)
            # La Discussion d'une Ligne : la personne attend la question suivante.
            for job in pick_cv_jobs(client, backend, kind=cv_chat.KIND):
                if stop.is_set():
                    break
                run_cv_chat_job(client, job, backend, log=log, max_chats=CV_CHAT_LANE)
            # Le Jury d'une offre : la personne attend devant l'écran de relecture.
            for job in pick_cv_jobs(client, backend, kind=cv_jury.KIND):
                if stop.is_set():
                    break
                run_cv_jury_job(client, job, backend, log=log, max_adaptations=CV_JURY_LANE)
            # « Écrire à un labo » : quelqu'un attend son brouillon devant l'écran.
            for job in pick_lab_jobs(client, backend):
                if stop.is_set():
                    break
                run_lab_job(client, job, backend, log=log)
            # La réponse de référence d'une question d'entretien : demandée d'un clic dans la fiche.
            for job in pick_cv_jobs(client, backend, kind=interview_reference.KIND):
                if stop.is_set():
                    break
                run_interview_reference_job(
                    client, job, backend, log=log, max_answers=REFERENCE_LANE
                )
            gate.ok()
            if listening and captures:
                # Des notes ont été prises (5 au plus par passe) : d'autres attendent peut-être,
                # sans nouvelle notification. Repasser au rythme chaud, pas au filet.
                stop.wait(wait)
                woken = True
                continue
        except Exception as exc:  # noqa: BLE001
            rest = gate.check(exc)
            if rest is not None:
                stop.wait(rest)
                woken = True  # au réveil : un regard sur la file
                continue
            log(f"  ⚠ voie des captures interrompue ({type(exc).__name__}: {exc})")
        woken = _lane_rest(waker, listening, wait, filet, next_purge, stop)


def _purge_due(waker: wakeup.Waker | None, listening: bool) -> bool:
    """Le ménage des voies rapides (deux RPC) n'a d'objet que si une note ou un bilan est entré
    en file depuis CAPTURE_KEEP_MIN + 2 passages de ménage. Sans écoute, on ne le sait pas :
    toujours."""
    if not listening or waker is None:
        return True
    seen = waker.last_seen("llm_job", FAST_LANES)
    window = (CAPTURE_KEEP_MIN + 2 * CAPTURE_PURGE_EVERY_MIN) * 60
    return seen is not None and time.monotonic() - seen < window


def _lane_rest(waker, listening: bool, wait: float, filet: float, next_purge, stop) -> bool:
    """Le repos de la voie rapide ; True si une notification l'a réveillée."""
    if not listening:
        stop.wait(wait)
        return False
    until_purge = max(1.0, (next_purge - now()).total_seconds())
    return bool(waker.wait(min(filet, until_purge), stop.is_set))


def requeue_stale(client, backend: str, *, log=print) -> int:
    """Un job `running` dont le worker a disparu (arrêt brutal, redéploiement) ne serait
    plus jamais repris : `pick_jobs` ne lit que queued / waiting. On le remet en file ;
    son registre de lot est intact, la reprise ne repaie rien."""
    cutoff = (now() - timedelta(minutes=STALE_RUNNING_MIN[backend])).isoformat()
    rows = (
        client.table("llm_job")
        .update(
            {
                "status": "waiting",
                "run_after": now().isoformat(),
                "last_error": "worker disparu en cours de passe — remis en file",
            }
        )
        .in_("backend", backends_of(backend))
        .eq("status", "running")
        .lte("started_at", cutoff)
        .execute()
        .data
    )
    if rows:
        log(f"  · {len(rows)} job(s) resté(s) « running » remis en file")
    return len(rows or [])


def _all(build) -> list[dict]:
    """Toutes les lignes d'une lecture (PostgREST n'en rend que 1 000 à la fois)."""
    rows: list[dict] = []
    while True:
        page = build().range(len(rows), len(rows) + 999).execute().data
        rows += page
        if len(page) < 1000:
            return rows


def active_accounts(client, today: datetime) -> list[str]:
    """Comptes à noter aujourd'hui : accueil terminé, non propriétaire, non interne (la
    sentinelle, migration 210), abonnement en cours. Sans abonnement, plus aucune notation par
    l'IA (paywall du 19/10/2026). Le propriétaire est celui de LA BASE (`db.owner_id`) : Railway n'a
    pas ALLOWED_EMAIL, et sans cela il recevrait une notation `sdk` FACTURÉE. Base coupée :
    `DatabaseUnavailable`, le tour est sauté (retenté plus tard), jamais « pas de propriétaire »."""
    owner_id = db.owner_id(client)
    owner = routing.owner_email()
    profiles = _all(lambda: client.table("profile").select("user_id,onboarded_at").order("user_id"))
    onboarded = {p["user_id"] for p in profiles if p.get("onboarded_at")}
    if not onboarded:
        return []
    pro = routing.subscribed_users(client, None, today)
    # Les comptes internes (la sentinelle, migration 210) ne sont jamais notés par l'IA.
    internal = routing.internal_users(client)
    out: list[str] = []
    users = _all(lambda: client.table("kairo_user_activity").select("id,email").order("id"))
    for u in users:
        if u["id"] not in onboarded or u["id"] == owner_id:
            continue
        if owner and (u.get("email") or "").lower() == owner:
            continue
        if str(u["id"]) in internal:
            continue
        if u["id"] in pro:
            out.append(u["id"])
    return out


def enqueue_daily(client, *, log=print) -> int:
    """Une notation par compte actif et par jour. Idempotent : l'index unique des jobs
    ouverts (018) refuse un second `rescore` pour le même compte. Toute AUTRE erreur
    remonte une fois la tournée finie : la notation du jour sera retentée."""
    queued = 0
    failures: list[str] = []
    for user_id in active_accounts(client, now()):
        try:
            client.table("llm_job").insert(
                {
                    "user_id": user_id,
                    "kind": "rescore",
                    "backend": routing.SDK,
                    "payload": {"reason": "daily"},
                }
            ).execute()
            queued += 1
        except Exception as exc:  # noqa: BLE001
            if "23505" in str(exc) or "duplicate key" in str(exc):
                continue  # déjà un job ouvert pour ce compte : rien à faire
            failures.append(f"{type(exc).__name__}: {exc}")
    if queued:
        log(f"  · notation du jour enfilée pour {queued} compte(s)")
    if failures:
        raise RuntimeError(f"{len(failures)} compte(s) non enfilé(s) — {failures[0]}")
    return queued


# Ce que la boucle principale laisse au fil de la voie rapide quand il tourne à côté d'elle.
SEPARATE_LANE: tuple[str, ...] = (
    capture_extract.KIND,
    cv_sheet.KIND,
    cv_jury.KIND,
    cv_chat.KIND,
    lab_worker.KIND,
    interview_reference.KIND,
)


def main_note(backend: str, lane: tuple[str, ...]) -> Callable[[wakeup.Note], bool]:
    """Les notifications qui réveillent la boucle principale de CE backend (sans la voie
    rapide quand un fil à part la tient)."""
    backends, skip = set(backends_of(backend)), set(lane)
    return lambda n: n.table == "llm_job" and n.backend in backends and n.kind not in skip


# File en retard (docs/OBSERVABILITY.md § File de jobs) : toutes les 15 min, une requête sur le
# plus vieux job dû depuis plus d'une heure et pas pris. Un job en `waiting` dont l'heure n'est pas
# venue (plafond, quota du plan) attend exprès : il ne compte pas.
QUEUE_WATCH_MIN = 15
QUEUE_LATE_MIN = 60


def watch(client, backend: str, *, skip_kinds: tuple[str, ...] = (), log=print) -> None:
    """Le tour de surveillance (toutes les `QUEUE_WATCH_MIN` min) : file en retard et paliers de
    la dépense du mois. Deux petites requêtes ; jamais d'exception sauf coupure pour quota.
    `skip_kinds` : les familles coupées par un interrupteur, qui attendent exprès."""
    watch_queue(client, backend, skip_kinds=skip_kinds, log=log)
    try:
        routing.warn_spend(routing.global_monthly_spend_usd(client), plans.global_spend_cap_usd())
    except Exception as exc:  # noqa: BLE001 — la surveillance ne casse jamais la file
        if wakeup.is_quota_error(exc):
            raise
        log(f"  ⚠ dépense du mois non relue ({type(exc).__name__})")


def watch_idle(backend: str, stop: threading.Event, *, log=print) -> None:
    """Worker inactif (clé absente) : rien d'autre que le tour de surveillance. Base coupée :
    on attend le tour suivant, sans bruit."""
    while not stop.wait(QUEUE_WATCH_MIN * 60):
        try:
            client = db.get_client()
            watch(client, backend, skip_kinds=paused_kinds(client), log=log)
        except Exception as exc:  # noqa: BLE001 — 402, réseau : nouvel essai au tour suivant
            log(f"  · surveillance différée ({type(exc).__name__})")


def watch_queue(client, backend: str, *, skip_kinds: tuple[str, ...] = (), log=print) -> int:
    """Nombre de jobs dus depuis plus de `QUEUE_LATE_MIN` minutes et pas pris ; s'il y en a,
    une alerte (une issue Sentry tant que le retard dure). Jamais d'exception."""
    late_before = now() - timedelta(minutes=QUEUE_LATE_MIN)
    try:
        query = (
            client.table("llm_job")
            .select("kind,run_after", count="exact")
            .eq("backend", backend)
            .in_("status", ["queued", "waiting"])
            .lte("run_after", late_before.isoformat())
        )
        if skip_kinds:
            query = query.not_.in_("kind", list(skip_kinds))
        res = query.order("run_after").limit(1).execute()
    except Exception as exc:  # noqa: BLE001 — la surveillance ne casse jamais la file
        if wakeup.is_quota_error(exc):
            raise
        log(f"  ⚠ file non relue ({type(exc).__name__})")
        return 0
    late = int(res.count or 0)
    if late and res.data:
        oldest = datetime.fromisoformat(str(res.data[0]["run_after"]).replace("Z", "+00:00"))
        hours = (now() - oldest).total_seconds() / 3600
        log(f"  ⚠ {late} job(s) {backend} en retard (le plus vieux : {hours:.1f} h)")
        ops_sentry.alert(
            f"File IA en retard : {late} job(s) {backend} attendent depuis plus d'une heure "
            f"(le plus vieux : {hours:.1f} h, {res.data[0]['kind']})",
            fingerprint=["llm-queue-late", backend],
            level="warning",
        )
    return late


def serve(
    client,
    backend: str,
    *,
    interval: float,
    limit: int,
    stop: threading.Event,
    log=print,
    capture_client=None,
    waker: wakeup.Waker | None = None,
    capture_waker: wakeup.Waker | None = None,
    filet: float | None = None,
):
    """Boucle du worker (Railway) : file, notation du jour, jusqu'à SIGTERM. `capture_client` :
    un second client de base — les notes de la Capture ont alors leur fil à elles, et cette
    boucle les lui laisse.

    `waker` (migration 230) : réveillée par chaque job qui entre en file pour elle, sinon une
    passe toutes les max(`interval`, `filet`) secondes (le ménage et la notation du jour suivent
    ce rythme). Sans écoute : une passe toutes les `interval` secondes, comme avant. Une coupure
    pour quota (402) l'endort 30 min, une ligne au journal."""
    lane: tuple[str, ...] = ()
    if capture_client is not None:
        lane = SEPARATE_LANE
        threading.Thread(
            target=serve_captures,
            args=(capture_client, backend),
            kwargs={
                "interval": CAPTURE_POLL_S[backend],
                "stop": stop,
                "log": log,
                "waker": capture_waker,
            },
            name="captures",
            daemon=True,
        ).start()
    filet = max(interval, wakeup.filet_s() if filet is None else filet)
    gate = wakeup.QuotaGate("worker", log)
    daily_done: str | None = None
    daily_retry = now()
    next_sweep = now()
    next_gmail = now()
    next_queue_watch = now() + timedelta(minutes=QUEUE_WATCH_MIN)
    while not stop.is_set():
        today = now()
        try:
            if today >= next_sweep:
                next_sweep = today + timedelta(minutes=STALE_SWEEP_MIN)
                try:
                    requeue_stale(client, backend, log=log)
                except Exception as exc:  # noqa: BLE001 — la file continue, on rebalaiera
                    if wakeup.is_quota_error(exc):
                        raise
                    log(f"  ⚠ balayage des jobs orphelins impossible ({type(exc).__name__}: {exc})")
                purge_mail(client, log=log)
            # Les boîtes Gmail connectées (177) : le worker Railway enfile pour TOUS les comptes ;
            # le Mac du propriétaire lit les siennes (claude-cli), le worker Railway les autres.
            routing.learn_owner(client)  # propriétaire de la base : Railway n'a pas ALLOWED_EMAIL
            paused = paused_kinds(client)
            if backend == routing.SDK and today >= next_gmail and mail_connect.KIND not in paused:
                next_gmail = today + timedelta(minutes=GMAIL_EVERY_MIN)
                enqueue_gmail(client, log=log)
            if (
                backend == routing.SDK
                and today.hour >= DAILY_HOUR_UTC
                and daily_done != f"{today:%Y-%m-%d}"
                and today >= daily_retry
                and "rescore" not in paused
            ):
                try:
                    enqueue_daily(client, log=log)
                    daily_done = f"{today:%Y-%m-%d}"
                except Exception as exc:  # noqa: BLE001 — la file continue ; nouvel essai dans 1 h
                    if wakeup.is_quota_error(exc):
                        raise
                    daily_retry = today + timedelta(hours=1)
                    log(f"  ⚠ notation du jour non enfilée ({type(exc).__name__}: {exc})")
            if backend == routing.SDK and today >= next_queue_watch:
                next_queue_watch = today + timedelta(minutes=QUEUE_WATCH_MIN)
                watch(client, backend, skip_kinds=paused, log=log)
            jobs = pick_jobs(client, backend, limit, skip_kinds=lane + paused)
            picked = len(jobs)
            for job in jobs:
                if stop.is_set():
                    break
                run_job(client, job, backend, log=log)
            gate.ok()
        except Exception as exc:  # noqa: BLE001 — réseau / base : la boucle survit, on repasse
            rest = gate.check(exc)
            if rest is not None:
                stop.wait(rest)
                continue
            log(f"  ⚠ passe interrompue ({type(exc).__name__}: {exc})")
            ops_sentry.alert(
                f"Worker {backend} : passe interrompue ({type(exc).__name__})",
                fingerprint=["worker-passe", backend, type(exc).__name__],
            )
            picked = 0
        # Une passe pleine laisse sans doute un arriéré, que rien ne notifiera : l'ancien rythme,
        # pas le filet de 5 min, tant que la file n'est pas vide.
        if picked >= limit:
            stop.wait(interval)
        elif waker is not None and waker.listening:
            waker.wait(filet, stop.is_set)
        else:
            stop.wait(interval)


def main() -> None:
    load_dotenv(ROOT / ".env")
    ap = argparse.ArgumentParser(description="Worker de la file llm_job (un backend par worker).")
    ap.add_argument("--backend", required=True, choices=list(routing.BACKENDS))
    ap.add_argument("--once", action="store_true", help="une passe puis sortie (LaunchAgent / CI)")
    ap.add_argument("--loop", action="store_true", help="tourne en continu (Railway)")
    ap.add_argument(
        "--sans-captures",
        action="store_true",
        help="avec --loop : sans voie rapide (un worker --captures dédié la tient)",
    )
    ap.add_argument(
        "--captures",
        action="store_true",
        help="en continu, les notes de la Capture seulement (Mac du propriétaire)",
    )
    ap.add_argument("--interval", type=float, default=30.0, help="secondes entre deux passes")
    ap.add_argument("--limit", type=int, default=20, help="jobs par passe")
    args = ap.parse_args()
    stop = STOP
    if args.loop or args.captures:
        signal.signal(signal.SIGTERM, request_stop)
        signal.signal(signal.SIGINT, request_stop)
    ops_sentry.init(f"llm-worker-{args.backend}")
    if args.backend == routing.SDK and not os.environ.get("ANTHROPIC_API_KEY"):
        print("Worker sdk inactif : ANTHROPIC_API_KEY absente (aucun appel payant).", flush=True)
        # Le 05/12 la clé a été vidée sans que personne le sache : l'IA des abonnés était coupée.
        ops_sentry.alert(
            "Worker IA inactif : ANTHROPIC_API_KEY absente — plus aucun job payant ne tourne",
            fingerprint=["worker-inactif", args.backend],
        )
        ops_sentry.flush()
        if args.loop:
            # Reste en vie sans appel payant (pas de redémarrages en boucle), mais la file et la
            # dépense restent surveillées : une file qui grossit sans worker doit se voir.
            watch_idle(args.backend, stop)
        return
    # Chaque job porte son backend décidé en base. L'identité canonique du propriétaire
    # vient de kairo_owner_id(), via db.get_client(); aucune adresse locale n'est requise.
    while True:
        try:
            client = db.get_client()
            break
        except Exception as exc:  # noqa: BLE001 — une coupure DNS ne tue pas le worker continu
            if not (args.loop or args.captures):
                raise
            print(
                f"  ⚠ base indisponible ({type(exc).__name__}) — nouvel essai dans 30 s",
                flush=True,
            )
            if stop.wait(30):
                return
    if args.captures:
        print(
            f"▸ worker {args.backend} — notes de la Capture seulement, en continu · "
            f"modèle {llm.default_model()}",
            flush=True,
        )
        say = lambda m: print(m, flush=True)  # noqa: E731
        waker = wakeup.Waker.from_env(
            accept=lane_note(args.backend), label=f"voie rapide {args.backend}", log=say
        )
        serve_captures(
            client,
            args.backend,
            interval=CAPTURE_POLL_S[args.backend],
            stop=stop,
            log=say,
            waker=waker,
        )
        print("Arrêt demandé — worker arrêté proprement.", flush=True)
        return
    if args.loop:
        print(
            f"▸ worker {args.backend} en continu (toutes les {args.interval:.0f} s) · "
            f"plafond global {plans.global_spend_cap_usd():.2f} $ / mois · "
            f"modèle {llm.default_model()}",
            flush=True,
        )
        say = lambda m: print(m, flush=True)  # noqa: E731
        # Mac : `com.ben.kairo-capture-worker` (--captures) tient déjà la voie rapide ;
        # une seconde voie doublerait les sondes de la file (16/11).
        capture_client = None if args.sans_captures else db.get_client()
        lane = () if capture_client is None else SEPARATE_LANE
        serve(
            client,
            args.backend,
            interval=args.interval,
            limit=args.limit,
            stop=stop,
            log=say,
            capture_client=capture_client,
            waker=wakeup.Waker.from_env(
                accept=main_note(args.backend, lane), label=f"worker {args.backend}", log=say
            ),
            capture_waker=None
            if capture_client is None
            else wakeup.Waker.from_env(
                accept=lane_note(args.backend), label=f"voie rapide {args.backend}", log=say
            ),
        )
        print("Arrêt demandé — worker arrêté proprement.", flush=True)
        return
    routing.learn_owner(client)
    paused = paused_kinds(client)
    for name, kind in (("ai_scoring", "rescore"), ("gmail_sync", mail_connect.KIND)):
        if kind in paused:
            switches.say_off(name, "ces jobs restent en file")
    jobs = pick_jobs(client, args.backend, args.limit, skip_kinds=paused)
    print(
        f"▸ worker {args.backend} — {len(jobs)} job(s) à traiter · "
        f"propriétaire {routing.owner_email() or '(non défini)'} · modèle {llm.default_model()}"
    )
    for job in jobs:
        run_job(client, job, args.backend)
    print("Terminé.")


if __name__ == "__main__":
    main()
