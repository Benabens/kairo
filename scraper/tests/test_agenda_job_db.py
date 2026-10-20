"""Tests SQL — job `agenda_extract` (migration 161) : le bilan collé dans la page Échéances part
en file pour le worker du compte (Vercel n'appelle jamais de modèle), et n'y reste pas.

    cd scraper && ./tests/pg/embedded.sh up
    KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres \
      uv run pytest tests/test_agenda_job_db.py -q

Sous les rôles et les claims que pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL (jamais la prod).
Les bilans sont fictifs.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

import pytest

from tests.pgtenancy import OWNER_ID, as_admin, as_anon, as_owner, as_service, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

SQL = Path(__file__).resolve().parents[2] / "supabase"
MIGRATION = SQL / "migrations/161_agenda_job.sql"
ROLLBACK = SQL / "rollback/161_agenda_job_down.sql"

BILAN = "Mardi 20/10 : 13h00–13h30 entretien Teams chez Nordlys\nRefus : Fjord Trading"
ENQUEUE = "select public.agenda_job_enqueue(%s)::text"
JOB = "select status, backend, payload, result, last_error from public.llm_job where id = %s"
# Les types admis par la contrainte, quelle que soit sa forme d'écriture.
KINDS = (
    "select array_agg(distinct k order by k) from pg_constraint c, "
    "lateral regexp_matches(pg_get_constraintdef(c.oid), '''([^'']*)''', 'g') lit, "
    "lateral unnest(string_to_array(btrim(lit[1], '{}'), ',')) k "
    "where c.conname = 'llm_job_kind_check' and k ~ '^[a-z_]+$'"
)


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
    cur.execute("select to_regprocedure('public.agenda_job_enqueue(text)') is not null")
    if not cur.fetchone()[0]:
        pytest.skip("migration 161 non appliquée à cette base")
    return cur


@pytest.fixture
def alice(cur) -> str:
    return make_user(cur, "alice@example.com")


def enqueue(cur, text: str = BILAN) -> str:
    cur.execute(ENQUEUE, (text,))
    return cur.fetchone()[0]


def job(cur, job_id: str) -> tuple:
    as_admin(cur)
    cur.execute(JOB, (job_id,))
    return cur.fetchone()


def finish(cur, job_id: str) -> None:
    """Ce que fait le worker (service_role) : il rend la lecture."""
    as_service(cur)
    cur.execute(
        "update public.llm_job set status = 'done', finished_at = now(), result = %s where id = %s",
        (json.dumps({"reading": {"items": []}}), job_id),
    )


def test_le_bilan_du_proprietaire_va_a_son_abonnement_et_les_autres_au_worker_facture(cur, alice):
    as_owner(cur)
    owner_job = enqueue(cur)
    as_user(cur, alice)
    alice_job = enqueue(cur)

    assert job(cur, owner_job)[:2] == ("queued", "claude-cli")
    assert job(cur, alice_job)[:2] == ("queued", "sdk")
    cur.execute("select user_id::text, kind from public.llm_job where id = %s", (owner_job,))
    assert cur.fetchone() == (OWNER_ID, "agenda_extract")


def test_le_job_ne_porte_que_le_bilan(cur, alice):
    as_user(cur, alice)
    job_id = enqueue(cur, f"  {BILAN}  \n")
    assert job(cur, job_id)[2] == {"text": BILAN}


def test_un_bilan_vide_ou_trop_long_est_refuse(cur, alice):
    psycopg = pytest.importorskip("psycopg")
    as_user(cur, alice)
    for bad in ("   ", "x" * 8001):
        cur.execute("savepoint s")
        with pytest.raises(psycopg.errors.InvalidParameterValue):
            enqueue(cur, bad)
        cur.execute("rollback to savepoint s")
    assert enqueue(cur, "x" * 8000)


def test_un_visiteur_sans_session_ne_met_rien_en_file(cur):
    psycopg = pytest.importorskip("psycopg")
    as_anon(cur)
    with pytest.raises(psycopg.Error):
        enqueue(cur)


def test_un_nouveau_bilan_ferme_le_precedent_et_le_vide(cur, alice):
    as_user(cur, alice)
    first = enqueue(cur)
    finish(cur, first)
    as_user(cur, alice)
    second = enqueue(cur, "Refus : Nordlys")
    as_user(cur, alice)
    third = enqueue(cur, "Plus tard : HackerRank 60 min")

    assert job(cur, first)[2:4] == ({}, None)
    status, _, payload, result, error = job(cur, second)
    assert (status, payload, result, error) == ("failed", {}, None, "remplacé par un nouveau bilan")
    assert job(cur, third)[0] == "queued"


def test_fermer_son_job_efface_le_bilan_et_la_lecture_mais_pas_celui_dun_autre(cur, alice):
    bob = make_user(cur, "bob@example.com")
    as_user(cur, alice)
    mine = enqueue(cur)
    finish(cur, mine)
    as_user(cur, bob)
    cur.execute("select public.agenda_job_close(%s)", (mine,))
    assert job(cur, mine)[2] == {"text": BILAN}

    as_user(cur, alice)
    cur.execute("select public.agenda_job_close(%s)", (mine,))
    assert job(cur, mine)[:4] == ("done", "sdk", {}, None)


def test_le_menage_vide_les_bilans_de_plus_de_dix_minutes(cur, alice):
    as_user(cur, alice)
    old = enqueue(cur)
    as_admin(cur)
    cur.execute(
        "update public.llm_job set created_at = now() - interval '11 minutes' where id = %s", (old,)
    )
    as_user(cur, alice)
    fresh = enqueue(cur, "Refus : Nordlys")  # ferme `old` au passage
    as_service(cur)
    cur.execute("select public.agenda_job_purge(10)")
    assert job(cur, old)[2:4] == ({}, None)
    assert job(cur, fresh)[2] == {"text": "Refus : Nordlys"}


def test_la_cadence_est_bornee_en_base(cur, alice):
    psycopg = pytest.importorskip("psycopg")
    as_admin(cur)
    cur.execute("select max_hits from public.rate_limit_rule where scope = 'agenda_job'")
    limit = cur.fetchone()[0]
    as_user(cur, alice)
    for _ in range(limit):
        enqueue(cur)
    with pytest.raises(psycopg.Error, match="trop de bilans"):
        enqueue(cur)


def test_les_types_de_job_deja_admis_le_restent(cur):
    """La 161 ajoute son type à la contrainte SANS réécrire la liste : un type posé par une autre
    migration (ici fictif) survit quand elle est rejouée après, quelle que soit la forme
    d'écriture de la contrainte (`in ('a', 'b')` ou `= any ('{a,b}'::text[])`)."""
    as_admin(cur)
    cur.execute(KINDS)
    others = [k for k in cur.fetchone()[0] if k != "agenda_extract"] + ["mail_read"]
    cur.execute("delete from public.llm_job where kind = 'agenda_extract'")
    for form in ("in", "any"):
        cur.execute("alter table public.llm_job drop constraint llm_job_kind_check")
        if form == "in":
            listed = ", ".join(f"'{k}'" for k in others)
            check = f"kind in ({listed})"
        else:
            check = "kind = any ('{" + ",".join(others) + "}'::text[])"
        cur.execute(f"alter table public.llm_job add constraint llm_job_kind_check check ({check})")
        cur.execute(MIGRATION.read_text())
        cur.execute(KINDS)
        assert sorted(cur.fetchone()[0]) == sorted([*others, "agenda_extract"]), form


def test_retour_arriere(cur, alice):
    as_user(cur, alice)
    enqueue(cur)
    as_admin(cur)
    cur.execute(ROLLBACK.read_text())
    cur.execute("select to_regprocedure('public.agenda_job_enqueue(text)')")
    assert cur.fetchone() == (None,)
    cur.execute("select count(*) from public.llm_job where kind = 'agenda_extract'")
    assert cur.fetchone() == (0,)
    cur.execute(KINDS)
    left = cur.fetchone()[0]
    assert "agenda_extract" not in left
    assert {"score", "capture_extract", "rerank"} <= set(left)
