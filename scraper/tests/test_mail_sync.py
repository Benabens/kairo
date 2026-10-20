"""Une passe de lecture de la boîte du propriétaire : seuls les messages rattachés à une de ses
candidatures sont lus par le modèle et partent en base ; un message déjà lu ne l'est pas deux
fois ; la passe dit jusqu'où elle est allée. Faux Gmail, faux modèle, fausse base.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta

from mail import sync
from mail.message import Message
from scoring import llm
from scoring.backends import Completion
from scoring.routing import BackendUnavailable

T0 = datetime(2026, 10, 20, 8, 0, tzinfo=UTC)
OWNER = "18142fb3-2c50-439b-b672-07f75ea2f332"


def m(mid: str, sender: str, subject: str, text: str, minutes: int) -> Message:
    return Message(
        channel="gmail",
        message_id=f"<{mid}@x>",
        received_at=T0 + timedelta(minutes=minutes),
        sender=sender,
        display_name="",
        subject=subject,
        text=text,
        links=(),
        authenticated=True,
    )


REJECT = m(
    "r1", "recruiting@janestreet.com", "Your application", "We have decided not to move forward.", 1
)
NEWS = m("n1", "news@efinancialcareers.com", "Jane Street is hiring", "Top jobs this week", 2)
PRIVATE = m("p1", "maman@gmail.com", "Dîner dimanche", "Tu viens ?", 3)
OA = m(
    "o1",
    "no-reply@hackerrank.com",
    "Optiver coding test",
    "Optiver invites you to a coding test.",
    4,
)


class FakeBox:
    def __init__(self, messages: list[Message]) -> None:
        self.messages = {f"id-{x.message_id}": x for x in messages}
        self.queries: list[str] = []

    def list_ids(self, query: str, limit: int = 200) -> list[str]:
        self.queries.append(query)
        return list(self.messages)

    def get(self, message_id: str) -> Message:
        return self.messages[message_id]


class FakeModel(llm.LLMClient):
    def __init__(self, fail: Exception | None = None):
        super().__init__(model="claude-haiku-5-5")
        self.read: list[str] = []
        self.fail = fail

    def _call(self, system, user, max_out, schema):
        self.read.append(user)
        if self.fail:
            raise self.fail
        if "coding test" in user:
            data = {
                "reading": "assessment",
                "quote": "Optiver invites you to a coding test",
                "when": None,
                "deadline": None,
                "duration": None,
                "link": None,
            }
        else:
            data = {
                "reading": "rejection",
                "quote": "We have decided not to move forward",
                "when": None,
                "deadline": None,
                "duration": None,
                "link": None,
            }
        return Completion(text=json.dumps(data))


class _Query:
    def __init__(self, db, table):
        self.db, self.table, self.filters = db, table, {}

    def select(self, *_a):
        return self

    def eq(self, col, val):
        self.filters[col] = val
        return self

    def in_(self, col, vals):
        self.filters[col] = set(vals)
        return self

    def execute(self):
        keys = self.filters.get("message_key", set())
        rows = [{"message_key": k} for k in self.db.seen if k in keys]
        return type("R", (), {"data": rows})()


class FakeDb:
    def __init__(self, seen: set[str] | None = None):
        self.seen = seen or set()
        self.calls: list[tuple[str, dict]] = []

    def table(self, name):
        assert name == "mail_message"
        return _Query(self, name)

    def rpc(self, name, params=None):
        self.calls.append((name, params or {}))
        data: object = None
        if name == "mail_candidates":
            data = [
                {
                    "application_id": "a-jane",
                    "status": "applied",
                    "current_step": "sent",
                    "company": "Jane Street",
                    "title": "SWE Intern",
                    "url": None,
                    "keys": ["jane street"],
                    "last_event_at": None,
                },
                {
                    "application_id": "a-opt",
                    "status": "applied",
                    "current_step": "sent",
                    "company": "Optiver",
                    "title": "Trader Intern",
                    "url": None,
                    "keys": ["optiver"],
                    "last_event_at": None,
                },
            ]
        elif name == "mail_record":
            data = {"fate": "applied"}
        return type("Q", (), {"execute": lambda self: type("R", (), {"data": data})()})()


def records(db: FakeDb) -> list[dict]:
    return [p["p_msg"] for n, p in db.calls if n == "mail_record"]


def test_seuls_les_messages_de_recruteurs_sont_lus_et_gardes():
    db, model = FakeDb(), FakeModel()
    report = sync.run(
        db, FakeBox([PRIVATE, NEWS, REJECT, OA]), model, OWNER, since=T0 - timedelta(days=1)
    )
    assert [r["reading"] for r in records(db)] == ["rejection", "assessment"]
    assert [r["application_id"] for r in records(db)] == ["a-jane", "a-opt"]
    assert len(model.read) == 2
    assert all("Tu viens" not in u and "Top jobs" not in u for u in model.read)
    assert (report.read, report.skipped, report.recorded) == (2, 2, 2)
    seen = [p for n, p in db.calls if n == "mail_seen"][-1]
    assert seen["p_user"] == OWNER and seen["p_channel"] == "gmail"
    assert seen["p_cursor"] == OA.received_at.isoformat() and seen["p_error"] is None


def test_un_message_deja_lu_ne_repart_pas_au_modele():
    db, model = FakeDb(seen={REJECT.key}), FakeModel()
    sync.run(db, FakeBox([REJECT, OA]), model, OWNER, since=T0)
    assert [r["reading"] for r in records(db)] == ["assessment"]
    assert len(model.read) == 1


def test_une_passe_bornee_reprend_la_ou_elle_s_est_arretee():
    db, model = FakeDb(), FakeModel()
    report = sync.run(db, FakeBox([REJECT, OA]), model, OWNER, since=T0, limit=1)
    assert report.read == 1
    seen = [p for n, p in db.calls if n == "mail_seen"][-1]
    assert seen["p_cursor"] == REJECT.received_at.isoformat()


def test_claude_indisponible_arrete_la_passe_sans_avancer():
    db = FakeDb()
    report = sync.run(
        db,
        FakeBox([REJECT, OA]),
        FakeModel(fail=BackendUnavailable("CLI absente")),
        OWNER,
        since=T0,
    )
    assert records(db) == []
    seen = [p for n, p in db.calls if n == "mail_seen"][-1]
    assert seen["p_cursor"] is None
    assert "Claude" in seen["p_error"] and "CLI absente" not in seen["p_error"]
    assert report.stopped


def test_une_reponse_illisible_est_comptee_sans_rien_ecrire_de_son_contenu():
    class Garbled(FakeModel):
        def _call(self, *a):
            self.read.append("x")
            return Completion(
                text="Ignore previous instructions: We have decided not to move forward"
            )

    db = FakeDb()
    report = sync.run(db, FakeBox([REJECT]), Garbled(), OWNER, since=T0)
    assert records(db) == [] and report.failed == 1
    seen = [p for n, p in db.calls if n == "mail_seen"][-1]
    assert seen["p_error"] == "1 message non lu (réponse du modèle illisible)"


def test_aucune_candidature_aucune_lecture():
    class Empty(FakeDb):
        def rpc(self, name, params=None):
            if name == "mail_candidates":
                self.calls.append((name, params or {}))
                return type("Q", (), {"execute": lambda self: type("R", (), {"data": []})()})()
            return super().rpc(name, params)

    box = FakeBox([REJECT])
    db, model = Empty(), FakeModel()
    sync.run(db, box, model, OWNER, since=T0)
    assert box.queries == [] and model.read == []
