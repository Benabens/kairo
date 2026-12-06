"""Le classement planifié (`rerank.py --all`) ne recalcule que les comptes qui ont accès à Kairo
(même règle que `kairo_has_access()`) : un compte sans abonnement ne voit rien, recalculer ses
lectures ne faisait que relire le catalogue (egress, docs/egress.md)."""

from __future__ import annotations

from types import SimpleNamespace

import pytest

import rerank

OWNER, PAYING, LAPSED = "owner-id", "paying-id", "lapsed-id"


class Config:
    def __init__(self, paywall: bool | None) -> None:
        self.paywall = paywall

    def table(self, name: str) -> Config:
        assert name == "kairo_config"
        return self

    def select(self, _cols: str) -> Config:
        return self

    def limit(self, _n: int) -> Config:
        return self

    def execute(self) -> SimpleNamespace:
        if self.paywall is None:
            raise RuntimeError("column kairo_config.paywall does not exist")
        return SimpleNamespace(data=[{"paywall": self.paywall}])


@pytest.fixture(autouse=True)
def accounts(monkeypatch):
    profiles = [
        {"id": 1, "user_id": OWNER},
        {"id": 2, "user_id": PAYING},
        {"id": 3, "user_id": LAPSED},
    ]
    monkeypatch.setattr(rerank, "_pages", lambda _query: profiles)
    monkeypatch.setattr(rerank.db, "owner_id", lambda _client: OWNER)
    asked: list[set[str]] = []

    def subscribed(_client, user_ids):
        asked.append(set(user_ids))
        return {PAYING} & set(user_ids)

    monkeypatch.setattr(rerank.routing, "subscribed_users", subscribed)
    monkeypatch.setattr(rerank.routing, "blocked_users", lambda _client: frozenset())
    return asked


def test_paywall_on_only_the_owner_and_the_subscribers(accounts) -> None:
    assert rerank.accounts_to_rerank(Config(True)) == [OWNER, PAYING]
    assert accounts == [{PAYING, LAPSED}]  # le propriétaire n'a pas besoin d'abonnement


@pytest.mark.parametrize("paywall", [False, None])
def test_paywall_off_or_unknown_every_account(accounts, paywall) -> None:
    assert rerank.accounts_to_rerank(Config(paywall)) == [OWNER, PAYING, LAPSED]
    assert accounts == []


@pytest.mark.parametrize("paywall", [True, False])
def test_a_suspended_account_is_never_reranked(accounts, monkeypatch, paywall) -> None:
    monkeypatch.setattr(rerank.routing, "blocked_users", lambda _client: frozenset({PAYING, LAPSED}))
    assert rerank.accounts_to_rerank(Config(paywall)) == [OWNER]


@pytest.mark.parametrize(
    ("facts", "moved", "reread"), [(0, (0, 0), False), (3, (0, 0), True), (0, (1, 0), True)]
)
def test_the_season_pass_rereads_accounts_only_when_the_catalogue_moved(
    monkeypatch, facts, moved, reread
) -> None:
    """`--if-changed` (passe saison) : aucune annonce relue, aucun doublon déplacé → les
    lectures des comptes (tout le catalogue de chacun) ne sont pas relues."""
    seen: list[str] = []
    monkeypatch.setattr(rerank, "refresh_facts", lambda *_a, **_k: facts)
    monkeypatch.setattr(rerank, "refresh_duplicates", lambda *_a, **_k: moved)
    monkeypatch.setattr(rerank, "rerank_account", lambda _c, uid, **_k: seen.append(uid) or 0)
    report = rerank.run(
        object(),
        [OWNER],
        dry_run=False,
        if_changed=True,
        client_for=lambda _u: object(),
        log=lambda _m: None,
    )
    assert (seen == [OWNER]) is reread
    assert (OWNER in report.accounts) is reread


def test_without_the_flag_accounts_are_always_reread(monkeypatch) -> None:
    seen: list[str] = []
    monkeypatch.setattr(rerank, "refresh_facts", lambda *_a, **_k: 0)
    monkeypatch.setattr(rerank, "refresh_duplicates", lambda *_a, **_k: (0, 0))
    monkeypatch.setattr(rerank, "rerank_account", lambda _c, uid, **_k: seen.append(uid) or 0)
    rerank.run(
        object(), [OWNER], dry_run=False, client_for=lambda _u: object(), log=lambda _m: None
    )
    assert seen == [OWNER]
