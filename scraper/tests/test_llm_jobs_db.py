"""Tests SQL de la migration 018 (progress / usage / batch / worker sur `llm_job`, index
unique partiel, `llm_backend_for`, RPC `llm_job_enqueue`) contre une base où 001→018 sont
appliquées. Ignorés sans KAIRO_TEST_DB_URL (jamais la prod) — voir tests/pg/embedded.sh.

Tout se joue dans UNE transaction annulée à la fin. RLS et auth.uid() / auth.jwt() sont
exercés en `set local role` + `request.jwt.claims` (email du JWT = propriétaire de la 014)."""

from __future__ import annotations

import json
import os
import re
from pathlib import Path

import pytest

from tests.pgtenancy import OWNER_ID, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

MIGRATIONS = sorted((Path(__file__).resolve().parents[2] / "supabase" / "migrations").glob("*.sql"))


def owner_email() -> str:
    """Avant la 030, llm_backend_for() (018) comparait l'e-mail du JWT à l'adresse codée en
    dur dans cette migration : on la lit au lieu de la recopier en clair ici."""
    m018 = next((m for m in MIGRATIONS if m.name.startswith("018_")), None)
    found = re.search(r"= '([^']+@[^']+)'", m018.read_text()) if m018 else None
    if not found:
        raise RuntimeError("migration 018 introuvable ou sans adresse codée en dur")
    return found.group(1)


OWNER = owner_email()
OTHER = "alice@example.com"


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
    """Deux comptes : le propriétaire (semé par le stub, comme en prod) et un compte tiers."""
    cur = db.cursor()
    return {"owner": OWNER_ID, "other": make_user(cur, OTHER)}


def as_user(cur, user_id: str | None, email: str | None, role: str = "authenticated") -> None:
    cur.execute("reset role")
    claims: dict = {"role": role}
    if user_id:
        claims["sub"] = user_id
    if email:
        claims["email"] = email
    cur.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps(claims),))
    cur.execute(f"set local role {role}")


def as_admin(cur) -> None:
    cur.execute("reset role")
    cur.execute("select set_config('request.jwt.claims', '', true)")


def test_backend_for_is_the_owner_rule(db):
    cur = db.cursor()
    cur.execute(
        "select public.llm_backend_for(%s), public.llm_backend_for(%s), "
        "public.llm_backend_for(null)",
        (OWNER.upper(), OTHER),
    )
    assert cur.fetchone() == ("claude-cli", "sdk", "sdk")


def test_enqueue_is_idempotent_and_routed_for_the_owner(db, users):
    cur = db.cursor()
    as_user(cur, users["owner"], OWNER)
    cur.execute(
        "select id, backend, status, payload, user_id from public.llm_job_enqueue(%s, %s)",
        ("rescore", json.dumps({"reason": "profile_changed"})),
    )
    job_id, backend, status, payload, uid = cur.fetchone()
    assert (backend, status, str(uid)) == ("claude-cli", "queued", users["owner"])
    assert payload["reason"] == "profile_changed"
    assert "estimated" in payload  # estimation pour Réglages, posée par le RPC
    cur.execute(
        "select id from public.llm_job_enqueue(%s, %s)",
        ("rescore", json.dumps({"reason": "again"})),
    )
    assert cur.fetchone()[0] == job_id  # même job ouvert
    cur.execute("select id from public.llm_job_enqueue(%s, '{}'::jsonb)", ("requirements",))
    assert cur.fetchone()[0] != job_id
    cur.execute("select count(*) from public.llm_job")
    assert cur.fetchone()[0] == 2


def test_enqueue_refuses_anon_and_unknown_kind_routes_another_account_to_the_api(db, users):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_user(cur, None, None, role="anon")
    cur.execute("savepoint anon")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        cur.execute("select public.llm_job_enqueue('rescore', '{}'::jsonb)")
    cur.execute("rollback to savepoint anon")
    as_user(cur, users["owner"], OWNER)
    cur.execute("savepoint kind")
    with pytest.raises(psycopg.errors.RaiseException):
        cur.execute("select public.llm_job_enqueue('invent', '{}'::jsonb)")
    cur.execute("rollback to savepoint kind")
    # Depuis la 032 un autre compte enfile SA notation : backend facturé, jamais la CLI de Ben.
    as_user(cur, users["other"], OTHER)
    cur.execute("select user_id::text, backend from public.llm_job_enqueue('rescore', '{}'::jsonb)")
    assert cur.fetchone() == (users["other"], "sdk")


def test_rls_owner_reads_own_rows_others_nothing_service_role_all(db, users):
    cur = db.cursor()
    as_user(cur, users["owner"], OWNER)
    cur.execute("select public.llm_job_enqueue('deadlines', '{}'::jsonb)")
    cur.execute("select count(*) from public.llm_job")
    assert cur.fetchone()[0] == 1
    as_user(cur, users["other"], OTHER)
    cur.execute("select count(*) from public.llm_job")
    assert cur.fetchone()[0] == 0
    cur.execute("reset role")
    cur.execute("set local role service_role")
    cur.execute("select count(*) from public.llm_job")
    assert cur.fetchone()[0] == 1


def test_one_open_job_per_user_and_kind_is_enforced_by_the_index(db, users):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_admin(cur)
    insert = "insert into public.llm_job (user_id, kind, backend) values (%s, 'rescore', 'sdk')"
    cur.execute(insert, (users["other"],))
    with pytest.raises(psycopg.errors.UniqueViolation):
        cur.execute(insert, (users["other"],))
    db.rollback()
    cur = db.cursor()
    cur.execute("alter table auth.users disable trigger kairo_signup_allowlist")
    cur.execute("insert into auth.users (id, email) values (%s, %s)", (users["other"], OTHER))
    cur.execute(
        "insert into public.llm_job (user_id, kind, backend, status) "
        "values (%s, 'rescore', 'sdk', 'done')", (users["other"],),
    )
    cur.execute(insert, (users["other"],))  # un job terminé n'empêche rien
    cur.execute("select count(*) from public.llm_job where user_id = %s", (users["other"],))
    assert cur.fetchone()[0] == 2


def test_new_columns_default_and_updated_at_is_touched(db, users):
    cur = db.cursor()
    as_admin(cur)
    cur.execute(
        "insert into public.llm_job (user_id, kind, backend, updated_at) "
        "values (%s, 'rescore', 'sdk', now() - interval '1 hour') "
        "returning id, updated_at, progress, usage, batch, worker",
        (users["other"],),
    )
    job_id, before, progress, usage, batch, worker = cur.fetchone()
    assert (progress, usage, batch, worker) == (None, None, None, None)
    cur.execute(
        "update public.llm_job set progress = '{\"scored\": 3}'::jsonb where id = %s "
        "returning updated_at, progress", (job_id,),
    )
    after, progress = cur.fetchone()
    assert after > before and progress == {"scored": 3}


def test_llm_usage_gets_calls_and_cache_columns(db, users):
    cur = db.cursor()
    as_admin(cur)
    cur.execute(
        "insert into public.llm_usage (user_id, backend, model, input_tokens, output_tokens, "
        "cost_usd, items, calls, cache_read_tokens) values (%s, 'sdk', 'claude-haiku-4-5', "
        "1000, 100, 0.001, 20, 3, 500) returning calls, cache_read_tokens, cache_write_tokens",
        (users["other"],),
    )
    assert cur.fetchone() == (3, 500, 0)
