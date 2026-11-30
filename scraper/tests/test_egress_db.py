"""Lectures sobres (migration 231, docs/egress.md) : les fonctions qui renvoient un résultat au
lieu du catalogue entier.

    cd scraper && ./tests/pg/embedded.sh up
    KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres \
      uv run pytest tests/test_egress_db.py -q

Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import os

import pytest

from dedupe import fuzzy_key
from tests.pgtenancy import OWNER_ID, add_offer, as_admin, as_anon, as_service, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")


@pytest.fixture
def cur():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    cur = conn.cursor()
    as_admin(cur)
    cur.execute("select to_regprocedure('public.catalogue_fuzzy_candidates()') is not null")
    if not cur.fetchone()[0]:
        pytest.fail("migration 231 non appliquée")
    yield cur
    conn.rollback()
    conn.close()


def candidates(cur) -> dict[str, dict]:
    as_service(cur, OWNER_ID)
    cur.execute("select public.catalogue_fuzzy_candidates()")
    rows = cur.fetchone()[0]
    as_admin(cur)
    return {r["id"]: r for r in rows}


def test_every_python_group_is_found_without_its_text(cur) -> None:
    # Trois variantes que dedupe.fuzzy_key regroupe (casse, ponctuation, libellé de ville)…
    paris = add_offer(
        cur, "Software Engineer Intern", "Acmé SA", location="Paris", description="x" * 40
    )
    paris_fr = add_offer(cur, "software engineer, intern", "ACMÉ SA", location="Paris, France")
    zurich = add_offer(cur, "Software Engineer Intern", "Acmé SA", location="Zurich")
    # … une offre seule, et une offre privée d'un compte (jamais fusionnée).
    alone = add_offer(cur, "Quant Researcher Intern", "Gamma Capital", location="London")
    someone = make_user(cur, "egress-dedupe@example.org")
    private = add_offer(cur, "Quant Researcher Intern", "Gamma Capital", added_by=someone)
    assert fuzzy_key("Software Engineer Intern", "Acmé SA", "Paris") == fuzzy_key(
        "software engineer, intern", "ACMÉ SA", "Paris, France"
    )

    found = candidates(cur)
    # Zurich aussi : même titre et même société, la ville se départage en Python.
    assert {paris, paris_fr, zurich} <= set(found)
    assert alone not in found and private not in found
    assert "description" not in found[paris] and found[paris]["description_len"] == 40
    assert found[paris_fr]["description_len"] == 0


def test_only_the_service_may_call_it(cur) -> None:
    psycopg = pytest.importorskip("psycopg")
    for become in (as_anon, lambda c: as_user(c, OWNER_ID)):
        become(cur)
        cur.execute("savepoint s")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            cur.execute("select public.catalogue_fuzzy_candidates()")
        cur.execute("rollback to savepoint s")
        as_admin(cur)
