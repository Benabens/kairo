"""Tests SQL de la migration 192 (programmes de recherche, partie 1).

Le profil gagne ce que l'éligibilité lit — école, pays d'inscription, nationalités, année
d'études — lu et écrit par le seul compte (RLS `(select auth.uid())`), borné par la base ;
`research_read` est un type de job que seul un worker pose ; l'Inbox reconnaît le type
`research_program`, et l'éligibilité écrite dans la lecture d'un compte n'est vue que de lui.

Ignoré sans KAIRO_TEST_DB_URL (jamais la prod) — voir tests/pg/embedded.sh. Tout se joue dans
une transaction annulée à la fin.
"""

from __future__ import annotations

import json
import os

import pytest

from tests.pgtenancy import OWNER_ID, add_offer, as_admin, as_service, as_user, make_user, note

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
    alice, bob = make_user(cur, "alice@example.org"), make_user(cur, "bob@example.org")
    for user in (alice, bob):
        cur.execute("insert into public.profile (user_id, headline) values (%s, 'Stage')", (user,))
    return alice, bob


def refused(db, do, *, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        do(db.cursor())


def test_chaque_compte_ecrit_et_lit_ses_etudes_et_rien_d_autre(db, people) -> None:
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    cur.execute(
        "update public.profile set school = '  EPFL   Lausanne ', school_country = 'ch', "
        "citizenships = '{FR,IL}', study_year = 2"
    )
    assert cur.rowcount == 1  # la sienne seulement : celle de Bob n'est pas visible
    cur.execute("select school, school_country, citizenships, study_year from public.profile")
    assert cur.fetchall() == [("EPFL Lausanne", "CH", ["FR", "IL"], 2)]
    as_user(cur, bob)
    cur.execute("select school, citizenships from public.profile")
    assert cur.fetchall() == [(None, [])]
    # Le worker lit le profil d'un compte précis.
    as_service(cur)
    cur.execute("select citizenships from public.profile where user_id = %s", (alice,))
    assert cur.fetchone()[0] == ["FR", "IL"]


@pytest.mark.parametrize(
    ("column", "value", "why"),
    [
        ("school_country", "Suisse", "Pays d'inscription attendu"),
        ("citizenships", "{FR,france}", "Nationalités attendues"),
        ("citizenships", "{FR,CH,US,GB,DE,IT}", "cinq au plus"),
        ("study_year", "0", "entre 1 et 8"),
        ("study_year", "9", "entre 1 et 8"),
        ("school", "x" * 161, "trop long"),
    ],
)
def test_la_base_borne_ce_qu_un_compte_ecrit(db, people, column, value, why) -> None:
    alice, _ = people

    def write(cur) -> None:
        as_user(cur, alice)
        cur.execute(f"update public.profile set {column} = %s", (value,))

    refused(db, write, why=why)


def test_research_read_est_un_job_de_worker_pour_le_proprietaire(db, people) -> None:
    alice, _ = people
    cur = db.cursor()
    as_service(cur)
    cur.execute(
        "insert into public.llm_job (user_id, kind, backend, status, payload) "
        "values (%s, 'research_read', 'claude-cli', 'queued', '{}'::jsonb) returning kind",
        (OWNER_ID,),
    )
    assert cur.fetchone()[0] == "research_read"

    def enqueue(cur) -> None:
        as_user(cur, alice)
        cur.execute("select public.llm_job_enqueue('research_read', '{}'::jsonb)")

    refused(db, enqueue, why="")


def test_l_inbox_reconnait_le_type_et_l_eligibilite_reste_au_compte(db, people) -> None:
    alice, bob = people
    cur = db.cursor()
    as_service(cur)
    ssrf = add_offer(
        cur, "Student Summer Research Fellowship", "ETH Zurich",
        space="program", kind="research_program", source="custom:research",
    )  # fmt: skip
    gaps = [{"categorie": "ouverture", "exigence": "Ouvert", "statut": "acquis", "niveau": "ok"}]
    note(cur, alice, ssrf, 80, fit_verdict="ok", fit_gaps=json.dumps(gaps))
    note(cur, bob, ssrf, 80, fit_verdict="hors_cible", fit_gaps="[]")
    as_user(cur, alice)
    cur.execute(
        "select public.inbox_view(p_space => 'program', p_today => current_date, "
        "p_last_visit => now(), p_kinds => array['research_program'])"
    )
    view = cur.fetchone()[0]
    assert [r["id"] for r in view["rows"]] == [ssrf]
    assert "research_program" in json.dumps(view["kinds"])
    cur.execute("select fit_verdict from public.my_opportunity where id = %s", (ssrf,))
    assert cur.fetchone()[0] == "ok"
    as_user(cur, bob)
    cur.execute("select fit_verdict from public.my_opportunity where id = %s", (ssrf,))
    assert cur.fetchone()[0] == "hors_cible"


def test_le_texte_des_pages_reste_aux_workers(db, people) -> None:
    alice, _ = people
    cur = db.cursor()
    as_service(cur)
    offer = add_offer(
        cur,
        "SSRF",
        "ETH Zurich",
        space="program",
        kind="research_program",
        source="custom:research",
    )
    cur.execute(
        "insert into public.research_page (opportunity_id, url, body, text_hash) "
        "values (%s, 'https://inf.ethz.ch/ssrf', 'Applications close on 16 December 2026.', 'h')",
        (offer,),
    )

    def read(cur) -> None:
        as_user(cur, alice)
        cur.execute("select body from public.research_page")

    refused(db, read, why="permission denied")
