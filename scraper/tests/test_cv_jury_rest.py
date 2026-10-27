"""Bout en bout — « Mon CV » adapté à une offre : le Jury à travers un VRAI PostgREST, deux comptes.

Les tests SQL prouvent la migration 179, les faux clients la logique du worker. Ici : les RPC
appelées comme l'app les appelle (jeton d'un compte), le vrai `llm_worker` avec le vrai client
de `db.get_client` (service_role), et les droits par colonne tels que PostgREST les applique —
le worker n'a pas le droit de LIRE l'en-tête du PDF : ses écritures ne doivent pas le relire
(revue du 21/10 : `return=representation` aurait échoué sur chaque écriture). Seul le modèle est
une doublure : aucun appel réel.

Mêmes variables et même base de répétition que tests/test_tenancy_rest.py ; sauté sans elles.
Jamais la prod. Le CV et l'offre sont fictifs.
"""

from __future__ import annotations

import os
from unittest import mock

import pytest
from supabase import create_client

from tests.pgtenancy import OWNER_EMAIL
from tests.test_cv_jury import FakeModel
from tests.test_tenancy_rest import ALICE_EMAIL, ALICE_ID, DB_URL, OWNER_ID, REST_URL, jwt

pytestmark = pytest.mark.skipif(
    not (REST_URL and DB_URL), reason="KAIRO_TEST_REST_URL / KAIRO_TEST_REST_DB_URL non définis"
)

# Le CV de base fictif de tests/test_cv_jury.py (mêmes étiquettes L1… que ses réponses).
LINES = [
    ("education", "Education", "Université du Léman · Expected Graduation: 2028", None),
    (
        "bullet",
        "Education",
        "Coursework: Algorithms (5.5/6), Machine Learning (5.75/6), Databases",
        0,
    ),
    ("experience", "Experience", "Atelier Rhône, Data Analyst Intern · 2025", None),
    ("bullet", "Experience", "Automated the weekly report with pandas, from 4 h to 20 minutes", 2),
    ("bullet", "Experience", "Presented results to 12 managers", 2),
    ("project", "Projects", "Carnet — order-book simulator in C++", None),
    ("bullet", "Projects", "Matching engine with price-time priority", 5),
    ("skills", "Skills", "Languages: Python, SQL", None),
    ("activity", "Activities", "Chess club treasurer", None),
]


@pytest.fixture(scope="module")
def admin():
    psycopg = pytest.importorskip("psycopg")
    assert "127.0.0.1" in REST_URL or "localhost" in REST_URL, "passerelle locale seulement"
    conn = psycopg.connect(DB_URL, autocommit=True)
    cur = conn.cursor()
    cur.execute(
        "select to_regclass('public.cv_adaptation') is not null and to_regclass('kairo_test.applied') is not null"
    )
    assert cur.fetchone()[0], "base non créée par tests/pg/rest.sh (ou sans la 179) : refus"

    def clean() -> None:
        cur.execute("delete from public.llm_usage where kind = 'cv_jury'")
        cur.execute("delete from public.llm_job where kind = 'cv_jury'")
        cur.execute("delete from public.rate_limit_counter where scope = 'cv_jury'")
        cur.execute("delete from public.cv_adaptation where user_id = %s", (OWNER_ID,))
        cur.execute("delete from public.cv_line where user_id = %s", (OWNER_ID,))
        cur.execute(
            "delete from public.opportunity where url like 'https://example.org/cv-jury/%%'"
        )
        cur.execute("delete from auth.users where id = %s", (ALICE_ID,))

    clean()
    cur.execute("update public.kairo_config set signup_open = true")
    cur.execute("insert into auth.users (id, email) values (%s, %s)", (ALICE_ID, ALICE_EMAIL))
    cur.execute("update public.kairo_config set signup_open = false")
    cur.execute(
        "insert into public.subscription (user_id, plan, status) values (%s, 'pro', 'active')",
        (ALICE_ID,),
    )
    yield cur
    clean()
    conn.close()


@pytest.fixture(scope="module")
def opportunity(admin) -> str:
    admin.execute(
        "insert into public.opportunity (space, kind, title, company, url, dedupe_hash, source, description) "
        "values ('internship', 'internship', 'Technology Developer Intern', 'Nordlys Bank', "
        "'https://example.org/cv-jury/' || gen_random_uuid(), gen_random_uuid()::text, "
        "'ats:greenhouse:nordlys', 'You will build services in Java and C++ with Kubernetes.') returning id"
    )
    opp = str(admin.fetchone()[0])
    admin.execute("update public.opportunity set owner_only = false where id = %s", (opp,))
    return opp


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


