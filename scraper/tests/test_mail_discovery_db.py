"""Tests SQL des candidatures trouvées dans les e-mails (migration 176) — demande de Ben du
22/10/2026 : « que ça capte tout ce à quoi j'ai postulé ».

Un message qui ne se rattache à aucune candidature passe par `mail_discover` : employeur et
intitulé CITÉS (vérifiés par le worker), preuve de l'employeur, offre prouvée. La base rattache
le message à la même candidature si elle est déjà là, sinon la crée seule quand tout est prouvé,
sinon la laisse « à vérifier » ; la personne ajoute (`mail_found_add`, `mail_found_add_all`) ou
annule (`mail_found_undo`) sous son jeton. Jamais deux cartes pour la même candidature.

Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import hashlib
import json
import os
import uuid
from datetime import UTC, datetime, timedelta

import pytest

from tests.pgtenancy import OWNER_ID, add_offer, as_admin, as_service, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

# 10 h UTC du jour (de la veille avant 11 h) : même jour à Zurich et en UTC, jamais dans le futur.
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


def found(**over) -> dict:
    """Ce que le worker remet d'une candidature trouvée : jamais le corps."""
    key = hashlib.sha256(str(uuid.uuid4()).encode()).hexdigest()
    return {
        "channel": "gmail",
        "message_key": key,
        "received_at": NOW.isoformat(),
        "sender_domain": "greenhouse-mail.io",
        "subject": "Thank you for applying to Nordlys Capital",
        "reading": "ack",
        "quote": "Thank you for applying to the Quant Research Intern role at Nordlys Capital.",
        "step": "sent",
        "sure": True,
        "why": None,
        "found_company": "Nordlys Capital",
        "found_title": "Quant Research Intern",
        "found_offer": None,
        "found_proof": "platform",
        **over,
    }


def discover(cur, user: str, msg: dict) -> dict:
    as_service(cur, user)
    cur.execute(
        "select to_jsonb(m) from public.mail_discover(%s, %s::jsonb) m", (user, json.dumps(msg))
    )
    return cur.fetchone()[0]


def cards(cur, user: str) -> list[tuple]:
    """Les candidatures du compte : (entreprise, intitulé, statut, étape, envoyée le, source)."""
    as_admin(cur)
    cur.execute(
        "select o.company, o.title, a.status, a.current_step, a.applied_at, o.source "
        "from public.application a join public.opportunity o on o.id = a.opportunity_id "
        "where a.user_id = %s order by a.created_at, o.title",
        (user,),
    )
    return cur.fetchall()


def events(cur, app: str) -> list[tuple]:
    as_admin(cur)
    cur.execute(
        "select step, source from public.application_event where application_id = %s "
        "order by occurred_at, created_at",
        (app,),
    )
    return cur.fetchall()


def candidature(
    cur, user: str, company: str, title: str, *, status: str = "applied", days_ago: int = 3
) -> str:
    as_admin(cur)
    opp = add_offer(cur, title=title, company=company)
    app = str(uuid.uuid4())
    sent = NOW - timedelta(days=days_ago)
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


def subscribe(cur, user: str) -> None:
    as_admin(cur)
    cur.execute(
        "insert into public.subscription (user_id, plan, status, current_period_end) "
        "values (%s, 'pro', 'active', now() + interval '20 days')",
        (user,),
    )


def paywall(cur, on: bool) -> None:
    as_admin(cur)
    cur.execute("update public.kairo_config set paywall = %s", (on,))


# ---------------------------------------------------------------------------------------------
# L'intitulé comparable
# ---------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("title", "key"),
    [
        ("Software Engineer Intern – Summer 2027", "software engineer intern summer"),
        ("Stagiaire Data (H/F) 2026", "stagiaire data"),
        ("Werkstudent Quant (m/w/d)", "werkstudent quant"),
        ("Quant Researcher, all genders", "quant researcher"),
        ("Ingénieur·e Logiciel", "ingenieur e logiciel"),
        ("SWE Intern 2026/2027", "swe intern"),
        ("2027", ""),
    ],
)
def test_l_intitule_comparable_est_celui_de_l_app(db, title, key):
    cur = db.cursor()
    cur.execute("select public.mail_post_key(%s)", (title,))
    assert cur.fetchone()[0] == key


