"""Tests SQL — plusieurs comptes : un second compte ne voit et ne change RIEN du premier.

Le contrat est docs/TENANCY.md (migrations 030 → 036). Tout se joue sous les rôles et
les claims que pose PostgREST (`authenticated` avec le `sub` d'un vrai jeton, `anon`,
`service_role`), jamais en superutilisateur : c'est la RLS qu'on prouve.

    cd scraper && ./tests/pg/embedded.sh reset
    KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres uv run pytest tests/test_tenancy_db.py -q

Ignoré sans KAIRO_TEST_DB_URL (jamais la prod). Sert de modèle aux tables des autres chantiers.
"""

from __future__ import annotations

import json
import os
import uuid

import pytest

from tests.pgtenancy import (
    OWNER_EMAIL,
    OWNER_ID,
    add_offer,
    as_admin,
    as_anon,
    as_owner,
    as_service,
    as_user,
    has_transition,
    make_user,
    note,
)

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

ALICE = "alice@example.com"
BOB = "bob@example.com"
SECRET = "réponse-sensible-de-ben"
INBOX = (
    "select public.inbox_view(p_space => 'internship', p_today => current_date, "
    "p_last_visit => now() - interval '1 day', "
    "p_tiers => array['top','great','good','fair','weak','dropped','unscored'])"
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
def world(db):
    """Ben a une vie dans Kairo ; Alice vient de créer son compte.

    Catalogue : une offre notée 92 par Ben, une offre réservée au propriétaire.
    À Ben : une offre ajoutée à la main, une candidature avec dossier, journal, étape,
    un profil, un job LLM, de l'usage, un abonnement, un contact dans son réseau.
    """
    cur = db.cursor()
    as_admin(cur)
    alice = make_user(cur, ALICE)
    shared = add_offer(cur, "Quant Research Intern", "Jane Street")
    reserved = add_offer(cur, "ML Intern", "Mistral", owner_only=True)
    private = add_offer(
        cur, "Stage trouvé par Ben", "Biosynex", source="custom:manual", added_by=OWNER_ID
    )
    note(
        cur,
        OWNER_ID,
        shared,
        92,
        score_reason="quant, Londres",
        rule_action="keep",
        fit_verdict="ok",
    )
    note(cur, OWNER_ID, reserved, 75, score_reason="ML")
    note(cur, OWNER_ID, private, 60)
    app = str(uuid.uuid4())
    cur.execute(
        "insert into public.application (id, user_id, opportunity_id, status, notes, dossier) "
        "values (%s, %s, %s, 'saved', %s, %s)",
        (
            app,
            OWNER_ID,
            shared,
            SECRET,
            json.dumps({"fields": [{"key": "q_visa", "value": SECRET}]}),
        ),
    )
    cur.execute(
        "insert into public.activity (application_id, type, content) values (%s, 'note', %s)",
        (app, SECRET),
    )
    cur.execute(
        "insert into public.application_event (application_id, step, note) values (%s, 'sent', %s)",
        (app, SECRET),
    )
    cur.execute("delete from public.profile where user_id = %s", (OWNER_ID,))
    cur.execute(
        "insert into public.profile (user_id, headline, keywords) values (%s, %s, %s)",
        (OWNER_ID, SECRET, ["quant"]),
    )
    cur.execute(
        "insert into public.llm_job (user_id, kind, backend, payload) values (%s, 'rescore', 'claude-cli', %s) returning id",
        (OWNER_ID, json.dumps({"why": SECRET})),
    )
    job = cur.fetchone()[0]
    cur.execute(
        "insert into public.llm_usage (user_id, job_id, backend, model, cost_usd) values (%s, %s, 'sdk', 'm', 1.5)",
        (OWNER_ID, job),
    )
    cur.execute("insert into public.llm_quota (user_id, monthly_usd) values (%s, 50)", (OWNER_ID,))
    cur.execute(
        "insert into public.subscription (user_id, plan, stripe_customer_id) values (%s, 'pro', 'cus_ben')",
        (OWNER_ID,),
    )
    cur.execute(
        "insert into public.scrape_run (finished_at, cost_usd, errors) values (now(), 3.2, %s)",
        (json.dumps([SECRET]),),
    )
    cur.execute(
        "insert into reseau.person (owner_id, slug, first_name, last_name) values (%s, 'c-ben', 'Contact', %s) returning id",
        (OWNER_ID, SECRET),
    )
    person = cur.fetchone()[0]
    cur.execute(
        "insert into reseau.organization (owner_id, name) values (%s, 'Jane Street') returning id",
        (OWNER_ID,),
    )
    org = cur.fetchone()[0]
    cur.execute(
        "insert into reseau.person_organization (owner_id, person_id, org_id, role, relation_kind, is_primary) "
        "values (%s, %s, %s, 'Trader', 'current', true)",
        (OWNER_ID, person, org),
    )
    return {
        "alice": alice,
        "shared": shared,
        "reserved": reserved,
        "private": private,
        "app": app,
        "job": job,
    }


# Tout ce qui porte une donnée de Ben. Aucune de ces lectures ne doit rendre une ligne à Alice.
BEN_ONLY = [
    "select * from public.opportunity_user",
    "select * from public.application",
    "select * from public.activity",
    "select * from public.application_event",
    "select * from public.profile",
    "select * from public.llm_job",
    "select * from public.llm_usage",
    "select * from public.llm_quota",
    "select * from public.subscription",
    "select * from public.scrape_run",
    "select * from reseau.person",
    "select * from reseau.organization",
    "select * from reseau.person_organization",
    "select * from reseau.organization_alias",
    "select * from public.reseau_network_opportunities()",
    "select * from public.reseau_organizations()",
]


def everything_readable(cur) -> str:
    """Tout ce qu'un rôle peut lire dans public et reseau, en un seul texte."""
    cur.execute(
        "select n.nspname, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace "
        "where n.nspname in ('public', 'reseau') and c.relkind in ('r', 'v', 'm') order by 1, 2"
    )
    seen = []
    for schema, name in cur.fetchall():
        # Les colonnes que CE rôle a le droit de lire (le catalogue se lit colonne par colonne).
        cur.execute(
            "select coalesce(string_agg(quote_ident(attname), ', '), '') from pg_attribute "
            "where attrelid = %s::regclass and attnum > 0 and not attisdropped "
            "and has_column_privilege(current_user, attrelid, attnum, 'select')",
            (f'"{schema}"."{name}"',),
        )
        columns = cur.fetchone()[0]
        if not columns:
            continue  # table entièrement refusée au rôle : c'est le but
        cur.execute("savepoint probe")
        try:
            cur.execute(
                f'select coalesce(json_agg(t)::text, \'\') from (select {columns} from "{schema}"."{name}") t'
            )
            seen.append(cur.fetchone()[0])
        except Exception:  # noqa: BLE001 — refus à l'exécution (vue sur une table refusée)
            cur.execute("rollback to savepoint probe")
    return "\n".join(seen)


# ----------------------------------------------------------------------------------------
# Un second compte ne voit rien de Ben
# ----------------------------------------------------------------------------------------
def test_a_second_account_reads_none_of_bens_rows(db, world):
    cur = db.cursor()
    as_owner(cur)
    for query in BEN_ONLY:
        cur.execute(query)
        assert cur.fetchall(), f"le jeu d'essai doit donner des lignes à Ben : {query}"
    as_user(cur, world["alice"], ALICE)
    for query in BEN_ONLY:
        cur.execute(query)
        assert cur.fetchall() == [], query


def test_nothing_readable_by_a_second_account_contains_bens_data(db, world):
    """Balayage de TOUTES les tables et vues : ni ses réponses, ni ses notes, ni ses offres privées."""
    cur = db.cursor()
    as_owner(cur)
    assert SECRET in everything_readable(cur)
    as_user(cur, world["alice"], ALICE)
    seen = everything_readable(cur)
    assert SECRET not in seen
    assert "Stage trouvé par Ben" not in seen and "quant, Londres" not in seen
    assert "cus_ben" not in seen and OWNER_ID not in seen
    as_anon(cur)
    assert everything_readable(cur).replace("\n", "") == ""


def test_the_catalogue_is_shared_but_the_score_is_personal(db, world):
    cur = db.cursor()
    read = "select score, score_reason, fit_verdict from public.my_opportunity where id = %s"
    as_owner(cur)
    cur.execute(read, (world["shared"],))
    assert cur.fetchone() == (92, "quant, Londres", "ok")
    as_user(cur, world["alice"], ALICE)
    cur.execute(read, (world["shared"],))
    assert cur.fetchone() == (None, None, None)  # même offre, pas encore lue pour elle
    as_admin(cur)
    note(cur, world["alice"], world["shared"], 41, score_reason="hors profil")
    as_user(cur, world["alice"], ALICE)
    cur.execute(read, (world["shared"],))
    assert cur.fetchone() == (41, "hors profil", None)
    as_owner(cur)
    cur.execute(read, (world["shared"],))
    assert cur.fetchone() == (92, "quant, Londres", "ok")


def test_the_inbox_counts_each_account_by_its_own_scores(db, world):
    cur = db.cursor()
    as_admin(cur)
    fresh = add_offer(cur, "Backend Intern", "Stripe")
    note(cur, world["alice"], fresh, 95)
    as_user(cur, world["alice"], ALICE)
    cur.execute(INBOX)
    alice = cur.fetchone()[0]
    assert alice["tierCounts"]["top"] == 1 and alice["tierCounts"]["unscored"] == 1
    assert {r["id"]: r["score"] for r in alice["rows"]} == {fresh: 95, world["shared"]: None}
    cur.execute("select public.inbox_counts(now() - interval '1 day')")
    assert cur.fetchone()[0]["internship"]["top"] == 1
    as_owner(cur)
    cur.execute(INBOX)
    ben = cur.fetchone()[0]
    # Ben suit déjà l'offre partagée (elle sort de SA boîte, pas de celle d'Alice).
    assert {r["id"]: r["score"] for r in ben["rows"]} == {
        world["reserved"]: 75,
        world["private"]: 60,
        fresh: None,
    }


def test_an_owner_only_offer_is_hidden_from_other_accounts(db, world):
    cur = db.cursor()
    for source in ("public.opportunity", "public.my_opportunity"):
        as_owner(cur)
        cur.execute(f"select count(*) from {source} where id = %s", (world["reserved"],))
        assert cur.fetchone()[0] == 1
        as_user(cur, world["alice"], ALICE)
        cur.execute(f"select count(*) from {source} where id = %s", (world["reserved"],))
        assert cur.fetchone()[0] == 0
    cur.execute(INBOX)
    assert world["reserved"] not in {r["id"] for r in cur.fetchone()[0]["rows"]}


# ----------------------------------------------------------------------------------------
# Un second compte ne change rien de Ben
# ----------------------------------------------------------------------------------------
def test_a_second_account_cannot_change_or_delete_bens_rows(db, world):
    cur = db.cursor()
    as_user(cur, world["alice"], ALICE)
    for statement in (
        "update public.application set notes = 'x'",
        "delete from public.application",
        "update public.activity set content = 'x'",
        "delete from public.application_event",
        "update public.profile set headline = 'x'",
        "update public.opportunity set title = 'x'",
        "delete from public.opportunity",
        "delete from reseau.person",
    ):
        cur.execute(statement)
        assert cur.rowcount == 0, statement
    as_owner(cur)
    cur.execute("select notes from public.application where id = %s", (world["app"],))
    assert cur.fetchone()[0] == SECRET
    cur.execute("select count(*) from public.opportunity")
    assert cur.fetchone()[0] == 3


@pytest.mark.parametrize(
    "statement",
    [
        # s'attribuer une ligne au nom de Ben
        "insert into public.application (user_id, opportunity_id, status) values ('{owner}', '{reserved}', 'saved')",
        "insert into public.profile (user_id, headline) values ('{owner}', 'x')",
        # écrire dans le journal ou les étapes de SA candidature
        "insert into public.activity (application_id, type, content) values ('{app}', 'note', 'x')",
        "insert into public.application_event (application_id, step) values ('{app}', 'sent')",
        # suivre l'offre privée de Ben (son identifiant deviné)
        "insert into public.application (opportunity_id, status) values ('{private}', 'saved')",
        # écrire sa propre note, ou la file LLM, à la main
        "insert into public.opportunity_user (user_id, opportunity_id, score) values ('{alice}', '{shared}', 100)",
        "update public.opportunity_user set score = 100",
        "insert into public.llm_job (user_id, kind, backend) values ('{alice}', 'rescore', 'claude-cli')",
        "insert into public.llm_job (user_id, kind, backend) values ('{alice}', 'rescore', 'sdk')",
        "insert into public.llm_usage (user_id, backend, model) values ('{alice}', 'sdk', 'm')",
        "insert into public.subscription (user_id, plan) values ('{alice}', 'pro')",
        "insert into public.llm_quota (user_id, monthly_usd) values ('{alice}', 9999)",
        "update public.kairo_config set signup_open = true",
        "select * from public.kairo_config",
        "select * from public.kairo_users",
        "select * from public.billing_secret",
    ],
)
def test_a_second_account_is_refused(db, world, statement):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_user(cur, world["alice"], ALICE)
    with pytest.raises((psycopg.errors.InsufficientPrivilege, psycopg.errors.NotNullViolation)):
        cur.execute(statement.format(owner=OWNER_ID, **world))


def test_application_save_never_touches_another_accounts_card(db, world):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_user(cur, world["alice"], ALICE)
    row = {
        "id": world["app"],
        "opportunity_id": world["shared"],
        "status": "ignored",
        "notes": "volé",
    }
    with pytest.raises((psycopg.errors.InsufficientPrivilege, psycopg.errors.RaiseException)):
        cur.execute("select id from public.application_save(%s::jsonb)", (json.dumps(row),))
    db.rollback()


# ----------------------------------------------------------------------------------------
# Ce qu'un compte fait chez lui
# ----------------------------------------------------------------------------------------
def test_an_offer_added_by_hand_is_private_to_its_account(db, world):
    cur = db.cursor()
    as_user(cur, world["alice"], ALICE)
    mine = str(uuid.uuid4())
    # Même en prétendant écrire dans le catalogue (added_by absent) ou au nom de Ben.
    cur.execute(
        "insert into public.opportunity (id, dedupe_hash, title, company, source, added_by, owner_only) "
        "values (%s, %s, 'Stage chez Tata', 'Tata', 'custom:manual', null, true)",
        (mine, f"manual:{world['alice']}:h"),
    )
    cur.execute("select added_by::text, owner_only from public.opportunity where id = %s", (mine,))
    assert cur.fetchone() == (world["alice"], False)
    cur.execute(
        "select id from public.application_save(%s::jsonb)",
        (json.dumps({"id": str(uuid.uuid4()), "opportunity_id": mine, "status": "saved"}),),
    )
    assert cur.fetchone()
    as_owner(cur)  # même le propriétaire ne la voit pas
    cur.execute("select count(*) from public.opportunity where id = %s", (mine,))
    assert cur.fetchone()[0] == 0
    cur.execute("select count(*) from public.application where opportunity_id = %s", (mine,))
    assert cur.fetchone()[0] == 0


def test_an_account_cannot_reserve_the_fingerprint_of_a_catalogue_offer(db, world):
    """L'empreinte d'une offre du catalogue se devine (titre + entreprise + lieu). Un compte
    qui la poserait d'avance sur une offre à lui détournerait l'ingestion vers SON offre
    privée : l'annonce n'apparaîtrait jamais aux autres comptes."""
    cur = db.cursor()
    guessed = "9f86d081884c7d659a2feae0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
    as_user(cur, world["alice"], ALICE)
    mine = str(uuid.uuid4())
    cur.execute(
        "insert into public.opportunity (id, dedupe_hash, title, company, source) "
        "values (%s, %s, 'Réservée d''avance', 'Jane Street', 'custom:manual')",
        (mine, guessed),
    )
    prefix = f"manual:{world['alice']}:"
    cur.execute("select dedupe_hash from public.opportunity where id = %s", (mine,))
    assert cur.fetchone()[0] == prefix + guessed
    # Ni par une modification après coup : l'empreinte et le compte d'une offre privée sont figés.
    cur.execute(
        "update public.opportunity set dedupe_hash = %s, added_by = null, owner_only = true, title = 'Retitrée' where id = %s",
        (guessed, mine),
    )
    cur.execute("select dedupe_hash, added_by::text, owner_only, title from public.opportunity where id = %s", (mine,))
    assert cur.fetchone() == (prefix + guessed, world["alice"], False, "Retitrée")
    # L'empreinte déjà préfixée par l'app est gardée telle quelle (elle retrouve ainsi ses ajouts).
    cur.execute(
        "insert into public.opportunity (dedupe_hash, title, company, source) "
        "values (%s, 'Autre', 'Acme', 'custom:manual') returning dedupe_hash",
        (prefix + "abc",),
    )
    assert cur.fetchone()[0] == prefix + "abc"
    # L'ingestion (service_role) crée bien l'offre du catalogue sous l'empreinte devinée.
    as_service(cur)
    cur.execute(
        "insert into public.opportunity (dedupe_hash, title, company, source) values (%s, 'Quant Intern', 'Jane Street', 'ats') "
        "on conflict (dedupe_hash) do update set title = excluded.title returning id::text, added_by",
        (guessed,),
    )
    catalogue_id, added_by = cur.fetchone()
    assert catalogue_id != mine and added_by is None
    as_owner(cur)
    cur.execute("select count(*) from public.opportunity where id = %s", (catalogue_id,))
    assert cur.fetchone()[0] == 1  # visible de tous


def test_a_new_account_owns_what_it_creates(db, world):
    cur = db.cursor()
    as_user(cur, world["alice"], ALICE)
    cur.execute(
        "insert into public.profile (headline, keywords, study_level, earliest_start) values ('Stage data', array['python'], 'msc', '2027-02') returning user_id::text"
    )
    assert cur.fetchone()[0] == world["alice"]
    if has_transition(cur):
        return  # tant que la 035 n'est pas passée, une offre ne porte qu'UNE candidature (celle de Ben)
    app = str(uuid.uuid4())
    row = {"id": app, "opportunity_id": world["shared"], "status": "saved"}
    cur.execute("select user_id::text from public.application_save(%s::jsonb)", (json.dumps(row),))
    assert cur.fetchone()[0] == world["alice"]
    cur.execute(
        "insert into public.activity (application_id, type, content) values (%s, 'note', 'à moi') returning user_id::text",
        (app,),
    )
    assert cur.fetchone()[0] == world["alice"]
    cur.execute(
        "insert into public.application_event (application_id, step, user_id) values (%s, 'sent', %s) returning user_id::text",
        (app, OWNER_ID),
    )
    assert (
        cur.fetchone()[0] == world["alice"]
    )  # le compte vient de la candidature, pas de l'appelant
    as_owner(cur)
    cur.execute(
        "select count(*) from public.application where opportunity_id = %s", (world["shared"],)
    )
    assert cur.fetchone()[0] == 1  # la sienne seulement


def test_one_profile_per_account(db, world):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_user(cur, world["alice"], ALICE)
    cur.execute("insert into public.profile (headline) values ('un')")
    with pytest.raises(psycopg.errors.UniqueViolation):
        cur.execute("insert into public.profile (headline) values ('deux')")


def test_deleting_an_account_erases_its_data_and_nothing_else(db, world):
    cur = db.cursor()
    as_admin(cur)
    note(cur, world["alice"], world["shared"], 50)
    mine = add_offer(cur, "Privée d'Alice", "Tata", added_by=world["alice"])
    cur.execute(
        "insert into public.application (user_id, opportunity_id, status) values (%s, %s, 'saved')",
        (world["alice"], mine),
    )
    cur.execute(
        "insert into public.profile (user_id, headline) values (%s, 'x')", (world["alice"],)
    )
    cur.execute("delete from auth.users where id = %s", (world["alice"],))
    for table in ("opportunity_user", "application", "profile"):
        cur.execute(f"select count(*) from public.{table} where user_id = %s", (world["alice"],))
        assert cur.fetchone()[0] == 0, table
    cur.execute("select count(*) from public.opportunity where id = %s", (mine,))
    assert cur.fetchone()[0] == 0
    cur.execute("select count(*) from public.opportunity")
    assert cur.fetchone()[0] == 3  # le catalogue et l'offre privée de Ben restent
    cur.execute("select count(*) from public.application where user_id = %s", (OWNER_ID,))
    assert cur.fetchone()[0] == 1


# ----------------------------------------------------------------------------------------
# Propriétaire, file LLM
# ----------------------------------------------------------------------------------------
def test_the_owner_is_an_account_not_an_address(db, world):
    cur = db.cursor()
    as_owner(cur)
    cur.execute("select public.kairo_is_owner()")
    assert cur.fetchone()[0] is True
    as_user(cur, world["alice"], OWNER_EMAIL)  # un jeton qui porterait l'adresse de Ben
    cur.execute("select public.kairo_is_owner()")
    assert cur.fetchone()[0] is False
    cur.execute("select count(*) from public.scrape_run")
    assert cur.fetchone()[0] == 0


def test_enqueue_routes_the_owner_to_his_mac_and_everyone_else_to_the_api(db, world):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_user(cur, world["alice"], ALICE)
    cur.execute(
        "select user_id::text, backend, payload from public.llm_job_enqueue('rescore', '{}'::jsonb)"
    )
    user_id, backend, payload = cur.fetchone()
    assert (user_id, backend) == (world["alice"], "sdk")
    assert payload["estimated"] == 0  # SES notes, pas celles de Ben
    cur.execute("select count(*) from public.llm_job")
    assert cur.fetchone()[0] == 1
    as_owner(cur)
    cur.execute("select backend from public.llm_job_enqueue('requirements', '{}'::jsonb)")
    assert cur.fetchone()[0] == "claude-cli"
    as_user(cur, world["alice"], ALICE)
    # Le scan du jour (`score`) et les passes de catalogue : propriétaire seulement.
    for kind in ("score", "requirements", "deadlines", "apply_plan"):
        cur.execute("savepoint kind")
        with pytest.raises(psycopg.errors.RaiseException):
            cur.execute("select public.llm_job_enqueue(%s, '{}'::jsonb)", (kind,))
        cur.execute("rollback to savepoint kind")
    as_anon(cur)
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        cur.execute("select public.llm_job_enqueue('rescore', '{}'::jsonb)")


def test_no_role_can_put_another_account_on_the_owners_backend(db, world):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_service(cur)
    cur.execute(
        "insert into public.llm_job (user_id, kind, backend) values (%s, 'score', 'sdk') returning id",
        (world["alice"],),
    )
    job = cur.fetchone()[0]
    cur.execute("savepoint guard")
    with pytest.raises(psycopg.errors.RaiseException):
        cur.execute("update public.llm_job set backend = 'claude-cli' where id = %s", (job,))
    cur.execute("rollback to savepoint guard")
    with pytest.raises(psycopg.errors.RaiseException):
        cur.execute(
            "insert into public.llm_job (user_id, kind, backend) values (%s, 'deadlines', 'claude-cli')",
            (world["alice"],),
        )


# ----------------------------------------------------------------------------------------
# Workers, inscription, anonyme
# ----------------------------------------------------------------------------------------
def test_a_worker_acts_for_the_account_it_names_and_an_account_cannot_name_another(db, world):
    cur = db.cursor()
    as_admin(cur)
    note(cur, world["alice"], world["shared"], 41)
    as_service(cur, acting_for=world["alice"])
    cur.execute("select score from public.my_opportunity where id = %s", (world["shared"],))
    assert cur.fetchone()[0] == 41
    # Un compte connecté qui enverrait l'en-tête reste lui-même.
    cur.execute("reset role")
    cur.execute(
        "select set_config('request.jwt.claims', %s, true)",
        (json.dumps({"role": "authenticated", "sub": world["alice"]}),),
    )
    cur.execute(
        "select set_config('request.headers', %s, true)", (json.dumps({"x-kairo-user": OWNER_ID}),)
    )
    cur.execute("set local role authenticated")
    cur.execute("select public.kairo_uid()::text, public.kairo_is_owner()")
    assert cur.fetchone() == (world["alice"], False)
    cur.execute("select score from public.my_opportunity where id = %s", (world["shared"],))
    assert cur.fetchone()[0] == 41


def test_a_worker_sees_exactly_the_offers_its_account_sees(db, world):
    """La vue (lue par un worker en service_role) et la politique RLS (compte connecté)
    écrivent deux fois la même règle de visibilité : elles ne doivent jamais diverger."""
    cur = db.cursor()
    as_admin(cur)
    bob = make_user(cur, BOB)
    add_offer(cur, "Privée d'Alice", "Tata", added_by=world["alice"])
    add_offer(cur, "Privée de Bob", "Titi", added_by=bob)
    add_offer(cur, "Privée et réservée", "Toto", added_by=bob, owner_only=True)
    seen = {}
    for name, user_id in (("ben", OWNER_ID), ("alice", world["alice"]), ("bob", bob)):
        as_user(cur, user_id)
        cur.execute("select id::text from public.opportunity order by 1")
        connected = [r[0] for r in cur.fetchall()]
        as_service(cur, acting_for=user_id)
        cur.execute("select id::text from public.my_opportunity order by 1")
        assert [r[0] for r in cur.fetchall()] == connected, name
        seen[name] = len(connected)
    assert seen == {"ben": 3, "alice": 2, "bob": 3}  # catalogue (2, dont 1 réservée) + les siennes
    if not has_transition(cur):  # sans compte : le catalogue ouvert seulement
        as_service(cur)
        cur.execute("select id::text from public.my_opportunity")
        assert [r[0] for r in cur.fetchall()] == [world["shared"]]


def test_last_scan_date_is_public_the_scan_journal_is_not(db, world):
    cur = db.cursor()
    as_user(cur, world["alice"], ALICE)
    cur.execute("select public.catalog_last_scan() is not null")
    assert cur.fetchone()[0] is True
    cur.execute("select count(*) from public.scrape_run")
    assert cur.fetchone()[0] == 0


def test_signup_is_closed_until_the_flag_opens_it(db):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    as_admin(cur)
    cur.execute("select signup_open from public.kairo_config")
    assert cur.fetchone()[0] is False  # défaut : fermé
    cur.execute("savepoint closed")
    with pytest.raises(psycopg.errors.RaiseException):
        cur.execute("insert into auth.users (email) values ('stranger@example.com')")
    cur.execute("rollback to savepoint closed")
    cur.execute("savepoint noaddr")
    with pytest.raises(psycopg.errors.RaiseException):
        cur.execute("insert into auth.users (email) values (null)")
    cur.execute("rollback to savepoint noaddr")
    cur.execute("update public.kairo_config set signup_open = true")
    cur.execute("insert into auth.users (email) values ('stranger@example.com')")
    cur.execute("update public.kairo_config set signup_open = false")
    cur.execute("savepoint reclosed")
    with pytest.raises(psycopg.errors.RaiseException):
        cur.execute("insert into auth.users (email) values ('late@example.com')")
    cur.execute("rollback to savepoint reclosed")


def test_anon_can_call_nothing(db, world):
    psycopg = pytest.importorskip("psycopg")
    cur = db.cursor()
    for call in (
        "select public.inbox_counts(now())",
        INBOX,
        "select public.catalog_last_scan()",
        "select public.kairo_uid()",
        "select public.kairo_owner_id()",
        "select public.kairo_is_owner()",
        "select * from public.application_save('{}'::jsonb)",
        "select * from public.reseau_network_opportunities()",
        "select * from public.my_opportunity",
    ):
        as_anon(cur)
        cur.execute("savepoint anon")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            cur.execute(call)
        cur.execute("rollback to savepoint anon")
