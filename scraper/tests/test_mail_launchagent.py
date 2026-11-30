"""Le LaunchAgent du suivi des e-mails et le script qu'il lance : le propriétaire seul, son
abonnement, aucun secret dans le plist."""

from __future__ import annotations

import plistlib
from pathlib import Path

import pytest

import mail_sync

PLIST = Path(__file__).resolve().parents[1] / "com.ben.kairo-mail-sync.plist"


def test_une_passe_toutes_les_quinze_minutes_sur_l_abonnement():
    agent = plistlib.loads(PLIST.read_bytes())
    assert agent["ProgramArguments"][-2:] == ["mail_sync.py", "run"]
    assert "sdk" not in agent["ProgramArguments"]
    assert agent["StartInterval"] == 900
    for key in ("StandardOutPath", "StandardErrorPath"):
        assert "/Library/Logs/kairo/mail-sync." in agent[key]
    assert sorted(agent["EnvironmentVariables"]) == [
        "ALLOWED_EMAIL",
        "HOME",
        "KAIRO_SECRETS_FROM_BWS",
        "PATH",
        "PYTHONUNBUFFERED",
    ]
    # L'adresse est posée à l'installation : le plist du dépôt n'en contient aucune.
    assert "@" not in PLIST.read_text()


def test_la_boite_n_est_lue_que_pour_le_proprietaire(monkeypatch):
    monkeypatch.setenv("ALLOWED_EMAIL", "owner@example.com")
    monkeypatch.setenv("KAIRO_USER_EMAIL", "someone@example.com")
    with pytest.raises(SystemExit, match="propriétaire"):
        mail_sync.main(["run"])
    monkeypatch.delenv("KAIRO_USER_EMAIL")
    monkeypatch.setenv("ALLOWED_EMAIL", "")
    monkeypatch.setattr("scoring.routing._APP_ENV", Path("/nonexistent"))
    with pytest.raises(SystemExit, match="ALLOWED_EMAIL"):
        mail_sync.main(["run"])
