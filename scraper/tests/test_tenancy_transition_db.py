"""Tests SQL — la TRANSITION vers plusieurs comptes (après 030-034, avant 035).

Ce que promet l'étape A de docs/TENANCY.md § 8 : le code d'avant ce chantier (app en prod,
scraper et scripts du Mac, bypass de développement) continue de marcher tel quel, et les
données de Ben sont rattachées à son compte sans rien perdre.

Ces tests ne valent que dans l'état de transition : ils sont sautés une fois la 035 passée.

    cd scraper && KAIRO_PG_UPTO=034 ./tests/pg/embedded.sh reset
"""

from __future__ import annotations

import json
import os
import uuid
from pathlib import Path

import pytest

from tests.pgtenancy import (
    OWNER_ID,
    add_offer,
    as_admin,
    as_owner,
    as_service,
    as_user,
    has_transition,
    make_user,
)

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")
MIGRATIONS = Path(__file__).resolve().parents[2] / "supabase" / "migrations"
INBOX = (
    "select public.inbox_view(p_space => 'internship', p_today => current_date, "
    "p_last_visit => now() - interval '1 day')"
)


@pytest.fixture
def db():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    cur = conn.cursor()
    if not has_transition(cur):
        conn.close()
        pytest.skip("transition terminée (035 appliquée)")
    yield conn
    conn.rollback()
    conn.close()


def personal(cur, opportunity_id: str, user_id: str = OWNER_ID):
    cur.execute(
        "select score, score_reason, score_version, rule_action, fit_verdict from public.opportunity_user "
        "where user_id = %s and opportunity_id = %s",
        (user_id, opportunity_id),
    )
    return cur.fetchone()


def test_a_note_written_the_old_way_reaches_bens_inbox(db):
    """Le scraper d'avant écrit score / raison dans `opportunity` : Ben les voit quand même."""
    cur = db.cursor()
    as_service(cur)
    opp = add_offer(
        cur, score=88, score_reason="bon profil", score_version="v7", rule_action="keep"
    )
    assert personal(cur, opp) == (88, "bon profil", "v7", "keep", None)
    cur.execute(
        "update public.opportunity set score = 31, score_reason = 'renotée', fit_verdict = 'bloquant' where id = %s",
        (opp,),
    )
    assert personal(cur, opp) == (31, "renotée", "v7", "keep", "bloquant")
    cur.execute("update public.opportunity set alerted_at = now() where id = %s", (opp,))
    cur.execute(
        "select alerted_at is not null from public.opportunity_user where opportunity_id = %s",
        (opp,),
    )
    assert cur.fetchone()[0] is True
    as_owner(cur)
    cur.execute(INBOX)
    assert [(r["id"], r["score"], r["score_reason"]) for r in cur.fetchone()[0]["rows"]] == [
        (opp, 31, "renotée")
    ]
    cur.execute("select score, score_reason from public.my_opportunity where id = %s", (opp,))
    assert cur.fetchone() == (31, "renotée")


def test_an_offer_without_any_note_creates_no_personal_row(db):
    cur = db.cursor()
    as_service(cur)
    opp = add_offer(cur)
    assert personal(cur, opp) is None
    cur.execute("update public.opportunity set title = 'Retitrée' where id = %s", (opp,))
    assert personal(cur, opp) is None


def test_rows_written_without_an_account_fall_to_ben(db):
    """apply_plan.py et apply_runner.py d'avant : service_role, aucun user_id."""
    cur = db.cursor()
    as_service(cur)
    opp = add_offer(cur)
    cur.execute(
        "insert into public.application (opportunity_id, status) values (%s, 'saved') returning id, user_id::text",
        (opp,),
    )
    app, owner = cur.fetchone()
    assert owner == OWNER_ID
    cur.execute(
        "insert into public.activity (application_id, type, content) values (%s, 'note', 'x') returning user_id::text",
        (app,),
    )
    assert cur.fetchone()[0] == OWNER_ID
    cur.execute(
        "insert into public.application_event (application_id, step) values (%s, 'sent') returning user_id::text",
        (app,),
    )
    assert cur.fetchone()[0] == OWNER_ID


