"""Tests SQL de la désinscription du résumé du jour (migration 225) :
`kairo_alert_unsubscribe(jeton, compte)` éteint `alert_email` du compte donné et de lui seul, sans
abonnement (paywall allumé), refuse sans le jeton serveur, n'allume jamais rien, et n'est ouverte
qu'au rôle anon de la route (pas à un compte connecté).

Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import os

import pytest

from tests.pgtenancy import as_admin, as_anon, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
SECRET = "jeton-serveur-de-test"
CALL = "select public.kairo_alert_unsubscribe(%s, %s)"
STATE = "select alert_email from public.profile where user_id = %s"
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")


@pytest.fixture
def db():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    yield conn
    conn.rollback()
    conn.close()


@pytest.fixture
def people(db) -> tuple[str, str]:
    """Alice et Bob reçoivent le résumé ; paywall allumé, aucun abonnement."""
    cur = db.cursor()
    alice, bob = make_user(cur, "alice@example.org"), make_user(cur, "bob@example.org")
    as_admin(cur)
    cur.execute("update public.kairo_config set paywall = true where true")
    cur.execute("insert into public.billing_secret (value) values (%s)", (SECRET,))
    for user in (alice, bob):
        cur.execute(
            "insert into public.profile (user_id, alert_email) values (%s, true) "
            "on conflict (user_id) do update set alert_email = true",
            (user,),
        )
    return alice, bob


def _state(cur, user: str) -> bool:
    as_admin(cur)
    cur.execute(STATE, (user,))
    return cur.fetchone()[0]


def test_eteint_le_compte_signe_et_lui_seul(db, people):
    alice, bob = people
    cur = db.cursor()
    as_anon(cur)
    cur.execute(CALL, (SECRET, alice))
    assert cur.fetchone()[0] is True
    assert _state(cur, alice) is False
    assert _state(cur, bob) is True
    as_anon(cur)
    cur.execute(CALL, (SECRET, alice))  # second clic : rien à faire, pas d'erreur
    assert cur.fetchone()[0] is False


def test_sans_le_jeton_serveur_rien_ne_change(db, people):
    alice, _ = people
    cur = db.cursor()
    as_anon(cur)
    psycopg = pytest.importorskip("psycopg")
    with pytest.raises(psycopg.errors.RaiseException):
        cur.execute(CALL, ("faux", alice))
    db.rollback()


def test_un_compte_connecte_ne_peut_pas_l_appeler(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice, "alice@example.org")
    psycopg = pytest.importorskip("psycopg")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        cur.execute(CALL, (SECRET, bob))
    db.rollback()


def test_compte_inconnu_ou_absent(db, people):
    cur = db.cursor()
    as_anon(cur)
    cur.execute(CALL, (SECRET, "00000000-0000-4000-8000-000000000000"))
    assert cur.fetchone()[0] is False
    cur.execute(CALL, (SECRET, None))
    assert cur.fetchone()[0] is False
