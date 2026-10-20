"""Tests SQL des entreprises cibles (brief de Ben du 21/10/2026) — migration 175.

Chaque compte tient SA liste ordonnée d'entreprises : niveau 1 « rêve », niveau 2 « cible ».
Rien n'est posé d'office ; la liste ne se lit et ne s'écrit que sous le jeton de la personne,
et le worker (service_role) la lit pour le compte pour lequel il agit. Une entreprise se
reconnaît par son nom normalisé et par les alias EXPLICITES du Réseau du compte — jamais par
ressemblance.

Ignoré sans KAIRO_TEST_DB_URL (jamais la prod) — voir tests/pg/embedded.sh. Tout se joue dans
une transaction annulée à la fin.
"""

from __future__ import annotations

import json
import os

import pytest

from tests.pgtenancy import as_admin, as_anon, as_service, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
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
    cur = db.cursor()
    as_admin(cur)
    return make_user(cur, "alice@example.org"), make_user(cur, "bob@example.org")


def refused(db, do, *, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        do(db.cursor())


def save(cur, *items: tuple[str, int]) -> list[tuple]:
    payload = json.dumps([{"company": c, "tier": t} for c, t in items])
    cur.execute(
        "select company, tier, position from public.company_target_set(%s::jsonb)", (payload,)
    )
    return cur.fetchall()


def listed(cur) -> list[tuple]:
    cur.execute("select company, tier, position, names from public.company_target_list()")
    return cur.fetchall()


def test_chacun_sa_liste_rien_d_office(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    assert listed(cur) == []  # rien n'est posé d'office
    save(cur, ("Goldman Sachs", 1), ("Jane Street", 1), ("Optiver", 2))
    as_user(cur, bob)
    assert listed(cur) == []
    save(cur, ("Mistral AI", 2))
    cur.execute("delete from public.company_target")
    assert cur.rowcount == 1  # la sienne seulement
    as_user(cur, alice)
    assert listed(cur) == [
        ("Goldman Sachs", 1, 0, ["Goldman Sachs"]),
        ("Jane Street", 1, 1, ["Jane Street"]),
        ("Optiver", 2, 2, ["Optiver"]),
    ]
    refused(
        db,
        lambda c: (
            as_user(c, bob),
            c.execute(
                "insert into public.company_target (user_id, company, tier) values (%s, 'X', 1)",
                (alice,),
            ),
        ),
        why="row-level security",
    )


def test_enregistrer_remplace_la_liste_dans_son_ordre(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    save(cur, ("Goldman Sachs", 2), ("Jane Street", 1), ("Optiver", 2))
    cur.execute("select id from public.company_target where company = 'Goldman Sachs'")
    gs = cur.fetchone()[0]
    # Goldman Sachs passe en rêve et en tête, Optiver sort de la liste.
    assert save(cur, ("  goldman   SACHS ", 1), ("Jane Street", 1)) == [
        ("goldman SACHS", 1, 0),
        ("Jane Street", 1, 1),
    ]
    cur.execute("select id from public.company_target where match_key = 'goldman sachs'")
    assert cur.fetchone()[0] == gs  # la même entreprise écrite autrement : la même ligne
    assert [r[0] for r in listed(cur)] == ["goldman SACHS", "Jane Street"]
    assert save(cur) == []
    assert listed(cur) == []


def test_une_liste_mal_formee_est_refusee_en_entier(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    save(cur, ("Jane Street", 1))
    cases = [
        ([("Optiver", 3)], "company_target_tier_check"),
        ([("   ", 1)], "company_target_company_check"),
        ([("Jane Street", 1), ("JANE STREET", 2)], "company_target_duplicate"),
        ([(f"Firme {i}", 2) for i in range(61)], "company_target_limit"),
    ]
    for items, why in cases:
        refused(db, lambda c, items=items: (as_user(c, alice), save(c, *items)), why=why)
    assert [r[0] for r in listed(cur)] == ["Jane Street"]  # rien n'a bougé


def test_les_alias_explicites_du_reseau_et_rien_d_autre(db, people):
    """QRT : l'organisation du Réseau d'Alice porte aussi « Qube Research & Technologies ».
    Le Réseau d'Alice ne change rien pour Bob ; « Qube Capital » n'est pas QRT."""
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    cur.execute("insert into reseau.organization (name) values ('QRT') returning id")
    qrt = cur.fetchone()[0]
    cur.execute(
        "insert into reseau.organization_alias (organization_id, alias) values (%s, %s)",
        (qrt, "Qube Research & Technologies"),
    )
    cur.execute("insert into reseau.organization (name) values ('Qube Capital')")
    save(cur, ("qrt", 1))
    assert listed(cur)[0][3] == ["qrt", "Qube Research & Technologies"]
    as_user(cur, bob)
    save(cur, ("QRT", 1))
    assert listed(cur)[0][3] == ["QRT"]
    # Bob qui demande les noms du Réseau d'Alice par son identifiant : rien d'elle.
    cur.execute("select public.company_target_names(%s, 'QRT', 'qrt')", (alice,))
    assert cur.fetchone()[0] == ["QRT"]


def test_le_worker_lit_la_liste_du_compte_pour_lequel_il_agit(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    save(cur, ("Goldman Sachs", 1), ("Optiver", 2))
    as_user(cur, bob)
    save(cur, ("Mistral AI", 1))
    as_service(cur)
    cur.execute("select company, tier, names from public.kairo_company_targets(%s)", (alice,))
    assert cur.fetchall() == [("Goldman Sachs", 1, ["Goldman Sachs"]), ("Optiver", 2, ["Optiver"])]
    # Les noms de chaque entreprise de toutes les listes, sans dire à qui elles sont (passe
    # des offres mortes) ; la même entreprise dans deux listes : une ligne.
    as_user(cur, bob)
    save(cur, ("Mistral AI", 1), ("goldman sachs", 2))
    as_service(cur)
    cur.execute("select names from public.kairo_target_names()")
    assert sorted(cur.fetchall()) == [
        (["Goldman Sachs"],), (["Mistral AI"],), (["Optiver"],), (["goldman sachs"],)
    ]


def test_un_compte_ne_lit_pas_la_liste_d_un_autre_par_les_fonctions_du_worker(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    save(cur, ("Goldman Sachs", 1))
    for call in (
        lambda c: c.execute("select * from public.kairo_company_targets(%s)", (alice,)),
        lambda c: c.execute("select * from public.kairo_target_names()"),
    ):
        refused(db, lambda c, call=call: (as_user(c, bob), call(c)), why="permission denied")
        refused(db, lambda c, call=call: (as_anon(c), call(c)), why="permission denied")
    refused(db, lambda c: (as_anon(c), listed(c)), why="permission denied")
