"""Le débit de Gmail (bug de prod du 22/10 : le job `mail_gmail` de Ben a échoué 9 fois sur un 403
« Units per minute per user ») : un budget d'unités par boîte, l'attente puis la reprise sur un
refus de débit, le tri sur les en-têtes avant le message entier, et l'arrêt propre d'une passe
quand Google refuse encore.

Aucun test ne touche le réseau : les refus de Google sont rejoués depuis
`tests/fixtures/gmail/` (provenance dans son README), l'horloge et les attentes sont fausses.
"""

from __future__ import annotations

import json
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest

from mail import connect, found, gmail, sync
from mail.attach import Candidate, attach, could_attach
from mail.message import Message
from tests.test_mail_connect import Db, account
from tests.test_mail_gmail import api_message
from tests.test_mail_sync import (
    ACK,
    LATER,
    NEWS,
    OA,
    OWNER,
    PRIVATE,
    REJECT,
    T0,
    FakeBox,
    FakeDb,
    FakeModel,
    WindowBox,
    m,
)

FIX = Path(__file__).parent / "fixtures" / "gmail"
GOOGLE_LIMIT = 6000  # unités par minute, par compte et par projet (page de Google du 16/10/2026)
JITTER = 0.25


def recorded(name: str) -> httpx.Response:
    data = json.loads((FIX / f"{name}.json").read_text(encoding="utf-8"))
    return httpx.Response(data["status"], headers=data["headers"], json=data["body"])


class Clock:
    """Une horloge qui n'avance que par les attentes : chaque appel est instantané (le pire cas
    pour le débit)."""

    def __init__(self) -> None:
        self.t = 0.0
        self.sleeps: list[float] = []

    def __call__(self) -> float:
        return self.t

    def sleep(self, seconds: float) -> None:
        self.sleeps.append(round(seconds, 6))
        self.t += seconds


