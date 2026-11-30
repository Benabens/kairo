"""Worker du copilote — la file `copilot_task` (migration 081).

    uv run python copilot_worker.py --backend claude-cli          # Mac de Ben, en continu
    uv run python copilot_worker.py --backend claude-cli --once   # une passe, puis sortie
    uv run python copilot_worker.py --check                       # le profil local est-il admis ?
    uv run python copilot_worker.py --backend sdk                 # Railway : les autres comptes

L'extension relève le formulaire dans le navigateur et dépose une tâche `resolve` ; ce worker
la prend (`copilot_task_claim` : jamais deux workers sur la même), prépare le dossier avec le
planificateur existant (`apply/copilot.py`) et l'écrit dans `application.dossier`. Les
réponses ne vivent que là : la tâche ne garde qu'un résumé chiffré.

Routage (docs/LLM-ROUTING.md), posé par la base sur chaque tâche :
- `claude-cli` = le propriétaire, sur son Mac, avec son profil local `apply/profile.yaml` —
  admis seulement s'il ne porte que des clés de la liste blanche (`prof.closed_profile`) ;
- `sdk` = tout autre compte, sur Railway (service `kairo-copilot`, docs/COPILOT.md) : profil
  candidat EN BASE (`apply_profile`, migration 050 ; réponses sensibles ouvertes avec
  `KAIRO_APPLY_PROFILE_KEY`), modèle payé par Kairo. Avant chaque appel payant : plafond
  global, plafond du compte, quota du plan (candidatures aidées par l'IA dans le mois,
  registre `copilot_dossier`, migration 089). Hors budget, le formulaire est rempli quand
  même par les règles et la mémoire du compte — jamais d'impasse — et la tâche dit pourquoi
  (`result.budget`).

Sans perte : le dossier est relu juste avant l'écriture, et l'écriture est gardée par
`updated_at` — ce que la personne corrige dans le panneau pendant que le worker travaille
n'est jamais écrasé. Aucune réponse, sensible ou non, dans le journal.
"""

from __future__ import annotations

import argparse
import os
import re
import signal
import socket
import time
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path

from dotenv import load_dotenv

import apply_plan
import db
import fit
import personal
import wakeup
from apply import ats, cloud, copilot, fill, sealed, work_rights
from apply import profile as prof
from apply.greenhouse import board_and_id, fetch_education, fetch_schema, valid_job
from apply.planner import Planner
from scoring import llm, plans, routing

LIVE_STATES = ("queued", "opening", "reading", "resolving", "filling", "review")
LIVE_WINDOW = timedelta(minutes=15)
# Repos entre deux passes sans tâche : (quelqu'un remplit, personne ne remplit). Le service du
# cloud ne dort jamais longtemps — la personne attend devant son onglet.
IDLE_SECONDS = {routing.CLI: (2, 12), routing.SDK: (1, 5)}
# Hors remplissage vivant, une passe au repos ne fait qu'UNE lecture (`_someone_is_filling`) :
# pas de `copilot_task_claim` ni de lecture des tâches laissées par le Mac — une tâche naît
# toujours d'un remplissage vivant. Avant (15/11) : ~93 000 requêtes vides par jour.
_APP = "id,opportunity_id,status,apply_status,dossier,dossier_hash,approved_at,updated_at"
_RUN = "id,user_id,application_id,survey,form_url,state,provider"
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


@dataclass(frozen=True, slots=True)
class Form:
    """Le formulaire qu'un remplissage prépare : sa plateforme, sa société (`board`) et son
    identifiant d'annonce. `urls` : ses adresses, quand la plateforme n'a pas d'API (None :
    Greenhouse, qui les calcule)."""

    provider: str
    board: str
    job_id: str
    urls: tuple[str, ...] | None = None

    @property
    def has_api(self) -> bool:
        return self.provider == "greenhouse"


def _page(form_url: str | None) -> Form | None:
    """Ce que l'adresse de l'onglet DÉSIGNE, lue comme le navigateur la lit : une annonce Lever
    (hôte exact), une annonce Greenhouse (hôte greenhouse.io, board et numéro bien formés), le
    formulaire qu'un employeur héberge pour son board — ou rien. C'est la seule chose qui ouvre
    le périmètre entier : une adresse d'OFFRE, elle, est choisie par qui la publie."""
    posting = ats.posting_of(form_url)
    if posting is not None:
        return Form(posting.provider, posting.company, posting.job_id, (posting.form_url,))
    hosted = ats.hosted_greenhouse(form_url)
    if hosted is not None:
        return Form("greenhouse", *hosted)
    host = ats.host_of(form_url) or ""
    if host == "greenhouse.io" or host.endswith(".greenhouse.io"):
        token, job_id = board_and_id(None, form_url)
        if valid_job(token, job_id):
            return Form("greenhouse", str(token), str(job_id))
    return None


def _same(a: Form, b: Form) -> bool:
    return (a.provider, a.board.lower(), a.job_id) == (b.provider, b.board.lower(), b.job_id)


