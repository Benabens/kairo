"""Tests SQL de l'administration du propriétaire (migration 241, chantier admin-backoffice).

- Toute RPC d'administration refuse un compte tiers et un visiteur ; seul le propriétaire passe.
- La liste des comptes agrège coût IA, candidatures, offres notées, appels MCP et travaux, sans
  les comptes internes.
- Accès suspendu : `kairo_has_access()` et `mail_has_access()` disent non pour le compte suspendu
  seulement, le propriétaire ne l'est jamais, la règle du paywall est inchangée pour les autres.
- Rejouer un travail : remis en file à neuf, jamais un travail fini, ni pour un compte sans accès,
  ni en doublon d'un travail de même nature déjà en file.
- Vue lecture seule : avec l'en-tête du serveur de l'app, le jeton du propriétaire lit comme le
  compte visé et la transaction refuse toute écriture ; sans effet pour tout autre jeton.
- Journal : chaque action écrit une ligne, que personne ne modifie ni n'efface.

Rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import json
import os
import uuid
from pathlib import Path

import pytest

from tests.pgtenancy import OWNER_ID, as_admin, as_anon, as_owner, as_service, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
SQL = Path(__file__).resolve().parents[2] / "supabase"
MIGRATION = SQL / "migrations/241_admin_backoffice.sql"
ROLLBACK = SQL / "rollback/241_admin_backoffice_down.sql"
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

ADMIN_CALLS = [
    ("select public.admin_overview()", ()),
    ("select count(*) from public.admin_accounts()", ()),
    ("select public.admin_account(%s)", ("u",)),
    ("select count(*) from public.admin_jobs_health()", ()),
    ("select public.admin_job_replay(%s)", ("job",)),
    ("select public.admin_account_block(%s, null)", ("u",)),
    ("select public.admin_account_unblock(%s)", ("u",)),
    ("select public.admin_view_as_start(%s)", ("u",)),
    ("select public.admin_view_as_stop(%s)", ("u",)),
    ("select public.admin_audit_record('gift_months', %s, '{}'::jsonb)", ("u",)),
    ("select count(*) from public.admin_audit_recent(5)", ()),
]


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
    """Alice et Bob, comptes tiers ; un compte interne (la sentinelle). Paywall éteint."""
    cur = db.cursor()
    alice = make_user(cur, "alice@example.org")
    bob = make_user(cur, "bob@example.org")
    robot = make_user(cur, "sentinelle@example.org")
    as_admin(cur)
    cur.execute("update public.kairo_config set paywall = false where true")
    cur.execute(
        "insert into public.kairo_internal_account (user_id, label) values (%s, 'sentinelle')",
        (robot,),
    )
    return {"alice": alice, "bob": bob, "robot": robot}


def job(cur, user: str, kind: str = "rescore", status: str = "failed", **cols) -> str:
    as_admin(cur)
    jid = str(uuid.uuid4())
    fields = {"id": jid, "user_id": user, "kind": kind, "backend": "sdk", "status": status, **cols}
    names = ", ".join(fields)
    marks = ", ".join(["%s"] * len(fields))
    cur.execute(f"insert into public.llm_job ({names}) values ({marks})", tuple(fields.values()))
    return jid


def audit(cur, user: str) -> list[tuple[str, dict]]:
    as_admin(cur)
    cur.execute(
        "select action, detail from public.admin_audit_log "
        "where target_user = %s order by id",
        (user,),
    )
    return [(a, d) for a, d in cur.fetchall()]


def access_of(cur, user: str, email: str = "x@example.org") -> bool:
    as_user(cur, user, email)
    cur.execute("select public.kairo_has_access()")
    return bool(cur.fetchone()[0])


# ------------------------------------------------------------------------------------------------
# Garde
# ------------------------------------------------------------------------------------------------
@pytest.mark.parametrize("sql,args", ADMIN_CALLS)
def test_un_compte_tiers_est_refuse_partout(db, people, sql, args):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    values = tuple(people["bob"] if a == "u" else str(uuid.uuid4()) for a in args)
    as_user(cur, people["alice"], "alice@example.org")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        cur.execute(sql, values)


@pytest.mark.parametrize("sql,args", ADMIN_CALLS)
def test_un_visiteur_est_refuse_partout(db, people, sql, args):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    values = tuple(people["bob"] if a == "u" else str(uuid.uuid4()) for a in args)
    as_anon(cur)
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        cur.execute(sql, values)


def test_les_tables_de_l_exploitation_restent_hors_de_portee(db, people):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    for table in ("admin_audit_log", "account_block", "mcp_usage_daily"):
        as_owner(cur)
        cur.execute("savepoint s")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            cur.execute(f"select count(*) from public.{table}")
        cur.execute("rollback to savepoint s")


# ------------------------------------------------------------------------------------------------
# Liste et fiche
# ------------------------------------------------------------------------------------------------
def test_la_liste_agrege_par_compte_sans_les_comptes_internes(db, people):
    cur = db.cursor()
    alice, bob = people["alice"], people["bob"]
    as_admin(cur)
    cur.execute(
        "insert into public.llm_usage (user_id, kind, backend, model, cost_usd, created_at) values "
        "(%s, 'rescore', 'sdk', 'claude-haiku-5-5', 0.40, now()), "
        "(%s, 'cv_jury', 'sdk', 'claude-haiku-5-5', 0.10, now() - interval '70 days')",
        (alice, alice),
    )
    opp = str(uuid.uuid4())
    cur.execute(
        "insert into public.opportunity (id, dedupe_hash, space, kind, title, company, source) "
        "values (%s, %s, 'internship', 'internship', 'SWE Intern', 'Acme', 'manual')",
        (opp, f"adm-{opp}"),
    )
    cur.execute(
        "insert into public.opportunity_user (user_id, opportunity_id, score) values (%s, %s, 81)",
        (alice, opp),
    )
    cur.execute(
        "insert into public.application (user_id, opportunity_id, status) values (%s, %s, 'saved')",
        (alice, opp),
    )
    job(cur, alice, status="failed", finished_at="now()")
    job(cur, bob, kind="requirements", status="queued", run_after="2026-01-01T00:00:00Z")
    as_user(cur, alice, "alice@example.org")
    for _ in range(3):
        cur.execute("select * from public.rate_limit_hit('mcp_call')")
    cur.execute("select * from public.rate_limit_hit('llm_enqueue')")

    as_owner(cur)
    cur.execute(
        "select user_id, is_owner, scored_offers, applications, mcp_calls_30d, ai_cost_month_usd, "
        "ai_cost_total_usd, jobs_failed_14d, jobs_stuck from public.admin_accounts()"
    )
    rows = {str(r[0]): r[1:] for r in cur.fetchall()}
    assert people["robot"] not in rows
    assert rows[OWNER_ID][0] is True
    a = rows[alice]
    assert (a[0], a[1], a[2], a[3]) == (False, 1, 1, 3)
    assert float(a[4]) == pytest.approx(0.40) and float(a[5]) == pytest.approx(0.50)
    assert (a[6], a[7]) == (1, 0)
    assert rows[bob][6:] == (0, 1)

    cur.execute("select public.admin_overview()")
    over = cur.fetchone()[0]
    assert over["accounts"] == 2  # ni le propriétaire ni la sentinelle
    assert float(over["ai_cost_month_usd"]) == pytest.approx(0.40)
    assert over["jobs_stuck"] == 1 and over["jobs_failed_14d"] == 1

    cur.execute("select public.admin_account(%s)", (alice,))
    card = cur.fetchone()[0]
    assert card["account"]["email"] == "alice@example.org"
    assert [j["kind"] for j in card["jobs"]] == ["rescore"]
    assert sum(d["calls"] for d in card["mcp_daily"]) == 3
    cur.execute("select public.admin_account(%s)", (str(uuid.uuid4()),))
    assert cur.fetchone()[0] is None


# ------------------------------------------------------------------------------------------------
# Accès suspendu
# ------------------------------------------------------------------------------------------------
def test_suspendre_ferme_le_compte_vise_seulement_et_se_rend(db, people):
    cur = db.cursor()
    alice, bob = people["alice"], people["bob"]
    as_owner(cur)
    cur.execute("select public.admin_account_block(%s, 'abus de la Capture')", (alice,))
    assert cur.fetchone()[0] == "blocked"
    assert access_of(cur, alice) is False
    assert access_of(cur, bob) is True
    as_user(cur, alice)
    cur.execute("select public.kairo_access_blocked()")
    assert cur.fetchone()[0] is True
    as_admin(cur)
    cur.execute("select public.mail_has_access(%s), public.mail_has_access(%s)", (alice, bob))
    assert cur.fetchone() == (False, True)
    as_service(cur)
    cur.execute("select array_agg(x) from public.kairo_blocked_accounts() x")
    assert [str(x) for x in cur.fetchone()[0]] == [alice]

    as_owner(cur)
    cur.execute("select public.admin_account_unblock(%s)", (alice,))
    assert cur.fetchone()[0] == "unblocked"
    assert access_of(cur, alice) is True
    as_owner(cur)
    cur.execute("select public.admin_account_unblock(%s)", (alice,))
    assert cur.fetchone()[0] == "not_blocked"
    assert [a for a, _ in audit(cur, alice)] == ["block", "unblock"]
    assert audit(cur, alice)[0][1] == {"with_reason": True}


def test_le_proprietaire_ne_se_suspend_jamais(db, people):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_owner(cur)
    cur.execute("select public.admin_account_block(%s, null)", (OWNER_ID,))
    assert cur.fetchone()[0] == "not_allowed"
    as_admin(cur)
    with pytest.raises(psycopg.errors.CheckViolation):
        cur.execute("insert into public.account_block (user_id) values (%s)", (OWNER_ID,))


def test_la_regle_du_paywall_est_inchangee_hors_suspension(db, people):
    cur = db.cursor()
    alice, bob = people["alice"], people["bob"]
    as_admin(cur)
    cur.execute("update public.kairo_config set paywall = true where true")
    cur.execute(
        "insert into public.subscription (user_id, plan, status, current_period_end) "
        "values (%s, 'pro', 'active', now() + interval '20 days')",
        (alice,),
    )
    assert access_of(cur, alice) is True
    assert access_of(cur, bob) is False
    as_owner(cur)
    cur.execute("select public.kairo_has_access()")
    assert cur.fetchone()[0] is True
    # Sans session (worker) : la règle de la 140 — paywall allumé, pas d'accès.
    as_service(cur)
    cur.execute("select public.kairo_has_access()")
    assert cur.fetchone()[0] is False
    # Abonnée mais suspendue : fermée.
    as_owner(cur)
    cur.execute("select public.admin_account_block(%s, null)", (alice,))
    assert access_of(cur, alice) is False


# ------------------------------------------------------------------------------------------------
# Rejouer un travail
# ------------------------------------------------------------------------------------------------
def test_rejouer_remet_en_file_a_neuf_et_journalise(db, people):
    cur = db.cursor()
    alice = people["alice"]
    jid = job(cur, alice, status="failed", attempts=6, last_error="boom", finished_at="now()")
    as_owner(cur)
    cur.execute("select public.admin_job_replay(%s)", (jid,))
    assert cur.fetchone()[0] == "requeued"
    as_admin(cur)
    cur.execute(
        "select status, attempts, last_error, finished_at from public.llm_job where id = %s", (jid,)
    )
    assert cur.fetchone() == ("queued", 0, None, None)
    ((action, detail),) = audit(cur, alice)
    assert action == "job_replay"
    assert detail == {
        "job_id": jid,
        "kind": "rescore",
        "previous_status": "failed",
        "previous_attempts": 6,
    }


def test_rejouer_refuse_un_travail_fini_un_doublon_et_un_compte_sans_acces(db, people):
    cur = db.cursor()
    alice, bob = people["alice"], people["bob"]
    done = job(cur, alice, kind="requirements", status="done")
    failed = job(cur, alice, kind="cv_jury", status="failed")
    job(cur, alice, kind="cv_jury", status="queued")
    running = job(cur, alice, kind="deadlines", status="running", started_at="now()")
    as_owner(cur)
    for jid, want in (
        (done, "not_replayable"),
        (failed, "already_open"),
        (running, "not_replayable"),
    ):
        cur.execute("select public.admin_job_replay(%s)", (jid,))
        assert cur.fetchone()[0] == want
    cur.execute("select public.admin_job_replay(%s)", (str(uuid.uuid4()),))
    assert cur.fetchone()[0] == "not_found"

    as_admin(cur)
    cur.execute("update public.kairo_config set paywall = true where true")
    lapsed = job(cur, bob, status="failed")
    as_owner(cur)
    cur.execute("select public.admin_job_replay(%s)", (lapsed,))
    assert cur.fetchone()[0] == "no_access"
    assert audit(cur, alice) == [] and audit(cur, bob) == []


def test_un_travail_en_cours_au_dela_du_delai_se_rejoue(db, people):
    cur = db.cursor()
    stale = job(cur, people["alice"], status="running", started_at="2026-01-01T00:00:00Z")
    as_owner(cur)
    cur.execute("select public.admin_job_replay(%s)", (stale,))
    assert cur.fetchone()[0] == "requeued"


# ------------------------------------------------------------------------------------------------
# Vue lecture seule
# ------------------------------------------------------------------------------------------------
def open_view(cur, target: str) -> None:
    """Ce que fait « Ouvrir la vue » : la vue s'inscrit au journal (sans elle, l'en-tête n'ouvre rien)."""
    as_owner(cur)
    cur.execute("select public.admin_view_as_start(%s)", (target,))


