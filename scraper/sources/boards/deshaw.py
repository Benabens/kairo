"""D. E. Shaw — www.deshaw.com, par les données que sa page « Choose your path » embarque.

Pas d'API ni de plateforme tierce : `GET https://www.deshaw.com/careers/choose-your-path` porte,
dans son bloc `__NEXT_DATA__`, toutes les annonces avec leur texte (12 stages et 89 postes le
12/10/2026). Une seule requête par passage, aucune requête de détail.

Le site range lui-même ses stages dans une liste à part (`internships`) : c'est elle qui dit
qu'une annonce est étudiante (« Industry Placement Year » n'a pas un titre de stage). Il ne
donne pas de date de publication : elle reste vide, jamais inventée.
"""

from __future__ import annotations

import json
import re
from typing import Any
from urllib.parse import urlsplit

from ..base import RawOpportunity
from .core import BoardTarget, Stub, offer
from .http import PoliteHttp

PROVIDER = "deshaw"
_HOST = "www.deshaw.com"
_PAGE = f"https://{_HOST}/careers/choose-your-path"
_DATA_RE = re.compile(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', re.S)
_JOB_RE = re.compile(r"^/careers/[a-z0-9-]*-(\d+)/?$")
# Champs de texte d'une annonce, dans l'ordre où la page les affiche.
_TEXT_FIELDS = ("websiteDescription", "responsibilitiesHtml", "peopleWeAreLookingForStr")


def _text(job: dict[str, Any]) -> str:
    """Présentation, missions, profil recherché. Un champ vide vaut la chaîne « None »."""
    parts = (str(job.get(key) or "").strip() for key in _TEXT_FIELDS)
    return "\n".join(part for part in parts if part and part != "None")


def _stub(item: dict[str, Any], *, student: bool | None) -> Stub | None:
    data = item.get("data") or {}
    path = str(data.get("jobUrl") or "").strip().lower()
    title = str(item.get("displayName") or "").strip()
    if not path or not title or item.get("id") is None:
        return None
    offices = [str(o.get("name") or "").strip() for o in item.get("office") or []]
    places = [name for name in offices if name]
    return Stub(
        id=str(item["id"]),
        title=title,
        location=places[0] if places else "",
        url=f"https://{_HOST}/careers/{path}",
        student=student,
        raw={
            "description": _text(data.get("jobDescription") or {}),
            "other_locations": places[1:],
            "deadline": data.get("validToDate"),
        },
    )


def listing(http: PoliteHttp, target: BoardTarget) -> list[Stub]:
    match = _DATA_RE.search(http.get(_PAGE).text)
    props = (json.loads(match.group(1)).get("props") or {}).get("pageProps") if match else None
    if not isinstance(props, dict) or "regularJobs" not in props:
        raise ValueError("deshaw : la page ne porte plus ses données d'annonces")
    stubs: dict[str, Stub] = {}
    for key, student in (("internships", True), ("regularJobs", None)):
        for item in props.get(key) or []:
            stub = _stub(item, student=student)
            if stub is not None:
                stubs.setdefault(stub.id, stub)
    return list(stubs.values())


def detail(http: PoliteHttp, target: BoardTarget, stub: Stub) -> RawOpportunity:
    return offer(
        target,
        title=stub.title,
        location=stub.location,
        url=stub.url,
        description=stub.raw.get("description"),
        deadline=_deadline(stub.raw.get("deadline")),
        other_locations=stub.raw.get("other_locations"),
    )


def _deadline(value: Any) -> str | None:
    match = re.match(r"\d{4}-\d{2}-\d{2}", str(value or ""))
    return match.group(0) if match else None


def _ours(url: str) -> bool:
    host = (urlsplit(url).hostname or "").lower()
    return host == "deshaw.com" or host.endswith(".deshaw.com")


def posting_id(url: str) -> str | None:
    match = _JOB_RE.match(urlsplit(url).path.lower()) if _ours(url) else None
    return match.group(1) if match else None


def detect(url: str, html: str) -> dict[str, Any] | None:
    return {"slug": "deshaw.com", "params": {}} if _ours(url) else None
