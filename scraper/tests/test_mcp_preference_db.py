"""Tests SQL du réglage « écritures sans confirmation » du serveur MCP (migration 220).

Règle dure : une IA ne coupe jamais ses propres garde-fous. Un jeton OAuth MCP (claims à
`client_id`, ce que pose le serveur OAuth et que le hook 187 recopie) LIT le réglage de son compte
mais ne peut ni le créer ni le modifier ; une session de l'app (sans `client_id`) le peut.

Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import os

import pytest

from tests.pgtenancy import _become, as_admin, as_anon, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

# Ce que fera l'app : une écriture qui crée la ligne du compte ou la remplace.
SAVE = (
    "insert into public.mcp_preference (confirm_writes) values (%s) "
    "on conflict (user_id) do update set confirm_writes = excluded.confirm_writes"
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


def as_mcp(cur, user_id: str, *, role_claim: str = "authenticated") -> None:
    """Un jeton OAuth MCP après le pre-request 187 : rôle authenticated, claims à `client_id`."""
    claims = {"role": role_claim, "sub": user_id, "client_id": "9f1c3a52-0000-4000-8000-00000000c1a1"}
    _become(cur, "authenticated", claims)


def refused(db, do, *, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        do(db.cursor())


def mine(cur) -> list[tuple]:
    cur.execute("select user_id::text, confirm_writes from public.mcp_preference")
    return cur.fetchall()


def test_l_app_cree_et_change_le_reglage_de_son_compte(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    assert mine(cur) == []
    cur.execute(SAVE, (False,))
    cur.execute(SAVE, (False,))
    assert mine(cur) == [(alice, False)]
    cur.execute("update public.mcp_preference set confirm_writes = true")
    assert cur.rowcount == 1
    assert mine(cur) == [(alice, True)]
    # Défaut de la colonne : confirmer.
    as_user(cur, bob)
    cur.execute("insert into public.mcp_preference default values")
    assert mine(cur) == [(bob, True)]


def test_un_jeton_mcp_lit_son_reglage_mais_ne_peut_ni_le_creer_ni_le_modifier(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    cur.execute(SAVE, (True,))

    as_mcp(cur, alice)
    assert mine(cur) == [(alice, True)], "le serveur MCP lit le réglage de son compte"
    # Modifier sa ligne : la politique d'update ne la voit pas (0 ligne), rien ne bouge.
    cur.execute("update public.mcp_preference set confirm_writes = false")
    assert cur.rowcount == 0
    refused(db, lambda c: (as_mcp(c, alice), c.execute(SAVE, (False,))), why="row-level security")
    # Un jeton restreint par le hook (claims role = kairo_mcp) : pareil.
    refused(db, lambda c: (as_mcp(c, alice, role_claim="kairo_mcp"), c.execute(SAVE, (False,))), why="row-level security")

    # Créer la ligne d'un compte qui n'en a pas encore : refusé aussi.
    refused(db, lambda c: (as_mcp(c, bob), c.execute(SAVE, (False,))), why="row-level security")
    refused(
        db,
        lambda c: (as_mcp(c, bob), c.execute("insert into public.mcp_preference default values")),
        why="row-level security",
    )

    as_user(cur, alice)
    assert mine(cur) == [(alice, True)], "le réglage est resté celui de l'app"
    as_user(cur, bob)
    assert mine(cur) == []


def test_chacun_ne_voit_et_ne_touche_que_sa_ligne(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    cur.execute(SAVE, (False,))
    as_user(cur, bob)
    assert mine(cur) == []
    cur.execute("update public.mcp_preference set confirm_writes = true where user_id = %s", (alice,))
    assert cur.rowcount == 0
    # Le compte d'une ligne est posé par la base : écrire « au nom d'Alice » écrit pour Bob.
    cur.execute("insert into public.mcp_preference (user_id, confirm_writes) values (%s, true)", (alice,))
    assert mine(cur) == [(bob, True)]
    refused(
        db,
        lambda c: (as_user(c, bob), c.execute("update public.mcp_preference set user_id = %s", (alice,))),
        why="ne change pas",
    )
    # Pas d'effacement : l'app repasse à true.
    refused(
        db,
        lambda c: (as_user(c, bob), c.execute("delete from public.mcp_preference")),
        why="permission denied",
    )
    as_user(cur, alice)
    assert mine(cur) == [(alice, False)]


def test_ni_visiteur(db, people):
    refused(db, lambda c: (as_anon(c), c.execute("select 1 from public.mcp_preference")), why="permission denied")


def test_supprimer_le_compte_emporte_son_reglage(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    cur.execute(SAVE, (False,))
    as_user(cur, bob)
    cur.execute(SAVE, (False,))
    as_admin(cur)
    cur.execute("delete from auth.users where id = %s", (alice,))
    cur.execute("select user_id::text from public.mcp_preference")
    assert cur.fetchall() == [(bob,)]
