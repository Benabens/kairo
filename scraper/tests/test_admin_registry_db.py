"""Tests SQL de l'onglet Comptes de l'admin v2 (migration 246, chantier admin-lot-2).

- `admin_accounts_money()` : la part mensuelle de chaque compte compté (mensuel 9 € → 900,
  offert → 0 et « offert », paiement refusé), jamais le propriétaire ni un compte interne.
- `admin_account_timeline(p_user)` : la ligne d'abonnement et les mouvements du MRR DU compte
  demandé, jamais ceux d'un autre ; compte inconnu → abonnement nul, aucun mouvement.
- Garde : un abonné, un anonyme et un jeton MCP du propriétaire sont refusés (42501).

Rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import json
import os
import uuid

import pytest

from tests.pgtenancy import OWNER_ID, as_admin, as_anon, as_owner, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

RPCS = [
    ("select * from public.admin_accounts_money()", False),
    ("select public.admin_account_timeline(%s)", True),
]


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
    """Trois comptes tiers et un compte interne (la sentinelle). Paywall éteint."""
    cur = db.cursor()
    out = {name: make_user(cur, f"{name}@example.org") for name in ("alice", "bob", "carol")}
    robot = make_user(cur, "sentinelle@example.org")
    as_admin(cur)
    cur.execute("update public.kairo_config set paywall = false where true")
    cur.execute(
        "insert into public.kairo_internal_account (user_id, label) values (%s, 'sentinelle')",
        (robot,),
    )
    return {**out, "robot": robot}


def sub(cur, user: str, **cols) -> None:
    """Une ligne `subscription` enrichie (245), posée en superutilisateur. Dates : du SQL."""
    as_admin(cur)
    values = {
        "status": "'active'",
        "plan": "'pro'",
        "amount_cents": "900",
        "interval": "'month'",
        "gift": "false",
        "started_at": "now() - interval '60 days'",
        "current_period_end": "now() + interval '20 days'",
        **cols,
    }
    names = ", ".join(["user_id", *values])
    cur.execute(
        f"insert into public.subscription ({names}) values (%s, {', '.join(values.values())})",
        (user,),
    )


def event(cur, user: str, days_ago: int, movement: str, before: int, after: int) -> None:
    as_admin(cur)
    cur.execute(
        "insert into public.subscription_mrr_event"
        " (account_id, at, mrr_before, mrr_after, movement, source)"
        " values (%s, now() - make_interval(days => %s), %s, %s, %s, 'webhook')",
        (user, days_ago, before, after, movement),
    )


def money(cur) -> dict[str, tuple]:
    as_owner(cur)
    cur.execute(
        "select user_id::text, share_cents, gifted, payment_failed, interval,"
        " gift_ends_at is not null from public.admin_accounts_money()"
    )
    return {r[0]: r[1:] for r in cur.fetchall()}


def timeline(cur, user: str) -> dict:
    as_owner(cur)
    cur.execute("select public.admin_account_timeline(%s)", (user,))
    return cur.fetchone()[0]


# ------------------------------------------------------------------------------------------------
# Garde
# ------------------------------------------------------------------------------------------------
@pytest.mark.parametrize(("sql", "takes_user"), RPCS)
@pytest.mark.parametrize("who", ["alice", "anon"])
def test_un_abonne_et_un_anonyme_sont_refuses(db, people, sql, takes_user, who):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    sub(cur, people["alice"])
    if who == "anon":
        as_anon(cur)
    else:
        as_user(cur, people["alice"], "alice@example.org")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        cur.execute(sql, (people["alice"],) if takes_user else ())


@pytest.mark.parametrize(("sql", "takes_user"), RPCS)
def test_un_jeton_mcp_du_proprietaire_est_refuse(db, people, sql, takes_user):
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
        cur.execute(sql, (people["alice"],) if takes_user else ())


# ------------------------------------------------------------------------------------------------
# L'argent par compte
# ------------------------------------------------------------------------------------------------
def test_argent_par_compte_sans_stripe(db, people):
    cur = db.cursor()
    sub(cur, people["alice"])  # mensuel 9 €
    in_10_days = "now() + interval '10 days'"
    sub(cur, people["bob"], status="'trialing'", gift="true", current_period_end=in_10_days)
    sub(cur, people["carol"], status="'past_due'", amount_cents="7900", interval="'year'")
    sub(cur, people["robot"])  # compte interne : jamais compté
    sub(cur, OWNER_ID)  # le propriétaire non plus
    out = money(cur)
    assert set(out) == {people["alice"], people["bob"], people["carol"]}
    assert out[people["alice"]] == (900, False, False, "month", False)
    assert out[people["bob"]] == (0, True, False, "month", True)
    # 79 € par an comptent 6,58 € par mois, paiement refusé compris.
    assert out[people["carol"]] == (658, False, True, "year", False)


def test_sans_abonnement_aucune_ligne(db, people):
    cur = db.cursor()
    assert money(cur) == {}


# ------------------------------------------------------------------------------------------------
# Chronologie d'une fiche
# ------------------------------------------------------------------------------------------------
def test_la_chronologie_ne_montre_que_le_compte_demande(db, people):
    cur = db.cursor()
    sub(cur, people["alice"], interval="'year'", amount_cents="7900")
    sub(cur, people["bob"])
    event(cur, people["alice"], 40, "new", 0, 900)
    event(cur, people["alice"], 10, "contraction", 900, 658)
    event(cur, people["bob"], 5, "new", 0, 900)

    t = timeline(cur, people["alice"])
    assert t["subscription"]["interval"] == "year"
    assert t["subscription"]["amount_cents"] == 7900
    assert t["subscription"]["gift"] is False
    assert t["subscription"]["started_at"] is not None
    # Du plus récent au plus ancien ; rien de bob.
    assert [(e["movement"], e["mrr_before"], e["mrr_after"]) for e in t["mrr_events"]] == [
        ("contraction", 900, 658),
        ("new", 0, 900),
    ]
    assert [e["movement"] for e in timeline(cur, people["bob"])["mrr_events"]] == ["new"]


def test_compte_inconnu_ou_sans_abonnement(db, people):
    cur = db.cursor()
    assert timeline(cur, people["carol"]) == {"subscription": None, "mrr_events": []}
    assert timeline(cur, str(uuid.uuid4())) == {"subscription": None, "mrr_events": []}
