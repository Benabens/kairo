"""Comptes internes (la sentinelle, migration 210, docs/SENTINELLE.md) : jamais notés par l'IA
chaque jour, jamais d'e-mail du jour, même avec un abonnement en cours. Sans la 210 (table
absente), rien ne change pour personne."""

from __future__ import annotations

from datetime import UTC, datetime
from types import SimpleNamespace

import pytest

import alerts
import llm_worker
from scoring import routing

ME = "owner-1"
ALICE = "alice-1"
SENTINEL = "sentinel-1"


class _Missing(Exception):
    code = "PGRST205"


class _Query:
    def __init__(self, rows: list[dict] | Exception) -> None:
        self.rows = rows
        self.filters: list = []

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
        if isinstance(self.rows, Exception):
            raise self.rows
        return SimpleNamespace(data=[r for r in self.rows if all(f(r) for f in self.filters)])


def _client(internal: list[dict] | Exception):
    pro = {"plan": "pro", "status": "active", "current_period_end": None}
    tables = {
        "profile": [
            {
                "id": "p1",
                "user_id": ALICE,
                "onboarded_at": "2026-10-20",
                "alert_email": True,
                "alert_threshold": 70,
            },
            {
                "id": "p2",
                "user_id": SENTINEL,
                "onboarded_at": "2026-11-02",
                "alert_email": True,
                "alert_threshold": 70,
            },
        ],
        "subscription": [{"user_id": ALICE, **pro}, {"user_id": SENTINEL, **pro}],
        "kairo_user_activity": [
            {"id": ALICE, "email": "alice@example.org"},
            {"id": SENTINEL, "email": "abonne@x.resend.app"},
        ],
        "kairo_internal_account": internal,
    }
    # Aucun compte suspendu (migration 241) : la RPC rend une liste vide.
    no_block = SimpleNamespace(execute=lambda: SimpleNamespace(data=[]))
    return SimpleNamespace(
        kairo_user_id=ME, table=lambda name: _Query(tables[name]), rpc=lambda *_a: no_block
    )


@pytest.fixture(autouse=True)
def _owner(monkeypatch):
    monkeypatch.setenv("ALLOWED_EMAIL", "ben@example.org")


def test_the_sentinel_is_never_scored_by_ai_nor_sent_the_daily_email():
    client = _client([{"user_id": SENTINEL}])
    assert routing.internal_users(client) == {SENTINEL}
    assert llm_worker.active_accounts(client, datetime(2026, 11, 2, tzinfo=UTC)) == [ALICE]
    assert [user for user, _ in alerts.asked(client)] == [ALICE]


def test_before_migration_210_nobody_is_internal_and_nothing_changes():
    client = _client(_Missing("Could not find the table 'public.kairo_internal_account' in cache"))
    assert routing.internal_users(client) == set()
    scored = llm_worker.active_accounts(client, datetime(2026, 11, 2, tzinfo=UTC))
    assert sorted(scored) == [ALICE, SENTINEL]


def test_another_failure_reading_internal_accounts_is_not_swallowed():
    client = _client(RuntimeError("canceling statement due to statement timeout"))
    with pytest.raises(RuntimeError, match="timeout"):
        routing.internal_users(client)
