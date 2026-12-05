"""« Candidater » — exécuteur du CLOUD (Railway) : la file `apply_job` de tous les comptes.

    uv run python apply_worker.py            # service : prend les travaux un par un, sans fin
    uv run python apply_worker.py --once     # un travail au plus, puis s'arrête
    uv run python apply_worker.py --job <id> # (interne) traite CE travail déjà pris

Le service prend un travail (`apply_job_claim`, migration 051) et le confie à un processus
enfant (`--job`) : un navigateur neuf par travail, un délai maximal, et un plantage du
navigateur ne tue pas le service. Pendant ce temps le service bat (`apply_job_heartbeat`) et
répond à `/health`. Trois natures de travail :

  plan     prépare le dossier — formulaire Greenhouse + profil candidat EN BASE (migration
           050), sans LLM : les textes libres viennent tels quels de la banque de réponses ;
  dry_run  essai à blanc (apply_runner.run_one) : remplit, capture, relève la page, corrige
           le dossier d'après elle — n'envoie rien ;
  send     envoi réel d'un dossier VALIDÉ dont l'essai à blanc est passé, demandé par
           l'utilisateur pour ce dossier. Fermé tant que KAIRO_APPLY_SEND_ENABLED != 1.

Règles tenues ici (les autres le sont par la base, migration 051) :
- le dossier d'une candidature est une donnée de son utilisateur, donc non fiable : adresse
  du formulaire recalculée, documents pris dans SON compartiment (apply/cloud.py) ; le
  navigateur ne voit aucun secret de l'exécuteur et ne joint que de l'HTTPS public, par
  un relais de sortie (apply/egress.py) ;
- anti-robot, champ introuvable, écart → « à toi de finir », jamais contourné ; il n'y a pas
  de fenêtre à rendre : le message, le lien du formulaire et la capture font le relais ;
- un envoi interrompu n'est JAMAIS rejoué ;
- quota du plan (dossiers préparés par mois, scoring/plans.py) vérifié avant d'ouvrir quoi
  que ce soit ; plafond d'envois par jour et par compte ;
- aucune valeur saisie, aucune réponse sensible dans le journal ni dans `apply_job`.
Le propriétaire garde son exécuteur local (apply_runner.py) : rien ne change pour lui.
"""

from __future__ import annotations

import argparse
import contextlib
import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import apply_plan
import apply_runner
import db
import ops_sentry
import wakeup
from apply import cloud, sealed
from apply import profile as prof
from apply.egress import EgressProxy
from apply.planner import Planner, dossier_hash, field_role
from scoring import plans, routing

ROOT = Path(__file__).resolve().parent
POLL_SECONDS = 5
# File vide depuis IDLE_AFTER_S : on ne regarde plus que toutes les IDLE_POLL_SECONDS (egress du
# plan Free ; un envoi est préparé à l'avance, pas attendu devant l'écran).
IDLE_POLL_SECONDS = 20
IDLE_AFTER_S = 300
HEARTBEAT_SECONDS = 30
JOB_TIMEOUT_SECONDS = 8 * 60
MAX_SENDS_PER_DAY = apply_runner.DEFAULT_MAX_PER_DAY
# Un formulaire Greenhouse a quelques dizaines de champs : au-delà, ce n'est pas un dossier.
MAX_FIELDS = 150
# Faits de l'annonce lus dans le catalogue ; note et éligibilité sont par compte (personal_fit).
_OPP_FACTS = ("id", "title", "company", "location", "url", "source", "kind", "space")
SEND_SWITCH = "KAIRO_APPLY_SEND_ENABLED"
# Variables que le processus du navigateur reçoit : rien d'autre (aucune clé).
BROWSER_ENV = ("PATH", "HOME", "LANG", "LC_ALL", "TZ", "TMPDIR", "PLAYWRIGHT_BROWSERS_PATH")

