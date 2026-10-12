"""Tests SQL — migration 089 : le copilote pour tous les comptes.

La base de prod a reçu la 072 APRÈS les 080 → 087 : le verrou « propriétaire seulement » y
est posé sur les vraies tables. Chaque test rejoue donc cet ordre (072, puis 089) avant de
regarder ce qu'un second compte peut faire — et ce qu'il ne voit toujours pas.

Deux comptes (le propriétaire, Alice), un troisième pour le registre du quota. Rôles et
claims comme les pose PostgREST (`tests/pgtenancy.py`). Tout se joue dans une transaction
annulée à la fin. Ignoré sans KAIRO_TEST_DB_URL (jamais la prod) — tests/pg/embedded.sh.
"""

from __future__ import annotations

import os
import uuid
from pathlib import Path

import pytest

from tests.pgtenancy import (
    OWNER_ID,
    add_offer,
    as_admin,
    as_anon,
    as_owner,
    as_service,
    as_user,
    make_user,
)

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

MIGRATIONS = Path(__file__).resolve().parents[2] / "supabase" / "migrations"
LOCK = (MIGRATIONS / "072_opening_guards.sql").read_text(encoding="utf-8")
OPEN = (MIGRATIONS / "089_copilot_public.sql").read_text(encoding="utf-8")
CONSENT = "insert into public.attestation_choice (type, choice) values ('marketing', 'leave')"


@pytest.fixture
def db():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    yield conn
    conn.rollback()
    conn.close()


@pytest.fixture
def world(db) -> dict:
    """La prod d'avant la 089 : verrou de la 072 posé sur les tables du copilote ; une offre,
    une candidature par compte."""
    cur = db.cursor()
    as_admin(cur)
    cur.execute("select to_regclass('public.copilot_dossier') is not null")
    if not cur.fetchone()[0]:
        pytest.skip("migration 089 non appliquée à cette base")
    cur.execute(LOCK)
    alice = make_user(cur, "alice@example.org")
    bob = make_user(cur, "bob@example.org")
    opp = add_offer(cur, url="https://job-boards.greenhouse.io/acme/jobs/1")
    apps = {}
    for name, uid in (("ben", OWNER_ID), ("alice", alice), ("bob", bob)):
        apps[name] = str(uuid.uuid4())
        cur.execute(
            "insert into public.application (id, opportunity_id, user_id, status) "
            "values (%s, %s, %s, 'saved')",
            (apps[name], opp, uid),
        )
    return {"alice": alice, "bob": bob, **{f"app_{k}": v for k, v in apps.items()}}


def refused(db, sql: str, params: tuple = (), *, why: str) -> None:
    """La requête est refusée, et pour LA raison attendue (motif dans le message)."""
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        db.cursor().execute(sql, params)


def unlock(cur) -> None:
    as_admin(cur)
    cur.execute(OPEN)


def locked_tables(cur) -> set[str]:
    cur.execute(
        "select tgrelid::regclass::text from pg_trigger "
        "where not tgisinternal and tgname like '%\\_owner\\_only' escape '\\'"
    )
    return {r[0].removeprefix("public.") for r in cur.fetchall()}


# --------------------------------------------------------------------------- #
# 1. Le verrou de la 072 est levé
# --------------------------------------------------------------------------- #
def test_avant_la_089_un_autre_compte_est_refuse_apres_il_entre(db, world):
    cur = db.cursor()
    assert "copilot_run" in locked_tables(cur)
    as_user(cur, world["alice"])
    refused(db, CONSENT, why="pas encore ouvert")

    unlock(cur)
    assert locked_tables(cur) == set()
    cur.execute("select to_regprocedure('public.kairo_copilot_owner_only()') is null")
    assert cur.fetchone()[0] is True
    as_user(cur, world["alice"])
    cur.execute(CONSENT)
    cur.execute("select type, choice from public.attestation_choice")
    assert cur.fetchall() == [("marketing", "leave")]


