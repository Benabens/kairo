"""Tests SQL du pont offres ↔ Réseau (migrations 013 → 024), contre une base où les migrations
001→024 sont appliquées. Ignorés sans KAIRO_TEST_DB_URL (jamais la prod).

    KAIRO_TEST_DB_URL=postgresql://postgres:postgres@127.0.0.1:54329/postgres \
        uv run pytest tests/test_reseau_bridge_db.py -q

Tout se joue dans UNE transaction annulée à la fin : la base ressort intacte.
La RLS et auth.uid() sont exercés en `set local role` + `request.jwt.claims`.
"""

from __future__ import annotations

import json
import os
import uuid

import pytest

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


# Depuis la 014, lire `opportunity` exige l'email du propriétaire dans le JWT (la
# RLS du Réseau, elle, reste par owner_id = auth.uid()).
OWNER_EMAIL = "abensur.benjamin@gmail.com"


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


def key(cur, name):
    cur.execute("select reseau.organization_match_key(%s)", (name,))
    return cur.fetchone()[0]


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("UBS", "ubs"),
        ("ubs", "ubs"),
        ("  UBS  ", "ubs"),
        ("Société Générale", "societe generale"),
        ("L'Oréal", "l oreal"),
        ("P&G", "p g"),
        ("Julius Bär", "julius bar"),
        ("Crédit Suisse (Schweiz) AG", "credit suisse schweiz ag"),
        ("UBS   Investment\tBank", "ubs investment bank"),  # mots métier conservés
        ("", ""),
        (None, ""),
    ],
)
def test_match_key(db, raw, expected):
    assert key(db.cursor(), raw) == expected


@pytest.fixture
def world(db):
    """Deux utilisateurs Auth ; A a UBS (Marc courant, Old parti), Pictet (Nora), un alias
    « UBS Investment Bank » → UBS ; six offres Kairo. B n'a rien."""
    cur = db.cursor()
    a, b = str(uuid.uuid4()), str(uuid.uuid4())
    cur.execute("alter table auth.users disable trigger kairo_signup_allowlist")
    cur.execute(
        "insert into auth.users (id, email) values (%s, %s), (%s, %s)",
        (a, f"{a}@test", b, f"{b}@test"),
    )
    as_user(cur, a)
    cur.execute("insert into reseau.organization (name) values ('UBS') returning id")
    ubs = cur.fetchone()[0]
    cur.execute("insert into reseau.organization (name) values ('Pictet') returning id")
    pictet = cur.fetchone()[0]
    cur.execute(
        "insert into reseau.person (slug, first_name, last_name, title, last_contact_at) "
        "values ('marc-x', 'Marc', 'X', 'Analyst', '2026-09-01') returning id"
    )
    marc = cur.fetchone()[0]
    cur.execute(
        "insert into reseau.person (slug, first_name, last_name) "
        "values ('old-y', 'Old', 'Y') returning id"
    )
    old = cur.fetchone()[0]
    cur.execute(
        "insert into reseau.person (slug, descriptor) "
        "values ('nora', 'Recruteuse Pictet du forum') returning id"
    )
    nora = cur.fetchone()[0]
    cur.execute(
        "insert into reseau.person_organization (person_id, org_id, role, is_primary) "
        "values (%s, %s, 'Quant Analyst', true)",
        (marc, ubs),
    )
    cur.execute(
        "insert into reseau.person_organization (person_id, org_id, role, end_date) "
        "values (%s, %s, 'Intern', '2024-08-31')",
        (old, ubs),
    )
    cur.execute(
        "insert into reseau.person_organization (person_id, org_id) values (%s, %s)", (nora, pictet)
    )
    cur.execute(
        "insert into reseau.interaction (person_id, kind, title, happened_at) "
        "values (%s, 'message', 'Relance LinkedIn', '2026-09-10')",
        (marc,),
    )
    cur.execute(
        "insert into reseau.organization_alias (organization_id, alias) "
        "values (%s, 'UBS Investment Bank')",
        (ubs,),
    )
    as_admin(cur)
    opps = {}
    for company in ["ubs", "UBS Investment Bank", "UBS Group", "", "Pictet", "Ubs Bank"]:
        oid = str(uuid.uuid4())
        cur.execute(
            "insert into public.opportunity (id, title, company, dedupe_hash, source) "
            "values (%s, 'Offre', %s, %s, 'custom:test')",
            (oid, company, "h-" + oid),
        )
        opps[company] = oid
    return {"a": a, "b": b, "ubs": ubs, "pictet": pictet, "marc": marc, "opps": opps, "cur": cur}


def contacts(cur, opp_id):
    cur.execute(
        "select person_name, organization_name, role, last_interaction_title "
        "from public.reseau_contacts_for_opportunity(%s::uuid)",
        (opp_id,),
    )
    return cur.fetchall()


