"""Tests SQL — l'adhésion à l'e-mail du jour (migration 101) : éteinte par défaut, gardée
allumée pour le compte qui le recevait déjà, réglée par chacun pour lui seul.

    cd scraper && ./tests/pg/embedded.sh up
    KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres \
      uv run pytest tests/test_alert_email_db.py -q

Sous les rôles et les claims que pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL (jamais la prod).
"""

from __future__ import annotations

import os
from pathlib import Path

import pytest

from tests.pgtenancy import OWNER_ID, as_admin, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

SQL = Path(__file__).resolve().parents[2] / "supabase"
MIGRATION = SQL / "migrations/101_alert_email.sql"
ROLLBACK = SQL / "rollback/101_alert_email_down.sql"
HAS_COLUMN = (
    "select count(*) from information_schema.columns where table_schema = 'public' "
    "and table_name = 'profile' and column_name = 'alert_email'"
)


@pytest.fixture
def cur():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    cur = conn.cursor()
    as_admin(cur)
    cur.execute(HAS_COLUMN)
    if not cur.fetchone()[0]:
        conn.close()
        pytest.skip("migration 101 non appliquée à cette base")
    cur.execute("delete from public.profile")
    yield cur
    conn.rollback()
    conn.close()


def profile(cur, user_id: str) -> None:
    as_admin(cur)
    cur.execute(
        "insert into public.profile (user_id, headline, keywords) values (%s, 'Stage', %s)",
        (user_id, ["software"]),
    )


def wants(cur, user_id: str) -> bool:
    as_admin(cur)
    cur.execute("select alert_email from public.profile where user_id = %s", (user_id,))
    return cur.fetchone()[0]


def test_nobody_gets_the_mail_without_asking(cur):
    alice = make_user(cur, "alice-101@example.com")
    profile(cur, alice)
    profile(cur, OWNER_ID)  # un profil créé APRÈS la migration : le propriétaire aussi demande
    assert wants(cur, alice) is False
    assert wants(cur, OWNER_ID) is False


def test_the_first_application_keeps_the_mail_for_the_account_that_already_got_it(cur):
    alice = make_user(cur, "alice-101@example.com")
    cur.execute(ROLLBACK.read_text(encoding="utf-8"))
    cur.execute(HAS_COLUMN)
    assert cur.fetchone()[0] == 0  # le retour arrière retire bien la colonne
    profile(cur, OWNER_ID)
    profile(cur, alice)
    cur.execute(MIGRATION.read_text(encoding="utf-8"))
    assert wants(cur, OWNER_ID) is True
    assert wants(cur, alice) is False


def test_replaying_the_migration_never_turns_back_on_what_an_account_turned_off(cur):
    profile(cur, OWNER_ID)
    cur.execute("update public.profile set alert_email = false where user_id = %s", (OWNER_ID,))
    cur.execute(MIGRATION.read_text(encoding="utf-8"))
    assert wants(cur, OWNER_ID) is False


def test_each_account_sets_its_own_choice_and_only_its_own(cur):
    alice = make_user(cur, "alice-101@example.com")
    bob = make_user(cur, "bob-101@example.com")
    profile(cur, alice)
    profile(cur, bob)
    as_user(cur, alice, "alice-101@example.com")
    cur.execute("update public.profile set alert_email = true where user_id = %s", (alice,))
    assert cur.rowcount == 1
    cur.execute("update public.profile set alert_email = true where user_id = %s", (bob,))
    assert cur.rowcount == 0  # la RLS : sa ligne seulement
    cur.execute("select count(*) from public.profile")
    assert cur.fetchone()[0] == 1  # et elle ne lit pas le choix d'un autre
    assert wants(cur, alice) is True
    assert wants(cur, bob) is False
