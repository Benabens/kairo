"""Tests SQL — migrations 070 (catalogue public) et 071 (limites d'abus).

070 : le drapeau `opportunity.owner_only` suit la source (liste blanche : pages carrières
et sources maison). Par la politique de lecture du chantier 1 (033), un compte non
propriétaire ne lit donc que les sources ouvertes ; le propriétaire lit tout. Prouvé sous
le rôle `authenticated` avec les claims d'un JWT, pas en service-role. Ces tests
passent par les outils communs de tests/pgtenancy.py (docs/TENANCY.md § 10).
071 : le compteur borne chaque compte séparément, ne se laisse ni lire ni régler à la
main, et repart à la fenêtre suivante.

Ignoré sans KAIRO_TEST_DB_URL (jamais la prod) — voir tests/pg/embedded.sh. Tout se joue
dans une transaction annulée à la fin.
"""

from __future__ import annotations

import contextlib
import os
import uuid

import pytest

from tests.pgtenancy import add_offer, as_admin, as_anon, as_owner, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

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


@pytest.fixture
def cur(db):
    return db.cursor()


def ingest(cur, source: str, **cols) -> str:
    """Une offre du catalogue, écrite comme l'ingestion (service_role, sans compte)."""
    as_admin(cur)
    return add_offer(cur, source=source, **cols)


def owner_only(cur, opp: str) -> bool:
    as_admin(cur)
    cur.execute("select owner_only from public.opportunity where id = %s", (opp,))
    return cur.fetchone()[0]


def readable(cur, ids: list[str]) -> set[str]:
    cur.execute("select id::text from public.opportunity where id = any(%s::uuid[])", (ids,))
    return {row[0] for row in cur.fetchall()}


@pytest.mark.parametrize("source", CLOSED)
def test_ingesting_a_closed_source_reserves_the_offer_to_the_owner(cur, source):
    assert owner_only(cur, ingest(cur, source)) is True


@pytest.mark.parametrize("source", OPEN)
def test_ingesting_an_open_source_leaves_the_offer_shared(cur, source):
    assert owner_only(cur, ingest(cur, source)) is False


def test_a_flag_set_by_hand_on_an_open_source_is_kept(cur):
    opp = ingest(cur, "custom:mlh", owner_only=True)
    assert owner_only(cur, opp) is True
    cur.execute("update public.opportunity set title = 'Stage (maj)' where id = %s", (opp,))
    assert owner_only(cur, opp) is True


def test_the_flag_follows_the_source_when_it_changes(cur):
    opp = ingest(cur, "linkedin")
    cur.execute(
        "update public.opportunity set source = 'ats:greenhouse:acme' where id = %s", (opp,)
    )
    assert owner_only(cur, opp) is False
    cur.execute("update public.opportunity set source = 'indeed' where id = %s", (opp,))
    assert owner_only(cur, opp) is True


def test_the_ingestion_cannot_open_a_closed_source_by_writing_the_flag(cur):
    assert owner_only(cur, ingest(cur, "linkedin", owner_only=False)) is True


def test_no_later_write_can_open_a_closed_source(cur):
    opp = ingest(cur, "linkedin")
    cur.execute("update public.opportunity set owner_only = false where id = %s", (opp,))
    assert owner_only(cur, opp) is True
    cur.execute(
        "update public.opportunity set owner_only = false, title = 'Stage (maj)' where id = %s",
        (opp,),
    )
    assert owner_only(cur, opp) is True


def test_a_private_offer_is_left_alone(cur):
    alice = make_user(cur, OTHER)
    opp = ingest(cur, "linkedin", added_by=alice)
    assert owner_only(cur, opp) is False


def test_another_account_only_reads_open_sources(cur):
    by_source = {source: ingest(cur, source) for source in CLOSED + OPEN}
    alice = make_user(cur, OTHER)
    as_user(cur, alice, OTHER)
    assert readable(cur, list(by_source.values())) == {by_source[s] for s in OPEN}


def test_the_owner_keeps_the_whole_catalogue(cur):
    ids = [ingest(cur, source) for source in CLOSED + OPEN]
    as_owner(cur)
    assert readable(cur, ids) == set(ids)


def test_anon_reads_nothing(cur):
    psycopg = pytest.importorskip("psycopg")
    ids = [ingest(cur, source) for source in OPEN]
    as_anon(cur)
    # Aucune ligne, ou aucun droit sur la table : fermé dans les deux cas.
    with contextlib.suppress(psycopg.errors.InsufficientPrivilege):
        assert readable(cur, ids) == set()


@pytest.mark.parametrize(
    "source", [None, "LINKEDIN", "xats:greenhouse", "linkedin ats:x", " custom:x"]
)
def test_unknown_or_malformed_sources_are_closed(cur, source):
    cur.execute("select public.kairo_source_is_public(%s)", (source,))
    assert cur.fetchone()[0] is False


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


def test_the_ceiling_stops_the_fourth_call(cur, rule):
    alice = make_user(cur, OTHER)
    as_user(cur, alice, OTHER)
    assert [hit(cur, rule)[:2] for _ in range(3)] == [(True, 2), (True, 1), (True, 0)]
    allowed, remaining, retry_after = hit(cur, rule)
    assert (allowed, remaining) == (False, 0)
    assert 1 <= retry_after <= 3600


def test_each_account_has_its_own_counter(cur, rule):
    alice, bob = make_user(cur, OTHER), make_user(cur, "bob@example.com")
    as_user(cur, alice, OTHER)
    for _ in range(4):
        hit(cur, rule)
    assert hit(cur, rule)[0] is False
    as_user(cur, bob, "bob@example.com")
    assert hit(cur, rule)[:2] == (True, 2)


def test_a_new_window_resets_the_counter(cur, rule):
    alice = make_user(cur, OTHER)
    as_user(cur, alice, OTHER)
    for _ in range(4):
        hit(cur, rule)
    as_admin(cur)
    cur.execute(
        "update public.rate_limit_counter set window_start = window_start - interval '1 hour' "
        "where user_id = %s",
        (alice,),
    )
    as_user(cur, alice, OTHER)
    assert hit(cur, rule)[:2] == (True, 2)


def test_an_unknown_action_is_refused(cur):
    psycopg = pytest.importorskip("psycopg")
    alice = make_user(cur, OTHER)
    as_user(cur, alice, OTHER)
    with pytest.raises(psycopg.errors.InvalidParameterValue):
        hit(cur, "action-inventee")


def test_anon_cannot_call_the_counter(cur, rule):
    psycopg = pytest.importorskip("psycopg")
    as_anon(cur)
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
def test_an_account_cannot_read_or_tune_the_counters(cur, rule, statement):
    psycopg = pytest.importorskip("psycopg")
    alice = make_user(cur, OTHER)
    as_user(cur, alice, OTHER)
    hit(cur, rule)
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        cur.execute(statement)


def test_the_shipped_rules_cover_the_costly_actions(cur):
    cur.execute("select scope from public.rate_limit_rule where scope not like 'test-%'")
    assert {
        "capture",
        "scan",
        "billing_checkout",
        "billing_portal",
        "llm_enqueue",
        "apply_job",
    } <= {row[0] for row in cur.fetchall()}
