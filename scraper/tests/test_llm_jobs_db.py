"""Tests SQL de la migration 016 (file `llm_job`, `llm_usage`, `llm_backend_for`,
`llm_job_enqueue`) contre une base où 001→016 sont appliquées. Ignorés sans
KAIRO_TEST_DB_URL (jamais la prod) — voir tests/pg/embedded.sh.

Tout se joue dans UNE transaction annulée à la fin. La RLS et auth.jwt() sont
exercés en `set local role` + `request.jwt.claims` (email du JWT = propriétaire
de la 014, soit abensur.benjamin@gmail.com)."""

from __future__ import annotations

import json
import os
import uuid

import pytest

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")
OWNER = "abensur.benjamin@gmail.com"
OTHER = "alice@example.com"


@pytest.fixture
def db():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    yield conn
    conn.rollback()
    conn.close()


def as_user(cur, email: str | None, role: str = "authenticated", sub: str | None = None) -> None:
    cur.execute("reset role")
    claims: dict = {"role": role}
    if email:
        claims["email"] = email
        claims["sub"] = sub or str(uuid.uuid5(uuid.NAMESPACE_DNS, email))
    cur.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps(claims),))
    cur.execute(f"set local role {role}")


def as_admin(cur) -> None:
    cur.execute("reset role")
    cur.execute("select set_config('request.jwt.claims', '', true)")


def test_backend_for_is_the_owner_rule(db):
    cur = db.cursor()
    cur.execute("select public.llm_backend_for(%s), public.llm_backend_for(%s), "
                "public.llm_backend_for(null)", (OWNER.upper(), OTHER))
    assert cur.fetchone() == ("claude-cli", "sdk", "sdk")


def test_enqueue_is_idempotent_and_routed_for_the_owner(db):
    cur = db.cursor()
    as_user(cur, OWNER)
    cur.execute(
        "select id, backend, status, payload, user_email from public.llm_job_enqueue(%s, %s)",
        ("rescore", json.dumps({"reason": "profile_changed"})),
    )
    job_id, backend, status, payload, email = cur.fetchone()
    assert (backend, status, email) == ("claude-cli", "queued", OWNER)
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


def test_enqueue_refuses_anon_unknown_kind_and_non_owner(db):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_user(cur, None, role="anon")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        cur.execute("select public.llm_job_enqueue('rescore', '{}'::jsonb)")
    db.rollback()
    cur = db.cursor()
    as_user(cur, OWNER)
    with pytest.raises(psycopg.errors.RaiseException):
        cur.execute("select public.llm_job_enqueue('invent', '{}'::jsonb)")
    db.rollback()
    cur = db.cursor()
    as_user(cur, OTHER)
    # RLS 014 (propriétaire seul) : un inconnu authentifié ne peut rien enfiler.
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        cur.execute("select public.llm_job_enqueue('rescore', '{}'::jsonb)")


def test_rls_owner_reads_own_rows_others_nothing_service_role_all(db):
    cur = db.cursor()
    as_user(cur, OWNER)
    cur.execute("select public.llm_job_enqueue('deadlines', '{}'::jsonb)")
    cur.execute("select count(*) from public.llm_job")
    assert cur.fetchone()[0] == 1
    as_user(cur, OTHER)
    cur.execute("select count(*) from public.llm_job")
    assert cur.fetchone()[0] == 0
    cur.execute("reset role")
    cur.execute("set local role service_role")
    cur.execute("select count(*) from public.llm_job")
    assert cur.fetchone()[0] == 1


def test_one_open_job_per_user_and_kind_is_enforced_by_the_index(db):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_admin(cur)
    insert = "insert into public.llm_job (user_email, kind, backend) values (%s, 'rescore', 'sdk')"
    cur.execute(insert, (OTHER,))
    with pytest.raises(psycopg.errors.UniqueViolation):
        cur.execute(insert, (OTHER,))
    db.rollback()
    cur = db.cursor()
    as_admin(cur)
    cur.execute("insert into public.llm_job (user_email, kind, backend, status) "
                "values (%s, 'rescore', 'sdk', 'done')", (OTHER,))
    cur.execute(insert, (OTHER,))  # un job terminé n'empêche rien
    cur.execute("select count(*) from public.llm_job where user_email = %s", (OTHER,))
    assert cur.fetchone()[0] == 2


def test_usage_rows_follow_the_same_rls(db):
    cur = db.cursor()
    as_admin(cur)
    cur.execute(
        "insert into public.llm_usage (user_email, backend, model, input_tokens, output_tokens, "
        "cost_usd, billed) values (%s, 'claude-cli', 'claude-haiku-4-5', 1000, 100, 0.001, false)",
        (OWNER,),
    )
    as_user(cur, OWNER)
    cur.execute("select count(*) from public.llm_usage")
    assert cur.fetchone()[0] == 1
    as_user(cur, OTHER)
    cur.execute("select count(*) from public.llm_usage")
    assert cur.fetchone()[0] == 0


def test_updated_at_is_touched(db):
    cur = db.cursor()
    as_admin(cur)
    # now() est figé dans la transaction : on insère une valeur ancienne, le trigger
    # BEFORE UPDATE la ramène à now().
    cur.execute(
        "insert into public.llm_job (user_email, kind, backend, updated_at) "
        "values (%s, 'rescore', 'sdk', now() - interval '1 hour') returning id, updated_at",
        (OTHER,),
    )
    job_id, before = cur.fetchone()
    cur.execute(
        "update public.llm_job set status = 'running' where id = %s returning updated_at", (job_id,)
    )
    assert cur.fetchone()[0] > before
