"""Enfilement des lectures du propriétaire sans ALLOWED_EMAIL (Railway ne l'a pas).

Le propriétaire est connu de la BASE (`kairo_owner_id()`, migration 030) : le scan quotidien
(`kairo-scan`) enfile `research_read`, `apply_policy_read` et les jobs de `llm_enqueue.py`
pour lui, sur son abonnement (`claude-cli`), sans variable d'environnement. Aucun réseau."""

from __future__ import annotations

import sys
from types import SimpleNamespace

import pytest

import apply_policy
import db
import llm_enqueue
import research_programs
from scoring import jobs, routing

OWNER = "11111111-1111-1111-1111-111111111111"


class FakeClient:
    """Faux client Supabase : seule la RPC `kairo_owner_id` répond."""

    def __init__(self, owner: str | None = OWNER, down: bool = False) -> None:
        self.owner, self.down = owner, down

    def rpc(self, name: str):
        assert name == "kairo_owner_id"
        return self

    def execute(self):
        if self.down:
            raise ConnectionError("402")
        return SimpleNamespace(data=self.owner)


@pytest.fixture
def store(monkeypatch):
    """Sans ALLOWED_EMAIL (ni app/.env.local) ; file de jobs en mémoire."""
    for key in ("ALLOWED_EMAIL", "OWNER_EMAIL", "KAIRO_OWNER_EMAIL", "KAIRO_USER_EMAIL"):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setattr(routing, "_APP_ENV", routing._APP_ENV.with_name("absent.env"))
    memory = jobs.MemoryJobStore()
    monkeypatch.setattr(jobs, "SupabaseJobStore", lambda _client: memory)
    monkeypatch.setattr(llm_enqueue, "SupabaseJobStore", lambda _client: memory)
    return memory


def use_client(monkeypatch, client: FakeClient) -> None:
    monkeypatch.setattr(db, "get_client", lambda *a, **k: client)


def test_research_programs_enqueue_for_owner_without_env(store, monkeypatch, capsys):
    use_client(monkeypatch, FakeClient())
    monkeypatch.setattr(research_programs, "fetch_pending", lambda _c: [{"id": "p1"}])
    assert research_programs.cmd_enqueue(SimpleNamespace()) == 0
    job = store.find_open(OWNER, "research_read")
    assert job is not None and job.backend == routing.CLI
    assert "enfilée" in capsys.readouterr().out


def test_apply_policy_enqueue_for_owner_without_env(store, monkeypatch, capsys):
    use_client(monkeypatch, FakeClient())
    assert apply_policy.cmd_enqueue(SimpleNamespace()) == 0
    job = store.find_open(OWNER, "apply_policy_read")
    assert job is not None and job.backend == routing.CLI
    assert "enfilée" in capsys.readouterr().out


def test_llm_enqueue_for_owner_without_env(store, monkeypatch, capsys):
    use_client(monkeypatch, FakeClient())
    monkeypatch.setattr(sys, "argv", ["llm_enqueue.py", "deadlines"])
    llm_enqueue.main()
    job = store.find_open(OWNER, "deadlines")
    assert job is not None and job.backend == routing.CLI
    assert "enfilé" in capsys.readouterr().out


def test_llm_enqueue_other_account_keeps_its_backend(store, monkeypatch):
    other = "22222222-2222-2222-2222-222222222222"
    use_client(monkeypatch, FakeClient())
    monkeypatch.setattr(routing, "user_id_for", lambda _c, email: other)
    monkeypatch.setattr(sys, "argv", ["llm_enqueue.py", "deadlines", "--user", "x@example.com"])
    llm_enqueue.main()
    job = store.find_open(other, "deadlines")
    assert job is not None and job.backend == routing.SDK
    assert store.find_open(OWNER, "deadlines") is None


@pytest.mark.parametrize(
    "run",
    [
        lambda: research_programs.cmd_enqueue(SimpleNamespace()),
        lambda: apply_policy.cmd_enqueue(SimpleNamespace()),
        lambda: _llm_enqueue_main(),
    ],
    ids=["research_programs", "apply_policy", "llm_enqueue"],
)
def test_database_down_skips_with_exit_zero(store, monkeypatch, capsys, run):
    use_client(monkeypatch, FakeClient(down=True))
    monkeypatch.setattr(research_programs, "fetch_pending", lambda _c: [{"id": "p1"}])
    assert run() in (0, None)
    assert "base indisponible" in capsys.readouterr().out
    assert not store.jobs


def _llm_enqueue_main() -> None:
    sys.argv = ["llm_enqueue.py", "deadlines"]
    llm_enqueue.main()


@pytest.mark.parametrize(
    "run",
    [
        lambda: research_programs.cmd_enqueue(SimpleNamespace()),
        lambda: apply_policy.cmd_enqueue(SimpleNamespace()),
    ],
    ids=["research_programs", "apply_policy"],
)
def test_unknown_owner_skips(store, monkeypatch, capsys, run):
    use_client(monkeypatch, FakeClient(owner=None))
    monkeypatch.setattr(research_programs, "fetch_pending", lambda _c: [{"id": "p1"}])
    assert run() == 0
    assert "propriétaire inconnu" in capsys.readouterr().out
