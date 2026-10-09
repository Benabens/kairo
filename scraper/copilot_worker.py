"""Worker du copilote — la file `copilot_task` (migration 081), jalon S1.

    uv run python copilot_worker.py --backend claude-cli          # Mac de Ben, en continu
    uv run python copilot_worker.py --backend claude-cli --once   # une passe, puis sortie
    uv run python copilot_worker.py --check                       # le profil local est-il admis ?

L'extension relève le formulaire dans le navigateur et dépose une tâche `resolve` ; ce worker
la prend (`copilot_task_claim` : jamais deux workers sur la même), prépare le dossier avec le
planificateur existant (`apply/copilot.py`) et l'écrit dans `application.dossier`. Les
réponses ne vivent que là : la tâche ne garde qu'un résumé chiffré.

Routage (docs/LLM-ROUTING.md) : `claude-cli` = le propriétaire, sur son Mac, avec son profil
local `apply/profile.yaml` — admis seulement s'il ne porte que des clés de la liste blanche
(`prof.closed_profile`). Le backend `sdk` (autres comptes, profil en base) arrive au jalon S4
avec le chantier 3 : ce worker le refuse.

Sans perte : le dossier est relu juste avant l'écriture, et l'écriture est gardée par
`updated_at` — ce que la personne corrige dans le panneau pendant que le worker travaille
n'est jamais écrasé. Aucune réponse, sensible ou non, dans le journal.
"""

from __future__ import annotations

import argparse
import re
import socket
import time
from datetime import UTC, datetime

from dotenv import load_dotenv

import apply_plan
import db
import fit
import personal
from apply import copilot, fill
from apply import profile as prof
from apply.greenhouse import board_and_id, fetch_education, fetch_schema
from apply.planner import Planner
from scoring import llm, routing

LIVE_STATES = ("queued", "opening", "reading", "resolving", "filling", "review")
_APP = "id,opportunity_id,status,apply_status,dossier,dossier_hash,approved_at,updated_at"
_RUN = "id,user_id,application_id,survey,form_url,state"
# Tentatives d'écriture quand le dossier change sous le worker (correction en cours).
WRITE_ATTEMPTS = 3


class TaskError(RuntimeError):
    """La tâche ne peut pas aboutir. `code` est stable ; le message, en clair, ne cite
    jamais une réponse."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


def _one(query, code: str, what: str) -> dict:
    rows = query.limit(1).execute().data
    if not rows:
        raise TaskError(code, f"{what} introuvable.")
    return rows[0]


def _form_of(opp: dict, previous: dict | None, form_url: str | None) -> tuple[str, str]:
    """Le formulaire à préparer : celui du dossier s'il existe (il ne change jamais sous les
    réponses de la personne — incident du 01/10), sinon celui de l'offre. L'onglet ouvert doit
    être CE formulaire : même numéro d'annonce ET même board. L'adresse de l'onglet est dite
    par la page — donc par qui la publie : elle ne désigne jamais le formulaire, elle ne peut
    que le confirmer. Un formulaire d'une autre entreprise portant le même numéro (revue de
    sécurité du 08/10) ne reçoit pas le dossier ; hébergé par l'employeur (pas de board dans
    l'adresse), seul le numéro se compare."""
    token, job_id = board_and_id(opp.get("source"), opp.get("url"))
    own = (previous or {}).get("job") or {}
    if own.get("board") and own.get("gh_id"):
        token, job_id = own["board"], str(own["gh_id"])
    if not token or not job_id:
        raise TaskError("unsupported", "Ce formulaire n'est pas un formulaire Greenhouse reconnu.")
    page_token, page_id = board_and_id(None, form_url)
    if (page_id and page_id != job_id) or (page_token and page_token.lower() != token.lower()):
        raise TaskError(
            "form_mismatch", "Le formulaire ouvert dans l'onglet n'est pas celui du dossier."
        )
    return token, job_id


def _consent_rules(client, user: str) -> dict:
    """Les règles de cases de consentement de CE compte (migration 083) : son choix par type,
    et les formulations qu'il a rangées lui-même. Table absente (083 pas encore appliquée) :
    aucune règle — donc aucune case cochée. Toute autre panne remonte : « pas de règle » ne se
    déduit jamais d'une erreur."""
    try:
        choices = (
            client.table("attestation_choice")
            .select("type,choice")
            .eq("user_id", user)
            .execute()
            .data
        )
        wordings = (
            client.table("attestation_wording")
            .select("fingerprint,type,checked_means")
            .eq("user_id", user)
            .execute()
            .data
        )
    except Exception as e:
        if getattr(e, "code", None) in ("PGRST205", "42P01"):
            return {"choices": {}, "wordings": {}}
        raise
    return {
        "choices": {r["type"]: r["choice"] for r in choices or []},
        "wordings": {
            r["fingerprint"]: {"type": r["type"], "checked_means": r["checked_means"]}
            for r in wordings or []
        },
    }


