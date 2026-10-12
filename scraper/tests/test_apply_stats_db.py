"""Tests SQL — migration 093 : taux de réussite de « Candidater » par plateforme.

Une fonction pour la page d'administration du propriétaire : combien de candidatures le
copilote et le cloud ont préparées, envoyées, ou vues bloquées — et pourquoi — par
plateforme, tous comptes confondus. Elle ne rend que des comptes : aucun identifiant de
compte, de candidature ou d'offre, aucune réponse. Tout autre compte est refusé.

Tout se joue dans une transaction annulée à la fin. Ignoré sans KAIRO_TEST_DB_URL (jamais
la prod) — tests/pg/embedded.sh.
"""

from __future__ import annotations

import json
import os
import uuid
from pathlib import Path

import pytest

from tests.pgtenancy import OWNER_ID, add_offer, as_admin, as_anon, as_owner, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

MIGRATIONS = Path(__file__).resolve().parents[2] / "supabase" / "migrations"
STATS = (MIGRATIONS / "093_apply_platform_stats.sql").read_text(encoding="utf-8")
COLUMNS = ["channel", "step", "platform", "outcome", "reason", "n", "prepared"]


@pytest.fixture
def db():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    yield conn
    conn.rollback()
    conn.close()


OFFERS = {
    "gh": ("https://job-boards.greenhouse.io/acme/jobs/{n}", "ats:greenhouse:acme"),
    "linkedin": ("https://www.linkedin.com/jobs/view/{n}", "linkedin"),
}


def _offer(cur, kind: str) -> str:
    """Une offre neuve de cette famille (une candidature par compte et par offre)."""
    url, source = OFFERS[kind]
    return add_offer(cur, url=url.format(n=uuid.uuid4().int % 10**9), source=source)


def _run(cur, user: str, kind: str, state: str, **cols) -> None:
    """Un remplissage du copilote dans l'état voulu (posé sans passer par ses gardes)."""
    app = str(uuid.uuid4())
    offer = _offer(cur, kind)
    cur.execute(
        "insert into public.application (id, opportunity_id, user_id, status) "
        "values (%s, %s, %s, 'saved')",
        (app, offer, user),
    )
    cur.execute("insert into public.copilot_batch (user_id) values (%s) returning id", (user,))
    batch = cur.fetchone()[0]
    row = {"user_id": user, "batch_id": batch, "application_id": app, "state": state, **cols}
    if "counts" in row:
        row["counts"] = json.dumps(row["counts"])
    cur.execute(
        f"insert into public.copilot_run ({', '.join(row)}) "
        f"values ({', '.join(['%s'] * len(row))})",
        tuple(row.values()),
    )


def _job(cur, user: str, step: str, status: str, result: dict | None = None) -> None:
    """Un travail du cloud terminé, sur une candidature dont l'offre dit sa plateforme."""
    app = str(uuid.uuid4())
    offer = _offer(cur, "gh")
    cur.execute(
        "insert into public.application (id, opportunity_id, user_id, status) "
        "values (%s, %s, %s, 'saved')",
        (app, offer, user),
    )
    cur.execute(
        "insert into public.apply_job (user_id, application_id, kind, status, result) "
        "values (%s, %s, %s, %s, %s)",
        (user, app, step, status, json.dumps(result) if result is not None else None),
    )


@pytest.fixture
def world(db) -> dict:
    """Deux comptes ; des remplissages et des travaux du cloud dans chaque issue."""
    cur = db.cursor()
    as_admin(cur)
    cur.execute("select to_regclass('public.copilot_run') is not null")
    if not cur.fetchone()[0]:
        pytest.skip("migration 080 non appliquée à cette base")
    cur.execute(STATS)
    alice = make_user(cur, "alice@example.org")
    as_admin(cur)
    gh, linkedin = "gh", "linkedin"
    # Les gardes des tables (états, verrous) ne sont pas l'objet de ces essais.
    cur.execute("set local session_replication_role = replica")
    filled = {"fields": 12, "filled": 10, "to_check": 2, "unknown": 0}
    _run(cur, OWNER_ID, gh, "submitted", provider="greenhouse", counts=filled)
    _run(cur, alice, gh, "review", provider="greenhouse", counts=filled)
    _run(cur, alice, gh, "blocked", provider="lever", blocked_reason="login_required")
    # Préparée, puis fermée par la personne : elle compte comme préparée ET abandonnée.
    _run(cur, alice, linkedin, "abandoned", provider="generic", counts=filled)
    # Jamais arrivée à un formulaire : la plateforme se lit dans la source de l'offre.
    _run(cur, alice, gh, "queued")
    _run(cur, alice, linkedin, "interrupted")
    _job(cur, alice, "plan", "done")
    _job(cur, alice, "dry_run", "needs_human", {"reason": "captcha"})
    _job(cur, alice, "dry_run", "done", {"ok": True})
    _job(cur, alice, "send", "failed", {"reason": "send_closed"})
    _job(cur, alice, "dry_run", "failed")
    cur.execute("set local session_replication_role = origin")
    return {"alice": alice, "gh": gh}


