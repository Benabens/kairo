"""Le LaunchAgent du worker du copilote sur le Mac du propriétaire (décision de Ben, 12/10).

Son compte est servi par son abonnement (backend claude-cli), jamais par l'API payante : le
worker doit donc tourner en continu sur son Mac. Ce fichier est installé par Cowork ; ces tests
tiennent ce qu'il promet, sans rien installer.
"""

from __future__ import annotations

import plistlib
import unittest
from pathlib import Path

import copilot_worker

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
        # Les clés sont lues dans Bitwarden par le worker (KAIRO_SECRETS_FROM_BWS, un drapeau) ;
        # seule autre variable : l'identité du propriétaire, qui n'est pas un secret.
        self.assertEqual(
            sorted(self.agent["EnvironmentVariables"]),
            ["ALLOWED_EMAIL", "HOME", "KAIRO_SECRETS_FROM_BWS", "PATH", "PYTHONUNBUFFERED"],
        )

    def test_it_names_the_owner_without_carrying_anyones_address(self) -> None:
        """Incident du 13/10 : lancé depuis un checkout sans `app/.env.local`, le worker ne
        savait pas pour qui il travaillait (RoutingError). Le modèle porte donc la variable
        d'identité — vide de toute adresse : l'installation la remplit (docs/COPILOT.md)."""
        placeholder = self.agent["EnvironmentVariables"]["ALLOWED_EMAIL"]
        self.assertEqual(placeholder, copilot_worker.OWNER_PLACEHOLDER)
        self.assertNotIn("@", PLIST.read_text(encoding="utf-8"))

    def test_the_worker_it_starts_is_in_its_working_directory(self) -> None:
        self.assertTrue(self.agent["WorkingDirectory"].endswith("/scraper"))
        self.assertTrue((PLIST.parent / "copilot_worker.py").is_file())


class OwnerIdentityTests(unittest.TestCase):
    """Ce que le worker du Mac exige avant de servir : savoir qui est le propriétaire."""

    def test_a_known_owner_is_no_problem(self) -> None:
        self.assertIsNone(copilot_worker.owner_identity_problem("ada.martin@example.org"))

    def test_no_address_or_the_unfilled_template_is_said_plainly_with_what_to_do(self) -> None:
        for missing in ("", "   ", copilot_worker.OWNER_PLACEHOLDER, "pas-une-adresse"):
            problem = copilot_worker.owner_identity_problem(missing)
            self.assertIsNotNone(problem, missing)
            self.assertIn("ALLOWED_EMAIL", problem)
            self.assertIn("docs/COPILOT.md", problem)

    def test_the_message_never_prints_an_address(self) -> None:
        # Un journal ne porte jamais d'e-mail : même une valeur refusée n'y est pas recopiée.
        refused = "pas-une-adresse"
        self.assertNotIn(refused, copilot_worker.owner_identity_problem(refused))
