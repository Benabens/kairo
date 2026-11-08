"""Tests SQL du suivi par e-mail (migration 155) — idée #29 de Ben (16/10/2026) : Kairo lit les
réponses des entreprises et met la candidature à jour tout seul, annulable.

Un message de recruteur lu par un worker (le Mac de Ben pour sa boîte Gmail, le worker de la
file pour une adresse de suivi) passe par `mail_record` : la base garde le domaine, l'objet,
la date, la citation vérifiée — jamais le corps — et décide de son sort selon l'état réel de la
candidature : appliqué seul, à vérifier, ou noté. La personne applique, écarte ou annule par
`mail_apply`, `mail_dismiss`, `mail_undo`, sous son jeton ; elle ne voit que son courrier.

Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import hashlib
import json
import os
import uuid
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest

from tests.pgtenancy import add_offer, as_admin, as_anon, as_service, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

# 10 h UTC du jour (de la veille avant 11 h) : même jour à Zurich et en UTC, et jamais dans le
# futur — les tests ne dépendent pas de l'heure à laquelle ils tournent.
_now = datetime.now(UTC)
NOW = _now.replace(hour=10, minute=0, second=0, microsecond=0) - timedelta(days=_now.hour < 11)
MISSED = json.loads(
    (Path(__file__).parent / "fixtures/mail/missed_applications_0611.json").read_text()
)


@pytest.fixture
def db():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    yield conn
    conn.rollback()
    conn.close()


@pytest.fixture
def people(db) -> tuple[str, str]:
    cur = db.cursor()
    as_admin(cur)
    return make_user(cur, "alice@example.org"), make_user(cur, "bob@example.org")


def refused(db, do, *, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        do(db.cursor())


def candidature(
    cur,
    user: str,
    company: str = "Jane Street",
    title: str = "Software Engineer Intern",
    status: str = "applied",
    sent_days_ago: int = 10,
) -> str:
    """Une candidature envoyée il y a `sent_days_ago` jours (son étape `sent` datée)."""
    as_admin(cur)
    opp = add_offer(cur, title=title, company=company)
    app = str(uuid.uuid4())
    sent = NOW - timedelta(days=sent_days_ago)
    cur.execute(
        "insert into public.application (id, user_id, opportunity_id, status, applied_at, "
        "current_step) values (%s, %s, %s, %s, %s, %s)",
        (
            app,
            user,
            opp,
            status,
            sent.date() if status != "saved" else None,
            "sent" if status != "saved" else "wishlist",
        ),
    )
    if status != "saved":
        cur.execute(
            "insert into public.application_event (application_id, step, occurred_at) "
            "values (%s, 'sent', %s)",
            (app, sent),
        )
    return app


def message(**over) -> dict:
    """Ce que le worker écrit d'un message lu : jamais le corps."""
    key = hashlib.sha256(str(uuid.uuid4()).encode()).hexdigest()
    row = {
        "channel": "gmail",
        "message_key": key,
        "received_at": NOW.isoformat(),
        "sender_domain": "janestreet.com",
        "subject": "Your application to Jane Street",
        "reading": "rejection",
        "quote": "we have decided not to move forward with your application",
        "sure": True,
        **over,
    }
    return row


def record(cur, user: str, msg: dict) -> dict:
    as_service(cur, user)
    cur.execute(
        "select to_jsonb(m) from public.mail_record(%s, %s::jsonb) m", (user, json.dumps(msg))
    )
    return cur.fetchone()[0]


def state(cur, app: str) -> tuple:
    as_admin(cur)
    cur.execute("select status, current_step from public.application where id = %s", (app,))
    return cur.fetchone()


def events(cur, app: str) -> list[tuple]:
    as_admin(cur)
    cur.execute(
        "select step, source from public.application_event where application_id = %s "
        "order by occurred_at, created_at",
        (app,),
    )
    return cur.fetchall()


# ---------------------------------------------------------------------------------------------
# Un refus sûr s'applique seul, et s'annule
# ---------------------------------------------------------------------------------------------


