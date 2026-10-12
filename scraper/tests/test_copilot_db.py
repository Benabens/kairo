"""Tests SQL du copilote, jalon S1 — migrations 080 (lots et remplissages), 081 (file du
cerveau) et 084 (mesure par champ), sur une base où 001→036 sont appliquées et RIEN de
082, 083, 085, 086 (c'est l'état de la prod pendant S1).

Deux comptes : le propriétaire et Alice. Rôles et claims comme les pose PostgREST
(`tests/pgtenancy.py`). Chaque test se joue dans une transaction annulée à la fin ; chaque
refus attendu est joué dans un point de sauvegarde, avec la raison attendue.

Ignoré sans KAIRO_TEST_DB_URL (jamais la prod) — voir tests/pg/embedded.sh.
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
S1 = ("080_copilot_run.sql", "081_copilot_task.sql", "084_copilot_field_outcome.sql")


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
    """Une offre du catalogue, une candidature par compte (posées comme l'app le ferait)."""
    cur = db.cursor()
    as_admin(cur)
    alice = make_user(cur, "alice@example.org")
    opp = add_offer(cur, url="https://job-boards.greenhouse.io/acme/jobs/1")
    apps = {}
    for name, uid in (("ben", OWNER_ID), ("alice", alice)):
        apps[name] = str(uuid.uuid4())
        cur.execute(
            "insert into public.application (id, opportunity_id, user_id, status) "
            "values (%s, %s, %s, 'saved')",
            (apps[name], opp, uid),
        )
    return {"alice": alice, "app_ben": apps["ben"], "app_alice": apps["alice"]}


def refused(db, sql: str, params: tuple = (), *, why: str) -> None:
    """La requête est refusée, et pour LA raison attendue (motif dans le message)."""
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        db.cursor().execute(sql, params)


def new_run(cur, application_id: str, **cols) -> str:
    row = {"application_id": application_id, **cols}
    names = ", ".join(row)
    marks = ", ".join(["%s"] * len(row))
    cur.execute(
        f"insert into public.copilot_run ({names}) values ({marks}) returning id",
        list(row.values()),
    )
    return str(cur.fetchone()[0])


# --------------------------------------------------------------------------- #
# 080 — lots et remplissages
# --------------------------------------------------------------------------- #
def test_un_remplissage_nait_queued_sous_le_compte_de_l_appelant(db, world):
    cur = db.cursor()
    as_owner(cur)
    cur.execute("insert into public.copilot_batch (label) values ('lot test') returning id")
    batch = cur.fetchone()[0]
    # Le client ment sur le compte et sur l'état : la base pose les deux.
    run = new_run(cur, world["app_ben"], batch_id=batch, state="submitted", user_id=world["alice"])
    cur.execute("select user_id::text, state from public.copilot_run where id = %s", (run,))
    assert cur.fetchone() == (OWNER_ID, "queued")


def test_un_seul_remplissage_vivant_par_candidature(db, world):
    cur = db.cursor()
    as_owner(cur)
    new_run(cur, world["app_ben"])
    refused(
        db,
        "insert into public.copilot_run (application_id) values (%s)",
        (world["app_ben"],),
        why="copilot_run_one_live",
    )


def test_pas_de_remplissage_sur_la_candidature_d_un_autre(db, world):
    cur = db.cursor()
    as_owner(cur)
    refused(
        db,
        "insert into public.copilot_run (application_id) values (%s)",
        (world["app_alice"],),
        why="Candidature introuvable",
    )


def test_envoyee_ne_s_ecrit_pas_a_la_main(db, world):
    cur = db.cursor()
    as_owner(cur)
    run = new_run(cur, world["app_ben"])
    refused(
        db,
        "update public.copilot_run set state = 'submitted' where id = %s",
        (run,),
        why="copilot_mark_submitted",
    )
    refused(
        db,
        "update public.copilot_run set state = 'blocked' where id = %s",
        (run,),
        why="copilot_run_check",
    )
    refused(
        db,
        "select public.copilot_mark_submitted(%s)",
        (run,),
        why="n'en est pas à l'envoi",
    )


def test_un_second_compte_ne_voit_ni_ne_touche_rien(db, world):
    cur = db.cursor()
    as_owner(cur)
    cur.execute("insert into public.copilot_batch (label) values ('lot de Ben')")
    run = new_run(cur, world["app_ben"])
    cur.execute("update public.copilot_run set state = 'review' where id = %s", (run,))
    as_user(cur, world["alice"])
    cur.execute("select count(*) from public.copilot_run")
    assert cur.fetchone()[0] == 0
    cur.execute("select count(*) from public.copilot_batch")
    assert cur.fetchone()[0] == 0
    cur.execute("update public.copilot_run set state = 'abandoned' where id = %s", (run,))
    assert cur.rowcount == 0
    refused(db, "select public.copilot_mark_submitted(%s)", (run,), why="Remplissage introuvable")
    refused(
        db,
        "select public.copilot_task_enqueue(%s, 'resolve', '{}')",
        (run,),
        why="Remplissage introuvable",
    )


def test_envoi_constate_tout_change_ensemble_et_se_rejoue(db, world):
    cur = db.cursor()
    as_owner(cur)
    run = new_run(cur, world["app_ben"])
    cur.execute("update public.copilot_run set state = 'review' where id = %s", (run,))
    for _ in range(2):  # rejouable sans doublon
        cur.execute("select state from public.copilot_mark_submitted(%s)", (run,))
        assert cur.fetchone()[0] == "submitted"
    cur.execute(
        "select status, apply_status, current_step, applied_at is not null, "
        "next_due_at is not null from public.application where id = %s",
        (world["app_ben"],),
    )
    assert cur.fetchone() == ("applied", "submitted", "sent", True, True)
    cur.execute(
        "select count(*) from public.application_event "
        "where application_id = %s and step = 'sent' and source = 'copilot'",
        (world["app_ben"],),
    )
    assert cur.fetchone()[0] == 1
    cur.execute(
        "select count(*) from public.activity where application_id = %s", (world["app_ben"],)
    )
    assert cur.fetchone()[0] == 1
    refused(
        db,
        "update public.copilot_run set state = 'review' where id = %s",
        (run,),
        why="terminé",
    )
    # Terminé : un nouveau remplissage redevient possible (poste rouvert).
    new_run(cur, world["app_ben"])


# --------------------------------------------------------------------------- #
# 081 — file du cerveau
# --------------------------------------------------------------------------- #
def test_le_backend_est_pose_par_la_base(db, world):
    cur = db.cursor()
    as_owner(cur)
    run = new_run(cur, world["app_ben"])
    cur.execute("select public.copilot_task_enqueue(%s, 'resolve', '{\"step\":0}')", (run,))
    cur.execute("select backend, status, user_id::text from public.copilot_task")
    assert cur.fetchall() == [("claude-cli", "queued", OWNER_ID)]
    refused(
        db,
        "select public.copilot_task_enqueue(%s, 'resolve', '{\"step\":0}')",
        (run,),
        why="copilot_task_one_resolve",
    )
    refused(
        db,
        "insert into public.copilot_task (user_id, run_id, kind, backend, input) "
        "values (%s, %s, 'draft', 'sdk', '{}')",
        (OWNER_ID, run),
        why="permission denied",
    )
    refused(
        db,
        "select * from public.copilot_task_claim('claude-cli', 'x')",
        why="permission denied",
    )

    as_user(cur, world["alice"])
    run_alice = new_run(cur, world["app_alice"])
    cur.execute("select public.copilot_task_enqueue(%s, 'resolve', '{\"step\":0}')", (run_alice,))
    cur.execute("select backend from public.copilot_task")
    assert cur.fetchall() == [("sdk",)]  # Alice ne voit que sa tâche, routée vers sdk


def test_chaque_worker_ne_prend_que_les_taches_de_son_backend(db, world):
    cur = db.cursor()
    as_owner(cur)
    cur.execute(
        "select public.copilot_task_enqueue(%s, 'resolve', '{}')",
        (new_run(cur, world["app_ben"]),),
    )
    as_user(cur, world["alice"])
    cur.execute(
        "select public.copilot_task_enqueue(%s, 'resolve', '{}')",
        (new_run(cur, world["app_alice"]),),
    )

    as_service(cur)
    cur.execute("select user_id::text, status from public.copilot_task_claim('claude-cli', 'mac')")
    assert cur.fetchall() == [(OWNER_ID, "running")]
    cur.execute("select count(*) from public.copilot_task_claim('claude-cli', 'mac')")
    assert cur.fetchone()[0] == 0
    cur.execute("select user_id::text from public.copilot_task_claim('sdk', 'cloud')")
    assert cur.fetchall() == [(world["alice"],)]
    refused(
        db,
        "update public.copilot_task set backend = 'claude-cli' where user_id = %s",
        (world["alice"],),
        why="réservé au propriétaire",
    )
    refused(
        db,
        "update public.copilot_task set backend = 'sdk' where user_id = %s",
        (OWNER_ID,),
        why="jamais par un backend facturé",
    )


def test_une_tache_sans_signe_de_vie_est_reprise_puis_abandonnee(db, world):
    cur = db.cursor()
    as_owner(cur)
    cur.execute(
        "select public.copilot_task_enqueue(%s, 'resolve', '{}')",
        (new_run(cur, world["app_ben"]),),
    )
    task = cur.fetchone()[0]
    as_service(cur)
    for attempt in (1, 2, 3):
        cur.execute("select attempts from public.copilot_task_claim('claude-cli', 'mac')")
        assert cur.fetchall() == [(attempt,)]
        # Le worker meurt : plus de signe de vie depuis 3 minutes.
        cur.execute(
            "update public.copilot_task set heartbeat_at = now() - interval '3 minutes' "
            "where id = %s",
            (task,),
        )
    cur.execute("select count(*) from public.copilot_task_claim('claude-cli', 'mac')")
    assert cur.fetchone()[0] == 0
    cur.execute("select status, message from public.copilot_task where id = %s", (task,))
    assert cur.fetchone() == ("failed", "Abandonnée après 3 tentatives.")


# --------------------------------------------------------------------------- #
# 084 — mesure par champ
# --------------------------------------------------------------------------- #
OUTCOME = (
    "insert into public.copilot_field_outcome (run_id, field_key, provider, widget, source, "
    "confidence, required, written, verified, final_same, final_empty, reviewed) "
    "values (%s, %s, 'greenhouse', %s, %s, %s, true, true, true, %s, false, %s)"
)


def test_la_mesure_ne_se_reecrit_pas_et_compte_les_non_relus(db, world):
    cur = db.cursor()
    as_owner(cur)
    run = new_run(cur, world["app_ben"])
    cur.execute("update public.copilot_run set state = 'review' where id = %s", (run,))
    cur.execute("select public.copilot_mark_submitted(%s)", (run,))
    rows = [
        ("first_name", "text", "profile", "high", True, None),  # sûr, inchangé
        ("question_1", "react_select", "llm", "low", False, None),  # incertain, relecture inconnue
        ("school", "react_select", "alias", "medium", True, True),  # incertain, RELU
        ("why_us", "textarea", "llm", "medium", True, False),  # incertain, pas relu
    ]
    for key, widget, source, confidence, same, reviewed in rows:
        cur.execute(OUTCOME, (run, key, widget, source, confidence, same, reviewed))
    refused(
        db,
        "update public.copilot_field_outcome set final_same = true",
        why="permission denied",
    )
    cur.execute(
        "select sum(sent_fields), sum(right_first_time), sum(sent_unreviewed) "
        "from public.copilot_first_try"
    )
    assert cur.fetchone() == (4, 3, 2)

    as_user(cur, world["alice"])
    cur.execute("select count(*) from public.copilot_field_outcome")
    assert cur.fetchone()[0] == 0
    cur.execute("select count(*) from public.copilot_first_try")
    assert cur.fetchone()[0] == 0


def test_la_mesure_ne_porte_aucune_colonne_de_valeur(db):
    cur = db.cursor()
    cur.execute(
        "select column_name, data_type from information_schema.columns "
        "where table_schema = 'public' and table_name = 'copilot_field_outcome'"
    )
    cols = dict(cur.fetchall())
    free_text = {c for c, t in cols.items() if t in ("text", "jsonb", "json")}
    # Du texte seulement pour des NOMS (clé, ATS, pilote, nature, classe, source…),
    # jamais pour une réponse.
    assert free_text == {
        "field_key", "provider", "widget", "qtype", "class", "source", "confidence", "corrected_in",
    }  # fmt: skip


# --------------------------------------------------------------------------- #
# Transversal
# --------------------------------------------------------------------------- #
def test_anon_n_a_acces_a_rien(db, world):
    cur = db.cursor()
    as_anon(cur)
    for relation in (
        "copilot_batch",
        "copilot_run",
        "copilot_task",
        "copilot_field_outcome",
        "copilot_first_try",
    ):
        refused(db, f"select 1 from public.{relation}", why="permission denied")
    for call in (
        "public.copilot_mark_submitted(gen_random_uuid())",
        "public.copilot_task_enqueue(gen_random_uuid(), 'resolve', '{}')",
        "public.copilot_task_claim('sdk', 'x')",
    ):
        refused(db, f"select {call}", why="permission denied")


def test_supprimer_un_compte_efface_tout_en_cascade(db, world):
    cur = db.cursor()
    as_user(cur, world["alice"])
    cur.execute("insert into public.copilot_batch (label) values ('lot')")
    run = new_run(cur, world["app_alice"])
    cur.execute("select public.copilot_task_enqueue(%s, 'resolve', '{}')", (run,))
    cur.execute(
        "insert into public.copilot_field_outcome (run_id, field_key, source, written) "
        "values (%s, 'first_name', 'profile', true)",
        (run,),
    )
    as_admin(cur)
    cur.execute("delete from auth.users where id = %s", (world["alice"],))
    for table in ("copilot_batch", "copilot_run", "copilot_task", "copilot_field_outcome"):
        cur.execute(f"select count(*) from public.{table} where user_id = %s", (world["alice"],))
        assert cur.fetchone()[0] == 0, table


def test_les_migrations_se_rejouent_sans_erreur(db):
    cur = db.cursor()
    as_admin(cur)
    for name in S1:
        cur.execute((MIGRATIONS / name).read_text(encoding="utf-8"))
