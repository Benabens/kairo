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
from pathlib import Path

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


# --- migration 117 : un lien peut rester « à préciser » ----------------------------------

SQL_117 = Path(__file__).resolve().parents[2] / "supabase"


def unset_link(world, slug: str = "ines", first: str = "Inès") -> str:
    """Un contact du compte A lié à la Société Générale SANS type : la note ne le disait pas."""
    cur = world["cur"]
    as_admin(cur)
    cur.execute(
        "select is_nullable from information_schema.columns where table_schema = 'reseau' "
        "and table_name = 'person_organization' and column_name = 'relation_kind'"
    )
    if cur.fetchone()[0] != "YES":
        pytest.skip("migration 117 non appliquée à cette base")
    as_user(cur, world["a"])
    cur.execute(
        "insert into reseau.person (slug, first_name) values (%s, %s) returning id", (slug, first)
    )
    person = cur.fetchone()[0]
    cur.execute(
        "insert into reseau.person_organization (person_id, org_id, relation_kind, role) "
        "values (%s, %s, null, 'Analyste') returning id",
        (person, world["sg"]),
    )
    return cur.fetchone()[0]


def test_a_link_can_be_saved_without_a_kind_and_a_given_kind_is_still_checked(world):
    cur = world["cur"]
    link = unset_link(world)
    cur.execute("select relation_kind from reseau.person_organization where id = %s", (link,))
    assert cur.fetchone() == (None,)
    cur.execute("savepoint s")
    with pytest.raises(Exception, match="relation_kind_check"):
        cur.execute(
            "update reseau.person_organization set relation_kind = 'ami' where id = %s", (link,)
        )
    cur.execute("rollback to savepoint s")
    # Il se précise plus tard, comme le fait le sélecteur de la fiche.
    cur.execute(
        "update reseau.person_organization set relation_kind = 'current' where id = %s", (link,)
    )


def test_an_unset_link_is_shown_as_such_and_is_not_a_current_job(world):
    cur, o = world["cur"], world["opps"]
    unset_link(world)
    as_user(cur, world["a"])
    rows = v2(cur, o["sg_good"])
    # Postes actuels, stages et anciens postes d'abord ; le lien à préciser vient avec les
    # liens indirects (l'app le range derrière eux : `relationRank`).
    assert [r[0] for r in rows[:3]] == ["Paul", "Léa", "Max"]
    assert sorted(r[0] for r in rows[3:]) == ["Inès", "Zoé"]
    assert ("Inès", None, "Analyste", None, None, None) in rows
    assert v1(cur, o["sg_good"]) == ["Paul"]  # « postes actuels » : il n'en est pas un
    cur.execute("select relation_kind from public.reseau_network_opportunities()")
    kinds = [r[0] for r in cur.fetchall()]
    assert None in kinds
    as_user(cur, world["b"])
    assert v2(cur, o["sg_good"]) == []


def test_117_rollback_removes_unset_links_only_then_migration_again(world):
    cur = world["cur"]
    link = unset_link(world)
    as_admin(cur)
    cur.execute("select count(*) from reseau.person_organization")
    before = cur.fetchone()[0]
    cur.execute((SQL_117 / "rollback/117_reseau_link_unset_down.sql").read_text(encoding="utf-8"))
    cur.execute("select count(*) from reseau.person_organization where id = %s", (link,))
    assert cur.fetchone()[0] == 0
    cur.execute("select count(*) from reseau.person_organization")
    assert cur.fetchone()[0] == before - 1
    insert = (
        "insert into reseau.person_organization (person_id, org_id, relation_kind) "
        "values (%s, %s, null)"
    )
    as_user(cur, world["a"])
    cur.execute("savepoint s")
    with pytest.raises(Exception, match='"relation_kind"'):
        cur.execute(insert, (world["people"]["paul"], world["sg"]))
    cur.execute("rollback to savepoint s")
    as_admin(cur)
    migration = (SQL_117 / "migrations/117_reseau_link_unset.sql").read_text(encoding="utf-8")
    cur.execute(migration)
    cur.execute(migration)  # ré-exécutable
    as_user(cur, world["a"])
    cur.execute(insert, (world["people"]["paul"], world["sg"]))
