"""Programmes de recherche : le registre `scraper/research_programs.yaml`, ses lignes au
catalogue, et la lecture de leurs pages officielles (docs/recherche/RAPPORT.md).

Une ligne du registre = un programme de recherche d'été (CONTEXT.md), sur la page de son
établissement. Deux temps, deux portées :

- au scan (`run.py`, source `custom:research`) : une ligne de catalogue par programme allumé,
  SANS réseau — titre, établissement, lieu, lien, et un résumé écrit par Kairo. Le texte de la
  page n'y entre jamais : la plupart des sites interdisent d'en republier le contenu
  (docs/recherche/CONDITIONS.md) ;
- ensuite (`research_programs.py sync`) : chaque page (et ses sous-pages) demandée une fois par
  jour par le client poli (`PoliteHttp` : KairoBot, robots.txt, une requête par seconde et par
  hôte, aucun défi contourné — un refus ou un défi met la ligne en « non couvert »), son texte
  gardé dans `research_page` (migration 180), table que seuls les workers lisent.

Ce module ne lit rien de la page au-delà de son texte : date limite, financement et conditions
sont lus par le modèle et vérifiés par le code (`research_read.py`), jamais devinés ici.
"""

from __future__ import annotations

import json
import re
import sys
from dataclasses import dataclass, field
from html import unescape
from html.parser import HTMLParser
from pathlib import Path

import yaml

from scoring import eligibility as el
from scoring.feasibility import country_label

from .base import RawOpportunity, Source
from .boards.http import Blocked

REGISTRY_PATH = Path(__file__).resolve().parent.parent / "research_programs.yaml"
SOURCE = "custom:research"
KIND = el.RESEARCH_KIND
# Au-delà, une page n'est plus une page de programme : on garde le début.
MAX_TEXT = 40_000
DOMAINS = frozenset(
    {
        "ai", "ml", "cs", "systems", "theory", "math", "physics", "astro", "engineering",
        "robotics", "bio", "neuro", "chemistry", "materials", "climate", "hpc", "security",
    }
)  # fmt: skip


@dataclass(frozen=True, slots=True)
class Programme:
    """Une ligne du registre."""

    id: str
    name: str
    institution: str
    city: str
    url: str
    domains: tuple[str, ...]
    enabled: bool = True
    # Les conditions d'utilisation du site interdisent la reprise : lu pour le propriétaire seul.
    tos_restricted: bool = False
    groups: dict[str, list[str]] = field(default_factory=dict)
    # Sous-pages officielles du même programme (éligibilité, FAQ) : lues et jointes au texte.
    pages: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class Registry:
    institutions: dict[str, el.Institution]
    programmes: tuple[Programme, ...]

    def by_url(self) -> dict[str, Programme]:
        return {p.url: p for p in self.programmes}


class RegistryError(ValueError):
    """Le registre est mal formé : on s'arrête, on ne collecte pas une moitié de registre."""


_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{1,60}$")


def load_registry(path: Path = REGISTRY_PATH) -> Registry:
    """Le registre, vérifié : identifiants uniques, adresses https, établissements connus,
    domaines de la liste, pays de groupes en codes ISO-2."""
    raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    institutions: dict[str, el.Institution] = {}
    for inst_id, item in (raw.get("institutions") or {}).items():
        names = tuple(" ".join(str(n).split()) for n in item.get("names") or [] if str(n).strip())
        country = str(item.get("country") or "").upper()
        if not _ID_RE.match(str(inst_id)) or not names or not re.fullmatch(r"[A-Z]{2}", country):
            raise RegistryError(f"établissement mal formé : {inst_id}")
        institutions[str(inst_id)] = el.Institution(str(inst_id), names, country)
    seen: set[str] = set()
    programmes: list[Programme] = []
    for item in raw.get("programmes") or []:
        pid = str(item.get("id") or "")
        url = str(item.get("url") or "")
        inst = str(item.get("institution") or "")
        domains = tuple(str(d) for d in item.get("domains") or [])
        pages = tuple(str(u) for u in item.get("pages") or [])
        raw_groups = item.get("groups") or {}
        groups = {str(k): [str(c).upper() for c in v] for k, v in raw_groups.items()}
        problems = [
            "identifiant" if not _ID_RE.match(pid) or pid in seen else "",
            "adresse" if not url.startswith("https://") else "",
            "pages" if any(not u.startswith("https://") for u in pages) or len(pages) > 3 else "",
            "établissement" if inst not in institutions else "",
            "domaines" if not domains or not set(domains) <= DOMAINS else "",
            "groupes"
            if any(not re.fullmatch(r"[A-Z]{2}", c) for v in groups.values() for c in v)
            else "",
        ]
        if any(problems):
            raise RegistryError(f"programme {pid or '?'} : {', '.join(p for p in problems if p)}")
        seen.add(pid)
        programmes.append(
            Programme(
                id=pid,
                name=" ".join(str(item.get("name") or "").split()),
                institution=inst,
                city=" ".join(str(item.get("city") or "").split()),
                url=url,
                domains=domains,
                # Règle des sources : une ligne entre ÉTEINTE tant qu'elle ne dit pas le contraire.
                enabled=item.get("enabled") is True,
                tos_restricted=bool(item.get("tos_restricted", False)),
                groups=groups,
                pages=pages,
            )
        )
    return Registry(institutions, tuple(programmes))


