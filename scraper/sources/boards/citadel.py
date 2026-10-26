"""Citadel et Citadel Securities — leurs sitemaps carrières, rien d'autre.

Règle de Ben du 21/10 (`tos_restricted`, docs/SOURCES.md § 15) : leurs conditions d'utilisation
interdisent le robot ; la lecture des pages publiques reste permise à Kairo, une fois par jour,
sans contourner aucune protection. `GET https://<site>/career-sitemap.xml` répond sans défi et
nomme toutes les annonces ouvertes (63 chez Citadel, 79 chez Citadel Securities le 20/10/2026).
Chaque page d'annonce sert un défi Cloudflare à un robot déclaré : elle n'est JAMAIS demandée.

Ce que l'adresse dit, et rien de plus :
- le titre, reconstruit dans la forme du site (« Software Engineer – Intern (Europe) ») — la
  ponctuation perdue ne se devine pas (« investment-trading » donne « Investment Trading »,
  le site écrit « Investment & Trading ») ;
- la région, qui tient lieu de lieu (« Europe », « United States ») : les villes ne sont que
  sur la page de l'annonce.
Pas de texte, pas de date (le `lastmod` du sitemap est la date de sa régénération). Le texte
et les villes viendront du navigateur de la personne qui ouvre l'annonce.
"""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import urlsplit
from xml.etree import ElementTree

from ..base import RawOpportunity
from .core import BoardTarget, Stub, offer
from .http import PoliteHttp

PROVIDER = "citadel"
# Le connecteur ne lit jamais l'annonce elle-même (défi) : ni la passe des offres mortes ni
# l'enrichissement d'une offre privée ne la demandent (`liveness`, `registry_jobs.enrich`).
READS_POSTINGS = False
# Le sitemap nomme toutes les annonces ouvertes : une annonce qui en sort est retirée.
COMPLETE_LISTING = True
_HOSTS = frozenset({"www.citadel.com", "www.citadelsecurities.com"})
_SITEMAP_NS = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
_DETAILS_RE = re.compile(r"^/careers/details/([a-z0-9-]+)/?$")
_DUPLICATE_RE = re.compile(r"-\d{1,2}$")  # « -2 », jamais une année
# Dernier mot de l'adresse → (ce que le titre écrit, le lieu que la région donne).
_REGIONS = {
    "europe": ("Europe", "Europe"),
    "emea": ("EMEA", "EMEA"),
    "us": ("US", "United States"),
    "americas": ("Americas", "Americas"),
    "canada": ("Canada", "Canada"),
    "uk": ("UK", "United Kingdom"),
    "asia": ("Asia", "Asia"),
    "apac": ("APAC", "APAC"),
    "australia": ("Australia", "Australia"),
}
_WORDS = {
    "us": "US", "phd": "PhD", "mba": "MBA", "bs": "BS", "ms": "MS", "fpga": "FPGA",
    "dmm": "DMM", "ai": "AI", "ml": "ML", "emea": "EMEA", "apac": "APAC", "uk": "UK",
}
# Ce qui précède « intern » / « graduate » et qualifie le niveau (« PhD Intern »).
_LEVEL_WORDS = frozenset({"phd", "mba", "post", "doctoral", "university"})


def _word(token: str) -> str:
    return _WORDS.get(token, token.capitalize())


def _words(tokens: list[str]) -> str:
    return " ".join(_word(token) for token in tokens)


def title_and_place(slug: str) -> tuple[str, str]:
    """« quantitative-research-analyst-intern-bs-ms-europe-2 » →
    (« Quantitative Research Analyst Intern – BS/MS (Europe) », « Europe »)."""
    tokens = _DUPLICATE_RE.sub("", slug).split("-")
    label, place = _REGIONS.get(tokens[-1], ("", "")) if len(tokens) > 1 else ("", "")
    if label:
        tokens = tokens[:-1]
    suffix = f" ({label})" if label else ""
    if tokens[-3:] == ["intern", "bs", "ms"] and len(tokens) > 3:
        return f"{_words(tokens[:-3])} Intern – BS/MS{suffix}", place
    if tokens[-1] in ("intern", "graduate") and len(tokens) > 1:
        cut = len(tokens) - 1
        while cut > 1 and tokens[cut - 1] in _LEVEL_WORDS:
            cut -= 1
        return f"{_words(tokens[:cut])} – {_words(tokens[cut:])}{suffix}", place
    return f"{_words(tokens)}{suffix}", place


def listing(http: PoliteHttp, target: BoardTarget) -> list[Stub]:
    host = str(target.params.get("host") or target.slug)
    root = ElementTree.fromstring(http.get(f"https://{host}/career-sitemap.xml").content)
    stubs: list[Stub] = []
    for loc in root.iter(f"{_SITEMAP_NS}loc"):
        url = (loc.text or "").strip()
        slug = posting_id(url)
        if not slug:
            continue
        title, place = title_and_place(slug)
        stubs.append(Stub(id=slug, title=title, location=place, url=url))
    return stubs


def detail(http: PoliteHttp, target: BoardTarget, stub: Stub) -> RawOpportunity:
    """Aucune requête : la page de l'annonce sert un défi anti-robot."""
    return offer(target, title=stub.title, location=stub.location, url=stub.url, description=None)


def posting_id(url: str) -> str | None:
    parts = urlsplit(url)
    if (parts.hostname or "").lower() not in _HOSTS:
        return None
    match = _DETAILS_RE.match(parts.path)
    return match.group(1) if match else None


def detect(url: str, html: str) -> dict[str, Any] | None:
    host = (urlsplit(url).hostname or "").lower()
    return {"slug": host, "params": {"host": host}} if host in _HOSTS else None