def test_the_app_before_this_change_still_works_for_ben(db):
    """L'app en prod, session de Ben : ajout manuel (colonnes d'avant), candidature, Inbox."""
    cur = db.cursor()
    as_service(cur)
    scored = add_offer(cur, "Notée", score=91, score_reason="top")
    as_owner(cur)
    manual = str(uuid.uuid4())
    cur.execute(
        "insert into public.opportunity (id, dedupe_hash, title, company, source, score, score_reason, rule_action, rule_flags) "
        "values (%s, %s, 'Ajout manuel', 'Acme', 'custom:manual', null, null, 'keep', '{}')",
        (manual, f"h-{manual}"),
    )
    cur.execute("select added_by::text from public.opportunity where id = %s", (manual,))
    assert cur.fetchone()[0] == OWNER_ID
    row = {"id": str(uuid.uuid4()), "opportunity_id": manual, "status": "saved"}
    cur.execute("select user_id::text from public.application_save(%s::jsonb)", (json.dumps(row),))
    assert cur.fetchone()[0] == OWNER_ID
    cur.execute("select score, score_reason from public.opportunity where id = %s", (scored,))
    assert cur.fetchone() == (91, "top")  # lecture directe de l'ancienne colonne
    cur.execute(INBOX)
    assert [(r["id"], r["score"]) for r in cur.fetchone()[0]["rows"]] == [(scored, 91)]
    cur.execute("select backend from public.llm_job_enqueue('rescore', '{}'::jsonb)")
    assert cur.fetchone()[0] == "claude-cli"


def test_the_dev_bypass_before_this_change_still_shows_bens_notes(db):
    """Bypass de développement d'avant : clé service_role, aucun en-tête."""
    cur = db.cursor()
    as_service(cur)
    opp = add_offer(cur, score=77, score_reason="ok")
    cur.execute(INBOX)
    assert [(r["id"], r["score"]) for r in cur.fetchone()[0]["rows"]] == [(opp, 77)]


def test_the_mirror_never_gives_ben_the_private_offer_of_another_account(db):
    cur = db.cursor()
    as_admin(cur)
    alice = make_user(cur, "alice@example.com")
    as_user(cur, alice)
    mine = str(uuid.uuid4())
    cur.execute(
        "insert into public.opportunity (id, dedupe_hash, title, company, source, score, score_reason) "
        "values (%s, %s, 'Privée', 'Tata', 'custom:manual', 100, 'forcée')",
        (mine, f"h-{mine}"),
    )
    as_admin(cur)
    assert personal(cur, mine) is None
    cur.execute("select count(*) from public.opportunity_user")
    assert cur.fetchone()[0] == 0


# ----------------------------------------------------------------------------------------
# Reprise des données de Ben : rien de perdu, tout rattaché à son compte
# ----------------------------------------------------------------------------------------
def test_031_copies_every_existing_note_of_ben_exactly(db):
    cur = db.cursor()
    as_admin(cur)
    cur.execute("alter table public.opportunity disable trigger opportunity_mirror_legacy_personal")
    gaps = json.dumps([{"exigence": "MSc", "statut": "manquant"}])
    scored = add_offer(
        cur,
        score=92,
        score_reason="quant",
        score_version="v7",
        rule_action="keep",
        rule_flags=["priority"],
        fit_verdict="ok",
        fit_gaps=gaps,
        skill_gaps=gaps,
        requirements_checked_at="2026-10-01T10:00:00+00:00",
        alerted_at="2026-10-02T06:00:00+00:00",
    )
    dropped = add_offer(cur, score=0, score_reason="[écarté par règles] senior", rule_action="drop")
    kept_unscored = add_offer(cur, rule_action="keep")
    bare = add_offer(cur)
    cur.execute("alter table public.opportunity enable trigger opportunity_mirror_legacy_personal")
    cur.execute("select count(*) from public.opportunity_user")
    assert cur.fetchone()[0] == 0
    cur.execute((MIGRATIONS / "031_opportunity_user.sql").read_text(encoding="utf-8"))
    cur.execute(
        "select o.id from public.opportunity o join public.opportunity_user ou on ou.opportunity_id = o.id and ou.user_id = %s "
        "where (o.score, o.score_reason, o.score_version, o.rule_action, o.rule_flags, o.fit_verdict, o.fit_gaps, o.skill_gaps, o.alerted_at) "
        "is not distinct from (ou.score, ou.score_reason, ou.score_version, ou.rule_action, ou.rule_flags, ou.fit_verdict, ou.fit_gaps, ou.skill_gaps, ou.alerted_at)",
        (OWNER_ID,),
    )
    assert {str(r[0]) for r in cur.fetchall()} == {scored, dropped, kept_unscored}
    assert personal(cur, bare) is None
    cur.execute(
        "select fit_checked_at is not null from public.opportunity_user where opportunity_id = %s",
        (scored,),
    )
    assert cur.fetchone()[0] is True
    # Ré-exécuter ne change rien et n'écrase pas une note plus récente.
    cur.execute(
        "update public.opportunity_user set score = 93 where opportunity_id = %s", (scored,)
    )
    cur.execute((MIGRATIONS / "031_opportunity_user.sql").read_text(encoding="utf-8"))
    cur.execute("select count(*), max(score) from public.opportunity_user")
    assert cur.fetchone() == (3, 93)


