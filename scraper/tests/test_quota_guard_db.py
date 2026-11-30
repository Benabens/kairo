"""Tests SQL du garde-fou de quota (migration 232, docs/egress.md § Garde-fou) : le drapeau du mode
sobre se lit sous tous les rôles par `kairo_sober_mode()`, la table des réglages reste fermée, le
relevé écrit son état sous service_role. Ignoré sans KAIRO_TEST_DB_URL."""

from __future__ import annotations

import os

import pytest

from tests.pgtenancy import _become, as_admin, as_anon, as_user, make_user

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


def sober(cur) -> bool:
    cur.execute("select public.kairo_sober_mode()")
    return cur.fetchone()[0]


def test_eteint_par_defaut_et_lisible_par_tous_les_roles(db):
    cur = db.cursor()
    as_admin(cur)
    alice = make_user(cur, "alice@example.org")
    cur.execute("select sober_mode, sober_since, quota_guard from public.kairo_config")
    assert cur.fetchone() == (False, None, {})
    as_anon(cur)
    assert sober(cur) is False
    as_user(cur, alice)
    assert sober(cur) is False


def test_le_releve_ecrit_sous_service_role_et_tout_le_monde_le_voit(db):
    cur = db.cursor()
    as_admin(cur)
    alice = make_user(cur, "alice@example.org")
    _become(cur, "service_role", {"role": "service_role"})
    cur.execute(
        "update public.kairo_config set sober_mode = true, sober_since = now(), "
        """quota_guard = '{"cycle": "2026-11-13", "alerted": {"EGRESS": [60, 80]}}' """
        "where id = true"
    )
    assert cur.rowcount == 1
    as_anon(cur)
    assert sober(cur) is True
    as_user(cur, alice)
    assert sober(cur) is True


def test_la_table_reste_fermee_aux_comptes(db):
    import psycopg

    cur = db.cursor()
    as_admin(cur)
    alice = make_user(cur, "alice@example.org")
    for become in (as_anon, lambda c: as_user(c, alice)):
        with pytest.raises(psycopg.errors.InsufficientPrivilege), db.transaction():
            c = db.cursor()
            become(c)
            c.execute("select quota_guard from public.kairo_config")
        with pytest.raises(psycopg.errors.InsufficientPrivilege), db.transaction():
            c = db.cursor()
            become(c)
            c.execute("update public.kairo_config set sober_mode = false where id = true")
