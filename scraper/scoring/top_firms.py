"""Le catalogue des firmes (`top_firms.yaml`) et les entreprises cibles d'un compte.

Le catalogue propose (Réglages › Entreprises cibles : familles à cocher), écrit les noms EXACTS
sous lesquels chaque firme apparaît dans les offres, et nourrit le garde-fou de couverture du
propriétaire. Il ne pose rien d'office : une entreprise n'est cible d'un compte que si SA liste
la nomme (migration 175), au niveau 1 « rêve » ou 2 « cible ».

Une entreprise se reconnaît par un de ses noms écrits — dans la liste du compte, au catalogue,
dans son Réseau — comparé sans casse, sans accents ni ponctuation ; jamais par ressemblance
(même règle que le Réseau et les doublons : alias explicites seulement).
"""

from __future__ import annotations

import json
import re
import sys
import unicodedata
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import yaml

CATALOGUE_PATH = Path(__file__).resolve().parents[1] / "top_firms.yaml"
TIERS = (1, 2)  # 1 : rêve ; 2 : cible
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
    # Ce que sa source lue ne porte pas (« programmes campus ») : une reprise d'agrégateur sans
    # annonce directe est alors tenue pour non vérifiable (`offers_health.Unread`).
    partial: str = ""
    # Domaines d'où la firme écrit aux candidats quand ils ne reprennent pas son nom ni sa page
    # carrière (`drwholdings.com` pour DRW), chacun vérifié à une source primaire : une preuve
    # de l'employeur pour le courrier (`mail/proof.py`), rien d'autre.
    mail_domains: tuple[str, ...] = ()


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
class Target:
    """Une entreprise de la liste d'un compte : le nom qu'il a écrit, et son niveau."""

    name: str
    tier: int


@dataclass(frozen=True, slots=True)
class AccountTargets:
    """Les entreprises cibles d'UN compte. `key` : ce qui décide du classement et de sa raison
    (noms reconnus, niveaux, nom écrit ; pas l'ordre dans un niveau) — il entre dans la version
    du classement, qui se rejoue quand il change. Vide : aucune cible."""

    index: dict[str, Target]
    key: str

    def target_of(self, company: str | None) -> Target | None:
        key = name_key(company)
        return self.index.get(key) if key else None


def keys_of(catalogue: Catalogue, names: list[str]) -> set[str]:
    """Les clés qui désignent une entreprise : ses noms, et ceux que le catalogue écrit pour la
    même firme (noms exacts seulement)."""
    keys = {name_key(n) for n in names} - {""}
    for firm in {catalogue.firm_of(n) for n in names} - {None}:
        keys |= {name_key(alias) for alias in firm.aliases}
    return keys


def for_account(catalogue: Catalogue, rows: list[dict] | tuple[dict, ...]) -> AccountTargets:
    """La liste du compte (`kairo_company_targets`, migration 175 : `company`, `tier`, `names`
    — son nom et les alias de son Réseau), plus les noms exacts que le catalogue écrit pour une
    firme qu'elle nomme. Une entreprise nommée deux fois prend le meilleur niveau, puis la
    première de la liste."""
    index: dict[str, Target] = {}
    for row in rows:
        tier = row.get("tier")
        name = str(row.get("company") or "").strip()
        if tier not in TIERS or not name_key(name):
            continue
        target = Target(name, int(tier))
        for key in keys_of(catalogue, [name, *(str(n) for n in row.get("names") or [])]):
            held = index.get(key)
            if held is None or target.tier < held.tier:
                index[key] = target
    # Le nom écrit entre dans la signature : il est dit dans la raison de chaque offre.
    signature = ",".join(sorted(f"{t.tier}:{key}:{t.name}" for key, t in index.items()))
    return AccountTargets(index, signature)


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
            partial=str(item.get("partial") or ""),
            mail_domains=tuple(str(d).strip().lower() for d in item.get("mail_domains") or []),
        )
        for item in data.get("firms") or []
    )
    return Catalogue(firms, dict(data.get("categories") or {}))


# La copie de l'app (Réglages › Entreprises cibles : familles à cocher, noms exacts) : tenue
# par le témoin `tests/test_top_firms.py`, régénérée par `uv run python -m scoring.top_firms`.
APP_COPY_PATH = Path(__file__).resolve().parents[2] / "app/src/lib/fixtures/top-firms.json"
# Ordre des familles proposées (le brief de Ben du 21/10) : banques, trading, fonds, tech, IA.
_FAMILY_ORDER = ("bank", "quant_trading", "hedge_fund", "big_tech", "ai_lab")


def app_copy(catalogue: Catalogue) -> str:
    """Le catalogue tel que l'app le lit : familles dans l'ordre proposé, chaque firme avec
    ses noms exacts et leur clé (`name_key` : l'app vérifie qu'elle calcule la même)."""
    order = [*_FAMILY_ORDER, *(c for c in catalogue.categories if c not in _FAMILY_ORDER)]
    families = [
        {
            "key": category,
            "label": catalogue.categories[category],
            "firms": [
                {
                    "name": firm.name,
                    "aliases": list(firm.aliases),
                    "keys": [name_key(alias) for alias in firm.aliases],
                }
                for firm in catalogue.firms
                if firm.category == category
            ],
        }
        for category in order
        if category in catalogue.categories
    ]
    doc = {
        "_source": "scraper/top_firms.yaml — régénérer : cd scraper && uv run python -m "
        "scoring.top_firms > ../app/src/lib/fixtures/top-firms.json",
        "families": families,
    }
    return json.dumps(doc, ensure_ascii=False, indent=2) + "\n"


if __name__ == "__main__":
    sys.stdout.write(app_copy(load()))
