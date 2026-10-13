"""Tests SQL des réglages du tableau du Pipeline (migration 120) : limites d'en-cours,
colonnes repliées, couloirs — un objet JSON par compte.

Une table par compte : chacun n'y lit et n'y écrit que sa ligne ; ni un visiteur sans
session ni un worker (service_role) n'y ont accès. La base ne garde que deux garde-fous
de forme (un objet, et petit) : le détail est lu par l'app, qui écarte ce qu'elle ne
connaît pas.

Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import json
import os

import pytest

from tests.pgtenancy import as_admin, as_anon, as_service, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

# Ce que fait l'app : une seule écriture, qui crée la ligne du compte ou la remplace.
SAVE = (
    "insert into public.pipeline_pref (prefs) values (%s::jsonb) "
    "on conflict (user_id) do update set prefs = excluded.prefs, updated_at = now()"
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


def save(cur, prefs: object) -> None:
    cur.execute(SAVE, (json.dumps(prefs),))


def refused(db, do, *, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        do(db.cursor())


def test_chacun_ne_lit_et_n_ecrit_que_ses_reglages(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    save(cur, {"limits": {"interview": 3}, "collapsed": ["offer"], "lanes": "space"})
    as_user(cur, bob)
    save(cur, {"limits": {"interview": None}})
    cur.execute("select prefs from public.pipeline_pref")
    assert cur.fetchall() == [({"limits": {"interview": None}},)]
    # Bob ne modifie ni n'efface rien d'Alice.
    cur.execute("update public.pipeline_pref set prefs = '{}'::jsonb")
    assert cur.rowcount == 1
    cur.execute("delete from public.pipeline_pref where user_id = %s", (alice,))
    assert cur.rowcount == 0
    as_user(cur, alice)
    cur.execute("select prefs from public.pipeline_pref")
    mine = {"limits": {"interview": 3}, "collapsed": ["offer"], "lanes": "space"}
    assert cur.fetchall() == [(mine,)]
    # Ni écrire une ligne au nom d'Alice.
    refused(
        db,
        lambda c: (
            as_user(c, bob),
            c.execute("delete from public.pipeline_pref"),
            c.execute("insert into public.pipeline_pref (user_id) values (%s)", (alice,)),
        ),
        why="row-level security",
    )


def test_une_ligne_par_compte_que_l_ecriture_remplace(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    save(cur, {"collapsed": ["offer"]})
    save(cur, {"collapsed": ["offer", "saved"], "lanes": "priority"})
    cur.execute("select count(*), max(prefs ->> 'lanes') from public.pipeline_pref")
    assert cur.fetchone() == (1, "priority")


def test_ni_visiteur_ni_worker(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    save(cur, {"lanes": "space"})
    for become in (as_anon, as_service):
        refused(
            db,
            lambda c, become=become: (become(c), c.execute("select 1 from public.pipeline_pref")),
            why="permission denied",
        )


def test_un_objet_et_petit(db, people):
    alice, _ = people
    for bad in ([1, 2], "space", 4, {"x": "y" * 2100}):
        refused(
            db,
            lambda c, bad=bad: (as_user(c, alice), save(c, bad)),
            why="pipeline_pref_prefs_check",
        )


def test_supprimer_le_compte_emporte_ses_reglages(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    save(cur, {"lanes": "space"})
    as_user(cur, bob)
    save(cur, {"lanes": "priority"})
    as_admin(cur)
    cur.execute("delete from auth.users where id = %s", (alice,))
    cur.execute("select user_id::text from public.pipeline_pref")
    assert cur.fetchall() == [(bob,)]
