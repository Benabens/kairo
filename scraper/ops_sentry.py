"""Suivi des erreurs des services Python de Railway — Sentry, projet `kairo-workers` (UE).

Branché par les points d'entrée : `llm_worker.py`, `apply_worker.py`, `cron.py`,
`models_watch_cron.py` (`init("<service>")`) ; les étapes des crons passent par
`python ops_sentry.py <script> <args…>` (cron.run_step) : leurs exceptions non rattrapées y
arrivent aussi. Sans `SENTRY_DSN`, tout est inerte.

Rien de personnel ne part (docs/OBSERVABILITY.md § Filtrage) : ni variables locales (un CV, un
dossier, une note y passent), ni requête, ni compte, ni nom de machine ; les adresses e-mail, les
jetons et les paramètres d'URL sont effacés de chaque texte (message, exception, journal) ; d'un
fil d'Ariane il ne reste que la catégorie, le niveau et l'heure.

`alert()` sert aux alertes d'exploitation (dépense IA, file en retard, worker inactif) : une
empreinte fixe → UNE issue Sentry par panne, donc un e-mail à la première fois (règle « nouvelle
erreur, régression ou réapparition »), puis le silence tant qu'elle reste ouverte.
"""

from __future__ import annotations

import os
import re
import threading
import time
from typing import Any

_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
# Jetons reconnaissables : JWT (eyJ…), clés Stripe / Anthropic / Resend / GitHub, en-têtes Bearer.
_TOKEN = re.compile(
    r"\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*"
    r"|\b(?:sk|rk|pk|whsec|re|ghp|gho|github_pat|sk-ant|sb_secret|sb_publishable)[-_][\w-]{12,}"
    r"|\bya29\.[\w-]{12,}|\b1//[\w-]{12,}|\bAIza[\w-]{20,}"
    r"|(?i:bearer)\s+[\w.~+/-]{12,}"
)
_QUERY = re.compile(r"(https?://[^\s?#\"']+)\?[^\s\"']*")
# Détails de Postgres qui recopient des valeurs de la ligne (texte de CV, nom, adresse) :
# « Failing row contains (…) », « Key (email)=(…) », et tout ce qui suit « DETAIL: ».
_PG_ROW = re.compile(r"Failing row contains[^\n]*|Key \(.*?\)=\(.*?\)|DETAIL:.*", re.S)

_lock = threading.Lock()
_last_alert: dict[str, float] = {}
_ready = False


def scrub_text(text: str) -> str:
    """Efface d'un texte les adresses e-mail, les jetons, les paramètres d'URL et les valeurs
    recopiées par Postgres dans ses messages d'erreur."""
    text = _PG_ROW.sub("[valeurs]", text)
    text = _QUERY.sub(r"\1", text)
    text = _TOKEN.sub("[jeton]", text)
    return _EMAIL.sub("[e-mail]", text)


def _scrub_value(value: Any) -> Any:
    return scrub_text(value) if isinstance(value, str) else value


def scrub_event(event: dict, _hint: dict | None = None) -> dict:
    """Retire d'un événement tout ce qui peut porter une donnée personnelle."""
    for key in ("request", "user", "extra", "server_name", "modules"):
        event.pop(key, None)
    contexts = event.get("contexts")
    if isinstance(contexts, dict):
        # Seuls le moteur et le système restent : le reste (trace, état) peut citer un contenu.
        event["contexts"] = {k: v for k, v in contexts.items() if k in ("runtime", "os")}
    if isinstance(event.get("message"), str):
        event["message"] = scrub_text(event["message"])
    logentry = event.get("logentry")
    if isinstance(logentry, dict):
        event["logentry"] = {
            "message": scrub_text(str(logentry.get("message") or "")),
            # Un paramètre non textuel (dict, liste) est rendu en texte pour être filtré lui aussi.
            "params": [scrub_text(str(p)) for p in logentry.get("params") or []],
        }
    for exc in (event.get("exception") or {}).get("values") or []:
        if isinstance(exc.get("value"), str):
            exc["value"] = scrub_text(exc["value"])
        _scrub_frames(exc)
    for thread in (event.get("threads") or {}).get("values") or []:
        _scrub_frames(thread)
    crumbs = event.get("breadcrumbs")
    if isinstance(crumbs, dict):
        crumbs["values"] = [_crumb(c) for c in crumbs.get("values") or []]
    tags = event.get("tags")
    if isinstance(tags, dict):
        event["tags"] = {k: _scrub_value(v) for k, v in tags.items()}
    return event


