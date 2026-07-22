"""Hachage de dédoublonnage — partagé entre run.py (Étape 1) et ingest.py (Étape 3).

Le hash (titre + société + lieu normalisés) identifie une offre indépendamment
de sa source et de son URL : c'est la clé d'upsert `dedupe_hash` en base.
"""

from __future__ import annotations

import hashlib
import re


def norm(s: str) -> str:
    """Normalise pour le hash : minuscules, sans ponctuation, espaces compactés."""
    s = s.lower().strip()
    s = re.sub(r"[^\w\s]", " ", s, flags=re.UNICODE)
    return re.sub(r"\s+", " ", s).strip()


def content_hash(title: str, company: str, location: str) -> str:
    key = f"{norm(title)}|{norm(company)}|{norm(location)}"
    return hashlib.sha256(key.encode("utf-8")).hexdigest()


def fuzzy_key(title: str, company: str) -> tuple[str, str]:
    """Clé de regroupement flou (titre + société normalisés), SANS le lieu :
    fusionne les quasi-doublons d'une même annonce publiée à plusieurs endroits
    ou via plusieurs URLs (ex. « Research Engineer, ML @ Mistral » Paris + London)."""
    return (norm(title), norm(company))


# Marqueur de la trace des variantes fusionnées, apposée à la description de
# l'occurrence gardée. Régénéré à chaque passe (on retire l'ancien avant de
# réécrire) → pas de croissance, idempotent.
VARIANT_MARK = " ⟲ "


def strip_variant_note(desc: str | None) -> str:
    """Retire une note de variantes déjà présente (pour la régénérer proprement)."""
    base = desc or ""
    i = base.find(VARIANT_MARK)
    return (base[:i] if i != -1 else base).strip()


def variant_note(base: str | None, locations: list[str]) -> str:
    """Description enrichie d'une trace « Aussi : lieu1, lieu2 » (idempotente)."""
    clean = strip_variant_note(base)
    if not locations:
        return clean
    note = f"Aussi : {', '.join(locations)}"
    return f"{clean}{VARIANT_MARK}{note}" if clean else note
