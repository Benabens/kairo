"""Talentsoft (Cegid) — sites carrière `<client>.talent-soft.com` ou sur le domaine de
l'employeur (`www.emploi.cea.fr`, `jobs.groupe-psa.com`).

Pas d'API : la liste et la fiche sont des pages HTML, lues telles que le site les sert.

- liste `GET https://<host>/offre-de-emploi/liste-offres.aspx[?changefacet=1&facet_Contract=<n>
  [&page=N]]&LCID=<langue>`, dix offres par page ; le titre de la page annonce le total ;
- fiche `GET https://<host>/offre-de-emploi/emploi-<titre en clair>_<numéro>.aspx` : une suite
  de champs étiquetés (`<h3>libellé</h3>` puis un bloc `id="fld…"`).

Paramètres du registre : `host`, `lcid` (1036, le français, par défaut).

Le site range lui-même ses offres par CONTRAT (facette de la liste) : on ne lit que les
contrats étudiants (« Stage », « Alternance », « Apprentissage », « Contrat prof. », « VIE »),
jamais les CDI ni les thèses. La fiche ne donne pas de date de publication : elle reste
vide, jamais inventée. Aucun nom de personne n'est repris : un champ dont le libellé désigne
un contact est laissé de côté.

Le lieu d'une fiche : la ville (à défaut le site : chaque client nomme ses champs), puis la
zone géographique du site, que la fiche donne de la plus large à la plus précise (« Europe,
France, Ile-de-France, Yvelines (78) ») et qu'on retourne. La ville reste en tête, le pays
s'y lit.
"""

from __future__ import annotations

import html
import math
import re
from typing import Any
from urllib.parse import parse_qs, urlsplit

from ..base import RawOpportunity
from .core import BoardTarget, Stub, offer, plain_text
from .http import PoliteHttp

PROVIDER = "talentsoft"
_LIST = "/offre-de-emploi/liste-offres.aspx"
_PAGE = 10
_MAX_PAGES = 150
_FACET_RE = re.compile(r'facet_Contract=(\d+)"[^>]*>\s*([^<(]+?)\s*\((\d+)\)\s*</a>')
# Contrats qu'un étudiant peut prendre. Une thèse ou un post-doctorat n'en sont pas.
_STUDENT_CONTRACT_RE = re.compile(
    r"(?i)\bstages?\b|stagiaire|alternan|apprenti|contrat pro|\bv\.?i\.?e\b|professionnalisation"
)
_TOTAL_RE = re.compile(r"\((\d+)\s+offres?,\s*page\s+\d+\)")
_CARD_RE = re.compile(r'<div class="ts-offer-card Layer".*?</ul>', re.S)
_CARD_LINK_RE = re.compile(
    r'class="ts-offer-card__title-link[^"]*"\s+href="([^"]+_(\d+)\.aspx)"[^>]*>(.*?)</a>', re.S
)
_ITEM_RE = re.compile(r"<li[^>]*>(.*?)</li>", re.S)
# Une fiche : `<h3>libellé</h3>` puis le champ, jusqu'au titre suivant.
_FIELD_RE = re.compile(r"<h3>\s*(.*?)\s*</h3>(.*?)(?=<h[23][ >]|\Z)", re.S)
_FIELD_ID_RE = re.compile(r'id="(fld\w+)"')
_CONTACT_RE = re.compile(r"(?i)contact|recruteu|interlocuteur|manager|tuteur|e-?mail|téléphone")
_OFFER_PATH_RE = re.compile(r"/[\w-]+_(\d+)\.aspx$")
_CITY = "fldlocation_joblocation"
_AREA = "fldlocation_location_geographicalareacollection"
# Champ libre du bloc « lieu » qui tient lieu de ville quand le site n'a pas de champ « Ville ».
_PLACE_LABEL_RE = re.compile(r"(?i)^(?:ville|site|lieu)\b")
_SPACE_RE = re.compile(r"\s+")


def _clean(value: str) -> str:
    return _SPACE_RE.sub(" ", html.unescape(re.sub(r"<[^>]+>", " ", value))).strip()


def _get(http: PoliteHttp, target: BoardTarget, path: str, **params: Any) -> str:
    query = {**params, "LCID": target.params.get("lcid", 1036)}
    response = http.get(f"https://{target.params['host']}{path}", params=query)
    response.raise_for_status()
    return response.text


def student_contracts(page: str) -> list[tuple[str, str]]:
    """Les contrats étudiants de la facette « Contrat » d'une page de liste : (numéro, libellé)."""
    found: dict[str, str] = {}
    for number, label, _count in _FACET_RE.findall(page):
        if _STUDENT_CONTRACT_RE.search(label):
            found.setdefault(number, _clean(label))
    return list(found.items())