def _scrub_frames(holder: dict) -> None:
    """Un cadre garde fichier, fonction et ligne ; ni ses variables, ni des lignes de source
    qui citeraient une valeur sans filtrage."""
    for frame in (holder.get("stacktrace") or {}).get("frames") or []:
        frame.pop("vars", None)
        if isinstance(frame.get("context_line"), str):
            frame["context_line"] = scrub_text(frame["context_line"])
        for key in ("pre_context", "post_context"):
            if isinstance(frame.get(key), list):
                frame[key] = [_scrub_value(line) for line in frame[key]]


def _crumb(crumb: dict) -> dict:
    return {k: crumb[k] for k in ("timestamp", "category", "level", "type") if k in crumb}


def scrub_breadcrumb(crumb: dict, _hint: dict | None = None) -> dict:
    return _crumb(crumb)


def init(fallback_service: str) -> bool:
    """Branche Sentry pour ce service (nom Railway, à défaut `fallback_service`). Vrai si actif."""
    global _ready
    service = os.environ.get("RAILWAY_SERVICE_NAME") or fallback_service
    dsn = (os.environ.get("SENTRY_DSN") or "").strip()
    if not dsn:
        return False
    os.environ.setdefault("SENTRY_AGENT_HINTS", "0")  # pas de conseils du SDK dans les journaux
    import sentry_sdk

    sentry_sdk.init(
        dsn=dsn,
        environment=os.environ.get("RAILWAY_ENVIRONMENT_NAME") or "production",
        release=os.environ.get("RAILWAY_GIT_COMMIT_SHA") or None,
        server_name=service,  # jamais le nom de la machine
        send_default_pii=False,
        include_local_variables=False,
        include_source_context=False,  # fichier, fonction, ligne : pas les lignes de code
        max_breadcrumbs=30,
        traces_sample_rate=0,  # erreurs seulement
        # Pas d'intégration activée d'office (Anthropic, httpx…) : elles décrivent des appels
        # (prompts, URL) ; restent celles par défaut (exceptions, journal, fils, sortie).
        auto_enabling_integrations=False,
        before_send=scrub_event,
        before_breadcrumb=scrub_breadcrumb,
    )
    sentry_sdk.set_tag("service", service)
    _ready = True
    return True


def active() -> bool:
    return _ready


def alert(
    message: str,
    *,
    fingerprint: list[str],
    level: str = "error",
    tags: dict[str, str] | None = None,
    every_s: float = 3600.0,
) -> bool:
    """Une alerte d'exploitation, groupée par `fingerprint`. Au plus une par empreinte et par
    `every_s` dans ce processus (le quota gratuit est de 5 000 événements par mois). Vrai si
    elle est partie vers Sentry."""
    if not _ready:
        return False
    key = "|".join(fingerprint)
    with _lock:
        last = _last_alert.get(key)
        if last is not None and time.monotonic() - last < every_s:
            return False
        _last_alert[key] = time.monotonic()
    import sentry_sdk

    with sentry_sdk.new_scope() as scope:
        scope.fingerprint = fingerprint
        scope.set_tag("alerte", fingerprint[0])
        for k, v in (tags or {}).items():
            scope.set_tag(k, v)
        sentry_sdk.capture_message(scrub_text(message), level=level)
    return True


def capture(exc: BaseException) -> None:
    """Une exception rattrapée qui doit quand même alerter (filtrée comme les autres)."""
    if _ready:
        import sentry_sdk

        sentry_sdk.capture_exception(exc)


def flush(timeout: float = 5.0) -> None:
    """À appeler avant la sortie d'un cron : sinon l'envoi en tâche de fond est perdu."""
    if _ready:
        import sentry_sdk

        sentry_sdk.flush(timeout)


def _run_script(argv: list[str]) -> None:
    """`python ops_sentry.py <script.py> <args…>` : joue le script comme s'il était lancé
    directement (même `__main__`, même `sys.argv`, même dossier), Sentry branché. Une exception
    non rattrapée part vers Sentry (excepthook), puis sort comme d'habitude (code 1)."""
    import runpy
    import sys

    script, *rest = argv
    if init("kairo-cron"):
        import sentry_sdk

        sentry_sdk.set_tag("etape", script)
    sys.argv = [script, *rest]
    # Une exception non rattrapée remonte jusqu'à l'excepthook de Sentry ; l'envoi se fait à la
    # sortie (intégration atexit), pas dans un `finally`.
    runpy.run_path(script, run_name="__main__")
    flush()


if __name__ == "__main__":
    import sys

    # Lancé en script, ce fichier est `__main__` ; le script joué, lui, fait `import ops_sentry`.
    # On passe par le module importé pour que les deux voient le même état (`_ready`) : sinon
    # `alert()` resterait muet dans les étapes de cron (bug relevé à la relecture du 05/12).
    import ops_sentry

    ops_sentry._run_script(sys.argv[1:])