def _expected(opp: dict, own: dict) -> Form | None:
    """L'annonce que le dossier (sinon l'offre) exige ; None : aucune plateforme reconnue. Le
    formulaire d'un dossier ne change jamais sous les réponses de la personne (incident du
    01/10) : le dossier l'emporte sur l'offre."""
    provider = own.get("provider")
    if provider not in (None, "", "greenhouse", copilot.GENERIC):
        ref = f"{provider}:{str(own.get('board') or '').lower()}/{own.get('gh_id')}"
        posting = ats.posting_from_ref(ref)
        if posting is None:
            raise TaskError("unsupported", "Le formulaire de ce dossier n'est pas reconnu.")
        return Form(posting.provider, posting.company, posting.job_id)
    if provider != copilot.GENERIC and own.get("board") and own.get("gh_id"):
        if not valid_job(own["board"], own["gh_id"]):
            raise TaskError("unsupported", "Le formulaire de ce dossier n'est pas reconnu.")
        return Form("greenhouse", str(own["board"]), str(own["gh_id"]))
    if provider == copilot.GENERIC:
        return None
    posting = ats.posting_of(opp.get("url"))
    if posting is not None:
        return Form(posting.provider, posting.company, posting.job_id)
    token, job_id = board_and_id(opp.get("source"), opp.get("url"))
    # Un board ou un numéro mal formé ne désigne aucune annonce (l'app lit pareil, `runJobRef`).
    return Form("greenhouse", str(token), str(job_id)) if valid_job(token, job_id) else None


def _form_of(
    opp: dict, previous: dict | None, form_url: str | None, run_provider: str | None = None
) -> Form:
    """Le formulaire à préparer, et donc le PÉRIMÈTRE de ce qui s'y écrit.

    Principe (revue de sécurité indépendante du 12/10) : c'est la PAGE qui décide. Le dossier
    et l'offre ne font que restreindre quelle page est acceptable ; l'adresse d'une offre,
    choisie par qui la publie, n'ouvre jamais rien à elle seule.

    - Le dossier (sinon l'offre) désigne une annonce Greenhouse ou Lever : la page doit ÊTRE
      cette annonce — son hôte, son board, son numéro (ou le formulaire que l'employeur
      héberge pour ce board). Une page d'un autre site, même au bon numéro : refusée.
    - Aucune plateforme reconnue (agrégateur, portail maison) : la page que la personne a
      confirmée dans l'extension fait foi. Si elle est une annonce reconnue, c'est elle qu'on
      prépare, périmètre entier ; sinon, formulaire inconnu : périmètre réduit, et seulement si
      l'extension l'a dit (`run_provider`).
    - Un remplissage qui se dit « formulaire inconnu » n'a JAMAIS plus que le périmètre réduit."""
    own = (previous or {}).get("job") or {}
    page = _page(form_url)
    expected = _expected(opp, own)
    mismatch = TaskError(
        "form_mismatch", "Le formulaire ouvert dans l'onglet n'est pas celui du dossier."
    )
    if run_provider == copilot.GENERIC:
        # L'extension n'a reconnu aucune plateforme dans cette page.
        if expected is not None or page is not None:
            raise mismatch
        host = ats.host_of(form_url)
        if host is None:
            raise TaskError("unsupported", "Ce formulaire n'est pas un formulaire reconnu.")
        # Un dossier par candidature ET par site : ce qui a été saisi ailleurs ne suit pas.
        return Form(copilot.GENERIC, host, str(opp.get("id") or ""), (str(form_url),))
    if expected is not None:
        if page is None or not _same(page, expected):
            raise mismatch
        return page
    if page is None:
        raise TaskError("unsupported", "Ce formulaire n'est pas un formulaire reconnu.")
    return page  # « Postuler » d'un agrégateur a mené à une annonce reconnue


def _carried(previous: dict | None, form: Form) -> dict | None:
    """Le dossier d'avant, s'il est celui de CE formulaire : même plateforme, même société (ou
    même site), même annonce. Sinon rien n'en est repris — ce que la personne a saisi sur un
    autre site ne s'écrit jamais ici (le dossier d'avant est gardé à part, `dossier_previous`)."""
    own = (previous or {}).get("job") or {}
    if not previous or not own:
        return previous
    same = (own.get("provider") or "greenhouse") == form.provider and str(
        own.get("board") or ""
    ).lower() == form.board.lower()
    if form.provider != copilot.GENERIC:
        same = same and str(own.get("gh_id") or "") == form.job_id
    return previous if same else None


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


# Réponses retenues du compte (« retenir pour mes prochaines candidatures », migration 116).
ANSWERS = "copilot_answer"
MAX_ANSWERS = 500


def _retained(client, user: str, log=print) -> list[dict]:
    """Ce que CE compte a demandé de retenir, le plus récent d'abord (`apply/retained.py`).
    Table absente (116 pas encore appliquée) ou panne de lecture : rien de retenu, c'est tout —
    ses questions lui sont alors posées, jamais devinées. Une panne se dit au journal (son nom
    seul) : « rien de retenu » ne doit pas cacher des droits manquants."""
    try:
        rows = (
            client.table(ANSWERS)
            .select("label,value,options,scope,profile_key,updated_at")
            .eq("user_id", user)
            .order("updated_at", desc=True)
            .limit(MAX_ANSWERS)
            .execute()
            .data
        )
    except Exception as e:  # noqa: BLE001
        if getattr(e, "code", None) not in ("PGRST205", "42P01"):
            log(f"  ⚠ réponses retenues illisibles : {type(e).__name__}")
        return []
    return rows or []


