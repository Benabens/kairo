"""Interrupteurs (migration 236, docs/SWITCHES.md) : couper sans redéployer.

    from switches import is_on
    if not is_on("ai_scoring", client):
        ...  # rien ne part, on réessaie plus tard

`kairo_switches()` est lue au plus une fois par minute et par processus (egress). Base injoignable
ou 236 absente : tout est allumé, nouvel essai au bout de 10 s — une panne ne coupe rien, seule une
valeur `false` écrite par `kairo_switch_set` coupe. Ne lève jamais (sauf nom inconnu : erreur de
programmation).

Couper / rallumer : `bwsr all -- uv run python switches.py off ai_scoring "raison"` (docs/SWITCHES.md).
"""

from __future__ import annotations

import time
from collections.abc import Callable
from typing import Any

NAMES = ("scan", "ai_scoring", "gmail_sync", "mcp_write", "signups")
TTL_S = 60
RETRY_S = 10

_memo: dict[str, Any] = {}  # {"at": horloge, "ttl": s, "value": dict}


def read_db(client: Any) -> dict:
    data = client.rpc("kairo_switches").execute().data
    return data if isinstance(data, dict) else {}


def is_on(
    name: str,
    client: Any = None,
    *,
    read: Callable[[Any], dict] = read_db,
    clock: Callable[[], float] = time.monotonic,
) -> bool:
    """Vrai si l'interrupteur `name` est allumé (voir l'en-tête du module)."""
    if name not in NAMES:
        raise ValueError(f"interrupteur inconnu : {name}")
    if client is None:
        return True
    now = clock()
    if "at" in _memo and now - float(_memo["at"]) < float(_memo["ttl"]):
        return _memo["value"].get(name) is not False
    try:
        value, ttl = read(client), TTL_S
    except Exception:  # noqa: BLE001 — base injoignable, fonction absente : tout allumé
        value, ttl = {}, RETRY_S
    _memo.update(at=now, ttl=ttl, value=value)
    return value.get(name) is not False


def say_off(name: str, what: str) -> None:
    """La ligne de journal quand une passe se saute (le même mot partout, pour la retrouver)."""
    print(f"⏸ {what} : interrupteur « {name} » coupé (docs/SWITCHES.md).", flush=True)


def main(argv: list[str] | None = None) -> int:
    """`uv run python switches.py [list | off NOM "raison" | on NOM]` (clé service_role)."""
    import argparse

    import db

    ap = argparse.ArgumentParser(description="Interrupteurs de Kairo (docs/SWITCHES.md).")
    sub = ap.add_subparsers(dest="cmd")
    sub.add_parser("list", help="état des cinq (défaut)")
    off = sub.add_parser("off", help="couper")
    off.add_argument("name", choices=NAMES)
    off.add_argument("reason", nargs="?", default=None, help="pourquoi (200 caractères au plus)")
    on = sub.add_parser("on", help="rallumer")
    on.add_argument("name", choices=NAMES)
    args = ap.parse_args(argv)
    client = db.get_client()
    if args.cmd in ("off", "on"):
        params = {"p_name": args.name, "p_enabled": args.cmd == "on"}
        params["p_reason"] = getattr(args, "reason", None)
        client.rpc("kairo_switch_set", params).execute()
    rows = client.rpc("kairo_switch_details").execute().data or []
    for row in rows:
        state = "allumé" if row.get("enabled") else "COUPÉ "
        why = f" — {row['reason']}" if row.get("reason") else ""
        print(f"{state}  {row['name']:<11} {str(row.get('updated_at') or '')[:16]}{why}")
    if args.cmd in ("off", "on"):
        print("Effet en une minute au plus (cache des lecteurs).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
