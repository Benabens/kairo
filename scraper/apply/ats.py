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
# `re.ASCII` : sans lui, « ignorer la casse » fait passer des lettres Unicode pour des lettres
# latines (« ſ » pour « s ») — le navigateur, lui, ne les confond pas.
_LEVER_PATH = re.compile(rf"/({_SLUG})/({_UUID})(?:/(apply|thanks))?/?", re.I | re.A)
_LEVER_REF = re.compile(rf"lever:({_SLUG})/({_UUID})", re.A)

# Boards Greenhouse dont le formulaire vit sur le site de l'EMPLOYEUR — miroir de `HOSTED`
# (extension/src/page/adapters/greenhouse-recipe.ts) et de `HOSTED_FORMS` (app/src/lib/copilot.ts) :
# board → (hôte, chemin qui porte le numéro d'annonce, paramètre qui peut le répéter).
_HOSTED = {
    "janestreet": (
        "janestreet.com",
        re.compile(r"/join-jane-street/apply/(\d{1,20})/?", re.A),
        "gh_jid",
    ),
}


def _split(url: str | None):
    """(hôte, chemin, requête) d'une adresse https lue comme le navigateur la lirait ; None :
    pas une adresse sûre. Ni identifiants dans l'adresse (`user@`), ni barre oblique inversée
    (Chrome la lit comme « / » : l'hôte ne serait pas celui que Python croit), ni point final."""
    text = str(url or "")
    if "\\" in text or any(ord(c) < 33 for c in text):
        return None
    try:
        parts = urlsplit(text)
        host = (parts.hostname or "").lower()
        port = parts.port
    except ValueError:
        return None
    if parts.scheme != "https" or not host or host.endswith("."):
        return None
    if parts.username is not None or parts.password is not None or "@" in parts.netloc:
        return None
    return host, parts.path, parts.query, port


def host_of(url: str | None) -> str | None:
    """L'hôte d'une adresse https sûre (avec son port s'il n'est pas 443) ; None sinon."""
    parts = _split(url)
    if parts is None:
        return None
    host, _path, _query, port = parts
    return host if port in (None, 443) else f"{host}:{port}"


def hosted_greenhouse(url: str | None) -> tuple[str, str] | None:
    """(board, numéro) quand cette adresse est le formulaire qu'un employeur héberge pour son
    board Greenhouse : son hôte, son chemin entier ; le paramètre qui répète le numéro peut le
    confirmer, jamais le contredire."""
    parts = _split(url)
    if parts is None:
        return None
    host, path, query, _port = parts
    for board, (domain, path_rx, param) in _HOSTED.items():
        if host != domain and not host.endswith("." + domain):
            continue
        m = path_rx.fullmatch(path)
        if m is None:
            continue
        echoed = re.search(rf"(?:^|&){param}=([^&]*)", query)
        if echoed is None or echoed.group(1) == m.group(1):
            return board, m.group(1)
    return None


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
    parts = _split(url)
    if parts is None:
        return None
    host, path, _query, port = parts
    if host not in LEVER_HOSTS or port not in (None, 443):
        return None
    m = _LEVER_PATH.fullmatch(path)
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
