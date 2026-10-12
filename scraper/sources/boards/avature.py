"""Avature — sites carrière servis par Avature (`careers.twosigma.com` chez Two Sigma).

Pas d'API : la liste et l'annonce sont des pages HTML, lues telles que le site les sert.

- liste `GET https://<host><listing_path>/?jobRecordsPerPage=10&jobOffset=N`, dix annonces par
  page, jusqu'à la page vide ;
- annonce `GET https://<host>/careers/JobDetail/<titre>/<id>`.

Paramètres du registre : `host`, `listing_path` (la page de liste du site : `/careers/OpenRoles`
chez Two Sigma, `/careers/SearchJobs` par défaut chez Avature).

La liste donne pour chaque annonce son niveau (« Internship », « Early Careers »,
« Experienced » chez Two Sigma) : c'est lui qui dit si elle est étudiante. Le site ne donne
pas de date de publication : elle reste vide, jamais inventée.
"""

from __future__ import annotations

import html
import re
from typing import Any
from urllib.parse import urlsplit

from ..base import RawOpportunity
from .core import BoardTarget, Stub, offer
from .http import PoliteHttp

PROVIDER = "avature"
_PAGE = 10
_MAX_PAGES = 80
_ARTICLE_RE = re.compile(r'<article class="article article--result".*?</article>', re.S)
_LINK_RE = re.compile(r'<a class="link" href="([^"]+/JobDetail/[^"]+/(\d+))[^"]*">(.*?)</a>', re.S)
_SPAN_RE = re.compile(r'<span class="paragraph_inner-span">(.*?)</span>', re.S)
_DETAIL_RE = re.compile(r'<article class="article article--details.*?</article>', re.S)
_VALUE_RE = re.compile(
    r'<div class="article__content__view__field__value">(.*)</div>\s*</div>\s*</div>\s*</div>', re.S
)
_JOB_RE = re.compile(r"/JobDetail/[^/]+/(\d+)")
_SPACE_RE = re.compile(r"\s+")
_STUDENT_LEVEL_RE = re.compile(
    r"(?i)\binterns?(?:hips?)?\b|\bearly careers?\b|\bcampus\b|\bgraduates?\b|\bstudents?\b|"
    r"\bapprentice(?:s|ship)?\b"
)


def _text(fragment: str) -> str:
    return _SPACE_RE.sub(" ", html.unescape(re.sub(r"<[^>]+>", " ", fragment))).strip()


def _stubs(page: str) -> list[Stub]:
    found: list[Stub] = []
    for article in _ARTICLE_RE.findall(page):
        link = _LINK_RE.search(article)
        if not link:
            continue
        spans = [_text(span) for span in _SPAN_RE.findall(article)]
        level = spans[-1] if len(spans) > 1 else ""
        found.append(
            Stub(
                id=link.group(2),
                title=_text(link.group(3)),
                location=spans[0] if spans else "",
                url=html.unescape(link.group(1)),
                # Le niveau dit par le site tranche ; sans niveau, le titre décidera.
                student=bool(_STUDENT_LEVEL_RE.search(level)) if level else None,
                raw={"employment_type": level},
            )
        )
    return found


def listing(http: PoliteHttp, target: BoardTarget) -> list[Stub]:
    params = target.params
    base = f"https://{params['host']}{params.get('listing_path') or '/careers/SearchJobs'}/"
    stubs: dict[str, Stub] = {}
    for page in range(_MAX_PAGES):
        response = http.get(base, params={"jobRecordsPerPage": _PAGE, "jobOffset": page * _PAGE})
        response.raise_for_status()
        batch = _stubs(response.text)
        new = [stub for stub in batch if stub.id not in stubs]
        for stub in new:
            stubs[stub.id] = stub
        if not new:  # page vide, ou le site reboucle sur sa première page
            break
    return list(stubs.values())


def detail(http: PoliteHttp, target: BoardTarget, stub: Stub) -> RawOpportunity:
    response = http.get(stub.url)
    response.raise_for_status()
    # L'annonce est faite de blocs ; le texte est celui qui n'a pas de libellé de champ
    # (les autres portent « Location », « Business », « Experience Level »).
    blocks = [
        block for block in _DETAIL_RE.findall(response.text)
        if "article__content__view__field__label" not in block
    ]
    body = max(blocks, key=len, default="")
    value = _VALUE_RE.search(body)
    return offer(
        target,
        title=stub.title,
        location=stub.location,
        url=stub.url,
        description=value.group(1) if value else body,
        employment_type=str(stub.raw.get("employment_type") or ""),
    )


def posting_id(url: str) -> str | None:
    match = _JOB_RE.search(urlsplit(url).path)
    return match.group(1) if match else None


def detect(url: str, html_page: str) -> dict[str, Any] | None:
    """Un site Avature se reconnaît à sa balise `avature.portal.id` et à ses liens
    `/JobDetail/`. La page donnée doit être sa page de liste."""
    parts = urlsplit(url)
    host = (parts.hostname or "").lower()
    if not host or "avature.portal.id" not in html_page or "/JobDetail/" not in html_page:
        return None
    return {"slug": host, "params": {"host": host, "listing_path": parts.path.rstrip("/")}}