# ---------------------------------------------------------------------------------------------
# Créée seule quand tout est prouvé
# ---------------------------------------------------------------------------------------------


def test_un_accuse_prouve_cree_la_candidature_datee_du_message(db, people):
    alice, _ = people
    cur = db.cursor()
    row = discover(cur, alice, found())
    assert row["fate"] == "applied"
    assert row["decided_by"] == "kairo"
    assert row["created_application"] == row["application_id"]
    assert row["created_opportunity"] is not None
    assert cards(cur, alice) == [
        ("Nordlys Capital", "Quant Research Intern", "applied", "sent", NOW.date(), "custom:email")
    ]
    assert events(cur, row["application_id"]) == [("sent", "email")]
    # L'offre née de l'e-mail est privée au compte, rangée en stage (l'intitulé le dit).
    as_admin(cur)
    cur.execute(
        "select added_by, owner_only, space, kind, url from public.opportunity where id = %s",
        (row["created_opportunity"],),
    )
    assert cur.fetchone() == (uuid.UUID(alice), False, "internship", "internship", None)


def test_un_poste_qui_n_est_pas_un_stage_est_range_en_emploi(db, people):
    alice, _ = people
    cur = db.cursor()
    row = discover(cur, alice, found(found_title="Software Engineer, Infrastructure"))
    as_admin(cur)
    cur.execute("select space from public.opportunity where id = %s", (row["created_opportunity"],))
    assert cur.fetchone() == ("job",)


def test_un_refus_trouve_cree_la_candidature_refusee(db, people):
    alice, _ = people
    cur = db.cursor()
    row = discover(
        cur,
        alice,
        found(
            reading="rejection",
            step="rejected",
            quote="Unfortunately we will not be moving forward with your application.",
        ),
    )
    assert row["fate"] == "applied"
    assert cards(cur, alice)[0][2:4] == ("rejected", "rejected")
    assert events(cur, row["application_id"]) == [("rejected", "email")]


def test_un_entretien_trouve_pose_echeance_et_en_process(db, people):
    alice, _ = people
    cur = db.cursor()
    when = (NOW + timedelta(days=4)).replace(hour=14)
    row = discover(
        cur,
        alice,
        found(
            reading="interview",
            step="tech_interview",
            quote="We would like to invite you to a technical interview.",
            step_at=when.isoformat(),
            step_day=when.date().isoformat(),
            in_process=True,
        ),
    )
    assert row["fate"] == "applied"
    assert cards(cur, alice)[0][2:4] == ("interview", "tech_interview")
    as_admin(cur)
    cur.execute("select source_key from public.echeance where user_id = %s", (alice,))
    assert cur.fetchall() == [(f"email:{row['message_key']}",)]
    cur.execute("select company from public.company_process where user_id = %s", (alice,))
    assert cur.fetchall() == [("Nordlys Capital",)]


def test_l_offre_prouvee_est_celle_du_catalogue(db, people):
    alice, _ = people
    cur = db.cursor()
    as_admin(cur)
    offer = add_offer(cur, title="Quant Research Intern", company="Nordlys Capital")
    row = discover(cur, alice, found(found_offer=offer))
    assert row["created_opportunity"] is None
    as_admin(cur)
    cur.execute(
        "select opportunity_id from public.application where id = %s", (row["application_id"],)
    )
    assert cur.fetchone() == (uuid.UUID(offer),)