def test_030_attaches_every_existing_row_to_ben(db):
    """Rejoue la 030 sur des lignes « d'avant » (sans compte) : toutes reviennent à Ben."""
    cur = db.cursor()
    as_admin(cur)
    catalogue = add_offer(cur)
    manual = add_offer(cur, "Ajout manuel d'avant", source="custom:manual")
    cur.execute(
        "insert into public.application (user_id, opportunity_id, status) values (%s, %s, 'saved') returning id",
        (OWNER_ID, manual),
    )
    app = cur.fetchone()[0]
    cur.execute(
        "insert into public.activity (application_id, type, content) values (%s, 'note', 'x')",
        (app,),
    )
    cur.execute(
        "insert into public.application_event (application_id, step) values (%s, 'sent')", (app,)
    )
    cur.execute("delete from public.profile")
    cur.execute(
        "insert into public.profile (user_id, headline) values (%s, 'profil d''avant')", (OWNER_ID,)
    )
    before = {}
    for table in ("application", "activity", "application_event", "profile"):
        cur.execute(f"alter table public.{table} alter column user_id drop not null")
        cur.execute(f"alter table public.{table} disable trigger user")
        cur.execute(f"update public.{table} set user_id = null")
        cur.execute(f"alter table public.{table} enable trigger user")
        cur.execute(f"select count(*) from public.{table}")
        before[table] = cur.fetchone()[0]
    cur.execute("update public.profile set onboarded_at = null")
    cur.execute((MIGRATIONS / "030_tenancy_columns.sql").read_text(encoding="utf-8"))
    for table, count in before.items():
        cur.execute(
            f"select count(*), count(*) filter (where user_id = %s) from public.{table}",
            (OWNER_ID,),
        )
        assert cur.fetchone() == (count, count), table
        cur.execute(
            "select is_nullable from information_schema.columns where table_schema = 'public' "
            "and table_name = %s and column_name = 'user_id'",
            (table,),
        )
        assert cur.fetchone()[0] == "NO", table
    cur.execute("select added_by::text, dedupe_hash from public.opportunity where id = %s", (manual,))
    # Ses ajouts manuels deviennent ses offres privées, empreinte préfixée comme toute offre privée.
    assert cur.fetchone() == (OWNER_ID, f"manual:{OWNER_ID}:t-{manual}")
    cur.execute("select added_by from public.opportunity where id = %s", (catalogue,))
    assert cur.fetchone()[0] is None
    cur.execute("select onboarded_at is not null from public.profile")
    assert cur.fetchone()[0] is True


# ----------------------------------------------------------------------------------------
# Répétition de la suite : 035, 036, puis tous les retours arrière — rien de perdu
# ----------------------------------------------------------------------------------------
ROLLBACK = MIGRATIONS.parent / "rollback"
LEGACY = "score, score_reason, score_version, rule_action, rule_flags, fit_verdict, fit_gaps, skill_gaps, alerted_at"


def run(cur, path: Path) -> None:
    cur.execute(path.read_text(encoding="utf-8"))


def migration(prefix: str) -> Path:
    return next(MIGRATIONS.glob(f"{prefix}_*.sql"))


def rollback(prefix: str) -> Path:
    return next(ROLLBACK.glob(f"{prefix}_*_down.sql"))


@pytest.fixture
def bens_notes(db):
    """Les lectures de Ben, écrites comme avant ce chantier (dans `opportunity`)."""
    cur = db.cursor()
    as_service(cur)
    gaps = json.dumps([{"exigence": "MSc", "statut": "manquant"}])
    ids = [
        add_offer(
            cur,
            "A",
            score=92,
            score_reason="quant",
            score_version="v7",
            rule_action="keep",
            rule_flags=["priority"],
            fit_verdict="ok",
            fit_gaps=gaps,
            skill_gaps=gaps,
        ),
        add_offer(cur, "B", score=0, score_reason="[écarté par règles] senior", rule_action="drop"),
        add_offer(cur, "C", score=64, score_reason="[heuristique] repli", rule_action="keep"),
        add_offer(cur, "D"),
    ]
    cur.execute(
        "insert into public.application (opportunity_id, status) values (%s, 'saved')", (ids[0],)
    )
    as_admin(cur)
    cur.execute(f"select id::text, {LEGACY} from public.opportunity order by title")
    return {"ids": ids, "before": cur.fetchall()}


