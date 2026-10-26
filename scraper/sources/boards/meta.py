"""Meta — www.metacareers.com, par son sitemap des offres puis le bloc JSON-LD de chaque page.

Règle de Ben du 21/10 (`tos_restricted`, docs/SOURCES.md § 15) : les conditions de Meta
interdisent la collecte automatisée ; Kairo lit ses pages publiques une fois par jour, sans
connexion, sur les seuls chemins que son robots.txt permet (`/profile/job_details/`, et
`/jobsearch/sitemap.xml` qu'il déclare). Aucun défi n'y est servi (21/10).

`GET /jobsearch/sitemap.xml` rend toutes les annonces (1 238 le 20/10), mais par leur seul
numéro : la recherche du site est rendue par JavaScript et son API est interdite aux robots
(`/ajax/`). Chaque annonce se lit donc pour savoir ce qu'elle est ; le registre porte
`needs_memory` (une annonce écartée n'est plus relue, migration 171), `students_only` (seules
les annonces étudiantes entrent) et `max_reads` (le premier passage se répartit sur quelques
jours). La page porte un bloc `JobPosting` : titre, texte (présentation, missions, profil),
lieux, type de contrat (`INTERN`), date de publication.
"""

from __future__ import annotations

import json
import re
from typing import Any
from urllib.parse import urlsplit
from xml.etree import ElementTree

from ..base import RawOpportunity
from .core import BoardTarget, Stub, iso_date, offer
from .http import PoliteHttp

PROVIDER = "meta"
# Le sitemap nomme toutes les annonces ouvertes : une annonce qui en sort est retirée.
COMPLETE_LISTING = True
_HOST = "www.metacareers.com"
_SITEMAP = f"https://{_HOST}/jobsearch/sitemap.xml"
_SITEMAP_NS = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
_JOB_RE = re.compile(r"^/profile/job_details/(\d+)/?$")
_LD_RE = re.compile(r'<script[^>]*type="application/ld\+json"[^>]*>(.*?)</script>', re.S)
# Champs de texte d'une annonce, dans l'ordre où la page les montre.
_TEXT_FIELDS = ("description", "responsibilities", "qualifications")


def listing(http: PoliteHttp, target: BoardTarget) -> list[Stub]:
    root = ElementTree.fromstring(http.get(_SITEMAP).content)
    stubs: list[Stub] = []
    for loc in root.iter(f"{_SITEMAP_NS}loc"):
        url = (loc.text or "").strip()
        posting = posting_id(url)
        if posting:
            stubs.append(Stub(id=posting, title="", location="", url=url))
    return stubs


def _posting(html: str) -> dict[str, Any]:
    for block in _LD_RE.findall(html):
        try:
            data = json.loads(block)
        except json.JSONDecodeError:
            continue
        if isinstance(data, dict) and data.get("@type") == "JobPosting":
            return data
    raise ValueError("meta : la page ne porte plus de bloc JobPosting")


def detail(http: PoliteHttp, target: BoardTarget, stub: Stub) -> RawOpportunity:
    data = _posting(http.get(stub.url).text)
    places = [
        str(place.get("name") or "").strip()
        for place in data.get("jobLocation") or []
        if isinstance(place, dict)
    ]
    places = [place for place in places if place]
    text = "\n".join(str(data.get(key) or "").strip() for key in _TEXT_FIELDS if data.get(key))
    return offer(
        target,
        title=str(data.get("title") or "").strip(),
        location=places[0] if places else "",
        url=stub.url,
        description=text,
        posted_at=iso_date(data.get("datePosted")),
        employment_type=str(data.get("employmentType") or ""),
        other_locations=places[1:],
    )


def posting_id(url: str) -> str | None:
    parts = urlsplit(url)
    if (parts.hostname or "").lower() not in (_HOST, "metacareers.com"):
        return None
    match = _JOB_RE.match(parts.path)
    return match.group(1) if match else None


def detect(url: str, html: str) -> dict[str, Any] | None:
    host = (urlsplit(url).hostname or "").lower()
    return {"slug": _HOST, "params": {}} if host in (_HOST, "metacareers.com") else None
