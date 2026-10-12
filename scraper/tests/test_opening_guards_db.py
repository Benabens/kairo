"""Tests SQL — garde-fous d'ouverture des inscriptions (migration 072).

    cd scraper && ./tests/pg/embedded.sh up
    KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres \
      uv run pytest tests/test_opening_guards_db.py -q

Sous les rôles et les claims que pose PostgREST, jamais en superutilisateur. Ignoré sans
KAIRO_TEST_DB_URL (jamais la prod).
"""

from __future__ import annotations

import json
import os
from pathlib import Path

import pytest

from tests.pgtenancy import (
    OWNER_ID,
    add_offer,
    as_admin,
    as_owner,
    as_service,
    as_user,
    make_user,
)

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

MIGRATION = Path(__file__).resolve().parents[2] / "supabase/migrations/072_opening_guards.sql"
ROLLBACK = Path(__file__).resolve().parents[2] / "supabase/rollback/072_opening_guards_down.sql"
QUOTE = "You will own the pricing engine end to end."
REQUIREMENTS = json.dumps({"must": [{"label": "Python", "quote": QUOTE}]})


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
    cur.execute("select to_regprocedure('public.kairo_profile_bounds()') is not null")
    if not cur.fetchone()[0]:
        pytest.skip("migration 072 non appliquée à cette base")
    return cur


def refused(db, cur, sql: str, params: tuple = ()) -> str:
    """Exécute une écriture qui doit être refusée ; rend le message de la base."""
    import psycopg

    cur.execute("savepoint attempt")
    try:
        cur.execute(sql, params)
    except psycopg.Error as exc:
        cur.execute("rollback to savepoint attempt")
        return str(exc.diag.message_primary or exc)
    cur.execute("rollback to savepoint attempt")
    raise AssertionError(f"écriture acceptée : {sql}")


# --------------------------------------------------------------------------- #
# 1. Une offre qui s'ouvre laisse derrière elle le texte de la source fermée
# --------------------------------------------------------------------------- #
def test_opening_an_offer_drops_what_was_read_from_the_closed_source(db, cur) -> None:
    alice = make_user(cur, "alice@example.com")
    as_service(cur)
    opp = add_offer(
        cur, "Pricing Engineer Intern", "Acme", source="jobspy:linkedin",
        description="Texte de l'annonce LinkedIn.", requirements=REQUIREMENTS,
        requirements_checked_at="2026-10-01T00:00:00+00:00",
    )
    as_user(cur, alice)
    cur.execute("select count(*) from public.opportunity where id = %s", (opp,))
    assert cur.fetchone()[0] == 0  # source fermée : invisible d'Alice

    # Le scan retrouve l'offre sur la page carrière : la source change, l'offre s'ouvre.
    as_service(cur)
    cur.execute("update public.opportunity set source = 'ats:greenhouse' where id = %s", (opp,))
    as_user(cur, alice)
    cur.execute(
        "select owner_only, requirements, requirements_checked_at, description "
        "from public.opportunity where id = %s", (opp,))
    assert cur.fetchone() == (False, None, None, None)


def test_opening_keeps_a_description_written_by_the_same_scan(db, cur) -> None:
    as_service(cur)
    opp = add_offer(cur, "ML Intern", "Acme", source="jobspy:indeed", description="Indeed.",
                    requirements=REQUIREMENTS)
    cur.execute(
        "update public.opportunity set source = 'ats:lever', description = %s where id = %s",
        ("Texte de la page carrière.", opp))
    cur.execute("select description, requirements from public.opportunity where id = %s", (opp,))
    assert cur.fetchone() == ("Texte de la page carrière.", None)


def test_an_offer_that_stays_open_or_closed_keeps_its_requirements(db, cur) -> None:
    as_service(cur)
    open_ = add_offer(cur, "A", "Acme", source="ats:greenhouse", requirements=REQUIREMENTS)
    closed = add_offer(cur, "B", "Acme", source="jobspy:linkedin", requirements=REQUIREMENTS)
    cur.execute("update public.opportunity set title = title || ' (maj)' where id in (%s, %s)",
                (open_, closed))
    cur.execute("update public.opportunity set source = 'ats:lever' where id = %s", (open_,))
    cur.execute("update public.opportunity set source = 'jobspy:indeed' where id = %s", (closed,))
    cur.execute("select count(*) from public.opportunity where id in (%s, %s) "
                "and requirements is not null", (open_, closed))
    assert cur.fetchone()[0] == 2
    # … et une offre qui se REFERME garde tout (elle redevient invisible).
    cur.execute("update public.opportunity set source = 'jobspy:linkedin' where id = %s", (open_,))
    cur.execute("select owner_only, requirements is not null from public.opportunity "
                "where id = %s", (open_,))
    assert cur.fetchone() == (True, True)


