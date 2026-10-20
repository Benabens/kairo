"""Firmes de tête : le catalogue commun (`top_firms.yaml`) et celles d'un compte.

Une entreprise est une firme de tête par un de ses noms écrits au catalogue, comparé sans
casse, sans accents ni ponctuation — jamais par ressemblance (même règle que le Réseau et les
doublons : alias explicites seulement).
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import yaml

CATALOGUE_PATH = Path(__file__).resolve().parents[1] / "top_firms.yaml"
# La liste du propriétaire : `priority_companies` de son profil (le même que lit son prompt).
OWNER_PROFILE_PATH = Path(__file__).resolve().parents[1] / "profile.yaml"
_PUNCT_RE = re.compile(r"[^\w]+")


def name_key(name: str | None) -> str:
    """« Amazon.com » → « amazon com » ; « Société Générale » → « societe generale ».

    Pas `dedupe.company_key` : elle retire la forme juridique et les mots génériques en fin de
    nom (« Man Group » → « man »), ce qui confondrait Man Group et MAN SE. Ici chaque variante
    est écrite au catalogue."""
    decomposed = unicodedata.normalize("NFKD", str(name or "").casefold())
    plain = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return " ".join(_PUNCT_RE.sub(" ", plain).replace("_", " ").split())


@dataclass(frozen=True, slots=True)
class Firm:
    name: str
    category: str
    aliases: tuple[str, ...]
    uncovered: str = ""  # pourquoi sa page carrière n'est pas lue (garde-fou de couverture)
    manual: str = ""  # suivie à la main, et pourquoi (décision écrite)


@lru_cache(maxsize=32)
def _index(firms: tuple[Firm, ...]) -> dict[str, Firm]:
    """Nom normalisé → firme (la première qui l'écrit), calculé une fois par liste de firmes :
    `rerank --all` le consulte pour chaque offre de chaque compte."""
    index: dict[str, Firm] = {}
    for firm in firms:
        for alias in firm.aliases:
            index.setdefault(name_key(alias), firm)
    return index


def _firm_of(firms: tuple[Firm, ...], company: str | None) -> Firm | None:
    key = name_key(company)
    return _index(firms).get(key) if key else None


@dataclass(frozen=True, slots=True)
class Catalogue:
    firms: tuple[Firm, ...]
    categories: dict[str, str]

    def firm_of(self, company: str | None) -> Firm | None:
        return _firm_of(self.firms, company)


@dataclass(frozen=True, slots=True)
class AccountFirms:
    """Les firmes de tête d'UN compte. `key` : ce qui les décide (sa liste, le catalogue) —
    il entre dans la version du classement, qui se rejoue quand il change."""

    firms: tuple[Firm, ...]
    key: str

    def firm_of(self, company: str | None) -> Firm | None:
        return _firm_of(self.firms, company)


def for_account(catalogue: Catalogue, priority: list[str] | tuple[str, ...]) -> AccountFirms:
    """Sans liste : tout le catalogue. Avec une liste : ses firmes (celles du catalogue avec
    tous leurs noms, les autres sous le nom écrit), plus les firmes du catalogue des
    catégories que la liste touche — une liste qui nomme Jane Street et Citadel vise le
    trading et les fonds, pas les banques."""
    names = [str(name) for name in priority if name_key(name)]
    if not names:
        firms = catalogue.firms
    else:
        own = [catalogue.firm_of(name) or Firm(name, "", (name,)) for name in names]
        touched = {firm.category for firm in own if firm.category}
        firms = tuple(
            dict.fromkeys(
                [*own, *(firm for firm in catalogue.firms if firm.category in touched)]
            )
        )
    listed = ",".join(sorted({name_key(name) for name in names}))
    catalogued = ";".join(f"{f.name}:{f.category}:{'|'.join(f.aliases)}" for f in catalogue.firms)
    return AccountFirms(firms, f"{listed}#{catalogued}")


def load(path: Path = CATALOGUE_PATH) -> Catalogue:
    with path.open(encoding="utf-8") as handle:
        data = yaml.safe_load(handle) or {}
    firms = tuple(
        Firm(
            name=str(item["name"]),
            category=str(item["category"]),
            aliases=tuple(str(alias) for alias in item.get("aliases") or [item["name"]]),
            uncovered=str(item.get("uncovered") or ""),
            manual=str(item.get("manual") or ""),
        )
        for item in data.get("firms") or []
    )
    return Catalogue(firms, dict(data.get("categories") or {}))


def owner_list(path: Path = OWNER_PROFILE_PATH) -> list[str]:
    """Les firmes de tête que le propriétaire nomme dans `profile.yaml` ; fichier absent :
    aucune. Deux clés : `priority_companies` (lue aussi par son prompt — la changer périme ses
    notes, `scoring/version.py`) et `top_firms` (lue par le seul classement : y ajouter une
    firme ne fait renoter aucune offre). Les autres comptes n'ont pas de liste : leurs firmes de
    tête sont le catalogue."""
    try:
        with path.open(encoding="utf-8") as handle:
            data = yaml.safe_load(handle) or {}
    except OSError:
        return []
    names = [*(data.get("priority_companies") or []), *(data.get("top_firms") or [])]
    return list(dict.fromkeys(str(name) for name in names))