# Listes du bloc « Education » déjà lues, par board et par école cherchée : un remplissage
# relève son formulaire plusieurs fois, et les listes d'un board ne changent pas en une minute.
_EDUCATION: dict[tuple, dict] = {}
_EDUCATION_KEY = re.compile(r"^(school|degree|discipline)--\d+$")


def _education_lists(survey: dict, token: str, profile: dict, fetch) -> dict | None:
    """Les listes du board pour le bloc « Education », seulement si la page le pose. Hors
    d'atteinte : None — le cerveau essaie alors la valeur du profil, rien ne s'arrête."""
    keys = [str(q.get("key") or "") for q in survey.get("questions") or []]
    if not any(_EDUCATION_KEY.match(k) for k in keys):
        return None
    school, _ = prof.get(profile, "education.school")
    names = [str(school), *prof.aliases_for("school", profile)] if school is not None else []
    known = (token.lower(), tuple(names))
    if known not in _EDUCATION:
        try:
            _EDUCATION[known] = fetch(token, names)
        except Exception:  # noqa: BLE001 — réseau, board sans bloc : pas de liste
            return None
    return _EDUCATION[known]


# Mémoire du compte : ses dossiers les plus récents suffisent (même question, même réponse).
MEMORY_DOSSIERS = 30


def _account_memory(client, user: str, application_id: str) -> dict:
    """Ce que CE compte a déjà répondu aux mêmes questions sur ses autres candidatures
    (`fill.remembered`). Filtré sur le compte ; une panne de lecture n'arrête rien : pas de
    mémoire, c'est tout."""
    try:
        rows = (
            client.table("application")
            .select("id,dossier,updated_at")
            .eq("user_id", user)
            .neq("id", application_id)
            .order("updated_at", desc=True)
            .limit(MEMORY_DOSSIERS)
            .execute()
            .data
        )
    except Exception:  # noqa: BLE001
        return {}
    return fill.remembered([r["dossier"] for r in rows or [] if r.get("dossier")])


def handle(
    client,
    task: dict,
    *,
    profile: dict,
    bank: dict,
    llm,
    fetch=fetch_schema,
    fetch_education=fetch_education,
    log=print,
):
    """Une tâche `resolve` : relevé du remplissage → dossier de la candidature. Rend le
    résumé chiffré à garder dans la tâche. Tout est filtré sur le compte de la tâche."""
    user = task["user_id"]
    if task.get("kind") != "resolve":
        raise TaskError("unsupported", "Ce type de tâche arrive au jalon S2.")
    run = _one(
        client.table("copilot_run").select(_RUN).eq("id", task["run_id"]).eq("user_id", user),
        "not_found",
        "Remplissage",
    )
    survey = run.get("survey") or {}
    if not survey.get("questions"):
        raise TaskError("no_survey", "Le relevé du formulaire est vide.")

    def application() -> dict:
        return _one(
            client.table("application")
            .select(_APP)
            .eq("id", run["application_id"])
            .eq("user_id", user),
            "not_found",
            "Candidature",
        )

    app = application()
    opp = _one(
        client.table(personal.VIEW).select(apply_plan._OPP).eq("id", app["opportunity_id"]),
        "not_found",
        "Offre",
    )
    token, job_id = _form_of(opp, app.get("dossier"), run.get("form_url"))
    try:
        schema = fetch(token, job_id)
    except Exception:  # noqa: BLE001 — annonce retirée, réseau coupé : la page suffit
        schema = None
    elig = apply_plan.eligibility(opp)
    consent = _consent_rules(client, user)
    lists = _education_lists(survey, token, profile, fetch_education)
    # Le choix au jugement des listes : la mémoire du compte d'abord (même question, même
    # réponse d'un formulaire à l'autre), puis le modèle, une fois par tâche quel que soit le
    # nombre de passes (ses réponses sont gardées par question).
    judge = fill.Memo(llm, _account_memory(client, user, app["id"]))
    # Ouvrir le copilote sur une offre hors cible, c'est décider d'y candidater quand même.
    elig["forced"] = elig["verdict"] == fit.HORS_CIBLE
    drafts: dict[str, object] = {}
    for attempt in range(WRITE_ATTEMPTS):
        if attempt:
            app = application()  # le dossier a changé pendant qu'on travaillait : on repart de lui
        previous = app.get("dossier")
        dossier = copilot.resolve(
            # Les brouillons déjà rédigés à la passe d'avant ne sont pas redemandés au modèle.
            Planner(profile, bank, llm=None if attempt else llm),
            survey=survey,
            schema=schema,
            token=token,
            job_id=job_id,
            previous=previous,
            url=run.get("form_url") or opp.get("url"),
            eligibility=elig,
            job_hint={k: opp.get(k) for k in ("title", "company", "location")},
            attestation=consent,
            education=lists,
            judge=judge,
        )
        for f in dossier["fields"]:
            if f.get("kind") != "free_text" or f.get("edited"):
                continue
            if attempt and f["key"] in drafts:
                f["value"] = drafts[f["key"]]
            elif f.get("value"):
                drafts[f["key"]] = f["value"]
        payload = apply_plan.replan_payload(dossier, app if previous else None)
        written = (
            client.table("application")
            .update(payload)
            .eq("id", app["id"])
            .eq("user_id", user)
            .eq("updated_at", app.get("updated_at"))
            .execute()
            .data
        )
        if written:
            break
    else:
        raise TaskError(
            "busy", "Le dossier change trop vite : nouvelle tentative au prochain relevé."
        )
    if app.get("apply_status") == "approved" and payload["apply_status"] != "approved":
        apply_plan.note_revalidation(
            client,
            app["id"],
            payload["apply_status"],
            log,
            note="Copilote : le formulaire pose d'autres questions que le dossier, à relire.",
        )
    log(f"  ✓ {copilot.log_line(dossier)}")
    return {**copilot.summary(dossier), "api": schema is not None}


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def run_once(client_for, backend: str, worker: str, *, bank: dict, llm_client, log=print) -> int:
    """Prend et traite les tâches en attente pour ce backend ; rend leur nombre."""
    queue = client_for(None)
    done = 0
    while True:
        tasks = (
            queue.rpc("copilot_task_claim", {"p_backend": backend, "p_worker": worker})
            .execute()
            .data
        )
        if not tasks:
            return done
        task = tasks[0]
        done += 1
        try:
            # Le profil est relu à chaque tâche (la personne le corrige entre deux remplissages).
            profile = prof.closed_profile(prof.load_profile())
            result = handle(
                client_for(task["user_id"]),
                task,
                profile=profile,
                bank=bank,
                llm=llm_client,
                log=log,
            )
            fields = {"status": "done", "result": result, "message": None}
        except TaskError as e:
            log(f"  ✗ tâche {task['id'][:8]} : {e}")
            fields = {"status": "failed", "message": f"{e.code} : {e}"}
        except prof.ProfileNotAllowed as e:
            log(f"  ✗ profil local refusé — {e}")
            fields = {"status": "failed", "message": "profile_not_allowed : profil local refusé."}
        except Exception as e:  # noqa: BLE001 — jamais le message : il peut citer une valeur
            log(f"  ✗ tâche {task['id'][:8]} : {type(e).__name__}")
            fields = {"status": "failed", "message": f"error : {type(e).__name__}"}
        queue.table("copilot_task").update({**fields, "finished_at": _now()}).eq(
            "id", task["id"]
        ).execute()


