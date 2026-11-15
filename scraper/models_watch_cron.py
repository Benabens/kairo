"""Veille des modèles sur Railway SANS jeton GitHub (service cron « kairo-models-watch »).

Même image que le scan (`Dockerfile.cron`, racine `/scraper`), commande de démarrage
`/app/.venv/bin/python models_watch_cron.py`. Le dépôt est privé : sans GH_TOKEN, le service ne
peut ni le cloner ni ouvrir d'issue ou de PR. Il fait donc la seule partie qui ne demande pas
GitHub — `models_watch.py check` sur le code de l'image — et, s'il y a quelque chose à faire,
prévient Ben par e-mail (Resend). L'issue ou la PR se crée ensuite d'un clic :
`gh workflow run models-watch.yml` (secours GitHub Actions, quelques minutes seulement quand
un modèle sort). Rien de neuf : sortie 0, une ligne au journal. Échec : e-mail d'alerte, sortie 1.

Avec un GH_TOKEN un jour : repasser le service sur `scripts/cron` (docs/CRONS.md).
"""

from __future__ import annotations

import contextlib
import os
import sys

import httpx

import models_watch
from scoring import models

RESEND_URL = "https://api.resend.com/emails"


def message(decision: models_watch.Decision) -> tuple[str, str] | None:
    """(objet, texte) de l'e-mail, ou None quand il n'y a rien à faire."""
    if decision.action == "issue":
        subject = f"Kairo : {decision.issue_title}"
        body = (
            f"L'API Models d'Anthropic annonce {decision.candidate}, plus récent que "
            f"{decision.current} (modèle par défaut de la notation), mais il n'a pas de prix "
            "dans scraper/scoring/models.py.\n\n"
            "À faire : lire sa ligne sur https://platform.claude.com/docs/en/about-claude/pricing, "
            "l'ajouter à la table MODELS, fusionner. La veille suivante te redira quand "
            "l'évaluation peut tourner.\n\nTant que ce n'est pas fait, rien ne change."
        )
    elif decision.action == "evaluate":
        subject = f"Kairo : {decision.pr_title} ?"
        body = (
            f"{decision.candidate} est plus récent que {decision.current} dans la même ligne et "
            "son prix est connu.\n\n"
            "Pour lancer l'évaluation et ouvrir la PR de bascule : "
            "gh workflow run models-watch.yml (dépôt Benabens/kairo).\n"
            "Rien ne bascule tant que la PR n'est pas fusionnée."
        )
    else:
        return None
    return subject, body + "\n\n— veille des modèles (Railway, kairo-models-watch, docs/MODELS.md)"


def send(subject: str, text: str) -> None:
    key, to = os.environ.get("RESEND_API_KEY"), os.environ.get("KAIRO_ALERT_TO")
    if not (key and to):
        print(f"Pas de RESEND_API_KEY / KAIRO_ALERT_TO : « {subject} » au journal seulement.")
        return
    r = httpx.post(
        RESEND_URL,
        headers={"Authorization": f"Bearer {key}"},
        json={
            "from": os.environ.get("KAIRO_ALERT_FROM") or "Kairo <onboarding@resend.dev>",
            "to": [to],
            "subject": subject,
            "text": text,
        },
        timeout=30,
    )
    print(f"E-mail « {subject} » : Resend {r.status_code}")
    r.raise_for_status()


def main() -> int:
    if not os.environ.get("ANTHROPIC_API_KEY"):
        print("✗ ANTHROPIC_API_KEY absente : veille impossible", file=sys.stderr)
        send(
            "Kairo : la veille des modèles a échoué",
            "ANTHROPIC_API_KEY absente sur kairo-models-watch.",
        )
        return 1
    try:
        import anthropic

        decision = models_watch.decide(
            models.DEFAULT_MODEL, models_watch.list_models(anthropic.Anthropic())
        )
        print(f"Modèle par défaut : {decision.current} — {decision.reason}.")
        mail = message(decision)
        if mail is None:
            print("Rien à proposer.")
            return 0
        send(*mail)
        return 0
    except Exception as err:  # noqa: BLE001 — tout échec doit prévenir
        print(f"✗ veille des modèles : {err!r}", file=sys.stderr)
        with contextlib.suppress(Exception):
            send(
                "Kairo : la veille des modèles a échoué",
                f"La veille du lundi n'a pas abouti : {type(err).__name__}. "
                "Journal : Railway, projet kairo, service kairo-models-watch.",
            )
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
