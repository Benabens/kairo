"""Tests SQL — Candidater dans le cloud (migrations 050 et 051), sous de vrais claims.

Ce que la base garantit quel que soit le client : le profil candidat, ses réponses
sensibles chiffrées, ses documents, ses captures et ses travaux ne sont vus que par leur
utilisateur ; un travail ne se crée que sur une candidature que l'on voit ; son statut et
son résultat ne se choisissent pas ; un envoi exige un dossier validé et un essai à blanc
réussi sur la même empreinte ; un envoi interrompu n'est jamais rejoué.

Le contrat de tenancy du lancement (`application.user_id`, RLS `user_id = auth.uid()`,
chantier 1, migrations 030+) n'est pas encore dans main : il est SIMULÉ ici, dans la
transaction du test, pour prouver le déclencheur contre lui.

Ignoré sans KAIRO_TEST_DB_URL (jamais la prod) — voir tests/pg/embedded.sh. Tout se joue
dans une transaction annulée à la fin.
"""

from __future__ import annotations

import json
import os
import uuid

import pytest

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

SEALED = "v1.bm9uY2U.Y2hpZmZyZQ"


@pytest.fixture
def db():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    cur = conn.cursor()
    # Contrat de tenancy simulé (chantier 1) : une candidature appartient à son user_id.
    cur.execute("alter table public.application add column if not exists user_id uuid")
    cur.execute("drop policy if exists application_authenticated_all on public.application")
    cur.execute(
        "create policy application_authenticated_all on public.application for all "
        "to authenticated using (user_id = (select auth.uid())) "
        "with check (user_id = (select auth.uid()))"
    )
    yield conn
    conn.rollback()
    conn.close()


def user(cur, email: str) -> str:
    uid = str(uuid.uuid4())
    cur.execute("reset role")
    # Le verrou d'inscription (003) ne laisse passer que Ben : hors sujet ici.
    cur.execute("alter table auth.users disable trigger user")
    cur.execute("insert into auth.users (id, email) values (%s, %s)", (uid, email))
    cur.execute("alter table auth.users enable trigger user")
    return uid


def application(cur, uid: str, *, status: str | None = "ready", hash_: str = "h1") -> str:
    cur.execute("reset role")
    opp, app = str(uuid.uuid4()), str(uuid.uuid4())
    cur.execute(
        "insert into public.opportunity (id, dedupe_hash, space, kind, title, company, source) "
        "values (%s, %s, 'internship', 'internship', 'Software Engineer', 'Acme', 'test')",
        (opp, f"cloud-{opp}"),
    )
    cur.execute(
        "insert into public.application "
        "(id, opportunity_id, status, user_id, apply_status, dossier, dossier_hash) "
        "values (%s, %s, 'saved', %s, %s, %s, %s)",
        (app, opp, uid, status, json.dumps({"version": 1, "fields": []}), hash_),
    )
    return app


def as_user(cur, uid: str | None, role: str = "authenticated") -> None:
    cur.execute("reset role")
    claims = {"role": role, **({"sub": uid} if uid else {})}
    cur.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps(claims),))
    cur.execute(f"set local role {role}")


def as_worker(cur) -> None:
    as_user(cur, None, "service_role")


def enqueue(cur, app: str, kind: str, **forged) -> dict:
    cols = ["application_id", "kind", *forged]
    cur.execute(
        f"insert into public.apply_job ({', '.join(cols)}) "
        f"values ({', '.join(['%s'] * len(cols))}) "
        "returning id, user_id, status, result, dossier_hash, attempts",
        [app, kind, *forged.values()],
    )
    row = cur.fetchone()
    return dict(
        zip(("id", "user_id", "status", "result", "dossier_hash", "attempts"), row, strict=True)
    )


def refused(db, fn) -> str:
    """Message de l'erreur levée par `fn`, la transaction du test restant utilisable."""
    import psycopg

    cur = db.cursor()
    cur.execute("savepoint attempt")
    try:
        fn()
    except psycopg.Error as exc:
        cur.execute("rollback to savepoint attempt")
        return str(exc)
    cur.execute("release savepoint attempt")
    return ""


