"""Tests SQL de l'admin v2, couche données (migration 245, chantier admin-donnees).

Mêmes chiffres que `app/src/lib/__tests__/admin-core.test.mts` (SQL = TS), écrits à la main
(docs/plans/admin-v2-recherche.md § Cas de test) :

- MRR : mensuel 9 € + annuel 79 € + offert + mensuel à 50 % jusqu'à demain = 2 008 centimes ;
  la remise finie = 2 458.
- Départs du mois : 4 payants le 1er, 1 résilié, 1 nouveau → 25 % ; un offert résilié ne compte pas.
- Depuis hier : instantané J-1 (2 payants, 1 800) et un annuel du jour → +1, +658.
- Projection de l'IA au 11 décembre : 18 $ + 1,40 $ × 20 j = 46 $ ; 1,80 $ → 54 $.
- Coût de l'IA / revenu : 4,48 $ pour 9 € → 0,44.
- Garde : un abonné et un jeton MCP du propriétaire sont refusés (42501) ; l'instantané et le
  rattrapage ne s'ouvrent qu'au service_role.
- Webhook rejoué (`billing_apply_v3`) : colonnes posées, mouvements du MRR écrits, idempotent.

Rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import json
import os
from datetime import UTC, datetime
from pathlib import Path

import pytest

from tests.pgtenancy import OWNER_ID, as_admin, as_anon, as_owner, as_service, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
SQL = Path(__file__).resolve().parents[2] / "supabase"
MIGRATION = SQL / "migrations/245_admin_v2_data.sql"
ROLLBACK = SQL / "rollback/245_admin_v2_data_down.sql"
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")
SECRET = "billing-test-secret"


@pytest.fixture
def db():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    yield conn
    conn.rollback()
    conn.close()


@pytest.fixture
def people(db) -> dict[str, str]:
    """Quatre comptes tiers et un compte interne (la sentinelle). Paywall éteint."""
    cur = db.cursor()
    out = {name: make_user(cur, f"{name}@example.org") for name in ("alice", "bob", "carol", "dan")}
    robot = make_user(cur, "sentinelle@example.org")
    as_admin(cur)
    cur.execute("update public.kairo_config set paywall = false where true")
    cur.execute(
        "insert into public.kairo_internal_account (user_id, label) values (%s, 'sentinelle')",
        (robot,),
    )
    cur.execute("insert into public.billing_secret (value) values (%s)", (SECRET,))
    return {**out, "robot": robot}


def sub(cur, user: str, **cols) -> None:
    """Une ligne `subscription` enrichie, posée par le superutilisateur. Dates : expressions SQL."""
    as_admin(cur)
    values = {
        "status": "'active'",
        "plan": "'pro'",
        "amount_cents": "900",
        "interval": "'month'",
        "gift": "false",
        "started_at": "now() - interval '60 days'",
        **cols,
    }
    names = ", ".join(["user_id", *values])
    cur.execute(
        f"insert into public.subscription ({names}) values (%s, {', '.join(values.values())})",
        (user,),
    )


def overview(cur) -> dict:
    as_owner(cur)
    cur.execute("select public.admin_overview()")
    return cur.fetchone()[0]


# ------------------------------------------------------------------------------------------------
# Garde
# ------------------------------------------------------------------------------------------------
def test_un_abonne_est_refuse(db, people):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    sub(cur, people["alice"])
    as_user(cur, people["alice"], "alice@example.org")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        cur.execute("select public.admin_overview()")


def test_un_jeton_mcp_du_proprietaire_est_refuse(db, people):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_owner(cur)
    claims = {
        "role": "authenticated",
        "sub": OWNER_ID,
        "email": "x@example.org",
        "client_id": "claude",
    }
    cur.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps(claims),))
    with pytest.raises(psycopg.errors.InsufficientPrivilege, match="Accès réservé"):
        cur.execute("select public.admin_overview()")


@pytest.mark.parametrize(
    "sql",
    [
        "select public.admin_daily_snapshot()",
        "select public.admin_backfill_subscription(%s, 'sub_x', '{}'::jsonb)",
    ],
)
@pytest.mark.parametrize("who", ["owner", "alice", "anon"])
def test_l_instantane_et_le_rattrapage_sont_au_service_seul(db, people, sql, who):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    {"owner": as_owner, "anon": as_anon}.get(who, lambda c: as_user(c, people["alice"]))(cur)
    args = (people["bob"],) if "%s" in sql else ()
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        cur.execute(sql, args)


def test_les_nouvelles_tables_ne_s_ouvrent_a_personne(db, people):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    for table in ("admin_daily", "subscription_mrr_event"):
        for become in (as_owner, as_anon):
            become(cur)
            cur.execute("savepoint s")
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                cur.execute(f"select count(*) from public.{table}")
            cur.execute("rollback to savepoint s")


# ------------------------------------------------------------------------------------------------
# MRR, départs, depuis hier (SQL = TS)
# ------------------------------------------------------------------------------------------------
def test_mrr_2008_puis_2458_quand_la_remise_finit(db, people):
    cur = db.cursor()
    sub(cur, people["alice"])
    sub(cur, people["bob"], amount_cents="7900", interval="'year'")
    sub(cur, people["carol"], status="'trialing'", gift="true")
    sub(cur, people["dan"], percent_off="50", discount_end="now() + interval '1 day'")
    sub(cur, people["robot"])  # compte interne : jamais compté
    sub(cur, OWNER_ID)  # le propriétaire non plus
    over = overview(cur)
    assert over["money"]["mrr_cents"] == 2008
    assert over["money"]["paying"] == 3
    assert over["money"]["gifted"] == 1
    as_admin(cur)
    cur.execute(
        "update public.subscription set discount_end = now() - interval '1 day' where user_id = %s",
        (people["dan"],),
    )
    assert overview(cur)["money"]["mrr_cents"] == 2458


def test_la_part_mensuelle_sql_dit_comme_le_ts(db, people):
    cur = db.cursor()
    as_admin(cur)
    cases = [
        ("active", 900, "month", None, None, None, False, 900),
        ("active", 7900, "year", None, None, None, False, 658),
        ("past_due", 900, "month", None, None, None, False, 900),
        ("trialing", 900, "month", None, None, None, False, 0),
        ("active", 900, "month", None, None, None, True, 0),
        ("active", 900, "month", 100, None, None, False, 0),
        ("active", 7900, "year", None, 1000, None, False, 575),  # (7900 - 1000) / 12
        ("canceled", 900, "month", None, None, None, False, 0),
        ("active", None, None, None, None, None, False, 0),
    ]
    for status, amount, interval, pct, off, end, gift, want in cases:
        cur.execute(
            "select kairo_private.subscription_share_cents(%s, %s, %s, %s, %s, %s, %s, now())",
            (status, amount, interval, pct, off, end, gift),
        )
        assert cur.fetchone()[0] == want, (status, amount, interval, pct, off, gift)


def test_departs_du_mois_25_pour_cent(db, people):
    cur = db.cursor()
    extra = {n: make_user(cur, f"{n}@example.org") for n in ("erin", "fred")}
    start = "date_trunc('month', now() at time zone 'utc') at time zone 'utc'"
    before = f"{start} - interval '20 days'"
    ended = f"greatest({start}, now() - interval '1 hour')"
    sub(cur, people["alice"], started_at=before)
    sub(cur, people["bob"], started_at=before)
    sub(cur, people["carol"], started_at=before, amount_cents="7900", interval="'year'")
    sub(cur, people["dan"], started_at=before, status="'canceled'", ended_at=ended)
    sub(cur, extra["erin"], started_at="now()")
    sub(cur, extra["fred"], started_at=before, status="'canceled'", gift="true", ended_at=ended)
    churn = overview(cur)["money"]["churn"]
    assert (churn["ended"], churn["at_start"]) == (1, 4)
    assert float(churn["rate"]) == pytest.approx(0.25)


def test_depuis_hier_un_abonne_et_6_58_de_plus(db, people):
    cur = db.cursor()
    as_admin(cur)
    cur.execute(
        "insert into public.admin_daily (day, accounts, paying, gifted, payment_failed, mrr_cents) "
        "values ((now() at time zone 'utc')::date - 1, 4, 2, 0, 0, 1800)"
    )
    sub(cur, people["alice"])
    sub(cur, people["bob"])
    sub(cur, people["carol"], amount_cents="7900", interval="'year'", started_at="now()")
    over = overview(cur)
    assert over["money"]["mrr_cents"] == 2458
    assert over["morning"]["since_yesterday"] == {"paying": 1, "mrr_cents": 658}
    assert over["morning"]["yesterday"]["mrr_cents"] == 1800


# ------------------------------------------------------------------------------------------------
# Coût de l'IA
# ------------------------------------------------------------------------------------------------
@pytest.mark.parametrize("per_day,want,alert", [(1.40, 46, False), (1.80, 54, True)])
def test_projection_au_11_decembre(db, per_day, want, alert):
    cur = db.cursor()
    as_admin(cur)
    cur.execute(
        "select kairo_private.spend_projection("
        "18, %s::numeric, '2026-12-11 09:00+00'::timestamptz, 50)",
        (f"{per_day * 7:.2f}",),
    )
    got = cur.fetchone()[0]
    assert got["days_left"] == 20
    assert float(got["projected_usd"]) == pytest.approx(want)
    assert got["alert"] is alert


def test_cout_de_l_ia_et_ratio_par_compte(db, people):
    cur = db.cursor()
    alice, bob = people["alice"], people["bob"]
    sub(cur, alice)
    sub(cur, bob, status="'trialing'", gift="true")
    as_admin(cur)
    cur.execute(
        "insert into public.llm_usage (user_id, kind, backend, model, cost_usd, created_at) values "
        "(%s, 'rescore', 'sdk', 'm', 4.48, now()), (%s, 'rescore', 'sdk', 'm', 0.50, now())",
        (alice, bob),
    )
    over = overview(cur)
    assert float(over["ai"]["spent_month_usd"]) == pytest.approx(4.98)
    assert float(over["ai"]["last_7_days_usd"]) == pytest.approx(4.98)
    top = {r["user_id"]: r for r in over["ai"]["cost_ratio_top"]}
    assert float(top[alice]["ratio"]) == pytest.approx(0.44, abs=0.005)
    assert top[alice]["margin_cents"] == 500
    assert top[bob]["ratio"] is None and top[bob]["revenue_cents"] == 0
    # Les comptes qui coûtent le plus d'abord (§ d-5), payants ou non.
    assert [r["user_id"] for r in over["ai"]["cost_ratio_top"]] == [alice, bob]


def test_offerts_qui_finissent_sous_7_jours_et_mrr_du_1er(db, people):
    cur = db.cursor()
    alice, bob, carol = people["alice"], people["bob"], people["carol"]
    sub(cur, bob, status="'trialing'", current_period_end="now() + interval '3 days'")
    sub(cur, carol, status="'trialing'", current_period_end="now() + interval '20 days'")
    month_start = "date_trunc('month', now() at time zone 'utc') at time zone 'utc'"
    cur.execute(
        "insert into public.subscription_mrr_event "
        "(account_id, at, mrr_before, mrr_after, movement, source) values "
        f"(%s, {month_start} - interval '20 days', 0, 900, 'new', 'backfill'), "
        f"(%s, {month_start} - interval '10 days', 900, 450, 'contraction', 'webhook'), "
        f"(%s, {month_start} + interval '1 second', 0, 658, 'new', 'webhook')",
        (alice, alice, carol),
    )
    money = overview(cur)["money"]
    assert money["gifted"] == 2
    assert money["gifts_ending_7d"] == 1
    assert money["mrr_at_month_start_cents"] == 450


def test_travaux_en_echec_par_categorie(db, people):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_admin(cur)
    for kind in ("network", "network", "cap"):
        cur.execute(
            "insert into public.llm_job (user_id, kind, backend, status, finished_at, error_kind) "
            "values (%s, 'rescore', 'sdk', 'failed', now(), %s)",
            (people["alice"], kind),
        )
    cur.execute("savepoint s")
    with pytest.raises(psycopg.errors.CheckViolation):
        cur.execute(
            "insert into public.llm_job (user_id, kind, backend, status, error_kind) "
            "values (%s, 'rescore', 'sdk', 'failed', 'whatever')",
            (people["alice"],),
        )
    cur.execute("rollback to savepoint s")
    over = overview(cur)
    assert over["jobs_failed_14d"] == 3  # clé de la v1, gardée
    assert over["health"]["jobs_failed_by_kind"] == {"network": 2, "cap": 1}


def test_la_vue_garde_les_cles_de_la_v1_et_reste_petite(db, people):
    cur = db.cursor()
    over = overview(cur)
    for key in (
        "accounts",
        "accounts_this_month",
        "onboarded",
        "subscribed",
        "blocked",
        "ai_cost_month_usd",
        "jobs_failed_14d",
        "jobs_stuck",
        "month_start",
    ):
        assert key in over, key
    for key in ("morning", "money", "ai", "health", "signups", "funnel"):
        assert key in over, key
    assert len(json.dumps(over)) < 16_000


# ------------------------------------------------------------------------------------------------
# Webhook rejoué : billing_apply_v3
# ------------------------------------------------------------------------------------------------
def apply(
    cur,
    user: str,
    event: str,
    status: str,
    amounts: dict | None,
    etype="customer.subscription.updated",
):
    as_anon(cur)
    cur.execute(
        "select public.billing_apply_v3(%s, %s, %s, %s, 'cus_a', 'sub_a', 'pro', %s, "
        "now() + interval '20 days', null, null, false, null, %s::jsonb)",
        (SECRET, event, etype, user, status, json.dumps(amounts) if amounts is not None else None),
    )
    return cur.fetchone()[0]


def events(cur, user: str) -> list[tuple[str, int, int]]:
    as_admin(cur)
    cur.execute(
        "select movement, mrr_before, mrr_after from public.subscription_mrr_event "
        "where account_id = %s order by at, id",
        (user,),
    )
    return cur.fetchall()


MONTHLY = {
    "amount_cents": 900,
    "interval": "month",
    "gift": False,
    "started_at": "2026-12-01T10:00:00Z",
    "ended_at": None,
    "percent_off": None,
    "amount_off_cents": None,
    "discount_end": None,
}


def test_le_webhook_pose_les_montants_et_les_mouvements(db, people):
    cur = db.cursor()
    alice = people["alice"]
    assert apply(cur, alice, "evt_1", "active", MONTHLY) is True
    as_admin(cur)
    cur.execute(
        "select amount_cents, interval, gift, started_at, ended_at, percent_off "
        "from public.subscription where user_id = %s",
        (alice,),
    )
    amount, interval, gift, started, ended, pct = cur.fetchone()
    assert (amount, interval, gift, ended, pct) == (900, "month", False, None, None)
    assert started == datetime(2026, 12, 1, 10, tzinfo=UTC)
    assert events(cur, alice) == [("new", 0, 900)]

    # Même événement rejoué par Stripe : rien de plus.
    assert apply(cur, alice, "evt_1", "active", MONTHLY) is False
    # Remise de 50 % : baisse.
    half = {**MONTHLY, "percent_off": 50, "discount_end": "2099-01-01T00:00:00Z"}
    apply(cur, alice, "evt_2", "active", half)
    # Remise inconnue (identifiant seul) : la ligne garde la sienne, aucun mouvement.
    unknown = {
        k: v
        for k, v in MONTHLY.items()
        if k not in ("percent_off", "amount_off_cents", "discount_end")
    }
    apply(cur, alice, "evt_3", "active", unknown)
    # Facture : aucun montant, rien ne bouge.
    apply(cur, alice, "evt_4", "active", None, etype="invoice.paid")
    # Résiliée, puis reprise : départ puis réactivation.
    apply(cur, alice, "evt_5", "canceled", {**half, "ended_at": "2026-12-20T00:00:00Z"})
    apply(cur, alice, "evt_6", "active", MONTHLY)
    assert events(cur, alice) == [
        ("new", 0, 900),
        ("contraction", 900, 450),
        ("churn", 450, 0),
        ("reactivation", 0, 900),
    ]
    over = overview(cur)
    moves = {m["movement"]: m for m in over["money"]["movements"]}
    assert moves["churn"]["delta_cents"] == -450 and moves["reactivation"]["accounts"] == 1


def test_un_montant_illisible_n_empeche_pas_l_abonnement(db, people):
    cur = db.cursor()
    bob = people["bob"]
    assert apply(cur, bob, "evt_bad", "active", {**MONTHLY, "amount_cents": "neuf"}) is True
    as_admin(cur)
    cur.execute("select status, amount_cents from public.subscription where user_id = %s", (bob,))
    assert cur.fetchone() == ("active", None)
    cur.execute("select count(*) from public.billing_event where id = 'evt_bad'")
    assert cur.fetchone()[0] == 1


def test_le_webhook_v2_reste_utilisable(db, people):
    cur = db.cursor()
    as_anon(cur)
    cur.execute(
        "select public.billing_apply_v2(%s, 'evt_v2', 'customer.subscription.updated', %s, "
        "'cus_b', 'sub_b', 'pro', 'active', now() + interval '20 days', null, null, false, null)",
        (SECRET, people["bob"]),
    )
    assert cur.fetchone()[0] is True


# ------------------------------------------------------------------------------------------------
# Instantané quotidien et rattrapage
# ------------------------------------------------------------------------------------------------
def test_l_instantane_du_jour_est_idempotent_et_rattrape_une_remise_finie(db, people):
    cur = db.cursor()
    alice = people["alice"]
    apply(
        cur,
        alice,
        "evt_a",
        "active",
        {**MONTHLY, "percent_off": 50, "discount_end": "2099-01-01T00:00:00Z"},
    )
    as_admin(cur)
    # La remise a fini sans webhook : l'instantané écrit la hausse.
    cur.execute(
        "update public.subscription set discount_end = now() - interval '1 hour' "
        "where user_id = %s",
        (alice,),
    )
    as_service(cur)
    cur.execute("select public.admin_daily_snapshot()")
    cur.execute("select public.admin_daily_snapshot()")
    as_admin(cur)
    cur.execute(
        "select count(*), max(mrr_cents), max(paying) from public.admin_daily "
        "where day = (now() at time zone 'utc')::date"
    )
    assert cur.fetchone() == (1, 900, 1)
    assert events(cur, alice) == [("new", 0, 450), ("expansion", 450, 900)]


def test_l_instantane_ecrit_le_depart_d_un_compte_supprime(db, people):
    cur = db.cursor()
    alice = people["alice"]
    apply(cur, alice, "evt_a", "active", MONTHLY)
    as_admin(cur)
    # Compte supprimé (sa ligne `subscription` part en cascade) avant le webhook « deleted ».
    cur.execute("delete from auth.users where id = %s", (alice,))
    as_service(cur)
    cur.execute("select public.admin_daily_snapshot()")
    cur.execute("select public.admin_daily_snapshot()")
    as_admin(cur)
    assert events(cur, alice) == [("new", 0, 900), ("churn", 900, 0)]


def test_le_rattrapage_pose_les_montants_et_un_seul_nouveau(db, people):
    cur = db.cursor()
    bob = people["bob"]
    as_admin(cur)
    cur.execute(
        "insert into public.subscription (user_id, plan, status, stripe_subscription_id) "
        "values (%s, 'pro', 'active', 'sub_bob')",
        (bob,),
    )
    yearly = {
        **MONTHLY,
        "amount_cents": 7900,
        "interval": "year",
        "started_at": "2026-11-02T00:00:00Z",
    }
    as_service(cur)
    cur.execute(
        "select public.admin_backfill_subscription(%s, 'sub_bob', %s::jsonb)",
        (bob, json.dumps(yearly)),
    )
    assert cur.fetchone()[0] == "updated"
    cur.execute(
        "select public.admin_backfill_subscription(%s, 'sub_bob', %s::jsonb)",
        (bob, json.dumps(yearly)),
    )
    # Un autre abonnement que celui de la ligne : rien.
    cur.execute(
        "select public.admin_backfill_subscription(%s, 'sub_autre', %s::jsonb)",
        (bob, json.dumps(yearly)),
    )
    assert cur.fetchone()[0] == "mismatch"
    as_admin(cur)
    cur.execute("select amount_cents, interval from public.subscription where user_id = %s", (bob,))
    assert cur.fetchone() == (7900, "year")
    as_admin(cur)
    cur.execute(
        "select movement, mrr_after, at from public.subscription_mrr_event where account_id = %s",
        (bob,),
    )
    rows = cur.fetchall()
    assert [(m, a) for m, a, _ in rows] == [("new", 658)]
    assert rows[0][2] == datetime(2026, 11, 2, tzinfo=UTC)


# ------------------------------------------------------------------------------------------------
# Retour arrière
# ------------------------------------------------------------------------------------------------
def test_le_retour_arriere_rend_la_v1_et_la_245_se_rejoue(db, people):
    cur = db.cursor()
    as_admin(cur)
    cur.execute(ROLLBACK.read_text(encoding="utf-8"))
    cur.execute(
        "select to_regclass('public.admin_daily'), to_regclass('public.subscription_mrr_event'), "
        "to_regprocedure('public.billing_apply_v3(text,text,text,uuid,text,text,text,text,timestamptz,"
        "timestamptz,jsonb,boolean,timestamptz,jsonb)'), "
        "(select count(*) from information_schema.columns where table_schema = 'public' "
        " and table_name = 'subscription' and column_name = 'amount_cents')"
    )
    assert cur.fetchone() == (None, None, None, 0)
    over = overview(cur)
    assert "money" not in over and "accounts" in over
    as_admin(cur)
    cur.execute(MIGRATION.read_text(encoding="utf-8"))
    assert "money" in overview(cur)
