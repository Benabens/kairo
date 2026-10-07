"""Tests SQL de l'espace Réseau (migrations 021 + 023), contre une base où toutes les
migrations sont appliquées (tests/pg/embedded.sh). Ignorés sans KAIRO_TEST_DB_URL.

    ./tests/pg/embedded.sh up
    KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres \
        uv run pytest tests/test_reseau_db.py -q

Tout se joue dans UNE transaction annulée à la fin : la base ressort intacte.
"""

from __future__ import annotations

import json
import os
import uuid

import pytest

from tests.pgtenancy import note

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

OWNER_EMAIL = "abensur.benjamin@gmail.com"


@pytest.fixture
def db():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    yield conn
    conn.rollback()
    conn.close()


def as_user(cur, user_id: str | None, role: str = "authenticated") -> None:
    cur.execute("reset role")
    claims = (
        json.dumps({"sub": user_id, "role": role, "email": OWNER_EMAIL})
        if user_id
        else json.dumps({"role": role})
    )
    cur.execute("select set_config('request.jwt.claims', %s, true)", (claims,))
    cur.execute(f"set local role {role}")


def as_admin(cur) -> None:
    cur.execute("reset role")
    cur.execute("select set_config('request.jwt.claims', '', true)")


@pytest.fixture
def world(db):
    """A : Société Générale (Paul actuel, Léa stagiaire 2025, Max parti, Zoé connaît
    quelqu'un), Pictet (Nora actuelle). B n'a rien. Offres : SocGen ×4 (bonne, écartée,
    échéance passée, non scorée), « SG » (sans alias), Pictet."""
    cur = db.cursor()
    a, b = str(uuid.uuid4()), str(uuid.uuid4())
    cur.execute("alter table auth.users disable trigger kairo_signup_allowlist")
    cur.execute(
        "insert into auth.users (id, email) values (%s, %s), (%s, %s)",
        (a, f"{a}@test", b, f"{b}@test"),
    )
    as_user(cur, a)
    cur.execute("insert into reseau.organization (name) values ('Société Générale') returning id")
    sg = cur.fetchone()[0]
    cur.execute("insert into reseau.organization (name) values ('Pictet') returning id")
    pictet = cur.fetchone()[0]
    people = {}
    for slug, first in [
        ("paul", "Paul"),
        ("lea", "Léa"),
        ("max", "Max"),
        ("zoe", "Zoé"),
        ("nora", "Nora"),
    ]:
        cur.execute(
            "insert into reseau.person (slug, first_name, title) "
            "values (%s, %s, 'Titre fiche') returning id",
            (slug, first),
        )
        people[slug] = cur.fetchone()[0]
    links = [
        ("paul", sg, "current", "Trader", None, None, None),
        (
            "lea",
            sg,
            "intern",
            "Stagiaire M&A",
            "2025-06-01",
            "2025-08-31",
            "a fait son stage chez SocGen en 2025",
        ),
        ("max", sg, "past", None, None, "2024-12-31", None),
        ("zoe", sg, "knows_someone", None, None, None, "connaît quelqu'un à la SocGen"),
        ("nora", pictet, "current", None, None, None, None),
    ]
    for slug, org, kind, role, start, end, ev in links:
        cur.execute(
            "insert into reseau.person_organization "
            "(person_id, org_id, relation_kind, role, start_date, end_date, evidence) "
            "values (%s, %s, %s, %s, %s, %s, %s)",
            (people[slug], org, kind, role, start, end, ev),
        )
    as_admin(cur)
    opps = {}
    for label, company, score, deadline in [
        ("sg_good", "Société Générale", 85, None),
        ("sg_dropped", "Societe Generale", 0, None),
        ("sg_past", "SOCIÉTÉ GÉNÉRALE", 90, "2020-01-01"),
        ("sg_unscored", "Société  Générale", None, None),
        ("sg_other", "SG", 88, None),
        ("pictet", "Pictet", 72, "2999-01-01"),
    ]:
        oid = str(uuid.uuid4())
        cur.execute(
            "insert into public.opportunity (id, title, company, dedupe_hash, deadline, source) "
            "values (%s, 'Offre', %s, %s, %s, 'custom:test')",
            (oid, company, "h-" + oid, deadline),
        )
        if score is not None:
            note(cur, a, oid, score)  # la note est celle du compte A (opportunity_user)
        opps[label] = oid
    return {"a": a, "b": b, "sg": sg, "pictet": pictet, "people": people, "opps": opps, "cur": cur}


def test_relation_kind_default_and_check(world):
    cur = world["cur"]
    as_user(cur, world["a"])
    cur.execute("insert into reseau.organization (name) values ('UBS') returning id")
    ubs = cur.fetchone()[0]
    cur.execute(
        "insert into reseau.person_organization (person_id, org_id) values (%s, %s) "
        "returning relation_kind, evidence",
        (world["people"]["paul"], ubs),
    )
    assert cur.fetchone() == ("current", None)
    cur.execute("savepoint s")
    with pytest.raises(Exception, match="relation_kind_check"):
        cur.execute(
            "insert into reseau.person_organization (person_id, org_id, relation_kind) "
            "values (%s, %s, 'ami')",
            (world["people"]["paul"], ubs),
        )
    cur.execute("rollback to savepoint s")


