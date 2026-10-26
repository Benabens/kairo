"""Bout en bout — « Mon CV » : une fiche proposée à travers un VRAI PostgREST, deux comptes.

Les tests SQL prouvent la migration 165, les faux clients la logique du worker. Ici : la RPC
appelée comme l'app l'appelle (jeton d'un compte), le vrai `llm_worker` avec le vrai client de
`db.get_client` (service_role), les droits par colonne tels que PostgREST les applique (le
worker n'écrit que la proposition), la demande gardée quand la ligne est redemandée pendant
l'appel (comparaison d'horodatage par PostgREST), la RLS vue par un autre compte, l'usage compté.
Seul le modèle est une doublure : aucun appel réel.

Mêmes variables et même base de répétition que tests/test_tenancy_rest.py ; sauté sans elles.
Jamais la prod. Le CV est fictif.
"""

from __future__ import annotations

import os
from unittest import mock

import pytest
from supabase import create_client

from tests.pgtenancy import OWNER_EMAIL
from tests.test_cv_sheet import ANSWER, FakeModel
from tests.test_tenancy_rest import ALICE_EMAIL, ALICE_ID, DB_URL, OWNER_ID, REST_URL, jwt

pytestmark = pytest.mark.skipif(
    not (REST_URL and DB_URL), reason="KAIRO_TEST_REST_URL / KAIRO_TEST_REST_DB_URL non définis"
)

LINES = [
    ("experience", "Atelier Rhône — Analyste de données (stage) · 2025", None),
    ("bullet", "Automatisé le rapport hebdomadaire avec pandas, de 4 h à 20 minutes", 0),
]


@pytest.fixture(scope="module")
def admin():
    psycopg = pytest.importorskip("psycopg")
    assert "127.0.0.1" in REST_URL or "localhost" in REST_URL, "passerelle locale seulement"
    conn = psycopg.connect(DB_URL, autocommit=True)
    cur = conn.cursor()
    cur.execute(
        "select to_regclass('public.cv_line') is not null and to_regclass('kairo_test.applied') is not null"
    )
    assert cur.fetchone()[0], "base non créée par tests/pg/rest.sh (ou sans la 165) : refus"

    def clean() -> None:
        cur.execute("delete from public.llm_usage where kind = 'cv_sheet'")
        cur.execute("delete from public.llm_job where kind = 'cv_sheet'")
        cur.execute("delete from public.rate_limit_counter where scope = 'cv_sheet'")
        cur.execute("delete from public.cv_line where user_id = %s", (OWNER_ID,))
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
    return create_client(REST_URL, jwt({"role": "authenticated", "sub": user_id, "email": email}))


@pytest.fixture(scope="module")
def alice(admin):
    return session(ALICE_ID, ALICE_EMAIL)


@pytest.fixture(scope="module")
def owner(admin):
    return session(OWNER_ID, OWNER_EMAIL)


@pytest.fixture(scope="module")
def worker(admin):
    env = {
        "SUPABASE_URL": REST_URL,
        "SUPABASE_SERVICE_ROLE_KEY": jwt({"role": "service_role"}),
        "ALLOWED_EMAIL": OWNER_EMAIL,
        "KAIRO_USER_EMAIL": "",
        "KAIRO_SPEND_CAP_USD": "50",
        "KAIRO_CV_PUBLIC": "",
    }
    with mock.patch.dict(os.environ, env):
        import db
        import llm_worker

        yield llm_worker, db.get_client()


def write_cv(account) -> list[str]:
    """Ce que fait l'app (`saveSplit`) : la RPC `cv_split_save`, sous le jeton du compte."""
    import uuid

    ids = [str(uuid.uuid4()) for _ in LINES]
    lines = [
        {
            "id": ids[i],
            "new": True,
            "position": i,
            "kind": kind,
            "section": "Expérience",
            "text": text,
            "parent_id": ids[parent] if parent is not None else "",
        }
        for i, (kind, text, parent) in enumerate(LINES)
    ]
    account.rpc("cv_split_save", {"p_lines": lines, "p_retire": [], "p_remove": []}).execute()
    account.table("cv_line").update({"sheet": {"notes": "Les données arrivaient en CSV."}}).eq(
        "id", ids[1]
    ).execute()
    return ids


def run(worker, backend: str, model: FakeModel, email: str, **kw) -> list[str]:
    from scoring import routing

    llm_worker, client = worker
    route = routing.Route(email, backend, model, [])
    with mock.patch.object(routing, "resolve_for_user", return_value=route):
        return [
            llm_worker.run_cv_sheet_job(client, job, backend, log=lambda _m: None, **kw)
            for job in llm_worker.pick_cv_jobs(client, backend)
        ]


def test_a_sheet_is_proposed_by_the_billed_worker_for_its_account_only(admin, alice, owner, worker):
    from scoring import routing

    ids = write_cv(alice)
    job_id = alice.rpc("cv_sheet_request", {"p_line_ids": [ids[1]]}).execute().data

    assert run(worker, routing.CLI, FakeModel(billed=False), OWNER_EMAIL) == []  # pas sa file
    assert run(worker, routing.SDK, FakeModel(billed=True), ALICE_EMAIL) == ["done"]

    (row,) = (
        alice.table("cv_line")
        .select("proposal,requested_at,proposal_model,sheet")
        .eq("id", ids[1])
        .execute()
        .data
    )
    assert row["proposal"]["story"]["situation"]["sources"] == [
        {"ref": ids[1], "quote": "rapport hebdomadaire"}
    ]
    assert "result" not in row["proposal"]["story"]  # « 15 minutes » : aucune source ne le donne
    assert row["requested_at"] is None and row["proposal_model"] == "claude-haiku-5-5"
    assert row["sheet"] == {
        "notes": "Les données arrivaient en CSV."
    }  # la fiche de la personne, intacte
    assert owner.table("cv_line").select("id").eq("id", ids[1]).execute().data == []
    admin.execute(
        "select user_id::text, items, backend from public.llm_usage where job_id = %s", (job_id,)
    )
    assert admin.fetchall() == [(ALICE_ID, 1, "sdk")]
    admin.execute("select status from public.llm_job where id = %s", (job_id,))
    assert admin.fetchone() == ("done",)


def test_the_worker_never_writes_the_persons_text(worker, alice):
    llm_worker, client = worker
    (line,) = alice.table("cv_line").select("id").eq("kind", "experience").execute().data
    with pytest.raises(Exception, match="permission denied|42501"):
        client.table("cv_line").update({"text": "réécrit"}).eq("id", line["id"]).execute()


def test_a_line_asked_again_during_the_call_stays_asked(admin, alice, worker):
    from scoring import routing

    (line,) = alice.table("cv_line").select("id").eq("kind", "experience").execute().data
    alice.rpc("cv_sheet_request", {"p_line_ids": [line["id"]]}).execute()
    model = FakeModel(ANSWER, billed=True)
    real = model._call

    def again(system, user, max_out, schema):
        admin.execute(
            "update public.cv_line set requested_at = now() + interval '1 second' where id = %s",
            (line["id"],),
        )
        return real(system, user, max_out, schema)

    model._call = again
    run(worker, routing.SDK, model, ALICE_EMAIL, max_lines=1)
    admin.execute(
        "select proposal is not null, requested_at is not null from public.cv_line where id = %s",
        (line["id"],),
    )
    assert admin.fetchone() == (True, True)
