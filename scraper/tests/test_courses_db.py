"""Tests SQL du cours de la personne (migration 224) : un cours par sujet et par compte, le lien
de cours d'une question, l'export.

    cd scraper && ./tests/pg/embedded.sh up
    KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres \
      uv run pytest tests/test_courses_db.py -q

Textes INVENTÉS. Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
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


def course(cur, subject: str, body: str = "Mon cours.", **cols) -> str:
    names = ["subject", "label", "body", *cols]
    cur.execute(
        f"insert into public.subject_course ({', '.join(names)}) "
        f"values ({', '.join(['%s'] * len(names))}) returning id",
        (subject, subject.upper(), body, *cols.values()),
    )
    return str(cur.fetchone()[0])


def test_un_cours_par_sujet_et_par_compte_au_compte_seul(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    course(cur, "rag", "Le retrieval puis la génération.", origin="vault", source_url="obsidian://adv-uri?vault=Brain&filepath=RAG.md")
    refused(db, lambda c: course(c, "rag"), why="subject_course_one")
    # Bob a son propre cours sur le même sujet ; il ne voit jamais celui d'Alice.
    as_user(cur, bob)
    course(cur, "rag", "Celui de Bob.")
    cur.execute("select body from public.subject_course")
    assert cur.fetchall() == [("Celui de Bob.",)]
    cur.execute("update public.subject_course set body = 'piraté' where body like 'Le retrieval%'")
    assert cur.rowcount == 0
    as_anon(cur)
    refused(db, lambda c: c.execute("select * from public.subject_course"), why="permission denied")
    as_service(cur)
    refused(db, lambda c: c.execute("select * from public.subject_course"), why="permission denied")


def test_les_formes_refusees(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    refused(db, lambda c: course(c, "Fit & motivation"), why="subject_course_subject_check")
    refused(db, lambda c: course(c, "rag", source_url="javascript:alert(1)"), why="subject_course_source_url_check")
    refused(db, lambda c: course(c, "rag", origin="robot"), why="subject_course_origin_check")
    refused(db, lambda c: course(c, "rag", "x" * 100_001), why="subject_course_body_check")
    refused(db, lambda c: course(c, "rag", synced_hash="pas-une-empreinte"), why="subject_course_synced_hash_check")


def test_le_lien_de_cours_dune_question(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    cur.execute("insert into public.interview (company, kind) values ('D ONE', 'phone_screen') returning id")
    iv = cur.fetchone()[0]
    cur.execute(
        "insert into public.interview_exercise (interview_id, title, course_subject, course_url) "
        "values (%s, 'Évaluer un RAG', 'rag', 'obsidian://adv-uri?vault=Brain&filepath=RAG.md&block=q-rag-07') returning id",
        (iv,),
    )
    ex = cur.fetchone()[0]

    def bad_url(c):
        c.execute("update public.interview_exercise set course_url = 'data:text/html,x' where id = %s", (ex,))

    def bad_subject(c):
        c.execute("update public.interview_exercise set course_subject = 'RAG !' where id = %s", (ex,))

    refused(db, bad_url, why="interview_exercise_course_url_check")
    refused(db, bad_subject, why="interview_exercise_course_subject_check")


def test_le_cours_sort_dans_lexport(db, people):
    alice, _ = people
    cur = db.cursor()
    as_admin(cur)
    cur.execute(
        "select exported from public.kairo_account_export_catalog() where table_name = 'subject_course'"
    )
    assert cur.fetchall() == [(True,)]