def test_catchup_clears_requirements_of_offers_already_open(db, cur) -> None:
    as_admin(cur)
    cur.execute("alter table public.opportunity disable trigger opportunity_source_visibility")
    open_ = add_offer(cur, "A", "Acme", source="ats:greenhouse", requirements=REQUIREMENTS)
    closed = add_offer(cur, "B", "Acme", source="jobspy:linkedin", owner_only=True,
                       requirements=REQUIREMENTS)
    private = add_offer(cur, "C", "Acme", source="custom:manual", added_by=OWNER_ID,
                        requirements=REQUIREMENTS)
    cur.execute("alter table public.opportunity enable trigger opportunity_source_visibility")
    cur.execute(MIGRATION.read_text())  # rejouable
    cur.execute("select id::text from public.opportunity where id in (%s, %s, %s) "
                "and requirements is not null", (open_, closed, private))
    assert {r[0] for r in cur.fetchall()} == {closed, private}


# --------------------------------------------------------------------------- #
# 2. Profil et offres privées : bornés pour un compte, pas pour le propriétaire
# --------------------------------------------------------------------------- #
def test_a_profile_cannot_be_stuffed_through_the_api(db, cur) -> None:
    alice = make_user(cur, "alice@example.com")
    as_user(cur, alice)
    cur.execute("insert into public.profile (headline, keywords, locations) "
                "values ('Stage en data', array['python'], array['Paris'])")
    for sets, hint in (
        ("headline = repeat('x', 601)", "600 caractères"),
        ("keywords = (select array_agg('k' || g) from generate_series(1, 41) g)", "40 au plus"),
        ("locations = (select array_agg('l' || g) from generate_series(1, 41) g)", "40 au plus"),
        ("exclude_keywords = array[repeat('y', 61)]", "60 caractères"),
    ):
        sql = f"update public.profile set {sets} where user_id = %s"
        assert hint in refused(db, cur, sql, (alice,))
    cur.execute(
        "update public.profile set headline = repeat('x', 600), "
        "keywords = (select array_agg(repeat('k', 57) || g) from generate_series(10, 49) g) "
        "where user_id = %s", (alice,))  # juste aux bornes : accepté
    assert "600 caractères" in refused(
        db, cur, "insert into public.profile (user_id, headline) values (%s, repeat('x', 5000))",
        (make_user_as_admin(cur, "bob@example.com"),))


def make_user_as_admin(cur, email: str) -> str:
    as_admin(cur)
    uid = make_user(cur, email)
    as_user(cur, uid)
    return uid


def test_the_owner_profile_is_not_bounded(db, cur) -> None:
    as_owner(cur)
    cur.execute(
        "insert into public.profile (user_id, headline, keywords) values (%s, repeat('x', 900), "
        "(select array_agg('k' || g) from generate_series(1, 70) g)) "
        "on conflict (user_id) do update "
        "set headline = excluded.headline, keywords = excluded.keywords",
        (OWNER_ID,))
    cur.execute("select char_length(headline), cardinality(keywords) from public.profile "
                "where user_id = %s", (OWNER_ID,))
    assert cur.fetchone() == (900, 70)


def test_private_offers_are_bounded_in_size_and_number(db, cur) -> None:
    alice = make_user(cur, "alice@example.com")
    as_user(cur, alice)
    assert "trop longue" in refused(
        db, cur,
        "insert into public.opportunity (title, dedupe_hash) values (repeat('t', 301), 'a')")
    assert "trop longue" in refused(
        db, cur, "insert into public.opportunity (title, description, dedupe_hash) "
                 "values ('ok', repeat('d', 20001), 'b')")
    cur.execute("select public.kairo_private_offer_cap()")
    cap = cur.fetchone()[0]
    cur.execute(
        "insert into public.opportunity (title, dedupe_hash) "
        "select 'Offre ' || g, 'p-' || g from generate_series(1, %s) g", (cap,))
    cur.execute("select count(*) from public.opportunity where added_by = %s", (alice,))
    assert cur.fetchone()[0] == cap
    assert "limite" in refused(
        db, cur, "insert into public.opportunity (title, dedupe_hash) values ('une de trop', 'z')")
    assert "trop longue" in refused(
        db, cur, "update public.opportunity set title = repeat('t', 301) where dedupe_hash like %s",
        (f"manual:{alice}:p-1",))
    # Supprimer libère une place ; le catalogue, lui, n'a ni borne ni plafond.
    cur.execute("delete from public.opportunity where dedupe_hash = %s", (f"manual:{alice}:p-1",))
    cur.execute("insert into public.opportunity (title, dedupe_hash) values ('de nouveau', 'y')")
    as_service(cur)
    add_offer(cur, "t" * 400, "Acme", source="ats:greenhouse", description="d" * 30000)


