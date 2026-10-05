"""Tests SQL — migrations 070 (catalogue public) et 071 (limites d'abus).

070 : le drapeau `opportunity.owner_only` suit la source (liste blanche : pages carrières
et sources maison). Par la politique de lecture du chantier 1 (033), un compte non
propriétaire ne lit donc que les sources ouvertes ; le propriétaire lit tout. Prouvé sous
le rôle `authenticated` avec les claims d'un JWT, pas en service-role. Ces tests
demandent les migrations 030-034 (docs/TENANCY.md) : ignorés sur une base qui ne les a pas.
071 : le compteur borne chaque compte séparément, ne se laisse ni lire ni régler à la
main, et repart à la fenêtre suivante.

Ignoré sans KAIRO_TEST_DB_URL (jamais la prod) — voir tests/pg/embedded.sh. Tout se joue
dans une transaction annulée à la fin.
"""

from __future__ import annotations

import contextlib
import json
import os
import uuid

import pytest

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

OWNER_ID = "18142fb3-2c50-439b-b672-07f75ea2f332"
OWNER = "abensur.benjamin@gmail.com"
OTHER = "alice@example.com"
CLOSED = ["linkedin", "indeed", "glassdoor", "google", "jsearch:LinkedIn", "", "test"]
OPEN = ["ats:greenhouse:janestreet", "ats:lever:mistral", "custom:mlh", "custom:devpost"]


@pytest.fixture
def db():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    yield conn
    conn.rollback()
    conn.close()


def new_user(cur, email: str) -> str:
    uid = str(uuid.uuid4())
    cur.execute("reset role")
    cur.execute("alter table auth.users disable trigger user")
    cur.execute("insert into auth.users (id, email) values (%s, %s)", (uid, email))
    cur.execute("alter table auth.users enable trigger user")
    return uid


def as_role(cur, role: str, email: str | None = None, sub: str | None = None) -> None:
    cur.execute("reset role")
    claims = {"role": role, "sub": sub or str(uuid.uuid4()), **({"email": email} if email else {})}
    cur.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps(claims),))
    cur.execute(f"set local role {role}")


@pytest.fixture
def tenancy(db):
    """Les tests de la 070 s'appuient sur les colonnes et la politique du chantier 1."""
    cur = db.cursor()
    cur.execute(
        "select count(*) from information_schema.columns where table_schema = 'public' "
        "and table_name = 'opportunity' and column_name in ('owner_only', 'added_by')"
    )
    if cur.fetchone()[0] != 2:
        pytest.skip("migrations 030-034 (tenancy) absentes de cette base")
    return cur


def ingest(cur, source: str, **cols) -> str:
    """Une offre du catalogue, écrite comme l'ingestion (service_role, sans compte)."""
    opp = str(uuid.uuid4())
    row = {"id": opp, "dedupe_hash": f"cat-{opp}", "title": "Stage", "source": source, **cols}
    cur.execute("reset role")
    cur.execute("select set_config('request.jwt.claims', '', true)")
    names, marks = ", ".join(row), ", ".join(["%s"] * len(row))
    cur.execute(f"insert into public.opportunity ({names}) values ({marks})", list(row.values()))
    return opp


def owner_only(cur, opp: str) -> bool:
    cur.execute("reset role")
    cur.execute("select owner_only from public.opportunity where id = %s", (opp,))
    return cur.fetchone()[0]


def readable(cur, ids: list[str]) -> set[str]:
    cur.execute("select id::text from public.opportunity where id = any(%s::uuid[])", (ids,))
    return {row[0] for row in cur.fetchall()}


@pytest.mark.parametrize("source", CLOSED)
def test_ingesting_a_closed_source_reserves_the_offer_to_the_owner(tenancy, source):
    assert owner_only(tenancy, ingest(tenancy, source)) is True


@pytest.mark.parametrize("source", OPEN)
def test_ingesting_an_open_source_leaves_the_offer_shared(tenancy, source):
    assert owner_only(tenancy, ingest(tenancy, source)) is False


def test_a_flag_set_by_hand_on_an_open_source_is_kept(tenancy):
    opp = ingest(tenancy, "custom:mlh", owner_only=True)
    assert owner_only(tenancy, opp) is True
    tenancy.execute("update public.opportunity set title = 'Stage (maj)' where id = %s", (opp,))
    assert owner_only(tenancy, opp) is True


def test_the_flag_follows_the_source_when_it_changes(tenancy):
    opp = ingest(tenancy, "linkedin")
    tenancy.execute(
        "update public.opportunity set source = 'ats:greenhouse:acme' where id = %s", (opp,)
    )
    assert owner_only(tenancy, opp) is False
    tenancy.execute("update public.opportunity set source = 'indeed' where id = %s", (opp,))
    assert owner_only(tenancy, opp) is True


def test_the_ingestion_cannot_open_a_closed_source_by_writing_the_flag(tenancy):
    assert owner_only(tenancy, ingest(tenancy, "linkedin", owner_only=False)) is True


