"""Tests SQL — `public.application_save` (migration 028) : une candidature par offre,
sans jamais supprimer la rivale.

Avant la 028, l'app rattrapait la contrainte unique(opportunity_id) en SUPPRIMANT la
candidature de l'autre session : sa timeline, ses notes et son dossier partaient en
cascade. La fonction prend un verrou par offre, garde la première candidature et
refuse une modification fondée sur une version périmée.

Ignoré sans KAIRO_TEST_DB_URL (jamais la prod) — voir tests/pg/embedded.sh.
"""

from __future__ import annotations

import json
import os
import threading
import uuid

import pytest

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

OWNER = "abensur.benjamin@gmail.com"
OTHER = "alice@example.com"
SAVE = "select id::text, notes, status, updated_at from public.application_save(%s::jsonb, %s)"
PREVIOUS = {"replaced_at": "2026-10-01T10:24:13+00:00", "dossier": {"version": 1, "fields": []}}


@pytest.fixture
def db():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    yield conn
    conn.rollback()
    conn.close()


def new_opportunity(cur) -> str:
    opp = str(uuid.uuid4())
    cur.execute(
        "insert into public.opportunity (id, dedupe_hash, space, kind, title, company, source) "
        "values (%s, %s, 'internship', 'internship', 'Software Engineer', 'Acme', 'test')",
        (opp, f"save-{opp}"),
    )
    return opp


def row(app: str, opp: str, **over: object) -> str:
    """La ligne telle que l'app l'envoie (`persistApplication`, data.ts)."""
    base = {
        "id": app,
        "opportunity_id": opp,
        "status": "saved",
        "applied_at": None,
        "last_contact_at": None,
        "next_action": None,
        "next_action_date": None,
        "notes": None,
        "apply_status": None,
        "dossier": None,
        "dossier_hash": None,
        "approved_at": None,
        "submitted_at": None,
        "apply_error": None,
        "captures": [],
        "current_step": None,
        "next_due_at": None,
    }
    return json.dumps({**base, **over})


def as_role(cur, role: str, email: str | None = None) -> None:
    cur.execute("reset role")
    claims = {"role": role, "sub": str(uuid.uuid4()), **({"email": email} if email else {})}
    cur.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps(claims),))
    cur.execute(f"set local role {role}")


def test_creation_then_edit_with_the_current_version(db):
    cur = db.cursor()
    opp, app = new_opportunity(cur), str(uuid.uuid4())
    cur.execute(SAVE, (row(app, opp, notes="première", applied_at="2026-10-04"), None))
    saved_id, notes, _, version = cur.fetchone()
    assert (saved_id, notes) == (app, "première")
    cur.execute(SAVE, (row(app, opp, notes="seconde", status="applied"), version))
    assert cur.fetchone()[1:3] == ("seconde", "applied")
    cur.execute("select count(*) from public.application where opportunity_id = %s", (opp,))
    assert cur.fetchone()[0] == 1


def test_a_second_id_for_the_same_offer_keeps_the_first_with_its_children(db):
    cur = db.cursor()
    opp, first, rival = new_opportunity(cur), str(uuid.uuid4()), str(uuid.uuid4())
    cur.execute(
        "insert into public.application "
        "(id, opportunity_id, status, notes, dossier, dossier_previous) "
        "values (%s, %s, 'applied', 'notes de la première session', %s, %s)",
        (first, opp, json.dumps({"version": 1, "fields": []}), json.dumps(PREVIOUS)),
    )
    cur.execute(
        "insert into public.activity (application_id, type, content) values (%s, 'note', 'trace')",
        (first,),
    )
    cur.execute(
        "insert into public.application_event (application_id, step, occurred_at, source) "
        "values (%s, 'sent', now(), 'manual')",
        (first,),
    )
    cur.execute(SAVE, (row(rival, opp, notes="écrase ?"), None))
    saved_id, notes, status, _ = cur.fetchone()
    assert (saved_id, notes, status) == (first, "notes de la première session", "applied")
    cur.execute(
        "select (select count(*) from public.application where opportunity_id = %s), "
        "(select count(*) from public.activity where application_id = %s), "
        "(select count(*) from public.application_event where application_id = %s), "
        "(select dossier is not null and dossier_previous is not null "
        "from public.application where id = %s)",
        (opp, first, first, first),
    )
    assert cur.fetchone() == (1, 1, 1, True)


