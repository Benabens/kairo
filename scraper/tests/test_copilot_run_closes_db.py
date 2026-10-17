"""Migration 121 — un remplissage se ferme quand sa candidature est posée envoyée, même à la main
(test réel du 17/10, point 36 : « À reprendre » listait Datadog, Stripe, Palantir… déjà envoyées).

Deux comptes : le propriétaire et Alice, rôles et claims comme les pose PostgREST. Chaque test se
joue dans une transaction annulée. Ignoré sans KAIRO_TEST_DB_URL (jamais la prod) —
tests/pg/embedded.sh."""

from __future__ import annotations

import os
import uuid
from pathlib import Path

import pytest

from tests.pgtenancy import OWNER_ID, add_offer, as_admin, as_owner, as_user, make_user
from tests.test_copilot_db import new_run

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")
MIGRATION = (
    Path(__file__).resolve().parents[2]
    / "supabase"
    / "migrations"
    / "121_copilot_run_closes_with_application.sql"
)
ROLLBACK = MIGRATION.parents[1] / "rollback" / "121_copilot_run_closes_with_application_down.sql"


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
    """Une offre, une candidature « saved » par compte (le propriétaire, Alice)."""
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


def run_in(cur, application_id: str, state: str, **cols) -> str:
    run = new_run(cur, application_id)
    sets = ", ".join(f"{k} = %s" for k in ("state", *cols))
    cur.execute(f"update public.copilot_run set {sets} where id = %s", (state, *cols.values(), run))
    return run


def state_of(cur, run: str) -> tuple:
    cur.execute(
        "select state, blocked_reason, submitted_at is not null from public.copilot_run "
        "where id = %s",
        (run,),
    )
    return cur.fetchone()


def set_status(cur, application_id: str, status: str) -> None:
    cur.execute("update public.application set status = %s where id = %s", (status, application_id))


def test_posee_envoyee_a_la_main_un_remplissage_relu_se_ferme_sans_etre_dit_envoye(db, world):
    # « submitted » = confirmation vue par le copilote (080, 093) : un statut posé à la main ne le
    # prouve pas. Le remplissage se ferme, sans date d'envoi inventée.
    cur = db.cursor()
    as_owner(cur)
    run = run_in(cur, world["app_ben"], "review")
    set_status(cur, world["app_ben"], "applied")
    assert state_of(cur, run) == ("abandoned", None, False)


def test_un_remplissage_pas_alle_au_bout_est_abandonne(db, world):
    cur = db.cursor()
    as_owner(cur)
    run = run_in(cur, world["app_ben"], "blocked", blocked_reason="login_required")
    set_status(cur, world["app_ben"], "interview")
    assert state_of(cur, run) == ("abandoned", None, False)


def test_ignoree_le_remplissage_est_abandonne_meme_relu(db, world):
    cur = db.cursor()
    as_owner(cur)
    run = run_in(cur, world["app_ben"], "unconfirmed")
    set_status(cur, world["app_ben"], "ignored")
    assert state_of(cur, run) == ("abandoned", None, False)


def test_rien_ne_se_rouvre_et_rien_ne_bouge_tant_qu_elle_reste_a_envoyer(db, world):
    cur = db.cursor()
    as_owner(cur)
    run = run_in(cur, world["app_ben"], "interrupted")
    cur.execute(
        "update public.application set notes = 'à relire' where id = %s", (world["app_ben"],)
    )
    assert state_of(cur, run)[0] == "interrupted"
    set_status(cur, world["app_ben"], "applied")
    set_status(cur, world["app_ben"], "saved")
    assert state_of(cur, run)[0] == "abandoned"


def test_l_envoi_par_le_copilote_passe_toujours(db, world):
    cur = db.cursor()
    as_owner(cur)
    run = run_in(cur, world["app_ben"], "review")
    cur.execute("select state from public.copilot_mark_submitted(%s)", (run,))
    assert cur.fetchone()[0] == "submitted"
    cur.execute("select status from public.application where id = %s", (world["app_ben"],))
    assert cur.fetchone()[0] == "applied"


def test_la_candidature_d_alice_ne_ferme_que_son_remplissage(db, world):
    cur = db.cursor()
    as_owner(cur)
    mine = run_in(cur, world["app_ben"], "review")
    as_user(cur, world["alice"])
    hers = run_in(cur, world["app_alice"], "review")
    set_status(cur, world["app_alice"], "applied")
    assert state_of(cur, hers)[0] == "abandoned"
    as_owner(cur)
    assert state_of(cur, mine)[0] == "review"
    # Elle ne touche pas à la candidature du propriétaire (RLS) : rien ne bouge chez lui.
    as_user(cur, world["alice"])
    set_status(cur, world["app_ben"], "applied")
    as_owner(cur)
    assert state_of(cur, mine)[0] == "review"


def test_le_retour_arriere_retire_le_declencheur(db, world):
    cur = db.cursor()
    as_admin(cur)
    cur.execute(ROLLBACK.read_text(encoding="utf-8"))
    as_owner(cur)
    run = run_in(cur, world["app_ben"], "review")
    set_status(cur, world["app_ben"], "applied")
    assert state_of(cur, run)[0] == "review"


def test_le_rattrapage_ferme_ce_qui_etait_reste_vivant(db, world):
    cur = db.cursor()
    as_owner(cur)
    stale = run_in(cur, world["app_ben"], "review")
    # L'état de la prod avant la 121 : statut corrigé à la main, remplissage resté vivant.
    as_admin(cur)
    cur.execute("alter table public.application disable trigger copilot_run_close_with_application")
    set_status(cur, world["app_ben"], "applied")
    cur.execute("alter table public.application enable trigger copilot_run_close_with_application")
    assert state_of(cur, stale)[0] == "review"
    cur.execute(MIGRATION.read_text(encoding="utf-8"))
    assert state_of(cur, stale) == ("abandoned", None, False)
