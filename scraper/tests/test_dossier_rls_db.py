"""Tests SQL — le dossier d'une candidature n'est lu et écrit que par son propriétaire.

Depuis la décision de Ben du 01/10/2026, un dossier porte ses réponses aux questions
sensibles fermées (visa, autorisation de travail, sponsoring, EEO), et la migration 027
ajoute `dossier_previous` (copie du dossier d'avant une re-préparation, mêmes réponses).
Les deux colonnes héritent de la politique de la table `application` (014 puis 026) : ce
test le PROUVE, sous le rôle `authenticated` avec les claims d'un JWT, et sous `anon`.

Ignoré sans KAIRO_TEST_DB_URL (jamais la prod) — voir tests/pg/embedded.sh. Tout se joue
dans une transaction annulée à la fin.
"""

from __future__ import annotations

import json
import os
import uuid

import pytest

from tests.pgtenancy import OWNER_ID

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

OWNER = "abensur.benjamin@gmail.com"
OTHER = "alice@example.com"
ANSWER = "réponse-sensible-de-test"
SENSITIVE = {"key": "q_visa", "kind": "sensitive", "value": ANSWER, "edited": True}
DOSSIER = {"version": 1, "fields": [SENSITIVE]}
PREVIOUS = {"replaced_at": "2026-10-01T10:24:13+00:00", "dossier": DOSSIER}
READ = "select dossier::text, dossier_previous::text from public.application"


@pytest.fixture
def db():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    yield conn
    conn.rollback()
    conn.close()


@pytest.fixture
def application(db) -> str:
    """Une candidature avec un dossier et sa copie, écrits comme le planificateur local."""
    cur = db.cursor()
    opp, app = str(uuid.uuid4()), str(uuid.uuid4())
    cur.execute(
        "insert into public.opportunity (id, dedupe_hash, space, kind, title, company, source) "
        "values (%s, %s, 'internship', 'internship', 'Software Engineer', 'Acme', 'test')",
        (opp, f"rls-{opp}"),
    )
    cur.execute(
        "insert into public.application "
        "(id, user_id, opportunity_id, status, dossier, dossier_previous) "
        "values (%s, %s, %s, 'saved', %s, %s)",
        (app, OWNER_ID, opp, json.dumps(DOSSIER), json.dumps(PREVIOUS)),
    )
    return app


def as_role(cur, role: str, email: str | None = None) -> None:
    cur.execute("reset role")
    # Depuis la 030, le propriétaire est reconnu par l'identifiant de son compte.
    sub = OWNER_ID if email == OWNER else str(uuid.uuid4())
    claims = {"role": role, "sub": sub, **({"email": email} if email else {})}
    cur.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps(claims),))
    cur.execute(f"set local role {role}")


def test_the_owner_reads_and_corrects_his_answers(db, application):
    cur = db.cursor()
    as_role(cur, "authenticated", OWNER)
    cur.execute(READ)
    rows = cur.fetchall()
    assert len(rows) == 1 and ANSWER in rows[0][0] and ANSWER in rows[0][1]
    cur.execute(
        "update public.application set dossier = %s where id = %s",
        (json.dumps({"version": 1, "fields": []}), application),
    )
    assert cur.rowcount == 1


def test_another_signed_in_account_sees_and_changes_nothing(db, application):
    cur = db.cursor()
    as_role(cur, "authenticated", OTHER)
    cur.execute(READ)
    assert cur.fetchall() == []
    cur.execute("update public.application set dossier = null where id = %s", (application,))
    assert cur.rowcount == 0
    cur.execute("delete from public.application where id = %s", (application,))
    assert cur.rowcount == 0


def test_a_visitor_without_a_session_sees_nothing(db, application):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_role(cur, "anon")
    cur.execute("savepoint anon")
    try:
        cur.execute(READ)
        assert cur.fetchall() == []
    except psycopg.errors.InsufficientPrivilege:
        cur.execute("rollback to savepoint anon")  # aucun droit sur la table : encore mieux


def test_no_view_or_function_exposes_the_dossier(db):
    """Aucune vue ni fonction SQL ne relit `dossier` / `dossier_previous` : la fiche de Ben
    (lecture directe de `application` sous RLS) est le seul chemin vers ces colonnes."""
    cur = db.cursor()
    cur.execute(
        "select schemaname || '.' || viewname from pg_views "
        "where schemaname not in ('pg_catalog', 'information_schema') "
        "and definition ~* '\\mdossier(_previous)?\\M'"
    )
    assert cur.fetchall() == []
    cur.execute(
        "select n.nspname || '.' || p.proname from pg_proc p "
        "join pg_namespace n on n.oid = p.pronamespace "
        "where n.nspname not in ('pg_catalog', 'information_schema') and p.prokind = 'f' "
        "and p.prosrc ~* '\\mdossier(_previous)?\\M' "
        # Seule exception : l'enregistrement d'une candidature (028), SECURITY INVOKER —
        # il passe par la même politique RLS que la lecture directe.
        "and not (n.nspname = 'public' and p.proname = 'application_save' and not p.prosecdef) "
        # Le garde-fou de la file Candidater (051) ne cite le mot que dans ses messages de
        # refus ; SECURITY INVOKER lui aussi, il ne lit que apply_status et dossier_hash.
        "and not (n.nspname = 'public' and p.proname = 'apply_job_guard' and not p.prosecdef) "
        # La lecture groupée du shell (190) relit les candidatures comme le shell les lisait (sans
        # `dossier_previous`) : SECURITY INVOKER, même politique RLS que la lecture directe.
        "and not (n.nspname = 'public' and p.proname = 'shell_bundle' and not p.prosecdef) "
        # Le badge « vidéo requise » de l'Inbox (203) ne lit que `required` / `expects` des champs
        # du dossier, des candidatures du compte : SECURITY INVOKER, même politique RLS.
        "and not (n.nspname = 'public' and p.proname = 'inbox_standing' and not p.prosecdef) "
        # La 212 conserve l'ancienne implémentation sous ce nom ; SECURITY INVOKER aussi.
        "and not (n.nspname = 'public' and p.proname = 'inbox_standing_209' and not p.prosecdef)"
    )
    assert cur.fetchall() == []