def test_updated_at_moves_on_update(world):
    cur = world["cur"]
    as_user(cur, world["a"])
    cur.execute(
        "select id, updated_at from reseau.person_organization where person_id = %s",
        (world["people"]["paul"],),
    )
    link, before = cur.fetchone()
    cur.execute("select pg_sleep(0.01)")
    # now() est figé dans la transaction : on vérifie seulement que le trigger réécrit la valeur.
    cur.execute(
        "update reseau.person_organization set updated_at = '2000-01-01', relation_kind = 'past', "
        "end_date = '2026-09-01' where id = %s returning updated_at",
        (link,),
    )
    after = cur.fetchone()[0]
    assert after.year != 2000 and after >= before


def v1(cur, opp):
    cur.execute("select person_name from public.reseau_contacts_for_opportunity(%s::uuid)", (opp,))
    return [r[0] for r in cur.fetchall()]


def v2(cur, opp):
    cur.execute(
        "select person_name, relation_kind, role, start_date::text, end_date::text, evidence "
        "from public.reseau_contacts_for_opportunity_v2(%s::uuid)",
        (opp,),
    )
    return cur.fetchall()


def test_v1_keeps_current_only(world):
    cur, o = world["cur"], world["opps"]
    as_user(cur, world["a"])
    assert v1(cur, o["sg_good"]) == ["Paul"]


def test_v2_returns_every_kind_in_order(world):
    cur, o = world["cur"], world["opps"]
    as_user(cur, world["a"])
    assert v2(cur, o["sg_good"]) == [
        ("Paul", "current", "Trader", None, None, None),
        (
            "Léa",
            "intern",
            "Stagiaire M&A",
            "2025-06-01",
            "2025-08-31",
            "a fait son stage chez SocGen en 2025",
        ),
        (
            "Max",
            "past",
            None,
            None,
            "2024-12-31",
            None,
        ),  # poste de la fiche jamais prêté à un ancien
        ("Zoé", "knows_someone", None, None, None, "connaît quelqu'un à la SocGen"),
    ]
    assert v2(cur, o["sg_other"]) == []  # « SG » : aucun alias → rien, jamais de fuzzy
    as_user(cur, world["b"])
    assert v2(cur, o["sg_good"]) == []


def test_v2_refused_to_anon_and_empty_without_session(world):
    cur, o = world["cur"], world["opps"]
    as_user(cur, None, role="authenticated")
    assert v2(cur, o["sg_good"]) == []
    as_user(cur, None, role="anon")
    with pytest.raises(Exception, match="permission denied"):
        v2(cur, o["sg_good"])


def network(cur):
    cur.execute(
        "select opportunity_id, person_id, organization_name, relation_kind "
        "from public.reseau_network_opportunities()"
    )
    return cur.fetchall()


def test_network_opportunities_open_offers_only(world):
    cur, o, p = world["cur"], world["opps"], world["people"]
    as_user(cur, world["a"])
    rows = network(cur)
    by_opp: dict[str, set[tuple]] = {}
    for opp, person, org, kind in rows:
        by_opp.setdefault(str(opp), set()).add((str(person), org, kind))
    assert set(by_opp) == {o["sg_good"], o["sg_unscored"], o["pictet"]}
    # écartée (0), échéance passée, « SG » sans alias : exclues
    assert by_opp[o["sg_good"]] == {
        (str(p["paul"]), "Société Générale", "current"),
        (str(p["lea"]), "Société Générale", "intern"),
        (str(p["max"]), "Société Générale", "past"),
        (str(p["zoe"]), "Société Générale", "knows_someone"),
    }
    assert by_opp[o["pictet"]] == {(str(p["nora"]), "Pictet", "current")}


def test_network_opportunities_isolated_and_refused_to_anon(world):
    cur = world["cur"]
    as_user(cur, world["b"])
    assert network(cur) == []
    as_user(cur, None, role="authenticated")
    assert network(cur) == []
    as_user(cur, None, role="anon")
    with pytest.raises(Exception, match="permission denied"):
        network(cur)


def test_network_follows_explicit_alias(world):
    cur, o = world["cur"], world["opps"]
    as_user(cur, world["a"])
    cur.execute("select public.reseau_link_company('SG', %s)", (world["sg"],))
    assert {str(r[0]) for r in network(cur)} >= {o["sg_other"]}


def test_groups_owner_isolation(world):
    cur, p = world["cur"], world["people"]
    as_user(cur, world["a"])
    cur.execute("insert into reseau.person_group (name) values ('Finance') returning id")
    g = cur.fetchone()[0]
    cur.execute(
        "insert into reseau.person_group_member (group_id, person_id) values (%s, %s)",
        (g, p["paul"]),
    )
    cur.execute("savepoint s")
    with pytest.raises(Exception, match="person_group_owner_name_idx"):
        cur.execute("insert into reseau.person_group (name) values (' finance ')")
    cur.execute("rollback to savepoint s")
    as_user(cur, world["b"])
    cur.execute("select count(*) from reseau.person_group")
    assert cur.fetchone()[0] == 0
    cur.execute("select count(*) from reseau.person_group_member")
    assert cur.fetchone()[0] == 0
