"""Google Careers — www.google.com/about/careers, par les données que la page de résultats embarque.

`GET https://www.google.com/about/careers/applications/jobs/results?target_level=INTERN_AND_APPRENTICE
&sort_by=date` : la page porte, dans un bloc `AF_initDataCallback`, vingt annonces complètes
(titre, lieux, texte, date). Aucune requête de détail.

Le robots.txt de Google interdit les pages suivantes des résultats (`…/jobs/results?*&page=`) :
on ne lit QUE la première, triée par date. Le scan quotidien voit donc chaque stage au moment
où il est publié, mais pas ceux publiés avant la mise en service et déjà sortis de la première
page (76 stages ouverts le 12/10/2026, 20 lus). Couverture partielle, dite par l'audit.

`target_level=INTERN_AND_APPRENTICE` est le niveau que le site range lui-même chez les
étudiants. Paramètre optionnel du registre : `levels`, pour en lire d'autres (une requête
chacun ; `EARLY`, « début de carrière », compte surtout des postes confirmés).
"""

from __future__ import annotations

import html
import json
import re
from typing import Any
from urllib.parse import urlsplit

from ..base import RawOpportunity
from .core import BoardTarget, Stub, epoch_date, offer
from .http import PoliteHttp

PROVIDER = "google"
_BASE = "https://www.google.com/about/careers/applications/"
_RESULTS = f"{_BASE}jobs/results"
_STUDENT_LEVELS = ("INTERN_AND_APPRENTICE",)
_DATA_RE = re.compile(
    r"AF_initDataCallback\(\{key: 'ds:1', hash: '\d+', data:(.*?), sideChannel: \{\}\}\);</script>",
    re.S,
)
_LINK_RE = re.compile(r'href="(jobs/results/(\d+)[^"?#]*)')
_JOB_RE = re.compile(r"/jobs/results/(\d{6,})(?:[-/]|$)")
# Position des champs d'une annonce dans le tableau que la page embarque.
_ID, _TITLE, _TASKS, _QUALIFICATIONS, _PLACES, _ABOUT, _CREATED = 0, 1, 3, 4, 9, 10, 12


def _field(job: list[Any], index: int) -> Any:
    return job[index] if len(job) > index else None


def _html(job: list[Any], index: int) -> str:
    """Un bloc de texte : `[null, "<p>…</p>"]`."""
    value = _field(job, index)
    return str(value[1] or "") if isinstance(value, list) and len(value) > 1 else ""


def _stub(job: list[Any], paths: dict[str, str], *, student: bool | None) -> Stub | None:
    posting = str(_field(job, _ID) or "")
    title = str(_field(job, _TITLE) or "").strip()
    if not posting.isdigit() or not title:
        return None
    places = [str(p[0]).strip() for p in _field(job, _PLACES) or [] if p and p[0]]
    created = _field(job, _CREATED)
    return Stub(
        id=posting,
        title=title,
        location=places[0] if places else "",
        url=_BASE + paths.get(posting, f"jobs/results/{posting}"),
        posted_at=epoch_date(created[0]) if isinstance(created, list) and created else None,
        student=student,
        raw={
            "description": "\n".join(
                part for part in (_html(job, i) for i in (_ABOUT, _TASKS, _QUALIFICATIONS)) if part
            ),
            "other_locations": places[1:],
        },
    )


def listing(http: PoliteHttp, target: BoardTarget) -> list[Stub]:
    stubs: dict[str, Stub] = {}
    for level in target.params.get("levels") or _STUDENT_LEVELS:
        page = http.get(_RESULTS, params={"target_level": level, "sort_by": "date"}).text
        match = _DATA_RE.search(page)
        data = json.loads(match.group(1)) if match else None
        if not isinstance(data, list) or not data or not isinstance(data[0], list):
            raise ValueError("google : la page ne porte plus ses données d'annonces")
        # L'adresse de chaque annonce (numéro et titre en clair), telle que la page la lie.
        paths = {number: html.unescape(path) for path, number in _LINK_RE.findall(page)}
        for job in data[0]:
            stub = _stub(job, paths, student=True if level in _STUDENT_LEVELS else None)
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
        posted_at=stub.posted_at,
        other_locations=stub.raw.get("other_locations"),
    )


def _ours(url: str) -> bool:
    parts = urlsplit(url)
    host = (parts.hostname or "").lower()
    return host == "careers.google.com" or (
        host in ("google.com", "www.google.com") and parts.path.startswith("/about/careers")
    )


def posting_id(url: str) -> str | None:
    match = _JOB_RE.search(urlsplit(url).path) if _ours(url) else None
    return match.group(1) if match else None


def detect(url: str, html_page: str) -> dict[str, Any] | None:
    return {"slug": "google.com/careers", "params": {}} if _ours(url) else None
