"""Société Générale — careers.societegenerale.com (Drupal, au-dessus de Taleo).

La recherche du site passe par un service qui exige un jeton de session : on ne s'en sert pas.
Deux lectures publiques suffisent :

- liste `GET https://careers.societegenerale.com/sitemap.xml` : l'adresse de chaque offre
  (1 025 le 12/10/2026), `…/<nom>-<référence>-<langue>`, sans titre ni contrat ;
- annonce : la page de l'offre, dont le bloc `JobPosting` donne titre, contrat, lieu, dates
  (publication et clôture) et texte.

Le sitemap ne dit pas quel contrat porte une offre. Lire les mille pages chaque jour pour le
savoir serait hors de proportion (≈ 700 Ko chacune) : le NOM de la page tient lieu de titre
pour le tri. Limite connue, mesurée le 12/10/2026 : 193 offres sur les 257 que le site
compte en stage, alternance, graduate programme ou V.I.E. ont un nom qui le dit ; les autres
(un stage intitulé comme un poste) ne sont pas vues.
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

PROVIDER = "socgen"
_HOST = "careers.societegenerale.com"
_SITEMAP = f"https://{_HOST}/sitemap.xml"
_LOC_RE = re.compile(r"<loc>\s*([^<\s]+)\s*</loc>")
# …/<nom de page>-<référence : 8 caractères>-<langue>
_OFFER_RE = re.compile(r"/([a-z0-9-]+)-([0-9A-Z]{8})-(en|fr)/?$")
# « stage » : le contrat, dans le nom d'une page en français ; « vie » en tête : un V.I.E.
_STAGE_NAME_RE = re.compile(r"(?:^|-)stage(?:-|$)")
_VIE_NAME_RE = re.compile(r"^v-?i-?e-")
_LD_RE = re.compile(r'<script type="application/ld\+json"[^>]*>(.*?)</script>', re.S)
_H1_RE = re.compile(r"<h1[^>]*>(.*?)</h1>", re.S)
_TAG_RE = re.compile(r"<[^>]+>")
_SPACE_RE = re.compile(r"\s+")
# Contrats du site (français et anglais) -> mot que le classement commun reconnaît.
_CONTRACTS = {
    "stage": "internship",
    "trainee": "internship",
    "internship": "internship",
    "alternance": "apprenticeship",
    "apprenticeship": "apprenticeship",
}


def _clean(value: Any) -> str:
    return _SPACE_RE.sub(" ", html.unescape(_TAG_RE.sub(" ", str(value or "")))).strip()


def _says_student(name: str, language: str) -> bool:
    """Le nom d'une page dit-il un contrat étudiant ? « stage » n'est le contrat qu'en
    français (« early-stage » en anglais n'en est pas un) ; « vie » en tête, dans les deux."""
    return bool(_VIE_NAME_RE.search(name) or (language == "fr" and _STAGE_NAME_RE.search(name)))


def listing(http: PoliteHttp, target: BoardTarget) -> list[Stub]:
    response = http.get(_SITEMAP)
    response.raise_for_status()
    stubs: dict[str, Stub] = {}
    for url in _LOC_RE.findall(response.text):
        match = _OFFER_RE.search(urlsplit(url).path) if _ours(url) else None
        if not match:
            continue
        name, reference, language = match.groups()
        student = _says_student(name, language)
        known = stubs.get(reference)
        if known is not None:
            # Une offre publiée en deux langues est UNE annonce : sa page anglaise est
            # gardée, et ce que l'un des deux noms dit de son contrat n'est pas perdu.
            student = student or bool(known.student)
            if language != "en":
                known.student = True if student else None
                continue
        stubs[reference] = Stub(
            id=reference,
            title=name.replace("-", " "),
            location="",
            url=url,
            student=True if student else None,
        )
    if not stubs:
        raise ValueError("socgen : le sitemap ne liste plus aucune offre")
    return list(stubs.values())


def _posting(page: str) -> dict[str, Any] | None:
    for block in _LD_RE.findall(page):
        try:
            data = json.loads(block)
        except ValueError:
            continue
        if isinstance(data, dict) and data.get("@type") == "JobPosting":
            return data
    return None


def _date(value: Any) -> str | None:
    """« 2026/07/24 » -> 2026-07-24 ; None si la date est absente ou illisible."""
    match = re.match(r"(\d{4})[/-](\d{2})[/-](\d{2})", str(value or "").strip())
    return "-".join(match.groups()) if match else None


def detail(http: PoliteHttp, target: BoardTarget, stub: Stub) -> RawOpportunity:
    response = http.get(stub.url)
    response.raise_for_status()
    page = response.text
    posting = _posting(page)
    if posting is None:
        raise ValueError("socgen : la page de l'offre ne porte plus son bloc JobPosting")
    heading = _H1_RE.search(page)
    address = (posting.get("jobLocation") or {}).get("address") or {}
    place = ", ".join(
        part
        for part in (_clean(address.get("addressLocality")), _clean(address.get("addressCountry")))
        if part
    )
    return offer(
        target,
        # Le titre du bloc JobPosting porte aussi le métier et le lieu : celui de la page est net.
        title=(_clean(heading.group(1)) if heading else "") or _clean(posting.get("title")),
        location=place,
        url=stub.url,
        description=posting.get("description"),
        posted_at=_date(posting.get("datePosted")),
        deadline=_date(posting.get("validThrough")),
        employment_type=_CONTRACTS.get(_clean(posting.get("employmentType")).lower(), ""),
    )


def _ours(url: str) -> bool:
    return (urlsplit(url).hostname or "").lower() == _HOST


def posting_id(url: str) -> str | None:
    match = _OFFER_RE.search(urlsplit(url).path) if _ours(url) else None
    return match.group(2) if match else None


def detect(url: str, html_page: str) -> dict[str, Any] | None:
    return {"slug": _HOST, "params": {}} if _ours(url) else None
