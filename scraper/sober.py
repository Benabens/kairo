"""Le « mode sobre » : le contrat que lisent les workers et le scraper (docs/egress.md § Garde-fou).

Le relevé quotidien de l'usage Supabase (`quota_guard.py`) l'allume quand le quota gratuit atteint
80 % (réalisé ou projeté en fin de cycle) et l'éteint au premier relevé d'un nouveau cycle sous
80 %. Un worker l'interroge avant de choisir son rythme :

    from sober import sober_mode
    pause = 300 if sober_mode(client) else 30

Ordre de lecture, du plus fort au plus faible :

1. `KAIRO_SOBER_MODE` (`1`/`on`/`true` ou `0`/`off`/`false`) : la main de Ben ou de Cowork,
   variable Railway ou du LaunchAgent, lisible sans la base. Vide = automatique.
2. La base (`kairo_sober_mode()`, migration 230), au plus une fois toutes les 30 min par
   processus : relire ce drapeau à chaque tour coûterait lui-même de l'egress.
3. Base injoignable : une réponse 402 (quota dépassé, le projet est restreint) vaut mode sobre ;
   sinon la dernière valeur lue, gardée dans un petit fichier local (`KAIRO_SOBER_CACHE`, défaut
   `~/.cache/kairo/sober.json`) ; rien de connu → faux.

Ne lève jamais : un drapeau illisible ne doit arrêter aucun worker.
"""

from __future__ import annotations

import json
import os
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

ENV = "KAIRO_SOBER_MODE"
TTL_S = 1800  # le relevé n'écrit le drapeau qu'une fois par jour (08:15 UTC)
ON = {"1", "on", "true", "yes", "oui"}
OFF = {"0", "off", "false", "no", "non"}

_memo: dict[str, float | bool] = {}  # {"at": horloge, "value": bool} : la dernière lecture en base


def cache_path() -> Path:
    raw = os.environ.get("KAIRO_SOBER_CACHE")
    return Path(raw).expanduser() if raw else Path.home() / ".cache" / "kairo" / "sober.json"


def forced(env: dict[str, str] | os._Environ[str] | None = None) -> bool | None:
    """La valeur imposée par `KAIRO_SOBER_MODE`, ou None (automatique)."""
    raw = (env if env is not None else os.environ).get(ENV, "").strip().lower()
    if raw in ON:
        return True
    if raw in OFF:
        return False
    return None


def is_quota_refusal(exc: BaseException) -> bool:
    """Le projet Supabase répond 402 (quota de l'offre gratuite dépassé) : postgrest lève une
    APIError dont le code est « 402 » (corps non JSON) ou dont le texte le dit (corps JSON de la
    passerelle), httpx une HTTPStatusError de statut 402."""
    code = getattr(exc, "code", None)
    status = getattr(getattr(exc, "response", None), "status_code", None)
    said = f"{getattr(exc, 'message', '')} {getattr(exc, 'details', '')}".lower()
    return (
        str(code) == "402"
        or status == 402
        or "payment required" in said
        or "exceed" in said
        and "quota" in said
    )


def read_db(client: Any) -> bool:
    data = client.rpc("kairo_sober_mode").execute().data
    return bool(data)


def _read_cache(path: Path) -> bool | None:
    try:
        value = json.loads(path.read_text(encoding="utf-8")).get("sober_mode")
    except (OSError, ValueError, AttributeError):
        return None
    return value if isinstance(value, bool) else None


def _write_cache(path: Path, value: bool) -> None:
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps({"sober_mode": value, "at": int(time.time())}), encoding="utf-8")
        tmp.replace(path)
    except OSError:
        pass  # disque en lecture seule (conteneur) : la mémoire du processus suffit


def sober_mode(
    client: Any = None,
    *,
    read: Callable[[Any], bool] = read_db,
    clock: Callable[[], float] = time.monotonic,
    env: dict[str, str] | None = None,
) -> bool:
    """Vrai si le mode sobre est allumé (voir l'ordre de lecture en tête du module)."""
    imposed = forced(env)
    if imposed is not None:
        return imposed
    now = clock()
    if "at" in _memo and now - float(_memo["at"]) < TTL_S:
        return bool(_memo["value"])
    path = cache_path()
    if client is None:
        return bool(_read_cache(path))
    try:
        value = read(client)
    except Exception as exc:  # noqa: BLE001 — base injoignable, fonction absente (230) : repli
        value = True if is_quota_refusal(exc) else bool(_read_cache(path))
        _memo.update(at=now, value=value)
        return value
    _memo.update(at=now, value=value)
    _write_cache(path, value)
    return value


def reset_memo() -> None:
    """Oublie la dernière lecture (tests, ou après un changement imposé à la main)."""
    _memo.clear()
