"""Le LaunchAgent du worker du copilote sur le Mac du propriétaire (décision de Ben, 12/10).

Son compte est servi par son abonnement (backend claude-cli), jamais par l'API payante : le
worker doit donc tourner en continu sur son Mac. Ce fichier est installé par Cowork ; ces tests
tiennent ce qu'il promet, sans rien installer.
"""

from __future__ import annotations

import plistlib
import unittest
from pathlib import Path

PLIST = Path(__file__).resolve().parents[1] / "com.ben.kairo-copilot-worker.plist"


class LaunchAgentTests(unittest.TestCase):
    def setUp(self) -> None:
        self.agent = plistlib.loads(PLIST.read_bytes())

    def test_it_runs_the_owner_worker_on_his_subscription_never_the_billed_backend(self) -> None:
        args = self.agent["ProgramArguments"]
        self.assertEqual(args[-3:], ["copilot_worker.py", "--backend", "claude-cli"])
        self.assertNotIn("sdk", args)
        # En continu : pas « une passe puis sortie ».
        self.assertNotIn("--once", args)

    def test_it_is_restarted_when_it_stops_without_spinning(self) -> None:
        self.assertIs(self.agent["KeepAlive"], True)
        self.assertIs(self.agent["RunAtLoad"], True)
        self.assertGreaterEqual(self.agent["ThrottleInterval"], 10)

    def test_its_log_is_where_the_other_kairo_agents_write(self) -> None:
        for key in ("StandardOutPath", "StandardErrorPath"):
            self.assertIn("/Library/Logs/kairo/copilot-worker.", self.agent[key])
        # Écrit ligne à ligne : un journal qui reste dans le tampon ne dit rien d'une panne.
        self.assertEqual(self.agent["EnvironmentVariables"]["PYTHONUNBUFFERED"], "1")

    def test_it_carries_no_secret(self) -> None:
        # Les clés restent dans le `.env` du dépôt (ignoré par git), lu par le worker.
        self.assertEqual(
            sorted(self.agent["EnvironmentVariables"]), ["HOME", "PATH", "PYTHONUNBUFFERED"]
        )

    def test_the_worker_it_starts_is_in_its_working_directory(self) -> None:
        self.assertTrue(self.agent["WorkingDirectory"].endswith("/scraper"))
        self.assertTrue((PLIST.parent / "copilot_worker.py").is_file())
