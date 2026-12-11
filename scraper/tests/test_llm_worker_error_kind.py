"""Catégorie d'erreur d'un travail d'IA (`llm_job.error_kind`, migration 245) : posée par le worker
à chaque `last_error`, catégorie fermée que l'admin traduit au lieu d'afficher le texte brut."""

from __future__ import annotations

import pytest

import llm_worker
from scoring import routing

KINDS = {"network", "quota", "cap", "unreadable", "access", "interrupted", "unknown"}


@pytest.mark.parametrize(
    "message,kind",
    [
        ("routage refusé : x@example.org → sdk, worker claude-cli", "access"),
        ("type de job réservé au propriétaire (apply_plan)", "access"),
        (routing.NO_SUBSCRIPTION, "access"),
        ("passe interrompue (durée maximale) — reprise plus tard", "interrupted"),
        ("worker arrêté — repris au redémarrage", "interrupted"),
        ("exit 1 après 3 tentatives : httpx.ConnectTimeout: timed out", "network"),
        ("exit 1 : anthropic.APIConnectionError: Connection error.", "network"),
        ("Error code: 529 - overloaded_error", "network"),
        ("Error code: 429 - rate_limit_error", "quota"),
        ("exit 1 : json.decoder.JSONDecodeError: Expecting value: line 1", "unreadable"),
        ("kind inconnu bidule", "unknown"),
        ("exit 2 : ValueError: boom", "unknown"),
    ],
)
def test_le_texte_d_erreur_donne_une_categorie_fermee(message, kind):
    assert llm_worker.error_kind_of(message) == kind
    assert kind in KINDS


class FakeTable:
    def __init__(self, sink: list[dict], refuse: set[str]) -> None:
        self.sink, self.refuse, self.fields = sink, refuse, {}

    def update(self, fields):
        self.fields = fields
        return self

    def eq(self, *_):
        return self

    def execute(self):
        missing = self.refuse & set(self.fields)
        if missing:
            column = missing.pop()
            raise RuntimeError(f"PGRST204 Could not find the '{column}' column of 'llm_job'")
        self.sink.append(self.fields)
        return self


class FakeClient:
    def __init__(self, refuse: set[str] | None = None) -> None:
        self.writes: list[dict] = []
        self.refuse = refuse or set()

    def table(self, _name):
        return FakeTable(self.writes, self.refuse)


@pytest.fixture(autouse=True)
def _column_known(monkeypatch):
    monkeypatch.setattr(llm_worker, "_ERROR_KIND_COLUMN", True)


def test_une_erreur_ecrite_porte_sa_categorie_et_un_succes_l_efface():
    client = FakeClient()
    llm_worker._update(client, "j1", status="failed", last_error="worker arrêté — repris")
    llm_worker._update(client, "j1", status="waiting", last_error="plafond", error_kind="cap")
    llm_worker._update(client, "j1", status="done", last_error=None)
    llm_worker._update(client, "j1", progress={"n": 1})
    assert [w.get("error_kind", "absent") for w in client.writes] == [
        "interrupted",
        "cap",
        None,
        "absent",
    ]


def test_avant_la_245_le_worker_ecrit_sans_la_colonne():
    client = FakeClient(refuse={"error_kind"})
    llm_worker._update(client, "j1", status="failed", last_error="boom")
    llm_worker._update(client, "j1", status="failed", last_error="boom")
    assert client.writes == [
        {"status": "failed", "last_error": "boom"},
        {"status": "failed", "last_error": "boom"},
    ]
    assert llm_worker._ERROR_KIND_COLUMN is False


class FakeQuery(FakeTable):
    def in_(self, *_):
        return self

    def is_(self, *_):
        return self

    def execute(self):
        super().execute()
        return type("R", (), {"data": [self.fields]})()


class FakeQueryClient(FakeClient):
    def table(self, _name):
        return FakeQuery(self.writes, self.refuse)


def test_les_fins_conditionnelles_et_la_capture_portent_aussi_la_categorie():
    client = FakeQueryClient()
    assert llm_worker._done_unless_again(client, "j1", "exit 1 : httpx.ReadTimeout")
    llm_worker._done_unless_again(client, "j1")
    job = {"id": "j2", "user_id": "u", "kind": "capture"}
    llm_worker._fail_capture(client, job, "cap", "plafond global", log=lambda _m: None)
    llm_worker._fail_capture(client, job, "error", "Error code: 429", log=lambda _m: None)
    assert [w["error_kind"] for w in client.writes] == ["network", None, "cap", "quota"]
