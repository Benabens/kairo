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


def posting_hash(source: str, posting_id: str, title: str, company: str, location: str) -> str:
    """Clé d'une annonce identifiée PAR SON IDENTIFIANT chez un ATS (`add_postings.py`).

    `content_hash` range sous une seule offre deux annonces de même titre et même lieu
    (stage et poste « Software Engineer — London » de Jane Street) et laisse l'URL
    alterner. Ici l'identifiant de l'annonce entre dans la clé : une annonce = une ligne."""
    key = f"{norm(title)}|{norm(company)}|{norm(location)}|{source}#{posting_id}"
    return hashlib.sha256(key.encode("utf-8")).hexdigest()


# Libellés « sans lieu » (télétravail / en ligne) → une seule clé, quel que soit le mot.
_REMOTE_WORDS = frozenset(
    {"remote", "online", "worldwide", "anywhere", "virtual", "teletravail", "télétravail"}
)


def location_key(location: str | None) -> str:
    """Ville normalisée (1er segment avant la virgule), ou « remote ».

    Assez grossier pour rapprocher « Paris, France » de « Paris, Île-de-France »
    (même annonce, libellé différent) ; assez fin pour ne JAMAIS confondre
    « Zurich » et « Mountain View » — deux postes distincts."""
    n = norm((location or "").split(",")[0])
    if not n:
        return ""
    return "remote" if any(w in _REMOTE_WORDS for w in n.split()) else n


def fuzzy_key(title: str, company: str, location: str | None) -> tuple[str, str, str]:
    """Clé de regroupement flou : titre + société + VILLE normalisés.

    Le lieu fait partie de la clé (correction audit) : l'ancienne clé
    titre+société fusionnait « SWE Intern @ Google, Zurich » avec « … Mountain
    View » et SUPPRIMAIT l'un des deux. Seules les variantes d'un même lieu
    (URL différente, « Paris » vs « Paris, France ») se regroupent encore."""
    return (norm(title), norm(company), location_key(location))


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