def test_a_private_offer_is_left_alone(tenancy):
    alice = new_user(tenancy, OTHER)
    opp = ingest(tenancy, "linkedin", added_by=alice)
    assert owner_only(tenancy, opp) is False


def test_another_account_only_reads_open_sources(tenancy):
    by_source = {source: ingest(tenancy, source) for source in CLOSED + OPEN}
    alice = new_user(tenancy, OTHER)
    as_role(tenancy, "authenticated", OTHER, alice)
    assert readable(tenancy, list(by_source.values())) == {by_source[s] for s in OPEN}


def test_the_owner_keeps_the_whole_catalogue(tenancy):
    ids = [ingest(tenancy, source) for source in CLOSED + OPEN]
    as_role(tenancy, "authenticated", OWNER, OWNER_ID)
    assert readable(tenancy, ids) == set(ids)


def test_anon_reads_nothing(tenancy):
    psycopg = pytest.importorskip("psycopg")
    ids = [ingest(tenancy, source) for source in OPEN]
    as_role(tenancy, "anon")
    # Aucune ligne, ou aucun droit sur la table : fermé dans les deux cas.
    with contextlib.suppress(psycopg.errors.InsufficientPrivilege):
        assert readable(tenancy, ids) == set()


@pytest.mark.parametrize(
    "source", [None, "LINKEDIN", "xats:greenhouse", "linkedin ats:x", " custom:x"]
)
def test_unknown_or_malformed_sources_are_closed(tenancy, source):
    tenancy.execute("select public.kairo_source_is_public(%s)", (source,))
    assert tenancy.fetchone()[0] is False


# --- 071 ---------------------------------------------------------------------


def hit(cur, scope: str) -> tuple[bool, int, int]:
    cur.execute(
        "select allowed, remaining, retry_after_seconds from public.rate_limit_hit(%s)", (scope,)
    )
    return cur.fetchone()


@pytest.fixture
def rule(db) -> str:
    scope = f"test-{uuid.uuid4()}"
    db.cursor().execute(
        "insert into public.rate_limit_rule (scope, max_hits, window_seconds) values (%s, 3, 3600)",
        (scope,),
    )
    return scope


def test_the_ceiling_stops_the_fourth_call(db, rule):
    cur = db.cursor()
    alice = new_user(cur, OTHER)
    as_role(cur, "authenticated", OTHER, alice)
    assert [hit(cur, rule)[:2] for _ in range(3)] == [(True, 2), (True, 1), (True, 0)]
    allowed, remaining, retry_after = hit(cur, rule)
    assert (allowed, remaining) == (False, 0)
    assert 1 <= retry_after <= 3600


def test_each_account_has_its_own_counter(db, rule):
    cur = db.cursor()
    alice, bob = new_user(cur, OTHER), new_user(cur, "bob@example.com")
    as_role(cur, "authenticated", OTHER, alice)
    for _ in range(4):
        hit(cur, rule)
    assert hit(cur, rule)[0] is False
    as_role(cur, "authenticated", "bob@example.com", bob)
    assert hit(cur, rule)[:2] == (True, 2)


def test_a_new_window_resets_the_counter(db, rule):
    cur = db.cursor()
    alice = new_user(cur, OTHER)
    as_role(cur, "authenticated", OTHER, alice)
    for _ in range(4):
        hit(cur, rule)
    cur.execute("reset role")
    cur.execute(
        "update public.rate_limit_counter set window_start = window_start - interval '1 hour' "
        "where user_id = %s",
        (alice,),
    )
    as_role(cur, "authenticated", OTHER, alice)
    assert hit(cur, rule)[:2] == (True, 2)


def test_an_unknown_action_is_refused(db):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    alice = new_user(cur, OTHER)
    as_role(cur, "authenticated", OTHER, alice)
    with pytest.raises(psycopg.errors.InvalidParameterValue):
        hit(cur, "action-inventee")


def test_anon_cannot_call_the_counter(db, rule):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_role(cur, "anon")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        hit(cur, rule)


@pytest.mark.parametrize(
    "statement",
    [
        "select * from public.rate_limit_counter",
        "update public.rate_limit_counter set hits = 0",
        "delete from public.rate_limit_counter",
        "update public.rate_limit_rule set max_hits = 100000",
        "select * from public.rate_limit_rule",
    ],
)
def test_an_account_cannot_read_or_tune_the_counters(db, rule, statement):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    alice = new_user(cur, OTHER)
    as_role(cur, "authenticated", OTHER, alice)
    hit(cur, rule)
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        cur.execute(statement)


def test_the_shipped_rules_cover_the_costly_actions(db):
    cur = db.cursor()
    cur.execute("select scope from public.rate_limit_rule where scope not like 'test-%'")
    assert {
        "capture",
        "scan",
        "billing_checkout",
        "billing_portal",
        "llm_enqueue",
        "apply_job",
    } <= {row[0] for row in cur.fetchall()}
