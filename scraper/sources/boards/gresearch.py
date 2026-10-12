"""G-Research — www.gresearch.com (WordPress), lu tel que le site le sert.

- liste `GET https://www.gresearch.com/vacancies/` : toutes les annonces ouvertes, titre et
  lieu (67 le 12/10/2026). La page annonce une suite (`/vacancies/page/2/`) qui rend la même
  liste : on la lit tant qu'elle apporte une annonce nouvelle, donc une fois ;
- annonce `GET https://www.gresearch.com/vacancies/<nom>/` : le bloc `JobPosting` de la page
  (que le site sert parfois en JSON invalide : il est alors lu à même le texte).

Le robots.txt du site interdit toute adresse à paramètres (`/*?`) : aucune n'est demandée.
Une annonce n'a pas de numéro dans son adresse : son nom de page l'identifie. La date du bloc
`JobPosting` est celle de la nuit précédente pour toutes les annonces (le site recrée ses
pages) : ce n'est pas une date de publication, elle n'est pas reprise.
"""

from __future__ import annotations

import html
import json
import re
from typing import Any
from urllib.parse import urlsplit

from ..base import RawOpportunity
from .core import BoardTarget, Stub, offer
from .http import PoliteHttp

PROVIDER = "gresearch"
_HOST = "www.gresearch.com"
_LIST = f"https://{_HOST}/vacancies/"
_MAX_PAGES = 20
_ROW_RE = re.compile(
    r'<a href="(https://www\.gresearch\.com/vacancies/([a-z0-9-]+)/)"\s+class="c-vacancy-result">'
    r'\s*<span class="c-vacancy-result__title">(.*?)</span>'
    r'(?:\s*<span class="c-vacancy-result__location">(.*?)</span>)?',
    re.S,
)
_LD_RE = re.compile(r'<script type="application/ld\+json"[^>]*>(.*?)</script>', re.S)
_RAW_TITLE_RE = re.compile(r'"title":\s*"(.*?)",\s*"description":', re.S)
_RAW_TEXT_RE = re.compile(r'"description":\s*"(.*)",\s*"identifier":', re.S)
_JOB_RE = re.compile(r"^/vacancies/([a-z0-9-]+)/?$")
_SPACE_RE = re.compile(r"\s+")


def _clean(value: str | None) -> str:
    return _SPACE_RE.sub(" ", html.unescape(value or "")).strip()


def listing(http: PoliteHttp, target: BoardTarget) -> list[Stub]:
    stubs: dict[str, Stub] = {}
    for page in range(1, _MAX_PAGES + 1):
        url = _LIST if page == 1 else f"{_LIST}page/{page}/"
        before = len(stubs)
        response = http.get(url)
        response.raise_for_status()
        for link, slug, title, place in _ROW_RE.findall(response.text):
            if _clean(title):
                stubs.setdefault(
                    slug, Stub(id=slug, title=_clean(title), location=_clean(place), url=link)
                )
        if len(stubs) == before:
            break
    if not stubs:
        raise ValueError("gresearch : la page ne liste plus aucune annonce")
    return list(stubs.values())


def _posting(page: str) -> dict[str, Any] | None:
    for block in _LD_RE.findall(page):
        if '"JobPosting"' not in block:
            continue
        try:
            data = json.loads(block)
        except ValueError:
            # Le site écrit ce bloc à la main : une description qui porte des guillemets
            # (`<li style="color:black">`) n'est plus du JSON valide — 3 annonces sur 45 le
            # 13/10/2026. Titre et texte sont alors lus à même le bloc, entre leurs voisins.
            title, text = _RAW_TITLE_RE.search(block), _RAW_TEXT_RE.search(block)
            if title and text:
                return {"title": title.group(1), "description": text.group(1)}
            continue
        if isinstance(data, dict) and data.get("@type") == "JobPosting":
            return data
    return None


def detail(http: PoliteHttp, target: BoardTarget, stub: Stub) -> RawOpportunity:
    response = http.get(stub.url)
    response.raise_for_status()
    posting = _posting(response.text)
    if posting is None:
        raise ValueError("gresearch : la page de l'annonce ne porte plus son bloc JobPosting")
    address = (posting.get("jobLocation") or {}).get("address") or {}
    return offer(
        target,
        title=_clean(str(posting.get("title") or "")) or stub.title,
        location=stub.location or _clean(str(address.get("addressLocality") or "")),
        url=stub.url,
        description=posting.get("description"),
    )


def _ours(url: str) -> bool:
    host = (urlsplit(url).hostname or "").lower()
    return host == "gresearch.com" or host.endswith(".gresearch.com")


def posting_id(url: str) -> str | None:
    match = _JOB_RE.match(urlsplit(url).path.lower()) if _ours(url) else None
    return match.group(1) if match and match.group(1) != "page" else None


def detect(url: str, html_page: str) -> dict[str, Any] | None:
    return {"slug": "gresearch.com", "params": {}} if _ours(url) else None
