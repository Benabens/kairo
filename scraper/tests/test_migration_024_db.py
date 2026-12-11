"""Répétition de la migration 024 (ancien schéma → reseau) sur une base NEUVE du Postgres
embarqué : migrations 001→023 (état de prod au 28/09), données du même ordre que la prod
(2 contacts, 4 faits, 2 organisations, 23 offres liées), comptes AVANT, 024 (deux fois :
idempotente), comptes APRÈS, puis comportement sous les nouveaux noms.

    ./tests/pg/embedded.sh up
    KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres \
        uv run pytest tests/test_migration_024_db.py -q
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(
    not DB_URL or not shutil.which("psql"), reason="KAIRO_TEST_DB_URL ou psql absent"
)

ROOT = Path(__file__).resolve().parents[2]
MIGRATIONS = sorted((ROOT / "supabase" / "migrations").glob("*.sql"))
STUB = Path(__file__).parent / "pg" / "auth_stub.sql"
REHEARSAL_DB = "kairo_rehearsal_024"
M024 = next((m for m in MIGRATIONS if m.name.startswith("024_")), None)


def old_schema_name() -> str:
    """L'ancien nom n'est écrit qu'une fois, dans la migration qui le renomme : on l'y lit."""
    found = re.search(r"alter schema (\w+) rename to reseau", M024.read_text()) if M024 else None
    if not found:
        pytest.skip("migration 024 introuvable ou sans renommage de schéma")
    return found.group(1)


def owner_email() -> str:
    """Avant la 030, kairo_is_owner() (014) comparait l'e-mail du JWT à l'adresse codée en
    dur dans cette migration : on la lit au lieu de la recopier en clair ici."""
    m014 = next((m for m in MIGRATIONS if m.name.startswith("014_")), None)
    found = re.search(r"= '([^']+@[^']+)'", m014.read_text()) if m014 else None
    if not found:
        raise RuntimeError("migration 014 introuvable ou sans adresse codée en dur")
    return found.group(1)


OWNER = "18142fb3-2c50-439b-b672-07f75ea2f332"
EMAIL = owner_email()


def psql(url: str, path: Path) -> None:
    subprocess.run(
        ["psql", "-q", "-v", "ON_ERROR_STOP=1", url, "-f", str(path)],
        check=True,
        capture_output=True,
    )


def as_owner(cur: Any) -> None:
    cur.execute("reset role")
    cur.execute(
        "select set_config('request.jwt.claims', %s, false)",
        (json.dumps({"sub": OWNER, "role": "authenticated", "email": EMAIL}),),
    )
    cur.execute("set role authenticated")


def as_admin(cur: Any) -> None:
    cur.execute("reset role")
    cur.execute("select set_config('request.jwt.claims', '', false)")


@pytest.fixture(scope="module")
def rehearsal() -> Iterator[dict[str, Any]]:
    psycopg = pytest.importorskip("psycopg")
    admin = psycopg.connect(DB_URL, autocommit=True)
    admin.execute(f"drop database if exists {REHEARSAL_DB} with (force)")
    admin.execute(f"create database {REHEARSAL_DB}")
    url = DB_URL.rsplit("/", 1)[0] + f"/{REHEARSAL_DB}"
    psql(url, STUB)
    for m in (m for m in MIGRATIONS if m.name < "024"):
        psql(url, m)
    conn = psycopg.connect(url, autocommit=True)
    yield {"conn": conn, "url": url, "m024": M024, "old": old_schema_name()}
    conn.close()
    admin.execute(f"drop database if exists {REHEARSAL_DB} with (force)")
    admin.close()


def seed(cur: Any, old: str) -> dict[str, str]:
    """Deux contacts comme en prod (le Maire, le Trader), 4 faits, 2 organisations, 23 offres
    Société Générale ouvertes."""
    cur.execute("alter table auth.users disable trigger kairo_signup_allowlist")
    # Le compte du propriétaire est déjà semé par le stub (auth_stub.sql).
    cur.execute(
        "insert into auth.users (id, email) values (%s, %s) on conflict (id) do nothing",
        (OWNER, EMAIL),
    )
    as_owner(cur)
    cur.execute(
        f"insert into {old}.organization (name) values ('Commune de Bougy-Villars') returning id"
    )
    commune = cur.fetchone()[0]
    cur.execute(f"insert into {old}.organization (name) values ('Société Générale') returning id")
    sg = cur.fetchone()[0]
    cur.execute(
        f"insert into {old}.person (slug, descriptor, title, tags) "
        "values ('maire-de-bougy-villars', 'Maire de Bougy-Villars', 'Maire', '{ubs,maire,epfl}') "
        "returning id"
    )
    maire = cur.fetchone()[0]
    cur.execute(
        f"insert into {old}.person (slug, descriptor, title, met_context, last_contact_at) "
        "values ('trader-croise-au-ski', 'Trader croisé au ski', 'Trader', 'Au ski', '2026-07-18') "
        "returning id"
    )
    trader = cur.fetchone()[0]
    for person, org, role in [(maire, commune, "Maire"), (trader, sg, "Trader")]:
        cur.execute(
            f"insert into {old}.person_organization (person_id, org_id, role, is_primary) "
            "values (%s, %s, %s, true)",
            (person, org, role),
        )
    for person, content in [
        (maire, "Ancien d'UBS"),
        (maire, "A réussi à placer sa fille"),
        (trader, "Croisé au ski"),
        (trader, "Trader actions"),
    ]:
        cur.execute(
            f"insert into {old}.fact (person_id, kind, content) values (%s, 'info', %s)",
            (person, content),
        )
    as_admin(cur)
    opps = []
    for i in range(23):
        oid = str(uuid.uuid4())
        company = "Société Générale" if i % 2 else "SOCIETE GENERALE"
        cur.execute(
            "insert into public.opportunity (id, title, company, dedupe_hash, score) "
            "values (%s, %s, %s, %s, 80)",
            (oid, f"Offre {i}", company, "h-" + oid),
        )
        opps.append(oid)
    return {"trader": str(trader), "maire": str(maire), "sg": str(sg), "opp": opps[0]}


COUNT_TABLES = [
    "person",
    "fact",
    "interaction",
    "reminder",
    "organization",
    "organization_alias",
    "person_organization",
    "person_group",
    "person_group_member",
    "person_link",
]


def counts(cur: Any, schema: str, rpc: str) -> dict[str, int]:
    as_owner(cur)
    out = {}
    for t in COUNT_TABLES:
        cur.execute(f"select count(*) from {schema}.{t}")
        out[t] = cur.fetchone()[0]
    cur.execute(f"select count(*) from public.{rpc}()")
    out["network_opportunities"] = cur.fetchone()[0]
    cur.execute(f"select count(*) from {schema}.search_people('trader')")
    out["search_trader"] = cur.fetchone()[0]
    as_admin(cur)
    return out


def test_rehearsal_rename_keeps_every_row_and_behaviour(rehearsal: dict[str, Any]) -> None:
    cur = rehearsal["conn"].cursor()
    old = rehearsal["old"]
    ids = seed(cur, old)
    before = counts(cur, old, f"{old}_network_opportunities")
    assert before == {
        "person": 2,
        "fact": 4,
        "interaction": 0,
        "reminder": 0,
        "organization": 2,
        "organization_alias": 2,
        "person_organization": 2,
        "person_group": 0,
        "person_group_member": 0,
        "person_link": 0,
        "network_opportunities": 23,
        "search_trader": 1,
    }

    psql(rehearsal["url"], rehearsal["m024"])
    psql(rehearsal["url"], rehearsal["m024"])  # idempotente
    after = counts(cur, "reseau", "reseau_network_opportunities")
    assert after == before

    # Plus aucun objet au nom de l'ancien projet.
    cur.execute("select count(*) from pg_namespace where nspname = %s", (old,))
    assert cur.fetchone()[0] == 0
    cur.execute(
        "select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace "
        "where n.nspname in ('public', 'reseau') and (p.proname ilike %(n)s "
        "or p.prosrc ilike %(n)s or array_to_string(p.proconfig, ',') ilike %(n)s)",
        {"n": f"%{old}%"},
    )
    assert cur.fetchone()[0] == 0

    as_owner(cur)
    # Le pont sous ses nouveaux noms, mêmes réponses.
    cur.execute(
        "select person_name, relation_kind, role from "
        "public.reseau_contacts_for_opportunity_v2(%s::uuid)",
        (ids["opp"],),
    )
    assert cur.fetchall() == [("Trader croisé au ski", "current", "Trader")]
    cur.execute(
        "select person_name from public.reseau_contacts_for_opportunity(%s::uuid)", (ids["opp"],)
    )
    assert cur.fetchall() == [("Trader croisé au ski",)]
    cur.execute("select name, contact_count from public.reseau_organizations()")
    assert cur.fetchall() == [("Commune de Bougy-Villars", 1), ("Société Générale", 1)]
    cur.execute("select public.reseau_link_company('SG Paris', %s::uuid)", (ids["sg"],))
    cur.execute("select public.reseau_unlink_company('SG Paris')")

    # Les triggers recréés marchent sous le nouveau schéma (recherche, alias canonique).
    cur.execute("insert into reseau.person (slug, first_name) values ('zoe', 'Zoé') returning id")
    cur.execute("select count(*) from reseau.search_people('zoe')")
    assert cur.fetchone()[0] == 1
    cur.execute("insert into reseau.organization (name) values ('Pictet  SA') returning id")
    org = cur.fetchone()[0]
    cur.execute(
        "select match_key from reseau.organization_alias where organization_id = %s", (org,)
    )
    assert cur.fetchall() == [("pictet sa",)]

    # Droits : anon refusé, anciennes RPC disparues.
    as_admin(cur)
    cur.execute("set role anon")
    with pytest.raises(Exception, match="permission denied"):
        cur.execute("select * from public.reseau_network_opportunities()")
    as_admin(cur)
    with pytest.raises(Exception, match="does not exist"):
        cur.execute(f"select * from public.{old}_network_opportunities()")


ROLLBACK = ROOT / "supabase" / "rollback" / "024_reseau_schema_down.sql"


def test_rollback_restores_old_names_then_024_reapplies(rehearsal: dict[str, Any]) -> None:
    """Retour arrière répété : mêmes comptes sous l'ancien nom, puis la 024 se réapplique."""
    cur = rehearsal["conn"].cursor()
    old = rehearsal["old"]
    as_admin(cur)
    forward = counts(cur, "reseau", "reseau_network_opportunities")

    psql(rehearsal["url"], ROLLBACK)
    assert counts(cur, old, f"{old}_network_opportunities") == forward
    cur.execute("select count(*) from pg_namespace where nspname = 'reseau'")
    assert cur.fetchone()[0] == 0
    cur.execute("select count(*) from pg_proc where proname like 'reseau\\_%%'")
    assert cur.fetchone()[0] == 0

    psql(rehearsal["url"], rehearsal["m024"])
    assert counts(cur, "reseau", "reseau_network_opportunities") == forward
