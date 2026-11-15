"""Une passe de lecture de la boîte du propriétaire : seuls les messages rattachés à une de ses
candidatures sont lus par le modèle et partent en base ; un message déjà lu ne l'est pas deux
fois ; la passe dit jusqu'où elle est allée. Faux Gmail, faux modèle, fausse base.
"""

from __future__ import annotations

import json
from dataclasses import replace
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
    """Un faux Gmail : `head` rend les seuls en-têtes (comme `format=metadata`), `get` le message
    entier ; `got` garde ceux qui ont été demandés en entier."""

    def __init__(self, messages: list[Message]) -> None:
        self.messages = {
            f"id-{x.message_id}": replace(x, ref=f"id-{x.message_id}") for x in messages
        }
        self.queries: list[str] = []
        self.got: list[str] = []

    def list_ids(self, query: str, limit: int = 200) -> list[str]:
        self.queries.append(query)
        return list(self.messages)

    def head(self, message_id: str) -> Message:
        return replace(self.messages[message_id], text="", links=(), authenticated=None)

    def get(self, message_id: str) -> Message:
        self.got.append(message_id)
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
        if "Quant Trader Intern" in user or "SWE Intern role" in user:  # lu avec son intitulé
            data = {
                "reading": "ack",
                "quote": "We have received your application",
                "employer": "Jane Street",
                "title": "Quant Trader Intern" if "Quant Trader" in user else "SWE Intern",
                "when": None,
                "deadline": None,
                "duration": None,
                "link": None,
            }
        elif "Nordlys" in user:  # une candidature que Kairo ne connaît pas (176)
            rejected = "not be moving forward" in user
            data = {
                "reading": "rejection" if rejected else "ack",
                "quote": "we will not be moving forward with your application"
                if rejected
                else "We have received your application",
                "employer": "Nordlys Capital",
                "title": "Quant Research Intern",
                "when": None,
                "deadline": None,
                "duration": None,
                "link": None,
            }
        elif "coding test" in user:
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

    def order(self, *_a, **_k):
        return self

    def range(self, *_a):
        return self

    def lte(self, col, val):
        self.filters[col] = ("<=", val)
        return self

    def execute(self):
        if self.filters.get("fate") == "pending":  # le rejeu de fin de passe (196)
            return type("R", (), {"data": list(self.db.pending)})()
        keys = self.filters.get("message_key", set())
        rows = [{"message_key": k} for k in self.db.seen if k in keys]
        return type("R", (), {"data": rows})()


class FakeDb:
    def __init__(
        self,
        seen: set[str] | None = None,
        *,
        discovery: bool = True,
        pending: list[dict] | None = None,
        redecide: str = "ok",  # 'ok' | 'missing' (196 absente) | 'fail'
        retry: str = "missing",  # 'ok' | 'missing' (200 absente)
    ):
        self.seen = seen or set()
        self.calls: list[tuple[str, dict]] = []
        self.discovery = discovery
        # Candidatures créées par `mail_discover` : elles entrent dans `mail_candidates`.
        self.created: list[dict] = []
        # Messages en attente d'une preuve ou d'une lecture, et ce que fait `mail_redecide`.
        self.pending = pending or []
        self.redecide = redecide
        self.retry = retry

    def table(self, name):
        assert name == "mail_message"
        return _Query(self, name)

    def rpc(self, name, params=None):
        self.calls.append((name, params or {}))
        data: object = None
        if name in ("mail_retry", "mail_firm_offers") and self.retry == "missing":
            raise RuntimeError("PGRST202 : fonction absente (200 non appliquée)")
        if name in ("mail_offers_of", "mail_discover") and not self.discovery:
            raise RuntimeError("PGRST202 : fonction absente (176 non appliquée)")
        if name == "mail_discover":
            msg = (params or {})["p_msg"]
            app = f"a-found-{len(self.created)}"
            self.created.append(
                {
                    "application_id": app,
                    "status": "applied",
                    "current_step": "sent",
                    "company": msg["found_company"],
                    "title": msg["found_title"],
                    "url": None,
                    "keys": [msg["found_company"].lower()],
                    "last_event_at": None,
                }
            )
            data = [{"id": "m1", "application_id": app, "created_application": app}]
        elif name == "mail_candidates":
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
                *self.created,
            ]
        elif name == "mail_record":
            data = {"fate": "applied"}
        elif name == "mail_redecide":
            if self.redecide == "missing":
                raise RuntimeError("PGRST202 : fonction absente (196 non appliquée)")
            if self.redecide == "fail":
                raise RuntimeError("connexion perdue")
            if self.redecide == "paywall":
                exc = RuntimeError("Abonnement Kairo requis : rien ne se rejoue sans lui.")
                exc.code = "42501"  # comme une APIError de PostgREST
                raise exc
            data = [
                {"id": i["id"], "before": "domain", "fate": "applied", "why": None}
                for i in (params or {})["p_items"]
            ]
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


