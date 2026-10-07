"""Tests SQL des migrations 040 (`llm_spend_usd`) et 041 (`kairo_user_activity`) contre le
Postgres local de répétition. Ignorés sans KAIRO_TEST_DB_URL (jamais la prod) — voir
tests/pg/embedded.sh. Une transaction, annulée à la fin."""

from __future__ import annotations

import json
import os
import uuid
from decimal import Decimal

import pytest

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")
SINCE = "2026-10-01T00:00:00+00:00"


@pytest.fixture
def db():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    yield conn
    conn.rollback()
    conn.close()


@pytest.fixture
def users(db):
    cur = db.cursor()
    alice, bob = str(uuid.uuid4()), str(uuid.uuid4())
    cur.execute("alter table auth.users disable trigger kairo_signup_allowlist")
    cur.execute(
        "insert into auth.users (id, email) values (%s, %s), (%s, %s)",
        (alice, "alice@example.com", bob, "bob@example.com"),
    )
    for user, cost, at in (
        (alice, "1.250000", "2026-10-02T10:00:00+00:00"),
        (alice, "0.500000", "2026-10-05T10:00:00+00:00"),
        (bob, "3.000001", "2026-10-03T10:00:00+00:00"),
        (bob, "9.000000", "2026-09-30T23:59:59+00:00"),  # mois précédent
    ):
        cur.execute(
            "insert into public.llm_usage (user_id, backend, model, cost_usd, created_at) "
            "values (%s, 'sdk', 'claude-haiku-4-5', %s, %s)",
            (user, cost, at),
        )
    return {"alice": alice, "bob": bob}


def as_role(cur, role: str, user_id: str | None = None) -> None:
    cur.execute("reset role")
    claims: dict = {"role": role}
    if user_id:
        claims["sub"] = user_id
    cur.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps(claims),))
    cur.execute(f"set local role {role}")


def test_sum_for_everyone_and_for_one_account(db, users):
    cur = db.cursor()
    as_role(cur, "service_role")
    cur.execute("select public.llm_spend_usd(%s)", (SINCE,))
    assert cur.fetchone()[0] == Decimal("4.750001")
    cur.execute("select public.llm_spend_usd(%s, %s)", (SINCE, users["alice"]))
    assert cur.fetchone()[0] == Decimal("1.750000")
    cur.execute("select public.llm_spend_usd(%s, %s)", (SINCE, str(uuid.uuid4())))
    assert cur.fetchone()[0] == 0  # compte sans usage : 0, jamais NULL


@pytest.mark.parametrize("role", ["anon", "authenticated"])
def test_no_signed_in_account_can_read_the_spend(db, users, role):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_role(cur, role, users["alice"])
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        cur.execute("select public.llm_spend_usd(%s)", (SINCE,))


def test_users_view_gives_the_last_sign_in_to_the_worker_only(db, users):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    cur.execute(
        "update auth.users set last_sign_in_at = '2026-10-04T09:00:00+00:00' where id = %s",
        (users["alice"],),
    )
    as_role(cur, "service_role")
    cur.execute(
        "select email, last_sign_in_at is not null from public.kairo_user_activity "
        "where id = any(%s) order by email",
        ([users["alice"], users["bob"]],),
    )
    assert cur.fetchall() == [("alice@example.com", True), ("bob@example.com", False)]
    as_role(cur, "authenticated", users["alice"])
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        cur.execute("select count(*) from public.kairo_user_activity")