def handle(
    client,
    task: dict,
    *,
    profile: dict,
    bank: dict,
    llm,
    documents: dict[str, str] | None = None,
    rights: work_rights.Rights | None = None,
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
    # Lever, Ashby et Greenhouse : le relevé public déjà lu par le copilote nourrit la même
    # source de faits que l'Inbox. Jamais les réponses ni le dossier de la personne.
    try:
        from apply_policy import form_facts_from_questions

        public_form = form_facts_from_questions(copilot.survey_questions(survey))
        client.table("opportunity").update(
            {"form_questions": public_form["questions"], "form_flags": public_form["flags"]}
        ).eq("id", app["opportunity_id"]).execute()
    except Exception:  # noqa: BLE001 — migration absente : la préparation continue comme avant
        pass
    form = _form_of(opp, app.get("dossier"), run.get("form_url"), run.get("provider"))
    if form.provider == copilot.GENERIC:
        llm = None  # formulaire inconnu : ni choix au jugement, ni brouillon, aucun appel
    token, job_id = form.board, form.job_id
    schema = None
    if form.has_api:
        try:
            schema = fetch(token, job_id)
        except Exception:  # noqa: BLE001 — annonce retirée, réseau coupé : la page suffit
            schema = None
    elig = apply_plan.eligibility(opp)
    consent = _consent_rules(client, user)
    # Les listes du bloc « Education » sont celles d'un board Greenhouse ; ailleurs, la page
    # porte ses options elle-même.
    lists = _education_lists(survey, token, profile, fetch_education) if form.has_api else None
    # Le choix au jugement des listes : la mémoire du compte d'abord (même question, même
    # réponse d'un formulaire à l'autre), puis le modèle, une fois par tâche quel que soit le
    # nombre de passes (ses réponses sont gardées par question).
    judge = fill.Memo(llm, _account_memory(client, user, app["id"]))
    # Ce qu'elle a demandé de retenir : complète son profil, répond aux mêmes questions.
    answers = _retained(client, user, log)
    # Ouvrir le copilote sur une offre hors cible, c'est décider d'y candidater quand même.
    elig["forced"] = elig["verdict"] == fit.HORS_CIBLE
    drafts: dict[str, object] = {}
    for attempt in range(WRITE_ATTEMPTS):
        if attempt:
            app = application()  # le dossier a changé pendant qu'on travaillait : on repart de lui
        # Le dossier d'un AUTRE formulaire (autre site, autre annonce) ne porte rien ici.
        previous = _carried(app.get("dossier"), form)
        dossier = copilot.resolve(
            # Les brouillons déjà rédigés à la passe d'avant ne sont pas redemandés au modèle.
            Planner(
                profile, bank, llm=None if attempt else llm, documents=documents, rights=rights
            ),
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
            provider=form.provider,
            form_urls=list(form.urls) if form.urls else None,
            retained=answers,
        )
        for f in dossier["fields"]:
            if f.get("kind") != "free_text" or f.get("edited"):
                continue
            if attempt and f["key"] in drafts:
                f["value"] = drafts[f["key"]]
            elif f.get("value"):
                drafts[f["key"]] = f["value"]
        payload = apply_plan.replan_payload(dossier, app if app.get("dossier") else None)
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


# --------------------------------------------------------------------------- #
# Le compte d'une tâche : son profil, son modèle — et pourquoi pas de modèle
# --------------------------------------------------------------------------- #
# Ce que `result.budget` dit au panneau (app/src/lib/copilot.ts, `BrainNotice`).
BUDGET_OK = "ok"
BUDGET_QUOTA = "quota"  # candidatures aidées par l'IA : quota du plan atteint ce mois-ci
BUDGET_SPEND_CAP = "spend_cap"  # plafond de dépense du compte
BUDGET_GLOBAL_CAP = "global_cap"  # plafond de dépense de Kairo, tous comptes confondus
BUDGET_UNAVAILABLE = "unavailable"  # pas de clé API : aucun appel possible
BUDGET_SUBSCRIPTION = "subscription"  # compte sans abonnement en cours : l'IA est aux abonnés
USAGE_KIND = "copilot"
LEDGER = "copilot_dossier"
MSG_NO_PROFILE = "Remplis d'abord ton profil candidat dans Réglages."


@dataclass(slots=True)
class Account:
    """Ce qu'une tâche reçoit de son compte. `budget` : None pour un compte non facturé (le
    propriétaire, abonnement) ; sinon ce qui a été décidé AVANT tout appel payant."""

    profile: dict
    bank: dict
    llm: object | None = None
    budget: str | None = None
    application_id: str | None = None
    counted: bool = False  # la candidature est déjà dans le registre du mois
    month: str = ""
    # Documents que la personne tient sur CETTE machine (profil local du propriétaire) : fait
    # du profil → nom. Ceux qu'un compte a déposés dans Kairo s'y ajoutent à chaque tâche.
    documents: dict[str, str] = field(default_factory=dict)


def declared_rights(client, user: str) -> work_rights.Rights | None:
    """Les pays où le compte dit travailler sans visa / avec visa (Réglages, `profile`,
    migration 090). Illisibles ou jamais renseignés : None — le profil candidat répond seul.
    Rien n'en est écrit au journal."""
    try:
        rows = (
            client.table("profile")
            .select("work_countries,visa_countries")
            .eq("user_id", user)
            .limit(1)
            .execute()
            .data
        )
    except Exception:  # noqa: BLE001 — base d'avant la 090, réseau : pas de pays déclarés
        return None
    row = rows[0] if rows else {}
    rights = work_rights.Rights.declared(row.get("work_countries"), row.get("visa_countries"))
    return rights if rights.work or rights.visa else None


def _local_documents(profile: dict) -> dict[str, str]:
    """Les documents du profil LOCAL dont le fichier existe sur cette machine : la personne
    les choisit dans le panneau de l'extension. Seule l'existence est regardée."""
    found = {}
    for dotted in cloud.COPILOT_DOCUMENTS:
        value, _ = prof.get(profile, dotted)
        if value and Path(str(value)).is_file():
            found[dotted] = Path(str(value)).name
    return found


def local_account(bank: dict, llm_client):
    """Le propriétaire, sur son Mac : son fichier, relu à chaque tâche (il le corrige entre
    deux remplissages), et son abonnement."""

    def account(_client, _task: dict) -> Account:
        profile = prof.closed_profile(prof.load_profile())
        return Account(profile, bank, llm_client, documents=_local_documents(profile))

    return account


def _base_profile(client, user: str, key: bytes | None) -> tuple[dict, dict]:
    """Le profil candidat du compte, lu en base. Chiffré illisible (clé absente ou changée,
    donnée abîmée) : le profil SANS ses réponses sensibles — ces questions restent « à toi »,
    le reste du formulaire se remplit."""
    try:
        profile, bank, _documents = cloud.load_profile(client, user, key)
    except sealed.SealError:
        profile, bank, _documents = cloud.load_profile(client, user, key, sealed_part=False)
    return profile, bank


def _billed_client():
    """Le client payant (clé API de Kairo), ou None s'il n'y en a pas."""
    client, _notes = llm.resolve_client(routing.SDK, llm.default_model(), "none")
    return client if client.billed else None


def _budget(client, user: str, application_id: str, now: datetime) -> tuple[str, bool, str]:
    """(budget, candidature déjà comptée, mois) — décidé AVANT tout appel payant, dans
    l'ordre : plafond global, plafond du compte, quota du plan. Une candidature déjà aidée ce
    mois-ci garde son modèle (ses relevés suivants ne recomptent rien)."""
    month = routing.month_start(now)[:10]
    try:
        routing.check_quota(client, user, plans.estimate_usd(USAGE_KIND, 1), now)
    except routing.NoSubscription:
        return BUDGET_SUBSCRIPTION, False, month
    except routing.GlobalCapReached:
        return BUDGET_GLOBAL_CAP, False, month
    except routing.QuotaExceeded:
        return BUDGET_SPEND_CAP, False, month
    aided = {
        r["application_id"]
        for r in client.table(LEDGER)
        .select("application_id")
        .eq("user_id", user)
        .eq("month", month)
        .execute()
        .data
        or []
    }
    if application_id in aided:
        return BUDGET_OK, True, month
    sub = routing.subscription_for(client, user, now)
    limit = plans.limits_for(sub["plan"], sub["limits"])["apply_dossiers_per_month"]
    return (BUDGET_OK if len(aided) < limit else BUDGET_QUOTA), False, month


def cloud_account(*, key: bytes | None, client=None, now=None):
    """Tout autre compte, sur Railway : profil en base, modèle payé par Kairo dans les
    limites du plan. `client` : fabrique du client payant (un neuf par tâche : ses compteurs
    sont ceux de la tâche)."""
    make = client or _billed_client
    clock = now or (lambda: datetime.now(UTC))

    def account(db_client, task: dict) -> Account:
        user = task["user_id"]
        try:
            profile, bank = _base_profile(db_client, user, key)
        except cloud.ProfileMissing:
            raise TaskError("no_profile", MSG_NO_PROFILE) from None
        run = _one(
            db_client.table("copilot_run")
            .select("application_id")
            .eq("id", task["run_id"])
            .eq("user_id", user),
            "not_found",
            "Remplissage",
        )
        budget, counted, month = _budget(db_client, user, run["application_id"], clock())
        model = make() if budget == BUDGET_OK else None
        if budget == BUDGET_OK and model is None:
            budget = BUDGET_UNAVAILABLE
        return Account(profile, bank, model, budget, run["application_id"], counted, month)

    return account


# --------------------------------------------------------------------------- #
# Le Mac du propriétaire ne répond pas (décision de Ben du 12/10)
# --------------------------------------------------------------------------- #
# Son compte reste servi par son abonnement, sur son Mac (backend claude-cli), jamais par l'API
# payante. Mais un Mac endormi ne doit pas laisser un formulaire vide : passé ce délai, le worker
# du cloud remplit par les RÈGLES SEULES — aucun modèle, aucun appel payant — et la tâche le dit.
# Même délai que celui où le panneau dit « ton Mac ne répond pas » (`BRAIN_WAIT_MS`, app).
MAC_WAIT_SECONDS = 20
MAC_WAIT_ENV = "KAIRO_COPILOT_MAC_WAIT_SECONDS"
MAC_BUSY = timedelta(minutes=2)  # une tâche du Mac en cours depuis moins : il est réveillé
MAC_RETRY = timedelta(seconds=60)  # une tâche qu'on ne peut pas servir n'est pas relue en boucle
BUDGET_MAC = "mac_unreachable"  # ce que `result.budget` dit au panneau


def mac_fallback(*, key: bytes | None, wait: int | None = None, now=None):
    """Rend la prise des tâches que le Mac du propriétaire a laissées en attente : (file,
    client_for, worker) → (tâche, compte sans modèle), ou None.

    Une tâche n'est prise que si : elle attend depuis `wait` secondes ; le Mac ne travaille pas
    (aucune de ses tâches en cours depuis peu) ; le compte a un profil candidat EN BASE (sinon il
    ne vit que sur le Mac : la tâche l'attend, rien n'est refusé). La prise est conditionnelle
    (`status = queued`) : si le Mac se réveille entre-temps, c'est lui qui sert."""
    clock = now or (lambda: datetime.now(UTC))
    seconds = wait if wait is not None else int(os.environ.get(MAC_WAIT_ENV) or MAC_WAIT_SECONDS)
    skipped: dict[str, datetime] = {}

    def claim(queue, client_for, worker: str) -> tuple[dict, Account] | None:
        at = clock()
        stamp = at.isoformat(timespec="seconds")
        waiting = (
            queue.table("copilot_task")
            .select("*")
            .eq("backend", routing.CLI)
            .eq("status", "queued")
            .lte("created_at", (at - timedelta(seconds=seconds)).isoformat(timespec="seconds"))
            .order("created_at")
            .limit(5)
            .execute()
            .data
            or []
        )
        for task in waiting:
            if skipped.get(task["id"], at) > at:
                continue
            user = task["user_id"]
            busy = (
                queue.table("copilot_task")
                .select("id")
                .eq("backend", routing.CLI)
                .eq("user_id", user)
                .eq("status", "running")
                .gte("heartbeat_at", (at - MAC_BUSY).isoformat(timespec="seconds"))
                .limit(1)
                .execute()
                .data
            )
            if busy:
                continue
            try:
                profile, bank = _base_profile(client_for(user), user, key)
            except cloud.ProfileMissing:
                skipped[task["id"]] = at + MAC_RETRY
                continue
            taken = (
                queue.table("copilot_task")
                .update(
                    {
                        "status": "running",
                        "worker": worker,
                        "attempts": int(task.get("attempts") or 0) + 1,
                        "started_at": stamp,
                        "heartbeat_at": stamp,
                    }
                )
                .eq("id", task["id"])
                .eq("status", "queued")
                .execute()
                .data
            )
            if not taken:
                continue  # le Mac vient de la prendre : elle est à lui
            # `counted` : rien à compter — ni dépense, ni unité du quota (aucun appel).
            return taken[0], Account(profile, bank, None, BUDGET_MAC, counted=True)
        return None

    return claim


def _settle(client, task: dict, account: Account, log) -> dict:
    """Après une tâche facturable : la dépense est écrite (payée même si la tâche a échoué),
    et la candidature entre au registre du mois à son premier appel. Rend ce que la tâche en
    garde — des compteurs, jamais une réponse."""
    if account.budget is None:
        return {}
    stats = getattr(account.llm, "stats", None)
    calls = int(getattr(stats, "calls", 0) or 0)
    if calls:
        try:
            routing.record_usage(
                client,
                routing.Route("", routing.SDK, account.llm, []),
                user_id=task["user_id"],
                kind=USAGE_KIND,
                items=0 if account.counted else 1,
            )
            if not account.counted:
                client.table(LEDGER).insert(
                    {
                        "user_id": task["user_id"],
                        "application_id": account.application_id,
                        "month": account.month,
                    }
                ).execute()
        except Exception as e:  # noqa: BLE001 — le comptage ne fait jamais échouer un remplissage
            log(f"  ⚠ usage non enregistré : {type(e).__name__}")
    cost = round(float(getattr(stats, "cost_usd", 0.0) or 0.0), 6)
    return {"budget": account.budget, "llm": {"calls": calls, "cost_usd": cost}}


def run_once(client_for, backend: str, worker: str, *, account, stranded=None, log=print) -> int:
    """Prend et traite les tâches en attente pour ce backend ; rend leur nombre. `account` :
    (client, tâche) → le compte de la tâche (`local_account` ou `cloud_account`). `stranded`
    (worker du cloud seulement, `mac_fallback`) : quand sa file est vide, les tâches que le Mac
    du propriétaire a laissées en attente — remplies par les règles seules."""
    queue = client_for(None)
    done = 0
    while True:
        tasks = (
            queue.rpc("copilot_task_claim", {"p_backend": backend, "p_worker": worker})
            .execute()
            .data
        )
        ready: Account | None = None
        if tasks:
            task = tasks[0]
        else:
            found = stranded(queue, client_for, worker) if stranded else None
            if not found:
                return done
            task, ready = found
            log(f"  · tâche {task['id'][:8]} : le Mac ne répond pas, règles seules")
        done += 1
        served: Account | None = None
        client = None
        started = time.monotonic()
        try:
            client = client_for(task["user_id"])
            served = ready or account(client, task)
            result = handle(
                client,
                task,
                profile=served.profile,
                bank=served.bank,
                llm=served.llm,
                # Ce que l'extension pourra déposer : les documents déposés dans Kairo (ils
                # passent devant), sinon un fichier du profil local.
                documents={**served.documents, **cloud.stored_documents(client, task["user_id"])},
                rights=declared_rights(client, task["user_id"]),
                log=log,
            )
            fields = {"status": "done", "result": result, "message": None}
        except TaskError as e:
            log(f"  ✗ tâche {task['id'][:8]} : {e.code}")
            fields = {"status": "failed", "message": f"{e.code} : {e}"}
        except prof.ProfileNotAllowed as e:
            log(f"  ✗ profil local refusé — {e}")
            fields = {"status": "failed", "message": "profile_not_allowed : profil local refusé."}
        except Exception as e:  # noqa: BLE001 — jamais le message : il peut citer une valeur
            log(f"  ✗ tâche {task['id'][:8]} : {type(e).__name__}")
            fields = {"status": "failed", "message": f"error : {type(e).__name__}"}
        if served is not None:
            spent = _settle(client, task, served, log)
            if spent and fields["status"] == "done":
                # Durée de la tâche : la personne attend devant son onglet (mesure, COPILOT.md).
                ms = int((time.monotonic() - started) * 1000)
                fields["result"] = {**fields["result"], **spent, "ms": ms}
        queue.table("copilot_task").update({**fields, "finished_at": _now()}).eq(
            "id", task["id"]
        ).execute()


def _someone_is_filling(client, now: datetime | None = None) -> bool:
    """Un remplissage a-t-il donné signe de vie depuis peu ? (Chaque appel de l'extension
    rafraîchit `updated_at` ; un remplissage laissé « à relire » depuis une heure ne tient
    pas le worker éveillé.)"""
    since = ((now or datetime.now(UTC)) - LIVE_WINDOW).isoformat(timespec="seconds")
    rows = (
        client.table("copilot_run")
        .select("id")
        .in_("state", LIVE_STATES)
        .gte("updated_at", since)
        .limit(1)
        .execute()
        .data
    )
    return bool(rows)


def task_note(backend: str, *, fallback: bool = False):
    """Les notifications qui réveillent ce worker : les tâches de son backend ; pour le worker
    du cloud (`fallback`), aussi celles du Mac, qu'il remplit par les règles s'il ne répond pas."""
    backends = {backend, routing.CLI} if fallback else {backend}
    return lambda n: n.table == "copilot_task" and n.backend in backends


def _mac_wait_seconds() -> int:
    return int(os.environ.get(MAC_WAIT_ENV) or MAC_WAIT_SECONDS)


def _queue_has_work(client, backend: str, *, fallback: bool = False) -> bool:
    """Le filet (écoute en place, aucune notification depuis 5 min) : UNE lecture d'un id au
    plus — une tâche en file pour ce backend (ou pour le Mac, `fallback`), ou une tâche dont le
    worker a disparu (battement de plus de 2 min, reprise par `copilot_task_claim`)."""
    # Guillemets : la valeur porte des « : » (syntaxe des filtres logiques de PostgREST).
    stale = f'"{(datetime.now(UTC) - timedelta(minutes=2)).strftime("%Y-%m-%dT%H:%M:%SZ")}"'
    backends = [backend, routing.CLI] if fallback else [backend]
    rows = (
        client.table("copilot_task")
        .select("id")
        .in_("backend", backends)
        .or_(f"status.eq.queued,and(status.eq.running,heartbeat_at.lt.{stale})")
        .limit(1)
        .execute()
        .data
    )
    return bool(rows)


class Pace:
    """Le rythme du worker en continu.

    Avec écoute (`waker` à l'écoute de `kairo_jobs`) : une passe à chaque tâche qui entre en
    file ; sinon un seul regard (`has_work`, une lecture d'un id) toutes les `filet` secondes.
    Le worker du cloud (`fallback`) qui apprend qu'une tâche du Mac est en file revient voir
    MAC_WAIT_SECONDS plus tard : si le Mac dort, il la remplit par les règles seules.
    Sans écoute (pas d'URL, connexion perdue) : l'ancien rythme — rien sans remplissage vivant
    (`filling`, une lecture par passe), passes serrées tant qu'il vit (spec § 7.1)."""

    def __init__(
        self,
        *,
        run,
        filling,
        has_work,
        rests: tuple[float, float],
        waker: wakeup.Waker | None = None,
        fallback: bool = False,
        filet: float | None = None,
        stopped=None,
        clock=time.monotonic,
    ) -> None:
        self.run, self.filling, self.has_work = run, filling, has_work
        self.busy, self.idle = rests
        self.waker, self.fallback = waker, fallback
        self.filet = wakeup.filet_s() if filet is None else filet
        self.stopped = stopped or (lambda: _stop)
        self.clock = clock
        self.live = False
        self.woken = True  # premier passage : un regard sur la file
        self.recheck: float | None = None

    def listening(self) -> bool:
        return self.waker is not None and self.waker.listening

    def one_pass(self) -> int:
        if self.listening():
            due = self.recheck is not None and self.clock() >= self.recheck
            if due:
                self.recheck = None
            if not (self.woken or due) and not self.has_work():
                return 0
            return self.run()
        self.live = self.filling()
        return self.run() if self.live else 0

    def pause(self, done: int) -> float:
        if self.listening():
            if self.recheck is not None:
                return max(0.5, min(self.filet, self.recheck - self.clock()))
            return self.filet
        return 0.2 if done else self.busy if self.live else self.idle

    def wait(self, seconds: float) -> None:
        if self.waker is None:
            wait_unless_stopped(seconds)
            return
        notes = self.waker.wait(seconds, self.stopped)
        self.woken = bool(notes)
        if self.fallback and any(n.backend == routing.CLI for n in notes):
            at = self.clock() + _mac_wait_seconds() + 1
            self.recheck = at if self.recheck is None else min(self.recheck, at)


_stop = False


def _request_stop(*_a) -> None:
    global _stop
    _stop = True


# Panne de réseau ou de base : secondes d'attente avant chaque nouvel essai, puis la dernière
# valeur tant que ça dure. Court d'abord (une coupure d'un instant ne doit pas se voir), une
# minute au plus (le service reprend dans la minute qui suit le retour de la connexion).
RETRY_SECONDS = (2, 5, 15, 30, 60)
# Une panne qui dure se rappelle au journal toutes les N tentatives — jamais une trace par essai.
RETRY_REMINDER = 20


def wait_unless_stopped(seconds: float) -> None:
    """Attend, en restant à l'écoute d'un arrêt (launchd, Railway) : relu chaque seconde."""
    left = float(seconds)
    while left > 0 and not _stop:
        time.sleep(min(1.0, left))
        left -= 1.0


def serve(
    one_pass,
    pause,
    *,
    once: bool = False,
    wait=None,
    stopped=None,
    log=print,
) -> None:
    """La boucle du worker : une passe sur la file (`one_pass` → nombre de tâches servies),
    puis le repos que dit `pause(servies)`, jusqu'à ce qu'on lui demande d'arrêter.

    Elle ne sort PAS sur une erreur. Réseau tombé, base injoignable : elle attend — de plus en
    plus longtemps, `RETRY_SECONDS` — et réessaie ; au retour, le rythme normal reprend. Avant,
    le processus sortait et launchd (ou Railway) le relançait toutes les 15 s : 1 743 relances
    et 9 Mo de traces pendant la coupure de la nuit du 13/10. Le journal dit la panne une fois
    (« passe interrompue », avec le TYPE de l'erreur : réseau ou autre, il ne présume pas),
    la rappelle de loin en loin, dit son retour — jamais le message de l'erreur, qui peut citer
    une adresse ou une valeur. `once` : une passe unique dit sa panne (elle remonte). Le service
    coupé pour quota (402) : une ligne, puis 30 min de sommeil par essai (`wakeup.QuotaGate`)."""
    if once:
        # Une passe, rien d'autre : ni repos à calculer, ni panne maquillée.
        one_pass()
        return
    # Lus à l'appel, pas à la définition : l'arrêt demandé et l'attente sont ceux du module.
    wait = wait or wait_unless_stopped
    stopped = stopped or (lambda: _stop)
    gate = wakeup.QuotaGate("copilote", log)
    failures = 0
    while not stopped():
        try:
            rest = pause(one_pass())
            gate.ok()
            if failures:
                log(f"  · service rétabli après {failures} essai(s)")
            failures = 0
        except Exception as e:  # noqa: BLE001 — réseau, base : la boucle survit
            quota = gate.check(e)
            if quota is not None:
                # Coupure pour quota (402) : une ligne, 30 min de sommeil, pas de relance serrée.
                rest = quota
                if stopped():
                    return
                wait(rest)
                continue
            failures += 1
            rest = RETRY_SECONDS[min(failures, len(RETRY_SECONDS)) - 1]
            if failures == 1:
                log(f"  ⚠ passe interrompue ({type(e).__name__}) : nouvel essai dans {rest} s")
            elif failures % RETRY_REMINDER == 0:
                log(f"  ⚠ toujours en panne après {failures} essais ({type(e).__name__})")
        if stopped():
            return
        wait(rest)


# Ce que porte le modèle du LaunchAgent (`com.ben.kairo-copilot-worker.plist`) tant que
# l'installation ne l'a pas rempli : aucune adresse n'est commitée.
OWNER_PLACEHOLDER = "__ALLOWED_EMAIL__"


def owner_identity_problem(email: str | None) -> str | None:
    """Le worker du Mac sert le compte du PROPRIÉTAIRE par son abonnement : il doit savoir qui
    c'est (`routing.owner_email`). None : il le sait. Sinon la phrase à dire — sans jamais
    recopier une adresse (un journal n'en porte pas).

    Incident du 13/10 : lancé depuis un checkout sans `app/.env.local`, il ne le savait pas et
    plantait au premier remplissage (RoutingError), après un `--check` qui disait « admis »."""
    value = (email or "").strip()
    if "@" in value and value.lower() != OWNER_PLACEHOLDER.lower():
        return None
    return (
        "Propriétaire inconnu : ALLOWED_EMAIL est absente, ou le modèle du LaunchAgent n'a pas "
        "été rempli. Le worker la lit dans son environnement (LaunchAgent, scraper/.env), sinon "
        "dans app/.env.local du checkout d'où il tourne — docs/COPILOT.md, « Le worker du Mac »."
    )


def main() -> None:
    load_dotenv(db.ROOT / ".env")
    ap = argparse.ArgumentParser(description="Worker de la file copilot_task.")
    ap.add_argument("--backend", choices=list(routing.BACKENDS), default=routing.CLI)
    ap.add_argument("--once", action="store_true", help="une passe puis sortie")
    ap.add_argument("--no-llm", action="store_true", help="textes libres = banque brute")
    ap.add_argument("--check", action="store_true", help="vérifie le profil local, puis sort")
    args = ap.parse_args()
    worker = f"{socket.gethostname()}:{args.backend}"
    stranded = None
    if args.backend == routing.SDK:
        # Railway : tous les comptes sauf le propriétaire. Aucun fichier local n'est lu.
        try:
            key = sealed.load_key()
        except sealed.SealError:
            key = None
            print(
                f"  · {sealed.KEY_ENV} absente ou illisible : les réponses sensibles des "
                "profils restent à la personne"
            )
        paid = bool(os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_BASE_URL"))
        account = cloud_account(key=key, client=(lambda: None) if args.no_llm else None)
        # Le Mac du propriétaire endormi : ses tâches en attente sont remplies par les règles.
        stranded = mac_fallback(key=key)
        said = llm.default_model() if paid and not args.no_llm else "règles seules (pas de clé)"
        print(f"▸ worker du copilote (sdk) — modèle : {said}", flush=True)
    else:
        try:
            profile = prof.closed_profile(prof.load_profile())
        except prof.ProfileNotAllowed as e:
            raise SystemExit(f"Profil local refusé — {e}") from None
        unknown_owner = owner_identity_problem(routing.owner_email())
        if args.check:
            missing = [p for p in prof.missing_fields(profile) if not p.startswith("eeo")]
            print(
                f"Profil admis ({prof.PROFILE_PATH.name}). "
                f"À remplir : {', '.join(missing) or 'rien'}."
            )
            if unknown_owner:
                raise SystemExit(unknown_owner)
            print("Propriétaire reconnu (ALLOWED_EMAIL).")
            return
        llm_client = None
        if not args.no_llm:
            # Sans propriétaire connu, la route vers son abonnement ne se résout pas : le dire
            # en une phrase, tout de suite, plutôt que planter au premier remplissage.
            if unknown_owner:
                raise SystemExit(unknown_owner)
            try:
                llm_client = routing.resolve_for_user(
                    model=llm.default_model(), failure_mode="none"
                ).client
            except routing.BackendUnavailable as e:
                print(f"  · {e} : textes libres = banque brute")
        account = local_account(prof.load_answer_bank(), llm_client)
        drafts = "claude-cli" if llm_client else "banque brute"
        print(f"▸ worker du copilote ({args.backend}) — textes libres : {drafts}")
    if not args.once:
        signal.signal(signal.SIGTERM, _request_stop)  # arrêt propre (Railway, launchd)
    # La file : un seul client pour toutes les passes — créé à la première passe, DANS la boucle.
    # Le créer demande déjà le réseau : un Mac allumé hors ligne ne doit pas faire sortir le worker.
    queues: list = []

    def client_for(user: str | None):
        if not queues:
            queues.append(db.get_client())
        return queues[0] if user is None else db.get_client(user)

    def run() -> int:
        return run_once(client_for, args.backend, worker, account=account, stranded=stranded)

    if args.once:
        serve(run, lambda _done: 0, once=True)
        return
    fallback = stranded is not None
    # Écoute de `kairo_jobs` (migration 230) : une tâche qui entre en file réveille le worker
    # dans la seconde ; sans notification, un regard sur la file toutes les 5 min (filet).
    waker = wakeup.Waker.from_env(
        accept=task_note(args.backend, fallback=fallback),
        label=f"copilote {args.backend}",
        log=lambda m: print(m, flush=True),
    )
    pace = Pace(
        run=run,
        filling=lambda: _someone_is_filling(client_for(None)),
        has_work=lambda: _queue_has_work(client_for(None), args.backend, fallback=fallback),
        rests=IDLE_SECONDS[args.backend],
        waker=waker,
        fallback=fallback,
    )
    serve(pace.one_pass, pace.pause, wait=pace.wait)


if __name__ == "__main__":
    main()