class Empty(FakeDb):
    """Un compte sans aucune candidature dans Kairo."""

    def rpc(self, name, params=None):
        if name == "mail_candidates" and not self.created:
            self.calls.append((name, params or {}))
            return type("Q", (), {"execute": lambda self: type("R", (), {"data": []})()})()
        return super().rpc(name, params)


def test_sans_la_176_aucune_candidature_aucune_lecture():
    box = FakeBox([REJECT])
    db, model = Empty(discovery=False), FakeModel()
    sync.run(db, box, model, OWNER, since=T0)
    assert box.queries == [] and model.read == []


# ---------------------------------------------------------------------------------------------
# Les candidatures trouvées (176)
# ---------------------------------------------------------------------------------------------

ACK = Message(
    channel="gmail",
    message_id="<ack@greenhouse-mail.io>",
    received_at=T0 + timedelta(minutes=5),
    sender="no-reply@us.greenhouse-mail.io",
    display_name="Nordlys Capital Recruiting",
    subject="Thank you for applying to Nordlys Capital",
    text="Thank you for applying to the Quant Research Intern role at Nordlys Capital. "
    "We have received your application.",
    links=("https://boards.greenhouse.io/nordlys/jobs/4012345",),
    authenticated=True,
)
LATER = Message(
    channel="gmail",
    message_id="<no@greenhouse-mail.io>",
    received_at=T0 + timedelta(days=30),
    sender="no-reply@us.greenhouse-mail.io",
    display_name="Nordlys Capital Recruiting",
    subject="Your application to Nordlys Capital",
    text="Unfortunately we will not be moving forward with your application.",
    links=(),
    authenticated=True,
)


def discovered(db: FakeDb) -> list[dict]:
    return [p["p_msg"] for n, p in db.calls if n == "mail_discover"]


def test_une_candidature_inconnue_est_trouvee_puis_le_message_suivant_s_y_rattache():
    box = FakeBox([ACK, LATER])
    db, model = Empty(), FakeModel()
    report = sync.run(db, box, model, OWNER, since=T0 - timedelta(days=1))
    # Sans candidature, la passe demande aussi les objets qui parlent d'une candidature.
    assert any("subject:application" in q for q in box.queries)
    [sent] = discovered(db)
    assert (sent["found_company"], sent["found_title"]) == (
        "Nordlys Capital",
        "Quant Research Intern",
    )
    assert sent["found_proof"] == "platform" and sent["sure"] is True
    offers = [p for n, p in db.calls if n == "mail_offers_of" and p["p_company"]]
    assert offers[0]["p_links"] == ["https://boards.greenhouse.io/nordlys/jobs/4012345"]
    # La carte née de l'accusé reçoit le refus qui suit (relu dans `mail_candidates`).
    assert [r["application_id"] for r in records(db)] == ["a-found-0"]
    assert (report.found, report.found_sure, report.created) == (1, 1, 1)
    assert len(model.read) == 2


def test_les_messages_qui_ne_parlent_d_aucune_candidature_ne_partent_pas_au_modele():
    db, model = Empty(), FakeModel()
    sync.run(db, FakeBox([NEWS, PRIVATE]), model, OWNER, since=T0)
    assert model.read == [] and discovered(db) == []


def test_un_essai_a_blanc_compte_sans_rien_ecrire():
    db, model = Empty(), FakeModel()
    report = sync.run(db, FakeBox([ACK]), model, OWNER, since=T0, dry_run=True)
    assert discovered(db) == [] and records(db) == []
    assert (report.found, report.found_sure, report.created) == (1, 1, 0)
    assert not [n for n, _ in db.calls if n == "mail_seen"]


