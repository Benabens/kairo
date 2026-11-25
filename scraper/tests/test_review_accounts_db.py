"""Tests SQL — migration 226 : comptes de relecture des annuaires (mcp/docs/annuaire-chatgpt.md).

`review_account_setup` : service_role seul, refuse un compte sans drapeau `kairo_review_until`
valide et le propriétaire ; pose l'accès offert (sans jamais écraser un abonnement Stripe), un
plafond d'IA de 2 $, les écritures MCP confirmées, aucun e-mail du jour ; rejouable.
`review_account_revoke` : coupe l'accès offert. `review_login_throttle` : 10 essais par clé en
15 min, clés validées, table fermée à tous.

Transaction annulée à la fin. Ignoré sans KAIRO_TEST_DB_URL (jamais la prod) — tests/pg/embedded.sh.
"""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path

import pytest

from tests.pgtenancy import OWNER_ID, as_admin, as_anon, as_service, as_user, make_user

psycopg = pytest.importorskip("psycopg")

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

SQL = Path(__file__).resolve().parents[2] / "supabase"
MIGRATION = (SQL / "migrations" / "226_review_accounts.sql").read_text(encoding="utf-8")
ROLLBACK = (SQL / "rollback" / "226_review_accounts_down.sql").read_text(encoding="utf-8")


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
    c.execute(
        "alter table auth.users add column if not exists raw_app_meta_data jsonb not null default '{}'::jsonb"
    )
    c.execute(MIGRATION)
    c.execute(MIGRATION)  # rejouable
    return c


def flag(cur, user: str, until: str | None) -> None:
    as_admin(cur)
    meta = {"kairo_review_until": until} if until else {}
    cur.execute(
        "update auth.users set raw_app_meta_data = %s::jsonb where id = %s", (json.dumps(meta), user)
    )


def key(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


def test_setup_ferme_aux_comptes_et_a_anon(cur):
    user = make_user(cur, "relecture@example.com")
    flag(cur, user, "2099-01-01T00:00:00Z")
    for become in (lambda: as_anon(cur), lambda: as_user(cur, user, "relecture@example.com")):
        become()
        cur.execute("savepoint s")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            cur.execute("select public.review_account_setup(%s, 30)", (user,))
        cur.execute("rollback to savepoint s")
        cur.execute("savepoint s")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            cur.execute("select public.review_account_revoke(%s)", (user,))
        cur.execute("rollback to savepoint s")


def test_setup_refuse_sans_drapeau_expire_ou_proprietaire(cur):
    user = make_user(cur, "pas-relecture@example.com")
    for until in (None, "2001-01-01T00:00:00Z"):
        flag(cur, user, until)
        as_service(cur)
        cur.execute("savepoint s")
        with pytest.raises(psycopg.errors.InvalidParameterValue):
            cur.execute("select public.review_account_setup(%s, 30)", (user,))
        cur.execute("rollback to savepoint s")
    flag(cur, OWNER_ID, "2099-01-01T00:00:00Z")
    as_service(cur)
    cur.execute("savepoint s")
    with pytest.raises(psycopg.errors.InvalidParameterValue):
        cur.execute("select public.review_account_setup(%s, 30)", (OWNER_ID,))
    cur.execute("rollback to savepoint s")
    flag(cur, user, "2099-01-01T00:00:00Z")
    as_service(cur)
    for days in (0, 91):
        cur.execute("savepoint s")
        with pytest.raises(psycopg.errors.InvalidParameterValue):
            cur.execute("select public.review_account_setup(%s, %s)", (user, days))
        cur.execute("rollback to savepoint s")


def test_setup_pose_acces_ia_mcp_et_coupe_les_emails_rejouable(cur):
    user = make_user(cur, "relecture2@example.com")
    flag(cur, user, "2099-01-01T00:00:00Z")
    as_admin(cur)
    cur.execute("insert into public.llm_quota (user_id, monthly_usd) values (%s, 50)", (user,))
    for _ in range(2):
        as_service(cur)
        cur.execute("select public.review_account_setup(%s, 30)", (user,))
    as_admin(cur)
    cur.execute(
        "select plan, status, current_period_end > now() + interval '29 days', stripe_subscription_id "
        "from public.subscription where user_id = %s",
        (user,),
    )
    assert cur.fetchone() == ("pro", "active", True, None)
    cur.execute("select monthly_usd from public.llm_quota where user_id = %s", (user,))
    assert float(cur.fetchone()[0]) == 2.0
    cur.execute("select confirm_writes from public.mcp_preference where user_id = %s", (user,))
    assert cur.fetchone()[0] is True
    cur.execute("select alert_email from public.profile where user_id = %s", (user,))
    assert cur.fetchone()[0] is False
    # Le compte lui-même a accès (paywall 140, allumé ici : coupé par défaut sur la base de test).
    as_admin(cur)
    cur.execute("update public.kairo_config set paywall = true where true")
    as_user(cur, user, "relecture2@example.com")
    cur.execute("select public.kairo_has_access()")
    assert cur.fetchone()[0] is True

    as_service(cur)
    cur.execute("select public.review_account_revoke(%s)", (user,))
    as_user(cur, user, "relecture2@example.com")
    cur.execute("select public.kairo_has_access()")
    assert cur.fetchone()[0] is False


def test_setup_n_ecrase_jamais_un_abonnement_stripe(cur):
    user = make_user(cur, "client@example.com")
    flag(cur, user, "2099-01-01T00:00:00Z")
    as_admin(cur)
    cur.execute(
        "insert into public.subscription (user_id, plan, status, stripe_subscription_id, current_period_end) "
        "values (%s, 'pro', 'past_due', 'sub_test', now() + interval '3 days')",
        (user,),
    )
    as_service(cur)
    cur.execute("select public.review_account_setup(%s, 30)", (user,))
    cur.execute("select public.review_account_revoke(%s)", (user,))
    as_admin(cur)
    cur.execute("select status from public.subscription where user_id = %s", (user,))
    assert cur.fetchone()[0] == "past_due"


def test_debit_dix_essais_par_cle_et_table_fermee(cur):
    ip, mail = key("203.0.113.7"), key("relecture@example.com")
    as_anon(cur)
    results = []
    for _ in range(11):
        cur.execute("select public.review_login_throttle(%s)", ([ip, mail],))
        results.append(cur.fetchone()[0])
    assert results == [True] * 10 + [False]
    # Une autre IP, même adresse : l'adresse est saturée aussi.
    cur.execute("select public.review_login_throttle(%s)", ([key("198.51.100.1"), mail],))
    assert cur.fetchone()[0] is False
    cur.execute("select public.review_login_throttle(%s)", ([key("198.51.100.1")],))
    assert cur.fetchone()[0] is True
    for bad in ([], ["pas-une-empreinte"], [ip] * 5):
        cur.execute("savepoint s")
        with pytest.raises(psycopg.errors.InvalidParameterValue):
            cur.execute("select public.review_login_throttle(%s::text[])", (bad,))
        cur.execute("rollback to savepoint s")
    for become in (lambda: as_anon(cur), lambda: as_service(cur)):
        become()
        cur.execute("savepoint s")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            cur.execute("select count(*) from public.review_login_attempt")
        cur.execute("rollback to savepoint s")


def test_retour_arriere(cur):
    as_admin(cur)
    cur.execute(ROLLBACK)
    cur.execute("select to_regclass('public.review_login_attempt'), to_regproc('public.review_account_setup')")
    assert cur.fetchone() == (None, None)
