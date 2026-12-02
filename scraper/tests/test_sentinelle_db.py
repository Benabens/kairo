"""Tests SQL — migration 210 : la sentinelle (docs/SENTINELLE.md).

`sentinel_record` : clé anon + jeton partagé seulement, contenu rebâti champ par champ, purge à
90 jours. `sentinel_run` : lu par le propriétaire seul. `kairo_internal_account` : fermé à tous
les comptes ; un compte marqué n'a plus aucun budget d'IA (`llm_quota` à 0) et sort du compteur
de lancement. Rejouable, et son retour arrière rend la `launch_stats` de la 191.

Tout se joue dans une transaction annulée à la fin. Ignoré sans KAIRO_TEST_DB_URL (jamais la
prod) — tests/pg/embedded.sh.
"""

from __future__ import annotations

import json
import os
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from tests.pgtenancy import as_admin, as_anon, as_owner, as_user, copilot_run_stub, make_user

psycopg = pytest.importorskip("psycopg")

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

SQL = Path(__file__).resolve().parents[2] / "supabase"
MIGRATION = (SQL / "migrations" / "210_sentinelle.sql").read_text(encoding="utf-8")
PASSWORD_SETUP = (SQL / "migrations" / "214_sentinelle_password_setup.sql").read_text(
    encoding="utf-8"
)
ROLLBACK = (SQL / "rollback" / "210_sentinelle_down.sql").read_text(encoding="utf-8")
SECRET = "s" * 40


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
    copilot_run_stub(c)
    c.execute(MIGRATION)
    c.execute("insert into public.sentinel_secret (value) values (%s)", (SECRET,))
    return c


def run_payload(**over) -> dict:
    now = datetime.now(UTC)
    base = {
        "started_at": (now - timedelta(minutes=3)).isoformat(),
        "finished_at": now.isoformat(),
        "ok": False,
        "version": "abc123",
        "steps": [
            {
                "id": "landing",
                "status": "ok",
                "label": "Landing",
                "ms": 1234.6,
                "detail": "landing en 1211 ms",
                "metrics": {"landing_ms": 1211},
            },
            {
                "id": "email-link",
                "status": "fail",
                "ms": 9000,
                "detail": "jeton consommé",
                "metrics": {},
            },
        ],
    }
    base.update(over)
    return base


def record(cur, payload: dict, secret: str | None = SECRET):
    as_anon(cur)
    cur.execute("select public.sentinel_record(%s, %s::jsonb)", (secret, json.dumps(payload)))
    return cur.fetchone()[0]


def runs(cur) -> list[tuple]:
    as_admin(cur)
    cur.execute("select ok, version, steps from public.sentinel_run order by started_at")
    return cur.fetchall()


def test_the_sentinel_records_a_run_with_the_shared_secret_only(cur):
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        record(cur, run_payload(), secret="mauvais" * 6)
    cur.connection.rollback()
    as_admin(cur)
    cur.execute(MIGRATION)
    cur.execute("insert into public.sentinel_secret (value) values (%s)", (SECRET,))
    assert record(cur, run_payload()) is not None
    [(ok, version, steps)] = runs(cur)
    assert ok is False and version == "abc123"
    assert steps[0] == {
        "id": "landing",
        "status": "ok",
        "label": "Landing",
        "ms": 1235,
        "detail": "landing en 1211 ms",
        "metrics": {"landing_ms": 1211},
    }


def test_the_content_is_rebuilt_field_by_field(cur):
    payload = run_payload(
        version="pas une version !",
        ok="oui",
        steps=[
            {
                "id": "pages",
                "status": "fail",
                "label": "L" * 200,
                "ms": "beaucoup",
                "detail": "x" * 500,
                "metrics": {"inbox_ms": "12", "Bad Key": 3, "t": "abc"},
                "screenshot": "AAAA",
                "url": "https://app/x?token=1",
            },
            {"id": "Pas un id", "status": "ok", "ms": 1, "detail": ""},
            {"id": "callback", "status": "rouge", "ms": 1, "detail": ""},
            {"id": "wishlist", "status": "ok", "ms": 99999999, "detail": "ok"},
        ],
    )
    record(cur, payload)
    [(ok, version, steps)] = runs(cur)
    assert ok is False and version is None
    assert [s["id"] for s in steps] == ["pages", "wishlist"]
    pages, wishlist = steps
    assert set(pages) == {"id", "status", "label", "ms", "detail", "metrics"}
    assert pages["ms"] == 0 and len(pages["detail"]) == 300 and len(pages["label"]) == 80
    assert pages["metrics"] == {"inbox_ms": 12}
    assert wishlist["ms"] == 3600000