class WithLab(Empty):
    """Un compte avec une demande à un labo (211) et la carte d'un programme du même
    établissement, dont l'annonce est sur le même domaine."""

    def rpc(self, name, params=None):
        if name == "mail_candidates":
            self.calls.append((name, params or {}))
            rows = [
                {
                    "application_id": "a-lab",
                    "status": "applied",
                    "current_step": "sent",
                    "company": "MIT",
                    "title": "Stage de recherche — CSAIL",
                    "url": None,
                    "keys": [],
                    "senders": ["ada@csail.mit.edu"],
                },
                {
                    "application_id": "a-msrp",
                    "status": "applied",
                    "current_step": "sent",
                    "company": "MIT",
                    "title": "MIT Summer Research Program",
                    "url": "https://oge.mit.edu/msrp",
                    "keys": ["mit"],
                },
            ]
            return type("Q", (), {"execute": lambda self: type("R", (), {"data": rows})()})()
        return super().rpc(name, params)


def test_la_reponse_d_un_labo_va_a_sa_demande_jamais_a_la_decouverte():
    # Le modèle lit un autre employeur et un autre poste (« Nordlys ») : la réponse reste à la
    # demande — l'adresse saisie l'a désignée — et aucune carte n'est créée (RAPPORT § partie 2).
    reply = m(
        "lab1",
        "ada@csail.mit.edu",
        "Re: Stage de recherche",
        "Thanks for reaching out. I collaborate with Nordlys on this topic.",
        6,
    )
    db, model = WithLab(), FakeModel()
    sync.run(db, FakeBox([reply]), model, OWNER, since=T0)
    assert discovered(db) == []
    assert [r["application_id"] for r in records(db)] == ["a-lab"]


# ---------------------------------------------------------------------------------------------
# Le rattrapage des mois passés (mail_sync.py backfill)
# ---------------------------------------------------------------------------------------------


class WindowBox(FakeBox):
    """Un faux Gmail qui respecte `after:` / `before:` des requêtes."""

    def list_ids(self, query: str, limit: int = 200) -> list[str]:
        self.queries.append(query)
        after = int(query.split("after:", 1)[1].split()[0])
        before = int(query.split("before:", 1)[1].split()[0]) if "before:" in query else 1 << 40
        return [i for i, x in self.messages.items() if after <= x.received_at.timestamp() < before]


def test_le_rattrapage_relit_semaine_par_semaine_et_reprend_ou_il_s_est_arrete(tmp_path):
    import mail_sync

    point = tmp_path / "gmail-backfill.json"
    since = (T0 - timedelta(days=20)).date()
    now = T0 + timedelta(days=40)
    box = WindowBox([ACK, LATER])
    db = Empty()
    report, until, done = mail_sync.backfill(
        db, box, FakeModel(), OWNER, since=since, now=now, limit=1, checkpoint=point
    )
    # Limite d'une lecture : l'accusé est lu, la semaine du refus attend la reprise.
    assert not done and report.read == 1 and len(discovered(db)) == 1
    assert until <= LATER.received_at
    db.seen = {ACK.key}  # en base depuis la première passe
    report, until, done = mail_sync.backfill(
        db, box, FakeModel(), OWNER, since=since, now=now, limit=5, checkpoint=point
    )
    assert done and report.read == 1
    assert [r["application_id"] for r in records(db)] == ["a-found-0"]
    assert len(discovered(db)) == 1  # l'accusé n'est ni relu ni retrouvé une seconde fois
    assert all("before:" in q for q in box.queries)
    # Le curseur des passes régulières n'est pas touché.
    assert not [n for n, _ in db.calls if n == "mail_seen"]


def test_le_rattrapage_part_du_1er_juillet_par_defaut():
    import mail_sync

    assert mail_sync.default_since(T0.date()).isoformat() == "2026-07-01"


# ---------------------------------------------------------------------------------------------
# Un e-mail chez un employeur où une carte existe, mais pour un AUTRE poste (176)
# ---------------------------------------------------------------------------------------------


