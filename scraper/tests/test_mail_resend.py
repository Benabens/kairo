"""L'adresse de suivi (migration 156) : le worker relit chez Resend chaque message annoncé par le
webhook — la base n'en a que l'identifiant — puis le lit comme un message de la boîte Gmail.

Aucun réseau : l'API Resend (GET /emails/receiving/{id}, forme documentée) est simulée.
"""

from __future__ import annotations

import json

import httpx

from mail import resend
from scoring import llm
from scoring.backends import Completion

KEY = "re_test_key"


def received(**over) -> dict:
    return {
        "object": "email",
        "id": "4ef9a417-02e9-4d39-ad75-9611e0fcc33c",
        "to": ["0123456789abcdef0123456789abcdef@suivi.kairocareer.app"],
        "from": "Optiver Recruiting <careers@optiver.com>",
        "created_at": "2026-10-20T08:00:00.000Z",
        "subject": "Your application to Optiver",
        "html": "<p>Unfortunately we will not be moving forward with your application.</p>",
        "text": None,
        "headers": {"message-id": "<abc@optiver.com>"},
        "message_id": "<abc@optiver.com>",
        "authentication": {"spf": "fail", "dkim": "pass", "dmarc": "pass"},
        "attachments": [],
        **over,
    }


def test_un_message_recu_par_resend_devient_un_message_a_lire():
    m = resend.message_of(received())
    assert (m.channel, m.sender, m.display_name) == (
        "forward",
        "careers@optiver.com",
        "Optiver Recruiting",
    )
    assert "not be moving forward" in m.text
    assert m.message_id == "<abc@optiver.com>"
    assert m.authenticated is True
    assert m.received_at.isoformat() == "2026-10-20T08:00:00+00:00"


def test_l_authentification_est_celle_que_resend_a_constatee():
    assert resend.message_of(received(authentication={"dmarc": "fail"})).authenticated is False
    assert resend.message_of(received(authentication={"dmarc": "gray"})).authenticated is None
    assert resend.message_of(received(authentication=None)).authenticated is None


class FakeModel(llm.LLMClient):
    def __init__(self):
        super().__init__(model="claude-haiku-5-5")
        self.read = 0

    def _call(self, system, user, max_out, schema):
        self.read += 1
        return Completion(
            text=json.dumps(
                {
                    "reading": "rejection",
                    "quote": "we will not be moving forward with your application",
                    "when": None,
                    "deadline": None,
                    "duration": None,
                    "link": None,
                }
            )
        )


class FakeDb:
    def __init__(self, pending: list[str]):
        self.pending = pending
        self.calls: list[tuple[str, dict]] = []

    def table(self, _name):
        db = self

        class Q:
            def select(self, *_a):
                return self

            def eq(self, *_a):
                return self

            def in_(self, *_a):
                return self

            def execute(self):
                return type("R", (), {"data": []})()

        del db
        return Q()

    def rpc(self, name, params=None):
        self.calls.append((name, params or {}))
        data: object = None
        if name == "mail_inbound_pending":
            data = [{"resend_id": i, "received_at": "2026-10-20T08:00:00Z"} for i in self.pending]
        elif name == "mail_candidates":
            data = [
                {
                    "application_id": "a-opt",
                    "status": "applied",
                    "company": "Optiver",
                    "title": "Intern",
                    "url": None,
                    "keys": ["optiver"],
                    "last_event_at": None,
                }
            ]
        return type("Q", (), {"execute": lambda self: type("R", (), {"data": data})()})()


def test_la_passe_d_un_compte_lit_puis_vide_sa_file():
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        rid = request.url.path.rsplit("/", 1)[-1]
        if rid == "gone-1":
            return httpx.Response(404, json={"name": "not_found"})
        return httpx.Response(200, json=received(id=rid, message_id=f"<{rid}@optiver.com>"))

    db, model = FakeDb(["m-1", "gone-1"]), FakeModel()
    http = httpx.Client(transport=httpx.MockTransport(handler))
    report = resend.run_user(db, model, "user-1", http=http, api_key=KEY)
    assert model.read == 1 and report.recorded == 1
    assert all(r.url.host == "api.resend.com" and r.method == "GET" for r in seen)
    assert all(r.headers["authorization"] == f"Bearer {KEY}" for r in seen)
    record = [p for n, p in db.calls if n == "mail_record"][0]["p_msg"]
    assert record["channel"] == "forward" and record["sender_domain"] == "optiver.com"
    done = [p for n, p in db.calls if n == "mail_inbound_done"][0]
    assert done == {"p_user": "user-1", "p_ids": ["m-1", "gone-1"]}
    seen_rpc = [p for n, p in db.calls if n == "mail_seen"][0]
    assert seen_rpc["p_channel"] == "forward"


def test_sans_cle_resend_rien_n_est_lu():
    db = FakeDb(["m-1"])
    report = resend.run_user(db, FakeModel(), "user-1", http=httpx.Client(), api_key="")
    assert report.error == "Lecture des messages reçus non configurée"
    assert not [n for n, _ in db.calls if n in ("mail_record", "mail_inbound_done")]