@pytest.mark.parametrize(
    "which", ["autre_employeur", "reservee_au_proprietaire", "privee_d_un_autre"]
)
def test_une_offre_que_le_compte_ne_voit_pas_ou_d_un_autre_employeur_n_est_pas_prise(
    db, people, which
):
    alice, bob = people
    cur = db.cursor()
    as_admin(cur)
    if which == "autre_employeur":
        offer = add_offer(cur, title="Quant Research Intern", company="Fjell Partners")
    elif which == "reservee_au_proprietaire":
        offer = add_offer(
            cur, title="Quant Research Intern", company="Nordlys Capital", owner_only=True
        )
    else:
        offer = add_offer(
            cur,
            title="Quant Research Intern",
            company="Nordlys Capital",
            added_by=bob,
            dedupe_hash=f"manual:{bob}:x",
        )
    row = discover(cur, alice, found(found_offer=offer))
    assert row["found_offer"] is None
    assert row["created_opportunity"] is not None


# ---------------------------------------------------------------------------------------------
# Jamais deux cartes pour la même candidature
# ---------------------------------------------------------------------------------------------


def test_la_meme_candidature_deja_la_recoit_le_message_sans_nouvelle_carte(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice, "Nordlys Capital", "Quant Research Intern 2026", days_ago=5)
    row = discover(cur, alice, found())  # « Quant Research Intern » : l'année mise à part
    assert row["application_id"] == app
    assert row["fate"] == "noted"  # accusé d'une candidature déjà envoyée (155)
    assert row["found_company"] is None
    assert len(cards(cur, alice)) == 1


def test_un_alias_du_reseau_reconnait_l_employeur(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice, "Nordlys Capital Management", "Quant Research Intern")
    as_user(cur, alice)
    cur.execute(
        "insert into reseau.organization (owner_id, name) values (%s, 'Nordlys') returning id",
        (alice,),
    )
    org = cur.fetchone()[0]
    for alias in ("Nordlys Capital Management", "Nordlys Capital"):
        cur.execute(
            "insert into reseau.organization_alias (owner_id, organization_id, alias) "
            "values (%s, %s, %s)",
            (alice, org, alias),
        )
    row = discover(
        cur,
        alice,
        found(
            reading="rejection",
            step="rejected",
            quote="Unfortunately we will not be moving forward.",
        ),
    )
    assert row["application_id"] == app
    assert row["fate"] == "applied"
    assert len(cards(cur, alice)) == 1


def test_un_accuse_d_un_autre_mois_cree_la_nouvelle_candidature(db, people):
    alice, _ = people
    cur = db.cursor()
    old = candidature(cur, alice, "Nordlys Capital", "Quant Research Intern", days_ago=60)
    row = discover(cur, alice, found())
    assert (row["fate"], row["why"]) == ("applied", None)
    assert row["created_application"] != old
    assert len(cards(cur, alice)) == 2


def test_un_refus_rejoint_la_candidature_envoyee_des_mois_avant(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice, "Nordlys Capital", "Quant Research Intern", days_ago=90)
    row = discover(
        cur,
        alice,
        found(
            reading="rejection", step="rejected", quote="Unfortunately we decided not to proceed."
        ),
    )
    assert row["application_id"] == app
    assert len(cards(cur, alice)) == 1


def test_la_carte_en_wishlist_passe_en_candidate(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice, "Nordlys Capital", "Quant Research Intern", status="saved")
    row = discover(cur, alice, found())
    assert row["application_id"] == app
    assert row["fate"] == "applied"
    assert cards(cur, alice)[0][2] == "applied"


def test_un_accuse_prouve_d_un_autre_poste_cree_sa_propre_candidature(db, people):
    alice, _ = people
    cur = db.cursor()
    swe = candidature(cur, alice, "Nordlys Capital", "Software Engineer Intern")
    row = discover(cur, alice, found())
    assert row["fate"] == "applied"
    assert row["created_application"] == row["application_id"]
    assert row["application_id"] != swe
    assert {c[:3] for c in cards(cur, alice)} == {
        ("Nordlys Capital", "Software Engineer Intern", "applied"),
        ("Nordlys Capital", "Quant Research Intern", "applied"),
    }


