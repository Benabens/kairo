"""Tests SQL — migration 191 : d'où viennent les inscrits, compteur de lancement.

`record_signup_attribution` : le compte écrit SA source, une fois, dans les 24 h de sa
création, valeurs nettoyées ; jamais celle d'un autre, jamais réécrite. `launch_stats` :
des agrégats, propriétaire seulement, le compte du propriétaire jamais compté.

Tout se joue dans une transaction annulée à la fin. Ignoré sans KAIRO_TEST_DB_URL (jamais
la prod) — tests/pg/embedded.sh.
"""

from __future__ import annotations

import os
import uuid
from pathlib import Path

import pytest

from tests.pgtenancy import (
    OWNER_ID,
    add_offer,
    as_admin,
    as_anon,
    as_owner,
    as_user,
    copilot_run_stub,
    make_user,
)

psycopg = pytest.importorskip("psycopg")

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

SQL = Path(__file__).resolve().parents[2] / "supabase"
MIGRATION = (SQL / "migrations" / "191_signup_attribution.sql").read_text(encoding="utf-8")
ROLLBACK = (SQL / "rollback" / "191_signup_attribution_down.sql").read_text(encoding="utf-8")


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
    return c


def record(cur, **kw) -> bool:
    cols = ["source", "medium", "campaign", "content", "ref"]
    cur.execute(
        "select public.record_signup_attribution(%s, %s, %s, %s, %s)",
        tuple(kw.get(c) for c in cols),
    )
    return cur.fetchone()[0]


def row_of(cur, user: str):
    as_admin(cur)
    cur.execute(
        "select source, medium, campaign, content, ref from public.signup_attribution "
        "where user_id = %s",
        (user,),
    )
    return cur.fetchone()


def test_a_new_account_records_its_source_once_cleaned(cur):
    alice = make_user(cur, "alice@example.org")
    as_user(cur, alice, "alice@example.org")
    first = dict(source="LinkedIn", medium="social", campaign="lancement-oct26", content="post1-fr")
    assert record(cur, **first) is True
    # Premier contact : une seconde arrivée ne réécrit rien.
    as_user(cur, alice, "alice@example.org")
    assert record(cur, source="reddit") is False
    assert row_of(cur, alice) == ("linkedin", "social", "lancement-oct26", "post1-fr", None)


def test_free_text_and_overlong_values_are_dropped(cur):
    bob = make_user(cur, "bob@example.org")
    as_user(cur, bob, "bob@example.org")
    dirty = dict(source="bob@example.org", medium="x" * 65, campaign="lancement oct", ref="sc-ba3")
    assert record(cur, **dirty) is True
    assert row_of(cur, bob) == (None, None, None, None, "sc-ba3")
    carl = make_user(cur, "carl@example.org")
    as_user(cur, carl, "carl@example.org")
    assert record(cur, source="<script>") is False  # rien d'utilisable : aucune ligne
    assert row_of(cur, carl) is None


def test_the_paywall_never_stops_a_signup_from_being_counted(cur):
    # Paywall actif (140) : à sa première connexion, un compte n'est jamais abonné. Sa source
    # s'enregistre quand même (sinon aucune inscription ne serait comptée) ; il ne relit pas sa
    # ligne sans abonnement (verrou restrictif, comme toute table d'un compte).
    as_admin(cur)
    cur.execute("update public.kairo_config set paywall = true where true")
    dana = make_user(cur, "dana@example.org")
    as_user(cur, dana, "dana@example.org")
    assert record(cur, source="linkedin") is True
    as_user(cur, dana, "dana@example.org")
    cur.execute("select count(*) from public.signup_attribution")
    assert cur.fetchone()[0] == 0
    assert row_of(cur, dana) == ("linkedin", None, None, None, None)