# Messages pour l'utilisateur (apply_job.message) — jamais une exception, jamais une valeur.
MSG_GONE = "Cette candidature n'existe plus."
MSG_PROFILE = "Remplis d'abord ton profil candidat dans Réglages."
MSG_SEALED = "Tes réponses sensibles sont illisibles : ressaisis-les dans Réglages."
MSG_CHANGED = "Le dossier a changé depuis ta demande : relance l'essai."
MSG_STALE = "Ton profil a changé depuis la préparation du dossier : prépare-le à nouveau."
MSG_SEND_CLOSED = (
    "Kairo n'envoie pas à ta place. Ton dossier est prêt : termine-la toi-même sur la page "
    "de l'employeur (ou avec Claude), c'est toi qui cliques sur Envoyer."
)
MSG_SEND_CAP = "Tu as atteint le nombre d'envois possibles aujourd'hui. Réessaie demain."
MSG_QUOTA = "Tu as préparé tous les dossiers prévus par ton abonnement ce mois-ci."
MSG_SUBSCRIPTION = (
    "La préparation des dossiers est réservée aux abonnés : abonne-toi pour continuer."
)
MSG_NOT_GREENHOUSE = (
    "Le cloud ne sait pas préparer ce formulaire : candidate toi-même sur la page de l'employeur "
    "(ou avec Claude)."
)
MSG_UNREACHABLE = "Le formulaire de l'annonce est injoignable pour l'instant. Réessaie plus tard."
MSG_OUT_OF_SCOPE = "Cette offre est hors de ta cible : Kairo ne prépare pas le dossier."
MSG_DUPLICATE = "Tu as déjà une candidature pour ce poste."
MSG_HAND_OVER = (
    "Le cloud n'a pas su aller au bout de ce formulaire : termine-la toi-même sur la page de "
    "l'employeur (ou avec Claude)."
)
MSG_CAPTCHA = (
    "La page a une protection anti-robot : termine-la toi-même sur la page de l'employeur "
    "(ou avec Claude)."
)
MSG_CRASH = "L'essai n'a pas abouti. Réessaie dans un moment."
MSG_SEND_INTERRUPTED = (
    "L'envoi a été interrompu. Vérifie auprès de l'entreprise s'il est arrivé avant de recommencer."
)


def log(msg: str) -> None:
    print(f"[{datetime.now(UTC):%H:%M:%S}Z] {msg}", flush=True)


# Pourquoi un travail s'est arrêté — code stable écrit dans `apply_job.result.reason`. La fiche
# le lit pour dire « à finir sur la page » quand la personne, devant la page, peut
# lever l'obstacle (app/src/lib/apply-cloud.ts, `handover`) : le cloud ne laisse jamais sans issue.
REASONS = {
    MSG_GONE: "gone",
    MSG_PROFILE: "profile",
    MSG_SEALED: "sealed",
    MSG_CHANGED: "changed",
    MSG_STALE: "stale",
    MSG_SEND_CLOSED: "send_closed",
    MSG_SEND_CAP: "send_cap",
    MSG_QUOTA: "quota",
    MSG_SUBSCRIPTION: "subscription",
    MSG_NOT_GREENHOUSE: "unsupported",
    MSG_UNREACHABLE: "unreachable",
    MSG_OUT_OF_SCOPE: "out_of_scope",
    MSG_DUPLICATE: "duplicate",
    MSG_HAND_OVER: "handover",
    MSG_CAPTCHA: "captcha",
    MSG_CRASH: "crash",
    MSG_SEND_INTERRUPTED: "send_interrupted",
}


def outcome(status: str, message: str | None = None, **more) -> dict:
    """L'issue d'un travail. Un message connu emporte sa raison dans le résumé."""
    reason = REASONS.get(message or "")
    if reason:
        more["result"] = {**(more.get("result") or {}), "reason": reason}
    return {"status": status, "message": message, **more}


# --------------------------------------------------------------------------- #
# Garde-fous avant d'ouvrir quoi que ce soit
# --------------------------------------------------------------------------- #
def send_enabled() -> bool:
    return os.environ.get(SEND_SWITCH, "").strip() == "1"


def month_plans_done(client, user_id: str, now: datetime | None = None) -> int:
    start = (now or datetime.now(UTC)).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    rows = (
        client.table("apply_job")
        .select("id")
        .eq("user_id", user_id)
        .eq("kind", "plan")
        .eq("status", "done")
        .gte("created_at", start.isoformat())
        .execute()
        .data
    )
    return len(rows)


