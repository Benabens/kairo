"""« Connecter Gmail » (migration 177) côté worker : le jeton scellé se descelle seulement pour
SON compte et avec la clé du worker ; une lecture = la passe régulière, puis le rattrapage dans
la même limite de lectures, qui reprend au job suivant ; une autorisation retirée est dite en
clair à Courrier, sans exception. Faux Gmail, faux modèle, fausse base ; aucun réseau.
"""

from __future__ import annotations

import base64
import os
from datetime import UTC, date, datetime, timedelta
from unittest import mock

import pytest

from apply import sealed
from mail import connect, gmail
from tests.test_mail_sync import ACK, LATER, OWNER, T0, Empty, FakeModel, WindowBox, discovered

KEY = base64.b64encode(bytes(range(32))).decode()
OTHER_KEY = base64.b64encode(bytes(range(1, 33))).decode()


def sealed_token(
    user: str = OWNER, key: str = KEY, scope: str = gmail.SCOPE, use: str = connect.TOKEN_USE
) -> str:
    return sealed.seal(
        {"use": use, "refresh_token": "1//jeton-de-test", "scope": scope},
        user,
        sealed.load_key(key),
    )


def account(**over) -> connect.Account:
    row = {
        "user_id": OWNER,
        "token_sealed": sealed_token(),
        "connected_at": T0 + timedelta(days=60),
        "backfill_since": (T0 - timedelta(days=3)).date(),
        **over,
    }
    return connect.Account(**row)


class Db(Empty):
    """La fausse base des passes, plus ce que la 177 ajoute : le curseur et la progression."""

    def __init__(self, cursor: datetime | None = None, **kw):
        super().__init__(**kw)
        self.cursor = cursor
        self.progress: list[dict] = []

    def table(self, name):
        if name != "mail_source":
            return super().table(name)
        rows = [{"cursor_at": self.cursor.isoformat()}] if self.cursor else []
        q = type("Q", (), {})()
        q.select = q.eq = lambda *a, **k: q
        q.execute = lambda: type("R", (), {"data": rows})()
        return q

    def rpc(self, name, params=None):
        if name == "mail_gmail_progress":
            self.progress.append(params or {})
            self.calls.append((name, params or {}))
            return type("Q", (), {"execute": lambda s: type("R", (), {"data": None})()})()
        return super().rpc(name, params)


def test_le_client_web_et_la_cle_sont_ceux_du_worker():
    with pytest.raises(gmail.AuthError, match="non configurée"):
        connect.web_client({})
    assert connect.web_client({connect.CLIENT_ID_ENV: "id", connect.CLIENT_SECRET_ENV: "s"}) == {
        "client_id": "id",
        "client_secret": "s",
    }


def test_un_seul_email_est_reserve_et_envoye_par_incident():
    class IncidentDb:
        def rpc(self, name, params):
            assert (name, params) == ("mail_gmail_incident_claim", {"p_user": OWNER})
            claim = {"email": "person@example.test", "incident": "2026-11-07T10:00:00Z"}
            result = type("R", (), {"data": claim})()
            return type("Q", (), {"execute": lambda _self: result})()

    sent = []

    class Response:
        def raise_for_status(self):
            return None

    def post(url, **kwargs):
        sent.append((url, kwargs))
        return Response()

    with mock.patch.dict(os.environ, {"RESEND_API_KEY": "re_test"}):
        assert connect.notify_reconnect(IncidentDb(), OWNER, post=post)
    assert len(sent) == 1
    assert sent[0][1]["json"]["to"] == ["person@example.test"]
    body = sent[0][1]["json"]
    assert body["subject"] == "Reconnecte Gmail à Kairo"
    assert "https://app.kairocareer.app/courrier" in body["text"]
    assert 'href="https://app.kairocareer.app/courrier"' in body["html"]
    assert "{{" not in body["html"]


def test_le_jeton_ne_se_descelle_que_pour_son_compte_et_avec_sa_cle():
    key = sealed.load_key(KEY)
    assert connect.token_of(account(), key)["refresh_token"] == "1//jeton-de-test"
    # Recopié sur la ligne d'un autre compte, ou lu avec une autre clé : illisible.
    with pytest.raises(gmail.AuthError, match="reconnecte"):
        connect.token_of(account(user_id="11111111-1111-4111-8111-111111111111"), key)
    with pytest.raises(gmail.AuthError, match="reconnecte"):
        connect.token_of(account(), sealed.load_key(OTHER_KEY))
    # L'état d'une autorisation (même clé, même compte) ne se lit jamais comme un jeton.
    with pytest.raises(gmail.AuthError, match="reconnecte"):
        connect.token_of(account(token_sealed=sealed_token(use="gmail_oauth")), key)
    # Un jeton qui donnerait plus que la lecture est refusé.
    wide = account(token_sealed=sealed_token(scope=gmail.SCOPE + " https://mail.google.com/"))
    with pytest.raises(gmail.AuthError, match="lecture seule"):
        connect.token_of(wide, key)


def test_une_lecture_fait_la_passe_puis_le_rattrapage_jusqu_a_la_premiere_passe():
    db, model = Db(), FakeModel()
    box = WindowBox([ACK, LATER])
    # Connectée 60 jours après T0 : la première passe a lu les 14 derniers jours ; le
    # rattrapage, depuis 3 jours avant T0, s'arrête là où elle a commencé.
    out = connect.run_account(db, model, account(), now=T0 + timedelta(days=60), box=box)
    assert out.error is None and not out.more
    assert len(discovered(db)) == 1  # l'accusé, trouvé par le rattrapage
    last = db.progress[-1]
    # La base additionne : chaque semaine finie porte ses propres lectures.
    assert last["p_done"] is True and sum(p.get("p_found", 0) for p in db.progress) == 1
    assert last["p_until"].startswith((T0 + timedelta(days=46)).date().isoformat())
    seen = [p for n, p in db.calls if n == "mail_seen"]
    assert len(seen) == 1  # la passe régulière note sa lecture ; le rattrapage non


