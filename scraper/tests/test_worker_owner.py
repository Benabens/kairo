"""Le worker reconnaît le propriétaire par la BASE (`kairo_owner_id()`), jamais par ALLOWED_EMAIL :
Railway (`kairo-llm-worker`) n'a pas cette variable. Règle dure : propriétaire → `claude-cli`,
jamais un backend facturé. Aucun réseau (faux client)."""

from __future__ import annotations

from datetime import UTC, datetime
from types import SimpleNamespace

import pytest

import db
import llm_worker
from scoring import routing

OWNER = "owner-1"
OWNER_EMAIL = "ben@example.org"
ALICE = "alice-1"
TODAY = datetime(2026, 12, 15, 9, tzinfo=UTC)


class _Query:
    def __init__(self, rows: list[dict]) -> None:
        self.rows, self.filters = rows, []

    def select(self, *_a):
        return self

    def order(self, *_a, **_k):
        return self

    def eq(self, column, value):
        self.filters.append(lambda r: r.get(column) == value)
        return self

    def in_(self, column, values):
        self.filters.append(lambda r: r.get(column) in values)
        return self

    def range(self, *_a):
        return self

    def limit(self, *_a):
        return self

    def execute(self):
        return SimpleNamespace(data=[r for r in self.rows if all(f(r) for f in self.filters)])


class _Rpc:
    def __init__(self, name: str, owner: str | None, down: bool) -> None:
        self.name, self.owner, self.down = name, owner, down

    def execute(self):
        if self.down:
            raise ConnectionError("402")
        return SimpleNamespace(data=self.owner if self.name == "kairo_owner_id" else [])


def _client(*, owner: str | None = OWNER, down: bool = False):
    pro = {"plan": "pro", "status": "active", "current_period_end": None}
    tables = {
        "profile": [
            {"user_id": OWNER, "onboarded_at": "2026-10-01"},
            {"user_id": ALICE, "onboarded_at": "2026-10-20"},
        ],
        "subscription": [{"user_id": OWNER, **pro}, {"user_id": ALICE, **pro}],
        "kairo_user_activity": [
            {"id": OWNER, "email": OWNER_EMAIL},
            {"id": ALICE, "email": "alice@example.org"},
        ],
        "kairo_users": [
            {"id": OWNER, "email": OWNER_EMAIL},
            {"id": ALICE, "email": "alice@example.org"},
        ],
        "kairo_internal_account": [],
        "llm_job": [],
    }
    return SimpleNamespace(
        table=lambda name: _Query(tables[name]),
        rpc=lambda name, *_a: _Rpc(name, owner, down),
    )


@pytest.fixture(autouse=True)
def _railway(monkeypatch):
    """Comme sur Railway : aucune variable du propriétaire, pas d'app/.env.local, rien d'appris."""
    for key in ("ALLOWED_EMAIL", "OWNER_EMAIL", "KAIRO_OWNER_EMAIL", "KAIRO_USER_EMAIL"):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setattr(routing, "_APP_ENV", routing._APP_ENV.with_name("absent.env"))
    monkeypatch.setattr(routing, "_learned", None)


def test_subscribed_owner_is_never_in_the_daily_rescore_without_allowed_email():
    assert llm_worker.active_accounts(_client(), TODAY) == [ALICE]


def test_a_down_database_skips_the_round_instead_of_scoring_the_owner():
    with pytest.raises(db.DatabaseUnavailable):
        llm_worker.active_accounts(_client(down=True), TODAY)


def test_enqueue_daily_queues_nobody_but_the_other_accounts():
    inserted: list[dict] = []

    class Table(_Query):
        def insert(self, row):
            inserted.append(row)
            return self

    client = _client()
    base = client.table
    client.table = lambda name: Table(base(name).rows) if name == "llm_job" else base(name)
    assert llm_worker.enqueue_daily(client, log=lambda *_: None) == 1
    assert [row["user_id"] for row in inserted] == [ALICE]


def test_the_worker_learns_the_owner_from_the_database():
    assert routing.owner_email() == ""
    assert routing.learn_owner(_client()) == OWNER_EMAIL
    assert routing.owner_email() == OWNER_EMAIL
    # Du coup le routage des jobs voit le propriétaire : jamais un backend facturé.
    assert routing.backend_for(OWNER_EMAIL) == routing.CLI
    assert routing.backend_for("alice@example.org") == routing.SDK


def test_learning_survives_a_database_cut_and_keeps_the_last_known_owner():
    routing.learn_owner(_client(), now=0)
    assert routing.learn_owner(_client(down=True), now=10_000) == OWNER_EMAIL


def test_learning_is_cached_so_the_loop_does_not_query_every_tour():
    calls: list[str] = []
    client = _client()
    rpc = client.rpc
    client.rpc = lambda name, *a: (calls.append(name), rpc(name, *a))[1]
    routing.learn_owner(client, now=0)
    routing.learn_owner(client, now=30)
    assert calls == ["kairo_owner_id"]


def test_env_still_wins_over_what_was_learned(monkeypatch):
    routing.learn_owner(_client())
    monkeypatch.setenv("ALLOWED_EMAIL", "autre@example.org")
    assert routing.owner_email() == "autre@example.org"
