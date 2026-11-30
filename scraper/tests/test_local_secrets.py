"""Clés lues dans Bitwarden par les workers du Mac : projets kairo puis perso, jamais cortex."""

from __future__ import annotations

import json
import os
from types import SimpleNamespace

import pytest

import local_secrets

KAIRO, PERSO = local_secrets.PROJECTS
CORTEX = "abb5b554-dbbb-4ed4-b466-b50a01685bc5"


@pytest.fixture
def fresh(monkeypatch, tmp_path):
    monkeypatch.setattr(local_secrets, "_loaded", False)
    monkeypatch.setenv("KAIRO_SECRETS_FROM_BWS", "1")
    fake_bws = tmp_path / "bws"
    fake_bws.write_text("")
    monkeypatch.setattr(local_secrets, "BWS", fake_bws)
    for key in ("SUPABASE_URL", "GITHUB_TOKEN", "ONLY_CORTEX", "ALREADY"):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("ALREADY", "local")
    return monkeypatch


def test_only_kairo_then_perso_keys_are_loaded_never_cortex(fresh) -> None:
    items = [
        {"key": "SUPABASE_URL", "value": "cortex-db", "projectId": CORTEX},
        {"key": "SUPABASE_URL", "value": "perso-db", "projectId": PERSO},
        {"key": "SUPABASE_URL", "value": "kairo-db", "projectId": KAIRO},
        {"key": "GITHUB_TOKEN", "value": "gh", "projectId": PERSO},
        {"key": "ONLY_CORTEX", "value": "x", "projectId": CORTEX},
        {"key": "ALREADY", "value": "bws", "projectId": KAIRO},
    ]

    def run(*_a, **_k):
        return SimpleNamespace(stdout=json.dumps(items))

    added = local_secrets.load(run=run, token=lambda: "t")
    assert added == ["GITHUB_TOKEN", "SUPABASE_URL"]
    assert os.environ["SUPABASE_URL"] == "kairo-db"
    assert "ONLY_CORTEX" not in os.environ
    assert os.environ["ALREADY"] == "local"  # l'environnement déjà posé gagne
