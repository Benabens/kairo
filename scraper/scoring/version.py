"""Version déterministe du scoring pour ne jamais réutiliser une note obsolète."""

from __future__ import annotations

import hashlib
import json

# À incrémenter quand le barème ou la structure du prompt change sans que le
# profil YAML change. Le hash ci-dessous couvre automatiquement le profil et le modèle.
PROMPT_VERSION = "global-v2"


def build_score_version(profile: dict, model: str, provenance: str = "llm") -> str:
    """Empreinte stable du prompt, du profil effectif et du type de score."""
    relevant_profile = {
        key: profile.get(key)
        for key in (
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
    }
    payload = {
        "prompt": PROMPT_VERSION,
        "model": model,
        "provenance": provenance,
        "profile": relevant_profile,
    }
    raw = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]
    return f"{PROMPT_VERSION}-{provenance}-{digest}"