def test_un_accuse_sans_intitule_chez_un_employeur_ambigu_attend_avec_les_choix(db, people):
    alice, _ = people
    cur = db.cursor()
    old = candidature(cur, alice, "Nordlys Capital", "Quant Trader", days_ago=90)
    recent = candidature(cur, alice, "Nordlys Capital", "Software Engineer C++", days_ago=2)
    row = discover(cur, alice, found(found_title=None, title_guess=False))
    assert (row["fate"], row["why"], row["application_id"]) == (
        "pending",
        "ambiguous",
        None,
    )
    assert set(row["candidates"]) == {old, recent}


def lab_request(cur, user: str, company: str, title: str) -> str:
    """Une demande à un labo (211) au Pipeline, en Repéré : offre privée `lab_request`."""
    as_admin(cur)
    cur.execute(
        "insert into public.opportunity (id, title, company, url, kind, space, source, "
        "dedupe_hash, added_by) values (gen_random_uuid(), %s, %s, 'https://csail.mit.edu/lab', "
        "'lab_request', 'program', 'custom:lab', 'manual:lab', %s) returning id",
        (title, company, user),
    )
    app = str(uuid.uuid4())
    cur.execute(
        "insert into public.application (id, user_id, opportunity_id, status, current_step) "
        "values (%s, %s, %s, 'saved', 'wishlist')",
        (app, user, cur.fetchone()[0]),
    )
    return app


@pytest.mark.parametrize("title", [None, "Stage de recherche — CSAIL"])
def test_une_demande_a_un_labo_ne_recoit_jamais_un_accuse_par_le_nom_de_l_etablissement(
    db, people, title
):
    # 211 : seule carte de l'établissement, la demande au labo ne se rattache que par l'adresse
    # exacte saisie — ni par le nom (découverte, 207), ni par le même intitulé (202).
    alice, _ = people
    cur = db.cursor()
    lab = lab_request(cur, alice, "MIT", "Stage de recherche — CSAIL")
    row = discover(
        cur,
        alice,
        found(
            found_company="MIT",
            found_title=title,
            title_guess=False,
            subject="Thank you for applying to MIT",
            quote="Thank you for applying to MIT.",
        ),
    )
    assert row["application_id"] != lab
    assert lab not in (row["candidates"] or [])
    as_admin(cur)
    cur.execute("select status from public.application where id = %s", (lab,))
    assert cur.fetchone() == ("saved",)


def test_le_meme_message_relu_ne_cree_rien_de_plus(db, people):
    alice, _ = people
    cur = db.cursor()
    msg = found()
    first = discover(cur, alice, msg)
    again = discover(cur, alice, msg)
    assert again["id"] == first["id"]
    assert len(cards(cur, alice)) == 1


def test_l_accuse_cree_la_carte_et_le_refus_qui_suit_s_y_rattache(db, people):
    alice, _ = people
    cur = db.cursor()
    ack = discover(cur, alice, found(received_at=(NOW - timedelta(days=40)).isoformat()))
    no = discover(
        cur,
        alice,
        found(reading="rejection", step="rejected", quote="Unfortunately, we will not proceed."),
    )
    assert no["application_id"] == ack["created_application"]
    assert no["created_application"] is None
    assert cards(cur, alice)[0][2] == "rejected"
    assert len(cards(cur, alice)) == 1


# ---------------------------------------------------------------------------------------------
# À vérifier : ce qui n'est pas prouvé attend la personne
# ---------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("over", "why"),
    [
        ({"sure": False, "why": "sender"}, "sender"),
        ({"found_proof": None}, "domain"),
        ({"sure": False, "why": "reading"}, "reading"),
        ({"quote": None}, "reading"),
        ({"reading": "offer", "step": "offer", "quote": "We are delighted to offer you"}, "offer"),
        ({"found_title": None}, "no_title"),
    ],
)
def test_ce_qui_n_est_pas_prouve_attend_la_personne(db, people, over, why):
    alice, _ = people
    cur = db.cursor()
    row = discover(cur, alice, found(**over))
    assert row["fate"] == "pending"
    assert row["why"] == why
    assert row["application_id"] is None
    assert cards(cur, alice) == []