def write_cv(account) -> None:
    """Ce que fait l'app (`saveSplit`) : la RPC `cv_split_save`, sous le jeton du compte."""
    import uuid

    ids = [str(uuid.uuid4()) for _ in LINES]
    lines = [
        {
            "id": ids[i],
            "new": True,
            "position": i,
            "kind": kind,
            "section": section,
            "text": text,
            "parent_id": ids[parent] if parent is not None else "",
        }
        for i, (kind, section, text, parent) in enumerate(LINES)
    ]
    account.rpc("cv_split_save", {"p_lines": lines, "p_retire": [], "p_remove": []}).execute()


def run(worker, backend: str, model: FakeModel, email: str) -> list[str]:
    from scoring import routing

    llm_worker, client = worker
    route = routing.Route(email, backend, model, [])
    with mock.patch.object(routing, "resolve_for_user", return_value=route):
        return [
            llm_worker.run_cv_jury_job(client, job, backend, log=lambda _m: None)
            for job in llm_worker.pick_cv_jobs(client, backend, kind="cv_jury")
        ]


def test_the_jury_is_written_by_the_billed_worker_for_its_account_only(
    admin, alice, owner, worker, opportunity
):
    from scoring import routing

    write_cv(alice)
    adaptation = alice.rpc("cv_jury_request", {"p_opportunity": opportunity}).execute().data
    alice.table("cv_adaptation").update({"header": {"name": "Alice Martin"}}).eq(
        "id", adaptation
    ).execute()

    assert run(worker, routing.CLI, FakeModel(billed=False), OWNER_EMAIL) == []  # pas sa file
    model = FakeModel(billed=True)
    assert run(worker, routing.SDK, model, ALICE_EMAIL) == ["done"]

    (row,) = (
        alice.table("cv_adaptation")
        .select("jury_status,jury_model,objections,decisions,header")
        .eq("id", adaptation)
        .execute()
        .data
    )
    assert (row["jury_status"], row["jury_model"]) == ("done", "claude-haiku-5-5")
    assert [o["line"] is not None for o in row["objections"]] == [True] * len(row["objections"])
    assert row["decisions"] == {} and row["header"] == {"name": "Alice Martin"}
    # Ni l'en-tête ni une note scolaire n'ont atteint le modèle.
    for _, prompt in model.seen:
        assert "Alice Martin" not in prompt and "5.75/6" not in prompt
    assert owner.table("cv_adaptation").select("id").eq("id", adaptation).execute().data == []
    admin.execute(
        "select user_id::text, items, backend from public.llm_usage where kind = 'cv_jury'"
    )
    assert admin.fetchall() == [(ALICE_ID, 1, "sdk")]


def test_the_request_is_read_after_the_jury(admin, alice, worker, opportunity):
    from scoring import routing

    (row,) = (
        alice.table("cv_adaptation").select("id").eq("opportunity_id", opportunity).execute().data
    )
    alice.rpc(
        "cv_jury_request_more", {"p_adaptation": row["id"], "p_text": "Remonte le simulateur"}
    ).execute()
    answer = {
        "corrections": [{"line": "L6", "action": "move", "before": "L3", "reason": "Demandé."}]
    }
    assert run(worker, routing.SDK, FakeModel(billed=True, answer=answer), ALICE_EMAIL) == ["done"]
    (got,) = (
        alice.table("cv_adaptation")
        .select("request_status,request_corrections")
        .eq("id", row["id"])
        .execute()
        .data
    )
    assert got["request_status"] == "done"
    assert [c["correction"]["scope"] for c in got["request_corrections"]] == ["section"]


def test_the_worker_never_reads_nor_writes_the_header(worker, alice, opportunity):
    llm_worker, client = worker
    (row,) = (
        alice.table("cv_adaptation").select("id").eq("opportunity_id", opportunity).execute().data
    )
    with pytest.raises(Exception, match="permission denied|42501"):
        client.table("cv_adaptation").select("header").eq("id", row["id"]).execute()
    with pytest.raises(Exception, match="permission denied|42501"):
        client.table("cv_adaptation").update({"decisions": {}}).eq("id", row["id"]).execute()
