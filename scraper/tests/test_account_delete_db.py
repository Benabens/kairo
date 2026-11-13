"""Tests SQL de la suppression d'un compte (migration 209) : `kairo_delete_own_account()` efface
le compte appelant et tout ce qui est à lui, jamais rien d'un autre compte ; elle marche sans
abonnement (paywall allumé) ; un visiteur ne peut pas l'appeler. Les captures de l'exécuteur
s'effacent par leur compte, et seulement par lui.

Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import os
import uuid

import pytest

from tests.pgtenancy import as_admin, as_anon, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

# Une table par famille : par user_id (boucle de la 209), par owner_id (cascade d'auth.users),
# et une offre privée ajoutée par le compte (cascade elle aussi).
COUNTS = {
    "auth": "select count(*) from auth.users where id = %s",
    "todo": "select count(*) from public.todo where user_id = %s",
    "subscription": "select count(*) from public.subscription where user_id = %s",
    "application": "select count(*) from public.application where user_id = %s",
    "person": "select count(*) from reseau.person where owner_id = %s",
    "offer": "select count(*) from public.opportunity where added_by = %s",
}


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
    """Alice part, Bob reste ; chacun a une ligne dans chaque famille. Paywall allumé, sans
    abonnement en cours pour Alice."""
    cur = db.cursor()
    alice, bob = make_user(cur, "alice@example.org"), make_user(cur, "bob@example.org")
    as_admin(cur)
    cur.execute("update public.kairo_config set paywall = true where true")
    for user in (alice, bob):
        opp = str(uuid.uuid4())
        cur.execute("insert into public.todo (user_id, text) values (%s, 'Relancer Léa')", (user,))
        cur.execute(
            "insert into public.subscription (user_id, plan, status) "
            "values (%s, 'free', 'canceled')",
            (user,),
        )
        cur.execute(
            "insert into public.opportunity "
            "(id, dedupe_hash, space, kind, title, company, source, added_by) "
            "values (%s, %s, 'internship', 'internship', 'SWE Intern', 'Acme', 'manual', %s)",
            (opp, f"del-{opp}", user),
        )
        cur.execute(
            "insert into public.application (user_id, opportunity_id, status) "
            "values (%s, %s, 'saved')",
            (user, opp),
        )
        cur.execute("insert into reseau.person (owner_id, slug) values (%s, 'lea-martin')", (user,))
    return alice, bob


def counts(cur, user: str) -> dict[str, int]:
    as_admin(cur)
    out = {}
    for name, sql in COUNTS.items():
        cur.execute(sql, (user,))
        out[name] = int(cur.fetchone()[0])
    return out


def test_le_compte_appelant_disparait_et_l_autre_reste(db, people):
    alice, bob = people
    cur = db.cursor()
    assert set(counts(cur, alice).values()) == {1}
    as_user(cur, alice, "alice@example.org")
    cur.execute("select public.kairo_delete_own_account()")
    assert set(counts(cur, alice).values()) == {0}
    assert set(counts(cur, bob).values()) == {1}


def test_un_visiteur_ne_peut_pas_l_appeler(db, people):
    import psycopg

    cur = db.cursor()
    as_anon(cur)
    with pytest.raises(psycopg.errors.InsufficientPrivilege), db.transaction():
        db.cursor().execute("select public.kairo_delete_own_account()")


def test_un_compte_n_efface_que_ses_captures(db, people):
    alice, bob = people
    cur = db.cursor()
    as_admin(cur)
    for user in (alice, bob):
        cur.execute(
            "insert into storage.objects (bucket_id, name) values ('apply-captures', %s)",
            (f"{user}/{uuid.uuid4()}/step-1.png",),
        )
    as_user(cur, alice, "alice@example.org")
    cur.execute("delete from storage.objects where bucket_id = 'apply-captures'")
    assert cur.rowcount == 1
    as_admin(cur)
    cur.execute(
        "select split_part(name, '/', 1) from storage.objects where bucket_id = 'apply-captures'"
    )
    assert [row[0] for row in cur.fetchall()] == [bob]
