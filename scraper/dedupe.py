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