def _someone_is_filling(client) -> bool:
    rows = (
        client.table("copilot_run").select("id").in_("state", LIVE_STATES).limit(1).execute().data
    )
    return bool(rows)


def main() -> None:
    load_dotenv(db.ROOT / ".env")
    ap = argparse.ArgumentParser(description="Worker de la file copilot_task (jalon S1).")
    ap.add_argument("--backend", choices=list(routing.BACKENDS), default=routing.CLI)
    ap.add_argument("--once", action="store_true", help="une passe puis sortie")
    ap.add_argument("--no-llm", action="store_true", help="textes libres = banque brute")
    ap.add_argument("--check", action="store_true", help="vérifie le profil local, puis sort")
    args = ap.parse_args()
    try:
        profile = prof.closed_profile(prof.load_profile())
    except prof.ProfileNotAllowed as e:
        raise SystemExit(f"Profil local refusé — {e}") from None
    if args.check:
        missing = [p for p in prof.missing_fields(profile) if not p.startswith("eeo")]
        print(
            f"Profil admis ({prof.PROFILE_PATH.name}). À remplir : {', '.join(missing) or 'rien'}."
        )
        return
    if args.backend != routing.CLI:
        raise SystemExit("Backend sdk : jalon S4 (profil en base, chantier 3). Rien à faire en S1.")
    llm_client = None
    if not args.no_llm:
        try:
            llm_client = routing.resolve_for_user(
                model=llm.default_model(), failure_mode="none"
            ).client
        except routing.BackendUnavailable as e:
            print(f"  · {e} : textes libres = banque brute")
    bank = prof.load_answer_bank()
    worker = f"{socket.gethostname()}:{args.backend}"
    drafts = "claude-cli" if llm_client else "banque brute"
    print(f"▸ worker du copilote ({args.backend}) — textes libres : {drafts}")
    while True:
        done = run_once(db.get_client, args.backend, worker, bank=bank, llm_client=llm_client)
        if args.once:
            break
        # Interrogation toutes les 2 s tant qu'un remplissage est vivant, sinon repos (spec § 7.1).
        time.sleep(0.2 if done else 2 if _someone_is_filling(db.get_client()) else 10)


if __name__ == "__main__":
    main()