def test_un_rattrapage_coupe_par_la_limite_reprend_au_job_suivant():
    db = Db()
    box = WindowBox([ACK, LATER])
    now = T0 + timedelta(days=60)
    out = connect.run_account(db, FakeModel(), account(), now=now, box=box, limit=1)
    assert out.more and out.read == 1
    stopped = db.progress[-1]
    assert stopped["p_done"] is False
    # Le job suivant repart de là, sans relire ce qui l'a été.
    again = account(
        backfill_until=datetime.fromisoformat(stopped["p_until"]),
        backfill_seen=tuple(stopped["p_seen"]),
    )
    db.seen = {ACK.key}
    out = connect.run_account(db, FakeModel(), again, now=now, box=box, limit=5)
    assert not out.more and db.progress[-1]["p_done"] is True


def test_une_autorisation_retiree_est_dite_en_clair_sans_exception():
    class Revoked(WindowBox):
        def list_ids(self, query, limit=200):
            raise gmail.AuthError("autorisation Gmail refusée")

    db = Db()
    out = connect.run_account(
        db, FakeModel(), account(), now=T0 + timedelta(days=60), box=Revoked([])
    )
    assert out.error == connect.RECONNECT
    assert db.progress[-1]["p_error"] == connect.RECONNECT
    assert [p["p_error"] for n, p in db.calls if n == "mail_seen"] == [connect.RECONNECT]


def test_sans_cle_ni_client_le_worker_le_dit_sans_lire():
    db = Db()
    out = connect.run_account(db, FakeModel(), account(), now=datetime.now(UTC))
    assert out.error in (connect.UNCONFIGURED, connect.RECONNECT)
    assert db.progress[-1]["p_error"] == out.error
    assert discovered(db) == []


def test_un_compte_sans_rattrapage_ne_lit_que_la_passe():
    db = Db(cursor=T0)
    out = connect.run_account(
        db,
        FakeModel(),
        account(backfill_done_at=T0, backfill_since=date(2026, 7, 1)),
        now=T0 + timedelta(days=60),
        box=WindowBox([ACK, LATER]),
    )
    assert out.backfill is None and not out.more
    assert db.progress == []


# Scellés par l'app (app/src/lib/mail-gmail-server.ts, nonce fixe) avec la clé 00 01 … 1f : le
# jeton se descelle tel quel dans le worker ; l'état d'une autorisation, jamais comme un jeton.
FROM_APP = (
    "v1.yMnKy8zNzs_Q0dLT.aloTvuC-nlMcY2vRdWOFNtql3YcrW88JmcxWjrP_icXu_0nJ4noIkBCXMNPAZDvP8MZsz6pq"
    "mH98dCP00Ts0EqWQyWtEOFapo4Y-CY7zn6VhBPFHVswIATCN3YmeYhk4UQQMwie41x1oWwmGUrghkL2jYMdNw73dpCK3cUI"
)
STATE_FROM_APP = (
    "v1.yMnKy8zNzs_Q0dLT.aloEo_buwRFYHmzKf3KONtqln4ooSd1XiIsBw738yoCg00XH52tCiB7dMsLCfmeJusM5gqZ7"
    "1W3USVvwefSqysBiohYqq2tI"
)


def test_temoin_un_jeton_scelle_par_l_app_se_descelle_dans_le_worker():
    key = sealed.load_key(KEY)
    assert connect.token_of(account(token_sealed=FROM_APP), key)["refresh_token"] == "1//0g-temoin"
    with pytest.raises(gmail.AuthError):
        connect.token_of(account(token_sealed=STATE_FROM_APP), key)


class RevokeDb:
    """La file `mail_gmail_revoke` (177), en mémoire."""

    def __init__(self, rows: list[dict]):
        self.rows = rows

    def table(self, name):
        assert name == "mail_gmail_revoke"
        db, q = self, type("Q", (), {})()
        q.select = q.limit = lambda *a, **k: q
        q.delete = lambda: q

        def eq(col, val):
            db.rows = [r for r in db.rows if r[col] != val]
            return q

        q.eq = eq
        q.execute = lambda: type("R", (), {"data": list(db.rows)})()
        return q


class Http:
    def __init__(self):
        self.posts: list[dict] = []

    def post(self, url, data=None):
        assert url == connect.REVOKE_URL
        self.posts.append(data or {})


def test_les_jetons_des_boites_deconnectees_sont_revoques_puis_effaces():
    db = RevokeDb(
        [
            {"id": "r1", "user_id": OWNER, "token_sealed": sealed_token()},
            {"id": "r2", "user_id": OWNER, "token_sealed": "v1.illisible.illisible"},
            {"id": "r3", "user_id": OWNER, "token_sealed": sealed_token(use="gmail_oauth")},
        ]
    )
    http = Http()
    assert connect.revoke_pending(db, http=http, key=sealed.load_key(KEY)) == 3
    assert http.posts == [{"token": "1//jeton-de-test"}]  # seul un vrai jeton part chez Google
    assert db.rows == []  # tout est effacé, rien ne reste