def plan_refusal(client, user_id: str, now: datetime | None = None) -> str | None:
    """Pourquoi ce compte ne peut pas faire préparer un dossier maintenant ; None : il peut."""
    sub = routing.subscription_for(client, user_id, now)
    if sub["plan"] is None:
        return MSG_SUBSCRIPTION
    limit = plans.limits_for(sub["plan"], sub["limits"])["apply_dossiers_per_month"]
    return None if month_plans_done(client, user_id, now) < limit else MSG_QUOTA


def sends_today(client, user_id: str, now: datetime | None = None) -> int:
    since = (now or datetime.now(UTC)) - timedelta(hours=24)
    rows = (
        client.table("apply_job")
        .select("id")
        .eq("user_id", user_id)
        .eq("kind", "send")
        # « À toi de finir » compte aussi : l'envoi a pu partir avant de s'arrêter.
        .in_("status", ["done", "needs_human"])
        .gte("created_at", since.isoformat())
        .execute()
        .data
    )
    return len(rows)


def load_application(client, job: dict) -> dict | None:
    """La candidature du travail, lue POUR le compte du travail. La base l'a déjà exigé à la
    demande (déclencheur 051) ; sans session, le filtre par compte se refait ici."""
    if not job.get("application_id"):
        return None  # candidature supprimée depuis la demande
    rows = (
        client.table("application")
        .select("*")
        .eq("id", job["application_id"])
        .eq("user_id", job["user_id"])  # service_role : le filtre par compte est ici
        .execute()
        .data
    )
    return rows[0] if rows else None


def personal_fit(client, user_id: str, opportunity_id: str) -> dict:
    """Verdict d'éligibilité de CE compte (table par utilisateur du chantier 1). Absent ou
    table absente : aucun verdict — jamais celui d'un autre compte lu dans `opportunity`."""
    try:
        rows = (
            client.table("opportunity_user")
            .select("fit_verdict,fit_gaps")
            .eq("user_id", user_id)
            .eq("opportunity_id", opportunity_id)
            .execute()
            .data
        )
    except Exception:  # noqa: BLE001 — table absente (chantier 1 pas encore fusionné)
        rows = []
    row = rows[0] if rows else {}
    return {"fit_verdict": row.get("fit_verdict"), "fit_gaps": row.get("fit_gaps")}


# --------------------------------------------------------------------------- #
# Un travail
# --------------------------------------------------------------------------- #
def run_plan(client, job: dict, app: dict, profile: dict, bank: dict, documents: dict) -> dict:
    refusal = plan_refusal(client, job["user_id"])
    if refusal:
        return outcome("failed", refusal)
    opps = client.table("opportunity").select("*").eq("id", app["opportunity_id"]).execute().data
    # Sans session, la politique de lecture du catalogue ne joue pas : elle est refaite ici
    # (docs/TENANCY.md § 3) — offre réservée au propriétaire, ou offre privée d'un autre compte.
    if (
        not opps
        or opps[0].get("owner_only")
        or opps[0].get("added_by") not in (None, job["user_id"])
    ):
        return outcome("failed", MSG_GONE)
    opp = {k: opps[0].get(k) for k in _OPP_FACTS} | personal_fit(
        client, job["user_id"], app["opportunity_id"]
    )
    planner = Planner(profile, bank, llm=None, documents=documents)
    lines: list[str] = []
    status = apply_plan.plan_one(
        client,
        opp,
        planner=planner,
        force=False,
        log=lines.append,  # cite l'entreprise et l'intitulé : pas dans un journal hébergé
        application=app,
        user_id=job["user_id"],
    )
    refused = {
        "skipped": MSG_NOT_GREENHOUSE,
        "blocked": MSG_OUT_OF_SCOPE,
        "duplicate": MSG_DUPLICATE,
        "unreachable": MSG_UNREACHABLE,
    }
    if status in refused:
        return outcome("failed", refused[status])
    return outcome("done", None, result={"apply_status": status})