def test_la_personne_ajoute_en_un_clic_et_tape_l_intitule_manquant(db, people):
    alice, _ = people
    cur = db.cursor()
    unproven = discover(cur, alice, found(found_proof=None))
    untitled = discover(cur, alice, found(found_title=None, found_company="Fjell Partners"))
    as_user(cur, alice)
    cur.execute("select to_jsonb(m) from public.mail_found_add(%s) m", (unproven["id"],))
    added = cur.fetchone()[0]
    assert added["fate"] == "applied"
    assert added["decided_by"] == "person"
    refused(
        db,
        lambda c: (
            as_user(c, alice),
            c.execute("select public.mail_found_add(%s)", (untitled["id"],)),
        ),
        why="intitulé",
    )
    as_user(cur, alice)
    cur.execute(
        "select to_jsonb(m) from public.mail_found_add(%s, 'Data Analyst') m", (untitled["id"],)
    )
    assert cur.fetchone()[0]["fate"] == "applied"
    assert {c[:2] for c in cards(cur, alice)} == {
        ("Nordlys Capital", "Quant Research Intern"),
        ("Fjell Partners", "Data Analyst"),
    }


def test_tout_ajouter_cree_une_seule_carte_par_candidature(db, people):
    alice, _ = people
    cur = db.cursor()
    discover(
        cur, alice, found(found_proof=None, received_at=(NOW - timedelta(days=20)).isoformat())
    )
    discover(
        cur,
        alice,
        found(
            found_proof=None,
            reading="rejection",
            step="rejected",
            quote="Unfortunately, we will not proceed.",
        ),
    )
    discover(
        cur,
        alice,
        found(
            found_proof=None,
            reading="offer",
            step="offer",
            found_company="Fjell Partners",
            quote="We are delighted to offer",
        ),
    )
    as_user(cur, alice)
    cur.execute("select count(*) from public.mail_found_add_all()")
    assert cur.fetchone() == (2,)
    # L'accusé a créé la carte, le refus s'y est rattaché ; l'offre attend, une par une.
    assert [c[:3] for c in cards(cur, alice)] == [
        ("Nordlys Capital", "Quant Research Intern", "rejected")
    ]
    as_user(cur, alice)
    cur.execute("select count(*) from public.mail_message where fate = 'pending'")
    assert cur.fetchone() == (1,)


# ---------------------------------------------------------------------------------------------
# Annuler, et rien d'autre de supprimé
# ---------------------------------------------------------------------------------------------


def test_annuler_retire_la_carte_creee_et_son_offre_privee(db, people):
    alice, _ = people
    cur = db.cursor()
    row = discover(
        cur,
        alice,
        found(
            reading="assessment",
            step="oa",
            quote="Please complete the online assessment.",
            in_process=True,
        ),
    )
    as_user(cur, alice)
    cur.execute("select to_jsonb(m) from public.mail_found_undo(%s) m", (row["id"],))
    undone = cur.fetchone()[0]
    assert undone["fate"] == "undone"
    assert undone["created_application"] is None
    assert cards(cur, alice) == []
    as_admin(cur)
    cur.execute(
        "select count(*) from public.opportunity where id = %s", (row["created_opportunity"],)
    )
    assert cur.fetchone() == (0,)
    cur.execute("select count(*) from public.echeance where user_id = %s", (alice,))
    assert cur.fetchone() == (0,)
    cur.execute("select count(*) from public.company_process where user_id = %s", (alice,))
    assert cur.fetchone() == (0,)
    # Et s'ajoute de nouveau, d'un clic.
    as_user(cur, alice)
    cur.execute("select fate from public.mail_found_add(%s)", (row["id"],))
    assert cur.fetchone() == ("applied",)