def finish_dry_run(cur, job_id, *, ok: bool) -> None:
    as_worker(cur)
    cur.execute(
        "update public.apply_job set status = 'done', finished_at = now(), result = %s "
        "where id = %s",
        (json.dumps({"ok": ok}), job_id),
    )


# --------------------------------------------------------------------------- #
# 050 — profil candidat, réponses sensibles, stockage
# --------------------------------------------------------------------------- #
def test_a_candidate_profile_is_seen_by_its_user_only(db):
    cur = db.cursor()
    alice, bob = user(cur, "alice@example.com"), user(cur, "bob@example.com")
    as_user(cur, alice)
    cur.execute(
        "insert into public.apply_profile (user_id, data) values (%s, %s)",
        (alice, json.dumps({"identity": {"first_name": "Alice"}})),
    )
    cur.execute(
        "insert into public.apply_profile_secret (user_id, sealed) values (%s, %s)",
        (alice, SEALED),
    )

    as_user(cur, bob)
    cur.execute("select count(*) from public.apply_profile")
    assert cur.fetchone()[0] == 0
    cur.execute("select count(*) from public.apply_profile_secret")
    assert cur.fetchone()[0] == 0
    cur.execute("update public.apply_profile set data = '{}'::jsonb")
    assert cur.rowcount == 0

    as_user(cur, alice)
    cur.execute("select data -> 'identity' ->> 'first_name' from public.apply_profile")
    assert cur.fetchone()[0] == "Alice"


def test_nobody_writes_a_profile_for_someone_else(db):
    cur = db.cursor()
    alice, bob = user(cur, "alice@example.com"), user(cur, "bob@example.com")
    as_user(cur, bob)
    for table, column, value in (
        ("apply_profile", "data", "{}"),
        ("apply_profile_secret", "sealed", SEALED),
    ):
        err = refused(
            db,
            lambda t=table, c=column, v=value: cur.execute(
                f"insert into public.{t} (user_id, {c}) values (%s, %s)", (alice, v)
            ),
        )
        assert "row-level security" in err


def test_a_visitor_without_session_reads_nothing(db):
    cur = db.cursor()
    alice = user(cur, "alice@example.com")
    application(cur, alice)
    as_user(cur, None, "anon")
    for table in ("apply_profile", "apply_profile_secret", "apply_job"):
        err = refused(db, lambda t=table: cur.execute(f"select count(*) from public.{t}"))
        assert "permission denied" in err


def test_sensitive_answers_are_only_stored_sealed(db):
    cur = db.cursor()
    alice = user(cur, "alice@example.com")
    as_user(cur, alice)
    err = refused(
        db,
        lambda: cur.execute(
            "insert into public.apply_profile_secret (user_id, sealed) values (%s, %s)",
            (alice, json.dumps({"eeo": {"gender": "Female"}})),
        ),
    )
    assert "check constraint" in err


def test_documents_and_captures_stay_in_their_users_folder(db):
    cur = db.cursor()
    alice, bob = user(cur, "alice@example.com"), user(cur, "bob@example.com")
    put = "insert into storage.objects (bucket_id, name) values (%s, %s)"
    as_user(cur, alice)
    cur.execute(put, ("apply-documents", f"{alice}/cv.pdf"))
    assert "row-level security" in refused(
        db, lambda: cur.execute(put, ("apply-documents", f"{bob}/cv.pdf"))
    )
    # Deux documents à leur nom, pas un espace de stockage libre.
    for name in (f"{alice}/autre.pdf", f"{alice}/sous/cv.pdf", f"{alice}/cv.pdf.exe"):
        assert "row-level security" in refused(
            db, lambda n=name: cur.execute(put, ("apply-documents", n))
        )
    # Une capture est une preuve : son utilisateur la lit, il ne l'écrit pas.
    assert "row-level security" in refused(
        db, lambda: cur.execute(put, ("apply-captures", f"{alice}/x/before.png"))
    )
    as_worker(cur)
    cur.execute(put, ("apply-captures", f"{alice}/x/before.png"))
    cur.execute(put, ("apply-captures", f"{bob}/y/before.png"))

    as_user(cur, alice)
    cur.execute("select name from storage.objects order by name")
    assert [r[0] for r in cur.fetchall()] == sorted([f"{alice}/cv.pdf", f"{alice}/x/before.png"])
    cur.execute("delete from storage.objects where bucket_id = 'apply-captures'")
    assert cur.rowcount == 0

    cur.execute("reset role")
    cur.execute("select bool_or(public) from storage.buckets where id like 'apply-%'")
    assert cur.fetchone()[0] is False


