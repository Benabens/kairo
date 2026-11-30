"""Secrets des workers du Mac, lus dans Bitwarden Secrets Manager PAR le processus lui-même.

Depuis le 22/11 les clés vivent dans Bitwarden (plus dans `scraper/.env`) ; à la main on lance
`bwsr all -- commande`. Un LaunchAgent ne peut pas faire pareil : `bws run` lance le worker en
processus ENFANT, et `launchctl kickstart -k` tuerait `bws` en laissant Python orphelin — le
défaut même qu'avait `uv run` (deux workers qui servent la même file). Le LaunchAgent lance donc
`.venv/bin/python3` directement, avec `KAIRO_SECRETS_FROM_BWS=1` : au premier besoin
(`db.get_client`), les variables MANQUANTES sont lues ici, une fois, avec la clé d'accès du
trousseau macOS (service « bws-access-token », comme `~/.local/bin/bwsr`). Jamais une valeur
au journal ; une variable déjà posée (env, .env) n'est jamais remplacée.
"""

from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path

ENABLE_ENV = "KAIRO_SECRETS_FROM_BWS"
SERVER_URL = "https://vault.bitwarden.eu"
BWS = Path.home() / ".local" / "bin" / "bws"
TIMEOUT_S = 30

_loaded = False


def enabled() -> bool:
    return (os.environ.get(ENABLE_ENV) or "").strip() == "1"


def _token() -> str | None:
    try:
        out = subprocess.run(
            [
                "/usr/bin/security",
                "find-generic-password",
                "-a",
                os.environ.get("USER") or "",
                "-s",
                "bws-access-token",
                "-w",
            ],
            capture_output=True,
            text=True,
            timeout=TIMEOUT_S,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    token = out.stdout.strip()
    return token or None


# Projets Bitwarden Secrets Manager lus, par ordre de priorité (~/.claude/CLAUDE.md § Secrets).
PROJECTS = (
    "1962abe0-6b2e-4149-8c37-b50a01682abf",  # kairo
    "77d57bdd-bb47-4f35-bd1a-b50a016869b7",  # perso
)


def load(*, run=subprocess.run, token=_token) -> list[str]:
    """Pose les variables manquantes depuis Bitwarden ; rend leurs NOMS (jamais les valeurs).
    Une fois par processus ; rien si `KAIRO_SECRETS_FROM_BWS` n'est pas à 1."""
    global _loaded
    if _loaded or not enabled():
        return []
    _loaded = True
    secret = token()
    if not secret or not BWS.exists():
        return []
    try:
        out = run(
            [str(BWS), "secret", "list", "--output", "json", "--server-url", SERVER_URL],
            capture_output=True,
            text=True,
            timeout=TIMEOUT_S,
            check=False,
            env={**os.environ, "BWS_ACCESS_TOKEN": secret},
        )
        items = json.loads(out.stdout or "[]")
    except (OSError, subprocess.TimeoutExpired, ValueError):
        return []
    # Seulement les projets de Kairo (kairo, puis perso pour GITHUB_TOKEN & co, comme `bwsr all`) :
    # une clé homonyme du projet cortex ne doit jamais brancher un worker sur une autre base.
    rank = {pid: i for i, pid in enumerate(PROJECTS)}
    chosen: dict[str, tuple[int, str]] = {}
    for item in items if isinstance(items, list) else []:
        key, value, pid = item.get("key"), item.get("value"), item.get("projectId")
        if pid not in rank or not isinstance(key, str) or not isinstance(value, str):
            continue
        if key not in chosen or rank[pid] < chosen[key][0]:
            chosen[key] = (rank[pid], value)
    added: list[str] = []
    for key, (_, value) in chosen.items():
        if key.isidentifier() and not os.environ.get(key):
            os.environ[key] = value
            added.append(key)
    return sorted(added)