def test_dates_out_of_range_and_too_many_steps_are_refused(cur):
    old = datetime.now(UTC) - timedelta(days=5)
    with pytest.raises(psycopg.errors.InvalidParameterValue):
        record(cur, run_payload(started_at=old.isoformat(), finished_at=old.isoformat()))
    cur.connection.rollback()
    as_admin(cur)
    cur.execute(MIGRATION)
    cur.execute("insert into public.sentinel_secret (value) values (%s)", (SECRET,))
    with pytest.raises(psycopg.errors.InvalidParameterValue):
        record(
            cur, run_payload(steps=[{"id": "landing", "status": "ok", "ms": 1, "detail": ""}] * 41)
        )


def test_runs_older_than_90_days_are_purged(cur):
    as_admin(cur)
    cur.execute(
        "insert into public.sentinel_run (started_at, finished_at, ok, steps) "
        "values (now() - interval '91 days', now() - interval '91 days', true, '[]')"
    )
    record(cur, run_payload())
    assert len(runs(cur)) == 1


def test_only_the_owner_reads_the_runs(cur):
    record(cur, run_payload())
    alice = make_user(cur, "alice@example.org")
    as_admin(cur)
    cur.execute(
        "insert into public.subscription (user_id, plan, status) values (%s, 'pro', 'active')",
        (alice,),
    )
    as_user(cur, alice, "alice@example.org")
    cur.execute("select count(*) from public.sentinel_run")
    assert cur.fetchone()[0] == 0
    as_anon(cur)
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        cur.execute("select count(*) from public.sentinel_run")
    cur.connection.rollback()


def test_owner_sees_the_runs(cur):
    record(cur, run_payload())
    as_owner(cur)
    cur.execute("select count(*) from public.sentinel_run")
    assert cur.fetchone()[0] == 1


def test_internal_accounts_and_the_secret_are_closed_to_every_account(cur):
    for become in (as_anon, as_owner):
        become(cur)
        for table in ("kairo_internal_account", "sentinel_secret"):
            cur.execute("savepoint s")
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                cur.execute(f"select * from public.{table}")
            cur.execute("rollback to savepoint s")


def test_a_marked_account_gets_no_ai_budget_and_leaves_the_launch_counter(cur):
    sentinel = make_user(cur, "abonne@sentinelle.resend.app")
    alice = make_user(cur, "alice@example.org")
    as_admin(cur)
    cur.execute("insert into public.llm_quota (user_id, monthly_usd) values (%s, 4)", (sentinel,))
    as_owner(cur)
    cur.execute("select (public.launch_stats(date '2026-01-01')->'totals'->>'signups')::int")
    before = cur.fetchone()[0]

    as_admin(cur)
    cur.execute(
        "insert into public.kairo_internal_account (user_id, label) "
        "values (%s, 'sentinelle-abonne')",
        (sentinel,),
    )
    cur.execute("select monthly_usd from public.llm_quota where user_id = %s", (sentinel,))
    assert float(cur.fetchone()[0]) == 0.0
    cur.execute(
        "select public.kairo_is_internal(%s), public.kairo_is_internal(%s)", (sentinel, alice)
    )
    assert cur.fetchone() == (True, False)

    as_owner(cur)
    cur.execute("select (public.launch_stats(date '2026-01-01')->'totals'->>'signups')::int")
    assert cur.fetchone()[0] == before - 1


def test_password_setup_is_service_role_only_and_configures_both_accounts(cur):
    libre = make_user(cur, "sentinelle-libre@kairocareer.app")
    abonne = make_user(cur, "sentinelle-abonne@kairocareer.app")
    as_admin(cur)
    cur.execute(PASSWORD_SETUP)
    cur.execute("set local role service_role")
    cur.execute(
        "select public.sentinel_setup_password_accounts(%s, %s, %s)",
        ("n" * 64, libre, abonne),
    )
    as_admin(cur)
    cur.execute(
        "select i.label, q.monthly_usd, s.plan, s.status, s.stripe_customer_id, "
        "p.onboarded_at is not null, p.alert_email "
        "from public.kairo_internal_account i "
        "join public.llm_quota q on q.user_id = i.user_id "
        "left join public.subscription s on s.user_id = i.user_id "
        "left join public.profile p on p.user_id = i.user_id "
        "where i.user_id in (%s, %s) order by i.label",
        (libre, abonne),
    )
    rows = cur.fetchall()
    assert rows[0] == ("sentinelle-abonne", 0, "pro", "active", None, True, False)
    assert rows[1][:2] == ("sentinelle-libre", 0)
    assert rows[1][2:] == (None, None, None, False, None)

    as_user(cur, libre, "sentinelle-libre@kairocareer.app")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        cur.execute(
            "select public.sentinel_setup_password_accounts(%s, %s, %s)",
            ("x" * 64, libre, abonne),
        )


def test_replayable_and_rollback_gives_back_launch_stats(cur):
    as_admin(cur)
    cur.execute(MIGRATION)
    cur.execute(ROLLBACK)
    cur.execute(
        "select to_regclass('public.sentinel_run'), to_regclass('public.kairo_internal_account')"
    )
    assert cur.fetchone() == (None, None)
    as_owner(cur)
    cur.execute("select public.launch_stats(date '2026-01-01') ? 'totals'")
    assert cur.fetchone()[0] is True
