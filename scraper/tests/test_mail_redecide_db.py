"""Tests SQL du rejeu des messages en attente faute de preuve (migration 196) — plainte de Ben du
28/10/2026 : « Pinterest et plein d'autres m'ont refusé explicitement et ça n'apparaît pas ».

Les refus étaient lus et rattachés mais restaient « domaine inconnu ». Le worker sait maintenant
prouver le domaine de l'employeur lui-même ; `mail_redecide` rejoue, pour les messages en attente
d'une preuve ou d'une lecture, LA décision de toujours (`mail_decide`, `mail_found_settle`) :
dans l'ordre de leur date, sur l'état réel des candidatures, annulable. Essai à blanc par défaut.

Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import hashlib
import json
import os
import uuid
from datetime import UTC, datetime, timedelta

import pytest

from tests.pgtenancy import add_offer, as_admin, as_service, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

_now = datetime.now(UTC)
NOW = _now.replace(hour=10, minute=0, second=0, microsecond=0) - timedelta(days=_now.hour < 11)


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
    cur, user: str, company: str = "Pinterest", title: str = "ML Intern", status: str = "applied"
) -> str:
    """Une candidature envoyée il y a dix jours (son étape `sent` datée), ou en Wishlist."""
    as_admin(cur)
    opp = add_offer(cur, title=title, company=company)
    app = str(uuid.uuid4())
    sent = NOW - timedelta(days=10)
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


def _key() -> str:
    return hashlib.sha256(str(uuid.uuid4()).encode()).hexdigest()


def pending_domain(cur, user: str, app: str, *, reading="rejection", hours=0, **over) -> dict:
    """Ce qu'un ancien worker a laissé : rattaché, lu, mais « domaine inconnu »."""
    steps = {"rejection": "rejected", "ack": "sent", "assessment": "oa", "interview": "replied"}
    msg = {
        "channel": "gmail",
        "message_key": _key(),
        "received_at": (NOW + timedelta(hours=hours)).isoformat(),
        "sender_domain": "pinterest.com",
        "subject": "Your application for ML Intern at Pinterest",
        "reading": reading,
        "quote": "we have decided not to move forward with your application",
        "step": steps[reading],
        "application_id": app,
        "sure": False,
        "why": "domain",
        **over,
    }
    as_service(cur, user)
    cur.execute(
        "select to_jsonb(m) from public.mail_record(%s, %s::jsonb) m", (user, json.dumps(msg))
    )
    return cur.fetchone()[0]


def found_domain(cur, user: str, **over) -> dict:
    """Une candidature trouvée laissée « employeur non prouvé »."""
    msg = {
        "channel": "gmail",
        "message_key": _key(),
        "received_at": NOW.isoformat(),
        "sender_domain": "nordlys.no",
        "subject": "Thank you for applying to Nordlys",
        "reading": "ack",
        "quote": "Thank you for applying to the Quant Research Intern role at Nordlys.",
        "step": "sent",
        "sure": True,
        "why": None,
        "found_company": "Nordlys",
        "found_title": "Quant Research Intern",
        "found_offer": None,
        "found_proof": None,
        **over,
    }
    as_service(cur, user)
    cur.execute(
        "select to_jsonb(m) from public.mail_discover(%s, %s::jsonb) m", (user, json.dumps(msg))
    )
    return cur.fetchone()[0]


def redecide(cur, user: str, items: list[dict], *, dry: bool = True) -> list[dict]:
    as_service(cur, user)
    cur.execute("select public.mail_redecide(%s, %s::jsonb, %s)", (user, json.dumps(items), dry))
    return cur.fetchone()[0]


def item(row: dict, *, sure=True, why=None, proof="name") -> dict:
    return {"id": row["id"], "sure": sure, "why": why, "proof": proof}


def mail(cur, mid: str) -> dict:
    as_admin(cur)
    cur.execute("select to_jsonb(m) from public.mail_message m where m.id = %s", (mid,))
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
# Le refus de Pinterest : rejoué, appliqué, annulable
# ---------------------------------------------------------------------------------------------