# --------------------------------------------------------------------------- #
# Texte d'une page
# --------------------------------------------------------------------------- #
_SKIP = frozenset({"script", "style", "noscript", "svg", "template", "nav", "footer", "form",
                   "iframe", "button", "select"})  # fmt: skip
_BLOCK = frozenset({"p", "div", "section", "article", "main", "li", "ul", "ol", "tr", "table",
                    "h1", "h2", "h3", "h4", "h5", "h6", "br", "dd", "dt", "dl", "blockquote",
                    "header", "aside", "td", "th", "summary", "details", "figcaption"})  # fmt: skip


class _Text(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.skipping = 0

    def handle_starttag(self, tag: str, attrs) -> None:
        if tag in _SKIP:
            self.skipping += 1
        elif tag in _BLOCK:
            self.parts.append("\n")

    def handle_startendtag(self, tag: str, attrs) -> None:
        if tag in _BLOCK and not self.skipping:
            self.parts.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag in _SKIP:
            self.skipping = max(0, self.skipping - 1)
        elif tag in _BLOCK:
            self.parts.append("\n")

    def handle_data(self, data: str) -> None:
        if not self.skipping:
            self.parts.append(data)


def page_text(html: str) -> str:
    """Le texte lisible d'une page : sans scripts, menus ni pieds de page ; une ligne par bloc."""
    parser = _Text()
    parser.feed(html or "")
    parser.close()
    lines = (" ".join(unescape(line).split()) for line in "".join(parser.parts).splitlines())
    text = "\n".join(line for line in lines if line)
    return text[:MAX_TEXT]


# La copie de l'app (Réglages › Études : les noms d'établissements proposés à la saisie) : tenue
# par le témoin `tests/test_research_source.py`, régénérée par
# `uv run python -m sources.research > ../app/src/lib/fixtures/research-institutions.json`.
APP_COPY_PATH = (
    Path(__file__).resolve().parents[2] / "app/src/lib/fixtures/research-institutions.json"
)


def app_copy(registry: Registry) -> str:
    """Les établissements tels que l'app les propose : leur nom affiché, leurs autres noms
    exacts, leur pays — triés par nom, pour une liste de suggestions."""
    rows = sorted(
        (
            {
                "id": inst.id,
                "name": inst.label,
                "aliases": list(inst.names[1:]),
                "country": inst.country,
            }
            for inst in registry.institutions.values()
        ),
        key=lambda r: el.norm_name(r["name"]),
    )
    doc = {
        "_source": "scraper/research_programs.yaml — régénérer : cd scraper && uv run python -m "
        "sources.research > ../app/src/lib/fixtures/research-institutions.json",
        "institutions": rows,
    }
    return json.dumps(doc, ensure_ascii=False, indent=2) + "\n"


def location_of(programme: Programme, institutions: dict[str, el.Institution]) -> str:
    country = institutions[programme.institution].country
    return ", ".join(x for x in (programme.city, country_label(country)) if x)


def joined(text: str, extra: list[tuple[str, str]]) -> str:
    """Le texte de la page, puis celui de chaque sous-page sous son adresse — borné."""
    parts = [text, *(f"— Page : {url} —\n{body}" for url, body in extra)]
    return "\n\n".join(parts)[:MAX_TEXT]


_DOMAIN_LABEL = {
    "ai": "IA", "ml": "apprentissage automatique", "cs": "informatique", "systems": "systèmes",
    "theory": "informatique théorique", "math": "mathématiques", "physics": "physique",
    "astro": "astrophysique", "engineering": "ingénierie", "robotics": "robotique",
    "bio": "biologie", "neuro": "neurosciences", "chemistry": "chimie", "materials": "matériaux",
    "climate": "climat", "hpc": "calcul haute performance", "security": "sécurité",
}  # fmt: skip


def summary_of(programme: Programme, institutions: dict[str, el.Institution]) -> str:
    """Le texte de l'offre au catalogue : écrit par Kairo, jamais repris de la page (les
    conditions de la plupart des sites interdisent d'en republier le contenu,
    docs/recherche/CONDITIONS.md). Ce que la page dit vit en citations courtes, sourcées."""
    inst = institutions[programme.institution]
    domains = ", ".join(_DOMAIN_LABEL.get(d, d) for d in programme.domains)
    return (
        f"{programme.name} — {inst.label}, {location_of(programme, institutions)}.\n"
        "Programme de recherche d'été en laboratoire, tenu par Kairo d'après sa page officielle.\n"
        f"Domaines : {domains}.\n"
        "La date limite, les dates, le financement et les conditions d'éligibilité sont lus sur la "
        "page officielle et cités dans la fiche, avec le lien vers la page."
    )


@dataclass
class Fetched:
    """La lecture d'une page de programme : son texte (page et sous-pages), ou pourquoi rien."""

    text: str | None
    why: str = ""
    uncovered: bool = False


def fetch_page(http, programme: Programme) -> Fetched:
    """La page du programme puis ses sous-pages, par le client poli. Un refus du robots.txt ou
    un défi anti-robot : « non couvert », sans nouvel essai ni autre moyen."""
    try:
        response = http.get(programme.url)
    except Blocked as exc:
        return Fetched(None, f"{exc.kind} : {exc}", uncovered=True)
    except Exception as exc:  # noqa: BLE001 — une page en panne n'arrête pas la passe
        return Fetched(None, type(exc).__name__)
    if response.status_code >= 400:
        return Fetched(None, f"HTTP {response.status_code}")
    text = page_text(response.text)
    if len(text) < 200:
        return Fetched(None, "page presque vide")
    extra: list[tuple[str, str]] = []
    notes: list[str] = []
    for url in programme.pages:
        try:
            sub = http.get(url)
        except Exception as exc:  # noqa: BLE001 — Blocked compris : la page principale suffit
            notes.append(f"{url} : {type(exc).__name__}")
            continue
        if sub.status_code >= 400:
            notes.append(f"{url} : HTTP {sub.status_code}")
            continue
        extra.append((url, page_text(sub.text)))
    return Fetched(joined(text, extra), "; ".join(notes))


class ResearchProgramsSource(Source):
    """Les programmes du registre au catalogue, SANS réseau : une ligne par programme allumé,
    son résumé écrit par Kairo. Les pages sont lues à part (`research_programs.py sync`) et
    gardées hors de la portée des comptes (table `research_page`, migration 180)."""

    name = "research"

    def __init__(self, registry: Registry | None = None) -> None:
        super().__init__()
        self.registry = registry or load_registry()

    def fetch(self) -> list[RawOpportunity]:
        out: list[RawOpportunity] = []
        for programme in self.registry.programmes:
            if not programme.enabled:
                continue
            inst = self.registry.institutions[programme.institution]
            out.append(
                RawOpportunity(
                    title=programme.name,
                    company=inst.label,
                    location=location_of(programme, self.registry.institutions),
                    remote=False,
                    url=programme.url,
                    description=summary_of(programme, self.registry.institutions),
                    salary_min=None,
                    salary_max=None,
                    currency=None,
                    source=SOURCE,
                    posted_at=None,
                    kind=KIND,
                    deadline=None,  # lue par `research_programs.py read`, jamais ici
                    starts_at=None,
                    ends_at=None,
                )
            )
        self.stats["programmes"] = len(out)
        return out


if __name__ == "__main__":
    sys.stdout.write(app_copy(load_registry()))
