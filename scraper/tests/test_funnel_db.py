"""Tests SQL — migration 237 : l'entonnoir par semaine d'inscription (docs/ANALYTICS.md).

Des comptes par semaine, jamais un identifiant ni une adresse ; propriétaire exclu ; lisible par le
propriétaire ou le service seulement. Transaction annulée à la fin ; ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

import pytest

from tests.pgtenancy import OWNER_ID, as_admin, as_anon, as_owner, as_service, as_user, make_user

psycopg = pytest.importorskip("psycopg")

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

SQL = Path(__file__).resolve().parents[2] / "supabase"
MIGRATION = (SQL / "migrations" / "237_funnel.sql").read_text(encoding="utf-8")
ROLLBACK = (SQL / "rollback" / "237_funnel_down.sql").read_text(encoding="utf-8")


@pytest.fixture
def cur():
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    c = conn.cursor()
    as_admin(c)
    c.execute(MIGRATION)
    c.execute("update public.kairo_config set signup_open = true where true")
    yield c
    conn.rollback()
    conn.close()


def funnel(cur) -> dict:
    cur.execute("select public.kairo_funnel(current_date - 7)")
    return cur.fetchone()[0]


def total(f: dict, key: str) -> int:
    return sum(w[key] for w in f["semaines"])


def test_each_step_counts_only_the_accounts_that_reached_it_and_never_the_owner(cur):
    a = make_user(cur, "a@example.com")
    b = make_user(cur, "b@example.com")
    make_user(cur, "c@example.com")
    as_admin(cur)
    for uid in (a, b):
        cur.execute("delete from public.profile where user_id = %s", (uid,))
        cur.execute("insert into public.profile (user_id, onboarded_at) values (%s, now())", (uid,))
    cur.execute(
        "insert into public.subscription (user_id, stripe_subscription_id, plan, status)"
        " values (%s, 'sub_a', 'pro', 'active'),"
        " (%s, 'sub_b', 'pro', 'canceled')",
        (a, b),
    )
    cur.execute("insert into auth.oauth_consents (user_id) values (%s)", (a,))
    cur.execute(
        "insert into public.opportunity (space, kind, title, company, location, url, dedupe_hash,"
        " description, source) values ('internship', 'internship', 'Stage', 'Acme', 'Paris',"
        " 'https://jobs.example/funnel', 'funnel-237', 'Texte.', 'custom:funnel-test') returning id"
    )
    opp = cur.fetchone()[0]
    # notée par le worker pour a et b ; a l'a retenue puis y a candidaté
    cur.execute(
        "insert into public.opportunity_user (user_id, opportunity_id, score) values (%s, %s, 80),"
        " (%s, %s, 40)",
        (a, opp, b, opp),
    )
    cur.execute(
        "insert into public.application (user_id, opportunity_id, status, applied_at)"
        " values (%s, %s, 'applied', now())",
        (a, opp),
    )
    # le propriétaire a tout fait : il ne compte nulle part
    cur.execute(
        "insert into auth.oauth_consents (user_id)"
        " select %s where exists (select 1 from auth.users where id = %s)",
        (OWNER_ID, OWNER_ID),
    )

    as_owner(cur)
    f = funnel(cur)
    assert total(f, "inscrits") == 3
    assert total(f, "profil_rempli") == 2
    assert total(f, "abonnes") == 2
    assert total(f, "payants_aujourd_hui") == 1
    assert total(f, "resilies") == 1
    assert total(f, "assistant_connecte") == 1
    assert total(f, "offre_notee") == 2
    assert total(f, "offre_retenue") == 1
    assert total(f, "candidature") == 1


def test_the_output_holds_counts_only_no_identifier_or_address(cur):
    make_user(cur, "secret-person@example.com")
    as_service(cur)
    text = json.dumps(funnel(cur))
    assert "@" not in text and "secret" not in text
    as_admin(cur)
    cur.execute("select id::text from auth.users")
    for (uid,) in cur.fetchall():
        assert uid not in text


@pytest.mark.parametrize("who", ["member", "anon"])
def test_a_member_or_anon_cannot_read_the_funnel(cur, who):
    uid = make_user(cur, "m@example.com")
    as_user(cur, uid, "m@example.com") if who == "member" else as_anon(cur)
    with pytest.raises(psycopg.Error):
        funnel(cur)


def test_rollback_then_replay(cur):
    as_admin(cur)
    cur.execute(ROLLBACK)
    cur.execute("select to_regprocedure('public.kairo_funnel(date)')")
    assert cur.fetchone()[0] is None
    cur.execute(MIGRATION)
    as_owner(cur)
    assert "semaines" in funnel(cur)
