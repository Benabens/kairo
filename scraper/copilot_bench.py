"""Banc du copilote — le VRAI cerveau, sans base ni modèle, pour un profil fictif.

    echo '{"survey": …, "schema": …, "token": "pinterest", "job_id": "8214745",
           "url": "https://…", "profile": "/chemin/profile.yaml"}' | uv run python copilot_bench.py

Lit un relevé (celui que le script de page de l'extension vient de produire sur un formulaire
témoin rejoué hors ligne) et le schéma de l'API enregistré avec le témoin ; écrit sur la sortie
le dossier que `apply/copilot.py` en tire. Sert `extension/tests/e2e` : la chaîne complète,
du formulaire réel aux contrôles écrits. Jamais le profil de quelqu'un : celui du banc
(`extension/tests/e2e/ada/profile.yaml`, « Ada Martin »).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import yaml

from apply import copilot
from apply import profile as prof
from apply.planner import Planner


def main() -> None:
    job = json.load(sys.stdin)
    path = Path(job["profile"])
    profile = yaml.safe_load(path.read_text(encoding="utf-8"))
    cv = profile.get("documents", {}).get("cv_general")
    if cv == "__CV__":  # le CV fictif vit à côté du profil du banc
        profile["documents"]["cv_general"] = str(path.parent / "ada-martin-cv.pdf")
    prof.closed_profile(profile)
    dossier = copilot.resolve(
        Planner(profile, {}, llm=None),
        survey=job["survey"],
        schema=job.get("schema"),
        token=job["token"],
        job_id=str(job["job_id"]),
        previous=job.get("previous"),
        url=job.get("url"),
        # Les règles de cases de consentement du compte joué (aucune : aucune case cochée).
        attestation=job.get("attestation"),
        # Les listes du bloc « Education » du board (le worker les lit par l'API publique).
        education=job.get("education"),
        # Hors Greenhouse (Lever…) : la plateforme et l'adresse du formulaire, dites par le banc.
        provider=job.get("provider"),
        form_urls=job.get("form_urls"),
    )
    json.dump(dossier, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main()
