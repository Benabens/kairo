"""Le registre entreprise → plateforme, tel que le collecteur le lit.

Deux origines, une seule liste :

- `scraper/registry.yaml` — les boards audités, versionnés avec le code ;
- la table `source_registry` (migration 095) — les sources que les comptes ont fait ajouter
  depuis l'app, validées avant d'y entrer (`registry_jobs.py requests`).

Sur un doublon (même fournisseur, même slug) le fichier fait foi. Table absente ou base
injoignable : le fichier suffit, la collecte ne dépend jamais d'une migration.
"""

from __future__ import annotations

import os
from collections.abc import Iterable
from pathlib import Path
from typing import Any, NamedTuple

import yaml

from .boards import CONNECTORS
from .boards.core import BoardTarget

REGISTRY_PATH = Path(__file__).resolve().parent.parent / "registry.yaml"
TABLE = "source_registry"
# Fournisseurs lus par `sources/ats.py` lui-même (API prévues pour la collecte).
LEGACY_PROVIDERS = frozenset({"greenhouse", "lever", "ashby", "smartrecruiters"})


def providers() -> set[str]:
    """Tous les fournisseurs qu'un board du registre peut nommer."""
    return set(LEGACY_PROVIDERS) | set(CONNECTORS)


def tos_restricted_public() -> bool:
    """Réglage global (`KAIRO_TOS_RESTRICTED_PUBLIC=1`) : les sources restreintes par leurs CGU
    sont ouvertes aux comptes non propriétaires. Par défaut, non : Kairo est payant, le risque
    commercial reste au propriétaire (décision de Ben du 21/10). La base ne rouvre jamais
    seule une source déjà fermée : rouvrir reste un acte explicite (migration 106)."""
    return os.environ.get("KAIRO_TOS_RESTRICTED_PUBLIC") == "1"


def target_of(row: dict[str, Any]) -> BoardTarget | None:
    """Une ligne du fichier ou de la table -> une cible ; None si elle est incomplète.

    `tos_restricted` : réservée au propriétaire sauf réglage global, jamais en passe saison."""
    provider = str(row.get("provider") or "").strip().lower()
    slug = str(row.get("slug") or "").strip()
    if not provider or not slug:
        return None
    params = dict(row.get("params") or {})
    restricted = bool(row.get("tos_restricted", False))
    return BoardTarget(
        provider=provider,
        name=str(row.get("company") or row.get("name") or "").strip(),
        slug=slug,
        region=str(row.get("region") or params.get("region") or "global").strip().lower(),
        params=params,
        all_titles=bool(row.get("all_titles", False)),
        owner_only=bool(row.get("owner_only", False))
        or (restricted and not tos_restricted_public()),
        season=bool(row.get("season", False)) and not restricted,
        tos_restricted=restricted,
    )


def rows(path: Path = REGISTRY_PATH) -> list[dict[str, Any]]:
    """Les lignes brutes du fichier (l'audit y lit aussi `careers_url`)."""
    with path.open(encoding="utf-8") as handle:
        return list((yaml.safe_load(handle) or {}).get("sources") or [])


def load_file(path: Path = REGISTRY_PATH) -> list[BoardTarget]:
    return [t for t in (target_of(row) for row in rows(path) if row.get("enabled", True)) if t]


def reserved_sources(file_rows: list[dict[str, Any]] | None = None) -> set[str]:
    """Les sources que le fichier réserve au propriétaire (`owner_only: true`), activées ou
    non : leurs offres ne doivent jamais être montrées à un autre compte (migration 106)."""
    targets = (target_of(row) for row in (rows() if file_rows is None else file_rows))
    return {target.source for target in targets if target is not None and target.owner_only}


def load_db(client: Any) -> list[BoardTarget]:
    """Sources actives que les COMPTES ont fait ajouter (les boards audités viennent du
    fichier, qui fait foi). Lève si la table manque : `targets` rattrape."""
    data = (
        client.table(TABLE)
        .select("*")  # `owner_only` n'existe qu'après la migration 106 : on lit ce qu'il y a
        .eq("status", "active")
        .eq("origin", "user")
        .execute()
        .data
    )
    return [t for t in (target_of(row) for row in data or []) if t]


