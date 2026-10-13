"""Tests SQL — migration 110 : la réconciliation d'une offre ajoutée à la main (097) ne perd
plus la note du compte.

L'incident du 12/10/2026 : quatre offres Millennium ajoutées à la main et notées ; le
connecteur Eightfold les collecte, l'ingestion pose sur chaque offre du catalogue une lecture
SANS note (le verdict des règles seulement), la réconciliation garde cette lecture-là et la
note part avec l'offre privée.

Fichier à part de `test_sources_db.py` (095-097), avec ses propres aides : aucune dépendance
entre les deux. Ignoré sans KAIRO_TEST_DB_URL (jamais la prod) — voir tests/pg/embedded.sh.
Tout se joue dans une transaction annulée à la fin.
"""

from __future__ import annotations

import os
import uuid

import pytest

from tests.pgtenancy import add_offer, as_admin, as_service, as_user, make_user, note

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

ALICE = "alice@example.com"
URL = "https://campusjobs.mlp.com/careers/job/755957778850"
SOURCE = "ats:eightfold:campusjobs.mlp.com"


@pytest.fixture
def cur():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    yield conn.cursor()
    conn.rollback()
    conn.close()


def private_offer(cur, user_id: str) -> str:
    """Une offre ajoutée à la main PAR le compte (sous sa RLS), suivie à son kanban."""
    as_user(cur, user_id)
    offer = str(uuid.uuid4())
    cur.execute(
        "insert into public.opportunity (id, dedupe_hash, title, company, source, url) "
        "values (%s, %s, 'Stage ajouté à la main', 'Millennium', 'custom:manual', %s)",
        (offer, f"h-{offer}", URL),
    )
    cur.execute(
        "insert into public.application (opportunity_id, status) values (%s, 'saved')", (offer,)
    )
    return offer


def catalogue_offer(cur) -> str:
    """La même annonce, collectée ensuite par le connecteur (service_role, sans compte)."""
    as_admin(cur)
    return add_offer(cur, company="Millennium", source=SOURCE, url=URL)


def reconcile(cur) -> None:
    as_service(cur)
    cur.execute("select count(*) from public.kairo_reconcile_private_offers(null, true)")
    assert cur.fetchone()[0] == 1


def readings(cur, user_id: str, columns: str) -> list[tuple]:
    as_admin(cur)
    cur.execute(
        f"select opportunity_id::text, {columns} from public.opportunity_user where user_id = %s",
        (user_id,),
    )
    return cur.fetchall()


def test_a_note_survives_a_reading_that_only_carries_a_rule_verdict(cur) -> None:
    """L'incident : la lecture du catalogue existe, mais sans note. Celle de l'offre privée
    ne part pas avec elle ; le verdict des règles, calculé sur l'annonce complète, reste."""
    alice = make_user(cur, ALICE)
    private, catalogue = private_offer(cur, alice), catalogue_offer(cur)
    as_service(cur)
    note(cur, alice, private, 86, score_reason="posée à la main", score_version="manuel")
    note(cur, alice, catalogue, None, rule_action="keep")

    reconcile(cur)

    assert readings(cur, alice, "score, score_reason, score_version, rule_action") == [
        (catalogue, 86, "posée à la main", "manuel", "keep")
    ]


def test_a_carried_note_is_the_interest_note_and_is_ranked_again(cur) -> None:
    """La note reprise a été donnée sur l'offre privée : elle reste la note d'intérêt, et la
    faisabilité se rejoue sur les faits de l'annonce (`rank_version` vide = à recalculer)."""
    alice = make_user(cur, ALICE)
    private, catalogue = private_offer(cur, alice), catalogue_offer(cur)
    as_service(cur)
    note(
        cur,
        alice,
        private,
        44,
        base_score=80,
        base_reason="intérêt",
        rank_version="v1",
        rank_flags=["geo:visa"],
    )
    note(cur, alice, catalogue, None, rule_action="keep")

    reconcile(cur)

    assert readings(cur, alice, "score, base_score, base_reason, rank_version, rank_flags") == [
        (catalogue, 44, 80, "intérêt", None, [])
    ]


def test_a_reading_already_noted_on_the_full_text_is_never_replaced(cur) -> None:
    alice = make_user(cur, ALICE)
    private, catalogue = private_offer(cur, alice), catalogue_offer(cur)
    as_service(cur)
    note(cur, alice, private, 40, score_reason="titre seul")
    note(cur, alice, catalogue, 88, score_reason="texte complet", base_score=88, rank_version="v1")

    reconcile(cur)

    assert readings(cur, alice, "score, score_reason, rank_version") == [
        (catalogue, 88, "texte complet", "v1")
    ]


