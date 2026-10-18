"""Tests SQL de « en process » par entreprise (migration 126) — test réel du 17/10 (#38) :
Kairo a préparé QRT et Squarepoint alors que Ben y était déjà en process (OA, candidatures
faites hors Kairo).

Une table par compte : chacun n'y lit et n'y écrit que ses lignes ; ni un visiteur sans
session ni un worker n'y ont accès. Une entreprise se reconnaît par son nom normalisé
(`reseau.organization_match_key`) et par les alias EXPLICITES que le compte a posés dans
son Réseau — jamais par ressemblance.

Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import os
from datetime import date

import pytest

from tests.pgtenancy import as_admin, as_anon, as_service, as_user, make_user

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


def put(cur, company: str, since: date | None = None, note: str | None = None) -> dict:
    cur.execute(
        "select id, company, since, note from public.company_process_set(%s, %s, %s)",
        (company, since, note),
    )
    row = cur.fetchone()
    return {"id": row[0], "company": row[1], "since": row[2], "note": row[3]}


def listed(cur) -> list[tuple]:
    cur.execute("select company, since, note, keys from public.company_process_list()")
    return cur.fetchall()


def refused(db, do, *, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        do(db.cursor())


def test_chacun_ses_entreprises_en_process(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    put(cur, "Qube Research & Technologies", date(2026, 10, 12), "OA envoyé le 12/10")
    as_user(cur, bob)
    put(cur, "Squarepoint Capital")
    assert [r[0] for r in listed(cur)] == ["Squarepoint Capital"]
    cur.execute("delete from public.company_process")
    assert cur.rowcount == 1  # la sienne seulement
    as_user(cur, alice)
    assert listed(cur) == [(
        "Qube Research & Technologies", date(2026, 10, 12), "OA envoyé le 12/10",
        ["qube research technologies"],
    )]
    refused(
        db,
        lambda c: (
            as_user(c, bob),
            c.execute(
                "insert into public.company_process (user_id, company) values (%s, 'X')", (alice,)
            ),
        ),
        why="row-level security",
    )


def test_la_meme_entreprise_ecrite_autrement_est_la_meme_ligne(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    first = put(cur, "Squarepoint Capital", date(2026, 10, 1))
    again = put(cur, "  squarepoint   CAPITAL ", date(2026, 10, 15), "entretien technique")
    assert again["id"] == first["id"]
    # Le nom tel qu'écrit la dernière fois, espaces resserrés.
    assert listed(cur) == [
        ("squarepoint CAPITAL", date(2026, 10, 15), "entretien technique", ["squarepoint capital"]),
    ]
    # Sans date : aujourd'hui ; jamais une date dans le futur.
    cur.execute("select since = current_date from public.company_process_set('Optiver')")
    assert cur.fetchone() == (True,)
    refused(db, lambda c: (as_user(c, alice), put(c, "Optiver", date(2999, 1, 1))),
            why="company_process_since_check")


def test_les_alias_explicites_du_reseau_et_rien_d_autre(db, people):
    """QRT : l'organisation du Réseau « QRT » porte l'alias « Qube Research & Technologies »
    (lien posé par la personne depuis une offre). « Qube » seul n'est pas un alias."""
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    cur.execute("insert into reseau.organization (name) values ('QRT') returning id")
    qrt = cur.fetchone()[0]
    cur.execute(
        "insert into reseau.organization_alias (organization_id, alias) values (%s, %s)",
        (qrt, "Qube Research & Technologies"),
    )
    put(cur, "QRT", note="OA")
    assert listed(cur)[0][3] == ["qrt", "qube research technologies"]
    # Le Réseau de Bob ne change rien pour Alice, ni l'inverse.
    as_user(cur, bob)
    put(cur, "QRT")
    assert listed(cur)[0][3] == ["qrt"]


def test_une_note_courte_et_un_nom(db, people):
    alice, _ = people
    for company, note in (("   ", None), ("QRT", "x" * 501)):
        refused(db, lambda c, company=company, note=note: (as_user(c, alice), put(c, company,
                note=note)), why="company_process_")


def test_ni_visiteur_ni_worker(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    put(cur, "QRT")
    for become in (as_anon, as_service):
        refused(
            db,
            lambda c, become=become: (become(c), c.execute("select 1 from public.company_process")),
            why="permission denied",
        )
