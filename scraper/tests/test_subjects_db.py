"""Tests SQL de « Mes compétences » (migration 227) : la sorte de sujet, les ajouts au cours, les
lignes de CV liées, le renommage `fit-motivation` → `behavioral`, l'export.

    cd scraper && ./tests/pg/embedded.sh up
    KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres \
      uv run pytest tests/test_subjects_db.py -q

Textes INVENTÉS. Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import os
from pathlib import Path

import pytest

from tests.pgtenancy import as_admin, as_anon, as_service, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")
MIGRATION = Path(__file__).resolve().parents[2] / "supabase" / "migrations" / "227_subjects.sql"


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


def course(cur, subject: str, label: str | None = None, **cols) -> None:
    names = ["subject", "label", *cols]
    cur.execute(
        f"insert into public.subject_course ({', '.join(names)}) values ({', '.join(['%s'] * len(names))})",
        (subject, label or subject.upper(), *cols.values()),
    )


def entry(cur, subject: str, body: str = "Un ajout.", **cols) -> str:
    names = ["subject", "body", *cols]
    cur.execute(
        f"insert into public.subject_course_entry ({', '.join(names)}) "
        f"values ({', '.join(['%s'] * len(names))}) returning id",
        (subject, body, *cols.values()),
    )
    return str(cur.fetchone()[0])


def cv_line(cur, text: str = "Assistant de recherche, labo X") -> str:
    cur.execute("insert into public.cv_line (position, kind, text) values (0, 'experience', %s) returning id", (text,))
    return str(cur.fetchone()[0])


def test_un_sujet_est_une_competence_ou_un_projet(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    course(cur, "rag")
    course(cur, "kairo", "Kairo", kind="project")
    cur.execute("select subject, kind from public.subject_course order by subject")
    assert cur.fetchall() == [("kairo", "project"), ("rag", "skill")]
    refused(db, lambda c: course(c, "biosynex", kind="entreprise"), why="subject_course_kind_check")


def test_les_ajouts_au_compte_seul_et_rattaches_a_un_cours(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    # Pas de cours, pas d'ajout : l'ajout crée d'abord son sujet.
    refused(db, lambda c: entry(c, "rag"), why="subject_course_entry_course_fkey")
    course(cur, "rag")
    entry(cur, "rag", "Delta query + deltaLink.", origin="mcp")
    refused(db, lambda c: entry(c, "rag", "   "), why="subject_course_entry_body_check")
    refused(db, lambda c: entry(c, "rag", "x" * 20_001), why="subject_course_entry_body_check")
    refused(db, lambda c: entry(c, "rag", origin="vault"), why="subject_course_entry_origin_check")
    # Bob ne voit ni ne touche les ajouts d'Alice, et ne peut pas en poser sous son cours.
    as_user(cur, bob)
    cur.execute("select count(*) from public.subject_course_entry")
    assert cur.fetchone() == (0,)
    cur.execute("update public.subject_course_entry set body = 'piraté' where subject = 'rag'")
    assert cur.rowcount == 0
    refused(db, lambda c: entry(c, "rag"), why="subject_course_entry_course_fkey")

    def as_alice(c):
        c.execute(
            "insert into public.subject_course_entry (user_id, subject, body) values (%s, 'rag', 'x')", (alice,)
        )

    refused(db, as_alice, why="row-level security")
    as_anon(cur)
    refused(db, lambda c: c.execute("select * from public.subject_course_entry"), why="permission denied")
    as_service(cur)
    refused(db, lambda c: c.execute("select * from public.subject_course_entry"), why="permission denied")
    # Supprimer le cours emporte ses ajouts.
    as_user(cur, alice)
    cur.execute("delete from public.subject_course where subject = 'rag'")
    cur.execute("select count(*) from public.subject_course_entry")
    assert cur.fetchone() == (0,)


def test_une_ligne_de_cv_se_relie_a_un_sujet_du_meme_compte(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, bob)
    bobs_line = cv_line(cur, "La ligne de Bob")
    as_user(cur, alice)
    line = cv_line(cur)
    course(cur, "rag")
    cur.execute("insert into public.subject_cv_line (subject, cv_line_id) values ('rag', %s)", (line,))

    def link(c, which):
        c.execute("insert into public.subject_cv_line (subject, cv_line_id) values ('rag', %s)", (which,))

    refused(db, lambda c: link(c, line), why="subject_cv_line_one")
    refused(db, lambda c: link(c, bobs_line), why="subject_cv_line_line_fkey")
    # Retirer la ligne du CV défait le lien.
    cur.execute("delete from public.cv_line where id = %s", (line,))
    cur.execute("select count(*) from public.subject_cv_line")
    assert cur.fetchone() == (0,)
    as_anon(cur)
    refused(db, lambda c: c.execute("select * from public.subject_cv_line"), why="permission denied")


def test_fit_motivation_devient_behavioral(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    course(cur, "fit-motivation", "Fit & motivation")
    cur.execute("insert into public.interview (company, kind) values ('D ONE', 'phone_screen') returning id")
    iv = cur.fetchone()[0]
    ids = []
    for title in ("Présente-toi", "Pourquoi nous ?"):
        cur.execute(
            "insert into public.interview_exercise (interview_id, title, course_subject) "
            "values (%s, %s, 'fit-motivation') returning id",
            (iv, title),
        )
        ids.append(cur.fetchone()[0])
    cur.execute(
        "insert into public.interview_tag (exercise_id, tag, label) values (%s, 'fit-motivation', 'Fit & motivation')",
        (ids[0],),
    )
    cur.execute("insert into public.interview_tag (exercise_id, tag) values (%s, 'fit-motivation'), (%s, 'behavioral')", (ids[1], ids[1]))
    # Bob a déjà un cours behavioral : ses deux cours restent.
    as_user(cur, bob)
    course(cur, "fit-motivation", "Fit")
    course(cur, "behavioral", "Comportemental")

    as_admin(cur)
    cur.execute(MIGRATION.read_text())
    cur.execute("select user_id = %s, subject, label from public.subject_course order by 1, 2", (alice,))
    assert cur.fetchall() == [
        (False, "behavioral", "Comportemental"),
        (False, "fit-motivation", "Fit"),
        (True, "behavioral", "Fit & motivation"),
    ]
    cur.execute("select course_subject from public.interview_exercise where id = any(%s)", (ids,))
    assert {r[0] for r in cur.fetchall()} == {"behavioral"}
    cur.execute("select exercise_id, tag, label from public.interview_tag where exercise_id = any(%s) order by 1", (ids,))
    rows = cur.fetchall()
    assert sorted((str(e), t, lbl) for e, t, lbl in rows) == sorted(
        [(str(ids[0]), "behavioral", None), (str(ids[1]), "behavioral", None)]
    )
    # Rejouable : une deuxième passe ne change rien.
    cur.execute(MIGRATION.read_text())
    cur.execute("select count(*) from public.interview_tag where tag = 'fit-motivation'")
    assert cur.fetchone() == (0,)


def test_les_ajouts_et_lignes_liees_sortent_dans_lexport(db, people):
    cur = db.cursor()
    as_admin(cur)
    cur.execute(
        "select table_name, exported from public.kairo_account_export_catalog() "
        "where table_name in ('subject_course', 'subject_course_entry', 'subject_cv_line') order by 1"
    )
    assert cur.fetchall() == [("subject_course", True), ("subject_course_entry", True), ("subject_cv_line", True)]
