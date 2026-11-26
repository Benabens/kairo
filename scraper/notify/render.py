"""Les gabarits d'e-mail générés par `emails/` (`npm run build`, jamais modifiés à la main) et leur
remplissage. Même contrat que l'app (`lib/mail/fill.ts`) et la sentinelle : `{{nom}}` reçoit la
valeur échappée pour le HTML, `{{nom_html}}` du HTML déjà rendu ; un emplacement sans valeur est
une erreur — un e-mail ne part jamais avec une accolade visible."""

from __future__ import annotations

import html
import json
import os
import re
from collections.abc import Mapping
from functools import cache
from pathlib import Path

TEMPLATES = Path(__file__).parent / "templates"
RESEND_API = "https://api.resend.com/emails"
_SLOT = re.compile(r"\{\{(\w+)\}\}")


@cache
def template(name: str) -> str:
    return (TEMPLATES / name).read_text("utf-8")


@cache
def copy() -> dict:
    """Les textes communs (`emails/src/copy.ts`) et les couleurs des notes."""
    return json.loads(template("copy.json"))


def fill(tpl: str, values: Mapping[str, str]) -> str:
    def one(m: re.Match) -> str:
        key = m.group(1)
        if key not in values:
            raise KeyError(f"gabarit d'e-mail : emplacement sans valeur « {key} »")
        value = str(values[key])
        return value if key.endswith("_html") else html.escape(value, quote=True)

    return _SLOT.sub(one, tpl)


def app_url() -> str:
    # `or` (pas de défaut de get) : en CI, une variable non posée arrive en "".
    return (os.environ.get("KAIRO_APP_URL") or "https://app.kairocareer.app").rstrip("/")
