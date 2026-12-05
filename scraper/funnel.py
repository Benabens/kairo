"""Entonnoir produit (docs/ANALYTICS.md) : inscription → profil → abonnement → usage, par semaine.

    uv run python funnel.py                # 12 dernières semaines
    uv run python funnel.py --weeks 4
    uv run python funnel.py --json         # brut

Lit `kairo_funnel()` (migration 237, clé service_role) : des comptes par semaine, jamais un
identifiant ni une adresse ; le propriétaire est exclu. Ajoute, si une clé Stripe le permet
(`STRIPE_RESTRICTED_KEY_LIVE`, lecture seule), les sessions Checkout ouvertes / payées / abandonnées
sur la même période : la marche « paywall → paiement » que la base ne voit pas. Le haut de
l'entonnoir (visites de la landing, de /login) est dans Vercel Web Analytics.
Un appel à la base par lancement (egress), quelques pages Stripe au plus : rien ne boucle.
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import urllib.error
import urllib.request
from datetime import UTC, date, datetime, timedelta

STEPS = (
    ("inscrits", "inscrits"),
    ("profil_rempli", "profil rempli"),
    ("abonnes", "abonnés"),
    ("offre_notee", "offre notée"),
    ("offre_retenue", "offre retenue"),
    ("candidature", "candidature"),
    ("assistant_connecte", "assistant"),
    ("payants_aujourd_hui", "payants auj."),
    ("resilies", "résiliés"),
)


def pct(n: int, d: int) -> str:
    return f"{round(100 * n / d)} %" if d else "—"


def render(funnel: dict) -> str:
    weeks = funnel.get("semaines") or []
    if not weeks:
        return f"Aucune inscription depuis le {funnel.get('depuis')} (propriétaire exclu)."
    head = f"{'semaine':<11}" + "".join(f"{label:>14}" for _, label in STEPS)
    lines = [head]
    totals = {key: 0 for key, _ in STEPS}
    for w in weeks:
        lines.append(f"{w['semaine']:<11}" + "".join(f"{w[key]:>14}" for key, _ in STEPS))
        for key, _ in STEPS:
            totals[key] += int(w[key])
    lines.append(f"{'total':<11}" + "".join(f"{totals[key]:>14}" for key, _ in STEPS))
    base = totals["inscrits"]
    lines.append(
        f"{'% inscrits':<11}" + "".join(f"{pct(totals[key], base):>14}" for key, _ in STEPS)
    )
    return "\n".join(lines)


def stripe_checkout(since: date, key: str | None, opener=urllib.request.urlopen) -> str:
    """Sessions Checkout depuis `since` : ouvertes, payées, abandonnées. Jamais une adresse."""
    if not key:
        return "Stripe : pas de clé de lecture (STRIPE_RESTRICTED_KEY_LIVE), paiement non mesuré."
    start = int(datetime(since.year, since.month, since.day, tzinfo=UTC).timestamp())
    auth = "Basic " + base64.b64encode(f"{key}:".encode()).decode()
    counts = {"complete": 0, "expired": 0, "open": 0}
    after = None
    for _ in range(20):  # 2 000 sessions au plus : bien au-delà du volume attendu
        url = f"https://api.stripe.com/v1/checkout/sessions?limit=100&created[gte]={start}"
        if after:
            url += f"&starting_after={after}"
        try:
            with opener(
                urllib.request.Request(url, headers={"Authorization": auth}), timeout=20
            ) as r:
                page = json.load(r)
        except urllib.error.HTTPError as e:
            return f"Stripe : lecture refusée (HTTP {e.code}), droit Checkout manquant."
        for s in page.get("data", []):
            counts[s.get("status", "open")] = counts.get(s.get("status", "open"), 0) + 1
        if not page.get("has_more") or not page.get("data"):
            break
        after = page["data"][-1]["id"]
    opened = sum(counts.values())
    return (
        f"Stripe Checkout depuis le {since} : {opened} ouvertes · {counts['complete']} payées "
        f"({pct(counts['complete'], opened)}) · {counts['expired']} abandonnées"
        f" · {counts['open']} en cours"
    )


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Entonnoir produit de Kairo (docs/ANALYTICS.md).")
    ap.add_argument("--weeks", type=int, default=12)
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args(argv)

    import db

    since = date.today() - timedelta(weeks=args.weeks)
    funnel = (
        db.get_client().rpc("kairo_funnel", {"p_since": since.isoformat()}).execute().data or {}
    )
    if args.json:
        print(json.dumps(funnel, ensure_ascii=False, indent=2))
        return 0
    print(render(funnel))
    print(stripe_checkout(since, os.environ.get("STRIPE_RESTRICTED_KEY_LIVE")))
    print(
        "Haut de l'entonnoir (visites landing, /login) : Vercel Web Analytics, docs/ANALYTICS.md."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