def view_as(cur, target: str, who: str = OWNER_ID, extra: dict | None = None) -> None:
    claims = {"role": "authenticated", "sub": who, "email": "x@example.org", **(extra or {})}
    cur.execute("reset role")
    cur.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps(claims),))
    cur.execute(
        "select set_config('request.headers', %s, true)",
        (json.dumps({"x-kairo-view-as": target, "accept": "application/json"}),),
    )
    cur.execute("set local role authenticated")
    cur.execute("select public.kairo_pre_request()")


def test_la_vue_lit_comme_le_compte_vise_et_refuse_toute_ecriture(db, people):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    alice, bob = people["alice"], people["bob"]
    as_admin(cur)
    cur.execute(
        "insert into public.todo (user_id, text) values (%s, 'Relancer Léa'), (%s, 'Bob')",
        (alice, bob),
    )
    open_view(cur, alice)
    view_as(cur, alice)
    cur.execute(
        "select auth.uid(), auth.jwt() ->> 'email', "
        "current_setting('transaction_read_only'), public.kairo_is_owner()"
    )
    assert cur.fetchone() == (uuid.UUID(alice), "alice@example.org", "on", False)
    cur.execute("select text from public.todo")
    assert [r[0] for r in cur.fetchall()] == ["Relancer Léa"]
    cur.execute("savepoint s")
    with pytest.raises(psycopg.errors.ReadOnlySqlTransaction):
        cur.execute("insert into public.todo (user_id, text) values (%s, 'écrit en vue')", (alice,))
    cur.execute("rollback to savepoint s")
    # Une RPC security definer qui écrit est refusée elle aussi.
    with pytest.raises(psycopg.errors.ReadOnlySqlTransaction):
        cur.execute("select * from public.rate_limit_hit('llm_enqueue')")


