"""Tests SQL de la migration 193 (écrire à un labo).

Chaque compte tient SES responsables de labo, lit SES publications et SES brouillons ; il n'écrit
jamais ce que le worker écrit (publications, brouillons, état des demandes) ; une demande de
brouillon est bornée (1 à 3 publications du responsable, 8 par jour) ; le job part sur le bon
backend (propriétaire → abonnement, autre compte → API).

Ignoré sans KAIRO_TEST_DB_URL (jamais la prod) — voir tests/pg/embedded.sh. Tout se joue dans
une transaction annulée à la fin.
"""

from __future__ import annotations

import os

import pytest

from tests.pgtenancy import OWNER_ID, as_admin, as_service, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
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


def refused(db, do, *, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        do(db.cursor())


def add_contact(cur, user: str, author_ref: str | None = "0000-0002-1825-0097") -> str:
    as_user(cur, user)
    cur.execute(
        "insert into public.lab_contact (first_name, last_name, institution, page_url, author_ref) "
        "values ('Ada', ' Lovelace ', 'EPFL', 'https://lab.epfl.ch/', %s) returning id",
        (author_ref,),
    )
    return cur.fetchone()[0]


def add_papers(cur, user: str, contact: str, n: int = 4) -> list[str]:
    as_service(cur)
    ids = []
    for i in range(1, n + 1):
        work = f"https://openalex.org/W{i}"
        cur.execute(
            "insert into public.lab_paper (user_id, lab_contact_id, work_id, title, url) "
            "values (%s, %s, %s, %s, %s)",
            (user, contact, work, f"Paper {i}", work),
        )
        ids.append(work)
    return ids


def test_chaque_compte_ne_voit_que_ses_responsables(db, people) -> None:
    alice, bob = people
    cur = db.cursor()
    contact = add_contact(cur, alice)
    cur.execute("select last_name from public.lab_contact")
    assert cur.fetchall() == [("Lovelace",)]  # nettoyé par la base
    as_user(cur, bob)
    cur.execute("select count(*) from public.lab_contact")
    assert cur.fetchone()[0] == 0
    cur.execute("update public.lab_contact set institution = 'X' where id = %s", (contact,))
    assert cur.rowcount == 0


def test_le_compte_n_ecrit_jamais_ce_qu_ecrit_le_worker(db, people) -> None:
    alice, _ = people
    contact = add_contact(db.cursor(), alice)

    def mark(cur) -> None:
        as_user(cur, alice)
        cur.execute(
            "update public.lab_contact set papers_requested_at = now() where id = %s", (contact,)
        )

    def paper(cur) -> None:
        as_user(cur, alice)
        cur.execute(
            "insert into public.lab_paper (user_id, lab_contact_id, work_id, title, url) "
            "values (%s, %s, 'https://openalex.org/W9', 'x', 'https://openalex.org/W9')",
            (alice, contact),
        )

    def draft(cur) -> None:
        as_user(cur, alice)
        cur.execute(
            "insert into public.lab_draft (user_id, lab_contact_id, papers) values (%s, %s, '{a}')",
            (alice, contact),
        )

    for do in (mark, paper, draft):
        refused(db, do, why="permission denied")


def test_la_base_refuse_un_identifiant_qui_n_en_est_pas_un(db, people) -> None:
    alice, _ = people
    refused(db, lambda cur: add_contact(cur, alice, "Ada Lovelace"), why="lab_contact_author_check")


def test_demander_les_publications_ouvre_le_job_du_bon_backend(db, people) -> None:
    alice, _ = people
    cur = db.cursor()
    contact = add_contact(cur, alice)
    as_user(cur, alice)
    cur.execute("select public.lab_request_papers(%s)", (contact,))
    job = cur.fetchone()[0]
    as_service(cur)
    cur.execute("select kind, backend from public.llm_job where id = %s", (job,))
    assert cur.fetchone() == ("lab_contact", "sdk")
    cur.execute(
        "select papers_requested_at is not null from public.lab_contact where id = %s", (contact,)
    )
    assert cur.fetchone()[0] is True
    # Le propriétaire : sur son abonnement.
    owner_contact = add_contact(cur, OWNER_ID)
    as_user(cur, OWNER_ID, "abensur.benjamin@gmail.com")
    cur.execute("select public.lab_request_papers(%s)", (owner_contact,))
    owner_job = cur.fetchone()[0]
    as_service(cur)
    cur.execute("select backend from public.llm_job where id = %s", (owner_job,))
    assert cur.fetchone()[0] == "claude-cli"


def test_sans_identifiant_pas_de_lecture(db, people) -> None:
    alice, _ = people
    contact = add_contact(db.cursor(), alice, None)

    def ask(cur) -> None:
        as_user(cur, alice)
        cur.execute("select public.lab_request_papers(%s)", (contact,))

    refused(db, ask, why="identifiant ORCID ou OpenAlex manquant")


def test_un_brouillon_cite_ses_publications_et_reste_borne(db, people) -> None:
    alice, bob = people
    cur = db.cursor()
    contact = add_contact(cur, alice)
    papers = add_papers(cur, alice, contact)

    def ask(user: str, chosen: list[str]):
        def run(c) -> None:
            as_user(c, user)
            c.execute("select public.lab_request_draft(%s, %s)", (contact, chosen))

        return run

    refused(db, ask(alice, []), why="de 1 à 3 publications")
    refused(db, ask(alice, papers[:4]), why="de 1 à 3 publications")
    refused(db, ask(alice, ["https://openalex.org/W999"]), why="publication inconnue")
    refused(db, ask(bob, papers[:1]), why="responsable inconnu")
    as_user(cur, alice)
    cur.execute("select public.lab_request_draft(%s, %s)", (contact, papers[:2]))
    draft = cur.fetchone()[0]
    cur.execute("select status, papers from public.lab_draft where id = %s", (draft,))
    assert cur.fetchone() == ("queued", papers[:2])
    as_user(cur, bob)
    cur.execute("select count(*) from public.lab_draft")
    assert cur.fetchone()[0] == 0


def test_huit_brouillons_par_jour(db, people) -> None:
    alice, _ = people
    cur = db.cursor()
    contact = add_contact(cur, alice)
    papers = add_papers(cur, alice, contact, 1)
    as_service(cur)
    for _ in range(8):
        cur.execute(
            "insert into public.lab_draft (user_id, lab_contact_id, papers) values (%s, %s, %s)",
            (alice, contact, papers),
        )

    def ninth(c) -> None:
        as_user(c, alice)
        c.execute("select public.lab_request_draft(%s, %s)", (contact, papers))

    refused(db, ninth, why="lab_draft_cap")


def test_sans_abonnement_aucune_demande_meme_avec_un_job_ouvert(db, people) -> None:
    """Les deux RPC écrivent en `security definer` : la garde du paywall (140) passe aussi sur
    ce qu'elles écrivent, pas seulement sur le job qu'elles ouvrent (déjà ouvert : rien
    d'inséré)."""
    _, bob = people
    cur = db.cursor()
    contact = add_contact(cur, bob)
    papers = add_papers(cur, bob, contact, 1)
    as_service(cur)
    cur.execute(
        "insert into public.llm_job (user_id, kind, backend, payload) "
        "values (%s, 'lab_contact', 'sdk', '{}')",
        (bob,),
    )
    as_admin(cur)
    cur.execute("update public.kairo_config set paywall = true")

    def ask_papers(c) -> None:
        as_user(c, bob)
        c.execute("select public.lab_request_papers(%s)", (contact,))

    def ask_draft(c) -> None:
        as_user(c, bob)
        c.execute("select public.lab_request_draft(%s, %s)", (contact, papers))

    refused(db, ask_papers, why="Abonnement Kairo requis")
    refused(db, ask_draft, why="Abonnement Kairo requis")


def test_le_courrier_ne_rattache_une_demande_a_un_labo_que_par_l_adresse_saisie(db, people) -> None:
    alice, _ = people
    cur = db.cursor()
    as_admin(cur)
    cur.execute(
        "insert into public.opportunity (id, title, company, url, kind, space, source, "
        "dedupe_hash, added_by) values (gen_random_uuid(), 'Stage de recherche — CSAIL', 'MIT', "
        "'https://csail.mit.edu/lab', 'lab_request', 'program', 'custom:lab', 'manual:x', %s) "
        "returning id",
        (alice,),
    )
    offer = cur.fetchone()[0]
    cur.execute(
        "insert into public.application (user_id, opportunity_id, status) "
        "values (%s, %s, 'applied')",
        (alice, offer),
    )
    as_user(cur, alice)
    cur.execute(
        "insert into public.lab_contact (first_name, last_name, institution, page_url, email, "
        "opportunity_id) values ('Ada', 'Lovelace', 'MIT', 'https://csail.mit.edu/lab', "
        "'Ada@CSAIL.mit.edu', %s)",
        (offer,),
    )
    as_service(cur)
    cur.execute(
        "select url, keys, domains, senders from public.mail_candidates(%s) "
        "where title = 'Stage de recherche — CSAIL'",
        (alice,),
    )
    assert cur.fetchone() == (None, [], [], ["ada@csail.mit.edu"])
    cur.execute("select count(*) from public.mail_offers_of(%s, 'MIT', '{}')", (alice,))
    assert cur.fetchone()[0] == 0


def test_une_reponse_de_labo_appliquee_n_apprend_aucun_domaine_a_l_etablissement(
    db, people
) -> None:
    # Une réponse de labo appliquée à la main ne fait pas du domaine de l'université un domaine
    # « connu » des autres cartes de l'établissement (jamais par le domaine, RAPPORT partie 2) :
    # sinon tout message de @mit.edu se rattacherait seul à la carte du programme.
    alice, _ = people
    cur = db.cursor()
    as_admin(cur)
    ids = {}
    for title, kind, url in (
        ("Stage de recherche — CSAIL", "lab_request", "https://csail.mit.edu/lab"),
        ("MIT Summer Research Program", "research_program", "https://oge.mit.edu/msrp"),
    ):
        cur.execute(
            "insert into public.opportunity (id, title, company, url, kind, space, source, "
            "dedupe_hash, added_by) values (gen_random_uuid(), %s, 'MIT', %s, %s, 'program', "
            "'custom:lab', %s, %s) returning id",
            (title, url, kind, f"manual:{kind}", alice),
        )
        offer = cur.fetchone()[0]
        cur.execute(
            "insert into public.application (user_id, opportunity_id, status) "
            "values (%s, %s, 'applied') returning id",
            (alice, offer),
        )
        ids[kind] = cur.fetchone()[0]
    cur.execute(
        "insert into public.mail_message (user_id, channel, message_key, received_at, "
        "sender_domain, reading, fate, step, decided_by, application_id) values "
        "(%s, 'gmail', repeat('a', 64), now(), 'csail.mit.edu', 'other', 'applied', 'replied', "
        "'person', %s)",
        (alice, ids["lab_request"]),
    )
    as_service(cur)
    cur.execute(
        "select domains from public.mail_candidates(%s) where application_id = %s",
        (alice, ids["research_program"]),
    )
    assert cur.fetchone() == ([],)