def mailbox(gmail_answer) -> tuple[gmail.Mailbox, Clock, list[tuple[float, httpx.Request]]]:
    """Une vraie `Mailbox` sur une fausse API : `gmail_answer(request)` répond pour Gmail."""
    clock = Clock()
    sent: list[tuple[float, httpx.Request]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "oauth2.googleapis.com":
            return httpx.Response(200, json={"access_token": "ya29.t", "expires_in": 3599})
        sent.append((clock.t, request))
        return gmail_answer(request)

    box = gmail.Mailbox(
        token={"refresh_token": "1//r"},
        client={"client_id": "c", "client_secret": "s"},
        http=httpx.Client(transport=httpx.MockTransport(handler)),
        budget=gmail.Budget(clock=clock, sleep=clock.sleep),
        jitter=lambda: JITTER,
    )
    return box, clock, sent


def answers(*responses):
    """Rejoue les réponses dans l'ordre, puis la dernière indéfiniment (une réponse neuve à
    chaque appel)."""
    queue = list(responses)

    def answer(_request):
        r = queue.pop(0) if len(queue) > 1 else queue[0]
        if callable(r):
            return r()
        return httpx.Response(r.status_code, headers=r.headers, content=r.content)

    return answer


def ok():
    return httpx.Response(200, json=api_message())


# ---------------------------------------------------------------------------------------------
# Refus de débit : attendre, puis reprendre
# ---------------------------------------------------------------------------------------------


def test_le_refus_de_quota_du_22_10_attend_puis_reprend_sans_reconnecter():
    box, clock, sent = mailbox(
        answers(recorded("quota-403-units-per-minute"), recorded("quota-403-units-per-minute"), ok)
    )
    got = box.get("m1")
    assert got.message_id == "<CAF123@mail.janestreet.com>"
    # Attente exponentielle avec gigue : 1 s, puis 2 s (+ gigue) ; jamais AuthError.
    assert clock.sleeps == [1 + JITTER, 2 + JITTER]
    assert len(sent) == 3 and box.throttled == 2
    assert box.usage()["calls"] == {"full": 3}


def test_un_403_de_debit_par_compte_est_un_debit_aussi():
    box, clock, _ = mailbox(answers(recorded("rate-403-user"), ok))
    box.get("m1")
    assert clock.sleeps == [1 + JITTER] and box.throttled == 1


def test_un_429_suit_son_retry_after():
    box, clock, _ = mailbox(answers(recorded("rate-429-retry-after"), ok))
    box.get("m1")
    assert clock.sleeps == [7 + JITTER]


@pytest.mark.parametrize("name", ["permissions-403", "daily-403"])
def test_un_403_qui_n_est_pas_un_debit_garde_son_sens(name):
    box, clock, sent = mailbox(answers(recorded(name)))
    with pytest.raises(httpx.HTTPStatusError) as err:
        box.get("m1")
    assert err.value.response.status_code == 403
    assert len(sent) == 1 and clock.sleeps == [] and box.throttled == 0


def test_google_qui_refuse_encore_arrete_en_le_disant_apres_deux_minutes():
    box, clock, sent = mailbox(answers(recorded("quota-403-units-per-minute")))
    with pytest.raises(gmail.RateLimited, match="débit"):
        box.get("m1")
    assert not isinstance(gmail.RateLimited(), gmail.AuthError)
    assert len(sent) == gmail.RETRIES + 1
    assert clock.sleeps == [2.0**i + JITTER for i in range(gmail.RETRIES)]
    assert 120 < clock.t < 140


def test_une_panne_passagere_de_google_est_reprise_puis_dite_comme_avant():
    box, clock, _ = mailbox(answers(httpx.Response(503), ok))
    box.get("m1")
    assert clock.sleeps == [1 + JITTER] and box.throttled == 0
    box, _, _ = mailbox(answers(httpx.Response(503)))
    with pytest.raises(httpx.HTTPStatusError):
        box.get("m1")


def test_retry_after_en_date_http_ou_absurde_reste_borne():
    past = httpx.Response(429, headers={"retry-after": "Wed, 21 Oct 2015 07:28:00 GMT"})
    assert gmail.retry_after(past) == 0.0
    assert gmail.retry_after(httpx.Response(429, headers={"retry-after": "86400"})) == 120.0
    assert gmail.retry_after(httpx.Response(429, headers={"retry-after": "soon"})) is None
    assert gmail.retry_after(httpx.Response(429)) is None


# ---------------------------------------------------------------------------------------------
# Le budget d'unités
# ---------------------------------------------------------------------------------------------


def cost(r: httpx.Request) -> int:
    if r.url.path.endswith("/messages"):
        return gmail.UNITS["list"]
    return gmail.UNITS["metadata" if r.url.params.get("format") == "metadata" else "full"]


def _worst_minute(sent: list[tuple[float, httpx.Request]]) -> int:
    """Le plus d'unités envoyées sur une même minute (fenêtre glissante)."""
    worst, total, first = 0, 0, 0
    for t, r in sent:
        total += cost(r)
        while sent[first][0] <= t - 60:
            total -= cost(sent[first][1])
            first += 1
        worst = max(worst, total)
    return worst


def test_le_budget_ne_depasse_jamais_la_minute_de_google():
    box, clock, sent = mailbox(lambda _r: ok())
    for i in range(300):  # 18 000 unités d'un coup, ce qui a fait tomber la passe du 22/10
        box.get(f"m{i}")
    assert box.units == 300 * gmail.UNITS["full"]
    assert _worst_minute(sent) <= gmail.BURST + gmail.UNITS_PER_MINUTE < GOOGLE_LIMIT
    # Le temps que ça prend, sans un seul refus : (18 000 − 600) / 80 unités par seconde.
    assert clock.t == pytest.approx((18000 - gmail.BURST) / (gmail.UNITS_PER_MINUTE / 60))
    assert box.throttled == 0


def test_un_refus_vide_le_seau():
    c = Clock()
    budget = gmail.Budget(clock=c, sleep=c.sleep)
    budget.take(60)
    assert c.sleeps == []
    budget.drain()
    budget.take(60)
    assert c.sleeps == [pytest.approx(60 / (gmail.UNITS_PER_MINUTE / 60))]


def test_les_en_tetes_coutent_20_unites_et_ne_demandent_que_le_tri():
    def answer(request):
        assert request.url.params["format"] == "metadata"
        assert request.url.params.get_list("metadataHeaders") == ["From", "Subject", "Message-ID"]
        return httpx.Response(200, json=api_message(plain=None))

    box, _, _ = mailbox(answer)
    head = box.head("18c0ffee")
    assert (head.sender, head.subject, head.text, head.ref) == (
        "recruiting@janestreet.com",
        "Your application",
        "",
        "18c0ffee",
    )
    assert box.usage() == {
        "calls": {"metadata": 1},
        "units": 20,
        "throttled": 0,
        "waited_s": 0.0,
    }


def test_une_liste_de_200_tient_en_une_page():
    def answer(request):
        assert request.url.params["maxResults"] == "500"
        return httpx.Response(200, json={"messages": [{"id": f"m{i}"} for i in range(200)]})

    box, _, sent = mailbox(answer)
    assert len(box.list_ids("after:1")) == 200 and len(sent) == 1 and box.units == 5


def test_une_liste_de_plus_de_200_n_est_plus_tronquee():
    """Brief du 04/11 : à 200 identifiants, une requête large perdait ses messages les plus
    anciens (Gmail rend les plus récents d'abord) et le curseur passait par-dessus."""
    pages = iter([[f"a{i}" for i in range(500)], [f"b{i}" for i in range(150)]])

    def answer(request):
        ids = next(pages)
        body = {"messages": [{"id": i} for i in ids]}
        if ids[0] == "a0":
            body["nextPageToken"] = "p2"
        return httpx.Response(200, json=body)

    box, _, sent = mailbox(answer)
    assert len(box.list_ids("after:1")) == 650 and len(sent) == 2 and box.units == 10


# ---------------------------------------------------------------------------------------------
# Le tri sur les en-têtes, sans perte
# ---------------------------------------------------------------------------------------------


def head_of(x: Message) -> Message:
    return replace(x, text="", links=(), authenticated=None)


CANDS = [
    Candidate("a-jane", "applied", "Jane Street", "SWE Intern", None, ("jane street",)),
    Candidate("a-opt", "applied", "Optiver", "Trader Intern", None, ("optiver",)),
    Candidate(
        "a-cit",
        "applied",
        "Citadel Securities",
        "SWE Intern",
        "https://www.citadelsecurities.com/careers/details/x/",
        ("citadel securities",),
    ),
]
CORPUS = [
    PRIVATE,
    NEWS,
    REJECT,
    OA,
    ACK,
    LATER,
    # Plateforme : le nom n'est que dans le corps.
    m("p2", "no-reply@hackerrank.com", "Your invitation", "Optiver invites you to a test.", 6),
    # Relais LinkedIn (le nom dans le corps) et LinkedIn ordinaire.
    m("l1", "jobs-noreply@linkedin.com", "Update", "Your application to Optiver was viewed", 7),
    m("l2", "messages-noreply@linkedin.com", "New message", "Optiver is hiring", 8),
    # Le début du nom seulement (citadel.com pour Citadel Securities), et le domaine de l'annonce.
    m("c1", "careers@citadel.com", "Hello", "Citadel Securities thanks you", 9),
    m("c2", "talent@citadelsecurities.com", "Hello", "Thanks", 10),
    # Une adresse personnelle qui cite l'entreprise, et un domaine inconnu qui parle candidature.
    m("g1", "recruiter.optiver@gmail.com", "Optiver interview", "Optiver", 11),
    m("u1", "hr@nordlys.example", "Your application to Nordlys", "Thanks for applying", 12),
    m("u2", "hello@digest.example", "Weekly digest", "Optiver and Jane Street news", 13),
]


@pytest.mark.parametrize("discover", [False, True])
def test_le_tri_sur_les_en_tetes_garde_tout_ce_que_le_message_entier_garderait(discover):
    for x in CORPUS:
        kept_full = attach(x, CANDS) is not None or (discover and found.candidate(x))
        kept_head = could_attach(head_of(x), CANDS) or (discover and found.candidate(head_of(x)))
        assert kept_head or not kept_full, x.message_id
    # Et il écarte vraiment quelque chose : l'adresse personnelle, la lettre d'information.
    assert not could_attach(head_of(PRIVATE), CANDS) and not found.candidate(head_of(PRIVATE))
    assert not could_attach(head_of(NEWS), CANDS) and not found.candidate(head_of(NEWS))


def test_seuls_les_messages_de_recruteurs_sont_demandes_en_entier():
    db, model, box = FakeDb(), FakeModel(), FakeBox([PRIVATE, NEWS, REJECT, OA])
    report = sync.run(db, box, model, OWNER, since=T0 - timedelta(days=1))
    assert box.got == [f"id-{REJECT.message_id}", f"id-{OA.message_id}"]
    assert (report.skipped, report.read, report.recorded) == (2, 2, 2)
    assert report.cursor == OA.received_at


def test_au_dela_de_la_limite_de_lectures_rien_n_est_demande_en_entier():
    db, box = FakeDb(), FakeBox([REJECT, OA])
    report = sync.run(db, box, FakeModel(), OWNER, since=T0, limit=1)
    assert box.got == [f"id-{REJECT.message_id}"] and report.read == 1
    assert report.cursor == REJECT.received_at


def test_un_message_deja_lu_sous_une_autre_empreinte_d_en_tete_ne_repart_pas_au_modele():
    class NoId(FakeBox):
        def head(self, message_id):  # Gmail n'a pas rendu le Message-ID dans les en-têtes
            return replace(super().head(message_id), message_id=f"gmail:{message_id}")

    db, model = FakeDb(seen={REJECT.key}), FakeModel()
    report = sync.run(db, NoId([REJECT]), model, OWNER, since=T0)
    assert model.read == [] and report.already == 1


# ---------------------------------------------------------------------------------------------
# Google refuse encore : la passe s'arrête en le disant, ce qui est lu reste lu
# ---------------------------------------------------------------------------------------------


def seen_calls(db) -> list[dict]:
    return [p for n, p in db.calls if n == "mail_seen"]


def backfill_after(query: str, when: datetime) -> bool:
    """Une requête du rattrapage (bornée par `before:`) sur une semaine qui commence après
    `when` ; la passe régulière n'a pas de `before:`."""
    after = int(query.split("after:", 1)[1].split()[0])
    return "before:" in query and after > when.timestamp()


def test_un_refus_en_cours_de_passe_garde_ce_qui_est_lu_et_le_curseur():
    class Tired(FakeBox):
        def get(self, message_id):
            if self.got:
                raise gmail.RateLimited()
            return super().get(message_id)

    db = FakeDb()
    report = sync.run(db, Tired([REJECT, OA]), FakeModel(), OWNER, since=T0)
    assert report.read == 1 and report.recorded == 1
    assert report.throttled and report.stopped and report.error == gmail.RATE_LIMITED
    (seen,) = seen_calls(db)
    assert seen["p_cursor"] == REJECT.received_at.isoformat()
    assert seen["p_error"] == gmail.RATE_LIMITED


def test_un_refus_sur_la_liste_n_est_pas_un_echec_de_passe():
    class Closed(FakeBox):
        def list_ids(self, query, limit=200):
            raise gmail.RateLimited()

    db = FakeDb()
    report = sync.run(db, Closed([REJECT]), FakeModel(), OWNER, since=T0)
    assert report.throttled and report.read == 0
    (seen,) = seen_calls(db)
    assert seen["p_cursor"] is None and seen["p_error"] == gmail.RATE_LIMITED


def test_le_job_repart_plus_tard_sans_echec_ni_reconnexion():
    class Closed(WindowBox):
        def list_ids(self, query, limit=200):
            raise gmail.RateLimited()

    db = Db()
    out = connect.run_account(
        db, FakeModel(), account(), now=T0 + timedelta(days=60), box=Closed([])
    )
    assert out.retry_after == connect.THROTTLED_RETRY and out.error == gmail.RATE_LIMITED
    # Rien dans l'erreur de la boîte : Courrier y proposerait « Reconnecter Gmail ».
    assert all(p.get("p_error") is None and not p.get("p_reconnect") for p in db.progress)
    assert [p["p_error"] for p in seen_calls(db)] == [gmail.RATE_LIMITED]


def test_un_refus_pendant_le_rattrapage_reporte_le_job_et_garde_les_semaines_lues():
    class TiredLater(WindowBox):
        def list_ids(self, query, limit=200):
            if backfill_after(query, T0 + timedelta(days=20)):
                raise gmail.RateLimited()
            return super().list_ids(query, limit)

    db = Db(cursor=T0 + timedelta(days=59))
    out = connect.run_account(
        db, FakeModel(), account(), now=T0 + timedelta(days=60), box=TiredLater([ACK, LATER])
    )
    assert out.retry_after == connect.THROTTLED_RETRY and out.backfill.throttled
    assert sum(p.get("p_found", 0) for p in db.progress) == 1  # l'accusé de la 1re semaine
    last = db.progress[-1]
    assert last["p_done"] is False and last["p_error"] is None
    # Reprise à la semaine refusée (la 5e depuis le 17/10), pas avant.
    start = datetime(2026, 10, 17, tzinfo=UTC)
    assert datetime.fromisoformat(last["p_until"]) == start + timedelta(weeks=4)


def test_les_lectures_d_une_semaine_finie_restent_comptees_si_le_job_tombe_plus_loin():
    """Question de Cowork du 25/10 (36 « backfill_read » pour 122 messages) : le compteur ne
    prenait les lectures qu'à la fin du job ; une panne plus loin les perdait."""

    class Down(WindowBox):
        def list_ids(self, query, limit=200):
            if backfill_after(query, T0 + timedelta(days=20)):
                raise httpx.ConnectError("réseau")
            return super().list_ids(query, limit)

    db = Db(cursor=T0 + timedelta(days=59))
    with pytest.raises(httpx.ConnectError):
        connect.run_account(
            db, FakeModel(), account(), now=T0 + timedelta(days=60), box=Down([ACK, LATER])
        )
    assert sum(p.get("p_read", 0) for p in db.progress) == 1
    assert sum(p.get("p_found", 0) for p in db.progress) == 1


# ---------------------------------------------------------------------------------------------
# Mesure : ce que coûte une passe, avant et après
# ---------------------------------------------------------------------------------------------


def gmail_api(messages: dict[str, Message]):
    """Une fausse API Gmail sur des messages : la liste rend tout, `metadata` les en-têtes."""

    def answer(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/messages"):
            return httpx.Response(200, json={"messages": [{"id": i} for i in messages]})
        mid = request.url.path.rsplit("/", 1)[1]
        x = messages[mid]
        api = api_message(
            sender=f"{x.display_name} <{x.sender}>" if x.display_name else x.sender,
            subject=x.subject,
            plain=None if request.url.params["format"] == "metadata" else x.text,
            internal_ms=int(x.received_at.timestamp() * 1000),
            message_id=x.message_id,
        )
        api["id"] = mid
        return httpx.Response(200, json=api)

    return answer


def pass_of(already: int, noise: int, recruiters: int) -> tuple[dict[str, Message], set[str]]:
    msgs: dict[str, Message] = {}
    for i in range(already + noise + recruiters):
        if i < already:  # le chevauchement de deux heures avec la passe précédente
            x = m(f"k{i}", "recruiting@janestreet.com", "Your application", "Thanks", i)
        elif i < already + noise:  # alertes Google, lettres d'information
            sender = "no-reply@accounts.google.com" if i % 2 else "hello@digest.example"
            x = m(f"n{i}", sender, "Weekly digest", "Optiver news", i)
        else:
            x = m(
                f"r{i}",
                "recruiting@janestreet.com",
                "Your application",
                "We have decided not to move forward.",
                i,
            )
        msgs[f"g{i}"] = x
    seen = {x.key for x in list(msgs.values())[:already]}
    return msgs, seen


@pytest.mark.parametrize(
    ("already", "noise", "recruiters", "limit"),
    [
        (12, 20, 8, 200),  # une passe régulière (15 min, deux heures de chevauchement)
        (0, 300, 100, 200),  # une première passe chargée, comme celle du 22/10
    ],
)
def test_mesure_d_une_passe_type(already, noise, recruiters, limit):
    msgs, seen = pass_of(already, noise, recruiters)
    box, clock, sent = mailbox(gmail_api(msgs))
    db = FakeDb(seen=seen)
    report = sync.run(db, box, FakeModel(), OWNER, since=T0, limit=limit)
    lists = box.calls["list"]
    n = already + noise + recruiters
    assert report.read == recruiters and report.already == already
    assert box.calls == {"list": lists, "metadata": n, "full": recruiters}
    after = box.units
    before = lists * 5 + n * 60  # l'ancienne passe : chaque message en entier
    assert after == lists * 5 + n * 20 + recruiters * 60
    assert after < before
    # Jamais plus que Google n'accepte sur une minute, donc plus aucun refus.
    assert _worst_minute(sent) < GOOGLE_LIMIT and box.throttled == 0
    if n == 400:  # comme celle du 22/10 : 10 000 unités de moins, en moins de 3 minutes
        assert before - after == 10_000
        assert clock.t < 180


class Google:
    """Une fausse API qui refuse comme Google (le 403 du 22/10) au-delà de 6 000 unités sur la
    dernière minute."""

    def __init__(self, msgs: dict[str, Message]) -> None:
        self.api, self.window, self.refused = gmail_api(msgs), [], 0
        self.clock: Clock | None = None

    def __call__(self, request: httpx.Request) -> httpx.Response:
        now = self.clock.t
        self.window = [(t, u) for t, u in self.window if t > now - 60]
        if sum(u for _, u in self.window) + cost(request) > GOOGLE_LIMIT:
            self.refused += 1
            return recorded("quota-403-units-per-minute")
        self.window.append((now, cost(request)))
        return self.api(request)


def test_la_premiere_passe_du_22_10_tient_sous_la_limite_de_google():
    """L'ancienne passe demandait tout en entier, sans compter : au-delà de 6 000 unités dans la
    minute, Google refusait et la passe tombait. Rejouée contre un Google qui refuse pareil, la
    même passe ne prend plus un seul refus."""
    google = Google(pass_of(0, 300, 100)[0])
    box, clock, _ = mailbox(google)
    google.clock = clock
    report = sync.run(FakeDb(), box, FakeModel(), OWNER, since=T0, limit=200)
    assert google.refused == 0 and not report.throttled and report.read == 100


def test_sans_budget_le_meme_google_refuse_mais_la_passe_ne_tombe_plus():
    """Même passe, budget levé (comme avant) : Google refuse, la boîte attend et reprend, la passe
    va au bout — rien n'est perdu, seulement du temps."""
    google = Google(pass_of(0, 300, 100)[0])
    box, clock, _ = mailbox(google)
    box.budget = gmail.Budget(10**9, 10**9, clock=clock, sleep=clock.sleep)
    google.clock = clock
    report = sync.run(FakeDb(), box, FakeModel(), OWNER, since=T0, limit=200)
    assert google.refused > 0 and box.throttled == google.refused
    assert not report.throttled and report.read == 100
