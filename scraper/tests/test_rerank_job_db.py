"""Tests SQL — job `rerank` (migration 100) : le recalcul du classement s'enfile comme un
job, pour tous les comptes, sans backend d'IA.

    cd scraper && ./tests/pg/embedded.sh up
    KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres \
      uv run pytest tests/test_rerank_job_db.py -q

Sous les rôles et les claims que pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL (jamais la prod).
"""

from __future__ import annotations

import os
from pathlib import Path

import pytest

from tests.pgtenancy import OWNER_ID, as_admin, as_owner, as_service, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

SQL = Path(__file__).resolve().parents[2] / "supabase"
MIGRATION = SQL / "migrations/100_rerank_job.sql"
ROLLBACK = SQL / "rollback/100_rerank_job_down.sql"
ENQUEUE = "select id::text, user_id::text, backend, status from public.llm_job_enqueue(%s)"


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
    cur = db.cursor()
    as_admin(cur)
    cur.execute(
        "select exists (select 1 from pg_constraint where conname = 'llm_job_no_llm_check')"
    )
    if not cur.fetchone()[0]:
        pytest.skip("migration 100 non appliquée à cette base")
    return cur


def refused(cur, sql: str, params: tuple = ()) -> str:
    """Exécute une écriture qui doit être refusée ; rend le message de la base."""
    import psycopg

    cur.execute("savepoint attempt")
    try:
        cur.execute(sql, params)
    except psycopg.Error as exc:
        cur.execute("rollback to savepoint attempt")
        return str(exc.diag.message_primary or exc)
    cur.execute("rollback to savepoint attempt")
    raise AssertionError(f"écriture acceptée : {sql}")


def test_any_account_asks_for_its_own_rerank_and_it_never_carries_an_ai_backend(cur):
    alice = make_user(cur, "alice@example.com")
    as_user(cur, alice)
    cur.execute(ENQUEUE, ("rerank",))
    job_id, user_id, backend, status = cur.fetchone()
    assert (user_id, backend, status) == (alice, "none", "queued")

    as_owner(cur)
    cur.execute(ENQUEUE, ("rerank",))
    _, user_id, backend, _ = cur.fetchone()
    assert (user_id, backend) == (OWNER_ID, "none")  # jamais l'abonnement : aucune IA

    as_user(cur, alice)
    cur.execute("select kind, backend from public.llm_job")  # RLS : ses lignes seulement
    assert cur.fetchall() == [("rerank", "none")]
    assert job_id


def test_ten_profile_changes_in_a_row_make_one_rerank(cur):
    alice = make_user(cur, "alice@example.com")
    as_user(cur, alice)
    ids = set()
    for _ in range(10):
        cur.execute(ENQUEUE, ("rerank",))
        ids.add(cur.fetchone()[0])
    assert len(ids) == 1

    # Terminé, le suivant est un nouveau job ; un `rescore` ouvert ne le remplace pas.
    as_service(cur)
    cur.execute("update public.llm_job set status = 'done' where id = %s", (ids.pop(),))
    as_user(cur, alice)
    cur.execute(ENQUEUE, ("rescore",))
    rescore = cur.fetchone()
    cur.execute(ENQUEUE, ("rerank",))
    rerank = cur.fetchone()
    assert (rescore[2], rerank[2]) == ("sdk", "none")
    assert rescore[0] != rerank[0]


def test_asking_a_running_rerank_to_run_again_is_bounded_like_a_new_one(cur):
    """Sans cela, un compte qui rappelle la RPC pendant chaque passe ferait tourner le worker
    sans fin pour un seul recalcul compté."""
    alice = make_user(cur, "alice@example.com")
    as_admin(cur)
    cur.execute("update public.rate_limit_rule set max_hits = 2 where scope = 'rerank'")
    again = "select id::text, payload from public.llm_job_enqueue('rerank')"

    def worker(sql: str, job_id: str) -> None:
        as_service(cur)
        cur.execute(sql, (job_id,))
        as_user(cur, alice)

    as_user(cur, alice)
    cur.execute(ENQUEUE, ("rerank",))  # 1er compté
    job_id = cur.fetchone()[0]
    worker("update public.llm_job set status = 'running' where id = %s", job_id)
    cur.execute(again)  # 2e compté : marqué
    assert cur.fetchone()[1].get("again") is True
    cur.execute(again)  # déjà marqué : rendu tel quel, pas compté
    assert cur.fetchone()[1].get("again") is True
    # Le worker le relance (drapeau retiré), elle rappelle : plafond atteint, plus de relance.
    worker("update public.llm_job set payload = payload - 'again' where id = %s", job_id)
    cur.execute(again)
    same_id, payload = cur.fetchone()
    assert (same_id, "again" in payload) == (job_id, False)
    worker("update public.llm_job set status = 'done' where id = %s", job_id)
    assert "trop de recalculs" in refused(cur, ENQUEUE, ("rerank",))