# --------------------------------------------------------------------------- #
# 051 — file des travaux
# --------------------------------------------------------------------------- #
def test_a_user_asks_for_a_dry_run_of_her_own_application(db):
    cur = db.cursor()
    alice = user(cur, "alice@example.com")
    app = application(cur, alice, hash_="abc")
    as_user(cur, alice)
    job = enqueue(cur, app, "dry_run")
    assert (str(job["user_id"]), job["status"], job["dossier_hash"]) == (alice, "queued", "abc")


def test_nobody_queues_a_job_on_someone_elses_application(db):
    cur = db.cursor()
    alice, bob = user(cur, "alice@example.com"), user(cur, "bob@example.com")
    app = application(cur, alice)
    as_user(cur, bob)
    assert "Candidature introuvable" in refused(db, lambda: enqueue(cur, app, "dry_run"))
    # Ni en se faisant passer pour elle : le user_id d'un travail est celui de la session.
    assert "Candidature introuvable" in refused(
        db, lambda: enqueue(cur, app, "dry_run", user_id=alice)
    )
    as_user(cur, alice)
    enqueue(cur, app, "dry_run")
    as_user(cur, bob)
    cur.execute("select count(*) from public.apply_job")
    assert cur.fetchone()[0] == 0


def test_status_and_result_cannot_be_forged(db):
    cur = db.cursor()
    alice = user(cur, "alice@example.com")
    app = application(cur, alice)
    as_user(cur, alice)
    job = enqueue(
        cur, app, "dry_run", status="done", result=json.dumps({"ok": True}), dossier_hash="x"
    )
    assert (job["status"], job["result"], job["dossier_hash"]) == ("queued", None, "h1")
    err = refused(
        db,
        lambda: cur.execute(
            "update public.apply_job set status = 'done' where id = %s", (job["id"],)
        ),
    )
    assert "permission denied" in err
    assert "permission denied" in refused(db, lambda: cur.execute("delete from public.apply_job"))


def test_sending_requires_a_validated_dossier_and_a_clean_dry_run(db):
    cur = db.cursor()
    alice = user(cur, "alice@example.com")
    app = application(cur, alice, status="ready", hash_="v1")

    as_user(cur, alice)
    assert "valide le dossier" in refused(db, lambda: enqueue(cur, app, "send"))

    cur.execute("update public.application set apply_status = 'approved' where id = %s", (app,))
    assert "essai à blanc" in refused(db, lambda: enqueue(cur, app, "send"))

    dry = enqueue(cur, app, "dry_run")
    finish_dry_run(cur, dry["id"], ok=False)
    as_user(cur, alice)
    assert "essai à blanc" in refused(db, lambda: enqueue(cur, app, "send"))

    dry = enqueue(cur, app, "dry_run")
    finish_dry_run(cur, dry["id"], ok=True)
    as_user(cur, alice)
    assert enqueue(cur, app, "send")["dossier_hash"] == "v1"


def test_a_dossier_changed_after_its_dry_run_cannot_be_sent(db):
    cur = db.cursor()
    alice = user(cur, "alice@example.com")
    app = application(cur, alice, status="approved", hash_="v1")
    as_user(cur, alice)
    dry = enqueue(cur, app, "dry_run")
    finish_dry_run(cur, dry["id"], ok=True)
    as_user(cur, alice)
    cur.execute("update public.application set dossier_hash = 'v2' where id = %s", (app,))
    assert "essai à blanc" in refused(db, lambda: enqueue(cur, app, "send"))


