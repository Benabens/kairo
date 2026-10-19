"""Tests SQL de l'export du compte (migration 141) : un compte récupère SES données, en un
fichier, abonné ou non — c'est ce qui reste ouvert quand le paywall ferme tout le reste.

    cd scraper && ./tests/pg/embedded.sh up
    KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres \
      uv run pytest tests/test_account_export_db.py -q

Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import os

import pytest

from tests.pgtenancy import as_admin, as_anon, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

EXPORT = "select public.kairo_account_export()"


@pytest.fixture
def db():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    yield conn
    conn.rollback()
    conn.close()


@pytest.fixture
def cur(db):
    cur = db.cursor()
    as_admin(cur)
    cur.execute("select to_regprocedure('public.kairo_account_export()') is not null")
    if not cur.fetchone()[0]:
        pytest.fail("migration 141 non appliquée : kairo_account_export() absente")
    return cur


@pytest.fixture
def people(cur) -> tuple[str, str]:
    alice, bob = make_user(cur, "alice@example.org"), make_user(cur, "bob@example.org")
    for user, who in ((alice, "Alice"), (bob, "Bob")):
        cur.execute(
            "insert into public.todo (user_id, text) values (%s, %s)", (user, f"Tâche de {who}")
        )
        cur.execute(
            "insert into reseau.person (owner_id, slug, first_name) values (%s, %s, %s)",
            (user, who.lower(), who),
        )
    return alice, bob


def export(cur, user: str, email: str) -> dict:
    as_user(cur, user, email)
    cur.execute(EXPORT)
    return cur.fetchone()[0]


def refused(db, do, *, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        do(db.cursor())


def test_chacun_exporte_ses_donnees_et_seulement_les_siennes(cur, people):
    alice, _bob = people
    data = export(cur, alice, "alice@example.org")
    assert data["format"] == "kairo-export-1"
    assert data["account"]["email"] == "alice@example.org"
    assert [t["text"] for t in data["todo"]] == ["Tâche de Alice"]
    assert [p["first_name"] for p in data["reseau"]["person"]] == ["Alice"]
    assert "user_id" not in data["todo"][0] and "owner_id" not in data["reseau"]["person"][0]


def test_l_export_reste_ouvert_sans_abonnement_quand_le_paywall_ferme_tout(cur, people):
    _alice, bob = people
    as_admin(cur)
    cur.execute("update public.kairo_config set paywall = true")
    as_user(cur, bob, "bob@example.org")
    cur.execute("select count(*) from public.todo")
    assert cur.fetchone()[0] == 0  # l'app lui est fermée…
    data = export(cur, bob, "bob@example.org")
    assert [t["text"] for t in data["todo"]] == ["Tâche de Bob"]  # …ses données, non


def test_ni_secret_ni_journal_technique_dans_l_export(cur, people):
    alice, _bob = people
    as_admin(cur)
    cur.execute(
        "insert into public.subscription (user_id, plan, status, stripe_customer_id) "
        "values (%s, 'pro', 'active', 'cus_secret')",
        (alice,),
    )
    data = export(cur, alice, "alice@example.org")
    for internal in ("apply_profile_secret", "copilot_pairing", "llm_job", "billing_event"):
        assert internal not in data
    # L'abonnement : son statut et sa fin de période, ni identifiant Stripe ni valeur interne.
    assert set(data["subscription"]) == {"status", "current_period_end"}


def test_un_visiteur_n_exporte_rien(db, cur):
    refused(db, lambda c: (as_anon(c), c.execute(EXPORT)), why="permission denied")


def test_trois_exports_par_jour_pas_plus(db, cur, people):
    alice, _bob = people
    for _ in range(3):
        export(cur, alice, "alice@example.org")
    refused(
        db,
        lambda c: (as_user(c, alice, "alice@example.org"), c.execute(EXPORT)),
        why="réessaie demain",
    )
