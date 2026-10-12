"""La table des plateformes de candidature, côté worker — miroir de `app/src/lib/ats.ts`.

Une seule question ici : quelle ANNONCE une adresse désigne-t-elle, et où est son formulaire ?
L'adresse est choisie par qui publie le lien : seul compte ce qui CHOISIT le formulaire servi —
l'hôte exact et le chemin entier, en https. Jamais le fragment, jamais un paramètre, jamais un
hôte « qui ressemble ». Greenhouse garde sa lecture d'origine (`greenhouse.board_and_id`).

Les deux lectures, TypeScript et Python, s'éprouvent sur les mêmes cas
(`app/src/lib/fixtures/ats-vectors.json`, `tests/test_ats.py`). La session « sources » tient la
clé d'annonce du catalogue (`kairo_url_key`, migration 096) : à réunir en une seule table.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from urllib.parse import urlsplit

_UUID = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
_SLUG = r"[a-z0-9][a-z0-9_-]{0,63}"
LEVER_HOSTS = ("jobs.lever.co", "jobs.eu.lever.co")
_LEVER_PATH = re.compile(rf"/({_SLUG})/({_UUID})(?:/(apply|thanks))?/?", re.I)
_LEVER_REF = re.compile(rf"lever:({_SLUG})/({_UUID})")


@dataclass(frozen=True, slots=True)
class Posting:
    provider: str
    #: Identité de l'annonce : `<plateforme>:<société>/<identifiant>`, en minuscules.
    ref: str
    #: Adresse directe du formulaire de candidature.
    form_url: str
    #: Ce que l'adresse affiche : `posting`, `form` ou `confirmation`.
    stage: str
    #: Société et identifiant, tels que le dossier les garde (`job.board`, `job.gh_id`).
    company: str
    job_id: str


def posting_of(url: str | None) -> Posting | None:
    """L'annonce que cette adresse désigne ; None : aucune que le copilote sache rattacher."""
    try:
        parts = urlsplit(str(url or ""))
        host = (parts.hostname or "").lower()
    except ValueError:
        return None
    if parts.scheme != "https" or host not in LEVER_HOSTS:
        return None
    m = _LEVER_PATH.fullmatch(parts.path)
    if not m:
        return None
    company, job_id, tail = m.group(1).lower(), m.group(2).lower(), (m.group(3) or "").lower()
    stage = {"apply": "form", "thanks": "confirmation"}.get(tail, "posting")
    return Posting(
        "lever",
        f"lever:{company}/{job_id}",
        f"https://{host}/{company}/{job_id}/apply",
        stage,
        company,
        job_id,
    )


def posting_from_ref(ref: object) -> Posting | None:
    """L'annonce d'une référence gardée en base ; mal formée, elle ne désigne rien."""
    m = _LEVER_REF.fullmatch(ref) if isinstance(ref, str) else None
    if not m:
        return None
    company, job_id = m.group(1), m.group(2)
    form_url = f"https://{LEVER_HOSTS[0]}/{company}/{job_id}/apply"
    return Posting("lever", ref, form_url, "form", company, job_id)