def test_la_089_se_rejoue_et_ne_touche_pas_au_proprietaire(db, world):
    cur = db.cursor()
    as_owner(cur)
    cur.execute("insert into public.copilot_run (application_id) values (%s)", (world["app_ben"],))
    unlock(cur)
    as_service(cur)
    cur.execute(
        "insert into public.copilot_dossier (user_id, application_id, month) "
        "values (%s, %s, date '2026-10-01')",
        (world["alice"], world["app_alice"]),
    )
    unlock(cur)  # rejouée : ni erreur, ni ligne perdue
    as_admin(cur)
    cur.execute("select count(*) from public.copilot_dossier")
    assert cur.fetchone()[0] == 1
    cur.execute("select count(*) from public.copilot_run where user_id = %s", (OWNER_ID,))
    assert cur.fetchone()[0] == 1


# --------------------------------------------------------------------------- #
# 2. Un second compte fait tout son parcours, sans rien voir du propriétaire
# --------------------------------------------------------------------------- #
def test_un_second_compte_va_du_lot_a_candidate_dans_ses_seules_donnees(db, world):
    cur = db.cursor()
    as_owner(cur)
    cur.execute("insert into public.copilot_batch (label) values ('lot de Ben')")
    cur.execute("insert into public.copilot_run (application_id) values (%s)", (world["app_ben"],))
    unlock(cur)

    as_user(cur, world["alice"])
    cur.execute("insert into public.copilot_batch (label) values ('mon lot') returning id")
    batch = cur.fetchone()[0]
    cur.execute(
        "insert into public.copilot_run (batch_id, application_id) values (%s, %s) returning id",
        (batch, world["app_alice"]),
    )
    run = cur.fetchone()[0]
    # Sa tâche part vers le worker du cloud : jamais vers le Mac du propriétaire.
    cur.execute("select public.copilot_task_enqueue(%s, 'resolve', '{\"step\":0}')", (run,))
    cur.execute("select backend, user_id::text from public.copilot_task")
    assert cur.fetchall() == [("sdk", world["alice"])]
    # Elle ne voit que ses lignes, et n'ouvre rien sur la candidature d'un autre.
    cur.execute("select count(*) from public.copilot_run")
    assert cur.fetchone()[0] == 1
    cur.execute("select count(*) from public.copilot_batch")
    assert cur.fetchone()[0] == 1
    refused(
        db,
        "insert into public.copilot_run (application_id) values (%s)",
        (world["app_ben"],),
        why="Candidature introuvable",
    )
    # Elle envoie, la confirmation est vue : SA candidature passe en « Candidaté ».
    cur.execute("update public.copilot_run set state = 'review' where id = %s", (run,))
    cur.execute("select state from public.copilot_mark_submitted(%s)", (run,))
    assert cur.fetchone()[0] == "submitted"
    cur.execute(
        "select status, current_step from public.application where id = %s",
        (world["app_alice"],),
    )
    assert cur.fetchone() == ("applied", "sent")

    as_owner(cur)
    cur.execute("select count(*) from public.copilot_run")
    assert cur.fetchone()[0] == 1  # le sien, pas celui d'Alice
    cur.execute("select status from public.application where id = %s", (world["app_ben"],))
    assert cur.fetchone()[0] == "saved"


def test_le_worker_du_cloud_ne_prend_que_les_taches_des_autres_comptes(db, world):
    cur = db.cursor()
    unlock(cur)
    runs = {}
    for name, become in (
        ("ben", lambda: as_owner(cur)),
        ("alice", lambda: as_user(cur, world["alice"])),
    ):
        become()
        cur.execute(
            "insert into public.copilot_run (application_id) values (%s) returning id",
            (world[f"app_{name}"],),
        )
        runs[name] = cur.fetchone()[0]
        cur.execute("select public.copilot_task_enqueue(%s, 'resolve', '{}')", (runs[name],))
    as_service(cur)
    cur.execute("select user_id::text from public.copilot_task_claim('sdk', 'railway')")
    assert cur.fetchall() == [(world["alice"],)]
    cur.execute("select user_id::text from public.copilot_task_claim('sdk', 'railway')")
    assert cur.fetchall() == []  # celle du propriétaire attend son Mac, jamais un backend facturé


# --------------------------------------------------------------------------- #
# 3. Registre du quota : écrit par le worker, lu par son compte, jamais effacé par lui
# --------------------------------------------------------------------------- #
def count(cur, user: str | None = None) -> int:
    if user is None:
        cur.execute("select count(*) from public.copilot_dossier")
    else:
        cur.execute("select count(*) from public.copilot_dossier where user_id = %s", (user,))
    return cur.fetchone()[0]