def test_une_carte_touchee_depuis_reste_seule_l_etape_part(db, people):
    alice, _ = people
    cur = db.cursor()
    row = discover(cur, alice, found())
    as_user(cur, alice)
    cur.execute(
        "insert into public.application_event (application_id, step, occurred_at) "
        "values (%s, 'followed_up', now())",
        (row["application_id"],),
    )
    cur.execute("select to_jsonb(m) from public.mail_found_undo(%s) m", (row["id"],))
    undone = cur.fetchone()[0]
    assert undone["fate"] == "undone"
    assert len(cards(cur, alice)) == 1
    assert events(cur, row["application_id"]) == [("followed_up", "manual")]


# ---------------------------------------------------------------------------------------------
# Chacun ses candidatures trouvées ; paywall
# ---------------------------------------------------------------------------------------------


def test_chacun_ne_voit_et_n_ajoute_que_les_siennes(db, people):
    alice, bob = people
    cur = db.cursor()
    pending = discover(cur, alice, found(found_proof=None))
    made = discover(cur, alice, found(found_company="Fjell Partners"))
    as_user(cur, bob)
    cur.execute("select count(*) from public.mail_message")
    assert cur.fetchone() == (0,)
    cur.execute(
        "select count(*) from public.opportunity where id = %s", (made["created_opportunity"],)
    )
    assert cur.fetchone() == (0,)
    for call, arg in (("mail_found_add(%s)", pending["id"]), ("mail_found_undo(%s)", made["id"])):
        refused(
            db,
            lambda c, call=call, arg=arg: (
                as_user(c, bob),
                c.execute(f"select public.{call}", (arg,)),
            ),
            why="introuvable",
        )
    # Un compte n'appelle pas la fonction du worker.
    refused(
        db,
        lambda c: (
            as_user(c, alice),
            c.execute("select public.mail_discover(%s, '{}'::jsonb)", (alice,)),
        ),
        why="permission denied",
    )


def test_sans_abonnement_rien_ne_se_cree_ni_ne_s_ajoute_ni_ne_s_annule(db, people):
    alice, bob = people
    cur = db.cursor()
    pending = discover(cur, bob, found(found_proof=None))
    made = discover(cur, bob, found(found_company="Fjell Partners"))
    subscribe(cur, alice)
    paywall(cur, True)
    # Le worker non plus ne crée rien pour un compte sans accès.
    refused(db, lambda c: discover(c, bob, found(found_company="Kvitt AS")), why="Abonnement")
    for call in ("mail_found_add(%s)", "mail_found_undo(%s)"):
        refused(
            db,
            lambda c, call=call: (
                as_user(c, bob),
                c.execute(
                    f"select public.{call}", (pending["id"] if "add" in call else made["id"],)
                ),
            ),
            why="Abonnement",
        )
    refused(
        db,
        lambda c: (as_user(c, bob), c.execute("select public.mail_found_add_all()")),
        why="Abonnement",
    )
    mine = discover(cur, alice, found(found_proof=None))
    as_user(cur, alice)
    cur.execute("select fate from public.mail_found_add(%s)", (mine["id"],))
    assert cur.fetchone() == ("applied",)


# ---------------------------------------------------------------------------------------------
# Les offres de l'employeur, pour le worker
# ---------------------------------------------------------------------------------------------


def test_les_offres_de_l_employeur_et_celle_que_designe_un_lien(db, people):
    alice, _ = people
    cur = db.cursor()
    as_admin(cur)
    kept = add_offer(
        cur,
        title="Quant Research Intern",
        company="Nordlys Capital",
        url="https://boards.greenhouse.io/nordlys/jobs/4012345",
    )
    copy = add_offer(
        cur,
        title="Quant Research Intern",
        company="Nordlys Capital",
        url="https://www.linkedin.com/jobs/view/999",
        duplicate_of=kept,
    )
    add_offer(cur, title="Trader", company="Nordlys Capital", owner_only=True)
    add_offer(cur, title="Quant Research Intern", company="Fjell Partners")
    as_service(cur, alice)
    cur.execute(
        "select id::text, title, by_link from public.mail_offers_of(%s, 'Nordlys Capital', %s)",
        (alice, ["https://job-boards.greenhouse.io/nordlys/jobs/4012345?gh_src=mail"]),
    )
    assert cur.fetchall() == [(kept, "Quant Research Intern", True)]
    assert copy != kept
    # Le propriétaire voit aussi l'offre qui lui est réservée.
    cur.execute("select count(*) from public.mail_offers_of(%s, 'Nordlys Capital')", (OWNER_ID,))
    assert cur.fetchone() == (2,)


