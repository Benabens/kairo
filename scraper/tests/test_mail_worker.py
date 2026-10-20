"""Le job `mail_classify` (migration 156) dans le worker de la file : mêmes règles que tout job
d'IA — le propriétaire sur son abonnement, un autre compte sur l'API, quota du plan vérifié
AVANT l'appel, usage compté — et un message arrivé pendant la lecture relance le job."""

from __future__ import annotations

import os
from unittest import mock

import pytest

import llm_worker
from mail import resend
from mail.sync import Report
from scoring import llm, plans, routing
from tests.fakes import FakeDb

OWNER = "owner@example.com"
EXT = "client@example.com"


class Model(llm.LLMClient):
    def __init__(self, billed: bool):
        super().__init__(model="claude-haiku-5-5")
        self.billed, self.name = billed, ("sdk" if billed else "claude-cli")


@pytest.fixture
def world():
    with mock.patch.dict(os.environ, {"ALLOWED_EMAIL": OWNER, "KAIRO_SPEND_CAP_USD": "50"}):
        store = {
            "kairo_users": [{"id": "u1", "email": EXT}, {"id": "u0", "email": OWNER}],
            "subscription": [{"user_id": "u1", "plan": plans.PRO, "status": "active"}],
            "llm_quota": [],
            "llm_usage": [],
            "llm_job": [],
        }
        db = FakeDb(store)
        db.rpcs = {"mail_inbound_pending": lambda p: [{"resend_id": "m1"}, {"resend_id": "m2"}]}
        yield db, store


def job(store, user="u1", backend=routing.SDK, **extra) -> dict:
    row = {
        "id": f"j{len(store['llm_job'])}",
        "user_id": user,
        "kind": "mail_classify",
        "payload": {"reason": "mail_inbound"},
        "backend": backend,
        "status": "queued",
        "attempts": 0,
        **extra,
    }
    store["llm_job"].append(row)
    return row


def run(db, row, model, backend=None):
    email = OWNER if row["user_id"] == "u0" else EXT
    wanted = routing.SDK if model.billed else routing.CLI
    with mock.patch.object(
        routing, "resolve_for_user", return_value=routing.Route(email, wanted, model, [])
    ):
        return llm_worker.run_job(db, row, backend or wanted, log=lambda _m: None)


def test_un_autre_compte_est_lu_sur_l_api_et_compte(world, monkeypatch):
    db, store = world
    calls = []

    def fake_run_user(sb, model, user_id, **_k):
        calls.append(user_id)
        model.stats.calls, model.stats.input_tokens, model.stats.output_tokens = 2, 4000, 200
        return Report(read=2, recorded=2)

    monkeypatch.setattr(resend, "run_user", fake_run_user)
    row = job(store)
    assert run(db, row, Model(billed=True)) == "done"
    assert calls == ["u1"] and row["status"] == "done"
    (usage,) = store["llm_usage"]
    assert (usage["kind"], usage["items"], usage["backend"]) == ("mail_classify", 2, "sdk")


def test_le_quota_du_plan_est_verifie_avant_tout_appel(world, monkeypatch):
    db, store = world
    store["llm_usage"] += [
        {
            "user_id": "u1",
            "kind": "mail_classify",
            "items": 1,
            "cost_usd": 0.0,
            "created_at": __import__("datetime")
            .datetime.now(__import__("datetime").UTC)
            .replace(day=1, hour=0, minute=0, second=1)
            .isoformat(),
        }
        for _ in range(plans.LIMITS[plans.PRO]["mail_reads_per_month"])
    ]
    monkeypatch.setattr(
        resend, "run_user", lambda *a, **k: pytest.fail("aucune lecture au-delà du quota")
    )
    row = job(store)
    assert run(db, row, Model(billed=True)) == "waiting"
    assert row["status"] == "waiting" and row["run_after"]


def test_le_proprietaire_est_lu_par_son_abonnement_jamais_par_l_api(world, monkeypatch):
    db, store = world
    monkeypatch.setattr(resend, "run_user", lambda *a, **k: Report(read=1, recorded=1))
    row = job(store, user="u0", backend=routing.CLI)
    assert run(db, row, Model(billed=False)) == "done"
    assert store["llm_usage"] == []
    # Le job d'un compte public pris par le worker du Mac : refusé.
    row = job(store, user="u1", backend=routing.SDK)
    assert run(db, row, Model(billed=False), backend=routing.CLI) == "failed"


def test_un_message_arrive_pendant_la_lecture_relance_le_job(world, monkeypatch):
    db, store = world

    def arrives_meanwhile(*_a, **_k):
        store["llm_job"][0]["payload"]["again"] = True
        return Report(read=1)

    monkeypatch.setattr(resend, "run_user", arrives_meanwhile)
    row = job(store)
    assert run(db, row, Model(billed=True)) == "waiting"
    assert row["status"] == "queued" and "again" not in row["payload"]


def test_le_menage_du_courrier_est_une_passe_de_tous_les_comptes(world):
    db, _ = world
    logs: list[str] = []
    db.rpcs["mail_purge"] = lambda p: 3 if p == {} else pytest.fail("durée : celle de la base")
    llm_worker.purge_mail(db, log=logs.append)  # mail_inbound_purge absente (156) : rien ne casse
    assert logs == ["  · ménage du courrier (mail_purge) : 3 ligne(s) effacée(s)"]