def test_a_note_survives_a_reading_the_rules_dropped_on_the_full_text(cur) -> None:
    """Le 0 des règles n'est pas une note : comme à l'ingestion (`db._merge`), une vraie note
    survit à une offre écartée par les règles — leur verdict, lui, reste."""
    alice = make_user(cur, ALICE)
    private, catalogue = private_offer(cur, alice), catalogue_offer(cur)
    as_service(cur)
    note(cur, alice, private, 86, score_reason="posée à la main")
    note(
        cur,
        alice,
        catalogue,
        0,
        score_reason="[écarté par règles] titre exclu",
        base_score=0,
        base_reason="[écarté par règles] titre exclu",
        rank_version="v1",
        rule_action="drop",
    )

    reconcile(cur)

    assert readings(cur, alice, "score, base_score, score_reason, rule_action") == [
        (catalogue, 86, 86, "posée à la main", "drop")
    ]


def test_the_zero_of_the_rules_is_not_a_note_to_carry_either(cur) -> None:
    alice = make_user(cur, ALICE)
    private, catalogue = private_offer(cur, alice), catalogue_offer(cur)
    as_service(cur)
    note(cur, alice, private, 0, score_reason="[écarté par règles] titre exclu")
    note(cur, alice, catalogue, None, rule_action="keep")

    reconcile(cur)

    assert readings(cur, alice, "score, score_reason, rule_action") == [
        (catalogue, None, None, "keep")
    ]


def test_the_zero_of_a_hidden_copy_is_not_a_note_to_carry(cur) -> None:
    """Une copie cachée jamais notée porte 0 et un classement, sans note d'intérêt : ce 0
    n'écrase pas une lecture vide, il n'a jamais été une note (`ranking.interest`)."""
    alice = make_user(cur, ALICE)
    private, catalogue = private_offer(cur, alice), catalogue_offer(cur)
    as_service(cur)
    note(cur, alice, private, 0, score_reason="[doublon] même annonce", rank_version="v1")
    note(cur, alice, catalogue, None, rule_action="keep")

    reconcile(cur)

    assert readings(cur, alice, "score, score_reason") == [(catalogue, None, None)]


def test_eligibility_and_a_sent_alert_follow_when_the_catalogue_reading_lacks_them(cur) -> None:
    alice = make_user(cur, ALICE)
    private, catalogue = private_offer(cur, alice), catalogue_offer(cur)
    as_service(cur)
    note(
        cur,
        alice,
        private,
        70,
        fit_verdict="eligible",
        fit_checked_at="2026-10-12T10:00:00Z",
        alerted_at="2026-10-12T11:00:00Z",
    )
    note(cur, alice, catalogue, 88, base_score=88, rank_version="v1")

    reconcile(cur)

    [(offer, score, verdict, checked, alerted)] = readings(
        cur, alice, "score, fit_verdict, fit_checked_at is not null, alerted_at is not null"
    )
    assert (offer, score, verdict, checked, alerted) == (catalogue, 88, "eligible", True, True)


def test_the_merge_log_keeps_the_reading_that_was_on_the_private_offer(cur) -> None:
    """Le journal des fusions copie l'offre privée ; la note du compte n'est pas dans
    `opportunity` (elle vit dans `opportunity_user`) : sans elle, rien ne se rétablit."""
    alice = make_user(cur, ALICE)
    private = private_offer(cur, alice)
    catalogue_offer(cur)
    as_service(cur)
    note(cur, alice, private, 86, score_reason="posée à la main")

    reconcile(cur)

    as_admin(cur)
    cur.execute(
        "select private_reading ->> 'score', private_reading ->> 'score_reason', "
        "private_reading ? 'user_id' from public.opportunity_merge_log where private_id = %s",
        (private,),
    )
    assert cur.fetchall() == [("86", "posée à la main", False)]


def test_an_offer_without_any_reading_logs_none(cur) -> None:
    alice = make_user(cur, ALICE)
    private = private_offer(cur, alice)
    catalogue_offer(cur)

    reconcile(cur)

    as_admin(cur)
    cur.execute(
        "select private_reading from public.opportunity_merge_log where private_id = %s", (private,)
    )
    assert cur.fetchall() == [(None,)]