def run_form(
    client,
    job: dict,
    app: dict,
    profile: dict,
    documents: dict,
    workdir: Path,
    *,
    run=apply_runner.run_one,
) -> dict:
    send = job["kind"] == "send"
    if app.get("dossier_hash") != job.get("dossier_hash") or not app.get("dossier"):
        return outcome("failed", MSG_CHANGED)
    if len(app["dossier"].get("fields") or []) > MAX_FIELDS:
        return outcome("failed", MSG_CHANGED)
    # Empreinte RECALCULÉE du dossier essayé : celle de la base est une colonne que
    # l'utilisateur écrit. C'est elle que le travail garde, et que la base compare avant
    # d'accepter un envoi (migration 051).
    tested = dossier_hash(app["dossier"])
    if send:
        if not send_enabled():
            return outcome("needs_human", MSG_SEND_CLOSED)
        if app.get("apply_status") != "approved":
            return outcome("failed", MSG_CHANGED)
        if sends_today(client, job["user_id"]) >= MAX_SENDS_PER_DAY:
            return outcome("failed", MSG_SEND_CAP)
        if tested != job.get("dossier_hash"):
            return outcome("failed", MSG_CHANGED)

    storage = cloud.Storage(client, job["user_id"])
    by_role = {
        cloud.DOCUMENT_ROLES[dotted]: storage.fetch_document(name, workdir / "documents")
        for dotted, name in documents.items()
    }

    with EgressProxy() as proxy:
        result = _run_form(client, job, app, profile, workdir, by_role, proxy.url, run)
    return result | {"dossier_hash": tested}


def _run_form(client, job, app, profile, workdir, by_role, proxy_url, run) -> dict:
    send = job["kind"] == "send"
    storage = cloud.Storage(client, job["user_id"])

    def file_for(field: dict) -> str | None:
        path = by_role.get(field_role(field))
        return str(path) if path else None

    # Le rapport et les captures de CET essai, tenus en mémoire : `dossier.runner` et
    # `application.captures` sont des colonnes que l'utilisateur peut écrire lui-même.
    reports: list[dict] = []
    published: list[str] = []

    def publish(path: Path) -> str:
        ref = storage.put_capture(job["application_id"], path)
        published.append(ref)
        return ref

    env = apply_runner.RunEnv(
        captures_dir=workdir / "captures",
        browser_profile=None,
        interactive=False,
        urls=cloud.safe_apply_urls,
        guard=cloud.guard_context,
        file_for=file_for,
        publish=publish,
        show_values=False,
        browser_env={k: os.environ[k] for k in BROWSER_ENV if k in os.environ},
        proxy=proxy_url,
        on_report=reports.append,
        stale_profile=MSG_STALE,
    )
    result = run(
        client,
        app,
        profile=profile,
        send=send,
        keep_open=0,
        headless=True,
        validated=send,
        env=env,
    )
    after = load_application(client, job) or app
    report = reports[-1] if reports else {}
    captures = list(published)
    summary = {
        "ok": bool(report.get("ok")) and result != "needs_human",
        "problems": int(report.get("problems") or 0),
        "gaps": len(report.get("gaps") or []),
        "captcha": bool(report.get("captcha")),
        "apply_status": after.get("apply_status"),
    }
    if result == "stale":
        return outcome("failed", MSG_STALE)
    if result == "needs_human":
        message = MSG_CAPTCHA if summary["captcha"] else MSG_HAND_OVER
        return outcome("needs_human", message, result=summary, captures=captures)
    return outcome("done", None, result=summary, captures=captures)


def process(client, job: dict, *, key: bytes | None, workdir: Path, run=apply_runner.run_one):
    """Traite un travail déjà pris et rend son issue (statut, message, résumé, captures)."""
    app = load_application(client, job)
    if app is None:
        return outcome("failed", MSG_GONE)
    try:
        profile, bank, documents = cloud.load_profile(client, job["user_id"], key)
    except cloud.ProfileMissing:
        return outcome("failed", MSG_PROFILE)
    except sealed.SealError as exc:
        log(f"  ✗ {exc}")
        return outcome("failed", MSG_SEALED)
    if not prof.known(prof.get(profile, "identity.email")[0]):
        return outcome("failed", MSG_PROFILE)
    if job["kind"] == "plan":
        # Le plan (celui de `preparer_candidature`, MCP) voit aussi les documents déposés dans
        # Réglages › Profil candidat (CV, relevé) : ils passent devant ceux du profil. Repris du
        # copilote au retrait (02/12/2026). L'essai, lui, ne joint que ce qu'il sait déposer.
        documents = {**documents, **cloud.stored_documents(client, job["user_id"])}
        return run_plan(client, job, app, profile, bank, documents)
    return run_form(client, job, app, profile, documents, workdir, run=run)


