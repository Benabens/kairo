"""Tests SQL du réessai des e-mails en attente (migration 200) — décisions de Ben du 04/11/2026 :
« plus aucun pending silencieux », une firme prouvée sans intitulé crée quand même la
candidature (« à confirmer »), Oracle HCM et les alias du catalogue reconnaissent l'employeur.

Les scénarios rejouent, anonymisés (employeurs réels, aucune adresse ni contenu de la boîte), ce
qui restait en attente chez le propriétaire le 04/11 : JPMorgan (accusé Oracle HCM d'une carte
« Ignoré », puis le test HackerRank sans intitulé), IMC (une invitation plus ancienne que le
refus, le test déjà dans la timeline), Snowflake (le même test lu par deux e-mails le même jour),
une trouvée sans aucune carte (Scale AI).

Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import json
import uuid
from datetime import timedelta

import pytest

from tests.pgtenancy import add_offer, as_admin, as_service, as_user, make_user
from tests.test_mail_redecide_db import (
    DB_URL,
    NOW,
    _key,
    candidature,
    events,
    mail,
    refused,
    state,
)

pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")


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


def discover(cur, user: str, *, at=NOW, **over) -> dict:
    msg = {
        "channel": "gmail",
        "message_key": _key(),
        "received_at": at.isoformat(),
        "sender_domain": "support.hackerrankforwork.com",
        "subject": "Your HackerRank JPMorganChase - EMEA SEP - 2027 Invitation",
        "reading": "assessment",
        "quote": "Test Invite Email",
        "step": "oa",
        "sure": True,
        "why": None,
        "found_company": "JPMorganChase",
        "found_title": None,
        "found_offer": None,
        "found_proof": "platform",
        "sender_proof": "platform",
        **over,
    }
    as_service(cur, user)
    cur.execute(
        "select to_jsonb(m) from public.mail_discover(%s, %s::jsonb) m", (user, json.dumps(msg))
    )
    return cur.fetchone()[0]


def retry(cur, user: str, items: list[dict], *, new=(), dry=True, due=True) -> list[dict]:
    as_service(cur, user)
    cur.execute(
        "select public.mail_retry(%s, %s::jsonb, %s::jsonb, %s, %s)",
        (user, json.dumps(items), json.dumps(list(new)), dry, due),
    )
    return cur.fetchone()[0]


def pending_row(
    cur, user: str, app: str | None, *, why="domain", reading="rejection", at=NOW, **over
):
    steps = {
        "rejection": "rejected",
        "ack": "sent",
        "assessment": "oa",
        "interview": "replied",
        "offer": "offer",
    }
    msg = {
        "channel": "gmail",
        "message_key": _key(),
        "received_at": at.isoformat(),
        "sender_domain": "mail.example.org",
        "subject": "Update",
        "reading": reading,
        "quote": "we have decided not to move forward with your application",
        "step": steps[reading],
        "application_id": app,
        "candidates": [app] if app else [],
        "sure": False,
        "why": why,
        **over,
    }
    as_service(cur, user)
    cur.execute(
        "select to_jsonb(m) from public.mail_record(%s, %s::jsonb) m", (user, json.dumps(msg))
    )
    return cur.fetchone()[0]


def set_status(cur, app: str, status: str) -> None:
    as_admin(cur)
    cur.execute("update public.application set status = %s where id = %s", (status, app))


# ---------------------------------------------------------------------------------------------
# Chaque e-mail en attente est réessayé, puis attend la personne
# ---------------------------------------------------------------------------------------------


def test_un_e_mail_qui_arrive_en_attente_a_son_premier_essai_dans_15_minutes(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    row = pending_row(cur, alice, app)
    assert row["fate"] == "pending" and row["tries"] == 0
    as_admin(cur)
    cur.execute("select next_try_at - now() from public.mail_message where id = %s", (row["id"],))
    assert timedelta(minutes=14) < cur.fetchone()[0] <= timedelta(minutes=15)


def test_les_essais_s_espacent_puis_l_e_mail_attend_la_personne(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    row = pending_row(cur, alice, app)  # « domaine inconnu », et il le reste
    gaps = []
    for _ in range(5):
        out = retry(
            cur, alice, [{"id": row["id"], "sure": False, "why": "domain"}], dry=False, due=False
        )
        assert [(o["fate"], o["why"]) for o in out] == [("pending", "domain")]
        as_admin(cur)
        cur.execute(
            "select tries, next_try_at - now() from public.mail_message where id = %s", (row["id"],)
        )
        tries, gap = cur.fetchone()
        gaps.append((tries, gap and round(gap.total_seconds() / 3600)))
    assert gaps == [(1, 1), (2, 6), (3, 24), (4, 72), (5, None)]


def test_une_offre_attend_la_personne_tout_de_suite(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    row = pending_row(
        cur, alice, app, reading="offer", why=None, sure=True, quote="We are pleased to offer you"
    )
    assert (row["fate"], row["why"], row["next_try_at"]) == ("pending", "offer", None)


def test_un_essai_pas_encore_du_n_est_pas_fait(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    row = pending_row(cur, alice, app)
    out = retry(cur, alice, [{"id": row["id"], "sure": True, "proof": "name"}], dry=False)
    assert out == [{"id": row["id"], "skipped": True}]


def test_un_geste_de_la_personne_redonne_un_essai_aux_e_mails_qui_l_attendaient(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    tired = pending_row(cur, alice, app)
    other = pending_row(cur, alice, app, at=NOW + timedelta(hours=1))
    as_admin(cur)
    cur.execute(
        "update public.mail_message set next_try_at = null, tries = 5 where id = %s", (tired["id"],)
    )
    as_user(cur, alice)
    cur.execute("select public.mail_dismiss(%s)", (other["id"],))
    assert mail(cur, tired["id"])["next_try_at"] is not None


def test_la_preuve_retrouvee_applique_et_l_essai_a_blanc_n_ecrit_rien(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    row = pending_row(cur, alice, app)
    out = retry(cur, alice, [{"id": row["id"], "sure": True, "proof": "name"}], due=False)
    assert [(o["fate"], o["step"]) for o in out] == [("applied", "rejected")]
    assert mail(cur, row["id"])["fate"] == "pending" and state(cur, app)[0] == "applied"
    retry(cur, alice, [{"id": row["id"], "sure": True, "proof": "name"}], dry=False, due=False)
    assert state(cur, app) == ("rejected", "rejected")


def test_le_message_d_un_autre_compte_n_est_jamais_touche_et_seul_le_worker_reessaie(db, people):
    alice, bob = people
    cur = db.cursor()
    app = candidature(cur, bob)
    row = pending_row(cur, bob, app)
    assert (
        retry(cur, alice, [{"id": row["id"], "sure": True, "proof": "name"}], dry=False, due=False)
        == []
    )
    assert mail(cur, row["id"])["fate"] == "pending"

    def as_alice(c):
        as_user(c, alice)
        c.execute("select public.mail_retry(%s, '[]'::jsonb)", (alice,))

    refused(db, as_alice, why="permission denied")


def test_sans_abonnement_rien_ne_se_reessaie(db, people):
    _, bob = people
    cur = db.cursor()
    app = candidature(cur, bob)
    row = pending_row(cur, bob, app)
    as_admin(cur)
    cur.execute("update public.kairo_config set paywall = true where true")
    refused(
        db, lambda c: retry(c, bob, [{"id": row["id"]}], dry=False, due=False), why="Abonnement"
    )


# ---------------------------------------------------------------------------------------------
# Les e-mails du propriétaire du 04/11, rejoués (anonymisés)
# ---------------------------------------------------------------------------------------------


def test_flow_traders_l_invitation_au_test_fait_partir_la_carte_reperee(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(
        cur, alice, company="Flow Traders", title="Summer Trading Internship", status="saved"
    )
    row = discover(
        cur,
        alice,
        sender_domain="tradinginterview.com",
        subject="Your Flow Traders Application: Invite to complete online assessment",
        quote=(
            "If you are still interested in the Trading Internship role, "
            "the next step is to complete our assessment"
        ),
        found_company="Flow Traders",
        found_title="Trading Internship 2027",
        found_proof="domain",
        sender_proof="official",
    )
    assert (row["fate"], row["application_id"], row["step"]) == ("applied", app, "oa")
    assert state(cur, app) == ("interview", "oa")
    assert [s for s, _ in events(cur, app)] == ["oa"]


def test_jpmorgan_l_accuse_oracle_hcm_fait_partir_la_carte_ignoree_puis_le_test_s_y_rattache(
    db, people
):
    alice, _ = people
    cur = db.cursor()
    as_admin(cur)
    title = "2027 Software Engineer Program - Summer Internship - Dublin"
    opp = add_offer(cur, title=title, company="JPMorganChase")
    app = str(uuid.uuid4())
    cur.execute(
        "insert into public.application (id, user_id, opportunity_id, status) "
        "values (%s, %s, %s, 'ignored')",
        (app, alice, opp),
    )
    # Le test du 15/10 attendait (« intitulé non écrit ») ; l'accusé du 14/10 n'avait jamais été lu.
    test = discover(cur, alice, at=NOW)
    assert (test["fate"], test["why"]) == ("pending", "no_title")
    ack = {
        "kind": "discover",
        "msg": {
            "channel": "gmail",
            "message_key": _key(),
            "received_at": (NOW - timedelta(hours=3)).isoformat(),
            "sender_domain": "workflow.mail.us2.cloud.oracle.com",
            "subject": "We received your job application (Job Number: 210776172)",
            "reading": "ack",
            "quote": "Your application for the position listed below was successfully submitted",
            "step": "sent",
            "sure": True,
            "why": None,
            "found_company": "JPMorgan Chase & Co",
            "found_title": title,
            "found_offer": opp,
            "found_proof": "platform",
            "sender_proof": "platform",
            "found_names": [
                "jpmorgan",
                "jpmorganchase",
                "jpmorgan chase",
                "jpmorgan chase co",
                "j p morgan",
            ],
        },
    }
    item = {
        "id": test["id"],
        "sure": True,
        "proof": "platform",
        "names": ["jpmorgan", "jpmorganchase"],
        "title": "EMEA SEP 2027",
    }
    out = retry(cur, alice, [item], new=[ack], due=False)
    assert [(o.get("new", False), o["fate"]) for o in out] == [
        (True, "applied"),
        (False, "applied"),
    ]
    assert state(cur, app)[0] == "ignored", "essai à blanc : rien d'écrit"
    retry(cur, alice, [item], new=[ack], dry=False, due=False)
    assert state(cur, app) == ("interview", "oa")
    assert [s for s, _ in events(cur, app)] == ["sent", "oa"]
    assert mail(cur, test["id"])["application_id"] == app


def test_imc_une_invitation_plus_ancienne_que_le_refus_deja_dans_la_timeline_est_notee(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice, company="IMC Trading", title="Software Engineer Intern")
    as_admin(cur)
    cur.execute(
        "insert into public.application_event (application_id, step, occurred_at, source) values "
        "(%s, 'oa', %s, 'manual'), (%s, 'rejected', %s, 'email')",
        (app, NOW - timedelta(days=1), app, NOW),
    )
    set_status(cur, app, "rejected")
    row = pending_row(
        cur,
        alice,
        app,
        reading="assessment",
        why="domain",
        at=NOW - timedelta(days=9),
        quote="Please complete our HackerRank programming challenge",
    )
    out = retry(
        cur, alice, [{"id": row["id"], "sure": True, "proof": "official"}], dry=False, due=False
    )
    assert [(o["fate"], o["why"]) for o in out] == [("noted", None)]
    # Le test HackerRank sans intitulé, cité « IMC » : la carte « IMC Trading », qui porte déjà
    # l'étape.
    found = discover(
        cur,
        alice,
        at=NOW - timedelta(days=9),
        found_company="IMC",
        subject="Your HackerRank IMC Amsterdam SWE 2026/2027 Assessment Invitation",
        found_names=["imc", "imc trading", "imc financial markets"],
    )
    assert (found["fate"], found["application_id"]) == ("noted", app)


def test_snowflake_le_meme_test_lu_par_deux_e_mails_le_meme_jour_est_note(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(
        cur, alice, company="Snowflake", title="Software Engineer Intern - Berlin (2027)"
    )
    as_admin(cur)
    cur.execute(
        "insert into public.application_event (application_id, step, occurred_at, source) "
        "values (%s, 'oa', %s, 'email')",
        (app, NOW),
    )
    set_status(cur, app, "interview")
    row = discover(
        cur,
        alice,
        at=NOW + timedelta(seconds=2),
        found_company="Snowflake",
        found_title="SWE Intern (Core Engineering) EMEA",
        subject="SWE Intern (Security) EMEA at Snowflake",
    )
    assert (row["fate"], row["application_id"]) == ("noted", app)


def test_une_firme_prouvee_sans_carte_ni_intitule_cree_la_candidature_a_confirmer(db, people):
    alice, _ = people
    cur = db.cursor()
    row = discover(
        cur,
        alice,
        reading="ack",
        step="sent",
        found_company="Scale AI",
        subject="Thank you for applying to Scale AI",
        quote="Thank you for applying to Scale AI.",
        found_title="Thank you for applying to Scale AI",
        title_guess=True,
    )
    assert row["fate"] == "applied" and row["title_guess"] is True
    app = row["created_application"]
    assert state(cur, app) == ("applied", "sent")
    as_admin(cur)
    cur.execute(
        "select o.title, o.source from public.application a join public.opportunity o "
        "on o.id = a.opportunity_id where a.id = %s",
        (app,),
    )
    assert cur.fetchone() == ("Thank you for applying to Scale AI", "custom:email")
    as_user(cur, alice)
    cur.execute(
        "select to_jsonb(m) from public.mail_found_confirm(%s, %s) m",
        (row["id"], "Software Engineering Intern"),
    )
    assert cur.fetchone()[0]["title_guess"] is False
    as_admin(cur)
    cur.execute(
        "select o.title from public.application a "
        "join public.opportunity o on o.id = a.opportunity_id "
        "where a.id = %s",
        (app,),
    )
    assert cur.fetchone()[0] == "Software Engineering Intern"


def test_un_intitule_devine_ne_designe_jamais_une_carte_par_son_intitule(db, people):
    alice, _ = people
    cur = db.cursor()
    candidature(cur, alice, company="Nordlys", title="EMEA SEP 2027", status="saved")
    candidature(cur, alice, company="Nordlys", title="Quant Intern", status="saved")
    row = discover(
        cur,
        alice,
        found_company="Nordlys",
        found_title="EMEA SEP 2027",
        title_guess=True,
        subject="Your HackerRank Nordlys - EMEA SEP - 2027 Invitation",
    )
    # Deux cartes, aucune prouvée par l'intitulé : la personne choisit.
    assert (row["fate"], row["why"], row["application_id"]) == ("pending", "ambiguous", None)


def test_sans_alias_remis_un_autre_nom_ne_retrouve_pas_la_carte(db, people):
    alice, _ = people
    cur = db.cursor()
    candidature(cur, alice, company="IMC Trading", title="Software Engineer Intern")
    row = discover(cur, alice, found_company="IMC", found_title="Quant Intern")
    assert row["created_application"] is not None  # « IMC » seul n'est pas « IMC Trading »


def test_la_passe_ne_reessaie_jamais_ce_qui_attend_la_personne(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    row = pending_row(cur, alice, app)
    as_admin(cur)
    cur.execute(
        "update public.mail_message set next_try_at = null, tries = 5 where id = %s", (row["id"],)
    )
    assert retry(cur, alice, [{"id": row["id"], "sure": True, "proof": "name"}], dry=False) == [
        {"id": row["id"], "skipped": True}
    ]


def test_l_annonce_retiree_d_une_carte_de_la_personne_reste_trouvable(db, people):
    alice, bob = people
    cur = db.cursor()
    app = candidature(cur, alice, company="JPMorganChase", title="2027 Software Engineer Program")
    as_admin(cur)
    cur.execute(
        "update public.opportunity set expired_at = now(), expired_reason = 'api_gone' where id = "
        "(select opportunity_id from public.application where id = %s)",
        (app,),
    )
    other = add_offer(cur, title="Quant Intern", company="JPMorganChase")
    cur.execute(
        "update public.opportunity set expired_at = now(), expired_reason = 'api_gone' "
        "where id = %s",
        (other,),
    )
    as_service(cur, alice)
    cur.execute(
        "select title from public.mail_firm_offers(%s, %s, '{}', %s)",
        (alice, "JPMorgan Chase & Co", ["jpmorganchase"]),
    )
    assert [r[0] for r in cur.fetchall()] == ["2027 Software Engineer Program"]
    as_service(cur, bob)
    cur.execute(
        "select title from public.mail_firm_offers(%s, %s, '{}', %s)",
        (bob, "JPMorgan Chase & Co", ["jpmorganchase"]),
    )
    assert cur.fetchall() == []