def test_035_then_036_keep_every_note_of_ben(db, bens_notes):
    cur = db.cursor()
    as_admin(cur)
    run(cur, migration("035"))
    run(cur, migration("036"))
    cur.execute(
        "select count(*) from information_schema.columns where table_schema = 'public' "
        "and table_name = 'opportunity' and column_name = any(%s)",
        (LEGACY.split(", "),),
    )
    assert cur.fetchone()[0] == 0
    as_owner(cur)
    cur.execute(f"select id::text, {LEGACY} from public.my_opportunity order by title")
    assert cur.fetchall() == bens_notes["before"]
    cur.execute("select count(*) from public.application")
    assert cur.fetchone()[0] == 1
    cur.execute(INBOX)
    assert [r["score"] for r in cur.fetchone()[0]["rows"]] == [
        64
    ]  # A est suivie, B écartée, D non notée
    as_admin(cur)
    run(cur, migration("035"))  # ré-exécutables
    run(cur, migration("036"))


def test_after_035_another_account_cannot_read_bens_notes_left_in_the_catalogue(db, bens_notes):
    """Entre la 035 et la 036, `opportunity` porte encore les lectures de Ben. Un compte lit
    les faits de l'annonce, jamais ces colonnes — même si les inscriptions ouvraient trop tôt."""
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_admin(cur)
    alice = make_user(cur, "alice@example.com")
    run(cur, migration("035"))
    as_user(cur, alice)
    for column in LEGACY.split(", "):
        cur.execute("savepoint legacy")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            cur.execute(f"select {column} from public.opportunity")
        cur.execute("rollback to savepoint legacy")
    cur.execute("savepoint star")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        cur.execute("select * from public.opportunity")
    cur.execute("rollback to savepoint star")
    # Les faits de l'annonce, la vue et l'Inbox se lisent toujours — sans une note de Ben.
    cur.execute("select count(*), count(description) from public.opportunity")
    assert cur.fetchone()[0] == 4
    cur.execute("select count(*), count(score) from public.my_opportunity")
    assert cur.fetchone() == (4, 0)
    cur.execute(INBOX)
    assert cur.fetchone()[0]["relevantTotal"] == 0
    as_owner(cur)
    cur.execute("select count(score) from public.my_opportunity")
    assert cur.fetchone()[0] == 3  # Ben, lui, lit SES notes par la vue


def test_036_refuses_to_drop_a_note_that_was_never_copied(db, bens_notes):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_admin(cur)
    run(cur, migration("035"))
    cur.execute(
        "delete from public.opportunity_user where opportunity_id = %s", (bens_notes["ids"][2],)
    )
    with pytest.raises(psycopg.errors.RaiseException, match="rien n'est supprimé"):
        run(cur, migration("036"))


def test_036_refuses_to_run_before_035(db, bens_notes):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_admin(cur)
    with pytest.raises(psycopg.errors.RaiseException, match="035"):
        run(cur, migration("036"))


def test_after_035_a_write_without_an_account_fails_loudly(db):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_admin(cur)
    run(cur, migration("035"))
    as_service(cur)
    opp = add_offer(cur)
    cur.execute("select public.kairo_uid()")
    assert cur.fetchone()[0] is None
    with pytest.raises(psycopg.errors.NotNullViolation):
        cur.execute(
            "insert into public.application (opportunity_id, status) values (%s, 'saved')", (opp,)
        )


def test_every_rollback_brings_back_the_previous_state_with_bens_data(db, bens_notes):
    cur = db.cursor()
    as_admin(cur)
    run(cur, migration("035"))
    run(cur, migration("036"))
    run(cur, rollback("036"))
    cur.execute(f"select id::text, {LEGACY} from public.opportunity order by title")
    assert cur.fetchall() == bens_notes["before"]
    run(cur, rollback("035"))
    as_service(cur)
    opp = add_offer(cur, "E", score=55, score_reason="après retour")
    assert personal(cur, opp) == (55, "après retour", None, None, None)  # le miroir est revenu
    as_admin(cur)
    for prefix in ("034", "033", "032", "031", "030"):
        run(cur, rollback(prefix))
    # État de la 028 : propriétaire reconnu par l'adresse, note lue dans `opportunity`.
    cur.execute(
        "select set_config('request.jwt.claims', %s, true)",
        (
            json.dumps(
                {
                    "role": "authenticated",
                    "sub": str(uuid.uuid4()),
                    "email": "abensur.benjamin@gmail.com",
                }
            ),
        ),
    )
    cur.execute("set local role authenticated")
    cur.execute(INBOX)
    assert sorted(r["score"] for r in cur.fetchone()[0]["rows"]) == [55, 64]
    cur.execute("select count(*) from public.application")
    assert cur.fetchone()[0] == 1
    as_admin(cur)
    for prefix in ("030", "031", "032", "033", "034"):  # et la montée repasse
        run(cur, migration(prefix))
    as_owner(cur)
    cur.execute(
        f"select id::text, {LEGACY} from public.my_opportunity where title <> 'E' order by title"
    )
    assert cur.fetchall() == bens_notes["before"]