def finish(client, job: dict, result: dict) -> None:
    client.table("apply_job").update(
        {
            "status": result["status"],
            "message": result.get("message"),
            "result": result.get("result"),
            "captures": result.get("captures") or [],
            "finished_at": datetime.now(UTC).isoformat(),
            **({"dossier_hash": result["dossier_hash"]} if result.get("dossier_hash") else {}),
        }
    ).eq("id", job["id"]).eq("user_id", job["user_id"]).eq("status", "running").execute()


def run_job(client, job_id: str, workdir: str | None = None) -> int:
    """Processus enfant : traite le travail `job_id` (déjà `running`) et écrit son issue.
    `workdir` : dossier de travail fourni (et effacé) par le service ; sinon un temporaire."""
    rows = client.table("apply_job").select("*").eq("id", job_id).eq("status", "running")
    rows = rows.execute().data
    if not rows:
        return 0
    job = rows[0]
    try:
        key = sealed.load_key()
    except sealed.SealError:
        key = None  # un profil sans réponse sensible reste utilisable
    if workdir:
        result = process(client, job, key=key, workdir=Path(workdir))
    else:
        with tempfile.TemporaryDirectory(prefix="kairo-apply-") as tmp:
            result = process(client, job, key=key, workdir=Path(tmp))
    finish(client, job, result)
    log(f"  {job['kind']} {job_id[:8]} → {result['status']}")
    return 0


# --------------------------------------------------------------------------- #
# Service
# --------------------------------------------------------------------------- #
def crashed(job: dict) -> dict:
    if job["kind"] == "send":
        return outcome("needs_human", MSG_SEND_INTERRUPTED)
    return outcome("failed", MSG_CRASH)


def supervise(client, job: dict, worker: str, *, timeout: int = JOB_TIMEOUT_SECONDS) -> None:
    """Lance l'enfant, bat pendant qu'il vit, le tue au délai ; s'il meurt sans avoir écrit
    d'issue, l'écrit à sa place (un envoi n'est jamais relancé)."""
    # Le dossier de travail (CV, captures, rapport) appartient au service : effacé quoi qu'il
    # arrive à l'enfant. L'enfant mène son propre groupe de processus : au délai, Chromium
    # part avec lui.
    workdir = tempfile.mkdtemp(prefix="kairo-apply-")
    command = [sys.executable, str(ROOT / "apply_worker.py"), "--job", str(job["id"])]
    child = subprocess.Popen(  # noqa: S603 — commande fixe, identifiant issu de la base
        [*command, "--workdir", workdir], cwd=ROOT, start_new_session=True
    )
    try:
        _watch(client, job, worker, child, timeout)
    finally:
        with contextlib.suppress(ProcessLookupError, PermissionError):
            os.killpg(child.pid, signal.SIGKILL)
        shutil.rmtree(workdir, ignore_errors=True)
    finish(client, job, crashed(job))  # sans effet si l'enfant a déjà écrit son issue


def _watch(client, job: dict, worker: str, child: subprocess.Popen, timeout: int) -> None:
    deadline = time.monotonic() + timeout
    while child.poll() is None:
        if time.monotonic() > deadline:
            log(f"  ✗ {job['kind']} {str(job['id'])[:8]} : délai dépassé, arrêt")
            with contextlib.suppress(ProcessLookupError, PermissionError):
                os.killpg(child.pid, signal.SIGKILL)
            child.wait()
            return
        try:
            client.rpc("apply_job_heartbeat", {"p_job": job["id"], "p_worker": worker}).execute()
        except Exception as exc:  # noqa: BLE001 — un battement manqué n'arrête pas le travail
            log(f"  · battement manqué ({type(exc).__name__})")
        try:
            child.wait(timeout=HEARTBEAT_SECONDS)
        except subprocess.TimeoutExpired:
            continue


class _Health(BaseHTTPRequestHandler):
    last_poll = time.monotonic()
    # Le repos prévu après le dernier regard (filet, sommeil pour quota) : la boucle est vivante
    # tant que ce repos n'est pas dépassé de plus d'une minute.
    resting = 0.0

    def do_GET(self) -> None:  # noqa: N802 — nom imposé par http.server
        age = time.monotonic() - _Health.last_poll
        budget = max(10 * 60, _Health.resting + 60)
        ok = self.path.split("?")[0] == "/health" and age < budget
        body = json.dumps({"ok": ok}).encode()
        self.send_response(200 if ok else 503)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_args) -> None:  # pas de ligne de journal par sonde
        return


