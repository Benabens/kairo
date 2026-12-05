"""Mémoire du scan, côté base (migration 235) : qui peut demander, et ce qui est à relire.
Le chemin complet (PostgREST, horizons réels entre transactions) : test_scan_memory_rest.py.

    cd scraper && ./tests/pg/embedded.sh up
    KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres \
      uv run pytest tests/test_catalogue_delta_db.py -q

Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import os

import pytest

from tests.pgtenancy import (
    OWNER_ID,
    add_offer,
    as_admin,
    as_anon,
    as_service,
    as_user,
    make_user,
    note,
)

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")


@pytest.fixture
def cur():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    cur = conn.cursor()
    as_admin(cur)
    cur.execute("select to_regproc('public.kairo_catalogue_delta')")
    if cur.fetchone()[0] is None:
        pytest.fail("migration 235 non appliquée")
    yield cur
    conn.rollback()
    conn.close()


def delta(cur, asked: dict[str, bool], since: int) -> dict[str, str]:
    hashes = list(asked)
    cur.execute(
        "select public.kairo_catalogue_delta(%s, %s, %s)",
        (hashes, [since] * len(hashes), [asked[h] for h in hashes]),
    )
    return dict(cur.fetchone()[0])


def test_only_the_workers_can_ask(cur) -> None:
    psycopg = pytest.importorskip("psycopg")
    for become in (as_anon, lambda c: as_user(c, OWNER_ID)):
        for call in (
            "select public.kairo_xid_horizon()",
            "select public.kairo_catalogue_delta('{}', '{}', '{}')",
        ):
            cur.execute("savepoint s")
            become(cur)
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                cur.execute(call)
            cur.execute("rollback to savepoint s")
    as_service(cur, OWNER_ID)
    cur.execute("select public.kairo_xid_horizon()")
    assert cur.fetchone()[0] > 0


def test_what_must_be_read_again(cur) -> None:
    ada = make_user(cur, "ada@example.com")
    as_admin(cur)
    public = add_offer(cur, "Public")
    bare = add_offer(cur, "Sans lecture")
    reserved = add_offer(cur, "Réservée", owner_only=True)
    personal = add_offer(cur, "Perso", added_by=ada)
    note(cur, ada, public, 70)
    note(cur, OWNER_ID, bare, 10)  # la lecture d'un autre compte ne compte pas pour Ada
    cur.execute("select txid_current()")
    written = cur.fetchone()[0]
    after = written + 1  # un horizon pris après ces écritures

    h = {o: f"t-{o}" for o in (public, bare, reserved, personal)}
    as_service(cur, ada)
    asked = {h[public]: True, h[bare]: False, h[reserved]: False, h[personal]: False}
    found = delta(cur, {**asked, "t-absente": False}, after)
    # Invisible pour Ada (réservée au propriétaire), personnelle (hors catalogue), absente.
    assert found == {h[reserved]: "gone", h[personal]: "gone", "t-absente": "gone"}
    # Une lecture qui avait une valeur et qui a disparu : à relire.
    assert delta(cur, {h[bare]: True}, after) == {h[bare]: "changed"}
    # Horizon pris avant l'écriture (la ligne, ou la lecture d'Ada) : à relire.
    assert delta(cur, {h[public]: True}, written) == {h[public]: "changed"}

    as_service(cur, OWNER_ID)
    assert delta(cur, {h[reserved]: False, h[bare]: True}, after) == {}
