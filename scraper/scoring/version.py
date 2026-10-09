"""Version déterministe du scoring pour ne jamais réutiliser une note obsolète.

L'empreinte contient le modèle : elle dit QUEL modèle a produit la note. Mais un changement
de modèle seul ne périme rien (08/10/2026) : les versions des modèles précédents restent
acceptées (`still_valid_versions`).

Depuis le 26/09/2026 la version est PAR ESPACE : le barème « type de contrat »
(un poste salarié n'est pas recherché, quel que soit le prestige de la firme)
ne concerne que `space = job`. Bumper la version des postes salariés seuls
laisse les ~8 300 stages et les programmes à leur version courante : ils ne
passent pas « stale » et le rattrapage de nuit ne les renote pas.
"""

from __future__ import annotations

import hashlib
import json

from . import models

# À incrémenter quand le barème ou la structure du prompt change sans que le
# profil YAML change. Le hash ci-dessous couvre automatiquement le profil et le modèle.
PROMPT_VERSION = "global-v2"
# Espaces dont le barème a changé sans toucher aux autres (espace → version).
PROMPT_VERSION_BY_SPACE: dict[str, str] = {
    "job": "global-v3",  # 26/09 : plus de bonus « firme d'exception » pour un poste salarié
}
SPACES: tuple[str, ...] = ("internship", "job", "program")

_PROFILE_KEYS = (
    "headline",
    "global_context",
    "domains",
    "priority_companies",
    "keywords",
    "core_keywords",
    "exclude_keywords",
    "seniority_terms",
    "drop_explicit_seniority",
    "early_career_terms",
)


def prompt_version(space: str | None = None) -> str:
    """Version du prompt applicable à un espace (`None` / inconnu = version de base)."""
    return PROMPT_VERSION_BY_SPACE.get(space or "", PROMPT_VERSION)


def build_score_version(
    profile: dict, model: str, provenance: str = "llm", space: str | None = None
) -> str:
    """Empreinte stable du prompt (de l'espace), du profil effectif et du type de score."""
    relevant_profile = {key: profile.get(key) for key in _PROFILE_KEYS}
    version = prompt_version(space)
    payload = {
        "prompt": version,
        "model": model,
        "provenance": provenance,
        "profile": relevant_profile,
    }
    raw = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]
    return f"{version}-{provenance}-{digest}"


def score_versions(profile: dict, model: str, provenance: str = "llm") -> dict[str, str]:
    """Version courante de chaque espace (`space` → version)."""
    return {s: build_score_version(profile, model, provenance, s) for s in SPACES}


def still_valid_versions(
    profile: dict, model: str, provenance: str = "llm"
) -> dict[str, set[str]]:
    """Versions (par espace) des notes faites par un AUTRE modèle et toujours valables
    (`models.models_whose_notes_stand`) : même prompt, même profil, autre modèle. Un profil
    ou un barème changé donne d'autres empreintes — ces notes-là sont bien périmées."""
    others = [m for m in models.models_whose_notes_stand(model) if m != models.canonical(model)]
    return {
        space: {build_score_version(profile, m, provenance, space) for m in others}
        for space in SPACES
    }
