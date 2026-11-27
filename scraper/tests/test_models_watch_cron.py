"""Veille sans jeton GitHub (Railway) : l'e-mail dit quoi faire, rien quand rien n'est neuf,
et un échec prévient. Aucun appel réel."""

from __future__ import annotations

import os
import unittest
from unittest import mock

import models_watch
import models_watch_cron as cron


class MessageTests(unittest.TestCase):
    def test_nothing_new_no_mail(self) -> None:
        d = models_watch.Decision(action="none", current="claude-haiku-5-5")
        self.assertIsNone(cron.message(d))

    def test_unknown_price_asks_for_price(self) -> None:
        d = models_watch.Decision(
            action="issue", current="claude-haiku-5-5", candidate="claude-haiku-6"
        )
        mail = cron.message(d)
        self.assertIn("claude-haiku-6", mail.subject)
        self.assertIn("prix", mail.text)
        self.assertIn(cron.PRICING, mail.html)
        self.assertNotIn("{{", mail.html)

    def test_known_price_points_to_workflow(self) -> None:
        d = models_watch.Decision(
            action="evaluate", current="claude-haiku-5-5", candidate="claude-haiku-6"
        )
        mail = cron.message(d)
        self.assertIn("Passer à claude-haiku-6", mail.subject)
        self.assertIn("gh workflow run models-watch.yml", mail.text)
        self.assertIn("gh workflow run models-watch.yml", mail.html)


class MainTests(unittest.TestCase):
    def test_no_key_fails_and_alerts(self) -> None:
        with (
            mock.patch.dict(os.environ, {"ANTHROPIC_API_KEY": ""}),
            mock.patch.object(cron, "send") as send,
        ):
            self.assertEqual(cron.main(), 1)
        send.assert_called_once()

    def test_api_error_fails_and_alerts(self) -> None:
        with (
            mock.patch.dict(os.environ, {"ANTHROPIC_API_KEY": "x"}),
            mock.patch.object(models_watch, "list_models", side_effect=RuntimeError("401")),
            mock.patch.object(cron, "send") as send,
        ):
            self.assertEqual(cron.main(), 1)
        mail = send.call_args.args[0]
        self.assertEqual(mail.subject, "Échec : veille des modèles")
        self.assertIn("RuntimeError", mail.text)
        self.assertIn("Ouvrir les journaux Railway", mail.html)

    def test_nothing_new_exits_zero_without_mail(self) -> None:
        none = models_watch.Decision(action="none", current="m", reason="à jour")
        with (
            mock.patch.dict(os.environ, {"ANTHROPIC_API_KEY": "x"}),
            mock.patch.object(models_watch, "list_models", return_value=[]),
            mock.patch.object(models_watch, "decide", return_value=none),
            mock.patch.object(cron, "send") as send,
        ):
            self.assertEqual(cron.main(), 0)
        send.assert_not_called()


if __name__ == "__main__":
    unittest.main()