def jane(mid: str, role: str, minutes: int) -> Message:
    return Message(
        channel="gmail",
        message_id=f"<{mid}@greenhouse-mail.io>",
        received_at=T0 + timedelta(minutes=minutes),
        sender="no-reply@us.greenhouse-mail.io",
        display_name="Jane Street",
        subject="Thank you for applying to Jane Street",
        text=f"Thank you for applying to the {role} role at Jane Street. "
        "We have received your application.",
        links=(),
        authenticated=True,
    )


def test_un_autre_poste_chez_l_employeur_est_trouve_au_lieu_d_etre_colle_a_la_carte():
    db, model = FakeDb(), FakeModel()
    sync.run(db, FakeBox([jane("q1", "Quant Trader Intern", 1)]), model, OWNER, since=T0)
    assert records(db) == []  # pas sur la carte « SWE Intern »
    [sent] = discovered(db)
    assert (sent["found_company"], sent["found_title"]) == ("Jane Street", "Quant Trader Intern")
    assert sent["found_proof"] == "platform"


def test_le_meme_poste_ecrit_autrement_reste_sur_sa_carte():
    class Dated(FakeDb):
        def rpc(self, name, params=None):
            q = super().rpc(name, params)
            if name != "mail_candidates":
                return q
            rows = q.execute().data
            rows[0] = {**rows[0], "title": "SWE Intern 2027"}  # l'année n'est pas dans l'e-mail
            return type("Q", (), {"execute": lambda self: type("R", (), {"data": rows})()})()

    db, model = Dated(), FakeModel()
    sync.run(db, FakeBox([jane("s1", "SWE Intern", 1)]), model, OWNER, since=T0)
    assert discovered(db) == []
    assert [r["application_id"] for r in records(db)] == ["a-jane"]


def test_un_message_que_la_base_refuse_n_arrete_pas_la_passe():
    class Refuses(FakeDb):
        def rpc(self, name, params=None):
            if name == "mail_discover":
                self.calls.append((name, params or {}))
                raise RuntimeError("22023 : refusé")
            return super().rpc(name, params)

    db, model = Refuses(), FakeModel()
    report = sync.run(db, FakeBox([ACK, OA]), model, OWNER, since=T0)
    assert report.failed == 1
    assert [r["reading"] for r in records(db)] == ["assessment"]  # le suivant est lu


def test_une_panne_n_eteint_pas_la_decouverte_en_silence():
    import pytest

    class Down(FakeDb):
        def rpc(self, name, params=None):
            if name == "mail_offers_of":
                raise ConnectionError("base injoignable")
            return super().rpc(name, params)

    with pytest.raises(ConnectionError):
        sync.discovery_on(Down(), OWNER)
    assert sync.discovery_on(FakeDb(discovery=False), OWNER) is False


def test_le_rattrapage_ne_relit_pas_ce_qu_il_a_deja_lu_dans_la_semaine(tmp_path):
    import mail_sync

    point = tmp_path / "gmail-backfill.json"
    since = (T0 - timedelta(days=1)).date()
    now = T0 + timedelta(days=3)
    news = m("x1", "talent@nordlys.com", "Your application", "Our newsletter of the week", 1)
    box = WindowBox([news, ACK])
    model = FakeModel()
    db = Empty()
    _, _, done = mail_sync.backfill(
        db, box, model, OWNER, since=since, now=now, limit=1, checkpoint=point
    )
    assert not done and len(model.read) == 1  # la lettre d'info lue, rien gardé
    model2 = FakeModel()
    _, _, done = mail_sync.backfill(
        db, box, model2, OWNER, since=since, now=now, limit=5, checkpoint=point
    )
    assert done
    assert all("newsletter" not in u for u in model2.read)  # pas relue à la reprise
    assert len(discovered(db)) == 1


# ---------------------------------------------------------------------------------------------
# Le rejeu de fin de passe (196) : un e-mail laissé « domaine inconnu » que les règles
# d'aujourd'hui prouvent reçoit son sort ; jamais la passe n'échoue pour lui.
# ---------------------------------------------------------------------------------------------

WAITING = {
    "id": "m-old",
    "user_id": OWNER,
    "received_at": "2026-10-10T09:00:00+00:00",
    "reading": "rejection",
    "quote": "We have decided not to move forward",
    "sender_domain": "janestreet.com",
    "application_id": "a-jane",
    "found_company": None,
    "why": "domain",
}


