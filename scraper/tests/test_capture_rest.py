"""Bout en bout — une note de Capture en file, à travers un VRAI PostgREST, deux comptes.

Les tests SQL prouvent la migration 115, les faux clients la logique du worker. Ici : la RPC
appelée comme l'app l'appelle (jeton d'un compte), la voie rapide du vrai `llm_worker` avec le
vrai client de `db.get_client`, les filtres tels que PostgREST les lit (réclamation atomique,
« seulement si le job tourne encore »), la RLS vue par un autre compte, l'usage compté, le
ménage. Seul le modèle est une doublure : aucun appel réel.

Mêmes variables et même base de répétition que tests/test_tenancy_rest.py (voir son
en-tête) ; sauté sans elles. Jamais la prod. Les notes sont fictives.
"""

from __future__ import annotations

import os
from unittest import mock

import pytest
from supabase import create_client

from tests.pgtenancy import OWNER_EMAIL
from tests.test_capture_extract import ANSWER, CONTEXT, NOTE, FakeModel
from tests.test_tenancy_rest import ALICE_EMAIL, ALICE_ID, DB_URL, OWNER_ID, REST_URL, jwt

pytestmark = pytest.mark.skipif(
    not (REST_URL and DB_URL), reason="KAIRO_TEST_REST_URL / KAIRO_TEST_REST_DB_URL non définis"
)


@pytest.fixture(scope="module")
def admin():
    """Connexion directe à la base de répétition : pose et retire les données du module."""
    psycopg = pytest.importorskip("psycopg")
    assert "127.0.0.1" in REST_URL or "localhost" in REST_URL, "passerelle locale seulement"
    conn = psycopg.connect(DB_URL, autocommit=True)
    cur = conn.cursor()
    cur.execute("select to_regclass('kairo_test.applied') is not null")
    assert cur.fetchone()[0], "base non créée par tests/pg/rest.sh : refus"

    def clean() -> None:
        cur.execute("delete from public.llm_usage where kind = 'capture_extract'")
        cur.execute("delete from public.llm_job where kind = 'capture_extract'")
        cur.execute("delete from public.rate_limit_counter where scope = 'capture_job'")
        cur.execute("delete from auth.users where id = %s", (ALICE_ID,))

    clean()
    cur.execute("update public.kairo_config set signup_open = true")
    cur.execute("insert into auth.users (id, email) values (%s, %s)", (ALICE_ID, ALICE_EMAIL))
    cur.execute("update public.kairo_config set signup_open = false")
    # Alice est abonnée : sans abonnement, plus aucune lecture par l'IA (paywall du 19/10/2026).
    cur.execute(
        "insert into public.subscription (user_id, plan, status) values (%s, 'pro', 'active')",
        (ALICE_ID,),
    )
    yield cur
    clean()
    conn.close()


def session(user_id: str, email: str):
    """Le client d'un compte connecté, comme celui de l'app : son jeton, rien d'autre."""
    return create_client(REST_URL, jwt({"role": "authenticated", "sub": user_id, "email": email}))


@pytest.fixture(scope="module")
def alice(admin):
    return session(ALICE_ID, ALICE_EMAIL)


@pytest.fixture(scope="module")
def owner(admin):
    return session(OWNER_ID, OWNER_EMAIL)


@pytest.fixture(scope="module")
def worker(admin):
    """Le worker tel qu'il tourne : client service_role de `db.get_client`, propriétaire connu."""
    env = {
        "SUPABASE_URL": REST_URL,
        "SUPABASE_SERVICE_ROLE_KEY": jwt({"role": "service_role"}),
        "ALLOWED_EMAIL": OWNER_EMAIL,
        "KAIRO_USER_EMAIL": "",
        "KAIRO_SPEND_CAP_USD": "50",
        "KAIRO_CAPTURE_PUBLIC": "",
    }
    with mock.patch.dict(os.environ, env):
        import db
        import llm_worker

        yield llm_worker, db.get_client()


def enqueue(account, note: str = NOTE) -> str:
    return account.rpc("capture_job_enqueue", {"p_note": note, "p_context": CONTEXT}).execute().data


def read(account, job_id: str) -> list[dict]:
    """La lecture de l'app (`readCaptureJob`) : RLS, le job du compte seulement."""
    return (
        account.table("llm_job")
        .select("status,payload,result")
        .eq("id", job_id)
        .eq("kind", "capture_extract")
        .execute()
        .data
    )


def run(worker, backend: str, model: FakeModel, email: str) -> list[str]:
    from scoring import routing

    llm_worker, client = worker
    route = routing.Route(email, backend, model, [])
    with mock.patch.object(routing, "resolve_for_user", return_value=route):
        return [
            llm_worker.run_capture_job(client, job, backend, log=lambda _m: None)
            for job in llm_worker.pick_capture_jobs(client, backend)
        ]


