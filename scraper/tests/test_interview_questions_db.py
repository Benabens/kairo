"""Tests SQL de la banque de questions (migration 195) : l'état de révision d'une question et ses
compétences posées à la main, par compte.

Tout est PRIVÉ, comme les Entretiens (142) : chaque compte ne lit et n'écrit que ses lignes ;
ni un visiteur sans session ni un worker (service_role) n'y ont accès ; une ligne appartient
toujours au compte de sa question (clé étrangère composée), quel que soit le compte qui écrit.

Les questions de ces tests sont INVENTÉES. Deux comptes, rôles et claims comme les pose
PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import os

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


def refused(db, do, *, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        do(db.cursor())


def question(cur, title: str = "What is a hash map?") -> str:
    """Un entretien et une question à lui, sous le compte courant."""
    cur.execute(
        "insert into public.interview (company, kind) "
        "values ('Acme Capital', 'technical') returning id"
    )
    interview_id = cur.fetchone()[0]
    cur.execute(
        "insert into public.interview_exercise (interview_id, title) values (%s, %s) returning id",
        (interview_id, title),
    )
    return str(cur.fetchone()[0])


def mark(cur, exercise_id: str, status: str) -> tuple:
    cur.execute("select * from public.interview_review_mark(%s, %s)", (exercise_id, status))
    return cur.fetchone()


def test_une_revision_s_enregistre_d_un_coup_et_se_compte(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    q = question(cur)
    status, reviewed_at, count = mark(cur, q, "learning")
    assert (status, count) == ("learning", 1)
    assert reviewed_at is not None
    status, _, count = mark(cur, q, "mastered")
    assert (status, count) == ("mastered", 2)
    cur.execute("select count(*) from public.interview_review where exercise_id = %s", (q,))
    assert cur.fetchone()[0] == 1  # une ligne par question
    refused(
        db, lambda c: (as_user(c, alice), mark(c, q, "oublie")), why="interview_review_status_check"
    )


def test_la_reponse_modele_et_les_notes_sont_a_la_personne(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    q = question(cur)
    cur.execute(
        "insert into public.interview_review (exercise_id, model_answer, notes) "
        "values (%s, 'O(1) en moyenne', 'revoir')",
        (q,),
    )
    as_user(cur, bob)
    cur.execute("select count(*) from public.interview_review")
    assert cur.fetchone()[0] == 0
    cur.execute("update public.interview_review set notes = 'pris'")
    assert cur.rowcount == 0
    cur.execute("delete from public.interview_review")
    assert cur.rowcount == 0
    as_user(cur, alice)
    cur.execute("select model_answer, notes from public.interview_review")
    assert cur.fetchone() == ("O(1) en moyenne", "revoir")


def test_on_ne_revise_ni_ne_tague_la_question_d_un_autre_compte(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    q = question(cur)
    # La clé étrangère composée (question, compte) : pour Bob, cette question n'existe pas.
    refused(
        db,
        lambda c: (as_user(c, bob), mark(c, q, "mastered")),
        why="interview_review_exercise_fkey",
    )
    refused(
        db,
        lambda c: (
            as_user(c, bob),
            c.execute(
                "insert into public.interview_tag (exercise_id, tag) values (%s, 'sql')", (q,)
            ),
        ),
        why="interview_tag_exercise_fkey",
    )
    # Écrire au nom d'Alice : refusé par la RLS.
    refused(
        db,
        lambda c: (
            as_user(c, bob),
            c.execute(
                "insert into public.interview_tag (user_id, exercise_id, tag) "
                "values (%s, %s, 'sql')",
                (alice, q),
            ),
        ),
        why="row-level security",
    )


def test_les_tags_poses_retires_et_crees(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    q = question(cur)
    cur.execute("insert into public.interview_tag (exercise_id, tag) values (%s, 'c++')", (q,))
    cur.execute(
        "insert into public.interview_tag (exercise_id, tag, mode) values (%s, 'react', 'removed')",
        (q,),
    )
    cur.execute(
        "insert into public.interview_tag (exercise_id, tag, label) "
        "values (%s, 'market-making', 'Market making')",
        (q,),
    )
    cur.execute("select tag, mode, label from public.interview_tag order by tag")
    assert cur.fetchall() == [
        ("c++", "added", None),
        ("market-making", "added", "Market making"),
        ("react", "removed", None),
    ]
    # Un même tag deux fois sur une question : refusé (la personne le pose ou le retire).
    refused(
        db,
        lambda c: (
            as_user(c, alice),
            c.execute(
                "insert into public.interview_tag (exercise_id, tag) values (%s, 'c++')", (q,)
            ),
        ),
        why="interview_tag_one",
    )
    for bad in ("C++", "", "a b", "-x", "x" * 41):
        refused(
            db,
            lambda c, bad=bad: (
                as_user(c, alice),
                c.execute(
                    "insert into public.interview_tag (exercise_id, tag) values (%s, %s)", (q, bad)
                ),
            ),
            why="interview_tag_tag_check",
        )
    as_user(cur, bob)
    cur.execute("select count(*) from public.interview_tag")
    assert cur.fetchone()[0] == 0


def test_supprimer_la_question_emporte_son_etat_et_ses_tags(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    q = question(cur)
    mark(cur, q, "learning")
    cur.execute("insert into public.interview_tag (exercise_id, tag) values (%s, 'sql')", (q,))
    cur.execute("delete from public.interview_exercise where id = %s", (q,))
    cur.execute(
        "select (select count(*) from public.interview_review), "
        "(select count(*) from public.interview_tag)"
    )
    assert cur.fetchone() == (0, 0)


def test_ni_visiteur_ni_worker(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    q = question(cur)
    mark(cur, q, "learning")
    for become in (as_anon, as_service):
        for table in ("interview_review", "interview_tag"):
            refused(
                db,
                lambda c, b=become, t=table: (b(c), c.execute(f"select * from public.{t}")),
                why="permission denied",
            )
        refused(db, lambda c, b=become: (b(c), mark(c, q, "mastered")), why="permission denied")


def test_le_plafond_des_tags(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    q = question(cur)
    # Le plafond se lit dans l'argument du déclencheur : on le vérifie sans écrire 20 000 lignes.
    as_admin(cur)
    cur.execute(
        "select pg_get_triggerdef(t.oid) from pg_trigger t "
        "where t.tgrelid = 'public.interview_tag'::regclass and t.tgname = 'interview_tag_cap'"
    )
    assert "interview_row_cap('20000')" in cur.fetchone()[0]
    cur.execute("alter table public.interview_tag disable trigger interview_tag_cap")
    cur.execute(
        "insert into public.interview_tag (user_id, exercise_id, tag) "
        "select %s, %s, 't' || g from generate_series(1, 20000) g",
        (alice, q),
    )
    cur.execute("alter table public.interview_tag enable trigger interview_tag_cap")
    refused(
        db,
        lambda c: (
            as_user(c, alice),
            c.execute(
                "insert into public.interview_tag (exercise_id, tag) values (%s, 'sql')", (q,)
            ),
        ),
        why="interview_tag_cap",
    )