def targets(
    client: Any | None = None, *, file_targets: list[BoardTarget] | None = None
) -> list[BoardTarget]:
    """La liste que le collecteur parcourt : le fichier, puis ce que la table ajoute."""
    merged = list(load_file() if file_targets is None else file_targets)
    if client is None:
        return merged
    try:
        added = load_db(client)
    except Exception:  # noqa: BLE001 — table absente (095 non appliquée), base injoignable
        return merged
    seen = {(t.provider, t.slug) for t in merged}
    for target in added:
        if (target.provider, target.slug) not in seen and target.provider in providers():
            seen.add((target.provider, target.slug))
            merged.append(target)
    return merged


SEEN_TABLE = "source_seen"


def seen_urls(client: Any | None) -> set[str] | None:
    """Les annonces lues puis écartées (migration 171) ; None sans base ou sans la table —
    les boards qui exigent cette mémoire ne sont alors pas lus."""
    if client is None:
        return None
    found: set[str] = set()
    try:
        page = 0
        while True:
            batch = (
                client.table(SEEN_TABLE)
                .select("url")
                .order("url")
                .range(page * 1000, page * 1000 + 999)
                .execute()
                .data
            )
            found.update(row["url"] for row in batch or [] if row.get("url"))
            if len(batch or []) < 1000:
                return found
            page += 1
    except Exception:  # noqa: BLE001 — table absente (171 non appliquée), base injoignable
        return None


def known_urls(client: Any | None) -> set[str]:
    """Adresses des annonces déjà collectées par les connecteurs (`sources/boards/`).

    Leur détail coûte une requête chacune au site de l'entreprise : le scan quotidien ne
    le redemande pas (il lit les listes, puis seulement les annonces nouvelles). Sans base,
    ou si la lecture échoue : ensemble vide, tout est relu."""
    if client is None:
        return set()
    found: set[str] = set()
    try:
        for provider in CONNECTORS:
            page = 0
            while True:
                batch = (
                    client.table("opportunity")
                    .select("url")
                    .like("source", f"ats:{provider}:%")
                    .order("id")
                    .range(page * 1000, page * 1000 + 999)
                    .execute()
                    .data
                )
                found.update(row["url"] for row in batch if row.get("url"))
                if len(batch) < 1000:
                    break
                page += 1
    except Exception:  # noqa: BLE001 — une lecture ratée ne coûte que des requêtes en plus
        return set()
    return found


class Known(NamedTuple):
    """Ce que le catalogue tient déjà de quelques sources : adresses et empreintes d'upsert."""

    urls: frozenset[str] = frozenset()
    hashes: frozenset[str] = frozenset()


def known_postings(client: Any | None, sources: Iterable[str]) -> Known:
    """Les annonces du catalogue venues de ces sources, pour la passe « saison » : elle ne
    redemande pas leur détail et n'écrit que ce qui n'y est pas encore.

    Sans base, ou si la lecture échoue : rien n'est connu, la passe écrit tout comme un scan."""
    if client is None:
        return Known()
    urls: set[str] = set()
    hashes: set[str] = set()
    try:
        for source in sources:
            page = 0
            while True:
                batch = (
                    client.table("opportunity")
                    .select("url,dedupe_hash")
                    .eq("source", source)
                    .is_("added_by", "null")
                    .order("id")
                    .range(page * 1000, page * 1000 + 999)
                    .execute()
                    .data
                )
                urls.update(row["url"] for row in batch if row.get("url"))
                hashes.update(row["dedupe_hash"] for row in batch if row.get("dedupe_hash"))
                if len(batch) < 1000:
                    break
                page += 1
    except Exception:  # noqa: BLE001 — une lecture ratée ne coûte que des écritures en plus
        return Known()
    return Known(frozenset(urls), frozenset(hashes))