def serve_health(port: int) -> None:
    server = ThreadingHTTPServer(("0.0.0.0", port), _Health)  # noqa: S104 — sonde Railway
    threading.Thread(target=server.serve_forever, daemon=True).start()


def main() -> None:
    ap = argparse.ArgumentParser(description="Exécuteur du cloud de la file apply_job.")
    ap.add_argument("--once", action="store_true", help="un travail au plus, puis s'arrête")
    ap.add_argument("--job", help="(interne) traite ce travail déjà pris")
    ap.add_argument("--workdir", help="(interne) dossier de travail de ce travail")
    args = ap.parse_args()
    ops_sentry.init(os.environ.get("RAILWAY_SERVICE_NAME") or "kairo-apply")
    client = db.get_client()
    if args.job:
        # L'enfant agit POUR le compte du travail (docs/TENANCY.md) : tout ce que les modules
        # partagés lisent ou écrivent « pour le compte du client » est le sien, pas celui du
        # propriétaire (le défaut de db.get_client).
        rows = client.table("apply_job").select("user_id").eq("id", args.job).execute().data
        if rows:
            client = db.get_client(acting_for=rows[0]["user_id"])
        sys.exit(run_job(client, args.job, args.workdir))

    worker = f"{socket.gethostname()}:{os.getpid()}"
    if os.environ.get("PORT"):
        serve_health(int(os.environ["PORT"]))
    try:
        sealed.load_key()
    except sealed.SealError as exc:
        log(f"⚠ {exc} : les réponses sensibles des profils ne seront pas lues")
    log(f"exécuteur {worker} — envoi réel {'OUVERT' if send_enabled() else 'fermé'}")
    # Écoute de `kairo_jobs` (migration 230) : un travail mis en file réveille l'exécuteur dans
    # la seconde ; sans notification, une prise (`apply_job_claim`, qui reprend aussi les travaux
    # d'un exécuteur mort) toutes les 5 min. Sans écoute : l'ancien sondage (5 s, puis 20 s).
    waker = None if args.once else wakeup.Waker.from_env(accept=job_note, label="apply", log=log)
    serve(client, worker, waker=waker, once=args.once)


def job_note(note: wakeup.Note) -> bool:
    """Les notifications qui réveillent l'exécuteur : un travail de la file `apply_job`."""
    return note.table == "apply_job"


def serve(
    client,
    worker: str,
    *,
    waker: wakeup.Waker | None = None,
    once: bool = False,
    filet: float | None = None,
    sleep=time.sleep,
    stopped=lambda: False,
    supervise_job=None,
) -> None:
    """La boucle de l'exécuteur : prendre un travail, le surveiller, recommencer ; entre deux,
    attendre une notification (ou le filet), ou sonder à l'ancien rythme sans écoute. Une
    coupure pour quota (402) : une ligne, puis 30 min de sommeil par essai."""
    supervise_job = supervise_job or supervise
    filet = wakeup.filet_s() if filet is None else filet
    gate = wakeup.QuotaGate("exécuteur", log)
    last_job = time.monotonic()
    while not stopped():
        _Health.last_poll = time.monotonic()
        rest = None
        try:
            jobs = client.rpc("apply_job_claim", {"p_worker": worker}).execute().data or []
            gate.ok()
        except Exception as exc:  # noqa: BLE001 — base injoignable : on réessaie
            rest = gate.check(exc)
            if rest is None:
                log(f"· file injoignable ({type(exc).__name__})")
            jobs = []
        if jobs:
            last_job = time.monotonic()
            job = jobs[0]
            log(f"— {job['kind']} {str(job['id'])[:8]} (tentative {job['attempts']})")
            supervise_job(client, job, worker)
            if once:
                return
            continue
        if once:
            return
        if rest is None:
            if waker is not None and waker.listening:
                rest = filet
            else:
                idle = time.monotonic() - last_job > IDLE_AFTER_S
                rest = IDLE_POLL_SECONDS if idle else POLL_SECONDS
        _Health.resting = rest
        if waker is not None:
            waker.wait(rest, stopped)
        else:
            sleep(rest)


if __name__ == "__main__":
    main()