def test_un_refus_sur_s_applique_seul(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    row = record(cur, alice, message(application_id=app, step="rejected"))
    assert row["fate"] == "applied"
    assert row["decided_by"] == "kairo"
    assert state(cur, app) == ("rejected", "rejected")
    assert events(cur, app) == [("sent", "manual"), ("rejected", "email")]
    # Rien du corps : les seules colonnes texte sont l'objet, le domaine, la citation, la raison
    # — et, depuis la 176, l'employeur et l'intitulé CITÉS d'une candidature trouvée, sa preuve ;
    # depuis la 196, comment l'expéditeur est prouvé (un mot d'une liste fermée).
    cur.execute(
        "select column_name from information_schema.columns where table_schema = 'public' "
        "and table_name = 'mail_message' and data_type = 'text' order by 1"
    )
    assert {c for (c,) in cur.fetchall()} <= {
        "channel",
        "message_key",
        "sender_domain",
        "subject",
        "reading",
        "quote",
        "step",
        "link",
        "platform",
        "fate",
        "decided_by",
        "why",
        "found_company",
        "found_title",
        "found_proof",
        "sender_proof",
    }


def test_annuler_rend_la_candidature_comme_avant(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    row = record(cur, alice, message(application_id=app, step="rejected"))
    as_user(cur, alice)
    cur.execute("select fate from public.mail_undo(%s)", (row["id"],))
    assert cur.fetchone() == ("undone",)
    assert state(cur, app) == ("applied", "sent")
    assert events(cur, app) == [("sent", "manual")]
    # Annulé une fois : une seconde fois est refusée, rien ne bouge.
    refused(
        db,
        lambda c: (as_user(c, alice), c.execute("select public.mail_undo(%s)", (row["id"],))),
        why="annul",
    )


def test_le_meme_message_lu_deux_fois_ne_compte_qu_une(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    msg = message(application_id=app, step="rejected")
    first = record(cur, alice, msg)
    again = record(cur, alice, msg)
    assert again["id"] == first["id"]
    assert events(cur, app) == [("sent", "manual"), ("rejected", "email")]


# ---------------------------------------------------------------------------------------------
# Chacun son courrier
# ---------------------------------------------------------------------------------------------


def test_chacun_ne_voit_et_ne_touche_que_son_courrier(db, people):
    alice, bob = people
    cur = db.cursor()
    app = candidature(cur, alice)
    row = record(cur, alice, message(application_id=app, step="rejected"))
    as_user(cur, bob)
    cur.execute("select count(*) from public.mail_message")
    assert cur.fetchone() == (0,)
    for call in ("mail_undo(%s)", "mail_dismiss(%s)", "mail_apply(%s)"):
        refused(
            db,
            lambda c, call=call: (
                as_user(c, bob),
                c.execute(f"select public.{call}", (row["id"],)),
            ),
            why="introuvable",
        )
    as_user(cur, alice)
    cur.execute("select count(*) from public.mail_message")
    assert cur.fetchone() == (1,)
    # Personne n'écrit le courrier à la main, ni un visiteur ne le lit.
    refused(
        db,
        lambda c: (
            as_user(c, alice),
            c.execute(
                "insert into public.mail_message (user_id, channel, message_key, received_at, "
                "sender_domain, reading, fate) values (%s, 'gmail', repeat('a', 64), now(), "
                "'x.com', 'other', 'noted')",
                (alice,),
            ),
        ),
        why="permission denied",
    )
    refused(
        db,
        lambda c: (as_anon(c), c.execute("select 1 from public.mail_message")),
        why="permission denied",
    )
    refused(
        db,
        lambda c: (
            as_user(c, alice),
            c.execute("select public.mail_record(%s, '{}'::jsonb)", (alice,)),
        ),
        why="permission denied",
    )


def test_un_worker_n_ecrit_pas_sur_la_candidature_d_un_autre_compte(db, people):
    alice, bob = people
    cur = db.cursor()
    app_bob = candidature(cur, bob)
    refused(
        db,
        lambda c: record(c, alice, message(application_id=app_bob, step="rejected")),
        why="candidature",
    )
    refused(db, lambda c: record(c, alice, message(candidates=[app_bob])), why="candidature")
    assert state(cur, app_bob) == ("applied", "sent")


# ---------------------------------------------------------------------------------------------
# Test en ligne, entretien : l'étape, l'échéance, « en process »
# ---------------------------------------------------------------------------------------------


def process_rows(cur, user: str) -> list[tuple]:
    as_user(cur, user)
    cur.execute("select company, since, note from public.company_process_list()")
    return cur.fetchall()


def test_un_test_en_ligne_pose_son_echeance_et_en_process(db, people):
    alice, bob = people
    cur = db.cursor()
    app = candidature(cur, alice)
    due = NOW + timedelta(days=5)
    row = record(
        cur,
        alice,
        message(
            reading="assessment",
            step="oa",
            candidates=[app],
            due_at=due.isoformat(),
            in_process=True,
            quote="Please complete the HackerRank assessment within 5 days",
            link="https://www.hackerrank.com/test/abc",
        ),
    )
    # Sans rattachement sûr, rien ne s'applique : la personne dit de quelle candidature il s'agit.
    assert row["fate"] == "pending"
    assert process_rows(cur, alice) == []
    row = record(
        cur,
        alice,
        message(
            reading="assessment",
            step="oa",
            application_id=app,
            due_at=due.isoformat(),
            in_process=True,
            quote="Please complete the HackerRank assessment within 5 days",
            link="https://www.hackerrank.com/test/abc",
        ),
    )
    assert row["fate"] == "applied"
    assert state(cur, app) == ("interview", "oa")
    as_admin(cur)
    cur.execute(
        "select due_at, link from public.application_event where application_id = %s and "
        "step = 'oa'",
        (app,),
    )
    assert cur.fetchone() == (due, "https://www.hackerrank.com/test/abc")
    assert process_rows(cur, alice) == [
        ("Jane Street", NOW.date(), "Test en ligne reçu par e-mail")
    ]
    assert process_rows(cur, bob) == []
    # Annuler retire aussi « en process », puisque c'est ce message qui l'avait posé.
    as_user(cur, alice)
    cur.execute("select public.mail_undo(%s)", (row["id"],))
    assert process_rows(cur, alice) == []


def test_en_process_deja_pose_par_la_personne_n_est_pas_touche(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    as_user(cur, alice)
    cur.execute(
        "select public.company_process_set('Jane Street', %s, 'OA fait')", (date(2026, 10, 1),)
    )
    row = record(
        cur,
        alice,
        message(
            reading="interview",
            step="phone_screen",
            application_id=app,
            in_process=True,
            quote="We would like to invite you to a phone interview",
        ),
    )
    assert row["fate"] == "applied"
    assert row["process_id"] is None
    as_user(cur, alice)
    cur.execute("select public.mail_undo(%s)", (row["id"],))
    assert process_rows(cur, alice) == [("Jane Street", date(2026, 10, 1), "OA fait")]


def test_un_entretien_fixe_porte_sa_date(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    when = (NOW + timedelta(days=3)).replace(hour=13, minute=0, second=0)
    record(
        cur,
        alice,
        message(
            reading="interview",
            step="tech_interview",
            application_id=app,
            step_at=when.isoformat(),
            quote="your technical interview on Thursday at 2pm",
        ),
    )
    as_admin(cur)
    cur.execute(
        "select e.occurred_at, a.next_due_at from public.application_event e join "
        "public.application a on a.id = e.application_id where e.application_id = %s and "
        "e.step = 'tech_interview'",
        (app,),
    )
    assert cur.fetchone() == (when, when)
    assert state(cur, app) == ("interview", "tech_interview")


# ---------------------------------------------------------------------------------------------
# À vérifier : la personne tranche
# ---------------------------------------------------------------------------------------------


def test_rattachement_ambigu_la_personne_choisit_la_candidature(db, people):
    alice, bob = people
    cur = db.cursor()
    swe = candidature(cur, alice, title="Software Engineer Intern")
    trader = candidature(cur, alice, title="Trading Intern")
    other = candidature(cur, alice, company="Optiver")
    row = record(cur, alice, message(candidates=[swe, trader]))
    assert (row["fate"], row["why"], row["application_id"]) == ("pending", "ambiguous", None)
    assert state(cur, swe) == ("applied", "sent")
    # Hors des candidatures possibles : refusé. Pas la sienne : introuvable.
    refused(
        db,
        lambda c: (
            as_user(c, alice),
            c.execute("select public.mail_apply(%s, %s)", (row["id"], other)),
        ),
        why="Choisis",
    )
    refused(
        db,
        lambda c: (
            as_user(c, bob),
            c.execute("select public.mail_apply(%s, %s)", (row["id"], trader)),
        ),
        why="introuvable",
    )
    as_user(cur, alice)
    cur.execute(
        "select fate, decided_by, application_id from public.mail_apply(%s, %s)",
        (row["id"], trader),
    )
    assert cur.fetchone() == ("applied", "person", uuid.UUID(trader))
    assert state(cur, trader) == ("rejected", "rejected")
    assert state(cur, swe) == ("applied", "sent")


def test_lecture_pas_sure_attend_la_personne(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    row = record(cur, alice, message(application_id=app, sure=False, why="sender"))
    assert (row["fate"], row["why"]) == ("pending", "sender")
    assert state(cur, app) == ("applied", "sent")
    as_user(cur, alice)
    cur.execute("select fate, why from public.mail_dismiss(%s)", (row["id"],))
    assert cur.fetchone() == ("dismissed", "sender")  # la raison reste au journal
    # Écarté, il peut encore être appliqué (la personne a changé d'avis).
    cur.execute("select fate from public.mail_apply(%s)", (row["id"],))
    assert cur.fetchone() == ("applied",)


@pytest.mark.parametrize(
    ("status", "reading", "why"),
    [
        ("offer", "rejection", "not_live"),
        ("saved", "rejection", "not_sent"),
        ("rejected", "assessment", "not_live"),
        ("ghosted", "interview", "not_live"),
    ],
)
def test_une_candidature_qui_n_est_plus_en_cours_ne_bouge_pas_seule(
    db, people, status, reading, why
):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice, status=status)
    before = state(cur, app)
    row = record(
        cur,
        alice,
        message(application_id=app, reading=reading, quote="We would like to invite you to a call"),
    )
    assert (row["fate"], row["why"]) == ("pending", why)
    assert state(cur, app) == before


@pytest.mark.parametrize("status", ["rejected", "ghosted"])
def test_un_refus_sur_une_carte_close_a_la_main_pose_son_etape_datee(db, people, status):
    """196 : la colonne Refusé (ou Sans nouvelles) posée à la main n'a pas d'étape datée — la page
    Entreprises ne voyait pas le refus, ni sa date pour le délai de recandidature."""
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice, status=status)
    row = record(cur, alice, message(application_id=app))
    assert (row["fate"], row["why"], row["decided_by"]) == ("applied", None, "kairo")
    assert state(cur, app) == ("rejected", "rejected")
    assert events(cur, app) == [("sent", "manual"), ("rejected", "email")]
    # Un second refus (relance du même e-mail, autre jour) : déjà refusée par une étape → noté.
    again = (NOW + timedelta(minutes=5)).isoformat()
    later = record(cur, alice, message(application_id=app, received_at=again))
    assert (later["fate"], later["why"]) == ("noted", None)
    assert events(cur, app) == [("sent", "manual"), ("rejected", "email")]
    # Annuler rend la carte comme avant.
    as_user(cur, alice)
    cur.execute("select fate from public.mail_undo(%s)", (row["id"],))
    assert state(cur, app) == (status, "sent")


def test_un_accuse_ambigu_entre_candidatures_deja_envoyees_est_seulement_note(db, people):
    """Un accusé ne change rien entre cartes actives ; une carte Wishlist ou Refusé peut en
    revanche démarrer un cycle, donc la personne choisit."""
    alice, _ = people
    cur = db.cursor()
    a = candidature(cur, alice, title="Software Engineer Intern")
    b = candidature(cur, alice, title="Trading Intern", status="rejected")
    ack = {"reading": "ack", "quote": "Thank you for applying", "step": "sent"}
    row = record(cur, alice, message(candidates=[a, b], **ack))
    assert (row["fate"], row["why"], row["application_id"]) == ("pending", "ambiguous", None)
    w = candidature(cur, alice, title="Quant Intern", status="saved")
    row = record(cur, alice, message(candidates=[a, w], **ack))
    assert (row["fate"], row["why"]) == ("pending", "ambiguous")


def test_la_preuve_de_l_expediteur_est_gardee_et_d_une_liste_fermee(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    row = record(cur, alice, message(application_id=app, sender_proof="name"))
    assert (row["fate"], row["sender_proof"]) == ("applied", "name")
    refused(
        db,
        lambda c: record(c, alice, message(application_id=app, sender_proof="looks-like")),
        why="Preuve inconnue",
    )


def test_un_message_plus_ancien_que_la_derniere_etape_attend(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice, sent_days_ago=2)
    row = record(
        cur, alice, message(application_id=app, received_at=(NOW - timedelta(days=5)).isoformat())
    )
    assert (row["fate"], row["why"]) == ("pending", "stale")
    assert state(cur, app) == ("applied", "sent")


def test_une_etape_deja_notee_ce_jour_la_est_seulement_notee(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    as_admin(cur)
    cur.execute(
        "insert into public.application_event (application_id, step, occurred_at) "
        "values (%s, 'oa', %s)",
        (app, NOW - timedelta(hours=1)),
    )
    row = record(
        cur,
        alice,
        message(
            application_id=app,
            reading="assessment",
            step="oa",
            quote="Please complete the coding challenge",
        ),
    )
    assert row["fate"] == "noted"
    assert [s for s, _ in events(cur, app)].count("oa") == 1


def test_accuse_de_reception(db, people):
    """Q6 : un accusé fait passer une candidature de la Wishlist à « Candidaté » ; une candidature
    déjà envoyée, il est seulement noté."""
    alice, _ = people
    cur = db.cursor()
    wish = candidature(cur, alice, status="saved")
    sent = candidature(cur, alice, company="Optiver")
    row = record(cur, alice, message(application_id=wish, reading="ack", quote=None, step=None))
    assert row["fate"] == "applied"
    assert state(cur, wish) == ("applied", "sent")
    as_admin(cur)
    cur.execute("select applied_at from public.application where id = %s", (wish,))
    assert cur.fetchone()[0] is not None
    row = record(
        cur,
        alice,
        message(application_id=sent, reading="ack", quote=None, sender_domain="greenhouse.io"),
    )
    assert row["fate"] == "noted"
    assert state(cur, sent) == ("applied", "sent")


def test_amazon_incomplete_remet_la_carte_en_repere_et_alerte(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice, company="Amazon")
    row = record(
        cur,
        alice,
        message(
            application_id=app,
            reading="ack",
            step="sent",
            subject="Your Amazon job application is incomplete!",
            sender_domain="mail.amazon.jobs",
        ),
    )
    assert (row["fate"], row["why"], row["decided_by"]) == (
        "pending",
        "incomplete",
        "kairo",
    )
    assert state(cur, app) == ("ignored", "wishlist")


def test_un_nouvel_accuse_apres_refus_ouvre_un_nouveau_cycle_sur_la_meme_carte(db, people):
    """Décision du 06/11 : même offre, même carte ; l'étape envoyée postérieure au refus ouvre
    le nouveau cycle sans dupliquer la candidature."""
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice, company="Nordlicht", status="rejected", sent_days_ago=20)
    as_admin(cur)
    cur.execute(
        "insert into public.application_event (application_id, step, occurred_at) "
        "values (%s, 'rejected', %s)",
        (app, NOW - timedelta(days=3)),
    )
    row = record(
        cur,
        alice,
        message(
            application_id=app,
            reading="ack",
            quote="Vielen Dank für Ihre Bewerbung.",
            step="sent",
            received_at=NOW.isoformat(),
        ),
    )
    assert (row["fate"], row["application_id"]) == ("applied", app)
    assert state(cur, app) == ("applied", "sent")
    assert events(cur, app) == [("sent", "manual"), ("rejected", "manual"), ("sent", "email")]


def test_un_accuse_sur_refuse_sans_refus_date_attend_une_verification(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice, company="Nordlicht", status="rejected", sent_days_ago=20)
    row = record(cur, alice, message(application_id=app, reading="ack", step="sent"))
    assert (row["fate"], row["why"]) == ("pending", "not_live")
    assert state(cur, app) == ("rejected", "sent")


@pytest.mark.parametrize(
    ("case", "status", "with_rejection"),
    [("da_vinci", "rejected", True), ("jump", "ignored", False),
     ("cloudflare", "ignored", False), ("amazon_de", "saved", False)],
)
def test_accuses_enregistres_font_passer_la_carte_en_candidate(
    db, people, case, status, with_rejection
):
    """Réponses gardées en prod puis anonymisées : domaine, objet et citation réels passent par
    `mail_record`, donc par la décision persistée, jamais seulement par un helper Python."""
    alice, _ = people
    cur = db.cursor()
    sample = next(row for row in MISSED if row["case"] == case)
    app = candidature(cur, alice, company=sample["company"], status=status, sent_days_ago=20)
    if with_rejection:
        as_admin(cur)
        cur.execute(
            "insert into public.application_event (application_id, step, occurred_at) "
            "values (%s, 'rejected', %s)", (app, NOW - timedelta(days=3)),
        )
    row = record(
        cur, alice, message(application_id=app, sender_domain=sample["sender_domain"],
                            subject=sample["subject"], reading=sample["reading"],
                            quote=sample["quote"], step="sent"),
    )
    assert row["fate"] == "applied"
    assert state(cur, app) == ("applied", "sent")


def test_invitation_test_enregistree_fait_partir_une_carte_reperee(db, people):
    """Décision Ben 07/11 : un OA prouvé vaut candidature envoyée et ajoute l'étape test."""
    alice, _ = people
    cur = db.cursor()
    sample = next(row for row in MISSED if row["case"] == "flow_traders")
    app = candidature(cur, alice, company=sample["company"], title=sample["title"], status="saved")
    row = record(
        cur, alice, message(application_id=app, sender_domain=sample["sender_domain"],
                            subject=sample["subject"], reading=sample["reading"],
                            quote=sample["quote"], step="oa", sender_proof="official"),
    )
    assert (row["fate"], row["application_id"]) == ("applied", app)
    assert state(cur, app) == ("interview", "oa")
    assert events(cur, app) == [("oa", "email")]


def test_un_accuse_sur_une_carte_reperee_la_passe_en_candidate(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice, company="Boréal", status="ignored")
    row = record(cur, alice, message(application_id=app, reading="ack", step="sent"))
    assert row["fate"] == "applied"
    assert state(cur, app) == ("applied", "sent")


def test_une_offre_se_confirme_toujours_a_la_main(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    row = record(
        cur,
        alice,
        message(
            application_id=app, reading="offer", quote="We are delighted to offer you the position"
        ),
    )
    assert (row["fate"], row["why"]) == ("pending", "offer")
    as_user(cur, alice)
    cur.execute("select fate from public.mail_apply(%s)", (row["id"],))
    assert cur.fetchone() == ("applied",)
    assert state(cur, app) == ("offer", "offer")


def test_entretien_sans_type_la_personne_le_precise(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    row = record(
        cur,
        alice,
        message(
            application_id=app,
            reading="interview",
            quote="We would like to schedule an interview with you",
        ),
    )
    assert (row["fate"], row["step"]) == ("applied", "replied")
    assert state(cur, app) == ("replied", "replied")
    as_user(cur, alice)
    cur.execute("select public.mail_undo(%s)", (row["id"],))
    cur.execute(
        "select fate, step from public.mail_apply(%s, null, 'tech_interview')", (row["id"],)
    )
    assert cur.fetchone() == ("applied", "tech_interview")
    assert state(cur, app) == ("interview", "tech_interview")
    # Une étape que la lecture n'admet pas : refusée.
    row = record(cur, alice, message(application_id=app, reading="rejection", sure=False))
    refused(
        db,
        lambda c: (
            as_user(c, alice),
            c.execute("select public.mail_apply(%s, null, 'offer')", (row["id"],)),
        ),
        why="impossible",
    )


def test_annuler_apres_un_autre_changement_recalcule_sur_la_derniere_etape(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    row = record(
        cur,
        alice,
        message(
            application_id=app,
            reading="interview",
            step="phone_screen",
            quote="We would like to invite you to a phone interview",
        ),
    )
    as_admin(cur)
    cur.execute("update public.application set notes = 'préparer' where id = %s", (app,))
    as_user(cur, alice)
    cur.execute("select public.mail_undo(%s)", (row["id"],))
    assert state(cur, app) == ("applied", "sent")
    as_admin(cur)
    cur.execute("select notes from public.application where id = %s", (app,))
    assert cur.fetchone() == ("préparer",)


def test_le_worker_lit_les_candidatures_du_compte_et_leurs_alias(db, people):
    alice, bob = people
    cur = db.cursor()
    qrt = candidature(cur, alice, company="QRT")
    candidature(cur, bob, company="QRT")
    as_user(cur, alice)
    cur.execute("insert into reseau.organization (name) values ('QRT') returning id")
    org = cur.fetchone()[0]
    cur.execute(
        "insert into reseau.organization_alias (organization_id, alias) values (%s, %s)",
        (org, "Qube Research & Technologies"),
    )
    as_service(cur, alice)
    cur.execute("select application_id, company, keys from public.mail_candidates(%s)", (alice,))
    assert cur.fetchall() == [(uuid.UUID(qrt), "QRT", ["qrt", "qube research technologies"])]
    refused(
        db,
        lambda c: (
            as_user(c, alice),
            c.execute("select * from public.mail_candidates(%s)", (alice,)),
        ),
        why="permission denied",
    )


def test_la_lecture_d_une_boite(db, people):
    alice, bob = people
    cur = db.cursor()
    as_service(cur, alice)
    cur.execute(
        "select cursor_at, error from public.mail_seen(%s, 'gmail', %s, null)", (alice, NOW)
    )
    assert cur.fetchone() == (NOW, None)
    # Le curseur n'avance jamais à reculons ; l'erreur est la dernière.
    cur.execute(
        "select cursor_at, error from public.mail_seen(%s, 'gmail', %s, 'jeton expiré')",
        (alice, NOW - timedelta(days=1)),
    )
    assert cur.fetchone() == (NOW, "jeton expiré")
    as_user(cur, bob)
    cur.execute("select count(*) from public.mail_source")
    assert cur.fetchone() == (0,)


def test_le_courrier_ancien_s_efface_mais_les_etapes_restent(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice, sent_days_ago=500)
    record(
        cur, alice, message(application_id=app, received_at=(NOW - timedelta(days=450)).isoformat())
    )
    as_service(cur, alice)
    cur.execute("select public.mail_purge(400)")
    assert cur.fetchone()[0] >= 1
    as_user(cur, alice)
    cur.execute("select count(*) from public.mail_message")
    assert cur.fetchone() == (0,)
    assert ("rejected", "email") in events(cur, app)


# ---------------------------------------------------------------------------------------------
# La page Échéances (160, session agenda) : écrite seulement quand sa table existe
# ---------------------------------------------------------------------------------------------


def has_echeance(cur) -> bool:
    as_admin(cur)
    cur.execute("select to_regclass('public.echeance') is not null")
    return bool(cur.fetchone()[0])


def test_un_test_en_ligne_devient_une_echeance(db, people):
    alice, _ = people
    cur = db.cursor()
    if not has_echeance(cur):
        pytest.skip("table echeance (migration 160) absente")
    app = candidature(cur, alice)
    row = record(
        cur,
        alice,
        message(
            reading="assessment",
            step="oa",
            application_id=app,
            due_day=(NOW + timedelta(days=4)).date().isoformat(),
            duration_min=70,
            platform="CodeSignal",
            quote="Please complete the CodeSignal assessment",
            link="https://app.codesignal.com/test/x",
        ),
    )
    as_user(cur, alice)
    cur.execute(
        "select kind, title, company, timing, precision, due_day, due_at, duration_min, platform, "
        "source, source_key from public.echeance"
    )
    assert cur.fetchall() == [
        (
            "test",
            "Test en ligne",
            "Jane Street",
            "before",
            "day",
            (NOW + timedelta(days=4)).date(),
            None,
            70,
            "CodeSignal",
            "email",
            f"email:{row['message_key']}",
        )
    ]
    cur.execute("select public.mail_undo(%s)", (row["id"],))
    cur.execute("select count(*) from public.echeance")
    assert cur.fetchone() == (0,)


# ---------------------------------------------------------------------------------------------
# Revues du 20/10 : domaine connu, citation introuvable, échéance de la reprise, miroir de la clé
# ---------------------------------------------------------------------------------------------


def test_un_domaine_devient_connu_quand_la_personne_applique_un_de_ses_e_mails(db, people):
    alice, bob = people
    cur = db.cursor()
    app = candidature(cur, alice)
    other = candidature(cur, alice, title="Quantitative Trader Intern")
    candidature(cur, bob)

    def domains(user: str) -> dict[str, list[str]]:
        as_service(cur, user)
        cur.execute("select application_id::text, domains from public.mail_candidates(%s)", (user,))
        return dict(cur.fetchall())

    assert domains(alice) == {app: [], other: []}
    row = record(cur, alice, message(application_id=app, sure=False, why="domain"))
    assert domains(alice)[app] == []  # proposé seulement : rien n'est appris
    as_user(cur, alice)
    cur.execute("select public.mail_apply(%s)", (row["id"],))
    # Connu pour toute l'entreprise (les deux candidatures Jane Street), et pour Alice seule.
    assert domains(alice) == {app: ["janestreet.com"], other: ["janestreet.com"]}
    assert list(domains(bob).values()) == [[]]


def test_sans_citation_retrouvee_la_lecture_attend_la_personne(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    row = record(cur, alice, message(application_id=app, quote=None, sure=True))
    assert (row["fate"], row["why"], row["quote"]) == ("pending", "reading", None)
    as_user(cur, alice)
    cur.execute("select fate, decided_by from public.mail_apply(%s)", (row["id"],))
    assert cur.fetchone() == ("applied", "person")
    assert state(cur, app) == ("rejected", "rejected")


def test_annuler_retire_aussi_l_echeance_tiree_de_l_etape(db, people):
    alice, _ = people
    cur = db.cursor()
    if not has_echeance(cur):
        pytest.skip("table echeance (migration 160) absente")
    app = candidature(cur, alice)
    row = record(
        cur,
        alice,
        message(
            reading="assessment",
            step="oa",
            application_id=app,
            quote="Please complete the coding test",
            due_day=(NOW + timedelta(days=3)).date().isoformat(),
        ),
    )
    # La reprise de la 160 a pu tirer une échéance de l'étape elle-même (clé « event:<étape> »).
    as_admin(cur)
    cur.execute(
        "insert into public.echeance (user_id, kind, title, application_id, timing, precision, "
        "due_day, source, source_key) values (%s, 'test', 'Test en ligne', %s, 'before', 'day', "
        "%s, 'manual', %s)",
        (alice, app, (NOW + timedelta(days=3)).date(), f"event:{row['event_id']}"),
    )
    as_user(cur, alice)
    cur.execute("select public.mail_undo(%s)", (row["id"],))
    cur.execute("select count(*) from public.echeance")
    assert cur.fetchone() == (0,)


@pytest.mark.parametrize(
    "name",
    [
        "Jane Street",
        "Société Générale",
        "Qube Research & Technologies",
        "G-Research",
        "Æon Łódź",
        "  Hudson   River Trading ",
        "D. E. Shaw & Co.",
        "Ørsted",
        "Two Sigma",
    ],
)
def test_la_cle_du_worker_est_celle_de_la_base(db, name):
    from mail.text import key_of

    cur = db.cursor()
    as_admin(cur)
    cur.execute("select reseau.organization_match_key(%s)", (name,))
    assert key_of(name) == cur.fetchone()[0]