def test_an_old_account_logging_in_from_a_campaign_is_not_a_signup(cur):
    old = make_user(cur, "old@example.org")
    as_admin(cur)
    cur.execute(
        "update auth.users set created_at = now() - interval '3 days' where id = %s", (old,)
    )
    as_user(cur, old, "old@example.org")
    assert record(cur, source="linkedin") is False
    assert row_of(cur, old) is None


def test_nobody_writes_directly_or_reads_another_account(cur):
    alice = make_user(cur, "alice@example.org")
    bob = make_user(cur, "bob@example.org")
    as_user(cur, alice, "alice@example.org")
    record(cur, source="linkedin")
    as_user(cur, bob, "bob@example.org")
    cur.execute("select count(*) from public.signup_attribution")
    assert cur.fetchone()[0] == 0  # la ligne d'Alice est invisible pour Bob
    cur.execute("savepoint w")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        cur.execute(
            "insert into public.signup_attribution (user_id, source) values (%s, 'x')", (bob,)
        )
    cur.execute("rollback to savepoint w")
    as_anon(cur)
    cur.execute("savepoint a")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        cur.execute("select public.record_signup_attribution('x')")
    cur.execute("rollback to savepoint a")


def _stats(cur) -> dict:
    cur.execute("select public.launch_stats(date '2000-01-01')")
    return cur.fetchone()[0]


def test_launch_stats_are_aggregates_for_the_owner_only(cur):
    alice = make_user(cur, "alice@example.org")
    bob = make_user(cur, "bob@example.org")
    as_user(cur, alice, "alice@example.org")
    record(cur, source="linkedin", campaign="lancement-oct26")
    # Alice suit une offre le jour même : activée. Bob ne fait rien.
    as_admin(cur)
    n = uuid.uuid4().int % 10**9
    offer = add_offer(cur, url=f"https://job-boards.greenhouse.io/acme/jobs/{n}")
    cur.execute(
        "insert into public.application (opportunity_id, user_id, status) values (%s, %s, 'saved')",
        (offer, alice),
    )
    cur.execute("update public.profile set onboarded_at = now() where user_id = %s", (alice,))
    if cur.rowcount == 0:
        cur.execute(
            "insert into public.profile (user_id, onboarded_at) values (%s, now())", (alice,)
        )

    as_owner(cur)
    out = _stats(cur)
    # Le propriétaire n'est jamais compté.
    assert out["totals"]["signups"] == 2
    assert out["totals"]["onboarded"] == 1
    assert out["totals"]["activated"] == 1
    assert out["totals"]["eligible_j7"] == 0
    sources = {(s["source"], s["campaign"]): s["signups"] for s in out["by_source"]}
    assert sources == {("linkedin", "lancement-oct26"): 1, ("direct", ""): 1}
    text = str(out)
    for secret in (alice, bob, OWNER_ID, "alice@example.org", "bob@example.org"):
        assert secret not in text

    as_user(cur, bob, "bob@example.org")
    cur.execute("savepoint s")
    with pytest.raises(Exception, match="Réservé au propriétaire"):
        _stats(cur)
    cur.execute("rollback to savepoint s")


def test_active_at_day_seven_counts_only_accounts_old_enough(cur):
    late = make_user(cur, "late@example.org")
    gone = make_user(cur, "gone@example.org")
    as_admin(cur)
    cur.execute(
        "update auth.users set created_at = now() - interval '10 days', "
        "last_sign_in_at = now() - interval '1 day' where id = %s",
        (late,),
    )
    cur.execute(
        "update auth.users set created_at = now() - interval '10 days' where id = %s", (gone,)
    )
    as_owner(cur)
    totals = _stats(cur)["totals"]
    assert (totals["eligible_j7"], totals["active_j7"]) == (2, 1)


def test_rollback_removes_everything(cur):
    cur.execute(ROLLBACK)
    cur.execute(
        "select to_regclass('public.signup_attribution'), "
        "to_regprocedure('public.launch_stats(date)')"
    )
    assert cur.fetchone() == (None, None)
