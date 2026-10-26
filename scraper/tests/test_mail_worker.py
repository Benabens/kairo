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


# ---------------------------------------------------------------------------------------------
# La boîte Gmail connectée (migration 177) : job `mail_gmail`
# ---------------------------------------------------------------------------------------------


def gmail_job(store, user="u1", backend=routing.SDK, **extra) -> dict:
    return job(store, user=user, backend=backend, kind="mail_gmail", payload={}, **extra)


def test_une_boite_deconnectee_ou_sans_acces_ne_lit_rien(world, monkeypatch):
    from mail import connect

    db, store = world
    monkeypatch.setattr(connect, "account_of", lambda sb, user: None)
    monkeypatch.setattr(
        connect, "run_account", lambda *a, **k: pytest.fail("aucune lecture sans boîte")
    )
    row = gmail_job(store)
    assert run(db, row, Model(billed=True)) == "done"
    assert store["llm_usage"] == []


def test_un_rattrapage_pas_fini_relance_le_job_et_compte_les_lectures(world, monkeypatch):
    from mail import connect

    db, store = world
    acct = object()
    monkeypatch.setattr(connect, "account_of", lambda sb, user: acct)

    def fake_run(sb, model, account, **_k):
        assert account is acct
        model.stats.calls, model.stats.input_tokens, model.stats.output_tokens = 3, 6000, 300
        return connect.Outcome(report=Report(read=3), more=True)

    monkeypatch.setattr(connect, "run_account", fake_run)
    row = gmail_job(store)
    assert run(db, row, Model(billed=True)) == "waiting"
    assert row["status"] == "waiting" and row["run_after"]
    (usage,) = store["llm_usage"]
    assert usage["kind"] == "mail_gmail"


def test_gmail_qui_limite_le_debit_remet_le_job_en_attente_sans_echec(world, monkeypatch):
    """Bug du 22/10 : un refus de débit faisait échouer le job neuf fois de suite. Il repart
    maintenant plus tard, compteur d'essais à zéro, avec la raison en clair."""
    from datetime import datetime, timedelta

    from mail import connect, gmail

    db, store = world
    monkeypatch.setattr(connect, "account_of", lambda sb, user: object())
    throttled = Report(read=2, stopped=True, throttled=True, error=gmail.RATE_LIMITED)
    monkeypatch.setattr(
        connect,
        "run_account",
        lambda *a, **k: connect.Outcome(
            report=throttled, error=gmail.RATE_LIMITED, retry_after=timedelta(minutes=15)
        ),
    )
    row = gmail_job(store, attempts=4)
    before = llm_worker.now()
    assert run(db, row, Model(billed=True)) == "waiting"
    assert row["status"] == "waiting" and row["attempts"] == 0
    assert row["last_error"] == gmail.RATE_LIMITED
    wait = datetime.fromisoformat(row["run_after"]) - before
    assert timedelta(minutes=14) < wait < timedelta(minutes=16)


def test_le_compte_du_proprietaire_n_est_jamais_lu_par_le_worker_de_l_api(world, monkeypatch):
    from mail import connect

    db, store = world
    monkeypatch.setattr(
        connect, "run_account", lambda *a, **k: pytest.fail("jamais sur l'API pour Ben")
    )
    row = gmail_job(store, user="u0", backend=routing.CLI)
    assert run(db, row, Model(billed=True), backend=routing.SDK) == "failed"


def test_une_boite_n_est_jamais_lue_au_dela_du_quota_du_plan(world, monkeypatch):
    from datetime import UTC, datetime

    from mail import connect

    db, store = world
    limit = plans.limits_for(plans.PRO, None)["mail_reads_per_month"]
    store["llm_usage"].append(
        {
            "user_id": "u1",
            "kind": "mail_classify",  # l'adresse de suivi partage le même quota
            "items": limit - 10,
            "usd": 0.0,
            "created_at": datetime.now(UTC).isoformat(),
        }
    )
    monkeypatch.setattr(connect, "account_of", lambda sb, user: object())
    seen = {}

    def fake_run(sb, model, account, *, limit, **_k):
        seen["limit"] = limit
        return connect.Outcome(report=Report(read=0))

    monkeypatch.setattr(connect, "run_account", fake_run)
    assert run(db, gmail_job(store), Model(billed=True)) == "done"
    assert seen["limit"] == 10
