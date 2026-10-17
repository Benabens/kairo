"""Tests SQL de « À faire » (migration 130) : tâches écrites par la personne et clés des
tâches auto qu'elle a cochées, par compte.

Une table par compte : chacun n'y lit et n'y écrit que ses lignes ; ni un visiteur sans
session ni un worker (service_role) n'y ont accès. Garde-fous de forme (texte de 1 à 280
caractères, clé auto bien formée, une seule des deux, une clé vue est datée), une clé vue
une seule fois par compte, 1 000 lignes au plus par compte.

Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import os

import pytest

from tests.pgtenancy import as_admin, as_anon, as_service, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

# Ce que fait l'app (app/src/lib/todo-db.ts).
ADD = "insert into public.todo (text) values (%s) returning id"
SEEN = (
    "insert into public.todo (auto_key, done_at) values (%s, now()) "
    "on conflict (user_id, auto_key) do update set done_at = excluded.done_at"
)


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


def test_chacun_ne_voit_et_ne_touche_que_ses_taches(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    cur.execute(ADD, ("Préparer le CV",))
    mine = cur.fetchone()[0]
    cur.execute(SEEN, ("relance:app-1:2026-07-14",))
    as_user(cur, bob)
    cur.execute(ADD, ("Appeler Léa",))
    cur.execute("select text from public.todo where text is not null")
    assert cur.fetchall() == [("Appeler Léa",)]
    # Bob ne coche, ne modifie ni n'efface rien d'Alice.
    cur.execute("update public.todo set done_at = now() where id = %s", (mine,))
    assert cur.rowcount == 0
    cur.execute("delete from public.todo where id = %s", (mine,))
    assert cur.rowcount == 0
    # Ni n'écrit une ligne au nom d'Alice.
    refused(
        db,
        lambda c: (
            as_user(c, bob),
            c.execute("insert into public.todo (user_id, text) values (%s, 'x')", (alice,)),
        ),
        why="row-level security",
    )
    as_user(cur, alice)
    cur.execute("select count(*) from public.todo")
    assert cur.fetchone() == (2,)


def test_cocher_et_decocher_une_tache_ecrite(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    cur.execute(ADD, ("Relire la lettre",))
    tid = cur.fetchone()[0]
    cur.execute("update public.todo set done_at = now() where id = %s", (tid,))
    cur.execute("select done_at is not null from public.todo where id = %s", (tid,))
    assert cur.fetchone() == (True,)
    cur.execute("update public.todo set done_at = null where id = %s", (tid,))
    cur.execute("select done_at from public.todo where id = %s", (tid,))
    assert cur.fetchone() == (None,)


def test_une_cle_vue_une_seule_fois_par_compte(db, people):
    alice, bob = people
    cur = db.cursor()
    for who in (alice, bob):
        as_user(cur, who)
        cur.execute(SEEN, ("offre:app-2",))
        cur.execute(SEEN, ("offre:app-2",))
        cur.execute("select count(*) from public.todo where auto_key = 'offre:app-2'")
        assert cur.fetchone() == (1,)


def test_formes_refusees(db, people):
    alice, _ = people
    bad = [
        ("insert into public.todo (text) values ('   ')", "todo_text_check"),
        ("insert into public.todo (text) values (repeat('x', 281))", "todo_text_check"),
        (
            "insert into public.todo (auto_key, done_at) values ('Relance:x', now())",
            "todo_auto_key_check",
        ),
        (
            "insert into public.todo (auto_key, done_at) values ('relance:a b', now())",
            "todo_auto_key_check",
        ),
        (
            "insert into public.todo (text, auto_key, done_at) values ('x', 'offre:a', now())",
            "todo_kind_check",
        ),
        ("insert into public.todo (done_at) values (now())", "todo_kind_check"),
        ("insert into public.todo (auto_key) values ('offre:a')", "todo_seen_check"),
    ]
    for sql, why in bad:
        refused(db, lambda c, sql=sql: (as_user(c, alice), c.execute(sql)), why=why)


def test_mille_lignes_au_plus(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    cur.execute(
        "insert into public.todo (text) select 'tâche ' || g from generate_series(1, 1000) g"
    )
    refused(db, lambda c: (as_user(c, alice), c.execute(ADD, ("une de trop",))), why="todo_cap")
    # La limite est par compte : Bob écrit.
    as_user(cur, bob)
    cur.execute(ADD, ("première",))
    assert cur.fetchone() is not None


def test_ni_visiteur_ni_worker(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    cur.execute(ADD, ("secret",))
    for become in (as_anon, as_service):
        refused(
            db,
            lambda c, become=become: (become(c), c.execute("select 1 from public.todo")),
            why="permission denied",
        )


def test_supprimer_le_compte_emporte_ses_taches(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    cur.execute(ADD, ("a",))
    as_user(cur, bob)
    cur.execute(ADD, ("b",))
    as_admin(cur)
    cur.execute("delete from auth.users where id = %s", (alice,))
    cur.execute("select user_id::text from public.todo")
    assert cur.fetchall() == [(bob,)]
