"""Régressions SQL de l'audit backend du 15/11 (migration 213)."""

from __future__ import annotations

import os
import uuid

import pytest

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")


@pytest.fixture
def db():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    yield conn
    conn.rollback()
    conn.close()


def _application(cur, step: str) -> str:
    opportunity, application = uuid.uuid4(), uuid.uuid4()
    cur.execute(
        "insert into public.opportunity (id,dedupe_hash,space,kind,title,company,source) "
        "values (%s,%s,'internship','internship','System Engineer','Amazon','test')",
        (opportunity, f"audit-213-{opportunity}"),
    )
    cur.execute(
        "insert into public.application (id,user_id,opportunity_id,status,current_step) "
        "values (%s,public.kairo_owner_id(),%s,'saved',%s)",
        (application, opportunity, step),
    )
    return str(application)


def test_saved_sent_is_normalized_but_preparation_steps_are_preserved(db):
    cur = db.cursor()
    wrong = _application(cur, "sent")
    preparing = _application(cur, "prep_ready")
    cur.execute(
        "select id::text,current_step from public.application where id in (%s,%s) order by id",
        (wrong, preparing),
    )
    assert dict(cur.fetchall()) == {wrong: "wishlist", preparing: "prep_ready"}


def test_advisor_functions_have_an_empty_search_path(db):
    cur = db.cursor()
    cur.execute(
        "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace "
        "where (n.nspname,p.proname) in ("
        "('public','kairo_pre_request'),('reseau','person_search_tsv_update'),"
        "('reseau','fact_search_tsv_update'),('reseau','interaction_search_tsv_update'),"
        "('reseau','set_updated_at'),('reseau','organization_match_key'),"
        "('reseau','organization_alias_normalize'),('reseau','organization_canonical_alias'),"
        "('reseau','search_people')) and 'search_path=\"\"' = any(p.proconfig)"
    )
    assert cur.fetchone()[0] == 9