def test_la_vue_ferme_aussi_l_administration(db, people):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    open_view(cur, people["alice"])
    view_as(cur, people["alice"])
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        cur.execute("select public.admin_overview()")


def test_un_jeton_du_proprietaire_seul_n_ouvre_aucune_vue(db, people):
    """Sans « Ouvrir la vue » de moins de 30 min, pas refermée, l'en-tête est refusé."""
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    alice, bob = people["alice"], people["bob"]

    def refused() -> None:
        cur.execute("savepoint s")
        with pytest.raises(psycopg.errors.InsufficientPrivilege, match="aucune vue ouverte"):
            view_as(cur, alice)
        cur.execute("rollback to savepoint s")

    refused()
    open_view(cur, bob)  # une vue ouverte sur un autre compte n'ouvre pas celui-ci
    refused()
    open_view(cur, alice)
    cur.execute("select public.admin_view_as_stop(%s)", (alice,))
    refused()
    as_admin(cur)
    cur.execute(
        "insert into public.admin_audit_log (actor, action, target_user, at) "
        "values (%s, 'view_as_start', %s, now() - interval '31 minutes')",
        (OWNER_ID, alice),
    )
    refused()


def test_un_jeton_mcp_du_proprietaire_n_administre_rien(db, people):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_owner(cur)
    claims = {"role": "authenticated", "sub": OWNER_ID, "email": "x@example.org", "client_id": "claude"}
    cur.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps(claims),))
    with pytest.raises(psycopg.errors.InsufficientPrivilege, match="Accès réservé"):
        cur.execute("select public.admin_overview()")


