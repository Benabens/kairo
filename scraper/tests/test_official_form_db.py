"""Tests SQL — migration 112 : l'adresse du formulaire officiel d'une candidature, donnée par
la personne quand l'offre vient d'un agrégateur (série du 13/10/2026, point 14).

Sous le rôle `authenticated`, à deux comptes : chacun n'écrit que pour SA candidature, ne lit
que les siennes ; la base refuse elle-même une adresse d'agrégateur ou sans https.

Ignoré sans KAIRO_TEST_DB_URL (jamais la prod) — voir tests/pg/embedded.sh. Tout se joue dans
une transaction annulée à la fin.
"""

from __future__ import annotations

import os

import pytest

from tests.pgtenancy import add_offer, as_admin, as_anon, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

OFFICIAL = "https://job-boards.greenhouse.io/pinterest/jobs/7001"


@pytest.fixture
def cur():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    yield conn.cursor()
    conn.rollback()
    conn.close()


def tracked(cur, user_id: str) -> str:
    """Une offre vue sur un agrégateur, suivie par ce compte ; rend la candidature."""
    as_admin(cur)
    offer = add_offer(cur, company="Pinterest", source="ats:greenhouse:pinterest")
    as_user(cur, user_id)
    cur.execute(
        "insert into public.application (opportunity_id, status) values (%s, 'saved') "
        "returning id::text",
        (offer,),
    )
    return cur.fetchone()[0]


def refused(cur, sql: str, params: tuple = ()) -> bool:
    cur.execute("savepoint attempt")
    try:
        cur.execute(sql, params)
        blocked = cur.rowcount == 0
    except Exception:  # noqa: BLE001 — n'importe quel refus de la base
        blocked = True
    cur.execute("rollback to savepoint attempt")
    return blocked


INSERT = "insert into public.application_official_form (application_id, url) values (%s, %s)"


def test_a_person_says_where_to_apply_for_her_own_application(cur) -> None:
    alice = make_user(cur, "alice@example.com")
    application = tracked(cur, alice)
    as_user(cur, alice)
    cur.execute(INSERT, (application, OFFICIAL))
    cur.execute("select user_id::text, url from public.application_official_form")
    assert cur.fetchall() == [(alice, OFFICIAL)]
    # Elle change d'avis, puis la retire.
    cur.execute(
        "update public.application_official_form set url = %s where application_id = %s",
        ("https://careers.example.org/jobs/42", application),
    )
    assert cur.rowcount == 1
    cur.execute(
        "delete from public.application_official_form where application_id = %s", (application,)
    )
    assert cur.rowcount == 1


@pytest.mark.parametrize(
    "url",
    [
        "https://www.linkedin.com/jobs/view/4012345678",
        "https://fr.indeed.com/viewjob?jk=abc",
        "https://lnkd.in/abc",
        # Les mêmes, déguisées : point final du nom d'hôte, paramètres sans chemin.
        "https://www.linkedin.com./jobs/view/4012345678",
        "https://linkedin.com?currentJobId=42",
        "https://www.indeed.com#apply",
        "http://careers.example.org/jobs/1",
        "https://user:secret@careers.example.org/jobs/1",
        "careers.example.org/jobs/1",
        "https://localhost/jobs/1",
        "https://careers.example.org/jobs/1 onclick",
        "https://careers.example.org/" + "a" * 2100,
    ],
)
def test_the_base_itself_refuses_an_aggregator_or_an_unsafe_address(cur, url) -> None:
    alice = make_user(cur, "alice@example.com")
    application = tracked(cur, alice)
    as_user(cur, alice)
    assert refused(cur, INSERT, (application, url))


def test_no_account_reads_or_writes_for_another(cur) -> None:
    alice, bob = make_user(cur, "alice@example.com"), make_user(cur, "bob@example.com")
    hers, his = tracked(cur, alice), tracked(cur, bob)
    as_user(cur, alice)
    cur.execute(INSERT, (hers, OFFICIAL))

    as_user(cur, bob)
    cur.execute("select count(*) from public.application_official_form")
    assert cur.fetchone()[0] == 0
    assert refused(
        cur,
        "update public.application_official_form set url = %s where application_id = %s",
        ("https://evil.example.org/x", hers),
    )
    assert refused(
        cur, "delete from public.application_official_form where application_id = %s", (hers,)
    )
    # Ni pour la candidature d'un autre, ni en se faisant passer pour lui.
    as_user(cur, alice)
    assert refused(cur, INSERT, (his, OFFICIAL))
    assert refused(
        cur,
        "insert into public.application_official_form (application_id, user_id, url) "
        "values (%s, %s, %s)",
        (his, bob, OFFICIAL),
    )

    as_anon(cur)
    assert refused(cur, "select 1 from public.application_official_form")


def test_it_goes_with_the_application(cur) -> None:
    alice = make_user(cur, "alice@example.com")
    application = tracked(cur, alice)
    as_user(cur, alice)
    cur.execute(INSERT, (application, OFFICIAL))
    cur.execute("delete from public.application where id = %s", (application,))
    as_admin(cur)
    cur.execute("select count(*) from public.application_official_form")
    assert cur.fetchone()[0] == 0