def stats(cur, days: int | None = 30) -> set[tuple]:
    cur.execute("select * from public.apply_platform_stats(%s)", (days,))
    assert [c.name for c in cur.description] == COLUMNS
    return set(cur.fetchall())


def test_the_owner_reads_every_outcome_per_platform_for_all_accounts(db, world):
    cur = db.cursor()
    as_owner(cur)
    assert stats(cur) == {
        ("copilot", "fill", "greenhouse", "sent", None, 1, 1),
        ("copilot", "fill", "greenhouse", "ready", None, 1, 1),
        ("copilot", "fill", "lever", "blocked", "login_required", 1, 0),
        ("copilot", "fill", "generic", "abandoned", None, 1, 1),
        ("copilot", "fill", "greenhouse", "pending", "queued", 1, 0),
        ("copilot", "fill", "linkedin", "pending", "interrupted", 1, 0),
        ("cloud", "plan", "greenhouse", "ready", None, 1, 1),
        ("cloud", "dry_run", "greenhouse", "blocked", "captcha", 1, 0),
        ("cloud", "dry_run", "greenhouse", "ready", None, 1, 1),
        ("cloud", "send", "greenhouse", "blocked", "send_closed", 1, 0),
        # Un échec d'avant les raisons : son statut tient lieu de raison.
        ("cloud", "dry_run", "greenhouse", "blocked", "failed", 1, 0),
    }


def test_another_account_is_refused_and_a_visitor_cannot_even_call(db, world):
    import psycopg

    cur = db.cursor()
    as_user(cur, world["alice"], "alice@example.org")
    with pytest.raises(psycopg.Error, match="propriétaire"), db.transaction():
        cur.execute("select * from public.apply_platform_stats(30)")
    as_anon(cur)
    with pytest.raises(psycopg.errors.InsufficientPrivilege), db.transaction():
        cur.execute("select * from public.apply_platform_stats(30)")


def test_only_the_asked_window_counts(db, world):
    cur = db.cursor()
    as_admin(cur)
    cur.execute("set local session_replication_role = replica")
    _run(cur, world["alice"], world["gh"], "submitted", provider="ashby", counts={"fields": 3})
    cur.execute(
        "update public.copilot_run set created_at = now() - interval '40 days' "
        "where provider = 'ashby'"
    )
    cur.execute("set local session_replication_role = origin")
    as_owner(cur)
    old = ("copilot", "fill", "ashby", "sent", None, 1, 1)
    assert old not in stats(cur, 30)
    assert old in stats(cur, 60)
    # Une fenêtre absurde est ramenée dans ses bornes (1 jour à 1 an), jamais une erreur.
    assert old not in stats(cur, 0)
    assert old in stats(cur, 100000)
    assert old not in stats(cur, None)


def test_a_cloud_job_whose_application_is_gone_still_counts(db, world):
    cur = db.cursor()
    as_admin(cur)
    cur.execute("set local session_replication_role = replica")
    cur.execute(
        "insert into public.apply_job (user_id, application_id, kind, status, result) "
        "values (%s, null, 'plan', 'failed', %s)",
        (world["alice"], json.dumps({"reason": "unsupported"})),
    )
    cur.execute("set local session_replication_role = origin")
    as_owner(cur)
    assert ("cloud", "plan", "unknown", "blocked", "unsupported", 1, 0) in stats(cur)


def test_the_function_never_reads_a_dossier(db, world):
    """Garde du dépôt (`test_dossier_rls_db.py`) : aucune fonction SQL ne relit `dossier` — il
    porte des réponses sensibles. La plateforme se lit dans l'offre, jamais dans le dossier."""
    cur = db.cursor()
    as_admin(cur)
    cur.execute(
        "select p.prosrc ~* '\\mdossier(_previous)?\\M' from pg_proc p "
        "join pg_namespace n on n.oid = p.pronamespace "
        "where n.nspname = 'public' and p.proname = 'apply_platform_stats'"
    )
    assert cur.fetchall() == [(False,)]


def test_the_platform_of_a_cloud_job_comes_from_the_offer(db, world):
    """Une offre trouvée sur LinkedIn dont l'annonce est chez Greenhouse : c'est Greenhouse."""
    cur = db.cursor()
    as_admin(cur)
    offer = add_offer(
        cur,
        url=f"https://job-boards.greenhouse.io/globex/jobs/{uuid.uuid4().int % 10**9}",
        source="linkedin",
    )
    app = str(uuid.uuid4())
    cur.execute("set local session_replication_role = replica")
    cur.execute(
        "insert into public.application (id, opportunity_id, user_id, status) "
        "values (%s, %s, %s, 'saved')",
        (app, offer, world["alice"]),
    )
    cur.execute(
        "insert into public.apply_job (user_id, application_id, kind, status, result) "
        "values (%s, %s, 'plan', 'failed', %s)",
        (world["alice"], app, json.dumps({"reason": "quota"})),
    )
    cur.execute("set local session_replication_role = origin")
    as_owner(cur)
    assert ("cloud", "plan", "greenhouse", "blocked", "quota", 1, 0) in stats(cur)