# --------------------------------------------------------------------------- #
# 3. Copilote : propriétaire seulement jusqu'au jalon S4 — verrou levé par la migration 089
#    (tests/test_copilot_public_db.py) ; ce test garde la 072 telle qu'elle a été appliquée.
# --------------------------------------------------------------------------- #
def test_copilot_tables_refuse_any_account_but_the_owner(db, cur) -> None:
    alice = make_user(cur, "alice@example.com")
    as_admin(cur)
    cur.execute("select to_regclass('public.copilot_run') is not null")
    if not cur.fetchone()[0]:
        # 080 → 087 absentes de cette base : des tables de même nom, puis la 072 rejouée.
        for table in ("copilot_run", "copilot_task", "copilot_pairing", "attestation_choice"):
            cur.execute(
                f"create table public.{table} (id uuid primary key default gen_random_uuid(), "
                "user_id uuid not null default auth.uid())")
            cur.execute(f"alter table public.{table} enable row level security")
            cur.execute(
                f"create policy own on public.{table} for all to authenticated "
                "using (user_id = (select auth.uid())) "
                "with check (user_id = (select auth.uid()))")
            cur.execute(f"grant all on public.{table} to authenticated, service_role")
        # Insertion par une fonction `security definer`, comme copilot_task_enqueue.
        cur.execute(
            "create function public.copilot_task_enqueue_test() returns uuid language sql "
            "security definer set search_path = '' as "
            "$f$ insert into public.copilot_task (user_id) values (auth.uid()) returning id $f$")
        cur.execute("grant execute on function public.copilot_task_enqueue_test() to authenticated")
        cur.execute(MIGRATION.read_text())
        definer = "select public.copilot_task_enqueue_test()"
    else:
        # 080 → 087 présentes : comme en prod, la 072 est passée APRÈS elles. Le verrou tient
        # alors sur les vraies tables — chacune a son trigger, et un compte qui n'est pas le
        # propriétaire ne pose pas sa règle de consentement (une écriture par ailleurs permise).
        cur.execute(MIGRATION.read_text())
        cur.execute(
            "select tgrelid::regclass::text from pg_trigger "
            "where tgfoid = 'public.kairo_copilot_owner_only()'::regprocedure")
        locked = {r[0].removeprefix("public.") for r in cur.fetchall()}
        assert locked == {
            "copilot_run", "copilot_batch", "copilot_task", "copilot_pairing",
            "copilot_field_outcome", "attestation_choice", "attestation_wording"}, locked
        as_user(cur, alice)
        assert "pas encore ouvert" in refused(
            db, cur,
            "insert into public.attestation_choice (type, choice) values ('marketing', 'leave')")
        return

    as_user(cur, alice)
    for table in ("copilot_run", "copilot_task", "copilot_pairing", "attestation_choice"):
        cur.execute("select has_table_privilege(current_user, %s, 'insert')", (f"public.{table}",))
        if not cur.fetchone()[0]:
            continue  # pas d'insertion directe en prod (ex. copilot_pairing) : rien à forcer
        msg = refused(db, cur, f"insert into public.{table} default values")
        assert "pas encore ouvert" in msg, (table, msg)
    if definer:
        assert "pas encore ouvert" in refused(db, cur, definer)
        as_owner(cur)
        cur.execute("insert into public.copilot_run default values")
        cur.execute(definer)
        as_service(cur)  # un worker écrit sans session
        cur.execute("insert into public.copilot_task (user_id) values (%s)", (alice,))
        as_user(cur, alice)
        cur.execute("select has_table_privilege(current_user, 'public.copilot_run', 'truncate')")
        assert cur.fetchone()[0] is False


# --------------------------------------------------------------------------- #
# Retour arrière
# --------------------------------------------------------------------------- #
def test_rollback_then_migration_again(db, cur) -> None:
    alice = make_user(cur, "alice@example.com")
    as_admin(cur)
    cur.execute(ROLLBACK.read_text())
    as_user(cur, alice)
    cur.execute("insert into public.profile (headline) values (repeat('x', 5000))")  # plus de borne
    as_admin(cur)
    cur.execute("delete from public.profile where user_id = %s", (alice,))
    cur.execute(MIGRATION.read_text())
    as_user(cur, alice)
    assert "600 caractères" in refused(
        db, cur, "insert into public.profile (headline) values (repeat('x', 5000))")