def test_a_note_is_read_by_the_billed_worker_and_returned_to_its_account_only(
    admin, alice, owner, worker
):
    from scoring import routing

    job_id = enqueue(alice)

    assert run(worker, routing.CLI, FakeModel(billed=False), OWNER_EMAIL) == []  # pas sa file
    assert run(worker, routing.SDK, FakeModel(billed=True), ALICE_EMAIL) == ["done"]

    (row,) = read(alice, job_id)
    assert row["status"] == "done"
    assert row["result"] == {"extraction": ANSWER, "model": "claude-haiku-5-5"}
    assert row["payload"]["note"] == NOTE  # l'app relit la note avec la réponse
    assert read(owner, job_id) == []  # un autre compte ne voit rien, pas même le propriétaire
    admin.execute(
        "select user_id::text, kind, items, backend from public.llm_usage where job_id = %s",
        (job_id,),
    )
    assert admin.fetchall() == [(ALICE_ID, "capture_extract", 1, "sdk")]

    alice.rpc("capture_job_close", {"p_id": job_id}).execute()
    admin.execute("select status, payload, result from public.llm_job where id = %s", (job_id,))
    assert admin.fetchone() == ("done", {}, None)


def test_the_owner_note_is_read_on_his_subscription_and_nothing_is_billed(admin, owner, worker):
    from scoring import routing

    job_id = enqueue(owner)

    assert run(worker, routing.SDK, FakeModel(billed=True), ALICE_EMAIL) == []  # pas sa file
    assert run(worker, routing.CLI, FakeModel(billed=False), OWNER_EMAIL) == ["done"]

    assert read(owner, job_id)[0]["result"]["extraction"] == ANSWER
    admin.execute("select count(*) from public.llm_usage where job_id = %s", (job_id,))
    assert admin.fetchone()[0] == 0
    owner.rpc("capture_job_close", {"p_id": job_id}).execute()


def test_a_job_closed_during_the_call_receives_nothing(admin, alice, worker):
    from scoring import routing

    job_id = enqueue(alice)

    class ClosedMeanwhile(FakeModel):
        def _call(inner, system, user, max_out, schema):  # noqa: N805
            alice.rpc("capture_job_close", {"p_id": job_id}).execute()
            return super()._call(system, user, max_out, schema)

    assert run(worker, routing.SDK, ClosedMeanwhile(billed=True), ALICE_EMAIL) == ["skipped"]

    admin.execute("select status, payload, result from public.llm_job where id = %s", (job_id,))
    assert admin.fetchone() == ("failed", {}, None)


def test_the_quota_refusal_reaches_the_screen_with_its_date(admin, alice, worker):
    from scoring import plans, routing

    quota = plans.LIMITS[plans.PRO]["capture_extractions_per_month"]
    admin.execute(
        "insert into public.llm_usage (user_id, kind, backend, model, items) "
        "select %s, 'capture_extract', 'sdk', 'claude-haiku-5-5', 1 from generate_series(1, %s)",
        (ALICE_ID, quota),
    )
    job_id = enqueue(alice)
    model = FakeModel(billed=True)

    assert run(worker, routing.SDK, model, ALICE_EMAIL) == ["failed"]

    assert model.seen == []
    (row,) = read(alice, job_id)
    assert (row["status"], row["result"]["reason"]) == ("failed", "quota")
    assert row["result"]["retry_at"][8:10] == "01"
    admin.execute("delete from public.llm_usage where user_id = %s", (ALICE_ID,))


def test_without_a_subscription_the_screen_says_it_is_for_subscribers(admin, alice, worker):
    from scoring import routing

    admin.execute("delete from public.subscription where user_id = %s", (ALICE_ID,))
    job_id = enqueue(alice)
    model = FakeModel(billed=True)

    assert run(worker, routing.SDK, model, ALICE_EMAIL) == ["failed"]

    assert model.seen == []
    (row,) = read(alice, job_id)
    assert (row["status"], row["result"]) == ("failed", {"reason": "subscription"})
    admin.execute(
        "insert into public.subscription (user_id, plan, status) values (%s, 'pro', 'active')",
        (ALICE_ID,),
    )


def test_the_sweep_removes_a_note_left_by_a_closed_screen(admin, alice, worker):
    llm_worker, client = worker
    job_id = enqueue(alice)
    admin.execute(
        "update public.llm_job set created_at = now() - interval '20 minutes' where id = %s",
        (job_id,),
    )

    assert llm_worker.purge_captures(client, log=lambda _m: None) >= 1

    admin.execute("select status, payload from public.llm_job where id = %s", (job_id,))
    assert admin.fetchone() == ("failed", {})