def test_rpc_matches_exact_and_alias_only(world):
    cur, o = world["cur"], world["opps"]
    as_user(cur, world["a"])
    assert contacts(cur, o["ubs"]) == [
        ("Marc X", "UBS", "Quant Analyst", "Relance LinkedIn")
    ]  # Old (parti) exclu
    assert contacts(cur, o["UBS Investment Bank"]) == [
        ("Marc X", "UBS", "Quant Analyst", "Relance LinkedIn")
    ]
    assert contacts(cur, o["Pictet"]) == [("Recruteuse Pictet du forum", "Pictet", None, None)]
    assert contacts(cur, o["UBS Group"]) == []  # pas d'alias → rien, jamais de fuzzy
    assert contacts(cur, o["Ubs Bank"]) == []  # proche mais différent → rien
    assert contacts(cur, o[""]) == []  # entreprise vide → rien
    assert contacts(cur, str(uuid.uuid4())) == []  # offre inconnue → rien


def test_rpc_is_isolated_by_owner_and_refused_to_anon(world):
    cur, o = world["cur"], world["opps"]
    as_user(cur, world["b"])
    assert contacts(cur, o["ubs"]) == []
    cur.execute("select count(*) from reseau.person")
    assert cur.fetchone()[0] == 0  # RLS
    as_user(cur, world["a"])
    cur.execute("select count(*) from reseau.person")
    assert cur.fetchone()[0] == 3
    as_user(cur, None, role="authenticated")  # session sans sub → auth.uid() null
    assert contacts(cur, o["ubs"]) == []
    as_user(cur, None, role="anon")
    with pytest.raises(Exception, match="permission denied"):
        contacts(cur, o["ubs"])


def test_organizations_and_link_unlink(world):
    cur, o = world["cur"], world["opps"]
    as_user(cur, world["a"])
    cur.execute("select name, contact_count from public.reseau_organizations()")
    assert cur.fetchall() == [("Pictet", 1), ("UBS", 1)]
    cur.execute("select public.reseau_link_company('UBS Group', %s)", (world["ubs"],))
    assert contacts(cur, o["UBS Group"]) == [("Marc X", "UBS", "Quant Analyst", "Relance LinkedIn")]
    cur.execute(
        "select public.reseau_link_company('UBS Group', %s)", (world["ubs"],)
    )  # même org : idempotent
    cur.execute("savepoint s1")
    with pytest.raises(Exception, match="déjà lié"):
        cur.execute("select public.reseau_link_company('ubs group', %s)", (world["pictet"],))
    cur.execute("rollback to savepoint s1")
    cur.execute("savepoint s2")
    with pytest.raises(Exception, match="canonique"):
        cur.execute("select public.reseau_unlink_company('UBS')")
    cur.execute("rollback to savepoint s2")
    cur.execute("select public.reseau_unlink_company('UBS Group')")
    assert contacts(cur, o["UBS Group"]) == []
    cur.execute("select public.reseau_unlink_company('jamais lié')")  # no-op
    as_user(cur, world["b"])
    cur.execute("select count(*) from public.reseau_organizations()")
    assert cur.fetchone()[0] == 0
    cur.execute("savepoint s3")
    with pytest.raises(Exception, match="inconnue"):
        cur.execute(
            "select public.reseau_link_company('UBS Group', %s)", (world["ubs"],)
        )  # org de A
    cur.execute("rollback to savepoint s3")


def test_canonical_alias_trigger_and_collision(world):
    cur = world["cur"]
    as_user(cur, world["a"])
    cur.execute("insert into reseau.organization (name) values ('Lombard  Odier') returning id")
    lo = cur.fetchone()[0]
    cur.execute(
        "select alias, match_key from reseau.organization_alias where organization_id = %s", (lo,)
    )
    assert cur.fetchall() == [("Lombard  Odier", "lombard odier")]
    # collision : une organisation dont le nom est déjà un alias d'une autre → créée SANS alias
    cur.execute(
        "insert into reseau.organization (name) values ('UBS Investment Bank') returning id"
    )
    uib = cur.fetchone()[0]
    cur.execute("select count(*) from reseau.organization_alias where organization_id = %s", (uib,))
    assert cur.fetchone()[0] == 0
    cur.execute(
        "select organization_id from reseau.organization_alias "
        "where match_key = 'ubs investment bank'"
    )
    assert cur.fetchone()[0] == world["ubs"]


def test_search_people_qualified(world):
    cur = world["cur"]
    as_user(cur, world["a"])
    cur.execute("select person_id from reseau.search_people('marc')")
    assert [r[0] for r in cur.fetchall()] == [world["marc"]]
    cur.execute("select person_id from reseau.search_people('recruteuse')")
    assert len(cur.fetchall()) == 1
