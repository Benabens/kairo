"""Tests SQL — migration 236 : les interrupteurs (couper sans redéployer).

`kairo_switches()` : l'état des cinq interrupteurs, lisible par tous (rien de secret, l'app le lit
avant la connexion). `kairo_switch_set()` : le propriétaire ou le service seulement ; « signups »
écrit `kairo_config.signup_open` (une seule source pour les inscriptions, le trigger d'inscription
la lit déjà).

Tout se joue dans une transaction annulée à la fin. Ignoré sans KAIRO_TEST_DB_URL (jamais la prod)
— tests/pg/embedded.sh.
"""

from __future__ import annotations

import os
from pathlib import Path

import pytest

from tests.pgtenancy import as_admin, as_anon, as_owner, as_service, as_user, make_user

psycopg = pytest.importorskip("psycopg")

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

SQL = Path(__file__).resolve().parents[2] / "supabase"
MIGRATION = (SQL / "migrations" / "236_switches.sql").read_text(encoding="utf-8")
ROLLBACK = (SQL / "rollback" / "236_switches_down.sql").read_text(encoding="utf-8")

ALL = {"scan", "ai_scoring", "gmail_sync", "mcp_write", "signups"}


@pytest.fixture
def db():
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    yield conn
    conn.rollback()
    conn.close()


@pytest.fixture
def cur(db):
    c = db.cursor()
    as_admin(c)
    c.execute(MIGRATION)
    c.execute("update public.kairo_config set signup_open = true where true")
    return c


def switches(cur) -> dict:
    cur.execute("select public.kairo_switches()")
    return cur.fetchone()[0]


def set_switch(cur, name: str, enabled: bool, reason: str | None = None) -> None:
    cur.execute("select public.kairo_switch_set(%s, %s, %s)", (name, enabled, reason))


def test_everything_is_on_after_the_migration_and_anyone_can_read_it(cur):
    as_anon(cur)
    state = switches(cur)
    assert set(state) == ALL
    assert all(state.values())


def test_the_owner_cuts_and_restores_a_switch(cur):
    as_owner(cur)
    set_switch(cur, "ai_scoring", False, "dépense anormale")
    as_anon(cur)
    assert switches(cur)["ai_scoring"] is False
    as_owner(cur)
    set_switch(cur, "ai_scoring", True)
    assert switches(cur)["ai_scoring"] is True


def test_signups_is_the_existing_flag_of_kairo_config(cur):
    as_service(cur)
    set_switch(cur, "signups", False)
    as_admin(cur)
    cur.execute("select signup_open from public.kairo_config")
    assert cur.fetchone()[0] is False
    assert switches(cur)["signups"] is False


def test_a_member_or_anon_cannot_flip_a_switch(cur, db):
    other = make_user(cur, "member@example.com")
    for become in (lambda: as_user(cur, other, "member@example.com"), lambda: as_anon(cur)):
        become()
        cur.execute("savepoint s")
        with pytest.raises(psycopg.Error):
            set_switch(cur, "scan", False)
        cur.execute("rollback to savepoint s")
    as_anon(cur)
    assert switches(cur)["scan"] is True


def test_nobody_writes_the_table_directly(cur):
    as_owner(cur)
    cur.execute("savepoint s")
    with pytest.raises(psycopg.Error):
        cur.execute("update public.kairo_switch set enabled = false where true")
    cur.execute("rollback to savepoint s")


def test_an_unknown_switch_is_refused(cur):
    as_service(cur)
    cur.execute("savepoint s")
    with pytest.raises(psycopg.Error):
        set_switch(cur, "everything", False)
    cur.execute("rollback to savepoint s")


def test_the_reason_and_the_date_are_kept_for_the_owner(cur):
    as_owner(cur)
    set_switch(cur, "gmail_sync", False, "quota Gmail")
    cur.execute("select public.kairo_switch_details()")
    details = {row["name"]: row for row in cur.fetchone()[0]}
    assert details["gmail_sync"]["enabled"] is False
    assert details["gmail_sync"]["reason"] == "quota Gmail"
    assert details["gmail_sync"]["updated_at"]


def test_details_are_for_the_owner_only(cur):
    other = make_user(cur, "member2@example.com")
    as_user(cur, other, "member2@example.com")
    cur.execute("savepoint s")
    with pytest.raises(psycopg.Error):
        cur.execute("select public.kairo_switch_details()")
    cur.execute("rollback to savepoint s")


def test_rollback_then_migration_again(cur):
    cur.execute(ROLLBACK)
    cur.execute("select to_regclass('public.kairo_switch')")
    assert cur.fetchone()[0] is None
    cur.execute(MIGRATION)
    cur.execute(MIGRATION)  # rejouable
    assert set(switches(cur)) == ALL