def test_le_plafond_d_offres_privees_laisse_la_candidature_a_verifier(db, people):
    alice, _ = people
    cur = db.cursor()
    as_admin(cur)
    cur.execute(
        "insert into public.opportunity (dedupe_hash, title, company, source, added_by) "
        "select 'manual:' || %s || ':' || g, 'Offre ' || g, 'Acme', 'custom:manual', %s "
        "from generate_series(1, public.kairo_private_offer_cap()) g",
        (alice, alice),
    )
    row = discover(cur, alice, found())
    assert (row["fate"], row["why"]) == ("pending", "limit")
    assert cards(cur, alice) == []


def test_annuler_ne_retire_pas_une_carte_ou_la_personne_prepare_un_entretien(db, people):
    alice, _ = people
    cur = db.cursor()
    row = discover(cur, alice, found())
    as_admin(cur)
    cur.execute(
        "select column_name from information_schema.columns where table_schema = 'public' "
        "and table_name = 'interview' and is_nullable = 'NO' and column_default is null"
    )
    required = {c for (c,) in cur.fetchall()}
    assert required <= {"id", "user_id", "company"}, required
    cur.execute(
        "insert into public.interview (user_id, company, application_id) values (%s, %s, %s)",
        (alice, "Nordlys Capital", row["application_id"]),
    )
    as_user(cur, alice)
    cur.execute("select to_jsonb(m) from public.mail_found_undo(%s) m", (row["id"],))
    assert cur.fetchone()[0]["fate"] == "undone"
    assert len(cards(cur, alice)) == 1  # la carte reste, seule l'étape de l'e-mail part
    as_admin(cur)
    cur.execute(
        "select count(*) from public.interview where application_id = %s", (row["application_id"],)
    )
    assert cur.fetchone() == (1,)


def test_une_offre_copie_d_une_autre_rejoint_la_carte_de_l_offre_gardee(db, people):
    alice, _ = people
    cur = db.cursor()
    app = candidature(cur, alice, "Nordlys Capital", "Quant Research Intern (London)")
    as_admin(cur)
    cur.execute("select opportunity_id from public.application where id = %s", (app,))
    kept = cur.fetchone()[0]
    copy = add_offer(
        cur, title="Quant Research Intern", company="Nordlys Capital", duplicate_of=kept
    )
    row = discover(cur, alice, found(found_offer=copy))
    assert row["application_id"] == app
    assert len(cards(cur, alice)) == 1


def test_une_offre_retiree_ne_se_retrouve_que_par_un_lien_du_message(db, people):
    alice, _ = people
    cur = db.cursor()
    as_admin(cur)
    gone = add_offer(
        cur,
        title="Quant Research Intern",
        company="Nordlys Capital",
        url="https://boards.greenhouse.io/nordlys/jobs/4099999",
        expired_at=NOW,
        expired_reason="api_gone",
    )
    as_service(cur, alice)
    cur.execute("select count(*) from public.mail_offers_of(%s, 'Nordlys Capital')", (alice,))
    assert cur.fetchone() == (0,)
    cur.execute(
        "select id::text, by_link from public.mail_offers_of(%s, 'Nordlys Capital', %s)",
        (alice, ["https://boards.greenhouse.io/nordlys/jobs/4099999"]),
    )
    assert cur.fetchall() == [(gone, True)]
