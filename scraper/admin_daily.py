"""Instantané quotidien de l'administration (`admin_daily`, 245) : fin de `cron.py digest`.

    uv run python admin_daily.py    # une ligne pour le jour UTC, réécrite si la passe est relancée

Appelle `admin_daily_snapshot()` (service_role) : la base rattrape d'abord les mouvements du MRR que
rien n'a signalés (remise ou essai finis), puis écrit comptes, payants, offerts, paiements refusés,
MRR, coût d'IA de la veille, travaux en échec et ratio du quota. Ces lignes donnent à /admin les
variations J-1 / J-30 et la courbe du MRR sans relire Stripe. Aucune donnée de compte n'est écrite.
"""

from __future__ import annotations

import sys

from db import get_client


def main() -> int:
    try:
        row = get_client().rpc("admin_daily_snapshot").execute().data or {}
    except Exception as exc:  # base en panne, 245 pas appliquée : la passe reste verte (tolérée)
        print(f"Instantané de l'administration impossible : {exc}", file=sys.stderr)
        return 1
    print(
        f"Instantané du {row.get('day')} : {row.get('paying')} payants, "
        f"MRR {int(row.get('mrr_cents') or 0) / 100:.2f} €, {row.get('accounts')} comptes."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