def test_l_essai_a_blanc_dit_le_sort_sans_rien_ecrire(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    row = pending_domain(cur, alice, app)
    assert (row["fate"], row["why"]) == ("pending", "domain")
    out = redecide(cur, alice, [item(row)])
    assert [(o["before"], o["fate"], o["why"], o["step"]) for o in out] == [
        ("domain", "applied", None, "rejected")
    ]
    # Rien n'est écrit : le message attend toujours, la carte n'a pas bougé.
    after = mail(cur, row["id"])
    assert (after["fate"], after["why"], after["redecided_at"], after["sender_proof"]) == (
        "pending",
        "domain",
        None,
        None,
    )
    assert state(cur, app) == ("applied", "sent")
    assert events(cur, app) == [("sent", "manual")]


def test_le_rejeu_applique_le_sort_qu_il_aurait_eu_et_s_annule(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    row = pending_domain(cur, alice, app)
    out = redecide(cur, alice, [item(row, proof="name")], dry=False)
    assert [(o["fate"], o["application_id"]) for o in out] == [("applied", app)]
    after = mail(cur, row["id"])
    assert (after["fate"], after["decided_by"], after["sender_proof"]) == (
        "applied",
        "kairo",
        "name",
    )
    assert after["redecided_at"] is not None
    assert state(cur, app) == ("rejected", "rejected")
    assert events(cur, app) == [("sent", "manual"), ("rejected", "email")]
    # Annuler, comme d'habitude.
    as_user(cur, alice)
    cur.execute("select fate from public.mail_undo(%s)", (row["id"],))
    assert cur.fetchone() == ("undone",)
    assert state(cur, app) == ("applied", "sent")


def test_rejouer_deux_fois_ne_fait_rien_de_plus(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    row = pending_domain(cur, alice, app)
    redecide(cur, alice, [item(row)], dry=False)
    again = redecide(cur, alice, [item(row)], dry=False)
    assert again == [{"id": row["id"], "skipped": True}]
    assert events(cur, app) == [("sent", "manual"), ("rejected", "email")]


def test_dans_l_ordre_des_dates_l_accuse_puis_le_refus(db, people):
    """L'accusé fait partir la carte de la Wishlist, le refus qui suit s'y applique — quel que soit
    l'ordre de la liste remise."""
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice, status="saved")
    ack = pending_domain(cur, alice, app, reading="ack", quote="Thank you for applying", hours=-2)
    rej = pending_domain(cur, alice, app, reading="rejection")
    out = redecide(cur, alice, [item(rej), item(ack)])
    assert [(o["id"], o["fate"]) for o in out] == [(ack["id"], "applied"), (rej["id"], "applied")]
    redecide(cur, alice, [item(rej), item(ack)], dry=False)
    assert state(cur, app) == ("rejected", "rejected")
    assert [s for s, _ in events(cur, app)] == ["sent", "rejected"]


def test_le_sort_suit_l_etat_reel_de_la_candidature(db, people):
    """Une carte en Wishlist sans accusé : le refus attend la personne, avec SA raison."""
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice, status="saved")
    row = pending_domain(cur, alice, app)
    out = redecide(cur, alice, [item(row)], dry=False)
    assert [(o["fate"], o["why"]) for o in out] == [("pending", "not_sent")]
    assert mail(cur, row["id"])["sender_proof"] == "name"


def test_une_lecture_qui_reste_incertaine_attend_avec_sa_raison(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    row = pending_domain(cur, alice, app)
    out = redecide(cur, alice, [item(row, sure=False, why="reading")], dry=False)
    assert [(o["fate"], o["why"]) for o in out] == [("pending", "reading")]
    assert state(cur, app) == ("applied", "sent")


def test_une_lecture_tranchee_par_les_nouveaux_mots_s_applique(db, people):
    """En attente « lecture incertaine » (l'expéditeur était prouvé) : la citation gardée dit
    bien un refus selon les règles d'aujourd'hui."""
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    row = pending_domain(cur, alice, app, why="reading", sender_domain="greenhouse-mail.io")
    assert row["why"] == "reading"
    out = redecide(cur, alice, [item(row, proof="platform")], dry=False)
    assert [(o["before"], o["fate"]) for o in out] == [("reading", "applied")]


# ---------------------------------------------------------------------------------------------
# Ce qui n'est pas rejoué
# ---------------------------------------------------------------------------------------------


def test_sans_preuve_ou_hors_attente_rien_ne_bouge(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    no_proof = pending_domain(cur, alice, app)
    other = candidature(cur, alice, company="Optiver")
    stale = pending_domain(
        cur, alice, other, why="sender", sender_domain="optiver.com", subject="Update"
    )
    assert stale["why"] == "sender"
    # En attente de la lecture et toujours incertaine : rien ne changerait, rien n'est rejoué.
    unclear = pending_domain(cur, alice, app, why="reading", sender_domain="greenhouse-mail.io")
    items = [item(no_proof, proof=None), item(stale), item(unclear, sure=False, why="reading")]
    out = redecide(cur, alice, items, dry=False)
    skipped = sorted(o["id"] for o in out if o.get("skipped"))
    assert skipped == sorted([no_proof["id"], stale["id"], unclear["id"]])
    assert mail(cur, unclear["id"])["redecided_at"] is None
    assert mail(cur, no_proof["id"])["why"] == "domain"
    assert mail(cur, stale["id"])["why"] == "sender"


def test_une_lecture_en_attente_sans_preuve_refaite_n_est_pas_rejouee(db, people):
    """Revue du 28/10 : une ligne « lecture incertaine » d'avant le 20/10 a pu venir d'un
    expéditeur non prouvé — sa preuve est refaite, jamais supposée."""
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    row = pending_domain(cur, alice, app, why="reading", sender_domain="greenhouse-mail.io")
    assert redecide(cur, alice, [item(row, proof=None)], dry=False) == [
        {"id": row["id"], "skipped": True}
    ]
    assert (mail(cur, row["id"])["why"], state(cur, app)) == ("reading", ("applied", "sent"))


def test_le_message_d_un_autre_compte_n_est_jamais_touche(db, people):
    alice, bob = people
    cur = db.cursor()
    app = candidature(cur, bob)
    theirs = pending_domain(cur, bob, app)
    assert redecide(cur, alice, [item(theirs)], dry=False) == []
    assert (mail(cur, theirs["id"])["why"], state(cur, app)) == ("domain", ("applied", "sent"))


def test_une_raison_ou_une_preuve_inventee_est_refusee(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    row = pending_domain(cur, alice, app)
    refused(db, lambda c: redecide(c, alice, [item(row, proof="lookalike")]), why="Preuve")
    refused(db, lambda c: redecide(c, alice, [item(row, why="stale")]), why="lecture incertaine")
    refused(db, lambda c: redecide(c, alice, {"id": row["id"]}), why="500")


def test_la_base_connait_les_preuves_du_worker(db):
    """Témoin : `mail_message_sender_proof_check` (196) = `proof.KINDS` (worker)."""
    import re

    from mail import proof

    cur = db.cursor()
    as_admin(cur)
    cur.execute(
        "select pg_get_constraintdef(oid) from pg_constraint "
        "where conname = 'mail_message_sender_proof_check'"
    )
    assert set(re.findall(r"'([a-z]+)'", cur.fetchone()[0])) == set(proof.KINDS)


def test_seul_le_worker_rejoue_et_la_decision_reste_interne(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice)
    row = pending_domain(cur, alice, app)
    refused(
        db,
        lambda c: (
            as_user(c, alice),
            c.execute("select public.mail_redecide(%s, '[]'::jsonb, false)", (alice,)),
        ),
        why="permission",
    )
    for fn in ("mail_decide(%s, null)", "mail_found_settle(%s, null)"):
        refused(
            db,
            lambda c, fn=fn: (as_service(c, alice), c.execute(f"select public.{fn}", (row["id"],))),
            why="permission",
        )


def test_sans_abonnement_rien_ne_se_rejoue(db, people):
    alice, bob = people
    cur = db.cursor()
    app = candidature(cur, bob)
    row = pending_domain(cur, bob, app)
    as_admin(cur)
    cur.execute("update public.kairo_config set paywall = true where true")
    refused(db, lambda c: redecide(c, bob, [item(row)], dry=False), why="Abonnement")
    assert mail(cur, row["id"])["why"] == "domain"


# ---------------------------------------------------------------------------------------------
# Les candidatures trouvées
# ---------------------------------------------------------------------------------------------


def test_une_candidature_trouvee_prouvee_est_creee_comme_mail_discover_l_aurait_fait(db, people):
    alice, _ = people
    cur = db.cursor()
    row = found_domain(cur, alice)
    assert (row["fate"], row["why"]) == ("pending", "domain")
    out = redecide(cur, alice, [item(row)], dry=False)
    assert [(o["fate"], o["why"]) for o in out] == [("applied", None)]
    after = mail(cur, row["id"])
    assert (after["found_proof"], after["sender_proof"]) == ("domain", "name")
    assert after["created_application"] is not None
    assert state(cur, after["created_application"]) == ("applied", "sent")


def test_une_trouvee_sans_intitule_ou_chez_un_employeur_suivi_attend_avec_sa_raison(db, people):
    alice, _ = people
    cur = db.cursor()
    untitled = found_domain(cur, alice, found_title=None)
    candidature(cur, alice, company="Fjell", title="Trader Intern")
    other = found_domain(cur, alice, found_company="Fjell", subject="Thanks — Fjell")
    out = redecide(cur, alice, [item(untitled), item(other)], dry=False)
    whys = {o["id"]: o["why"] for o in out}
    assert whys == {untitled["id"]: "no_title", other["id"]: "other_post"}


def test_une_trouvee_dont_la_carte_existe_desormais_s_y_rattache(db, people):
    """La personne a ajouté la carte depuis : le message la rejoint, jamais une seconde carte."""
    alice, _ = people
    cur = db.cursor()
    row = found_domain(
        cur,
        alice,
        reading="rejection",
        step="rejected",
        quote="we will not be moving forward with your application",
    )
    app = candidature(cur, alice, company="Nordlys", title="Quant Research Intern")
    out = redecide(cur, alice, [item(row)], dry=False)
    assert [(o["fate"], o["application_id"], o["created_application"]) for o in out] == [
        ("applied", app, None)
    ]
    after = mail(cur, row["id"])
    assert (after["found_company"], after["application_id"]) == (None, app)
    assert state(cur, app) == ("rejected", "rejected")