def test_an_edit_based_on_a_stale_version_is_refused(db):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    opp, app = new_opportunity(cur), str(uuid.uuid4())
    cur.execute(SAVE, (row(app, opp, notes="à jour"), None))
    cur.execute("savepoint stale")
    with pytest.raises(psycopg.errors.SerializationFailure):
        cur.execute(SAVE, (row(app, opp, notes="périmée"), "2020-01-01T00:00:00+00:00"))
    cur.execute("rollback to savepoint stale")
    cur.execute("select notes from public.application where id = %s", (app,))
    assert cur.fetchone()[0] == "à jour"


def test_dossier_previous_survives_a_save_and_leaves_with_an_abandoned_dossier(db):
    cur = db.cursor()
    opp, app = new_opportunity(cur), str(uuid.uuid4())
    dossier = json.dumps({"version": 1, "fields": []})
    cur.execute(
        "insert into public.application (id, opportunity_id, status, dossier, dossier_previous) "
        "values (%s, %s, 'saved', %s, %s)",
        (app, opp, dossier, json.dumps(PREVIOUS)),
    )
    # L'app n'envoie pas la clé tant que le dossier existe : la copie reste.
    cur.execute(SAVE, (row(app, opp, dossier=json.loads(dossier), notes="n"), None))
    cur.execute("select dossier_previous is not null from public.application where id = %s", (app,))
    assert cur.fetchone()[0] is True
    # Dossier abandonné : l'app envoie `dossier_previous: null`, la copie part avec lui.
    cur.execute(SAVE, (row(app, opp, dossier_previous=None), None))
    cur.execute(
        "select dossier is null and dossier_previous is null from public.application where id = %s",
        (app,),
    )
    assert cur.fetchone()[0] is True


def test_only_the_owner_can_save(db):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    opp, app = new_opportunity(cur), str(uuid.uuid4())
    as_role(cur, "authenticated", OWNER)
    cur.execute(SAVE, (row(app, opp, notes="propriétaire"), None))
    assert cur.fetchone()[0] == app
    for role, email in (("authenticated", OTHER), ("anon", None)):
        as_role(cur, role, email)
        cur.execute("savepoint intruder")
        with pytest.raises((psycopg.errors.InsufficientPrivilege, psycopg.errors.UniqueViolation)):
            cur.execute(SAVE, (row(str(uuid.uuid4()), opp, notes="intrus"), None))
        cur.execute("rollback to savepoint intruder")
    cur.execute("reset role")
    cur.execute("select notes from public.application where opportunity_id = %s", (opp,))
    assert cur.fetchall() == [("propriétaire",)]


def test_two_sessions_creating_at_once_end_with_one_application():
    """Deux connexions RÉELLES : la seconde attend le verrou de l'offre puis reçoit la première."""
    psycopg = pytest.importorskip("psycopg")
    setup = psycopg.connect(DB_URL, autocommit=True)
    opp = new_opportunity(setup.cursor())
    first, second = str(uuid.uuid4()), str(uuid.uuid4())
    a, b = psycopg.connect(DB_URL), psycopg.connect(DB_URL)
    result: dict[str, str] = {}
    try:
        ca = a.cursor()
        ca.execute(SAVE, (row(first, opp, notes="A"), None))  # A tient le verrou, non commité

        def late() -> None:
            cb = b.cursor()
            cb.execute(SAVE, (row(second, opp, notes="B"), None))
            result["id"], result["notes"] = cb.fetchone()[:2]
            b.commit()

        thread = threading.Thread(target=late)
        thread.start()
        thread.join(timeout=1)
        assert thread.is_alive(), "la seconde session devait attendre le verrou"
        a.commit()
        thread.join(timeout=10)
        assert result == {"id": first, "notes": "A"}
        cur = setup.cursor()
        cur.execute("select count(*) from public.application where opportunity_id = %s", (opp,))
        assert cur.fetchone()[0] == 1
    finally:
        a.close()
        b.close()
        setup.cursor().execute("delete from public.opportunity where id = %s", (opp,))
        setup.close()
