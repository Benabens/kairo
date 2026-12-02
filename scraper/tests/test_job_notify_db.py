"""Tests SQL — réveil des workers par NOTIFY (migration 230) et l'écoute réelle (wakeup.Waker)
sur la base de répétition.

    cd scraper && ./tests/pg/embedded.sh up
    KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres \\
      uv run pytest tests/test_job_notify_db.py -q

NOTIFY ne part qu'au COMMIT : ces tests valident pour de vrai (connexions en autocommit) et
effacent ce qu'ils ont créé. Ignoré sans KAIRO_TEST_DB_URL (jamais la prod).
"""

from __future__ import annotations

import json
import os
import time
import uuid

import pytest

import wakeup
from tests.pgtenancy import as_admin, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")


@pytest.fixture
def conn():
    psycopg = pytest.importorskip("psycopg")
    c = psycopg.connect(DB_URL, autocommit=True)
    cur = c.cursor()
    cur.execute("select to_regprocedure('public.kairo_job_notify()') is not null")
    if not cur.fetchone()[0]:
        c.close()
        pytest.skip("migration 230 non appliquée à cette base")
    yield c
    c.close()


@pytest.fixture
def listener():
    """Une connexion qui écoute `kairo_jobs`, comme un worker."""
    psycopg = pytest.importorskip("psycopg")
    c = psycopg.connect(DB_URL, autocommit=True)
    c.execute(f"LISTEN {wakeup.CHANNEL}")
    yield c
    c.close()


@pytest.fixture
def users(conn):
    """Trois comptes, effacés à la fin (leurs jobs partent avec eux)."""
    cur = conn.cursor()
    ids = [make_user(cur, f"notify-{uuid.uuid4().hex[:8]}@example.com") for _ in range(3)]
    yield ids
    as_admin(cur)
    cur.execute("delete from auth.users where id = any(%s::uuid[])", (ids,))


def drain(listener, wait: float = 0.3) -> list[dict]:
    return [json.loads(n.payload) for n in listener.notifies(timeout=wait)]


def job(cur, user: str, kind: str = "rescore", backend: str = "sdk", **cols) -> str:
    row = {"user_id": user, "kind": kind, "backend": backend, **cols}
    cur.execute(
        f"insert into public.llm_job ({', '.join(row)}) values ({', '.join(['%s'] * len(row))}) "
        "returning id",
        tuple(row.values()),
    )
    return str(cur.fetchone()[0])


def test_a_job_entering_the_queue_is_announced_without_account_or_content(
    conn, listener, users
) -> None:
    cur = conn.cursor()
    drain(listener)
    job(cur, users[0], "capture_extract", "sdk", payload=json.dumps({"note": "secret"}))
    notes = drain(listener)
    assert notes == [{"t": "llm_job", "k": "capture_extract", "b": "sdk", "due": None}]
    text = json.dumps(notes)
    assert users[0] not in text and "secret" not in text


def test_a_job_due_later_carries_its_hour(conn, listener, users) -> None:
    cur = conn.cursor()
    drain(listener)
    job(cur, users[0], run_after="2099-01-01T00:00:00Z")
    (note,) = drain(listener)
    assert note["due"] == 4070908800


def test_only_a_return_to_the_queue_or_a_new_hour_is_announced(conn, listener, users) -> None:
    cur = conn.cursor()
    job_id = job(cur, users[0])
    drain(listener)
    cur.execute("update public.llm_job set status = 'running' where id = %s", (job_id,))
    cur.execute("update public.llm_job set progress = '{\"n\": 1}' where id = %s", (job_id,))
    assert drain(listener) == []  # le worker qui travaille ne se réveille pas lui-même
    cur.execute("update public.llm_job set status = 'waiting' where id = %s", (job_id,))
    assert len(drain(listener)) == 1
    cur.execute(
        "update public.llm_job set run_after = now() + interval '1 hour' where id = %s", (job_id,)
    )
    (later,) = drain(listener)
    assert later["due"] is not None
    cur.execute("update public.llm_job set last_error = 'x' where id = %s", (job_id,))
    cur.execute("update public.llm_job set status = 'done' where id = %s", (job_id,))
    assert drain(listener) == []


def test_a_cancelled_transaction_announces_nothing(conn, listener, users) -> None:
    drain(listener)
    with pytest.raises(RuntimeError), conn.transaction():
        job(conn.cursor(), users[0])
        raise RuntimeError("annulé")
    assert drain(listener) == []


def test_a_burst_in_one_transaction_is_one_notification(conn, listener, users) -> None:
    drain(listener)
    with conn.transaction():
        cur = conn.cursor()
        for user in users:
            job(cur, user, "rescore", "sdk")
    assert len(drain(listener)) == 1