def test_l_en_tete_est_sans_effet_pour_un_autre_jeton(db, people):
    cur = db.cursor()
    alice, bob = people["alice"], people["bob"]
    view_as(cur, bob, who=alice)
    cur.execute("select auth.uid(), current_setting('transaction_read_only')")
    assert cur.fetchone() == (uuid.UUID(alice), "off")
    cur.execute("insert into public.todo (user_id, text) values (%s, 'à moi')", (alice,))


def test_l_en_tete_est_sans_effet_pour_un_worker(db, people):
    cur = db.cursor()
    as_service(cur)
    cur.execute(
        "select set_config('request.headers', %s, true)",
        (json.dumps({"x-kairo-view-as": people["alice"]}),),
    )
    cur.execute("select public.kairo_pre_request()")
    cur.execute("select current_setting('transaction_read_only'), auth.uid()")
    assert cur.fetchone() == ("off", None)


@pytest.mark.parametrize("target", ["owner", "pas-un-uuid", "inconnu", "MAJ"])
def test_une_cible_douteuse_est_refusee(db, people, target):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    value = {
        "owner": OWNER_ID,
        "pas-un-uuid": "'; drop table todo; --",
        "inconnu": str(uuid.uuid4()),
        "MAJ": people["alice"].upper(),
    }[target]
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        view_as(cur, value)