def _cards(page: str, contract: str) -> list[Stub]:
    stubs = []
    for card in _CARD_RE.findall(page):
        link = _CARD_LINK_RE.search(card)
        if not link:
            continue
        # Les lignes de la carte : référence, contrat, département, ville.
        items = [_clean(item) for item in _ITEM_RE.findall(card)]
        places = [item for item in items[2:] if item][::-1]
        stubs.append(
            Stub(
                id=link.group(2),
                title=_clean(link.group(3)),
                location=", ".join(places),
                url=html.unescape(link.group(1)),
                student=True,
                raw={"employment_type": contract},
            )
        )
    return stubs


def listing(http: PoliteHttp, target: BoardTarget) -> list[Stub]:
    host = target.params["host"]
    contracts = student_contracts(_get(http, target, _LIST))
    if not contracts:
        raise ValueError("talentsoft : la liste ne montre plus de contrat étudiant")
    stubs: dict[str, Stub] = {}
    for number, label in contracts:
        for page in range(1, _MAX_PAGES + 1):
            params = {"changefacet": 1, "facet_Contract": number}
            if page > 1:
                params["page"] = page
            text = _get(http, target, _LIST, **params)
            total = _TOTAL_RE.search(text)
            found = _cards(text, label)
            new = 0
            for stub in found:
                if stub.id not in stubs:
                    stub.url = f"https://{host}{stub.url}"
                    stubs[stub.id] = stub
                    new += 1
            pages = math.ceil(int(total.group(1)) / _PAGE) if total else page + 1
            if not new or page >= pages:
                break
    return list(stubs.values())


def _fields(page: str) -> dict[str, tuple[str, str]]:
    """Les champs d'une fiche, dans l'ordre de la page : identifiant → (libellé, texte)."""
    fields: dict[str, tuple[str, str]] = {}
    for label, block in _FIELD_RE.findall(page):
        field = _FIELD_ID_RE.search(block)
        text = plain_text(block)
        if field and text and not _CONTACT_RE.search(label):
            fields.setdefault(field.group(1), (_clean(label), text))
    return fields


def _first_line(text: str) -> str:
    return text.strip().splitlines()[0].strip() if text.strip() else ""


def _place(fields: dict[str, tuple[str, str]]) -> str:
    """Le lieu d'une fiche : ville ou site, puis la zone du site retournée (précise → large)."""
    city = fields.get(_CITY, ("", ""))[1]
    if not city:
        city = next(
            (
                text
                for name, (label, text) in fields.items()
                if name.startswith("fldlocation_") and _PLACE_LABEL_RE.match(label)
            ),
            "",
        )
    area = _first_line(fields.get(_AREA, ("", ""))[1])
    zones = [zone.strip() for zone in area.split(",")]
    return ", ".join(part for part in (_first_line(city), *reversed(zones)) if part)


def detail(http: PoliteHttp, target: BoardTarget, stub: Stub) -> RawOpportunity:
    parts = urlsplit(stub.url)
    fields = _fields(_get(http, target, parts.path))
    if not fields:
        raise ValueError("talentsoft : la fiche de l'offre ne porte plus ses champs")

    def value(name: str) -> str:
        return fields.get(name, ("", ""))[1]

    lines = [
        f"{label} : {text}"
        for name, (label, text) in fields.items()
        if name != "fldjobdescription_jobtitle"
    ]
    return offer(
        target,
        title=value("fldjobdescription_jobtitle") or stub.title,
        location=_place(fields) or stub.location,
        url=stub.url,
        description="\n".join(lines),
        employment_type=value("fldjobdescription_contract")
        or str(stub.raw.get("employment_type") or ""),
    )


def posting_id(url: str) -> str | None:
    parts = urlsplit(url)
    match = _OFFER_PATH_RE.search(parts.path)
    if match:
        return match.group(1)
    if parts.path.lower().endswith("/detailoffre.aspx"):
        return (parse_qs(parts.query).get("idOffre") or [None])[0]
    return None


def detect(url: str, html_page: str) -> dict[str, Any] | None:
    """Un site Talentsoft se reconnaît à son domaine, ou aux cartes d'offres de sa liste."""
    host = (urlsplit(url).hostname or "").lower()
    if not host:
        return None
    if host.endswith(".talent-soft.com") or "ts-offer-card" in html_page:
        return {"slug": host, "params": {"host": host}}
    return None