def test_le_reessai_de_fin_de_passe_est_allume_par_defaut_et_s_eteint_a_zero(monkeypatch):
    """Décision 3 de Ben du 04/11 (« plus aucun pending silencieux ») : la passe réessaie par
    défaut ; `KAIRO_MAIL_REDECIDE=0` l'éteint (interrupteur d'urgence)."""
    monkeypatch.delenv(sync.REDECIDE_ENV, raising=False)
    db = FakeDb(pending=[WAITING])
    sync.run(db, FakeBox([]), FakeModel(), OWNER, since=T0)
    assert [n for n, _ in db.calls if n == "mail_redecide"]
    monkeypatch.setenv(sync.REDECIDE_ENV, "0")
    db = FakeDb(pending=[WAITING])
    report = sync.run(db, FakeBox([]), FakeModel(), OWNER, since=T0)
    assert report.redecided == 0 and not [
        n for n, _ in db.calls if n in ("mail_redecide", "mail_retry")
    ]


def test_la_passe_rejoue_les_e_mails_que_la_regle_prouve_desormais(monkeypatch):
    monkeypatch.setenv(sync.REDECIDE_ENV, "1")
    db = FakeDb(pending=[WAITING, {**WAITING, "id": "m-hrt", "sender_domain": "hudson.example"}])
    report = sync.run(db, FakeBox([]), FakeModel(), OWNER, since=T0)
    sent = [p for n, p in db.calls if n == "mail_redecide"]
    assert [i["id"] for i in sent[0]["p_items"]] == ["m-old"]  # l'autre n'a pas de preuve
    assert sent[0]["p_items"][0]["proof"] == "official" and sent[0]["p_dry"] is False
    assert report.redecided == 1
    seen = [p for n, p in db.calls if n == "mail_seen"][-1]
    assert seen["p_error"] is None


def test_sans_la_196_le_rejeu_est_saute_en_silence(monkeypatch):
    monkeypatch.setenv(sync.REDECIDE_ENV, "1")
    db = FakeDb(pending=[WAITING], redecide="missing")
    report = sync.run(db, FakeBox([]), FakeModel(), OWNER, since=T0)
    assert report.redecided == 0 and report.error is None


def test_un_rejeu_en_panne_ne_fait_pas_echouer_la_passe(monkeypatch):
    monkeypatch.setenv(sync.REDECIDE_ENV, "1")
    db = FakeDb(pending=[WAITING], redecide="fail")
    report = sync.run(db, FakeBox([REJECT]), FakeModel(), OWNER, since=T0 - timedelta(days=1))
    assert report.recorded == 1 and report.redecided == 0
    assert report.error == "E-mails en attente non rejoués : réessai à la prochaine passe"


def test_un_compte_sans_acces_n_a_rien_a_rejouer_ni_a_dire(monkeypatch):
    monkeypatch.setenv(sync.REDECIDE_ENV, "1")
    db = FakeDb(pending=[WAITING], redecide="paywall")
    report = sync.run(db, FakeBox([]), FakeModel(), OWNER, since=T0)
    assert report.redecided == 0 and report.error is None


def test_un_essai_a_blanc_ne_rejoue_rien(monkeypatch):
    monkeypatch.setenv(sync.REDECIDE_ENV, "1")
    db = FakeDb(pending=[WAITING])
    sync.run(db, FakeBox([]), FakeModel(), OWNER, since=T0, dry_run=True)
    assert not [n for n, _ in db.calls if n == "mail_redecide"]


def test_avant_la_200_la_passe_garde_le_rejeu_de_la_196_sans_erreur(monkeypatch):
    """La 200 pas encore appliquée : ses colonnes manquent (42703) ; la passe ne le dit pas comme
    une panne, elle rejoue comme la 196."""
    monkeypatch.delenv(sync.REDECIDE_ENV, raising=False)

    class NoRetryColumns(FakeDb):
        def table(self, name):
            q = super().table(name)
            original = q.execute

            def execute():
                if "next_try_at" in q.filters:
                    exc = RuntimeError("column mail_message.tries does not exist")
                    exc.code = "42703"
                    raise exc
                return original()

            q.execute = execute
            return q

    db = NoRetryColumns(pending=[WAITING])
    report = sync.run(db, FakeBox([]), FakeModel(), OWNER, since=T0)
    assert [n for n, _ in db.calls if n == "mail_redecide"] and report.error is None