def test_un_jeton_mcp_du_proprietaire_n_ouvre_pas_la_vue(db, people):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    # Jeton OAuth (client_id) sans la preuve du serveur MCP : refusé avant la vue, comme en 187.
    with pytest.raises(psycopg.errors.InsufficientPrivilege, match="serveur MCP"):
        view_as(cur, people["alice"], extra={"client_id": "claude"})


def test_ouvrir_et_fermer_la_vue_se_journalise(db, people):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    alice = people["alice"]
    as_owner(cur)
    cur.execute("select public.admin_view_as_start(%s)", (alice,))
    assert cur.fetchone()[0] == "alice@example.org"
    cur.execute("select public.admin_view_as_stop(%s)", (alice,))
    assert [a for a, _ in audit(cur, alice)] == ["view_as_start", "view_as_stop"]
    as_owner(cur)
    with pytest.raises(psycopg.errors.InvalidParameterValue):
        cur.execute("select public.admin_view_as_start(%s)", (OWNER_ID,))


# ------------------------------------------------------------------------------------------------
# Journal
# ------------------------------------------------------------------------------------------------
def test_le_journal_ne_se_modifie_ni_ne_s_efface(db, people):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_owner(cur)
    cur.execute(
        "select public.admin_audit_record('gift_months', %s, %s::jsonb)",
        (people["alice"], json.dumps({"months": 2, "mode": "extend"})),
    )
    as_admin(cur)
    for sql in (
        "update public.admin_audit_log set action = 'block' where true",
        "delete from public.admin_audit_log where true",
    ):
        cur.execute("savepoint s")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            cur.execute(sql)
        cur.execute("rollback to savepoint s")
    # Ni la Data API ni un worker (service_role) n'y lisent, n'y écrivent ou ne le vident.
    as_service(cur)
    for sql in (
        "select count(*) from public.admin_audit_log",
        "insert into public.admin_audit_log (action) values ('block')",
        "truncate public.admin_audit_log",
    ):
        cur.execute("savepoint s")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            cur.execute(sql)
        cur.execute("rollback to savepoint s")
    assert audit(cur, people["alice"]) == [("gift_months", {"months": 2, "mode": "extend"})]


