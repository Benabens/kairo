"""Tests SQL de l'onglet « Santé » et de la palette ⌘K de l'administration (migration 248, lot 4).

Valeurs écrites à la main (docs/plans/admin-lot-4.md § Données) :

- Garde : un abonné, un jeton MCP du propriétaire et anon sont refusés, sur les trois fonctions.
- Santé : dernière sentinelle et son étape « crons » ; scan du matin et passe de la journée lancés
  par le cron (un scan manuel n'y est pas) ; file de l'IA ; échecs 14 jours par cause avec leurs
  travaux (celui d'il y a 20 jours n'y est pas) ; quota ; suppressions non finies ; suspendus.
- Recherche : par adresse ou nom, deux caractères au moins, jamais un compte interne, « % » pris
  pour un caractère.
- Interrupteurs : bascule journalisée (`switch_set`) ; sans changement, ni écriture ni journal ;
  les inscriptions et un nom inconnu sont refusés.
- Retour arrière : les trois fonctions disparaissent, le journal garde ses lignes, la 248 se rejoue.

Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

import pytest

from tests.pgtenancy import OWNER_ID, as_admin, as_anon, as_owner, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
SQL = Path(__file__).resolve().parents[2] / "supabase"
MIGRATION = SQL / "migrations/248_admin_health.sql"
ROLLBACK = SQL / "rollback/248_admin_health_down.sql"
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")
CALLS = (
    "public.admin_health()",
    "public.admin_account_search('alice', 8)",
    "public.admin_switch_set('scan', false)",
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
def people(db) -> dict[str, str]:
    """Trois comptes tiers et un compte interne (la sentinelle). Paywall éteint."""
    cur = db.cursor()
    out = {name: make_user(cur, f"{name}@example.org") for name in ("alice", "bob", "carol")}
    robot = make_user(cur, "sentinelle@example.org")
    as_admin(cur)
    cur.execute("update public.kairo_config set paywall = false where true")
    cur.execute(
        "insert into public.kairo_internal_account (user_id, label) values (%s, 'sentinelle')",
        (robot,),
    )
    cur.execute(
        'update auth.users set raw_user_meta_data = \'{"full_name": "Bob Martin"}\' where id = %s',
        (out["bob"],),
    )
    return {**out, "robot": robot}


def call(cur, fn: str):
    as_owner(cur)
    cur.execute(f"select {fn}")
    return cur.fetchone()[0]


def search(cur, query: str) -> list[str]:
    as_owner(cur)
    cur.execute("select email from public.admin_account_search(%s)", (query,))
    return [r[0] for r in cur.fetchall()]


# ------------------------------------------------------------------------------------------------
# Garde
# ------------------------------------------------------------------------------------------------
@pytest.mark.parametrize("fn", CALLS)
def test_un_abonne_est_refuse(db, people, fn):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_user(cur, people["alice"], "alice@example.org")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        cur.execute(f"select * from {fn}")


@pytest.mark.parametrize("fn", CALLS)
def test_un_jeton_mcp_du_proprietaire_est_refuse(db, people, fn):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_owner(cur)
    claims = {
        "role": "authenticated",
        "sub": OWNER_ID,
        "email": "x@example.org",
        "client_id": "claude",
    }
    cur.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps(claims),))
    with pytest.raises(psycopg.errors.InsufficientPrivilege, match="Accès réservé"):
        cur.execute(f"select * from {fn}")


@pytest.mark.parametrize("fn", CALLS)
def test_anon_est_refuse(db, people, fn):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_anon(cur)
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        cur.execute(f"select * from {fn}")


# ------------------------------------------------------------------------------------------------
# Santé
# ------------------------------------------------------------------------------------------------
def test_base_vide(db, people):
    cur = db.cursor()
    as_admin(cur)
    cur.execute("delete from public.sentinel_run where true")
    cur.execute("delete from public.scrape_run where true")
    cur.execute("delete from public.llm_job where true")
    h = call(cur, "public.admin_health()")
    assert h["sentinel"] is None and h["scan"] is None and h["season"] is None
    assert h["queue"] == {"waiting": 0, "oldest_waiting_at": None, "running": 0, "stuck": 0}
    assert h["failed"] == [] and h["deletions"] == [] and h["blocked"] == []
    assert {s["name"] for s in h["switches"]} == {
        "scan",
        "ai_scoring",
        "gmail_sync",
        "mcp_write",
        "signups",
    }


def test_sentinelle_et_passes_du_cron(db, people):
    cur = db.cursor()
    as_admin(cur)
    cur.execute("delete from public.sentinel_run where true")
    cur.execute("delete from public.scrape_run where true")
    steps = [
        {"id": "db", "status": "ok", "label": "Base", "ms": 12},
        {
            "id": "crons",
            "status": "fail",
            "label": "Crons",
            "ms": 80,
            "detail": "kairo-backup n'a pas tourné depuis 30 h",
            "metrics": {"kairo_backup_age_min": 1800, "kairo_models_watch_age_min": 600},
        },
    ]
    cur.execute(
        "insert into public.sentinel_run (started_at, finished_at, ok, steps) values "
        "(now() - interval '2 hours', now() - interval '2 hours', true, '[]'), "
        "(now() - interval '10 minutes', now() - interval '9 minutes', false, %s)",
        (json.dumps(steps),),
    )
    cur.execute(
        "insert into public.scrape_run (started_at, trigger, new_count, source_metrics) values "
        "(now() - interval '3 hours', 'cron', 12, '{}'), "
        "(now() - interval '1 hour', 'manual', 4, '{}'), "
        "(now() - interval '50 minutes', 'cron', 2, '{\"scope\": \"season\"}'), "
        "(now() - interval '5 hours', 'cron', 7, '{\"scope\": \"season\"}')"
    )
    h = call(cur, "public.admin_health()")
    assert h["sentinel"]["ok"] is False
    assert h["sentinel"]["failed"] == ["crons"]
    assert h["sentinel"]["crons"]["status"] == "fail"
    assert h["sentinel"]["crons"]["metrics"] == {
        "kairo_backup_age_min": 1800,
        "kairo_models_watch_age_min": 600,
    }
    # Le scan manuel d'il y a une heure ne compte pas : celui du cron, il y a 3 h, 12 nouvelles.
    assert h["scan"]["new_count"] == 12
    assert h["season"]["new_count"] == 2


def test_file_echecs_par_cause_et_fenetre_de_14_jours(db, people):
    cur = db.cursor()
    as_admin(cur)
    cur.execute("delete from public.llm_job where true")
    alice, bob = people["alice"], people["bob"]
    rows = [
        (alice, "rescore", "queued", "now() - interval '2 hours'", None, None),
        (bob, "rescore", "running", "now() - interval '1 minute'", None, None),
        (
            alice,
            "rescore",
            "failed",
            "now() - interval '1 day'",
            "now() - interval '1 day'",
            "'network'",
        ),
        (
            bob,
            "rescore",
            "failed",
            "now() - interval '2 days'",
            "now() - interval '2 days'",
            "'network'",
        ),
        (
            bob,
            "rescore",
            "failed",
            "now() - interval '3 days'",
            "now() - interval '3 days'",
            "null",
        ),
        (
            alice,
            "rescore",
            "failed",
            "now() - interval '20 days'",
            "now() - interval '20 days'",
            "'quota'",
        ),
    ]
    for user, kind, status, created, finished, error_kind in rows:
        cur.execute(
            "insert into public.llm_job "
            "(user_id, kind, backend, status, created_at, started_at, finished_at, error_kind) "
            f"values (%s, %s, 'sdk', %s, {created}, case when %s = 'running' then now() end, "
            f"{finished or 'null'}, {error_kind or 'null'})",
            (user, kind, status, status),
        )
    h = call(cur, "public.admin_health()")
    assert h["queue"]["waiting"] == 1 and h["queue"]["running"] == 1
    assert h["queue"]["oldest_waiting_at"] is not None
    failed = {f["kind"]: f for f in h["failed"]}
    assert set(failed) == {"network", "unknown"}
    assert failed["network"]["count"] == 2 and len(failed["network"]["ids"]) == 2
    assert failed["unknown"]["count"] == 1
    # Les plus nombreuses d'abord.
    assert [f["kind"] for f in h["failed"]] == ["network", "unknown"]


def test_quota_suppressions_et_suspendus(db, people):
    cur = db.cursor()
    as_admin(cur)
    guard = {
        "cycle": "2026-11-13",
        "at": "2026-12-11T08:16:00Z",
        "last": {"EGRESS": {"ratio": 0.38, "projected": 0.71}},
    }
    cur.execute(
        "update public.kairo_config set sober_mode = true, quota_guard = %s where true",
        (json.dumps(guard),),
    )
    cur.execute(
        "insert into public.account_deletion (account_id, actor, started_at) values "
        "(%s, 'self', now() - interval '1 hour'), (%s, 'owner', now() - interval '2 days')",
        (people["carol"], people["alice"]),
    )
    cur.execute(
        "update public.account_deletion set finished_at = now() - interval '2 days' "
        "where account_id = %s",
        (people["alice"],),
    )
    cur.execute(
        "insert into public.account_block (user_id, reason) values (%s, 'paiements contestés')",
        (people["bob"],),
    )
    h = call(cur, "public.admin_health()")
    assert h["quota"]["sober_mode"] is True
    assert h["quota"]["cycle"] == "2026-11-13"
    assert h["quota"]["last"]["EGRESS"]["ratio"] == 0.38
    assert h["digest_at"] == "2026-12-11T08:16:00Z"
    assert [(d["email"], d["actor"]) for d in h["deletions"]] == [("carol@example.org", "self")]
    assert [(b["email"], b["reason"]) for b in h["blocked"]] == [
        ("bob@example.org", "paiements contestés")
    ]


# ------------------------------------------------------------------------------------------------
# Recherche de compte
# ------------------------------------------------------------------------------------------------
def test_recherche_par_adresse_ou_nom(db, people):
    cur = db.cursor()
    assert search(cur, "alice") == ["alice@example.org"]
    assert search(cur, "MARTIN") == ["bob@example.org"]
    as_owner(cur)
    cur.execute("select name, is_owner, blocked from public.admin_account_search('bob')")
    assert cur.fetchone() == ("Bob Martin", False, False)


def test_recherche_deux_caracteres_et_comptes_internes(db, people):
    cur = db.cursor()
    assert search(cur, "a") == []
    assert search(cur, "  ") == []
    assert search(cur, "sentinelle") == []
    # « % » est un caractère, pas un joker : aucune adresse n'en contient.
    assert search(cur, "%%") == []


def test_recherche_suspendu_et_limite(db, people):
    cur = db.cursor()
    as_admin(cur)
    cur.execute("insert into public.account_block (user_id) values (%s)", (people["carol"],))
    as_owner(cur)
    cur.execute("select email, blocked from public.admin_account_search('example.org', 2)")
    rows = cur.fetchall()
    assert len(rows) == 2
    cur.execute("select blocked from public.admin_account_search('carol')")
    assert cur.fetchone() == (True,)


# ------------------------------------------------------------------------------------------------
# Interrupteurs
# ------------------------------------------------------------------------------------------------
def journal(cur) -> list[tuple]:
    as_admin(cur)
    cur.execute(
        "select action, target_user, detail from public.admin_audit_log "
        "where action = 'switch_set' order by id"
    )
    return cur.fetchall()


def test_bascule_journalisee(db, people):
    cur = db.cursor()
    out = call(cur, "public.admin_switch_set('ai_scoring', false)")
    assert out["ai_scoring"] is False
    as_admin(cur)
    cur.execute("select enabled, reason from public.kairo_switch where name = 'ai_scoring'")
    assert cur.fetchone() == (False, "coupé depuis l'administration")
    assert journal(cur) == [("switch_set", None, {"name": "ai_scoring", "enabled": False})]
    call(cur, "public.admin_switch_set('ai_scoring', true)")
    as_admin(cur)
    cur.execute("select enabled, reason from public.kairo_switch where name = 'ai_scoring'")
    assert cur.fetchone() == (True, None)
    assert len(journal(cur)) == 2


def test_sans_changement_ni_ecriture_ni_journal(db, people):
    cur = db.cursor()
    out = call(cur, "public.admin_switch_set('scan', true)")
    assert out["scan"] is True
    assert journal(cur) == []


def test_inscriptions_et_nom_inconnu_refuses(db, people):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_owner(cur)
    with pytest.raises(psycopg.errors.InvalidParameterValue):
        cur.execute("select public.admin_switch_set('signups', true)")
    db.rollback()
    as_owner(cur)
    with pytest.raises(psycopg.errors.InvalidParameterValue):
        cur.execute("select public.admin_switch_set('tout', false)")


# ------------------------------------------------------------------------------------------------
# Retour arrière
# ------------------------------------------------------------------------------------------------
def test_le_retour_arriere_efface_les_trois_fonctions_et_la_248_se_rejoue(db, people):
    cur = db.cursor()
    call(cur, "public.admin_switch_set('gmail_sync', false)")
    as_admin(cur)
    cur.execute(ROLLBACK.read_text(encoding="utf-8"))
    cur.execute(
        "select to_regprocedure('public.admin_health()'), "
        "to_regprocedure('public.admin_account_search(text,integer)'), "
        "to_regprocedure('public.admin_switch_set(text,boolean)')"
    )
    assert cur.fetchone() == (None, None, None)
    # Le journal garde sa ligne.
    assert len(journal(cur)) == 1
    cur.execute(MIGRATION.read_text(encoding="utf-8"))
    assert "queue" in call(cur, "public.admin_health()")
