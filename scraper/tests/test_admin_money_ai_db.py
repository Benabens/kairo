"""Tests SQL des onglets « Argent » et « IA » de l'administration (migration 247, admin v2 lot 3).

Valeurs écrites à la main (docs/plans/admin-lot-3.md) :

- Garde : un abonné, un jeton MCP du propriétaire et anon sont refusés, sur les deux fonctions.
- Mouvements sur 30 jours glissants : celui d'il y a 40 jours et celui de la sentinelle (compte
  interne) n'y sont pas ; l'adresse suit le compte ; un compte supprimé garde sa ligne, sans
  adresse.
- Renouvellements : l'annuel qui finit dans 12 jours, pas celui qui résilie, pas le mensuel.
- Paiement refusé, offerts (fin de gratuité), sources des payants (une ligne par payant).
- IA : coût du mois par usage (les appels de la 018, une ligne d'avant compte pour un) ; au
  plafond par compte (4 $ du plan Pro, llm_quota l'emporte, la valeur posée sur l'abonnement
  aussi) ; échecs du MOIS par catégorie (le mois dernier n'y est pas).
- Retour arrière : les deux fonctions disparaissent, la 247 se rejoue.

Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

import pytest

from tests.pgtenancy import OWNER_ID, as_admin, as_anon, as_owner, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
SQL = Path(__file__).resolve().parents[2] / "supabase"
MIGRATION = SQL / "migrations/247_admin_money_ai.sql"
ROLLBACK = SQL / "rollback/247_admin_money_ai_down.sql"
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")
FUNCTIONS = ("public.admin_money_detail()", "public.admin_ai_detail()")
MONTH_START = "date_trunc('month', now() at time zone 'utc') at time zone 'utc'"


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
    return {**out, "robot": robot}


def sub(cur, user: str, **cols) -> None:
    """Une ligne `subscription` enrichie (245), posée par le superutilisateur. Dates : SQL."""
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


def call(cur, fn: str) -> dict:
    as_owner(cur)
    cur.execute(f"select {fn}")
    return cur.fetchone()[0]


# ------------------------------------------------------------------------------------------------
# Garde
# ------------------------------------------------------------------------------------------------
@pytest.mark.parametrize("fn", FUNCTIONS)
def test_un_abonne_est_refuse(db, people, fn):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    sub(cur, people["alice"])
    as_user(cur, people["alice"], "alice@example.org")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        cur.execute(f"select {fn}")


@pytest.mark.parametrize("fn", FUNCTIONS)
def test_un_jeton_mcp_du_proprietaire_est_refuse(db, people, fn):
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
        cur.execute(f"select {fn}")


@pytest.mark.parametrize("fn", FUNCTIONS)
def test_anon_est_refuse(db, people, fn):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_anon(cur)
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        cur.execute(f"select {fn}")


# ------------------------------------------------------------------------------------------------
# Argent
# ------------------------------------------------------------------------------------------------
def test_base_vide(db, people):
    cur = db.cursor()
    assert call(cur, "public.admin_money_detail()") == {
        "movements_30d": [],
        "renewals": [],
        "payment_failed": [],
        "gifts": [],
        "paying_sources": [],
    }
    assert call(cur, "public.admin_ai_detail()") == {
        "by_kind": [],
        "at_cap": [],
        "failed_by_kind": {},
    }


def test_mouvements_sur_30_jours_glissants(db, people):
    cur = db.cursor()
    alice, bob, robot = people["alice"], people["bob"], people["robot"]
    ghost = "00000000-0000-4000-8000-00000000dead"  # compte supprimé : pas de clé étrangère
    as_admin(cur)
    cur.execute(
        "insert into public.subscription_mrr_event "
        "(account_id, at, mrr_before, mrr_after, movement, source) values "
        "(%s, now() - interval '40 days', 0, 900, 'new', 'webhook'), "
        "(%s, now() - interval '2 days', 900, 1800, 'expansion', 'webhook'), "
        "(%s, now() - interval '5 days', 0, 658, 'new', 'webhook'), "
        "(%s, now() - interval '1 day', 900, 0, 'churn', 'snapshot'), "
        "(%s, now() - interval '3 days', 0, 900, 'new', 'webhook')",
        (alice, alice, bob, ghost, robot),
    )
    rows = call(cur, "public.admin_money_detail()")["movements_30d"]
    assert [(r["email"], r["movement"], r["mrr_before"], r["mrr_after"]) for r in rows] == [
        (None, "churn", 900, 0),
        ("alice@example.org", "expansion", 900, 1800),
        ("bob@example.org", "new", 0, 658),
    ]
    assert rows[0]["account_id"] == ghost


def test_renouvellements_refus_offerts_et_sources(db, people):
    cur = db.cursor()
    alice, bob, carol, dan = people["alice"], people["bob"], people["carol"], people["dan"]
    # Annuel 79 € qui se renouvelle dans 12 jours.
    sub(
        cur,
        alice,
        amount_cents="7900",
        interval="'year'",
        current_period_end="now() + interval '12 days'",
    )
    # Annuel qui résilie : pas un renouvellement.
    sub(
        cur,
        bob,
        amount_cents="7900",
        interval="'year'",
        current_period_end="now() + interval '5 days'",
        cancel_at_period_end="true",
    )
    # Paiement refusé.
    sub(cur, carol, status="'past_due'", current_period_end="now() + interval '2 days'")
    # Offert (essai) qui finit dans 3 jours.
    sub(cur, dan, status="'trialing'", gift="true", current_period_end="now() + interval '3 days'")
    as_admin(cur)
    cur.execute(
        "insert into public.signup_attribution (user_id, source, medium, ref) values "
        "(%s, 'linkedin', 'social', null), (%s, null, null, 'ami')",
        (alice, carol),
    )
    d = call(cur, "public.admin_money_detail()")
    assert [(r["email"], r["amount_cents"]) for r in d["renewals"]] == [("alice@example.org", 7900)]
    assert [(r["email"], r["status"]) for r in d["payment_failed"]] == [
        ("carol@example.org", "past_due")
    ]
    assert [(r["email"], r["gift"], r["status"]) for r in d["gifts"]] == [
        ("dan@example.org", True, "trialing")
    ]
    assert d["gifts"][0]["gift_ends_at"] is not None
    sources = [(r["source"], r["ref"], r["share_cents"]) for r in d["paying_sources"]]
    # alice 7 900 / 12 = 658 ; bob 658 jusqu'à la fin de sa période ; carol 900 (refusé, payant).
    assert len(sources) == 3
    assert ("linkedin", None, 658) in sources
    assert (None, "ami", 900) in sources
    assert all(r["share_cents"] > 0 for r in d["paying_sources"])


# ------------------------------------------------------------------------------------------------
# IA
# ------------------------------------------------------------------------------------------------
def usage(cur, user: str, kind: str, cost: float, calls: int = 1, at: str = "now()") -> None:
    as_admin(cur)
    cur.execute(
        "insert into public.llm_usage (user_id, kind, backend, model, cost_usd, calls, created_at) "
        f"values (%s, %s, 'sdk', 'm', %s, %s, {at})",
        (user, kind, cost, calls),
    )


def test_cout_du_mois_par_usage(db, people):
    cur = db.cursor()
    alice, bob = people["alice"], people["bob"]
    usage(cur, alice, "score", 6, calls=200)
    usage(cur, bob, "score", 1.5, calls=0)  # ligne d'avant la 018 : un appel
    usage(cur, alice, "cv_sheet", 0.8, calls=4)
    usage(cur, alice, "score", 99, calls=9, at=f"{MONTH_START} - interval '1 day'")  # mois dernier
    rows = call(cur, "public.admin_ai_detail()")["by_kind"]
    assert [(r["kind"], r["calls"], float(r["cost_usd"])) for r in rows] == [
        ("score", 201, 7.5),
        ("cv_sheet", 4, 0.8),
    ]


def test_au_plafond_par_compte(db, people):
    cur = db.cursor()
    alice, bob, carol, dan, robot = (people[k] for k in ("alice", "bob", "carol", "dan", "robot"))
    for who in (alice, bob, carol, dan):
        sub(cur, who)
    # alice : 4,10 $ sur 4 $ (plan Pro) → au plafond.
    usage(cur, alice, "score", 4.1)
    # bob : 3,30 $ sur 4 $ → 82,5 %.
    usage(cur, bob, "score", 3.3)
    # carol : 3,30 $, mais llm_quota à 10 $ → 33 %, absente.
    usage(cur, carol, "score", 3.3)
    cur.execute("insert into public.llm_quota (user_id, monthly_usd) values (%s, 10)", (carol,))
    # dan : 2 $, plafond posé sur l'abonnement à 2 $ → au plafond.
    cur.execute(
        "update public.subscription set limits = %s::jsonb where user_id = %s",
        (json.dumps({"api_spend_cap_usd_per_month": "2"}), dan),
    )
    usage(cur, dan, "score", 2)
    # La sentinelle (compte interne) n'apparaît jamais.
    usage(cur, robot, "score", 50)
    rows = call(cur, "public.admin_ai_detail()")["at_cap"]
    assert [(r["email"], float(r["cost_usd"]), float(r["cap_usd"])) for r in rows] == [
        ("alice@example.org", 4.1, 4.0),  # 102,5 %
        ("dan@example.org", 2.0, 2.0),  # 100 %
        ("bob@example.org", 3.3, 4.0),
    ]


def test_au_plafond_seulement_avec_un_abonnement_en_cours(db, people):
    """Comme le worker (`routing.check_quota`) : sans abonnement en cours, aucun plafond."""
    cur = db.cursor()
    alice, bob, carol = (people[k] for k in ("alice", "bob", "carol"))
    # alice : période finie depuis 10 jours, au-delà des 3 jours de grâce de `running()` → absente.
    sub(cur, alice, current_period_end="now() - interval '10 days'")
    usage(cur, alice, "score", 4.1)
    # bob : aucun abonnement, un llm_quota à 1 $ → le worker refuse avant le plafond → absent.
    usage(cur, bob, "score", 3)
    cur.execute("insert into public.llm_quota (user_id, monthly_usd) values (%s, 1)", (bob,))
    # carol : période finie il y a 2 jours, dans la grâce → toujours plafonnée.
    sub(cur, carol, current_period_end="now() - interval '2 days'")
    usage(cur, carol, "score", 4.1)
    rows = call(cur, "public.admin_ai_detail()")["at_cap"]
    assert [r["email"] for r in rows] == ["carol@example.org"]


def test_echecs_du_mois_par_categorie(db, people):
    cur = db.cursor()
    as_admin(cur)
    for kind, at in (
        ("network", "now()"),
        ("network", "now()"),
        (None, "now()"),
        ("cap", f"{MONTH_START} - interval '1 hour'"),  # mois dernier
    ):
        cur.execute(
            "insert into public.llm_job (user_id, kind, backend, status, finished_at, error_kind) "
            f"values (%s, 'rescore', 'sdk', 'failed', {at}, %s)",
            (people["alice"], kind),
        )
    assert call(cur, "public.admin_ai_detail()")["failed_by_kind"] == {"network": 2, "unknown": 1}


# ------------------------------------------------------------------------------------------------
# Retour arrière
# ------------------------------------------------------------------------------------------------
def test_le_retour_arriere_efface_les_deux_fonctions_et_la_247_se_rejoue(db, people):
    cur = db.cursor()
    as_admin(cur)
    cur.execute(ROLLBACK.read_text(encoding="utf-8"))
    cur.execute(
        "select to_regprocedure('public.admin_money_detail()'), "
        "to_regprocedure('public.admin_ai_detail()')"
    )
    assert cur.fetchone() == (None, None)
    cur.execute(MIGRATION.read_text(encoding="utf-8"))
    assert "renewals" in call(cur, "public.admin_money_detail()")