def test_copilot_tasks_and_apply_jobs_are_announced_too(conn, listener, users) -> None:
    cur = conn.cursor()
    cur.execute("select to_regclass('public.copilot_task') is not null")
    if not cur.fetchone()[0]:
        pytest.skip("copilote retiré (234) : test_apply_jobs_are_announced_too le remplace")
    user = users[0]
    cur.execute(
        "insert into public.opportunity (dedupe_hash, title, company, url, source) "
        "values (%s, 'Stage', 'Acme', 'https://example.com/x', 'test') returning id",
        (uuid.uuid4().hex,),
    )
    offer = cur.fetchone()[0]
    try:
        cur.execute(
            "insert into public.application (opportunity_id, user_id, status) "
            "values (%s, %s, 'saved') returning id",
            (offer, user),
        )
        app = cur.fetchone()[0]
        cur.execute("insert into public.copilot_batch (user_id) values (%s) returning id", (user,))
        batch = cur.fetchone()[0]
        cur.execute(
            "insert into public.copilot_run (user_id, batch_id, application_id, state) "
            "values (%s, %s, %s, 'filling') returning id",
            (user, batch, app),
        )
        run = cur.fetchone()[0]
        drain(listener)
        cur.execute(
            "insert into public.copilot_task (user_id, run_id, kind, backend, input) "
            "values (%s, %s, 'resolve', 'sdk', '{}') returning id",
            (user, run),
        )
        task = cur.fetchone()[0]
        cur.execute(
            "insert into public.apply_job (user_id, application_id, kind) values (%s, %s, 'plan')",
            (user, app),
        )
        notes = drain(listener)
        assert {"t": "copilot_task", "k": "resolve", "b": "sdk", "due": None} in notes
        assert {"t": "apply_job", "k": "plan", "b": "", "due": None} in notes
        # Prise puis rendue à la file (worker disparu) : annoncée de nouveau.
        cur.execute("update public.copilot_task set status = 'running' where id = %s", (task,))
        assert drain(listener) == []
        cur.execute("update public.copilot_task set status = 'queued' where id = %s", (task,))
        assert [n["t"] for n in drain(listener)] == ["copilot_task"]
    finally:
        as_admin(cur)
        cur.execute("delete from public.application where opportunity_id = %s", (offer,))
        cur.execute("delete from public.opportunity where id = %s", (offer,))


def test_apply_jobs_are_announced_too(conn, listener, users) -> None:
    cur = conn.cursor()
    user = users[0]
    cur.execute(
        "insert into public.opportunity (dedupe_hash, title, company, url, source) "
        "values (%s, 'Stage', 'Acme', 'https://example.com/x', 'test') returning id",
        (uuid.uuid4().hex,),
    )
    offer = cur.fetchone()[0]
    try:
        cur.execute(
            "insert into public.application (opportunity_id, user_id, status) "
            "values (%s, %s, 'saved') returning id",
            (offer, user),
        )
        app = cur.fetchone()[0]
        drain(listener)
        cur.execute(
            "insert into public.apply_job (user_id, application_id, kind) values (%s, %s, 'plan')",
            (user, app),
        )
        assert {"t": "apply_job", "k": "plan", "b": "", "due": None} in drain(listener)
    finally:
        as_admin(cur)
        cur.execute("delete from public.application where opportunity_id = %s", (offer,))
        cur.execute("delete from public.opportunity where id = %s", (offer,))


def test_nobody_but_the_triggers_calls_the_notify_function(conn) -> None:
    cur = conn.cursor()
    for role in ("anon", "authenticated"):
        cur.execute(
            "select has_function_privilege(%s, 'public.kairo_job_notify()', 'execute')", (role,)
        )
        assert cur.fetchone()[0] is False


# --------------------------------------------------------------------------- #
# L'écoute réelle d'un worker
# --------------------------------------------------------------------------- #
def until(predicate, timeout: float = 5.0) -> bool:
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if predicate():
            return True
        time.sleep(0.02)
    return False


def test_the_waker_is_woken_within_the_second_and_comes_back_after_a_cut(conn, users) -> None:
    logs: list[str] = []
    label = f"test-{uuid.uuid4().hex[:6]}"
    waker = wakeup.Waker(
        DB_URL,
        accept=lambda n: n.table == "llm_job" and n.backend == "sdk",
        label=label,
        log=logs.append,
        backoff_first_s=0.1,
        backoff_max_s=0.2,
        min_gap_s=0.0,
    ).start()
    cur = conn.cursor()
    try:
        assert until(lambda: waker.listening)
        assert waker.wait(2.0) == [wakeup.KICK]  # le regard du démarrage

        # Un job pour un autre backend ne réveille pas ; le sien, dans la seconde.
        job(cur, users[0], "rerank", "none")
        assert waker.wait(0.5) == []
        start = time.monotonic()
        job(cur, users[1], "capture_extract", "sdk")
        notes = waker.wait(5.0)
        latency = time.monotonic() - start
        assert notes == [wakeup.Note("llm_job", "capture_extract", "sdk")]
        assert latency < 1.0, latency

        # Coupure : la base tue la connexion d'écoute (redémarrage du pooler, réseau).
        cur.execute(
            "select pg_terminate_backend(pid) from pg_stat_activity where application_name = %s",
            (f"kairo-{label}",),
        )
        assert until(lambda: waker.connections >= 2 and waker.listening)
        seen = waker.wait(2.0)
        assert wakeup.KICK in seen or seen == []  # la reprise regarde la file
        job(cur, users[2], "capture_extract", "sdk")
        assert waker.wait(5.0) == [wakeup.Note("llm_job", "capture_extract", "sdk")]
        assert any("perdue" in line for line in logs)
        assert any("rétablie" in line for line in logs)
    finally:
        waker.stop()