def test_one_job_at_a_time_per_application(db):
    cur = db.cursor()
    alice = user(cur, "alice@example.com")
    app = application(cur, alice)
    as_user(cur, alice)
    enqueue(cur, app, "dry_run")
    assert "apply_job_one_active" in refused(db, lambda: enqueue(cur, app, "dry_run"))


def test_a_user_cancels_her_own_waiting_job_only(db):
    cur = db.cursor()
    alice, bob = user(cur, "alice@example.com"), user(cur, "bob@example.com")
    app = application(cur, alice)
    as_user(cur, alice)
    job = enqueue(cur, app, "dry_run")
    as_user(cur, bob)
    cur.execute("select public.apply_job_cancel(%s)", (job["id"],))
    assert cur.fetchone()[0] is False
    as_user(cur, alice)
    cur.execute("select public.apply_job_cancel(%s)", (job["id"],))
    assert cur.fetchone()[0] is True
    cur.execute("select status from public.apply_job where id = %s", (job["id"],))
    assert cur.fetchone()[0] == "cancelled"
    # Une fois annulée, la place est libre pour une nouvelle demande.
    enqueue(cur, app, "dry_run")


def test_the_daily_cap_stops_a_flood(db):
    cur = db.cursor()
    alice = user(cur, "alice@example.com")
    app = application(cur, alice)
    as_worker(cur)
    cur.execute("select public.apply_job_daily_cap()")
    cap = cur.fetchone()[0]
    cur.execute(
        "insert into public.apply_job (user_id, application_id, kind, status) "
        "select %s, %s, 'dry_run', 'done' from generate_series(1, %s)",
        (alice, app, cap),
    )
    as_user(cur, alice)
    assert "Trop de demandes" in refused(db, lambda: enqueue(cur, app, "dry_run"))


def test_deleting_an_application_does_not_reset_the_counters(db):
    cur = db.cursor()
    alice = user(cur, "alice@example.com")
    app = application(cur, alice)
    as_user(cur, alice)
    job = enqueue(cur, app, "dry_run")
    cur.execute("delete from public.application where id = %s", (app,))
    cur.execute("select application_id, user_id from public.apply_job where id = %s", (job["id"],))
    assert cur.fetchone() == (None, uuid.UUID(alice))


def test_only_the_worker_claims_jobs(db):
    cur = db.cursor()
    alice = user(cur, "alice@example.com")
    app = application(cur, alice)
    as_user(cur, alice)
    job = enqueue(cur, app, "dry_run")
    for call in ("apply_job_claim('w')", f"apply_job_heartbeat('{job['id']}', 'w')"):
        err = refused(db, lambda c=call: cur.execute(f"select public.{c}"))
        assert "permission denied" in err

    as_worker(cur)
    cur.execute("select id, status, attempts, worker from public.apply_job_claim('w1')")
    assert cur.fetchone() == (job["id"], "running", 1, "w1")
    cur.execute("select count(*) from public.apply_job_claim('w2')")
    assert cur.fetchone()[0] == 0


def test_an_interrupted_send_is_never_replayed(db):
    cur = db.cursor()
    alice = user(cur, "alice@example.com")
    sent, tried = application(cur, alice), application(cur, alice)
    as_worker(cur)
    stale = "now() - interval '1 hour'"
    cur.execute(
        "insert into public.apply_job "
        "(user_id, application_id, kind, status, attempts, worker, started_at, heartbeat_at) "
        f"values (%s, %s, 'send', 'running', 1, 'dead', {stale}, {stale}), "
        f"       (%s, %s, 'dry_run', 'running', 1, 'dead', {stale}, {stale})",
        (alice, sent, alice, tried),
    )
    cur.execute("select kind, status from public.apply_job_claim('w1')")
    assert cur.fetchall() == [("dry_run", "running")]
    cur.execute("select status, message from public.apply_job where kind = 'send'")
    status, message = cur.fetchone()
    assert status == "needs_human"
    assert "interrompu" in message