def test_a_change_made_while_the_rerank_runs_asks_it_to_run_again(cur):
    """Le job tourne déjà quand le profil change encore : pas de second job (un seul ouvert),
    mais le job en cours est marqué « à refaire » — le worker le relance en finissant, au lieu
    de dire « à jour » sur un classement calculé avec le profil d'avant."""
    alice = make_user(cur, "alice@example.com")
    as_user(cur, alice)
    cur.execute(ENQUEUE, ("rerank",))
    job_id = cur.fetchone()[0]
    cur.execute("select payload from public.llm_job_enqueue('rerank')")
    assert "again" not in cur.fetchone()[0]  # pas encore lancé : il lira le dernier profil

    as_service(cur)
    cur.execute("update public.llm_job set status = 'running' where id = %s", (job_id,))
    as_user(cur, alice)
    cur.execute("select id::text, payload from public.llm_job_enqueue('rerank')")
    same_id, payload = cur.fetchone()
    assert (same_id, payload.get("again")) == (job_id, True)
    # Une notation en cours n'est pas concernée : elle lit son budget, pas ce drapeau.
    cur.execute(ENQUEUE, ("rescore",))
    as_service(cur)
    cur.execute("update public.llm_job set status = 'running' where kind = 'rescore'")
    as_user(cur, alice)
    cur.execute("select payload from public.llm_job_enqueue('rescore')")
    assert "again" not in cur.fetchone()[0]


def test_cadence_is_bounded_in_the_database_whatever_the_client_does(cur):
    alice = make_user(cur, "alice@example.com")
    bob = make_user(cur, "bob@example.com")
    as_admin(cur)
    cur.execute("update public.rate_limit_rule set max_hits = 2 where scope = 'rerank'")

    def finish(job_id: str) -> None:
        as_service(cur)
        cur.execute("update public.llm_job set status = 'done' where id = %s", (job_id,))
        as_user(cur, alice)

    as_user(cur, alice)
    for _ in range(2):
        cur.execute(ENQUEUE, ("rerank",))
        job_id = cur.fetchone()[0]
        cur.execute(ENQUEUE, ("rerank",))  # déjà ouvert : rendu tel quel, pas compté
        assert cur.fetchone()[0] == job_id
        finish(job_id)
    assert "trop de recalculs" in refused(cur, ENQUEUE, ("rerank",))
    cur.execute(ENQUEUE, ("rescore",))  # la notation a son propre quota, pas celui-ci
    as_user(cur, bob)
    cur.execute(ENQUEUE, ("rerank",))  # le plafond d'un compte n'est pas celui d'un autre
    assert cur.fetchone()[2] == "none"


def test_only_the_worker_asks_for_the_catalogue_facts_pass(cur):
    alice = make_user(cur, "alice@example.com")
    as_user(cur, alice)
    cur.execute(
        "select payload from public.llm_job_enqueue('rerank', %s::jsonb)",
        ('{"reason": "profile_changed", "facts": true, "top": 9999}',),
    )
    assert cur.fetchone()[0] == {"reason": "profile_changed"}


def test_another_account_still_cannot_ask_for_catalogue_passes(cur):
    alice = make_user(cur, "alice@example.com")
    as_user(cur, alice)
    for kind in ("score", "deadlines", "requirements", "apply_plan"):
        assert "réservé au propriétaire" in refused(cur, ENQUEUE, (kind,))
    assert "type de job inconnu" in refused(cur, ENQUEUE, ("invent",))


def test_a_job_without_ai_and_an_ai_job_never_swap_backends(cur):
    alice = make_user(cur, "alice@example.com")
    as_service(cur)
    insert = "insert into public.llm_job (user_id, kind, backend) values (%s, %s, %s)"
    # Le worker ne vérifie ni quota ni plafond pour `none` : un job d'IA ne doit pas s'y glisser.
    assert "llm_job_no_llm_check" in refused(cur, insert, (alice, "rescore", "none"))
    assert "llm_job_no_llm_check" in refused(cur, insert, (alice, "requirements", "none"))
    assert "llm_job_no_llm_check" in refused(cur, insert, (alice, "rerank", "sdk"))
    assert "llm_job_backend_check" in refused(cur, insert, (alice, "rerank", "gratuit"))
    # Ce que le worker enfile lui-même pour un compte public : les exigences, sur l'API.
    cur.execute(insert, (alice, "requirements", "sdk"))
    cur.execute(insert, (alice, "rerank", "none"))


def test_rollback_then_replay(cur):
    alice = make_user(cur, "alice@example.com")
    as_user(cur, alice)
    cur.execute(ENQUEUE, ("rerank",))
    cur.execute(ENQUEUE, ("rescore",))

    as_admin(cur)
    cur.execute(ROLLBACK.read_text(encoding="utf-8"))
    cur.execute("select kind from public.llm_job where user_id = %s", (alice,))
    assert cur.fetchall() == [("rescore",)]  # la demande de recalcul part, la notation reste
    for become in (lambda: as_user(cur, alice), lambda: as_owner(cur)):
        become()
        assert "type de job inconnu" in refused(cur, ENQUEUE, ("rerank",))

    as_admin(cur)
    cur.execute(MIGRATION.read_text(encoding="utf-8"))
    cur.execute(MIGRATION.read_text(encoding="utf-8"))  # ré-exécutable
    as_user(cur, alice)
    cur.execute(ENQUEUE, ("rerank",))
    assert cur.fetchone()[2] == "none"