def test_le_journal_refuse_une_action_ou_un_detail_hors_liste(db, people):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    for action, detail in (
        ("block", {}),
        ("gift_months", {"email": "alice@example.org"}),
        ("account_delete", {"months": 1}),
        # Des valeurs connues, jamais de texte libre.
        ("gift_months", {"months": 5}),
        ("gift_months", {"months": "2"}),
        ("gift_months", {"mode": "coupon"}),
        ("gift_months", {"until": "Alice Martin, 12 rue X"}),
        ("account_delete", {"result": "ok"}),
        ("account_delete", {"result": "failed", "step": "alice@example.org"}),
    ):
        as_owner(cur)
        cur.execute("savepoint s")
        with pytest.raises(psycopg.errors.InvalidParameterValue):
            cur.execute(
                "select public.admin_audit_record(%s, %s, %s::jsonb)",
                (action, people["alice"], json.dumps(detail)),
            )
        cur.execute("rollback to savepoint s")
    assert audit(cur, people["alice"]) == []


def test_la_suppression_s_inscrit_avant_et_jamais_sur_le_proprietaire(db, people):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_owner(cur)
    for detail in ({"result": "started"}, {"result": "failed", "step": "files"}):
        cur.execute(
            "select public.admin_audit_record('account_delete', %s, %s::jsonb)",
            (people["alice"], json.dumps(detail)),
        )
    cur.execute("savepoint s")
    with pytest.raises(psycopg.errors.InvalidParameterValue):
        cur.execute(
            "select public.admin_audit_record('account_delete', %s, '{}'::jsonb)", (OWNER_ID,)
        )
    cur.execute("rollback to savepoint s")
    assert audit(cur, people["alice"]) == [
        ("account_delete", {"result": "started"}),
        ("account_delete", {"result": "failed", "step": "files"}),
    ]


def test_les_appels_mcp_se_comptent_par_jour(db, people):
    cur = db.cursor()
    alice = people["alice"]
    as_user(cur, alice)
    for _ in range(2):
        cur.execute("select * from public.rate_limit_hit('mcp_call')")
    cur.execute("select * from public.rate_limit_hit('mcp_write')")
    as_admin(cur)
    cur.execute("select day, calls from public.mcp_usage_daily where user_id = %s", (alice,))
    rows = cur.fetchall()
    assert len(rows) == 1 and rows[0][1] == 2


# ------------------------------------------------------------------------------------------------
# Retour arrière
# ------------------------------------------------------------------------------------------------
def test_le_retour_arriere_rend_l_etat_d_avant_puis_la_241_se_rejoue(db, people):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    alice = people["alice"]
    as_owner(cur)
    cur.execute("select public.admin_account_block(%s, null)", (alice,))
    as_admin(cur)
    cur.execute(ROLLBACK.read_text(encoding="utf-8"))
    cur.execute(
        "select to_regclass('public.admin_audit_log'), "
        "to_regclass('public.account_block'), "
        "to_regprocedure('public.admin_overview()'), "
        "(select prosrc like '%view-as%' from pg_proc where proname = 'kairo_pre_request'), "
        "(select proconfig from pg_proc where proname = 'kairo_pre_request')"
    )
    assert cur.fetchone() == (None, None, None, False, ['search_path=""'])
    assert access_of(cur, alice) is True  # la suspension est partie avec sa table
    as_admin(cur)
    cur.execute(
        "select count(*) from public.kairo_account_export_catalog() "
        "where table_name in ('account_block', 'mcp_usage_daily')"
    )
    assert cur.fetchone()[0] == 0
    # Le banc 187 tient toujours : un jeton OAuth sans preuve est refusé.
    view_as_claims = {"role": "authenticated", "sub": alice, "client_id": "claude"}
    cur.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps(view_as_claims),))
    cur.execute("set local role authenticated")
    cur.execute("savepoint s")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        cur.execute("select public.kairo_pre_request()")
    cur.execute("rollback to savepoint s")

    as_admin(cur)
    cur.execute(MIGRATION.read_text(encoding="utf-8"))
    as_owner(cur)
    cur.execute("select (public.admin_overview()) ->> 'blocked'")
    assert cur.fetchone()[0] == "0"
