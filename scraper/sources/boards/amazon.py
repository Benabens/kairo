"""Amazon — amazon.jobs, par la recherche JSON que sa page appelle.

`GET https://www.amazon.jobs/en/search.json?business_category[]=<catégorie>&result_limit=100
&offset=N&sort=recent`. Chaque annonce arrive avec son texte (description, qualifications) :
pas de requête de détail.

Amazon publie des dizaines de milliers de postes. On ne lit que ce qu'il range lui-même chez
les étudiants : les catégories `studentprograms` et `university` (579 et 13 annonces le
12/10/2026). Paramètre optionnel du registre : `categories`, pour en lire d'autres.
"""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any
from urllib.parse import urlsplit

from ..base import RawOpportunity
from .core import BoardTarget, Stub, offer
from .http import PoliteHttp

PROVIDER = "amazon"
_HOST = "www.amazon.jobs"
_SEARCH = f"https://{_HOST}/en/search.json"
_STUDENT_CATEGORIES = ("studentprograms", "university")
_PAGE = 100
_MAX_PAGES = 100  # la recherche ne rend pas au-delà de 10 000 résultats
_JOB_RE = re.compile(r"/jobs/(\d+)")
_SPACE_RE = re.compile(r"\s+")


def _posted(value: Any) -> str | None:
    """« October  9, 2026 » -> 2026-10-09 ; None si la date est absente ou illisible."""
    try:
        text = _SPACE_RE.sub(" ", str(value or "")).strip()
        return datetime.strptime(text, "%B %d, %Y").date().isoformat()
    except ValueError:
        return None


def _stub(job: dict[str, Any]) -> Stub | None:
    path = str(job.get("job_path") or "")
    match = _JOB_RE.search(path)
    title = str(job.get("title") or "").strip()
    if not match or not title:
        return None
    return Stub(
        id=match.group(1),
        title=title,
        location=str(job.get("normalized_location") or job.get("location") or "").strip(),
        url=f"https://{_HOST}{path}",
        posted_at=_posted(job.get("posted_date")),
        student=True,
        raw={
            "description": "\n".join(
                str(job[key])
                for key in ("description", "basic_qualifications", "preferred_qualifications")
                if job.get(key)
            )
        },
    )


def listing(http: PoliteHttp, target: BoardTarget) -> list[Stub]:
    stubs: dict[str, Stub] = {}
    for category in target.params.get("categories") or _STUDENT_CATEGORIES:
        for page in range(_MAX_PAGES):
            data = http.json(
                _SEARCH,
                params={
                    "business_category[]": category,
                    "result_limit": _PAGE,
                    "offset": page * _PAGE,
                    "sort": "recent",
                },
            )
            jobs = data.get("jobs") or []
            for job in jobs:
                stub = _stub(job)
                if stub is not None:
                    stubs.setdefault(stub.id, stub)
            if not jobs or (page + 1) * _PAGE >= int(data.get("hits") or 0):
                break
    return list(stubs.values())


def detail(http: PoliteHttp, target: BoardTarget, stub: Stub) -> RawOpportunity:
    return offer(
        target,
        title=stub.title,
        location=stub.location,
        url=stub.url,
        description=stub.raw.get("description"),
        posted_at=stub.posted_at,
    )


def _ours(url: str) -> bool:
    host = (urlsplit(url).hostname or "").lower()
    return host == "amazon.jobs" or host.endswith(".amazon.jobs")


def posting_id(url: str) -> str | None:
    match = _JOB_RE.search(urlsplit(url).path) if _ours(url) else None
    return match.group(1) if match else None


def detect(url: str, html: str) -> dict[str, Any] | None:
    return {"slug": "amazon.jobs", "params": {}} if _ours(url) else None
