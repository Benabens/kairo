"""Veille des modèles sur Railway SANS jeton GitHub (service cron « kairo-models-watch »).

Même image que le scan (`Dockerfile.cron`, racine `/scraper`), commande de démarrage
`/app/.venv/bin/python models_watch_cron.py`. Le dépôt est privé : sans GH_TOKEN, le service ne
peut ni le cloner ni ouvrir d'issue ou de PR. Il fait donc la seule partie qui ne demande pas
GitHub — `models_watch.py check` sur le code de l'image — et, s'il y a quelque chose à faire,
prévient Ben par e-mail (Resend, gabarit commun des e-mails techniques, `notify/ops.py`).
L'issue ou la PR se crée ensuite d'un clic :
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
import ops_sentry
from notify.ops import Item, Mail, ops_from, ops_mail, railway_button
from notify.render import RESEND_API
from scoring import models

PRICING = "https://platform.claude.com/docs/en/about-claude/pricing"
WORKFLOW = "https://github.com/Benabens/kairo/actions/workflows/models-watch.yml"
NOTE = "Veille des modèles du lundi : service Railway kairo-models-watch, docs/MODELS.md."


def message(decision: models_watch.Decision) -> Mail | None:
    """L'e-mail (gabarit commun des e-mails techniques), ou None quand il n'y a rien à faire."""
    if decision.action == "issue":
        return ops_mail(
            decision.issue_title,
            title="Un nouveau modèle attend son prix",
            why=(
                f"L'API Models d'Anthropic annonce {decision.candidate}, plus récent que "
                f"{decision.current} (modèle par défaut de la notation), mais il n'a pas de prix "
                "dans scraper/scoring/models.py."
            ),
            items=[
                Item(
                    "À faire",
                    (
                        "Lire sa ligne sur la page des prix d'Anthropic.",
                        "L'ajouter à la table MODELS de scraper/scoring/models.py, puis fusionner.",
                    ),
                )
            ],
            paragraphs=[
                "Tant que ce n'est pas fait, rien ne change. La veille suivante te redira "
                "quand l'évaluation peut tourner."
            ],
            button=("Ouvrir la page des prix", PRICING),
            note=NOTE,
        )
    if decision.action == "evaluate":
        return ops_mail(
            f"{decision.pr_title} ?",
            title="Un modèle plus récent peut être évalué",
            why=(
                f"{decision.candidate} est plus récent que {decision.current} dans la même "
                "ligne et son prix est connu."
            ),
            items=[
                Item(
                    "Pour lancer l'évaluation et ouvrir la PR de bascule",
                    ("gh workflow run models-watch.yml (dépôt Benabens/kairo)",),
                )
            ],
            paragraphs=["Rien ne bascule tant que la PR n'est pas fusionnée."],
            button=("Ouvrir le workflow", WORKFLOW),
            note=NOTE,
        )
    return None


def failure(why: str) -> Mail:
    return ops_mail(
        "Échec : veille des modèles",
        title="La veille des modèles a échoué",
        why=why,
        button=railway_button(),
        note=NOTE,
    )


def send(mail: Mail) -> None:
    key, to = os.environ.get("RESEND_API_KEY"), os.environ.get("KAIRO_ALERT_TO")
    if not (key and to):
        print(f"Pas de RESEND_API_KEY / KAIRO_ALERT_TO : « {mail.subject} » au journal seulement.")
        return
    r = httpx.post(
        RESEND_API,
        headers={"Authorization": f"Bearer {key}"},
        json={
            "from": ops_from(),
            "to": [to],
            "subject": mail.subject,
            "text": mail.text,
            "html": mail.html,
        },
        timeout=30,
    )
    print(f"E-mail « {mail.subject} » : Resend {r.status_code}")
    r.raise_for_status()


def main() -> int:
    ops_sentry.init(os.environ.get("RAILWAY_SERVICE_NAME") or "kairo-models-watch")
    try:
        return _main()
    finally:
        ops_sentry.flush()


def _main() -> int:
    if not os.environ.get("ANTHROPIC_API_KEY"):
        print("✗ ANTHROPIC_API_KEY absente : veille impossible", file=sys.stderr)
        send(failure("La clé ANTHROPIC_API_KEY est absente du service kairo-models-watch."))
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
        send(mail)
        return 0
    except Exception as err:  # noqa: BLE001 — tout échec doit prévenir
        print(f"✗ veille des modèles : {err!r}", file=sys.stderr)
        if ops_sentry.active():
            import sentry_sdk

            sentry_sdk.capture_exception(err)
        with contextlib.suppress(Exception):
            send(failure(f"La veille du lundi n'a pas abouti : {type(err).__name__}."))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
