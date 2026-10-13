"""Tests SQL — migration 111 : le plafond de candidatures qu'une annonce énonce
(`opportunity.apply_limit` + `apply_limit_quote`).

Ce que la base tient elle-même : un plafond ne s'écrit jamais sans la phrase de l'annonce qui
le dit, et cette phrase doit être dans la description ; quand le texte change et ne la porte
plus, le plafond tombe. Lu par tout compte qui voit l'offre, écrit par le service seul.

Ignoré sans KAIRO_TEST_DB_URL (jamais la prod) — voir tests/pg/embedded.sh. Tout se joue dans
une transaction annulée à la fin.
"""

from __future__ import annotations

import os
import uuid

import pytest

from tests.pgtenancy import add_offer, as_admin, as_anon, as_service, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

QUOTE = "you may submit a maximum of 2 applications."
TEXT = f"About the role. If you are interested in more than one location, {QUOTE} Good luck."


@pytest.fixture
def cur():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    yield conn.cursor()
    conn.rollback()
    conn.close()


def offer(cur, description: str = TEXT) -> str:
    as_admin(cur)
    return add_offer(
        cur,
        company="Millennium",
        source="ats:eightfold:campusjobs.mlp.com",
        description=description,
    )


def write(cur, offer_id: str, limit: int | None, quote: str | None) -> None:
    as_service(cur)
    cur.execute(
        "update public.opportunity set apply_limit = %s, apply_limit_quote = %s where id = %s",
        (limit, quote, offer_id),
    )


def read(cur, offer_id: str) -> tuple:
    as_admin(cur)
    cur.execute(
        "select apply_limit, apply_limit_quote from public.opportunity where id = %s", (offer_id,)
    )
    return cur.fetchone()


def refused(cur, sql: str, params: tuple = ()) -> bool:
    cur.execute("savepoint attempt")
    try:
        cur.execute(sql, params)
        blocked = cur.rowcount == 0
    except Exception:  # noqa: BLE001 — n'importe quel refus de la base
        blocked = True
    cur.execute("rollback to savepoint attempt")
    return blocked


def test_a_limit_is_written_with_the_sentence_of_the_posting(cur) -> None:
    posting = offer(cur)
    write(cur, posting, 2, QUOTE)
    assert read(cur, posting) == (2, QUOTE)


@pytest.mark.parametrize(
    ("limit", "quote"),
    [
        (2, "you may submit a maximum of 3 applications."),  # pas dans l'annonce
        (2, ""),
        (0, QUOTE),
        (11, QUOTE),
    ],
)
def test_a_limit_without_its_proof_is_refused(cur, limit, quote) -> None:
    """Rien d'inventé : la citation doit être dans le texte de l'annonce, mot pour mot."""
    posting = offer(cur)
    as_service(cur)
    assert refused(
        cur,
        "update public.opportunity set apply_limit = %s, apply_limit_quote = %s where id = %s",
        (limit, quote, posting),
    )
    assert read(cur, posting) == (None, None)


def test_half_a_limit_is_no_limit(cur) -> None:
    """Un nombre sans phrase, ou une phrase sans nombre : rien n'est gardé."""
    posting = offer(cur)
    write(cur, posting, 2, None)
    assert read(cur, posting) == (None, None)
    write(cur, posting, None, QUOTE)
    assert read(cur, posting) == (None, None)


def test_when_the_posting_no_longer_says_it_the_limit_falls(cur) -> None:
    """L'annonce est relue et la phrase a disparu : le plafond n'est plus prouvé."""
    posting = offer(cur)
    write(cur, posting, 2, QUOTE)
    as_service(cur)
    cur.execute(
        "update public.opportunity set description = 'A rewritten posting.' where id = %s",
        (posting,),
    )
    assert read(cur, posting) == (None, None)
    # Un autre champ qui change ne touche à rien.
    write(cur, posting, None, None)
    cur.execute("update public.opportunity set description = %s where id = %s", (TEXT, posting))
    write(cur, posting, 2, QUOTE)
    cur.execute("update public.opportunity set title = 'Retitled' where id = %s", (posting,))
    assert read(cur, posting) == (2, QUOTE)


def test_every_account_that_sees_the_offer_reads_its_limit_and_none_writes_it(cur) -> None:
    alice = make_user(cur, "alice@example.com")
    posting = offer(cur)
    write(cur, posting, 2, QUOTE)

    as_user(cur, alice)
    cur.execute(
        "select apply_limit, apply_limit_quote from public.opportunity where id = %s", (posting,)
    )
    assert cur.fetchone() == (2, QUOTE)
    assert refused(cur, "update public.opportunity set apply_limit = 5 where id = %s", (posting,))
    assert refused(
        cur, "update public.opportunity set apply_limit = null where id = %s", (posting,)
    )

    as_anon(cur)
    assert refused(cur, "select apply_limit from public.opportunity where id = %s", (posting,))
    assert read(cur, posting) == (2, QUOTE)


def test_an_account_cannot_state_a_limit_even_on_its_own_private_offer(cur) -> None:
    """Écrit par le service seul : la file et le serveur s'y fient pour retenir."""
    alice = make_user(cur, "alice@example.com")
    as_user(cur, alice)
    private = str(uuid.uuid4())
    cur.execute(
        "insert into public.opportunity "
        "(id, dedupe_hash, title, company, source, url, description) "
        "values (%s, %s, 'Stage', 'Acme', 'custom:manual', 'https://acme.example/jobs/1', %s)",
        (private, f"h-{private}", TEXT),
    )
    assert refused(
        cur,
        "update public.opportunity set apply_limit = 2, apply_limit_quote = %s where id = %s",
        (QUOTE, private),
    )
    assert read(cur, private) == (None, None)