def aided(cur, user: str, application: str, month: str = "2026-10-01") -> None:
    cur.execute(
        "insert into public.copilot_dossier (user_id, application_id, month) values (%s, %s, %s)",
        (user, application, month),
    )


def test_le_registre_compte_une_candidature_une_fois_par_mois(db, world):
    cur = db.cursor()
    unlock(cur)
    as_service(cur)
    aided(cur, world["alice"], world["app_alice"])
    refused(
        db,
        "insert into public.copilot_dossier (user_id, application_id, month) "
        "values (%s, %s, date '2026-10-01')",
        (world["alice"], world["app_alice"]),
        why="copilot_dossier_pkey",
    )
    aided(cur, world["alice"], world["app_alice"], "2026-11-01")  # le mois suivant recompte
    refused(
        db,
        "insert into public.copilot_dossier (user_id, application_id, month) "
        "values (%s, %s, date '2026-10-12')",
        (world["alice"], str(uuid.uuid4())),
        why="copilot_dossier_month_check",
    )
    assert count(cur, world["alice"]) == 2


def test_un_compte_lit_son_registre_et_ne_l_ecrit_pas(db, world):
    cur = db.cursor()
    unlock(cur)
    as_service(cur)
    aided(cur, world["alice"], world["app_alice"])
    aided(cur, world["bob"], world["app_bob"])

    as_user(cur, world["alice"])
    assert count(cur) == 1  # la sienne, pas celle de Bob
    for sql in (
        "insert into public.copilot_dossier (user_id, application_id, month) "
        f"values ('{world['alice']}', '{uuid.uuid4()}', date '2026-10-01')",
        "delete from public.copilot_dossier",
        "update public.copilot_dossier set month = date '2026-01-01'",
    ):
        refused(db, sql, why="permission denied")
    as_anon(cur)
    refused(db, "select count(*) from public.copilot_dossier", why="permission denied")


def test_supprimer_la_candidature_ou_le_remplissage_ne_rend_pas_le_quota(db, world):
    cur = db.cursor()
    unlock(cur)
    as_user(cur, world["alice"])
    cur.execute(
        "insert into public.copilot_run (application_id) values (%s) returning id",
        (world["app_alice"],),
    )
    run = cur.fetchone()[0]
    as_service(cur)
    aided(cur, world["alice"], world["app_alice"])
    as_user(cur, world["alice"])
    cur.execute("delete from public.copilot_run where id = %s", (run,))
    cur.execute("delete from public.application where id = %s", (world["app_alice"],))
    assert count(cur) == 1
    # Le compte supprimé, lui, emporte son registre.
    as_admin(cur)
    cur.execute("delete from auth.users where id = %s", (world["alice"],))
    assert count(cur, world["alice"]) == 0


# --------------------------------------------------------------------------- #
# 4. Cadence et index
# --------------------------------------------------------------------------- #
def test_la_cadence_d_ouverture_est_par_compte_et_bornee(db, world):
    cur = db.cursor()
    unlock(cur)
    cur.execute("select to_regclass('public.rate_limit_rule') is not null")
    if not cur.fetchone()[0]:
        pytest.skip("migration 071 non appliquée à cette base")
    cur.execute("select max_hits from public.rate_limit_rule where scope = 'copilot_batch'")
    limit = cur.fetchone()[0]
    as_user(cur, world["alice"])
    allowed = []
    for _ in range(limit + 1):
        cur.execute("select allowed from public.rate_limit_hit('copilot_batch')")
        allowed.append(cur.fetchone()[0])
    assert allowed == [True] * limit + [False]
    as_user(cur, world["bob"])  # le compteur d'Alice n'est pas celui de Bob
    cur.execute("select allowed from public.rate_limit_hit('copilot_batch')")
    assert cur.fetchone()[0] is True


def test_les_remplissages_vivants_ont_leur_index(db, world):
    cur = db.cursor()
    unlock(cur)
    cur.execute("select indexdef from pg_indexes where indexname = 'copilot_run_live_idx'")
    (definition,) = cur.fetchone()
    assert "updated_at" in definition and "review" in definition
